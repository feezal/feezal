/* global feezal */
import {FeezalElement, feezalBaseStyles, html, css, feezalEmit, numericPublishPayload, publishJsonKeyAttribute} from '@feezal/feezal-element';
import '@carbon/web-components/es/components/slider/slider.js';
import {deriveStep} from './derive-step.js';

import {sliderDiscovery} from '@feezal/feezal-element/feezal-discovery-fragments.js';
class FeezalElementCarbonSlider extends FeezalElement {
    static get feezal() {
        return {
            palette: {
                name: 'Slider',
                category: 'Carbon',
                color: '#393939',
                icon: 'linear_scale'
            },
            description: 'IBM Carbon slider. Subscribes to an MQTT topic for the current value and publishes the numeric value on change.',
            // E156: sliders drive the settable numeric axes of other
            // components — a light's brightness / colour temp, and `number`.
            discovery: sliderDiscovery,
            attributes: [
                'subscribe',
                {name: 'message-property', type: 'string', default: 'payload',
                    help: 'Dot-notation path to the value within the MQTT message. Default "payload" uses msg.payload; use e.g. "payload.level" to navigate into a JSON payload.'},
                {name: 'publish',  type: 'mqttTopic', help: 'Topic to publish the numeric value to on change.'},
                {name: 'min',      type: 'number',  help: 'Minimum value.', default: 0},
                {name: 'max',      type: 'number',  help: 'Maximum value.', default: 100},
                {name: 'step',     type: 'number',  help: 'Step size. Empty: derived from the range — (max − min) / 100 — so sub-integer ranges (e.g. Homematic 0–1) stay usable; 1 for the default 0–100 range. An explicit value wins.'},
                publishJsonKeyAttribute
            ],
            styles: [
                'top', 'left', 'width', 'height',
                {property: '--feezal-slider-color',       type: 'color', default: 'var(--primary-color)', help: 'Filled track colour (used as default for --feezal-slider-knob-color).'},
                {property: '--feezal-slider-track-color', type: 'color', default: 'var(--primary-color)', help: 'Unfilled track colour.'},
                {property: '--feezal-slider-knob-color',  type: 'color', default: 'var(--primary-text-color)', help: 'Handle / knob colour.'},
                {property: '--feezal-slider-label-color', type: 'color', default: 'var(--primary-text-color)', help: 'Min/max label colour.'},
            ],
            defaultStyle: {width: '200px', height: '48px'}
        };
    }

    static properties = {
        publish: {type: String,  reflect: true},
        min:     {type: Number,  reflect: true},
        max:     {type: Number,  reflect: true},
        step:    {type: Number,  reflect: true},
        publishJsonKey: {type: String, reflect: true, attribute: 'publish-json-key'},
        _value:  {state: true}
    };

    static styles = [feezalBaseStyles, css`
        :host {
            display: flex;
            align-items: center;
            overflow: visible;
            --feezal-slider-color:       var(--primary-color);
            --feezal-slider-track-color: var(--primary-color);
            --feezal-slider-knob-color:  var(--primary-text-color);
            --feezal-slider-label-color: var(--primary-text-color);
            /* Carbon token wiring — filled track follows border-interactive
               (with interactive as the pressed accent), the knob follows
               layer-selected-inverse, the rest of the track border-subtle. */
            --cds-border-interactive:       var(--feezal-slider-color);
            --cds-interactive:              var(--feezal-slider-color);
            --cds-icon-primary:             var(--feezal-slider-color);
            --cds-layer-selected-inverse:   var(--feezal-slider-knob-color);
            --cds-border-subtle:            var(--feezal-slider-track-color);
            --cds-border-subtle-01:         var(--feezal-slider-track-color);
            --cds-text-primary:        var(--feezal-slider-label-color);
            --cds-text-secondary:      var(--feezal-slider-label-color);
            --cds-focus:               var(--feezal-slider-color);
        }
        cds-slider { width: 100%; }
    `];

    constructor() {
        super();
        this.publish = '';
        this.min     = 0;
        this.max     = 100;
        // B17: step deliberately NOT defaulted — derived from the range when unset.
        this._value  = 0;
    }

    get effectiveStep() {
        return deriveStep(this.step, this.min, this.max);
    }

    connectedCallback() {
        super.connectedCallback();
        if (this.subscribe) {
            this.addSubscription(this.subscribe, msg => {
                const v = Number(this.getProperty(msg, this.messageProperty));
                if (!isNaN(v)) this._value = v;
            });
        }
    }

    // ── U113 public contract: .value + composed feezal-change ──────────────
    // Scripts (fzl.val / fzl.on) and system-form read the value and listen
    // here instead of reaching into the shadow root. feezal-change fires for
    // USER edits only — MQTT-driven updates are state, not input.
    get value() { return Number(this._value); }
    set value(v) { const n = Number(v); if (!isNaN(n)) this._value = n; }

    _change(e) {
        this._value = e.detail.value;
        if (this.publish) {
            feezal.connection.pub(this.publish, numericPublishPayload(this._value, this.publishJsonKey));
        }
        feezalEmit(this, 'change');
    }

    render() {
        return html`
            <cds-slider
                min="${this.min}" max="${this.max}" step="${this.effectiveStep}"
                value="${this._value}"
                hide-text-input
                @cds-slider-changed="${this._change}">
            </cds-slider>`;
    }
}

customElements.define('feezal-element-carbon-slider', FeezalElementCarbonSlider);
export {FeezalElementCarbonSlider, deriveStep};
