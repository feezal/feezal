// A small GLB writer for the house: a node tree with extras, meshes of indexed triangles with optional vertex
// colours, quantized (KHR_mesh_quantization) and compressed (EXT_meshopt_compression). three.js's GLTFLoader
// reads it with setMeshoptDecoder(). Written for exactly this data, not a general glTF library.
//
// Quantization: per mesh, positions become unsigned 16-bit integers in the mesh's bounding box, and the mesh
// hangs from a child node whose uniform scale and translation turn them back into metres (uniform, so the
// normals need no correction). Normals are 8-bit normalized, colours 8-bit normalized RGBA (linear).
import {MeshoptEncoder} from 'meshoptimizer';
import {srgbToLinear} from './geom.js';

const GL = {BYTE: 5120, UNSIGNED_BYTE: 5121, UNSIGNED_SHORT: 5123, UNSIGNED_INT: 5125, ARRAY_BUFFER: 34962, ELEMENT_ARRAY_BUFFER: 34963};
const align4 = n => (n + 3) & ~3;

/** The linear 8-bit value of an sRGB colour channel (0..1). */
const lin8 = c => Math.max(0, Math.min(255, Math.round(srgbToLinear(c) * 255)));

/**
 * @param {object} root  {name, extras, translation?, mesh?: {primitives: [{buf: MeshBuf, material, extras?}]}, children?}
 * @param {object} materials  key → {color: [r,g,b] sRGB, opacity, vertexColors, doubleSided, extras}
 * @returns {Promise<{glb: Uint8Array, stats: {triangles, drawCalls, transparentDrawCalls, vertices, meshes, nodes, bytes}}>}
 */
export async function writeGlb(root, materials, {generator = 'feezal house import'} = {}) {
    await MeshoptEncoder.ready;
    const json = {
        asset: {version: '2.0', generator},
        extensionsUsed: ['EXT_meshopt_compression', 'KHR_mesh_quantization'],
        extensionsRequired: ['EXT_meshopt_compression', 'KHR_mesh_quantization'],
        scene: 0,
        scenes: [{nodes: [0]}],
        nodes: [],
        meshes: [],
        materials: [],
        accessors: [],
        bufferViews: [],
        buffers: [],
    };
    const chunks = []; // compressed data for buffer 0
    let binLength = 0;
    let fallbackLength = 0;
    const stats = {triangles: 0, drawCalls: 0, transparentDrawCalls: 0, vertices: 0, meshes: 0, nodes: 0};

    const matIndex = new Map();
    const material = key => {
        if (matIndex.has(key)) return matIndex.get(key);
        const m = materials[key];
        if (!m) throw new Error(`unknown material ${key}`);
        const def = {
            name: key,
            pbrMetallicRoughness: {
                baseColorFactor: [...m.color.map(srgbToLinear), m.opacity ?? 1],
                metallicFactor: 0,
                roughnessFactor: 0.9,
            },
            doubleSided: !!m.doubleSided,
        };
        if ((m.opacity ?? 1) < 0.99) def.alphaMode = 'BLEND';
        if (m.extras) def.extras = m.extras;
        json.materials.push(def);
        matIndex.set(key, json.materials.length - 1);
        return json.materials.length - 1;
    };

    /** Compress one buffer view's bytes and register it. */
    const view = (bytes, count, stride, mode, target) => {
        const compressed = MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode);
        const offset = binLength;
        chunks.push(compressed);
        binLength += compressed.length;
        const pad = align4(binLength) - binLength;
        if (pad) {
            chunks.push(new Uint8Array(pad));
            binLength += pad;
        }
        const bv = {
            buffer: 1,
            byteOffset: fallbackLength,
            byteLength: bytes.length,
            target,
            extensions: {EXT_meshopt_compression: {buffer: 0, byteOffset: offset, byteLength: compressed.length, byteStride: stride, count, mode}},
        };
        if (mode === 'ATTRIBUTES') bv.byteStride = stride;
        fallbackLength += align4(bytes.length);
        json.bufferViews.push(bv);
        return json.bufferViews.length - 1;
    };

    const accessor = def => {
        json.accessors.push(def);
        return json.accessors.length - 1;
    };

    /** Quantize and write one mesh; returns {mesh, translation, scale}. */
    const writeMesh = (name, prims) => {
        // one quantization frame for all primitives of the mesh
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        for (const p of prims) {
            const b = p.buf.bounds();
            for (let k = 0; k < 3; k++) {
                min[k] = Math.min(min[k], b.min[k]);
                max[k] = Math.max(max[k], b.max[k]);
            }
        }
        const extent = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
        const scale = extent / 65535;
        const primitives = [];
        for (const p of prims) {
            const {pos, nrm, col, idx} = p.buf.arrays();
            const n = pos.length / 3;
            // positions: uint16 × 3, padded to 8 bytes per vertex
            const qp = new Uint16Array(n * 4);
            const qmin = [65535, 65535, 65535], qmax = [0, 0, 0];
            for (let i = 0; i < n; i++) {
                for (let k = 0; k < 3; k++) {
                    const q = Math.max(0, Math.min(65535, Math.round((pos[i * 3 + k] - min[k]) / scale)));
                    qp[i * 4 + k] = q;
                    if (q < qmin[k]) qmin[k] = q;
                    if (q > qmax[k]) qmax[k] = q;
                }
            }
            const attributes = {
                POSITION: accessor({bufferView: view(new Uint8Array(qp.buffer), n, 8, 'ATTRIBUTES', GL.ARRAY_BUFFER), componentType: GL.UNSIGNED_SHORT, count: n, type: 'VEC3', min: qmin, max: qmax}),
            };
            // normals: int8 × 3 normalized, padded to 4 bytes
            const qn = new Int8Array(n * 4);
            for (let i = 0; i < n; i++) {
                for (let k = 0; k < 3; k++) qn[i * 4 + k] = Math.max(-127, Math.min(127, Math.round(nrm[i * 3 + k] * 127)));
            }
            attributes.NORMAL = accessor({bufferView: view(new Uint8Array(qn.buffer), n, 4, 'ATTRIBUTES', GL.ARRAY_BUFFER), componentType: GL.BYTE, normalized: true, count: n, type: 'VEC3'});
            if (col) {
                const qc = new Uint8Array(n * 4);
                for (let i = 0; i < n; i++) {
                    qc[i * 4] = lin8(col[i * 3]);
                    qc[i * 4 + 1] = lin8(col[i * 3 + 1]);
                    qc[i * 4 + 2] = lin8(col[i * 3 + 2]);
                    qc[i * 4 + 3] = 255;
                }
                attributes.COLOR_0 = accessor({bufferView: view(qc, n, 4, 'ATTRIBUTES', GL.ARRAY_BUFFER), componentType: GL.UNSIGNED_BYTE, normalized: true, count: n, type: 'VEC4'});
            }
            const wide = n > 65535;
            const qi = wide ? new Uint32Array(idx) : Uint16Array.from(idx);
            const indices = accessor({
                bufferView: view(new Uint8Array(qi.buffer, qi.byteOffset, qi.byteLength), idx.length, wide ? 4 : 2, 'TRIANGLES', GL.ELEMENT_ARRAY_BUFFER),
                componentType: wide ? GL.UNSIGNED_INT : GL.UNSIGNED_SHORT, count: idx.length, type: 'SCALAR',
            });
            const prim = {attributes, indices, material: material(p.material)};
            if (p.extras) prim.extras = p.extras;
            primitives.push(prim);
            stats.triangles += idx.length / 3;
            stats.vertices += n;
            stats.drawCalls++;
            if ((materials[p.material].opacity ?? 1) < 0.99) stats.transparentDrawCalls++;
        }
        json.meshes.push({name, primitives});
        stats.meshes++;
        return {mesh: json.meshes.length - 1, translation: min, scale: [scale, scale, scale]};
    };

    const writeNode = def => {
        const node = {name: def.name};
        const index = json.nodes.length;
        json.nodes.push(node);
        stats.nodes++;
        if (def.extras) node.extras = def.extras;
        if (def.translation) node.translation = def.translation;
        const children = [];
        const prims = (def.mesh?.primitives || []).filter(p => p.buf && p.buf.indexCount);
        if (prims.length) {
            const m = writeMesh(def.name, prims);
            const meshNode = {name: `${def.name}#mesh`, mesh: m.mesh, translation: m.translation, scale: m.scale};
            json.nodes.push(meshNode);
            stats.nodes++;
            children.push(json.nodes.length - 1);
        }
        for (const c of def.children || []) children.push(writeNode(c));
        if (children.length) node.children = children;
        return index;
    };

    writeNode(root);
    json.buffers.push({byteLength: binLength});
    json.buffers.push({byteLength: fallbackLength, extensions: {EXT_meshopt_compression: {fallback: true}}});
    if (!json.meshes.length) {
        delete json.meshes;
        delete json.accessors;
        delete json.bufferViews;
        json.buffers = [{byteLength: Math.max(binLength, 4)}];
    }
    if (!json.materials.length) delete json.materials;

    const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
    const jsonLen = align4(jsonBytes.length);
    const binLen = align4(Math.max(binLength, 4));
    const total = 12 + 8 + jsonLen + 8 + binLen;
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true); // "glTF"
    dv.setUint32(4, 2, true);
    dv.setUint32(8, total, true);
    dv.setUint32(12, jsonLen, true);
    dv.setUint32(16, 0x4e4f534a, true); // "JSON"
    out.set(jsonBytes, 20);
    out.fill(0x20, 20 + jsonBytes.length, 20 + jsonLen);
    const binStart = 20 + jsonLen;
    dv.setUint32(binStart, binLen, true);
    dv.setUint32(binStart + 4, 0x004e4942, true); // "BIN"
    let o = binStart + 8;
    for (const c of chunks) {
        out.set(c, o);
        o += c.length;
    }
    return {glb: out, stats: {...stats, bytes: out.length}};
}

/** Read the JSON chunk of a GLB (for tests and the editor's report). */
export function readGlbJson(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file');
    const len = dv.getUint32(12, true);
    return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + len)));
}
