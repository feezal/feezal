/**
 * U118 — the symbolic icon the editor shows for an element: in the palette,
 * the Layers tree and the inspector's selection badge.
 *
 * An element declares it in its descriptor (`palette.icon`, a Material Icons
 * ligature name, or a namespaced one like `mdi:lightbulb`). Every built-in
 * element does (`test/element-icons.test.js`); a third-party element that
 * declares none gets its category's icon, so no list ever shows a text-only
 * row or a hole where the icon should be.
 *
 * Editor chrome only — the icon says what KIND of element a row is; it is
 * never rendered into a dashboard.
 */

/** One icon per palette category, for an element that declares none. */
export const CATEGORY_ICONS = {
    Components: 'widgets',
    Basic: 'category',
    Layout: 'dashboard',
    System: 'settings_suggest',
    Glass: 'blur_on',
    Metro: 'grid_view',
    Circle: 'adjust',
    Eink: 'tablet',
    Material: 'style',
    Carbon: 'diamond',
    Paper: 'sticky_note_2',
    Panel: 'tune',
    TUI: 'terminal',
    Fancy: 'auto_awesome',
    HUD: 'hub',
};

/** For an element whose category is not one of the known ones. */
export const DEFAULT_ELEMENT_ICON = 'extension';

/** The icon of a palette descriptor (`{name, category, color, icon?}`). */
export function paletteIcon(palette) {
    if (palette?.icon) return palette.icon;
    return CATEGORY_ICONS[palette?.category] || DEFAULT_ELEMENT_ICON;
}

/** The icon of an element, given its tag name, its class or an instance. */
export function elementIcon(elem) {
    if (!elem) return DEFAULT_ELEMENT_ICON;
    const tag = typeof elem === 'string' ? elem : elem.localName;
    if (tag === 'feezal-component') return CATEGORY_ICONS.Components;
    const cls = typeof elem === 'function' ? elem
        : (typeof window !== 'undefined' && tag ? window.customElements.get(tag) : null);
    const descriptor = cls && (cls.paletteOptions || cls.feezal);
    return paletteIcon(descriptor?.palette);
}
