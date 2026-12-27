'use strict';

/**
 * The AI assistant's REST surface: /api/ai/config, /models, /chat and
 * /conversations. Mounted by routes/api.js behind the editor's authentication.
 */

const aiConfig = require('../ai/config.js');
const aiProviders = require('../ai/providers.js');
const aiConversations = require('../ai/conversations.js');
const aiTools = require('../ai/tools.js');
const catalogueLib = require('../ai/catalogue.js');
const {buildInstructions, buildContext, toollessExtra, profileFor} = require('../ai/prompt.js');
const {checkProposal, stripProposal} = require('../ai/check.js');
const {runTurn} = require('../ai/loop.js');
const {createSecrets} = require('../ai/secrets.js');
const bridge = require('../mqtt/bridge.js');

const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max'];
const PROFILES = ['auto', 'full', 'compact'];
const OMITTED = '[The view HTML you proposed here is left out. The view as it is now is in the context of the newest message.]';

/** An integer setting: absent → keep, ''/null → clear, else clamp. */
function intSetting(next, existing, body, key, min, max) {
    const raw = body[key];
    if (raw === undefined) {
        if (Number.isInteger(existing[key])) next[key] = existing[key];
    } else if (raw !== '' && raw !== null) {
        const n = parseInt(raw, 10);
        if (Number.isFinite(n)) next[key] = Math.max(min, Math.min(max, n));
    }
}

/** Providers and proxies like to quote what they were sent. */
const withoutKey = (text, cfg) => (cfg.apiKey ? String(text).split(cfg.apiKey).join('[API key]') : text);

/** What goes back to the model as the conversation so far. */
function historyOf(messages) {
    const turns = [];
    for (const m of messages) {
        if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string' || !m.content.trim()) continue;
        const prev = turns[turns.length - 1];
        // The same message twice in a row (a resend after an error) is one message.
        if (prev && prev.role === 'user' && m.role === 'user' && prev.content === m.content) continue;
        turns.push({role: m.role, content: m.content});
    }
    // Earlier proposals are not sent back: the view itself is in the context,
    // and a copy of it per answer would grow the request with every turn.
    return turns.map(m => (m.role === 'assistant' ? {role: m.role, content: stripProposal(m.content, OMITTED)} : m));
}

/** Topics that have a word in common with the request — for a model without tools. */
function topicsFor(text) {
    const all = bridge.getAllTopics();
    const out = new Set();
    for (const w of aiTools.queryWords(text)) {
        if (w.length < 4) continue;
        for (const t of aiTools.matchTopics(all, w, 12)) out.add(t);
        if (out.size >= 60) break;
    }
    return [...out];
}

function mountAiRoutes(router, {storage}) {
    // Browser-safe config (never returns the API key).
    router.get('/ai/config', async (_req, res) => {
        try {
            const cfg = await aiConfig.loadAiConfig(storage);
            res.json(aiConfig.publicAiConfig(cfg));
        } catch (err) {
            res.status(500).json({error: err.message});
        }
    });

    // Save config. Body: {provider, apiKey?, model?, endpoint?, effort?, promptProfile?, maxToolRounds?, numCtx?, timeoutMs?}.
    // Omitting apiKey keeps the stored one, unless the provider or the endpoint's
    // host changes (the answer then says keyDropped); passing "" clears it.
    router.put('/ai/config', async (req, res) => {
        const body = req.body || {};
        const {provider, apiKey, model, endpoint} = body;
        if (!aiProviders.PROVIDERS.includes(provider)) {
            return res.status(400).json({error: 'provider must be one of: ' + aiProviders.PROVIDERS.join(', ')});
        }
        const badEndpoint = aiProviders.endpointProblem(endpoint);
        if (badEndpoint) return res.status(400).json({error: badEndpoint});
        for (const key of ['apiKey', 'model']) {
            if (body[key] !== undefined && typeof body[key] !== 'string') return res.status(400).json({error: `${key} must be a string`});
        }
        if (body.effort !== undefined && !EFFORTS.includes(body.effort)) {
            return res.status(400).json({error: 'effort must be one of: ' + EFFORTS.filter(Boolean).join(', ') + ' (or empty)'});
        }
        if (body.promptProfile !== undefined && !PROFILES.includes(body.promptProfile)) {
            return res.status(400).json({error: 'promptProfile must be one of: ' + PROFILES.join(', ')});
        }
        try {
            const existing = await aiConfig.loadAiConfig(storage);
            const next = {
                provider,
                model:    model || '',
                endpoint: endpoint || '',
            };
            // A stored key goes to the provider and host it was entered for, never to another one.
            const keep = apiKey === undefined && Boolean(existing.apiKey);
            const keyDropped = keep && aiProviders.keyOwner(existing) !== aiProviders.keyOwner(next);
            next.apiKey = keep && !keyDropped ? existing.apiKey : (apiKey || '').trim();
            // Agent tool-round cap and Ollama's context window.
            intSetting(next, existing, body, 'maxToolRounds', 1, 100);
            intSetting(next, existing, body, 'numCtx', 512, 1048576);
            // How long a model server may stay silent before the request is given up (ms).
            intSetting(next, existing, body, 'timeoutMs', 200, 3600000);
            const effort = body.effort === undefined ? existing.effort : body.effort;
            if (effort !== undefined) next.effort = effort;
            const profile = body.promptProfile === undefined ? existing.promptProfile : body.promptProfile;
            if (profile && profile !== 'auto') next.promptProfile = profile;
            await aiConfig.saveAiConfig(storage, next);
            res.json({...aiConfig.publicAiConfig(next), ...(keyDropped ? {keyDropped} : {})});
        } catch (err) {
            res.status(500).json({error: err.message});
        }
    });

    // List models for the configured provider (also doubles as a connection test).
    router.get('/ai/models', async (_req, res) => {
        let cfg = {};
        try {
            cfg = await aiConfig.loadAiConfig(storage);
            if (!cfg.provider) return res.status(400).json({error: 'AI not configured'});
            const models = await aiProviders.listModels(cfg);
            res.json({models});
        } catch (err) {
            res.status(502).json({error: withoutKey(err.message, cfg)});
        }
    });

    // The chat. Body: {messages:[{role,content}], context?, model?, agent?}.
    // Answers as SSE: token · thinking · tool · revise · done · error, JSON data each.
    router.post('/ai/chat', async (req, res) => {
        const {messages, context, model, agent} = req.body || {};
        if (!Array.isArray(messages)) {
            return res.status(400).json({error: 'messages[] required'});
        }
        let cfg;
        try {
            cfg = await aiConfig.loadAiConfig(storage);
        } catch (err) {
            return res.status(500).json({error: err.message});
        }
        if (!cfg.provider) return res.status(400).json({error: 'AI not configured'});
        const useModel = model || cfg.model;
        if (!useModel) return res.status(400).json({error: 'no model selected'});
        const history = historyOf(messages);
        if (!history.length || history[history.length - 1].role !== 'user') {
            return res.status(400).json({error: 'the last message must be the user\'s'});
        }

        const ctx = context && typeof context === 'object' ? context : {};
        const agentMode = agent === true;
        const catalogue = catalogueLib.normalise(ctx.elements);
        const viewIncluded = ctx.viewIncluded !== false;
        const viewHtml = viewIncluded ? String(ctx.viewHtml || '') : '';
        const userText = history[history.length - 1].content;

        const system = buildInstructions({catalogue, tools: agentMode, profile: profileFor(cfg)});
        // Nothing below goes to the provider without passing through `redact`.
        const secrets = createSecrets({viewHtml});
        const {redact} = secrets;
        const contextBlock = redact(buildContext({
            viewIncluded, viewHtml,
            viewName: ctx.viewName, views: ctx.views, canvas: ctx.canvas, layout: ctx.layout,
            theme: ctx.theme, language: ctx.language, files: ctx.files,
            date: new Date().toISOString().slice(0, 10),
            extra: agentMode ? '' : toollessExtra({catalogue, userText, viewHtml, topics: topicsFor(userText)}),
        }));
        const check = html => {
            const real = secrets.restore(html);
            const result = checkView(real.html);
            // What the model gets back, and what stands in the answer and in the
            // stored conversation, has the placeholders; only the proposal itself does not.
            const findings = [...secrets.findingsFor(real.misplaced), ...result.findings]
                .map(f => ({...f, message: redact(f.message)}));
            return {...result, findings, fixes: result.fixes.map(redact), shown: redact(result.html)};
        };
        const checkView = html => checkProposal(html, {
            catalogue, canvas: ctx.canvas && ctx.canvas.fixed ? ctx.canvas : null, topics: bridge.getAllTopics(), icons: ctx.icons,
            entities: bridge.getDiscoveredEntities(),
            currentHtml: viewHtml, viewIncluded, userText: history.filter(m => m.role === 'user').map(m => m.content).join('\n'),
            positioned: !ctx.layout || ctx.layout === 'absolute',
        });

        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        if (typeof res.flushHeaders === 'function') res.flushHeaders();

        const controller = new AbortController();
        res.on('close', () => { if (!res.writableEnded) controller.abort(); });
        const send = (event, data) => { if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
        // A model may think for a while before its first word; keep proxies from closing the stream.
        const ping = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 15000);

        try {
            const result = await runTurn({
                cfg, model: useModel, system, context: contextBlock,
                history: history.map(m => ({...m, content: redact(m.content)})),
                tools: agentMode ? aiTools.TOOL_SPECS : [],
                execTool: (name, args) => aiTools.executeTool(name, args, {catalogue, clean: redact}),
                check,
                emit: send,
                signal: controller.signal,
            });
            send('done', result);
        } catch (err) {
            if (!controller.signal.aborted) send('error', {error: withoutKey(err.message, cfg)});
        } finally {
            clearInterval(ping);
            res.end();
        }
    });

    // Conversations (server-side history).
    router.get('/ai/conversations', async (_req, res) => {
        try {
            res.json({conversations: await aiConversations.listConversations(storage)});
        } catch (err) {
            res.status(500).json({error: err.message});
        }
    });

    router.get('/ai/conversations/:id', async (req, res) => {
        const c = await aiConversations.getConversation(storage, req.params.id);
        if (!c) return res.status(404).json({error: 'not found'});
        res.json(c);
    });

    router.put('/ai/conversations/:id', async (req, res) => {
        const {title, messages} = req.body || {};
        try {
            const conv = await aiConversations.saveConversation(storage,
                {id: req.params.id, title, messages});
            res.json(conv);
        } catch (err) {
            res.status(400).json({error: err.message});
        }
    });

    router.delete('/ai/conversations/:id', async (req, res) => {
        try {
            await aiConversations.deleteConversation(storage, req.params.id);
            res.status(204).send();
        } catch (err) {
            res.status(500).json({error: err.message});
        }
    });
}

module.exports = {mountAiRoutes, historyOf};
