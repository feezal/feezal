/**
 * feezal-element-basic-house-3d in a real browser: roofs. A roof is furniture in the house file; the view draws it
 * apart from the furniture, takes it away from above the storey that is looked into (down to a rim, with its
 * shadow), and closes the slit two slopes leave at the ridge.
 *
 * The house is the synthetic one with two roof slopes of test/fixtures/house-3d (no third-party model).
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach} from 'vitest';
import '@feezal/feezal-element-basic-house-3d';
import {importSh3d} from '@feezal/feezal-element-basic-house-3d/import/import.js';
import {roofHome, syntheticHome} from '../test/fixtures/house-3d/homes.js';
import {setupFeezal, until} from './helpers.js';

customElements.get('feezal-element-basic-house-3d').autoProbe = false;

const hasWebgl2 = (() => {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch {
        return false;
    }
})();

const urls = {};
beforeAll(async () => {
    const url = async bytes => URL.createObjectURL(new Blob([(await importSh3d(bytes)).glb], {type: 'model/gltf-binary'}));
    urls.roof = await url(roofHome({gap: 30}));
    urls.wide = await url(roofHome({gap: 90}));
    urls.plain = await url(syntheticHome());
    urls.unnamed = await url(roofHome({gap: 30, names: ['Slab', 'Slab']}));
    // a house imported before roofs were marked: its pieces say nothing, their names do (the mark is overwritten
    // in the file's JSON by a key of the same length that nothing reads)
    const glb = (await importSh3d(roofHome({gap: 30}))).glb.slice();
    const mark = new TextEncoder().encode('"roof":true'), gone = new TextEncoder().encode('"r00f":true');
    let marks = 0;
    for (let i = 0; i + mark.length < glb.length; i++) {
        if (mark.every((b, k) => glb[i + k] === b)) {
            glb.set(gone, i);
            marks++;
        }
    }
    expect(marks).toBe(2);
    urls.old = URL.createObjectURL(new Blob([glb], {type: 'model/gltf-binary'}));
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
    for (const [k, v] of Object.entries({src: urls.roof, sun: 'fixed', quality: 'medium', ...attrs})) el.setAttribute(k, v);
    const loaded = new Promise(resolve => el.addEventListener('feezal-house-3d-load', e => resolve(e.detail), {once: true}));
    document.body.append(el);
    await loaded;
    await el.updateComplete;
    return el._view;
}

const roofs = view => view.info.meshes.filter(m => m.roof);
const settled = view => until(() => !view.anim, {timeout: 5000});
const attic = view => view.info.storeys[1];
const cutOf = view => ({on: attic(view).roofU.fzRoofOn.value, y: attic(view).roofU.fzRoofY.value});

describe.runIf(hasWebgl2)('roofs', () => {
    it('are drawn apart from the furniture of their storey, from the same vertices', async () => {
        const view = await show();
        const slopes = roofs(view).find(m => !m.ridge);
        expect(slopes).toMatchObject({role: 'roof', level: 'attic', storey: 1, kind: 'furniture'});
        const furniture = view.info.meshes.find(m => m.role === 'furniture' && m.level === 'attic');
        expect(slopes.mesh.geometry.attributes.position).toBe(furniture.mesh.geometry.attributes.position);
        // two slabs of twelve triangles; the chair stays furniture
        expect(slopes.mesh.geometry.index.count).toBe(2 * 12 * 3);
        expect(furniture.mesh.geometry.index.count).toBeGreaterThan(0);
        const taken = new Set(slopes.mesh.geometry.index.array);
        expect([...furniture.mesh.geometry.index.array].some(i => taken.has(i))).toBe(false);
        expect(slopes.mesh.material).toBe(view._materialSet(1).roof);
        expect(slopes.mesh.matrixWorld.elements).toEqual(furniture.mesh.matrixWorld.elements);
    });

    it('are told by their names in a house file that does not mark them', async () => {
        const view = await show({src: urls.old});
        expect(view.stateLayer.index.piece('roof-a').roof).toBeUndefined();
        expect(roofs(view).find(m => !m.ridge).mesh.geometry.index.count).toBe(2 * 12 * 3);
    });

    it('are not made of pieces that neither say so nor are called so', async () => {
        const view = await show({src: urls.unnamed});
        expect(view.stateLayer.index.piece('roof-a')).toMatchObject({name: 'Slab'});
        expect(roofs(view)).toEqual([]);
    });

    it('leave a house without roofs as it is', async () => {
        const view = await show({src: urls.plain});
        expect(roofs(view)).toEqual([]);
        expect(view.info.storeys.every(s => !s.roof && !s.roofU)).toBe(true);
    });

    it('are whole in the house view', async () => {
        const view = await show();
        expect(attic(view).roof.base).toBeCloseTo(2.62, 2);
        expect(attic(view).roof.top).toBeGreaterThan(4);
        expect(cutOf(view).on).toBe(0);
        // a tap on the roof hits the roof, not the attic's floor under it
        const p = view.screenPoint([3, 2.62 + 0.8, 1]);
        expect(view.pick(p[0], p[1])).toMatchObject({piece: 'roof-a', kind: 'furniture'});
    });

    it('come down to a rim when their storey is looked into, and the floor under them is open', async () => {
        const view = await show();
        el.setState('attic');
        await settled(view);
        expect(cutOf(view)).toEqual({on: 1, y: expect.closeTo(2.62 + 0.3, 2)});
        // every corner region of the attic's floor is to be seen and tapped: nothing of the roof is in the way
        for (const [x, z] of [[0.5, 0.5], [5.5, 0.5], [0.5, 3.5], [5.5, 3.5], [3, 2]]) {
            const p = view.screenPoint([x, 2.62, z]);
            const hit = view.pick(p[0], p[1]);
            expect(hit.piece === 'roof-a' || hit.piece === 'roof-b').toBe(false);
        }
        const p = view.screenPoint([3, 2.62, 2]);
        expect(view.pick(p[0], p[1])).toMatchObject({room: 'room-attic', kind: 'floors'});
    });

    it('come down and rise with the swing of the camera', async () => {
        const view = await show();
        el.setState('attic');
        await until(() => view.anim && cutOf(view).on === 1, {timeout: 5000});
        const mid = cutOf(view).y;
        expect(mid).toBeGreaterThan(2.62 + 0.3);
        expect(mid).toBeLessThan(attic(view).roof.top + 0.05);
        await settled(view);
        el.setState('house');
        await until(() => view.anim && cutOf(view).y > 2.62 + 0.35, {timeout: 5000});
        await settled(view);
        expect(cutOf(view).on).toBe(0);
    });

    it('go with their storey when a storey below is looked into', async () => {
        const view = await show();
        el.setState('ground');
        await settled(view);
        const slopes = roofs(view).find(m => !m.ridge);
        expect(view._shown(slopes.mesh)).toBe(false);
        expect(cutOf(view).on).toBe(0);
    });

    it('are cut in a room view of their storey as well', async () => {
        const view = await show();
        el.setState('room:room-attic');
        await settled(view);
        expect(cutOf(view).on).toBe(1);
        el.setState('house');
        await settled(view);
        expect(cutOf(view).on).toBe(0);
    });

    it('cast the sun\'s shadow, and what is cut away casts none', async () => {
        const view = await show({quality: 'high'});
        expect(view.shadowsOn).toBe(true);
        for (const m of roofs(view)) {
            expect(m.mesh.castShadow).toBe(true);
            expect(m.mesh.customDepthMaterial).toBe(attic(view).roofDepth);
        }
        const updates = view.shadowUpdates || 0;
        el.setState('attic');
        await settled(view);
        await until(() => (view.shadowUpdates || 0) > updates, {timeout: 5000});
    });

    it('keep the cut over a change of the look', async () => {
        const view = await show({look: 'clay'});
        el.setState('attic');
        await settled(view);
        for (const look of ['colors', 'natural', 'clay']) {
            el.setAttribute('look', look);
            await el.updateComplete;
            const m = view._materialSet(1).roof;
            expect(m.userData.fzRoof).toBe(attic(view).roofU);
            expect(roofs(view).every(r => r.mesh.material === m)).toBe(true);
            expect(cutOf(view).on).toBe(1);
        }
    });

    it('follow the furniture switch like before', async () => {
        const view = await show({furniture: 'false'});
        expect(roofs(view).every(m => !m.mesh.visible)).toBe(true);
    });
});

describe.runIf(hasWebgl2)('the ridge', () => {
    it('is closed where two slopes stop 30 cm short of each other', async () => {
        const view = await show();
        const ridge = roofs(view).find(m => m.ridge);
        expect(ridge).toMatchObject({role: 'roof', level: 'attic', storey: 1});
        expect(ridge.mesh.name).toBe('roof-ridges');
        const p = ridge.mesh.geometry.attributes.position;
        let top = -Infinity, zMin = Infinity, zMax = -Infinity;
        for (let i = 0; i < p.count; i++) {
            top = Math.max(top, p.getY(i));
            zMin = Math.min(zMin, p.getZ(i));
            zMax = Math.max(zMax, p.getZ(i));
        }
        // the slopes end at y 1.95 and 2.25 m of the plan, 1.5 m above the attic's floor
        expect(zMin).toBeLessThan(1.95);
        expect(zMax).toBeGreaterThan(2.25);
        expect(top).toBeGreaterThan(2.62 + 1.5);
        expect(top).toBeLessThan(2.62 + 1.5 + 0.2);
        expect(attic(view).roof.top).toBeCloseTo(top, 5);
        // drawn with the roof: one material, cut and faded with it
        expect(ridge.mesh.material).toBe(view._materialSet(1).roof);
        expect(ridge.mesh.parent.userData.id).toBe('attic');
    });

    it('is left open where the slopes are 90 cm apart', async () => {
        const view = await show({src: urls.wide});
        expect(roofs(view).filter(m => m.ridge)).toEqual([]);
        expect(roofs(view)).toHaveLength(1);
    });

    it('goes with the model', async () => {
        const view = await show();
        const ridge = roofs(view).find(m => m.ridge);
        const disposed = [];
        ridge.mesh.geometry.addEventListener('dispose', () => disposed.push('ridge'));
        attic(view).roofDepth.addEventListener('dispose', () => disposed.push('depth'));
        el.remove();
        await until(() => view._disposed, {timeout: 5000});
        expect(disposed.sort()).toEqual(['depth', 'ridge']);
    });
});
