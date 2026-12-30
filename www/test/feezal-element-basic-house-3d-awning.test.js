/**
 * feezal-element-basic-house-3d: an awning that goes out and in with a cover — the bar, the cloth and the folding arms at
 * every position, against three exports of the same awning (fixtures/house-3d/awning-0, -40, -100.glb) —, which covers
 * suit it, what a tap sends, and the floor plan. The view without a renderer.
 */
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {render} from 'lit';
import {Group, Vector3} from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {HouseView} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/house-view.js';
import {StateLayer} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/state-layer.js';
import {Awning} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/awning.js';
import {readPlan} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/plan.js';
import {storeyPlan, stateText} from '../packages/@feezal/feezal-element-basic-house-3d/plan-view.js';
import {DeviceBinding, buildIndex, proposeNode, suits, awningOut} from '../packages/@feezal/feezal-element-basic-house-3d/bindings.js';

const file = n => readFileSync(resolve(__dirname, `fixtures/house-3d/awning-${n}.glb`));
const ID = 'item-gcnxi45fy9';

// jsdom has no 2d context
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({createRadialGradient: () => ({addColorStop() {}}), fillRect() {}}));

let reduced = false;
beforeEach(() => {
    reduced = false;
    vi.stubGlobal('matchMedia', () => ({matches: reduced}));
    vi.useFakeTimers({toFake: ['performance']});
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

async function show(n) {
    const glb = file(n);
    const view = Object.create(HouseView.prototype);
    Object.assign(view, {
        opts: {quality: 'high', look: 'colors', colors: {}, furniture: true, outdoor: true}, saved: {}, state: 'house', anim: null,
        _materials: new Map(), _own: new Map(), _cutH: null, _cutU: {fzOn: {value: 0}, fzY: {value: 0}}, renderer: {shadowMap: {enabled: true}},
        requestRender: vi.fn(), _applyLight() {},
    });
    view.root = (await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '')).scene;
    view.info = view._classify(view.root);
    view._splitRoofs();
    view.stateLayer = new StateLayer(view);
    view._applyMaterials();
    view._applyVisibility();
    return view;
}
const idOf = view => view.stateLayer.index.pieces.find(p => p.awning).id; // each export has ids of its own
const def = (attrs = {}, id = ID) => ({id: 'a', fn: 'blind', nodes: [id], room: null, attrs});
const move = (view, position, more = {}) => view.setStates([def({}, idOf(view))], new Map([['a', {position, moving: false, ...more}]]), {layer: 'none'});
/** Let what moves arrive. */
function arrive(view) {
    vi.advanceTimersByTime(2000);
    while (view.stateLayer.animating) view.stateLayer.step(performance.now());
}
/** Every vertex of the moving parts, by the name of the node, in metres. */
function points(view) {
    view.root.updateMatrixWorld(true);
    const out = {};
    view.root.traverse(o => {
        if (!o.isMesh || !/^(moving|arm)/.test(o.parent.name + o.name)) return;
        let node = o;
        while (node.userData.kind !== 'moving') node = node.parent;
        const list = (out[`${node.userData.part}${node.userData.arm ?? ''}${node.userData.half ?? ''}`] ||= []);
        const v = new Vector3();
        for (let i = 0; i < o.geometry.attributes.position.count; i++) list.push(o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld).clone());
    });
    return out;
}
const farthest = (a, b) => Math.max(...a.map((p, i) => p.distanceTo(b[i])));
/** The same for the lower half of an arm, without its round joint (28 mm), which may lie turned about itself. `at`: the elbow. */
const apart = (part, a, b, at) => {
    const bar = a.map((p, i) => i).filter(i => !/^arm.1$/.test(part) || a[i].distanceTo(at[part]) > 0.05);
    expect(bar.length).toBeGreaterThan(7);
    return farthest(bar.map(i => a[i]), bar.map(i => b[i]));
};
/** Where the elbows are, by the part that hangs from them. */
const elbows = view => Object.fromEntries(view.stateLayer.limbs.get(idOf(view)).filter(n => n.userData.half === 1).map(n => [`arm${n.userData.arm}1`, new Vector3().setFromMatrixPosition(n.matrixWorld)]));
const PARTS = ['arm00', 'arm01', 'arm10', 'arm11', 'cloth', 'frame'];

describe('an awning', () => {
    it.each([[0, 100], [0, 40], [40, 0], [40, 100], [100, 0], [100, 40]])('drawn at %i % and moved to %i %: as the file that is drawn so', async (from, to) => {
        const view = await show(from), goal = points(await show(to));
        move(view, to);
        arrive(view);
        const now = points(view);
        expect(Object.keys(now).sort()).toEqual(PARTS);
        for (const part of PARTS) expect(apart(part, now[part], goal[part], elbows(view)), part).toBeLessThan(0.004);
    });

    it('bar, cloth and arms stay joined at every position on the way', async () => {
        const view = await show(40), {awning} = view.stateLayer.index.piece(ID);
        const seen = [];
        move(view, 40);
        const rig = view.stateLayer.awnings.get(ID);
        const joints = s => {
            view.root.updateMatrixWorld(true);
            const p = points(view);
            const frame = Math.max(...p.frame.map(v => v.z)), cloth = Math.max(...p.cloth.map(v => v.z));
            // the arms' ends: where a half is held, and its far end carried along by the node's matrix
            const ends = rig.arms.map(arm => arm.nodes.map((n, half) => {
                const start = new Vector3().setFromMatrixPosition(n.matrix);
                return [start, arm.rest[half].way.clone().applyMatrix4(n.matrix)];
            }));
            for (const [i, [[a, b], [c, d]]] of ends.entries()) {
                const hand = awning.arms[i].hand.map((v, k) => v + awning.travel[k] * s);
                expect(a.distanceTo(new Vector3(...awning.arms[i].shoulder))).toBeLessThan(1e-6);
                expect(b.distanceTo(c)).toBeLessThan(1e-6);
                expect(d.distanceTo(new Vector3(...hand))).toBeLessThan(1e-6);
            }
            return [frame, cloth];
        };
        const [frame0, cloth0] = joints(0.4);
        move(view, 90);
        for (let ms = 0; ms <= 900; ms += 50) {
            view.stateLayer.step(performance.now());
            const s = rig.userData.motionState, [frame, cloth] = joints(s);
            expect(frame - frame0).toBeCloseTo(awning.travel[2] * (s - 0.4), 4);
            expect(cloth - cloth0).toBeCloseTo(awning.travel[2] * (s - 0.4), 4);
            seen.push(s);
            vi.advanceTimersByTime(50);
        }
        expect(new Set(seen).size).toBeGreaterThan(10);
        expect(seen.at(-1)).toBeCloseTo(0.9);
        expect(view.stateLayer.animating).toBe(false);
    });

    it('unknown: as drawn, to the last bit, and still', async () => {
        const view = await show(40), before = points(await show(40));
        move(view, null);
        expect(view.stateLayer.animating).toBe(false);
        expect(points(view)).toEqual(before);
        expect(view.info.meshes.some(m => m.casts)).toBe(false);
        // away and back: where it was
        move(view, 0);
        arrive(view);
        move(view, null);
        arrive(view);
        const back = points(view);
        for (const part of PARTS) expect(farthest(back[part], before[part]), part).toBeLessThan(1e-6);
    });

    it('turned round: 0 % is out', async () => {
        const view = await show(0), goal = points(await show(100));
        move(view, 0, {invert: true});
        arrive(view);
        expect(farthest(points(view).frame, goal.frame)).toBeLessThan(0.004);
        expect([{position: 30}, {position: 30, invert: true}, {position: null}, {position: null, invert: true}].map(awningOut)).toEqual([30, 70, null, null]);
    });

    it('goes on its way in one piece from where it is when the goal changes, and jumps with reduced motion', async () => {
        const view = await show(0), state = () => view.stateLayer.awnings.get(idOf(view)).userData.motionState;
        move(view, 0);
        move(view, 100);
        expect(state()).toBe(0);
        vi.advanceTimersByTime(450);
        view.stateLayer.step(performance.now());
        expect(state()).toBeCloseTo(0.5);
        move(view, 0);
        expect(state()).toBeCloseTo(0.5);
        reduced = true;
        move(view, 60);
        expect(view.stateLayer.animating).toBe(false);
        expect(state()).toBeCloseTo(0.6);
    });

    it('asks for no frame while it stands, and leaves the bounds of the camera alone', async () => {
        const view = await show(0), bounds = JSON.stringify([view.info.box, view.info.all, view.info.storeys.map(s => s.around)]);
        move(view, 100);
        arrive(view);
        expect(view.stateLayer.animating).toBe(false);
        move(view, 100);
        expect(view.stateLayer.animating).toBe(false);
        expect(JSON.stringify([view.info.box, view.info.all, view.info.storeys.map(s => s.around)])).toBe(bounds);
    });

    it('throws a shadow while a device has it out, and the shadows are drawn again as it moves', async () => {
        const view = await show(0);
        Object.defineProperty(view, 'shadowsOn', {get: () => true});
        const cloth = () => view.info.meshes.find(m => m.mesh.morphTargetInfluences?.length).mesh;
        expect(cloth().castShadow).toBe(false);
        move(view, 0);
        expect(cloth().castShadow).toBe(true);
        move(view, 100);
        view._shadowDirty = false;
        vi.advanceTimersByTime(100);
        view.stateLayer.step(performance.now());
        expect(view._shadowDirty).toBe(true);
        view.setStates([], new Map(), {layer: 'none'});
        expect(cloth().castShadow).toBe(false);
    });

    it('is one piece to a tap: case, bar, cloth and arms', async () => {
        const view = await show(40);
        move(view, 40);
        const meshes = view.stateLayer.pieceMeshes(ID);
        expect(meshes).toHaveLength(7);
        expect(new Set(meshes.map(m => m.userData.pieceId))).toEqual(new Set([ID]));
        expect(meshes.every(m => view.info.meshes.find(r => r.mesh === m).kind === 'outdoor')).toBe(true); // it goes with the garden
    });
});

describe('an awning narrower than its arms are long', () => {
    // 2 m wide, the arms 1.43 m a half: the file keeps the elbow 0.2 m inside
    const travel = [0, -0.7, 2.7], shoulder = [0.2, 2.9, 0.2], hand = [0.2, 2.98, 0.25];
    const drawnAt = (s, limit) => {
        const at = hand.map((v, i) => v + travel[i] * s), half = Math.hypot(...at.map((v, i) => v - shoulder[i])) / 2;
        const out = Math.min(Math.sqrt(1.43 ** 2 - half ** 2), limit);
        return [(at[0] + shoulder[0]) / 2 + out, (at[1] + shoulder[1]) / 2, (at[2] + shoulder[2]) / 2];
    };
    const make = (state, limit = 1.6) => {
        const nodes = [shoulder, drawnAt(state, limit)].map((at, half) => {
            const n = new Group();
            n.position.set(...at);
            n.userData = {part: 'arm', arm: 0, half};
            n.updateMatrix();
            return n;
        });
        const piece = {position: [1, 2, 1.5], size: [2, 1, 3], angle: 0, awning: {state, travel, arms: [{shoulder, hand, elbow: [1, 0, 0], length: 1.43}]}};
        return {rig: new Awning(piece, [], nodes), nodes};
    };

    it.each([[0, 1.2], [0.3, 1.2], [1, 1.6], [0.95, 1.2]])('drawn at %f: the elbow does not jump when it leaves the drawn state and comes back', (state, limit) => {
        const {rig, nodes} = make(state, limit), at = nodes[1].position.clone();
        const drawn = nodes.map(n => n.matrix.clone());
        rig.pose(state);
        nodes.forEach((n, i) => n.matrix.elements.forEach((v, k) => expect(v).toBeCloseTo(drawn[i].elements[k], 9)));
        const near = state < 0.5 ? state + 1e-4 : state - 1e-4;
        rig.pose(near);
        expect(nodes[1].position.distanceTo(at)).toBeLessThan(0.01);
        rig.pose(state < 0.5 ? 1 : 0);
        rig.pose(state);
        expect(nodes[1].position.distanceTo(at)).toBeLessThan(1e-9);
    });

    it('the elbow stays inside the width, and both halves still end at each other', () => {
        const {rig, nodes} = make(1);
        for (let s = 0; s <= 1; s += 0.05) {
            rig.pose(s);
            expect(nodes[1].position.x).toBeLessThanOrEqual(1.8 + 1e-6);
            const [upper, lower] = rig.arms[0].rest.map((r, i) => r.way.clone().applyMatrix4(nodes[i].matrix));
            expect(upper.distanceTo(nodes[1].position)).toBeLessThan(1e-9);
            expect(lower.distanceTo(new Vector3(...hand.map((v, i) => v + travel[i] * s)))).toBeLessThan(1e-9);
        }
    });

    it('a file with half the numbers moves what it can', () => {
        for (const awning of [{state: 'x'}, {state: 0.5, travel: [1, 2]}, {state: 0.5, travel, arms: [null, {shoulder}]}]) {
            const rig = new Awning({awning}, [], []);
            expect(() => rig.pose(1)).not.toThrow();
            expect(rig.arms).toEqual([]);
        }
    });
});

describe('the cover of an awning', () => {
    const plan = readPlan(new Uint8Array(file(40)));
    const {index} = plan;
    let sent, subs;
    const device = attrs => {
        sent = [];
        subs = {};
        vi.stubGlobal('feezal', {isEditor: false, connection: {sub: (t, cb) => (subs[t] = cb), unsubscribe() {}, pub: (t, v) => sent.push([t, v])}});
        const d = new DeviceBinding(def({'payload-mode': 'separate', 'subscribe-position': 'awning/position', 'publish-position': 'awning/position/set', 'publish-command': 'awning/set', ...attrs}), () => {});
        d.connect();
        return d;
    };
    const say = position => subs['awning/position']({payload: position});

    it('a tap brings it out, brings it in, and stops it on its way', () => {
        const d = device({'subscribe-direction': 'awning/direction', 'message-property-direction': 'payload'});
        d.toggle(index); // nothing is known: out
        say(0);
        d.toggle(index);
        say(30);
        d.toggle(index);
        subs['awning/direction']({payload: 'UP'});
        d.toggle(index);
        d.ctl.setPosition(45);
        expect(sent).toEqual([['awning/set', 'OPEN'], ['awning/set', 'OPEN'], ['awning/set', 'CLOSE'], ['awning/set', 'STOP'], ['awning/position/set', '45']]);
    });

    it('turned round, "open" brings it in; a blind with that attribute keeps its commands', () => {
        const d = device({invert: ''});
        expect(d.state).toEqual({position: null, moving: false, invert: true});
        d.toggle(index);
        say(100);
        d.toggle(index); // it is in: out
        say(20);
        d.toggle(index); // it is out: in
        expect(sent.map(x => x[1])).toEqual(['CLOSE', 'CLOSE', 'OPEN']);
        sent.length = 0;
        d.def.nodes = ['opening-wkxkvfeaed'];
        d.toggle(index);
        expect(sent).toEqual([['awning/set', 'CLOSE']]);
    });

    it('suits it; one that says it is an awning goes to the awning first, a blind to the window', () => {
        const awning = index.piece(ID);
        expect(suits(awning, 'blind')).toBe(true);
        expect(suits(awning, 'contact')).toBe(false);
        const [room] = index.rooms;
        expect(proposeNode(index, room.id, 'blind', 'Terrace', new Set(), 'awning')).toBe(ID);
        expect(proposeNode(index, room.id, 'blind', 'Terrace', new Set([ID]), 'awning')).toBe('opening-wkxkvfeaed');
        expect(proposeNode(index, room.id, 'blind', 'Terrace', new Set(), 'blind')).toBe('opening-wkxkvfeaed');
    });

    it('where the room has the cloth blind of a window, the name says which is meant', () => {
        const at = {position: [3, 1, 0], size: [1, 1, 0.2], angle: 0};
        const house = buildIndex([{id: 'l', storey: 0, rooms: [{id: 'r', name: 'Kitchen', polygon: [[0, 0], [6, 0], [6, 5], [0, 5]]}],
            pieces: [{id: 'w', kind: 'window', name: 'Window', ...at, shutter: {kind: 'awning'}}, {id: 't', kind: 'furniture', name: 'Terrace awning', position: [3, 2, 8], room: null, moves: ['slide', 'roll'], awning: {state: 1}}]}]);
        expect(proposeNode(house, 'r', 'blind', 'Kitchen window', new Set(), 'awning')).toBe('w');
        expect(proposeNode(house, 'r', 'blind', 'Terrace', new Set(), 'awning')).toBe('t');
    });

    describe('in the floor plan', () => {
        const draw = (st, defs = [def()]) => {
            const host = document.createElement('div');
            render(storeyPlan({plan, storey: 0, state: 'house', defs, states: new Map([['a', st]]), size: [784, 484]}), host);
            return host;
        };
        const depth = host => Number(host.querySelector('.awning .mark').getAttribute('height'));

        it('lies in front of the house as far as it is out; without a device the garden is left out as ever', () => {
            expect(draw({}, []).querySelector('.awning')).toBeNull();
            expect(depth(draw({position: 100}))).toBeCloseTo(300);
            expect(depth(draw({position: 0}))).toBeCloseTo(29);
            expect(depth(draw({position: 0, invert: true}))).toBeCloseTo(300);
            expect(depth(draw({position: null}))).toBeCloseTo(300 - 271 * 0.6); // as drawn
            const host = draw({position: 50});
            expect(Number(host.querySelector('.awning .mark').getAttribute('y'))).toBe(-150); // from the wall
            expect(host.querySelector(`[data-piece="${ID}"]`).getAttribute('aria-label')).toBe('Markise: out 50 %');
        });

        it('in words', () => {
            expect([{position: 0}, {position: 40}, {position: 0, invert: true}, {position: null}].map(st => stateText('blind', st, true))).toEqual(['in', 'out 40 %', 'out 100 %', '']);
            expect(stateText('blind', {position: 40})).toBe('open 40 %');
        });
    });
});
