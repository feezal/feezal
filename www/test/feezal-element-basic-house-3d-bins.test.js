/**
 * feezal-element-basic-house-3d: refuse bins and the day they are collected. What a topic's value means, how many
 * calendar days are left, what each state shows — on a house exported from SourHouse3D with three bins and a heap of yellow
 * bags (fixtures/house-3d/bins.glb), the view without a renderer.
 */
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {render} from 'lit';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {HouseView} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/house-view.js';
import {StateLayer} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/state-layer.js';
import {SlowClock} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/clock.js';
import {FAINT} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/bins.js';
import {readPlan} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/plan.js';
import {storeyPlan, planView, stateText} from '../packages/@feezal/feezal-element-basic-house-3d/plan-view.js';
import {parseBindings, serializeBindings, DeviceBinding, suits, functionOf, FN} from '../packages/@feezal/feezal-element-basic-house-3d/bindings.js';
import {
    parseCollection, parseTime, collectionState, nextChange, dayOf, dateText, daysText, word, isBags, hasLabel, labelRows, labelSize, gather, ringShare,
} from '../packages/@feezal/feezal-element-basic-house-3d/collection.js';

vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    const gradient = {addColorStop() {}};
    return {createRadialGradient: () => gradient, fillRect() {}};
});

const at = (...a) => new Date(...a); // local time: year, month − 1, day, hours, minutes
const day = (y, m, d) => dayOf(at(y, m - 1, d));
const glb = readFileSync(resolve(__dirname, 'fixtures/house-3d/bins.glb'));
const BIN = {residual: 'item-3v9ymqm762', organic: 'item-gu9kg2qe28', paper: 'item-sit82bk4np', bags: 'item-4qz4as8aqp'};

describe('the value of the topic', () => {
    const now = at(2027, 0, 5, 23, 30);

    it('a date is that day of the calendar, a timestamp the local day of its moment', () => {
        expect(parseCollection('2027-01-05')).toBe(day(2027, 1, 5));
        expect(parseCollection(' 2027-01-05 ')).toBe(day(2027, 1, 5));
        expect(parseCollection('2027-01-05T23:59:00')).toBe(day(2027, 1, 5));
        expect(parseCollection('2027-01-05 06:00')).toBe(day(2027, 1, 5));
        expect(parseCollection(at(2027, 0, 5, 0, 10).toISOString())).toBe(day(2027, 1, 5)); // the day before in UTC, east of it
        expect(parseCollection(at(2027, 0, 5, 23, 50).getTime())).toBe(day(2027, 1, 5));
        expect(parseCollection(String(at(2027, 0, 5, 0, 1).getTime()))).toBe(day(2027, 1, 5));
    });

    it('a small number is the days left, from when it was set', () => {
        expect(parseCollection(0, now)).toBe(day(2027, 1, 5));
        expect(parseCollection('3', now)).toBe(day(2027, 1, 8));
        expect(parseCollection(0.4, now)).toBe(day(2027, 1, 6));
        expect(parseCollection(9999, now)).toBe(day(2027, 1, 5) + 9999);
    });

    it.each(['', ' ', null, undefined, 'unknown', '2027-02-30', '2027-13-01', '05.01.2027', '2027-01-05Tx', -1, '-2', NaN, Infinity, 20270105, 1.8e9, true, {}, []])('%j is no date', v => {
        expect(parseCollection(v, now)).toBeNull();
    });
});

describe('days left', () => {
    const st = (d, now, o) => collectionState(d, o, now);

    it('are midnights, not hours', () => {
        expect(st(day(2027, 1, 6), at(2027, 0, 5, 23, 59)).days).toBe(1);
        expect(st(day(2027, 1, 6), at(2027, 0, 6, 0, 0)).days).toBe(0);
        expect(st(day(2027, 1, 6), at(2027, 0, 6, 23, 59)).days).toBe(0);
        expect(st(day(2027, 1, 6), at(2027, 0, 7, 0, 0)).days).toBeNull();
    });

    it('are right across a change of the clock (both, wherever the test runs)', () => {
        for (const [y, m, d] of [[2027, 3, 14], [2027, 3, 28], [2027, 10, 31], [2027, 11, 7]]) {
            for (const h of [0, 1, 3, 12, 23]) {
                expect(st(day(y, m, d) + 1, at(y, m - 1, d, h)).days).toBe(1);
                expect(st(day(y, m, d), at(y, m - 1, d - 1, h)).days).toBe(1);
                expect(st(day(y, m, d) + 3, at(y, m - 1, d - 4, h)).days).toBe(7);
            }
            const next = new Date(nextChange(null, {}, at(y, m - 1, d, 0, 30)));
            expect([next.getDate(), next.getHours(), next.getMinutes()]).toEqual([at(y, m - 1, d + 1).getDate(), 0, 0]);
        }
    });

    it('fill the bin over its cycle, and never look like nothing known', () => {
        const now = at(2027, 0, 5, 12), fill = (n, cycle) => st(day(2027, 1, 5) + n, now, {cycle}).fill;
        expect(fill(0)).toBe(1);
        expect(fill(7)).toBeCloseTo(0.5);
        expect(fill(7, '28')).toBeCloseTo(0.75);
        expect(fill(7, 'x')).toBeCloseTo(0.5);
        expect(fill(60)).toBeGreaterThan(0);
        expect(st(null, now)).toMatchObject({day: null, days: null, fill: null, out: false});
        expect(st(day(2027, 1, 4), now)).toMatchObject({day: null, days: null, fill: null, out: false}); // over
    });

    it('bags are out from 24 hours before the collection until its day ends', () => {
        const d = day(2027, 1, 6), out = (now, time) => st(d, now, {time}).out;
        expect(out(at(2027, 0, 5, 5, 59))).toBe(false);
        expect(out(at(2027, 0, 5, 6, 0))).toBe(true);
        expect(out(at(2027, 0, 6, 23, 59))).toBe(true);
        expect(out(at(2027, 0, 7, 0, 0))).toBe(false);
        expect(out(at(2027, 0, 5, 7, 29), '7:30')).toBe(false);
        expect(out(at(2027, 0, 5, 7, 30), '7:30')).toBe(true);
        expect([parseTime('7'), parseTime('07:30'), parseTime('25:00'), parseTime('x'), parseTime(null)]).toEqual([[7, 0], [7, 30], [6, 0], [6, 0], [6, 0]]);
    });

    it('the next change is midnight, or the hour the bags are put out', () => {
        const d = day(2027, 1, 7), next = now => new Date(nextChange(d, {time: '6:00'}, now));
        expect(next(at(2027, 0, 5, 12))).toEqual(at(2027, 0, 6));
        expect(next(at(2027, 0, 6, 0, 0))).toEqual(at(2027, 0, 6, 6));
        expect(next(at(2027, 0, 6, 6, 0))).toEqual(at(2027, 0, 7));
    });

    it.each([
        ['en-US', ['no date', 'today', 'tomorrow', 'in 2 days', 'in 3 days'], 'No collection known'],
        ['de-AT', ['kein Termin', 'heute', 'morgen', 'übermorgen', 'in 3 Tagen'], 'Keine Abholung bekannt'],
        ['fr', ['no date', 'aujourd’hui', 'demain', 'après-demain', 'dans 3 jours'], 'No collection known'], // English where the browser has no words
        ['not a locale', ['no date', 'today', 'tomorrow', 'in 2 days', 'in 3 days'], 'No collection known'],
    ])('in words, in the language of the site: %s', (locale, days, unknown) => {
        const words = () => [null, 0, 1, 2, 3].map(d => daysText(d));
        expect([null, 0, 1, 2, 3].map(d => daysText(d, locale))).toEqual(days);
        vi.stubGlobal('feezal', {locale});
        try {
            expect([words(), word('unknown')]).toEqual([days, unknown]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('the date in the language of the site', () => {
        expect(dateText(day(2027, 1, 5), 'de-DE')).toBe('Dienstag, 5. Januar 2027');
        expect(dateText(day(2027, 1, 5), 'en-US')).toBe('Tuesday, January 5, 2027');
        expect(dateText(day(2027, 1, 5), 'not a locale')).toContain('2027');
    });
});

describe('the binding', () => {
    let subs;
    beforeEach(() => {
        subs = new Map();
        globalThis.feezal = {isEditor: false, connection: {sub: (t, cb) => (subs.set(t, cb), t), unsubscribe: t => subs.delete(t)}};
        vi.useFakeTimers({toFake: ['Date'], now: at(2027, 0, 5, 12)});
    });
    afterEach(() => vi.useRealTimers());
    const bind = attrs => {
        const d = new DeviceBinding({id: 'd1', fn: 'collection', nodes: [BIN.paper], attrs: {subscribe: 't', ...attrs}});
        d.connect();
        return d;
    };

    it('is kept in the attribute like the others, and suits furniture', () => {
        const text = serializeBindings({rooms: {}, devices: [{id: 'd1', fn: 'collection', nodes: ['x'], attrs: {subscribe: 't', cycle: '28'}}]});
        expect(serializeBindings(parseBindings(text))).toBe(text);
        expect(suits({kind: 'furniture'}, FN.collection)).toBe(true);
        expect(suits({kind: 'door'}, FN.collection)).toBe(false);
        // nothing discovered changes its function
        expect(functionOf({component: 'sensor', config: {device_class: 'date'}})).toBe(FN.device);
    });

    it('reads {"val": …}, a plain value, a property; empty is unknown', () => {
        const d = bind();
        expect(d.state).toMatchObject({heard: false, days: null});
        subs.get('t')({topic: 't', payload: {val: '2027-01-08', ts: Date.now(), lc: 1}});
        expect(d.state).toMatchObject({heard: true, days: 3});
        subs.get('t')({topic: 't', payload: {val: '', ts: Date.now(), lc: 1}});
        expect(d.state).toMatchObject({heard: true, days: null, fill: null});
        subs.get('t')({topic: 't', payload: '2027-01-06'});
        expect(d.state.days).toBe(1);
        subs.get('t')({topic: 't', payload: ''});
        expect(d.state.days).toBeNull();
        const p = bind({'message-property': 'payload.next.date'});
        subs.get('t')({topic: 't', payload: {next: {date: '2027-01-19'}}});
        expect(p.state).toMatchObject({days: 14});
        expect([p.tapAction, p.isOn]).toEqual([null, false]);
    });

    it('days left count from the message’s own time: a retained one may be from yesterday', () => {
        const d = bind();
        subs.get('t')({topic: 't', payload: {val: 3, ts: at(2027, 0, 4, 9).getTime()}});
        expect(d.state.days).toBe(2);
        vi.setSystemTime(at(2027, 0, 6, 0, 0));
        expect(d.state.days).toBe(1); // moves on without a message
    });
});

describe('labels', () => {
    const it2 = (name, days, x) => ({id: name, name, days, x, y: 100});

    it('a bin alone says when, several say which', () => {
        expect(labelRows([it2('Paper', 1)])).toEqual([{days: 1, ring: false, text: 'tomorrow'}]);
        expect(labelRows([it2('Paper', 2)])).toEqual([{days: 2, ring: true, text: ''}]);
        expect(labelRows([it2('Paper', 1), it2('Organic', 1)])[0].text).toBe('Paper + Organic, tomorrow');
        expect(labelRows([it2('Paper', 3), it2('Organic', 0), it2('Glass', 3)])).toEqual([{days: 0, ring: false, text: 'Organic, today'}, {days: 3, ring: true, text: 'Paper + Glass'}]);
        expect([3, 2, 1].map(ringShare).map(v => Math.round(v * 3))).toEqual([1, 2, 3]);
    });

    it('are gathered only where they would cover each other, also when the gathered one grows', () => {
        const far = gather([it2('A', 1, 0), it2('B', 1, 400)], {font: 14});
        expect(far.map(l => l.rows[0].text)).toEqual(['tomorrow', 'tomorrow']);
        const near = gather([it2('A', 1, 0), it2('B', 1, 40)], {font: 14});
        expect(near).toHaveLength(1);
        expect(near[0]).toMatchObject({x: 20, y: 100});
        const three = gather([it2('Residual waste', 1, 0), it2('Organic waste', 1, 40), it2('Paper', 1, 160)], {font: 14});
        expect(three.map(l => l.items.length)).toEqual([3]);
    });

    it('have room for longer words, and for wider letters', () => {
        const width = text => labelSize([{days: 1, ring: false, text}], 14)[0];
        expect(width('après-demain')).toBeGreaterThan(width('morgen') + 30);
        expect(width('завтра')).toBeGreaterThan(width('morgen'));
        expect(width('明日明日')).toBeGreaterThan(width('abcd') + 15);
    });

    it('from three days before; in the whole house for today and tomorrow; for bags once they are out', () => {
        const shown = o => [null, 0, 1, 2, 3, 4].filter(days => hasLabel({days, out: false}, o));
        expect(shown({})).toEqual([0, 1, 2, 3]);
        expect(shown({overview: true})).toEqual([0, 1]);
        expect(shown({bags: true})).toEqual([]);
        expect(hasLabel({days: 1, out: true}, {bags: true})).toBe(true);
    });

    it('knows bags by the file’s field, in older files by the catalogue', () => {
        expect(isBags({waste: {bag: true}})).toBe(true);
        expect(isBags({catalogId: 'SourHouse3D#yellow-bag', waste: {kind: 'packaging'}})).toBe(true);
        expect(isBags({catalogId: 'SourHouse3D#yellow-bag', waste: {bag: false}})).toBe(false);
        expect(isBags({catalogId: 'SourHouse3D#bin', waste: {kind: 'paper'}})).toBe(false);
    });
});

// ---------- the 3D view ----------

const parsed = () => new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
async function show(opts = {}, may = true) {
    const view = Object.create(HouseView.prototype);
    Object.defineProperty(view, 'mayMove', {get: () => view.may});
    Object.assign(view, {
        may, opts: {quality: 'high', look: 'natural', colors: {}, furniture: true, outdoor: true, ...opts}, saved: {}, state: 'house', anim: null,
        _materials: new Map(), _own: new Map(), _cutH: null, _cutU: {fzOn: {value: 0}, fzY: {value: 0}}, renderer: {shadowMap: {enabled: false}},
        requestRender() {}, _applyLight() {}, _syncNatural() {},
    });
    view.clock = new SlowClock(() => view.may);
    view.root = (await parsed()).scene;
    view.info = view._classify(view.root);
    view._splitRoofs();
    view.stateLayer = new StateLayer(view);
    view._applyMaterials();
    view._applyVisibility();
    return view;
}
const TODAY = day(2027, 1, 5);
const state = (n, o = {}) => ({heard: true, ...collectionState(n === null ? null : TODAY + n, o, o.now || at(2027, 0, 5, 12))});
/** Show the bins ({residual: days …}); `more`: options of the view's apply. */
function apply(view, bins, more = {}) {
    const defs = Object.keys(bins).map(k => ({id: k, fn: 'collection', nodes: [BIN[k]], label: k, attrs: {}}));
    view.setStates(defs, new Map(Object.entries(bins).map(([k, v]) => [k, typeof v === 'object' && v ? v : state(v)])), {layer: 'none', ...more});
    return view.stateLayer.bins;
}
const body = (view, k) => view.stateLayer.pieceMeshes(BIN[k])[0];
const look = m => m.material.userData.fzBin && {level: m.material.userData.fzBin.fzLevel.value, glow: m.material.userData.fzBin.fzGlow.value};
const lid = (view, k) => view.stateLayer.movers.get(BIN[k])[0];

describe('a bin in 3D', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const settle = view => {
        for (let i = 0; i < 20 && view.stateLayer.animating; i++) view.stateLayer.step(performance.now() + 1e5 * (i + 1));
    };

    it('more than three days: a level in the body, no label; three days: a label', async () => {
        const view = await show();
        const bins = apply(view, {residual: 7});
        // the body of the file: from −0.1, 0.79 high
        expect(look(body(view, 'residual')).level).toBeCloseTo(-0.1 + 0.795 / 2);
        expect(look(body(view, 'residual')).glow).toBe(0);
        expect(bins.labels).toEqual([]);
        expect(bins.animating).toBe(false);
        apply(view, {residual: 3, paper: 2});
        expect(bins.labels.map(l => [l.name, l.days, l.at])).toEqual([['residual', 3, [1, 0.785, 9.2]], ['paper', 2, [2.5, 0.92, 9.2]]]);
        expect(view.clock._jobs.size).toBe(0);
    });

    it('tomorrow it glows, with its lid; today it does not, and its lid opens now and then', async () => {
        const view = await show();
        const bins = apply(view, {residual: 1});
        const [mesh, cover] = view.stateLayer.pieceMeshes(BIN.residual);
        expect([look(mesh).glow, look(cover).glow]).toEqual([1, 1]);
        expect(look(cover).level).toBeLessThan(-1000); // the lid is no part of what fills
        expect(view.stateLayer.overlays.some(o => o.name === `halo:${BIN.residual}`)).toBe(true);
        apply(view, {residual: 0});
        expect(look(mesh)).toEqual({level: expect.closeTo(0.695), glow: 0});
        expect(view.stateLayer.overlays.some(o => o.name.startsWith('halo:'))).toBe(false);
        expect(bins.labels[0].days).toBe(0);

        const move = vi.spyOn(view.stateLayer, '_move');
        vi.advanceTimersByTime(2900);
        expect(move).not.toHaveBeenCalled();
        vi.advanceTimersByTime(60000);
        const openings = move.mock.calls.filter(c => c[1] > 0).length;
        expect(openings).toBeGreaterThanOrEqual(3);
        expect(openings).toBeLessThanOrEqual(4); // many seconds apart
        expect(move.mock.calls.filter(c => c[1] === 0)).toHaveLength(openings); // and closed each time
        expect(move.mock.calls.every(c => c[0] === lid(view, 'residual'))).toBe(true);
        settle(view);
        expect(lid(view, 'residual').userData.motionState).toBe(0);

        move.mockClear();
        apply(view, {residual: 14});
        vi.advanceTimersByTime(60000);
        expect(move.mock.calls.filter(c => c[1] > 0)).toHaveLength(0);
    });

    it('no lid moves while nothing may (reduced motion, off screen, a hidden page, the tier low)', async () => {
        const view = await show({}, false);
        apply(view, {residual: 0});
        const move = vi.spyOn(view.stateLayer, '_move');
        vi.advanceTimersByTime(120000);
        expect(move).not.toHaveBeenCalled();
        view.may = true;
        view.clock.sync();
        vi.advanceTimersByTime(4000);
        expect(move).toHaveBeenCalled();
        view.may = false;
        view.clock.sync();
        move.mockClear();
        vi.advanceTimersByTime(120000);
        expect(move.mock.calls.map(c => c[1])).toEqual([0]); // the open one closes, and that was it
    });

    it.each([['the next date', 14], ['no date', null]])('collected: the level runs down once, then %s', async (_, then) => {
        const view = await show();
        const bins = apply(view, {paper: 0});
        const mesh = body(view, 'paper');
        const height = () => (look(mesh) ? (look(mesh).level + 0.1) / 0.93 : null);
        expect(height()).toBeCloseTo(1);
        apply(view, {paper: {...state(then), today: TODAY + 1}});
        expect(bins.animating).toBe(true);
        const t0 = performance.now();
        view.stateLayer.step(t0 + 800);
        expect(height()).toBeGreaterThan(0.2);
        expect(height()).toBeLessThan(0.8);
        view.stateLayer.step(t0 + 1700);
        expect(height() ?? 0).toBeCloseTo(0);
        settle(view);
        expect(bins.animating).toBe(false);
        if (then === null) expect(mesh.material).toBe(view._roleMaterial(mesh)); // as drawn
        else expect(height()).toBeCloseTo(state(then).fill);
        // once
        apply(view, {paper: {...state(then), today: TODAY + 1}});
        expect(bins.animating).toBe(false);
    });

    it('the next date may come while the bin empties: it runs down all the same', async () => {
        const view = await show();
        const bins = apply(view, {paper: 0});
        apply(view, {paper: {...state(null), today: TODAY + 1}});
        const t0 = performance.now();
        view.stateLayer.step(t0 + 800);
        apply(view, {paper: {...state(7), today: TODAY + 1}});
        view.stateLayer.step(t0 + 1700);
        expect(look(body(view, 'paper')).level).toBeCloseTo(-0.1);
        settle(view);
        expect(look(body(view, 'paper')).level).toBeCloseTo(-0.1 + 0.93 / 2);
        expect(bins.animating).toBe(false);
    });

    it('nothing runs down when it may not move, when a date is only moved, or before the topic was heard', async () => {
        const view = await show({}, false);
        const bins = apply(view, {paper: 0});
        apply(view, {paper: {...state(null), today: TODAY + 1}});
        expect(bins.animating).toBe(false);
        expect(body(view, 'paper').material).toBe(view._roleMaterial(body(view, 'paper')));
        view.may = true;
        apply(view, {paper: 1});
        apply(view, {paper: 8});
        expect(bins.animating).toBe(false);
        apply(view, {paper: 0});
        apply(view, {paper: {...state(null), heard: false}});
        expect(bins.animating).toBe(false);
    });

    it('unknown is as drawn: the material of the look itself', async () => {
        const view = await show();
        const before = new Map(view.info.meshes.map(m => [m.mesh, m.mesh.material]));
        const bins = apply(view, {residual: null, organic: null, paper: null});
        for (const k of ['residual', 'organic', 'paper']) for (const m of view.stateLayer.pieceMeshes(BIN[k])) expect(m.material).toBe(view._roleMaterial(m));
        for (const [m, material] of before) expect(m.material).toBe(material);
        expect([bins.labels.length, view.clock._jobs.size, view.stateLayer.overlays.length]).toEqual([0, 0, 0]);
    });

    it('goes back to as drawn without its binding', async () => {
        const view = await show();
        const bins = apply(view, {residual: 0, bags: null});
        expect(body(view, 'bags').visible).toBe(false);
        apply(view, {});
        expect(body(view, 'bags').visible).toBe(true);
        for (const k of ['residual', 'bags']) for (const m of view.stateLayer.pieceMeshes(BIN[k])) expect(m.material).toBe(view._roleMaterial(m));
        expect([bins._bins.size, bins.labels.length, view.clock._jobs.size]).toEqual([0, 0, 0]);
    });

    it('keeps its level through a new look; clay paints the filling only', async () => {
        const view = await show({look: 'clay'});
        apply(view, {paper: 7});
        const m = body(view, 'paper');
        expect(m.material.vertexColors).toBe(true);
        expect(m.material.userData.fzBin.fzPlain.value.equals(view._roleMaterial(m).color)).toBe(true);
        view.opts.look = 'colors';
        view._resetMaterials();
        view._applyMaterials();
        expect(look(m).level).toBeCloseTo(-0.1 + 0.93 / 2);
    });

    it('any furniture can be one by hand: it fills from its foot to its top', async () => {
        const view = await show();
        delete view.stateLayer.index.piece(BIN.residual).waste;
        const bins = apply(view, {residual: 1});
        expect(look(body(view, 'residual')).level).toBeCloseTo(-0.15 + 0.935 * (13 / 14));
        expect(bins.labels[0].at).toEqual([1, expect.closeTo(0.785), 9.2]);
    });
});

describe('bags in 3D', () => {
    const when = now => ({heard: true, ...collectionState(TODAY + 1, {}, now)}); // collected on the 6th, at 6:00
    const mesh = view => body(view, 'bags');

    it('are there from 24 hours before until the day ends, without a level', async () => {
        const view = await show({}, false);
        const seen = now => {
            const bins = apply(view, {bags: when(now)});
            return [mesh(view).visible, bins.labels.map(l => l.days)];
        };
        expect(seen(at(2027, 0, 5, 5))).toEqual([false, []]); // 25 h before
        expect(seen(at(2027, 0, 5, 7))).toEqual([true, [1]]); // 23 h before
        expect(look(mesh(view)).level).toBeLessThan(-1000);
        expect(seen(at(2027, 0, 6, 12))).toEqual([true, [0]]);
        expect(mesh(view).material).toBe(view._roleMaterial(mesh(view)));
        expect(view.clock._jobs.size).toBe(0); // no lid
        expect(seen(at(2027, 0, 7, 0))).toEqual([false, []]);
    });

    it('fade in and out where things may move', async () => {
        const view = await show();
        const bins = apply(view, {bags: when(at(2027, 0, 5, 5))});
        expect(bins.animating).toBe(false); // the first state is there at once
        apply(view, {bags: when(at(2027, 0, 5, 6))});
        expect(bins.animating).toBe(true);
        const t0 = performance.now();
        view.stateLayer.step(t0 + 450);
        expect(mesh(view).visible).toBe(true);
        expect(mesh(view).material.transparent).toBe(true);
        const half = mesh(view).material.opacity;
        expect(half).toBeGreaterThan(0.2);
        expect(half).toBeLessThan(0.8);
        view._applyStoreys(1, null, 'house');
        expect(mesh(view).material.opacity).toBe(half); // the storeys' fade leaves it alone
        view.stateLayer.step(t0 + 2000);
        expect(bins.animating).toBe(false);
        expect(mesh(view).material.opacity).toBe(1);
        apply(view, {bags: when(at(2027, 0, 7, 0))});
        view.stateLayer.step(performance.now() + 2000);
        expect(mesh(view).visible).toBe(false);
    });

    it('without a date: gone in the viewer, faint in the editor; switching the garden off and on leaves it so', async () => {
        const view = await show();
        apply(view, {bags: null});
        expect(mesh(view).visible).toBe(false);
        view._applyVisibility();
        expect(mesh(view).visible).toBe(false);
        apply(view, {bags: null}, {faint: true});
        view.stateLayer.step(performance.now() + 5000);
        expect(mesh(view).visible).toBe(true);
        expect(mesh(view).material.opacity).toBeCloseTo(FAINT);
        // picked in the editor: marked like any other piece
        apply(view, {bags: null}, {faint: true, picked: [BIN.bags]});
        expect(mesh(view).material.userData.fzFade).toBeUndefined();
        apply(view, {bags: null}, {faint: true, picked: null});
        expect(mesh(view).material.opacity).toBeCloseTo(FAINT);
    });
});

describe('the floor plan', () => {
    const plan = readPlan(new Uint8Array(glb));
    const draw = (bins, o = {}, fn = storeyPlan) => {
        const host = document.createElement('div');
        const defs = Object.keys(bins).map(k => ({id: k, fn: 'collection', nodes: [BIN[k]], label: k, attrs: {}}));
        const states = new Map(Object.entries(bins).map(([k, v]) => [k, typeof v === 'object' && v ? v : state(v)]));
        render(fn({plan, storey: 0, state: 'house', defs, states, size: [784, 484], ...o}), host);
        return host;
    };
    const labels = host => [...host.querySelectorAll('.due-label')].map(g => g.getAttribute('aria-label'));

    it('is what it was without a bin: the garden is left out', () => {
        const host = draw({});
        expect(host.querySelector('.piece')).toBeNull();
        expect(host.querySelector('svg').getAttribute('viewBox')).toMatch(/^-3\.5\d* -3\.5\d* 1007 807$/);
    });

    it('draws the bins that have a date’s topic, as full as they are, with a label on the symbol', () => {
        const host = draw({residual: 7, paper: 3});
        expect(host.querySelectorAll('.piece.bound')).toHaveLength(2);
        const [, , , h] = host.querySelector('svg').getAttribute('viewBox').split(' ').map(Number);
        expect(h).toBeGreaterThan(900); // they stand in the garden
        const fill = host.querySelector(`[data-piece="${BIN.residual}"] .fill`);
        expect(Number(fill.getAttribute('height'))).toBeCloseTo(55 / 2);
        expect(labels(host)).toEqual(['paper: in 3 days']);
        expect(host.querySelector('.due-ring text').textContent).toBe('3');
        expect(host.querySelector(`[data-piece="${BIN.residual}"]`).getAttribute('aria-label')).toBe('residual: in 7 days');
        expect(stateText('collection', state(null))).toBe('no date');
    });

    it('gathers the labels of bins side by side', () => {
        const host = draw({residual: 1, organic: 1});
        expect(labels(host)).toEqual(['residual + organic: tomorrow']);
        expect(JSON.parse(host.querySelector('.due-label').dataset.due)).toEqual([BIN.residual, BIN.organic]);
        expect(host.querySelector('.due-label text').textContent).toBe('residual + organic, tomorrow');
    });

    it('a label of several stands above the symbols, inside the picture; one bin’s own stays on it', () => {
        const host = draw({residual: 1, organic: 1});
        const top = Math.min(...plan.levels.flatMap(l => l.pieces).filter(p => [BIN.residual, BIN.organic].includes(p.id)).map(p => p.position[2] - Math.max(p.size[0], p.size[2]) / 2)) * 100;
        const box = h => {
            const r = h.querySelector('.due-label rect'), g = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(h.querySelector('.due-label').getAttribute('transform') || '') || [0, 0, 0];
            const [x, y, w, t] = ['x', 'y', 'width', 'height'].map(k => Number(r.getAttribute(k)));
            return {left: x + Number(g[1]), right: x + Number(g[1]) + w, bottom: y + Number(g[2]) + t};
        };
        const b = box(host), vb = host.querySelector('svg').getAttribute('viewBox').split(' ').map(Number);
        expect(b.bottom).toBeLessThanOrEqual(top + 25);
        expect(b.left).toBeGreaterThanOrEqual(vb[0] - 0.01);
        expect(b.right).toBeLessThanOrEqual(vb[0] + vb[2] + 0.01);
        expect(box(draw({residual: 1})).bottom).toBeGreaterThan(top);
    });

    it('has bags only while they are out, in the editor always', () => {
        const away = state(3), out = state(0);
        expect(draw({bags: away}).querySelector('.piece')).toBeNull();
        expect(labels(draw({bags: away}))).toEqual([]);
        expect(draw({bags: away}, {faint: true}).querySelector('.piece.away')).not.toBeNull();
        expect(draw({bags: out}).querySelector('.piece:not(.away)')).not.toBeNull();
        expect(labels(draw({bags: out}))).toEqual(['bags: today']);
    });

    it('of all storeys side by side has labels for today and tomorrow only', () => {
        const two = {...plan, storeys: [...plan.storeys, {id: 'up', name: 'Up', levels: []}]};
        expect(labels(draw({residual: 2, paper: 1}, {plan: two}, planView))).toEqual(['paper: tomorrow']);
    });
});
