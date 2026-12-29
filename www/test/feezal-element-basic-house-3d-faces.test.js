/**
 * feezal-element-basic-house-3d — faces with notches and holes in a model: triangles where the face is, none across
 * its gaps, and gaps that stay open when the model is simplified.
 */
import {describe, it, expect, beforeAll} from 'vitest';
import {strToU8} from 'fflate';
import {MeshoptSimplifier} from 'meshoptimizer';
import {parseObj} from '../packages/@feezal/feezal-element-basic-house-3d/import/obj.js';
import {ModelLibrary} from '../packages/@feezal/feezal-element-basic-house-3d/import/models.js';
import {railingObj, railingWidth, RAILING} from './fixtures/house-3d/railing.js';

/** One face through these points ([x, y] in the plane z = 0, or [x, y, z]), read as OBJ. */
function face(points, order = points.map((_, i) => i + 1)) {
    const {parts} = parseObj([...points.map(p => `v ${[...p, 0].slice(0, 3).join(' ')}`), `f ${order.join(' ')}`].join('\n'));
    const {positions: p, indices} = parts[0];
    const triangles = [];
    for (let i = 0; i < indices.length; i += 3) triangles.push([0, 1, 2].map(k => [...p.slice(indices[i + k] * 3, indices[i + k] * 3 + 3)]));
    return {triangles, indices: [...indices], gaps: parts[0].gaps};
}
const normal = ([a, b, c]) => {
    const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
    return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
};
const covered = triangles => triangles.reduce((s, t) => s + Math.hypot(...normal(t)) / 2, 0);
/** How many triangles lie over a point of the plan (x, y). */
const over = (triangles, x, y) => triangles.filter(([a, b, c]) => {
    const side = (p, q) => Math.sign((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]));
    const s = side(a, b);
    return s && s === side(b, c) && s === side(c, a);
}).length;

// a frame of 10 × 8 with a hole of 6 × 4, reached by an edge from corner 1 to corner 5 and back
const FRAME = [[0, 0], [10, 0], [10, 8], [0, 8], [2, 2], [2, 6], [8, 6], [8, 2]];
const FRAME_FACE = [1, 5, 6, 7, 8, 5, 1, 2, 3, 4];

describe('faces of a model', () => {
    it('keep a hole that is reached by an edge there and back', () => {
        const {triangles, gaps} = face(FRAME, FRAME_FACE);
        expect(covered(triangles)).toBeCloseTo(80 - 24, 5);
        expect(over(triangles, 5.1, 4.2)).toBe(0);
        for (const [x, y] of [[1, 4.1], [9, 4.1], [5.1, 1], [5.1, 7]]) expect(over(triangles, x, y)).toBe(1);
        expect(gaps).toEqual([2]);
    });

    it('keep their front: the triangles are turned as the face is, whichever way that is', () => {
        for (const n of face(FRAME, FRAME_FACE).triangles.map(normal)) expect(n[2]).toBeGreaterThan(0);
        for (const n of face(FRAME, [...FRAME_FACE].reverse()).triangles.map(normal)) expect(n[2]).toBeLessThan(0);
    });

    it('keep the notches of a comb', () => {
        // a bar of 21 × 1 with ten teeth of 1 × 5, 1 apart
        const comb = [[0, 0], [21, 0]];
        for (let x = 20; x >= 0; x -= 2) comb.push([x + 1, 6], [x, 6], ...(x ? [[x, 1], [x - 1, 1]] : []));
        const {triangles} = face(comb);
        expect(covered(triangles)).toBeCloseTo(21 + 11 * 5, 5);
        for (let x = 0; x < 21; x++) expect(over(triangles, x + 0.45, 3.3), `x ${x}`).toBe(x % 2 ? 0 : 1);
    });

    it('lie in any plane, with the numbers rounded as in a file', () => {
        const [c, s] = [Math.cos(0.7), Math.sin(0.7)];
        const tilted = FRAME.map(([x, y]) => [x * c - y * s * 0.6, y * 0.8, x * s + y * c * 0.6].map(v => +(v + 300).toFixed(3)));
        const {triangles} = face(tilted, FRAME_FACE);
        expect(covered(triangles)).toBeCloseTo(80 - 24, 1);
    });

    it('may have double corners and points on a straight line', () => {
        const points = [[0, 0], [5, 0], [5, 0], [10, 0.0000004], [10, 8], [6, 8], [6, 3], [6, 3], [4, 3], [4, 8], [0, 8], [0, 4]];
        const {triangles} = face(points);
        expect(covered(triangles)).toBeCloseTo(80 - 10, 4);
        expect(over(triangles, 5.1, 6.2)).toBe(0);
    });

    it('without an area do no harm', () => {
        for (const points of [[[0, 0], [1, 0], [2, 0], [3, 0]], [[1, 1], [1, 1], [1, 1], [1, 1]], [[0, 0], [1, 0]]]) {
            const {parts} = parseObj([...points.map(p => `v ${p.join(' ')} 0`), 'v 0 0 0', 'v 1 0 0', 'v 0 1 0', `f ${points.map((_, i) => i + 1).join(' ')}`, `f ${[1, 2, 3].map(i => i + points.length).join(' ')}`].join('\n'));
            expect(parts[0].positions.every(Number.isFinite)).toBe(true);
            expect(parts[0].gaps).toEqual([]);
        }
    });

    it('that are convex are the fan from their first corner, as ever', () => {
        const hexagon = Array.from({length: 6}, (_, i) => [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)]);
        expect(face(hexagon)).toMatchObject({indices: [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5], gaps: []});
        // also with a point in the middle of an edge, and a quad bent a little out of its plane
        expect(face([[0, 0], [1, 0], [2, 0], [2, 2], [0, 2]]).indices).toEqual([0, 1, 2, 0, 2, 3, 0, 3, 4]);
        expect(face([[0, 0, 0], [1, 0, 0.1], [1, 1, 0], [0, 1, 0.1]]).indices).toEqual([0, 1, 2, 0, 2, 3]);
    });
});

describe('a railing', () => {
    beforeAll(() => MeshoptSimplifier.ready);
    /** The share of the points in its gaps (three in each) that a triangle covers, and of those on its bars. */
    const probe = (mesh, gaps) => {
        const triangles = [];
        for (let i = 0; i < mesh.idx.length; i += 3) triangles.push([0, 1, 2].map(k => [...mesh.pos.slice(mesh.idx[i + k] * 3, mesh.idx[i + k] * 3 + 3)]));
        const share = x0 => {
            let hit = 0;
            for (let g = 0; g < gaps; g++) for (const y of [21, 52, 83]) hit += over(triangles, x0 + g * RAILING.pitch, y) > 0;
            return hit / gaps / 3;
        };
        return {gaps: share(RAILING.first + RAILING.gap / 2 + 0.1), bars: share(RAILING.first / 2 + 0.1)};
    };

    it.each([[40, 1e6], [40, 1500], [40, 100], [80, 1500], [80, 300]])('of %i gaps shows its bars and what is behind them with a budget of %i', (gaps, budget) => {
        const obj = strToU8(railingObj(gaps));
        const lib = new ModelLibrary({read: n => (n === 'railing.obj' ? obj : null), release() {}});
        const model = lib.get('railing.obj');
        const {groups, triangles} = lib.variant(model, {split: false, budget});
        expect(probe(groups[0].opaque, gaps)).toEqual({gaps: 0, bars: 1});
        // it may go over its budget for that, not without limit
        expect(triangles).toBeLessThanOrEqual(Math.min(model.triangles, Math.max(budget * 1.2, 4000)));
        if (budget > model.triangles) {
            const {idx, pos} = groups[0].opaque;
            let front = 0;
            for (let i = 0; i < idx.length; i += 3) {
                const t = [0, 1, 2].map(k => [...pos.slice(idx[i + k] * 3, idx[i + k] * 3 + 3)]);
                if (t.every(p => p[2] === 2)) front += Math.hypot(...normal(t)) / 2;
            }
            // a round corner is a quarter of a twelve-sided polygon
            const hole = RAILING.gap * (RAILING.to - RAILING.from) - RAILING.radius ** 2 * (4 - 3);
            expect(front).toBeCloseTo(railingWidth(gaps) * RAILING.height - gaps * hole, 0);
        }
    });
});
