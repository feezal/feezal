// A one-room house as three.js objects, with everything that moves and knows how (the extras `shutter`, `motion`,
// `moving`, `projector`, `screen`, `tilt` of format.js): plain boxes, made up. The room is x 0…6, z 0…5; the street
// (north, −z) side has a window with a roller shutter and a hinged door, the south side a sliding terrace door, the
// west side a garage door; a roof window leans at 40° above.
import {BoxGeometry, BufferAttribute, Group, Mesh, MeshStandardMaterial, Vector3} from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const colors = () => new MeshStandardMaterial({name: 'colors', vertexColors: true});

/** A box from corner to corner, painted. */
function box([x0, y0, z0], [x1, y1, z1], c = [0.6, 0.5, 0.4]) {
    const g = new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    g.deleteAttribute('uv');
    const n = g.attributes.position.count;
    g.setAttribute('color', new BufferAttribute(new Float32Array(Array.from({length: n}, () => c).flat()), 3));
    return g;
}

function node(name, extras, children = [], at = [0, 0, 0]) {
    const o = new Group();
    o.name = name;
    o.userData = extras;
    o.position.set(...at);
    if (children.length) o.add(...children);
    return o;
}

/** A merged node as the importer writes it: each piece with its vertex ranges. */
function merged(name, kind, list) {
    let first = 0;
    const pieces = list.map(([p, g]) => {
        const count = g.attributes.position.count;
        const out = {...p, ranges: {opaque: [first, count]}};
        first += count;
        return out;
    });
    return node(name, {kind, pieces}, [new Mesh(mergeGeometries(list.map(x => x[1])), colors())]);
}

/** A mesh with one morph target: every vertex moved by `move`. */
function morphing(g, move) {
    const p = g.attributes.position, by = new Float32Array(p.count * 3), v = new Vector3();
    for (let i = 0; i < p.count; i++) by.set(move(v.fromBufferAttribute(p, i)), i * 3);
    g.morphAttributes.position = [new BufferAttribute(by, 3)];
    g.morphTargetsRelative = true;
    return new Mesh(g, colors());
}

const leaf = (type, index, piece, at, mesh, extras) => node(`leaf:${type}_${index}`, {kind: 'leaf', type, index, piece, ...extras}, [mesh], at);
const moving = (piece, i, at, mesh, extras) => node(`moving:${piece}:${i}`, {kind: 'moving', piece, part: 'part', ...extras}, [mesh], at);

export const ROLLER = {
    kind: 'roller', color: '#334455', closed: 0, outside: true, position: [2, 0.9, -0.12], size: [1.2, 1.3, 0.015], motion: {type: 'roll', by: [0, 1.25, 0]},
};

/** The house; `edit(pieces, nodes)` may change the extras before the scene is put together. */
export function movingHouse(edit = () => {}) {
    const p = {
        window: {kind: 'window', id: 'window', name: 'Window', position: [2, 0.9, 0], size: [1.2, 1.3, 0.3], angle: 0, shutter: structuredClone(ROLLER)},
        door: {kind: 'door', id: 'door', name: 'Door', position: [4.5, 0, 0], size: [1, 2, 0.3], angle: 0},
        terrace: {kind: 'window', id: 'terrace', name: 'Terrace door', position: [3, 0, 5], size: [3, 2.2, 0.3], angle: Math.PI},
        garage: {kind: 'door', id: 'garage', name: 'Garage door', position: [0, 0, 2.5], size: [2.5, 2.1, 0.2], angle: -Math.PI / 2, openingType: 'door-garage'},
        roofwin: {kind: 'window', id: 'roofwin', name: 'Roof window', position: [3, 3, 1], size: [0.8, 0.95, 1.1], angle: 0, tilt: 0.7},
        curtain: {kind: 'furniture', id: 'curtain', name: 'Curtains', room: 'room', position: [3, 0, 4.7], size: [3, 2.4, 0.1], angle: Math.PI},
        wardrobe: {kind: 'furniture', id: 'wardrobe', name: 'Wardrobe', room: 'room', position: [5.6, 0, 2], size: [1, 2, 0.6], angle: Math.PI / 2},
        projector: {
            kind: 'furniture', id: 'projector', name: 'Projector', room: 'room', position: [4.5, 2.2, 2.5], size: [0.4, 0.2, 0.3], angle: Math.PI / 2,
            projector: {screen: 'screen', throw: 1.5, distance: 3, lens: [4.4, 2.3, 2.5], picture: {position: [0.4, 1.4, 2.5], size: [2, 1.125], angle: -Math.PI / 2}},
        },
        screen: {
            kind: 'furniture', id: 'screen', name: 'Screen', room: 'room', position: [0.38, 0.6, 2.5], size: [2.3, 1.6, 0.1], angle: -Math.PI / 2,
            screen: {position: [0.4, 1.4, 2.5], size: [2, 1.2], projectors: ['projector']},
        },
        awning: {kind: 'furniture', id: 'awning', name: 'Awning', position: [3, 2.3, 5.8], size: [3, 0.2, 1.4], angle: Math.PI},
    };
    const rolled = by => v => [0, Math.min(by, Math.max(0, -v.y)), 0];
    const gathered = to => v => [v.x * (to - 1), 0, 0];
    const n = {
        // hinged on the left, opens to the front (+z)
        door: leaf('hinge', 1, 'door', [4, 0, 0], new Mesh(box([0, 0, -0.02], [1, 2, 0.02]), colors()), {turn: -Math.PI / 2, side: 1, motion: {type: 'hinge', axis: [0, 1, 0], turn: -Math.PI / 2}, open: 0}),
        terrace: leaf('rail', 1, 'terrace', [3, 0, 5.05], new Mesh(box([0, 0, -0.02], [1.5, 2.2, 0.02]), colors()), {motion: {type: 'slide', by: [-1.4, 0, 0]}, open: 0}),
        garage: leaf('rail', 1, 'garage', [0.05, 2.1, 2.5], new Mesh(box([-0.02, -2.1, -1.25], [0.02, 0, 1.25]), colors()), {motion: {type: 'tilt', axis: [0, 0, -1], turn: -Math.PI / 2}, open: 0}),
        curtain1: moving('curtain', 1, [1.5, 0, 4.7], morphing(box([0, 0, -0.04], [1.5, 2.4, 0.04]), gathered(0.2)), {motion: {type: 'gather', axis: [1, 0, 0], to: 0.2}, state: 1, morph: true}),
        // drawn half open: the node stands in that pose
        wardrobe: moving('wardrobe', 1, [5.3, 0, 1.5], new Mesh(box([-0.02, 0, 0], [0.02, 2, 0.5]), colors()), {motion: {type: 'hinge', axis: [0, 1, 0], turn: 1.6}, state: 0.5}),
        drawer: moving('wardrobe', 2, [5.3 - 0.2, 0.1, 2.25], new Mesh(box([-0.02, 0, -0.25], [0.5, 0.3, 0.25]), colors()), {motion: {type: 'slide', by: [-0.4, 0, 0]}, state: 0.5}),
        screen: moving('screen', 1, [0.4, 2.1, 2.5], morphing(box([-0.002, -1.5, -1.1], [0.002, 0, 1.1]), rolled(1.4)), {motion: {type: 'roll', by: [0, 1.4, 0]}, state: 0, morph: true}),
        awning: moving('awning', 1, [3, 2.4, 5.2], new Mesh(box([-1.5, -0.02, 0], [1.5, 0.02, 1.4]), colors()), {motion: {type: 'slide', by: [0, 0, -1.2]}, state: 0}),
    };
    n.wardrobe.rotation.y = 1.6 * 0.5;
    edit(p, n);
    const small = x => box(x.position.map((v, i) => v - (i === 1 ? 0 : 0.05)), x.position.map((v, i) => v + (i === 1 ? 0.1 : 0.05)));
    const level = node('level:Ground', {kind: 'level', id: 'level', name: 'Ground', elevation: 0, height: 2.5, floorThickness: 0.1, elevationIndex: 0, visible: true, viewable: true}, [
        node('walls', {kind: 'walls'}, [new Mesh(mergeGeometries([
            box([-0.3, 0, -0.3], [1.4, 2.5, 0]), box([2.6, 0, -0.3], [4, 2.5, 0]), box([5, 0, -0.3], [6.3, 2.5, 0]), box([1.4, 0, -0.3], [2.6, 0.9, 0]), box([6, 0, 0], [6.3, 2.5, 5]),
        ]), colors())]),
        node('floors', {kind: 'floors'}, [new Mesh(box([0, -0.1, 0], [6, 0, 5]), colors())]),
        node('room:Living', {kind: 'room', id: 'room', name: 'Living', area: 30, floorElevation: 0, polygon: [[0, 0], [6, 0], [6, 5], [0, 5]], centre: [3, 0, 2.5]}),
        merged('openings', 'openings', [p.window, p.door, p.terrace, p.garage, p.roofwin].map(x => [x, small(x)])),
        merged('furniture', 'furniture', [p.curtain, p.wardrobe, p.projector, p.screen].map(x => [x, small(x)])),
        merged('outdoor', 'outdoor', [[p.awning, small(p.awning)]]),
        node('window:Terrace door', {...p.terrace}, [n.terrace]),
        node('door:Door', {...p.door}, [n.door]),
        node('door:Garage door', {...p.garage}, [n.garage]),
        node('moving', {kind: 'furniture'}, [n.curtain1, n.wardrobe, n.drawer, n.screen, n.awning]),
    ]);
    const root = new Group();
    root.add(node('house', {kind: 'house', format: 'feezal-house/1', units: 'm', up: 'Y', source: {app: 'SourHouse3D'}}, [level]));
    root.traverse(o => {
        if (o.isMesh && o.morphTargetInfluences) o.morphTargetInfluences[0] = o.parent.userData.state;
    });
    return root;
}

