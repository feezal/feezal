/**
 * Regenerates server/test/fixtures/ai/catalogue.json: the element catalogue
 * exactly as the editor sends it to the assistant, taken from the running
 * editor (the built front-end must exist: `npm run build`).
 *
 * The server's assistant tests work from this snapshot. It holds a selection
 * of elements — the families the tests and the worked examples use — so it
 * stays reviewable; one element per line, so a diff shows which one changed.
 * Run it after changing an element's descriptor when a server test needs the
 * new text:
 *
 *     node scripts/ai-catalogue-fixture.mjs
 */
import {writeFile, mkdir} from 'node:fs/promises';
import {join, dirname} from 'node:path';
import {startStack, stopStack, deploySite, repoRoot} from '../test-e2e/harness.js';

const OUT = join(repoRoot, 'server', 'test', 'fixtures', 'ai', 'catalogue.json');
const KEEP = [
    /^feezal-element-(basic|glass|layout|system)-/,
    /^feezal-element-circle-(light|climate|switch|value|cover)$/,
    /^feezal-element-metro-(light|value|switch|button)$/,
    /^feezal-element-material-(clock|gauge|switch|badge|button|slider)$/,
    /^feezal-element-eink-(value|light)$/,
    /^feezal-element-paper-card$/,
    /^feezal-element-hud-/,
];

const stack = await startStack();
try {
    await deploySite(stack.baseUrl, {name: 'catalogue',
        html: '<feezal-site><feezal-view name="main" style="width:100%;height:100%;"></feezal-view></feezal-site>'});
    await stack.page.goto(`${stack.baseUrl}/editor/?/catalogue/`);
    await stack.page.waitForSelector('feezal-palette .element', {timeout: 60_000});
    await stack.page.waitForFunction(() => customElements.get('feezal-ai-chat'), null, {timeout: 60_000});
    const all = await stack.page.evaluate(() => customElements.get('feezal-ai-chat').catalogue());
    const kept = all.filter(e => KEEP.some(re => re.test(e.tag)));
    await mkdir(dirname(OUT), {recursive: true});
    await writeFile(OUT, '[\n' + kept.map(e => JSON.stringify(e)).join(',\n') + '\n]\n');
    console.log(`${kept.length} of ${all.length} elements → ${OUT}`);
} finally {
    await stopStack(stack);
}
