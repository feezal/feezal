// The showcase house: an invented two-storey family house with a roof with solar panels, a stair, furnished rooms, a
// terrace, a patio, a drive with a car at its charger and a garden. build.mjs turns it into the GLB the 3D house
// element shows and into a .sourhouse file.
//
// Adapted from dev/feezal-demo.ts of SourHouse3D (https://github.com/feezal/SourHouse3D, AGPL-3.0-only), the script
// that builds feezal's demo house: the plan and the furnishing are its, the garden, the drive, the patio and a few
// lamps are added, and nothing is thinned as hard. It runs inside a checkout of SourHouse3D (see ../README.md), whose
// catalogue generates every model; nothing here is a file of a real home.
import {itemType, resolveParams} from '../src/catalog/index.ts';
import {onRoof} from '../src/geom/on-roof.ts';
import {openingDefaults} from '../src/geom/openings.ts';
import {reconcileRooms} from '../src/geom/rooms.ts';
import {roofPreset} from '../src/geom/roof.ts';
import {pointInPolygon, r4} from '../src/geom/vec.ts';
import {emptyHome} from '../src/model/doc.ts';
import type {Finish, HomeDoc, Id, Item, Opening, OpeningType, Pt, Shutter, Wall} from '../src/model/types.ts';

/** Where the garden's level goes in the file: as in the house of before, at the height of the ground floor. */
export const GARDEN = {id: 'garden', name: 'Garden', beside: 'ground'} as const;
/** Triangles for furniture and garden: enough for the cars, trees and furniture to keep their shape. */
export const BUDGET = 180_000;
/** and what doors, windows and stairs may differ from their shape */
export const COARSE = 0.002;

const HEIGHT = 2.5, UPPER = 2.62, GROUND = -0.15;

// ---- finishes ---------------------------------------------------------------------------------------------------------

const paint = (color: string): Finish => ({material: 'paint', color});
const fabric = (color: string): Finish => ({material: 'fabric', color});
const matt = (color: string): Finish => ({material: 'lacquer', color, params: {gloss: 'matt'}});
const OAK: Finish = {material: 'wood', params: {species: 'oak'}};
const WHITE = paint('#f4f1ea'), ANTHRACITE = '#3d4246', SKY = '#a9bfc9', CLAY = '#c08a6c';
const PLASTER: Finish = {material: 'plaster', color: '#f3efe6'};
const PARQUET: Finish = {material: 'parquet', params: {species: 'oak', pattern: 'herringbone', width: 0.12, length: 0.6}};
const PLANKS: Finish = {material: 'parquet', params: {species: 'ash', pattern: 'plank', width: 0.2, length: 2.2}};
const TILES: Finish = {material: 'tiles-porcelain', color: '#b9b2a6', params: {width: 0.6, height: 0.6}};
const BATH: Finish = {material: 'tiles-porcelain', color: '#9fa9a8', params: {width: 0.6, height: 0.3}};
const SLABS: Finish = {material: 'paving-slabs', color: '#a9a69f', params: {width: 0.8, height: 0.4, bond: 'third'}};
const ROLLER: Shutter = {kind: 'roller', color: '#6d7276'};

// ---- small hands ------------------------------------------------------------------------------------------------------

type More = Partial<Omit<Item, 'id' | 'levelId' | 'type' | 'x' | 'y' | 'rotation'>>;
/** the wall something stands at, by where it is on the plan; what stands there looks into the room */
const LOOKS = {north: 0, east: 90, south: 180, west: 270} as const;

class Storey {
    readonly d: HomeDoc;
    readonly id: Id;
    #seed = 0;
    constructor(d: HomeDoc, id: Id) {
        this.d = d;
        this.id = id;
    }
    wall(id: Id, a: [number, number], b: [number, number], thickness: number, more: Partial<Wall> = {}): void {
        this.d.walls[id] = {id, levelId: this.id, a: {x: a[0], y: a[1]}, b: {x: b[0], y: b[1]}, thickness, ...more};
    }
    /** `at`: its place along the plan, x on a wall that runs across and y on one that runs down */
    opening(id: Id, name: string, type: OpeningType, wall: Id, at: number, more: Partial<Opening> = {}): void {
        const w = this.d.walls[wall]!, across = Math.abs(w.b.x - w.a.x) > Math.abs(w.b.y - w.a.y), from = across ? w.a.x : w.a.y;
        // they open to the side they opened to: the right one of their wall, which is the inside of an outer wall
        this.d.openings[id] = {id, name, wallId: wall, ...openingDefaults(type), pos: r4(Math.abs(at - from)), flipSide: true, ...more};
    }
    window(id: Id, name: string, wall: Id, at: number, more: Partial<Opening> = {}): void {
        this.opening(id, name, 'window', wall, at, {width: 1.2, height: 1.3, sill: 0.9, sashes: 1, frameColor: ANTHRACITE, shutter: {...ROLLER}, ...more});
    }
    /** Its name is given: the file is English whatever language the program speaks when it is opened. */
    put(id: Id, type: string, x: number, y: number, rotation = 0, more: More = {}): void {
        const def = itemType(type);
        if (!def) throw new Error(`feezal-demo: no ${type} in the catalogue`);
        if (this.d.items[id]) throw new Error(`feezal-demo: ${id} is there twice`);
        const h = more.h ?? def.size.h, seed: Record<string, number> = def.params?.some(p => p.id === 'seed') ? {seed: ++this.#seed} : {}, params: Record<string, number | string | boolean> = {...seed, ...more.params};
        this.d.items[id] = {
            id, name: def.name.en, levelId: this.id, type, x: r4(x), y: r4(y), rotation, elevation: r4(def.elevation ?? (def.mount === 'ceiling' ? HEIGHT - h : 0)),
            ...def.size, ...more, ...(Object.keys(params).length ? {params} : {}), ...(id.startsWith('lamp-') ? {light: {on: false}} : {}),
        };
    }
    /** with its back at a wall: `face` is where the wall's surface is, `along` where the middle of the piece is */
    at(side: keyof typeof LOOKS, face: number, along: number, id: Id, type: string, more: More = {}): void {
        const d = (more.d ?? itemType(type)?.size.d ?? 0) / 2, off = side === 'north' || side === 'west' ? d : -d;
        if (side === 'north' || side === 'south') this.put(id, type, along, face + off, LOOKS[side], more);
        else this.put(id, type, face + off, along, LOOKS[side], more);
    }
    paint(wall: Id, side: 'finishLeft' | 'finishRight', finish: Finish): void {
        this.d.walls[wall]![side] = finish;
    }
}
const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [{x: x0, y: y0}, {x: x1, y: y0}, {x: x1, y: y1}, {x: x0, y: y1}];

// ---- the house --------------------------------------------------------------------------------------------------------

export function showcaseHouse(): HomeDoc {
    const d = emptyHome('Showcase house');
    // always the same file: no id of it comes from chance
    d.id = 'feezal-showcase-house';
    // a public reference point, as before: Greenwich
    d.site = {north: 0, latitude: 51.4803, longitude: 0, ground: {material: 'grass'}, groundElevation: GROUND};
    d.levels = [
        {id: 'ground', name: 'Ground floor', elevation: 0, height: HEIGHT, slab: 0.12},
        {id: 'upper', name: 'Upper floor', elevation: UPPER, height: HEIGHT, slab: 0.12},
    ];
    const g = new Storey(d, 'ground'), u = new Storey(d, 'upper');
    plan(g, u);
    rooms(d);
    roof(d);
    stair(d);
    living(g);
    kitchen(g);
    hall(g);
    office(g);
    bedroom(u);
    kids(u);
    guest(u);
    bathroom(u);
    garden(g);
    return d;
}

/**
 * Outer walls 10 × 8 m as they were. Two partitions moved so that a stair has room, and doors with them: the one between hall and WC from x 4 to 4.75
 * (a narrow guest WC is still 1.15 m), the one between guest room and landing from x 3 to 2.75. The stair lies between these lines.
 */
function plan(g: Storey, u: Storey): void {
    for (const [s, k] of [[g, 'wg'], [u, 'wu']] as const) {
        const ring = [[0, 0], [10, 0], [10, 8], [0, 8]] as [number, number][];
        ring.forEach((p, i) => s.wall(`${k}-${i}`, p, ring[(i + 1) % 4]!, 0.2, {finishLeft: PLASTER, finishRight: WHITE}));
    }
    const inner = {finishLeft: WHITE, finishRight: WHITE};
    g.wall('wgi1-0', [6, 0], [6, 8], 0.1, inner);
    g.wall('wgi2-0', [0, 5], [10, 5], 0.1, inner);
    g.wall('wgi3-0', [4.75, 5], [4.75, 8], 0.1, inner);
    u.wall('wui1-0', [5, 0], [5, 4.5], 0.1, inner);
    u.wall('wui2-0', [0, 4.5], [10, 4.5], 0.1, inner);
    u.wall('wui3-0', [2.75, 4.5], [2.75, 8], 0.1, inner);
    u.wall('wui4-0', [7, 4.5], [7, 8], 0.1, inner);
    u.paint('wui1-0', 'finishLeft', paint(SKY));

    const door = {width: 0.9, height: 2.1, sashes: 1, flipHinge: true, leafColor: '#f2f0ea', frameColor: '#f2f0ea', handleColor: ANTHRACITE};
    g.opening('door-front', 'Front door', 'door-front', 'wg-2', 2, {width: 1, height: 2.1, sashes: 1, frameColor: ANTHRACITE, leafColor: '#4f6a66'});
    g.opening('door-living', 'Living room door', 'door-glass', 'wgi2-0', 2, door);
    g.opening('door-wc', 'WC door', 'door', 'wgi3-0', 5.55, {...door, width: 0.8});
    g.opening('door-kitchen', 'Kitchen door', 'door-glass', 'wgi1-0', 2.5, door);
    g.opening('door-office', 'Office door', 'door', 'wgi2-0', 8, door);
    g.opening('door-terrace', 'Terrace door', 'door-glass', 'wg-3', 4.05, {width: 0.95, height: 2.1, sashes: 1, frameColor: ANTHRACITE, leafColor: ANTHRACITE, handleColor: '#d8d8d8'});
    g.window('window-living-north', 'Living room window', 'wg-0', 3, {width: 1.6, sashes: 2, flipHinge: true});
    g.window('window-living-west', 'Living room side window', 'wg-3', 2.5);
    g.window('window-kitchen', 'Kitchen window', 'wg-0', 8, {sill: 1.05, height: 1.15, flipHinge: true});
    g.window('window-kitchen-east', 'Kitchen side window', 'wg-1', 2.5, {flipHinge: true});
    g.window('window-office', 'Office window', 'wg-1', 6.5, {flipHinge: true});
    g.window('window-wc', 'WC window', 'wg-2', 5.4, {width: 0.6, height: 0.7, sill: 1.4});

    u.opening('door-bedroom', 'Bedroom door', 'door', 'wui2-0', 4, door);
    u.opening('door-kids', "Kids' room door", 'door', 'wui2-0', 6, door);
    u.opening('door-bathroom', 'Bathroom door', 'door', 'wui4-0', 6.25, door);
    u.opening('door-guest', 'Guest room door', 'door', 'wui3-0', 5.15, door);
    u.window('window-bedroom', 'Bedroom window', 'wu-0', 2.5, {width: 1.4, sashes: 2, flipHinge: true});
    u.window('window-bedroom-west', 'Bedroom side window', 'wu-3', 2.25);
    u.window('window-kids', "Kids' room window", 'wu-0', 7.5, {width: 1.4, sashes: 2, flipHinge: true});
    u.window('window-kids-east', "Kids' room side window", 'wu-1', 2.25, {flipHinge: true});
    u.window('window-bathroom', 'Bathroom window', 'wu-2', 8.5, {width: 0.8, height: 0.9, sill: 1.2});
    u.window('window-guest', 'Guest room window', 'wu-2', 1.5);
    u.window('window-landing', 'Landing window', 'wu-2', 5.4, {width: 0.8});
}

function rooms(d: HomeDoc): void {
    d.rooms['room-terrace'] = {
        id: 'room-terrace', name: 'Terrace', levelId: 'ground', auto: false, polygon: rect(0, 8.2, 6, 11), floor: {material: 'decking', color: '#93877a'}, ceiling: WHITE,
    };
    // found from the walls like all rooms, and then told by a point in each
    reconcileRooms(d, d);
    const of: [Id, string, string, number, number, Finish][] = [
        ['room-living', 'Living room', 'ground', 3, 2, PARQUET], ['room-kitchen', 'Kitchen', 'ground', 8, 2, TILES], ['room-hall', 'Hall', 'ground', 2, 6, TILES],
        ['room-wc', 'WC', 'ground', 5.4, 6, TILES], ['room-office', 'Office', 'ground', 8, 6, PARQUET],
        ['room-bedroom', 'Bedroom', 'upper', 2, 2, PLANKS], ['room-kids', "Kids' room", 'upper', 8, 2, PLANKS], ['room-guest', 'Guest room', 'upper', 1, 6, PLANKS],
        ['room-landing', 'Landing', 'upper', 5, 5, PLANKS], ['room-bathroom', 'Bathroom', 'upper', 8, 6, BATH],
    ];
    for (const [id, name, levelId, x, y, floor] of of) {
        const r = Object.values(d.rooms).find(q => q.auto && q.levelId === levelId && pointInPolygon({x, y}, q.polygon));
        if (!r) throw new Error(`feezal-demo: no room for ${name}`);
        delete d.rooms[r.id];
        d.rooms[id] = {...r, id, name, floor, ceiling: paint('#fbfaf7')};
    }
}

/** A gable roof whose long south side has room for the solar panels. */
function roof(d: HomeDoc): void {
    const footprint = rect(-0.1, -0.1, 10.1, 8.1);
    d.roofs['roof'] = {
        id: 'roof', name: 'Roof', levelId: 'upper', footprint, ...roofPreset('gable', footprint, {pitch: 32, gables: [1, 3]}), eave: 2.6, thickness: 0.24, overhang: 0.55, overhangGable: 0.35,
        covering: {material: 'roof-tiles', color: '#565a5e', params: {profile: 'flat'}}, fasciaColor: ANTHRACITE, gutters: true, downpipes: true,
    };
    const type = itemType('solar-panels')!, now = resolveParams(type), params = {...now, columns: 5, rows: 2}, size = type.resized!(type.size, now, params), on = onRoof(d, {x: 5, y: 6.2}, size)!;
    d.items['solar-panels'] = {
        id: 'solar-panels', name: type.name.en, levelId: 'upper', type: type.id, x: r4(on.p.x), y: r4(on.p.y), rotation: on.rotation, elevation: r4(on.elevation), w: size.w, d: r4(on.d), h: r4(on.h), params,
    };
}

function stair(d: HomeDoc): void {
    // two flights beside each other, turning at the south wall: up along the hall, and one arrives on the landing
    d.stairs['stairs'] = {
        id: 'stairs', name: 'Stairs', levelId: 'ground', x: 3.26, y: 6.1, rotation: 180, preset: 'half-winder', width: 0.9,
        segments: [{type: 'flight', length: 0.88}, {type: 'turn', angle: -180, radius: 0, steps: 'winder'}, {type: 'flight', length: 0.88}],
        steps: 14, style: 'closed', railing: 'left', treads: OAK, risers: paint('#f4f3f0'), structure: paint('#f4f3f0'), railingColor: ANTHRACITE,
    };
    const rail = {levelId: 'upper', kind: 'railing', style: 'rails', height: 0.95, elevation: 0, finish: {material: 'metal-painted', color: ANTHRACITE}} as const;
    d.barriers['railing-landing'] = {id: 'railing-landing', name: 'Railing', ...rail, points: [{x: 2.83, y: 6.05}, {x: 3.75, y: 6.05}]};
    d.barriers['railing-landing-east'] = {id: 'railing-landing-east', name: 'Railing', ...rail, points: [{x: 4.75, y: 6.05}, {x: 4.75, y: 7.88}]};
}

// ---- ground floor -----------------------------------------------------------------------------------------------------

function living(g: Storey): void {
    g.at('north', 0.1, 4.9, 'sideboard-living', 'media-bench', {name: 'Sideboard', w: 1.8, elevation: 0.15, finishes: {body: OAK, front: matt('#e9e6df')}});
    g.at('north', 0.1, 4.9, 'tv-living', 'tv-wall', {name: 'TV', w: 1.451, h: 0.827, elevation: 0.85});
    g.put('sofa-living', 'sofa-3', 4.3, 4.3, 180, {name: 'Sofa', finishes: {fabric: fabric('#8b9296'), pillows: fabric('#c9803f')}});
    g.put('rug-living', 'rug', 4.2, 2.8, 0, {w: 2.9, d: 2, finishes: {fabric: {material: 'rug', color: '#e3dccd'}}, params: {fringe: false}});
    g.put('table-coffee', 'table-coffee', 4.2, 2.9, 0, {name: 'Coffee table'});
    g.put('armchair-living', 'armchair-shell', 2.35, 3.05, 280, {name: 'Armchair', finishes: {fabric: fabric('#5f7a70'), legs: OAK}});
    g.put('lamp-living', 'lamp-pendant', 3, 2.5, 0, {name: 'Living room ceiling lamp', w: 0.6, d: 0.6, h: 0.7, elevation: 1.8, params: {shape: 'drum'}, finishes: {shade: fabric('#efe7d8')}});
    g.put('lamp-living-floor', 'lamp-floor', 2.75, 4.5, 0, {name: 'Floor lamp', h: 1.6});
    g.at('west', 0.1, 1, 'bookcase-living', 'cube-shelf', {w: 0.77, h: 1.47, params: {books: true, inserts: 'boxes', where: 'bottom'}, finishes: {body: OAK, front: matt('#e9e6df')}});
    g.put('plant-living', 'pot-monstera', 5.45, 4.4, 40, {w: 0.8, d: 0.8, h: 1.05});
    g.put('speaker-living', 'speaker-smart', 4.25, 0.3, 0, {name: 'Speaker', elevation: 0.53});
    g.at('south', 4.95, 4.3, 'picture-living', 'picture', {w: 1.4, h: 0.8, elevation: 1.3});
    g.at('south', 4.95, 5.6, 'thermostat-living', 'thermostat-wall');
}

function kitchen(g: Storey): void {
    const look = {front: matt('#6f8278'), body: matt('#6f8278'), plinth: matt('#3f4a45')};
    const unit = (x: number, w: number, id: Id, type: string, params: Record<string, string | boolean> = {}, more: More = {}): void =>
        g.at('north', 0.1, x, id, type, {w, params: {handle: 'edge', ...params}, finishes: {...look, ...(/tall|wall/.test(type) ? {} : {worktop: OAK})}, ...more});
    unit(6.4, 0.6, 'fridge-kitchen', 'kitchen-tall', {content: 'fridge'}, {name: 'Fridge'});
    unit(7.1, 0.8, 'drawers-kitchen', 'kitchen-base', {fronts: 'drawers'});
    // the counter's id goes with the sink: the middle of the row, where the counter was
    unit(8, 1, 'counter-kitchen', 'kitchen-sink', {sink: 'drainer'}, {name: 'Kitchen counter'});
    unit(8.8, 0.6, 'dishwasher-kitchen', 'dishwasher', {}, {name: 'Dishwasher'});
    unit(9.45, 0.7, 'oven-kitchen', 'kitchen-hob', {}, {name: 'Oven'});
    unit(7.05, 0.7, 'cupboard-kitchen', 'kitchen-wall', {door: 'flap'});
    unit(9.15, 0.9, 'cupboard-kitchen-2', 'kitchen-wall', {door: 'flap'});
    g.put('coffee-machine', 'coffee-machine', 7, 0.36, 0, {name: 'Coffee machine', elevation: 0.91});
    g.put('table-dining', 'table-dining', 8, 3.25, 0, {name: 'Dining table', w: 1.8, d: 0.9, params: {frame: 'tapered'}, finishes: {legs: OAK}});
    for (const [i, x, y, turn] of [[1, 7.5, 2.65, 0], [2, 8.5, 2.65, 0], [3, 7.5, 3.85, 180], [4, 8.5, 3.85, 180]] as const) {
        g.put(`chair-dining-${i}`, 'chair-shell', x, y, turn, {name: 'Chair', finishes: {shell: {material: 'plastic', color: i % 3 === 1 ? '#c9803f' : '#e9e7e2'}, legs: OAK}});
    }
    g.put('plant-dining', 'pot-succulent', 8, 3.25, 0, {elevation: 0.75});
    g.put('lamp-kitchen', 'lamp-pendant-row', 8, 3.25, 0, {name: 'Kitchen ceiling lamp', w: 1, h: 1, elevation: 1.5, params: {count: 2, shape: 'cone'}});
    g.at('east', 9.9, 4.4, 'plant-kitchen', 'pot-snake', {w: 0.45, d: 0.45, h: 1.05});
    g.at('south', 4.95, 6.8, 'clock-kitchen', 'wall-clock', {elevation: 1.75});
}

function hall(g: Storey): void {
    g.at('west', 0.1, 6.5, 'wardrobe-hall', 'wardrobe', {name: 'Wardrobe', w: 1.5, d: 0.5, h: 2.1, params: {doors: 'sliding', mirror: 'middle'}, finishes: {front: matt('#e9e6df'), body: OAK}});
    g.put('mat-hall', 'rug', 2, 7.4, 0, {name: 'Door mat', w: 1, d: 0.65, params: {fringe: false}, finishes: {fabric: {material: 'carpet', color: '#5a5d5f'}}});
    g.at('south', 7.9, 0.85, 'shoes-hall', 'shoe-cabinet', {h: 0.8});
    g.at('north', 5.05, 3.6, 'tablet-hall', 'tablet-wall', {name: 'Wall tablet', w: 0.29, h: 0.215, elevation: 1.35});
    g.at('north', 5.05, 0.8, 'picture-hall', 'picture', {params: {motif: 'arches'}});
    g.put('lamp-hall', 'lamp-ring', 2, 6.3, 0, {name: 'Hall ceiling lamp', w: 0.6, d: 0.6, h: 0.45, elevation: 2.05});
    // WC
    g.at('south', 7.9, 5.4, 'wc-ground', 'toilet', {name: 'Toilet'});
    g.at('east', 5.95, 6.55, 'sink-ground', 'washbasin', {name: 'Washbasin', w: 0.45, d: 0.35, params: {shape: 'square'}});
    g.at('east', 5.95, 6.55, 'mirror-wc', 'mirror', {w: 0.45, h: 0.7, elevation: 1.2});
    g.put('lamp-wc', 'lamp-ceiling', 5.4, 6.5, 0, {name: 'WC ceiling lamp', w: 0.3, d: 0.3});
}

function office(g: Storey): void {
    g.at('south', 7.9, 8, 'desk-office', 'desk-sit-stand', {name: 'Desk'});
    g.at('south', 7.75, 8, 'monitor-office', 'monitor', {w: 0.8, elevation: 0.74});
    g.put('chair-office', 'chair-office', 8, 6.85, 0, {name: 'Desk chair', params: {arms: false}});
    g.at('west', 6.05, 6.5, 'shelf-office', 'cube-shelf', {name: 'Bookshelf', w: 0.77, h: 1.47, params: {books: true, inserts: 'doors', where: 'bottom'}, finishes: {front: matt('#8fa09b')}});
    g.put('rug-office', 'rug', 8.1, 6.4, 0, {w: 2.2, d: 1.5, params: {fringe: false}, finishes: {fabric: {material: 'rug', color: '#8fa09b'}}});
    g.at('east', 9.9, 5.45, 'router', 'router', {elevation: 1.6});
    g.put('lamp-office-desk', 'lamp-desk', 7.35, 7.6, 200, {name: 'Desk lamp', elevation: 0.74});
    g.put('lamp-office', 'lamp-panel', 8, 6.5, 0, {name: 'Office ceiling lamp', w: 1.2, d: 0.3});
}

// ---- upper floor ------------------------------------------------------------------------------------------------------

function bedroom(u: Storey): void {
    u.at('south', 4.45, 2, 'bed-double', 'bed-double', {name: 'Double bed', params: {head: 'soft'}, finishes: {head: fabric('#8a9a8d'), duvet: fabric('#dfe3dc')}});
    u.at('south', 4.45, 0.8, 'nightstand-1', 'night-table', {name: 'Night stand', w: 0.42});
    u.at('south', 4.45, 3.2, 'nightstand-2', 'night-table', {name: 'Night stand', w: 0.42});
    u.at('east', 4.95, 1.5, 'wardrobe-bedroom', 'wardrobe-modular', {name: 'Wardrobe', w: 2, params: {doors: 'sliding', front: 'panels'}});
    u.put('rug-bedroom', 'rug', 2, 2.9, 0, {w: 2.8, d: 1.9, params: {fringe: false}, finishes: {fabric: {material: 'rug', color: '#d9cfbd'}}});
    u.at('north', 0.1, 0.9, 'chest-bedroom', 'chest-plain', {h: 0.78, finishes: {body: OAK, front: OAK}});
    u.at('north', 0.1, 0.9, 'mirror-bedroom', 'mirror-round', {elevation: 1.15});
    u.at('south', 4.45, 2, 'picture-bedroom', 'picture', {w: 1, h: 0.7, elevation: 1.3});
    u.at('north', 0.1, 2.5, 'curtain-bedroom', 'curtain', {w: 2, finishes: {fabric: fabric('#b9c2b4')}, params: {closed: 0.15}});
    u.put('lamp-bedside', 'lamp-table', 0.8, 4.22, 0, {name: 'Bedside lamp', elevation: 0.5, params: {kind: 'mushroom'}});
    u.put('lamp-bedroom', 'lamp-pendant', 2.5, 2.25, 0, {name: 'Bedroom ceiling lamp', w: 0.55, d: 0.55, h: 0.6, elevation: 1.9, params: {shape: 'paper'}});
}

function kids(u: Storey): void {
    u.at('east', 9.9, 3.35, 'bed-kids', 'bed-single', {name: 'Bed', w: 0.96});
    const bed = u.d.items['bed-kids']!;
    // along the east wall, its head in the corner
    Object.assign(bed, {x: 9.4, y: 3.38, rotation: 180});
    u.at('north', 0.1, 7.5, 'desk-kids', 'desk', {name: 'Desk', w: 1.3, d: 0.6, params: {drawers: 'left'}});
    u.put('chair-kids', 'chair-shell', 7.5, 1, 180, {name: 'Desk chair', finishes: {shell: {material: 'plastic', color: '#e0a93f'}, legs: OAK}});
    u.at('south', 4.45, 7.5, 'toychest-kids', 'toy-storage', {name: 'Toy chest', params: {filled: false}});
    u.at('west', 5.05, 1.2, 'shelf-kids', 'cube-shelf', {w: 1.47, h: 0.77, params: {inserts: 'boxes', where: 'checker'}});
    u.at('west', 5.05, 1.2, 'picture-kids', 'picture', {w: 0.7, h: 0.5, elevation: 1.2, params: {motif: 'shapes'}});
    u.put('rug-kids', 'rug-round', 7.4, 2.7, 0, {w: 1.9, d: 1.9, finishes: {fabric: {material: 'carpet', color: '#d9b36a'}}});
    u.put('lamp-kids', 'lamp-pendant', 7.5, 2.25, 0, {name: "Kids' room ceiling lamp", w: 0.5, d: 0.5, h: 0.55, elevation: 1.95, params: {shape: 'globe'}});
}

function guest(u: Storey): void {
    u.at('south', 7.9, 1.4, 'sofabed-guest', 'sofa-bed', {name: 'Sofa bed', w: 2, d: 0.9, h: 0.8, finishes: {fabric: fabric('#7d8f99'), pillows: fabric('#d9b36a')}});
    u.put('rug-guest', 'rug', 1.4, 6.5, 0, {w: 1.9, d: 1.3, finishes: {fabric: {material: 'rug', color: '#dcd4c4'}}, params: {fringe: false}});
    u.at('west', 0.1, 5.4, 'chest-guest', 'chest-plain', {h: 0.78, finishes: {body: OAK, front: matt('#e9e6df')}});
    u.at('west', 0.1, 5.4, 'picture-guest', 'picture', {elevation: 1.2, params: {motif: 'hills'}, finishes: {art1: paint(CLAY), art2: paint('#e3b778')}});
    u.put('lamp-guest', 'lamp-pendant', 1.4, 6.25, 0, {name: 'Guest room ceiling lamp', h: 0.5, elevation: 2, params: {shape: 'drum'}, finishes: {shade: fabric('#c9d3d2')}});
    // landing
    u.put('armchair-landing', 'armchair-bentwood', 6.2, 7.2, 140, {});
    u.put('plant-landing', 'pot-snake', 5.15, 7.65, 0);
    u.at('east', 6.95, 5.2, 'console-landing', 'cube-shelf', {w: 0.77, h: 0.77, params: {books: true}});
    u.put('lamp-landing', 'lamp-pendant', 5, 5.3, 0, {name: 'Landing ceiling lamp', w: 0.4, d: 0.4, h: 0.5, elevation: 2, params: {shape: 'globe'}});
}

function bathroom(u: Storey): void {
    u.at('south', 7.9, 8.6, 'bathtub', 'bathtub', {name: 'Bathtub'});
    u.at('east', 9.9, 6.35, 'sink-upper', 'vanity', {name: 'Washbasin', w: 1, finishes: {front: OAK, body: OAK}});
    u.at('east', 9.9, 6.35, 'mirror-bathroom', 'mirror', {w: 1, h: 0.7, elevation: 1.15});
    u.at('west', 7.05, 5.2, 'wc-upper', 'toilet', {name: 'Toilet'});
    u.put('shower-bathroom', 'shower', 9.4, 5.05, 0, {w: 1, d: 1, params: {kind: 'corner'}});
    u.at('west', 7.05, 7.2, 'towels-bathroom', 'towel-rail', {});
    u.put('rug-bathroom', 'rug-round', 8.4, 6.5, 0, {name: 'Bath mat', w: 0.9, d: 0.9, finishes: {fabric: {material: 'carpet', color: '#e6e0d3'}}});
    u.put('lamp-bathroom', 'lamp-ceiling', 8.5, 6.25, 0, {name: 'Bathroom ceiling lamp', w: 0.5, d: 0.5});
}

// ---- outside ----------------------------------------------------------------------------------------------------------

function garden(g: Storey): void {
    const {d} = g, on = {elevation: GROUND};
    // the terrace in front of the house
    g.put('table-terrace', 'garden-table', 4.2, 9.6, 0, {name: 'Garden table', w: 1.6, d: 0.85});
    g.put('chair-terrace-1', 'garden-chair', 3.8, 8.85, 0, {name: 'Garden chair', params: {cushion: true}});
    g.put('chair-terrace-2', 'garden-chair', 4.6, 8.85, 0, {name: 'Garden chair', params: {cushion: true}});
    g.put('chair-terrace-3', 'garden-chair', 3.8, 10.35, 180, {name: 'Garden chair', params: {cushion: true}});
    g.put('chair-terrace-4', 'garden-chair', 4.6, 10.35, 180, {name: 'Garden chair', params: {cushion: true}});
    g.put('parasol', 'parasol', 4.2, 9.6, 0, {w: 2.8, d: 2.8, finishes: {}});
    g.put('grill', 'grill-kettle', 0.6, 10.3, 30);
    g.put('pot-terrace-1', 'pot-olive', 0.55, 8.7, 0);
    g.put('pot-terrace-2', 'pot-flowers', 5.6, 10.6, 0);
    g.put('pot-terrace-3', 'pot-flowers', 2.95, 8.5, 0);
    g.at('north', 8.1, 3.3, 'lamp-terrace', 'lamp-outdoor-wall', {name: 'Terrace lamp', elevation: 2});
    // the patio at the living room's door
    g.put('lounge-patio', 'garden-lounge', -1.9, 4.6, 90, {});
    g.put('sunlounger', 'sunlounger', -2.3, 2.4, 160, {...on});
    g.put('pot-patio', 'pot-palm', -0.5, 5.3, 0);
    // the drive: the car at its charger
    g.put('car', 'car-estate-mid', 12.3, 9.6, 180, {name: 'Car', params: {drive: 'electric', wheels: 'aero'}, finishes: {paint: {material: 'car-paint', color: '#b9c3c9'}}, ...on});
    g.at('west', 10.1, 7.2, 'wallbox', 'wallbox', {name: 'Charger', params: {plugged: true, state: 'charging', cable: 'fixed'}});
    g.at('west', 10.2, 4.3, 'heat-pump', 'heat-pump', {...on});
    g.put('bike', 'bicycle', 10.55, 11.2, 0, {name: 'Bicycle', params: {pose: 'lean'}, ...on});
    // trees and shrubs
    g.put('tree-1', 'tree-broadleaf', -3.4, 10.6, 0, {name: 'Tree', w: 5, d: 5, h: 7, ...on});
    g.put('tree-2', 'tree-blossom', 13.2, 0.6, 0, {name: 'Tree', w: 3.8, d: 3.8, h: 4.4, ...on});
    g.put('tree-3', 'tree-birch', -3.6, -2.6, 0, {name: 'Tree', w: 3.4, d: 3.4, h: 8.5, ...on});
    g.put('tree-4', 'tree-maple-red', 8.6, 11.9, 0, {name: 'Tree', w: 2.6, d: 2.6, h: 2.8, ...on});
    g.put('tree-5', 'tree-ball', 6.4, -2.6, 0, {name: 'Tree', ...on});
    for (const [i, x, y] of [[1, -4.4, 6.4], [2, -4.5, 1.2], [3, 2.2, -3.4], [4, 10.4, -3.2]] as const) g.put(`shrub-${i}`, i % 2 ? 'shrub-flowering' : 'shrub', x, y, 0, {...on});
    for (const [i, x] of [[1, 6.9], [2, 8.2], [3, 9.5]] as const) g.put(`hydrangea-${i}`, 'shrub-hydrangea', x, 8.75, 0, {...on});
    for (let i = 0; i < 5; i++) g.put(`lavender-${i}`, 'lavender', -0.6, 11.4 + i * 0.55, 0, {...on});
    for (let i = 0; i < 5; i++) g.put(`ball-${i}`, 'shrub-ball', 3.4, 11.5 + i * 0.52, 0, {...on});
    for (const [i, y] of [[1, 11.6], [2, 13.2]] as const) g.put(`bollard-${i}`, 'lamp-bollard', 1.0, y, 0, {...on});

    const zone = (id: Id, kind: 'lawn' | 'paving' | 'flowerbed' | 'gravel', polygon: Pt[], finish: Finish, height: number): void => {
        // without a name: an area with one is a room for feezal
        d.zones[id] = {id, levelId: 'ground', kind, polygon, finish, height};
    };
    zone('lawn', 'lawn', rect(-6.5, -7, 16.5, 14.6), {material: 'grass', color: '#7c9a58', params: {stripes: true}}, 0);
    zone('path', 'paving', rect(1.2, 11, 2.8, 14.6), SLABS, 0.03);
    zone('path-side', 'paving', rect(10.1, 3.2, 11.3, 5.6), SLABS, 0.03);
    zone('patio', 'paving', rect(-3.4, 1.4, -0.1, 5.9), SLABS, 0.03);
    zone('drive', 'paving', rect(10.1, 5.6, 14.9, 14.6), {material: 'paving-slabs', color: '#8f8d88', params: {width: 0.2, height: 0.1, bond: 'half'}}, 0.03);
    zone('bed-south', 'flowerbed', rect(6.3, 8.15, 10.05, 9.3), {material: 'flower-bed', params: {mix: 'cool', density: 0.3, bloom: 0.6}}, 0.03);
    zone('bed-path-west', 'flowerbed', rect(-1.0, 11.05, -0.2, 14.0), {material: 'flower-bed', params: {mix: 'cool', density: 0.2, bloom: 0.5}}, 0.03);
    zone('bed-path-east', 'flowerbed', rect(3.0, 11.05, 3.8, 14.0), {material: 'flower-bed', params: {mix: 'cool', density: 0.2, bloom: 0.5}}, 0.03);
    zone('bed-north', 'flowerbed', rect(0.3, -1.3, 9.7, -0.15), {material: 'flower-bed', params: {mix: 'cool', density: 0.35, bloom: 0.7}}, 0.03);
    const hedge = (id: Id, points: [number, number][]): void => {
        d.barriers[id] = {id, name: 'Hedge', levelId: 'ground', kind: 'hedge', points: points.map(([x, y]) => ({x, y})), height: 1.2, elevation: GROUND};
    };
    hedge('hedge-west', [[-6.2, 14.3], [-6.2, -6.7], [16.2, -6.7], [16.2, 5.2]]);
    hedge('hedge-south-west', [[-6.2, 14.3], [1.0, 14.3]]);
    hedge('hedge-south-east', [[3.0, 14.3], [9.9, 14.3]]);
    g.put('mailbox', 'mailbox', 3.3, 14.2, 0, {...on});
}
