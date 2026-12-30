import './feezal-editor-tokens.js';
import interact from 'interactjs';
import {LitElement, html, css} from 'lit';
import {isFlowLike} from './feezal-view.js';   // U90
import {hideSnapOverlays} from './feezal-canvas-geometry.js';   // A37 / B112
import {paletteIcon, CATEGORY_ICONS} from './feezal-element-icon.js';   // U118
import './feezal-icon.js';

import '@shoelace-style/shoelace/dist/components/input/input.js';

// E133: the device cards are "Circle" (their circular-slider design language),
// the MD3 widgets are "Material" (they literally are Material Design 3
// controls). This is also the set of "known" (shipped) families used to seed
// the seen-categories migration below — a family NOT in this list (a freshly
// installed one, e.g. Eink) counts as new and defaults collapsed.
const CATEGORY_ORDER = ['Components', 'Basic', 'Layout', 'System', 'Glass', 'Metro', 'Circle', 'Eink', 'Material', 'Carbon', 'Paper', 'Panel', 'TUI', 'HUD'];
// The families that existed BEFORE the seen-categories tracking shipped — used
// only to seed `_seen` on migration, so pre-existing families the user already
// expanded are NOT re-collapsed. Deliberately excludes Eink (and any newer
// family) so those collapse once on upgrade.
const PRE_SEEN_CATEGORIES = new Set(['Components', 'Basic', 'Layout', 'System', 'Circle', 'Glass', 'Metro', 'Material', 'Carbon', 'Paper', 'Panel', 'TUI']);

class FeezalPalette extends LitElement {
    static properties = {
        categories: {type: Array},
        filter: {type: String},
        _collapsed: {state: true},
        _componentCtx: {state: true}   // U32: {x, y, name} context menu on a component entry
    };

    static styles = css`
        :host {
            display: inline-flex;
            flex-direction: column;
            height: 100%;
            background-color: var(--feezal-bg, white);
            /* A fixed column: the top bar's logo cell is as wide, and the
               canvas must not move when an entry's name is long. min-width
               keeps the content from widening the flex item. */
            flex: 0 0 175px;
            width: 175px;
            min-width: 0;
            box-sizing: border-box;
            border-right: 2px solid var(--feezal-border, #e4e4e7);
        }
        #palette-menu {
            background: var(--feezal-bg-sub, #f5f5f5);
            border-bottom: 2px solid var(--feezal-border, #d4d4d8);
            height: 41px;
            padding: 0 var(--fz-ed-space-2);
            display: flex;
            align-items: center;
            box-sizing: border-box;
        }
        #palette-menu sl-input { flex: 1; min-width: 0; overflow: hidden; }
        #palette-list {
            overflow-y: auto;
            overflow-x: hidden;
            flex: 1;
        }
        .category { width: 100%; display: block; box-sizing: border-box; }
        .header {
            font-size: var(--fz-ed-font-lg);
            font-weight: var(--fz-ed-weight-medium);
            padding: var(--fz-ed-space-3) var(--fz-ed-space-2) var(--fz-ed-space-1);
            height: 36px;
            box-sizing: border-box;
            color: var(--feezal-color, inherit);
            display: flex;
            align-items: center;
            gap: var(--fz-ed-space-1);
            cursor: pointer;
            user-select: none;
        }
        .header:hover { background: var(--feezal-btn-hover, rgba(0,0,0,0.05)); }
        .header .chevron { margin-left: auto; font-size: var(--fz-ed-icon-md); opacity: 0.55; }
        .material-icons {
            font-family: 'Material Icons';
            font-weight: normal; font-style: normal;
            font-size: inherit; line-height: 1; letter-spacing: normal; text-transform: none;
            display: inline-block; white-space: nowrap; word-wrap: normal; direction: ltr;
            -webkit-font-feature-settings: 'liga'; font-feature-settings: 'liga';
            -webkit-font-smoothing: antialiased;
        }
        /* U118 — a palette item is a small card: the element's symbolic icon
           on a tile in its family's colour, then its name, on the neutral
           panel surface. The family colour stays (it is how the families are
           told apart) but no longer sits behind the text, where a dark family
           made the name unreadable. */
        .element {
            box-sizing: border-box;
            display: flex; align-items: center; gap: var(--fz-ed-space-2);
            height: var(--fz-ed-control-md);
            margin: var(--fz-ed-space-1) var(--fz-ed-space-2);
            padding: 0 var(--fz-ed-space-2) 0 var(--fz-ed-space-1);
            border: var(--fz-ed-border);
            border-radius: var(--fz-ed-radius-sm);
            background-color: var(--fz-ed-color-surface);
            color: var(--fz-ed-color-text);
            font-size: var(--fz-ed-font-md);
            cursor: grab;
            user-select: none;
            touch-action: none;
            transition:
                box-shadow var(--fz-ed-duration) var(--fz-ed-ease),
                border-color var(--fz-ed-duration) var(--fz-ed-ease);
        }
        /* U119 — a palette item is DRAGGABLE, and says so the way every
           draggable thing in the editor does: a grip at its leading edge and
           the grab cursor at rest; under the pointer it LIFTS (a shadow and
           the accent border) instead of tinting like a button; while it is
           held the cursor closes. */
        .element .grip {
            flex: 0 0 auto;
            margin: 0 calc(-1 * var(--fz-ed-space-1));
            font-size: var(--fz-ed-icon-sm);
            color: var(--fz-ed-color-text-muted);
            opacity: 0.45;
            pointer-events: none;
            transition: opacity var(--fz-ed-duration) var(--fz-ed-ease);
        }
        .element:hover {
            border-color: var(--fz-ed-color-primary);
            box-shadow: var(--fz-ed-shadow-1);
        }
        .element:hover .grip { opacity: 1; }
        .element:active { cursor: grabbing; box-shadow: var(--fz-ed-shadow-2); }
        .element .tile {
            flex: 0 0 auto;
            display: flex; align-items: center; justify-content: center;
            width: var(--fz-ed-control-sm); height: var(--fz-ed-control-sm);
            border-radius: var(--fz-ed-radius-sm);
            background-color: var(--fz-ed-color-text-muted);
            color: #fff;
            font-size: var(--fz-ed-icon-sm);
            pointer-events: none;
        }
        .element .name {
            flex: 1; min-width: 0;
            overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
            pointer-events: none;
        }
        sl-input::part(base) { background: var(--feezal-bg, #fff); border-color: var(--feezal-border, #ccc); }
        sl-input::part(base):focus-within { border-color: var(--feezal-border, #ccc); box-shadow: none; }
        sl-input::part(input) { background: var(--feezal-bg, #fff); color: var(--sl-input-color, #333); }
        /* U32: context menu on component entries */
        .component-ctx {
            position: fixed; z-index: 1000; min-width: 150px;
            background: var(--feezal-bg, #fff); color: var(--feezal-color, #333);
            border: 1px solid var(--feezal-border, #ccc); border-radius: var(--fz-ed-radius-sm);
            box-shadow: 0 2px 10px rgba(0,0,0,0.2); padding: var(--fz-ed-space-1) 0; font-size: var(--fz-ed-font-md);
        }
        .component-ctx .item { padding: var(--fz-ed-space-1) var(--fz-ed-space-3); cursor: pointer; }
        .component-ctx .item:hover { background: var(--sl-color-primary-600, #0284c7); color: #fff; }
        .component-ctx .item.danger:hover { background: var(--feezal-ctx-danger, #c62828); color: #fff; }
    `;

    constructor() {
        super();
        this.categories = [];
        this.filter = '';
        this._collapsed = new Set();
        // First run (no saved state) → default all categories collapsed except
        // "Basic" once the categories are known (_rebuildCategories). A stored
        // value (even empty "[]") means the user has a saved preference.
        this._needsDefaultCollapse = localStorage.getItem('feezal-palette-collapsed') === null;
        try {
            this._collapsed = new Set(JSON.parse(localStorage.getItem('feezal-palette-collapsed') || '[]'));
        } catch { /* corrupt value — start expanded */ }
        // Categories the palette has already shown the user. A category that is
        // NOT here when it appears (a freshly installed family) defaults to
        // collapsed, so an upgrade never silently expands the palette.
        this._seenMigrated = localStorage.getItem('feezal-palette-seen') !== null;
        try {
            this._seen = new Set(JSON.parse(localStorage.getItem('feezal-palette-seen') || '[]'));
        } catch { this._seen = new Set(); }
    }

    _toggleCategory(name) {
        const next = new Set(this._collapsed);
        if (next.has(name)) next.delete(name);
        else next.add(name);
        this._collapsed = next;
        try {
            localStorage.setItem('feezal-palette-collapsed', JSON.stringify([...next]));
        } catch { /* quota — non-fatal */ }
    }

    render() {
        return html`
            <div id="palette-menu">
                <sl-input size="small" placeholder="filter" clearable
                    autocomplete="off"
                    .value="${this.filter}"
                    @sl-input="${e => { this.filter = e.target.value; this._rebuildCategories(); }}"
                    @sl-clear="${() => { this.filter = ''; this._rebuildCategories(); }}">
                </sl-input>
            </div>
            <div id="palette-list">
                ${this.categories.map(cat => {
                    // A filter force-expands every category so matches are always visible.
                    const collapsed = !this.filter && this._collapsed.has(cat.name);
                    return html`
                    <div class="category">
                        <div class="header" @click="${() => this._toggleCategory(cat.name)}">
                            ${cat.name}
                            ${this.filter ? '' : html`<span class="material-icons chevron">${collapsed ? 'chevron_right' : 'expand_more'}</span>`}
                        </div>
                        ${collapsed ? '' : cat.elements.map(el => html`
                            <div class="element"
                                title="${el.name}"
                                data-el="${el.el}"
                                data-component="${el.component || ''}"
                                @contextmenu="${el.component ? e => this._componentCtxMenu(e, el.component) : null}">
                                <feezal-icon class="grip" name="drag_indicator"></feezal-icon>
                                <span class="tile" style="${el.color ? `background-color:${el.color}` : ''}">
                                    <feezal-icon name="${el.component ? CATEGORY_ICONS.Components : paletteIcon(el)}"></feezal-icon>
                                </span>
                                <span class="name">${el.name}</span>
                            </div>
                        `)}
                    </div>
                `;})}
            </div>
            ${this._componentCtx ? html`
                <div class="component-ctx" style="left:${this._componentCtx.x}px;top:${this._componentCtx.y}px"
                    @mousedown="${e => e.stopPropagation()}">
                    <div class="item" @click="${() => this._componentCtxAction('edit')}">Edit component</div>
                    <div class="item" @click="${() => this._componentCtxAction('rename')}">Rename…</div>
                    <div class="item danger" @click="${() => this._componentCtxAction('delete')}">Delete…</div>
                </div>
            ` : ''}
        `;
    }

    // U32: right-click menu on a Components palette entry — component
    // lifecycle must work even when no instance exists on any view.
    _componentCtxMenu(e, name) {
        e.preventDefault();
        e.stopPropagation();
        this._componentCtx = {x: e.clientX, y: e.clientY, name};
        const close = ev => {
            if (ev.type === 'keydown' && ev.key !== 'Escape') return;
            // Don't close on mousedown inside the menu — this capture-phase
            // listener fires before the item's click event; closing here would
            // remove the item from the DOM before its @click can run.
            if (ev.type === 'mousedown' && ev.composedPath().some(el => el.classList?.contains('component-ctx'))) return;
            this._componentCtx = null;
            document.removeEventListener('mousedown', close, true);
            document.removeEventListener('keydown', close, true);
        };
        setTimeout(() => {
            document.addEventListener('mousedown', close, true);
            document.addEventListener('keydown', close, true);
        }, 0);
    }

    _componentCtxAction(action) {
        const name = this._componentCtx?.name;
        this._componentCtx = null;
        if (!name) return;
        if (action === 'edit') feezal.app._openComponentEdit(name);
        else if (action === 'rename') feezal.app._componentRenameOpen(name);
        else if (action === 'delete') feezal.app._componentDeleteRequest(name);
    }

    connectedCallback() {
        super.connectedCallback();
        // WebComponentsReady was a polyfill event — modern browsers never fire it.
        // Run after first render instead.
        this.updateComplete.then(() => {
            this._rebuildCategories();
            this._initInteract();
        });
    }

    /** Public: rebuild the category list (called after site load / component changes). */
    refresh() {
        this._rebuildCategories();
    }

    _rebuildCategories() {
        const categories = {};

        // B42: the filter matches the palette name, the category AND the tag
        // name — the tag carries the family/package (feezal-element-lcars-*),
        // so typing "lcars" or "layout" finds the whole family, not nothing.
        const q = (this.filter || '').trim().toLowerCase();
        // Several words must all be found, in any order and place: "3d house" finds "SourHouse 3D".
        const words = q.split(/\s+/);
        const matches = (...hay) => words.every(w => hay.some(h => String(h || '').toLowerCase().includes(w)));

        // U32: the site's own components come first — one palette entry per
        // <template feezal-component> definition; dropping creates an instance.
        const componentTemplates = feezal.site
            ? [...feezal.site.querySelectorAll('template[feezal-component]')]
            : [];
        componentTemplates.forEach(template => {
            const name = template.getAttribute('feezal-component');
            if (!name) return;
            if (matches(name, 'components')) {
                (categories.Components = categories.Components || [])
                    .push({el: 'feezal-component', name, component: name});
            }
        });

        // feezal.elements contains custom-element tag names — multi-element
        // family packages (N29 Phase B) contribute every tag their manifest
        // declares. The scope-strip stays as belt-and-braces for a stale
        // cached feezal-elements.js that still holds package names.
        (feezal.elements || []).forEach(pkgName => {
            const tagName = pkgName.replace(/^@[^/]+\//, '');
            const cls = window.customElements.get(tagName);
            if (!cls) {
                return;
            }

            const config = (cls.paletteOptions || cls.feezal || {}).palette || {name: tagName, category: 'Other'};
            if (matches(config.name, config.category, tagName)) {
                if (!categories[config.category]) {
                    categories[config.category] = [];
                }

                categories[config.category].push({el: tagName, ...config});
            }
        });
        this.categories = Object.entries(categories)
            .map(([name, elements]) => ({name, elements}))
            .sort((a, b) => {
                const ai = CATEGORY_ORDER.indexOf(a.name);
                const bi = CATEGORY_ORDER.indexOf(b.name);
                if (ai === -1 && bi === -1) return a.name.localeCompare(b.name);
                if (ai === -1) return 1;
                if (bi === -1) return -1;
                return ai - bi;
            });

        if (!this.categories.length) return;
        const names = this.categories.map(c => c.name);

        // First-run default: everything collapsed except "Basic". Persist so
        // it happens once, and subsequent user toggles behave normally.
        if (this._needsDefaultCollapse) {
            this._needsDefaultCollapse = false;
            this._collapsed = new Set(names.filter(n => n !== 'Basic'));
            this._persistCollapsed();
        } else {
            // Migration: first time we track "seen", seed it with EVERY family
            // that already shipped — not just the ones present right now — so a
            // known category that appears later (e.g. Components once the first
            // component exists, or a family whose site loaded after this build)
            // is never mistaken for a freshly installed family and collapsed.
            // Only genuinely new families (absent from the shipped set) count as
            // unseen and default collapsed.
            if (!this._seenMigrated) {
                this._seenMigrated = true;
                this._seen = new Set(PRE_SEEN_CATEGORIES);
            }
            // A newly appeared (unseen, non-Basic) family defaults to collapsed.
            let changed = false;
            for (const n of names) {
                if (n !== 'Basic' && !this._seen.has(n) && !this._collapsed.has(n)) {
                    this._collapsed.add(n);
                    changed = true;
                }
            }
            if (changed) { this._collapsed = new Set(this._collapsed); this._persistCollapsed(); }
        }

        // Remember every category now shown, so it isn't re-collapsed later
        // (e.g. after the user expands it).
        const seenNext = new Set([...this._seen, ...names]);
        if (seenNext.size !== this._seen.size) {
            this._seen = seenNext;
            try {
                localStorage.setItem('feezal-palette-seen', JSON.stringify([...seenNext]));
            } catch { /* quota — non-fatal */ }
        }
    }

    _persistCollapsed() {
        try {
            localStorage.setItem('feezal-palette-collapsed', JSON.stringify([...this._collapsed]));
        } catch { /* quota — non-fatal */ }
    }

    /**
     * B20: position the dragged new element at its (possibly snapped) location.
     * `_dragPos` holds the raw, unsnapped position in view-local px so snapping
     * never accumulates into the drag delta; the inspector's `_snap()` works in
     * client coordinates of the element's top-left and returns a target + range
     * (same contract interact.js uses for the regular element drag).
     *
     * The displayed position is additionally clamped to the view bounds —
     * mirroring the interact `restrict` modifier a regular element drag has
     * (initAbsolute in feezal-sidebar-inspector.js, incl. the 1px bottom
     * reserve against a spurious scrollbar). Only the DISPLAYED position is
     * clamped: `_dragPos` stays raw so dragging far left back over the
     * palette still cancels the creation in onend (x + width < 0).
     */
    /**
     * U41 — drop into a flow view: no top/left, insert the new tile at the DOM
     * position under the cursor (row-major). Reorder is DOM order.
     */
    _flowReposition() {
        if (!this.newElem || !this._dragPos) return;
        const view = feezal.view;
        // Flow items are position:static — strip the defaultStyle top/left so
        // the serialized markup stays clean.
        this.newElem.style.removeProperty('top');
        this.newElem.style.removeProperty('left');
        const viewRect = view.getBoundingClientRect();
        const cx = this._dragPos.x + viewRect.x;
        const cy = this._dragPos.y + viewRect.y;
        const sibs = [...view.children].filter(el =>
            el !== this.newElem && el.classList && el.classList.contains('feezal-editable'));
        let before = null;
        for (const el of sibs) {
            const r = el.getBoundingClientRect();
            if (cy < r.top + r.height / 2 || (cy < r.bottom && cx < r.left + r.width / 2)) { before = el; break; }
        }
        if (before) view.insertBefore(this.newElem, before);
        else view.append(this.newElem);
    }

    _applySnappedPos() {
        if (!this.newElem || !this._dragPos) {
            return;
        }

        // U41 — flow views place by DOM order, not top/left (U90: and grid).
        if (isFlowLike(feezal.view)) {
            this._flowReposition();
            return;
        }

        const viewRect = feezal.view.getBoundingClientRect();
        const clientX = this._dragPos.x + viewRect.x;
        const clientY = this._dragPos.y + viewRect.y;
        let {x, y} = this._dragPos;

        const snap = feezal.editor._snap(clientX, clientY);
        if (snap) {
            if (snap.x !== undefined && Math.abs(snap.x - clientX) <= snap.range) {
                x = snap.x - viewRect.x;
            }

            if (snap.y !== undefined && Math.abs(snap.y - clientY) <= snap.range) {
                y = snap.y - viewRect.y;
            }
        }

        const elRect = this.newElem.getBoundingClientRect();
        x = Math.max(0, Math.min(x, viewRect.width - elRect.width));
        y = Math.max(0, Math.min(y, viewRect.height - elRect.height - 1));

        this.newElem.style.left = Math.round(x) + 'px';
        this.newElem.style.top = Math.round(y) + 'px';
    }

    _initInteract() {
        interact('.element', {context: this.renderRoot})
            .draggable({
                restrict: {
                    restriction: feezal.container,
                    elementRect: {top: 0, left: 0, bottom: 1, right: 1},
                    endOnly: true
                },
                onstart: event => {
                    const viewRect = feezal.view.getBoundingClientRect();
                    this.newElem = document.createElement(event.target.dataset.el);
                    // U32: component entries create an instance of the named
                    // component — declared param defaults apply automatically.
                    if (event.target.dataset.component) {
                        this.newElem.setAttribute('name', event.target.dataset.component);
                    }
                    feezal.view.append(this.newElem);
                    const newElementRect = this.newElem.getBoundingClientRect();
                    feezal.editor.initElem(this.newElem, true);
                    this.newElem.style.outlineWidth = '2px';
                    // B20: track the unsnapped position (view-local px) and let the
                    // inspector's snap machinery treat the new element like a normal
                    // element drag — the initial drop snaps exactly like a re-drag,
                    // including grid/element snapping and the guide lines.
                    this._dragPos = {
                        x: event.clientX - viewRect.x - (newElementRect.width / 2),
                        y: event.clientY - viewRect.y - (newElementRect.height / 2)
                    };
                    feezal.editor.dragElement = this.newElem;
                    this._applySnappedPos();
                },
                onmove: event => {
                    this._dragPos.x += event.dx;
                    this._dragPos.y += event.dy;
                    this._applySnappedPos();
                },
                onend: () => {
                    feezal.editor.dragElement = null;
                    // B32(palette): the final _applySnappedPos() below calls the
                    // inspector's _snap(), which REDRAWS the guide lines — so
                    // hiding must happen AFTER it, on every exit path.
                    const hideSnapLines = () => hideSnapOverlays(feezal.container);

                    if (!this.newElem) {
                        hideSnapLines();
                        return;
                    }

                    // Cancel gesture: dragging far left back over the palette
                    // removes the element. Checked against the RAW drag
                    // position — the displayed position is clamped to the view
                    // bounds by _applySnappedPos() and can never go negative.
                    if (this._dragPos.x + this.newElem.getBoundingClientRect().width < 0) {
                        this.newElem.remove();
                        delete this.newElem;
                        hideSnapLines();
                        return;
                    }

                    this._applySnappedPos();
                    hideSnapLines();
                    // A NEW element is unconfigured, so this is the one case
                    // where selection may move the sidebar (see selectElement).
                    feezal.editor.selectElement(this.newElem, {revealInspector: true});
                    this.newElem.style.outlineWidth = null;
                    feezal.app.change();
                }
            });
    }
}

window.customElements.define('feezal-palette', FeezalPalette);
