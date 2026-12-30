#!/usr/bin/env node
// Turns the showcase house (make-house.mjs) into the GLB of the house site, with feezal's own importer: it opens
// the editor of a running feezal, hands the .sh3d to the 3D house element's inspector — the same code path as
// "Import" in the editor — and saves the stored asset as sites/house/assets/house-3d/house.glb.
//
// Usage: FEEZAL_URL=http://localhost:3000 node import-house.mjs
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {houseFile} from './make-house.mjs';

const base = (process.env.FEEZAL_URL || 'http://localhost:3000').replace(/\/$/, '');
const site = 'house';
const target = fileURLToPath(new URL('../sites/house/assets/house-3d/house.glb', import.meta.url));

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`${base}/editor/`, {waitUntil: 'networkidle'});
await page.waitForFunction(() => customElements.get('feezal-element-basic-house-3d-inspector'));
const {src, report} = await page.evaluate(async ({site, bytes}) => {
    const file = new File([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], 'showcase-house.sh3d', {type: 'application/octet-stream'});
    const inspector = document.createElement('feezal-element-basic-house-3d-inspector');
    inspector._site = () => site; // the editor may have another site open
    const stored = new Promise(resolve => inspector.addEventListener('feezal-attribute-changed', e => e.detail.name === 'src' && resolve(e.detail.value)));
    document.body.append(inspector);
    await inspector._importFile(file);
    if (inspector._error) throw new Error(inspector._error);
    return {src: await stored, report: inspector._report};
}, {site, bytes: Buffer.from(houseFile()).toString('base64')});

const res = await fetch(base + src);
if (!res.ok) throw new Error(`${src}: ${res.status}`);
writeFileSync(target, Buffer.from(await res.arrayBuffer()));
// the importer stores every import under a new name; the copy on the server is not needed any more
await fetch(`${base}/api/assets/${site}?path=${encodeURIComponent(src.split(`/assets/${site}/`)[1])}`, {method: 'DELETE'});
await browser.close();

console.log(`${target}: ${report.stats.bytes} bytes, ${report.stats.triangles} triangles, ${report.counts.rooms} rooms, ${report.counts.lights} lamps`);
if (report.problems?.length) console.log('problems:', JSON.stringify(report.problems, null, 1));
