#!/usr/bin/env node
// Records the looping animation of the 3D house for SHOWCASE.md: the whole house, the roof and the upper storey
// lifting away, a turn of the camera, a tap into the living room, a lamp, the TV, the terrace door and a shutter
// driven over MQTT, and back.
//
// Software WebGL is slow, so nothing is recorded in real time: the page's clock is under control (Playwright's
// clock), every frame is 40 ms of page time, however long it takes to draw. The element is driven the way a user
// and a broker drive it — clicks on the storey bar, a tap on a room, a drag, MQTT messages.
//
// Usage: FEEZAL_URL=http://localhost:3000 MQTT_URL=mqtt://localhost:1883 node house-animation.mjs [frames-dir]
// Then put the frames together with ffmpeg (see the README).
import {mkdirSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import mqtt from 'mqtt';
import {chromium} from 'playwright';
import {startPublisher, openPage, GL_ARGS} from './screenshots.mjs';

const base = (process.env.FEEZAL_URL || 'http://localhost:3000').replace(/\/$/, '');
const mqttUrl = process.env.MQTT_URL || 'mqtt://localhost:1883';
const dir = process.argv[2] || 'out/house-frames';
const SIZE = [960, 600], FRAME_MS = 40;
// shortly before sunset: warm light outside, and the lamps already count
const AT = '2026-10-14T17:50', MOMENT = `${AT}:00+01:00`;

rmSync(dir, {recursive: true, force: true});
mkdirSync(dir, {recursive: true});

const publisher = await startPublisher(null, AT);
process.on('exit', () => publisher.kill());
const client = await mqtt.connectAsync(mqttUrl);
const send = (item, payload) => client.publishAsync(`home/set/${item}`, String(payload));
// the start of the loop: the ceiling lamp and the TV off, the terrace door shut, the blind up
const reset = () => Promise.all([send('living/ceiling', 'off'), send('living/tv', 'off'), send('living/terrace-door', 'closed'), send('living/blind/position', 100)]);
await reset();

const browser = await chromium.launch({args: GL_ARGS});
const page = await openPage(browser, {size: SIZE, scheme: 'dark', scale: 1, moment: MOMENT});
await page.goto(`${base}/viewer/house/#/House`, {waitUntil: 'load'});
await page.waitForFunction(() => document.querySelector('feezal-view[name="House"] feezal-element-basic-house-3d')?._view?.info, null, {timeout: 60000});
await sleep(6000); // the model, its textures, the first states
await page.clock.pauseAt(new Date(new Date(MOMENT).getTime() + 60e3)); // from here on the page's time moves only frame by frame
await page.clock.runFor(2000); // the pause jumps the clock ahead; let what that woke up settle

const house = page.locator('feezal-view[name="House"] feezal-element-basic-house-3d');
const bar = name => house.locator('button', {hasText: name}).first();
/** Where a point of the model is on the screen. */
const screen = point => house.evaluate((el, p) => el._view.screenPoint(p), point);

let n = 0;
async function frames(count) {
    for (let i = 0; i < count; i++) {
        await page.clock.runFor(FRAME_MS);
        await page.screenshot({path: join(dir, `${String(n++).padStart(4, '0')}.png`)});
    }
}
/** A message needs real time to travel; the page's time stands still meanwhile. */
const arrive = () => sleep(700);

await frames(32); // the whole house, the roof on
await bar('Upper floor').click();
await frames(50); // the roof lifts away, the camera swings above the upper floor
await bar('Ground floor').click();
await frames(46); // the upper storey lifts away
const [cx, cy] = [SIZE[0] * 0.5, SIZE[1] * 0.6];
await page.mouse.move(cx, cy);
await page.mouse.down();
for (let i = 1; i <= 52; i++) { // a slow turn with the mouse
    const t = i / 52, ease = t * t * (3 - 2 * t);
    await page.mouse.move(cx - 190 * ease, cy - 46 * ease);
    await frames(1);
}
await page.mouse.up();
await frames(12);
await page.mouse.click(...await screen([1.7, 0.1, 3.9])); // a tap on the living room's floor
await frames(48); // into the room: its walls are cut low, the others dim, its devices open as cards
await send('living/ceiling', 'on');
await arrive();
await frames(30);
await send('living/tv', 'on');
await send('living/terrace-door', 'open');
await arrive();
await frames(34);
await send('living/blind/position', 30);
await arrive();
await frames(32);
await page.keyboard.press('Escape'); // the cards close, the view is the storey again
await frames(34);
await page.mouse.move(cx, cy);
await page.mouse.down();
for (let i = 1; i <= 40; i++) { // lower the camera, so that the upper storey comes back seen from the side
    const t = i / 40, ease = t * t * (3 - 2 * t);
    await page.mouse.move(cx, cy - 78 * ease);
    await frames(1);
}
await page.mouse.up();
await frames(8);
await bar('House').click();
await frames(50); // the upper storey and the roof come down again
await reset();
await arrive();
await frames(30);

console.log(`${n} frames in ${dir}`);
await browser.close();
await client.endAsync();
publisher.kill();
