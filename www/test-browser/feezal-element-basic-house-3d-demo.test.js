/**
 * feezal-element-basic-house-3d on the demo house that ships with it: imported in the Web Worker, shown in 3D and
 * as a floor plan, and the whole state vocabulary driven by MQTT on it — lamps (on, brightness, colour), doors and
 * windows (open, tilted, closed), blinds, a lock (unlocked, jammed), a switched device, temperature and presence.
 * Also the editor's ways to it: "Use the demo house" in the inspector and in the Generate wizard.
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach} from 'vitest';
import '@feezal/feezal-element-basic-house-3d';
import {importInWorker} from '@feezal/feezal-element-basic-house-3d/import/client.js';
import {serializeBindings} from '@feezal/feezal-element-basic-house-3d/bindings.js';
import {demoHouse, DEMO_FILE_NAME} from '@feezal/feezal-element-basic-house-3d/demo/demo-house.js';
import {setupFeezal, until} from './helpers.js';

customElements.get('feezal-element-basic-house-3d').autoProbe = false;

const hasWebgl2 = (() => {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch {
        return false;
    }
})();

// one binding per word of the vocabulary, on the demo house's own pieces
const BINDINGS = {
    rooms: {'room-living': {area: 'Living room'}},
    devices: [
        {id: 'ceiling', fn: 'light', node: 'lamp-living', room: 'room-living', label: 'Ceiling light',
            attrs: {'payload-mode': 'separate', subscribe: 'demo/ceiling', publish: 'demo/ceiling/set', 'publish-state': 'demo/ceiling/set', 'subscribe-brightness': 'demo/ceiling/level', mode: 'brightness', 'payload-on': 'ON', 'payload-off': 'OFF'}},
        {id: 'floor', fn: 'light', node: 'lamp-living-floor', room: 'room-living', label: 'Floor lamp',
            attrs: {subscribe: 'demo/floor', publish: 'demo/floor/set', 'payload-on': 'ON', 'payload-off': 'OFF'}},
        {id: 'front', fn: 'contact', node: 'door-front', room: 'room-hall', label: 'Front door contact', attrs: {subscribe: 'demo/front', 'payload-open': 'OPEN'}},
        {id: 'lock', fn: 'lock', node: 'door-front', room: 'room-hall', label: 'Front door', attrs: {subscribe: 'demo/lock', publish: 'demo/lock/set'}},
        {id: 'window', fn: 'contact', node: 'window-kitchen', room: 'room-kitchen', label: 'Kitchen window', attrs: {subscribe: 'demo/window', 'payload-open': 'OPEN', 'payload-tilted': 'TILTED'}},
        {id: 'blind', fn: 'blind', node: 'window-living-north', room: 'room-living', label: 'Living room blind',
            attrs: {'payload-mode': 'separate', 'subscribe-position': 'demo/blind', 'publish-command': 'demo/blind/set'}},
        {id: 'tv', fn: 'switch', node: 'tv-living', room: 'room-living', label: 'TV', attrs: {subscribe: 'demo/tv', publish: 'demo/tv/set', 'payload-on': 'ON', 'payload-off': 'OFF'}},
        {id: 'temp', fn: 'temperature', room: 'room-kitchen', component: 'sensor', label: 'Kitchen temperature', attrs: {subscribe: 'demo/temp'}},
        {id: 'motion', fn: 'presence', room: 'room-office', label: 'Office motion', attrs: {subscribe: 'demo/motion', 'payload-active': 'ON'}},
    ],
};

let demoUrl, report;
beforeAll(async () => {
    const res = await importInWorker(demoHouse().buffer, {sourceName: DEMO_FILE_NAME});
    report = res.report;
    demoUrl = URL.createObjectURL(new Blob([res.glb], {type: 'model/gltf-binary'}));
}, 30000);

let el, conn;
beforeEach(() => {
    conn = setupFeezal().connection;
    localStorage.setItem('feezal-house-3d-quality', 'low');
});
afterEach(() => {
    el?.remove();
    el = null;
});

async function show(attrs = {}) {
    el = document.createElement('feezal-element-basic-house-3d');
    el.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:360px';
    el.setAttribute('src', demoUrl);
    el.setAttribute('bindings', serializeBindings(BINDINGS));
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    document.body.append(el);
    await until(() => ['ready', 'plan', 'error', 'nowebgl'].includes(el._status), {timeout: 20000});
    await el.updateComplete;
}

const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
const deliver = async (topic, payload) => {
    conn.deliver(topic, payload);
    await frame();
    await el.updateComplete;
};
const $ = sel => el.renderRoot.querySelector(sel);

describe('the demo house', () => {
    it('imports in the worker like any .sh3d', () => {
        expect(report.problems).toEqual([]);
        expect(report.counts).toMatchObject({levels: 3, rooms: 11, doors: 9, windows: 13, lights: 11});
    });

    it.runIf(hasWebgl2)('stands in 3D with its two storeys and rooms', async () => {
        await show();
        expect(el._status).toBe('ready');
        expect(el.storeys.map(s => s.name)).toEqual(['Ground floor / Garden', 'Upper floor']);
        expect(el.houseIndex.rooms.map(r => r.name)).toEqual(expect.arrayContaining(['Living room', 'Kitchen', 'Bedroom', "Kids' room", 'Terrace']));
        el.setState('upper', {animate: false});
        expect(el._view.state).toBe('upper');
    });

    it.runIf(hasWebgl2)('a storey that fades in shows its front: no floor or furniture through its walls', async () => {
        await show({look: 'colors', sun: 'fixed'});
        const view = el._view;
        const picture = () => {
            view.renderer.render(view.scene, view.camera);
            const gl = view.renderer.getContext();
            const out = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
            gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, out);
            return out;
        };
        view._frame = function () { // only the pictures taken here
            this._raf = 0;
        };
        view.setState('ground', {animate: false});
        view.setState('house');
        const {t0, dur, to} = view.anim;
        view._stepAnim(t0 + dur * 0.89); // nearly there: a few centimetres up, nearly opaque
        const {opacity} = view.info.storeys[1];
        expect(opacity).toBeGreaterThan(0.98);
        expect(opacity).toBeLessThan(0.999);
        view._jumpTo(to); // the same camera for both pictures
        const fading = picture();
        view._stepAnim(t0 + dur);
        const stands = picture();
        let other = 0;
        for (let i = 0; i < stands.length; i += 4) if ([0, 1, 2].some(k => Math.abs(stands[i + k] - fading[i + k]) > 40)) other++;
        // edges move by a pixel; what shines through covers whole pieces of the picture
        expect(other / (stands.length / 4)).toBeLessThan(0.012);
        // and once it stands the drawing order is what it was
        expect(view.info.meshes.every(m => m.mesh.renderOrder === 0)).toBe(true);
    });

    it.runIf(hasWebgl2)('3D: the whole state vocabulary on its pieces', async () => {
        await show();
        const layer = () => el._view.stateLayer;
        const overlays = name => layer().overlays.filter(o => o.name.startsWith(name));
        // lamps: on with a brightness, a colour of its own; the room tints
        await deliver('demo/ceiling', 'ON');
        await deliver('demo/ceiling/level', '40');
        await deliver('demo/floor', 'ON');
        expect(overlays('glow').length).toBe(2);
        expect(overlays('pool').length).toBe(2);
        expect(overlays('tint:room-living').length).toBe(1);
        expect(layer().pieceMeshes('lamp-living').some(m => m.material.emissive?.getHex())).toBe(true);
        // doors and windows: open, tilted, closed (the first state shown at once, later ones turn)
        const leaf = id => layer()._leafNodes(layer().index.piece(id))[0];
        const rest = leaf('door-front').quaternion.clone();
        await deliver('demo/front', 'OPEN');
        expect(leaf('door-front').quaternion.angleTo(rest)).toBeCloseTo(Math.PI / 2, 2);
        const wrest = leaf('window-kitchen').quaternion.clone();
        await deliver('demo/window', 'TILTED');
        expect(leaf('window-kitchen').quaternion.angleTo(wrest)).toBeCloseTo((12 * Math.PI) / 180, 2);
        await deliver('demo/window', 'CLOSED');
        await until(() => !layer().animating, {timeout: 3000});
        expect(leaf('window-kitchen').quaternion.angleTo(wrest)).toBeCloseTo(0, 4);
        // a blind at 30 %: a pane over 70 % of the window
        await deliver('demo/blind', '30');
        const pane = overlays('pane:window-living-north')[0];
        expect(pane.geometry.parameters.height).toBeCloseTo(layer().index.piece('window-living-north').size[1] * 0.7, 3);
        // the lock: unlocked and jammed colour the leaves
        await deliver('demo/lock', 'UNLOCKED');
        const tinted = () => {
            const meshes = [];
            leaf('door-front').traverse(o => o.isMesh && meshes.push(o));
            return meshes.filter(m => m.userData.tinted).map(m => `#${m.material.color.getHexString()}`);
        };
        expect(tinted().length).toBeGreaterThan(0);
        await deliver('demo/lock', 'JAMMED');
        expect(tinted().length).toBeGreaterThan(0);
        // the TV is on
        await deliver('demo/tv', 'ON');
        expect(layer().pieceMeshes('tv-living').some(m => m.material.emissive?.getHex())).toBe(true);
        // temperature and presence layers
        await deliver('demo/temp', '25');
        el.setAttribute('layer', 'temperature');
        await frame();
        expect(overlays('tint:room-kitchen').length).toBe(1);
        await deliver('demo/motion', 'ON');
        el.setAttribute('layer', 'presence');
        await frame();
        expect(overlays('tint:room-office').length).toBe(1);
        // the summary counts the ground floor
        el.setAttribute('layer', 'lights');
        el.setState('ground', {animate: false});
        await el.updateComplete;
        expect($('.summary').textContent).toMatch(/2 lights on · 1 device on · 1 open · 1 unlocked/);
    });

    it('2D: the same vocabulary on the floor plan', async () => {
        await show({mode: '2d'});
        expect(el._status).toBe('plan');
        el.setState('ground');
        await el.updateComplete;
        await deliver('demo/ceiling', 'ON');
        await deliver('demo/floor', 'ON');
        await deliver('demo/front', 'OPEN');
        await deliver('demo/window', 'TILTED');
        await deliver('demo/blind', '30');
        await deliver('demo/lock', 'UNLOCKED');
        await deliver('demo/tv', 'ON');
        expect(el.renderRoot.querySelectorAll('.piece.light.on').length).toBe(2);
        expect($('.room[data-room="room-living"] .tint')).toBeTruthy();
        expect($('[data-piece="door-front"]').classList.contains('open')).toBe(true);
        expect($('[data-piece="door-front"]').classList.contains('unlocked')).toBe(true);
        expect($('[data-piece="window-kitchen"]').classList.contains('open')).toBe(true);
        const w = $('[data-piece="window-living-north"]');
        expect(Number(w.querySelector('.blind').getAttribute('width')) / Number(w.querySelector('.mark').getAttribute('width'))).toBeCloseTo(0.7, 2);
        expect($('[data-piece="tv-living"]').classList.contains('on')).toBe(true);
        await deliver('demo/lock', 'JAMMED');
        expect($('[data-piece="door-front"]').classList.contains('jammed')).toBe(true);
        await deliver('demo/temp', '25');
        el.setAttribute('layer', 'temperature');
        await frame();
        await el.updateComplete;
        expect($('.room[data-room="room-kitchen"] .tint')).toBeTruthy();
        await deliver('demo/motion', 'ON');
        el.setAttribute('layer', 'presence');
        await frame();
        await el.updateComplete;
        expect($('.room[data-room="room-office"] .tint')).toBeTruthy();
    });
});

describe('one device, several pieces (the living room\'s light on both its lamps)', () => {
    const ONE = {rooms: {}, devices: [{id: 'living', fn: 'light', nodes: ['lamp-living', 'lamp-living-floor'], room: 'room-living', label: 'Living light',
        attrs: {'payload-mode': 'separate', subscribe: 'demo/one', publish: 'demo/one/set', 'publish-state': 'demo/one/set', 'payload-on': 'ON', 'payload-off': 'OFF'}}]};
    const published = topic => conn.published.filter(p => p.topic === topic).map(p => p.payload);

    it.runIf(hasWebgl2)('3D: both lamps glow, a tap on either toggles the one device, the summary counts it once', async () => {
        await show({bindings: serializeBindings(ONE), start: 'ground'});
        const layer = () => el._view.stateLayer;
        await deliver('demo/one', 'ON');
        for (const id of ['lamp-living', 'lamp-living-floor']) expect(layer().pieceMeshes(id).some(m => m.material.emissive?.getHex()), id).toBe(true);
        expect(layer().overlays.filter(o => o.name.startsWith('pool')).length).toBe(2);
        expect($('.summary').textContent.trim()).toMatch(/^1 light on(?! ·)/);
        el.tap({piece: 'lamp-living-floor', room: 'room-living'});
        el.tap({piece: 'lamp-living', room: 'room-living'});
        // the same device both times (it takes its new state at once): off, then on again
        expect(published('demo/one/set')).toEqual(['OFF', 'ON']);
        await deliver('demo/one', 'OFF');
        for (const id of ['lamp-living', 'lamp-living-floor']) expect(layer().pieceMeshes(id).some(m => m.material.emissive?.getHex()), id).toBe(false);
        el.longPress({piece: 'lamp-living-floor', room: 'room-living'});
        await el.updateComplete;
        expect(el._panel).toBeTruthy();
    });

    it('2D: both lamps light on the plan', async () => {
        await show({bindings: serializeBindings(ONE), mode: '2d'});
        el.setState('ground');
        await el.updateComplete;
        await deliver('demo/one', 'ON');
        expect([...el.renderRoot.querySelectorAll('.piece.light.on')].map(p => p.dataset.piece).sort()).toEqual(['lamp-living', 'lamp-living-floor']);
        expect($('.summary').textContent.trim()).toMatch(/^1 light on(?! ·)/);
    });

    it.runIf(hasWebgl2)('the match proposes the one light of a room for all its lamps; nothing is bound before it is accepted', async () => {
        await show({bindings: ''});
        window.feezal.discovery = {
            entities: async () => [{component: 'light', discovery_id: 'l/living', name: 'Living light', __area: 'Living room', config: {state_topic: 'h/l', command_topic: 'h/l/set'}}],
            resolveElementTag: (component, family) => `feezal-element-${family}-${component}`,
            stamp: (card, e) => (card.setAttribute('subscribe', e.config.state_topic), true),
            label: e => e.name,
            knownComponents: () => ['light'],
        };
        const insp = document.createElement('feezal-element-basic-house-3d-inspector');
        insp.addEventListener('feezal-attribute-changed', e => el.setAttribute(e.detail.name, e.detail.value));
        insp.element = el;
        document.body.append(insp);
        try {
            await insp._autoBind();
            await insp.updateComplete;
            const row = insp.renderRoot.querySelector('.proposal sl-checkbox.pick');
            expect(row.textContent).toContain('Living room ceiling lamp, Floor lamp');
            expect(el.bindingDefs.devices).toEqual([]);
            insp.renderRoot.querySelector('.proposal sl-button.accept').click();
            await insp.updateComplete;
            expect(el.bindingDefs.devices.map(d => d.nodes)).toEqual([['lamp-living', 'lamp-living-floor']]);
        } finally {
            insp.remove();
            delete window.feezal.discovery;
        }
    });
});

describe('the editor: the way to the demo house', () => {
    let origFetch;
    beforeEach(() => {
        origFetch = globalThis.fetch;
    });
    afterEach(() => {
        globalThis.fetch = origFetch;
    });

    it('"Use the demo house" in the inspector imports and stores it, with its credits', async () => {
        window.feezal.siteName = 'demo';
        const posts = [];
        globalThis.fetch = async (url, init) => {
            if (init?.method === 'POST') {
                posts.push(String(url));
                return new Response('{}', {status: 201});
            }
            return origFetch(url, init);
        };
        el = document.createElement('feezal-element-basic-house-3d');
        document.body.append(el);
        await el.updateComplete;
        const insp = document.createElement('feezal-element-basic-house-3d-inspector');
        const changes = [];
        insp.addEventListener('feezal-attribute-changed', e => changes.push(e.detail));
        insp.element = el;
        document.body.append(insp);
        await insp.updateComplete;
        expect(insp.renderRoot.querySelector('sl-button.demo').textContent).toContain('Use the demo house');
        await insp._importDemo();
        await insp.updateComplete;
        expect(insp._error).toBe('');
        expect(posts).toHaveLength(1);
        expect(posts[0]).toMatch(/path=house-3d%2Fdemo-house-[a-z0-9]+\.glb$/);
        expect(changes.at(-1)).toMatchObject({name: 'src'});
        expect(insp.renderRoot.textContent).toContain('Imported 3 levels, 11 rooms');
        expect(insp.renderRoot.textContent).toContain('no third-party model');
        insp.remove();
    }, 30000);
});
