// The furniture models: each model entry of the archive is parsed once, simplified once per triangle budget
// (pieces that repeat share the result), and only then placed — so 79 identical trees are one simplified
// tree in memory, not 79 full ones. Placement follows Sweet Home 3D's plan: the model (after its
// modelRotation) is fitted into the piece's width × height × depth box, mirrored if asked, tilted by pitch and
// roll, turned by the plan angle and set at (x, level elevation + elevation, y).
import {strFromU8} from 'fflate';
import {MeshoptSimplifier} from 'meshoptimizer';
import {Vector3} from 'three';
import {ConvexHull} from 'three/examples/jsm/math/ConvexHull.js';
import {parseObj, parseMtl, guessMaterial} from './obj.js';
import {gapLoss} from './gaps.js';
import {mat4, CM, toGl} from './geom.js';

// the moving parts of a door or window: the leaf, and its glass and mirror, on hinge or rail N
const LEAF_GROUP = /^sweethome3d_(?:opening|window_pane|window_mirror)_on_(hinge|rail)_(\d+)/;

/**
 * A "slot mesh": indexed triangles in the model's own space with a material slot per vertex. Slots are
 * resolved to colours at placement, because a piece may override the colour of its model's materials.
 */
function slotMesh(vertexCount, indexCount) {
    return {
        pos: new Float32Array(vertexCount * 3),
        nrm: new Float32Array(vertexCount * 3),
        slot: new Uint16Array(vertexCount),
        idx: new Uint32Array(indexCount),
    };
}

const triangles = m => (m ? m.idx.length / 3 : 0);

function computeNormals(pos, idx, nrm) {
    nrm.fill(0);
    for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
        const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const k of [a, b, c]) {
            nrm[k] += nx;
            nrm[k + 1] += ny;
            nrm[k + 2] += nz;
        }
    }
    for (let i = 0; i < nrm.length; i += 3) {
        const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
        nrm[i] /= l;
        nrm[i + 1] /= l;
        nrm[i + 2] /= l;
    }
}

/** Merge parts into one slot mesh. */
function mergeParts(parts) {
    let nv = 0, ni = 0;
    for (const p of parts) {
        nv += p.positions.length / 3;
        ni += p.indices.length;
    }
    if (!ni) return null;
    const m = slotMesh(nv, ni);
    let vo = 0, io = 0;
    for (const p of parts) {
        const n = p.positions.length / 3;
        m.pos.set(p.positions, vo * 3);
        if (p.normals) m.nrm.set(p.normals, vo * 3);
        else {
            const nrm = new Float32Array(p.positions.length);
            computeNormals(p.positions, p.indices, nrm);
            m.nrm.set(nrm, vo * 3);
        }
        m.slot.fill(p.slot, vo, vo + n);
        for (let k = 0; k < p.indices.length; k++) m.idx[io + k] = p.indices[k] + vo;
        vo += n;
        io += p.indices.length;
    }
    return m;
}

/** Keep only the vertices `idx` uses, in first-use order. */
function compact(src, idx) {
    const remap = new Int32Array(src.slot.length).fill(-1);
    let n = 0;
    for (let i = 0; i < idx.length; i++) if (remap[idx[i]] < 0) remap[idx[i]] = n++;
    const out = slotMesh(n, idx.length);
    for (let v = 0; v < remap.length; v++) {
        const j = remap[v];
        if (j < 0) continue;
        out.pos[j * 3] = src.pos[v * 3];
        out.pos[j * 3 + 1] = src.pos[v * 3 + 1];
        out.pos[j * 3 + 2] = src.pos[v * 3 + 2];
        out.nrm[j * 3] = src.nrm[v * 3];
        out.nrm[j * 3 + 1] = src.nrm[v * 3 + 1];
        out.nrm[j * 3 + 2] = src.nrm[v * 3 + 2];
        out.slot[j] = src.slot[v];
    }
    for (let i = 0; i < idx.length; i++) out.idx[i] = remap[idx[i]];
    return out;
}

/** Number of connected islands (vertices welded by position): foliage has thousands of loose leaves. */
function islands(m) {
    const n = m.slot.length;
    const weld = new Map();
    const id = new Int32Array(n);
    for (let i = 0; i < n; i++) {
        const k = `${Math.round(m.pos[i * 3] * 1e3)},${Math.round(m.pos[i * 3 + 1] * 1e3)},${Math.round(m.pos[i * 3 + 2] * 1e3)}`;
        let w = weld.get(k);
        if (w === undefined) weld.set(k, (w = weld.size));
        id[i] = w;
    }
    const parent = new Int32Array(weld.size).map((_, i) => i);
    const find = x => {
        while (parent[x] !== x) x = parent[x] = parent[parent[x]];
        return x;
    };
    for (let t = 0; t < m.idx.length; t += 3) {
        const a = find(id[m.idx[t]]);
        parent[find(id[m.idx[t + 1]])] = a;
        parent[find(id[m.idx[t + 2]])] = a;
    }
    let count = 0;
    for (let i = 0; i < parent.length; i++) if (find(i) === i) count++;
    return count;
}

/** A convex hull as a stand-in for foliage, flat-shaded, each corner taking the slot of the nearest vertex. */
function hullProxy(m, maxTris) {
    const n = m.slot.length;
    const want = Math.max(24, Math.min(4000, maxTris));
    const step = Math.max(1, Math.floor(n / want));
    const pts = [];
    for (let i = 0; i < n; i += step) pts.push(new Vector3(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]));
    const hull = new ConvexHull().setFromPoints(pts);
    const sampleStep = Math.max(1, Math.floor(n / 2000));
    const nearestSlot = p => {
        let best = Infinity, bi = 0;
        for (let i = 0; i < n; i += sampleStep) {
            const dx = m.pos[i * 3] - p.x, dy = m.pos[i * 3 + 1] - p.y, dz = m.pos[i * 3 + 2] - p.z;
            const d = dx * dx + dy * dy + dz * dz;
            if (d < best) [best, bi] = [d, i];
        }
        return m.slot[bi];
    };
    const verts = [], nrms = [], slots = [], idx = [];
    for (const face of hull.faces) {
        let edge = face.edge;
        const ring = [];
        do {
            ring.push(edge.head().point);
            edge = edge.next;
        } while (edge !== face.edge);
        const base = slots.length;
        for (const p of ring) {
            verts.push(p.x, p.y, p.z);
            nrms.push(face.normal.x, face.normal.y, face.normal.z);
            slots.push(nearestSlot(p));
        }
        for (let i = 1; i + 1 < ring.length; i++) idx.push(base, base + i, base + i + 1);
    }
    const out = slotMesh(slots.length, idx.length);
    out.pos.set(verts);
    out.nrm.set(nrms);
    out.slot.set(slots);
    out.idx.set(idx);
    return out;
}

// what a model one looks through may keep, whatever its budget, so that its gaps stay open
const GAP_TRIANGLES = 4000;

/**
 * Simplify a slot mesh to at most about `maxTris` triangles (meshoptimizer; sloppy as the fallback). `gaps`: the axes along
 * which one looks through it: its gaps stay open, for more triangles than asked where need be.
 */
function simplify(m, maxTris, error, gaps = []) {
    if (!m || triangles(m) <= maxTris) return m;
    const target = Math.max(3, maxTris * 3);
    // The simplifier that keeps the shape (edge collapses bounded by an error relative to the piece's size),
    // allowed a little more error when the budget asks for it. A model of many thin parts — a radiator's fins, a
    // chair's spindles — cannot reach a small budget that way; it keeps more triangles than asked (the import
    // spends less elsewhere) instead of being clustered into a blob. Only far over the budget (4×) does the
    // clustering simplifier take over.
    let out;
    for (const e of [error, error * 2.5]) {
        [out] = MeshoptSimplifier.simplify(m.idx, m.pos, 3, target, e, []);
        if (out.length <= target * 1.2) break;
    }
    if (out.length > target * 4) [out] = MeshoptSimplifier.simplifySloppy(m.idx, m.pos, 3, null, target, 0.25);
    if (gaps.length) {
        const loss = gapLoss(m, gaps);
        const most = Math.max(target, GAP_TRIANGLES * 3);
        let least = loss({pos: m.pos, idx: out});
        for (let e = error / 2; least > 0 && e > 5e-4; e /= 2) {
            const [finer] = MeshoptSimplifier.simplify(m.idx, m.pos, 3, target, e, []);
            if (finer.length > most) break;
            const l = loss({pos: m.pos, idx: finer});
            if (l < least) [out, least] = [finer, l];
        }
        if (least > 0 && m.idx.length <= most) return m;
    }
    return compact(m, out);
}

/**
 * The bounding box {min, max} of a model's parts, under the matrix M. `moves` (a door saved open): the matrix each
 * leaf is moved by first, in the model's own space.
 */
function boundsOf(parts, M, moves = null) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const p of parts) {
        const leaf = moves && LEAF_GROUP.exec(p.group);
        const move = leaf && moves.get(`sweethome3d_${leaf[1]}_${leaf[2]}`);
        const T = move ? mat4.mul(M, move) : M;
        for (let i = 0; i < p.positions.length; i += 3) {
            const v = mat4.apply(T, p.positions[i], p.positions[i + 1], p.positions[i + 2]);
            for (let k = 0; k < 3; k++) {
                if (v[k] < min[k]) min[k] = v[k];
                if (v[k] > max[k]) max[k] = v[k];
            }
        }
    }
    return {min, max};
}

/**
 * The models of one archive. `get(name)` parses a model once; `variant(name, {split, budget})` gives its
 * groups (the frame, and for doors and windows each leaf apart) simplified to the budget, cached by budget
 * bucket; `release()` drops what the import no longer needs.
 */
export class ModelLibrary {
    constructor(archive, {error = 0.02} = {}) {
        this.archive = archive;
        this.error = error;
        this.models = new Map();
        this.stats = {models: 0, missing: 0, sourceTriangles: 0, guessedMaterials: 0, hulls: 0, simplified: 0};
    }

    get(name) {
        if (this.models.has(name)) return this.models.get(name);
        let model = null;
        const bytes = name ? this.archive.read(name) : null;
        if (!bytes) {
            this.stats.missing++;
        } else {
            const obj = parseObj(strFromU8(bytes, true));
            this.archive.release(name);
            const dir = name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) : '';
            const mtl = new Map();
            for (const lib of obj.mtllibs) {
                const m = this.archive.read(dir + lib);
                if (m) for (const [k, v] of parseMtl(strFromU8(m, true))) mtl.set(k, v);
            }
            const slots = [];
            const slotOf = new Map();
            let tris = 0;
            for (const p of obj.parts) {
                tris += p.indices.length / 3;
                if (!slotOf.has(p.material)) {
                    let mat = mtl.get(p.material);
                    if (!mat) {
                        mat = guessMaterial(p.material);
                        this.stats.guessedMaterials++;
                    }
                    slotOf.set(p.material, slots.length);
                    slots.push({name: p.material, color: mat.color, opacity: mat.opacity ?? 1});
                }
                p.slot = slotOf.get(p.material);
            }
            model = {name, parts: obj.parts, slots, triangles: tris, fits: new Map(), variants: new Map(), foliage: null};
            this.stats.models++;
            this.stats.sourceTriangles += tris;
        }
        this.models.set(name, model);
        return model;
    }

    /**
     * Bounding box of the model under its modelRotation — from the full model, so simplification never moves the fit.
     * `transformations`: a door or window saved with its leaves moved; its size in the file is that of the open one,
     * so it is measured open. The leaves themselves stay as the model has them.
     */
    fit(model, rotation, transformations = []) {
        const key = [rotation ?? [], ...transformations.map(t => [t.name, ...t.matrix])].join('|');
        let f = model.fits.get(key);
        if (f) return f;
        const R = rotation ? mat4.fromRows3(rotation) : mat4.identity();
        const moves = transformations.length ? new Map(transformations.map(({name, matrix: m}) => [name, [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, m[3], m[7], m[11], 1]])) : null;
        f = {R, ...boundsOf(model.parts, R, moves)};
        model.fits.set(key, f);
        return f;
    }

    /**
     * What a tilted piece's model covers after its pitch and roll: {min, max} in cm around the centre of its upright
     * box, over every vertex of the full model (a turned box reaches further than a model that does not fill it).
     * Null for an upright piece.
     */
    turnedBox(model, piece, fit) {
        const tilt = pieceTilt(piece);
        return tilt && boundsOf(model.parts, mat4.mul(tilt, intoBox(piece, fit)));
    }

    /** True when the model is foliage-like: a great many loose islands (leaves). Checked once. */
    isFoliage(model) {
        if (model.foliage === null) {
            const tris = model.triangles;
            if (tris < 2000) model.foliage = false;
            else {
                const all = mergeParts(model.parts);
                model.foliage = islands(all) > Math.max(200, tris / 20);
            }
        }
        return model.foliage;
    }

    /** The triangle count a budget will really give, for foliage the hull's (estimated before building it). */
    variant(model, {split, budget}) {
        const bucket = Math.max(12, Math.round(2 ** (Math.round(Math.log2(Math.max(budget, 1)) * 4) / 4)));
        const key = `${split ? 's' : 'm'}|${bucket}`;
        let v = model.variants.get(key);
        if (v) return v;
        const groups = new Map();
        for (const p of model.parts) {
            const leaf = split ? LEAF_GROUP.exec(p.group) : null;
            const gkey = leaf ? `${leaf[1]}_${leaf[2]}` : 'frame';
            if (!groups.has(gkey)) groups.set(gkey, {key: gkey, type: leaf ? leaf[1] : null, index: leaf ? Number(leaf[2]) : 0, opaque: [], glass: []});
            const slot = model.slots[p.slot];
            groups.get(gkey)[slot.opacity < 0.99 ? 'glass' : 'opaque'].push(p);
        }
        const foliage = !split && bucket < model.triangles / 2 && this.isFoliage(model);
        const out = [];
        let total = 0;
        for (const g of groups.values()) {
            const res = {key: g.key, type: g.type, index: g.index};
            for (const kind of ['opaque', 'glass']) {
                const m = mergeParts(g[kind]);
                if (!m) continue;
                const share = Math.max(12, Math.round((bucket * triangles(m)) / model.triangles));
                let r;
                if (foliage && kind === 'opaque') {
                    r = hullProxy(m, share);
                    if (triangles(r) > share * 1.5) r = simplify(r, share, 0.1);
                    this.stats.hulls++;
                } else {
                    r = simplify(m, share, this.error, [...new Set(g[kind].flatMap(p => p.gaps))]);
                    if (r !== m) this.stats.simplified++;
                }
                res[kind] = r;
                total += triangles(r);
            }
            out.push(res);
        }
        v = {groups: out, triangles: total, foliage};
        model.variants.set(key, v);
        return v;
    }

    /** Drop the full models once every variant is built; the variants stay. */
    releaseSources() {
        for (const m of this.models.values()) if (m) m.parts = [];
    }
}

/** The colour of a model material on a piece: the piece's per-material colour, its overall colour, else the MTL's. */
function slotColors(piece, model) {
    return model.slots.map(s => {
        const over = piece.materials.find(m => m.name === s.name || m.key === s.name);
        if (over?.color) return over.color;
        if (piece.color) return piece.color;
        return s.color;
    });
}

/** The turn of a piece about its horizontal axes, or null for an upright one. */
function pieceTilt(piece) {
    if (!piece.pitch && !piece.roll) return null;
    // a positive pitch raises the front, a positive roll lowers the right side; pitch comes first
    const pitch = mat4.rotX(-piece.pitch);
    return piece.roll ? mat4.mul(mat4.rotZ(-piece.roll), pitch) : pitch;
}

/** Model space → the piece's upright box, centred at the origin (cm). */
function intoBox(piece, fit) {
    const size = [fit.max[0] - fit.min[0] || 1, fit.max[1] - fit.min[1] || 1, fit.max[2] - fit.min[2] || 1];
    const centre = [(fit.max[0] + fit.min[0]) / 2, (fit.max[1] + fit.min[1]) / 2, (fit.max[2] + fit.min[2]) / 2];
    const M = mat4.mul(mat4.scale(piece.width / size[0], piece.height / size[1], piece.depth / size[2]), mat4.mul(mat4.translate(-centre[0], -centre[1], -centre[2]), fit.R));
    return piece.modelMirrored ? mat4.mul(mat4.scale(-1, 1, 1), M) : M;
}

/**
 * The transform of a piece: model space → world (metres), and the helper mapping fractions of the piece's box
 * (0..1 in width, depth, height — how Home.xml gives hinge axes and light sources) to world points.
 * `turned` is ModelLibrary.turnedBox() of a tilted piece.
 */
export function pieceTransform(piece, fit, turned = null) {
    let M = intoBox(piece, fit);
    // a tilted piece is centred on its place and stands on its elevation by what its turned model really covers
    let lift = piece.height / 2;
    let tilt = pieceTilt(piece);
    if (tilt) {
        const {min, max} = turned;
        lift = (max[1] - min[1]) / 2;
        tilt = mat4.mul(mat4.translate(...min.map((v, k) => -(v + max[k]) / 2)), tilt);
        M = mat4.mul(tilt, M);
    }
    // the plan angle turns clockwise in the plan (y down)
    const place = mat4.mul(mat4.translate(piece.x, piece.level.elevation + piece.elevation + lift, piece.y), mat4.rotY(-piece.angle));
    const toWorld = mat4.mul(mat4.scale(CM, CM, CM), place);
    const boxToWorld = tilt ? mat4.mul(toWorld, tilt) : toWorld;
    const frac = (fx, fy, fz) => mat4.apply(boxToWorld, (fx - 0.5) * piece.width, fz * piece.height - piece.height / 2, (fy - 0.5) * piece.depth);
    return {M: mat4.mul(toWorld, M), frac};
}

/**
 * Write a slot mesh, transformed by M and moved by -origin, into a MeshBuf with colours.
 * Returns the vertex range written: [start, count].
 */
export function placeInto(target, m, M, colors, origin = [0, 0, 0], keep = null) {
    if (!m || !m.idx.length) return null;
    // `keep(slot)`: only the triangles of the slots it accepts (a piece's materials made invisible or transparent)
    let idx = m.idx, remap = null, nv = m.slot.length;
    if (keep) {
        const out = [];
        for (let i = 0; i < m.idx.length; i += 3) if (keep(m.slot[m.idx[i]])) out.push(m.idx[i], m.idx[i + 1], m.idx[i + 2]);
        if (!out.length) return null;
        if (out.length < m.idx.length) {
            remap = new Int32Array(nv).fill(-1);
            let n = 0;
            for (const v of out) if (remap[v] < 0) remap[v] = n++;
            idx = out.map(v => remap[v]);
            nv = n;
        }
    }
    const {det, n: N} = mat4.normalMatrix(M);
    target.reserve(nv, idx.length);
    const base = target.vertexCount;
    const count = m.slot.length;
    for (let i = 0; i < count; i++) {
        if (remap && remap[i] < 0) continue;
        const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2];
        const nx0 = m.nrm[i * 3], ny0 = m.nrm[i * 3 + 1], nz0 = m.nrm[i * 3 + 2];
        let nx = N[0] * nx0 + N[1] * ny0 + N[2] * nz0;
        let ny = N[3] * nx0 + N[4] * ny0 + N[5] * nz0;
        let nz = N[6] * nx0 + N[7] * ny0 + N[8] * nz0;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l;
        ny /= l;
        nz /= l;
        target.vertex(
            M[0] * x + M[4] * y + M[8] * z + M[12] - origin[0],
            M[1] * x + M[5] * y + M[9] * z + M[13] - origin[1],
            M[2] * x + M[6] * y + M[10] * z + M[14] - origin[2],
            nx, ny, nz, colors[m.slot[i]],
        );
    }
    const flip = det < 0;
    for (let i = 0; i < idx.length; i += 3) {
        const a = base + idx[i], b = base + idx[i + 1], c = base + idx[i + 2];
        if (flip) target.triangle(a, c, b);
        else target.triangle(a, b, c);
    }
    return [base, nv];
}

/**
 * How a piece shows each slot of its model: 'hide' (a material the user made invisible in Sweet Home 3D: alpha 0),
 * 'glass' (made partly transparent: drawn with the glass), or 'keep'.
 */
export function slotModes(piece, model) {
    return model.slots.map(s => {
        const over = piece.materials?.find(m => m.name === s.name || m.key === s.name);
        const a = over?.alpha ?? 1;
        if (a <= 0.01) return 'hide';
        if (a < 0.99) return 'glass';
        return 'keep';
    });
}

/**
 * Place a group's opaque and glass meshes into a pair of buffers, honouring the piece's slot modes. Returns the
 * ranges {opaque, glass} ([firstVertex, count]) that were written.
 */
export function placeGroup(pair, g, M, colors, origin, modes) {
    const ranges = {};
    if (!modes || modes.every(x => x === 'keep')) {
        for (const k of ['opaque', 'glass']) {
            const r = placeInto(pair[k], g[k], M, colors, origin);
            if (r) ranges[k] = r;
        }
        return ranges;
    }
    const o = placeInto(pair.opaque, g.opaque, M, colors, origin, s => modes[s] === 'keep');
    if (o) ranges.opaque = o;
    // the glass: parts made transparent, then the model's own glass, one after the other (one range)
    const a = placeInto(pair.glass, g.opaque, M, colors, origin, s => modes[s] === 'glass');
    const b = placeInto(pair.glass, g.glass, M, colors, origin, s => modes[s] !== 'hide');
    if (a && b) ranges.glass = [a[0], a[1] + b[1]];
    else if (a || b) ranges.glass = a || b;
    return ranges;
}

export {slotColors, toGl};
