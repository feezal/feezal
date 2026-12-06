import {css, html} from 'lit';
import './feezal-editor-tokens.js';

/**
 * U121 — the editor's one empty state.
 *
 * "Nothing here" used to be a blank canvas, or a grey sentence in whatever
 * style the panel happened to have. An empty place now says, the same way
 * everywhere, WHAT belongs there and HOW it gets there: a glyph, a title, one
 * or two sentences, and — where there is an obvious next step — the button
 * for it.
 *
 *   import {feezalEmptyState, emptyState} from './feezal-editor-empty.js';
 *   static styles = [feezalButtons, feezalEmptyState, css`…`];
 *   …
 *   ${emptyState({icon: 'history', title: 'No versions yet',
 *                 text: 'Every deploy saves a version you can preview and restore.'})}
 *
 * `actions` takes a template with `fz-btn` buttons; `cls` adds the hook class
 * a component (or its tests) already use. A filter that matches nothing is
 * not an empty state — say so in one muted line (`.fz-empty.plain`).
 */
export const feezalEmptyState = css`
    .fz-empty {
        display: flex; flex-direction: column; align-items: center;
        gap: var(--fz-ed-space-2);
        padding: var(--fz-ed-space-5) var(--fz-ed-space-4);
        text-align: center;
        font-family: var(--fz-ed-font-family);
        font-size: var(--fz-ed-font-sm);
        line-height: 1.45;
        color: var(--fz-ed-color-text-muted);
    }
    .fz-empty-icon {
        font-family: 'Material Icons';
        font-weight: normal; font-style: normal;
        font-size: var(--fz-ed-icon-lg); line-height: 1;
        letter-spacing: normal; text-transform: none;
        display: inline-block; white-space: nowrap; word-wrap: normal; direction: ltr;
        -webkit-font-feature-settings: 'liga'; font-feature-settings: 'liga';
        -webkit-font-smoothing: antialiased;
        opacity: 0.6;
    }
    .fz-empty-title {
        font-size: var(--fz-ed-font-md);
        font-weight: var(--fz-ed-weight-medium);
        color: var(--fz-ed-color-text);
    }
    .fz-empty-text { max-width: 36em; }
    .fz-empty-actions {
        display: flex; flex-wrap: wrap; justify-content: center;
        gap: var(--fz-ed-space-2);
        margin-top: var(--fz-ed-space-2);
    }
    /* One muted line: "nothing matches", an empty group inside a list. */
    .fz-empty.plain { padding: var(--fz-ed-space-3) var(--fz-ed-space-4); gap: 0; }
`;

/** The markup that goes with `feezalEmptyState`. */
export function emptyState({icon, title, text, actions, cls = ''} = {}) {
    return html`
        <div class="fz-empty ${cls}">
            ${icon ? html`<span class="fz-empty-icon" aria-hidden="true">${icon}</span>` : ''}
            ${title ? html`<div class="fz-empty-title">${title}</div>` : ''}
            ${text ? html`<div class="fz-empty-text">${text}</div>` : ''}
            ${actions ? html`<div class="fz-empty-actions">${actions}</div>` : ''}
        </div>`;
}
