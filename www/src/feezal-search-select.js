import {LitElement, html, css, nothing} from 'lit';
import {feezalButtons} from './feezal-editor-buttons.js';

/**
 * feezal-search-select — a select for long lists: the field shows the current choice; typing in it filters the
 * options (label, value, detail, group and keywords; case and accents ignored; several words must all match),
 * the list is grouped, and the keyboard works it like a combobox (↓/↑, PgDn/PgUp, Enter picks, Escape closes,
 * Alt+↓ opens). The list opens in the top layer (Popover API), so a scrolling inspector does not clip it.
 *
 * Props:  options     [{value, label, detail?, group?, keywords?: string[]}] — in display order; groups keep the
 *                     order of their first option
 *         value       the chosen value ('' = none)
 *         placeholder shown when nothing is chosen
 *         clearable   a × button sets the value to ''
 *         label       accessible name of the field
 *         limit       at most this many options are drawn (default 200); a footer asks to type to narrow
 * Event:  feezal-change  detail: {value, option} — on pick or clear (the host keeps `value` in step)
 *
 * Editor-only (defined by the editor bundle): custom inspectors in packages use the tag without importing it.
 */

/** Lower case, no accents, ß → ss: what the filter compares. */
export function foldSearch(s) {
    return String(s ?? '')
        .replace(/ß/g, 'ss')
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase();
}

const hay = new WeakMap();
const haystack = o => {
    let h = hay.get(o);
    if (h === undefined) {
        h = foldSearch([o.label, o.value, o.detail, o.group, ...(o.keywords || [])].filter(Boolean).join(' '));
        hay.set(o, h);
    }
    return h;
};

/** The options every word of `query` is found in (as a part of any of their texts). */
export function filterOptions(options, query) {
    const words = foldSearch(query).split(/\s+/).filter(Boolean);
    if (!words.length) return options;
    return options.filter(o => {
        const h = haystack(o);
        return words.every(w => h.includes(w));
    });
}

/** Grouped in the order the groups first appear; the options keep their order within a group. */
function grouped(options) {
    const groups = new Map();
    for (const o of options) {
        const g = o.group || '';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(o);
    }
    return [...groups.values()].flat();
}

let uid = 0;
const POPOVER = typeof HTMLElement !== 'undefined' && Object.prototype.hasOwnProperty.call(HTMLElement.prototype, 'popover');

export class FeezalSearchSelect extends LitElement {
    static properties = {
        options: {attribute: false},
        value: {type: String},
        placeholder: {type: String},
        clearable: {type: Boolean},
        label: {type: String},
        limit: {type: Number},
        _open: {state: true},
        _query: {state: true},
        _active: {state: true},
    };

    static styles = [feezalButtons, css`
        :host { display: block; min-width: 0; font-family: var(--fz-ed-font-family); font-size: var(--fz-ed-font-sm); }
        .field {
            display: flex; align-items: center; height: var(--fz-ed-control-sm);
            border: var(--fz-ed-border); border-radius: var(--fz-ed-radius-sm);
            background: var(--fz-ed-color-surface); color: var(--fz-ed-color-text);
        }
        .field:focus-within { outline: var(--fz-ed-focus-ring); outline-offset: -1px; }
        input {
            flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: transparent; color: inherit;
            font: inherit; padding: 0 var(--fz-ed-space-2);
        }
        input::placeholder { color: var(--fz-ed-color-text-muted); }
        .field .fz-btn { flex: none; }
        .pop {
            position: fixed; inset: auto; margin: 0; padding: 0; z-index: 10000;
            border: var(--fz-ed-border); border-radius: var(--fz-ed-radius-md); box-shadow: var(--fz-ed-shadow-2);
            background: var(--fz-ed-color-surface); color: var(--fz-ed-color-text);
            max-height: 320px; overflow-y: auto; overscroll-behavior: contain;
            font-family: var(--fz-ed-font-family); font-size: var(--fz-ed-font-sm);
        }
        .pop:not(.shown) { display: none; }
        .group {
            padding: var(--fz-ed-space-2) var(--fz-ed-space-2) var(--fz-ed-space-0); font-size: var(--fz-ed-font-xs);
            text-transform: uppercase; letter-spacing: 0.04em; color: var(--fz-ed-color-text-muted);
        }
        .opt { padding: var(--fz-ed-space-1) var(--fz-ed-space-2); cursor: pointer; display: flex; gap: var(--fz-ed-space-2); align-items: baseline; }
        .opt .detail { color: var(--fz-ed-color-text-muted); font-size: var(--fz-ed-font-xs); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-left: auto; }
        .opt[aria-selected='true'] { font-weight: var(--fz-ed-weight-bold); }
        .opt.active { background: var(--fz-ed-color-primary-soft); }
        .opt:hover:not(.active) { background: var(--fz-ed-color-hover); }
        .note { padding: var(--fz-ed-space-2); color: var(--fz-ed-color-text-muted); }
    `];

    constructor() {
        super();
        this.options = [];
        this.value = '';
        this.placeholder = '';
        this.clearable = false;
        this.label = '';
        this.limit = 200;
        this._open = false;
        this._query = '';
        this._active = 0;
        this._id = `fss${++uid}`;
        this._reposition = () => this._place();
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this._unlisten();
    }

    get _current() {
        return (this.options || []).find(o => o.value === (this.value ?? ''));
    }

    /** The options shown for the query, grouped (all of them, before the limit). */
    get matches() {
        return grouped(filterOptions(this.options || [], this._query));
    }

    open() {
        if (this._open) return;
        this._open = true;
        this._query = '';
        const list = this.matches;
        const i = list.findIndex(o => o.value === (this.value ?? ''));
        this._active = i >= 0 ? i : 0;
        window.addEventListener('scroll', this._reposition, true);
        window.addEventListener('resize', this._reposition);
    }

    close() {
        if (!this._open) return;
        this._open = false;
        this._query = '';
        this._unlisten();
    }

    _unlisten() {
        window.removeEventListener('scroll', this._reposition, true);
        window.removeEventListener('resize', this._reposition);
    }

    _pick(o) {
        if (!o) return;
        this.close();
        this.value = o.value;
        this.dispatchEvent(new CustomEvent('feezal-change', {detail: {value: o.value, option: o}, bubbles: true, composed: true}));
    }

    _clear(e) {
        e.stopPropagation();
        this.close();
        this.value = '';
        this.dispatchEvent(new CustomEvent('feezal-change', {detail: {value: '', option: null}, bubbles: true, composed: true}));
        this.renderRoot.querySelector('input')?.focus();
    }

    _onInput(e) {
        if (!this._open) this.open();
        this._query = e.target.value;
        this._active = 0;
    }

    _onKey(e) {
        const shown = Math.min(this.matches.length, this.limit);
        const move = n => {
            if (!this._open) return this.open();
            if (shown) this._active = Math.max(0, Math.min(shown - 1, this._active + n));
        };
        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                move(e.altKey && !this._open ? 0 : 1);
                break;
            case 'ArrowUp':
                e.preventDefault();
                move(-1);
                break;
            case 'PageDown':
                e.preventDefault();
                move(10);
                break;
            case 'PageUp':
                e.preventDefault();
                move(-10);
                break;
            case 'Enter':
                if (this._open) {
                    e.preventDefault();
                    this._pick(this.matches[this._active]);
                }
                break;
            case 'Escape':
                if (this._open) {
                    e.preventDefault();
                    e.stopPropagation();
                    this.close();
                }
                break;
            case 'Tab':
                this.close();
                break;
            default:
        }
        // the editor's own shortcuts (Delete, arrows move the selection, …) must not see keys typed here
        e.stopPropagation();
    }

    _onFocusOut(e) {
        if (!this.renderRoot.contains(e.relatedTarget)) this.close();
    }

    updated(changed) {
        const pop = this.renderRoot.querySelector('.pop');
        if (!pop) return;
        if (changed.has('_open')) {
            if (POPOVER) {
                if (this._open && !pop.matches(':popover-open')) pop.showPopover();
                if (!this._open && pop.matches(':popover-open')) pop.hidePopover();
            }
        }
        if (this._open) {
            this._place();
            pop.querySelector('.opt.active')?.scrollIntoView({block: 'nearest'});
        }
    }

    _place() {
        const pop = this.renderRoot.querySelector('.pop');
        const field = this.renderRoot.querySelector('.field');
        if (!pop || !field) return;
        const r = field.getBoundingClientRect();
        const below = window.innerHeight - r.bottom;
        pop.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - Math.max(r.width, 260) - 4))}px`;
        pop.style.width = `${Math.max(r.width, 260)}px`;
        if (below < 200 && r.top > below) {
            pop.style.top = 'auto';
            pop.style.bottom = `${window.innerHeight - r.top + 2}px`;
            pop.style.maxHeight = `${Math.min(320, r.top - 8)}px`;
        } else {
            pop.style.bottom = 'auto';
            pop.style.top = `${r.bottom + 2}px`;
            pop.style.maxHeight = `${Math.min(320, below - 8)}px`;
        }
    }

    render() {
        const cur = this._current;
        const curLabel = cur ? cur.label : this.value || '';
        const list = this._open ? this.matches : [];
        const shown = list.slice(0, this.limit);
        let lastGroup = null;
        return html`
            <div class="field" @focusout="${e => this._onFocusOut(e)}">
                <input type="text" role="combobox" autocomplete="off" spellcheck="false"
                    aria-label="${this.label || this.placeholder || nothing}"
                    aria-expanded="${this._open ? 'true' : 'false'}" aria-controls="${this._id}" aria-autocomplete="list"
                    aria-activedescendant="${this._open && shown.length ? `${this._id}-${this._active}` : nothing}"
                    .value="${this._open ? this._query : curLabel}"
                    placeholder="${this._open ? `${curLabel || this.placeholder} — type to filter` : this.placeholder}"
                    title="${curLabel}"
                    @click="${() => this.open()}"
                    @input="${e => this._onInput(e)}"
                    @keydown="${e => this._onKey(e)}">
                ${this.clearable && this.value ? html`<button class="fz-btn icon small clear" tabindex="-1" title="Clear" aria-label="Clear" @mousedown="${e => e.preventDefault()}" @click="${e => this._clear(e)}">✕</button>` : ''}
                <button class="fz-btn icon small caret" tabindex="-1" title="Show the list" aria-label="Show the list" @mousedown="${e => e.preventDefault()}"
                    @click="${() => {
                        if (this._open) this.close();
                        else {
                            this.open();
                            this.renderRoot.querySelector('input')?.focus();
                        }
                    }}">▾</button>
            </div>
            <div class="pop ${this._open ? 'shown' : ''}" popover="${POPOVER ? 'manual' : nothing}" @mousedown="${e => e.preventDefault()}">
                <div role="listbox" id="${this._id}" aria-label="${this.label || this.placeholder || nothing}">
                    ${shown.map((o, i) => {
                        const head = (o.group || '') !== lastGroup && (o.group || list.some(x => x.group)) ? html`<div class="group" role="presentation">${o.group || 'Other'}</div>` : '';
                        lastGroup = o.group || '';
                        return html`${head}<div class="opt ${i === this._active ? 'active' : ''}" role="option" id="${this._id}-${i}"
                            aria-selected="${o.value === (this.value ?? '') ? 'true' : 'false'}" data-value="${o.value}"
                            @mousemove="${() => this._active !== i && (this._active = i)}"
                            @click="${() => this._pick(o)}"><span class="label">${o.label}</span>${o.detail ? html`<span class="detail">${o.detail}</span>` : ''}</div>`;
                    })}
                </div>
                ${this._open && !list.length ? html`<div class="note">No matches for “${this._query}”</div>` : ''}
                ${list.length > shown.length ? html`<div class="note">${shown.length} of ${list.length} shown — type to narrow</div>` : ''}
            </div>`;
    }
}

if (!customElements.get('feezal-search-select')) customElements.define('feezal-search-select', FeezalSearchSelect);
