// Bindings of the 3D house: which device drives which room or piece, and the live state of each.
//
// No three.js here — the element, its inspector and the unit tests use this module; the view only receives the
// states. A binding keeps the attributes a feezal card of its function would carry after the discovery stamped
// it (`attrs`), together with that card's tag. So the very same wiring serves three things: the behaviour
// controllers (light, contact, cover, lock, sensor, climate) read their topics from `attrs` through a small
// stand-in host and drive the 3D state; the room panel creates the card itself from `tag` + `attrs`; and a
// re-stamp from the discovery replaces `attrs` without touching the rest.
//
// The `bindings` attribute (JSON):
//   {
//     rooms:   {<room id>: {area: 'Living room', view: ''}},       area from the discovery, or typed by hand
//     devices: [{id, nodes, room, fn, tag, label, discovery, component, deviceClass, attrs}]
//   }
// `nodes` are the ids of the pieces (lamps, doors, windows, furniture) the device drives — one light may drive all
// the lamps of a room —, none for a device of the room as a whole. Bindings written before 0.5.0 have one `node`;
// it is read as a list of one and written as `nodes`. A piece follows one device of a function (a door may have a
// contact and a lock, not two contacts).
// `room` is the room the device belongs to (the panel and the per-storey summary use it). Ids are the stable ids
// of the house file, so a re-import after moving furniture keeps every binding.
import {getMessageProperty, payloadMatch} from '@feezal/feezal-element';
import {LightController} from '@feezal/feezal-controller-light';
import {ContactController} from '@feezal/feezal-controller-contact';
import {CoverController} from '@feezal/feezal-controller-cover';
import {LockController} from '@feezal/feezal-controller-lock';
import {SensorController} from '@feezal/feezal-controller-sensor';
import {ClimateController} from '@feezal/feezal-controller-climate';
import {parseCollection, collectionState, nextChange} from './collection.js';

/** The functions a binding can have, and what each shows in 3D. */
export const FN = Object.freeze({
    light: 'light', // the lamp glows, its room takes the tint, a pool of light on the floor
    switch: 'switch', // a switched device: the piece glows when on (a TV, a speaker)
    contact: 'contact', // a door or window: the leaf turns, or tilts
    blind: 'blind', // a pane over the window, lowered by the position; an awning goes out and in with it (see isAwning)
    garage: 'garage', // a garage door or gate: a pane like a blind; acts only after a confirmation
    lock: 'lock', // a door lock: coloured when unlocked or jammed; acts only after a confirmation
    presence: 'presence', // motion, occupancy, presence of a room
    temperature: 'temperature', // a room's temperature (a sensor, or a thermostat's actual temperature)
    collection: 'collection', // a refuse bin: how full it is drawn says how near its collection is (see below)
    device: 'device', // anything else: shown in the room panel only
});

/** Functions whose tap asks first. */
export const CONFIRM = new Set([FN.lock, FN.garage]);

const OPENING_CLASSES = new Set(['door', 'window', 'garage_door', 'opening']);
const PRESENCE_CLASSES = new Set(['motion', 'occupancy', 'presence', 'moving']);
const GARAGE_CLASSES = new Set(['garage', 'gate']);

/** The function of a discovered entity ({component, config: {device_class}}). */
export function functionOf(entity) {
    const c = entity?.component;
    const dc = entity?.config?.device_class || entity?.deviceClass || '';
    switch (c) {
        case 'light':
            return FN.light;
        case 'switch':
            return FN.switch;
        case 'lock':
            return FN.lock;
        case 'cover':
            return GARAGE_CLASSES.has(dc) ? FN.garage : FN.blind;
        case 'climate':
        case 'water_heater':
            return FN.temperature;
        case 'sensor':
            return dc === 'temperature' ? FN.temperature : FN.device;
        case 'binary_sensor':
            if (OPENING_CLASSES.has(dc)) return FN.contact;
            if (PRESENCE_CLASSES.has(dc)) return FN.presence;
            return FN.device;
        default:
            return FN.device;
    }
}

/** Which pieces a function may be bound to (kinds of the house file); empty: rooms only. */
export const NODE_KINDS = Object.freeze({
    [FN.light]: ['light'],
    [FN.switch]: ['furniture', 'light'],
    [FN.contact]: ['door', 'window'],
    [FN.blind]: ['window', 'door'],
    [FN.garage]: ['door'],
    [FN.lock]: ['door'],
    [FN.presence]: [],
    [FN.temperature]: [],
    [FN.collection]: ['furniture'],
    [FN.device]: ['furniture', 'light'],
});

// The function `collection` — when a refuse bin is collected next. Its attributes:
//   subscribe         one topic: the date of the next collection as YYYY-MM-DD, an ISO timestamp, epoch milliseconds, or
//                     the number of days left (parseCollection in collection.js tells them apart). Empty: none is known.
//                     A date in the past is as good as none.
//   message-property  where the value is in a JSON message; without it `val`, `state` or `value` of an object is read
//   cycle             days from one collection to the next, for the level (default 14)
//   collection-time   the time of the day the lorry comes (default 6:00): bags are put out 24 hours before
// A piece the house file calls a bin (`waste`, format.js) is offered it first in the inspector, any other furniture can
// have it by hand.

// Furniture that moves (`moves`, runtime/moving.js) can be driven by what drives a window: a curtain or a screen by a
// cover, a wardrobe door or a drawer by a contact.
const CLOTH = new Set(['roll', 'gather']);

// An awning in front of the house (`awning`, runtime/awning.js) follows a cover like a blind: 0 … 100 % is in … out, and
// "open" brings it out. The covers' own attribute `invert` turns that round for a device whose 100 % — and "open" — is in:
// the card in the details shows the same number then. (An awning is not `shutter.kind: 'awning'`, the cloth blind of a window.)

/** Does the file say how this piece goes out and in? */
export const isAwning = piece => !!piece?.awning && typeof piece.awning === 'object';

/** How far out a cover's state has an awning (0 … 100), or null. */
export const awningOut = st => (Number.isFinite(st?.position) ? (st.invert ? 100 - st.position : st.position) : null);

/** Is it an awning that a binding moves? */
export const drivesAwning = (def, index) => def.fn === FN.blind && nodesOf(def).some(n => isAwning(index?.piece(n)));

/** Can a device of this function drive this piece: by its kind, or because it moves that way? */
export function suits(piece, fn) {
    if (NODE_KINDS[fn]?.includes(piece.kind)) return true;
    if (!piece.moves?.length) return false;
    const cloth = piece.moves.some(m => CLOTH.has(m));
    return (fn === FN.blind && cloth) || (fn === FN.contact && !cloth);
}

/**
 * The pieces a binding drives: `nodes` (since 0.5.0 a device may drive several pieces, e.g. one light for all the
 * lamps of a room); a binding written before has the single `node`. Always a fresh array.
 */
export function nodesOf(def) {
    if (Array.isArray(def?.nodes)) return [...def.nodes];
    return def?.node ? [def.node] : [];
}

/** Set the pieces of a binding (`node` mirrors the first one, for readers of one piece). */
export function setNodes(def, list) {
    const nodes = [...new Set((list || []).filter(x => typeof x === 'string' && x))];
    def.nodes = nodes;
    def.node = nodes[0] || null;
    return def;
}

/**
 * Another binding of the same function that already drives `pieceId`, or null: a piece is driven by one device of
 * a function (a lamp by one light; a door may still have its contact and its lock).
 */
export function pieceOwner(bindings, pieceId, fn, exceptId = null) {
    return (bindings?.devices || []).find(d => d.id !== exceptId && d.fn === fn && nodesOf(d).includes(pieceId)) || null;
}

export function emptyBindings() {
    return {rooms: {}, devices: []};
}

/** Parse the attribute; anything malformed yields an empty, valid structure. */
export function parseBindings(value) {
    const out = emptyBindings();
    if (!value) return out;
    let v;
    try {
        v = typeof value === 'string' ? JSON.parse(value) : value;
    } catch {
        return out;
    }
    if (!v || typeof v !== 'object') return out;
    if (v.rooms && typeof v.rooms === 'object' && !Array.isArray(v.rooms)) {
        for (const [id, r] of Object.entries(v.rooms)) {
            if (!r || typeof r !== 'object') continue;
            const room = {};
            if (typeof r.area === 'string' && r.area) room.area = r.area;
            if (typeof r.view === 'string' && r.view) room.view = r.view;
            if (Object.keys(room).length) out.rooms[id] = room;
        }
    }
    if (Array.isArray(v.devices)) {
        const seen = new Set();
        for (const d of v.devices) {
            if (!d || typeof d !== 'object' || !d.attrs || typeof d.attrs !== 'object') continue;
            const fn = Object.values(FN).includes(d.fn) ? d.fn : FN.device;
            let id = typeof d.id === 'string' && d.id ? d.id : `d${out.devices.length + 1}`;
            while (seen.has(id)) id += '_';
            seen.add(id);
            const attrs = {};
            for (const [k, val] of Object.entries(d.attrs)) if (val !== null && val !== undefined) attrs[k] = String(val);
            const list = Array.isArray(d.nodes) ? d.nodes : typeof d.node === 'string' && d.node ? [d.node] : [];
            const nodes = [...new Set(list.filter(x => typeof x === 'string' && x))];
            out.devices.push({
                id, fn, attrs,
                nodes,
                node: nodes[0] || null,
                room: typeof d.room === 'string' && d.room ? d.room : null,
                tag: typeof d.tag === 'string' && /^feezal-element-[a-z0-9-]+$/.test(d.tag) ? d.tag : null,
                label: typeof d.label === 'string' ? d.label : '',
                discovery: typeof d.discovery === 'string' ? d.discovery : '',
                component: typeof d.component === 'string' ? d.component : '',
                deviceClass: typeof d.deviceClass === 'string' ? d.deviceClass : '',
            });
        }
    }
    return out;
}

/** The attribute value; '' when nothing is bound. Empty fields are left out to keep the saved page lean. */
export function serializeBindings(b) {
    const rooms = {};
    for (const [id, r] of Object.entries(b?.rooms || {})) {
        const x = {};
        if (r?.area) x.area = r.area;
        if (r?.view) x.view = r.view;
        if (Object.keys(x).length) rooms[id] = x;
    }
    const devices = (b?.devices || []).map(d => {
        const x = {id: d.id, fn: d.fn};
        // the pieces are written as `nodes`, also for a binding read with the old single `node`
        const nodes = nodesOf(d);
        if (nodes.length) x.nodes = nodes;
        for (const k of ['room', 'tag', 'label', 'discovery', 'component', 'deviceClass']) if (d[k]) x[k] = d[k];
        x.attrs = d.attrs || {};
        return x;
    });
    if (!Object.keys(rooms).length && !devices.length) return '';
    return JSON.stringify({rooms, devices});
}

/** A fresh device id not used in `b`. */
export function nextDeviceId(b) {
    const used = new Set((b?.devices || []).map(d => d.id));
    let i = used.size + 1;
    while (used.has(`d${i}`)) i++;
    return `d${i}`;
}

// ─── names ────────────────────────────────────────────────────────────────────

/** Fold a name for matching: lower case, no accents, umlauts spelled out, only letters and digits. */
export function foldName(s) {
    return String(s ?? '')
        .toLowerCase()
        .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

/** The area among `areas` that names this room (equal after folding, or one containing the other); else null. */
export function matchArea(roomName, areas) {
    const r = foldName(roomName);
    if (!r) return null;
    const list = [...new Set(areas.filter(Boolean))];
    const exact = list.find(a => foldName(a) === r);
    if (exact) return exact;
    const partial = list.filter(a => {
        const f = foldName(a);
        return f && (f.includes(r) || r.includes(f));
    });
    return partial.length === 1 ? partial[0] : null;
}

/** How well a device label fits a piece name: shared words, 0 when none. */
export function nameScore(a, b) {
    const wa = new Set(foldName(a).split(' ').filter(w => w.length > 2));
    const wb = foldName(b).split(' ').filter(w => w.length > 2);
    let n = 0;
    for (const w of wb) if (wa.has(w) || [...wa].some(x => x.startsWith(w) || w.startsWith(x))) n++;
    return n;
}

// ─── the house index (from the GLB's extras; built by the view, used by the inspector) ─────────────────────

/** Is a point [x, z] inside a polygon — and in none of its holes (rings like the polygon)? */
const pointInPolygon = ([x, z], poly, holes = null) => {
    if (holes?.some(h => pointInPolygon([x, z], h))) return false;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i], [xj, zj] = poly[j];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
};
export {pointInPolygon};

/**
 * The rooms and pieces of a house, flat. `levels`: [{id, storey, rooms: [room extras], pieces: [piece extras]}].
 * Doors and windows stand in walls, so they belong to no room in the file; here they get the rooms on either
 * side of them (`rooms`), found a little in front of and behind the piece.
 * @returns {{rooms: object[], pieces: object[], room: (id) => object, piece: (id) => object}}
 */
export function buildIndex(levels) {
    const rooms = [];
    const pieces = [];
    for (const lv of levels) {
        for (const r of lv.rooms || []) {
            if (!r?.id || !Array.isArray(r.polygon)) continue;
            rooms.push({id: r.id, name: r.name || r.id, level: lv.id, storey: lv.storey ?? null, polygon: r.polygon, centre: r.centre, floorElevation: r.floorElevation ?? 0, area: r.area ?? 0, ...(r.holes?.length ? {holes: r.holes} : {}), ...(r.floor ? {floor: r.floor} : {}), ...(typeof r.outdoor === 'boolean' ? {outdoor: r.outdoor} : {})});
        }
    }
    for (const lv of levels) {
        const here = rooms.filter(r => r.level === lv.id);
        for (const p of lv.pieces || []) {
            if (!p?.id) continue;
            const x = {...p, level: lv.id, storey: lv.storey ?? null};
            if (x.kind === 'door' || x.kind === 'window') {
                const [px, , pz] = p.position || [0, 0, 0];
                const a = p.angle || 0;
                const d = (p.size?.[2] || 0.2) / 2 + 0.25;
                // the piece's depth axis in the plan (y) → GL (x, z)
                const nx = -Math.sin(a), nz = Math.cos(a);
                const sides = [[px + nx * d, pz + nz * d], [px - nx * d, pz - nz * d]];
                x.rooms = sides.map(pt => here.find(r => pointInPolygon(pt, r.polygon, r.holes))?.id ?? null);
                x.room = x.room || x.rooms.find(Boolean) || null;
                x.inside = x.rooms[0] ? 1 : x.rooms[1] ? -1 : 0; // which side of the depth axis is indoors
            }
            pieces.push(x);
        }
    }
    const byRoom = new Map(rooms.map(r => [r.id, r]));
    const byPiece = new Map(pieces.map(p => [p.id, p]));
    return {rooms, pieces, room: id => byRoom.get(id) ?? null, piece: id => byPiece.get(id) ?? null};
}

/** The pieces of a room a function can be bound to. */
export function candidateNodes(index, roomId, fn) {
    return index.pieces.filter(p => suits(p, fn) && (p.room === roomId || p.rooms?.includes(roomId)));
}

/**
 * The best piece for a device in a room: the only candidate, else the best name match, else null. Pieces in
 * `taken` (already bound to a device of the same function) are passed over.
 */
export function proposeNode(index, roomId, fn, label, taken = new Set(), deviceClass = '') {
    let list = candidateNodes(index, roomId, fn).filter(p => !taken.has(p.id));
    // an awning goes to the awning: of this room, else to one in front of the house — but the cloth blind of a window here
    // may be meant as well, then the name decides
    if (fn === FN.blind && deviceClass === 'awning') {
        const awnings = index.pieces.filter(p => isAwning(p) && !taken.has(p.id) && (!p.room || p.room === roomId))
            .map(p => ({p, s: nameScore(label, p.name) + (p.room ? 100 : 0)})).sort((a, b) => b.s - a.s);
        const cloth = list.some(p => p.shutter?.kind === 'awning');
        if (awnings.length && (!cloth || awnings[0].s > 0)) return awnings[0].p.id;
    }
    // furniture that moves only where the device means it — by its name (the room's aside) or as a curtain — or where a
    // cover has nothing else left: a room with a window and a curtain in front of it still gives its blind the window
    const moving = list.filter(p => !NODE_KINDS[fn].includes(p.kind));
    if (moving.length) {
        list = list.filter(p => !moving.includes(p));
        const inRoom = new Set(foldName(index.room(roomId)?.name).split(' '));
        const own = foldName(label).split(' ').filter(w => !inRoom.has(w)).join(' ');
        const best = l => l.map(p => ({p, s: nameScore(own, p.name)})).sort((a, b) => b.s - a.s)[0];
        const meant = best(moving);
        if (meant.s > (best(list)?.s ?? 0)) return meant.p.id;
        const curtains = fn === FN.blind ? moving.filter(p => p.moves.includes('gather')) : [];
        if (curtains.length === 1 && (deviceClass === 'curtain' || !list.length)) return curtains[0].id;
    }
    if (fn === FN.contact && (deviceClass === 'door' || deviceClass === 'window')) {
        const same = list.filter(p => p.kind === deviceClass);
        if (same.length) list = same;
    }
    if (fn === FN.garage) {
        const g = list.filter(p => /garage|tor\b|gate/i.test(`${p.name} ${p.catalogId || ''}`));
        if (g.length) list = g;
    }
    if (!list.length) return null;
    if (list.length === 1 && fn !== FN.switch && fn !== FN.device) return list[0].id;
    let best = null, score = 0;
    for (const p of list) {
        const s = nameScore(label, p.name);
        if (s > score) [best, score] = [p, s];
    }
    return best ? best.id : null;
}

// ─── live state ───────────────────────────────────────────────────────────────

/**
 * The host the behaviour controllers expect (a feezal element), for one binding: attributes from `attrs`,
 * subscriptions through feezal.connection, an update callback instead of a render.
 */
export class BindingHost {
    constructor(attrs, onChange) {
        this.attrs = attrs || {};
        this.onChange = onChange || (() => {});
        this._subs = [];
        this._controllers = [];
        this.connected = false;
    }

    getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attrs, name) ? String(this.attrs[name]) : null;
    }

    hasAttribute(name) {
        return this.getAttribute(name) !== null;
    }

    getProperty(msg, prop) {
        const v = getMessageProperty(msg, prop);
        // hm2mqtt's {"val": …, "ts": …} where a binding has no message-property (stamped from an entity whose template
        // was not understood): the controllers read the value, not the object
        if (prop === 'payload' && !this.hasAttribute('message-property') && v && typeof v === 'object' && !Array.isArray(v) && 'val' in v) return v.val;
        return v;
    }

    addController(c) {
        this._controllers.push(c);
    }

    addSubscription(topic, cb) {
        const conn = globalThis.feezal?.connection;
        if (!topic || !conn) return;
        this._subs.push(conn.sub(topic, cb));
    }

    _unsubscribe() {
        const conn = globalThis.feezal?.connection;
        for (const s of this._subs.splice(0)) conn?.unsubscribe(s);
    }

    requestUpdate() {
        this.onChange();
    }

    connect() {
        if (this.connected) return;
        this.connected = true;
        for (const c of this._controllers) c.hostConnected?.();
    }

    disconnect() {
        if (!this.connected) return;
        this.connected = false;
        this._unsubscribe();
        for (const c of this._controllers) c.hostDisconnected?.();
    }
}

const num = v => {
    const n = Number(v);
    return v !== null && v !== undefined && v !== '' && Number.isFinite(n) ? n : null;
};

/** CSS colour of a light as [r, g, b] in 0..1, or null for the default warm white. */
function lightRgb(c) {
    if (!c.on) return null;
    const hex = c.accentColor?.();
    const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * One bound device: its controller (or a small reader for plain switches and numbers), a normalised state for the
 * view, and the commands a tap or the summary uses.
 */
export class DeviceBinding {
    constructor(def, onChange) {
        this.def = def;
        this.host = new BindingHost(def.attrs, () => onChange?.(this));
        this.ctl = null;
        this.value = null; // switch: boolean, temperature from a sensor: number
        const h = this.host;
        switch (def.fn) {
            case FN.light:
                this.ctl = new LightController(h);
                break;
            case FN.contact:
                this.ctl = new ContactController(h);
                break;
            case FN.blind:
            case FN.garage:
                this.ctl = new CoverController(h);
                break;
            case FN.lock:
                this.ctl = new LockController(h);
                break;
            case FN.presence:
                this.ctl = new SensorController(h);
                break;
            case FN.temperature:
                if (def.component === 'climate' || def.component === 'water_heater') this.ctl = new ClimateController(h);
                else h.addController({hostConnected: () => this._wireValue()});
                break;
            case FN.collection:
                h.addController({hostConnected: () => this._wireCollection()});
                break;
            default:
                h.addController({hostConnected: () => this._wireSwitch()});
        }
    }

    get id() {
        return this.def.id;
    }

    get fn() {
        return this.def.fn;
    }

    connect() {
        this.host.connect();
    }

    disconnect() {
        this.host.disconnect();
    }

    _wireSwitch() {
        const h = this.host;
        const topic = h.getAttribute('subscribe');
        if (!topic) return;
        h.addSubscription(topic, msg => {
            this.value = payloadMatch(this._read(msg), h.getAttribute('payload-on') ?? 'ON');
            h.requestUpdate();
        });
    }

    _wireValue() {
        const h = this.host;
        const topic = h.getAttribute('subscribe');
        if (!topic) return;
        h.addSubscription(topic, msg => {
            const v = num(this._read(msg));
            if (v === null) return;
            this.value = v;
            h.requestUpdate();
        });
    }

    _wireCollection() {
        const h = this.host;
        const topic = h.getAttribute('subscribe');
        if (!topic) return;
        h.addSubscription(topic, msg => {
            // days left count from when they were set: a retained message may be older than the page
            const ts = Number(msg?.payload?.ts);
            this.value = {day: parseCollection(this._read(msg), ts > 1e11 ? new Date(ts) : new Date())};
            h.requestUpdate();
        });
    }

    /** What the attributes of a collection say about time. */
    get _collection() {
        return {cycle: this.host.getAttribute('cycle'), time: this.host.getAttribute('collection-time')};
    }

    /** When the state changes by itself next (ms since the epoch), or null: only that of a collection does. */
    get nextChange() {
        return this.def.fn === FN.collection ? nextChange(this.value?.day ?? null, this._collection) : null;
    }

    /**
     * The value of a message for a plain switch or number: at `message-property` when set; without one, a JSON
     * object's `val`, `state` or `value` (hm2mqtt publishes {"val": true, "ts": …}; bindings stamped from an entity
     * whose template was not understood carry no message-property), else the payload.
     */
    _read(msg) {
        const h = this.host;
        const prop = h.getAttribute('message-property');
        if (prop) return h.getProperty(msg, prop);
        const v = h.getProperty(msg, 'payload');
        if (v && typeof v === 'object' && !Array.isArray(v)) {
            for (const k of ['val', 'state', 'value']) if (k in v) return v[k];
        }
        return v;
    }

    /** The state the view draws. */
    get state() {
        const c = this.ctl;
        switch (this.def.fn) {
            case FN.light:
                return {on: !!c.on, level: c.on ? (c.brt === null || c.mode === 'on_off' ? 1 : Math.max(0.15, c.brt / 100)) : 0, color: lightRgb(c)};
            case FN.contact:
                return {contact: c.state};
            case FN.blind:
            case FN.garage:
                return {position: c.position, moving: !!c.moving, ...(this.def.fn === FN.blind && this.inverted ? {invert: true} : {})};
            case FN.lock:
                return {lock: c.state, moving: !!c.moving};
            case FN.presence:
                return {active: !!c.active};
            case FN.temperature:
                return {value: c ? num(c.actual) : this.value};
            case FN.collection:
                return {heard: this.value !== null, ...collectionState(this.value?.day ?? null, this._collection)};
            default:
                return {on: !!this.value, known: this.value !== null};
        }
    }

    /** Does the device count the other way round (`invert`, a boolean attribute of the covers' cards)? */
    get inverted() {
        return this.host.hasAttribute('invert');
    }

    /** Is the device "on" for the summary: a lamp or a switched device that is on. */
    get isOn() {
        if (this.def.fn === FN.light) return !!this.ctl.on;
        if (this.def.fn === FN.switch) return !!this.value;
        return false;
    }

    /** What a tap does: 'toggle', 'confirm' (asks first), or null (the tap opens the details instead). */
    get tapAction() {
        if (CONFIRM.has(this.def.fn)) return 'confirm';
        if (this.def.fn === FN.light || this.def.fn === FN.blind) return 'toggle';
        if (this.def.fn === FN.switch && this.host.getAttribute('publish')) return 'toggle';
        return null;
    }

    /** The question before a confirmed action, and the action's name. */
    confirmText() {
        const name = this.def.label || 'the device';
        if (this.def.fn === FN.lock) {
            return this.ctl.locked ? {question: `Unlock ${name}?`, action: 'Unlock'} : {question: `Lock ${name}?`, action: 'Lock'};
        }
        const open = (this.ctl.position ?? 0) > 0;
        if (this.ctl.moving) return {question: `Stop ${name}?`, action: 'Stop'};
        return open ? {question: `Close ${name}?`, action: 'Close'} : {question: `Open ${name}?`, action: 'Open'};
    }

    /** Toggle (lights, switches, blinds), or carry out the confirmed action (locks, garage doors). `index`: the house's, to know an awning by. */
    toggle(index = null) {
        if (globalThis.feezal?.isEditor) return;
        const c = this.ctl;
        switch (this.def.fn) {
            case FN.light:
                c.toggle();
                break;
            case FN.blind:
            case FN.garage:
                if (c.moving) c.stop();
                else if (this.inverted && drivesAwning(this.def, index)) {
                    if ((awningOut(this.state) ?? 0) > 0) c.up(); // its "open" is in
                    else c.down();
                } else if ((c.position ?? 0) > 0) c.down();
                else c.up();
                break;
            case FN.lock:
                if (c.locked) c.unlock();
                else c.lock();
                break;
            case FN.switch:
            case FN.device: {
                const topic = this.host.getAttribute('publish');
                if (!topic) return;
                this.value = !this.value;
                globalThis.feezal.connection.pub(topic, this.host.getAttribute(this.value ? 'payload-on' : 'payload-off') ?? (this.value ? 'ON' : 'OFF'));
                this.host.requestUpdate();
                break;
            }
            default:
        }
    }

    /** Switch off if on (lights and switched devices); returns whether something was sent. */
    off() {
        if (globalThis.feezal?.isEditor || !this.isOn) return false;
        this.toggle();
        return true;
    }
}

/** The bindings of a room: its own and those of pieces in it. */
export function devicesOfRoom(bindings, index, roomId) {
    return bindings.devices.filter(d => d.room === roomId || nodesOf(d).some(n => index?.piece(n)?.room === roomId || index?.piece(n)?.rooms?.includes(roomId)));
}

/** The storey of a binding (index of the house's storeys), or null when its room and piece are unknown. */
export function storeyOf(def, index) {
    const first = nodesOf(def)[0];
    const p = first ? index?.piece(first) : null;
    if (p && p.storey !== null && p.storey !== undefined) return p.storey;
    const r = def.room ? index?.room(def.room) : null;
    return r ? r.storey : null;
}

/**
 * The summary of the house or one storey: lamps and devices on, doors and windows open, locks open, rooms with
 * presence. `live`: DeviceBinding[]; `storey`: a storey index or null for the whole house.
 */
/**
 * Is a device a light to the house? A light is; so is a switch or a plain device that drives lamps (a relay behind
 * spots): its lamps glow and light their room, and it counts as a light in the summary.
 */
export function isLight(def, index) {
    if (def.fn === FN.light) return true;
    if (def.fn !== FN.switch && def.fn !== FN.device) return false;
    return nodesOf(def).some(n => index?.piece(n)?.kind === 'light');
}

/** The state of a light-like device as a light's: {on, level, color}. */
export function lightState(def, st) {
    if (def.fn === FN.light) return st;
    return {on: !!st?.on, level: st?.on ? 1 : 0, color: null};
}

export function summarize(live, index, storey = null) {
    const inScope = d => storey === null || storeyOf(d.def, index) === storey;
    const s = {lights: 0, devices: 0, open: 0, tilted: 0, unlocked: 0, presence: 0, off: []};
    for (const d of live) {
        if (!inScope(d)) continue;
        const st = d.state;
        const light = isLight(d.def, index);
        if (light && st.on) s.lights++;
        if (!light && d.fn === FN.switch && st.on) s.devices++;
        if (d.fn === FN.contact && st.contact === 'open') s.open++;
        if (d.fn === FN.contact && st.contact === 'tilted') s.tilted++;
        if (d.fn === FN.lock && st.lock && st.lock !== 'locked') s.unlocked++;
        if (d.fn === FN.presence && st.active) s.presence++;
        if (d.isOn) s.off.push(d);
    }
    return s;
}

/** The summary as short phrases, for the chip in the corner. */
export function summaryText(s) {
    const out = [];
    const n = (k, one, many) => k && out.push(`${k} ${k === 1 ? one : many}`);
    n(s.lights, 'light on', 'lights on');
    n(s.devices, 'device on', 'devices on');
    n(s.open, 'open', 'open');
    n(s.tilted, 'tilted', 'tilted');
    n(s.unlocked, 'unlocked', 'unlocked');
    return out;
}

/** A temperature as a colour role between cold and warm: 0 (cold) … 1 (warm), clamped. */
export function temperatureFraction(value, range = [18, 24]) {
    const [lo, hi] = range;
    if (value === null || value === undefined || !Number.isFinite(value) || hi <= lo) return null;
    return Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
}

/**
 * What tints each room under a layer — shared by the 3D view and the floor plan. `defs`: the binding definitions;
 * `states`: Map id → state (DeviceBinding.state). Returns Map room id →
 *   {kind: 'light', colors: [[r, g, b] | null …], level}   lamps that are on (null: the theme's light colour)
 *   {kind: 'temperature', fraction}                        0 cold … 1 warm over `range`
 *   {kind: 'presence'}                                     somebody is there
 */
export function roomTints(defs, states, index, {layer = 'lights', range = [18, 24]} = {}) {
    const out = new Map();
    // a device lights every room it has a piece in (one light for the lamps of two rooms tints both)
    const roomsOf = d => [...new Set([d.room, ...nodesOf(d).map(n => index?.piece(n)?.room)].filter(Boolean))];
    for (const d of defs) {
        const st = states.get(d.id);
        if (!st) continue;
        for (const room of roomsOf(d)) {
            if (layer === 'lights' && isLight(d, index) && st.on) {
                const ls = lightState(d, st);
                const t = out.get(room) || {kind: 'light', colors: [], level: 0};
                t.colors.push(ls.color || null);
                t.level = Math.max(t.level, ls.level);
                out.set(room, t);
            }
            if (layer === 'temperature' && d.fn === FN.temperature) {
                const f = temperatureFraction(st.value, range);
                if (f !== null) out.set(room, {kind: 'temperature', fraction: f});
            }
            if (layer === 'presence' && d.fn === FN.presence && st.active) out.set(room, {kind: 'presence'});
        }
    }
    return out;
}

/** Parse "18,24" (or "18 24"); defaults when malformed. */
export function parseRange(value, dflt = [18, 24]) {
    const parts = String(value ?? '').split(/[\s,;]+/).map(Number).filter(Number.isFinite);
    return parts.length === 2 && parts[1] > parts[0] ? parts : dflt;
}

// ─── binding devices from the discovery (the inspector and the dashboard generator) ───────────────────────────────

const FAMILY_FALLBACK = ['glass', 'metro', 'circle', 'material', 'eink'];

/** The area of a discovered entity (joined device-group area, else the device's suggested area), or ''. */
export const entityArea = e => e?.__area || e?.config?.device?.suggested_area || '';

/**
 * One binding for a discovered entity. `tools`: {resolveTag(component, family, deviceClass), stamp(tag, entity) →
 * attrs | null, label(entity)} — in the editor from feezal.discovery. Returns null when no card family can carry it.
 */
export function bindEntity(entity, {room = null, node = null, nodes = null, family = 'glass', id = 'd1'}, tools) {
    const list = nodes || (node ? [node] : []);
    const dc = entity?.config?.device_class || '';
    for (const fam of [family, ...FAMILY_FALLBACK.filter(f => f !== family)]) {
        const tag = tools.resolveTag(entity.component, fam, dc);
        if (!tag) continue;
        const attrs = tools.stamp(tag, entity);
        if (!attrs) continue;
        return {
            id, fn: functionOf(entity), nodes: list, node: list[0] || null, room, tag, attrs,
            label: tools.label(entity) || '', discovery: entity.discovery_id || '', component: entity.component || '', deviceClass: dc,
        };
    }
    return null;
}

/**
 * Match rooms to discovery areas and bind the area's devices: a room without an area takes the area that names it
 * (by name, see matchArea); each entity of a room's area that is not bound yet becomes a binding of that room, on the
 * piece that fits it (proposeNode) or the room as a whole. Existing bindings and areas are kept.
 * With `match: false` only the areas already set in `current` count (the rooms were assigned by hand).
 * @returns {{bindings: object, report: {rooms: number, matched: string[], unmatched: string[], added: number,
 *   withoutRoom: object[], withoutArea: number, failed: number}}}
 */
export function autoBind(index, entities, current, {family = 'glass', tools, match = true}) {
    const b = parseBindings(serializeBindings(current) || '');
    const areas = [...new Set(entities.map(entityArea).filter(Boolean))];
    const report = {rooms: index.rooms.length, matched: [], unmatched: [], added: 0, withoutRoom: [], withoutArea: 0, failed: 0};
    for (const r of index.rooms) {
        const has = b.rooms[r.id]?.area;
        const area = has || (match ? matchArea(r.name, areas) : '');
        if (area) {
            b.rooms[r.id] = {...(b.rooms[r.id] || {}), area};
            report.matched.push(r.name);
        } else {
            report.unmatched.push(r.name);
        }
    }
    const roomOfArea = new Map();
    for (const r of index.rooms) {
        const a = b.rooms[r.id]?.area;
        if (a && !roomOfArea.has(foldName(a))) roomOfArea.set(foldName(a), r.id);
    }
    const bound = new Set(b.devices.map(d => d.discovery).filter(Boolean));
    const taken = new Map(); // fn → Set of piece ids
    for (const d of b.devices) for (const n of nodesOf(d)) (taken.get(d.fn) || taken.set(d.fn, new Set()).get(d.fn)).add(n);
    // a room with several lamps and only one light device: that light drives all of them
    const lightsOfRoom = new Map();
    for (const d of b.devices) if (d.fn === FN.light && d.room) lightsOfRoom.set(d.room, (lightsOfRoom.get(d.room) || 0) + 1);
    for (const e of entities) {
        if ((e.discovery_id && bound.has(e.discovery_id)) || functionOf(e) !== FN.light) continue;
        const room = roomOfArea.get(foldName(entityArea(e)));
        if (room) lightsOfRoom.set(room, (lightsOfRoom.get(room) || 0) + 1);
    }
    for (const e of entities) {
        if (e.discovery_id && bound.has(e.discovery_id)) continue;
        const area = entityArea(e);
        if (!area) {
            report.withoutArea++;
            continue;
        }
        const room = roomOfArea.get(foldName(area));
        if (!room) {
            report.withoutRoom.push(e);
            continue;
        }
        const fn = functionOf(e);
        const set = taken.get(fn) || taken.set(fn, new Set()).get(fn);
        const label = tools.label(e);
        const lamps = fn === FN.light && lightsOfRoom.get(room) === 1 ? candidateNodes(index, room, fn).filter(p => !set.has(p.id)) : [];
        const node = lamps.length > 1 ? null : proposeNode(index, room, fn, label, set, e.config?.device_class || '');
        const nodes = lamps.length > 1 ? lamps.map(p => p.id) : node ? [node] : [];
        const def = bindEntity(e, {room, nodes, family, id: nextDeviceId(b)}, tools);
        if (!def) {
            report.failed++;
            continue;
        }
        for (const n of nodes) set.add(n);
        b.devices.push(def);
        if (e.discovery_id) bound.add(e.discovery_id);
        report.added++;
    }
    return {bindings: b, report};
}

/** The stamp tool for the editor: stamp an entity onto a detached card and read its attributes back. */
export function stampToAttrs(stamp) {
    return (tag, entity) => {
        const el = document.createElement(tag);
        if (!stamp(el, entity)) return null;
        const attrs = {};
        for (const n of el.getAttributeNames()) {
            if (n === 'class' || n === 'style' || n === 'discovery-id') continue;
            attrs[n] = el.getAttribute(n);
        }
        return attrs;
    };
}
