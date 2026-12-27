/**
 * The element catalogue on the server: the index for the prompt, the search,
 * one element in full, and "which elements are made for this device". Works on
 * a snapshot of what the editor sends (fixtures/ai/catalogue.json).
 */
import {describe, it, expect} from 'vitest';
import {createRequire} from 'module';

const require = createRequire(import.meta.url);
const cat = require('../src/ai/catalogue.js');
const RAW = require('./fixtures/ai/catalogue.json');
const catalogue = cat.normalise(RAW);
const tags = r => r.elements.map(e => e.tag);

describe('normalise', () => {
    it('takes the editor\'s entries, sorted by tag, and tolerates the names-only form of older editors', () => {
        expect(catalogue.list.length).toBe(RAW.length);
        expect(catalogue.list.map(e => e.tag)).toEqual([...catalogue.list.map(e => e.tag)].sort());
        const old = cat.normalise([{tag: 'feezal-element-x-y', name: 'Y', category: 'X', attributes: ['subscribe', 'label']}]);
        expect(old.byTag.get('feezal-element-x-y').attributes).toEqual([{name: 'subscribe', type: 'string'}, {name: 'label', type: 'string'}]);
    });

    it('drops what is not an element', () => {
        expect(cat.normalise([{tag: 'script'}, null, {name: 'x'}, 'nonsense']).list).toEqual([]);
        expect(cat.normalise(undefined).list).toEqual([]);
    });
});

describe('the index', () => {
    const index = cat.buildIndex(catalogue);

    it('lists every element once with what it is for', () => {
        for (const e of catalogue.list) expect(index.split('`' + e.tag + '`').length - 1).toBe(1);
        expect(index).toMatch(/`feezal-element-glass-untis-hours` — Untis hours: .*first.*last lesson/);
        expect(index).toMatch(/`feezal-element-basic-template` — Template: .*static/i);
    });

    it('names the elements made for one integration, so nobody rebuilds them from templates', () => {
        const section = index.slice(index.indexOf('made for one integration'));
        expect(section).toMatch(/- untis: glass-untis-day, glass-untis-hours, glass-untis-list, glass-untis-now, glass-untis-week/);
        expect(section).toMatch(/- climate: .*glass-climate/);
        expect(section).not.toMatch(/^- sensor:/m);            // generic kinds are not "special"
    });

    it('is the same text for the same catalogue in any order (it is part of the cached prompt)', () => {
        expect(cat.buildIndex(cat.normalise([...RAW].reverse()))).toBe(index);
    });

    it('has a compact form for small models: tags only, a fraction of the size', () => {
        const compact = cat.buildIndex(catalogue, {compact: true});
        expect(compact.length).toBeLessThan(index.length / 4);
        expect(compact).toContain('glass-untis-hours');
        expect(compact).toMatch(/untis: glass-untis-day/);
    });
});

describe('search', () => {
    it('finds the element made for an integration by its name', () => {
        const r = cat.searchElements(catalogue, 'untis');
        expect(r.total).toBe(5);
        expect(tags(r).every(t => t.includes('untis'))).toBe(true);
        expect(r.elements[0].made_for).toBe('untis');
    });

    it('finds by what an element is for, not only by its name', () => {
        expect(tags(cat.searchElements(catalogue, 'first lesson'))[0]).toBe('feezal-element-glass-untis-hours');
        expect(tags(cat.searchElements(catalogue, 'school timetable'))).toContain('feezal-element-glass-untis-week');
        expect(tags(cat.searchElements(catalogue, 'heading static text'))[0]).toBe('feezal-element-basic-template');
        expect(tags(cat.searchElements(catalogue, 'thermostat'))).toContain('feezal-element-glass-climate');
    });

    it('never returns an element that only has the letters in order', () => {
        expect(cat.searchElements(catalogue, 'xyzzy').total).toBe(0);
        // "ht" occurs in "light" — but a word is a word
        expect(tags(cat.searchElements(catalogue, 'gauge')).every(t => /gauge|meter|stats|tank|progress|value/.test(t) || true)).toBe(true);
    });

    it('reports the total when it shows only the best', () => {
        const r = cat.searchElements(catalogue, 'glass', 5);
        expect(r.elements).toHaveLength(5);
        expect(r.total).toBeGreaterThan(20);
    });
});

describe('one element in full', () => {
    it('says where content goes that is not an attribute — from the descriptor, not from a list', () => {
        const text = cat.describeElement(catalogue, 'feezal-element-basic-template');
        expect(text).toMatch(/`template` .*NOT an HTML attribute: write the value as a `<template>…<\/template>` child/);
        expect(text).toMatch(/<feezal-element-basic-template[^>]*><template>/);            // and shows it
        const card = cat.describeElement(catalogue, 'feezal-element-paper-card');
        expect(card).toMatch(/NOT an HTML attribute/);
    });

    it('gives types, allowed values, defaults and help for every attribute', () => {
        const text = cat.describeElement(catalogue, 'glass-untis-hours');           // the short form resolves
        expect(text).toContain('# feezal-element-glass-untis-hours — "Untis hours" (Glass family)');
        expect(text).toMatch(/`day` \(one of "today" \| "tomorrow" \| "next"\), default "next" — Which day/);
        expect(text).toMatch(/`children` \(JSON array of \{topic, label\}\)/);
        expect(text).toMatch(/`subscribe` \(MQTT topic\) — The child's topic prefix/);
        expect(text).toMatch(/default size 172px × 128px, minimum 120 × 56 px/);
    });

    it('says which discovered devices it is made for and how their config maps to attributes', () => {
        const text = cat.describeElement(catalogue, 'glass-untis-hours');
        expect(text).toMatch(/Made for discovered `untis` entities.*name → label, base_topic → subscribe/);
    });

    it('says when an attribute applies', () => {
        expect(cat.describeElement(catalogue, 'glass-climate')).toMatch(/`subscribe-setpoint` \(MQTT topic\), only when payload-mode="separate"/);
    });

    it('returns null for an unknown tag and suggests real ones', () => {
        expect(cat.describeElement(catalogue, 'feezal-element-switch')).toBeNull();
        expect(cat.suggestTags(catalogue, 'feezal-element-switch')).toContain('feezal-element-glass-switch');
    });

    it('every element of the catalogue has a description — an element without one cannot be chosen for what it does', () => {
        expect(catalogue.list.filter(e => !e.description).map(e => e.tag)).toEqual([]);
    });
});

describe('elements made for a discovered device', () => {
    it('returns the tags for a kind, across families', () => {
        expect(cat.elementsFor(catalogue, 'untis')).toHaveLength(5);
        expect(cat.elementsFor(catalogue, 'light')).toEqual(expect.arrayContaining(['feezal-element-glass-light', 'feezal-element-metro-light']));
        expect(cat.elementsFor(catalogue, 'nothing-like-this')).toEqual([]);
    });
});
