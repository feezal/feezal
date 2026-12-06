/**
 * E2E: visual regression of the editor chrome.
 *
 * The editor's look is spread over ~60 components with their own styles, so a
 * change to one button rule or one padding easily shifts a panel nobody opened
 * while making it. This suite opens the REAL editor (server + built bundle +
 * the bundled Roboto / Material Icons fonts), walks it through its main areas
 * — top bar, palette, canvas with a selection, the inspector, every sidebar,
 * the main dialogs and menus, the empty and first-run states, the button
 * states — in the
 * light and the dark editor theme, and compares each area against a committed
 * PNG in `__screenshots__/editor-visual/`.
 *
 * It lives here and not in test-browser/ because only the e2e stack has the
 * whole editor; the browser-mode suites mount single components against stubs.
 *
 * ## An intended change
 *
 *   npm run build                       # the suite screenshots dist/, not src/
 *   npm run test:visual:update          # in the container, see below
 *
 * rewrites the baselines that changed (and only those) and removes the ones
 * no test asks for any more; look at the changed PNGs before committing them
 * (`git status` lists exactly the areas that moved).
 *
 * ## A failure
 *
 * The actual image and a diff (changed pixels in magenta over a dimmed copy)
 * are written to `__screenshots__/__failed__/` (git-ignored; CI uploads the
 * folder as an artifact).
 *
 * ## Taking a set without comparing
 *
 *   npm run test:visual -- --out /some/dir
 *
 * writes every area to that directory and compares nothing — for before/after
 * documentation of a design change.
 *
 * ## What is kept out of the pictures
 *
 * Only what changes without anyone touching the editor's look: the version
 * next to the logo (rewritten to v0.0.0), the relative time in the version
 * history and the site's serialized size in the footer (masked), and the
 * export dialog's bundle report (a fixed one is served). The canvas holds basic elements only, so the suite follows
 * the editor chrome and not the element families. The palette picture shows
 * the first screenful — a new element in the "Basic" category moves it, and
 * that is one baseline to refresh.
 *
 * ## Where it runs
 *
 * Only inside the Playwright container (`mcr.microsoft.com/playwright`, the
 * tag of the installed playwright-core) — locally through
 * `npm run test:visual`, in CI in its own job. A plain `npm run test:e2e`
 * skips it: the host's font stack is not the baselines'. The comparison
 * tolerates anti-aliasing noise, not layout: see TOLERANCE.
 */
import {describe, it, expect, beforeAll, afterAll} from 'vitest';
import {mkdir, readFile, writeFile, rm, readdir} from 'fs/promises';
import {existsSync} from 'fs';
import {join, dirname} from 'path';
import {fileURLToPath} from 'url';
import {createRequire} from 'module';
import {startStack, stopStack, deploySite} from './harness.js';

const {PNG} = createRequire(import.meta.url)('pngjs');

const HERE = dirname(fileURLToPath(import.meta.url));
const BASELINE_DIR = join(HERE, '__screenshots__', 'editor-visual');
const FAILED_DIR = join(HERE, '__screenshots__', '__failed__');
const UPDATE = Boolean(process.env.FEEZAL_UPDATE_SCREENSHOTS);
const OUT_DIR = process.env.FEEZAL_SCREENSHOT_OUT || '';

/**
 * A pixel counts as changed when any channel differs by more than `channel`
 * (font anti-aliasing differs by a few levels between machines; a moved edge
 * or a changed colour differs by far more). An area fails when more than
 * `ratio` of its pixels changed, with a floor of `minPixels` so a small area
 * is not failed by a handful of pixels. A 1px shift of a single text label
 * already changes a few hundred pixels.
 */
const TOLERANCE = {channel: 40, ratio: 0.0005, minPixels: 40};

/** The editor's minimum width (U100): everything must fit and look right here. */
const VIEWPORT = {width: 1484, height: 900};

const SITE = 'demo';
const el = (attrs, style) =>
    `<feezal-element-basic-number ${attrs} style="position:absolute;${style}"></feezal-element-basic-number>`;
const SITE_HTML =
    '<feezal-site>' +
    '<feezal-view name="Living room" style="width:100%;height:100%;">' +
    el('placeholder="21.5" suffix=" °C"', 'left:48px;top:48px;width:168px;height:72px;font-size:32px;') +
    el('placeholder="48" suffix=" %"', 'left:264px;top:48px;width:168px;height:72px;font-size:32px;') +
    el('placeholder="1013" suffix=" hPa"', 'left:48px;top:168px;width:168px;height:72px;font-size:32px;') +
    '</feezal-view>' +
    '<feezal-view name="Kitchen" style="width:100%;height:100%;"></feezal-view>' +
    '<feezal-view name="Garden" style="width:100%;height:100%;"></feezal-view>' +
    '</feezal-site>';

const EXPORT_REPORT = {
    totalMinified: 480_000,
    totalGzip: 140_000,
    buckets: [
        {name: 'mqtt', minified: 340_000, gzip: 100_000},
        {name: 'feezal core', minified: 60_000, gzip: 18_000},
        {name: 'lit', minified: 40_000, gzip: 12_000},
        {name: '@feezal/feezal-element-basic-number', minified: 40_000, gzip: 10_000},
    ],
};

let stack, page;
// Text rendering follows the machine's font stack (hinting, the system's
// monospace font): the same commit rendered differently in WSL and on
// GitHub's runner. The set therefore runs in ONE environment only — the
// Playwright container that scripts/editor-visual.mjs starts and that CI's
// job uses — and is skipped everywhere else.
const canRun = process.env.FEEZAL_VISUAL === '1';

beforeAll(async () => {
    if (!canRun) return;
    stack = await startStack();
    page = stack.page;
    await deploySite(stack.baseUrl, {name: SITE, html: SITE_HTML});
    await page.setViewportSize(VIEWPORT);
    await page.emulateMedia({reducedMotion: 'reduce'});
    await rm(FAILED_DIR, {recursive: true, force: true});
}, 120_000);

afterAll(async () => { if (stack) await stopStack(stack); });

// ── helpers ─────────────────────────────────────────────────────────────────

/** Load the editor on `site` in the given editor theme, in a known state. */
async function openEditor(mode, site = SITE) {
    await page.goto('about:blank');
    await page.goto(`${stack.baseUrl}/editor/`);
    await page.evaluate(m => {
        localStorage.clear();
        localStorage.setItem('themeMode', m);
        // New-user palette: "Basic" open, the rest collapsed — the first
        // screenful is then independent of the other families.
        localStorage.removeItem('feezal-palette-collapsed');
    }, mode);
    await page.goto(`${stack.baseUrl}/editor/?/${site}/`);
    await page.waitForSelector('feezal-palette .element', {timeout: 60_000});
    await page.evaluate(() => document.fonts.ready);
    // The only text that changes with every release.
    await page.evaluate(() => {
        const v = document.querySelector('feezal-app-editor').shadowRoot.querySelector('#menu-left span');
        if (v) v.textContent = 'v0.0.0';
    });
    await settle();
}

/** Two frames and a beat: Lit has rendered, Shoelace has finished its popups. */
async function settle(ms = 350) {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.waitForTimeout(ms);
}

const number = n => page.locator('feezal-site > feezal-view feezal-element-basic-number').nth(n);
const sidebarButton = title => page.locator(`#menu-right button[title^="${title}"], #menu-right sl-button[title^="${title}"], #menu-right [data-sidebar="${title}"]`).first();

async function openSidebar(title) {
    await sidebarButton(title).click();
    await settle();
}

/** Park the pointer where nothing reacts to it. */
async function parkMouse() {
    await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 3);
}

/** Close whatever is open and deselect. */
async function reset() {
    await page.keyboard.press('Escape');
    await parkMouse();
    await settle(150);
}

async function clipOf(target) {
    if (!target) return undefined;
    if (typeof target === 'object' && 'x' in target) return target;
    const box = await page.locator(target).first().boundingBox();
    if (!box) throw new Error(`nothing to screenshot at ${target}`);
    const x = Math.max(0, Math.floor(box.x));
    const y = Math.max(0, Math.floor(box.y));
    return {
        x, y,
        width: Math.min(VIEWPORT.width - x, Math.ceil(box.width)),
        height: Math.min(VIEWPORT.height - y, Math.ceil(box.height)),
    };
}

function compare(actualBuf, baselineBuf) {
    const a = PNG.sync.read(actualBuf);
    const b = PNG.sync.read(baselineBuf);
    if (a.width !== b.width || a.height !== b.height) {
        return {changed: Infinity, limit: 0, why: `size ${a.width}x${a.height}, baseline ${b.width}x${b.height}`};
    }
    const diff = new PNG({width: a.width, height: a.height});
    let changed = 0;
    for (let i = 0; i < a.data.length; i += 4) {
        const d = Math.max(
            Math.abs(a.data[i] - b.data[i]),
            Math.abs(a.data[i + 1] - b.data[i + 1]),
            Math.abs(a.data[i + 2] - b.data[i + 2]));
        if (d > TOLERANCE.channel) {
            changed++;
            diff.data[i] = 255; diff.data[i + 1] = 0; diff.data[i + 2] = 255; diff.data[i + 3] = 255;
        } else {
            const grey = Math.round((a.data[i] + a.data[i + 1] + a.data[i + 2]) / 3);
            const dim = Math.round(255 - (255 - grey) * 0.25);
            diff.data[i] = dim; diff.data[i + 1] = dim; diff.data[i + 2] = dim; diff.data[i + 3] = 255;
        }
    }
    const limit = Math.max(TOLERANCE.minPixels, Math.round(a.width * a.height * TOLERANCE.ratio));
    return {changed, limit, diff: PNG.sync.write(diff), why: `${changed} pixels changed (limit ${limit})`};
}

/**
 * Screenshot `target` (a selector, a clip rect, or nothing for the viewport)
 * and compare it with the baseline `<name>-<mode>.png`.
 */
async function shot(name, mode, target, {mask = []} = {}) {
    const file = `${name}-${mode}.png`;
    // The footer's "serialized size" follows the serializer, not the look.
    mask = [...mask, 'feezal-footer .seg[title^="Approximate serialized size"]'];
    const buf = await page.screenshot({
        clip: await clipOf(target),
        animations: 'disabled',
        caret: 'hide',
        mask: mask.map(s => page.locator(s)),
        maskColor: '#808080',
    });
    if (OUT_DIR) {
        await mkdir(OUT_DIR, {recursive: true});
        await writeFile(join(OUT_DIR, file), buf);
        return;
    }
    const baseline = join(BASELINE_DIR, file);
    used.add(file);
    if (UPDATE) {
        // Rewrite only what changed: two runs differ by a few bytes of
        // anti-aliasing, and rewriting everything would bury the real change
        // in fifty modified PNGs.
        if (existsSync(baseline)) {
            const same = compare(buf, await readFile(baseline));
            if (same.changed <= same.limit) return;
        }
        await mkdir(BASELINE_DIR, {recursive: true});
        await writeFile(baseline, buf);
        return;
    }
    if (!existsSync(baseline)) {
        throw new Error(`no baseline for ${file} — run "npm run test:visual:update" and commit it`);
    }
    const result = compare(buf, await readFile(baseline));
    if (result.changed > result.limit) {
        await mkdir(FAILED_DIR, {recursive: true});
        await writeFile(join(FAILED_DIR, file), buf);
        if (result.diff) await writeFile(join(FAILED_DIR, file.replace(/\.png$/, '.diff.png')), result.diff);
        expect.fail(`${file}: ${result.why}. Actual and diff are in test-e2e/__screenshots__/__failed__/; ` +
            'if the change is intended, refresh the baselines (see the header of this file).');
    }
}

/** Baselines this run asked for — whatever else is in the folder is stale. */
const used = new Set();

// ── the set ─────────────────────────────────────────────────────────────────

const SIDEBARS = [
    ['layers', 'Layers'],
    ['themes', 'Theme'],
    ['site', 'Site Settings'],
    ['assets', 'Assets'],
    ['packages', 'Packages'],
    ['history', 'Version history'],
    ['editor-settings', 'Editor Settings'],
];

for (const mode of ['light', 'dark']) {
    describe.runIf(canRun)(`editor chrome, ${mode}`, () => {
        beforeAll(async () => { await openEditor(mode); }, 120_000);

        it('overview: an element selected, the inspector open', async () => {
            await number(0).click();
            await parkMouse();
            await settle();
            await shot('overview', mode);
        });

        it('top bar', async () => {
            await shot('topbar', mode, '#menu');
        });

        it('palette', async () => {
            await shot('palette', mode, 'feezal-palette');
        });

        it('palette, filtered', async () => {
            const filter = page.locator('feezal-palette input, feezal-palette sl-input').first();
            await filter.click();
            await page.keyboard.type('switch');
            await settle();
            await parkMouse();
            try {
                await shot('palette-filter', mode, 'feezal-palette');
            } finally {
                await filter.click();
                await page.keyboard.press('Control+A');
                await page.keyboard.press('Delete');
                await settle();
            }
        });

        it('canvas with a selection and the view tabs', async () => {
            await number(0).click();
            await number(1).click({modifiers: ['Control']});
            await parkMouse();
            await settle();
            await shot('canvas-selection', mode, '#container-view');
        });

        it('inspector: attributes', async () => {
            await reset();
            await number(0).click();
            await parkMouse();
            await settle();
            await shot('inspector-attributes', mode, '#sidebar-panels');
        });

        it('inspector: styles', async () => {
            await page.locator('feezal-sidebar-inspector').getByText('Styles', {exact: true}).first().click();
            await parkMouse();
            await settle();
            try {
                await shot('inspector-styles', mode, '#sidebar-panels');
            } finally {
                await page.locator('feezal-sidebar-inspector').getByText('Attributes', {exact: true}).first().click();
            }
        });

        for (const [name, title] of SIDEBARS) {
            it(`sidebar: ${name}`, async () => {
                await openSidebar(title);
                await parkMouse();
                await shot(`sidebar-${name}`, mode, '#sidebar-panels',
                    {mask: name === 'history' ? ['feezal-sidebar-history .entry-time'] : []});
            });
        }

        it('context menu of an element', async () => {
            await openSidebar('Inspector');
            await number(0).click({button: 'right'});
            await settle();
            try { await shot('context-menu', mode, '#container-view'); } finally { await reset(); }
        });

        it('site menu', async () => {
            await page.locator('feezal-site-manager').click();
            await settle();
            try {
                await shot('site-menu', mode, {x: 180, y: 0, width: 420, height: 320});
            } finally {
                await reset();
                await page.mouse.click(VIEWPORT.width / 2, 700);
            }
        });

        it('overflow menu of the top bar', async () => {
            await page.locator('#btn-more').click();
            await settle();
            await shot('more-menu', mode, {x: 640, y: 0, width: 520, height: 180});
        });

        it('dialog: export', async () => {
            if (!await page.locator('.action-menu-item').count()) await page.locator('#btn-more').click();
            // The real report lists the bundle's packages and sizes — it follows
            // every code change. The dialog's look is what is compared.
            await page.route('**/bundle-report', route => route.fulfill({
                contentType: 'application/json',
                body: JSON.stringify(EXPORT_REPORT),
            }));
            await page.locator('.action-menu-item').first().click();
            await page.waitForSelector('feezal-export-dialog sl-dialog[open]');
            await page.waitForSelector('feezal-export-dialog .totals');
            await settle(500);
            try {
                await shot('dialog-export', mode);
            } finally {
                await page.unroute('**/bundle-report');
                await reset();
                await settle(400);
            }
        });

        it('dialog: generate', async () => {
            await page.locator('.generate-btn').click();
            await page.waitForSelector('feezal-generate-dialog sl-dialog[open]');
            await settle(500);
            try { await shot('dialog-generate', mode); } finally { await reset(); await settle(400); }
        });

        it('dialog: keyboard shortcuts', async () => {
            await page.locator('#btn-more').click();
            await page.locator('.action-menu-item', {hasText: 'Keyboard shortcuts'}).click();
            await settle(500);
            try { await shot('dialog-shortcuts', mode); } finally { await reset(); await settle(400); }
        });

        it('button states: hover and focus in the top bar', async () => {
            await page.locator('#toolbar [title^="Paste"]').hover();
            await settle();
            try {
                await shot('state-topbar-hover', mode, '#menu');
            } finally {
                await parkMouse();
            }
            // Keyboard focus: tab away from the button and back onto it.
            await page.locator('#toolbar [title^="Paste"]').focus();
            await page.keyboard.press('Tab');
            await page.keyboard.press('Shift+Tab');
            await settle();
            try {
                await shot('state-topbar-focus', mode, '#menu');
            } finally {
                await page.evaluate(() => {
                    let a = document.activeElement;
                    while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
                    a?.blur?.();
                });
                await reset();
            }
        });

        it('palette item under the pointer', async () => {
            await page.locator('feezal-palette .element').nth(2).hover();
            await settle();
            await shot('state-palette-hover', mode, {x: 0, y: 82, width: 176, height: 200});
            await parkMouse();
        });

        it('canvas element under the pointer', async () => {
            await reset();
            await number(0).click();
            await number(2).hover();
            await settle();
            try {
                await shot('state-canvas-hover', mode, {x: 176, y: 82, width: 480, height: 280});
            } finally {
                await parkMouse();
            }
        });

        it('empty view', async () => {
            await page.locator('.ftab.view[data-view="Kitchen"]').click();
            await parkMouse();
            await settle();
            await shot('empty-view', mode, '#container-view');
        });

        it('empty view in the layers sidebar', async () => {
            await openSidebar('Layers');
            await parkMouse();
            try { await shot('empty-layers', mode, '#sidebar-panels'); } finally { await openSidebar('Inspector'); }
        });

        it('first run: a site that has nothing yet', async () => {
            await openEditor(mode, 'first-run');
            await parkMouse();
            await shot('first-run', mode);
        });

        it('first run: the layers sidebar of a site without elements', async () => {
            await openSidebar('Layers');
            await parkMouse();
            try { await shot('first-run-layers', mode, '#sidebar-panels'); } finally { await openSidebar('Inspector'); }
        });

        it('first run: the version history of a site that was never deployed', async () => {
            await openSidebar('Version history');
            await page.waitForSelector('feezal-sidebar-history .fz-empty');
            await parkMouse();
            try { await shot('first-run-history', mode, '#sidebar-panels'); } finally { await openSidebar('Inspector'); }
        });

        it('empty view, with a broker connected', async () => {
            // The stack has no broker (and a real one would turn the status
            // dots of every later picture green): the bridge status is served.
            // The real thing is tested in editor-empty-state.test.js.
            await page.route('**/api/bridge/status', route => route.fulfill({
                contentType: 'application/json',
                body: JSON.stringify({connected: true, uri: 'mqtt://broker.example:1883', lastError: null}),
            }));
            try {
                await openEditor(mode);
                await page.locator('.ftab.view[data-view="Kitchen"]').click();
                await page.waitForFunction(() => {
                    const app = document.querySelector('feezal-app-editor');
                    return app._bridge?.connected && app.shadowRoot.querySelector('#empty-view') &&
                        !app.shadowRoot.querySelector('.empty-connect');
                }, null, {timeout: 30_000});
                await parkMouse();
                await settle();
                await shot('empty-view-connected', mode, '#container-view');
            } finally {
                await page.unroute('**/api/bridge/status');
            }
        });
    });
}

describe.runIf(canRun && !OUT_DIR)('editor chrome, the baseline folder', () => {
    it('holds no picture that no test asks for', async () => {
        // Only meaningful after a full run (a filtered one asks for few).
        if (used.size < 40) return;
        const stale = (await readdir(BASELINE_DIR)).filter(f => f.endsWith('.png') && !used.has(f));
        if (UPDATE) {
            for (const f of stale) await rm(join(BASELINE_DIR, f));
            return;
        }
        expect(stale, 'delete these, or run "npm run test:visual:update"').toEqual([]);
    });
});
