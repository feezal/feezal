'use strict';

const fs = require('fs').promises;
const path = require('path');
const {SUGGESTED} = require('./providers.js');

/**
 * AI assistant config (U9). Global per server — stored as a single JSON file at
 * <dataDir>/ai/config.json (A14) so the API key never lives in any site's
 * site.html and is never committed to a site git repo. Never sent to the browser.
 */

function configPath(storage) {
    return storage && storage.dataDir ? path.join(storage.dataDir, 'ai', 'config.json') : null;
}

async function loadAiConfig(storage) {
    const p = configPath(storage);
    if (!p) return {};
    try {
        const raw = await fs.readFile(p, 'utf8');
        // Earlier versions wrote the file readable for everyone on the machine.
        const {mode} = await fs.stat(p);
        if (mode & 0o077) await fs.chmod(p, 0o600).catch(() => { /* a filesystem without modes */ });
        const cfg = JSON.parse(raw);
        return cfg && typeof cfg === 'object' ? cfg : {};
    } catch {
        return {};
    }
}

async function saveAiConfig(storage, cfg) {
    const p = configPath(storage);
    if (!p) throw new Error('No dataDir configured');
    await fs.mkdir(path.dirname(p), {recursive: true});
    // The file holds the API key: readable by the server's user only, from the
    // first byte on — a mode given to an existing file would come too late.
    const tmp = `${p}.${process.pid}.tmp`;
    await fs.rm(tmp, {force: true});
    await fs.writeFile(tmp, JSON.stringify(cfg, null, 2), {encoding: 'utf8', mode: 0o600});
    await fs.rename(tmp, p);
}

/**
 * Browser-safe projection of the config — NEVER includes the API key, only a
 * boolean flag that one is present. `configured` gates the toolbar button.
 */
function publicAiConfig(cfg) {
    const provider = cfg.provider || '';
    const configured = Boolean(
        provider && (provider === 'ollama' || cfg.apiKey || cfg.endpoint)
    );
    return {
        configured,
        provider,
        model:    cfg.model || '',
        endpoint: cfg.endpoint || '',
        hasKey:   Boolean(cfg.apiKey),
        // Agent tool-round cap (U26) — null means "use the built-in default".
        maxToolRounds: Number.isInteger(cfg.maxToolRounds) ? cfg.maxToolRounds : null,
        // Ollama context window (num_ctx) — null means "use the model default".
        numCtx: Number.isInteger(cfg.numCtx) ? cfg.numCtx : null,
        // Silence after which a request is given up, in ms — null means the default.
        timeoutMs: Number.isInteger(cfg.timeoutMs) ? cfg.timeoutMs : null,
        // How hard the model thinks (Claude). Unset → medium; '' → the model's own default.
        effort: cfg.effort === undefined ? 'medium' : cfg.effort,
        // Which instructions the model gets: auto | full | compact.
        promptProfile: cfg.promptProfile || 'auto',
        // What the settings suggest for this provider (a placeholder, never forced).
        suggested: SUGGESTED[provider] || null,
    };
}

module.exports = {loadAiConfig, saveAiConfig, publicAiConfig};
