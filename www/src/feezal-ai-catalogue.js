/**
 * The element catalogue the assistant works from.
 *
 * Every element describes itself in `static get feezal()`: what it is, its
 * attributes with type, options, default and help, its style properties, its
 * default size, and which discovered devices it is made for. This module turns
 * that descriptor into a plain, JSON-safe entry — nothing is invented here and
 * nothing is kept in a list beside the elements. In particular it says, from
 * the descriptor alone, where a value has to be written that is NOT an HTML
 * attribute (`template: true` → a `<template>` child) and which attributes
 * hold JSON, so a model does not have to guess either from a name.
 *
 * Pure functions (no DOM beyond what is passed in), so they are unit-tested.
 */

const HELP_MAX = 1200;     // the help of a JSON list explains a dozen fields

function clip(s, max = HELP_MAX) {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

/** The control type the inspector would pick — the same auto-detection rules. */
function attributeType(a, propertyTypes) {
    if (a.type) return a.type;
    if (Array.isArray(a.dropdown)) return 'select';
    if (a.dropdown === 'views') return 'view';
    const n = a.name;
    if (/color/i.test(n)) return 'color';
    if (n === 'subscribe' || n === 'publish' || /topic/i.test(n)) return 'mqttTopic';
    const t = propertyTypes && propertyTypes[n];
    if (t === 'boolean' || t === 'number') return t;
    return 'string';
}

function describeAttribute(raw, propertyTypes) {
    const a = typeof raw === 'string' ? {name: raw} : raw;
    if (!a || !a.name) return null;
    const out = {name: a.name, type: attributeType(a, propertyTypes)};
    const options = Array.isArray(a.options) ? a.options : (Array.isArray(a.dropdown) ? a.dropdown : null);
    if (options) out.options = options.map(o => (o && typeof o === 'object' ? (o.value ?? o.label) : o));
    if (a.default !== undefined && a.default !== '') out.default = a.default;
    if (a.min !== undefined) out.min = a.min;
    if (a.max !== undefined) out.max = a.max;
    if (a.help) out.help = clip(a.help);
    // Where the value lives when it is not an attribute.
    if (a.template) out.content = 'template-child';
    if (Array.isArray(a.variables)) out.variables = a.variables;
    if (a.type === 'objectList') {
        const fields = Array.isArray(a.itemFields) && a.itemFields.length ? a.itemFields
            : (Array.isArray(a.columns) ? a.columns.map(key => ({key})) : [{key: 'label'}, {key: 'value'}]);
        out.items = fields.map(f => {
            const item = {key: f.key};
            if (f.type) item.type = f.type;
            if (Array.isArray(f.options)) item.options = f.options.map(o => (o && typeof o === 'object' ? (o.value ?? o.label) : o));
            if (f.placeholder) item.example = f.placeholder;
            if (f.ref) item.ref = f.ref;      // names a row of another list: 'nodes.id'
            return item;
        });
    }
    if (a.visibleWhen) {
        out.when = (Array.isArray(a.visibleWhen) ? a.visibleWhen : [a.visibleWhen])
            .filter(c => c && c.attr)
            .map(c => ({attr: c.attr, equals: c.equals}));
    }
    if (a.advanced) out.advanced = true;
    return out;
}

function describeStyle(raw) {
    if (typeof raw === 'string') return {property: raw};
    if (!raw || !raw.property) return null;
    const out = {property: raw.property};
    if (raw.type) out.type = raw.type;
    if (raw.default !== undefined && raw.default !== '') out.default = raw.default;
    if (raw.help) out.help = clip(raw.help, 200);
    return out;
}

/** config field → attribute name, flattened from the discovery map. */
function describeDiscovery(d) {
    if (!d || !d.component) return null;
    const out = {component: d.component};
    if (d.deviceClass) out.deviceClass = d.deviceClass;
    if (d.device_class) out.deviceClass = d.device_class;
    const map = {};
    for (const [field, target] of Object.entries(d.map || {})) {
        const attr = typeof target === 'string' ? target : (target && target.attr);
        if (attr) map[field] = attr;
    }
    if (Object.keys(map).length) out.map = map;
    return out;
}

/**
 * One catalogue entry.
 * @param {string} tag
 * @param {object} f             the element's `feezal` descriptor
 * @param {object} [extra]       {knownAttributes: string[], propertyTypes: {attr: 'boolean'|'number'|'string'}}
 */
function describeElement(tag, f, extra = {}) {
    if (!f) return null;
    const attributes = (f.attributes || []).map(a => describeAttribute(a, extra.propertyTypes)).filter(Boolean);
    const entry = {
        tag,
        name: (f.palette && f.palette.name) || tag,
        category: (f.palette && f.palette.category) || '',
        description: clip(f.description, 900),
        attributes,
        styles: (f.styles || []).map(describeStyle).filter(Boolean),
        defaultStyle: f.defaultStyle || {},
    };
    if (f.palette && f.palette.icon) entry.icon = f.palette.icon;
    if (f.frame) entry.frame = true;          // a background other elements are put on
    if (f.restrict) {
        const r = {};
        for (const k of ['minWidth', 'minHeight', 'maxWidth', 'maxHeight']) if (f.restrict[k] !== undefined) r[k] = f.restrict[k];
        if (Object.keys(r).length) entry.restrict = r;
    }
    const discovery = describeDiscovery(f.discovery);
    if (discovery) entry.discovery = discovery;
    if (Array.isArray(extra.knownAttributes)) entry.knownAttributes = extra.knownAttributes;
    return entry;
}

/** Attribute name → primitive type, read from the element class's Lit properties. */
function propertyTypesOf(cls) {
    const out = {};
    const props = cls && cls.elementProperties;
    if (!props || typeof props.forEach !== 'function') return out;
    props.forEach((opt, key) => {
        if (!opt || opt.attribute === false || opt.state) return;
        const attr = typeof opt.attribute === 'string' ? opt.attribute : String(key).toLowerCase();
        out[attr] = opt.type === Boolean ? 'boolean' : opt.type === Number ? 'number' : 'string';
    });
    return out;
}

/**
 * The whole catalogue from the running editor: every registered element class
 * that carries a descriptor, sorted by tag so the result is stable.
 */
function buildCatalogue(tags, registry = globalThis.customElements) {
    const out = [];
    for (const tag of [...new Set(tags)].sort()) {
        const cls = registry && registry.get(tag);
        const f = cls && cls.feezal;
        if (!f) continue;
        let knownAttributes;
        try { knownAttributes = [...(cls.observedAttributes || [])]; } catch { knownAttributes = undefined; }
        const entry = describeElement(tag, f, {knownAttributes, propertyTypes: propertyTypesOf(cls)});
        if (entry) out.push(entry);
    }
    return out;
}

export {describeElement, describeAttribute, describeStyle, describeDiscovery, propertyTypesOf, buildCatalogue, attributeType};
