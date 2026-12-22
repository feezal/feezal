/**
 * feezal-element-basic-house-3d: the floors of the natural look — which floor a room gets (from its name, from the
 * `floors` chosen for its storey or itself), how the choice is stored, the geometry built from the room polygons,
 * the ground, and the same colours on the 2D floor plan.
 */
import {describe, it, expect, beforeAll} from 'vitest';
import {render} from 'lit';
import {
    FLOOR_KINDS, FLOOR_TONES, floorKind, textureKind, parseChoice, formatChoice, parseFloors, formatFloors, roomFloor,
} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/floors.js';
import {levelFloors, groundGeometry} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/natural.js';
import {importSh3d} from '../packages/@feezal/feezal-element-basic-house-3d/import/import.js';
import {readPlan} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/plan.js';
import {storeyPlan} from '../packages/@feezal/feezal-element-basic-house-3d/plan-view.js';
import {Color} from 'three';
import {syntheticHome, homeWithBoxes} from './fixtures/house-3d/homes.js';

describe('the floor a room name speaks of', () => {
    it.each([
        // German
        ['Wohnzimmer', 'wood'], ['Schlafzimmer', 'wood'], ['Kinderzimmer', 'wood'], ['Gästezimmer', 'wood'], ['Büro', 'wood'],
        ['Arbeitszimmer', 'wood'], ['Esszimmer', 'wood'], ['Dachboden', 'wood'],
        ['Bad', 'tile'], ['Badezimmer', 'tile'], ['WC', 'tile'], ['Gästetoilette', 'tile'], ['Küche', 'tile'], ['Kueche', 'tile'],
        ['Flur', 'tile'], ['Diele', 'tile'], ['Treppenhaus', 'tile'], ['Waschküche', 'tile'], ['Hauswirtschaftsraum', 'tile'],
        ['Wintergarten', 'tile'],
        ['Keller', 'concrete'], ['Kellerflur', 'concrete'], ['Garage', 'concrete'], ['Hobbyraum', 'concrete'], ['Werkstatt', 'concrete'],
        ['Serverraum', 'concrete'], ['Technik', 'concrete'], ['Heizungsraum', 'concrete'],
        ['Garten', 'grass'], ['Rasen', 'grass'], ['Vorgarten', 'grass'],
        ['Terrasse', 'paving'], ['Dachterrasse', 'paving'], ['Balkon', 'paving'], ['Hof', 'paving'], ['Einfahrt', 'paving'], ['Vordach', 'paving'],
        // English
        ['Living room', 'wood'], ['Bedroom 2', 'wood'], ['Office', 'wood'], ['Kids', 'wood'],
        ['Bathroom', 'tile'], ['Toilet', 'tile'], ['Kitchen', 'tile'], ['Hallway', 'tile'], ['Stairs', 'tile'], ['Laundry', 'tile'],
        ['Cellar', 'concrete'], ['Basement', 'concrete'], ['Workshop', 'concrete'], ['Boiler room', 'concrete'],
        ['Garden', 'grass'], ['Lawn', 'grass'], ['Terrace', 'paving'], ['Balcony', 'paving'], ['Driveway', 'paving'], ['Patio', 'paving'],
    ])('%s → %s', (name, kind) => {
        expect(floorKind(name)).toBe(kind);
    });

    it('ignores case, umlauts and accents', () => {
        expect(floorKind('KÜCHE')).toBe('tile');
        expect(floorKind('kuche')).toBe('tile');
        expect(floorKind('  gästeTOILETTE ')).toBe('tile');
        expect(floorKind('Wasch-Küche')).toBe('tile');
    });

    it('takes a room nobody named, and a name it does not know, for an ordinary room', () => {
        for (const name of ['', null, undefined, 'Alex', 'Zone 4', '???']) expect(floorKind(name)).toBe('wood');
    });

    it('reads a kind from the name of a floor texture', () => {
        expect(textureKind('Parquet')).toBe('wood');
        expect(textureKind('Small red tiles')).toBe('tile');
        expect(textureKind('Gras')).toBe('grass');
        expect(textureKind('Beton')).toBe('concrete');
        expect(textureKind('Cobblestone')).toBe('paving');
        expect(textureKind('Blue')).toBeNull();
        expect(textureKind('')).toBeNull();
    });

    it('has a colour for every tone of every kind, and a pattern size', () => {
        for (const k of Object.values(FLOOR_KINDS)) {
            for (const t of FLOOR_TONES) expect(k.tones[t]).toMatch(/^#[0-9a-f]{6}$/);
            expect(FLOOR_TONES).toContain(k.tone);
            expect(k.size).toHaveLength(2);
            expect(k.label).toBeTruthy();
        }
    });
});

describe('a floor choice as stored', () => {
    it('reads a kind, a kind with a tone, a colour, and auto with a tone', () => {
        expect(parseChoice('planks')).toEqual({kind: 'planks', tone: null});
        expect(parseChoice('tile:light')).toEqual({kind: 'tile', tone: 'light'});
        expect(parseChoice(' Wood : DARK ')).toEqual({kind: 'wood', tone: 'dark'});
        expect(parseChoice('wood:#8A6a4a')).toEqual({kind: 'wood', tone: '#8a6a4a'});
        expect(parseChoice('stone:#abc')).toEqual({kind: 'stone', tone: '#aabbcc'});
        expect(parseChoice('auto:dark')).toEqual({kind: null, tone: 'dark'});
        expect(parseChoice('auto')).toEqual({kind: null, tone: null});
    });

    it('reads what it does not know as not chosen', () => {
        expect(parseChoice('marble')).toEqual({kind: null, tone: null});
        expect(parseChoice('marble:dark')).toEqual({kind: null, tone: 'dark'});
        expect(parseChoice('tile:glossy')).toEqual({kind: 'tile', tone: null});
        expect(parseChoice('constructor')).toEqual({kind: null, tone: null});
        for (const v of [null, undefined, '', 5, {}, []]) expect(parseChoice(v)).toEqual({kind: null, tone: null});
    });

    it('writes a choice back', () => {
        expect(formatChoice({kind: 'tile', tone: 'light'})).toBe('tile:light');
        expect(formatChoice({kind: 'tile', tone: null})).toBe('tile');
        expect(formatChoice({kind: null, tone: 'dark'})).toBe('auto:dark');
        expect(formatChoice({kind: null, tone: null})).toBe('');
    });

    it('parses the floors attribute, dropping what chooses nothing', () => {
        const f = parseFloors('{"storeys":{"ground":"tile:light","upper":"auto","x":"marble"},"rooms":{"r1":"planks:dark","r2":7},"later":{"a":1}}');
        expect(f).toEqual({storeys: {ground: 'tile:light'}, rooms: {r1: 'planks:dark'}});
        expect(parseFloors({rooms: {r1: 'wood'}})).toEqual({storeys: {}, rooms: {r1: 'wood'}});
    });

    it('reads anything broken as no choices', () => {
        for (const v of ['', '   ', 'not json', '[1,2]', '"x"', 'null', null, undefined, 3, '{"storeys":[1],"rooms":"x"}']) {
            expect(parseFloors(v)).toEqual({storeys: {}, rooms: {}});
        }
    });

    it('stores compactly, and nothing when nothing is chosen', () => {
        expect(formatFloors({storeys: {}, rooms: {}})).toBe('');
        expect(formatFloors({storeys: {g: 'auto'}, rooms: {}})).toBe('');
        expect(formatFloors({storeys: {g: 'tile:light'}, rooms: {}})).toBe('{"storeys":{"g":"tile:light"}}');
        expect(formatFloors(parseFloors('{"rooms":{"r":"stone"},"storeys":{"g":"planks:dark"}}'))).toBe('{"storeys":{"g":"planks:dark"},"rooms":{"r":"stone"}}');
    });
});

describe('the floor of a room', () => {
    const living = {id: 'r-living', name: 'Living'};
    const bath = {id: 'r-bath', name: 'Bath'};
    const terrace = {id: 'r-terrace', name: 'Terrace'};
    const unnamed = {id: 'r-x', name: 'r-x'}; // the bindings' index puts the id where the name is missing

    it('is guessed from the name when nothing is chosen', () => {
        expect(roomFloor(living)).toEqual({kind: 'wood', color: FLOOR_KINDS.wood.tones.medium, chosen: false});
        expect(roomFloor(bath).kind).toBe('tile');
        expect(roomFloor(terrace).kind).toBe('paving');
        expect(roomFloor(unnamed).kind).toBe('wood');
        expect(roomFloor({id: 'room-server', name: 'room-server'}).kind).toBe('wood'); // an id is not a name
    });

    it('takes the storey\'s floor for every room indoors', () => {
        const floors = parseFloors({storeys: {ground: 'planks:dark'}});
        expect(roomFloor(living, floors, 'ground')).toEqual({kind: 'planks', color: FLOOR_KINDS.planks.tones.dark, chosen: true});
        expect(roomFloor(bath, floors, 'ground').kind).toBe('planks');
        expect(roomFloor(bath, floors, 'upper').kind).toBe('tile'); // another storey
        expect(roomFloor(bath, floors).kind).toBe('tile'); // no storey known
    });

    it('leaves the garden and the terrace of a storey as they are', () => {
        const floors = parseFloors({storeys: {ground: 'planks:dark'}});
        expect(roomFloor(terrace, floors, 'ground')).toEqual({kind: 'paving', color: FLOOR_KINDS.paving.tones.medium, chosen: false});
        expect(roomFloor({id: 'g', name: 'Garten'}, floors, 'ground').kind).toBe('grass');
    });

    it('lets a room override its storey — kind and tone each on their own', () => {
        const floors = parseFloors({storeys: {ground: 'planks:dark'}, rooms: {'r-bath': 'tile:light', 'r-living': 'auto:light', 'r-terrace': 'stone'}});
        expect(roomFloor(bath, floors, 'ground')).toEqual({kind: 'tile', color: FLOOR_KINDS.tile.tones.light, chosen: true});
        expect(roomFloor(living, floors, 'ground')).toEqual({kind: 'planks', color: FLOOR_KINDS.planks.tones.light, chosen: true});
        expect(roomFloor(terrace, floors, 'ground')).toEqual({kind: 'stone', color: FLOOR_KINDS.stone.tones.medium, chosen: true});
    });

    it('takes a colour as the tone', () => {
        const floors = parseFloors({rooms: {'r-living': 'wood:#8a6a4a'}});
        expect(roomFloor(living, floors, 'ground')).toEqual({kind: 'wood', color: '#8a6a4a', chosen: true});
    });

    it('falls back to the guess for a kind a newer version stored', () => {
        const floors = {storeys: {ground: 'cork:dark'}, rooms: {'r-bath': 'terrazzo'}};
        expect(roomFloor(bath, floors, 'ground')).toEqual({kind: 'tile', color: FLOOR_KINDS.tile.tones.dark, chosen: true});
        expect(roomFloor(bath, {storeys: {}, rooms: {'r-bath': 'terrazzo'}}, 'ground')).toEqual({kind: 'tile', color: FLOOR_KINDS.tile.tones.medium, chosen: false});
    });

    it('takes what the house file says about the floor before the name, and a choice before both', () => {
        const painted = {id: 'r', name: 'Living', floorColor: '#336699'};
        expect(roomFloor(painted)).toEqual({kind: 'wood', color: '#336699', chosen: false});
        expect(roomFloor({id: 'r', name: 'Living', floorTexture: 'Small tiles'}).kind).toBe('tile');
        expect(roomFloor(painted, parseFloors({rooms: {r: 'tile:dark'}}))).toEqual({kind: 'tile', color: FLOOR_KINDS.tile.tones.dark, chosen: true});
        // a kind alone keeps the painted colour
        expect(roomFloor(painted, parseFloors({rooms: {r: 'tile'}})).color).toBe('#336699');
    });
});

describe('the floors painted in the plan', () => {
    const xml = `<?xml version='1.0'?>
<home version='7200' name='painted.sh3d' wallHeight='250.0'>
  <level id='ground' name='Ground floor' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  <room id='r-painted' level='ground' name='Living' floorColor='FF787B87'><point x='0' y='0'/><point x='400' y='0'/><point x='400' y='300'/><point x='0' y='300'/></room>
  <room id='r-textured' level='ground' name='Living 2'><texture attribute='ceilingTexture' name='Parquet' image='1'/><texture attribute='floorTexture' name='Green small ceramic' catalogId='x#bathroom_tiles_2' width='100' height='100' image='2'/><point x='400' y='0'/><point x='800' y='0'/><point x='800' y='300'/><point x='400' y='300'/></room>
  <room id='r-one' level='ground' name='Lawn side'><texture attribute='floorTexture' name='Gras' image='3'/><point x='0' y='300'/><point x='800' y='300'/><point x='800' y='600'/><point x='0' y='600'/></room>
  <room id='r-plain' level='ground' name='Bath'><point x='800' y='0'/><point x='1000' y='0'/><point x='1000' y='300'/><point x='800' y='300'/></room>
</home>`;
    let index;
    beforeAll(async () => {
        index = new Map((await importSh3d(homeWithBoxes(xml))).report.plan[0].rooms.map(r => [r.id, r]));
    });

    it('are kept by the importer: the colour, and the name of a texture', () => {
        expect(index.get('r-painted').floorColor).toBe('#787b87');
        expect(index.get('r-painted').floorTexture).toBeUndefined();
        expect(index.get('r-textured').floorTexture).toBe('Green small ceramic x#bathroom_tiles_2');
        expect(index.get('r-one').floorTexture).toBe('Gras');
        expect(index.get('r-plain')).not.toHaveProperty('floorColor');
        expect(index.get('r-plain')).not.toHaveProperty('floorTexture');
    });

    it('win over the guess from the room\'s name, and lose to a choice', () => {
        expect(roomFloor(index.get('r-painted'))).toEqual({kind: 'wood', color: '#787b87', chosen: false});
        expect(roomFloor(index.get('r-textured')).kind).toBe('tile');
        expect(roomFloor(index.get('r-one')).kind).toBe('grass');
        expect(roomFloor(index.get('r-plain')).kind).toBe('tile');
        expect(roomFloor(index.get('r-painted'), parseFloors({rooms: {'r-painted': 'stone:dark'}}))).toMatchObject({kind: 'stone', color: FLOOR_KINDS.stone.tones.dark});
    });
});

describe('the floors of a level', () => {
    const sq = (id, name, x0, z0, x1, z1, more = {}) => ({kind: 'room', id, name, polygon: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], area: Math.abs((x1 - x0) * (z1 - z0)), floorElevation: 2.5, ...more});
    const rooms = [sq('a', 'Living', 0, 0, 4, 3), sq('b', 'Bedroom', 4, 0, 8, 3), sq('c', 'Bath', 0, 3, 2, 5), sq('d', 'Garden', -10, -10, 20, 20), sq('e', 'Terrace', 0, 5, 8, 8)];

    it('merges the rooms per kind', () => {
        const built = levelFloors(rooms);
        expect(built.map(b => b.kind).sort()).toEqual(['grass', 'paving', 'tile', 'wood']);
        const wood = built.find(b => b.kind === 'wood').geometry;
        expect(wood.attributes.position.count).toBe(8); // two rooms of four corners
        expect(wood.index.count).toBe(12);
        expect(wood.attributes.uv.count).toBe(8);
        expect(wood.attributes.color.count).toBe(8);
    });

    it('is one geometry without texture coordinates where no patterns are drawn', () => {
        const built = levelFloors(rooms, {patterns: false});
        expect(built.map(b => b.kind)).toEqual(['plain']);
        expect(built[0].geometry.attributes.position.count).toBe(20);
        expect(built[0].geometry.attributes.uv).toBeUndefined();
    });

    it('colours each room with its floor', () => {
        const g = levelFloors(rooms, {patterns: false, floors: parseFloors({rooms: {a: 'wood:#ff0000'}})})[0].geometry;
        const c = g.attributes.color;
        expect([c.getX(0), c.getY(0), c.getZ(0)]).toEqual([1, 0, 0]);
        const tile = new Color(FLOOR_KINDS.tile.tones.medium);
        expect(c.getX(8)).toBeCloseTo(tile.r, 5);
        expect(c.getZ(8)).toBeCloseTo(tile.b, 5);
    });

    it('applies the storey\'s floor to the rooms indoors', () => {
        const built = levelFloors(rooms, {floors: parseFloors({storeys: {s: 'planks:dark'}}), storeyId: 's'});
        expect(built.map(b => b.kind).sort()).toEqual(['grass', 'paving', 'planks']);
        expect(built.find(b => b.kind === 'planks').geometry.attributes.position.count).toBe(12);
    });

    it('lays every face looking up, whichever way the room was drawn', () => {
        const cw = {...rooms[0], polygon: [...rooms[0].polygon].reverse()};
        for (const room of [rooms[0], cw]) {
            const g = levelFloors([room])[0].geometry;
            const p = g.attributes.position, idx = g.index.array;
            for (let i = 0; i < idx.length; i += 3) {
                const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
                const e1 = [p.getX(b) - p.getX(a), p.getZ(b) - p.getZ(a)], e2 = [p.getX(c) - p.getX(a), p.getZ(c) - p.getZ(a)];
                expect(e1[1] * e2[0] - e1[0] * e2[1]).toBeGreaterThan(0); // the y of e1 × e2
            }
            expect(g.attributes.normal.getY(0)).toBe(1);
        }
    });

    it('lifts a floor that lies on a larger one, so the two do not fight', () => {
        const built = levelFloors(rooms);
        const y = kind => built.find(b => b.kind === kind).geometry.attributes.position.getY(0);
        expect(y('grass')).toBe(2.5);
        expect(y('wood')).toBeGreaterThan(2.5);
        expect(y('wood')).toBeLessThan(2.51);
        // next to each other: nothing lifted
        expect(levelFloors(rooms.slice(0, 3)).every(b => b.geometry.attributes.position.getY(0) === 2.5)).toBe(true);
    });

    it('maps the pattern in metres, planks along the longer side of the level', () => {
        const uvOf = list => {
            const g = levelFloors(list).find(b => b.kind === 'wood').geometry;
            return [g.attributes.uv.getX(1), g.attributes.uv.getY(1)];
        };
        const [su, sv] = FLOOR_KINDS.wood.size;
        // corner (4, 0) of a level wider than deep: u along x
        expect(uvOf([rooms[0], rooms[1]])).toEqual([4 / su, 0 / sv].map(Math.fround));
        // a level deeper than wide: u along z
        const deep = sq('f', 'Living', 0, 0, 3, 9);
        expect(uvOf([deep])).toEqual([0 / su, 3 / sv].map(Math.fround));
    });

    it('leaves out rooms without a floor and broken polygons', () => {
        expect(levelFloors([sq('a', 'Living', 0, 0, 4, 3, {floorVisible: false}), {id: 'x', name: 'X', polygon: [[0, 0], [1, 1]]}, {id: 'y'}])).toEqual([]);
        expect(levelFloors([])).toEqual([]);
    });
});

describe('the ground', () => {
    it('is opaque under the house and gone at its edge', () => {
        const g = groundGeometry([0, 0, 10, 6], -0.1, new Color('#808080'), {opacity: 0.8});
        const p = g.attributes.position, c = g.attributes.color;
        expect(c.itemSize).toBe(4);
        expect(c.getW(0)).toBeCloseTo(0.8, 5);
        expect([p.getX(0), p.getY(0), p.getZ(0)]).toEqual([5, Math.fround(-0.1), 3]);
        // the footprint's corners are inside the opaque part
        const inner = [p.getX(1) - 5, 0];
        expect(inner[0]).toBeGreaterThan(5);
        for (let i = 1; i <= 48; i++) expect(c.getW(i)).toBeCloseTo(0.8, 5);
        const n = p.count;
        for (let i = n - 48; i < n; i++) expect(c.getW(i)).toBe(0);
        // every face looks up
        const idx = g.index.array;
        for (let i = 0; i < idx.length; i += 3) {
            const [a, b, d] = [idx[i], idx[i + 1], idx[i + 2]];
            const e1 = [p.getX(b) - p.getX(a), p.getZ(b) - p.getZ(a)], e2 = [p.getX(d) - p.getX(a), p.getZ(d) - p.getZ(a)];
            expect(e1[1] * e2[0] - e1[0] * e2[1]).toBeGreaterThan(0);
        }
    });
});

describe('the floor plan in the natural look', () => {
    let plan;
    beforeAll(async () => {
        plan = readPlan((await importSh3d(syntheticHome(), {sourceName: 'synthetic.sh3d'})).glb);
    });
    const draw = o => {
        const host = document.createElement('div');
        render(storeyPlan({plan, storey: 0, ...o}), host);
        return host;
    };
    const fill = (host, room) => host.querySelector(`[data-room="${room}"] .base`).getAttribute('style') || '';

    it('fills every room with its floor\'s colour', () => {
        const host = draw({look: 'natural', floors: parseFloors({})});
        expect(fill(host, 'room-living')).toContain(FLOOR_KINDS.wood.tones.medium);
        expect(fill(host, 'room-terrace')).toContain(FLOOR_KINDS.paving.tones.medium);
    });

    it('follows the floors chosen', () => {
        const host = draw({look: 'natural', floors: parseFloors({storeys: {ground: 'tile:light'}, rooms: {'room-terrace': 'stone:dark'}})});
        expect(fill(host, 'room-living')).toContain(FLOOR_KINDS.tile.tones.light);
        expect(fill(host, 'room-terrace')).toContain(FLOOR_KINDS.stone.tones.dark);
        // a name on a dark floor is written light, on a light floor dark
        const ink = room => host.querySelector(`[data-room="${room}"] .name`)?.getAttribute('style') || '';
        expect(ink('room-living')).toContain('rgba(0, 0, 0');
    });

    it('leaves the rooms to the theme in the other looks', () => {
        for (const look of ['auto', 'clay', 'colors', undefined]) {
            const host = draw({look});
            expect(fill(host, 'room-living')).toBe('');
            expect(host.querySelector('[data-room="room-living"] .name').getAttribute('style')).not.toContain('fill');
        }
    });
});
