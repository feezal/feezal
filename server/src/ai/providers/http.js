'use strict';

/**
 * fetch with what a chat request to a model server needs and plain fetch does
 * not give: a timeout that also covers a stream which stops sending, and one
 * retry when the server says "not now" before anything was streamed.
 */

const RETRY_STATUS = new Set([408, 429, 500, 502, 503, 504, 529]);
const DEFAULT_TIMEOUT_MS = 180000;      // nothing for three minutes: give up
const MAX_RETRY_WAIT_MS = 20000;

class ProviderError extends Error {
    constructor(message, {status, retryable = false} = {}) {
        super(message);
        this.name = 'ProviderError';
        this.status = status;
        this.retryable = retryable;
    }
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(signal.reason);
    const t = setTimeout(() => { if (signal) signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(t); reject(signal.reason); };
    if (signal) signal.addEventListener('abort', onAbort, {once: true});
});

async function detail(res) {
    try {
        const text = (await res.text()).slice(0, 600);
        try {
            const j = JSON.parse(text);
            const m = j && (j.error && (j.error.message || j.error) || j.message);
            if (typeof m === 'string' && m) return m;
        } catch { /* not JSON */ }
        return text;
    } catch { return ''; }
}

/**
 * POST JSON and return the response once its headers are there.
 * The returned `watch` object guards the body: call `watch.touch()` for every
 * chunk and `watch.done()` at the end; when nothing arrives for `timeoutMs`
 * the request is aborted and reading the body rejects with a timeout error.
 */
async function postJson(url, {headers = {}, body, signal, timeoutMs = DEFAULT_TIMEOUT_MS, retries = 1, label = 'The model server'} = {}) {
    for (let attempt = 0; ; attempt++) {
        const own = new AbortController();
        let timedOut = false;
        let timer = null;
        const arm = () => {
            clearTimeout(timer);
            timer = setTimeout(() => { timedOut = true; own.abort(); }, timeoutMs);
        };
        const onAbort = () => own.abort();
        if (signal) {
            if (signal.aborted) throw signal.reason || new Error('aborted');
            signal.addEventListener('abort', onAbort, {once: true});
        }
        const cleanup = () => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); };
        const timeoutError = () => new ProviderError(
            `${label} did not answer for ${Math.round(timeoutMs / 1000)} seconds. Check that it is running and reachable, then try again.`,
            {retryable: true});
        arm();
        let res;
        try {
            res = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json', ...headers},
                body: JSON.stringify(body), signal: own.signal});
        } catch (err) {
            cleanup();
            if (signal && signal.aborted) throw err;
            if (attempt < retries) { await sleep(1000 * (attempt + 1), signal); continue; }
            if (timedOut) throw timeoutError();
            throw new ProviderError(`${label} could not be reached (${(err.cause && err.cause.code) || err.message}). Check the endpoint in the AI settings.`,
                {retryable: true});
        }
        if (!res.ok) {
            const status = res.status;
            const text = await detail(res);
            cleanup();
            if (RETRY_STATUS.has(status) && attempt < retries) {
                const after = Number(res.headers.get('retry-after'));
                await sleep(Math.min(MAX_RETRY_WAIT_MS, Number.isFinite(after) && after > 0 ? after * 1000 : 1500 * (attempt + 1)), signal);
                continue;
            }
            throw new ProviderError(`${label} answered ${status}${text ? ': ' + text : ''}`, {status, retryable: RETRY_STATUS.has(status)});
        }
        return {
            res,
            watch: {
                touch: arm,
                done: cleanup,
                failure: err => (timedOut ? timeoutError() : err),
            },
        };
    }
}

/** Read a streamed body line by line, under the watchdog of postJson. */
async function eachLine({res, watch}, onLine) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    try {
        for (;;) {
            const {value, done} = await reader.read();
            if (done) break;
            watch.touch();
            buf += decoder.decode(value, {stream: true});
            let idx;
            while ((idx = buf.indexOf('\n')) >= 0) {
                onLine(buf.slice(0, idx));
                buf = buf.slice(idx + 1);
            }
        }
        if (buf) onLine(buf);
    } catch (err) {
        reader.cancel().catch(() => { /* already closed */ });
        throw watch.failure(err);
    } finally {
        watch.done();
    }
}

async function getJson(url, {headers = {}, timeoutMs = 15000, label = 'The model server'} = {}) {
    let res;
    try {
        res = await fetch(url, {headers, signal: AbortSignal.timeout(timeoutMs)});
    } catch (err) {
        throw new ProviderError(`${label} could not be reached (${(err.cause && err.cause.code) || err.message}).`);
    }
    if (!res.ok) throw new ProviderError(`${label} answered ${res.status}${await detail(res).then(t => (t ? ': ' + t : ''))}`, {status: res.status});
    return res.json();
}

/** A stream that ended before the server said it was finished. */
const brokenOff = label => new ProviderError(`${label} broke the answer off before it was complete. Try again.`, {retryable: true});

module.exports = {postJson, brokenOff, eachLine, getJson, ProviderError, DEFAULT_TIMEOUT_MS};
