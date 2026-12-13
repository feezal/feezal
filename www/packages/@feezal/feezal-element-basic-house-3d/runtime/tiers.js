// The quality tiers, without three.js: the element reads them before the view is loaded.

/**
 * Quality tiers (measured on a wall panel, a phone and a desktop): pixels drawn are the first lever. `shadows`:
 * whether the sun casts shadows — always on high, on medium only where the device was found (or set) to hold it,
 * never on low (a fill-rate-bound wall panel dropped from 34 to 23 fps with them).
 */
export const TIERS = {
    low: {pixelRatio: () => 1, antialias: false, standard: false, shadows: 'never', shadowMap: 0},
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
