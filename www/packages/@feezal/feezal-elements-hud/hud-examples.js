/*
 * What the elements show on the editor's canvas until they have a topic (hud-shared.js, isExample). An invented network.
 * The values of the map and the rack sit at the parts themselves, under a symbol, so no attribute can bring one along.
 */
export const EXAMPLE = Symbol('example value');

const HOUR = 3600000;
/** A day of readings ending now, the same curve every time. */
const day = (base, swing, shift = 0) => {
    const now = Math.floor(Date.now() / HOUR) * HOUR;
    return Array.from({length: 49}, (_, i) => [now - (48 - i) * HOUR / 2, Math.round((base + swing * Math.sin((i + shift) / 7) + swing / 4 * Math.sin(i * 1.9)) * 10) / 10]);
};

export const chart = compact => ({series: [{name: 'down', points: day(42, 24)}, ...(compact ? [] : [{name: 'up', points: day(12, 6, 9)}])]});

export const list = [
    {name: 'router', state: 'ok', value: 3, unit: 'ms'}, {name: 'nas', state: 'warning', value: 86, unit: '%'},
    {name: 'printer', state: 'off'}, {name: 'backup', state: 'critical'}];

export const bars = [
    {name: 'server-1', value: 72, unit: '%'}, {name: 'server-2', value: 31, unit: '%'}, {name: 'nas', value: 88, unit: '%', state: 'warning'}];

export const channels = [
    {name: 'Zigbee', detail: '34 devices', value: 48, unit: '/min', history: [30, 42, 38, 51, 47, 44, 60, 52, 48],
        counts: [{icon: 'unreachable', state: 'critical', value: 1}, {icon: 'battery', state: 'warning', value: 2}]},
    {name: 'Wi-Fi', detail: '19 devices', value: 112, unit: '/min', history: [90, 101, 97, 120, 118, 104, 99, 108, 112],
        counts: [{icon: 'unreachable', state: 'critical', value: 0}]}];

const night = (state, i) => ({state, label: `run ${i + 1}`});
export const strip = [
    {name: 'files', cells: ['ok', 'ok', 'ok', 'warning', 'ok', 'ok', 'ok'].map(night)},
    {name: 'photos', cells: ['ok', 'ok', 'critical', 'ok', 'ok', 'ok', 'ok'].map(night)},
    {name: 'off-site', cells: ['ok', 'off', 'ok', 'off', 'ok'].map(night)}];

export const legend = [{label: 'Internet', kind: 1}, {label: 'at home', kind: 2}, {label: 'not measured', kind: 0}];

const part = (fields, value) => ({topic: 'example', ...fields, [EXAMPLE]: value});
export const rack = [
    part({u: 6, name: 'router'}, 'ok'),
    part({u: 5, name: 'switch'}, {state: 'ok', ports: ['ok', 'ok', 'ok', 'off', 'ok', 'off', 'ok', 'off']}),
    part({u: 3, height: 2, name: 'nas', text: '{used} %'}, {state: 'warning', used: 86}),
    part({u: 2, name: 'server-1'}, 'ok')];

const guests = states => states.map((state, i) => ({name: `guest ${i + 1}`, state}));
export const map = {
    nodes: [
        part({id: 'router', label: 'router', shape: 'core', size: 0.8, x: 50, y: 24, text: '{ms} ms'}, {state: 'ok', ms: 4}),
        part({id: 'switch', label: 'switch', shape: 'switch', ports: 8, used: 5, x: 50, y: 60}, 'ok'),
        part({id: 'server-1', label: 'server-1', shape: 'cluster', size: 0.7, x: 20, y: 76}, {state: 'ok', items: guests(['ok', 'ok', 'ok', 'critical', 'ok', 'off'])}),
        part({id: 'nas', label: 'nas', shape: 'device', icon: 'save', x: 80, y: 74, text: '{used} % used'}, {state: 'warning', used: 86}),
        part({id: 'wifi', label: 'access point', shape: 'device', size: 0.7, icon: 'wifi', x: 82, y: 26, text: '{value} devices'}, 12)],
    links: [
        part({from: 'router', to: 'switch'}, {forward: [48, 3], back: 6}),
        part({from: 'switch', to: 'server-1', bend: 0.4}, {forward: [9, 0], back: [0, 24]}),
        part({from: 'switch', to: 'nas', bend: -0.4}, {forward: [0, 31], back: 0}),
        part({from: 'router', to: 'wifi'}, {forward: 12, back: 2})],
};
