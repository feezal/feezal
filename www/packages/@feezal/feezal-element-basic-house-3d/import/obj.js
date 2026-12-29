// A small Wavefront OBJ/MTL reader: positions, normals, faces (as triangles, see faces.js), groups and materials.
// Texture coordinates are dropped (the single-colour look does not need them).
import {faceTriangles} from './faces.js';

/**
 * @returns {{parts: Array<{group: string, material: string, positions: Float32Array, normals: Float32Array|null,
 *   indices: Uint32Array, gaps: number[]}>, mtllibs: string[]}} — one part per (group, material) pair, vertices
 *   deduplicated per OBJ index triple. `gaps`: the axes (0…2) its faces with notches or holes look along.
 */
export function parseObj(text) {
    const v = [];
    const vn = [];
    const parts = new Map();
    const mtllibs = [];
    let group = 'default';
    let material = '';
    let part = null;
    const getPart = () => {
        const key = group + '\u0000' + material;
        let p = parts.get(key);
        if (!p) {
            p = {group, material, positions: [], normals: [], hasNormals: true, indices: [], gaps: new Set(), map: new Map()};
            parts.set(key, p);
        }
        return p;
    };
    let start = 0;
    const len = text.length;
    while (start < len) {
        let end = text.indexOf('\n', start);
        if (end < 0) end = len;
        const line = text.slice(start, end).trim();
        start = end + 1;
        if (!line || line[0] === '#') continue;
        const sp = line.search(/\s/);
        const tag = sp < 0 ? line : line.slice(0, sp);
        const rest = sp < 0 ? '' : line.slice(sp + 1).trim();
        switch (tag) {
            case 'v': {
                const a = rest.split(/\s+/);
                v.push(+a[0], +a[1], +a[2]);
                break;
            }
            case 'vn': {
                const a = rest.split(/\s+/);
                vn.push(+a[0], +a[1], +a[2]);
                break;
            }
            case 'g':
            case 'o':
                group = rest || 'default';
                part = null;
                break;
            case 'usemtl':
                material = rest;
                part = null;
                break;
            case 'mtllib':
                mtllibs.push(...rest.split(/\s+/));
                break;
            case 'f': {
                part ||= getPart();
                const idx = [];
                for (const t of rest.split(/\s+/)) {
                    let p = part.map.get(t);
                    if (p === undefined) {
                        const [a, , c] = t.split('/');
                        let pi = parseInt(a, 10);
                        pi = pi < 0 ? v.length / 3 + pi : pi - 1;
                        let ni = c ? parseInt(c, 10) : NaN;
                        if (!Number.isNaN(ni)) ni = ni < 0 ? vn.length / 3 + ni : ni - 1;
                        p = part.positions.length / 3;
                        part.positions.push(v[pi * 3], v[pi * 3 + 1], v[pi * 3 + 2]);
                        if (ni >= 0 && ni * 3 < vn.length) part.normals.push(vn[ni * 3], vn[ni * 3 + 1], vn[ni * 3 + 2]);
                        else {
                            part.hasNormals = false;
                            part.normals.push(0, 0, 0);
                        }
                        part.map.set(t, p);
                    }
                    idx.push(p);
                }
                const {triangles, axis} = faceTriangles(part.positions, idx);
                for (const i of triangles) part.indices.push(i);
                if (axis >= 0) part.gaps.add(axis);
                break;
            }
            default:
                break; // vt, s, l, p … ignored
        }
    }
    const out = [];
    for (const p of parts.values()) {
        if (!p.indices.length) continue;
        if (p.positions.some(x => !Number.isFinite(x))) continue; // a broken face reference
        out.push({
            group: p.group,
            material: p.material,
            positions: new Float32Array(p.positions),
            normals: p.hasNormals ? new Float32Array(p.normals) : null,
            indices: new Uint32Array(p.indices),
            gaps: [...p.gaps],
        });
    }
    return {parts: out, mtllibs};
}

/** @returns {Map<string, {color: number[], opacity: number}>} */
export function parseMtl(text) {
    const mats = new Map();
    let cur = null;
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!line || line[0] === '#') continue;
        const sp = line.search(/\s/);
        const tag = sp < 0 ? line : line.slice(0, sp);
        const rest = sp < 0 ? '' : line.slice(sp + 1).trim();
        if (tag === 'newmtl') {
            cur = {color: [0.8, 0.8, 0.8], opacity: 1};
            mats.set(rest, cur);
        } else if (!cur) continue;
        else if (tag === 'Kd') cur.color = rest.split(/\s+/).slice(0, 3).map(Number);
        else if (tag === 'd') cur.opacity = Number(rest.split(/\s+/)[0]);
        else if (tag === 'Tr') cur.opacity = 1 - Number(rest.split(/\s+/)[0]);
    }
    return mats;
}

// Models stored without an MTL use the material names of the old Wavefront default library ("white",
// "flltgrey", "amber", "glasstransparent" …). No table for them is at hand, so a guess by name: good enough
// for a single-colour look.
const WORDS = [
    ['glass', [0.75, 0.85, 0.9], 0.3],
    ['trans', [0.9, 0.7, 0.3], 0.5],
    ['dkdkgrey', [0.12, 0.12, 0.12]],
    ['dkgrey', [0.25, 0.25, 0.25]],
    ['ltgrey', [0.75, 0.75, 0.75]],
    ['grey', [0.5, 0.5, 0.5]],
    ['silver', [0.75, 0.75, 0.78]],
    ['white', [0.95, 0.95, 0.95]],
    ['black', [0.04, 0.04, 0.04]],
    ['amber', [0.9, 0.6, 0.15]],
    ['redwood', [0.55, 0.25, 0.15]],
    ['redbrick', [0.6, 0.25, 0.2]],
    ['redorange', [0.9, 0.35, 0.1]],
    ['ruby', [0.6, 0.05, 0.1]],
    ['red', [0.8, 0.1, 0.1]],
    ['yelloworng', [0.95, 0.65, 0.1]],
    ['yellow_green', [0.6, 0.8, 0.2]],
    ['yellow', [0.95, 0.85, 0.2]],
    ['lime', [0.5, 0.9, 0.2]],
    ['green', [0.3, 0.7, 0.3]],
    ['emerald', [0.1, 0.6, 0.35]],
    ['mint', [0.6, 0.9, 0.7]],
    ['sky_blue', [0.5, 0.75, 0.95]],
    ['blue', [0.15, 0.3, 0.85]],
    ['iris', [0.35, 0.3, 0.75]],
    ['periwinkle', [0.6, 0.6, 0.95]],
    ['lavendar', [0.75, 0.65, 0.9]],
    ['violet', [0.55, 0.3, 0.75]],
    ['purple', [0.45, 0.2, 0.55]],
    ['bone', [0.9, 0.87, 0.78]],
    ['tan', [0.82, 0.7, 0.55]],
    ['sand', [0.85, 0.78, 0.6]],
    ['blonde', [0.9, 0.8, 0.55]],
    ['flesh', [0.95, 0.75, 0.65]],
    ['skin', [0.75, 0.55, 0.4]],
    ['brown', [0.45, 0.3, 0.18]],
];

export function guessMaterial(name) {
    const n = (name || '').toLowerCase();
    for (const [w, color, opacity] of WORDS) if (n.includes(w)) return {color, opacity: opacity ?? 1, guessed: true};
    return {color: [0.7, 0.7, 0.7], opacity: 1, guessed: true};
}
