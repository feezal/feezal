/**
 * feezal-element-basic-house-3d in a real browser: refuse bins that know when they are collected. A house exported from
 * SourHouse3D (test/fixtures/house-3d/bins.glb), the dates from topics; pixels, frames and labels as on a dashboard.
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach, vi} from 'vitest';
import '@feezal/feezal-element-basic-house-3d';
import glbUrl from '../test/fixtures/house-3d/bins.glb?url';
import {setupFeezal, until} from './helpers.js';

const El = customElements.get('feezal-element-basic-house-3d');
El.autoProbe = false;

const hasWebgl2 = (() => {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch {
        return false;
    }
})();

const BIN = {residual: 'item-3v9ymqm762', organic: 'item-gu9kg2qe28', paper: 'item-sit82bk4np', bags: 'item-4qz4as8aqp'};
const NEAR = {position: [4.4, 2.6, 14.4], target: [2.2, 0.2, 9], fov: 32};
const NOON = new Date(2027, 0, 5, 12);
const date = n => `2027-01-${String(5 + n).padStart(2, '0')}`;
const wait = ms => new Promise(r => setTimeout(r, ms));

let url, el, matchMedia;
beforeAll(async () => {
    url = URL.createObjectURL(await (await fetch(glbUrl)).blob());
});
beforeEach(() => {
    setupFeezal();
    window.feezal.locale = 'en';
    localStorage.removeItem('feezal-house-3d-quality');
    vi.useFakeTimers({toFake: ['Date'], now: NOON});
    matchMedia = window.matchMedia;
});
afterEach(() => {
    el?.remove();
    el = null;
    window.matchMedia = matchMedia;
    vi.useRealTimers();
});

const bindings = (...kinds) => JSON.stringify({devices: kinds.map(k => ({id: k, fn: 'collection', nodes: [BIN[k]], label: k, attrs: {subscribe: `bins/${k}`}}))});
const say = (k, val) => window.feezal.connection.deliver(`bins/${k}`, {val, ts: Date.now(), lc: Date.now()});

/** The house with a camera close to its bins; `days`: {residual: 3 …}, null: no date. */
async function show(days = {}, attrs = {}, near = true) {
    el = document.createElement('feezal-element-basic-house-3d');
    el.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:300px';
    const kinds = Object.keys(days);
    for (const [k, v] of Object.entries({src: url, sun: 'fixed', quality: 'medium', look: 'colors', ...(kinds.length ? {bindings: bindings(...kinds)} : {}), ...attrs})) el.setAttribute(k, v);
    document.body.append(el);
    await until(() => ['ready', 'error', 'plan'].includes(el._status), {timeout: 20000});
    for (const [k, n] of Object.entries(days)) say(k, n === null ? '' : typeof n === 'number' ? date(n) : n);
    if (near && el._view) {
        el._view.setState(el.storeys[0].id, {animate: false});
        el._view._jumpTo(NEAR);
        el._view._usingDefault = false; // a camera of our own: a size that is reported late does not take it back
    }
    await quiet();
    return el._view;
}
/** Wait until nothing is drawn any more. */
async function quiet() {
    for (let n = -1, i = 0; i < 100; i++) {
        await wait(150);
        // (a slow browser may need longer than that for one frame: nothing may be waiting either)
        if (n === el.framesDrawn && !el._statesQueued && !el._view?._raf && !el._view?.anim && !el._view?.stateLayer.animating) break;
        n = el.framesDrawn;
    }
    await el.updateComplete;
}
const labels = () => [...el.renderRoot.querySelectorAll('.due')].map(b => b.getAttribute('aria-label'));

function picture(view) {
    view.renderer.render(view.scene, view.camera);
    const gl = view.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return {px, w, h};
}
/** The colour at a point of the house. */
function pixel(view, p) {
    const {px, w, h} = picture(view);
    const r = view.renderer.domElement.getBoundingClientRect(), [x, y] = view.screenPoint(p);
    const i = (Math.floor(h - ((y - r.top) / r.height) * h) * w + Math.floor(((x - r.left) / r.width) * w)) * 4;
    return [...px.slice(i, i + 3)];
}
const bright = c => c[0] + c[1] + c[2];
const differ = (a, b) => a.px.reduce((n, v, i) => n + (v !== b.px[i] ? 1 : 0), 0);
// on the front of the green bin for paper, low and high
const LOW = [2.5, 0.05, 9.5], HIGH = [2.5, 0.62, 9.55];

describe.runIf(hasWebgl2)('refuse bins', () => {
    it.each([['colors', 'medium'], ['natural', 'medium'], ['clay', 'medium'], ['natural', 'low']])('fill from the bottom in their own colour (%s, %s)', async (look, quality) => {
        const view = await show({paper: null}, {look, quality});
        const drawn = [LOW, HIGH].map(p => pixel(view, p));
        say('paper', date(7));
        await quiet();
        const [low, high] = [LOW, HIGH].map(p => pixel(view, p));
        expect(high).toEqual(drawn[1]);
        if (look !== 'clay') expect(bright(low)).toBeGreaterThan(bright(drawn[0]) * 1.15);
        expect(low[1]).toBeGreaterThan(low[0] * 1.3); // green
        expect(low[1]).toBeGreaterThan(low[2] * 1.1);
        expect(labels()).toEqual([]);
        say('paper', date(1));
        await quiet();
        expect(pixel(view, HIGH)).not.toEqual(drawn[1]);
        expect(labels()).toEqual(['paper: tomorrow']);
    });

    it('unknown is to the pixel what a house without the binding shows, and nothing lies over it', async () => {
        const plain = picture(await show());
        expect(el.renderRoot.querySelector('.due-labels')).toBeNull();
        el.remove();
        const bound = picture(await show({residual: null, organic: null, paper: null}));
        expect(differ(plain, bound)).toBe(0);
        expect(el.renderRoot.querySelector('.due-labels')).toBeNull();
        expect(el.renderRoot.querySelector('.summary')).toBeNull(); // nothing to sum up
    });

    it('draw nothing while nothing changes, and one frame for a new date', async () => {
        await show({residual: 3, organic: 1, paper: 9, bags: 1});
        const n = el.framesDrawn;
        await wait(1500);
        expect(el.framesDrawn).toBe(n);
        say('paper', date(8));
        await quiet();
        expect(el.framesDrawn - n).toBeLessThanOrEqual(2);
        const m = el.framesDrawn;
        say('paper', date(8)); // the same again
        await quiet();
        expect(el.framesDrawn - m).toBeLessThanOrEqual(2);
    });

    it('today: the lid opens for a moment, then the view is still again', async () => {
        const view = await show({residual: 0});
        expect(labels()).toEqual(['residual: today']);
        const lid = view.stateLayer.movers.get(BIN.residual)[0];
        await until(() => lid.userData.motionState > 0.7, {timeout: 8000});
        await until(() => lid.userData.motionState === 0, {timeout: 8000});
        await quiet();
        const n = el.framesDrawn;
        await wait(2000);
        expect(el.framesDrawn).toBe(n);
    });

    it.each(['reduced motion', 'the tier low', 'off screen'])('today, %s: nothing moves', async why => {
        if (why === 'reduced motion') window.matchMedia = q => (q.includes('reduced-motion') ? {matches: true, addEventListener() {}, removeEventListener() {}} : matchMedia.call(window, q));
        const away = why === 'off screen';
        const view = await show({residual: away ? 5 : 0}, why === 'the tier low' ? {quality: 'low'} : {});
        if (away) {
            // gone before the day comes: however long the page took, no lid has begun to open
            el.style.left = '-2000px';
            // (WebKit looks at what is visible only while the page draws frames)
            for (let i = 0; i < 300 && view._visible; i++) await new Promise(r => requestAnimationFrame(r));
            expect(view._visible).toBe(false);
            say('residual', date(0));
            await until(() => view.stateLayer.bins.labels[0]?.days === 0);
        } else {
            expect(labels()).toEqual(['residual: today']);
        }
        const lid = view.stateLayer.movers.get(BIN.residual)[0], n = el.framesDrawn;
        await wait(5000);
        expect(lid.userData.motionState).toBe(0);
        expect(el.framesDrawn).toBe(n);
        // collected: the level is where it belongs at once
        say('residual', date(7));
        await wait(300);
        expect(view.stateLayer.bins.animating).toBe(false);
    }, 20000);

    it('the day changes at midnight without a message: tomorrow, today, over', async () => {
        vi.setSystemTime(new Date(2027, 0, 5, 23, 59, 59, 700));
        const view = await show({paper: 1});
        // the page took longer than that to load: the clock of the test stands
        expect(labels()).toEqual(['paper: tomorrow']);
        vi.setSystemTime(new Date(2027, 0, 6, 0, 0, 0, 5));
        await until(() => labels()[0] === 'paper: today', {timeout: 3000});
        // a page that was hidden over midnight looks at the clock when it is seen again
        clearTimeout(el._dayTimer);
        vi.setSystemTime(new Date(2027, 0, 7, 9));
        document.dispatchEvent(new Event('visibilitychange'));
        await until(() => labels().length === 0, {timeout: 3000});
        await quiet();
        const m = view.stateLayer.pieceMeshes(BIN.paper)[0];
        expect(m.material).toBe(view._roleMaterial(m));
    });

    it('two side by side have one label; a tap on it opens both with their dates', async () => {
        window.feezal.locale = 'de-DE';
        await show({organic: 1, paper: 1, residual: 9});
        expect(labels()).toEqual(['organic + paper: morgen']);
        const b = el.renderRoot.querySelector('.due');
        expect(b.textContent).toBe('organic + paper, morgen');
        expect(parseFloat(getComputedStyle(b).fontSize)).toBeGreaterThanOrEqual(14);
        b.click();
        await el.updateComplete;
        expect(el.renderRoot.querySelector('.panel h2').textContent).toBe('organic + paper');
        const rows = [...el.renderRoot.querySelectorAll('.panel .row')].map(r => r.textContent);
        expect(rows).toEqual(['organicMittwoch, 6. Januar 2027 (morgen)', 'paperMittwoch, 6. Januar 2027 (morgen)']);
        // the open panel follows
        say('paper', '');
        await until(() => el.renderRoot.querySelector('.panel').textContent.includes('Keine Abholung bekannt'));
    });

    it('a new language of the site is a new label at once, also in what a ring says', async () => {
        await show({paper: 3, residual: 1});
        const speak = async locale => {
            window.feezal.locale = locale;
            document.dispatchEvent(new CustomEvent('feezal-locale-change'));
            await quiet();
            return labels().join('; ');
        };
        expect(labels().join('; ')).toMatch(/tomorrow.*in 3 days|in 3 days.*tomorrow/);
        expect(await speak('de')).toMatch(/morgen.*in 3 Tagen|in 3 Tagen.*morgen/);
        expect(await speak('fr')).toMatch(/demain.*dans 3 jours|dans 3 jours.*demain/);
    });

    it('a label is not shown through the house; it is looked at once, when the camera rests', async () => {
        const view = await show({paper: 1}, {}, false);
        const look = async position => {
            view._jumpTo({position, target: [2.5, 0.5, 9.5], fov: 32});
            view._usingDefault = false;
            await quiet();
            return labels();
        };
        expect(await look([2.5, 3, 20])).toEqual(['paper: tomorrow']);
        expect(await look([2.5, 1.2, -14])).toEqual([]);
        const rays = vi.spyOn(view, 'hiddenByHouse'), n = el.framesDrawn;
        view.requestRender();
        await wait(1000);
        expect(rays).not.toHaveBeenCalled();
        expect(el.framesDrawn - n).toBe(1);
        expect(await look([2.5, 3, 20])).toEqual(['paper: tomorrow']);
        expect(rays).toHaveBeenCalledTimes(1);
    });

    it('a tap on a bin opens its date; the whole house has labels for today and tomorrow only', async () => {
        const view = await show({paper: 3, residual: 8});
        expect(labels()).toEqual(['paper: in 3 days']);
        expect(el.renderRoot.querySelector('.due svg text').textContent).toBe('3');
        const [x, y] = view.screenPoint(LOW);
        const hit = view.pick(x, y);
        expect(hit.piece).toBe(BIN.paper);
        el.tap(hit);
        await el.updateComplete;
        expect(el.renderRoot.querySelector('.panel .row').textContent).toContain('2027 (in 3 days)');
        el.closePanel();
        view.setState('house', {animate: false});
        await quiet();
        expect(labels()).toEqual([]);
        say('paper', date(1));
        await quiet();
        expect(labels()).toEqual(['paper: tomorrow']);
    });

    it('labels go with the garden', async () => {
        await show({paper: 1});
        el.outdoor = false;
        await quiet();
        expect(labels()).toEqual([]);
    });
});

describe.runIf(hasWebgl2)('bags', () => {
    const AT = [3.42, 0.1, 9.55];

    it('come 24 hours before the collection by the clock, and go when its day is over', async () => {
        vi.setSystemTime(new Date(2027, 0, 5, 5, 0));
        const view = await show({bags: 1});
        const [x, y] = view.screenPoint([3.6, 0.1, 9.3]);
        const there = () => view.pick(x, y).piece === BIN.bags;
        const empty = picture(view);
        expect([there(), labels()]).toEqual([false, []]); // 25 hours before: nothing to see, nothing to tap
        vi.setSystemTime(new Date(2027, 0, 5, 5, 59, 59, 900));
        el._armDay();
        vi.setSystemTime(new Date(2027, 0, 5, 6, 0));
        await until(there, {timeout: 15000});
        await quiet();
        expect(labels()).toEqual(['bags: tomorrow']);
        vi.setSystemTime(new Date(2027, 0, 6, 12, 0));
        el._checkDay();
        await quiet();
        expect([there(), labels()]).toEqual([true, ['bags: today']]);
        vi.setSystemTime(new Date(2027, 0, 7, 0, 0));
        el._checkDay();
        await until(() => !there(), {timeout: 5000});
        await quiet();
        expect(labels()).toEqual([]);
        expect(differ(empty, picture(view))).toBe(0);
    });

    it('without a date: not there in the viewer, faint in the editor, as drawn without a binding', async () => {
        const drawn = pixel(await show(), AT);
        el.remove();
        const viewer = pixel(await show({bags: null}), AT);
        el.remove();
        window.feezal.isEditor = true;
        const view = await show({bags: null});
        const editor = pixel(view, AT);
        expect(viewer).not.toEqual(drawn);
        expect(editor).not.toEqual(drawn);
        expect(editor).not.toEqual(viewer);
        const [x, y] = view.screenPoint([3.6, 0.1, 9.3]);
        expect(view.pick(x, y).piece).toBe(BIN.bags); // to be found and bound
    });
});

describe('refuse bins in the plan and the inspector', () => {
    it('the plan has them with their labels; a tap opens the date', async () => {
        await show({residual: 1, organic: 1, paper: 8, bags: null}, {mode: '2d'});
        await until(() => el.renderRoot.querySelector('.due-label'));
        const label = el.renderRoot.querySelector('.due-label');
        expect(label.getAttribute('aria-label')).toBe('residual + organic: tomorrow');
        expect(el.renderRoot.querySelectorAll('.piece.bound')).toHaveLength(3); // no bags
        label.dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true}));
        await el.updateComplete;
        expect(el.renderRoot.querySelectorAll('.panel .row')).toHaveLength(2);
    });

    it('the inspector offers the bins of the house first; a topic binds one, none takes it off', async () => {
        await show({}, {mode: '2d'});
        const insp = document.createElement('feezal-element-basic-house-3d-inspector');
        insp.element = el;
        insp.addEventListener('feezal-attribute-changed', e => el.setAttribute(e.detail.name, e.detail.value));
        document.body.append(insp);
        try {
            await insp.updateComplete;
            const rows = () => [...insp.renderRoot.querySelectorAll('.bins .bin')];
            expect(rows().map(r => r.dataset.piece)).toEqual(Object.values(BIN));
            const set = async (field, value) => {
                field.value = value;
                field.dispatchEvent(new CustomEvent('sl-change', {bubbles: true}));
                await el.updateComplete;
                await insp.updateComplete;
            };
            await set(rows()[2].querySelector('feezal-topic-input'), 'bins/paper');
            expect(el.bindingDefs.devices).toMatchObject([{fn: 'collection', nodes: [BIN.paper], attrs: {subscribe: 'bins/paper'}}]);
            await set(rows()[2].querySelector('sl-input'), '28');
            await set(rows()[3].querySelector('feezal-topic-input'), 'bins/bags');
            await set(rows()[3].querySelector('sl-input'), '7:30');
            expect(el.bindingDefs.devices.map(d => d.attrs)).toEqual([{subscribe: 'bins/paper', cycle: '28'}, {subscribe: 'bins/bags', 'collection-time': '7:30'}]);
            rows()[2].querySelector('sl-button').click();
            await el.updateComplete;
            expect(el.bindingDefs.devices.map(d => d.nodes[0])).toEqual([BIN.bags]);
        } finally {
            insp.remove();
        }
    });
});
