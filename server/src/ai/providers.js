'use strict';

/**
 * AI providers: Anthropic (official SDK), OpenAI-compatible and Ollama (fetch).
 *
 * Each adapter offers the same two things — the model list, and a *session*:
 * one user turn's conversation in the provider's own message format, to which
 * rounds are only ever appended.
 *
 *   const s = createSession(cfg, {model, system, tools, history, context, effort});
 *   const r = await s.round({onText, onThinking, signal});
 *     → {text, toolCalls:[{id,name,args,invalid?}], stop, stopDetail, usage}
 *       stop: 'end' | 'tool_use' | 'max_tokens' | 'refusal' | 'pause' | 'context' | 'other'
 *   s.addToolResults([{id, name, content, isError}]);   // answers every call of the round
 *   s.addUser(text);
 *
 * The loop on top of it is in loop.js and knows nothing about providers.
 */

const anthropic = require('./providers/anthropic.js');
const openai = require('./providers/openai.js');
const ollama = require('./providers/ollama.js');

const PROVIDERS = ['openai-compatible', 'anthropic', 'ollama'];

// The suggested model per provider — shown in the settings, never forced.
const SUGGESTED = {
    anthropic: {model: 'claude-opus-5-6', effort: 'medium', alternatives: ['claude-sonnet-5-6', 'claude-haiku-5-5']},
};

const DEFAULT_ENDPOINT = {
    anthropic: 'https://api.anthropic.com',
    ollama: 'http://localhost:11434',
    'openai-compatible': 'https://api.openai.com/v1',
};

/** The address requests go to: the configured one, or the provider's own. */
function endpointFor(cfg) {
    const base = String(cfg.endpoint || DEFAULT_ENDPOINT[cfg.provider] || '').replace(/\/+$/, '');
    // Anthropic's SDK adds /v1 itself; endpoints saved by earlier versions end in it.
    return cfg.provider === 'anthropic' ? base.replace(/\/v1$/, '') : base;
}

/** What is wrong with an endpoint someone typed — a sentence, or null. */
function endpointProblem(endpoint) {
    if (endpoint === undefined || endpoint === null || endpoint === '') return null;
    let url;
    try { url = new URL(endpoint); } catch { /* below */ }
    if (typeof endpoint !== 'string' || !url || !/^https?:$/.test(url.protocol) || !url.hostname) {
        return 'The endpoint must be a complete address that starts with http:// or https://, for example http://localhost:11434.';
    }
    if (url.username || url.password) return 'The endpoint must not contain a user name or password.';
    return null;
}

/**
 * Whom a stored key belongs to: this provider at this host. A key is only ever
 * sent there — pointing the settings at another host must not hand it over.
 */
function keyOwner(cfg) {
    let origin = endpointFor(cfg);
    try { origin = new URL(origin).origin; } catch { /* compared as it is */ }
    return cfg.provider + ' ' + origin;
}

async function listModels(cfg) {
    if (cfg.provider === 'anthropic') return anthropic.listModels(cfg, endpointFor(cfg));
    if (cfg.provider === 'ollama') return ollama.listModels(cfg, endpointFor(cfg));
    return openai.listModels(cfg, endpointFor(cfg));
}

function createSession(cfg, request) {
    if (cfg.provider === 'anthropic') return anthropic.createSession(cfg, request, endpointFor(cfg));
    if (cfg.provider === 'ollama') return ollama.createSession(cfg, request, endpointFor(cfg));
    return openai.createSession(cfg, request, endpointFor(cfg));
}

module.exports = {PROVIDERS, SUGGESTED, endpointFor, endpointProblem, keyOwner, listModels, createSession};
