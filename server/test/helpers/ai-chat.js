'use strict';

/**
 * Drive feezal's real /api/ai/* routes in a test: an express app on a temp
 * data dir, configured against a provider endpoint (the fake), and a `chat()`
 * that posts to /api/ai/chat and returns the parsed SSE events.
 */

const {mkdtemp, rm} = require('fs/promises');
const {tmpdir} = require('os');
const {join} = require('path');
const http = require('http');
const express = require('express');
const FilesystemStorage = require('../../src/storage/filesystem.js');
const createApiRouter = require('../../src/routes/api.js');

function parseSse(text) {
    const events = [];
    for (const frame of text.split('\n\n')) {
        let event = 'message', data = '';
        for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) data += line.slice(5).trim();
        }
        if (!data) continue;
        try { events.push({event, data: JSON.parse(data)}); } catch { /* not ours */ }
    }
    return events;
}

async function startAiApp(config) {
    const dataDir = await mkdtemp(join(tmpdir(), 'feezal-ai-loop-'));
    const storage = new FilesystemStorage(dataDir);
    const app = express();
    app.use(express.json({limit: '25mb'}));
    const logger = {debug() {}, info() {}, warn() {}, error() {}};
    app.use('/api', createApiRouter(storage, '/dev/null', logger));
    const server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    const api = {
        base, dataDir,
        async configure(cfg) {
            const res = await fetch(base + '/api/ai/config', {method: 'PUT',
                headers: {'Content-Type': 'application/json'}, body: JSON.stringify(cfg)});
            if (!res.ok) throw new Error('config: ' + res.status + ' ' + await res.text());
            return res.json();
        },
        /**
         * One chat request. `body` is what the browser sends. Returns the events
         * plus the pieces tests ask for most.
         */
        async chat(body, {signal} = {}) {
            const res = await fetch(base + '/api/ai/chat', {method: 'POST',
                headers: {'Content-Type': 'application/json'}, body: JSON.stringify({agent: true, ...body}), signal});
            const text = await res.text();
            if (!res.headers.get('content-type')?.includes('text/event-stream')) {
                return {status: res.status, events: [], body: text};
            }
            const events = parseSse(text);
            const of = name => events.filter(e => e.event === name).map(e => e.data);
            return {
                status: res.status, events, of,
                text: of('token').map(d => d.token).join(''),
                done: of('done')[0] || null,
                error: (of('error')[0] || {}).error || null,
            };
        },
        async close() {
            await new Promise(resolve => server.close(resolve));
            await rm(dataDir, {recursive: true, force: true});
        },
    };
    if (config) await api.configure(config);
    return api;
}

const user = text => [{role: 'user', content: text}];

module.exports = {startAiApp, parseSse, user};
