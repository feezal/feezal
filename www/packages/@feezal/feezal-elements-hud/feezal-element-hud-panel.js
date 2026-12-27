import {FeezalElement, feezalBaseStyles, html, css} from '@feezal/feezal-element';
import {fillTemplate, safeHref, hudAvailability, hudStyles, hudStyleEntries, payloadValue} from './hud-shared.js';
import {ValueTopic} from './hud-topics.js';

/**
 * feezal-element-hud-panel — a frame with cut corners, a title and a note. Decoration only:
 * place it first and the elements it frames on top of it.
 */
class FeezalElementHudPanel extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'Panel', category: 'HUD', color: '#0f5b78', icon: 'crop_din'},
            description: 'Framed background with a title. Put other elements on top of it.',
            frame: true,
            attributes: [
                {name: 'frame', type: 'select', options: ['cut', 'none'], default: 'cut', help: 'cut: framed panel. none: only the title, e.g. as the headline of a page.'},
                {name: 'title', type: 'string', help: 'Title at the upper left.'},
                {name: 'href', type: 'string', help: 'Web address the title opens in a new tab.'},
                {name: 'note', type: 'string', help: 'Small text at the upper right. {value} or {path.in.payload} is filled from the subscribed topic; {path:1} fixes the decimals.'},
                {name: 'subscribe', type: 'mqttTopic', help: 'Topic for the values in the note.'},
                {name: 'message-property', type: 'string', default: 'payload', help: 'Dot-notation path to the value within the MQTT message. Default: payload'},
                ...hudAvailability(),
            ],
            styles: ['top', 'left', 'width', 'height', 'font-size', ...hudStyleEntries,
                {property: '--feezal-hud-panel-background', type: 'color', default: 'var(--card-background-color)', help: 'Panel background.'}],
            restrict: {minWidth: 80, minHeight: 48},
            defaultStyle: {width: '372px', height: '220px'},
        };
    }

    static properties = {
        frame: {type: String, reflect: true},
        title: {type: String, reflect: true},
        href: {type: String, reflect: true},
        note: {type: String, reflect: true},
        _data: {state: true},
    };

    static styles = [feezalBaseStyles, hudStyles, css`
        :host { --_cut: 16px; position: relative; }
        .frame, .fill { position: absolute; inset: 0; clip-path: polygon(0 0, calc(100% - var(--_cut)) 0, 100% var(--_cut), 100% 100%, var(--_cut) 100%, 0 calc(100% - var(--_cut))); }
        .frame { background: var(--_line); }
        .fill { inset: 1px; background: var(--feezal-hud-panel-background, var(--card-background-color)); }
        .bar { position: absolute; left: 0; top: 0; width: 64px; height: 2px; background: var(--_c); box-shadow: 0 0 var(--_glow) var(--_c); }
        header { position: absolute; left: 16px; right: 16px; top: 13px; display: flex; justify-content: space-between; align-items: baseline; gap: 12px; white-space: nowrap; }
        h2 { margin: 0; font-family: var(--_display); font-size: 1.06em; font-weight: 600; line-height: 1.3; font-variant-numeric: normal; letter-spacing: 0.05em; overflow: hidden; text-overflow: ellipsis; }
        :host([frame='none']) header { left: 0; right: 0; top: 0; }
        :host([frame='none']) h2 { font-size: 1em; letter-spacing: 0.14em; }
        small { font-size: 0.94em; color: var(--_ink2); }
    `];

    constructor() {
        super();
        this.frame = 'cut';
        this.title = '';
        this.href = '';
        this.note = '';
        this._data = undefined;
        new ValueTopic(this, value => { this._data = payloadValue(value); }, () => { this._data = undefined; });
    }

    render() {
        const href = safeHref(this.href);
        const title = this.title || (window.feezal?.isEditor && !this.note ? 'Title' : '');
        return html`${this.frame === 'none' ? '' : html`<div class="frame"></div><div class="fill"></div><div class="bar"></div>`}
            <header><h2>${href ? html`<a href="${href}" target="_blank" rel="noopener">${title}</a>` : title}</h2>
            <small>${fillTemplate(this.note, this._data)}</small></header>`;
    }
}

customElements.define('feezal-element-hud-panel', FeezalElementHudPanel);
export {FeezalElementHudPanel};
