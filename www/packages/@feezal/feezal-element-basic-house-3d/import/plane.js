// Shapes in a plane: the SVG paths Sweet Home 3D describes cut-outs with, and cutting such shapes out of each other.
// Coordinates are centimetres where shapes are cut. A shape is a list of rings [[x, y], …]; a point is inside where
// an odd number of rings surround it.
import {pointInPolygon} from './geom.js';

const COMMAND = /([a-df-zA-DF-Z])([^a-df-zA-DF-Z]*)/g; // an "e" belongs to a number
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const PARAMS = {M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0};

/** The numbers of a command's text; the flags of an arc may stand without anything between ("a1 1 0 011 0"). */
function numbers(text, arc) {
    if (!arc) return (text.match(NUMBER) || []).map(Number);
    const out = [];
    let rest = text;
    while ((rest = rest.replace(/^[\s,]+/, ''))) {
        const flag = out.length % 7 === 3 || out.length % 7 === 4;
        const m = flag ? /^[01]/.exec(rest) : new RegExp(`^${NUMBER.source}`).exec(rest);
        if (!m) return [NaN];
        out.push(Number(m[0]));
        rest = rest.slice(m[0].length);
    }
    return out;
}

/** Points of an elliptical arc after its start (SVG 1.1, appendix F.6: from the end points to the centre). */
function arcPoints([x0, y0], [rx, ry, turn, large, sweep, x1, y1], tolerance) {
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    if (!rx || !ry || (x0 === x1 && y0 === y1)) return [[x1, y1]];
    const phi = (turn * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi);
    const dx = (x0 - x1) / 2, dy = (y0 - y1) / 2;
    const px = c * dx + s * dy, py = c * dy - s * dx;
    const grow = Math.sqrt(Math.max(1, (px / rx) ** 2 + (py / ry) ** 2)); // radii too small to reach
    rx *= grow;
    ry *= grow;
    const q = (rx * py) ** 2 + (ry * px) ** 2;
    const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - q) / q));
    const qx = (k * rx * py) / ry, qy = (-k * ry * px) / rx;
    const mx = c * qx - s * qy + (x0 + x1) / 2, my = s * qx + c * qy + (y0 + y1) / 2;
    const a0 = Math.atan2((py - qy) / ry, (px - qx) / rx);
    let span = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - a0;
    if (sweep && span < 0) span += 2 * Math.PI;
    if (!sweep && span > 0) span -= 2 * Math.PI;
    const step = 2 * Math.acos(Math.max(0, 1 - tolerance / Math.max(rx, ry)));
    const n = Math.min(64, Math.max(2, Math.ceil(Math.abs(span) / step)));
    const out = [];
    for (let i = 1; i < n; i++) {
        const a = a0 + (span * i) / n, ex = rx * Math.cos(a), ey = ry * Math.sin(a);
        out.push([mx + c * ex - s * ey, my + s * ex + c * ey]);
    }
    return [...out, [x1, y1]];
}

/** Points of a Bézier curve (3 or 4 control points) after its start. */
function bezierPoints(p, tolerance) {
    // how far the curve can bend away from its chord, from the second differences of its control points
    let bend = 0;
    for (let i = 0; i + 2 < p.length; i++) bend = Math.max(bend, Math.hypot(p[i][0] - 2 * p[i + 1][0] + p[i + 2][0], p[i][1] - 2 * p[i + 1][1] + p[i + 2][1]));
    const d = p.length - 1;
    const n = Math.min(64, Math.max(1, Math.ceil(Math.sqrt((d * (d - 1) * bend) / (8 * tolerance)))));
    const out = [];
    for (let i = 1; i <= n; i++) {
        let q = p;
        while (q.length > 1) q = q.slice(1).map((b, k) => q[k].map((v, j) => v + ((b[j] - v) * i) / n));
        out.push(q[0]);
    }
    return out;
}

/**
 * The rings of an SVG path (all of its commands; curves as lines no further than `tolerance` from them; an open
 * sub-path is closed), or null for a text that is no path.
 */
export function parsePath(text, tolerance = 0.005) {
    const rings = [];
    let ring = null, at = [0, 0], start = [0, 0], control = null, last = '';
    if (!/^\s*[mM]/.test(text) || /[^\s\d,.+\-a-zA-Z]/.test(text)) return null;
    for (const [, letter, args] of text.matchAll(COMMAND)) {
        let cmd = letter.toUpperCase();
        const relative = letter !== cmd, size = PARAMS[cmd];
        if (size === undefined) return null;
        const list = numbers(args, cmd === 'A');
        if (size ? !list.length || list.length % size || !list.every(Number.isFinite) : list.length) return null;
        if (cmd === 'Z') {
            at = start;
            ring = null;
        }
        for (let i = 0; i < list.length; i += size) {
            const v = list.slice(i, i + size);
            if (relative) {
                if (cmd === 'H') v[0] += at[0];
                else if (cmd === 'V') v[0] += at[1];
                else for (let k = cmd === 'A' ? 5 : 0; k < size; k++) v[k] += at[(cmd === 'A' ? k + 1 : k) % 2];
            }
            if (cmd === 'M') {
                at = start = v;
                ring = null;
                cmd = 'L'; // further pairs are lines
                last = 'M';
                continue;
            }
            if (!ring) rings.push((ring = [at]));
            const pairs = [];
            for (let k = 0; k + 1 < size && cmd !== 'A'; k += 2) pairs.push([v[k], v[k + 1]]);
            const mirrored = kinds => (kinds.includes(last) && control ? [2 * at[0] - control[0], 2 * at[1] - control[1]] : at);
            let points;
            if (cmd === 'H') points = [[v[0], at[1]]];
            else if (cmd === 'V') points = [[at[0], v[0]]];
            else if (cmd === 'A') points = arcPoints(at, v, tolerance);
            else if (cmd === 'L') points = pairs;
            else {
                if (cmd === 'S') pairs.unshift(mirrored('CS'));
                if (cmd === 'T') pairs.unshift(mirrored('QT'));
                points = bezierPoints([at, ...pairs], tolerance);
                control = pairs[pairs.length - 2];
            }
            ring.push(...points);
            at = points[points.length - 1];
            last = cmd;
        }
    }
    return rings.filter(r => r.length > 2);
}

/** The shape of a cut-out in Sweet Home 3D's unit square (y down); a text that is no path means the whole square. */
export const cutOut = (text, tolerance) => parsePath(text, tolerance) ?? [[[0, 0], [0, 1], [1, 1], [1, 0]]];

export const insideRings = (p, rings) => rings.reduce((odd, r) => odd !== pointInPolygon(p, r), false);

const TOUCH = 0.005; // points and edges nearer than this are one (cm)
const ASIDE = 0.02; // how far beside an edge its two sides are looked at

/**
 * The region of the plane where `test` holds, as polygons [{outer, holes}]. `shapes` are lists of rings and `test`
 * gets one boolean per shape: is the point inside it? Outer rings run with the region on their left (area > 0 in
 * polygonArea()), holes the other way round.
 *
 * Every edge is split where it meets another one; a piece belongs to the outline when the test differs between its
 * two sides. Made for a few hundred edges, not for maps.
 */
export function region(shapes, test) {
    const nodes = [];
    const node = (x, y) => {
        const i = nodes.findIndex(p => Math.abs(p[0] - x) < TOUCH && Math.abs(p[1] - y) < TOUCH);
        return i < 0 ? nodes.push([x, y]) - 1 : i;
    };
    const edges = [];
    for (const ring of shapes.flat()) {
        const ids = ring.map(([x, y]) => node(x, y));
        ids.forEach((a, i) => {
            const b = ids[(i + 1) % ids.length];
            if (a !== b) edges.push([a, b]);
        });
    }
    const n = edges.length;
    for (let i = 0; i < n; i++) {
        const [p, q] = edges[i].map(k => nodes[k]);
        for (let j = i + 1; j < n; j++) {
            const [r, s] = edges[j].map(k => nodes[k]);
            const den = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]);
            if (Math.abs(den) < 1e-9) continue;
            const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / den;
            const u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / den;
            if (t >= 0 && t <= 1 && u >= 0 && u <= 1) node(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t);
        }
    }
    const inside = (x, y) => test(...shapes.map(rings => insideRings([x, y], rings)));
    const seen = new Set();
    const from = new Map(); // node → the nodes its outline edges lead to
    for (const [a, b] of edges) {
        const [p, q] = [nodes[a], nodes[b]];
        const dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy;
        const on = [];
        nodes.forEach(([x, y], k) => {
            const t = ((x - p[0]) * dx + (y - p[1]) * dy) / l2;
            if (k !== a && k !== b && t > 0 && t < 1 && Math.hypot(p[0] + dx * t - x, p[1] + dy * t - y) < TOUCH) on.push([t, k]);
        });
        const chain = [a, ...on.sort((s, t) => s[0] - t[0]).map(o => o[1]), b];
        for (let i = 0; i + 1 < chain.length; i++) {
            const [c, d] = [chain[i], chain[i + 1]];
            const key = c < d ? `${c},${d}` : `${d},${c}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const ex = nodes[d][0] - nodes[c][0], ey = nodes[d][1] - nodes[c][1], l = Math.hypot(ex, ey) / ASIDE;
            const mx = (nodes[c][0] + nodes[d][0]) / 2, my = (nodes[c][1] + nodes[d][1]) / 2;
            const left = inside(mx - ey / l, my + ex / l), right = inside(mx + ey / l, my - ex / l);
            if (left === right) continue;
            const [s, e] = left ? [c, d] : [d, c];
            if (!from.has(s)) from.set(s, []);
            from.get(s).push(e);
        }
    }
    // follow the outline; where rings touch in a point, stay with the region on the left
    const rings = [];
    for (const [first, ends] of from) {
        while (ends.length) {
            const ring = [first];
            let prev = first, cur = ends.pop();
            while (cur !== first) {
                ring.push(cur);
                const next = from.get(cur);
                if (!next?.length) break; // cannot happen with clean input; the piece is left out
                const [x, y] = nodes[cur];
                const back = Math.atan2(nodes[prev][1] - y, nodes[prev][0] - x);
                const clockwise = k => (back - Math.atan2(nodes[k][1] - y, nodes[k][0] - x) + 4 * Math.PI) % (2 * Math.PI);
                next.sort((s, e) => clockwise(e) - clockwise(s));
                prev = cur;
                cur = next.pop();
            }
            if (cur === first && ring.length > 2) rings.push(ring.map(k => nodes[k]));
        }
    }
    const area = r => r.reduce((s, [x, y], i) => s + x * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * y, 0) / 2;
    const polygons = rings.filter(r => area(r) > 0.01).map(outer => ({outer, holes: []}));
    for (const hole of rings.filter(r => area(r) < -0.01)) {
        // a point of the region just beside the hole's first edge says whose hole it is
        const [p, q] = hole, l = Math.hypot(q[0] - p[0], q[1] - p[1]) / ASIDE;
        const beside = [(p[0] + q[0]) / 2 - (q[1] - p[1]) / l, (p[1] + q[1]) / 2 + (q[0] - p[0]) / l];
        const owners = polygons.filter(o => pointInPolygon(beside, o.outer)).sort((a, b) => area(a.outer) - area(b.outer));
        owners[0]?.holes.push(hole);
    }
    return polygons;
}
