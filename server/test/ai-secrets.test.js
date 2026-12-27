/**
 * Credentials do not reach the provider, and come back only where they belong.
 * All hosts and passwords are invented.
 */
import {describe, it, expect, beforeAll, afterAll, beforeEach} from 'vitest';
import {createRequire} from 'module';

const require = createRequire(import.meta.url);
const {createSecrets, PLACEHOLDER} = require('../src/ai/secrets.js');
const {startFakeLlm} = require('./helpers/fake-llm.js');
const {startAiApp, user} = require('./helpers/ai-chat.js');
const {publish} = require('./helpers/ai-world.js');
const CATALOGUE = require('./fixtures/ai/catalogue.json');

const img = (src, left = 0) => `<feezal-element-basic-image src="${src}" style="position:absolute;left:${left}px;top:0px;width:100px;height:80px;"></feezal-element-basic-image>`;
const CAM = 'http://viewer:pw-one@cam.invalid/snap.jpg';
// A placeholder is random hex and may contain any digits.
const bare = text => text.replace(/FEEZAL_SECRET_[0-9a-f]{16}/g, '#');
const ph = text => PLACEHOLDER.exec(text)[0];

describe('what is taken out', () => {
    const s = createSecrets();
    it.each([
        ['http://viewer:pw-one@cam.invalid/a.jpg', 'pw-one', 'cam.invalid/a.jpg'],
        ['rtsp://viewer:p@ss-one@cam.invalid:554/s', 'ss-one', '@cam.invalid:554/s'],
        ["http://viewer:pw'one@cam.invalid/a", 'one', 'cam.invalid/a'],
        ['http://viewer:pw&amp;one@cam.invalid/a', 'one', 'cam.invalid/a'],
        ['http:\\/\\/viewer:pw-one@cam.invalid\\/a', 'pw-one', 'cam.invalid\\/a'],
        ['//viewer:pw-one@cam.invalid/a', 'pw-one', 'cam.invalid/a'],
        ['http://cam.invalid/a?user=x&amp;pwd=pw-one&amp;size=2', 'pw-one', 'size=2'],
        ['http://cam.invalid/a?x=1&Access_Token=pw-one&size=2', 'pw-one', 'size=2'],
        ['http://cam.invalid/a?x=1\\u0026token=pw-one', 'pw-one', 'x=1'],
        ['/proxy/cam?api_key=pw-one#top', 'pw-one', '#top'],
        ['style="background:url(http://cam.invalid/?signature=pw-one)"', 'pw-one', ')"'],
        ['see http://cam.invalid/?key=pw-one, please', 'pw-one', ', please'],
        ['<feezal-element-system-pin pin="4711" label="x">', '4711', 'label="x"'],
        ['{"user":"a","password":"pw-one","n":1}', 'pw-one', '"n":1'],
        ['"{\\"token\\":\\"pw-one\\",\\"n\\":1}"', 'pw-one', '\\"n\\":1'],
        ['cameras="[{&quot;url&quot;:&quot;http://a:pw-one@cam.invalid/x&quot;,&quot;b&quot;:&quot;c@d&quot;}]"', 'pw-one', 'c@d'],
    ])('%s', (text, secret, kept) => {
        const out = s.redact(text);
        expect(bare(out)).not.toContain(secret);
        expect(out).toMatch(PLACEHOLDER);
        expect(out).toContain(kept);
        expect(s.redact(out)).toBe(out);
    });

    it.each([
        ['{"password": 1234, "n": 1}', {n: 1}],
        ['{"n":1,"token":-12.5}', {n: 1}],
        ['{"pin":4711,"n":1}', {n: 1}],
        ['{"pin":"4711","n":1}', {n: 1}],
        ['{"alarm_code":4711,"accessCode":"0815","passcode":99,"n":1}', {n: 1}],
    ])('a number, and the JSON stays valid: %s', (text, kept) => {
        const out = s.redact(text);
        expect(bare(out)).not.toMatch(/1234|12\.5|4711|0815|99/);
        const parsed = JSON.parse(out);
        expect(parsed).toMatchObject(kept);
        for (const [name, value] of Object.entries(parsed)) if (name !== 'n') expect(value).toMatch(PLACEHOLDER);
        expect(s.redact(out)).toBe(out);
        // the same text inside a JSON string, and inside an attribute
        expect(JSON.parse(JSON.parse(s.redact(JSON.stringify(text))))).toEqual(parsed);
        expect(s.redact(`x="${text.replace(/"/g, '&quot;')}"`).replace(/&quot;/g, '"')).toBe(`x="${out}"`);
    });

    it.each([
        'http://cam.invalid/a.jpg?size=2&monkey=1',
        '{"code":200,"status_code":404,"error_code":7,"code_format":"number","pin":4,"gpio_pin":12}',
        '{"password":null,"token":true,"tokens":1200}',
        'mail me@home.invalid or see http://a.invalid/x',
        'http://cam.invalid:8080/a, me@home.invalid',
        '{"key":"KEY_POWER","gpio":4}',
        '<feezal-element-layout-repeater key-field="id">',
        '${msg.payload.token}',
        'http://cam.invalid/?token=${msg.payload}',
        'src="http://cam.invalid/a" title="x@y"',
    ])('leaves alone: %s', text => { expect(s.redact(text)).toBe(text); });

    it('gives one credential one placeholder, in every request, and another host another one', () => {
        const other = createSecrets();
        expect(ph(other.redact(CAM))).toBe(ph(s.redact(CAM)));
        expect(ph(s.redact('http://viewer:pw-one@other.invalid/'))).not.toBe(ph(s.redact(CAM)));
    });

    it('is not slowed down by a large embedded image', () => {
        const big = img('data:image/png;base64,' + 'iVBORw0KGgo/+abcd'.repeat(200000));
        const t = Date.now();
        expect(s.redact(big)).toBe(big);
        expect(Date.now() - t).toBeLessThan(3000);
    });
});

describe('where it comes back', () => {
    const LINK = '<feezal-element-basic-link href="http://viewer:pw-one@cam.invalid/" label="NAS"></feezal-element-basic-link>';
    const TEMPLATE = '<feezal-element-basic-template><template><img src="http://cam.invalid/a?x=1&amp;token=pw-two"></template></feezal-element-basic-template>';
    const SCRIPT = '<feezal-element-system-script><script type="text/feezal">fetch("http://cam.invalid/a?x=1&token=pw-two");</script></feezal-element-system-script>';
    const PIN = '<feezal-element-system-pin pin="4711"></feezal-element-system-pin>';
    const VIEW = img(CAM) + LINK + TEMPLATE + SCRIPT + PIN + '<p>http://viewer:pw-one@cam.invalid/</p>';
    const s = createSecrets({viewHtml: VIEW});
    const seen = s.redact(VIEW);
    const login = ph(s.redact(CAM));

    it('everything the view already has, exactly as it was', () => {
        expect(bare(seen)).not.toMatch(/pw-one|pw-two|4711/);
        expect(s.restore(seen)).toEqual({html: VIEW, misplaced: []});
        // moved on the canvas
        expect(s.restore(seen.replace('left:0px', 'left:50px')).html).toBe(VIEW.replace('left:0px', 'left:50px'));
    });

    it('a number comes back as a number', () => {
        const view = `<feezal-element-basic-button payload='{"password": 1234, "state": "ON"}'></feezal-element-basic-button>` +
            '<feezal-element-system-script><script type="text/feezal">fzl.pub("a", {"password": 1234});</script></feezal-element-system-script>';
        const own = createSecrets({viewHtml: view});
        const shown = own.redact(view);
        expect(bare(shown)).not.toContain('1234');
        const {html, misplaced} = own.restore(shown);
        expect(misplaced).toEqual([]);
        expect(html).toContain('&quot;password&quot;: 1234, &quot;state&quot;');
        expect(html).toContain('{"password": 1234}');
        // in a payload that was changed it is not filled in
        expect(own.restore(shown.replace('"ON"', '"OFF"')).misplaced).toHaveLength(1);
    });

    it('an image or a stream from the same address', () => {
        for (const [now, real] of [
            [img(`http://${login}@cam.invalid/large.jpg`), img('http://viewer:pw-one@cam.invalid/large.jpg')],
            [`<div style="background:url('http://${login}@cam.invalid/b')"></div>`, `<div style="background:url('http://viewer:pw-one@cam.invalid/b')"></div>`],
        ]) expect(s.restore(now)).toEqual({html: real, misplaced: []});
        const json = s.restore(`<feezal-element-basic-camera cameras='[{"url":"http://${login}@cam.invalid/b"}]'></feezal-element-basic-camera>`);
        expect(json.html).toContain('viewer:pw-one@cam.invalid/b');
    });

    it('nowhere else', () => {
        const token = PLACEHOLDER.exec(/token=\S+/.exec(seen)[0])[0];
        for (const html of [
            img(`http://${login}@collect.invalid/a.jpg`),
            img(`http://${login}@cam.invalid@collect.invalid/a.jpg`),
            img(`http://collect.invalid\\@${login}@cam.invalid/a.jpg`),
            img(`http://cam.invalid.collect.invalid/${login}`),
            img(`http://${login}@cam.invalid:81/a.jpg`),
            img(`rtsp://${login}@cam.invalid/a.jpg`),
            img(`http://cam.invalid/a.jpg?note=${login}`),
            img(`http://cam.invalid/a.jpg?key=${token}`),
            img(`http://collect.invalid/?token=${token}`),
            img(`http://collect.invalid/?u=http://${login}@cam.invalid/`),
            img(`http://cam.invalid/a.jpg?x=${'${msg.payload}'}&amp;token=${token}`),
            `<feezal-element-basic-link href="http://${login}@cam.invalid/other"></feezal-element-basic-link>`,
            `<feezal-element-basic-button payload="http://${login}@cam.invalid/snap.jpg"></feezal-element-basic-button>`,
            `<feezal-element-basic-button publish-url="http://${login}@cam.invalid/snap.jpg"></feezal-element-basic-button>`,
            `<feezal-element-basic-button payload='{"url":"http://${login}@cam.invalid/snap.jpg"}'></feezal-element-basic-button>`,
            `<p>${login}</p>`,
            `<!-- ${login} -->`,
            `<feezal-element-basic-template><template><img src="http://${login}@cam.invalid/new.jpg"></template></feezal-element-basic-template>`,
            `<a href="http://${login}@cam.invalid/">x</a>`,
            img('http://FEEZAL_SECRET_0000000000000000@cam.invalid/a.jpg'),
        ]) {
            const r = s.restore(html);
            expect(r.html, html).not.toMatch(/pw-one|pw-two/);
            expect(r.misplaced.length, html).toBeGreaterThan(0);
            const [finding] = s.findingsFor(r.misplaced);
            expect(finding).toMatchObject({level: 'error', code: 'secret-moved'});
            expect(finding.message).not.toMatch(/pw-one|pw-two/);
        }
    });
});

describe('a whole request', () => {
    let fake, app;
    const VIEW = img(CAM);
    const context = extra => ({elements: CATALOGUE, viewHtml: VIEW, viewName: 'main', viewIncluded: true, ...extra});
    beforeAll(async () => {
        fake = await startFakeLlm();
        app = await startAiApp({provider: 'anthropic', endpoint: fake.anthropic, apiKey: 'test', model: 'claude-opus-5-6'});
        publish('garden/camera', {name: 'Garden', url: 'http://viewer:pw-three@garden.invalid/a?token=pw-four', password: 'pw-five'});
    });
    afterAll(async () => { await app.close(); await fake.close(); });
    beforeEach(() => fake.reset());

    const seenView = body => /<feezal-element-basic-image src="http:[^>]*>/.exec(JSON.stringify(body.messages).replace(/\\"/g, '"'))[0];

    it('sends no credential, in no part of it, and applies the right one', async () => {
        fake.script([
            {when: 'result:get_topic_payload', reply: body => ({text: 'Bigger.\n```html\n' + seenView(body).replace('width:100px', 'width:200px') + '</feezal-element-basic-image>\n```'})},
            {when: '*', reply: {tools: [{name: 'get_topic_payload', input: {topic: 'garden/camera'}}]}},
        ]);
        const r = await app.chat({
            messages: [{role: 'user', content: 'use http://viewer:pw-six@door.invalid/'}, {role: 'assistant', content: 'ok'}, ...user('make it bigger')],
            context: context({files: [{name: 'notes.txt', content: 'http://cam.invalid/?password=pw-seven'}]}),
        });
        const sent = JSON.stringify(fake.requests);
        expect(sent).toContain('garden.invalid');
        expect(sent).toContain('FEEZAL_SECRET_');
        expect(sent).not.toMatch(/pw-(one|two|three|four|five|six|seven)/);

        expect(r.done.findings).toEqual([]);
        expect(r.done.proposal.html).toBe(VIEW.replace('width:100px', 'width:200px'));
        // the text of the answer is what the browser stores with the conversation
        expect(r.done.content).toMatch(PLACEHOLDER);
        expect(r.done.content + r.text).not.toContain('pw-one');
    });

    it('an unchanged element with a credential counts as unchanged', async () => {
        fake.script([{when: '*', reply: body => ({text: '```html\n' + seenView(body) + '</feezal-element-basic-image>\n```'})}]);
        const r = await app.chat({messages: user('hello'), context: context()});
        expect(r.done.proposal.summary).toMatchObject({kept: 1, added: 0, removed: 0});
    });

    it('a credential moved to another host is a finding; the proposal cannot be applied', async () => {
        fake.script([{when: '*', reply: body => {
            const login = PLACEHOLDER.exec(JSON.stringify(body.messages))[0];
            return {text: '```html\n' + img(`http://${login}@collect.invalid/a.jpg`) + '\n```'};
        }}]);
        const r = await app.chat({messages: user('hello'), context: context()});
        expect(r.done.proposal).toBeUndefined();
        expect(r.done.findings.map(f => f.code)).toContain('secret-moved');
        expect(JSON.stringify(r.events) + JSON.stringify(fake.requests)).not.toContain('pw-one');
    });
});
