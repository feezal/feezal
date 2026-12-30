/**
 * feezal-element-basic-house-3d — the Sweet Home 3D import and the camera math, without WebGL.
 *
 * The houses are built in memory (test/fixtures/house-3d/homes.js): a synthetic one with every feature the
 * importer handles, and the Sweet Home 3D user guide example's plan with box models. The GLB the importer
 * writes is read back with three.js's GLTFLoader and the meshopt decoder, as the element does.
 */
import {describe, it, expect, beforeAll} from 'vitest';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {Box3, Vector3, Quaternion} from 'three';
import {importSh3d, doorOrWindow, leafPose} from '../packages/@feezal/feezal-element-basic-house-3d/import/import.js';
import {parseHomeXml, openSh3d} from '../packages/@feezal/feezal-element-basic-house-3d/import/sh3d.js';
import {allocate, wantedBudget, looksLikeVegetation, DEFAULT_BUDGET} from '../packages/@feezal/feezal-element-basic-house-3d/import/budget.js';
import {parseObj, parseMtl} from '../packages/@feezal/feezal-element-basic-house-3d/import/obj.js';
import {readGlbJson} from '../packages/@feezal/feezal-element-basic-house-3d/import/glb.js';
import {HOUSE_FORMAT, KIND, isHouse} from '../packages/@feezal/feezal-element-basic-house-3d/format.js';
import {
    houseView, storeyView, roomView, roomCentre, interpolateView, validView, groupStoreys, fitDistance, HOUSE_FOV, STOREY_FOV, ROOM_FOV,
} from '../packages/@feezal/feezal-element-basic-house-3d/runtime/camera.js';
import {
    resolveQuality, setDeviceQuality, deviceQuality, parseCameras,
} from '../packages/@feezal/feezal-element-basic-house-3d/feezal-element-basic-house-3d.js';
import {syntheticHome, syntheticHomeXml, homeWithBoxes, openingsHome, finRowObj, FIN_ROW, materialsHome, materialsHomeXml} from './fixtures/house-3d/homes.js';
import {ModelLibrary, slotColors, slotModes} from '../packages/@feezal/feezal-element-basic-house-3d/import/models.js';
import {strToU8} from 'fflate';
import userGuideXml from './fixtures/house-3d/user-guide-example.xml?raw';

async function loadGlb(glb) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const buf = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
    return new Promise((resolve, reject) => loader.parse(buf, '', resolve, reject));
}

/** The first object below `obj` whose extras match `props` (three.js rewrites node names, extras stay). */
const find = (obj, props) => {
    let hit = null;
    obj.traverse(o => {
        if (!hit && Object.entries(props).every(([k, v]) => o.userData[k] === v)) hit = o;
    });
    return hit;
};
const level = (gltf, id) => find(gltf.scene, {kind: KIND.level, id});
/** The mesh of a node: on its child, which carries the dequantization transform. */
const meshOf = node => node.children.find(c => c.isMesh || c.children.some(m => m.isMesh));

describe('Home.xml', () => {
    const home = parseHomeXml(syntheticHomeXml());

    it('sorts the levels by elevation and keeps hidden ones', () => {
        expect(home.levels.map(l => l.id)).toEqual(['ground', 'garden', 'upper', 'hidden']);
        expect(home.levels.find(l => l.id === 'hidden').viewable).toBe(false);
    });

    it('keeps ids from the file and derives the missing ones from kind, level, name and ordinal', () => {
        const rooms = Object.fromEntries(home.rooms.map(r => [r.name, r]));
        expect(rooms.Living).toMatchObject({id: 'room-living', idSource: 'file'});
        expect(rooms.Bedroom).toMatchObject({id: 'room:upper:bedroom:1', idSource: 'generated'});
        const beds = home.pieces.filter(p => p.name === 'Bed').map(p => p.id);
        expect(beds).toEqual(['piece:upper:bed:1', 'piece:upper:bed:2']);
        expect(home.idsGenerated).toMatchObject({room: 1, piece: 2});
    });

    it('flattens furniture groups, keeping the group path and the group visibility', () => {
        const chairs = home.pieces.filter(p => p.name === 'Chair');
        expect(chairs.map(c => [c.id, c.group])).toEqual([['chair-3', null], ['chair-1', 'Dining'], ['chair-2', 'Dining']]);
        expect(home.pieces.find(p => p.id === 'piece:upper:bed:2').visible).toBe(false);
    });

    it('reads sashes, light sources, the compass and stored cameras', () => {
        const door = home.pieces.find(p => p.id === 'door-front');
        expect(door.sashes).toHaveLength(1);
        expect(door.sashes[0]).toMatchObject({xAxis: 0, yAxis: 0.5, width: 0.9});
        const lamp = home.pieces.find(p => p.id === 'lamp-1');
        expect(lamp.lightSources[0].z).toBeCloseTo(0.9);
        expect(home.compass.northDirection).toBeCloseTo(0.5);
        expect(home.storedCameras.map(c => c.name)).toEqual(['Front']);
    });

    it('gives a file without levels one implicit level', () => {
        const h = parseHomeXml("<home version='5000'><wall xStart='0' yStart='0' xEnd='100' yEnd='0' thickness='10' height='250'/></home>");
        expect(h.implicitLevel).toBe(true);
        expect(h.walls[0].level.id).toBe('level-0');
    });

    it('rejects an archive without Home.xml', () => {
        expect(() => openSh3d(homeWithBoxes('x').subarray(0, 0))).toThrow();
    });
});

describe('OBJ and MTL', () => {
    it('splits parts by group and material and triangulates polygons', () => {
        const o = parseObj('mtllib a.mtl\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\ng a\nusemtl m1\nf 1 2 3 4\ng b\nusemtl m2\nf 1 2 3\n');
        expect(o.mtllibs).toEqual(['a.mtl']);
        expect(o.parts.map(p => [p.group, p.material, p.indices.length / 3])).toEqual([['a', 'm1', 2], ['b', 'm2', 1]]);
        const m = parseMtl('newmtl glass\nKd 0.5 0.5 0.5\nd 0.25\n');
        expect(m.get('glass')).toMatchObject({color: [0.5, 0.5, 0.5], opacity: 0.25});
    });
});

describe('budget', () => {
    it('wants more triangles for bigger pieces, within min and max', () => {
        expect(wantedBudget([0.1, 0.1, 0.1])).toBe(DEFAULT_BUDGET.min);
        expect(wantedBudget([5, 5, 5])).toBe(DEFAULT_BUDGET.max);
        expect(wantedBudget([1, 1, 1])).toBe(1200);
    });

    it('recognises vegetation by name', () => {
        expect(looksLikeVegetation({name: 'Palm tree'})).toBe(true);
        expect(looksLikeVegetation({name: 'Sofa'})).toBe(false);
    });

    it('leaves the budgets alone when they fit', () => {
        const r = allocate([{wanted: 100, source: 50}, {wanted: 200, source: 500}], 1000);
        expect(r.budgets).toEqual([50, 200]);
        expect(r.scaled).toEqual({vegetation: 1, rest: 1});
    });

    it('takes from vegetation first, then from the rest, never below the floor', () => {
        const items = [{wanted: 1000, source: 5000, vegetation: true}, {wanted: 1000, source: 5000}];
        const a = allocate(items, 1500);
        expect(a.planned).toBeLessThanOrEqual(1500);
        expect(a.budgets[1]).toBe(1000);
        expect(a.scaled.rest).toBe(1);
        const b = allocate(items, 500, 12);
        expect(b.budgets[0]).toBe(12);
        expect(b.budgets[1]).toBeLessThanOrEqual(488);
        expect(b.over).toBe(false);
        const c = allocate(items, 10, 12);
        expect(c.over).toBe(true);
        expect(c.budgets).toEqual([12, 12]);
    });
});

describe('door or window', () => {
    it('guesses from the name, else from the shape', () => {
        expect(doorOrWindow({name: 'Front door'})).toBe(KIND.door);
        expect(doorOrWindow({name: 'Fenster'})).toBe(KIND.window);
        expect(doorOrWindow({name: 'X', elevation: 0, height: 210})).toBe(KIND.door);
        expect(doorOrWindow({name: 'X', elevation: 90, height: 120})).toBe(KIND.window);
    });
});

describe('import of the synthetic house', () => {
    let result, gltf, json;
    const progress = [];
    beforeAll(async () => {
        result = await importSh3d(syntheticHome(), {sourceName: 'synthetic.sh3d', onProgress: (phase, done, total) => progress.push([phase, done, total])});
        json = readGlbJson(result.glb);
        gltf = await loadGlb(result.glb);
    });

    it('writes a compressed, quantized GLB that three.js loads', () => {
        expect(json.extensionsUsed).toEqual(expect.arrayContaining(['EXT_meshopt_compression', 'KHR_mesh_quantization']));
        expect(json.extensionsRequired).toEqual(expect.arrayContaining(['EXT_meshopt_compression', 'KHR_mesh_quantization']));
        let primitives = 0;
        gltf.scene.traverse(o => {
            if (o.isMesh) {
                primitives++;
                expect(o.geometry.attributes.position.count).toBeGreaterThan(0);
            }
        });
        expect(primitives).toBe(result.report.stats.drawCalls);
    });

    it('marks the house and its levels in extras', () => {
        const house = find(gltf.scene, {kind: KIND.house});
        expect(isHouse(house.userData)).toBe(true);
        expect(house.userData).toMatchObject({format: HOUSE_FORMAT, units: 'm', up: 'Y', source: {homeVersion: 7200, file: 'synthetic.sh3d'}});
        expect(house.userData.storedCameras[0].name).toBe('Front');
        const levels = house.children.filter(c => c.userData.kind === KIND.level).map(c => c.userData.id);
        expect(levels).toEqual(['ground', 'garden', 'upper', 'hidden']);
        expect(level(gltf, 'upper').userData.elevation).toBeCloseTo(2.62);
    });

    it('builds walls, floors and ceilings and keeps the rooms as polygons', () => {
        const ground = level(gltf, 'ground');
        for (const kind of [KIND.walls, KIND.floors, KIND.ceilings]) {
            expect(meshOf(find(ground, {kind})), kind).toBeTruthy();
        }
        expect(find(ground, {kind: KIND.walls}).userData.ids).toEqual(['wg-0', 'wg-1', 'wg-2', 'wg-3']);
        const living = find(ground, {kind: KIND.room, name: 'Living'}).userData;
        expect(living).toMatchObject({kind: KIND.room, id: 'room-living', level: 'ground'});
        expect(living.area).toBeCloseTo(5.8 * 3.8, 1);
        expect(living.polygon).toHaveLength(4);
        expect(result.report.counts.openingsCut).toBe(2);
    });

    it('merges furniture per level and records each piece with its vertex ranges', () => {
        const furniture = find(level(gltf, 'ground'), {kind: KIND.furniture}).userData;
        const chairs = furniture.pieces.filter(p => p.name === 'Chair');
        expect(chairs.map(c => c.id)).toEqual(['chair-3', 'chair-1', 'chair-2']);
        expect(chairs[1]).toMatchObject({room: 'room-living', group: 'Dining'});
        // the ranges tile the merged buffer: one after the other
        const starts = chairs.map(c => c.ranges.opaque);
        expect(starts[1][0]).toBe(starts[0][0] + starts[0][1]);
        expect(furniture.pieces.find(p => p.name === 'Lost')).toBeUndefined();
        expect(result.report.counts.skipped).toBe(1);
        expect(result.report.problems.join('\n')).toMatch(/model is missing/);
    });

    it('puts a piece outside every room into outdoor and replaces foliage with a hull', () => {
        const outdoor = find(level(gltf, 'garden'), {kind: KIND.outdoor}).userData;
        const tree = outdoor.pieces.find(p => p.id === 'tree-1');
        expect(tree).toMatchObject({vegetation: true, room: null});
        expect(tree.triangles).toBeLessThan(200);
        expect(result.report.counts.hulls).toBeGreaterThan(0);
    });

    it('keeps doors and windows apart, with the leaf on its hinge', () => {
        const door = find(gltf.scene, {kind: KIND.door, id: 'door-front'});
        expect(door.userData).toMatchObject({kind: KIND.door, id: 'door-front'});
        expect(door.userData.leaves).toEqual(['leaf:hinge_1']);
        const leaf = find(door, {kind: KIND.leaf});
        expect(leaf.userData).toMatchObject({kind: KIND.leaf, type: 'hinge', index: 1, piece: 'door-front'});
        // the hinge sits at the left end of the door (x = 300 cm − 45 cm) on the wall's axis (y = 400 cm)
        expect(leaf.position.x).toBeCloseTo(2.55, 2);
        expect(leaf.position.z).toBeCloseTo(4.0, 2);
        expect(door.userData.sashes[0].pivot).toEqual(leaf.position.toArray().map(v => Math.round(v * 1000) / 1000));
        expect(find(gltf.scene, {kind: KIND.window, id: 'window-upper'})).toBeTruthy();
        // the frame is merged into the level's openings, the glass is a primitive of its own
        const openings = find(level(gltf, 'ground'), {kind: KIND.openings});
        expect(openings.userData.pieces.map(p => p.id)).toEqual(['door-front']);
        expect(json.materials.some(m => m.extras?.kind === 'glass' && m.alphaMode === 'BLEND')).toBe(true);
    });

    it('records the lamp with its light source', () => {
        const lights = find(level(gltf, 'ground'), {kind: KIND.lights}).userData.pieces;
        expect(lights[0]).toMatchObject({kind: 'light', id: 'lamp-1', power: 0.5});
        const s = lights[0].lightSources[0];
        expect(s.position[0]).toBeCloseTo(1.0, 2);
        expect(s.position[1]).toBeCloseTo(1.44, 2);
        expect(s.position[2]).toBeCloseTo(1.0, 2);
    });

    it('reports counts, progress and the budget', () => {
        const r = result.report;
        expect(r.counts).toMatchObject({levels: 4, walls: 8, rooms: 3, doors: 1, windows: 1, lights: 1});
        expect(r.counts.models).toBe(5);
        expect(r.problems.join('\n')).toMatch(/no ids on rooms or furniture/);
        expect(progress[0][0]).toBe('read');
        expect(progress.at(-1)).toEqual(['write', 1, 1]);
        const total = Object.values(r.triangles).reduce((s, x) => s + x, 0);
        expect(r.stats.triangles).toBe(total);
        expect(total).toBeLessThanOrEqual(DEFAULT_BUDGET.total);
    });

    it('can leave the outdoor pieces out', async () => {
        const {report} = await importSh3d(syntheticHome(), {outdoor: false});
        expect(report.counts.skippedOutdoor).toBe(1);
        expect(report.triangles.outdoor).toBe(0);
    });

    it('simplifies the furniture to a tight budget', async () => {
        const {report} = await importSh3d(syntheticHome(), {budget: {furniture: 60, total: 100000}});
        expect(report.triangles.furniture + report.triangles.outdoor).toBeLessThan(result.report.triangles.furniture + result.report.triangles.outdoor);
        expect(report.problems.join('\n')).toMatch(/simplified harder|more pieces than its triangle budget/);
    });
});

describe('models of thin parts and material overrides', () => {
    it('keeps the fins of a radiator-like model under a small budget instead of clustering them into a blob', () => {
        const obj = strToU8(finRowObj());
        const lib = new ModelLibrary({read: n => (n === 'fins.obj' ? obj : null), release() {}});
        const model = lib.get('fins.obj');
        expect(model.triangles).toBeGreaterThan(10000);
        const {opaque: m} = lib.variant(model, {split: false, budget: 150}).groups[0];
        const {fins, thickness: t, pitch} = FIN_ROW;
        // the shape-keeping simplifier only collapses onto existing vertices: every vertex still lies on a fin,
        // none in the gaps between them (clustering would put vertices there)
        const finOf = x => {
            const k = Math.round(x / pitch);
            return x >= k * pitch - 1e-5 && x <= k * pitch + t + 1e-5 ? k : -1;
        };
        const seen = new Set();
        for (let i = 0; i < m.pos.length; i += 3) {
            const k = finOf(m.pos[i]);
            expect(k, `vertex at x=${m.pos[i]}`).toBeGreaterThanOrEqual(0);
            seen.add(k);
        }
        expect(seen.size).toBe(fins);
        // still the full height and depth
        const ys = [], zs = [];
        for (let i = 0; i < m.pos.length; i += 3) ys.push(m.pos[i + 1]), zs.push(m.pos[i + 2]);
        expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(0.6, 5);
        expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(0.1, 5);
        // and far fewer triangles than the source, if more than the budget
        expect(m.idx.length / 3).toBeLessThan(model.triangles / 10);
    });

    it('reads the alpha of per-piece material colours', () => {
        const chairs = parseHomeXml(materialsHomeXml()).pieces;
        const metal = id => chairs.find(p => p.id === id).materials.find(m => m.name === 'metal');
        expect(chairs.find(p => p.id === 'chair-plain').materials).toEqual([]);
        expect(metal('chair-hidden-legs').alpha).toBe(0);
        expect(metal('chair-glass-legs').alpha).toBeCloseTo(0x80 / 255, 5);
        expect(metal('chair-green-legs')).toMatchObject({alpha: 1, color: [0, 1, 0]});
        const model = {slots: [{name: 'wood', color: [0.6, 0.4, 0.2]}, {name: 'metal', color: [0.7, 0.7, 0.72]}]};
        expect(slotModes(chairs.find(p => p.id === 'chair-hidden-legs'), model)).toEqual(['keep', 'hide']);
        expect(slotModes(chairs.find(p => p.id === 'chair-glass-legs'), model)).toEqual(['keep', 'glass']);
        expect(slotModes(chairs.find(p => p.id === 'chair-plain'), model)).toEqual(['keep', 'keep']);
        expect(slotColors(chairs.find(p => p.id === 'chair-green-legs'), model)).toEqual([[0.6, 0.4, 0.2], [0, 1, 0]]);
    });

    describe('in the house', () => {
        let pieces, opaque, glass;
        beforeAll(async () => {
            const gltf = await loadGlb((await importSh3d(materialsHome())).glb);
            const furniture = find(level(gltf, 'ground'), {kind: KIND.furniture});
            pieces = Object.fromEntries(furniture.userData.pieces.map(p => [p.id, p.ranges]));
            const meshes = [];
            furniture.traverse(o => o.isMesh && meshes.push(o));
            opaque = meshes.find(m => !m.material.transparent);
            glass = meshes.find(m => m.material.transparent);
        });
        const colorsOf = (mesh, [start, count]) => {
            const c = mesh.geometry.attributes.color;
            const out = new Set();
            for (let i = start; i < start + count; i++) out.add([c.getX(i), c.getY(i), c.getZ(i)].map(v => Math.round(v * 100) / 100).join(','));
            return out;
        };

        it('leaves out the parts made invisible', () => {
            const plain = pieces['chair-plain'].opaque[1];
            expect(pieces['chair-hidden-legs'].opaque[1]).toBeGreaterThan(0);
            expect(pieces['chair-hidden-legs'].opaque[1]).toBeLessThan(plain);
            expect(pieces['chair-hidden-legs'].glass).toBeUndefined();
            expect(colorsOf(opaque, pieces['chair-hidden-legs'].opaque).has('0,0,0')).toBe(false);
        });

        it('draws the parts made partly transparent with the glass, in their colour', () => {
            const legs = pieces['chair-plain'].opaque[1] - pieces['chair-hidden-legs'].opaque[1];
            expect(pieces['chair-glass-legs'].opaque[1]).toBe(pieces['chair-hidden-legs'].opaque[1]);
            expect(pieces['chair-glass-legs'].glass[1]).toBe(legs);
            expect([...colorsOf(glass, pieces['chair-glass-legs'].glass)]).toEqual(['1,0,0']);
        });

        it('applies a recoloured material', () => {
            expect(pieces['chair-green-legs'].opaque[1]).toBe(pieces['chair-plain'].opaque[1]);
            expect(colorsOf(opaque, pieces['chair-green-legs'].opaque).has('0,1,0')).toBe(true);
            expect(colorsOf(opaque, pieces['chair-plain'].opaque).has('0,1,0')).toBe(false);
        });
    });
});

describe('doors and windows: hinge, closed pose and swing from the sashes', () => {
    let gltf;
    beforeAll(async () => {
        gltf = await loadGlb((await importSh3d(openingsHome(), {sourceName: 'openings.sh3d'})).glb);
        gltf.scene.updateMatrixWorld(true);
    });

    const leafOf = id => find(find(gltf.scene, {kind: KIND.door, id}), {kind: KIND.leaf});
    /** Where the leaf stands from its hinge, as a unit vector in the x/z plane, turned by `turn` about +Y. */
    const reach = (leaf, turn = 0) => {
        const rest = leaf.quaternion.clone();
        leaf.quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn));
        leaf.updateMatrixWorld(true);
        const c = new Box3().setFromObject(leaf).getCenter(new Vector3());
        leaf.quaternion.copy(rest);
        leaf.updateMatrixWorld(true);
        const p = leaf.getWorldPosition(new Vector3());
        const d = new Vector3(c.x - p.x, 0, c.z - p.z).normalize();
        return [Math.round(d.x) + 0, Math.round(d.z) + 0];
    };

    it.each([
        // id, hinge x (m), closed (towards), open (towards)
        ['door-plain', 0.55, [1, 0], [0, 1]],
        ['door-mirrored', 3.45, [-1, 0], [0, 1]],
        ['door-right', 5.45, [-1, 0], [0, 1]],
        ['door-turned', 7.45, [-1, 0], [0, -1]],
        ['door-drawn-open', 8.65, [1, 0], [0, 1]],
        ['door-drawn-open-mirrored', 11.35, [-1, 0], [0, 1]],
    ])('%s: hinged at x = %f, closed at rest, opens to the side its sash says', (id, x, closed, open) => {
        const leaf = leafOf(id);
        expect(leaf.position.x).toBeCloseTo(x, 2);
        expect(reach(leaf)).toEqual(closed);
        expect(Math.abs(leaf.userData.turn)).toBeCloseTo(Math.PI / 2, 2);
        expect(reach(leaf, leaf.userData.turn)).toEqual(open);
    });

    it('marks a mirrored piece and keeps its sash as the file has it, with the mirrored hinge', () => {
        const door = find(gltf.scene, {kind: KIND.door, id: 'door-mirrored'});
        expect(door.userData.mirrored).toBe(true);
        expect(door.userData.sashes[0]).toMatchObject({xAxis: 0, startAngle: 0});
        expect(door.userData.sashes[0].pivot[0]).toBeCloseTo(3.45, 2);
    });

    it('moves the glass with its leaf: a window pane group belongs to the leaf, not to the frame', () => {
        for (const id of ['door-plain', 'door-drawn-open']) {
            const leaf = leafOf(id);
            const kinds = [];
            leaf.traverse(o => o.isMesh && kinds.push(o.material.userData?.kind ?? o.material.name));
            expect(kinds.some(k => /glass/.test(k))).toBe(true);
            expect(kinds.length).toBeGreaterThanOrEqual(2);
        }
    });

    it('turns the leaf the way the sash swings: a mirrored piece the other way; the side it opens to', () => {
        const left = {xAxis: 0, yAxis: 0.5, startAngle: 0, endAngle: -Math.PI / 2};
        expect(leafPose(left)).toMatchObject({bake: 0, side: 1});
        expect(leafPose(left).turn).toBeCloseTo(-Math.PI / 2, 6);
        expect(leafPose(left, {mirrored: true}).turn).toBeCloseTo(Math.PI / 2, 6);
        expect(leafPose({...left, endAngle: Math.PI / 2}).side).toBe(-1);
        // a leaf drawn half open (45° towards the front) is turned closed; one drawn 5° off is left alone
        expect(leafPose(left, {offset: [Math.SQRT1_2, Math.SQRT1_2]}).bake).toBeCloseTo(Math.PI / 4, 6);
        expect(leafPose(left, {offset: [1, Math.tan(0.09)]}).bake).toBe(0);
    });
});

describe('import of the user guide example (plan by eTeks, CC BY; models replaced by boxes)', () => {
    let result;
    beforeAll(async () => {
        result = await importSh3d(homeWithBoxes(userGuideXml));
    });

    it('imports an older file (no levels, no ids) into one level with derived ids', async () => {
        const r = result.report;
        expect(r.homeVersion).toBe(5300);
        expect(r.counts.levels).toBe(1);
        expect(r.counts.walls).toBe(19);
        expect(r.counts.rooms).toBe(4);
        expect(r.counts.skipped).toBe(0);
        expect(r.counts.pieces).toBeGreaterThan(70);
        expect(r.counts.openingsCut).toBeGreaterThan(5);
        expect(r.idsGenerated.piece).toBeGreaterThan(70);
        const gltf = await loadGlb(result.glb);
        const ids = [];
        gltf.scene.traverse(o => {
            for (const p of o.userData.pieces || []) ids.push(p.id);
        });
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('stays within the draw call budget', () => {
        expect(result.report.stats.drawCalls).toBeLessThanOrEqual(200);
    });
});

describe('camera', () => {
    it('looks into a room from above at a slant, at a point inside it, also an L-shaped one', () => {
        const square = [[10, 10], [14, 10], [14, 13], [10, 13]];
        const v = roomView(square, 2.62, 1.5);
        expect(v.target).toEqual([12, 3.02, 11.5]);
        expect(v.fov).toBe(ROOM_FOV);
        const d = v.position.map((x, i) => x - v.target[i]);
        const el = (Math.asin(d[1] / Math.hypot(...d)) * 180) / Math.PI;
        expect(el).toBeGreaterThan(45);
        expect(el).toBeLessThan(75);
        // closer than the storey view of the same plan
        const storey = storeyView({min: [10, 2.62, 10], max: [14, 5, 13]}, 2.62, 1.5);
        expect(Math.hypot(...d)).toBeLessThan(Math.hypot(...storey.position.map((x, i) => x - storey.target[i])) * 1.5);
        // an L whose centroid lies in the notch: the point moves into the room
        const ell = [[0, 0], [6, 0], [6, 1], [1, 1], [1, 6], [0, 6]];
        const [x, z] = roomCentre(ell);
        expect((x >= 0 && x <= 6 && z >= 0 && z <= 1) || (x >= 0 && x <= 1 && z >= 0 && z <= 6)).toBe(true);
    });

    const box = {min: [0, 0, 0], max: [6, 5, 4]};

    it('frames the house at an angle and a storey from above', () => {
        const h = houseView(box, 1.5);
        expect(h.fov).toBe(HOUSE_FOV);
        expect(h.target).toEqual([3, 2.5, 2]);
        expect(h.position[1]).toBeGreaterThan(h.target[1]);
        const s = storeyView(box, 0, 1.5);
        expect(s.fov).toBe(STOREY_FOV);
        expect(s.target[1]).toBe(0);
        const d = [s.position[0] - s.target[0], s.position[1] - s.target[1], s.position[2] - s.target[2]];
        expect(Math.asin(d[1] / Math.hypot(...d)) * 180 / Math.PI).toBeCloseTo(78, 0);
    });

    describe('with a garden around the building', () => {
        const dist = v => Math.hypot(...v.position.map((x, i) => x - v.target[i]));
        /** Where a point is in the picture: −1…1 across and up. */
        const seen = (v, p, aspect) => {
            const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
            const unit = a => a.map(x => x / Math.hypot(...a)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
            const f = unit(sub(v.target, v.position)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f), d = sub(p, v.position);
            const t = Math.tan((v.fov * Math.PI) / 360) * dot(d, f);
            return [dot(d, r) / t / aspect, dot(d, u) / t];
        };
        const terrace = {min: [0, 0, 0], max: [6, 5, 6]}; // 2 m in front of the house
        const corners = [[0, 0, 0], [6, 0, 0], [0, 0, 6], [6, 0, 6]];

        it.each([0.5, 1, 1.8])('shows a terrace, turning about the same point (aspect %s)', aspect => {
            for (const [view, alone] of [[houseView(box, aspect, terrace), houseView(box, aspect)], [storeyView(box, 0, aspect, terrace), storeyView(box, 0, aspect)]]) {
                expect(view.target).toEqual(alone.target);
                for (const p of corners) for (const at of seen(view, p, aspect)) expect(Math.abs(at)).toBeLessThan(1);
            }
            // without the terrace it is cut off where the view is narrow
            if (aspect === 0.5) expect(Math.max(...corners.flatMap(p => seen(houseView(box, aspect), p, aspect).map(Math.abs)))).toBeGreaterThan(1);
        });

        it('keeps the house large on a large plot, and does not come closer without anything around it', () => {
            for (const aspect of [0.5, 1, 1.8]) {
                const plot = m => ({min: [-m, 0, -m], max: [6 + m, 9, 4 + m]});
                expect(houseView(box, aspect, plot(200))).toEqual(houseView(box, aspect, plot(10)));
                expect(dist(houseView(box, aspect, plot(200))) / dist(houseView(box, aspect))).toBeLessThan(1.401);
                expect(dist(storeyView(box, 0, aspect, plot(200))) / dist(storeyView(box, 0, aspect))).toBeLessThan(1.251);
                expect(houseView(box, aspect, box)).toEqual(houseView(box, aspect));
                expect(storeyView(box, 0, aspect, box)).toEqual(storeyView(box, 0, aspect));
            }
        });
    });

    it('fits wider when the view is narrow', () => {
        expect(fitDistance(5, 35, 0.5)).toBeGreaterThan(fitDistance(5, 35, 2));
    });

    it('swings between views and ends exactly on them', () => {
        const a = houseView(box, 1), b = storeyView(box, 0, 1);
        const at0 = interpolateView(a, b, 0), at1 = interpolateView(a, b, 1);
        at0.position.forEach((v, i) => expect(v).toBeCloseTo(a.position[i], 6));
        at1.position.forEach((v, i) => expect(v).toBeCloseTo(b.position[i], 6));
        expect(interpolateView(a, b, 0.5).fov).toBeCloseTo((HOUSE_FOV + STOREY_FOV) / 2);
    });

    it('accepts only well-formed saved views', () => {
        expect(validView({position: [1, 2, 3], target: [0, 0, 0], fov: 40})).toEqual({position: [1, 2, 3], target: [0, 0, 0], fov: 40});
        expect(validView({position: [1, 2, 3], target: [0, 0, 0], fov: 500}).fov).toBe(HOUSE_FOV);
        expect(validView({position: [1, 2], target: [0, 0, 0]})).toBeNull();
        expect(validView('x')).toBeNull();
    });

    it('groups levels of equal elevation into one storey and leaves out hidden ones', () => {
        const home = parseHomeXml(syntheticHomeXml());
        const storeys = groupStoreys(home.levels.map(l => ({...l, elevation: l.elevation / 100})));
        expect(storeys).toEqual([
            {id: 'ground', name: 'Ground floor / Garden', elevation: 0, levels: ['ground', 'garden']},
            {id: 'upper', name: 'Upper floor', elevation: 2.62, levels: ['upper']},
        ]);
    });
});

describe('element settings', () => {
    it('is called SourHouse 3D, under its old tag', () => {
        const cls = customElements.get('feezal-element-basic-house-3d');
        expect(cls.feezal.palette).toMatchObject({name: 'SourHouse 3D', category: 'Basic'});
        expect(cls.feezal.description).toContain('any other GLB');
    });

    it('uses the attribute, else the device setting, else low', () => {
        expect(resolveQuality('high')).toBe('high');
        expect(resolveQuality('device')).toBe('low');
        setDeviceQuality('medium');
        expect(deviceQuality()).toBe('medium');
        expect(resolveQuality('device')).toBe('medium');
        setDeviceQuality(null);
        expect(deviceQuality()).toBeNull();
    });

    it('reads saved views leniently', () => {
        expect(parseCameras('')).toEqual({});
        expect(parseCameras('nope')).toEqual({});
        expect(parseCameras('[1]')).toEqual({});
        expect(parseCameras('{"house":{"fov":30}}')).toEqual({house: {fov: 30}});
    });
});
