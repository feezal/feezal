/**
 * E2E: the AI assistant, driven for real in the editor against a scripted
 * provider (server/test/helpers/fake-llm.js — it speaks Anthropic's and
 * OpenAI's wire formats, so the real adapters and the real loop run).
 *
 * A broker holds an invented household: a school-timetable bridge with two
 * children. The server discovers it, the assistant's tools answer from it,
 * the proposal is checked on the server, the card says what would change,
 * Accept puts it on the canvas and the viewer shows the times. No API key, no
 * network.
 *
 * FEEZAL_AI_SHOTS=<dir> additionally writes screenshots of the result there.
 */
import {describe, it, expect, beforeAll, afterAll} from 'vitest';
import {join} from 'node:path';
import {readFileSync, readdirSync} from 'node:fs';
import {startStack, stopStack, startBroker, serverRequire, serverDir} from './harness.js';

const {startFakeLlm} = serverRequire('./test/helpers/fake-llm.js');
const {checkProposal} = serverRequire('./src/ai/check.js');
const {normalise} = serverRequire('./src/ai/catalogue.js');
const {io: socketClient} = serverRequire('socket.io-client');

const SITE = 'ai';
const SITE_HTML =
    '<feezal-site><feezal-view name="main" style="width:100%;height:100%;background:var(--primary-background-color);"></feezal-view></feezal-site>';
const SHOTS = process.env.FEEZAL_AI_SHOTS || '';

const BADGE =
    '<feezal-element-material-badge subscribe="stat/mail" style="position:absolute;top:20px;left:20px;"></feezal-element-material-badge>';

// ── the invented household ───────────────────────────────────────────────────
const wrapped = val => JSON.stringify({val, ts: 1798450000000, lc: 1798450000000});
const DAYS = {
    mia: {today: ['2030-03-04', '07:40', '13:05'], tomorrow: ['2030-03-05', '08:30', '15:30'], next: ['2030-03-05', '08:30', '15:30']},
    student_4711: {today: ['2030-03-04', '07:40', '12:15'], tomorrow: ['2030-03-05', null, null], next: ['2030-03-06', '09:25', '13:05']},
};

async function publishHousehold(broker) {
    for (const [child, days] of Object.entries(DAYS)) {
        const base = `untis/status/${child}`;
        for (const [day, [date, start, end]] of Object.entries(days)) {
            const iso = t => (t ? `${date}T${t}:00+01:00` : null);
            await broker.publishRetained(`${base}/${day}/date`, wrapped(date));
            await broker.publishRetained(`${base}/${day}/school`, wrapped(Boolean(start)));
            await broker.publishRetained(`${base}/${day}/start`, wrapped(iso(start)));
            await broker.publishRetained(`${base}/${day}/end`, wrapped(iso(end)));
            await broker.publishRetained(`${base}/${day}/start_planned`, wrapped(iso(start)));
            await broker.publishRetained(`${base}/${day}/end_planned`, wrapped(iso(end)));
            await broker.publishRetained(`${base}/${day}/timetable`, wrapped([]));
        }
        await broker.publishRetained(`${base}/next_lesson`, wrapped(null));
        await broker.publishRetained(`${base}/week`, wrapped({monday: '2030-03-04', days: []}));
    }
    await broker.publishRetained('untis/connected', '2');
    await broker.publishRetained('stat/mail', '3');
    for (const [topic, payload] of Object.entries({
        router: {state: 'ok', ms: 4}, switch: {state: 'ok', ports: [true, true, false]}, 'server-1': {state: 'ok', items: [{name: 'mail', state: 'ok'}]},
        nas: {state: 'warning', used: 86}, flows: {uplink: {forward: [48, 3], back: [6, 1]}, server: {forward: [9, 0], back: [2, 24]}, nas: {forward: [0, 31], back: [0, 4]}},
        top: [{name: 'updates', value: 4, unit: 'Mbit/s'}], checks: [{name: 'router', state: 'ok', value: 4, unit: 'ms'}],
    })) await broker.publishRetained(`demo/${topic}`, JSON.stringify(payload));
}

// ── what the scripted model answers ──────────────────────────────────────────
const hours = (child, label, day, x, y) =>
    `<feezal-element-glass-untis-hours subscribe="untis/status/${child}" label="${label}" day="${day}" style="position:absolute; left:${x}px; top:${y}px; width:172px; height:128px;"></feezal-element-glass-untis-hours>`;
const SCHOOL_VIEW =
    '<feezal-element-basic-template style="position:absolute; left:28px; top:24px; width:346px; height:32px; font-size:22px; font-weight:600; line-height:32px; color:var(--primary-text-color);"><template>Schulzeiten</template></feezal-element-basic-template>\n' +
    ['today', 'tomorrow', 'next'].map((d, i) => hours('mia', 'Mia', d, 24, 68 + i * 138) + '\n' + hours('student_4711', 'Kind 2', d, 206, 68 + i * 138)).join('\n');
const SCHOOL_ANSWER =
    'Je Kind drei Kacheln: heute, morgen und der nächste Schultag. Einen dritten Kalendertag veröffentlicht untis2mqtt nicht einzeln. ' +
    'Das zweite Kind kenne ich nur als `student_4711` – wie heißt es?\n\n```html\n' + SCHOOL_VIEW + '\n```';

// the page the user guide builds from the HUD elements
const HUD_PAGE = readFileSync(join(serverDir, 'test', 'fixtures', 'ai', 'hud-page.html'), 'utf8').trim();

const RULES = [
    {when: 'add a mail badge', reply: {text: 'Sure — adding a badge for you.\n```html\n' + BADGE + '\n```\n', chunk: 40}},
    {when: 'look at the control room', reply: {text: 'Eleven elements without a topic.'}},
    {when: 'build the control room', reply: {text: 'Here it is.\n```html\n' + HUD_PAGE + '\n```', chunk: 200}},
    {when: 'result:get_element', reply: {thinking: true, text: SCHOOL_ANSWER, chunk: 60}},
    {when: 'result:search_discovery', reply: {thinking: true, tools: [{name: 'get_element', input: {tag: 'feezal-element-glass-untis-hours'}}]}},
    {when: 'untis2mqtt', reply: {thinking: true, text: 'Ich schaue, was untis2mqtt liefert.', tools: [{name: 'search_discovery', input: {query: 'untis'}}]}},
    {when: 'a very large view', reply: {text: 'Here it comes:\n```html\n' + BADGE + '\n<feezal-element-mat', stop: 'max_tokens'}},
    {when: 'more compact', reply: {text: 'Shorter this time.\n```html\n' + BADGE + '\n```'}},
    // a model that insists on replacing a view it cannot see
    {when: /blind change|You were not shown the current view/, reply: {text: 'Done.\n```html\n' + BADGE + '\n```'}},
];

let stack, page, fake, broker;

const configure = async cfg => {
    const res = await fetch(stack.baseUrl + '/api/ai/config', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(cfg)});
    expect(res.status).toBeLessThan(300);
};
const chat = () => page.locator('feezal-ai-chat');
const ask = async text => {
    const input = chat().locator('.composer textarea');
    await input.fill(text);
    await input.press('Enter');
};
const newConversation = async () => { await chat().locator('button[title="New conversation"]').click(); };
/** Switch a chip of the composer on or off, whatever it is now. */
const setChip = async (selector, on) => {
    const chip = chat().locator(selector);
    const isOn = (await chip.getAttribute('class')).split(/\s+/).includes('on');
    if (isOn !== on) await chip.click();
};
const AGENT = '.chip.agent';
const VIEW = '.chips button[title="Include the current view in context"]';

beforeAll(async () => {
    stack = await startStack();
    page = stack.page;
    fake = await startFakeLlm({rules: RULES});
    broker = await startBroker();
    await publishHousehold(broker);
    await configure({provider: 'openai-compatible', endpoint: fake.openai, apiKey: 'test-key', model: 'fake-model'});

    // A site wired to the broker, so the server's bridge sees the household.
    const sock = socketClient(stack.baseUrl, {transports: ['websocket']});
    await new Promise((res, rej) => { sock.once('connect', res); sock.once('connect_error', rej); });
    await new Promise(res => sock.emit('deploy', {site: {name: SITE}, html: SITE_HTML, viewer: {theme: 'feezal-theme-glass'},
        connection: {backend: 'mqtt', uri: broker.uri}}, res));
    sock.close();
    const deadline = Date.now() + 20_000;
    for (;;) {
        const {devices} = await (await fetch(stack.baseUrl + '/api/discovery/devices')).json().catch(() => ({devices: []}));
        if ((devices || []).filter(d => d.component === 'untis').length === 2 || Date.now() > deadline) break;
        await new Promise(r => setTimeout(r, 200));
    }

    await page.goto(`${stack.baseUrl}/editor/?/${SITE}/`);
    await page.waitForSelector('feezal-palette .element', {timeout: 60_000});
}, 90_000);

afterAll(async () => {
    await stopStack(stack);
    await broker.close();
    await fake.close();
});

describe('the panel', () => {
    it('the toolbar button appears because a provider is configured', async () => {
        const aiButton = page.locator('button[title="AI assistant"]');
        await aiButton.waitFor({timeout: 20_000});
        await aiButton.click();
        await chat().waitFor({timeout: 10_000});
    });

    it('lists the provider\'s models', async () => {
        const options = chat().locator('select.model option');
        await expect.poll(() => options.allTextContents(), {timeout: 15_000}).toContain('fake-model');
    });
});

describe('a plain request without tools (OpenAI-compatible)', () => {
    it('streams the reply and shows the proposal card with what would change', async () => {
        await setChip(AGENT, false);
        await ask('add a mail badge');
        await chat().locator('.msg.assistant', {hasText: 'adding a badge'}).waitFor({timeout: 30_000});
        const card = chat().locator('.card');
        await card.waitFor({timeout: 10_000});
        expect(await card.locator('.summary').first().textContent()).toContain('1 new or changed');

        const sent = fake.chats('openai').at(-1);
        expect(sent.body.model).toBe('fake-model');
        expect(sent.body.stream).toBe(true);
        expect(sent.body.tools).toBeUndefined();
        expect(sent.body.messages.at(-1).content).toContain('add a mail badge');
        // the element catalogue went along, with what the elements say about themselves
        expect(sent.body.messages[0].content).toContain('`feezal-element-glass-untis-hours`');
    });

    it('Accept applies the proposal to the canvas', async () => {
        await chat().locator('.card .btn.primary').click();
        const badge = page.locator('feezal-site > feezal-view feezal-element-material-badge');
        await badge.waitFor({timeout: 15_000});
        expect(await badge.getAttribute('subscribe')).toBe('stat/mail');
    });
});

describe('the school-hours request, with tools (Anthropic)', () => {
    beforeAll(async () => {
        await configure({provider: 'anthropic', endpoint: fake.anthropic, apiKey: 'test-key', model: 'claude-opus-5-6'});
        await page.reload();
        await page.waitForSelector('feezal-palette .element', {timeout: 60_000});
        // start from an empty view of a known size
        await page.evaluate(() => {
            const view = feezal.view;
            view.innerHTML = '';
            view.style.width = '400px';
            view.style.height = '500px';
        });
        if (!await chat().isVisible().catch(() => false)) await page.locator('button[title="AI assistant"]').click();
        await chat().waitFor({timeout: 10_000});
        await newConversation();
        await setChip(AGENT, true);
        await setChip(VIEW, true);
        fake.reset();
    }, 90_000);

    it('looks up the bridge and its elements, then proposes a view built from them', async () => {
        await ask('Ich möchte die Schulzeiten der Kinder aus untis2mqtt sehen: Beginn und Ende für heute und die beiden Tage danach.');
        const card = chat().locator('.card');
        await card.waitFor({timeout: 30_000});
        expect(await card.locator('.card-title').textContent()).toContain('Change the view “main”?');
        expect(await card.locator('.summary').first().textContent()).toContain('7 new or changed');
        expect(await card.locator('ul.findings').count()).toBe(0);                 // nothing left to remark
        if (SHOTS) await page.screenshot({path: join(SHOTS, 'school-hours-card.png')});

        // the tools answered from the real bridge
        const [first, second, third] = fake.chats('anthropic');
        expect(first.body.tools.map(t => t.name)).toContain('search_discovery');
        expect(second.situation).toMatch(/"name":"mia".*"elements":\[[^\]]*feezal-element-glass-untis-hours/);
        expect(third.situation).toContain('# feezal-element-glass-untis-hours');
        expect(fake.violations).toEqual([]);
        // the context told the model the view's size, and the view was empty
        const ctx = first.body.messages.at(-1).content[0].text;
        expect(ctx).toContain('View size: 400 × 500 px (fixed)');
        expect(ctx).toContain('<!-- the view is empty -->');
    });

    it('shows the answer without its HTML, and what it cost', async () => {
        const bubble = chat().locator('.msg.assistant').last();
        expect(await bubble.locator('.bubble').textContent()).toContain('nächste Schultag');
        expect(await bubble.locator('.bubble').textContent()).not.toContain('feezal-element');
        expect(await bubble.locator('.usage').textContent()).toMatch(/in \(.*cached\) · .* out · \$\d/);
    });

    it('Accept puts the elements on the canvas — with their content', async () => {
        await chat().locator('.card .btn.primary').click();
        const tiles = page.locator('feezal-site > feezal-view feezal-element-glass-untis-hours');
        await expect.poll(() => tiles.count(), {timeout: 15_000}).toBe(6);
        // the heading is a template with a <template> child, and it shows its text
        const heading = page.locator('feezal-site > feezal-view feezal-element-basic-template');
        await expect.poll(() => heading.evaluate(el => el.shadowRoot.querySelector('#content').textContent), {timeout: 10_000}).toBe('Schulzeiten');
        // readable names, not the bridge's ids
        expect(await tiles.evaluateAll(els => els.map(el => el.getAttribute('label')))).toEqual(['Mia', 'Kind 2', 'Mia', 'Kind 2', 'Mia', 'Kind 2']);
        if (SHOTS) await page.screenshot({path: join(SHOTS, 'school-hours-editor.png')});
    });

    it('one undo brings the empty view back', async () => {
        await page.keyboard.press('Escape');
        await page.locator('feezal-site > feezal-view').click({position: {x: 390, y: 490}});
        await page.keyboard.press('Control+z');
        await expect.poll(() => page.locator('feezal-site > feezal-view feezal-element-glass-untis-hours').count(), {timeout: 10_000}).toBe(0);
        await page.keyboard.press('Control+Shift+z');
        await expect.poll(() => page.locator('feezal-site > feezal-view feezal-element-glass-untis-hours').count(), {timeout: 10_000}).toBe(6);
    });

    it('deployed, the viewer shows the times from the broker', async () => {
        const html = await page.evaluate(() => {
            const view = feezal.view.cloneNode(true);
            view.querySelectorAll('[class]').forEach(el => {
                ['feezal-editable', 'feezal-selected', 'ds-selectable', 'iron-selected'].forEach(c => el.classList.remove(c));
                if (!el.getAttribute('class')) el.removeAttribute('class');
            });
            return view.innerHTML;
        });
        const sock = socketClient(stack.baseUrl, {transports: ['websocket']});
        await new Promise((res, rej) => { sock.once('connect', res); sock.once('connect_error', rej); });
        await new Promise(res => sock.emit('deploy', {site: {name: 'school'},
            html: `<feezal-site><feezal-view name="main" style="width:400px;height:500px;">${html}</feezal-view></feezal-site>`,
            viewer: {theme: 'feezal-theme-glass'}, connection: {backend: 'mqtt', uri: broker.uri}}, res));
        sock.close();
        const viewer = await stack.context.newPage();
        await viewer.setViewportSize({width: 400, height: 500});
        await viewer.goto(`${stack.baseUrl}/viewer/school`);
        const texts = () => viewer.locator('feezal-element-glass-untis-hours').evaluateAll(els => els.map(el => el.shadowRoot.textContent.replace(/\s+/g, ' ')));
        await expect.poll(async () => (await texts()).join(' | '), {timeout: 30_000}).toMatch(/07:40–13:05.*07:40–12:15.*08:30–15:30/);
        expect((await texts())[3]).toMatch(/No school|Kein Unterricht/);
        if (SHOTS) await viewer.screenshot({path: join(SHOTS, 'school-hours-viewer.png')});
        await viewer.close();
    });
});

describe('an answer cut at the output limit', () => {
    it('is said to be cut, offers no card, and can be asked for again', async () => {
        await newConversation();
        await ask('build a very large view');
        const notice = chat().locator('.msg.assistant .notice');
        await notice.waitFor({timeout: 30_000});
        expect(await notice.textContent()).toContain('cut off');
        expect(await chat().locator('.card').count()).toBe(0);
        await notice.locator('button').click();
        await chat().locator('.card').waitFor({timeout: 30_000});
        await chat().locator('.card .btn', {hasText: 'Discard'}).click();
    });
});

describe('a view the assistant was not shown', () => {
    it('is not replaced', async () => {
        await newConversation();
        await setChip(VIEW, false);
        const before = await page.locator('feezal-site > feezal-view > *').count();
        await ask('blind change');
        const card = chat().locator('.card.err');
        await card.waitFor({timeout: 30_000});
        expect(await card.textContent()).toMatch(/not shown|cannot be applied|Can't apply/);
        expect(await card.locator('.btn.primary').count()).toBe(0);
        expect(await page.locator('feezal-site > feezal-view > *').count()).toBe(before);
        // the model was told, and asked to repair, before the user saw anything
        expect(fake.chats('anthropic').some(c => c.situation.includes('You were not shown the current view'))).toBe(true);
        await setChip(VIEW, true);
    });
});

describe('a proposal for a view that is no longer the open one', () => {
    it('is applied to the view it was made for', async () => {
        await page.evaluate(() => {
            const other = document.createElement('feezal-view');
            other.setAttribute('name', 'other');
            other.style.cssText = 'width:400px;height:500px;';
            other.innerHTML = '<div class="keep-me">mine</div>';
            feezal.site.append(other);
            feezal.app.views = [...feezal.views];
        });
        await newConversation();
        await setChip(AGENT, false);
        await ask('add a mail badge');
        await chat().locator('.card .btn.primary').waitFor({timeout: 30_000});
        await page.evaluate(() => { location.hash = '/other'; });
        await expect.poll(() => page.evaluate(() => feezal.view.getAttribute('name')), {timeout: 10_000}).toBe('other');
        await chat().locator('.card .btn.primary').click();
        await expect.poll(() => page.locator('feezal-view[name="main"] feezal-element-material-badge').count(), {timeout: 10_000}).toBe(1);
        expect(await page.locator('feezal-view[name="other"] .keep-me').count()).toBe(1);
        expect(await page.evaluate(() => feezal.view.getAttribute('name'))).toBe('main');
    });
});

describe('the HUD elements', () => {
    const TAGS = ['bars', 'channels', 'chart', 'gauge', 'legend', 'list', 'panel', 'rack', 'stat', 'strip', 'topology'].map(t => `feezal-element-hud-${t}`);

    beforeAll(async () => {
        await page.evaluate(tags => {
            const view = document.createElement('feezal-view');
            view.setAttribute('name', 'control room');
            view.style.cssText = 'width:1280px;height:720px;';
            view.innerHTML = tags.map((t, i) => `<${t} style="position:absolute;left:${(i % 4) * 310}px;top:${Math.floor(i / 4) * 230}px;width:300px;height:220px;"></${t}>`).join('');
            feezal.site.append(view);
            feezal.app.views = [...feezal.views];
            location.hash = '/' + encodeURIComponent('control room');
        }, TAGS);
        await page.waitForFunction(() => feezal.view.getAttribute('name') === 'control room', null, {timeout: 10_000});
        await newConversation();
        await setChip(AGENT, false);
        await setChip(VIEW, true);
    }, 60_000);

    it('the invented examples on the canvas are not sent as if they were the user\'s', async () => {
        const map = page.locator('feezal-view[name="control room"] feezal-element-hud-topology');
        await expect.poll(() => map.evaluate(el => el.shadowRoot.textContent), {timeout: 10_000}).toContain('access point');     // there is one
        await ask('look at the control room');
        await chat().locator('.msg.assistant', {hasText: 'Eleven elements'}).waitFor({timeout: 30_000});
        const {body} = fake.chats('anthropic').at(-1);
        const sent = body.messages.at(-1).content.map(c => c.text || '').join('\n');
        for (const t of TAGS) expect(sent).toContain(`<${t} style=`);
        expect(sent).not.toMatch(/access point|guest 1|off-site|server-2/);
    });

    it('the page of the user guide is proposed without a remark and arrives on the canvas as it was written', async () => {
        await ask('build the control room');
        const card = chat().locator('.card');
        await card.waitFor({timeout: 30_000});
        expect(await card.locator('ul.findings').count()).toBe(0);
        await card.locator('.btn.primary').click();
        const map = page.locator('feezal-view[name="control room"] feezal-element-hud-topology');
        await expect.poll(() => map.count(), {timeout: 10_000}).toBe(1);
        await expect.poll(() => map.evaluate(el => el.shadowRoot.textContent), {timeout: 15_000}).toContain('86 % used');
        expect(await page.locator('feezal-view[name="control room"] > .feezal-element').count()).toBe(7);
        const nodes = JSON.parse(await map.getAttribute('nodes'));
        expect(nodes.map(n => n.id)).toEqual(['home', 'router', 'switch', 'server-1', 'nas']);
        if (SHOTS) await page.screenshot({path: join(SHOTS, 'hud-editor.png')});
    });
});

describe('the worked examples of the instructions', () => {
    it('pass the proposal check against every element the editor really has', async () => {
        const live = await page.evaluate(() => customElements.get('feezal-ai-chat').catalogue());
        expect(live.length).toBeGreaterThan(170);
        const {default: icons} = await import('../src/material-design-icons.js');
        const catalogue = normalise(live);
        const dir = join(serverDir, 'src', 'ai', 'prompts', 'examples');
        const files = readdirSync(dir).filter(f => f.endsWith('.html'));
        expect(files.length).toBeGreaterThanOrEqual(2);
        for (const file of files) {
            const raw = readFileSync(join(dir, file), 'utf8');
            const head = /^<!--([\s\S]*?)-->/.exec(raw);
            const [, w, h] = /canvas:\s*(\d+)\s*×\s*(\d+)/.exec(head[1]);
            const r = checkProposal(raw.slice(head[0].length), {catalogue, canvas: {width: Number(w), height: Number(h)}, icons});
            expect({file, findings: r.findings, fixes: r.fixes}).toEqual({file, findings: [], fixes: []});
        }
    });
});
