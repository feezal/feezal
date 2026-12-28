/**
 * The bridge connects without an editor: at the start of the server from what
 * is stored, and for a viewer when there is no connection at all. Every test
 * starts the real app on a data directory written beforehand, with brokers
 * (aedes) that hold a retained value of their own.
 */
import {describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach} from 'vitest';
import {createRequire} from 'module';
import {mkdtemp, mkdir, rm, writeFile, readFile, utimes, readdir} from 'fs/promises';
import {tmpdir} from 'os';
import {join} from 'path';

const require = createRequire(import.meta.url);
const net = require('net');
const {Aedes} = require('aedes');
const {io: ioc} = require('socket.io-client');
const createApp = require('../src/app.js');
const FilesystemStorage = require('../src/storage/filesystem.js');
const bridge = require('../src/mqtt/bridge.js');

const logger = {debug() {}, info() {}, warn() {}, error() {}};
const TOPIC = 'house/where';

async function startBroker(value, port = 0) {
    const broker = await Aedes.createBroker();
    const server = net.createServer(broker.handle);
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    await new Promise((resolve, reject) => broker.publish(
        {topic: TOPIC, payload: value, retain: true, qos: 0, cmd: 'publish'}, err => (err ? reject(err) : resolve())));
    const clients = [];
    broker.on('client', c => clients.push(c.id));
    return {
        clients, port: server.address().port, uri: 'mqtt://127.0.0.1:' + server.address().port,
        connected: () => broker.connectedClients,
        close: () => new Promise(resolve => broker.close(() => server.close(resolve)))
    };
}

let A;
let B;
let wwwDir;
let dataDir;
let open;        // what a test started, closed again after it

beforeAll(async () => {
    A = await startBroker('A');
    B = await startBroker('B');
    wwwDir = await mkdtemp(join(tmpdir(), 'feezal-start-www-'));
});
afterAll(async () => {
    await A.close();
    await B.close();
    await rm(wwwDir, {recursive: true, force: true});
});
beforeEach(async () => {
    open = [];
    A.clients.length = 0;
    B.clients.length = 0;
    dataDir = await mkdtemp(join(tmpdir(), 'feezal-start-'));
});
afterEach(async () => {
    for (const close of open.reverse()) await close();
    bridge.disconnect();
    await vi.waitFor(() => expect(A.connected() + B.connected()).toBe(0));
    await rm(dataDir, {recursive: true, force: true, maxRetries: 5, retryDelay: 50});
});

const mqttTo = uri => ({backend: 'mqtt', uri});

/** A site as an earlier run left it. `age` in seconds. */
async function site(name, connection, age = 0) {
    const dir = join(dataDir, 'sites', name);
    await mkdir(dir, {recursive: true});
    await writeFile(join(dir, 'site.html'), `<feezal-site><feezal-view name="v"></feezal-view></feezal-site>`);
    const file = join(dir, 'site.json');
    await writeFile(file, typeof connection === 'string' ? connection : JSON.stringify({viewer: {}, connection}));
    const time = Date.now() / 1000 - age;
    await utimes(file, time, time);
}
const state = text => writeFile(join(dataDir, 'bridge.json'), typeof text === 'string' ? text : JSON.stringify(text));

async function start(storage = new FilesystemStorage(dataDir)) {
    const {server, io} = await createApp({wwwDir, storage, logger});
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port;
    open.push(async () => { io.close(); await new Promise(resolve => server.close(resolve)); });
    return {
        url,
        socket: async () => {
            const s = ioc(url, {transports: ['websocket'], forceNew: true});
            open.push(() => s.close());
            await new Promise((resolve, reject) => { s.once('connect', resolve); s.once('connect_error', reject); });
            return s;
        }
    };
}

/** What a viewer does: load the page, connect, subscribe. Resolves with the value it gets. */
async function viewerValue(app, name, timeout = 4000) {
    expect((await fetch(`${app.url}/viewer/${name}/`)).status).toBe(200);
    const s = await app.socket();
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('no value')), timeout);
        s.on('input', m => { if (m.topic === TOPIC) { clearTimeout(timer); resolve(m.payload); } });
        s.emit('subscribe', [TOPIC]);
    });
}
const target = () => bridge.getStatus().uri;
const connectedTo = uri => vi.waitFor(() => expect(bridge.getStatus()).toMatchObject({connected: true, uri}), {timeout: 4000});
const settle = () => new Promise(resolve => setTimeout(resolve, 250));

describe('at the start of the server', () => {
    it('a viewer gets a retained value, nobody opened the editor', async () => {
        await site('home', mqttTo(A.uri));
        const app = await start();
        expect(await viewerValue(app, 'home')).toBe('A');
        expect(A.clients).toHaveLength(1);
        // Only reading: no state is written, the site is untouched.
        expect((await readdir(dataDir)).sort()).toEqual(['sites']);
    });

    it('connects before any viewer arrives', async () => {
        await site('home', mqttTo(A.uri));
        await start();
        await connectedTo(A.uri);
    });

    it('goes on with the site the editor had open last, across a restart', async () => {
        await site('old', mqttTo(A.uri), 500);
        await site('new', mqttTo(B.uri), 10);
        const first = await start();
        await connectedTo(B.uri);
        const editor = await first.socket();
        await new Promise(resolve => editor.emit('getSite', 'old', resolve));
        await connectedTo(A.uri);
        await vi.waitFor(async () => expect(JSON.parse(await readFile(join(dataDir, 'bridge.json'), 'utf8'))).toEqual({site: 'old'}));

        bridge.disconnect();
        await start();
        await connectedTo(A.uri);
    });

    it('a deploy is remembered as well, a site without a broker is not', async () => {
        await site('plain', undefined);
        const app = await start();
        const editor = await app.socket();
        await new Promise(resolve => editor.emit('deploy', {site: {name: 'home'}, html: '<feezal-site></feezal-site>', connection: mqttTo(A.uri)}, resolve));
        await vi.waitFor(async () => expect(JSON.parse(await readFile(join(dataDir, 'bridge.json'), 'utf8')).site).toBe('home'));
        await new Promise(resolve => editor.emit('getSite', 'plain', resolve));
        await settle();
        expect(JSON.parse(await readFile(join(dataDir, 'bridge.json'), 'utf8')).site).toBe('home');
    });

    it.each([
        ['is gone or renamed', {site: 'was-here'}],
        ['has no connection any more', {site: 'plain'}],
        ['is outside of the sites', {site: '../sites/old'}],
        ['is not a name', {site: 42}],
        ['cannot be read', '{"site": "ol'],
        ['is null', 'null']
    ])('takes the most recently deployed site when the remembered one %s', async (_what, text) => {
        await site('old', mqttTo(A.uri), 500);
        await site('new', mqttTo(B.uri), 10);
        await site('plain', undefined, 0);
        await state(text);
        await start();
        await connectedTo(B.uri);
        expect(A.clients).toEqual([]);
    });

    it('a site with a broken configuration does not keep the others from connecting', async () => {
        await site('broken', '{"connection": ', 0);
        await site('null', 'null', 0);
        await site('odd', {backend: 'mqtt', uri: 42}, 0);
        await site('home', mqttTo(A.uri), 500);
        await start();
        await connectedTo(A.uri);
    });

    it('an address that is none does not stop the server', async () => {
        await site('home', mqttTo('nonsense'));
        const app = await start();
        await settle();
        expect((await fetch(app.url + '/viewer/home/')).status).toBe(200);
        expect(bridge.getStatus().connected).toBe(false);
    });

    it('no site, no connection, no data directory: it starts and stays unconnected', async () => {
        await start();
        await site('plain', undefined);
        await start();
        await start({
            listSites: async () => { throw new Error('no storage'); },
            getSite: async () => ({html: '<feezal-site></feezal-site>', config: {}})
        });
        await settle();
        expect(bridge.isActive()).toBe(false);
    });

    it('reads the certificates of the site it connects for', async () => {
        await site('home', mqttTo(A.uri));
        await start();
        await connectedTo(A.uri);
        expect(bridge.getStatus().certDir).toBe(join(dataDir, 'sites', 'home', 'certs'));
    });

    it('a direct connection of the viewers does not matter for the server\'s own', async () => {
        const {port} = A;
        await site('direct', {backend: 'mqtt', uri: `ws://127.0.0.1:${port}`}, 0);
        await start();
        await vi.waitFor(() => expect(target()).toBe(`ws://127.0.0.1:${port}`));
    });

    it('a broker that is down at the start is found when it comes up', async () => {
        const probe = await startBroker('late');
        const {port, uri} = probe;
        await probe.close();
        await site('home', mqttTo(uri));
        const app = await start();
        await vi.waitFor(() => expect(bridge.getStatus()).toMatchObject(
            {connected: false, uri, lastError: {message: expect.stringContaining('ECONNREFUSED')}}));
        const value = viewerValue(app, 'home', 12_000);
        const late = await startBroker('late', port);
        try {
            expect(await value).toBe('late');
            expect(late.clients).toHaveLength(1);
        } finally {
            bridge.disconnect();
            await late.close();
        }
    }, 20_000);
});

describe('viewers and the editor', () => {
    it('a viewer does not switch the bridge away from another site', async () => {
        await site('home', mqttTo(A.uri), 500);
        await site('other', mqttTo(B.uri), 10);
        await state({site: 'home'});
        const app = await start();
        expect(await viewerValue(app, 'other')).toBe('A');
        await settle();
        expect(target()).toBe(A.uri);
        expect(B.clients).toEqual([]);
        expect(JSON.parse(await readFile(join(dataDir, 'bridge.json'), 'utf8'))).toEqual({site: 'home'});
    });

    it('nor while the broker of that site cannot be reached', async () => {
        const gone = await startBroker('x');
        await gone.close();
        await site('home', mqttTo(gone.uri), 500);
        await site('other', mqttTo(B.uri), 10);
        await state({site: 'home'});
        const app = await start();
        await fetch(app.url + '/viewer/other/');
        await settle();
        expect(target()).toBe(gone.uri);
        expect(B.clients).toEqual([]);
    });

    it('a viewer connects the bridge when there is no connection at all', async () => {
        const app = await start();
        await settle();
        await site('home', mqttTo(A.uri));       // put there while the server runs
        expect(await viewerValue(app, 'home')).toBe('A');
    });

    it('a viewer with a direct connection does not', async () => {
        const app = await start();
        await settle();
        await site('home', {backend: 'mqtt', uri: `ws://127.0.0.1:${A.port}`});
        await fetch(app.url + '/viewer/home/');
        await settle();
        expect(bridge.isActive()).toBe(false);
    });

    it('many viewers at once make one connection', async () => {
        const app = await start();
        await settle();
        await site('home', mqttTo(A.uri));
        await Promise.all(Array.from({length: 8}, () => fetch(app.url + '/viewer/home/')));
        await connectedTo(A.uri);
        await settle();
        expect(A.clients).toHaveLength(1);
    });

    it('an editor that opens the same site keeps the connection of the start', async () => {
        await site('home', mqttTo(A.uri));
        const app = await start();
        await connectedTo(A.uri);
        const editor = await app.socket();
        await new Promise(resolve => editor.emit('getSite', 'home', resolve));
        await settle();
        expect(A.clients).toHaveLength(1);
    });
});

describe('quick changes of the target', () => {
    it('only the last one gets a client', async () => {
        bridge.connect(mqttTo(A.uri), logger, null);
        bridge.connect(mqttTo(B.uri), logger, null);
        await connectedTo(B.uri);
        await settle();
        expect(A.clients).toEqual([]);
        expect(B.clients).toHaveLength(1);
        expect(bridge.getStatus()).toMatchObject({connected: true, uri: B.uri});
    });

    it('a disconnect right after connect leaves nothing behind', async () => {
        bridge.connect(mqttTo(A.uri), logger, null);
        bridge.disconnect();
        await settle();
        expect(A.clients).toEqual([]);
        expect(bridge.isActive()).toBe(false);
    });
});
