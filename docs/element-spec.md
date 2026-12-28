# feezal Element Authoring Specification

This document is the single reference for building, publishing, and configuring `feezal-element-*` packages. Read it in full before writing a new element.

**Licensing:** the element base class `@feezal/feezal-element` and the viewer runtime your element runs inside are MIT-licensed — subclassing the base class does **not** place your element under feezal's AGPL (which covers only the server and editor). You may license and distribute your element packages under any terms you choose; the official `create-feezal-element` scaffolding defaults to MIT.

---

## 1. Package conventions

| Rule | Detail |
|---|---|
| npm scope | Must be published under an npm scope, e.g. `@yourscope/feezal-element-mywidget` |
| Element name | `feezal-element-<category>-<name>`, e.g. `feezal-element-basic-gauge` |
| Reserved categories | `basic` and `system` and `layout` are owned by the feezal project |
| One element per package | The package name, filename and custom-element tag name must all be identical. **Exception:** multi-element family packages, see §1.1. |
| Entry point | `package.json` `"main"` must point to the JS file that calls `customElements.define(…)` |
| Versioning | Bump the **patch** version in `package.json` with every change. Major versions are lockstep across all `@feezal/*` packages; minor/patch are independent. |

### 1.1 Multi-element family packages (N29 Phase B)

A themed element *family* may ship as **one package defining many custom-element tags**. The package is named with the **plural** prefix — `feezal-elements-<family>` (e.g. `@feezal/feezal-elements-metro`) — and declares its exposed tags in a load-bearing manifest in `package.json`:

```json
{
  "name": "@feezal/feezal-elements-metro",
  "main": "index.js",
  "keywords": ["feezal", "feezal-element", "feezal-elements", "mqtt", "dashboard"],
  "feezal": {
    "type": "elements",
    "elements": [
      "feezal-element-metro-tile",
      "feezal-element-metro-live-tile",
      "feezal-element-metro-appbar"
    ]
  }
}
```

- The entry point imports every element module and `customElements.define()`s **all** listed tags; a shared family base class is bundled once (the point of this shape over per-element packages).
- `feezal.elements` lists the **tag names** the bundle defines. This manifest is how the editor palette, the `window.feezal.elements` registry and export tree-shaking learn which tags the package exposes — a tag not listed there is invisible to the editor.
- The individual tags keep the standard `feezal-element-<category>-<name>` form; each element follows every other rule in this spec unchanged.
- `feezal.type` must be `"elements"`. (`"bundle"` is the N29 Phase A *aggregator* shape: a code-less package whose `feezal.elements` lists member **package names** installed separately.)
- Keywords: carry **both** `feezal-element` and `feezal-elements` so the package is found under the Elements and Sets filters of the in-editor package search.

See [element-families.md](element-families.md) for the family repo layout, publishing and dev workflow.

---

## 2. Base class

Import and extend `FeezalElement` from `@feezal/feezal-element`:

```js
import { FeezalElement, feezalBaseStyles, html, css } from '@feezal/feezal-element';

class FeezalElementMyWidget extends FeezalElement {
    static styles = [feezalBaseStyles, css`
        /* your element styles */
    `];
    // …
}
customElements.define('feezal-element-my-widget', FeezalElementMyWidget);
export { FeezalElementMyWidget };
```

`FeezalElement` extends Lit's `LitElement` and provides:

- `addSubscription(topic, callback)` — subscribe to an MQTT topic; automatically cleaned up on `disconnectedCallback`.
- `getProperty(msg, propertyPath)` — extract a nested value from an MQTT message object using dot-notation (e.g. `'payload.state'`).
- `_payloadCast(type, payload)` — coerce a raw MQTT string payload to a JS type.
- `this.messageProperty` — the resolved global message-property attribute (default: `'payload'`).
- Standard MQTT lifecycle: subscribes on `connectedCallback`, unsubscribes on `disconnectedCallback`.

Pseudo-elements (navigation, connection status overlays) that don't use MQTT may extend `LitElement` directly instead.

---

## 2b. Behavior controllers (E137) — shared device-function contracts

For device *functions* that exist across multiple style families (sensor, contact, climate — light/cover/wled to follow), the **entire MQTT behavior lives in a shared controller package**, not in the element. The element is a **view**: it renders its family's chrome from the controller's state fields and forwards gestures to the controller's commands. Never re-implement a function's wiring, parsing, or publishing inside an element when a controller for that function exists.

### 2b.1 The packages

One workspace package per function under `www/packages/@feezal/`:

| Package | Controller | Adopted by |
|---|---|---|
| `@feezal/feezal-controller-sensor` | `SensorController` | circle-motion, glass-occupancy, metro-occupancy |
| `@feezal/feezal-controller-contact` | `ContactController` | material/glass/metro-contact |
| `@feezal/feezal-controller-climate` | `ClimateController` | material/glass/metro-climate |

Each package exports **one unit of four parts**:

1. **The controller class** — a Lit Reactive Controller (`host.addController(this)`; wires subscriptions in `hostConnected` via `host.addSubscription`, cleans up timers in `hostDisconnected`).
2. **The attribute-descriptor fragment** — e.g. `climateAttributes`: the complete shared attribute contract (names, types, defaults, help), spread into the family's `feezal.attributes`.
3. **The `discovery.map` fragment** — e.g. `climateDiscoveryMap`: used as `discovery: {component: '…', map: climateDiscoveryMap}` by every family.
4. **The consumed-set declaration** — e.g. `CLIMATE_CONSUMED_ATTRIBUTES` (derived from the fragment). The parity test `www/test-browser/feezal-controller-parity.test.js` checks every adopting element against it (E114 by construction) — register new adopters there.

The server's package scan ignores `feezal-controller-*` (only `feezal-element-*`/`feezal-elements-*`/`feezal-theme-*`/`feezal-icons-*` are elements/themes), but the packages must be registered in `www/package.json` `dependencies` like any workspace package.

### 2b.2 Consuming a controller (writing a new family view)

```js
import {ClimateController, climateAttributes, climateDiscoveryMap} from '@feezal/feezal-controller-climate';

class FeezalElementMyfamilyClimate extends FeezalElement {
    static get feezal() {
        return {
            palette: {…},
            discovery: {component: 'climate', map: climateDiscoveryMap},
            attributes: [
                ...climateAttributes,          // the shared contract, declared ONCE
                {name: 'label', type: 'string', help: '…'},   // family extras after it
            ],
        };
    }

    constructor() {
        super();
        // The behavior layer — wires/parses/publishes; this view renders.
        this.climate = new ClimateController(this /*, {family flags} */);
    }

    _subscribe() { /* device cards manage subscriptions via the controller */ }

    updated(changed) {
        super.updated(changed);
        this.climate.rewireIfChanged();   // live-canvas topic edits re-wire
    }

    render() {
        // Read plain state fields; call commands on gestures.
        return html`…${this.climate.setpoint}… @click=${() => this.climate.setMode(m)}…`;
    }
}
```

Rules that make this work:

- **Config is read from host attributes.** The controller reads `host.getAttribute('subscribe-setpoint')` etc. — it does not care what the family's Lit property is called. The element must still **declare the attributes as reflected Lit properties** so attribute edits trigger `updated()` (and thereby `rewireIfChanged()`).
- **State is plain fields + `host.requestUpdate()`.** Views read `this.climate.mode`, `this.climate.batteryLow`, … directly; no reactive `_state` properties for controller-owned state.
- **Family quirks are constructor option flags, not forks.** Precedents: `new ClimateController(this, {json: false, actualFromSubscribe: true})` (metro has no json payload mode and reads the actual temperature from `subscribe`), `{humidity: true}` (material renders humidity). If a family needs different behavior, add a flag to the controller — never copy the behavior out.
- **Per-family inspector structure is merged onto the fragment by name.** The fragment carries no `section`/`visibleWhen`/`advanced` metadata; a family that wants the U39 structured inspector decorates it:

  ```js
  const MY_UI = {'subscribe-setpoint': {section: 'Connection'}, /* … */};
  attributes: [...climateAttributes.map(a => ({...a, ...MY_UI[a.name]}))]
  ```

  A family that legitimately does not support a capability filters the fragment (`.filter(a => !METRO_OMIT.includes(a.name))`) **and documents the exclusion in the parity test**.

### 2b.3 Authoring a new controller

When a *new* device function is shared by two or more families, extract its behavior the same way: create `@feezal/feezal-controller-<function>` exporting the four-part unit, keep the class host-agnostic (everything through `host.addSubscription` / `host.getProperty` / `host.requestUpdate` / attributes), and add the adopters to the parity test. Cross-controller shared machinery — `payloadMatch`, `SettlingController` (E127), `feezal-sensor-types` (`SENSOR_TYPES`, `batteryLowAttributes`, `batteryLowFromValue`), payload/`message-property` extraction — lives in `@feezal/feezal-element`, **not** in a controller package; import it from there.

The E124 battery contract (`subscribe-battery-low` + `message-property-battery-low` + `payload-battery-low` + `battery-low-threshold`, rendered as a warning badge, never an availability blackout) ships inside every battery-relevant fragment via `batteryLowAttributes` — new battery-capable functions include it the same way.

---

## 3. The `static get feezal()` descriptor

This is the single source of truth the editor uses to render the palette, attribute inspector, and style inspector. It must be a static getter returning a plain object.

```js
static get feezal() {
    return {
        palette:     { … },   // Editor palette entry (required)
        attributes:  [ … ],   // Attribute inspector fields
        styles:      [ … ],   // Style inspector fields
        description: '',      // Optional element-level help text
        links:       [ … ],   // Optional links shown in the help panel
        restrict:    { … },   // Optional resize constraints
        frame:       true,    // Optional: a background other elements are put on (the assistant's check then expects them on top)
        defaultStyle: { … },  // Optional initial inline styles applied on drop
        discovery:   { … },   // Optional HA MQTT autodiscovery descriptor (§3.7)
        inspector:   '…',     // Optional custom inspector tag name (§3.8)
    };
}
```

### 3.1 `palette`

Controls how the element appears in the editor palette sidebar.

```js
palette: {
    name:     'My Widget',     // Display name (required)
    category: 'Basic',         // Group heading in the palette (required)
    color:    '#4a6080',       // The family colour: the icon tile's background (required, hex)
    icon:     'widgets'        // Symbolic icon: a Material Icons ligature name
}
```

**`icon`** is what the editor shows for the element in the palette (on a tile in `color`), in the Layers tree and in
the inspector's selection badge. Pick a glyph that says what the element *is* (`lightbulb`, `thermostat`, `speed`,
`smart_button`), and use the same one as the other families' element of the same function. **Every built-in
element declares one** (`www/test/element-icons.test.js` fails otherwise, and on a name the bundled Material Icons
font does not have). A third-party element without one gets its category's icon (`www/src/feezal-element-icon.js`),
so it is optional there — but an element with its own icon is found faster.

**Palette categories** render in this fixed order in the sidebar: **Basic → Layout → System → Circle → Glass → Metro → Material → Carbon → Paper → Panel → TUI → HUD** (E133).

| Category | Use for |
|---|---|
| `Basic` | General-purpose display and input widgets |
| `Layout` | View/layout containers (app shell, flex, responsive, repeater) |
| `System` | Infrastructure: connection status, navigation, availability |
| `Circle` | Device-control cards (light, climate, cover, lock, fan, …) — the circular-slider design language; tags carry the historical `material-*` prefix |
| `Glass` / `Metro` / `Carbon` / `Paper` / `Panel` / `TUI` / `HUD` | The styled element families |
| `Material` | MD3 display/input widgets that are not device-control cards (button, checkbox, gauge, slider, …) |

> The palette category is a plain string — it only controls grouping. The element tag may start with `feezal-element-material-*` while its `palette.category` is `'Circle'`. Use `'Circle'` for anything that represents and controls a physical device (E133 — formerly `'Device'`, then `'Material'`).

### 3.2 `attributes`

An array of attribute descriptors. Each entry may be either a plain string (attribute name only, text input, no extra config) or an object:

```js
attributes: [
    'subscribe',          // plain string — basic text input
    {
        name:     'my-attr',      // HTML attribute name (kebab-case), REQUIRED
        type:     'string',       // Control type — see table below
        options:  ['a', 'b'],     // Required when type is 'select'
        default:  '',             // Default value shown as placeholder in inspector
        defaultI18n: {de: '…'},   // A27: locale-aware DISPLAY default (see §3.2.3)
        help:     'Tooltip text shown next to the attribute label.',
        tooltip:  'HTML title on the input field.',
        min:      0,              // For type:'number' inputs
        max:      100,
        step:     1,
        textarea: false,          // Use a multi-line textarea instead of sl-input
        template: false,          // Store value in a <template> child, not as an attribute
        list:     false,          // Render as an editable key/value list (see §3.2.1)
        columns:  ['key','val'],  // Column names when list:true
        validator: v => Boolean(v), // Optional; return false to mark input invalid
        // ── U39: structured inspector (all optional) ──
        section:  'Connection',   // Collapsible group heading (see §3.2.2)
        advanced: false,          // Tuck behind the section's "Advanced" disclosure
        visibleWhen: {attr: 'payload-mode', equals: 'separate'} // Conditional visibility (§3.2.2)
    }
]
```

**Supported `type` values:**

| `type` | Control rendered |
|---|---|
| `'string'` (default) | Text input |
| `'number'` | Number input |
| `'boolean'` | Checkbox |
| `'color'` | Text input + native colour picker |
| `'select'` | Dropdown — requires `options` array |
| `'mqttTopic'` | Text input with live MQTT topic autocomplete |
| `'objectList'` | Generic list editor for JSON-array attributes (U35) — see §3.2.1 |

Auto-detection rules (when `type` is omitted):
- Attribute name contains `color` → colour picker
- Attribute name is `subscribe`, `publish`, or contains `topic` → MQTT topic autocomplete
- Lit `static properties` declares the property as `Boolean` → checkbox
- Otherwise → text input

#### 3.2.1 `objectList` attributes (U35)

For attributes holding a **JSON array**, declare `type: 'objectList'` to get a comfortable list editor in the inspector — one row per item, ＋ add, per-row ✕ delete, drag-handle reordering — instead of a raw JSON string input:

```js
{name: 'options', type: 'objectList',
 itemFields: [{key: 'value'}, {key: 'label'}],
 help: 'One row per option.'}
```

- **`itemFields`** names the per-item fields and their input types: `{key, type?, options?, placeholder?}` with `type` one of `'string'` (default), `'number'` (emits numbers), `'boolean'` (checkbox; emits `true`/`false`, a field that was never touched is `''`), `'color'` (text + swatch picker), `'select'` (requires `options`), `'mqttTopic'` (topic autocomplete). Omitted → the canonical `[{key:'label'},{key:'value'}]` pair.
- **`ref: 'nodes.id'`** on a field says that it names a row of another list of the same element (here the `id` of a row in `nodes`). The assistant is told so, and its proposals are checked for names that do not exist.
- **Bare-string arrays** (`["low","high"]`): declare a single field with an empty key — `itemFields: [{key: '', placeholder: 'preset'}]`.
- **The attribute stays the single source of truth:** the control parses/serializes the same JSON string attribute — source mode, MQTT `setattribute`, and saved views are untouched. An unparseable existing value falls back to a raw text input (never destroyed).
- The legacy `list: true` + `columns: ['a','b']` form still works (columns map to string-typed `itemFields`).

#### 3.2.2 Structured inspector — sections, conditional visibility, advanced (U39)

Attribute-heavy elements (dual-mode climate/cover cards, …) get a flat wall of ~25 fields, half irrelevant at any time. Three **optional** descriptor fields structure the standard inspector — no per-element UI code, and elements that omit them render exactly as before (one flat list).

- **`section: 'Name'`** — groups the attribute under a collapsible heading. Attributes without a `section` stay in a leading, header-less group (so a partly-annotated element still looks natural). Groups appear in first-appearance order. Sections named **`Availability`** or **`Advanced`** (case-insensitive) **start collapsed**; all others start expanded. Collapse state is per-selection (not persisted).
- **`advanced: true`** — moves the field into its section's **"Advanced"** disclosure (collapsed), for rarely-touched knobs like the `message-property-*` twins.
- **`visibleWhen`** — show the field only when another attribute has a given value. Shape:
  ```js
  visibleWhen: {attr: 'payload-mode', equals: 'separate'}   // single value
  visibleWhen: {attr: 'mode', equals: ['heat', 'auto']}      // any-of (array)
  visibleWhen: [{attr: 'payload-mode', equals: 'separate'},  // array of conditions = AND
                {attr: 'show-valve',  equals: true}]
  ```
  `equals` is compared against the controlling attribute's **effective** value (its inline value, else its descriptor `default`), with boolean/number coercion (`true`/`'true'`, `1`/`'1'` match). A section with no currently-visible fields is not rendered. Re-evaluated live as the user edits the controlling attribute.

**Multi-select** (U17): grouping/visibility operate on the already-intersected attribute set, evaluated against the primary element's values.

**Reference:** `glass-climate` — `payload-mode` gates the json vs separate topic sets via `visibleWhen`, the `message-property-*` twins are `advanced`, and Setpoint/Display/Availability sections tidy the rest.

### 3.2.3 Locale-aware display defaults — `defaultI18n` (A27)

A descriptor whose default is **display text** (state words like `label-on`, `text-open`, `done-label`) may carry an inline locale dictionary:

```js
{name: 'label-on', type: 'string', default: 'On', defaultI18n: {de: 'Ein'}}
```

- **The dict's presence IS the opt-in.** A descriptor without one is never localized — so `payload-*` and every other wire-protocol attribute simply carries no dict and can never be touched. Never add a dict to a payload/topic attribute.
- `default` stays the **en source string and final fallback**; resolution walks the BCP-47 chain (`de-AT → de → en`, shared `resolveLocaleChain`). The locale comes from `feezal.locale` → the `<feezal-site locale>` attribute → the browser (`currentLocale()` in `@feezal/feezal-element/feezal-locale.js`).
- The base class applies the resolved default **on connect and on `feezal-locale-change`**, only when the author never set the attribute — explicit values always win, and nothing is materialised into the saved HTML (a shared dashboard renders "On" on an English tablet and "Ein" on a German one).
- **The backing Lit property must NOT `reflect`.** Lit reflects constructor defaults on the first update, which bakes `text-on="On"` into every saved dashboard and destroys the has-the-author-set-this signal. Declare `{type: String, attribute: 'label-on'}` — attribute → property sync is all that is needed. (The base class heals pre-existing baked defaults: an attribute whose value equals the en default is treated as reflection junk, removed, and localized.)
- Keep dicts small and inline (en + de today) — element packages stay self-contained (A23/A24); no central catalog.

### 3.3 `styles`

An array of CSS property names (strings) or CSS custom property descriptors that the Style inspector exposes for this element.

```js
styles: [
    'top', 'left', 'width', 'height',        // position / size (always include these)
    'font-size', 'color', 'background',       // standard CSS property strings
    {
        property: '--feezal-widget-color',    // CSS custom property (see §5.2)
        type:     'color',
        default:  'var(--primary-color)',
        help:     'Accent colour for this element.'
    }
]
```

Properties in `CSS_ENUMS` (display, flex-direction, align-items, etc.) are automatically rendered as dropdowns.

**Every element that has meaningful colours should expose those colours as `--feezal-*` descriptors here** (see §5.2 for the full pattern and naming conventions).

#### Style groups — custom style editors (N34)

A `styles` entry may declare a **virtual group** instead of a single property. The Style inspector then renders a custom editor widget in place of a value row — the CSS counterpart of the §3.8 custom attribute inspector:

```js
styles: ['top', 'left', 'width', 'height',
    {group: 'background', editor: 'feezal-style-editor-background', label: 'Background'}]
```

- `group` — a virtual id, **not** a real CSS property. The entry owns a whole CSS longhand *family*.
- `editor` — the custom-element tag the inspector mounts (`document.createElement(tag)`, exactly like §3.8). The widget receives the selection via `.elements` (primary element in `.element`) and should surface a "mixed" state on multi-select rather than silently showing the first element's values.
- `label` — heading shown above the widget (defaults to the group id).
- `covers` *(optional)* — the longhand properties the group owns. Usually omitted: the editor class declares them via `static covers = [...]`; an explicit descriptor list wins.

The inspector **suppresses** the covered longhands everywhere else — they don't appear as stray custom-property rows and the "Add CSS property" field refuses them. The widget emits a **multi-property** change event applied atomically to every selected element (one history checkpoint):

```js
this.dispatchEvent(new CustomEvent('feezal-style-changed', {
    detail: {props: {'background-image': "url('/a.jpg')", 'background-size': 'cover', 'background-color': null}},
    bubbles: true, composed: true,
}));   // null/'' removes the property
```

Only longhands should be written (never a shorthand) so the values round-trip cleanly back into the widget's fields on re-select. When the inspector detects an out-of-band change to a covered longhand it calls the widget's optional `refresh()` method.

**First consumer:** `feezal-view` declares the `background` group; `feezal-style-editor-background` (editor bundle, `www/src/`) renders a unified Background editor with the modes Solid colour (default — a free value input accepting hex/named/`var(--…)` plus a resolving swatch, like the element colour-var rows; empty = theme default `var(--primary-background-color)`) / Image (size/repeat/3×3 position anchors) / Gradient (linear/radial builder with ordered colour stops and live preview). Built-in group editors are authoring UI and live in `www/src/` — an element package may also ship its own editor tag (it resolves through `customElements` just like §3.8 inspectors).

### 3.4 `description` and `links`

Optional element-level documentation shown in a collapsible **Help** panel at the bottom of the Attributes inspector:

```js
description: 'Shows a numeric value received over MQTT.',
links: [
    { label: 'MQTT topic format docs', url: 'https://example.com/docs' }
]
```

### 3.5 `restrict`

Minimum size constraints applied by the resize handle:

```js
restrict: { minWidth: 40, minHeight: 20 }
```

### 3.6 `defaultStyle`

Inline CSS properties (camelCase) applied immediately when the element is dropped onto the canvas:

```js
defaultStyle: { width: '80px', height: '40px', textAlign: 'right' }
```

### 3.7 `discovery` — HA MQTT autodiscovery

Declare a `discovery` key to enable the feezal editor to auto-wire the element from a Home Assistant MQTT autodiscovery config message. This is what already-implemented elements like `feezal-element-material-switch` and `feezal-element-material-checkbox` use.

```js
discovery: {
    component: 'switch',               // HA discovery component type (string or string[])
    map: {
        // discovery key  →  element attribute name (string shorthand)
        //               or  {attr: 'name'} object form
        //               or  {attr: 'name', transform: 'transformName'}
        state_topic:    {attr: 'subscribe'},
        command_topic:  {attr: 'publish'},
        payload_on:     {attr: 'payload-on'},
        payload_off:    {attr: 'payload-off'},
        name:           'label',        // string shorthand = attribute name directly
        value_template: {attr: 'message-property', transform: 'valueTemplateToPath'},
    }
}
```

**Map value forms:**
- `'attr-name'` — string shorthand: discovery value written directly to the named attribute
- `{attr: 'attr-name'}` — explicit object form, same result
- `{attr: 'attr-name', transform: 'transformName'}` — apply a named transform before writing

**Available transforms:**
- `valueTemplateToPath` — converts a Jinja2 `value_template` (e.g. `{{ value_json.state }}`) to a dot-notation path (`state`). Always map `value_template → message-property` with this transform.

Map **only the attributes the element actually uses**. Discovery is applied as a one-time snapshot; the element persists a `discovery-id` attribute (a `reflect: true` Lit property) for future re-sync.

### 3.8 `inspector` — custom inspector

For elements with complex, repeating, or visual-layout configuration, replace the flat attribute form with a custom Web Component:

```js
inspector: 'feezal-element-my-widget-inspector'   // custom element tag name
```

The tag must be defined via `customElements.define` in the **same package file** — no separate registration needed. The style inspector (position, size, background, etc.) is still rendered below it automatically. The selected element reference is passed as a `.element` reactive property. Changes are written back by dispatching `feezal-attribute-changed` custom events:

```js
this.dispatchEvent(new CustomEvent('feezal-attribute-changed', {
    bubbles: true, composed: true,
    detail: { name: 'series', value: JSON.stringify(newSeries) }
}));
```

See §8.3 for custom inspector design guidelines.

#### Topic fields: use `feezal-topic-input` (B28)

Every MQTT-topic field in a custom inspector must offer the same server-backed autocompletion as the generic attribute inspector. Don't wire that up per element — use the shared component from the base package:

```js
import '@feezal/feezal-element/feezal-topic-input.js';
```

```js
html`<feezal-topic-input size="small" label="Subscribe"
    placeholder="mqtt/topic"
    value="${this._val('subscribe')}"
    @sl-change="${e => this._emit('subscribe', e.target.value)}"></feezal-topic-input>`
```

It wraps an `sl-input` and adds the completion dropdown (debounced fetch of `/api/topics/completions`, arrow-key navigation, Enter to pick, descend on intermediate `topic/` completions, Escape/Tab to dismiss). `value` is kept in sync and composed `sl-input`/`sl-change` events are re-emitted, so handlers reading `e.target.value` work exactly as with a plain `sl-input`. Pass `label` for an sl-input label, or keep rendering your own `<label>` above it and omit the attribute.

---

## 4. MQTT topic binding

### 4.0 Naming convention: the `subscribe` attribute

Every element's **primary** MQTT subscription **must** use the attribute named `subscribe` — the one inherited from `FeezalElement`. This name is not arbitrary: `FeezalElement._subscribe()` uses it for two things:

1. **Primary state** — a message on the exact `<subscribe>` topic sets the element's `baseAttribute` (see below).
2. **A reserved runtime-control channel** — a small set of **distinct, exact** sub-topics that let any attribute, style property or CSS class be changed at runtime via MQTT:

   | Topic | Payload | Effect |
   |---|---|---|
   | `<subscribe>/setattribute` | object, e.g. `{ "icon":"wifi", "label":"Kitchen" }` | `setAttribute` for each key |
   | `<subscribe>/removeattribute` | `"icon"` or `["icon","label"]` | `removeAttribute` for each name |
   | `<subscribe>/setstyle` | object, e.g. `{ "color":"red", "opacity":"0.5" }` | merged into the element's inline style |
   | `<subscribe>/removestyle` | `"color"` or `["color","opacity"]` | removes each style property |
   | `<subscribe>/addclass` | `"name"` | `classList.add` |
   | `<subscribe>/removeclass` | `"name"` | `classList.remove` |

   The payload is read through `message-property` (default `payload`), so these honour the same extraction path as the primary topic. Because every control topic is an **exact** subscription (there is **no `<subscribe>/#` wildcard**), device telemetry published on sibling topics that happen to share the base topic — e.g. `<subscribe>/linkquality`, `<subscribe>/power`, `<subscribe>/update/...` — is **never** ingested and can never pollute the element.

> **Editor behaviour.** In the editor these subscriptions are gated by the *Editor settings → "Prevent MQTT element manipulation in editor"* toggle (default **on**), so live broker values are never written onto elements and serialized into the saved view. In the viewer they are always active.

This derived mechanism only works when the primary topic is stored in the base-class `subscribe` property.

| ✅ Correct | ❌ Wrong |
|---|---|
| `{name: 'subscribe', type: 'mqttTopic', ...}` | `{name: 'subscribe-state', ...}` |
| `{name: 'subscribe', type: 'mqttTopic', ...}` | `{name: 'subscribe-src', ...}` |
| `{name: 'subscribe', type: 'mqttTopic', ...}` | `{name: 'subscribe-value', ...}` |

**Single-topic elements** declare only `subscribe` as their MQTT attribute. **Multi-topic elements** use `subscribe` for the primary / most-important topic and `subscribe-<suffix>` for secondary topics.

When an element supports multiple modes (e.g. a JSON base-topic mode and a per-property separate-topic mode), the `subscribe` attribute must carry the primary topic in **both** modes. Its `help` text must clearly describe the role in each mode — for example: `'JSON mode: base topic carrying the full state object. Separate mode: on/off state topic.'`

**`baseAttribute`** ties messages arriving on the plain `<subscribe>` topic (no sub-path) to a specific element attribute. Declare it in `static get feezal()` when the primary topic sets something other than a generic reactive state (e.g. `baseAttribute: 'value'` for a number display element, `baseAttribute: 'src'` for a camera / image element).

### 4.1 Subscribing

Override `connectedCallback` and call `addSubscription`:

```js
connectedCallback() {
    super.connectedCallback();
    if (this.subscribe) {
        this.addSubscription(this.subscribe, msg => {
            this._value = this.getProperty(msg, this.messageProperty);
        });
    }
}
```

`this.subscribe` is the inherited `subscribe` attribute from `FeezalElement`. Unsubscription is handled automatically on `disconnectedCallback`.

### 4.2 Publishing

Use `feezal.connection.pub(topic, payload)`:

```js
_onClick() {
    if (this.publish) {
        feezal.connection.pub(this.publish, this._on ? 'OFF' : 'ON');
    }
}
```

### 4.2b Public value/event contract — `.value` + composed `feezal-*` events (U113)

Scripts (`fzl.val` / `fzl.on`) and the **Form** element (`system-form`) read an
element's value and react to user input **without reaching into its shadow
root**. An element that takes user input should implement the contract:

- **`.value` getter** (and a setter where sensible) exposing the current
  value in its natural type — string for inputs/selects/radios, number for
  sliders, boolean for checkboxes/switches.
- **`feezal-change`** — a composed, bubbling `CustomEvent` dispatched on the
  **host** when the **user** edits the value (not on MQTT-driven updates —
  those are state, not input). `detail.value` carries the new value.
- **`feezal-press`** — the same for buttons/FABs/icon-buttons, with
  `detail.payload` = what the press publishes. Fires **with or without** a
  publish topic (a form's submit button usually has none) — and never while
  `disabled`.
- Text inputs additionally re-dispatch `feezal-blur` / `feezal-keyup` /
  `feezal-keydown` (`detail.key`) so scripts can do live validation,
  Enter-to-submit and typeahead.
- **State before publish:** update the internal value first, then publish if
  a topic is set. Two elements used to `return` early without a topic and
  therefore never tracked the user's edit — a form field has no topic.

Use the shared helper so the event shape never drifts:

```js
import {feezalEmit} from '@feezal/feezal-element';

_onInput(e) {
    this._value = e.target.value;
    if (this.publish) feezal.connection.pub(this.publish, this._value);
    feezalEmit(this, 'change');             // detail.value = this.value
}
_click() {
    if (this.disabled) return;
    if (this.publish) feezal.connection.pub(this.publish, this.payload);
    feezalEmit(this, 'press', {payload: this.payload});
}
```

The curated list (pinned by `test-browser/feezal-value-contract.test.js`):
material/carbon **input, select, slider, checkbox, switch**, material
**radio, icon-button** (toggle mode has a boolean `.value`), and the
material/carbon **button**, material **fab**, material **icon-button**
presses. Every element on the list freezes public surface — extend the list
deliberately (add the element to the test), don't blanket all families.

**`feezal-id`** — every element gets this attribute for free (the generic
inspector injects the field like `locked`; custom inspectors get it above
their panel). It is NOT the HTML global `id`: no `getElementById` / CSS-`#`
semantics, and **no uniqueness** — embedded clones and component instances
copy it. `resolveFeezalId(id)` (same package) defines the resolution: the
visible occurrence first, then document order. Elements never need to declare
it; serialization leads every tag with it (`feezal-id` sorts before
`label`/`subscribe`) and the Layers panel shows it as a chip.

### 4.3 `message-property` — single-topic elements

Every element that subscribes to a topic must include the `message-property` attribute. It lets users extract a value from a nested JSON payload using dot-notation. The `FeezalElement` base class exposes this as `this.messageProperty` (default: `'payload'`).

```js
// In feezal() attributes:
{name: 'message-property', type: 'string', default: 'payload',
    help: 'Dot-notation path to the value within the MQTT message. Default "payload" uses msg.payload; use e.g. "payload.state" to navigate into a JSON payload.'},

// In connectedCallback:
this.addSubscription(this.subscribe, msg => {
    const v = this.getProperty(msg, this.messageProperty);
    // …
});
```

### 4.4 Per-topic `message-property-*` — multi-topic elements

Elements with **multiple subscribe topics** must add a dedicated `message-property-<suffix>` attribute **for each topic**, alongside the global `message-property` which serves as a fallback.

#### Attribute declaration pattern

```js
// In feezal() attributes.
// Primary topic always uses 'subscribe' (inherited from FeezalElement base class).
// message-property is the paired path extractor for the primary topic.
{name: 'subscribe',                   type: 'mqttTopic', help: 'Primary state topic.'},
{name: 'message-property',            type: 'string',    default: 'payload',
    help: 'Dot-notation path within primary messages. Default: payload'},
// Secondary topics use subscribe-<suffix>:
{name: 'subscribe-brightness',        type: 'mqttTopic', help: 'Brightness topic.'},
{name: 'message-property-brightness', type: 'string',    default: 'payload',
    help: 'Dot-notation path within brightness messages. Default: payload'},
```

#### Lit property declaration

```js
static properties = {
    // subscribe and messageProperty are inherited from FeezalElement — no need to re-declare
    // unless you need to override their default attribute name (you should not).
    subscribeBrightness: {type: String, reflect: true, attribute: 'subscribe-brightness'},
    msgPropBrightness:   {type: String, reflect: true, attribute: 'message-property-brightness'},
};
```

#### Subscription usage — per-topic override with global fallback

```js
connectedCallback() {
    super.connectedCallback();
    const sub = (topic, cb) => { if (topic) this.addSubscription(topic, cb); };
    // Primary topic (subscribe + message-property are inherited):
    sub(this.subscribe, msg => {
        this._state = this.getProperty(msg, this.messageProperty);
    });
    // Secondary topics:
    sub(this.subscribeBrightness, msg => {
        this._brightness = this.getProperty(msg, this.msgPropBrightness || this.messageProperty);
    });
}
```

#### Rules

- All `message-property-*` descriptors must have `default: 'payload'` — **never** `default: ''`.
- The global `message-property` acts as a site-wide default; per-topic attributes override it per channel.
- Place each `message-property-<suffix>` descriptor immediately after its `subscribe-<suffix>` in the attributes array for clarity.
- Add `message-property` to every element that subscribes, even simple single-topic ones.

### 4.4b Number formatting — always `formatNumber`, never `toFixed` + concat (N38)

Any numeric value an element **displays** goes through the shared helper:

```js
import {formatNumber} from '@feezal/feezal-element/feezal-locale.js';

formatNumber(value, {digits: 1, grouping: this.grouping});   // "21,5" on a German site
```

- The **site locale** (Site Settings → Site → Locale, default: the viewer's browser language) drives the decimal separator and grouping — `Intl.NumberFormat`, one cached formatter per (locale, digits, grouping).
- `digits` = fixed fraction; omit it to keep the payload's own precision. **`grouping` is a per-element opt-in attribute** (default off — `1234 W` reads better than `1.234 W` on a wall panel); declare it as a `boolean` attribute named `grouping` where the element shows standalone numerics.
- Non-numeric payloads pass through untouched — `formatNumber('unknown')` is `'unknown'`, never `'NaN'`.
- Per-element overrides stay authoritative (`basic-number`'s explicit `decimal-separator`, `basic-datetime`'s `locale`).
- Elements that **cache** their formatted string (instead of formatting in `render()`) must implement `_localeChanged()` to re-format — the base class calls it on `feezal-locale-change`.

### 4.5 Availability (N31) — free for every element

Device availability is **base-class machinery** — every element inherits it from `FeezalElement`, no element-level subscription code needed. The base subscribes, tracks per-topic status and combines it into the reactive **`this._available`** flag; in the viewer it additionally reflects an **`unavailable`** host attribute as a pure-CSS styling hook (never in the editor, where it would be serialized into the saved HTML). Rendering stays element business: which badge is shown and where is decided per family.

| Attribute | Default | Meaning |
|---|---|---|
| `subscribe-availability` | — | One topic (plain string), **or** a JSON array of topics / `{topic, property}` objects (the modern HA discovery form: bridge state + device availability) |
| `availability-mode` | `all` | `all` = every topic must report available; `any` = at least one |
| `payload-available` / `payload-unavailable` | `online` / `offline` | Payload matching; JSON `{"state": "..."}` payloads are unwrapped automatically (zigbee2mqtt) |
| `message-property-availability` | — | Dot-path fallback for all entries; a per-entry `property` wins |

Rules for element authors:

- **Never hand-roll an availability subscription** — read `this._available` in `render()` and show your family's badge. The optional shared helpers keep looks consistent: `import {feezalAvailabilityStyles, availabilityBadge} from '@feezal/feezal-element'` — compose `feezalAvailabilityStyles` into `static styles` and call `${availabilityBadge(this._available)}` in the template (themable via `--feezal-unavailable-*`).
- Declare the availability attributes in your `feezal.attributes` descriptor **only if** the element should show the fields in the inspector — the machinery works either way (discovery and source mode can always set them).
- **Discovery maps availability automatically**: the server normalises all HA wire forms (scalar `availability_topic`, the `availability` array, `availability_mode`) into a canonical record, and dropping a discovered device onto *any* element wires `subscribe-availability`/`availability-mode`/payloads without a single line in the element's `discovery.map`. Do not add `availability_topic` lines to new descriptors.
- Availability topics rewire live when the attributes change (base `updated()` handles it) and are independent of `_subscribe()` — elements that suppress the base subscription path still get availability.

### 4.6 Per-element conditions (E50) — free for every element

Every element (Lit **and** Polymer base) automatically supports a `conditions` attribute — a JSON list of rows that declaratively bind the element's **visibility, CSS classes, inline styles or attributes** to MQTT topics. There is **nothing an element author needs to do**: the shared engine (`feezal-conditions.js` in `@feezal/feezal-element`) subscribes, evaluates and applies effects on the host element. Authors should merely be aware that:

- any attribute they declare can be driven by a condition row (`action: "attribute"` uses plain `setAttribute`/`removeAttribute`, so Lit reflection applies it like an inspector edit);
- an attribute the element itself also rewrites at runtime is **last-writer-wins** — don't fight the engine, document the behaviour;
- effects are **viewer-only**; in the editor a badge (👁) marks conditioned elements and the Conditions inspector tab edits the rows;
- condition subscriptions follow the same `visible` / `dynamic-subscriptions` gating as regular ones.

Row schema and semantics (operators `=`, `!=`, `>`, `<`, `>=`, `<=`, `matches`; actions `show`/`hide` (AND-combined, optional `keep-layout`), `class`, `style`, `attribute`; unmatched rows revert to the element's pristine value; later matching rows win on conflicts) are documented in the header of `feezal-conditions.js`.

Each row may carry a **`property`** — a dot-path into the message the comparison reads (`val`, `state.temperature`), resolved through the host's `getProperty()`. Default is the whole `payload`; the inspector exposes it as the *property* field (U49) and omits the key when left empty, so saved rows stay lean.

---

## 5. CSS custom property conventions

### 5.1 Available theme variables

feezal themes and the Home Assistant theme integration inject these CSS custom properties:

| Variable | Purpose |
|---|---|
| `--primary-color` | HA-compatible primary accent colour |
| `--primary-text-color` | HA-compatible primary text colour |
| `--secondary-text-color` | HA-compatible secondary / muted text |
| `--primary-background-color` | HA-compatible page background |
| `--secondary-background-color` | HA-compatible card / panel background |
| `--accent-color` | HA-compatible secondary accent |
| `--error-color` | Error / alert state colour |
| `--warning-color` | Warning state colour |
| `--success-color` | Success / good state colour |
| `--info-color` | Informational state colour |
| `--disabled-text-color` | Disabled / inert text |
| `--divider-color` | Divider / hairline colour |
| `--card-background-color` | Card surface background |

The built-in default theme defines ALL of these once, at `:root`, in
`www/src/feezal-base-theme.js` — loaded by the editor, the viewer and the
static export alike. Theme classes override them by inheritance proximity.

A theme has to define the backgrounds (page, secondary, card), both text colours
and the divider: their defaults are those of a light theme, so a dark theme that
leaves one out draws light text on white. `www/test-browser/theme-surfaces.test.js`
checks this and the contrast of text on cards for every built-in theme.

**Theme-var discipline — canonical vars only, referenced BARE (all elements).** A `--feezal-<element>-<role>` var defaults to exactly one canonical theme variable and nothing else:

```css
--feezal-widget-color: var(--primary-color);        /* correct */
```

- **No literal fallbacks** — not hex, not rgba, not named colours. The default palette lives in `feezal-base-theme.js`, once; per-element fallbacks were three drifting copies of it.
- **No `--sl-*` tokens** in dashboard styling — Shoelace tokens are the EDITOR's chrome. (The single exception: N6 custom-inspector components may use `--sl-input-color` / `--sl-input-label-color`, the editor dark-mode plumbing for their own Shoelace inputs.)
- Enforced by `www/test/theme-var-discipline.test.js` — CI fails on `--sl-color-*` or on any canonical var referenced with a fallback.

**Do not** default to Material-Design-3 tokens (`--md-sys-color-*`) — feezal themes define the canonical set above, not the MD3 palette, so an `--md-sys-color-*` default silently falls through to its hardcoded hex and ignores the active theme. Pick the closest canonical var for each role (bar/accent → `--primary-color`; drawer/panel surface → `--divider-color` or `--secondary-background-color`; body text → `--primary-text-color`; muted → `--secondary-text-color`; active highlight → `--secondary-background-color`). *(Reference migration: `feezal-element-layout-app`. Existing `--md-sys-color-*` usages in the `material-*` family are legacy — migrate them to the canonical set as those elements are next touched.)*

### 5.2 Exposing `--feezal-*` custom properties

Every element with meaningful colours must expose them as `--feezal-<element>-<role>` CSS custom properties so users can override them from the Style inspector and so they respond to the active feezal theme.

**Three-step pattern:**

**Step 1 — Declare in the `styles` array** (inspector shows a colour picker):

```js
styles: [
    'top', 'left', 'width', 'height',
    {property: '--feezal-widget-color', type: 'color',
     default: 'var(--primary-color)',
     help: 'Accent colour for this element.'},
]
```

**Step 2 — Initialise in `:host`** with a fallback chain `(theme var → Shoelace var → literal)`:

```css
:host {
    --feezal-widget-color: var(--primary-color);
}
```

**Step 3 — Wire all hardcoded colours** to the feezal var. For MD3 wrapper elements, route the MD system token:

```css
:host {
    --feezal-widget-color: var(--primary-color);
    --md-sys-color-primary: var(--feezal-widget-color);   /* do NOT use sl-color directly here */
}
```

**Naming conventions:**

| Role | Suggested name suffix | Recommended default |
|---|---|---|
| Primary accent | `-color` | `var(--primary-color)` |
| Active / on state | `-on-color` | `var(--primary-color)` |
| Inactive / off state | `-off-color` | `var(--secondary-text-color)` |
| Idle / standby | `-idle-color` | `var(--secondary-text-color)` |
| Error / fault | `-error-color` | `var(--error-color)` |
| Warning | `-warn-color` | `var(--warning-color)` |
| Text | `-text-color` | `var(--primary-text-color)` |
| Surface / background | `-surface-color` | `var(--feezal-bg, #fff)` |
| Border | `-border-color` | `var(--feezal-border, #e0e0e0)` |
| Badge / notification dot | `-color` (e.g. `--feezal-badge-color`) | `var(--error-color)` |
| Icon | `-icon-color` | `var(--primary-text-color)` |

Keep the set **minimal and state-aware** — 2–5 vars per element is typically enough. Don't create a var for every visual detail.

### 5.2b The Circle card canon (E134)

The **Circle** category's design language, pinned by the B29/B37 parity work and E123's cover alignment — new device cards start from this instead of rediscovering it:

- **Geometry:** the card's primary visual is a **width-sized circle anchored at the top** of the card (light ring / climate arc / cover ring / the E122 power disc / the E134 sensor state disc). Radius ≈ 80 % of the half-width; track width and knob size are the unitless viewBox-percent tokens `--feezal-*-track-width` (default **7**) and `--feezal-*-knob-size` (default **10**) — identical numbers on two cards must look identical side by side.
- **Stacking:** secondary rows (mode chips, valve bar, humidity, state text, label) stack **below** the circle and clip on too-short cards — the circle never shrinks to make room.
- **Proportions:** `defaultStyle` **180×220** for full device cards (`restrict` minimums around 160×200); saved dashboards keep their sizes — defaultStyle changes affect new drops only (the E123 precedent).
- **State discs** (non-slider cards: sensor, outlet/switch, contact candidates): a circular disc in the circle position — centred type icon, accent ring/fill while active, **error colour for alarm classes**, muted while clear. Size interactive/iconic content with **container-query units** (`cqi` against the card width) so the disc scales with the card (E38).
- **Colour:** only the §5.1 canonical theme vars; active = `--primary-color`/`--accent-color` family, alarm = `--error-color`, chrome text = `--primary-text-color`/`--secondary-text-color`.
- **Chrome placement:** unavailability badge top-right, low-battery badge (E124) top-left, label bottom, ellipsized.
- **Not everything is a circle:** camera, media-player, energy-flow, plant, tank, schedule are legitimately non-circular — for those, "alignment" means the shared spacing/typography/theme tokens and 180×220-compatible proportions, not a forced circle motif (the E134 audit records the per-element decision).

### 5.3 Editor placeholder colours

Editor render-branch placeholders must use feezal vars rather than hardcoded hex values:

```css
/* WRONG */
.editor-ph { color: #1565c0; border: 1px solid #1565c0; background: rgba(21,101,192,0.06); }

/* CORRECT */
.editor-ph {
    color: var(--feezal-widget-color);
    border: 1px solid var(--feezal-widget-color);
    background: color-mix(in srgb, var(--feezal-widget-color) 8%, transparent);
}
```

Use `color-mix(in srgb, var(--feezal-widget-color) N%, transparent)` for subtle transparent tints of a CSS variable.

---

## 6. Lit 3 patterns and gotchas

### 6.1 Reactive properties — always initialise in the constructor

**Never** initialise reactive properties with class field syntax. Class fields run after the constructor and shadow Lit's prototype-level reactive setters, silently breaking reactivity.

```js
// ❌ WRONG — class field shadows the reactive setter
class MyEl extends LitElement {
    myProp = 'default';
}

// ✓ CORRECT — initialise in the constructor
constructor() {
    super();
    this.myProp = 'default';
}
```

This applies to **every** property listed in `static properties` — including `{state: true}` internal state properties. The `super()` call must come first.

### 6.2 `static properties` is a class field — that's fine

`static properties = { … }` is a static class field (on the class object, not on instances). It is **not** affected by the instance-field shadowing issue above. Using `static properties = { … }` and `static styles = [ … ]` is correct and idiomatic Lit 3.

### 6.3 camelCase ↔ kebab-case attribute mapping

Declare `attribute: 'kebab-name'` in `static properties` whenever the JS property name differs from the HTML attribute name:

```js
static properties = {
    msgPropState:  {type: String, reflect: true, attribute: 'message-property-state'},
    payloadOn:     {type: String, reflect: true, attribute: 'payload-on'},
    showLegend:    {type: Boolean, reflect: true, attribute: 'show-legend'},
};
```

Attribute names in `feezal.attributes` are always **kebab-case**. Lit property names and JS variable names may be camelCase.

### 6.4 Guard publishes against editor mode

Elements **subscribe freely** in both editor and viewer mode — this is what drives the live WYSIWYG canvas. However, **publish / action methods must never fire in the editor**. Guard every handler that calls `feezal.connection.pub` or triggers side-effects:

```js
_onClick() {
    if (feezal.isEditor) return;   // ← guard publishes, not subscriptions
    if (this.publish) feezal.connection.pub(this.publish, this._on ? 'OFF' : 'ON');
}
```

Apply the same guard to any method that sends MQTT, triggers navigation, starts timers with side-effects, etc.

---

## 7. Editor vs. viewer mode

Since **N14 (live elements in editor)**, feezal elements subscribe and render live content in both editor and viewer mode. The canvas is a true WYSIWYG preview.

### What to do

- **Subscribe freely** — remove all `if (feezal.isEditor) return;` / `if (!feezal.isEditor && …)` guards from `connectedCallback` and subscription calls.
- **Render one unified template** — remove separate `if (feezal.isEditor)` render branches. The live template is the only template.
- **Unconfigured-state hints** — use null-coalescing to show a meaningful default when no MQTT data has arrived yet:
  ```js
  // Shows midpoint while unconfigured; real data takes priority
  const value = this._value ?? (feezal.isEditor ? 50 : null);
  ```
- **Guard publishes** — keep `if (feezal.isEditor) return;` inside every publish / action handler (§6.4).

### What NOT to do

- Do **not** add `if (feezal.isEditor)` branches in `connectedCallback` to skip subscriptions.
- Do **not** render a static placeholder instead of your element's real template.
- Do **not** use `feezal.isEditor` to substitute fake data for the entire render — only use it for unconfigured-state hints.

### Exception: `feezal-element-layout-view`

`feezal-element-layout-view` keeps its `isEditor` check to avoid recursive canvas rendering — embedding a live sub-view inside the editor would create an editing loop.

### Interactive edit mode — `feezal-interactive`

On the canvas an element is inert: a glass overlay (injected by the editor) and `:host(.feezal-editable:not([feezal-interactive])) * { pointer-events: none }` keep the pointer for selecting, dragging and resizing. An element that needs the pointer while it is being set up (the 3D house turning its camera to save a view; a map or camera view could do the same) opts in **from its own code**:

- set the host attribute `feezal-interactive` to enter the mode (e.g. from a button in its custom inspector), remove it to leave;
- listen for `feezal-interactive-end` on the host: the editor removes the attribute and sends it on **Escape** and when the selection changes — leave your own mode there too.

While the attribute is set the editor shows no glass, a stronger outline and a "Live" badge, and it does not drag, resize, arrow-move or reselect the element. The attribute is stripped before a page is saved. Helpers: `www/src/feezal-interactive-mode.js` (`isInteractive`, `endInteractive`).

---

## 8. Best practices (lessons learned)

### 8.1 `message-property` discipline

- Add `message-property` to **every** element that subscribes, even simple single-topic ones. Users regularly publish JSON objects to topics that were previously plain values.
- For multi-topic elements, add `message-property-<suffix>` per topic immediately after its `subscribe-<suffix>` in the attributes array.
- **All** `default:` values on message-property attributes must be `'payload'` — never `''`.
- The fallback chain `this.msgPropX || this.messageProperty` ensures the global attribute works as a site-wide default while allowing per-topic overrides.
- Map `value_template → message-property` in the `discovery` descriptor using the `valueTemplateToPath` transform — this is the correct HA-to-feezal mapping.

### 8.2 Theme awareness

- **Never hardcode brand colours** (hex values or `--sl-color-*` vars) directly in styles. Always route through a `--feezal-*` custom property (§5.2).
- Expose meaningful colours in the `styles` descriptor array so users can override them from the inspector.
- Keep the CSS var set small and state-aware. The light element has 5 vars (on / off / surface / text / error) — enough to fully theme every visual state without overwhelming the inspector.
- Test the element under both light and dark feezal themes before publishing.

### 8.3 Custom inspectors

- **Build the custom inspector together with the initial element, never retrofit it** after the attributes list has grown. The flat form becomes unusable past ~8–10 attributes.
- A two-tab layout (**Topics** + **Config**) works well: *Topics* for subscribe/publish wiring, *Config* for behaviour settings (thresholds, payload mappings, display options).
- Use collapsible sections gated on **capability presence** (i.e. whether any topic attribute in that section is non-empty). Do not add `has-brightness` boolean toggles — derive section visibility from `subscribeBrightness !== ''`.
- Custom inspectors do **not** inherit the sidebar's Shoelace theming. Replicate the `::part(base|combobox|input|form-control-label)` CSS overrides used by the standard inspector to get correct dark-mode rendering.
- Set `autocomplete="off"` on every `sl-input` inside the custom inspector.
- The selected element is passed via a `.element` reactive property immediately after the inspector is inserted into the DOM. React to it in Lit as a standard reactive property.
- Dispatch `feezal-attribute-changed` events (bubbles, composed, `detail: {name, value}`) to write changes back — the sidebar handles them identically to built-in controls.

### 8.4 Device-control cards

A device-control card is an element that represents and controls a physical or virtual device (light, climate, cover, lock, fan, …). Checklist for building one from scratch:

0. **Consume the function's behavior controller if one exists** (§2b) — sensor, contact and climate cards must build on `@feezal/feezal-controller-*`; the steps below then apply to the family *view* only. Only functions without a controller (yet) wire MQTT themselves.
1. **Category is `Circle`** in `palette.category` (E133), even if the element tag starts with `feezal-element-material-*`.
2. **Ship a custom inspector from day one** (§8.3). Two tabs, capability-gated collapsible sections. Never retrofit.
3. **Per-topic `message-property-*`** for every `subscribe-*` attribute (§4.4).
4. **Declare `discovery`** for the relevant HA MQTT component so auto-wiring works without user friction (§3.7).
5. **Expose `--feezal-<elem>-*` CSS vars** for each meaningful state (on, off, idle, error, text). Default to theme vars; never hardcode hex (§5.2).
6. **Availability badge (optional)**: `subscribe-availability` + `payload-available` / `payload-unavailable` drives a small corner badge. **Never disable interactive controls** when the device is unavailable — the card stays usable.
7. **Ground the design in a real device.** Connect to an actual device (e.g. via zigbee2mqtt) and model the real topic shapes, payload formats, and edge cases. This surfaces nuances (nested JSON, unit conversions, missing fields) that a theoretical design misses.

### 8.5 HA autodiscovery descriptor

The `discovery` descriptor lets the editor auto-wire the element from a retained HA config topic. Keep it accurate and minimal:

- Map only the attributes the element actually consumes.
- Always include `value_template → {attr: 'message-property', transform: 'valueTemplateToPath'}` for subscribing elements.
- Use `{attr: 'subscribe'}` not just `'subscribe'` when the map value needs to be explicit about writing to an attribute; the string shorthand works equally well for simple cases.
- `discovery-id` must be a `reflect: true` Lit property so it persists across saves.

---

## 9. Publishing checklist

Before committing or publishing a new or modified element, verify:

- [ ] `package.json` name follows `@scope/feezal-element-category-name`.
- [ ] `"main"` points to the element JS file.
- [ ] **Registered in `www/package.json` `dependencies`** as `"@feezal/feezal-element-...": "*"` (sorted alphabetically). Missing this entry means Vite will not bundle the element.
- [ ] `customElements.define('feezal-element-…', …)` called in that file, exported as a named export.
- [ ] `static get feezal()` present with at minimum `palette.name`, `palette.category`, `palette.color`.
- [ ] Extends `FeezalElement` (or `LitElement` for pseudo-elements).
- [ ] **All reactive properties initialised in the constructor, not as class fields** (§6.1).
- [ ] camelCase properties mapping to kebab-case attributes declare `attribute: 'kebab-name'` (§6.3).
- [ ] Every `subscribe-*` attribute has a corresponding `message-property-*` attribute, all with `default: 'payload'` (§4.4).
- [ ] `--feezal-*` CSS custom properties declared in `styles` array and initialised in `:host` (§5.2).
- [ ] No `if (feezal.isEditor)` render branch — single unified template; unconfigured-state hints use null-coalescing (§7).
- [ ] `discovery` declared if the element can be auto-wired from HA MQTT autodiscovery (§3.7).
- [ ] `palette.category` is `'Circle'` for device-control cards (§3.1, E133).
- [ ] **Controller-backed if the function has one** (§2b): behavior via `@feezal/feezal-controller-*`, attributes spread from the fragment, discovery map from the fragment, `rewireIfChanged()` in `updated()`, element registered in `feezal-controller-parity.test.js`.
- [ ] Patch version bumped in `package.json`.

---

## 10. Worked example — toggle button

A complete, minimal element demonstrating all required patterns.

```js
/* global feezal */
import { FeezalElement, feezalBaseStyles, html, css } from '@feezal/feezal-element';

class FeezalElementMyToggle extends FeezalElement {
    static get feezal() {
        return {
            palette: {name: 'Toggle', category: 'Basic', color: '#4a6080', icon: 'toggle_on'},
            description: 'A toggle button that subscribes to and publishes ON/OFF.',
            attributes: [
                {name: 'subscribe',        type: 'mqttTopic', help: 'Topic to read the current state from.'},
                {name: 'message-property', type: 'string',    default: 'payload',
                    help: 'Dot-notation path to the value within the MQTT message. Default: payload'},
                {name: 'publish',          type: 'mqttTopic', help: 'Topic to publish ON or OFF to.'},
                {name: 'label',            type: 'string',    help: 'Button label text.'},
                {name: 'payload-on',       type: 'string',    help: 'Payload for ON state. Default: ON'},
                {name: 'payload-off',      type: 'string',    help: 'Payload for OFF state. Default: OFF'},
            ],
            styles: [
                'top', 'left', 'width', 'height',
                {property: '--feezal-toggle-color', type: 'color',
                 default: 'var(--primary-color)',
                 help: 'Active state colour.'},
            ],
            defaultStyle: {width: '100px', height: '40px'},
        };
    }

    static properties = {
        label:      {type: String,  reflect: true},
        publish:    {type: String,  reflect: true},
        payloadOn:  {type: String,  reflect: true, attribute: 'payload-on'},
        payloadOff: {type: String,  reflect: true, attribute: 'payload-off'},
        _on:        {state: true},
    };

    static styles = [feezalBaseStyles, css`
        :host {
            display: flex;
            --feezal-toggle-color: var(--primary-color);
        }
        button {
            flex: 1; cursor: pointer;
            background: var(--feezal-bg, #fff);
            color: var(--feezal-color, #333);
            border: 1px solid var(--feezal-border, #ccc);
            border-radius: 4px; font: inherit;
        }
        button.on {
            background: var(--feezal-toggle-color);
            border-color: var(--feezal-toggle-color);
            color: #fff;
        }
        .editor-ph {
            flex: 1; display: flex; align-items: center; justify-content: center;
            border: 1px solid var(--feezal-toggle-color); border-radius: 4px;
            font-size: 13px; color: var(--feezal-toggle-color);
            background: color-mix(in srgb, var(--feezal-toggle-color) 8%, transparent);
        }
    `];

    constructor() {
        super();
        // All reactive properties MUST be initialised here, never as class fields
        this.label      = 'Toggle';
        this.publish    = '';
        this.payloadOn  = 'ON';
        this.payloadOff = 'OFF';
        this._on        = false;
    }

    connectedCallback() {
        super.connectedCallback();
        if (this.subscribe) {
            this.addSubscription(this.subscribe, msg => {
                const v = this.getProperty(msg, this.messageProperty);
                this._on = v === this.payloadOn || v === true || v === 1 || v === '1' || v === 'true';
            });
        }
    }

    render() {
        return html`
            <button class="${this._on ? 'on' : ''}" @click="${this._toggle}">
                ${this.label || 'Toggle'}
            </button>`;
    }

    _toggle() {
        if (feezal.isEditor) return;   // never publish in editor
        this._on = !this._on;
        if (this.publish) {
            feezal.connection.pub(this.publish, this._on ? this.payloadOn : this.payloadOff);
        }
    }
}

customElements.define('feezal-element-my-toggle', FeezalElementMyToggle);
export { FeezalElementMyToggle };
```
