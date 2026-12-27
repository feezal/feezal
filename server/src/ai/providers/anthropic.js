'use strict';

/**
 * The Anthropic adapter, on the official SDK: it assembles the stream into the
 * final message, retries 429/5xx/529 and connection errors, and gives typed
 * errors — the parts a hand-written fetch loop got wrong.
 *
 * What this adapter guarantees towards the API:
 *   - the request prefix is stable: tools in a fixed order, then one system
 *     block with a cache breakpoint; nothing that changes between requests is
 *     in either. The growing conversation is cached by the top-level
 *     `cache_control`;
 *   - a turn is append-only: assistant content (thinking blocks included) goes
 *     back exactly as it came, and `tools` and `system` never change within a
 *     turn — current Claude models bind thinking blocks to both;
 *   - no `thinking` parameter (the models decide), depth is set by
 *     `output_config.effort` where the model takes it.
 */

const Anthropic = require('@anthropic-ai/sdk');
const {ProviderError, DEFAULT_TIMEOUT_MS} = require('./http.js');

const DEFAULT_MAX_TOKENS = 32000;
const modelCaps = new Map();          // model id → max output tokens, learned from /v1/models

/**
 * Key and address come from the AI settings and from nowhere else. Left to
 * itself the SDK would look for a key in the server's environment and in the
 * credentials of whoever runs it, and send that to the configured address.
 */
function clientFor(cfg, base) {
    if (!cfg.apiKey && !cfg.endpoint) {
        throw new ProviderError('No API key is stored for Anthropic. Enter one under Settings → AI Assistant.', {status: 401});
    }
    const silence = Number(cfg.timeoutMs) > 0 ? Number(cfg.timeoutMs) : 0;
    return new Anthropic({
        baseURL: base,
        apiKey: cfg.apiKey || 'none',           // a gateway of one's own may not want a key
        authToken: null,
        // Gateways that were set up for the older header still find the key there.
        ...(cfg.apiKey && !/\.anthropic\.com$/.test(new URL(base).hostname) ? {defaultHeaders: {'x-api-key': cfg.apiKey}} : {}),
        maxRetries: 2,
        timeout: silence || DEFAULT_TIMEOUT_MS * 3,
        streamIdleTimeout: silence || DEFAULT_TIMEOUT_MS,
    });
}

/**
 * The effort to ask this model for: `xhigh` came with Claude 4.7, `max` with
 * 4.6. An older model gets the highest one it knows instead of a 400.
 */
function effortFor(model, effort) {
    if (!effort || !takesEffort(model)) return null;
    const m = /^claude-(?:opus|sonnet)-4-(\d)(?!\d)/.exec(model);
    const minor = m ? Number(m[1]) : 9;
    if (effort === 'xhigh' && minor < 7) return 'high';
    if (effort === 'max' && minor < 6) return 'high';
    return effort;
}

/** Does this model take `output_config.effort`? Unknown ids (proxies, new families) are left alone. */
function takesEffort(model) {
    const m = /^claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d+))?/.exec(String(model || ''));
    if (!m) return false;
    const major = Number(m[2]);
    const minor = m[3] && m[3].length <= 2 ? Number(m[3]) : 0;
    if (m[1] === 'fable' || m[1] === 'mythos') return true;
    if (major >= 5) return true;
    if (m[1] === 'opus') return major === 4 && minor >= 5;
    if (m[1] === 'sonnet') return major === 4 && minor >= 6;
    return false;
}

function friendly(err) {
    if (err instanceof Anthropic.APIUserAbortError) return err;
    if (err instanceof Anthropic.AuthenticationError) {
        return new ProviderError('Anthropic rejected the API key (401). Check it in the AI settings.', {status: 401});
    }
    if (err instanceof Anthropic.PermissionDeniedError) {
        return new ProviderError(`Anthropic refused the request (403): ${err.message}`, {status: 403});
    }
    if (err instanceof Anthropic.NotFoundError) {
        return new ProviderError(`Anthropic does not know this model or endpoint (404): ${err.message}`, {status: 404});
    }
    if (err instanceof Anthropic.RateLimitError) {
        return new ProviderError('Anthropic is rate-limiting this key (429), also after retrying. Wait a moment and send again.', {status: 429, retryable: true});
    }
    if (err instanceof Anthropic.APIConnectionTimeoutError) {
        return new ProviderError('Anthropic did not answer in time. Try again.', {retryable: true});
    }
    if (err instanceof Anthropic.APIConnectionError) {
        return new ProviderError(`Anthropic could not be reached (${(err.cause && (err.cause.code || err.cause.message)) || err.message}).`, {retryable: true});
    }
    if (err instanceof Anthropic.APIError) {
        const overloaded = err.status === 529 || err.status === 503;
        return new ProviderError(overloaded
            ? 'Anthropic is overloaded right now, also after retrying. Try again in a minute.'
            : `Anthropic answered ${err.status}: ${err.message}`, {status: err.status, retryable: overloaded});
    }
    return err;
}

async function listModels(cfg, base) {
    const client = clientFor(cfg, base);
    const out = [];
    try {
        for await (const m of client.models.list({limit: 100})) {
            if (!m || !m.id) continue;
            out.push(m.id);
            if (Number.isInteger(m.max_tokens)) modelCaps.set(m.id, m.max_tokens);
        }
    } catch (err) {
        throw friendly(err);
    }
    return out;
}

const STOP = {end_turn: 'end', stop_sequence: 'end', tool_use: 'tool_use', max_tokens: 'max_tokens', pause_turn: 'pause',
    refusal: 'refusal', model_context_window_exceeded: 'context'};

function createSession(cfg, {model, system, tools, history, context, effort, maxTokens}, base) {
    const client = clientFor(cfg, base);
    const messages = [];
    const turns = history.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content);
    while (turns.length && turns[0].role !== 'user') turns.shift();
    turns.forEach((m, i) => {
        const newest = i === turns.length - 1 && m.role === 'user';
        messages.push(newest && context
            ? {role: 'user', content: [{type: 'text', text: context}, {type: 'text', text: m.content}]}
            : {role: m.role, content: m.content});
    });

    const cap = modelCaps.get(model);
    const params = {
        model,
        max_tokens: Math.min(Number(maxTokens) > 0 ? Number(maxTokens) : DEFAULT_MAX_TOKENS, cap || Infinity),
        system: [{type: 'text', text: system, cache_control: {type: 'ephemeral'}}],
        cache_control: {type: 'ephemeral'},
    };
    if (tools && tools.length) {
        params.tools = tools.map(t => ({name: t.name, description: t.description, input_schema: t.parameters}));
    }
    const level = effortFor(model, effort);
    if (level) params.output_config = {effort: level};

    return {
        provider: 'anthropic',
        async round({onText, onThinking, signal} = {}) {
            let message;
            try {
                const stream = client.messages.stream({...params, messages}, {signal});
                if (onText) stream.on('text', delta => onText(delta));
                if (onThinking) {
                    stream.on('streamEvent', ev => {
                        if (ev.type === 'content_block_start' && ev.content_block && ev.content_block.type === 'thinking') onThinking();
                    });
                }
                message = await stream.finalMessage();
            } catch (err) {
                throw friendly(err);
            }
            // The assistant turn goes back unchanged — thinking blocks, tool calls, everything.
            messages.push({role: 'assistant', content: message.content});
            const u = message.usage || {};
            return {
                text: message.content.filter(b => b.type === 'text').map(b => b.text).join(''),
                toolCalls: message.content.filter(b => b.type === 'tool_use').map(b => ({id: b.id, name: b.name, args: b.input || {}})),
                stop: STOP[message.stop_reason] || 'other',
                stopDetail: message.stop_details && message.stop_details.explanation || '',
                usage: {
                    input: u.input_tokens || 0, output: u.output_tokens || 0,
                    cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0,
                },
            };
        },
        addToolResults(results) {
            messages.push({role: 'user', content: results.map(r => ({
                type: 'tool_result', tool_use_id: r.id, content: r.content, ...(r.isError ? {is_error: true} : {}),
            }))});
        },
        addUser(text) { messages.push({role: 'user', content: text}); },
        /** A paused turn is resumed by sending it back as it is. */
        resume() { /* the assistant turn is already the last message */ },
    };
}

module.exports = {listModels, createSession, takesEffort, effortFor, DEFAULT_MAX_TOKENS};
