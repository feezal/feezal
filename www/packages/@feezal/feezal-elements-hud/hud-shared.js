/* Shared by the hud-* elements: states, state glyphs, text templates, links, base styles. */
import {html, css} from '@feezal/feezal-element';
import {svg} from 'lit';
import {formatNumber} from '@feezal/feezal-element/feezal-locale.js';
import {availabilityAttributes} from '@feezal/feezal-element/feezal-discovery-fragments.js';

const WORDS = {
    ok: ['ok', 'up', 'online', 'on', 'true', 'running', 'success', 'good', 'healthy'],
    warning: ['warning', 'warn', 'degraded'],
    critical: ['critical', 'crit', 'error', 'down', 'offline', 'false', 'failed', 'fault', 'alarm'],
    off: ['off', 'none', 'stopped', 'idle', 'skipped', 'disabled'],
};
const LOOKUP = Object.fromEntries(Object.entries(WORDS).flatMap(([state, words]) => words.map(w => [w, state])));
/** Numbers are read as monitoring plugin exit codes. */
const CODES = ['ok', 'warning', 'critical', 'unknown'];
const RANK = {off: 0, ok: 0, unknown: 1, warning: 2, critical: 3};

/** Any payload → ok | warning | critical | off | unknown. */
export function toState(value) {
    if (typeof value === 'number') return CODES[value] || 'unknown';
    return LOOKUP[String(value ?? '').trim().toLowerCase()] || 'unknown';
}

/** The state that matters most in a list of states. */
export function worstState(states) {
    return states.reduce((worst, s) => (RANK[s] > RANK[worst] ? s : worst), 'ok');
}

/** Is this a value that says something about a state (as opposed to a reading)? */
export function isStateWord(value) {
    return typeof value === 'boolean' || (typeof value === 'string' && value.trim().toLowerCase() in LOOKUP);
}

/** A reading: numbers and numeric text (many sources publish "21.5"), everything else is NaN. */
export function toNumber(value) {
    if (typeof value === 'string' && value.trim() !== '') value = Number(value);
    return typeof value === 'number' && Number.isFinite(value) ? value : NaN;
}

/** A point in time as ms: ms, s or an ISO date; NaN when it is none. */
export function toTime(value) {
    if (value === undefined || value === null || value === '') return NaN;
    const n = Number(value);
    if (Number.isNaN(n)) return Date.parse(value);
    return Math.abs(n) < 1e11 ? n * 1000 : n;
}

/** A yes/no field of a list attribute: true, or the word. */
export const flag = value => value === true || value === 'true';

/** Decimals as a number can have them; an attribute may say anything. */
export const decimals = value => Math.min(10, Math.max(0, Math.floor(value) || 0));

/**
 * Lit property for a number attribute without a value of its own when the attribute is empty: the inspector writes ""
 * when a field is cleared, which Lit reads as 0 — a threshold of 0 instead of none.
 */
export const numberProperty = (attribute, options = {}) => ({
    type: Number, reflect: true, ...(attribute ? {attribute} : {}), ...options,
    converter: {fromAttribute: v => (v === null || v.trim() === '' || Number.isNaN(Number(v)) ? undefined : Number(v))},
});

export const isSet = t => t !== undefined && t !== null && t !== '' && !Number.isNaN(Number(t));

/** The state of a reading against two thresholds; a critical below the warning turns the direction round. */
export function thresholdState(value, warning, critical) {
    if (typeof value !== 'number' || Number.isNaN(value)) return 'unknown';
    const falling = isSet(warning) && isSet(critical) && Number(critical) < Number(warning);
    const over = t => (falling ? value <= Number(t) : value >= Number(t));
    if (isSet(critical) && over(critical)) return 'critical';
    if (isSet(warning) && over(warning)) return 'warning';
    return 'ok';
}

/** JSON-ish input (attribute or payload) → value; anything unreadable → fallback. */
export function parseJson(input, fallback) {
    if (typeof input !== 'string') return input ?? fallback;
    try {
        return JSON.parse(input) ?? fallback;
    } catch {
        return fallback;
    }
}

/** A payload that looks like JSON is JSON, everything else stays the text it is. */
export const payloadValue = raw => (typeof raw === 'string' && /^\s*[[{]/.test(raw) ? parseJson(raw, raw) : raw);

export const asList = input => {
    const list = parseJson(input, []);
    return Array.isArray(list) ? list.filter(i => i && typeof i === 'object') : [];
};

const at = (data, path) => String(path).split('.').reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), data);

/**
 * `{value} devices`, `{cpu.load:1} %` — a path into the payload, `:n` fixes the decimals.
 * `{value}` is the payload itself when it is not an object. A missing field is an en dash.
 */
export function fillTemplate(template, data) {
    return String(template || '').replace(/\{([\w.-]+)(?::(\d))?\}/g, (_, path, digits) => {
        let raw = data !== null && typeof data === 'object' ? at(data, path) : (path === 'value' ? data : undefined);
        if (digits !== undefined && typeof raw === 'string' && raw.trim() !== '' && !Number.isNaN(Number(raw))) raw = Number(raw);
        if (raw === undefined || raw === null || raw === '') return '–';
        return typeof raw === 'number' ? formatNumber(raw, digits === undefined ? {} : {digits: Number(digits)}) : String(raw);
    });
}

/** Only web addresses and paths: an attribute can be set over MQTT, a script URL must not get through. */
export function safeHref(href) {
    const h = String(href || '').trim();
    return /^(https?:\/\/|\/(?!\/)|#)/i.test(h) ? h : '';
}

export function openHref(href) {
    const h = safeHref(href);
    if (!h || window.feezal?.isEditor) return;
    window.open(h, '_blank', 'noopener');
}

/**
 * What is picked right now, for all elements of the page: a stream {trace: [node ids], kind, value} from a list, or a kind
 * alone from the legend. The map shows it, the lists mark their row. Picking the same thing again, or Escape, ends it.
 */
export const pick = {
    now: null,
    set(next) {
        this.now = next && next.key !== this.now?.key ? next : null;
        window.dispatchEvent(new CustomEvent('feezal-hud-pick'));
    },
    /** new readings of the list that picked it: the stream's new size and way, or it is gone */
    renew(owner, row) {
        if (this.now?.owner !== owner) return;
        this.now = row ? {...this.now, value: row.value, kind: row.series, trace: row.trace} : null;
        window.dispatchEvent(new CustomEvent('feezal-hud-pick'));
    },
};
window.addEventListener('keydown', e => { if (e.key === 'Escape' && pick.now) pick.set(null); });

/** Draws an element again when something else is picked. */
export class PickController {
    constructor(host) {
        this.host = host;
        this.draw = () => host.requestUpdate();
        host.addController(this);
    }

    hostConnected() { window.addEventListener('feezal-hud-pick', this.draw); }

    hostDisconnected() {
        window.removeEventListener('feezal-hud-pick', this.draw);
        // what a removed list or legend picked could never be ended there; being moved in the page is no removal
        queueMicrotask(() => { if (!this.host.isConnected && pick.now?.owner === this.host) pick.set(null); });
    }
}

/** 16×16 state glyph: shape AND colour, so it also reads without colour vision; screen readers get the word. */
export function stateGlyph(state) {
    const inner = {
        ok: svg`<circle cx="8" cy="8" r="7"/><path class="m" d="M4.6 8.3l2.3 2.3 4.5-5"/>`,
        warning: svg`<path d="M8 1l7 13H1z"/><path class="m" d="M8 5.6v4.2M8 11.4v1.4"/>`,
        critical: svg`<path d="M5 1h6l4 4v6l-4 4H5l-4-4V5z"/><path class="m" d="M5.3 5.3l5.4 5.4M10.7 5.3l-5.4 5.4"/>`,
        off: svg`<circle class="o" cx="8" cy="8" r="6"/>`,
        unknown: svg`<circle class="o" cx="8" cy="8" r="6"/><path class="q" d="M6.2 6.3c0-2.4 3.6-2.3 3.6 0 0 1.5-1.8 1.4-1.8 2.9M8 11v1.2"/>`,
    };
    return html`<svg class="glyph ${state}" viewBox="0 0 16 16" role="img" aria-label="${state}">${inner[state] || inner.unknown}</svg>`;
}

/** On the editor's canvas an element without a topic shows an example; never in the viewer, never in the page's HTML. */
export const isExample = host => Boolean(window.feezal?.isEditor) && !host.subscribe;

/** On the canvas only: why an element with a topic is still empty. */
export function emptyHint(host, expected) {
    if (!window.feezal?.isEditor) return '';
    return html`<div class="hint">${host._received ? `nothing to draw in the last message of ${host.subscribe} — expected: ${expected}` : `no message yet: ${host.subscribe}`}</div>`;
}

/**
 * The availability attributes with help that says what they do here. `message-property-availability` has no default of its
 * own: without it the path of the values is used, for all families alike.
 */
export function hudAvailability() {
    const texts = {
        'subscribe-availability': 'Topic that says whether the source of the values is alive. While it is not, the element fades; a Stat with format age turns red instead.',
        'message-property-availability': 'Path to the word in the availability message. Empty: the same path as message-property. So if message-property is e.g. payload.val and the availability topic carries a plain word, write payload here, or the element never notices that its source is gone.',
    };
    return availabilityAttributes({section: 'Availability'}).map(a => {
        const {default: value, ...rest} = {...a, help: texts[a.name] || a.help};
        return a.name === 'message-property-availability' ? rest : {...rest, ...(value === undefined ? {} : {default: value})};
    });
}

/** Style-inspector entries every element of the family offers. */
export const hudStyleEntries = [
    {property: '--feezal-hud-color', type: 'color', default: 'var(--primary-color)', help: 'Accent of the HUD elements: lines, arcs, healthy nodes.'},
    {property: '--feezal-hud-ok-color', type: 'color', default: 'var(--success-color)', help: 'State colour: ok.'},
    {property: '--feezal-hud-warn-color', type: 'color', default: 'var(--warning-color)', help: 'State colour: warning.'},
    {property: '--feezal-hud-error-color', type: 'color', default: 'var(--error-color)', help: 'State colour: critical.'},
    {property: '--feezal-hud-glow', default: '10px', help: 'Glow radius of accents and alarms; 0px switches it off.'},
];

/*
 * The colour variables are read with a fallback instead of being set on :host, so a theme or a
 * view can set --feezal-hud-* once for all elements below it.
 */
export const hudStyles = css`
    :host {
        --_c: var(--feezal-hud-color, var(--primary-color));
        --_ok: var(--feezal-hud-ok-color, var(--success-color));
        --_warning: var(--feezal-hud-warn-color, var(--warning-color));
        --_critical: var(--feezal-hud-error-color, var(--error-color));
        --_ink: var(--primary-text-color);
        --_ink2: var(--secondary-text-color);
        --_line: var(--divider-color);
        --_bg: var(--primary-background-color);
        --_glow: var(--feezal-hud-glow, 10px);
        /* empty without a font of the theme: as a font-family that means inherited, inside the font shorthand it would void all of it */
        --_display: var(--feezal-hud-font-display);
        display: block;
        color: var(--_ink);
        font-size: 16px;
        line-height: 1.3;
        font-variant-numeric: tabular-nums;
    }
    :host([unavailable]) { opacity: 0.35; filter: grayscale(1); }
    .hint { font: 13px/1.3 sans-serif; color: var(--_ink2); white-space: normal; overflow-wrap: anywhere; }
    .glyph { width: 1em; height: 1em; flex: none; display: inline-block; vertical-align: -0.12em; fill: currentColor; }
    .glyph .m { fill: none; stroke: var(--_bg); stroke-width: 1.9; }
    .glyph .o { fill: none; stroke: currentColor; stroke-width: 1.6; }
    .glyph .q { fill: none; stroke: currentColor; stroke-width: 1.5; }
    .ok { color: var(--_ok); }
    .warning { color: var(--_warning); }
    .critical { color: var(--_critical); }
    .off, .unknown { color: var(--_ink2); }
    a, [data-href] { color: inherit; text-decoration: none; cursor: pointer; }
    a:hover { color: var(--_c); }
    a:focus-visible, [tabindex]:focus-visible { outline: 2px solid var(--_c); outline-offset: 2px; }
    @media (prefers-reduced-motion: reduce) {
        * { animation: none !important; transition: none !important; }
    }
`;
