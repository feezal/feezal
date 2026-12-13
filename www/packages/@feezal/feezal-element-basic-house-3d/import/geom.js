// Geometry buffers and small math for the house import. Environment-neutral (runs in a Web Worker and in
// Node). Plan coordinates are Sweet Home 3D's: centimetres, x to the right, y downwards in the plan,
// z (elevation) up. Output is glTF: metres, Y up — (x, z, y) / 100, which keeps the handedness of the plan
// as it is seen in Sweet Home 3D's 3D view.
import earcut from 'earcut';

export const CM = 0.01;
export const toGl = (x, y, z) => [x * CM, z * CM, y * CM];

export function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function grow(arr, need) {
    if (need <= arr.length) return arr;
    let cap = Math.max(arr.length * 2, 64);
    while (cap < need) cap *= 2;
    const out = new arr.constructor(cap);
    out.set(arr);
    return out;
}

/**
 * A growable indexed triangle mesh in typed arrays: positions and normals (glTF space, metres), optional
 * per-vertex colours (sRGB 0..1). Memory grows by doubling, so a house-sized merge never holds plain JS
 * number arrays.
 */
export class MeshBuf {
    constructor({colors = false} = {}) {
        this.pos = new Float32Array(192);
        this.nrm = new Float32Array(192);
        this.col = colors ? new Float32Array(192) : null;
        this.idx = new Uint32Array(192);
        this.vertexCount = 0;
        this.indexCount = 0;
    }

    get triangleCount() {
        return this.indexCount / 3;
    }

    reserve(vertices, indices) {
        const nv = (this.vertexCount + vertices) * 3;
        this.pos = grow(this.pos, nv);
        this.nrm = grow(this.nrm, nv);
        if (this.col) this.col = grow(this.col, nv);
        this.idx = grow(this.idx, this.indexCount + indices);
    }

    /** Append a vertex; returns its index. Call reserve() first for bulk work. */
    vertex(x, y, z, nx, ny, nz, color) {
        if ((this.vertexCount + 1) * 3 > this.pos.length) this.reserve(1, 0);
        const o = this.vertexCount * 3;
        this.pos[o] = x;
        this.pos[o + 1] = y;
        this.pos[o + 2] = z;
        this.nrm[o] = nx;
        this.nrm[o + 1] = ny;
        this.nrm[o + 2] = nz;
        if (this.col) {
            const c = color || [1, 1, 1];
            this.col[o] = c[0];
            this.col[o + 1] = c[1];
            this.col[o + 2] = c[2];
        }
        return this.vertexCount++;
    }

    triangle(a, b, c) {
        if (this.indexCount + 3 > this.idx.length) this.reserve(0, 3);
        this.idx[this.indexCount++] = a;
        this.idx[this.indexCount++] = b;
        this.idx[this.indexCount++] = c;
    }

    /** Add a planar polygon (array of [x,y,z] glTF points) with optional holes, facing `normal`. */
    addPolygon(points, normal, holes = [], color) {
        if (points.length < 3) return;
        const ax = Math.abs(normal[0]), ay = Math.abs(normal[1]), az = Math.abs(normal[2]);
        const [i, j] = ax >= ay && ax >= az ? [1, 2] : ay >= az ? [0, 2] : [0, 1];
        const flat = [];
        const holeIdx = [];
        const verts = [];
        for (const ring of [points, ...holes]) {
            if (ring !== points) holeIdx.push(verts.length);
            for (const p of ring) {
                flat.push(p[i], p[j]);
                verts.push(p);
            }
        }
        this._addTris(verts, earcut(flat, holeIdx, 2), normal, color);
    }

    addQuad(a, b, c, d, normal, color) {
        this._addTris([a, b, c, d], [0, 1, 2, 0, 2, 3], normal, color);
    }

    _addTris(verts, tris, normal, color) {
        this.reserve(verts.length, tris.length);
        const base = this.vertexCount;
        for (const v of verts) this.vertex(v[0], v[1], v[2], normal[0], normal[1], normal[2], color);
        for (let t = 0; t < tris.length; t += 3) {
            let a = tris[t], b = tris[t + 1], c = tris[t + 2];
            const A = verts[a], B = verts[b], C = verts[c];
            const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
            const vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
            const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
            if (nx * nx + ny * ny + nz * nz < 1e-14) continue; // degenerate
            if (nx * normal[0] + ny * normal[1] + nz * normal[2] < 0) [b, c] = [c, b];
            this.triangle(base + a, base + b, base + c);
        }
    }

    /** Append another MeshBuf (same colour mode, or colour given for all its vertices). */
    appendMesh(m, color) {
        this.reserve(m.vertexCount, m.indexCount);
        const base = this.vertexCount;
        this.pos.set(m.pos.subarray(0, m.vertexCount * 3), base * 3);
        this.nrm.set(m.nrm.subarray(0, m.vertexCount * 3), base * 3);
        if (this.col) {
            if (m.col) this.col.set(m.col.subarray(0, m.vertexCount * 3), base * 3);
            else for (let k = 0; k < m.vertexCount; k++) this.col.set(color || [1, 1, 1], (base + k) * 3);
        }
        for (let k = 0; k < m.indexCount; k++) this.idx[this.indexCount + k] = m.idx[k] + base;
        this.vertexCount += m.vertexCount;
        this.indexCount += m.indexCount;
    }

    /** Trimmed views of the arrays. */
    arrays() {
        return {
            pos: this.pos.subarray(0, this.vertexCount * 3),
            nrm: this.nrm.subarray(0, this.vertexCount * 3),
            col: this.col ? this.col.subarray(0, this.vertexCount * 3) : null,
            idx: this.idx.subarray(0, this.indexCount),
        };
    }

    bounds() {
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < this.vertexCount * 3; i += 3) {
            for (let k = 0; k < 3; k++) {
                const v = this.pos[i + k];
                if (v < min[k]) min[k] = v;
                if (v > max[k]) max[k] = v;
            }
        }
        return {min, max};
    }
}

// --- 4x4 matrices, column-major like glTF and three.js ---
export const mat4 = {
    identity: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    mul(a, b) {
        const o = new Array(16).fill(0);
        for (let c = 0; c < 4; c++) {
            for (let r = 0; r < 4; r++) {
                let s = 0;
                for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
                o[c * 4 + r] = s;
            }
        }
        return o;
    },
    translate: (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
    scale: (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1],
    rotX(a) {
        const c = Math.cos(a), s = Math.sin(a);
        return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
    },
    rotY(a) {
        const c = Math.cos(a), s = Math.sin(a);
        return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
    },
    rotZ(a) {
        const c = Math.cos(a), s = Math.sin(a);
        return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    },
    /** From a row-major 3x3, as Home.xml stores modelRotation. */
    fromRows3(m) {
        return [m[0], m[3], m[6], 0, m[1], m[4], m[7], 0, m[2], m[5], m[8], 0, 0, 0, 0, 1];
    },
    apply(m, x, y, z) {
        return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
    },
    /** The cofactor matrix of the upper 3x3 (∝ inverse-transpose), for normals; det < 0 means mirrored. */
    normalMatrix(m) {
        const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
        const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
        const D = -(b * i - c * h), E = a * i - c * g, F = -(a * h - b * g);
        const G = b * f - c * e, H = -(a * f - c * d), I = a * e - b * d;
        const det = a * A + b * B + c * C;
        const s = det < 0 ? -1 : 1;
        return {det, n: [s * A, s * B, s * C, s * D, s * E, s * F, s * G, s * H, s * I]};
    },
};

export function polygonArea(points) {
    let a = 0;
    for (let i = 0; i < points.length; i++) {
        const [x0, y0] = points[i], [x1, y1] = points[(i + 1) % points.length];
        a += x0 * y1 - x1 * y0;
    }
    return a / 2;
}

export function pointInPolygon([x, y], pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

export const round3 = x => Math.round(x * 1000) / 1000;
