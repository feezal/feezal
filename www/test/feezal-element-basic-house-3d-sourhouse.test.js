/**
 * feezal-element-basic-house-3d: what a house file may say beyond the .sh3d importer's — as SourHouse3D exports it:
 * a GLB that is a house already, coloured walls, floors as drawn, rooms with holes, stair wells, roofs by themselves,
 * the ground. Small scenes written by hand (fixtures/house-3d/glb.js); a file without an extra takes the path it took.
 */
import {describe, it, expect} from 'vitest';
import {importAndStore, readHouseGlb} from '../packages/@feezal/feezal-element-basic-house-3d/import/client.js';
import {readPlan} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/plan.js';
import {parseBindings} from '../packages/@feezal/feezal-element-basic-house-3d/bindings.js';
import {autoLook, isHouse} from '../packages/@feezal/feezal-element-basic-house-3d/format.js';
import {HouseView} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/house-view.js';
import {storeyPlan} from '../packages/@feezal/feezal-element-basic-house-3d/plan-view.js';
import {render} from 'lit';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {sourHouse} from './fixtures/house-3d/sourhouse.js';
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
