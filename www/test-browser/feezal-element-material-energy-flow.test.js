/**
 * material-energy-flow — the labels stay clear of the flow lines, whatever
 * set of nodes is on, and the values are readable on any theme.
 */
import {describe, it, expect, beforeEach} from 'vitest';
import '../packages/@feezal/feezal-element-material-energy-flow/feezal-element-material-energy-flow.js';
import {setupFeezal, mount} from './helpers.js';

const TAG = 'feezal-element-material-energy-flow';
const TOPICS = {solar: '275', grid: '-1250', load: '3400', battery: '-1800', 'battery-soc': '62', charge: '11000'};

let feezal;
beforeEach(() => {
    feezal = setupFeezal();
});

async function flow(nodes, attributes = {}) {
    const el = await mount(TAG, {
        ...Object.fromEntries(nodes.map(n => [`subscribe-${n}`, `e/${n}`])), ...attributes,
    });
    el.style.cssText = 'position:absolute;top:0;left:0;width:300px;height:300px;';
    for (const n of nodes) feezal.connection.deliver(`e/${n}`, TOPICS[n]);
    await el.updateComplete;
    return el;
}

// every text but the icon glyphs, which carry the icon font
const texts = el => [...el.shadowRoot.querySelectorAll('text:not([font-family])')];

/** Texts whose box a line runs through (or that lie on a node's circle or each other). */
function clashes(el) {
    const root = el.shadowRoot;
    const found = [];
    const boxes = texts(el).map(t => ({t: t.textContent, b: t.getBBox()}));
    for (const {t, b} of boxes) {
        for (const l of root.querySelectorAll('line')) {
            const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map(a => Number(l.getAttribute(a)));
            const half = 1.5;   // stroke-width 3
            if (b.x < Math.max(x1, x2) + half && b.x + b.width > Math.min(x1, x2) - half &&
                b.y < Math.max(y1, y2) + half && b.y + b.height > Math.min(y1, y2) - half) found.push(`${t} on a line`);
        }
        for (const c of root.querySelectorAll('circle')) {
            const [cx, cy, r] = ['cx', 'cy', 'r'].map(a => Number(c.getAttribute(a)));
            const dx = Math.max(b.x - cx, 0, cx - b.x - b.width);
            const dy = Math.max(b.y - cy, 0, cy - b.y - b.height);
            if (Math.hypot(dx, dy) < r) found.push(`${t} on a circle`);
        }
        if (b.x < 0 || b.y < 0 || b.x + b.width > 300 || b.y + b.height > 302) found.push(`${t} outside the picture`);
    }
    return found;
}

const SETS = {
    'solar and grid': ['solar', 'grid', 'load'],
    'with a battery': ['solar', 'grid', 'load', 'battery', 'battery-soc'],
    'with a car': ['solar', 'grid', 'load', 'charge'],
    'with battery and car': ['solar', 'grid', 'load', 'battery', 'battery-soc', 'charge'],
};

describe('labels and flow lines', () => {
    for (const [name, nodes] of Object.entries(SETS)) {
        it(`${name}: no line or node touches a label`, async () => {
            const el = await flow(nodes);
            expect(texts(el).map(t => t.textContent)).toContain('275 W');
            expect(clashes(el)).toEqual([]);
        });

        it(`${name}: long names stay clear too`, async () => {
            const el = await flow(nodes, {
                'pv-label': 'Photovoltaikanlage', 'load-label': 'Hausverbrauch', 'grid-label': 'Netzbezug',
                'battery-label': 'Hausspeicher', 'charge-label': 'Wallbox Garage',
            });
            expect(clashes(el)).toEqual([]);
        });
    }

    it('without a car the house keeps its label centred below', async () => {
        const el = await flow(SETS['with a battery']);
        const label = texts(el).find(t => t.textContent === 'House');
        expect(label.getAttribute('text-anchor')).toBe('middle');
        expect(Number(label.getAttribute('y'))).toBeGreaterThan(182);
    });
});

describe('values', () => {
    it('are written in the theme\'s text colour, the nodes keep their own', async () => {
        const el = await flow(SETS['with battery and car']);
        for (const color of ['rgb(20, 20, 20)', 'rgb(240, 240, 240)']) {
            el.style.setProperty('--primary-text-color', color);
            const values = texts(el).filter(t => / k?W$/.test(t.textContent));
            expect(values).toHaveLength(5);
            for (const v of values) expect(getComputedStyle(v).fill).toBe(color);
        }
        const nodes = [...el.shadowRoot.querySelectorAll('circle')].map(c => c.getAttribute('fill'));
        expect(new Set(nodes)).toEqual(new Set(['#fdd835', '#90a4ae', '#26a69a', '#66bb6a', '#42a5f5']));
    });
});
