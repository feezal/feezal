/**
 * feezal-element-basic-house-3d in a real browser: a house as SourHouse3D exports it. The file says more than the
 * .sh3d importer's — colours of walls, floors as drawn, stair wells, roofs one by one, the ground — and the view uses it.
 *
 * The house is written by hand (test/fixtures/house-3d/glb.js), small and in plain colours that can be counted.
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach} from 'vitest';
import '@feezal/feezal-element-basic-house-3d';
import {serializeBindings} from '@feezal/feezal-element-basic-house-3d/bindings.js';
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

const urlOf = glb => URL.createObjectURL(new Blob([glb], {type: 'model/gltf-binary'}));
let houseUrl;
beforeAll(() => {
    houseUrl = urlOf(sourHouse());
});

let el;
beforeEach(() => {
    setupFeezal();
    localStorage.removeItem('feezal-house-3d-quality');
});
afterEach(() => {
    el?.remove();
    el = null;
});

async function show(attrs = {}) {
    el = document.createElement('feezal-element-basic-house-3d');
    el.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:240px';
    for (const [k, v] of Object.entries({src: houseUrl, sun: 'fixed', quality: 'medium', ...attrs})) el.setAttribute(k, v);
    document.body.append(el);
    if (el.getAttribute('src')) await until(() => ['ready', 'error', 'nowebgl'].includes(el._status), {timeout: 20000});
    await el.updateComplete;
    return el._view;
}

describe('the import button', () => {
    it.runIf(hasWebgl2)('takes a house that is a GLB; importing a new export of it keeps the bindings', async () => {
        const stored = new Map();
        const origFetch = globalThis.fetch;
        globalThis.fetch = async (url, init) => {
            if (init?.method === 'POST') {
                const path = new URL(url, location.href).searchParams.get('path');
                stored.set(`/assets/demo/${path}`, init.body.slice());
                return new Response('{}', {status: 200});
            }
            return stored.has(url) ? new Response(stored.get(url)) : origFetch(url, init);
        };
        window.feezal.siteName = 'demo';
        const insp = document.createElement('feezal-element-basic-house-3d-inspector');
        try {
            await show({src: '', bindings: serializeBindings({rooms: {}, devices: [{id: 'd1', fn: 'light', node: 'lamp', room: 'hall', attrs: {subscribe: 'x/lamp'}}]})});
            insp.element = el;
            insp.addEventListener('feezal-attribute-changed', e => el.setAttribute(e.detail.name, e.detail.value));
            document.body.append(insp);
            await insp.updateComplete;
            const input = insp.renderRoot.querySelector('input[type=file]');
            expect(input.accept).toContain('.glb');
            const choose = async (bytes, name) => {
                const files = new DataTransfer();
                files.items.add(new File([bytes], name));
                input.files = files.files;
                input.dispatchEvent(new Event('change'));
                await until(() => !insp._busy, {timeout: 10000});
                await insp.updateComplete;
            };
            await choose(sourHouse(), 'home.glb');
            expect(insp._error).toBe('');
            expect(insp.renderRoot.textContent).toContain('Imported 3 levels');
            expect(insp.renderRoot.querySelector('.note')).toBeNull(); // only a .sh3d gets the note about its import
            const first = el.src;
            await until(() => el._loadedSrc === first, {timeout: 10000});
            expect(el._view.stateLayer.index.piece('lamp').kind).toBe('light');

            await new Promise(r => setTimeout(r, 5)); // the name of the stored file is made from the time
            await choose(sourHouse(), 'home.glb');
            expect(el.src).not.toBe(first);
            await until(() => el._loadedSrc === el.src, {timeout: 10000});
            expect(el._live.map(d => d.def.node)).toEqual(['lamp']);
            expect(el._view.stateLayer.index.piece('lamp').kind).toBe('light');

            const last = el.src;
            await choose(new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]), 'broken.glb');
            expect(insp._error).not.toBe('');
            expect(el.src).toBe(last);
        } finally {
            insp.remove();
            globalThis.fetch = origFetch;
        }
    }, 30000);
});

/** The colour (0..255) drawn at a point of the house (world coordinates), with everything else as it is. */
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
    return [...out];
}
const look = (view, position, target) => {
    view._jumpTo({position, target, fov: 40});
    view._usingDefault = false;
};

describe.runIf(hasWebgl2)('coloured walls', () => {
    it('are drawn: brown timber to the south, light plaster to the east; clay shows neither', async () => {
        const view = await show();
        look(view, [14, 3, 14], [8, 1, 6]);
        const timber = pixelAt(view, [6, 1.2, 6]), plaster = pixelAt(view, [8, 1.2, 3]);
        expect(timber[0]).toBeGreaterThan(timber[2] * 1.6);
        expect(Math.min(...plaster.slice(0, 3))).toBeGreaterThan(Math.max(...plaster.slice(0, 3)) * 0.8);
        el.setAttribute('look', 'clay');
        await el.updateComplete;
        const clay = pixelAt(view, [6, 1.2, 6]);
        expect(clay[0]).toBeLessThan(clay[2] * 1.3);
    });
});

describe.runIf(hasWebgl2)('open floors', () => {
    const go = async (view, state) => {
        view.setState(state, {animate: false});
        await el.updateComplete;
    };
    const pickAt = (view, p) => view.pick(...view.screenPoint(p));

    it('one looks down the stairs from the attic', async () => {
        const view = await show();
        await go(view, 'attic');
        look(view, [6, 14, 2.6], [6, 0, 2]);
        const well = pixelAt(view, [6, 1, 2]), floor = pixelAt(view, [2.5, 2.75, 1.5]);
        expect(well[0]).toBeGreaterThan(well[2] * 1.6); // the stairs' timber, not the attic's light planks
        expect(floor[2]).toBeGreaterThan(well[2] * 1.3);
        expect(pickAt(view, [6, 1, 2])).toMatchObject({piece: 'stairs', storey: 'ground'});
        expect(pickAt(view, [2.5, 2.75, 1.5])).toMatchObject({room: 'loft', storey: 'attic'});
    });

    it('a tap into a hole does not choose the room around it', async () => {
        const view = await show();
        await go(view, 'cellar');
        look(view, [4, 6, 3.2], [4, -2.75, 3]);
        expect(pickAt(view, [4, -0.25, 3])).toMatchObject({storey: 'cellar', room: null});
        expect(pickAt(view, [6, -2.75, 3]).room).toBe('store');
    });

    it('a pool of light and a tint leave the stair well open', async () => {
        const view = await show();
        const {stateLayer: layer} = view;
        layer._pools(layer.index.piece('slope-lamp'), 'loft', view.sun.color, 1);
        layer._roomTint('loft', view.sun.color, 0.3);
        for (const name of ['pool', 'tint:loft']) {
            const {geometry} = layer.overlays.find(o => o.name === name);
            const p = geometry.attributes.position;
            const inWell = Array.from({length: geometry.index.count / 3}, (_, i) => [0, 1, 2].map(k => geometry.index.getX(i * 3 + k)))
                .filter(t => {
                    const x = t.reduce((s, i) => s + p.getX(i), 0) / 3, z = t.reduce((s, i) => s + p.getZ(i), 0) / 3;
                    return x > 5 && x < 7 && z > 1 && z < 3;
                });
            expect(inWell, name).toEqual([]);
        }
    });
});

describe.runIf(hasWebgl2)('floors as drawn', () => {
    const maps = view => {
        const out = new Set();
        view.scene.traverse(o => {
            if (o.visible && o.isMesh && o.material?.map?.name?.startsWith('floor:')) out.add(o.material.map.name);
        });
        return [...out].sort();
    };

    it('are painted with the pieces drawn; on the tier low they are plain', async () => {
        const view = await show({look: 'natural'});
        expect(maps(view)).toEqual(expect.arrayContaining(['floor:planks/plank/2200x200', 'floor:wood/herringbone/600x120']));
        // from above onto the hall: light pieces, dark joints
        view.setState('ground', {animate: false});
        await el.updateComplete;
        look(view, [4, 4, 4.01], [4, 0, 4]);
        const seen = [];
        for (let i = 0; i < 60; i++) seen.push(pixelAt(view, [3.6 + i * 0.012, 0, 4])[0]);
        expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(20);
        el.remove();
        const low = await show({look: 'natural', quality: 'low'});
        expect(maps(low)).toEqual([]);
    });
});

describe.runIf(hasWebgl2)('roofs one by one', () => {
    const go = async (view, state) => {
        view.setState(state, {animate: false});
        await el.updateComplete;
    };
    const pickAt = (view, p) => view.pick(...view.screenPoint(p));

    it('each comes down to a rim above its own start', async () => {
        const view = await show();
        await go(view, 'attic');
        look(view, [4, 20, 4], [4, 3, 3]);
        // the flat roof (over a room whose floor is at 2.75) and the panels are gone, the pitched one keeps its rim
        expect(pickAt(view, [10, 5.45, 3]).piece).not.toBe('flat-roof');
        expect(pickAt(view, [2, 5.35, 4.5])).toMatchObject({room: 'loft'});
        expect(pickAt(view, [4, 3.85, 5.9]).piece).toBe('main-roof');
        expect(pickAt(view, [4, 4.35, 5.4]).piece).not.toBe('main-roof');
        // the porch belongs to the storey below and ends below this one's floor
        expect(pickAt(view, [3, 2.7, -1]).piece).toBe('porch');
        // drawn like it is picked: light planks where the panels were
        const planks = pixelAt(view, [2, 2.75, 4]);
        expect(planks[0]).toBeGreaterThan(90);

        await go(view, 'ground');
        look(view, [4, 20, 0], [4, 0, -0.5]);
        expect(pickAt(view, [3, 2.7, -1]).piece).not.toBe('porch');
    });

    it('stay without the furniture, and go up and down with the camera', async () => {
        const view = await show({furniture: 'false'});
        look(view, [4, 20, 4], [4, 3, 3]);
        expect(pickAt(view, [4, 6.7, 3.05]).piece).toBe('main-roof');
        expect(pickAt(view, [2, 5.35, 4.5]).piece).toBe('solar');
        const u = view.info.storeys[2].roofU;
        view.setState('attic');
        const seen = new Set();
        await until(() => {
            seen.add(u.fzRoofT.value > 0 && u.fzRoofT.value < 1);
            return !view.anim;
        }, {timeout: 5000});
        expect(seen.has(true)).toBe(true);
        expect(u.fzRoofT.value).toBe(1);
        view.setState('house', {animate: false});
        expect(u.fzRoofOn.value).toBe(0);
    });

    it('panels bound to a device are cut like the roof they lie on', async () => {
        const view = await show({bindings: serializeBindings({rooms: {}, devices: [{id: 'd1', fn: 'device', node: 'solar', attrs: {}}]})});
        view.stateLayer._glowPiece(view.stateLayer.index.piece('solar'), view.sun.color.clone().set(0xff0000), 1);
        await go(view, 'attic');
        look(view, [2, 12, 4.6], [2, 3, 4.5]);
        const [r, g, b] = pixelAt(view, [2, 5.35, 4.5]);
        expect(r).toBeLessThan((g + b) * 1.2);
        expect(pickAt(view, [2, 5.35, 4.5]).piece).not.toBe('solar');
        await go(view, 'house');
        look(view, [2, 12, 4.6], [2, 3, 4.5]);
        const lit = pixelAt(view, [2, 5.35, 4.5]);
        expect(lit[0]).toBeGreaterThan((lit[1] + lit[2]) * 1.2);
    });
});

describe.runIf(hasWebgl2)('the ground', () => {
    const go = async (view, state) => {
        view.setState(state, {animate: false});
        await el.updateComplete;
    };
    const green = ([r, g, b]) => g > r * 1.1 && g > b * 1.5;

    it('hides the cellar from outside, and is open over it in its storey view', async () => {
        const view = await show({outdoor: 'false'});
        const ground = view._natural.ground;
        ground.geometry.computeBoundingBox();
        expect(ground.geometry.boundingBox.max.y).toBeCloseTo(-0.16, 5);
        look(view, [20, 6, 12], [8, -1, 3]);
        // the cellar's outer wall, and the ground in front of it
        expect(green(pixelAt(view, [8, -1.5, 3]))).toBe(true);
        expect(view.pick(...view.screenPoint([8, -1.5, 3]))).toEqual({storey: null, piece: null, room: null});
        await go(view, 'cellar');
        look(view, [4, 14, 3.2], [4, -2.75, 3]);
        expect(green(pixelAt(view, [6, -2.75, 3]))).toBe(false);
        expect(green(pixelAt(view, [8.5, -0.16, 3]))).toBe(true);
        expect(view.pick(...view.screenPoint([6, -2.75, 3])).room).toBe('store');
    });

    it('has a hole for the light shaft only while the garden is shown', async () => {
        const view = await show();
        const vertices = () => view._natural.ground.geometry.attributes.position.count;
        const open = vertices(), {ground} = view._natural;
        el.setAttribute('outdoor', 'false');
        await el.updateComplete;
        expect(vertices()).toBeLessThan(open);
        expect(view._natural.ground).not.toBe(ground);
        expect(view._natural.ground.receiveShadow).toBe(ground.receiveShadow);
    });

    it('the default view shows the garden while it is there; a saved view is not touched', async () => {
        const saved = {position: [20, 15, 20], target: [4, 1, 3], fov: 35};
        const view = await show({orbit: 'on'});
        const away = () => view.camera.position.distanceTo(view.controls.target);
        const far = away();
        el.setAttribute('outdoor', 'false');
        await el.updateComplete;
        expect(away()).toBeLessThan(far * 0.95);
        el.setAttribute('outdoor', 'true');
        await el.updateComplete;
        expect(away()).toBeCloseTo(far, 3);
        el.setAttribute('cameras', JSON.stringify({house: saved}));
        await el.updateComplete;
        expect(view.getCamera()).toEqual(saved);
        el.setAttribute('outdoor', 'false');
        await el.updateComplete;
        expect(view.getCamera()).toEqual(saved);
    });

    it('a very large garden does not move the default view further away', async () => {
        const camera = async garden => {
            const src = urlOf(sourHouse({garden}));
            const view = await show({src});
            const seen = {...view.getCamera(), near: view.camera.near, far: view.camera.far, shadow: view.sun.shadow.camera.right};
            el.remove();
            return seen;
        };
        expect(await camera(150)).toEqual(await camera(20));
    });
});

describe.runIf(hasWebgl2)('a room under the roof', () => {
    const enter = async attrs => {
        const view = await show(attrs);
        view.setState('room:loft', {animate: false});
        await el.updateComplete;
        // from the south, low enough to look up at the northern slope
        look(view, [4, 5.2, 13], [4, 4.6, 0]);
        return view;
    };

    it('shows the slope opposite the camera, not the one in front of it', async () => {
        const view = await enter();
        const north = [2.5, 5.2, 1.4], at = view.pick(...view.screenPoint(north));
        expect(at).toMatchObject({kind: 'ceilings', room: 'loft', storey: 'attic'});
        expect(at.point[2]).toBeLessThan(3);
        const [r, g, b] = pixelAt(view, north);
        // (the background is transparent here: the slope is drawn, and nearly white)
        expect(Math.min(r, g, b)).toBeGreaterThan(90);
        // from above nothing of it is in the way
        look(view, [4, 16, 3.5], [4, 2.75, 3]);
        expect(view.pick(...view.screenPoint([2.5, 2.75, 1]))).toMatchObject({kind: 'floors', room: 'loft'});
        view.setState('attic', {animate: false});
        expect(view._slope).toBeNull();
    });

    it('not on the tier low', async () => {
        const view = await enter({quality: 'low'});
        expect(view._slope || null).toBeNull();
    });

    it('a lamp glows up to the slope and no further', async () => {
        const view = await enter();
        const {stateLayer: layer} = view;
        layer._pools(layer.index.piece('slope-lamp'), 'loft', view.sun.color, 1);
        const glow = layer.overlays.find(o => o.name === 'glow');
        // 0.3 m of a lamp would glow 0.75 m wide; the slope is about 17 cm away
        expect(glow.scale.x).toBeLessThan(0.45);
        expect(glow.scale.x).toBeGreaterThanOrEqual(0.2);
    });
});
