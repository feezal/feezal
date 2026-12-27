/** The AI tab of the editor settings: what Save and Test connection tell the user. */
import {describe, it, expect, vi, afterEach} from 'vitest';
import '../src/feezal-sidebar-editor.js';

const answers = {};
const reply = (status, body) => ({ok: status < 400, status, json: async () => body});
const panel = () => {
    vi.stubGlobal('fetch', vi.fn(async (url, options) => (options?.method === 'PUT' ? answers.save : answers.models)));
    const el = document.createElement('feezal-sidebar-editor');
    el._aiProvider = 'anthropic';
    return el;
};
afterEach(() => vi.unstubAllGlobals());

describe('AI settings', () => {
    it('Test connection shows why saving failed, and does not test the old settings', async () => {
        answers.save = reply(400, {error: 'The endpoint must be a complete address'});
        answers.models = reply(200, {models: ['a']});
        const el = panel();
        await el._testAi();
        expect(el._aiStatus).toBe('err:The endpoint must be a complete address');
        expect(el._aiBusy).toBe(false);
    });

    it('says that the key has to be entered again after the endpoint changed', async () => {
        answers.save = reply(200, {hasKey: false, keyDropped: true});
        const el = panel();
        el._aiHasKey = true;
        await el._testAi();
        expect(el._aiHasKey).toBe(false);
        expect(el._aiStatus).toMatch(/Enter the key/);
    });

    it('can remove a stored key', async () => {
        answers.save = reply(200, {hasKey: false});
        const el = panel();
        el._aiHasKey = true;
        await el._removeAiKey();
        expect(JSON.parse(fetch.mock.calls.find(c => c[1]?.method === 'PUT')[1].body).apiKey).toBe('');
        expect(el._aiHasKey).toBe(false);
        expect(el._aiStatus).toMatch(/removed/);
    });

    it('counts the models of a working connection', async () => {
        answers.save = reply(200, {hasKey: true});
        answers.models = reply(200, {models: ['a', 'b']});
        const el = panel();
        await el._testAi();
        expect(el._aiStatus).toBe('ok:Connected — 2 models');
    });
});
