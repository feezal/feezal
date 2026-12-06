/**
 * U116 — the editor's design tokens: spacing, radii, type, sizes, elevation,
 * borders, focus ring, colour roles and motion of the editor CHROME, light and
 * dark, in this one file.
 *
 * ## Why
 *
 * The editor's ~60 components each carried their own literals — 116 distinct
 * `padding` values, 26 font sizes, 18 radii, a handful of shadows — so no two
 * panels had the same inset and no two buttons the same shape. A component now
 * says WHICH step it means (`var(--fz-ed-space-3)`) and this file says what
 * the step is.
 *
 * ## Use
 *
 *   import './feezal-editor-tokens.js';      // or feezal-editor-chrome.js /
 *                                            // feezal-editor-buttons.js, which import it
 *   padding: var(--fz-ed-space-2) var(--fz-ed-space-3);
 *
 * No fallbacks at the point of use: the values live here and nowhere else
 * (`test/editor-token-discipline.test.js` keeps it that way).
 *
 * ## Never in a dashboard
 *
 * These are for the editor's own UI. The dashboard is slotted into the editor,
 * so the properties reach it by inheritance — the separation is by name and by
 * test: nothing under `packages/` and no module of the viewer bundle may
 * contain `--fz-ed-`, and this file must never define a `--sl-*` or a theme
 * variable (`--primary-color`, …), which WOULD change how an element renders
 * on the canvas compared to the viewer.
 *
 * The properties are set on `:root` (like the base theme) rather than on the
 * editor's host, so a component mounted on its own — a browser test, a dialog
 * moved to <body> — still resolves them. Dark values apply inside
 * `feezal-app-editor.dark`, the class the editor already toggles, and inside
 * `.fz-ed-dark`, for editor UI that is rendered outside the editor's host (a
 * popup moved to <body>).
 */

/** The spacing scale. `0` is for hairline gaps only; layout uses 1…6. */
export const SPACE = {0: 2, 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32};
/** Corner radii: bars and badges — controls, rows, tiles — menus, cards — dialogs. */
export const RADIUS = {xs: 2, sm: 4, md: 6, lg: 8};
/** Text sizes: labels+meta — dense rows+help — body+controls — tabs+titles — dialog titles. */
export const FONT = {xs: 11, sm: 12, md: 13, lg: 14, xl: 16};
/** Glyph sizes: dense rows and menus — bars and buttons — an empty state's symbol. */
export const ICON = {sm: 16, md: 20, lg: 32};

const px = (prefix, map) => Object.entries(map).map(([k, v]) => `    --fz-ed-${prefix}-${k}: ${v}px;`).join('\n');

// Tokens built FROM a colour role. A custom property that references another
// is resolved where it is declared, so these are declared again wherever the
// roles change (the dark block) — otherwise the dark theme would keep the
// light border and focus colours.
const COMPOSITE = `    --fz-ed-border: 1px solid var(--fz-ed-color-border);
    --fz-ed-focus-ring: 2px solid var(--fz-ed-color-primary);`;

export const EDITOR_TOKENS_CSS = `:root {
${px('space', SPACE)}

${px('radius', RADIUS)}
    --fz-ed-radius-full: 999px;

    --fz-ed-font-family: 'Roboto', sans-serif;
${px('font', FONT)}
    --fz-ed-font-brand: 18px;   /* the logo, nothing else */
    --fz-ed-weight-regular: 400;
    --fz-ed-weight-medium: 500;
    --fz-ed-weight-bold: 600;

${px('icon', ICON)}

    /* control heights (small: panels and rows, medium: bars and dialogs),
       the chrome bars, a dense list row */
    --fz-ed-control-sm: 24px;
    --fz-ed-control-md: 32px;
    --fz-ed-bar-height: 42px;
    --fz-ed-row-height: 28px;

    /* colour roles */
    --fz-ed-color-surface: #ffffff;
    --fz-ed-color-surface-sub: #f5f5f5;
    --fz-ed-color-border: #e4e4e7;
    --fz-ed-color-border-strong: #c8c8cc;
    --fz-ed-color-text: #333333;
    --fz-ed-color-text-muted: rgba(0, 0, 0, 0.55);
    --fz-ed-color-hover: rgba(0, 0, 0, 0.08);
    --fz-ed-color-active: rgba(0, 0, 0, 0.14);
    /* the accent: selected, the primary action, focus, drop — nothing else */
    --fz-ed-color-primary: #0284c7;
    --fz-ed-color-primary-fill: #0284c7;
    --fz-ed-color-primary-fill-hover: #0369a1;
    --fz-ed-color-primary-text: #ffffff;
    --fz-ed-color-primary-soft: rgba(2, 132, 199, 0.12);
    --fz-ed-color-danger: #c62828;
    --fz-ed-color-danger-fill: #c62828;
    --fz-ed-color-danger-fill-hover: #a51f1f;

${COMPOSITE}
    --fz-ed-focus-offset: 1px;

    /* elevation: a draggable under the pointer — menus, popovers, toasts —
       dialogs and whatever is being dragged. Nothing docked has a shadow. */
    --fz-ed-shadow-1: 0 1px 3px rgba(0, 0, 0, 0.2);
    --fz-ed-shadow-2: 0 4px 12px rgba(0, 0, 0, 0.18);
    --fz-ed-shadow-3: 0 12px 32px rgba(0, 0, 0, 0.26);

    --fz-ed-duration: 120ms;
    --fz-ed-ease: ease-out;
}
feezal-app-editor.dark, .fz-ed-dark {
    --fz-ed-color-surface: #2e2e2e;
    --fz-ed-color-surface-sub: #262626;
    --fz-ed-color-border: #3d3d3d;
    --fz-ed-color-border-strong: #555555;
    --fz-ed-color-text: rgba(255, 255, 255, 0.85);
    --fz-ed-color-text-muted: rgba(255, 255, 255, 0.55);
    --fz-ed-color-hover: rgba(255, 255, 255, 0.1);
    --fz-ed-color-active: rgba(255, 255, 255, 0.18);
    --fz-ed-color-primary: #38bdf8;
    --fz-ed-color-primary-fill: #0284c7;
    --fz-ed-color-primary-fill-hover: #0ea5e9;
    --fz-ed-color-primary-soft: rgba(56, 189, 248, 0.16);
    --fz-ed-color-danger: #ef5350;

${COMPOSITE}

    --fz-ed-shadow-1: 0 1px 3px rgba(0, 0, 0, 0.5);
    --fz-ed-shadow-2: 0 4px 12px rgba(0, 0, 0, 0.45);
    --fz-ed-shadow-3: 0 12px 32px rgba(0, 0, 0, 0.55);
}
@media (prefers-reduced-motion: reduce) {
    :root { --fz-ed-duration: 0ms; }
}`;

if (typeof document !== 'undefined' && !document.querySelector('#feezal-editor-tokens')) {
    const styleElement = document.createElement('style');
    styleElement.id = 'feezal-editor-tokens';
    styleElement.textContent = EDITOR_TOKENS_CSS;
    document.head.append(styleElement);
}
