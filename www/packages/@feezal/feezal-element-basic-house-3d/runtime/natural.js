// The "natural" look of the 3D house: every room gets a floor of its own — wood, tiles, screed, lawn or paving,
// as chosen in the element's `floors` or guessed from the room's name (floors.js) — and the house stands on a
// soft ground that fades out. All of it is built here from the room polygons of the house file, so a house
// imported long ago gets it too.
//
// Cheap by construction: no extra render pass, no image file. The floors of a level are merged per kind (a handful
// of draw calls for a house), their patterns are small canvases drawn once and shared by every storey, with
// mipmaps, so a floor seen from far away is its plain colour and does not shimmer. On the low tier there is no
// pattern at all: one mesh per level, coloured per room — as many draw calls as the plain floor it replaces.
import {
    BufferGeometry, BufferAttribute, Mesh, CanvasTexture, Color, RepeatWrapping, SRGBColorSpace,
    MeshLambertMaterial, MeshBasicMaterial, DoubleSide,
} from 'three';
import {KIND} from '../format.js';
import {FLOOR_KINDS, roomFloor} from './floors.js';
import {levelRooms, roomTriangles} from './surfaces.js';
import {cutOut, groundHoles} from './ground.js';
import {laying, layTexels} from './laying.js';
import {pointInPolygon} from '../bindings.js';

/** The colours and the light of the look that are not floors (colours in sRGB). */
export const NATURAL = Object.freeze({
    wall: '#f6f2ea',
    wallTop: 0.36, // the top of a wall (seen where a storey is open), as a share of the wall's colour
    wallTopOwn: 0.07, // … and, where the file colours its walls, the lightest a top may be (linear)
    ceiling: '#f6f3ee',
    slab: '#a59d92',
    ground: '#b4bd9f',
    blind: '#b4b7ba', // a lowered blind whose file gives it no colour
    sun: '#fff0d8',
    sky: '#dfeaf8',
    bounce: '#d8d0c4',
    sunIntensity: 2.3,
    skyIntensity: 2.1,
});

const LIFT = 0.004; // m: a floor lying on a larger one (a terrace drawn inside the garden) is this much higher

/** A small repeatable random source: the patterns are the same on every device and in every screenshot. */
function mulberry(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Value noise that repeats after `cells` cells: f(u, v) with u, v in 0..1 → 0..1. */
function tileNoise(cells, rnd) {
    const g = Array.from({length: cells * cells}, rnd);
    const at = (x, y) => g[(((y % cells) + cells) % cells) * cells + (((x % cells) + cells) % cells)];
    const s = t => t * t * (3 - 2 * t);
    return (u, v) => {
        const x = u * cells, y = v * cells;
        const x0 = Math.floor(x), y0 = Math.floor(y);
        const fx = s(x - x0), fy = s(y - y0);
        const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
        const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
        return a + (b - a) * fy;
    };
}

const grey = (v, a = 1) => `rgba(${Math.round(v * 255)},${Math.round(v * 255)},${Math.round(v * 255)},${a})`;
const tone = (v, warm = 0, a = 1) => `rgba(${Math.round(Math.min(1, v + warm) * 255)},${Math.round(Math.min(1, v) * 255)},${Math.round(Math.max(0, Math.min(1, v - warm)) * 255)},${a})`;

/** Planks in `rows` rows along u, two or three to a row, each with its own tone and a few streaks of grain. */
function planks(g, n, rnd, rows, perRow, spread) {
    const h = n / rows;
    for (let r = 0; r < rows; r++) {
        const start = rnd() * n;
        const cuts = [0];
        for (let i = 1; i < perRow; i++) cuts.push((i + (rnd() - 0.5) * 0.5) / perRow);
        cuts.push(1);
        for (let i = 0; i < perRow; i++) {
            const x0 = start + cuts[i] * n, w = (cuts[i + 1] - cuts[i]) * n;
            const fill = tone(1 - spread + rnd() * spread, (rnd() - 0.5) * 0.03);
            const grain = Array.from({length: Math.round(h / 5)}, () => [grey(0.5, 0.05 + rnd() * 0.06), 2 + rnd() * (h - 4), rnd() * 0.6, 0.2 + rnd() * 0.4]);
            // drawn three times: what leaves on the right comes back on the left
            for (const dx of [-n, 0, n]) {
                g.fillStyle = fill;
                g.fillRect(x0 + dx, r * h, w, h);
                for (const [c, y, gx, gw] of grain) {
                    g.fillStyle = c;
                    g.fillRect(x0 + dx + gx * w, r * h + y, gw * w, 1);
                }
                g.fillStyle = grey(0.4, 0.5);
                g.fillRect(x0 + dx, r * h, 1, h);
            }
        }
        g.fillStyle = grey(0.4, 0.5);
        g.fillRect(0, r * h, n, 1);
    }
}

/** k × k square tiles, each with its own tone, and joints. */
function squares(g, n, rnd, k, {spread, warm, joint, width}) {
    const h = n / k;
    for (let r = 0; r < k; r++) {
        for (let c = 0; c < k; c++) {
            g.fillStyle = tone(1 - spread + rnd() * spread, (rnd() - 0.5) * warm);
            g.fillRect(c * h, r * h, h, h);
        }
    }
    g.fillStyle = joint;
    for (let i = 0; i < k; i++) {
        g.fillRect(i * h, 0, width, n);
        g.fillRect(0, i * h, n, width);
    }
}

/** A cloudiness over what is drawn already (multiplied in by drawing translucent darker pixels). */
function mottle(g, n, rnd, cells, strength) {
    const coarse = tileNoise(cells[0], rnd), fine = tileNoise(cells[1], rnd);
    for (let y = 0; y < n; y += 2) {
        for (let x = 0; x < n; x += 2) {
            const v = coarse(x / n, y / n) * 0.6 + fine(x / n, y / n) * 0.4;
            g.fillStyle = grey(0.35, v * strength);
            g.fillRect(x, y, 2, 2);
        }
    }
}

function cloud(g, n, [coarse, fine], colour) {
    for (let y = 0; y < n; y += 2) {
        for (let x = 0; x < n; x += 2) {
            g.fillStyle = colour(coarse(x / n, y / n) * 0.65 + fine(x / n, y / n) * 0.35);
            g.fillRect(x, y, 2, 2);
        }
    }
}

// The patterns multiply the floor's colour: nearly white, darker in the joints, with a small difference from
// plank to plank and stone to stone. [size in px (never more than 256), draw].
const PATTERNS = {
    /** Planks 15 cm wide, 1 to 1.4 m long (one repeat: 2.4 × 1.2 m). */
    wood: [256, (g, n, rnd) => planks(g, n, rnd, 8, 2, 0.12)],
    /** Planks 30 cm wide, about 1.8 m long (one repeat: 3.6 × 1.2 m). */
    planks: [256, (g, n, rnd) => planks(g, n, rnd, 4, 2, 0.08)],
    /** Smooth tiles of 45 cm with a fine joint (one repeat: 0.9 m). */
    tile: [128, (g, n, rnd) => squares(g, n, rnd, 2, {spread: 0.04, warm: 0.012, joint: grey(0.66), width: 1.5})],
    /** Stone tiles of 50 cm: a little rough, each stone its own tone, a wider joint (one repeat: 1 m). */
    stone: [256, (g, n, rnd) => {
        squares(g, n, rnd, 2, {spread: 0.1, warm: 0.03, joint: grey(0.55), width: 3});
        mottle(g, n, rnd, [6, 40], 0.16);
    }],
    /** Screed: a faint cloudiness (one repeat: 2 m). */
    concrete: [128, (g, n, rnd) => cloud(g, n, [tileNoise(4, rnd), tileNoise(16, rnd)], v => tone(0.92 + v * 0.08))],
    /** A lawn: mottled, some patches a little yellower (one repeat: 2.5 m). */
    grass: [128, (g, n, rnd) => cloud(g, n, [tileNoise(5, rnd), tileNoise(32, rnd)], v => tone(0.86 + v * 0.14, (v - 0.5) * 0.05))],
    /** Gravel: pebbles of 2 to 5 cm (one repeat: 1.2 m). */
    gravel: [256, (g, n, rnd) => {
        g.fillStyle = grey(0.72);
        g.fillRect(0, 0, n, n);
        for (let i = 0; i < 1100; i++) {
            const x = rnd() * n, y = rnd() * n, r = 2.5 + rnd() * 3, turn = rnd() * Math.PI;
            g.fillStyle = tone(0.8 + rnd() * 0.2, (rnd() - 0.5) * 0.06);
            for (const dx of [-n, 0, n]) {
                for (const dy of [-n, 0, n]) {
                    if (x + dx < -r || x + dx > n + r || y + dy < -r || y + dy > n + r) continue;
                    g.beginPath();
                    g.ellipse(x + dx, y + dy, r, r * 0.75, turn, 0, Math.PI * 2);
                    g.fill();
                }
            }
        }
    }],
    /** Soil: dark and light clods (one repeat: 2 m). */
    soil: [128, (g, n, rnd) => cloud(g, n, [tileNoise(8, rnd), tileNoise(40, rnd)], v => tone(0.74 + v * 0.26, (v - 0.5) * 0.05))],
    /** Water: wide, faint waves (one repeat: 3 m). */
    water: [128, (g, n, rnd) => cloud(g, n, [tileNoise(4, rnd), tileNoise(11, rnd)], v => tone(0.88 + v * 0.12, (0.5 - v) * 0.03))],
    /** Carpet: a fine pile (one repeat: 0.6 m). */
    carpet: [128, (g, n, rnd) => cloud(g, n, [tileNoise(6, rnd), tileNoise(60, rnd)], v => tone(0.9 + v * 0.1))],
    /** Paving slabs 60 × 30 cm in a running bond (one repeat: 1.2 m). */
    paving: [256, (g, n, rnd) => {
        const rows = 4, h = n / rows, w = n / 2;
        for (let r = 0; r < rows; r++) {
            const off = r % 2 ? w / 2 : 0;
            for (let c = 0; c < 2; c++) {
                const fill = tone(0.91 + rnd() * 0.09, (rnd() - 0.5) * 0.02);
                for (const dx of [-n, 0]) {
                    g.fillStyle = fill;
                    g.fillRect(c * w + off + dx, r * h, w, h);
                    g.fillStyle = grey(0.68);
                    g.fillRect(c * w + off + dx, r * h, 2, h);
                }
            }
            g.fillStyle = grey(0.68);
            g.fillRect(0, r * h, n, 2);
        }
    }],
};

/** The pattern of a floor kind — or a drawn floor's own laying — as a repeating texture. */
function patternTexture(kind, anisotropy, lay = null) {
    const [n, draw] = lay ? [256] : PATTERNS[kind];
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d');
    if (lay) {
        g.putImageData(new ImageData(layTexels(lay.key.split('/')[0], lay, n), n, n), 0, 0);
    } else {
        g.fillStyle = '#fff';
        g.fillRect(0, 0, n, n);
        draw(g, n, mulberry(0x5eed + kind.length * 977 + kind.charCodeAt(0)));
    }
    const t = new CanvasTexture(c);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = anisotropy;
    t.name = `floor:${kind}`;
    if (lay) t.flipY = false; // its first row is where the coordinates begin: a pattern is not mirrored
    return t;
}

/** A point inside a room: its vertex mean where that is inside, else the middle of its first triangle. */
function insidePoint({polygon: poly, holes}, {points, tris: [t]}) {
    let x = 0, z = 0;
    for (const p of poly) [x, z] = [x + p[0] / poly.length, z + p[1] / poly.length];
    if (!t || pointInPolygon([x, z], poly, holes)) return [x, z];
    return [0, 1].map(k => (points[t[0]][k] + points[t[1]][k] + points[t[2]][k]) / 3);
}

/**
 * The floors of one level: [{kind, geometry, lay?}], merged per kind (`patterns`) or all in one geometry of kind 'plain'.
 * Each room: its polygon at the floor's height, its colour per vertex, and texture coordinates in metres over the
 * pattern's size. A floor whose laying the file knows has a pattern of its own (`lay`, laying.js; `kind` is its key).
 *
 * @param {object[]} rooms  the rooms' extras
 * @param {object} [o]  {patterns, floors (parseFloors' result), storeyId, surfaces (roomSurfaces' result: floors that
 *     are cut, and the bits of floor in the doorways)}
 */
export function levelFloors(rooms, {patterns = true, floors = null, storeyId = null, surfaces = null} = {}) {
    const list = rooms.filter(r => Array.isArray(r.polygon) && r.polygon.length >= 3 && r.floorVisible !== false);
    const groups = new Map();
    // planks run along the longer side of the level's rooms — one direction through all of them, as laid
    const xs = list.flatMap(r => r.polygon.map(p => p[0])), zs = list.flatMap(r => r.polygon.map(p => p[1]));
    const lengthwise = Math.max(...zs) - Math.min(...zs) > Math.max(...xs) - Math.min(...xs);
    for (const room of list) {
        const floor = roomFloor(room, floors, storeyId);
        const lay = patterns ? laying(floor.kind, floor.laid) : null;
        const key = lay ? lay.key : patterns ? floor.kind : 'plain';
        if (!groups.has(key)) groups.set(key, {position: [], color: [], uv: [], index: [], lay});
        const out = groups.get(key);
        const whole = roomTriangles(room);
        const pin = insidePoint(room, whole);
        // floors drawn on top of each other (a terrace inside the garden): the smaller one lies on top
        const under = list.filter(o => o !== room && (o.area ?? 0) >= (room.area ?? 0) && (o.floorElevation ?? 0) === (room.floorElevation ?? 0) && pointInPolygon(pin, o.polygon, o.holes)).length;
        const y = (room.floorElevation ?? 0) + under * LIFT;
        const c = new Color(floor.color);
        const [su, sv] = lay ? lay.size : FLOOR_KINDS[floor.kind].size;
        const turn = su !== sv && lengthwise;
        // as drawn: the direction the pieces run in, clockwise on the plan (x to the right, z down)
        const along = floor.laid ? [Math.cos(floor.laid.angle), Math.sin(floor.laid.angle)] : null;
        const add = (x, z) => {
            out.position.push(x, y, z);
            out.color.push(c.r, c.g, c.b);
            if (along) out.uv.push((x * along[0] + z * along[1]) / su, (z * along[0] - x * along[1]) / sv);
            else if (turn) out.uv.push(z / su, x / sv);
            else out.uv.push(x / su, z / sv);
            return out.position.length / 3 - 1;
        };
        const {cut, sill} = surfaces?.get(room.id) || {};
        if (!cut) {
            const {points: poly, tris} = whole;
            const first = out.position.length / 3;
            for (const [x, z] of poly) add(x, z);
            // wound so that the face looks up (the normal says so, and the light believes the winding)
            for (const [i, j, k] of tris) {
                const up = (poly[j][1] - poly[i][1]) * (poly[k][0] - poly[i][0]) - (poly[j][0] - poly[i][0]) * (poly[k][1] - poly[i][1]) > 0;
                if (up) out.index.push(first + i, first + j, first + k);
                else out.index.push(first + i, first + k, first + j);
            }
        }
        // the file's own triangles look up already
        for (const list of [cut, sill]) for (let i = 0; list && i < list.length; i += 3) out.index.push(add(list[i], list[i + 2]));
    }
    return [...groups].map(([kind, a]) => {
        const g = new BufferGeometry();
        const n = a.position.length / 3;
        g.setAttribute('position', new BufferAttribute(new Float32Array(a.position), 3));
        g.setAttribute('normal', new BufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
        g.setAttribute('color', new BufferAttribute(new Float32Array(a.color), 3));
        if (patterns) g.setAttribute('uv', new BufferAttribute(new Float32Array(a.uv), 2));
        g.setIndex(a.index);
        g.computeBoundingSphere();
        g.computeBoundingBox();
        return {kind, geometry: g, ...(a.lay ? {lay: a.lay} : {})};
    });
}

/**
 * The ground: an ellipse around the footprint ([minX, minZ, maxX, maxZ]) at height y, opaque under the house and
 * fading to nothing at its edge (the alpha is in the vertex colours — no texture). `holes`: convex polygons [[x, z] …]
 * left open in it; `reach`: how far the opaque part goes beyond the footprint.
 */
export function groundGeometry([minX, minZ, maxX, maxZ], y, colour, {opacity = 1, holes = [], reach = 1.25} = {}) {
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const hx = (maxX - minX) / 2, hz = (maxZ - minZ) / 2;
    // the footprint's corners lie inside the opaque part; the fade is wider around a larger house
    const margin = Math.max(2, Math.min(hx, hz) * 0.9);
    const inner = [hx * reach, hz * reach];
    const RINGS = [0, 0.2, 0.4, 0.6, 0.8, 1], SEG = 48;
    const position = [cx, y, cz], color = [colour.r, colour.g, colour.b, opacity], index = [];
    RINGS.forEach((t, ri) => {
        const alpha = opacity * (1 - t * t * (3 - 2 * t));
        for (let s = 0; s < SEG; s++) {
            const a = (s / SEG) * Math.PI * 2;
            position.push(cx + Math.cos(a) * (inner[0] + margin * t), y, cz + Math.sin(a) * (inner[1] + margin * t));
            color.push(colour.r, colour.g, colour.b, alpha);
            const i = 1 + ri * SEG + s, j = 1 + ri * SEG + ((s + 1) % SEG);
            if (ri === 0) index.push(0, j, i);
            else index.push(i - SEG, j - SEG, j, i - SEG, j, i);
        }
    });
    if (holes.length) {
        // the opaque part in one piece (it is convex), then the rings
        const at = i => [position[i * 3], position[i * 3 + 2], color[i * 4 + 3]];
        const polys = [Array.from({length: SEG}, (_, s) => at(SEG - s))];
        for (let i = SEG * 3; i < index.length; i += 3) polys.push([at(index[i]), at(index[i + 1]), at(index[i + 2])]);
        position.length = color.length = index.length = 0;
        const cut = cutOut(polys, holes);
        // The opaque part lies there twice, 10 cm apart: where the pieces of the upper one meet, a pixel may be missed,
        // and along a cellar's walls one looks a little under its edge.
        const under = cut.filter(poly => poly.every(p => p[2] > opacity - 1e-6));
        for (const [poly, h] of [...under.map(p => [p, y - 0.1]), ...cut.map(p => [p, y])]) {
            const first = position.length / 3;
            for (const [x, z, alpha] of poly) {
                position.push(x, h, z);
                color.push(colour.r, colour.g, colour.b, alpha);
            }
            for (let i = 1; i + 1 < poly.length; i++) index.push(first, first + i, first + i + 1);
        }
    }
    const g = new BufferGeometry();
    const n = position.length / 3;
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(color), 4));
    g.setIndex(index);
    g.computeBoundingSphere();
    return g;
}

/** The floors and the ground of a loaded house, for a HouseView in the natural look. */
export class NaturalLook {
    /** @param {import('./house-view.js').HouseView} view  a view with a house loaded */
    constructor(view) {
        this.view = view;
        this.floors = []; // the records added to view.info.meshes
        this.hidden = []; // the plain floor meshes replaced
        this.ground = null;
        this._textures = new Map();
        this._layings = new Map(); // key → a drawn floor's own laying
        this.patterns = null;
        this.builds = 0; // how often the floors were built (tests)
    }

    /** The pattern of a floor kind (made once, shared by all storeys), or null where the tier draws none. */
    texture(kind) {
        const lay = this._layings.get(kind);
        if (!this.patterns || (!lay && !PATTERNS[kind])) return null;
        if (!this._textures.has(kind)) {
            const max = this.view.renderer.capabilities.getMaxAnisotropy?.() || 1;
            this._textures.set(kind, patternTexture(kind, Math.min(4, max), lay));
        }
        return this._textures.get(kind);
    }

    /** Build the floors and the ground, unless they stand already as asked (`patterns`: the tier draws them). */
    build({patterns, floors}) {
        if (this.patterns !== patterns) {
            this.clear();
            this.patterns = patterns;
            this._buildGround(patterns);
            this._floorsKey = null;
        }
        const key = JSON.stringify(floors || null);
        if (key !== this._floorsKey) {
            this._floorsKey = key;
            this._buildFloors(floors);
        }
    }

    _buildFloors(floors) {
        this._clearFloors();
        this.builds++;
        const {info, root} = this.view;
        root.traverse(node => {
            const ud = node.userData || {};
            if (ud.kind !== KIND.level) return;
            const storey = info.storeys.findIndex(s => s.levels.includes(ud.id));
            if (storey < 0) return;
            // a lawn or a deck is there as a piece: a floor only where one was chosen for it
            const rooms = levelRooms(node).filter(r => !r.drawn || floors?.rooms?.[r.room.id]).map(r => r.room);
            const built = levelFloors(rooms, {patterns: this.patterns, floors, storeyId: info.storeys[storey].id, surfaces: info.surfaces});
            if (!built.length) return;
            for (const {kind, geometry, lay} of built) {
                if (lay) this._layings.set(kind, lay);
                const mesh = new Mesh(geometry);
                mesh.name = `natural-floor:${kind}`;
                node.add(mesh);
                const rec = {mesh, level: ud.id, role: `floor:${kind}`, kind: KIND.floors, storey, natural: true};
                info.meshes.push(rec);
                this.floors.push(rec);
            }
            // the level's own floor is the same polygons in one colour: replaced
            for (const m of info.meshes) {
                if (m.level === ud.id && m.role === 'floor' && m.mesh.visible) {
                    m.mesh.visible = false;
                    this.hidden.push(m.mesh);
                }
            }
        });
    }

    /** The garden was switched on or off: a ground with holes for its ponds is built anew. */
    syncGround() {
        if (!this.ground?.userData.solid || this.ground.userData.outdoor === this._outdoorShown()) return;
        const {receiveShadow} = this.ground;
        this._clearGround();
        this._buildGround(this.patterns);
        this.ground.receiveShadow = receiveShadow;
    }

    _outdoorShown() {
        const {furniture, outdoor} = this.view.opts;
        return !!furniture && !!outdoor;
    }

    _buildGround(patterns) {
        const {info, root} = this.view;
        // Where the file says where the ground is: there, in its colour, solid — one does not look through it at the
        // cellar — and open where something is dug into it.
        const own = info.house?.ground;
        const solid = Number.isFinite(own?.elevation);
        const b = info.all;
        if (b.isEmpty()) return;
        const outdoor = this._outdoorShown();
        const foot = [b.min.x, b.min.z, b.max.x, b.max.z];
        const g = solid
            ? groundGeometry(foot, own.elevation - 0.01, new Color(/^#[0-9a-f]{6}$/i.test(own.color) ? own.color : NATURAL.ground), {holes: groundHoles(info, root, own.elevation, {outdoor}), reach: 1.45})
            : groundGeometry(foot, b.min.y - 0.01, new Color(NATURAL.ground), {opacity: 0.75});
        // where the sun can cast shadows the ground takes them; on the low tier it needs no light at all
        const Mat = patterns ? MeshLambertMaterial : MeshBasicMaterial;
        const material = new Mat({color: 0xffffff, vertexColors: true, transparent: true, depthWrite: solid, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1});
        const mesh = new Mesh(g, material);
        mesh.name = 'natural-ground';
        mesh.userData = {solid, outdoor};
        mesh.renderOrder = -1; // before the glass and the state layer's overlays
        root.add(mesh);
        this.ground = mesh;
    }

    _clearFloors() {
        const {info} = this.view;
        for (const rec of this.floors) {
            rec.mesh.removeFromParent();
            rec.mesh.geometry.dispose();
        }
        if (info) info.meshes = info.meshes.filter(m => !m.natural);
        this.floors = [];
        for (const mesh of this.hidden) mesh.visible = true;
        this.hidden = [];
    }

    _clearGround() {
        if (!this.ground) return;
        this.ground.removeFromParent();
        this.ground.geometry.dispose();
        this.ground.material.dispose();
        this.ground = null;
    }

    /** Take the floors and the ground away again; the level's plain floors come back. */
    clear() {
        this._clearFloors();
        this._clearGround();
        for (const t of this._textures.values()) t.dispose();
        this._textures.clear();
        this.patterns = null;
        this._floorsKey = null;
    }

    dispose() {
        this.clear();
    }
}
