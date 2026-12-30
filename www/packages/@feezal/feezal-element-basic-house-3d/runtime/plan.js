// The house as a floor plan, without three.js and without WebGL: what the 2D fallback draws. A house file carries
// its semantics in the glTF JSON (format.js) — levels, room polygons, every piece with its position, size and
// angle — so the plan is read from the GLB's JSON chunk alone; the meshes are never decoded.
import {KIND, isHouse} from '../format.js';
import {groupStoreys} from './camera.js';
import {buildIndex} from '../bindings.js';
import {withMoves} from './moving.js';

/** Can this browser draw the 3D house (three.js needs WebGL 2)? */
export function webgl2Available() {
    try {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2');
        // give the probe context back at once: browsers allow only a handful per page
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
        return !!gl;
    } catch {
        return false;
    }
}

const bufferCache = new Map(); // url → Promise<ArrayBuffer>: shared by the 3D view and the plan

/** Fetch a model once per page (a view switch, a second house or a rebuild does not fetch it again). */
export function fetchModel(url) {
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

/** The JSON chunk of a GLB (an ArrayBuffer or a typed array). Throws on anything that is not a GLB. */
export function glbJson(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB file');
    const length = dv.getUint32(12, true);
    if (dv.getUint32(16, true) !== 0x4e4f534a || 20 + length > bytes.byteLength) throw new Error('The GLB has no JSON chunk');
    return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
}

/**
 * The floor plan of a house GLB: {house, levels, storeys: [{id, name, elevation, levels}], index (bindings.js
 * buildIndex)}, or null for a GLB that is not a house (a plain model has no plan).
 *
 * Each level: {id, name, elevation, storey, rooms: [room extras], pieces: [piece extras + {group}]}, where group is
 * the merged node the piece belongs to (furniture, outdoor, openings, lights).
 */
export function readPlan(buffer) {
    const json = glbJson(buffer);
    const nodes = json.nodes || [];
    const extras = i => nodes[i]?.extras || {};
    const roots = json.scenes?.[json.scene ?? 0]?.nodes || [];
    let houseIdx = -1;
    const find = list => {
        for (const i of list) {
            if (houseIdx >= 0) return;
            if (isHouse(extras(i))) houseIdx = i;
            else find(nodes[i]?.children || []);
        }
    };
    find(roots);
    if (houseIdx < 0) return null;
    const levels = [];
    for (const li of nodes[houseIdx].children || []) {
        const lx = extras(li);
        if (lx.kind !== KIND.level) continue;
        const rooms = [];
        const pieces = [], parts = [];
        for (const ci of nodes[li].children || []) {
            const cx = extras(ci);
            if (cx.kind === KIND.room && Array.isArray(cx.polygon)) rooms.push(cx);
            for (const i of nodes[ci].children || []) if (extras(i).kind === KIND.moving) parts.push(extras(i));
            if (Array.isArray(cx.pieces)) {
                for (const p of cx.pieces) if (p?.id) pieces.push({...p, kind: p.kind === 'lights' ? 'light' : p.kind, group: cx.kind});
            }
        }
        levels.push({...lx, rooms, pieces: withMoves(pieces, parts)});
    }
    levels.sort((a, b) => a.elevation - b.elevation || (a.elevationIndex ?? 0) - (b.elevationIndex ?? 0));
    const storeys = groupStoreys(levels);
    for (const lv of levels) {
        const s = storeys.findIndex(x => x.levels.includes(lv.id));
        lv.storey = s >= 0 ? s : null;
    }
    const index = buildIndex(levels);
    return {house: extras(houseIdx), levels, storeys, index};
}

/**
 * The plan's bounds of a storey ([minX, minZ, maxX, maxZ]), from its rooms (else its indoor pieces), or null. `more`: pieces
 * that are drawn though they stand outside.
 */
export function storeyBounds(plan, storey, more = []) {
    let b = null;
    const add = (x, z) => {
        b = b ? [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)] : [x, z, x, z];
    };
    const levels = plan.levels.filter(l => l.storey === storey);
    for (const l of levels) for (const r of l.rooms) for (const [x, z] of r.polygon) add(x, z);
    if (!b) {
        for (const l of levels) {
            for (const p of l.pieces) if (p.group !== 'outdoor' && p.position) add(p.position[0], p.position[2]);
        }
    }
    if (b) {
        for (const {position, size} of more) {
            if (!position) continue;
            const r = Math.hypot(size?.[0] || 0, size?.[2] || 0) / 2;
            add(position[0] - r, position[2] - r);
            add(position[0] + r, position[2] + r);
        }
    }
    return b;
}
