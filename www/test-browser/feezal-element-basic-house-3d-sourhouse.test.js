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
    await until(() => ['ready', 'empty', 'error', 'nowebgl'].includes(el._status), {timeout: 20000});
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
