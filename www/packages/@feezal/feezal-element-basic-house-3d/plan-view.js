// The 2D floor plan of the 3D house: what the element draws where WebGL 2 is missing (or `mode` is 2d). No
// three.js — an SVG per storey from the room polygons and the pieces of the house file (runtime/plan.js), with the
// bound devices' states in the same vocabulary as the 3D view: lamps that are on glow, rooms take the layer's
// tint, doors and windows that are open take the accent colour, a lowered blind covers its window, an unlocked
// lock is drawn in the warning colour, a switched-on device in the accent colour.
//
// Rooms and bound pieces are buttons (focusable, Enter/Space act like a tap, Shift+Enter like a long press); the
// element handles the events (data-room, data-piece, data-storey).
import {html, svg, nothing} from 'lit';
import {FN, roomTints, nodesOf, isLight, lightState, isAwning, awningOut} from './bindings.js';
import {storeyBounds} from './runtime/plan.js';
import {roomFloor} from './runtime/floors.js';
import {autoLook} from './format.js';
import {daysText, isBags, hasLabel, gather, ringShare, word} from './collection.js';

const CM = 100; // the plan is drawn in centimetres: some browsers clamp font sizes below a pixel

/** "rgb(1, 2, 3)" / "rgba(…)" / "#abc" → [r, g, b] 0..255, or null. */
export function parseCss(c) {
    if (!c) return null;
    let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(c);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
    if (!m) return null;
    const h = m[1].length === 3 ? [...m[1]].map(x => x + x).join('') : m[1];
    const n = parseInt(h, 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
}

const rgb = a => `rgb(${a.map(x => Math.round(x)).join(', ')})`;
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

/** The fill and opacity of a room's tint (roomTints entry), given the theme's colours resolved to rgb(). */
export function tintFill(t, colors = {}) {
    const c = role => parseCss(colors[role]);
    if (t.kind === 'light') {
        const base = c('light') || [255, 198, 109];
        const list = t.colors.map(x => (x ? x.map(v => v * 255) : base));
        const avg = list.reduce((s, x) => s.map((v, i) => v + x[i] / list.length), [0, 0, 0]);
        return {fill: rgb(avg), opacity: 0.25 + 0.35 * t.level};
    }
    if (t.kind === 'temperature') {
        const cold = c('cold') || [33, 150, 243], comfort = c('comfort') || [76, 175, 80], warm = c('warm') || [244, 67, 54];
        const f = t.fraction;
        return {fill: rgb(f < 0.5 ? mix(cold, comfort, f * 2) : mix(comfort, warm, (f - 0.5) * 2)), opacity: 0.45};
    }
    return {fill: 'var(--feezal-house-3d-accent-color)', opacity: 0.35};
}

/** A device's state in words (the plan's labels and the room panel's plain rows). `awning`: it moves one, which counts from in to out. */
export function stateText(fn, st, awning = false) {
    if (awning) return awningOut(st) === null ? '' : awningOut(st) > 0 ? `out ${awningOut(st)} %` : 'in';
    switch (fn) {
        case FN.light:
            return st.on ? `on${st.level < 1 ? ` ${Math.round(st.level * 100)} %` : ''}` : 'off';
        case FN.contact:
            return st.contact || '';
        case FN.blind:
        case FN.garage:
            return st.position === null || st.position === undefined ? '' : st.position > 0 ? `open ${st.position} %` : 'closed';
        case FN.lock:
            return st.lock || '';
        case FN.presence:
            return st.active ? 'present' : 'nobody';
        case FN.temperature:
            return st.value === null || st.value === undefined ? '' : `${st.value} °`;
        case FN.collection:
            return daysText(st.days);
        default:
            return st.known ? (st.on ? 'on' : 'off') : '';
    }
}

/** A room's outline without its holes, as an SVG path (fill-rule evenodd). */
const outline = r => [r.polygon, ...r.holes].map(ring => `M${ring.map(([x, z]) => `${x * CM},${z * CM}`).join('L')}Z`).join('');

const pts = poly => poly.map(([x, z]) => `${x * CM},${z * CM}`).join(' ');

/** A piece's footprint as a rotated rectangle: the transform and the size, in plan units. */
function footprint(p) {
    const [x, , z] = p.position || [0, 0, 0];
    const [w, , d] = p.size || [0.5, 0, 0.5];
    const deg = ((p.angle || 0) * 180) / Math.PI;
    return {transform: `translate(${x * CM} ${z * CM}) rotate(${deg})`, w: Math.max(w, 0.05) * CM, d: Math.max(d, 0.05) * CM};
}

/** Where an awning lies in its footprint at `out` (0 … 1), in the footprint's own axes: {y, d}. */
function awningExtent(p, fp, out) {
    const [x, , z] = Array.isArray(p.awning.travel) ? p.awning.travel : [0, 0, 0], a = p.angle || 0;
    const way = (z * Math.cos(a) - x * Math.sin(a)) * CM; // along the footprint's depth
    const d = Math.max(0.05 * CM, fp.d - Math.abs(way) * (1 - Math.max(0, Math.min(1, out))));
    return {y: way < 0 ? fp.d / 2 - d : -fp.d / 2, d};
}

/**
 * The plan of one storey as an SVG.
 * o: {plan, storey (index), defs, states (Map id → state), layer, range, colors, interactive, labels, size: [w, h] px,
 *     look, floors (parseFloors' result), faint: bags that are not out are drawn faintly (the editor)} — in the natural look every room is filled with its floor's colour.
 */
export function storeyPlan(o) {
    const {plan, storey, defs = [], states = new Map(), interactive = true} = o;
    // "pick in the house" (editor): every piece can be tapped, the picked ones are marked
    const picked = o.picked instanceof Set ? o.picked : null;
    const levels = plan.levels.filter(l => l.storey === storey);
    // refuse bins stand in the garden, which the plan leaves out — but not those whose collection is known of
    const bins = new Map(); // piece id → its device
    for (const d of defs) if (d.fn === FN.collection) for (const n of nodesOf(d)) if (!bins.has(n)) bins.set(n, d);
    // … and not an awning with a device
    const awnings = new Set(defs.filter(d => d.fn === FN.blind).flatMap(nodesOf).filter(n => isAwning(plan.index.piece(n))));
    const garden = p => bins.has(p.id) || awnings.has(p.id);
    const b = storeyBounds(plan, storey, levels.flatMap(l => l.pieces).filter(garden));
    if (!b) return html`<div class="plan-empty">This storey has no rooms.</div>`;
    const m = 0.4;
    const span = Math.max(b[2] - b[0], b[3] - b[1], 1);
    const vb = [(b[0] - m) * CM, (b[1] - m) * CM, (b[2] - b[0] + 2 * m) * CM, (b[3] - b[1] + 2 * m) * CM];
    // room names at about 12 px on screen, when the size the plan is drawn at is known
    const scale = o.size ? Math.min(o.size[0] / vb[2], o.size[1] / vb[3]) : 0;
    const font = scale > 0 ? Math.min(12 / scale, (span * CM) / 8) : Math.max(18, Math.min(45, (span * CM) / 22));
    // the garden lies under the house: outdoor areas first, the larger ones below
    const rooms = levels.flatMap(l => l.rooms).sort((x, y) => Number(!!y.outdoor) - Number(!!x.outdoor) || (x.outdoor ? (y.area || 0) - (x.area || 0) : 0));
    const pieces = levels.flatMap(l => l.pieces).filter(p => p.group !== 'outdoor' || garden(p))
        // bags that are not out are not there (in the editor: faint)
        .filter(p => o.faint || picked || !bins.has(p.id) || !isBags(p) || states.get(bins.get(p.id).id)?.out);
    const tints = roomTints(defs, states, plan.index, {layer: o.layer, range: o.range});
    const byNode = new Map();
    for (const d of defs) for (const n of nodesOf(d)) byNode.set(n, [...(byNode.get(n) || []), d]);
    const tab = interactive ? '0' : '-1';
    // the natural look: the room's floor colour, and its name in an ink that reads on it
    const natural = o.look === 'natural' || ((o.look || 'auto') === 'auto' && autoLook(plan.house) === 'natural');
    const storeyId = plan.storeys[storey]?.id ?? null;
    const floorOf = r => {
        if (!natural) return null;
        const fill = roomFloor(r, o.floors, storeyId).color;
        const [cr, cg, cb] = parseCss(fill);
        return {fill, ink: 0.299 * cr + 0.587 * cg + 0.114 * cb > 140 ? 'rgba(0, 0, 0, 0.62)' : 'rgba(255, 255, 255, 0.85)'};
    };
    const roomLabel = r => {
        const t = tints.get(r.id);
        const what = !t ? '' : t.kind === 'light' ? ', lights on' : t.kind === 'presence' ? ', somebody there' : '';
        return `${r.name || 'Room'}${what}`;
    };
    const shape = (r, cls, style) => (r.holes?.length ? svg`<path class="${cls}" d="${outline(r)}" fill-rule="evenodd" style="${style}"></path>`
        : svg`<polygon class="${cls}" points="${pts(r.polygon)}" style="${style}"></polygon>`);
    const pieceState = p => {
        const ds = byNode.get(p.id) || [];
        const out = {};
        for (const d of ds) {
            const st = states.get(d.id);
            if (!st) continue;
            // a switch on lamps lights them like a light; a lamp two devices drive is on when either is
            if (isLight(d, plan.index)) {
                if (!out.light?.on) out.light = lightState(d, st);
            } else {
                out[d.fn] = st;
            }
        }
        return {ds, st: out};
    };
    const pieceLabel = (p, ds) => {
        const name = ds[0]?.label || p.name || p.kind;
        const words = ds.map(d => stateText(d.fn, states.get(d.id) || {}, awnings.has(p.id) && d.fn === FN.blind)).filter(Boolean);
        return `${name}${words.length ? `: ${words.join(', ')}` : ''}`;
    };
    return html`<svg class="plan-svg ${picked ? 'picking' : ''}" viewBox="${vb.join(' ')}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="${plan.storeys[storey]?.name || 'Storey'}">
        ${rooms.map(r => {
            const t = tints.get(r.id);
            const f = t ? tintFill(t, o.colors) : null;
            const floor = floorOf(r);
            return svg`<g class="room" data-room="${r.id}" tabindex="${tab}" role="${interactive ? 'button' : nothing}" aria-label="${roomLabel(r)}">
                ${shape(r, 'base', floor ? `fill: ${floor.fill}` : nothing)}
                ${f ? shape(r, 'tint', `fill: ${f.fill}; fill-opacity: ${f.opacity}`) : nothing}
                ${o.labels !== false && r.centre && fits(r, font) ? svg`<text class="name" x="${r.centre[0] * CM}" y="${r.centre[2] * CM}" style="font-size: ${font}px${floor ? `; fill: ${floor.ink}` : ''}">${r.name || ''}</text>` : nothing}
            </g>`;
        })}
        ${pieces.map(p => {
            const {ds, st} = pieceState(p);
            const fp = footprint(p);
            const bound = ds.length > 0;
            const attrs = bound || (picked && interactive) ? {tab: picked ? '0' : tab, label: bound ? pieceLabel(p, ds) : p.name || p.kind} : null;
            const cls = ['piece', p.kind, bound ? 'bound' : '', picked?.has(p.id) ? 'picked' : ''];
            let mark;
            if (p.kind === 'light') {
                const on = st.light?.on;
                const r = Math.max(12, Math.min(fp.w, fp.d) / 2);
                const color = st.light?.color ? rgb(st.light.color.map(v => v * 255)) : 'var(--feezal-house-3d-light-color)';
                if (on) cls.push('on');
                mark = svg`${on ? svg`<circle class="glow" r="${r * 3}" style="fill: ${color}; fill-opacity: ${0.18 + 0.3 * (st.light.level ?? 1)}"></circle>` : nothing}
                    <circle class="mark" r="${r}" style="${on ? `fill: ${color}` : ''}"></circle>`;
                return pieceG(p, cls, `translate(${(p.position?.[0] || 0) * CM} ${(p.position?.[2] || 0) * CM})`, mark, attrs);
            }
            if (p.kind === 'door' || p.kind === 'window') {
                const c = st.contact?.contact;
                if (c === 'open' || c === 'tilted') cls.push('open');
                if (st.lock?.lock === 'unlocked') cls.push('unlocked');
                if (st.lock?.lock === 'jammed') cls.push('jammed');
                const pos = (st.blind || st.garage)?.position;
                const closed = pos === null || pos === undefined ? 0 : 1 - Math.max(0, Math.min(100, pos)) / 100;
                mark = svg`<rect class="mark" x="${-fp.w / 2}" y="${-fp.d / 2}" width="${fp.w}" height="${fp.d}"></rect>
                    ${closed > 0.01 ? svg`<rect class="blind" x="${-fp.w / 2}" y="${-fp.d / 2}" width="${fp.w * closed}" height="${fp.d}"></rect>` : nothing}`;
                return pieceG(p, cls, fp.transform, mark, attrs);
            }
            if (!bound && !attrs) return svg`<rect class="furniture" transform="${fp.transform}" x="${-fp.w / 2}" y="${-fp.d / 2}" width="${fp.w}" height="${fp.d}"></rect>`;
            if ((st.switch || st.device)?.on) cls.push('on');
            if (awnings.has(p.id)) {
                // as far as it is out, from the wall; the line is where it ends when all is out
                const {y, d} = awningExtent(p, fp, (awningOut(st.blind) ?? (p.awning.state ?? 0) * 100) / 100);
                cls.push('awning');
                mark = svg`<rect class="reach" x="${-fp.w / 2}" y="${-fp.d / 2}" width="${fp.w}" height="${fp.d}"></rect>
                    <rect class="mark" x="${-fp.w / 2}" y="${y}" width="${fp.w}" height="${d}"></rect>`;
                return pieceG(p, cls, fp.transform, mark, attrs);
            }
            const due = st.collection;
            if (due && isBags(p) && !due.out) cls.push('away');
            // a bin fills from its front to its back as its collection comes nearer
            const filled = due && !isBags(p) ? due.fill || 0 : 0;
            // furniture that moves: an open wardrobe, a curtain as far as it is drawn
            if (st.contact?.contact === 'open' || st.contact?.contact === 'tilted') cls.push('open');
            const drawn = Number.isFinite(st.blind?.position) ? 1 - Math.max(0, Math.min(100, st.blind.position)) / 100 : 0;
            mark = svg`<rect class="mark" x="${-fp.w / 2}" y="${-fp.d / 2}" width="${fp.w}" height="${fp.d}"></rect>
                ${drawn > 0.01 ? svg`<rect class="blind" x="${-fp.w / 2}" y="${-fp.d / 2}" width="${fp.w * drawn}" height="${fp.d}"></rect>` : nothing}
                ${filled > 0 ? svg`<rect class="fill" x="${-fp.w / 2}" y="${fp.d / 2 - fp.d * filled}" width="${fp.w}" height="${fp.d * filled}"></rect>` : nothing}`;
            return pieceG(p, cls, fp.transform, mark, attrs);
        })}
        ${picked ? nothing : dueLabels(pieces.filter(p => bins.has(p.id)), p => ({name: bins.get(p.id).label || p.name || word('bin'), st: states.get(bins.get(p.id).id)}), {font: scale > 0 ? 14 / scale : font, interactive, tab, overview: o.overview, vb})}
    </svg>`;
}

/**
 * The labels of the bins that are due soon: one bin's on its symbol; those that would cover each other are gathered to one,
 * which stands above the symbols and leaves them to be seen.
 */
function dueLabels(pieces, of, {font, interactive, tab, overview, vb}) {
    // the upper edge of a symbol, turned as it is
    const reach = p => (Math.abs(Math.sin(p.angle || 0)) * (p.size?.[0] || 0) + Math.abs(Math.cos(p.angle || 0)) * (p.size?.[2] || 0)) / 2;
    const inside = l => (l.w < vb[2] ? Math.max(vb[0] + l.w / 2, Math.min(vb[0] + vb[2] - l.w / 2, l.x)) : l.x);
    const items = pieces.map(p => ({p, ...of(p)})).filter(({p, st}) => hasLabel(st, {overview, bags: isBags(p)}))
        .map(({p, st, name}) => ({id: p.id, name, days: st.days, x: p.position[0] * CM, y: p.position[2] * CM + font, above: (p.position[2] - reach(p)) * CM - font / 3}));
    return gather(items, {font, gap: font / 4}).map(l => ({...l, x: inside(l)})).map(l => {
        let y = l.y - l.h + font * 0.25;
        const bare = l.rows.length === 1 && l.rows[0].ring && !l.rows[0].text;
        const label = l.rows.map(r => `${[...new Set(l.items.filter(i => i.days === r.days).map(i => i.name))].join(' + ')}: ${daysText(r.days)}`).join('; ');
        return svg`<g class="due-label" data-due="${JSON.stringify(l.items.map(i => i.id))}" tabindex="${tab}" role="${interactive ? 'button' : nothing}" aria-label="${label}">
            ${bare ? nothing : svg`<rect x="${l.x - l.w / 2}" y="${l.y - l.h}" width="${l.w}" height="${l.h}" rx="${font}"></rect>`}
            ${l.rows.map(r => {
                const h = (r.ring ? (bare ? 2.1 : 2.2) : 1.5) * font;
                const middle = bare ? l.y - l.h / 2 : y + h / 2;
                y += h;
                const left = bare ? l.x : l.x - l.w / 2 + font * 1.7;
                return svg`${r.ring ? svg`<g class="due-ring" transform="translate(${left} ${middle}) scale(${font / 19})">
                        <circle class="disc" r="20"></circle><circle class="track" r="16.5"></circle>
                        <circle class="left" r="16.5" pathLength="100" stroke-dasharray="${ringShare(r.days) * 100} 100" transform="rotate(-90)"></circle>
                        <text style="font-size: 19px">${r.days}</text></g>` : nothing}
                    ${r.text ? svg`<text x="${r.ring ? left + font * 1.4 : l.x - l.w / 2 + font * 0.75}" y="${middle}" style="font-size: ${font}px">${r.text}</text>` : nothing}`;
            })}
        </g>`;
    });
}

/** Does a room's name fit into the room at this font size (a rough width: 0.55 em a letter)? */
function fits(r, font) {
    const xs = r.polygon.map(p => p[0] * CM);
    return (r.name || '').length * font * 0.55 <= Math.max(...xs) - Math.min(...xs);
}

function pieceG(p, cls, transform, mark, attrs) {
    if (!attrs) return svg`<g class="${cls.filter(Boolean).join(' ')}" transform="${transform}">${mark}</g>`;
    return svg`<g class="${cls.filter(Boolean).join(' ')}" transform="${transform}" data-piece="${p.id}" tabindex="${attrs.tab}" role="button" aria-label="${attrs.label}">${mark}</g>`;
}

/**
 * The whole plan view: in the house state every storey side by side (a tap opens it), in a storey state that
 * storey's plan. o: storeyPlan's options + {state: 'house' | storey id}.
 */
export function planView(o) {
    const {plan, state} = o;
    const i = plan.storeys.findIndex(s => s.id === state);
    if (i >= 0 || plan.storeys.length === 1) {
        return html`<div class="plan one">${storeyPlan({...o, storey: Math.max(0, i)})}</div>`;
    }
    const list = [...plan.storeys.keys()].reverse();
    return html`<div class="plan all">
        ${list.map(si => html`<button class="storey-card" data-storey="${plan.storeys[si].id}" aria-label="Open ${plan.storeys[si].name}">
            <span class="caption">${plan.storeys[si].name}</span>
            ${storeyPlan({...o, storey: si, interactive: false, labels: false, overview: true})}
        </button>`)}
    </div>`;
}
