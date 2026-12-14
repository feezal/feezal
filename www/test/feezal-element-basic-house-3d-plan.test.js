/**
 * feezal-element-basic-house-3d: the floor plan for the 2D fallback, read from a house file's JSON alone (no
 * three.js), and the room tints both the plan and the 3D view draw.
 */
import {describe, it, expect, beforeAll} from 'vitest';
import {importSh3d} from '../packages/@feezal/feezal-element-basic-house-3d/import/import.js';
import {readPlan, glbJson, storeyBounds} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/plan.js';
import {roomTints, FN} from '../packages/@feezal/feezal-element-basic-house-3d/bindings.js';
import {tintFill, parseCss, stateText} from '../packages/@feezal/feezal-element-basic-house-3d/plan-view.js';
import {syntheticHome} from './fixtures/house-3d/homes.js';

let glb;
beforeAll(async () => {
    ({glb} = await importSh3d(syntheticHome(), {sourceName: 'synthetic.sh3d'}));
});

describe('readPlan', () => {
    it('reads the JSON chunk of a GLB and refuses anything else', () => {
        expect(glbJson(glb).asset.version).toBe('2.0');
        expect(() => glbJson(new Uint8Array(40))).toThrow(/Not a GLB/);
    });

    it('has the storeys, rooms and pieces of the house, as the 3D view groups them', () => {
        const plan = readPlan(glb);
        expect(plan.storeys.map(s => [s.id, s.name])).toEqual([['ground', 'Ground floor / Garden'], ['upper', 'Upper floor']]);
        expect(plan.levels.map(l => [l.id, l.storey])).toEqual([['ground', 0], ['garden', 0], ['upper', 1], ['hidden', null]]);
        const living = plan.index.room('room-living');
        expect(living).toMatchObject({name: 'Living', level: 'ground', storey: 0});
        expect(living.polygon).toHaveLength(4);
        const lamp = plan.index.piece('lamp-1');
        expect(lamp).toMatchObject({kind: 'light', room: 'room-living', storey: 0, group: 'lights'});
        expect(lamp.lightSources).toHaveLength(1);
        const door = plan.index.piece('door-front');
        expect(door).toMatchObject({kind: 'door', storey: 0, group: 'openings'});
        expect(door.rooms).toContain('room-living');
        expect(plan.index.piece('window-upper')).toMatchObject({kind: 'window', storey: 1});
        expect(plan.index.piece('tree-1')).toMatchObject({group: 'outdoor'});
    });

    it('is null for a GLB that is not a house', () => {
        const json = new TextEncoder().encode(JSON.stringify({asset: {version: '2.0'}, scenes: [{nodes: [0]}], nodes: [{name: 'box'}]}).padEnd(64, ' '));
        const out = new Uint8Array(20 + json.length);
        const dv = new DataView(out.buffer);
        dv.setUint32(0, 0x46546c67, true);
        dv.setUint32(4, 2, true);
        dv.setUint32(8, out.length, true);
        dv.setUint32(12, json.length, true);
        dv.setUint32(16, 0x4e4f534a, true);
        out.set(json, 20);
        expect(readPlan(out)).toBeNull();
    });

    it('frames a storey by its rooms', () => {
        const plan = readPlan(glb);
        const [x0, z0, x1, z1] = storeyBounds(plan, 0);
        expect(x0).toBeCloseTo(0, 1);
        expect(x1).toBeCloseTo(6, 1);
        expect(z0).toBeCloseTo(0.1, 1);
        expect(z1).toBeCloseTo(6, 1); // the terrace of the garden level, same storey
        expect(storeyBounds(plan, 7)).toBeNull();
    });
});

describe('room tints', () => {
    const plan = () => readPlan(glb);
    const defs = [
        {id: 'lamp', fn: FN.light, node: 'lamp-1', room: 'room-living'},
        {id: 'temp', fn: FN.temperature, room: 'room-living'},
        {id: 'motion', fn: FN.presence, room: 'room-living'},
    ];

    it('lights: the rooms with lamps on, their colours and the brightest level', () => {
        const states = new Map([['lamp', {on: true, level: 0.5, color: [1, 0, 0]}]]);
        const t = roomTints(defs, states, plan().index, {layer: 'lights'});
        expect(t.get('room-living')).toEqual({kind: 'light', colors: [[1, 0, 0]], level: 0.5});
        expect(roomTints(defs, new Map([['lamp', {on: false, level: 0}]]), plan().index).size).toBe(0);
    });

    it('temperature and presence', () => {
        const states = new Map([['temp', {value: 21}], ['motion', {active: true}]]);
        expect(roomTints(defs, states, plan().index, {layer: 'temperature', range: [18, 24]}).get('room-living')).toEqual({kind: 'temperature', fraction: 0.5});
        expect(roomTints(defs, states, plan().index, {layer: 'presence'}).get('room-living')).toEqual({kind: 'presence'});
        expect(roomTints(defs, states, plan().index, {layer: 'none'}).size).toBe(0);
    });

    it('the plan colours them from the theme', () => {
        expect(parseCss('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
        expect(parseCss('#ff8000')).toEqual([255, 128, 0]);
        expect(parseCss('nonsense')).toBeNull();
        expect(tintFill({kind: 'light', colors: [null], level: 1}, {light: 'rgb(200, 100, 0)'})).toEqual({fill: 'rgb(200, 100, 0)', opacity: 0.6});
        const colors = {cold: 'rgb(0, 0, 255)', comfort: 'rgb(0, 255, 0)', warm: 'rgb(255, 0, 0)'};
        expect(tintFill({kind: 'temperature', fraction: 0}, colors).fill).toBe('rgb(0, 0, 255)');
        expect(tintFill({kind: 'temperature', fraction: 0.75}, colors).fill).toBe('rgb(128, 128, 0)');
        expect(tintFill({kind: 'presence'}).fill).toBe('var(--feezal-house-3d-accent-color)');
    });

    it('says a state in words', () => {
        expect(stateText(FN.light, {on: true, level: 0.4})).toBe('on 40 %');
        expect(stateText(FN.contact, {contact: 'tilted'})).toBe('tilted');
        expect(stateText(FN.blind, {position: 0})).toBe('closed');
        expect(stateText(FN.temperature, {value: 21.5})).toBe('21.5 °');
    });
});
