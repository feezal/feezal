/**
 * feezal-element-basic-house-3d — the import follows Sweet Home 3D 7.5 where a plan does more than stand pieces
 * upright on flat storeys. One small hand-written house per subject (test/fixtures/house-3d/homes.js), imported and
 * read back with three.js; expected positions are worked out here, in metres.
 */
import {describe, it, expect, beforeAll} from 'vitest';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {Vector3} from 'three';
import {importSh3d} from '../packages/@feezal/feezal-element-basic-house-3d/import/import.js';
import {tiltedHome, TILT, shelfHome, gableHome, GABLE} from './fixtures/house-3d/homes.js';

async function importHome(bytes) {
    const {glb, report} = await importSh3d(bytes);
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const buf = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
    const {scene} = await new Promise((resolve, reject) => loader.parse(buf, '', resolve, reject));
    scene.updateMatrixWorld(true);
    return {scene, report};
}

/** The node of a kind on a level. */
function nodeOf(scene, level, kind) {
    let lv = null, hit = null;
    scene.traverse(o => {
        if (o.userData.kind === 'level' && o.userData.id === level) lv = o;
    });
    lv.traverse(o => {
        if (!hit && o.userData.kind === kind) hit = o;
    });
    return hit;
}

/** The first mesh below a node, as world vertices [[x, y, z], …] and triangles of them. */
function meshOf(node) {
    let mesh = null;
    node.traverse(o => {
        if (!mesh && o.isMesh) mesh = o;
    });
    if (!mesh) return {vertices: [], triangles: []};
    const pos = mesh.geometry.attributes.position, idx = mesh.geometry.index;
    const vertices = Array.from({length: pos.count}, (_, i) => new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).toArray());
    const triangles = [];
    for (let i = 0; i < idx.count; i += 3) triangles.push([0, 1, 2].map(k => vertices[idx.getX(i + k)]));
    return {vertices, triangles};
}

/** The vertices of one furniture piece. */
function piece(scene, level, id) {
    const node = nodeOf(scene, level, 'furniture');
    const p = node.userData.pieces.find(x => x.id === id);
    const [first, count] = p.ranges.opaque;
    return meshOf(node).vertices.slice(first, first + count);
}

const range = (points, k) => [Math.min(...points.map(p => p[k])), Math.max(...points.map(p => p[k]))];
/** The mean height of the points at the low and at the high end of an axis. */
function ends(points, axis, height = 1) {
    const [lo, hi] = range(points, axis);
    const mean = at => {
        const near = points.filter(p => Math.abs(p[axis] - at) < (hi - lo) * 0.2);
        return near.reduce((s, p) => s + p[height], 0) / near.length;
    };
    return [mean(lo), mean(hi)];
}

describe('tilted pieces', () => {
    let scene;
    beforeAll(async () => {
        ({scene} = await importHome(tiltedHome()));
    });

    it('rolls a piece with its right side down, and pitches it with its front up', () => {
        const [left, right] = ends(piece(scene, 'ground', 'roll'), 0);
        expect(left - right).toBeCloseTo(TILT.width * Math.sin(TILT.roll), 1);
        const [back, front] = ends(piece(scene, 'ground', 'pitch'), 2);
        expect(front - back).toBeCloseTo(TILT.depth * Math.sin(TILT.pitch), 1);
    });

    it('pitches first and rolls after: the width stays in the plane it was drawn in', () => {
        const points = piece(scene, 'ground', 'both');
        // the edges along the width: the only pairs of corners 2 m apart
        const edges = points.flatMap(a => points.map(b => b.map((v, k) => v - a[k]))).filter(d => d[0] > 0 && Math.abs(Math.hypot(...d) - TILT.width) < 0.005);
        expect(edges.length).toBeGreaterThan(0);
        for (const [x, y, z] of edges) {
            expect(x).toBeCloseTo(TILT.width * Math.cos(TILT.roll), 2);
            expect(y).toBeCloseTo(-TILT.width * Math.sin(TILT.roll), 2);
            expect(z).toBeCloseTo(0, 2);
        }
    });

    it('centres and stands a tilted piece by its own turned vertices, not by its box', () => {
        const at = {roll: [2, 3], both: [8, 3], wedge: [11, 3], 'wedge-mirrored': [14, 3], 'wedge-turned': [17, 3]};
        for (const [id, [x, z]] of Object.entries(at)) {
            const points = piece(scene, 'ground', id);
            expect(range(points, 1)[0], `${id} stands on its elevation`).toBeCloseTo(TILT.bottom, 2);
            if (id === 'wedge-turned') continue; // centred before it is turned on the plan: see below
            expect((range(points, 0)[0] + range(points, 0)[1]) / 2, `${id} x`).toBeCloseTo(x, 2);
            expect((range(points, 2)[0] + range(points, 2)[1]) / 2, `${id} z`).toBeCloseTo(z, 2);
        }
        // turned back by its angle, the piece is centred as well
        const [cos, sin] = [Math.cos(1.2), Math.sin(1.2)];
        const back = piece(scene, 'ground', 'wedge-turned').map(([x, , z]) => [(x - 17) * cos + (z - 3) * sin, (z - 3) * cos - (x - 17) * sin]);
        for (const k of [0, 1]) expect(range(back, k)[0] + range(back, k)[1]).toBeCloseTo(0, 1);
    });
});

describe('shelf units', () => {
    it('are furniture like any other piece, alone and in a group', async () => {
        const {scene, report} = await importHome(shelfHome());
        const pieces = nodeOf(scene, 'ground', 'furniture').userData.pieces;
        expect(pieces.map(p => p.id).sort()).toEqual(['shelf', 'shelf-grouped', 'vase']);
        expect(pieces.find(p => p.id === 'shelf')).toMatchObject({kind: 'furniture', name: 'Shelf', room: 'room-inside', size: [0.8, 1.8, 0.3]});
        expect(pieces.find(p => p.id === 'shelf-grouped').group).toBe('Wall');
        expect(range(piece(scene, 'ground', 'shelf'), 1)[1]).toBeCloseTo(1.8, 2);
        expect(report.counts.pieces).toBe(3);
    });
});

/** The height (world y) at a plan point of the triangles that cover it, seen from above. */
function heightsAt(triangles, x, z) {
    const out = [];
    for (const [a, b, c] of triangles) {
        const den = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if (Math.abs(den) < 1e-9) continue;
        const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / den;
        const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / den;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) out.push(u * a[1] + v * b[1] + (1 - u - v) * c[1]);
    }
    return out;
}

describe('ceilings under the roof', () => {
    const {attic, knee, ridge} = GABLE;
    const ceiling = async (id, level = 'attic') => {
        const {scene} = await importHome(gableHome(id));
        return {...meshOf(nodeOf(scene, level, 'ceilings')), room: nodeOf(scene, level, 'room').userData};
    };

    it('follow the gable and the low walls, whatever point the room starts with', async () => {
        for (const id of ['room-ridge', 'room-ridge-turned']) {
            const {triangles, room} = await ceiling(id);
            expect(triangles, id).toHaveLength(4);
            // along the ridge, on the low walls, and half way down each slope
            for (const x of [1, 4, 7]) {
                for (const [z, h] of [[3, ridge], [0.11, knee], [5.89, knee], [1.55, (knee + ridge) / 2], [4.45, (knee + ridge) / 2]]) {
                    for (const y of heightsAt(triangles, x + 0.01, z)) expect(y, `${id} at ${x}, ${z}`).toBeCloseTo((attic + h) / 100, 1);
                }
            }
            expect(room.ceilingHeight).toBe(ridge / 100);
        }
    });

    it('are flat as high as the highest wall when the room says so', async () => {
        const {vertices, room} = await ceiling('room-flat');
        for (const v of vertices) expect(v[1]).toBeCloseTo((attic + ridge) / 100, 2);
        expect(room.ceilingHeight).toBe(ridge / 100);
    });

    it('stay flat at the level\'s height below the top level', async () => {
        const {vertices, room} = await ceiling('room-below', 'ground');
        expect(vertices).toHaveLength(6);
        for (const v of vertices) expect(v[1]).toBeCloseTo(2.5, 2);
        expect(room.ceilingHeight).toBe(2.5);
    });
});
