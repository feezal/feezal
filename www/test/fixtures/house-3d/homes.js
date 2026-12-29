// Test houses for feezal-element-basic-house-3d: .sh3d archives built in memory, so no binary fixture and no
// third-party model is committed. Shared by the unit tests (Node) and the browser tests.
//
// - syntheticHome(): a small two-storey house written here — every feature the importer handles in one file
//   (a garden level beside the ground floor, a hidden level, ids on some elements and not on others, a door
//   and a window with a hinged leaf and glass, a lamp with a light source, a repeated chair, a furniture
//   group, a tree, a stored camera).
// - openingsHome(): one door model in the ways Sweet Home 3D files carry it — mirrored, hinged on the right,
//   turned, drawn open by its catalogue (as some "open door" models are), with its glass as a group of its own.
// - twoRoomsHome(): two rooms sharing a wall, a ceiling lamp close to that wall — whether light leaks through it.
// - finRowObj(): a radiator-like model of thin fins in a row, each face finely subdivided — whether simplifying
//   it to a small budget keeps the fins.
// - materialsHome(): one chair model four times, its metal made invisible, half transparent, recoloured, or left
//   alone — how Sweet Home 3D's per-piece material overrides come through.
// - offsetHome(): a two-storey house drawn far from the plan's origin (x 12…20 m, y 8…14 m), as many Sweet Home 3D
//   plans are, with a garden drawn as a room on a level of its own reaching far to one side — where the camera
//   turns about.
// - tiltedHome(): pieces turned about their horizontal axes (pitch, roll, both, mirrored, a model that does not
//   fill its box) — where they lean and stand.
// - shelfHome(): a shelf unit (Sweet Home 3D 7.2's own element for a piece with boards to put things on) in a
//   furniture group and on its own, with a vase on a board.
// - gableHome(): an attic whose gable walls rise to a ridge — a room along the ridge, one with a flat ceiling, one
//   with its points in another order — over a storey with sloping walls as well.
// - stairHome(): two storeys joined by staircases — a straight one, a mirrored and turned one with a cut corner, one
//   that ends below the ceiling, one marked not to cut — and a third storey none of them reaches.
// - cutOutHome(): openings that are not their whole box — an arched window, a slanted one as drawn, mirrored and
//   turned, one not quite in line with its wall, and a door saved open, whose box is wider than its hole.
// - roundHome(): round walls — a quarter to each side, a half and three quarters of a circle.
// - userGuideHome(xml): the Home.xml of Sweet Home 3D's user guide example (see README.md for its credit and
//   licence) with every model replaced by a plain box, so the structure is real and the models are ours.
import {zipSync, strToU8} from 'fflate';

/** An OBJ box [x0..x1]×[y0..y1]×[z0..z1] as faces of `group` with `material`; `base` is the 1-based vertex offset. */
function box(lines, base, [x0, y0, z0], [x1, y1, z1], group, material) {
    const v = [
        [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
        [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ];
    lines.push(`g ${group}`, `usemtl ${material}`);
    for (const p of v) lines.push(`v ${p.join(' ')}`);
    const f = [[1, 4, 3, 2], [5, 6, 7, 8], [1, 2, 6, 5], [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8]];
    for (const q of f) lines.push(`f ${q.map(i => i + base).join(' ')}`);
    return base + 8;
}

const MTL = [
    'newmtl wood', 'Kd 0.6 0.4 0.2',
    'newmtl metal', 'Kd 0.7 0.7 0.72',
    'newmtl glass', 'Kd 0.8 0.9 1', 'd 0.3',
    'newmtl leaves', 'Kd 0.2 0.5 0.1',
].join('\n');

/** A door or window: a frame and one hinged leaf with a glass pane, in a 1×1×0.1 box (the importer fits it). */
function openingObj() {
    const l = ['mtllib parts.mtl'];
    let b = 0;
    b = box(l, b, [0, 0, 0], [0.1, 1, 0.1], 'frame', 'wood');
    b = box(l, b, [0.9, 0, 0], [1, 1, 0.1], 'frame', 'wood');
    b = box(l, b, [0.1, 0.9, 0], [0.9, 1, 0.1], 'frame', 'wood');
    b = box(l, b, [0.1, 0, 0.04], [0.9, 0.9, 0.06], 'sweethome3d_opening_on_hinge_1_leaf', 'wood');
    box(l, b, [0.2, 0.2, 0.045], [0.8, 0.8, 0.055], 'sweethome3d_opening_on_hinge_1_pane', 'glass');
    return l.join('\n');
}

/**
 * A door whose leaf is drawn as in some catalogues: open, standing out of the frame towards the front (+z) from a
 * hinge at the left. The glass is a group of its own on the same hinge, as Sweet Home 3D's window panes are.
 */
function openDoorObj() {
    const l = ['mtllib parts.mtl'];
    let b = 0;
    b = box(l, b, [0, 0, 0], [0.1, 1, 0.1], 'frame', 'wood');
    b = box(l, b, [0.9, 0, 0], [1, 1, 0.1], 'frame', 'wood');
    b = box(l, b, [0.1, 0.9, 0], [0.9, 1, 0.1], 'frame', 'wood');
    b = box(l, b, [0.1, 0, 0.1], [0.14, 0.9, 0.9], 'sweethome3d_opening_on_hinge_1_leaf', 'wood');
    box(l, b, [0.11, 0.2, 0.2], [0.13, 0.8, 0.8], 'sweethome3d_window_pane_on_hinge_1_glass', 'glass');
    return l.join('\n');
}

/** A closed door with its glass as a window pane group of its own (the leaf group has no glass). */
function paneDoorObj() {
    const l = ['mtllib parts.mtl'];
    let b = 0;
    b = box(l, b, [0, 0, 0], [0.1, 1, 0.1], 'frame', 'wood');
    b = box(l, b, [0.9, 0, 0], [1, 1, 0.1], 'frame', 'wood');
    b = box(l, b, [0.1, 0.9, 0], [0.9, 1, 0.1], 'frame', 'wood');
    b = box(l, b, [0.1, 0, 0.04], [0.9, 0.9, 0.06], 'sweethome3d_opening_on_hinge_1_leaf', 'wood');
    box(l, b, [0.2, 0.2, 0.045], [0.8, 0.8, 0.055], 'sweethome3d_window_pane_on_hinge_1_glass', 'glass');
    return l.join('\n');
}

function chairObj() {
    const l = ['mtllib parts.mtl'];
    let b = 0;
    b = box(l, b, [0, 0.45, 0], [0.45, 0.5, 0.45], 'seat', 'wood');
    b = box(l, b, [0, 0.5, 0], [0.45, 0.95, 0.05], 'back', 'wood');
    for (const [x, z] of [[0, 0], [0.4, 0], [0, 0.4], [0.4, 0.4]]) b = box(l, b, [x, 0, z], [x + 0.05, 0.45, z + 0.05], 'leg', 'metal');
    return l.join('\n');
}

function lampObj() {
    const l = ['mtllib parts.mtl'];
    let b = 0;
    b = box(l, b, [0.45, 0, 0.45], [0.55, 0.8, 0.55], 'stand', 'metal');
    box(l, b, [0.2, 0.8, 0.2], [0.8, 1, 0.8], 'shade', 'glass');
    return l.join('\n');
}

/** A tree of 1000 loose leaves: enough islands that the importer replaces it with a hull. */
function treeObj() {
    const l = ['mtllib parts.mtl', 'g trunk', 'usemtl wood'];
    let b = box(l, 0, [0.45, 0, 0.45], [0.55, 0.5, 0.55], 'trunk', 'wood');
    l.push('g crown', 'usemtl leaves');
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 1000; i++) {
        const [x, y, z] = [rnd(), 0.5 + rnd() * 0.5, rnd()];
        l.push(`v ${x} ${y} ${z}`, `v ${x + 0.02} ${y} ${z}`, `v ${x} ${y + 0.02} ${z}`, `v ${x} ${y} ${z + 0.02}`);
        const v = [1, 2, 3, 4].map(k => k + b);
        l.push(`f ${v[0]} ${v[2]} ${v[1]}`, `f ${v[0]} ${v[1]} ${v[3]}`, `f ${v[0]} ${v[3]} ${v[2]}`, `f ${v[1]} ${v[2]} ${v[3]}`);
        b += 4;
    }
    return l.join('\n');
}

function boxObj() {
    const l = ['mtllib parts.mtl'];
    box(l, 0, [0, 0, 0], [1, 1, 1], 'body', 'wood');
    return l.join('\n');
}

/** Four walls around [x0,y0]-[x1,y1] on a level, chained at their ends. */
function rectWalls(prefix, level, [x0, y0], [x1, y1], withIds) {
    const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const id = i => `${prefix}-${(i + 4) % 4}`;
    return pts.map((p, i) => {
        const q = pts[(i + 1) % 4];
        const ids = withIds ? `id='${id(i)}' wallAtStart='${id(i - 1)}' wallAtEnd='${id(i + 1)}' ` : '';
        return `<wall ${ids}level='${level}' xStart='${p[0]}' yStart='${p[1]}' xEnd='${q[0]}' yEnd='${q[1]}' height='250' thickness='20'/>`;
    }).join('\n  ');
}

const room = (attrs, [x0, y0], [x1, y1]) =>
    `<room ${attrs} areaVisible='true'><point x='${x0}' y='${y0}'/><point x='${x1}' y='${y0}'/><point x='${x1}' y='${y1}'/><point x='${x0}' y='${y1}'/></room>`;

export const SYNTHETIC = {
    levels: ['ground', 'garden', 'upper', 'hidden'],
    storeys: ['ground', 'upper'],
    // the ground floor room has an id; the upper one has none, so the importer derives one
    rooms: {living: 'room-living'},
};

export function syntheticHomeXml() {
    return `<?xml version='1.0'?>
<home version='7200' name='synthetic.sh3d' wallHeight='250.0'>
  <level id='ground' name='Ground floor' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  <level id='garden' name='Garden' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='1'/>
  <level id='upper' name='Upper floor' elevation='262.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  <level id='hidden' name='Hidden' elevation='524.0' floorThickness='12.0' height='250.0' elevationIndex='0' viewable='false'/>
  <observerCamera attribute='storedCamera' name='Front' x='300' y='900' z='170' yaw='3.14' pitch='0.2' fieldOfView='1.0'/>
  <compass x='-100' y='-100' diameter='100' northDirection='0.5' longitude='0.1' latitude='0.8' timeZone='UTC'/>
  ${rectWalls('wg', 'ground', [0, 0], [600, 400], true)}
  ${rectWalls('wu', 'upper', [0, 0], [600, 400], false)}
  ${room("id='room-living' level='ground' name='Living'", [10, 10], [590, 390])}
  ${room("level='upper' name='Bedroom'", [10, 10], [590, 390])}
  ${room("id='room-terrace' level='garden' name='Terrace'", [0, 420], [600, 600])}
  <doorOrWindow id='door-front' level='ground' name='Front door' model='models/opening.obj' x='300' y='400' elevation='0' angle='0' width='90' depth='20' height='210' wallThickness='1' wallDistance='0'>
    <sash xAxis='0.0' yAxis='0.5' width='0.9' startAngle='0.0' endAngle='-1.5707964'/>
  </doorOrWindow>
  <doorOrWindow id='window-upper' level='upper' name='Window' model='models/opening.obj' x='150' y='0' elevation='90' angle='0' width='100' depth='20' height='120' wallThickness='1' wallDistance='0'>
    <sash xAxis='0.0' yAxis='0.5' width='0.9' startAngle='0.0' endAngle='-1.5707964'/>
  </doorOrWindow>
  <light id='lamp-1' level='ground' name='Floor lamp' model='models/lamp.obj' x='100' y='100' elevation='0' width='40' depth='40' height='160' power='0.5'>
    <lightSource x='0.5' y='0.5' z='0.9' color='00FFEECC' diameter='0.3'/>
  </light>
  <furnitureGroup id='group-dining' level='ground' name='Dining' x='400' y='200' width='100' depth='100' height='95'>
    <pieceOfFurniture id='chair-1' level='ground' name='Chair' model='models/chair.obj' x='370' y='170' width='45' depth='45' height='95'/>
    <pieceOfFurniture id='chair-2' level='ground' name='Chair' model='models/chair.obj' x='430' y='230' angle='3.14159' width='45' depth='45' height='95'/>
  </furnitureGroup>
  <pieceOfFurniture id='chair-3' level='ground' name='Chair' model='models/chair.obj' x='200' y='300' width='45' depth='45' height='95'/>
  <pieceOfFurniture level='upper' name='Bed' model='models/box.obj' x='300' y='200' width='160' depth='200' height='45' color='FF8080C0'/>
  <pieceOfFurniture level='upper' name='Bed' model='models/box.obj' x='450' y='200' width='90' depth='200' height='45' visible='false'/>
  <pieceOfFurniture id='tree-1' level='garden' name='Tree' model='models/tree.obj' x='-200' y='700' width='300' depth='300' height='600'/>
  <pieceOfFurniture id='missing' level='ground' name='Lost' model='models/missing.obj' x='50' y='50' width='10' depth='10' height='10'/>
</home>`;
}

const modelFiles = () => ({
    'models/parts.mtl': MTL,
    'models/opening.obj': openingObj(),
    'models/chair.obj': chairObj(),
    'models/lamp.obj': lampObj(),
    'models/tree.obj': treeObj(),
    'models/box.obj': boxObj(),
});

function zip(files) {
    const out = {};
    for (const [k, v] of Object.entries(files)) out[k] = typeof v === 'string' ? strToU8(v) : v;
    return zipSync(out, {level: 1});
}

/** The synthetic house as .sh3d bytes. */
export function syntheticHome() {
    return zip({'Home.xml': syntheticHomeXml(), ...modelFiles()});
}

// the sash of a door hinged at the left (xAxis 0) that opens towards its front (endAngle −90°), and of one hinged
// at the right (xAxis 1) that turns from 180° to 270°: towards its front as well
const SASH_LEFT = "<sash xAxis='0.0' yAxis='0.5' width='0.9' startAngle='0.0' endAngle='-1.5707964'/>";
const SASH_RIGHT = "<sash xAxis='1.0' yAxis='0.5' width='0.9' startAngle='3.1415927' endAngle='4.712389'/>";
// the open model is 0.9 deep: the hinge stands at the frame's front face (z = 0.1 of 0.9)
const SASH_OPEN = "<sash xAxis='0.1111' yAxis='0.1111' width='0.9' startAngle='0.0' endAngle='-1.5707964'/>";

/** Doors in a row on one wall (y = 400 cm), each 90 cm wide: what each is about is in its id. */
export function openingsHomeXml() {
    const door = (id, model, x, extra, sash, depth = 10) => `<doorOrWindow id='${id}' level='ground' name='Door' model='models/${model}.obj' x='${x}' y='400' elevation='0' width='90' depth='${depth}' height='200' wallThickness='1' wallDistance='0' ${extra}>${sash}</doorOrWindow>`;
    return `<?xml version='1.0'?>
<home version='7200' name='openings.sh3d' wallHeight='250.0'>
  <level id='ground' name='Ground floor' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  ${rectWalls('w', 'ground', [0, 0], [1200, 400], true)}
  ${room("id='room-inside' level='ground' name='Inside'", [10, 10], [1190, 390])}
  ${door('door-plain', 'pane-door', 100, "angle='0'", SASH_LEFT)}
  ${door('door-mirrored', 'pane-door', 300, "angle='0' modelMirrored='true'", SASH_LEFT)}
  ${door('door-right', 'pane-door', 500, "angle='0'", SASH_RIGHT)}
  ${door('door-turned', 'pane-door', 700, "angle='3.1415927'", SASH_LEFT)}
  ${door('door-drawn-open', 'open-door', 900, "angle='0'", SASH_OPEN, 90)}
  ${door('door-drawn-open-mirrored', 'open-door', 1100, "angle='0' modelMirrored='true'", SASH_OPEN, 90)}
</home>`;
}

/** The doors' house as .sh3d bytes. */
export function openingsHome() {
    return zip({'Home.xml': openingsHomeXml(), 'models/parts.mtl': MTL, 'models/pane-door.obj': paneDoorObj(), 'models/open-door.obj': openDoorObj()});
}

/** Two rooms side by side (x 0…400 and 400…800 cm) with a wall between them; a lamp 40 cm from that wall. */
export function twoRoomsHomeXml() {
    return `<?xml version='1.0'?>
<home version='7200' name='two-rooms.sh3d' wallHeight='250.0'>
  <level id='ground' name='Ground floor' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  ${rectWalls('w', 'ground', [0, 0], [800, 400], true)}
  <wall id='w-mid' level='ground' xStart='400' yStart='0' xEnd='400' yEnd='400' height='250' thickness='20'/>
  ${room("id='room-lit' level='ground' name='Lit'", [10, 10], [390, 390])}
  ${room("id='room-dark' level='ground' name='Dark'", [410, 10], [790, 390])}
  <light id='lamp-wall' level='ground' name='Ceiling lamp' model='models/lamp.obj' x='360' y='200' elevation='200' width='30' depth='30' height='20' power='0.5'>
    <lightSource x='0.5' y='0.5' z='0.1' color='00FFEECC' diameter='0.3'/>
  </light>
</home>`;
}

/** The two rooms as .sh3d bytes. */
export function twoRoomsHome() {
    return zip({'Home.xml': twoRoomsHomeXml(), 'models/parts.mtl': MTL, 'models/lamp.obj': lampObj()});
}

/** A face of a box subdivided n×n: `corner` + i/n·u + j/n·v; returns the next vertex offset. */
function grid(lines, base, corner, u, v, n) {
    for (let j = 0; j <= n; j++) {
        for (let i = 0; i <= n; i++) lines.push(`v ${[0, 1, 2].map(k => corner[k] + (u[k] * i) / n + (v[k] * j) / n).join(' ')}`);
    }
    const at = (i, j) => base + 1 + j * (n + 1) + i;
    for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) lines.push(`f ${at(i, j)} ${at(i + 1, j)} ${at(i + 1, j + 1)}`, `f ${at(i, j)} ${at(i + 1, j + 1)} ${at(i, j + 1)}`);
    }
    return base + (n + 1) * (n + 1);
}

/** FIN_ROW.fins fins, FIN_ROW.thickness thick, FIN_ROW.pitch apart along x, 0.6 high and 0.1 deep; each face n×n. */
export const FIN_ROW = {fins: 16, thickness: 0.004, pitch: 0.05};
export function finRowObj(n = 8) {
    const l = ['mtllib parts.mtl', 'g fins', 'usemtl metal'];
    let b = 0;
    const {fins, thickness: t, pitch} = FIN_ROW;
    for (let k = 0; k < fins; k++) {
        const x0 = k * pitch, x1 = x0 + t;
        b = grid(l, b, [x0, 0, 0], [0, 0, 0.1], [0, 0.6, 0], n); // left face
        b = grid(l, b, [x1, 0, 0], [0, 0.6, 0], [0, 0, 0.1], n); // right face
        b = grid(l, b, [x0, 0, 0], [0, 0.6, 0], [t, 0, 0], n); // back
        b = grid(l, b, [x0, 0, 0.1], [t, 0, 0], [0, 0.6, 0], n); // front
        b = grid(l, b, [x0, 0, 0], [t, 0, 0], [0, 0, 0.1], n); // bottom
        b = grid(l, b, [x0, 0.6, 0], [0, 0, 0.1], [t, 0, 0], n); // top
    }
    return l.join('\n');
}

/** One chair model four times: its metal (the legs) invisible, half transparent, recoloured green, or as drawn. */
export function materialsHomeXml() {
    const chair = (id, x, material) => `<pieceOfFurniture id='${id}' level='ground' name='Chair' model='models/chair.obj' x='${x}' y='200' width='45' depth='45' height='95'>${material}</pieceOfFurniture>`;
    return `<?xml version='1.0'?>
<home version='7200' name='materials.sh3d' wallHeight='250.0'>
  <level id='ground' name='Ground floor' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  ${rectWalls('w', 'ground', [0, 0], [800, 400], true)}
  ${room("id='room-inside' level='ground' name='Inside'", [10, 10], [790, 390])}
  ${chair('chair-plain', 100, '')}
  ${chair('chair-hidden-legs', 250, "<material name='metal' color='00000000'/>")}
  ${chair('chair-glass-legs', 400, "<material name='metal' color='80FF0000'/>")}
  ${chair('chair-green-legs', 550, "<material name='metal' color='FF00FF00'/>")}
</home>`;
}

/** The chairs' house as .sh3d bytes. */
export function materialsHome() {
    return zip({'Home.xml': materialsHomeXml(), 'models/parts.mtl': MTL, 'models/chair.obj': chairObj()});
}

/** The offset house's walls (cm): x 1200…2000, y 800…1400; storeys at 0 and 262 cm; the garden x −1000…2000. */
export const OFFSET_HOME = {min: [1200, 800], max: [2000, 1400]};
export function offsetHomeXml() {
    const {min, max} = OFFSET_HOME;
    const inner = d => [[min[0] + d, min[1] + d], [max[0] - d, max[1] - d]];
    return `<?xml version='1.0'?>
<home version='7200' name='offset.sh3d' wallHeight='250.0'>
  <level id='ground' name='Ground floor' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  <level id='garden' name='Garden' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='1'/>
  <level id='upper' name='Upper floor' elevation='262.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  ${rectWalls('wg', 'ground', min, max, true)}
  ${room("id='room-garden' level='garden' name='Garden' ceilingVisible='false'", [-1000, 600], [2000, 1600])}
  ${rectWalls('wu', 'upper', min, max, true)}
  ${room("id='room-down' level='ground' name='Down'", ...inner(10))}
  ${room("id='room-up' level='upper' name='Up'", ...inner(10))}
  <pieceOfFurniture id='box-1' level='ground' name='Box' model='models/box.obj' x='1400' y='1000' width='80' depth='80' height='80'/>
</home>`;
}

/** The offset house as .sh3d bytes. */
export function offsetHome() {
    return zip({'Home.xml': offsetHomeXml(), 'models/parts.mtl': MTL, 'models/box.obj': boxObj()});
}

/** A Home.xml (text) with each of its models replaced by a box. */
export function homeWithBoxes(xml) {
    const files = {'Home.xml': xml};
    for (const m of xml.matchAll(/\smodel=['"]([^'"]+)['"]/g)) {
        files[m[1]] = boxObj();
        files[m[1].slice(0, m[1].lastIndexOf('/') + 1) + 'parts.mtl'] = MTL;
    }
    return zip(files);
}

/** A roof slope: a slab 0.1 thick that rises from the front (z = 0) to the back (z = 1) of its 1×1×1 box. */
function slopeObj() {
    const l = ['mtllib parts.mtl', 'g slope', 'usemtl wood'];
    const v = [];
    for (const z of [0, 1]) for (const [x, dy] of [[0, 0], [1, 0], [1, 0.1], [0, 0.1]]) v.push([x, z * 0.9 + dy, z]);
    for (const p of v) l.push(`v ${p.join(' ')}`);
    for (const q of [[1, 4, 3, 2], [5, 6, 7, 8], [1, 2, 6, 5], [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8]]) l.push(`f ${q.join(' ')}`);
    return l.join('\n');
}

/**
 * A house with a roof as Sweet Home 3D has them: two storeys (x 0…600, y 0…400 cm; the attic at 262 cm), and on
 * the attic two roof pieces of 600 × 190 cm rising towards each other — "Roof" from y 5 to 195, its mirror image
 * beyond a slit of `gap` cm. A chair stands under them.
 */
export function roofHomeXml({gap = 30, names = ['Roof', 'Rotes Schieferdach']} = {}) {
    const slope = (id, name, y, angle) => `<pieceOfFurniture id='${id}' level='attic' name='${name}' model='models/slope.obj' x='300' y='${y}' angle='${angle}' width='600' depth='190' height='150'/>`;
    return `<?xml version='1.0'?>
<home version='7200' name='roof.sh3d' wallHeight='250.0'>
  <level id='ground' name='Ground floor' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  <level id='attic' name='Attic' elevation='262.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  ${rectWalls('wg', 'ground', [0, 0], [600, 400], true)}
  ${rectWalls('wa', 'attic', [0, 0], [600, 400], true)}
  ${room("id='room-down' level='ground' name='Down'", [10, 10], [590, 390])}
  ${room("id='room-attic' level='attic' name='Attic' ceilingVisible='false'", [10, 10], [590, 390])}
  ${slope('roof-a', names[0], 100, 0)}
  ${slope('roof-b', names[1], 195 + gap + 95, 3.1415927)}
  <pieceOfFurniture id='chair-attic' level='attic' name='Chair' model='models/chair.obj' x='300' y='100' width='45' depth='45' height='95'/>
</home>`;
}

/** The house with a roof as .sh3d bytes. */
export function roofHome(o) {
    return zip({'Home.xml': roofHomeXml(o), 'models/parts.mtl': MTL, 'models/slope.obj': slopeObj(), 'models/chair.obj': chairObj()});
}

/** A flat triangle, 0.1 thick, in a 1×0.1×1 box: tilted, it reaches less far than its box would. */
function wedgeObj() {
    const l = ['mtllib parts.mtl', 'g wedge', 'usemtl wood'];
    for (const y of [0, 0.1]) for (const [x, z] of [[0, 0], [1, 0], [0, 1]]) l.push(`v ${x} ${y} ${z}`);
    l.push('f 1 2 3', 'f 4 6 5', 'f 1 4 5 2', 'f 2 5 6 3', 'f 3 6 4 1');
    return l.join('\n');
}

/** Pieces of 200 × 100 × 20 cm (width × depth × height), 50 cm above the floor, turned about their horizontal axes. */
export const TILT = {pitch: 0.3, roll: 0.5, width: 2, depth: 1, height: 0.2, bottom: 0.5};
export function tiltedHomeXml() {
    const piece = (id, model, x, attrs) => `<pieceOfFurniture id='${id}' level='ground' name='Board' model='models/${model}.obj' x='${x}' y='300' elevation='50' width='200' depth='100' height='20' ${attrs}/>`;
    const {pitch, roll} = TILT;
    return `<?xml version='1.0'?>
<home version='7200' name='tilted.sh3d' wallHeight='250.0'>
  <level id='ground' name='Ground floor' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  ${room("id='room-inside' level='ground' name='Inside'", [0, 0], [2000, 600])}
  ${piece('roll', 'box', 200, `roll='${roll}'`)}
  ${piece('pitch', 'box', 500, `pitch='${pitch}'`)}
  ${piece('both', 'box', 800, `pitch='${pitch}' roll='${roll}'`)}
  ${piece('wedge', 'wedge', 1100, `roll='${roll}'`)}
  ${piece('wedge-mirrored', 'wedge', 1400, `roll='${roll}' modelMirrored='true'`)}
  ${piece('wedge-turned', 'wedge', 1700, `pitch='${pitch}' roll='${roll}' angle='1.2'`)}
</home>`;
}

/** The tilted pieces' house as .sh3d bytes. */
export function tiltedHome() {
    return zip({'Home.xml': tiltedHomeXml(), 'models/parts.mtl': MTL, 'models/box.obj': boxObj(), 'models/wedge.obj': wedgeObj()});
}

/** Two shelf units, one of them in a group, and a box on a board of the first. */
export function shelfHomeXml() {
    return `<?xml version='1.0'?>
<home version='7200' name='shelf.sh3d' wallHeight='250.0'>
  <level id='ground' name='Ground floor' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  ${room("id='room-inside' level='ground' name='Inside'", [0, 0], [600, 400])}
  <pieceOfFurniture id='vase' level='ground' name='Vase' model='models/box.obj' x='100' y='50' elevation='90' width='10' depth='10' height='20'/>
  <shelfUnit id='shelf' level='ground' name='Shelf' model='models/chair.obj' x='100' y='50' angle='0' width='80' depth='30' height='180' color='FF3366CC'>
    <shelf elevation='0.5'/>
    <shelf xLower='0.05' yLower='0.0' zLower='0.55' xUpper='0.95' yUpper='1.0' zUpper='0.95'/>
  </shelfUnit>
  <furnitureGroup id='group-wall' level='ground' name='Wall' x='400' y='50' width='80' depth='30' height='180'>
    <shelfUnit id='shelf-grouped' name='Shelf' model='models/chair.obj' x='400' y='50' width='80' depth='30' height='180'/>
  </furnitureGroup>
</home>`;
}

/** The shelves' house as .sh3d bytes. */
export function shelfHome() {
    return zip({'Home.xml': shelfHomeXml(), 'models/parts.mtl': MTL, 'models/box.obj': boxObj(), 'models/chair.obj': chairObj()});
}

/**
 * A gable house, x 0…800, y 0…600 cm: the attic's side walls are 100 cm high, the gables rise to 300 cm at y 300,
 * its level is 250 cm high. The rooms' points stand on the walls' inner faces, with one at each end of the ridge.
 */
export const GABLE = {attic: 262, knee: 100, ridge: 300, ridgeY: 300};
export function gableHomeXml() {
    const {attic, knee, ridge, ridgeY} = GABLE;
    // clockwise from the back left corner, the gables (x = 800 and x = 0) as two walls each
    const pts = [[0, 0, knee], [800, 0, knee], [800, ridgeY, ridge], [800, 600, knee], [0, 600, knee], [0, ridgeY, ridge]];
    const walls = (prefix, level, share) => pts.map(([x, y, h], i) => {
        const [x2, y2, h2] = pts[(i + 1) % 6];
        return `<wall id='${prefix}-${i}' level='${level}' wallAtStart='${prefix}-${(i + 5) % 6}' wallAtEnd='${prefix}-${(i + 1) % 6}' xStart='${x}' yStart='${y}' xEnd='${x2}' yEnd='${y2}' height='${h * share}' heightAtEnd='${h2 * share}' thickness='20'/>`;
    }).join('\n  ');
    const poly = (attrs, points) => `<room ${attrs}>${points.map(([x, y]) => `<point x='${x}' y='${y}'/>`).join('')}</room>`;
    const outline = [[10, 10], [790, 10], [790, 300], [790, 590], [10, 590], [10, 300]];
    return `<?xml version='1.0'?>
<home version='7200' name='gable.sh3d' wallHeight='250.0'>
  <level id='ground' name='Ground floor' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  <level id='attic' name='Attic' elevation='${attic}' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  ${walls('wg', 'ground', 0.8)}
  ${walls('wa', 'attic', 1)}
  ${poly("id='room-below' level='ground' name='Below'", outline)}
  ${poly("id='room-ridge' level='attic' name='Ridge'", outline)}
  ${poly("id='room-ridge-turned' level='attic' name='Turned'", [...outline.slice(2), ...outline.slice(0, 2)].reverse())}
  ${poly("id='room-flat' level='attic' name='Flat' ceilingFlat='true'", outline)}
</home>`;
}

/** The gable house as .sh3d bytes, or the one room of it alone on its level. */
export function gableHome(only = null) {
    const xml = only ? gableHomeXml().replace(/<room id='([^']+)'.*?<\/room>/g, (m, id) => (id === only ? m : '')) : gableHomeXml();
    return zip({'Home.xml': xml});
}

/**
 * Three storeys, rooms of x 0…1000, y 0…600 cm; on the upper floor a second room, x 1000…1400. The straight stairs
 * stand free in the room, the bent ones across the border of the two rooms above.
 */
export function stairHomeXml() {
    const level = (id, i) => `<level id='${id}' name='${id}' elevation='${i * 262}' floorThickness='12.0' height='250.0' elevationIndex='0'/>`;
    const stairs = (id, x, y, height, attrs) => `<pieceOfFurniture id='${id}' level='ground' name='Stairs' model='models/box.obj' x='${x}' y='${y}' width='100' depth='300' height='${height}' ${attrs}/>`;
    return `<?xml version='1.0'?>
<home version='7200' name='stairs.sh3d' wallHeight='250.0'>
  ${['ground', 'upper', 'top'].map(level).join('')}
  ${stairs('straight', 200, 300, 262, "staircaseCutOutShape='M0,0 v1 h1 v-1 z'")}
  ${stairs('bent', 1000, 300, 250, "angle='1.5707964' modelMirrored='true' staircaseCutOutShape='M0,0 v1 h1 v-0.5 h-0.5 v-0.5 z'")}
  ${stairs('low', 500, 300, 240, "staircaseCutOutShape='M0,0 v1 h1 v-1 z'")}
  ${stairs('uncut', 650, 300, 262, "staircaseCutOutShape='false'")}
  ${room("id='room-ground' level='ground' name='Down'", [0, 0], [1400, 600])}
  ${room("id='room-upper' level='upper' name='Up'", [0, 0], [1000, 600])}
  ${room("id='room-beside' level='upper' name='Beside'", [1000, 0], [1400, 600])}
  ${room("id='room-top' level='top' name='Top'", [0, 0], [1000, 600])}
</home>`;
}

/** The stairs' house as .sh3d bytes. */
export function stairHome() {
    return zip({'Home.xml': stairHomeXml(), 'models/parts.mtl': MTL, 'models/box.obj': boxObj()});
}

/**
 * Windows of 100 × 100 cm, 80 cm up, in a wall along y = 400 (x 0…1200, 20 thick): what each is about is in its id.
 * The door is 90 × 200 in its frame, from x 955; its leaf, hinged on the left, was saved turned by 180°, so its box
 * in the file reaches 63 cm further to the left.
 */
export function cutOutHomeXml() {
    const opening = (id, x, attrs) => `<doorOrWindow id='${id}' level='ground' name='Window' model='models/box.obj' x='${x}' y='400' elevation='80' width='100' depth='10' height='100' ${attrs}/>`;
    const slant = "cutOutShape='M0,0 L0,1 L1,1 z'";
    return `<?xml version='1.0'?>
<home version='7200' name='cut-outs.sh3d' wallHeight='250.0'>
  <level id='ground' name='Ground floor' elevation='0.0' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  ${rectWalls('w', 'ground', [0, 0], [1200, 400], true)}
  ${opening('arch', 150, "cutOutShape='M0,1 v-0.5 a0.5,0.5 0 0,1 1,0 v0.5 z'")}
  ${opening('slant', 350, slant)}
  ${opening('slant-mirrored', 550, `${slant} modelMirrored='true'`)}
  ${opening('slant-turned', 750, `${slant} angle='3.1415927'`)}
  ${opening('slant-askew', 1130, `${slant} angle='0.03'`)}
  <doorOrWindow id='door-open' level='ground' name='Door' model='models/pane-door.obj' x='968.5' y='403' elevation='0' width='153' depth='16' height='200' cutOutShape='M0,0 v1 h1 v-1 z' wallThickness='0.625' wallDistance='0' wallWidth='0.588235' wallLeft='0.411765' wallHeight='1' wallTop='0'>
    <sash xAxis='0.470588' yAxis='0.625' width='0.470588' startAngle='0.0' endAngle='-1.5707964'/>
    <transformation name='sweethome3d_hinge_1' matrix='-1 0 0 0.2 0 1 0 0 0 0 -1 0.2'/>
  </doorOrWindow>
</home>`;
}

/** The cut-outs' house as .sh3d bytes. */
export function cutOutHome() {
    return zip({'Home.xml': cutOutHomeXml(), 'models/parts.mtl': MTL, 'models/box.obj': boxObj(), 'models/pane-door.obj': paneDoorObj()});
}

/**
 * One round wall per storey, 20 cm thick, from (0, 400) to (400, 400) cm. `centre` and `middle` (the arc's point half
 * way) are worked out by hand: a positive extent bulges to smaller y, seen from the start to larger x.
 */
export const ROUND = [
    {id: 'quarter', extent: Math.PI / 2, centre: [200, 600], middle: [200, 600 - 200 * Math.SQRT2]},
    {id: 'quarter-back', extent: -Math.PI / 2, centre: [200, 200], middle: [200, 200 + 200 * Math.SQRT2]},
    {id: 'half', extent: Math.PI, centre: [200, 400], middle: [200, 200]},
    {id: 'three-quarters', extent: 1.5 * Math.PI, centre: [200, 200], middle: [200, 200 - 200 * Math.SQRT2]},
];
export function roundHomeXml() {
    const levels = ROUND.map((r, i) => `<level id='${r.id}' name='${r.id}' elevation='${i * 262}' floorThickness='12.0' height='250.0' elevationIndex='0'/>
  <wall id='wall-${r.id}' level='${r.id}' xStart='0' yStart='400' xEnd='400' yEnd='400' height='250' thickness='20' arcExtent='${r.extent}'/>`).join('\n  ');
    return `<?xml version='1.0'?>
<home version='7200' name='round.sh3d' wallHeight='250.0'>
  ${levels}
</home>`;
}

/** The round walls' house as .sh3d bytes. */
export function roundHome() {
    return zip({'Home.xml': roundHomeXml()});
}
