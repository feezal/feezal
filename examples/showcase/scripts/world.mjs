// The invented home behind the showcase dashboards: what every topic says at a given moment.
//
// Everything is a pure function of the wall-clock time, so a dashboard opened at any moment gets a consistent
// picture: the solar curve fits the hour, the battery's charge is the sum of what flowed since midnight, a lamp
// that is on in the 3D house is on in its tile. Nothing here is measured anywhere; the home, its rooms, devices,
// people and music are made up.

const HOUR = 3600e3;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, d = 0) => Math.round(v * 10 ** d) / 10 ** d;

/** Repeatable noise in 0..1 for an integer and a channel. */
function hash(n, channel = 0) {
    let x = (Math.imul(n | 0, 374761393) + Math.imul(channel | 0, 668265263)) | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
}

/** Smooth noise in -1..1 that changes about every `period` hours. */
function wave(h, period, channel) {
    const x = h / period, i = Math.floor(x), f = x - i;
    const s = f * f * (3 - 2 * f);
    return (hash(i, channel) * (1 - s) + hash(i + 1, channel) * s) * 2 - 1;
}

const bump = (h, from, to, ramp = 0.25) => clamp((h - from) / ramp, 0, 1) * clamp((to - h) / ramp, 0, 1);

/** Hours since local midnight, and midnight itself. */
function dayOf(date) {
    const midnight = new Date(date);
    midnight.setHours(0, 0, 0, 0);
    return {midnight, h: (date - midnight) / HOUR};
}

// ---------- energy: a 6.4 kWp roof, a 10 kWh battery, a heat pump, a wallbox ----------

const BATTERY_KWH = 10;

function solarAt(h) {
    const sun = Math.sin((Math.PI * (h - 7.4)) / 10.9);
    if (h < 7.4 || h > 18.3 || sun <= 0) return 0;
    const clouds = 0.8 + 0.2 * wave(h, 0.7, 1) - 0.25 * bump(h, 13.4, 14.3, 0.3);
    return Math.max(0, 4.3 * sun ** 1.25 * clouds);
}

function heatPumpAt(h) {
    const cycle = (h * 60) % 95 < 55 ? 1 : 0; // runs 55 of 95 minutes
    const cold = h < 8 || h > 17 ? 1 : 0.55;
    return cycle * cold * (1.15 + 0.1 * wave(h, 0.3, 2));
}

function applianceAt(h) {
    return 0.24 + 0.05 * wave(h, 0.2, 3) // standby, fridge, network
        + 1.7 * bump(h, 6.8, 7.3, 0.1) // kettle, toaster
        + 1.9 * bump(h, 10.2, 11.5, 0.15) * (0.6 + 0.4 * Math.sin(h * 40) ** 2) // washing machine
        + 2.1 * bump(h, 12.1, 12.8, 0.1) // lunch
        + 2.3 * bump(h, 17.0, 18.1, 0.12) * (0.75 + 0.25 * Math.sin(h * 31) ** 2) // oven
        + 0.35 * bump(h, 17.5, 23, 0.4); // lights, TV
}

/** The wallbox: the car is at home until 7:40 and from 16:35 on; it charges from the roof at noon on other days. */
function carAt(h) {
    const home = h < 7.66 || h > 16.58;
    return {home, power: h > 16.7 && h < 20.4 ? 3.6 + 0.05 * wave(h, 0.2, 4) : 0};
}

/** Walk the day in 5-minute steps: flows (kW), the battery's charge and the day's sums (kWh). */
function energyDay(h) {
    const step = 1 / 12;
    let soc = 0.34 * BATTERY_KWH, carSoc = 62;
    const sum = {solar: 0, load: 0, gridIn: 0, gridOut: 0, charged: 0, discharged: 0, car: 0, heatPump: 0};
    const series = [];
    let now = null;
    for (let t = 0; t <= h + 1e-9; t += step) {
        const solar = solarAt(t), heatPump = heatPumpAt(t), car = carAt(t);
        const house = applianceAt(t) + heatPump;
        const load = house + car.power;
        let battery = 0; // > 0 charges
        const surplus = solar - load;
        if (surplus > 0) battery = soc < BATTERY_KWH * 0.98 ? Math.min(surplus, 3.3) : 0;
        else battery = soc > BATTERY_KWH * 0.12 ? -Math.min(-surplus, 3.3) : 0;
        const grid = load + battery - solar; // > 0 imports
        soc = clamp(soc + battery * step * (battery > 0 ? 0.95 : 1 / 0.95), 0, BATTERY_KWH);
        if (t > 7.66 && t < 16.58) carSoc = 62 - ((t - 7.66) / 8.92) * 24; // out and about
        else if (car.power) carSoc = Math.min(100, carSoc + ((car.power * step) / 58) * 100);
        sum.solar += solar * step;
        sum.load += load * step;
        sum.gridIn += Math.max(0, grid) * step;
        sum.gridOut += Math.max(0, -grid) * step;
        sum.charged += Math.max(0, battery) * step;
        sum.discharged += Math.max(0, -battery) * step;
        sum.car += car.power * step;
        sum.heatPump += heatPump * step;
        now = {t, solar, house, heatPump, car: car.power, carHome: car.home, carSoc, battery, grid, soc: (soc / BATTERY_KWH) * 100};
        series.push(now);
    }
    return {now, sum, series};
}

// ---------- weather and climate ----------

const outsideAt = h => 9.6 + 4.8 * Math.sin(((h - 9.2) / 24) * 2 * Math.PI) + 0.4 * wave(h, 1.5, 5);

const ROOMS = {
    living: {name: 'Living room', base: 21.4, set: [[0, 18], [6, 21.5], [22.5, 18]], humidity: 46},
    kitchen: {name: 'Kitchen', base: 20.9, set: [[0, 17.5], [6, 20.5], [22, 17.5]], humidity: 52},
    hall: {name: 'Hall', base: 19.2, set: [[0, 17], [6, 19], [22, 17]], humidity: 48},
    office: {name: 'Office', base: 21.0, set: [[0, 17], [7.5, 21], [18, 19]], humidity: 44},
    wc: {name: 'WC', base: 19.6, set: [[0, 18], [6, 20], [22, 18]], humidity: 55},
    utility: {name: 'Utility room', base: 18.3, set: [[0, 16]], humidity: 58},
    bedroom: {name: 'Bedroom', base: 18.4, set: [[0, 17], [20.5, 18.5]], humidity: 49},
    kids: {name: "Kids' room", base: 20.6, set: [[0, 18], [6.5, 20.5], [20, 18.5]], humidity: 47},
    bathroom: {name: 'Bathroom', base: 22.3, set: [[0, 19], [5.5, 23], [9, 21], [18, 23], [22, 19]], humidity: 61},
    landing: {name: 'Landing', base: 19.4, set: [[0, 17], [6, 19], [22, 17]], humidity: 48},
    guest: {name: 'Guest room', base: 17.6, set: [[0, 16]], humidity: 51},
};

function climateOf(key, h) {
    const r = ROOMS[key];
    let setpoint = r.set[0][1];
    for (const [from, value] of r.set) if (h >= from) setpoint = value;
    const n = key.length * 7 + key.charCodeAt(0);
    const temperature = r.base + 0.5 * Math.sin(((h - 15) / 24) * 2 * Math.PI) + 0.25 * wave(h, 0.8, n);
    const valve = clamp((setpoint - temperature) * 55 + 18, 0, 100);
    return {
        temperature: round(temperature, 1), setpoint, mode: setpoint >= 19 ? 'auto' : 'eco',
        valve: Math.round(valve), humidity: Math.round(r.humidity + 4 * wave(h, 1.3, n + 1)),
    };
}

// ---------- lights, doors, windows, blinds, presence ----------

const between = (h, from, to) => h >= from && h < to;

/** What is switched on by the time of day: [state, brightness]. */
function lightsAt(h) {
    const evening = between(h, 16.9, 22.6), morning = between(h, 6.3, 7.9);
    return {
        'living/ceiling': [between(h, 17.0, 21.0), 70],
        'living/floor-lamp': [between(h, 16.9, 23.2), 100],
        'kitchen/pendant': [morning || between(h, 16.9, 19.6), 85],
        'kitchen/dining': [between(h, 17.1, 20.2), 60],
        'hall/ceiling': [morning || between(h, 17.0, 22.4), 100],
        'wc/ceiling': [false, 100],
        'utility/ceiling': [between(h, 10.2, 10.5), 100],
        'office/ceiling': [false, 100],
        'office/desk-lamp': [between(h, 16.2, 18.4), 100],
        'bedroom/ceiling': [between(h, 6.3, 6.9) || between(h, 21.8, 22.3), 40],
        'bedroom/bedside': [between(h, 21.6, 23.1), 100],
        'kids/ceiling': [morning || between(h, 17.2, 19.9), 80],
        'bathroom/ceiling': [between(h, 6.4, 7.5) || between(h, 19.2, 20.1), 100],
        'landing/ceiling': [evening && h < 22.2, 50],
        'guest/ceiling': [false, 100],
        'terrace/lamp': [between(h, 17.2, 23) || h < 0.5, 100],
    };
}

function openingsAt(h) {
    return {
        'hall/front-door': 'closed',
        'living/terrace-door': between(h, 14.2, 15.1) ? 'open' : 'closed',
        'living/window': 'closed',
        'kitchen/window': between(h, 16.95, 18.2) || between(h, 12.2, 12.7) ? 'tilted' : 'closed',
        'office/window': 'closed',
        'wc/window': 'tilted',
        'bedroom/window': between(h, 7, 7.5) || between(h, 17.05, 17.6) ? 'open' : 'closed',
        'kids/window': 'closed',
        'bathroom/window': between(h, 7.4, 8) || between(h, 20, 20.4) ? 'tilted' : 'closed',
        'guest/window': 'closed',
        'landing/window': 'closed',
    };
}

/** Blind positions in percent open. */
function blindsAt(h) {
    const night = h < 6.8 || h >= 20.5;
    return {
        'living/blind': night ? 0 : 100,
        'office/blind': night ? 0 : between(h, 12, 15.5) ? 45 : 100,
        'bedroom/blind': h < 7.2 || h >= 20.5 ? 0 : 100,
        'kids/blind': h < 6.9 || h >= 19.8 ? 0 : 100,
        'guest/blind': night ? 0 : 100,
    };
}

function presenceAt(h) {
    const m = Math.floor(h * 60);
    const some = (ch, share) => hash(Math.floor(m / 4), ch) < share;
    const awake = between(h, 6.3, 23);
    return {
        living: awake && between(h, 16.8, 23) && some(11, 0.9),
        kitchen: awake && (between(h, 6.5, 7.8) || between(h, 11.9, 12.9) || between(h, 16.9, 19.4)) && some(12, 0.85),
        hall: awake && some(13, 0.18),
        office: between(h, 8.3, 16.1) ? some(14, 0.8) : between(h, 16.2, 18.4) && some(14, 0.9),
        kids: awake && between(h, 15.4, 19.9) && some(15, 0.8),
        bathroom: between(h, 6.4, 7.5) && some(16, 0.7),
        landing: awake && some(17, 0.08),
    };
}

// ---------- music ----------

const TRACKS = [
    {title: 'Saltwater Hours', artist: 'Quiet Harbour', album: 'Low Tide Letters', cover: 'low-tide-letters', duration: 224},
    {title: 'Paper Lanterns', artist: 'Quiet Harbour', album: 'Low Tide Letters', cover: 'low-tide-letters', duration: 198},
    {title: 'Northbound Again', artist: 'Mira Tolland', album: 'Atlas of Small Places', cover: 'atlas-of-small-places', duration: 251},
    {title: 'Glasshouse', artist: 'The Velvet Meridian', album: 'Slow Weather', cover: 'slow-weather', duration: 187},
    {title: 'Half-Light Parade', artist: 'Mira Tolland', album: 'Atlas of Small Places', cover: 'atlas-of-small-places', duration: 233},
    {title: 'Copper and Rain', artist: 'The Velvet Meridian', album: 'Slow Weather', cover: 'slow-weather', duration: 262},
];
const PLAYLIST_SECONDS = TRACKS.reduce((s, t) => s + t.duration, 0);

function nowPlaying(date, offset) {
    let s = (Math.floor(date / 1000) + offset) % PLAYLIST_SECONDS;
    for (const t of TRACKS) {
        if (s < t.duration) return {...t, position: s};
        s -= t.duration;
    }
    return {...TRACKS[0], position: 0};
}

// ---------- everything, as topics ----------

const fmtClock = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
const iso = date => new Date(date).toISOString();

/** Downsample the day's walk to points of [time, value] for the history charts. */
function history(series, midnight, pick, every = 3, digits = 2) {
    const out = [];
    for (let i = 0; i < series.length; i += every) out.push([midnight.getTime() + Math.round(series[i].t * HOUR), round(pick(series[i]), digits)]);
    const last = series.at(-1);
    out.push([midnight.getTime() + Math.round(last.t * HOUR), round(pick(last), digits)]);
    return out;
}

/**
 * Every topic of the home at `date`: a Map of topic → payload (string, number or an object sent as JSON).
 * @param {Date} date
 * @param {{assets?: string}} [o] assets: where the pictures are served ("/assets/global/showcase")
 */
export function world(date, {assets = '/assets/global/showcase'} = {}) {
    const {midnight, h} = dayOf(date);
    const t = new Map();
    const energy = energyDay(h);
    const e = energy.now;
    const s = energy.sum;

    // energy
    t.set('energy/status/solar/power', Math.round(e.solar * 1000));
    t.set('energy/status/house/power', Math.round(e.house * 1000));
    t.set('energy/status/grid/power', Math.round(e.grid * 1000));
    t.set('energy/status/battery/power', Math.round(e.battery * 1000));
    t.set('energy/status/battery/soc', Math.round(e.soc));
    t.set('energy/status/battery/state', e.battery > 0.02 ? 'charging' : e.battery < -0.02 ? 'discharging' : 'idle');
    t.set('energy/status/heat-pump/power', Math.round(e.heatPump * 1000));
    t.set('energy/status/wallbox/power', Math.round(e.car * 1000));
    t.set('energy/status/wallbox/connected', e.carHome ? 'true' : 'false');
    t.set('energy/status/wallbox/charging', e.car > 0 ? 'true' : 'false');
    t.set('energy/status/wallbox/mode', 'now');
    t.set('energy/status/wallbox/limit', 80);
    t.set('energy/status/wallbox/session', Math.round(s.car * 1000));
    t.set('energy/status/car/title', 'Family car');
    t.set('energy/status/car/soc', Math.round(e.carSoc));
    t.set('energy/status/car/range', Math.round(e.carSoc * 4.1));
    t.set('energy/status/today/solar', round(s.solar, 1));
    t.set('energy/status/today/consumption', round(s.load, 1));
    t.set('energy/status/today/import', round(s.gridIn, 1));
    t.set('energy/status/today/export', round(s.gridOut, 1));
    t.set('energy/status/today/car', round(s.car, 1));
    t.set('energy/status/today/heat-pump', round(s.heatPump, 1));
    const selfUse = s.solar > 0.05 ? clamp((s.solar - s.gridOut) / s.solar, 0, 1) : 0;
    const autarky = s.load > 0.05 ? clamp(1 - s.gridIn / s.load, 0, 1) : 0;
    t.set('energy/status/today/self-consumption', Math.round(selfUse * 100));
    t.set('energy/status/today/autarky', Math.round(autarky * 100));
    t.set('energy/status/today/cost', round(s.gridIn * 0.31 - s.gridOut * 0.08, 2));
    t.set('energy/status/history/power', {
        series: [
            {name: 'Solar', points: history(energy.series, midnight, p => p.solar)},
            {name: 'House', points: history(energy.series, midnight, p => p.house)},
        ],
    });
    t.set('energy/status/history/battery', {series: [{name: 'Battery', points: history(energy.series, midnight, p => p.soc, 3, 0)}]});
    t.set('energy/status/consumers', [
        {name: 'Wallbox', value: round(e.car, 2), unit: 'kW'},
        {name: 'Heat pump', value: round(e.heatPump, 2), unit: 'kW'},
        {name: 'Kitchen', value: round(1.9 * bump(h, 17.0, 18.1, 0.12) + 0.09, 2), unit: 'kW'},
        {name: 'Lights and media', value: round(0.35 * bump(h, 17.5, 23, 0.4) + 0.04, 2), unit: 'kW'},
        {name: 'Standby', value: 0.11, unit: 'kW'},
    ]);

    // water, heating
    t.set('heating/status/tank/temperature', round(47.5 + 6 * bump(h, 11.5, 16.5, 2) + 0.6 * wave(h, 0.9, 21), 1));
    t.set('heating/status/tank/level', Math.round(58 + 30 * bump(h, 11.5, 17.5, 2.5)));
    t.set('heating/status/flow/temperature', round(e.heatPump > 0 ? 34.5 + 0.8 * wave(h, 0.2, 22) : 27.3, 1));
    t.set('heating/status/return/temperature', round(e.heatPump > 0 ? 29.1 + 0.6 * wave(h, 0.2, 23) : 25.9, 1));
    t.set('heating/status/pressure', round(1.72 + 0.04 * wave(h, 2, 24), 2));
    t.set('heating/status/heat-pump/state', e.heatPump > 0 ? 'on' : 'off');
    t.set('heating/status/heat-pump/cop', round(e.heatPump > 0 ? 3.9 + 0.3 * wave(h, 0.6, 25) : 0, 1));
    t.set('heating/status/target', 35);
    t.set('heating/status/heat-pump/enabled', 'on');
    t.set('heating/status/boost', 'off');
    t.set('water/status/cistern/level', Math.round(71 - 6 * bump(h, 6.5, 22, 3)));
    t.set('water/status/today', Math.round(clamp((h - 6) * 19, 0, 320) + 24 * bump(h, 6.4, 24, 0.4)));

    // weather
    const outside = outsideAt(h);
    const condition = h < 7.3 || h > 18.4 ? 'clear-night' : between(h, 13.4, 14.3) ? 'cloudy' : 'partly-cloudy';
    t.set('weather/status/temperature', round(outside, 1));
    t.set('weather/status/feels-like', round(outside - 1.3, 1));
    t.set('weather/status/humidity', Math.round(72 - 14 * Math.sin(((h - 9.2) / 24) * 2 * Math.PI)));
    t.set('weather/status/wind', round(11 + 5 * wave(h, 1.1, 31), 0));
    t.set('weather/status/gust', round(19 + 7 * wave(h, 1.1, 32), 0));
    t.set('weather/status/pressure', Math.round(1016 + 2 * wave(h, 6, 33)));
    t.set('weather/status/rain', 0);
    t.set('weather/status/uv', Math.round(3 * bump(h, 10, 16, 2.5)));
    t.set('weather/status/condition', condition);
    t.set('weather/status/text', {'clear-night': 'Clear', 'cloudy': 'Cloudy', 'partly-cloudy': 'Partly cloudy'}[condition]);
    t.set('weather/status/sunrise', '07:24');
    t.set('weather/status/sunset', '18:09');
    t.set('weather/status/forecast', [
        {day: 'Thursday', text: 'Partly cloudy', high: 15, low: 7, rain: 10},
        {day: 'Friday', text: 'Rain', high: 12, low: 8, rain: 80},
        {day: 'Saturday', text: 'Cloudy', high: 13, low: 6, rain: 30},
        {day: 'Sunday', text: 'Sunny', high: 16, low: 5, rain: 0},
    ]);

    // rooms
    for (const key of Object.keys(ROOMS)) {
        const c = climateOf(key, h);
        t.set(`home/status/${key}/temperature`, c.temperature);
        t.set(`home/status/${key}/humidity`, c.humidity);
        t.set(`home/status/${key}/setpoint`, c.setpoint);
        t.set(`home/status/${key}/mode`, c.mode);
        t.set(`home/status/${key}/valve`, c.valve);
    }
    t.set('home/status/terrace/temperature', round(outside + 0.4, 1));
    const lights = lightsAt(h);
    let lightsOn = 0;
    for (const [key, [on, brightness]] of Object.entries(lights)) {
        t.set(`home/status/${key}`, on ? 'on' : 'off');
        t.set(`home/status/${key}/brightness`, on ? brightness : 0);
        if (on) lightsOn++;
    }
    const openings = openingsAt(h);
    for (const [key, state] of Object.entries(openings)) t.set(`home/status/${key}`, state);
    for (const [key, position] of Object.entries(blindsAt(h))) t.set(`home/status/${key}/position`, position);
    for (const [key, on] of Object.entries(presenceAt(h))) t.set(`home/status/${key}/motion`, on ? 'on' : 'off');
    t.set('home/status/hall/lock', h < 6.6 || h >= 22.3 || between(h, 8.2, 15.3) ? 'locked' : 'unlocked');
    t.set('home/status/summary/lights', lightsOn);
    t.set('home/status/summary/open', Object.values(openings).filter(v => v !== 'closed').length);
    t.set('home/status/mode', between(h, 8.2, 15.3) ? 'Away' : h >= 22.5 || h < 6.3 ? 'Night' : 'Home');
    t.set('home/status/alarm', between(h, 8.2, 15.3) ? 'armed_away' : h >= 22.5 || h < 6.3 ? 'armed_home' : 'disarmed');

    // appliances
    const washing = between(h, 10.2, 11.5), dish = between(h, 19.4, 21.1), drying = between(h, 16.9, 18.3);
    t.set('home/status/utility/leak', 'off');
    t.set('home/status/utility/washer', washing ? 'on' : 'off');
    t.set('home/status/utility/washer/remaining', washing ? Math.round((11.5 - h) * 3600) : 0);
    t.set('home/status/utility/dryer', drying ? 'on' : 'off');
    t.set('home/status/utility/dryer/remaining', drying ? Math.round((18.3 - h) * 3600) : 0);
    t.set('home/status/utility/dryer/progress', drying ? Math.round(((h - 16.9) / 1.4) * 100) : 0);
    t.set('home/status/kitchen/dishwasher', dish ? 'on' : 'off');
    t.set('home/status/kitchen/oven', between(h, 17.0, 18.1) ? 'on' : 'off');
    t.set('home/status/kitchen/oven/temperature', between(h, 17.0, 18.1) ? Math.round(Math.min(200, 24 + (h - 17) * 60 * 9)) : 24);
    t.set('home/status/kitchen/fridge/temperature', round(4.6 + 0.5 * wave(h, 0.4, 41), 1));
    t.set('home/status/living/tv', between(h, 19.6, 22.4) ? 'on' : 'off');
    t.set('home/status/kitchen/coffee', between(h, 6.5, 7.6) || between(h, 15.2, 15.5) ? 'on' : 'off');
    const vacuum = between(h, 9.5, 10.4) ? 'cleaning' : between(h, 10.4, 10.5) ? 'returning' : 'docked';
    t.set('home/status/vacuum/state', vacuum);
    t.set('home/status/vacuum/battery', vacuum === 'docked' ? Math.round(clamp(52 + (h - 10.5) * 22, 52, 100)) : Math.round(100 - (h - 9.5) * 50));
    t.set('home/status/vacuum/area', vacuum === 'docked' ? 64 : Math.round((h - 9.5) * 70));
    t.set('home/status/living/air/co2', Math.round(560 + 240 * bump(h, 16.8, 23, 2) + 30 * wave(h, 0.5, 42)));
    t.set('home/status/living/air/pm25', Math.round(6 + 3 * wave(h, 0.7, 43) + 3));
    t.set('home/status/garden/soil', Math.round(47 + 3 * wave(h, 5, 44)));
    t.set('home/status/garden/light', Math.round(e.solar * 9800));
    t.set('home/status/garden/irrigation', 'off');
    t.set('home/status/office/plant/moisture', Math.round(41 - 3 * wave(h, 6, 45)));
    t.set('home/status/office/plant/light', Math.round(1700 + e.solar * 5200));
    t.set('home/status/office/plant/temperature', climateOf('office', h).temperature);
    t.set('home/status/office/plant/conductivity', 640);

    // music: the living room speaker plays from the afternoon on, the kitchen radio is paused
    const playing = between(h, 15.5, 22.3);
    const track = nowPlaying(date, 37);
    const speaker = 'home/status/living/speaker';
    t.set(`${speaker}/state`, playing ? 'play' : 'pause');
    t.set(`${speaker}/title`, track.title);
    t.set(`${speaker}/artist`, track.artist);
    t.set(`${speaker}/album`, track.album);
    t.set(`${speaker}/source`, 'Home library');
    t.set(`${speaker}/artwork`, `${assets}/covers/${track.cover}.svg`);
    t.set(`${speaker}/position`, playing ? track.position : 0);
    t.set(`${speaker}/duration`, track.duration);
    t.set(`${speaker}/volume`, 34);
    t.set(`${speaker}/mute`, 'false');
    t.set(`${speaker}/shuffle`, 'false');
    t.set(`${speaker}/repeat`, 'all');
    const radio = 'home/status/kitchen/radio';
    t.set(`${radio}/state`, 'pause');
    t.set(`${radio}/title`, 'Morning Edition');
    t.set(`${radio}/artist`, 'Harbour Radio 104.2');
    t.set(`${radio}/album`, 'Internet radio');
    t.set(`${radio}/artwork`, `${assets}/covers/harbour-radio.svg`);
    t.set(`${radio}/volume`, 22);
    t.set(`${radio}/mute`, 'false');

    // the heating plan of the living room, as the schedule editor reads and writes it
    const weekday = [{from: '06:00', to: '08:30', value: 21.5}, {from: '16:00', to: '22:30', value: 21.5}];
    const weekend = [{from: '07:30', to: '23:00', value: 21.5}];
    t.set('heating/status/schedule/living', {
        type: 'number', default: 18, exceptions: [],
        week: {mon: weekday, tue: weekday, wed: [{from: '06:00', to: '22:30', value: 21.5}], thu: weekday, fri: [{from: '06:00', to: '08:30', value: 21.5}, {from: '14:00', to: '23:30', value: 22}], sat: weekend, sun: weekend},
    });

    // where people are: two invented walks in Greenwich Park, London — a public place, nobody's home
    const walk = (cx, cy, r, phase) => {
        const a = (h / 24) * 2 * Math.PI * 9 + phase;
        return {lat: round(cy + r * 0.6 * Math.sin(a), 5), lon: round(cx + r * Math.cos(a), 5)};
    };
    const tst = Math.floor(date.getTime() / 1000);
    t.set('owntracks/alex/phone', {_type: 'location', tid: 'AL', ...walk(-0.0016, 51.4769, 0.0022, 0), tst, batt: 71, acc: 8});
    t.set('owntracks/sam/phone', {_type: 'location', tid: 'SA', ...walk(0.0034, 51.4792, 0.0016, 2), tst, batt: 54, acc: 12});
    t.set('home/status/people/alex', between(h, 8.2, 16.58) ? 'away' : 'home');
    t.set('home/status/people/sam', between(h, 8.6, 15.3) ? 'away' : 'home');
    t.set('home/status/people/count', (between(h, 8.2, 16.58) ? 0 : 1) + (between(h, 8.6, 15.3) ? 0 : 1) + (between(h, 8.0, 15.4) ? 0 : 1));

    t.set('home/status/time', fmtClock(h));
    t.set('home/status/updated', iso(date));
    return t;
}

/** A line for the console of the gallery: one reading, as a bridge would log it. */
export function logLine(date, n) {
    const topics = [...world(date)].filter(([topic, value]) => typeof value !== 'object' && /temperature|power|humidity|motion|co2|soc/.test(topic) && !topic.includes('today'));
    const [topic, value] = topics[Math.floor(hash(n, 99) * topics.length)];
    return `${topic.replace(/^\w+\/status\//, '')} ${value}`;
}

export {ROOMS, TRACKS, hash, wave, bump, clamp, round, dayOf, energyDay, HOUR};
