/**
 * Three defects of the assistant's loop, each pinned through the real route
 * against the scripted provider:
 *
 *   1. an answer cut at the output limit looked like a normal one;
 *   2. a view the model was not shown could be replaced by its answer;
 *   3. the tool list changed in the middle of a turn, which current Claude
 *      models refuse once thinking blocks are replayed.
 */
import {describe, it, expect, beforeAll, afterAll, beforeEach} from 'vitest';
import {createRequire} from 'module';

const require = createRequire(import.meta.url);
const {startFakeLlm} = require('./helpers/fake-llm.js');
const {startAiApp, user} = require('./helpers/ai-chat.js');

let fake, app;

beforeAll(async () => {
    fake = await startFakeLlm();
    app = await startAiApp({provider: 'anthropic', endpoint: fake.anthropic + '/v1', apiKey: 'test', model: 'claude-opus-5-6'});
});
afterAll(async () => { await app.close(); await fake.close(); });
beforeEach(() => fake.reset());

const BADGE = '<feezal-element-material-badge subscribe="stat/mail" style="position:absolute;top:16px;left:16px;"></feezal-element-material-badge>';

describe('an answer cut at the output limit', () => {
    it('is reported as cut, not delivered as an ordinary answer', async () => {
        fake.script([{when: 'big view', reply: {text: 'Here it is:\n```html\n' + BADGE + '\n<feezal-element-mat', stop: 'max_tokens'}}]);
        const r = await app.chat({messages: user('build a big view')});
        expect(r.error).toBeNull();
        expect(r.done).toMatchObject({stop: 'max_tokens'});
        expect(r.done.proposal).toBeUndefined();
    });

    it('asks for an output limit far above one view', async () => {
        fake.script([{when: 'hello', reply: {text: 'Hi.'}}]);
        await app.chat({messages: user('hello')});
        expect(fake.chats('anthropic')[0].body.max_tokens).toBeGreaterThanOrEqual(32000);
    });
});

describe('a view the model was not shown', () => {
    it('is not replaced: the proposal is refused unless it creates a new view', async () => {
        fake.script([{when: '*', reply: {text: 'Done.\n```html\n' + BADGE + '\n```'}}]);
        const r = await app.chat({messages: user('add a mail badge'), context: {viewIncluded: false, viewHtml: '', viewName: 'main'}});
        expect(r.done.proposal).toBeUndefined();
        expect(JSON.stringify(r.done.findings)).toContain('view-unseen');
    });

    it('may still become a new view', async () => {
        fake.script([{when: '*', reply: {text: 'Done.\n```html\n<!-- @new-view: Mail -->\n' + BADGE + '\n```'}}]);
        const r = await app.chat({messages: user('add a mail badge'), context: {viewIncluded: false, viewHtml: '', viewName: 'main'}});
        expect(r.done.proposal).toMatchObject({newView: 'Mail'});
    });
});

describe('the tool list within a turn', () => {
    it('is the same in every round, also when the round limit is reached', async () => {
        await app.configure({provider: 'anthropic', endpoint: fake.anthropic + '/v1', apiKey: 'test', model: 'claude-opus-5-6', maxToolRounds: 2});
        fake.script([
            // a model that keeps looking things up, thinking before every call
            {when: 'result:search_topics ERROR', reply: {thinking: true, text: 'I found no lamp topics.'}},
            {when: '*', reply: {thinking: true, tools: [{name: 'search_topics', input: {query: 'lamp'}}]}},
        ]);
        const r = await app.chat({messages: user('wire all lamps')});
        const chats = fake.chats('anthropic');
        expect(fake.violations).toEqual([]);
        expect(r.error).toBeNull();
        expect(chats.length).toBeGreaterThanOrEqual(3);
        const tools = chats.map(c => JSON.stringify(c.body.tools));
        expect(new Set(tools).size).toBe(1);
        expect(new Set(chats.map(c => JSON.stringify(c.body.system))).size).toBe(1);
        expect(r.text).toContain('no lamp topics');
        await app.configure({provider: 'anthropic', endpoint: fake.anthropic + '/v1', apiKey: 'test', model: 'claude-opus-5-6', maxToolRounds: ''});
    });
});
