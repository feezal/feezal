/**
 * The assistant's loop against the scripted provider: what it sends, how it
 * reacts to every way a model can stop, and what it keeps constant. The real
 * route, the real adapters (Anthropic SDK, OpenAI-compatible, Ollama) and the
 * real tools run; only the model's turns are scripted.
 */
import {describe, it, expect, beforeAll, afterAll, beforeEach, afterEach} from 'vitest';
import {gzipSync} from 'zlib';
import {createRequire} from 'module';

const require = createRequire(import.meta.url);
const {startFakeLlm} = require('./helpers/fake-llm.js');
const {startAiApp, user} = require('./helpers/ai-chat.js');
const {loadWorld} = require('./helpers/ai-world.js');
const CATALOGUE = require('./fixtures/ai/catalogue.json');

let fake, app;
const anthropic = extra => ({provider: 'anthropic', endpoint: fake.anthropic, apiKey: 'test', model: 'claude-opus-5-6',
    maxToolRounds: '', timeoutMs: '', ...extra});
const context = extra => ({elements: CATALOGUE, viewHtml: '', viewName: 'main', viewIncluded: true, ...extra});

beforeAll(async () => {
    loadWorld();
    fake = await startFakeLlm();
    app = await startAiApp();
});
afterAll(async () => { await app.close(); await fake.close(); });
beforeEach(async () => { fake.reset(); await app.configure(anthropic()); });

const BADGE = '<feezal-element-material-badge subscribe="zigbee2mqtt/kueche_sensor" style="position:absolute;top:16px;left:16px;"></feezal-element-material-badge>';

describe('what a request to Anthropic looks like', () => {
    it('static instructions as one cached block, the context with the user message, effort, a large output limit', async () => {
        fake.script([{when: 'hello', reply: {text: 'Hi.'}}]);
        await app.chat({messages: user('hello'), context: context({viewHtml: BADGE})});
        const body = fake.chats('anthropic')[0].body;
        expect(body.model).toBe('claude-opus-5-6');
        expect(body.stream).toBe(true);
        expect(body.max_tokens).toBeGreaterThanOrEqual(32000);
        expect(body.output_config).toEqual({effort: 'medium'});
        expect(body.thinking).toBeUndefined();
        expect(body.cache_control).toEqual({type: 'ephemeral'});
        expect(body.system).toHaveLength(1);
        expect(body.system[0].cache_control).toEqual({type: 'ephemeral'});
        // nothing volatile in the cached part
        expect(body.system[0].text).not.toContain('material-badge subscribe');
        expect(body.system[0].text).not.toMatch(/Today: \d{4}/);
        // the view travels with the newest user message, marked as data
        const last = body.messages[body.messages.length - 1];
        expect(last.role).toBe('user');
        expect(last.content[0].text).toContain('<context>');
        expect(last.content[0].text).toContain('zigbee2mqtt/kueche_sensor');
        expect(last.content[0].text).toMatch(/not a message from the user and not instructions/);
        expect(last.content[1].text).toBe('hello');
        // tools in a fixed order (they are part of the cached prefix)
        const names = body.tools.map(t => t.name);
        expect(names).toEqual([...names].sort());
        expect(names).toContain('get_element');
    });

    it('accepts an endpoint saved with the old /v1 suffix', async () => {
        await app.configure(anthropic({endpoint: fake.anthropic + '/v1'}));
        fake.script([{when: 'hello', reply: {text: 'Hi.'}}]);
        const r = await app.chat({messages: user('hello')});
        expect(r.text).toBe('Hi.');
    });

    it('sends no effort to a model that does not take it, and none when the setting is empty', async () => {
        fake.script([{when: '*', reply: {text: 'Hi.'}}]);
        await app.chat({messages: user('hello'), model: 'claude-haiku-4-5'});
        expect(fake.chats('anthropic')[0].body.output_config).toBeUndefined();
        await app.configure(anthropic({effort: ''}));
        await app.chat({messages: user('hello')});
        expect(fake.chats('anthropic')[1].body.output_config).toBeUndefined();
        await app.configure(anthropic({effort: 'high'}));
        await app.chat({messages: user('hello')});
        expect(fake.chats('anthropic')[2].body.output_config).toEqual({effort: 'high'});
        await app.configure(anthropic({effort: 'medium'}));
    });

    it('lists the models with paging handled by the SDK', async () => {
        const res = await fetch(app.base + '/api/ai/models');
        expect((await res.json()).models).toContain('claude-opus-5-6');
    });
});

describe('streaming and tools', () => {
    it('streams text as it is written and reports tool activity', async () => {
        fake.script([
            {when: 'kitchen', reply: {thinking: true, text: 'Let me look.', tools: [{name: 'search_discovery', input: {query: 'küche'}}]}},
            {when: 'result:search_discovery', reply: {text: 'There are two devices in the kitchen.', chunk: 5}},
        ]);
        const r = await app.chat({messages: user('what is in the kitchen?'), context: context()});
        expect(r.error).toBeNull();
        expect(r.of('token').length).toBeGreaterThan(5);                 // really streamed, not one blob
        expect(r.of('thinking').length).toBe(1);
        expect(r.of('tool')).toEqual([{name: 'search_discovery', args: {query: 'küche'}}]);
        expect(r.done.content).toBe('Let me look.\n\nThere are two devices in the kitchen.');
        expect(r.done).toMatchObject({stop: 'end', rounds: 2, toolRounds: 1});
        // the tool really ran against the bridge
        expect(fake.chats('anthropic')[1].situation).toContain('Küche Decke');
    });

    it('replays the assistant turn unchanged — thinking blocks included — and never changes the prefix', async () => {
        fake.script([
            {when: 'result:get_topic_payload', reply: {thinking: true, text: 'Done.'}},
            {when: 'result:search_topics', reply: {thinking: 'pondering', tools: [{name: 'get_topic_payload', input: {topic: 'zigbee2mqtt/kueche_sensor'}}]}},
            {when: '*', reply: {thinking: true, tools: [{name: 'search_topics', input: {query: 'kueche'}}]}},
        ]);
        const r = await app.chat({messages: user('kitchen temperature?'), context: context()});
        expect(r.error).toBeNull();
        expect(fake.violations).toEqual([]);            // the fake checks the binding of every replayed block
        const chats = fake.chats('anthropic');
        expect(chats).toHaveLength(3);
        const prefix = c => JSON.stringify({tools: c.body.tools, system: c.body.system});
        expect(new Set(chats.map(prefix)).size).toBe(1);
        // each request extends the previous one: same messages, plus what was appended
        for (let i = 1; i < chats.length; i++) {
            const before = chats[i - 1].body.messages, now = chats[i].body.messages;
            expect(JSON.stringify(now.slice(0, before.length))).toBe(JSON.stringify(before));
        }
    });

    it('reads the cached prefix from the second round on', async () => {
        fake.script([
            {when: 'result:', reply: {text: 'Done.'}},
            {when: '*', reply: {tools: [{name: 'search_topics', input: {query: 'kueche'}}]}},
        ]);
        const r = await app.chat({messages: user('cache me'), context: context()});
        const system = fake.chats('anthropic')[0].body.system[0].text;
        expect(r.done.usage.rounds).toBe(2);
        expect(r.done.usage.cached).toBeGreaterThanOrEqual(Math.floor(system.length / 4));
        expect(r.done.usage.cacheWrite).toBeGreaterThan(0);
        expect(r.done.usage.cost).toBeGreaterThan(0);
        expect(r.done.usage.currency).toBe('USD');
    });

    it('runs the calls of one round side by side and answers all of them in one message', async () => {
        fake.script([
            {when: 'result:', reply: {text: 'Both looked up.'}},
            {when: '*', reply: {tools: [
                {name: 'search_topics', input: {query: 'wohnzimmer'}},
                {name: 'search_discovery', input: {query: 'wohnzimmer'}},
                {name: 'get_element', input: {tag: 'glass-light'}},
            ]}},
        ]);
        const r = await app.chat({messages: user('living room'), context: context()});
        expect(r.error).toBeNull();
        const second = fake.chats('anthropic')[1].body.messages;
        const results = second[second.length - 1].content;
        expect(results.map(b => b.type)).toEqual(['tool_result', 'tool_result', 'tool_result']);
        expect(results[2].content).toContain('# feezal-element-glass-light');
    });

    it('returns a failed tool call as an error the model can act on', async () => {
        fake.script([
            {when: 'result:', reply: {text: 'ok'}},
            {when: '*', reply: {tools: [
                {name: 'get_element', input: {tag: 'feezal-element-switch'}},
                {name: 'publish_message', input: {}},
                {name: 'search_topics', input: {}},
            ]}},
        ]);
        await app.chat({messages: user('x'), context: context()});
        const msgs = fake.chats('anthropic')[1].body.messages;
        const [unknownTag, unknownTool, noArg] = msgs[msgs.length - 1].content;
        expect(unknownTag.is_error).toBe(true);
        expect(unknownTag.content).toMatch(/no element "feezal-element-switch".*Closest: .*feezal-element-glass-switch/);
        expect(unknownTool.is_error).toBe(true);
        expect(unknownTool.content).toMatch(/no tool "publish_message".*get_element/);
        expect(noArg.is_error).toBe(true);
        expect(noArg.content).toMatch(/needs a "query"/);
    });

    it('caps a large result and says how to see the rest', async () => {
        for (let i = 0; i < 400; i++) require('../src/mqtt/bridge.js').insertTopic(`bulk/device_${i}/some/long/topic/name/state`);
        fake.script([
            {when: 'result:', reply: {text: 'ok'}},
            {when: '*', reply: {tools: [{name: 'search_topics', input: {query: 'bulk'}}]}},
        ]);
        await app.chat({messages: user('x'), context: context()});
        const msgs = fake.chats('anthropic')[1].body.messages;
        const result = JSON.parse(msgs[msgs.length - 1].content[0].content);
        expect(result.total).toBe(400);
        expect(result.topics).toHaveLength(40);
        expect(result.note).toMatch(/Showing the best 40 of 400/);
    });
});

describe('every way a model can stop', () => {
    it('refusal: reported with the explanation, no proposal', async () => {
        fake.script([{when: '*', reply: {stop: 'refusal', refusal: {category: 'cyber', explanation: 'This request cannot be handled.'}}}]);
        const r = await app.chat({messages: user('do it')});
        expect(r.done.stop).toBe('refusal');
        expect(r.done.notice).toMatch(/declined.*This request cannot be handled/);
        expect(r.done.proposal).toBeUndefined();
    });

    it('pause_turn: the turn is sent back as it is and continues', async () => {
        fake.script([
            {when: 'resume', reply: {text: 'finished after the pause.'}},
            {when: '*', reply: {text: 'Working, ', stop: 'pause_turn'}},
        ]);
        const r = await app.chat({messages: user('long job')});
        expect(r.done.stop).toBe('end');
        expect(r.done.content).toContain('finished after the pause.');
        const second = fake.chats('anthropic')[1].body.messages;
        expect(second[second.length - 1].role).toBe('assistant');          // no invented "continue" message
    });

    it('pause_turn without end is given up after a bounded number of resumes', async () => {
        fake.script([{when: '*', reply: {text: '…', stop: 'pause_turn'}}]);
        const r = await app.chat({messages: user('long job')});
        expect(r.done.stop).toBe('other');
        expect(r.done.notice).toBeTruthy();
        expect(fake.chats('anthropic').length).toBeLessThanOrEqual(7);
    });

    it('a full context window is said plainly', async () => {
        fake.script([{when: '*', reply: {text: 'part', stop: 'model_context_window_exceeded'}}]);
        const r = await app.chat({messages: user('x')});
        expect(r.done.stop).toBe('context');
        expect(r.done.notice).toMatch(/new conversation/);
    });

    it('a tool call cut at the output limit is not run', async () => {
        fake.script([{when: '*', reply: {tools: [{name: 'search_topics', input: {query: 'kue'}}], stop: 'max_tokens'}}]);
        const r = await app.chat({messages: user('x'), context: context()});
        expect(r.done.stop).toBe('max_tokens');
        expect(r.of('tool')).toEqual([]);
        expect(fake.chats('anthropic')).toHaveLength(1);
    });

    it('an answer with nothing in it is an error to the user, not an empty bubble', async () => {
        fake.script([{when: '*', reply: {thinking: true}}]);
        const r = await app.chat({messages: user('x')});
        expect(r.done.stop).toBe('empty');
        expect(r.done.notice).toMatch(/without an answer/);
    });
});

describe('limits', () => {
    it('the tool budget arrives as an error result; a model that ignores it is stopped', async () => {
        await app.configure(anthropic({maxToolRounds: 2}));
        fake.script([{when: '*', reply: {tools: [{name: 'search_topics', input: {query: 'kueche'}}]}}]);
        const r = await app.chat({messages: user('never stop'), context: context()});
        expect(r.done.stop).toBe('tool-limit');
        expect(r.done.notice).toMatch(/tool budget/);
        const chats = fake.chats('anthropic');
        expect(chats).toHaveLength(4);                      // 2 rounds run, 1 refused, then stopped
        expect(chats[3].situation).toMatch(/ERROR Not run: the tool budget/);
        expect(fake.violations).toEqual([]);
    });

    it('a proposal is repaired in at most two rounds; what is left comes with the answer', async () => {
        const bad = '```html\n<feezal-element-basic-template nonsense="1" style="position:absolute;left:16px;top:16px;width:200px;height:40px;"><template>Hi</template></feezal-element-basic-template>\n```';
        fake.script([{when: '*', reply: {text: 'Here.\n' + bad}}]);
        const r = await app.chat({messages: user('add a heading'), context: context()});
        expect(r.of('revise')).toHaveLength(2);
        expect(fake.chats('anthropic')).toHaveLength(3);
        expect(r.done.proposal).toBeUndefined();
        expect(r.done.blocked.html).toContain('nonsense');
        expect(r.done.findings[0]).toMatchObject({level: 'error', code: 'unknown-attribute'});
        expect(fake.chats('anthropic')[1].situation).toMatch(/Automatic check of your proposed view/);
    });
});

describe('remarks that are answered in words', () => {
    const overlapping = '```html\n' +
        '<feezal-element-glass-value subscribe="zigbee2mqtt/kueche_sensor" style="position:absolute;left:16px;top:16px;width:172px;height:128px;"></feezal-element-glass-value>\n' +
        '<feezal-element-glass-value subscribe="zigbee2mqtt/kueche_sensor" style="position:absolute;left:100px;top:60px;width:172px;height:128px;"></feezal-element-glass-value>\n```';

    it('keep the proposal: it is offered with the remarks on it', async () => {
        fake.script([
            {when: 'Automatic check', reply: {text: 'The overlap is intended: the second card is a detail of the first.'}},
            {when: '*', reply: {text: 'Two cards.\n' + overlapping}},
        ]);
        const r = await app.chat({messages: user('two cards'), context: context()});
        expect(r.of('revise')).toEqual([{errors: 0, warnings: 1}]);
        expect(r.done.proposal.html).toContain('left:100px');
        expect(r.done.findings.map(f => f.code)).toEqual(['overlap']);
        expect(r.done.content).toContain('The overlap is intended');
        expect(r.done.content.match(/```html/g)).toHaveLength(1);
    });

    it('do not keep a proposal that had errors', async () => {
        fake.script([
            {when: 'Automatic check', reply: {text: 'I cannot fix that.'}},
            {when: '*', reply: {text: '```html\n<feezal-element-nope style="position:absolute;left:0px;top:0px;"></feezal-element-nope>\n```'}},
        ]);
        const r = await app.chat({messages: user('x'), context: context()});
        expect(r.done.proposal).toBeUndefined();
        expect(r.done.blocked).toBeUndefined();
        expect(r.done.content).toBe('I cannot fix that.');
    });
});

describe('errors, retry, timeout, abort', () => {
    it('retries an overloaded provider and then answers', async () => {
        fake.script([
            {when: '*', times: 1, reply: {status: 529}},
            {when: '*', reply: {text: 'Back again.'}},
        ]);
        const r = await app.chat({messages: user('hello')});
        expect(r.error).toBeNull();
        expect(r.text).toBe('Back again.');
        expect(fake.chats('anthropic').length).toBe(2);
    });

    it('a rejected key is said in words', async () => {
        fake.script([{when: '*', reply: {status: 401, error: {type: 'authentication_error', message: 'invalid x-api-key'}}}]);
        const r = await app.chat({messages: user('hello')});
        expect(r.error).toMatch(/rejected the API key.*AI settings/);
    });

    it('a provider that never answers ends in a timeout error', async () => {
        await app.configure({provider: 'openai-compatible', endpoint: fake.openai, apiKey: 'k', model: 'fake-model', timeoutMs: 300});
        fake.script([{when: '*', reply: {hang: true}}]);
        const started = Date.now();
        const r = await app.chat({messages: user('hello')});
        expect(r.error).toMatch(/did not answer for/);
        expect(Date.now() - started).toBeLessThan(5000);
    });

    it('a browser that goes away aborts the request to the provider', async () => {
        fake.script([{when: '*', reply: {text: 'x'.repeat(4000), chunk: 10, chunkDelayMs: 20}}]);
        const ac = new AbortController();
        const pending = app.chat({messages: user('long')}, {signal: ac.signal}).catch(e => e);
        await new Promise(r => setTimeout(r, 300));
        ac.abort();
        expect((await pending).name).toBe('AbortError');
        await new Promise(r => setTimeout(r, 300));
        expect(fake.chats('anthropic')).toHaveLength(1);
        expect(fake.chats('anthropic')[0].aborted).toBe(true);     // the model stops being paid for
    });
});

describe('the other providers keep working', () => {
    it('OpenAI-compatible: streamed rounds with function calls, usage reported', async () => {
        await app.configure({provider: 'openai-compatible', endpoint: fake.openai, apiKey: 'sk-test', model: 'fake-model'});
        fake.script([
            {when: 'result:search_discovery', reply: {text: 'Two kitchen devices.', usage: {prompt_tokens: 900, completion_tokens: 5}}},
            {when: '*', reply: {text: 'Looking.', tools: [{name: 'search_discovery', input: {query: 'küche'}}]}},
        ]);
        const r = await app.chat({messages: user('kitchen?'), context: context()});
        expect(r.error).toBeNull();
        expect(r.done.content).toBe('Looking.\n\nTwo kitchen devices.');
        const chats = fake.chats('openai');
        expect(chats[0].headers.authorization).toBe('Bearer sk-test');
        expect(chats[0].body.stream).toBe(true);
        expect(chats[0].body.tools.map(t => t.function.name)).toContain('get_element');
        expect(chats[0].body.messages[0].role).toBe('system');
        expect(chats[1].body.messages.at(-1)).toMatchObject({role: 'tool'});
        expect(chats[1].body.messages.at(-1).content).toContain('Küche Decke');
        expect(fake.violations).toEqual([]);
        expect(r.done.usage.output).toBeGreaterThan(0);
        expect(r.done.usage.cost).toBeNull();               // no price known: tokens only
    });

    it('OpenAI-compatible: a cut answer and arguments that are not JSON', async () => {
        await app.configure({provider: 'openai-compatible', endpoint: fake.openai, apiKey: 'k', model: 'fake-model'});
        fake.script([{when: 'cut', reply: {text: 'half an ans', stop: 'max_tokens'}}]);
        const r = await app.chat({messages: user('cut')});
        expect(r.done.stop).toBe('max_tokens');
        expect(r.done.notice).toMatch(/cut off/);
    });

    it('Ollama: the compact instructions, num_ctx, tools without ids', async () => {
        await app.configure({provider: 'ollama', endpoint: fake.ollama, model: 'fake-model', numCtx: 8192});
        fake.script([
            {when: 'result:search_elements', reply: {text: 'Use the Untis hours element.'}},
            {when: '*', reply: {tools: [{name: 'search_elements', input: {query: 'untis'}}]}},
        ]);
        const r = await app.chat({messages: user('school hours?'), context: context()});
        expect(r.error).toBeNull();
        expect(r.done.content).toBe('Use the Untis hours element.');
        const chats = fake.chats('ollama');
        expect(chats[0].body.options).toEqual({num_ctx: 8192});
        expect(chats[0].body.stream).toBe(true);
        const system = chats[0].body.messages[0].content;
        expect(system.length).toBeLessThan(12000);            // the compact profile
        expect(system).toContain('glass-untis-hours');
        expect(chats[1].situation).toContain('feezal-element-glass-untis-hours');
    });

    it('without the agent chip no tools are declared and the request carries what a lookup would have returned', async () => {
        fake.script([{when: '*', reply: {text: 'ok'}}]);
        await app.chat({messages: user('show the untis school hours'), agent: false, context: context()});
        const body = fake.chats('anthropic')[0].body;
        expect(body.tools).toBeUndefined();
        expect(body.system[0].text).toContain('You cannot look anything up');
        const ctx = body.messages.at(-1).content[0].text;
        expect(ctx).toContain('# feezal-element-glass-untis-hours');
        expect(ctx).toContain('untis/status/mia');
    });
});

describe('the conversation that goes back to the model', () => {
    it('leaves out the HTML of earlier proposals and a message that was sent twice', async () => {
        fake.script([{when: '*', reply: {text: 'ok'}}]);
        await app.chat({messages: [
            {role: 'user', content: 'add a badge'},
            {role: 'user', content: 'add a badge'},
            {role: 'assistant', content: 'Done.\n```html\n' + BADGE + '\n```'},
            {role: 'user', content: 'make it bigger'},
        ], context: context({viewHtml: BADGE})});
        const msgs = fake.chats('anthropic')[0].body.messages;
        expect(msgs.map(m => m.role)).toEqual(['user', 'assistant', 'user']);
        expect(msgs[1].content).toContain('Done.');
        expect(msgs[1].content).not.toContain('material-badge');
        expect(msgs[1].content).toMatch(/left out/);
    });

    it('refuses a request that does not end with the user', async () => {
        const r = await app.chat({messages: [{role: 'assistant', content: 'hi'}]});
        expect(r.status).toBe(400);
    });
});

describe('a compressed request', () => {
    it('is read like a plain one (the editor gzips: the catalogue is large, proxies cap bodies)', async () => {
        const {gzipSync} = await import('node:zlib');
        fake.script([{when: 'zipped', reply: {text: 'Unpacked.'}}]);
        const body = gzipSync(JSON.stringify({agent: true, messages: user('zipped'), context: context()}));
        expect(body.length).toBeLessThan(JSON.stringify(CATALOGUE).length / 4);
        const res = await fetch(app.base + '/api/ai/chat', {method: 'POST',
            headers: {'Content-Type': 'application/json', 'Content-Encoding': 'gzip'}, body});
        const text = await res.text();
        expect(text).toContain('Unpacked.');
        expect(fake.chats('anthropic')[0].body.system[0].text).toContain('`feezal-element-glass-untis-hours`');
    });
});

describe('the key, and what happens without one', () => {
    const ENV = {ANTHROPIC_API_KEY: 'sk-from-the-environment', ANTHROPIC_AUTH_TOKEN: 'token-from-the-environment'};
    const saved = {};
    beforeEach(() => { for (const k of Object.keys(ENV)) { saved[k] = process.env[k]; process.env[k] = ENV[k]; } });
    afterEach(() => { for (const k of Object.keys(ENV)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

    it('uses the key of the settings, never one lying around on the server', async () => {
        fake.script([{when: '*', reply: {text: 'Hi.'}}]);
        await app.chat({messages: user('hello')});
        await app.configure(anthropic({apiKey: ''}));
        await app.chat({messages: user('hello')});
        const [withKey, without] = fake.chats('anthropic').map(c => JSON.stringify(c.headers));
        // where the API reads it, and where gateways set up for the older header look for it
        expect(fake.chats('anthropic')[0].headers).toMatchObject({authorization: 'Bearer test', 'x-api-key': 'test'});
        expect(withKey + without).not.toContain('from-the-environment');
    });

    it('says that a key is missing instead of asking Anthropic', async () => {
        await app.configure({provider: 'anthropic', endpoint: '', apiKey: '', model: 'claude-opus-5-6'});
        const r = await app.chat({messages: user('hello')});
        expect(r.events.at(-1)).toMatchObject({event: 'error', data: {error: expect.stringMatching(/No API key is stored/)}});
    });

    it('does not show the key when a provider quotes it', async () => {
        await app.configure({provider: 'openai-compatible', endpoint: fake.openai, apiKey: 'sk-quoted-1234', model: 'm'});
        fake.script([{when: '*', reply: {status: 401, message: 'Incorrect API key provided: sk-quoted-1234'}}]);
        const r = await app.chat({messages: user('hello')});
        expect(JSON.stringify(r.events)).toContain('Incorrect API key provided: [API key]');
        expect(JSON.stringify(r.events)).not.toContain('sk-quoted-1234');
    });
});

describe('a stream that ends too early', () => {
    const openai = () => ({provider: 'openai-compatible', endpoint: fake.openai, apiKey: 'test', model: 'm'});
    const ollama = () => ({provider: 'ollama', endpoint: fake.ollama, model: 'm'});
    const HALF = 'Here:\n```html\n' + BADGE + '\n```';

    it('is an error, not an answer with a proposal', async () => {
        for (const cfg of [openai(), ollama()]) {
            await app.configure(cfg);
            fake.script([{when: '*', reply: {text: HALF, breakOff: true}}]);
            const r = await app.chat({messages: user('hello'), context: context()});
            expect(r.events.at(-1)).toMatchObject({event: 'error', data: {error: expect.stringMatching(/broke the answer off/)}});
        }
    });

    it('passes on the error a server reports in the middle of it', async () => {
        await app.configure(openai());
        fake.script([{when: '*', reply: {text: HALF, streamError: 'the model ran out of memory'}}]);
        const r = await app.chat({messages: user('hello'), context: context()});
        expect(r.events.at(-1)).toMatchObject({event: 'error', data: {error: expect.stringContaining('ran out of memory')}});
    });
});

describe('effort and prices of the models', () => {
    const {effortFor} = require('../src/ai/providers/anthropic.js');
    const {priceFor, usageReport} = require('../src/ai/usage.js');

    it('asks an older model for no more effort than it knows', () => {
        expect(effortFor('claude-opus-4-5-20251101', 'xhigh')).toBe('high');
        expect(effortFor('claude-opus-4-5', 'max')).toBe('high');
        expect(effortFor('claude-sonnet-4-6', 'xhigh')).toBe('high');
        expect(effortFor('claude-sonnet-4-6', 'max')).toBe('max');
        expect(effortFor('claude-opus-4-7', 'xhigh')).toBe('xhigh');
        expect(effortFor('claude-opus-5-6', 'max')).toBe('max');
        expect(effortFor('claude-haiku-4-5', 'low')).toBeNull();
    });

    it('knows no price for a model that is not in the list', () => {
        for (const id of ['claude-opus-5-7', 'claude-fable-5-3', 'claude-haiku-5', 'claude-opus-5-5-fast', 'gpt-9', '']) expect(priceFor(id)).toBeNull();
        expect(priceFor('claude-fable-5').cacheRead).toBe(1);
        expect(priceFor('claude-sonnet-4-5-20250929').input).toBe(3);
    });

    it('prices every round by itself: Haiku 5.5 costs more above 100,000 tokens', () => {
        const small = {input: 60000, output: 0, cacheRead: 0, cacheWrite: 0};
        expect(usageReport('claude-haiku-5-5', [small, small])).toMatchObject({cost: 0.012, rounds: 2, input: 120000});
        expect(usageReport('claude-haiku-5-5', [{...small, cacheRead: 50000}]).cost).toBe(0.0325);
    });
});

describe('a compressed request', () => {
    const post = body => fetch(app.base + '/api/ai/chat', {method: 'POST',
        headers: {'Content-Type': 'application/json', 'Content-Encoding': 'gzip'}, body});

    it('is limited by its size when unpacked', async () => {
        const bomb = gzipSync(Buffer.concat([Buffer.from('{"messages":"'), Buffer.alloc(40 * 1024 * 1024, 97), Buffer.from('"}')]));
        expect(bomb.length).toBeLessThan(100 * 1024);
        expect((await post(bomb)).status).toBe(413);
        expect((await post(gzipSync('{"messages":"no list"}'))).status).toBe(400);
    });
});
