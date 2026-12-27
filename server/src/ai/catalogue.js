'use strict';

/**
 * The element catalogue on the server side.
 *
 * The browser sends one entry per installed element, built from the element's
 * own descriptor (www/src/feezal-ai-catalogue.js). Here it becomes what the
 * model reads: a compact index for the prompt, the full entry of one element
 * (`get_element`), a search, and the answer to "which elements are made for
 * this kind of discovered device".
 */

const PREFIX = 'feezal-element-';

const shortTag = tag => String(tag || '').replace(/^feezal-element-/, '');

function normaliseAttribute(a) {
    if (typeof a === 'string') return {name: a, type: 'string'};
    if (!a || typeof a.name !== 'string') return null;
    return {...a, type: a.type || 'string'};
}

/** Accepts what the browser sent (also the names-only form of older editors). */
function normalise(elements) {
    const byTag = new Map();
    for (const e of Array.isArray(elements) ? elements : []) {
        if (!e || typeof e.tag !== 'string' || !e.tag.startsWith(PREFIX)) continue;
        byTag.set(e.tag.toLowerCase(), {
            tag: e.tag.toLowerCase(),
            name: String(e.name || shortTag(e.tag)),
            category: String(e.category || ''),
            description: String(e.description || ''),
            icon: e.icon || '',
            attributes: (e.attributes || []).map(normaliseAttribute).filter(Boolean),
            styles: (e.styles || []).map(s => (typeof s === 'string' ? {property: s} : s)).filter(s => s && s.property),
            defaultStyle: e.defaultStyle && typeof e.defaultStyle === 'object' ? e.defaultStyle : {},
            restrict: e.restrict || null,
            frame: e.frame === true,
            discovery: e.discovery && e.discovery.component ? e.discovery : null,
            knownAttributes: Array.isArray(e.knownAttributes) ? e.knownAttributes.map(n => String(n).toLowerCase()) : null,
        });
    }
    const list = [...byTag.values()].sort((a, b) => a.tag.localeCompare(b.tag));
    return {list, byTag};
}

/** Resolve what a model wrote to a catalogue tag: full tag, or without the prefix. */
function resolveTag(catalogue, tag) {
    const t = String(tag || '').trim().toLowerCase().replace(/^<|>$/g, '');
    if (catalogue.byTag.has(t)) return t;
    if (catalogue.byTag.has(PREFIX + t)) return PREFIX + t;
    return null;
}

/** The first sentence of a description, short enough for one index line. */
function oneLine(text, max = 130) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    const m = /^(.+?[.!?])(\s|$)/.exec(t);
    const s = m && m[1].length >= 25 ? m[1] : t;
    return s.length > max ? s.slice(0, max - 1).replace(/[\s,;:]+\S*$/, '') + '…' : s;
}

const componentsOf = e => (e.discovery ? [].concat(e.discovery.component) : []);

/** component → tags, e.g. untis → the five untis elements. */
function elementsByComponent(catalogue) {
    const out = new Map();
    for (const e of catalogue.list) {
        for (const c of componentsOf(e)) {
            if (!c) continue;
            if (!out.has(c)) out.set(c, []);
            out.get(c).push(e.tag);
        }
    }
    return out;
}

/**
 * Elements made for a discovered entity: same component, and — where the
 * element names device classes — a matching one. Families are kept apart so a
 * model picks one tag of the family the view already uses.
 */
function elementsFor(catalogue, component, deviceClass) {
    const tags = [];
    for (const e of catalogue.list) {
        if (!componentsOf(e).includes(component)) continue;
        const dc = e.discovery.deviceClass;
        if (dc && deviceClass && ![].concat(dc).includes(deviceClass)) continue;
        tags.push(e.tag);
    }
    return tags;
}

const CATEGORY_ORDER = ['Basic', 'Layout', 'System', 'Glass', 'Circle', 'Material', 'Metro', 'Eink', 'Panel', 'Carbon', 'Paper', 'TUI', 'HUD', 'Fancy'];

function categories(catalogue) {
    const groups = new Map();
    for (const e of catalogue.list) {
        const c = e.category || 'Other';
        if (!groups.has(c)) groups.set(c, []);
        groups.get(c).push(e);
    }
    return [...groups.entries()].sort((a, b) => {
        const ia = CATEGORY_ORDER.indexOf(a[0]), ib = CATEGORY_ORDER.indexOf(b[0]);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a[0].localeCompare(b[0]);
    });
}

/**
 * The index that goes into the prompt: every element once, by family.
 * `compact` drops the descriptions (small local models).
 */
function buildIndex(catalogue, {compact = false} = {}) {
    if (!catalogue.list.length) return '(no elements installed)';
    const lines = [];
    for (const [category, items] of categories(catalogue)) {
        if (compact) {
            lines.push(`${category}: ${items.map(e => shortTag(e.tag)).join(', ')}`);
            continue;
        }
        lines.push(`### ${category}`);
        for (const e of items) {
            const what = oneLine(e.description);
            lines.push(`- \`${e.tag}\` — ${e.name}${what ? ': ' + what : ''}`);
        }
        lines.push('');
    }
    const special = [...elementsByComponent(catalogue).entries()]
        .filter(([c]) => !GENERIC_COMPONENTS.has(c))
        .sort((a, b) => a[0].localeCompare(b[0]));
    if (special.length) {
        lines.push(compact ? 'Made for one integration (use these before building from generic elements):'
            : '### Elements made for one integration or device kind\nWhen a request is about one of these, use these elements before building anything from generic ones:');
        for (const [c, tags] of special) lines.push(`- ${c}: ${tags.map(shortTag).join(', ')}`);
    }
    return lines.join('\n').trim();
}

// Components every family covers with generic elements; everything else is special.
const GENERIC_COMPONENTS = new Set(['sensor', 'binary_sensor', 'switch', 'light', 'button', 'text', 'select', 'number', '?']);

// ── search ───────────────────────────────────────────────────────────────────

const words = q => String(q || '').toLowerCase().split(/[^a-z0-9äöüß]+/i).filter(w => w.length > 1);

/**
 * Search by words over tag, name, family, description, discovery component and
 * attribute names. A word counts where it occurs; where it occurs decides the
 * rank (name and tag before description). Unlike a subsequence match this
 * never returns an element that merely contains the letters in order.
 */
function searchElements(catalogue, query, limit = 12) {
    const qs = words(query);
    if (!qs.length) return {total: 0, elements: []};
    const scored = [];
    for (const e of catalogue.list) {
        const fields = [
            [shortTag(e.tag).replace(/-/g, ' '), 8],
            [e.name.toLowerCase(), 8],
            [componentsOf(e).join(' ').toLowerCase(), 6],
            [e.category.toLowerCase(), 3],
            [e.description.toLowerCase(), 2],
            [e.attributes.map(a => a.name).join(' '), 1],
        ];
        let total = 0, hits = 0;
        for (const w of qs) {
            let best = 0;
            for (const [text, weight] of fields) {
                if (!text.includes(w)) continue;
                const whole = new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(text);
                best = Math.max(best, weight * (whole ? 2 : 1));
            }
            if (best) { hits++; total += best; }
        }
        if (!hits) continue;
        scored.push({e, score: total + hits * 100});      // more of the query's words first
    }
    scored.sort((a, b) => b.score - a.score || a.e.tag.localeCompare(b.e.tag));
    return {
        total: scored.length,
        elements: scored.slice(0, limit).map(({e}) => ({
            tag: e.tag, name: e.name, family: e.category, what: oneLine(e.description, 200),
            ...(e.discovery ? {made_for: componentsOf(e).join(', ')} : {}),
        })),
    };
}

// ── one element, in full ─────────────────────────────────────────────────────

/** One field of a JSON list: its name, and what it takes where that is not just text. */
function itemField(i) {
    const key = i.key || '(string)';
    if (Array.isArray(i.options) && i.options.length) return `${key}: one of ${i.options.map(o => JSON.stringify(o)).join(' | ')}`;
    if (i.type === 'boolean') return `${key}: true | false`;
    if (i.type === 'number') return `${key}: number`;
    if (i.type === 'mqttTopic') return `${key}: MQTT topic`;
    if (i.type === 'color') return `${key}: colour`;
    if (i.ref) return `${key}: ${i.ref.split('.')[1]} of a row in "${i.ref.split('.')[0]}"`;
    if (messagePath(i)) return `${key}: path from the message, e.g. ${i.example}`;
    return key;
}

/** Is this field of a JSON list a path into the message? Its example says so. */
const messagePath = i => /^payload(\.|$)/.test(i.example || '');

function attrLine(a) {
    let type = a.type;
    if (a.type === 'select' && a.options) type = 'one of ' + a.options.map(o => JSON.stringify(o)).join(' | ');
    else if (a.type === 'objectList') type = 'JSON array of {' + (a.items || []).map(itemField).join(', ') + '}';
    else if (a.type === 'json') type = 'JSON';
    else if (a.type === 'mqttTopic') type = 'MQTT topic';
    else if (a.type === 'view') type = 'name of a view';
    else if (a.type === 'number' && (a.min !== undefined || a.max !== undefined)) type = `number ${a.min ?? ''}…${a.max ?? ''}`;
    const parts = [`- \`${a.name}\` (${type})`];
    if (a.default !== undefined) parts.push(`default ${JSON.stringify(a.default)}`);
    if (a.when && a.when.length) {
        parts.push('only when ' + a.when.map(c => `${c.attr}=${JSON.stringify(c.equals)}`).join(' and '));
    }
    let line = parts.join(', ');
    if (a.content === 'template-child') {
        line += ' — NOT an HTML attribute: write the value as a `<template>…</template>` child of the element.';
    }
    if (a.help) line += ' — ' + a.help;
    return line;
}

function px(v) {
    const m = /^(-?\d+(?:\.\d+)?)px$/.exec(String(v || '').trim());
    return m ? Number(m[1]) : null;
}

/** A minimal, valid use of the element — generated, so it cannot drift from the descriptor. */
function exampleOf(e) {
    const w = px(e.defaultStyle.width) || 160, h = px(e.defaultStyle.height) || 80;
    const attrs = [];
    const topic = e.attributes.find(a => a.name === 'subscribe');
    if (topic) attrs.push('subscribe="…"');
    const tpl = e.attributes.find(a => a.content === 'template-child');
    const style = `position:absolute; left:16px; top:16px; width:${w}px; height:${h}px;`;
    const inner = tpl ? '<template>${msg.payload}</template>' : '';
    return `<${e.tag}${attrs.length ? ' ' + attrs.join(' ') : ''} style="${style}">${inner}</${e.tag}>`;
}

/** The full entry as text — what `get_element` returns. */
function describeElement(catalogue, tag) {
    const resolved = resolveTag(catalogue, tag);
    if (!resolved) return null;
    const e = catalogue.byTag.get(resolved);
    const out = [`# ${e.tag} — "${e.name}" (${e.category} family)`];
    if (e.description) out.push(e.description);
    const size = [e.defaultStyle.width && e.defaultStyle.height ? `default size ${e.defaultStyle.width} × ${e.defaultStyle.height}` : ''];
    if (e.restrict) {
        if (e.restrict.minWidth || e.restrict.minHeight) size.push(`minimum ${e.restrict.minWidth || '?'} × ${e.restrict.minHeight || '?'} px`);
    }
    if (size.filter(Boolean).length) out.push('Size: ' + size.filter(Boolean).join(', ') + '.');

    const main = e.attributes.filter(a => !a.advanced);
    const advanced = e.attributes.filter(a => a.advanced);
    if (main.length) out.push('## Attributes\n' + main.map(attrLine).join('\n'));
    if (advanced.length) out.push('## Rarely needed attributes\n' + advanced.map(attrLine).join('\n'));
    if (!e.attributes.length) out.push('## Attributes\n(none)');

    const custom = e.styles.filter(s => s.property.startsWith('--'));
    const plain = e.styles.filter(s => !s.property.startsWith('--')).map(s => s.property);
    const styleLines = [];
    if (plain.length) styleLines.push('Inline style properties it honours: ' + plain.join(', ') + '.');
    for (const s of custom) {
        styleLines.push(`- \`${s.property}\`${s.type ? ` (${s.type})` : ''}${s.default !== undefined ? `, default ${s.default}` : ''}${s.help ? ' — ' + s.help : ''}`);
    }
    if (styleLines.length) out.push('## Style\n' + styleLines.join('\n'));

    if (e.discovery) {
        const map = e.discovery.map ? Object.entries(e.discovery.map).map(([f, a]) => `${f} → ${a}`).join(', ') : '';
        out.push(`## Discovered devices\nMade for discovered \`${componentsOf(e).join('`, `')}\` entities`
            + (e.discovery.deviceClass ? ` (device class ${[].concat(e.discovery.deviceClass).join(', ')})` : '')
            + (map ? `. A field of the entity's config goes into the attribute: ${map}.` : '.'));
    }
    out.push('## Minimal example\n```html\n' + exampleOf(e) + '\n```');
    return out.join('\n\n');
}

/** Tags closest to an unknown one — for an error the model can act on. */
function suggestTags(catalogue, tag, limit = 5) {
    const want = shortTag(String(tag).toLowerCase()).split('-').filter(Boolean);
    const scored = [];
    for (const e of catalogue.list) {
        const have = shortTag(e.tag).split('-');
        let score = 0;
        for (const w of want) if (have.includes(w)) score += w === want[want.length - 1] ? 3 : 1;
        if (score) scored.push({tag: e.tag, score});
    }
    scored.sort((a, b) => b.score - a.score || a.tag.localeCompare(b.tag));
    return scored.slice(0, limit).map(s => s.tag);
}

module.exports = {
    normalise, resolveTag, shortTag, oneLine, buildIndex, searchElements, describeElement, exampleOf,
    elementsFor, elementsByComponent, suggestTags, messagePath, px, GENERIC_COMPONENTS,
};
