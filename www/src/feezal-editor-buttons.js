import {css} from 'lit';
import './feezal-editor-tokens.js';

/**
 * U117 — the editor's one button style.
 *
 * ## Why
 *
 * The editor had 169 native `<button>`s in about 80 hand-styled classes
 * (`icon-btn`, `btn`, `row-btn`, `hbtn`, `ib`, `act-btn`, …) next to 146
 * `sl-button`s, so the buttons of the top bar, of a sidebar and of a dialog
 * were three different things. Native buttons did not even inherit the
 * editor's font. This sheet is the single definition both kinds draw from.
 *
 * ## Use
 *
 * Compose it into the component's styles (`feezalDialogChrome` already
 * contains it):
 *
 *   import {feezalButtons} from './feezal-editor-buttons.js';
 *   static styles = [feezalButtons, css`…`];
 *
 * and give every native button the base class plus what it is:
 *
 *   <button class="fz-btn primary">Deploy</button>          the one action a surface exists for
 *   <button class="fz-btn">Cancel</button>                  default: every other labelled action
 *   <button class="fz-btn text">Generate</button>           low emphasis, in bars and rows
 *   <button class="fz-btn danger">Delete</button>           the confirming button of a destructive action
 *   <button class="fz-btn icon" title="Undo">…</button>     a glyph in a square; ALWAYS with a title
 *
 * Modifiers: `small` (24px, for panels and rows; the default is 32px),
 * `on` (a toggle that is on), `loading` (busy: spinner, not clickable),
 * `block` (full width), `pill` (a rounded filter chip), `danger` on a text/icon
 * button (red glyph or label). `fz-btn-group` joins adjacent buttons into one
 * split button — or, with `on` marking the chosen one, a segmented control.
 *
 * `sl-button` is styled by the same tokens, so `<sl-button variant="primary">`
 * and `<button class="fz-btn primary">` look alike; prefer the native class in
 * bars, rows and panels, `sl-button` where Shoelace's form integration helps.
 *
 * A component adds LAYOUT to a button (margin, position, flex) — never its
 * look. `fz-plain` is the explicit opt-out for a `<button>` that is not a
 * button to the eye (a card, a tile, a list row, a tab): it only resets the
 * browser's styling and keeps the focus ring; the component styles the rest.
 *
 * States, the same everywhere: hover and pressed are a TINT over the button's
 * own colour (clickable things tint; only draggable things lift), keyboard
 * focus is the accent ring, disabled is 40 % opacity.
 *
 * `test/editor-button-discipline.test.js` keeps it that way.
 */
export const feezalButtons = css`
    .fz-btn, .fz-plain {
        font-family: var(--fz-ed-font-family);
        margin: 0;
        box-sizing: border-box;
        cursor: pointer;
        -webkit-user-select: none; user-select: none;
        -webkit-tap-highlight-color: transparent;
    }
    .fz-plain {
        appearance: none; background: none; border: none; padding: 0;
        color: inherit; font-size: inherit; text-align: inherit;
    }
    .fz-btn:focus-visible, .fz-plain:focus-visible {
        outline: var(--fz-ed-focus-ring);
        outline-offset: var(--fz-ed-focus-offset);
    }
    .fz-btn:disabled, .fz-plain:disabled { cursor: default; }

    .fz-btn {
        appearance: none;
        display: inline-flex; align-items: center; justify-content: center;
        gap: var(--fz-ed-space-2);
        flex-shrink: 0;
        height: var(--fz-ed-control-md);
        padding: 0 var(--fz-ed-space-3);
        border: 1px solid var(--fz-ed-color-border-strong);
        border-radius: var(--fz-ed-radius-sm);
        background-color: var(--fz-ed-color-surface);
        color: var(--fz-ed-color-text);
        font-size: var(--fz-ed-font-md);
        font-weight: var(--fz-ed-weight-medium);
        line-height: 1;
        white-space: nowrap;
        text-decoration: none;
        position: relative;
        transition:
            background-color var(--fz-ed-duration) var(--fz-ed-ease),
            border-color var(--fz-ed-duration) var(--fz-ed-ease),
            color var(--fz-ed-duration) var(--fz-ed-ease),
            opacity var(--fz-ed-duration) var(--fz-ed-ease);
    }
    /* Hover and pressed: a tint laid OVER the button's own colour, so one rule
       serves the bordered, the flat and the filled variants in both themes. */
    .fz-btn:not(:disabled):hover {
        background-image: linear-gradient(var(--fz-ed-color-hover), var(--fz-ed-color-hover));
    }
    .fz-btn:not(:disabled):active {
        background-image: linear-gradient(var(--fz-ed-color-active), var(--fz-ed-color-active));
    }
    .fz-btn:disabled { opacity: 0.4; }

    .fz-btn.small {
        height: var(--fz-ed-control-sm);
        padding: 0 var(--fz-ed-space-2);
        gap: var(--fz-ed-space-1);
        font-size: var(--fz-ed-font-sm);
    }
    .fz-btn.block { display: flex; width: 100%; }
    .fz-btn.pill { border-radius: var(--fz-ed-radius-full); }

    .fz-btn.primary {
        background-color: var(--fz-ed-color-primary-fill);
        border-color: var(--fz-ed-color-primary-fill);
        color: var(--fz-ed-color-primary-text);
    }
    .fz-btn.danger {
        background-color: var(--fz-ed-color-danger-fill);
        border-color: var(--fz-ed-color-danger-fill);
        color: var(--fz-ed-color-primary-text);
    }
    .fz-btn.text, .fz-btn.icon {
        background-color: transparent;
        border-color: transparent;
    }
    /* A destructive icon or text button is quiet until it is pointed at: a
       row of red crosses would shout louder than the content they belong to. */
    .fz-btn.text.danger, .fz-btn.icon.danger { color: var(--fz-ed-color-text); }
    .fz-btn.text.danger:not(:disabled):hover, .fz-btn.icon.danger:not(:disabled):hover,
    .fz-btn.text.danger:focus-visible, .fz-btn.icon.danger:focus-visible { color: var(--fz-ed-color-danger); }
    .fz-btn.icon {
        width: var(--fz-ed-control-md);
        padding: 0;
        font-size: var(--fz-ed-icon-md);
    }
    .fz-btn.icon.small {
        width: var(--fz-ed-control-sm);
        font-size: var(--fz-ed-icon-sm);
    }
    /* A toggle that is on (the open sidebar's tab, Source mode): the pressed
       tint stays and the glyph takes the accent. */
    .fz-btn.on {
        background-color: var(--fz-ed-color-active);
        color: var(--fz-ed-color-primary);
    }
    .fz-btn.primary.on { background-color: var(--fz-ed-color-primary-fill); color: var(--fz-ed-color-primary-text); }

    /* Glyphs inside a button. The Material Icons ligature font is declared
       here once, so a component needs no glyph boilerplate of its own. */
    .fz-btn .material-icons {
        font-family: 'Material Icons';
        font-weight: normal; font-style: normal;
        letter-spacing: normal; text-transform: none;
        display: inline-block; white-space: nowrap; word-wrap: normal; direction: ltr;
        -webkit-font-feature-settings: 'liga'; font-feature-settings: 'liga';
        -webkit-font-smoothing: antialiased;
    }
    .fz-btn .material-icons, .fz-btn feezal-icon {
        font-size: var(--fz-ed-icon-md);
        line-height: 1;
        flex-shrink: 0;
    }
    .fz-btn.small .material-icons, .fz-btn.small feezal-icon { font-size: var(--fz-ed-icon-sm); }
    .fz-btn:not(.icon) > .material-icons:first-child { margin-left: calc(-1 * var(--fz-ed-space-1)); }

    /* Busy: the content stays (so the width does not jump) but fades, a
       spinner sits on top, and the button takes no clicks. */
    .fz-btn.loading { pointer-events: none; color: transparent; }
    .fz-btn.loading > * { visibility: hidden; }
    .fz-btn.loading::after {
        content: '';
        position: absolute; left: 50%; top: 50%;
        width: var(--fz-ed-icon-sm); height: var(--fz-ed-icon-sm);
        margin: calc(var(--fz-ed-icon-sm) / -2) 0 0 calc(var(--fz-ed-icon-sm) / -2);
        box-sizing: border-box;
        border: 2px solid var(--fz-ed-color-text-muted);
        border-top-color: transparent;
        border-radius: 50%;
        animation: fz-btn-spin 0.7s linear infinite;
    }
    .fz-btn.primary.loading::after, .fz-btn.danger.loading::after {
        border-color: var(--fz-ed-color-primary-text);
        border-top-color: transparent;
    }
    @keyframes fz-btn-spin { to { transform: rotate(360deg); } }

    /* A split button: adjacent buttons share their inner edge. */
    .fz-btn-group { display: inline-flex; align-items: center; flex-shrink: 0; }
    .fz-btn-group > .fz-btn:not(:first-child) {
        border-top-left-radius: 0; border-bottom-left-radius: 0;
        margin-left: -1px;
    }
    .fz-btn-group > .fz-btn:not(:last-child) {
        border-top-right-radius: 0; border-bottom-right-radius: 0;
    }
    .fz-btn-group > .fz-btn.primary:not(:first-child),
    .fz-btn-group > .fz-btn.danger:not(:first-child) {
        margin-left: 0;
        border-left-color: rgba(255, 255, 255, 0.3);
    }
    .fz-btn-group > .fz-btn:hover, .fz-btn-group > .fz-btn:focus-visible { z-index: 1; }

    /* ── sl-button, by the same tokens ────────────────────────────────────
       Shoelace's medium button is 40px and hovers to a pale blue; here it is
       the same 32px / 24px control with the same tint as the native class. */
    sl-button {
        --sl-input-height-medium: var(--fz-ed-control-md);
        --sl-input-height-small: var(--fz-ed-control-sm);
        --sl-input-height-large: 40px;
        --sl-button-font-size-medium: var(--fz-ed-font-md);
        --sl-button-font-size-small: var(--fz-ed-font-sm);
        --sl-input-border-radius-medium: var(--fz-ed-radius-sm);
        --sl-input-border-radius-small: var(--fz-ed-radius-sm);
        --sl-spacing-medium: var(--fz-ed-space-3);
        --sl-spacing-small: var(--fz-ed-space-2);
    }
    sl-button::part(base) {
        font-family: var(--fz-ed-font-family);
        font-weight: var(--fz-ed-weight-medium);
        transition:
            background-color var(--fz-ed-duration) var(--fz-ed-ease),
            border-color var(--fz-ed-duration) var(--fz-ed-ease),
            color var(--fz-ed-duration) var(--fz-ed-ease);
    }
    sl-button::part(base):focus-visible {
        outline: var(--fz-ed-focus-ring);
        outline-offset: var(--fz-ed-focus-offset);
    }
    sl-button[disabled]::part(base) { opacity: 0.4; }
    sl-button[variant='default']::part(base) {
        background-color: var(--fz-ed-color-surface);
        border-color: var(--fz-ed-color-border-strong);
        color: var(--fz-ed-color-text);
    }
    sl-button[variant='primary']::part(base) {
        background-color: var(--fz-ed-color-primary-fill);
        border-color: var(--fz-ed-color-primary-fill);
        color: var(--fz-ed-color-primary-text);
    }
    sl-button[variant='danger']::part(base) {
        background-color: var(--fz-ed-color-danger-fill);
        border-color: var(--fz-ed-color-danger-fill);
        color: var(--fz-ed-color-primary-text);
    }
    sl-button[variant='text']::part(base) { color: var(--fz-ed-color-text); }
    sl-button:not([disabled])::part(base):hover {
        background-image: linear-gradient(var(--fz-ed-color-hover), var(--fz-ed-color-hover));
    }
    sl-button:not([disabled])::part(base):active {
        background-image: linear-gradient(var(--fz-ed-color-active), var(--fz-ed-color-active));
    }
    sl-button[variant='default']:not([disabled])::part(base):hover {
        background-color: var(--fz-ed-color-surface);
        border-color: var(--fz-ed-color-border-strong);
        color: var(--fz-ed-color-text);
    }
    sl-button[variant='primary']:not([disabled])::part(base):hover {
        background-color: var(--fz-ed-color-primary-fill);
        border-color: var(--fz-ed-color-primary-fill);
        color: var(--fz-ed-color-primary-text);
    }
    sl-button[variant='danger']:not([disabled])::part(base):hover {
        background-color: var(--fz-ed-color-danger-fill);
        border-color: var(--fz-ed-color-danger-fill);
        color: var(--fz-ed-color-primary-text);
    }
`;
