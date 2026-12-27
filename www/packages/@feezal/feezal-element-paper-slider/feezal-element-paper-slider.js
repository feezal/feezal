import {html} from '@polymer/polymer/polymer-element.js';
import {FeezalPolymerElement} from "@feezal/feezal-element/feezal-polymer-element.js";

import '@polymer/paper-slider';

import {numericPublishPayload, publishJsonKeyAttribute} from '@feezal/feezal-element';
import {sliderDiscovery} from '@feezal/feezal-element/feezal-discovery-fragments.js';
class FeezalElementPaperSlider extends FeezalPolymerElement {
    static get template() {
        return html`
            <style include="feezal-style-element"></style>
            <style>
                :host {
                    overflow: visible;
                    /* B76: give the track + knob visible, theme-aware defaults.
                       They were unset, so the track resolved to ~the page
                       background (invisible) and the knob was unthemed. Map to
                       the canonical theme vars (each with a hex last-resort).
                       Themes still control the active fill; a per-element
                       Style-inspector value still wins (inline style beats :host). */
                    --paper-slider-container-color: var(--divider-color);
                    --paper-slider-knob-color: var(--primary-text-color);
                    --paper-slider-knob-start-color: var(--primary-text-color);
                }
                paper-slider {
                    width: 100%;
                    height: 100%;
                }
            </style>
            <paper-slider id="slider"
                noink="[[noink]]"
                pin="[[pin]]"
                disabled="[[disabled]]"
                min="[[min]]"
                max="[[max]]"
                step="[[step]]"
            >[[label]]</paper-slider>
        `;
    }
    static get properties() {
        return {
            subscribe: {
                type: String,
                value: '',
                reflectToAttribute: true
            },
            publish: {
                type: String,
                value: '',
                reflectToAttribute: true
            },
            min: {
                type: Number,
                value: 0,
                reflectToAttribute: true
            },
            max: {
                type: Number,
                value: 100,
                reflectToAttribute: true
            },
            // B17: paper-slider's internal step default is 1, which makes
            // sub-integer ranges (Homematic LEVEL 0–1) unusable — expose it.
            step: {
                type: Number,
                value: 1,
                reflectToAttribute: true
            },
            disabled: {
                type: Boolean,
                value: false,
                reflectToAttribute: true
            },
            immediate: {
                type: Boolean,
                value: false,
                reflectToAttribute: true
            },
            immediateThrottle: {
                type: Number,
                value: 100,
                reflectToAttribute: true
            },
            noink: {
                type: Boolean,
                value: false,
                reflectToAttribute: true
            },
            pin: {
                type: Boolean,
                value: true,
                reflectToAttribute: true
            },
            publishJsonKey: {
                type: String,
                value: '',
                reflectToAttribute: true
            }
        }
    }
    static get feezal() {
        return {
            palette: {
                category: 'Paper',
                name: 'Slider',
                color: '#4a6080',
                icon: 'linear_scale'
            },
            // E156: sliders drive the settable numeric axes of other
            // components — a light's brightness / colour temp, and `number`.
            discovery: sliderDiscovery,
            description: 'A horizontal slider bound to a numeric topic: shows the value and publishes the new one.',
            attributes: [
                'subscribe',
                'messageProperty',
                'publish',
                {name: 'min', size: 'half'},
                {name: 'max', size: 'half'},
                {name: 'step', size: 'half', help: 'Step size (default 1). Set e.g. 0.01 for sub-integer ranges like Homematic 0–1.'},
                {name: 'immediate', size: 'half'},
                {name: 'immediateThrottle', size: 'half'},
                {name: 'pin'},
                {name: 'noink'},
                {name: 'disabled'},
                publishJsonKeyAttribute,
            ],
            baseAttribute: 'value',
            styles: [
                'top',
                'left',
                'width',
                'height',
                {'property': '--paper-slider-container-color', type: 'color', default: 'var(--divider-color)', help: 'Track (unfilled bar) colour.'},
                {'property': '--paper-slider-bar-color', type: 'color'},
                {'property': '--paper-slider-active-color', type: 'color', help: 'Filled (active) portion colour.'},
                {'property': '--paper-slider-secondary-color', type: 'color'},
                {'property': '--paper-slider-knob-color', type: 'color', default: 'var(--primary-text-color)', help: 'Knob colour.'},
                {'property': '--paper-slider-disabled-knob-color', type: 'color'},
                {'property': '--paper-slider-pin-color', type: 'color'},
                {'property': '--paper-slider-font-color', type: 'color'},
                {'property': '--paper-slider-markers-color', type: 'color'},
                {'property': '--paper-slider-disabled-active-color', type: 'color'},
                {'property': '--paper-slider-disabled-secondary-color', type: 'color'},
                {'property': '--paper-slider-knob-start-color', type: 'color', default: 'var(--primary-text-color)', help: 'Range-start knob colour.'},
                {'property': '--paper-slider-knob-start-border-color', type: 'color'},
                {'property': '--paper-slider-pin-start-color', type: 'color'},
                {'property': '--paper-slider-height'}
            ],
            restrict: {
                minWidth: 100,
                minHeight: 22
            },
            defaultStyle: {
                width: '100px',
                height: '22px'
            }
        }
    }

    connectedCallback() {
        super.connectedCallback();
        if (this.immediate) {
            this.$.slider.addEventListener('immediate-value-change', this.throttle(() => {
                feezal.connection.pub(this.publish,
                    numericPublishPayload(this.$.slider.immediateValue, this.publishJsonKey));
            }, this.immediateThrottle));
        }
        this.$.slider.addEventListener('change', () => {
            feezal.connection.pub(this.publish,
                numericPublishPayload(this.$.slider.value, this.publishJsonKey));
        });
        this.addSubscription(this.subscribe, msg => {
            if (!this.$.slider.dragging && !this._inThrottle) {
                this.$.slider.setAttribute('value', Number(msg.payload));
            }
        });
    }
}

window.customElements.define('feezal-element-paper-slider', FeezalElementPaperSlider);

export {FeezalElementPaperSlider};