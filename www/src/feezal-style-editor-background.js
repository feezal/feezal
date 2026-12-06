import './feezal-editor-tokens.js';
import {LitElement, html, css} from 'lit';

import '@shoelace-style/shoelace/dist/components/input/input.js';
import '@shoelace-style/shoelace/dist/components/select/select.js';
import '@shoelace-style/shoelace/dist/components/option/option.js';
// U66: alpha-capable swatches for the solid colour and every gradient stop
import '@shoelace-style/shoelace/dist/components/color-picker/color-picker.js';
import {resolveCssColor, composeThemeAlpha, normalizeHexa} from './feezal-color-util.js';

/**
 * feezal-style-editor-background (N34)
 *
 * The first custom style-group editor: a unified Background editor with the
 * modes Solid colour (default) / Image / Gradient. Solid mirrors the element
 * colour-var rows: a free-text value input (accepts hex, named colours,
 * var(--…)) with a resolving colour swatch to its right; an EMPTY input means
 * "theme default" (the swatch then resolves var(--primary-background-color)).
 * U59: gradient stops share that model — each stop is editable as a literal
 * swatch OR a themed `var(--…)` reference (typed, or via the theme-var menu),
 * kept verbatim through parse/serialise so the gradient re-tints on theme
 * switch instead of freezing to hex.
 * Declared on an element's `feezal().styles` as
 *     {group: 'background', editor: 'feezal-style-editor-background', label: 'Background'}
 * and mounted by the style inspector, which passes the selection in via
 * `.elements` (primary in `.element`) and applies the multi-property
 * `feezal-style-changed` events ({props: {'background-image': …, …}},
 * null = remove) this editor emits.
 *
 * The editor owns the whole background longhand family (`static covers`) and
 * never writes the `background` shorthand — but it always CLEARS it, so a
 * pre-existing inline shorthand (whose values the CSSOM already exposes
 * through the longhand getters used for reading) migrates to longhands on
 * the first edit.
 *
 * Editor-bundle only (www/src/): authoring UI — only the authored inline
 * style travels with the saved/exported site.
 */

const SIZES = ['cover', 'contain', 'auto'];
const REPEATS = ['no-repeat', 'repeat', 'repeat-x', 'repeat-y'];
const ANCHORS = [
    'left top', 'center top', 'right top',
    'left center', 'center center', 'right center',
    'left bottom', 'center bottom', 'right bottom',
];

// U59: canonical themed CSS custom properties a gradient stop (or the solid
// background colour) may reference, so the background re-tints with the active
// theme instead of freezing to a literal hex (CLAUDE.md / element-spec §5.1).
// Offered as a quick-pick menu next to the solid input and every gradient stop.
const THEME_VARS = [
    '--primary-background-color', '--secondary-background-color',
    '--primary-text-color', '--secondary-text-color', '--disabled-text-color',
    '--divider-color', '--primary-color', '--accent-color', '--error-color',
];

class FeezalStyleEditorBackground extends LitElement {
    /** Longhand family owned by this editor (+ the shorthand, kept cleared). */
    static covers = [
        'background',
        'background-color',
        'background-image',
        'background-size',
        'background-repeat',
        'background-position',
    ];

    /** Theme default shown/resolved when no colour is authored (solid mode). */
    static DEFAULT_COLOR = 'var(--primary-background-color)';

    static properties = {
        elements: {type: Array},
        element:  {type: Object},
        _mode:    {state: true},   // 'solid' | 'image' | 'gradient'
        _mixed:   {state: true},
        _colorText: {state: true}, // raw authored background-color ('' = theme default)
        _url:     {state: true},
        _size:    {state: true},   // cover | contain | auto | custom
        _sizeCustom: {state: true},
        _repeat:  {state: true},
        _position: {state: true},  // one of ANCHORS or 'custom'
        _posCustom: {state: true},
        _gradType:  {state: true}, // linear | radial
        _gradAngle: {state: true},
        _gradShape: {state: true}, // circle | ellipse
        _stops:     {state: true}, // [{color, pos}]
        _varAc:     {state: true}, // B73: var(--…) autocomplete dropdown state
    };

    constructor() {
        super();
        this.elements = [];
        this.element = null;
        this._mode = 'solid';
        this._mixed = false;
        this._colorText = '';
        this._url = '';
        this._size = 'cover';
        this._sizeCustom = '';
        this._repeat = 'no-repeat';
        this._position = 'center center';
        this._posCustom = '';
        this._gradType = 'linear';
        this._gradAngle = 180;
        this._gradShape = 'ellipse';
        this._stops = [{color: '#0284c7', pos: 0}, {color: '#1e293b', pos: 100}];
        this._varAc = {open: false, target: null, value: '', matches: [], cursor: -1, pos: null};
    }

    static styles = css`
        :host { display: block; font-size: var(--fz-ed-font-sm); color: var(--feezal-color, #333); }
        .modes { display: flex; gap: var(--fz-ed-space-0); margin-bottom: var(--fz-ed-space-2); }
        .modes button {
            flex: 1; padding: var(--fz-ed-space-1) 0; font-size: var(--fz-ed-font-xs); cursor: pointer;
            border: 1px solid var(--feezal-border, #ccc);
            background: var(--feezal-bg, #fff); color: var(--feezal-color, #333);
            border-radius: var(--fz-ed-radius-sm);
        }
        .modes button.active {
            background: var(--sl-color-primary-600, #0284c7);
            border-color: var(--sl-color-primary-600, #0284c7);
            color: #fff;
        }
        .mixed-note { font-size: var(--fz-ed-font-xs); color: var(--feezal-color, #999); opacity: 0.7; margin-bottom: 6px; }
        .row { display: flex; align-items: center; gap: var(--fz-ed-space-1); margin-bottom: 6px; }
        .row > sl-input, .row > sl-select { flex: 1; min-width: 0; }
        .row label { font-size: var(--fz-ed-font-xs); color: var(--feezal-color, #666); flex-shrink: 0; }
        /* U66: alpha-capable swatch (sl-color-picker) */
        sl-color-picker { flex-shrink: 0; }
        /* N20 pattern: unresolvable var() shows a checkerboard */
        sl-color-picker.unresolved::part(trigger) {
            background-image: repeating-conic-gradient(#bbb 0% 25%, #fff 0% 50%);
            background-size: 8px 8px;
        }
        sl-input::part(base), sl-select::part(combobox) {
            background: var(--feezal-bg, #fff);
            border-color: var(--feezal-border, #ccc);
            color: var(--feezal-color, #333);
        }
        sl-input::part(input) { background: var(--feezal-bg, #fff); color: var(--sl-input-color, #333); }

        /* 3×3 position anchor grid */
        .anchor-grid {
            display: grid; grid-template-columns: repeat(3, 20px); gap: var(--fz-ed-space-0); flex-shrink: 0;
        }
        .anchor-grid button {
            width: 20px; height: 20px; padding: 0; cursor: pointer;
            border: 1px solid var(--feezal-border, #ccc);
            background: var(--feezal-bg, #fff); border-radius: var(--fz-ed-radius-xs);
            display: flex; align-items: center; justify-content: center;
        }
        .anchor-grid button::after {
            content: ''; width: 6px; height: 6px; border-radius: 50%;
            background: var(--feezal-color, #999); opacity: 0.35;
        }
        .anchor-grid button.active { border-color: var(--sl-color-primary-600, #0284c7); }
        .anchor-grid button.active::after { background: var(--sl-color-primary-600, #0284c7); opacity: 1; }

        /* gradient stops */
        .stop-row { display: flex; align-items: center; gap: var(--fz-ed-space-1); margin-bottom: var(--fz-ed-space-1); flex-wrap: wrap; }
        .stop-row .stop-color { flex: 1 1 80px; min-width: 0; }
        /* B77: B73 widened this 52 -> 68 px and it still read as cramped,
           because the widen was swallowed by CHROME, not by the digits: a
           native number spinner + the °/% suffix + the field's own padding
           eat most of 68 px. So: 92 px AND no-spin-buttons on both inputs
           (a typed 0-100 / 0-360 value has no use for up/down arrows) —
           together they leave room for three digits plus a legible suffix.

           The selector is deliberately NOT scoped to .stop-row any more.
           The gradient ANGLE input carries the same class but lives in
           .row, so the old .stop-row-scoped rule never matched it — it
           never got B73's widen at all, which is why it read even tighter
           than the stop inputs it was reported alongside. */
        .pct { width: 92px; flex: none; }
        /* B73: var(--…) autocomplete dropdown (fixed, positioned under the input). */
        .var-ac {
            position: fixed; z-index: 100000; max-height: 180px; overflow-y: auto;
            background: var(--feezal-bg, #fff); color: var(--feezal-color, #333);
            border: 1px solid var(--feezal-border, #ccc); border-radius: var(--fz-ed-radius-sm);
            box-shadow: 0 4px 12px rgba(0,0,0,0.18); font-size: var(--fz-ed-font-xs);
        }
        .var-ac-item { padding: var(--fz-ed-space-1) var(--fz-ed-space-2); cursor: pointer; white-space: nowrap; }
        .var-ac-item:hover, .var-ac-item.active { background: var(--sl-color-primary-500, #0ea5e9); color: #fff; }
        .stop-btn {
            width: 20px; height: 24px; padding: 0; border: none; background: none; cursor: pointer;
            color: var(--feezal-color, #666); font-size: var(--fz-ed-font-md); border-radius: var(--fz-ed-radius-sm); opacity: 0.6;
        }
        .stop-btn:hover { opacity: 1; }
        .stop-btn:disabled { opacity: 0.15; cursor: default; }
        .add-stop {
            border: 1px dashed var(--feezal-border, #ccc); background: none; cursor: pointer;
            color: var(--feezal-color, #666); font-size: var(--fz-ed-font-xs); border-radius: var(--fz-ed-radius-sm);
            padding: 3px var(--fz-ed-space-2); margin-bottom: 6px;
        }
        .preview {
            height: 28px; border-radius: var(--fz-ed-radius-sm); border: 1px solid var(--feezal-border, #ccc);
            margin-bottom: 6px;
        }
    `;

    willUpdate(changed) {
        if (changed.has('elements')) this._readFromElement();
    }

    /** Re-read the authored state (called by the inspector on out-of-band changes). */
    refresh() {
        this._readFromElement();
        this.requestUpdate();
    }

    // ── Reading ───────────────────────────────────────────────────────────

    _readFromElement() {
        const el = (this.elements && this.elements[0]) || this.element;
        if (!el) { this._mode = 'none'; this._mixed = false; return; }

        // Mixed detection across the selection (reads come from the primary).
        const covered = FeezalStyleEditorBackground.covers;
        this._mixed = (this.elements?.length ?? 0) > 1 && this.elements.some(e =>
            covered.some(p => e.style.getPropertyValue(p) !== el.style.getPropertyValue(p)));

        // Inline longhands (an inline `background` shorthand is expanded into
        // these by the CSSOM, so it reads correctly too). Fallback: read the
        // shorthand directly for engines that don't expand it.
        let image = el.style.getPropertyValue('background-image').trim();
        let color = el.style.getPropertyValue('background-color').trim();
        if (!image && !color) {
            const short = el.style.getPropertyValue('background').trim();
            if (short.includes('url(') || short.includes('gradient')) image = short;
            else if (short) color = short;
        }

        if (image.includes('url(')) {
            this._mode = 'image';
            const m = image.match(/url\(\s*(['"]?)(.*?)\1\s*\)/);
            this._url = m ? m[2] : '';
            this._readImageDetails(el);
        } else if (image.includes('gradient')) {
            this._mode = 'gradient';
            this._parseGradient(image);
        } else {
            // Solid is the default mode — an empty value means "theme default"
            // (var(--primary-background-color) via the site/theme cascade).
            this._mode = 'solid';
            this._colorText = color;
        }
    }

    /**
     * Resolve the authored colour text (or the theme default when empty) to
     * `#rrggbb[aa]` for the swatch (U66: alpha kept) — same idea as the
     * inspector's N20 resolution: var()/named/rgb values are resolved against
     * the selected element so its inherited theme variables apply.
     * '' = unresolved (checkerboard).
     */
    _resolveHex(text) {
        const v = (text || '').trim() || FeezalStyleEditorBackground.DEFAULT_COLOR;
        return resolveCssColor(v, (this.elements && this.elements[0]) || this.element || this);
    }

    _readImageDetails(el) {
        const size = el.style.getPropertyValue('background-size').trim();
        if (!size || SIZES.includes(size)) {
            this._size = size || 'auto';
            this._sizeCustom = '';
        } else {
            this._size = 'custom';
            this._sizeCustom = size;
        }
        this._repeat = el.style.getPropertyValue('background-repeat').trim() || 'repeat';
        const pos = this._normalizePosition(el.style.getPropertyValue('background-position').trim());
        if (!pos) {
            this._position = 'center center';
            this._posCustom = '';
        } else if (ANCHORS.includes(pos)) {
            this._position = pos;
            this._posCustom = '';
        } else {
            this._position = 'custom';
            this._posCustom = pos;
        }
    }

    /** Map single-keyword / reordered positions onto the 3×3 anchor naming. */
    _normalizePosition(pos) {
        if (!pos) return '';
        const parts = pos.split(/\s+/);
        if (parts.length === 1) {
            if (parts[0] === 'center') return 'center center';
            if (['left', 'right'].includes(parts[0])) return `${parts[0]} center`;
            if (['top', 'bottom'].includes(parts[0])) return `center ${parts[0]}`;
            return pos;
        }
        if (parts.length === 2) {
            const [a, b] = parts;
            if (['top', 'bottom'].includes(a) && ['left', 'right', 'center'].includes(b)) return `${b} ${a}`;
            return pos;
        }
        return pos;
    }

    /** Parse the gradients we serialise; anything else keeps the defaults. */
    _parseGradient(image) {
        // The angle is OPTIONAL: the browser normalises `linear-gradient(180deg,
        // …)` by DROPPING the default `180deg` (and lower-casing hex to rgb) when
        // it round-trips through an inline style, so a re-read gradient often has
        // no angle. Treat a missing angle as the CSS default, 180deg (to bottom).
        let m = image.match(/^linear-gradient\(\s*(?:([\d.]+)deg\s*,\s*)?(.*)\)$/);
        if (m) {
            const stops = this._parseStops(m[2]);
            if (stops) {
                this._gradType = 'linear';
                this._gradAngle = m[1] !== undefined ? parseFloat(m[1]) : 180;
                this._stops = stops;
                return;
            }
        }
        m = image.match(/^radial-gradient\(\s*(circle|ellipse)\s*,\s*(.*)\)$/);
        if (m) {
            this._gradType = 'radial';
            this._gradShape = m[1];
            this._stops = this._parseStops(m[2]) || this._stops;
        }
    }

    /**
     * Split on top-level commas only. The old lookahead regex handled one
     * paren level (rgb()/var()) but split INSIDE nested calls — and U66's
     * theme-alpha form `color-mix(in srgb, var(--x) 40%, transparent)` nests
     * a var() inside a color-mix(), so stop parsing needs real depth counting.
     */
    _splitTopLevel(text) {
        const parts = [];
        let depth = 0;
        let current = '';
        for (const ch of text) {
            if (ch === '(') depth++;
            else if (ch === ')') depth--;
            if (ch === ',' && depth === 0) {
                parts.push(current);
                current = '';
            } else {
                current += ch;
            }
        }
        parts.push(current);
        return parts;
    }

    _parseStops(text) {
        const stops = [];
        for (const part of this._splitTopLevel(text)) {
            const m = part.trim().match(/^(.+?)\s+([\d.]+)%$/);
            if (!m) return null;
            // U59: keep the AUTHORED colour string (a `var(--…)` reference, a
            // color-mix(…) alpha form, or a literal hex/named/rgb) rather than
            // normalising to hex — so it serialises back verbatim and re-tints
            // with the theme. Validate loosely: a var()/color-mix() reference,
            // or anything that resolves as a colour (U66: alpha forms included).
            const raw = m[1].trim();
            if (!(/^(var|color-mix)\(/i.test(raw) || resolveCssColor(raw, this))) return null;
            stops.push({color: raw, pos: parseFloat(m[2])});
        }
        return stops.length >= 2 ? stops : null;
    }

    // ── Writing ───────────────────────────────────────────────────────────

    /** Emit a multi-property change; the shorthand is always cleared. */
    _emit(props) {
        this.dispatchEvent(new CustomEvent('feezal-style-changed', {
            detail: {props: {background: null, ...props}},
            bubbles: true,
            composed: true,
        }));
    }

    _sizeValue() {
        return this._size === 'custom' ? (this._sizeCustom.trim() || 'cover') : this._size;
    }

    _positionValue() {
        return this._position === 'custom' ? (this._posCustom.trim() || 'center center') : this._position;
    }

    _gradientValue() {
        const stops = this._stops.map(s => `${s.color} ${s.pos}%`).join(', ');
        return this._gradType === 'radial'
            ? `radial-gradient(${this._gradShape}, ${stops})`
            : `linear-gradient(${this._gradAngle}deg, ${stops})`;
    }

    _emitCurrent() {
        if (this._mode === 'solid') {
            // Empty text = theme default: the whole family is removed.
            this._emit({
                'background-color': this._colorText.trim() || null,
                'background-image': null,
                'background-size': null,
                'background-repeat': null,
                'background-position': null,
            });
        } else if (this._mode === 'image') {
            const hasUrl = Boolean(this._url.trim());
            this._emit({
                'background-image': hasUrl ? `url('${this._url.trim()}')` : null,
                'background-size': hasUrl ? this._sizeValue() : null,
                'background-repeat': hasUrl ? this._repeat : null,
                'background-position': hasUrl ? this._positionValue() : null,
            });
        } else if (this._mode === 'gradient') {
            this._emit({
                'background-color': null,
                'background-image': this._gradientValue(),
                'background-size': null,
                'background-repeat': null,
                'background-position': null,
            });
        }
    }

    _setMode(mode) {
        if (mode === this._mode) return;
        this._mode = mode;
        if (mode === 'image' && !this._url) {
            // Sensible photo defaults, matching the N33 quick action.
            this._size = 'cover';
            this._repeat = 'no-repeat';
            this._position = 'center center';
            // Nothing to apply yet without a URL — wait for one.
            return;
        }
        this._emitCurrent();
    }

    // ── Gradient stop editing ─────────────────────────────────────────────

    _stopChanged(i, patch) {
        this._stops = this._stops.map((s, idx) => idx === i ? {...s, ...patch} : s);
        this._emitCurrent();
    }

    _moveStop(i, dir) {
        const j = i + dir;
        if (j < 0 || j >= this._stops.length) return;
        const stops = [...this._stops];
        [stops[i], stops[j]] = [stops[j], stops[i]];
        this._stops = stops;
        this._emitCurrent();
    }

    _removeStop(i) {
        if (this._stops.length <= 2) return;
        this._stops = this._stops.filter((_, idx) => idx !== i);
        this._emitCurrent();
    }

    _addStop() {
        const last = this._stops[this._stops.length - 1];
        this._stops = [...this._stops, {color: last?.color || '#ffffff', pos: 100}];
        this._emitCurrent();
    }

    // ── Render ────────────────────────────────────────────────────────────

    render() {
        return html`
            ${this._mixed ? html`<div class="mixed-note">— values vary across the selection; edits apply to all —</div>` : ''}
            <div class="modes">
                ${['solid', 'image', 'gradient'].map(m => html`
                    <button class="${this._mode === m ? 'active' : ''}"
                        @click="${() => this._setMode(m)}">${m[0].toUpperCase() + m.slice(1)}</button>
                `)}
            </div>
            ${this._mode === 'solid' ? this._renderSolid() : ''}
            ${this._mode === 'image' ? this._renderImage() : ''}
            ${this._mode === 'gradient' ? this._renderGradient() : ''}
            ${this._renderVarAc()}
        `;
    }

    // ── B73: var(--…) autocomplete ────────────────────────────────────────────
    // The solid colour input and each gradient stop accept a literal OR a themed
    // `var(--…)` (kept verbatim, U59). Typing `var(` offers the canonical theme
    // vars inline — the same autocompleting-input UX as the Style inspector,
    // replacing the old `.var-menu` dropdown. `target` routes the committed value
    // back: {kind:'solid'} or {kind:'stop', i}.
    _varAcInput(e, target) {
        const val = e.target.value;
        const m = val.match(/var\(--([-\w]*)$/);
        if (m) {
            const matches = THEME_VARS.filter(v => v.startsWith('--' + m[1]));
            if (matches.length) {
                const r = e.target.getBoundingClientRect();
                this._varAc = {open: true, target, value: val, matches, cursor: -1,
                    pos: {top: r.bottom + 2, left: r.left, width: r.width}};
                return;
            }
        }
        if (this._varAc.open) this._varAc = {...this._varAc, open: false};
    }

    _varAcKeydown(e) {
        if (!this._varAc.open) return;
        const {matches, cursor} = this._varAc;
        if (e.key === 'ArrowDown') { e.preventDefault(); this._varAc = {...this._varAc, cursor: Math.min(cursor + 1, matches.length - 1)}; }
        else if (e.key === 'ArrowUp') { e.preventDefault(); this._varAc = {...this._varAc, cursor: Math.max(cursor - 1, -1)}; }
        else if (e.key === 'Enter' && cursor >= 0) { e.preventDefault(); this._varAcPick(matches[cursor]); }
        else if (e.key === 'Escape') { this._varAc = {...this._varAc, open: false}; }
    }

    _varAcPick(varName) {
        const {target, value} = this._varAc;
        const newVal = value.replace(/var\(--([\w-]*)$/, `var(${varName})`);
        this._varAc = {...this._varAc, open: false};
        if (target?.kind === 'stop') this._stopChanged(target.i, {color: newVal});
        else { this._colorText = newVal; this._emitCurrent(); }
    }

    _varAcClose() {
        // Deferred so a dropdown click (mousedown-picked) commits before close.
        setTimeout(() => { if (this._varAc.open) this._varAc = {...this._varAc, open: false}; }, 150);
    }

    _renderVarAc() {
        if (!this._varAc.open || !this._varAc.pos) return '';
        return html`
            <div class="var-ac" style="top:${this._varAc.pos.top}px; left:${this._varAc.pos.left}px; min-width:${this._varAc.pos.width}px;">
                ${this._varAc.matches.map((v, i) => html`
                    <div class="var-ac-item ${i === this._varAc.cursor ? 'active' : ''}"
                        @mousedown="${e => { e.preventDefault(); this._varAcPick(v); }}">${v}</div>`)}
            </div>`;
    }

    _renderSolid() {
        // Element colour-var row pattern: free value input + resolving swatch.
        // The input already accepts a typed var(--…); the var menu offers the
        // canonical names so authors don't have to remember them (U59).
        const hex = this._resolveHex(this._colorText);
        return html`
            <div class="row">
                <sl-input size="small"
                    placeholder="${FeezalStyleEditorBackground.DEFAULT_COLOR}  (type var( for theme colours)"
                    .value="${this._colorText}"
                    @sl-input="${e => this._varAcInput(e, {kind: 'solid'})}"
                    @keydown="${e => this._varAcKeydown(e)}"
                    @sl-blur="${() => this._varAcClose()}"
                    @sl-change="${e => { this._colorText = e.target.value; this._emitCurrent(); }}">
                </sl-input>
                <sl-color-picker size="small" hoist opacity no-format-toggle format="hex"
                    class="${hex ? '' : 'unresolved'}" title="Pick colour"
                    .value="${hex}"
                    @sl-change="${e => { this._colorText = this._composePick(this._colorText, e.target.value); this._emitCurrent(); }}">
                </sl-color-picker>
            </div>
        `;
    }

    /**
     * U66: what a swatch pick writes back. Keeps a var()/color-mix theme
     * reference when only the alpha moved (→ color-mix around the var);
     * any other pick is the literal hex(a).
     */
    _composePick(authored, pickedHexa) {
        return composeThemeAlpha(authored, normalizeHexa(pickedHexa),
            v => resolveCssColor(v, (this.elements && this.elements[0]) || this.element || this));
    }

    _renderImage() {
        return html`
            <div class="row">
                <sl-input size="small" placeholder="/assets/…  (asset manager → Set as background)"
                    .value="${this._url}"
                    @sl-change="${e => { this._url = e.target.value; this._emitCurrent(); }}">
                </sl-input>
            </div>
            <div class="row">
                <label>size</label>
                <sl-select size="small" .value="${this._size}"
                    @sl-change="${e => { this._size = e.target.value; this._emitCurrent(); }}">
                    ${[...SIZES, 'custom'].map(s => html`<sl-option value="${s}">${s}</sl-option>`)}
                </sl-select>
            </div>
            ${this._size === 'custom' ? html`
                <div class="row">
                    <sl-input size="small" placeholder="e.g. 100% auto" .value="${this._sizeCustom}"
                        @sl-change="${e => { this._sizeCustom = e.target.value; this._emitCurrent(); }}">
                    </sl-input>
                </div>
            ` : ''}
            <div class="row">
                <label>repeat</label>
                <sl-select size="small" .value="${this._repeat}"
                    @sl-change="${e => { this._repeat = e.target.value; this._emitCurrent(); }}">
                    ${REPEATS.map(r => html`<sl-option value="${r}">${r}</sl-option>`)}
                </sl-select>
            </div>
            <div class="row">
                <label>position</label>
                <div class="anchor-grid">
                    ${ANCHORS.map(a => html`
                        <button title="${a}" class="${this._position === a ? 'active' : ''}"
                            @click="${() => { this._position = a; this._posCustom = ''; this._emitCurrent(); }}"></button>
                    `)}
                </div>
                <sl-input size="small" placeholder="custom…" .value="${this._position === 'custom' ? this._posCustom : ''}"
                    @sl-change="${e => {
                        const v = e.target.value.trim();
                        if (v) { this._position = 'custom'; this._posCustom = v; }
                        else { this._position = 'center center'; this._posCustom = ''; }
                        this._emitCurrent();
                    }}">
                </sl-input>
            </div>
        `;
    }

    _renderGradient() {
        return html`
            <div class="preview" style="background: ${this._gradientValue()}"></div>
            <div class="row">
                <label>type</label>
                <sl-select size="small" .value="${this._gradType}"
                    @sl-change="${e => { this._gradType = e.target.value; this._emitCurrent(); }}">
                    <sl-option value="linear">linear</sl-option>
                    <sl-option value="radial">radial</sl-option>
                </sl-select>
                ${this._gradType === 'linear' ? html`
                    <sl-input class="pct" size="small" type="number" no-spin-buttons
                        .value="${String(this._gradAngle)}"
                        @sl-change="${e => { this._gradAngle = parseFloat(e.target.value) || 0; this._emitCurrent(); }}">
                        <span slot="suffix">°</span>
                    </sl-input>
                ` : html`
                    <sl-select size="small" .value="${this._gradShape}"
                        @sl-change="${e => { this._gradShape = e.target.value; this._emitCurrent(); }}">
                        <sl-option value="ellipse">ellipse</sl-option>
                        <sl-option value="circle">circle</sl-option>
                    </sl-select>
                `}
            </div>
            ${this._stops.map((s, i) => {
                // U59: each stop is editable as EITHER a literal colour (the
                // swatch) OR a themed var(--…) (typed, or via the var menu). The
                // swatch resolves the authored string; unresolvable → checkerboard.
                const hex = this._resolveHex(s.color);
                return html`
                <div class="stop-row">
                    <sl-input class="stop-color" size="small" placeholder="#hex / var(--…)" .value="${s.color}"
                        @sl-input="${e => this._varAcInput(e, {kind: 'stop', i})}"
                        @keydown="${e => this._varAcKeydown(e)}"
                        @sl-blur="${() => this._varAcClose()}"
                        @sl-change="${e => this._stopChanged(i, {color: e.target.value.trim() || '#000000'})}">
                    </sl-input>
                    <sl-color-picker size="small" hoist opacity no-format-toggle format="hex"
                        class="${hex ? '' : 'unresolved'}" title="Pick colour" .value="${hex}"
                        @sl-change="${e => this._stopChanged(i, {color: this._composePick(s.color, e.target.value)})}">
                    </sl-color-picker>
                    <sl-input class="pct" size="small" type="number" min="0" max="100" no-spin-buttons
                        .value="${String(s.pos)}"
                        @sl-change="${e => this._stopChanged(i, {pos: Math.max(0, Math.min(100, parseFloat(e.target.value) || 0))})}">
                        <span slot="suffix">%</span>
                    </sl-input>
                    <button class="stop-btn" title="Move up" ?disabled="${i === 0}"
                        @click="${() => this._moveStop(i, -1)}">↑</button>
                    <button class="stop-btn" title="Move down" ?disabled="${i === this._stops.length - 1}"
                        @click="${() => this._moveStop(i, 1)}">↓</button>
                    <button class="stop-btn" title="Remove stop" ?disabled="${this._stops.length <= 2}"
                        @click="${() => this._removeStop(i)}">×</button>
                </div>`;
            })}
            <button class="add-stop" @click="${() => this._addStop()}">+ add stop</button>
        `;
    }
}

window.customElements.define('feezal-style-editor-background', FeezalStyleEditorBackground);

export {FeezalStyleEditorBackground};
