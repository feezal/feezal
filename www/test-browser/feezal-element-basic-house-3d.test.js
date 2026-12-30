/**
 * feezal-element-basic-house-3d in a real browser: the import (in the page and in its Web Worker), the house
 * and storey states, saved views, render on demand, the plain-GLB mode and the placeholders.
 *
 * The house is the synthetic one of test/fixtures/house-3d (built in memory, no third-party model). Tests
 * that draw need WebGL 2; where the browser has none, they check the fallback text instead.
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach} from 'vitest';
import '@feezal/feezal-element-basic-house-3d';
import {importSh3d} from '@feezal/feezal-element-basic-house-3d/import/import.js';
import {importInWorker} from '@feezal/feezal-element-basic-house-3d/import/client.js';
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';
import {Scene, Mesh, BoxGeometry, MeshStandardMaterial, Vector3} from 'three';
import {syntheticHome, offsetHome} from '../test/fixtures/house-3d/homes.js';
import {setupFeezal, until} from './helpers.js';

// these tests count frames and pick their tier themselves: no tier probe (it has its own tests)
customElements.get('feezal-element-basic-house-3d').autoProbe = false;

const hasWebgl2 = (() => {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch {
        return false;
    }
})();

let houseUrl, plainUrl, offsetUrl, report;
const urls = [];

beforeAll(async () => {
    const res = await importSh3d(syntheticHome(), {sourceName: 'synthetic.sh3d'});
    report = res.report;
    houseUrl = URL.createObjectURL(new Blob([res.glb], {type: 'model/gltf-binary'}));
    const scene = new Scene();
    scene.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({color: 0x3366cc})));
    const plain = await new GLTFExporter().parseAsync(scene, {binary: true});
    plainUrl = URL.createObjectURL(new Blob([plain], {type: 'model/gltf-binary'}));
    offsetUrl = URL.createObjectURL(new Blob([(await importSh3d(offsetHome())).glb], {type: 'model/gltf-binary'}));
    urls.push(houseUrl, plainUrl, offsetUrl);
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

/** Mount the element at a fixed size; resolves once the model is shown (or the element gave up). */
async function show(attrs = {}) {
    el = document.createElement('feezal-element-basic-house-3d');
    el.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:360px';
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    const loaded = new Promise(resolve => el.addEventListener('feezal-house-3d-load', e => resolve(e.detail), {once: true}));
    document.body.append(el);
    await el.updateComplete;
    if (!attrs.src) return null;
    const detail = await Promise.race([loaded, until(() => ['error', 'nowebgl'].includes(el._status) && el._status, {timeout: 20000})]);
    await el.updateComplete;
    return detail;
}

const text = () => el.renderRoot.textContent.replace(/\s+/g, ' ');
const buttons = () => [...el.renderRoot.querySelectorAll('.bar button')];
const settled = () => until(() => el._view && !el._view.anim, {timeout: 5000});

describe('import in the browser', () => {
    it('imports in the page', () => {
        expect(report.counts).toMatchObject({levels: 4, doors: 1, windows: 1, lights: 1});
    });

    it('imports in a Web Worker and reports progress', async () => {
        const phases = new Set();
        const {glb, report: r} = await importInWorker(syntheticHome().buffer, {sourceName: 'w.sh3d'}, p => phases.add(p.phase));
        expect(new TextDecoder().decode(glb.subarray(0, 4))).toBe('glTF');
        expect(r.counts).toEqual(report.counts);
        expect([...phases]).toEqual(expect.arrayContaining(['read', 'structure', 'models', 'simplify', 'write']));
    }, 30000);

    it('reports a broken file from the worker', async () => {
        await expect(importInWorker(new Uint8Array([1, 2, 3]).buffer)).rejects.toThrow();
    }, 30000);
});

describe('placeholders', () => {
    it('asks for a model when there is none', async () => {
        await show();
        expect(el._status).toBe('empty');
        expect(text()).toContain('import a house');
        expect(el.renderRoot.querySelector('canvas')).toBeNull();
    });

    it('says so when the model cannot be loaded', async () => {
        await show({src: '/assets/nowhere/missing.glb'});
        // Without WebGL 2 the element still fetches the model for its floor plan, so a missing file is an error there too.
        expect(el._status).toBe('error');
        expect(text()).toMatch(/could not be shown/);
    });
});

describe.runIf(hasWebgl2)('the house', () => {
    it('loads the house with its storeys, top storey first in the bar', async () => {
        const detail = await show({src: houseUrl});
        expect(detail.mode).toBe('house');
        expect(detail.storeys).toEqual([{id: 'ground', name: 'Ground floor / Garden'}, {id: 'upper', name: 'Upper floor'}]);
        expect(el.state).toBe('house');
        expect(buttons().map(b => b.textContent.trim())).toEqual(['House', 'Upper floor', 'Ground floor / Garden']);
        expect(buttons()[0].getAttribute('aria-pressed')).toBe('true');
        expect(el.renderRoot.querySelector('canvas')).toBeTruthy();
    });

    it('opens a storey: the storeys above lift away and hide, the event says which', async () => {
        await show({src: houseUrl});
        const states = [];
        el.addEventListener('feezal-house-3d-state', e => states.push(e.detail.state));
        buttons().find(b => b.textContent.includes('Ground')).click();
        await settled();
        await el.updateComplete;
        expect(states).toEqual(['ground']);
        expect(el.state).toBe('ground');
        const [ground, upper] = el._view.info.storeys;
        expect(upper.nodes.every(n => !n.visible)).toBe(true);
        expect(upper.offset).toBeGreaterThan(0);
        expect(ground.nodes.every(n => n.visible)).toBe(true);
        expect(buttons().find(b => b.getAttribute('aria-pressed') === 'true').textContent).toContain('Ground');
        // a level id of the storey works too, and "house" goes back
        el.setState('garden', {animate: false});
        expect(el.state).toBe('ground');
        el.setState('house', {animate: false});
        expect(el.state).toBe('house');
        expect(upper.nodes.every(n => n.visible)).toBe(true);
    });

    it('renders on demand: no frames while nothing moves', async () => {
        await show({src: houseUrl});
        await until(() => el.framesDrawn > 0);
        await new Promise(r => setTimeout(r, 200));
        const idle = el.framesDrawn;
        await new Promise(r => setTimeout(r, 400));
        expect(el.framesDrawn).toBe(idle);
        el.setState('upper');
        await settled();
        expect(el.framesDrawn).toBeGreaterThan(idle + 5);
        const after = el.framesDrawn;
        await new Promise(r => setTimeout(r, 300));
        expect(el.framesDrawn).toBe(after);
    });

    it('starts where `start` says and uses the saved views', async () => {
        const upperView = {position: [3, 12, 2], target: [3, 2.6, 2], fov: 30};
        await show({src: houseUrl, start: 'upper', cameras: JSON.stringify({upper: upperView})});
        expect(el.state).toBe('upper');
        expect(el.getCamera()).toEqual(upperView);
        // a saved view changed while shown moves the camera at once
        el.setAttribute('cameras', JSON.stringify({upper: {...upperView, position: [4, 12, 2]}}));
        await el.updateComplete;
        expect(el.getCamera().position).toEqual([4, 12, 2]);
    });

    it('hides the furniture and the outdoor pieces on request', async () => {
        await show({src: houseUrl, furniture: 'false', outdoor: 'false'});
        const roles = m => el._view.info.meshes.filter(x => x.role === 'furniture').map(x => x.mesh);
        const furnitureMeshes = roles();
        expect(furnitureMeshes.length).toBeGreaterThan(0);
        const shown = furnitureMeshes.filter(m => el._view._shown(m));
        expect(shown).toEqual([]);
        el.setAttribute('furniture', 'true');
        el.setAttribute('outdoor', 'true');
        await el.updateComplete;
        expect(furnitureMeshes.every(m => el._view._shown(m))).toBe(true);
    });

    it('keeps the quality per device', async () => {
        await show({src: houseUrl, quality: 'device'});
        expect(el._view.renderer.getPixelRatio()).toBe(1);
        el.renderRoot.querySelector('.settings').click();
        await el.updateComplete;
        const high = [...el.renderRoot.querySelectorAll('.menu button')].find(b => b.textContent === 'high');
        high.click();
        await el.updateComplete;
        expect(localStorage.getItem('feezal-house-3d-quality')).toBe('high');
        expect(el._view.opts.quality).toBe('high');
        expect(el._view.renderer.domElement.isConnected).toBe(true);
    });

    it('shows any other GLB as it is (plain mode)', async () => {
        const detail = await show({src: plainUrl});
        expect(detail.mode).toBe('plain');
        expect(detail.storeys).toEqual([]);
        expect(buttons()).toEqual([]);
        expect(el.getCamera().fov).toBeGreaterThan(0);
    });

    it('turns about the middle of the house, also far from the plan origin and beside a large garden', async () => {
        // the house's walls: x 12…20 m, z 8…14 m (plan y), walls from 0 to 5.12 m (two storeys); the garden, a room on
        // a level of its own, reaches to x = −10 m — the turning point must not follow it
        await show({src: offsetUrl, orbit: 'mouse', quality: 'high', start: 'house'});
        await settled();
        const target = () => (el._view.controls ? el._view.controls.target : new Vector3().fromArray(el._view._lastView.target));
        const at = (x, z, y) => {
            const t = target();
            expect(t.x).toBeCloseTo(x, 1);
            expect(t.z).toBeCloseTo(z, 1);
            if (y !== undefined) expect(t.y).toBeCloseTo(y, 1);
        };
        at(16, 11, 2.56);
        // the camera looks at it
        const dir = new Vector3();
        el._view.camera.getWorldDirection(dir);
        const toTarget = target().clone().sub(el._view.camera.position).normalize();
        expect(dir.dot(toTarget)).toBeGreaterThan(0.999);
        el.setState('ground');
        await settled();
        at(16, 11, 0); // a storey: its middle, on its floor
        el.setState('house');
        await settled();
        at(16, 11, 2.56);
        // orbit switched on after the load, and the editor's adjust mode, take the same point
        el.setAttribute('orbit', 'off');
        await el.updateComplete;
        expect(el._view.controls).toBeNull();
        el.setAttribute('orbit', 'on');
        await el.updateComplete;
        expect(el._view.controls).toBeTruthy();
        at(16, 11, 2.56);
        el.setAttribute('orbit', 'off');
        await el.updateComplete;
        el.cameraEdit = true;
        await el.updateComplete;
        expect(el._view.controls).toBeTruthy();
        at(16, 11, 2.56);
        expect(el.getCamera().target[0]).toBeCloseTo(16, 1);
    });

    it('lets go of WebGL when removed', async () => {
        await show({src: houseUrl});
        const view = el._view;
        el.remove();
        expect(el._view).toBeNull();
        expect(view._disposed).toBe(true);
    });
});

describe('the inspector', () => {
    let origFetch;
    beforeEach(() => {
        origFetch = globalThis.fetch;
    });
    afterEach(() => {
        globalThis.fetch = origFetch;
    });

    async function inspect(element) {
        const insp = document.createElement('feezal-element-basic-house-3d-inspector');
        const changes = [];
        insp.addEventListener('feezal-attribute-changed', e => {
            changes.push(e.detail);
            element.setAttribute(e.detail.name, e.detail.value);
        });
        insp.element = element;
        document.body.append(insp);
        await insp.updateComplete;
        return {insp, changes};
    }

    it('imports a .sh3d in the worker, stores the GLB in the site assets and points src at it', async () => {
        window.feezal.siteName = 'demo';
        const posts = [];
        globalThis.fetch = async (url, init) => {
            if (init?.method === 'POST') {
                posts.push({url: String(url), type: init.headers['Content-Type'], bytes: init.body.byteLength});
                return new Response('{}', {status: 200});
            }
            return origFetch(url, init);
        };
        await show();
        const {insp, changes} = await inspect(el);
        await insp._importFile(new File([syntheticHome()], 'My house.sh3d'));
        await insp.updateComplete;
        expect(insp._error).toBe('');
        expect(posts).toHaveLength(1);
        expect(posts[0].url).toMatch(/^\/api\/assets\/demo\?category=site&path=house-3d%2FMy-house-[a-z0-9]+\.glb$/);
        expect(posts[0].type).toBe('model/gltf-binary');
        expect(posts[0].bytes).toBeGreaterThan(1000);
        expect(changes.at(-1).name).toBe('src');
        expect(changes.at(-1).value).toMatch(/^\/assets\/demo\/house-3d\/My-house-[a-z0-9]+\.glb$/);
        expect(insp.renderRoot.textContent).toContain('Imported 4 levels');
        // the direct import goes away: the note says what to use instead
        const note = insp.renderRoot.querySelector('.note');
        expect(note.textContent).toContain('next major version');
        expect(note.textContent).toContain('3D house for feezal');
        expect(note.querySelector('a').href).toBe('https://github.com/feezal/SourHouse3D');
        // the demo house is no file of the user's
        await insp._importDemo();
        await insp.updateComplete;
        expect(insp._error).toBe('');
        expect(insp.renderRoot.querySelector('.note')).toBeNull();
        insp.remove();
    }, 30000);

    it('says why when the model cannot be stored', async () => {
        globalThis.fetch = async () => new Response('', {status: 413});
        await show();
        const {insp, changes} = await inspect(el);
        await insp._importFile(new File([syntheticHome()], 'big.sh3d'));
        await insp.updateComplete;
        expect(insp._error).toMatch(/HTTP 413/);
        expect(changes).toEqual([]);
        insp.remove();
    }, 30000);

    it.runIf(hasWebgl2)('saves and resets the view of a storey', async () => {
        await show({src: houseUrl});
        const {insp, changes} = await inspect(el);
        el.setState('upper', {animate: false});
        insp._saveView('upper');
        const saved = JSON.parse(changes.at(-1).value);
        expect(saved.upper).toEqual(el.getCamera());
        await insp.updateComplete;
        expect(insp.renderRoot.textContent).toContain('Upper floor (saved)');
        insp._resetView('upper');
        expect(changes.at(-1)).toEqual({name: 'cameras', value: ''});
        // adjusting the view switches the element into camera-edit mode, and leaving the inspector ends it
        insp._toggleEdit();
        expect(el.cameraEdit).toBe(true);
        expect(el._view.controls).toBeTruthy();
        insp.remove();
        expect(el.cameraEdit).toBe(false);
    });
});
