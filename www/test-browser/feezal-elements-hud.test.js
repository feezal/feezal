/**
 * HUD family behaviour tests — live values, thresholds, history, status lists, the rack and the
 * network map, driven over the in-page bus. Two properties matter beyond the looks: a payload must
 * never be able to bring a link of its own, and a source that went silent must be visible.
 */
import {describe, it, expect, beforeEach} from 'vitest';
import '@feezal/feezal-elements-hud';
import {timeTicks} from '@feezal/feezal-elements-hud/feezal-element-hud-chart.js';
import {rings, streams, streamWidth} from '@feezal/feezal-elements-hud/feezal-element-hud-topology.js';
import {toState, worstState, thresholdState, fillTemplate, safeHref, asList, pick} from '@feezal/feezal-elements-hud/hud-shared.js';
import {setupFeezal, mount} from './helpers.js';

let feezal;
beforeEach(() => {
    feezal = setupFeezal();
    pick.set(null);
});

const make = (tag, attrs, style = 'position: absolute; left: 0; top: 0; width: 600px; height: 300px;') =>
    mount(`feezal-element-hud-${tag}`, {style, ...attrs});
const send = async (el, topic, payload) => {
    feezal.connection.deliver(topic, typeof payload === 'string' ? payload : JSON.stringify(payload));
    await el.updateComplete;
};
const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const text = node => node.textContent.replace(/\s+/g, ' ').trim();

describe('hud-shared', () => {
    it('reads states from words, booleans and plugin exit codes', () => {
        expect(['online', true, 0, 'Degraded', 1, 'DOWN', false, 2, 'stopped', 3, 'whatever', null].map(toState))
            .toEqual(['ok', 'ok', 'ok', 'warning', 'warning', 'critical', 'critical', 'critical', 'off', 'unknown', 'unknown', 'unknown']);
        expect(worstState(['ok', 'unknown', 'warning', 'off'])).toBe('warning');
        expect(worstState([])).toBe('ok');
    });

    it('judges thresholds in both directions', () => {
        expect([84, 85, 95].map(v => thresholdState(v, 85, 95))).toEqual(['ok', 'warning', 'critical']);
        expect([30, 20, 10].map(v => thresholdState(v, 20, 10))).toEqual(['ok', 'warning', 'critical']);
        expect(thresholdState(99, undefined, undefined)).toBe('ok');
        expect(thresholdState(NaN, 1, 2)).toBe('unknown');
    });

    it('fills templates from the payload, a missing field is a dash', () => {
        expect(fillTemplate('{value} devices', 7)).toBe('7 devices');
        expect(fillTemplate('{cpu.load:1} % of {name}', {cpu: {load: '12.34'}, name: 'a'})).toBe('12.3 % of a');
        expect(fillTemplate('{gone}|{cpu.load}', {})).toBe('–|–');
    });

    it('lets only web addresses and paths through as links', () => {
        expect(['https://example.org/', '/viewer/a', '#/b'].map(safeHref)).toEqual(['https://example.org/', '/viewer/a', '#/b']);
        expect(['javascript:alert(1)', ' JavaScript:x', 'data:text/html,x', '//example.org', '', null].map(safeHref)).toEqual(['', '', '', '', '', '']);
    });

    it('survives lists that are none', () => {
        expect(['{', '"a"', '{"a":1}', null, '[1,null,{"a":1}]'].map(asList)).toEqual([[], [], [], [], [{a: 1}]]);
    });
});

describe('hud-stat', () => {
    it('shows a number with label and state', async () => {
        const el = await make('stat', {subscribe: 'lab/faults', label: 'faults', critical: '1'});
        expect(text($(el, 'b'))).toBe('–');
        await send(el, 'lab/faults', '0');
        expect($(el, '.row').className).toContain('ok');
        await send(el, 'lab/faults', '3');
        expect(text($(el, '.row'))).toBe('3faults');
        expect($(el, '.glyph').classList.contains('critical')).toBe(true);
    });

    it('as an age counts from the timestamp and turns red when it gets old', async () => {
        const el = await make('stat', {subscribe: 'lab/updated', format: 'age', warning: '120', critical: '600'});
        await send(el, 'lab/updated', String(Date.now() - 5000));
        expect($(el, '.row').className).toContain('ok');
        await send(el, 'lab/updated', String(Math.round(Date.now() / 1000) - 3 * 86400));
        expect($(el, '.row').className).toContain('critical');
        expect(text($(el, 'b'))).toMatch(/^3\D/);
    });

    it('as an age reads 0 as never', async () => {
        const el = await make('stat', {subscribe: 'lab/updated', format: 'age', critical: '600'});
        await send(el, 'lab/updated', '0');
        expect(text($(el, 'b'))).toBe('–');
        expect($(el, '.row').className).toContain('critical');
    });
});

describe('availability', () => {
    const source = {'subscribe-availability': 'lab/connected', 'message-property-availability': 'payload', 'payload-available': '2', 'payload-unavailable': '0'};

    it('fades an element whose source is gone and brings it back', async () => {
        const el = await make('gauge', {subscribe: 'lab/cpu', 'message-property': 'payload.val', ...source});
        await send(el, 'lab/connected', '2');
        expect(getComputedStyle(el).opacity).toBe('1');
        await send(el, 'lab/connected', '0');
        expect(Number(getComputedStyle(el).opacity)).toBeLessThan(0.5);
        await send(el, 'lab/connected', '2');
        expect(getComputedStyle(el).opacity).toBe('1');
    });

    it('an age turns red instead of fading, however fresh its value looks', async () => {
        const el = await make('stat', {subscribe: 'lab/updated', format: 'age', critical: '600', ...source});
        await send(el, 'lab/updated', String(Date.now()));
        await send(el, 'lab/connected', '0');
        expect(getComputedStyle(el).opacity).toBe('1');
        expect($(el, '.row').className).toContain('critical');
    });

    it('says that an empty path follows message-property, and shows no default that is none', () => {
        const spec = customElements.get('feezal-element-hud-list').feezal.attributes.find(a => a.name === 'message-property-availability');
        expect(spec.default).toBeUndefined();
        expect(spec.help).toContain('message-property');
        expect(spec.section).toBe('Availability');
    });

    it('is offered by every element of the family that has a source', () => {
        for (const tag of ['panel', 'stat', 'gauge', 'chart', 'list', 'strip', 'rack', 'topology', 'bars', 'channels']) {
            const names = customElements.get(`feezal-element-hud-${tag}`).feezal.attributes.map(a => a.name || a);
            expect(names, tag).toContain('subscribe-availability');
            expect(names, tag).toContain('message-property-availability');
        }
    });
});

describe('hud-gauge', () => {
    it('shows value and state, and nothing for a payload that is no number', async () => {
        const el = await make('gauge', {subscribe: 'lab/disk', label: 'disk', warning: '85', critical: '95'});
        await send(el, 'lab/disk', '96.4');
        expect(text(el.shadowRoot)).toContain('96');
        expect(el.shadowRoot.querySelector('.critical')).toBeTruthy();
        await send(el, 'lab/disk', 'n/a');
        expect(text(el.shadowRoot)).toContain('–');
        expect(el.shadowRoot.querySelector('.critical')).toBeNull();
    });
});

describe('hud-panel', () => {
    it('fills its note from the topic and links only its title', async () => {
        const el = await make('panel', {title: 'Node A', note: '{guests} guests', subscribe: 'lab/node', href: 'https://example.org/'});
        await send(el, 'lab/node', {guests: 4});
        expect(text($(el, 'small'))).toBe('4 guests');
        expect($(el, 'h2 a').getAttribute('href')).toBe('https://example.org/');
        expect($(el, '.frame')).toBeTruthy();
        el.frame = 'none';
        el.href = 'javascript:alert(1)';
        await el.updateComplete;
        expect($(el, '.frame')).toBeNull();
        expect($(el, 'a')).toBeNull();
    });
});

describe('hud-chart', () => {
    const now = 1750000000000;
    const series = (name, values) => ({name, points: values.map((v, i) => [now + i * 600000, v])});

    it('draws at most two series, with their last values at the line ends', async () => {
        const el = await make('chart', {subscribe: 'lab/net', unit: 'MB'});
        await expect.poll(() => el._size?.w).toBe(600);
        await send(el, 'lab/net', {series: [series('down', [1, 9, 4]), series('up', [1, 1, 2]), series('more', [5, 5, 5])]});
        expect($$(el, '.line')).toHaveLength(2);
        expect($$(el, '.now').map(text)).toEqual(['4down', '2up']);
        const [a, b] = $$(el, '.now').map(t => Number(t.getAttribute('y')));
        expect(Math.abs(a - b)).toBeGreaterThanOrEqual(26);
    });

    it('drops points that are none and draws nothing from a broken payload', async () => {
        const el = await make('chart', {subscribe: 'lab/net', compact: ''});
        await expect.poll(() => el._size?.w).toBe(600);
        await send(el, 'lab/net', {series: [{name: 'a', points: [[now, 1], [now + 1000, null], 'x', [now + 2000, 2]]}]});
        expect($(el, '.line').getAttribute('d').match(/[ML]/g)).toHaveLength(2);
        await send(el, 'lab/net', '{broken');
        expect($(el, '.line')).toBeNull();
    });

    it('puts time ticks on round local times', () => {
        const from = new Date(2026, 0, 5, 12, 40).getTime();
        const ticks = timeTicks(from, from + 6 * 3600000, 6).map(t => new Date(t));
        expect(ticks.length).toBeGreaterThan(3);
        expect(ticks.length).toBeLessThanOrEqual(7);
        expect(ticks.every(t => t.getMinutes() === 0)).toBe(true);
    });
});

describe('hud-list', () => {
    const items = [{name: 'wiki', state: 'ok', value: 42, unit: 'ms'}, {name: 'mail', state: 'critical', href: 'https://evil.example/'}, {name: 'git', state: 'warning'}];

    it('sorts problems first and limits the entries', async () => {
        const el = await make('list', {subscribe: 'lab/services', sort: 'state', 'max-items': '2'});
        await send(el, 'lab/services', items);
        expect($$(el, '.name').map(text)).toEqual(['mail', 'git']);
    });

    it('takes links from its attribute only, never from the payload', async () => {
        const el = await make('list', {subscribe: 'lab/services', links: JSON.stringify([{name: 'wiki', href: 'https://example.org/wiki'}])});
        await send(el, 'lab/services', items);
        expect($$(el, 'a').map(a => a.getAttribute('href'))).toEqual(['https://example.org/wiki']);
        expect(text($(el, '.value'))).toBe('42 ms');
    });

    it('says so when the list is empty', async () => {
        const el = await make('list', {subscribe: 'lab/services', 'empty-text': 'all quiet'});
        await send(el, 'lab/services', []);
        expect(text($(el, '.empty'))).toBe('all quiet');
    });
});

describe('hud-strip', () => {
    it('keeps the newest cells and aligns shorter rows at the right', async () => {
        const el = await make('strip', {subscribe: 'lab/nights', 'max-cells': '3'});
        const cells = (...states) => states.map(state => ({state}));
        await send(el, 'lab/nights', {rows: [{name: 'files', cells: cells('ok', 'ok', 'ok', 'critical')}, {name: 'copy', cells: cells('ok')}]});
        const rows = $$(el, '.row').map(r => [...r.querySelectorAll('b')].map(b => b.classList[0]));
        expect(rows).toEqual([['ok', 'ok', 'critical'], ['unknown', 'unknown', 'ok']]);
    });
});

describe('hud-rack', () => {
    it('draws every unit, tall devices once, and lights from the topics', async () => {
        const el = await make('rack', {units: '4', items: JSON.stringify([
            {u: 4, name: 'router', topic: 'lab/router'},
            {u: 1, height: 2, name: 'server', topic: 'lab/server'},
        ])});
        expect($$(el, '.no')).toHaveLength(4);
        expect($$(el, '.unit')).toHaveLength(3);
        expect($(el, '.led').classList.contains('unknown')).toBe(true);
        await send(el, 'lab/router', 'online');
        await send(el, 'lab/server', {state: 'critical', ports: ['up', 'down']});
        expect($$(el, '.led').map(l => l.classList[1])).toEqual(['ok', 'critical']);
        expect($$(el, '.ports i')).toHaveLength(2);
    });
});

describe('hud-topology', () => {
    const nodes = [
        {id: 'core', label: 'router', x: 50, y: 40, shape: 'core'},
        {id: 'a', label: 'node a', x: 20, y: 70, shape: 'cluster', topic: 'lab/node/a', href: 'https://example.org/'},
        {id: 'b', label: 'store', x: 80, y: 20, topic: 'lab/store', text: '{value} %'},
    ];
    const attrs = {nodes: JSON.stringify(nodes), links: JSON.stringify([{from: 'core', to: 'a'}, {from: 'core', to: 'b'}, {from: 'core', to: 'gone'}])};
    const state = (el, id) => $(el, `[data-node="${id}"]`).getAttribute('class');

    it('draws nodes, links and one dot per guest', async () => {
        const el = await make('topology', attrs);
        expect($$(el, '.wire')).toHaveLength(2);
        expect(state(el, 'a')).toContain('is-unknown');
        await send(el, 'lab/node/a', {state: 'ok', items: [{name: 'g1', state: 'ok'}, {name: 'g2', state: 'critical'}, {name: 'g3', state: 'off'}]});
        expect(state(el, 'a')).toContain('is-ok');
        expect($$(el, '.dot')).toHaveLength(3);
        expect($$(el, '.pulse')).toHaveLength(1);
        await send(el, 'lab/store', '86');
        expect(text($(el, '[data-node="b"]'))).toContain('86 %');
    });

    it('cuts the link to a node that is down', async () => {
        const el = await make('topology', attrs);
        await send(el, 'lab/store', 'offline');
        expect(state(el, 'b')).toContain('is-critical');
        expect($$(el, '.cut')).toHaveLength(1);
    });

    it('follows topics that change while editing and lets go of the old ones', async () => {
        const el = await make('topology', attrs);
        await send(el, 'lab/store', 'online');
        el.nodes = JSON.stringify([{...nodes[2], topic: 'lab/other'}]);
        await el.updateComplete;
        await send(el, 'lab/store', 'offline');
        expect(state(el, 'b')).toContain('is-unknown');
        await send(el, 'lab/other', 'offline');
        await el.updateComplete;
        expect(state(el, 'b')).toContain('is-critical');
    });

    it('names a node from its topic, and leaves it and its links out without a name', async () => {
        const el = await make('topology', {
            nodes: JSON.stringify([{id: 'a', label: '{name}', x: 20, y: 10, shape: 'pill', topic: 'lab/net', property: 'payload.val.0'},
                {id: 'b', label: '{name}', x: 60, y: 10, shape: 'pill', topic: 'lab/net', property: 'payload.val.1'}, {id: 'c', label: 'Net', x: 40, y: 60, shape: 'box'}]),
            links: JSON.stringify([{from: 'a', to: 'c', topic: 'lab/net', property: 'payload.val.0'}, {from: 'b', to: 'c', topic: 'lab/net', property: 'payload.val.1'}])});
        const arrive = payload => {
            feezal.connection.deliver('lab/net', payload); // an object, as from the broker
            return el.updateComplete;
        };
        const names = () => $$(el, '[data-node]').map(n => n.dataset.node).join();
        expect(names()).toBe('c');
        await arrive({val: [{name: 'Films – more', forward: 6, back: 1}, null]});
        expect(names()).toBe('a,c');
        expect(text($(el, '[data-node="a"]'))).toBe('Films – more');
        expect($$(el, '[data-link]').map(n => n.dataset.link)).toEqual(['a-c']);
        await arrive({val: []});
        expect(names()).toBe('c');
        expect($$(el, '.wire').length).toBe(0);
    });

    it('shows two ways out: the one in use has a badge and the streams, the other steps back', async () => {
        const way = (id, x) => ({id, label: id, x, y: 40, shape: 'box', topic: 'lab/ways', property: `payload.${id}`, text: '{word}|{down:0} / {up:0}', badge: 'in use'});
        const el = await make('topology', {
            nodes: JSON.stringify([way('dsl', 60), way('lte', 20), {id: 'net', label: 'net', x: 40, y: 5, shape: 'pill'}]),
            links: JSON.stringify(['dsl', 'lte'].map(id => ({from: 'net', to: id, topic: 'lab/ways', property: `payload.${id}.net`, optional: true})))});
        expect($$(el, '.wire')).toHaveLength(0);
        const ways = used => Object.fromEntries(['dsl', 'lte'].map(id => [id, {state: 'ok', active: id === used, word: 'up', down: 283, up: 47, net: id === used ? {forward: 5, back: 1} : null}]));
        const shown = async used => {
            feezal.connection.deliver('lab/ways', ways(used));
            await el.updateComplete;
            return [$$(el, '[data-link]').map(n => n.dataset.link).join(), $$(el, '.badge').length, state(el, 'dsl').includes('idle'), state(el, 'lte').includes('idle')];
        };
        expect(await shown('dsl')).toEqual(['net-dsl', 1, false, true]);
        expect(text($(el, '[data-node="dsl"]'))).toMatch(/up ?283 \/ 47/);
        expect(text($$(el, '.rate')[0])).toBe('6.0');
        el.links = el.links.replaceAll('"optional":true', '"optional":true,"bare":true');
        expect(await shown('lte')).toEqual(['net-lte', 1, true, false]);
        expect($$(el, '.rate')).toHaveLength(0);
        expect($(el, '[data-node="lte"] .badge')).toBeTruthy();
        // two lines make a taller box than one
        expect(Number($(el, '[data-node="dsl"] .shape').getAttribute('height'))).toBe(80);
    });

    it('puts a zone behind the links', async () => {
        const el = await make('topology', {nodes: JSON.stringify([{id: 'a', x: 10, y: 10}, {id: 'b', x: 90, y: 10}, {id: 'z', label: 'outside', shape: 'zone', x: 50, y: 10, w: 100, h: 20}]),
            links: JSON.stringify([{from: 'a', to: 'b'}])});
        const zone = $(el, '.zone');
        expect(text(zone)).toBe('outside');
        expect([...zone.querySelector('rect').attributes].filter(a => a.name === 'width' || a.name === 'x').map(a => a.value)).toEqual(['0', '1080']);
        expect(zone.compareDocumentPosition($(el, '.wire')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect($(el, 'svg').getAttribute('aria-label')).not.toContain('outside');
    });

    it('draws a switch with its ports and scales a node', async () => {
        const el = await make('topology', {nodes: JSON.stringify([{id: 's', label: 'switch', x: 50, y: 50, shape: 'switch', ports: 8, used: 3}, {id: 'd', x: 20, y: 20, size: 0.6}])});
        expect($$(el, '.port')).toHaveLength(8);
        expect($$(el, '.port.on')).toHaveLength(3);
        expect($(el, '[data-node="d"] g').getAttribute('transform')).toBe('scale(0.6)');
    });

    it('reads what flows: numbers or kinds, no reading is not nothing', () => {
        expect(streams({forward: 3, back: 0})).toEqual([{v: 3, kind: 1, back: false}]);
        expect(streams({forward: [1, 2], back: [0, 0, 4]}).map(l => [l.v, l.kind, l.back])).toEqual([[1, 1, false], [2, 2, false], [4, 3, true]]);
        expect(streams({forward: 0, back: 0})).toEqual([]);
        expect([null, 5, {}, undefined].map(v => streams(v ?? null))).toEqual([null, null, null, null]);
        expect(streamWidth(100)).toBeGreaterThan(streamWidth(10));
    });

    it('shows a lane per direction and kind, and keeps links without a reading still', async () => {
        const el = await make('topology', {unit: 'Mbit/s', nodes: attrs.nodes, links: JSON.stringify([
            {from: 'core', to: 'a', topic: 'lab/links', property: 'payload.trunk'}, {from: 'core', to: 'b', topic: 'lab/links', property: 'payload.quiet'}])});
        const deliver = async value => { feezal.connection.deliver('lab/links', value); await el.updateComplete; };
        await deliver({trunk: {forward: [10, 2], back: [1, 0]}, quiet: null});
        expect($$(el, '.wire')).toHaveLength(2);
        expect($$(el, '.flow')).toHaveLength(3);
        expect($$(el, '.k2')).toHaveLength(1);
        expect($$(el, '.rate').map(text)).toEqual(['13']);
        $(el, '.reach').dispatchEvent(new PointerEvent('pointermove'));
        await el.updateComplete;
        expect(text($(el, '.tip'))).toMatch(/router – node a.*→ 12.*← 1[.,]0 Mbit\/s/);
        await deliver({trunk: null, quiet: null});
        expect($$(el, '.flow')).toHaveLength(0);
    });

    it('spreads any number of guests over rings without losing one', () => {
        for (const count of [0, 1, 10, 11, 18, 31, 36, 60]) {
            expect(rings(count).reduce((sum, [, n]) => sum + n, 0), String(count)).toBe(count);
        }
    });
});

describe('hud-bars', () => {
    it('has room for values with a longer unit, the bars stay equally long', async () => {
        for (const note of [{}, {note: '{of} total'}]) {
            const el = await make('bars', {subscribe: 'm/b', ...note});
            await send(el, 'm/b', [{name: 'a', value: 1250, unit: 'Mbit/s', of: 9}, {name: 'b', value: 9, unit: '%', of: 9}]);
            const edge = $(el, 'ul').getBoundingClientRect().right;
            const values = $$(el, 'b').map(b => { const r = document.createRange(); r.selectNodeContents(b); return r.getBoundingClientRect(); });
            for (const v of values) expect(v.right).toBeLessThanOrEqual(edge + 0.5);
            const [one, two] = $$(el, '.bar').map(b => b.getBoundingClientRect());
            expect(one.width).toBe(two.width);
            for (const v of values) expect(v.left).toBeGreaterThanOrEqual(one.right);
        }
    });

    it('writes a note from the fields of the row, a dash for what is missing', async () => {
        const el = await make('bars', {subscribe: 'lab/fill', max: '100', note: '{used:1} / {total:1} TB'});
        await send(el, 'lab/fill', {items: [{name: 'a', value: 50, used: 1, total: 2.04}, {name: 'b', value: null, used: 1.5, total: null}]});
        const notes = $$(el, '.note').map(text);
        expect(notes[0]).toMatch(/^1[.,]0 \/ 2[.,]0 TB$/);
        expect(notes[1]).toMatch(/^1[.,]5 \/ – TB$/);
    });

    it('draws shares of the maximum or of the largest, and a dash without a reading', async () => {
        const rows = [{name: 'a', value: 95, unit: '%', state: 'critical'}, {name: 'b', value: 47.5, series: 2}, {name: 'c', value: null, state: 'unknown'}];
        const el = await make('bars', {subscribe: 'lab/fill', max: '100'});
        await send(el, 'lab/fill', rows);
        const widths = () => $$(el, '.bar i').map(i => i.style.width);
        expect(widths()).toEqual(['95%', '47.5%', '0%']);
        expect($$(el, 'b').map(text)).toEqual(['95 %', expect.stringMatching(/^4[78]$/), '–']);
        expect($$(el, '.critical')).toHaveLength(1);
        expect($$(el, '.two')).toHaveLength(1);
        el.max = undefined;
        await el.updateComplete;
        expect(widths()[0]).toBe('100%');
        await send(el, 'lab/fill', []);
        expect($(el, 'ul')).toBeNull();
    });
});

describe('hud-channels', () => {
    it('shows rate, history and counts; a zero is quiet', async () => {
        const el = await make('channels', {subscribe: 'lab/radios'});
        await send(el, 'lab/radios', [
            {name: 'radio', detail: '9 devices', value: 33, unit: '/min', history: [1, 2, 3], counts: [
                {icon: 'unreachable', state: 'critical', value: 2, names: ['x', 'y']}, {icon: 'battery', state: 'warning', value: 0}]},
            {name: 'bus', value: null}]);
        expect($$(el, 'li')).toHaveLength(2);
        expect($$(el, 'rect').length).toBeGreaterThanOrEqual(3);
        expect($(el, '.counts .critical').title).toBe('x, y');
        expect($$(el, '.counts .none')).toHaveLength(1);
        expect(text($$(el, 'li')[1])).toContain('–');
    });
});

describe('hud-list, only problems', () => {
    const list = states => states.map((state, i) => ({name: `s${i}`, state}));
    it('leaves out what is fine and opens the whole list on request', async () => {
        const el = await make('list', {subscribe: 'lab/services', 'problems-only': '', summary: '{ok} of {total} ok', 'max-items': '3', 'more-text': '{n} more', 'empty-text': 'all fine'});
        await send(el, 'lab/services', list(['ok', 'critical', 'ok']));
        expect($$(el, 'li')).toHaveLength(1);
        expect(text($(el, '.summary'))).toBe('2 of 3 ok');
        $(el, '.summary').click();
        await el.updateComplete;
        expect($$(el, '.all li')).toHaveLength(3);
        expect(getComputedStyle(el).overflow).toBe('visible');
        window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
        await el.updateComplete;
        expect($(el, '.all')).toBeNull();
        await send(el, 'lab/services', list(['critical', 'critical', 'warning', 'warning']));
        expect($$(el, 'li')).toHaveLength(2);
        expect(text(el.shadowRoot)).toContain('2 more');
        await send(el, 'lab/services', list(['ok']));
        expect(text($(el, '.empty'))).toBe('all fine');
        expect($$(el, 'li')).toHaveLength(0);
    });
});

describe('picking a stream or a kind', () => {
    const nodes = ['net', 'router', 'sw', 'tv', 'nas'].map((id, i) => ({id, x: 10 + i * 20, y: 50, shape: 'switch', ports: 2, used: 1, topic: `lab/${id}`}));
    const links = [{from: 'net', to: 'router', topic: 'lab/l', property: 'payload.a'}, {from: 'router', to: 'sw', topic: 'lab/l', property: 'payload.b'},
        {from: 'sw', to: 'tv'}, {from: 'sw', to: 'nas', topic: 'lab/l', property: 'payload.c'}];
    const setup = async () => {
        const map = await make('topology', {nodes: JSON.stringify(nodes), links: JSON.stringify(links), unit: 'Mbit/s'});
        feezal.connection.deliver('lab/l', {a: {forward: [8, 0, 0], back: 0}, b: {forward: [5, 3, 0], back: 0}, c: {forward: [0, 2, 0], back: 0}});
        const list = await make('bars', {subscribe: 'lab/top', stacked: ''});
        await send(list, 'lab/top', [{name: 'net → tv', value: 5, series: 1, trace: ['net', 'router', 'sw', 'tv']}, {name: 'plain', value: 1}]);
        const legend = await make('legend', {items: JSON.stringify([{label: 'Internet', kind: 1}, {label: 'house', kind: 2}, {label: 'no meter', kind: 0}])});
        await map.updateComplete;
        const settled = () => Promise.all([map, list, legend].map(e => e.updateComplete));
        return {map, list, legend, settled};
    };

    it('shows one stream along its whole way, also where nobody measures', async () => {
        const {map, list, settled} = await setup();
        expect($$(list, '[role=button]')).toHaveLength(1);
        $(list, 'li').click();
        await settled();
        expect($$(map, '.picked')).toHaveLength(3);
        expect($$(map, '.picked .stream')).toHaveLength(3);
        expect($(map, '[data-node="nas"]').getAttribute('class')).toContain('dim');
        expect($(map, '[data-node="tv"]').getAttribute('class')).not.toContain('dim');
        expect($(list, 'li').getAttribute('aria-pressed')).toBe('true');
        const width = () => Number($(map, '.picked .stream').getAttribute('stroke-width'));
        const before = width();
        await send(list, 'lab/top', [{name: 'net → tv', value: 50, series: 1, trace: ['net', 'router', 'sw', 'tv']}]);
        await settled();
        expect(width()).toBeGreaterThan(before);
        await send(list, 'lab/top', []);
        await settled();
        expect($$(map, '.picked, .dim')).toHaveLength(0);
    });

    it('works with the keyboard; the second time and Escape end it', async () => {
        const {map, list, settled} = await setup();
        const press = key => $(list, 'li').dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, composed: true}));
        for (const end of ['Enter', 'Escape']) {
            press('Enter');
            await settled();
            expect($$(map, '.picked')).toHaveLength(3);
            press(end);
            await settled();
            expect($$(map, '.picked, .dim')).toHaveLength(0);
        }
    });

    it('the legend shows one kind alone, or the links without a meter', async () => {
        const {map, legend, settled} = await setup();
        $$(legend, 'button')[1].click();
        await settled();
        expect($$(map, '.k1.dim')).toHaveLength(2);
        expect($$(map, '.k2.dim')).toHaveLength(0);
        expect($$(map, '.rate text').map(text)).toEqual([expect.stringMatching(/^3[.,]0$/), expect.stringMatching(/^2[.,]0$/)]);
        $$(legend, 'button')[2].click();
        await settled();
        expect($$(map, '.found')).toHaveLength(1);
        expect($$(map, '.rate')).toHaveLength(0);
        $$(legend, 'button')[2].click();
        await settled();
        expect($$(map, '.found, .dim')).toHaveLength(0);
    });
});

describe('ports and groups from the payload', () => {
    it('lights the ports that have a link, the fixed number without a reading', async () => {
        const el = await make('topology', {nodes: JSON.stringify([{id: 's', x: 50, y: 50, shape: 'switch', ports: 4, used: 3, topic: 'lab/s'}])});
        const on = () => $$(el, '.port').map(p => p.classList.contains('on'));
        expect(on()).toEqual([true, true, true, false]);
        await send(el, 'lab/s', {state: 'ok', ports: [false, true, false, true]});
        expect(on()).toEqual([false, true, false, true]);
        await send(el, 'lab/s', {state: 'ok', ports: []});
        expect(on()).toEqual([true, true, true, false]);
    });

    it('says how the devices of a radio divide', async () => {
        const el = await make('channels', {subscribe: 'lab/radios'});
        await send(el, 'lab/radios', [{name: 'a', value: 1, groups: [{name: 'wired', value: 7}, {name: 'radio', value: 40}]}, {name: 'b', value: 2}]);
        expect($$(el, '.groups')).toHaveLength(1);
        expect(text($(el, '.groups'))).toMatch(/^wired 7 ?radio 40$/);
    });
});

const TAGS = ['bars', 'channels', 'chart', 'gauge', 'legend', 'list', 'panel', 'rack', 'stat', 'strip', 'topology'];
const LISTS = ['bars', 'channels', 'chart', 'list', 'strip'];
const words = el => text(el.shadowRoot);

describe('the descriptors', () => {
    it.each(TAGS)('%s declares every attribute it reads, with help and the default the code has', tag => {
        const cls = customElements.get(`feezal-element-hud-${tag}`);
        const el = document.createElement(cls.elementName || `feezal-element-hud-${tag}`);
        const specs = new Map(cls.feezal.attributes.map(a => [a.name, a]));
        const base = new Set(customElements.get('feezal-element-hud-legend').elementProperties.keys());
        for (const spec of specs.values()) expect(spec.help, spec.name).toBeTruthy();
        for (const [prop, options] of cls.elementProperties) {
            if (options.state || prop.startsWith('_') || (base.has(prop) && prop !== 'items')) continue;
            const spec = specs.get(typeof options.attribute === 'string' ? options.attribute : prop.toLowerCase());
            expect(spec, prop).toBeTruthy();
            if (spec.type !== 'boolean' || spec.default !== undefined) expect(el[prop] === '' ? undefined : el[prop], prop).toBe(spec.default);
        }
    });
});

describe('in the editor', () => {
    beforeEach(() => { feezal.isEditor = true; });

    it.each(TAGS)('%s shows an example as long as it has no topic, and keeps it out of the page', async tag => {
        const el = await make(tag, {});
        await expect.poll(() => words(el).length || $$(el, 'svg *').length).toBeGreaterThan(0);
        expect(el.outerHTML).not.toMatch(/router|server-1|example/);
    });

    it.each(TAGS)('%s shows no example in the viewer', async tag => {
        feezal.isEditor = false;
        const el = await make(tag, {});
        expect(words(el)).not.toMatch(/router|server|Zigbee|Gauge|Stat|Title|Internet|files|down/);
    });

    it.each(LISTS)('%s says what it is waiting for', async tag => {
        const el = await make(tag, {subscribe: 'lab/x'});
        await expect.poll(() => words(el)).toContain('no message yet: lab/x');
        await send(el, 'lab/x', 'hello');
        expect(words(el)).toContain('expected: ');
        feezal.isEditor = false;
        el.requestUpdate();
        await el.updateComplete;
        expect(words(el)).toBe('');
    });

    it('a map with its first node shows that node, not the example', async () => {
        const el = await make('topology', {nodes: '[{"id":"","label":"","x":"","y":"","shape":"","size":""}]'});
        expect($$(el, '[data-node]')).toHaveLength(1);
        // new rows have empty fields: in the middle, where one can see it
        expect($(el, '[data-node]').getAttribute('transform')).toBe('translate(540 356)');
    });
});

describe('topics that change', () => {
    it.each(['stat', 'gauge', 'panel', ...LISTS])('%s follows its topic and its path, and forgets the old value', async tag => {
        const el = await make(tag, {subscribe: 'lab/one', 'message-property': 'payload.a', note: tag === 'panel' ? '{value}' : ''});
        const payload = n => (['stat', 'gauge', 'panel'].includes(tag) ? n
            : tag === 'chart' ? [[1e12, n], [1e12 + 1e6, n]] : tag === 'strip' ? {rows: [{name: `row ${n}`, cells: []}]} : [{name: `row ${n}`, value: n}]);
        const deliver = async (topic, value) => { feezal.connection.deliver(topic, value); await el.updateComplete; };
        await expect.poll(() => tag !== 'chart' || Boolean(el._size?.w)).toBe(true);
        await deliver('lab/one', {a: payload(11), b: payload(22)});
        expect(words(el)).toContain('11');
        el.setAttribute('message-property', 'payload.b');
        await el.updateComplete;
        expect(words(el)).not.toContain('11');
        await deliver('lab/one', {a: payload(11), b: payload(22)});
        expect(words(el)).toContain('22');
        el.setAttribute('subscribe', 'lab/two');
        await el.updateComplete;
        await deliver('lab/one', {b: payload(33)});
        expect(words(el)).not.toContain('33');
        await deliver('lab/two', {b: payload(44)});
        expect(words(el)).toContain('44');
    });

    const parts = JSON.stringify([{id: 'a', u: 1, name: 'a', topic: 'lab/a'}, {id: 'b', u: 2, name: 'b', topic: 'lab/b'}]);
    const wired = {stat: {}, gauge: {}, panel: {}, bars: {}, channels: {}, chart: {}, list: {}, strip: {}, rack: {items: parts}, topology: {nodes: parts}};
    it.each(Object.keys(wired))('%s leaves nothing behind, and lives on after it was moved in the page', async tag => {
        const before = feezal.connection.subCount();
        const el = await make(tag, {...wired[tag], subscribe: 'lab/a'});
        const count = feezal.connection.subCount();
        expect(count).toBeGreaterThan(before);
        const box = document.createElement('div');
        document.body.append(box);
        box.append(el);
        await el.updateComplete;
        expect(feezal.connection.subCount()).toBe(count);
        el.remove();
        expect(feezal.connection.subCount()).toBe(before);
    });

    it.each(Object.keys(wired))('%s is silent while its view is paused', async tag => {
        const before = feezal.connection.subCount();
        const el = await make(tag, {...wired[tag], subscribe: 'lab/a'});
        const count = feezal.connection.subCount();
        el.pauseSubscriptions();
        el.requestUpdate();
        await el.updateComplete;
        expect(feezal.connection.subCount()).toBe(before);
        el.resumeSubscriptions();
        await el.updateComplete;
        expect(feezal.connection.subCount()).toBe(count);
    });
});

describe('values nobody asked for', () => {
    const odd = ['', 'hello', '{broken', 'null', '42', 'true', '[]', '{}', '[null, 1, "x", []]', '{"items": 5}', '{"items": [null, 7, {"name": null}]}', '{"rows": [{"cells": [null]}, {}]}',
        '{"series": [{"points": "x"}, {"points": [[null, null], [1, "a"]]}]}', '{"state": {}, "ports": "x", "items": {}}',
        '[{"name": {"a": 1}, "value": "abc", "trace": [1], "counts": 3, "groups": [{}], "history": ["x", -5, 1e300, 2]}]'];
    const parts = JSON.stringify([{u: 1, id: 'a', x: 10, y: 10, topic: 'lab/x', text: '{value} {a.b}', shape: 'cluster'}, {u: 2, id: 'b', topic: 'lab/x', label: '{name}'}, {}]);
    it.each(TAGS)('%s survives them', async tag => {
        const errors = [];
        const onError = e => errors.push(e.reason?.message || e.message);
        window.addEventListener('unhandledrejection', onError);
        const el = await make(tag, {subscribe: 'lab/x', nodes: parts, items: tag === 'rack' || tag === 'legend' ? parts : '', links: '[{"from": "a", "to": "b", "topic": "lab/x"}, {}, {"from": "a", "to": "a"}]',
            note: '{a.b.c}', summary: '{ok}', digits: '-3', 'show-time': ''});
        for (const payload of odd) {
            feezal.connection.deliver('lab/x', payload);
            await el.updateComplete;
            try { feezal.connection.deliver('lab/x', JSON.parse(payload)); } catch { /* it was meant to be broken */ }
            await el.updateComplete;
            expect(el.shadowRoot.innerHTML, payload).not.toMatch(/NaN|undefined/);
        }
        window.removeEventListener('unhandledrejection', onError);
        expect(errors).toEqual([]);
    });

    it.each(TAGS)('%s survives attributes that are no JSON, and writes payloads as text', async tag => {
        const evil = '<img src=x onerror="window.__hud = 1">';
        const el = await make(tag, {subscribe: 'lab/x', nodes: '{oops', links: '5', items: '"x"', max: 'much', units: '-4', columns: 'x', 'max-cells': '0', 'label-width': 'wide'});
        feezal.connection.deliver('lab/x', [{name: evil, value: evil, detail: evil, unit: evil, state: evil, cells: [{label: evil}]}]);
        await el.updateComplete;
        expect($(el, 'img')).toBeNull();
        expect(window.__hud).toBeUndefined();
    });

    it('a cleared number field is no threshold of 0', async () => {
        const el = await make('stat', {subscribe: 'lab/n', warning: ''});
        await send(el, 'lab/n', '5');
        expect($(el, '.glyph')).toBeNull();
        el.setAttribute('warning', '3');
        await el.updateComplete;
        expect($(el, '.glyph.warning')).toBeTruthy();
        el.removeAttribute('warning');
        await el.updateComplete;
        expect($(el, '.glyph')).toBeNull();
        const gauge = await make('gauge', {subscribe: 'lab/n', max: '10'});
        await send(gauge, 'lab/n', '5');
        const half = $(gauge, '.value').getAttribute('d');
        gauge.removeAttribute('max');
        await gauge.updateComplete;
        expect($(gauge, '.value').getAttribute('d')).not.toBe(half);
        expect(gauge.outerHTML).not.toContain('NaN');
    });

    it('takes numbers that come as text', async () => {
        const bars = await make('bars', {subscribe: 'lab/n', max: '100'});
        await send(bars, 'lab/n', [{name: 'a', value: '25'}]);
        expect($(bars, '.bar i').style.width).toBe('25%');
        const chart = await make('chart', {subscribe: 'lab/c'});
        await expect.poll(() => chart._size?.w).toBe(600);
        // seconds, ISO dates, any order
        await send(chart, 'lab/c', [['2025-06-15T17:00:00Z', '3'], [1750000000, '1']]);
        const [a, b] = $(chart, '.line').getAttribute('d').match(/[\d.]+/g).map(Number).filter((_, i) => i % 2 === 0);
        expect(b).toBeGreaterThan(a);
    });
});

describe('details', () => {
    it('a chart shows values below zero below zero', async () => {
        const el = await make('chart', {subscribe: 'lab/t'});
        await expect.poll(() => el._size?.w).toBe(600);
        await send(el, 'lab/t', {series: [{name: 'out', points: [[1750000000000, -4], [1750000600000, 6]]}]});
        expect($$(el, 'text').slice(0, 3).map(text).map(t => t.replace('−', '-'))).toEqual(['-4', '0', '6']);
        const [, y1, , y2] = $(el, '.line').getAttribute('d').match(/[\d.]+/g).map(Number);
        expect(y1 - y2).toBeGreaterThan(200);
    });

    it('a list never says that all is fine because there is only room for one row', async () => {
        const el = await make('list', {subscribe: 'lab/s', 'problems-only': '', 'max-items': '1', 'empty-text': 'all fine'});
        await send(el, 'lab/s', [{name: 'a', state: 'critical'}, {name: 'b', state: 'critical'}]);
        expect(words(el)).not.toContain('all fine');
        expect($$(el, '.name').map(text)).toEqual(['a']);
        expect(words(el)).toContain('+ 1');
    });

    it('a rack shows no green light for an empty message, and devices that stick out of it', async () => {
        const el = await make('rack', {units: '4', items: JSON.stringify([{u: 1, name: 'a', topic: 'lab/a'}, {u: 3, height: 9e9, name: 'tall', topic: 'lab/b'}])});
        feezal.connection.deliver('lab/a', null);
        await el.updateComplete;
        expect($$(el, '.led').map(l => l.classList[1])).toEqual(['unknown', 'unknown']);
        expect($$(el, '.name').map(text)).toEqual(['tall', 'a']);
        expect($$(el, '.unit')[0].style.gridRow).toMatch(/^1 ?\/ ?span 2$/);
    });

    it('bars without a note use the whole width', async () => {
        const el = await make('bars', {subscribe: 'lab/n'});
        await send(el, 'lab/n', [{name: 'a', value: 1}]);
        expect($(el, 'b').getBoundingClientRect().right).toBeCloseTo($(el, 'li').getBoundingClientRect().right, 0);
    });

    it('a long number fits into the gauge', async () => {
        const el = await make('gauge', {subscribe: 'lab/n', unit: 'kWh'}, 'position: absolute; width: 104px; height: 116px');
        await send(el, 'lab/n', '1234567');
        expect($(el, 'text').getBBox().width).toBeLessThan(100);
        await send(el, 'lab/n', '100');
        el.unit = '%';
        await el.updateComplete;
        expect($(el, 'text').getAttribute('style')).toBe('');
    });

    it('keeps sizes and weights without a theme that brings a display font', async () => {
        const el = await make('gauge', {subscribe: 'lab/n'});
        const style = getComputedStyle($(el, 'text'));
        expect([style.fontSize, style.fontWeight]).toEqual(['25px', '600']);
        document.body.style.setProperty('--feezal-hud-font-display', 'monospace');
        expect(getComputedStyle($(el, 'text')).fontFamily).toBe('monospace');
        document.body.style.removeProperty('--feezal-hud-font-display');
    });

    it('states have a word for screen readers', async () => {
        const el = await make('list', {subscribe: 'lab/s'});
        await send(el, 'lab/s', [{name: 'a', state: 1}]);
        expect($(el, '.glyph').getAttribute('aria-label')).toBe('warning');
    });
});

describe('the map', () => {
    const map = (nodes, links = [], attrs = {}) => make('topology', {nodes: JSON.stringify(nodes), links: JSON.stringify(links), ...attrs});
    const flow = {topic: 'lab/f'};

    it('keeps apart nodes without or with the same id', async () => {
        const el = await map([{label: 'one', topic: 'lab/1'}, {label: 'two', topic: 'lab/2'}, {id: 'x', topic: 'lab/1'}, {id: 'x', topic: 'lab/2'}]);
        await send(el, 'lab/1', 'ok');
        await send(el, 'lab/2', 'critical');
        expect($$(el, '[data-node]').map(n => n.getAttribute('class').match(/is-\w+/)[0])).toEqual(['is-ok', 'is-critical', 'is-ok', 'is-critical']);
    });

    it('draws links for ids written as numbers, none to itself, and no NaN for a node without a place', async () => {
        const el = await map([{id: 1, x: 10, y: 10}, {id: '2'}], [{from: '1', to: 2}, {from: 1, to: 1}, {from: '', to: ''}, {from: 'gone', to: 1}]);
        expect($$(el, '.wire')).toHaveLength(1);
        expect(el.shadowRoot.innerHTML).not.toContain('NaN');
    });

    it('reads links the way the inspector writes new rows', async () => {
        const row = {from: 'a', to: 'b', ...flow, property: '', bend: '', width: '', at: '', optional: '', bare: 'false'};
        const el = await map([{id: 'a', x: 0, y: 50}, {id: 'b', x: 100, y: 50}], [row]);
        feezal.connection.deliver('lab/f', {forward: 5, back: 0});
        await el.updateComplete;
        expect($(el, '.rate').getAttribute('transform')).toBe('translate(540.0 356.0)');
        await send(el, 'lab/f', {forward: -5, back: 'x'});
        expect($$(el, '.flow')).toHaveLength(0);
        await send(el, 'lab/f', {forward: 1e300, back: 0});
        expect(Number($(el, '.stream').getAttribute('stroke-width'))).toBeLessThanOrEqual(30);
    });

    it('shows hundreds of guests, and problems in words', async () => {
        const el = await map([{id: 'a', x: 50, y: 50, shape: 'cluster', topic: 'lab/a', href: 'https://example.org/'}]);
        await send(el, 'lab/a', {items: [...Array.from({length: 300}, (_, i) => ({name: `g${i}`, state: 'ok'})), {name: 'mail', state: 'critical'}, null]});
        expect($$(el, '.dot')).toHaveLength(302);
        expect($(el, 'svg').getAttribute('aria-label')).toContain('mail critical');
        // an image has no links inside
        expect($(el, 'svg').getAttribute('role')).toBe('group');
        expect($(el, '[role=link]').getAttribute('aria-label')).toBe('a');
    });

    it('a stream of another map leaves it alone; a click beside the nodes ends the choice', async () => {
        const nodes = [{id: 'a', x: 10, y: 50}, {id: 'b', x: 90, y: 50}];
        const one = await map(nodes, [{from: 'a', to: 'b', ...flow}]);
        const two = await map([{id: 'c', x: 10, y: 50}, {id: 'd', x: 90, y: 50}], [{from: 'c', to: 'd', ...flow}]);
        feezal.connection.deliver('lab/f', {forward: 5, back: 0});
        const list = await make('bars', {subscribe: 'lab/top'});
        await send(list, 'lab/top', [{name: 's', value: 5, trace: ['a', 'b']}]);
        const settled = () => Promise.all([one, two, list].map(e => e.updateComplete));
        $(list, 'li').click();
        await settled();
        expect($$(one, '.picked')).toHaveLength(1);
        expect($$(two, '.dim')).toHaveLength(0);
        expect($$(two, '.flow')).toHaveLength(1);
        $(one, 'svg').dispatchEvent(new MouseEvent('click', {bubbles: true}));
        await settled();
        expect($$(one, '.picked, .dim')).toHaveLength(0);
        // what is gone cannot hold on to its choice
        $(list, 'li').click();
        await settled();
        list.remove();
        await expect.poll(() => pick.now).toBeNull();
    });

    it('a picked stream follows its way when the way changes', async () => {
        const el = await map(['a', 'b', 'c'].map((id, i) => ({id, x: i * 40, y: 50})), [{from: 'a', to: 'b', ...flow}, {from: 'a', to: 'c', bend: 1, ...flow}]);
        const list = await make('bars', {subscribe: 'lab/top'});
        await send(list, 'lab/top', [{name: 's', value: 5, trace: ['a', 'b']}]);
        $(list, 'li').click();
        await send(list, 'lab/top', [{name: 's', value: 5, trace: ['a', 'c']}]);
        await el.updateComplete;
        expect($$(el, '.picked').map(g => g.dataset.link)).toEqual(['a-c']);
    });
});
