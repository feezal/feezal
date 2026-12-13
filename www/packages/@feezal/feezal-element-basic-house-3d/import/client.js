// Run the import in a Web Worker. Editor only: loaded on demand by the inspector.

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

/**
 * Import a .sh3d in a worker and store the GLB in the site's assets.
 * @returns {Promise<{src: string, report: object}>}  `src` is the asset URL for the element
 */
export async function importAndStore(file, {site = 'default', fetchFn = globalThis.fetch} = {}, onProgress = () => {}) {
    const {glb, report} = await importInWorker(file, {sourceName: file.name}, onProgress);
    const path = assetPath(file.name);
    const res = await fetchFn(`/api/assets/${encodeURIComponent(site)}?category=site&path=${encodeURIComponent(path)}`, {
        method: 'POST', headers: {'Content-Type': 'model/gltf-binary'}, body: glb,
    });
    if (!res.ok) throw new Error(`Saving the model failed (HTTP ${res.status}${res.status === 413 ? ': larger than the server or its proxy accepts' : ''}).`);
    return {src: `/assets/${site}/${path}`, report};
}
