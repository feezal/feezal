// The live state in the 3D house: lamps that glow and throw a pool of light, rooms tinted by a layer (lights,
// temperature, presence), doors and windows whose leaves turn or tilt, blinds and garage doors as panes, switched
// devices that glow, locks in a warning colour. Everything here is cheap on a wall tablet: no real lights, only
// emissive colour, additive sprites and flat overlays — one extra draw call per bound piece or room at most.
//
// Pieces are merged per level in the house file (one mesh for all furniture of a storey). A bound piece is cut out
// of its merged mesh into a mesh of its own (by the vertex ranges the importer recorded), so it can be coloured
// alone; unbound pieces stay merged.
import {
    BufferGeometry, BufferAttribute, Mesh, MeshBasicMaterial, Sprite, SpriteMaterial, CanvasTexture, Color,
    AdditiveBlending, PlaneGeometry, BoxGeometry, Vector2, DoubleSide, Quaternion, Vector3,
} from 'three';
import {KIND} from '../format.js';
import {roomTriangles, edgeDistance, trianglesDistance} from './surfaces.js';
import {hasCurtain, curtainPlane, curtainGeometry, roofPane} from './shutter.js';
import {NATURAL} from './natural.js';
import {motionOf, drawnState, setRest, turnAt, applyMotion} from './motion.js';
import {withMoves} from './moving.js';
import {hasPicture, visiblePicture, pictureGeometry, pictureTexture} from './projection.js';
import {TIERS} from './tiers.js';
import {partOf, rangesIn, sameParts} from './parts.js';
import {Bins} from './bins.js';
import {Awning} from './awning.js';
import {word} from '../collection.js';
import {buildIndex, pointInPolygon, roomTints, FN, nodesOf, isLight, lightState, isAwning, awningOut} from '../bindings.js';

const TILT = (12 * Math.PI) / 180;
const LEAF_MS = 450; // a door or window turning to its new state
const MOVE_MS = 900; // what a device with a position moves: a garage door, a curtain
const PICTURE_LIGHT = 0.3; // a projector's picture on the floor in front of it
const DIM = 0.22; // the other rooms of the storey in a room view

/** Does the user ask for reduced motion? Then leaves jump instead of turning. */
const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Where a contact's state puts a part that moves by its own motion: 0 closed … 1 open, as drawn while it is unknown. */
function contactPose(node, state) {
    if (state === 'open') return 1;
    if (state === 'closed') return 0;
    const m = motionOf(node);
    // tilted: a sash that swings about a horizontal axis stands ajar, one that slides stays
    if (state === 'tilted') return m.type === 'tilt' && m.turn ? Math.min(1, TILT / Math.abs(m.turn)) : 0;
    return drawnState(node);
}

/** Raw copy of vertices [first, first + count) of an attribute (plain or interleaved), keeping its type. */
function sliceAttribute(attr, first, count) {
    const size = attr.itemSize;
    const inter = !!attr.isInterleavedBufferAttribute;
    const src = inter ? attr.data.array : attr.array;
    const stride = inter ? attr.data.stride : size;
    const offset = inter ? attr.offset : 0;
    const out = new src.constructor(count * size);
    for (let i = 0; i < count; i++) {
        for (let c = 0; c < size; c++) out[i * size + c] = src[(first + i) * stride + offset + c];
    }
    return new BufferAttribute(out, size, attr.normalized);
}

/**
 * Cut the triangles of vertices [first, first + count) out of an indexed mesh: they leave its index and form a new
 * geometry of their own. Returns the new geometry, or null when the range has no triangles.
 */
export function cutRange(geometry, first, count) {
    const index = geometry.index;
    if (!index || !count) return null;
    const idx = index.array;
    const keep = [];
    const take = [];
    for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i];
        if (a >= first && a < first + count) take.push(idx[i] - first, idx[i + 1] - first, idx[i + 2] - first);
        else keep.push(idx[i], idx[i + 1], idx[i + 2]);
    }
    if (!take.length) return null;
    geometry.setIndex(new BufferAttribute(new idx.constructor(keep), 1));
    const g = new BufferGeometry();
    for (const [name, attr] of Object.entries(geometry.attributes)) g.setAttribute(name, sliceAttribute(attr, first, count));
    g.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(take) : new Uint16Array(take), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
}

/** A soft round spot (white centre, transparent edge), drawn once and shared. */
function spotTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new CanvasTexture(c);
}

/**
 * A flat mesh of a room's polygon a little above its floor. With `spot` ({x, z, r}) it carries texture coordinates
 * that put the round spot texture at (x, z) with radius r — a pool of light cut to the room, so it never reaches
 * through a wall onto the next room's floor (lamps cast no shadows: no real lights, no shadow maps).
 *
 * The room's holes are left out, and where the file's floor is cut (a stair well) the mesh is that floor (`room.surface`,
 * see HouseView._findSurfaces).
 */
function roomGeometry(room, {lift = 0.02, spot = null} = {}) {
    const {points, tris} = room.surface || roomTriangles(room);
    const contour = points.map(([x, z]) => new Vector2(x, z));
    const y = (room.floorElevation || 0) + lift;
    const pos = new Float32Array(contour.length * 3);
    contour.forEach((p, i) => pos.set([p.x, y, p.y], i * 3));
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    if (spot) {
        const uv = new Float32Array(contour.length * 2);
        // the plane pool's mapping: u along +x, v along −z (a plane turned flat), centre at 0.5
        contour.forEach((p, i) => uv.set([(p.x - spot.x) / (2 * spot.r) + 0.5, 0.5 - (p.y - spot.z) / (2 * spot.r)], i * 2));
        g.setAttribute('uv', new BufferAttribute(uv, 2));
    }
    g.setIndex(tris.flat());
    return g;
}

const color = (css, fallback) => {
    const c = new Color(fallback);
    if (css) {
        try {
            c.setStyle(css);
        } catch { /* keep the fallback */ }
    }
    return c;
};

export class StateLayer {
    /** @param {import('./house-view.js').HouseView} view  a view with a house loaded */
    constructor(view) {
        this.view = view;
        const info = view.info;
        this.levelNodes = new Map(); // level id → node
        this.pieceNodes = new Map(); // piece id → {merged: node, extras, level}
        this.doorNodes = new Map(); // piece id → door/window node
        this.movers = new Map(); // piece id → its moving nodes (furniture that moves)
        this.limbs = new Map(); // piece id → the halves of an awning's arms: they move with it, by no motion of their own
        const levels = [];
        view.root.traverse(o => {
            const ud = o.userData || {};
            if (ud.kind === KIND.level) this.levelNodes.set(ud.id, o);
        });
        for (const [id, node] of this.levelNodes) {
            const storey = info.storeys.findIndex(s => s.levels.includes(id));
            const rooms = [];
            const pieces = [], parts = [];
            for (const c of node.children) {
                const ud = c.userData || {};
                for (const m of c.children) {
                    if (m.userData?.kind !== KIND.moving || !m.userData.piece) continue;
                    if (!motionOf(m)) {
                        if (m.userData.part === 'arm') this.limbs.set(m.userData.piece, [...(this.limbs.get(m.userData.piece) || []), m]);
                        continue;
                    }
                    parts.push(m.userData);
                    this.movers.set(m.userData.piece, [...(this.movers.get(m.userData.piece) || []), m]);
                }
                if (ud.kind === KIND.room) rooms.push(ud);
                if (Array.isArray(ud.pieces)) {
                    for (const p of ud.pieces) {
                        if (!p?.id) continue;
                        pieces.push({...p, kind: p.kind === 'lights' ? 'light' : p.kind});
                        this.pieceNodes.set(p.id, {merged: c, extras: p, level: id});
                    }
                }
                if ((ud.kind === KIND.door || ud.kind === KIND.window) && ud.id) this.doorNodes.set(ud.id, c);
            }
            levels.push({id, storey: storey >= 0 ? storey : null, rooms, pieces: withMoves(pieces, parts)});
        }
        this.index = buildIndex(levels);
        this._cut = new Map(); // piece id → [meshes cut out]
        this._overlays = []; // {object, storey}
        this._shutters = new Map(); // piece id → the curtain of its shutter, where the file says how it hangs
        this._spot = null;
        this._defs = [];
        this._states = new Map();
        this._moving = new Set(); // leaves turning to their new state
        this._driven = new Set(); // the nodes with a motion of their own that a device has moved
        this._pictures = []; // {piece, mesh, light}: what the projectors that are on throw
        this._restLeaves();
        this._restMovers();
        this.awnings = new Map(); // piece id → Awning: made when a device moves it
        this.bins = new Bins(this); // refuse bins that know when they are collected
        this.highlightId = null; // the room with the keyboard focus
        this.focusId = null; // the room the camera looks into
        this.opts = {layer: 'lights', range: [18, 24], colors: {}};
    }

    /** Leaves with a motion of their own are closed in the file; without a device they stand as they are drawn. */
    _restLeaves() {
        for (const door of this.doorNodes.values()) {
            for (const leaf of door.children) {
                if (leaf.userData?.kind !== KIND.leaf || !motionOf(leaf)) continue;
                setRest(leaf);
                leaf.userData.restQuaternion = leaf.quaternion.clone();
                applyMotion(leaf, drawnState(leaf));
            }
        }
    }

    /** The moving parts of furniture: closed once, whatever pose they were written in, then as they are drawn. */
    _restMovers() {
        for (const [id, nodes] of this.movers) {
            for (const n of nodes) {
                setRest(n, true);
                applyMotion(n, drawnState(n));
                n.traverse(o => o.isMesh && (o.userData.pieceId = id)); // a click on it is one on the piece
            }
        }
        for (const [id, nodes] of this.limbs) for (const n of nodes) n.traverse(o => o.isMesh && (o.userData.pieceId = id));
    }

    // ---------- pieces of their own ----------

    /** Cut a piece out of its merged mesh (once); returns its meshes. */
    pieceMeshes(id) {
        if (this._cut.has(id)) return this._cut.get(id);
        const out = [];
        const entry = this.pieceNodes.get(id);
        if (entry) {
            const meshes = [];
            entry.merged.traverse(o => o.isMesh && meshes.push(o));
            for (const m of meshes) {
                for (const [first, count] of rangesIn(entry.extras, m)) {
                    const g = cutRange(m.geometry, first, count);
                    if (!g) continue;
                    const mesh = new Mesh(g, m.material);
                    mesh.name = `piece:${id}`;
                    mesh.userData = {...sameParts(m), pieceId: id};
                    // a quantised mesh keeps its real size and place in its transform
                    mesh.position.copy(m.position);
                    mesh.quaternion.copy(m.quaternion);
                    mesh.scale.copy(m.scale);
                    m.parent.add(mesh);
                    const rec = this.view.info.meshes.find(x => x.mesh === m);
                    if (rec) this.view.info.meshes.push({...rec, mesh, piece: id});
                    out.push(mesh);
                }
            }
        }
        // its moving parts are meshes of their own already
        for (const n of [...(this.movers.get(id) || []), ...(this.limbs.get(id) || [])]) {
            n.traverse(o => {
                if (!o.isMesh) return;
                const rec = this.view.info.meshes.find(x => x.mesh === o);
                if (rec) rec.piece = id;
                out.push(o);
            });
        }
        this._cut.set(id, out);
        return out;
    }

    /** The piece behind a hit of the view's raycast, or null. */
    pieceAt(hit) {
        let o = hit.object;
        if (o.userData?.pieceId) return o.userData.pieceId;
        for (let p = o; p; p = p.parent) {
            const ud = p.userData || {};
            if (ud.kind === KIND.leaf && ud.piece) return ud.piece;
            if ((ud.kind === KIND.door || ud.kind === KIND.window) && ud.id) return ud.id;
            if (Array.isArray(ud.pieces) && hit.face) {
                const v = hit.face.a;
                const piece = ud.pieces.find(x => rangesIn(x, o).some(([first, count]) => v >= first && v < first + count));
                return piece?.id ?? null;
            }
        }
        return null;
    }

    /** The room at a point (world coordinates) of a level, or null. */
    roomAt(levelId, point, levelOffset = 0) {
        if (!point) return null;
        const y = point[1] - levelOffset;
        const rooms = this.index.rooms.filter(r => r.level === levelId);
        // within the storey's height: floors and furniture, not the roof above
        const r = rooms.find(x => pointInPolygon([point[0], point[2]], x.polygon, x.holes) && y >= (x.floorElevation ?? 0) - 0.3);
        return r ? r.id : null;
    }

    // ---------- state ----------

    /**
     * Show the states. `defs`: the binding definitions; `states`: Map id → state (DeviceBinding.state).
     * o: {layer: 'lights'|'temperature'|'presence'|'none', range: [lo, hi], colors: {…css colours},
     *     faint: bags that are not out stay faintly there (the editor)}.
     */
    apply(defs, states, o = {}) {
        this._defs = defs;
        this._states = states;
        this.opts = {...this.opts, ...o};
        this._clearOverlays();
        // pieces lit last time: those no device lights now (a piece taken off a device, picking ended) go dark
        const lastGlow = this._glowed || new Set();
        this._glowed = new Set();
        const k = this.opts.colors || {};
        const C = {
            light: color(k.light, '#ffc66d'),
            accent: color(k.accent, '#03a9f4'),
            cold: color(k.cold, '#2196f3'),
            comfort: color(k.comfort, '#4caf50'),
            warm: color(k.warm, '#f44336'),
            warning: color(k.warning, '#ff9800'),
            error: color(k.error, '#f44336'),
            blind: this.view._look() === 'natural' ? new Color(NATURAL.blind) : color(k.opening, '#8796a8').multiplyScalar(0.8),
        };
        this.C = C;
        const wasDriven = this._driven;
        this._driven = new Set();
        // what a device with a position moves (a garage door) stands where that says, not where a contact on it says
        const positioned = new Set();
        for (const d of defs) {
            if ((d.fn !== FN.garage && d.fn !== FN.blind) || !Number.isFinite(states.get(d.id)?.position)) continue;
            for (const id of nodesOf(d)) if (this.index.piece(id) && this._drivenLeaves(this.index.piece(id), d.fn === FN.garage).length) positioned.add(id);
        }
        const throwing = new Set(); // the projectors that are on
        const bins = []; // {piece, st, name}: what a collection is known of
        this._placed = new Set(); // awnings whose position is known
        const lowered = new Map(); // piece id → how far its device has let the shutter down (0…1)
        const view = this.view;
        // a lamp two devices drive (a relay and the bulb behind it) glows when either is on: the ones that are on last
        const order = [...defs].sort((x, y) => Number(!!states.get(x.id)?.on) - Number(!!states.get(y.id)?.on));
        for (const d of order) {
            let st = states.get(d.id);
            if (!st) continue;
            // every piece the device drives shows its state (one light for all the lamps of a room)
            const pieces = nodesOf(d).map(n => this.index.piece(n)).filter(Boolean);
            // a switch on lamps is a light here
            const fn = isLight(d, this.index) ? FN.light : d.fn;
            if (fn !== d.fn) st = lightState(d, st);
            if (st.on) for (const piece of pieces) if (hasPicture(piece)) throwing.add(piece);
            switch (fn) {
                case FN.light: {
                    const c = st.color ? new Color(...st.color) : C.light.clone();
                    for (const piece of pieces) this._glowPiece(piece, st.on ? c : null, st.level);
                    if (st.on) {
                        if (pieces.length) for (const piece of pieces) this._pools(piece, piece.room || d.room, c, st.level);
                        else this._pools(null, d.room, c, st.level);
                    }
                    break;
                }
                case FN.switch:
                case FN.device:
                    for (const piece of pieces) this._glowPiece(piece, st.on ? C.accent : null, 0.6);
                    break;
                case FN.contact:
                    for (const piece of pieces) this._leaves(piece, st.contact, C.accent, positioned.has(piece.id));
                    break;
                case FN.lock:
                    for (const piece of pieces) this._tintLeaves(piece, st.lock === 'jammed' ? C.error : st.lock === 'unlocked' ? C.warning : null);
                    break;
                case FN.blind:
                case FN.garage:
                    for (const piece of pieces) this._cover(piece, isAwning(piece) ? awningOut(st) : st.position, lowered, d.fn === FN.garage, d.fn === FN.garage ? C.blind.clone().lerp(C.accent, 0.2) : C.blind);
                    break;
                case FN.collection:
                    for (const piece of pieces) bins.push({piece, st, name: d.label || piece.name || word('bin')});
                    break;
                default:
            }
        }
        this._awningShadows();
        // what no device moves any more goes back to where it is drawn
        for (const node of wasDriven) if (!this._driven.has(node)) this._move(node, drawnState(node), LEAF_MS);
        // shutters the file knows: where their device has them, without one as drawn
        for (const piece of this.index.pieces) if (hasCurtain(piece)) this._shutter(piece, lowered.get(piece.id) ?? piece.shutter.closed ?? 0, C.blind);
        for (const piece of throwing) this._picture(piece);
        this.syncPictures();
        // "pick in the house" (editor): the pieces of the device being edited, in the accent colour
        for (const id of this.opts.picked || []) {
            const piece = this.index.piece(id);
            if (piece) this._glowPiece(piece, C.accent, 1);
        }
        for (const id of lastGlow) {
            const piece = this._glowed.has(id) ? null : this.index.piece(id);
            if (piece) this._glowPiece(piece, null, 0);
        }
        this.bins.apply(bins, {faint: !!this.opts.faint, taken: this._glowed, colour: C.light});
        if (this.opts.picked) this.bins.labels = []; // they would cover the pieces to pick
        // the room layer (the floor plan tints the same rooms the same way)
        for (const [id, t] of roomTints(defs, states, this.index, {layer: this.opts.layer, range: this.opts.range})) {
            if (t.kind === 'light') {
                const c = new Color(0, 0, 0);
                for (const rgb of t.colors) c.add(rgb ? new Color(...rgb) : C.light);
                this._roomTint(id, c.multiplyScalar(1 / t.colors.length), 0.12 + 0.2 * t.level);
            } else if (t.kind === 'temperature') {
                const f = t.fraction;
                this._roomTint(id, f < 0.5 ? C.cold.clone().lerp(C.comfort, f * 2) : C.comfort.clone().lerp(C.warm, (f - 0.5) * 2), 0.35);
            } else if (t.kind === 'presence') {
                this._roomTint(id, C.accent, 0.3);
            }
        }
        if (this.highlightId) this._highlight();
        if (this.focusId) this._dim();
        view._applyStoreys(1, null, view.state);
        for (const {mesh} of this._shutters.values()) mesh.customDepthMaterial = view._cutDepth; // cut in a room view like the walls
        view.requestRender();
    }

    /** Apply again with the last states (after the view rebuilt its materials). */
    refresh() {
        if (this._defs.length || this.index.pieces.some(hasCurtain)) this.apply(this._defs, this._states);
    }

    _storeyOf(levelId) {
        const s = this.view.info.storeys.findIndex(x => x.levels.includes(levelId));
        return s >= 0 ? s : 0;
    }

    _glowPiece(piece, c, level) {
        const meshes = this.pieceMeshes(piece.id);
        const storey = this._storeyOf(piece.level);
        for (const m of meshes) {
            const base = m.userData.baseMaterial || m.material;
            if (!c) {
                m.material = this.view._roleMaterial(m);
                continue;
            }
            this._glowed?.add(piece.id);
            m.userData.baseMaterial = base;
            const key = `glow:${piece.id}:${m.uuid}:${c.getHexString()}:${Math.round(level * 20)}`;
            m.material = this.view._ownMaterial(storey, key, () => {
                const mat = this.view._roleMaterial(m).clone();
                if (mat.map) mat.emissiveMap = mat.map; // a picture on it stays one
                if (mat.emissive) mat.emissive.copy(c).multiplyScalar(0.25 + 0.75 * level);
                else mat.color.copy(c);
                return mat;
            });
        }
    }

    _spotTex() {
        this._spot ||= spotTexture();
        return this._spot;
    }

    _overlay(object, levelId, opacity) {
        const node = this.levelNodes.get(levelId);
        if (!node) return;
        object.userData.overlay = true;
        object.userData.baseOpacity = opacity;
        object.renderOrder = 2;
        node.add(object);
        this._overlays.push({object, storey: this._storeyOf(levelId)});
    }

    /**
     * A lamp that is on: a glow at each light source and a pool of light on the floor. Inside a room both stay in
     * the room — the pool is the room's floor polygon with the spot mapped onto it, the glow no larger than the
     * distance to the room's walls — so no light shows through a wall in the next room. A lamp outside every room
     * (the garden) keeps a round pool.
     */
    _pools(piece, roomId, c, level) {
        const room = roomId ? this.index.room(roomId) : null;
        const levelId = piece?.level || room?.level;
        if (!levelId) return;
        const sources = piece?.lightSources?.length ? piece.lightSources : [{position: room ? [room.centre[0], (room.floorElevation || 0) + 2.2, room.centre[2]] : null, diameter: 0.3}];
        const floor = room ? room.floorElevation || 0 : piece?.position?.[1] || 0;
        for (const s of sources) {
            if (!s.position) continue;
            const [x, y, z] = s.position;
            // the lamp's own room: the one its light source stands in (a device's room may be another)
            const inside = room && room.polygon.length >= 3 && pointInPolygon([x, z], room.polygon, room.holes) ? room : null;
            const wall = inside ? edgeDistance(inside, x, z) : Infinity;
            const glow = new Sprite(new SpriteMaterial({map: this._spotTex(), color: c, transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0.9 * level}));
            let size = Math.min(Math.max(0.35, (s.diameter || 0.3) * 2.5), Math.max(0.1, 2 * wall * 0.9));
            // under a roof it ends at the slope, too
            const slope = inside && this.view.info.slopes?.get(inside.id);
            if (slope) size = Math.min(size, Math.max(0.2, 1.8 * trianglesDistance(slope.position, s.position)));
            glow.scale.set(size, size, 1);
            glow.position.set(x, y, z);
            glow.name = 'glow';
            this._overlay(glow, levelId, 0.9 * level);
            const r = Math.max(1.2, Math.min(2.6, (y - floor) * 0.9));
            const material = new MeshBasicMaterial({map: this._spotTex(), color: c, transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0.55 * level});
            let pool;
            if (inside) {
                pool = new Mesh(roomGeometry(inside, {lift: 0.03, spot: {x, z, r}}), material);
            } else {
                pool = new Mesh(new PlaneGeometry(r * 2, r * 2), material);
                pool.rotation.x = -Math.PI / 2;
                pool.position.set(x, floor + 0.03, z);
            }
            pool.name = 'pool';
            this._overlay(pool, levelId, 0.55 * level);
        }
    }

    _roomTint(roomId, c, opacity) {
        const room = this.index.room(roomId);
        if (!room || room.polygon.length < 3) return;
        const mesh = new Mesh(roomGeometry(room), new MeshBasicMaterial({color: c, transparent: true, opacity, depthWrite: false, side: DoubleSide}));
        mesh.name = `tint:${roomId}`;
        this._overlay(mesh, room.level, opacity);
    }

    _leafNodes(piece) {
        const node = this.doorNodes.get(piece.id);
        return node ? node.children.filter(c => c.userData?.kind === KIND.leaf) : [];
    }

    /** The parts of a piece that move, each by its own state; an awning as one: its parts have to stay joined. */
    _moversOf(piece) {
        const nodes = this.movers.get(piece.id) || [];
        if (!nodes.length || !isAwning(piece)) return nodes;
        if (!this.awnings.has(piece.id)) this.awnings.set(piece.id, new Awning(piece, nodes, this.limbs.get(piece.id) || []));
        return [this.awnings.get(piece.id)];
    }

    /** An awning that a device has out throws its shadow; as drawn it has none, like all furniture. */
    _awningShadows() {
        for (const [id, awning] of this.awnings) {
            const cast = this._driven.has(awning) && this._placed.has(id);
            if (cast === !!awning.casts) continue;
            awning.casts = cast;
            for (const m of this.pieceMeshes(id)) {
                const rec = this.view.info.meshes.find(x => x.mesh === m);
                if (rec) rec.casts = cast;
                m.castShadow = cast && this.view.shadowsOn;
            }
            this.view._shadowDirty = true;
        }
    }

    /** What of a piece moves the way the file says when a device with a position drives it: leaves, parts of furniture. */
    _drivenLeaves(piece, garage) {
        if (this.movers.has(piece.id)) return this._moversOf(piece);
        const leaves = this._leafNodes(piece).filter(motionOf);
        // a blind on a door that slides or swings up drives the door itself; on a hinged door or a window it is a blind
        const itself = garage || (piece.kind === 'door' && !hasCurtain(piece) && leaves.some(l => motionOf(l).type !== 'hinge'));
        return itself ? leaves : [];
    }

    /** The leaves of a door or window as its contact says; `placed`: a device with a position moves them, only tint. */
    _leaves(piece, state, accent, placed = false) {
        const door = this.doorNodes.get(piece.id);
        const sashes = door?.userData?.sashes || piece.sashes || [];
        const a = piece.angle || 0;
        const axis = new Vector3(Math.cos(a), 0, Math.sin(a)).normalize();
        for (const leaf of this._leafNodes(piece)) {
            if (placed) continue;
            const motion = motionOf(leaf);
            // a hinged leaf turns or leans as in every house; the others, and one nothing is known of yet, by their motion
            if (motion && !(motion.type === 'hinge' && ['open', 'closed', 'tilted'].includes(state))) {
                this._drive(leaf, contactPose(leaf, state));
                continue;
            }
            if (motion) this._driven.add(leaf);
            leaf.userData.restQuaternion ||= leaf.quaternion.clone();
            const goal = leaf.userData.restQuaternion.clone();
            const sash = sashes.find(s => s.index === leaf.userData.index);
            if (state === 'open' && leaf.userData.type === 'hinge') {
                // the importer stores the turn from closed to open; older files: the sash's swing (plan angles
                // count counter-clockwise on screen, a turn about +Y clockwise)
                let turn = leaf.userData.turn;
                if (!Number.isFinite(turn)) {
                    const end = Number.isFinite(sash?.endAngle) ? sash.endAngle : -Math.PI / 2;
                    const start = Number.isFinite(sash?.startAngle) ? sash.startAngle : 0;
                    turn = (end - start) * (door?.userData?.mirrored ? -1 : 1);
                }
                goal.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn));
            } else if (state === 'tilted' && leaf.userData.type === 'hinge' && leaf.userData.index === 1) {
                goal.premultiply(new Quaternion().setFromAxisAngle(axis, TILT * (leaf.userData.side || piece.inside || 1)));
            }
            this._turn(leaf, goal);
        }
        if (!placed) for (const part of this._moversOf(piece)) this._drive(part, contactPose(part, state));
        this._tintLeaves(piece, state === 'open' || state === 'tilted' ? accent : null);
    }

    /**
     * Turn a leaf to `goal`: animated, unless it is the leaf's first state (a house that loads shows its doors as
     * they are), the user asks for reduced motion, or it is there already.
     */
    _turn(leaf, goal) {
        const ud = leaf.userData;
        const target = ud.leafAnim ? ud.leafAnim.to : leaf.quaternion;
        if (target.angleTo(goal) < 1e-4) return;
        if (!ud.leafSeen || reducedMotion()) {
            ud.leafSeen = true;
            ud.leafAnim = null;
            this._moving.delete(leaf);
            leaf.quaternion.copy(goal);
            return;
        }
        ud.leafAnim = {from: leaf.quaternion.clone(), to: goal, t0: performance.now()};
        this._moving.add(leaf);
        this.view.requestRender();
    }

    /** A device moves a node with a motion of its own to `state` (0 closed … 1 open). */
    _drive(node, state, ms = LEAF_MS) {
        this._driven.add(node);
        this._move(node, state, ms);
    }

    /** Move a node to `state`: like _turn, animated except for its first state and with reduced motion. */
    _move(node, state, ms) {
        const ud = node.userData, m = ud.motion;
        if (m.type === 'hinge') {
            this._turn(node, ud.motionRest.quaternion.clone().multiply(turnAt(m, state)));
            ud.motionState = state;
            return;
        }
        if (Math.abs((ud.leafAnim ? ud.leafAnim.state : ud.motionState) - state) < 1e-4) {
            ud.leafSeen = true;
            return;
        }
        if (!ud.leafSeen || reducedMotion()) {
            ud.leafSeen = true;
            ud.leafAnim = null;
            this._moving.delete(node);
            this._pose(node, state);
            return;
        }
        ud.leafAnim = {start: ud.motionState, state, ms, t0: performance.now()};
        this._moving.add(node);
        this.view.requestRender();
    }

    _pose(node, state) {
        if (!node.pose) {
            applyMotion(node, state);
            return;
        }
        node.pose(state);
        this.view._shadowDirty = true; // the shadow of an awning goes with it
    }

    /** Is a door or window still turning, a bin still emptying? */
    get animating() {
        return this._moving.size > 0 || this.bins.animating;
    }

    /** One frame of the turning leaves; returns whether more frames are needed. */
    step(now) {
        let rolled = false;
        for (const leaf of this._moving) {
            const a = leaf.userData.leafAnim;
            const t = Math.min(1, Math.max(0, (now - a.t0) / (a.ms || LEAF_MS)));
            const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
            if (a.to) leaf.quaternion.slerpQuaternions(a.from, a.to, e);
            else this._pose(leaf, a.start + (a.state - a.start) * e);
            if (leaf.userData.motion?.type === 'roll') rolled = true;
            if (t >= 1) {
                leaf.userData.leafAnim = null;
                this._moving.delete(leaf);
            }
        }
        // the picture on a screen follows its cloth
        if (rolled) this.syncPictures();
        this.bins.step(now);
        return this.animating;
    }

    // ---------- the keyboard focus ----------

    /** Mark a room (the one the keyboard focus is on), or none. */
    setHighlight(roomId) {
        this.highlightId = roomId || null;
        for (const o of this._overlays.filter(x => x.object.name.startsWith('focus:'))) {
            o.object.removeFromParent();
            o.object.geometry?.dispose();
            o.object.material?.dispose();
        }
        this._overlays = this._overlays.filter(x => !x.object.name.startsWith('focus:'));
        if (this.highlightId) this._highlight();
        this.view._applyStoreys(1, null, this.view.state);
        this.view.requestRender();
    }

    /** The room the camera looks into: the other rooms of its storey dim a little (null: none). */
    setFocus(roomId) {
        if ((roomId || null) === this.focusId) return;
        this.focusId = roomId || null;
        for (const o of this._overlays.filter(x => x.object.name.startsWith('dim:'))) {
            o.object.removeFromParent();
            o.object.geometry?.dispose();
            o.object.material?.dispose();
        }
        this._overlays = this._overlays.filter(x => !x.object.name.startsWith('dim:'));
        if (this.focusId) this._dim();
        this.view.requestRender();
    }

    _dim() {
        const room = this.index.room(this.focusId);
        if (!room) return;
        for (const r of this.index.rooms) {
            if (r.id === room.id || r.storey !== room.storey || r.polygon.length < 3) continue;
            const mesh = new Mesh(roomGeometry(r, {lift: 0.03}), new MeshBasicMaterial({color: 0x000000, transparent: true, opacity: DIM, depthWrite: false, side: DoubleSide}));
            mesh.name = `dim:${r.id}`;
            this._overlay(mesh, r.level, DIM);
        }
    }

    _highlight() {
        const room = this.index.room(this.highlightId);
        if (!room || room.polygon.length < 3) return;
        const c = color(this.opts.colors?.accent, '#03a9f4');
        const mesh = new Mesh(roomGeometry(room), new MeshBasicMaterial({color: c, transparent: true, opacity: 0.45, depthWrite: false, depthTest: false, side: DoubleSide}));
        mesh.name = `focus:${room.id}`;
        this._overlay(mesh, room.level, 0.45);
        mesh.renderOrder = 3;
    }

    _tintLeaves(piece, c) {
        const storey = this._storeyOf(piece.level);
        for (const leaf of [...this._leafNodes(piece), ...(this.movers.get(piece.id) || [])]) {
            leaf.traverse(o => {
                if (!o.isMesh) return;
                if (partOf(o) !== 'opaque') return; // glass stays glass, and a picture on the door the picture
                if (!c) {
                    if (o.userData.tinted) o.material = this.view._roleMaterial(o);
                    o.userData.tinted = false;
                    return;
                }
                o.userData.tinted = true;
                o.material = this.view._ownMaterial(storey, `leaf:${c.getHexString()}`, () => {
                    const mat = this.view._roleMaterial(o).clone();
                    mat.color.copy(c);
                    return mat;
                });
            });
        }
    }

    /**
     * A blind or a garage door at `position` (0 closed … 100 open): the door or the furniture (a curtain) itself where the
     * file says how it moves,
     * the shutter of the file, else a plain pane.
     */
    _cover(piece, position, lowered, garage, c) {
        const known = position !== null && position !== undefined;
        if (known && isAwning(piece)) this._placed.add(piece.id);
        const leaves = this._drivenLeaves(piece, garage);
        if (leaves.length) for (const l of leaves) this._drive(l, known ? position / 100 : drawnState(l), MOVE_MS);
        else if (isAwning(piece)) return; // a file that does not say how it moves
        else if (!hasCurtain(piece)) this._pane(piece, position, c);
        else if (known) lowered.set(piece.id, 1 - Math.max(0, Math.min(100, position)) / 100);
    }

    /** The picture of a projector that is on, and its light on the floor in front of it; syncPictures gives them their size. */
    _picture(piece) {
        this._pictureTex ||= pictureTexture();
        const mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial({map: this._pictureTex, transparent: true, depthWrite: false, toneMapped: false}));
        mesh.name = `picture:${piece.id}`; // without the piece's id: a tap goes through to the screen or the wall
        this._overlay(mesh, piece.level, 1);
        let light = null;
        const v = visiblePicture({...piece.projector, screen: null}), {position: [x, , z], size: [w]} = v;
        const spot = {x: x + v.front[0] * 0.8, z: z + v.front[1] * 0.8, r: Math.max(1, w * 0.8)};
        const room = this.index.rooms.find(r => r.level === piece.level && r.polygon.length >= 3 && pointInPolygon([spot.x, spot.z], r.polygon));
        if ((TIERS[this.view.opts.quality] || TIERS.low).standard && room) {
            light = new Mesh(roomGeometry(room, {lift: 0.032, spot}), new MeshBasicMaterial({map: this._spotTex(), color: 0xbcd4f2, transparent: true, blending: AdditiveBlending, depthWrite: false}));
            light.name = `picture-light:${piece.id}`;
            this._overlay(light, piece.level, PICTURE_LIGHT);
        }
        this._pictures.push({piece, mesh, light});
    }

    /** The pictures as large as what catches them: a screen as far as its cloth is let down now, nothing of one wound up. */
    syncPictures() {
        const o = this.view.opts;
        const hidden = id => {
            const kind = this.pieceNodes.get(id)?.merged.userData.kind;
            return (kind === KIND.furniture && !o.furniture) || (kind === KIND.outdoor && !(o.furniture && o.outdoor));
        };
        for (const {piece, mesh, light} of this._pictures) {
            const screen = piece.projector.screen ? this.index.piece(piece.projector.screen) : null;
            const cloth = (this.movers.get(screen?.id) || []).find(n => motionOf(n).type === 'roll');
            const rolled = cloth ? Math.hypot(...cloth.userData.motion.by) * (cloth.userData.motionState ?? 0) : 0;
            const v = hidden(piece.id) || (screen && hidden(screen.id)) ? null : visiblePicture(piece.projector, screen, rolled);
            const opacity = this.view.info.storeys[this._storeyOf(piece.level)]?.opacity ?? 1;
            for (const x of [mesh, light]) {
                if (!x) continue;
                x.userData.off = !v;
                x.visible = !!v && opacity > 0.01;
            }
            if (!v) continue;
            mesh.geometry.dispose();
            mesh.geometry = pictureGeometry(v);
            mesh.position.set(...v.position);
            mesh.rotation.y = -v.angle;
            if (light) {
                light.userData.baseOpacity = PICTURE_LIGHT * v.share;
                light.material.opacity = light.userData.baseOpacity * opacity;
            }
        }
    }

    /** The curtain of a shutter, let down by `closed` (0…1) from its upper end; kept, and built again only when it moves. */
    _shutter(piece, closed, plain) {
        const node = this.levelNodes.get(piece.level);
        const old = this._shutters.get(piece.id);
        const fine = !!(TIERS[this.view.opts.quality] || TIERS.low).standard;
        const key = `${Math.round(closed * 1000)}:${fine}`;
        if (old?.key !== key) {
            old?.mesh.removeFromParent();
            old?.mesh.geometry.dispose();
            this._shutters.delete(piece.id);
            const plane = curtainPlane(piece);
            const length = plane.length * Math.max(0, Math.min(1, closed));
            if (length < 0.01 || !node) return;
            const mesh = new Mesh(curtainGeometry(piece.shutter.kind, {width: plane.width, length, out: plane.out, fine, cheeks: Number.isFinite(piece.tilt) ? 0.1 : 0}));
            mesh.position.copy(plane.top);
            mesh.quaternion.copy(plane.quaternion);
            mesh.name = `pane:${piece.id}`;
            mesh.userData = {pieceId: piece.id, overlay: true};
            node.add(mesh);
            this._shutters.set(piece.id, {key, mesh});
        }
        const mesh = this._shutters.get(piece.id)?.mesh;
        if (!mesh) return;
        // its own colour, except in the clay look, which has the theme's
        const c = this.view._look() === 'clay' ? plain : color(piece.shutter.color, plain);
        mesh.material = this.view._ownMaterial(this._storeyOf(piece.level), `blind:curtain:${c.getHexString()}`, () => {
            const mat = this.view._roleMaterial(null, 'opening').clone();
            mat.color.copy(c);
            mat.vertexColors = true;
            return mat;
        });
        // a closed shutter keeps the sun out
        mesh.castShadow = mesh.receiveShadow = this.view.shadowsOn;
    }

    _pane(piece, position, c) {
        if (position === null || position === undefined) return;
        const closed = 1 - Math.max(0, Math.min(100, position)) / 100;
        const [w, h, d] = piece.size || [1, 1, 0.2];
        const roof = Number.isFinite(piece.tilt) ? roofPane(piece) : null; // in the roof's plane
        const height = (roof ? roof.length : h) * closed;
        if (height < 0.01) return;
        const a = piece.angle || 0;
        const [x, y, z] = piece.position || [0, 0, 0];
        const side = (piece.inside || 1) * (d / 2 + 0.03);
        const n = [-Math.sin(a), Math.cos(a)];
        const mesh = new Mesh(new BoxGeometry(w, height, 0.03), this.view._ownMaterial(this._storeyOf(piece.level), `blind:${c.getHexString()}`, () => {
            const mat = this.view._roleMaterial(null, 'opening').clone();
            mat.color.copy(c);
            mat.vertexColors = false; // a box has none, and in the looks with the model's colours it would be black
            return mat;
        }));
        mesh.position.set(x + n[0] * side, y + h - height / 2, z + n[1] * side);
        mesh.rotation.y = -a;
        if (roof) {
            mesh.position.copy(roof.top).addScaledVector(roof.up, -height / 2);
            mesh.quaternion.copy(roof.quaternion);
        }
        mesh.name = `pane:${piece.id}`;
        mesh.userData.pieceId = piece.id;
        mesh.userData.overlay = true;
        const node = this.levelNodes.get(piece.level);
        node?.add(mesh);
        this._overlays.push({object: mesh, storey: this._storeyOf(piece.level), solid: true});
    }

    /**
     * The overlays' opacity follows their storey's fade; called by the view with each storey's opacity and the place its
     * meshes have in the drawing order while it fades (else 0): blinds are drawn with the walls, the rest after the glass.
     */
    fade(storey, opacity, order = 0) {
        for (const {mesh} of this._shutters.values()) if (this._storeyOf(this.index.piece(mesh.userData.pieceId)?.level) === storey) mesh.renderOrder = order && order + 2;
        for (const o of this._overlays) {
            if (o.storey !== storey) continue;
            o.object.userData.drawn ??= o.object.renderOrder;
            o.object.renderOrder = o.solid ? order && order + 2 : o.object.userData.drawn + (order && order + 5);
            if (o.solid) continue;
            o.object.material.opacity = (o.object.userData.baseOpacity ?? 1) * opacity;
            o.object.visible = opacity > 0.01 && !o.object.userData.off;
        }
    }

    /** Overlay objects, for tests and picking. */
    get overlays() {
        return [...this._overlays.map(o => o.object), ...[...this._shutters.values()].map(s => s.mesh)];
    }

    _clearOverlays() {
        for (const {object, solid} of this._overlays) {
            object.removeFromParent();
            object.geometry?.dispose();
            if (!solid) object.material?.dispose();
        }
        this._overlays = [];
        this._pictures = [];
    }

    dispose() {
        this.bins.dispose();
        this._clearOverlays();
        for (const {mesh} of this._shutters.values()) {
            mesh.removeFromParent();
            mesh.geometry.dispose();
        }
        this._shutters.clear();
        this._spot?.dispose();
        this._spot = null;
        this._pictureTex?.dispose();
        this._pictureTex = null;
    }
}
