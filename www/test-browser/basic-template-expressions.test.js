/**
 * Template, Paper card and Glass popup compile their <template> child. The browser hands `>`,
 * `<` and `&` back as entities, which are no code — in a real browser, because
 * happy-dom does not escape the way browsers do.
 */
import {describe, it, expect, beforeEach, afterEach} from 'vitest';
import '../packages/@feezal/feezal-element-basic-template/feezal-element-basic-template.js';
import '../packages/@feezal/feezal-element-paper-card/feezal-element-paper-card.js';
import '../packages/@feezal/feezal-element-glass-popup/feezal-element-glass-popup.js';
import {setupFeezal} from './helpers.js';

let box;
beforeEach(() => {
    setupFeezal();
    box = document.createElement('div');
    document.body.append(box);
});
afterEach(() => box.remove());

async function shown(template, msg) {
    box.innerHTML = `<feezal-element-basic-template subscribe="a/b"><template>${template}</template></feezal-element-basic-template>`;
    const el = box.firstElementChild;
    await el.updateComplete;
    el.msg = msg;
    await el.updateComplete;
    return el.shadowRoot.querySelector('#content').innerHTML;
}

describe('Template element: expressions', () => {
    it('comparisons and && work', async () => {
        expect(await shown('${msg.payload > 20 ? "warm" : "cold"}', {payload: 23})).toBe('warm');
        expect(await shown('${msg.payload > 20 && msg.payload < 30 ? `<b>${msg.payload}</b>` : ""} °C', {payload: 23})).toBe('<b>23</b> °C');
    });

    it('text outside of an expression keeps its entities', async () => {
        expect(await shown('a &lt;b&gt; ${msg.payload > 1 ? "x" : "y"}', {payload: 2})).toBe('a &lt;b&gt; x');
    });

    it('a template that compiles as it is, is left as it is', async () => {
        expect(await shown('<i>${"&amp;gt;"}</i> &amp; ${msg.payload}', {payload: 1})).toBe('<i>&amp;gt;</i> &amp; 1');
    });

    it('one that cannot be compiled stays empty and does not stop the element', async () => {
        expect(await shown('${msg.payload +}', {payload: 1})).toBe('');
    });
});

describe('the other elements with a <template> child', () => {
    const TEMPLATE = '<template>${msg.payload > 20 && msg.payload < 30 ? "warm" : "cold"}</template>';

    it('Paper card', async () => {
        box.innerHTML = `<feezal-element-paper-card subscribe="a/b">${TEMPLATE}</feezal-element-paper-card>`;
        const el = box.firstElementChild;
        await el.updateComplete;
        el.msg = {payload: 23};
        await el.updateComplete;
        expect(el.shadowRoot.querySelector('#content').textContent).toBe('warm');
    });

    it('Glass popup', async () => {
        box.innerHTML = `<feezal-element-glass-popup subscribe="a/b">${TEMPLATE}</feezal-element-glass-popup>`;
        const el = box.firstElementChild;
        await el.updateComplete;
        el.msg = {payload: 23};
        el._details = true;
        await el.updateComplete;
        expect(el.shadowRoot.querySelector('.details').textContent).toContain('warm');
        el._details = false;
        await el.updateComplete;
    });
});
