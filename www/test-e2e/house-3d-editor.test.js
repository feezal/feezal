/**
 * E2E: the 3D house element in the real editor.
 *
 * - "Adjust the view on the canvas" makes the element live on the canvas (the editor's interactive mode): a drag
 *   turns the camera and does not move the element; Escape, "Done adjusting" and selecting something else end it.
 * - The inspector's `start` dropdown (a hoisted sl-select) opens and writes the attribute.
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
