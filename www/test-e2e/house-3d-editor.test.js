/**
 * E2E: the 3D house element in the real editor.
 *
 * - "Adjust the view on the canvas" makes the element live on the canvas (the editor's interactive mode): a drag
 *   turns the camera and does not move the element; Escape, "Done adjusting" and selecting something else end it.
 * - The inspector's `start` dropdown (a hoisted sl-select) opens and writes the attribute.
 * - "Pick in the house": real taps on the canvas add and take off the pieces a device drives; the element stays put.
 *
 * The house is the synthetic test house (test/fixtures/house-3d), imported in Node and stored as a site asset.
 */
import {describe, it, expect, beforeAll, afterAll} from 'vitest';
import {startStack, stopStack, deploySite, mouseDrag, centerOf} from './harness.js';
import {importSh3d} from '../packages/@feezal/feezal-element-basic-house-3d/import/import.js';
import {syntheticHome} from '../test/fixtures/house-3d/homes.js';

const SITE = 'house3d';
const ASSET = 'house-3d/synthetic.glb';
const HTML =
    '<feezal-site><feezal-view name="main" style="width:900px;height:640px;">' +
    `<feezal-element-basic-house-3d src="/assets/${SITE}/${ASSET}" style="position:absolute;top:60px;left:80px;width:480px;height:360px;"></feezal-element-basic-house-3d>` +
    '</feezal-view></feezal-site>';

let stack;
let page;

beforeAll(async () => {
    stack = await startStack();
    page = stack.page;
    // a tier chosen for this browser: no tier probe redrawing the house under the drags (it has its own tests)
    await page.addInitScript(() => localStorage.setItem('feezal-house-3d-quality', 'low'));
    await deploySite(stack.baseUrl, {name: SITE, html: HTML});
    const {glb} = await importSh3d(syntheticHome(), {sourceName: 'synthetic.sh3d'});
    const res = await fetch(`${stack.baseUrl}/api/assets/${SITE}?category=site&path=${encodeURIComponent(ASSET)}`, {
        method: 'POST', headers: {'Content-Type': 'model/gltf-binary'}, body: glb,
    });
    expect(res.status).toBe(201);
}, 180_000);

afterAll(async () => {
    await stopStack(stack);
});

const house = () => page.locator('feezal-site > feezal-view feezal-element-basic-house-3d');
const inspector = () => page.locator('feezal-element-basic-house-3d-inspector');

async function openAndSelect() {
    await page.goto(`${stack.baseUrl}/editor/?/${SITE}/`);
    await page.waitForSelector('feezal-palette .element', {timeout: 60_000});
    await page.waitForFunction(() => {
        const el = document.querySelector('feezal-app-editor')?.querySelector('feezal-site feezal-element-basic-house-3d');
        return el && el._status === 'ready';
    }, null, {timeout: 60_000});
    await house().click({position: {x: 300, y: 200}});
    await inspector().waitFor({timeout: 10_000});
}

const elementState = () => page.evaluate(() => {
    const el = document.querySelector('feezal-app-editor').querySelector('feezal-site feezal-element-basic-house-3d');
    return {
        camera: el.getCamera(), left: el.style.left, top: el.style.top, interactive: el.hasAttribute('feezal-interactive'),
        start: el.getAttribute('start'), state: el.state, selected: el.classList.contains('feezal-selected'),
    };
});

describe('3D house in the editor', () => {
    it('adjusts the view by dragging on the canvas, without moving the element', async () => {
        await openAndSelect();
        const before = await elementState();
        await inspector().getByText('Adjust the view on the canvas').click();
        expect((await elementState()).interactive).toBe(true);
        const box = await house().boundingBox();
        const c = centerOf(box);
        await mouseDrag(page, c, {x: c.x + 160, y: c.y + 40}, 16);
        await page.waitForTimeout(300);
        const after = await elementState();
        expect(after.left).toBe(before.left);
        expect(after.top).toBe(before.top);
        expect(after.camera.position).not.toEqual(before.camera.position);
        expect(after.selected).toBe(true);
        // Escape ends the mode
        await page.keyboard.press('Escape');
        await page.waitForTimeout(100);
        expect((await elementState()).interactive).toBe(false);
        await expect.poll(() => inspector().getByText('Adjust the view on the canvas').count()).toBe(1);
        // now a drag moves the element again
        const c2 = centerOf(await house().boundingBox());
        await mouseDrag(page, c2, {x: c2.x + 40, y: c2.y + 40}, 12);
        await page.waitForTimeout(200);
        expect((await elementState()).left).not.toBe(before.left);
    });

    it('ends the mode with "Done adjusting" and when the selection changes', async () => {
        await openAndSelect();
        await inspector().getByText('Adjust the view on the canvas').click();
        await inspector().getByText('Done adjusting').click();
        expect((await elementState()).interactive).toBe(false);
        await inspector().getByText('Adjust the view on the canvas').click();
        expect((await elementState()).interactive).toBe(true);
        // a click on the empty canvas selects the view
        const view = await page.locator('feezal-site > feezal-view').boundingBox();
        await page.mouse.click(view.x + 800, view.y + 600);
        await page.waitForTimeout(100);
        expect((await elementState()).interactive).toBe(false);
    });

    it('sets the start view through the dropdown', async () => {
        await openAndSelect();
        const select = inspector().locator('sl-select').first();
        await select.click();
        const option = page.locator('sl-option[value="upper"]');
        await option.waitFor({state: 'visible', timeout: 5000});
        await option.click();
        await expect.poll(async () => (await elementState()).start).toBe('upper');
        // and the element shows it at once (it used to be read only when the model loaded)
        await expect.poll(async () => (await elementState()).state).toBe('upper');
    });
});

describe('3D house in the editor: one device on several pieces', () => {
    const PICK_SITE = 'house3dpick';
    const BINDINGS = JSON.stringify({rooms: {}, devices: [{id: 'lamp', fn: 'light', node: 'lamp-1', room: 'room-living', label: 'Floor lamp', attrs: {subscribe: 'e2e/lamp'}}]});
    const PICK_HTML =
        '<feezal-site><feezal-view name="main" style="width:900px;height:640px;">' +
        `<feezal-element-basic-house-3d src="/assets/${PICK_SITE}/${ASSET}" start="ground" bindings='${BINDINGS}' style="position:absolute;top:60px;left:80px;width:480px;height:360px;"></feezal-element-basic-house-3d>` +
        '</feezal-view></feezal-site>';

    beforeAll(async () => {
        await deploySite(stack.baseUrl, {name: PICK_SITE, html: PICK_HTML});
        const {glb} = await importSh3d(syntheticHome(), {sourceName: 'synthetic.sh3d'});
        const res = await fetch(`${stack.baseUrl}/api/assets/${PICK_SITE}?category=site&path=${encodeURIComponent(ASSET)}`, {
            method: 'POST', headers: {'Content-Type': 'model/gltf-binary'}, body: glb,
        });
        expect(res.status).toBe(201);
    }, 120_000);

    /** Where a piece of the house is on the screen (its middle), from the element's own camera. */
    const pieceOnScreen = id => page.evaluate(pid => {
        const el = document.querySelector('feezal-app-editor').querySelector('feezal-site feezal-element-basic-house-3d');
        const p = el.houseIndex.piece(pid);
        const [x, y] = el._view.screenPoint([p.position[0], p.position[1] + p.size[1] / 2, p.position[2]]);
        return {x, y};
    }, id);
    const nodes = () => page.evaluate(() => {
        const el = document.querySelector('feezal-app-editor').querySelector('feezal-site feezal-element-basic-house-3d');
        return el.bindingDefs.devices[0].nodes;
    });

    it('"Pick in the house": real taps on the canvas add and take off pieces, the element stays where it is', async () => {
        await page.goto(`${stack.baseUrl}/editor/?/${PICK_SITE}/`);
        await page.waitForSelector('feezal-palette .element', {timeout: 60_000});
        await page.waitForFunction(() => {
            const el = document.querySelector('feezal-app-editor')?.querySelector('feezal-site feezal-element-basic-house-3d');
            return el && el._status === 'ready' && el.state === 'ground';
        }, null, {timeout: 60_000});
        await house().click({position: {x: 20, y: 340}});
        await inspector().waitFor({timeout: 10_000});
        const before = await elementState();
        await inspector().locator('sl-button.pick').click();
        await expect.poll(async () => (await elementState()).interactive).toBe(true);
        await expect.poll(() => house().locator('.editing.picking').count()).toBe(1);
        await page.waitForTimeout(300);
        // a tap on the chair adds it, a tap on the lamp takes the lamp off
        const chair = await pieceOnScreen('chair-3');
        await page.mouse.click(chair.x, chair.y);
        await expect.poll(nodes).toEqual(['lamp-1', 'chair-3']);
        const lamp = await pieceOnScreen('lamp-1');
        await page.mouse.click(lamp.x, lamp.y);
        await expect.poll(nodes).toEqual(['chair-3']);
        const after = await elementState();
        expect(after.left).toBe(before.left);
        expect(after.top).toBe(before.top);
        expect(after.selected).toBe(true);
        // the inspector shows the chips; Escape ends the mode
        await expect.poll(() => inspector().locator('.chip[data-piece="chair-3"]').count()).toBe(1);
        await page.keyboard.press('Escape');
        await expect.poll(async () => (await elementState()).interactive).toBe(false);
        await expect.poll(() => inspector().locator('sl-button.pick').textContent()).toContain('Pick in the house');
        // saved as a list
        const saved = await page.evaluate(() => document.querySelector('feezal-app-editor').querySelector('feezal-site feezal-element-basic-house-3d').getAttribute('bindings'));
        expect(JSON.parse(saved).devices[0].nodes).toEqual(['chair-3']);
    });
});
