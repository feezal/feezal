// The bindings of the 3D house (bindings.js) and the sun (runtime/sun.js): no three.js, no WebGL.
import {describe, it, expect, beforeEach} from 'vitest';
import {
    FN, functionOf, parseBindings, serializeBindings, foldName, matchArea, nameScore, buildIndex, candidateNodes,
    proposeNode, DeviceBinding, summarize, summaryText, temperatureFraction, parseRange, autoBind, bindEntity,
    devicesOfRoom, storeyOf, nodesOf, setNodes, pieceOwner, roomTints, isLight, lightState,
} from '../packages/@feezal/feezal-element-basic-house-3d/bindings.js';
import {solarPosition, sunDirection, daylight, compassPlace} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/sun.js';
import {tierShadows} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/tiers.js';

/** A tiny house: two rooms side by side on the ground floor, one upstairs; a lamp, a door between, a window, a TV. */
function house() {
    const sq = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    return buildIndex([
        {id: 'g', storey: 0, rooms: [
            {id: 'r-living', name: 'Wohnzimmer', polygon: sq(0, 0, 5, 4), centre: [2.5, 0, 2], floorElevation: 0},
            {id: 'r-kitchen', name: 'Küche', polygon: sq(5, 0, 8, 4), centre: [6.5, 0, 2], floorElevation: 0},
        ], pieces: [
            {id: 'lamp-1', kind: 'light', name: 'Stehlampe', room: 'r-living', position: [1, 0, 1], size: [0.4, 1.6, 0.4], lightSources: [{position: [1, 1.5, 1], diameter: 0.3}]},
            {id: 'lamp-2', kind: 'light', name: 'Deckenlampe Küche', room: 'r-kitchen', position: [6, 2.3, 2], size: [0.4, 0.2, 0.4]},
            // a door in the wall x = 5, its depth along x (angle π/2: the plan's depth axis turns to x)
            {id: 'door-1', kind: 'door', name: 'Tür', room: null, position: [5, 0, 2], size: [0.9, 2.1, 0.2], angle: Math.PI / 2},
            {id: 'win-1', kind: 'window', name: 'Fenster', room: null, position: [2.5, 0.9, 0], size: [1, 1.2, 0.2], angle: 0},
            {id: 'tv', kind: 'furniture', name: 'Fernseher', room: 'r-living', position: [4, 0, 3], size: [1, 0.6, 0.1]},
        ]},
        {id: 'u', storey: 1, rooms: [{id: 'r-bed', name: 'Schlafzimmer', polygon: sq(0, 0, 5, 4), centre: [2.5, 2.6, 2], floorElevation: 2.6}], pieces: []},
    ]);
}

const entity = (component, name, area, extra = {}) => ({
    component, discovery_id: `${component}/${name}`, __area: area, name,
    config: {name, state_topic: `z2m/${name}`, command_topic: `z2m/${name}/set`, ...extra},
});

const tools = {
    resolveTag: (component, family) => (family === 'glass' ? `feezal-element-glass-${component === 'binary_sensor' ? 'contact' : component}` : null),
    stamp: (tag, e) => ({subscribe: e.config.state_topic, publish: e.config.command_topic}),
    label: e => e.name,
};

describe('functions and the attribute', () => {
    it('derives the function from component and device class', () => {
        expect(functionOf({component: 'light'})).toBe(FN.light);
        expect(functionOf({component: 'cover', config: {device_class: 'garage'}})).toBe(FN.garage);
        expect(functionOf({component: 'cover', config: {device_class: 'shutter'}})).toBe(FN.blind);
        expect(functionOf({component: 'binary_sensor', config: {device_class: 'window'}})).toBe(FN.contact);
        expect(functionOf({component: 'binary_sensor', config: {device_class: 'occupancy'}})).toBe(FN.presence);
        expect(functionOf({component: 'binary_sensor', config: {device_class: 'smoke'}})).toBe(FN.device);
        expect(functionOf({component: 'sensor', config: {device_class: 'temperature'}})).toBe(FN.temperature);
        expect(functionOf({component: 'climate'})).toBe(FN.temperature);
        expect(functionOf({component: 'lock'})).toBe(FN.lock);
        expect(functionOf({component: 'fan'})).toBe(FN.device);
    });

    it('round-trips and repairs the attribute', () => {
        expect(parseBindings('')).toEqual({rooms: {}, devices: []});
        expect(parseBindings('{nope')).toEqual({rooms: {}, devices: []});
        const b = parseBindings(JSON.stringify({
            rooms: {a: {area: 'Living', view: ''}, b: 'x'},
            devices: [
                {id: 'd1', fn: 'light', node: 'lamp-1', attrs: {subscribe: 't', n: 5}, tag: 'feezal-element-glass-light'},
                {id: 'd1', fn: 'weird', attrs: {}, tag: '<script>'},
                {fn: 'light'},
            ],
        }));
        expect(b.rooms).toEqual({a: {area: 'Living'}});
        expect(b.devices.map(d => [d.id, d.fn, d.tag])).toEqual([['d1', 'light', 'feezal-element-glass-light'], ['d1_', 'device', null]]);
        expect(b.devices[0].attrs).toEqual({subscribe: 't', n: '5'});
        expect(parseBindings(serializeBindings(b))).toEqual(b);
        expect(serializeBindings({rooms: {}, devices: []})).toBe('');
    });
});

describe('one device, several pieces', () => {
    it('reads the old single node as a list and writes the list', () => {
        const old = parseBindings(JSON.stringify({devices: [{id: 'd1', fn: 'light', node: 'lamp-1', attrs: {}}]}));
        expect(old.devices[0]).toMatchObject({nodes: ['lamp-1'], node: 'lamp-1'});
        const written = JSON.parse(serializeBindings(old));
        expect(written.devices[0].nodes).toEqual(['lamp-1']);
        expect(written.devices[0]).not.toHaveProperty('node');
        const two = parseBindings(JSON.stringify({devices: [{id: 'd1', fn: 'light', nodes: ['lamp-1', 'lamp-2', 'lamp-1', 7, ''], node: 'x', attrs: {}}]}));
        expect(two.devices[0]).toMatchObject({nodes: ['lamp-1', 'lamp-2'], node: 'lamp-1'});
        expect(parseBindings(serializeBindings(two))).toEqual(two);
        // no pieces: nothing written
        const none = parseBindings(JSON.stringify({devices: [{id: 'd1', fn: 'light', attrs: {}}]}));
        expect(none.devices[0]).toMatchObject({nodes: [], node: null});
        expect(JSON.parse(serializeBindings(none)).devices[0]).not.toHaveProperty('nodes');
    });

    it('nodesOf and setNodes keep the list and the first piece in step', () => {
        expect(nodesOf({node: 'a'})).toEqual(['a']);
        expect(nodesOf({nodes: ['a', 'b'], node: 'zzz'})).toEqual(['a', 'b']);
        expect(nodesOf({})).toEqual([]);
        const d = setNodes({node: 'a'}, ['b', 'c', 'b']);
        expect(d).toMatchObject({nodes: ['b', 'c'], node: 'b'});
        expect(setNodes(d, [])).toMatchObject({nodes: [], node: null});
    });

    it('a piece follows one device of a function (a door may still have its contact and its lock)', () => {
        const b = {devices: [
            {id: 'd1', fn: 'light', nodes: ['lamp-1', 'lamp-2']},
            {id: 'd2', fn: 'contact', nodes: ['door-1']},
        ]};
        expect(pieceOwner(b, 'lamp-2', 'light')?.id).toBe('d1');
        expect(pieceOwner(b, 'lamp-2', 'light', 'd1')).toBeNull();
        expect(pieceOwner(b, 'door-1', 'lock')).toBeNull();
    });

    it('rooms, storeys and room tints see every piece of a device', () => {
        const idx = house();
        const b = parseBindings(JSON.stringify({devices: [{id: 'd1', fn: 'light', nodes: ['lamp-2', 'lamp-1'], attrs: {}}]}));
        expect(devicesOfRoom(b, idx, 'r-living').map(d => d.id)).toEqual(['d1']);
        expect(devicesOfRoom(b, idx, 'r-kitchen').map(d => d.id)).toEqual(['d1']);
        expect(storeyOf(b.devices[0], idx)).toBe(0);
        const tints = roomTints(b.devices, new Map([['d1', {on: true, level: 1}]]), idx);
        expect([...tints.keys()].sort()).toEqual(['r-kitchen', 'r-living']); // every room it has a lamp in
    });

    it('matching: a room with several lamps and one light proposes that light for all of them', () => {
        const sq = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
        const idx = buildIndex([{id: 'g', storey: 0, rooms: [
            {id: 'r-hobby', name: 'Hobbyraum', polygon: sq(0, 0, 5, 4), centre: [2.5, 0, 2], floorElevation: 0},
            {id: 'r-bath', name: 'Bad', polygon: sq(5, 0, 8, 4), centre: [6.5, 0, 2], floorElevation: 0},
        ], pieces: [
            {id: 'l1', kind: 'light', name: 'Lampe 1', room: 'r-hobby', position: [1, 2.3, 1], size: [0.3, 0.1, 0.3]},
            {id: 'l2', kind: 'light', name: 'Lampe 2', room: 'r-hobby', position: [3, 2.3, 1], size: [0.3, 0.1, 0.3]},
            {id: 'l3', kind: 'light', name: 'Spiegel', room: 'r-bath', position: [6, 2.3, 1], size: [0.3, 0.1, 0.3]},
            {id: 'l4', kind: 'light', name: 'Decke', room: 'r-bath', position: [7, 2.3, 1], size: [0.3, 0.1, 0.3]},
        ]}]);
        const entities = [
            entity('light', 'Licht Hobbyraum', 'Hobbyraum'),
            entity('light', 'Spiegel', 'Bad'),
            entity('light', 'Decke Bad', 'Bad'),
        ];
        const {bindings} = autoBind(idx, entities, {rooms: {}, devices: []}, {tools});
        const by = name => bindings.devices.find(d => d.label === name);
        expect(by('Licht Hobbyraum').nodes).toEqual(['l1', 'l2']);
        // two lights in the bathroom: one lamp each, as before
        expect(by('Spiegel').nodes).toEqual(['l3']);
        expect(by('Decke Bad').nodes).toEqual(['l4']);
        // a light already bound in the room counts: a second one gets one lamp, not all
        const pre = parseBindings(JSON.stringify({rooms: {'r-hobby': {area: 'Hobbyraum'}}, devices: [{id: 'd9', fn: 'light', room: 'r-hobby', nodes: ['l1'], attrs: {}}]}));
        const again = autoBind(idx, [entity('light', 'Licht Hobbyraum', 'Hobbyraum')], pre, {tools});
        expect(again.bindings.devices.find(d => d.label === 'Licht Hobbyraum').nodes).toEqual(['l2']);
    });
});

describe('names and the house index', () => {
    it('folds and matches names', () => {
        expect(foldName('Küche / Eßzimmer')).toBe('kueche esszimmer');
        expect(matchArea('Wohnzimmer', ['Küche', 'wohnzimmer'])).toBe('wohnzimmer');
        expect(matchArea('Küche', ['Kueche'])).toBe('Kueche');
        expect(matchArea('Bad', ['Badezimmer', 'Bad oben'])).toBeNull(); // two partial matches: no guess
        expect(matchArea('Bad', ['Badezimmer'])).toBe('Badezimmer');
        expect(nameScore('Deckenlampe Küche', 'Lampe Küche')).toBeGreaterThan(0);
        expect(nameScore('TV', 'Sofa')).toBe(0);
    });

    it('puts doors and windows into the rooms on either side of them', () => {
        const idx = house();
        expect(idx.piece('door-1').rooms.sort()).toEqual(['r-kitchen', 'r-living']);
        expect(idx.piece('win-1').rooms).toContain('r-living');
        expect(idx.piece('win-1').rooms).toContain(null); // outside
        expect(idx.piece('win-1').inside).not.toBe(0);
        expect(idx.room('r-bed').storey).toBe(1);
        expect(candidateNodes(idx, 'r-kitchen', FN.contact).map(p => p.id)).toEqual(['door-1']);
    });

    it('proposes a piece: the only one, else by name, never one already taken', () => {
        const idx = house();
        expect(proposeNode(idx, 'r-living', FN.light, 'Licht')).toBe('lamp-1');
        expect(proposeNode(idx, 'r-living', FN.light, 'Licht', new Set(['lamp-1']))).toBeNull();
        expect(proposeNode(idx, 'r-living', FN.contact, 'Fenster Wohnzimmer', new Set(), 'window')).toBe('win-1');
        expect(proposeNode(idx, 'r-living', FN.switch, 'Fernseher')).toBe('tv');
        expect(proposeNode(idx, 'r-living', FN.switch, 'Steckdose')).toBeNull(); // a switch is never placed by elimination
        expect(proposeNode(idx, 'r-living', FN.temperature, 'Temp')).toBeNull();
    });
});

describe('binding the discovery', () => {
    it('matches rooms to areas and binds the area\'s devices to their pieces', () => {
        const idx = house();
        const entities = [
            entity('light', 'Licht Wohnzimmer', 'Wohnzimmer'),
            entity('light', 'Deckenlampe Küche', 'Küche'),
            entity('binary_sensor', 'Fenster', 'Wohnzimmer', {device_class: 'window'}),
            entity('sensor', 'Temperatur', 'Wohnzimmer', {device_class: 'temperature'}),
            entity('switch', 'Garage', 'Garage'),
            entity('switch', 'Nowhere', ''),
        ];
        const {bindings, report} = autoBind(idx, entities, {rooms: {}, devices: []}, {tools});
        expect(bindings.rooms).toEqual({'r-living': {area: 'Wohnzimmer'}, 'r-kitchen': {area: 'Küche'}});
        expect(report).toMatchObject({rooms: 3, added: 4, withoutArea: 1, unmatched: ['Schlafzimmer']});
        expect(report.withoutRoom.map(e => e.name)).toEqual(['Garage']);
        const by = name => bindings.devices.find(d => d.label === name);
        expect(by('Licht Wohnzimmer')).toMatchObject({fn: 'light', node: 'lamp-1', room: 'r-living', tag: 'feezal-element-glass-light', attrs: {subscribe: 'z2m/Licht Wohnzimmer'}});
        expect(by('Deckenlampe Küche')).toMatchObject({node: 'lamp-2', room: 'r-kitchen'});
        expect(by('Fenster')).toMatchObject({fn: 'contact', node: 'win-1'});
        expect(by('Temperatur')).toMatchObject({fn: 'temperature', node: null});
        // again: nothing twice
        const again = autoBind(idx, entities, bindings, {tools});
        expect(again.report.added).toBe(0);
        expect(again.bindings.devices.length).toBe(4);
    });

    it('with match off only the areas set by hand count', () => {
        const idx = house();
        const entities = [entity('light', 'Licht Wohnzimmer', 'Wohnzimmer'), entity('light', 'Deckenlampe Küche', 'Küche')];
        const {bindings, report} = autoBind(idx, entities, {rooms: {'r-kitchen': {area: 'Küche'}}, devices: []}, {tools, match: false});
        expect(bindings.rooms).toEqual({'r-kitchen': {area: 'Küche'}});
        expect(report.unmatched).toEqual(expect.arrayContaining(['Wohnzimmer', 'Schlafzimmer']));
        expect(bindings.devices.map(d => d.label)).toEqual(['Deckenlampe Küche']);
        expect(report.withoutRoom.map(e => e.name)).toEqual(['Licht Wohnzimmer']);
    });

    it('falls back to another family when the chosen one has no card', () => {
        const t = {...tools, resolveTag: (c, f) => (f === 'metro' ? `feezal-element-metro-${c}` : null)};
        expect(bindEntity(entity('lock', 'Tür', 'x'), {family: 'glass'}, t).tag).toBe('feezal-element-metro-lock');
        expect(bindEntity(entity('lock', 'Tür', 'x'), {}, {...t, resolveTag: () => null})).toBeNull();
    });
});

describe('live state', () => {
    let conn;
    beforeEach(() => {
        const subs = new Map();
        conn = {
            published: [],
            sub(topic, cb) {
                (subs.get(topic) || subs.set(topic, new Set()).get(topic)).add(cb);
                return {topic, cb};
            },
            unsubscribe(s) {
                subs.get(s.topic)?.delete(s.cb);
            },
            pub(topic, payload) {
                this.published.push([topic, payload]);
            },
            deliver(topic, payload) {
                for (const cb of subs.get(topic) || []) cb({topic, payload});
            },
            count: () => [...subs.values()].reduce((n, s) => n + s.size, 0),
        };
        globalThis.feezal = {isEditor: false, connection: conn};
    });

    const live = (def, n = {c: 0}) => {
        const d = new DeviceBinding({room: null, node: null, label: def.fn, ...def}, () => n.c++);
        d.connect();
        return d;
    };

    it('a light through the light controller: state, toggle, off', () => {
        const n = {c: 0};
        const d = live({id: 'l', fn: 'light', attrs: {subscribe: 'l', 'publish-state': 'l/set', 'subscribe-brightness': 'l/b', 'payload-on': 'ON', 'payload-off': 'OFF'}}, n);
        conn.deliver('l', 'ON');
        conn.deliver('l/b', '40');
        expect(d.state).toMatchObject({on: true, level: 0.4});
        expect(n.c).toBeGreaterThan(0);
        expect(d.tapAction).toBe('toggle');
        expect(d.off()).toBe(true);
        expect(conn.published).toEqual([['l/set', 'OFF']]);
        expect(d.off()).toBe(false);
        d.disconnect();
        expect(conn.count()).toBe(0);
    });

    it('contacts, covers, locks, presence, temperature and plain switches', () => {
        const c = live({id: 'c', fn: 'contact', attrs: {subscribe: 'c', 'payload-open': 'true', 'payload-tilted': 'tilt'}});
        conn.deliver('c', 'tilt');
        expect(c.state).toEqual({contact: 'tilted'});
        expect(c.tapAction).toBeNull();
        const blind = live({id: 'b', fn: 'blind', attrs: {'payload-mode': 'separate', 'subscribe-position': 'b/p', 'publish-command': 'b/set'}});
        conn.deliver('b/p', '30');
        expect(blind.state.position).toBe(30);
        blind.toggle();
        expect(conn.published.at(-1)).toEqual(['b/set', 'CLOSE']);
        const lock = live({id: 'k', fn: 'lock', label: 'Haustür', attrs: {subscribe: 'k', publish: 'k/set'}});
        conn.deliver('k', 'LOCKED');
        expect(lock.tapAction).toBe('confirm');
        expect(lock.confirmText()).toEqual({question: 'Unlock Haustür?', action: 'Unlock'});
        lock.toggle();
        expect(conn.published.at(-1)).toEqual(['k/set', 'UNLOCK']);
        const garage = live({id: 'g', fn: 'garage', label: 'Garage', attrs: {'payload-mode': 'separate', 'subscribe-position': 'g/p', 'publish-command': 'g/set'}});
        conn.deliver('g/p', '0');
        expect(garage.confirmText()).toEqual({question: 'Open Garage?', action: 'Open'});
        const p = live({id: 'p', fn: 'presence', attrs: {subscribe: 'p', 'payload-active': 'ON'}});
        conn.deliver('p', 'ON');
        expect(p.state).toEqual({active: true});
        const t = live({id: 't', fn: 'temperature', component: 'sensor', attrs: {subscribe: 't', 'message-property': 'payload.temperature'}});
        conn.deliver('t', {temperature: 21.5});
        expect(t.state).toEqual({value: 21.5});
        const s = live({id: 's', fn: 'switch', attrs: {subscribe: 's', publish: 's/set', 'payload-on': 'ON', 'payload-off': 'OFF'}});
        conn.deliver('s', 'ON');
        expect(s.isOn).toBe(true);
        s.toggle();
        expect(conn.published.at(-1)).toEqual(['s/set', 'OFF']);
        expect(s.isOn).toBe(false);
    });

    it('never publishes in the editor', () => {
        globalThis.feezal.isEditor = true;
        const s = live({id: 's', fn: 'switch', attrs: {subscribe: 's', publish: 's/set'}});
        conn.deliver('s', 'ON');
        s.toggle();
        expect(s.off()).toBe(false);
        expect(conn.published).toEqual([]);
    });

    it('summarises the house and a storey', () => {
        const idx = house();
        const a = live({id: 'a', fn: 'light', node: 'lamp-1', attrs: {subscribe: 'a', 'payload-on': 'ON'}});
        const b = live({id: 'b', fn: 'contact', node: 'win-1', attrs: {subscribe: 'b', 'payload-open': 'ON'}});
        const c = live({id: 'c', fn: 'light', room: 'r-bed', attrs: {subscribe: 'c', 'payload-on': 'ON'}});
        conn.deliver('a', 'ON');
        conn.deliver('b', 'ON');
        conn.deliver('c', 'ON');
        const all = summarize([a, b, c], idx);
        expect(summaryText(all)).toEqual(['2 lights on', '1 open']);
        expect(all.off.map(d => d.id)).toEqual(['a', 'c']);
        expect(summarize([a, b, c], idx, 1).lights).toBe(1);
        expect(storeyOf(c.def, idx)).toBe(1);
        expect(devicesOfRoom({devices: [a.def, b.def, c.def]}, idx, 'r-living').map(d => d.id)).toEqual(['a', 'b']);
    });

    it('a switch reads a JSON state without message-property (hm2mqtt {"val": …}) and with one', () => {
        const s = live({id: 's', fn: 'switch', attrs: {subscribe: 's', publish: 's/set', 'payload-on': 'true', 'payload-off': 'false'}});
        conn.deliver('s', {val: true, ts: 1});
        expect(s.isOn).toBe(true);
        conn.deliver('s', {val: false, ts: 2});
        expect(s.isOn).toBe(false);
        conn.deliver('s', {state: true});
        expect(s.isOn).toBe(true);
        conn.deliver('s', 'false');
        expect(s.isOn).toBe(false);
        const m = live({id: 'm', fn: 'switch', attrs: {subscribe: 'm', 'message-property': 'payload.on', 'payload-on': 'ON'}});
        conn.deliver('m', {on: 'ON', val: false});
        expect(m.isOn).toBe(true);
        const t = live({id: 't', fn: 'temperature', component: 'sensor', attrs: {subscribe: 't'}});
        conn.deliver('t', {val: 20.5});
        expect(t.state).toEqual({value: 20.5});
        // the controllers too: a contact from hm2mqtt without message-property
        const c = live({id: 'c', fn: 'contact', attrs: {subscribe: 'c', 'payload-open': 'true'}});
        conn.deliver('c', {val: true, ts: 3});
        expect(c.state).toEqual({contact: 'open'});
    });

    it('a switch on lamps is a light: it counts as one, lights its rooms; a switch on furniture stays a device', () => {
        const idx = house();
        const relay = live({id: 'r', fn: 'switch', nodes: ['lamp-1', 'lamp-2'], attrs: {subscribe: 'r', publish: 'r/set', 'payload-on': 'true'}});
        const plug = live({id: 'p', fn: 'switch', room: 'r-bed', attrs: {subscribe: 'p', publish: 'p/set', 'payload-on': 'ON'}});
        expect(isLight(relay.def, idx)).toBe(true);
        expect(isLight(plug.def, idx)).toBe(false);
        conn.deliver('r', {val: true});
        conn.deliver('p', 'ON');
        expect(summaryText(summarize([relay, plug], idx))).toEqual(['1 light on', '1 device on']);
        const tints = roomTints([relay.def, plug.def], new Map([['r', relay.state], ['p', plug.state]]), idx);
        expect([...tints.keys()].sort()).toEqual(['r-kitchen', 'r-living']);
        expect(tints.get('r-living')).toMatchObject({kind: 'light', level: 1});
        expect(lightState(relay.def, relay.state)).toEqual({on: true, level: 1, color: null});
    });

    it('scales temperatures', () => {
        expect(parseRange('17, 23')).toEqual([17, 23]);
        expect(parseRange('x')).toEqual([18, 24]);
        expect(temperatureFraction(21, [18, 24])).toBe(0.5);
        expect(temperatureFraction(30, [18, 24])).toBe(1);
        expect(temperatureFraction(null)).toBeNull();
    });
});

describe('the sun', () => {
    it('stands high at noon in summer and below the horizon at night (Berlin)', () => {
        const noon = solarPosition(new Date('2026-06-21T11:10:00Z'), 52.5, 13.4);
        expect(noon.elevation).toBeGreaterThan(58);
        expect(noon.elevation).toBeLessThan(62);
        expect(Math.abs(noon.azimuth - 180)).toBeLessThan(8);
        expect(solarPosition(new Date('2026-12-21T23:00:00Z'), 52.5, 13.4).elevation).toBeLessThan(-50);
        const morning = solarPosition(new Date('2026-03-20T06:00:00Z'), 52.5, 13.4);
        expect(morning.azimuth).toBeGreaterThan(80);
        expect(morning.azimuth).toBeLessThan(110);
    });

    it('turns with the plan\'s north and fades at twilight', () => {
        const east = sunDirection({elevation: 0, azimuth: 90}, 0);
        expect(east[0]).toBeCloseTo(1);
        expect(east[2]).toBeCloseTo(0);
        const south = sunDirection({elevation: 0, azimuth: 180}, 0);
        expect(south[2]).toBeCloseTo(1); // the plan's bottom
        const turned = sunDirection({elevation: 0, azimuth: 0}, Math.PI / 2); // north to the right
        expect(turned[0]).toBeCloseTo(1);
        expect(daylight(30)).toEqual({sun: 1, sky: 1});
        expect(daylight(-10).sun).toBe(0);
        expect(daylight(-10).sky).toBeCloseTo(0.35);
        expect(compassPlace({latitude: Math.PI / 4, longitude: 0, northDirection: 0.5})).toEqual({latitude: 45, longitude: 0, north: 0.5});
        expect(compassPlace(null)).toBeNull();
    });

    it('casts shadows by tier: always high, medium on the device\'s word, never low', () => {
        expect(tierShadows('high')).toBe(true);
        expect(tierShadows('high', 'off')).toBe(false);
        expect(tierShadows('medium')).toBe(false);
        expect(tierShadows('medium', 'on')).toBe(true);
        expect(tierShadows('low', 'on')).toBe(false);
    });
});
