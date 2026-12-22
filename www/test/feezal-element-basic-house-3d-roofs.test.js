/**
 * feezal-element-basic-house-3d: roofs — which pieces of furniture are roofs, the shape of a slope read from its
 * points, the slit left open at a ridge and the piece of roof that closes it. Synthetic slopes only.
 */
import {describe, it, expect} from 'vitest';
import {isRoof, roofName, roofShape, findRidges, ridgeCap, RIDGE} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/roofs.js';
import {importSh3d} from '../packages/@feezal/feezal-element-basic-house-3d/import/import.js';
import {readPlan} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/plan.js';
import {roofHome} from './fixtures/house-3d/homes.js';

describe('what a roof is', () => {
    it.each(['Roof', 'Red tiled roof', 'Slate roof 30°', 'Rotes Schieferdach', 'Satteldach', 'Flachdach', 'Vordach', 'Toit', 'Toiture en ardoise',
        'Tetto', 'Tejado', 'Telhado', 'eTeks#roof', 'puybaret-toitureardoiserouge'])('%s is one', name => {
        expect(roofName(name)).toBe(true);
    });

    it.each(['Chair', 'Proof table', 'Waterproof box', 'Dachfenster', 'Dachboden-Regal', 'Dachrinne', 'Roof window', 'Velux', 'Skylight', 'Sunroof',
        'Fenêtre de toit', '', null, undefined])('%s is none', name => {
        expect(roofName(name)).toBe(false);
    });

    it('goes by the name or the catalogue id of a piece of furniture, and by the file where it says', () => {
        expect(isRoof({kind: 'furniture', name: 'Rotes Schieferdach'})).toBe(true);
        expect(isRoof({kind: 'furniture', name: 'Piece 12', catalogId: 'someone-toitureardoiserouge'})).toBe(true);
        expect(isRoof({kind: 'furniture', name: 'Sofa'})).toBe(false);
        expect(isRoof({kind: 'window', name: 'Roof'})).toBe(false);
        expect(isRoof({kind: 'light', name: 'Dachlampe'})).toBe(false);
        expect(isRoof({kind: 'furniture', name: 'Sofa', roof: true})).toBe(true);
        expect(isRoof({kind: 'furniture', name: 'Roof', roof: false})).toBe(false);
        expect(isRoof(null)).toBe(false);
    });

    it('is marked by the importer', async () => {
        const {glb} = await importSh3d(roofHome(), {sourceName: 'roof.sh3d'});
        const index = readPlan(glb).index;
        expect(index.piece('roof-a').roof).toBe(true);
        expect(index.piece('roof-b').roof).toBe(true);
        expect(index.piece('chair-attic').roof).toBeUndefined();
    });
});

/**
 * The points of a slope: a slab `width` long (along `ridge`, an angle in the plan) that rises by `slope` per metre
 * over `run` metres from its low edge at `low` ([x, z]) towards `uphill` (an angle in the plan), 0.1 m thick.
 */
function slopePoints({low = [0, 0], uphill = Math.PI / 2, run = 2, width = 6, slope = 1, y = 3} = {}) {
    const h = [Math.cos(uphill), Math.sin(uphill)], r = [-h[1], h[0]];
    const out = [];
    for (let i = 0; i <= 10; i++) {
        for (let j = 0; j <= 10; j++) {
            const a = (run * i) / 10, b = (width * j) / 10 - width / 2;
            for (const t of [0, 0.1]) out.push([low[0] + h[0] * a + r[0] * b, y + a * slope + t, low[1] + h[1] * a + r[1] * b]);
        }
    }
    return out;
}
/** Two slopes rising towards each other along z, their high edges `gap` apart. */
const pair = (gap, a = {}, b = {}) => [
    roofShape(slopePoints({low: [0, 0], uphill: Math.PI / 2, ...a})),
    roofShape(slopePoints({low: [0, 4 + gap], uphill: -Math.PI / 2, ...b})),
];

describe('the shape of a slope', () => {
    it('reads the uphill direction, the edges and the steepness from the points', () => {
        const s = roofShape(slopePoints({low: [1, 2], run: 2, width: 6, slope: 1.2, y: 3}));
        expect(s.h[0]).toBeCloseTo(0, 6);
        expect(s.h[1]).toBeCloseTo(1, 6);
        expect(s.slope).toBeCloseTo(1.2, 3);
        expect(s.lo).toBeCloseTo(2, 9);
        expect(s.hi).toBeCloseTo(4, 9);
        expect(s.r1 - s.r0).toBeCloseTo(6, 6);
        expect(s.y0).toBe(3);
        expect(s.y1).toBeCloseTo(3 + 2.4 + 0.1, 6);
    });

    it('follows a piece turned in the plan, whichever of its sides rises', () => {
        const a = Math.PI / 6;
        const s = roofShape(slopePoints({uphill: a + Math.PI / 2}), a);
        expect(s.h[0]).toBeCloseTo(Math.cos(a + Math.PI / 2), 6);
        expect(s.h[1]).toBeCloseTo(Math.sin(a + Math.PI / 2), 6);
        expect(s.hi - s.lo).toBeCloseTo(2, 6);
        const t = roofShape(slopePoints({uphill: a + Math.PI}), a);
        expect(t.h[0]).toBeCloseTo(Math.cos(a + Math.PI), 6);
        expect(t.slope).toBeCloseTo(1, 3);
    });

    it('finds no slope in a flat piece, and nothing without points', () => {
        expect(roofShape(slopePoints({slope: 0})).slope).toBeCloseTo(0, 6);
        expect(roofShape([])).toBeNull();
        expect(roofShape(null)).toBeNull();
    });
});

describe('ridges left open', () => {
    it('finds the slit between two slopes that stop short of meeting', () => {
        const [a, b] = pair(0.3);
        const ridges = findRidges([a, b]);
        expect(ridges).toHaveLength(1);
        const r = ridges[0];
        expect(r.a).toBe(a);
        expect(r.b).toBe(b);
        expect(r.gap).toBeCloseTo(0.3, 6);
        expect(r.at).toBeCloseTo(2, 6);
        expect([r.from, r.to]).toEqual([-3, 3]);
        expect(r.y).toBeCloseTo(5.1, 6);
        expect(r.rise).toBeCloseTo(0.15, 3); // the slopes (1 in 1) carried on to the middle of the slit
    });

    it('closes a slit up to 40 % of the run, and no wider', () => {
        expect(findRidges(pair(0.02))).toHaveLength(0); // they meet
        expect(findRidges(pair(0.05))).toHaveLength(1);
        expect(findRidges(pair(0.55))).toHaveLength(1);
        expect(findRidges(pair(0.8))).toHaveLength(1); // run 2 m: up to 0.8 m
        expect(findRidges(pair(0.81))).toHaveLength(0);
        expect(findRidges(pair(1.5))).toHaveLength(0);
    });

    it('never closes more than a metre, and always up to 20 cm', () => {
        expect(RIDGE).toMatchObject({max: 1, floor: 0.2});
        const long = {run: 4};
        expect(findRidges(pair(1, long, {...long, low: [0, 9]}))).toHaveLength(1);
        expect(findRidges(pair(1.05, long, {...long, low: [0, 9.05]}))).toHaveLength(0);
        const short = {run: 0.3};
        expect(findRidges(pair(0.2, short, {...short, low: [0, 0.8]}))).toHaveLength(1);
        expect(findRidges(pair(0.25, short, {...short, low: [0, 0.85]}))).toHaveLength(0);
    });

    it('leaves roofs alone that meet or overlap', () => {
        expect(findRidges(pair(0))).toHaveLength(0);
        expect(findRidges(pair(-0.2))).toHaveLength(0);
    });

    it('leaves alone what is no ridge: slopes side by side, at different heights, one behind the other, flat roofs', () => {
        // the same way up, one above the other (two tiers of one slope)
        const tiers = [roofShape(slopePoints({low: [0, 0]})), roofShape(slopePoints({low: [0, 2.1], y: 5}))];
        expect(findRidges(tiers)).toHaveLength(0);
        // towards each other, but one much lower
        expect(findRidges(pair(0.3, {}, {y: 2}))).toHaveLength(0);
        // towards each other, but past each other along the ridge
        expect(findRidges(pair(0.3, {}, {low: [5, 4.3]}))).toHaveLength(0);
        // at a right angle (a dormer against the main roof)
        expect(findRidges([roofShape(slopePoints({})), roofShape(slopePoints({uphill: 0, low: [-1, 2.3]}))])).toHaveLength(0);
        // flat
        expect(findRidges(pair(0.3, {slope: 0}, {slope: 0}))).toHaveLength(0);
        // one much steeper than the other
        expect(findRidges(pair(0.3, {slope: 1}, {slope: 0.4, y: 4.2}))).toHaveLength(0);
        expect(findRidges([])).toEqual([]);
    });

    it('closes a ridge of slopes that face each other for half the shorter one', () => {
        expect(findRidges(pair(0.3, {}, {low: [2, 4.3], width: 2}))).toHaveLength(1); // the short one lies within
        expect(findRidges(pair(0.3, {}, {low: [2.9, 4.3], width: 2}))).toHaveLength(1); // a little more than half of it
        expect(findRidges(pair(0.3, {}, {low: [3.7, 4.3], width: 2}))).toHaveLength(0);
    });

    it('gives a slope one ridge: the narrowest slit', () => {
        const a = roofShape(slopePoints({low: [0, 0]}));
        const b = roofShape(slopePoints({low: [0, 4.3], uphill: -Math.PI / 2}));
        const c = roofShape(slopePoints({low: [0, 4.6], uphill: -Math.PI / 2}));
        const ridges = findRidges([a, c, b]);
        expect(ridges).toHaveLength(1);
        expect(ridges[0].b).toBe(b);
    });
});

describe('the piece that closes a ridge', () => {
    const [a, b] = pair(0.4);
    const ridge = findRidges([a, b])[0];
    const cap = ridgeCap(ridge, {lap: 0.1});
    const points = [];
    for (let i = 0; i < cap.position.length; i += 3) points.push(cap.position.slice(i, i + 3));

    it('carries both slopes on to a ridge in the middle of the slit', () => {
        expect(cap.position).toHaveLength(6 * 9);
        const top = Math.max(...points.map(p => p[1]));
        expect(top).toBeCloseTo(ridge.y + 0.2, 6);
        for (const p of points.filter(q => Math.abs(q[1] - top) < 1e-9)) expect(p[2]).toBeCloseTo(2.2, 6);
        // it laps over both edges, further down the slope
        expect(Math.min(...points.map(p => p[2]))).toBeCloseTo(1.9, 6);
        expect(Math.max(...points.map(p => p[2]))).toBeCloseTo(2.5, 6);
        expect(Math.min(...points.map(p => p[1]))).toBeCloseTo(ridge.y - 0.1, 6);
        // as long as the slopes face each other
        expect(Math.min(...points.map(p => p[0]))).toBeCloseTo(-3, 6);
        expect(Math.max(...points.map(p => p[0]))).toBeCloseTo(3, 6);
    });

    it('faces outwards: the slopes up, the gable ends away from the house', () => {
        for (let i = 0; i < cap.position.length; i += 9) {
            const [u, v, w] = [0, 3, 6].map(k => cap.position.slice(i + k, i + k + 3));
            const e1 = v.map((c, k) => c - u[k]), e2 = w.map((c, k) => c - u[k]);
            const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
            const len = Math.hypot(...n);
            const stored = cap.normal.slice(i, i + 3);
            n.forEach((c, k) => expect(c / len).toBeCloseTo(stored[k], 6)); // the winding agrees with the normal
            if (Math.abs(stored[1]) > 1e-6) expect(stored[1]).toBeGreaterThan(0);
            else expect(Math.sign(stored[0])).toBe(Math.sign((u[0] + v[0] + w[0]) / 3));
        }
    });
});
