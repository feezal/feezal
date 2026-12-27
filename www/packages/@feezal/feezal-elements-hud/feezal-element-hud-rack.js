import {FeezalElement, feezalBaseStyles, html, css} from '@feezal/feezal-element';
import {toState, isStateWord, fillTemplate, stateGlyph, asList, safeHref, numberProperty, hudAvailability, hudStyles, hudStyleEntries} from './hud-shared.js';
import {PartTopics} from './hud-topics.js';
import {EXAMPLE, rack as example} from './hud-examples.js';

/**
 * feezal-element-hud-rack — a rack from the front, the highest unit on top.
 *
 * `items`: [{u, height, name, topic, property, text, href}]; u is the lowest unit the device takes.
 * A payload is a state, or {state, ports: [state, …], …} with further fields for `text`
 * ("{uptime} d"). Units without an item are drawn as empty.
 */
class FeezalElementHudRack extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'Rack', category: 'HUD', color: '#0f5b78', icon: 'dns'},
            description: 'Front view of a rack: one row per unit, with state, text and port lights per device.',
            attributes: [
                {name: 'units', type: 'number', default: 6, help: 'Height of the rack in units.'},
                {name: 'items', type: 'objectList', itemFields: [
                    {key: 'name'}, {key: 'u', type: 'number', placeholder: 'lowest unit it takes, 1 is at the bottom'}, {key: 'height', type: 'number', placeholder: '1'},
                    {key: 'topic', type: 'mqttTopic', placeholder: 'mqtt/topic'}, {key: 'property', placeholder: 'payload'}, {key: 'text', placeholder: '{used} %'}, {key: 'href', placeholder: 'https://…'}],
                help: 'One row per device. u: the lowest unit it takes, 1 is at the bottom; without it the device is not drawn. height: in units. topic: a state (ok, warning, critical, off, online, …) or JSON {state, ports: [state, …], …}. property: path to it within the message. text: {field} is filled from that JSON. href: web address the name opens.'},
                ...hudAvailability(),
            ],
            styles: ['top', 'left', 'width', 'height', 'font-size', ...hudStyleEntries],
            restrict: {minWidth: 120, minHeight: 40},
            defaultStyle: {width: '340px', height: '244px'},
        };
    }

    static properties = {
        units: numberProperty(),
        items: {type: String, reflect: true},
    };

    static styles = [feezalBaseStyles, hudStyles, css`
        .rack { height: 100%; display: grid; grid-template-columns: 22px minmax(0, 1fr); gap: 5px 0; }
        .no { grid-column: 1; align-self: center; font-family: var(--_display); font-size: 0.86em; font-weight: 500; line-height: normal; font-variant-numeric: normal; color: var(--_ink2); }
        .unit { grid-column: 2; display: flex; align-items: center; gap: 10px; min-height: 0; padding: 0 10px; box-sizing: border-box;
            border: 1px solid var(--_line); background: color-mix(in srgb, var(--_c) 7%, var(--_bg)); color: var(--_ink); white-space: nowrap; overflow: hidden; }
        .unit.empty { background: none; border-style: dashed; opacity: 0.5; }
        .unit.critical { border-color: var(--_critical); }
        .unit.warning { border-color: var(--_warning); }
        .name { overflow: hidden; text-overflow: ellipsis; }
        .led { width: 7px; height: 7px; flex: none; border-radius: 50%; background: currentColor; box-shadow: 0 0 6px currentColor; }
        .text { margin-left: auto; color: var(--_ink2); font-size: 0.92em; }
        .ports { display: flex; gap: 3px; margin-left: auto; }
        .text + .ports { margin-left: 0; }
        .ports i { width: 8px; height: 11px; background: color-mix(in srgb, currentColor 80%, transparent); }
        .ports .off, .ports .unknown { background: var(--_line); }
    `];

    constructor() {
        super();
        this.units = 6;
        this.items = '';
        this.topics = new PartTopics(this, () => asList(this.items));
    }

    /** the last value of a device; an empty message says as little as none */
    _value(item) {
        return item[EXAMPLE] ?? this.topics.value(item) ?? undefined;
    }

    _device(item) {
        const v = this._value(item);
        const object = v !== undefined && typeof v === 'object';
        const state = v === undefined ? 'unknown' : object ? toState(v.state) : (isStateWord(v) || typeof v === 'number' ? toState(v) : 'ok');
        const ports = object && Array.isArray(v.ports) ? v.ports : [];
        const href = safeHref(item.href);
        return html`${item.topic ? html`<i class="led ${state}" role="img" aria-label="${state}"></i>` : ''}<span class="name">${href ? html`<a href="${href}" target="_blank" rel="noopener">${item.name}</a>` : item.name}</span>
            ${item.text && v !== undefined ? html`<span class="text">${fillTemplate(item.text, v)}</span>` : ''}
            ${ports.length ? html`<span class="ports">${ports.map(p => html`<i class="${toState(p)}"></i>`)}</span>` : ''}
            ${item.topic && !['ok', 'off'].includes(state) ? html`<span class="${state}" style="${item.text || ports.length ? '' : 'margin-left:auto'}">${stateGlyph(state)}</span>` : ''}`;
    }

    render() {
        const units = Math.min(60, Math.max(1, Math.floor(this.units ?? 6) || 1));
        const items = asList(this.items);
        const cover = new Map();
        for (const item of items.length || !window.feezal?.isEditor ? items : example) {
            const u = Number(item.u);
            const height = Math.min(units, Math.max(1, Math.floor(Number(item.height)) || 1));
            for (let i = 0; i < height; i++) cover.set(u + i, item);
        }
        const rows = [];
        for (let u = units; u >= 1; u--) {
            const row = units - u + 1;
            const item = cover.get(u);
            rows.push(html`<span class="no" style="grid-row: ${row}">${u}</span>`);
            if (!item) rows.push(html`<div class="unit empty" style="grid-row: ${row}"></div>`);
            else if (cover.get(u + 1) !== item || u === units) {
                // as many rows as it really has: a device may stick out of the rack or lie half behind another one
                let height = 1;
                while (u - height >= 1 && cover.get(u - height) === item) height++;
                const v = this._value(item);
                const state = v === undefined ? '' : toState(typeof v === 'object' ? v.state : v);
                rows.push(html`<div class="unit ${['warning', 'critical'].includes(state) ? state : ''}" style="grid-row: ${row} / span ${height}">${this._device(item)}</div>`);
            }
        }
        return html`<div class="rack" style="grid-template-rows: repeat(${units}, minmax(0, 1fr))">${rows}</div>`;
    }
}

customElements.define('feezal-element-hud-rack', FeezalElementHudRack);
export {FeezalElementHudRack};
