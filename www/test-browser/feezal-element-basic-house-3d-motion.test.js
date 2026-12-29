/**
 * feezal-element-basic-house-3d in a real browser: what moves in a house whose file says how. The hand-made house of
 * test/fixtures/house-3d/moving.js, written to a GLB and loaded as any other; single pixels are read back.
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach} from 'vitest';
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';
import {HouseView} from '@feezal/feezal-element-basic-house-3d/runtime/house-view.js';
import {movingHouse} from '../test/fixtures/house-3d/moving.js';
import {setupFeezal} from './helpers.js';

const hasWebgl2 = (() => {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch {
        return false;
    }
})();

let url;
beforeAll(async () => {
    const glb = await new GLTFExporter().parseAsync(movingHouse(p => (p.window.shutter.color = '#00ff00')), {binary: true, onlyVisible: false});
    url = URL.createObjectURL(new Blob([glb], {type: 'model/gltf-binary'}));
});

let view, box;
beforeEach(() => {
    setupFeezal();
    box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:240px';
    document.body.append(box);
});
afterEach(() => {
    view?.dispose();
    view = null;
    box.remove();
});

async function show(opts = {}) {
    view = new HouseView(box, {quality: 'medium', look: 'colors', sun: 'fixed', ...opts});
    await view.load(url);
    return view;
}
/** Show the states of devices ([fn, piece, state]…), all of them. */
const apply = (...list) => view.setStates(list.map(([fn, node], i) => ({id: `d${i}`, fn, nodes: [node], room: null, attrs: {}})), new Map(list.map(([, , st], i) => [`d${i}`, st])), {layer: 'none'});

/** The colour (0…255) in the middle of the picture, looking from one point to another. */
function look(from, to) {
    view._jumpTo({position: from, target: to, fov: 30});
    view.renderer.render(view.scene, view.camera);
    const gl = view.renderer.getContext(), px = new Uint8Array(4);
    gl.readPixels(Math.floor(gl.drawingBufferWidth / 2), Math.floor(gl.drawingBufferHeight / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return [...px];
}
const green = ([r, g, b, a]) => a === 255 && g > 60 && r < g / 3 && b < g / 3;

describe.runIf(hasWebgl2)('shutters', () => {
    it.each(['low', 'medium'])('cover the window from the street and are seen from the room (%s)', async quality => {
        await show({quality});
        const street = () => look([2, 1.6, -4], [2, 1.6, 0]), room = () => look([2, 1.6, 3], [2, 1.6, 0]);
        expect(green(street())).toBe(false);
        apply(['blind', 'window', {position: 0}]);
        expect(green(street())).toBe(true);
        expect(green(room())).toBe(true);
        apply(['blind', 'window', {position: 80}]);
        expect(green(street())).toBe(false);
        expect(green(look([2, 2.1, -4], [2, 2.1, 0]))).toBe(true);
    });
});

describe.runIf(hasWebgl2)('furniture that moves', () => {
    it.each(['clay', 'colors', 'natural'])('a curtain is drawn in the look %s: the view’s own materials keep morphing', async l => {
        await show({look: l});
        const before = () => look([2.5, 1.2, 2], [2.5, 1.2, 5]);
        apply(['blind', 'curtain', {position: 100}]);
        const open = before();
        apply(['blind', 'curtain', {position: 0}]);
        view.stateLayer.step(performance.now() + 5000);
        expect(before()).not.toEqual(open);
        // and marked (a material of its own) as well
        apply(['blind', 'curtain', {position: 0}], ['switch', 'curtain', {on: true}]);
        expect(before()).not.toEqual(open);
        // a click finds the cloth where it is drawn now
        view.stateLayer.step(performance.now() + 5000);
        expect(view.pick(160, 120).piece).toBe('curtain');
        apply(['blind', 'curtain', {position: 100}]);
        view.stateLayer.step(performance.now() + 5000);
        view.renderer.render(view.scene, view.camera);
        expect(view.pick(160, 120).piece).not.toBe('curtain');
    });

    it('a projector lights its screen, and nothing while that is up', async () => {
        await show();
        const middle = () => look([3, 1.4, 2.5], [0, 1.4, 2.5]);
        const off = middle();
        apply(['switch', 'projector', {on: true}]);
        const [r, g, b] = middle();
        expect(b).toBeGreaterThan(150);
        expect([r, g, b]).not.toEqual(off.slice(0, 3));
        apply(['blind', 'screen', {position: 100}]);
        const wall = middle();
        apply(['switch', 'projector', {on: true}], ['blind', 'screen', {position: 100}]);
        expect(middle()).toEqual(wall);
    });
});
