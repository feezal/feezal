/**
 * feezal-element-basic-house-3d: what a house file may say beyond the .sh3d importer's — as SourHouse3D exports it:
 * a GLB that is a house already, coloured walls, floors as drawn, rooms with holes, stair wells, roofs by themselves,
 * the ground. Small scenes written by hand (fixtures/house-3d/glb.js); a file without an extra takes the path it took.
 */
import {describe, it, expect} from 'vitest';
import {importAndStore, readHouseGlb} from '../packages/@feezal/feezal-element-basic-house-3d/import/client.js';
import {readPlan} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/plan.js';
import {parseBindings} from '../packages/@feezal/feezal-element-basic-house-3d/bindings.js';
import {makeGlb, houseNode, levelNode, roomNode, piecesNode} from './fixtures/house-3d/glb.js';

const box = (min, max, colour) => s => s.box(min, max, colour);

/** A File as the browser hands it over (jsdom's has no arrayBuffer). */
const fileOf = (bytes, name) => {
    const part = b => ({arrayBuffer: async () => b.slice().buffer, slice: (from, to) => part(b.slice(from, to))});
    return Object.assign(part(bytes), {name});
};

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
