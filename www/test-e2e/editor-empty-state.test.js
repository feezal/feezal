/**
 * E2E: U121 — an empty view says what to do with it.
 *
 * An empty view used to be a blank canvas, a new site a blank white page.
 * Now the editor lays a card over an empty view that offers the two ways to
 * fill it — drag an element in from the palette ("Add element") and the
 * generator — and, while no MQTT broker is usable, the connection first.
 *
 * The card is editor chrome over the canvas, never part of the dashboard:
 * it must not get into the deployed markup, must not take the pointer away
 * from the canvas behind it, and must go the moment the view has an element.
 */
import {describe, it, expect, beforeAll, afterAll} from 'vitest';
import {startStack, stopStack, deploySite, startBroker, mouseDrag, centerOf} from './harness.js';

const SITE = 'emptystate';
const SITE_HTML =
    '<feezal-site>' +
    '<feezal-view name="full" style="width:100%;height:100%;">' +
    '<feezal-element-basic-number placeholder="1" style="position:absolute;left:40px;top:40px;width:120px;height:60px;"></feezal-element-basic-number>' +
    '</feezal-view>' +
    '<feezal-view name="blank" style="width:100%;height:100%;"></feezal-view>' +
    '</feezal-site>';

let stack, page, broker;

const card = () => page.locator('#empty-view .empty-view-card');
const openView = async name => {
    await page.locator(`.ftab.view[data-view="${name}"]`).click();
    await page.waitForFunction(n => document.querySelector('feezal-app-editor')._navView === n, name);
};
const load = async site => {
    await page.goto(`${stack.baseUrl}/editor/?/${site}/`);
    await page.waitForSelector('feezal-palette .element', {timeout: 60_000});
};
const bridge = () => page.evaluate(async () => (await fetch('/api/bridge/status')).json());
/** Light-DOM children of the blank view (a locator would pierce into its shadow root). */
const childCount = () => page.evaluate(() => document.querySelector('feezal-view[name="blank"]').children.length);

beforeAll(async () => {
    stack = await startStack();
    page = stack.page;
    await deploySite(stack.baseUrl, {name: SITE, html: SITE_HTML});
    await load(SITE);
}, 120_000);

afterAll(async () => {
    await broker?.close();
    await stopStack(stack);
});

describe('U121 — the empty view', () => {
    it('a view with elements shows no card', async () => {
        await openView('full');
        await expect.poll(() => card().count()).toBe(0);
    });

    it('an empty view offers the palette and the generator', async () => {
        await openView('blank');
        await card().waitFor();
        expect(await card().innerText()).toContain('This view is empty');
        expect(await card().locator('.empty-add').innerText()).toContain('Add element');
        expect(await card().locator('.empty-generate').innerText()).toContain('Generate dashboard');
    });

    it('without a broker it puts the connection first, as the one primary action', async () => {
        expect((await bridge()).uri || '').toBe('');
        await card().locator('.empty-connect').waitFor();
        expect(await card().innerText()).toContain('No MQTT broker is set up yet');
        expect(await card().locator('.fz-btn.primary').count()).toBe(1);
        expect(await card().locator('.empty-connect.primary').count()).toBe(1);

        await card().locator('.empty-connect').click();
        await page.waitForSelector('feezal-connect-dialog sl-dialog[open]');
        await page.keyboard.press('Escape');
        await page.waitForSelector('feezal-connect-dialog sl-dialog[open]', {state: 'detached'}).catch(() => {});
        await page.waitForFunction(() =>
            !document.querySelector('feezal-app-editor').shadowRoot.querySelector('feezal-connect-dialog')
                .shadowRoot.querySelector('sl-dialog')?.open);
    });

    it('"Generate dashboard" opens the generator', async () => {
        await card().locator('.empty-generate').click();
        await page.waitForSelector('feezal-generate-dialog sl-dialog[open]');
        await page.keyboard.press('Escape');
        await page.waitForFunction(() =>
            !document.querySelector('feezal-app-editor').shadowRoot.querySelector('feezal-generate-dialog')
                .shadowRoot.querySelector('sl-dialog')?.open);
    });

    it('"Add element" brings the palette back and puts the cursor in its filter', async () => {
        await page.locator('#menu-center [title="Hide palette"]').click();
        await expect.poll(() => page.locator('feezal-palette').isVisible()).toBe(false);
        await card().locator('.empty-add').click();
        await expect.poll(() => page.locator('feezal-palette').isVisible()).toBe(true);
        await expect.poll(() => page.evaluate(() => {
            const palette = document.querySelector('feezal-app-editor').shadowRoot.querySelector('feezal-palette');
            return palette.shadowRoot.activeElement?.localName;
        })).toBe('sl-input');
    });

    it('takes no pointer events but on its buttons: the canvas behind it still selects the view', async () => {
        const box = await card().boundingBox();
        // the card's top-left corner area holds no button
        const hit = await page.evaluate(([x, y]) => {
            let el = document.elementFromPoint(x, y);
            while (el?.shadowRoot?.elementFromPoint(x, y) && el.shadowRoot.elementFromPoint(x, y) !== el) {
                el = el.shadowRoot.elementFromPoint(x, y);
            }
            return el?.localName;
        }, [box.x + 12, box.y + 12]);
        expect(hit).not.toBe('div');
        expect(['feezal-view', 'feezal-site']).toContain(hit);
    });

    it('is not part of the dashboard', async () => {
        const html = await page.evaluate(() => document.querySelector('feezal-site').outerHTML);
        expect(html).not.toContain('empty-view');
        expect(html).not.toContain('This view is empty');
    });

    it('goes when an element is dropped into the view, and comes back when it is deleted', async () => {
        const item = page.locator('feezal-palette .element[data-el="feezal-element-basic-number"]');
        const from = centerOf(await item.boundingBox());
        const canvas = await page.locator('feezal-site').boundingBox();
        await mouseDrag(page, from, {x: canvas.x + 200, y: canvas.y + 150});
        await expect.poll(childCount).toBe(1);
        await expect.poll(() => card().count()).toBe(0);

        await page.locator('feezal-site > feezal-view[name="blank"] feezal-element-basic-number').click();
        await page.keyboard.press('Delete');
        await expect.poll(childCount).toBe(0);
        await card().waitFor();
    });

    it('hides in source mode', async () => {
        await page.locator('.source-mode-btn').click();
        await expect.poll(() => card().count()).toBe(0);
        // wait for the source editor itself: leaving source mode applies what it holds
        await page.waitForFunction(() => Boolean(document.querySelector('feezal-app-editor')._sourceEditor));
        await page.locator('.source-mode-btn').click();
        await card().waitFor();
    });

    it('source mode can be left again while its editor is still loading', async () => {
        // The editor (Monaco) is fetched on first use. A second click before it
        // has arrived used to be swallowed — applying the source needs the
        // editor — which left the editor stuck in source mode on a slow machine.
        // Here the editor's own chunk is held back, on a fresh page.
        await load(SITE);
        await openView('blank');
        await card().waitFor();
        let release;
        const held = new Promise(resolve => { release = resolve; });
        await page.route(/\/assets\/(editor\.api|monaco)[^/]*\.js/, async route => { await held; await route.continue().catch(() => {}); });
        try {
            await page.locator('.source-mode-btn').click();
            await expect.poll(() => page.evaluate(() => document.querySelector('feezal-app-editor')._sourceMode)).toBe(true);
            expect(await page.evaluate(() => Boolean(document.querySelector('feezal-app-editor')._sourceEditor))).toBe(false);
            await page.locator('.source-mode-btn').click();
            await expect.poll(() => page.evaluate(() => document.querySelector('feezal-app-editor')._sourceMode)).toBe(false);
            await card().waitFor();
        } finally {
            release();
            await page.waitForTimeout(300);
            await page.unroute(/\/assets\/(editor\.api|monaco)[^/]*\.js/);
        }
        // the late editor must not come up over the design view
        await page.waitForTimeout(1500);
        expect(await page.evaluate(() => {
            const app = document.querySelector('feezal-app-editor');
            return {mode: app._sourceMode, editor: Boolean(app._sourceEditor), site: getComputedStyle(document.querySelector('feezal-site')).display};
        })).toEqual({mode: false, editor: false, site: expect.not.stringMatching('none')});
    });
});

describe('U121 — with a broker connected', () => {
    beforeAll(async () => {
        broker = await startBroker();
        await deploySite(stack.baseUrl, {
            name: 'emptyconnected',
            html: '<feezal-site><feezal-view name="blank" style="width:100%;height:100%;"></feezal-view></feezal-site>',
            connection: {backend: 'mqtt', uri: broker.uri},
        });
        await load('emptyconnected');
        await page.waitForFunction(async () => (await (await fetch('/api/bridge/status')).json()).connected,
            null, {timeout: 30_000, polling: 500});
    }, 120_000);

    it('the generator is the primary action and the connection is not offered', async () => {
        await card().waitFor();
        await expect.poll(() => card().locator('.empty-connect').count(), {timeout: 10_000}).toBe(0);
        expect(await card().locator('.empty-generate.primary').count()).toBe(1);
        expect(await card().locator('.fz-btn.primary').count()).toBe(1);
        expect(await card().innerText()).not.toContain('broker is');
    });
});
