/**
 * U116 — the editor's design tokens stay the one place where the chrome's
 * spacing, radii and type sizes are defined, and stay out of dashboards.
 *
 * Three guards:
 *
 *  1. SEPARATION. `--fz-ed-*` is editor chrome. Nothing under packages/ and no
 *     module the viewer bundle loads may mention it, and the token file must
 *     not define a Shoelace or a theme variable — either would make an element
 *     look different on the editor's canvas than in the viewer.
 *  2. INTEGRITY. Every token a component uses is defined in the token file,
 *     is used without a fallback (a fallback is a second definition), and the
 *     component imports the file (directly, or through the shared chrome /
 *     button sheets).
 *  3. RATCHET. Literal px values for padding / margin / gap / border-radius /
 *     font-size in a component's stylesheet (`css\`…\`` and `<style>` blocks)
 *     are counted per file. A file not listed in LEGACY_LITERALS must have
 *     none; a listed file may not exceed its number — and when it gets below,
 *     the number has to be lowered here, so the list only ever shrinks.
 *     Inline `style="…"` attributes are not counted.
 *
 * LEGACY_LITERALS is empty since every panel was moved onto the scale (the
 * off-scale 6px and 10px rounded up to 8 and 12, the rest to the nearest
 * step). It stays as the place where a file would have to be listed, with a
 * number that may only go down — there should be no reason to.
 */
import {describe, it, expect} from 'vitest';
import {readFileSync, readdirSync, statSync} from 'fs';
import {fileURLToPath} from 'url';
import {dirname, join} from 'path';
import {EDITOR_TOKENS_CSS, SPACE, RADIUS, FONT, ICON} from '../src/feezal-editor-tokens.js';

const wwwDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(wwwDir, 'src');
const read = f => readFileSync(join(srcDir, f), 'utf8');
const TOKEN_FILE = 'feezal-editor-tokens.js';

/** Modules the viewer bundle loads, followed from its entry point. */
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
    .filter(f => f.endsWith('.js') && !VIEWER.has(f) && f !== TOKEN_FILE)
    .sort();

const SIZED = /^((padding|margin)(-(top|right|bottom|left|inline|block)(-(start|end))?)?|gap|row-gap|column-gap|border-radius|border-(top|bottom)-(left|right)-radius|font-size)$/;

/** Literal px lengths in the sized properties of a file's stylesheets. */
function literals(src) {
    const found = [];
    const blocks = /\bcss`((?:[^`\\]|\\.)*)`|<style>([\s\S]*?)<\/style>/g;
    for (const block of src.matchAll(blocks)) {
        for (const decl of (block[1] || block[2] || '').matchAll(/([\w-]+)\s*:\s*([^;{}]+)/g)) {
            if (!SIZED.test(decl[1])) continue;
            for (const lit of decl[2].matchAll(/(?<![\w.])-?\d*\.?\d+px\b/g)) {
                // ±1px is a hairline (a border's width worth of overlap), not a step of a scale
                if (/^-?1px$/.test(lit[0])) continue;
                found.push(`${decl[1]}: ${lit[0]}`);
            }
        }
    }
    return found;
}

// File → number of literal px values still in its stylesheets. Empty, and meant to stay so.
const LEGACY_LITERALS = {
};

describe('U116 — editor tokens never reach a dashboard', () => {
    it('the viewer bundle does not load the token file', () => {
        expect(VIEWER.has('viewer-main.js')).toBe(true);
        expect(VIEWER.has(TOKEN_FILE)).toBe(false);
        expect(VIEWER.has('feezal-editor-chrome.js')).toBe(false);
    });

    it('no viewer module mentions an editor token', () => {
        const offenders = [...VIEWER].filter(f => read(f).includes('--fz-ed-'));
        expect(offenders).toEqual([]);
    });

    it('no element, theme or icon package mentions an editor token', () => {
        const offenders = [];
        const walk = dir => {
            for (const name of readdirSync(dir)) {
                if (name === 'node_modules') continue;
                const p = join(dir, name);
                if (statSync(p).isDirectory()) walk(p);
                else if (/\.(js|css|html)$/.test(name) && readFileSync(p, 'utf8').includes('--fz-ed-')) offenders.push(p);
            }
        };
        walk(join(wwwDir, 'packages'));
        expect(offenders).toEqual([]);
    });

    it('the token file defines only --fz-ed-* properties', () => {
        const defined = [...EDITOR_TOKENS_CSS.matchAll(/(?:^|[\s;{])(--[\w-]+)\s*:/g)].map(m => m[1]);
        expect(defined.length).toBeGreaterThan(40);
        expect(defined.filter(n => !n.startsWith('--fz-ed-'))).toEqual([]);
    });
});

describe('U116 — tokens are defined once and used bare', () => {
    const defined = new Set([...EDITOR_TOKENS_CSS.matchAll(/(--fz-ed-[\w-]+)\s*:/g)].map(m => m[1]));

    it('the scales are what the design concept says', () => {
        expect(Object.values(SPACE)).toEqual([2, 4, 8, 12, 16, 24, 32]);
        expect(Object.values(RADIUS)).toEqual([2, 4, 6, 8]);
        expect(Object.values(FONT)).toEqual([11, 12, 13, 14, 16]);
        expect(Object.values(ICON)).toEqual([16, 20, 32]);
    });

    it('light and dark define the same colour roles', () => {
        const [light, dark] = EDITOR_TOKENS_CSS.split('feezal-app-editor.dark, .fz-ed-dark');
        const roles = css => [...css.matchAll(/(--fz-ed-color-[\w-]+)\s*:/g)].map(m => m[1]);
        const lightOnly = new Set(['--fz-ed-color-primary-text', '--fz-ed-color-danger-fill', '--fz-ed-color-danger-fill-hover']);
        expect(roles(dark).sort()).toEqual(roles(light).filter(r => !lightOnly.has(r)).sort());
    });

    it('a token built from a colour role is declared again where the roles change', () => {
        // `--x: 1px solid var(--role)` resolves where it is declared: without a
        // second declaration the dark theme keeps the light value.
        const [light, dark] = EDITOR_TOKENS_CSS.split('feezal-app-editor.dark, .fz-ed-dark');
        const composite = [...light.matchAll(/(--fz-ed-[\w-]+)\s*:[^;]*var\(--fz-ed-color-/g)].map(m => m[1]);
        expect(composite.length).toBeGreaterThan(0);
        for (const name of composite) expect(dark, name).toContain(`${name}:`);
    });

    it('every token a component uses exists', () => {
        const unknown = [];
        for (const f of EDITOR_FILES) {
            for (const m of read(f).matchAll(/var\(\s*(--fz-ed-[\w-]+)/g)) {
                if (!defined.has(m[1])) unknown.push(`${f}: ${m[1]}`);
            }
        }
        expect([...new Set(unknown)]).toEqual([]);
    });

    it('no token is used with a fallback', () => {
        const offenders = [];
        for (const f of EDITOR_FILES) {
            for (const m of read(f).matchAll(/var\(\s*--fz-ed-[\w-]+\s*,/g)) offenders.push(`${f}: ${m[0]}`);
        }
        expect(offenders).toEqual([]);
    });

    it('a component that uses tokens loads them', () => {
        const carriers = /from '\.\/feezal-editor-(chrome|buttons)\.js'|import '\.\/feezal-editor-(tokens|chrome|buttons)\.js'|from '\.\/feezal-editor-tokens\.js'/;
        const offenders = EDITOR_FILES.filter(f => {
            const src = read(f);
            return src.includes('--fz-ed-') && !carriers.test(src);
        });
        expect(offenders).toEqual([]);
    });
});

describe('U116 — RATCHET: literal spacing, radii and type sizes', () => {
    it('a file that is not on the legacy list has none', () => {
        const offenders = {};
        for (const f of EDITOR_FILES) {
            if (f in LEGACY_LITERALS) continue;
            const found = literals(read(f));
            if (found.length) offenders[f] = found;
        }
        expect(offenders, 'use the --fz-ed-* tokens of src/feezal-editor-tokens.js').toEqual({});
    });

    it('a legacy file does not grow, and its number is lowered when it shrinks', () => {
        const actual = {};
        for (const f of Object.keys(LEGACY_LITERALS)) actual[f] = literals(read(f)).length;
        expect(actual).toEqual(LEGACY_LITERALS);
    });

    it('the legacy list names editor files only, and no file with nothing left', () => {
        for (const [f, n] of Object.entries(LEGACY_LITERALS)) {
            expect(EDITOR_FILES, f).toContain(f);
            expect(n, f).toBeGreaterThan(0);
        }
    });
});
