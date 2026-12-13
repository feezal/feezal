// Walls, floors, ceilings and slab edges built from the plan in Home.xml — our own construction from the
// data: each wall is a prism along its axis; its two sides are mitred against the walls it is joined to
// (wallAtStart / wallAtEnd); doors and windows standing in it cut rectangular openings; floors and ceilings
// are the room polygons, triangulated.
import {MeshBuf, toGl, polygonArea} from './geom.js';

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

/** Openings in a segment from the doors and windows of its level: [{u0, u1, z0, z1}] in cm along the axis. */
function openingsFor(s, doors, baseZ) {
    const {L, d, n} = frame(s);
    const out = [];
    for (const dw of doors) {
        if (dw.level !== s.wall.level) continue;
        const dir = [Math.cos(dw.angle), Math.sin(dw.angle)];
        if (Math.abs(cross(d, dir)) > Math.sin((15 * Math.PI) / 180)) continue; // not parallel to this wall
        const rel = sub([dw.x, dw.y], s.S);
        const u = dot(rel, d);
        if (Math.abs(dot(rel, n)) > s.t / 2 + dw.depth / 2 + 1) continue;
        const u0 = u - dw.width / 2, u1 = u + dw.width / 2;
        if (u1 <= 0 || u0 >= L) continue;
        const z0 = dw.level.elevation + dw.elevation;
        out.push({u0, u1, z0: Math.max(z0, baseZ), z1: z0 + dw.height, shaped: !!dw.cutOutShape && dw.cutOutShape !== 'M0,0 v1 h1 v-1 z'});
    }
    return out;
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

/** Build all walls. Returns {byLevel: Map<level, MeshBuf>, wallIds: Map<level, id[]>, cuts}. */
export function buildWalls(home, problems) {
    const segs = segmentWalls(home.walls, problems);
    const doors = home.pieces.filter(p => p.tag === 'doorOrWindow' && p.visible && Number.isFinite(p.width));
    const lowest = home.levels[0];
    const byLevel = new Map();
    const wallIds = new Map();
    let cuts = 0, shapedCuts = 0;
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
        shapedCuts += ops.filter(o => o.shaped).length;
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
                const holes = ops.filter(o => o.u0 <= mid && o.u1 >= mid).map(o => [o.z0, o.z1]);
                const topMid = Math.max(topAt(ua), topAt(ub));
                for (const [za, zb] of subtract(baseZ, topMid, holes)) {
                    const zbA = zb >= topMid - 0.01 ? topAt(ua) : zb;
                    const zbB = zb >= topMid - 0.01 ? topAt(ub) : zb;
                    mesh.addQuad(P(ua, side.off, za), P(ub, side.off, za), P(ub, side.off, zbB), P(ua, side.off, zbA), nrm);
                }
            }
        }
        // the reveals of the openings: jambs, lintel, sill
        for (const o of ops) {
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
    if (shapedCuts) problems.add(`${shapedCuts} doors or windows with a non-rectangular shape are cut out as rectangles.`);
    return {byLevel, wallIds: new Map([...wallIds].map(([k, v]) => [k, [...v]])), cuts};
}

/** Add a room's floor, slab edge and ceiling to the level's meshes. */
export function addRoom(room, meshes) {
    const lvl = room.level;
    const pts = room.points;
    if (pts.length < 3) return;
    if (room.floorVisible) {
        meshes.floors.addPolygon(pts.map(([x, y]) => toGl(x, y, lvl.elevation)), [0, 1, 0]);
        // the slab edge: visible when a storey is lifted away from the one below
        const ccw = polygonArea(pts) > 0;
        const z0 = lvl.elevation - lvl.floorThickness, z1 = lvl.elevation;
        for (let i = 0; i < pts.length; i++) {
            const a = pts[i], b = pts[(i + 1) % pts.length];
            const e = sub(b, a);
            const len = Math.hypot(...e);
            if (len < 0.01) continue;
            const nPlan = ccw ? [e[1] / len, -e[0] / len] : [-e[1] / len, e[0] / len];
            meshes.slabs.addQuad(toGl(a[0], a[1], z0), toGl(b[0], b[1], z0), toGl(b[0], b[1], z1), toGl(a[0], a[1], z1), unit(toGl(nPlan[0], nPlan[1], 0)));
        }
    }
    if (room.ceilingVisible) {
        meshes.ceilings.addPolygon(pts.map(([x, y]) => toGl(x, y, lvl.elevation + lvl.height)), [0, -1, 0]);
    }
}
