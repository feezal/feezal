/**
 * feezal-element-basic-house-3d, "it is alive": bound devices drive the 3D house (lamps glow and light their room,
 * doors and windows open and tilt, blinds lower, switched devices glow, locks show their state), taps and long
 * presses act on them (locks and garage doors ask first), a room opens its side panel (generated cards or the
 * room's own view), the summary counts and switches everything off, the room layers (temperature, presence), and
 * the sun with shadows by tier.
 *
 * The house is the synthetic one of test/fixtures/house-3d; the MQTT traffic goes through the fake connection.
 */
import {describe, it, expect, beforeAll, beforeEach, afterEach} from 'vitest';
import {Box3, Vector3} from 'three';
import '@feezal/feezal-element-basic-house-3d';
import '@feezal/feezal-element-glass-light';
import {importSh3d} from '@feezal/feezal-element-basic-house-3d/import/import.js';
import {serializeBindings} from '@feezal/feezal-element-basic-house-3d/bindings.js';
import {syntheticHome} from '../test/fixtures/house-3d/homes.js';
import {NATURAL} from '@feezal/feezal-element-basic-house-3d/runtime/natural.js';
import {setupFeezal, until} from './helpers.js';
import '../src/feezal-search-select.js';

// these tests count frames and pick their tier themselves: no tier probe (it has its own tests)
customElements.get('feezal-element-basic-house-3d').autoProbe = false;

const hasWebgl2 = (() => {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch {
        return false;
    }
})();

let houseUrl;
beforeAll(async () => {
    const res = await importSh3d(syntheticHome(), {sourceName: 'synthetic.sh3d'});
    houseUrl = URL.createObjectURL(new Blob([res.glb], {type: 'model/gltf-binary'}));
});

const BINDINGS = {
    rooms: {'room-living': {area: 'Living'}},
    devices: [
        {id: 'lamp', fn: 'light', node: 'lamp-1', room: 'room-living', tag: 'feezal-element-glass-light', label: 'Floor lamp',
            attrs: {'payload-mode': 'separate', subscribe: 'test/lamp', publish: 'test/lamp/set', 'publish-state': 'test/lamp/set', 'subscribe-brightness': 'test/lamp/level', mode: 'brightness', 'payload-on': 'ON', 'payload-off': 'OFF'}},
        {id: 'door', fn: 'contact', node: 'door-front', room: 'room-living', tag: 'feezal-element-glass-contact', label: 'Front door contact',
            attrs: {subscribe: 'test/door', 'payload-open': 'OPEN', 'payload-tilted': 'TILTED'}},
        {id: 'lock', fn: 'lock', node: 'door-front', room: 'room-living', tag: 'feezal-element-glass-lock', label: 'Front door',
            attrs: {subscribe: 'test/lock', publish: 'test/lock/set'}},
        {id: 'blind', fn: 'blind', node: 'window-upper', tag: 'feezal-element-glass-cover', label: 'Bedroom blind',
            attrs: {'payload-mode': 'separate', 'subscribe-position': 'test/blind/pos', 'publish-command': 'test/blind/set'}},
        {id: 'tv', fn: 'switch', node: 'chair-3', room: 'room-living', label: 'TV', attrs: {subscribe: 'test/tv', publish: 'test/tv/set', 'payload-on': 'ON', 'payload-off': 'OFF'}},
        {id: 'temp', fn: 'temperature', room: 'room-living', component: 'sensor', label: 'Temperature', attrs: {subscribe: 'test/temp'}},
        {id: 'motion', fn: 'presence', room: 'room-living', label: 'Motion', attrs: {subscribe: 'test/motion', 'payload-active': 'ON'}},
    ],
};

let el, conn;
beforeEach(() => {
    conn = setupFeezal().connection;
    localStorage.removeItem('feezal-house-3d-quality');
    localStorage.removeItem('feezal-house-3d-shadows');
});
afterEach(() => {
    el?.remove();
    el = null;
});

async function show(attrs = {}) {
    el = document.createElement('feezal-element-basic-house-3d');
    el.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:360px';
    el.setAttribute('src', houseUrl);
    el.setAttribute('bindings', serializeBindings(BINDINGS));
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    document.body.append(el);
    await until(() => ['ready', 'error', 'nowebgl'].includes(el._status), {timeout: 20000});
    await el.updateComplete;
}

const view = () => el._view;
const layer = () => view().stateLayer;
const overlays = name => layer().overlays.filter(o => o.name.startsWith(name));
const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
const deliver = async (topic, payload) => {
    conn.deliver(topic, payload);
    await frame();
};
const published = topic => conn.published.filter(p => p.topic === topic).map(p => p.payload);

describe.runIf(hasWebgl2)('bindings drive the house', () => {
    it('wires one controller per binding and indexes the rooms and pieces', async () => {
        await show();
        expect(el._status).toBe('ready');
        expect(el.devices.map(d => d.id)).toEqual(BINDINGS.devices.map(d => d.id));
        const idx = el.houseIndex;
        expect(idx.room('room-living')).toMatchObject({name: 'Living', storey: 0});
        expect(idx.piece('lamp-1')).toMatchObject({kind: 'light', room: 'room-living'});
        // the front door stands in the wall between the living room and outside
        expect(idx.piece('door-front').rooms).toContain('room-living');
    });

    it('a lamp that is on glows, throws a pool and tints its room; off removes it all', async () => {
        await show();
        await deliver('test/lamp', 'ON');
        await deliver('test/lamp/level', '50');
        expect(el.devices[0].state).toMatchObject({on: true});
        expect(overlays('glow').length).toBe(1);
        expect(overlays('pool').length).toBe(1);
        expect(overlays('tint:room-living').length).toBe(1);
        const lamp = layer().pieceMeshes('lamp-1');
        expect(lamp.length).toBeGreaterThan(0);
        expect(lamp.some(m => m.material.emissive && m.material.emissive.getHex() !== 0)).toBe(true);
        await deliver('test/lamp', 'OFF');
        expect(overlays('glow').length).toBe(0);
        expect(overlays('tint:').length).toBe(0);
        expect(lamp.every(m => !m.material.emissive || m.material.emissive.getHex() === 0)).toBe(true);
    });

    it('a switch on a lamp lights it like a light, read from a JSON state; a lamp two devices drive glows when either is on', async () => {
        const relay = {id: 'relay', fn: 'switch', nodes: ['lamp-1'], room: 'room-living', label: 'Relay',
            attrs: {subscribe: 'test/relay', publish: 'test/relay/set', 'payload-on': 'true', 'payload-off': 'false'}};
        await show({bindings: serializeBindings({...BINDINGS, devices: [...BINDINGS.devices, relay]})});
        const lit = () => layer().pieceMeshes('lamp-1').some(m => m.material.emissive && m.material.emissive.getHex() !== 0);
        await deliver('test/lamp', 'OFF');
        await deliver('test/relay', {val: true, ts: 1}); // the connection hands JSON over parsed
        expect(el.devices.find(d => d.id === 'relay').state.on).toBe(true);
        expect(lit()).toBe(true);
        expect(overlays('pool').length).toBe(1);
        expect(overlays('tint:room-living').length).toBe(1);
        expect(el.renderRoot.querySelector('.summary').textContent).toContain('1 light on');
        // the bulb behind it on as well, then the relay off: still lit by the light
        await deliver('test/lamp', 'ON');
        await deliver('test/relay', {val: false, ts: 2});
        expect(lit()).toBe(true);
        await deliver('test/lamp', 'OFF');
        expect(lit()).toBe(false);
        expect(overlays('pool').length).toBe(0);
        // a tap on the lamp toggles the light first (the piece's light), as before
        el.tap({piece: 'lamp-1', room: 'room-living'});
        expect(published('test/lamp/set')).toEqual(['ON']);
    });

    it('a door opens and a window tilts about their hinges', async () => {
        await show();
        const leaf = layer()._leafNodes(layer().index.piece('door-front'))[0];
        const rest = leaf.quaternion.clone();
        const pivot = leaf.getWorldPosition(new Vector3());
        const centre = () => (leaf.updateMatrixWorld(true), new Box3().setFromObject(leaf).getCenter(new Vector3()));
        // closed, the leaf spans the opening along the wall (+x from its hinge at the left)
        expect(centre().x - pivot.x).toBeGreaterThan(0.3);
        await deliver('test/door', 'OPEN');
        expect(leaf.quaternion.angleTo(rest)).toBeCloseTo(Math.PI / 2, 2);
        // open, it stands out of the wall towards the side the sash swings to: the piece's front (+z here)
        expect(centre().z - pivot.z).toBeGreaterThan(0.3);
        expect(Math.abs(centre().x - pivot.x)).toBeLessThan(0.1);
        // the first state is shown as it is; a change turns the leaf (animated)
        await deliver('test/door', 'TILTED');
        await until(() => !layer().animating, {timeout: 3000});
        expect(leaf.quaternion.angleTo(rest)).toBeCloseTo((12 * Math.PI) / 180, 2);
        // tilted, its top leans to the same side
        leaf.updateMatrixWorld(true);
        const box = new Box3().setFromObject(leaf);
        expect(box.max.z - pivot.z).toBeGreaterThan(0.1);
        await deliver('test/door', 'CLOSED');
        await until(() => !layer().animating, {timeout: 3000});
        expect(leaf.quaternion.angleTo(rest)).toBeCloseTo(0, 4);
    });

    it('a blind lowers a pane by its position; a switched device glows; an unlocked lock shows', async () => {
        await show();
        await deliver('test/blind/pos', '25');
        const pane = overlays('pane:window-upper')[0];
        expect(pane).toBeTruthy();
        const window = layer().index.piece('window-upper');
        expect(pane.geometry.parameters.height).toBeCloseTo(window.size[1] * 0.75, 3);
        // in its own colour in every look, also in those that take the colours from the model (a pane has none: black)
        for (const look of ['clay', 'colors', 'natural']) {
            el.setAttribute('look', look);
            await el.updateComplete;
            await frame();
            const {material, geometry} = overlays('pane:window-upper')[0];
            expect(material.color.getHex()).not.toBe(0);
            expect(material.vertexColors && !geometry.attributes.color).toBe(false);
            if (look === 'natural') expect(`#${material.color.getHexString()}`).toBe(NATURAL.blind); // not the theme's
        }
        await deliver('test/blind/pos', '100');
        expect(overlays('pane:').length).toBe(0);
        await deliver('test/tv', 'ON');
        expect(layer().pieceMeshes('chair-3').some(m => m.material.emissive?.getHex())).toBe(true);
        await deliver('test/lock', 'UNLOCKED');
        const leaf = layer()._leafNodes(layer().index.piece('door-front'))[0];
        const meshes = [];
        leaf.traverse(o => o.isMesh && !o.userData.originalMaterial?.transparent && meshes.push(o));
        expect(meshes.some(m => m.userData.tinted)).toBe(true);
    });

    it('the room layers: temperature and presence colour the room', async () => {
        await show({layer: 'temperature', 'temperature-range': '18,24'});
        await deliver('test/temp', '17');
        const cold = overlays('tint:room-living')[0].material.color.clone();
        await deliver('test/temp', '26');
        const warm = overlays('tint:room-living')[0].material.color.clone();
        expect(cold.b).toBeGreaterThan(cold.r);
        expect(warm.r).toBeGreaterThan(warm.b);
        el.setAttribute('layer', 'presence');
        await el.updateComplete;
        await deliver('test/motion', 'OFF');
        expect(overlays('tint:').length).toBe(0);
        await deliver('test/motion', 'ON');
        expect(overlays('tint:room-living').length).toBe(1);
    });
});

describe.runIf(hasWebgl2)('taps, long presses, the panel and the summary', () => {
    it('a tap on the lamp in the 3D view toggles it', async () => {
        await show({start: 'ground'});
        await until(() => !view().anim);
        await frame();
        const src = layer().index.piece('lamp-1').lightSources[0].position;
        const [x, y] = view().screenPoint(src);
        const hit = view().pick(x, y);
        expect(hit.piece).toBe('lamp-1');
        expect(hit.room).toBe('room-living');
        el.tap(hit);
        expect(published('test/lamp/set')).toEqual(['ON']);
    });

    it('a lock asks first; Cancel sends nothing, the action sends the command', async () => {
        await show();
        await deliver('test/lock', 'LOCKED');
        el.tap({piece: 'door-front', room: 'room-living'});
        await el.updateComplete;
        const dlg = el.renderRoot.querySelector('.confirm');
        expect(dlg.textContent).toContain('Unlock Front door?');
        dlg.querySelector('button').click(); // Cancel
        await el.updateComplete;
        expect(el.renderRoot.querySelector('.confirm')).toBeNull();
        expect(published('test/lock/set')).toEqual([]);
        el.tap({piece: 'door-front'});
        await el.updateComplete;
        el.renderRoot.querySelector('.confirm button.go').click();
        expect(published('test/lock/set')).toEqual(['UNLOCK']);
    });

    it('a tap on a room opens its panel with a card per device; a long press opens the details of a piece', async () => {
        await show({start: 'ground'});
        el.tap({storey: 'ground', room: 'room-living', piece: null});
        await el.updateComplete;
        await frame();
        const panel = el.renderRoot.querySelector('.panel');
        expect(panel.querySelector('h2').textContent).toBe('Living');
        const body = panel.querySelector('.panel-body');
        // the lamp as the glass card it was bound with; the others as plain rows (their families are not loaded)
        expect(body.querySelector('feezal-element-glass-light')?.getAttribute('subscribe')).toBe('test/lamp');
        expect([...body.querySelectorAll('.row .label')].map(n => n.textContent)).toEqual(expect.arrayContaining(['Front door', 'TV', 'Temperature']));
        el.closePanel();
        await el.updateComplete;
        el.longPress({piece: 'door-front', room: 'room-living'});
        await el.updateComplete;
        await frame();
        const rows = [...el.renderRoot.querySelectorAll('.panel-body .row .label')].map(n => n.textContent);
        expect(rows).toEqual(['Front door contact', 'Front door']);
    });

    it("a room's own view replaces the generated panel", async () => {
        const site = document.createElement('feezal-site');
        site.innerHTML = '<feezal-view name="living-panel"><div class="mine">my panel</div></feezal-view>';
        document.body.append(site);
        window.feezal.site = site;
        await show({bindings: serializeBindings({...BINDINGS, rooms: {'room-living': {area: 'Living', view: 'living-panel'}}})});
        el.openPanel({room: 'room-living'});
        await el.updateComplete;
        await frame();
        expect(el.renderRoot.querySelector('.panel-body .mine')?.textContent).toBe('my panel');
        site.remove();
    });

    it('the summary counts per house and storey, and "All off" switches off after asking', async () => {
        await show();
        await deliver('test/lamp', 'ON');
        await deliver('test/tv', 'ON');
        await deliver('test/door', 'OPEN');
        await deliver('test/lock', 'UNLOCKED');
        await el.updateComplete;
        const text = () => el.renderRoot.querySelector('.summary').textContent.replace(/\s+/g, ' ');
        expect(text()).toContain('1 light on · 1 device on · 1 open · 1 unlocked');
        el.setState('upper', {animate: false});
        await el.updateComplete;
        expect(text()).toContain('All off, all closed');
        el.setState('house', {animate: false});
        await el.updateComplete;
        el.renderRoot.querySelector('.summary button').click();
        await el.updateComplete;
        expect(el.renderRoot.querySelector('.confirm').textContent).toContain('Switch off 2 lights and devices in the house?');
        el.renderRoot.querySelector('.confirm button.go').click();
        expect(published('test/lamp/set')).toEqual(['OFF']);
        expect(published('test/tv/set')).toEqual(['OFF']);
    });

    it('does nothing on taps in the editor', async () => {
        window.feezal.isEditor = true;
        await show();
        el._onViewEvent({type: 'tap', piece: 'lamp-1', room: 'room-living'});
        expect(conn.published).toEqual([]);
    });
});

describe.runIf(hasWebgl2)('the room view: a tap on a room flies into it', () => {
    const settled = () => until(() => !view().anim, {timeout: 5000});
    /** A point of the screen on the room's floor, with no piece over it. */
    function floorPoint(roomId) {
        const room = layer().index.room(roomId);
        const xs = room.polygon.map(p => p[0]), zs = room.polygon.map(p => p[1]);
        for (let fx = 0.15; fx < 0.9; fx += 0.1) {
            for (let fz = 0.15; fz < 0.9; fz += 0.1) {
                const x = Math.min(...xs) + (Math.max(...xs) - Math.min(...xs)) * fx;
                const z = Math.min(...zs) + (Math.max(...zs) - Math.min(...zs)) * fz;
                const pt = view().screenPoint([x, room.floorElevation, z]);
                if (!pt) continue;
                const hit = view().pick(...pt);
                if (hit.room === roomId && !hit.piece) return pt;
            }
        }
        throw new Error('no free floor in ' + roomId);
    }
    /** A real tap: pointer down and up on the canvas. */
    function tapAt([x, y]) {
        const c = view().renderer.domElement;
        const o = {clientX: x, clientY: y, pointerId: 7, button: 0, bubbles: true};
        c.dispatchEvent(new PointerEvent('pointerdown', o));
        c.dispatchEvent(new PointerEvent('pointerup', o));
    }
    const inside = ([x, z], poly) => {
        let hit = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const [xi, zi] = poly[i], [xj, zj] = poly[j];
            if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
        }
        return hit;
    };
    /** Is a wall point cut away: on the room's sides towards the camera, away from it, beside it, beyond it. */
    function cutWalls(room) {
        const u = view()._cutU;
        const d = [u.fzD.value.x, u.fzD.value.y];
        const f = [u.fzF.value.x, u.fzF.value.y];
        const along = room.polygon.map(([x, z]) => (x - f[0]) * d[0] + (z - f[1]) * d[1]);
        const across = room.polygon.map(([x, z]) => (x - f[0]) * d[1] - (z - f[1]) * d[0]);
        const at = (s, t, y) => view()._isCut(new Vector3(f[0] + d[0] * s + d[1] * t, room.floorElevation + y, f[1] + d[1] * s - d[0] * t));
        return {
            near: at(Math.max(...along) + 0.05, 0, 2),
            nearLow: at(Math.max(...along) + 0.05, 0, 0.5),
            far: at(Math.min(...along) - 0.05, 0, 2),
            side: at(0.3, Math.max(...across) + 0.05, 2),
            behind: at(Math.min(...along) - 1.5, 0, 2),
        };
    }
    const pressed = () => [...el.renderRoot.querySelectorAll('.bar button')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent.trim());

    it('a tap on the floor swings into the room, cuts the walls low, dims the rest and opens the panel; Close swings back', async () => {
        await show({start: 'ground'});
        await settled();
        await frame();
        const states = [];
        el.addEventListener('feezal-house-3d-state', e => states.push(e.detail.state));
        const before = view().camera.position.clone();
        tapAt(floorPoint('room-living'));
        expect(el.state).toBe('room:room-living');
        expect(view().anim).toBeTruthy(); // a swing, not a cut
        expect(view().anim.dur).toBeGreaterThanOrEqual(700);
        expect(view().anim.dur).toBeLessThanOrEqual(900);
        await settled();
        await el.updateComplete;
        const room = layer().index.room('room-living');
        const t = view()._lastView.target;
        expect(inside([t[0], t[2]], room.polygon)).toBe(true);
        expect(t[1]).toBeGreaterThanOrEqual(room.floorElevation);
        expect(t[1]).toBeLessThan(room.floorElevation + 1);
        // steeper than the house, not straight down; closer than the storey view
        const d = view().camera.position.clone().sub(new Vector3(...t));
        const elevation = (Math.asin(d.y / d.length()) * 180) / Math.PI;
        expect(elevation).toBeGreaterThan(45);
        expect(elevation).toBeLessThan(75);
        expect(view().camera.position.distanceTo(before)).toBeGreaterThan(0.5);
        // only the walls between the camera and the room are cut low; the others keep their full height
        expect(view()._cutH).toBeCloseTo(room.floorElevation + 1.05, 2);
        const wallsAt = cutWalls(room);
        expect(wallsAt.near).toBe(true); // the room's wall on the camera's side, above the cut
        expect(wallsAt.nearLow).toBe(false); // … below it
        expect(wallsAt.far).toBe(false); // the wall opposite
        expect(wallsAt.side).toBe(false); // a side wall
        expect(wallsAt.behind).toBe(false); // a wall beyond the room, away from the camera
        // the cut is in the walls' and openings' shaders, not in the furniture's
        expect(view()._materialSet(0).wall.customProgramCacheKey()).toBe('fz-room-cut');
        expect(view()._materialSet(0).opening.customProgramCacheKey()).toBe('fz-room-cut');
        expect(view()._materialSet(0).furniture.customProgramCacheKey()).not.toBe('fz-room-cut');
        // turning the camera in the room moves the cut with it: from the other side, the other wall is in the way
        const u = view()._cutU;
        const facing = [u.fzD.value.x, u.fzD.value.y];
        const cam = view().camera.position.clone();
        const behindCam = new Vector3(2 * u.fzF.value.x - cam.x, cam.y, 2 * u.fzF.value.y - cam.z);
        view()._aimCut(behindCam);
        expect(u.fzD.value.x * facing[0] + u.fzD.value.y * facing[1]).toBeCloseTo(-1, 3);
        const turned = cutWalls(room);
        view()._aimCut(cam);
        expect(turned.near).toBe(true); // the wall now on the camera's side
        expect(turned.far).toBe(false); // the one that was cut before
        expect(layer().focusId).toBe('room-living');
        expect(view().info.meshes.filter(m => m.kind === 'ceilings' && m.storey === 0).every(m => !m.mesh.visible)).toBe(true);
        expect(el.renderRoot.querySelector('.panel h2').textContent).toBe('Living');
        expect(pressed()).toEqual(['Ground floor / Garden']);
        expect(states).toEqual(['room:room-living']);
        // closing the panel swings back to the storey; the cut goes up again
        el.renderRoot.querySelector('.panel header button').click();
        await el.updateComplete;
        expect(el.state).toBe('ground');
        await settled();
        expect(view()._cutH).toBeNull();
        expect(view()._cutU.fzOn.value).toBe(0);
        expect(cutWalls(room).near).toBe(false);
        expect(layer().focusId).toBeNull();
        expect(el.renderRoot.querySelector('.panel')).toBeNull();
        expect(states).toEqual(['room:room-living', 'ground']);
    });

    it('from the house view it goes into the room\'s storey in the same movement; Escape returns to the house', async () => {
        await show();
        await settled();
        expect(el.state).toBe('house');
        el.tap({storey: 'ground', room: 'room-living', piece: null});
        expect(el.state).toBe('room:room-living');
        await settled();
        await el.updateComplete;
        // the storeys above lifted away
        expect(view().info.storeys[1].nodes.every(n => !n.visible)).toBe(true);
        el.renderRoot.querySelector('.panel').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, composed: true}));
        await el.updateComplete;
        expect(el.state).toBe('house');
        await settled();
        expect(view().info.storeys[1].nodes.every(n => n.visible)).toBe(true);
    });

    const escape = () => {
        (el.renderRoot.activeElement || el.renderRoot.querySelector('.stage')).dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, composed: true}));
        return el.updateComplete;
    };
    /** Turn the camera about its target, as a drag does. */
    const turn = angle => {
        const {controls, camera} = view();
        camera.position.sub(controls.target).applyAxisAngle(new Vector3(0, 1, 0), angle).add(controls.target);
        controls.update();
    };

    it('Escape goes back to the view the user had turned to, again and again', async () => {
        await show({start: 'ground', orbit: 'on'});
        await settled();
        const own = view().camera.position.clone();
        turn(0.7);
        const turned = view().camera.position.clone();
        expect(turned.distanceTo(own)).toBeGreaterThan(1);
        for (let i = 0; i < 2; i++) {
            el.tap({storey: 'ground', room: 'room-living', piece: null});
            await settled();
            await el.updateComplete;
            await escape();
            expect(el.state).toBe('ground');
            await settled();
            expect(view().camera.position.distanceTo(turned)).toBeLessThan(0.05);
        }
        // the storey's button shows the storey's own view
        el.setState('ground');
        await settled();
        expect(view().camera.position.distanceTo(own)).toBeLessThan(0.05);
    });

    it('in a room turned by hand Escape closes the panel and leaves the camera; the next one leaves the room', async () => {
        await show({start: 'ground', orbit: 'on'});
        await settled();
        el.tap({storey: 'ground', room: 'room-living', piece: null});
        await settled();
        await el.updateComplete;
        turn(0.5);
        const turned = view().camera.position.clone();
        await escape();
        expect(el._panel).toBeNull();
        expect(el.state).toBe('room:room-living');
        expect(view().anim).toBeNull();
        expect(view().camera.position.distanceTo(turned)).toBeLessThan(0.01);
        await escape(); // from where the focus is now
        expect(el.state).toBe('ground');
    });

    it('a default view is fitted again to a new size while the user has not turned it', async () => {
        await show({orbit: 'on', start: 'ground'});
        await settled();
        el.setState('house');
        await settled();
        const away = () => view().camera.position.distanceTo(view().controls.target);
        const wide = away();
        el.style.width = '200px';
        await until(() => away() > wide * 1.2, {timeout: 3000});
        turn(0.5);
        const turned = view().camera.position.clone();
        el.style.width = '480px';
        await frame();
        await frame();
        expect(view().camera.position.distanceTo(turned)).toBeLessThan(0.01);
    });

    it('a device in the room still toggles; a tap beside the room swings back', async () => {
        await show({start: 'ground'});
        await settled();
        el.tap({storey: 'ground', room: 'room-living', piece: null});
        await settled();
        await frame();
        const [x, y] = view().screenPoint(layer().index.piece('lamp-1').lightSources[0].position);
        const hit = view().pick(x, y);
        expect(hit.piece).toBe('lamp-1');
        el.tap(hit);
        expect(published('test/lamp/set')).toEqual(['ON']);
        expect(el.state).toBe('room:room-living');
        el.tap({storey: null, room: null, piece: null});
        await el.updateComplete;
        expect(el.state).toBe('ground');
        expect(el._panel).toBeNull();
    });

    it('reduced motion: the camera cuts into the room and back', async () => {
        const orig = window.matchMedia;
        window.matchMedia = q => (q.includes('prefers-reduced-motion') ? {matches: true, media: q, addEventListener() {}, removeEventListener() {}} : orig.call(window, q));
        try {
            await show({start: 'ground'});
            el.tap({storey: 'ground', room: 'room-living', piece: null});
            expect(el.state).toBe('room:room-living');
            expect(view().anim).toBeNull();
            const room = layer().index.room('room-living');
            const t = view()._lastView.target;
            expect(inside([t[0], t[2]], room.polygon)).toBe(true);
            expect(view()._cutH).toBeCloseTo(room.floorElevation + 1.05, 2);
            el.closePanel();
            expect(el.state).toBe('ground');
            expect(view().anim).toBeNull();
            expect(view()._cutH).toBeNull();
        } finally {
            window.matchMedia = orig;
        }
    });

    it('draws frames only during the swing', async () => {
        await show({start: 'ground'});
        await settled();
        await frame();
        el.tap({storey: 'ground', room: 'room-living', piece: null});
        await settled();
        await frame();
        const n = view().frames;
        await new Promise(r => setTimeout(r, 300));
        expect(view().frames).toBe(n);
    });
});

describe.runIf(hasWebgl2)('the sun and its shadows', () => {
    it('stands where the compass and the clock put it, and dims the house at night', async () => {
        await show({sun: 'real'});
        const v = view();
        v.setOptions({now: '2026-06-21T12:00:00Z'});
        v._updateSun();
        expect(v.sunInfo.mode).toBe('real');
        expect(v.sunInfo.elevation).toBeGreaterThan(40);
        const day = v.sun.intensity;
        v.setOptions({now: '2026-06-21T23:30:00Z'});
        v._updateSun();
        expect(v.sunInfo.elevation).toBeLessThan(0);
        expect(v.sun.intensity).toBeLessThan(day / 4);
        el.setAttribute('sun', 'fixed');
        await el.updateComplete;
        expect(v.sunInfo.mode).toBe('fixed');
    });

    it('casts shadows on high, on medium only when the device says so, never on low; only the structure casts', async () => {
        await show({quality: 'low'});
        expect(view().shadowsOn).toBe(false);
        el.setAttribute('quality', 'high');
        await el.updateComplete;
        expect(view().shadowsOn).toBe(true);
        const casters = view().info.meshes.filter(m => m.mesh.castShadow).map(m => m.role);
        expect(new Set(casters)).toEqual(new Set(['wall', 'floor', 'slab', 'ceiling'].filter(r => casters.includes(r))));
        expect(casters).not.toContain('furniture');
        el.setAttribute('quality', 'medium');
        await el.updateComplete;
        expect(view().shadowsOn).toBe(false);
        localStorage.setItem('feezal-house-3d-shadows', 'on');
        el._setShadows('on');
        expect(view().shadowsOn).toBe(true);
    });

    it('draws the shadow map again only when something moved, not for a still house', async () => {
        await show({quality: 'high'});
        await frame();
        const n = view().shadowUpdates;
        view().requestRender();
        await frame();
        expect(view().shadowUpdates).toBe(n);
        el.setState('upper', {animate: false});
        await frame();
        expect(view().shadowUpdates).toBeGreaterThan(n);
    });
});

describe.runIf(hasWebgl2)('the inspector binds devices', () => {
    it('matches rooms to discovery areas, binds the devices with the editor\'s stamp, and edits a binding', async () => {
        const entities = [
            {component: 'light', discovery_id: 'light/lamp', name: 'Lamp', __area: 'Living',
                config: {name: 'Lamp', state_topic: 'z2m/lamp', command_topic: 'z2m/lamp/set', schema: 'json', supported_color_modes: ['brightness']}},
            {component: 'binary_sensor', discovery_id: 'bs/door', name: 'Door contact', __area: 'living',
                config: {name: 'Door contact', device_class: 'door', state_topic: 'z2m/door', payload_on: true}},
            {component: 'switch', discovery_id: 'switch/x', name: 'Plug', __area: '', config: {state_topic: 'z2m/plug'}},
        ];
        const stamped = [];
        window.feezal.discovery = {
            entities: async () => entities,
            resolveElementTag: (component, family) => `feezal-element-${family}-${component === 'binary_sensor' ? 'contact' : component}`,
            stamp: (el, e) => {
                stamped.push(el.localName);
                el.setAttribute('subscribe', e.config.state_topic);
                if (e.config.command_topic) el.setAttribute('publish', e.config.command_topic);
                el.setAttribute('discovery-id', e.discovery_id);
                return true;
            },
            label: e => e.name,
            knownComponents: () => ['light', 'switch', 'binary_sensor'],
        };
        await show({bindings: ''});
        const insp = document.createElement('feezal-element-basic-house-3d-inspector');
        insp.addEventListener('feezal-attribute-changed', e => el.setAttribute(e.detail.name, e.detail.value));
        insp.element = el;
        document.body.append(insp);
        await insp.updateComplete;
        await insp._autoBind();
        await insp.updateComplete;
        // matching only proposes: nothing is bound until it is accepted
        expect(el.bindingDefs.devices).toEqual([]);
        expect(insp.renderRoot.querySelector('.proposal').textContent).toContain('Match proposes 2 devices');
        insp.renderRoot.querySelector('.proposal sl-button.accept').click();
        await insp.updateComplete;
        const b = el.bindingDefs;
        expect(b.rooms['room-living']).toEqual({area: 'Living'});
        expect(b.devices.map(d => [d.label, d.fn, d.node, d.tag])).toEqual([
            ['Lamp', 'light', 'lamp-1', 'feezal-element-glass-light'],
            ['Door contact', 'contact', 'door-front', 'feezal-element-glass-contact'],
        ]);
        expect(b.devices[0].attrs).toEqual({subscribe: 'z2m/lamp', publish: 'z2m/lamp/set'});
        expect(b.devices[0].discovery).toBe('light/lamp');
        expect(insp._bindReport).toMatchObject({added: 2, withoutArea: 1});
        expect(insp.renderRoot.querySelector('.proposal')).toBeNull();
        // the element went live with them
        expect(el.devices.map(d => d.id)).toEqual(['d1', 'd2']);
        // by hand: the plug into the living room, then on the room as a whole, then removed
        insp._addDevice('room-living', 'switch/x');
        await insp.updateComplete;
        expect(el.bindingDefs.devices.at(-1)).toMatchObject({label: 'Plug', fn: 'switch', room: 'room-living'});
        insp._saveBindings(x => (x.devices = x.devices.filter(d => d.label !== 'Plug')));
        insp._setRoom('room-living', 'view', 'living-panel');
        expect(el.bindingDefs.rooms['room-living']).toEqual({area: 'Living', view: 'living-panel'});
        insp.remove();
        delete window.feezal.discovery;
    });

    it('a device drives several pieces: chips, "+ piece", a piece refused that another light drives, pick in the house', async () => {
        const two = {rooms: {}, devices: [
            {id: 'lamp', fn: 'light', node: 'lamp-1', room: 'room-living', label: 'Floor lamp', attrs: {subscribe: 'test/lamp', publish: 'test/lamp/set'}},
            {id: 'other', fn: 'light', room: 'room-living', label: 'Other light', attrs: {subscribe: 'test/other'}},
        ]};
        await show({bindings: serializeBindings(two), start: 'ground'});
        const insp = document.createElement('feezal-element-basic-house-3d-inspector');
        insp.addEventListener('feezal-attribute-changed', e => el.setAttribute(e.detail.name, e.detail.value));
        insp.element = el;
        document.body.append(insp);
        await insp.updateComplete;
        const row = id => insp.renderRoot.querySelector(`.pieces[data-device="${id}"]`);
        const chips = id => [...row(id).querySelectorAll('.chip[data-piece]')].map(c => c.dataset.piece);
        const nodes = id => el.bindingDefs.devices.find(d => d.id === id).nodes;
        // the old single node reads as one chip
        expect(chips('lamp')).toEqual(['lamp-1']);
        expect(row('other').textContent).toContain('the room');
        // "+ piece": the fitting pieces first, then the rest; type and Enter
        const add = row('lamp').querySelector('feezal-search-select.add-piece');
        // with pieces bound, the list starts with the way back to the whole room
        expect(add.options[0]).toMatchObject({label: 'The whole room', group: 'Room'});
        expect(add.options[1].group).toBe('Elsewhere in this room'); // the only lamp is taken by this device already
        const input = add.renderRoot.querySelector('input');
        input.focus();
        input.value = 'chair';
        input.dispatchEvent(new Event('input'));
        await add.updateComplete;
        input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
        await insp.updateComplete;
        expect(nodes('lamp')).toHaveLength(2);
        expect(nodes('lamp')[0]).toBe('lamp-1');
        expect(el.bindingDefs.devices.find(d => d.id === 'lamp').nodes[1]).toMatch(/^chair/);
        // written as a list
        expect(JSON.parse(el.getAttribute('bindings')).devices[0].nodes).toEqual(nodes('lamp'));
        // × takes one off
        row('lamp').querySelector('.chip[data-piece="lamp-1"] .chip-x').click();
        await insp.updateComplete;
        expect(chips('lamp')).toEqual([nodes('lamp')[0]]);
        expect(nodes('lamp')).not.toContain('lamp-1');
        // the other light takes lamp-1; then the first may not have it back
        insp._togglePiece('other', 'lamp-1');
        await insp.updateComplete;
        expect(nodes('other')).toEqual(['lamp-1']);
        expect(insp._togglePiece('lamp', 'lamp-1')).toBe(false);
        await insp.updateComplete;
        expect(insp.renderRoot.querySelector('.error').textContent).toMatch(/already follows "Other light"/);
        expect(nodes('lamp')).not.toContain('lamp-1');

        // pick in the house: live on the canvas, the pieces marked, a tap adds or takes off
        const chair = nodes('lamp')[0];
        row('lamp').querySelector('sl-button.pick').click();
        await insp.updateComplete;
        expect(el.picking).toBe(true);
        expect(el.hasAttribute('feezal-interactive')).toBe(true);
        await frame();
        const glows = id => layer().pieceMeshes(id).some(m => m.material.emissive?.getHex());
        expect(glows(chair)).toBe(true);
        expect(el.renderRoot.querySelector('.editing.picking').textContent).toContain('Floor lamp');
        // a tap on a piece the other light drives is refused; a tap on the chair takes it off
        el._onViewEvent({type: 'tap', piece: 'lamp-1', room: 'room-living'});
        el._onViewEvent({type: 'tap', piece: chair, room: 'room-living'});
        await insp.updateComplete;
        await frame();
        expect(nodes('lamp')).toEqual([]);
        expect(glows(chair)).toBe(false);
        el._onViewEvent({type: 'tap', piece: 'chair-3', room: 'room-living'});
        await insp.updateComplete;
        expect(nodes('lamp')).toEqual(['chair-3']);
        // nothing was switched while picking
        expect(published('test/lamp/set')).toEqual([]);
        // Escape ends it
        el.renderRoot.querySelector('.stage').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, composed: true}));
        await insp.updateComplete;
        expect(el.picking).toBe(false);
        expect(el.hasAttribute('feezal-interactive')).toBe(false);
        expect(row('lamp').querySelector('sl-button.pick').textContent).toContain('Pick in the house');
        await frame();
        expect(glows('chair-3')).toBe(false); // the device is off: the mark is gone
        // "The whole room" takes every piece off: the device drives its room again
        const addLamp = row('lamp').querySelector('feezal-search-select.add-piece');
        expect(addLamp.options[0].label).toBe('The whole room');
        addLamp.dispatchEvent(new CustomEvent('feezal-change', {detail: {value: addLamp.options[0].value}}));
        await insp.updateComplete;
        expect(nodes('lamp')).toEqual([]);
        expect(row('lamp').querySelector('.room-chip').textContent).toBe('the room');
        expect(row('lamp').querySelector('feezal-search-select.add-piece').options.some(o => o.label === 'The whole room')).toBe(false);
        insp.remove();
    });

    it('pick in the house on the floor plan: a click on a piece toggles it, every piece can be clicked', async () => {
        const one = {rooms: {}, devices: [{id: 'lamp', fn: 'light', node: 'lamp-1', room: 'room-living', label: 'Floor lamp', attrs: {subscribe: 'test/lamp'}}]};
        el = document.createElement('feezal-element-basic-house-3d');
        el.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:360px';
        el.setAttribute('src', houseUrl);
        el.setAttribute('mode', '2d');
        el.setAttribute('bindings', serializeBindings(one));
        document.body.append(el);
        await until(() => el._status === 'plan', {timeout: 20000});
        el.setState('ground');
        await el.updateComplete;
        let list = ['lamp-1'];
        el.startPick({label: 'Floor lamp', nodes: list, toggle: id => {
            list = list.includes(id) ? list.filter(x => x !== id) : [...list, id];
            el.setPicked(list);
        }});
        await el.updateComplete;
        expect(el.renderRoot.querySelector('[data-piece="lamp-1"]').classList.contains('picked')).toBe(true);
        // an unbound chair is clickable while picking
        el.renderRoot.querySelector('[data-piece="chair-3"]').dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true}));
        await el.updateComplete;
        expect(list).toEqual(['lamp-1', 'chair-3']);
        expect(el.renderRoot.querySelector('[data-piece="chair-3"]').classList.contains('picked')).toBe(true);
        el.endPick();
        await el.updateComplete;
        expect(el.renderRoot.querySelector('[data-piece="chair-3"]')).toBeNull();
    });

    it('adds a device by hand without a match: the picker loads the devices, filters, binds only the one picked', async () => {
        const entities = [
            {component: 'light', discovery_id: 'light/lamp', name: 'Lamp', __area: 'Living', config: {state_topic: 'z2m/lamp', command_topic: 'z2m/lamp/set'}},
            {component: 'binary_sensor', discovery_id: 'bs/door', name: 'Door contact', __area: 'Living', config: {device_class: 'door', state_topic: 'z2m/door'}},
            {component: 'switch', discovery_id: 'hm:Steckdose Küche:1', name: 'Steckdose Küche', __area: '', config: {state_topic: 'hm/plug'}},
            ...Array.from({length: 60}, (_, i) => ({component: 'sensor', discovery_id: `sensor/s${i}`, name: `Sensor ${i}`, __area: `Area ${i % 7}`, config: {state_topic: `s/${i}`}})),
        ];
        let loads = 0;
        window.feezal.discovery = {
            entities: async () => (loads++, entities),
            resolveElementTag: (component, family) => `feezal-element-${family}-${component === 'binary_sensor' ? 'contact' : component}`,
            stamp: (card, e) => (card.setAttribute('subscribe', e.config.state_topic), true),
            label: e => e.name,
            knownComponents: () => ['light', 'switch', 'binary_sensor', 'sensor'],
        };
        await show({bindings: ''});
        const insp = document.createElement('feezal-element-basic-house-3d-inspector');
        insp.addEventListener('feezal-attribute-changed', e => el.setAttribute(e.detail.name, e.detail.value));
        insp.element = el;
        document.body.append(insp);
        // the devices load on their own, no "Match" needed
        await until(() => insp._entities, {timeout: 3000});
        await insp.updateComplete;
        expect(loads).toBe(1);
        const picker = insp.renderRoot.querySelector('.room feezal-search-select.add');
        expect(picker.options).toHaveLength(63);
        // grouped by area, devices without one last
        expect(picker.options.at(-1).group).toBe('No area');
        const input = picker.renderRoot.querySelector('input');
        input.focus();
        input.value = 'steckdose kuche';
        input.dispatchEvent(new Event('input'));
        await picker.updateComplete;
        expect(picker.matches.map(o => o.value)).toEqual(['hm:Steckdose Küche:1']);
        input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
        await insp.updateComplete;
        expect(el.bindingDefs.devices.map(d => [d.label, d.fn, d.room, d.discovery])).toEqual([['Steckdose Küche', 'switch', 'room-living', 'hm:Steckdose Küche:1']]);
        expect(el.bindingDefs.rooms).toEqual({});
        // the bound device left the list; the picker is empty again for the next one
        await insp.updateComplete;
        const again = insp.renderRoot.querySelector('.room feezal-search-select.add');
        expect(again.options).toHaveLength(62);
        expect(again.value).toBe('');
        // the device's pieces: a switch is never placed by guessing, so it is on the room, with "+ piece" to add one
        const pieces = insp.renderRoot.querySelector('.device .pieces');
        expect(pieces.querySelector('.room-chip').textContent).toBe('the room');
        expect(pieces.querySelector('feezal-search-select.add-piece')).toBeTruthy();
        insp.remove();
        delete window.feezal.discovery;
    });

    it('a match is reviewed: unticked rooms and devices stay unbound; Undo and Remove all take bindings back', async () => {
        const entities = [
            {component: 'light', discovery_id: 'light/lamp', name: 'Lamp', __area: 'Living', config: {state_topic: 'z2m/lamp', command_topic: 'z2m/lamp/set'}},
            {component: 'binary_sensor', discovery_id: 'bs/door', name: 'Door contact', __area: 'Living', config: {device_class: 'door', state_topic: 'z2m/door'}},
        ];
        window.feezal.discovery = {
            entities: async () => entities,
            resolveElementTag: (component, family) => `feezal-element-${family}-${component === 'binary_sensor' ? 'contact' : component}`,
            stamp: (card, e) => (card.setAttribute('subscribe', e.config.state_topic), true),
            label: e => e.name,
            knownComponents: () => ['light', 'switch', 'binary_sensor'],
        };
        await show({bindings: ''});
        const insp = document.createElement('feezal-element-basic-house-3d-inspector');
        insp.addEventListener('feezal-attribute-changed', e => el.setAttribute(e.detail.name, e.detail.value));
        insp.element = el;
        document.body.append(insp);
        await insp._autoBind();
        await insp.updateComplete;
        const lamp = insp._proposal.devices.find(d => d.label === 'Lamp');
        insp._pickProposal([lamp.id], false);
        await insp.updateComplete;
        expect(insp.renderRoot.querySelector('.proposal sl-button.accept').textContent).toContain('Bind 1 ticked');
        insp.renderRoot.querySelector('.proposal sl-button.accept').click();
        await insp.updateComplete;
        expect(el.bindingDefs.devices.map(d => d.label)).toEqual(['Door contact']);
        expect(el.bindingDefs.rooms['room-living']).toEqual({area: 'Living'});
        // Undo: as before the match
        insp.renderRoot.querySelector('sl-button.undo').click();
        await insp.updateComplete;
        expect(el.bindingDefs.devices).toEqual([]);
        expect(el.bindingDefs.rooms).toEqual({});
        // Cancel a proposal: nothing bound
        await insp._autoBind();
        await insp.updateComplete;
        insp.renderRoot.querySelector('.proposal sl-button.cancel').click();
        await insp.updateComplete;
        expect(el.bindingDefs.devices).toEqual([]);
        // everything, then Remove all (asks first)
        await insp._autoBind();
        insp._acceptProposal(true);
        await insp.updateComplete;
        expect(el.bindingDefs.devices).toHaveLength(2);
        insp.renderRoot.querySelector('sl-button.clear-all').click();
        await insp.updateComplete;
        expect(el.bindingDefs.devices).toHaveLength(2);
        [...insp.renderRoot.querySelectorAll('.confirm-clear sl-button')].find(x => x.textContent.includes('Remove')).click();
        await insp.updateComplete;
        expect(el.bindingDefs.devices).toEqual([]);
        insp.remove();
        delete window.feezal.discovery;
    });
});
