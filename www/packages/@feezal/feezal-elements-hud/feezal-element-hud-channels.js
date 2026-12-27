import {FeezalElement, feezalBaseStyles, html, css} from '@feezal/feezal-element';
import {svg} from 'lit';
import {formatNumber} from '@feezal/feezal-element/feezal-locale.js';
import {toState, toNumber, stateGlyph, parseJson, asList, isExample, emptyHint, hudAvailability, hudStyles, hudStyleEntries} from './hud-shared.js';
import {ValueTopic} from './hud-topics.js';
import * as example from './hud-examples.js';

const EXPECTED = '[{"name": "Zigbee", "value": 48}]';

/**
 * feezal-element-hud-channels — message brokers, radios, buses: how busy, and what is wrong.
 *
 * Payload: an array, or {items: […]}, of
 *   {name, detail?, value, unit?, history?: [numbers], counts?: [{icon, state, value, names?}], groups?: [{name, value}]}
 * groups: how the devices divide, in a line of its own below the row.
 * icon: battery draws a battery, everything else the glyph of the state. A count of 0 is quiet.
 */
class FeezalElementHudChannels extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'Channels', category: 'HUD', color: '#0f5b78', icon: 'settings_input_antenna'},
            description: 'One row per broker, radio or bus: messages per minute with a short history, devices out of reach, weak batteries.',
            attributes: [
                {name: 'subscribe', type: 'mqttTopic', help: 'Topic with a JSON array, one object per row: {name, detail, value, unit, history, counts, groups}. history: numbers for the small bars; counts: [{icon, state, value, names}], icon battery draws a battery, a value of 0 stays quiet; groups: [{name, value}] for a line below.'},
                {name: 'message-property', type: 'string', default: 'payload', help: 'Dot-notation path to the list within the MQTT message. Default: payload'},
                ...hudAvailability(),
            ],
            styles: ['top', 'left', 'width', 'height', 'font-size', ...hudStyleEntries],
            defaultStyle: {width: '340px', height: '210px'},
        };
    }

    static properties = {_items: {state: true}};

    static styles = [feezalBaseStyles, hudStyles, css`
        :host { font-size: 15px; }
        ul { list-style: none; margin: 0; padding: 0; height: 100%; display: grid; grid-auto-rows: 1fr; }
        ul.split { grid-auto-rows: auto; align-content: space-between; }
        ul.split li { padding-top: 3px; }
        li { display: grid; grid-template-columns: 7.5em minmax(0, 1fr) 3.4em; gap: 10px; align-items: center; border-top: 1px solid var(--_line); white-space: nowrap; min-height: 0; }
        li:first-child { border-top: 0; }
        li > div { min-width: 0; overflow: hidden; }
        b { display: block; font-family: var(--_display); font-size: 1.06em; font-weight: 600; line-height: 1.3; font-variant-numeric: normal; }
        small { font-size: 1em; color: var(--_ink2); }
        strong { font-family: var(--_display); font-size: 1.25em; font-weight: 600; line-height: 1.2; font-variant-numeric: normal; }
        .history { display: block; width: 100%; max-width: 150px; height: 22px; margin-top: 2px; fill: var(--_c); opacity: 0.75; }
        .counts { display: grid; gap: 4px; font-size: 1.1em; }
        .counts span { display: flex; align-items: center; gap: 0.35em; }
        .counts strong { color: var(--_ink); font-size: 1.05em; }
        .battery { width: 1em; height: 1em; fill: none; stroke: currentColor; stroke-width: 1.8; }
        .groups { grid-column: 1 / 4; display: flex; gap: 1em; margin-top: -4px; color: var(--_ink2); }
        .groups strong { font-size: 1.05em; color: var(--_ink); }
        .counts .none { color: var(--_ink2); } .counts .none strong { color: var(--_ink2); }
    `];

    constructor() {
        super();
        this._items = null;
        new ValueTopic(this, value => {
            const data = parseJson(value, []);
            this._items = asList(Array.isArray(data) ? data : data?.items);
        }, () => { this._items = null; });
    }

    _history(values) {
        const list = (Array.isArray(values) ? values : []).map(toNumber).filter(v => !Number.isNaN(v)).slice(-40);
        if (list.length < 2) return '';
        const max = Math.max(...list, 1);
        return html`<svg class="history" viewBox="0 0 160 22" preserveAspectRatio="none" aria-hidden="true">${list.map((v, i) => {
            const h = Math.max(1, v / max * 22);
            return svg`<rect x="${(40 - list.length + i) * 4}" y="${22 - h}" width="2.8" height="${h}"></rect>`;
        })}</svg>`;
    }

    _count(c) {
        const state = c.value > 0 ? toState(c.state) : 'none';
        const names = Array.isArray(c.names) ? c.names.join(', ') : '';
        const glyph = c.icon === 'battery'
            ? html`<svg class="battery" viewBox="0 0 16 16" aria-hidden="true"><rect x="1" y="4" width="12" height="8"></rect><path d="M15 6.5v3M4 6.5v3"></path></svg>`
            : stateGlyph(state === 'none' ? 'ok' : state);
        return html`<span class="${state}" title="${names}">${glyph}<strong>${formatNumber(c.value)}</strong></span>`;
    }

    render() {
        const items = this._items || (isExample(this) ? example.channels : null);
        if (!items) return this.subscribe ? emptyHint(this, EXPECTED) : '';
        if (!items.length) return emptyHint(this, EXPECTED);
        const reading = v => (Number.isNaN(toNumber(v)) ? '–' : formatNumber(toNumber(v)));
        return html`<ul class="${items.some(i => asList(i.groups).length) ? 'split' : ''}">${items.map(i => html`<li>
            <div><b>${i.name}</b><small>${i.detail || '\u00a0'}</small></div>
            <div><strong>${reading(i.value)}</strong> <small>${i.unit || ''}</small>${this._history(i.history)}</div>
            <div class="counts">${asList(i.counts).map(c => ({...c, value: toNumber(c.value)}))
                .filter(c => !Number.isNaN(c.value)).map(c => this._count(c))}</div>${asList(i.groups).length ? html`<div class="groups">${asList(i.groups).map(g => html`<span>${g.name} <strong>${reading(g.value)}</strong></span>`)}</div>` : ''}</li>`)}</ul>`;
    }
}

customElements.define('feezal-element-hud-channels', FeezalElementHudChannels);
export {FeezalElementHudChannels};
