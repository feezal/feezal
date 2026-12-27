/**
 * The catalogue the assistant works from is built from the elements' own
 * descriptors. These tests pin what it says for the cases a name alone does
 * not tell: content that is not an attribute, JSON attributes, allowed values.
 */
import {describe, it, expect} from 'vitest';
import {describeElement, describeAttribute, buildCatalogue, propertyTypesOf, attributeType} from '../src/feezal-ai-catalogue.js';

import '../packages/@feezal/feezal-element-basic-template/feezal-element-basic-template.js';
import '../packages/@feezal/feezal-element-glass-untis-hours/feezal-element-glass-untis-hours.js';
import '../packages/@feezal/feezal-element-glass-light/feezal-element-glass-light.js';
import '../packages/@feezal/feezal-elements-hud/index.js';

const entry = tag => buildCatalogue([tag])[0];
const attr = (e, name) => e.attributes.find(a => a.name === name);

describe('an attribute, described', () => {
    it('says that a template lives in a <template> child, not in an attribute', () => {
        expect(describeAttribute({name: 'template', textarea: true, template: true})).toMatchObject({name: 'template', content: 'template-child'});
        expect(describeAttribute({name: 'template', textarea: true, editor: true}).content).toBeUndefined();   // a dialog's template IS an attribute
    });

    it('keeps type, options, default, range and help', () => {
        expect(describeAttribute({name: 'day', type: 'select', options: ['today', 'next'], default: 'next', help: 'Which day.'}))
            .toEqual({name: 'day', type: 'select', options: ['today', 'next'], default: 'next', help: 'Which day.'});
        expect(describeAttribute({name: 'max', type: 'number', min: 0, max: 100})).toEqual({name: 'max', type: 'number', min: 0, max: 100});
    });

    it('describes the items of a JSON list', () => {
        expect(describeAttribute({name: 'children', type: 'objectList', itemFields: [{key: 'topic', placeholder: 'untis/status/ben'}, {key: 'label'}]}).items)
            .toEqual([{key: 'topic', example: 'untis/status/ben'}, {key: 'label'}]);
    });

    it('applies the inspector\'s rules for an attribute without a type', () => {
        expect(attributeType({name: 'subscribe'})).toBe('mqttTopic');
        expect(attributeType({name: 'publish-state'})).toBe('string');
        expect(attributeType({name: 'state-topic'})).toBe('mqttTopic');
        expect(attributeType({name: 'accent-color'})).toBe('color');
        expect(attributeType({name: 'view', dropdown: 'views'})).toBe('view');
        expect(attributeType({name: 'ecc', dropdown: ['L', 'M']})).toBe('select');
        expect(attributeType({name: 'raised'}, {raised: 'boolean'})).toBe('boolean');
        expect(attributeType({name: 'label'})).toBe('string');
    });

    it('says when an attribute applies', () => {
        expect(describeAttribute({name: 'subscribe-setpoint', type: 'mqttTopic', visibleWhen: {attr: 'payload-mode', equals: 'separate'}}).when)
            .toEqual([{attr: 'payload-mode', equals: 'separate'}]);
    });

    it('accepts a bare name', () => {
        expect(describeAttribute('subscribe')).toEqual({name: 'subscribe', type: 'mqttTopic'});
    });
});

describe('an element, described from its own descriptor', () => {
    it('the Template element: description, the template child, default size', () => {
        const e = entry('feezal-element-basic-template');
        expect(e).toMatchObject({tag: 'feezal-element-basic-template', name: 'Template', category: 'Basic'});
        expect(e.description).toMatch(/static text/i);
        expect(attr(e, 'template')).toMatchObject({content: 'template-child'});
        expect(e.defaultStyle).toMatchObject({width: '240px', height: '80px'});
        expect(e.restrict).toEqual({minWidth: 12, minHeight: 12});
    });

    it('an element of an integration: what it is made for and how a device maps to it', () => {
        const e = entry('feezal-element-glass-untis-hours');
        expect(e.discovery).toEqual({component: 'untis', map: {name: 'label', base_topic: 'subscribe', value_template: 'message-property'}});
        expect(attr(e, 'day')).toMatchObject({type: 'select', options: ['today', 'tomorrow', 'next'], default: 'next'});
        expect(attr(e, 'children').items.map(i => i.key)).toEqual(['topic', 'label']);
        expect(e.styles.find(s => s.property === '--feezal-glass-accent')).toMatchObject({type: 'color'});
    });

    it('knows every attribute the element class observes — also those of the base class', () => {
        const e = entry('feezal-element-glass-light');
        expect(e.knownAttributes).toEqual(expect.arrayContaining(['subscribe', 'conditions', 'subscribe-availability', 'payload-mode']));
        expect(propertyTypesOf(customElements.get('feezal-element-glass-light'))['brightness-max']).toBe('number');
    });

    it('a family package: every tag, the fields of its lists with types, choices and what they refer to', () => {
        const parts = ['bars', 'channels', 'chart', 'gauge', 'legend', 'list', 'panel', 'rack', 'stat', 'strip', 'topology'];
        const all = buildCatalogue(parts.map(t => `feezal-element-hud-${t}`));
        expect(all).toHaveLength(parts.length);
        for (const e of all) expect(e).toMatchObject({category: 'HUD', description: expect.stringMatching(/.{25,}/)});
        const map = all.at(-1);
        const field = (list, key) => attr(map, list).items.find(i => i.key === key);
        expect(field('nodes', 'shape')).toMatchObject({type: 'select', options: ['device', 'core', 'box', 'cluster', 'switch', 'pill', 'zone']});
        expect(field('nodes', 'topic').type).toBe('mqttTopic');
        expect(field('links', 'bare').type).toBe('boolean');
        expect(field('links', 'to').ref).toBe('nodes.id');
        for (const e of all) for (const a of e.attributes) expect(a.help || '', `${e.tag} ${a.name}`).not.toMatch(/…$/);   // not cut
        expect(all.filter(e => e.frame).map(e => e.tag)).toEqual(['feezal-element-hud-panel']);
    });

    it('is plain JSON', () => {
        const all = buildCatalogue(['feezal-element-basic-template', 'feezal-element-glass-light']);
        expect(JSON.parse(JSON.stringify(all))).toEqual(all);
    });

    it('is sorted and skips what is not registered', () => {
        expect(buildCatalogue(['feezal-element-glass-light', 'feezal-element-nope', 'feezal-element-basic-template']).map(e => e.tag))
            .toEqual(['feezal-element-basic-template', 'feezal-element-glass-light']);
    });

    it('returns null without a descriptor', () => {
        expect(describeElement('x-y', null)).toBeNull();
    });
});
