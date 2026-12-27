import {FeezalElement, feezalBaseStyles, html, css} from '@feezal/feezal-element';
import {currentLocale, formatNumber} from '@feezal/feezal-element/feezal-locale.js';
import {toState, toTime, numberProperty, stateGlyph, parseJson, asList, safeHref, fillTemplate, isExample, emptyHint, hudAvailability,
    hudStyles, hudStyleEntries} from './hud-shared.js';
import {ValueTopic} from './hud-topics.js';
import * as example from './hud-examples.js';

const EXPECTED = '[{"name": "nas", "state": "ok"}]';

/**
 * feezal-element-hud-list — many things with a state each, or a log of events.
 *
 * Payload: an array, or {items: […]}, of
 *   {name, state, value?, unit?, ts?}
 * state: ok | warning | critical | off (or a monitoring exit code 0…3), ts in ms, s or as an ISO date.
 */
class FeezalElementHudList extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'Status List', category: 'HUD', color: '#0f5b78', icon: 'checklist'},
            description: 'List of names with a state glyph and a value each, from one JSON message. With times it is an event log.',
            attributes: [
                {name: 'subscribe', type: 'mqttTopic', help: 'Topic with a JSON array, one object per entry: {name, state, value, unit, ts}. state: ok, warning, critical, off, words like online or down, or 0 to 3; without one the entry has a question mark. ts: ms, s or an ISO date.'},
                {name: 'message-property', type: 'string', default: 'payload', help: 'Dot-notation path to the list within the MQTT message. Default: payload'},
                {name: 'columns', type: 'number', default: 1, help: 'Number of columns.'},
                {name: 'max-items', type: 'number', help: 'Show at most this many entries.'},
                {name: 'sort', type: 'select', options: ['none', 'state'], default: 'none', help: 'state: problems first.'},
                {name: 'show-time', type: 'boolean', default: false, help: 'Show the time of each entry (ts) in front.'},
                {name: 'spread', type: 'boolean', default: false, help: 'Distribute the rows over the whole height.'},
                {name: 'problems-only', type: 'boolean', default: false, help: 'Show only entries that are neither ok nor off. The summary opens the whole list.'},
                {name: 'summary', type: 'string', help: 'Text at the upper right, e.g. {ok} of {total} ok. A click opens the whole list.'},
                {name: 'more-text', type: 'string', default: '+ {n}', help: 'With problems-only: the last row when there are more problems than max-items; {n} is the number of the others. A click opens the whole list.'},
                {name: 'empty-text', type: 'string', help: 'Text shown when the list is empty.'},
                {name: 'links', type: 'objectList', itemFields: [{key: 'name'}, {key: 'href', placeholder: 'https://…'}], help: 'Web address per entry: name exactly as in the message; opens in a new tab.'},
                ...hudAvailability(),
            ],
            styles: ['top', 'left', 'width', 'height', 'font-size', ...hudStyleEntries],
            defaultStyle: {width: '340px', height: '200px'},
        };
    }

    static properties = {
        columns: numberProperty(),
        maxItems: numberProperty('max-items'),
        sort: {type: String, reflect: true},
        showTime: {type: Boolean, reflect: true, attribute: 'show-time'},
        spread: {type: Boolean, reflect: true},
        problemsOnly: {type: Boolean, reflect: true, attribute: 'problems-only'},
        summary: {type: String, reflect: true},
        moreText: {type: String, reflect: true, attribute: 'more-text'},
        emptyText: {type: String, reflect: true, attribute: 'empty-text'},
        _open: {state: true},
        links: {type: String, reflect: true},
        _items: {state: true},
    };

    static styles = [feezalBaseStyles, hudStyles, css`
        :host { font-size: 17px; position: relative; }
        ul { list-style: none; margin: 0; padding: 0; height: 100%; display: grid; grid-template-columns: repeat(var(--_cols), minmax(0, 1fr)); gap: 7px 14px; align-content: start; }
        :host([spread]) ul { align-content: space-between; gap: 0 14px; }
        :host([problems-only]) ul { height: auto; row-gap: 3px; line-height: 1.2; }
        /* the opened list may leave the box */
        :host([summary]) { overflow: visible; }
        li { display: flex; align-items: center; gap: 0.4em; white-space: nowrap; min-width: 0; }
        time { color: var(--_ink2); min-width: 2.9em; }
        .name { overflow: hidden; text-overflow: ellipsis; color: var(--_ink); }
        .value { margin-left: auto; color: var(--_ink2); font-size: 0.9em; }
        .bad .value { color: var(--_ink); }
        .empty { color: var(--_ink2); display: flex; align-items: center; gap: 0.4em; }
        button { font: inherit; color: var(--_ink2); background: none; border: 0; padding: 0; cursor: pointer; text-align: right; }
        button:hover { color: var(--_c); }
        button:focus-visible { outline: 2px solid var(--_c); outline-offset: 2px; }
        .summary { display: block; margin: 0 0 0.45em auto; font-size: 0.94em; line-height: 1.3; }
        .all { position: absolute; right: -8px; top: 1.8em; width: max(100%, 380px); max-height: 70vh; overflow-y: auto; box-sizing: border-box; padding: 14px 16px; z-index: 5; background: var(--_bg); border: 1px solid var(--_c); }
        :host .all ul { row-gap: 7px; }
    `];

    constructor() {
        super();
        this.columns = 1;
        this.maxItems = undefined;
        this.sort = 'none';
        this.showTime = false;
        this.spread = false;
        this.problemsOnly = false;
        this.summary = '';
        this.moreText = '+ {n}';
        this.emptyText = '';
        this._open = false;
        this._outside = e => { if (this._open && (e.type === 'keydown' ? e.key === 'Escape' : !e.composedPath().includes(this))) this._open = false; };
        this.links = '';
        this._items = null;
        new ValueTopic(this, value => {
            const data = parseJson(value, []);
            this._items = asList(Array.isArray(data) ? data : data?.items);
        }, () => { this._items = null; });
    }

    connectedCallback() {
        super.connectedCallback();
        window.addEventListener('pointerdown', this._outside);
        window.addEventListener('keydown', this._outside);
    }

    disconnectedCallback() {
        window.removeEventListener('pointerdown', this._outside);
        window.removeEventListener('keydown', this._outside);
        super.disconnectedCallback();
    }

    _time(ts) {
        const date = new Date(toTime(ts));
        if (!ts || Number.isNaN(date.getTime())) return '';
        const today = new Date().toDateString() === date.toDateString();
        return new Intl.DateTimeFormat(currentLocale(), today ? {hour: '2-digit', minute: '2-digit'} : {day: '2-digit', month: '2-digit'}).format(date);
    }

    render() {
        const data = this._items || (isExample(this) ? example.list : null);
        if (!data) return this.subscribe ? emptyHint(this, EXPECTED) : '';
        if (!data.length && !this.emptyText && window.feezal?.isEditor) return emptyHint(this, EXPECTED);
        let items = data.map(i => ({...i, state: toState(i.state)}));
        const order = ['critical', 'warning', 'unknown', 'ok', 'off'];
        if (this.sort === 'state') items = items.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
        const all = items;
        const fine = i => ['ok', 'off'].includes(i.state);
        if (this.problemsOnly) items = items.filter(i => !fine(i));
        const found = items.length;
        // with a row that says how many more there are, it takes the place of an entry
        if (this.maxItems > 0 && found > this.maxItems) items = items.slice(0, this.problemsOnly ? Math.max(1, this.maxItems - 1) : this.maxItems);
        const toggle = () => { this._open = !this._open; };
        const summary = this.summary
            ? html`<button class="summary" aria-expanded="${this._open}" @click="${toggle}">${fillTemplate(this.summary, {ok: all.filter(fine).length, total: all.length})}</button>`
            : '';
        const popup = this._open ? html`<div class="all">${this._rows(all, 2)}</div>` : '';
        if (!items.length) return html`${summary}<div class="empty">${this.problemsOnly && all.length ? stateGlyph('ok') : ''}${this.emptyText}</div>${popup}`;
        const more = this.problemsOnly && found > items.length
            ? html`<button @click="${toggle}">${fillTemplate(this.moreText, {n: found - items.length})}</button>` : '';
        return html`${summary}${this._rows(items, this.columns)}${more}${popup}`;
    }

    _rows(items, columns) {
        const links = new Map(asList(this.links).map(l => [l.name, safeHref(l.href)]));
        // the column count goes through a number: a style value must not be able to carry more
        return html`<ul style="--_cols: ${Math.max(1, Math.floor(columns) || 1)}">${items.map(i => {
            const href = links.get(i.name);
            const value = typeof i.value === 'number' ? formatNumber(i.value) : (i.value ?? '');
            return html`<li class="${['ok', 'off'].includes(i.state) ? '' : 'bad'}" title="${i.name ?? ''}">
                ${this.showTime ? html`<time>${this._time(i.ts)}</time>` : ''}${stateGlyph(i.state)}
                ${href ? html`<a class="name" href="${href}" target="_blank" rel="noopener">${i.name}</a>` : html`<span class="name">${i.name}</span>`}
                ${value === '' ? '' : html`<span class="value">${value}${i.unit ? ` ${i.unit}` : ''}</span>`}
            </li>`;
        })}</ul>`;
    }
}

customElements.define('feezal-element-hud-list', FeezalElementHudList);
export {FeezalElementHudList};
