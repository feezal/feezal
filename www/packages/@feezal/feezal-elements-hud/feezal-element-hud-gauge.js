import {FeezalElement, feezalBaseStyles, html, css} from '@feezal/feezal-element';
import {svg} from 'lit';
import {formatNumber} from '@feezal/feezal-element/feezal-locale.js';
import {thresholdState, toNumber, decimals, numberProperty, isExample, hudAvailability, hudStyles, hudStyleEntries} from './hud-shared.js';
import {ValueTopic} from './hud-topics.js';

const START = 0.75 * Math.PI;
const SWEEP = 1.5 * Math.PI;
const R = 42;
const arc = (from, to) => {
    const p = a => `${(52 + R * Math.cos(a)).toFixed(2)} ${(52 + R * Math.sin(a)).toFixed(2)}`;
    return `M${p(from)}A${R} ${R} 0 ${to - from > Math.PI ? 1 : 0} 1 ${p(to)}`;
};

/** feezal-element-hud-gauge — a three-quarter arc with the reading in the middle. */
class FeezalElementHudGauge extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'Gauge', category: 'HUD', color: '#0f5b78', icon: 'speed'},
            description: 'Arc gauge with warning and critical thresholds.',
            attributes: [
                {name: 'subscribe', type: 'mqttTopic', help: 'Topic of the numeric value.'},
                {name: 'message-property', type: 'string', default: 'payload', help: 'Dot-notation path to the value within the MQTT message. Default: payload'},
                {name: 'label', type: 'string', help: 'Text below the arc.'},
                {name: 'unit', type: 'string', default: '%', help: 'Unit after the number.'},
                {name: 'digits', type: 'number', default: 0, help: 'Decimals.'},
                {name: 'min', type: 'number', default: 0, help: 'Value at the start of the arc.'},
                {name: 'max', type: 'number', default: 100, help: 'Value at the end of the arc.'},
                {name: 'warning', type: 'number', help: 'From this value on: warning colour.'},
                {name: 'critical', type: 'number', help: 'From this value on: critical colour. Lower than warning: low values are the bad ones.'},
                ...hudAvailability(),
            ],
            styles: ['top', 'left', 'width', 'height', 'font-size', ...hudStyleEntries],
            restrict: {minWidth: 48, minHeight: 48},
            defaultStyle: {width: '104px', height: '116px'},
        };
    }

    static properties = {
        label: {type: String, reflect: true},
        unit: {type: String, reflect: true},
        digits: numberProperty(),
        min: numberProperty(),
        max: numberProperty(),
        warning: numberProperty(),
        critical: numberProperty(),
        _value: {state: true},
    };

    static styles = [feezalBaseStyles, hudStyles, css`
        :host { display: flex; flex-direction: column; align-items: center; font-size: 15px; }
        svg { flex: 1; min-height: 0; width: 100%; display: block; overflow: visible; }
        path { fill: none; stroke-width: 7; }
        .track { stroke: var(--_line); }
        .value { stroke: currentColor; filter: drop-shadow(0 0 calc(var(--_glow) / 2) currentColor); transition: stroke 0.4s; }
        .ok { color: var(--_c); }
        text { fill: var(--_ink); font-family: var(--_display); font-size: 25px; font-weight: 600; line-height: normal; font-variant-numeric: normal; text-anchor: middle; }
        tspan { fill: var(--_ink2); font-size: 0.56em; }
        .label { color: var(--_ink2); white-space: nowrap; }
    `];

    constructor() {
        super();
        this.label = '';
        this.unit = '%';
        this.digits = 0;
        this.min = 0;
        this.max = 100;
        this.warning = undefined;
        this.critical = undefined;
        this._value = undefined;
        new ValueTopic(this, value => {
            const v = toNumber(typeof value === 'boolean' ? Number(value) : value);
            this._value = Number.isNaN(v) ? undefined : v;
        }, () => { this._value = undefined; });
    }

    render() {
        const v = this._value ?? (isExample(this) ? 62 : undefined);
        const min = this.min ?? 0;
        const max = this.max ?? 100;
        const label = this.label || (isExample(this) ? 'Gauge' : '');
        const known = v !== undefined;
        const state = known ? thresholdState(v, this.warning, this.critical) : 'unknown';
        const share = known ? Math.min(1, Math.max(0, (v - min) / ((max - min) || 1))) : 0;
        const text = known ? formatNumber(v, {digits: decimals(this.digits)}) : '–';
        // digits are about 14 wide, the unit's letters up to 11: what does not fit between the ends of the arc gets smaller
        const wide = text.length * 14 + (this.unit ? this.unit.length * 11 + 6 : 0);
        const shrink = wide > 84 ? `font-size: ${(25 * 84 / wide).toFixed(1)}px` : '';
        return html`<svg class="${state}" viewBox="0 0 104 90" role="img" aria-label="${`${label} ${text} ${this.unit || ''}`.trim()}">
                <path class="track" d="${arc(START, START + SWEEP)}"></path>
                ${share > 0.004 ? svg`<path class="value" d="${arc(START, START + SWEEP * share)}"></path>` : ''}
                <text x="52" y="60" style="${shrink}">${text}${this.unit ? svg`<tspan> ${this.unit}</tspan>` : ''}</text>
            </svg>${label ? html`<div class="label">${label}</div>` : ''}`;
    }
}

customElements.define('feezal-element-hud-gauge', FeezalElementHudGauge);
export {FeezalElementHudGauge};
