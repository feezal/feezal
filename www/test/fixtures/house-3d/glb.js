// Small houses in the runtime format, written by hand: a GLB from a node tree with extras and plain meshes. For what
// only a house exported by another program carries (coloured walls, drawn floors, holes, a ground, sloped ceilings) —
// the houses of homes.js come from the .sh3d importer, which writes none of it.

const pad4 = n => (n + 3) & ~3;

/**
 * A GLB from a tree of {name, extras, translation?, mesh?: [{position, normal?, color?, index?, material?}], children?}:
 * plain arrays of metres, normals and linear colours (three or four numbers a vertex). `material` is an index into MATERIALS.
 * A primitive with `uv` and `picture` (an index into `images`: [{bytes, mimeType}]) has a material of its own with that image.
 */
export function makeGlb(root, images = []) {
    const json = {
        asset: {version: '2.0', generator: 'test'}, scene: 0, scenes: [{nodes: [0]}], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [],
        materials: [...MATERIALS],
    };
    const chunks = [];
    let length = 0;
    const accessor = (array, type, more = {}) => {
        const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
        json.bufferViews.push({buffer: 0, byteOffset: length, byteLength: bytes.length});
        chunks.push([length, bytes]);
        length = pad4(length + bytes.length);
        const n = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4}[type];
        json.accessors.push({bufferView: json.bufferViews.length - 1, componentType: array instanceof Uint32Array ? 5125 : 5126, count: array.length / n, type, ...more});
        return json.accessors.length - 1;
    };
    if (images.length) {
        json.images = images.map(({bytes, mimeType}) => {
            json.bufferViews.push({buffer: 0, byteOffset: length, byteLength: bytes.length});
            chunks.push([length, bytes]);
            length = pad4(length + bytes.length);
            return {bufferView: json.bufferViews.length - 1, mimeType};
        });
        json.textures = images.map((_, source) => ({source}));
        json.materials.push(...images.map((_, index) => ({name: `picture:${index}`, pbrMetallicRoughness: {baseColorTexture: {index}, metallicFactor: 0}})));
    }
    const bounds = (p, pick) => [0, 1, 2].map(k => p.reduce((m, v, i) => (i % 3 === k ? pick(m, v) : m), pick === Math.min ? Infinity : -Infinity));
    const add = n => {
        const i = json.nodes.length;
        const node = {name: n.name, ...(n.extras ? {extras: n.extras} : {}), ...(n.translation ? {translation: n.translation} : {})};
        json.nodes.push(node);
        if (n.mesh) {
            json.meshes.push({
                primitives: n.mesh.map(p => ({
                    attributes: {
                        POSITION: accessor(new Float32Array(p.position), 'VEC3', {min: bounds(p.position, Math.min), max: bounds(p.position, Math.max)}),
                        ...(p.normal ? {NORMAL: accessor(new Float32Array(p.normal), 'VEC3')} : {}),
                        ...(p.uv ? {TEXCOORD_0: accessor(new Float32Array(p.uv), 'VEC2')} : {}),
                        ...(p.color ? {COLOR_0: accessor(new Float32Array(p.color), 'VEC3')} : {}),
                    },
                    indices: accessor(new Uint32Array(p.index || p.position.filter((_, k) => k % 3 === 0).map((_, k) => k)), 'SCALAR'),
                    material: p.picture === undefined ? p.material ?? 0 : MATERIALS.length + p.picture,
                })),
            });
            node.mesh = json.meshes.length - 1;
        }
        if (n.children?.length) node.children = n.children.map(add);
        return i;
    };
    add(root);
    json.buffers.push({byteLength: length});
    let text = JSON.stringify(json);
    text = text.padEnd(pad4(new TextEncoder().encode(text).length) - new TextEncoder().encode(text).length + text.length, ' ');
    const head = new TextEncoder().encode(text);
    const out = new Uint8Array(12 + 8 + head.length + 8 + length);
    const dv = new DataView(out.buffer);
    [[0, 0x46546c67], [4, 2], [8, out.length], [12, head.length], [16, 0x4e4f534a], [20 + head.length, length], [24 + head.length, 0x004e4942]].forEach(([at, v]) => dv.setUint32(at, v, true));
    out.set(head, 20);
    for (const [at, bytes] of chunks) out.set(bytes, 28 + head.length + at);
    return out;
}

const MATERIALS = [
    {name: 'wall'}, {name: 'colors', doubleSided: true}, {name: 'glass', alphaMode: 'BLEND', pbrMetallicRoughness: {baseColorFactor: [1, 1, 1, 0.35]}},
];

/** Triangles of one primitive, collected: `quad` takes four corners around, `box` two opposite ones. */
export class Shape {
    constructor() {
        this.position = [];
        this.normal = [];
        this.color = [];
    }

    get count() {
        return this.position.length / 3;
    }

    tri(a, b, c, colour = [1, 1, 1]) {
        const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const l = Math.hypot(...n) || 1;
        for (const p of [a, b, c]) {
            this.position.push(...p);
            this.normal.push(...n.map(v => v / l));
            this.color.push(...colour);
        }
        return this;
    }

    quad(a, b, c, d, colour) {
        return this.tri(a, b, c, colour).tri(a, c, d, colour);
    }

    /** A rectangle in the plan at height y, looking up (or down). */
    plate([x0, z0], [x1, z1], y, colour, up = true) {
        const p = [[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]];
        return this.quad(...(up ? p : p.reverse()), colour);
    }

    box([x0, y0, z0], [x1, y1, z1], colour) {
        this.plate([x0, z0], [x1, z1], y1, colour).plate([x0, z0], [x1, z1], y0, colour, false);
        this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], colour).quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], colour);
        return this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], colour).quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], colour);
    }

    primitive(material, coloured = true) {
        return {position: this.position, normal: this.normal, ...(coloured ? {color: this.color} : {}), material};
    }
}

/** A house's root node around its level nodes. */
export const houseNode = (levels, extras = {}) => ({
    name: 'house',
    extras: {kind: 'house', format: 'feezal-house/1', units: 'm', up: 'Y', source: {app: 'SourHouse3D'}, ...extras},
    children: levels,
});

export const levelNode = (id, elevation, children, extras = {}) => ({
    name: `level:${id}`,
    extras: {kind: 'level', id, name: id, elevation, height: 2.5, floorThickness: 0.25, elevationIndex: 0, visible: true, viewable: true, ...extras},
    children,
});

/** A room node over a rectangle ([x0, z0], [x1, z1]). */
export const roomNode = (id, [x0, z0], [x1, z1], extras = {}) => ({
    name: `room:${id}`,
    extras: {
        kind: 'room', id, name: id, polygon: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], area: (x1 - x0) * (z1 - z0),
        centre: [(x0 + x1) / 2, extras.floorElevation ?? 0, (z0 + z1) / 2], floorElevation: 0, floorVisible: true, ...extras,
    },
});

// as in the files, a mesh hangs from a child "<name>#mesh" of the node that says what it is

/** One of the merged structure nodes (walls, floors, slabs, ceilings). */
export const structureNode = (kind, shape, coloured = true) => ({name: kind, extras: {kind}, children: [{name: `${kind}#mesh`, mesh: [shape.primitive(0, coloured)]}]});

/** A merged node of pieces: [{…extras, build: shape => …}], each piece's vertices recorded in its `ranges`. */
export function piecesNode(kind, pieces) {
    const shape = new Shape();
    const extras = pieces.map(({build, ...p}) => {
        const first = shape.count;
        build(shape);
        return {kind: 'furniture', ...p, ranges: {opaque: [first, shape.count - first]}};
    });
    return {name: kind, extras: {kind, pieces: extras}, children: [{name: `${kind}#mesh`, mesh: [shape.primitive(1)]}]};
}
