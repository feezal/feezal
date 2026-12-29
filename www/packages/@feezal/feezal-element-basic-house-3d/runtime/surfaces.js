// Where a room really has a floor. Its polygon says how far the room reaches; the rings in `holes` are not part of it
// (an island of walls, a room around another), and a stair well is cut only out of the file's own floor mesh. What the
// view builds from the polygons — natural floors, tints, pools of light — takes its triangles from here.
import {Matrix4, ShapeUtils, Triangle, Vector2, Vector3} from 'three';
import {KIND} from '../format.js';
import {pointInPolygon} from '../bindings.js';

/** A ring without its first point repeated at the end. */
const open = ring => {
    const n = ring.length, a = ring[0], b = ring[n - 1];
    return n > 1 && a[0] === b[0] && a[1] === b[1] ? ring.slice(0, -1) : ring;
};

/** A room's polygon without its holes: {points: [[x, z]…], tris: [[i, j, k]…]}. */
export function roomTriangles({polygon, holes}) {
    const rings = [polygon, ...(holes || []).filter(h => h?.length >= 3)].map(open);
    const [contour, ...cut] = rings.map(r => r.map(p => new Vector2(p[0], p[1])));
    return {points: rings.flat(), tris: ShapeUtils.triangulateShape(contour, cut)};
}

/** The area of a room's polygon without its holes. */
function roomArea({polygon, holes}) {
    const ring = r => Math.abs(r.reduce((s, p, i) => {
        const q = r[(i + 1) % r.length];
        return s + p[0] * q[1] - q[0] * p[1];
    }, 0)) / 2;
    return ring(polygon) - (holes || []).reduce((s, h) => s + ring(h), 0);
}

/** The triangles of a level's own floors that look up: {position: nine numbers each, in the level's frame, color: three each | null}. */
export const floorTriangles = levelNode => trianglesOf(levelNode, KIND.floors, up => up > 0.9);

/**
 * The slopes over the rooms of a level: room id → {position, color} (as floorTriangles), the triangles of its ceilings that
 * are neither flat nor upright, all looking down into the room.
 */
export function roomSlopes(rooms, levelNode) {
    const {position, color} = trianglesOf(levelNode, KIND.ceilings, up => Math.abs(up) > 0.1 && Math.abs(up) < 0.95);
    const out = new Map();
    for (let i = 0; i < position.length; i += 9) {
        const t = [0, 3, 6].map(k => position.slice(i + k, i + k + 3));
        const c = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3];
        const room = rooms.find(r => !r.outdoor && r.polygon?.length >= 3 && pointInPolygon(c, r.polygon, r.holes));
        if (!room) continue;
        const up = (t[1][2] - t[0][2]) * (t[2][0] - t[0][0]) - (t[1][0] - t[0][0]) * (t[2][2] - t[0][2]);
        if (!out.has(room.id)) out.set(room.id, {position: [], color: color ? [] : null});
        const s = out.get(room.id);
        s.position.push(...(up > 0 ? [t[0], t[2], t[1]] : t).flat());
        s.color?.push(...color.slice(i / 3, i / 3 + 3));
    }
    return out;
}

/** The distance from a point [x, y, z] to the nearest of some triangles (nine numbers each); Infinity without any. */
export function trianglesDistance(position, [x, y, z]) {
    const p = new Vector3(x, y, z), q = new Vector3(), t = new Triangle();
    let d = Infinity;
    for (let i = 0; i + 8 < position.length; i += 9) {
        t.a.fromArray(position, i);
        t.b.fromArray(position, i + 3);
        t.c.fromArray(position, i + 6);
        d = Math.min(d, t.closestPointToPoint(p, q).distanceTo(p));
    }
    return d;
}

/** The triangles of a level's meshes of one kind whose normal's vertical share (`up`, −1..1) is `wanted`. */
function trianglesOf(levelNode, kind, wanted) {
    const position = [], color = [];
    const v = [new Vector3(), new Vector3(), new Vector3()];
    const m = new Matrix4();
    let coloured = false;
    for (const node of levelNode.children) {
        if (node.userData?.kind !== kind) continue;
        node.traverse(o => {
            const pos = o.isMesh && o.geometry.attributes.position;
            if (!pos) return;
            m.identity();
            for (let p = o; p && p !== levelNode; p = p.parent) {
                p.updateMatrix();
                m.premultiply(p.matrix);
            }
            const {index, attributes: {color: col}} = o.geometry;
            coloured ||= !!col;
            const n = index ? index.count : pos.count;
            for (let i = 0; i + 2 < n; i += 3) {
                const at = [0, 1, 2].map(k => (index ? index.getX(i + k) : i + k));
                at.forEach((a, k) => v[k].fromBufferAttribute(pos, a).applyMatrix4(m));
                const e = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0]));
                if (!(e.lengthSq() > 0) || !wanted(e.y / e.length())) continue;
                position.push(...v.flatMap(p => p.toArray()));
                color.push(...(col ? [col.getX(at[0]), col.getY(at[0]), col.getZ(at[0])] : [1, 1, 1]));
            }
        });
    }
    return {position, color: coloured ? color : null};
}

/** The distance of a point to a ring. */
function ringDistance(ring, x, z) {
    let best = Infinity;
    for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
        const dx = bx - ax, dz = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
    }
    return best;
}
/** The distance of a point to a room's edge, that of its holes included. */
export const edgeDistance = ({polygon, holes}, x, z) => Math.min(...[polygon, ...(holes || [])].map(r => ringDistance(r, x, z)));

const MISSING = 0.05; // m²: a floor smaller than its polygon by less than this is not cut
const SILL = 0.6; // m: how far from its room a threshold may lie

/**
 * The floors of a level's rooms as its floor mesh has them: Map room id → {cut, sill}. `cut`: the triangles (nine numbers
 * each) of a floor that is smaller than the room's polygon — a stair well is cut out of it; null where the polygon is the
 * floor. `sill`: triangles of the mesh outside every room (the floor in a doorway), given to the nearest room, one of
 * the same colour (`colourOf(room)`, linear) before another.
 */
export function roomSurfaces(rooms, {position, color}, colourOf = null) {
    const list = rooms.filter(r => r.polygon?.length >= 3).map(room => ({room, area: 0, inside: [], sill: []}));
    for (let i = 0; i < position.length; i += 9) {
        const t = position.slice(i, i + 9);
        const x = (t[0] + t[3] + t[6]) / 3, y = (t[1] + t[4] + t[7]) / 3, z = (t[2] + t[5] + t[8]) / 3;
        const level = list.filter(e => Math.abs((e.room.floorElevation ?? 0) - y) < 0.02);
        const own = level.filter(e => pointInPolygon([x, z], e.room.polygon, e.room.holes));
        const area = Math.abs((t[3] - t[0]) * (t[8] - t[2]) - (t[6] - t[0]) * (t[5] - t[2])) / 2;
        for (const e of own) {
            e.area += area;
            e.inside.push(...t);
        }
        if (own.length) continue;
        const c = color && color.slice(i / 3, i / 3 + 3);
        let best = null, least = SILL;
        for (const e of level) {
            const like = c && colourOf ? colourOf(e.room) : null;
            const other = like && like.some((v, k) => Math.abs(v - c[k]) > 0.02) ? SILL / 2 : 0;
            const d = edgeDistance(e.room, x, z) + other;
            if (d < least) [best, least] = [e, d];
        }
        best?.sill.push(...t);
    }
    return new Map(list.map(({room, area, inside, sill}) => [room.id, {cut: area > 0 && area < roomArea(room) - MISSING ? inside : null, sill: sill.length ? sill : null}]));
}

/**
 * The rooms of a level node: [{room: its extras, drawn}]. `drawn`: an area of the garden that has a name is a room and,
 * under the same id, a piece with a surface of its own (`zone`) — a lawn, a deck, a pond. It needs no floor.
 */
export function levelRooms(levelNode) {
    const extras = levelNode.children.map(c => c.userData || {});
    const zones = new Set(extras.flatMap(u => (Array.isArray(u.pieces) ? u.pieces : [])).filter(p => p?.zone).map(p => p.id));
    return extras.filter(u => u.kind === KIND.room).map(room => ({room, drawn: zones.has(room.id)}));
}
