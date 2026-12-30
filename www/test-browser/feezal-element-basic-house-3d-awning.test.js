/**
 * feezal-element-basic-house-3d in a real browser: an awning that a cover moves. A house exported from SourHouse3D with its
 * awning 40 % out (test/fixtures/house-3d/awning-40.glb), the position from a topic; pixels, frames, taps, the details and
 * the inspector.
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach} from 'vitest';
import '@feezal/feezal-element-basic-house-3d';
import '@feezal/feezal-element-glass-cover';
import glbUrl from '../test/fixtures/house-3d/awning-40.glb?url';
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

const ID = 'item-gcnxi45fy9';
const SIDE = {position: [13.5, 3.2, 15.5], target: [5.2, 1.6, 9.2], fov: 32};
const ATTRS = {'payload-mode': 'separate', 'subscribe-position': 'awning/position', 'publish-position': 'awning/position/set', 'publish-command': 'awning/set'};
const wait = ms => new Promise(r => setTimeout(r, ms));

let url, el, matchMedia, sent;
beforeAll(async () => {
    url = URL.createObjectURL(await (await fetch(glbUrl)).blob());
});
beforeEach(() => {
    setupFeezal();
    window.feezal.locale = 'en';
    sent = [];
    window.feezal.connection.pub = (t, v) => sent.push([t, v]);
    localStorage.removeItem('feezal-house-3d-quality');
    matchMedia = window.matchMedia;
});
afterEach(() => {
    el?.remove();
    el = null;
    window.matchMedia = matchMedia;
});

const say = position => window.feezal.connection.deliver('awning/position', position);
async function quiet() {
    for (let n = -1, i = 0; i < 100; i++) {
        await wait(150);
        // (a slow browser may need longer than that for one frame: nothing may be waiting either)
        if (n === el.framesDrawn && !el._statesQueued && !el._view?._raf && !el._view?.anim && !el._view?.stateLayer.animating) break;
        n = el.framesDrawn;
    }
    await el.updateComplete;
}
async function show(position, {attrs = {}, bound = true, ...more} = {}) {
    el = document.createElement('feezal-element-basic-house-3d');
    el.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:300px';
    const bindings = JSON.stringify({devices: [{id: 'a', fn: 'blind', nodes: [ID], label: 'Awning', tag: 'feezal-element-glass-cover', attrs: {...ATTRS, ...attrs}}]});
    for (const [k, v] of Object.entries({src: url, sun: 'fixed', quality: 'medium', look: 'colors', ...(bound ? {bindings} : {}), ...more})) el.setAttribute(k, v);
    document.body.append(el);
    await until(() => ['ready', 'error', 'plan'].includes(el._status), {timeout: 20000});
    if (bound && position !== null) say(position);
    if (el._view) {
        el._view._jumpTo(SIDE);
        el._view._usingDefault = false; // a camera of our own: a size that is reported late does not take it back
    }
    await quiet();
    return el._view;
}
const state = () => el._view.stateLayer.awnings.get(ID).userData.motionState;
function picture(view) {
    view.renderer.render(view.scene, view.camera);
    const gl = view.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
}
const differ = (a, b) => a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0);
/** What a tap in the middle of the cloth meets, at a share of its way out. */
const under = (view, share) => {
    const [x, y] = view.screenPoint([5, 3.04 - 0.705 * share, 8.26 + 2.71 * share]);
    return view.pick(x, y)?.piece ?? null;
};

describe.runIf(hasWebgl2)('an awning', () => {
    it('unknown is to the pixel what the house without the device shows', async () => {
        const plain = picture(await show(null, {bound: false}));
        el.remove();
        expect(differ(plain, picture(await show(null)))).toBe(0);
    });

    it('goes where the position says, draws while it is on its way, and is still again', async () => {
        const view = await show(0);
        expect(state()).toBeCloseTo(0);
        expect(under(view, 0.8)).not.toBe(ID);
        const n = el.framesDrawn, home = picture(view);
        say(100);
        await until(() => state() > 0.2 && state() < 0.95, {timeout: 5000});
        await quiet();
        expect(state()).toBe(1);
        expect(el.framesDrawn - n).toBeGreaterThan(3);
        expect(under(view, 0.8)).toBe(ID);
        const m = el.framesDrawn;
        say(100);
        await wait(1200);
        expect(el.framesDrawn - m).toBeLessThanOrEqual(1);
        say(0);
        await quiet();
        expect(differ(home, picture(view))).toBe(0);
    });

    it('with reduced motion it is there at once', async () => {
        window.matchMedia = q => (q.includes('reduced-motion') ? {matches: true, addEventListener() {}, removeEventListener() {}} : matchMedia.call(window, q));
        const view = await show(0);
        say(100);
        await until(() => state() > 0);
        expect(state()).toBe(1);
        expect(view.stateLayer.animating).toBe(false);
    });

    it('its shadow goes with it, and the camera stays where it is', async () => {
        const view = await show(0, {quality: 'high'});
        view.setState('house', {animate: false});
        await quiet();
        const camera = JSON.stringify(view.getCamera()), n = view.shadowUpdates;
        say(100);
        await quiet();
        expect(view.shadowUpdates).toBeGreaterThan(n + 1);
        const m = view.shadowUpdates;
        view.setState('house', {animate: false});
        await quiet();
        expect(JSON.stringify(view.getCamera())).toBe(camera);
        await wait(500);
        expect(view.shadowUpdates - m).toBeLessThanOrEqual(1);
    });

    it('a tap brings it in or out; a long press opens its card, whose slider sets the position', async () => {
        const view = await show(100);
        const [x, y] = view.screenPoint([5, 2.4, 10.4]);
        el.tap(view.pick(x, y));
        expect(sent).toEqual([['awning/set', 'CLOSE']]);
        say(0);
        await quiet();
        el.tap({piece: ID});
        expect(sent.at(-1)).toEqual(['awning/set', 'OPEN']);
        el.longPress({piece: ID});
        await el.updateComplete;
        const card = el.renderRoot.querySelector('.panel feezal-element-glass-cover');
        await until(() => card.cover);
        card.cover.setPosition(35);
        expect(sent.at(-1)).toEqual(['awning/position/set', '35']);
        card.cover.stop();
        expect(sent.at(-1)).toEqual(['awning/set', 'STOP']);
    });

    it('turned round: 100 % is in', async () => {
        await show(100, {attrs: {invert: ''}});
        expect(state()).toBeCloseTo(0);
        el.tap({piece: ID});
        expect(sent).toEqual([['awning/set', 'CLOSE']]);
    });
});

describe('an awning in the plan and the inspector', () => {
    it('the plan shows how far it is out; a tap moves it', async () => {
        await show(60, {mode: '2d'});
        await until(() => el.renderRoot.querySelector('.piece.awning'));
        const g = el.renderRoot.querySelector('.piece.awning');
        await until(() => g.getAttribute('aria-label') === 'Awning: out 60 %');
        g.dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true}));
        expect(sent).toEqual([['awning/set', 'CLOSE']]);
    });

    it('the inspector offers the covers that are awnings first; it can be turned round and taken off', async () => {
        await show(null, {bound: false, mode: '2d'});
        const cover = (id, device_class) => ({component: 'cover', discovery_id: id, name: id, config: {name: id, device_class}});
        window.feezal.discovery = {
            entities: async () => [cover('a blind', 'blind'), cover('the terrace', 'awning'), {component: 'light', discovery_id: 'lamp', name: 'lamp', config: {}}],
            resolveElementTag: () => 'feezal-element-glass-cover', label: e => e.name,
            stamp: (card, e) => (card.setAttribute('subscribe', `covers/${e.discovery_id}`), true),
        };
        const insp = document.createElement('feezal-element-basic-house-3d-inspector');
        insp.element = el;
        insp.addEventListener('feezal-attribute-changed', e => el.setAttribute(e.detail.name, e.detail.value));
        document.body.append(insp);
        try {
            const row = () => insp.renderRoot.querySelector(`.awnings [data-piece="${ID}"]`);
            await until(() => row()?.querySelector('.cover')?.options.length === 2);
            expect(row().querySelector('.cover').options.map(o => [o.label, o.group])).toEqual([['the terrace', 'Awnings'], ['a blind', 'Other covers']]);
            row().querySelector('.cover').dispatchEvent(new CustomEvent('feezal-change', {detail: {value: 'the terrace'}}));
            const after = async () => {
                await el.updateComplete;
                insp.requestUpdate();
                await insp.updateComplete;
                return el.bindingDefs.devices;
            };
            expect(await after()).toMatchObject([{fn: 'blind', nodes: [ID], room: null, discovery: 'the terrace', deviceClass: 'awning', attrs: {subscribe: 'covers/the terrace'}}]);
            const box = row().querySelector('sl-checkbox');
            box.checked = true;
            box.dispatchEvent(new CustomEvent('sl-change', {bubbles: true}));
            expect((await after())[0].attrs).toEqual({subscribe: 'covers/the terrace', invert: ''});
            row().querySelector('sl-button').click();
            expect(await after()).toEqual([]);
        } finally {
            insp.remove();
        }
    });
});
