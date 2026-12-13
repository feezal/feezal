// feezal.discovery for custom inspectors: the registry fetch joined with areas, and the installed helpers.
import {describe, it, expect} from 'vitest';
import {fetchDiscoveryEntities, installDiscoveryApi} from '../src/feezal-editor-discovery-api.js';

const json = body => ({ok: true, json: async () => body});

describe('feezal.discovery', () => {
    it('keeps the functional entities and joins the device-group area, else the suggested area', async () => {
        const fetchFn = async url => (url.endsWith('/devices') ? json({devices: [
            {component: 'light', config: {device: {identifiers: ['dev1']}}},
            {component: 'switch', config: {device: {identifiers: ['dev2'], suggested_area: 'Küche'}}},
            {component: 'sensor', config: {entity_category: 'diagnostic'}},
            {component: 'raw-thing', config: {}},
        ]}) : json({groups: [{deviceId: 'dev1', area: 'Wohnzimmer'}]}));
        const list = await fetchDiscoveryEntities(fetchFn);
        expect(list.map(e => [e.component, e.__area])).toEqual([['light', 'Wohnzimmer'], ['switch', 'Küche']]);
    });

    it('survives a registry without the groups endpoint and reports a failing one', async () => {
        const list = await fetchDiscoveryEntities(async url => (url.endsWith('/devices')
            ? json({devices: [{component: 'light', config: {device: {suggested_area: 'Bad'}}}]})
            : {ok: false, json: async () => ({})}));
        expect(list[0].__area).toBe('Bad');
        await expect(fetchDiscoveryEntities(async () => ({ok: false, status: 503}))).rejects.toThrow('HTTP 503');
    });

    it('installs the helpers', () => {
        const target = {};
        installDiscoveryApi(target);
        expect(Object.keys(target.discovery).sort()).toEqual(['entities', 'knownComponents', 'label', 'resolveElementTag', 'stamp']);
        expect(target.discovery.knownComponents()).toContain('light');
        expect(target.discovery.resolveElementTag('light', 'testfam', '')).toBeNull();
        customElements.define('feezal-element-testfam-light', class extends HTMLElement {});
        expect(target.discovery.resolveElementTag('light', 'testfam', '')).toBe('feezal-element-testfam-light');
    });
});
