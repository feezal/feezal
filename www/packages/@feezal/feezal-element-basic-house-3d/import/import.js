// The whole import, environment-neutral (no DOM, no Node APIs): the bytes of a .sh3d in, the bytes of the
// house GLB and a report out. Runs in a Web Worker in the editor (see worker.js) and in Node for the tests.
import {MeshoptSimplifier} from 'meshoptimizer';
import {openSh3d, parseHomeXml} from './sh3d.js';
import {buildWalls, addRoom} from './structure.js';
import {ModelLibrary, pieceTransform, placeInto, slotColors} from './models.js';
import {DEFAULT_BUDGET, wantedBudget, looksLikeVegetation, allocate} from './budget.js';
import {MeshBuf, CM, toGl, round3, polygonArea, pointInPolygon} from './geom.js';
import {writeGlb} from './glb.js';
import {HOUSE_FORMAT, KIND} from '../format.js';

const MATERIALS = {
    wall: {color: [0.92, 0.91, 0.89], extras: {kind: 'wall'}},
    floor: {color: [0.78, 0.76, 0.72], extras: {kind: 'floor'}},
    slab: {color: [0.6, 0.6, 0.6], extras: {kind: 'slab'}},
    ceiling: {color: [0.96, 0.96, 0.96], extras: {kind: 'ceiling'}},
    colors: {color: [1, 1, 1], vertexColors: true, doubleSided: true, extras: {kind: 'colors'}},
    glass: {color: [1, 1, 1], opacity: 0.35, vertexColors: true, doubleSided: true, extras: {kind: 'glass'}},
};

/** Door or window — the file does not say; a guess by name, catalog id and shape. */
export function doorOrWindow(p) {
    const n = `${p.name || ''} ${p.catalogId || ''}`.toLowerCase();
    if (/window|fenster|fen[eê]tre|skylight|velux|dormer|dachfenster/.test(n)) return KIND.window;
    if (/door|t[üu]r\b|t[üu]re|porte|gate|tor\b|garage/.test(n)) return KIND.door;
    return p.elevation < 20 && p.height > 180 ? KIND.door : KIND.window;
}

const pair = () => ({opaque: new MeshBuf({colors: true}), glass: new MeshBuf({colors: true})});
const prims = p => [{buf: p.opaque, material: 'colors'}, {buf: p.glass, material: 'glass'}];

/**
 * @param {Uint8Array} bytes  the .sh3d file
 * @param {object} [o]
 * @param {object} [o.budget]  overrides of DEFAULT_BUDGET
 * @param {boolean} [o.outdoor=true]  keep pieces that stand in no room (garden, trees, fences)
 * @param {string} [o.sourceName]  the file name, recorded in the house's extras
 * @param {(phase: string, done: number, total: number) => void} [o.onProgress]
 * @returns {Promise<{glb: Uint8Array, report: object}>}
 */
export async function importSh3d(bytes, {budget: budgetOverrides = {}, outdoor = true, sourceName = null, onProgress = () => {}} = {}) {
    const budget = {...DEFAULT_BUDGET, ...budgetOverrides};
    const timings = {};
    let t = performance.now();
    const lap = name => {
        const now = performance.now();
        timings[name] = Math.round((timings[name] || 0) + now - t);
        t = now;
    };
    const problems = new Set();
    await MeshoptSimplifier.ready;

    onProgress('read', 0, 1);
    const archive = openSh3d(bytes);
    const home = parseHomeXml(archive.xml);
    lap('read');

    // --- structure ---
    onProgress('structure', 0, 1);
    const {byLevel: wallsByLevel, wallIds, cuts} = buildWalls(home, problems);
    const levels = home.levels.map(level => ({
        level,
        walls: wallsByLevel.get(level) || new MeshBuf(),
        floors: new MeshBuf(),
        slabs: new MeshBuf(),
        ceilings: new MeshBuf(),
        rooms: [],
        furniture: pair(),
        outdoor: pair(),
        openings: pair(),
        lights: pair(),
        pieces: {furniture: [], outdoor: [], openings: [], lights: []},
        doors: [],
    }));
    const L = lvl => levels.find(x => x.level === lvl);
    for (const r of home.rooms) {
        if (r.points.length < 3 || !r.points.every(p => p.every(Number.isFinite))) continue;
        const lv = L(r.level);
        addRoom(r, lv);
        const pts = r.points;
        let cx = 0, cy = 0;
        for (const [x, y] of pts) [cx, cy] = [cx + x, cy + y];
        lv.rooms.push({
            room: r,
            extras: {
                kind: KIND.room, id: r.id, idSource: r.idSource, name: r.name, level: r.level.id,
                area: Math.round((Math.abs(polygonArea(pts)) / 10000) * 100) / 100,
                polygon: pts.map(([x, y]) => [round3(x * CM), round3(y * CM)]),
                centre: toGl(cx / pts.length, cy / pts.length, r.level.elevation).map(round3),
                floorElevation: round3(r.level.elevation * CM), ceilingHeight: round3(r.level.height * CM),
                floorVisible: r.floorVisible, ceilingVisible: r.ceilingVisible,
            },
        });
    }
    let structureTriangles = 0;
    for (const lv of levels) structureTriangles += lv.walls.triangleCount + lv.floors.triangleCount + lv.slabs.triangleCount + lv.ceilings.triangleCount;
    lap('structure');

    // --- the pieces and their models ---
    const lib = new ModelLibrary(archive, {error: budget.error});
    const candidates = home.pieces.filter(p => p.visible && p.model && [p.x, p.y, p.width, p.height, p.depth].every(Number.isFinite));
    const uniqueModels = [...new Set(candidates.map(p => p.model))];
    const pieces = [];
    let skipped = 0, skippedOutdoor = 0;
    let modelsDone = 0;
    const seen = new Set();
    for (const p of candidates) {
        if (!seen.has(p.model)) {
            seen.add(p.model);
            onProgress('models', modelsDone++, uniqueModels.length);
        }
        const model = lib.get(p.model);
        if (!model) {
            skipped++;
            continue;
        }
        const kind = p.tag === 'doorOrWindow' ? doorOrWindow(p) : p.tag === 'light' ? KIND.lights : KIND.furniture;
        const lv = L(p.level);
        const room = lv.rooms.find(r => pointInPolygon([p.x, p.y], r.room.points));
        const isOutdoor = kind === KIND.furniture && !room;
        if (isOutdoor && !outdoor) {
            skippedOutdoor++;
            continue;
        }
        const size = [p.width * CM, p.height * CM, p.depth * CM];
        const fit = lib.fit(model, p.modelRotation);
        pieces.push({
            p, model, kind, lv, room, isOutdoor, fit,
            stateful: kind !== KIND.furniture,
            item: {wanted: wantedBudget(size, budget), source: model.triangles, vegetation: kind === KIND.furniture && (looksLikeVegetation(p) || lib.isFoliage(model))},
        });
    }
    onProgress('models', uniqueModels.length, uniqueModels.length);
    lap('models');

    // --- the budget: structure first, then doors, windows and lamps, then the furniture ---
    const stateful = pieces.filter(x => x.stateful);
    const furniture = pieces.filter(x => !x.stateful);
    const furnitureWanted = furniture.reduce((s, x) => s + Math.min(x.item.wanted, x.item.source), 0);
    const afterStructure = Math.max(0, budget.total - structureTriangles);
    const statefulTarget = Math.max(afterStructure - Math.min(budget.furniture, furnitureWanted), afterStructure * 0.2);
    const sAlloc = allocate(stateful.map(x => x.item), statefulTarget, budget.floor);
    const fAlloc = allocate(furniture.map(x => x.item), Math.max(0, Math.min(budget.furniture, afterStructure - sAlloc.planned)), budget.floor);
    stateful.forEach((x, i) => (x.budget = sAlloc.budgets[i]));
    furniture.forEach((x, i) => (x.budget = fAlloc.budgets[i]));
    if (fAlloc.scaled.vegetation < 1) problems.add('Vegetation was simplified harder to keep the house within its triangle budget.');
    if (fAlloc.scaled.rest < 1) problems.add('Furniture was simplified harder to keep the house within its triangle budget.');
    if (sAlloc.over || fAlloc.over) problems.add('The house has more pieces than its triangle budget allows, even at the smallest size per piece.');
    lap('budget');

    // --- simplify once per model and budget, then place ---
    let done = 0;
    for (const x of pieces) {
        onProgress('simplify', done++, pieces.length);
        x.variant = lib.variant(x.model, {split: x.kind === KIND.door || x.kind === KIND.window, budget: x.budget});
    }
    onProgress('simplify', pieces.length, pieces.length);
    lib.releaseSources();
    lap('simplify');

    for (const x of pieces) {
        const {p, lv, room, variant} = x;
        const {M, frac} = pieceTransform(p, x.fit);
        const colors = slotColors(p, x.model);
        const extras = {
            kind: x.kind === KIND.lights ? 'light' : x.kind, id: p.id, idSource: p.idSource, name: p.name, catalogId: p.catalogId,
            level: p.level.id, room: room ? room.room.id : null, group: p.group,
            position: toGl(p.x, p.y, p.level.elevation + p.elevation).map(round3),
            size: [round3(p.width * CM), round3(p.height * CM), round3(p.depth * CM)],
            angle: round3(p.angle),
            triangles: variant.triangles,
        };
        if (x.item.vegetation) extras.vegetation = true;
        if (p.creator) extras.creator = p.creator;
        if (p.license) extras.license = p.license;
        if (Object.keys(p.properties).length) extras.properties = p.properties;
        if (p.staircase) {
            extras.staircase = true;
            problems.add('Staircases do not cut a hole into the floor above yet.');
        }
        if (p.pitch || p.roll) problems.add('Tilted pieces (pitch, roll) are placed as observed in Sweet Home 3D; check them by eye.');
        const target = x.kind === KIND.furniture ? (x.isOutdoor ? 'outdoor' : 'furniture') : x.kind === KIND.lights ? 'lights' : 'openings';
        const ranges = {};
        for (const g of variant.groups) {
            if (g.type) continue; // leaves below
            for (const k of ['opaque', 'glass']) {
                const r = placeInto(lv[target][k], g[k], M, colors);
                if (r) ranges[k] = r;
            }
        }
        extras.ranges = ranges;
        if (x.kind === KIND.lights) {
            extras.power = p.power ?? null;
            extras.lightSources = p.lightSources.map(s => ({position: frac(s.x, s.y, s.z).map(round3), color: s.color, diameter: round3(s.diameter * p.width * CM)}));
        }
        lv.pieces[target].push(extras);
        if (x.kind === KIND.door || x.kind === KIND.window) {
            extras.sashes = p.sashes.map((s, i) => ({index: i + 1, ...s, pivot: frac(s.xAxis, s.yAxis, 0).map(round3)}));
            const leaves = [];
            for (const g of variant.groups) {
                if (!g.type) continue;
                const sash = g.type === 'hinge' ? p.sashes[g.index - 1] : null;
                const pivot = sash ? frac(sash.xAxis, sash.yAxis, 0) : g.type === 'hinge' ? frac(0.5, 0.5, 0) : frac(0.5, 0.5, 0);
                const leaf = pair();
                placeInto(leaf.opaque, g.opaque, M, colors, pivot);
                placeInto(leaf.glass, g.glass, M, colors, pivot);
                leaves.push({
                    name: `leaf:${g.key}`,
                    extras: {kind: KIND.leaf, type: g.type, index: g.index, piece: p.id},
                    translation: pivot.map(round3),
                    mesh: {primitives: prims(leaf)},
                });
            }
            extras.leaves = leaves.map(l => l.name);
            lv.doors.push({name: `${x.kind}:${p.name ?? p.id}`, extras, children: leaves});
        }
    }
    if (skipped) problems.add(`${skipped} pieces were skipped: their model is missing from the file.`);
    if (home.idsGenerated.room || home.idsGenerated.piece) {
        problems.add(`This file (format ${home.version}) has no ids on rooms or furniture; they were derived from names. Saving it again in a current Sweet Home 3D may add them.`);
    }
    if (lib.stats.guessedMaterials) problems.add(`${lib.stats.guessedMaterials} model materials had no colour; it was guessed from their names.`);
    lap('place');

    // --- the node tree ---
    onProgress('write', 0, 1);
    const sum = list => list.reduce((s, b) => s + b.triangleCount, 0);
    const levelNodes = levels.map(lv => {
        const l = lv.level;
        const children = [
            {name: 'walls', extras: {kind: KIND.walls, ids: wallIds.get(l) || []}, mesh: {primitives: [{buf: lv.walls, material: 'wall'}]}},
            {name: 'floors', extras: {kind: KIND.floors}, mesh: {primitives: [{buf: lv.floors, material: 'floor'}]}},
            {name: 'slabs', extras: {kind: KIND.slabs}, mesh: {primitives: [{buf: lv.slabs, material: 'slab'}]}},
            {name: 'ceilings', extras: {kind: KIND.ceilings}, mesh: {primitives: [{buf: lv.ceilings, material: 'ceiling'}]}},
            ...lv.rooms.map(r => ({name: `room:${r.extras.name ?? r.extras.id}`, extras: r.extras})),
        ];
        for (const target of ['furniture', 'outdoor', 'openings', 'lights']) {
            if (!lv.pieces[target].length) continue;
            children.push({name: target, extras: {kind: target, pieces: lv.pieces[target]}, mesh: {primitives: prims(lv[target])}});
        }
        children.push(...lv.doors);
        return {
            name: `level:${l.name ?? l.id}`,
            extras: {
                kind: KIND.level, id: l.id, name: l.name, elevation: round3(l.elevation * CM), height: round3(l.height * CM),
                floorThickness: round3(l.floorThickness * CM), elevationIndex: l.elevationIndex, visible: l.visible, viewable: l.viewable,
            },
            children,
            triangles: {
                structure: sum([lv.walls, lv.floors, lv.slabs, lv.ceilings]),
                furniture: sum([lv.furniture.opaque, lv.furniture.glass]),
                outdoor: sum([lv.outdoor.opaque, lv.outdoor.glass]),
                openings: sum([lv.openings.opaque, lv.openings.glass]) + lv.doors.reduce((s, d) => s + d.children.reduce((s2, c) => s2 + sum(c.mesh.primitives.map(pr => pr.buf)), 0), 0),
                lights: sum([lv.lights.opaque, lv.lights.glass]),
            },
        };
    });
    const triangles = {structure: 0, furniture: 0, outdoor: 0, openings: 0, lights: 0};
    for (const n of levelNodes) for (const k of Object.keys(triangles)) triangles[k] += n.triangles[k];
    const houseExtras = {
        kind: KIND.house, format: HOUSE_FORMAT, units: 'm', up: 'Y',
        source: {app: 'Sweet Home 3D', homeVersion: home.version, file: sourceName},
        compass: home.compass,
        storedCameras: home.storedCameras.map(c => ({name: c.name, position: toGl(c.x, c.y, c.z).map(round3), yaw: c.yaw, pitch: c.pitch, fov: c.fieldOfView})),
        budget: {...budget, outdoor},
        triangles,
    };
    const root = {name: 'house', extras: houseExtras, children: levelNodes.map(({triangles: _t, ...n}) => n)};
    const {glb, stats} = await writeGlb(root, MATERIALS);
    lap('write');
    onProgress('write', 1, 1);

    const report = {
        format: HOUSE_FORMAT,
        homeVersion: home.version,
        levels: levelNodes.map(n => ({id: n.extras.id, name: n.extras.name, triangles: n.triangles})),
        counts: {
            levels: home.levels.length, walls: home.walls.length, openingsCut: cuts, rooms: home.rooms.length,
            pieces: pieces.length, skipped, skippedOutdoor,
            doors: pieces.filter(x => x.kind === KIND.door).length,
            windows: pieces.filter(x => x.kind === KIND.window).length,
            lights: pieces.filter(x => x.kind === KIND.lights).length,
            vegetation: pieces.filter(x => x.item.vegetation).length,
            models: lib.stats.models, sourceTriangles: lib.stats.sourceTriangles, hulls: lib.stats.hulls,
        },
        triangles,
        budget: {...budget, outdoor, plannedStateful: sAlloc.planned, plannedFurniture: fAlloc.planned, scaled: {stateful: sAlloc.scaled, furniture: fAlloc.scaled}},
        stats,
        idsGenerated: home.idsGenerated,
        problems: [...problems],
        timings,
        // The rooms and pieces per level, as the GLB carries them: enough to bind devices before the model is shown.
        plan: levelNodes.map(n => ({
            id: n.extras.id, name: n.extras.name, elevation: n.extras.elevation,
            rooms: n.children.filter(c => c.extras?.kind === KIND.room).map(c => c.extras),
            pieces: n.children.flatMap(c => (Array.isArray(c.extras?.pieces) ? c.extras.pieces : [])),
        })),
    };
    return {glb, report};
}
