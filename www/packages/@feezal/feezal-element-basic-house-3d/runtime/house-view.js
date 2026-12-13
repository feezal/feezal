// The three.js side of the 3D house view, loaded on demand by the element (never part of a dashboard that
// does not use it). Renders on demand: a frame only when the camera moves, an animation runs, the size or the
// look changes — a wall panel showing a still house draws nothing.
import {
    WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight, Color, Box3, Vector3, Vector2,
    MeshLambertMaterial, MeshStandardMaterial, Raycaster, DoubleSide,
} from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {houseView, storeyView, interpolateView, easeInOutCubic, validView, groupStoreys} from './camera.js';
import {isHouse, KIND} from '../format.js';

/** Quality tiers (measured on a wall panel, a phone and a desktop): pixels drawn are the first lever. */
export const TIERS = {
    low: {pixelRatio: () => 1, antialias: false, standard: false},
    medium: {pixelRatio: () => Math.min(globalThis.devicePixelRatio || 1, 2), antialias: false, standard: true},
    high: {pixelRatio: () => globalThis.devicePixelRatio || 1, antialias: true, standard: true},
};

export function webgl2Available() {
    try {
        const c = document.createElement('canvas');
        return !!c.getContext('webgl2');
    } catch {
        return false;
    }
}

const bufferCache = new Map(); // url → Promise<ArrayBuffer>: a view switch does not fetch the model again

function fetchModel(url) {
    if (!bufferCache.has(url)) {
        const p = fetch(url).then(r => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.arrayBuffer();
        });
        p.catch(() => bufferCache.delete(url));
        bufferCache.set(url, p);
        // keep the cache small: the last few models
        if (bufferCache.size > 4) bufferCache.delete(bufferCache.keys().next().value);
    }
    return bufferCache.get(url);
}

const ROLE_OF_KIND = {
    [KIND.walls]: 'wall', [KIND.floors]: 'floor', [KIND.slabs]: 'slab', [KIND.ceilings]: 'ceiling',
    [KIND.furniture]: 'furniture', [KIND.outdoor]: 'furniture', [KIND.openings]: 'opening', [KIND.lights]: 'light',
    [KIND.door]: 'opening', [KIND.window]: 'opening', [KIND.leaf]: 'opening',
};

const TAP_SLOP = 8; // px
const TAP_TIME = 600; // ms
const SWING_MS = 900;

export class HouseView {
    /**
     * @param {HTMLElement} container  the element the canvas goes into
     * @param {object} o
     * @param {'low'|'medium'|'high'} [o.quality]
     * @param {'auto'|'clay'|'colors'} [o.look]
     * @param {object} [o.colors]  {wall, floor, furniture, opening, accent} as CSS colour strings
     * @param {'off'|'mouse'|'on'} [o.orbit]
     * @param {boolean} [o.cameraEdit]  the editor's "adjust view" mode: orbit always on
     * @param {(e: object) => void} [o.onState]  storey changes, picks
     */
    constructor(container, o = {}) {
        this.container = container;
        this.opts = {quality: 'low', look: 'auto', colors: {}, orbit: 'off', cameraEdit: false, furniture: true, outdoor: true, autoRotate: false, ...o};
        this.onState = o.onState || (() => {});
        this.frames = 0; // frames drawn — render on demand keeps this still while nothing changes
        this.scene = new Scene();
        this.camera = new PerspectiveCamera(35, 1, 0.05, 1000);
        this.hemi = new HemisphereLight(0xffffff, 0x9a948a, 1.9);
        this.sun = new DirectionalLight(0xffffff, 1.4);
        this.scene.add(this.hemi, this.sun, this.sun.target);
        this.root = null;
        this.info = null;
        this.state = 'house';
        this.saved = {};
        this.anim = null;
        this._raf = 0;
        this._visible = true;
        this._pending = false;
        this._disposed = false;
        this._materials = new Map();
        this._createRenderer();
        this._observe();
    }

    // ---------- renderer ----------

    _createRenderer() {
        const tier = TIERS[this.opts.quality] || TIERS.low;
        const old = this.renderer;
        if (old) {
            this.controls?.dispose();
            this.controls = null;
            old.domElement.remove();
            old.dispose();
        }
        this.renderer = new WebGLRenderer({antialias: tier.antialias, alpha: true, powerPreference: 'default'});
        this.renderer.setClearColor(0x000000, 0);
        this.renderer.setPixelRatio(tier.pixelRatio());
        const c = this.renderer.domElement;
        c.style.display = 'block';
        c.style.width = '100%';
        c.style.height = '100%';
        c.style.touchAction = 'none';
        this.container.appendChild(c);
        c.addEventListener('pointerdown', this._onDown = e => this._pointerDown(e));
        c.addEventListener('pointerup', this._onUp = e => this._pointerUp(e));
        c.addEventListener('webglcontextlost', e => e.preventDefault());
        this._applyOrbit();
        this.resize();
    }

    _observe() {
        this._ro = new ResizeObserver(() => this.resize());
        this._ro.observe(this.container);
        // not on screen (scrolled away, another view, a closed popup): no frames
        this._io = new IntersectionObserver(entries => {
            this._visible = entries.some(e => e.isIntersecting);
            if (this._visible && this._pending) this.requestRender();
        });
        this._io.observe(this.container);
        this._onVis = () => {
            if (document.visibilityState === 'visible') this.requestRender();
        };
        document.addEventListener('visibilitychange', this._onVis);
    }

    resize() {
        const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        if (this.info && !this.anim && this._usingDefault) this._jumpTo(this._viewFor(this.state));
        this.requestRender();
    }

    requestRender() {
        if (this._disposed || this._raf) return;
        if (!this._visible || document.visibilityState === 'hidden') {
            this._pending = true;
            return;
        }
        this._pending = false;
        this._raf = requestAnimationFrame(t => this._frame(t));
    }

    _frame(now) {
        this._raf = 0;
        if (this._disposed) return;
        let more = false;
        if (this.anim) more = this._stepAnim(now) || more;
        if (this.controls) {
            if (this.opts.autoRotate && !this.anim) more = true;
            if (this.controls.update()) more = true;
        }
        this.renderer.render(this.scene, this.camera);
        this.frames++;
        if (more) this.requestRender();
    }

    // ---------- options ----------

    setOptions(o) {
        const prev = this.opts;
        this.opts = {...prev, ...o};
        if (o.quality && o.quality !== prev.quality) {
            const tierChanged = (TIERS[o.quality] || TIERS.low).antialias !== (TIERS[prev.quality] || TIERS.low).antialias;
            if (tierChanged) this._createRenderer();
            else {
                this.renderer.setPixelRatio((TIERS[o.quality] || TIERS.low).pixelRatio());
                this.resize();
            }
            this._materials.clear();
            this._applyMaterials();
        }
        if ((o.look && o.look !== prev.look) || o.colors) {
            this._materials.clear();
            this._applyMaterials();
        }
        if ('orbit' in o || 'cameraEdit' in o || 'autoRotate' in o) this._applyOrbit();
        if ('furniture' in o || 'outdoor' in o) this._applyVisibility();
        this.requestRender();
    }

    _applyOrbit() {
        const fine = globalThis.matchMedia?.('(pointer: fine)').matches;
        const on = this.opts.cameraEdit || this.opts.orbit === 'on' || (this.opts.orbit === 'mouse' && fine) || this.opts.autoRotate;
        if (on && !this.controls) {
            this.controls = new OrbitControls(this.camera, this.renderer.domElement);
            this.controls.enableDamping = true;
            this.controls.maxPolarAngle = Math.PI * 0.49;
            this.controls.addEventListener('change', () => {
                this._usingDefault = false;
                this.requestRender();
            });
            this.controls.addEventListener('start', () => this.onState({type: 'interaction'}));
            if (this.info) this._fitControls();
        } else if (!on && this.controls) {
            this.controls.dispose();
            this.controls = null;
        }
        if (this.controls) {
            // auto-rotate without free orbit: turning, but no dragging
            this.controls.enableRotate = this.controls.enableZoom = this.controls.enablePan = !!(this.opts.cameraEdit || this.opts.orbit === 'on' || (this.opts.orbit === 'mouse' && fine));
            this.controls.autoRotate = !!this.opts.autoRotate;
            this.controls.autoRotateSpeed = 1;
        }
        this.requestRender();
    }

    _fitControls() {
        if (!this.controls || !this.info) return;
        const r = this.info.radius;
        this.controls.minDistance = r * 0.2;
        this.controls.maxDistance = r * 6;
        this.controls.target.fromArray(this._lastView?.target || this.info.center);
        this.controls.update();
    }

    // ---------- loading ----------

    /** Load a GLB. Resolves to {mode: 'house'|'plain', storeys: [{id, name}]}. */
    async load(url) {
        const buffer = await fetchModel(url);
        if (this._disposed) return null;
        const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
        const gltf = await loader.parseAsync(buffer.slice(0), '');
        if (this._disposed) return null;
        this._clearModel();
        this.root = gltf.scene;
        this.scene.add(this.root);
        this.info = this._classify(this.root);
        this._fitScene();
        this._materials.clear();
        this._applyMaterials();
        this._applyVisibility();
        this._fitControls();
        this.state = 'house';
        this._usingDefault = true;
        this._jumpTo(this._viewFor('house'));
        this._applyStoreys(1, null, 'house');
        this.requestRender();
        return {mode: this.info.mode, storeys: this.info.storeys.map(s => ({id: s.id, name: s.name})), house: this.info.house};
    }

    _clearModel() {
        if (!this.root) return;
        this.scene.remove(this.root);
        this.root.traverse(o => {
            if (o.isMesh) {
                o.geometry.dispose();
                for (const m of [].concat(o.userData.originalMaterial || [])) m.dispose();
            }
        });
        for (const set of this._materials.values()) for (const m of Object.values(set)) m.dispose();
        this._materials.clear();
        this.root = null;
        this.info = null;
    }

    /** Read the semantics: storeys (levels grouped by elevation), and for every mesh its role and storey. */
    _classify(root) {
        root.updateMatrixWorld(true);
        const houseNode = root.getObjectByProperty('name', 'house') || root.children.find(c => isHouse(c.userData));
        const house = houseNode && isHouse(houseNode.userData) ? houseNode.userData : null;
        const meshes = [];
        const levelNodes = new Map();
        const walk = (o, ctx) => {
            const ud = o.userData || {};
            let next = ctx;
            if (ud.kind === KIND.level) {
                levelNodes.set(ud.id, o);
                next = {...ctx, level: ud.id};
            } else if (ROLE_OF_KIND[ud.kind]) {
                next = {...ctx, role: ROLE_OF_KIND[ud.kind], kind: ud.kind};
            }
            if (o.isMesh) {
                o.userData.originalMaterial = o.material;
                const glass = !!(o.material?.transparent || o.material?.name === 'glass');
                meshes.push({mesh: o, level: next.level ?? null, role: house ? (glass ? 'glass' : next.role || 'wall') : 'model', kind: next.kind ?? null});
            }
            for (const c of o.children) walk(c, next);
        };
        walk(root, {});
        let storeys = [];
        if (house) {
            const levels = [...levelNodes.values()].map(n => n.userData).sort((a, b) => a.elevation - b.elevation || a.elevationIndex - b.elevationIndex);
            storeys = groupStoreys(levels).map(s => ({...s, nodes: s.levels.map(id => levelNodes.get(id)), offset: 0, opacity: 1}));
            // levels Sweet Home 3D does not show in 3D stay hidden
            for (const [id, n] of levelNodes) if (!storeys.some(s => s.levels.includes(id))) n.visible = false;
        }
        const storeyOfLevel = new Map();
        storeys.forEach((s, i) => s.levels.forEach(id => storeyOfLevel.set(id, i)));
        for (const m of meshes) m.storey = m.level != null && storeyOfLevel.has(m.level) ? storeyOfLevel.get(m.level) : -1;
        // the default views frame the building (walls, floors), not the garden around it
        const STRUCTURE = new Set(['wall', 'floor', 'slab', 'ceiling']);
        const boxOf = list => {
            const b = new Box3();
            for (const m of list) b.expandByObject(m.mesh);
            return b;
        };
        storeys.forEach((s, i) => {
            const mine = meshes.filter(m => m.storey === i);
            const structure = mine.filter(m => STRUCTURE.has(m.role));
            s.box = boxOf(structure.length ? structure : mine);
            if (s.box.isEmpty()) for (const n of s.nodes) s.box.expandByObject(n);
        });
        const all = new Box3().setFromObject(root);
        const structure = house ? meshes.filter(m => STRUCTURE.has(m.role) && m.storey >= 0) : [];
        const box = structure.length ? boxOf(structure) : all.clone();
        const size = all.getSize(new Vector3());
        return {
            mode: house ? 'house' : 'plain',
            house,
            storeys,
            meshes,
            box,
            all,
            center: box.getCenter(new Vector3()).toArray(),
            radius: size.length() / 2 || 1,
            lift: Math.max(2, box.getSize(new Vector3()).y * 0.8),
        };
    }

    _fitScene() {
        const {all: box, radius} = this.info;
        const c = box.getCenter(new Vector3());
        this.camera.near = Math.max(0.01, radius / 200);
        this.camera.far = radius * 40;
        this.camera.updateProjectionMatrix();
        // a sun from the south-west, high
        this.sun.position.copy(c).add(new Vector3(-0.5, 1, 0.6).normalize().multiplyScalar(radius * 3));
        this.sun.target.position.copy(c);
    }

    // ---------- the look ----------

    _materialSet(storey) {
        let set = this._materials.get(storey);
        if (set) return set;
        const tier = TIERS[this.opts.quality] || TIERS.low;
        const Mat = tier.standard ? MeshStandardMaterial : MeshLambertMaterial;
        const extra = tier.standard ? {roughness: 0.92, metalness: 0} : {};
        const col = (css, fallback) => {
            const c = new Color(fallback);
            if (css) {
                try {
                    c.setStyle(css);
                } catch { /* keep the fallback */ }
            }
            return c;
        };
        const k = this.opts.colors || {};
        const wall = col(k.wall, '#f2efe9');
        const floor = col(k.floor, '#d9d2c5');
        const furniture = col(k.furniture, '#bfc5cc');
        const opening = col(k.opening, '#8796a8');
        const accent = col(k.accent, '#03a9f4');
        const look = this._look();
        const mk = (color, more = {}) => new Mat({color, side: DoubleSide, ...extra, ...more});
        set = {
            wall: mk(wall),
            ceiling: mk(wall),
            slab: mk(wall.clone().multiplyScalar(0.7)),
            floor: mk(floor),
            furniture: look === 'colors' ? mk(0xffffff, {vertexColors: true}) : mk(furniture),
            light: look === 'colors' ? mk(0xffffff, {vertexColors: true}) : mk(furniture.clone().lerp(accent, 0.25)),
            opening: look === 'colors' ? mk(0xffffff, {vertexColors: true}) : mk(opening),
            glass: mk(look === 'colors' ? 0xffffff : wall.clone().lerp(accent, 0.3), {transparent: true, opacity: 0.3, depthWrite: false, vertexColors: look === 'colors'}),
        };
        this._materials.set(storey, set);
        return set;
    }

    _look() {
        const l = this.opts.look;
        if (l === 'clay' || l === 'colors') return l;
        return this.info?.mode === 'plain' ? 'original' : 'clay';
    }

    _applyMaterials() {
        if (!this.info) return;
        const look = this._look();
        for (const m of this.info.meshes) {
            if (this.info.mode === 'plain') {
                m.mesh.material = look === 'original' || look === 'colors' ? m.mesh.userData.originalMaterial : this._materialSet(0).furniture;
                continue;
            }
            m.mesh.material = this._materialSet(m.storey)[m.role] || this._materialSet(m.storey).wall;
        }
        // the storeys' fade state lives on their materials
        if (this.info.storeys.length) this._applyStoreys(1, null, this.state);
        this.requestRender();
    }

    _applyVisibility() {
        if (!this.info) return;
        for (const m of this.info.meshes) {
            if (m.kind === KIND.furniture) m.mesh.visible = !!this.opts.furniture;
            else if (m.kind === KIND.outdoor) m.mesh.visible = !!this.opts.furniture && !!this.opts.outdoor;
        }
        this.requestRender();
    }

    // ---------- states: the house, a storey ----------

    get storeys() {
        return this.info ? this.info.storeys.map(s => ({id: s.id, name: s.name})) : [];
    }

    /** Saved views: {house: view, <storey id>: view}. */
    setCameras(saved) {
        this.saved = saved && typeof saved === 'object' ? saved : {};
        if (this.info && !this.anim) {
            this._usingDefault = !validView(this.saved[this.state]);
            this._jumpTo(this._viewFor(this.state));
        }
    }

    _storeyIndex(key) {
        if (!this.info || key === 'house' || key == null) return -1;
        return this.info.storeys.findIndex(s => s.id === key || s.levels.includes(key));
    }

    _viewFor(key) {
        const saved = validView(this.saved[key]);
        if (saved) return saved;
        const aspect = this.camera.aspect;
        const i = this._storeyIndex(key);
        if (i < 0) return houseView({min: this.info.box.min.toArray(), max: this.info.box.max.toArray()}, aspect);
        const s = this.info.storeys[i];
        return storeyView({min: s.box.min.toArray(), max: s.box.max.toArray()}, s.elevation, aspect);
    }

    /** The current camera, to be saved as a view. */
    getCamera() {
        const r = a => a.map(x => Math.round(x * 1000) / 1000);
        const target = this.controls ? this.controls.target.toArray() : this._lastView?.target || [0, 0, 0];
        return {position: r(this.camera.position.toArray()), target: r(target), fov: Math.round(this.camera.fov * 10) / 10};
    }

    /** Go to the house or a storey (a level id or the storey's id); animated unless told not to. */
    setState(key, {animate = true} = {}) {
        if (!this.info) return;
        const i = this._storeyIndex(key);
        const next = i < 0 ? 'house' : this.info.storeys[i].id;
        const view = this._viewFor(next);
        this._usingDefault = !validView(this.saved[next]);
        const from = this.state;
        this.state = next;
        const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (!animate || reduce || !this._lastView) {
            this.anim = null;
            this._applyStoreys(1, null, next);
            this._jumpTo(view);
        } else {
            this.anim = {
                t0: performance.now(), dur: SWING_MS, from: this._currentView(), to: view,
                storeys: this.info.storeys.map(s => ({offset: s.offset, opacity: s.opacity})),
            };
            this._applyStoreys(0, this.anim.storeys, next);
            if (this.controls) this.controls.enabled = false;
        }
        if (from !== next) this.onState({type: 'state', state: next});
        this.requestRender();
    }

    _currentView() {
        return {position: this.camera.position.toArray(), target: this.controls ? this.controls.target.toArray() : this._lastView.target, fov: this.camera.fov};
    }

    _jumpTo(view) {
        this._lastView = view;
        this.camera.position.fromArray(view.position);
        this.camera.fov = view.fov;
        this.camera.updateProjectionMatrix();
        this.camera.lookAt(new Vector3().fromArray(view.target));
        if (this.controls) {
            this.controls.target.fromArray(view.target);
            this.controls.update();
        }
        this.requestRender();
    }

    _stepAnim(now) {
        const a = this.anim;
        const t = Math.min(1, (now - a.t0) / a.dur);
        const e = easeInOutCubic(t);
        this._lastView = interpolateView(a.from, a.to, e);
        this.camera.position.fromArray(this._lastView.position);
        this.camera.fov = this._lastView.fov;
        this.camera.updateProjectionMatrix();
        this.camera.lookAt(new Vector3().fromArray(this._lastView.target));
        if (this.controls) this.controls.target.fromArray(this._lastView.target);
        this._applyStoreys(e, a.storeys, this.state);
        if (t >= 1) {
            this.anim = null;
            if (this.controls) {
                this.controls.enabled = true;
                this.controls.update();
            }
            this.onState({type: 'settled', state: this.state});
            return false;
        }
        return true;
    }

    /**
     * The storeys at progress e (0..1) of a transition towards `state`: those above the selected storey lift
     * away and fade; the selected storey (in the house view the top one) loses its ceilings. `from` holds each storey's offset and opacity at
     * the start (null: jump to the end state).
     */
    _applyStoreys(e, from, state) {
        if (!this.info || !this.info.storeys.length) return;
        const sel = this._storeyIndex(state);
        const lift = this.info.lift;
        this.info.storeys.forEach((s, i) => {
            const above = sel >= 0 && i > sel;
            const goal = above ? {offset: lift, opacity: 0} : {offset: 0, opacity: 1};
            const start = from ? from[i] : goal;
            s.offset = start.offset + (goal.offset - start.offset) * e;
            s.opacity = start.opacity + (goal.opacity - start.opacity) * e;
            for (const n of s.nodes) {
                n.position.y = s.offset;
                n.visible = s.opacity > 0.01;
            }
            const set = this._materialSet(i);
            const fading = s.opacity < 0.999;
            for (const [role, m] of Object.entries(set)) {
                const base = role === 'glass' ? 0.3 : 1;
                const transparent = role === 'glass' || fading;
                if (m.transparent !== transparent) {
                    m.transparent = transparent;
                    m.needsUpdate = true;
                }
                m.opacity = base * s.opacity;
                m.depthWrite = role !== 'glass' && !fading;
            }
        });
        // The house view looks into the top storey (a model without a roof would otherwise be a closed box);
        // a storey view opens the selected storey.
        const open = sel >= 0 ? sel : this.info.storeys.length - 1;
        for (const m of this.info.meshes) {
            if (m.kind === KIND.ceilings) m.mesh.visible = !(m.storey >= open);
        }
    }

    // ---------- taps ----------

    _pointerDown(e) {
        this._down = {x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId};
    }

    _pointerUp(e) {
        const d = this._down;
        this._down = null;
        if (!d || d.id !== e.pointerId) return;
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP || performance.now() - d.t > TAP_TIME) return;
        const hit = this.pick(e.clientX, e.clientY);
        this.onState({type: 'tap', ...hit});
    }

    /** What is under a point of the screen: {storey (id) | null, level, kind}. */
    pick(clientX, clientY) {
        if (!this.info) return {storey: null};
        const r = this.renderer.domElement.getBoundingClientRect();
        const ndc = new Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
        const ray = new Raycaster();
        ray.setFromCamera(ndc, this.camera);
        const targets = this.info.meshes.filter(m => m.mesh.visible && m.role !== 'glass' && this._shown(m.mesh)).map(m => m.mesh);
        const hit = ray.intersectObjects(targets, false)[0];
        if (!hit) return {storey: null};
        const m = this.info.meshes.find(x => x.mesh === hit.object);
        const s = m && m.storey >= 0 ? this.info.storeys[m.storey] : null;
        return {storey: s ? s.id : null, level: m?.level ?? null, kind: m?.kind ?? null, point: hit.point.toArray()};
    }

    _shown(o) {
        for (let p = o; p; p = p.parent) if (!p.visible) return false;
        return true;
    }

    // ---------- the end ----------

    dispose() {
        this._disposed = true;
        if (this._raf) cancelAnimationFrame(this._raf);
        this._ro?.disconnect();
        this._io?.disconnect();
        document.removeEventListener('visibilitychange', this._onVis);
        this.controls?.dispose();
        this._clearModel();
        const c = this.renderer.domElement;
        c.removeEventListener('pointerdown', this._onDown);
        c.removeEventListener('pointerup', this._onUp);
        c.remove();
        this.renderer.dispose();
        // give the context back at once: browsers allow only a handful per page
        this.renderer.forceContextLoss();
    }
}
