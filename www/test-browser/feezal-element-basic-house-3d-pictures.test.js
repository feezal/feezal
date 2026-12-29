/**
 * feezal-element-basic-house-3d in a real browser: pictures inside a house file (format.js, "Pictures") — on the wall in
 * their own colours, lit like paper, within their limits, and gone from memory with their house.
 */
import {describe, it, expect, beforeEach, afterEach} from 'vitest';
import '@feezal/feezal-element-basic-house-3d';
import {serializeBindings} from '@feezal/feezal-element-basic-house-3d/bindings.js';
import {pictureHouse, pictureDoor, quarters, plain, png, PLAIN, PLATE, QUARTERS, FRONT, at} from '../test/fixtures/house-3d/pictures.js';
import {sourHouse} from '../test/fixtures/house-3d/sourhouse.js';
import {setupFeezal, until} from './helpers.js';

customElements.get('feezal-element-basic-house-3d').autoProbe = false;

const hasWebgl2 = (() => {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch {
        return false;
    }
})();

let el;
beforeEach(() => {
    setupFeezal();
    localStorage.removeItem('feezal-house-3d-quality');
});
afterEach(() => {
    el?.remove();
    el = null;
});

const urlOf = glb => URL.createObjectURL(new Blob([glb], {type: 'model/gltf-binary'}));
async function show(glb, attrs = {}) {
    el = document.createElement('feezal-element-basic-house-3d');
    el.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:240px';
    for (const [k, v] of Object.entries({src: urlOf(glb), sun: 'fixed', quality: 'medium', ...attrs})) el.setAttribute(k, v);
    document.body.append(el);
    await until(() => ['ready', 'error'].includes(el._status), {timeout: 20000});
    await el.updateComplete;
    expect(el._status).toBe('ready');
    return el._view;
}
const look = (view, [x, y], distance = 2) => {
    view._jumpTo({position: [x, y, FRONT + distance], target: [x, y, FRONT], fov: 40});
    view._usingDefault = false;
};
/** The colour (0…255) drawn at a point of the house. */
function pixelAt(view, p) {
    view._probing = true;
    view.renderer.shadowMap.needsUpdate = true;
    view.camera.updateMatrixWorld(true);
    view.renderer.render(view.scene, view.camera);
    const r = view.renderer.domElement.getBoundingClientRect();
    const [x, y] = view.screenPoint(p);
    const gl = view.renderer.getContext();
    const out = new Uint8Array(4);
    gl.readPixels(Math.round(((x - r.left) / r.width) * gl.drawingBufferWidth), Math.round((1 - (y - r.top) / r.height) * gl.drawingBufferHeight), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return [...out].slice(0, 3);
}
/** The middle of the picture at a place, or of one of its quarters (as QUARTERS). */
const spot = (place, quarter = null) => {
    const [x, y] = at(place);
    return quarter === null ? [x + 0.5, y + 0.25, FRONT] : [x + (quarter % 2 ? 0.75 : 0.25), y + (quarter < 2 ? 0.375 : 0.125), FRONT];
};
const near = (a, b, by) => a.forEach((v, i) => expect(Math.abs(v - b[i]), `${a} ~ ${b}`).toBeLessThanOrEqual(by));
/** Is a colour nearest to this of the four quarters? */
const nearest = c => QUARTERS.map((q, i) => [i, Math.acos(q.reduce((s, v, k) => s + v * c[k], 0) / Math.hypot(...q) / Math.hypot(...c))]).sort((a, b) => a[1] - b[1])[0][0];
const pictures = view => view.info.meshes.filter(m => m.picture);

describe.runIf(hasWebgl2)('pictures in a house file', () => {
    it.each(['low', 'medium', 'high'])('hang the right way round on the tier %s', async quality => {
        const view = await show(pictureHouse([quarters()]), {quality});
        look(view, spot(0));
        for (let q = 0; q < 4; q++) expect(nearest(pixelAt(view, spot(0, q))), `quarter ${q}`).toBe(q);
        expect(view.renderer.info.memory.textures).toBeGreaterThan(0);
    });

    it.each(['natural', 'colors'])('are paper in the look %s: the same colour as vertices of that colour beside it, by day and night', async name => {
        const view = await show(pictureHouse([plain(PLAIN)], {hang: [[0, 6]]}), {look: name});
        const [x, y] = [spot(6)[0], (spot(6)[1] + PLATE[1]) / 2];
        look(view, [x, y]);
        const day = pixelAt(view, spot(6));
        near(day, pixelAt(view, PLATE), 2);
        view._light = {sun: 0.1, sky: 0.2};
        view._applyLight();
        const night = pixelAt(view, spot(6));
        near(night, pixelAt(view, PLATE), 2);
        expect(night[0]).toBeLessThan(day[0] * 0.7);
    });

    it('are blank in the look clay, and back in the next look', async () => {
        const view = await show(pictureHouse([quarters()]), {look: 'clay'});
        look(view, spot(0));
        near(pixelAt(view, spot(0, 0)), pixelAt(view, spot(0, 3)), 2);
        el.setAttribute('look', 'natural');
        await el.updateComplete;
        expect(nearest(pixelAt(view, spot(0, 0)))).toBe(0);
        expect(nearest(pixelAt(view, spot(0, 3)))).toBe(3);
    });

    it('are drawn with 512 px at most, 256 on the tier low; what is smaller stays as it is', async () => {
        const view = await show(pictureHouse([quarters(1200, 300), quarters(64, 32)]));
        const sizes = () => pictures(view).map(m => m.mesh.material.map.image).map(i => [i.width, i.height]);
        expect(sizes()).toEqual([[512, 128], [64, 32]]);
        look(view, spot(0));
        for (let q = 0; q < 4; q++) expect(nearest(pixelAt(view, spot(0, q)))).toBe(q);
        view.setOptions({quality: 'low'});
        expect(sizes()).toEqual([[256, 64], [64, 32]]);
        for (let q = 0; q < 4; q++) expect(nearest(pixelAt(view, spot(0, q)))).toBe(q);
        view.setOptions({quality: 'high'}); // (a new renderer)
        expect(sizes()).toEqual([[512, 128], [64, 32]]);
        for (let q = 0; q < 4; q++) expect(nearest(pixelAt(view, spot(0, q)))).toBe(q);
    }, 30000);

    it('are eight at most: from the ninth on a plate in its average colour; one image that hangs twice is one', async () => {
        // the last one half black, half white: as light that is a middle grey of 188, not 128
        const images = [...Array.from({length: 8}, (_, k) => plain([20 * k, 80, 120])), png(16, 16, x => (x < 8 ? [0, 0, 0] : [255, 255, 255]))];
        const view = await show(pictureHouse(images, {hang: [[0, 0], [0, 1], ...images.slice(1).map((_, k) => [k + 1, k + 2])]}));
        const list = pictures(view);
        expect(list).toHaveLength(9);
        expect(list.map(m => !!m.mesh.material.map)).toEqual([...Array(8).fill(true), false]);
        near(list[8].mesh.material.color.clone().convertLinearToSRGB().toArray().map(v => v * 255), [188, 188, 188], 3);
    });

    it('that are broken are white paper; the house is there', async () => {
        const view = await show(pictureHouse([{mimeType: 'image/png', bytes: new Uint8Array([1, 2, 3, 4])}, plain(PLAIN)]));
        look(view, spot(0));
        const c = pixelAt(view, spot(0));
        expect(Math.min(...c)).toBeGreaterThan(Math.max(...c) * 0.85);
        expect(Math.min(...c)).toBeGreaterThan(120);
        expect(pictures(view)).toHaveLength(2);
    });

    it('belong to their piece: a tap finds it, a device lights it alone, and the picture stays one', async () => {
        const view = await show(pictureHouse([quarters()], {hang: [[0, 0], [0, 1]]}), {
            bindings: serializeBindings({rooms: {}, devices: [{id: 'd1', fn: 'light', node: 'picture-1', room: 'hall', attrs: {subscribe: 'x/lamp'}}]}),
        });
        const [x, y] = spot(0);
        look(view, [x + 0.75, y], 4);
        for (const k of [0, 1]) expect(view.pick(...view.screenPoint(spot(k, 0))).piece).toBe(`picture-${k}`);
        const layer = view.stateLayer, piece = layer.index.piece('picture-1');
        const before = [0, 1].map(k => pixelAt(view, spot(k, 0)));
        near(before[0], before[1], 6);
        layer._glowPiece(piece, view.sun.color.clone().set('#ffc66d'), 1);
        near(pixelAt(view, spot(0, 0)), before[0], 1);
        expect(pixelAt(view, spot(1, 0))[0]).toBeGreaterThan(before[1][0] + 10);
        for (let q = 0; q < 4; q++) expect(nearest(pixelAt(view, spot(1, q)))).toBe(q);
        expect(view.pick(...view.screenPoint(spot(1, 0))).piece).toBe('picture-1');
        layer._glowPiece(piece, null, 0);
        near(pixelAt(view, spot(1, 0)), before[1], 1);
    });

    it('on a roof go with the roof, and stay with the stairs when the furniture is off', async () => {
        const view = await show(pictureHouse([quarters()], {hang: [[0, 0], [0, 1], [0, 2]], more: [{roof: true, eave: 1.5, position: [1, 1.5, 0.3]}, {staircase: true}]}));
        const of = place => view.pick(...view.screenPoint(spot(place, 0))).piece;
        look(view, spot(1), 5);
        expect([0, 1, 2].map(of)).toEqual(['picture-0', 'picture-1', 'picture-2']);
        view.setOptions({furniture: false});
        expect([0, 1, 2].map(of)).toEqual(['picture-0', 'picture-1', null]);
        view.setOptions({furniture: true});
        view.setState('ground', {animate: false});
        expect(pictures(view).filter(m => m.pane).map(m => m.mesh.visible)).toEqual([false]);
        expect(pictures(view).filter(m => !m.pane).every(m => m.mesh.visible)).toBe(true);
    });

    it('go with the furniture when it is switched off', async () => {
        const view = await show(pictureHouse([quarters()]));
        view.setOptions({furniture: false});
        expect(pictures(view).some(m => m.mesh.visible)).toBe(false);
        view.setOptions({furniture: true});
        expect(pictures(view).every(m => m.mesh.visible)).toBe(true);
    });

    it('on a door move with its leaf, keep their colours when it is tinted, and are cut with it in a room view', async () => {
        const view = await show(pictureHouse([quarters()], {level: [pictureDoor()]}));
        const [door] = pictures(view).filter(m => m.role === 'opening');
        expect(door.mesh.parent.parent.name + door.mesh.parent.parent.parent.name).toMatch(/hinge_1/);
        const piece = {id: 'door', level: 'ground'};
        const {material} = door.mesh;
        view.stateLayer._tintLeaves(piece, view.sun.color.clone().set('#ff0000'));
        expect(door.mesh.material).toBe(material);
        view.setState('room:hall', {animate: false});
        view._installCut();
        expect(material.userData.fzCut).toBe(view._cutU);
    });

    it('fade and rise with their storey, and leave no texture behind when the house changes', async () => {
        const view = await show(pictureHouse([quarters(1200, 300), plain(PLAIN)]), {look: 'colors'});
        look(view, spot(0), 5);
        pixelAt(view, spot(0));
        const set = view._materialSet(0);
        const mine = Object.entries(set).filter(([k]) => k.startsWith('furniture:picture:')).map(([, m]) => m);
        expect(mine).toHaveLength(2);
        const [storey] = view.info.storeys;
        view._applyStoreys(0, [{offset: 1, opacity: 0.5, roofCut: null}], 'house');
        expect(mine.map(m => [m.transparent, m.opacity])).toEqual([[true, 0.5], [true, 0.5]]);
        expect(storey.offset).toBe(1);
        view._applyStoreys(1, null, 'house');
        expect(mine.map(m => [m.transparent, m.opacity])).toEqual([[false, 1], [false, 1]]);
        const before = view.renderer.info.memory.textures; // three.js has some of its own
        expect(before).toBeGreaterThanOrEqual(2);
        const originals = pictures(view).map(m => m.mesh.userData.originalMaterial.map);
        el.setAttribute('src', urlOf(sourHouse()));
        await until(() => el._loadedSrc === el.src && el._status === 'ready', {timeout: 20000});
        expect(el._view).toBe(view);
        expect(pictures(view)).toEqual([]);
        expect(view.renderer.info.memory.textures).toBe(before - 2);
        for (const t of originals) if (t.image.close) expect(t.image.width).toBe(0); // the decoded image is given back
    }, 30000);
});

describe.runIf(hasWebgl2)('a house without pictures', () => {
    it('has the materials it always had', async () => {
        const view = await show(sourHouse());
        expect(view.info.pictures.list).toEqual([]);
        expect(view.info.meshes.some(m => m.picture || m.mesh.userData.textured !== undefined)).toBe(false);
        expect(Object.keys(view._materialSet(0)).some(k => k.includes('picture'))).toBe(false);
    });
});
