// The curtain of a roller shutter, a venetian blind or an awning, where the house file says it hangs (an opening's
// `shutter`, see format.js): in its own plane — upright in front of the pane, in the roof's plane over a roof window,
// along its fall over a terrace —, wound up at the upper end and let down from there. Without the extra the state
// layer draws its plain pane.
import {BufferGeometry, BufferAttribute, Matrix4, Quaternion, Vector3} from 'three';

const ROLLER_SLAT = 0.05; // m from slat to slat
const VENETIAN_SLAT = 0.07;
const VENETIAN_DEPTH = 0.076; // of one slat
const VENETIAN_TURN = (62 * Math.PI) / 180; // a closed slat against the horizontal: no gap to look through
const RAIL = 0.035; // the bar at the lower end
const JOINT = 0.62; // how dark the joint between two slats is

/** Does the file say where the curtain of this door or window hangs? */
export function hasCurtain(piece) {
    const s = piece?.shutter;
    return !!s && [s.position, s.size].every(v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)) && s.size[0] > 0;
}

/**
 * A plane that hangs at an opening: `size` and `position` (centre, bottom) of its box in the frame of the opening
 * ([across, up, to the front]), `up` the direction it is wound up in. Returns {top: the middle of its upper edge,
 * quaternion (x across, y up along the plane, z to the front), width, length}.
 */
function hang({position, size, angle, up, thickness}) {
    const across = new Vector3(Math.cos(angle), 0, Math.sin(angle));
    // exactly in the plane across × up, whatever the rounding in the file
    up = up.clone().addScaledVector(across, -up.dot(across)).normalize();
    const front = new Vector3().crossVectors(across, up);
    // the box of a leaning plane: how long it is along its slope
    const s = Math.abs(up.y), c = Math.sqrt(Math.max(0, 1 - s * s));
    const length = Math.max(0.01, size[1] * s + size[2] * c - 2 * thickness * s * c);
    const top = new Vector3(position[0], position[1] + size[1] / 2, position[2]).addScaledVector(up, length / 2);
    return {top, up, front, quaternion: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(across, up, front)), width: size[0], length};
}

/** The direction from the lower to the upper end of an opening's plane: upright, or with `tilt` along the roof. */
function slope(piece) {
    const a = piece.angle || 0, t = Number.isFinite(piece.tilt) ? piece.tilt : Math.PI / 2;
    // the front of a roof window looks into the room, where the roof rises
    return new Vector3(-Math.sin(a) * Math.cos(t), Math.sin(t), Math.cos(a) * Math.cos(t));
}

/** Where the curtain of an opening hangs when it is closed (see hang), and `out`: the side of its front that is outdoors. */
export function curtainPlane(piece) {
    const {position, size, motion} = piece.shutter;
    const by = motion?.type === 'roll' && Array.isArray(motion.by) ? new Vector3(...motion.by) : null;
    const plane = hang({position, size, angle: piece.angle || 0, up: by && by.lengthSq() > 1e-6 ? by.normalize() : slope(piece), thickness: 0.015});
    const from = new Vector3(...(piece.position || position)).setY(0), to = new Vector3(...position).setY(0);
    return {...plane, out: to.sub(from).dot(plane.front) > 0 ? 1 : -1};
}

const FRAME = 0.12; // m: about how thick the frame of a roof window is, across the roof

/** The plane just outside a roof window (`tilt`) whose file knows no shutter: where the plain pane of its blind lies. */
export function roofPane(piece) {
    const plane = hang({position: piece.position || [0, 0, 0], size: piece.size || [1, 1, 0.2], angle: piece.angle || 0, up: slope(piece), thickness: FRAME});
    plane.top.addScaledVector(plane.front, -(FRAME / 2 + 0.02));
    return plane;
}

/**
 * The geometry of a curtain that is let down by `length`, hanging from the origin along −y (z: to the front). The slats
 * are counted from the lower end, so they travel with it. Vertex colours darken the joints; the material needs
 * both sides. `fine`: slats with a profile the light plays on; without it one face per slat. `cheeks`: how far the
 * sides reach back to the pane, inside the guide rails (over a roof window the sun would shine in between).
 */
export function curtainGeometry(kind, {width, length, out = -1, fine = true, cheeks = 0}) {
    const position = [], normal = [], color = [], index = [];
    const w = width / 2;
    // a face over the whole width between two points of the section ([height above the lower end, outwards, shade])
    const face = ([y0, z0, c0], [y1, z1, c1]) => {
        const l = Math.hypot(y1 - y0, z1 - z0) || 1, n = position.length / 3;
        for (const [x, y, z, c] of [[-w, y0, z0, c0], [w, y0, z0, c0], [w, y1, z1, c1], [-w, y1, z1, c1]]) {
            position.push(x, y - length, z * out);
            normal.push(0, -(z1 - z0) / l, ((y1 - y0) / l) * out);
            color.push(c, c, c);
        }
        index.push(...(out > 0 ? [n, n + 1, n + 2, n, n + 2, n + 3] : [n, n + 2, n + 1, n, n + 3, n + 2]));
    };
    /** A section as a strip of faces, cut off where the curtain goes into its box. */
    const strip = points => {
        for (let i = 1; i < points.length; i++) {
            const a = points[i - 1];
            let b = points[i];
            if (a[0] >= length - 1e-6) return;
            if (b[0] > length) b = a.map((v, k) => v + ((b[k] - v) * (length - a[0])) / (b[0] - a[0]));
            face(a, b);
        }
    };
    const rail = Math.min(RAIL, length), r = kind === 'venetian' ? 0.03 : 0.009;
    strip([[0, -r, 0.8], [0.0001, r, 0.8], [rail, r, 0.9], [rail + 0.0001, -r, 0.9]]);
    strip([[0, -r, 0.8], [rail, -r, 0.9]]);
    if (kind === 'roller') {
        for (let y = rail; y < length - 1e-6; y += ROLLER_SLAT) {
            const e = ROLLER_SLAT;
            strip(fine
                ? [[y, 0.003, JOINT], [y + 0.005, 0.003, JOINT], [y + 0.012, 0.0075, 0.95], [y + e / 2, 0.0085, 1], [y + e - 0.004, 0.0075, 0.95], [y + e, 0.003, JOINT]]
                : [[y, 0.006, JOINT], [y + e, 0.006, 1]]);
        }
    } else if (kind === 'venetian') {
        const rise = VENETIAN_DEPTH * Math.sin(VENETIAN_TURN), run = (VENETIAN_DEPTH * Math.cos(VENETIAN_TURN)) / 2;
        // the outer edge of a slat hangs lower: rain and looks from above stay out
        for (let y = rail; y < length - 1e-6; y += VENETIAN_SLAT) strip([[y, run, 1], [y + rise, -run, JOINT + 0.1]]);
    } else {
        strip([[rail, 0, 1], [length, 0, 1]]);
    }
    if (cheeks > 0) {
        const back = (y0, y1, ...xs) => {
            const n = position.length / 3;
            for (const [x, y, z] of [[xs[0], y0, 0], [xs[1], y1, 0], [xs[1], y1, 1], [xs[0], y0, 1]]) {
                position.push(x, y, -z * cheeks * out);
                normal.push(...(y0 === y1 ? [0, 1, 0] : [Math.sign(x), 0, 0]));
                color.push(JOINT, JOINT, JOINT);
            }
            index.push(n, n + 1, n + 2, n, n + 2, n + 3);
        };
        back(-length, 0, -w, -w);
        back(-length, 0, w, w);
        back(0, 0, -w, w);
        back(-length, -length, -w, w);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
    g.setIndex(index);
    g.computeBoundingSphere();
    return g;
}
