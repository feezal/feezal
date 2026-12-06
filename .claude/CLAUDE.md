# feezal — Agent Instructions

## Shell / terminal conventions

**Always use WSL (`wsl -e bash -c "..."`) for all file, build, npm, and git operations.** Never use PowerShell for these — it silently introduces UTF-8 BOMs and corrupts line endings (CRLF), which break JSON parsers, shell scripts, and git diffs.

The only exception is operations that require Windows credential storage, such as `git push` (which may need the Windows Git Credential Manager). For everything else — file writes, npm, builds, grep, git add/commit — use WSL.

---

## Project overview

feezal is a browser-based MQTT dashboard editor + viewer.

- **`server/`** — Node.js/Express + Socket.IO backend. Entry: `server/src/app.js`. Discovers elements and themes at startup from `www/node_modules/@feezal/`.
- **`www/`** — Vite front-end. Editor UI (`editor/index.html`) + viewer bundle (`src/viewer-main.js`). Framework: **Lit 3** + **Shoelace 2.20.1**. Build: `cd www && npm run build`.
- **`www/src/`** — Built-in UI components (`feezal-sidebar-*.js`, `feezal-app-*.js`, etc.). These are part of the editor bundle.
- **`www/packages/@feezal/`** — Element and theme packages living in the npm workspace. This is where new elements are created (see below). npm symlinks them into `www/node_modules/@feezal/` so Vite can resolve imports.
- **`docs/element-spec.md`** — Full element authoring specification. **Always read this before working on any element.**

---

## Homematic reference source

When you need to clarify **anything Homematic** — datapoint names, channel types, value-list enums (e.g. `FAULT_REPORTING`/`ERROR`/`ERROR_CODE`/`SABOTAGE`), device-type metadata, BidCoS vs. HmIP differences — consult the CCU's own definitions in **[homematicip/OpenCCU-Base](https://github.com/homematicip/OpenCCU-Base)**:

- **Classic BidCoS/HM** device descriptions & value-lists: `firmware/rftypes/*.xml` (e.g. `rf_cc_rt_dn.xml`, `rf_keymatic.xml`, `rf_sc.xml`). These carry the authoritative per-device datapoint names, channel indices, and enum options.
- **HmIP** parameter/datapoint mapping: `opt/HmIP/legacy-parameter-definition.config` (HmIP→legacy XML-RPC parameter map; note HmIP splits faults into many named boolean `ERROR_*` datapoints plus a dedicated `SABOTAGE` bool, unlike classic HM's single enum).

Fetch the raw files (`raw.githubusercontent.com/homematicip/OpenCCU-Base/master/…`) rather than trusting memory — Homematic datapoint naming is device-family-specific and easy to get wrong. Treat this repo as the source of truth over forum posts or manuals when they conflict.

---

## Critical Lit 3 pattern

**Never initialise reactive properties with class field syntax (`=`).** Class fields shadow Lit's prototype-level reactive setters and break reactivity. Always initialise in the constructor:

```js
// WRONG
class MyEl extends LitElement {
    myProp = 'default'; // shadows the reactive setter
}

// CORRECT
constructor() {
    super();
    this.myProp = 'default';
}
```

---

## Creating new feezal elements

New elements **must** be created as packages under `www/node_modules/@feezal/`, not in `www/src/`.

### Steps

1. **Choose a name** following `feezal-element-<category>-<name>` (e.g. `feezal-element-basic-gauge`). Categories `basic` and `paper` are reserved for official feezal elements.

2. **Create the package directory**:
   ```
   www/packages/@feezal/feezal-element-<category>-<name>/
   ```

3. **Create `package.json`**:
   ```json
   {
     "name": "@feezal/feezal-element-<category>-<name>",
     "version": "0.1.0",
     "main": "feezal-element-<category>-<name>.js"
   }
   ```

4. **Register in `www/package.json`** — add an entry to `dependencies`:
   ```json
   "@feezal/feezal-element-<category>-<name>": "*"
   ```
   Keep all `@feezal/feezal-element-*` entries sorted alphabetically. Without this the package is not bundled by Vite.

   **Declare the element's OWN npm dependencies in ITS `package.json`, not in `www/package.json` (A32).** If the element imports a third-party package (a Polymer/Material/Carbon widget, a charting lib, …), add it to the element package's `dependencies` — the package is published and must resolve standalone; it must not lean on the app hoisting the dep. `www/package.json` should read as "what the app needs". The `www/test/package-declared-deps.test.js` ratchet fails CI when an element-only dependency is hoisted to `www/package.json`.

5. **Check for a behavior controller first (E137).** If the element implements a device *function* that already has a `@feezal/feezal-controller-*` package (currently: `-sensor`, `-contact`, `-climate`), the element must be a **view over that controller** — never re-implement the function's MQTT wiring/parsing/publishing:
   - Spread the controller's attribute fragment into `feezal.attributes` (family UI metadata like `section`/`visibleWhen` may be merged per name; capability exclusions must be documented in the parity test).
   - Use the controller's discovery-map fragment: `discovery: {component: '…', map: <function>DiscoveryMap}`.
   - Instantiate in the constructor (`this.climate = new ClimateController(this, {flags})`); family quirks are constructor option flags, not forks. Call `this.<fn>.rewireIfChanged()` from `updated()`.
   - Declare the fragment's attributes as reflected Lit properties (attribute edits must trigger `updated()`).
   - Register the element in `www/test-browser/feezal-controller-parity.test.js`.
   - See `docs/element-spec.md` §2b for the full contract. If two-plus families share a *new* function, extract a new controller package instead of duplicating behavior.

6. **Create the element file** `feezal-element-<category>-<name>.js`. Follow the full spec in `docs/element-spec.md` — minimal skeleton:

   ```js
   /* global feezal */
   import { FeezalElement, html, css } from '@feezal/feezal-element';

   class FeezalElementCategoryName extends FeezalElement {
       static get feezal() {
           return {
               palette: { name: 'Display Name', category: 'Category', color: '#4a6080' },
               attributes: [ /* see docs/element-spec.md §3.2 */ ],
               styles: ['top', 'left', 'width', 'height'],
               defaultStyle: { width: '80px', height: '40px' }
           };
       }

       static properties = {
           // declare with attribute: 'kebab-name' for camelCase<->kebab mapping
       };

       constructor() {
           super();
           // initialise ALL reactive properties here (never as class fields)
       }

       render() {
           return html`<div>…</div>`;
       }
   }

   customElements.define('feezal-element-<category>-<name>', FeezalElementCategoryName);
   export { FeezalElementCategoryName };
   ```

7. **The server picks it up automatically** at startup by scanning `www/node_modules/@feezal/` — no registration required.

8. **Regenerate the editor/viewer element manifest** — `www/editor/feezal-elements.js` is a *generated, checked-in* file listing every element import; the palette and the viewer bundle only contain what it imports. After adding (or removing) element packages, run `npm install` in `www/` (creates the workspace symlink) and then:
   ```
   node scripts/generate-elements.js
   ```
   Commit the regenerated manifest together with the new package. Skipping this step means the element builds fine but **never appears in the palette**.

9. After creating or modifying element files, **rebuild**:
   ```
   cd www && npm run build
   ```

10. **If the element has a custom inspector (`inspector:`), add the control there too.** A custom inspector **replaces** the generic attribute panel, so a new `feezal.attributes` entry is invisible in the editor until you add its control to the inspector's `render()` by hand — no error, the attribute still works, only the UI is silently short (B88). The `www/test/feezal-inspector-attribute-coverage.test.js` guard fails CI when a declared attribute has no reference in the inspector; add the element to its `GUARDED` map, or allow-list an attribute that is deliberately unexposed.

11. **Add it to the test checklist** — append the element to the appropriate category list in `docs/TESTING.md §6`, plus an "Element-specific notes" bullet for anything the generic recipe doesn't cover (custom inspector, embedded views, dialogs, per-item MQTT, pseudo-element behaviour, …). See *Test checklist maintenance* below.

### Element spec reference

See `docs/element-spec.md` for:
- Full `static get feezal()` descriptor (`palette`, `attributes`, `styles`, `description`, `links`, `restrict`, `defaultStyle`)
- All `attribute` descriptor fields and supported `type` values (`string`, `number`, `boolean`, `color`, `select`, `mqttTopic`)
- `help` property on attribute descriptors → ℹ tooltip in the inspector
- `FeezalElement` base class API (`addSubscription`, `getProperty`, `_payloadCast`)
- MQTT subscribe/publish contract
- CSS custom property conventions
- Publishing checklist

---

## Built-in editor components (`www/src/`)

These are editor UI components, not dashboard elements. Only modify these when changing the editor itself.

| File | Purpose |
|---|---|
| `feezal-sidebar-inspector.js` | Canvas interactions, drag/resize, selection, context menu |
| `feezal-sidebar-inspector-attributes.js` | Attribute inspector panel (renders attribute controls) |
| `feezal-sidebar-inspector-styles.js` | Style inspector panel |
| `feezal-app-editor.js` | Top-level editor app shell |
| `feezal-app-viewer.js` | Top-level viewer app shell |

---

## Editor dark-mode discipline (Shoelace dialogs / buttons / inputs) — DO NOT SKIP

**This bug shipped repeatedly** — hovering a button/input flashed **white** and dropdowns rendered light, because Shoelace themes only the *resting* state and every dialog re-implemented the overrides by hand (so a new one started with none). **N43 fixed this structurally.** Compose the shared sheet and you are correct by default:

```js
import {feezalDialogChrome, FEEZAL_Z} from './feezal-editor-chrome.js';

static styles = [feezalDialogChrome, css`
    sl-dialog { --width: 560px; --sl-z-index-dialog: ${FEEZAL_Z.dialog}; }
    /* …component-specific rules… */
`];
```

`feezalDialogChrome` carries the editor's button sheet (see *Editor buttons* below), the input hover/focus **backgrounds** (Shoelace does NOT derive them from the resting bg — the #1 repeat offender), select/combobox surfaces, and label/help-text colours. `www/test/editor-chrome-adoption.test.js` is the **ratchet**: a new `www/src` component that renders Shoelace controls without importing the chrome fails CI. Pre-N43 panels are listed there as `LEGACY_UNMIGRATED` — migrating one (and deleting its line) is always welcome.

Still your job when adding a dialog:
1. **Register the tag in the `:host(.dark)` token blocks in `feezal-app-editor.js`** (search `:host(.dark) feezal-generate-dialog`). Those supply the *values* (`--feezal-bg/-border/-color`, `--sl-color-neutral-*`, `--sl-input-*`, `--sl-panel-background-color`, `--feezal-btn-hover*`); the shared sheet only *consumes* them.
2. **Input sizing**: use `--sl-input-height-medium` / `--sl-input-font-size-medium`, NEVER `sl-input::part(input) { height }` — that pushes text off-centre.
3. **Dropdowns** (`sl-select`): set `hoist` so the menu isn't clipped by the dialog body.
4. **Z-index**: take it from `FEEZAL_Z` (canvasOverlay → menu → dialog → toast → connectionOverlay → tour); don't invent a number.

Reference implementation: `feezal-export-dialog.js` (smallest) or `feezal-capacitor-dialog.js`.

---

## Editor design tokens (`--fz-ed-*`)

The editor's own chrome — spacing, radii, type sizes, icon sizes, control heights, shadows, borders, the focus ring, colour roles, motion — is defined **once**, in `www/src/feezal-editor-tokens.js` (light and dark). An editor component says which step it means and never writes the number:

```css
padding: var(--fz-ed-space-2) var(--fz-ed-space-3);   /* 8px 12px */
border-radius: var(--fz-ed-radius-sm);
font-size: var(--fz-ed-font-md);
```

- Spacing 2 (`space-0`, hairlines only) / 4 / 8 / 12 / 16 / 24 / 32; radii 2 / 4 / 6 / 8; type 11 / 12 / 13 / 14 / 16; icons 16 / 20.
- Use them **bare** (no fallback) and import the token file — directly, or through `feezal-editor-chrome.js` / `feezal-editor-buttons.js`.
- **They never reach a dashboard**: nothing under `www/packages/` and no module of the viewer bundle may contain `--fz-ed-`, and the token file never defines a `--sl-*` or a theme variable. Elements keep to the canonical theme variables below.
- `www/test/editor-token-discipline.test.js` enforces all of it and is a **ratchet**: a new editor file may not contain literal px values for padding / margin / gap / border-radius / font-size; the older files are listed with the number they still carry (the off-scale values), which may only go down. Replacing an off-scale value moves pixels — do it with the visual regression set (`www/test-e2e/editor-visual.test.js`) and refresh its baselines in the same commit.

---

## Editor buttons (`fz-btn`)

The editor has **one** button style, in `www/src/feezal-editor-buttons.js`. Compose it (`feezalDialogChrome` already contains it) and say what the button is — never style a button in a component:

```js
import {feezalButtons} from './feezal-editor-buttons.js';
static styles = [feezalButtons, css`…`];
```

```html
<button class="fz-btn primary">Deploy</button>       <!-- the ONE action a surface exists for -->
<button class="fz-btn">Cancel</button>               <!-- default: any other labelled action -->
<button class="fz-btn text">Generate</button>        <!-- low emphasis, in bars and rows -->
<button class="fz-btn danger">Delete</button>        <!-- confirming a destructive action -->
<button class="fz-btn icon" title="Undo"><span class="material-icons">undo</span></button>
```

- Modifiers: `small` (24px, panels and rows; default 32px), `on` (a toggle that is on), `loading`, `block`, `pill`; `fz-btn-group` joins buttons into a split button or a segmented control.
- **An icon-only button always has a `title`.** Glyphs are Material Icons (`<span class="material-icons">`), never a Unicode character (`×`, `✕`, `+`, `‹`).
- `sl-button` is themed by the same sheet and looks the same; use it where Shoelace's form integration helps.
- A component adds **where a button sits** (margin, position, flex) — not its colours, border, padding, font or hover. A `<button>` that is a card, a tile, a row or a tab to the eye takes `fz-plain` (reset + focus ring) and is styled by the component.
- States are the same everywhere: hover and pressed **tint**, keyboard focus is the accent ring, disabled is 40 % opacity. (Clickable things tint; only draggable things lift.)
- `www/test/editor-button-discipline.test.js` fails on a `<button>` without `fz-btn`/`fz-plain`, an icon button without a title, a stylesheet that selects the bare `button` element or re-styles `fz-btn`/an `sl-button` base, and a component that renders buttons without composing the sheet.

---

## Attribute descriptors in built-in elements

- **Labels**: always use the exact HTML attribute name (`name` field). Do not add a `label:` property with a friendlier display name.
- **Help text**: add a `help:` string to show a tooltip ℹ icon next to the label in the inspector.
- **Never put roadmap IDs** (`E##`/`N##`/`B##`/`U##`/`A##`) in **user-facing strings** — `help`, `label`, `placeholder`, element `description`. They belong in code comments / commits / the roadmap only. Enforced by `www/test/no-roadmap-ids-in-ui.test.js` (add legitimate look-alikes like `CO2`/`A4` to its allowlist).
- Attribute names must be **kebab-case** in `feezal.attributes`. If the corresponding Lit property is camelCase, declare `attribute: 'kebab-name'` in `static properties`.

---

## Theme variable discipline (ALL elements)

When defaulting a `--feezal-*` CSS custom property (element chrome, `styles` descriptors, inline CSS `var(...)` fallbacks), use **only** these canonical theme variables, referenced **bare — no fallback of any kind**:

`--primary-background-color`, `--secondary-background-color`, `--primary-text-color`, `--secondary-text-color`, `--disabled-text-color`, `--divider-color`, `--primary-color`, `--accent-color`, `--error-color` — plus the semantic state colours `--warning-color`, `--success-color`, `--info-color` and `--card-background-color`.

- **Correct:** `var(--primary-color)`. **Wrong:** any fallback chain — no hex literals, no rgba, no nested vars after a canonical var, and **never `--sl-*` tokens** in dashboard styling (Shoelace tokens belong to the editor's own chrome; the sole exception is `--sl-input-color`/`--sl-input-label-color` inside N6 custom-inspector components, which are editor UI).
- The default palette is defined **once**, at `:root`, by `www/src/feezal-base-theme.js` (loaded by editor, viewer and static export). Theme classes override it by inheritance proximity. Adding a fallback to an element re-creates the drifting-copies problem this rule removed.
- Enforced by `www/test/theme-var-discipline.test.js` — CI fails on `--sl-color-*` or any canonical var referenced with a fallback.

**Never default to `--md-sys-color-*` (Material Design 3) tokens** — feezal themes define the canonical set above, not the MD3 palette. Role mapping: bar/accent → `--primary-color`; drawer/panel surface → `--divider-color` or `--secondary-background-color`; body text → `--primary-text-color`; muted → `--secondary-text-color`; active highlight → `--secondary-background-color`. See `docs/element-spec.md` §5.1. (The `material-*` family's remaining `--md-sys-color-*` usages are legacy — migrate them to the canonical set when next touching those elements.)

---

## Stack versions

- Lit 3
- Shoelace 2.20.1 (primary colour `#0284c7` / `--sl-color-primary-600`)
- interact.js 1.10.27 (drag/resize; use `snapSize:` modifier for grid snapping)
- DragSelect (rubber-band multi-select on canvas)
- Vite 5

---

## Build & dev

All commands must be run via WSL (see Shell conventions above).

```sh
# Production build (from repo root)
wsl -e bash -c "cd /mnt/c/Users/basti/source/repos/feezal/www && npm run build"

# Dev server (hot reload, proxies API to localhost:3000)
wsl -e bash -c "cd /mnt/c/Users/basti/source/repos/feezal/www && npm run dev"

# Start the feezal server (separate terminal)
wsl -e bash -c "cd /mnt/c/Users/basti/source/repos/feezal && node server/bin/feezal.js"
```

Build output goes to `www/dist/`. The chunk-size warning for chunks >500 kB is expected and pre-existing.

---

## Package versioning

- The `feezal` server package and all `@feezal/*` element/theme packages use **lockstep major versions**: a major bump must be applied to every package in the same release.
- Minor and patch versions are **independent** — element packages may be at different minor/patch versions than the server.
- Always keep verisions in sync between package.json www/package.json and server/package.json
- **Before committing any change to a `feezal-element-*` package** (files under `www/packages/@feezal/feezal-element-*/`), bump the **patch** version in that package's `package.json`. Do this as part of the same commit.


---

## Dependency policy (A34)

- **The lockfile is the pin, not the range syntax.** `package.json` keeps carets (`^`); `package-lock.json` records the exact tree + integrity hashes. Pinning exact versions in `package.json` adds churn without protecting transitive deps — pin exactly only for a *specific* reason (a package with a history of bad releases), never as blanket policy.
- **CI and the Docker image install with `npm ci --ignore-scripts`** — the committed lockfile is authoritative (an out-of-sync lock fails the install; `package-lock-workspaces.test.js` guards it), and no dependency executes code at install time (the `postinstall` attack class). If a new dependency genuinely needs an install script, that's an explicit, argued exception — not a revert of the flag.
- **CI verifies registry provenance** with `npm audit signatures` (license-gate job).
- **When regenerating a lockfile** (adding/updating deps), prefer a **release-age cooldown**: `npm install --before="$(date -d '7 days ago' -Iseconds)"` skips releases younger than a week — the window in which compromised-maintainer patch releases get caught and unpublished. Not automated; use it for routine refreshes.
- **Publishing `@feezal/*` packages** uses npm **trusted publishing** (OIDC, provenance attested) from `publish-feezal-element.yml` — no long-lived token. Keep it that way.
- Major-version bumps: **one dependency per commit** with a changelog note in the message, so a regression is bisectable.

---

## Roadmap maintenance

The roadmap — open items, finished items, notes, the state for a cold start — is kept outside this
repository, in `../she-agent/roadmap-items/feezal/` (the maintainer's agents repository, checked out
next to this one). Read its `HANDOFF.md` and `overview.md` before working on an item, and follow the
roadmap rules of `../she-agent/AGENTS.md`.

Item IDs stay what they were: a category letter plus a number (`E82`, `U39`, `B13`; **B** Bugs ·
**N** Near-term Improvements · **E** Element Ecosystem · **U** Editor UX · **A** Architecture &
Infrastructure · **D** Documentation). Source comments and commit messages may cite them; they never
cite paths of the agents repository, and they never appear in user-facing strings (see above).

---

## Test checklist maintenance

`docs/TESTING.md` is the manual QA checklist for the whole app — it must stay in step with the code.

- **Every new element** must be added to the per-element list in `docs/TESTING.md §6`, with an "Element-specific notes" bullet for any behaviour the generic per-element recipe doesn't cover (custom inspector, embedded views, dialogs, pseudo-element / viewer-only rendering, per-item MQTT topics, session/localStorage state, …).
- **Every new feature** (editor UX, sidebar, AI assistant, package manager, export/import, persistence, …) must get its own checklist section — or extend an existing one — with concrete, reproducible steps and the expected result.
- Do this **in the same commit** as the element/feature, exactly as you would bump an element's patch version. A change that ships without its test instructions is incomplete.
- When a feature changes behaviour, update its existing checklist entry instead of leaving stale steps.
