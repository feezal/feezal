import {FeezalElement, feezalBaseStyles, html, css} from '@feezal/feezal-element';
import {nothing} from 'lit';
import {formatNumber} from '@feezal/feezal-element/feezal-locale.js';
import {toState, toNumber, decimals, numberProperty, parseJson, asList, fillTemplate, pick, PickController, isExample, emptyHint, hudAvailability,
    hudStyles, hudStyleEntries} from './hud-shared.js';
import {ValueTopic} from './hud-topics.js';
import * as example from './hud-examples.js';

/** the way of a stream over the map, when the row has one */
const way = row => (Array.isArray(row.trace) && row.trace.length > 1 ? row.trace : null);

const EXPECTED = '[{"name": "nas", "value": 42}]';

/**
 * feezal-element-hud-bars — several readings as bars: how full, or who is the largest.
 *
 * Payload: an array, or {items: […]}, of {name, value, unit?, state?, series?, trace?}
 * state colours the bar when it is warning or critical; series 2 takes the second series colour.
 * note: text between bar and value, with {fields} of the row, e.g. {used:1} / {total:1} TB.
 * A value of null is a row without a reading, shown as a dash.
 * trace: [node ids] makes the row a button: the network map on the same page then shows this stream alone.
 */
class FeezalElementHudBars extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'Bar List', category: 'HUD', color: '#0f5b78', icon: 'bar_chart'},
            description: 'Names with a value and a bar each, from one JSON message: fill levels, or the largest of something.',
            attributes: [
                {name: 'subscribe', type: 'mqttTopic', help: 'Topic with a JSON array, one object per row: {name, value, unit, state, series, trace}. state (ok, warning, critical) colours the bar; series 2 takes the second colour; trace, a list of node ids, makes the row a button that shows this stream alone on the network map.'},
                {name: 'message-property', type: 'string', default: 'payload', help: 'Dot-notation path to the list within the MQTT message. Default: payload'},
                {name: 'max', type: 'number', help: 'Value of a full bar. Empty: the largest value in the list.'},
                {name: 'max-items', type: 'number', help: 'Show at most this many rows.'},
                {name: 'digits', type: 'number', default: 0, help: 'Decimals of the values.'},
                {name: 'note', type: 'string', help: 'Text next to the value. {field} is filled from the row, {field:1} with one decimal, e.g. {used:1} / {total:1} TB.'},
                {name: 'stacked', type: 'boolean', default: false, help: 'The bar below the name, over the whole width.'},
                {name: 'empty-text', type: 'string', help: 'Text shown when the list is empty.'},
                ...hudAvailability(),
            ],
            styles: ['top', 'left', 'width', 'height', 'font-size', ...hudStyleEntries,
                {property: '--feezal-hud-series-2', type: 'color', default: 'var(--accent-color)', help: 'Colour of the second series.'}],
            defaultStyle: {width: '340px', height: '180px'},
        };
    }

    static properties = {
        max: numberProperty(),
        maxItems: numberProperty('max-items'),
        digits: numberProperty(),
        stacked: {type: Boolean, reflect: true},
        note: {type: String, reflect: true},
        emptyText: {type: String, reflect: true, attribute: 'empty-text'},
        _items: {state: true},
    };

    static styles = [feezalBaseStyles, hudStyles, css`
        ul { list-style: none; margin: 0; padding: 0; height: 100%; display: flex; flex-direction: column; justify-content: space-between; }
        :host([stacked]) ul { justify-content: flex-start; gap: 0.5em; }
        li { display: grid; grid-template-columns: minmax(0, 6.6em) 1fr var(--_values, 3.1em); gap: 0 10px; align-items: center; line-height: 1.1; white-space: nowrap; }
        :host([stacked]) li { grid-template-columns: minmax(0, 1fr) auto; }
        .note { color: var(--_ink2); text-align: right; }
        /* note="" is on every element, Lit writes it */
        :host([note]) li { gap: 0 8px; }
        :host([note]:not([note=""]):not([stacked])) li { grid-template-columns: minmax(0, 8.2em) 1fr 6.4em var(--_values, 3.1em); }
        :host([note][stacked]) li { grid-template-columns: minmax(0, 1fr) auto auto; }
        :host([note][stacked]) .bar { grid-column: 1 / 4; }
        /* a list with notes fills its box: the room goes between the rows */
        :host([note][stacked]:not([note=""])) ul { justify-content: space-between; gap: 0; }
        :host([stacked]) .bar { grid-row: 2; grid-column: 1 / 3; height: 5px; margin-top: 3px; }
        .name { overflow: hidden; text-overflow: ellipsis; }
        .bar { height: 8px; background: color-mix(in srgb, var(--_c) 14%, var(--_bg)); }
        .bar i { display: block; height: 100%; background: var(--_c); }
        .two i { background: var(--feezal-hud-series-2, var(--accent-color)); }
        .warning i { background: var(--_warning); } .critical i { background: var(--_critical); }
        b { font-family: var(--_display); font-size: 1em; font-weight: 600; line-height: 1.1; font-variant-numeric: normal; text-align: right; color: var(--_ink); }
        .empty { color: var(--_ink2); }
        [role=button] { cursor: pointer; }
        [role=button]:hover .name, .picked .name { color: var(--_c); }
        .picked { outline: 1px solid var(--_c); outline-offset: 3px; }
    `];

    constructor() {
        super();
        this.max = undefined;
        this.maxItems = undefined;
        this.digits = 0;
        this.stacked = false;
        this.note = '';
        this.emptyText = '';
        this._items = null;
        new PickController(this);
        new ValueTopic(this, value => {
            const data = parseJson(value, []);
            this._items = asList(Array.isArray(data) ? data : data?.items);
            pick.renew(this, this._items.find(i => `stream ${i.name}` === pick.now?.key && way(i)));
        }, () => { this._items = null; });
    }

    render() {
        const rows = this._items || (isExample(this) ? example.bars : null);
        if (!rows) return this.subscribe ? emptyHint(this, EXPECTED) : '';
        const items = (this.maxItems > 0 ? rows.slice(0, this.maxItems) : rows).map(i => ({...i, value: toNumber(i.value)}));
        if (!items.length) return this.emptyText ? html`<div class="empty">${this.emptyText}</div>` : emptyHint(this, EXPECTED);
        const known = v => !Number.isNaN(v);
        const top = this.max > 0 ? this.max : Math.max(...items.map(i => (known(i.value) ? i.value : 0)), Number.MIN_VALUE);
        const text = v => (known(v.value) ? `${formatNumber(v.value, {digits: decimals(this.digits)})}${v.unit ? ` ${v.unit}` : ''}` : '–');
        // Every row is a grid of its own: the longest value sets the column, so that the bars stay equally long.
        const values = Math.max(3.1, Math.max(...items.map(i => text(i).length)) * 0.62);
        return html`<ul style="--_values: ${values.toFixed(2)}em">${items.map(i => {
            const share = known(i.value) ? Math.min(100, Math.max(0, i.value / top * 100)) : 0;
            const trace = way(i);
            const key = `stream ${i.name}`;
            const choose = () => pick.set({key, owner: this, trace, kind: i.series, value: i.value});
            return html`<li title="${i.name ?? ''}" class="${trace && pick.now?.key === key ? 'picked' : ''}" role="${trace ? 'button' : nothing}" tabindex="${trace ? 0 : nothing}"
                aria-pressed="${trace ? String(pick.now?.key === key) : nothing}" @click="${trace ? choose : nothing}"
                @keydown="${trace ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } } : nothing}"><span class="name">${i.name}</span>
                <span class="bar ${i.series === 2 ? 'two' : ''} ${i.state === undefined ? '' : toState(i.state)}"><i style="width: ${share.toFixed(1)}%"></i></span>
                ${this.note ? html`<span class="note">${fillTemplate(this.note, i)}</span>` : ''}<b>${text(i)}</b></li>`;
        })}</ul>`;
    }
}

customElements.define('feezal-element-hud-bars', FeezalElementHudBars);
export {FeezalElementHudBars};
