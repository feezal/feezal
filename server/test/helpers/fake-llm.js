'use strict';

/**
 * A scripted LLM provider for tests: one local HTTP server that speaks
 * Anthropic's Messages API (streaming and not), OpenAI chat completions
 * (streaming and not) and Ollama's /api/chat. feezal's configured endpoint is
 * pointed at it, so the real adapters, the real loop and the real route run —
 * only the model is scripted. No key, no network.
 *
 *   const fake = await startFakeLlm({rules: [
 *       {when: 'living room', reply: {tools: [{name: 'search_discovery', input: {query: 'living room'}}]}},
 *       {when: 'result:search_discovery', reply: {text: 'Found two lamps.'}},
 *   ]});
 *   // endpoints: fake.anthropic, fake.openai, fake.ollama
 *
 * A rule matches on the *situation* of a request: the newest user text, or —
 * when the request ends in tool results — one line per result of the form
 * `result:<tool> <content>`. `when` is a substring, a RegExp or a function of
 * (situation, request). Rules are tried in order; `times` limits how often one
 * fires. An unmatched request is answered with a plain sentence and recorded
 * in `fake.unmatched`, so a test can assert that the script was complete.
 *
 * A reply is {thinking, text, tools:[{name,input,id?}], stop, refusal,
 * status, error, hang, delayMs, chunk, usage, raw, breakOff, streamError}. `reply` may be a function
 * of (request, situation) for answers that depend on what the tools returned.
 *
 * It also enforces what the real APIs enforce, and answers 400 like they do:
 *   - every tool call of an assistant turn is answered in the next turn;
 *   - Anthropic: a replayed thinking block is valid only in the conversation
 *     that produced it — same system, same tools, same messages before it;
 *   - Anthropic: model and max_tokens are required, the first message is the user's.
 * Violations are also collected in `fake.violations`.
 *
 * A request whose connection is closed before the answer is complete is
 * marked `aborted` in the log.
 *
 * Caching is simulated the way the real API reports it: a prefix marked with
 * cache_control (or the whole request under top-level cache_control) that was
 * seen before is reported as cache_read_input_tokens, otherwise as
 * cache_creation_input_tokens.
 */

const http = require('http');
const crypto = require('crypto');

const sha = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 32);
const tokens = s => Math.ceil(String(s).length / 4);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function stripCache(value) {
    if (Array.isArray(value)) return value.map(stripCache);
    if (value && typeof value === 'object') {
        const out = {};
        for (const k of Object.keys(value)) if (k !== 'cache_control') out[k] = stripCache(value[k]);
        return out;
    }
    return value;
}

/** What a thinking block is bound to: system, tools and everything before it. */
function bindingKey(body, uptoMessageIndex) {
    return sha(JSON.stringify(stripCache({
        system: body.system || null,
        tools: body.tools || null,
        messages: (body.messages || []).slice(0, uptoMessageIndex),
    })));
}

function textOf(content) {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    return content.filter(b => b && b.type === 'text').map(b => b.text).join('\n');
}

// ── situations ───────────────────────────────────────────────────────────────

function anthropicSituation(body) {
    const msgs = body.messages || [];
    const last = msgs[msgs.length - 1];
    if (!last) return '';
    if (last.role === 'assistant') return 'resume';          // a paused turn sent back
    if (Array.isArray(last.content) && last.content.some(b => b.type === 'tool_result')) {
        const names = new Map();
        for (const m of msgs) {
            if (m.role !== 'assistant' || !Array.isArray(m.content)) continue;
            for (const b of m.content) if (b.type === 'tool_use') names.set(b.id, b.name);
        }
        return last.content.filter(b => b.type === 'tool_result')
            .map(b => `result:${names.get(b.tool_use_id) || '?'}${b.is_error ? ' ERROR' : ''} ${textOf(b.content) || String(b.content || '')}`)
            .join('\n');
    }
    return textOf(last.content);
}

function openaiSituation(body) {
    const msgs = body.messages || [];
    const last = msgs[msgs.length - 1];
    if (!last) return '';
    if (last.role !== 'tool') return typeof last.content === 'string' ? last.content : textOf(last.content);
    const names = new Map();
    for (const m of msgs) {
        for (const tc of (m.tool_calls || [])) names.set(tc.id, tc.function && tc.function.name);
    }
    const out = [];
    for (let i = msgs.length - 1; i >= 0 && msgs[i].role === 'tool'; i--) {
        const m = msgs[i];
        out.unshift(`result:${names.get(m.tool_call_id) || m.tool_name || m.name || '?'} ${m.content}`);
    }
    return out.join('\n');
}

function ollamaSituation(body) {
    const msgs = body.messages || [];
    const last = msgs[msgs.length - 1];
    if (!last) return '';
    if (last.role !== 'tool') return String(last.content || '');
    // Ollama has no call ids: results answer the calls of the last assistant turn in order.
    let ai = msgs.length - 1;
    while (ai >= 0 && msgs[ai].role === 'tool') ai--;
    const calls = (msgs[ai] && msgs[ai].tool_calls) || [];
    return msgs.slice(ai + 1).map((m, i) =>
        `result:${(calls[i] && calls[i].function && calls[i].function.name) || m.tool_name || '?'} ${m.content}`).join('\n');
}

// ── what the real APIs refuse ────────────────────────────────────────────────

function anthropicViolation(body) {
    if (!body.model) return 'model: field required';
    if (!Number.isInteger(body.max_tokens)) return 'max_tokens: field required';
    const msgs = body.messages || [];
    if (!msgs.length || msgs[0].role !== 'user') return 'messages: first message must use the "user" role';
    for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        if (m.role !== 'assistant' || !Array.isArray(m.content)) continue;
        const uses = m.content.filter(b => b.type === 'tool_use').map(b => b.id);
        if (uses.length) {
            const next = msgs[i + 1];
            const answered = new Set(next && next.role === 'user' && Array.isArray(next.content)
                ? next.content.filter(b => b.type === 'tool_result').map(b => b.tool_use_id) : []);
            const missing = uses.filter(id => !answered.has(id));
            if (missing.length) {
                return `messages.${i}: \`tool_use\` ids were found without \`tool_result\` blocks immediately after: ${missing.join(', ')}`;
            }
        }
        for (const b of m.content) {
            if (b.type !== 'thinking') continue;
            if (b.signature !== 'sig_' + bindingKey(body, i)) {
                return `messages.${i}: The block is bound to a different conversation (system, tools or earlier messages changed)`;
            }
        }
    }
    if (body.thinking && body.thinking.type === 'disabled') return 'thinking: disabled is not supported for this model';
    if (body.tool_choice && ['any', 'tool'].includes(body.tool_choice.type)) {
        return 'tool_choice: type "tool" and "any" are not supported for this model.';
    }
    return null;
}

function openaiViolation(body) {
    if (!body.model) return 'you must provide a model parameter';
    const msgs = body.messages || [];
    for (let i = 0; i < msgs.length; i++) {
        const calls = msgs[i].tool_calls;
        if (msgs[i].role !== 'assistant' || !calls || !calls.length) continue;
        const answered = new Set();
        for (let j = i + 1; j < msgs.length && msgs[j].role === 'tool'; j++) answered.add(msgs[j].tool_call_id);
        const missing = calls.map(c => c.id).filter(id => !answered.has(id));
        if (missing.length) {
            return `An assistant message with 'tool_calls' must be followed by tool messages responding to each 'tool_call_id': ${missing.join(', ')}`;
        }
    }
    return null;
}

// ── the server ───────────────────────────────────────────────────────────────

async function startFakeLlm(options = {}) {
    const state = {
        rules: [],
        requests: [],       // {api, method, url, headers, body, situation}
        unmatched: [],
        violations: [],
        models: options.models || ['fake-model', 'claude-opus-5-6'],
        cached: new Set(),
        seq: 0,
        sockets: new Set(),
    };
    const script = rules => { state.rules = (rules || []).map(r => ({...r, fired: 0})); };
    script(options.rules);

    function pick(situation, body) {
        for (const rule of state.rules) {
            if (rule.times && rule.fired >= rule.times) continue;
            const w = rule.when;
            const hit = w === undefined || w === '*' ? true
                : typeof w === 'function' ? w(situation, body)
                    : w instanceof RegExp ? w.test(situation)
                        : situation.includes(String(w));
            if (!hit) continue;
            rule.fired++;
            const reply = Array.isArray(rule.reply) ? rule.reply[Math.min(rule.fired - 1, rule.reply.length - 1)] : rule.reply;
            return typeof reply === 'function' ? reply(body, situation) : reply;
        }
        state.unmatched.push(situation);
        return {text: '(fake provider: no rule matched) ' + situation.slice(0, 120)};
    }

    const json = (res, status, obj, headers = {}) => {
        res.writeHead(status, {'Content-Type': 'application/json', ...headers});
        res.end(JSON.stringify(obj));
    };

    /** Usage as the real API reports it, with the cache simulated on the marked prefix. */
    function anthropicUsage(body, outputText) {
        const tools = JSON.stringify(stripCache(body.tools || []));
        const sys = Array.isArray(body.system) ? body.system : (body.system ? [{type: 'text', text: body.system}] : []);
        let prefix = tools;
        let markedPrefix = null;
        for (const block of sys) {
            prefix += '\u0000' + block.text;
            if (block.cache_control) markedPrefix = prefix;
        }
        const whole = prefix + '\u0000' + JSON.stringify(stripCache(body.messages || []));
        const total = tokens(whole);
        let read = 0, write = 0;
        const consider = text => {
            const key = sha(body.model + text);
            const t = tokens(text);
            if (state.cached.has(key)) read = Math.max(read, t);
            else { state.cached.add(key); write = Math.max(write, t); }
        };
        if (markedPrefix) consider(markedPrefix);
        if (body.cache_control) {
            // The automatic breakpoint sits on the last block; an earlier request
            // whose whole content is a prefix of this one is a read up to there.
            const msgs = stripCache(body.messages || []);
            let best = 0;
            for (let n = msgs.length - 1; n >= 1; n--) {
                const key = sha(body.model + prefix + '\u0000' + JSON.stringify(msgs.slice(0, n)));
                if (state.cached.has(key)) { best = tokens(prefix + JSON.stringify(msgs.slice(0, n))); break; }
            }
            if (best > read) read = best;
            state.cached.add(sha(body.model + prefix + '\u0000' + JSON.stringify(msgs)));
            write = Math.max(write, total - read);
        }
        if (read) write = Math.max(0, Math.min(write, total - read));
        return {
            input_tokens: Math.max(0, total - read - write),
            cache_creation_input_tokens: write,
            cache_read_input_tokens: read,
            output_tokens: tokens(outputText),
        };
    }

    async function anthropicMessages(req, res, body) {
        const situation = anthropicSituation(body);
        const entry = {api: 'anthropic', method: req.method, url: req.url, headers: req.headers, body, situation};
        state.requests.push(entry);
        res.on('close', () => { if (!res.writableEnded) entry.aborted = true; });
        const bad = anthropicViolation(body);
        if (bad) {
            state.violations.push(bad);
            return json(res, 400, {type: 'error', error: {type: 'invalid_request_error', message: bad}});
        }
        const reply = pick(situation, body) || {};
        entry.reply = reply;
        if (reply.delayMs) await sleep(reply.delayMs);
        if (reply.hang) return;                                   // never answers
        if (reply.status) {
            return json(res, reply.status, {type: 'error', error: reply.error || {
                type: reply.status === 429 ? 'rate_limit_error' : reply.status === 529 ? 'overloaded_error' : 'api_error',
                message: reply.message || 'scripted error',
            }}, reply.headers || {});
        }

        const blocks = [];
        if (reply.thinking) {
            blocks.push({type: 'thinking', thinking: typeof reply.thinking === 'string' ? reply.thinking : '',
                signature: 'sig_' + bindingKey(body, (body.messages || []).length)});
        }
        if (reply.text) blocks.push({type: 'text', text: reply.text});
        for (const t of (reply.tools || [])) {
            blocks.push({type: 'tool_use', id: t.id || `toolu_${String(++state.seq).padStart(4, '0')}`, name: t.name, input: t.input || {}});
        }
        for (const b of (reply.raw || [])) blocks.push(b);
        const stop = reply.stop || (blocks.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn');
        const stopDetails = stop === 'refusal'
            ? {type: 'refusal', category: (reply.refusal && reply.refusal.category) || null,
                explanation: (reply.refusal && reply.refusal.explanation) || 'The request was declined.'}
            : null;
        const outText = blocks.map(b => b.text || b.thinking || JSON.stringify(b.input || '')).join('');
        const usage = {...anthropicUsage(body, outText), ...(reply.usage || {})};
        const message = {
            id: `msg_${String(++state.seq).padStart(4, '0')}`, type: 'message', role: 'assistant', model: body.model,
            content: blocks, stop_reason: stop, stop_sequence: null, stop_details: stopDetails, usage,
        };
        if (!body.stream) return json(res, 200, message);

        res.writeHead(200, {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache'});
        const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({type, ...data})}\n\n`);
        ev('message_start', {message: {...message, content: [], stop_reason: null, stop_details: null,
            usage: {...usage, output_tokens: 1}}});
        const size = reply.chunk || 24;
        for (let i = 0; i < blocks.length; i++) {
            const b = blocks[i];
            if (b.type === 'text') {
                ev('content_block_start', {index: i, content_block: {type: 'text', text: ''}});
                for (let p = 0; p < b.text.length; p += size) {
                    ev('content_block_delta', {index: i, delta: {type: 'text_delta', text: b.text.slice(p, p + size)}});
                    if (reply.chunkDelayMs) await sleep(reply.chunkDelayMs);
                }
            } else if (b.type === 'thinking') {
                ev('content_block_start', {index: i, content_block: {type: 'thinking', thinking: '', signature: ''}});
                if (b.thinking) ev('content_block_delta', {index: i, delta: {type: 'thinking_delta', thinking: b.thinking}});
                ev('content_block_delta', {index: i, delta: {type: 'signature_delta', signature: b.signature}});
            } else if (b.type === 'tool_use') {
                ev('content_block_start', {index: i, content_block: {type: 'tool_use', id: b.id, name: b.name, input: {}}});
                const raw = JSON.stringify(b.input);
                for (let p = 0; p < raw.length; p += size) {
                    ev('content_block_delta', {index: i, delta: {type: 'input_json_delta', partial_json: raw.slice(p, p + size)}});
                }
            } else {
                ev('content_block_start', {index: i, content_block: b});
            }
            ev('content_block_stop', {index: i});
            if (reply.dropAfterBlock === i) { res.destroy(); return; }
        }
        ev('message_delta', {delta: {stop_reason: stop, stop_sequence: null, stop_details: stopDetails},
            usage: {output_tokens: usage.output_tokens}});
        ev('message_stop', {});
        res.end();
    }

    async function openaiChat(req, res, body) {
        const situation = openaiSituation(body);
        const entry = {api: 'openai', method: req.method, url: req.url, headers: req.headers, body, situation};
        state.requests.push(entry);
        res.on('close', () => { if (!res.writableEnded) entry.aborted = true; });
        const bad = openaiViolation(body);
        if (bad) {
            state.violations.push(bad);
            return json(res, 400, {error: {message: bad, type: 'invalid_request_error'}});
        }
        const reply = pick(situation, body) || {};
        entry.reply = reply;
        if (reply.delayMs) await sleep(reply.delayMs);
        if (reply.hang) return;
        if (reply.status) return json(res, reply.status, {error: {message: reply.message || 'scripted error'}}, reply.headers || {});

        const calls = (reply.tools || []).map(t => ({
            id: t.id || `call_${String(++state.seq).padStart(4, '0')}`, type: 'function',
            function: {name: t.name, arguments: JSON.stringify(t.input || {})},
        }));
        const finish = reply.stop === 'max_tokens' ? 'length' : reply.stop === 'refusal' ? 'content_filter'
            : calls.length ? 'tool_calls' : 'stop';
        const usage = {prompt_tokens: tokens(JSON.stringify(body.messages)), completion_tokens: tokens(reply.text || ''),
            ...(reply.usage || {})};
        if (!body.stream) {
            return json(res, 200, {id: 'chatcmpl-fake', model: body.model, usage, choices: [{index: 0, finish_reason: finish,
                message: {role: 'assistant', content: reply.text || null, ...(calls.length ? {tool_calls: calls} : {})}}]});
        }
        res.writeHead(200, {'Content-Type': 'text/event-stream'});
        const chunk = (delta, extra = {}) => res.write('data: ' + JSON.stringify({id: 'chatcmpl-fake', model: body.model,
            choices: [{index: 0, delta, finish_reason: null, ...extra}]}) + '\n\n');
        const size = reply.chunk || 24;
        const text = reply.text || '';
        for (let p = 0; p < text.length; p += size) {
            chunk({content: text.slice(p, p + size)});
            if (reply.chunkDelayMs) await sleep(reply.chunkDelayMs);
        }
        if (reply.streamError) { res.write('data: ' + JSON.stringify({error: {message: reply.streamError}}) + '\n\n'); return res.end(); }
        if (reply.breakOff) return res.end();                     // no finish_reason, no [DONE]
        calls.forEach((c, index) => {
            chunk({tool_calls: [{index, id: c.id, type: 'function', function: {name: c.function.name, arguments: ''}}]});
            const raw = c.function.arguments;
            for (let p = 0; p < raw.length; p += size) {
                chunk({tool_calls: [{index, function: {arguments: raw.slice(p, p + size)}}]});
            }
        });
        chunk({}, {finish_reason: finish});
        if (body.stream_options && body.stream_options.include_usage) {
            res.write('data: ' + JSON.stringify({id: 'chatcmpl-fake', model: body.model, choices: [], usage}) + '\n\n');
        }
        res.write('data: [DONE]\n\n');
        res.end();
    }

    async function ollamaChat(req, res, body) {
        const situation = ollamaSituation(body);
        const entry = {api: 'ollama', method: req.method, url: req.url, headers: req.headers, body, situation};
        state.requests.push(entry);
        res.on('close', () => { if (!res.writableEnded) entry.aborted = true; });
        const reply = pick(situation, body) || {};
        entry.reply = reply;
        if (reply.delayMs) await sleep(reply.delayMs);
        if (reply.hang) return;
        if (reply.status) return json(res, reply.status, {error: reply.message || 'scripted error'});
        const calls = (reply.tools || []).map(t => ({function: {name: t.name, arguments: t.input || {}}}));
        const done = {model: body.model, done: true, done_reason: reply.stop === 'max_tokens' ? 'length' : 'stop',
            prompt_eval_count: tokens(JSON.stringify(body.messages)), eval_count: tokens(reply.text || ''), ...(reply.usage || {})};
        if (!body.stream) {
            return json(res, 200, {...done, message: {role: 'assistant', content: reply.text || '', ...(calls.length ? {tool_calls: calls} : {})}});
        }
        res.writeHead(200, {'Content-Type': 'application/x-ndjson'});
        const size = reply.chunk || 24;
        const text = reply.text || '';
        for (let p = 0; p < text.length; p += size) {
            res.write(JSON.stringify({model: body.model, message: {role: 'assistant', content: text.slice(p, p + size)}, done: false}) + '\n');
        }
        if (reply.breakOff) return res.end();                     // no line with done: true
        if (calls.length) res.write(JSON.stringify({model: body.model, message: {role: 'assistant', content: '', tool_calls: calls}, done: false}) + '\n');
        res.write(JSON.stringify({...done, message: {role: 'assistant', content: ''}}) + '\n');
        res.end();
    }

    const server = http.createServer((req, res) => {
        let raw = '';
        req.on('data', c => { raw += c; });
        req.on('end', () => {
            let body = null;
            try { body = raw ? JSON.parse(raw) : null; } catch { return json(res, 400, {error: {message: 'invalid JSON'}}); }
            const url = req.url.split('?')[0];
            const anthropic = Boolean(req.headers['anthropic-version']);
            Promise.resolve().then(() => {
                if (req.method === 'POST' && url === '/v1/messages') return anthropicMessages(req, res, body);
                if (req.method === 'POST' && (url === '/v1/chat/completions' || url === '/chat/completions')) return openaiChat(req, res, body);
                if (req.method === 'POST' && url === '/api/chat') return ollamaChat(req, res, body);
                if (req.method === 'GET' && (url === '/v1/models' || url === '/models')) {
                    state.requests.push({api: anthropic ? 'anthropic' : 'openai', method: 'GET', url: req.url, headers: req.headers, body: null, situation: ''});
                    if (anthropic) {
                        return json(res, 200, {data: state.models.map(id => ({type: 'model', id, display_name: id,
                            created_at: '2026-01-01T00:00:00Z', max_tokens: 128000, max_input_tokens: 1000000})),
                        has_more: false, first_id: state.models[0], last_id: state.models[state.models.length - 1]});
                    }
                    return json(res, 200, {object: 'list', data: state.models.map(id => ({id, object: 'model'}))});
                }
                if (req.method === 'GET' && url === '/api/tags') {
                    state.requests.push({api: 'ollama', method: 'GET', url: req.url, headers: req.headers, body: null, situation: ''});
                    return json(res, 200, {models: state.models.map(name => ({name}))});
                }
                return json(res, 404, {error: {message: 'not found: ' + req.method + ' ' + url}});
            }).catch(err => {
                if (!res.headersSent) json(res, 500, {error: {message: err.message}});
                else res.end();
            });
        });
    });
    server.on('connection', s => { state.sockets.add(s); s.on('close', () => state.sockets.delete(s)); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}`;

    return {
        url,
        anthropic: url,             // the SDK appends /v1/messages
        openai: url + '/v1',
        ollama: url,
        script,
        get requests() { return state.requests; },
        get unmatched() { return state.unmatched; },
        get violations() { return state.violations; },
        /** Only the chat requests of one API, in order. */
        chats(api) { return state.requests.filter(r => r.method === 'POST' && (!api || r.api === api)); },
        reset() { state.requests.length = 0; state.unmatched.length = 0; state.violations.length = 0; state.cached.clear(); },
        async close() {
            for (const s of state.sockets) s.destroy();
            await new Promise(resolve => server.close(resolve));
        },
    };
}

module.exports = {startFakeLlm, bindingKey, anthropicSituation, openaiSituation};
