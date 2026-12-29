// A room with pictures on its walls, by hand: the form format.js describes under "Pictures". Each picture hangs in a frame
// (coloured vertices) and is a primitive of its own; beside the first one hangs a plate in the same colour as vertices.
import {makeGlb, houseNode, levelNode, roomNode, structureNode, Shape} from './glb.js';

const CRC = Array.from({length: 256}, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
});
const crc = bytes => ~bytes.reduce((c, b) => CRC[(c ^ b) & 255] ^ (c >>> 8), ~0) >>> 0;

/** A PNG (8-bit RGB, not compressed) from colour = (x, y) → [r, g, b], 0…255. */
export function png(width, height, colour) {
    const raw = [];
    for (let y = 0; y < height; y++) {
        raw.push(0);
        for (let x = 0; x < width; x++) raw.push(...colour(x, y));
    }
    const u32 = n => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    const blocks = [0x78, 0x01];
    for (let i = 0; i < raw.length; i += 65535) {
        const part = raw.slice(i, i + 65535), n = part.length;
        blocks.push(i + 65535 >= raw.length ? 1 : 0, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255);
        for (const v of part) blocks.push(v);
    }
    let a = 1, b = 0;
    for (const v of raw) b = (b + (a = (a + v) % 65521)) % 65521;
    blocks.push(...u32(((b << 16) | a) >>> 0));
    const chunk = (type, data) => {
        const body = new Uint8Array([...[...type].map(c => c.charCodeAt(0)), ...data]);
        return [...u32(data.length), ...body, ...u32(crc(body))];
    };
    return {
        mimeType: 'image/png',
        bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...chunk('IHDR', [...u32(width), ...u32(height), 8, 2, 0, 0, 0]), ...chunk('IDAT', blocks), ...chunk('IEND', [])]),
    };
}

/** The corners of a picture, sRGB: upper left, upper right, lower left, lower right. */
export const QUARTERS = Object.freeze([[200, 40, 40], [40, 160, 60], [40, 70, 200], [220, 200, 60]]);
export const quarters = (w = 64, h = 32) => png(w, h, (x, y) => QUARTERS[(y < h / 2 ? 0 : 2) + (x < w / 2 ? 0 : 1)]);
export const plain = colour => png(8, 8, () => colour);
/** One colour, and the same as a linear vertex colour. */
export const PLAIN = Object.freeze([188, 90, 60]);
const linear = PLAIN.map(c => ((c / 255 + 0.055) / 1.055) ** 2.4);

/** Where the picture k hangs on the north wall: its lower left corner; each is 1 m wide and 0.5 m high. */
export const at = k => [0.5 + (k % 5) * 1.5, k < 5 ? 1.5 : 0.6];
export const FRONT = 0.34; // z of the pictures
/** The plate in vertex colours: the middle of its front. */
export const PLATE = Object.freeze([2.5, 0.4, FRONT]);

/**
 * @param {Array<{mimeType, bytes}>} images  one picture each, side by side on the wall of an 8 × 6 m room
 * @param {object} [o]  `level`: more nodes for the level; `hang`: [[image, place], …] instead of one place per image;
 *   `more`: further extras of the pieces, in the order they hang
 */
export function pictureHouse(images, {level = [], hang = images.map((_, k) => [k, k]), more = []} = {}) {
    const frames = new Shape();
    const pieces = [], byImage = new Map();
    for (const [image, place] of hang) {
        const [x, y] = at(place);
        const first = frames.count;
        frames.box([x - 0.05, y - 0.05, 0.3], [x + 1.05, y + 0.55, FRONT - 0.01], [0.1, 0.1, 0.1]);
        let p = byImage.get(image);
        if (!p) byImage.set(image, (p = {shape: new Shape(), uv: [], primitive: byImage.size + 1}));
        const from = p.shape.count;
        // seen from the south: left is west; (0, 0) of the image is its upper left corner
        p.shape.quad([x, y, FRONT], [x + 1, y, FRONT], [x + 1, y + 0.5, FRONT], [x, y + 0.5, FRONT]);
        p.uv.push(0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0);
        pieces.push({
            kind: 'furniture', id: `picture-${place}`, name: 'Picture', room: 'hall', position: [x + 0.5, y, 0.32], size: [1.1, 0.6, 0.04], angle: 0,
            ranges: {opaque: [first, frames.count - first], textured: [[p.primitive, from, 6]]}, ...more[pieces.length],
        });
    }
    const first = frames.count, [x, y] = PLATE;
    frames.quad([x - 0.5, y - 0.2, FRONT], [x + 0.5, y - 0.2, FRONT], [x + 0.5, y + 0.2, FRONT], [x - 0.5, y + 0.2, FRONT], linear);
    pieces.push({kind: 'furniture', id: 'plate', name: 'Plate', room: 'hall', position: [x, y, FRONT], size: [1, 0.4, 0.01], angle: 0, ranges: {opaque: [first, 6]}});
    const walls = new Shape().box([0, 0, 0], [8, 2.5, 0.3]).box([0, 0, 5.7], [8, 2.5, 6]).box([0, 0, 0.3], [0.3, 2.5, 5.7]).box([7.7, 0, 0.3], [8, 2.5, 5.7]);
    const mesh = [frames.primitive(1), ...[...byImage].map(([picture, p]) => ({position: p.shape.position, normal: p.shape.normal, uv: p.uv, picture}))];
    return makeGlb(houseNode([levelNode('ground', 0, [
        structureNode('walls', walls),
        structureNode('floors', new Shape().plate([0.3, 0.3], [7.7, 5.7], 0)),
        roomNode('hall', [0.3, 0.3], [7.7, 5.7]),
        {name: 'furniture', extras: {kind: 'furniture', pieces}, children: [{name: 'furniture#mesh', mesh}]},
        ...level,
    ])]), images);
}

/** A door leaf (hinge at the origin of its node) with the image 0 on it, for `level`. */
export function pictureDoor() {
    const uv = [0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0];
    const leaf = new Shape().box([0, 0, -0.02], [1, 2, 0.02], [0.8, 0.8, 0.8]);
    const s = new Shape().quad([0.2, 1, 0.03], [0.8, 1, 0.03], [0.8, 1.6, 0.03], [0.2, 1.6, 0.03]);
    return {
        name: 'door:Door', extras: {kind: 'door', id: 'door', name: 'Door', level: 'ground', room: 'hall', position: [6, 0, 3], size: [1, 2, 0.1], angle: 0, sashes: []},
        children: [{
            name: 'leaf:hinge_1', extras: {kind: 'leaf', type: 'hinge', index: 1, piece: 'door', turn: 1.5, side: 1}, translation: [5.5, 0, 3],
            children: [{name: 'leaf:hinge_1#mesh', mesh: [leaf.primitive(1), {position: s.position, normal: s.normal, uv, picture: 0}]}],
        }],
    };
}
