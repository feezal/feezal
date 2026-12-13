/* global feezal */
import {LitElement, html, css} from 'lit';
import {FeezalConditions} from './feezal-conditions.js';
import {ColorBindings} from './feezal-color-ranges.js';
import {formatNumber, localizedDefault} from './feezal-locale.js';

// N38: the shared number formatter, reachable as feezal.formatNumber for
// scripts/templates; elements import it directly.
if (typeof window !== 'undefined') {
    window.feezal = window.feezal || {};
    window.feezal.formatNumber = formatNumber;
}

/**
 * Shared base styles — identical to the Polymer dom-module 'feezal-style-element'.
 * Exported so subclasses can compose via:
 *   static styles = [FeezalElementLit.styles, css`...additional...`];
 */
export const feezalBaseStyles = css`
    :host {
        display: inline-block;
        box-sizing: border-box;
        overflow: hidden;
    }
    :host([hidden]) {
        display: none;
    }
    :host(.feezal-editable) {
        outline: 1px dashed rgba(var(--feezal-selection-rgb, 2,132,199), 0.8);
    }
    /* inert on the editor's canvas — unless the element is in its interactive edit mode (feezal-interactive) */
    :host(.feezal-editable:not([feezal-interactive])) * {
        pointer-events: none;
    }
    :host(.feezal-editable.feezal-selected) {
        outline: 2px dashed rgba(var(--feezal-selection-rgb, 2,132,199), 0.9);
    }
`;

/**
 * FeezalElement — Lit base class for feezal elements.
 *
 * A faithful port of the Polymer-based FeezalPolymerElement to Lit 3.
 * Paper elements keep importing the Polymer FeezalPolymerElement unchanged;
 * only the basic-* elements use this class.
 *
 * Key differences from the Polymer base:
 *   - Subclass CSS goes in static styles = [FeezalElement.styles, css`...`]
 *   - Polymer observers become updated(changed) guards
 *   - this.$.id becomes this.renderRoot.querySelector('#id')
 *   - Lit needs explicit attribute: 'kebab-name' for camelCase properties
 */
/**
 * U95 — message-property access, as standalone functions.
 *
 * These were instance methods, which meant anything that is not a
 * `FeezalElement` could not read a payload path. `FeezalConditions` asks its
 * host for `getProperty()` and quietly falls back to plain `msg.payload`
 * otherwise — so wiring conditions to `feezal-view` (a LitElement, not a
 * FeezalElement) would have silently ignored the configured property path and
 * never matched on a nested JSON payload. Copying the parser into the view
 * would have created a second, subtly different one for the same job.
 *
 * The class keeps both as methods, delegating, so every existing caller and any
 * subclass override behaves exactly as before.
 */

/**
 * Split a property path on unescaped dots. `a.b` → ['a','b'];
 * `a\\.b` is one literal segment `a.b`.
 */
export function splitPropertyPath(str) {
    str = String(str);
    if (str.indexOf('\\') === -1) {
        return str.split('.');
    }
    const res = [];
    let pos = 0;
    function chunk(start, end) {
        res.push(str.slice(start, end).replace(/\\\\/g, '\\').replace(/\\\./g, '.'));
        pos = end + 1;
    }
    let esc, j;
    const l = str.length;
    let i;
    for (i = 0; i < l; i++) {
        if (str[i] === '.') {
            esc = false;
            for (j = i - 1; str[j] === '\\'; j--) {
                esc = !esc;
            }
            if (!esc) {
                chunk(pos, i);
            }
        }
    }
    chunk(pos, i);
    return res;
}

/**
 * Read `prop` out of a message. A non-object payload is returned as-is (an
 * MQTT payload is often a bare value, and asking for a path into it should not
 * invent one).
 *
 * @param {Function} [split] path splitter, so a subclass override still applies
 */
export function getMessageProperty(obj, prop, split = splitPropertyPath) {
    const type = typeof obj;
    if (type !== 'object' && type !== 'function') {
        return typeof prop === 'undefined' ? obj : undefined;
    }
    const arr = split(String(prop));
    let res = obj;
    for (let i = 0, l = arr.length; i < l; i++) {
        if (res) {
            res = res[arr[i]];
        }
    }
    return res;
}

export class FeezalElement extends LitElement {
    static styles = feezalBaseStyles;

    static get feezal() {
        return {attributes: [], styles: []};
    }

    static properties = {
        // NOTE: Lit does NOT auto-convert camelCase to kebab-case for attribute
        // names (unlike Polymer).  Each camelCase property needs an explicit
        // attribute option so that saved views (which store kebab-case) are
        // read back correctly.
        subscribe:            {type: String,  reflect: true, attribute: 'subscribe'},
        messageProperty:      {type: String,  reflect: true, attribute: 'message-property'},
        dynamicSubscriptions: {type: Boolean, reflect: true, attribute: 'dynamic-subscriptions'},
        visible:              {type: Boolean, reflect: true},
        // E50: JSON list of condition rows (visibility/class/style/attribute
        // bound to MQTT topics). Never reflected — the attribute is the
        // source of truth; effects only apply in the viewer.
        conditions:           {type: String,  attribute: 'conditions'},
        // ── N31: availability — universal base-class machinery ───────────
        // subscribe-availability accepts a single topic string (back-compat)
        // OR a JSON array of topics / {topic, property} entries (the modern
        // HA discovery form: bridge state + device availability). The base
        // subscribes, tracks per-topic status and combines it per
        // availability-mode into the reactive `_available` flag; rendering
        // (badges, dimming) stays element business. Elements that want the
        // fields in their inspector declare the attributes in their own
        // descriptor — the machinery works regardless.
        // Deliberately NOT reflected: Lit reflects constructor defaults on
        // first update, which would stamp subscribe-availability="" /
        // payload-available="online" / … onto EVERY element and serialize
        // that junk into every saved dashboard (and it broke the U32
        // create-component attribute table). The inspector and discovery
        // write the attributes directly; attribute → property sync is all
        // the machinery needs.
        subscribeAvailability: {type: String, attribute: 'subscribe-availability'},
        availabilityMode:      {type: String, attribute: 'availability-mode'},
        payloadAvailable:      {type: String, attribute: 'payload-available'},
        payloadUnavailable:    {type: String, attribute: 'payload-unavailable'},
        msgPropAvailability:   {type: String, attribute: 'message-property-availability'},
        _available:            {state: true},
    };

    constructor() {
        super();
        this._subscriptions = [];
        this._subscribed = false;
        this.messageProperty = 'payload';
        this.dynamicSubscriptions = false;
        this.visible = false;
        this._conditions = new FeezalConditions(this);
        // U65: colour bindings — `--x-source-topic` (+ optional `--x-range`)
        // pairs on the inline style drive a concrete colour into `--x`.
        this._colorBindings = new ColorBindings(this);
        // N31 availability defaults (payload values = HA defaults)
        this.subscribeAvailability = '';
        this.availabilityMode = 'all';
        this.payloadAvailable = 'online';
        this.payloadUnavailable = 'offline';
        this.msgPropAvailability = '';
        this._available = true;
        this._availabilitySubs = [];
        this._availabilityStatus = {};
    }

    connectedCallback() {
        super.connectedCallback();
        this.classList.add('feezal-element');
        // N37: an element stamped into an ALREADY-PAUSED view must not
        // subscribe — pause state is a precondition, not only an event. The
        // visibility controller resumes it via a reconnect cycle later.
        if (window.feezal?.visibility?.isPaused?.(this)) {
            this.__n37Paused = true;
            this._lazyLog('SKIP subscribe on connect (view paused)');
            return;
        }
        this.__n37Paused = false;
        this._lazyLog('connect → subscribe');
        // A27: locale-aware display defaults — applied before first render,
        // re-applied on locale change, and ONLY for attributes the author
        // never set (hasAttribute is trustworthy because defaults are never
        // materialised into the HTML).
        this._applyLocalizedDefaults();
        this._onLocaleChange = () => {
            this._applyLocalizedDefaults();
            // Elements that CACHE formatted output (rather than formatting in
            // render()) re-format via this hook; everything else just re-renders.
            this._localeChanged?.();
            this.requestUpdate();
        };
        document.addEventListener('feezal-locale-change', this._onLocaleChange);
        if (this.visible || !this.dynamicSubscriptions) {
            this._subscribe();
            this._conditions.connect();
            // U65: colour bindings follow the primary subscription's gating
            // (visibility, N37 pause, editor MQTT prevention).
            this._colorBindings.connect();
        }
        // N31: availability is independent of the primary-subscription
        // machinery (elements overriding _subscribe with an empty body still
        // get it) and not editor-gated — it only feeds internal state, never
        // writes serializable attributes in the editor.
        this._subscribeAvailability();
    }

    /** N40 lazy/pause debug — gated on window.feezalMqttDebugOn (set by
     * feezal-connection when window.feezalDebugMqtt / localStorage flag is on). */
    _lazyLog(what) {
        if (!window.feezalMqttDebugOn?.()) return;
        const view = this.closest?.('feezal-view')?.getAttribute?.('name') ?? '?';
        console.debug('%c[lazy]%c %s in view "%s" — %s; subscribe=%s',
            'color:#a60;font-weight:600', 'color:inherit',
            this.localName, view, what, this.subscribe || '(none)');
    }

    /**
     * N37 — pause this element's MQTT traffic while its view is hidden.
     * Teardown is uniform for EVERY element: all primary subscriptions live
     * in `_subscriptions` (addSubscription), availability in the N31 arrays,
     * conditions in the engine — regardless of how the element wired them.
     */
    pauseSubscriptions() {
        if (this.__n37Paused) return;
        this.__n37Paused = true;
        this._lazyLog(`pauseSubscriptions (dropping ${this._subscriptions.length} sub(s))`);
        this._unsubscribe();
        this._unsubscribeAvailability();
        this._conditions.disconnect();
        this._colorBindings.disconnect();
    }

    /**
     * N37 — resume by re-running the element's OWN wiring exactly as a fresh
     * mount would: a detach/re-attach cycle runs disconnected/connectedCallback,
     * the one path every element (including manual wirers like the device
     * cards) implements correctly. Retained values repaint instantly from the
     * B40 cache replay.
     */
    resumeSubscriptions() {
        if (!this.__n37Paused) return;
        this.__n37Paused = false;
        this._lazyLog('resumeSubscriptions (reconnect cycle)');
        const parent = this.parentNode;
        if (!parent) return;
        const next = this.nextSibling;
        this.remove();
        parent.insertBefore(this, next);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this._unsubscribe();
        this._unsubscribeAvailability();
        this._conditions.disconnect();
        this._colorBindings.disconnect();
        if (this._onLocaleChange) {
            document.removeEventListener('feezal-locale-change', this._onLocaleChange);
            this._onLocaleChange = null;
        }
    }

    // ── A27: locale-aware display defaults ───────────────────────────────────

    /** The Lit property behind a kebab-case attribute name. */
    _propForAttribute(attr) {
        for (const [prop, opts] of this.constructor.elementProperties ?? []) {
            const a = opts.attribute === undefined ? prop.toLowerCase() : opts.attribute;
            if (a === attr) return prop;
        }
        return null;
    }

    /**
     * Overwrite constructor defaults with the locale's, for every descriptor
     * carrying a `defaultI18n` dict — the dict's presence IS the opt-in, so
     * wire-protocol attributes (payload-*) can never be localized. Explicitly
     * set attributes always win, and nothing is written into the HTML: a
     * shared dashboard renders "On" on an English tablet and "Ein" on a
     * German one.
     *
     * Legacy healing: these display-text properties USED to be reflected, and
     * Lit reflects constructor defaults on first render — so dashboards saved
     * before A27 carry baked `text-on="On"` junk that is indistinguishable
     * from authorship by presence alone. An attribute whose value EQUALS the
     * en default is therefore treated as that junk: removed (the next save is
     * clean) and localized. The one thing this makes inexpressible —
     * deliberately pinning the literal en default on a localized site — is a
     * no-op wish in every real case; type anything else and it wins.
     */
    _applyLocalizedDefaults() {
        for (const spec of this.constructor.feezal?.attributes || []) {
            if (!spec || typeof spec !== 'object' || !spec.defaultI18n) continue;
            if (this.hasAttribute(spec.name)) {
                if (this.getAttribute(spec.name) !== (spec.default ?? '')) continue;   // authored → wins
                this.removeAttribute(spec.name);   // pre-A27 reflection junk → heal
            }
            const prop = this._propForAttribute(spec.name);
            if (prop) this[prop] = localizedDefault(spec);
        }
    }

    updated(changed) {
        if (changed.has('visible') && this.dynamicSubscriptions) {
            if (this.visible) {
                this._subscribe();
                this._conditions.connect();
                this._colorBindings.connect();
            } else {
                this._unsubscribe();
                this._conditions.disconnect();
                this._colorBindings.disconnect();
            }
        }

        // E50: conditions added/edited/removed at runtime → restart the
        // engine. connect() is idempotent for an unchanged attribute, so the
        // first update after mount is a no-op.
        if (changed.has('conditions') && (this.visible || !this.dynamicSubscriptions)) {
            this._conditions.connect();
        }

        // N31: availability wiring changed at runtime (inspector edits on the
        // live canvas) → rewire. Signature-guarded so the first update after
        // connect is a no-op.
        if (this.isConnected && this.__availSig !== undefined &&
            this._availabilitySignature() !== this.__availSig) {
            this._unsubscribeAvailability();
            this._subscribeAvailability();
        }
    }

    // ── N31: availability ────────────────────────────────────────────────────

    _availabilitySignature() {
        return [this.subscribeAvailability, this.availabilityMode,
            this.payloadAvailable, this.payloadUnavailable, this.msgPropAvailability].join('|');
    }

    /** Parse subscribe-availability: '' → [], plain topic string → one entry,
     * JSON array of strings / {topic, property} objects → many entries. */
    _availabilityEntries() {
        const raw = (this.subscribeAvailability || '').trim();
        if (!raw) return [];
        if (raw.startsWith('[')) {
            try {
                const arr = JSON.parse(raw);
                return (Array.isArray(arr) ? arr : [])
                    .map(entry => (typeof entry === 'string' ? {topic: entry} : entry))
                    .filter(entry => entry && typeof entry.topic === 'string' && entry.topic);
            } catch {
                return [];
            }
        }
        return [{topic: raw}];
    }

    _subscribeAvailability() {
        // N37/N40: availability topics go through feezal.connection.sub directly
        // (not addSubscription), so gate the pause state here too — a paused
        // element must not re-open availability via the signature-change path.
        if (this.__n37Paused) return;
        this.__availSig = this._availabilitySignature();
        this._availabilityStatus = {};
        const entries = this._availabilityEntries();
        if (entries.length === 0) {
            this._setAvailable(true);
            return;
        }
        entries.forEach((entry, index) => {
            const key = index + ':' + entry.topic;
            this._availabilityStatus[key] = null; // unknown until the first message
            this._availabilitySubs.push(feezal.connection.sub(entry.topic, msg => {
                let v = this.getProperty(msg, entry.property || this.msgPropAvailability || this.messageProperty);
                // Unwrap JSON {"state": "online"} payloads (zigbee2mqtt availability)
                if (typeof v === 'string') {
                    try {
                        const parsed = JSON.parse(v);
                        if (parsed && typeof parsed === 'object' && 'state' in parsed) v = parsed.state;
                    } catch { /* not JSON — use the raw string */ }
                } else if (v && typeof v === 'object' && 'state' in v) {
                    v = v.state;
                }
                const s = String(v).toLowerCase();
                this._availabilityStatus[key] = String(v) === this.payloadAvailable ||
                    (s !== String(this.payloadUnavailable).toLowerCase() &&
                     s !== 'offline' && s !== 'false' && s !== '0' && s !== 'unavailable');
                this._recomputeAvailability();
            }));
        });
        this._recomputeAvailability();
    }

    _unsubscribeAvailability() {
        this._availabilitySubs.forEach(sub => feezal.connection.unsubscribe(sub));
        this._availabilitySubs = [];
    }

    /** Combine per-topic status per availability-mode into `_available`.
     * Topics without a message yet count as available (matches the previous
     * per-element behaviour — an element never starts out badged). */
    _recomputeAvailability() {
        const statuses = Object.values(this._availabilityStatus);
        const known = statuses.filter(v => v !== null);
        this._setAvailable(this.availabilityMode === 'any'
            ? (known.length === 0 || known.some(Boolean))
            : statuses.every(v => v !== false));
    }

    _setAvailable(available) {
        this._available = available;
        // Styling hook for themes/zero-effort elements — viewer only: a
        // reflected attribute in the editor would be serialized into the
        // saved views.html.
        if (!feezal.isEditor) {
            this.toggleAttribute('unavailable', !available);
        }
    }

    // ── Subscription helpers ─────────────────────────────────────────────────

    /** Subscribe to a single topic — convenience wrapper for subclasses. */
    addSubscription(topic, callback) {
        // N37: wiring attempted while the element's view is paused is dropped
        // — device cards wire in their own connectedCallback AFTER the base
        // guard returned, so the gate must live here to be universal. The
        // resume reconnect cycle re-runs the wiring when the view returns.
        if (this.__n37Paused) return;
        this._subscriptions.push(feezal.connection.sub(topic, callback));
    }

    _subscribe() {
        // N37/N40: a paused element (hidden/lazy view) must NEVER (re)subscribe.
        // connectedCallback's guard covers the initial mount, and addSubscription
        // covers device cards' manual wiring — but the base primary _subscribe
        // can also be reached AFTER a pause (Lit's updated() on a `visible`
        // change, a controller card's rewire, or a second _subscribe on a
        // property update) with _subscribed reset to false by the pause's
        // _unsubscribe — so the pause gate must live here too, or hidden-view
        // topics silently re-open. This was the N40 "subscribed but never shown".
        if (this.__n37Paused) return;
        // The _subscribed guard makes this idempotent: an element that mounts
        // with visible already set (the attribute reflects, so it can arrive
        // from saved view HTML) hits _subscribe from both connectedCallback
        // and the first updated() — without the guard every topic would be
        // subscribed twice and each message processed twice.
        if (!this.subscribe || this._subscribed) {
            return;
        }

        // In the editor, runtime MQTT manipulation of elements is gated by a user
        // setting (Editor settings → "Prevent MQTT element manipulation in editor",
        // default ON) so live broker values never get written onto elements and
        // serialized into the saved view.
        if (feezal.isEditor && feezal.preventEditorMqtt !== false) {
            return;
        }

        this._subscribed = true;

        const base      = this.subscribe;
        const elemClass = window.customElements.get(this.localName);

        // Primary state topic → baseAttribute (exact topic, no wildcard).
        const baseAttribute = elemClass?.feezal?.baseAttribute;
        if (baseAttribute) {
            this._subscriptions.push(feezal.connection.sub(base, msg => {
                const type = (elemClass.properties?.[baseAttribute] || {}).type;
                const val  = this._payloadCast(type, this.getProperty(msg, this.messageProperty));
                if (type === Boolean && !val) {
                    this.removeAttribute(baseAttribute);
                } else {
                    this.setAttribute(baseAttribute, val);
                }
            }));
        }

        // Reserved runtime-control channel — distinct, exact topics so device
        // telemetry sharing the base topic can never reach the element.
        // Consistent with feezal-view / feezal-site addclass / removeclass.
        this._subscribeControl(base);
    }

    /** Subscribe to the reserved <base>/{setattribute,removeattribute,setstyle,removestyle,addclass,removeclass} control topics. */
    _subscribeControl(base) {
        const sub  = (suffix, cb) => this._subscriptions.push(feezal.connection.sub(base + '/' + suffix, cb));
        const val  = msg => this.getProperty(msg, this.messageProperty);
        const list = p => (Array.isArray(p) ? p : String(p).split(/[,\s]+/)).filter(Boolean);

        sub('setattribute', msg => {
            const obj = val(msg);
            if (obj && typeof obj === 'object') {
                for (const [k, v] of Object.entries(obj)) this.setAttribute(k, String(v));
            }
        });
        sub('removeattribute', msg => list(val(msg)).forEach(n => this.removeAttribute(n)));
        sub('setstyle', msg => {
            const obj = val(msg);
            if (obj && typeof obj === 'object') Object.assign(this.style, obj);
        });
        sub('removestyle', msg => list(val(msg)).forEach(n => this.style.removeProperty(n)));
        sub('addclass', msg => this.classList.add(val(msg)));
        sub('removeclass', msg => this.classList.remove(val(msg)));
    }

    _unsubscribe() {
        this._subscribed = false;
        const sub = this._subscriptions.shift();
        if (sub) {
            feezal.connection.unsubscribe(sub);
            this._unsubscribe();
        }
    }

    // ── Utilities (ported 1:1 from the Polymer base) ─────────────────────────

    _payloadCast(type, payload) {
        if (typeof payload === 'string' && type === Boolean) {
            return Number(payload) !== 0 && payload.toLowerCase() !== 'false';
        }
        return payload;
    }

    throttle(func, limit) {
        let lastFunc;
        let lastRan;
        return function () {
            const context = this;
            const args    = arguments;
            if (!lastRan) {
                func.apply(context, args);
                lastRan = Date.now();
            } else {
                clearTimeout(lastFunc);
                lastFunc = setTimeout(function () {
                    if ((Date.now() - lastRan) >= limit) {
                        func.apply(context, args);
                        lastRan = Date.now();
                    }
                }, limit - (Date.now() - lastRan));
            }
        };
    }

    /** @see splitPropertyPath — kept as a method so subclasses can still override. */
    split(str) {
        return splitPropertyPath(str);
    }

    /** @see getMessageProperty — routed through this.split so an override still applies. */
    getProperty(obj, prop) {
        return getMessageProperty(obj, prop, path => this.split(path));
    }
}

// ── N31: shared availability badge (optional consistency helper) ─────────────
// Elements MAY compose these into their render/styles instead of hand-rolling
// a badge — the base class itself renders nothing. Themable via the
// --feezal-unavailable-* custom properties.
export const feezalAvailabilityStyles = css`
    .feezal-unavail-badge {
        position: absolute;
        top: var(--feezal-unavailable-top, 4px);
        right: var(--feezal-unavailable-right, 4px);
        font-size: var(--feezal-unavailable-size, 14px);
        line-height: 1;
        color: var(--feezal-unavailable-color, var(--error-color));
        opacity: 0.85;
        pointer-events: none;
        z-index: 2;
    }
`;

/**
 * N41 — the unavailable glyph the Circle family draws, in one place.
 *
 * Five elements carried a byte-identical `UNAVAIL` const (MDI alert-circle).
 * This is the const, not a badge: each family positions it with its own
 * `.unavail` rule, so lifting the markup out changes nothing visually.
 *
 * NOTE — the badge concern still has THREE glyphs across the corpus and
 * unifying them is a design decision, not a refactor:
 *   - alert-circle (this one) — 5 Circle elements;
 *   - a warning triangle — circle-multivalue;
 *   - the `⚠` text glyph — `availabilityBadge()` below and its 3 adopters.
 * (The wifi-off icon in device-health / qrcode / connection-status is a
 * different concern: those show CONNECTION state, not per-device availability.)
 */
export const unavailableIcon = html`<svg viewBox="0 0 24 24"><path fill="currentColor"
    d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>`;

/** Badge template partial: renders nothing while available. */
export function availabilityBadge(available) {
    return available ? '' : html`<span class="feezal-unavail-badge" title="Device unavailable">⚠</span>`;
}

// E124: shared low-battery badge — a crisp, self-drawn tiny horizontal battery
// showing a single low charge bar (far more recognizable at small sizes than the
// Material `battery_alert` ligature, and no exclamation clutter). Bottom-right by
// default; families whose bottom-right corner is taken override via
// `--feezal-battery-*` (or plain right/left).
export const feezalBatteryStyles = css`
    .feezal-batt-badge {
        position: absolute;
        bottom: var(--feezal-battery-bottom, 6px);
        right: var(--feezal-battery-right, 6px);
        width: var(--feezal-battery-size, 20px);
        height: var(--feezal-battery-size, 20px);
        color: var(--feezal-battery-color, var(--warning-color));
        opacity: 0.95; pointer-events: none; z-index: 2;
    }
    .feezal-batt-badge svg { width: 100%; height: 100%; display: block; }
`;

/** Low-battery badge template partial: renders nothing unless the battery is low.
 *  A tiny battery outline + terminal with one short bar of charge remaining. */
export function batteryLowBadge(low) {
    return low ? html`<span class="feezal-batt-badge" title="Battery low"><svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2.5" y="8.5" width="15" height="7" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.6"/>
        <rect x="18.6" y="10.6" width="2.1" height="2.8" rx="0.7" fill="currentColor"/>
        <rect x="4.3" y="10.3" width="3" height="3.4" rx="0.6" fill="currentColor"/>
    </svg></span>` : '';
}

/**
 * E117: shared descriptor for the `publish-local` attribute — spread into an
 * element's `feezal.attributes` right after `publish` so the label and help
 * text can never drift between elements. The element declares
 * `publishLocal: {type: Boolean, reflect: true, attribute: 'publish-local'}`
 * and passes `{local: this.publishLocal}` as the pub() options; the
 * connection then loops the message back page-locally instead of sending it
 * to the broker (see FeezalConnection.pub).
 */
export const publishLocalAttribute = {
    name: 'publish-local',
    type: 'boolean',
    default: false,
    help: 'Publish page-locally instead of to the broker: the payload reaches only subscribers in THIS browser tab (dialog triggers, view switches, wiring elements together). Nothing is sent over MQTT, nothing is retained, and it works while disconnected.'
};

/**
 * E142: shared descriptor for a dialog's editor-only `label` — spread into every
 * dialog element's `feezal.attributes` so the wording never drifts. The element
 * declares `label: {type: String, reflect: true}` and renders its placeholder
 * text through `dialogPlaceholderLabel()`. Distinct from a dialog's `title`,
 * which IS shown to the user as the heading — `label` is never rendered in the
 * viewer; it exists purely to tell multiple dialogs apart on the canvas.
 */
export const dialogLabelAttribute = {
    name: 'label',
    type: 'string',
    default: '',
    help: 'Editor-only label shown on the canvas placeholder to tell multiple dialogs apart (e.g. "Dialog: Confirm delete"). Never shown in the viewer — unlike "title", which is the dialog heading users see.'
};

/**
 * E142: editor-only placeholder text for a dialog pseudo-element. Appends the
 * disambiguating `label` when set ("Dialog" → "Dialog: Confirm delete"), else
 * returns the base word unchanged. Used only inside the `feezal.isEditor`
 * placeholder branch — never in the viewer.
 */
export function dialogPlaceholderLabel(base, label) {
    const l = (label || '').trim();
    return l ? `${base}: ${l}` : base;
}

/**
 * B81 — shared descriptor for a continuous control's JSON publish key.
 *
 * The sliders and the knob publish a bare number (`"128"`). That is right for
 * a dedicated topic — a Homematic LEVEL set topic, an HA `set_position_topic`,
 * a z2m `…/set/<attribute>` sub-topic — but wrong for a **JSON-schema** device
 * (z2m lights, HA `schema: json`), which has ONE command topic that takes an
 * object: `{"brightness": 128}`.
 *
 * Setting this attribute switches the control to that form. Presence IS the
 * mode — no separate enum — because a single-value control needs exactly one
 * key, unlike the light/cover controllers whose `payload-mode` + `json-map`
 * pair has to carry a whole object's worth of properties.
 */
export const publishJsonKeyAttribute = {
    name: 'publish-json-key',
    type: 'string',
    default: '',
    help: 'Publish a JSON object instead of a bare number: the value is sent as {"<key>": value} to the publish topic. Needed for devices with a single JSON command topic (zigbee2mqtt lights, Home Assistant schema: json) — e.g. "brightness". Leave empty to publish the plain number.'
};

/**
 * B81 — render a numeric value for publishing, honouring `publish-json-key`.
 * Without a key the value is stringified as before (byte-for-byte the previous
 * behaviour); with one it becomes a single-key JSON object, numeric where the
 * value is numeric so `{"brightness": 128}` is not sent as `{"brightness": "128"}`.
 */
export function numericPublishPayload(value, jsonKey) {
    if (!jsonKey) return String(value);
    const n = Number(value);
    return JSON.stringify({[jsonKey]: Number.isFinite(n) && value !== '' && value !== null ? n : value});
}

/**
 * E137 — payload comparison, cross-controller shared machinery: string
 * coercion (case-insensitive) plus boolean true/false matching the HA/z2m
 * ON/OFF conventions. Single source — the copies in feezal-glass and the
 * contact card consolidated here (feezal-glass re-exports for back-compat).
 */
export function payloadMatch(value, configured) {
    if (String(value).toLowerCase() === String(configured).toLowerCase()) return true;
    if (value === true && /^(on|true|1|yes)$/i.test(String(configured))) return true;
    if (value === false && /^(off|false|0|no)$/i.test(String(configured))) return true;
    return false;
}

/**
 * Boolean-attribute converter for DEFAULT-TRUE booleans.
 *
 * Lit's built-in Boolean is *present = true / absent = false*, which cannot
 * represent an explicit "false" for an attribute that defaults to true: the
 * inspector removes the attribute on "off", it serialises as absent via
 * outerHTML, and the viewer's fresh element re-reads its constructor default
 * (true) — so the "off" choice is silently lost on save/deploy.
 *
 * This converter reads the literal "false" / "0" as false (any other present
 * value → true; absent → the constructor default stands), and reflects the
 * value as an explicit "true" / "false" so an OFF state persists. Pair it with
 * the inspector's default-aware boolean write. Apply to any boolean whose
 * descriptor `default` is true:
 *
 *   loop: {type: Boolean, reflect: true, converter: feezalBoolean, attribute: 'loop'}
 */
export const feezalBoolean = {
    fromAttribute: v => v !== null && v !== 'false' && v !== '0',
    toAttribute:   v => (v ? 'true' : 'false')
};

// ── U113: public element contract — `.value` + composed feezal-* events ───

/**
 * U113 — dispatch a public, composed, bubbling `feezal-<type>` event from an
 * element so scripts (fzl.on) and forms (system-form) can listen WITHOUT
 * reaching into the shadow root. The detail always carries the element's
 * current `value` (when it has one) so a listener never has to re-read it.
 *
 * Contract events:
 *   feezal-change  — the value changed by USER interaction (inputs, selects,
 *                    sliders, checkboxes, radios, switches). Not fired for
 *                    MQTT-driven updates — those are state, not input.
 *   feezal-press   — a button/FAB/icon-button was activated. detail.payload
 *                    carries what the element would publish.
 *   feezal-blur / feezal-keyup / feezal-keydown — text inputs re-dispatch the
 *                    low-level editing events; detail.key carries the key.
 */
export function feezalEmit(el, type, detail = {}) {
    const value = 'value' in el ? el.value : undefined;
    el.dispatchEvent(new CustomEvent(`feezal-${type}`, {
        bubbles: true, composed: true,
        detail: {value, ...detail},
    }));
}

/**
 * U113 — every element (and shadow-embedded clone) carrying a `feezal-id`,
 * in document order. Layout/dialog embeds stamp view clones into THEIR shadow
 * roots, so a plain document.querySelectorAll would miss them — descend into
 * the shadow root of every feezal element as well.
 */
export function feezalIdElements(root = document, id = null) {
    const out = [];
    const selector = id === null ? '[feezal-id]' : `[feezal-id="${String(id).replace(/"/g, '\\"')}"]`;
    const walk = node => {
        if (!node?.querySelectorAll) return;
        for (const el of node.querySelectorAll(selector)) out.push(el);
        for (const host of node.querySelectorAll('*')) {
            if (host.shadowRoot && host.localName?.startsWith('feezal-')) walk(host.shadowRoot);
        }
    };
    walk(root);
    return out;
}

/**
 * U113 — resolve ONE element by feezal-id: the VISIBLE occurrence first, then
 * document order. Uniqueness is a lie on a feezal page (layout-app keeps warm
 * clones of visited views, component instances stamp copies), so the lookup
 * DEFINES the resolution instead of pretending ids are unique.
 */
export function resolveFeezalId(id, root = document) {
    const all = feezalIdElements(root, id);
    if (!all.length) return null;
    const shown = all.filter(el => {
        try { return el.checkVisibility ? el.checkVisibility() : true; } catch { return true; }
    });
    return shown[0] || all[0];
}

// Re-export so element files can do a single import.
export {html, css};
