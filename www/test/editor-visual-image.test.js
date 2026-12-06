/**
 * The editor's visual regression set runs in the Playwright container, locally
 * (scripts/editor-visual.mjs derives the tag from the installed playwright-core)
 * and in CI (the tag is written into the workflow). The baselines hold only
 * while both are the SAME image — and the image's browser is the one
 * playwright-core asks for. This fails when a Playwright upgrade leaves the
 * workflow behind.
 */
import {describe, it, expect} from 'vitest';
import {readFileSync} from 'fs';
import {fileURLToPath} from 'url';
import {dirname, join} from 'path';
import {createRequire} from 'module';

const wwwDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const {version} = createRequire(import.meta.url)('playwright-core/package.json');

describe('editor visual regression — one image, locally and in CI', () => {
    it('the CI job uses the image of the installed playwright-core', () => {
        const workflow = readFileSync(join(wwwDir, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
        const images = [...workflow.matchAll(/image:\s*(mcr\.microsoft\.com\/playwright:\S+)/g)].map(m => m[1]);
        expect(images).toEqual([`mcr.microsoft.com/playwright:v${version}-noble`]);
    });

    it('the local runner derives the same tag and switches the set on', () => {
        const script = readFileSync(join(wwwDir, 'scripts', 'editor-visual.mjs'), 'utf8');
        expect(script).toContain('`mcr.microsoft.com/playwright:v${version}-noble`');
        expect(script).toContain('FEEZAL_VISUAL=1');
    });

    it('the set runs nowhere else', () => {
        const test = readFileSync(join(wwwDir, 'test-e2e', 'editor-visual.test.js'), 'utf8');
        expect(test).toContain("const canRun = process.env.FEEZAL_VISUAL === '1';");
    });
});
