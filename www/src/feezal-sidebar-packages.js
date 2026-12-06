/* global feezal */
import './feezal-editor-tokens.js';
import {LitElement, html, css} from 'lit';
import {feezalButtons} from './feezal-editor-buttons.js';
import {feezalEmptyState, emptyState} from './feezal-editor-empty.js';   // U121

import '@shoelace-style/shoelace/dist/components/tab-group/tab-group.js';
import '@shoelace-style/shoelace/dist/components/tab/tab.js';
import '@shoelace-style/shoelace/dist/components/tab-panel/tab-panel.js';

/**
 * feezal-sidebar-packages (N4) — Package Manager sidebar tab.
 *
 * Search the npm registry for feezal add-on packages (elements / themes /
 * element sets), install / update / remove them. Installs are one blocking
 * server step (npm + bundle); the server emits `elementsChanged` and the
 * panel offers a reload to pick up the new package. N29: installing a
 * feezal-elements-* set expands it into its member elements server-side;
 * installed members are grouped (indented) under their set row, and removing
 * the set removes its members. A Phase B multi-element family (one package,
 * one bundle, many tags — type 'elements') is a single row under the Sets
 * filter with no member rows.
 */
const TYPES = [
    {key: 'all',     label: 'All'},
    {key: 'element', label: 'Elements'},
    {key: 'theme',   label: 'Themes'},
    {key: 'icons',   label: 'Icons'},
    {key: 'bundle',  label: 'Sets'},
];

// N29: 'bundle' (Phase A aggregator) and 'elements' (Phase B multi-element
// family) are the wire names; both show as "set" to users.
const isSetType = t => t === 'bundle' || t === 'elements';
const typeLabel = t => (isSetType(t) ? 'set' : t);

class FeezalSidebarPackages extends LitElement {
    static properties = {
        _filter:    {state: true},
        _query:     {state: true},
        _results:   {state: true},
        _installed: {state: true},
        _busy:      {state: true},   // package name currently working, 'search', or ''
        _output:    {state: true},
        _error:     {state: true},
        _dirty:     {state: true},   // something changed → offer reload
    };

    static styles = [feezalButtons, feezalEmptyState, css`
        :host { display: flex; flex-direction: column; height: 100%; overflow: hidden; font-size: var(--fz-ed-font-sm);
            background: var(--feezal-bg, #fff); color: var(--feezal-color, #333); box-sizing: border-box; }
        sl-tab-group { flex: 1; min-height: 0; display: flex; flex-direction: column; }
        sl-tab-group::part(base) { flex: 1; min-height: 0; display: flex; flex-direction: column; }
        sl-tab-group::part(body) { flex: 1; min-height: 0; overflow: hidden; }
        sl-tab-group::part(nav) { background: var(--feezal-bg-sub, #f5f5f5); }
        /* 39px tab + 2px nav track = 41px — matches the .ftab view tab bar
           left of the sidebar (same rule in the other sidebar panels). */
        sl-tab::part(base) { font-size: var(--fz-ed-font-lg); padding: 0 var(--fz-ed-space-3); height: 39px; }
        /* height:100% on the panel itself is required — without it the slotted
           sl-tab-panel sizes to its content and part(base) can never scroll. */
        sl-tab-panel { height: 100%; }
        sl-tab-panel::part(base) { height: 100%; overflow-y: auto; padding: var(--fz-ed-space-2); box-sizing: border-box; }
        /* Same look as the Assets manager search row (magnifier + input). */
        .material-icons {
            font-family: 'Material Icons';
            font-weight: normal; font-style: normal;
            font-size: inherit; line-height: 1; letter-spacing: normal; text-transform: none;
            display: inline-block; white-space: nowrap; word-wrap: normal; direction: ltr;
            -webkit-font-feature-settings: 'liga'; font-feature-settings: 'liga';
        }
        .searchbar { display: flex; align-items: center; gap: var(--fz-ed-space-2); margin-bottom: var(--fz-ed-space-2); }
        .searchbar .material-icons { font-size: var(--fz-ed-icon-sm); color: #aaa; flex-shrink: 0; }
        .searchbar input { flex: 1; min-width: 0; padding: var(--fz-ed-space-2) var(--fz-ed-space-2); font: inherit; font-size: var(--fz-ed-font-sm); box-sizing: border-box;
            background: var(--feezal-bg-sub, #f5f5f5); color: var(--feezal-color, #333);
            border: 1px solid var(--feezal-border, #d0d0d0); border-radius: var(--fz-ed-radius-sm); outline: none; }
        .searchbar input:focus { border-color: var(--sl-color-primary-600, #0284c7); }
        h4 { margin: var(--fz-ed-space-3) 0 var(--fz-ed-space-2); font-size: var(--fz-ed-font-xs); text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.6; }
        .row { display: flex; align-items: center; gap: var(--fz-ed-space-2); padding: var(--fz-ed-space-2); border: 1px solid var(--feezal-border, #e0e0e0); border-radius: var(--fz-ed-radius-md); margin-bottom: var(--fz-ed-space-1); }
        .row.member { margin-left: var(--fz-ed-space-4); }
        .row .meta { flex: 1; min-width: 0; }
        .row .name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .row .name a { color: inherit; text-decoration: none; }
        .row .sub { font-size: var(--fz-ed-font-xs); opacity: 0.6; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .chip { flex: 0 0 auto; font-size: var(--fz-ed-font-xs); padding: 1px var(--fz-ed-space-1); border-radius: var(--fz-ed-radius-lg); background: rgba(2,132,199,0.16); color: var(--sl-color-primary-700, #0369a1); }
        .badge { flex: 0 0 auto; font-size: var(--fz-ed-font-xs); color: var(--sl-color-warning-700, #b45309); }
        .hint { opacity: 0.6; font-size: var(--fz-ed-font-xs); padding: var(--fz-ed-space-1) var(--fz-ed-space-0); line-height: 1.4; }
        .error { color: var(--sl-color-danger-600, #d32f2f); font-size: var(--fz-ed-font-xs); margin: var(--fz-ed-space-2) 0; }
        .reload { display: flex; align-items: center; gap: var(--fz-ed-space-2); background: rgba(2,132,199,0.12); border: 1px solid rgba(2,132,199,0.4);
            border-radius: var(--fz-ed-radius-md); padding: var(--fz-ed-space-2) var(--fz-ed-space-2); margin: var(--fz-ed-space-2) 0; font-size: var(--fz-ed-font-xs); }
        .reload .spacer { flex: 1; }
        pre.out { background: rgba(127,127,127,0.10); border: 1px solid var(--feezal-border, rgba(127,127,127,0.28)); border-radius: var(--fz-ed-radius-md);
            padding: var(--fz-ed-space-2) var(--fz-ed-space-2); margin: var(--fz-ed-space-2) 0 0; font-size: var(--fz-ed-font-xs); max-height: 160px; overflow: auto; white-space: pre-wrap; }
        .spin { display: inline-block; width: 12px; height: 12px; border: 2px solid currentColor; border-right-color: transparent;
            border-radius: 50%; animation: feezal-spin 0.7s linear infinite; }
        @keyframes feezal-spin { to { transform: rotate(360deg); } }
    `];

    constructor() {
        super();
        this._filter = 'all';
        this._query = '';
        this._results = [];
        this._installed = [];
        this._busy = '';
        this._output = '';
        this._error = '';
        this._dirty = false;
    }

    connectedCallback() {
        super.connectedCallback();
        this._loadInstalled();
    }

    async _loadInstalled(checkUpdates = false) {
        // A25: the npm latest-version lookup is opt-in — the routine list
        // never leaves the server; "Check for updates" passes the flag.
        try {
            const res = await fetch('/api/elements' + (checkUpdates ? '?checkUpdates=1' : ''));
            const data = await res.json();
            this._installed = data.packages || [];
        } catch { /* leave as-is */ }
    }

    async _search() {
        const text = this._query.trim();
        this._error = '';
        this._busy = 'search';
        try {
            const type = this._filter === 'all' ? '' : `&type=${this._filter}`;
            const res = await fetch(`/api/elements/search?text=${encodeURIComponent(text)}${type}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'search failed');
            this._results = data.results || [];
        } catch (err) {
            this._error = err.message;
            this._results = [];
        } finally {
            this._busy = '';
        }
    }

    async _act(url, body, name) {
        this._error = '';
        this._output = '';
        this._busy = name;
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(body),
            });
            const data = await res.json().catch(() => ({}));
            this._output = [data.stdout, data.stderr].filter(Boolean).join('\n').trim();
            if (!res.ok || data.ok === false) throw new Error(data.error || 'operation failed');
            this._dirty = true;
            await this._loadInstalled();
        } catch (err) {
            this._error = err.message;
        } finally {
            this._busy = '';
        }
    }

    _install(pkg)  { return this._act('/api/elements', {package: pkg.name, version: pkg.version}, pkg.name); }
    // Pass the registry-reported latest explicitly — a versionless "install
    // latest" can reinstall the old version from npm's stale packument cache.
    _update(pkg)   { return this._act('/api/elements/update', {package: pkg.name, version: pkg.latest}, pkg.name); }
    _remove(pkg)   { return this._act('/api/elements/remove', {package: pkg.name}, pkg.name); }

    _isInstalled(name) { return this._installed.some(p => p.name === name); }

    /**
     * Installed rows for the active filter. In the All and Sets views, set
     * members are grouped (indented) under their set instead of listed
     * top-level; type filters stay flat so e.g. Elements shows every element.
     * A member whose set is no longer installed is shown top-level.
     */
    _installedView() {
        const all = this._installed;
        if (this._filter !== 'all' && this._filter !== 'bundle') {
            return all.filter(p => p.type === this._filter).map(p => ({p, member: false}));
        }
        const bundles = new Set(all.filter(p => p.type === 'bundle').map(p => p.name));
        const top = all.filter(p => !(p.set && bundles.has(p.set)));
        const rows = [];
        for (const p of (this._filter === 'bundle' ? top.filter(t => isSetType(t.type)) : top)) {
            rows.push({p, member: false});
            if (p.type === 'bundle') {
                all.filter(m => m.set === p.name).forEach(m => rows.push({p: m, member: true}));
            }
        }
        return rows;
    }

    render() {
        return html`
            <sl-tab-group @sl-tab-show="${e => { this._filter = e.detail.name; this._results = []; }}">
                ${TYPES.map(t => html`<sl-tab slot="nav" panel="${t.key}">${t.label}</sl-tab>`)}
                ${TYPES.map(t => html`<sl-tab-panel name="${t.key}">
                    ${this._filter === t.key ? this._body() : ''}
                </sl-tab-panel>`)}
            </sl-tab-group>
        `;
    }

    /** Shared panel body — the same search + list UI for every type filter. */
    _body() {
        const installed = this._installedView();
        const results = this._results.filter(r => !this._isInstalled(r.name));
        return html`
            <div class="searchbar">
                <span class="material-icons">search</span>
                <input placeholder="Search npm for feezal packages…" .value="${this._query}"
                    @input="${e => { this._query = e.target.value; }}"
                    @keydown="${e => { if (e.key === 'Enter') this._search(); }}">
                <button class="fz-btn small btn" ?disabled="${this._busy === 'search'}" @click="${this._search}">
                    ${this._busy === 'search' ? html`<span class="spin"></span>` : 'Search'}
                </button>
            </div>

            ${this._error ? html`<div class="error">${this._error}</div>` : ''}

            ${this._dirty ? html`
                <div class="reload">
                    <span>Reload to load the changed packages.</span>
                    <span class="spacer"></span>
                    <button class="fz-btn small primary btn" @click="${() => location.reload()}">Reload</button>
                </div>` : ''}

            ${results.length ? html`
                <h4>Search results</h4>
                ${results.map(r => this._resultRow(r))}` : ''}

            <h4 style="display:flex;align-items:center;gap:8px">
                Installed${this._filter !== 'all' ? ` · ${typeLabel(this._filter)}s` : ''}
                <span style="flex:1"></span>
                ${installed.length ? html`
                    <sl-button size="small" title="Query registry.npmjs.org for newer versions of the installed packages (A25: only on request — nothing is contacted automatically)"
                        @click="${() => this._loadInstalled(true)}">Check for updates</sl-button>` : ''}
            </h4>
            ${installed.length
                ? installed.map(({p, member}) => this._installedRow(p, member))
                : emptyState({cls: 'empty', icon: 'widgets',
                    title: html`No packages installed${this._filter !== 'all' ? ` of this type` : ''} yet.`,
                    text: 'Element families, themes and icon sets come as npm packages — search above to add one. The built-in ones are always there.'})}

            ${this._output ? html`<pre class="out">${this._output}</pre>` : ''}
        `;
    }

    _resultRow(r) {
        const busy = this._busy === r.name;
        return html`
            <div class="row">
                <div class="meta">
                    <div class="name">${r.name}</div>
                    <div class="sub">${r.version} · ${r.description || r.author || ''}</div>
                </div>
                <span class="chip">${typeLabel(r.type)}</span>
                <button class="fz-btn small primary btn" ?disabled="${!!this._busy}" @click="${() => this._install(r)}">
                    ${busy ? html`<span class="spin"></span>` : 'Install'}
                </button>
            </div>`;
    }

    _installedRow(p, member = false) {
        const busy = this._busy === p.name;
        const outdated = p.latest && p.latest !== p.version;
        const isBundle = p.type === 'bundle';
        return html`
            <div class="row ${member ? 'member' : ''}">
                <div class="meta">
                    <div class="name"><a href="https://www.npmjs.com/package/${p.name}" target="_blank" rel="noopener noreferrer">${p.name}</a></div>
                    <div class="sub">${p.version} · ${typeLabel(p.type)}</div>
                </div>
                ${outdated ? html`<span class="badge" title="Update available">→ ${p.latest}</span>` : ''}
                ${outdated ? html`<button class="fz-btn small btn" ?disabled="${!!this._busy}" @click="${() => this._update(p)}">
                    ${busy ? html`<span class="spin"></span>` : 'Update'}</button>` : ''}
                <button class="fz-btn small text danger btn" ?disabled="${!!this._busy}"
                    title="${isBundle ? 'Removes the set and its member elements' : ''}"
                    @click="${() => this._remove(p)}">
                    ${busy ? html`<span class="spin"></span>` : 'Remove'}
                </button>
            </div>`;
    }
}

customElements.define('feezal-sidebar-packages', FeezalSidebarPackages);
export {FeezalSidebarPackages};
