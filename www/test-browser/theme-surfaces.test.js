/**
 * Cards, fields and panels are readable in every built-in theme.
 *
 * A theme that leaves a variable out gets the value of the default theme, which
 * is a light one: a dark theme without --card-background-color drew its light
 * text on white cards. So every theme has to define each variable whose default
 * is close to white or black, and its text has to be readable on its cards.
 */
import {describe, it, expect, beforeAll} from 'vitest';
import '../src/feezal-base-theme.js';
import '@feezal/feezal-element-paper-card';

const packages = import.meta.glob('../packages/@feezal/feezal-theme-*/feezal-theme-*.js');
const THEMES = Object.keys(packages).map(p => p.split('/').pop().replace('.js', ''));

// The surfaces, the text on them and the lines between them. What the default
// theme has in a middle tone (state colours, disabled text) works on both.
const VARIABLES = [
    '--primary-background-color', '--secondary-background-color', '--card-background-color',
    '--primary-text-color', '--secondary-text-color', '--divider-color'
];

beforeAll(() => Promise.all(Object.values(packages).map(load => load())));

/** The variable as [r, g, b, a], whatever notation the theme uses. */
function colour(theme, name) {
    const probe = document.createElement('div');
    probe.className = theme;
    probe.innerHTML = `<i style="color: var(${name})"></i>`;
    document.body.append(probe);
    const ctx = Object.assign(document.createElement('canvas'), {width: 1, height: 1}).getContext('2d', {willReadFrequently: true});
    ctx.fillStyle = getComputedStyle(probe.firstChild).color;
    ctx.fillRect(0, 0, 1, 1);
    probe.remove();
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
}
const over = (top, below) => [0, 1, 2].map(i => top[i] * top[3] + below[i] * (1 - top[3]));
const luminance = rgb => rgb.slice(0, 3)
    .map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

describe('surfaces of the built-in themes', () => {
    it('finds the themes', () => {
        expect(THEMES.length).toBeGreaterThanOrEqual(20);
    });

    it.each(THEMES)('%s defines every variable whose default is near white or black', theme => {
        // The declarations of the theme itself; a computed value would also show the inherited default.
        const own = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules])
            .filter(rule => rule.selectorText?.split(',').some(s => s.trim() === `.${theme}`));
        expect(own.length).toBeGreaterThan(0);
        for (const name of VARIABLES) {
            expect(own.some(rule => rule.style.getPropertyValue(name).trim() !== ''), `${theme} does not define ${name}`).toBe(true);
        }
    });

    it.each(THEMES)('%s: text on a card reads well, or as well as on the page', theme => {
        const page = colour(theme, '--primary-background-color');
        if (page[3] === 0) return;       // Glass: what is behind its cards is up to the user
        const card = over(colour(theme, '--card-background-color'), page);
        for (const name of ['--primary-text-color', '--secondary-text-color']) {
            const text = colour(theme, name);
            expect(contrast(text, card), `${theme}: ${name} on a card`).toBeGreaterThanOrEqual(Math.min(4.5, contrast(text, page)));
        }
    });

    it('the text in a Paper Card has the colour of the theme, also without a style of its own', async () => {
        document.body.innerHTML = '<div class="feezal-theme-gruvbox-dark"><feezal-element-paper-card></feezal-element-paper-card>' +
            '<feezal-element-paper-card style="color: rgb(1, 2, 3)"></feezal-element-paper-card></div>';
        const [plain, styled] = document.querySelectorAll('feezal-element-paper-card');
        await plain.updateComplete;
        expect(getComputedStyle(plain).color).toBe('rgb(235, 219, 178)');
        expect(getComputedStyle(styled).color).toBe('rgb(1, 2, 3)');
        document.body.innerHTML = '';
    });
});
