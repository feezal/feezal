// The invented home network behind the control room dashboard: three small servers with their guests, the network
// between them, the radios of the smart home, storage, backups and an event log. Like world.mjs a pure function of
// the time; every host, service and number is made up.
import {hash, wave, bump, clamp, round, dayOf, HOUR} from './world.mjs';

const HOSTS = {
    vega: {cpu: 34, mem: 71, disk: 58, temp: 46, guests: ['broker', 'automation', 'dashboards', 'metrics', 'logs', 'dns-1', 'proxy', 'git', 'build']},
    altair: {cpu: 22, mem: 64, disk: 41, temp: 43, guests: ['media', 'photos', 'cloud', 'mail', 'dns-2', 'vpn', 'cameras', 'backup']},
    deneb: {cpu: 12, mem: 38, disk: 86, temp: 39, guests: ['files', 'archive', 'lab-1', 'lab-2', 'test']},
};

/** A day of half-hourly points ending at `date`. */
function day(date, f, digits = 1) {
    const end = Math.floor(date.getTime() / (HOUR / 2)) * (HOUR / 2);
    const out = [];
    for (let i = 48; i >= 0; i--) {
        const t = end - (i * HOUR) / 2;
        out.push([t, round(f(dayOf(new Date(t)).h, t), digits)]);
    }
    if (date.getTime() > end) out.push([date.getTime(), round(f(dayOf(date).h, date.getTime()), digits)]);
    return out;
}

const cpuAt = (base, channel) => h => clamp(base + base * 0.5 * wave(h, 0.6, channel) + 28 * bump(h, 2, 3.2, 0.3) + 14 * bump(h, 17, 22, 1.2), 2, 98);
const downAt = h => clamp(6 + 38 * bump(h, 17.2, 23, 1.5) + 22 * bump(h, 7, 9, 0.8) + 14 * wave(h, 0.4, 61) + 34 * bump(h, 2, 2.9, 0.2), 0.4, 480);
const upAt = h => clamp(2.5 + 5 * bump(h, 17.2, 23, 1.5) + 3 * wave(h, 0.5, 62) + 78 * bump(h, 2.1, 3.4, 0.25), 0.2, 95);
const loadAt = h => 21 + 6 * bump(h, 17, 23, 1.5) + 2 * wave(h, 0.4, 85) + 9 * bump(h, 2, 3.4, 0.2);

export function lab(date) {
    const {h} = dayOf(date);
    const t = new Map();
    const set = (key, value) => t.set(`lab/status/${key}`, value);
    const minute = Math.floor(date.getTime() / 60000);
    const down = downAt(h), up = upAt(h);

    // hosts and their guests
    let running = 0;
    for (const [name, host] of Object.entries(HOSTS)) {
        const cpu = cpuAt(host.cpu, name.length * 3)(h);
        const items = host.guests.map((guest, i) => {
            const state = guest === 'test' ? 'off' : guest === 'build' && bump(h, 17, 19, 0.2) > 0.5 ? 'warning' : 'ok';
            if (state !== 'off') running++;
            return {name: guest, state, text: state === 'warning' ? 'high load' : `${Math.round(1 + hash(i, name.length) * 7)} GB`};
        });
        const state = host.disk > 85 ? 'warning' : 'ok';
        set(`host/${name}`, {
            state, cpu: Math.round(cpu), mem: Math.round(host.mem + 3 * wave(h, 1.1, name.length)), disk: host.disk,
            temp: Math.round(host.temp + cpu / 12), guests: items.filter(i => i.state !== 'off').length, items, uptime: `${23 + name.length} d`,
        });
        set(`host/${name}/cpu`, {series: [{name: 'CPU', points: day(date, cpuAt(host.cpu, name.length * 3), 0)}]});
    }

    // the way out
    set('wan', {state: 'ok', active: true, network: 'Fibre', word: 'online', lineDown: 500, lineUp: 100, down: round(down, 1), up: round(up, 1), ping: round(8.6 + 1.2 * wave(h, 0.2, 63), 1)});
    set('lte', {state: 'ok', active: false, network: 'LTE', word: 'standby', signal: -84, down: 0, up: 0});
    set('wan/history', {series: [{name: 'Down', points: day(date, downAt)}, {name: 'Up', points: day(date, upAt)}]});
    set('router', {state: 'ok', ms: Math.round(11 + 4 * wave(h, 0.3, 64)), sessions: Math.round(900 + 500 * bump(h, 17, 23, 2))});
    for (const service of ['dns', 'time', 'mail', 'updates']) set(`internet/${service}`, 'ok');
    set('internet/off-site', bump(h, 2, 3.4, 0.1) > 0.5 ? 'warning' : 'ok');

    // switches, access points, things
    const ports = (n, used, channel) => Array.from({length: n}, (_, i) => i < used && hash(i, channel) > 0.08);
    set('switch/core', {state: 'ok', ports: ports(16, 13, 71)});
    set('switch/office', {state: 'ok', ports: ports(8, 6, 72)});
    set('switch/attic', {state: 'ok', ports: ports(8, 5, 73)});
    const evening = bump(h, 16.5, 23.5, 1.5);
    set('wifi/ground', Math.round(9 + 8 * evening + 2 * wave(h, 0.5, 74)));
    set('wifi/upper', Math.round(6 + 5 * evening + 2 * wave(h, 0.5, 75)));
    set('wifi/garden', Math.round(3 + 1.4 * wave(h, 0.7, 76)));
    set('nas', {state: 'warning', used: 86, temp: 38});
    set('cameras', {state: 'ok', online: 3});
    set('hub', {state: 'ok', devices: 74});
    set('printer', 'off');
    set('tv', evening > 0.5 ? 'ok' : 'off');

    // what flows where, Mbit/s: [internet, inside the house, backup]
    const media = 18 * bump(h, 19.5, 22.5, 0.3) + 6 * bump(h, 15.5, 22.3, 0.5), backup = 64 * bump(h, 2, 3.4, 0.2);
    const cams = 7.5 + 0.8 * wave(h, 0.2, 77);
    const flow = (forward, back) => ({forward: forward.map(v => round(v, 1)), back: back.map(v => round(v, 1))});
    set('link/wan-router', flow([down, 0, 0], [up - backup * 0.9 > 0 ? up - backup * 0.9 : up * 0.3, 0, backup]));
    set('link/router-core', flow([down, 0, 0], [up * 0.4, 0, backup]));
    set('link/core-office', flow([down * 0.25, 3 + 2 * wave(h, 0.3, 78) + 2, 0], [up * 0.1, 1.2, 0]));
    set('link/core-attic', flow([down * 0.15, cams * 0.4, 0], [up * 0.05, cams, 0]));
    set('link/core-vega', flow([down * 0.1, 4.2 + cams, 0], [up * 0.15, 6.4, 0]));
    set('link/core-altair', flow([down * 0.12, 2.1, 0], [up * 0.1, media + 1.5, backup]));
    set('link/core-deneb', flow([0, 1.4, backup], [0, 2.2 + media * 0.2, 0]));
    set('link/core-nas', flow([0, 2.8 + media * 0.4, backup * 0.6], [0, media * 0.8 + 1.1, 0]));
    set('link/core-ap-ground', flow([down * 0.35, media * 0.6 + 1.5, 0], [up * 0.2, 0.8, 0]));
    set('link/office-ap-upper', flow([down * 0.2, 1.1, 0], [up * 0.08, 0.4, 0]));
    set('link/attic-ap-garden', flow([down * 0.04, 0.3, 0], [0.2, cams * 0.5, 0]));
    set('link/attic-cameras', flow([0, 0.2, 0], [0, cams, 0]));
    set('link/office-hub', flow([0.1, 0.6, 0], [0.1, 0.9, 0]));
    set('link/core-tv', flow([down * 0.3 * evening, media * evening, 0], [0.3 * evening, 0.2 * evening, 0]));
    set('talkers', [
        {name: 'living-room-tv', value: round(down * 0.3 * evening + media * evening, 1), unit: 'Mbit/s'},
        {name: 'media', value: round(media + 1.5, 1), unit: 'Mbit/s', series: 2},
        {name: 'cameras', value: round(cams, 1), unit: 'Mbit/s', series: 2},
        {name: 'office-laptop', value: round(down * 0.25 + 2, 1), unit: 'Mbit/s'},
        {name: 'phones', value: round(down * 0.18 + 0.6, 1), unit: 'Mbit/s'},
    ].sort((a, b) => b.value - a.value));

    // the smart home's radios and buses
    const rate = (base, channel) => Array.from({length: 12}, (_, i) => Math.round(base * (0.75 + 0.5 * hash(minute - 11 + i, channel))));
    const channel = (name, detail, base, ch, counts) => {
        const history = rate(base, ch);
        return {name, detail, value: history.at(-1), unit: '/min', history, counts};
    };
    set('radios', [
        channel('MQTT', '1 broker, 9 bridges', 1840, 81, [{icon: 'unreachable', state: 'critical', value: 0}]),
        channel('Zigbee', '41 devices', 96, 82, [{icon: 'unreachable', state: 'critical', value: 1, names: ['Shed door sensor']}, {icon: 'battery', state: 'warning', value: 2, names: ['Bathroom window', 'Garden soil']}]),
        channel('Thread', '12 devices', 38, 83, [{icon: 'unreachable', state: 'critical', value: 0}, {icon: 'battery', state: 'warning', value: 0}]),
        channel('Wi-Fi', '21 devices', 260, 84, [{icon: 'unreachable', state: 'critical', value: 0}]),
    ]);

    // services, storage, backups, power
    const service = (name, ms) => ({name, state: 'ok', value: Math.round(ms * (0.85 + 0.3 * hash(minute, name.length * 13))), unit: 'ms'});
    set('services', [
        service('Automation', 14), service('Broker', 3), service('Dashboards', 21), service('Media', 48), service('Photos', 61),
        service('Cloud', 37), service('Mail', 29), service('Git', 18), service('Metrics', 24), service('Logs', 33),
        service('DNS', 2), service('VPN', 12), {name: 'Build runner', state: bump(h, 17, 19, 0.2) > 0.5 ? 'warning' : 'ok', value: 412, unit: 'ms'},
        {name: 'Test bench', state: 'off'},
    ]);
    set('storage', [
        {name: 'tank (deneb)', value: 86, unit: '%', state: 'warning', used: 15.5, total: 18},
        {name: 'fast (vega)', value: 58, unit: '%', used: 1.1, total: 1.9},
        {name: 'fast (altair)', value: 41, unit: '%', used: 0.8, total: 1.9},
        {name: 'photos', value: 63, unit: '%', used: 5.0, total: 8},
        {name: 'off-site', value: 47, unit: '%', used: 9.4, total: 20},
    ]);
    const nights = Array.from({length: 14}, (_, i) => new Date(date.getTime() - (13 - i) * 24 * HOUR).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'}));
    const row = (name, bad = {}) => ({name, cells: nights.map((label, i) => ({state: bad[i] || 'ok', label}))});
    set('backups', {rows: [row('Guests'), row('Files', {4: 'warning'}), row('Photos'), row('Off-site', {9: 'critical', 10: 'warning'}), row('Configs')]});
    const ago = minutes => date.getTime() - minutes * 60000;
    set('events', [
        {name: 'Build runner: high load', state: 'warning', ts: ago(12)},
        {name: 'Certificate renewed: cloud', state: 'ok', ts: ago(47)},
        {name: 'Shed door sensor silent', state: 'critical', ts: ago(95)},
        {name: 'Updates installed: altair', state: 'ok', ts: ago(171)},
        {name: 'Guest test stopped', state: 'off', ts: ago(266)},
        {name: 'tank: 86 % used', state: 'warning', ts: ago(402)},
        {name: 'Off-site backup finished', state: 'ok', ts: ago(873)},
        {name: 'Nightly backup finished', state: 'ok', ts: ago(905)},
    ]);
    const load = loadAt(h);
    set('ups', {state: 'ok', charge: 100, load: Math.round(load), runtime: Math.round(1400 / load), power: Math.round(load * 9), temperature: round(24.2 + 1.5 * bump(h, 12, 20, 3), 1), input: 231});
    set('ups/history', {series: [{name: 'Power', points: day(date, hh => loadAt(hh) * 9, 0)}]});
    set('rack/patch', 'ok');
    set('rack/router', {state: 'ok', ports: ['ok', 'ok', 'off', 'ok']});
    set('rack/core', {state: 'ok', ports: ports(16, 13, 71).map(p => (p ? 'ok' : 'off'))});
    set('rack/ups', {state: 'ok', load: Math.round(load)});
    set('summary', {maintenance: 0, notices: 3, faults: 1, guests: running, devices: 148, updated: date.getTime()});
    return t;
}
