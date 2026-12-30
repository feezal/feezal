#!/usr/bin/env node
// The showcase house: a two-storey family home with a terrace, a driveway and a garden, written as a Sweet Home 3D
// file (.sh3d). The plan, the names and every model are made here from boxes and prisms — nothing in it comes from
// a real home, from Sweet Home 3D's catalogues or from any other library. import-house.mjs turns the file into the
// GLB the 3D house element shows.
//
// Usage: node make-house.mjs [out.sh3d]
import {writeFileSync} from 'node:fs';
import {zipSync, strToU8} from 'fflate';

// ---------- models (OBJ in a 0..1 box; the importer fits each to its piece's size) ----------

function obj() {
    const lines = ['mtllib house.mtl'];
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

const COLORS = {
    'wood': [0.62, 0.45, 0.3], 'oak': [0.8, 0.66, 0.47], 'walnut': [0.36, 0.25, 0.17], 'white': [0.95, 0.95, 0.94],
    'cream': [0.93, 0.9, 0.83], 'metal': [0.62, 0.64, 0.67], 'steel': [0.78, 0.8, 0.82], 'dark': [0.11, 0.12, 0.14],
    'stone': [0.26, 0.27, 0.29], 'teal': [0.16, 0.45, 0.47], 'mustard': [0.85, 0.65, 0.2], 'grey': [0.55, 0.57, 0.6],
    'blue': [0.27, 0.42, 0.62], 'rose': [0.82, 0.5, 0.48], 'sage': [0.56, 0.66, 0.54], 'sand': [0.84, 0.76, 0.62],
    'rust': [0.72, 0.36, 0.22], 'red': [0.78, 0.22, 0.2], 'yellow': [0.95, 0.8, 0.25], 'leaves': [0.3, 0.55, 0.25],
    'pine': [0.16, 0.38, 0.24], 'lime': [0.5, 0.68, 0.3], 'bark': [0.4, 0.3, 0.2], 'terracotta': [0.74, 0.42, 0.28],
    'soil': [0.3, 0.23, 0.18], 'paint': [0.2, 0.3, 0.42], 'tyre': [0.08, 0.08, 0.09], 'ceramic': [0.97, 0.97, 0.98],
};
const MTL = [
    ...Object.entries(COLORS).flatMap(([name, c]) => [`newmtl ${name}`, `Kd ${c.join(' ')}`]),
    'newmtl glass', 'Kd 0.8 0.9 1', 'd 0.3',
    'newmtl water', 'Kd 0.6 0.82 0.95', 'd 0.55',
    'newmtl shade', 'Kd 1 0.97 0.9', 'd 0.6',
].join('\n');

const legs = (o, h, t, material, inset = 0.02) => {
    for (const [x, z] of [[inset, inset], [1 - inset - t, inset], [inset, 1 - inset - t], [1 - inset - t, 1 - inset - t]]) o.box([x, 0, z], [x + t, h, z + t], 'leg', material);
    return o;
};
const sofa = fabric => () => obj()
    .box([0, 0.12, 0], [1, 0.5, 1], 'seat', fabric)
    .box([0, 0.5, 0.72], [1, 1, 1], 'back', fabric)
    .box([0, 0.5, 0], [0.09, 0.78, 0.72], 'arm', fabric)
    .box([0.91, 0.5, 0], [1, 0.78, 0.72], 'arm', fabric)
    .box([0.12, 0.5, 0.08], [0.5, 0.6, 0.7], 'cushion', fabric)
    .box([0.52, 0.5, 0.08], [0.88, 0.6, 0.7], 'cushion', fabric)
    .box([0.03, 0, 0.05], [0.97, 0.12, 0.95], 'base', 'walnut').text();
const table = (top, leg = top) => () => legs(obj().box([0, 0.92, 0], [1, 1, 1], 'top', top), 0.92, 0.05, leg).text();
const chair = (seat, leg = 'metal') => () => legs(obj().box([0, 0.45, 0], [1, 0.52, 1], 'seat', seat).box([0, 0.52, 0.88], [1, 1, 1], 'back', seat), 0.45, 0.1, leg, 0).text();
const bed = blanket => () => obj()
    .box([0, 0, 0], [1, 0.5, 1], 'frame', 'oak')
    .box([0.03, 0.5, 0.03], [0.97, 0.78, 0.97], 'mattress', 'white')
    .box([0.02, 0.5, 0.42], [0.98, 0.82, 0.98], 'blanket', blanket)
    .box([0.1, 0.78, 0.08], [0.45, 0.92, 0.3], 'pillow', 'cream')
    .box([0.55, 0.78, 0.08], [0.9, 0.92, 0.3], 'pillow', 'cream')
    .box([0, 0, 0], [1, 1, 0.05], 'headboard', 'oak').text();
const cupboard = (body, front) => () => obj()
    .box([0, 0, 0], [1, 1, 0.97], 'body', body)
    .box([0.03, 0.06, 0.97], [0.49, 0.97, 1], 'door', front)
    .box([0.51, 0.06, 0.97], [0.97, 0.97, 1], 'door', front).text();
const shelf = () => {
    const o = obj().box([0, 0, 0], [0.04, 1, 1], 'side', 'oak').box([0.96, 0, 0], [1, 1, 1], 'side', 'oak').box([0.04, 0, 0], [0.96, 1, 0.08], 'back', 'oak');
    const books = ['teal', 'rust', 'mustard', 'blue', 'cream', 'sage', 'rose'];
    for (let i = 0; i < 4; i++) {
        const y = i * 0.25;
        o.box([0.04, y, 0.08], [0.96, y + 0.03, 1], 'board', 'oak');
        for (let k = 0; k < 6; k++) {
            const x = 0.08 + k * 0.14 + (i % 2) * 0.03;
            o.box([x, y + 0.03, 0.2], [x + 0.11, y + 0.14 + ((k * 7 + i * 3) % 5) * 0.015, 0.9], 'book', books[(k + i * 2) % books.length]);
        }
    }
    return o.text();
};
const plant = (crown = 'leaves') => () => obj()
    .prism([0.5, 0.5], [0, 0.28], [0.26, 0.32], 10, 'pot', 'terracotta')
    .prism([0.5, 0.5], [0.28, 0.6], [0.3, 0.5], 9, 'leaves', crown)
    .prism([0.5, 0.5], [0.6, 1], [0.5, 0.12], 9, 'leaves', crown).text();
const roundTree = crown => () => obj()
    .prism([0.5, 0.5], [0, 0.4], [0.06, 0.05], 7, 'trunk', 'bark')
    .prism([0.5, 0.5], [0.32, 0.52], [0.26, 0.48], 11, 'crown', crown)
    .prism([0.5, 0.5], [0.52, 0.8], [0.48, 0.42], 11, 'crown', crown)
    .prism([0.5, 0.5], [0.8, 1], [0.42, 0.14], 11, 'crown', crown).text();
const lampShade = o => o.prism([0.5, 0.5], [0, 0.7], [0.5, 0.25], 12, 'shade', 'shade');

const MODELS = {
    'sofa-teal.obj': sofa('teal'), 'sofa-grey.obj': sofa('grey'), 'armchair.obj': sofa('mustard'), 'sofa-sand.obj': sofa('sand'),
    'table-oak.obj': table('oak'), 'table-walnut.obj': table('walnut'), 'table-white.obj': table('white', 'oak'), 'table-steel.obj': table('wood', 'dark'),
    'chair-oak.obj': chair('oak', 'oak'), 'chair-dark.obj': chair('dark'), 'chair-teal.obj': chair('teal'),
    'bed-sage.obj': bed('sage'), 'bed-blue.obj': bed('blue'), 'bed-rose.obj': bed('rose'),
    'cupboard-white.obj': cupboard('white', 'cream'), 'cupboard-oak.obj': cupboard('oak', 'wood'), 'cupboard-walnut.obj': cupboard('walnut', 'walnut'), 'cupboard-red.obj': cupboard('red', 'rust'),
    'shelf.obj': shelf,
    'plant.obj': plant(), 'plant-lime.obj': plant('lime'),
    'rug-warm.obj': () => obj().box([0, 0, 0], [1, 0.5, 1], 'rug', 'rust').box([0.06, 0, 0.08], [0.94, 1, 0.92], 'inlay', 'sand').text(),
    'rug-blue.obj': () => obj().box([0, 0, 0], [1, 0.5, 1], 'rug', 'blue').box([0.06, 0, 0.08], [0.94, 1, 0.92], 'inlay', 'cream').text(),
    'rug-grey.obj': () => obj().box([0, 0, 0], [1, 1, 1], 'rug', 'grey').text(),
    'rug-round.obj': () => obj().prism([0.5, 0.5], [0, 0.5], [0.5, 0.5], 20, 'rug', 'mustard').prism([0.5, 0.5], [0, 1], [0.36, 0.36], 20, 'inlay', 'cream').text(),
    'tv.obj': () => obj().box([0, 0.08, 0.35], [1, 1, 0.65], 'screen', 'dark').box([0.4, 0, 0.1], [0.6, 0.08, 0.9], 'stand', 'metal').text(),
    'monitor.obj': () => obj().box([0, 0.3, 0.4], [1, 1, 0.6], 'screen', 'dark').box([0.45, 0.05, 0.4], [0.55, 0.3, 0.55], 'neck', 'metal').box([0.3, 0, 0.2], [0.7, 0.05, 0.8], 'foot', 'metal').text(),
    'counter.obj': () => obj().box([0, 0, 0], [1, 0.95, 0.96], 'body', 'white').box([0, 0.95, 0], [1, 1, 1], 'worktop', 'stone')
        .box([0.58, 1, 0.2], [0.76, 1.01, 0.8], 'hob', 'dark').box([0.2, 0.97, 0.25], [0.4, 1.005, 0.75], 'sink', 'steel').text(),
    'island.obj': () => obj().box([0.04, 0, 0.06], [0.96, 0.95, 0.94], 'body', 'walnut').box([0, 0.95, 0], [1, 1, 1], 'worktop', 'oak').text(),
    'fridge.obj': () => obj().box([0, 0, 0], [1, 1, 0.96], 'body', 'steel').box([0.03, 0.42, 0.96], [0.97, 0.98, 1], 'door', 'steel').box([0.03, 0.03, 0.96], [0.97, 0.4, 1], 'door', 'steel')
        .box([0.86, 0.5, 1], [0.9, 0.9, 1.03], 'handle', 'dark').text(),
    'washer.obj': () => obj().box([0, 0, 0], [1, 1, 0.97], 'body', 'white')
        .box([0.22, 0.22, 0.97], [0.78, 0.72, 1], 'door', 'dark').box([0.1, 0.82, 0.97], [0.9, 0.94, 1], 'panel', 'steel').text(),
    'tank.obj': () => obj().prism([0.5, 0.5], [0.05, 0.95], [0.5, 0.5], 16, 'tank', 'steel').prism([0.5, 0.5], [0.95, 1], [0.5, 0.3], 16, 'top', 'metal').prism([0.5, 0.5], [0, 0.05], [0.4, 0.5], 16, 'foot', 'dark').text(),
    'toilet.obj': () => obj().box([0.1, 0, 0.3], [0.9, 0.45, 1], 'bowl', 'ceramic').box([0, 0, 0], [1, 1, 0.3], 'cistern', 'ceramic').box([0.08, 0.45, 0.3], [0.92, 0.5, 1], 'lid', 'white').text(),
    'basin.obj': () => obj().box([0.05, 0, 0.05], [0.95, 0.8, 0.95], 'cabinet', 'oak').box([0, 0.8, 0], [1, 1, 1], 'basin', 'ceramic').box([0.15, 0.97, 0.2], [0.85, 1.005, 0.85], 'water', 'water').text(),
    'bathtub.obj': () => obj().box([0, 0, 0], [1, 1, 1], 'tub', 'ceramic').box([0.05, 0.45, 0.08], [0.95, 1.01, 0.92], 'water', 'water').text(),
    'shower.obj': () => obj().box([0, 0, 0], [1, 0.04, 1], 'tray', 'ceramic').box([0.97, 0.04, 0], [1, 1, 1], 'pane', 'glass').box([0, 0.04, 0.97], [1, 1, 1], 'pane', 'glass')
        .box([0.04, 0.04, 0.04], [0.08, 0.98, 0.08], 'rail', 'metal').text(),
    'stairs.obj': () => {
        const o = obj();
        const n = 12;
        for (let i = 0; i < n; i++) o.box([i / n, 0, 0], [(i + 1) / n, (i + 1) / n, 1], 'step', i % 2 ? 'oak' : 'wood');
        return o.text();
    },
    'ceiling-lamp.obj': () => lampShade(obj().prism([0.5, 0.5], [0.7, 1], [0.03, 0.03], 6, 'cord', 'metal')).text(),
    'pendant.obj': () => obj().prism([0.5, 0.5], [0.45, 1], [0.02, 0.02], 6, 'cord', 'dark').prism([0.5, 0.5], [0, 0.45], [0.5, 0.18], 14, 'shade', 'shade').text(),
    'floor-lamp.obj': () => obj().prism([0.5, 0.5], [0, 0.03], [0.4, 0.4], 12, 'foot', 'dark').prism([0.5, 0.5], [0.03, 0.75], [0.04, 0.04], 6, 'pole', 'dark')
        .prism([0.5, 0.5], [0.75, 1], [0.5, 0.32], 12, 'shade', 'shade').text(),
    'table-lamp.obj': () => obj().prism([0.5, 0.5], [0, 0.08], [0.3, 0.3], 10, 'foot', 'metal').prism([0.5, 0.5], [0.08, 0.5], [0.06, 0.06], 6, 'pole', 'metal')
        .prism([0.5, 0.5], [0.5, 1], [0.5, 0.3], 12, 'shade', 'shade').text(),
    'wall-lamp.obj': () => obj().box([0.2, 0, 0], [0.8, 1, 0.3], 'mount', 'dark').box([0, 0.15, 0.3], [1, 0.85, 1], 'shade', 'shade').text(),
    'door.obj': () => obj()
        .box([0, 0, 0], [0.06, 1, 1], 'frame', 'oak').box([0.94, 0, 0], [1, 1, 1], 'frame', 'oak').box([0.06, 0.96, 0], [0.94, 1, 1], 'frame', 'oak')
        .box([0.06, 0, 0.4], [0.94, 0.96, 0.6], 'sweethome3d_opening_on_hinge_1_leaf', 'white').text(),
    'front-door.obj': () => obj()
        .box([0, 0, 0], [0.06, 1, 1], 'frame', 'white').box([0.94, 0, 0], [1, 1, 1], 'frame', 'white').box([0.06, 0.96, 0], [0.94, 1, 1], 'frame', 'white')
        .box([0.06, 0, 0.4], [0.94, 0.96, 0.6], 'sweethome3d_opening_on_hinge_1_leaf', 'paint')
        .box([0.3, 0.55, 0.38], [0.7, 0.88, 0.62], 'sweethome3d_opening_on_hinge_1_pane', 'glass').text(),
    'glass-door.obj': () => obj()
        .box([0, 0, 0], [0.05, 1, 1], 'frame', 'white').box([0.95, 0, 0], [1, 1, 1], 'frame', 'white').box([0.05, 0.97, 0], [0.95, 1, 1], 'frame', 'white')
        .box([0.05, 0, 0.42], [0.95, 0.97, 0.58], 'sweethome3d_opening_on_hinge_1_sash', 'white')
        .box([0.12, 0.06, 0.44], [0.88, 0.92, 0.56], 'sweethome3d_opening_on_hinge_1_pane', 'glass').text(),
    'window.obj': () => obj()
        .box([0, 0, 0], [0.06, 1, 1], 'frame', 'white').box([0.94, 0, 0], [1, 1, 1], 'frame', 'white')
        .box([0.06, 0, 0], [0.94, 0.06, 1], 'frame', 'white').box([0.06, 0.94, 0], [0.94, 1, 1], 'frame', 'white')
        .box([0.06, 0.06, 0.45], [0.94, 0.94, 0.55], 'sweethome3d_opening_on_hinge_1_sash', 'white')
        .box([0.11, 0.11, 0.47], [0.89, 0.89, 0.53], 'sweethome3d_opening_on_hinge_1_pane', 'glass').text(),
    'conifer.obj': () => obj().prism([0.5, 0.5], [0, 0.3], [0.06, 0.05], 6, 'trunk', 'bark')
        .prism([0.5, 0.5], [0.2, 0.6], [0.5, 0.2], 10, 'crown', 'pine').prism([0.5, 0.5], [0.5, 1], [0.34, 0], 10, 'crown', 'pine').text(),
    'tree.obj': roundTree('leaves'), 'tree-lime.obj': roundTree('lime'),
    'hedge.obj': () => obj().box([0, 0, 0], [1, 0.9, 1], 'hedge', 'pine').box([0.01, 0.9, 0.1], [0.99, 1, 0.9], 'top', 'leaves').text(),
    'planter.obj': () => {
        const o = obj().box([0, 0, 0], [1, 0.55, 1], 'box', 'walnut').box([0.04, 0.5, 0.06], [0.96, 0.58, 0.94], 'soil', 'soil');
        const c = ['rose', 'yellow', 'red', 'lime', 'rose', 'yellow'];
        for (let i = 0; i < 6; i++) o.prism([0.1 + i * 0.16, 0.5], [0.58, 1 - (i % 2) * 0.12], [0.07, 0.03], 7, 'flower', c[i]);
        return o.text();
    },
    'parasol.obj': () => obj().prism([0.5, 0.5], [0, 0.03], [0.12, 0.12], 10, 'foot', 'dark').prism([0.5, 0.5], [0.03, 0.9], [0.012, 0.012], 6, 'pole', 'metal')
        .prism([0.5, 0.5], [0.82, 1], [0.5, 0.02], 8, 'canopy', 'cream').text(),
    'car.obj': () => {
        const o = obj().box([0.02, 0.2, 0], [0.98, 0.58, 1], 'body', 'paint').box([0.08, 0.58, 0.2], [0.92, 0.98, 0.78], 'cabin', 'glass').box([0.08, 0.96, 0.2], [0.92, 1, 0.78], 'roof', 'paint');
        for (const [x, z] of [[0, 0.1], [0.9, 0.1], [0, 0.72], [0.9, 0.72]]) o.box([x, 0, z], [x + 0.1, 0.34, z + 0.17], 'wheel', 'tyre');
        return o.text();
    },
    'heat-pump.obj': () => obj().box([0, 0.08, 0], [1, 1, 1], 'case', 'steel').box([0.1, 0.2, 1], [0.6, 0.9, 1.02], 'grille', 'dark').box([0.05, 0, 0.1], [0.95, 0.08, 0.9], 'feet', 'dark').text(),
    'mail-post.obj': () => obj().box([0.4, 0, 0.4], [0.6, 0.7, 0.6], 'post', 'dark').box([0, 0.7, 0], [1, 1, 1], 'case', 'rust').text(),
};

// ---------- the plan (centimetres, Sweet Home 3D's coordinates: x right, y down the plan) ----------

const H = 250; // storey height
const UPPER = 262; // the upper floor's elevation (height + floor thickness)
const Q = Math.PI / 2;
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

function room(id, level, name, [x0, y0], [x1, y1], {ceiling = true} = {}) {
    const points = rect([x0, y0], [x1, y1]).map(([x, y]) => `<point x='${x}' y='${y}'/>`).join('');
    return `<room id='${id}' level='${level}' name="${name}" areaVisible='true'${ceiling ? '' : " ceilingVisible='false'"}>${points}</room>`;
}

function piece(tag, {id, level, name, model, x, y, elevation = 0, angle = 0, width, depth, height, body = ''}) {
    const a = angle ? ` angle='${f(angle)}'` : '';
    return `<${tag} id='${id}' level='${level}' name="${name}" model='models/${model}' x='${x}' y='${y}' elevation='${elevation}'${a} width='${width}' depth='${depth}' height='${height}'${tag === 'doorOrWindow' ? " wallThickness='1' wallDistance='0'" : ''}>${body}</${tag}>`;
}

const SASH = "<sash xAxis='0.0' yAxis='0.5' width='1.0' startAngle='0.0' endAngle='-1.5707964'/>";
const door = (id, level, name, x, y, {angle = 0, width = 90, depth = 12, model = 'door.obj'} = {}) =>
    piece('doorOrWindow', {id, level, name, model, x, y, angle, width, depth, height: 210, body: SASH});
const window_ = (id, level, name, x, y, {angle = 0, width = 120, height = 130, elevation = 90} = {}) =>
    piece('doorOrWindow', {id, level, name, model: 'window.obj', x, y, angle, width, depth: 24, height, elevation, body: SASH});
const light = (id, level, name, model, x, y, [width, depth, height], {elevation = 0, angle = 0, color = '00FFE9C4', z = 0.2} = {}) =>
    piece('light', {id, level, name, model, x, y, elevation, angle, width, depth, height, body: `<lightSource x='0.5' y='0.5' z='${z}' color='${color}' diameter='0.6'/>`});
const ceilingLamp = (id, level, name, x, y) => light(id, level, name, 'ceiling-lamp.obj', x, y, [48, 48, 45], {elevation: H - 45, z: 0.05});
const furniture = (id, level, name, model, x, y, [width, depth, height], {angle = 0, elevation = 0} = {}) =>
    piece('pieceOfFurniture', {id, level, name, model, x, y, angle, elevation, width, depth, height});

export function homeXml() {
    const g = 'ground', u = 'upper', gd = 'garden';
    const parts = [
        `<level id='${g}' name='Ground floor' elevation='0' floorThickness='12' height='${H}' elevationIndex='0'/>`,
        `<level id='${gd}' name='Garden' elevation='0' floorThickness='12' height='${H}' elevationIndex='1'/>`,
        `<level id='${u}' name='Upper floor' elevation='${UPPER}' floorThickness='12' height='${H}' elevationIndex='0'/>`,
        // a place for the sun: Greenwich, the plan's north up
        "<compass x='-250' y='-250' diameter='100' northDirection='0' longitude='0' latitude='0.8985' timeZone='Europe/London'/>",

        // ---- ground floor: 11 × 8 m ----
        ...walls('wg', g, rect([0, 0], [1100, 800]), {thickness: 24, closed: true}),
        ...walls('wg1', g, [[0, 400], [650, 400]], {thickness: 12}),
        ...walls('wg2', g, [[650, 0], [650, 800]], {thickness: 12}),
        ...walls('wg3', g, [[650, 250], [1100, 250]], {thickness: 12}),
        ...walls('wg4', g, [[870, 0], [870, 250]], {thickness: 12}),
        ...walls('wg5', g, [[650, 550], [1100, 550]], {thickness: 12}),
        room('room-kitchen', g, 'Kitchen', [12, 12], [644, 394]),
        room('room-living', g, 'Living room', [12, 406], [644, 788]),
        room('room-wc', g, 'WC', [656, 12], [864, 244]),
        room('room-utility', g, 'Utility room', [876, 12], [1088, 244]),
        room('room-hall', g, 'Hall', [656, 256], [1088, 544]),
        room('room-office', g, 'Office', [656, 556], [1088, 788]),
        door('door-front', g, 'Front door', 1100, 400, {angle: Q, width: 100, depth: 24, model: 'front-door.obj'}),
        door('door-terrace', g, 'Terrace door', 540, 800, {width: 110, depth: 24, model: 'glass-door.obj'}),
        door('door-living', g, 'Living room door', 650, 475, {angle: Q}),
        door('door-kitchen', g, 'Kitchen door', 650, 320, {angle: Q}),
        door('door-wc', g, 'WC door', 720, 250, {width: 80}),
        door('door-utility', g, 'Utility room door', 1010, 250, {width: 80}),
        door('door-office', g, 'Office door', 1015, 550, {width: 80}),
        window_('window-living-south', g, 'Living room window', 260, 800, {width: 240, height: 150, elevation: 70}),
        window_('window-living-west', g, 'Living room side window', 0, 600, {angle: Q, width: 140}),
        window_('window-kitchen-north', g, 'Kitchen window', 200, 0, {width: 160, height: 110, elevation: 110}),
        window_('window-kitchen-west', g, 'Kitchen side window', 0, 230, {angle: Q, width: 140}),
        window_('window-dining', g, 'Dining window', 480, 0, {width: 120}),
        window_('window-wc', g, 'WC window', 760, 0, {width: 60, height: 70, elevation: 140}),
        window_('window-utility', g, 'Utility room window', 1100, 125, {angle: Q, width: 80, height: 90, elevation: 120}),
        window_('window-office-south', g, 'Office window', 850, 800, {width: 180}),
        window_('window-office-east', g, 'Office side window', 1100, 670, {angle: Q}),
        // living room
        furniture('rug-living', g, 'Rug', 'rug-warm.obj', 300, 580, [300, 190, 3]),
        furniture('sofa-living', g, 'Sofa', 'sofa-teal.obj', 300, 715, [250, 100, 82]),
        furniture('table-coffee', g, 'Coffee table', 'table-walnut.obj', 300, 585, [120, 65, 40]),
        furniture('armchair-living', g, 'Armchair', 'armchair.obj', 520, 590, [90, 85, 82], {angle: -Q}),
        furniture('sideboard-living', g, 'Sideboard', 'cupboard-walnut.obj', 300, 432, [200, 45, 55]),
        furniture('tv-living', g, 'TV', 'tv.obj', 300, 432, [140, 22, 82], {elevation: 55}),
        furniture('shelf-living', g, 'Bookshelf', 'shelf.obj', 32, 480, [130, 35, 190], {angle: -Q}),
        furniture('plant-living', g, 'Plant', 'plant.obj', 50, 745, [60, 60, 130]),
        furniture('plant-living-2', g, 'Plant', 'plant-lime.obj', 600, 745, [45, 45, 90]),
        ceilingLamp('lamp-living', g, 'Living room ceiling lamp', 300, 590),
        light('lamp-living-floor', g, 'Floor lamp', 'floor-lamp.obj', 135, 745, [42, 42, 165], {color: '00FFDDAA', z: 0.9}),
        // kitchen and dining
        furniture('counter-kitchen', g, 'Kitchen counter', 'counter.obj', 215, 44, [380, 62, 92]),
        furniture('fridge', g, 'Fridge', 'fridge.obj', 595, 50, [72, 68, 200]),
        furniture('island-kitchen', g, 'Kitchen island', 'island.obj', 190, 215, [200, 90, 92]),
        furniture('table-dining', g, 'Dining table', 'table-oak.obj', 470, 250, [110, 190, 75]),
        furniture('chair-dining-1', g, 'Chair', 'chair-dark.obj', 385, 200, [45, 45, 88], {angle: Q}),
        furniture('chair-dining-2', g, 'Chair', 'chair-dark.obj', 385, 300, [45, 45, 88], {angle: Q}),
        furniture('chair-dining-3', g, 'Chair', 'chair-dark.obj', 555, 200, [45, 45, 88], {angle: -Q}),
        furniture('chair-dining-4', g, 'Chair', 'chair-dark.obj', 555, 300, [45, 45, 88], {angle: -Q}),
        furniture('plant-kitchen', g, 'Plant', 'plant-lime.obj', 45, 360, [45, 45, 100]),
        light('lamp-kitchen', g, 'Kitchen pendant lamp', 'pendant.obj', 190, 215, [60, 60, 90], {elevation: H - 90, z: 0.05}),
        light('lamp-dining', g, 'Dining pendant lamp', 'pendant.obj', 470, 250, [70, 70, 100], {elevation: H - 100, z: 0.05}),
        // hall, WC, utility room
        furniture('stairs', g, 'Stairs', 'stairs.obj', 835, 492, [230, 95, 250]),
        furniture('wardrobe-hall', g, 'Wardrobe', 'cupboard-oak.obj', 865, 282, [170, 48, 205]),
        furniture('rug-hall', g, 'Runner', 'rug-grey.obj', 980, 400, [190, 80, 2]),
        ceilingLamp('lamp-hall', g, 'Hall ceiling lamp', 870, 390),
        furniture('toilet-ground', g, 'Toilet', 'toilet.obj', 820, 60, [40, 65, 80]),
        furniture('basin-ground', g, 'Washbasin', 'basin.obj', 700, 40, [60, 45, 85]),
        ceilingLamp('lamp-wc', g, 'WC ceiling lamp', 760, 130),
        furniture('washer', g, 'Washing machine', 'washer.obj', 915, 48, [60, 62, 85]),
        furniture('dryer', g, 'Dryer', 'washer.obj', 980, 48, [60, 62, 85]),
        furniture('tank', g, 'Hot water tank', 'tank.obj', 1050, 200, [62, 62, 180]),
        ceilingLamp('lamp-utility', g, 'Utility room ceiling lamp', 980, 130),
        // office
        furniture('rug-office', g, 'Rug', 'rug-blue.obj', 850, 680, [220, 140, 3]),
        furniture('desk-office', g, 'Desk', 'table-white.obj', 850, 745, [170, 72, 75]),
        furniture('monitor-office', g, 'Monitor', 'monitor.obj', 850, 762, [70, 20, 48], {elevation: 75}),
        furniture('chair-office', g, 'Desk chair', 'chair-teal.obj', 850, 680, [52, 52, 95]),
        furniture('shelf-office', g, 'Bookshelf', 'shelf.obj', 676, 680, [150, 35, 190], {angle: -Q}),
        furniture('plant-office', g, 'Plant', 'plant.obj', 1050, 750, [50, 50, 120]),
        ceilingLamp('lamp-office', g, 'Office ceiling lamp', 870, 660),
        light('lamp-office-desk', g, 'Desk lamp', 'table-lamp.obj', 780, 760, [26, 26, 45], {elevation: 75, color: '00FFE2B8', z: 0.75}),

        // ---- upper floor ----
        ...walls('wu', u, rect([0, 0], [1100, 800]), {thickness: 24, closed: true}),
        ...walls('wu1', u, [[0, 400], [1100, 400]], {thickness: 12}),
        ...walls('wu2', u, [[550, 400], [550, 800]], {thickness: 12}),
        ...walls('wu3', u, [[350, 0], [350, 400]], {thickness: 12}),
        ...walls('wu4', u, [[750, 0], [750, 400]], {thickness: 12}),
        room('room-bathroom', u, 'Bathroom', [12, 12], [344, 394]),
        room('room-landing', u, 'Landing', [356, 12], [744, 394]),
        room('room-guest', u, 'Guest room', [756, 12], [1088, 394]),
        room('room-bedroom', u, 'Bedroom', [12, 406], [544, 788]),
        room('room-kids', u, "Kids' room", [556, 406], [1088, 788]),
        door('door-bedroom', u, 'Bedroom door', 450, 400),
        door('door-kids', u, "Kids' room door", 650, 400),
        door('door-bathroom', u, 'Bathroom door', 350, 250, {angle: Q, width: 80}),
        door('door-guest', u, 'Guest room door', 750, 250, {angle: Q, width: 80}),
        window_('window-bedroom-south', u, 'Bedroom window', 290, 800, {width: 200}),
        window_('window-bedroom-west', u, 'Bedroom side window', 0, 600, {angle: Q}),
        window_('window-kids-south', u, "Kids' room window", 810, 800, {width: 200}),
        window_('window-kids-east', u, "Kids' room side window", 1100, 600, {angle: Q}),
        window_('window-bathroom', u, 'Bathroom window', 180, 0, {width: 90, height: 90, elevation: 120}),
        window_('window-landing', u, 'Landing window', 550, 0, {width: 140}),
        window_('window-guest', u, 'Guest room window', 920, 0, {width: 140}),
        window_('window-guest-east', u, 'Guest room side window', 1100, 200, {angle: Q}),
        // bedroom
        furniture('rug-bedroom', u, 'Rug', 'rug-grey.obj', 330, 620, [260, 200, 2]),
        furniture('bed-double', u, 'Double bed', 'bed-sage.obj', 125, 610, [180, 210, 50], {angle: -Q}),
        furniture('nightstand-1', u, 'Night stand', 'cupboard-oak.obj', 38, 495, [45, 40, 50], {angle: -Q}),
        furniture('nightstand-2', u, 'Night stand', 'cupboard-oak.obj', 38, 725, [45, 40, 50], {angle: -Q}),
        furniture('wardrobe-bedroom', u, 'Wardrobe', 'cupboard-white.obj', 230, 438, [280, 60, 220]),
        furniture('plant-bedroom', u, 'Plant', 'plant.obj', 505, 750, [50, 50, 120]),
        ceilingLamp('lamp-bedroom', u, 'Bedroom ceiling lamp', 300, 610),
        light('lamp-bedside', u, 'Bedside lamp', 'table-lamp.obj', 38, 495, [24, 24, 40], {elevation: 50, color: '00FFD9A0', z: 0.75}),
        // kids' room
        furniture('rug-kids', u, 'Round rug', 'rug-round.obj', 790, 590, [200, 200, 3]),
        furniture('bed-kids', u, 'Bed', 'bed-blue.obj', 1035, 640, [95, 200, 50]),
        furniture('desk-kids', u, 'Desk', 'table-oak.obj', 810, 750, [130, 60, 72]),
        furniture('chair-kids', u, 'Chair', 'chair-teal.obj', 810, 690, [42, 42, 80]),
        furniture('toychest-kids', u, 'Toy chest', 'cupboard-red.obj', 600, 745, [70, 50, 45], {angle: -Q}),
        furniture('shelf-kids', u, 'Shelf', 'shelf.obj', 900, 428, [140, 32, 130]),
        ceilingLamp('lamp-kids', u, "Kids' room ceiling lamp", 800, 590),
        // bathroom
        furniture('bathtub', u, 'Bathtub', 'bathtub.obj', 55, 270, [78, 175, 55]),
        furniture('shower', u, 'Shower', 'shower.obj', 60, 62, [95, 95, 200]),
        furniture('basin-upper', u, 'Washbasin', 'basin.obj', 265, 40, [110, 48, 85]),
        furniture('toilet-upper', u, 'Toilet', 'toilet.obj', 210, 360, [40, 65, 80], {angle: Math.PI}),
        ceilingLamp('lamp-bathroom', u, 'Bathroom ceiling lamp', 190, 200),
        // landing
        furniture('rug-landing', u, 'Runner', 'rug-warm.obj', 550, 250, [240, 100, 3]),
        furniture('dresser-landing', u, 'Dresser', 'cupboard-oak.obj', 550, 40, [140, 42, 85]),
        furniture('plant-landing', u, 'Plant', 'plant.obj', 700, 50, [55, 55, 130]),
        ceilingLamp('lamp-landing', u, 'Landing ceiling lamp', 550, 220),
        // guest room
        furniture('rug-guest', u, 'Rug', 'rug-blue.obj', 920, 230, [200, 140, 3]),
        furniture('sofabed-guest', u, 'Sofa bed', 'sofa-grey.obj', 920, 345, [200, 90, 80]),
        furniture('desk-guest', u, 'Desk', 'table-walnut.obj', 1050, 110, [60, 120, 74]),
        furniture('shelf-guest', u, 'Shelf', 'shelf.obj', 776, 100, [120, 32, 160], {angle: -Q}),
        ceilingLamp('lamp-guest', u, 'Guest room ceiling lamp', 920, 200),

        // ---- garden ----
        room('room-terrace', gd, 'Terrace', [0, 824], [650, 1140], {ceiling: false}),
        room('room-driveway', gd, 'Driveway', [1124, 240], [1500, 800], {ceiling: false}),
        furniture('table-terrace', gd, 'Garden table', 'table-steel.obj', 190, 985, [160, 90, 74]),
        furniture('chair-terrace-1', gd, 'Garden chair', 'chair-oak.obj', 140, 915, [48, 48, 88], {angle: Math.PI}),
        furniture('chair-terrace-2', gd, 'Garden chair', 'chair-oak.obj', 240, 915, [48, 48, 88], {angle: Math.PI}),
        furniture('chair-terrace-3', gd, 'Garden chair', 'chair-oak.obj', 140, 1055, [48, 48, 88]),
        furniture('chair-terrace-4', gd, 'Garden chair', 'chair-oak.obj', 240, 1055, [48, 48, 88]),
        furniture('parasol', gd, 'Parasol', 'parasol.obj', 330, 985, [260, 260, 250]),
        furniture('lounge-terrace', gd, 'Garden sofa', 'sofa-sand.obj', 530, 1085, [190, 85, 75]),
        furniture('planter-1', gd, 'Planter', 'planter.obj', 30, 1115, [150, 40, 70], {angle: 0}),
        furniture('planter-2', gd, 'Planter', 'planter.obj', 628, 930, [150, 40, 70], {angle: Q}),
        light('lamp-terrace', gd, 'Terrace lamp', 'wall-lamp.obj', 410, 820, [22, 16, 30], {elevation: 195, color: '00FFE2B8', z: 0.5}),
        furniture('car', gd, 'Car', 'car.obj', 1310, 520, [180, 430, 150]),
        furniture('mail-post', gd, 'Mail post', 'mail-post.obj', 1150, 290, [35, 25, 110]),
        furniture('heat-pump', gd, 'Heat pump', 'heat-pump.obj', 980, -50, [110, 45, 95], {angle: Math.PI}),
        furniture('hedge-south', gd, 'Hedge', 'hedge.obj', 420, 1290, [1500, 60, 105]),
        furniture('hedge-west', gd, 'Hedge', 'hedge.obj', -330, 640, [1240, 60, 105], {angle: Q}),
        furniture('tree-1', gd, 'Tree', 'tree.obj', -180, 1060, [330, 330, 520]),
        furniture('tree-2', gd, 'Tree', 'conifer.obj', -200, 120, [260, 260, 620]),
        furniture('tree-3', gd, 'Tree', 'tree-lime.obj', 1000, 1080, [280, 280, 430]),
        furniture('tree-4', gd, 'Tree', 'conifer.obj', 1420, 20, [220, 220, 480]),
        furniture('shrub-1', gd, 'Shrub', 'plant-lime.obj', 780, 870, [90, 90, 110]),
        furniture('shrub-2', gd, 'Shrub', 'plant.obj', 1180, 880, [110, 110, 140]),
    ];
    return `<?xml version='1.0'?>
<home version='7200' name='showcase-house.sh3d' wallHeight='${H}'>
  ${parts.join('\n  ')}
</home>`;
}

/** The house as .sh3d bytes. */
export function houseFile() {
    const files = {'Home.xml': homeXml(), 'models/house.mtl': MTL};
    for (const [name, make] of Object.entries(MODELS)) files[`models/${name}`] = make();
    const out = {};
    for (const [k, v] of Object.entries(files)) out[k] = strToU8(v);
    return zipSync(out, {level: 6});
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const out = process.argv[2] || 'showcase-house.sh3d';
    writeFileSync(out, houseFile());
    console.log(`wrote ${out}`);
}
