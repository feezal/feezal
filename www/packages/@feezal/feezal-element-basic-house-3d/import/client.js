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
