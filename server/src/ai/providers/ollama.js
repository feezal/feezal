'use strict';

/**
 * The Ollama adapter over its native /api/chat (NDJSON), streamed in every
 * round. Ollama has no tool-call ids: results answer the calls in order.
 */

const {postJson, eachLine, getJson, brokenOff, ProviderError} = require('./http.js');

const LABEL = 'Ollama';

/**
 * Request options. num_ctx matters: Ollama's default context window is small
 * and cuts the prompt silently, which reads as a model that ignores its
 * instructions.
 */
function ollamaOptions(cfg) {
    const n = Number(cfg && cfg.numCtx);
    return Number.isFinite(n) && n > 0 ? {num_ctx: n} : undefined;
}

async function listModels(cfg, base) {
    const data = await getJson(base + '/api/tags', {label: LABEL});
    return (data.models || []).map(m => m.name).filter(Boolean);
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

    return {
        provider: 'ollama',
        async round({onText, onThinking, signal} = {}) {
            const body = {model, messages, stream: true, options: ollamaOptions(cfg)};
            if (toolSpecs) body.tools = toolSpecs;
            let stream;
            try {
                stream = await postJson(base + '/api/chat', {body, signal, timeoutMs: Number(cfg.timeoutMs) || undefined, label: LABEL});
            } catch (err) {
                if (err instanceof ProviderError && err.status === 400 && /does not support tools/i.test(err.message)) {
                    throw new ProviderError(`The model "${model}" cannot call tools. Switch the "agent" chip off, or choose a model with tool support.`, {status: 400});
                }
                throw err;
            }
            let text = '';
            let reason = null;
            let thinking = false;
            const calls = [];
            const usage = {input: 0, output: 0, cacheRead: 0, cacheWrite: 0};
            await eachLine(stream, line => {
                const t = line.trim();
                if (!t) return;
                let obj;
                try { obj = JSON.parse(t); } catch { return; }
                if (obj.error) throw new ProviderError('Ollama: ' + obj.error);
                const m = obj.message || {};
                if (m.thinking && !thinking) { thinking = true; if (onThinking) onThinking(); }
                if (m.content) { text += m.content; if (onText) onText(m.content); }
                for (const tc of m.tool_calls || []) calls.push(tc);
                if (obj.done) {
                    reason = obj.done_reason || 'stop';
                    usage.input = obj.prompt_eval_count || 0;
                    usage.output = obj.eval_count || 0;
                }
            });
            if (!reason) throw brokenOff(LABEL);
            const toolCalls = calls.map((tc, i) => {
                const fn = tc.function || {};
                const call = {id: String(i), name: fn.name, args: {}};
                if (fn.arguments && typeof fn.arguments === 'object') call.args = fn.arguments;
                else if (typeof fn.arguments === 'string') {
                    try { call.args = JSON.parse(fn.arguments || '{}'); } catch { call.invalid = fn.arguments; }
                }
                return call;
            });
            const msg = {role: 'assistant', content: text};
            if (calls.length) msg.tool_calls = calls;
            messages.push(msg);
            return {text, toolCalls, stop: reason === 'length' ? 'max_tokens' : toolCalls.length ? 'tool_use' : 'end', stopDetail: '', usage};
        },
        addToolResults(results) {
            for (const r of results) messages.push({role: 'tool', tool_name: r.name, content: r.content});
        },
        addUser(text) { messages.push({role: 'user', content: text}); },
        resume() {},
    };
}

module.exports = {listModels, createSession, ollamaOptions};
