'use strict';

/**
 * Check a proposed view before the user sees it.
 *
 * The assistant answers with the inner HTML of a view. Nothing guarantees that
 * the HTML means what the model thinks: an attribute the element does not
 * have is ignored without an error, content written into an attribute instead
 * of a `<template>` child leaves the element empty, a topic that was never
 * seen shows nothing. This module finds such things from the catalogue (the
 * elements' own metadata), repairs the few that have exactly one meaning, and
 * words the rest so that a model — or the user on the proposal card — can act
 * on them.
 *
 *   checkProposal(html, {catalogue, canvas, topics, currentHtml, viewIncluded, userText})
 *     → {html, newView, findings:[{level, code, message, tag?, n?}], fixes:[string], summary}
 *
 * `level` is `error` (the proposal must not be applied as it is) or `warn`
 * (it works, but probably not as intended).
 */

const {parse, serialize, walk, attr, setAttr, removeAttr, styleOf, decode} = require('./html.js');
const {templateProblem} = require('./template-check.js');
const {shortTag, suggestTags, messagePath, px, elementsFor, GENERIC_COMPONENTS} = require('./catalogue.js');

const BLOCKED_TAGS = new Set(['script', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'style']);
const GLOBAL_ATTRIBUTES = new Set(['style', 'class', 'id', 'hidden', 'title', 'slot', 'lang', 'dir', 'tabindex', 'role', 'name']);
// A URL that runs code. Browsers ignore control characters inside a scheme.
const codeUrl = value => /javascript:|vbscript:|data:text\/html/i.test(String(value).replace(/[\u0000-\u0020]/g, ''));
// An address outside of feezal: with a scheme or without one, also with backslashes, which browsers read as slashes.
const ADDRESS = /(?:^|[\s"'`(=,;])(?:[a-z][a-z0-9+.-]*:)?[\\/]{2}([^\s\\/"'`<>)]+)/gi;

// A colour written out in a style instead of taken from the theme.
const FIXED_COLOUR = /(^|;)\s*(color|background|background-color|border|border-color)\s*:[^;]*?(#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\b(white|black|red|green|blue|gr[ae]y|orange|yellow)\b)[^;]*/i;

const NEW_VIEW = /^\s*<!--\s*@new-view:\s*(.+?)\s*-->\s*/i;

const ordinal = n => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

/** The first fenced block that is a view proposal, or null. `cut` when the fence never closes. */
function extractProposal(text) {
    const s = String(text || '');
    const m = /```html[^\n]*\n?([\s\S]*?)```/i.exec(s) || /```[^\n]*\n?([\s\S]*?)```/.exec(s);
    if (m) {
        const code = m[1].replace(/\s+$/, '');
        if (!/```html/i.test(m[0]) && !/<feezal-element/i.test(code)) return null;
        return {code, start: m.index, end: m.index + m[0].length, cut: false};
    }
    const open = /```html[^\n]*\n?/i.exec(s);
    if (open) return {code: s.slice(open.index + open[0].length), start: open.index, end: s.length, cut: true};
    return null;
}

/** Put (repaired) HTML back into the answer, in place of the block it came from. */
function replaceProposal(text, proposal, html) {
    return text.slice(0, proposal.start) + '```html\n' + html + '\n```' + text.slice(proposal.end);
}

/** Drop the HTML of a proposal from an answer — earlier answers go back to the model without it. */
function stripProposal(text, note = '[view HTML omitted]') {
    const p = extractProposal(text);
    if (!p) return String(text || '');
    return (text.slice(0, p.start) + note + text.slice(p.end)).trim();
}

function isTopicAttribute(a) {
    return a.type === 'mqttTopic' || a.name === 'subscribe' || /(^|-)topic($|-)/.test(a.name);
}

/** True when the broker knows the topic: itself, a wildcard match, or as a prefix of known topics. */
function topicKnown(topic, topics) {
    if (topics.set.has(topic)) return true;
    if (/[+#]/.test(topic)) {
        const re = new RegExp('^' + topic.split('/').map(seg =>
            seg === '+' ? '[^/]+' : seg === '#' ? '.*' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/') + '$');
        return topics.list.some(t => re.test(t));
    }
    const prefix = topic.endsWith('/') ? topic : topic + '/';
    return topics.list.some(t => t.startsWith(prefix));
}

/**
 * Discovered entities of a kind that has elements of its own (a timetable, a
 * wallbox, a media player): their topics, and the tags made for them.
 */
function specialTopics(catalogue, entities) {
    if (!catalogue || !Array.isArray(entities)) return [];
    const out = [];
    for (const e of entities) {
        if (!e || !e.component || GENERIC_COMPONENTS.has(e.component)) continue;
        const tags = elementsFor(catalogue, e.component, e.config && e.config.device_class);
        if (!tags.length) continue;
        const topics = new Set();
        const prefixes = [];
        for (const [k, v] of Object.entries(e.config || {})) {
            if (typeof v !== 'string' || !v || k.startsWith('availability')) continue;
            if (k === 'base_topic') prefixes.push(v.replace(/\/+$/, '') + '/');
            else if (/topic$/.test(k)) topics.add(v);
        }
        if (topics.size || prefixes.length) out.push({component: e.component, name: e.name, tags, topics, prefixes});
    }
    return out;
}

function rectOf(node, entry) {
    const st = styleOf(node);
    const left = px(st.left), top = px(st.top);
    const width = px(st.width) ?? (entry ? px(entry.defaultStyle.width) : null);
    const height = px(st.height) ?? (entry ? px(entry.defaultStyle.height) : null);
    return {st, left, top, width, height, complete: [left, top, width, height].every(v => v !== null)};
}

function checkValue(a, value) {
    if (a.type === 'select' && Array.isArray(a.options) && a.options.length) {
        const options = a.options.map(String);
        if (!options.includes(value)) return `value "${value}" is not one of ${options.map(o => JSON.stringify(o)).join(', ')}`;
    }
    if (a.type === 'number' && value !== '') {
        const n = Number(value);
        if (!Number.isFinite(n)) return `"${value}" is not a number`;
        if (a.min !== undefined && n < Number(a.min)) return `${n} is below the minimum ${a.min}`;
        if (a.max !== undefined && n > Number(a.max)) return `${n} is above the maximum ${a.max}`;
    }
    if (a.type === 'boolean' && !['', 'true', 'false', a.name].includes(value)) return `"${value}" is not true or false`;
    if ((a.type === 'objectList' || a.type === 'json') && value.trim()) {
        let parsed;
        try { parsed = JSON.parse(value); } catch { return 'the value is not valid JSON'; }
        if (a.type === 'objectList' && !Array.isArray(parsed)) return 'the value must be a JSON array';
    }
    return null;
}

// A path into a message starts at one of its parts; "state" alone finds nothing.
const MESSAGE_PATH = /^(payload|topic|retain|qos|ts)(\.|$)/;
const fullPath = path => 'payload.' + path.replace(/^(msg|message|value_json)\./, '');

/**
 * The rows of a JSON list against the fields its descriptor names. Returns
 * {problems: [{level, code, message}], fixes: [string], value} — `value` is
 * the attribute with completed paths, or undefined when nothing changed.
 */
function checkRows(a, value, {iconProblem, topicIndex, listOf}) {
    const out = {problems: [], fixes: []};
    const fields = new Map((a.items || []).map(i => [i.key, i]));
    if (!fields.size || !value.trim()) return out;
    let rows;
    try { rows = JSON.parse(value); } catch { return out; }              // reported by checkValue
    if (!Array.isArray(rows) || fields.has('')) return out;              // a list of plain strings
    const add = (level, code, i, message) => out.problems.push({level, code, message: `row ${i + 1}: ${message}`});
    rows.forEach((row, i) => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
            add('error', 'bad-value', i, `must be an object with the fields ${[...fields.keys()].join(', ')}.`);
            return;
        }
        for (const [key, v] of Object.entries(row)) {
            const f = fields.get(key);
            if (!f) {
                add('warn', 'unknown-field', i, `there is no field "${key}"; it is ignored. The fields: ${[...fields.keys()].join(', ')}.`);
                continue;
            }
            if (v === '' || v === null) continue;                        // what the list editor leaves in a new row
            const bad = checkValue({...f, name: key}, String(v));
            if (bad) add('error', 'bad-value', i, `"${key}": ${bad}.`);
            if (key === 'icon' && iconProblem(String(v))) add('error', 'unknown-icon', i, `"icon": ${iconProblem(String(v))}`);
            if (f.type === 'mqttTopic' && topicIndex && !topicKnown(String(v), topicIndex)) {
                add('warn', 'topic-unseen', i, `"${key}": the topic "${v}" has not been seen on the broker. ` +
                    'Check the spelling with search_topics, or tell the user plainly that it is a guess.');
            }
            if (f.ref) {
                const [list, field] = f.ref.split('.');
                const names = listOf(list).map(r => r && r[field]).filter(n => n !== undefined && n !== '').map(String);
                if (!names.includes(String(v))) {
                    add('warn', 'bad-reference', i, `"${key}" is "${v}", but no row of "${list}" has that ${field}` +
                        (names.length ? ` (there are ${names.slice(0, 20).join(', ')}).` : '.'));
                }
            }
            if (messagePath(f) && typeof v === 'string' && !MESSAGE_PATH.test(v)) {
                row[key] = fullPath(v);
                out.fixes.push(`row ${i + 1}: "${key}" is a path from the message, so "${v}" became "${row[key]}".`);
            }
        }
    });
    if (out.fixes.length) out.value = JSON.stringify(rows);
    return out;
}

/** Code as it is compared: without entities, and without regard to white space. */
const sameCode = code => decode(String(code || '')).replace(/\s+/g, ' ').trim();
/** Does this attribute value get compiled as a template? (The dialogs keep theirs in an attribute.) */
const isTemplateCode = a => a.name === 'template' && /\$\{|[`\\]/.test(a.value);

/** The code the view already contains: templates and scripts, whoever wrote them. */
function codeOf(root) {
    const out = new Set();
    walk(root, node => {
        if (node.tag === 'template' || node.tag === 'script') out.add(sameCode(node.inner));
        for (const a of node.attrs) if (isTemplateCode(a) || a.value.includes('<')) out.add(sameCode(a.value));
    });
    return out;
}

/** Everything in a fragment that could run code, as sentences. `own` is the code the user already has. */
function unsafeParts(root, own, where = node => `<${node.tag}>`) {
    const out = [];
    const template = (source, node) => {
        const problem = templateProblem(decode(source));
        if (problem) {
            out.push({code: 'unsafe-template', node, message: `${where(node)}: a template may only read the message (msg.payload, msg.topic) and format it; ` +
                `not allowed here: ${problem}.`});
        }
    };
    (function visit(parent) {
        for (const node of parent.children || []) {
            if (node.type !== 'element') continue;
            const isCode = node.tag === 'template' || node.tag === 'script';
            if (isCode && own.has(sameCode(node.inner)) &&
                (node.tag === 'template' || attr(node, 'type') === 'text/feezal')) continue;
            if (BLOCKED_TAGS.has(node.tag)) out.push({code: 'unsafe', node, message: `<${node.tag}> is not allowed in a view.`});
            for (const a of node.attrs) {
                if (a.name.startsWith('on')) out.push({code: 'unsafe', node, message: `${where(node)}: the event-handler attribute "${a.name}" is not allowed.`});
                if (codeUrl(a.value)) out.push({code: 'unsafe', node, message: `${where(node)}: "${a.name}" contains a javascript: URL.`});
                if (own.has(sameCode(a.value))) continue;
                if (isTemplateCode(a)) template(a.value, node);
                // Some elements render an attribute as HTML.
                if (a.value.includes('<')) {
                    for (const p of unsafeParts(parse(a.value), own)) out.push({...p, node, message: `${where(node)}, "${a.name}": ${p.message}`});
                }
            }
            if (node.tag === 'template') template(node.inner || '', node);
            visit(node);
        }
    })(root);
    return out;
}

/** Hosts a proposal would contact that neither the view nor the user named. */
function newAddresses(root, currentHtml, userText) {
    const known = (decode(currentHtml) + '\n' + userText).toLowerCase();
    const hosts = new Set();
    const collect = text => {
        for (const m of decode(text).matchAll(ADDRESS)) {
            const host = m[1].replace(/^[^@]*@/, '').toLowerCase();
            if (host && host !== 'www.w3.org' && !known.includes(host)) hosts.add(host);
        }
    };
    walk(root, node => {
        for (const a of node.attrs) collect(a.value);
        if (node.tag === 'template') collect(node.inner || '');
    });
    return [...hosts];
}

/** How a proposal changes the current view, counted over its top-level elements. */
function summarise(currentRoot, proposalRoot) {
    const key = n => serialize({children: [n]}).replace(/\s+/g, ' ').trim();
    const elements = root => root.children.filter(n => n.type === 'element');
    const before = elements(currentRoot).map(key);
    const after = elements(proposalRoot).map(key);
    const pool = new Map();
    for (const k of before) pool.set(k, (pool.get(k) || 0) + 1);
    let kept = 0;
    for (const k of after) {
        const n = pool.get(k) || 0;
        if (n > 0) { kept++; pool.set(k, n - 1); }
    }
    return {before: before.length, after: after.length, kept, added: after.length - kept, removed: before.length - kept};
}

function checkProposal(html, options = {}) {
    const {catalogue, canvas, topics, icons, entities, currentHtml = '', viewIncluded = true, positioned = true, userText = ''} = options;
    const special = specialTopics(catalogue, entities);
    const hinted = new Set();
    const iconSet = Array.isArray(icons) && icons.length ? new Set(icons) : null;
    const findings = [];
    const fixes = [];
    let source = String(html || '');
    let newView = null;
    const nv = NEW_VIEW.exec(source);
    if (nv) { newView = nv[1].trim(); source = source.slice(nv[0].length); }

    const root = parse(source);
    // Elements taken over unchanged from the current view are the user's own
    // work: they are checked for safety only, not second-guessed.
    const norm = n => serialize({children: [n]}).replace(/\s+/g, ' ').trim();
    const existing = new Set(viewIncluded && !newView
        ? parse(currentHtml).children.filter(n => n.type === 'element').map(norm) : []);
    for (const node of root.children) if (node.type === 'element' && existing.has(norm(node))) node._kept = true;
    let changed = false;
    let n = 0;                         // running number of feezal elements, for messages
    const boxes = [];
    const topicIndex = topics && topics.length ? {list: topics, set: new Set(topics)} : null;
    const add = (level, code, node, message) => {
        findings.push({level, code, message, ...(node ? {tag: node.tag, n: node._n} : {})});
    };
    const where = node => `<${node.tag}>` + (node._n ? ` (${ordinal(node._n)} element)` : '');

    // An icon name the font does not have renders as its letters, not as a hole.
    const iconProblem = icon => {
        if (!iconSet || !icon || /[:/.]/.test(icon) || iconSet.has(icon)) return '';
        const parts = icon.toLowerCase().split(/[_\s-]+/).filter(w => w.length > 2);
        const near = [...iconSet].filter(i => parts.some(w => i.split('_').includes(w))).slice(0, 10);
        return `there is no icon "${icon}" in the Material Icons font feezal ships.` +
            (near.length ? ` Existing names: ${near.join(', ')}.` : ' Leave it out to keep the element\'s own icon.');
    };

    if (!viewIncluded && !newView) {
        add('error', 'view-unseen', null,
            'You were not shown the current view (the user switched the view off in the context), so your HTML must not replace it: ' +
            'everything on it would be lost. Either start the block with `<!-- @new-view: Name -->` to create a new view, ' +
            'or answer in prose and ask the user to include the view.');
    }

    const current = parse(currentHtml);
    const hosts = newAddresses(root, currentHtml, userText);
    if (hosts.length) {
        add('warn', 'external-address', null, `The proposal contacts an address that was not in the view and that you did not name: ${hosts.join(', ')}.`);
    }

    walk(root, (node, parent, depth) => {
        const inTemplate = (function up(p) { return p ? (p.tag === 'template' || up(p._parent)) : false; })(parent);
        node._parent = parent;
        if (parent && parent._kept) node._kept = true;
        const tag = node.tag;

        if (tag === 'template') return;
        if (inTemplate || !tag.includes('-')) return;

        if (!tag.startsWith('feezal-element-')) {
            add('error', 'unknown-element', node, `<${tag}> is not a feezal element.`);
            return;
        }
        node._n = ++n;
        if (node._kept) {
            if (depth === 0 && positioned) {
                const r = rectOf(node, catalogue && catalogue.byTag.get(tag));
                if (r.complete) boxes.push({node, ...r});
            }
            return;
        }
        const entry = catalogue && catalogue.byTag.get(tag);
        if (catalogue && catalogue.list.length && !entry) {
            const near = suggestTags(catalogue, tag);
            add('error', 'unknown-element', node, `${where(node)} does not exist.` +
                (near.length ? ` Closest existing tags: ${near.join(', ')}.` : ' Look in the element index.'));
            return;
        }
        if (!entry) return;

        // HTML attribute names have no case; a few older elements declare theirs in camelCase.
        const declared = new Map(entry.attributes.map(a => [a.name.toLowerCase(), a]));
        const known = new Set([...declared.keys(), ...(entry.knownAttributes || [])]);
        const templateAttr = entry.attributes.find(a => a.content === 'template-child');
        const hasTemplateChild = node.children.some(c => c.type === 'element' && c.tag === 'template');

        // Content written as an attribute: there is exactly one thing it can mean.
        if (templateAttr) {
            const written = attr(node, templateAttr.name);
            if (written !== undefined && !hasTemplateChild) {
                removeAttr(node, templateAttr.name);
                node.children.unshift({type: 'element', tag: 'template', attrs: [], children: [], inner: written});
                changed = true;
                fixes.push(`${where(node)}: moved the "${templateAttr.name}" attribute into a <template> child, where the element reads it.`);
            } else if (written !== undefined) {
                removeAttr(node, templateAttr.name);
                changed = true;
                fixes.push(`${where(node)}: removed the "${templateAttr.name}" attribute; the <template> child is what the element reads.`);
            } else if (!hasTemplateChild) {
                add('warn', 'empty-content', node,
                    `${where(node)} has no <template> child, so it shows nothing. Its content goes into <template>…</template> inside the element.`);
            }
            const tpl = node.children.find(c => c.type === 'element' && c.tag === 'template');
            if (tpl && /\$\{[^}]*\bmsg\b/.test(tpl.inner || '') && !attr(node, 'subscribe')) {
                add('warn', 'no-data', node, `${where(node)}: the template reads \`msg\` but the element has no "subscribe" topic, so there is never a message.`);
            }
        }

        for (const a of [...node.attrs]) {
            const name = a.name;
            if (GLOBAL_ATTRIBUTES.has(name) || name.startsWith('data-') || name.startsWith('aria-') || name.startsWith('feezal-')) continue;
            if (name.startsWith('on')) continue;                      // reported above
            if (!known.has(name)) {
                const list = entry.attributes.map(x => x.name);
                const near = list.filter(k => k.includes(name) || name.includes(k)).slice(0, 4);
                add('error', 'unknown-attribute', node,
                    `${where(node)} has no attribute "${name}"; it would be ignored.` +
                    (near.length ? ` Did you mean ${near.map(k => `"${k}"`).join(' or ')}?` : '') +
                    ` Its attributes: ${list.slice(0, 16).join(', ') || '(none)'}${list.length > 16 ? `, … (${list.length} in all — get_element lists them)` : ''}.`);
                continue;
            }
            const d = declared.get(name);
            if (!d) continue;
            const bad = checkValue(d, a.value);
            if (bad) add('error', 'bad-value', node, `${where(node)}, attribute "${name}": ${bad}.`);
            if (d.type === 'icon' || (d.type === 'string' && /^icon(-|$)|-icon$/.test(name))) {
                const problem = iconProblem(a.value);
                if (problem) add('error', 'unknown-icon', node, `${where(node)}, "${name}": ${problem}`);
            }
            if (d.type === 'objectList') {
                const rows = checkRows(d, a.value, {iconProblem, topicIndex, listOf: list => {
                    try { const l = JSON.parse(attr(node, list)); return Array.isArray(l) ? l : []; } catch { return []; }
                }});
                for (const p of rows.problems) add(p.level, p.code, node, `${where(node)}, attribute "${name}", ${p.message}`);
                if (rows.value !== undefined) {
                    setAttr(node, name, rows.value);
                    changed = true;
                    for (const f of rows.fixes) fixes.push(`${where(node)}, attribute "${name}", ${f}`);
                }
            }
            if (/^message-?property/.test(name) && a.value && !MESSAGE_PATH.test(a.value)) {
                const fixedValue = fullPath(a.value);
                fixes.push(`${where(node)}: "${name}" is a path from the message, so "${a.value}" became "${fixedValue}".`);
                setAttr(node, name, fixedValue);
                changed = true;
            }
            // A generic element on data that has elements of its own.
            if (isTopicAttribute(d) && a.value && special.length) {
                const own = entry.discovery ? [].concat(entry.discovery.component) : [];
                const hit = special.find(sp => !own.includes(sp.component) &&
                    (sp.topics.has(a.value) || sp.prefixes.some(pre => a.value.startsWith(pre))));
                if (hit && !hinted.has(hit.component)) {
                    hinted.add(hit.component);
                    add('warn', 'specialised-element', node,
                        `${where(node)} reads "${a.value}", which belongs to the discovered ${hit.component} device "${hit.name}". ` +
                        `There are elements made for exactly this data: ${hit.tags.join(', ')}. ` +
                        'Use them instead of building the display from generic elements, unless none of them shows what the user asked for — then say so.');
                }
            }
            if (topicIndex && isTopicAttribute(d) && !name.startsWith('publish') && a.value &&
                !/^[\[{]/.test(a.value.trim()) && !/\$\{|\{\{/.test(a.value) && !topicKnown(a.value, topicIndex)) {
                add('warn', 'topic-unseen', node,
                    `${where(node)}, "${name}": the topic "${a.value}" has not been seen on the broker. ` +
                    'Check the spelling with search_topics, or tell the user plainly that it is a guess.');
            }
        }

        const fixedColour = FIXED_COLOUR.exec(attr(node, 'style') || '');
        if (fixedColour) {
            add('warn', 'fixed-colour', node, `${where(node)}: the style sets a fixed colour (${fixedColour[0].trim().replace(/^;\s*/, '')}). ` +
                'It will not follow the theme or dark mode; use a theme variable such as var(--primary-text-color), or leave the colour to the element.');
        }

        if (depth === 0 && positioned) {
            const r = rectOf(node, entry);
            if (r.st.position !== 'absolute') {
                setAttr(node, 'style', 'position:absolute; ' + (attr(node, 'style') || ''));
                changed = true;
                fixes.push(`${where(node)}: added position:absolute, which every element on a view needs.`);
            }
            if (r.left === null || r.top === null) {
                add('warn', 'no-position', node, `${where(node)} has no left/top in px; it would sit in the top-left corner over other elements.`);
            } else if (r.complete) {
                boxes.push({node, ...r});
                if (entry.restrict) {
                    const {minWidth, minHeight} = entry.restrict;
                    if ((minWidth && r.width < minWidth) || (minHeight && r.height < minHeight)) {
                        add('warn', 'too-small', node, `${where(node)} is ${r.width}×${r.height} px; the element needs at least ${minWidth || 0}×${minHeight || 0} px.`);
                    }
                }
                if (r.left < 0 || r.top < 0) {
                    add('warn', 'outside', node, `${where(node)} starts outside the view (left ${r.left}px, top ${r.top}px).`);
                } else if (canvas && canvas.width && r.left + r.width > canvas.width + 1) {
                    add('warn', 'outside', node, `${where(node)} ends at x=${r.left + r.width}px, but the view is ${canvas.width}px wide.`);
                } else if (canvas && canvas.height && !canvas.scrolls && r.top + r.height > canvas.height + 1) {
                    add('warn', 'outside', node, `${where(node)} ends at y=${r.top + r.height}px, but the view is ${canvas.height}px high.`);
                }
            }
        }
    });

    for (const p of unsafeParts(root, codeOf(current), where)) add('error', p.code, p.node, p.message);

    // Overlaps between elements that both take part in the layout.
    let overlaps = 0;
    const isFrame = node => Boolean(catalogue && (catalogue.byTag.get(node.tag) || {}).frame);
    for (let i = 0; i < boxes.length && overlaps < 8; i++) {
        for (let j = i + 1; j < boxes.length && overlaps < 8; j++) {
            const a = boxes[i], b = boxes[j];
            if (a.node._kept && b.node._kept) continue;
            const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
            const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
            if (w <= 1 || h <= 1) continue;
            const share = (w * h) / Math.min(a.width * a.height, b.width * b.height);
            if (share < 0.15) continue;
            // Boxes are in the order of the HTML, and a later element lies on top: a frame belongs under what it frames.
            const framed = share > 0.98 && b.width * b.height <= a.width * a.height;
            if (framed && isFrame(a.node)) continue;
            if (isFrame(b.node) && share > 0.98 && b.width * b.height > a.width * a.height) {
                overlaps++;
                add('warn', 'covered', b.node, `${where(b.node)} is a background but comes after ${where(a.node)} and covers it. Put it before the elements that belong on it.`);
                continue;
            }
            // One fully inside a much larger one reads as a card with content on it.
            const inside = share > 0.98 && Math.max(a.width * a.height, b.width * b.height) > 3 * Math.min(a.width * a.height, b.width * b.height);
            if (inside) continue;
            overlaps++;
            add('warn', 'overlap', b.node, `${where(a.node)} and ${where(b.node)} overlap by ${Math.round(w)}×${Math.round(h)} px.`);
        }
    }

    const out = changed ? serialize(root) : source;
    const result = {html: out, newView, findings, fixes};
    if (!newView && viewIncluded) result.summary = summarise(current, changed ? parse(out) : root);
    else result.summary = {before: 0, after: n, kept: 0, added: n, removed: 0};
    return result;
}

/** The findings as a message a model can repair from. */
function findingsMessage(findings, fixes = []) {
    const errors = findings.filter(f => f.level === 'error');
    const warns = findings.filter(f => f.level === 'warn');
    const lines = ['[Automatic check of your proposed view — this is not a message from the user]'];
    if (errors.length) {
        lines.push('', 'These must be fixed, the proposal cannot be applied as it is:');
        errors.forEach((f, i) => lines.push(`${i + 1}. ${f.message}`));
    }
    if (warns.length) {
        lines.push('', errors.length ? 'Also check:' : 'The proposal can be applied, but check these:');
        warns.forEach((f, i) => lines.push(`${i + 1}. ${f.message}`));
    }
    if (fixes.length) {
        lines.push('', 'Already corrected for you (keep it that way):');
        fixes.forEach(f => lines.push(`- ${f}`));
    }
    lines.push('', 'Send the complete corrected view again in one ```html block, with one short sentence for the user and no apology. ' +
        'Use get_element if you are unsure about an element. If something cannot be done, leave it out and say so plainly. ' +
        'A warning you checked and consider intended may stay; say why in one sentence.');
    return lines.join('\n');
}

module.exports = {checkProposal, extractProposal, replaceProposal, stripProposal, findingsMessage, topicKnown, summarise, shortTag};
