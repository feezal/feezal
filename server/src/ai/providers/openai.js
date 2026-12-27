'use strict';

/**
 * The OpenAI-compatible adapter (OpenAI, LM Studio, llama.cpp, vLLM, …) over
 * fetch: chat completions, streamed in every round, tools as function calls.
 */

const {postJson, eachLine, getJson, brokenOff, ProviderError} = require('./http.js');

const LABEL = 'The provider';

const headersFor = cfg => (cfg.apiKey ? {Authorization: 'Bearer ' + cfg.apiKey} : {});

async function listModels(cfg, base) {
    const data = await getJson(base + '/models', {headers: headersFor(cfg), label: LABEL});
    return (data.data || []).map(m => m.id).filter(Boolean);
}

function createSession(cfg, {model, system, tools, history, context}, base) {
    const messages = [{role: 'system', content: system}];
    const turns = history.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content);
    turns.forEach((m, i) => {
        const newest = i === turns.length - 1 && m.role === 'user';
        messages.push({role: m.role, content: newest && context ? context + '\n\n' + m.content : m.content});
    });
    const toolSpecs = tools && tools.length
        ? tools.map(t => ({type: 'function', function: {name: t.name, description: t.description, parameters: t.parameters}}))
        : null;
    let askUsage = true;

    async function request(signal) {
        const body = {model, messages, stream: true};
        if (toolSpecs) { body.tools = toolSpecs; body.tool_choice = 'auto'; }
        if (askUsage) body.stream_options = {include_usage: true};
        try {
            return await postJson(base + '/chat/completions', {headers: headersFor(cfg), body, signal,
                timeoutMs: Number(cfg.timeoutMs) || undefined, label: LABEL});
        } catch (err) {
            // Older servers refuse the usage option instead of ignoring it.
            if (askUsage && err instanceof ProviderError && err.status === 400 && /stream_options/i.test(err.message)) {
                askUsage = false;
                return request(signal);
            }
            throw err;
        }
    }

    return {
        provider: 'openai-compatible',
        async round({onText, onThinking, signal} = {}) {
            const stream = await request(signal);
            let text = '';
            let finish = null;
            let ended = false;
            let thinking = false;
            const calls = [];
            const usage = {input: 0, output: 0, cacheRead: 0, cacheWrite: 0};
            await eachLine(stream, line => {
                const t = line.trim();
                if (!t.startsWith('data:')) return;
                const data = t.slice(5).trim();
                if (data === '[DONE]') { ended = true; return; }
                let obj;
                try { obj = JSON.parse(data); } catch { return; }
                if (obj.error) {
                    throw new ProviderError(`${LABEL} stopped with an error: ${obj.error.message || JSON.stringify(obj.error).slice(0, 300)}`);
                }
                if (obj.usage) {
                    const cached = (obj.usage.prompt_tokens_details && obj.usage.prompt_tokens_details.cached_tokens) || 0;
                    usage.input = Math.max(0, (obj.usage.prompt_tokens || 0) - cached);
                    usage.cacheRead = cached;
                    usage.output = obj.usage.completion_tokens || 0;
                }
                const choice = obj.choices && obj.choices[0];
                if (!choice) return;
                if (choice.finish_reason) finish = choice.finish_reason;
                const delta = choice.delta || {};
                if ((delta.reasoning_content || delta.reasoning) && !thinking) { thinking = true; if (onThinking) onThinking(); }
                if (delta.content) { text += delta.content; if (onText) onText(delta.content); }
                for (const tc of delta.tool_calls || []) {
                    const i = Number.isInteger(tc.index) ? tc.index : calls.length;
                    if (!calls[i]) calls[i] = {id: '', name: '', raw: ''};
                    if (tc.id) calls[i].id = tc.id;
                    if (tc.function && tc.function.name) calls[i].name = tc.function.name;
                    if (tc.function && typeof tc.function.arguments === 'string') calls[i].raw += tc.function.arguments;
                }
            });
            if (!finish && !ended) throw brokenOff(LABEL);
            const toolCalls = calls.filter(Boolean).map((c, i) => {
                const call = {id: c.id || `call_${i}`, name: c.name, args: {}};
                try { call.args = c.raw ? JSON.parse(c.raw) : {}; } catch { call.invalid = c.raw; }
                return call;
            });
            const msg = {role: 'assistant', content: text || null};
            if (toolCalls.length) {
                msg.tool_calls = toolCalls.map((c, i) => ({id: c.id, type: 'function',
                    function: {name: c.name, arguments: calls.filter(Boolean)[i].raw || '{}'}}));
            }
            messages.push(msg);
            const stop = finish === 'length' ? 'max_tokens' : finish === 'content_filter' ? 'refusal'
                : toolCalls.length ? 'tool_use' : 'end';
            return {text, toolCalls, stop, stopDetail: '', usage};
        },
        addToolResults(results) {
            for (const r of results) messages.push({role: 'tool', tool_call_id: r.id, content: r.content});
        },
        addUser(text) { messages.push({role: 'user', content: text}); },
        resume() {},
    };
}

module.exports = {listModels, createSession};
