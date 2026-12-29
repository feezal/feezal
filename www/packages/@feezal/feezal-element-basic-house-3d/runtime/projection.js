// The picture of a projector that is on: a lit rectangle a few millimetres in front of the screen or the wall it lands
// on (the projector's `projector`, the screen's `screen`; see format.js), and from the medium tier on a faint light on
// the floor in front of it. A screen shows as much of it as its cloth is let down.
import {BufferGeometry, BufferAttribute, CanvasTexture, SRGBColorSpace} from 'three';

const OFF = 0.006; // m in front of the cloth or the wall
const numbers = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);

/** Does the file say where this piece throws its picture? */
export function hasPicture(piece) {
    const p = piece?.projector?.picture;
    return !!p && numbers(p.position, 3) && numbers(p.size, 2) && Number.isFinite(p.angle ?? 0);
}

/**
 * The part of a projector's picture that is seen: {position (its middle, in front of the surface), size, angle, front
 * [x, z], uv: [u0, v0, u1, v1], share (0…1 of the picture)}, or null when nothing catches it. `screen`: the screen it is
 * thrown on ({screen: {position, size}}), null for a wall; `rolled`: how far the screen's cloth is wound up, in metres.
 */
export function visiblePicture(projector, screen = null, rolled = 0) {
    const {position, size: [w, h], angle = 0} = projector.picture;
    // on a screen that is not in the house there is nothing to see: the picture would hang in the air
    if (projector.screen && !screen) return null;
    const across = [Math.cos(angle), Math.sin(angle)], front = [-Math.sin(angle), Math.cos(angle)];
    let u = [-w / 2, w / 2], v = [-h / 2, h / 2];
    const s = screen?.screen;
    if (s && numbers(s.position, 3) && numbers(s.size, 2)) {
        const side = (s.position[0] - position[0]) * across[0] + (s.position[2] - position[2]) * across[1], up = s.position[1] - position[1];
        u = [Math.max(u[0], side - s.size[0] / 2), Math.min(u[1], side + s.size[0] / 2)];
        v = [Math.max(v[0], up - s.size[1] / 2 + Math.max(0, rolled)), Math.min(v[1], up + s.size[1] / 2)];
    }
    const size = [u[1] - u[0], v[1] - v[0]];
    if (size[0] < 0.01 || size[1] < 0.01) return null;
    const m = (u[0] + u[1]) / 2;
    return {
        position: [position[0] + across[0] * m + front[0] * OFF, position[1] + (v[0] + v[1]) / 2, position[2] + across[1] * m + front[1] * OFF],
        size, angle, front,
        uv: [u[0] / w + 0.5, v[0] / h + 0.5, u[1] / w + 0.5, v[1] / h + 0.5],
        share: (size[0] * size[1]) / (w * h),
    };
}

/** An upright rectangle around the origin that looks along +z, with the part of the picture it shows. */
export function pictureGeometry({size: [w, h], uv: [u0, v0, u1, v1]}) {
    const g = new BufferGeometry();
    const x = w / 2, y = h / 2;
    g.setAttribute('position', new BufferAttribute(new Float32Array([-x, -y, 0, x, -y, 0, x, y, 0, -x, y, 0]), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array([u0, v0, u1, v0, u1, v1, u0, v1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
}

/** What is on: no film in particular — a bright sky over a dark land, soft as from a few metres away. */
export function pictureTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 72;
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, 72);
    for (const [at, col] of [[0, '#6fa3dc'], [0.55, '#dcebf7'], [0.68, '#ffe9c4'], [0.7, '#5d7f8c'], [1, '#27414d']]) sky.addColorStop(at, col);
    g.fillStyle = sky;
    g.fillRect(0, 0, 128, 72);
    const sun = g.createRadialGradient(84, 40, 0, 84, 40, 34);
    sun.addColorStop(0, 'rgba(255, 250, 230, 0.95)');
    sun.addColorStop(1, 'rgba(255, 240, 200, 0)');
    g.fillStyle = sun;
    g.fillRect(0, 0, 128, 50);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
}
