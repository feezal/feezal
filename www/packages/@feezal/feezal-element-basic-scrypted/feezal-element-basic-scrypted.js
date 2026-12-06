/* global feezal */
import {FeezalElement, html, css} from '@feezal/feezal-element';

// Query params this element owns on the NVR card URL. Anything else the user
// pasted (imageClick, videoClick, scrollable, ...) is passed through untouched.
const MANAGED_PARAMS = ['live', 'destination', 'speaker', 'microphone'];

// Fragment paths of the three NVR card views. The single-camera view carries
// its id as a path segment, the multi-camera views as an `ids` query param.
const VIEW_PATHS = {live: '/iframe', grid: '/iframegrid', events: '/iframeevents'};

/**
 * Compose the NVR iframe URL from the element's knobs. Pure so the rewrite
 * rules are testable without a DOM.
 *
 * The comfortable form: src is just the Scrypted SERVER URL
 * (https://host:10443) and cameraIds names the device(s) — the NVR app path
 * (/endpoint/@scrypted/nvr/public/#/iframe/<id>) is derived. A full NVR view
 * URL (anything with a `#/iframe...` fragment) is accepted too. Rules:
 *   - `view` rewrites the fragment between the single view (`/iframe/<id>`),
 *     the grid (`/iframegrid?ids=...`) and the event reel (`/iframeevents`);
 *     empty keeps the pasted/derived shape.
 *   - `cameraIds` overrides the id(s) parsed from a full URL; empty keeps them.
 *   - live/destination/speaker/microphone are (re)written as params; params
 *     this element does not manage survive as pasted.
 *   - A fragment-less URL with NO camera-ids, or a URL with an unrecognizable
 *     fragment, is returned as-is: never break something pasted deliberately.
 */
export function composeScryptedUrl(src, opts = {}) {
    if (!src) return '';
    const {view = '', cameraIds = '', live = true, destination = '', speaker = false, microphone = false} = opts;

    const hashIndex = src.indexOf('#');
    if (hashIndex === -1) {
        // No fragment: treat src as the Scrypted server URL and derive the NVR
        // app path — the comfortable form (server URL + camera-ids). Without an
        // id there is nothing to derive, so the URL embeds as pasted (which
        // also keeps deliberate foreign URLs untouched).
        const ids = String(cameraIds || '').split(/[\s,]+/).filter(Boolean);
        if (!ids.length) return src;
        let serverBase = src.replace(/\/+$/, '');
        if (!/\/endpoint\/@scrypted\/nvr\/public$/.test(serverBase)) {
            serverBase += '/endpoint/@scrypted/nvr/public';
        }
        return composeScryptedUrl(serverBase + '/#/iframe/' + ids[0], opts);
    }
    const base = src.slice(0, hashIndex);
    const fragment = src.slice(hashIndex + 1);

    const qIndex = fragment.indexOf('?');
    const path = (qIndex === -1 ? fragment : fragment.slice(0, qIndex)).replace(/\/$/, '');
    const query = qIndex === -1 ? '' : fragment.slice(qIndex + 1);

    const match = path.match(/^\/iframe(grid|events)?(?:\/([^/?]+))?$/);
    if (!match) return src;
    const pastedKind = match[1] === 'grid' ? 'grid' : (match[1] === 'events' ? 'events' : 'live');

    const params = new URLSearchParams(query);
    const ids = (cameraIds || match[2] || params.get('ids') || '')
        .split(/[\s,]+/).filter(Boolean);
    params.delete('ids');
    for (const p of MANAGED_PARAMS) params.delete(p);

    const kind = view || pastedKind;
    // The single view needs an id in the path — without one the pasted shape
    // is the only thing that can possibly work.
    if (kind === 'live' && ids.length === 0) return src;

    let newPath = VIEW_PATHS[kind];
    if (kind === 'live') newPath += '/' + ids[0];
    else if (ids.length) params.set('ids', ids.join(','));

    if (live) params.set('live', 'true');
    // Quality: with no explicit destination Scrypted's iframe picks the low
    // bandwidth stream — visibly bad on a big single tile. Auto policy: full
    // quality (`local`) for the single live view, `low-resolution` where many
    // streams run at once (grid). The explicit attribute always wins.
    const dest = destination || (kind === 'live' ? 'local' : (kind === 'grid' ? 'low-resolution' : ''));
    if (dest) params.set('destination', dest);
    if (speaker) params.set('speaker', 'on');
    if (microphone) params.set('microphone', 'on');

    const q = params.toString();
    // URLSearchParams percent-encodes the commas in ids; Scrypted's router
    // reads them literally, so put them back.
    return base + '#' + newPath + (q ? '?' + q.replace(/%2C/gi, ',') : '');
}

class FeezalElementBasicScrypted extends FeezalElement {
    static styles = [FeezalElement.styles, css`
        :host {
            position: relative;
        }
        .stack {
            display: flex;
            flex-direction: column;
            width: 100%;
            height: 100%;
        }
        iframe {
            border: var(--feezal-basic-scrypted-border);
            border-radius: var(--feezal-basic-scrypted-radius);
            padding: 0;
            margin: 0;
            width: 100%;
            box-sizing: border-box;
            display: block;
            background: transparent;
            flex: 1 1 auto;
            min-height: 0;
        }
        iframe.events {
            flex: 0 0 auto;
        }
        .hint {
            width: 100%;
            height: 100%;
            box-sizing: border-box;
            display: flex;
            align-items: center;
            justify-content: center;
            text-align: center;
            padding: 8px;
            font-size: 12px;
            color: var(--secondary-text-color);
        }
    `];

    static get feezal() {
        return {
            palette: {category: 'Basic', name: 'Scrypted', color: '#4a6080', icon: 'videocam'},
            description: 'Embeds a Scrypted NVR camera view: live stream (with optional two-way audio), ' +
                'camera grid, or event reel. Point src at your Scrypted server and set camera-ids — the ' +
                'element derives the NVR view URL. Only works with the paid Scrypted NVR plugin; for ' +
                'cameras without NVR use the camera element with an RTSP gateway instead.',
            links: [
                {label: 'Scrypted', url: 'https://www.scrypted.app'},
                {label: 'NVR card URL format (views and parameters)', url: 'https://docs.scrypted.app/home-assistant-legacy-cards.html'},
            ],
            // E169: entities come from the server's Scrypted recognizer (it
            // watches Scrypted's own homeassistant/* configs). The NVR card
            // URL cannot travel over MQTT — the editor composes `src` from the
            // once-entered card URL (applyScryptedNvrSrc), so the map only
            // carries the device id.
            discovery: {
                component: 'scrypted-camera',
                map: {
                    camera_id: 'camera-ids',
                },
            },
            attributes: [
                {name: 'src', type: 'string', default: '',
                    help: 'Your Scrypted server URL, e.g. https://scrypted.local:10443 — together with camera-ids the element ' +
                        'derives the NVR view URL automatically. Only works with the paid Scrypted NVR plugin. ' +
                        'On first load the frame shows Scrypted\'s login; sign in there once and the browser remembers it. ' +
                        'An https dashboard cannot embed an http Scrypted — serve Scrypted over https (its default) or the browser blocks the frame. ' +
                        'A full NVR view URL (…#/iframe/<id>) is accepted too and wins over camera-ids for the pasted camera.'},
                {name: 'view', type: 'select', options: ['', 'live', 'grid', 'events'], default: '',
                    help: 'Which NVR view to show: live = single camera stream (the default with a plain server URL), ' +
                        'grid = multi-camera grid, events = the event reel ONLY (no live stream — to keep the live ' +
                        'view AND see events, leave view on live and turn on show-events instead). ' +
                        'grid and events take the cameras from camera-ids.'},
                {name: 'camera-ids', type: 'string', default: '',
                    help: 'The camera\'s device id(s), comma-separated. Find the id in the Scrypted console: open the camera ' +
                        'and read the number from the browser address bar (…/device/<id>). ' +
                        'live uses the first id; grid and events show all.'},
                {name: 'live', type: 'boolean', default: true,
                    help: 'Start playing on load. Off = the view waits for a tap.'},
                {name: 'destination', type: 'select', options: ['', 'low-resolution', 'local', 'remote'], default: '',
                    help: 'Stream quality: local = full quality, low-resolution saves bandwidth, remote = the stream ' +
                        'Scrypted picks for remote viewers. Empty = automatic: full quality for the single live view, ' +
                        'low-resolution for grids (many streams at once).'},
                {name: 'show-events', type: 'boolean', default: false, section: 'Events',
                    help: 'Show the NVR event reel below the live view — recent detections including those from before ' +
                        'the page was opened. Tapping an event behaves as the NVR app defines inside the frame. ' +
                        'Ignored when view is events (the reel is already the whole element then).'},
                {name: 'events-size', type: 'number', default: 40, section: 'Events',
                    help: 'Height of the event reel as percent of the element (with show-events on).'},
                {name: 'speaker', type: 'boolean', default: false,
                    help: 'Play the camera\'s audio.'},
                {name: 'microphone', type: 'boolean', default: false,
                    help: 'Enable two-way audio (talk-back). The browser will ask for microphone permission.'},
                {name: 'pause-when-hidden', type: 'boolean', default: false,
                    help: 'Unload the NVR view while the element is off-screen — its view is hidden, it is scrolled ' +
                        'out of sight, or the browser tab is in the background — and restore it when it shows again. ' +
                        'Frees the bandwidth and CPU a live stream keeps using otherwise. Viewer only; the editor ' +
                        'always shows the view.'},
                {name: 'subscribe', type: 'mqttTopic',
                    help: 'Optional: a message on this topic replaces the src URL (dynamic camera switching).'},
                {name: 'message-property', type: 'string', default: 'payload',
                    help: 'Property of the subscribe message that carries the URL (default payload).'},
            ],
            baseAttribute: 'src',
            styles: [
                'top', 'left', 'width', 'height',
                '--feezal-basic-scrypted-border',
                '--feezal-basic-scrypted-radius',
            ],
            defaultStyle: {width: '320px', height: '180px'},
            restrict: {minWidth: 40, minHeight: 30},
        };
    }

    static properties = {
        src:             {type: String,  reflect: true},
        view:            {type: String,  reflect: true},
        cameraIds:       {type: String,  reflect: true, attribute: 'camera-ids'},
        live:            {type: Boolean, reflect: true},
        destination:     {type: String,  reflect: true},
        speaker:         {type: Boolean, reflect: true},
        microphone:      {type: Boolean, reflect: true},
        showEvents:      {type: Boolean, reflect: true, attribute: 'show-events'},
        eventsSize:      {type: Number,  reflect: true, attribute: 'events-size'},
        pauseWhenHidden: {type: Boolean, reflect: true, attribute: 'pause-when-hidden'},
        _streamPaused:   {state: true},
    };

    constructor() {
        super();
        this.src             = '';
        this.view            = '';
        this.cameraIds       = '';
        this.live            = true;
        this.destination     = '';
        this.speaker         = false;
        this.microphone      = false;
        this.showEvents      = false;
        this.eventsSize      = 40;
        this.pauseWhenHidden = false;
        this._streamPaused   = false;
        this.__io            = null;
        this.__intersecting  = true;
        this.__onDocVisibility = () => this._recomputeVisibility();
    }

    connectedCallback() {
        super.connectedCallback();
        this._startVisibilityWatch();
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this._stopVisibilityWatch();
    }

    updated(changed) {
        super.updated?.(changed);
        if (changed.has('pauseWhenHidden')) {
            if (this.pauseWhenHidden) {
                this._startVisibilityWatch();
            } else {
                this._stopVisibilityWatch();
                this._streamPaused = false;
            }
        }
    }

    // pause-when-hidden — the basic-camera semantics: on-screen state
    // (IntersectionObserver) plus tab visibility tear the iframe down while
    // off-screen. Viewer only; the editor always shows the view so the
    // element stays designable on the canvas.

    _startVisibilityWatch() {
        if (this.__io || feezal.isEditor || !this.pauseWhenHidden) return;
        if (typeof IntersectionObserver === 'undefined') return;
        this.__intersecting = true;
        this.__io = new IntersectionObserver(entries => {
            this.__intersecting = entries[entries.length - 1].isIntersecting;
            this._recomputeVisibility();
        });
        this.__io.observe(this);
        document.addEventListener('visibilitychange', this.__onDocVisibility);
        this._recomputeVisibility();
    }

    _stopVisibilityWatch() {
        if (this.__io) {
            this.__io.disconnect();
            this.__io = null;
        }
        document.removeEventListener('visibilitychange', this.__onDocVisibility);
    }

    _recomputeVisibility() {
        if (!this.__io) return;
        this._streamPaused = this.__intersecting === false || document.hidden;
    }

    render() {
        const url = composeScryptedUrl(this.src, {
            view: this.view,
            cameraIds: this.cameraIds,
            live: this.live,
            destination: this.destination,
            speaker: this.speaker,
            microphone: this.microphone,
        });
        if (!url) {
            // Unconfigured: guide in the editor, stay blank in the viewer.
            return feezal.isEditor
                ? html`<div class="hint">Scrypted NVR — set src to the Scrypted server URL and camera-ids to the camera's device id (paid NVR plugin required)</div>`
                : html``;
        }
        if (this._streamPaused) return html``;
        const allow = 'autoplay; fullscreen' + (this.microphone ? '; microphone' : '');
        // show-events: the reel is a SECOND NVR view stacked under the live
        // one (view=events alone replaces the stream, which nobody expects).
        // Only rendered when it actually derived an events fragment — a
        // foreign URL or missing ids must not duplicate the main view.
        let eventsFrame = '';
        if (this.showEvents && this.view !== 'events') {
            const eventsUrl = composeScryptedUrl(this.src,
                {view: 'events', cameraIds: this.cameraIds, live: false});
            if (eventsUrl.includes('#/iframeevents')) {
                eventsFrame = html`<iframe class="events" src="${eventsUrl}"
                    style="flex-basis: ${Math.min(90, Math.max(10, this.eventsSize || 40))}%"></iframe>`;
            }
        }
        return html`<div class="stack">
            <iframe src="${url}" allow="${allow}" allowfullscreen></iframe>
            ${eventsFrame}
        </div>`;
    }
}

customElements.define('feezal-element-basic-scrypted', FeezalElementBasicScrypted);
export {FeezalElementBasicScrypted};
