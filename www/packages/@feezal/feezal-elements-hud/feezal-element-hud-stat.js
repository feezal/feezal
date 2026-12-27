import {FeezalElement, feezalBaseStyles, html, css} from '@feezal/feezal-element';
import {currentLocale, formatNumber} from '@feezal/feezal-element/feezal-locale.js';
import {thresholdState, toNumber, toTime, isSet, decimals, numberProperty, stateGlyph, safeHref, isExample, hudAvailability, hudStyles, hudStyleEntries}
    from './hud-shared.js';
import {ValueTopic} from './hud-topics.js';

/**
 * feezal-element-hud-stat — one number with a label and a state glyph.
 *
 * `format="age"` reads a timestamp (ms, s or ISO) and shows how long ago that was, counting on
 * without new messages: with thresholds it is the "is this data still alive?" light of a page.
 */
class FeezalElementHudStat extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'Stat', category: 'HUD', color: '#0f5b78', icon: 'pin'},
            description: 'A number with a label and a state glyph; as an age it shows whether data is still arriving.',
            attributes: [
                {name: 'subscribe', type: 'mqttTopic', help: 'Topic of the value.'},
                {name: 'message-property', type: 'string', default: 'payload', help: 'Dot-notation path to the value within the MQTT message. Default: payload'},
                {name: 'label', type: 'string', help: 'Text after the number.'},
                {name: 'unit', type: 'string', help: 'Unit behind the number.'},
                {name: 'stacked', type: 'boolean', default: false, help: 'The label below the number.'},
                {name: 'format', type: 'select', options: ['number', 'age'], default: 'number', help: 'number: the value itself. age: the time since the timestamp in the value (ms, s or ISO).'},
                {name: 'digits', type: 'number', default: 0, help: 'Decimals of a number.'},
                {name: 'warning', type: 'number', help: 'From this value on: warning. For an age in seconds.'},
                {name: 'critical', type: 'number', help: 'From this value on: critical. For an age in seconds. Lower than warning: low values are the bad ones.'},
                {name: 'href', type: 'string', help: 'Web address (https://… or a path like /page) to open in a new tab.'},
                ...hudAvailability(),
            ],
            styles: ['top', 'left', 'width', 'height', 'font-size', 'text-align', ...hudStyleEntries],
            defaultStyle: {width: '180px', height: '32px'},
        };
    }

    static properties = {
        label: {type: String, reflect: true},
        unit: {type: String, reflect: true},
        stacked: {type: Boolean, reflect: true},
        format: {type: String, reflect: true},
        digits: numberProperty(),
        warning: numberProperty(),
        critical: numberProperty(),
        href: {type: String, reflect: true},
        _value: {state: true},
        _now: {state: true},
    };

    static styles = [feezalBaseStyles, hudStyles, css`
        :host { font-size: 19px; white-space: nowrap; }
        /* an age is the light that says so: it turns red instead of fading */
        :host([unavailable][format='age']) { opacity: 1; filter: none; }
        .row { display: inline-flex; align-items: center; gap: 0.38em; height: 100%; }
        b { font-family: var(--_display); font-size: 1.2em; font-weight: 600; line-height: 1; font-variant-numeric: normal; color: var(--_ink); }
        .label { color: var(--_ink); }
        .quiet { color: var(--_ink2); }
        :host([stacked]) .row { display: grid; grid-template-columns: auto 1fr; gap: 0 0.3em; height: auto; justify-content: start; }
        :host([stacked]) .label { grid-column: 1 / -1; grid-row: 2; font-size: 0.75em; color: var(--_ink2); }
    `];

    constructor() {
        super();
        this.label = '';
        this.unit = '';
        this.stacked = false;
        this.format = 'number';
        this.digits = 0;
        this.warning = undefined;
        this.critical = undefined;
        this.href = '';
        this._value = undefined;
        this._now = Date.now();
        new ValueTopic(this, value => { this._value = value; }, () => { this._value = undefined; });
    }

    connectedCallback() {
        super.connectedCallback();
        this._timer = setInterval(() => { if (this.format === 'age') this._now = Date.now(); }, 1000);
    }

    disconnectedCallback() {
        clearInterval(this._timer);
        super.disconnectedCallback();
    }

    /** Seconds since the timestamp, null without one, Infinity for 0: it never happened. */
    get age() {
        const v = this._value ?? (isExample(this) ? Date.now() - 180000 : undefined);
        if (v === undefined || v === null || v === '') return null;
        if (Number(v) === 0) return Infinity;
        const ms = toTime(v);
        return Number.isNaN(ms) ? null : Math.max(0, (this._now - ms) / 1000);
    }

    _ageText(s) {
        const [value, unit] = s < 90 ? [s, 'second'] : s < 5400 ? [s / 60, 'minute'] : s < 129600 ? [s / 3600, 'hour'] : [s / 86400, 'day'];
        return new Intl.NumberFormat(currentLocale(), {style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: 0}).format(value);
    }

    render() {
        const isAge = this.format === 'age';
        const value = this._value ?? (isExample(this) ? 42 : undefined);
        const number = isAge ? this.age : toNumber(typeof value === 'boolean' ? Number(value) : value);
        const label = this.label || (isExample(this) ? 'Stat' : '');
        const known = number !== null && !Number.isNaN(number);
        const watched = isSet(this.warning) || isSet(this.critical);
        const lost = isAge && this._available === false;
        const state = lost ? 'critical' : known ? thresholdState(number, this.warning, this.critical) : 'unknown';
        const text = known && number !== Infinity ? (isAge ? this._ageText(number) : formatNumber(number, {digits: decimals(this.digits)})) : '–';
        const body = html`${watched || lost ? stateGlyph(state) : ''}<b>${text}${known && this.unit ? ` ${this.unit}` : ''}</b><span class="label ${watched && state === 'ok' ? 'quiet' : ''}">${label}</span>`;
        const href = safeHref(this.href);
        return href
            ? html`<a class="row ${state}" href="${href}" target="_blank" rel="noopener">${body}</a>`
            : html`<span class="row ${state}">${body}</span>`;
    }
}

customElements.define('feezal-element-hud-stat', FeezalElementHudStat);
export {FeezalElementHudStat};
