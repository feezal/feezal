// The interactive edit mode of a canvas element (feezal-interactive-mode.js): what ends it, and that the base
// styles and the editor's glass let such an element take the pointer.
import {describe, it, expect, beforeEach} from 'vitest';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {isInteractive, endInteractive, INTERACTIVE_ATTRIBUTE} from '../src/feezal-interactive-mode.js';

const www = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => readFileSync(join(www, rel), 'utf8');

describe('interactive edit mode', () => {
    let root, a, b;
    beforeEach(() => {
        document.body.innerHTML = '<div id="r"><span id="a" feezal-interactive></span><span id="b" feezal-interactive></span><span id="c"></span></div>';
        root = document.getElementById('r');
        a = document.getElementById('a');
        b = document.getElementById('b');
    });

    it('tells an interactive element', () => {
        expect(isInteractive(a)).toBe(true);
        expect(isInteractive(document.getElementById('c'))).toBe(false);
        expect(isInteractive(null)).toBe(false);
    });

    it('ends the mode everywhere but on the kept elements, and tells each element', () => {
        const ended = [];
        a.addEventListener('feezal-interactive-end', () => ended.push('a'));
        b.addEventListener('feezal-interactive-end', () => ended.push('b'));
        expect(endInteractive([b], root)).toBe(1);
        expect(ended).toEqual(['a']);
        expect(a.hasAttribute(INTERACTIVE_ATTRIBUTE)).toBe(false);
        expect(b.hasAttribute(INTERACTIVE_ATTRIBUTE)).toBe(true);
        expect(endInteractive([], root)).toBe(1);
        expect(endInteractive([], root)).toBe(0);
    });

    it('is honoured by the inert rule of both base classes and by the editor', () => {
        const lit = read('packages/@feezal/feezal-element/feezal-element.js');
        const polymer = read('packages/@feezal/feezal-element/feezal-polymer-element.js');
        for (const src of [lit, polymer]) {
            expect(src).toContain(':host(.feezal-editable:not([feezal-interactive])) *');
            expect(src).not.toMatch(/:host\(\.feezal-editable\) \*/);
        }
        const inspector = read('src/feezal-sidebar-inspector.js');
        expect(inspector).toContain(':host(.feezal-editable[feezal-interactive])::after{display:none;}');
        expect((inspector.match(/isInteractive\(element\) \? null/g) || []).length).toBe(2);
        const app = read('src/feezal-app-editor.js');
        expect(app).toContain("removeAttribute('feezal-interactive')");
    });
});
