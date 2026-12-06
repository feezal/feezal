/**
 * U118 — every built-in element has a symbolic icon.
 *
 * The editor lists elements in the palette, the Layers tree and the
 * inspector's selection badge. A row with a name only has to be READ; a row
 * with an icon is recognised. So every element package declares
 * `palette.icon`, the icon is a glyph the bundled Material Icons font really
 * has (a typo renders as the ligature's letters, not as a hole — easy to
 * miss), and the editor's three lists resolve it through one helper that
 * falls back to the category's icon for third-party elements.
 */
import {describe, it, expect} from 'vitest';
import {readFileSync, readdirSync, existsSync} from 'fs';
import {fileURLToPath} from 'url';
import {dirname, join} from 'path';
import MATERIAL_ICONS from '../src/material-design-icons.js';
import {CATEGORY_ICONS, DEFAULT_ELEMENT_ICON, paletteIcon, elementIcon} from '../src/feezal-element-icon.js';

const wwwDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(wwwDir, 'packages', '@feezal');
const srcDir = join(wwwDir, 'src');
const KNOWN = new Set(MATERIAL_ICONS);

/** Every `palette: {…}` descriptor of every element package: [{file, name, category, icon}]. */
function descriptors() {
    const found = [];
    for (const pkg of readdirSync(pkgDir)) {
        if (!/^feezal-elements?-/.test(pkg)) continue;
        for (const file of readdirSync(join(pkgDir, pkg))) {
            if (!file.endsWith('.js')) continue;
            const src = readFileSync(join(pkgDir, pkg, file), 'utf8');
            for (const m of src.matchAll(/palette:\s*\{([^}]*)\}/g)) {
                const field = name => (m[1].match(new RegExp(`\\b${name}:\\s*'([^']*)'`)) || [])[1];
                found.push({file: `${pkg}/${file}`, name: field('name'), category: field('category'), icon: field('icon')});
            }
        }
    }
    return found;
}

const ALL = descriptors();

describe('U118 — built-in elements declare an icon', () => {
    it('finds the element packages', () => {
        expect(ALL.length).toBeGreaterThan(170);
    });

    it('every element has palette.icon', () => {
        expect(ALL.filter(d => !d.icon).map(d => d.file)).toEqual([]);
    });

    it('every icon is a glyph of the bundled Material Icons font (or of a named set)', () => {
        const unknown = ALL
            .filter(d => d.icon && !d.icon.includes(':') && !KNOWN.has(d.icon))
            .map(d => `${d.file}: ${d.icon}`);
        expect(unknown).toEqual([]);
    });

    it('elements of the same name across families do not drift apart without a reason', () => {
        // Not a rule about every name — families differ — but the generic
        // controls should be recognisable across them.
        for (const name of ['Slider', 'Checkbox', 'Dialog View', 'Confirm', 'Gauge', 'Search', 'Camera']) {
            const icons = new Set(ALL.filter(d => d.name === name).map(d => d.icon));
            expect([...icons], name).toHaveLength(1);
        }
    });
});

describe('U118 — the category default', () => {
    it('covers every category the built-in elements and the palette use', () => {
        const palette = readFileSync(join(srcDir, 'feezal-palette.js'), 'utf8');
        const order = JSON.parse(palette.match(/const CATEGORY_ORDER = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
        const used = new Set([...order, ...ALL.map(d => d.category).filter(Boolean)]);
        expect([...used].filter(c => !CATEGORY_ICONS[c])).toEqual([]);
    });

    it('uses real glyphs', () => {
        for (const icon of [...Object.values(CATEGORY_ICONS), DEFAULT_ELEMENT_ICON]) {
            expect(KNOWN.has(icon), icon).toBe(true);
        }
    });

    it('resolves: declared icon, then the category, then the default', () => {
        expect(paletteIcon({category: 'Glass', icon: 'lightbulb'})).toBe('lightbulb');
        expect(paletteIcon({category: 'Glass'})).toBe(CATEGORY_ICONS.Glass);
        expect(paletteIcon({category: 'Somebody Else'})).toBe(DEFAULT_ELEMENT_ICON);
        expect(paletteIcon(undefined)).toBe(DEFAULT_ELEMENT_ICON);
        expect(elementIcon(null)).toBe(DEFAULT_ELEMENT_ICON);
        expect(elementIcon('feezal-component')).toBe(CATEGORY_ICONS.Components);
        expect(elementIcon(class { static feezal = {palette: {category: 'Metro'}}; })).toBe(CATEGORY_ICONS.Metro);
        expect(elementIcon(class { static feezal = {palette: {category: 'Metro', icon: 'speed'}}; })).toBe('speed');
    });
});

describe('U118 — the editor shows the icon', () => {
    const read = f => readFileSync(join(srcDir, f), 'utf8');

    it('the palette, the Layers tree and the inspector resolve it through the one helper', () => {
        expect(read('feezal-palette.js')).toMatch(/paletteIcon\(el\)/);
        expect(read('feezal-sidebar-layers.js')).toMatch(/elementIcon\(el\)/);
        expect(read('feezal-sidebar-inspector.js')).toMatch(/elementIcon\(this\.selectedElems\[0\]\)/);
    });

    it('new elements are scaffolded with an icon', () => {
        const scaffold = join(wwwDir, '..', 'packages', 'create-feezal-element', 'index.js');
        expect(existsSync(scaffold)).toBe(true);
        expect(readFileSync(scaffold, 'utf8')).toMatch(/palette: \{[\s\S]*?icon: '\w+'[\s\S]*?\}/);
    });
});
