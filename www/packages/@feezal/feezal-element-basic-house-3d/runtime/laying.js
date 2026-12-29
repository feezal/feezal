// How a drawn floor is laid: planks or tiles of a given size in a given pattern, as one repeat of a texture. Without
// three.js and without a canvas, so it can be tested. A layout says for a place in the repeat which piece lies there and
// how far it is to the joint; `layTexels` paints it.
//
// The names of the patterns are those of the house file (`floor.pattern`); one that is not known is laid as planks in
// rows with their ends apart (wood), or as a straight grid (tiles, stone, paving).

const BOARDS = {plank: 'plank', deck: 'plank', strip: 'plank', wild: 'plank', english: 'half', half: 'half', herringbone: 'herringbone', chevron: 'chevron', basket: 'basket', mosaic: 'basket'};
const TILES = {straight: 'straight', half: 'half', third: 'third', wild: 'plank', diagonal: 'diagonal', herringbone: 'herringbone', basket: 'basket'};
/** The kinds that are laid, with the size of a piece [length, width] in metres where the file gives none. */
const LAID = {
    wood: {names: BOARDS, other: 'plank', size: [1.2, 0.15]},
    planks: {names: BOARDS, other: 'plank', size: [1.8, 0.3]},
    tile: {names: TILES, other: 'straight', size: [0.45, 0.45]},
    stone: {names: TILES, other: 'straight', size: [0.5, 0.5]},
    paving: {names: TILES, other: 'straight', size: [0.6, 0.3]},
};

const mod = (a, n) => ((a % n) + n) % n;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** A number 0..1 from two integers, always the same. */
function hash(a, b = 0) {
    let h = Math.imul(a + 0x9e37, 0x85ebca6b) ^ Math.imul(b + 0x79b9, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// Every layout: {size: [mx, my] metres of one repeat, find(x, y) → {id, u, v, d}} — the piece, the place along and across
// it, and the distance to its nearest edge.

/** Rows of pieces along x; `shift(row)` is where a row starts, in pieces. */
function rows(l, w, nx, ny, shift) {
    return {
        size: [nx * l, ny * w],
        find(x, y) {
            const r = clamp(Math.floor(y / w), 0, ny - 1);
            const at = x / l - shift(r), c = Math.floor(at);
            const u = (at - c) * l, v = y - r * w;
            return {id: r * nx + mod(c, nx), u, v, d: Math.min(u, l - u, v, w - v)};
        },
    };
}

/** Squares standing on their corners. */
function diagonal(l) {
    const D = l * Math.SQRT2, k = clamp(Math.round(1.2 / D), 1, 4);
    return {
        size: [k * D, k * D],
        find(x, y) {
            const a = (x + y) / D, b = (y - x) / D, i = Math.floor(a), j = Math.floor(b);
            const u = (a - i) * l, v = (b - j) * l;
            return {id: mod(i + j, 2 * k) * 2 * k + mod(i - j, 2 * k), u, v, d: Math.min(u, l - u, v, l - v)};
        },
    };
}

/** Herringbone, the zigzag along x: the pieces at 45°, their length a whole number of widths. */
function herringbone(l, w) {
    const n = clamp(Math.round(l / w), 2, 12), step = w * Math.SQRT2;
    const kx = n * step < 0.7 ? 2 : 1, ky = clamp(Math.round((kx * n * step) / step), 4, 12);
    return {
        size: [kx * n * step, ky * step],
        find(x, y) {
            // in widths, turned by 45°: a step down the sheet is (1, 1), one across is (n, −n)
            const a = (x + y) / Math.SQRT2 / w, b = (y - x) / Math.SQRT2 / w;
            const ia = Math.floor(a), ib = Math.floor(b), r = mod(ia - ib, 2 * n);
            const lying = r < n;
            const i = lying ? ia - r : ia, j = lying ? ib : ib - (2 * n - 1 - r);
            const u = (lying ? a - i : b - j) * w, v = (lying ? b - j : a - i) * w;
            return {
                id: (mod(i - j, 2 * n * kx) * 2 * ky + mod(i + j, 2 * ky)) * 2 + (lying ? 0 : 1),
                u, v, d: Math.min(u, n * w - u, v, w - v),
            };
        },
    };
}

/** Chevron: pieces cut at 45° that meet in straight lines down the sheet. */
function chevron(l, w) {
    const col = l / Math.SQRT2, step = w * Math.SQRT2, kx = col < 0.35 ? 2 : 1, ny = clamp(Math.round((2 * kx * col) / step), 4, 12);
    return {
        size: [2 * kx * col, ny * step],
        find(x, y) {
            const i = clamp(Math.floor(x / col), 0, 2 * kx - 1), a = x - i * col;
            const s = i % 2 ? y - (col - a) : y - a, k = Math.floor(s / step);
            const v = (s - k * step) / Math.SQRT2;
            return {id: i * ny + mod(k, ny), u: a * Math.SQRT2, v, d: Math.min(v, w - v, a, col - a)};
        },
    };
}

/** Squares of pieces side by side, lying and standing by turns. */
function basket(l, w) {
    const n = clamp(Math.round(l / w), 1, 12), side = n * w, k = 2 * clamp(Math.round(0.6 / side), 1, 3);
    return {
        size: [k * side, k * side],
        find(x, y) {
            const i = clamp(Math.floor(x / side), 0, k - 1), j = clamp(Math.floor(y / side), 0, k - 1);
            const p = x - i * side, q = y - j * side, lying = (i + j) % 2 === 0;
            const u = lying ? p : q, across = lying ? q : p, c = clamp(Math.floor(across / w), 0, n - 1), v = across - c * w;
            return {id: (j * k + i) * n + c, u, v, d: Math.min(u, side - u, v, w - v)};
        },
    };
}

const PATTERNS = {
    // the ends of neighbouring rows a third to two thirds of a piece apart
    plank(l, w, tiles) {
        const ny = clamp(Math.round((tiles ? 1.2 : 1.6) / w), 4, 12), starts = [0];
        for (let r = 1; r < ny; r++) starts.push(starts[r - 1] + 0.33 + 0.34 * hash(r, 7));
        return rows(l, w, tiles ? clamp(Math.round(1.2 / l), 2, 6) : 2, ny, r => starts[r]);
    },
    straight: (l, w) => rows(l, w, clamp(Math.round(1.2 / l), 2, 8), clamp(Math.round(1.2 / w), 2, 8), () => 0),
    half: (l, w) => rows(l, w, clamp(Math.round(1.2 / l), 2, 8), 2 * clamp(Math.round(0.8 / w), 1, 4), r => (r % 2) / 2),
    third: (l, w) => rows(l, w, clamp(Math.round(1.2 / l), 2, 8), 3 * clamp(Math.round(0.4 / w), 1, 3), r => (r % 3) / 3),
    diagonal,
    herringbone,
    chevron,
    basket,
};

/**
 * The laying of a drawn floor: {key, size: [mx, my] of one repeat in metres, find}, or null where the kind has a pattern
 * of its own that nothing is said about (a lawn, screed; or a floor without a size and a pattern).
 * @param {string} kind  a floor kind
 * @param {{size?: number[], pattern?: string}} [laid]  as the house file has it: `size` = [length, width] of one piece
 */
export function laying(kind, laid) {
    const k = LAID[kind];
    const given = Array.isArray(laid?.size) && laid.size.length === 2 && laid.size.every(v => Number.isFinite(v) && v > 0);
    if (!k || (!given && !laid?.pattern)) return null;
    const pattern = Object.hasOwn(k.names, laid.pattern ?? '') ? k.names[laid.pattern] : k.other;
    let [l, w] = (given ? laid.size : k.size).map(v => clamp(v, 0.02, 6));
    if (w > l && pattern !== 'straight') [l, w] = [w, l];
    const mm = v => Math.round(v * 1000);
    return {key: `${kind}/${pattern}/${mm(l)}x${mm(w)}`, wood: k.names === BOARDS, ...PATTERNS[pattern](l, w, k.names === TILES)};
}

// tone from piece to piece, warmth, the joint's width in metres and how much of the light it takes
const FACE = {
    wood: {spread: 0.14, warm: 0.03, joint: 0.002, dark: 0.45, grain: 0.07},
    planks: {spread: 0.1, warm: 0.03, joint: 0.003, dark: 0.45, grain: 0.06},
    tile: {spread: 0.04, warm: 0.012, joint: 0.004, dark: 0.34, grain: 0},
    stone: {spread: 0.1, warm: 0.03, joint: 0.006, dark: 0.42, grain: 0.05},
    paving: {spread: 0.09, warm: 0.02, joint: 0.008, dark: 0.36, grain: 0.04},
};

/**
 * One repeat of a laying as n × n RGBA texels, the first row at y = 0. They multiply the floor's colour, like the
 * other patterns: nearly white, darker in the joints.
 */
export function layTexels(kind, lay, n) {
    const out = new Uint8ClampedArray(n * n * 4);
    const [mx, my] = lay.size, face = FACE[kind], px = Math.max(mx, my) / n;
    // never thinner than a texel, or it would break up
    const joint = Math.max(face.joint, px) / 2;
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
            const c = lay.find(((i + 0.5) / n) * mx, ((j + 0.5) / n) * my);
            let t = 1 - face.spread * hash(c.id, 1);
            // grain runs along a board; stone is a little uneven all over
            if (face.grain) t -= face.grain * hash(c.id * 131 + Math.floor(c.v / 0.012), Math.floor(c.u / (lay.wood ? 0.35 : 0.012) + hash(c.id, 3)));
            const warm = (hash(c.id, 2) - 0.5) * face.warm;
            t *= 1 - face.dark * clamp((joint - c.d) / px + 0.5, 0, 1);
            const o = (j * n + i) * 4;
            out[o] = Math.min(1, t * (1 + warm)) * 255;
            out[o + 1] = t * 255;
            out[o + 2] = Math.min(1, t * (1 - warm)) * 255;
            out[o + 3] = 255;
        }
    }
    return out;
}
