import {describe, it, expect} from 'vitest';
import {createRequire} from 'module';

const require = createRequire(import.meta.url);
const tools  = require('../src/ai/tools.js');
const bridge = require('../src/mqtt/bridge.js');

describe('ai/tools — topic query grammar', () => {
    it('parses one keyword', () => {
        expect(tools.parseTopicQuery('kitchen')).toEqual({kw1: 'kitchen', kw2: null, negate: false});
    });
    it('keeps a multi-word keyword1 as one fuzzy phrase (no delimiter)', () => {
        expect(tools.parseTopicQuery('keller licht')).toEqual({kw1: 'keller licht', kw2: null, negate: false});
    });
    it('a comma introduces the segment filter (kw1 may be multi-word)', () => {
        expect(tools.parseTopicQuery('keller licht, set')).toEqual({kw1: 'keller licht', kw2: 'set', negate: false});
    });
    it('a comma + NOT negates the segment filter', () => {
        expect(tools.parseTopicQuery('keller licht, NOT set')).toEqual({kw1: 'keller licht', kw2: 'set', negate: true});
    });
    it('a standalone NOT (no comma) also delimits and negates', () => {
        expect(tools.parseTopicQuery('kitchen NOT set')).toEqual({kw1: 'kitchen', kw2: 'set', negate: true});
    });
    it('returns null for empty input', () => {
        expect(tools.parseTopicQuery('   ')).toBe(null);
    });
});

describe('ai/tools — matchTopics multi-word (order/separator independent)', () => {
    const topics = [
        'zigbee2mqtt/keller_licht/set',
        'zigbee2mqtt/keller_licht',
        'wohnzimmer/licht/keller',        // reversed word order
        'haus/keller-licht',              // hyphen
        'haus/kellerlicht',               // concatenated
        'kueche/licht',                   // only "licht"
        'keller/steckdose',               // only "keller"
    ];
    it('"keller licht" matches every separator/order combination', () => {
        const r = tools.matchTopics(topics, 'keller licht');
        expect(r).toEqual(expect.arrayContaining([
            'zigbee2mqtt/keller_licht/set',
            'zigbee2mqtt/keller_licht',
            'wohnzimmer/licht/keller',
            'haus/keller-licht',
            'haus/kellerlicht',
        ]));
        expect(r).not.toContain('kueche/licht');     // missing "keller"
        expect(r).not.toContain('keller/steckdose');  // missing "licht"
    });
    it('"keller licht, set" narrows to the command topic (exact segment)', () => {
        const r = tools.matchTopics(topics, 'keller licht, set');
        expect(r).toContain('zigbee2mqtt/keller_licht/set');
        expect(r).not.toContain('zigbee2mqtt/keller_licht');
    });
    it('"keller licht, NOT set" excludes the command topic', () => {
        const r = tools.matchTopics(topics, 'keller licht, NOT set');
        expect(r).toContain('zigbee2mqtt/keller_licht');
        expect(r).not.toContain('zigbee2mqtt/keller_licht/set');
    });
});

describe('ai/tools — hasSegment (full topic parts only)', () => {
    it('matches a full segment', () => {
        expect(tools.hasSegment('zigbee2mqtt/lamp/set', 'set')).toBe(true);
    });
    it('is case-insensitive', () => {
        expect(tools.hasSegment('zigbee2mqtt/lamp/SET', 'set')).toBe(true);
    });
    it('does NOT match a partial segment', () => {
        expect(tools.hasSegment('zigbee2mqtt/lamp/reset', 'set')).toBe(false);
        expect(tools.hasSegment('zigbee2mqtt/settings/x', 'set')).toBe(false);
    });
});

describe('ai/tools — fuzzyScore', () => {
    it('scores a contiguous substring above a scattered subsequence', () => {
        const sub = tools.fuzzyScore('lamp', 'livinglampstate');   // substring
        const seq = tools.fuzzyScore('lst', 'livinglampstate');    // subsequence
        expect(sub).toBeGreaterThan(0);
        expect(seq).toBeGreaterThan(0);
        expect(sub).toBeGreaterThan(seq);
    });
    it('returns -1 when not even a subsequence', () => {
        expect(tools.fuzzyScore('xyz', 'livinglamp')).toBe(-1);
    });
});

describe('ai/tools — matchTopics (the worked examples)', () => {
    const topics = [
        'zigbee2mqtt/livingroom_lamp',
        'zigbee2mqtt/livingroom_lamp/set',
        'zigbee2mqtt/livingroom_lamp/availability',
        'zigbee2mqtt/kitchen_lamp/set',
        'shellies/livingroom/relay/0',
        'shellies/livingroom/relay/0/command',
    ];

    it('"livingroom set" (space = one fuzzy phrase) still surfaces the command topic', () => {
        const r = tools.matchTopics(topics, 'livingroom set');
        expect(r).toContain('zigbee2mqtt/livingroom_lamp/set');
        expect(r).not.toContain('zigbee2mqtt/livingroom_lamp');
        expect(r).not.toContain('zigbee2mqtt/kitchen_lamp/set');   // kw1 fuzzy excludes kitchen
    });

    it('"livingroom NOT set" → state topics, set excluded', () => {
        const r = tools.matchTopics(topics, 'livingroom NOT set');
        expect(r).toContain('zigbee2mqtt/livingroom_lamp');
        expect(r).toContain('zigbee2mqtt/livingroom_lamp/availability');
        expect(r).not.toContain('zigbee2mqtt/livingroom_lamp/set');
    });

    it('kw1 is fuzzy across the slash-stripped topic', () => {
        // "livlamp" is a subsequence of "zigbee2mqtt/livingroom_lamp" once slashes are ignored
        const r = tools.matchTopics(topics, 'livlamp');
        expect(r).toContain('zigbee2mqtt/livingroom_lamp');
    });
});

describe('ai/tools — matchDiscovery (whole words over name, device, room, kind, source)', () => {
    const entities = [
        {discovery_id: 'a', name: 'Kitchen Light', component: 'light', config: {state_topic: 'z/kitchen', command_topic: 'z/kitchen/set', device: {name: 'Bulb 1', suggested_area: 'Kitchen'}}},
        {discovery_id: 'b', name: 'Ceiling', component: 'light', config: {state_topic: 'z/ceiling', device: {name: 'Bulb 2', suggested_area: 'Living Room'}}},
        {discovery_id: 'c', name: 'Climate temperature', component: 'sensor', config: {state_topic: 'z/clima', device_class: 'temperature', device: {name: 'Sensor', suggested_area: 'Living Room'}}},
        {discovery_id: 'd', name: 'mia', component: 'untis', source: 'untis', sourceLabel: 'Untis', config: {base_topic: 'untis/status/mia'}},
    ];
    const names = q => tools.matchDiscovery(entities, q).results.map(e => e.name);

    it('finds by name, by room and by kind — every word has to match somewhere', () => {
        expect(names('kitchen light')).toEqual(['Kitchen Light']);
        expect(names('living room')).toEqual(['Ceiling', 'Climate temperature']);
        expect(names('living room light')).toEqual(['Ceiling']);
        expect(names('light')).toEqual(['Kitchen Light', 'Ceiling']);
    });

    it('knows what people call a kind of device', () => {
        expect(names('living room lamp')).toEqual(['Ceiling']);
        expect(names('lampen')).toEqual(['Ceiling', 'Kitchen Light']);          // equal rank: by name
    });

    it('finds the devices of a bridge by the bridge\'s name', () => {
        expect(names('untis')).toEqual(['mia']);
    });

    it('does not match letters in order: "lampe" is not in "climate temperature"', () => {
        expect(names('lampe')).toEqual(['Ceiling', 'Kitchen Light']);
        expect(tools.matchDiscovery(entities, 'zzz')).toEqual({total: 0, results: []});
    });

    it('describes an entity with its room, its topics and the elements made for it', () => {
        const catalogue = {list: [{tag: 'feezal-element-x-light', discovery: {component: 'light'}}], byTag: new Map()};
        expect(tools.describeEntity(entities[0], catalogue)).toEqual({
            name: 'Kitchen Light', kind: 'light', device: 'Bulb 1', room: 'Kitchen',
            config: {state_topic: 'z/kitchen', command_topic: 'z/kitchen/set'},
            elements: ['feezal-element-x-light'],
        });
    });
});

describe('ai/tools — executeTool answers in words a model can act on', () => {
    it('names the tools when asked for one that does not exist', async () => {
        const r = await tools.executeTool('delete_everything', {});
        expect(r.isError).toBe(true);
        expect(r.content).toMatch(/no tool "delete_everything".*get_element.*search_topics/);
    });

    it('says which argument is missing', async () => {
        expect((await tools.executeTool('get_topic_payload', {})).content).toMatch(/needs a "topic"/);
        expect((await tools.executeTool('search_elements', {query: '  '})).content).toMatch(/needs a "query"/);
    });

    it('says so when the editor sent no catalogue', async () => {
        expect((await tools.executeTool('get_element', {tag: 'x'}, {})).content).toMatch(/no element catalogue/);
    });

    it('declares its tools in alphabetical order (the list is part of the cached prompt)', () => {
        const names = tools.TOOL_SPECS.map(t => t.name);
        expect(names).toEqual([...names].sort());
    });
});

describe('bridge — getAllTopics / last payload (U26)', () => {
    it('flattens the trie including a topic that is also a prefix', () => {
        bridge.insertTopic('a/b/c');
        bridge.insertTopic('a/b');          // 'a/b' is both a real topic and a prefix of 'a/b/c'
        const all = bridge.getAllTopics();
        expect(all).toContain('a/b');
        expect(all).toContain('a/b/c');
    });
    it('records and returns the last payload', () => {
        bridge.recordPayload('a/b', {state: 'ON'}, '{"state":"ON"}', true);
        const rec = bridge.getLastPayload('a/b');
        expect(rec.payload).toEqual({state: 'ON'});
        expect(rec.retained).toBe(undefined);   // stored as .retain
        expect(rec.retain).toBe(true);
        expect(bridge.getLastPayload('nope')).toBe(null);
    });
});
