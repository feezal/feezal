/* global feezal */
import './feezal-editor-tokens.js';
import {LitElement, html, css} from 'lit';
import {feezalButtons} from './feezal-editor-buttons.js';
import {encodeOptionValue, decodeOptionValue} from '@feezal/feezal-element/feezal-option-value.js';   // B128

import '@shoelace-style/shoelace/dist/components/input/input.js';
import '@shoelace-style/shoelace/dist/components/select/select.js';
import '@shoelace-style/shoelace/dist/components/option/option.js';
import '@shoelace-style/shoelace/dist/components/button/button.js';

/**
 * feezal-sidebar-clients (N24) — live list of connected viewers.
 *
 * Purely an MQTT client of the presence convention: subscribes
 * `<publish>/clients/+/status` (retained status JSON per viewer, cleared on
 * disconnect) and publishes per-client commands to
 * `<subscribe>/clients/<id>/<cmd>` — anything this panel can do, an
 * automation can do too.
 */
class FeezalSidebarClients extends LitElement {
    static properties = {
        _clients: {state: true},   // id → status object
        _showStale: {state: true}, // reveal the inactive ones (B108)
        _now: {state: true},       // ticks the staleness re-render
        _renames: {state: true},   // id → pending rename input value
        _topic:   {state: true},   // subscribed wildcard (for the empty-state hint)
        _cmdBase: {state: true},   // site subscribe topic (command tree; '' = commands unavailable)
    };

    static styles = [feezalButtons, css`
        :host {
            display: block; height: 100%; padding: var(--fz-ed-space-3); font-size: var(--fz-ed-font-sm);
            color: var(--feezal-color, #333); background: var(--feezal-bg, #fff);
            box-sizing: border-box; overflow-y: auto;
        }
        h3 { margin: var(--fz-ed-space-0) 0 var(--fz-ed-space-1); font-size: var(--fz-ed-font-md); }
        .hint { font-size: var(--fz-ed-font-xs); opacity: 0.65; line-height: 1.5; margin-bottom: var(--fz-ed-space-3); }
        .client { border: 1px solid var(--feezal-border, #e0e0e0); border-radius: var(--fz-ed-radius-md); margin-bottom: var(--fz-ed-space-3); }
        .head {
            display: flex; align-items: center; gap: var(--fz-ed-space-2); padding: var(--fz-ed-space-2) var(--fz-ed-space-2); font-weight: 600;
            background: var(--feezal-bg-sub, #f5f5f5); border-radius: var(--fz-ed-radius-md) var(--fz-ed-radius-md) 0 0;
        }
        .dot { width: 8px; height: 8px; border-radius: 50%; background: #2e7d32; flex: 0 0 auto; }
        /* B108 — a viewer whose heartbeat stopped: shown greyed when revealed. */
        .client.stale { opacity: 0.55; }
        .client.stale .dot { background: #9ca3af; }
        .stale-note a { color: var(--sl-color-primary-600, #0284c7); cursor: pointer; }
        .conn { font-weight: 400; font-size: var(--fz-ed-font-xs); opacity: 0.6; text-transform: uppercase; letter-spacing: 0.04em; }
        .body { padding: var(--fz-ed-space-2); display: flex; flex-direction: column; gap: var(--fz-ed-space-2); }
        .meta { font-size: var(--fz-ed-font-xs); opacity: 0.7; line-height: 1.5; word-break: break-all; }
        .row { display: flex; gap: var(--fz-ed-space-2); align-items: end; }
        .row > * { flex: 1; min-width: 0; }
        .row sl-button { flex: 0 0 auto; }
        sl-input::part(base), sl-select::part(combobox) { background: var(--feezal-bg, #fff); border-color: var(--feezal-border, #ccc); color: var(--feezal-color, #333); }
        sl-input::part(input) { background: var(--feezal-bg, #fff); color: var(--feezal-color, #333); }
        .field { display: flex; flex-direction: column; gap: var(--fz-ed-space-0); }
        .field > label { font-size: var(--fz-ed-font-xs); opacity: 0.6; text-transform: uppercase; letter-spacing: 0.04em; }
    `];

    constructor() {
        super();
        this._clients = {};
        this._seenAt = {};         // id → local ms when its status last arrived
        this._showStale = false;
        this._now = Date.now();
        this._renames = {};
        this._topic = '';
        this._cmdBase = '';
        this._sub = null;
        this._appObserver = null;
        this._siteObserver = null;
        this._observedSite = null;
    }

    connectedCallback() {
        super.connectedCallback();
        // The editor restores the persisted sidebar tab on reload, so this
        // panel can attach BEFORE getSite has built the site DOM — activate()
        // then resolves no topic and the panel stayed dead until a tab
        // switch. feezal.site is a live getter over feezal.app's light DOM:
        // watch feezal.app for the site element (re)appearing.
        // B108: staleness is time-based, so it has to be re-evaluated while
        // the panel sits open — nothing else would trigger a re-render once a
        // viewer goes quiet (its silence IS the event).
        this._tick = setInterval(() => { this._now = Date.now(); }, 15_000);
        this._appObserver = new MutationObserver(() => this.activate());
        if (feezal.app) {
            this._appObserver.observe(feezal.app, {childList: true});
        }

        this.activate();
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        clearInterval(this._tick);
        this._tick = null;
        this._appObserver?.disconnect();
        this._appObserver = null;
        this._siteObserver?.disconnect();
        this._siteObserver = null;
        this._observedSite = null;
        if (this._sub) {
            feezal.connection.unsubscribe(this._sub);
            this._sub = null;
        }
    }

    /** (Re)attach the wildcard subscription — called on tab open, when the
     * site appears in feezal.app and when its publish/subscribe topics
     * change. Idempotent for an unchanged topic. */
    activate() {
        const site = feezal.site;
        if (site && this._observedSite !== site) {
            // Rewire live when the site topics change in the settings —
            // re-targeted if the site element itself was replaced.
            this._siteObserver?.disconnect();
            this._siteObserver = new MutationObserver(() => this.activate());
            this._siteObserver.observe(site, {attributes: true, attributeFilter: ['publish', 'subscribe']});
            this._observedSite = site;
        }

        // Status is viewer-PUBLISHED state → lives under the site publish
        // topic; commands go out under the site subscribe topic.
        this._cmdBase = site?.getAttribute?.('subscribe') || '';
        const base = site?.getAttribute?.('publish');
        const topic = base ? `${base}/clients/+/status` : '';
        if (topic === this._topic && this._sub) return;
        console.debug('[feezal-clients] ' + (site
            ? (topic ? 'subscribing ' + topic : 'site has no publish topic — not subscribing')
            : 'site not loaded yet — waiting'));

        if (this._sub) {
            feezal.connection.unsubscribe(this._sub);
            this._sub = null;
        }

        this._clients = {};
        this._topic = topic;
        if (!topic) return;

        this._sub = feezal.connection.sub(topic, msg => {
            const id = String(msg.topic).slice(base.length + '/clients/'.length, -'/status'.length);
            if (!id || id.includes('/')) return;
            const next = {...this._clients};
            let p = msg.payload;
            // The broker relay parses JSON payloads into objects, but other
            // delivery paths (hub cache replay of a viewer's `send`, older
            // servers) can still hand the raw status JSON string through —
            // don't silently drop an online viewer over the payload TYPE.
            if (typeof p === 'string' && p.startsWith('{')) {
                try { p = JSON.parse(p); } catch { /* not a status JSON */ }
            }
            if (p && typeof p === 'object' && p.connectedSince) {
                next[id] = p;
                // B108: LOCAL arrival time, not a timestamp from the payload —
                // the viewer's clock may be minutes or hours off ours, and a
                // skewed clock must not make a live viewer look dead.
                this._seenAt = {...this._seenAt, [id]: Date.now()};
            } else {
                delete next[id];   // cleared retained status → offline
                const seen = {...this._seenAt};
                delete seen[id];
                this._seenAt = seen;
            }

            this._clients = next;
        });
    }

    _pub(id, cmd, payload) {
        if (!this._cmdBase) return;
        feezal.connection.pub(`${this._cmdBase}/clients/${id}/${cmd}`, payload);
    }

    _viewNames() {
        return feezal.views ? [...feezal.views].map(v => v.getAttribute('name')).filter(Boolean) : [];
    }

    _themeNames() {
        return (feezal.themes || []).map(t => t.replace(/^@[^/]+\//, ''));
    }

    _since(iso) {
        if (!iso) return '';
        const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
        if (mins < 1) return 'just now';
        if (mins < 60) return `${mins} min`;
        return `${Math.floor(mins / 60)} h ${mins % 60} min`;
    }

    /**
     * B108 — a viewer counts as inactive when its heartbeat has been missing
     * for a while.
     *
     * The last-will handles the common ungraceful disconnect, but it cannot
     * cover every case: MQTT allows ONE will per connection, so a site with its
     * own configured LWT has none left for presence; a renamed viewer's will
     * still points at its old topic; and changing the site's publish topic
     * strands the old retained status permanently. Those all leave a retained
     * status that looks online forever — which is what a missing heartbeat
     * makes visible.
     *
     * Three missed beats before hiding: one dropped publish (or a viewer
     * briefly offline) must not make it vanish.
     */
    static STALE_AFTER_MS = 3 * 60_000;

    _isStale(id) {
        const seen = this._seenAt[id];
        // Never seen a live update (only the retained replay) — give it the
        // same grace as everyone else, counted from when the panel first saw it.
        return seen !== undefined && this._now - seen > FeezalSidebarClients.STALE_AFTER_MS;
    }

    /** Drop a viewer's retained status from the broker, so it stops coming back. */
    _forget(id) {
        const base = this._topic ? this._topic.slice(0, -'/+/status'.length) : '';
        if (!base) return;
        feezal.connection.pub(`${base}/${id}/status`, '', {retain: true});
    }

    render() {
        const all = Object.keys(this._clients).sort();
        const stale = all.filter(id => this._isStale(id));
        const ids = this._showStale ? all : all.filter(id => !this._isStale(id));
        return html`
            <h3>Clients</h3>
            <div class="hint">
                Connected viewers announcing themselves under
                <code>${this._topic || '— set a site Publish Topic first —'}</code>.
                Actions publish to the client's command subtree
                (<code>${this._cmdBase ? this._cmdBase + '/clients/…' : '— set a site Subscribe Topic to enable them —'}</code>)
                — automations can do the same.
            </div>
            ${ids.length === 0 ? html`<div class="hint">No viewers online.</div>` : ''}
            ${stale.length ? html`
                <div class="hint stale-note">
                    ${stale.length} inactive viewer${stale.length > 1 ? 's' : ''}
                    (no heartbeat for over ${Math.round(FeezalSidebarClients.STALE_AFTER_MS / 60000)} min)
                    ${this._showStale ? '' : 'hidden'}.
                    <a href="#" @click="${e => { e.preventDefault(); this._showStale = !this._showStale; }}"
                        >${this._showStale ? 'Hide' : 'Show'}</a>
                    ·
                    <a href="#" title="Clear their retained status on the broker"
                        @click="${e => { e.preventDefault(); stale.forEach(id => this._forget(id)); }}"
                        >Forget ${stale.length > 1 ? 'them' : 'it'}</a>
                </div>` : ''}
            ${ids.map(id => {
                const c = this._clients[id];
                return html`
                    <div class="client ${this._isStale(id) ? 'stale' : ''}">
                        <div class="head">
                            <span class="dot"></span>
                            <span>${id}</span>
                            <span class="conn">${c.connection || ''}</span>
                        </div>
                        <div class="body">
                            <div class="meta">
                                view: <b>${c.view || '—'}</b> · online ${this._since(c.connectedSince)}
                                ${c.userAgent ? html`<br>${c.userAgent}` : ''}
                            </div>
                            <div class="row">
                                <div class="field">
                                    <label>Switch view</label>
                                    <sl-select size="small" hoist placeholder="view…" .value="${encodeOptionValue(c.view || '')}" ?disabled="${!this._cmdBase}"
                                        @sl-change="${e => { const v = decodeOptionValue(e.target.value); if (v && v !== c.view) this._pub(id, 'view', v); }}">
                                        ${this._viewNames().map(v => html`<sl-option value="${encodeOptionValue(v)}">${v}</sl-option>`)}
                                    </sl-select>
                                </div>
                                <div class="field">
                                    <label>Set theme</label>
                                    <sl-select size="small" hoist placeholder="theme…" value="" ?disabled="${!this._cmdBase}"
                                        @sl-change="${e => { if (e.target.value) { this._pub(id, 'theme', e.target.value); e.target.value = ''; } }}">
                                        ${this._themeNames().map(t => html`<sl-option value="${t}">${t.replace(/^feezal-theme-/, '')}</sl-option>`)}
                                    </sl-select>
                                </div>
                                <sl-button size="small" title="Reload this viewer" ?disabled="${!this._cmdBase}"
                                    @click="${() => this._pub(id, 'reload', '1')}">Reload</sl-button>
                            </div>
                            <div class="row">
                                <sl-input size="small" placeholder="new id (e.g. hallway-panel)" ?disabled="${!this._cmdBase}"
                                    .value="${this._renames[id] || ''}"
                                    @sl-input="${e => { this._renames = {...this._renames, [id]: e.target.value}; }}">
                                </sl-input>
                                <sl-button size="small" ?disabled="${!this._cmdBase || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(this._renames[id] || '')}"
                                    @click="${() => { this._pub(id, 'rename', this._renames[id]); this._renames = {...this._renames, [id]: ''}; }}">
                                    Rename
                                </sl-button>
                            </div>
                        </div>
                    </div>`;
            })}
        `;
    }
}

window.customElements.define('feezal-sidebar-clients', FeezalSidebarClients);
