// A small house as SourHouse3D writes it, by hand: a cellar, a ground floor and an attic with a stair well, coloured
// walls, drawn floors, a room around another, a pitched roof and a flat one, stairs, a garden, a light shaft, a ground.
//
// The house is 8 × 6 m; x runs east, z south. Storeys at −2.75, 0 and 2.75 m, the ground at −0.15 m.
import {makeGlb, houseNode, levelNode, roomNode, structureNode, piecesNode, Shape} from './glb.js';

/** The colours (linear), so that a picture or an attribute can be told apart. */
export const COLOUR = Object.freeze({plaster: [0.9, 0.88, 0.82], timber: [0.35, 0.12, 0.03], ceiling: [0.95, 0.94, 0.9], tiles: [0.05, 0.05, 0.05], floor: [0.5, 0.3, 0.1], concrete: [0.4, 0.4, 0.4]});
/** The stair well in the attic's floor: [x0, z0, x1, z1]. */
export const WELL = Object.freeze([5, 1, 7, 3]);
/** The island in the cellar that its one room goes around. */
export const ISLAND = Object.freeze([3, 2, 5, 4]);

/** The four outer walls (30 cm) of a rectangle; the one at the south in timber. */
function walls(s, [x0, z0, x1, z1], y0, y1, south = COLOUR.timber) {
    const t = 0.3;
    s.box([x0, y0, z0], [x1, y1, z0 + t], COLOUR.plaster).box([x0, y0, z1 - t], [x1, y1, z1], south);
    return s.box([x0, y0, z0 + t], [x0 + t, y1, z1 - t], COLOUR.plaster).box([x1 - t, y0, z0 + t], [x1, y1, z1 - t], COLOUR.plaster);
}

/** A rectangle at height y with a rectangular hole, as four plates. */
function around(s, [x0, z0, x1, z1], [a0, b0, a1, b1], y, colour, up = true) {
    s.plate([x0, z0], [a0, z1], y, colour, up).plate([a1, z0], [x1, z1], y, colour, up);
    return s.plate([a0, z0], [a1, b0], y, colour, up).plate([a0, b1], [a1, z1], y, colour, up);
}

const ring = ([x0, z0, x1, z1]) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const HOUSE = [0, 0, 8, 6], INSIDE = [0.3, 0.3, 7.7, 5.7];

/** `garden`: how far the lawn reaches to the east (m). */
export function sourHouse({garden = 12, house = {}} = {}) {
    const cellar = levelNode('cellar', -2.75, [
        structureNode('walls', walls(new Shape(), HOUSE, -2.75, -0.25, COLOUR.plaster).box([3, -2.75, 2], [5, -0.25, 4], COLOUR.plaster)),
        structureNode('floors', around(new Shape(), INSIDE, ISLAND, -2.75, COLOUR.concrete)),
        structureNode('slabs', new Shape().plate([0, 0], [8, 6], -3, COLOUR.concrete, false)),
        roomNode('store', [0.3, 0.3], [7.7, 5.7], {floorElevation: -2.75, holes: [ring(ISLAND)], outdoor: false, floor: {kind: 'concrete', color: '#aaaaaa', angle: 0}}),
        piecesNode('outdoor', [
            {id: 'w1~shaft', name: 'Light shaft', catalogId: 'SourHouse3D#light-shaft', position: [2.5, -1, -0.3], size: [1, 0.9, 0.6], angle: 0,
                build: s => s.plate([2, -0.6], [3, 0], -1, COLOUR.concrete).box([2, -1, -0.6], [3, -0.1, -0.55], COLOUR.concrete)},
        ]),
    ]);
    const ground = levelNode('ground', 0, [
        structureNode('walls', walls(new Shape(), HOUSE, 0, 2.5)),
        structureNode('floors', new Shape().plate([0.3, 0.3], [7.7, 5.7], 0, COLOUR.floor)),
        structureNode('slabs', new Shape().plate([0, 0], [8, 6], -0.25, COLOUR.concrete, false)),
        structureNode('ceilings', around(new Shape(), INSIDE, WELL, 2.5, COLOUR.ceiling, false)),
        roomNode('hall', [0.3, 0.3], [7.7, 5.7], {outdoor: false, floor: {kind: 'wood', color: '#b98f5f', angle: 0.5, size: [0.6, 0.12], pattern: 'herringbone'}}),
        // the lawn has a name: it is a room, too, and lies around and under the house
        roomNode('lawn', [-4, -4], [garden, 10], {outdoor: true, floorElevation: -0.13, ceilingVisible: false, floor: {kind: 'grass', color: '#64803f', angle: 0}}),
        piecesNode('furniture', [
            {id: 'porch', name: 'Porch roof', roof: true, eave: 2.5, position: [4, 0, -1], size: [3, 0.2, 2], angle: 0, build: s => s.box([2.5, 2.5, -2], [5.5, 2.7, 0], COLOUR.tiles)},
            {id: 'stairs', name: 'Stairs', staircase: true, room: 'hall', position: [6, 0, 2], size: [2, 2.75, 2], angle: 0, build: s => s.box([5, 0, 1], [7, 1, 3], COLOUR.timber)},
            {id: 'sofa', name: 'Sofa', room: 'hall', position: [2, 0, 4], size: [2, 0.8, 1], angle: 0, build: s => s.box([1, 0, 3.5], [3, 0.8, 4.5], [0.1, 0.1, 0.6])},
        ]),
        piecesNode('outdoor', [
            {id: 'lawn', name: 'Lawn', zone: 'lawn', position: [4, -0.2, 3], size: [16, 0.07, 14], angle: 0, build: s => around(s, [-4, -4, garden, 10], HOUSE, -0.13, [0.12, 0.2, 0.05])},
        ]),
        piecesNode('lights', [
            {kind: 'light', id: 'lamp', name: 'Lamp', room: 'hall', position: [2, 2, 2], size: [0.3, 0.3, 0.3], lightSources: [{position: [2, 2, 2], diameter: 0.1}], build: s => s.box([1.85, 2, 1.85], [2.15, 2.3, 2.15])},
        ]),
    ]);
    // the attic: a knee wall of 1 m, the roof from the eave at 3.75 to the ridge at 6.75 over the middle (z = 3)
    const slope = (s, z, colour, y = 0) => s.quad(...(z ? [[0, 3.75 + y, 6], [8, 3.75 + y, 6], [8, 6.75 + y, 3], [0, 6.75 + y, 3]] : [[8, 3.75 + y, 0], [0, 3.75 + y, 0], [0, 6.75 + y, 3], [8, 6.75 + y, 3]]), colour);
    const under = (s, z) => s.quad(...(z ? [[0.3, 6.65, 3], [7.7, 6.65, 3], [7.7, 3.95, 5.7], [0.3, 3.95, 5.7]] : [[7.7, 6.65, 3], [0.3, 6.65, 3], [0.3, 3.95, 0.3], [7.7, 3.95, 0.3]]), COLOUR.ceiling);
    const attic = levelNode('attic', 2.75, [
        structureNode('walls', walls(new Shape(), HOUSE, 2.75, 3.75)),
        structureNode('floors', around(new Shape(), INSIDE, WELL, 2.75, COLOUR.floor)),
        structureNode('slabs', around(new Shape(), HOUSE, WELL, 2.5, COLOUR.concrete, false)),
        structureNode('ceilings', under(under(new Shape(), 0), 1)),
        roomNode('loft', [0.3, 0.3], [7.7, 5.7], {floorElevation: 2.75, outdoor: false, floor: {kind: 'planks', color: '#d3b88f', angle: 0, size: [2.2, 0.2], pattern: 'plank'}}),
        piecesNode('furniture', [
            {id: 'main-roof', name: 'Main roof', roof: true, eave: 3.75, position: [4, 3.75, 3], size: [8, 3, 6], angle: 0, build: s => slope(slope(s, 0, COLOUR.tiles), 1, COLOUR.tiles)},
            {id: 'flat-roof', name: 'Flat roof', roof: true, eave: 5.25, position: [10, 2.75, 3], size: [4, 0.2, 6], angle: 0, build: s => s.box([8, 5.25, 0], [12, 5.45, 6], COLOUR.tiles)},
            {id: 'solar', name: 'Solar panels', catalogId: 'SourHouse3D#solar-panels', position: [2, 4.6, 4.5], size: [2, 1, 1], angle: 0, build: s => s.quad([1, 4.85, 5], [3, 4.85, 5], [3, 5.85, 4], [1, 5.85, 4], [0, 0, 0.1])},
        ]),
        piecesNode('lights', [
            {kind: 'light', id: 'slope-lamp', name: 'Lamp under the slope', room: 'loft', position: [4, 4.6, 5], size: [0.1, 0.1, 0.1], lightSources: [{position: [4, 4.4, 5], diameter: 0.3}], build: s => s.box([3.95, 4.4, 4.95], [4.05, 4.5, 5.05])},
        ]),
    ]);
    return makeGlb(houseNode([cellar, ground, attic], {ground: {elevation: -0.15, color: '#64803f', kind: 'grass'}, ...house}));
}
