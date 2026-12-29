/**
 * feezal-element-basic-house-3d: what moves in a house whose file says how — shutters hanging where they hang.
 * A hand-made scene (fixtures/house-3d/moving.js), the view without a renderer.
 */
import {describe, it, expect} from 'vitest';
import {Box3, Vector3} from 'three';
import {HouseView} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/house-view.js';
import {StateLayer} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/state-layer.js';
import {hasCurtain, curtainPlane, curtainGeometry} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/shutter.js';
import {movingHouse, ROLLER} from './fixtures/house-3d/moving.js';

/** A view on the scene, without a canvas. */
function show(edit, opts = {}) {
    const view = Object.create(HouseView.prototype);
    Object.assign(view, {
        opts: {quality: 'high', look: 'colors', colors: {}, furniture: true, outdoor: true, ...opts}, saved: {}, state: 'house', anim: null,
        _materials: new Map(), _own: new Map(), _cutH: null, _cutU: {fzOn: {value: 0}, fzY: {value: 0}}, renderer: {shadowMap: {enabled: false}},
        requestRender() {}, _applyLight() {},
    });
    view.root = movingHouse(edit);
    view.info = view._classify(view.root);
    view._splitRoofs();
    view.stateLayer = new StateLayer(view);
    view._applyMaterials();
    view._applyVisibility();
    return view;
}
const device = (fn, nodes, st, id = `${fn}:${nodes}`) => ({def: {id, fn, nodes: [nodes].flat(), room: null, attrs: {}}, st});
/** Show the states of devices, all of them. */
const apply = (view, ...devices) => view.setStates(devices.map(d => d.def), new Map(devices.map(d => [d.def.id, d.st])), {layer: 'none'});
const pane = (view, id) => view.stateLayer.overlays.find(o => o.name === `pane:${id}`) ?? null;
const boxOf = o => {
    o.updateWorldMatrix(true, true);
    return new Box3().setFromObject(o, true);
};

describe('a shutter that hangs where the file says', () => {
    it('comes down from its top, outside, as far as the device says', () => {
        const view = show();
        expect(pane(view, 'window')).toBeNull(); // drawn open
        apply(view, device('blind', 'window', {position: 0}));
        let b = boxOf(pane(view, 'window'));
        expect(b.min.toArray().map(v => Math.round(v * 100) / 100)).toEqual([1.4, 0.9, -0.13]);
        expect(b.max.toArray().map(v => Math.round(v * 100) / 100)).toEqual([2.6, 2.2, -0.11]);
        apply(view, device('blind', 'window', {position: 75}));
        b = boxOf(pane(view, 'window'));
        expect(b.max.y).toBeCloseTo(2.2, 3);
        expect(b.min.y).toBeCloseTo(2.2 - 1.3 / 4, 3);
        apply(view, device('blind', 'window', {position: 100}));
        expect(pane(view, 'window')).toBeNull();
    });

    it('shows how it is drawn without a device, or while its device has said nothing', () => {
        const view = show(p => (p.window.shutter.closed = 0.5));
        expect(boxOf(pane(view, 'window')).min.y).toBeCloseTo(2.2 - 0.65, 3);
        apply(view, device('blind', 'window', {position: null}));
        expect(boxOf(pane(view, 'window')).min.y).toBeCloseTo(2.2 - 0.65, 3);
        apply(view, device('blind', 'window', {position: 100}));
        expect(pane(view, 'window')).toBeNull();
    });

    it('has its own colour, and the theme’s in the clay look', () => {
        const closed = p => (p.window.shutter.closed = 1);
        expect(pane(show(closed), 'window').material.color.getHexString()).toBe('334455');
        expect(pane(show(closed, {look: 'clay'}), 'window').material.color.getHexString()).not.toBe('334455');
    });

    it('belongs to its window: a click on it is one on the window', () => {
        const view = show(p => (p.window.shutter.closed = 1));
        expect(view.stateLayer.pieceAt({object: pane(view, 'window')})).toBe('window');
    });

    it('a window without the extra keeps the pane it had', () => {
        const view = show(p => delete p.window.shutter);
        expect(hasCurtain({})).toBe(false);
        expect(hasCurtain({shutter: {kind: 'roller', closed: 1}})).toBe(false);
        apply(view, device('blind', 'window', {position: 0}));
        const m = pane(view, 'window');
        expect(m.geometry.type).toBe('BoxGeometry');
        expect(m.position.toArray().map(v => Math.round(v * 1000) / 1000)).toEqual([2, 1.55, 0.18]);
    });

    it('is not built again while it stands still', () => {
        const view = show();
        apply(view, device('blind', 'window', {position: 20}));
        const before = pane(view, 'window');
        apply(view, device('blind', 'window', {position: 20}), device('contact', 'door', {contact: 'open'}));
        expect(pane(view, 'window')).toBe(before);
    });

    it('slats for a roller shutter and a venetian blind, a plain cloth for an awning', () => {
        const faces = (kind, o) => curtainGeometry(kind, {width: 1, length: 1, ...o}).index.count / 6;
        expect(faces('awning')).toBeLessThan(8);
        expect(faces('venetian')).toBeGreaterThan(14);
        expect(faces('roller')).toBeGreaterThan(80);
        expect(faces('roller', {fine: false})).toBeLessThan(30);
        for (const kind of ['roller', 'venetian', 'awning']) {
            const g = curtainGeometry(kind, {width: 1, length: 0.63});
            g.computeBoundingBox();
            expect(g.boundingBox.max.y).toBeLessThan(1e-6);
            expect(g.boundingBox.min.y).toBeCloseTo(-0.63, 5);
        }
    });

    it('an awning runs out along its fall', () => {
        const d = new Vector3(0, -0.25, -1).normalize();
        const plane = curtainPlane({position: [3, 0, 5], angle: 0, size: [3, 2.2, 0.3], shutter: {
            ...ROLLER, kind: 'awning', position: [3, 2, 4], size: [3, 0.5, 2], motion: {type: 'roll', by: d.clone().multiplyScalar(-2).toArray()},
        }});
        const end = plane.top.clone().addScaledVector(d, plane.length);
        expect(plane.top.y).toBeCloseTo(2.5, 1);
        expect(plane.top.z).toBeCloseTo(5, 1);
        expect(end.y).toBeCloseTo(2, 1);
        expect(end.z).toBeCloseTo(3, 1);
    });
});

const leafOf = (view, id) => view.stateLayer.doorNodes.get(id).children[0];
const place = o => {
    const b = boxOf(o);
    return [...b.min.toArray(), ...b.max.toArray()].map(v => Math.round(v * 100) / 100 + 0);
};
/** Let everything that moves arrive. */
const arrive = view => view.stateLayer.step(performance.now() + 10000);

describe('leaves that move the way the file says', () => {
    it('a contact slides a terrace door beside its fixed half and turns a hinged door as before', () => {
        const view = show();
        expect(place(leafOf(view, 'terrace'))).toEqual([3, 0, 5.03, 4.5, 2.2, 5.07]);
        apply(view, device('contact', ['terrace', 'door'], {contact: 'open'}));
        expect(place(leafOf(view, 'terrace'))).toEqual([1.6, 0, 5.03, 3.1, 2.2, 5.07]);
        expect(place(leafOf(view, 'door'))).toEqual([3.98, 0, 0, 4.02, 2, 1]);
        apply(view, device('contact', ['terrace', 'door'], {contact: 'closed'}));
        arrive(view);
        expect(place(leafOf(view, 'terrace'))).toEqual([3, 0, 5.03, 4.5, 2.2, 5.07]);
        expect(place(leafOf(view, 'door'))).toEqual([4, 0, -0.02, 5, 2, 0.02]);
    });

    it('a hinged leaf tilts as before, a sliding one stays, one on a horizontal axis stands ajar', () => {
        const view = show();
        apply(view, device('contact', ['terrace', 'garage'], {contact: 'tilted'}));
        expect(place(leafOf(view, 'terrace'))).toEqual([3, 0, 5.03, 4.5, 2.2, 5.07]);
        const b = boxOf(leafOf(view, 'garage'));
        expect(b.max.x).toBeGreaterThan(0.4);
        expect(b.max.x).toBeLessThan(0.6);
    });

    it('a garage door follows its position up under the ceiling, without a pane', () => {
        const view = show();
        apply(view, device('garage', 'garage', {position: 100}));
        expect(pane(view, 'garage')).toBeNull();
        const b = boxOf(leafOf(view, 'garage'));
        expect(b.min.y).toBeGreaterThan(2);
        expect(b.max.x).toBeGreaterThan(2); // into the garage, not into the street
        apply(view, device('garage', 'garage', {position: 50}));
        arrive(view);
        expect(leafOf(view, 'garage').userData.motionState).toBeCloseTo(0.5, 5);
        // a contact on the same door does not pull it elsewhere
        apply(view, device('contact', 'garage', {contact: 'open'}), device('garage', 'garage', {position: 50}));
        arrive(view);
        expect(leafOf(view, 'garage').userData.motionState).toBeCloseTo(0.5, 5);
    });

    it('moves there in steps, the first state at once', () => {
        const view = show();
        const l = leafOf(view, 'terrace');
        apply(view, device('contact', 'terrace', {contact: 'closed'}));
        apply(view, device('contact', 'terrace', {contact: 'open'}));
        expect(view.stateLayer.animating).toBe(true);
        view.stateLayer.step(l.userData.leafAnim.t0 + 225);
        expect(l.position.x).toBeCloseTo(3 - 0.7, 5);
        arrive(view);
        expect(l.position.x).toBeCloseTo(1.6, 5);
        expect(view.stateLayer.animating).toBe(false);
    });

    it('stands as drawn without a device, and again when its device is taken off', () => {
        const view = show((p, n) => {
            n.door.userData.open = 0.5;
            n.terrace.userData.open = 0.25;
        });
        const drawn = () => [leafOf(view, 'terrace').position.x, leafOf(view, 'door').rotation.y];
        const at = [expect.closeTo(3 - 0.35, 5), expect.closeTo(-Math.PI / 4, 5)];
        expect(drawn()).toEqual(at);
        apply(view, device('contact', ['terrace', 'door'], {contact: 'closed'}));
        expect(drawn()).toEqual([expect.closeTo(3, 5), expect.closeTo(0, 5)]);
        apply(view);
        arrive(view);
        expect(drawn()).toEqual(at);
        // a contact that has said nothing yet moves nothing
        apply(view, device('contact', ['terrace', 'door'], {contact: null}));
        arrive(view);
        expect(drawn()).toEqual(at);
    });

    it('a leaf without a motion behaves as it always did', () => {
        const view = show((p, n) => {
            for (const l of [n.door, n.terrace, n.garage]) delete l.userData.motion;
        });
        apply(view, device('contact', ['terrace', 'door'], {contact: 'open'}), device('garage', 'garage', {position: 0}));
        expect(place(leafOf(view, 'terrace'))).toEqual([3, 0, 5.03, 4.5, 2.2, 5.07]);
        expect(place(leafOf(view, 'door'))).toEqual([3.98, 0, 0, 4.02, 2, 1]);
        expect(pane(view, 'garage').geometry.type).toBe('BoxGeometry');
    });
});
