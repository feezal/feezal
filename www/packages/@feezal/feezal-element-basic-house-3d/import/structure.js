// Walls, floors, ceilings and slab edges built from the plan in Home.xml — our own construction from the
// data: each wall is a prism along its axis; its two sides are mitred against the walls it is joined to
// (wallAtStart / wallAtEnd); doors and windows standing in it cut openings of their shape; floors and ceilings
// are the room polygons, triangulated; under the roof a ceiling follows the walls' heights, and
// staircases cut their wells.
import earcut from 'earcut';
import {MeshBuf, toGl, polygonArea} from './geom.js';
import {cutOut, region} from './plane.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, s) => [a[0] * s, a[1] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const unit = v => v.map(x => x / 0.01); // toGl() scales by 1/100; a direction must not shrink

function lineIntersect(p, d, q, e) {
    const den = cross(d, e);
    if (Math.abs(den) < 1e-9) return null;
    const t = cross(sub(q, p), e) / den;
    return add(p, mul(d, t));
}

/** Split arc walls into straight segments (chained to each other); link the segments to their neighbours. */
function segmentWalls(walls, problems) {
    const segs = [];
    const byId = new Map();
    for (const w of walls) {
        const S = [w.xStart, w.yStart], E = [w.xEnd, w.yEnd];
        if (![...S, ...E].every(Number.isFinite)) continue;
        const h0 = w.height ?? w.level.height;
        const h1 = w.heightAtEnd ?? h0;
        let pts = [S, E];
        if (w.arcExtent && Math.abs(w.arcExtent) > 1e-3) {
            const a = w.arcExtent;
            const c = sub(E, S);
            const len = Math.hypot(...c);
            const M = mul(add(S, E), 0.5);
            const n = [-c[1] / len, c[0] / len];
            const C = add(M, mul(n, len / 2 / Math.tan(a / 2)));
            const a0 = Math.atan2(S[1] - C[1], S[0] - C[0]);
            const a1 = Math.atan2(E[1] - C[1], E[0] - C[0]);
            const r = Math.hypot(S[0] - C[0], S[1] - C[1]);
            const steps = Math.max(3, Math.ceil(Math.abs(a) / (Math.PI / 16)));
            let sweep = a1 - a0;
            while (sweep > Math.PI * 2) sweep -= Math.PI * 2;
            while (sweep < -Math.PI * 2) sweep += Math.PI * 2;
            if (Math.sign(sweep) !== Math.sign(-a) && Math.abs(sweep) > 1e-6) sweep += sweep > 0 ? -Math.PI * 2 : Math.PI * 2;
            if (Math.abs(Math.abs(sweep) - Math.abs(a)) > 0.05) sweep = -a;
            pts = [];
            for (let i = 0; i <= steps; i++) {
                const t = a0 + (sweep * i) / steps;
                pts.push(i === 0 ? S : i === steps ? E : [C[0] + r * Math.cos(t), C[1] + r * Math.sin(t)]);
            }
            problems.add('Arc walls are approximated by straight segments.');
        }
        const lens = [];
        for (let i = 0; i + 1 < pts.length; i++) lens.push(Math.hypot(...sub(pts[i + 1], pts[i])));
        const L = lens.reduce((s, x) => s + x, 0) || 1;
        const list = [];
        let acc = 0;
        for (let i = 0; i < lens.length; i++) {
            const s = {
                wall: w, S: pts[i], E: pts[i + 1], t: w.thickness,
                h0: h0 + ((h1 - h0) * acc) / L,
                h1: h0 + ((h1 - h0) * (acc + lens[i])) / L,
                prev: null, next: null, prevRel: null, nextRel: null,
            };
            acc += lens[i];
            if (i > 0) {
                s.prev = list[i - 1];
                s.prevRel = 'chain';
                list[i - 1].next = s;
                list[i - 1].nextRel = 'chain';
            }
            list.push(s);
        }
        byId.set(w.id, list);
        segs.push(...list);
    }
    const wallById = new Map(walls.map(w => [w.id, w]));
    for (const w of walls) {
        const list = byId.get(w.id);
        if (!list) continue;
        const first = list[0], last = list[list.length - 1];
        const ws = w.wallAtStart && byId.get(w.wallAtStart);
        if (ws) {
            const other = wallById.get(w.wallAtStart);
            if (other.wallAtEnd === w.id) [first.prev, first.prevRel] = [ws[ws.length - 1], 'chain'];
            else if (other.wallAtStart === w.id) [first.prev, first.prevRel] = [ws[0], 'headToHead'];
        }
        const we = w.wallAtEnd && byId.get(w.wallAtEnd);
        if (we) {
            const other = wallById.get(w.wallAtEnd);
            if (other.wallAtStart === w.id) [last.next, last.nextRel] = [we[0], 'chain'];
            else if (other.wallAtEnd === w.id) [last.next, last.nextRel] = [we[we.length - 1], 'endToEnd'];
        }
    }
    return segs;
}

function frame(s) {
    const v = sub(s.E, s.S);
    const L = Math.hypot(...v);
    const d = L > 0 ? mul(v, 1 / L) : [1, 0];
    return {L, d, n: [-d[1], d[0]]};
}

/** Corners of a segment's two sides at start and end, mitred against the neighbours. */
function corners(s) {
    const {L, d, n} = frame(s);
    const half = s.t / 2;
    const side = sign => {
        const off = mul(n, sign * half);
        let start = add(s.S, off);
        let end = add(s.E, off);
        if (s.prev) {
            const pf = frame(s.prev);
            const ps = s.prevRel === 'chain' ? sign : -sign;
            const p = lineIntersect(add(s.S, off), d, add(s.prev.S, mul(pf.n, (ps * s.prev.t) / 2)), pf.d);
            if (p && Math.hypot(...sub(p, s.S)) < 3 * Math.max(s.t, s.prev.t) + 1) start = p;
        }
        if (s.next) {
            const nf = frame(s.next);
            const ns = s.nextRel === 'chain' ? sign : -sign;
            const p = lineIntersect(add(s.S, off), d, add(s.next.S, mul(nf.n, (ns * s.next.t) / 2)), nf.d);
            if (p && Math.hypot(...sub(p, s.E)) < 3 * Math.max(s.t, s.next.t) + 1) end = p;
        }
        return {start, end, u0: dot(sub(start, s.S), d), u1: dot(sub(end, s.S), d), off: sign * half};
    };
    return {L, d, n, A: side(1), B: side(-1)};
}

const NEARLY = Math.sin(Math.PI / 720); // a quarter of a degree

/**
 * Openings in a segment from the doors and windows of its level: [{u0, u1, z0, z1, rings}] in cm along the axis and
 * up. `rings` is the outline of a hole that is not the whole rectangle, else null. Like Sweet Home 3D, an opening has
 * its shape in a straight wall in line with it only, and its part in the wall counts when its leaves were moved (the
 * box is then larger than the hole); otherwise it is the box.
 */
function openingsFor(s, doors, baseZ) {
    const {L, d, n} = frame(s);
    const out = [];
    for (const dw of doors) {
        if (dw.level !== s.wall.level) continue;
        const dir = [Math.cos(dw.angle), Math.sin(dw.angle)];
        const off = Math.abs(cross(d, dir));
        if (off > Math.sin((15 * Math.PI) / 180)) continue; // not parallel to this wall
        const rel = sub([dw.x, dw.y], s.S);
        const u = dot(rel, d);
        if (Math.abs(dot(rel, n)) > s.t / 2 + dw.depth / 2 + 1) continue;
        const z = dw.level.elevation + dw.elevation;
        let o = {u0: u - dw.width / 2, u1: u + dw.width / 2, z0: z, z1: z + dw.height, rings: null};
        if (!s.wall.arcExtent && off < NEARLY) {
            const {part, rings} = holeOf(dw);
            // from the box's unit square (x to the piece's right, y down) to the wall
            const flip = dw.modelMirrored !== dot(d, dir) < 0 ? -1 : 1;
            const at = ([x, y]) => [u + flip * (x - 0.5) * dw.width, z + (1 - y) * dw.height];
            if (part) {
                const [a, b] = [at([part.left, part.top + part.height]), at([part.left + part.width, part.top])];
                o = {u0: Math.min(a[0], b[0]), u1: Math.max(a[0], b[0]), z0: a[1], z1: b[1], rings: null};
            }
            if (rings) o.rings = rings.map(r => r.map(at));
        }
        if (o.u1 <= 0 || o.u0 >= L) continue;
        out.push({...o, z0: Math.max(o.z0, baseZ)});
    }
    return out;
}

/**
 * The hole a door or window makes in its wall, in the unit square of its box: {part, rings}. `part` is the rectangle
 * in the wall when that is not the box; `rings` the cut-out within it when that is no rectangle.
 */
function holeOf(dw) {
    const w = dw.wallPart;
    const part = dw.transformations.length && w.width > 0 && w.height > 0 && (w.left || w.top || w.width !== 1 || w.height !== 1) ? w : null;
    let rings = null;
    if (dw.cutOutShape) {
        const shape = cutOut(dw.cutOutShape, 0.5 / Math.max(dw.width, dw.height));
        const whole = shape.length === 1 && Math.abs(polygonArea(shape[0])) > 0.9999 && shape[0].every(p => p.every(v => v > -1e-4 && v < 1.0001));
        const {left, top, width, height} = part ?? {left: 0, top: 0, width: 1, height: 1};
        if (!whole) rings = shape.map(r => r.map(([x, y]) => [left + x * width, top + y * height]));
    }
    return {part, rings};
}

/** Solid intervals of [lo, hi] minus the given intervals. */
function subtract(lo, hi, cuts) {
    let parts = [[lo, hi]];
    for (const [a, b] of cuts) {
        const next = [];
        for (const [p, q] of parts) {
            if (b <= p || a >= q) next.push([p, q]);
            else {
                if (a > p) next.push([p, a]);
                if (b < q) next.push([b, q]);
            }
        }
        parts = next;
    }
    return parts.filter(([p, q]) => q - p > 0.01);
}

/** Build all walls. Returns {byLevel: Map<level, MeshBuf>, wallIds: Map<level, id[]>, cuts, segments} (segments: for topCeilings()). */
export function buildWalls(home, problems) {
    const segs = segmentWalls(home.walls, problems);
    const doors = home.pieces.filter(p => p.tag === 'doorOrWindow' && p.visible && Number.isFinite(p.width));
    const lowest = home.levels[0];
    const byLevel = new Map();
    const wallIds = new Map();
    let cuts = 0;
    for (const s of segs) {
        const lvl = s.wall.level;
        // walls of upper storeys reach down through the floor, so the slab edge is closed
        const baseZ = lvl.elevation === lowest.elevation ? lvl.elevation : lvl.elevation - lvl.floorThickness;
        const top0 = lvl.elevation + s.h0, top1 = lvl.elevation + s.h1;
        const c = corners(s);
        if (c.L < 0.01) continue;
        const topAt = u => top0 + ((top1 - top0) * u) / c.L;
        const P = (u, off, z) => {
            const p = add(add(s.S, mul(c.d, u)), mul(c.n, off));
            return toGl(p[0], p[1], z);
        };
        let mesh = byLevel.get(lvl);
        if (!mesh) {
            byLevel.set(lvl, (mesh = new MeshBuf()));
            wallIds.set(lvl, new Set());
        }
        wallIds.get(lvl).add(s.wall.id);
        const ops = openingsFor(s, doors, baseZ);
        cuts += ops.length;
        const face = (u0, u1) => [[[u0, baseZ], [u1, baseZ], [u1, topAt(u1)], [u0, topAt(u0)]]];
        const box = o => [[[o.u0, o.z0], [o.u1, o.z0], [o.u1, o.z1], [o.u0, o.z1]]];
        // the two sides, as columns between the openings' edges
        for (const side of [c.A, c.B]) {
            const nrm = unit(toGl(c.n[0] * Math.sign(side.off), c.n[1] * Math.sign(side.off), 0));
            const lo = Math.min(side.u0, side.u1), hi = Math.max(side.u0, side.u1);
            const edges = new Set([lo, hi]);
            for (const o of ops) {
                if (o.u0 > lo && o.u0 < hi) edges.add(o.u0);
                if (o.u1 > lo && o.u1 < hi) edges.add(o.u1);
            }
            const us = [...edges].sort((a, b) => a - b);
            for (let i = 0; i + 1 < us.length; i++) {
                const ua = us[i], ub = us[i + 1];
                const mid = (ua + ub) / 2;
                const here = ops.filter(o => o.u0 <= mid && o.u1 >= mid);
                if (here.some(o => o.rings)) {
                    // one of another shape: this column in one piece, without the holes in it
                    const at = ring => ring.map(([u, z]) => P(u, side.off, z));
                    const parts = region([face(ua, ub), ...here.flatMap(o => [box(o), o.rings ?? box(o)])], (inFace, ...hole) => inFace && !here.some((_, k) => hole[2 * k] && hole[2 * k + 1]));
                    for (const p of parts) mesh.addPolygon(at(p.outer), nrm, p.holes.map(at));
                    continue;
                }
                const holes = here.map(o => [o.z0, o.z1]);
                const topMid = Math.max(topAt(ua), topAt(ub));
                for (const [za, zb] of subtract(baseZ, topMid, holes)) {
                    const zbA = zb >= topMid - 0.01 ? topAt(ua) : zb;
                    const zbB = zb >= topMid - 0.01 ? topAt(ub) : zb;
                    mesh.addQuad(P(ua, side.off, za), P(ub, side.off, za), P(ub, side.off, zbB), P(ua, side.off, zbA), nrm);
                }
            }
        }
        // the reveals of the openings: along the outline of one of another shape …
        for (const o of ops.filter(x => x.rings)) {
            for (const {outer, holes} of region([face(0, c.L), box(o), o.rings], (...all) => all.every(Boolean))) {
                for (const ring of [outer, ...holes]) {
                    ring.forEach(([u, z], i) => {
                        const [u2, z2] = ring[(i + 1) % ring.length];
                        const len = Math.hypot(u2 - u, z2 - z);
                        // not where the hole runs out of the wall
                        const on = f => f(u, z) && f(u2, z2);
                        if (on(x => x < 0.01) || on(x => x > c.L - 0.01) || on((x, y) => y < baseZ + 0.01) || on((x, y) => y > topAt(x) - 0.01)) return;
                        // the hole lies on the left of its outline
                        const [nu, nz] = [-(z2 - z) / len, (u2 - u) / len];
                        mesh.addQuad(P(u, c.A.off, z), P(u, c.B.off, z), P(u2, c.B.off, z2), P(u2, c.A.off, z2), unit(toGl(c.d[0] * nu, c.d[1] * nu, nz)));
                    });
                }
            }
        }
        // … and jambs, lintel, sill of a rectangle
        for (const o of ops.filter(x => !x.rings)) {
            const u0 = Math.max(o.u0, 0), u1 = Math.min(o.u1, c.L);
            const z1 = Math.min(o.z1, Math.min(topAt(u0), topAt(u1)));
            const hA = c.A.off, hB = c.B.off;
            const along = unit(toGl(c.d[0], c.d[1], 0));
            if (o.u0 > 0) mesh.addQuad(P(u0, hA, o.z0), P(u0, hB, o.z0), P(u0, hB, z1), P(u0, hA, z1), along);
            if (o.u1 < c.L) mesh.addQuad(P(u1, hA, o.z0), P(u1, hB, o.z0), P(u1, hB, z1), P(u1, hA, z1), along.map(x => -x));
            if (o.z1 < Math.min(topAt(u0), topAt(u1)) - 0.01) mesh.addQuad(P(u0, hA, z1), P(u1, hA, z1), P(u1, hB, z1), P(u0, hB, z1), [0, -1, 0]);
            if (o.z0 > baseZ + 0.01) mesh.addQuad(P(u0, hA, o.z0), P(u1, hA, o.z0), P(u1, hB, o.z0), P(u0, hB, o.z0), [0, 1, 0]);
        }
        // the top
        const tz = side => [toGl(side.start[0], side.start[1], topAt(side.u0)), toGl(side.end[0], side.end[1], topAt(side.u1))];
        const [a0, a1] = tz(c.A), [b0, b1] = tz(c.B);
        mesh.addPolygon([a0, a1, b1, b0], [0, 1, 0]);
        // end caps where nothing is joined
        const capN = sgn => unit(toGl(c.d[0] * sgn, c.d[1] * sgn, 0));
        if (!s.prev) mesh.addQuad(toGl(c.A.start[0], c.A.start[1], baseZ), toGl(c.B.start[0], c.B.start[1], baseZ), toGl(c.B.start[0], c.B.start[1], top0), toGl(c.A.start[0], c.A.start[1], top0), capN(-1));
        if (!s.next) mesh.addQuad(toGl(c.A.end[0], c.A.end[1], baseZ), toGl(c.B.end[0], c.B.end[1], baseZ), toGl(c.B.end[0], c.B.end[1], top1), toGl(c.A.end[0], c.A.end[1], top1), capN(1));
    }
    return {byLevel, wallIds: new Map([...wallIds].map(([k, v]) => [k, [...v]])), cuts, segments: segs};
}

/** Does a wall stand on a level, or reach up into it from below? */
function wallAtLevel(wall, level) {
    const own = wall.level;
    if (own === level) return true;
    if (own.elevation === level.elevation) return own.elevationIndex < level.elevationIndex;
    return own.elevation < level.elevation && own.elevation + Math.max(wall.height ?? 0, wall.heightAtEnd ?? 0) > level.elevation;
}

/**
 * How high the ceilings of the top level are (cm, absolute); below it a ceiling is flat at its level's height. Like
 * Sweet Home 3D: a room whose ceiling is not flat takes, at each of its points, the height of the wall corner
 * nearest to it, so its ceiling follows gables and sloping walls; a flat one lies as high as the highest wall.
 * `segments` are buildWalls()'s. Returns room → (x, y) → elevation, or null for the level's own height.
 */
export function topCeilings(home, segments) {
    const top = home.levels[home.levels.length - 1];
    const near = segments.filter(s => s.wall.level.viewable && wallAtLevel(s.wall, top));
    if (!near.length) return () => null;
    const heights = near.filter(s => s.wall.height !== undefined).flatMap(s => [s.h0, s.h1].map(h => s.wall.level.elevation + h));
    const highest = heights.length ? Math.max(...heights) : null;
    const points = near.flatMap(s => {
        const {A, B} = corners(s), e = s.wall.level.elevation;
        return [[B.start, s.h0], [B.end, s.h1], [A.end, s.h1], [A.start, s.h0]].map(([p, h]) => [p[0], p[1], e + h]);
    });
    const nearest = (x, y) => {
        let best = null, d2 = Infinity;
        for (const p of points) {
            const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
            if (d < d2 - 1e-6) [best, d2] = [p, d]; // corners that meet: the first wall's
        }
        return best[2];
    };
    return room => {
        if (room.level !== top) return null;
        if (!room.ceilingFlat) return nearest;
        return highest === null ? null : () => highest;
    };
}

/**
 * Triangles of a plan polygon whose points have heights [[x, y, z], …]. How to span a surface between points that
 * lie in no plane is open; of two ways across four of them this takes the higher one, so a ridge or a hip stays a
 * ridge and no ceiling sags across the room.
 */
function spanHeights(pts) {
    const idx = earcut(pts.flatMap(([x, y]) => [x, y]), [], 2);
    const tris = [];
    for (let i = 0; i < idx.length; i += 3) tris.push([idx[i], idx[i + 1], idx[i + 2]]);
    const turn = (a, b, c) => cross(sub(pts[b], pts[a]), sub(pts[c], pts[a]));
    for (let again = true, rounds = 0; again && rounds < 100; rounds++) {
        again = false;
        for (let i = 0; i < tris.length; i++) {
            for (let j = i + 1; j < tris.length; j++) {
                const shared = tris[i].filter(v => tris[j].includes(v));
                if (shared.length !== 2) continue;
                const [a, b] = shared;
                const c = tris[i].find(v => !shared.includes(v)), d = tris[j].find(v => !shared.includes(v));
                // the other diagonal c–d must cross a–b well inside
                const ta = turn(c, d, a), tb = turn(c, d, b);
                if (Math.abs(ta) < 1 || Math.abs(tb) < 1 || ta > 0 === tb > 0) continue;
                const t = ta / (ta - tb);
                const den = turn(a, b, c) - turn(a, b, d);
                const u = turn(a, b, c) / den;
                const ab = pts[a][2] + (pts[b][2] - pts[a][2]) * t, cd = pts[c][2] + (pts[d][2] - pts[c][2]) * u;
                if (cd <= ab + 0.01) continue;
                tris[i] = [c, d, a];
                tris[j] = [c, d, b];
                again = true;
            }
        }
    }
    return tris;
}

/** A ceiling between points of different heights, each triangle with its own normal, facing down. */
function addSlopedCeiling(mesh, pts) {
    for (const t of spanHeights(pts)) {
        const [a, b, c] = t.map(i => pts[i]);
        const u = b.map((v, k) => v - a[k]), v = c.map((w, k) => w - a[k]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const len = Math.hypot(...n) * (n[2] > 0 ? -1 : 1);
        if (Math.abs(len) < 1e-6) continue;
        mesh.addPolygon([a, b, c].map(p => toGl(...p)), [n[0] / len, n[2] / len, n[1] / len]);
    }
}

/** What a staircase cuts out of floors and ceilings, on the plan (cm): its cut-out, given in its own unit square. */
function stairRings(p) {
    const c = Math.cos(p.angle), s = Math.sin(p.angle);
    return cutOut(p.staircaseCutOutShape, 1 / Math.max(p.width, p.depth)).map(ring => ring.map(([u, v]) => {
        const x = ((p.modelMirrored ? 1 - u : u) - 0.5) * p.width, y = (v - 0.5) * p.depth;
        return [p.x + c * x - s * y, p.y + s * x + c * y];
    }));
}

/**
 * The stair wells: level → {floor, ceiling}, the shapes (lists of rings, cm) that staircases cut out of the rooms'
 * floors and ceilings there. A staircase, whatever level it is drawn on, opens a floor when it starts below the floor
 * and reaches the underside of its slab, and a ceiling when it starts below it and reaches it; the ceilings of the top
 * level stay whole.
 */
export function stairWells(home) {
    const stairs = home.implicitLevel ? [] : home.pieces
        .filter(p => p.staircaseCutOutShape && !/^false$/i.test(p.staircaseCutOutShape) && p.visible && p.level.visible && p.level.viewable)
        .filter(p => [p.x, p.y, p.width, p.depth, p.height].every(Number.isFinite))
        .map(p => ({rings: stairRings(p), from: p.level.elevation + p.elevation, to: p.level.elevation + p.elevation + p.height}));
    const top = home.levels[home.levels.length - 1];
    return new Map(home.levels.map(l => {
        const slab = l.elevation === home.levels[0].elevation ? 0 : l.floorThickness, ceiling = l.elevation + l.height;
        const cut = (at, reach) => stairs.filter(s => s.from < at && s.to >= reach - 0.001).map(s => s.rings);
        return [l, {floor: cut(l.elevation, l.elevation - slab), ceiling: l === top ? [] : cut(ceiling, ceiling)}];
    }));
}

/** A room's polygon without the shapes cut out of it: {parts, holes} as region() gives them; null when none meets it. */
function cutRoom(pts, shapes) {
    if (!shapes.length) return null;
    const holes = region([[pts], ...shapes], (room, ...cut) => room && cut.some(Boolean));
    return holes.length ? {parts: region([[pts], ...shapes], (room, ...cut) => room && !cut.some(Boolean)), holes} : null;
}

/**
 * Add a room's floor, slab edge and ceiling to the level's meshes. `ceilingAt` is what topCeilings() has for the
 * room, `wells` what stairWells() has for its level. Returns {ceilingHeight, holes}: the height of the ceiling's
 * highest point above the floor (cm; the level's height without a ceiling), and the rings cut out of the floor.
 */
export function addRoom(room, meshes, {ceilingAt = null, wells = {floor: [], ceiling: []}} = {}) {
    const lvl = room.level;
    const pts = room.points;
    if (pts.length < 3) return {ceilingHeight: lvl.height, holes: []};
    const floor = cutRoom(pts, wells.floor);
    if (room.floorVisible) {
        const z0 = lvl.elevation - lvl.floorThickness, z1 = lvl.elevation;
        const at = z => ([x, y]) => toGl(x, y, z);
        // the slab edge: visible when a storey is lifted away from the one below, and in a stair well
        const edge = (ring, ccw) => {
            for (let i = 0; i < ring.length; i++) {
                const a = ring[i], b = ring[(i + 1) % ring.length];
                const e = sub(b, a);
                const len = Math.hypot(...e);
                if (len < 0.01) continue;
                const nPlan = ccw ? [e[1] / len, -e[0] / len] : [-e[1] / len, e[0] / len];
                meshes.slabs.addQuad(at(z0)(a), at(z0)(b), at(z1)(b), at(z1)(a), unit(toGl(nPlan[0], nPlan[1], 0)));
            }
        };
        if (!floor) {
            meshes.floors.addPolygon(pts.map(at(z1)), [0, 1, 0]);
            edge(pts, polygonArea(pts) > 0);
        } else {
            for (const {outer, holes} of floor.parts) {
                meshes.floors.addPolygon(outer.map(at(z1)), [0, 1, 0], holes.map(h => h.map(at(z1))));
                for (const ring of [outer, ...holes]) edge(ring, true); // the floor lies on the left of each
            }
        }
    }
    const holes = floor ? floor.holes.map(h => h.outer) : [];
    if (!room.ceilingVisible) return {ceilingHeight: lvl.height, holes};
    const tops = pts.map(([x, y]) => (ceilingAt ? ceilingAt(x, y) : lvl.elevation + lvl.height));
    const flat = ring => ring.map(([x, y]) => toGl(x, y, tops[0]));
    const ceiling = cutRoom(pts, wells.ceiling);
    if (ceiling) for (const p of ceiling.parts) meshes.ceilings.addPolygon(flat(p.outer), [0, -1, 0], p.holes.map(flat));
    else if (tops.every(z => Math.abs(z - tops[0]) < 0.01)) meshes.ceilings.addPolygon(flat(pts), [0, -1, 0]);
    else addSlopedCeiling(meshes.ceilings, pts.map(([x, y], i) => [x, y, tops[i]]));
    return {ceilingHeight: Math.max(...tops) - lvl.elevation, holes};
}
