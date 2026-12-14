/**
 * feezal-element-basic-house-3d on the devices it runs on: the tier probe (measured on the first start, stored for
 * the device, re-run from the settings menu, once per page), and several houses on one page.
 *
 * The house is the synthetic one of test/fixtures/house-3d. Tests that draw need WebGL 2.
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach} from 'vitest';
import '@feezal/feezal-element-basic-house-3d';
import {deviceProbe} from '@feezal/feezal-element-basic-house-3d';
import {importSh3d} from '@feezal/feezal-element-basic-house-3d/import/import.js';
import {serializeBindings} from '@feezal/feezal-element-basic-house-3d/bindings.js';
import {syntheticHome} from '../test/fixtures/house-3d/homes.js';
import {setupFeezal, until} from './helpers.js';

const House = customElements.get('feezal-element-basic-house-3d');
const KEYS = ['feezal-house-3d-quality', 'feezal-house-3d-shadows', 'feezal-house-3d-probe'];

const hasWebgl2 = (() => {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch {
        return false;
    }
})();

let houseUrl;
beforeAll(async () => {
    const res = await importSh3d(syntheticHome(), {sourceName: 'synthetic.sh3d'});
    houseUrl = URL.createObjectURL(new Blob([res.glb], {type: 'model/gltf-binary'}));
});

const LAMP = serializeBindings({rooms: {}, devices: [
    {id: 'lamp', fn: 'light', node: 'lamp-1', room: 'room-living', label: 'Floor lamp',
        attrs: {subscribe: 'test/lamp', publish: 'test/lamp/set', 'payload-on': 'ON', 'payload-off': 'OFF'}},
]});

let els = [];
let conn;
beforeEach(() => {
    conn = setupFeezal().connection;
    for (const k of KEYS) localStorage.removeItem(k);
    House.autoProbe = true;
});
afterEach(() => {
    for (const el of els) el.remove();
    els = [];
    House.autoProbe = true;
});

/** Mount a house; resolves once it is ready (or gave up). */
async function show(attrs = {}, {left = 0} = {}) {
    const el = document.createElement('feezal-element-basic-house-3d');
    el.style.cssText = `position:fixed;left:${left}px;top:0;width:320px;height:240px`;
    el.setAttribute('src', houseUrl);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    document.body.append(el);
    els.push(el);
    await until(() => ['ready', 'error', 'nowebgl'].includes(el._status), {timeout: 20000});
    await el.updateComplete;
    return el;
}

const shadow = el => el.renderRoot;
const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
const stored = k => localStorage.getItem(k);

/** Replace a view's measurement by a table of frame rates per configuration; counts the calls. */
function fakeMeasure(el, table) {
    const calls = [];
    el._view.measure = async c => {
        calls.push(c);
        const key = c.quality === 'low' ? (c.lowPixelRatio < 1 ? 'lowScaled' : 'low') : c.quality === 'high' ? 'high' : c.shadows ? 'mediumShadows' : 'medium';
        return table[key];
    };
    return calls;
}

describe.runIf(hasWebgl2)('the tier probe', () => {
    it('measures the device on the first start and stores the tier it calls for', async () => {
        const el = await show();
        await until(() => el._probing, {timeout: 5000}).catch(() => {});
        await until(() => !el._probing && stored('feezal-house-3d-quality'), {timeout: 30000});
        await el.updateComplete;
        const rec = deviceProbe();
        expect(['low', 'medium', 'high']).toContain(rec.quality);
        expect(stored('feezal-house-3d-quality')).toBe(rec.quality);
        expect(rec.fps.mediumShadows).toBeGreaterThan(0);
        expect(rec.size).toEqual([320, 240]);
        // the view follows the result and draws again on demand
        expect(el._view.opts.quality).toBe(rec.quality);
        expect(el._view._probing).toBeFalsy();
        expect(shadow(el).querySelector('.measuring')).toBeNull();
        // the settings menu says what was measured
        shadow(el).querySelector('.settings').click();
        await el.updateComplete;
        expect(shadow(el).querySelector('.probe-result').textContent).toMatch(/^Measured: (low|medium|high)/);
    }, 40000);

    it('shows that it measures while it does', async () => {
        House.autoProbe = false;
        const el = await show();
        let release;
        el._view.measure = () => new Promise(r => (release = r));
        const run = el.measureDevice();
        await until(() => release, {timeout: 2000});
        await el.updateComplete;
        expect(shadow(el).querySelector('.measuring').textContent).toContain('Measuring this device');
        el._view.measure = async () => 100; // the remaining steps at once
        release(100);
        await run;
        await el.updateComplete;
        expect(shadow(el).querySelector('.measuring')).toBeNull();
    });

    it('does not measure when the device has a tier, or the attribute fixes one', async () => {
        localStorage.setItem('feezal-house-3d-quality', 'medium');
        const a = await show();
        await new Promise(r => setTimeout(r, 200));
        expect(a._probing).toBe(false);
        expect(deviceProbe()).toBeNull();
        localStorage.removeItem('feezal-house-3d-quality');
        const b = await show({quality: 'low'}, {left: 330});
        await new Promise(r => setTimeout(r, 200));
        expect(b._probing).toBe(false);
        expect(deviceProbe()).toBeNull();
    });

    it('a wall panel bound by the pixels it fills: low at 0.75 pixel ratio, drawn so', async () => {
        House.autoProbe = false;
        const el = await show();
        const calls = fakeMeasure(el, {mediumShadows: 14, medium: 20, low: 34, lowScaled: 50});
        const rec = await el.measureDevice();
        expect(calls.map(c => [c.quality, c.shadows, c.lowPixelRatio ?? null])).toEqual([
            ['medium', true, null], ['medium', false, null], ['low', false, 1], ['low', false, 0.75],
        ]);
        expect(rec).toMatchObject({quality: 'low', lowPixelRatio: 0.75});
        expect(stored('feezal-house-3d-quality')).toBe('low');
        expect(stored('feezal-house-3d-shadows')).toBeNull();
        expect(el._view.renderer.getPixelRatio()).toBe(0.75);
        // a manual choice keeps the measured pixel ratio for low
        el._setTier('medium');
        expect(el._view.opts.quality).toBe('medium');
        el._setTier('low');
        expect(el._view.renderer.getPixelRatio()).toBe(0.75);
    });

    it('medium with shadows where the device holds 45 fps with them', async () => {
        House.autoProbe = false;
        const el = await show();
        fakeMeasure(el, {mediumShadows: 47, high: 40});
        await el.measureDevice();
        expect(stored('feezal-house-3d-quality')).toBe('medium');
        expect(stored('feezal-house-3d-shadows')).toBe('on');
        expect(el._view.shadowsOn).toBe(true);
        shadow(el).querySelector('.settings').click();
        await el.updateComplete;
        expect(shadow(el).querySelector('.probe-result').textContent).toBe('Measured: medium with shadows (47 fps)');
    });

    it('"Measure again" in the settings menu runs it again over a stored tier', async () => {
        localStorage.setItem('feezal-house-3d-quality', 'low');
        const el = await show();
        const calls = fakeMeasure(el, {mediumShadows: 90, high: 80});
        shadow(el).querySelector('.settings').click();
        await el.updateComplete;
        expect(shadow(el).querySelector('.probe-result').textContent).toBe('Not measured on this device');
        shadow(el).querySelector('.menu button.measure').click();
        await until(() => stored('feezal-house-3d-quality') === 'high', {timeout: 5000});
        expect(calls.length).toBe(2);
        await until(() => el._view.opts.quality === 'high', {timeout: 5000});
        expect(el._view.renderer.getContext().getContextAttributes().antialias).toBe(true);
    });

    it('runs once for a page with several houses; all follow its result', async () => {
        House.autoProbe = false;
        const a = await show();
        const b = await show({}, {left: 330});
        const ca = fakeMeasure(a, {mediumShadows: 10, medium: 50});
        const cb = fakeMeasure(b, {mediumShadows: 99, high: 99});
        House.autoProbe = true;
        // b starts while a measures: it waits for a's result instead of measuring itself
        let release;
        const gate = new Promise(r => (release = r));
        const measure = a._view.measure;
        a._view.measure = async c => {
            await gate;
            return measure(c);
        };
        const ra = a.measureDevice();
        b._maybeProbe();
        await b.updateComplete;
        expect(b._probing).toBe(true);
        release();
        await ra;
        await until(() => !b._probing, {timeout: 5000});
        expect(ca.length).toBe(2);
        expect(cb.length).toBe(0);
        expect(stored('feezal-house-3d-quality')).toBe('medium');
        expect(a._view.opts.quality).toBe('medium');
        expect(b._view.opts.quality).toBe('medium');
    });
});

describe.runIf(hasWebgl2)('a lost WebGL context', () => {
    beforeEach(() => {
        localStorage.setItem('feezal-house-3d-quality', 'low');
    });
    afterEach(() => {
        House.restoreTimeout = 4000;
    });

    it('says so while it is lost, then builds the view again with its storey, states and panel', async () => {
        const el = await show({bindings: LAMP});
        conn.deliver('test/lamp', 'ON');
        await frame();
        expect(el._view.stateLayer.overlays.some(o => o.name === 'pool')).toBe(true);
        el.setState('ground', {animate: false});
        el.openPanel({room: 'room-living'});
        await el.updateComplete;
        const old = el._view;
        const ext = old.renderer.getContext().getExtension('WEBGL_lose_context');
        ext.loseContext();
        await until(() => el._status === 'lost', {timeout: 3000});
        await el.updateComplete;
        expect(shadow(el).textContent).toContain('The 3D view is being restored');
        expect(old.contextLost).toBe(true);
        const frames = old.frames;
        old.requestRender();
        await frame();
        expect(old.frames).toBe(frames); // nothing is drawn on a lost context
        ext.restoreContext();
        await until(() => el._status === 'ready' && el._view && el._view !== old, {timeout: 10000});
        await el.updateComplete;
        // the old view is gone without a trace, the new one shows what the old one showed
        expect(old._disposed).toBe(true);
        expect(old.renderer.domElement.isConnected).toBe(false);
        expect(shadow(el).querySelectorAll('.stage canvas').length).toBe(1);
        expect(el.state).toBe('ground');
        expect(el._view.state).toBe('ground');
        expect(el._panel?.room).toBe('room-living');
        await frame();
        expect(el._view.stateLayer.overlays.some(o => o.name === 'pool')).toBe(true);
        expect(el._view.frames).toBeGreaterThan(0);
        expect(el.rebuilds).toBe(1);
        // and it keeps following the device
        conn.deliver('test/lamp', 'OFF');
        await frame();
        expect(el._view.stateLayer.overlays.some(o => o.name === 'pool')).toBe(false);
    });

    it('builds the view on a new canvas when the context does not come back', async () => {
        House.restoreTimeout = 100;
        const el = await show();
        const old = el._view;
        old.renderer.getContext().getExtension('WEBGL_lose_context').loseContext();
        await until(() => el._status === 'lost', {timeout: 3000});
        await until(() => el._status === 'ready' && el._view !== old, {timeout: 10000});
        expect(old._disposed).toBe(true);
        expect(el._view.renderer.getContext().isContextLost()).toBe(false);
        expect(shadow(el).querySelectorAll('.stage canvas').length).toBe(1);
    });

    it('a house removed while its context is lost leaves nothing behind', async () => {
        const el = await show();
        const old = el._view;
        old.renderer.getContext().getExtension('WEBGL_lose_context').loseContext();
        await until(() => el._status === 'lost', {timeout: 3000});
        el.remove();
        els = [];
        expect(old._disposed).toBe(true);
        await new Promise(r => setTimeout(r, 50));
        expect(el._view).toBeNull();
    });
});
