import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest';

import '../src/feezal-ai-chat.js';

const CATALOGUE_PKGS = [
    '@feezal/feezal-element-material-switch',
    '@feezal/feezal-element-paper-switch',
    '@feezal/feezal-element-basic-image',
    '@feezal/feezal-element-material-button'
];

function makeChat() {
    const chat = document.createElement('feezal-ai-chat');
    // _catalogue() normally introspects registered custom elements; pre-fill
    // its cache so tag correction can be tested without loading element packages.
    chat._catalogueCache = CATALOGUE_PKGS.map(p => ({tag: p.replace(/^@[^/]+\//, '')}));
    return chat;
}

beforeEach(() => {
    feezal.elements = CATALOGUE_PKGS;
});

describe('_parseFrame() — SSE frame parsing', () => {
    const chat = document.createElement('feezal-ai-chat');

    it('parses event and JSON data lines', () => {
        expect(chat._parseFrame('event: token\ndata: {"token": "Hi"}')).toEqual({
            event: 'token', obj: {token: 'Hi'}
        });
    });

    it('defaults the event to "message"', () => {
        expect(chat._parseFrame('data: {"x":1}')).toEqual({event: 'message', obj: {x: 1}});
    });

    it('concatenates multiple data lines', () => {
        expect(chat._parseFrame('data: {"a":\ndata: 1}')).toEqual({event: 'message', obj: {a: 1}});
    });

    it('returns obj null for empty or malformed data', () => {
        expect(chat._parseFrame('event: done')).toEqual({event: 'done', obj: null});
        expect(chat._parseFrame('data: {oops')).toEqual({event: 'message', obj: null});
    });
});

describe('_extractHtml() — fenced code extraction', () => {
    const chat = document.createElement('feezal-ai-chat');

    it('extracts an ```html fence', () => {
        const text = 'Here you go:\n```html\n<div>x</div>\n```\ndone';
        expect(chat._extractHtml(text)).toBe('<div>x</div>');
    });

    it('extracts a generic fence only if it contains feezal elements', () => {
        expect(chat._extractHtml('```\n<feezal-element-material-switch></feezal-element-material-switch>\n```'))
            .toContain('feezal-element-material-switch');
        expect(chat._extractHtml('```\nconsole.log(1)\n```')).toBeNull();
    });

    it('returns null when there is no fence at all', () => {
        expect(chat._extractHtml('just an answer')).toBeNull();
    });
});

describe('_validate() — model output safety', () => {
    const chat = makeChat();

    it('accepts catalogue elements with plain attributes', () => {
        expect(chat._validate('<feezal-element-material-switch label="x"></feezal-element-material-switch>'))
            .toEqual({ok: true});
        expect(chat._validate('<div><p>hello</p></div>')).toEqual({ok: true});
    });

    it('rejects script and other blocked tags', () => {
        expect(chat._validate('<script>x</script>').ok).toBe(false);
        expect(chat._validate('<iframe src="x"></iframe>').ok).toBe(false);
        expect(chat._validate('<meta charset="utf-8">').ok).toBe(false);
    });

    it('rejects non-feezal custom elements', () => {
        expect(chat._validate('<my-widget></my-widget>').ok).toBe(false);
    });

    it('rejects feezal elements missing from the catalogue', () => {
        expect(chat._validate('<feezal-element-material-unicorn></feezal-element-material-unicorn>').ok).toBe(false);
    });

    it('rejects event-handler attributes and javascript: URLs', () => {
        expect(chat._validate('<div onclick="x()"></div>').ok).toBe(false);
        expect(chat._validate('<a href="javascript:alert(1)">x</a>').ok).toBe(false);
    });
});

describe('_correctTags() — hallucinated tag correction', () => {
    it('rewrites a category-less tag to the material variant', () => {
        const chat = makeChat();
        const {html, fixes} = chat._correctTags(
            '<feezal-element-switch topic="a"></feezal-element-switch>'
        );
        expect(html).toBe('<feezal-element-material-switch topic="a"></feezal-element-material-switch>');
        expect(fixes).toEqual([['feezal-element-switch', 'feezal-element-material-switch']]);
    });

    it('leaves known tags and unmatchable tags alone', () => {
        const chat = makeChat();
        const input = '<feezal-element-material-button></feezal-element-material-button>' +
                      '<feezal-element-frobnicator></feezal-element-frobnicator>';
        const {html, fixes} = chat._correctTags(input);
        expect(html).toBe(input);
        expect(fixes).toEqual([]);
    });

    it('reports each distinct fix once', () => {
        const chat = makeChat();
        const {fixes} = chat._correctTags(
            '<feezal-element-image></feezal-element-image><feezal-element-image></feezal-element-image>'
        );
        expect(fixes).toEqual([['feezal-element-image', 'feezal-element-basic-image']]);
    });

    it('does nothing when the catalogue is empty', () => {
        feezal.elements = [];
        const chat = makeChat();
        const input = '<feezal-element-switch></feezal-element-switch>';
        expect(chat._correctTags(input)).toEqual({html: input, fixes: []});
    });
});

describe('_bestTagMatch() — category preference', () => {
    const chat = document.createElement('feezal-ai-chat');
    const elements = CATALOGUE_PKGS.map(p => ({tag: p.replace(/^@[^/]+\//, '')}));

    it('prefers material over paper for the same element name', () => {
        expect(chat._bestTagMatch('feezal-element-switch', elements))
            .toBe('feezal-element-material-switch');
    });

    it('requires the element name (last segment) to match', () => {
        expect(chat._bestTagMatch('feezal-element-toggle', elements)).toBeNull();
    });
});

describe('_validate() — a <template> child is markup in the viewer', () => {
    const chat = makeChat();
    const tpl = inner => `<feezal-element-basic-image><template>${inner}</template></feezal-element-basic-image>`;

    it('looks inside the template', () => {
        expect(chat._validate(tpl('<img src="x" onerror="alert(1)">')).ok).toBe(false);
        expect(chat._validate(tpl('<a href="javascript:alert(1)">x</a>')).ok).toBe(false);
        expect(chat._validate(tpl('<iframe src="x"></iframe>')).ok).toBe(false);
    });

    it('accepts ordinary markup there', () => {
        expect(chat._validate(tpl('<b>Living room</b> ${msg.payload}')).ok).toBe(true);
    });
});

describe('_afterAssistant() — what becomes a proposal', () => {
    const HTML = '<feezal-element-material-switch subscribe="a/b"></feezal-element-material-switch>';
    const applied = chat => { const calls = []; chat.onApply = (...a) => calls.push(a); return calls; };

    it('offers the server-checked proposal with its summary', () => {
        const chat = makeChat();
        chat._afterAssistant('x', {stop: 'end', proposal: {html: HTML, newView: null, summary: {before: 0, after: 1, kept: 0, added: 1, removed: 0}}, findings: [], fixes: []});
        expect(chat._applyError).toBeNull();
        expect(chat._pendingApply).toMatchObject({html: HTML, newView: null});
        expect(chat._summaryText(chat._pendingApply)).toBe('1 new or changed · 0 unchanged');
    });

    it('never turns a cut or refused answer into a proposal', () => {
        for (const stop of ['max_tokens', 'refusal', 'context', 'tool-limit']) {
            const chat = makeChat();
            chat._afterAssistant('```html\n' + HTML + '\n```', {stop});
            expect(chat._pendingApply).toBeNull();
        }
    });

    it('shows a blocked proposal as not applicable, with what the check found', () => {
        const chat = makeChat();
        chat._afterAssistant('x', {stop: 'end', blocked: {html: HTML}, findings: [{level: 'error', code: 'unknown-attribute', message: 'no attribute "foo"'}]});
        expect(chat._applyError).toMatch(/could not repair/);
        expect(chat._pendingApply.findings).toHaveLength(1);
    });

    it('does not replace a view the assistant was not shown', () => {
        const chat = makeChat();
        const calls = applied(chat);
        chat._sentWithView = false;
        chat._autoApply = true;
        chat._afterAssistant('x', {stop: 'end', proposal: {html: HTML, newView: null}});
        expect(chat._applyError).toMatch(/was not shown this view/);
        expect(calls).toEqual([]);
    });

    it('still creates a new view without having seen the current one', () => {
        const chat = makeChat();
        chat._sentWithView = false;
        chat._afterAssistant('x', {stop: 'end', proposal: {html: HTML, newView: 'Hall'}});
        expect(chat._applyError).toBeNull();
        expect(chat._pendingApply.newView).toBe('Hall');
    });

    it('"Always accept" applies a clean proposal and shows one the check has remarks on', () => {
        const clean = makeChat();
        const a = applied(clean);
        clean._autoApply = true;
        clean._afterAssistant('x', {stop: 'end', proposal: {html: HTML}, findings: []});
        expect(a).toHaveLength(1);

        const noted = makeChat();
        const b = applied(noted);
        noted._autoApply = true;
        noted._afterAssistant('x', {stop: 'end', proposal: {html: HTML}, findings: [{level: 'warn', code: 'overlap', message: 'two elements overlap'}]});
        expect(b).toEqual([]);
        expect(noted._pendingApply.findings).toHaveLength(1);
    });

    it('falls back to the block in the text when the server sent no verdict', () => {
        const chat = makeChat();
        chat._afterAssistant('Here:\n```html\n' + HTML + '\n```', {});
        expect(chat._pendingApply.html).toBe(HTML);
    });
});

describe('what the chat shows', () => {
    const chat = makeChat();

    it('hides a view block from the text — also one that is still being written', () => {
        expect(chat._displayText('Done.\n```html\n<b>x</b>\n```')).toBe('Done.');
        expect(chat._displayText('Working…\n```html\n<feezal-element-mat')).toBe('Working…');
        expect(chat._displayText('Run:\n```\nmosquitto_pub -t a\n```')).toContain('mosquitto_pub');
    });

    it('formats tokens and cost of an answer', () => {
        expect(chat._usageText({input: 12345, cached: 9800, output: 1234, cost: 0.0213, rounds: 3})).toBe('12k in (9.8k cached) · 1.2k out · $0.02 · 3 rounds');
        expect(chat._usageText({input: 900, cached: 0, output: 40, cost: null, rounds: 1})).toBe('900 in · 40 out');
        expect(chat._usageText({input: 900, cached: 0, output: 40, cost: 0.0004, rounds: 1})).toBe('900 in · 40 out · $0.0004');
    });

    it('adds the conversation up', () => {
        chat._messages = [{role: 'user', content: 'a'}, {role: 'assistant', content: 'b', usage: {output: 10, cost: 0.02}},
            {role: 'assistant', content: 'c', usage: {output: 5, cost: 0.011}}];
        expect(chat._totalText()).toBe('conversation $0.03');
        chat._messages = [{role: 'assistant', content: 'b', usage: {output: 1500, cost: null}}];
        expect(chat._totalText()).toBe('conversation 1.5k out');
        chat._messages = [];
        expect(chat._totalText()).toBe('');
    });

    it('labels the tool that is running', () => {
        expect(chat._toolLabel({name: 'get_element', args: {tag: 'feezal-element-glass-light'}})).toBe('reading element: glass-light');
        expect(chat._toolLabel({name: 'search_elements', args: {query: 'gauge'}})).toBe('searching elements: gauge');
    });
});

describe('_validate() — code in the places a list of tags does not see', () => {
    const chat = makeChat();
    const el = (attrs, inner = '') => `<feezal-element-basic-image ${attrs}>${inner}</feezal-element-basic-image>`;
    const ok = html => chat._validate(html).ok;

    it('checks what a template would run', () => {
        expect(ok(el('', '<template>${feezal.connection.pub("a", 1)}</template>'))).toBe(false);
        expect(ok(el('', '<template>`;alert(1);`</template>'))).toBe(false);
        expect(ok(el('', '<template>&#36;{fetch(1)}</template>'))).toBe(false);
        expect(ok(el('', '<template>${msg.payload > 20 ? "warm" : "cold"}</template>'))).toBe(true);
    });

    it('refuses a placeholder the server did not fill in', () => {
        expect(ok(el('src="http://FEEZAL_SECRET_0123456789abcdef@cam.invalid/a.jpg"'))).toBe(false);
    });

    it('checks the attribute the dialogs compile, and markup inside attributes', () => {
        expect(ok(el('template="${fetch(1)}"'))).toBe(false);
        expect(ok(el('template="<b>${msg.payload}</b>"'))).toBe(true);
        expect(ok(el('label="&lt;img src=x onerror=alert(1)&gt;"'))).toBe(false);
        expect(ok(el('label="&lt; 5 °C"'))).toBe(true);
        expect(ok(el('src="java&#10;script:alert(1)"'))).toBe(false);
    });

    it('leaves the code the view already had alone', () => {
        const own = el('', '<script type="text/feezal">fzl.sub("a", p => fetch(p));</script>') +
            el('', '<template>${window.innerWidth > 3}</template>');
        expect(ok(own)).toBe(false);
        chat._sentHtml = own;
        expect(ok('<p>new</p>' + own)).toBe(true);
        expect(ok(own.replace('fetch(p)', 'fetch(p, 1)'))).toBe(false);
        expect(ok(own.replace('type="text/feezal"', ''))).toBe(false);
        chat._sentHtml = '';
    });
});

describe('_send() — answers that end badly or arrive late', () => {
    const HTML = '<feezal-element-material-switch subscribe="a/b"></feezal-element-material-switch>';
    const frame = (event, obj) => `event: ${event}\ndata: ${JSON.stringify(obj)}\n\n`;
    let release;

    function serve(text, {hold = false} = {}) {
        vi.stubGlobal('fetch', vi.fn(async url => {
            if (!String(url).endsWith('/chat')) return {ok: true, json: async () => ({})};
            let sent = false;
            const gate = hold ? new Promise(resolve => { release = resolve; }) : null;
            return {ok: true, body: {getReader: () => ({
                read: async () => {
                    if (sent) return {done: true};
                    sent = true;
                    if (gate) await gate;
                    return {done: false, value: new TextEncoder().encode(text)};
                },
                cancel: async () => {},
            })}};
        }));
    }
    afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

    it('does not take a broken-off stream for an answer', async () => {
        serve(frame('token', {token: 'Here:\n```html\n' + HTML + '\n```'}));
        const chat = makeChat();
        chat._messages = [];
        await chat._send('change it');
        expect(chat._error).toMatch(/connection was lost/);
        expect(chat._pendingApply).toBeNull();
        expect(chat._messages).toEqual([]);
    });

    it('drops an answer that arrives after another conversation was opened', async () => {
        serve(frame('done', {content: 'late', stop: 'end', proposal: {html: HTML}, findings: []}), {hold: true});
        const chat = makeChat();
        chat._messages = [];
        chat._autoApply = true;
        const calls = [];
        chat.onApply = (...a) => { calls.push(a); };
        const sending = chat._send('change it');
        await vi.waitFor(() => expect(release).toBeTypeOf('function'));
        chat._newConversation();
        expect(chat._streaming).toBe(false);
        release();
        await sending;
        expect(chat._messages).toEqual([]);
        expect(calls).toEqual([]);
    });
});

describe('applying — to the view the proposal was made for', () => {
    const HTML = '<feezal-element-material-switch subscribe="a/b"></feezal-element-material-switch>';

    it('names the view, and shows why when it could not be applied', () => {
        const chat = makeChat();
        const calls = [];
        chat.onApply = (...a) => { calls.push(a); return 'The view "Hall" does not exist any more.'; };
        chat._sentView = 'Hall';
        chat._afterAssistant('x', {stop: 'end', proposal: {html: HTML}, findings: []});
        chat._accept();
        expect(calls).toEqual([[HTML, 'Hall', null]]);
        expect(chat._applyError).toMatch(/does not exist/);
        expect(chat._pendingApply.html).toBe(HTML);
    });

    it('does not apply unseen what the server did not check', () => {
        const chat = makeChat();
        const calls = [];
        chat.onApply = (...a) => { calls.push(a); };
        chat._autoApply = true;
        chat._afterAssistant('```html\n' + HTML + '\n```', {});
        expect(calls).toEqual([]);
        expect(chat._pendingApply.html).toBe(HTML);
    });

    it('forgets "Always accept" when another conversation is loaded', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ok: true, json: async () => ({id: 'c2', messages: []})})));
        const chat = makeChat();
        chat._autoApply = true;
        await chat._loadConversation('c2');
        expect(chat._conversationId).toBe('c2');
        expect(chat._autoApply).toBe(false);
        vi.unstubAllGlobals();
    });
});
