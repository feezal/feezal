// Roofs in the 3D house, without three.js. Sweet Home 3D has no roofs of its own: a roof is a piece of furniture —
// a catalogue model of a sloped slab, placed, scaled and tilted by hand, usually one per slope. The view treats
// such pieces apart from the furniture (they must not cover the storey that is looked into), and closes the slit
// that is left at the ridge where two slopes drawn towards each other stop short of meeting.

// What a roof is called, in the languages of the furniture catalogues ("Rotes Schieferdach", "Roof", "Toiture en
// ardoise", "Tetto", "Tejado", "Telhado"); the catalogue id says it as well ("…#roof", "…-toitureardoiserouge").
const ROOF = /(^|[^a-z])roof|toit|dach|tetto|tejado|telhado/;
// … and what only sounds like one: things that belong to a roof or an attic and are no roof
const NOT_ROOF = /dach(fenster|boden|geschoss|luke|rinne|balken|stuhl|s\b)|roof ?(window|light|rack|top tent)|rooflight|sunroof|fen[eê]tre de toit|velux|skylight/;

/** Lower case, accents folded. */
const fold = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Is a piece of the house file a roof? New files say so (`roof`); for older ones the name and the catalogue id
 * decide. Only furniture can be a roof (a roof window is a window).
 */
export function isRoof(piece) {
    if (!piece) return false;
    if (typeof piece.roof === 'boolean') return piece.roof;
    if (piece.kind && piece.kind !== 'furniture' && piece.kind !== 'outdoor') return false;
    return roofName(piece.name) || roofName(piece.catalogId);
}

/**
 * Is a piece of a house from SourHouse3D a roof, or does it lie on one (solar panels) and goes with it? The file says what
 * a roof is, a name says nothing. `floor`: the storey's elevation; panels put up in the garden are no roof.
 */
export function partOfRoof(piece, floor = 0) {
    if (piece?.roof === true) return true;
    return piece?.onRoof === true || (piece?.catalogId === 'SourHouse3D#solar-panels' && (piece.position?.[1] ?? 0) > floor + 1.5);
}

/** Does a name (or a catalogue id) speak of a roof? */
export function roofName(name) {
    const n = fold(name);
    return !!n && ROOF.test(n) && !NOT_ROOF.test(n);
}

/**
 * The shape of a roof piece from its points ([x, y, z] in metres, y up): which way it slopes and where its edges
 * are. Returns {h: [x, z] the horizontal direction uphill, r: [x, z] the direction of its ridge, slope (rise per
 * metre run; 0 for a flat piece), lo / hi (the low and the high edge along h), r0 / r1 (its ends along r), y0 / y1
 * (bottom and top)}, or null without points. `angle` is the piece's turn in the plan (radians): its sides are
 * taken to lie along it.
 */
export function roofShape(points, angle = 0) {
    if (!points?.length) return null;
    const axes = [[Math.cos(angle), Math.sin(angle)], [-Math.sin(angle), Math.cos(angle)]];
    const n = points.length;
    let my = 0;
    const m = [0, 0];
    for (const [x, y, z] of points) {
        my += y / n;
        axes.forEach((a, k) => (m[k] += (x * a[0] + z * a[1]) / n));
    }
    // the slope along each axis: least squares of the height over the position
    const cov = [0, 0], vr = [0, 0];
    let y0 = Infinity, y1 = -Infinity;
    for (const [x, y, z] of points) {
        axes.forEach((a, k) => {
            const d = x * a[0] + z * a[1] - m[k];
            cov[k] += d * (y - my);
            vr[k] += d * d;
        });
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
    }
    const slopes = cov.map((c, k) => (vr[k] > 1e-9 ? c / vr[k] : 0));
    const k = Math.abs(slopes[0]) > Math.abs(slopes[1]) ? 0 : 1;
    const sign = slopes[k] < 0 ? -1 : 1;
    const h = axes[k].map(v => v * sign), r = axes[1 - k];
    let lo = Infinity, hi = -Infinity, r0 = Infinity, r1 = -Infinity;
    for (const [x, , z] of points) {
        const a = x * h[0] + z * h[1], b = x * r[0] + z * r[1];
        if (a < lo) lo = a;
        if (a > hi) hi = a;
        if (b < r0) r0 = b;
        if (b > r1) r1 = b;
    }
    return {h, r, slope: Math.abs(slopes[k]), lo, hi, r0, r1, y0, y1};
}

/** The widest slit at a ridge that is closed (m), and the share of the shorter slope's run it may be. */
export const RIDGE = Object.freeze({min: 0.02, max: 1, share: 0.4, floor: 0.2, level: 0.15, flat: 0.15});

/**
 * The ridges left open: pairs of roof slopes that rise towards each other, end at the same height and stop short
 * of meeting — the slit two mirrored roof pieces leave when they were not pushed together in the plan. A slit is
 * closed only when it is narrow against the slopes (RIDGE: at most 40 % of the shorter run, and 1 m; 20 cm always),
 * the slopes face each other along at least half of the shorter one, and they are about equally steep. Roofs that
 * meet or overlap, flat roofs, slopes side by side and slopes at different heights are left alone.
 *
 * @param {object[]} shapes  roofShape results (each may carry more, such as an id; it is passed through as a / b)
 * @returns {object[]} [{a, b, gap, from, to, y, rise, at, h, r}]: the slit lies between `at` and `at + gap`
 *     along h (a's uphill direction), from `from` to `to` along r, its edges at height y; the ridge that closes
 *     it stands `rise` above them.
 */
export function findRidges(shapes) {
    const found = [];
    for (let i = 0; i < shapes.length; i++) {
        for (let j = i + 1; j < shapes.length; j++) {
            const a = shapes[i], b = shapes[j];
            if (!a || !b || a.slope < RIDGE.flat || b.slope < RIDGE.flat) continue;
            // uphill towards each other
            if (a.h[0] * b.h[0] + a.h[1] * b.h[1] > -0.985) continue;
            if (Math.abs(a.y1 - b.y1) > RIDGE.level) continue;
            if (Math.abs(a.slope - b.slope) > 0.3 * Math.max(a.slope, b.slope)) continue;
            const gap = -b.hi - a.hi; // b's high edge, measured along a's uphill direction
            const limit = Math.min(RIDGE.max, Math.max(RIDGE.floor, RIDGE.share * Math.min(a.hi - a.lo, b.hi - b.lo)));
            if (!(gap > RIDGE.min && gap <= limit)) continue;
            // b's ends along a's ridge direction
            const same = a.r[0] * b.r[0] + a.r[1] * b.r[1] > 0;
            const [b0, b1] = same ? [b.r0, b.r1] : [-b.r1, -b.r0];
            const from = Math.max(a.r0, b0), to = Math.min(a.r1, b1);
            if (to - from < 0.5 * Math.min(a.r1 - a.r0, b1 - b0)) continue;
            found.push({a, b, gap, from, to, y: Math.min(a.y1, b.y1), rise: (gap / 2) * Math.min((a.slope + b.slope) / 2, 2), at: a.hi, h: a.h, r: a.r});
        }
    }
    // a slope has one ridge: the narrowest slit first
    found.sort((x, y) => x.gap - y.gap);
    const used = new Set();
    return found.filter(f => {
        if (used.has(f.a) || used.has(f.b)) return false;
        used.add(f.a);
        used.add(f.b);
        return true;
    });
}

/**
 * The piece of roof that closes a ridge: the two slopes carried on until they meet, and the two gable ends.
 * Returns {position: number[], normal: number[]} — triangles, three vertices each, facing outwards. `lap`: how far
 * (m) the cap reaches over each slope's edge.
 */
export function ridgeCap(ridge, {lap = 0.08} = {}) {
    const {h, r, at, gap, from, to, rise} = ridge;
    const y = ridge.y;
    const p = (along, across, up) => [h[0] * along + r[0] * across, y + up, h[1] * along + r[1] * across];
    const mid = at + gap / 2;
    // the cap laps over the slopes' edges a little, further down the same slope: no hairline is left between them
    const drop = -(lap * rise) / (gap / 2);
    const a0 = p(at - lap, from, drop), a1 = p(at - lap, to, drop), b0 = p(at + gap + lap, from, drop), b1 = p(at + gap + lap, to, drop);
    const t0 = p(mid, from, rise), t1 = p(mid, to, rise);
    const position = [], normal = [];
    const tri = (u, v, w) => {
        const e1 = [v[0] - u[0], v[1] - u[1], v[2] - u[2]], e2 = [w[0] - u[0], w[1] - u[1], w[2] - u[2]];
        let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const len = Math.hypot(...n) || 1;
        n = n.map(c => c / len);
        // outwards: upwards for the slopes; for the gable ends away from the middle of the ridge
        const c = [(u[0] + v[0] + w[0]) / 3, 0, (u[2] + v[2] + w[2]) / 3];
        const centre = p(mid, (from + to) / 2, 0);
        const out = Math.abs(n[1]) > 1e-6 ? n[1] > 0 : n[0] * (c[0] - centre[0]) + n[2] * (c[2] - centre[2]) > 0;
        const list = out ? [u, v, w] : [u, w, v];
        if (!out) n = n.map(c2 => -c2);
        for (const q of list) {
            position.push(...q);
            normal.push(...n);
        }
    };
    tri(a0, a1, t1);
    tri(a0, t1, t0);
    tri(b0, t0, t1);
    tri(b0, t1, b1);
    tri(a0, t0, b0);
    tri(a1, b1, t1);
    return {position, normal};
}
