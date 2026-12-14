/**
 * feezal-element-basic-house-3d: the quality tiers and the tier probe's decisions, without WebGL — which
 * configurations are measured in which order, and which tier the frame rates call for.
 */
import {describe, it, expect} from 'vitest';
import {TIERS, nextProbeStep, chooseTier, runProbe, PROBE_STEPS, PROBE_FPS, LOW_SCALED_RATIO} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/tiers.js';

/** Run the probe against a table of frame rates per step; returns the result and the steps measured. */
async function probe(table) {
    const steps = [];
    const res = await runProbe(async (config, step) => {
        steps.push(step);
        expect(config).toBe(PROBE_STEPS[step]);
        return table[step];
    });
    return {res, steps};
}

describe('tiers', () => {
    it('draws low at pixel ratio 1 unless the probe set a smaller one', () => {
        expect(TIERS.low.pixelRatio()).toBe(1);
        expect(TIERS.low.pixelRatio({lowPixelRatio: 0.75})).toBe(0.75);
        expect(TIERS.low.pixelRatio({lowPixelRatio: 3})).toBe(1);
        expect(TIERS.low.pixelRatio({lowPixelRatio: 0})).toBe(1);
    });
});

describe('the tier probe', () => {
    it('starts with medium and shadows', () => {
        expect(nextProbeStep({})).toBe('mediumShadows');
    });

    it('a fast device: medium with shadows holds, high holds too → high', async () => {
        const {res, steps} = await probe({mediumShadows: 120, high: 90});
        expect(steps).toEqual(['mediumShadows', 'high']);
        expect(res).toMatchObject({quality: 'high', shadows: true, lowPixelRatio: 1, fps: {mediumShadows: 120, high: 90}});
    });

    it('medium with shadows holds, high does not reach its margin → medium with shadows', async () => {
        const {res, steps} = await probe({mediumShadows: 50, high: 50});
        expect(steps).toEqual(['mediumShadows', 'high']);
        expect(res).toMatchObject({quality: 'medium', shadows: true});
    });

    it('exactly the line holds (≥ 45 fps)', async () => {
        const {res} = await probe({mediumShadows: PROBE_FPS, high: 20});
        expect(res).toMatchObject({quality: 'medium', shadows: true});
    });

    it('shadows cost too much → medium without them', async () => {
        const {res, steps} = await probe({mediumShadows: 40, medium: 58});
        expect(steps).toEqual(['mediumShadows', 'medium']);
        expect(res).toMatchObject({quality: 'medium', shadows: false, lowPixelRatio: 1});
    });

    it('medium is too much → low at pixel ratio 1 when that holds', async () => {
        const {res, steps} = await probe({mediumShadows: 15, medium: 20, low: 50});
        expect(steps).toEqual(['mediumShadows', 'medium', 'low']);
        expect(res).toMatchObject({quality: 'low', shadows: false, lowPixelRatio: 1});
    });

    it('a device bound by the pixels it fills (the wall panel): low at 0.75 when that buys enough', async () => {
        const {res, steps} = await probe({mediumShadows: 14, medium: 20, low: 34, lowScaled: 50});
        expect(steps).toEqual(['mediumShadows', 'medium', 'low', 'lowScaled']);
        expect(res).toMatchObject({quality: 'low', lowPixelRatio: LOW_SCALED_RATIO});
    });

    it('a device bound by something else: a smaller pixel ratio buys nothing, low stays at 1', async () => {
        const {res} = await probe({mediumShadows: 10, medium: 12, low: 20, lowScaled: 21});
        expect(res).toMatchObject({quality: 'low', lowPixelRatio: 1});
    });

    it('rounds the frame rates to a tenth', async () => {
        const {res} = await probe({mediumShadows: 61.234, high: 70.987});
        expect(res.fps).toEqual({mediumShadows: 61.2, high: 71});
    });

    it('chooses low when nothing was measured', () => {
        expect(chooseTier({})).toEqual({quality: 'low', shadows: false, lowPixelRatio: 1});
    });
});
