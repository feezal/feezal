// Run the import in a Web Worker. Editor only: loaded on demand by the inspector.
import {glbJson, readPlan} from '../runtime/plan.js';

/**
 * What the editor says when a Sweet Home 3D file is chosen: {before, link: {text, url}, after}, or null for any other
 * file. The direct import is on its way out; SourHouse3D opens the same files.
 */
export function importNote(fileName) {
    if (!/\.sh3d$/i.test(String(fileName || ''))) return null;
    return {
        before: 'The direct import of Sweet Home 3D files (.sh3d) will go away with the next major version of feezal. ',
        link: {text: 'SourHouse3D', url: 'https://github.com/feezal/SourHouse3D'},
        after: ' opens these files as well: export the house there as "3D house for feezal" and import that file here. Houses already imported stay as they are.',
    };
}

/**
 * @param {File|Blob|ArrayBuffer} file  the .sh3d
 * @param {object} options  passed to importSh3d (budget, outdoor, sourceName)
 * @param {(p: {phase, done, total}) => void} [onProgress]
 * @returns {Promise<{glb: Uint8Array, report: object}>}
 */
export async function importInWorker(file, options = {}, onProgress = () => {}) {
    const bytes = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
    const worker = new Worker(new URL('./worker.js', import.meta.url), {type: 'module'});
    try {
        return await new Promise((resolve, reject) => {
            worker.onmessage = ({data}) => {
                if (data.type === 'progress') onProgress(data);
                else if (data.type === 'done') resolve({glb: new Uint8Array(data.glb), report: data.report});
                else if (data.type === 'error') reject(new Error(data.message));
            };
            worker.onerror = e => reject(new Error(e.message || 'The import failed.'));
            worker.postMessage({bytes, options}, [bytes]);
        });
    } finally {
        worker.terminate();
    }
}

/** A file name for the stored model: `house-3d/<name>-<stamp>.glb`. */
export function assetPath(fileName, now = Date.now()) {
    const base = String(fileName || '').replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'house';
    return `house-3d/${base}-${now.toString(36)}.glb`;
}

/** Is this the start of a GLB file ("glTF")? */
const isGlb = bytes => bytes.length > 4 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46;

/**
 * A house that is one already: a GLB in the house format, as SourHouse3D exports it. Nothing is converted; the report
 * is read from the file, in the form the importer's has. Throws on a GLB that is no house.
 */
export function readHouseGlb(glb) {
    const plan = readPlan(glb);
    if (!plan) throw new Error('This GLB is not a house: it has no storeys and rooms. A plain model can be chosen under "src" instead.');
    const json = glbJson(glb);
    const primitives = (json.nodes || []).flatMap(n => (n.mesh == null ? [] : json.meshes[n.mesh].primitives));
    const count = p => json.accessors[p.indices ?? p.attributes.POSITION].count / 3;
    const pieces = plan.levels.flatMap(l => l.pieces);
    const kind = k => pieces.filter(p => p.kind === k).length;
    return {
        source: 'house', app: plan.house.source?.app || '', problems: [],
        counts: {
            levels: plan.levels.length, rooms: plan.levels.reduce((n, l) => n + l.rooms.length, 0), pieces: pieces.length,
            doors: kind('door'), windows: kind('window'), lights: kind('light'),
        },
        stats: {triangles: primitives.reduce((n, p) => n + count(p), 0), drawCalls: primitives.length, bytes: glb.byteLength},
        plan: plan.levels.map(({id, name, elevation, rooms, pieces: list}) => ({id, name, elevation, rooms, pieces: list})),
    };
}

/**
 * Import a house and store its GLB in the site's assets: a .sh3d is converted in a worker, a GLB that is a house
 * already (told by its content, not its name) is stored as it is.
 * @returns {Promise<{src: string, report: object}>}  `src` is the asset URL for the element
 */
export async function importAndStore(file, {site = 'default', fetchFn = globalThis.fetch} = {}, onProgress = () => {}) {
    const ready = isGlb(new Uint8Array(await file.slice(0, 8).arrayBuffer())) ? new Uint8Array(await file.arrayBuffer()) : null;
    const {glb, report} = ready ? {glb: ready, report: readHouseGlb(ready)} : await importInWorker(file, {sourceName: file.name}, onProgress);
    const path = assetPath(file.name);
    const res = await fetchFn(`/api/assets/${encodeURIComponent(site)}?category=site&path=${encodeURIComponent(path)}`, {
        method: 'POST', headers: {'Content-Type': 'model/gltf-binary'}, body: glb,
    });
    if (!res.ok) throw new Error(`Saving the model failed (HTTP ${res.status}${res.status === 413 ? ': larger than the server or its proxy accepts' : ''}).`);
    return {src: `/assets/${site}/${path}`, report};
}
