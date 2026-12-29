// The whole import, environment-neutral (no DOM, no Node APIs): the bytes of a .sh3d in, the bytes of the
// house GLB and a report out. Runs in a Web Worker in the editor (see worker.js) and in Node for the tests.
import {MeshoptSimplifier} from 'meshoptimizer';
import {openSh3d, parseHomeXml} from './sh3d.js';
import {buildWalls, addRoom, topCeilings, stairWells} from './structure.js';
import {ModelLibrary, pieceTransform, placeGroup, slotColors, slotModes} from './models.js';
import {DEFAULT_BUDGET, wantedBudget, looksLikeVegetation, allocate} from './budget.js';
import {MeshBuf, CM, toGl, round3, polygonArea, pointInPolygon, mat4} from './geom.js';
import {writeGlb} from './glb.js';
import {HOUSE_FORMAT, KIND} from '../format.js';
import {roofName} from '../runtime/roofs.js';

const MATERIALS = {
    wall: {color: [0.92, 0.91, 0.89], extras: {kind: 'wall'}},
    floor: {color: [0.78, 0.76, 0.72], extras: {kind: 'floor'}},
    slab: {color: [0.6, 0.6, 0.6], extras: {kind: 'slab'}},
    ceiling: {color: [0.96, 0.96, 0.96], extras: {kind: 'ceiling'}},
    colors: {color: [1, 1, 1], vertexColors: true, doubleSided: true, extras: {kind: 'colors'}},
    glass: {color: [1, 1, 1], opacity: 0.35, vertexColors: true, doubleSided: true, extras: {kind: 'glass'}},
};

/**
 * The centre of a leaf's geometry (its slot meshes placed by M) relative to its hinge, in world metres: [dx, dz].
 */
export function leafOffset(meshes, M, pivot) {
    let sx = 0, sz = 0, n = 0;
    for (const m of meshes) {
        if (!m?.pos) continue;
        for (let i = 0; i < m.pos.length; i += 3) {
            const [x, , z] = mat4.apply(M, m.pos[i], m.pos[i + 1], m.pos[i + 2]);
            sx += x;
            sz += z;
            n++;
        }
    }
    return n ? [sx / n - pivot[0], sz / n - pivot[2]] : null;
}

const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const SNAP = (20 * Math.PI) / 180;
const STEP = Math.PI / 12;

/**
 * How a hinged leaf stands and turns, from its sash in Home.xml. A sash gives the hinge (xAxis, yAxis: fractions
 * of the piece's width and depth, as the catalogue model is drawn) and the swing from startAngle (closed) to
 * endAngle (open), angles as the plan's arcs count them: counter-clockwise on screen, 0 along the width, −π/2
 * towards the piece's front. A mirrored piece mirrors the swing. The direction of the closed leaf in the world is
 * compared with where the model's leaf actually is (`offset` from the hinge: some catalogue models, such as an
 * "open door", are drawn open), and the leaf is turned closed when they differ by more than a few degrees.
 *
 * Returns {bake, turn, side}: the turn (radians about the vertical axis, three.js's sense) that brings the model's
 * leaf to closed, the turn from closed to open, and the side it opens to (+1 the piece's front, −1 its back).
 */
export function leafPose(sash, {mirrored = false, angle = 0, offset = null} = {}) {
    // a plan direction as an angle in the world's x/z plane (y down the plan = +z)
    const local = a => (mirrored ? Math.PI + a : -a);
    const start = Number.isFinite(sash.startAngle) ? sash.startAngle : 0;
    const end = Number.isFinite(sash.endAngle) ? sash.endAngle : -Math.PI / 2;
    const closed = local(start) + angle;
    // closed to open: the plan's counter-clockwise is a turn about +Y; mirrored, the other way (not wrapped: a swing
    // may pass 180°)
    const turn = (mirrored ? start - end : end - start) || 0;
    // the side the open leaf stands on: +1 the piece's front, −1 its back (mirroring keeps front and back)
    const side = -Math.sin(end) < 0 ? -1 : 1;
    let bake = 0;
    if (offset && Math.hypot(offset[0], offset[1]) > 1e-3) {
        // the centre of a leaf is not quite on its line (handles, the hinge's offset): catalogue models are drawn
        // at whole angles, so the turn is rounded to 15°
        const d = wrapAngle(closed - Math.atan2(offset[1], offset[0]));
        if (Math.abs(d) > SNAP) bake = -Math.round(d / STEP) * STEP;
    }
    return {bake, turn, side};
}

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
    const {byLevel: wallsByLevel, wallIds, cuts, segments} = buildWalls(home, problems);
    const ceilingOf = topCeilings(home, segments), wells = stairWells(home);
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
        const {ceilingHeight, holes} = addRoom(r, lv, {ceilingAt: ceilingOf(r), wells: wells.get(r.level)});
        const pts = r.points;
        let cx = 0, cy = 0;
        for (const [x, y] of pts) [cx, cy] = [cx + x, cy + y];
        lv.rooms.push({
            room: r,
            extras: {
                kind: KIND.room, id: r.id, idSource: r.idSource, name: r.name, level: r.level.id,
                area: Math.round((Math.abs(polygonArea(pts)) / 10000) * 100) / 100,
                polygon: pts.map(([x, y]) => [round3(x * CM), round3(y * CM)]),
                ...(holes.length ? {holes: holes.map(h => h.map(([x, y]) => [round3(x * CM), round3(y * CM)]))} : {}),
                centre: toGl(cx / pts.length, cy / pts.length, r.level.elevation).map(round3),
                floorElevation: round3(r.level.elevation * CM), ceilingHeight: round3(ceilingHeight * CM),
                floorVisible: r.floorVisible, ceilingVisible: r.ceilingVisible,
                // the natural look lays this floor (see runtime/floors.js)
                ...(r.floorColor ? {floorColor: r.floorColor} : {}), ...(r.floorTexture ? {floorTexture: r.floorTexture} : {}),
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
        const fit = lib.fit(model, p.modelRotation, p.tag === 'doorOrWindow' ? p.transformations : []);
        pieces.push({
            p, model, kind, lv, room, isOutdoor, fit, turned: lib.turnedBox(model, p, fit),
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
    let rebudgeted = false;
    for (const x of pieces) {
        onProgress('simplify', done++, pieces.length);
        x.variant = lib.variant(x.model, {split: x.kind === KIND.door || x.kind === KIND.window, budget: x.budget});
    }
    // Models of many thin parts keep more triangles than their budget (see simplify): when the furniture came out
    // clearly over its target, share a correspondingly smaller target out again (once)
    const furnitureTarget = Math.max(0, Math.min(budget.furniture, afterStructure - sAlloc.planned));
    const furnitureReal = furniture.reduce((s, x) => s + x.variant.triangles, 0);
    if (furnitureReal > furnitureTarget * 1.05 && furnitureReal > 0) {
        const again = allocate(furniture.map(x => x.item), Math.round((furnitureTarget * furnitureTarget) / furnitureReal), budget.floor);
        furniture.forEach((x, i) => {
            x.budget = again.budgets[i];
            x.variant = lib.variant(x.model, {split: false, budget: x.budget});
        });
        rebudgeted = true;
    }
    onProgress('simplify', pieces.length, pieces.length);
    lib.releaseSources();
    lap('simplify');

    for (const x of pieces) {
        const {p, lv, room, variant} = x;
        const {M, frac} = pieceTransform(p, x.fit, x.turned);
        const colors = slotColors(p, x.model);
        // materials made invisible (dropped) or partly transparent (drawn as glass) in Sweet Home 3D
        const modes = slotModes(p, x.model);
        const extras = {
            kind: x.kind === KIND.lights ? 'light' : x.kind, id: p.id, idSource: p.idSource, name: p.name, catalogId: p.catalogId,
            level: p.level.id, room: room ? room.room.id : null, group: p.group,
            position: toGl(p.x, p.y, p.level.elevation + p.elevation).map(round3),
            size: [round3(p.width * CM), round3(p.height * CM), round3(p.depth * CM)],
            angle: round3(p.angle),
            triangles: variant.triangles,
        };
        if (x.item.vegetation) extras.vegetation = true;
        // a roof is furniture in the plan; the view keeps it out of the way of the storey that is looked into
        if (x.kind === KIND.furniture && (roofName(p.name) || roofName(p.catalogId))) extras.roof = true;
        if (p.creator) extras.creator = p.creator;
        if (p.license) extras.license = p.license;
        if (Object.keys(p.properties).length) extras.properties = p.properties;
        if (p.staircase) extras.staircase = true;
        const target = x.kind === KIND.furniture ? (x.isOutdoor ? 'outdoor' : 'furniture') : x.kind === KIND.lights ? 'lights' : 'openings';
        const ranges = {};
        for (const g of variant.groups) {
            if (g.type) continue; // leaves below
            Object.assign(ranges, placeGroup(lv[target], g, M, colors, [0, 0, 0], modes));
        }
        extras.ranges = ranges;
        if (x.kind === KIND.lights) {
            extras.power = p.power ?? null;
            extras.lightSources = p.lightSources.map(s => ({position: frac(s.x, s.y, s.z).map(round3), color: s.color, diameter: round3(s.diameter * p.width * CM)}));
        }
        lv.pieces[target].push(extras);
        if (x.kind === KIND.door || x.kind === KIND.window) {
            // a sash describes the model as drawn in the catalogue: a mirrored piece mirrors its hinge too
            const hingeX = s => (p.modelMirrored ? 1 - s.xAxis : s.xAxis);
            extras.sashes = p.sashes.map((s, i) => ({index: i + 1, ...s, pivot: frac(hingeX(s), s.yAxis, 0).map(round3)}));
            if (p.modelMirrored) extras.mirrored = true;
            const leaves = [];
            for (const g of variant.groups) {
                if (!g.type) continue;
                const sash = g.type === 'hinge' ? p.sashes[g.index - 1] : null;
                const pivot = sash ? frac(hingeX(sash), sash.yAxis, 0) : frac(0.5, 0.5, 0);
                // where the leaf stands in the model (some catalogue models are drawn open): turn it closed
                const pose = sash ? leafPose(sash, {mirrored: !!p.modelMirrored, angle: p.angle, offset: leafOffset([g.opaque, g.glass], M, pivot)}) : {bake: 0, turn: 0};
                const L = pose.bake ? mat4.mul(mat4.rotY(pose.bake), mat4.mul(mat4.translate(-pivot[0], -pivot[1], -pivot[2]), M)) : M;
                const origin = pose.bake ? [0, 0, 0] : pivot;
                const leaf = pair();
                placeGroup(leaf, g, L, colors, origin, modes);
                const lx = {kind: KIND.leaf, type: g.type, index: g.index, piece: p.id};
                if (sash) {
                    lx.turn = round3(pose.turn); // the turn (radians about the vertical axis) from closed to open
                    lx.side = pose.side;
                }
                leaves.push({
                    name: `leaf:${g.key}`,
                    extras: lx,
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
        budget: {...budget, outdoor, plannedStateful: sAlloc.planned, plannedFurniture: fAlloc.planned, scaled: {stateful: sAlloc.scaled, furniture: fAlloc.scaled}, rebudgeted},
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
