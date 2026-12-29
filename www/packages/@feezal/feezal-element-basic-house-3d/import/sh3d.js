// Read a Sweet Home 3D file (.sh3d): a ZIP with Home.xml and numbered entries holding the models.
// Only Home.xml is used; the Java-serialized "Home" entry is ignored. Written from the file as observed and
// the published DTD, not from Sweet Home 3D's source.
import {unzipSync, strFromU8} from 'fflate';
import {XMLParser} from 'fast-xml-parser';

const ARRAY_TAGS = new Set([
    'level', 'wall', 'room', 'point', 'pieceOfFurniture', 'doorOrWindow', 'light', 'furnitureGroup',
    'lightSource', 'sash', 'material', 'texture', 'property', 'transformation', 'baseboard', 'polyline',
    'dimensionLine', 'label', 'observerCamera', 'textStyle', 'furnitureVisibleProperty', 'shelf',
    'lightSourceMaterial', 'shelfUnit',
]);

const num = (v, d = undefined) => (v === undefined || v === '' ? d : Number(v));
const bool = (v, d = false) => (v === undefined ? d : v === 'true');

/** Parse an ARGB hex string ("FF797981") into [r, g, b] in 0..1 (sRGB). */
export function argb(hex) {
    if (!hex) return undefined;
    const n = parseInt(hex, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * The alpha of an AARRGGBB colour (0…1); 1 for a colour without one. Sweet Home 3D writes a model material the
 * user made invisible as `<material name='…' color='00000000'/>` — alpha 0.
 */
export function alphaOf(hex) {
    if (!hex || String(hex).length !== 8) return 1;
    return ((parseInt(hex, 16) >>> 24) & 255) / 255;
}

/** The name of a room's floor texture ("Vertical wood eTeksScopia#vertical-wood": its name and catalogue id), or null. */
function floorTexture(room) {
    const t = [].concat(room.texture || []).find(x => x?.attribute === 'floorTexture');
    return t ? [t.name, t.catalogId].filter(Boolean).join(' ') || null : null;
}

/**
 * Open the archive lazily: list the entries, inflate Home.xml; `read(name)` inflates an entry on demand and
 * `prefetch(names)` inflates many in one pass over the zip. `release(name)` drops an inflated entry again.
 */
export function openSh3d(bytes) {
    const names = [];
    unzipSync(bytes, {filter: f => (names.push(f.name), false)});
    const cache = new Map();
    const inflate = list => {
        const set = new Set(list);
        if (!set.size) return;
        const out = unzipSync(bytes, {filter: f => set.has(f.name)});
        for (const [k, v] of Object.entries(out)) cache.set(k, v);
    };
    inflate(['Home.xml']);
    if (!cache.has('Home.xml')) {
        throw new Error('This file has no Home.xml. Save it again with Sweet Home 3D 5.3 or newer.');
    }
    const xml = strFromU8(cache.get('Home.xml'));
    cache.delete('Home.xml');
    return {
        names,
        xml,
        prefetch: list => inflate(list.filter(n => !cache.has(n))),
        read: name => {
            if (!cache.has(name)) inflate([name]);
            return cache.get(name);
        },
        release: name => cache.delete(name),
    };
}

const slug = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, '-').slice(0, 40);

/**
 * Parse Home.xml into levels, walls, rooms and a flat list of pieces (groups flattened, the group path kept).
 * Ids are Sweet Home 3D's where the file has them; files older than format 7.2 carry them only on levels and
 * walls, so rooms and pieces get a generated id from kind, level, name and the ordinal among equally named
 * ones — stable as long as pieces are not renamed or reordered, unaffected by moving them.
 */
export function parseHomeXml(xml) {
    const parser = new XMLParser({
        ignoreAttributes: false,
        attributeNamePrefix: '',
        parseAttributeValue: false,
        // the callback is asked for attributes too: only elements may become arrays
        isArray: (name, jPath, isLeaf, isAttribute) => !isAttribute && ARRAY_TAGS.has(name),
    });
    const doc = parser.parse(xml);
    const h = doc.home;
    if (!h) throw new Error('Home.xml has no <home> element.');

    const wallHeight = num(h.wallHeight, 250);
    let levels = (h.level || []).map(l => ({
        id: l.id,
        name: l.name,
        elevation: num(l.elevation, 0),
        floorThickness: num(l.floorThickness, 12),
        height: num(l.height, wallHeight),
        elevationIndex: num(l.elevationIndex, 0),
        visible: bool(l.visible, true),
        viewable: bool(l.viewable, true),
    }));
    let implicitLevel = false;
    if (levels.length === 0) {
        implicitLevel = true;
        levels = [{id: 'level-0', name: null, elevation: 0, floorThickness: 12, height: wallHeight, elevationIndex: 0, visible: true, viewable: true}];
    }
    levels.forEach((l, i) => {
        if (!l.id) l.id = `level-${i}`;
    });
    levels.sort((a, b) => a.elevation - b.elevation || a.elevationIndex - b.elevationIndex);
    const levelOf = id => levels.find(l => l.id === id) || levels[0];

    const ordinals = new Map();
    const idsGenerated = {wall: 0, room: 0, piece: 0};
    const genId = (kind, level, name) => {
        const base = `${kind}:${level.id}:${slug(name)}`;
        const n = (ordinals.get(base) || 0) + 1;
        ordinals.set(base, n);
        return `${base}:${n}`;
    };

    const walls = (h.wall || []).map((w, i) => {
        if (!w.id) idsGenerated.wall++;
        return {
            id: w.id || `wall:${i + 1}`,
            level: levelOf(w.level),
            wallAtStart: w.wallAtStart,
            wallAtEnd: w.wallAtEnd,
            xStart: num(w.xStart), yStart: num(w.yStart), xEnd: num(w.xEnd), yEnd: num(w.yEnd),
            height: num(w.height),
            heightAtEnd: num(w.heightAtEnd),
            thickness: num(w.thickness, 10),
            arcExtent: num(w.arcExtent),
        };
    });

    const rooms = (h.room || []).map(r => {
        const level = levelOf(r.level);
        if (!r.id) idsGenerated.room++;
        return {
            id: r.id || genId('room', level, r.name),
            idSource: r.id ? 'file' : 'generated',
            name: r.name ?? null,
            level,
            points: (r.point || []).map(p => [num(p.x), num(p.y)]),
            floorVisible: bool(r.floorVisible, true),
            // what was painted on the floor in the plan: a colour, or a texture (only its name is kept)
            floorColor: r.floorColor ? `#${String(r.floorColor).slice(-6).toLowerCase()}` : null,
            floorTexture: floorTexture(r),
            ceilingVisible: bool(r.ceilingVisible, true),
            ceilingFlat: bool(r.ceilingFlat, false),
        };
    });

    // pieceOfFurniture, doorOrWindow, light and shelfUnit; furnitureGroup nests them (children carry absolute coordinates).
    const pieces = [];
    const walk = (node, groupPath, inheritedLevel, groupVisible) => {
        for (const tag of ['pieceOfFurniture', 'doorOrWindow', 'light', 'shelfUnit']) {
            for (const p of node[tag] || []) {
                const level = levelOf(p.level || inheritedLevel);
                if (!p.id) idsGenerated.piece++;
                pieces.push({
                    tag,
                    id: p.id || genId('piece', level, p.name),
                    idSource: p.id ? 'file' : 'generated',
                    name: p.name ?? null,
                    catalogId: p.catalogId ?? null,
                    creator: p.creator ?? null,
                    license: p.license ?? null,
                    group: groupPath.length ? groupPath.join('/') : null,
                    level,
                    model: p.model,
                    x: num(p.x), y: num(p.y),
                    elevation: num(p.elevation, 0),
                    angle: num(p.angle, 0),
                    pitch: num(p.pitch, 0),
                    roll: num(p.roll, 0),
                    width: num(p.width), depth: num(p.depth), height: num(p.height),
                    modelRotation: p.modelRotation ? p.modelRotation.trim().split(/\s+/).map(Number) : null,
                    modelMirrored: bool(p.modelMirrored),
                    visible: groupVisible && bool(p.visible, true),
                    color: argb(p.color),
                    materials: (p.material || []).map(m => ({name: m.name, key: m.key, color: argb(m.color), alpha: alphaOf(m.color)})),
                    cutOutShape: p.cutOutShape ?? null,
                    // a door or window saved open: how its leaves are moved, and the part of the box that is in the wall
                    transformations: (p.transformation || []).map(t => ({name: t.name, matrix: String(t.matrix).trim().split(/\s+/).map(Number)}))
                        .filter(t => t.matrix.length === 12 && t.matrix.every(Number.isFinite)),
                    wallPart: {left: num(p.wallLeft, 0), top: num(p.wallTop, 0), width: num(p.wallWidth, 1), height: num(p.wallHeight, 1)},
                    sashes: (p.sash || []).map(s => ({xAxis: num(s.xAxis), yAxis: num(s.yAxis), width: num(s.width), startAngle: num(s.startAngle), endAngle: num(s.endAngle)})),
                    power: num(p.power),
                    lightSources: (p.lightSource || []).map(s => ({x: num(s.x), y: num(s.y), z: num(s.z), color: argb(s.color), diameter: num(s.diameter)})),
                    staircase: !!p.staircaseCutOutShape,
                    staircaseCutOutShape: p.staircaseCutOutShape ?? null,
                    properties: Object.fromEntries((p.property || []).map(pr => [pr.name, pr.value])),
                });
            }
        }
        for (const g of node.furnitureGroup || []) {
            walk(g, [...groupPath, g.name || 'group'], g.level || inheritedLevel, groupVisible && bool(g.visible, true));
        }
    };
    walk(h, [], undefined, true);

    const compass = h.compass ? {
        northDirection: num(h.compass.northDirection, 0),
        latitude: num(h.compass.latitude),
        longitude: num(h.compass.longitude),
        timeZone: h.compass.timeZone ?? null,
    } : null;

    const storedCameras = (h.observerCamera || []).filter(c => c.attribute === 'storedCamera').map(c => ({
        name: c.name ?? null, x: num(c.x), y: num(c.y), z: num(c.z), yaw: num(c.yaw), pitch: num(c.pitch), fieldOfView: num(c.fieldOfView),
    }));

    return {
        version: num(h.version),
        name: h.name ?? null,
        wallHeight,
        levels,
        implicitLevel,
        walls,
        rooms,
        pieces,
        compass,
        storedCameras,
        idsGenerated,
    };
}
