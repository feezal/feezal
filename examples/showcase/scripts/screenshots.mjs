#!/usr/bin/env node
// Takes the pictures of SHOWCASE.md from the example sites of a running feezal.
//
// For every picture it starts the publisher at the same moment of the invented day (so clocks, curves and lamps
// agree between the pictures), opens the site in a headless Chromium whose clock shows that moment, waits for the
// page to settle and writes docs/showcase/<name>.webp at twice the CSS resolution.
//
// Usage: FEEZAL_URL=http://localhost:3000 MQTT_URL=mqtt://localhost:1883 node screenshots.mjs [name …]
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';
import sharp from 'sharp';

const base = (process.env.FEEZAL_URL || 'http://localhost:3000').replace(/\/$/, '');
const mqttUrl = process.env.MQTT_URL || 'mqtt://localhost:1883';
const outDir = fileURLToPath(new URL('../../../docs/showcase/', import.meta.url));
const publisher = fileURLToPath(new URL('./publish.mjs', import.meta.url));

// the moment of the pictures: an October evening shortly before sunset, in the time zone of the house's place
export const TIME_ZONE = 'Europe/London';
export const MOMENT = '2026-10-14T17:48:00+01:00';
const LOCAL = MOMENT.slice(0, 16);
export const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const SHOTS = {
    // a little after sunset, so that the lamps and the terrace count
    'house': {site: 'house', size: [1280, 800], scheme: 'dark', wait: 9000, at: '2026-10-14T18:12'},
    'control-room': {site: 'control-room', size: [1920, 1080], scheme: 'dark', wait: 6000},
    'metro': {site: 'metro', size: [1366, 768], scheme: 'dark', wait: 5000},
    // buffers what arrives (sparkline, console): the home's clock runs up to the moment, 20 times faster
    'gallery': {site: 'gallery', size: [1600, 1000], scheme: 'light', wait: 24000, run: {from: '2026-10-14T17:40', speed: 20}},
    'app-desktop': {site: 'home-app', size: [1280, 800], scheme: 'light', wait: 6000, part: true},
    'app-phone': {site: 'home-app', size: [390, 844], scheme: 'light', wait: 6000, part: true, mobile: true},
};

/** Start the publisher, frozen at the moment (or `at`) or running towards it; resolves once it has published. */
export function startPublisher(run, at = LOCAL) {
    const args = run ? ['--at', run.from, '--speed', String(run.speed), '--interval', '0.5'] : ['--at', at];
    const child = spawn(process.execPath, [publisher, '--url', mqttUrl, ...args], {env: {...process.env, TZ: TIME_ZONE}, stdio: ['ignore', 'pipe', 'inherit']});
    return new Promise((resolve, reject) => {
        child.on('error', reject);
        child.stdout.on('data', data => String(data).includes('topics published') && resolve(child));
    });
}

export async function openPage(browser, {size, scheme = 'dark', mobile = false, scale = 2, moment = MOMENT}) {
    const context = await browser.newContext({
        viewport: {width: size[0], height: size[1]}, deviceScaleFactor: scale, colorScheme: scheme, timezoneId: TIME_ZONE, locale: 'en-GB',
        ...(mobile ? {isMobile: true, hasTouch: true} : {}),
    });
    const page = await context.newPage();
    await page.clock.install({time: new Date(moment)});
    page.on('pageerror', err => console.warn(`  page error: ${String(err).slice(0, 200)}`));
    return page;
}

async function shoot(browser, name) {
    const shot = SHOTS[name];
    const child = await startPublisher(shot.run, shot.at);
    try {
        const page = await openPage(browser, {...shot, moment: shot.at ? `${shot.at}:00+01:00` : MOMENT});
        await page.goto(`${base}/viewer/${shot.site}/`, {waitUntil: 'load'});
        await sleep(shot.wait);
        const png = await page.screenshot();
        await page.context().close();
        return png;
    } finally {
        child.kill();
    }
}

/** The app site on a desktop and on a phone, side by side: the same site, laid out by the app shell. */
async function composeApp(browser, desktop, phone) {
    const page = await browser.newPage({viewport: {width: 1880, height: 1000}, deviceScaleFactor: 2});
    const url = png => `data:image/png;base64,${png.toString('base64')}`;
    await page.setContent(`<!doctype html><style>
        body { margin: 0; width: 1880px; height: 1000px; background: linear-gradient(135deg, #e8edf6 0%, #dfe5f1 50%, #e9e4f0 100%); font-family: system-ui, sans-serif; position: relative; overflow: hidden; }
        .desktop { position: absolute; left: 56px; top: 78px; width: 1280px; border-radius: 12px; overflow: hidden; background: #f4f5f7; box-shadow: 0 30px 80px rgba(30, 40, 70, 0.28), 0 4px 14px rgba(30, 40, 70, 0.18); }
        .bar { height: 34px; display: flex; align-items: center; gap: 8px; padding: 0 14px; background: #e9ebef; }
        .bar i { width: 11px; height: 11px; border-radius: 50%; background: #c9cdd6; }
        .bar span { margin-left: 16px; flex: 0 0 420px; height: 20px; border-radius: 10px; background: #f8f9fb; }
        .desktop img { display: block; width: 1280px; height: 800px; }
        .phone { position: absolute; right: 56px; top: 44px; width: 390px; padding: 14px; border-radius: 54px; background: #16181d; box-shadow: 0 30px 80px rgba(30, 40, 70, 0.4), 0 4px 14px rgba(30, 40, 70, 0.25); }
        .phone img { display: block; width: 390px; height: 844px; border-radius: 40px; }
    </style>
    <div class="desktop"><div class="bar"><i></i><i></i><i></i><span></span></div><img src="${url(desktop)}"></div>
    <div class="phone"><img src="${url(phone)}"></div>`);
    await page.waitForFunction(() => [...document.images].every(i => i.complete));
    const png = await page.screenshot();
    await page.close();
    return png;
}

const save = async (name, png) => {
    const file = `${outDir}${name}.webp`;
    const info = await sharp(png).webp({quality: 84, effort: 6}).toFile(file);
    console.log(`${file}  ${info.width}×${info.height}  ${Math.round(info.size / 1024)} kB`);
};

if (import.meta.url === `file://${process.argv[1]}`) {
    mkdirSync(outDir, {recursive: true});
    const wanted = process.argv.slice(2);
    const want = name => !wanted.length || wanted.includes(name);
    const browser = await chromium.launch({args: GL_ARGS});
    for (const name of Object.keys(SHOTS).filter(n => !SHOTS[n].part && want(n))) {
        console.log(name);
        await save(name, await shoot(browser, name));
    }
    if (want('app')) {
        console.log('app');
        await save('app', await composeApp(browser, await shoot(browser, 'app-desktop'), await shoot(browser, 'app-phone')));
    }
    await browser.close();
}
