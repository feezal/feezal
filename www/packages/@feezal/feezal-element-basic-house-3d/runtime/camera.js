// Camera math for the house view, in plain arrays (no three.js) so it can be tested without WebGL.
// A view is {position: [x, y, z], target: [x, y, z], fov} in metres and degrees; y is up.

export const HOUSE_FOV = 35;
export const STOREY_FOV = 28;
const HOUSE_ELEVATION = 38; // degrees above the horizon
const STOREY_ELEVATION = 78; // almost top-down; exactly 90° has no "up"
export const ROOM_FOV = 32;
const ROOM_ELEVATION = 56; // steep, but the walls and the furniture still read in 3D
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

const GARDEN = 0.4; // how much around the building a default view shows, as a share of its longer side …
const HOUSE_BACK = 1.4; // … and how much further away than for the building alone the camera goes for it at most:
const STOREY_BACK = 1.25; // a small house on a large plot stays large, and the rooms of a storey easy to tap

/**
 * What lies around a building — terrace, garden, carport — as far as a default view shows it: `all` (the bounds of
 * everything there is), but no more than GARDEN beyond the building on any side. Bounds as {min, max}.
 */
export function nearby(box, all) {
    const m = Math.max(box.max[0] - box.min[0], box.max[2] - box.min[2]) * GARDEN;
    return {
        min: box.min.map((v, i) => Math.min(v, Math.max(all.min[i], v - m))),
        max: box.max.map((v, i) => Math.max(v, Math.min(all.max[i], v + m))),
    };
}

/**
 * The distance (at least `near`, at most `far`) from which the plan of `box`, a rectangle at height y, is all in the
 * view that looks at `target` from this direction. The target stays: the camera turns about the middle of the house.
 */
function distanceFor(box, y, target, elevation, azimuth, fov, aspect, near, far) {
    const toCam = fromSpherical([0, 0, 0], 1, elevation, azimuth);
    const right = [Math.cos(rad(azimuth)), 0, -Math.sin(rad(azimuth))];
    const up = [toCam[1] * right[2], toCam[2] * right[0] - toCam[0] * right[2], -toCam[1] * right[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const tanV = Math.tan(rad(fov) / 2), tanH = tanV * Math.max(aspect, 0.1);
    let d = near;
    for (const x of [box.min[0], box.max[0]]) {
        for (const z of [box.min[2], box.max[2]]) {
            const p = sub([x, y, z], target);
            d = Math.max(d, dot(p, toCam) + (Math.max(Math.abs(dot(p, right)) / tanH, Math.abs(dot(p, up)) / tanV)) * 1.03);
        }
    }
    return Math.min(d, far);
}

/**
 * The default view of the whole house: oblique, from the front right, the bounding box filling the view.
 * @param {{min: number[], max: number[]}} box
 * @param {{min: number[], max: number[]}} [all]  the bounds of all there is: terrace and garden are shown as well, see nearby
 */
export function houseView(box, aspect = 1, all = null) {
    const target = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
    const radius = len(sub(box.max, box.min)) / 2 || 1;
    let distance = fitDistance(radius, HOUSE_FOV, aspect) * 1.02;
    if (all) distance = distanceFor(nearby(box, all), box.min[1], target, HOUSE_ELEVATION, AZIMUTH, HOUSE_FOV, aspect, distance, distance * HOUSE_BACK);
    return {position: fromSpherical(target, distance, HOUSE_ELEVATION, AZIMUTH), target, fov: HOUSE_FOV};
}

/**
 * The default view of one storey: from above, looking at its floor, the plan filling the view.
 * @param {{min: number[], max: number[]}} box  the storey's bounds
 * @param {number} floorY  the storey's floor elevation
 * @param {{min: number[], max: number[]}} [all]  the bounds of all there is on the storey, see houseView
 */
export function storeyView(box, floorY, aspect = 1, all = null) {
    const target = [(box.min[0] + box.max[0]) / 2, floorY, (box.min[2] + box.max[2]) / 2];
    // the plan's extent seen from (almost) above: x and z, a little margin
    const radius = (Math.hypot(box.max[0] - box.min[0], box.max[2] - box.min[2]) / 2) * 1.04 || 1;
    let distance = fitDistance(radius, STOREY_FOV, aspect);
    if (all) distance = distanceFor(nearby(box, all), floorY, target, STOREY_ELEVATION, AZIMUTH * 0.25, STOREY_FOV, aspect, distance, distance * STOREY_BACK);
    return {position: fromSpherical(target, distance, STOREY_ELEVATION, AZIMUTH * 0.25), target, fov: STOREY_FOV};
}

/** True when the point [x, z] lies in the polygon [[x, z], …]. */
function inside([x, z], poly) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i], [xj, zj] = poly[j];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
    }
    return hit;
}

/**
 * A point inside a room's polygon ([[x, z], …]) to look at: its centroid, or — where the room is L- or U-shaped
 * and the centroid falls outside — the middle of the widest stretch of the room on the centroid's line.
 */
export function roomCentre(poly) {
    let a = 0, cx = 0, cz = 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
        a += f;
        cx += (poly[j][0] + poly[i][0]) * f;
        cz += (poly[j][1] + poly[i][1]) * f;
    }
    const c = Math.abs(a) > 1e-9 ? [cx / (3 * a), cz / (3 * a)] : [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length];
    if (inside(c, poly)) return c;
    // the crossings of the line z = c[1] with the polygon: the widest inside stretch
    const xs = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i], [xj, zj] = poly[j];
        if (zi > c[1] !== zj > c[1]) xs.push(xi + ((c[1] - zi) * (xj - xi)) / (zj - zi));
    }
    xs.sort((p, q) => p - q);
    let best = null;
    for (let i = 0; i + 1 < xs.length; i += 2) if (!best || xs[i + 1] - xs[i] > best[1] - best[0]) best = [xs[i], xs[i + 1]];
    return best ? [(best[0] + best[1]) / 2, c[1]] : poly[0].slice();
}

/**
 * The view into one room: steeper than the house, not straight down, looking at the room's middle just above its
 * floor, the room's plan filling the view.
 * @param {number[][]} polygon  the room's outline [[x, z], …] in metres
 * @param {number} floorY  its floor's elevation
 */
export function roomView(polygon, floorY, aspect = 1) {
    const [x, z] = roomCentre(polygon);
    const target = [x, floorY + 0.4, z];
    let r = 0;
    for (const [px, pz] of polygon) r = Math.max(r, Math.hypot(px - x, pz - z));
    const radius = Math.max(1.5, r * 1.05);
    const distance = fitDistance(radius, ROOM_FOV, aspect);
    return {position: fromSpherical(target, distance, ROOM_ELEVATION, AZIMUTH * 0.25), target, fov: ROOM_FOV};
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
