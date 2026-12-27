/**
 * The help of a list attribute (objectList) is offered like that of every other one, and a long text stays in the window.
 */
import {describe, it, expect, beforeEach} from 'vitest';
import '../src/feezal-sidebar-inspector-attributes.js';
import {setupFeezal} from './helpers.js';

customElements.define('feezal-element-list-help-probe', class extends HTMLElement {
    static feezal = {attributes: [{name: 'rows', type: 'objectList', itemFields: [{key: 'a'}], help: 'What a row is. '.repeat(40)}], styles: []};
});

beforeEach(() => { setupFeezal({isEditor: true}); });

describe('help of a list attribute', () => {
    it('has an icon next to the label, and its text is below it when there is no room above', async () => {
        const target = document.createElement('feezal-element-list-help-probe');
        const panel = document.createElement('feezal-sidebar-inspector-attributes');
        panel.style.cssText = 'position: absolute; top: 0; left: 0; width: 300px;';
        panel.selectedElems = [target];
        document.body.append(panel);
        panel._rebuildItems();
        await panel.updateComplete;
        const icon = panel.shadowRoot.querySelector('feezal-editable-list .help-icon');
        expect(icon.getBoundingClientRect().width).toBeGreaterThan(0);
        icon.dispatchEvent(new MouseEvent('mouseenter'));
        await expect.poll(() => panel.shadowRoot.querySelector('.help-tip.below')).toBeTruthy();
        const box = panel.shadowRoot.querySelector('.help-tip').getBoundingClientRect();
        expect(box.top).toBeGreaterThanOrEqual(icon.getBoundingClientRect().bottom);
        expect(box.left).toBeGreaterThanOrEqual(0);
        icon.dispatchEvent(new MouseEvent('mouseleave'));
        await panel.updateComplete;
        expect(panel.shadowRoot.querySelector('.help-tip')).toBeNull();
    });
});
