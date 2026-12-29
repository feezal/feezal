// Triangles of one flat face of a model. Most faces are convex, and a fan from the first corner is right for them. The
// front of a railing, a door or a picture frame often is ONE outline that runs around all its gaps, reaching each by
// an edge there and back: a fan would lay triangles across the gaps.
import earcut from 'earcut';

const FAN_ERROR = 1e-5; // the share of a face's area a fan may cover twice (rounding in the file) and still be right
const CUT_ERROR = 1e-3; // the same for a cut outline; above it other first corners are tried
const TRIES = 8;

/** Twice the signed area of a triangle of flat [u, v, …] points. */
const cross = (p, a, b, c) => (p[b * 2] - p[a * 2]) * (p[c * 2 + 1] - p[a * 2 + 1]) - (p[b * 2 + 1] - p[a * 2 + 1]) * (p[c * 2] - p[a * 2]);

/** The face's corners in its own plane, seen from its front (Newell's normal): {flat, area (doubled), axis
 * (the one it looks along most)}; null without an area. */
function project(positions, face) {
    const n = face.length, o = face[0] * 3;
    const at = (i, k) => positions[face[i % n] * 3 + k] - positions[o + k];
    const N = [0, 0, 0];
    for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) {
            const u = (k + 1) % 3, v = (k + 2) % 3;
            N[k] += at(i, u) * at(i + 1, v) - at(i + 1, u) * at(i, v);
        }
    }
    const area = Math.hypot(...N);
    if (!(area > 0) || !Number.isFinite(area)) return null;
    const w = N.map(x => x / area);
    const least = w.map(Math.abs).indexOf(Math.min(...w.map(Math.abs)));
    const e = [0, 0, 0];
    e[least] = 1;
    const norm = a => a.map(x => x / Math.hypot(...a));
    const x = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const U = norm(x(e, w)), V = x(w, U);
    const flat = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) {
        const p = [at(i, 0), at(i, 1), at(i, 2)];
        flat[i * 2] = p[0] * U[0] + p[1] * U[1] + p[2] * U[2];
        flat[i * 2 + 1] = p[0] * V[0] + p[1] * V[1] + p[2] * V[2];
    }
    return {flat, area, axis: w.map(Math.abs).indexOf(Math.max(...w.map(Math.abs)))};
}

/** What the triangles cover too much (or too little) of a face, as a share of its area. */
const errorOf = (flat, area, tris) => {
    let sum = 0;
    for (let i = 0; i < tris.length; i += 3) sum += Math.abs(cross(flat, tris[i], tris[i + 1], tris[i + 2]));
    return Math.abs(sum - area) / area;
};

/**
 * The triangles of a face, turned as the face is.
 * @param {ArrayLike<number>} positions  x, y, z of all vertices
 * @param {number[]} face  its corners: vertex indices, in order
 * @returns {{triangles: number[], axis: number}}  vertex indices; `axis`: a face with notches or holes looks along this one
 *   most (0…2), −1 for every other face
 */
export function faceTriangles(positions, face) {
    const n = face.length;
    const fan = [];
    for (let i = 1; i + 1 < n; i++) fan.push(0, i, i + 1);
    const named = list => list.map(i => face[i]);
    if (n < 4) return {triangles: named(fan), axis: -1};
    const plane = project(positions, face);
    // a face without an area, or with a broken corner: as good as nothing either way
    if (!plane) return {triangles: named(fan), axis: -1};
    const {flat, area, axis} = plane;
    // (a fan with no triangle the wrong way round covers nothing twice)
    let best = fan, least = errorOf(flat, area, fan);
    if (least <= FAN_ERROR) return {triangles: named(fan), axis: -1};
    // An outline that touches itself has more than one way to be cut, and rounding may block one of them: the first
    // corner decides. The best of a few wins, never worse than the fan.
    for (let t = 0; t < TRIES && least > CUT_ERROR; t++) {
        const first = Math.floor((t * n) / TRIES);
        const turned = new Float64Array(n * 2);
        for (let i = 0; i < n * 2; i++) turned[i] = flat[(i + first * 2) % (n * 2)];
        const tris = Array.from(earcut(turned, null, 2), i => (i + first) % n);
        const error = tris.length ? errorOf(flat, area, tris) : Infinity;
        if (error < least) [best, least] = [tris, error];
    }
    // four corners that still cross are no notch but a warped face: the fan covers it
    if (best === fan || (n === 4 && least > CUT_ERROR)) return {triangles: named(fan), axis: -1};
    for (let i = 0; i < best.length; i += 3) {
        if (cross(flat, best[i], best[i + 1], best[i + 2]) < 0) [best[i + 1], best[i + 2]] = [best[i + 2], best[i + 1]];
    }
    return {triangles: named(best), axis};
}
