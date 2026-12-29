/**
 * feezal-element-basic-house-3d: what a house file may say beyond the .sh3d importer's — as SourHouse3D exports it:
 * a GLB that is a house already, coloured walls, floors as drawn, rooms with holes, stair wells, roofs by themselves,
 * the ground. Small scenes written by hand (fixtures/house-3d/glb.js); a file without an extra takes the path it took.
 */
import {describe, it, expect} from 'vitest';
import {importAndStore, readHouseGlb} from '../packages/@feezal/feezal-element-basic-house-3d/import/client.js';
import {readPlan} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/plan.js';
import {parseBindings, buildIndex, pointInPolygon} from '../packages/@feezal/feezal-element-basic-house-3d/bindings.js';
import {autoLook, isHouse} from '../packages/@feezal/feezal-element-basic-house-3d/format.js';
import {levelFloors, groundGeometry} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/natural.js';
import {FLOOR_KINDS, parseFloors, roomFloor} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/floors.js';
import {laying, layTexels} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/laying.js';
import {cutOut, groundHoles} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/ground.js';
import {partOfRoof} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/roofs.js';
import {trianglesDistance, roomTriangles, roomSurfaces, floorTriangles, levelRooms, edgeDistance} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/surfaces.js';
import {StateLayer} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/state-layer.js';
import {HouseView} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/house-view.js';
import {storeyPlan} from '../packages/@feezal/feezal-element-basic-house-3d/plan-view.js';
import {render} from 'lit';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {sourHouse, WELL} from './fixtures/house-3d/sourhouse.js';
import {makeGlb, houseNode, levelNode, roomNode, piecesNode, structureNode, Shape} from './fixtures/house-3d/glb.js';

const box = (min, max, colour) => s => s.box(min, max, colour);

/** A File as the browser hands it over (jsdom's has no arrayBuffer). */
const fileOf = (bytes, name) => {
    const part = b => ({arrayBuffer: async () => b.slice().buffer, slice: (from, to) => part(b.slice(from, to))});
    return Object.assign(part(bytes), {name});
};

/** The view's reading of a house, without a renderer: what it finds in the file and how it sorts it. */
async function viewOf(glb, opts = {}) {
    const {scene} = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
    const view = Object.create(HouseView.prototype);
    Object.assign(view, {opts: {quality: 'medium', look: 'auto', colors: {}, furniture: true, outdoor: true, ...opts}, scene: {}, root: scene, _materials: new Map(), _own: new Map()});
    view.info = view._classify(scene);
    view._splitRoofs();
    view.stateLayer = new StateLayer(view);
    view._findSurfaces();
    return view;
}

const smallHouse = lamp => makeGlb(houseNode([levelNode('ground', 0, [
    roomNode('living', [0, 0], [4, 3]),
    piecesNode('lights', [{kind: 'light', id: 'lamp-1', name: 'Lamp', position: lamp, size: [0.3, 0.3, 0.3], room: 'living', build: box([1, 2, 1], [1.3, 2.3, 1.3])}]),
])]));

describe('importing a house that is a GLB already', () => {
    const store = async (file, posts = []) => {
        const fetchFn = async (url, init) => {
            posts.push({url, bytes: init.body});
            return {ok: true};
        };
        return {...await importAndStore(file, {site: 'demo', fetchFn}), posts};
    };

    it('stores the file as it is, without the converter, and reports what is in it', async () => {
        const glb = smallHouse([1.1, 2, 1.1]);
        const {src, report, posts} = await store(fileOf(glb, 'My house.glb'));
        expect(src).toMatch(/^\/assets\/demo\/house-3d\/My-house-[a-z0-9]+\.glb$/);
        expect(posts).toHaveLength(1);
        expect([...posts[0].bytes]).toEqual([...glb]);
        expect(report.counts).toEqual({levels: 1, rooms: 1, pieces: 1, doors: 0, windows: 0, lights: 1});
        expect(report.stats).toEqual({triangles: 12, drawCalls: 1, bytes: glb.byteLength});
        // enough to match rooms and devices before the model is shown
        expect(report.plan[0]).toMatchObject({id: 'ground', rooms: [{id: 'living'}], pieces: [{id: 'lamp-1', kind: 'light'}]});
    });

    it('is told by the content, not by the name', async () => {
        const {posts} = await store(fileOf(smallHouse([1.1, 2, 1.1]), 'house.sh3d'));
        expect(posts).toHaveLength(1);
    });

    it('says so when the GLB is no house, and stores nothing', async () => {
        const posts = [];
        await expect(store(fileOf(makeGlb({name: 'box'}), 'box.glb'), posts)).rejects.toThrow(/not a house/);
        expect(posts).toEqual([]);
        expect(() => readHouseGlb(makeGlb({name: 'box'}))).toThrow(/not a house/);
    });

    it('keeps the bindings of a new export: they are by the ids of the drawing', () => {
        const bindings = parseBindings({v: 1, devices: [{id: 'd1', fn: 'light', node: 'lamp-1', room: 'living', attrs: {}}]});
        const [device] = bindings.devices;
        const again = readPlan(smallHouse([2.5, 2, 2]));
        expect(again.index.piece(device.node)).toMatchObject({kind: 'light', position: [2.5, 2, 2]});
        expect(again.index.room(device.room).name).toBe('living');
    });
});

describe('the look "auto"', () => {
    it('is natural for a house from SourHouse3D, clay for an imported plan; a look that is chosen wins', async () => {
        expect(autoLook({source: {app: 'SourHouse3D'}})).toBe('natural');
        expect(autoLook({source: {app: 'Sweet Home 3D'}})).toBe('clay');
        for (const house of [undefined, null, {}, {source: null}]) expect(autoLook(house)).toBe('clay');
        expect((await viewOf(sourHouse()))._look()).toBe('natural');
        expect((await viewOf(sourHouse(), {look: 'clay'}))._look()).toBe('clay');
        expect((await viewOf(sourHouse(), {look: 'colors'}))._look()).toBe('colors');
        for (const source of [undefined, {app: 'Sweet Home 3D'}]) {
            const view = await viewOf(sourHouse({house: {source}}));
            expect(isHouse(view.info.house)).toBe(true);
            expect(view._look()).toBe('clay');
            view.opts.look = 'natural';
            expect(view._look()).toBe('natural');
        }
    });

    it('is the same on the floor plan', () => {
        const fills = (glb, look) => {
            const div = document.createElement('div');
            render(storeyPlan({plan: readPlan(glb), storey: 1, look, colors: {}}), div);
            return [...div.querySelectorAll('.room .base')].map(p => p.getAttribute('style') || '');
        };
        expect(fills(sourHouse(), 'auto')[0]).toContain('fill:');
        expect(fills(sourHouse(), undefined)[0]).toContain('fill:');
        expect(fills(sourHouse(), 'clay')[0]).toBe('');
        expect(fills(sourHouse({house: {source: {app: 'Sweet Home 3D'}}}), 'auto')[0]).toBe('');
    });
});

describe('the colours of walls and ceilings', () => {
    const wall = view => view.info.meshes.find(m => m.role === 'wall');
    const materialOf = (view, role) => view._materialFor(view.info.meshes.find(m => m.role === role));

    it.each(['natural', 'colors'])('are the file\'s own in the look %s', async look => {
        const view = await viewOf(sourHouse(), {look});
        for (const role of ['wall', 'ceiling', 'slab', 'floor']) {
            expect(materialOf(view, role).vertexColors, role).toBe(true);
            expect(materialOf(view, role).color.getHex(), role).toBe(0xffffff);
        }
        // the tops of the walls stay dark in the natural look
        expect(!!materialOf(view, 'wall').userData.fzTop).toBe(look === 'natural');
        // one material per role and storey, which fades and is cut with it
        expect(view._materialFor(wall(view))).toBe(view._materialSet(wall(view).storey)['wall:own']);
    });

    it('are the theme\'s in the look clay', async () => {
        const view = await viewOf(sourHouse(), {look: 'clay', colors: {wall: 'rgb(10, 20, 30)'}});
        expect(materialOf(view, 'wall').vertexColors).toBe(false);
        expect(materialOf(view, 'wall').color.getHexString()).toBe('0a141e');
    });

    it('make no difference to a file without them', async () => {
        const glb = makeGlb(houseNode([levelNode('g', 0, [structureNode('walls', new Shape().box([0, 0, 0], [4, 2, 0.3]), false)])]));
        for (const look of ['natural', 'colors', 'clay']) {
            const view = await viewOf(glb, {look});
            const m = view._materialFor(wall(view));
            expect(m).toBe(view._materialSet(0).wall);
            expect(m.vertexColors).toBe(false);
            expect(Object.keys(view._materialSet(0)).some(k => k.endsWith(':own'))).toBe(false);
        }
    });
});

/** The area in the plan of a geometry's triangles, and whether one of them covers a point. */
function planOf(geometry) {
    const p = geometry.attributes.position, ix = geometry.index;
    const tris = Array.from({length: ix.count / 3}, (_, i) => [0, 1, 2].map(k => [p.getX(ix.getX(i * 3 + k)), p.getZ(ix.getX(i * 3 + k))]));
    const area = tris.reduce((s, [a, b, c]) => s + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2, 0);
    return {area, covers: (x, z) => tris.some(t => pointInPolygon([x, z], t))};
}

describe('rooms with holes', () => {
    const square = (a, b) => [[a, a], [b, a], [b, b], [a, b]];
    const outer = {id: 'outer', name: 'Outer', polygon: square(0, 6), holes: [square(2, 4)], area: 32};
    const inner = {id: 'inner', name: 'Inner', polygon: square(2, 4), area: 4};

    it('a point in a hole is not in the room', () => {
        expect(pointInPolygon([1, 1], outer.polygon, outer.holes)).toBe(true);
        expect(pointInPolygon([3, 3], outer.polygon, outer.holes)).toBe(false);
        expect(pointInPolygon([3, 3], outer.polygon)).toBe(true);
        const index = buildIndex([{id: 'l', storey: 0, rooms: [outer, inner], pieces: []}]);
        expect(index.room('outer').holes).toEqual(outer.holes);
        expect('holes' in index.room('inner')).toBe(false);
        const layer = Object.assign(Object.create(StateLayer.prototype), {index});
        expect(layer.roomAt('l', [3, 0, 3])).toBe('inner'); // although the outer room comes first
        expect(layer.roomAt('l', [1, 0, 1])).toBe('outer');
    });

    it('leave their hole open in the natural floor, and the room in it lies no higher', () => {
        const [{geometry}] = levelFloors([outer, inner], {patterns: false});
        const plan = planOf(geometry);
        expect(plan.area).toBeCloseTo(36, 5);
        expect(new Set(Array.from({length: geometry.attributes.position.count}, (_, i) => geometry.attributes.position.getY(i)))).toEqual(new Set([0]));
        expect(planOf(levelFloors([outer], {patterns: false})[0].geometry).covers(3, 3)).toBe(false);
        const {points, tris} = roomTriangles({...outer, polygon: [...outer.polygon, outer.polygon[0]]});
        expect(points).toHaveLength(8); // a ring closed by hand is read as well
        expect(Math.max(...tris.flat())).toBeLessThan(8);
    });

    it('bound a lamp\'s glow like walls do', () => {
        expect(edgeDistance(outer, 1.5, 3)).toBeCloseTo(0.5, 6);
        expect(edgeDistance({polygon: outer.polygon}, 1.5, 3)).toBeCloseTo(1.5, 6);
    });

    it('are drawn as such on the floor plan', () => {
        const div = document.createElement('div');
        render(storeyPlan({plan: readPlan(sourHouse()), storey: 0, look: 'clay', colors: {}}), div);
        const path = div.querySelector('[data-room="store"] path.base');
        expect(path.getAttribute('fill-rule')).toBe('evenodd');
        expect(path.getAttribute('d').match(/M/g)).toHaveLength(2);
        // the garden is drawn first, under the rooms
        render(storeyPlan({plan: readPlan(sourHouse()), storey: 1, look: 'clay', colors: {}}), div);
        expect([...div.querySelectorAll('.room')].map(g => g.dataset.room)).toEqual(['lawn', 'hall']);
    });
});

describe('the stair well', () => {
    const middle = [(WELL[0] + WELL[2]) / 2, (WELL[1] + WELL[3]) / 2];

    it('stays open in the natural floor and in the room\'s tint', async () => {
        const view = await viewOf(sourHouse());
        const {cut} = view.info.surfaces.get('loft');
        expect(cut.length).toBe(8 * 9);
        expect(view.info.surfaces.get('hall').cut).toBeNull();
        const node = view.info.storeys[2].nodes[0];
        const [{geometry}] = levelFloors(levelRooms(node).map(r => r.room), {patterns: false, surfaces: view.info.surfaces});
        const plan = planOf(geometry);
        expect(plan.area).toBeCloseTo(7.4 * 5.4 - 4, 3);
        expect(plan.covers(...middle)).toBe(false);
        expect(plan.covers(1, 1)).toBe(true);
        const {points, tris} = view.stateLayer.index.room('loft').surface;
        expect(tris.some(t => pointInPolygon(middle, t.map(i => points[i])))).toBe(false);
        expect(view.stateLayer.index.room('hall').surface).toBeUndefined();
    });

    it('needs no surface where the floors are the rooms, as in an imported plan', () => {
        const node = {children: [{userData: {kind: 'room', id: 'a', polygon: [[0, 0], [4, 0], [4, 3], [0, 3]]}}]};
        const position = [0, 0, 0, 0, 0, 3, 4, 0, 3, 0, 0, 0, 4, 0, 3, 4, 0, 0];
        expect(roomSurfaces(levelRooms(node).map(r => r.room), {position, color: null}).get('a')).toEqual({cut: null, sill: null});
        expect(roomSurfaces(levelRooms(node).map(r => r.room), {position: [], color: null}).get('a')).toEqual({cut: null, sill: null});
    });

    it('gives the floor in a doorway to the room beside it, one of its colour first', async () => {
        const rooms = [roomNode('a', [0, 0], [3, 3], {floor: {color: '#ff0000'}}), roomNode('b', [3.2, 0], [6, 3], {floor: {color: '#0000ff'}})];
        const floors = new Shape().plate([0, 0], [3, 3], 0, [1, 0, 0]).plate([3.2, 0], [6, 3], 0, [0, 0, 1]).plate([3, 1], [3.1, 2], 0, [0, 0, 1]).plate([3.1, 1], [3.2, 2], 0, [0, 0, 1]);
        const view = await viewOf(makeGlb(houseNode([levelNode('g', 0, [...rooms, structureNode('floors', floors)])])));
        const level = view.info.storeys[0].nodes[0];
        expect(floorTriangles(level).position).toHaveLength(8 * 9);
        expect(view.info.surfaces.get('a')).toEqual({cut: null, sill: null});
        expect(view.info.surfaces.get('b').sill).toHaveLength(4 * 9);
    });
});

describe('a garden that is a room', () => {
    it('is drawn by its own piece: no floor of the look is laid over it', async () => {
        const view = await viewOf(sourHouse());
        const rooms = levelRooms(view.info.storeys[1].nodes[0]);
        expect(rooms.map(r => [r.room.id, r.drawn])).toEqual([['hall', false], ['lawn', true]]);
    });
});

describe('floors as drawn', () => {
    const quad = {id: 'hall', name: 'Hall', polygon: [[0, 0], [4, 0], [4, 3], [0, 3]], floorElevation: 0, area: 12};
    const parquet = {kind: 'wood', color: '#806040', angle: 0.5, size: [0.6, 0.12], pattern: 'herringbone', material: 'oak'};
    const angleBetween = (g, p, q) => {
        const uv = g.getAttribute('uv');
        return Math.atan2(uv.getY(q) - uv.getY(p), uv.getX(q) - uv.getX(p));
    };

    it('the drawn floor wins over the texture and the name, a chosen floor over both', () => {
        const room = {...quad, name: 'Bath', floorTexture: 'grass', floorColor: '#111111', floor: parquet};
        expect(roomFloor(room)).toEqual({kind: 'wood', color: '#806040', chosen: false, laid: {angle: 0.5, size: [0.6, 0.12], pattern: 'herringbone'}});
        const own = parseFloors(JSON.stringify({rooms: {hall: 'stone'}}));
        expect(roomFloor(room, own)).toEqual({kind: 'stone', color: FLOOR_KINDS.stone.tones[FLOOR_KINDS.stone.tone], chosen: true});
        expect(roomFloor(room, parseFloors(JSON.stringify({storeys: {ground: 'concrete'}})), 'ground').kind).toBe('concrete');
        // the same kind in another tone stays laid as it was
        expect(roomFloor(room, parseFloors(JSON.stringify({rooms: {hall: 'wood:dark'}})))).toMatchObject({color: FLOOR_KINDS.wood.tones.dark, laid: {pattern: 'herringbone'}});
    });

    it('every kind of the file is reachable; one that is not known is its plain colour', () => {
        for (const kind of ['wood', 'planks', 'tile', 'stone', 'paving', 'concrete', 'carpet', 'grass', 'gravel', 'soil', 'water', 'plain']) {
            expect(roomFloor({...quad, floor: {kind, color: '#123456', angle: 0}})).toMatchObject({kind, color: '#123456'});
        }
        expect(roomFloor({...quad, floor: {kind: 'lava', color: '#aa2200', angle: 0}})).toMatchObject({kind: 'plain', color: '#aa2200'});
        expect(roomFloor({...quad, floor: {kind: 'constructor', color: '#aa2200', angle: 0}}).kind).toBe('plain');
    });

    it('a storey\'s choice leaves out what the file says is outdoors, whatever its floor', () => {
        const floors = parseFloors(JSON.stringify({storeys: {ground: 'tile'}}));
        const terrace = {...quad, outdoor: true, floor: {kind: 'planks', color: '#806040', angle: 0}};
        expect(roomFloor(terrace, floors, 'ground').kind).toBe('planks');
        expect(roomFloor({...terrace, outdoor: false}, floors, 'ground').kind).toBe('tile');
        // a paved hall is indoors
        expect(roomFloor({...quad, outdoor: false, floor: {kind: 'paving', color: '#888888', angle: 0}}, floors, 'ground').kind).toBe('tile');
    });

    it('runs in the drawn direction, in metres', () => {
        const [{kind, geometry, lay}] = levelFloors([{...quad, floor: parquet}], {patterns: true});
        expect(kind).toBe('wood/herringbone/600x120');
        // from (0,0) to (4,0): turned back by the angle of the laying, in repeats of the pattern
        const pos = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
        const at = (x, z) => [...Array(pos.count).keys()].find(i => pos.getX(i) === x && pos.getZ(i) === z);
        const a = at(0, 0), b = at(4, 0), d = [(uv.getX(b) - uv.getX(a)) * lay.size[0], (uv.getY(b) - uv.getY(a)) * lay.size[1]];
        expect(Math.hypot(...d)).toBeCloseTo(4, 4);
        expect(Math.atan2(d[1], d[0])).toBeCloseTo(-0.5, 4);
        // without a size the kind's own pattern, still turned
        const plain = levelFloors([{...quad, floor: {kind: 'wood', color: '#806040', angle: 0.5}}], {patterns: true})[0];
        expect(plain.kind).toBe('wood');
        expect(angleBetween(plain.geometry, 0, 1)).not.toBe(0);
    });

    it('rooms laid alike share a mesh; without patterns all are one', () => {
        const rooms = [{...quad, floor: parquet}, {...quad, id: 'b', floor: {...parquet, angle: 1}}, {...quad, id: 'c', floor: {...parquet, pattern: 'strip'}}];
        expect(levelFloors(rooms, {patterns: true})).toHaveLength(2);
        expect(levelFloors(rooms, {patterns: false}).map(f => f.kind)).toEqual(['plain']);
    });

    // every pattern: pieces of the drawn size cover the sheet, and it repeats without a seam
    const laid = [['wood', 'plank'], ['wood', 'herringbone'], ['wood', 'chevron'], ['wood', 'basket'], ['wood', 'who knows'], ['tile', 'straight'], ['tile', 'half'], ['tile', 'third'], ['tile', 'diagonal'], ['tile', 'herringbone'], ['stone', undefined], ['paving', 'basket']];
    it.each(laid)('lays %s as %s', (kind, pattern) => {
        const size = pattern === 'diagonal' || pattern === 'straight' ? [0.3, 0.3] : [0.6, 0.12];
        const lay = laying(kind, {size, pattern});
        const [mx, my] = lay.size, N = 240, areas = new Map();
        for (let j = 0; j < N; j++) {
            for (let i = 0; i < N; i++) {
                const x = ((i + 0.5) / N) * mx, y = ((j + 0.5) / N) * my, c = lay.find(x, y);
                areas.set(c.id, (areas.get(c.id) || 0) + (mx * my) / N / N);
                expect(c.d).toBeGreaterThanOrEqual(-1e-9);
                // a step shorter than the way to the joint stays on the piece (inside the sheet)
                for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
                    const s = c.d * 0.9, nx = x + dx * s, ny = y + dy * s;
                    if (s > 1e-9 && nx > 0 && ny > 0 && nx < mx && ny < my && lay.find(nx, ny).id !== c.id) throw new Error(`${pattern}: another piece ${s} m from ${x}, ${y}`);
                }
            }
        }
        // chevron pieces are cut at 45°: as wide, and the column as wide as a piece's length allows
        for (const a of areas.values()) expect(a / (size[0] * size[1])).toBeCloseTo(1, 1);
        // across the seams the piece goes on or a joint is there
        const e = 1e-6;
        for (let i = 0; i < 97; i++) {
            const y = ((i + 0.37) / 97) * my, x = ((i + 0.37) / 97) * mx;
            for (const [p, q] of [[lay.find(e, y), lay.find(mx - e, y)], [lay.find(x, e), lay.find(x, my - e)]]) {
                if (p.id !== q.id) expect(Math.min(p.d, q.d)).toBeLessThan(1e-4);
            }
        }
    });

    it('leaves a kind with nothing said about its laying its own pattern', () => {
        expect(laying('wood', {angle: 1})).toBeNull();
        expect(laying('grass', {size: [1, 1], pattern: 'strip'})).toBeNull();
        expect(laying('wood', undefined)).toBeNull();
        expect(laying('tile', {size: [0.6, 0.3]}).key).toBe('tile/straight/600x300');
        expect(laying('wood', {size: [0, NaN], pattern: 'plank'}).key).toBe('wood/plank/1200x150');
    });

    it('paints the joints darker than the pieces, opaque', () => {
        const lay = laying('tile', {size: [0.3, 0.3]}), n = 128, t = layTexels('tile', lay, n);
        const at = (x, y) => t[(Math.floor((y / lay.size[1]) * n) * n + Math.floor((x / lay.size[0]) * n)) * 4];
        expect(at(0.15, 0.15)).toBeGreaterThan(235);
        expect(at(0.3001, 0.15)).toBeLessThan(at(0.15, 0.15) - 40);
        expect(t[3]).toBe(255);
    });
});

describe('roofs and stairs are building', () => {
    const rec = (view, name, storey) => view.info.meshes.find(m => m.mesh.name === name && m.storey === storey);

    it('apart from the furniture, which can be switched off without them', async () => {
        const view = await viewOf(sourHouse());
        view.requestRender = () => {};
        const stairs = rec(view, 'stairs', 1), porch = rec(view, 'roofs', 1), roof = rec(view, 'roofs', 2);
        const sofa = view.info.meshes.find(m => m.storey === 1 && m.role === 'furniture' && !m.building && m.kind === 'furniture');
        expect(stairs.mesh.geometry.index.count).toBe(36);
        expect(sofa.mesh.geometry.index.count).toBe(36);
        view.opts.furniture = false;
        view._applyVisibility();
        expect([stairs, porch, roof, sofa].map(m => m.mesh.visible)).toEqual([true, true, true, false]);
        // the solar panels lie on the roof and are drawn with it
        expect(roof.mesh.geometry.index.count).toBe((2 * 2 + 12 + 2) * 3);
    });

    it('knows from where to where each roof reaches', async () => {
        const view = await viewOf(sourHouse());
        const {mesh} = rec(view, 'roofs', 2), span = mesh.geometry.attributes.fzRoof;
        const seen = new Set([...mesh.geometry.index.array].map(i => [span.getX(i), span.getY(i)].map(v => v.toFixed(2)).join()));
        expect([...seen].sort()).toEqual(['2.75,5.46', '2.75,5.86', '3.75,6.76']);
    });

    it('looks for no slit at the ridge of a roof that was drawn as one', async () => {
        const slope = (id, more, build) => ({id, name: id, roof: true, position: [2, 3, 2], size: [4, 1, 2], angle: 0, build, ...more});
        const scene = more => makeGlb(houseNode([levelNode('attic', 2.5, [piecesNode('furniture', [
            slope('a', more, s => s.quad([4, 3, 0], [0, 3, 0], [0, 5, 1.9], [4, 5, 1.9])),
            slope('b', more, s => s.quad([0, 3, 4], [4, 3, 4], [4, 5, 2.1], [0, 5, 2.1])),
        ])])]));
        expect((await viewOf(scene({}))).ridges).toEqual(['attic']);
        expect((await viewOf(scene({eave: 3}))).ridges).toEqual([]);
    });

    it('a file from elsewhere keeps its stairs and roofs with the furniture', async () => {
        const view = await viewOf(sourHouse({house: {source: {app: 'Sweet Home 3D'}}}));
        view.requestRender = () => {};
        expect(rec(view, 'stairs', 1)).toBeUndefined();
        view.opts.furniture = false;
        view._applyVisibility();
        expect(rec(view, 'roofs', 2).mesh.visible).toBe(false);
        expect(rec(view, 'roofs', 2).mesh.geometry.attributes.fzRoof).toBeUndefined();
    });

    it('a roof is what the file calls one; panels in the garden are none', () => {
        expect(partOfRoof({name: 'Roof', position: [0, 3, 0]})).toBe(false);
        expect(partOfRoof({roof: true})).toBe(true);
        expect(partOfRoof({catalogId: 'SourHouse3D#solar-panels', position: [0, 4.6, 0]}, 2.75)).toBe(true);
        expect(partOfRoof({catalogId: 'SourHouse3D#solar-panels', position: [0, 0.2, 0]}, 0)).toBe(false);
    });
});

describe('the ground', () => {
    const area = p => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2;
    const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    const sum = polys => polys.reduce((s, p) => s + area(p), 0);

    it('holes are cut out of convex polygons, whichever way they turn and also where they overlap', () => {
        const plot = [rect(0, 0, 10, 10)];
        expect(sum(cutOut(plot, [rect(2, 2, 4, 5)]))).toBeCloseTo(94, 6);
        expect(sum(cutOut(plot, [rect(2, 2, 4, 5).reverse()]))).toBeCloseTo(94, 6);
        expect(sum(cutOut(plot, [rect(2, 2, 4, 5), rect(3, 3, 6, 4), rect(9, 9, 12, 12)]))).toBeCloseTo(94 - 2 - 1, 6);
        expect(cutOut(plot, [rect(20, 20, 30, 30)])).toEqual(plot);
        expect(sum(cutOut(plot, [rect(-1, -1, 11, 11)]))).toBe(0);
    });

    it('is open over the cellar and its light shaft, not beside them', async () => {
        const view = await viewOf(sourHouse());
        const holes = groundHoles(view.info, view.root, -0.15);
        const open = (x, z) => holes.some(h => pointInPolygon([x, z], h));
        expect(open(4.1, 3.2)).toBe(true);
        expect(open(0.1, 0.13)).toBe(true); // under the outer wall
        expect(open(2.5, -0.3)).toBe(true); // the shaft
        expect(open(5, -0.3)).toBe(false);
        expect(open(10, 3)).toBe(false);
        // with the garden switched off there is no shaft
        expect(groundHoles(view.info, view.root, -0.15, {outdoor: false}).some(h => pointInPolygon([2.5, -0.3], h))).toBe(false);
    });

    it('looks up, lies at the height given and is transparent only at its edge', () => {
        const g = groundGeometry([0, 0, 8, 6], -0.16, {r: 0.1, g: 0.2, b: 0.05}, {holes: [rect(1, 1, 7, 5)], reach: 1.45});
        const p = g.getAttribute('position'), c = g.getAttribute('color'), i = g.index.array;
        const heights = new Set();
        for (let k = 0; k < i.length; k += 3) {
            const [a, b, d] = [i[k], i[k + 1], i[k + 2]];
            const up = (p.getZ(b) - p.getZ(a)) * (p.getX(d) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(d) - p.getZ(a));
            expect(up).toBeGreaterThan(-1e-6);
            heights.add(p.getY(a).toFixed(2));
        }
        expect([...heights].sort()).toEqual(['-0.16', '-0.26']);
        for (let k = 0; k < p.count; k++) if (Math.abs(p.getX(k) - 4) <= 4 && Math.abs(p.getZ(k) - 3) <= 3) expect(c.getW(k)).toBeCloseTo(1, 5);
    });
});

describe('what the camera and the shadows are made for', () => {
    const frameOf = async o => {
        const view = await viewOf(sourHouse(o));
        view._findFrame();
        return view.info;
    };

    it('is the building: a garden of 200 m changes nothing', async () => {
        const small = await frameOf({garden: 40}), large = await frameOf({garden: 200});
        expect(large.radius).toBe(small.radius);
        expect(large.frame).toEqual(small.frame);
        expect(large.radius).toBeLessThan(15);
        // up to the ridge of the roof
        expect(large.frame.max.y).toBeGreaterThan(6.7);
    });

    it('is everything where the file says nothing about the ground', async () => {
        const info = await frameOf({garden: 40, house: {ground: undefined}});
        expect(info.frame).toBe(info.all);
        expect(info.radius).toBeGreaterThan(20);
    });
});

describe('sloped ceilings', () => {
    it('are found per room, looking down, in their colour; flat ones are none', async () => {
        const view = await viewOf(sourHouse());
        expect([...view.info.slopes.keys()]).toEqual(['loft']);
        const {position, color} = view.info.slopes.get('loft');
        expect(position).toHaveLength(4 * 9);
        expect(color.slice(0, 3)).toEqual([0.95, 0.94, 0.9].map(v => expect.closeTo(v, 2)));
        for (let i = 0; i < position.length; i += 9) {
            const [ax, , az, bx, , bz, cx, , cz] = position.slice(i, i + 9);
            expect((bz - az) * (cx - ax) - (bx - ax) * (cz - az)).toBeLessThan(0);
        }
        expect((await viewOf(sourHouse({house: {source: {app: 'Sweet Home 3D'}}}))).info.slopes.size).toBe(0);
    });

    it('end the glow of a lamp under them', () => {
        const slope = [0, 0, 0, 0, 4, 4, 4, 0, 0]; // y = z
        expect(trianglesDistance(slope, [1, 0, 1])).toBeCloseTo(Math.SQRT1_2, 6);
        expect(trianglesDistance([], [0, 0, 0])).toBe(Infinity);
    });
});
