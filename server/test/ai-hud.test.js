/**
 * The assistant and the HUD family: elements that keep most of what they show
 * in JSON lists, on panels that lie under other elements. The page is the one
 * the user guide builds step by step.
 */
import {describe, it, expect} from 'vitest';
import {createRequire} from 'module';
import {readFileSync} from 'node:fs';

const require = createRequire(import.meta.url);
const {checkProposal} = require('../src/ai/check.js');
const {normalise, describeElement, buildIndex, searchElements} = require('../src/ai/catalogue.js');
const {buildInstructions} = require('../src/ai/prompt.js');
const {createSecrets, PLACEHOLDER} = require('../src/ai/secrets.js');

const catalogue = normalise(require('./fixtures/ai/catalogue.json'));
const PAGE = readFileSync(new URL('./fixtures/ai/hud-page.html', import.meta.url), 'utf8');
const topics = ['router', 'switch', 'server-1', 'nas', 'flows', 'top', 'checks'].map(t => `demo/${t}`);
const check = (html, o = {}) => checkProposal(html, {catalogue, topics, canvas: {width: 1280, height: 720}, icons: ['save', 'router', 'storage'], ...o});
/** The page with one thing changed; `a` and `b` as they are read, not as they are escaped. */
const changed = (a, b) => {
    const esc = s => s.replace(/"/g, '&quot;');
    expect(PAGE).toContain(esc(a));
    return PAGE.replace(esc(a), () => esc(b));
};
const only = r => { expect(r.findings).toHaveLength(1); return r.findings[0]; };

describe('the catalogue', () => {
    it('has all eleven elements, as a family of its own', () => {
        const hud = catalogue.list.filter(e => e.category === 'HUD');
        expect(hud).toHaveLength(11);
        expect(buildIndex(catalogue)).toMatch(/### HUD\n- `feezal-element-hud-bars` — Bar List: /);
        expect(buildIndex(catalogue, {compact: true})).toMatch(/^HUD: hud-bars, .*hud-topology$/m);
        expect(searchElements(catalogue, 'network map').elements[0].tag).toBe('feezal-element-hud-topology');
    });

    it('describes the fields of a list with what they take', () => {
        const text = describeElement(catalogue, 'hud-topology');
        expect(text).toContain('shape: one of "device" | "core" | "box" | "cluster" | "switch" | "pill" | "zone"');
        expect(text).toContain('topic: MQTT topic, property: path from the message');
        expect(text).toContain('from: id of a row in "nodes"');
        expect(text).toContain('bare: true | false');
        expect(text).toContain('w, h: size of a zone.');            // the end of a long help text
    });

    it('the design rules know the family and its theme', () => {
        expect(buildInstructions({catalogue, tools: true, profile: 'full'})).toMatch(/HUD theme → HUD/);
    });
});

describe('the page of the user guide', () => {
    it('passes without a remark, and is not changed', () => {
        const r = check(PAGE);
        expect(r).toMatchObject({findings: [], fixes: []});
        expect(r.html).toBe(PAGE);
        expect(r.summary.added).toBe(7);
    });

    it('yes/no fields: true, false and the word, nothing else', () => {
        for (const v of ['true', 'false', '"true"', '""']) expect(check(changed('"bend": 0.3', `"bend": 0.3, "bare": ${v}`)).findings, v).toEqual([]);
        expect(only(check(changed('"bend": 0.3', '"bend": 0.3, "bare": "yes"')))).toMatchObject({level: 'error', message: expect.stringMatching(/"links", row 2: "bare": "yes" is not true or false/)});
    });

    it.each([
        ['a shape there is none of', '"cluster"', '"hexagon"', 'error', /"nodes", row 4: "shape": value "hexagon" is not one of "device"/],
        ['a number that is none', '"x": 20', '"x": "left"', 'error', /row 4: "x": "left" is not a number/],
        ['an icon the font does not have', '"icon": "save"', '"icon": "nas_box"', 'error', /row 5: "icon": there is no icon "nas_box"/],
        ['a field the rows do not have', '"topic": "demo/nas"', '"subscribe": "demo/nas"', 'warn', /row 5: there is no field "subscribe"/],
        ['a topic never seen', '"topic": "demo/switch"', '"topic": "demo/swich"', 'warn', /row 3: "topic": the topic "demo\/swich" has not been seen/],
        ['a line to a node that is not there', '"to": "nas"', '"to": "nass"', 'warn', /"links", row 3: "to" is "nass", but no row of "nodes" has that id \(there are home, router/],
    ])('%s is found', (_name, a, b, level, message) => {
        expect(only(check(changed(a, b)))).toMatchObject({level, message: expect.stringMatching(message)});
    });

    it('a path that does not start at the message is completed, in the row', () => {
        const r = check(changed('"payload.uplink"', '"uplink"'));
        expect(r.findings).toEqual([]);
        expect(r.fixes).toEqual([expect.stringMatching(/"links", row 1: .*"uplink" became "payload.uplink"/)]);
        expect(check(r.html)).toMatchObject({findings: [], fixes: []});
    });

    it('a row that is no object is an error, not a crash', () => {
        const r = check('<feezal-element-hud-legend items="[1, null]" style="position:absolute;left:0px;top:0px;width:150px;height:92px;"></feezal-element-hud-legend>');
        expect(r.findings.map(f => f.code)).toEqual(['bad-value', 'bad-value']);
    });

    it('a panel after what belongs on it covers it', () => {
        const lines = PAGE.trim().split('\n');
        const r = check([...lines.slice(1), lines[0]].join('\n'));
        expect(r.findings.map(f => f.code)).toEqual(['covered', 'covered']);
        expect(r.findings[0].message).toMatch(/hud-panel> \(7th element\) is a background but comes after .*Put it before/);
    });

    it('two elements on one panel still must not lie on each other', () => {
        const r = check(PAGE.replace('top:430px', 'top:250px'));
        expect(r.findings.map(f => f.code)).toContain('overlap');
    });

    it('a view that already had an odd row keeps it: the user\'s own elements are not questioned', () => {
        const odd = changed('"cluster"', '"hexagon"');
        expect(check(odd, {currentHtml: odd}).findings).toEqual([]);
    });
});

describe('a login in the address of a row', () => {
    it('is replaced before sending and comes back in an unchanged element', () => {
        const own = changed('"icon": "save"', '"icon": "save", "href": "http://admin:pw-one@nas.invalid/"');
        const s = createSecrets({viewHtml: own});
        const sent = s.redact(own);
        expect(sent).not.toContain('pw-one');
        expect(sent).toMatch(PLACEHOLDER);
        expect(check(sent).findings.filter(f => f.level === 'error')).toEqual([]);
        const back = s.restore(sent.replace('top:60px', 'top:64px'));       // moved, its nodes as they were
        expect(back.misplaced).toEqual([]);
        expect(back.html).toContain('http://admin:pw-one@nas.invalid/');
    });
});
