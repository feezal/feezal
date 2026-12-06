import {LitElement, html, css, render, nothing} from 'lit';
import './feezal-editor-tokens.js';
import {feezalButtons} from './feezal-editor-buttons.js';

// The dropdown is rendered into <body> (above every stacking context), outside
// any shadow root — it carries the shared button sheet in a <style> of its own.
const BUTTON_CSS = feezalButtons.cssText;

// A14: sites live under <dataDir>/sites/, so they no longer collide with system
// dirs — a site name only has to be a safe single path segment (mirrors the
// server's isValidSiteName in routes/api.js).
const isValidSiteName = n =>
    typeof n === 'string' && n.length > 0 && n.length <= 128 &&
    !/[\\/]/.test(n) && !n.startsWith('.');

/**
 * feezal-site-manager
 *
 * Compact site-picker toolbar control.
 * Shows the current site name; clicking opens a popover with the full site list
 * (filterable by typing) and actions: switch, new, duplicate, rename, delete.
 *
 * Placement: in the editor toolbar's left section.
 */
class FeezalSiteManager extends LitElement {
    static properties = {
        sites:          {state: true},
        darkMode:       {type: Boolean},
        _open:          {state: true},
        _filter:        {state: true},
        _newDialog:     {state: true},
        _newName:       {state: true},
        _newError:      {state: true},
        _renaming:      {state: true},
        _renameValue:   {state: true},
        _confirmDelete: {state: true},
        _dropX:         {state: true},
        _dropY:         {state: true},
        _busy:          {state: true}
    };

    static styles = [feezalButtons, css`
        :host {
            display: flex;
            align-items: center;
        }

        /* The site switcher: a default button with the site's name and a caret. */
        .trigger { margin: 0 var(--fz-ed-space-2); max-width: 200px; }
        .trigger .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .trigger .arrow { margin-right: calc(-1 * var(--fz-ed-space-1)); }

        /* Dropdown (position:fixed, positioned by JS) */
        .dropdown {
            position: fixed;
            background: white; border: 1px solid #ccc; border-radius: var(--fz-ed-radius-md);
            box-shadow: 0 6px 20px rgba(0,0,0,0.2); z-index: 9999;
            min-width: 220px; max-width: 320px;
            display: flex; flex-direction: column;
            max-height: 400px;
        }
        .filter-row {
            padding: var(--fz-ed-space-2);
            border-bottom: 1px solid #eee;
        }
        .filter-input {
            width: 100%; box-sizing: border-box;
            border: 1px solid #ccc; border-radius: var(--fz-ed-radius-sm);
            padding: var(--fz-ed-space-1) var(--fz-ed-space-2); font-size: var(--fz-ed-font-md); outline: none;
        }
        .filter-input:focus { border-color: rgba(250,120,0,0.8); }
        .site-list {
            list-style: none; margin: 0; padding: var(--fz-ed-space-1) 0;
            overflow-y: auto; flex: 1;
        }
        .site-row {
            display: flex; align-items: center;
            padding: var(--fz-ed-space-1) var(--fz-ed-space-2); gap: var(--fz-ed-space-1); font-size: var(--fz-ed-font-md);
            min-height: 32px;
        }
        .site-row.active .site-name-link { font-weight: 600; color: rgba(250,120,0,0.9); }
        .site-row.confirm { background: #fff3f3; flex-wrap: wrap; gap: var(--fz-ed-space-2); }
        .site-name-link {
            flex: 1; cursor: pointer; padding: var(--fz-ed-space-0) var(--fz-ed-space-1); border-radius: var(--fz-ed-radius-sm);
            overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        }
        .site-name-link:hover { background: #f5f5f5; }
        .row-actions { display: flex; gap: var(--fz-ed-space-0); flex-shrink: 0; }
        .rename-input {
            flex: 1; border: 1px solid #aaa; border-radius: var(--fz-ed-radius-sm);
            padding: var(--fz-ed-space-1) var(--fz-ed-space-2); font-size: var(--fz-ed-font-md); outline: none;
        }
        .rename-input:focus { border-color: rgba(250,120,0,0.8); }
        .confirm-text { flex: 1; font-size: var(--fz-ed-font-sm); color: #c62828; }
        .empty-msg { padding: var(--fz-ed-space-3) var(--fz-ed-space-3); font-size: var(--fz-ed-font-sm); color: #999; }
        .footer {
            padding: var(--fz-ed-space-2); border-top: 1px solid #eee;
        }

        /* New-site dialog */
        dialog {
            background: var(--fz-ed-color-surface); color: var(--fz-ed-color-text);
            border: none; border-radius: var(--fz-ed-radius-lg); padding: 0;
            box-shadow: 0 8px 32px rgba(0,0,0,0.25); min-width: 320px; max-width: 400px;
        }
        dialog::backdrop { background: rgba(0,0,0,0.35); }
        .dialog-inner { padding: var(--fz-ed-space-5); }
        .dialog-title { font-size: var(--fz-ed-font-xl); font-weight: 600; margin-bottom: var(--fz-ed-space-4); }
        .dialog-field { margin-bottom: var(--fz-ed-space-3); }
        .dialog-field label { display: block; font-size: var(--fz-ed-font-sm); color: var(--fz-ed-color-text-muted); margin-bottom: var(--fz-ed-space-1); }
        .dialog-field input, .dialog-field select {
            width: 100%; box-sizing: border-box;
            background: var(--fz-ed-color-surface); color: var(--fz-ed-color-text);
            border: 1px solid var(--fz-ed-color-border-strong); border-radius: var(--fz-ed-radius-sm);
            padding: var(--fz-ed-space-2) var(--fz-ed-space-2); font-size: var(--fz-ed-font-md); outline: none;
        }
        .dialog-field input:focus { border-color: rgba(250,120,0,0.8); }
        .dialog-error { color: #c62828; font-size: var(--fz-ed-font-sm); min-height: 16px; margin-bottom: var(--fz-ed-space-2); }
        .dialog-btns { display: flex; gap: var(--fz-ed-space-2); justify-content: flex-end; }
    `];

    constructor() {
        super();
        this.sites          = [];
        this.darkMode       = false;
        this._open          = false;
        this._filter        = '';
        this._newDialog     = false;
        this._newName       = '';
        this._newError      = '';
        this._renaming      = null;
        this._renameValue   = '';
        this._confirmDelete = null;
        this._dropX         = 0;
        this._dropY         = 0;
        this._busy          = false;
        this._openNewDialog  = this._openNewDialog.bind(this);
        this._closeNewDialog = this._closeNewDialog.bind(this);
    }

    connectedCallback() {
        super.connectedCallback();
        // Portal element lives directly in document.body so the dropdown is
        // in the root stacking context and always renders above shadow-DOM content.
        this._portalEl = document.createElement('div');
        document.body.appendChild(this._portalEl);
        this._loadSites();
        this._onDocClick = e => {
            if (this._open
                && !e.composedPath().includes(this._portalEl)
                && !e.composedPath().includes(this)) {
                this._open = false;
            }
        };
        document.addEventListener('pointerdown', this._onDocClick, true);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        document.removeEventListener('pointerdown', this._onDocClick, true);
        render(nothing, this._portalEl);
        this._portalEl.remove();
        this._portalEl = null;
    }

    async _loadSites() {
        try {
            const r = await fetch('/api/sites');
            const data = await r.json();
            this.sites = (data.sites || []).sort();
        } catch {
            this.sites = [feezal.siteName];
        }
    }

    _toggle(e) {
        this._open = !this._open;
        if (this._open) {
            this._filter        = '';
            this._renaming      = null;
            this._confirmDelete = null;
            this._loadSites();
            const rect = e.currentTarget.getBoundingClientRect();
            this._dropX = rect.left;
            this._dropY = rect.bottom + 4;
        }
    }

    _filteredSites() {
        if (!this._filter) return this.sites;
        const q = this._filter.toLowerCase();
        return this.sites.filter(s => s.toLowerCase().includes(q));
    }

    _switchSite(name) {
        if (name === feezal.siteName) { this._open = false; return; }
        if (feezal.hasChanges && !confirm('Switch site? Unsaved changes will be lost.')) return;
        window.location.href = `/editor/?/${name}/`;
    }

    // ── New site ──────────────────────────────────────────────────────────────

    _openNewDialog() {
        this._open      = false;
        this._newName   = '';
        this._newError  = '';
        this._newDialog = true;
        this.updateComplete.then(() => {
            const dlg = this.shadowRoot.querySelector('dialog');
            dlg?.showModal();
            this.shadowRoot.querySelector('#new-name-input')?.focus();
        });
    }

    _closeNewDialog() {
        this.shadowRoot.querySelector('dialog')?.close();
        this._newDialog = false;
    }

    async _createSite() {
        const name = this._newName.trim();
        if (!name) { this._newError = 'Name is required.'; return; }
        if (!isValidSiteName(name)) { this._newError = `"${name}" is not a valid site name.`; return; }
        if (this.sites.includes(name)) { this._newError = 'A site with that name already exists.'; return; }
        this._busy = true;
        try {
            const r = await fetch('/api/sites', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                // Seed the new site's MQTT connection (broker/port/protocol/creds/
                // TLS + certs) from the current site so it connects out of the box.
                body: JSON.stringify({name, fromSite: feezal.siteName})
            });
            if (!r.ok) throw new Error(await r.text());
            this._closeNewDialog();
            if (feezal.hasChanges && !confirm('Navigate to new site? Unsaved changes will be lost.')) return;
            window.location.href = `/editor/?/${name}/`;
        } catch (err) {
            this._newError = err.message || 'Failed to create site.';
        } finally {
            this._busy = false;
        }
    }

    _onNewKeydown(e) {
        if (e.key === 'Enter')  this._createSite();
        if (e.key === 'Escape') this._closeNewDialog();
    }

    // ── Duplicate ─────────────────────────────────────────────────────────────

    async _duplicateSite(name) {
        const newName = prompt(`Duplicate "${name}" as:`, `${name}-copy`);
        if (!newName) return;
        if (!isValidSiteName(newName)) { alert(`"${newName}" is not a valid site name.`); return; }
        if (this.sites.includes(newName)) { alert(`"${newName}" already exists.`); return; }
        this._busy = true;
        try {
            const r = await fetch(`/api/sites/${encodeURIComponent(name)}/clone`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({newName})
            });
            if (!r.ok) throw new Error(await r.text());
            await this._loadSites();
        } catch (err) {
            alert(err.message || 'Failed to duplicate site.');
        } finally {
            this._busy = false;
        }
    }

    // ── Rename ────────────────────────────────────────────────────────────────

    _startRename(name) {
        this._renaming      = name;
        this._renameValue   = name;
        this._confirmDelete = null;
        this.updateComplete.then(() => {
            // Rename input is in the portal, not the shadow DOM.
            this._portalEl?.querySelector('.fsm-rename-input')?.select();
        });
    }

    _cancelRename() {
        this._renaming = null;
    }

    _onRenameKeydown(e) {
        if (e.key === 'Enter')  this._confirmRename();
        if (e.key === 'Escape') this._cancelRename();
    }

    async _confirmRename() {
        const oldName = this._renaming;
        const newName = this._renameValue.trim();
        if (!newName || newName === oldName) { this._cancelRename(); return; }
        if (!isValidSiteName(newName)) { alert(`"${newName}" is not a valid site name.`); return; }
        if (this.sites.includes(newName)) { alert(`"${newName}" already exists.`); return; }
        this._busy = true;
        try {
            const r = await fetch(`/api/sites/${encodeURIComponent(oldName)}`, {
                method: 'PATCH',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({newName})
            });
            if (!r.ok) throw new Error(await r.text());
            this._renaming = null;
            // If current site was renamed, navigate to new name.
            if (oldName === feezal.siteName) {
                window.location.href = `/editor/?/${newName}/`;
            } else {
                await this._loadSites();
            }
        } catch (err) {
            alert(err.message || 'Failed to rename site.');
        } finally {
            this._busy = false;
        }
    }

    // ── Delete ────────────────────────────────────────────────────────────────

    async _deleteSite(name) {
        this._busy = true;
        try {
            const r = await fetch(`/api/sites/${encodeURIComponent(name)}`, {method: 'DELETE'});
            if (!r.ok) throw new Error(await r.text());
            this._confirmDelete = null;
            // If current site was deleted, navigate to 'default'.
            if (name === feezal.siteName) {
                window.location.href = '/editor/?/default/';
            } else {
                await this._loadSites();
            }
        } catch (err) {
            alert(err.message || 'Failed to delete site.');
        } finally {
            this._busy = false;
        }
    }

    // ── Render ────────────────────────────────────────────────────────────────

    updated() {
        // Keep the body-level portal in sync with current dropdown state.
        // Rendering into document.body ensures the dropdown is in the root
        // stacking context and appears above all shadow-DOM canvas elements.
        // host: this is required so method-reference listeners in the portal
        // template (@keydown="${this._onRenameKeydown}", @click="${this._confirmRename}",
        // …) are invoked with the component as `this` — without it they throw
        // and rename/cancel silently do nothing.
        if (this._portalEl) {
            render(this._portalTpl(), this._portalEl, {host: this});
        }
    }

    _portalTpl() {
        if (!this._open) return nothing;
        const current  = feezal.siteName;
        const filtered = this._filteredSites();
        return html`
            <style>${BUTTON_CSS}</style>
            <style>
                .fsm-dropdown {
                    position: fixed;
                    background: white; border: 1px solid #ccc; border-radius: var(--fz-ed-radius-md);
                    box-shadow: 0 6px 20px rgba(0,0,0,0.2); z-index: 2147483647;
                    min-width: 220px; max-width: 320px;
                    display: flex; flex-direction: column;
                    max-height: 400px;
                    font-family: 'Roboto', sans-serif; font-size: var(--fz-ed-font-md); color: #333;
                    box-sizing: border-box;
                }
                .fsm-dropdown * { box-sizing: border-box; }
                .fsm-filter-row { padding: var(--fz-ed-space-2); border-bottom: 1px solid #eee; }
                .fsm-filter-input {
                    width: 100%; border: 1px solid #ccc; border-radius: var(--fz-ed-radius-sm);
                    padding: var(--fz-ed-space-1) var(--fz-ed-space-2); font-size: var(--fz-ed-font-md); outline: none; font-family: inherit;
                }
                .fsm-filter-input:focus { border-color: rgba(250,120,0,0.8); }
                .fsm-site-list { list-style: none; margin: 0; padding: var(--fz-ed-space-1) 0; overflow-y: auto; flex: 1; }
                .fsm-site-row {
                    display: flex; align-items: center;
                    padding: var(--fz-ed-space-1) var(--fz-ed-space-2); gap: var(--fz-ed-space-1); font-size: var(--fz-ed-font-md); min-height: 32px;
                }
                .fsm-site-row.active .fsm-name-link { font-weight: 600; color: rgba(250,120,0,0.9); }
                .fsm-site-row.confirm { background: #fff3f3; flex-wrap: wrap; gap: var(--fz-ed-space-2); }
                .fsm-name-link {
                    flex: 1; cursor: pointer; padding: var(--fz-ed-space-0) var(--fz-ed-space-1); border-radius: var(--fz-ed-radius-sm);
                    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
                }
                .fsm-name-link:hover { background: #f5f5f5; }
                .fsm-row-actions { display: flex; gap: var(--fz-ed-space-0); flex-shrink: 0; }
                .fsm-rename-input {
                    flex: 1; border: 1px solid #aaa; border-radius: var(--fz-ed-radius-sm);
                    padding: var(--fz-ed-space-1) var(--fz-ed-space-2); font-size: var(--fz-ed-font-md); outline: none; font-family: inherit;
                }
                .fsm-rename-input:focus { border-color: rgba(250,120,0,0.8); }
                .fsm-confirm-text { flex: 1; font-size: var(--fz-ed-font-sm); color: #c62828; }
                .fsm-empty-msg { padding: var(--fz-ed-space-3) var(--fz-ed-space-3); font-size: var(--fz-ed-font-sm); color: #999; }
                .fsm-footer { padding: var(--fz-ed-space-2); border-top: 1px solid #eee; }
                /* ── Dark mode ──────────────────────────────────────────── */
                .fsm-dropdown.dark { background: #252525; color: rgba(255,255,255,0.85); border-color: #3d3d3d; box-shadow: 0 6px 20px rgba(0,0,0,0.5); }
                .fsm-dropdown.dark .fsm-filter-row { border-bottom-color: #3d3d3d; }
                .fsm-dropdown.dark .fsm-filter-input { background: #1e1e1e; border-color: #444; color: rgba(255,255,255,0.85); }
                .fsm-dropdown.dark .fsm-name-link:hover { background: #3a3a3a; }
                .fsm-dropdown.dark .fsm-rename-input { background: #1e1e1e; border-color: #444; color: rgba(255,255,255,0.85); }
                .fsm-dropdown.dark .fsm-confirm-text { color: #ef9a9a; }
                .fsm-dropdown.dark .fsm-site-row.confirm { background: #2a1515; }
                .fsm-dropdown.dark .fsm-empty-msg { color: rgba(255,255,255,0.4); }
                .fsm-dropdown.dark .fsm-footer { border-top-color: #3d3d3d; }
            </style>
            <div class="fsm-dropdown${this.darkMode ? ' dark fz-ed-dark' : ''}" style="top:${this._dropY}px;left:${this._dropX}px">
                <div class="fsm-filter-row">
                    <input class="fsm-filter-input" placeholder="Filter sites…"
                        .value="${this._filter}"
                        @input="${e => { this._filter = e.target.value; }}"
                        @keydown="${e => { if (e.key === 'Escape') this._open = false; }}">
                </div>
                <ul class="fsm-site-list">
                    ${filtered.map(s => this._renderRowPortal(s, current))}
                    ${filtered.length === 0
                        ? html`<li class="fsm-empty-msg">No sites match</li>`
                        : nothing}
                </ul>
                <div class="fsm-footer">
                    <button class="fz-btn small block fsm-add-btn" @click="${this._openNewDialog}"><span class="material-icons">add</span>New site</button>
                </div>
            </div>`;
    }

    _renderRowPortal(name, current) {
        if (this._renaming === name) {
            return html`
                <li class="fsm-site-row">
                    <input class="fsm-rename-input" .value="${this._renameValue}"
                        @input="${e => { this._renameValue = e.target.value; }}"
                        @keydown="${this._onRenameKeydown}">
                    <div class="fsm-row-actions">
                        <button class="fz-btn icon small fsm-row-btn" title="Save rename"
                            @click="${this._confirmRename}"><span class="material-icons">check</span></button>
                        <button class="fz-btn icon small fsm-row-btn" title="Cancel"
                            @click="${this._cancelRename}"><span class="material-icons">close</span></button>
                    </div>
                </li>`;
        }

        if (this._confirmDelete === name) {
            return html`
                <li class="fsm-site-row confirm">
                    <span class="fsm-confirm-text">Delete &ldquo;${name}&rdquo;?</span>
                    <div class="fsm-row-actions">
                        <button class="fz-btn small danger fsm-row-btn" ?disabled="${this._busy}"
                            @click="${() => this._deleteSite(name)}">Delete</button>
                        <button class="fz-btn small fsm-row-btn"
                            @click="${() => { this._confirmDelete = null; }}">Cancel</button>
                    </div>
                </li>`;
        }

        return html`
            <li class="fsm-site-row ${name === current ? 'active' : ''}">
                <span class="fsm-name-link"
                    @click="${() => this._switchSite(name)}">${name}</span>
                <div class="fsm-row-actions">
                    <button class="fz-btn icon small fsm-row-btn" title="Rename"
                        @click="${() => this._startRename(name)}"><span class="material-icons">edit</span></button>
                    <button class="fz-btn icon small fsm-row-btn" title="Duplicate"
                        @click="${() => this._duplicateSite(name)}"><span class="material-icons">content_copy</span></button>
                    <button class="fz-btn icon small danger fsm-row-btn" title="Delete"
                        @click="${() => { this._confirmDelete = name; this._renaming = null; }}"><span class="material-icons">delete</span></button>
                </div>
            </li>`;
    }

    render() {
        const current  = feezal.siteName;

        return html`
            <button class="fz-btn trigger ${this._open ? 'on' : ''}" @click="${this._toggle}" title="Switch site">
                <span class="material-icons t-icon">language</span>
                <span class="name">${current}</span>
                <span class="material-icons arrow">${this._open ? 'arrow_drop_up' : 'arrow_drop_down'}</span>
            </button>

            ${this._newDialog ? html`
                <dialog @cancel="${this._closeNewDialog}">
                    <div class="dialog-inner">
                        <div class="dialog-title">New site</div>
                        <div class="dialog-field">
                            <label for="new-name-input">Site name</label>
                            <input id="new-name-input" type="text" placeholder="my-dashboard"
                                .value="${this._newName}"
                                @input="${e => { this._newName = e.target.value; this._newError = ''; }}"
                                @keydown="${this._onNewKeydown}">
                        </div>
                        <div class="dialog-error">${this._newError}</div>
                        <div class="dialog-btns">
                            <button class="fz-btn btn-cancel" @click="${this._closeNewDialog}">Cancel</button>
                            <button class="fz-btn primary btn-primary" ?disabled="${this._busy}" @click="${this._createSite}">
                                ${this._busy ? 'Creating…' : 'Create'}
                            </button>
                        </div>
                    </div>
                </dialog>` : html``}
        `;
    }

}

window.customElements.define('feezal-site-manager', FeezalSiteManager);
