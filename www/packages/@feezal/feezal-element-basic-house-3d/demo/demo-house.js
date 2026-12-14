// The demo house: a small two-storey family house as a Sweet Home 3D file (.sh3d), built here from boxes and
// cylinders. Every model, the plan and its names are written for feezal and are MIT like feezal — no third-party
// model, texture or plan is in it (see CREDITS.md). Used by the editor ("Use the demo house"), the showcase and
// the tests; the importer turns it into the house format like any other .sh3d.
//
// Ground floor: living room, kitchen, hall, WC, office; upper floor: bedroom, kids' room, landing, bathroom,
// guest room; a terrace and two trees on a garden level. Every room has a ceiling lamp, doors and windows have a
// hinged leaf (windows with glass), the living room has a floor lamp and a TV. Ids are fixed, so bindings made on
// the demo house survive a re-import.
import {zipSync, strToU8} from 'fflate';

export const DEMO_FILE_NAME = 'demo-house.sh3d';

/** What the demo house contains, for the credits shown in the editor. */
export const DEMO_CREDITS = 'The demo house and all of its models are built for feezal from simple shapes (MIT). It contains no third-party model, texture or plan.';

// ---------- models (OBJ in a 0..1 box; the importer fits each to its piece's size) ----------

/** An OBJ writer with boxes and n-sided prisms. */
function obj() {
    const lines = ['mtllib demo.mtl'];
    let base = 0;
    const api = {
        box([x0, y0, z0], [x1, y1, z1], group, material) {
            const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
            lines.push(`g ${group}`, `usemtl ${material}`);
            for (const p of v) lines.push(`v ${p.map(n => +n.toFixed(4)).join(' ')}`);
            for (const q of [[1, 4, 3, 2], [5, 6, 7, 8], [1, 2, 6, 5], [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8]]) lines.push(`f ${q.map(i => i + base).join(' ')}`);
            base += 8;
            return api;
        },
        /** A prism around the vertical axis at (cx, cz): radius r0 at y0, r1 at y1 (a cone when r1 = 0). */
        prism([cx, cz], [y0, y1], [r0, r1], n, group, material) {
            lines.push(`g ${group}`, `usemtl ${material}`);
            for (const [y, r] of [[y0, r0], [y1, r1]]) {
                for (let i = 0; i < n; i++) {
                    const a = (i / n) * Math.PI * 2;
                    lines.push(`v ${+(cx + Math.cos(a) * r).toFixed(4)} ${+y.toFixed(4)} ${+(cz + Math.sin(a) * r).toFixed(4)}`);
                }
            }
            const b = i => base + 1 + i, t = i => base + 1 + n + i;
            for (let i = 0; i < n; i++) {
                const j = (i + 1) % n;
                lines.push(`f ${b(i)} ${t(i)} ${t(j)} ${b(j)}`);
            }
            lines.push(`f ${[...Array(n).keys()].map(i => b(n - 1 - i)).join(' ')}`);
            lines.push(`f ${[...Array(n).keys()].map(i => t(i)).join(' ')}`);
            base += 2 * n;
            return api;
        },
        text: () => lines.join('\n'),
    };
    return api;
}

const MTL = [
    'newmtl wood', 'Kd 0.62 0.45 0.3',
    'newmtl light-wood', 'Kd 0.82 0.7 0.52',
    'newmtl fabric', 'Kd 0.45 0.52 0.6',
    'newmtl bedding', 'Kd 0.92 0.9 0.86',
    'newmtl metal', 'Kd 0.7 0.7 0.72',
    'newmtl white', 'Kd 0.95 0.95 0.95',
    'newmtl dark', 'Kd 0.12 0.12 0.14',
    'newmtl glass', 'Kd 0.8 0.9 1', 'd 0.3',
    'newmtl shade', 'Kd 1 0.97 0.9', 'd 0.6',
    'newmtl leaves', 'Kd 0.3 0.55 0.25',
    'newmtl bark', 'Kd 0.4 0.3 0.2',
].join('\n');

const MODELS = {
    'box.obj': () => obj().box([0, 0, 0], [1, 1, 1], 'body', 'light-wood').text(),
    'white-box.obj': () => obj().box([0, 0, 0], [1, 1, 1], 'body', 'white').text(),
    'cupboard.obj': () => obj().box([0, 0, 0], [1, 1, 1], 'body', 'light-wood').box([0.05, 0.1, 1], [0.95, 0.95, 1.01], 'doors', 'wood').text(),
    'sofa.obj': () => obj()
        .box([0, 0, 0], [1, 0.45, 1], 'seat', 'fabric')
        .box([0, 0.45, 0.75], [1, 1, 1], 'back', 'fabric')
        .box([0, 0.45, 0], [0.1, 0.7, 0.75], 'arm', 'fabric')
        .box([0.9, 0.45, 0], [1, 0.7, 0.75], 'arm', 'fabric').text(),
    'table.obj': () => {
        const o = obj().box([0, 0.92, 0], [1, 1, 1], 'top', 'wood');
        for (const [x, z] of [[0.03, 0.03], [0.92, 0.03], [0.03, 0.92], [0.92, 0.92]]) o.box([x, 0, z], [x + 0.05, 0.92, z + 0.05], 'leg', 'wood');
        return o.text();
    },
    'chair.obj': () => {
        const o = obj().box([0, 0.45, 0], [1, 0.52, 1], 'seat', 'wood').box([0, 0.52, 0.88], [1, 1, 1], 'back', 'wood');
        for (const [x, z] of [[0, 0], [0.88, 0], [0, 0.88], [0.88, 0.88]]) o.box([x, 0, z], [x + 0.12, 0.45, z + 0.12], 'leg', 'metal');
        return o.text();
    },
    'bed.obj': () => obj()
        .box([0, 0, 0], [1, 0.55, 1], 'frame', 'wood')
        .box([0.03, 0.55, 0.03], [0.97, 0.8, 0.97], 'mattress', 'bedding')
        .box([0, 0, 0], [1, 1, 0.06], 'headboard', 'wood').text(),
    'tv.obj': () => obj().box([0, 0.08, 0.3], [1, 1, 0.7], 'screen', 'dark').box([0.4, 0, 0], [0.6, 0.08, 1], 'stand', 'metal').text(),
    'bathtub.obj': () => obj().box([0, 0, 0], [1, 1, 1], 'tub', 'white').box([0.06, 0.4, 0.08], [0.94, 1.01, 0.92], 'water', 'glass').text(),
    'ceiling-lamp.obj': () => obj()
        .prism([0.5, 0.5], [0.7, 1], [0.03, 0.03], 6, 'cord', 'metal')
        .prism([0.5, 0.5], [0, 0.7], [0.5, 0.25], 12, 'shade', 'shade').text(),
    'floor-lamp.obj': () => obj()
        .prism([0.5, 0.5], [0, 0.04], [0.4, 0.4], 12, 'foot', 'metal')
        .prism([0.5, 0.5], [0.04, 0.75], [0.05, 0.05], 6, 'pole', 'metal')
        .prism([0.5, 0.5], [0.75, 1], [0.5, 0.3], 12, 'shade', 'shade').text(),
    'door.obj': () => obj()
        .box([0, 0, 0], [0.06, 1, 1], 'frame', 'wood').box([0.94, 0, 0], [1, 1, 1], 'frame', 'wood')
        .box([0.06, 0.96, 0], [0.94, 1, 1], 'frame', 'wood')
        .box([0.06, 0, 0.4], [0.94, 0.96, 0.6], 'sweethome3d_opening_on_hinge_1_leaf', 'white').text(),
    'window.obj': () => obj()
        .box([0, 0, 0], [0.08, 1, 1], 'frame', 'white').box([0.92, 0, 0], [1, 1, 1], 'frame', 'white')
        .box([0.08, 0, 0], [0.92, 0.08, 1], 'frame', 'white').box([0.08, 0.92, 0], [0.92, 1, 1], 'frame', 'white')
        .box([0.08, 0.08, 0.45], [0.92, 0.92, 0.55], 'sweethome3d_opening_on_hinge_1_sash', 'white')
        .box([0.14, 0.14, 0.47], [0.86, 0.86, 0.53], 'sweethome3d_opening_on_hinge_1_pane', 'glass').text(),
    'tree.obj': () => obj()
        .prism([0.5, 0.5], [0, 0.35], [0.06, 0.05], 6, 'trunk', 'bark')
        .prism([0.5, 0.5], [0.3, 1], [0.5, 0], 10, 'crown', 'leaves').text(),
};

// ---------- the plan (centimetres, Sweet Home 3D's coordinates: x right, y down the plan) ----------

const H = 250; // storey height
const UPPER = 262; // the upper floor's elevation (height + floor thickness)

const f = n => +n.toFixed(4);

/** Walls along a polyline, chained (each knows its neighbours, as Sweet Home 3D writes them). */
function walls(prefix, level, pts, {thickness, closed = false}) {
    const n = closed ? pts.length : pts.length - 1;
    const id = i => `${prefix}-${((i % n) + n) % n}`;
    const out = [];
    for (let i = 0; i < n; i++) {
        const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
        const start = closed || i > 0 ? ` wallAtStart='${id(i - 1)}'` : '';
        const end = closed || i < n - 1 ? ` wallAtEnd='${id(i + 1)}'` : '';
        out.push(`<wall id='${id(i)}' level='${level}'${start}${end} xStart='${a[0]}' yStart='${a[1]}' xEnd='${b[0]}' yEnd='${b[1]}' height='${H}' thickness='${thickness}'/>`);
    }
    return out;
}

const rect = ([x0, y0], [x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

function room(id, level, name, [x0, y0], [x1, y1]) {
    const points = rect([x0, y0], [x1, y1]).map(([x, y]) => `<point x='${x}' y='${y}'/>`).join('');
    return `<room id='${id}' level='${level}' name="${name}" areaVisible='true'>${points}</room>`;
}

function piece(tag, {id, level, name, model, x, y, elevation = 0, angle = 0, width, depth, height, body = ''}) {
    const a = angle ? ` angle='${f(angle)}'` : '';
    return `<${tag} id='${id}' level='${level}' name="${name}" model='models/${model}' x='${x}' y='${y}' elevation='${elevation}'${a} width='${width}' depth='${depth}' height='${height}'${tag === 'doorOrWindow' ? " wallThickness='1' wallDistance='0'" : ''}>${body}</${tag}>`;
}

const SASH = "<sash xAxis='0.0' yAxis='0.5' width='1.0' startAngle='0.0' endAngle='-1.5707964'/>";
const QUARTER = Math.PI / 2;

const door = (id, level, name, x, y, {angle = 0, width = 90, depth = 10} = {}) =>
    piece('doorOrWindow', {id, level, name, model: 'door.obj', x, y, angle, width, depth, height: 210, body: SASH});
const window_ = (id, level, name, x, y, {angle = 0, width = 120, height = 130, elevation = 90} = {}) =>
    piece('doorOrWindow', {id, level, name, model: 'window.obj', x, y, angle, width, depth: 20, height, elevation, body: SASH});
const ceilingLamp = (id, level, name, x, y) =>
    piece('light', {id, level, name, model: 'ceiling-lamp.obj', x, y, elevation: H - 45, width: 45, depth: 45, height: 45,
        body: "<lightSource x='0.5' y='0.5' z='0.05' color='00FFE9C4' diameter='0.6'/>"});
const furniture = (id, level, name, model, x, y, [width, depth, height], {angle = 0, elevation = 0} = {}) =>
    piece('pieceOfFurniture', {id, level, name, model, x, y, angle, elevation, width, depth, height});

/** The demo house's Home.xml. */
export function demoHomeXml() {
    const g = 'ground', u = 'upper', gd = 'garden';
    const parts = [
        // levels: the garden shares the ground floor's elevation (one storey in the view)
        `<level id='${g}' name='Ground floor' elevation='0' floorThickness='12' height='${H}' elevationIndex='0'/>`,
        `<level id='${gd}' name='Garden' elevation='0' floorThickness='12' height='${H}' elevationIndex='1'/>`,
        `<level id='${u}' name='Upper floor' elevation='${UPPER}' floorThickness='12' height='${H}' elevationIndex='0'/>`,
        // a place for the sun: Greenwich, the plan's north up
        "<compass x='-150' y='-150' diameter='100' northDirection='0' longitude='0' latitude='0.8985' timeZone='Europe/London'/>",
        // ground floor: outer walls 1000 × 800, inner walls
        ...walls('wg', g, rect([0, 0], [1000, 800]), {thickness: 20, closed: true}),
        ...walls('wgi1', g, [[600, 0], [600, 800]], {thickness: 10}),
        ...walls('wgi2', g, [[0, 500], [1000, 500]], {thickness: 10}),
        ...walls('wgi3', g, [[400, 500], [400, 800]], {thickness: 10}),
        room('room-living', g, 'Living room', [10, 10], [595, 495]),
        room('room-kitchen', g, 'Kitchen', [605, 10], [990, 495]),
        room('room-hall', g, 'Hall', [10, 505], [395, 790]),
        room('room-wc', g, 'WC', [405, 505], [595, 790]),
        room('room-office', g, 'Office', [605, 505], [990, 790]),
        door('door-front', g, 'Front door', 200, 800, {width: 100, depth: 20}),
        door('door-living', g, 'Living room door', 200, 500),
        door('door-wc', g, 'WC door', 400, 650, {angle: QUARTER, width: 80}),
        door('door-kitchen', g, 'Kitchen door', 600, 250, {angle: QUARTER}),
        door('door-office', g, 'Office door', 800, 500),
        window_('window-living-north', g, 'Living room window', 300, 0, {width: 160}),
        window_('window-living-west', g, 'Living room side window', 0, 250, {angle: QUARTER}),
        window_('window-kitchen', g, 'Kitchen window', 800, 0),
        window_('window-kitchen-east', g, 'Kitchen side window', 1000, 250, {angle: QUARTER}),
        window_('window-office', g, 'Office window', 1000, 650, {angle: QUARTER}),
        window_('window-wc', g, 'WC window', 500, 800, {width: 60, height: 70, elevation: 140}),
        ceilingLamp('lamp-living', g, 'Living room ceiling lamp', 300, 250),
        piece('light', {id: 'lamp-living-floor', level: g, name: 'Floor lamp', model: 'floor-lamp.obj', x: 60, y: 440, width: 40, depth: 40, height: 160,
            body: "<lightSource x='0.5' y='0.5' z='0.9' color='00FFDDAA' diameter='0.5'/>"}),
        ceilingLamp('lamp-kitchen', g, 'Kitchen ceiling lamp', 800, 250),
        ceilingLamp('lamp-hall', g, 'Hall ceiling lamp', 200, 650),
        ceilingLamp('lamp-wc', g, 'WC ceiling lamp', 500, 650),
        ceilingLamp('lamp-office', g, 'Office ceiling lamp', 800, 650),
        furniture('sofa-living', g, 'Sofa', 'sofa.obj', 300, 430, [220, 90, 85]),
        furniture('table-coffee', g, 'Coffee table', 'table.obj', 300, 300, [110, 60, 40]),
        furniture('sideboard-living', g, 'Sideboard', 'cupboard.obj', 300, 40, [180, 45, 55], {angle: Math.PI}),
        furniture('tv-living', g, 'TV', 'tv.obj', 300, 40, [120, 25, 75], {elevation: 55, angle: Math.PI}),
        furniture('armchair-living', g, 'Armchair', 'sofa.obj', 520, 260, [80, 80, 85], {angle: -QUARTER}),
        furniture('counter-kitchen', g, 'Kitchen counter', 'cupboard.obj', 800, 45, [360, 60, 90], {angle: Math.PI}),
        furniture('table-dining', g, 'Dining table', 'table.obj', 800, 320, [160, 90, 75]),
        furniture('chair-dining-1', g, 'Chair', 'chair.obj', 750, 260, [45, 45, 90], {angle: Math.PI}),
        furniture('chair-dining-2', g, 'Chair', 'chair.obj', 850, 260, [45, 45, 90], {angle: Math.PI}),
        furniture('chair-dining-3', g, 'Chair', 'chair.obj', 750, 380, [45, 45, 90]),
        furniture('chair-dining-4', g, 'Chair', 'chair.obj', 850, 380, [45, 45, 90]),
        furniture('wardrobe-hall', g, 'Wardrobe', 'cupboard.obj', 40, 650, [150, 50, 200], {angle: QUARTER}),
        furniture('wc-ground', g, 'Toilet', 'white-box.obj', 560, 740, [40, 60, 40], {angle: -QUARTER}),
        furniture('sink-ground', g, 'Washbasin', 'white-box.obj', 450, 530, [50, 40, 85], {angle: Math.PI}),
        furniture('desk-office', g, 'Desk', 'table.obj', 800, 745, [140, 70, 75]),
        furniture('chair-office', g, 'Desk chair', 'chair.obj', 800, 690, [50, 50, 95], {angle: Math.PI}),
        furniture('shelf-office', g, 'Bookshelf', 'cupboard.obj', 965, 600, [120, 35, 190], {angle: -QUARTER}),
        // upper floor
        ...walls('wu', u, rect([0, 0], [1000, 800]), {thickness: 20, closed: true}),
        ...walls('wui1', u, [[500, 0], [500, 450]], {thickness: 10}),
        ...walls('wui2', u, [[0, 450], [1000, 450]], {thickness: 10}),
        ...walls('wui3', u, [[300, 450], [300, 800]], {thickness: 10}),
        ...walls('wui4', u, [[700, 450], [700, 800]], {thickness: 10}),
        room('room-bedroom', u, 'Bedroom', [10, 10], [495, 445]),
        room('room-kids', u, "Kids' room", [505, 10], [990, 445]),
        room('room-guest', u, 'Guest room', [10, 455], [295, 790]),
        room('room-landing', u, 'Landing', [305, 455], [695, 790]),
        room('room-bathroom', u, 'Bathroom', [705, 455], [990, 790]),
        door('door-bedroom', u, 'Bedroom door', 400, 450),
        door('door-kids', u, "Kids' room door", 600, 450),
        door('door-bathroom', u, 'Bathroom door', 700, 625, {angle: QUARTER}),
        door('door-guest', u, 'Guest room door', 300, 625, {angle: QUARTER}),
        window_('window-bedroom', u, 'Bedroom window', 250, 0, {width: 140}),
        window_('window-bedroom-west', u, 'Bedroom side window', 0, 225, {angle: QUARTER}),
        window_('window-kids', u, "Kids' room window", 750, 0, {width: 140}),
        window_('window-kids-east', u, "Kids' room side window", 1000, 225, {angle: QUARTER}),
        window_('window-bathroom', u, 'Bathroom window', 850, 800, {width: 80, height: 90, elevation: 120}),
        window_('window-guest', u, 'Guest room window', 150, 800),
        window_('window-landing', u, 'Landing window', 500, 800, {width: 80}),
        ceilingLamp('lamp-bedroom', u, 'Bedroom ceiling lamp', 250, 225),
        ceilingLamp('lamp-kids', u, "Kids' room ceiling lamp", 750, 225),
        ceilingLamp('lamp-guest', u, 'Guest room ceiling lamp', 150, 625),
        ceilingLamp('lamp-landing', u, 'Landing ceiling lamp', 500, 625),
        ceilingLamp('lamp-bathroom', u, 'Bathroom ceiling lamp', 850, 625),
        furniture('bed-double', u, 'Double bed', 'bed.obj', 250, 300, [180, 200, 50], {angle: Math.PI}),
        furniture('nightstand-1', u, 'Night stand', 'cupboard.obj', 130, 390, [45, 40, 50], {angle: Math.PI}),
        furniture('nightstand-2', u, 'Night stand', 'cupboard.obj', 370, 390, [45, 40, 50], {angle: Math.PI}),
        furniture('wardrobe-bedroom', u, 'Wardrobe', 'cupboard.obj', 440, 150, [200, 60, 220], {angle: -QUARTER}),
        furniture('bed-kids', u, 'Bed', 'bed.obj', 930, 300, [90, 200, 50], {angle: Math.PI}),
        furniture('desk-kids', u, 'Desk', 'table.obj', 640, 45, [120, 60, 72]),
        furniture('toybox-kids', u, 'Toy box', 'box.obj', 640, 380, [80, 50, 45]),
        furniture('sofabed-guest', u, 'Sofa bed', 'sofa.obj', 150, 740, [180, 85, 80], {angle: Math.PI}),
        furniture('bathtub', u, 'Bathtub', 'bathtub.obj', 850, 750, [170, 75, 55]),
        furniture('sink-upper', u, 'Washbasin', 'white-box.obj', 960, 520, [50, 45, 85], {angle: -QUARTER}),
        furniture('wc-upper', u, 'Toilet', 'white-box.obj', 740, 520, [40, 60, 40], {angle: QUARTER}),
        // garden
        room('room-terrace', gd, 'Terrace', [0, 820], [600, 1100]),
        furniture('table-terrace', gd, 'Garden table', 'table.obj', 300, 960, [140, 80, 74]),
        furniture('chair-terrace-1', gd, 'Garden chair', 'chair.obj', 230, 900, [45, 45, 90], {angle: Math.PI}),
        furniture('chair-terrace-2', gd, 'Garden chair', 'chair.obj', 370, 900, [45, 45, 90], {angle: Math.PI}),
        furniture('tree-1', gd, 'Tree', 'tree.obj', -250, 950, [300, 300, 650]),
        furniture('tree-2', gd, 'Tree', 'tree.obj', 1250, 200, [250, 250, 520]),
    ];
    return `<?xml version='1.0'?>
<home version='7200' name='${DEMO_FILE_NAME}' wallHeight='${H}'>
  ${parts.join('\n  ')}
</home>`;
}

/** The demo house's files: Home.xml and the models. `xml` replaces the plan (the tests move furniture with it). */
export function demoHouseFiles(xml = demoHomeXml()) {
    const files = {'Home.xml': xml, 'models/demo.mtl': MTL};
    for (const [name, make] of Object.entries(MODELS)) files[`models/${name}`] = make();
    return files;
}

/** The demo house as .sh3d bytes. */
export function demoHouse(xml) {
    const out = {};
    for (const [k, v] of Object.entries(demoHouseFiles(xml))) out[k] = strToU8(v);
    return zipSync(out, {level: 6});
}

/** The demo house as a File, ready for the import (the inspector and the Generate wizard). */
export function demoHouseFile() {
    return new File([demoHouse()], DEMO_FILE_NAME, {type: 'application/octet-stream'});
}
