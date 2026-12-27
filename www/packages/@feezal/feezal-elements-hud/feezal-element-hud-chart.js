import {FeezalElement, feezalBaseStyles, html, css} from '@feezal/feezal-element';
import {svg} from 'lit';
import {currentLocale, formatNumber} from '@feezal/feezal-element/feezal-locale.js';
import {parseJson, asList, toNumber, toTime, decimals, numberProperty, isExample, emptyHint, hudAvailability, hudStyles, hudStyleEntries} from './hud-shared.js';
import {ValueTopic} from './hud-topics.js';
import * as example from './hud-examples.js';

const EXPECTED = '{"series": [{"name": "down", "points": [[1750000000000, 5], [1750000600000, 7]]}]}';

/** A payload → at most two series with at least two points each, in the order of time. */
function readSeries(data) {
    return asList(Array.isArray(data) ? [{name: '', points: data}] : data?.series).slice(0, 2).map(s => ({
        name: String(s.name ?? ''),
        points: (Array.isArray(s.points) ? s.points : []).filter(Array.isArray)
            .map(([t, v]) => [toTime(t), toNumber(v)])
            .filter(([t, v]) => Number.isFinite(t) && !Number.isNaN(v))
            .sort((a, b) => a[0] - b[0]),
    })).filter(s => s.points.length > 1);
}

/** The next round number whose half is round enough for the middle grid line. */
function niceMax(v) {
    if (!(v > 0)) return 1;
    const p = 10 ** Math.floor(Math.log10(v));
    return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map(f => f * p).find(n => n >= v * 0.999);
}

/** Time ticks on round local times: at most `max` of them. */
export function timeTicks(from, to, max) {
    const MIN = 60000;
    const step = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080].map(m => m * MIN).find(s => (to - from) / s <= max) || 30240 * MIN;
    const offset = new Date(from).getTimezoneOffset() * MIN;
    const ticks = [];
    for (let t = Math.ceil((from - offset) / step) * step + offset; t <= to; t += step) ticks.push(t);
    return ticks;
}

/**
 * feezal-element-hud-chart — history that is there when the page opens.
 *
 * Payload: {series: [{name, points: [[ms, value], …]}]} with the whole window in one retained
 * message; whoever publishes it owns the history. At most two series: up to there the line ends
 * can carry the values and no legend is needed.
 */
class FeezalElementHudChart extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'History Chart', category: 'HUD', color: '#0f5b78', icon: 'show_chart'},
            description: 'Line chart of a history that arrives as one JSON message, so it is complete as soon as the page opens.',
            attributes: [
                {name: 'subscribe', type: 'mqttTopic', help: 'Topic with JSON {series: [{name, points: [[time, value], …]}]}, the whole history in one message, best retained. time: ms, s or an ISO date. The first two series are drawn.'},
                {name: 'message-property', type: 'string', default: 'payload', help: 'Dot-notation path to the data within the MQTT message. Default: payload'},
                {name: 'label', type: 'string', help: 'Small text above a compact chart (a full one names its lines).'},
                {name: 'compact', type: 'boolean', default: false, help: 'Only the line, without axes: a sparkline.'},
                {name: 'unit', type: 'string', help: 'Unit, shown when pointing at the lines.'},
                {name: 'digits', type: 'number', default: 0, help: 'Decimals of the values.'},
                {name: 'max', type: 'number', help: 'Fixed top of the axis. Empty: from the data. The axis starts at 0, or below when there are negative values.'},
                ...hudAvailability(),
            ],
            styles: ['top', 'left', 'width', 'height', 'font-size', ...hudStyleEntries,
                {property: '--feezal-hud-series-1', type: 'color', default: 'var(--primary-color)', help: 'Colour of the first series.'},
                {property: '--feezal-hud-series-2', type: 'color', default: 'var(--accent-color)', help: 'Colour of the second series.'}],
            restrict: {minWidth: 60, minHeight: 20},
            defaultStyle: {width: '600px', height: '180px'},
        };
    }

    static properties = {
        label: {type: String, reflect: true},
        compact: {type: Boolean, reflect: true},
        unit: {type: String, reflect: true},
        digits: numberProperty(),
        max: numberProperty(),
        _series: {state: true},
        _size: {state: true},
        _hover: {state: true},
    };

    static styles = [feezalBaseStyles, hudStyles, css`
        :host { --_s1: var(--feezal-hud-series-1, var(--primary-color)); --_s2: var(--feezal-hud-series-2, var(--accent-color)); font-size: 15px; position: relative; }
        svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
        text { fill: var(--_ink2); font-size: 15px; }
        .grid { stroke: var(--_line); stroke-opacity: 0.55; }
        .line { fill: none; stroke-width: 2; stroke-linejoin: round; }
        .s0 { stroke: var(--_s1); } .s1 { stroke: var(--_s2); }
        .area { stroke: none; fill: var(--_s1); fill-opacity: 0.14; }
        .end { stroke: var(--_bg); stroke-width: 2; } .end.s0 { fill: var(--_s1); } .end.s1 { fill: var(--_s2); }
        .now { fill: var(--_ink); font-family: var(--_display); font-size: 20px; font-weight: 600; line-height: normal; font-variant-numeric: normal; }
        .who { font-family: inherit; font-weight: 500; font-size: 15px; fill: var(--_ink2); }
        .label { position: absolute; left: 0; top: 0; font-size: 14px; line-height: 17px; color: var(--_ink2); white-space: nowrap; }
        .cross { stroke: var(--_ink2); stroke-opacity: 0.7; }
        .tip { position: absolute; top: 4px; background: var(--_bg); border: 1px solid var(--_line); padding: 4px 9px; pointer-events: none; white-space: nowrap; color: var(--_ink); }
        .key { display: inline-block; width: 10px; height: 3px; vertical-align: middle; margin: 0 5px 0 10px; }
        .key.s0 { background: var(--_s1); } .key.s1 { background: var(--_s2); }
    `];

    constructor() {
        super();
        this.label = '';
        this.compact = false;
        this.unit = '';
        this.digits = 0;
        this.max = undefined;
        this._series = null;
        this._size = null;
        this._hover = null;
        new ValueTopic(this, value => { this._series = readSeries(parseJson(value, {})); }, () => { this._series = null; });
    }

    connectedCallback() {
        super.connectedCallback();
        this._ro = new ResizeObserver(() => { this._size = {w: this.clientWidth, h: this.clientHeight}; });
        this._ro.observe(this);
    }

    disconnectedCallback() {
        this._ro?.disconnect();
        super.disconnectedCallback();
    }

    get _drawn() {
        return this._series || (isExample(this) ? readSeries(example.chart(this.compact)) : []);
    }

    _scale(series) {
        const {w, h} = this._size;
        // the names at the line ends give way in a narrow chart
        const pad = this.compact ? {l: 0, r: 0, t: this.label ? 19 : 2, b: 0} : {l: 40, r: Math.min(112, w * 0.4), t: 10, b: 24};
        const from = Math.min(...series.map(s => s.points[0][0]));
        const to = Math.max(...series.map(s => s.points.at(-1)[0]));
        let [low, peak] = [0, 0];
        for (const s of series) for (const p of s.points) { low = Math.min(low, p[1]); peak = Math.max(peak, p[1]); }
        const max = Number(this.max) > 0 ? Number(this.max) : (low < 0 && peak === 0 ? 0 : niceMax(peak));
        // the axis starts at 0, and below it only when there are values below it
        const min = low < 0 ? -niceMax(-low) : 0;
        return {
            w, h, pad, from, to, min, max,
            x: t => pad.l + Math.max(1, w - pad.l - pad.r) * (t - from) / ((to - from) || 1),
            y: v => pad.t + Math.max(1, h - pad.t - pad.b) * (1 - Math.min(1, Math.max(0, (v - min) / (max - min)))),
        };
    }

    _move(e) {
        const series = this._drawn;
        if (!this._size || !series.length || this.compact) return;
        const c = this._scale(series);
        const x = e.clientX - this.getBoundingClientRect().left;
        const t = c.from + (x - c.pad.l) / (c.w - c.pad.l - c.pad.r) * (c.to - c.from);
        this._hover = t < c.from || t > c.to ? null : t;
    }

    _clock(t, long) {
        return new Intl.DateTimeFormat(currentLocale(), long ? {day: '2-digit', month: '2-digit'} : {hour: '2-digit', minute: '2-digit'}).format(t);
    }

    render() {
        const series = this._drawn;
        if (!series.length) return this.subscribe ? emptyHint(this, EXPECTED) : '';
        if (!this._size?.w) return '';
        const c = this._scale(series);
        const fmt = v => formatNumber(v, {digits: decimals(this.digits)});
        const path = pts => pts.map((p, i) => `${i ? 'L' : 'M'}${c.x(p[0]).toFixed(1)} ${c.y(p[1]).toFixed(1)}`).join('');
        const lines = series.map((s, i) => svg`<path class="line s${i}" d="${path(s.points)}"></path>`);
        const first = series[0].points;
        const area = svg`<path class="area" d="${path(first)}L${c.x(first.at(-1)[0])} ${c.y(0)}L${c.x(first[0][0])} ${c.y(0)}Z"></path>`;
        if (this.compact) return html`${this.label ? html`<div class="label">${this.label}</div>` : ''}<svg aria-hidden="true">${area}${lines}</svg>`;

        const right = c.w - c.pad.r;
        const long = c.to - c.from > 36 * 3600000;
        const ends = series.map(s => c.y(s.points.at(-1)[1]));
        // two labels at the line ends: keep them apart, whichever is on top
        const label = [...ends];
        if (ends.length === 2 && Math.abs(ends[0] - ends[1]) < 26) {
            const up = ends[0] <= ends[1] ? 0 : 1;
            const low = Math.min(c.h - c.pad.b, Math.max(ends[up] + 13, c.pad.t + 26));
            label[up] = low - 26;
            label[1 - up] = low;
        }
        const nearest = (pts, t) => pts.reduce((a, b) => (Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a));
        const hover = this._hover === null ? null : nearest(first, this._hover)[0];
        const tipLeft = hover === null ? 0 : Math.max(0, Math.min(c.x(hover) + 12, c.w - 230));
        return html`<svg role="img" aria-label="${series.map(s => `${s.name} ${fmt(s.points.at(-1)[1])} ${this.unit || ''}`).join(', ')}"
                @pointermove="${this._move}" @pointerleave="${() => { this._hover = null; }}">
            <rect width="100%" height="100%" fill="transparent"></rect>
            ${(c.min < 0 ? [c.min, 0, c.max].filter((v, i, all) => all.indexOf(v) === i) : [0, c.max / 2, c.max]).map(v => svg`<line class="grid" x1="${c.pad.l}" x2="${right}" y1="${c.y(v)}" y2="${c.y(v)}"></line>
                <text x="${c.pad.l - 8}" y="${c.y(v) + 5}" text-anchor="end">${formatNumber(v)}</text>`)}
            ${timeTicks(c.from, c.to, Math.max(2, Math.floor((right - c.pad.l) / 110))).map(t => svg`<text x="${c.x(t)}" y="${c.h - 5}" text-anchor="middle">${this._clock(t, long)}</text>`)}
            ${area}${lines}
            ${series.map((s, i) => svg`<circle class="end s${i}" cx="${right}" cy="${ends[i]}" r="4.5"></circle>
                <text class="now" x="${right + 12}" y="${label[i] + 7}">${fmt(s.points.at(-1)[1])}<tspan class="who" dx="7">${s.name}</tspan></text>`)}
            ${hover === null ? '' : svg`<line class="cross" x1="${c.x(hover)}" x2="${c.x(hover)}" y1="${c.pad.t}" y2="${c.h - c.pad.b}"></line>`}
        </svg>
        ${hover === null ? '' : html`<div class="tip" style="left: ${tipLeft}px">${this._clock(hover)}${series.map((s, i) => html`<i class="key s${i}"></i>${s.name} ${fmt(nearest(s.points, hover)[1])}`)} ${this.unit}</div>`}`;
    }
}

customElements.define('feezal-element-hud-chart', FeezalElementHudChart);
export {FeezalElementHudChart};
