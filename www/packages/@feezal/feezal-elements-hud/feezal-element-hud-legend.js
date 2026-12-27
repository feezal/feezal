import {FeezalElement, feezalBaseStyles, html, css} from '@feezal/feezal-element';
import {asList, pick, PickController, hudStyles, hudStyleEntries} from './hud-shared.js';
import {legend as example} from './hud-examples.js';

/**
 * feezal-element-hud-legend — what the colours of the network map mean.
 *
 * `items`: [{label, kind}], kind 1 to 3 as in the map's flows, 0 for links without a reading.
 * A click shows this kind alone on the map of the same page, another click or Escape shows everything again.
 */
class FeezalElementHudLegend extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'Flow Legend', category: 'HUD', color: '#0f5b78', icon: 'legend_toggle'},
            description: 'Names the colours of the flows on the network map; a click shows one of them alone.',
            attributes: [
                {name: 'items', type: 'objectList', itemFields: [{key: 'label'}, {key: 'kind', type: 'select', options: ['1', '2', '3', '0']}],
                    help: 'One row per colour: kind 1 to 3 as in the links of the map, 0 for links without a reading.'},
            ],
            styles: ['top', 'left', 'width', 'height', 'font-size', ...hudStyleEntries,
                {property: '--feezal-hud-series-2', type: 'color', default: 'var(--accent-color)', help: 'Colour of the second kind of flow.'},
                {property: '--feezal-hud-series-3', type: 'color', default: 'var(--secondary-text-color)', help: 'Colour of the third kind of flow.'}],
            defaultStyle: {width: '150px', height: '92px'},
        };
    }

    static properties = {items: {type: String, reflect: true}};

    static styles = [feezalBaseStyles, hudStyles, css`
        :host { font-size: 15px; }
        button { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; line-height: 1.5; color: var(--_ink2); cursor: pointer; }
        button:hover, button[aria-pressed=true] { color: var(--_ink); }
        button:focus-visible { outline: 2px solid var(--_c); }
        i { width: 26px; height: 6px; flex: none; background: var(--_c); }
        .k2 i { background: var(--feezal-hud-series-2, var(--accent-color)); }
        .k3 i { background: var(--feezal-hud-series-3, var(--_ink2)); }
        .k0 i { height: 2px; background: color-mix(in srgb, var(--_c) 40%, var(--_bg)); }
        .others i { opacity: 0.3; }
    `];

    constructor() {
        super();
        this.items = '';
        new PickController(this);
    }

    render() {
        const now = pick.now;
        const items = asList(this.items);
        return html`${(items.length || !window.feezal?.isEditor ? items : example).map(({label, kind: chosen}) => {
            // a new row in the inspector has an empty kind and shows the first choice
            const kind = [0, 1, 2, 3].includes(Number(chosen)) && chosen !== '' && chosen !== null ? Number(chosen) : 1;
            const key = `kind ${kind}`;
            return html`<button class="k${kind} ${now && now.key !== key ? 'others' : ''}" aria-pressed="${now?.key === key}"
                @click="${() => pick.set({key, owner: this, kind})}"><i></i>${label}</button>`;
        })}`;
    }
}

customElements.define('feezal-element-hud-legend', FeezalElementHudLegend);
export {FeezalElementHudLegend};
