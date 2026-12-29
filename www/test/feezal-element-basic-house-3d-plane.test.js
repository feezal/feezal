/**
 * feezal-element-basic-house-3d — the cut-outs of the Sweet Home 3D import: reading SVG paths and cutting shapes out
 * of each other in a plane (import/plane.js).
 */
import {describe, it, expect} from 'vitest';
import {parsePath, cutOut, region} from '../packages/@feezal/feezal-element-basic-house-3d/import/plane.js';
import {polygonArea} from '../packages/@feezal/feezal-element-basic-house-3d/import/geom.js';

const area = rings => rings.reduce((s, r) => s + Math.abs(polygonArea(r)), 0);
const regionArea = polygons => polygons.reduce((s, p) => s + polygonArea(p.outer) + p.holes.reduce((t, h) => t + polygonArea(h), 0), 0);
const rect = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
const minus = (a, ...b) => region([a, ...b], (inA, ...inB) => inA && !inB.some(Boolean));

describe('SVG paths', () => {
    it('reads lines, absolute and relative, with and without separators', () => {
        expect(parsePath('M0,0 v1 h1 v-1 z')).toEqual([[[0, 0], [0, 1], [1, 1], [1, 0]]]);
        expect(parsePath('M0 0L0 1 1 1V0Z')).toEqual([[[0, 0], [0, 1], [1, 1], [1, 0]]]);
        expect(parsePath('m.5.5l.5-.5-1e-1.2z')).toEqual([[[0.5, 0.5], [1, 0], [0.9, 0.2]]]);
        expect(parsePath('M0,0 h1 v1 z m2,0 h1 v1 z')).toEqual([[[0, 0], [1, 0], [1, 1]], [[2, 0], [3, 0], [3, 1]]]);
    });

    it('follows arcs and curves', () => {
        // a circle of two half arcs, once with flags run together
        for (const d of ['M0,0.5 a0.5,0.5 0 0,1 1,0 a0.5,0.5 0 0,1 -1,0 z', 'M0 .5a.5.5 0 011 0A.5.5 0 010 .5z']) {
            const [ring] = parsePath(d, 0.001);
            for (const [x, y] of ring) expect(Math.hypot(x - 0.5, y - 0.5)).toBeCloseTo(0.5, 6);
            expect(area([ring])).toBeCloseTo(Math.PI / 4, 2);
        }
        // the window with an arched head of Sweet Home 3D's catalogue
        const arch = parsePath('M0,1 v-0.8 a0.5,0.2 0 1,1 1,0 v0.8 z', 0.001);
        expect(area(arch)).toBeCloseTo(0.8 + (Math.PI * 0.5 * 0.2) / 2, 2);
        expect(Math.min(...arch[0].map(p => p[1]))).toBeCloseTo(0, 2);
        // a parabola and its smooth continuation; a cubic one of the same shape
        expect(area(parsePath('M0,0 q0.5,1 1,0 z', 0.0005))).toBeCloseTo(1 / 3, 2);
        expect(area(parsePath('M0,0 q0.25,0.5 0.5,0 t0.5,0 v-1 h-1 z', 0.0005))).toBeCloseTo(1, 2);
        expect(area(parsePath('M0,0 c0.333333,0.666667 0.666667,0.666667 1,0 z', 0.0005))).toBeCloseTo(1 / 3, 2);
    });

    it('takes a text that is no path for the whole square', () => {
        for (const bad of ['', 'false', 'M0', 'M0,0 L1', 'M0,0 x1', 'L1,1', 'M0,0 #']) {
            expect(parsePath(bad), bad).toBeNull();
            expect(area(cutOut(bad))).toBe(1);
        }
    });
});

describe('cutting shapes', () => {
    it('leaves a hole inside, a notch at the edge, and two parts when cut through', () => {
        const hole = minus(rect(0, 0, 100, 100), rect(20, 20, 40, 40));
        expect(hole).toHaveLength(1);
        expect(hole[0].holes).toHaveLength(1);
        expect(regionArea(hole)).toBeCloseTo(9600, 3);
        const notch = minus(rect(0, 0, 100, 100), rect(80, 20, 130, 40));
        expect([notch.length, notch[0].holes.length, notch[0].outer.length]).toEqual([1, 0, 8]);
        expect(regionArea(notch)).toBeCloseTo(9600, 3);
        const parts = minus(rect(0, 0, 100, 100), rect(40, -10, 60, 110));
        expect(parts).toHaveLength(2);
        expect(regionArea(parts)).toBeCloseTo(8000, 3);
    });

    it('copes with edges and corners that lie on each other, exactly or nearly', () => {
        for (const e of [0, 0.001, -0.001]) {
            const flush = minus(rect(0, 0, 100, 100), rect(0 + e, 20, 30, 100 - e));
            expect(flush).toHaveLength(1);
            expect(flush[0].holes).toHaveLength(0);
            expect(regionArea(flush)).toBeCloseTo(7600, 0);
        }
        expect(minus(rect(0, 0, 100, 100), rect(0, 0, 100, 100))).toEqual([]);
        // two cut-outs that touch in a corner, and two that overlap
        expect(regionArea(minus(rect(0, 0, 100, 100), rect(20, 20, 40, 40), rect(40, 40, 60, 60)))).toBeCloseTo(9200, 3);
        expect(regionArea(minus(rect(0, 0, 100, 100), rect(20, 20, 50, 50), rect(40, 40, 60, 60)))).toBeCloseTo(10000 - 900 - 400 + 100, 3);
    });

    it('keeps an island in a hole, and turned shapes', () => {
        const frame = [...rect(20, 20, 80, 80), ...rect(40, 40, 60, 60)];
        const island = minus(rect(0, 0, 100, 100), frame);
        expect(island).toHaveLength(2);
        expect(regionArea(island)).toBeCloseTo(10000 - 3600 + 400, 3);
        const diamond = [[[100, 50], [150, 100], [100, 150], [50, 100]]];
        expect(regionArea(minus(rect(0, 0, 100, 100), diamond))).toBeCloseTo(10000 - 1250, 3);
        expect(regionArea(region([rect(0, 0, 100, 100), diamond], (a, b) => a && b))).toBeCloseTo(1250, 3);
    });
});
