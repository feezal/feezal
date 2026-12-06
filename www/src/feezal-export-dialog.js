/* global feezal */
import './feezal-editor-tokens.js';
import {LitElement, html, css} from 'lit';

import '@shoelace-style/shoelace/dist/components/dialog/dialog.js';
import '@shoelace-style/shoelace/dist/components/button/button.js';
import '@shoelace-style/shoelace/dist/components/spinner/spinner.js';

import {feezalDialogChrome, FEEZAL_Z} from './feezal-editor-chrome.js';   // N43

/**
 * U34 — static-export dialog with a bundle size breakdown.
 *
 * Opening it fetches /api/sites/<site>/bundle-report — a per-contributor
 * byte attribution (element packages, theme, icon sets, vendor deps, feezal
 * core) computed by the same filtered Vite build the export runs, shared
 * cache and all. Rendered as a sorted bar list with minified / ~gzip bytes
 * and % of total; the top three contributors are highlighted. The download
 * itself is the primary button — available even when no report could be
 * computed (full-bundle fallback).
 */

/** 12345 → "12.1" / 1234567 → "1206" (kB, one decimal under 100 kB). */
export function formatKb(bytes) {
    const kb = bytes / 1024;
    return kb < 100 ? kb.toFixed(1) : String(Math.round(kb));
}

class FeezalExportDialog extends LitElement {
    static properties = {
        _report:  {state: true},   // null | report object
        _error:   {state: true},   // null | message
        _loading: {state: true},
    };

    static styles = [feezalDialogChrome, css`
        sl-dialog { --width: 560px; --sl-z-index-dialog: ${FEEZAL_Z.dialog}; }
        /* Open at a stable size: the body reserves room up front so the dialog
           doesn't pop small (spinner only) and then jump taller once the report
           lands. Content stacks from the top; the loading state fills+centres. */
        sl-dialog::part(body) {
            min-height: 380px;
            display: flex;
            flex-direction: column;
        }
        .loading {
            flex: 1;
            display: flex; align-items: center; justify-content: center; gap: var(--fz-ed-space-3);
            font-size: var(--fz-ed-font-md); color: var(--feezal-color, #555); text-align: center;
        }
        .totals {
            display: flex; align-items: baseline; gap: var(--fz-ed-space-2); flex-wrap: wrap;
            font-size: var(--fz-ed-font-md); margin-bottom: var(--fz-ed-space-1);
        }
        .totals b { font-size: var(--fz-ed-font-xl); }
        .totals .est { font-size: var(--fz-ed-font-xs); opacity: 0.6; }
        .rows {
            margin-top: var(--fz-ed-space-3); display: flex; flex-direction: column; gap: var(--fz-ed-space-2);
            /* Scroll the list rather than growing the dialog past the viewport
               when a site pulls in many packages. */
            max-height: 46vh; overflow-y: auto; padding-right: var(--fz-ed-space-1);
        }
        .row { font-size: var(--fz-ed-font-sm); }
        .row .line {
            display: flex; justify-content: space-between; gap: var(--fz-ed-space-3);
            margin-bottom: var(--fz-ed-space-0);
        }
        .row .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .row .bytes { flex: 0 0 auto; opacity: 0.75; font-variant-numeric: tabular-nums; }
        .bar {
            height: 6px; border-radius: var(--fz-ed-radius-sm);
            background: var(--feezal-bg-sub, #eee);
            overflow: hidden;
        }
        .bar > div {
            height: 100%; border-radius: var(--fz-ed-radius-sm);
            background: var(--feezal-border, #bbb);
        }
        .row.top .bar > div { background: var(--sl-color-primary-600, #0284c7); }
        .row.top .name { font-weight: 600; }
        .warn {
            padding: var(--fz-ed-space-2) var(--fz-ed-space-3); border-radius: var(--fz-ed-radius-md); font-size: var(--fz-ed-font-sm); line-height: 1.5;
            background: rgba(180, 83, 9, 0.12); border: 1px solid rgba(180, 83, 9, 0.4);
            color: var(--sl-color-warning-700, #b45309);
        }
        .note { margin-top: var(--fz-ed-space-3); font-size: var(--fz-ed-font-xs); color: var(--feezal-color, #888); line-height: 1.5; }
    `];

    constructor() {
        super();
        this._report = null;
        this._error = null;
        this._loading = false;
    }

    async open() {
        this._error = null;
        this._loading = true;
        this.renderRoot.querySelector('sl-dialog').show();
        try {
            const res = await fetch(`/api/sites/${encodeURIComponent(feezal.siteName)}/bundle-report`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'report unavailable');
            this._report = data;
        } catch (err) {
            this._report = null;
            this._error = err.message;
        } finally {
            this._loading = false;
        }
    }

    _download() {
        const a = document.createElement('a');
        a.href = `/api/sites/${encodeURIComponent(feezal.siteName)}/export`;
        a.download = `${feezal.siteName}.zip`;
        document.body.append(a);
        a.click();
        a.remove();
        this.renderRoot.querySelector('sl-dialog').hide();
    }

    _renderReport() {
        const r = this._report;
        return html`
            <div class="totals">
                <b>${formatKb(r.totalMinified)} kB</b> minified
                <span>· ~${formatKb(r.totalGzip)} kB gzipped</span>
                <span class="est">per-package numbers are estimates</span>
            </div>
            <div class="rows">
                ${r.buckets.map((b, i) => {
                    const share = r.totalMinified ? b.minified / r.totalMinified : 0;
                    return html`
                        <div class="row ${i < 3 ? 'top' : ''}">
                            <div class="line">
                                <span class="name" title="${b.name}">${b.name}</span>
                                <span class="bytes">${formatKb(b.minified)} kB · ~${formatKb(b.gzip)} gz · ${(share * 100).toFixed(1)}%</span>
                            </div>
                            <div class="bar"><div style="width:${Math.max(1, share * 100)}%"></div></div>
                        </div>`;
                })}
            </div>
            <div class="note">
                JS inlined into the exported index.html, attributed per package.
                Fonts, PWA icons and bundled assets come on top of this.
            </div>
        `;
    }

    render() {
        return html`
            <sl-dialog label="Export site — bundle size">
                ${this._loading ? html`
                    <div class="loading">
                        <sl-spinner></sl-spinner>
                        Analyzing the export bundle… the first run builds it and can take a while.
                    </div>` : ''}
                ${this._error ? html`
                    <div class="warn">
                        No size breakdown available (${this._error}). The export itself still works.
                    </div>` : ''}
                ${this._report && !this._loading ? this._renderReport() : ''}
                <sl-button slot="footer" @click="${() => this.renderRoot.querySelector('sl-dialog').hide()}">Cancel</sl-button>
                <sl-button slot="footer" variant="primary" @click="${this._download}">Download ZIP</sl-button>
            </sl-dialog>
        `;
    }
}

window.customElements.define('feezal-export-dialog', FeezalExportDialog);
export {FeezalExportDialog};
