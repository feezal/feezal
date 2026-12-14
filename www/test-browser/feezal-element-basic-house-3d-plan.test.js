/**
 * feezal-element-basic-house-3d as a floor plan: what browsers without WebGL 2 get (and `mode="2d"`). The storeys
 * side by side and one storey's plan, the bound devices' states in the 3D view's vocabulary, taps, long presses
 * and the keyboard, the room panel and the summary — all without three.js.
 *
 * The house is the synthetic one of test/fixtures/house-3d; the MQTT traffic goes through the fake connection.
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach} from 'vitest';
import '@feezal/feezal-element-basic-house-3d';
import {importSh3d} from '@feezal/feezal-element-basic-house-3d/import/import.js';
import {serializeBindings} from '@feezal/feezal-element-basic-house-3d/bindings.js';
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';
import {Scene, Mesh, BoxGeometry, MeshStandardMaterial} from 'three';
import {syntheticHome} from '../test/fixtures/house-3d/homes.js';
import {setupFeezal, until} from './helpers.js';

const House = customElements.get('feezal-element-basic-house-3d');

const BINDINGS = {
    rooms: {'room-living': {area: 'Living'}},
    devices: [
        {id: 'lamp', fn: 'light', node: 'lamp-1', room: 'room-living', label: 'Floor lamp',
            attrs: {'payload-mode': 'separate', subscribe: 'test/lamp', publish: 'test/lamp/set', 'publish-state': 'test/lamp/set', 'payload-on': 'ON', 'payload-off': 'OFF'}},
        {id: 'door', fn: 'contact', node: 'door-front', room: 'room-living', label: 'Front door contact',
            attrs: {subscribe: 'test/door', 'payload-open': 'OPEN', 'payload-tilted': 'TILTED'}},
        {id: 'lock', fn: 'lock', node: 'door-front', room: 'room-living', label: 'Front door', attrs: {subscribe: 'test/lock', publish: 'test/lock/set'}},
        {id: 'blind', fn: 'blind', node: 'window-upper', label: 'Bedroom blind',
            attrs: {'payload-mode': 'separate', 'subscribe-position': 'test/blind/pos', 'publish-command': 'test/blind/set'}},
        {id: 'tv', fn: 'switch', node: 'chair-3', room: 'room-living', label: 'TV', attrs: {subscribe: 'test/tv', publish: 'test/tv/set', 'payload-on': 'ON', 'payload-off': 'OFF'}},
        {id: 'temp', fn: 'temperature', room: 'room-living', component: 'sensor', label: 'Temperature', attrs: {subscribe: 'test/temp'}},
    ],
};

let houseUrl, plainUrl;
beforeAll(async () => {
    const res = await importSh3d(syntheticHome(), {sourceName: 'synthetic.sh3d'});
    houseUrl = URL.createObjectURL(new Blob([res.glb], {type: 'model/gltf-binary'}));
    const scene = new Scene();
    scene.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial()));
    plainUrl = URL.createObjectURL(new Blob([await new GLTFExporter().parseAsync(scene, {binary: true})], {type: 'model/gltf-binary'}));
});

let el, conn, restoreGl;
beforeEach(() => {
    conn = setupFeezal().connection;
    localStorage.setItem('feezal-house-3d-quality', 'low');
});
afterEach(() => {
    el?.remove();
    el = null;
    restoreGl?.();
    restoreGl = null;
});

async function show(attrs = {}) {
    el = document.createElement('feezal-element-basic-house-3d');
    el.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:360px';
    el.setAttribute('src', houseUrl);
    el.setAttribute('bindings', serializeBindings(BINDINGS));
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    document.body.append(el);
    await until(() => ['ready', 'plan', 'error', 'nowebgl'].includes(el._status), {timeout: 20000});
    await el.updateComplete;
}

/** A browser without WebGL 2, for the length of a test. */
function withoutWebgl2() {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return type === 'webgl2' ? null : orig.call(this, type, ...rest);
    };
    restoreGl = () => (HTMLCanvasElement.prototype.getContext = orig);
}

const $ = sel => el.renderRoot.querySelector(sel);
const $$ = sel => [...el.renderRoot.querySelectorAll(sel)];
const rerender = async () => {
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    await el.updateComplete;
};
const deliver = async (topic, payload) => {
    conn.deliver(topic, payload);
    await rerender();
};
const published = topic => conn.published.filter(p => p.topic === topic).map(p => p.payload);
const openGround = async () => {
    el.setState('ground');
    await el.updateComplete;
};

describe('the floor plan instead of 3D', () => {
    it('without WebGL 2 the house is its floor plan: the storeys side by side, no canvas', async () => {
        withoutWebgl2();
        const loaded = new Promise(r => document.addEventListener('feezal-house-3d-load', e => r(e.detail), {once: true}));
        await show();
        expect(el._status).toBe('plan');
        expect((await loaded).mode).toBe('plan');
        expect($('canvas')).toBeNull();
        expect(el._view).toBeNull();
        expect($$('.storey-card').map(b => b.querySelector('.caption').textContent)).toEqual(['Upper floor', 'Ground floor / Garden']);
        expect($$('.bar button').map(b => b.textContent.trim())).toEqual(['House', 'Upper floor', 'Ground floor / Garden']);
        expect(el.houseIndex.room('room-living').name).toBe('Living');
    });

    it('mode="2d" draws the plan where WebGL 2 is there; a storey card opens the storey', async () => {
        await show({mode: '2d'});
        expect(el._status).toBe('plan');
        expect($('canvas')).toBeNull();
        const states = [];
        el.addEventListener('feezal-house-3d-state', e => states.push(e.detail.state));
        $$('.storey-card')[1].click();
        await el.updateComplete;
        expect(states).toEqual(['ground']);
        expect(el.state).toBe('ground');
        expect($$('.storey-card').length).toBe(0);
        const living = $('.room[data-room="room-living"]');
        expect(living.getAttribute('aria-label')).toBe('Living');
        expect(living.querySelector('text').textContent).toBe('Living');
        expect($('.piece.light[data-piece="lamp-1"]')).toBeTruthy();
        expect($('.piece.door[data-piece="door-front"]')).toBeTruthy();
        // the bar goes back to the house
        $$('.bar button')[0].click();
        await el.updateComplete;
        expect(el.state).toBe('house');
        expect($$('.storey-card').length).toBe(2);
    });

    it('starts in the storey of `start`', async () => {
        await show({mode: '2d', start: 'upper'});
        expect(el.state).toBe('upper');
        expect($('.piece.window[data-piece="window-upper"]')).toBeTruthy();
    });

    it('a plain model has no plan and says so', async () => {
        el = document.createElement('feezal-element-basic-house-3d');
        el.setAttribute('mode', '2d');
        el.setAttribute('src', plainUrl);
        document.body.append(el);
        await until(() => el._status === 'nowebgl', {timeout: 10000});
        await el.updateComplete;
        expect(el.renderRoot.textContent).toContain('This model has no floor plan');
    });
});

describe('the devices on the plan', () => {
    it('a switch on a lamp lights it like a light; the lamp is on when either device is', async () => {
        BINDINGS.devices.push({id: 'relay', fn: 'switch', nodes: ['lamp-1'], room: 'room-living', label: 'Relay', attrs: {subscribe: 'test/relay', publish: 'test/relay/set', 'payload-on': 'true'}});
        try {
            await show({mode: '2d'});
            await openGround();
            await deliver('test/lamp', 'OFF');
            await deliver('test/relay', {val: true});
            expect($('.piece.light.on[data-piece="lamp-1"] .glow')).toBeTruthy();
            expect($('.room[data-room="room-living"] .tint')).toBeTruthy();
            await deliver('test/relay', {val: false});
            expect($('.piece.light.on')).toBeNull();
            await deliver('test/lamp', 'ON');
            expect($('.piece.light.on[data-piece="lamp-1"]')).toBeTruthy();
        } finally {
            BINDINGS.devices.pop();
        }
    });


    it('draws the states in the 3D vocabulary', async () => {
        await show({mode: '2d'});
        await openGround();
        await deliver('test/lamp', 'ON');
        expect($('.piece.light.on[data-piece="lamp-1"] .glow')).toBeTruthy();
        expect($('.room[data-room="room-living"] .tint')).toBeTruthy();
        expect($('[data-piece="lamp-1"]').getAttribute('aria-label')).toBe('Floor lamp: on');
        expect($('.room[data-room="room-living"]').getAttribute('aria-label')).toBe('Living, lights on');
        await deliver('test/door', 'OPEN');
        expect($('.piece.door.open')).toBeTruthy();
        await deliver('test/lock', 'UNLOCKED');
        expect($('.piece.door.unlocked')).toBeTruthy();
        await deliver('test/tv', 'ON');
        expect($('.piece.on[data-piece="chair-3"]')).toBeTruthy();
        await deliver('test/lamp', 'OFF');
        expect($('.piece.light.on')).toBeNull();
        expect($('.room[data-room="room-living"] .tint')).toBeNull();
        // the temperature layer
        await deliver('test/temp', '24');
        el.setAttribute('layer', 'temperature');
        await rerender();
        expect($('.room[data-room="room-living"] .tint').style.fill).toMatch(/^rgb/);
        // a blind at 25 % covers three quarters of its window
        el.setState('upper');
        await deliver('test/blind/pos', '25');
        const mark = $('[data-piece="window-upper"] .mark');
        const blind = $('[data-piece="window-upper"] .blind');
        expect(Number(blind.getAttribute('width')) / Number(mark.getAttribute('width'))).toBeCloseTo(0.75, 2);
    });

    it('a tap on a lamp switches it; on a lock it asks first; on a room it opens the panel', async () => {
        await show({mode: '2d'});
        await openGround();
        $('[data-piece="lamp-1"]').dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true}));
        expect(published('test/lamp/set')).toEqual(['ON']);
        $('[data-piece="door-front"]').dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true}));
        await el.updateComplete;
        // the door has a lock (asks first) and a contact; the lock's question comes first
        expect($('.confirm')).toBeTruthy();
        $('.confirm .actions button').click(); // cancel
        await el.updateComplete;
        expect(published('test/lock/set')).toEqual([]);
        $('.room[data-room="room-living"] .base').dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true}));
        await el.updateComplete;
        expect($('.panel h2').textContent).toBe('Living');
        expect($$('.panel-body > *').length).toBeGreaterThan(0);
    });

    it('a long press on a lamp opens its details instead of switching it', async () => {
        await show({mode: '2d'});
        await openGround();
        const lamp = $('[data-piece="lamp-1"] .mark');
        lamp.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, composed: true, button: 0}));
        await new Promise(r => setTimeout(r, 650));
        lamp.dispatchEvent(new PointerEvent('pointerup', {bubbles: true, composed: true}));
        lamp.dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true}));
        await el.updateComplete;
        expect(published('test/lamp/set')).toEqual([]);
        expect($('.panel h2').textContent).toBe('Floor lamp');
    });

    it('keyboard: rooms and devices are focusable; Enter taps, Shift+Enter opens details', async () => {
        await show({mode: '2d'});
        await openGround();
        const lamp = $('[data-piece="lamp-1"]');
        const room = $('.room[data-room="room-living"]');
        expect(lamp.getAttribute('tabindex')).toBe('0');
        expect(room.getAttribute('tabindex')).toBe('0');
        expect(room.getAttribute('role')).toBe('button');
        lamp.focus();
        expect(el.renderRoot.activeElement).toBe(lamp);
        // the focus is drawn: the mark takes the accent outline
        expect(getComputedStyle(lamp.querySelector('.mark')).strokeWidth).toBe('4px');
        lamp.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, composed: true}));
        expect(published('test/lamp/set')).toEqual(['ON']);
        lamp.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', shiftKey: true, bubbles: true, composed: true}));
        await el.updateComplete;
        expect($('.panel h2').textContent).toBe('Floor lamp');
        el.closePanel();
        await el.updateComplete;
        room.dispatchEvent(new KeyboardEvent('keydown', {key: ' ', bubbles: true, composed: true}));
        await el.updateComplete;
        expect($('.panel h2').textContent).toBe('Living');
    });

    it('the summary counts and switches off on the plan too', async () => {
        await show({mode: '2d'});
        await deliver('test/lamp', 'ON');
        expect($('.summary').textContent).toContain('1 light on');
        $('.summary button').click();
        await el.updateComplete;
        $('.confirm button.go').click();
        expect(published('test/lamp/set')).toEqual(['OFF']);
    });

    it('in the editor a tap does nothing', async () => {
        globalThis.feezal.isEditor = true;
        try {
            await show({mode: '2d'});
            await openGround();
            $('[data-piece="lamp-1"]').dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true}));
            expect(published('test/lamp/set')).toEqual([]);
        } finally {
            globalThis.feezal.isEditor = false;
        }
    });
});

describe('switching between 3D and the plan', () => {
    it('keeps the storey shown', async () => {
        const gl = !!document.createElement('canvas').getContext('webgl2');
        if (!gl) return;
        House.autoProbe = false;
        try {
            await show({mode: '2d'});
            await openGround();
            el.setAttribute('mode', 'auto');
            await until(() => el._status === 'ready', {timeout: 20000});
            expect(el.state).toBe('ground');
            expect($('canvas')).toBeTruthy();
            el.setAttribute('mode', '2d');
            await until(() => el._status === 'plan', {timeout: 20000});
            await el.updateComplete;
            expect(el.state).toBe('ground');
            expect($('canvas')).toBeNull();
            expect($('.room[data-room="room-living"]')).toBeTruthy();
        } finally {
            House.autoProbe = true;
        }
    });
});
