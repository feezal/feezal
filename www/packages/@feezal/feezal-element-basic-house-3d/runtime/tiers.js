// The quality tiers, without three.js: the element reads them before the view is loaded.

/**
 * Quality tiers (measured on a wall panel, a phone and a desktop): pixels drawn are the first lever. `shadows`:
 * whether the sun casts shadows — always on high, on medium only where the device was found (or set) to hold it,
 * never on low (a fill-rate-bound wall panel dropped from 34 to 23 fps with them).
 *
 * Low draws at pixel ratio 1, or below it where the tier probe found the device bound by the pixels it fills
 * (`o.lowPixelRatio`, 0.75): fewer pixels, a little softer, but smooth.
 */
export const TIERS = {
    low: {pixelRatio: (o = {}) => (o.lowPixelRatio > 0 && o.lowPixelRatio <= 1 ? o.lowPixelRatio : 1), antialias: false, standard: false, shadows: 'never', shadowMap: 0},
    medium: {pixelRatio: () => Math.min(globalThis.devicePixelRatio || 1, 2), antialias: false, standard: true, shadows: 'device', shadowMap: 1024},
    high: {pixelRatio: () => globalThis.devicePixelRatio || 1, antialias: true, standard: true, shadows: 'always', shadowMap: 2048},
};

/** Does a tier draw shadows, given the device's own setting ('auto' | 'on' | 'off')? */
export function tierShadows(quality, device = 'auto') {
    const t = (TIERS[quality] || TIERS.low).shadows;
    if (t === 'never' || device === 'off') return false;
    if (t === 'always') return true;
    return device === 'on';
}

// ---------- the tier probe ----------
//
// On a device's first start the view draws a few frames of the house in each candidate configuration and times
// them (render + a one-pixel read-back, so the GPU's work is in the number and the display's refresh rate does not
// cap it — a conservative frame time). The best configuration that holds PROBE_FPS wins. The order saves time: a
// device that holds medium with shadows is tried on high; one that does not falls through medium, low, and low
// at a smaller pixel ratio.

/** The frame rate a configuration must hold (the maintainer's line for the shadowed sun on medium). */
export const PROBE_FPS = 45;
/** High is tried only after medium with shadows held; it must hold this, since its anti-aliasing is not in the measurement. */
export const PROBE_HIGH_FPS = 55;
/** The smaller pixel ratio for low, taken only when it buys this much (the device is bound by the pixels it fills). */
export const LOW_SCALED_RATIO = 0.75;
export const LOW_SCALED_GAIN = 1.15;

/** The configurations the probe can measure. */
export const PROBE_STEPS = Object.freeze({
    mediumShadows: {quality: 'medium', shadows: true},
    high: {quality: 'high', shadows: true},
    medium: {quality: 'medium', shadows: false},
    low: {quality: 'low', shadows: false, lowPixelRatio: 1},
    lowScaled: {quality: 'low', shadows: false, lowPixelRatio: LOW_SCALED_RATIO},
});

/**
 * The next configuration to measure, given the frame rates measured so far ({step: fps}), or null when the probe
 * has enough to decide.
 */
export function nextProbeStep(fps) {
    const ok = k => fps[k] >= PROBE_FPS;
    if (!('mediumShadows' in fps)) return 'mediumShadows';
    if (ok('mediumShadows')) return 'high' in fps ? null : 'high';
    if (!('medium' in fps)) return 'medium';
    if (ok('medium')) return null;
    if (!('low' in fps)) return 'low';
    if (ok('low')) return null;
    if (!('lowScaled' in fps)) return 'lowScaled';
    return null;
}

/** The tier the measured frame rates call for: {quality, shadows, lowPixelRatio}. */
export function chooseTier(fps) {
    const ok = k => fps[k] >= PROBE_FPS;
    if (ok('mediumShadows')) {
        if (fps.high >= PROBE_HIGH_FPS) return {quality: 'high', shadows: true, lowPixelRatio: 1};
        return {quality: 'medium', shadows: true, lowPixelRatio: 1};
    }
    if (ok('medium')) return {quality: 'medium', shadows: false, lowPixelRatio: 1};
    const scaled = fps.lowScaled >= (fps.low || 0) * LOW_SCALED_GAIN;
    return {quality: 'low', shadows: false, lowPixelRatio: !ok('low') && scaled ? LOW_SCALED_RATIO : 1};
}

/**
 * Run the probe: `measure(config, step)` resolves to the frame rate of a configuration (PROBE_STEPS); returns
 * {quality, shadows, lowPixelRatio, fps: {step: fps}}.
 */
export async function runProbe(measure) {
    const fps = {};
    for (let step = nextProbeStep(fps); step; step = nextProbeStep(fps)) {
        fps[step] = Math.round((await measure(PROBE_STEPS[step], step)) * 10) / 10;
    }
    return {...chooseTier(fps), fps};
}
