/* global feezal */
import {FeezalElement, feezalBaseStyles, html, css, feezalBoolean} from '@feezal/feezal-element';
import {currentLocale} from '@feezal/feezal-element/feezal-locale.js';
import '@feezal/feezal-element/feezal-topic-input.js';
import {LitElement} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {tierShadows, runProbe} from './runtime/tiers.js';
import {parseBindings, serializeBindings, DeviceBinding, summarize, summaryText, parseRange, devicesOfRoom, FN, autoBind, bindEntity,
    stampToAttrs, candidateNodes, proposeNode, nextDeviceId, entityArea, functionOf, nodesOf, setNodes, pieceOwner, NODE_KINDS, suits, isAwning, drivesAwning} from './bindings.js';
import {readPlan, fetchModel, webgl2Available} from './runtime/plan.js';
import {planView, stateText} from './plan-view.js';
import {dateText, daysText, word, isBags, CYCLE, COLLECTION_TIME} from './collection.js';
import {FLOOR_KINDS, FLOOR_TONES, parseFloors, formatFloors, parseChoice, formatChoice, roomFloor} from './runtime/floors.js';

/**
 * feezal-element-basic-house-3d — "SourHouse 3D" in the palette: a house in 3D, from SourHouse3D, a Sweet
 * Home 3D plan or any GLB.
 *
 * Two states: the *House* (all storeys stacked, seen at an angle) and a *Storey* (the storeys above lift away
 * and fade, the ceilings go, the camera swings to a view from above). A storey is chosen in the bar or by a
 * tap on it. The views of the house and of each storey can be saved in the editor; free orbit is an option
 * (off by default; "mouse" keeps touch screens tap-only).
 *
 * The model is a GLB in the site's assets. The editor imports a Sweet Home 3D file (.sh3d) into the house
 * format (format.js) in a Web Worker — walls, floors and ceilings built from the plan, the furniture simplified
 * to a triangle budget for wall tablets — and stores the result as an asset; any other GLB is shown as it is
 * (the plain mode).
 *
 * three.js is loaded on demand (runtime/house-view.js), so a dashboard without this element never fetches it.
 * The view renders on demand: frames only while something moves.
 */

const QUALITY_KEY = 'feezal-house-3d-quality';
const SHADOWS_KEY = 'feezal-house-3d-shadows';
const PROBE_KEY = 'feezal-house-3d-probe';
const DEVICE_EVENT = 'feezal-house-3d-device'; // on window: the device's setting changed (every house follows)
const QUALITIES = ['low', 'medium', 'high'];
const LAYERS = ['lights', 'temperature', 'presence', 'none'];
const LAYER_NAMES = {lights: 'Lights', temperature: 'Temperature', presence: 'Presence', none: 'None'};
// the colours the view takes from the theme: the element's own variables, then theme roles for states
const COLOR_ROLES = {
    wall: '--feezal-house-3d-wall-color', floor: '--feezal-house-3d-floor-color', furniture: '--feezal-house-3d-furniture-color',
    opening: '--feezal-house-3d-opening-color', accent: '--feezal-house-3d-accent-color', light: '--feezal-house-3d-light-color',
    cold: '--feezal-house-3d-cold-color', comfort: '--feezal-house-3d-comfort-color', warm: '--feezal-house-3d-warm-color',
    warning: '--warning-color', error: '--error-color',
};
const LONG_PRESS_MS = 550;
const DAY_CHECK_MS = 60 * 60 * 1000; // at most this long until the clock is read again: a device may have slept
const LONG_PRESS_HINT = 'Tap a lamp or device to switch it, a room to open its panel; hold for details.';
const TUNE_ICON = 'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z';

let _runtime = null;
/** Load the three.js side once. */
function loadRuntime() {
    _runtime ||= import('./runtime/house-view.js');
    return _runtime;
}

/** The quality tier stored for this device (chosen in the element's settings menu), or null. */
export function deviceQuality() {
    try {
        const q = globalThis.localStorage?.getItem(QUALITY_KEY);
        return QUALITIES.includes(q) ? q : null;
    } catch {
        return null;
    }
}

export function setDeviceQuality(q) {
    try {
        if (QUALITIES.includes(q)) globalThis.localStorage?.setItem(QUALITY_KEY, q);
        else globalThis.localStorage?.removeItem(QUALITY_KEY);
    } catch { /* storage blocked: the attribute decides */ }
}

/** This device's shadow setting: 'auto' (the tier decides), 'on' (also on medium), 'off'. */
export function deviceShadows() {
    try {
        const v = globalThis.localStorage?.getItem(SHADOWS_KEY);
        return v === 'on' || v === 'off' ? v : 'auto';
    } catch {
        return 'auto';
    }
}

export function setDeviceShadows(v) {
    try {
        if (v === 'on' || v === 'off') globalThis.localStorage?.setItem(SHADOWS_KEY, v);
        else globalThis.localStorage?.removeItem(SHADOWS_KEY);
    } catch { /* storage blocked */ }
}

/** The last result of the tier probe on this device ({quality, shadows, lowPixelRatio, fps, at, size, dpr}), or null. */
export function deviceProbe() {
    try {
        const v = JSON.parse(globalThis.localStorage?.getItem(PROBE_KEY) || 'null');
        return v && typeof v === 'object' && v.v === 1 ? v : null;
    } catch {
        return null;
    }
}

export function setDeviceProbe(rec) {
    try {
        if (rec) globalThis.localStorage?.setItem(PROBE_KEY, JSON.stringify({v: 1, ...rec}));
        else globalThis.localStorage?.removeItem(PROBE_KEY);
    } catch { /* storage blocked */ }
}

/** The pixel ratio of the low tier on this device: below 1 where the probe found it bound by the pixels it fills. */
export function deviceLowPixelRatio() {
    const r = deviceProbe()?.lowPixelRatio;
    return r > 0 && r <= 1 ? r : 1;
}

let _probeRun = null; // one probe per page at a time; the other houses wait for its result

/**
 * Measure this device on a loaded view and store the tier it calls for (quality, shadows on medium, the low tier's
 * pixel ratio). Every house on the page follows. Resolves to the stored result.
 */
export async function probeDevice(view) {
    if (_probeRun) return _probeRun;
    _probeRun = (async () => {
        await view.whenVisible();
        const res = await runProbe(c => view.measure(c));
        const rec = {...res, at: new Date().toISOString(), size: [view.container.clientWidth, view.container.clientHeight], dpr: globalThis.devicePixelRatio || 1};
        setDeviceProbe(rec);
        setDeviceQuality(res.quality);
        // "auto" lets high keep its shadows should the user pick it later; "on" is the medium tier's opt-in
        setDeviceShadows(res.quality === 'medium' && res.shadows ? 'on' : 'auto');
        return deviceProbe();
    })();
    try {
        return await _probeRun;
    } finally {
        _probeRun = null;
        globalThis.dispatchEvent?.(new CustomEvent(DEVICE_EVENT));
    }
}

/** Is a probe running on this page? */
export function probeRunning() {
    return !!_probeRun;
}

/** The tier to use: an explicit attribute value, else this device's choice, else low. */
export function resolveQuality(attr) {
    if (QUALITIES.includes(attr)) return attr;
    return deviceQuality() || 'low';
}

export function parseCameras(value) {
    if (!value) return {};
    try {
        const v = JSON.parse(value);
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch {
        return {};
    }
}

class FeezalElementBasicHouse3d extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'SourHouse 3D', category: 'Basic', color: '#4a6080', icon: 'house'},
            description: 'A house in 3D, built with SourHouse3D and exported there as "3D house for feezal" — it shows any other GLB model as well. ' +
                'Shows the whole house or one storey from above, with an animated swing between them. ' +
                'Renders only while something moves, so a wall tablet showing a still house stays idle.',
            links: [{label: 'SourHouse3D', url: 'https://github.com/feezal/SourHouse3D'}],
            inspector: 'feezal-element-basic-house-3d-inspector',
            attributes: [
                {name: 'src', type: 'asset', accept: ['glb'],
                    help: 'The model: a house exported from SourHouse3D (use "Import" in the inspector; Sweet Home 3D files can still be imported there, too) or any GLB file.'},
                {name: 'start', type: 'string', default: 'house',
                    help: 'What to show first: "house", or the id of a storey.'},
                {name: 'orbit', type: 'select', options: ['off', 'mouse', 'on'], default: 'off',
                    help: 'Free orbit with drag and zoom: off (only the saved views), mouse (only where the main pointer is a mouse; touch screens stay tap-only), on.'},
                {name: 'mode', type: 'select', options: ['auto', '2d'], default: 'auto',
                    help: 'auto: the house in 3D where the browser can draw it (WebGL 2), else its floor plan; 2d: always the floor plan — for e-ink panels and devices too weak for 3D.'},
                {name: 'quality', type: 'select', options: ['device', 'low', 'medium', 'high'], default: 'device',
                    help: 'Rendering quality. "device": what was chosen on this device in the element\'s settings menu, else low. Low draws at pixel ratio 1 without anti-aliasing and suits cheap wall tablets.'},
                {name: 'look', type: 'select', options: ['auto', 'clay', 'colors', 'natural'], default: 'auto',
                    help: 'clay: one colour per part, from the theme; colors: the colours of the model; natural: the model\'s colours, a floor per room (wood, tiles, lawn … — see "floors"), white walls, a warm sun and a soft ground around the house; auto: natural for a house exported from SourHouse3D, clay for one imported from Sweet Home 3D, the model\'s own materials for any other GLB.'},
                {name: 'floors', type: 'string', default: '',
                    help: 'The floors of the natural look, as JSON: {"storeys": {"<storey id>": "<floor>"}, "rooms": {"<room id>": "<floor>"}}. A floor is a kind (wood, planks, tile, stone, concrete, paving, grass, gravel, soil, water, carpet, plain, or auto: as drawn in the house file, else guessed from the room\'s name), optionally with a tone: "planks:dark", "tile:light", "auto:dark", "wood:#8a6a4a". A room\'s floor wins over its storey\'s. Set it in the inspector under "Floors".'},
                {name: 'furniture', type: 'boolean', default: true, help: 'Show the furniture.'},
                {name: 'outdoor', type: 'boolean', default: true, help: 'Show what stands outside the rooms (garden, trees, fences).'},
                {name: 'storey-bar', type: 'select', options: ['left', 'right', 'bottom', 'none'], default: 'left',
                    help: 'Where the buttons for the house and its storeys sit.'},
                {name: 'show-settings', type: 'boolean', default: true,
                    help: 'A small settings button in the corner, where the quality can be chosen for the device the dashboard runs on.'},
                {name: 'idle-return', type: 'number', default: 0, min: 0,
                    help: 'Seconds after the last touch before the view returns to the house (0: never).'},
                {name: 'auto-rotate', type: 'boolean', default: false,
                    help: 'Turn the model slowly. It then renders all the time — not for wall tablets.'},
                {name: 'cameras', type: 'string',
                    help: 'The saved views (set with "Save view" in the inspector).'},
                {name: 'bindings', type: 'string',
                    help: 'Which device belongs to which room, lamp, door or window (set in the inspector under "Devices").'},
                {name: 'layer', type: 'select', options: LAYERS, default: 'lights',
                    help: 'What colours the rooms: the lights that are on, the temperature, presence, or nothing. Can be changed on the dashboard in the settings menu.'},
                {name: 'temperature-range', type: 'string', default: '18,24',
                    help: 'The temperature layer: the coldest and the warmest value, e.g. "18,24". Below is cold, above is warm.'},
                {name: 'sun', type: 'select', options: ['auto', 'real', 'fixed'], default: 'auto',
                    help: 'real: the sun stands where it stands now, from the place in the plan\'s compass (night darkens the house); fixed: always from the south-west; auto: real when the plan has a place.'},
                {name: 'summary', type: 'boolean', default: true,
                    help: 'A short summary in the corner (lights on, windows open, doors unlocked) with "All off" for the house or the storey shown.'},
                {name: 'panel-family', type: 'select', options: ['glass', 'metro', 'circle', 'material', 'eink'], default: 'glass',
                    help: 'The cards of the room panel: the element family the devices are bound with in the inspector.'},
            ],
            styles: [
                'top', 'left', 'width', 'height',
                {property: '--feezal-house-3d-background', type: 'color', default: 'transparent', help: 'Background behind the house.'},
                {property: '--feezal-house-3d-wall-color', type: 'color', default: 'var(--card-background-color)', help: 'Walls and ceilings.'},
                {property: '--feezal-house-3d-floor-color', type: 'color', default: 'var(--secondary-background-color)', help: 'Floors.'},
                {property: '--feezal-house-3d-furniture-color', type: 'color', default: 'var(--disabled-text-color)', help: 'Furniture.'},
                {property: '--feezal-house-3d-opening-color', type: 'color', default: 'var(--secondary-text-color)', help: 'Doors and windows.'},
                {property: '--feezal-house-3d-accent-color', type: 'color', default: 'var(--primary-color)', help: 'The selected storey, glass, highlights, open doors and windows, presence.'},
                {property: '--feezal-house-3d-light-color', type: 'color', default: 'var(--warning-color)', help: 'Lamps that are on (when the lamp has no colour of its own).'},
                {property: '--feezal-house-3d-cold-color', type: 'color', default: 'var(--info-color)', help: 'The temperature layer: cold.'},
                {property: '--feezal-house-3d-comfort-color', type: 'color', default: 'var(--success-color)', help: 'The temperature layer: comfortable.'},
                {property: '--feezal-house-3d-warm-color', type: 'color', default: 'var(--error-color)', help: 'The temperature layer: warm.'},
            ],
            restrict: {minWidth: 120, minHeight: 90},
            defaultStyle: {width: '480px', height: '360px'},
        };
    }

    static properties = {
        src: {type: String, reflect: true},
        start: {type: String, reflect: true},
        orbit: {type: String, reflect: true},
        quality: {type: String, reflect: true},
        mode: {type: String, reflect: true},
        look: {type: String, reflect: true},
        floors: {type: String, reflect: true},
        furniture: {type: Boolean, reflect: true, converter: feezalBoolean},
        outdoor: {type: Boolean, reflect: true, converter: feezalBoolean},
        storeyBar: {type: String, reflect: true, attribute: 'storey-bar'},
        showSettings: {type: Boolean, reflect: true, attribute: 'show-settings', converter: feezalBoolean},
        idleReturn: {type: Number, reflect: true, attribute: 'idle-return'},
        autoRotate: {type: Boolean, reflect: true, attribute: 'auto-rotate', converter: feezalBoolean},
        cameras: {type: String, reflect: true},
        bindings: {type: String, reflect: true},
        layer: {type: String, reflect: true},
        temperatureRange: {type: String, reflect: true, attribute: 'temperature-range'},
        sun: {type: String, reflect: true},
        summary: {type: Boolean, reflect: true, converter: feezalBoolean},
        panelFamily: {type: String, reflect: true, attribute: 'panel-family'},
        _status: {state: true}, // 'empty' | 'loading' | 'ready' | 'error' | 'nowebgl'
        _error: {state: true},
        _storeys: {state: true},
        _state: {state: true},
        _menu: {state: true},
        _cameraEdit: {state: true},
        _picking: {state: true},
        _panel: {state: true},
        _confirm: {state: true},
        _layer: {state: true},
        _tick: {state: true},
        _probing: {state: true},
    };

    static styles = [feezalBaseStyles, css`
        :host {
            display: block;
            position: relative;
            box-sizing: border-box;
            overflow: hidden;
            background: var(--feezal-house-3d-background, transparent);
            --feezal-house-3d-wall-color: var(--card-background-color);
            --feezal-house-3d-floor-color: var(--secondary-background-color);
            --feezal-house-3d-furniture-color: var(--disabled-text-color);
            --feezal-house-3d-opening-color: var(--secondary-text-color);
            --feezal-house-3d-accent-color: var(--primary-color);
            --feezal-house-3d-light-color: var(--warning-color);
            --feezal-house-3d-cold-color: var(--info-color);
            --feezal-house-3d-comfort-color: var(--success-color);
            --feezal-house-3d-warm-color: var(--error-color);
        }
        .stage { position: absolute; inset: 0; outline: none; }
        .bar {
            position: absolute; display: flex; gap: 4px; z-index: 1;
            max-height: calc(100% - 16px); max-width: calc(100% - 16px); overflow: auto;
        }
        .bar.left { left: 8px; top: 8px; flex-direction: column; }
        .bar.right { right: 8px; top: 8px; flex-direction: column; }
        .bar.bottom { left: 50%; bottom: 8px; transform: translateX(-50%); flex-direction: row; }
        .bar button, .settings, .menu button {
            font: inherit; font-size: 13px; cursor: pointer;
            padding: 6px 10px; border-radius: 6px;
            color: var(--primary-text-color);
            background: color-mix(in srgb, var(--card-background-color) 88%, transparent);
            border: 1px solid var(--divider-color);
            white-space: nowrap; text-align: left;
        }
        .bar button[aria-pressed="true"] {
            border-color: var(--feezal-house-3d-accent-color);
            background: color-mix(in srgb, var(--feezal-house-3d-accent-color) 18%, var(--card-background-color));
        }
        .settings {
            position: absolute; right: 8px; bottom: 8px; z-index: 2; padding: 4px;
            line-height: 0; color: var(--secondary-text-color);
        }
        .settings svg { width: 18px; height: 18px; }
        .menu {
            position: absolute; right: 8px; bottom: 44px; z-index: 2; display: flex; flex-direction: column; gap: 4px;
            padding: 6px; border-radius: 8px; border: 1px solid var(--divider-color);
            background: var(--card-background-color); color: var(--primary-text-color); font-size: 12px;
        }
        .menu .title { color: var(--secondary-text-color); padding: 2px 4px; }
        .menu button[aria-checked="true"] { border-color: var(--feezal-house-3d-accent-color); }
        .placeholder {
            position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 8px;
            box-sizing: border-box; padding: 12px; text-align: center;
            font-size: 13px; color: var(--secondary-text-color);
            border: 1px dashed var(--divider-color); border-radius: 6px;
            background: color-mix(in srgb, var(--secondary-text-color) 6%, transparent);
        }
        .editing.picking { display: flex; gap: 8px; align-items: center; }
        .editing .pick-done { font: inherit; padding: 2px 8px; border-radius: 4px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); cursor: pointer; }
        .plan-svg .piece.picked .mark { stroke: var(--feezal-house-3d-accent-color); stroke-width: 4px; }
        .plan-svg.picking .piece { cursor: pointer; }
        .editing {
            position: absolute; left: 50%; top: 8px; transform: translateX(-50%); z-index: 2;
            font-size: 12px; padding: 4px 8px; border-radius: 6px;
            color: var(--primary-text-color); background: var(--card-background-color);
            border: 1px solid var(--feezal-house-3d-accent-color);
        }
        .probe { position: absolute; width: 0; height: 0; overflow: hidden; visibility: hidden; }
        button:focus-visible { outline: 2px solid var(--feezal-house-3d-accent-color); outline-offset: 1px; }
        .rooms {
            position: absolute; left: 8px; bottom: 8px; z-index: 2; display: flex; flex-wrap: wrap; gap: 4px;
            max-width: calc(100% - 64px); padding: 4px; border-radius: 8px;
            background: color-mix(in srgb, var(--card-background-color) 92%, transparent); border: 1px solid var(--divider-color);
        }
        .rooms.above-bar { bottom: 52px; }
        /* reachable by Tab, seen only while the keyboard is in it */
        .rooms:not(:focus-within) { clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; padding: 0; border: 0; }
        .rooms .title { width: 100%; font-size: 11px; color: var(--secondary-text-color); padding: 0 2px; }
        .rooms button {
            font: inherit; font-size: 12px; cursor: pointer; padding: 4px 8px; border-radius: 6px;
            color: var(--primary-text-color); background: var(--card-background-color); border: 1px solid var(--divider-color);
        }
        /* the labels of refuse bins that are due (runtime/labels.js; the plan draws its own) */
        .due-labels { position: absolute; inset: 0; overflow: hidden; pointer-events: none; line-height: 1.5; }
        .due {
            position: absolute; left: 0; top: 0; pointer-events: auto; cursor: pointer; font: inherit; font-weight: 600;
            display: flex; flex-direction: column; align-items: flex-start; margin: 0; padding: 0.2em 0.7em; white-space: nowrap;
            color: var(--primary-text-color); background: var(--card-background-color);
            border: 1px solid var(--divider-color); border-radius: 1.1em;
            box-shadow: 0 1px 4px color-mix(in srgb, var(--primary-text-color) 30%, transparent);
        }
        .due.soon { border: 2px solid var(--feezal-house-3d-accent-color); }
        .due.bare { padding: 0; border: 0; border-radius: 50%; }
        .due > span { display: flex; align-items: center; gap: 0.4em; }
        .due svg { display: block; width: 2.1em; height: 2.1em; }
        .due circle, .plan-svg .due-ring circle { fill: none; stroke-width: 4; }
        .due .track, .plan-svg .due-ring .track { stroke: var(--divider-color); }
        .due .left, .plan-svg .due-ring .left { stroke: var(--feezal-house-3d-accent-color); }
        .due text { font-size: 19px; font-weight: 700; fill: currentColor; text-anchor: middle; dominant-baseline: central; }
        .plan-svg .due-label { cursor: pointer; }
        .plan-svg .due-label rect { fill: var(--card-background-color); stroke: var(--feezal-house-3d-accent-color); stroke-width: 1.5px; vector-effect: non-scaling-stroke; }
        .plan-svg .due-label text { fill: var(--primary-text-color); font-weight: 600; font-family: inherit; dominant-baseline: central; }
        .plan-svg .due-ring .disc { fill: var(--card-background-color); }
        .plan-svg .due-ring text { font-weight: 700; text-anchor: middle; }
        .plan-svg .fill { fill: var(--feezal-house-3d-accent-color); fill-opacity: 0.45; pointer-events: none; }
        .plan-svg .piece.away { opacity: 0.3; }
        .plan-wrap { position: absolute; inset: 0; }
        .plan { position: absolute; inset: 0; box-sizing: border-box; padding: 8px; display: flex; gap: 8px; }
        .plan.one > svg { width: 100%; height: 100%; }
        .plan.all { flex-wrap: wrap; align-content: stretch; justify-content: center; }
        .storey-card {
            flex: 1 1 160px; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 4px;
            padding: 6px; border-radius: 6px; cursor: pointer; font: inherit; font-size: 12px;
            color: var(--primary-text-color); background: transparent; border: 1px solid var(--divider-color);
        }
        .storey-card .caption { flex: none; }
        .storey-card svg { flex: 1; width: 100%; min-height: 0; }
        .storey-card:focus { outline: 2px solid var(--feezal-house-3d-accent-color); outline-offset: 1px; }
        .plan-svg .room .base {
            fill: var(--feezal-house-3d-floor-color); stroke: var(--feezal-house-3d-opening-color);
            stroke-width: 2px; vector-effect: non-scaling-stroke;
        }
        .plan-svg .room .tint, .plan-svg .name, .plan-svg .glow, .plan-svg .furniture, .plan-svg .blind { pointer-events: none; }
        .plan-svg .name { fill: var(--secondary-text-color); text-anchor: middle; dominant-baseline: middle; font-family: inherit; }
        .plan-svg .furniture { fill: none; stroke: var(--feezal-house-3d-furniture-color); stroke-width: 1px; vector-effect: non-scaling-stroke; }
        .plan-svg .piece .mark {
            fill: var(--feezal-house-3d-furniture-color); stroke: var(--feezal-house-3d-opening-color);
            stroke-width: 1px; vector-effect: non-scaling-stroke;
        }
        .plan-svg .piece.door .mark, .plan-svg .piece.window .mark { fill: var(--feezal-house-3d-wall-color); }
        .plan-svg .piece.light .mark { fill: var(--feezal-house-3d-wall-color); }
        .plan-svg .piece.open .mark, .plan-svg .piece.on:not(.light) .mark { fill: var(--feezal-house-3d-accent-color); }
        .plan-svg .piece.unlocked .mark { stroke: var(--warning-color); stroke-width: 3px; }
        .plan-svg .piece.jammed .mark { stroke: var(--error-color); stroke-width: 3px; }
        .plan-svg .awning .reach { fill: none; stroke: var(--feezal-house-3d-opening-color); stroke-width: 1px; stroke-dasharray: 4 4; vector-effect: non-scaling-stroke; pointer-events: none; }
        .plan-svg .piece.awning .mark { fill-opacity: 0.75; }
        .plan-svg .blind { fill: var(--feezal-house-3d-opening-color); }
        .plan-svg .bound, .plan-svg .room[role="button"] { cursor: pointer; }
        .plan-svg [tabindex="0"]:focus { outline: none; }
        .plan-svg .room:focus .base { stroke: var(--feezal-house-3d-accent-color); stroke-width: 4px; }
        .plan-svg .piece:focus .mark { stroke: var(--feezal-house-3d-accent-color); stroke-width: 4px; }
        .plan-empty { margin: auto; color: var(--secondary-text-color); font-size: 13px; }
        .measuring {
            position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); z-index: 2;
            font-size: 12px; padding: 4px 8px; border-radius: 6px; white-space: nowrap;
            color: var(--secondary-text-color); background: var(--card-background-color); border: 1px solid var(--divider-color);
        }
        .summary {
            position: absolute; right: 8px; top: 8px; z-index: 1; display: flex; gap: 6px; align-items: center;
            max-width: calc(100% - 140px); flex-wrap: wrap; justify-content: flex-end;
            padding: 4px 6px 4px 10px; border-radius: 6px; font-size: 12px;
            color: var(--primary-text-color); border: 1px solid var(--divider-color);
            background: color-mix(in srgb, var(--card-background-color) 88%, transparent);
        }
        .summary button, .panel button, .confirm button {
            font: inherit; font-size: 12px; cursor: pointer; padding: 4px 10px; border-radius: 6px;
            color: var(--primary-text-color); background: var(--card-background-color); border: 1px solid var(--divider-color);
        }
        .summary .quiet { color: var(--secondary-text-color); }
        .panel {
            position: absolute; top: 0; right: 0; bottom: 0; z-index: 3; width: min(340px, 85%);
            display: flex; flex-direction: column; box-sizing: border-box;
            color: var(--primary-text-color); background: var(--card-background-color);
            border-left: 1px solid var(--divider-color); box-shadow: -4px 0 16px color-mix(in srgb, var(--primary-text-color) 18%, transparent);
            animation: slide-in 220ms ease-out;
        }
        @keyframes slide-in { from { transform: translateX(100%); } to { transform: none; } }
        @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
        .panel header { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 12px; border-bottom: 1px solid var(--divider-color); }
        .panel header h2 { flex: 1; margin: 0; font-size: 15px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .panel-body { flex: 1; overflow: auto; padding: 8px; display: flex; flex-direction: column; gap: 8px; position: relative; }
        .panel-body > .card { position: relative; width: 100%; flex: none; }
        .panel-body > .row { display: flex; align-items: center; gap: 8px; padding: 6px 4px; border-bottom: 1px solid var(--divider-color); }
        .panel-body > .row .label { flex: 1; }
        .panel-body > .row .state { color: var(--secondary-text-color); }
        .panel-body > feezal-view { position: relative; display: block; flex: none; }
        .panel-body > .row.collection { flex-wrap: wrap; gap: 2px 8px; }
        .panel-body > .row.collection .label { flex: 1 1 100%; font-weight: 600; }
        .panel .empty { color: var(--secondary-text-color); font-size: 13px; padding: 8px 4px; }
        .confirm-wrap { position: absolute; inset: 0; z-index: 4; display: flex; align-items: center; justify-content: center;
            background: color-mix(in srgb, var(--primary-text-color) 25%, transparent); }
        .confirm { padding: 16px; border-radius: 8px; max-width: 80%; display: flex; flex-direction: column; gap: 12px; font-size: 14px;
            color: var(--primary-text-color); background: var(--card-background-color); border: 1px solid var(--divider-color); }
        .confirm .actions { display: flex; gap: 8px; justify-content: flex-end; }
        .confirm button.go { border-color: var(--feezal-house-3d-accent-color); color: var(--feezal-house-3d-accent-color); }
    `];

    constructor() {
        super();
        this.src = '';
        this.start = 'house';
        this.orbit = 'off';
        this.quality = 'device';
        this.mode = 'auto';
        this.look = 'auto';
        this.floors = '';
        this.furniture = true;
        this.outdoor = true;
        this.storeyBar = 'left';
        this.showSettings = true;
        this.idleReturn = 0;
        this.autoRotate = false;
        this.cameras = '';
        this.bindings = '';
        this.layer = 'lights';
        this.temperatureRange = '18,24';
        this.sun = 'auto';
        this.summary = true;
        this.panelFamily = 'glass';
        this._panel = null; // {room, piece, title}
        this._confirm = null; // {question, action, run}
        this._layer = null; // the layer chosen on the dashboard (this session), else the attribute
        this._tick = 0;
        this._probing = false;
        this._status = 'empty';
        this._error = '';
        this._storeys = [];
        this._state = 'house';
        this._menu = false;
        this._cameraEdit = false;
        this._picking = null; // "pick in the house": {label, nodes: Set, toggle(pieceId), done()}
        // non-reactive
        this._view = null;
        this._plan = null; // the floor plan, when the house is shown in 2D
        this._loadedSrc = null;
        this._loadToken = 0;
        this._idleTimer = null;
        this._live = []; // DeviceBinding[]
        this._liveDef = null;
        this._statesQueued = false;
        this._index = null;
        this._viewColors = {};
        this._stopEditorPointer = e => {
            // "adjust view" in the editor: the drag turns the camera, it must not move the element
            if (this._cameraEdit || this._picking) e.stopPropagation();
        };
        this._onDevice = () => this._applyDevice();
        this._dayTimer = null; // a refuse bin's label changes at midnight, without a message
        this._dayKey = '';
        this._onLocale = () => this._live.some(d => d.fn === FN.collection) && this._queueStates(); // their labels are words
        this._onSeen = () => document.visibilityState === 'visible' && this._checkDay();
        // the editor ends the interactive mode (Escape, another selection)
        this.addEventListener('feezal-interactive-end', () => {
            if (this._cameraEdit) this.cameraEdit = false;
            if (this._picking) this.endPick();
        });
    }

    /** The state shown: "house", a storey id, or "room:<id>" (the camera looks into a room). */
    get state() {
        return this._state;
    }

    /** The storey shown: the state's, or the storey of the room the camera looks into ("house": none). */
    get _storeyShown() {
        const st = this._state;
        if (typeof st === 'string' && st.startsWith('room:')) {
            const r = this._index?.room(st.slice(5));
            return r && r.storey != null ? this._storeys[r.storey]?.id ?? 'house' : 'house';
        }
        return st;
    }

    /** Go to the house or a storey (its id or the id of one of its levels); `view`: to this view of it, not its own. */
    setState(key, {animate = true, view = null} = {}) {
        if (this._plan) {
            const next = this._planState(key);
            if (next !== this._state) {
                this._state = next;
                this.dispatchEvent(new CustomEvent('feezal-house-3d-state', {bubbles: true, composed: true, detail: {state: next}}));
            }
            this._armIdle();
            return;
        }
        this._view?.setState(key, {animate, view});
    }

    /** The storey of the floor plan a key means (a storey's id or one of its levels'), else "house". */
    _planState(key) {
        // the plan has no room view: a room means its storey
        if (typeof key === 'string' && key.startsWith('room:')) key = this._index?.room(key.slice(5))?.level ?? 'house';
        const s = this._plan?.storeys.find(x => x.id === key || x.levels.includes(key));
        return s ? s.id : 'house';
    }

    /** Is the house shown (in 3D or as the floor plan)? */
    get _shown() {
        return this._status === 'ready' || this._status === 'plan';
    }

    /** The storeys of the loaded house: [{id, name}]. */
    get storeys() {
        return this._storeys;
    }

    /** The current camera as a view to save, or null without a model. */
    getCamera() {
        return this._view && this._status === 'ready' ? this._view.getCamera() : null;
    }

    /** Frames drawn so far (render on demand: this stays still while nothing moves). */
    get framesDrawn() {
        return this._view ? this._view.frames : 0;
    }

    /**
     * The editor's "adjust view" mode: orbit always on, and the element live on the canvas — it sets the editor's
     * interactive mode (`feezal-interactive`), so the canvas neither covers nor drags it. Fires
     * `feezal-house-3d-camera-edit` with {on} whenever it changes (the inspector follows it).
     */
    set cameraEdit(on) {
        const v = !!on;
        if (v === this._cameraEdit) return;
        this._cameraEdit = v;
        this.toggleAttribute('feezal-interactive', v);
        this._view?.setOptions({cameraEdit: v});
        this.dispatchEvent(new CustomEvent('feezal-house-3d-camera-edit', {detail: {on: v}}));
    }

    get cameraEdit() {
        return this._cameraEdit;
    }

    /**
     * The editor's "pick in the house" mode for one device: the element goes live on the canvas (the interactive
     * mode), the device's pieces are marked, and a tap on a piece calls `toggle(pieceId)` (the inspector adds or
     * removes it and calls `setPicked` with the new list). Escape, another selection or `endPick()` end it; `done()`
     * is called then. o: {label, nodes: [ids], toggle(pieceId), done()}.
     */
    startPick(o) {
        if (this._picking) this.endPick();
        this.cameraEdit = false;
        this._picking = {label: o.label || '', nodes: new Set(o.nodes || []), toggle: o.toggle, done: o.done};
        this.setAttribute('feezal-interactive', '');
        this._pushStates();
    }

    /** The pieces marked while picking. */
    setPicked(nodes) {
        if (!this._picking) return;
        this._picking = {...this._picking, nodes: new Set(nodes || [])};
        this._pushStates();
    }

    endPick() {
        const p = this._picking;
        if (!p) return;
        this._picking = null;
        this.removeAttribute('feezal-interactive');
        this._pushStates();
        p.done?.();
    }

    get picking() {
        return !!this._picking;
    }

    connectedCallback() {
        super.connectedCallback();
        globalThis.addEventListener?.(DEVICE_EVENT, this._onDevice);
        document.addEventListener('visibilitychange', this._onSeen);
        document.addEventListener('feezal-locale-change', this._onLocale);
        if (this.hasUpdated) this._ensureView();
        this._wireBindings();
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        globalThis.removeEventListener?.(DEVICE_EVENT, this._onDevice);
        document.removeEventListener('visibilitychange', this._onSeen);
        document.removeEventListener('feezal-locale-change', this._onLocale);
        this.cameraEdit = false;
        this.endPick();
        this._unwireBindings();
        clearTimeout(this._idleTimer);
        this._loadToken++;
        clearTimeout(this._restoreTimer);
        this._view?.dispose();
        this._view = null;
        this._plan = null;
        this._planRo?.disconnect();
        this._planRo = null;
        this._loadedSrc = null;
    }

    firstUpdated() {
        // inside the shadow root, so the editor's canvas listeners on the host never see an "adjust view" drag
        for (const t of ['pointerdown', 'mousedown', 'touchstart']) this.renderRoot.addEventListener(t, this._stopEditorPointer);
        this.renderRoot.addEventListener('keydown', e => this._onKey(e));
        // after this update has finished: _ensureView sets reactive state
        queueMicrotask(() => this._ensureView());
    }

    updated(changed) {
        super.updated(changed);
        if (changed.has('src') && changed.get('src') !== undefined) queueMicrotask(() => this._ensureView());
        if (changed.has('mode') && changed.get('mode') !== undefined) {
            // 3D ↔ floor plan: build the house again the other way, in the state it showed
            if (this._shown) this._resumeState = this._state;
            this._loadToken++;
            this._view?.dispose();
            this._view = null;
            this._plan = null;
            this._loadedSrc = null;
            queueMicrotask(() => this._ensureView());
        }
        if (this._panel) this._fillPanel();
        if (this._status === 'plan') this._planInsets();
        if (this._focusNext) {
            this.renderRoot.querySelector(this._focusNext)?.focus();
            this._focusNext = null;
        }
        // a new start view (the inspector's dropdown) is shown at once
        if (changed.has('start') && changed.get('start') !== undefined && this._shown) this.setState((this.start || 'house').trim());
        if (changed.has('layer') || changed.has('temperatureRange')) this._queueStates();
        if (!this._view) return;
        const o = {};
        if (changed.has('quality')) o.quality = resolveQuality(this.quality);
        if (changed.has('orbit')) o.orbit = this.orbit;
        if (changed.has('look')) o.look = this.look;
        if (changed.has('floors')) o.floors = this.floors;
        if (changed.has('furniture')) o.furniture = this.furniture;
        if (changed.has('outdoor')) o.outdoor = this.outdoor;
        if (changed.has('autoRotate')) o.autoRotate = this.autoRotate;
        if (Object.keys(o).length) this._view.setOptions(o);
        if (changed.has('cameras')) this._view.setCameras(parseCameras(this.cameras));
        if (changed.has('sun')) this._view.setOptions({sun: this.sun});
        if (changed.has('quality')) this._view.setOptions({shadows: this._shadows()});
    }

    willUpdate(changed) {
        if (changed.has('bindings') && this.isConnected) this._wireBindings();
    }

    // ---------- bindings ----------

    /** The parsed bindings. */
    get bindingDefs() {
        return parseBindings(this.bindings);
    }

    /** The live device bindings (DeviceBinding), for scripts and tests. */
    get devices() {
        return this._live;
    }

    /** The rooms and pieces of the loaded house (see bindings.js buildIndex), or null. */
    get houseIndex() {
        return this._index;
    }

    _wireBindings() {
        const raw = this.bindings || '';
        if (this._liveDef === raw && this._live.length) return;
        this._unwireBindings();
        this._liveDef = raw;
        const defs = parseBindings(raw);
        this._live = defs.devices.map(d => new DeviceBinding(d, () => this._queueStates()));
        if (this.__n37Paused) return;
        for (const d of this._live) d.connect();
        this._queueStates();
    }

    _unwireBindings() {
        for (const d of this._live) d.disconnect();
        this._live = [];
        this._liveDef = null;
        clearTimeout(this._dayTimer);
    }

    /** What the clock alone changes in the states: the days left until a collection, bags that are put out. */
    get _daysNow() {
        return JSON.stringify(this._live.filter(d => d.fn === FN.collection).map(d => d.state));
    }

    /** Has the day (or the hour) changed since the states were drawn? Then draw them; look again at the next change. */
    _checkDay() {
        if (!this._live.some(d => d.nextChange !== null)) return;
        if (this._daysNow !== this._dayKey) this._queueStates();
        else this._armDay();
    }

    _armDay() {
        clearTimeout(this._dayTimer);
        const next = Math.min(...this._live.map(d => d.nextChange).filter(t => t !== null));
        if (!Number.isFinite(next)) return;
        this._dayTimer = setTimeout(() => this._checkDay(), Math.max(20, Math.min(next - Date.now(), DAY_CHECK_MS)));
    }

    pauseSubscriptions() {
        super.pauseSubscriptions();
        for (const d of this._live) d.disconnect();
    }

    /** States come in bursts (a retained replay): draw them once per frame. */
    _queueStates() {
        if (this._statesQueued) return;
        this._statesQueued = true;
        const run = () => {
            this._statesQueued = false;
            this._pushStates();
        };
        if (typeof requestAnimationFrame === 'function' && document.visibilityState !== 'hidden') requestAnimationFrame(run);
        else queueMicrotask(run);
    }

    _pushStates() {
        this._tick++;
        this._dayKey = this._daysNow;
        this._armDay();
        if (!this._view || this._status !== 'ready') return;
        const states = new Map(this._live.map(d => [d.id, d.state]));
        this._view.setStates(this._live.map(d => d.def), states, {
            layer: this._currentLayer(), range: parseRange(this.temperatureRange), colors: this._viewColors,
            picked: this._picking ? [...this._picking.nodes] : null, faint: !!globalThis.feezal?.isEditor,
        });
    }

    _currentLayer() {
        const l = this._layer || this.layer;
        return LAYERS.includes(l) ? l : 'lights';
    }

    _shadows() {
        return tierShadows(resolveQuality(this.quality), deviceShadows());
    }

    /** The live bindings on a piece, or of a room (its own and its pieces'). */
    _devicesAt({piece = null, room = null}) {
        if (piece) return this._live.filter(d => nodesOf(d.def).includes(piece));
        if (room) {
            const ids = new Set(devicesOfRoom(this.bindingDefs, this._index, room).map(d => d.id));
            return this._live.filter(d => ids.has(d.id));
        }
        return [];
    }

    /** The theme colours the clay look uses, resolved to rgb() by the browser. */
    _colors() {
        const probe = this.renderRoot?.querySelector('.probe');
        if (!probe) return {};
        const out = {};
        for (const [role, cssVar] of Object.entries(COLOR_ROLES)) {
            probe.style.color = '';
            probe.style.color = `var(${cssVar})`;
            const c = getComputedStyle(probe).color;
            if (c) out[role] = c;
        }
        return out;
    }

    async _ensureView() {
        const src = (this.src || '').trim();
        if (!this.isConnected) return;
        if (!src) {
            this._loadToken++;
            this._view?.dispose();
            this._view = null;
            this._plan = null;
            this._loadedSrc = null;
            this._status = 'empty';
            this._storeys = [];
            return;
        }
        if (src === this._loadedSrc && (this._view || this._plan)) return;
        const token = ++this._loadToken;
        this._status = 'loading';
        // the floor plan where 3D cannot be drawn (or is not wanted): three.js is not even loaded
        if (this.mode === '2d' || !webgl2Available()) {
            await this._showPlan(src, token);
            return;
        }
        this._plan = null;
        let rt;
        try {
            rt = await loadRuntime();
        } catch (e) {
            if (token === this._loadToken) [this._status, this._error] = ['error', String(e?.message || e)];
            return;
        }
        if (token !== this._loadToken || !this.isConnected) return;
        await this.updateComplete;
        const stage = this.renderRoot.querySelector('.stage');
        if (!stage || token !== this._loadToken) return;
        if (!this._view) {
            this._viewColors = this._colors();
            try {
                this._view = new rt.HouseView(stage, {
                    quality: resolveQuality(this.quality),
                    look: this.look,
                    floors: this.floors,
                    orbit: this.orbit,
                    cameraEdit: this._cameraEdit,
                    furniture: this.furniture,
                    outdoor: this.outdoor,
                    autoRotate: this.autoRotate,
                    sun: this.sun,
                    shadows: this._shadows(),
                    lowPixelRatio: deviceLowPixelRatio(),
                    colors: this._viewColors,
                    onState: e => this._onViewEvent(e),
                });
            } catch {
                // no WebGL context to be had (the GPU is gone, too many contexts): the floor plan instead
                await this._showPlan(src, token);
                return;
            }
        }
        try {
            const info = await this._view.load(src);
            if (token !== this._loadToken || !info) return;
            this._loadedSrc = src;
            this._storeys = info.storeys;
            this._index = info.index;
            const resume = this._resumeState;
            this._resumeState = null;
            if (!resume) this._panel = null; // a rebuild after a lost context keeps the open panel
            this._view.setCameras(parseCameras(this.cameras));
            this._view.setState(resume || (this.start || 'house').trim(), {animate: false});
            this._state = this._view.state;
            this._status = 'ready';
            this._pushStates();
            this.dispatchEvent(new CustomEvent('feezal-house-3d-load', {bubbles: true, composed: true, detail: {mode: info.mode, storeys: info.storeys}}));
            this._maybeProbe();
        } catch (e) {
            if (token !== this._loadToken) return;
            this._status = 'error';
            this._error = String(e?.message || e);
        }
    }

    /** Show the house as its floor plan (no WebGL): read from the model's JSON, the states drawn in SVG. */
    async _showPlan(src, token) {
        let plan;
        try {
            plan = readPlan(await fetchModel(src));
        } catch (e) {
            if (token === this._loadToken) [this._status, this._error] = ['error', String(e?.message || e)];
            return;
        }
        if (token !== this._loadToken || !this.isConnected) return;
        if (!plan) {
            this._status = 'nowebgl'; // a plain model has no plan
            return;
        }
        this._plan = plan;
        this._loadedSrc = src;
        this._storeys = plan.storeys.map(({id, name}) => ({id, name}));
        this._index = plan.index;
        const resume = this._resumeState;
        this._resumeState = null;
        if (!resume) this._panel = null;
        this._state = this._planState(resume || (this.start || 'house').trim());
        await this.updateComplete;
        this._viewColors = this._colors();
        this._status = 'plan';
        // the room names keep their size on screen: draw again when the element changes its size
        this._planRo?.disconnect();
        this._planRo = new ResizeObserver(() => this._tick++);
        this._planRo.observe(this);
        this._pushStates();
        this.dispatchEvent(new CustomEvent('feezal-house-3d-load', {bubbles: true, composed: true, detail: {mode: 'plan', storeys: this._storeys}}));
    }

    _onViewEvent(e) {
        if (e.type === 'contextlost') this._contextLost();
        if (e.type === 'contextrestored') this._rebuild();
        if (e.type === 'state') {
            this._state = e.state;
            this.dispatchEvent(new CustomEvent('feezal-house-3d-state', {bubbles: true, composed: true, detail: {state: e.state}}));
        }
        if (e.type === 'label' && !this._picking && !feezal.isEditor && !this._cameraEdit) {
            this.openPanel({piece: e.pieces[0], pieces: e.pieces});
            this._armIdle();
        }
        if (this._picking && (e.type === 'tap' || e.type === 'longpress')) {
            if (e.type === 'tap' && e.piece) this._picking.toggle?.(e.piece);
            return;
        }
        if ((e.type === 'tap' || e.type === 'longpress') && !feezal.isEditor && !this._cameraEdit) {
            if (e.type === 'tap') this.tap(e);
            else this.longPress(e);
        }
        if (e.type === 'tap' || e.type === 'longpress' || e.type === 'interaction' || e.type === 'state') this._armIdle();
    }

    /**
     * The view lost its WebGL context: say so, and build it again when the context comes back — or, should it not
     * come back within restoreTimeout, on a new canvas (where WebGL 2 is gone for good that ends in the fallback).
     */
    _contextLost() {
        if (this._status !== 'ready') return;
        this._status = 'lost';
        this._menu = false;
        clearTimeout(this._restoreTimer);
        this._restoreTimer = setTimeout(() => this._rebuild(), FeezalElementBasicHouse3d.restoreTimeout);
    }

    /** Throw the view away and build it again from the cached model, in the state it showed, with the live states. */
    _rebuild() {
        clearTimeout(this._restoreTimer);
        if (!this._view || !this.isConnected) return;
        this._resumeState = this._state;
        this._loadToken++;
        this._view.dispose();
        this._view = null;
        this._loadedSrc = null;
        this.rebuilds = (this.rebuilds || 0) + 1;
        this._ensureView();
    }

    /**
     * A tap on what the view picked ({storey, piece, room}): a bound lamp, switch or blind toggles; a lock or a garage
     * door asks first; a piece without an action opens its details; in the house view the storey opens; in a storey
     * view the room's panel opens.
     */
    tap(hit) {
        const on = hit.piece ? this._devicesAt({piece: hit.piece}) : [];
        const order = [FN.light, FN.switch, FN.lock, FN.garage, FN.blind];
        const actionable = on.filter(d => d.tapAction).sort((a, b) => order.indexOf(a.fn) - order.indexOf(b.fn));
        if (actionable.length) {
            const d = actionable[0];
            if (d.tapAction === 'confirm') this.askFirst(d);
            else d.toggle(this._index);
            return;
        }
        if (on.length) {
            this.openPanel({piece: hit.piece});
            return;
        }
        // in 3D a room is flown into (from the house or a storey, or over from another room), its panel opens
        if (hit.room && !this._plan) {
            this.openRoom(hit.room);
            return;
        }
        if (this._inRoom()) {
            // beside the room: back to where the room was entered from
            this.closePanel();
            if (this._inRoom()) this._leaveRoom();
            return;
        }
        if (this._state === 'house' && hit.storey && this._storeys.length > 1) {
            this.setState(hit.storey);
            return;
        }
        if (hit.room) this.openPanel({room: hit.room});
        else if (this._state === 'house' && hit.storey) this.setState(hit.storey);
    }

    _inRoom() {
        return typeof this._state === 'string' && this._state.startsWith('room:');
    }

    /**
     * Into a room: the camera swings into it (in 3D; the floor plan stays as it is) and its panel opens. Closing the
     * panel swings back to where it came from.
     */
    openRoom(id) {
        if (!this._plan && this._view && this._index?.room(id)) {
            // back to where it was entered from, also when the user had turned that view
            if (!this._inRoom()) this._roomReturn = {state: this._state, view: this._view.ownView()};
            // the panel (min(340px, 85%) wide) covers the right: the room is centred beside it, unless it covers most
            const w = this.clientWidth || 0;
            const panel = Math.min(340, 0.85 * w);
            this._view.setInset(panel <= 0.6 * w ? panel : 0);
            this.setState(`room:${id}`);
        }
        this.openPanel({room: id});
        if (this._panel) this._panel.zoomed = this._inRoom() || !!this._view?.anim;
    }

    _leaveRoom() {
        const {state = 'house', view = null} = this._roomReturn || {};
        this._roomReturn = null;
        this.setState(state, {view});
    }

    /** A long press: the details of a bound piece, else the room's panel. */
    longPress(hit) {
        if (hit.piece && this._devicesAt({piece: hit.piece}).length) this.openPanel({piece: hit.piece});
        else if (hit.room) this.openPanel({room: hit.room});
    }

    /** Ask before an action (locks, garage doors): the dialog's button carries it out. */
    askFirst(d) {
        const {question, action} = d.confirmText();
        this._confirm = {question, action, run: () => d.toggle()};
        this._focusNext = '.confirm .actions button';
    }

    /** Open the side panel of a room, or the details of a piece ({room} | {piece}; `pieces`: of several under one label). */
    openPanel({room = null, piece = null, pieces = piece ? [piece] : []}) {
        const idx = this._index;
        const p = piece ? idx?.piece(piece) : null;
        const r = room ? idx?.room(room) : null;
        const nameOf = id => this._devicesAt({piece: id})[0]?.def.label || idx?.piece(id)?.name || 'Device';
        const title = p ? [...new Set(pieces.map(nameOf))].join(' + ') : r?.name || room || 'Room';
        // the focus goes into the panel, and back where it came from when the panel closes
        if (!this._panel) this._panelReturn = this.renderRoot.activeElement || null;
        this._panel = {room: r ? r.id : room, piece, title, pieces};
        this._focusNext = '.panel header button';
        this.dispatchEvent(new CustomEvent('feezal-house-3d-panel', {bubbles: true, composed: true, detail: {room: this._panel.room, piece}}));
    }

    /** Close the panel, and with a room's panel leave the room — unless `stay`. */
    closePanel({stay = false} = {}) {
        const zoomed = this._panel?.zoomed;
        this._panel = null;
        if (zoomed && this._inRoom() && !stay) this._leaveRoom();
        let back = this._panelReturn;
        this._panelReturn = null;
        if (stay && !back) {
            // the focus stays in the house, so that the next Escape is heard
            back = this.renderRoot.querySelector('.stage');
            back.tabIndex = -1;
        }
        if (back?.isConnected) this.updateComplete.then(() => back.focus());
    }

    /** "All off" for the house view or the storey shown: asks first, then switches off every lamp and device that is on. */
    allOff() {
        const scope = this._summaryScope();
        const s = summarize(this._live, this._index, scope.storey);
        if (!s.off.length) return;
        const what = `${s.off.length} ${s.off.length === 1 ? 'light or device' : 'lights and devices'}`;
        this._confirm = {question: `Switch off ${what} in ${scope.name}?`, action: 'Switch off', run: () => s.off.forEach(d => d.off())};
        this._focusNext = '.confirm .actions button';
    }

    _summaryScope() {
        const i = this._storeys.findIndex(x => x.id === this._storeyShown);
        return i >= 0 ? {storey: i, name: this._storeys[i].name} : {storey: null, name: 'the house'};
    }

    _armIdle() {
        clearTimeout(this._idleTimer);
        const s = Number(this.idleReturn) || 0;
        if (s <= 0 || feezal.isEditor) return;
        this._idleTimer = setTimeout(() => {
            if (this._state !== 'house') this.setState('house');
            else if (this._view?.controls) this._view.setState('house'); // back to the saved house view after orbiting
        }, s * 1000);
    }

    _pick(key) {
        this.setState(key);
        this._armIdle();
    }

    _setTier(q) {
        setDeviceQuality(q);
        this._menu = false;
        globalThis.dispatchEvent(new CustomEvent(DEVICE_EVENT));
    }

    _setShadows(v) {
        setDeviceShadows(v);
        this._menu = false;
        globalThis.dispatchEvent(new CustomEvent(DEVICE_EVENT));
    }

    /** The device's setting changed (here, in another house on the page, or by the probe): follow it. */
    _applyDevice() {
        this._view?.setOptions({quality: resolveQuality(this.quality), shadows: this._shadows(), lowPixelRatio: deviceLowPixelRatio()});
        this.requestUpdate();
    }

    /**
     * The tier probe runs on a device's first start: when the quality is left to the device and the device has not
     * chosen one (nor been measured) yet. A house that loads while another one measures waits for its result.
     */
    _maybeProbe() {
        if (!FeezalElementBasicHouse3d.autoProbe || QUALITIES.includes(this.quality)) return;
        if (deviceQuality() && !probeRunning()) return;
        this.measureDevice();
    }

    /** Measure this device now (the settings menu's "Measure again"); resolves to the stored result, or null. */
    async measureDevice() {
        if (!this._view || this._status !== 'ready') return null;
        this._menu = false;
        this._probing = true;
        try {
            return await probeDevice(this._view);
        } catch {
            return null; // the view went away or lost its context: the stored setting stays
        } finally {
            this._probing = false;
        }
    }

    _setLayer(l) {
        this._layer = l;
        this._menu = false;
        this._pushStates();
    }

    _bar() {
        if (!this._shown || this.storeyBar === 'none' || this._storeys.length < 2) return '';
        const pos = ['left', 'right', 'bottom'].includes(this.storeyBar) ? this.storeyBar : 'left';
        const list = [...this._storeys].reverse();
        return html`<nav class="bar ${pos}" aria-label="Storeys">
            <button part="storey" aria-pressed="${this._storeyShown === 'house'}" @click="${() => this._pick('house')}">House</button>
            ${list.map(s => html`<button part="storey" aria-pressed="${this._storeyShown === s.id}" @click="${() => this._pick(s.id)}">${s.name}</button>`)}
        </nav>`;
    }

    /**
     * The rooms of the storey shown, as buttons for the keyboard (the 3D view has no focusable rooms): hidden until
     * Tab reaches them; the focused room is marked in the house, Enter opens its panel.
     */
    _rooms() {
        if (this._status !== 'ready' || !this._index) return '';
        const si = this._storeys.findIndex(s => s.id === this._storeyShown);
        const storey = si >= 0 ? si : this._storeys.length === 1 ? 0 : -1;
        if (storey < 0) return ''; // the house: its storeys are in the bar
        const rooms = this._index.rooms.filter(r => r.storey === storey);
        if (!rooms.length) return '';
        const name = this._storeys[storey]?.name || '';
        return html`<nav class="rooms ${this.storeyBar === 'bottom' ? 'above-bar' : ''}" aria-label="Rooms ${name}">
            <div class="title">Rooms — Enter opens the panel</div>
            ${rooms.map(r => html`<button class="room-btn" data-room="${r.id}"
                @focus="${() => this._view?.highlightRoom(r.id)}" @blur="${() => this._view?.highlightRoom(null)}"
                @click="${() => this.openRoom(r.id)}">${r.name}</button>`)}
        </nav>`;
    }

    /**
     * Escape closes what is open: the question, the panel, the settings menu (in that order). With a room's panel it leaves
     * the room; where the user has turned the room by hand it closes the panel only, and the next Escape leaves.
     */
    _onKey(e) {
        if (e.key !== 'Escape') return;
        if (this._confirm) this._confirm = null;
        else if (this._panel) this.closePanel({stay: this._inRoom() && !!this._view?.turned});
        else if (this._menu) this._menu = false;
        else if (this._roomReturn && this._inRoom()) this._leaveRoom();
        else if (this._picking) this.endPick();
        else return;
        e.stopPropagation();
        e.preventDefault();
    }

    _settings() {
        if (!this._shown || !this.showSettings) return '';
        const plan = this._status === 'plan';
        if (plan && !this._live.length) return ''; // the plan has no quality to choose
        const current = resolveQuality(this.quality);
        const fixed = QUALITIES.includes(this.quality);
        return html`
            <button class="settings" title="${plan ? 'Settings' : 'Quality on this device'}" aria-label="${plan ? 'Settings' : 'Quality on this device'}" @click="${() => (this._menu = !this._menu)}">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${TUNE_ICON}"></path></svg>
            </button>
            ${this._menu ? html`<div class="menu" role="menu">
                ${plan ? '' : html`<div class="title">${fixed ? `Quality: ${current} (set for all devices)` : 'Quality on this device'}</div>`}
                ${fixed || plan ? '' : QUALITIES.map(q => html`<button role="menuitemradio" aria-checked="${current === q}" @click="${() => this._setTier(q)}">${q}</button>`)}
                ${fixed || plan ? '' : html`<div class="title probe-result">${probeText(deviceProbe())}</div>
                    <button class="measure" @click="${() => this.measureDevice()}">Measure again</button>`}
                ${current === 'medium' && !plan ? html`<div class="title">Sun shadows on this device</div>
                    ${['auto', 'on', 'off'].map(v => html`<button role="menuitemradio" aria-checked="${deviceShadows() === v}" @click="${() => this._setShadows(v)}">${v === 'auto' ? 'off (auto)' : v}</button>`)}` : ''}
                ${this._live.length ? html`<div class="title">Room colour</div>
                    ${LAYERS.map(l => html`<button role="menuitemradio" aria-checked="${this._currentLayer() === l}" @click="${() => this._setLayer(l)}">${LAYER_NAMES[l]}</button>`)}` : ''}
            </div>` : ''}`;
    }

    _summary() {
        // refuse bins are neither on nor open: a house with nothing else has nothing to sum up
        if (!this._shown || !this.summary || !this._live.some(d => d.fn !== FN.collection) || this._panel) return '';
        const scope = this._summaryScope();
        const s = summarize(this._live, this._index, scope.storey);
        const parts = summaryText(s);
        return html`<div class="summary" part="summary" aria-live="polite">
            <span class="${parts.length ? '' : 'quiet'}">${parts.length ? parts.join(' · ') : 'All off, all closed'}</span>
            ${s.off.length ? html`<button @click="${() => this.allOff()}" title="Switch off every lamp and device in ${scope.name}">All off</button>` : ''}
        </div>`;
    }

    _panelView() {
        const p = this._panel;
        if (!p) return '';
        return html`<aside class="panel" part="panel" role="dialog" aria-label="${p.title}">
            <header><h2>${p.title}</h2><button title="Close" aria-label="Close" @click="${() => this.closePanel()}">Close</button></header>
            <div class="panel-body"></div>
        </aside>`;
    }

    /** Fill the panel: the room's own view when one is set, else a card per device (generated). */
    _fillPanel() {
        const body = this.renderRoot.querySelector('.panel-body');
        const p = this._panel;
        if (!body || !p) return;
        const list = p.piece ? [...new Set(p.pieces.flatMap(piece => this._devicesAt({piece})))] : this._devicesAt({room: p.room});
        // a plain row says what it said when it was made: a date that changes makes it anew
        const dates = list.filter(d => d.fn === FN.collection).map(d => `|${d.id}:${d.state.day}:${d.state.days}:${currentLocale()}`).join('');
        const key = `${p.room}|${p.pieces.join()}|${this.bindings}${dates}`;
        if (body.dataset.key === key) return;
        body.dataset.key = key;
        const defs = this.bindingDefs;
        const view = !p.piece && p.room ? defs.rooms[p.room]?.view : null;
        if (view) {
            const src = globalThis.feezal?.site?.querySelector?.(`feezal-view[name="${CSS.escape(view)}"]`);
            if (src && src.closest('feezal-view') !== this.closest('feezal-view')) {
                // like the View element: a live copy of the chosen view
                const clone = src.cloneNode(true);
                clone.style.display = '';
                clone.querySelectorAll('*').forEach(el => {
                    if (el.tagName.startsWith('FEEZAL-ELEMENT-')) el.visible = true;
                });
                body.replaceChildren(clone);
                return;
            }
        }
        if (!list.length) {
            const note = document.createElement('div');
            note.className = 'empty';
            note.textContent = 'No devices are bound to this room yet.';
            body.replaceChildren(note);
            return;
        }
        body.replaceChildren(...list.map(d => this._card(d)));
    }

    /** The card of a bound device: the family element it was bound with, or a plain row when that is not loaded. */
    _card(d) {
        const tag = d.def.tag;
        const cls = tag && customElements.get(tag);
        if (cls) {
            const el = document.createElement(tag);
            for (const [k, v] of Object.entries(d.def.attrs)) el.setAttribute(k, v);
            if (d.def.label && !el.hasAttribute('label')) el.setAttribute('label', d.def.label);
            el.classList.add('card');
            const h = cls.feezal?.defaultStyle?.height || '80px';
            el.style.height = h;
            return el;
        }
        const row = document.createElement('div');
        row.className = 'row';
        const label = document.createElement('span');
        label.className = 'label';
        label.textContent = d.def.label || d.def.fn;
        const state = document.createElement('span');
        state.className = 'state';
        state.textContent = stateText(d.fn, d.state, drivesAwning(d.def, this._index));
        if (d.fn === FN.collection) {
            const {day, days} = d.state;
            row.classList.add('collection');
            state.textContent = day === null ? word('unknown') : `${dateText(day)} (${daysText(days)})`;
        }
        row.append(label, state);
        if (d.tapAction) {
            const b = document.createElement('button');
            b.textContent = d.tapAction === 'confirm' ? d.confirmText().action : 'Toggle';
            b.addEventListener('click', () => (d.tapAction === 'confirm' ? this.askFirst(d) : d.toggle(this._index)));
            row.append(b);
        }
        return row;
    }

    _confirmView() {
        const c = this._confirm;
        if (!c) return '';
        const close = () => (this._confirm = null);
        return html`<div class="confirm-wrap" @click="${e => e.target === e.currentTarget && close()}">
            <div class="confirm" role="alertdialog" aria-label="${c.question}">
                <div>${c.question}</div>
                <div class="actions">
                    <button @click="${close}">Cancel</button>
                    <button class="go" @click="${() => {
                        close();
                        c.run();
                    }}">${c.action}</button>
                </div>
            </div>
        </div>`;
    }

    // ---------- the floor plan (2D) ----------

    _planView() {
        const states = new Map(this._live.map(d => [d.id, d.state]));
        const wrap = this.renderRoot.querySelector('.plan-wrap');
        const size = wrap ? [wrap.clientWidth - 16, wrap.clientHeight - 16] : null;
        return html`<div class="plan-wrap" part="plan" @click="${this._planClick}" @keydown="${this._planKey}"
            @pointerdown="${this._planDown}" @pointerup="${this._planUp}" @pointercancel="${this._planUp}" @pointerleave="${this._planUp}">
            ${planView({faint: !!globalThis.feezal?.isEditor, plan: this._plan, state: this._state, defs: this._live.map(d => d.def), states, picked: this._picking?.nodes || null,
                layer: this._currentLayer(), range: parseRange(this.temperatureRange), colors: this._viewColors, size,
                look: this.look, floors: parseFloors(this.floors)})}
        </div>`;
    }

    /** Keep the plan clear of the storey bar and the summary, which float over it. */
    _planInsets() {
        const wrap = this.renderRoot.querySelector('.plan-wrap');
        if (!wrap) return;
        const bar = this.renderRoot.querySelector('.bar');
        const summary = this.renderRoot.querySelector('.summary');
        const side = bar ? [...bar.classList].find(c => c === 'left' || c === 'right' || c === 'bottom') : null;
        const px = n => `${Math.ceil(n)}px`;
        wrap.style.left = side === 'left' ? px(bar.offsetWidth + 8) : '0px';
        wrap.style.right = side === 'right' ? px(bar.offsetWidth + 8) : '0px';
        wrap.style.bottom = side === 'bottom' ? px(bar.offsetHeight + 8) : '0px';
        wrap.style.top = summary ? px(summary.offsetHeight + 8) : '0px';
    }

    /** What a click or key in the plan is about: {storey, piece, room}, {card: storey id}, or null. */
    _planHit(target) {
        const t = target?.closest?.('[data-due], [data-piece], [data-room], [data-storey]');
        if (!t) return null;
        if (t.dataset.due) return {pieces: JSON.parse(t.dataset.due)};
        if (t.dataset.storey) return {card: t.dataset.storey};
        const storey = this._state === 'house' ? this._storeys[0]?.id ?? null : this._state;
        if (t.dataset.piece) return {storey, piece: t.dataset.piece, room: this._index?.piece(t.dataset.piece)?.room ?? null};
        return {storey, piece: null, room: t.dataset.room};
    }

    _planAct(hit, type) {
        if (hit.card) this._pick(hit.card);
        else if (hit.pieces) this._onViewEvent({type: 'label', pieces: hit.pieces});
        else this._onViewEvent({type, ...hit});
    }

    _planClick(e) {
        if (this._planLong) {
            this._planLong = false;
            return;
        }
        const hit = this._planHit(e.target);
        if (hit) this._planAct(hit, 'tap');
    }

    /** Enter or Space on a room or a device acts like a tap, Shift+Enter (or the context menu key) like a long press. */
    _planKey(e) {
        const hit = this._planHit(e.target);
        if (!hit || hit.card) return;
        const long = (e.key === 'Enter' && e.shiftKey) || e.key === 'ContextMenu';
        if (!long && e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        this._planAct(hit, long ? 'longpress' : 'tap');
    }

    _planDown(e) {
        if (e.button !== undefined && e.button !== 0) return;
        clearTimeout(this._planTimer);
        this._planLong = false;
        const hit = this._planHit(e.target);
        if (!hit || hit.card) return;
        this._planTimer = setTimeout(() => {
            this._planLong = true;
            this._planAct(hit, 'longpress');
        }, LONG_PRESS_MS);
    }

    _planUp() {
        clearTimeout(this._planTimer);
    }

    _placeholder() {
        switch (this._status) {
            case 'empty':
                return html`<div class="placeholder">SourHouse 3D: import a house or choose a GLB in the inspector.</div>`;
            case 'loading':
                return html`<div class="placeholder">Loading the model …</div>`;
            case 'lost':
                return html`<div class="placeholder" role="status">The 3D view is being restored …</div>`;
            case 'nowebgl':
                return html`<div class="placeholder">${this.mode === '2d' ? 'This model has no floor plan: only a house from SourHouse3D or Sweet Home 3D has one.' : 'This browser cannot show 3D (WebGL 2 is missing), and this model has no floor plan.'}</div>`;
            case 'error':
                return html`<div class="placeholder">The model could not be shown: ${this._error}</div>`;
            default:
                return '';
        }
    }

    render() {
        return html`
            <div class="stage" part="stage"></div>
            ${this._status === 'plan' && this._plan ? this._planView() : ''}
            <span class="probe" aria-hidden="true"></span>
            ${this._bar()}
            ${this._rooms()}
            ${this._summary()}
            ${this._settings()}
            ${this._panelView()}
            ${this._confirmView()}
            ${this._probing ? html`<div class="measuring" role="status">Measuring this device …</div>` : ''}
            ${this._cameraEdit ? html`<div class="editing">Drag to turn, scroll to zoom, right-drag to move, then save the view in the inspector. Esc ends.</div>` : ''}
            ${this._picking ? html`<div class="editing picking" role="status">Tap the pieces ${this._picking.label ? `"${this._picking.label}"` : 'the device'} drives (${this._picking.nodes.size} marked) · Esc ends
                <button class="pick-done" @click="${() => this.endPick()}">Done</button></div>` : ''}
            ${this._placeholder()}
        `;
    }
}

/** The probe's result in words, for the settings menu. */
function probeText(p) {
    if (!p) return 'Not measured on this device';
    const fps = Math.round(p.fps?.[p.quality === 'low' ? (p.lowPixelRatio < 1 ? 'lowScaled' : 'low') : p.quality === 'high' ? 'high' : p.shadows ? 'mediumShadows' : 'medium'] || 0);
    const what = `${p.quality}${p.quality === 'medium' && p.shadows ? ' with shadows' : ''}${p.quality === 'low' && p.lowPixelRatio < 1 ? ` at ${p.lowPixelRatio}× pixels` : ''}`;
    return `Measured: ${what}${fps ? ` (${fps} fps)` : ''}`;
}


/** Run the tier probe on a device's first start (tests switch it off to keep their frame counts). */
FeezalElementBasicHouse3d.autoProbe = true;
/** How long a house waits for a lost WebGL context to come back before it builds the view on a new canvas (ms). */
FeezalElementBasicHouse3d.restoreTimeout = 4000;

customElements.define('feezal-element-basic-house-3d', FeezalElementBasicHouse3d);

// ─── The inspector (editor only) ────────────────────────────────────────────
// Import a Sweet Home 3D file (in a Web Worker), choose a GLB, save the views, and the display options.
// Uses <sl-*> without importing Shoelace: inspectors only render inside the editor, where Shoelace is loaded.

const PHASES = {read: 'Reading the plan', structure: 'Building walls and floors', models: 'Reading the furniture', simplify: 'Simplifying the furniture', write: 'Writing the model'};

const fmtInt = n => Math.round(n).toLocaleString();

// The picker value that sets a device back to its whole room (no single pieces).
const ROOM_TARGET = '#room';

class FeezalElementBasicHouse3dInspector extends LitElement {
    static properties = {
        element: {attribute: false},
        _busy: {state: true},
        _progress: {state: true},
        _report: {state: true},
        _error: {state: true},
        _note: {state: true},
        _editing: {state: true},
        _tick: {state: true},
        _entities: {state: true},
        _bindBusy: {state: true},
        _bindReport: {state: true},
        _bindError: {state: true},
        _proposal: {state: true},
        _undo: {state: true},
        _confirmClear: {state: true},
        _pickingId: {state: true},
    };

    static styles = css`
        :host { display: block; padding: 8px; font-size: 12px; color: var(--feezal-color, #333); }
        .section { border: 1px solid var(--feezal-border, #e0e0e0); border-radius: 6px; margin-bottom: 8px; }
        .sec-head { padding: 6px 8px; font-weight: 600; background: var(--feezal-bg-sub, #f5f5f5); border-radius: 6px 6px 0 0; }
        .sec-body { padding: 8px; display: flex; flex-direction: column; gap: 6px; }
        .field { display: flex; flex-direction: column; gap: 2px; }
        .field > label { font-size: 10px; opacity: 0.6; text-transform: uppercase; letter-spacing: 0.04em; }
        .row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
        .row > .field { flex: 1; min-width: 0; }
        .row > .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        sl-input, sl-select { width: 100%; }
        sl-input::part(base), sl-select::part(combobox) { background: var(--feezal-bg, #fff); border-color: var(--feezal-border, #ccc); color: var(--feezal-color, #333); }
        sl-input::part(input) { background: var(--feezal-bg, #fff); color: var(--feezal-color, #333); }
        sl-checkbox::part(label) { font-size: 11px; color: var(--feezal-color, #333); }
        .hint { font-size: 10px; opacity: 0.6; line-height: 1.4; }
        .error { color: var(--feezal-error, #c62828); font-size: 11px; }
        .note { font-size: 11px; line-height: 1.4; padding: 6px 8px; border-radius: 4px; border: 1px solid var(--feezal-border, #e0e0e0); background: var(--feezal-bg-sub, #f5f5f5); }
        .note a { color: inherit; }
        .report { font-size: 11px; line-height: 1.5; }
        .report ul { margin: 2px 0 0; padding-left: 16px; }
        .room { border-top: 1px solid var(--feezal-border, #e0e0e0); padding-top: 6px; display: flex; flex-direction: column; gap: 4px; }
        .room-name { font-weight: 600; }
        .device .fn { font-size: 10px; opacity: 0.6; }
        .device { align-items: flex-start; }
        .device .name { flex: 0 0 100%; }
        .pieces { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; flex: 1; min-width: 0; }
        .chip { display: inline-flex; align-items: center; gap: 2px; padding: 1px 2px 1px 8px; border-radius: 10px; background: var(--feezal-bg-sub, #f0f0f0); border: 1px solid var(--feezal-border, #ddd); font-size: 11px; }
        .chip.room-chip { padding-right: 8px; opacity: 0.7; }
        .chip-x { border: 0; background: none; color: inherit; cursor: pointer; font: inherit; padding: 0 4px; opacity: 0.7; }
        .chip-x:hover { opacity: 1; }
        .pieces feezal-search-select.add-piece { width: 110px; }
        .room feezal-search-select, .field feezal-search-select { width: 100%; }
        .floor > .name { flex: 1 1 100%; }
        .floor > sl-select { flex: 1; min-width: 0; width: auto; }
        .floor > sl-select.tone { flex: 0 0 112px; }
        details > summary { cursor: pointer; font-size: 11px; opacity: 0.75; padding: 2px 0; }
        details > .floor { padding-top: 4px; }
        .bin, .awning { display: flex; flex-direction: column; gap: 4px; padding-bottom: 4px; }
        .proposal { border: 1px solid var(--feezal-border, #e0e0e0); border-radius: 6px; padding: 6px; display: flex; flex-direction: column; gap: 4px; }
        .proposal .room-name { display: flex; gap: 6px; align-items: center; }
        .proposal label { display: flex; gap: 6px; align-items: center; }
        progress { width: 100%; }
        input[type=file] { display: none; }
    `;

    constructor() {
        super();
        this.element = null;
        this._busy = false;
        this._progress = null;
        this._report = null;
        this._error = '';
        this._note = null;
        this._editing = false;
        this._tick = 0;
        this._entities = null;
        this._bindBusy = false;
        this._bindReport = null;
        this._bindError = '';
        this._proposal = null;
        this._undo = null;
        this._confirmClear = false;
        this._pickingId = null;
        this._entitiesLoading = false;
        this._demoCredits = '';
        this._onLoad = () => this._tick++;
        this._onCameraEdit = e => (this._editing = e.detail.on);
    }

    willUpdate(changed) {
        if (changed.has('element')) {
            const old = changed.get('element');
            old?.removeEventListener('feezal-house-3d-load', this._onLoad);
            old?.removeEventListener('feezal-house-3d-camera-edit', this._onCameraEdit);
            if (old && this._editing) old.cameraEdit = false;
            if (old && this._pickingId) old.endPick?.();
            this._editing = !!this.element?.cameraEdit;
            this.element?.addEventListener('feezal-house-3d-load', this._onLoad);
            this.element?.addEventListener('feezal-house-3d-camera-edit', this._onCameraEdit);
        }
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this.element?.removeEventListener('feezal-house-3d-load', this._onLoad);
        this.element?.removeEventListener('feezal-house-3d-camera-edit', this._onCameraEdit);
        if (this.element && this._editing) this.element.cameraEdit = false;
        if (this.element && this._pickingId) this.element.endPick?.();
    }

    _attr(name, dflt = '') {
        return this.element?.getAttribute(name) ?? dflt;
    }

    _bool(name, dflt) {
        const v = this.element?.getAttribute(name);
        if (v === null || v === undefined) return dflt;
        return v !== 'false';
    }

    _emit(name, value) {
        this.dispatchEvent(new CustomEvent('feezal-attribute-changed', {bubbles: true, composed: true, detail: {name, value}}));
        this.requestUpdate();
    }

    _site() {
        return (typeof feezal !== 'undefined' && feezal.siteName) || 'default';
    }

    async _importFile(file, {demo = false} = {}) {
        if (!file) return;
        this._note = null;
        this._busy = true;
        this._error = '';
        this._report = null;
        this._progress = {phase: 'read', done: 0, total: 1};
        try {
            const {importAndStore, importNote} = await import('./import/client.js');
            this._note = demo ? null : importNote(file.name);
            const {src, report} = await importAndStore(file, {site: this._site()}, p => (this._progress = p));
            this._report = demo ? {...report, source: 'demo'} : report;
            this._emit('src', src);
        } catch (e) {
            this._error = String(e?.message || e);
        } finally {
            this._busy = false;
            this._progress = null;
        }
    }

    /** The demo house that ships with the element: built in memory, imported and stored like a chosen file. */
    async _importDemo() {
        const {demoHouseFile, DEMO_CREDITS} = await import('./demo/demo-house.js');
        this._demoCredits = DEMO_CREDITS;
        return this._importFile(demoHouseFile(), {demo: true});
    }

    // ---------- devices ----------

    _tools() {
        const d = globalThis.feezal?.discovery;
        if (!d) return null;
        return {resolveTag: d.resolveElementTag, stamp: stampToAttrs(d.stamp), label: d.label};
    }

    async _loadEntities() {
        const d = globalThis.feezal?.discovery;
        if (!d) throw new Error('The discovery is only available in the editor.');
        this._entitiesLoading = true;
        try {
            this._entities = await d.entities();
        } finally {
            this._entitiesLoading = false;
        }
        return this._entities;
    }

    /** The discovered devices are needed to add one by hand: load them once a house is there, without a match. */
    _ensureEntities() {
        if (this._entities || this._entitiesLoading || this._entitiesFailed || !this.element?.houseIndex || !this._tools()) return;
        this._loadEntities().catch(e => {
            this._entitiesFailed = true;
            this._bindError = String(e?.message || e);
        });
    }

    updated() {
        this._ensureEntities();
    }

    /**
     * "Match": what matching would bind, for review — nothing is bound until it is accepted (all of it, or the
     * rooms and devices left ticked).
     */
    async _autoBind() {
        const index = this.element?.houseIndex;
        const tools = this._tools();
        if (!index || !tools) return;
        this._bindBusy = true;
        this._bindError = '';
        try {
            const entities = await this._loadEntities();
            const current = this.element.bindingDefs;
            const {bindings, report} = autoBind(index, entities, current, {family: this._attr('panel-family') || 'glass', tools});
            const had = new Set(current.devices.map(d => d.id));
            const devices = bindings.devices.filter(d => !had.has(d.id));
            const areas = index.rooms
                .filter(r => bindings.rooms[r.id]?.area && bindings.rooms[r.id].area !== current.rooms[r.id]?.area)
                .map(r => ({room: r.id, area: bindings.rooms[r.id].area}));
            this._bindReport = report;
            this._proposal = {devices, areas, picked: new Set([...devices.map(d => d.id), ...areas.map(a => `area:${a.room}`)])};
        } catch (e) {
            this._bindError = String(e?.message || e);
        } finally {
            this._bindBusy = false;
        }
    }

    /** Bind what is ticked in the proposal (`all` = everything it proposes). */
    _acceptProposal(all = false) {
        const pr = this._proposal;
        if (!pr) return;
        const on = k => all || pr.picked.has(k);
        this._remember();
        this._saveBindings(b => {
            for (const a of pr.areas) if (on(`area:${a.room}`)) b.rooms[a.room] = {...(b.rooms[a.room] || {}), area: a.area};
            for (const d of pr.devices) {
                if (!on(d.id)) continue;
                b.devices.push({...d, id: nextDeviceId(b)});
            }
        });
        this._proposal = null;
    }

    _pickProposal(keys, on) {
        const picked = new Set(this._proposal.picked);
        for (const k of keys) {
            if (on) picked.add(k);
            else picked.delete(k);
        }
        this._proposal = {...this._proposal, picked};
    }

    /** Keep the bindings as they are now, for "Undo". */
    _remember() {
        this._undo = this._attr('bindings') || '';
    }

    _undoBindings() {
        if (this._undo === null) return;
        this._emit('bindings', this._undo);
        this._undo = null;
    }

    /**
     * Add a piece to a device or take it off. A piece follows one device of a function: adding one that another
     * device of the same function drives is refused with a message. Returns whether it changed.
     */
    _togglePiece(deviceId, pieceId) {
        const b = this.element.bindingDefs;
        const d = b.devices.find(x => x.id === deviceId);
        if (!d) return false;
        const nodes = nodesOf(d);
        if (nodes.includes(pieceId)) {
            this._setPieces(deviceId, nodes.filter(n => n !== pieceId));
            return true;
        }
        const owner = pieceOwner(b, pieceId, d.fn, d.id);
        if (owner) {
            const name = this.element.houseIndex?.piece(pieceId)?.name || pieceId;
            this._bindError = `"${name}" already follows "${owner.label || owner.id}" — a piece follows one device of a kind; take it off there first.`;
            return false;
        }
        this._bindError = '';
        this._setPieces(deviceId, [...nodes, pieceId]);
        return true;
    }

    _setPieces(deviceId, nodes) {
        this._saveBindings(x => {
            const t = x.devices.find(y => y.id === deviceId);
            if (t) setNodes(t, nodes);
        });
        if (this._pickingId === deviceId) this.element.setPicked(nodes);
    }

    /** "Pick in the house": the element goes live on the canvas; a tap on a piece adds or removes it. */
    _pickInHouse(d) {
        if (this._pickingId === d.id) {
            this.element.endPick();
            return;
        }
        this._pickingId = d.id;
        this.element.startPick({
            label: d.label || d.id,
            nodes: nodesOf(this.element.bindingDefs.devices.find(x => x.id === d.id) || d),
            toggle: pieceId => this._togglePiece(d.id, pieceId),
            done: () => {
                if (this._pickingId === d.id) this._pickingId = null;
            },
        });
    }

    _clearDevices() {
        this._remember();
        this._saveBindings(b => (b.devices = []));
        this._confirmClear = false;
    }

    _saveBindings(mutate) {
        const b = this.element.bindingDefs;
        mutate(b);
        this._emit('bindings', serializeBindings(b));
    }

    _setRoom(roomId, key, value) {
        this._saveBindings(b => {
            const r = {...(b.rooms[roomId] || {})};
            if (value) r[key] = value;
            else delete r[key];
            b.rooms[roomId] = r;
        });
    }

    _addDevice(roomId, discoveryId) {
        const e = (this._entities || []).find(x => x.discovery_id === discoveryId);
        const tools = this._tools();
        if (!e || !tools) return;
        this._saveBindings(b => {
            const index = this.element.houseIndex;
            const fnTaken = new Set(b.devices.filter(d => d.fn === functionOf(e)).flatMap(d => nodesOf(d)));
            const def = bindEntity(e, {room: roomId, family: this._attr('panel-family') || 'glass', id: nextDeviceId(b)}, tools);
            if (!def) {
                this._bindError = 'No card family has an element for this device.';
                return;
            }
            const node = proposeNode(index, roomId, def.fn, def.label, fnTaken, def.deviceClass);
            setNodes(def, node ? [node] : []);
            b.devices.push(def);
        });
    }

    /** The pieces of a device as chips (× takes one off), "+ piece" to add one, and "Pick in the house". */
    _pieceChips(d, room) {
        const index = this.element.houseIndex;
        const nodes = nodesOf(d);
        const name = id => index.piece(id)?.name || id;
        const roomName = id => index.room(id)?.name || '';
        const kinds = NODE_KINDS[d.fn] || [];
        const fits = new Set(candidateNodes(index, room.id, d.fn).map(p => p.id));
        const rank = p => (fits.has(p.id) ? 0 : suits(p, d.fn) ? 1 : p.room === room.id ? 2 : 3);
        const groups = ['Fits in this room', `Other ${kinds[0] || 'piece'}s`, 'Elsewhere in this room', 'Other pieces'];
        const options = index.pieces
            .filter(p => !nodes.includes(p.id) && p.kind !== 'outdoor')
            .map(p => ({p, r: rank(p)}))
            .sort((x, y) => x.r - y.r || String(x.p.name).localeCompare(String(y.p.name)))
            .map(({p, r}) => ({value: p.id, label: p.name || p.id, detail: [p.kind, roomName(p.room)].filter(Boolean).join(' · '), group: groups[r], keywords: [p.kind]}));
        // back to the whole room: the device drives the room itself (its tint), not single pieces
        if (nodes.length) options.unshift({value: ROOM_TARGET, label: 'The whole room', detail: room.name || '', group: 'Room', keywords: ['room', 'raum']});
        const picking = this._pickingId === d.id;
        return html`<div class="pieces" data-device="${d.id}">
            ${nodes.length ? nodes.map(n => html`<span class="chip" data-piece="${n}">${name(n)}<button class="chip-x" title="Take ${name(n)} off" aria-label="Take ${name(n)} off"
                @click="${() => this._togglePiece(d.id, n)}">×</button></span>`) : html`<span class="chip room-chip">the room</span>`}
            <feezal-search-select class="add-piece" placeholder="+ piece" label="Add a piece to ${d.label || d.id}" .options="${options}" .value="${''}"
                @feezal-change="${e => {
                    if (e.detail.value === ROOM_TARGET) this._setPieces(d.id, []);
                    else if (e.detail.value) this._togglePiece(d.id, e.detail.value);
                    e.target.value = '';
                }}"></feezal-search-select>
            <sl-button size="small" class="pick ${picking ? 'on' : ''}" variant="${picking ? 'primary' : 'default'}" @click="${() => this._pickInHouse(d)}">${picking ? 'Done picking' : 'Pick in the house'}</sl-button>
        </div>`;
    }

    _renderDevices() {
        const index = this.element.houseIndex;
        if (!index) return html`<div class="hint">Import or choose a house first; its rooms are listed here.</div>`;
        const b = this.element.bindingDefs;
        const tools = this._tools();
        const areas = [...new Set((this._entities || []).map(entityArea).filter(Boolean))].sort();
        const views = (() => {
            try {
                return [...(globalThis.feezal?.views || [])].map(v => v.getAttribute('name')).filter(Boolean);
            } catch {
                return [];
            }
        })();
        const boundIds = new Set(b.devices.map(d => d.discovery).filter(Boolean));
        const free = (this._entities || []).filter(e => !boundIds.has(e.discovery_id));
        const deviceOptions = free
            .map(e => {
                const area = entityArea(e);
                const fn = functionOf(e);
                return {value: e.discovery_id, label: tools?.label(e) || e.name || e.discovery_id, detail: e.discovery_id,
                    group: area || 'No area', keywords: [e.component, fn, e.config?.device_class, e.deviceClass].filter(Boolean)};
            })
            .sort((x, y) => (x.group === 'No area') - (y.group === 'No area') || x.group.localeCompare(y.group) || x.label.localeCompare(y.label));
        const areaOptions = a => [...new Set([...areas, ...(a ? [a] : [])])].map(x => ({value: x, label: x}));
        const r = this._bindReport;
        const pr = this._proposal;
        const roomName = id => index.rooms.find(x => x.id === id)?.name || id;
        return html`
            <div class="row">${this._select('panel-family', ['glass', 'metro', 'circle', 'material', 'eink'], 'glass')}</div>
            <div class="row">
                <sl-button size="small" ?disabled="${this._bindBusy || !tools || !!pr}" @click="${() => this._autoBind()}">Match rooms and devices …</sl-button>
                <sl-button size="small" ?disabled="${this._bindBusy || !tools}" @click="${() => {
                    this._entitiesFailed = false;
                    this._bindError = '';
                    this._loadEntities().catch(e => (this._bindError = String(e?.message || e)));
                }}">Reload devices</sl-button>
                ${this._undo !== null ? html`<sl-button size="small" class="undo" @click="${() => this._undoBindings()}">Undo</sl-button>` : ''}
                ${b.devices.length && !this._confirmClear ? html`<sl-button size="small" class="clear-all" @click="${() => (this._confirmClear = true)}">Remove all devices</sl-button>` : ''}
            </div>
            ${this._confirmClear ? html`<div class="row confirm-clear">
                <span class="name">Remove all ${b.devices.length} devices from the house?</span>
                <sl-button size="small" variant="danger" @click="${() => this._clearDevices()}">Remove</sl-button>
                <sl-button size="small" @click="${() => (this._confirmClear = false)}">Cancel</sl-button>
            </div>` : ''}
            ${this._bindError ? html`<div class="error">${this._bindError}</div>` : ''}
            ${!tools ? html`<div class="hint">Devices are bound in the editor (its discovery lists them).</div>`
                : !this._entities ? html`<div class="hint">Loading the discovered devices …</div>`
                : html`<div class="hint">${free.length} discovered devices not bound yet; add them to a room by hand below, or let "Match" propose them.</div>`}
            ${pr ? html`<div class="proposal">
                <div class="report">Match proposes ${pr.devices.length} devices${pr.areas.length ? ` and ${pr.areas.length} room areas` : ''}${r?.unmatched.length ? html` (no area: ${r.unmatched.join(', ')})` : ''}. Untick what should not be bound.</div>
                ${index.rooms.map(room => {
                    const area = pr.areas.find(a => a.room === room.id);
                    const devs = pr.devices.filter(d => d.room === room.id);
                    if (!area && !devs.length) return '';
                    const keys = [...(area ? [`area:${room.id}`] : []), ...devs.map(d => d.id)];
                    const all = keys.every(k => pr.picked.has(k));
                    return html`<div class="room" data-room="${room.id}">
                        <div class="room-name"><sl-checkbox size="small" .checked="${all}" .indeterminate="${!all && keys.some(k => pr.picked.has(k))}"
                            @sl-change="${e => this._pickProposal(keys, e.target.checked)}">${room.name}</sl-checkbox></div>
                        ${area ? html`<sl-checkbox size="small" .checked="${pr.picked.has(`area:${room.id}`)}"
                            @sl-change="${e => this._pickProposal([`area:${room.id}`], e.target.checked)}">area: ${area.area}</sl-checkbox>` : ''}
                        ${devs.map(d => html`<sl-checkbox size="small" class="pick" data-id="${d.id}" .checked="${pr.picked.has(d.id)}"
                            @sl-change="${e => this._pickProposal([d.id], e.target.checked)}">${d.label || d.id} <span class="fn">${d.fn}${nodesOf(d).length ? ` → ${nodesOf(d).map(n => index.piece(n)?.name || n).join(', ')}` : ''}</span></sl-checkbox>`)}
                    </div>`;
                })}
                <div class="row">
                    <sl-button size="small" variant="primary" class="accept" @click="${() => this._acceptProposal()}">Bind ${[...pr.picked].filter(k => !k.startsWith('area:')).length} ticked</sl-button>
                    <sl-button size="small" @click="${() => this._pickProposal([...pr.devices.map(d => d.id), ...pr.areas.map(a => `area:${a.room}`)], false)}">Untick all</sl-button>
                    <sl-button size="small" class="cancel" @click="${() => (this._proposal = null)}">Cancel</sl-button>
                </div>
            </div>` : ''}
            ${index.rooms.map(room => {
                // (refuse bins have a list of their own, below)
                const mine = b.devices.filter(d => d.fn !== FN.collection && (d.room || index.piece(nodesOf(d)[0])?.room) === room.id);
                const rb = b.rooms[room.id] || {};
                return html`<div class="room">
                    <div class="room-name">${room.name}</div>
                    <div class="row">
                        <div class="field"><label>area</label>
                            <feezal-search-select class="area" clearable placeholder="—" label="Area of ${room.name}"
                                .options="${areaOptions(rb.area)}" .value="${rb.area || ''}"
                                @feezal-change="${e => this._setRoom(room.id, 'area', e.detail.value)}"></feezal-search-select></div>
                        <div class="field"><label>panel view</label>
                            <sl-select size="small" hoist clearable .value="${rb.view || ''}" placeholder="generated"
                                @sl-change="${e => this._setRoom(room.id, 'view', e.target.value)}">
                                ${views.map(v => html`<sl-option value="${v}">${v}</sl-option>`)}
                            </sl-select></div>
                    </div>
                    ${mine.map(d => html`<div class="row device">
                        <span class="name" title="${d.tag || ''}">${d.label || d.id} <span class="fn">${d.fn}</span></span>
                        ${this._pieceChips(d, room)}
                        <sl-button size="small" title="Remove" @click="${() => this._saveBindings(x => (x.devices = x.devices.filter(y => y.id !== d.id)))}">Remove</sl-button>
                    </div>`)}
                    ${this._entities ? html`<feezal-search-select class="add" placeholder="Add a device by hand …" label="Add a device to ${room.name}"
                        .options="${deviceOptions}" .value="${''}"
                        @feezal-change="${e => {
                            if (e.detail.value) this._addDevice(room.id, e.detail.value);
                            e.target.value = '';
                        }}"></feezal-search-select>` : ''}
                </div>`;
            })}
            ${this._renderAwnings(index, b)}
            ${this._renderBins(index, b)}
            <div class="hint">Devices can always be added by hand (type to filter by name, id, area or kind). "Match" proposes, for review, each room the discovery area of the same name and the area's devices on the lamps, doors and windows of the room (a lamp to the lamp, a window contact to the window, …), the rest on the room as a whole; only what is left ticked is bound, and "Undo" takes it back. A device may drive several pieces (one light for all the lamps of a room): add them with "+ piece" (fitting pieces first) or tap them in the house with "Pick in the house" (Esc or Done ends it); × takes one off. The room panel shows the devices as cards of the chosen family, or the chosen view instead. Bindings use the ids of the plan, so a re-import keeps them.</div>`;
    }

    /**
     * Awnings: they hang outside, so no room lists them. Each takes a discovered cover, those that say they are an awning
     * first; which end "open" is can be turned round.
     */
    _renderAwnings(index, b) {
        const awnings = index.pieces.filter(isAwning);
        if (!awnings.length) return '';
        const tools = this._tools();
        const bound = new Set(b.devices.map(d => d.discovery).filter(Boolean));
        const covers = (this._entities || []).filter(e => functionOf(e) === FN.blind && !bound.has(e.discovery_id)).map(e => {
            const own = (e.config?.device_class || e.deviceClass) === 'awning';
            return {value: e.discovery_id, label: tools?.label(e) || e.name || e.discovery_id, detail: entityArea(e) || e.discovery_id, group: own ? 'Awnings' : 'Other covers', own};
        }).sort((x, y) => y.own - x.own || x.label.localeCompare(y.label));
        return html`<div class="room awnings">
            <div class="room-name">Awnings</div>
            ${awnings.map(p => {
                const d = b.devices.find(x => x.fn === FN.blind && nodesOf(x).includes(p.id));
                return html`<div class="awning" data-piece="${p.id}">
                    <div class="row"><span class="name">${p.name || p.id}${d ? html` <span class="fn">${d.label || d.id}</span>` : ''}</span>
                        ${d ? html`<sl-button size="small" title="Take ${d.label || d.id} off" @click="${() => this._unbindAwning(p.id, d.id)}">Remove</sl-button>` : ''}</div>
                    ${d ? html`<sl-checkbox size="small" .checked="${'invert' in d.attrs}" @sl-change="${e => this._turnAwning(d.id, e.target.checked)}">"Open" and 100 % are in</sl-checkbox>`
                        : html`<feezal-search-select class="cover" placeholder="${this._entities ? 'Choose its cover …' : 'Loading the discovered devices …'}" label="Cover of ${p.name || p.id}" .options="${covers}" .value="${''}"
                            @feezal-change="${e => {
                                if (e.detail.value) this._bindAwning(p, e.detail.value);
                                e.target.value = '';
                            }}"></feezal-search-select>`}
                </div>`;
            })}
            <div class="hint">An awning goes out and in with a cover: 100 % and "open" are out, unless the switch turns that round. A tap on it moves it, a long press shows its card with the slider.</div>
        </div>`;
    }

    _bindAwning(piece, discoveryId) {
        const e = (this._entities || []).find(x => x.discovery_id === discoveryId);
        const tools = this._tools();
        if (!e || !tools) return;
        this._bindError = '';
        this._saveBindings(b => {
            const def = bindEntity(e, {room: piece.room || null, nodes: [piece.id], family: this._attr('panel-family') || 'glass', id: nextDeviceId(b)}, tools);
            if (def) b.devices.push(def);
            else this._bindError = 'No card family has an element for this device.';
        });
    }

    /** Take the awning off its cover; a cover that moves nothing else and belongs to no room goes with it. */
    _unbindAwning(pieceId, deviceId) {
        this._saveBindings(b => {
            const d = b.devices.find(x => x.id === deviceId);
            setNodes(d, nodesOf(d).filter(n => n !== pieceId));
            if (!nodesOf(d).length && !d.room) b.devices = b.devices.filter(x => x !== d);
        });
    }

    _turnAwning(deviceId, on) {
        this._saveBindings(b => {
            const {attrs} = b.devices.find(x => x.id === deviceId);
            if (on) attrs.invert = '';
            else delete attrs.invert;
        });
    }

    /** Refuse bins: those of the house file first, each with its topic; any other furniture can be made one. */
    _renderBins(index, b) {
        const of = p => b.devices.find(d => d.fn === FN.collection && nodesOf(d).includes(p.id));
        const bins = index.pieces.filter(p => p.waste || of(p));
        const others = index.pieces.filter(p => !p.waste && !of(p) && suits(p, FN.collection))
            .map(p => ({value: p.id, label: p.name || p.id, detail: index.room(p.room)?.name || ''}))
            .sort((x, y) => x.label.localeCompare(y.label));
        const field = (p, d, name, label, more = {}) => html`<div class="field"><label>${label}</label>
            <sl-input size="small" autocomplete="off" type="${more.type || 'text'}" placeholder="${more.placeholder || ''}" .value="${d.attrs[name] || ''}"
                @sl-change="${e => this._setBin(p, name, e.target.value)}"></sl-input></div>`;
        return html`<div class="room bins">
            <div class="room-name">Refuse bins</div>
            ${bins.map(p => {
                const d = of(p);
                return html`<div class="bin" data-piece="${p.id}">
                    <div class="row"><span class="name">${p.name || p.id}</span>
                        ${d ? html`<sl-button size="small" title="Remove" @click="${() => this._saveBindings(x => (x.devices = x.devices.filter(y => y.id !== d.id)))}">Remove</sl-button>` : ''}</div>
                    <feezal-topic-input size="small" placeholder="Topic with the date of the next collection" .value="${d?.attrs.subscribe || ''}"
                        @sl-change="${e => this._setBin(p, 'subscribe', e.target.value)}"></feezal-topic-input>
                    ${d ? html`<div class="row">
                        ${isBags(p) ? field(p, d, 'collection-time', 'collected at', {placeholder: COLLECTION_TIME}) : field(p, d, 'cycle', 'every … days', {type: 'number', placeholder: String(CYCLE)})}
                        ${field(p, d, 'message-property', 'message-property', {placeholder: 'payload.val'})}
                    </div>` : ''}
                </div>`;
            })}
            ${others.length ? html`<feezal-search-select class="add-bin" placeholder="Another piece as a bin …" label="Another piece as a bin" .options="${others}" .value="${''}"
                @feezal-change="${e => {
                    if (e.detail.value) this._setBin(index.piece(e.detail.value), 'subscribe', '', true);
                    e.target.value = '';
                }}"></feezal-search-select>` : ''}
            <div class="hint">The topic holds the date of the next collection (2027-01-05, a timestamp, or the days left; empty: none known). The bin fills as the day comes nearer; from three days before it has a label, on the eve it glows, on the day its lid opens now and then. Bags are there only from 24 hours before the collection ("collected at", 6:00) until its day ends; in the editor they stay faintly visible.</div>
        </div>`;
    }

    /** Set an attribute of a bin's collection; the first topic makes the binding (`add`: also without one). */
    _setBin(piece, name, value, add = false) {
        this._saveBindings(b => {
            let d = b.devices.find(x => x.fn === FN.collection && nodesOf(x).includes(piece.id));
            const v = String(value ?? '').trim();
            if (!d) {
                if (!v && !add) return;
                d = setNodes({id: nextDeviceId(b), fn: FN.collection, room: piece.room || null, label: piece.name || '', attrs: {}}, [piece.id]);
                b.devices.push(d);
            }
            if (v) d.attrs[name] = v;
            else delete d.attrs[name];
        });
    }

    _toggleEdit() {
        if (this.element) this.element.cameraEdit = !this.element.cameraEdit;
        this._editing = !!this.element?.cameraEdit;
    }

    _saveView(key) {
        const cam = this.element?.getCamera();
        if (!cam) return;
        const all = parseCameras(this._attr('cameras'));
        all[key] = cam;
        this._emit('cameras', JSON.stringify(all));
    }

    _resetView(key) {
        const all = parseCameras(this._attr('cameras'));
        delete all[key];
        this._emit('cameras', Object.keys(all).length ? JSON.stringify(all) : '');
    }

    /** Choose a storey's or a room's floor (scope 'storeys' | 'rooms'); `part` is 'kind' or 'tone', "" unsets it. */
    _setFloor(scope, id, part, value) {
        const all = parseFloors(this._attr('floors'));
        const choice = parseChoice(all[scope][id]);
        choice[part] = value || null;
        const s = formatChoice(choice);
        if (s) all[scope][id] = s;
        else delete all[scope][id];
        this._emit('floors', formatFloors(all));
    }

    /**
     * One row of the floors section: the name, the kind and the tone. `guess` names what "auto" gives; the
     * dropdown is made anew when that changes, because a closed sl-select does not follow the text of its chosen option.
     */
    _floorRow(scope, id, name, guess) {
        const choice = parseChoice(parseFloors(this._attr('floors'))[scope][id]);
        const custom = choice.tone && !FLOOR_TONES.includes(choice.tone) ? choice.tone : null;
        return html`<div class="row floor" data-scope="${scope}" data-id="${id}">
            <span class="name" title="${name}">${name}</span>
            ${keyed(guess, html`<sl-select class="kind" size="small" hoist .value="${choice.kind || 'auto'}" @sl-change="${e => this._setFloor(scope, id, 'kind', e.target.value === 'auto' ? '' : e.target.value)}">
                <sl-option value="auto">${guess}</sl-option>
                ${Object.entries(FLOOR_KINDS).map(([k, v]) => html`<sl-option value="${k}">${v.label}</sl-option>`)}
            </sl-select>`)}
            <sl-select class="tone" size="small" hoist .value="${choice.tone || 'auto'}" @sl-change="${e => this._setFloor(scope, id, 'tone', e.target.value === 'auto' ? '' : e.target.value)}">
                <sl-option value="auto">usual tone</sl-option>
                ${FLOOR_TONES.map(t => html`<sl-option value="${t}">${t}</sl-option>`)}
                ${custom ? html`<sl-option value="${custom}">${custom}</sl-option>` : ''}
            </sl-select>
        </div>`;
    }

    _renderFloors() {
        const storeys = this.element.storeys || [];
        const rooms = this.element.houseIndex?.rooms || [];
        if (!storeys.length || !rooms.length) return html`<div class="hint">A house with rooms gets its floors here.</div>`;
        const floors = parseFloors(this._attr('floors'));
        const label = k => FLOOR_KINDS[k].label.toLowerCase();
        // top storey first, as in the storey bar
        return html`${storeys.map((s, i) => ({s, i})).reverse().map(({s, i}) => {
            const mine = rooms.filter(r => r.storey === i);
            if (!mine.length) return '';
            const own = mine.filter(r => floors.rooms[r.id]).length;
            return html`<div class="room">
                ${this._floorRow('storeys', s.id, s.name, mine.some(r => r.floor) ? 'as drawn' : 'by room name')}
                <details ?open="${own > 0}">
                    <summary>${mine.length} rooms${own ? `, ${own} with a floor of their own` : ''}</summary>
                    ${mine.map(r => {
                        const named = r.name && r.name !== r.id ? r.name : 'Room without a name';
                        // what the room gets without a choice of its own: its storey's floor, else the guess
                        const guess = roomFloor(r, {storeys: floors.storeys, rooms: {}}, s.id).kind;
                        return this._floorRow('rooms', r.id, named, `auto: ${label(guess)}`);
                    })}
                </details>
            </div>`;
        })}
        <div class="hint">Shown in the look "natural" (what "auto" is for a house exported from SourHouse3D). A storey's floor is for all its rooms indoors (a garden or terrace keeps its own); a room's choice wins. "as drawn" lays the floors of the house file; "by room name" guesses: tiles in bath, kitchen and hall, screed in the cellar and garage, wood elsewhere. Kept in the attribute floors.</div>`;
    }

    _select(name, options, dflt) {
        return html`<div class="field">
            <label>${name}</label>
            <sl-select size="small" hoist .value="${this._attr(name) || dflt}" @sl-change="${e => this._emit(name, e.target.value)}">
                ${options.map(o => html`<sl-option value="${o}">${o}</sl-option>`)}
            </sl-select>
        </div>`;
    }

    _check(name, label, dflt) {
        return html`<sl-checkbox size="small" ?checked="${this._bool(name, dflt)}" @sl-change="${e => this._emit(name, e.target.checked ? 'true' : 'false')}">${label}</sl-checkbox>`;
    }

    _renderReport() {
        const r = this._report;
        if (!r) return '';
        const t = r.triangles;
        return html`<div class="report">
            Imported ${r.counts.levels} levels, ${r.counts.rooms} rooms, ${r.counts.pieces} pieces
            (${r.counts.doors} doors, ${r.counts.windows} windows, ${r.counts.lights} lamps):
            ${fmtInt(r.stats.triangles)} triangles${t ? html` (structure ${fmtInt(t.structure)}, furniture ${fmtInt(t.furniture + t.outdoor)},
            doors and windows ${fmtInt(t.openings)}, lamps ${fmtInt(t.lights)})` : ''}, ${r.stats.drawCalls} draw calls,
            ${(r.stats.bytes / 1048576).toFixed(2)} MB.
            ${r.problems.length ? html`<ul>${r.problems.map(p => html`<li>${p}</li>`)}</ul>` : ''}
            ${this._demoCredits && r.source === 'demo' ? html`<div class="hint">${this._demoCredits}</div>` : ''}
        </div>`;
    }

    render() {
        if (!this.element) return html``;
        const storeys = this.element.storeys || [];
        const saved = parseCameras(this._attr('cameras'));
        const ready = !!this.element.getCamera?.();
        const p = this._progress;
        return html`
            <div class="section">
                <div class="sec-head">Model</div>
                <div class="sec-body">
                    <div class="row">
                        <sl-button size="small" variant="primary" ?disabled="${this._busy}" @click="${() => this.renderRoot.querySelector('input[type=file]').click()}">Import house (.glb, .sh3d) …</sl-button>
                        <input type="file" accept=".sh3d,.glb" @change="${e => {
                            this._importFile(e.target.files[0]);
                            e.target.value = ''; // the same file, exported anew, can be chosen again
                        }}">
                        <sl-button size="small" class="demo" ?disabled="${this._busy}" @click="${() => this._importDemo()}">Use the demo house</sl-button>
                    </div>
                    ${p ? html`<div class="hint">${PHASES[p.phase] || p.phase} …</div><progress max="${p.total || 1}" value="${p.done}"></progress>` : ''}
                    ${this._error ? html`<div class="error">${this._error}</div>` : ''}
                    ${this._renderReport()}
                    ${this._note ? html`<div class="note" role="note">${this._note.before}<a href="${this._note.link.url}" target="_blank" rel="noopener">${this._note.link.text}</a>${this._note.after}</div>` : ''}
                    <div class="field">
                        <label>src</label>
                        <sl-input size="small" autocomplete="off" placeholder="/assets/<site>/model.glb"
                            .value="${this._attr('src')}" @sl-change="${e => this._emit('src', e.target.value)}"></sl-input>
                    </div>
                    <div class="hint">A house exported from SourHouse3D as "3D house for feezal" (.glb), or a Sweet Home 3D file (.sh3d). The import runs in this browser; nothing leaves it until the finished model is saved to the site's assets (folder house-3d). Importing the same house again keeps the bindings. Any other GLB can be chosen under src instead.</div>
                </div>
            </div>

            <div class="section">
                <div class="sec-head">Views</div>
                <div class="sec-body">
                    <div class="field">
                        <label>start</label>
                        <sl-select size="small" hoist .value="${this._attr('start') || 'house'}" @sl-change="${e => this._emit('start', e.target.value)}">
                            <sl-option value="house">House</sl-option>
                            ${storeys.map(s => html`<sl-option value="${s.id}">${s.name}</sl-option>`)}
                        </sl-select>
                    </div>
                    <div class="row">
                        <sl-button size="small" ?disabled="${!ready}" @click="${() => this._toggleEdit()}">${this._editing ? 'Done adjusting' : 'Adjust the view on the canvas'}</sl-button>
                    </div>
                    ${[{id: 'house', name: 'House'}, ...storeys].map(s => html`<div class="row">
                        <span class="name">${s.name}${saved[s.id] ? ' (saved)' : ''}</span>
                        <sl-button size="small" ?disabled="${!ready}" @click="${() => this.element.setState(s.id)}">Show</sl-button>
                        <sl-button size="small" ?disabled="${!ready}" @click="${() => this._saveView(s.id)}">Save view</sl-button>
                        ${saved[s.id] ? html`<sl-button size="small" @click="${() => this._resetView(s.id)}">Reset</sl-button>` : ''}
                    </div>`)}
                    <div class="hint">"Show" goes to the house or a storey; "Adjust the view" turns the camera on the canvas; "Save view" keeps it (in the attribute cameras).</div>
                </div>
            </div>

            <div class="section">
                <div class="sec-head">Devices</div>
                <div class="sec-body">${this._renderDevices()}</div>
            </div>

            <div class="section">
                <div class="sec-head">Floors</div>
                <div class="sec-body">${this._renderFloors()}</div>
            </div>

            <div class="section">
                <div class="sec-head">Display</div>
                <div class="sec-body">
                    <div class="row">
                        ${this._select('orbit', ['off', 'mouse', 'on'], 'off')}
                        ${this._select('quality', ['device', 'low', 'medium', 'high'], 'device')}
                    </div>
                    <div class="row">
                        ${this._select('mode', ['auto', '2d'], 'auto')}
                    </div>
                    <div class="row">
                        ${this._select('look', ['auto', 'clay', 'colors', 'natural'], 'auto')}
                        ${this._select('storey-bar', ['left', 'right', 'bottom', 'none'], 'left')}
                    </div>
                    <div class="row">
                        ${this._check('furniture', 'Furniture', true)}
                        ${this._check('outdoor', 'Outdoors', true)}
                        ${this._check('show-settings', 'Settings button', true)}
                        ${this._check('auto-rotate', 'Turn slowly', false)}
                        ${this._check('summary', 'Summary', true)}
                    </div>
                    <div class="row">
                        ${this._select('layer', ['lights', 'temperature', 'presence', 'none'], 'lights')}
                        ${this._select('sun', ['auto', 'real', 'fixed'], 'auto')}
                    </div>
                    <div class="field">
                        <label>temperature-range</label>
                        <sl-input size="small" autocomplete="off" placeholder="18,24" .value="${this._attr('temperature-range') || ''}"
                            @sl-change="${e => this._emit('temperature-range', e.target.value)}"></sl-input>
                    </div>
                    <div class="field">
                        <label>idle-return</label>
                        <sl-input size="small" type="number" min="0" autocomplete="off" .value="${this._attr('idle-return') || '0'}"
                            @sl-change="${e => this._emit('idle-return', e.target.value)}"></sl-input>
                    </div>
                    <div class="hint">mode 2d shows the floor plan instead of 3D (also what browsers without WebGL 2 get). layer: what colours the rooms (each dashboard can switch it in its settings menu). sun "real" follows the clock at the plan's place. orbit "mouse" keeps touch screens tap-only. Quality "device" lets each device choose in the element's settings menu; low suits cheap wall tablets. idle-return: seconds until the view goes back to the house (0: never).</div>
                </div>
            </div>
        `;
    }
}

window.customElements.define('feezal-element-basic-house-3d-inspector', FeezalElementBasicHouse3dInspector);

export {FeezalElementBasicHouse3d, FeezalElementBasicHouse3dInspector};
