// The import in a Web Worker: the editor stays responsive while a house is read, simplified and written.
// Message in: {bytes: ArrayBuffer, options}; out: {type: 'progress', phase, done, total} …, then
// {type: 'done', glb: ArrayBuffer, report} or {type: 'error', message}.
import {importSh3d} from './import.js';

self.onmessage = async ({data}) => {
    try {
        let last = 0;
        const {glb, report} = await importSh3d(new Uint8Array(data.bytes), {
            ...data.options,
            onProgress: (phase, done, total) => {
                const now = performance.now();
                if (now - last < 100 && done !== 0 && done !== total) return;
                last = now;
                self.postMessage({type: 'progress', phase, done, total});
            },
        });
        const buffer = glb.buffer.byteLength === glb.byteLength ? glb.buffer : glb.slice().buffer;
        self.postMessage({type: 'done', glb: buffer, report}, [buffer]);
    } catch (e) {
        self.postMessage({type: 'error', message: String(e?.message || e)});
    }
};
