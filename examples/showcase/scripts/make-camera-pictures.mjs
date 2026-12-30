#!/usr/bin/env node
// Makes the pictures the camera elements of the showcase show: three views of the showcase house's own garden —
// front door, terrace, drive — taken from the 3D house element of a running feezal, with its camera put where a
// surveillance camera would hang, and finished the way such a camera's picture looks: wide angle, a little noise,
// a vignette. No photograph, no real place.
//
// Usage: FEEZAL_URL=http://localhost:3000 MQTT_URL=mqtt://localhost:1883 node make-camera-pictures.mjs
//   (writes ../global/assets/showcase/cameras/*.jpg)
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';
import {startPublisher, openPage, GL_ARGS} from './screenshots.mjs';

const base = (process.env.FEEZAL_URL || 'http://localhost:3000').replace(/\/$/, '');
const outDir = fileURLToPath(new URL('../global/assets/showcase/cameras/', import.meta.url));
const SIZE = [1280, 720];
// where each camera hangs and what it looks at, in metres: x to the east, y up, z to the south
const CAMERAS = {
    'front-door': {position: [1.4, 2.6, 8.2], target: [2.3, 0.2, 13.4], fov: 74},
    'terrace': {position: [0.2, 2.8, 8.25], target: [3.9, 0.2, 10.4], fov: 76},
    'driveway': {position: [10.25, 3.0, 5.9], target: [12.3, 0.5, 9.6], fov: 72},
};

const publisher = await startPublisher();
process.on('exit', () => publisher.kill());
const browser = await chromium.launch({args: GL_ARGS});
const page = await openPage(browser, {size: SIZE, scheme: 'dark', scale: 1});
await page.goto(`${base}/viewer/house/#/House`, {waitUntil: 'load'});
const house = page.locator('feezal-view[name="House"] feezal-element-basic-house-3d');
await page.waitForFunction(() => document.querySelector('feezal-view[name="House"] feezal-element-basic-house-3d')?._view?.info, null, {timeout: 60000});
await sleep(6000);
// only the picture: a sky behind the garden, none of the element's buttons
await page.addStyleTag({content: 'feezal-view[name="House"] > feezal-element-basic-template { background: linear-gradient(#8fa6c4 0%, #c5cbd3 30%, #edd3ac 46%, #b9b39a 47%, #8d9470 100%) !important; }'});
await house.evaluate(el => {
    const style = document.createElement('style');
    style.textContent = 'nav, button, .summary, .settings, .menu { visibility: hidden !important; }';
    el.shadowRoot.append(style);
});

const finisher = await browser.newPage({viewport: {width: SIZE[0], height: SIZE[1]}});
for (const [name, view] of Object.entries(CAMERAS)) {
    await house.evaluate((el, v) => {
        // the element has no attribute for a camera this close to the wall; its own view code places it
        el._view.camera.near = 0.05;
        el._view._jumpTo(v);
        el._view.requestRender();
    }, view);
    await sleep(2500);
    const png = await page.screenshot();
    const url = await finisher.evaluate(async ({png, w, h, seed}) => {
        const img = new Image();
        img.src = `data:image/png;base64,${png}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d');
        g.filter = 'saturate(0.8) contrast(1.05) blur(0.5px)';
        g.drawImage(img, 0, 0);
        g.filter = 'none';
        const v = g.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.72);
        v.addColorStop(0, '#0000');
        v.addColorStop(1, '#0009');
        g.fillStyle = v;
        g.fillRect(0, 0, w, h);
        const data = g.getImageData(0, 0, w, h);
        const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
        for (let i = 0; i < data.data.length; i += 4) {
            const n = (rnd() - 0.5) * 14;
            data.data[i] += n; data.data[i + 1] += n; data.data[i + 2] += n;
        }
        g.putImageData(data, 0, 0);
        return c.toDataURL('image/jpeg', 0.8);
    }, {png: png.toString('base64'), w: SIZE[0], h: SIZE[1], seed: name.length * 977});
    writeFileSync(`${outDir}${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
    console.log(`${outDir}${name}.jpg`);
}
await browser.close();
publisher.kill();
