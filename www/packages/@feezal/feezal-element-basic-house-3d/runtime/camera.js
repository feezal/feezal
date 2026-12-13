// Camera math for the house view, in plain arrays (no three.js) so it can be tested without WebGL.
// A view is {position: [x, y, z], target: [x, y, z], fov} in metres and degrees; y is up.

export const HOUSE_FOV = 35;
export const STOREY_FOV = 28;
const HOUSE_ELEVATION = 38; // degrees above the horizon
const STOREY_ELEVATION = 78; // almost top-down; exactly 90° has no "up"
const AZIMUTH = 30; // degrees, from +z towards +x: the plan's bottom-right corner faces the viewer

const rad = d => (d * Math.PI) / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = v => Math.hypot(v[0], v[1], v[2]);
const lerp = (a, b, t) => a + (b - a) * t;

/** The distance at which a sphere of `radius` fills the view at `fov` (vertical) and `aspect`. */
export function fitDistance(radius, fov, aspect = 1) {
    const vHalf = rad(fov) / 2;
    const hHalf = Math.atan(Math.tan(vHalf) * Math.max(aspect, 0.1));
    return radius / Math.sin(Math.min(vHalf, hHalf));
}

function fromSpherical(target, radius, elevationDeg, azimuthDeg) {
    const el = rad(elevationDeg), az = rad(azimuthDeg);
    return [
        target[0] + radius * Math.cos(el) * Math.sin(az),
        target[1] + radius * Math.sin(el),
        target[2] + radius * Math.cos(el) * Math.cos(az),
    ];
}

/**
 * The default view of the whole house: oblique, from the front right, the bounding box filling the view.
 * @param {{min: number[], max: number[]}} box
 */
export function houseView(box, aspect = 1) {
    const target = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
    const radius = len(sub(box.max, box.min)) / 2 || 1;
    const distance = fitDistance(radius, HOUSE_FOV, aspect) * 1.02;
    return {position: fromSpherical(target, distance, HOUSE_ELEVATION, AZIMUTH), target, fov: HOUSE_FOV};
}

/**
 * The default view of one storey: from above, looking at its floor, the plan filling the view.
 * @param {{min: number[], max: number[]}} box  the storey's bounds
 * @param {number} floorY  the storey's floor elevation
 */
export function storeyView(box, floorY, aspect = 1) {
    const target = [(box.min[0] + box.max[0]) / 2, floorY, (box.min[2] + box.max[2]) / 2];
    // the plan's extent seen from (almost) above: x and z, a little margin
    const radius = (Math.hypot(box.max[0] - box.min[0], box.max[2] - box.min[2]) / 2) * 1.04 || 1;
    const distance = fitDistance(radius, STOREY_FOV, aspect);
    return {position: fromSpherical(target, distance, STOREY_ELEVATION, AZIMUTH * 0.25), target, fov: STOREY_FOV};
}

/** Spherical coordinates of a view around its target. */
function spherical(v) {
    const d = sub(v.position, v.target);
    const r = len(d) || 1e-6;
    return {r, el: Math.asin(Math.max(-1, Math.min(1, d[1] / r))), az: Math.atan2(d[0], d[2])};
}

/**
 * The view between `a` and `b` at t (0..1): the target moves straight, the camera swings around it (radius,
 * elevation and azimuth interpolated, the azimuth the short way round) and the field of view narrows or widens
 * with it — so a swing from the oblique house to a storey from above reads as one movement.
 */
export function interpolateView(a, b, t) {
    const sa = spherical(a), sb = spherical(b);
    let daz = sb.az - sa.az;
    while (daz > Math.PI) daz -= 2 * Math.PI;
    while (daz < -Math.PI) daz += 2 * Math.PI;
    const target = [lerp(a.target[0], b.target[0], t), lerp(a.target[1], b.target[1], t), lerp(a.target[2], b.target[2], t)];
    const r = Math.exp(lerp(Math.log(sa.r), Math.log(sb.r), t));
    const el = lerp(sa.el, sb.el, t);
    const az = sa.az + daz * t;
    return {
        position: [target[0] + r * Math.cos(el) * Math.sin(az), target[1] + r * Math.sin(el), target[2] + r * Math.cos(el) * Math.cos(az)],
        target,
        fov: lerp(a.fov, b.fov, t),
    };
}

export const easeInOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** A saved view from the `cameras` attribute, or null when it is not a usable view. */
export function validView(v) {
    if (!v || typeof v !== 'object') return null;
    const ok = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
    if (!ok(v.position) || !ok(v.target)) return null;
    const fov = Number.isFinite(v.fov) && v.fov > 5 && v.fov < 120 ? v.fov : HOUSE_FOV;
    return {position: v.position.slice(), target: v.target.slice(), fov};
}

/**
 * Group levels into storeys: levels at the same elevation (a garden level beside the ground floor, say) are
 * shown together. Levels Sweet Home 3D does not show in 3D (viewable = false) are left out.
 * @param {Array<{id, name, elevation, height, elevationIndex, viewable}>} levels  sorted by elevation
 * @returns {Array<{id, name, elevation, levels: string[]}>}
 */
export function groupStoreys(levels) {
    const storeys = [];
    for (const l of levels) {
        if (l.viewable === false) continue;
        const last = storeys[storeys.length - 1];
        if (last && Math.abs(last.elevation - l.elevation) < 0.005) {
            last.levels.push(l.id);
            if (l.name && !last.names.includes(l.name)) last.names.push(l.name);
        } else {
            storeys.push({id: l.id, elevation: l.elevation, levels: [l.id], names: l.name ? [l.name] : []});
        }
    }
    return storeys.map((s, i) => ({id: s.id, name: s.names.join(' / ') || `Storey ${i + 1}`, elevation: s.elevation, levels: s.levels}));
}
