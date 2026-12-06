/* global feezal */
import {FeezalElement, feezalBaseStyles, html, css, feezalEmit} from '@feezal/feezal-element';
import '@material/web/switch/switch.js';

import {switchAcceptsLight} from '@feezal/feezal-element/feezal-discovery-fragments.js';
class FeezalElementMaterialSwitch extends FeezalElement {
    static get feezal() {
        return {
            palette: {
                name: 'Switch',
                category: 'Material',
                color: '#4a6080',
                icon: 'toggle_on'
            },
            description: 'Material Design 3 toggle switch. Subscribes to an MQTT topic for state and publishes ON/OFF on toggle.',
            attributes: [
                'subscribe',
                {name: 'message-property', type: 'string', default: 'payload',
                    help: 'Dot-notation path to the value within the MQTT message. Default "payload" uses msg.payload; use e.g. "payload.state" to navigate into a JSON payload.'},
                {name: 'publish',        type: 'mqttTopic', help: 'Topic to publish ON or OFF to on toggle.'},
                {name: 'label',          type: 'string',  help: 'Optional label shown to the right of the switch.'},
                {name: 'payload-on',     type: 'string',  help: 'Payload published when switched on.', default: 'ON'},
                {name: 'payload-off',    type: 'string',  help: 'Payload published when switched off.', default: 'OFF'},
                {name: 'icons',          type: 'boolean', help: 'Show check / x icons inside the thumb.', default: false}
            ],
            styles: [
                'top', 'left', 'width', 'height',
                {property: '--feezal-switch-track-on',    type: 'color', default: 'var(--primary-color)', help: 'Track fill when ON (the active state — the theme accent).'},
                {property: '--feezal-switch-track-off',   type: 'color', default: 'transparent', help: 'Track fill when OFF (muted; the active ring shows it is clickable).'},
                {property: '--feezal-switch-thumb-on',    type: 'color', default: 'var(--primary-text-color)', help: 'Thumb (handle) colour when ON.'},
                {property: '--feezal-switch-thumb-off',   type: 'color', default: 'var(--disabled-text-color)', help: 'Thumb (handle) colour when OFF.'},
                {property: '--feezal-switch-ring-color',  type: 'color', default: 'var(--primary-color)', help: 'Always-on ring colour — shown in BOTH states as the clickability affordance. Defaults to the active/primary colour.'},
                {property: '--feezal-switch-ring-width',  default: '1.5px', help: 'Thickness of the always-on active ring.'},
                {property: '--feezal-switch-label-color', type: 'color', default: 'var(--primary-text-color)', help: 'Label text colour.'},
                {property: '--feezal-switch-size', default: '100cqh', help: 'Track height, drives overall switch size. Default scales with the element height.'},
            ],
            defaultStyle: {width: '80px', height: '32px'},
            discovery: {
                component: 'switch',
                // E156: a lamp can be driven as a plain on/off switch.
                accepts: [switchAcceptsLight],
                map: {
                    state_topic:    'subscribe',
                    command_topic:  'publish',
                    payload_on:     'payload-on',
                    payload_off:    'payload-off',
                    name:           'label',
                    value_template: {attr: 'message-property', transform: 'valueTemplateToPath'}
                }
            }
        };
    }

    static properties = {
        publish:    {type: String,  reflect: true},
        label:      {type: String,  reflect: true},
        payloadOn:  {type: String,  reflect: true, attribute: 'payload-on'},
        payloadOff: {type: String,  reflect: true, attribute: 'payload-off'},
        icons: {type: Boolean, reflect: true},
        _on:   {state: true}
    };

    static styles = [feezalBaseStyles, css`
        :host {
            display: flex;
            align-items: center;
            gap: 8px;
            /* Default size — container-type:size collapses to 0 without an
               explicit height (markup without inline width/height, e.g.
               hand-written or AI-generated sites). Inline styles and the
               editor's defaultStyle override these. */
            width: 80px;
            height: 32px;
            /* Let the MD3 state layer (hover/focus ripple) and the label extend
               past the element box instead of being clipped by the base
               overflow:hidden. */
            overflow: visible;
            /* E38: scale the switch + label with the element size. The track
               height follows the element height (cqh); an explicit
               --feezal-switch-size still wins. */
            container-type: size;

            /* ── Exposed colours (on + off state) ──
               Theme variables first so the switch tracks the active theme;
               concrete fallbacks keep it visible in a theme-less viewer. */
            --feezal-switch-color:        var(--primary-color); /* legacy alias → on-track */
            --feezal-switch-track-on:     var(--feezal-switch-color);
            /* E139: OFF is muted (transparent fill), the active state (ON) carries
               the accent fill, and an always-on active ring (below) signals the
               switch is clickable in BOTH states. */
            --feezal-switch-track-off:    transparent;
            --feezal-switch-thumb-on:     var(--primary-text-color);
            --feezal-switch-thumb-off:    var(--disabled-text-color);
            /* Back-compat alias: --feezal-switch-outline-off still feeds the ring. */
            --feezal-switch-ring-color:   var(--feezal-switch-outline-off, var(--primary-color));
            --feezal-switch-outline-off:  var(--primary-color);
            --feezal-switch-ring-width:   1.5px;
            --feezal-switch-label-color:  var(--primary-text-color);
            --feezal-switch-size:         100cqh;

            /* ── Size tokens (proportional to --feezal-switch-size = track height) ── */
            --md-switch-track-height:            var(--feezal-switch-size);
            --md-switch-track-width:             calc(var(--feezal-switch-size) * 1.625);
            --md-switch-handle-height:           calc(var(--feezal-switch-size) * 0.5);
            --md-switch-handle-width:            calc(var(--feezal-switch-size) * 0.5);
            --md-switch-selected-handle-height:  calc(var(--feezal-switch-size) * 0.75);
            --md-switch-selected-handle-width:   calc(var(--feezal-switch-size) * 0.75);
            --md-switch-pressed-handle-height:   calc(var(--feezal-switch-size) * 0.875);
            --md-switch-pressed-handle-width:    calc(var(--feezal-switch-size) * 0.875);
            --md-switch-with-icon-handle-height: calc(var(--feezal-switch-size) * 0.75);
            --md-switch-with-icon-handle-width:  calc(var(--feezal-switch-size) * 0.75);
            --md-switch-state-layer-size:        calc(var(--feezal-switch-size) * 1.25);
            /* E139: MD3 draws its own outline only on the UNSELECTED track — we
               want the ring in both states, so suppress MD3's and draw our own
               (box-shadow on md-switch below). */
            --md-switch-track-outline-width:     0;

            /* ── Colour tokens ── */
            --md-sys-color-primary: var(--feezal-switch-track-on);
            /* ON (selected) */
            --md-switch-selected-track-color:          var(--feezal-switch-track-on);
            --md-switch-selected-hover-track-color:    var(--feezal-switch-track-on);
            --md-switch-selected-focus-track-color:    var(--feezal-switch-track-on);
            --md-switch-selected-pressed-track-color:  var(--feezal-switch-track-on);
            --md-switch-selected-handle-color:         var(--feezal-switch-thumb-on);
            --md-switch-selected-hover-handle-color:   var(--feezal-switch-thumb-on);
            --md-switch-selected-focus-handle-color:   var(--feezal-switch-thumb-on);
            --md-switch-selected-pressed-handle-color: var(--feezal-switch-thumb-on);
            --md-switch-selected-icon-color:           var(--feezal-switch-track-on);
            --md-switch-selected-hover-icon-color:     var(--feezal-switch-track-on);
            --md-switch-selected-focus-icon-color:     var(--feezal-switch-track-on);
            --md-switch-selected-pressed-icon-color:   var(--feezal-switch-track-on);
            /* OFF (unselected) */
            --md-switch-track-color:                 var(--feezal-switch-track-off);
            --md-switch-hover-track-color:           var(--feezal-switch-track-off);
            --md-switch-focus-track-color:           var(--feezal-switch-track-off);
            --md-switch-pressed-track-color:         var(--feezal-switch-track-off);
            --md-switch-track-outline-color:         var(--feezal-switch-outline-off);
            --md-switch-hover-track-outline-color:   var(--feezal-switch-outline-off);
            --md-switch-focus-track-outline-color:   var(--feezal-switch-outline-off);
            --md-switch-pressed-track-outline-color: var(--feezal-switch-outline-off);
            --md-switch-handle-color:                var(--feezal-switch-thumb-off);
            --md-switch-hover-handle-color:          var(--feezal-switch-thumb-off);
            --md-switch-focus-handle-color:          var(--feezal-switch-thumb-off);
            --md-switch-pressed-handle-color:        var(--feezal-switch-thumb-off);
            --md-switch-icon-color:                  var(--feezal-switch-track-off);
            --md-switch-hover-icon-color:            var(--feezal-switch-track-off);
            --md-switch-focus-icon-color:            var(--feezal-switch-track-off);
            --md-switch-pressed-icon-color:          var(--feezal-switch-track-off);
        }
        /* E139: an always-on active-colour ring around the track — the
           clickability affordance that stays in BOTH ON and OFF states.
           (MD3's own outline only shows when unselected, so it's suppressed
           above and we draw our own pill ring here.) */
        md-switch {
            border-radius: 999px;
            box-shadow: 0 0 0 var(--feezal-switch-ring-width, 1.5px) var(--feezal-switch-ring-color);
        }
        .label {
            font-size: 40cqmin;
            color: var(--feezal-switch-label-color);
            user-select: none;
            white-space: nowrap;
        }
        .editor-ph {
            display: flex; align-items: center; gap: 6px;
            font-size: 12px; color: var(--feezal-switch-color); user-select: none;
        }
        .editor-ph .track {
            width: 44px; height: 24px; border-radius: 12px;
            background: #b0bec5; position: relative;
        }
        .editor-ph .thumb {
            width: 20px; height: 20px; border-radius: 50%;
            background: #fff; position: absolute; top: 2px; left: 2px;
        }
    `];

    constructor() {
        super();
        this.publish    = '';
        this.label      = '';
        this.payloadOn  = 'ON';
        this.payloadOff = 'OFF';
        this.icons = false;
        this._on   = false;
    }

    connectedCallback() {
        super.connectedCallback();
        if (this.subscribe) {
            this.addSubscription(this.subscribe, msg => {
                const v = this.getProperty(msg, this.messageProperty);
                this._on = v === this.payloadOn || v === true || v === 1 || v === '1';
            });
        }
    }

    // ── U113 public contract: .value + composed feezal-change ──────────────
    // Scripts (fzl.val / fzl.on) and system-form read the value and listen
    // here instead of reaching into the shadow root. feezal-change fires for
    // USER edits only — MQTT-driven updates are state, not input.
    get value() { return this._on; }
    set value(v) { this._on = v === true || v === 1 || v === '1' || v === 'true' || v === this.payloadOn; }

    _toggle(e) {
        this._on = e.target.selected;
        if (this.publish) {
            feezal.connection.pub(this.publish, this._on ? this.payloadOn : this.payloadOff);
        }
        feezalEmit(this, 'change');
    }

    render() {
        return html`
            <md-switch ?selected="${this._on}" ?icons="${this.icons}"
                @change="${this._toggle}"></md-switch>
            ${this.label ? html`<span class="label">${this.label}</span>` : ''}`;
    }
}

customElements.define('feezal-element-material-switch', FeezalElementMaterialSwitch);
export {FeezalElementMaterialSwitch};
