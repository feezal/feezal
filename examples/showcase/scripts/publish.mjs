#!/usr/bin/env node
// Publishes the invented home of the showcase dashboards to an MQTT broker, retained, and keeps it alive: values
// follow the clock, and what a dashboard sends to a …/set/… topic is taken over, so a tapped lamp stays on.
//
// Usage: node publish.mjs [--url mqtt://localhost:1883] [--at 2026-10-14T17:20] [--interval 5]
//   --at        freeze the home at this local time (for the screenshots); without it the clock runs
//   --speed     with --at: let the clock run from there, this many times faster than real time
//   --interval  seconds between two rounds (default 5)
// The local time is the time zone of this process (TZ).
//
// Only ever point this at a broker of its own: it publishes retained messages under home/, energy/, heating/,
// water/, weather/ and lab/.
import {parseArgs} from 'node:util';
import mqtt from 'mqtt';
import {world, logLine} from './world.mjs';
import {lab} from './lab.mjs';

const {values: args} = parseArgs({options: {url: {type: 'string'}, at: {type: 'string'}, interval: {type: 'string'}, speed: {type: 'string'}}});
const url = args.url || process.env.MQTT_URL || 'mqtt://localhost:1883';
const start = args.at ? new Date(args.at) : null;
const speed = Number(args.speed || 0);
const started = Date.now();
const interval = Number(args.interval || 5) * 1000;
if (start && Number.isNaN(start.getTime())) throw new Error(`--at ${args.at}: not a date`);

const client = mqtt.connect(url, {clientId: `showcase-publisher-${Math.random().toString(16).slice(2, 8)}`});
const sent = new Map(); // topic → last payload sent
const overrides = new Map(); // status topic → payload a dashboard asked for
let trackOffset = 0;

/** The home's time: the real clock, a frozen moment, or a clock running from there at its own speed. */
const clock = () => (start ? new Date(start.getTime() + (Date.now() - started) * speed) : new Date());
let rounds = 0;

const encode = v => (typeof v === 'object' ? JSON.stringify(v) : String(v));

function round() {
    const now = clock();
    const topics = new Map([...world(new Date(now.getTime() + trackOffset * 1000)), ...lab(now)]);
    // the music follows the skipped tracks, everything else the real clock
    if (trackOffset) for (const [topic, value] of world(now)) if (!topic.includes('/speaker/')) topics.set(topic, value);
    for (const [topic, value] of overrides) topics.set(topic, value);
    for (const [topic, value] of topics) {
        const payload = encode(value);
        if (sent.get(topic) === payload) continue;
        sent.set(topic, payload);
        client.publish(topic, payload, {retain: true});
    }
    client.publish('home/status/log', logLine(now, rounds++));
}

/** A dashboard's command: `<root>/set/<item>` becomes the state of `<root>/status/<item>`. */
function command(topic, payload) {
    const status = topic.replace('/set/', '/status/');
    const set = (t, v) => overrides.set(t, v);
    if (status.endsWith('/speaker/command') || status.endsWith('/radio/command')) {
        const base = status.replace(/\/command$/, '');
        if (payload === 'play' || payload === 'pause' || payload === 'stop') set(`${base}/state`, payload === 'play' ? 'play' : 'pause');
        if (payload === 'play_pause') set(`${base}/state`, sent.get(`${base}/state`) === 'play' ? 'pause' : 'play');
        if (payload === 'next') trackOffset += 240;
        if (payload === 'previous') trackOffset -= 240;
    } else if (status.endsWith('/brightness')) {
        set(status, Number(payload));
        set(status.replace(/\/brightness$/, ''), Number(payload) > 0 ? 'on' : 'off');
    } else if (status.endsWith('/blind/command')) {
        if (payload === 'OPEN' || payload === 'CLOSE') set(status.replace(/command$/, 'position'), payload === 'OPEN' ? 100 : 0);
    } else if (payload === 'on' || payload === 'off') {
        set(status, payload);
        const brightness = sent.get(`${status}/brightness`);
        if (brightness !== undefined) set(`${status}/brightness`, payload === 'on' ? Number(brightness) || 100 : 0);
    } else {
        set(status, payload);
    }
    round();
}

client.on('connect', () => {
    console.log(`connected to ${url}${start ? `, ${speed ? `running ${speed}× from` : 'frozen at'} ${start.toString()}` : ''}`);
    client.subscribe(['home/set/#', 'energy/set/#', 'heating/set/#']);
    client.publish('home/connected', '2', {retain: true});
    client.publish('lab/connected', '2', {retain: true});
    round();
    console.log(`${sent.size} topics published`);
});
client.on('message', (topic, payload) => command(topic, payload.toString()));
client.on('error', err => console.error(err.message));
setInterval(round, interval);

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => client.end(false, {}, () => process.exit(0)));
