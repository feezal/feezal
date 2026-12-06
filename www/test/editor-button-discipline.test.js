/**
 * U117 — one button style across the editor.
 *
 * The editor had 169 native `<button>`s in about 80 hand-styled classes next
 * to 146 `sl-button`s; the top bar's, a sidebar's and a dialog's buttons were
 * three different things. `src/feezal-editor-buttons.js` is now the one
 * definition, and this test keeps a new button from growing its own look:
 *
 *  - every native `<button>` of an editor component carries `fz-btn` (the
 *    shared style) or `fz-plain` (the explicit opt-out for a button that is a
 *    card, a tile, a row or a tab to the eye);
 *  - an icon-only button always has a `title` (its only explanation);
 *  - a component that renders buttons composes the shared sheet, so native
 *    and Shoelace buttons draw from the same tokens;
 *  - no component styles the bare `button` element, and none re-styles
 *    `fz-btn` or an `sl-button`'s base part — a component may say where a
 *    button sits, never what it looks like.
 *
 * Viewer modules are exempt: they must not use the editor's tokens (see
 * editor-token-discipline.test.js).
 */
import {describe, it, expect} from 'vitest';
import {readFileSync, readdirSync} from 'fs';
import {fileURLToPath} from 'url';
import {dirname, join} from 'path';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = f => readFileSync(join(srcDir, f), 'utf8');
const SHEET = 'feezal-editor-buttons.js';

function viewerModules() {
    const seen = new Set();
    const todo = ['viewer-main.js'];
    while (todo.length) {
        const f = todo.pop();
        if (seen.has(f)) continue;
        let src;
        try { src = read(f); } catch { continue; }
        seen.add(f);
        const re = /(?:import|export)\s[^'"]*?['"]\.\/([^'"/]+)['"]|import\(\s*['"]\.\/([^'"/]+)['"]/g;
        for (const m of src.matchAll(re)) todo.push(m[1] || m[2]);
    }
    return seen;
}

const VIEWER = viewerModules();
const EDITOR_FILES = readdirSync(srcDir)
    .filter(f => f.endsWith('.js') && !VIEWER.has(f) && f !== SHEET)
    .sort();

/** The opening tags of every native <button> in a source, `${…}` and all. */
function buttonTags(src) {
    const tags = [];
    let i = 0;
    for (;;) {
        const start = src.indexOf('<button', i);
        if (start < 0) break;
        if (/[\w-]/.test(src[start + 7] || '')) { i = start + 7; continue; }
        let k = start;
        let depth = 0;
        for (; k < src.length; k++) {
            if (src.startsWith('${', k)) { depth++; k++; continue; }
            if (depth > 0 && src[k] === '{') depth++;
            else if (depth > 0 && src[k] === '}') depth--;
            else if (depth === 0 && src[k] === '>') break;
        }
        tags.push(src.slice(start, k + 1));
        i = k + 1;
    }
    return tags;
}

const classOf = tag => (tag.match(/\bclass="([^"]*)"/) || [, ''])[1];
const staticClasses = tag => classOf(tag).replace(/\$\{[\s\S]*?\}/g, ' ').split(/\s+/).filter(Boolean);
const brief = tag => tag.replace(/\s+/g, ' ').slice(0, 90);

/** The stylesheets of a file: css`…` literals and <style> blocks. */
function stylesheets(src) {
    return [...src.matchAll(/\bcss`((?:[^`\\]|\\.)*)`|<style>([\s\S]*?)<\/style>/g)].map(m => m[1] || m[2] || '');
}
function selectors(css) {
    return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{[^{}]*\}/g)].map(m => m[1].trim());
}

describe('U117 — native buttons use the shared style', () => {
    it('finds the buttons it is meant to guard', () => {
        const total = EDITOR_FILES.reduce((n, f) => n + buttonTags(read(f)).length, 0);
        expect(total).toBeGreaterThan(120);
    });

    it('every <button> is fz-btn or fz-plain', () => {
        const offenders = [];
        for (const f of EDITOR_FILES) {
            for (const tag of buttonTags(read(f))) {
                const cls = staticClasses(tag);
                if (!cls.includes('fz-btn') && !cls.includes('fz-plain')) offenders.push(`${f}: ${brief(tag)}`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('an icon-only button has a title', () => {
        const offenders = [];
        for (const f of EDITOR_FILES) {
            for (const tag of buttonTags(read(f))) {
                const cls = staticClasses(tag);
                if (cls.includes('fz-btn') && cls.includes('icon') && !/\btitle=/.test(tag)) offenders.push(`${f}: ${brief(tag)}`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('only the variants and modifiers the sheet defines are combined with fz-btn', () => {
        const sheet = read(SHEET);
        for (const word of ['primary', 'danger', 'text', 'icon', 'small', 'on', 'loading', 'block', 'pill']) {
            expect(sheet, word).toMatch(new RegExp(`\\.fz-btn(\\.[a-z]+)*\\.${word}\\b`));
        }
    });
});

describe('U117 — a component that renders buttons composes the sheet', () => {
    it('every stylesheet of such a file starts with feezalButtons or feezalDialogChrome', () => {
        const offenders = [];
        for (const f of EDITOR_FILES) {
            const src = read(f);
            if (!/<button\b|<sl-button\b/.test(src)) continue;
            if (!/feezalButtons|feezalDialogChrome/.test(src)) { offenders.push(`${f}: does not import the sheet`); continue; }
            for (const m of src.matchAll(/static styles = (\S+)|static get styles\(\) \{\s*return (\S+)/g)) {
                const head = m[1] || m[2];
                if (!/^\[feezal(Buttons|DialogChrome),/.test(head)) offenders.push(`${f}: static styles = ${head}…`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('the dialog chrome contains the button sheet', () => {
        expect(read('feezal-editor-chrome.js')).toContain('${feezalButtons}');
    });
});

describe('U117 — no component gives a button its own look', () => {
    it('no stylesheet selects the bare button element', () => {
        const offenders = [];
        for (const f of EDITOR_FILES) {
            for (const css of stylesheets(read(f))) {
                for (const sel of selectors(css)) {
                    if (/(^|[\s>+~,(])button(?![\w-])/.test(sel)) offenders.push(`${f}: ${sel.slice(0, 80)}`);
                }
            }
        }
        expect(offenders).toEqual([]);
    });

    it('no stylesheet outside the sheet re-styles fz-btn or an sl-button base', () => {
        const offenders = [];
        for (const f of EDITOR_FILES) {
            if (f === 'feezal-editor-chrome.js') continue;
            for (const css of stylesheets(read(f))) {
                for (const sel of selectors(css)) {
                    // `.x .fz-btn { flex: 1 }` (where it sits) is fine; states and parts are the look.
                    if (/\.fz-btn\s*:(hover|active|focus|disabled)|\.fz-btn\.(primary|danger|text|icon|on)\b|sl-button[^,{]*::part\(base\)/.test(sel)) {
                        offenders.push(`${f}: ${sel.slice(0, 80)}`);
                    }
                }
            }
        }
        expect(offenders).toEqual([]);
    });
});
