// The ground of a house whose file says where it lies (`house.ground`, from SourHouse3D): it is at its own height and not
// under the lowest cellar, so what is dug into it — the cellar, a light shaft, a pond — has to be left open.
import {Matrix4, Vector3} from 'three';
import {KIND} from '../format.js';

const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

/** The part of a convex polygon on the left (or right) of the line a → b. Points [x, z, …], the rest interpolated. */
function half(poly, a, b, side) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length];
        const dp = cross(a, b, p) * side, dq = cross(a, b, q) * side;
        if (dp >= 0) out.push(p);
        if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
            const t = dp / (dp - dq);
            out.push(p.map((v, k) => v + (q[k] - v) * t));
        }
    }
    return out;
}

const area = poly => Math.abs(poly.reduce((s, p, i) => {
    const q = poly[(i + 1) % poly.length];
    return s + p[0] * q[1] - q[0] * p[1];
}, 0)) / 2;

const boundsOf = poly => {
    const xs = poly.map(p => p[0]), zs = poly.map(p => p[1]);
    return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
};

/** Convex polygons without what lies in the (convex) holes: convex polygons again. */
export function cutOut(polys, holes) {
    let rest = polys.map(poly => ({poly, b: boundsOf(poly)}));
    for (const h of holes) {
        if (h.length < 3 || area(h) < 1e-5) continue;
        const ccw = cross(h[0], h[1], h[2]) > 0 ? h : [...h].reverse();
        const [x0, z0, x1, z1] = boundsOf(h);
        const next = [];
        for (const r of rest) {
            if (r.b[0] >= x1 || r.b[2] <= x0 || r.b[1] >= z1 || r.b[3] <= z0) {
                next.push(r);
                continue;
            }
            const outside = [];
            let left = r.poly;
            for (let i = 0; i < ccw.length && left.length >= 3; i++) {
                const a = ccw[i], b = ccw[(i + 1) % ccw.length];
                const out = half(left, a, b, -1);
                if (out.length >= 3 && area(out) > 1e-7) outside.push(out);
                left = half(left, a, b, 1);
            }
            // nothing of it in the hole after all: it stays in one piece
            if (left.length < 3 || area(left) < 1e-7) next.push(r);
            else for (const poly of outside) next.push({poly, b: boundsOf(poly)});
        }
        rest = next;
    }
    return rest.map(r => r.poly);
}

/** The convex hull of points [x, z]. */
export function hull(points) {
    const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const chain = list => {
        const out = [];
        for (const q of list) {
            while (out.length > 1 && cross(out.at(-2), out.at(-1), q) <= 1e-9) out.pop();
            out.push(q);
        }
        return out.slice(0, -1);
    };
    return [...chain(p), ...chain(p.reverse())];
}

/** The horizontal triangles of a mesh (its vertices `first` … `first + count`), as [[x, z] × 3] in the house. */
function flat(mesh, root, [first, count] = [0, Infinity]) {
    const out = [], {index, attributes: {position}} = mesh.geometry;
    const m = new Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
    const v = [new Vector3(), new Vector3(), new Vector3()], n = new Vector3(), e = new Vector3();
    for (let i = 0; i + 2 < (index ? index.count : position.count); i += 3) {
        const at = [0, 1, 2].map(k => (index ? index.getX(i + k) : i + k));
        if (at[0] < first || at[0] >= first + count) continue;
        at.forEach((a, k) => v[k].fromBufferAttribute(position, a).applyMatrix4(m));
        n.copy(v[1]).sub(v[0]).cross(e.copy(v[2]).sub(v[0]));
        if (Math.abs(n.y) > 0.5 * n.length()) out.push(v.map(p => [p.x, p.z]));
    }
    return out;
}

/** The [x, z] of every vertex of a piece in a mesh. */
function points(mesh, root, [first, count]) {
    const m = new Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
    const p = new Vector3();
    return Array.from({length: count}, (_, i) => {
        p.fromBufferAttribute(mesh.geometry.attributes.position, first + i).applyMatrix4(m);
        return [p.x, p.z];
    });
}

/** More pieces than this are taken by their outline instead. */
const MANY = 400;

/**
 * What the ground leaves open, as convex polygons [[x, z] …]: the storeys whose floor lies below it (their slabs, and
 * the walls' tops and bottoms), and — while the garden is shown — light shafts and ponds.
 */
export function groundHoles(info, root, elevation, {outdoor = true} = {}) {
    const holes = [];
    for (const m of info.meshes) {
        const s = info.storeys[m.storey];
        if (!s || m.piece) continue;
        if ((m.role === 'slab' || m.role === 'wall') && s.elevation < elevation - 0.1) {
            const tris = flat(m.mesh, root);
            holes.push(...(tris.length > MANY ? [hull(tris.flat())] : tris));
        }
        if (!outdoor || m.kind !== KIND.outdoor || m.role === 'glass' || m.picture) continue;
        for (let node = m.mesh; node; node = node.parent) {
            for (const p of node.userData?.pieces || []) {
                if (!p.ranges?.opaque) continue;
                if (p.catalogId === 'SourHouse3D#light-shaft') holes.push(hull(points(m.mesh, root, p.ranges.opaque)));
                else if (p.zone === 'water') {
                    const tris = flat(m.mesh, root, p.ranges.opaque);
                    holes.push(...(tris.length > MANY ? [hull(tris.flat())] : tris));
                }
            }
            if (Array.isArray(node.userData?.pieces)) break;
        }
    }
    return holes;
}
