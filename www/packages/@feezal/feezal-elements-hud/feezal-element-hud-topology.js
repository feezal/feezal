import {FeezalElement, feezalBaseStyles, html, css} from '@feezal/feezal-element';
import {svg} from 'lit';
import {formatNumber} from '@feezal/feezal-element/feezal-locale.js';
import {toState, worstState, isStateWord, fillTemplate, asList, flag, safeHref, openHref, pick, PickController, hudAvailability, hudStyles, hudStyleEntries}
    from './hud-shared.js';
import {PartTopics} from './hud-topics.js';
import {EXAMPLE, map as example} from './hud-examples.js';

const W = 1080;
const H = 712;
const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
const HEX = Array.from({length: 6}, (_, i) => polar(84, i * Math.PI / 3 + Math.PI / 6).map(n => n.toFixed(1)).join()).join(' ');

/** How many dots go on which ring: rings are filled from the inside, each dot gets about the same room. */
export function rings(count) {
    if (count <= 0) return [];
    if (count <= 10) return [[66, count]];
    if (count <= 18) {
        const inner = Math.round(count * 0.41);
        return [[64, inner], [92, count - inner]];
    }
    if (count <= 36) {
        const inner = Math.round(count * 0.38);
        return [[64, inner], [98, count - inner]];
    }
    const a = Math.round(count * 0.22);
    const b = Math.round(count * 0.34);
    return [[60, a], [84, b], [108, count - a - b]];
}

/** Where a node stands; one that was just added in the inspector has no numbers yet and stands in the middle. */
const place = ({x, y}) => [[x, W], [y, H]].map(([v, size]) => (v === undefined || v === null || v === '' ? 50 : Number(v) || 0) / 100 * size);
/** Ids may be written as numbers in one place and as text in another. */
const same = (a, b) => String(a ?? '') === String(b ?? '');
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
/** Width of a stream: 1 → 3, 10 → 8, 100 → 14, at most 30. Thin ones stay visible, thick ones on the map. */
export const streamWidth = v => Math.min(30, 1.6 + 6.2 * Math.log10(1 + Math.max(0, num(v))));

/**
 * A link's payload → its streams: {forward, back}, each a number or a list by kind.
 * null when there is no reading, which is not the same as nothing flowing.
 */
export function streams(value) {
    if (value === null || typeof value !== 'object') return null;
    const side = (v, back) => (Array.isArray(v) ? v : [v]).slice(0, 3).map((x, kind) => ({v: num(x), kind: kind + 1, back}));
    if (value.forward === undefined && value.back === undefined) return null;
    return [...side(value.forward, false), ...side(value.back, true).reverse()].filter(l => l.v >= 0.005);
}

/** A curve from a to b with the control point c, shifted sideways by `offset`, as a path. */
function lane([x1, y1], [cx, cy], [x2, y2], offset, back) {
    const points = Array.from({length: 25}, (_, i) => {
        const t = i / 24;
        const u = 1 - t;
        const dx = u * (cx - x1) + t * (x2 - cx);
        const dy = u * (cy - y1) + t * (y2 - cy);
        const len = Math.hypot(dx, dy) || 1;
        return `${(u * u * x1 + 2 * u * t * cx + t * t * x2 - dy / len * offset).toFixed(1)} ${(u * u * y1 + 2 * u * t * cy + t * t * y2 + dx / len * offset).toFixed(1)}`;
    });
    return `M${(back ? points.reverse() : points).join('L')}`;
}

/**
 * feezal-element-hud-topology — a live network map.
 *
 * `nodes`: [{id, label, x, y, shape, icon, topic, property, text, href}], x and y in percent.
 *   label: with {fields} of the payload the node appears only while there is something to fill in, its links too.
 *   shape: core (the hexagon in the middle), box, device (diamond) or cluster (a host with one dot
 *   per guest around it) or switch (a bar with `used` of `ports` lit) or pill (a name only)
 *   or zone (a faint area behind everything else, `w` and `h` in percent, its name in the upper left corner). size scales a node, 1 is normal.
 *   text: lines separated by |, with {fields} of the payload.
 *   badge: a word on the edge of a box while its payload says {active: true}; with active: false the box steps back.
 * `links`: [{from, to, width, bend, topic, property, at}].
 *   As soon as one link has a topic, the map shows what flows: the payload is {forward, back} in the
 *   given unit, each a number or a list of up to three kinds with a colour each. Links without a
 *   reading are thin and still, with optional they are left out. at: where on the link the number stands, 0 to 1; bare: no number.
 * What is picked in a list or legend (hud-shared.js) stands out: one stream along its way, or everything of one kind.
 * A stream that does not run over this map leaves it as it is. A click beside nodes and links ends the choice.
 * A switch's payload may say which ports have a link: {state, ports: [true, false, …]}.
 * A node's payload is a state word, a reading (then `text` says "{value} devices"), or JSON
 *   {state, …fields for text, items: [{name, state, text}]} — items are the dots of a cluster.
 */
class FeezalElementHudTopology extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'Network Map', category: 'HUD', color: '#0f5b78', icon: 'hub'},
            description: 'Live map of a network: nodes with a state each, links between them, hosts with their guests as dots.',
            attributes: [
                {name: 'nodes', type: 'objectList', itemFields: [
                    {key: 'id', placeholder: 'name for the links, e.g. switch'}, {key: 'label', placeholder: 'what the map shows'},
                    {key: 'shape', type: 'select', options: ['device', 'core', 'box', 'cluster', 'switch', 'pill', 'zone']},
                    {key: 'x', type: 'number', placeholder: '0–100 % from the left'}, {key: 'y', type: 'number', placeholder: '0–100 % from the top'},
                    {key: 'topic', type: 'mqttTopic', placeholder: 'mqtt/topic'}, {key: 'property', placeholder: 'payload'}, {key: 'text', placeholder: '{value} devices'},
                    {key: 'icon', placeholder: 'router (device, cluster)'}, {key: 'size', type: 'number', placeholder: '1'},
                    {key: 'ports', type: 'number', placeholder: '8 (switch)'}, {key: 'used', type: 'number', placeholder: '5 (switch)'},
                    {key: 'badge', placeholder: 'in use (box)'}, {key: 'w', type: 'number', placeholder: 'width in % (zone)'}, {key: 'h', type: 'number', placeholder: 'height in % (zone)'},
                    {key: 'href', placeholder: 'https://…'}],
                help: 'One row per node; only an id is needed. x and y: the middle of the node in percent of the map. topic: a state (ok, warning, critical, off, online, down, …), a number, or JSON {state, items: [{name, state, text}], ports: [true, …], active}; items are the dots of a cluster. property: path to it within the message. text: below the name, {value} is the payload itself, {field} one of its fields, | starts a new line. label may have a {field} too: the node is then left out while there is no such value. ports, used: lights of a switch. badge: shown on a box while the payload has active: true. size: 1 is normal, 0.3 to 2. w, h: size of a zone.'},
                {name: 'links', type: 'objectList', itemFields: [
                    {key: 'from', placeholder: 'id of a node', ref: 'nodes.id'}, {key: 'to', placeholder: 'id of a node', ref: 'nodes.id'},
                    {key: 'topic', type: 'mqttTopic', placeholder: 'mqtt/topic'}, {key: 'property', placeholder: 'payload'},
                    {key: 'bend', type: 'number', placeholder: '0, or e.g. 0.4 or -0.4'}, {key: 'width', type: 'number', placeholder: '2 (without topics)'},
                    {key: 'at', type: 'number', placeholder: '0.5: number in the middle'}, {key: 'optional', type: 'boolean'}, {key: 'bare', type: 'boolean'}],
                help: 'One row per line between two node ids. topic: what flows, as JSON {forward, back}: forward is from → to, each a number or a list of up to three kinds with a colour each. Numbers below 0 count as nothing. As soon as one link has a topic, the width shows the amount and width is not used. at: where on the line the number stands, 0 to 1. optional: no line while there is no reading. bare: without the number.'},
                {name: 'unit', type: 'string', help: 'Unit of what flows, e.g. Mbit/s, shown when pointing at a line. Lines look best with values from 0.1 to 1000.'},
                {name: 'still', type: 'boolean', default: false, help: 'No moving lines and rings (they also stop when the device asks for reduced motion).'},
                ...hudAvailability(),
            ],
            styles: ['top', 'left', 'width', 'height', ...hudStyleEntries,
                {property: '--feezal-hud-series-2', type: 'color', default: 'var(--accent-color)', help: 'Colour of the second kind of flow.'},
                {property: '--feezal-hud-series-3', type: 'color', default: 'var(--secondary-text-color)', help: 'Colour of the third kind of flow.'}],
            restrict: {minWidth: 240, minHeight: 160},
            defaultStyle: {width: '1080px', height: '712px'},
        };
    }

    static properties = {
        nodes: {type: String, reflect: true},
        links: {type: String, reflect: true},
        unit: {type: String, reflect: true},
        still: {type: Boolean, reflect: true},
        _tip: {state: true},
    };

    static styles = [feezalBaseStyles, hudStyles, css`
        :host { position: relative; }
        svg { width: 100%; height: 100%; display: block; }
        text { text-anchor: middle; fill: var(--_ink2); font-size: 18px; }
        .device text { paint-order: stroke; stroke: var(--_bg); stroke-width: 5px; stroke-linejoin: round; }
        .label { fill: var(--_ink); font-family: var(--_display); font-size: 21px; font-weight: 600; line-height: normal; font-variant-numeric: normal; }
        .core .label { font-size: 32px; } .core text { font-size: 19px; }
        .wire { fill: none; stroke: color-mix(in srgb, var(--_c) 26%, var(--_bg)); }
        .flow { fill: none; stroke: var(--_c); stroke-linecap: round; stroke-dasharray: 3 21; animation: flow linear infinite; }
        .k1 { --_k: var(--_c); } .k2 { --_k: var(--feezal-hud-series-2, var(--accent-color)); } .k3 { --_k: var(--feezal-hud-series-3, var(--_ink2)); }
        .stream { fill: none; stroke: var(--_k); stroke-opacity: 0.3; }
        .k1 .flow, .k2 .flow, .k3 .flow { stroke: var(--_k); }
        .dim > .wire, .dim > .port, g.dim { opacity: 0.16; } .k1.dim, .k2.dim, .k3.dim { opacity: 0.12; }
        .found > .wire { stroke: var(--_ink2); stroke-width: 4; }
        .picked .stream { stroke-opacity: 0.55; }
        .reach { fill: none; stroke: transparent; }
        .rate rect { fill: var(--_bg); stroke: color-mix(in srgb, var(--_c) 35%, var(--_bg)); }
        .rate text { font-size: 14.5px; font-weight: 600; fill: var(--_ink); }
        .rate { pointer-events: none; }
        .port { fill: color-mix(in srgb, var(--_c) 20%, var(--_bg)); } .port.on { fill: var(--_ok); }
        .is-critical .port.on { fill: var(--_critical); } .is-unknown .port.on, .silent .port.on { fill: color-mix(in srgb, var(--_c) 60%, var(--_bg)); }
        .switch .label { font-size: 15.5px; } .small .label { font-size: 17px; } .small text { font-size: 15px; } .small .label { font-size: 17px; }
        .core.small .label { font-size: 26px; }
        .pill .label { font-size: 15.5px; }
        .cut .wire { stroke: var(--_critical); stroke-dasharray: 8 8; } .cut .flow { display: none; }
        .shape { fill: color-mix(in srgb, var(--_c) 12%, var(--_bg)); stroke: color-mix(in srgb, var(--_c) 45%, var(--_bg)); stroke-width: 2; }
        .core .shape, .box .shape, .hub { stroke: var(--_c); }
        .core .shape, .hub { filter: drop-shadow(0 0 var(--_glow) color-mix(in srgb, var(--_c) 55%, transparent)); }
        .idle .shape { stroke: color-mix(in srgb, var(--_c) 40%, var(--_bg)); filter: none; } .idle .label { fill: var(--_ink2); }
        .badge rect { fill: var(--_c); } .badge text { font-size: 12px; font-weight: 600; fill: var(--_bg); }
        .zone rect { fill: color-mix(in srgb, var(--_c) 5%, transparent); stroke: color-mix(in srgb, var(--_c) 28%, transparent); stroke-dasharray: 3 6; }
        .zone text { text-anchor: start; font-size: 13px; letter-spacing: 0.22em; fill: color-mix(in srgb, var(--_c) 60%, var(--_bg)); }
        .hub { fill: color-mix(in srgb, var(--_c) 14%, var(--_bg)); stroke-width: 2; }
        .is-warning .shape, .is-warning .hub { stroke: var(--_warning); }
        .is-critical .shape, .is-critical .hub { stroke: var(--_critical); filter: drop-shadow(0 0 var(--_glow) var(--_critical)); }
        .is-unknown .shape, .is-unknown .hub { stroke: var(--_ink2); stroke-dasharray: 5 5; }
        .disc { fill: var(--_bg); fill-opacity: 0.78; }
        .orbit { fill: none; stroke: color-mix(in srgb, var(--_c) 24%, var(--_bg)); }
        .halo { fill: url(#halo); }
        .spin { fill: none; stroke: var(--_c); stroke-width: 2; stroke-dasharray: 120 24 8 24 8 143; opacity: 0.85; animation: spin 48s linear infinite; }
        .ticks { fill: none; stroke: color-mix(in srgb, var(--_c) 35%, var(--_bg)); stroke-width: 7; stroke-dasharray: 2 10.15; animation: spin 80s linear infinite reverse; }
        .dot { fill: var(--_c); }
        .dot.warning, .pulse.warning { fill: var(--_warning); } .dot.critical, .pulse.critical { fill: var(--_critical); }
        .dot.off, .dot.unknown { fill: var(--_ink2); fill-opacity: 0.45; }
        .dot.warning, .dot.critical { stroke: var(--_bg); stroke-width: 2; }
        .hit { fill: transparent; }
        .pulse { transform-box: fill-box; transform-origin: center; animation: pulse 2s ease-out infinite; }
        .icon { display: grid; place-items: center; width: 100%; height: 100%; color: var(--_c); font-size: 30px; }
        .cluster .icon { color: var(--_ink); }
        feezal-icon { width: 30px; height: 30px; font-size: 30px; }
        [data-href] { cursor: pointer; }
        :host([still]) * { animation: none !important; }
        :host([still]) .flow, :host([still]) .pulse { display: none; }
        .tip { position: absolute; padding: 5px 10px; background: var(--_bg); border: 1px solid var(--_c); white-space: nowrap; pointer-events: none; z-index: 1; }
        .tip small { color: var(--_ink2); font-size: 0.92em; margin-left: 8px; }
        @keyframes flow { to { stroke-dashoffset: -48; } }
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes pulse { 0% { transform: scale(1); opacity: 0.8; } 80%, 100% { transform: scale(2.7); opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { .flow, .pulse { display: none; } }
    `];

    constructor() {
        super();
        this.nodes = '';
        this.links = '';
        this.unit = '';
        this.still = false;
        this._tip = null;
        new PickController(this);
        this.topics = new PartTopics(this, () => [...asList(this.nodes), ...asList(this.links)]);
    }

    /** the last value of a node or link */
    _value(part) {
        return part[EXAMPLE] ?? this.topics.value(part);
    }

    /** What a node shows right now: {state, lines, items}. */
    _live(node) {
        const v = this._value(node);
        const object = v !== null && typeof v === 'object';
        const items = object && Array.isArray(v.items) ? v.items.map(i => (i !== null && typeof i === 'object' ? {...i, state: toState(i.state)} : {name: i, state: 'unknown'})) : [];
        let state = 'ok';
        if (node.topic) {
            if (v === undefined || v === null) state = 'unknown';
            else if (object) state = 'state' in v ? toState(v.state) : worstState(items.map(i => i.state));
            else if (isStateWord(v)) state = toState(v);
        }
        const lines = node.text ? (node.topic && v === undefined ? ['–'] : fillTemplate(node.text, v).split('|')) : [];
        return {state, lines, items, active: object && typeof v.active === 'boolean' ? v.active : null, ports: object && Array.isArray(v.ports) && v.ports.length ? v.ports : null};
    }

    _show(e, name, text) {
        const box = this.getBoundingClientRect();
        const dot = e.currentTarget.getBoundingClientRect();
        this._tip = {w: box.width, x: dot.left + dot.width / 2 - box.left, y: dot.top - box.top + dot.height / 2, name, text};
    }

    _icon(name, fallback) {
        return svg`<foreignObject x="-20" y="-20" width="40" height="40"><div class="icon" xmlns="http://www.w3.org/1999/xhtml">${html`<feezal-icon name="${name || fallback}"></feezal-icon>`}</div></foreignObject>`;
    }

    /** an area that says what belongs together, e.g. the internet */
    _zone(node) {
        const [x, y] = place(node);
        const [w, h] = [node.w / 100 * W || 0, node.h / 100 * H || 0];
        return svg`<g class="zone" data-node="${node.id || ''}"><rect x="${x - w / 2}" y="${y - h / 2}" width="${Math.max(0, w)}" height="${Math.max(0, h)}" rx="10"></rect>
            <text x="${x - w / 2 + 14}" y="${y - h / 2 + 19}">${node.label || ''}</text></g>`;
    }

    _node(node, live) {
        const [x, y] = place(node);
        const name = String(node.label || (node.id ?? ''));
        const shape = ['core', 'box', 'cluster', 'switch', 'pill'].includes(node.shape) ? node.shape : 'device';
        const lines = top => live.lines.map((l, i) => svg`<text y="${top + i * step}">${l}</text>`);
        const label = top => svg`<text class="label" y="${top}">${name}</text>`;
        const size = Math.min(2, Math.max(0.3, Number(node.size) || 1));
        const small = size < 0.8 ? 'small' : '';
        const step = small ? 18 : 24;
        let body;
        if (shape === 'core') {
            const up = 14 - Math.max(0, 1 - live.lines.length) * 10;
            body = svg`<g transform="scale(${size})"><circle class="halo" r="122"></circle><circle class="spin" r="104"></circle><circle class="ticks" r="116"></circle>
                <polygon class="shape" points="${HEX}"></polygon></g>${label(-up * size)}${lines(15 * size + (small ? 4 : 0))}`;
        } else if (shape === 'box') {
            const n = live.lines.length;
            const h = (40 + n * 20) * size;
            // every further line moves the first ones up by half its height
            const up = Math.max(0, n - 1) * (small ? 9 : 10);
            const badge = String(node.badge || '');
            const wide = badge.length * 6.3 + 10;
            body = svg`<rect class="shape" x="${-112 * size}" y="${-h / 2}" width="${224 * size}" height="${h}"></rect>${label((n ? -4 : 7) - up)}
                ${live.lines.map((l, i) => svg`<text y="${(small ? 14 : 19) - up + i * (small ? 18 : 21)}">${l}</text>`)}
                ${badge && live.active ? svg`<g class="badge" transform="translate(${-112 * size} ${h / 2})"><rect x="0" y="0" width="${wide}" height="16"></rect><text x="${wide / 2}" y="12">${badge}</text></g>` : ''}`;
        } else if (shape === 'switch') {
            const ports = Math.min(52, Math.max(0, Math.floor(Number(node.ports) || 0)));
            const w = Math.max(156, ports * 16 + 60, name.length * 9 + 20) * size;
            const gap = Math.min(16, (w - 20) / Math.max(1, ports));
            body = svg`<rect class="shape" x="${-w / 2}" y="-21" width="${w}" height="42"></rect>${label(-3)}${Array.from({length: ports}, (_, i) =>
                svg`<rect class="port ${(live.ports ? live.ports[i] === true : i < Number(node.used)) ? 'on' : ''}" x="${(i - (ports - 1) / 2) * gap - 3.5}" y="6" width="7" height="8"></rect>`)}`;
        } else if (shape === 'pill') {
            const w = Math.max(120, name.length * 8.4 + 28) * size;
            body = svg`<rect class="shape" x="${-w / 2}" y="-16" width="${w}" height="32" rx="16"></rect>${label(5)}`;
        } else if (shape === 'cluster') {
            const layout = rings(live.items.length);
            const outer = ((layout.at(-1)?.[0] || 44) + 20) * size;
            let k = 0;
            // up to about 120 dots stand side by side, more get smaller
            const dot = Math.max(3, 6 * size) * Math.min(1, 120 / live.items.length);
            const dots = layout.map(([r, n], ring) => Array.from({length: n}, (_, i) => {
                const item = live.items[k++];
                const [dx, dy] = polar(r * size, i / n * 2 * Math.PI - Math.PI / 2 + ring * 0.13);
                const loud = item.state === 'warning' || item.state === 'critical';
                // the load of a guest makes its dot a little brighter: 0.7 … 1
                const glow = Number.isFinite(item.load) ? 0.7 + 0.3 * Math.sqrt(Math.min(1, Math.max(0, item.load))) : 0.85;
                return svg`<g transform="translate(${dx.toFixed(1)} ${dy.toFixed(1)})">
                    ${loud ? svg`<circle class="pulse ${item.state}" r="8"></circle>` : ''}
                    <circle class="dot ${item.state}" r="${loud ? Math.max(6, 9 * size) : dot.toFixed(2)}" opacity="${loud ? 1 : glow}"></circle>
                    <circle class="hit" r="${Math.max(7, 12 * size)}" @pointerenter="${e => this._show(e, item.name, item.text)}" @pointerleave="${() => { this._tip = null; }}"></circle></g>`;
            }));
            body = svg`<circle class="disc" r="${outer}"></circle>${layout.map(([r]) => svg`<circle class="orbit" r="${r * size}"></circle>`)}
                <g transform="scale(${size})"><circle class="hub" r="38"></circle>${this._icon(node.icon, 'dns')}</g>${dots}${label(outer + (small ? 18 : 24))}${lines(outer + (small ? 36 : 46))}`;
        } else {
            body = svg`<g transform="scale(${size})"><rect class="shape" x="-30" y="-30" width="60" height="60" transform="rotate(45)"></rect>${this._icon(node.icon, 'devices_other')}</g>${label(42 * size + (small ? 18 : 24))}${lines(42 * size + (small ? 35 : 46))}`;
        }
        const href = safeHref(node.href);
        const dim = this._way && !this._way.has(String(node.id)) ? 'dim' : '';
        return svg`<g class="${shape} ${small} ${dim} ${node.topic ? '' : 'silent'} ${live.active === false ? 'idle' : ''} is-${live.state}" transform="translate(${x} ${y})" data-node="${node.id || ''}">
            ${href ? svg`<g data-href="${href}" role="link" aria-label="${name}" tabindex="0" @click="${() => openHref(href)}"
                @keydown="${e => { if (e.key === 'Enter') openHref(href); }}">${body}</g>` : body}</g>`;
    }

    _lane(path, w, kind, v, more = '') {
        return svg`<g class="k${[1, 2, 3].includes(kind) ? kind : 1} ${more}"><path class="stream" d="${path}" stroke-width="${w.toFixed(1)}"></path>
            <path class="flow" d="${path}" stroke-width="${Math.max(2.2, w * 0.45).toFixed(1)}" style="animation-duration: ${Math.max(0.7, 2.6 - Math.log10(1 + v) * 1.1).toFixed(2)}s"></path></g>`;
    }

    /** Which step of a stream's way goes over this link, in either direction; -1: none. */
    _step(link, trace) {
        return trace.findIndex((id, i) => i < trace.length - 1 &&
            ((same(id, link.from) && same(trace[i + 1], link.to)) || (same(id, link.to) && same(trace[i + 1], link.from))));
    }

    /** One link with what flows over it: a lane per direction and kind, as wide as it is much. */
    _streams(link, d, [from, c, to], cut, ends, rates) {
        const list = this._available === false ? null : streams(this._value(link) ?? null);
        const wire = svg`<path class="wire" d="${d}" stroke-width="2"></path>`;
        const now = this._pick;
        if (now?.trace) {
            const step = this._step(link, now.trace);
            if (step < 0 || cut) return svg`<g class="dim ${cut ? 'cut' : ''}">${wire}</g>`;
            const back = same(now.trace[step], link.to);
            const w = streamWidth(now.value);
            return svg`<g class="picked" data-link="${link.from}-${link.to}">${wire}${this._lane(lane(from, c, to, 0, back), w, now.kind, now.value)}</g>`;
        }
        if (!list?.length || cut) return svg`<g class="${cut ? 'cut' : ''} ${now ? (now.kind === 0 && !list ? 'found' : 'dim') : ''}">${wire}</g>`;
        const total = list.reduce((sum, l) => sum + streamWidth(l.v) + 2, -2);
        let at = -total / 2;
        const lanes = list.map(l => {
            const w = streamWidth(l.v);
            const path = lane(from, c, to, at + w / 2, l.back);
            at += w + 2;
            return this._lane(path, w, l.kind, l.v, now && now.kind !== l.kind ? 'dim' : '');
        });
        const round = v => formatNumber(v, {digits: v < 10 ? 1 : 0});
        const sum = back => list.filter(l => l.back === back).reduce((n, l) => n + l.v, 0);
        const [name1, name2] = ends.map(n => n.label || n.id);
        const text = `→ ${round(sum(false))}  ← ${round(sum(true))} ${this.unit || ''}`;
        const all = now ? list.filter(l => l.kind === now.kind).reduce((n, l) => n + l.v, 0) : sum(false) + sum(true);
        if (all >= 0.05 && !flag(link.bare)) {
            const t = Math.min(1, Math.max(0, link.at === undefined || link.at === null || link.at === '' || Number.isNaN(Number(link.at)) ? 0.5 : Number(link.at)));
            const u = 1 - t;
            const [x, y] = [0, 1].map(k => u * u * from[k] + 2 * u * t * c[k] + t * t * to[k]);
            const label = round(all);
            const half = label.length * 4 + 7;
            rates.push(svg`<g class="rate" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><rect x="${-half}" y="-10" width="${half * 2}" height="20" rx="10"></rect><text y="5">${label}</text></g>`);
        }
        return svg`<g data-link="${link.from}-${link.to}">${wire}${lanes}<path class="reach" d="${d}" stroke-width="${Math.max(16, total)}"
            @pointermove="${e => { const box = this.getBoundingClientRect(); this._tip = {w: box.width, x: e.clientX - box.left, y: e.clientY - box.top, name: `${name1} – ${name2}`, text}; }}"
            @pointerleave="${() => { this._tip = null; }}"></path></g>`;
    }

    render() {
        const own = asList(this.nodes);
        const {nodes: all, links} = own.length || !window.feezal?.isEditor ? {nodes: own, links: asList(this.links)} : example;
        const nodes = all.slice(0, 200).flatMap(n => {
            if (!/\{[\w.-]+(:\d)?\}/.test(n.label || '')) return [n];
            const label = fillTemplate(n.label, this._available === false ? null : this._value(n));
            return label === fillTemplate(n.label, null) ? [] : [{...n, label}];
        });
        // by node, not by id: two nodes with the same id (or none yet) keep their own state
        const live = new Map(nodes.map(n => [n, this._live(n)]));
        const byId = new Map(nodes.filter(n => String(n.id ?? '') !== '').map(n => [String(n.id), n]));
        this._pick = pick.now?.trace && !links.some(l => this._step(l, pick.now.trace) >= 0) ? null : pick.now;
        this._way = this._pick?.trace ? new Set(this._pick.trace.map(String)) : null;
        const measured = links.some(l => l.topic) || this._way;
        const rates = [];
        const wires = links.map((l, i) => {
            const a = byId.get(String(l.from ?? ''));
            const b = byId.get(String(l.to ?? ''));
            if (!a || !b || a === b || (flag(l.optional) && !streams(this._available === false ? null : this._value(l) ?? null))) return '';
            const [x1, y1, x2, y2] = [...place(a), ...place(b)];
            const bend = (Number(l.bend) || 0) * 0.18;
            const c = [(x1 + x2) / 2 + bend * (y2 - y1), (y1 + y2) / 2 - bend * (x2 - x1)];
            const d = `M${x1} ${y1}Q${c[0]} ${c[1]} ${x2} ${y2}`;
            const cut = [a, b].some(n => live.get(n).state === 'critical' && !live.get(n).items.length);
            if (measured) return this._streams(l, d, [[x1, y1], c, [x2, y2]], cut, [a, b], rates);
            const width = Math.min(12, Math.max(1, Number(l.width) || 2));
            return svg`<g class="${cut ? 'cut' : ''}"><path class="wire" d="${d}" stroke-width="${width}"></path>
                <path class="flow" d="${d}" stroke-width="${width + 1}" style="animation-duration: ${1.3 + (i * 7 % 10) * 0.14}s"></path></g>`;
        });
        const t = this._tip;
        const drawn = nodes.filter(n => n.shape !== 'zone');
        // what the colours and dots say, in words: every node with its state, and what is wrong inside
        const words = drawn.map(n => {
            const {state, items} = live.get(n);
            const wrong = items.filter(i => ['warning', 'critical'].includes(i.state)).map(i => `${i.name ?? ''} ${i.state}`);
            return `${n.label || (n.id ?? '')}: ${state}${wrong.length ? ` (${wrong.join(', ')})` : ''}`;
        }).join(', ');
        // role img would hide the nodes that are links
        const role = drawn.some(n => safeHref(n.href)) ? 'group' : 'img';
        // near an edge the tip moves inwards, near the top it goes below
        const tip = t && `left: ${t.x}px; top: ${t.y}px; transform: translate(${-Math.min(1, Math.max(0, t.x / (t.w || 1))) * 100}%, ${t.y < 50 ? '16px' : 'calc(-100% - 14px)'})`;
        return html`<svg viewBox="0 0 ${W} ${H}" role="${role}" aria-label="${words}" @pointerleave="${() => { this._tip = null; }}"
                @click="${e => { if (pick.now && !e.target.closest?.('[data-href], [data-link]')) pick.set(null); }}">
                <defs><radialGradient id="halo"><stop offset="0" stop-color="var(--_c)" stop-opacity="0.42"></stop><stop offset="1" stop-color="var(--_c)" stop-opacity="0"></stop></radialGradient></defs>
                ${nodes.filter(n => n.shape === 'zone').map(n => this._zone(n))}${wires}${drawn.map(n => this._node(n, live.get(n)))}${rates}
            </svg>${t ? html`<div class="tip" style="${tip}">${t.name}${t.text ? html`<small>${t.text}</small>` : ''}</div>` : ''}`;
    }
}

customElements.define('feezal-element-hud-topology', FeezalElementHudTopology);
export {FeezalElementHudTopology};
