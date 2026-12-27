import './feezal-editor-tokens.js';
import {LitElement, html, css} from 'lit';
import {feezalButtons} from './feezal-editor-buttons.js';

import '@shoelace-style/shoelace/dist/components/select/select.js';
import '@shoelace-style/shoelace/dist/components/option/option.js';
import '@shoelace-style/shoelace/dist/components/input/input.js';
import '@shoelace-style/shoelace/dist/components/switch/switch.js';
import '@shoelace-style/shoelace/dist/components/color-picker/color-picker.js';

import {normalizeHexa} from './feezal-color-util.js';   // U101
import '@shoelace-style/shoelace/dist/components/tab-group/tab-group.js';
import '@shoelace-style/shoelace/dist/components/tab/tab.js';
import '@shoelace-style/shoelace/dist/components/tab-panel/tab-panel.js';

class FeezalSidebarEditor extends LitElement {
    static properties = {
        themeMode:      {type: String, reflect: true},
        selectionColor: {type: String, reflect: true},
        gridColor:      {type: String, reflect: true},
        snapColor:      {type: String, reflect: true},   // U101
        gridSize:       {type: Number, reflect: true},
        gridVisible:    {type: Boolean, reflect: true},
        snapping:       {type: String, reflect: true},
        preventEditorMqtt: {type: Boolean, reflect: true},
        _clippy: {state: true},   // U46: opt-in help-popup easter egg (localStorage)
        _toasts: {state: true},   // U85 notifications on/off (server pref)
        // Autodiscovery grace period (server pref in editor.json).
        _discoveryGrace:     {state: true},
        _discoveryGraceDays: {state: true},
        // AI assistant (U9) — server-side config, fetched/saved by this panel.
        _aiProvider: {state: true},
        _aiEndpoint: {state: true},
        _aiApiKey:   {state: true},
        _aiModel:    {state: true},
        _aiMaxRounds:{state: true},
        _aiNumCtx:   {state: true},
        _aiEffort:   {state: true},
        _aiProfile:  {state: true},
        _aiHasKey:   {state: true},
        _aiStatus:   {state: true},
        // A13 — server restart/update (docker-backed, capability-gated)
        _caps:         {state: true},
        _serverBusy:   {state: true},
        _serverStatus: {state: true},
        _aiBusy:     {state: true}
    };

    static styles = [feezalButtons, css`
        :host { display: flex; flex-direction: column; height: 100%; background-color: var(--feezal-bg, white); box-sizing: border-box; overflow: hidden; }
        sl-tab-group { flex: 1; min-height: 0; display: flex; flex-direction: column; }
        sl-tab-group::part(base) { flex: 1; min-height: 0; display: flex; flex-direction: column; }
        sl-tab-group::part(body) { flex: 1; min-height: 0; overflow: hidden; }
        sl-tab-group::part(nav) { background: var(--feezal-bg-sub, #f5f5f5); }
        /* 39px tab + 2px nav track = 41px — matches the .ftab view tab bar
           left of the sidebar (same rule in the other sidebar panels). */
        sl-tab::part(base) { font-size: var(--fz-ed-font-lg); padding: 0 var(--fz-ed-space-3); height: 39px; }
        sl-tab-panel { height: 100%; }
        sl-tab-panel::part(base) { height: 100%; overflow-y: auto; padding: 0; box-sizing: border-box; }
        .form { margin: var(--fz-ed-space-3); display: flex; flex-direction: column; gap: var(--fz-ed-space-3); }
        .row { display: flex; gap: var(--fz-ed-space-3); align-items: flex-end; }
        .row > * { flex: 1; }
        sl-select, sl-input { width: 100%; }
        sl-input::part(form-control-label), sl-select::part(form-control-label) { color: var(--sl-input-label-color, inherit); }
        sl-input::part(base), sl-select::part(combobox) { background: var(--feezal-bg, #fff); border-color: var(--feezal-border, #ccc); color: var(--feezal-color, #333); }
        sl-input::part(input) { background: var(--feezal-bg, #fff); color: var(--sl-input-color, #333); }
        .color-label {
            display: flex; flex-direction: column; gap: var(--fz-ed-space-1); flex: 1;
            font-size: var(--fz-ed-font-sm);
            color: var(--sl-input-label-color, inherit);
        }
        /* U101 — sl-color-picker in place of input[type=color], for the same
           reason U66 swapped it in the styles inspector: the native control has
           no alpha channel, and a semi-transparent guide over a busy dashboard
           is exactly what these three settings are for. The trigger is stretched
           to the old swatch's footprint so the row still reads as two (now
           three) equal colour fields. */
        sl-color-picker::part(trigger) {
            width: 100%; height: 28px; border-radius: var(--fz-ed-radius-sm);
            border: 1px solid var(--feezal-border, #ccc);
            box-sizing: border-box;
        }
        .material-icons {
            font-family: 'Material Icons';
            font-weight: normal; font-style: normal;
            font-size: inherit; line-height: 1; letter-spacing: normal; text-transform: none;
            display: inline-block; white-space: nowrap; word-wrap: normal; direction: ltr;
            -webkit-font-feature-settings: 'liga'; font-feature-settings: 'liga';
            -webkit-font-smoothing: antialiased;
        }
        .section-sep { border: none; border-top: 1px solid var(--feezal-border, #e4e4e7); margin: var(--fz-ed-space-1) 0; }
        .section-title {
            display: flex; align-items: center; gap: var(--fz-ed-space-2);
            font-weight: 600; font-size: var(--fz-ed-font-sm); color: var(--feezal-color, #333);
        }
        .section-title .material-icons { font-size: var(--fz-ed-icon-sm); color: var(--sl-color-primary-600, #0284c7); }
        .ai-actions { display: flex; gap: var(--fz-ed-space-2); }
        .ai-status { font-size: var(--fz-ed-font-xs); min-height: 14px; }
        .ai-status.ok  { color: var(--sl-color-success-600, #2e7d32); }
        .ai-status.err { color: var(--sl-color-danger-600, #d32f2f); }
    `];

    constructor() {
        super();
        this.themeMode = 'os';
        this.selectionColor = '#0284c7';
        this.gridColor = '#cccccc';
        this.snapColor = '#cccccc';   // U101: the grey the guides shipped with
        this.gridSize = 24;
        this.gridVisible = false;
        this.snapping = 'elements';
        this.preventEditorMqtt = true;
        this._clippy = localStorage.getItem('feezal-clippy') === 'true';   // U46
        this._toasts = true;               // U85 toasts default ON
        this._discoveryGrace = true;       // default ON (matches server)
        this._discoveryGraceDays = 30;     // default 30-day grace
        this._aiProvider = 'openai-compatible';
        this._aiEndpoint = '';
        this._aiApiKey   = '';
        this._aiModel    = '';
        this._aiMaxRounds = '';
        this._aiNumCtx   = '';
        this._aiEffort   = 'medium';
        this._aiProfile  = 'auto';
        this._aiHasKey   = false;
        this._aiStatus   = '';
        this._aiBusy     = false;
        this._caps       = null;
        this._serverBusy = false;
        this._serverStatus = '';
    }

    connectedCallback() {
        super.connectedCallback();
        this._loadAiConfig();
        this._loadCapabilities();
        this._loadDiscoveryPrefs();
    }

    updated(changed) {
        super.updated?.(changed);
        // U101: cheap after the first pass — each picker is patched once and
        // then skipped, but the pickers only exist once the panel has rendered.
        this._stretchColorPickers();
    }

    async _loadDiscoveryPrefs() {
        try {
            const r = await fetch('/api/editor/prefs');
            if (!r.ok) return;
            const p = await r.json();
            if (typeof p.discoveryGraceEnabled === 'boolean') this._discoveryGrace = p.discoveryGraceEnabled;
            if (Number.isFinite(p.discoveryGraceDays)) this._discoveryGraceDays = p.discoveryGraceDays;
            if (typeof p.toastsEnabled === 'boolean') this._toasts = p.toastsEnabled;
        } catch { /* serverless — keep defaults */ }
    }

    _saveDiscoveryPrefs() {
        fetch('/api/editor/prefs', {
            method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                discoveryGraceEnabled: this._discoveryGrace,
                discoveryGraceDays: this._discoveryGraceDays,
            }),
        }).catch(() => { /* serverless — nothing to persist against */ });
    }

    /**
     * U85 — toasts on/off. Applied to the running editor immediately (not only
     * on the next load) and persisted alongside the other editor prefs.
     */
    _setToasts(enabled) {
        this._toasts = enabled;
        if (feezal.app) feezal.app.toastsEnabled = enabled;
        fetch('/api/editor/prefs', {
            method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({toastsEnabled: enabled}),
        }).catch(() => { /* serverless — nothing to persist against */ });
    }

    async _loadAiConfig() {
        try {
            const cfg = await (await fetch('/api/ai/config')).json();
            this._aiProvider = cfg.provider || 'openai-compatible';
            this._aiEndpoint = cfg.endpoint || '';
            this._aiModel    = cfg.model || '';
            this._aiMaxRounds = cfg.maxToolRounds != null ? String(cfg.maxToolRounds) : '';
            this._aiNumCtx   = cfg.numCtx != null ? String(cfg.numCtx) : '';
            this._aiEffort   = cfg.effort === undefined ? 'medium' : (cfg.effort || 'default');
            this._aiProfile  = cfg.promptProfile || 'auto';
            this._aiHasKey   = Boolean(cfg.hasKey);
        } catch { /* leave defaults */ }
    }

    async _saveAi(extra) {
        this._aiBusy = true;
        this._aiStatus = '';
        try {
            const body = {
                provider: this._aiProvider,
                endpoint: this._aiEndpoint.trim(),
                model:    this._aiModel.trim(),
                maxToolRounds: this._aiMaxRounds === '' ? '' : this._aiMaxRounds,
                numCtx:   this._aiNumCtx === '' ? '' : this._aiNumCtx,
                effort:   this._aiEffort === 'default' ? '' : this._aiEffort,
                promptProfile: this._aiProfile,
            };
            // Only send apiKey when the user typed one; empty keeps the stored key.
            if (this._aiApiKey) body.apiKey = this._aiApiKey;
            if (typeof extra?.apiKey === 'string') body.apiKey = extra.apiKey;      // not the click event
            const res = await fetch('/api/ai/config', {
                method: 'PUT',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(body),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'save failed');
            this._aiHasKey = data.hasKey;
            this._aiApiKey = '';
            // The key belongs to the provider and host it was entered for.
            this._aiStatus = data.keyDropped
                ? 'err:Saved. The stored API key was for another provider or endpoint and was removed. Enter the key for this one.'
                : 'ok:Saved';
            window.dispatchEvent(new CustomEvent('feezal:ai-config-changed', {detail: data}));
            return !data.keyDropped;
        } catch (err) {
            this._aiStatus = 'err:' + err.message;
            return false;
        } finally {
            this._aiBusy = false;
        }
    }

    /** Delete the stored key (an empty field on Save keeps it). */
    async _removeAiKey() {
        this._aiApiKey = '';
        if (await this._saveAi({apiKey: ''})) this._aiStatus = 'ok:The API key was removed';
    }

    async _testAi() {
        this._aiBusy = true;
        this._aiStatus = '';
        try {
            // Save first so the test uses the latest fields.
            if (!await this._saveAi()) return;       // its message says why
            this._aiBusy = true;
            const res = await fetch('/api/ai/models');
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'connection failed');
            this._aiStatus = `ok:Connected — ${(data.models || []).length} models`;
        } catch (err) {
            this._aiStatus = 'err:' + err.message;
        } finally {
            this._aiBusy = false;
        }
    }

    render() {
        return html`
            <sl-tab-group>
                <sl-tab slot="nav" panel="editor">Editor Settings</sl-tab>
                <sl-tab slot="nav" panel="ai">AI Assistant</sl-tab>
                <sl-tab-panel name="editor">${this._editorPanel()}</sl-tab-panel>
                <sl-tab-panel name="ai">${this._aiPanel()}</sl-tab-panel>
            </sl-tab-group>
        `;
    }

    /** Editor-level settings (theme, colors, grid/snapping, MQTT guard) plus
     * the capability-gated A13 server section. */
    _editorPanel() {
        return html`
            <div class="form">
                <sl-select label="Color theme" size="small"
                    .value="${this.themeMode}"
                    @sl-change="${e => { this.themeMode = e.target.value; this._notify('theme-mode'); }}">
                    <sl-option value="os">OS preference</sl-option>
                    <sl-option value="light">Light</sl-option>
                    <sl-option value="dark">Dark</sl-option>
                </sl-select>
                <div class="row">
                    ${this._colorSetting('Selection color', 'selectionColor', 'selection-color')}
                    ${this._colorSetting('Grid color', 'gridColor', 'grid-color')}
                    ${this._colorSetting('Snap guide color', 'snapColor', 'snap-color')}
                </div>
                <sl-select label="Snapping" size="small"
                    .value="${this.snapping}"
                    @sl-change="${e => { this.snapping = e.target.value; this._notify('snapping'); }}">
                    <sl-option value="off">off</sl-option>
                    <sl-option value="elements">elements</sl-option>
                    <sl-option value="grid">grid</sl-option>
                </sl-select>
                <div class="row">
                    <sl-input label="Grid size" size="small" type="number"
                        .value="${String(this.gridSize)}"
                        @sl-change="${e => { this.gridSize = Number(e.target.value); this._notify('grid-size'); }}">
                    </sl-input>
                    <sl-switch size="small"
                        .checked="${this.gridVisible}"
                        @sl-change="${e => { this.gridVisible = e.target.checked; this._notify('grid-visible'); }}">
                        Show Grid
                    </sl-switch>
                </div>
                <sl-switch size="small"
                    .checked="${this.preventEditorMqtt}"
                    @sl-change="${e => { this.preventEditorMqtt = e.target.checked; this._notify('prevent-editor-mqtt'); }}">
                    Prevent MQTT element manipulation in editor
                </sl-switch>

                <hr class="section-sep">
                <div class="section-title"><span class="material-icons">tour</span> Help</div>
                <div class="ai-actions">
                    <button class="fz-btn small btn"
                        @click="${() => this.dispatchEvent(new CustomEvent('feezal-start-tour', {bubbles: true, composed: true}))}">
                        Show welcome tour
                    </button>
                </div>
                <sl-switch size="small" style="margin-top:8px;"
                    .checked="${this._toasts}"
                    @sl-change="${e => this._setToasts(e.target.checked)}">
                    Show notifications
                </sl-switch>
                <div style="font-size:12px;opacity:0.7;line-height:1.4;margin:2px 0 0;">
                    Brief confirmations at the bottom of the screen (“Deployed”, “Copied to view”…). Errors are always shown, so turning this off cannot hide a failed deploy.
                </div>
                <sl-switch size="small" style="margin-top:8px;"
                    .checked="${this._clippy}"
                    @sl-change="${e => { this._clippy = e.target.checked; localStorage.setItem('feezal-clippy', String(e.target.checked)); }}">
                    Assistant in the keyboard-shortcuts popup
                </sl-switch>

                <hr class="section-sep">
                <div class="section-title"><span class="material-icons">sensors</span> Autodiscovery</div>
                <sl-switch size="small"
                    .checked="${this._discoveryGrace}"
                    @sl-change="${e => { this._discoveryGrace = e.target.checked; this._saveDiscoveryPrefs(); }}">
                    Hide stale devices
                </sl-switch>
                <div style="font-size:12px;opacity:0.7;line-height:1.4;margin:2px 0 0;">
                    Hides likely "ghost" heating devices whose last update is older than the grace period (old retained topics from replaced devices). Event-driven devices (contacts, lights, covers) are never hidden.
                </div>
                ${this._discoveryGrace ? html`
                    <sl-input label="Grace period (days)" size="small" type="number" min="1" style="margin-top:8px;"
                        .value="${String(this._discoveryGraceDays)}"
                        @sl-change="${e => { this._discoveryGraceDays = Math.max(1, Number(e.target.value) || 30); this._saveDiscoveryPrefs(); }}">
                    </sl-input>` : ''}

                ${this._caps && (this._caps.restart || this._caps.selfUpdate) ? html`
                    <hr class="section-sep">
                    <div class="section-title"><span class="material-icons">dns</span> Server</div>
                    <div class="ai-actions">
                        ${this._caps.restart ? html`
                            <button class="fz-btn small btn" ?disabled="${this._serverBusy}"
                                @click="${this._restartServer}">Restart</button>` : ''}
                        ${this._caps.selfUpdate ? html`
                            <button class="fz-btn small btn" ?disabled="${this._serverBusy}"
                                @click="${this._updateServer}">Update…</button>` : ''}
                    </div>
                    <div class="ai-status ${this._serverStatus.startsWith('err') ? 'err' : 'ok'}">${this._serverStatus.replace(/^(ok|err):/, '')}</div>
                ` : ''}
            </div>
        `;
    }

    /** AI assistant configuration (U9) — its own tab. */
    _aiPanel() {
        return html`
            <div class="form">
                <sl-select label="Provider" size="small"
                    .value="${this._aiProvider}"
                    @sl-change="${e => { this._aiProvider = e.target.value; }}">
                    <sl-option value="openai-compatible">OpenAI-compatible</sl-option>
                    <sl-option value="anthropic">Anthropic</sl-option>
                    <sl-option value="ollama">Ollama (local)</sl-option>
                </sl-select>
                <sl-input label="Endpoint" size="small"
                    placeholder="${this._aiProvider === 'ollama' ? 'http://localhost:11434' : (this._aiProvider === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1')}"
                    .value="${this._aiEndpoint}"
                    @sl-input="${e => { this._aiEndpoint = e.target.value; }}">
                </sl-input>
                ${this._aiProvider === 'ollama' ? '' : html`
                    <sl-input label="API key" size="small" type="password" password-toggle
                        placeholder="${this._aiHasKey ? '•••••••• (saved)' : 'sk-…'}"
                        .value="${this._aiApiKey}"
                        @sl-input="${e => { this._aiApiKey = e.target.value; }}">
                    </sl-input>`}
                <sl-input label="Default model" size="small"
                    placeholder="${this._aiProvider === 'ollama' ? 'llama3.1' : (this._aiProvider === 'anthropic' ? 'claude-opus-5-6' : 'gpt-4o')}"
                    help-text="${this._aiProvider === 'anthropic' ? 'Suggested: claude-opus-5-6. claude-sonnet-5-6 and claude-haiku-5-5 cost less; the chat panel can switch per conversation.' : ''}"
                    .value="${this._aiModel}"
                    @sl-input="${e => { this._aiModel = e.target.value; }}">
                </sl-input>
                ${this._aiProvider === 'anthropic' ? html`
                    <sl-select label="Effort" size="small" hoist
                        help-text="How thoroughly the model thinks before it answers. Medium suits building views; higher is slower and costs more."
                        .value="${this._aiEffort}"
                        @sl-change="${e => { this._aiEffort = e.target.value; }}">
                        <sl-option value="low">Low</sl-option>
                        <sl-option value="medium">Medium (suggested)</sl-option>
                        <sl-option value="high">High</sl-option>
                        <sl-option value="xhigh">Extra high</sl-option>
                        <sl-option value="max">Maximum</sl-option>
                        <sl-option value="default">The model's own default</sl-option>
                    </sl-select>` : ''}
                <sl-select label="Instructions" size="small" hoist
                    help-text="Full: all rules, design guidance and the element index with descriptions. Compact: the essentials, for small local models with a short context. Automatic: compact for Ollama, full otherwise."
                    .value="${this._aiProfile}"
                    @sl-change="${e => { this._aiProfile = e.target.value; }}">
                    <sl-option value="auto">Automatic</sl-option>
                    <sl-option value="full">Full</sl-option>
                    <sl-option value="compact">Compact</sl-option>
                </sl-select>
                <sl-input label="Agent tool-call limit" size="small" type="number" min="1" max="100"
                    placeholder="20 (default)"
                    help-text="How many rounds of lookups the assistant may make per message. When it is used up the assistant is told to answer with what it has. Blank uses the default."
                    .value="${this._aiMaxRounds}"
                    @sl-input="${e => { this._aiMaxRounds = e.target.value; }}">
                </sl-input>
                ${this._aiProvider === 'ollama' ? html`
                    <sl-input label="Context window (num_ctx)" size="small" type="number" min="512" step="512"
                        placeholder="model default"
                        help-text="Ollama context size. Agent mode accumulates tool results — a small window (Ollama often defaults to ~4k) silently truncates and the model returns empty. Try 8192–16384. Blank uses the model default."
                        .value="${this._aiNumCtx}"
                        @sl-input="${e => { this._aiNumCtx = e.target.value; }}">
                    </sl-input>` : ''}
                <div class="ai-actions">
                    <button class="fz-btn small primary btn" ?disabled="${this._aiBusy}" @click="${this._saveAi}">Save</button>
                    <button class="fz-btn small btn" ?disabled="${this._aiBusy}" @click="${this._testAi}">Test connection</button>
                    ${this._aiHasKey ? html`
                        <button class="fz-btn small btn" ?disabled="${this._aiBusy}" @click="${this._removeAiKey}">Remove key</button>` : ''}
                </div>
                ${this._aiStatus ? html`<div class="ai-status ${this._aiStatus.startsWith('ok:') ? 'ok' : 'err'}">${this._aiStatus.slice(this._aiStatus.indexOf(':') + 1)}</div>` : ''}
            </div>
        `;
    }

    // ── A13: restart / update the feezal server ─────────────────────────────

    async _loadCapabilities() {
        try {
            this._caps = await (await fetch('/api/server/capabilities')).json();
        } catch { this._caps = null; }
        this.requestUpdate();
    }

    /** Poll until the server responds again, then reload the editor. */
    async _waitForServer(graceMs) {
        await new Promise(r => setTimeout(r, graceMs));
        for (let i = 0; i < 120; i++) {
            try {
                const r = await fetch('/api/server/capabilities', {cache: 'no-store'});
                if (r.ok) { location.reload(); return; }
            } catch { /* still down */ }
            await new Promise(r => setTimeout(r, 2000));
            this._serverStatus = 'ok:waiting for the server to come back…';
            this.requestUpdate();
        }
        this._serverStatus = 'err:server did not come back — check the host';
        this._serverBusy = false;
    }

    async _restartServer() {
        if (!confirm('Restart the feezal server? The editor reloads when it is back.')) return;
        this._serverBusy = true;
        this._serverStatus = 'ok:restarting…';
        try {
            const r = await fetch('/api/server/restart', {method: 'POST'});
            if (!r.ok) throw new Error((await r.json()).error || 'restart failed');
            this._waitForServer(2000);
        } catch (err) {
            this._serverStatus = 'err:' + err.message;
            this._serverBusy = false;
        }
    }

    async _updateServer() {
        if (!confirm('Update feezal to the latest image and restart? ' +
            'A one-shot watchtower container pulls the new image and recreates the server. ' +
            'The editor reloads when it is back.')) return;
        this._serverBusy = true;
        this._serverStatus = 'ok:starting update…';
        try {
            const r = await fetch('/api/server/update', {method: 'POST'});
            if (!r.ok) throw new Error((await r.json()).error || 'update failed');
            this._serverStatus = 'ok:updating — the server will restart…';
            this._waitForServer(8000);
        } catch (err) {
            this._serverStatus = 'err:' + err.message;
            this._serverBusy = false;
        }
    }

    /**
     * U101 — one of the three editor colour settings.
     *
     * All three are the same control with a different target, so they are one
     * template: a third copy of the picker markup is exactly how the two
     * existing ones would have drifted apart.
     *
     * `sl-change` rather than `sl-input`: the picker fires continuously while
     * the user drags the alpha slider, and every one of those writes to
     * localStorage and restyles the canvas.
     */
    /**
     * U101 — stretch the colour pickers to the width of their settings field.
     *
     * `::part(trigger) { width: 100% }` is not enough on its own: sl-color-picker
     * renders its trigger inside an `<sl-dropdown class="color-dropdown">` in its
     * OWN shadow root, that host is `display: inline-block`, and no part is
     * exposed for it. So the trigger's 100% resolves against a box that
     * shrink-wraps the trigger — circular, and the swatch stays at its natural
     * size while the label above it spans the field.
     *
     * A sheet adopted by the picker's shadow root is the only way in. Done once
     * per picker (the flag), after its own first update, since the shadow root
     * does not exist before that.
     */
    async _stretchColorPickers() {
        for (const picker of this.shadowRoot.querySelectorAll('sl-color-picker')) {
            await picker.updateComplete;
            const root = picker.shadowRoot;
            if (!root || root.__feezalStretched) continue;
            const rule = '.color-dropdown { width: 100%; }';
            try {
                const sheet = new CSSStyleSheet();
                sheet.replaceSync(rule);
                root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
            } catch {
                // Engine without constructable stylesheets: a style node in the
                // same root behaves identically.
                const style = document.createElement('style');
                style.textContent = rule;
                root.append(style);
            }
            root.__feezalStretched = true;
        }
    }

    _colorSetting(label, prop, event) {
        return html`
            <label class="color-label">
                ${label}
                <sl-color-picker size="small" hoist opacity no-format-toggle format="hex"
                    .value="${this[prop]}"
                    @sl-change="${e => { this[prop] = normalizeHexa(e.target.value); this._notify(event); }}">
                </sl-color-picker>
            </label>`;
    }

    _notify(attr) {
        this.dispatchEvent(new CustomEvent(attr + '-changed', {bubbles: true, composed: true, detail: {value: this[attr.replace(/-([a-z])/g, (_, c) => c.toUpperCase())]}}));
    }
}

window.customElements.define('feezal-sidebar-editor', FeezalSidebarEditor);

