#!/usr/bin/env node
/**
 * Run the editor's visual regression set (test-e2e/editor-visual.test.js) in
 * the Playwright container.
 *
 * Why a container: the pictures contain text, and text rendering follows the
 * machine's font stack. The same commit differed between a developer's WSL
 * and GitHub's runner in every area that holds a glyph. In the container the
 * fonts, fontconfig and the browser build are the same everywhere, so a
 * baseline made on one machine holds on every other — and in CI, whose job
 * uses the same image.
 *
 *   npm run build                      the set screenshots dist/, not src/
 *   npm run test:visual                compare with the committed baselines
 *   npm run test:visual:update         rewrite the baselines that changed
 *   npm run test:visual -- --out DIR   only take the pictures, into DIR
 *
 * The image tag is the installed playwright-core's version, so the browser in
 * the image is the one the tests ask for. Needs Docker.
 */
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdirSync} from 'node:fs';

const wwwDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(wwwDir, '..');
const {version} = createRequire(import.meta.url)('playwright-core/package.json');
export const IMAGE = `mcr.microsoft.com/playwright:v${version}-noble`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const update = args.includes('--update');
    const outAt = args.indexOf('--out');
    const out = outAt >= 0 ? resolve(args[outAt + 1] || '') : '';

    const docker = ['run', '--rm', '--ipc=host', '-v', `${repoDir}:/work`, '-w', '/work/www',
        '-e', 'FEEZAL_VISUAL=1', '-e', 'HOME=/tmp'];
    // Files the run writes (baselines, failed pictures) belong to the caller, not to root.
    if (typeof process.getuid === 'function') docker.push('-u', `${process.getuid()}:${process.getgid()}`);
    if (update) docker.push('-e', 'FEEZAL_UPDATE_SCREENSHOTS=1');
    if (out) {
        mkdirSync(out, {recursive: true});
        docker.push('-v', `${out}:/out`, '-e', 'FEEZAL_SCREENSHOT_OUT=/out');
    }
    docker.push(IMAGE, 'npx', 'vitest', 'run', '--config', 'vitest.e2e.config.mjs', 'editor-visual');

    const result = spawnSync('docker', docker, {stdio: 'inherit'});
    if (result.error) {
        console.error(`could not start docker (${result.error.message}) — the visual set needs it, see docs/development.md`);
        process.exit(1);
    }
    process.exit(result.status ?? 1);
}
