/**
 * feezal-element-basic-house-3d: the demo house that ships with the element — built from our own shapes, imported
 * like any .sh3d, within the budget, every room lit, every door and window with a leaf; and a re-import after
 * moving its furniture keeps the bindings.
 */
import {describe, it, expect, beforeAll} from 'vitest';
import {unzipSync} from 'fflate';
import {importSh3d} from '../packages/@feezal/feezal-element-basic-house-3d/import/import.js';
import {demoHouse, demoHomeXml, demoHouseFiles, DEMO_FILE_NAME} from '../packages/@feezal/feezal-element-basic-house-3d/demo/demo-house.js';
import {readPlan} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/plan.js';
import {autoBind, serializeBindings, parseBindings, devicesOfRoom, nodesOf, setNodes} from '../packages/@feezal/feezal-element-basic-house-3d/bindings.js';

let res;
beforeAll(async () => {
    res = await importSh3d(demoHouse(), {sourceName: DEMO_FILE_NAME});
});

const device = (id, area) => ({identifiers: [id], name: id, suggested_area: area});
const ENTITIES = [
    {component: 'light', discovery_id: 'living-light', config: {name: 'Ceiling light', command_topic: 'h/l/set', state_topic: 'h/l', device: device('d1', 'Living room')}},
    {component: 'light', discovery_id: 'floor-light', config: {name: 'Floor lamp', command_topic: 'h/f/set', state_topic: 'h/f', device: device('d2', 'Living room')}},
    {component: 'binary_sensor', discovery_id: 'front', config: {name: 'Front door', device_class: 'door', state_topic: 'h/door', device: device('d3', 'Hall')}},
    {component: 'binary_sensor', discovery_id: 'kitchen-window', config: {name: 'Kitchen window', device_class: 'window', state_topic: 'h/kw', device: device('d4', 'Kitchen')}},
    {component: 'switch', discovery_id: 'tv', config: {name: 'TV', command_topic: 'h/tv/set', state_topic: 'h/tv', device: device('d5', 'Living room')}},
];
const tools = {
    resolveTag: e => `feezal-element-glass-${e.component === 'binary_sensor' ? 'contact' : e.component}`,
    stamp: (tag, e) => ({subscribe: e.config.state_topic, ...(e.config.command_topic ? {publish: e.config.command_topic} : {})}),
    label: e => e.config.name,
};

describe('the demo house', () => {
    it('is built only from its own plan and models', () => {
        const names = Object.keys(unzipSync(demoHouse())).sort();
        expect(names).toEqual(Object.keys(demoHouseFiles()).sort());
        expect(names.every(n => n === 'Home.xml' || n.startsWith('models/'))).toBe(true);
        expect(demoHomeXml()).not.toMatch(/creator=|license=/);
    });

    it('imports cleanly: two storeys, every room lit, every door and window with a leaf, well within the budget', () => {
        const {report, glb} = res;
        expect(report.problems).toEqual([]);
        expect(report.counts).toMatchObject({levels: 3, rooms: 11, doors: 9, windows: 13, lights: 11, skipped: 0});
        expect(report.stats.triangles).toBeLessThan(20000);
        expect(report.stats.drawCalls).toBeLessThan(100);
        const plan = readPlan(glb);
        expect(plan.storeys.map(s => s.name)).toEqual(['Ground floor / Garden', 'Upper floor']);
        const lamps = plan.index.pieces.filter(p => p.kind === 'light');
        for (const r of plan.index.rooms.filter(x => x.name !== 'Terrace')) {
            expect(lamps.some(l => l.room === r.id), r.name).toBe(true);
        }
        for (const p of plan.index.pieces.filter(x => x.kind === 'door' || x.kind === 'window')) {
            expect(p.leaves?.length, p.id).toBeGreaterThan(0);
            expect(p.rooms.some(Boolean), p.id).toBe(true);
        }
        expect(plan.index.piece('door-front').kind).toBe('door');
        expect(plan.index.piece('window-kitchen').kind).toBe('window');
        expect(plan.index.piece('tree-1').group).toBe('outdoor');
        expect(plan.house.compass).toBeTruthy();
    });

    it('a re-import after moving furniture and lamps keeps every binding', async () => {
        const index = readPlan(res.glb).index;
        const {bindings} = autoBind(index, ENTITIES, parseBindings(''), {family: 'glass', tools});
        // the ceiling light drives both lamps of the living room (one device, several pieces)
        const ceiling = bindings.devices.find(d => d.discovery === 'living-light');
        setNodes(ceiling, ['lamp-living', 'lamp-living-floor']);
        const saved = serializeBindings(bindings);
        expect(bindings.devices.find(d => d.discovery === 'floor-light').node).toBe('lamp-living-floor');
        expect(bindings.devices.find(d => d.discovery === 'front').node).toBe('door-front');
        // the user moves the floor lamp, the sofa and the TV in Sweet Home 3D and imports again
        const moved = demoHomeXml()
            .replace("id='lamp-living-floor' level='ground' name=\"Floor lamp\" model='models/floor-lamp.obj' x='60' y='440'", "id='lamp-living-floor' level='ground' name=\"Floor lamp\" model='models/floor-lamp.obj' x='540' y='60'")
            .replace(/(id='sofa-living'[^>]*?) x='300' y='430'/, "$1 x='320' y='400'")
            .replace(/(id='tv-living'[^>]*?) x='300'/, "$1 x='250'");
        expect(moved).not.toBe(demoHomeXml());
        const again = readPlan((await importSh3d(demoHouse(moved), {sourceName: DEMO_FILE_NAME})).glb).index;
        expect(again.piece('lamp-living-floor').position[0]).not.toBeCloseTo(index.piece('lamp-living-floor').position[0], 1);
        const b = parseBindings(saved);
        for (const d of b.devices) {
            for (const n of nodesOf(d)) expect(again.piece(n), n).toBeTruthy();
            if (d.room) expect(again.room(d.room), d.room).toBeTruthy();
        }
        expect(b.devices.find(d => d.discovery === 'living-light').nodes).toEqual(['lamp-living', 'lamp-living-floor']);
        expect(devicesOfRoom(b, again, 'room-living').map(d => d.discovery).sort()).toEqual(devicesOfRoom(b, index, 'room-living').map(d => d.discovery).sort());
    });
});
