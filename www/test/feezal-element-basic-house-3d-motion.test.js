/**
 * feezal-element-basic-house-3d: what moves in a house whose file says how — shutters, leaves on rails and hinges,
 * curtains, wardrobe doors, a projection screen with the picture on it — and which devices can move it.
 * A hand-made scene (fixtures/house-3d/moving.js), the view without a renderer.
 */
import {describe, it, expect, vi} from 'vitest';
import {render} from 'lit';
import {Box3, Vector3} from 'three';
import {HouseView} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/house-view.js';
import {StateLayer} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/state-layer.js';
import {hasCurtain, curtainPlane, curtainGeometry} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/shutter.js';
import {visiblePicture} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/projection.js';
import {suits, proposeNode} from '../packages/@feezal/feezal-element-basic-house-3d/bindings.js';
import {readPlan} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/plan.js';
import {storeyPlan} from '../packages/@feezal/feezal-element-basic-house-3d/plan-view.js';
import {movingHouse, ROLLER} from './fixtures/house-3d/moving.js';

// jsdom has no 2d context: the light spot and the picture are painted into nothing
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    const gradient = {addColorStop() {}};
    return {createLinearGradient: () => gradient, createRadialGradient: () => gradient, fillRect() {}};
});

/** A view on the scene, without a canvas. */
function show(edit, opts = {}, prepare = () => {}) {
    const view = Object.create(HouseView.prototype);
    Object.assign(view, {
        opts: {quality: 'high', look: 'colors', colors: {}, furniture: true, outdoor: true, ...opts}, saved: {}, state: 'house', anim: null,
        _materials: new Map(), _own: new Map(), _cutH: null, _cutU: {fzOn: {value: 0}, fzY: {value: 0}}, renderer: {shadowMap: {enabled: false}},
        requestRender() {}, _applyLight() {},
    });
    view.root = movingHouse(edit);
    prepare(view.root);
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

describe('a piece with a device', () => {
    it('keeps its size and place when it is cut out of a mesh that carries a transform (quantised positions)', () => {
        // the furniture as a quantised file has it: the real size and place are in the mesh's transform
        const quantise = root => {
            const mesh = root.getObjectByName('furniture').children.find(o => o.isMesh);
            mesh.geometry.translate(-1, -2, -3).scale(100, 100, 100);
            mesh.scale.setScalar(0.01);
            mesh.position.set(1, 2, 3);
        };
        const round = b => [...b.min.toArray(), ...b.max.toArray()].map(v => Math.round(v * 1000) / 1000);
        const [plain, quantised] = [show(), show(undefined, {}, quantise)].map(view => {
            apply(view, device('switch', 'projector', {on: true}));
            const [mesh] = view.stateLayer.pieceMeshes('projector');
            expect(mesh.material.emissive.getHex()).not.toBe(0);
            return round(boxOf(mesh));
        });
        expect(quantised).toEqual(plain);
    });
});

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

const partOf = (view, id, i = 0) => view.stateLayer.movers.get(id)[i];

describe('furniture that moves', () => {
    it('stands as drawn by its motion, not by the pose it was written in', () => {
        const view = show();
        const [door, drawer] = view.stateLayer.movers.get('wardrobe');
        expect(door.rotation.y).toBeCloseTo(0.75, 5);
        expect(drawer.position.x).toBeCloseTo(5.1, 5);
        apply(view, device('contact', 'wardrobe', {contact: 'closed'}));
        expect(door.rotation.y).toBeCloseTo(0, 5);
        expect(drawer.position.x).toBeCloseTo(5.3, 5); // the pivot
        apply(view, device('contact', 'wardrobe', {contact: 'open'}));
        arrive(view);
        expect(door.rotation.y).toBeCloseTo(1.5, 5);
        expect(drawer.position.x).toBeCloseTo(4.9, 5);
        // without the device again as drawn
        apply(view);
        arrive(view);
        expect(door.rotation.y).toBeCloseTo(0.75, 5);
    });

    it('a cover draws the curtain, by its morph target', () => {
        const view = show();
        const width = () => {
            const b = boxOf(partOf(view, 'curtain'));
            return b.max.x - b.min.x;
        };
        expect(width()).toBeCloseTo(0.3, 5); // drawn open: gathered to a fifth
        apply(view, device('blind', 'curtain', {position: 0}));
        expect(width()).toBeCloseTo(1.5, 5);
        apply(view, device('blind', 'curtain', {position: 50}));
        arrive(view);
        expect(width()).toBeCloseTo(0.9, 5);
        expect(pane(view, 'curtain')).toBeNull();
    });

    it('belongs to its piece: clicks, highlight, storey, and what hides the piece', () => {
        const view = show();
        const mesh = id => partOf(view, id).children[0];
        expect(view.stateLayer.pieceAt({object: mesh('curtain')})).toBe('curtain');
        const rec = id => view.info.meshes.find(m => m.mesh === mesh(id));
        expect(rec('curtain')).toMatchObject({kind: 'furniture', role: 'furniture', storey: 0, level: 'level'});
        expect(rec('awning')).toMatchObject({kind: 'outdoor', role: 'furniture'});
        // the rail (still) and the cloth are marked together
        apply(view, device('switch', 'curtain', {on: true}));
        expect(view.stateLayer.pieceMeshes('curtain')).toHaveLength(2);
        for (const m of view.stateLayer.pieceMeshes('curtain')) expect(m.material.emissive.getHex()).not.toBe(0);
        apply(view);
        for (const m of view.stateLayer.pieceMeshes('curtain')) expect(m.material).toBe(view._materialSet(0).furniture);
        view.opts.outdoor = false;
        view._applyVisibility();
        expect([mesh('awning').visible, mesh('curtain').visible]).toEqual([false, true]);
        view.opts.furniture = false;
        view._applyVisibility();
        expect(view.stateLayer.pieceMeshes('curtain').map(m => m.visible)).toEqual([false, false]);
    });
});

describe('a projector and its screen', () => {
    const picture = view => view.stateLayer.overlays.find(o => o.name === 'picture:projector');
    const on = device('switch', 'projector', {on: true});

    it('throws its picture while it is on, just in front of the cloth and no larger than it', () => {
        const view = show();
        expect(picture(view)).toBeUndefined();
        apply(view, on);
        const b = boxOf(picture(view));
        expect(b.min.x).toBeCloseTo(0.406, 4);
        expect(b.max.x).toBeCloseTo(0.406, 4);
        expect([b.min.z, b.max.z, b.min.y, b.max.y].map(v => Math.round(v * 100) / 100)).toEqual([1.5, 3.5, 0.84, 1.96]);
        expect(view.stateLayer.overlays.some(o => o.name === 'picture-light:projector')).toBe(true);
        apply(view, device('switch', 'projector', {on: false}));
        expect(picture(view)).toBeUndefined();
    });

    it('reaches only as far down as the cloth, also while that moves; with the screen up there is none', () => {
        const view = show();
        const cover = position => device('blind', 'screen', {position});
        apply(view, on, cover(0));
        apply(view, on, cover(50));
        const low = () => boxOf(picture(view)).min.y;
        view.stateLayer.step(partOf(view, 'screen').userData.leafAnim.t0 + 450);
        expect(low()).toBeCloseTo(0.8 + 0.35, 3); // half of the way: a quarter of 1.4 m
        arrive(view);
        expect(low()).toBeCloseTo(0.8 + 0.7, 3);
        apply(view, on, cover(100));
        arrive(view);
        expect(picture(view).visible).toBe(false);
        view.stateLayer.fade(0, 1);
        expect(picture(view).visible).toBe(false);
    });

    it('on a wall it is whole; hidden furniture shows none; no light on the floor on the low tier', () => {
        const wall = p => (p.projector.projector.screen = null);
        const view = show(wall, {quality: 'low'});
        apply(view, on, device('blind', 'screen', {position: 100}));
        expect(picture(view).visible).toBe(true);
        expect(view.stateLayer.overlays.some(o => o.name.startsWith('picture-light'))).toBe(false);
        view.opts.furniture = false;
        view._applyVisibility();
        expect(picture(view).visible).toBe(false);
    });

    it('a picture beside the cloth ends at its edge', () => {
        const projector = {screen: 's', picture: {position: [0, 1, 0], size: [2, 1], angle: 0}};
        const screen = {screen: {position: [0.5, 1, 0], size: [2, 1]}};
        expect(visiblePicture(projector, screen)).toMatchObject({position: [0.25, 1, 0.006], size: [1.5, 1], uv: [0.25, 0, 1, 1]});
        expect(visiblePicture(projector, null)).toBeNull(); // its screen is hidden
        expect(visiblePicture(projector, screen, 1)).toBeNull();
    });
});

describe('binding devices to furniture that moves', () => {
    const {index} = show().stateLayer;

    it('the pieces know how they move', () => {
        expect(index.piece('curtain').moves).toEqual(['gather']);
        expect(index.piece('wardrobe').moves).toEqual(['hinge', 'slide']);
        expect(index.piece('projector').moves).toBeUndefined();
    });

    it('also in the floor plan, which reads the file without its meshes', () => {
        // the scene's tree as the JSON of a GLB
        const nodes = [];
        const add = o => {
            const i = nodes.push({name: o.name, extras: o.userData}) - 1;
            nodes[i].children = o.children.filter(c => !c.isMesh).map(add);
            return i;
        };
        const scene = add(movingHouse());
        const json = new TextEncoder().encode(JSON.stringify({asset: {version: '2.0'}, scene: 0, scenes: [{nodes: [scene]}], nodes}));
        const glb = new Uint8Array(20 + json.length);
        new Uint32Array(glb.buffer, 0, 5).set([0x46546C67, 2, glb.length, json.length, 0x4E4F534A]);
        glb.set(json, 20);
        const plan = readPlan(glb);
        expect(plan.index.pieces.filter(p => p.moves).map(p => [p.id, p.moves])).toEqual(index.pieces.filter(p => p.moves).map(p => [p.id, p.moves]));
        const box = document.createElement('div');
        const draw = (fn, id, st) => {
            render(storeyPlan({plan, storey: 0, defs: [{id: 'd', fn, nodes: [id]}], states: new Map([['d', st]])}), box);
            return box.querySelector(`[data-piece="${id}"]`);
        };
        expect(draw('contact', 'wardrobe', {contact: 'open'}).classList.contains('open')).toBe(true);
        expect(draw('blind', 'curtain', {position: 25}).querySelector('.blind').getAttribute('width')).toBe('225');
        expect(draw('blind', 'curtain', {position: 100}).querySelector('.blind')).toBeNull();
    });

    it('a cover fits a curtain and a screen, a contact a wardrobe', () => {
        const ids = fn => index.pieces.filter(p => suits(p, fn)).map(p => p.id);
        expect(ids('blind')).toEqual(['window', 'door', 'terrace', 'garage', 'roofwin', 'curtain', 'screen']);
        expect(ids('contact')).toEqual(['window', 'door', 'terrace', 'garage', 'roofwin', 'wardrobe', 'awning']);
        expect(ids('lock')).toEqual(['door', 'garage']);
    });

    it('Match gives a blind the window and only a curtain the curtain', () => {
        const pick = (fn, label, dc = '', taken = []) => proposeNode(index, 'room', fn, label, new Set(taken), dc);
        const openings = ['door', 'terrace', 'garage', 'roofwin'];
        expect(pick('blind', 'Living blind', '', openings)).toBe('window');
        expect(pick('blind', 'Living curtain', '', openings)).toBe('curtain');
        expect(pick('blind', 'Living left', 'curtain', openings)).toBe('curtain');
        expect(pick('blind', 'Living left', '', [...openings, 'window'])).toBe('curtain');
        expect(pick('contact', 'Living', 'window', [...openings, 'window'])).toBeNull();
        expect(pick('contact', 'Wardrobe', '')).toBe('wardrobe');
    });
});

describe('roof windows', () => {
    const TILT = 0.7, up = new Vector3(0, Math.sin(TILT), Math.cos(TILT)), out = new Vector3(0, Math.cos(TILT), -Math.sin(TILT));
    // a sash 1.2 m long and 0.12 m thick around (3, 3.475, 1), in the roof's plane
    const box = {size: [0.8, 1.2 * up.y + 0.12 * up.z, 1.2 * up.z + 0.12 * up.y]};
    const roofwin = p => Object.assign(p.roofwin, {size: box.size, position: [3, 3.475 - box.size[1] / 2, 1]});
    const middle = new Vector3(3, 3.475, 1);
    /** Of a pane: how far its corners lie outside the sash's middle plane, and along the roof. */
    const lies = o => {
        o.updateWorldMatrix(true, false);
        const p = o.geometry.attributes.position, v = new Vector3(), d = [], s = [];
        for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).sub(middle);
            d.push(v.dot(out));
            s.push(v.dot(up));
        }
        return {near: Math.min(...d), far: Math.max(...d), low: Math.min(...s), high: Math.max(...s)};
    };

    it('the blind lies on the sash, in the roof’s plane, and comes down from its upper end', () => {
        const view = show(roofwin);
        apply(view, device('blind', 'roofwin', {position: 0}));
        const closed = lies(pane(view, 'roofwin'));
        expect(closed.near).toBeCloseTo(0.065, 3);
        expect(closed.far).toBeCloseTo(0.095, 3);
        expect(closed.low).toBeCloseTo(-0.6, 3);
        expect(closed.high).toBeCloseTo(0.6, 3);
        apply(view, device('blind', 'roofwin', {position: 50}));
        const half = lies(pane(view, 'roofwin'));
        expect(half.low).toBeCloseTo(0, 3);
        expect(half.high).toBeCloseTo(0.6, 3);
    });

    it('its shutter hangs where the file says, along the roof', () => {
        const view = show(p => {
            roofwin(p);
            const m = middle.clone().addScaledVector(out, 0.1), h = 1.2 * up.y + 0.015 * up.z;
            p.roofwin.shutter = {kind: 'roller', color: '#333333', closed: 1, position: [m.x, m.y - h / 2, m.z], size: [0.78, h, 1.2 * up.z + 0.015 * up.y], motion: {type: 'roll', by: up.toArray()}};
        });
        const l = lies(pane(view, 'roofwin'));
        expect(l.near).toBeGreaterThan(-0.005); // its sides reach back to the frame
        expect(l.far).toBeLessThan(0.12);
        expect(l.low).toBeCloseTo(-0.6, 2);
        expect(l.high).toBeCloseTo(0.6, 2);
    });
});
