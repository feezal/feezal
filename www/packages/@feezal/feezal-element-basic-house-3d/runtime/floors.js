// What a room's floor is made of in the "natural" look, without three.js: the 3D view and the 2D floor plan both
// read it. A house file may say how a floor was drawn (`floor`, from SourHouse3D); where it does not, the kind is
// guessed from the room's name (German and English); a room nobody named is taken for an ordinary indoor room.

/**
 * The floor kinds. `tones` are the covering's colours (sRGB) from light to dark and `tone` the one it has when none
 * is chosen; `size` is the edge length in metres of one repeat of its pattern (see natural.js); `label` is what the
 * inspector calls it.
 */
export const FLOOR_KINDS = Object.freeze({
    wood: {label: 'Wood, narrow planks', tones: {light: '#dcc29c', medium: '#c8a57c', dark: '#94704e'}, tone: 'medium', size: [2.4, 1.2]},
    planks: {label: 'Wood, wide planks', tones: {light: '#d2bb9c', medium: '#ad8e6a', dark: '#86694f'}, tone: 'medium', size: [3.6, 1.2]},
    tile: {label: 'Tiles, square', tones: {light: '#e6e3dc', medium: '#d3cec4', dark: '#8f8b85'}, tone: 'medium', size: [0.9, 0.9]},
    stone: {label: 'Stone tiles, square', tones: {light: '#d2cbbf', medium: '#b9b0a2', dark: '#857e74'}, tone: 'medium', size: [1, 1]},
    concrete: {label: 'Concrete, screed', tones: {light: '#c9c6c0', medium: '#b3b0aa', dark: '#85827d'}, tone: 'medium', size: [2, 2]},
    paving: {label: 'Paving', tones: {light: '#cdc5b9', medium: '#b7ada0', dark: '#888076'}, tone: 'medium', size: [1.2, 1.2]},
    grass: {label: 'Lawn', tones: {light: '#a9c080', medium: '#93ad6e', dark: '#6f8c54'}, tone: 'medium', size: [2.5, 2.5]},
    gravel: {label: 'Gravel', tones: {light: '#cfc8bb', medium: '#aaa297', dark: '#7d776e'}, tone: 'medium', size: [1.2, 1.2]},
    soil: {label: 'Soil', tones: {light: '#8a7058', medium: '#6b5340', dark: '#4a3a2d'}, tone: 'medium', size: [2, 2]},
    water: {label: 'Water', tones: {light: '#86b3b5', medium: '#5b8f96', dark: '#3a6670'}, tone: 'medium', size: [3, 3]},
    carpet: {label: 'Carpet', tones: {light: '#d5cfc6', medium: '#a9a49c', dark: '#6b6a6c'}, tone: 'medium', size: [0.6, 0.6]},
    plain: {label: 'Plain colour', tones: {light: '#e2ded6', medium: '#c4bfb6', dark: '#8b8780'}, tone: 'medium', size: [1, 1]},
});

/** The kinds the guess gives to rooms under the open sky. */
const OUTDOOR = new Set(['grass', 'paving']);

export const FLOOR_TONES = Object.freeze(['light', 'medium', 'dark']);

/** Lower case, umlauts and accents folded (ä → a, ß → ss), so "Küche", "Kueche" and "KUCHE" read the same. */
function fold(name) {
    return String(name ?? '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// The first rule whose word is part of the name wins — so the order is part of the rules: a conservatory
// ("Wintergarten") is no garden, a bathroom ("Badezimmer") no ordinary room, a laundry ("Waschküche") is tiled like
// a kitchen, a cellar hallway is a cellar. "ue"/"ae"/"oe" spellings are listed where they differ once folded.
const RULES = [
    ['tile', ['wintergarten', 'conservatory', 'sunroom']],
    ['paving', ['terrasse', 'terrace', 'balkon', 'balcon', 'loggia', 'veranda', 'patio', 'porch', 'vordach', 'carport', 'stellplatz',
        'einfahrt', 'driveway', 'zufahrt', 'courtyard', 'innenhof', 'hof', 'pflaster', 'deck']],
    ['grass', ['garten', 'garden', 'rasen', 'lawn', 'wiese', 'meadow', 'yard', 'beet', 'grundstuck', 'grundstueck']],
    ['concrete', ['keller', 'cellar', 'basement', 'garage', 'hobby', 'werkstatt', 'workshop', 'server', 'technik', 'heizung', 'boiler',
        'plant room', 'hausanschluss', 'lager', 'storage', 'tank']],
    ['tile', ['bad', 'bath', 'dusch', 'shower', 'wc', 'toilet', 'lavatory', 'restroom', 'sauna', 'wellness',
        'kuche', 'kueche', 'kitchen', 'kochen', 'speis', 'pantry', 'vorrat',
        'wasch', 'laundry', 'utility', 'hauswirtschaft', 'hwr',
        'flur', 'diele', 'eingang', 'windfang', 'garderobe', 'korridor', 'corridor', 'hall', 'entrance', 'entry', 'foyer', 'lobby', 'vestibul',
        'treppe', 'stair', 'stiege']],
    ['wood', ['wohn', 'living', 'lounge', 'schlaf', 'bedroom', 'kind', 'child', 'kid', 'nursery', 'gast', 'guest', 'buro', 'buero', 'office',
        'arbeit', 'study', 'ess', 'dining', 'zimmer', 'room', 'studio', 'galerie', 'gallery', 'ankleide', 'dressing', 'dach', 'attic', 'loft']],
];

/**
 * The floor kind a room's name speaks of: 'wood' | 'tile' | 'concrete' | 'grass' | 'paving'. Unnamed rooms and names
 * no rule knows (a child's first name on a nursery door) are wood.
 */
export function floorKind(name) {
    const n = fold(name);
    if (n) {
        for (const [kind, words] of RULES) if (words.some(w => n.includes(w))) return kind;
    }
    return 'wood';
}

/** "#rgb" / "#rrggbb" → "#rrggbb" in lower case, or null for anything else. */
function hex(c) {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c ?? '').trim());
    if (!m) return null;
    const h = m[1].length === 3 ? [...m[1]].map(x => x + x).join('') : m[1];
    return `#${h.toLowerCase()}`;
}

/**
 * A floor choice as it is stored: "<kind>" or "<kind>:<tone>", the tone one of light / medium / dark or a colour
 * ("#rrggbb"); "auto" (or nothing) leaves the kind to the guess and may still carry a tone ("auto:dark").
 * Returns {kind: a FLOOR_KINDS key | null, tone: 'light' | 'medium' | 'dark' | '#rrggbb' | null}; a kind or tone this
 * version does not know reads as not chosen, so a page saved by a newer version still shows.
 */
export function parseChoice(value) {
    const [k, ...rest] = String(value ?? '').trim().split(':');
    const t = rest.join(':').trim().toLowerCase();
    const kind = Object.hasOwn(FLOOR_KINDS, k.trim().toLowerCase()) ? k.trim().toLowerCase() : null;
    const tone = FLOOR_TONES.includes(t) ? t : hex(t);
    return {kind, tone};
}

/** A choice back into its stored form ("" when nothing is chosen). */
export function formatChoice({kind, tone} = {}) {
    if (!kind && !tone) return '';
    return `${kind || 'auto'}${tone ? `:${tone}` : ''}`;
}

/**
 * The element's `floors` attribute: {"storeys": {"<storey id>": "<choice>"}, "rooms": {"<room id>": "<choice>"}} as
 * JSON (or the object itself). Anything else reads as no choices; entries that choose nothing are dropped.
 */
export function parseFloors(value) {
    let o = value;
    if (typeof value === 'string') {
        try {
            o = value.trim() ? JSON.parse(value) : null;
        } catch {
            o = null;
        }
    }
    const read = map => {
        const out = {};
        if (map && typeof map === 'object' && !Array.isArray(map)) {
            for (const [id, v] of Object.entries(map)) {
                const s = typeof v === 'string' ? formatChoice(parseChoice(v)) : '';
                if (s) out[id] = s;
            }
        }
        return out;
    };
    return {storeys: read(o?.storeys), rooms: read(o?.rooms)};
}

/** The stored form of parseFloors' result: compact JSON, "" when nothing is chosen. */
export function formatFloors(floors) {
    const f = parseFloors(floors);
    const out = {};
    if (Object.keys(f.storeys).length) out.storeys = f.storeys;
    if (Object.keys(f.rooms).length) out.rooms = f.rooms;
    return Object.keys(out).length ? JSON.stringify(out) : '';
}

/**
 * A room's floor in the natural look: {kind, color (sRGB "#rrggbb"), chosen}. The room's own choice wins over its
 * storey's, kind and tone each on their own (a room that only chooses "auto:light" keeps the storey's kind). A
 * storey's choice is for its rooms indoors: a room whose name says lawn or paving keeps that unless it chooses. What nobody chose is taken from the house file —
 * the floor as it was drawn (`floor`), else a colour painted on the room's floor in the plan (`floorColor`), the name of
 * its texture (`floorTexture`) — and last from the room's name.
 *
 * A drawn floor that keeps its kind also has `laid`: {angle, size?, pattern?} (see laying.js). A drawn kind this version
 * does not know is its plain colour.
 *
 * @param {object} room  the room's extras ({id, name, floor?, outdoor?, floorColor?, floorTexture?})
 * @param {object} [floors]  parseFloors' result
 * @param {string} [storeyId]  the id of the room's storey
 */
export function roomFloor(room, floors = null, storeyId = null) {
    const own = parseChoice(floors?.rooms?.[room?.id]);
    const storey = parseChoice(storeyId == null ? '' : floors?.storeys?.[storeyId]);
    const fromTexture = room?.floorTexture ? textureKind(room.floorTexture) : null;
    // a room's name falls back to its id in the bindings' index: that is not a name
    const named = room?.name && room.name !== room.id ? room.name : '';
    const drawn = room?.floor && typeof room.floor === 'object' ? room.floor : null;
    const guess = drawn ? (Object.hasOwn(FLOOR_KINDS, drawn.kind ?? '') ? drawn.kind : 'plain') : fromTexture || floorKind(named);
    // a storey's floor is for its rooms indoors: the garden and the terrace drawn on it keep theirs
    const outdoors = typeof room?.outdoor === 'boolean' ? room.outdoor : OUTDOOR.has(guess);
    const kind = own.kind || (!outdoors && storey.kind) || guess;
    const tone = own.tone || (!outdoors && storey.tone) || null;
    const k = FLOOR_KINDS[kind];
    // another kind chosen for a drawn floor does not keep the old one's colour (tiles in the brown of the parquet)
    const file = drawn ? kind === guess && (hex(drawn.color) || hex(room.floorColor)) : hex(room?.floorColor);
    const color = tone ? k.tones[tone] || tone : file || k.tones[k.tone];
    const angle = Number.isFinite(drawn?.angle) ? drawn.angle : 0;
    return {
        kind, color, chosen: !!(own.kind || tone || (!outdoors && storey.kind)),
        ...(drawn && kind === guess ? {laid: {angle, size: drawn.size, pattern: drawn.pattern}} : {}),
    };
}

const TEXTURE_RULES = [
    ['grass', ['grass', 'gras', 'lawn', 'rasen', 'herbe', 'pelouse']],
    ['wood', ['wood', 'holz', 'parquet', 'parkett', 'laminat', 'plank', 'diele', 'oak', 'eiche', 'pine', 'bois', 'bamboo', 'floorboard']],
    ['paving', ['paving', 'pflaster', 'cobble', 'pave', 'gravel', 'kies', 'slab', 'flagstone', 'brick', 'asphalt']],
    ['concrete', ['concrete', 'beton', 'cement', 'zement', 'estrich', 'screed']],
    ['tile', ['tile', 'fliese', 'carrelage', 'marble', 'marmor', 'ceramic', 'keramik', 'mosaic', 'mosaik', 'stone', 'stein', 'granit', 'slate']],
];

/** The floor kind a texture's name speaks of ("Parquet", "Small red tiles"), or null. */
export function textureKind(name) {
    const n = fold(name);
    if (!n) return null;
    for (const [kind, words] of TEXTURE_RULES) if (words.some(w => n.includes(w))) return kind;
    return null;
}
