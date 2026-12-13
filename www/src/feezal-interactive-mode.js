// The interactive edit mode of an element on the editor's canvas.
//
// On the canvas every element is inert: a glass overlay and `pointer-events: none` keep the pointer away from its
// insides, so it can be selected, dragged and resized. Some elements need the pointer while they are being set up —
// the 3D house turns its camera to save a view; a map or a camera view may want the same. Such an element opts in
// by setting the host attribute `feezal-interactive` itself. While it is set:
//   - the glass and the inert rule are off (feezal-element base styles, the glass style of the inspector);
//   - the canvas does not drag, resize or move it with the arrow keys, and a click inside it does not change the
//     selection;
//   - a stronger outline and a "Live" hint show that it is live.
// The editor ends the mode on Escape and when the selection changes: it removes the attribute and sends the
// element a `feezal-interactive-end` event, so the element can leave its mode too. The attribute never reaches a
// saved page (stripped in the editor's clean-up before serialisation).

export const INTERACTIVE_ATTRIBUTE = 'feezal-interactive';

/** Is the element in its interactive edit mode? */
export function isInteractive(el) {
    return !!el?.hasAttribute?.(INTERACTIVE_ATTRIBUTE);
}

/**
 * End the interactive mode of every element in `root` except those in `keep`. Returns how many were ended.
 * @param {Element[]} [keep]
 * @param {ParentNode} [root]
 */
export function endInteractive(keep = [], root = globalThis.feezal?.site || globalThis.document) {
    if (!root?.querySelectorAll) return 0;
    let n = 0;
    for (const el of root.querySelectorAll(`[${INTERACTIVE_ATTRIBUTE}]`)) {
        if (keep.includes(el)) continue;
        el.removeAttribute(INTERACTIVE_ATTRIBUTE);
        el.dispatchEvent(new CustomEvent('feezal-interactive-end'));
        n++;
    }
    return n;
}
