/**
 * feezal-search-select — the searchable select of long lists (the 3D house's device and area pickers, the Generate
 * wizard's room areas): the filter (case, accents, several words), the groups, the keyboard, picking and clearing.
 */
import {describe, it, expect, afterEach} from 'vitest';
import {foldSearch, filterOptions} from '../src/feezal-search-select.js';

const OPTIONS = [
    {value: 'light.kitchen', label: 'Ceiling light', detail: 'light.kitchen', group: 'Küche', keywords: ['light']},
    {value: 'sensor.kitchen_temp', label: 'Temperature', detail: 'sensor.kitchen_temp', group: 'Küche', keywords: ['sensor', 'temperature']},
    {value: 'light.bath', label: 'Mirror light', detail: 'light.bath', group: 'Bad', keywords: ['light']},
    {value: 'hm-climate:Thermostat Hobbyraum:1', label: 'Thermostat Hobbyraum', group: 'Hobbyraum', keywords: ['climate']},
    {value: 'switch.plug', label: 'Plug', detail: 'switch.plug', keywords: ['switch']},
];

let el;
afterEach(() => {
    el?.remove();
    el = null;
});

async function mount(props = {}) {
    el = document.createElement('feezal-search-select');
    Object.assign(el, {options: OPTIONS, placeholder: 'Pick …', ...props});
    document.body.append(el);
    await el.updateComplete;
    return el;
}
const input = () => el.renderRoot.querySelector('input');
const key = async (k, o = {}) => {
    input().dispatchEvent(new KeyboardEvent('keydown', {key: k, bubbles: true, composed: true, ...o}));
    await el.updateComplete;
};
const type = async text => {
    input().focus();
    input().value = text;
    input().dispatchEvent(new Event('input'));
    await el.updateComplete;
};
const shown = () => [...el.renderRoot.querySelectorAll('[role=option]')].map(o => o.dataset.value);

describe('the filter', () => {
    it('ignores case and accents, and every word must match somewhere', () => {
        expect(foldSearch('Küche Straße')).toBe('kuche strasse');
        expect(filterOptions(OPTIONS, 'KUCHE').map(o => o.value)).toEqual(['light.kitchen', 'sensor.kitchen_temp']);
        expect(filterOptions(OPTIONS, 'light küche').map(o => o.value)).toEqual(['light.kitchen']);
        expect(filterOptions(OPTIONS, 'bath mirror').map(o => o.value)).toEqual(['light.bath']);
        expect(filterOptions(OPTIONS, 'climate').map(o => o.value)).toEqual(['hm-climate:Thermostat Hobbyraum:1']);
        expect(filterOptions(OPTIONS, 'light zzz')).toEqual([]);
        expect(filterOptions(OPTIONS, '  ')).toBe(OPTIONS);
    });
});

describe('the picker', () => {
    it('shows the current choice and lists every option grouped when opened', async () => {
        await mount({value: 'light.bath'});
        expect(input().value).toBe('Mirror light');
        input().click();
        await el.updateComplete;
        expect(input().getAttribute('aria-expanded')).toBe('true');
        expect(shown()).toEqual(['light.kitchen', 'sensor.kitchen_temp', 'light.bath', 'hm-climate:Thermostat Hobbyraum:1', 'switch.plug']);
        expect([...el.renderRoot.querySelectorAll('.group')].map(g => g.textContent)).toEqual(['Küche', 'Bad', 'Hobbyraum', 'Other']);
        // the current one is marked and is where the keyboard starts
        expect(el.renderRoot.querySelector('[aria-selected=true]').dataset.value).toBe('light.bath');
        expect(el.renderRoot.querySelector('.opt.active').dataset.value).toBe('light.bath');
        // the list is in the top layer, not clipped by the inspector
        expect(el.renderRoot.querySelector('.pop').matches(':popover-open')).toBe(true);
    });

    it('narrows the list while typing and picks with the keyboard', async () => {
        await mount();
        const picked = [];
        el.addEventListener('feezal-change', e => picked.push(e.detail.value));
        await type('light');
        expect(shown()).toEqual(['light.kitchen', 'light.bath']);
        await key('ArrowDown');
        expect(input().getAttribute('aria-activedescendant')).toBe(el.renderRoot.querySelector('.opt.active').id);
        await key('Enter');
        expect(picked).toEqual(['light.bath']);
        expect(el.value).toBe('light.bath');
        expect(input().getAttribute('aria-expanded')).toBe('false');
        expect(input().value).toBe('Mirror light');
        // a value with spaces (native Homematic ids) works as any other
        await type('hobbyraum');
        await key('Enter');
        expect(picked.at(-1)).toBe('hm-climate:Thermostat Hobbyraum:1');
    });

    it('says when nothing matches; Escape closes without a change and does not reach the editor', async () => {
        await mount({value: 'switch.plug'});
        const outside = [];
        document.addEventListener('keydown', e => outside.push(e.key), {once: true});
        await type('nothing like this');
        expect(shown()).toEqual([]);
        expect(el.renderRoot.textContent).toContain('No matches');
        await key('Escape');
        expect(input().getAttribute('aria-expanded')).toBe('false');
        expect(el.value).toBe('switch.plug');
        expect(input().value).toBe('Plug');
        expect(outside).toEqual([]);
    });

    it('opens with Alt+↓ and ↓, picks with a click, and clears when clearable', async () => {
        await mount({clearable: true});
        const picked = [];
        el.addEventListener('feezal-change', e => picked.push(e.detail.value));
        input().focus();
        await key('ArrowDown', {altKey: true});
        expect(input().getAttribute('aria-expanded')).toBe('true');
        el.renderRoot.querySelector('[data-value="sensor.kitchen_temp"]').click();
        await el.updateComplete;
        expect(picked).toEqual(['sensor.kitchen_temp']);
        el.renderRoot.querySelector('button.clear').click();
        await el.updateComplete;
        expect(picked).toEqual(['sensor.kitchen_temp', '']);
        expect(el.renderRoot.querySelector('button.clear')).toBeNull();
        expect(input().value).toBe('');
    });

    it('draws at most `limit` options and asks to narrow', async () => {
        const many = Array.from({length: 500}, (_, i) => ({value: `e${i}`, label: `Entity ${i}`}));
        await mount({options: many, limit: 50});
        input().click();
        await el.updateComplete;
        expect(shown()).toHaveLength(50);
        expect(el.renderRoot.textContent).toContain('50 of 500 shown');
        await type('entity 499');
        expect(shown()).toEqual(['e499']);
    });
});
