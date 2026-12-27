import {FeezalElement, feezalBaseStyles, html, css} from '@feezal/feezal-element';
import {toState, parseJson, asList, numberProperty, isExample, emptyHint, hudAvailability, hudStyles, hudStyleEntries} from './hud-shared.js';
import {ValueTopic} from './hud-topics.js';
import * as example from './hud-examples.js';

const MARKS = {ok: '✓', warning: '!', critical: '×', off: '–', unknown: '·'};

const EXPECTED = '{"rows": [{"name": "files", "cells": [{"state": "ok"}]}]}';

/**
 * feezal-element-hud-strip — one row per job, one cell per run: did it work, night after night?
 *
 * Payload: {rows: [{name, cells: [{state, label?}]}]}, oldest cell first. label is the tooltip.
 */
class FeezalElementHudStrip extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'Status Strip', category: 'HUD', color: '#0f5b78', icon: 'view_week'},
            description: 'Rows of small state cells over time, e.g. the backup runs of the last nights.',
            attributes: [
                {name: 'subscribe', type: 'mqttTopic', help: 'Topic with JSON {rows: [{name, cells: [{state, label}]}]}, oldest cell first. label is what a cell says on hover, e.g. a date.'},
                {name: 'message-property', type: 'string', default: 'payload', help: 'Dot-notation path to the data within the MQTT message. Default: payload'},
                {name: 'max-cells', type: 'number', default: 14, help: 'Show the newest cells, at most this many.'},
                {name: 'label-width', type: 'number', default: 86, help: 'Width of the row names in px.'},
                ...hudAvailability(),
            ],
            styles: ['top', 'left', 'width', 'height', 'font-size', ...hudStyleEntries],
            defaultStyle: {width: '340px', height: '112px'},
        };
    }

    static properties = {
        maxCells: numberProperty('max-cells'),
        labelWidth: numberProperty('label-width'),
        _rows: {state: true},
    };

    static styles = [feezalBaseStyles, hudStyles, css`
        :host { font-size: 15px; }
        .rows { height: 100%; display: grid; gap: 4px; grid-auto-rows: minmax(0, 1fr); }
        .row { display: grid; gap: 4px; align-items: stretch; min-height: 0; }
        .name { align-self: center; color: var(--_ink2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        b { display: grid; place-items: center; font-family: var(--_display); font-size: 13px; font-weight: 600; line-height: 1; font-variant-numeric: normal; color: var(--_ink); min-width: 0; }
        b.ok { background: color-mix(in srgb, var(--_ok) 48%, var(--_bg)); color: var(--_ink); }
        b.warning { background: color-mix(in srgb, var(--_warning) 52%, var(--_bg)); color: var(--_ink); }
        b.critical { background: color-mix(in srgb, var(--_critical) 62%, var(--_bg)); color: var(--_ink); }
        b.off, b.unknown { background: color-mix(in srgb, var(--_line) 45%, transparent); color: var(--_ink2); }
        b.last { box-shadow: inset 0 -2px 0 var(--_c); }
    `];

    constructor() {
        super();
        this.maxCells = 14;
        this.labelWidth = 86;
        this._rows = null;
        new ValueTopic(this, value => {
            const data = parseJson(value, {});
            this._rows = asList(Array.isArray(data) ? data : data?.rows);
        }, () => { this._rows = null; });
    }

    render() {
        const max = Math.max(1, Math.floor(this.maxCells) || 14);
        const data = this._rows || (isExample(this) ? example.strip : null);
        if (!data) return this.subscribe ? emptyHint(this, EXPECTED) : '';
        if (!data.length) return emptyHint(this, EXPECTED);
        const rows = data.map(r => ({name: r.name, cells: asList(r.cells).slice(-max)}));
        const count = Math.max(1, ...rows.map(r => r.cells.length));
        const columns = `grid-template-columns: ${Math.max(0, Number(this.labelWidth ?? 86) || 0)}px repeat(${count}, minmax(0, 1fr))`;
        return html`<div class="rows">${rows.map(r => html`<div class="row" style="${columns}">
            <span class="name">${r.name}</span>
            ${Array.from({length: count - r.cells.length}, () => html`<b class="unknown"></b>`)}
            ${r.cells.map((c, i) => {
                const state = toState(c.state);
                return html`<b class="${state} ${i === r.cells.length - 1 ? 'last' : ''}" title="${c.label ?? ''}" role="img" aria-label="${[c.label, state].filter(Boolean).join(': ')}">${MARKS[state]}</b>`;
            })}
        </div>`)}</div>`;
    }
}

customElements.define('feezal-element-hud-strip', FeezalElementHudStrip);
export {FeezalElementHudStrip};
