/**
 * The Generate wizard's "3D house" choice: a Sweet Home 3D file is imported in the worker, stored in the site's
 * assets, the import report is shown, the imported rooms are matched to the discovered areas by name (a room
 * without a match is assigned by hand), and the house element is placed on the current view with the asset as
 * `src` and the devices bound to its rooms, doors, windows and lamps.
 *
 * The house is the synthetic one of test/fixtures/house-3d; the server is a mocked fetch.
 */
import {describe, it, expect, beforeEach, afterEach} from 'vitest';
import '@feezal/feezal-element-basic-house-3d';
import '@feezal/feezal-element-glass-light';
import '@feezal/feezal-element-glass-contact';
import '@feezal/feezal-element-glass-switch';
import '../src/feezal-generate-dialog.js';
import {syntheticHome} from '../test/fixtures/house-3d/homes.js';
import {fakeConnection, until} from './helpers.js';

// these tests count frames and pick their tier themselves: no tier probe (it has its own tests)
customElements.get('feezal-element-basic-house-3d').autoProbe = false;

const PKGS = ['@feezal/feezal-element-glass-light', '@feezal/feezal-element-glass-contact', '@feezal/feezal-element-glass-switch'];

const device = (id, area) => ({identifiers: [id], name: id, ...(area ? {suggested_area: area} : {})});
const ENTITIES = [
    {component: 'light', discovery_id: 'lamp', config: {name: 'Floor lamp', command_topic: 'h/lamp/set', state_topic: 'h/lamp', device: device('d-lamp', 'Living')}},
    {component: 'binary_sensor', discovery_id: 'door', config: {name: 'Front door', device_class: 'door', state_topic: 'h/door', device: device('d-door', 'Living')}},
    {component: 'switch', discovery_id: 'fan', config: {name: 'Fan', command_topic: 'h/fan/set', state_topic: 'h/fan', device: device('d-fan', 'Sleeping room')}},
    {component: 'switch', discovery_id: 'radio', config: {name: 'Radio', command_topic: 'h/radio/set', state_topic: 'h/radio', device: device('d-radio', 'Bedroom')}},
    {component: 'switch', discovery_id: 'nowhere', config: {name: 'Loose plug', command_topic: 'h/plug/set', device: device('d-plug')}},
];

let view;
let posted;
let realFetch;

function mockServer({discovery = true} = {}) {
    posted = [];
    window.fetch = async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        if (url.startsWith('/api/assets/') && init.method === 'POST') {
            posted.push({url, type: init.headers?.['Content-Type'], bytes: init.body?.byteLength});
            return new Response('{}', {status: 201});
        }
        if (url.startsWith('/api/discovery/devices')) {
            return discovery ? Response.json({devices: ENTITIES}) : new Response('', {status: 503});
        }
        if (url.startsWith('/api/discovery/device-groups')) return Response.json({groups: []});
        return new Response('', {status: 404});
    };
}

async function openHouseStage() {
    const dlg = document.createElement('feezal-generate-dialog');
    document.body.append(dlg);
    await dlg.updateComplete;
    dlg._stage = 'tiles';
    await dlg.updateComplete;
    const tile = [...dlg.renderRoot.querySelectorAll('.tile')].find(t => t.querySelector('.t-title').textContent === 'SourHouse 3D');
    expect(tile).toBeTruthy();
    tile.click();
    await dlg.updateComplete;
    expect(dlg._stage).toBe('house');
    return dlg;
}

async function importSynthetic(dlg) {
    await dlg._houseImport(new File([syntheticHome()], 'My house.sh3d'));
    await dlg.updateComplete;
    expect(dlg._house.phase).toBe('review');
}

describe('Generate — 3D house', () => {
    beforeEach(() => {
        realFetch = window.fetch;
        document.body.innerHTML = '';
        view = document.createElement('div');
        view.setAttribute('name', 'Home');
        Object.defineProperty(view, 'clientWidth', {value: 1200, configurable: true});
        document.body.append(view);
        window.feezal = {
            elements: PKGS, view, siteName: 'default', isEditor: true, connection: fakeConnection(),
            editor: {initElem() {}},
            app: {change() { window.feezal.__changes = (window.feezal.__changes || 0) + 1; }},
            __changes: 0,
        };
    });
    afterEach(() => {
        window.fetch = realFetch;
        document.body.innerHTML = '';
    });

    it('imports the file, stores the model, reports it and matches rooms to areas by name', async () => {
        mockServer();
        const dlg = await openHouseStage();
        expect(dlg.renderRoot.querySelector('.house-file')).toBeTruthy();
        await importSynthetic(dlg);

        expect(posted).toHaveLength(1);
        expect(posted[0].url).toMatch(/^\/api\/assets\/default\?category=site&path=house-3d%2FMy-house-[a-z0-9]+\.glb$/);
        expect(posted[0].type).toBe('model/gltf-binary');
        expect(posted[0].bytes).toBeGreaterThan(1000);
        expect(dlg._house.src).toMatch(/^\/assets\/default\/house-3d\/My-house-[a-z0-9]+\.glb$/);

        const report = dlg.renderRoot.querySelector('.house-report').textContent.replace(/\s+/g, ' ');
        expect(report).toContain('Ground floor');
        expect(report).toContain('Upper floor');
        expect(report).toMatch(/3 rooms/);
        expect(report).toMatch(/1 lamp\b/);
        expect(report).toMatch(/triangles/);

        const rows = [...dlg.renderRoot.querySelectorAll('.house-room')];
        expect(rows.map(r => r.querySelector('.hr-name').textContent).sort()).toEqual(['Bedroom', 'Living', 'Terrace']);
        const area = name => dlg._house.rooms.find(r => r.name === name).area;
        expect(area('Living')).toBe('Living');
        expect(area('Bedroom')).toBe('Bedroom');
        expect(area('Terrace')).toBe('');
        expect(dlg.renderRoot.querySelector('.review-hint').textContent).toMatch(/1\s*without a match/);
    }, 30000);

    it('places the house with the asset and the devices bound; a room without a match is assigned by hand', async () => {
        mockServer();
        const dlg = await openHouseStage();
        await importSynthetic(dlg);

        // The manual step: the terrace has no area of its name; filter the area picker and take one with Enter.
        const picker = dlg.renderRoot.querySelector('.house-room[data-room="room-terrace"] feezal-search-select');
        const input = picker.renderRoot.querySelector('input');
        input.focus();
        input.value = 'sleep';
        input.dispatchEvent(new Event('input'));
        await picker.updateComplete;
        expect(picker.matches.map(o => o.value)).toEqual(['Sleeping room']);
        input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
        await dlg.updateComplete;
        expect(dlg._house.rooms.find(r => r.id === 'room-terrace').area).toBe('Sleeping room');

        [...dlg.renderRoot.querySelectorAll('sl-button')].find(b => b.textContent.includes('Place the house')).click();
        await dlg.updateComplete;

        const house = view.querySelector('feezal-element-basic-house-3d');
        expect(house).toBeTruthy();
        expect(house.getAttribute('src')).toBe(dlg._house.src);
        expect(house.getAttribute('panel-family')).toBe('glass');
        expect(house.style.left).toBeTruthy();
        expect(window.feezal.__changes).toBe(1);

        const b = JSON.parse(house.getAttribute('bindings'));
        expect(b.rooms['room-living'].area).toBe('Living');
        expect(b.rooms['room-terrace'].area).toBe('Sleeping room');
        const by = id => b.devices.find(d => d.discovery === id);
        expect(by('lamp')).toMatchObject({fn: 'light', nodes: ['lamp-1'], room: 'room-living', tag: 'feezal-element-glass-light'});
        expect(by('door')).toMatchObject({fn: 'contact', nodes: ['door-front'], room: 'room-living'});
        expect(by('fan')).toMatchObject({fn: 'switch', room: 'room-terrace'});
        expect(by('radio').fn).toBe('switch');
        expect(by('nowhere')).toBeUndefined();
        expect(by('lamp').attrs.subscribe || by('lamp').attrs['subscribe-state'] || '').toContain('h/lamp');

        expect(dlg._stage).toBe('result');
        const summary = dlg.renderRoot.querySelector('.result-ok').textContent.replace(/\s+/g, ' ');
        expect(summary).toMatch(/3 of 3 rooms with an area/);
        expect(summary).toMatch(/4 devices bound/);
        expect(summary).toMatch(/1 without an area/);
    }, 30000);

    it('clearing a matched room leaves it without devices', async () => {
        mockServer();
        const dlg = await openHouseStage();
        await importSynthetic(dlg);
        dlg._houseSetArea(dlg._house.rooms.find(r => r.name === 'Living').id, '');
        dlg._placeHouse();
        const b = JSON.parse(view.querySelector('feezal-element-basic-house-3d').getAttribute('bindings'));
        expect(b.rooms['room-living']).toBeUndefined();
        expect(b.devices.find(d => d.discovery === 'lamp')).toBeUndefined();
    }, 30000);

    it('without discovery the house is placed without devices, and says so', async () => {
        mockServer({discovery: false});
        const dlg = await openHouseStage();
        await importSynthetic(dlg);
        expect(dlg.renderRoot.querySelector('.review-hint').textContent).toMatch(/No discovered devices/);
        expect(dlg.renderRoot.querySelector('.house-room feezal-search-select')).toBeNull();
        expect(dlg.renderRoot.querySelector('.house-room .hr-area-none')).toBeTruthy();
        dlg._placeHouse();
        const house = view.querySelector('feezal-element-basic-house-3d');
        expect(house.getAttribute('src')).toBe(dlg._house.src);
        expect(house.hasAttribute('bindings')).toBe(false);
    }, 30000);

    it('"Use the demo house" imports the house that ships with the element', async () => {
        mockServer();
        const dlg = await openHouseStage();
        const btn = dlg.renderRoot.querySelector('.house-demo');
        expect(btn.textContent).toContain('Use the demo house');
        await dlg._houseDemo();
        await dlg.updateComplete;
        expect(dlg._house.phase).toBe('review');
        expect(dlg._house.report.counts).toMatchObject({rooms: 11, doors: 9, windows: 13, lights: 11});
        expect(posted).toHaveLength(1);
        expect(posted[0].url).toMatch(/path=house-3d%2Fdemo-house-[a-z0-9]+\.glb$/);
        expect(dlg.renderRoot.textContent).toContain('Living room');
        expect(dlg.renderRoot.querySelector('.house-note')).toBeNull();
    }, 30000);

    it('a .sh3d gets the note that its import goes away, with a link to SourHouse3D', async () => {
        mockServer();
        const dlg = await openHouseStage();
        expect(dlg.renderRoot.querySelector('.house-note')).toBeNull();
        await importSynthetic(dlg);
        const note = dlg.renderRoot.querySelector('.house-note');
        expect(note.textContent).toContain('next major version');
        expect(note.querySelector('a').href).toBe('https://github.com/feezal/SourHouse3D');
        dlg._chooseHouse(); // another file: a fresh start
        await dlg.updateComplete;
        expect(dlg.renderRoot.querySelector('.house-note')).toBeNull();
    }, 30000);

    it('a file that is not a Sweet Home 3D file shows the error and stays on the file step', async () => {
        mockServer();
        const dlg = await openHouseStage();
        await dlg._houseImport(new File([new Uint8Array([1, 2, 3])], 'broken.sh3d'));
        await dlg.updateComplete;
        expect(dlg._house.phase).toBe('pick');
        expect(dlg.renderRoot.querySelector('.newsite-err').textContent.length).toBeGreaterThan(0);
        expect(posted).toHaveLength(0);
        await until(() => dlg.renderRoot.querySelector('.house-file'));
    }, 30000);
});
