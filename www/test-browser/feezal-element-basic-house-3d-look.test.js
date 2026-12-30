/**
 * feezal-element-basic-house-3d in a real browser: the natural look — a floor per room built from the room
 * polygons, the ground, its own light — and that the clay and colors looks are drawn exactly as without it; the
 * `floors` attribute (only the floors are rebuilt) and its inspector section; what is given back on a look change
 * and when the element goes.
 *
 * The house is the synthetic one of test/fixtures/house-3d (built in memory, no third-party model).
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach} from 'vitest';
import '@shoelace-style/shoelace/dist/components/select/select.js';
import '@shoelace-style/shoelace/dist/components/option/option.js';
import '@feezal/feezal-element-basic-house-3d';
import {importSh3d} from '@feezal/feezal-element-basic-house-3d/import/import.js';
import {FLOOR_KINDS} from '@feezal/feezal-element-basic-house-3d/runtime/floors.js';
import {NATURAL} from '@feezal/feezal-element-basic-house-3d/runtime/natural.js';
import {Color, NoToneMapping, NeutralToneMapping} from 'three';
import {syntheticHome} from '../test/fixtures/house-3d/homes.js';
import {setupFeezal, until} from './helpers.js';

customElements.get('feezal-element-basic-house-3d').autoProbe = false;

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
    const loaded = new Promise(resolve => el.addEventListener('feezal-house-3d-load', e => resolve(e.detail), {once: true}));
    document.body.append(el);
    await loaded;
    await el.updateComplete;
    return el._view;
}

async function look(value) {
    el.setAttribute('look', value);
    await el.updateComplete;
}

const naturalMeshes = view => {
    const out = [];
    view.root.traverse(o => o.isMesh && o.name.startsWith('natural-') && out.push(o));
    return out;
};
const floorsOf = view => view.info.meshes.filter(m => m.natural);
const plainFloors = view => view.info.meshes.filter(m => m.role === 'floor');
/** Draw a frame now and read the whole picture back. */
function pixels(view) {
    view.renderer.shadowMap.needsUpdate = true;
    view.renderer.render(view.scene, view.camera);
    const gl = view.renderer.getContext();
    const out = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
}
const lightOf = view => ({
    sun: view.sun.color.getHex(), sunIntensity: view.sun.intensity, sky: view.hemi.color.getHex(), bounce: view.hemi.groundColor.getHex(),
    skyIntensity: view.hemi.intensity, tone: view.renderer.toneMapping,
});

describe.runIf(hasWebgl2)('the natural look', () => {
    it('gives every room a floor of its kind, merged per level and kind, in place of the plain floor', async () => {
        const view = await show({look: 'natural'});
        const floors = floorsOf(view);
        // ground floor: Living (wood); garden level: Terrace (paving); upper floor: Bedroom (wood)
        expect(floors.map(f => [f.level, f.role]).sort()).toEqual([['garden', 'floor:paving'], ['ground', 'floor:wood'], ['upper', 'floor:wood']]);
        for (const f of floors) {
            expect(f.mesh.parent.userData.id).toBe(f.level);
            expect(f.mesh.material.vertexColors).toBe(true);
            expect(f.mesh.material.map.image.width).toBeLessThanOrEqual(256);
            expect(f.mesh.material.map.generateMipmaps).toBe(true);
            expect(f.kind).toBe('floors');
        }
        expect(plainFloors(view).length).toBeGreaterThan(0);
        expect(plainFloors(view).every(m => !m.mesh.visible)).toBe(true);
        // one pattern per kind, shared by the storeys
        const wood = floors.filter(f => f.role === 'floor:wood');
        expect(wood[0].mesh.material).not.toBe(wood[1].mesh.material);
        expect(wood[0].mesh.material.map).toBe(wood[1].mesh.material.map);
        const c = wood[0].mesh.geometry.attributes.color;
        expect(c.getX(0)).toBeCloseTo(new Color(FLOOR_KINDS.wood.tones.medium).r, 4);
    });

    it('stands on a ground that fades out and is no part of the house to tap', async () => {
        const view = await show({look: 'natural'});
        const ground = view._natural.ground;
        expect(ground.name).toBe('natural-ground');
        expect(ground.material.transparent).toBe(true);
        expect(ground.material.depthWrite).toBe(false);
        expect(ground.geometry.attributes.color.itemSize).toBe(4);
        expect(ground.geometry.attributes.position.getY(0)).toBeLessThan(view.info.all.min.y);
        expect(view.info.meshes.some(m => m.mesh === ground)).toBe(false);
    });

    it('fades out where the element ends within the page, not at the page\'s edge nor in a frame of its own', async () => {
        const view = await show({look: 'natural'});
        const canvas = view.renderer.domElement;
        const mask = () => canvas.style.maskImage;
        const place = async css => {
            el.style.cssText = `position:fixed;${css}`;
            view._softEdges();
        };
        await place('left:20px;top:20px;width:200px;height:150px');
        expect(mask()).toMatch(/to right.*transparent.*transparent.*(to bottom)?.*transparent.*transparent/);
        await place('left:0;top:0;width:200px;height:100vh');
        expect(mask().match(/linear-gradient/g)).toHaveLength(1);
        expect(mask().match(/transparent|rgba\(0, 0, 0, 0\)/g)).toHaveLength(1);
        await place('left:0;top:0;width:100vw;height:100vh');
        expect(mask()).toBe('');
        await place('left:20px;top:20px;width:200px;height:150px;--feezal-house-3d-background:#123456');
        expect(mask()).toBe('');
        await place('left:20px;top:20px;width:200px;height:150px');
        expect(mask()).not.toBe('');
        // the other looks have no ground
        el.setAttribute('look', 'clay');
        await el.updateComplete;
        expect(mask()).toBe('');
    });

    it('has a warm sun, a cool sky and a tone curve of its own; furniture and walls keep to the look', async () => {
        const view = await show({look: 'natural'});
        expect(lightOf(view)).toMatchObject({sun: new Color(NATURAL.sun).getHex(), sky: new Color(NATURAL.sky).getHex(), tone: NeutralToneMapping});
        const set = view._materialSet(0);
        expect(set.furniture.vertexColors).toBe(true);
        expect(set.opening.vertexColors).toBe(true);
        expect(set.wall.color.getHexString()).toBe(new Color(NATURAL.wall).getHexString());
        expect(set.wall.userData.fzTop).toBeGreaterThan(0);
    });

    it('still finds the room under a tap on its floor', async () => {
        const view = await show({look: 'natural'});
        el.setState('ground');
        await until(() => !view.anim, {timeout: 5000});
        const room = view.stateLayer.index.room('room-living');
        const p = view.screenPoint([room.centre[0] + 1.2, 0, room.centre[2] + 1.2]);
        expect(view.pick(p[0], p[1])).toMatchObject({room: 'room-living', kind: 'floors', storey: 'ground'});
    });

    it('fades its floors with their storey and lets them take the sun\'s shadow', async () => {
        const view = await show({look: 'natural', quality: 'high'});
        expect(view.shadowsOn).toBe(true);
        expect(floorsOf(view).every(f => f.mesh.receiveShadow && f.mesh.castShadow)).toBe(true);
        expect(view._natural.ground.receiveShadow).toBe(true);
        expect(view._natural.ground.castShadow).toBe(false);
        el.setState('ground');
        // held in the middle of the swing: a slow renderer may draw no frame between its start and its end
        await until(() => view.anim);
        const {t0, dur} = view.anim;
        Object.assign(view.anim, {t0: performance.now() - 5e5, dur: 1e6});
        view.requestRender();
        await until(() => view.info.storeys[1].opacity < 0.9);
        const upper = floorsOf(view).find(f => f.level === 'upper');
        expect(upper.mesh.material.transparent).toBe(true);
        expect(upper.mesh.material.opacity).toBeLessThan(0.9);
        Object.assign(view.anim, {t0, dur});
        await until(() => !view.anim);
        expect(upper.mesh.parent.visible).toBe(false);
    });

    it('draws plain colours on the low tier: no pattern, one mesh per level, no tone curve', async () => {
        const view = await show({look: 'natural', quality: 'low'});
        const floors = floorsOf(view);
        expect(floors.map(f => [f.level, f.role]).sort()).toEqual([['garden', 'floor:plain'], ['ground', 'floor:plain'], ['upper', 'floor:plain']]);
        expect(floors.every(f => f.mesh.material.map === null && f.mesh.material.isMeshLambertMaterial)).toBe(true);
        expect(view._natural._textures.size).toBe(0);
        expect(view.renderer.toneMapping).toBe(NoToneMapping);
        expect(view._natural.ground.material.isMeshBasicMaterial).toBe(true);
        // as many floors drawn as the plain look draws
        expect(floors.length).toBe(plainFloors(view).length);
    });

    it('gets its patterns when the tier rises, and gives them back when it falls', async () => {
        const view = await show({look: 'natural', quality: 'low'});
        el.setAttribute('quality', 'medium');
        await el.updateComplete;
        expect(floorsOf(view).map(f => f.role).sort()).toEqual(['floor:paving', 'floor:wood', 'floor:wood']);
        expect(view._natural._textures.size).toBe(2);
        el.setAttribute('quality', 'low');
        await el.updateComplete;
        expect(view._natural._textures.size).toBe(0);
        expect(floorsOf(view).every(f => f.role === 'floor:plain')).toBe(true);
    });

    it('is not what auto picks: auto stays clay', async () => {
        const view = await show({look: 'auto'});
        expect(view._look()).toBe('clay');
        expect(view._natural).toBeNull();
        expect(naturalMeshes(view)).toEqual([]);
    });
});

describe.runIf(hasWebgl2)('the other looks beside it', () => {
    it.each(['clay', 'colors'])('%s is drawn pixel for pixel as before, also after the natural look was shown', async name => {
        const view = await show({look: name, quality: 'high'});
        view._probing = true; // no frames of its own while the pictures are compared
        const light = lightOf(view);
        expect(light).toEqual({sun: 0xffffff, sunIntensity: 1.4, sky: 0xffffff, bounce: 0x9a948a, skyIntensity: 1.9, tone: NoToneMapping});
        expect(view._natural).toBeNull();
        expect(plainFloors(view).every(m => m.mesh.visible)).toBe(true);
        const meshes = view.info.meshes.length;
        const before = pixels(view);
        expect(before.some(v => v > 0)).toBe(true);

        await look('natural');
        const natural = pixels(view);
        let differ = 0;
        for (let i = 0; i < before.length; i++) if (before[i] !== natural[i]) differ++;
        expect(differ).toBeGreaterThan(before.length / 100);

        await look(name);
        expect(lightOf(view)).toEqual(light);
        expect(view._natural).toBeNull();
        expect(naturalMeshes(view)).toEqual([]);
        expect(view.info.meshes.length).toBe(meshes);
        expect(plainFloors(view).every(m => m.mesh.visible)).toBe(true);
        const after = pixels(view);
        let changed = 0;
        for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) changed++;
        expect(changed).toBe(0);
    });
});

describe.runIf(hasWebgl2)('what the natural look holds and gives back', () => {
    const memory = view => ({...view.renderer.info.memory});

    it('gives its textures, geometries and materials back on a look change', async () => {
        const view = await show({look: 'clay'});
        view._probing = true;
        pixels(view);
        const base = memory(view);

        await look('natural');
        pixels(view);
        const held = memory(view);
        expect(held.textures).toBe(base.textures + 2); // wood and paving
        expect(held.geometries).toBe(base.geometries + 4); // three floors and the ground
        const textures = [...view._natural._textures.values()];
        const ground = view._natural.ground;
        const disposed = [];
        for (const t of textures) t.addEventListener('dispose', () => disposed.push(t.name));
        ground.material.addEventListener('dispose', () => disposed.push('ground-material'));
        ground.geometry.addEventListener('dispose', () => disposed.push('ground-geometry'));
        const floorMaterials = floorsOf(view).map(f => f.mesh.material);
        for (const m of floorMaterials) m.addEventListener('dispose', () => disposed.push('floor-material'));
        for (const f of floorsOf(view)) f.mesh.geometry.addEventListener('dispose', () => disposed.push('floor-geometry'));

        await look('clay');
        pixels(view);
        expect(disposed.sort()).toEqual(['floor-geometry', 'floor-geometry', 'floor-geometry', 'floor-material', 'floor-material', 'floor-material',
            'floor:paving', 'floor:wood', 'ground-geometry', 'ground-material']);
        expect(memory(view)).toEqual(base);
    });

    it('gives everything back when the element goes', async () => {
        const view = await show({look: 'natural'});
        const disposed = [];
        for (const t of view._natural._textures.values()) t.addEventListener('dispose', () => disposed.push(t.name));
        view._natural.ground.geometry.addEventListener('dispose', () => disposed.push('ground'));
        for (const f of floorsOf(view)) f.mesh.material.addEventListener('dispose', () => disposed.push('material'));
        el.remove();
        await until(() => view._disposed, {timeout: 5000});
        expect(disposed.sort()).toEqual(['floor:paving', 'floor:wood', 'ground', 'material', 'material', 'material']);
        expect(view._natural).toBeNull();
    });
});

describe.runIf(hasWebgl2)('the floors attribute', () => {
    it('lays the floors chosen for a storey and a room', async () => {
        const view = await show({look: 'natural', floors: JSON.stringify({storeys: {ground: 'tile:light'}, rooms: {'room-terrace': 'stone:dark'}})});
        expect(floorsOf(view).map(f => [f.level, f.role]).sort()).toEqual([['garden', 'floor:stone'], ['ground', 'floor:tile'], ['upper', 'floor:wood']]);
        const tile = floorsOf(view).find(f => f.role === 'floor:tile').mesh.geometry.attributes.color;
        expect(tile.getX(0)).toBeCloseTo(new Color(FLOOR_KINDS.tile.tones.light).r, 4);
    });

    it('builds only the floors again when it changes', async () => {
        const view = await show({look: 'natural'});
        const natural = view._natural;
        const ground = natural.ground;
        const wall = view._materialSet(0).wall;
        const woodTexture = natural.texture('wood');
        const upper = floorsOf(view).find(f => f.level === 'upper');
        const upperMaterial = upper.mesh.material;
        const meshes = view.info.meshes.length;
        expect(natural.builds).toBe(1);

        el.setAttribute('floors', JSON.stringify({rooms: {'room-living': 'planks:dark'}}));
        await el.updateComplete;
        expect(natural.builds).toBe(2);
        expect(view._natural).toBe(natural);
        expect(natural.ground).toBe(ground);
        expect(ground.parent).toBe(view.root);
        expect(view._materialSet(0).wall).toBe(wall);
        expect(natural.texture('wood')).toBe(woodTexture);
        expect(floorsOf(view).map(f => [f.level, f.role]).sort()).toEqual([['garden', 'floor:paving'], ['ground', 'floor:planks'], ['upper', 'floor:wood']]);
        const again = floorsOf(view).find(f => f.level === 'upper');
        expect(again.mesh).not.toBe(upper.mesh);
        expect(again.mesh.material).toBe(upperMaterial);
        expect(upper.mesh.parent).toBeNull();
        expect(view.info.meshes.length).toBe(meshes);
        expect(plainFloors(view).every(m => !m.mesh.visible)).toBe(true);

        // the same value again: nothing is built
        el.setAttribute('floors', JSON.stringify({rooms: {'room-living': 'planks:dark'}, storeys: {}}));
        await el.updateComplete;
        expect(natural.builds).toBe(2);
    });

    it('is kept for later in the other looks, and broken values lay the guessed floors', async () => {
        const view = await show({look: 'clay', floors: '{"rooms":{"room-living":"tile"}}'});
        expect(view._natural).toBeNull();
        await look('natural');
        expect(floorsOf(view).find(f => f.level === 'ground').role).toBe('floor:tile');
        el.setAttribute('floors', '{broken');
        await el.updateComplete;
        expect(floorsOf(view).find(f => f.level === 'ground').role).toBe('floor:wood');
    });
});

describe('the inspector\'s floors', () => {
    async function inspect() {
        const insp = document.createElement('feezal-element-basic-house-3d-inspector');
        const changes = [];
        insp.addEventListener('feezal-attribute-changed', e => {
            changes.push(e.detail);
            el.setAttribute(e.detail.name, e.detail.value);
        });
        insp.element = el;
        document.body.append(insp);
        await insp.updateComplete;
        return {insp, changes};
    }
    const row = (insp, scope, id) => insp.renderRoot.querySelector(`.floor[data-scope="${scope}"][data-id="${id}"]`);
    async function choose(insp, scope, id, cls, value) {
        const select = row(insp, scope, id).querySelector(`sl-select.${cls}`);
        select.value = value;
        select.dispatchEvent(new CustomEvent('sl-change', {bubbles: true}));
        await insp.updateComplete;
    }

    it('offers a floor for every storey and, under it, for each of its rooms', async () => {
        await show({look: 'natural', mode: '2d'});
        const {insp} = await inspect();
        expect(row(insp, 'storeys', 'ground')).toBeTruthy();
        expect(row(insp, 'storeys', 'upper')).toBeTruthy();
        const living = row(insp, 'rooms', 'room-living');
        expect(living.querySelector('.name').textContent).toBe('Living');
        const options = [...living.querySelectorAll('sl-select.kind sl-option')].map(o => o.getAttribute('value'));
        expect(options).toEqual(['auto', ...Object.keys(FLOOR_KINDS)]);
        expect(living.querySelector('sl-select.kind sl-option').textContent).toBe('auto: wood, narrow planks');
        expect(row(insp, 'rooms', 'room-terrace').querySelector('sl-select.kind sl-option').textContent).toBe('auto: paving');
        insp.remove();
    });

    it('stores a storey\'s and a room\'s choice in the attribute, and takes it out again', async () => {
        await show({look: 'natural', mode: '2d'});
        const {insp, changes} = await inspect();
        const shown = () => row(insp, 'rooms', 'room-living').querySelector('sl-select.kind').displayLabel;
        // the rooms unfolded and their fields settled, as when somebody looks at them while choosing
        for (const d of insp.renderRoot.querySelectorAll('details')) d.open = true;
        await until(() => shown() === 'auto: wood, narrow planks');
        await new Promise(resolve => setTimeout(resolve, 300));
        await choose(insp, 'storeys', 'ground', 'kind', 'tile');
        expect(changes.at(-1)).toEqual({name: 'floors', value: '{"storeys":{"ground":"tile"}}'});
        // the rooms of the storey now say what they get from it
        expect(row(insp, 'rooms', 'room-living').querySelector('sl-select.kind sl-option').textContent).toBe('auto: tiles, square');
        // … in the closed field as well, which does not follow its option's text by itself
        await until(() => shown() === 'auto: tiles, square');
        await choose(insp, 'storeys', 'ground', 'tone', 'light');
        expect(changes.at(-1).value).toBe('{"storeys":{"ground":"tile:light"}}');
        await choose(insp, 'rooms', 'room-terrace', 'kind', 'stone');
        expect(JSON.parse(changes.at(-1).value)).toEqual({storeys: {ground: 'tile:light'}, rooms: {'room-terrace': 'stone'}});
        expect(el.getAttribute('floors')).toBe(changes.at(-1).value);
        await choose(insp, 'rooms', 'room-terrace', 'kind', 'auto');
        await choose(insp, 'storeys', 'ground', 'kind', 'auto');
        expect(changes.at(-1).value).toBe('{"storeys":{"ground":"auto:light"}}');
        await choose(insp, 'storeys', 'ground', 'tone', 'auto');
        expect(changes.at(-1)).toEqual({name: 'floors', value: ''});
        insp.remove();
    });

    it('keeps a colour typed into the attribute as a tone of its own', async () => {
        await show({look: 'natural', mode: '2d', floors: '{"rooms":{"room-living":"wood:#8a6a4a"}}'});
        const {insp} = await inspect();
        const tones = [...row(insp, 'rooms', 'room-living').querySelectorAll('sl-select.tone sl-option')].map(o => o.getAttribute('value'));
        expect(tones).toEqual(['auto', 'light', 'medium', 'dark', '#8a6a4a']);
        expect(row(insp, 'rooms', 'room-living').querySelector('sl-select.tone').value).toBe('#8a6a4a');
        insp.remove();
    });
});
