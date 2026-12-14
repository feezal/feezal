/**
 * feezal-element-basic-house-3d: a lamp's light stays in its room. Lamps have no real lights and cast no shadows
 * (the wall panel cannot afford shadow maps); their pool of light on the floor and their glow are cut to the
 * lamp's room, so nothing shows through a wall on the next room's floor. Measured on rendered pixels: two rooms
 * sharing a wall, a ceiling lamp 40 cm from it.
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach} from 'vitest';
import '@feezal/feezal-element-basic-house-3d';
import {importSh3d} from '@feezal/feezal-element-basic-house-3d/import/import.js';
import {serializeBindings} from '@feezal/feezal-element-basic-house-3d/bindings.js';
import {twoRoomsHome} from '../test/fixtures/house-3d/homes.js';
import {setupFeezal, until} from './helpers.js';

customElements.get('feezal-element-basic-house-3d').autoProbe = false;

const hasWebgl2 = (() => {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch {
        return false;
    }
})();

const BINDINGS = {rooms: {}, devices: [{id: 'lamp', fn: 'light', nodes: ['lamp-wall'], room: 'room-lit', label: 'Ceiling lamp',
    attrs: {'payload-mode': 'separate', subscribe: 'test/lamp', 'payload-on': 'ON', 'payload-off': 'OFF'}}]};

let url, el, conn;
beforeAll(async () => {
    const {glb} = await importSh3d(twoRoomsHome(), {sourceName: 'two-rooms.sh3d'});
    url = URL.createObjectURL(new Blob([glb], {type: 'model/gltf-binary'}));
});
beforeEach(() => {
    conn = setupFeezal().connection;
    localStorage.setItem('feezal-house-3d-quality', 'medium');
    localStorage.setItem('feezal-house-3d-shadows', 'off');
});
afterEach(() => {
    el?.remove();
    el = null;
});

const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

/** The colour of the rendered image at a world point (rendered now, read back at once). */
function pixelAt(world) {
    const v = el._view;
    v.renderer.render(v.scene, v.camera);
    const canvas = v.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    const [cx, cy] = v.screenPoint(world);
    const x = Math.round(((cx - rect.left) * canvas.width) / rect.width);
    const y = Math.round(canvas.height - ((cy - rect.top) * canvas.height) / rect.height);
    const gl = v.renderer.getContext();
    const out = new Uint8Array(4);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return [...out.slice(0, 3)];
}
const change = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

describe.runIf(hasWebgl2)('a lamp lights its own room only', () => {
    it('the floor right behind the wall stays as it is while the lamp\'s room is lit', async () => {
        el = document.createElement('feezal-element-basic-house-3d');
        el.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:360px';
        el.setAttribute('src', url);
        el.setAttribute('bindings', serializeBindings(BINDINGS));
        el.setAttribute('sun', 'fixed');
        document.body.append(el);
        await until(() => ['ready', 'error', 'nowebgl'].includes(el._status), {timeout: 20000});
        expect(el._status).toBe('ready');
        el.setState('ground', {animate: false});
        // straight from above the shared wall (x = 4 m)
        el._view._jumpTo({position: [4, 9, 2.001], target: [4, 0, 2], fov: 50});
        await frame();
        const lit = [3.2, 0, 2]; // the lamp's room, 40 cm from the lamp
        const behind = [[4.2, 0, 2], [4.5, 0, 2], [4.2, 0, 1.4]]; // the next room, just behind the wall
        const before = {lit: pixelAt(lit), behind: behind.map(pixelAt)};
        conn.deliver('test/lamp', 'ON');
        await frame();
        expect(el.devices[0].state.on).toBe(true);
        expect(el._view.stateLayer.overlays.filter(o => o.name === 'pool').length).toBe(1);
        const after = {lit: pixelAt(lit), behind: behind.map(pixelAt)};
        // the lamp's room takes the light's colour (pool and tint) …
        expect(change(after.lit, before.lit)).toBeGreaterThan(30);
        // … the next room does not change at all
        after.behind.forEach((c, i) => expect(change(c, before.behind[i]), `point ${i}: ${before.behind[i]} → ${c}`).toBeLessThanOrEqual(3));
    });
});
