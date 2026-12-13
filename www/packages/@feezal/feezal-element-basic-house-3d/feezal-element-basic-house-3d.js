/* global feezal */
import {FeezalElement, feezalBaseStyles, html, css, feezalBoolean} from '@feezal/feezal-element';
import {LitElement} from 'lit';

/**
 * feezal-element-basic-house-3d — a house in 3D, from a Sweet Home 3D plan or any GLB.
 *
 * Two states: the *House* (all storeys stacked, seen at an angle) and a *Storey* (the storeys above lift away
 * and fade, the ceilings go, the camera swings to a view from above). A storey is chosen in the bar or by a
 * tap on it. The views of the house and of each storey can be saved in the editor; free orbit is an option
 * (off by default; "mouse" keeps touch screens tap-only).
 *
 * The model is a GLB in the site's assets. The editor imports a Sweet Home 3D file (.sh3d) into the house
 * format (format.js) in a Web Worker — walls, floors and ceilings built from the plan, the furniture simplified
 * to a triangle budget for wall tablets — and stores the result as an asset; any other GLB is shown as it is
 * (the plain mode).
 *
 * three.js is loaded on demand (runtime/house-view.js), so a dashboard without this element never fetches it.
 * The view renders on demand: frames only while something moves.
 */

const QUALITY_KEY = 'feezal-house-3d-quality';
const QUALITIES = ['low', 'medium', 'high'];
const COLOR_ROLES = ['wall', 'floor', 'furniture', 'opening', 'accent'];
const TUNE_ICON = 'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z';

let _runtime = null;
/** Load the three.js side once. */
function loadRuntime() {
    _runtime ||= import('./runtime/house-view.js');
    return _runtime;
}

/** The quality tier stored for this device (chosen in the element's settings menu), or null. */
export function deviceQuality() {
    try {
        const q = globalThis.localStorage?.getItem(QUALITY_KEY);
        return QUALITIES.includes(q) ? q : null;
    } catch {
        return null;
    }
}

export function setDeviceQuality(q) {
    try {
        if (QUALITIES.includes(q)) globalThis.localStorage?.setItem(QUALITY_KEY, q);
        else globalThis.localStorage?.removeItem(QUALITY_KEY);
    } catch { /* storage blocked: the attribute decides */ }
}

/** The tier to use: an explicit attribute value, else this device's choice, else low. */
export function resolveQuality(attr) {
    if (QUALITIES.includes(attr)) return attr;
    return deviceQuality() || 'low';
}

export function parseCameras(value) {
    if (!value) return {};
    try {
        const v = JSON.parse(value);
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch {
        return {};
    }
}

class FeezalElementBasicHouse3d extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: '3D House', category: 'Basic', color: '#4a6080', icon: 'house'},
            description: 'A house in 3D: a Sweet Home 3D plan, imported in the inspector, or any GLB model. ' +
                'Shows the whole house or one storey from above, with an animated swing between them. ' +
                'Renders only while something moves, so a wall tablet showing a still house stays idle.',
            inspector: 'feezal-element-basic-house-3d-inspector',
            attributes: [
                {name: 'src', type: 'asset', accept: ['glb'],
                    help: 'The model: a house imported from Sweet Home 3D (use "Import" in the inspector) or any GLB file.'},
                {name: 'start', type: 'string', default: 'house',
                    help: 'What to show first: "house", or the id of a storey.'},
                {name: 'orbit', type: 'select', options: ['off', 'mouse', 'on'], default: 'off',
                    help: 'Free orbit with drag and zoom: off (only the saved views), mouse (only where the main pointer is a mouse; touch screens stay tap-only), on.'},
                {name: 'quality', type: 'select', options: ['device', 'low', 'medium', 'high'], default: 'device',
                    help: 'Rendering quality. "device": what was chosen on this device in the element\'s settings menu, else low. Low draws at pixel ratio 1 without anti-aliasing and suits cheap wall tablets.'},
                {name: 'look', type: 'select', options: ['auto', 'clay', 'colors'], default: 'auto',
                    help: 'clay: one colour per part, from the theme; colors: the colours of the model; auto: clay for a house, the model\'s own materials for any other GLB.'},
                {name: 'furniture', type: 'boolean', default: true, help: 'Show the furniture.'},
                {name: 'outdoor', type: 'boolean', default: true, help: 'Show what stands outside the rooms (garden, trees, fences).'},
                {name: 'storey-bar', type: 'select', options: ['left', 'right', 'bottom', 'none'], default: 'left',
                    help: 'Where the buttons for the house and its storeys sit.'},
                {name: 'show-settings', type: 'boolean', default: true,
                    help: 'A small settings button in the corner, where the quality can be chosen for the device the dashboard runs on.'},
                {name: 'idle-return', type: 'number', default: 0, min: 0,
                    help: 'Seconds after the last touch before the view returns to the house (0: never).'},
                {name: 'auto-rotate', type: 'boolean', default: false,
                    help: 'Turn the model slowly. It then renders all the time — not for wall tablets.'},
                {name: 'cameras', type: 'string',
                    help: 'The saved views (set with "Save view" in the inspector).'},
            ],
            styles: [
                'top', 'left', 'width', 'height',
                {property: '--feezal-house-3d-background', type: 'color', default: 'transparent', help: 'Background behind the house.'},
                {property: '--feezal-house-3d-wall-color', type: 'color', default: 'var(--card-background-color)', help: 'Walls and ceilings.'},
                {property: '--feezal-house-3d-floor-color', type: 'color', default: 'var(--secondary-background-color)', help: 'Floors.'},
                {property: '--feezal-house-3d-furniture-color', type: 'color', default: 'var(--disabled-text-color)', help: 'Furniture.'},
                {property: '--feezal-house-3d-opening-color', type: 'color', default: 'var(--secondary-text-color)', help: 'Doors and windows.'},
                {property: '--feezal-house-3d-accent-color', type: 'color', default: 'var(--primary-color)', help: 'The selected storey, glass, highlights.'},
            ],
            restrict: {minWidth: 120, minHeight: 90},
            defaultStyle: {width: '480px', height: '360px'},
        };
    }

    static properties = {
        src: {type: String, reflect: true},
        start: {type: String, reflect: true},
        orbit: {type: String, reflect: true},
        quality: {type: String, reflect: true},
        look: {type: String, reflect: true},
        furniture: {type: Boolean, reflect: true, converter: feezalBoolean},
        outdoor: {type: Boolean, reflect: true, converter: feezalBoolean},
        storeyBar: {type: String, reflect: true, attribute: 'storey-bar'},
        showSettings: {type: Boolean, reflect: true, attribute: 'show-settings', converter: feezalBoolean},
        idleReturn: {type: Number, reflect: true, attribute: 'idle-return'},
        autoRotate: {type: Boolean, reflect: true, attribute: 'auto-rotate', converter: feezalBoolean},
        cameras: {type: String, reflect: true},
        _status: {state: true}, // 'empty' | 'loading' | 'ready' | 'error' | 'nowebgl'
        _error: {state: true},
        _storeys: {state: true},
        _state: {state: true},
        _menu: {state: true},
        _cameraEdit: {state: true},
    };

    static styles = [feezalBaseStyles, css`
        :host {
            display: block;
            position: relative;
            box-sizing: border-box;
            overflow: hidden;
            background: var(--feezal-house-3d-background, transparent);
            --feezal-house-3d-wall-color: var(--card-background-color);
            --feezal-house-3d-floor-color: var(--secondary-background-color);
            --feezal-house-3d-furniture-color: var(--disabled-text-color);
            --feezal-house-3d-opening-color: var(--secondary-text-color);
            --feezal-house-3d-accent-color: var(--primary-color);
        }
        .stage { position: absolute; inset: 0; }
        .bar {
            position: absolute; display: flex; gap: 4px; z-index: 1;
            max-height: calc(100% - 16px); max-width: calc(100% - 16px); overflow: auto;
        }
        .bar.left { left: 8px; top: 8px; flex-direction: column; }
        .bar.right { right: 8px; top: 8px; flex-direction: column; }
        .bar.bottom { left: 50%; bottom: 8px; transform: translateX(-50%); flex-direction: row; }
        .bar button, .settings, .menu button {
            font: inherit; font-size: 13px; cursor: pointer;
            padding: 6px 10px; border-radius: 6px;
            color: var(--primary-text-color);
            background: color-mix(in srgb, var(--card-background-color) 88%, transparent);
            border: 1px solid var(--divider-color);
            white-space: nowrap; text-align: left;
        }
        .bar button[aria-pressed="true"] {
            border-color: var(--feezal-house-3d-accent-color);
            background: color-mix(in srgb, var(--feezal-house-3d-accent-color) 18%, var(--card-background-color));
        }
        .settings {
            position: absolute; right: 8px; bottom: 8px; z-index: 2; padding: 4px;
            line-height: 0; color: var(--secondary-text-color);
        }
        .settings svg { width: 18px; height: 18px; }
        .menu {
            position: absolute; right: 8px; bottom: 44px; z-index: 2; display: flex; flex-direction: column; gap: 4px;
            padding: 6px; border-radius: 8px; border: 1px solid var(--divider-color);
            background: var(--card-background-color); color: var(--primary-text-color); font-size: 12px;
        }
        .menu .title { color: var(--secondary-text-color); padding: 2px 4px; }
        .menu button[aria-checked="true"] { border-color: var(--feezal-house-3d-accent-color); }
        .placeholder {
            position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 8px;
            box-sizing: border-box; padding: 12px; text-align: center;
            font-size: 13px; color: var(--secondary-text-color);
            border: 1px dashed var(--divider-color); border-radius: 6px;
            background: color-mix(in srgb, var(--secondary-text-color) 6%, transparent);
        }
        .editing {
            position: absolute; left: 50%; top: 8px; transform: translateX(-50%); z-index: 2;
            font-size: 12px; padding: 4px 8px; border-radius: 6px;
            color: var(--primary-text-color); background: var(--card-background-color);
            border: 1px solid var(--feezal-house-3d-accent-color);
        }
        .probe { position: absolute; width: 0; height: 0; overflow: hidden; visibility: hidden; }
    `];

    constructor() {
        super();
        this.src = '';
        this.start = 'house';
        this.orbit = 'off';
        this.quality = 'device';
        this.look = 'auto';
        this.furniture = true;
        this.outdoor = true;
        this.storeyBar = 'left';
        this.showSettings = true;
        this.idleReturn = 0;
        this.autoRotate = false;
        this.cameras = '';
        this._status = 'empty';
        this._error = '';
        this._storeys = [];
        this._state = 'house';
        this._menu = false;
        this._cameraEdit = false;
        // non-reactive
        this._view = null;
        this._loadedSrc = null;
        this._loadToken = 0;
        this._idleTimer = null;
        this._stopEditorPointer = e => {
            // "adjust view" in the editor: the drag turns the camera, it must not move the element
            if (this._cameraEdit) e.stopPropagation();
        };
        // the editor ends the interactive mode (Escape, another selection)
        this.addEventListener('feezal-interactive-end', () => {
            if (this._cameraEdit) this.cameraEdit = false;
        });
    }

    /** The state shown: "house" or a storey id. */
    get state() {
        return this._state;
    }

    /** Go to the house or a storey (its id or the id of one of its levels). */
    setState(key, {animate = true} = {}) {
        this._view?.setState(key, {animate});
    }

    /** The storeys of the loaded house: [{id, name}]. */
    get storeys() {
        return this._storeys;
    }

    /** The current camera as a view to save, or null without a model. */
    getCamera() {
        return this._view && this._status === 'ready' ? this._view.getCamera() : null;
    }

    /** Frames drawn so far (render on demand: this stays still while nothing moves). */
    get framesDrawn() {
        return this._view ? this._view.frames : 0;
    }

    /**
     * The editor's "adjust view" mode: orbit always on, and the element live on the canvas — it sets the editor's
     * interactive mode (`feezal-interactive`), so the canvas neither covers nor drags it. Fires
     * `feezal-house-3d-camera-edit` with {on} whenever it changes (the inspector follows it).
     */
    set cameraEdit(on) {
        const v = !!on;
        if (v === this._cameraEdit) return;
        this._cameraEdit = v;
        this.toggleAttribute('feezal-interactive', v);
        this._view?.setOptions({cameraEdit: v});
        this.dispatchEvent(new CustomEvent('feezal-house-3d-camera-edit', {detail: {on: v}}));
    }

    get cameraEdit() {
        return this._cameraEdit;
    }

    connectedCallback() {
        super.connectedCallback();
        if (this.hasUpdated) this._ensureView();
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this.cameraEdit = false;
        clearTimeout(this._idleTimer);
        this._loadToken++;
        this._view?.dispose();
        this._view = null;
        this._loadedSrc = null;
    }

    firstUpdated() {
        // inside the shadow root, so the editor's canvas listeners on the host never see an "adjust view" drag
        for (const t of ['pointerdown', 'mousedown', 'touchstart']) this.renderRoot.addEventListener(t, this._stopEditorPointer);
        // after this update has finished: _ensureView sets reactive state
        queueMicrotask(() => this._ensureView());
    }

    updated(changed) {
        super.updated(changed);
        if (changed.has('src') && changed.get('src') !== undefined) queueMicrotask(() => this._ensureView());
        if (!this._view) return;
        const o = {};
        if (changed.has('quality')) o.quality = resolveQuality(this.quality);
        if (changed.has('orbit')) o.orbit = this.orbit;
        if (changed.has('look')) o.look = this.look;
        if (changed.has('furniture')) o.furniture = this.furniture;
        if (changed.has('outdoor')) o.outdoor = this.outdoor;
        if (changed.has('autoRotate')) o.autoRotate = this.autoRotate;
        if (Object.keys(o).length) this._view.setOptions(o);
        if (changed.has('cameras')) this._view.setCameras(parseCameras(this.cameras));
        // a new start view (the inspector's dropdown) is shown at once
        if (changed.has('start') && changed.get('start') !== undefined && this._status === 'ready') this.setState((this.start || 'house').trim());
    }

    /** The theme colours the clay look uses, resolved to rgb() by the browser. */
    _colors() {
        const probe = this.renderRoot?.querySelector('.probe');
        if (!probe) return {};
        const out = {};
        for (const role of COLOR_ROLES) {
            probe.style.color = '';
            probe.style.color = `var(--feezal-house-3d-${role}-color)`;
            const c = getComputedStyle(probe).color;
            if (c) out[role] = c;
        }
        return out;
    }

    async _ensureView() {
        const src = (this.src || '').trim();
        if (!this.isConnected) return;
        if (!src) {
            this._loadToken++;
            this._view?.dispose();
            this._view = null;
            this._loadedSrc = null;
            this._status = 'empty';
            this._storeys = [];
            return;
        }
        if (src === this._loadedSrc && this._view) return;
        const token = ++this._loadToken;
        this._status = 'loading';
        let rt;
        try {
            rt = await loadRuntime();
        } catch (e) {
            if (token === this._loadToken) [this._status, this._error] = ['error', String(e?.message || e)];
            return;
        }
        if (token !== this._loadToken || !this.isConnected) return;
        if (!rt.webgl2Available()) {
            this._status = 'nowebgl';
            return;
        }
        await this.updateComplete;
        const stage = this.renderRoot.querySelector('.stage');
        if (!stage || token !== this._loadToken) return;
        if (!this._view) {
            try {
                this._view = new rt.HouseView(stage, {
                    quality: resolveQuality(this.quality),
                    look: this.look,
                    orbit: this.orbit,
                    cameraEdit: this._cameraEdit,
                    furniture: this.furniture,
                    outdoor: this.outdoor,
                    autoRotate: this.autoRotate,
                    colors: this._colors(),
                    onState: e => this._onViewEvent(e),
                });
            } catch (e) {
                [this._status, this._error] = ['error', String(e?.message || e)];
                return;
            }
        }
        try {
            const info = await this._view.load(src);
            if (token !== this._loadToken || !info) return;
            this._loadedSrc = src;
            this._storeys = info.storeys;
            this._view.setCameras(parseCameras(this.cameras));
            this._view.setState((this.start || 'house').trim(), {animate: false});
            this._state = this._view.state;
            this._status = 'ready';
            this.dispatchEvent(new CustomEvent('feezal-house-3d-load', {bubbles: true, composed: true, detail: {mode: info.mode, storeys: info.storeys}}));
        } catch (e) {
            if (token !== this._loadToken) return;
            this._status = 'error';
            this._error = String(e?.message || e);
        }
    }

    _onViewEvent(e) {
        if (e.type === 'state') {
            this._state = e.state;
            this.dispatchEvent(new CustomEvent('feezal-house-3d-state', {bubbles: true, composed: true, detail: {state: e.state}}));
        }
        if (e.type === 'tap' && !feezal.isEditor && !this._cameraEdit) {
            // in the house view a tap on a storey opens it; rooms answer taps in a later version
            if (this._state === 'house' && e.storey) this.setState(e.storey);
        }
        if (e.type === 'tap' || e.type === 'interaction' || e.type === 'state') this._armIdle();
    }

    _armIdle() {
        clearTimeout(this._idleTimer);
        const s = Number(this.idleReturn) || 0;
        if (s <= 0 || feezal.isEditor) return;
        this._idleTimer = setTimeout(() => {
            if (this._state !== 'house') this.setState('house');
            else if (this._view?.controls) this._view.setState('house'); // back to the saved house view after orbiting
        }, s * 1000);
    }

    _pick(key) {
        this.setState(key);
        this._armIdle();
    }

    _setTier(q) {
        setDeviceQuality(q);
        this._menu = false;
        this._view?.setOptions({quality: resolveQuality(this.quality)});
    }

    _bar() {
        if (this._status !== 'ready' || this.storeyBar === 'none' || this._storeys.length < 2) return '';
        const pos = ['left', 'right', 'bottom'].includes(this.storeyBar) ? this.storeyBar : 'left';
        const list = [...this._storeys].reverse();
        return html`<nav class="bar ${pos}" aria-label="Storeys">
            <button part="storey" aria-pressed="${this._state === 'house'}" @click="${() => this._pick('house')}">House</button>
            ${list.map(s => html`<button part="storey" aria-pressed="${this._state === s.id}" @click="${() => this._pick(s.id)}">${s.name}</button>`)}
        </nav>`;
    }

    _settings() {
        if (this._status !== 'ready' || !this.showSettings) return '';
        const current = resolveQuality(this.quality);
        const fixed = QUALITIES.includes(this.quality);
        return html`
            <button class="settings" title="Quality on this device" aria-label="Quality on this device" @click="${() => (this._menu = !this._menu)}">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${TUNE_ICON}"></path></svg>
            </button>
            ${this._menu ? html`<div class="menu" role="menu">
                <div class="title">${fixed ? `Quality: ${current} (set for all devices)` : 'Quality on this device'}</div>
                ${fixed ? '' : QUALITIES.map(q => html`<button role="menuitemradio" aria-checked="${current === q}" @click="${() => this._setTier(q)}">${q}</button>`)}
            </div>` : ''}`;
    }

    _placeholder() {
        switch (this._status) {
            case 'empty':
                return html`<div class="placeholder">3D house: import a Sweet Home 3D file or choose a GLB in the inspector.</div>`;
            case 'loading':
                return html`<div class="placeholder">Loading the model …</div>`;
            case 'nowebgl':
                return html`<div class="placeholder">This browser cannot show 3D (WebGL 2 is missing).</div>`;
            case 'error':
                return html`<div class="placeholder">The model could not be shown: ${this._error}</div>`;
            default:
                return '';
        }
    }

    render() {
        return html`
            <div class="stage" part="stage"></div>
            <span class="probe" aria-hidden="true"></span>
            ${this._bar()}
            ${this._settings()}
            ${this._cameraEdit ? html`<div class="editing">Drag to turn, scroll to zoom, right-drag to move, then save the view in the inspector. Esc ends.</div>` : ''}
            ${this._placeholder()}
        `;
    }
}

customElements.define('feezal-element-basic-house-3d', FeezalElementBasicHouse3d);

// ─── The inspector (editor only) ────────────────────────────────────────────
// Import a Sweet Home 3D file (in a Web Worker), choose a GLB, save the views, and the display options.
// Uses <sl-*> without importing Shoelace: inspectors only render inside the editor, where Shoelace is loaded.

const PHASES = {read: 'Reading the plan', structure: 'Building walls and floors', models: 'Reading the furniture', simplify: 'Simplifying the furniture', write: 'Writing the model'};

const fmtInt = n => Math.round(n).toLocaleString();

class FeezalElementBasicHouse3dInspector extends LitElement {
    static properties = {
        element: {attribute: false},
        _busy: {state: true},
        _progress: {state: true},
        _report: {state: true},
        _error: {state: true},
        _editing: {state: true},
        _tick: {state: true},
    };

    static styles = css`
        :host { display: block; padding: 8px; font-size: 12px; color: var(--feezal-color, #333); }
        .section { border: 1px solid var(--feezal-border, #e0e0e0); border-radius: 6px; margin-bottom: 8px; }
        .sec-head { padding: 6px 8px; font-weight: 600; background: var(--feezal-bg-sub, #f5f5f5); border-radius: 6px 6px 0 0; }
        .sec-body { padding: 8px; display: flex; flex-direction: column; gap: 6px; }
        .field { display: flex; flex-direction: column; gap: 2px; }
        .field > label { font-size: 10px; opacity: 0.6; text-transform: uppercase; letter-spacing: 0.04em; }
        .row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
        .row > .field { flex: 1; min-width: 0; }
        .row > .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        sl-input, sl-select { width: 100%; }
        sl-input::part(base), sl-select::part(combobox) { background: var(--feezal-bg, #fff); border-color: var(--feezal-border, #ccc); color: var(--feezal-color, #333); }
        sl-input::part(input) { background: var(--feezal-bg, #fff); color: var(--feezal-color, #333); }
        sl-checkbox::part(label) { font-size: 11px; color: var(--feezal-color, #333); }
        .hint { font-size: 10px; opacity: 0.6; line-height: 1.4; }
        .error { color: var(--feezal-error, #c62828); font-size: 11px; }
        .report { font-size: 11px; line-height: 1.5; }
        .report ul { margin: 2px 0 0; padding-left: 16px; }
        progress { width: 100%; }
        input[type=file] { display: none; }
    `;

    constructor() {
        super();
        this.element = null;
        this._busy = false;
        this._progress = null;
        this._report = null;
        this._error = '';
        this._editing = false;
        this._tick = 0;
        this._onLoad = () => this._tick++;
        this._onCameraEdit = e => (this._editing = e.detail.on);
    }

    willUpdate(changed) {
        if (changed.has('element')) {
            const old = changed.get('element');
            old?.removeEventListener('feezal-house-3d-load', this._onLoad);
            old?.removeEventListener('feezal-house-3d-camera-edit', this._onCameraEdit);
            if (old && this._editing) old.cameraEdit = false;
            this._editing = !!this.element?.cameraEdit;
            this.element?.addEventListener('feezal-house-3d-load', this._onLoad);
            this.element?.addEventListener('feezal-house-3d-camera-edit', this._onCameraEdit);
        }
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this.element?.removeEventListener('feezal-house-3d-load', this._onLoad);
        this.element?.removeEventListener('feezal-house-3d-camera-edit', this._onCameraEdit);
        if (this.element && this._editing) this.element.cameraEdit = false;
    }

    _attr(name, dflt = '') {
        return this.element?.getAttribute(name) ?? dflt;
    }

    _bool(name, dflt) {
        const v = this.element?.getAttribute(name);
        if (v === null || v === undefined) return dflt;
        return v !== 'false';
    }

    _emit(name, value) {
        this.dispatchEvent(new CustomEvent('feezal-attribute-changed', {bubbles: true, composed: true, detail: {name, value}}));
        this.requestUpdate();
    }

    _site() {
        return (typeof feezal !== 'undefined' && feezal.siteName) || 'default';
    }

    async _importFile(file) {
        if (!file) return;
        this._busy = true;
        this._error = '';
        this._report = null;
        this._progress = {phase: 'read', done: 0, total: 1};
        try {
            const {importInWorker} = await import('./import/client.js');
            const {glb, report} = await importInWorker(file, {sourceName: file.name}, p => (this._progress = p));
            const base = file.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'house';
            const path = `house-3d/${base}-${Date.now().toString(36)}.glb`;
            const site = this._site();
            const res = await fetch(`/api/assets/${encodeURIComponent(site)}?category=site&path=${encodeURIComponent(path)}`, {
                method: 'POST', headers: {'Content-Type': 'model/gltf-binary'}, body: glb,
            });
            if (!res.ok) throw new Error(`Saving the model failed (HTTP ${res.status}${res.status === 413 ? ': larger than the server or its proxy accepts' : ''}).`);
            this._report = report;
            this._emit('src', `/assets/${site}/${path}`);
        } catch (e) {
            this._error = String(e?.message || e);
        } finally {
            this._busy = false;
            this._progress = null;
        }
    }

    _toggleEdit() {
        if (this.element) this.element.cameraEdit = !this.element.cameraEdit;
        this._editing = !!this.element?.cameraEdit;
    }

    _saveView(key) {
        const cam = this.element?.getCamera();
        if (!cam) return;
        const all = parseCameras(this._attr('cameras'));
        all[key] = cam;
        this._emit('cameras', JSON.stringify(all));
    }

    _resetView(key) {
        const all = parseCameras(this._attr('cameras'));
        delete all[key];
        this._emit('cameras', Object.keys(all).length ? JSON.stringify(all) : '');
    }

    _select(name, options, dflt) {
        return html`<div class="field">
            <label>${name}</label>
            <sl-select size="small" hoist .value="${this._attr(name) || dflt}" @sl-change="${e => this._emit(name, e.target.value)}">
                ${options.map(o => html`<sl-option value="${o}">${o}</sl-option>`)}
            </sl-select>
        </div>`;
    }

    _check(name, label, dflt) {
        return html`<sl-checkbox size="small" ?checked="${this._bool(name, dflt)}" @sl-change="${e => this._emit(name, e.target.checked ? 'true' : 'false')}">${label}</sl-checkbox>`;
    }

    _renderReport() {
        const r = this._report;
        if (!r) return '';
        const t = r.triangles;
        return html`<div class="report">
            Imported ${r.counts.levels} levels, ${r.counts.rooms} rooms, ${r.counts.pieces} pieces
            (${r.counts.doors} doors, ${r.counts.windows} windows, ${r.counts.lights} lamps):
            ${fmtInt(r.stats.triangles)} triangles (structure ${fmtInt(t.structure)}, furniture ${fmtInt(t.furniture + t.outdoor)},
            doors and windows ${fmtInt(t.openings)}, lamps ${fmtInt(t.lights)}), ${r.stats.drawCalls} draw calls,
            ${(r.stats.bytes / 1048576).toFixed(2)} MB.
            ${r.problems.length ? html`<ul>${r.problems.map(p => html`<li>${p}</li>`)}</ul>` : ''}
        </div>`;
    }

    render() {
        if (!this.element) return html``;
        const storeys = this.element.storeys || [];
        const saved = parseCameras(this._attr('cameras'));
        const ready = !!this.element.getCamera?.();
        const p = this._progress;
        return html`
            <div class="section">
                <div class="sec-head">Model</div>
                <div class="sec-body">
                    <div class="row">
                        <sl-button size="small" variant="primary" ?disabled="${this._busy}" @click="${() => this.renderRoot.querySelector('input[type=file]').click()}">Import Sweet Home 3D file …</sl-button>
                        <input type="file" accept=".sh3d" @change="${e => this._importFile(e.target.files[0])}">
                    </div>
                    ${p ? html`<div class="hint">${PHASES[p.phase] || p.phase} …</div><progress max="${p.total || 1}" value="${p.done}"></progress>` : ''}
                    ${this._error ? html`<div class="error">${this._error}</div>` : ''}
                    ${this._renderReport()}
                    <div class="field">
                        <label>src</label>
                        <sl-input size="small" autocomplete="off" placeholder="/assets/<site>/model.glb"
                            .value="${this._attr('src')}" @sl-change="${e => this._emit('src', e.target.value)}"></sl-input>
                    </div>
                    <div class="hint">The import runs in this browser; nothing leaves it until the finished model is saved to the site's assets (folder house-3d). Any other GLB can be chosen here instead.</div>
                </div>
            </div>

            <div class="section">
                <div class="sec-head">Views</div>
                <div class="sec-body">
                    <div class="field">
                        <label>start</label>
                        <sl-select size="small" hoist .value="${this._attr('start') || 'house'}" @sl-change="${e => this._emit('start', e.target.value)}">
                            <sl-option value="house">House</sl-option>
                            ${storeys.map(s => html`<sl-option value="${s.id}">${s.name}</sl-option>`)}
                        </sl-select>
                    </div>
                    <div class="row">
                        <sl-button size="small" ?disabled="${!ready}" @click="${() => this._toggleEdit()}">${this._editing ? 'Done adjusting' : 'Adjust the view on the canvas'}</sl-button>
                    </div>
                    ${[{id: 'house', name: 'House'}, ...storeys].map(s => html`<div class="row">
                        <span class="name">${s.name}${saved[s.id] ? ' (saved)' : ''}</span>
                        <sl-button size="small" ?disabled="${!ready}" @click="${() => this.element.setState(s.id)}">Show</sl-button>
                        <sl-button size="small" ?disabled="${!ready}" @click="${() => this._saveView(s.id)}">Save view</sl-button>
                        ${saved[s.id] ? html`<sl-button size="small" @click="${() => this._resetView(s.id)}">Reset</sl-button>` : ''}
                    </div>`)}
                    <div class="hint">"Show" goes to the house or a storey; "Adjust the view" turns the camera on the canvas; "Save view" keeps it (in the attribute cameras).</div>
                </div>
            </div>

            <div class="section">
                <div class="sec-head">Display</div>
                <div class="sec-body">
                    <div class="row">
                        ${this._select('orbit', ['off', 'mouse', 'on'], 'off')}
                        ${this._select('quality', ['device', 'low', 'medium', 'high'], 'device')}
                    </div>
                    <div class="row">
                        ${this._select('look', ['auto', 'clay', 'colors'], 'auto')}
                        ${this._select('storey-bar', ['left', 'right', 'bottom', 'none'], 'left')}
                    </div>
                    <div class="row">
                        ${this._check('furniture', 'Furniture', true)}
                        ${this._check('outdoor', 'Outdoors', true)}
                        ${this._check('show-settings', 'Settings button', true)}
                        ${this._check('auto-rotate', 'Turn slowly', false)}
                    </div>
                    <div class="field">
                        <label>idle-return</label>
                        <sl-input size="small" type="number" min="0" autocomplete="off" .value="${this._attr('idle-return') || '0'}"
                            @sl-change="${e => this._emit('idle-return', e.target.value)}"></sl-input>
                    </div>
                    <div class="hint">orbit "mouse" keeps touch screens tap-only. Quality "device" lets each device choose in the element's settings menu; low suits cheap wall tablets. idle-return: seconds until the view goes back to the house (0: never).</div>
                </div>
            </div>
        `;
    }
}

window.customElements.define('feezal-element-basic-house-3d-inspector', FeezalElementBasicHouse3dInspector);

export {FeezalElementBasicHouse3d, FeezalElementBasicHouse3dInspector};
