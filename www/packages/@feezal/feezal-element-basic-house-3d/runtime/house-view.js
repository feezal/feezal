// The three.js side of the 3D house view, loaded on demand by the element (never part of a dashboard that
// does not use it). Renders on demand: a frame only when the camera moves, an animation runs, the size or the
// look changes — a wall panel showing a still house draws nothing.
import {
    WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight, Color, Box3, Vector3, Vector2,
    MeshLambertMaterial, MeshStandardMaterial, Raycaster, DoubleSide, FrontSide, PCFShadowMap, MeshDepthMaterial, RGBADepthPacking,
    NoToneMapping, NeutralToneMapping, BufferGeometry, BufferAttribute, Mesh,
} from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {houseView, storeyView, roomView, roomCentre, interpolateView, easeInOutCubic, validView, groupStoreys} from './camera.js';
import {isHouse, KIND, autoLook, fromSourHouse} from '../format.js';
import {StateLayer} from './state-layer.js';
import {TIERS, tierShadows} from './tiers.js';
import {solarPosition, sunDirection, daylight, compassPlace} from './sun.js';
import {fetchModel, webgl2Available} from './plan.js';
import {NaturalLook, NATURAL} from './natural.js';
import {parseFloors} from './floors.js';
import {levelRooms, floorTriangles, roomSurfaces, roomSlopes} from './surfaces.js';
import {isRoof, partOfRoof, roofShape, findRidges, ridgeCap} from './roofs.js';
import {partOf, rangesIn, sameParts} from './parts.js';
import {Pictures, PICTURE_TIERS} from './pictures.js';
import {SlowClock} from './clock.js';
import {Labels} from './labels.js';

export {TIERS, tierShadows, webgl2Available};

const STRUCTURE_ROLES = new Set(['wall', 'floor', 'slab', 'ceiling']);
/** Does a mesh of this role belong to the building's shell (it casts the sun's shadow)? A natural floor is a floor. */
const isStructure = role => STRUCTURE_ROLES.has(role) || role === 'roof' || role.startsWith('floor:');
// the light of the clay and colors looks: a white sun, a white sky
const PLAIN_LIGHT = {sun: 0xffffff, sky: 0xffffff, bounce: 0x9a948a, sunIntensity: 1.4, skyIntensity: 1.9};
const SUN_EVERY_MS = 5 * 60 * 1000;
const LONG_PRESS_MS = 550;

const ROLE_OF_KIND = {
    [KIND.walls]: 'wall', [KIND.floors]: 'floor', [KIND.slabs]: 'slab', [KIND.ceilings]: 'ceiling',
    [KIND.furniture]: 'furniture', [KIND.outdoor]: 'furniture', [KIND.openings]: 'opening', [KIND.lights]: 'light',
    [KIND.door]: 'opening', [KIND.window]: 'opening', [KIND.leaf]: 'opening',
};

/**
 * What is drawn first of a storey that fades. The camera is always above it, so what lies higher or stands upright comes
 * before the floors, and its glass last: together with the depth they write, only the front of the storey is seen — the
 * floors and the slab would else be painted over the walls and the roof, and give way to them only when it stands.
 */
const FADE_RANK = {roof: 0, furniture: 1, opening: 1, light: 1, wall: 2, floor: 3, ceiling: 3, slab: 4, glass: 5};
const fadeOrder = storey => 10 * (storey + 1); // a storey after the one below, which is seen through it

const TAP_SLOP = 8; // px
const TAP_TIME = 600; // ms
const SWING_MS = 900;
const ROOM_SWING_MS = 800;
const ROOF_RIM = 0.3; // m: what is left of a roof on the storey that is looked into — where its slope starts
const ROOM_CUT = 1.05; // m above the floor: the walls between the camera and the room are cut there in a room view

/**
 * Note in the vertices of a roof piece where it starts and where it ends ([base, top] in metres, as the attribute
 * `fzRoof`): the storey view cuts each roof by that. Returns [base, top].
 */
function roofSpan(geometry, first, count, base, matrix = null) {
    const pos = geometry.attributes.position, p = new Vector3();
    let span = geometry.attributes.fzRoof;
    if (!span) geometry.setAttribute('fzRoof', (span = new BufferAttribute(new Float32Array(pos.count * 2), 2)));
    let top = -Infinity;
    for (let i = first; i < first + count; i++) {
        p.fromBufferAttribute(pos, i);
        top = Math.max(top, (matrix ? p.applyMatrix4(matrix) : p).y);
    }
    top += 0.01;
    for (let i = first; i < first + count; i++) span.setXY(i, base, top);
    return [base, top];
}

/** The page an element is on: its view, also from inside a component's shadow tree, or null (then: the window). */
function pageOf(node) {
    while (node) {
        const view = node.closest?.('feezal-view');
        if (view) return view;
        node = node.getRootNode?.().host;
    }
    return null;
}

const SOFT_EDGE = [0.1, 56]; // how wide the ground fades towards the element's edge: a share of the side, at most px

export class HouseView {
    /**
     * @param {HTMLElement} container  the element the canvas goes into
     * @param {object} o
     * @param {'low'|'medium'|'high'} [o.quality]
     * @param {'auto'|'clay'|'colors'|'natural'} [o.look]
     * @param {object|string} [o.floors]  the floors chosen for storeys and rooms in the natural look (floors.js parseFloors)
     * @param {object} [o.colors]  {wall, floor, furniture, opening, accent} as CSS colour strings
     * @param {'off'|'mouse'|'on'} [o.orbit]
     * @param {boolean} [o.cameraEdit]  the editor's "adjust view" mode: orbit always on
     * @param {(e: object) => void} [o.onState]  storey changes, picks
     */
    constructor(container, o = {}) {
        this.container = container;
        this.opts = {quality: 'low', look: 'auto', colors: {}, orbit: 'off', cameraEdit: false, furniture: true, outdoor: true, autoRotate: false, sun: 'auto', shadows: false, ...o};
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
        this._brought = false; // is the view shown one that was brought along (setState's `view`)?
        // the room view cuts the walls between the camera and the room (see _applyCut); null: no cut
        this._cutH = null;
        this._cutRoom = null;
        this._cutU = {
            fzOn: {value: 0}, fzY: {value: 0}, fzF: {value: new Vector2()}, fzD: {value: new Vector2(0, 1)},
            fzR: {value: 0}, fzSmax: {value: 0},
        };
        // a room view keeps the room clear of the side panel: the picture shifts left by half the panel's width
        this._inset = 0;
        this._insetGoal = 0;
        this._raf = 0;
        this._visible = true;
        this._pending = false;
        this._disposed = false;
        this._materials = new Map();
        this._own = new Map(); // storey → Map key → material: per-piece colours (glowing lamps, open leaves, blinds)
        this.stateLayer = null;
        this.clock = new SlowClock(() => this.mayMove); // what happens once in a while
        this.labels = new Labels(this); // over the picture: refuse bins that are due
        this._natural = null; // the floors and the ground of the natural look
        this._light = {sun: 1, sky: 1}; // the daylight's share (night dims both)
        this.sunInfo = {mode: 'fixed', elevation: null, azimuth: null};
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
            old.domElement.removeEventListener('pointerdown', this._onDown);
            old.domElement.removeEventListener('pointerup', this._onUp);
            old.domElement.removeEventListener('pointermove', this._onMove);
            old.domElement.removeEventListener('pointercancel', this._onCancel);
            old.domElement.removeEventListener('webglcontextlost', this._onLost);
            old.domElement.removeEventListener('webglcontextrestored', this._onRestored);
            old.domElement.remove();
            old.dispose();
        }
        this._mask = ''; // a new canvas has none
        this.renderer = new WebGLRenderer({antialias: tier.antialias, alpha: true, powerPreference: 'default'});
        this.renderer.setClearColor(0x000000, 0);
        this.renderer.setPixelRatio(tier.pixelRatio(this.opts));
        const c = this.renderer.domElement;
        c.style.display = 'block';
        c.style.width = '100%';
        c.style.height = '100%';
        c.style.touchAction = 'none';
        this.container.appendChild(c);
        c.addEventListener('pointerdown', this._onDown = e => this._pointerDown(e));
        c.addEventListener('pointerup', this._onUp = e => this._pointerUp(e));
        c.addEventListener('pointermove', this._onMove = e => this._pointerMove(e));
        c.addEventListener('pointercancel', this._onCancel = () => this._cancelPress());
        // A lost context (the GPU was reset, the browser reclaimed it): stop drawing and tell the element, which
        // builds the view again when the context comes back (or gives up waiting and builds it on a new canvas).
        this.contextLost = false;
        c.addEventListener('webglcontextlost', this._onLost = e => {
            e.preventDefault(); // allows the browser to restore it
            this.contextLost = true;
            if (this._raf) cancelAnimationFrame(this._raf);
            this._raf = 0;
            this._cancelPress();
            this.onState({type: 'contextlost'});
        });
        c.addEventListener('webglcontextrestored', this._onRestored = () => {
            this.contextLost = false;
            this.onState({type: 'contextrestored'});
        });
        this._applyOrbit();
        this._applyShadows();
        this.resize();
    }

    _observe() {
        this._ro = new ResizeObserver(() => this.resize());
        this._ro.observe(this.container);
        // not on screen (scrolled away, another view, a closed popup): no frames
        this._io = new IntersectionObserver(entries => {
            this._visible = entries.some(e => e.isIntersecting);
            if (this._visible && this._pending) this.requestRender();
            this.clock.sync();
        });
        this._io.observe(this.container);
        this._onVis = () => {
            if (document.visibilityState === 'visible') this.requestRender();
            this.clock.sync();
        };
        document.addEventListener('visibilitychange', this._onVis);
        // the user turns reduced motion on or off: auto-rotate follows
        this._motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
        this._onMotion = () => {
            this._applyOrbit();
            this.clock.sync();
        };
        this._motion?.addEventListener?.('change', this._onMotion);
    }

    resize() {
        const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this._applyInset();
        if (this.info && !this.anim && this._usingDefault) this._jumpTo(this._viewFor(this.state));
        this._softEdges();
        this.requestRender();
    }

    /**
     * The ground of the natural look often reaches beyond the picture. Where the element ends in the middle of the page it
     * would stop there in a straight line, so the picture fades out towards that side. Not where the element ends with the
     * page, and not when it has an edge of its own (a background, a border).
     */
    _softEdges() {
        if (!this.container) return; // a view without a page (tests)
        this._edgesAt = performance.now();
        const host = this.container.getRootNode().host || this.container;
        const cs = getComputedStyle(host);
        const framed = !/^(transparent|rgba\(.*, 0\))$/.test(cs.backgroundColor) || cs.backgroundImage !== 'none' || parseFloat(cs.borderTopWidth) > 0;
        let mask = '';
        if (this._natural?.ground && !framed) {
            const page = pageOf(host)?.getBoundingClientRect() || {left: 0, top: 0, right: innerWidth, bottom: innerHeight};
            const r = this.container.getBoundingClientRect();
            const [share, most] = SOFT_EDGE;
            const w = `min(${share * 100}%, ${most}px)`;
            const line = (to, first, last) => `linear-gradient(to ${to}, ${first ? `transparent, #000 ${w}` : '#000'}, ${last ? `#000 calc(100% - ${w}), transparent` : '#000'})`;
            const [left, right] = [r.left > page.left + 2, r.right < page.right - 2];
            const [top, bottom] = [r.top > page.top + 2, r.bottom < page.bottom - 2];
            mask = [(left || right) && line('right', left, right), (top || bottom) && line('bottom', top, bottom)].filter(Boolean).join(', ');
        }
        if (mask === this._mask) return;
        this._mask = mask;
        const {style} = this.renderer.domElement;
        style.maskImage = mask;
        style.maskComposite = mask ? 'intersect' : '';
    }

    /** May something move that nobody asked for (a lid, a bin that empties)? Not unseen, with reduced motion or on the tier low. */
    get mayMove() {
        return !this._disposed && this._visible !== false && document.visibilityState !== 'hidden' && !!(TIERS[this.opts.quality] || TIERS.low).standard
            && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    }

    requestRender() {
        if (this._disposed || this._raf) return;
        if (this.contextLost) return;
        if (this._probing || !this._visible || document.visibilityState === 'hidden') {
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
        if (performance.now() - this._edgesAt > 500) this._softEdges(); // the element may have been moved
        if (this.anim) more = this._stepAnim(now) || more;
        if (this.stateLayer?.animating) more = this.stateLayer.step(now) || more;
        if (this.controls) {
            if (this.controls.autoRotate && !this.anim) more = true;
            if (this.controls.update()) more = true;
        }
        // a static shadow map: drawn again only when the sun or the storeys moved, not with every camera move
        if (this._shadowDirty && this.renderer.shadowMap.enabled) {
            this.renderer.shadowMap.needsUpdate = true;
            this._shadowDirty = false;
            this.shadowUpdates = (this.shadowUpdates || 0) + 1;
        }
        this.renderer.render(this.scene, this.camera);
        this.labels.place();
        this.frames++;
        if (more) this.requestRender();
        else this.labels.settle();
    }

    // ---------- options ----------

    setOptions(o) {
        const prev = this.opts;
        this.opts = {...prev, ...o};
        if (o.quality && o.quality !== prev.quality) {
            const tierChanged = (TIERS[o.quality] || TIERS.low).antialias !== (TIERS[prev.quality] || TIERS.low).antialias;
            if (tierChanged) this._createRenderer();
            else {
                this.renderer.setPixelRatio((TIERS[o.quality] || TIERS.low).pixelRatio(this.opts));
                this.resize();
            }
            this._applyShadows();
            this._resetMaterials();
            this._applyMaterials();
            this.clock.sync();
        }
        if ('lowPixelRatio' in o && o.lowPixelRatio !== prev.lowPixelRatio && !(o.quality && o.quality !== prev.quality)) {
            this.renderer.setPixelRatio((TIERS[this.opts.quality] || TIERS.low).pixelRatio(this.opts));
            this.resize();
        }
        if ('shadows' in o && o.shadows !== prev.shadows) {
            this._applyShadows();
            this._resetMaterials();
            this._applyMaterials();
        }
        if ('sun' in o && o.sun !== prev.sun) this._updateSun();
        if ((o.look && o.look !== prev.look) || o.colors) {
            this._resetMaterials();
            this._applyMaterials();
        } else if ('floors' in o && this._natural) {
            // other floors: only the floors are built again — the materials, the ground and the patterns stay
            this._syncNatural();
            for (const m of this._natural.floors) m.mesh.material = this._materialFor(m);
            this._applyStoreys(1, null, this.state);
        }
        if ('orbit' in o || 'cameraEdit' in o || 'autoRotate' in o) this._applyOrbit();
        if ('furniture' in o || 'outdoor' in o) {
            this._applyVisibility();
            // a default view shows the garden while there is one
            if (this.info && !this.anim && this._usingDefault) this._jumpTo(this._viewFor(this.state));
        }
        this.requestRender();
    }

    // ---------- the tier probe ----------

    /** Resolves when the view is on screen (the probe measures nothing that is not drawn). */
    whenVisible() {
        if (this._visible && document.visibilityState !== 'hidden') return Promise.resolve();
        return new Promise(resolve => {
            const check = () => {
                if (this._disposed || (this._visible && document.visibilityState !== 'hidden')) {
                    clearInterval(t);
                    resolve();
                }
            };
            const t = setInterval(check, 250);
        });
    }

    /**
     * The frame rate of the loaded house in a configuration ({quality, shadows, lowPixelRatio}; see TIERS): `warmup`
     * frames to build the shaders and the shadow map, then `frames` timed frames, each render followed by a
     * one-pixel read-back so the GPU's work is counted. One frame per animation frame: the page stays responsive.
     * The view's own options are restored afterwards (the renderer, and so its anti-aliasing, stays as it is).
     */
    async measure(config, {frames = 6, warmup = 2} = {}) {
        if (!this.info || this._disposed) throw new Error('No house to measure');
        const keep = {quality: this.opts.quality, shadows: this.opts.shadows, lowPixelRatio: this.opts.lowPixelRatio};
        this._probing = true;
        if (this._raf) {
            cancelAnimationFrame(this._raf);
            this._raf = 0;
        }
        const apply = c => {
            this.opts = {...this.opts, ...c};
            this.renderer.setPixelRatio((TIERS[this.opts.quality] || TIERS.low).pixelRatio(this.opts));
            const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
            this.renderer.setSize(w, h, false);
            this._applyShadows();
            this._resetMaterials();
            this._applyMaterials();
        };
        const times = [];
        try {
            apply(config);
            const gl = this.renderer.getContext();
            const px = new Uint8Array(4);
            for (let i = 0; i < warmup + frames; i++) {
                await new Promise(r => requestAnimationFrame(r));
                if (this._disposed || this.contextLost) throw new Error('The view went away while measuring');
                if (this._shadowDirty && this.renderer.shadowMap.enabled) {
                    this.renderer.shadowMap.needsUpdate = true;
                    this._shadowDirty = false;
                }
                const t0 = performance.now();
                this.renderer.render(this.scene, this.camera);
                gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
                if (i >= warmup) times.push(performance.now() - t0);
                this.frames++;
            }
        } finally {
            if (!this._disposed && !this.contextLost) apply(keep);
            this._probing = false;
            this.requestRender();
        }
        times.sort((a, b) => a - b);
        const median = times[Math.floor(times.length / 2)] || 1000;
        return 1000 / Math.max(0.1, median);
    }

    // ---------- sun and shadows ----------

    /** Shadows on or off for the renderer, the sun and the meshes (only the structure casts; everything receives). */
    _applyShadows() {
        const tier = TIERS[this.opts.quality] || TIERS.low;
        const on = !!this.opts.shadows && tier.shadows !== 'never';
        this.renderer.shadowMap.enabled = on;
        this.renderer.shadowMap.type = PCFShadowMap;
        this.renderer.shadowMap.autoUpdate = false;
        this.sun.castShadow = on;
        if (on) {
            const size = tier.shadowMap || 1024;
            if (this.sun.shadow.mapSize.x !== size) {
                this.sun.shadow.map?.dispose();
                this.sun.shadow.map = null;
                this.sun.shadow.mapSize.set(size, size);
            }
            this.sun.shadow.bias = -0.0005;
            this.sun.shadow.normalBias = 0.02;
        }
        if (this.info) {
            for (const m of this.info.meshes) {
                m.mesh.castShadow = on && this.info.mode === 'house' && (isStructure(m.role) || !!m.casts);
                m.mesh.receiveShadow = on;
            }
            if (this._natural?.ground) this._natural.ground.receiveShadow = on;
            this._fitShadowCamera();
        }
        this._shadowDirty = true;
        this.requestRender();
    }

    get shadowsOn() {
        return this.renderer.shadowMap.enabled;
    }

    _fitShadowCamera() {
        if (!this.info) return;
        const r = this.info.radius * 1.1;
        const cam = this.sun.shadow.camera;
        cam.left = cam.bottom = -r;
        cam.right = cam.top = r;
        cam.near = 0.1;
        cam.far = r * 6;
        cam.updateProjectionMatrix();
    }

    /** Where the sun stands: from the house's compass and the clock ('real'), or fixed from the south-west. */
    _updateSun() {
        clearTimeout(this._sunTimer);
        if (!this.info) return;
        const c = this.info.frame.getCenter(new Vector3());
        const radius = this.info.radius;
        const place = compassPlace(this.info.house?.compass);
        const mode = this.opts.sun === 'fixed' || !place ? 'fixed' : 'real';
        let dir = new Vector3(-0.5, 1, 0.6).normalize();
        let light = {sun: 1, sky: 1};
        if (mode === 'real') {
            const now = this.opts.now ? new Date(this.opts.now) : new Date();
            const pos = solarPosition(now, place.latitude, place.longitude);
            dir = new Vector3(...sunDirection(pos, place.north));
            if (dir.y < 0.05) dir.y = 0.05; // below the horizon: no shadows from under the floor
            dir.normalize();
            light = daylight(pos.elevation);
            this.sunInfo = {mode, elevation: pos.elevation, azimuth: pos.azimuth};
            if (!this.opts.now) this._sunTimer = setTimeout(() => this._updateSun(), SUN_EVERY_MS);
        } else {
            this.sunInfo = {mode, elevation: null, azimuth: null};
        }
        this.sun.position.copy(c).add(dir.multiplyScalar(radius * 3));
        this.sun.target.position.copy(c);
        this._light = light;
        this._applyLight();
        this._shadowDirty = true;
        this.requestRender();
    }

    /** The sun's and the sky's colour and strength for the look, dimmed by the daylight; the tone mapping with it. */
    _applyLight() {
        const natural = this._look() === 'natural';
        const l = natural ? NATURAL : PLAIN_LIGHT;
        this.sun.color.set(l.sun);
        this.hemi.color.set(l.sky);
        this.hemi.groundColor.set(l.bounce);
        this.sun.intensity = l.sunIntensity * this._light.sun;
        this.hemi.intensity = l.skyIntensity * this._light.sky;
        // The natural look's sunlit white walls would burn out: the neutral curve leaves colours as they are and only
        // rolls the highlights off. Not on the low tier (its shaders stay as short as they are), and never in the
        // other looks.
        const tier = TIERS[this.opts.quality] || TIERS.low;
        this.renderer.toneMapping = natural && tier.standard ? NeutralToneMapping : NoToneMapping;
    }

    _applyOrbit() {
        const fine = globalThis.matchMedia?.('(pointer: fine)').matches;
        // reduced motion: no turning by itself
        const rotate = !!this.opts.autoRotate && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const on = this.opts.cameraEdit || this.opts.orbit === 'on' || (this.opts.orbit === 'mouse' && fine) || rotate;
        if (on && !this.controls) {
            this.controls = new OrbitControls(this.camera, this.renderer.domElement);
            this.controls.enableDamping = true;
            this.controls.maxPolarAngle = Math.PI * 0.49;
            this.controls.addEventListener('change', () => {
                if (this.turned || this.controls.autoRotate) this._usingDefault = false;
                // turning in a room: the walls in the way follow the camera
                if (this._cutH !== null && !this.anim) this._aimCut(this.camera.position);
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
            this.controls.autoRotate = rotate;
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
        this.info = this._classify(this.root, gltf.parser.associations);
        this._splitRoofs();
        this._fitScene();
        this.stateLayer = this.info.mode === 'house' ? new StateLayer(this) : null;
        this._findSurfaces();
        this._resetMaterials();
        this._applyMaterials();
        this._applyVisibility();
        this._applyShadows();
        this._updateSun();
        this._fitControls();
        this.state = 'house';
        this._usingDefault = true;
        this._jumpTo(this._viewFor('house'));
        this._applyStoreys(1, null, 'house');
        this.requestRender();
        return {mode: this.info.mode, storeys: this.info.storeys.map(s => ({id: s.id, name: s.name})), house: this.info.house, index: this.stateLayer?.index ?? null};
    }

    _clearModel() {
        if (!this.root) return;
        clearTimeout(this._sunTimer);
        this._natural?.dispose();
        this._natural = null;
        this.stateLayer?.dispose();
        this.stateLayer = null;
        this.labels.dispose();
        this.clock.clear();
        this._slope?.geometry.dispose();
        this._slope = null;
        for (const s of this.info?.storeys || []) s.roofDepth?.dispose();
        this.scene.remove(this.root);
        const textures = new Set();
        this.root.traverse(o => {
            if (o.isMesh) {
                o.geometry.dispose();
                for (const m of [].concat(o.userData.originalMaterial || [])) {
                    for (const t of Object.values(m)) if (t?.isTexture) textures.add(t);
                    m.dispose();
                }
            }
        });
        this.info?.pictures.dispose();
        for (const t of textures) {
            t.dispose();
            t.image?.close?.(); // a decoded image waits for no garbage collector
        }
        this._resetMaterials();
        this.root = null;
        this.info = null;
    }

    /**
     * Read the semantics: storeys (levels grouped by elevation), and for every mesh its role and storey.
     * `associations`: the loader's map from a mesh to its place in the file.
     */
    _classify(root, associations = new Map()) {
        root.updateMatrixWorld(true);
        const houseNode = root.getObjectByProperty('name', 'house') || root.children.find(c => isHouse(c.userData));
        const house = houseNode && isHouse(houseNode.userData) ? houseNode.userData : null;
        const meshes = [];
        const pictures = new Pictures();
        const levelNodes = new Map();
        // a part that moves belongs with its piece: indoor furniture, the garden, a lamp
        const kindOfPiece = new Map();
        root.traverse(o => {
            for (const p of Array.isArray(o.userData?.pieces) ? o.userData.pieces : []) if (p?.id && ROLE_OF_KIND[o.userData.kind]) kindOfPiece.set(p.id, o.userData.kind);
        });
        const walk = (o, ctx) => {
            const ud = o.userData || {};
            let next = ctx;
            if (ud.kind === KIND.level) {
                levelNodes.set(ud.id, o);
                next = {...ctx, level: ud.id};
            } else if (ROLE_OF_KIND[ud.kind]) {
                next = {...ctx, role: ROLE_OF_KIND[ud.kind], kind: ud.kind, pieces: Array.isArray(ud.pieces) ? ud.pieces : null};
            } else if (ud.kind === KIND.moving) {
                const kind = kindOfPiece.get(ud.piece) ?? KIND.furniture;
                next = {...ctx, role: ROLE_OF_KIND[kind], kind};
            }
            if (o.isMesh) {
                o.userData.originalMaterial = o.material;
                // a primitive with a picture on it (also one whose image is broken: the pieces name it)
                const at = associations.get(o)?.primitives ?? 0;
                const textured = !!house && !!next.role && !STRUCTURE_ROLES.has(next.role)
                    && (!!o.material?.map || !!next.pieces?.some(p => Array.isArray(p.ranges?.textured) && p.ranges.textured.some(t => t?.[0] === at)));
                if (textured) o.userData.textured = at;
                const glass = !textured && !!(o.material?.transparent || o.material?.name === 'glass');
                const rec = {mesh: o, level: next.level ?? null, role: house ? (glass ? 'glass' : next.role || 'wall') : 'model', kind: next.kind ?? null};
                // walls, floors, slabs and ceilings with colours of their own (the importer's have none)
                if (STRUCTURE_ROLES.has(rec.role) && o.geometry.attributes.color) rec.painted = true;
                if (textured) rec.picture = pictures.of(o.material);
                meshes.push(rec);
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
        // The point the camera turns about in the default views is the middle of the building, not of the garden around
        // it: of its walls and ceilings. (Terrace and garden only move the camera back a little: camera.js nearby.) Floors are only the fallback: terraces, a garden or a whole plot drawn as rooms
        // (often a separate level at the ground floor's elevation) have floors but no walls or ceilings, and would
        // pull the centre far off the house.
        const STRUCTURE = new Set(['wall', 'floor', 'slab', 'ceiling']);
        const BUILDING = new Set(['wall', 'ceiling']);
        const boxOf = list => {
            const b = new Box3();
            for (const m of list) b.expandByObject(m.mesh);
            return b;
        };
        const frame = list => {
            const building = boxOf(list.filter(m => BUILDING.has(m.role)));
            return building.isEmpty() ? boxOf(list.filter(m => STRUCTURE.has(m.role))) : building;
        };
        storeys.forEach((s, i) => {
            const mine = meshes.filter(m => m.storey === i);
            s.box = frame(mine);
            if (s.box.isEmpty()) s.box = boxOf(mine);
            if (s.box.isEmpty()) for (const n of s.nodes) s.box.expandByObject(n);
            // everything on the storey, with and without the garden: the default views show some of it around the building
            s.around = {garden: boxOf(mine), house: boxOf(mine.filter(m => m.kind !== KIND.outdoor))};
        });
        const all = new Box3().setFromObject(root);
        const box = house ? frame(meshes.filter(m => m.storey >= 0)) : all.clone();
        if (box.isEmpty()) box.copy(all);
        const size = all.getSize(new Vector3());
        return {
            mode: house ? 'house' : 'plain',
            house,
            storeys,
            meshes,
            pictures,
            box,
            all,
            center: box.getCenter(new Vector3()).toArray(),
            radius: size.length() / 2 || 1,
            lift: Math.max(2, box.getSize(new Vector3()).y * 0.8),
        };
    }

    /**
     * What the camera's range, the sun and its shadows are made for (`info.frame`): everything there is — or, where the
     * file tells the garden from the house (it has a `ground`), the building with some of the garden around it. A
     * meadow of eighty metres would otherwise blur the shadows and push the middle out of the house.
     */
    _findFrame() {
        const {info} = this;
        info.frame = info.all;
        if (!Number.isFinite(info.house?.ground?.elevation)) return;
        const b = new Box3();
        for (const m of info.meshes) if (m.storey >= 0 && ['wall', 'slab', 'ceiling'].includes(m.role)) b.expandByObject(m.mesh);
        if (b.isEmpty()) return;
        for (const s of info.storeys) if (s.roof) b.max.y = Math.max(b.max.y, s.roof.top);
        info.frame = b;
        info.radius = Math.min(info.radius, (b.getSize(new Vector3()).length() / 2) * 1.6);
        // in the house view one sees what stands above the ground
        info.ground = info.house.ground.elevation;
    }

    _fitScene() {
        this._findFrame();
        const {frame, radius} = this.info;
        const c = frame.getCenter(new Vector3());
        this.camera.near = Math.max(0.01, radius / 200);
        this.camera.far = radius * 40;
        this.camera.updateProjectionMatrix();
        // a sun from the south-west, high
        this.sun.position.copy(c).add(new Vector3(-0.5, 1, 0.6).normalize().multiplyScalar(radius * 3));
        this.sun.target.position.copy(c);
    }

    // ---------- roofs ----------

    /**
     * Roofs are furniture in the house file (a catalogue model per slope), merged with the rest of a level's
     * furniture. Here they become meshes of their own — the same vertices, their triangles taken out of the
     * furniture's index — so a storey view can take them away from above its rooms (see _applyStoreys). Where two
     * slopes stop short of meeting at the ridge, the slit is closed with a small piece of roof of its own.
     */
    _splitRoofs() {
        const info = this.info;
        if (info.mode !== 'house') return;
        const own = fromSourHouse(info.house);
        const shapes = [];
        const v = new Vector3();
        for (const rec of [...info.meshes]) {
            if (rec.storey < 0 || !(rec.role === 'furniture' || (own && rec.role === 'glass'))) continue;
            let node = rec.mesh.parent;
            while (node && !Array.isArray(node.userData?.pieces)) node = node.parent;
            const pieces = node?.userData.pieces || [];
            if (own) this._splitBuilding(rec, pieces);
            if (rec.role !== 'furniture' || rec.picture) continue;
            const roofs = pieces.filter(p => (own ? partOfRoof(p, info.storeys[rec.storey].elevation) : isRoof(p)) && p.ranges?.opaque);
            if (!roofs.length) continue;
            const split = this._takeOut(rec, roofs.map(p => p.ranges.opaque), 'roofs', {role: 'roof', roof: true, ...(own ? {building: true} : {})});
            if (!split) continue;
            const {mesh} = split, g = mesh.geometry;
            // the shape of each slope, from its vertices (a couple of thousand are plenty)
            const pos = g.attributes.position, col = g.attributes.color;
            for (const piece of roofs) {
                const [first, count] = piece.ranges.opaque;
                const points = [];
                const step = Math.max(1, Math.floor(count / 2000));
                for (let i = first; i < first + count; i += step) points.push(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).toArray());
                const shape = roofShape(points, piece.angle || 0);
                if (!shape) continue;
                // the slope's colour: the one most of its vertices have (the tiles, not the boards at its edges)
                const seen = new Map();
                let colour = [1, 1, 1], most = 0;
                for (let i = first; col && i < first + count; i += step) {
                    const c = [col.getX(i), col.getY(i), col.getZ(i)];
                    const key = c.map(x => Math.round(x * 64)).join();
                    const n = (seen.get(key) || 0) + 1;
                    seen.set(key, n);
                    if (n > most) [most, colour] = [n, c];
                }
                shapes.push({...shape, id: piece.id, level: rec.level, storey: rec.storey, kind: rec.kind, colour, base: piece.position?.[1] ?? shape.y0, closed: own && !isRoof(piece) || Number.isFinite(piece.eave)});
                if (own) roofSpan(g, first, count, isRoof(piece) ? piece.position?.[1] ?? shape.y0 : info.storeys[rec.storey].elevation, mesh.matrixWorld);
            }
        }
        // per storey: where its roofs start and end (the storey view cuts them just above their start)
        for (const s of shapes) {
            const st = info.storeys[s.storey];
            st.roof = st.roof ? {base: Math.min(st.roof.base, s.base), top: Math.max(st.roof.top, s.y1)} : {base: s.base, top: s.y1};
        }
        const levelNode = id => info.storeys.flatMap(s => s.nodes).find(n => n.userData.id === id);
        const caps = new Map(); // level → {position, normal, color, rec}
        // (a roof that says where its eave is was drawn as one, with its ridge)
        for (const ridge of findRidges(shapes.filter(x => !x.closed))) {
            const {a} = ridge;
            const {position, normal} = ridgeCap(ridge);
            if (!caps.has(a.level)) caps.set(a.level, {position: [], normal: [], color: [], of: a});
            const c = caps.get(a.level);
            c.position.push(...position);
            c.normal.push(...normal);
            for (let i = 0; i < position.length; i += 3) c.color.push(...a.colour);
            const st = info.storeys[a.storey];
            st.roof.top = Math.max(st.roof.top, ridge.y + ridge.rise);
        }
        for (const [level, c] of caps) {
            const node = levelNode(level);
            if (!node) continue;
            const g = new BufferGeometry();
            g.setAttribute('position', new BufferAttribute(new Float32Array(c.position), 3));
            g.setAttribute('normal', new BufferAttribute(new Float32Array(c.normal), 3));
            g.setAttribute('color', new BufferAttribute(new Float32Array(c.color), 3));
            g.computeBoundingSphere();
            if (own) roofSpan(g, 0, c.position.length / 3, c.of.base);
            const mesh = new Mesh(g);
            mesh.name = 'roof-ridges';
            node.add(mesh);
            info.meshes.push({mesh, level, role: 'roof', kind: c.of.kind, storey: c.of.storey, roof: true, ridge: true, ...(own ? {building: true} : {})});
        }
        this.ridges = caps.size ? [...caps.keys()] : [];
    }

    /** Take the triangles of some vertex ranges out of a merged mesh, into a mesh of their own over the same vertices. */
    _takeOut(rec, ranges, name, more) {
        const index = rec.mesh.geometry.index;
        if (!index) return null;
        const inside = i => ranges.some(([first, count]) => i >= first && i < first + count);
        const keep = [], take = [];
        const idx = index.array;
        for (let i = 0; i < idx.length; i += 3) (inside(idx[i]) ? take : keep).push(idx[i], idx[i + 1], idx[i + 2]);
        if (!take.length) return null;
        const g = new BufferGeometry();
        for (const [key, attr] of Object.entries(rec.mesh.geometry.attributes)) g.setAttribute(key, attr);
        g.setIndex(new BufferAttribute(new idx.constructor(take), 1));
        rec.mesh.geometry.setIndex(new BufferAttribute(new idx.constructor(keep), 1));
        rec.mesh.geometry.computeBoundingSphere();
        g.boundingSphere = rec.mesh.geometry.boundingSphere.clone();
        const mesh = new Mesh(g, rec.mesh.material);
        mesh.name = name;
        mesh.userData = sameParts(rec.mesh);
        // the furniture's mesh carries the transform its vertices are stored in
        mesh.position.copy(rec.mesh.position);
        mesh.quaternion.copy(rec.mesh.quaternion);
        mesh.scale.copy(rec.mesh.scale);
        rec.mesh.parent.add(mesh);
        mesh.updateMatrixWorld(true);
        const split = {...rec, mesh, ...more};
        this.info.meshes.push(split);
        return split;
    }

    /**
     * What is building among the pieces of a merged mesh, and no furniture: the stairs, and the glass (and pictures) of the
     * stairs and of the roofs (one mesh per roof: its glass goes as a whole in a storey view). The roofs follow in _splitRoofs.
     */
    _splitBuilding(rec, pieces) {
        const stairs = pieces.filter(p => p.staircase === true).flatMap(p => rangesIn(p, rec.mesh));
        if (stairs.length) this._takeOut(rec, stairs, 'stairs', {building: true});
        if (partOf(rec.mesh) === 'opaque') return;
        const level = this.info.storeys[rec.storey].elevation;
        for (const p of pieces) {
            if (!partOfRoof(p, level)) continue;
            for (const range of rangesIn(p, rec.mesh)) {
                const pane = this._takeOut(rec, [range], 'roof-glass', {building: true});
                if (pane) pane.pane = roofSpan(pane.mesh.geometry, ...range, isRoof(p) ? p.position?.[1] ?? level : level, pane.mesh.matrixWorld);
            }
        }
    }

    /** The height (in the house, its storey not lifted) a roof with a span of its own is cut at now. */
    _roofCutAt(s, [base, top]) {
        const u = s.roofU;
        if (!u?.fzRoofOn.value) return top;
        return top + (Math.min(Math.max(u.fzRoofSel.value, base) + ROOF_RIM, top) - top) * u.fzRoofT.value;
    }

    // ---------- the floors as the file cut them ----------

    /**
     * Where a room's floor is smaller than its polygon (a stair well), and the bits of floor between the rooms (in the
     * doorways): read once from the file's floor meshes, for the natural floors (`info.surfaces`) and the state layer
     * (`surface` of a room in its index).
     */
    _findSurfaces() {
        this.info.surfaces = new Map();
        this.info.slopes = new Map(); // room id → the slopes over it, from a file that has them
        for (const node of this.info.storeys.flatMap(s => s.nodes)) {
            const rooms = levelRooms(node).filter(r => !r.drawn).map(r => r.room);
            const colourOf = r => new Color(r.floor?.color || r.floorColor || '#ffffff').toArray();
            for (const [id, s] of roomSurfaces(rooms, floorTriangles(node), colourOf)) this.info.surfaces.set(id, s);
            if (fromSourHouse(this.info.house)) for (const [id, s] of roomSlopes(rooms, node)) this.info.slopes.set(id, s);
        }
        for (const room of this.stateLayer?.index.rooms || []) {
            const cut = this.info.surfaces.get(room.id)?.cut;
            if (!cut) continue;
            const points = Array.from({length: cut.length / 3}, (_, i) => [cut[i * 3], cut[i * 3 + 2]]);
            room.surface = {points, tris: Array.from({length: points.length / 3}, (_, i) => [i * 3, i * 3 + 1, i * 3 + 2])};
        }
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
        if (look === 'natural') {
            // its own colours, not the theme's: a white wall stays white on a dark dashboard
            const own = () => mk(0xffffff, {vertexColors: true});
            set = {
                wall: mk(NATURAL.wall),
                ceiling: mk(NATURAL.ceiling),
                slab: mk(NATURAL.slab),
                floor: mk(NATURAL.slab),
                furniture: own(),
                light: own(),
                opening: own(),
                roof: own(),
                glass: mk(0xffffff, {transparent: true, opacity: 0.3, depthWrite: false, vertexColors: true}),
            };
            set.wall.userData.fzTop = NATURAL.wallTop;
            this._addPainted(set, own);
            this._materials.set(storey, set);
            return set;
        }
        set = {
            wall: mk(wall),
            ceiling: mk(wall),
            slab: mk(wall.clone().multiplyScalar(0.7)),
            floor: mk(floor),
            furniture: look === 'colors' ? mk(0xffffff, {vertexColors: true}) : mk(furniture),
            roof: look === 'colors' ? mk(0xffffff, {vertexColors: true}) : mk(furniture),
            light: look === 'colors' ? mk(0xffffff, {vertexColors: true}) : mk(furniture.clone().lerp(accent, 0.25)),
            opening: look === 'colors' ? mk(0xffffff, {vertexColors: true}) : mk(opening),
            glass: mk(look === 'colors' ? 0xffffff : wall.clone().lerp(accent, 0.3), {transparent: true, opacity: 0.3, depthWrite: false, vertexColors: look === 'colors'}),
        };
        if (look === 'colors') this._addPainted(set, () => mk(0xffffff, {vertexColors: true}));
        this._materials.set(storey, set);
        return set;
    }

    /** The structure's materials in the file's own colours ("wall:own", …), where a mesh of the house has any. */
    _addPainted(set, make) {
        for (const role of new Set(this.info?.meshes.filter(m => m.painted).map(m => m.role))) {
            const m = (set[`${role}:own`] = make());
            // a file that has colours may have painted the tops dark itself: never lighter than this, but not darker twice
            if (set[role].userData.fzTop) m.userData.fzTop = `min(diffuseColor.rgb, vec3(${NATURAL.wallTopOwn.toFixed(3)}))`;
            // a roof lies on its walls: where both have the same plane but not the same colour, the roof is what shows
            if (role === 'wall') Object.assign(m, {polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1});
        }
    }

    /** Drop the material sets and the per-piece materials (a new look, tier or theme). */
    _resetMaterials() {
        for (const set of this._materials.values()) for (const m of Object.values(set)) m.dispose();
        this._materials.clear();
        for (const own of this._own.values()) for (const m of own.values()) m.dispose();
        this._own.clear();
    }

    /** The shared material a mesh of the house gets by its role (or the material of `role` on storey 0). */
    _roleMaterial(mesh, role = null) {
        const rec = mesh ? this.info?.meshes.find(x => x.mesh === mesh) : null;
        const set = this._materialSet(rec && rec.storey >= 0 ? rec.storey : 0);
        return rec?.picture ? this._materialFor(rec) : set[rec?.role || role] || set.wall;
    }

    /** A material of its own for a piece on a storey, made once per key; it fades with its storey. */
    _ownMaterial(storey, key, make) {
        let own = this._own.get(storey);
        if (!own) this._own.set(storey, (own = new Map()));
        if (!own.has(key)) own.set(key, make());
        return own.get(key);
    }

    _look() {
        const l = this.opts.look;
        if (l === 'clay' || l === 'colors') return l;
        if (l === 'natural' && this.info?.mode === 'house') return l;
        return this.info?.mode === 'plain' ? 'original' : autoLook(this.info?.house);
    }

    /**
     * The material of a mesh of the house: by its role; a natural floor's by its kind and a picture's by its image, made
     * when first asked for. (The look clay shows no picture, as it shows no colour.)
     */
    _materialFor(m) {
        const set = this._materialSet(m.storey);
        if (m.natural && !set[m.role]) {
            const tier = TIERS[this.opts.quality] || TIERS.low;
            const map = this._natural.texture(m.role.slice(6));
            const more = {color: 0xffffff, side: DoubleSide, vertexColors: true, map};
            set[m.role] = tier.standard ? new MeshStandardMaterial({...more, roughness: 0.92, metalness: 0}) : new MeshLambertMaterial(more);
        }
        if (m.picture && this._look() !== 'clay') {
            const key = `${m.role}:picture:${m.picture.key}`;
            const tier = TIERS[this.opts.quality] || TIERS.low;
            const more = {side: DoubleSide, ...m.picture.look(PICTURE_TIERS[this.opts.quality] || PICTURE_TIERS.low)};
            return (set[key] ||= tier.standard ? new MeshStandardMaterial({...more, roughness: 0.92, metalness: 0}) : new MeshLambertMaterial(more));
        }
        return (m.painted && set[`${m.role}:own`]) || set[m.role] || set.wall;
    }

    /** The natural look's floors and ground: there in that look (built for the tier and the floors chosen), else gone. */
    _syncNatural() {
        if (!this.info) return;
        if (this._look() !== 'natural') {
            this._natural?.dispose();
            this._natural = null;
            this._softEdges();
            return;
        }
        const tier = TIERS[this.opts.quality] || TIERS.low;
        this._natural ||= new NaturalLook(this);
        this._natural.build({patterns: tier.standard, floors: parseFloors(this.opts.floors)});
        const on = this.renderer.shadowMap.enabled;
        for (const m of this._natural.floors) {
            m.mesh.castShadow = on;
            m.mesh.receiveShadow = on;
        }
        if (this._natural.ground) this._natural.ground.receiveShadow = on;
        this._softEdges();
        this._shadowDirty = true;
        this.requestRender();
    }

    _applyMaterials() {
        if (!this.info) return;
        const look = this._look();
        this._syncNatural();
        this._applyLight();
        for (const m of this.info.meshes) {
            if (this.info.mode === 'plain') {
                m.mesh.material = look === 'original' || look === 'colors' ? m.mesh.userData.originalMaterial : this._materialSet(0).furniture;
                continue;
            }
            m.mesh.material = this._materialFor(m);
        }
        // the storeys' fade state lives on their materials
        if (this.info.storeys.length) this._applyStoreys(1, null, this.state);
        this.stateLayer?.refresh();
        this.requestRender();
    }

    _applyVisibility() {
        if (!this.info) return;
        for (const m of this.info.meshes) {
            if (m.building) m.mesh.visible = this._buildingShown(m);
            else if (m.kind === KIND.furniture || m.kind === KIND.outdoor) m.mesh.visible = this._pieceShown(m);
        }
        this._natural?.syncGround();
        this.stateLayer?.syncPictures();
        this.requestRender();
    }

    /** Is a mesh of the furniture or the garden shown: switched on, and not away (bags that are not out, see bins.js)? */
    _pieceShown(m) {
        return !m.away && !!this.opts.furniture && (m.kind !== KIND.outdoor || !!this.opts.outdoor);
    }

    /** Roofs and stairs stay without the furniture; outdoors they go with the garden, a roof's glass with its roof. */
    _buildingShown(m) {
        if (m.kind === KIND.outdoor && !this.opts.outdoor) return false;
        return !m.pane || this._roofCutAt(this.info.storeys[m.storey], m.pane) > m.pane[1] - 1e-3;
    }

    // ---------- states: the house, a storey ----------

    get storeys() {
        return this.info ? this.info.storeys.map(s => ({id: s.id, name: s.name})) : [];
    }

    /** Saved views: {house: view, <storey id>: view}. */
    setCameras(saved) {
        this.saved = saved && typeof saved === 'object' ? saved : {};
        if (this.info && !this.anim) {
            this._brought = false;
            this._usingDefault = !validView(this.saved[this.state]);
            this._jumpTo(this._viewFor(this.state));
        }
    }

    _storeyIndex(key) {
        if (!this.info || key === 'house' || key == null) return -1;
        const room = this._room(key);
        if (room) return room.storey ?? -1;
        return this.info.storeys.findIndex(s => s.id === key || s.levels.includes(key));
    }

    /** The room a state key means ("room:<id>"), or null. */
    _room(key) {
        if (typeof key !== 'string' || !key.startsWith('room:')) return null;
        const r = this.stateLayer?.index.room(key.slice(5));
        return r && r.polygon?.length >= 3 && r.storey != null ? r : null;
    }

    _viewFor(key) {
        const saved = validView(this.saved[key]);
        if (saved) return saved;
        const aspect = this.camera.aspect;
        const room = this._room(key);
        if (room) return roomView(room.polygon, room.floorElevation || 0, aspect);
        const i = this._storeyIndex(key);
        if (i < 0) {
            const {min, max} = this.info.box;
            const low = this.info.ground === undefined ? min.y : Math.min(Math.max(min.y, this.info.ground), max.y);
            return houseView({min: [min.x, low, min.z], max: max.toArray()}, aspect, this._around(this.info.storeys));
        }
        const s = this.info.storeys[i];
        return storeyView({min: s.box.min.toArray(), max: s.box.max.toArray()}, s.elevation, aspect, this._around([s]));
    }

    /** The bounds of everything shown on these storeys, the garden included while it is shown; null in a plain model. */
    _around(storeys) {
        const garden = this.opts.furniture && this.opts.outdoor;
        const box = new Box3();
        for (const s of storeys) box.union(garden ? s.around.garden : s.around.house);
        return box.isEmpty() ? null : {min: box.min.toArray(), max: box.max.toArray()};
    }

    /** The current camera, to be saved as a view. */
    getCamera() {
        const r = a => a.map(x => Math.round(x * 1000) / 1000);
        const target = this.controls ? this.controls.target.toArray() : this._lastView?.target || [0, 0, 0];
        return {position: r(this.camera.position.toArray()), target: r(target), fov: Math.round(this.camera.fov * 10) / 10};
    }

    /**
     * Go to the house, a storey (a level id or the storey's id) or into a room ("room:<id>": its storey opens, the
     * walls are cut low, the other rooms dim); animated unless told not to. `view`: a view to go to instead of the saved
     * or default one of that state (one the user had turned to, see ownView).
     */
    setState(key, {animate = true, view: own = null} = {}) {
        if (!this.info) return;
        const room = this._room(key);
        const i = this._storeyIndex(key);
        const next = room ? `room:${room.id}` : i < 0 ? 'house' : this.info.storeys[i].id;
        const view = own || this._viewFor(next);
        this._brought = !!own;
        this._usingDefault = !own && !validView(this.saved[next]);
        const from = this.state;
        this.state = next;
        const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const inset = room ? this._insetGoal : 0;
        if (!animate || reduce || !this._lastView) {
            this.anim = null;
            this._inset = inset;
            this._applyInset();
            this._applyStoreys(1, null, next);
            this._jumpTo(view);
        } else {
            this.anim = {
                t0: performance.now(), dur: room || this._room(from) ? ROOM_SWING_MS : SWING_MS, from: this._currentView(), to: view,
                storeys: this.info.storeys.map(s => ({offset: s.offset, opacity: s.opacity, roofCut: s.roofCut ?? null, roofT: s.roofU?.fzRoofT.value ?? 0, roofSel: s.roofU?.fzRoofSel.value ?? 0})),
                cut: this._cutH, cutStorey: this._cutStorey, inset: [this._inset, inset],
            };
            this._applyStoreys(0, this.anim.storeys, next);
            if (this.controls) this.controls.enabled = false;
        }
        this.stateLayer?.setFocus(room ? room.id : null);
        if (from !== next) this.onState({type: 'state', state: next});
        this.requestRender();
    }

    /** The width (px) a side panel covers on the right of the view; a room view centres its room beside it. */
    setInset(px) {
        this._insetGoal = Math.max(0, px || 0);
        if (!this.anim && this._room(this.state)) {
            this._inset = this._insetGoal;
            this._applyInset();
            this.requestRender();
        }
    }

    _applyInset() {
        const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
        if (this._inset > 0.5) this.camera.setViewOffset(w, h, this._inset / 2, 0, w, h);
        else if (this.camera.view?.enabled) this.camera.clearViewOffset();
    }

    /** Has the camera been moved by hand since the view shown was reached? */
    get turned() {
        const v = this._lastView;
        if (!this.controls || this.controls.autoRotate || this.anim || !v) return false;
        const p = new Vector3().fromArray(v.position), t = new Vector3().fromArray(v.target);
        const eps = 0.005 * p.distanceTo(t);
        return this.camera.position.distanceTo(p) > eps || this.controls.target.distanceTo(t) > eps;
    }

    /** The view shown when it is not the one of the state itself: turned by hand (or brought back, see setState), else null. */
    ownView() {
        if (this.anim) return this._brought ? this.anim.to : null;
        return this.turned || this._brought ? this._currentView() : null;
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
        this._inset = a.inset[0] + (a.inset[1] - a.inset[0]) * e;
        this._applyInset();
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
        const ownRoofs = fromSourHouse(this.info.house);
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
            const own = [...(this._own.get(i)?.values() || [])].map(m => [m.userData.glass ? 'glass' : 'own', m]);
            for (const [role, m] of [...Object.entries(set), ...own]) {
                const base = (role === 'glass' ? 0.3 : 1) * (m.userData.fzFade ?? 1);
                const transparent = role === 'glass' || fading || base < 0.999;
                if (m.transparent !== transparent) {
                    m.transparent = transparent;
                    m.needsUpdate = true;
                }
                m.opacity = base * s.opacity;
                m.depthWrite = role !== 'glass';
            }
            if (fading || s.fading) {
                for (const m of this.info.meshes) if (m.storey === i) m.mesh.renderOrder = fading ? fadeOrder(i) + (FADE_RANK[m.role.split(':')[0]] ?? 1) : 0;
            }
            s.fading = fading;
            this.stateLayer?.fade(i, s.opacity, fading ? fadeOrder(i) : 0);
            // The roofs of the storey looked into, and of the storeys below that reach up into it, come down to a rim
            // just above where they start: the rooms under the slopes are open, and one still sees where the slope
            // begins. They come down while the camera swings in and rise again as it swings out.
            if (s.roof) {
                const whole = s.roof.top + 0.05;
                const cut = sel >= 0 && i <= sel ? Math.max(this.info.storeys[sel].elevation, s.roof.base) + ROOF_RIM : whole;
                const begin = from && from[i].roofCut != null ? from[i].roofCut : from ? whole : cut;
                s.roofCut = begin + (Math.min(cut, whole) - begin) * e;
                s.roofU ||= {fzRoofOn: {value: 0}, fzRoofY: {value: 0}, fzRoofT: {value: 0}, fzRoofSel: {value: 0}, fzRoofLift: {value: 0}};
                s.roofU.fzRoofOn.value = s.roofCut < whole - 1e-3 ? 1 : 0;
                s.roofU.fzRoofY.value = s.roofCut + s.offset;
            }
            // In a house from SourHouse3D each roof comes down by itself, to a rim above its own start: the garage's
            // roof is not cut at the porch's height, nor the porch's at the eave.
            if (ownRoofs && (s.roof || this.info.meshes.some(m => m.pane && m.storey === i))) {
                const u = (s.roofU ||= {fzRoofOn: {value: 0}, fzRoofY: {value: 0}, fzRoofT: {value: 0}, fzRoofSel: {value: 0}, fzRoofLift: {value: 0}});
                const down = sel >= 0 && i <= sel ? 1 : 0, was = from ? from[i].roofT : down;
                const at = down ? this.info.storeys[sel].elevation : u.fzRoofSel.value;
                u.fzRoofT.value = was + (down - was) * e;
                u.fzRoofSel.value = was > 0 && from ? from[i].roofSel + (at - from[i].roofSel) * e : at;
                u.fzRoofOn.value = u.fzRoofT.value > 1e-3 ? 1 : 0;
                u.fzRoofLift.value = s.offset;
            }
        });
        this._shadowDirty = true; // the storeys may have moved: the shadows move with them (drawn at the next frame)
        // The house view looks into the top storey (a model without a roof would otherwise be a closed box);
        // a storey view opens the selected storey.
        const open = sel >= 0 ? sel : this.info.storeys.length - 1;
        for (const m of this.info.meshes) {
            if (m.kind === KIND.ceilings) m.mesh.visible = !(m.storey >= open);
            else if (m.pane) m.mesh.visible = this._buildingShown(m);
        }
        this._applyCut(e, from, state, sel);
        this._syncSlope(this._room(state));
    }

    /**
     * In a room view under the roof the slopes over the room are there, seen from inside only: the one opposite the camera
     * closes the room, the one the camera looks over (or down on) is not drawn and hides nothing. Not on the tier low.
     */
    _syncSlope(room) {
        const tier = TIERS[this.opts.quality] || TIERS.low;
        const slope = room && tier.standard ? this.info.slopes?.get(room.id) : null;
        if (this._slope && this._slope.userData.slope !== slope) {
            this._slope.removeFromParent();
            this._slope.geometry.dispose();
            this._slope = null;
        }
        if (!slope) return;
        if (!this._slope) {
            const g = new BufferGeometry();
            g.setAttribute('position', new BufferAttribute(new Float32Array(slope.position), 3));
            const color = slope.color?.flatMap((_, i) => (i % 3 ? [] : [0, 1, 2].flatMap(() => slope.color.slice(i, i + 3))));
            if (color) g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
            g.computeVertexNormals();
            this._slope = new Mesh(g);
            this._slope.name = `slope:${room.id}`;
            this._slope.userData = {slope, room: room.id, level: room.level};
            this.info.storeys[room.storey].nodes.find(n => n.userData.id === room.level)?.add(this._slope);
        }
        this._slope.material = this._ownMaterial(room.storey, 'slope', () => {
            const set = this._materialSet(room.storey);
            const m = (slope.color && set['ceiling:own'] || set.ceiling).clone();
            m.side = FrontSide;
            return m;
        });
    }

    /**
     * A room view gets the walls out of the way that stand between the camera and the room — the room's own wall on
     * the camera's side, and any wall in front of it the view down into the room crosses — by cutting them (with
     * their doors and windows) at ROOM_CUT above the floor; every other wall keeps its full height. The cut comes down
     * while the camera swings in and rises as it swings out. It is decided in the walls' shader from a few uniforms
     * (no per-wall data needed: the walls of a level are one mesh), and follows the camera while it is turned.
     */
    _applyCut(e, from, state, sel) {
        const room = this._room(state);
        const top = i => (this.info.storeys[i]?.box.max.y ?? 0) + 0.05;
        const a = from ? this.anim : null;
        // where the cut starts (the storey it was on, or none) and where it goes
        let storey = room ? sel : a?.cut != null ? a.cutStorey : -1;
        let h = null;
        if (storey >= 0) {
            const goal = room ? (room.floorElevation || 0) + ROOM_CUT : top(storey);
            const start = a ? (a.cut != null && a.cutStorey === storey ? a.cut : top(storey)) : goal;
            h = start + (goal - start) * e;
            if (!room && e >= 1) h = null;
        }
        if (h === null) storey = -1;
        if (room) this._cutRoom = {room, top: top(storey)};
        this._cutH = h;
        this._cutStorey = storey;
        const u = this._cutU;
        u.fzOn.value = h === null ? 0 : 1;
        u.fzY.value = h ?? 0;
        if (h === null) {
            this._cutRoom = null;
        } else if (this._cutRoom) {
            // decided from where the camera ends up (during a swing: the view it swings to)
            const to = a?.to?.position;
            this._aimCut(to ? new Vector3(...to) : this.camera.position);
        }
        this._installCut();
    }

    /** The walls in the way, from a camera position: the corridor from the room towards the camera (horizontally). */
    _aimCut(cam) {
        const c = this._cutRoom;
        if (!c) return;
        const poly = c.room.polygon;
        const [fx, fz] = roomCentre(poly);
        let dx = cam.x - fx, dz = cam.z - fz;
        const len = Math.hypot(dx, dz);
        if (len < 1e-6) [dx, dz] = [0, 1];
        else [dx, dz] = [dx / len, dz / len];
        // the room's half width across the view, and how far its near side reaches towards the camera
        let r = 0, near = 0;
        for (const [x, z] of poly) {
            const qx = x - fx, qz = z - fz;
            r = Math.max(r, Math.abs(qx * dz - qz * dx));
            near = Math.max(near, qx * dx + qz * dz);
        }
        // a wall in front of the room hides its floor as far as the wall's height reaches down the line of sight
        const floor = c.room.floorElevation || 0;
        const elevation = Math.atan2(Math.max(0.1, cam.y - floor), Math.max(0.1, len));
        const reach = Math.min(len, near + 0.3 + (c.top - floor) / Math.tan(elevation));
        const u = this._cutU;
        u.fzF.value.set(fx, fz);
        u.fzD.value.set(dx, dz);
        u.fzR.value = Math.max(0, r - 0.02); // the side walls (at the room's half width) stay
        u.fzSmax.value = reach;
        this.requestRender();
    }

    /** Is a world point of a wall, door or window cut away now (the shader's rule, for picking)? */
    _isCut(p) {
        const u = this._cutU;
        if (!u.fzOn.value || p.y <= u.fzY.value) return false;
        const qx = p.x - u.fzF.value.x, qz = p.z - u.fzF.value.y;
        const sAlong = qx * u.fzD.value.x + qz * u.fzD.value.y;
        const t = Math.abs(qx * u.fzD.value.y - qz * u.fzD.value.x);
        return sAlong > 0 && sAlong < u.fzSmax.value && t < u.fzR.value;
    }

    /** Give the walls', doors' and windows' materials the cut (once each; uniforms shared, off outside a room view). */
    _installCut() {
        const CUT = new Set(['wall', 'opening', 'glass']);
        const u = this._cutU;
        // `top` (natural look, walls): the top of a wall is drawn darker by this factor, so an open storey reads like
        // a plan — the walls' tops are faces like any other, told apart by their normal (a string: the colour's GLSL)
        const inject = (shader, top = 0) => {
            Object.assign(shader.uniforms, u);
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vFzWorld;')
                .replace('#include <project_vertex>', '#include <project_vertex>\nvFzWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vFzWorld;\nuniform float fzOn, fzY, fzR, fzSmax;\nuniform vec2 fzF, fzD;')
                .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
                    if (fzOn > 0.5 && vFzWorld.y > fzY) {
                        vec2 q = vFzWorld.xz - fzF;
                        float along = dot(q, fzD);
                        if (along > 0.0 && along < fzSmax && abs(q.x * fzD.y - q.y * fzD.x) < fzR) discard;
                    }`);
            if (typeof top === 'string' || top > 0) { // (without one, three.js passes its renderer here)
                shader.vertexShader = shader.vertexShader
                    .replace('#include <common>', '#include <common>\nvarying float vFzUp;')
                    .replace('#include <project_vertex>', '#include <project_vertex>\nvFzUp = normal.y;');
                shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', '#include <common>\nvarying float vFzUp;')
                    .replace('#include <color_fragment>', `#include <color_fragment>\nif (vFzUp > 0.9) diffuseColor.rgb = ${typeof top === 'string' ? top : `diffuseColor.rgb * ${top.toFixed(3)}`};`);
            }
        };
        // a roof is cut at a height (see _applyStoreys); what is cut away throws no shadow either
        const roofInject = uniforms => shader => {
            Object.assign(shader.uniforms, uniforms);
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nvarying float vFzRoofY;')
                .replace('#include <project_vertex>', '#include <project_vertex>\nvFzRoofY = (modelMatrix * vec4(transformed, 1.0)).y;');
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', '#include <common>\nvarying float vFzRoofY;\nuniform float fzRoofOn, fzRoofY;')
                .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (fzRoofOn > 0.5 && vFzRoofY > fzRoofY) discard;');
        };
        // … each at its own height, where the vertices say from where to where their roof reaches (`fzRoof`, see roofSpan)
        const ownInject = uniforms => shader => {
            Object.assign(shader.uniforms, uniforms);
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nattribute vec2 fzRoof;\nvarying float vFzOver;\nuniform float fzRoofT, fzRoofSel, fzRoofLift;')
                .replace('#include <project_vertex>', `#include <project_vertex>
                    vFzOver = (modelMatrix * vec4(transformed, 1.0)).y - fzRoofLift - mix(fzRoof.y, min(max(fzRoofSel, fzRoof.x) + ${ROOF_RIM.toFixed(2)}, fzRoof.y), fzRoofT);`);
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', '#include <common>\nvarying float vFzOver;\nuniform float fzRoofOn;')
                .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (fzRoofOn > 0.5 && vFzOver > 0.0) discard;');
        };
        const ownRoofs = fromSourHouse(this.info.house);
        const cutRoof = ownRoofs ? ownInject : roofInject, cutKey = ownRoofs ? 'fz-roof-own-cut' : 'fz-roof-cut';
        this.info.storeys.forEach((s, i) => {
            if (!s.roofU) return;
            // also a roof piece drawn by itself, in a material of its own (solar panels bound to a device)
            const alone = ownRoofs ? this.info.meshes.filter(r => r.roof && r.piece && r.storey === i).map(r => r.mesh) : [];
            for (const m of new Set([this._materialSet(i).roof, ...alone.map(x => x.material)])) {
                if (!m || m.userData.fzRoof === s.roofU) continue;
                m.userData.fzRoof = s.roofU;
                m.onBeforeCompile = cutRoof(s.roofU);
                m.customProgramCacheKey = () => cutKey;
                m.needsUpdate = true;
            }
            for (const x of alone) if (s.roofDepth) x.customDepthMaterial = s.roofDepth;
            if (!s.roofDepth) {
                s.roofDepth = new MeshDepthMaterial({depthPacking: RGBADepthPacking});
                s.roofDepth.onBeforeCompile = cutRoof(s.roofU);
                s.roofDepth.customProgramCacheKey = () => `${cutKey}-depth`;
                for (const r of this.info.meshes) if (r.roof && r.storey === i) r.mesh.customDepthMaterial = s.roofDepth;
            }
        });
        // the walls cut away throw no shadow into the room either: their shadow pass takes the same cut
        if (!this._cutDepth) {
            this._cutDepth = new MeshDepthMaterial({depthPacking: RGBADepthPacking});
            this._cutDepth.onBeforeCompile = inject;
            this._cutDepth.customProgramCacheKey = () => 'fz-room-cut-depth';
        }
        for (const m of this.info.meshes) if (m.role === 'wall' || m.role === 'opening') m.mesh.customDepthMaterial = this._cutDepth;
        this.info.storeys.forEach((s, i) => {
            const mats = Object.entries(this._materialSet(i)).filter(([role]) => CUT.has(role.split(':')[0])).map(([, m]) => m);
            for (const [key, m] of this._own.get(i) || []) if (key.startsWith('leaf:') || key.startsWith('blind:')) mats.push(m);
            for (const m of mats) {
                if (m.userData.fzCut === u) continue;
                m.userData.fzCut = u;
                const top = m.userData.fzTop || 0;
                m.onBeforeCompile = top ? shader => inject(shader, top) : inject;
                m.customProgramCacheKey = () => (top ? `fz-room-cut-top-${top}` : 'fz-room-cut');
                m.needsUpdate = true;
            }
        });
    }

    // ---------- taps ----------

    _pointerDown(e) {
        if (e.button !== undefined && e.button !== 0) return;
        this._cancelPress();
        const d = {x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, long: false};
        this._down = d;
        // a long press opens the details of what is under the finger
        d.timer = setTimeout(() => {
            if (this._down !== d) return;
            d.long = true;
            this.onState({type: 'longpress', ...this.pick(d.x, d.y)});
        }, LONG_PRESS_MS);
    }

    _pointerMove(e) {
        const d = this._down;
        if (d && d.id === e.pointerId && Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP) this._cancelPress();
    }

    _cancelPress() {
        if (this._down) clearTimeout(this._down.timer);
        this._down = null;
    }

    _pointerUp(e) {
        const d = this._down;
        if (!d || d.id !== e.pointerId) return;
        clearTimeout(d.timer);
        this._down = null;
        if (d.long) return;
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP || performance.now() - d.t > TAP_TIME) return;
        const hit = this.pick(e.clientX, e.clientY);
        this.onState({type: 'tap', ...hit});
    }

    /** Mark the room the keyboard focus is on (null: none). */
    highlightRoom(id) {
        this.stateLayer?.setHighlight(id);
    }

    /** Show the live states of the bound devices (see StateLayer.apply). */
    setStates(defs, states, o) {
        this.stateLayer?.apply(defs, states, o);
    }

    /** The screen point (client coordinates) of a world point, or null when behind the camera. */
    screenPoint(p) {
        const v = new Vector3(...p).project(this.camera);
        if (v.z > 1) return null;
        const r = this.renderer.domElement.getBoundingClientRect();
        return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
    }

    /**
     * What is under a point of the screen: {storey (id) | null, level, kind, point, piece (id) | null,
     * room (id) | null}.
     */
    pick(clientX, clientY) {
        if (!this.info) return {storey: null};
        const r = this.renderer.domElement.getBoundingClientRect();
        const ndc = new Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
        const ray = new Raycaster();
        ray.setFromCamera(ndc, this.camera);
        // glass is see-through, except where it belongs to a bound piece (a lamp's shade)
        const targets = this.info.meshes.filter(m => m.mesh.visible && (m.role !== 'glass' || m.piece) && this._shown(m.mesh)).map(m => m.mesh);
        if (this._slope) targets.push(this._slope);
        const panes = (this.stateLayer?.overlays || []).filter(o => o.isMesh && o.userData.pieceId && this._shown(o));
        const hit = ray.intersectObjects([...targets, ...panes], false).find(h => this._drawnAt(h));
        // a solid ground hides the cellar beside its opening
        const ground = this._natural?.ground?.userData.solid ? ray.intersectObject(this._natural.ground, false)[0] : null;
        if (!hit || (ground && ground.distance < hit.distance - 0.02)) return {storey: null, piece: null, room: null};
        if (hit.object === this._slope) {
            const {room, level} = this._slope.userData;
            return {storey: this.info.storeys.find(s => s.levels.includes(level)).id, level, kind: KIND.ceilings, point: hit.point.toArray(), piece: null, room};
        }
        const m = this.info.meshes.find(x => x.mesh === hit.object);
        const layer = this.stateLayer;
        const piece = layer ? layer.pieceAt(hit) : null;
        const pieceInfo = piece ? layer.index.piece(piece) : null;
        const level = m?.level ?? pieceInfo?.level ?? null;
        const si = m ? m.storey : pieceInfo?.storey ?? -1;
        const s = si >= 0 ? this.info.storeys[si] : null;
        const point = hit.point.toArray();
        const room = layer && level ? layer.roomAt(level, point, s?.offset || 0) : null;
        return {storey: s ? s.id : null, level, kind: m?.kind ?? pieceInfo?.kind ?? null, point, piece, room};
    }

    /** Is what a ray met drawn there, or cut away in this view? */
    _drawnAt(h) {
        // the parts of walls, doors and windows cut away in a room view are not there to be hit
        const CUT_ROLES = new Set(['wall', 'opening', 'glass']);
        const rec = this.info.meshes.find(x => x.mesh === h.object);
        // nor is the part of a roof that a storey view took away
        if (rec?.roof) {
            const s = this.info.storeys[rec.storey], u = s?.roofU;
            const span = h.object.geometry.attributes.fzRoof;
            if (span) {
                if (u?.fzRoofOn.value && h.point.y - s.offset > this._roofCutAt(s, [span.getX(h.face.a), span.getY(h.face.a)])) return false;
            } else if (u?.fzRoofOn.value && h.point.y > u.fzRoofY.value) return false;
        }
        if (this._cutH === null) return true;
        return !((rec ? CUT_ROLES.has(rec.role) : h.object.name.startsWith('pane:')) && this._isCut(h.point));
    }

    /** Does the building stand between the camera and a point (world coordinates)? One ray; glass is see-through. */
    hiddenByHouse(p) {
        const from = this.camera.position, to = new Vector3(...p), dir = to.clone().sub(from), far = dir.length();
        const ray = new Raycaster(from.clone(), dir.normalize(), 0, Math.max(0, far - 0.05));
        const house = this.info.meshes.filter(m => isStructure(m.role) && m.mesh.visible && this._shown(m.mesh)).map(m => m.mesh);
        return ray.intersectObjects(house, false).some(h => this._drawnAt(h));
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
        this._motion?.removeEventListener?.('change', this._onMotion);
        this.controls?.dispose();
        this._clearModel();
        this._cutDepth?.dispose();
        const c = this.renderer.domElement;
        c.removeEventListener('pointerdown', this._onDown);
        c.removeEventListener('pointerup', this._onUp);
        c.removeEventListener('pointermove', this._onMove);
        c.removeEventListener('pointercancel', this._onCancel);
        c.removeEventListener('webglcontextlost', this._onLost);
        c.removeEventListener('webglcontextrestored', this._onRestored);
        this._cancelPress();
        clearTimeout(this._sunTimer);
        c.remove();
        this.renderer.dispose();
        // give the context back at once: browsers allow only a handful per page (a lost one is gone already)
        if (!this.contextLost) this.renderer.forceContextLoss();
    }
}
