'use strict';

/**
 * The assistant's tools — read-only lookups, so the model works from what is
 * really there instead of guessing:
 *
 *   search_elements(query)    — find elements by what they are for
 *   get_element(tag)          — one element in full: attributes, content, style, example
 *   search_discovery(query)   — discovered devices, with the elements made for them
 *   search_topics(query)      — keyword search over the topics seen on the broker
 *   get_topic_payload(topic)  — the last payload of one topic
 *
 * The matchers are pure (data injected) so they are unit-tested without a
 * broker; `executeTool` binds them to the bridge and to the request's
 * catalogue. A result is always text the model can act on: a failure says
 * what was wrong and what to do instead, and comes back flagged as an error.
 */

const bridge = require('../mqtt/bridge.js');
const cat = require('./catalogue.js');

// ── Matching primitives (pure) ──────────────────────────────────────────────

/**
 * Fuzzy score of `needle` against `hay` (both matched case-insensitively).
 * Contiguous substring scores highest (earlier = better); otherwise a
 * subsequence match scores by tightness of span. Returns -1 for no match.
 */
function fuzzyScore(needle, hay) {
    const n = String(needle || '').toLowerCase();
    const h = String(hay || '').toLowerCase();
    if (!n) return 0;
    const idx = h.indexOf(n);
    if (idx >= 0) return 1000 - idx;
    let ni = 0, first = -1, last = -1;
    for (let hi = 0; hi < h.length && ni < n.length; hi++) {
        if (h[hi] === n[ni]) {
            if (first < 0) first = hi;
            last = hi;
            ni++;
        }
    }
    if (ni < n.length) return -1;
    return 500 - (last - first + 1);
}

/** True if any full slash-bounded segment of `topic` equals `seg` (case-insensitive). */
function hasSegment(topic, seg) {
    const s = String(seg || '').toLowerCase();
    return String(topic || '').split('/').some(p => p.toLowerCase() === s);
}

/** Lowercase and strip every non-alphanumeric char (slashes, spaces, hyphens, …). */
function normAlnum(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Parse the topic query grammar. keyword1 may be **multiple words** (fuzzy,
 * order/separator-independent). An optional segment filter is introduced by a
 * comma and/or a standalone `NOT`; everything before it is keyword1.
 *   "keller licht"            → {kw1:"keller licht", kw2:null}
 *   "keller licht, set"       → {kw1:"keller licht", kw2:"set", negate:false}
 *   "keller licht, NOT set"   → {kw1:"keller licht", kw2:"set", negate:true}
 *   "keller NOT set"          → {kw1:"keller",       kw2:"set", negate:true}
 */
function parseTopicQuery(query) {
    const raw = String(query || '').trim();
    if (!raw) return null;
    const firstWord = s => (String(s).trim().split(/\s+/)[0] || null);

    // A standalone NOT (word-bounded) takes precedence and negates the filter.
    const notMatch = raw.match(/(^|[\s,])NOT([\s]|$)/i);
    if (notMatch) {
        const notPos = notMatch.index + notMatch[1].length;
        const kw1 = raw.slice(0, notPos).replace(/[,\s]+$/, '').trim();
        return kw1 ? {kw1, kw2: firstWord(raw.slice(notPos + 3)), negate: true} : null;
    }
    // Otherwise a comma introduces a positive segment filter.
    const commaIdx = raw.indexOf(',');
    if (commaIdx >= 0) {
        const kw1 = raw.slice(0, commaIdx).trim();
        return kw1 ? {kw1, kw2: firstWord(raw.slice(commaIdx + 1)), negate: false} : null;
    }
    // No delimiter → the whole query is keyword1.
    return {kw1: raw, kw2: null, negate: false};
}

/**
 * Pure topic matcher. keyword1 is split into words and each word must fuzzy-match
 * the topic with all separators removed — so word order and separators (`/`, `-`,
 * spaces, none) don't matter ("keller licht" matches "licht/keller",
 * "keller-licht", "kellerlicht"). The optional kw2 must (or, when negated, must
 * NOT) appear as a full topic segment. Returns topics ranked best-first.
 */
function matchTopics(topics, query, limit = 30) {
    const q = parseTopicQuery(query);
    if (!q) return [];
    const words = q.kw1.split(/[^a-z0-9]+/i).filter(Boolean);
    if (!words.length) return [];
    const out = [];
    for (const topic of topics) {
        const flat = normAlnum(topic);
        let total = 0, ok = true;
        for (const w of words) {
            const s = fuzzyScore(w, flat);
            if (s < 0) { ok = false; break; }
            total += s;
        }
        if (!ok) continue;
        if (q.kw2) {
            const seg = hasSegment(topic, q.kw2);
            if (q.negate ? seg : !seg) continue;
        }
        out.push({topic, score: total});
    }
    out.sort((a, b) => b.score - a.score || String(a.topic).localeCompare(String(b.topic)));
    return out.slice(0, limit).map(s => s.topic);
}

/** Words of a query: lower-case, split at anything that is not a letter or digit. */
const queryWords = q => String(q || '').toLowerCase().split(/[^a-z0-9äöüß]+/i).filter(Boolean);

// What people call a kind of device, in the two languages the editor speaks.
const KIND_WORDS = {
    light: ['light', 'lights', 'lamp', 'lamps', 'lampe', 'lampen', 'licht', 'lichter', 'leuchte', 'leuchten'],
    switch: ['switch', 'plug', 'socket', 'schalter', 'steckdose', 'steckdosen'],
    climate: ['climate', 'thermostat', 'heating', 'heizung', 'heizungen', 'thermostate'],
    cover: ['cover', 'blind', 'blinds', 'shutter', 'rollladen', 'rolladen', 'rollo', 'rollos', 'jalousie', 'jalousien'],
    lock: ['lock', 'schloss'],
    fan: ['fan', 'ventilator', 'lüfter'],
    media: ['media', 'player', 'tv', 'fernseher', 'lautsprecher', 'speaker'],
};

/**
 * Pure discovery matcher. Every word of the query has to occur in the entity's
 * name, its device, its room, its kind or its source — so "living room light"
 * finds every light of that room whatever it is called, and "untis" finds the
 * children a timetable bridge publishes although none of them is named that
 * way. Whole words only: a match by letters in order ("lampe" in
 * "…klima temperatur") would be noise a model cannot tell from a result.
 */
function matchDiscovery(entities, query, limit = 20) {
    const ws = queryWords(query);
    if (!ws.length) return {total: 0, results: []};
    const out = [];
    for (const e of entities) {
        const c = e.config || {};
        const dev = c.device || {};
        const kind = String(e.component || '').toLowerCase();
        const fields = [
            [String(e.name || '').toLowerCase(), 10],
            [String(dev.name || '').toLowerCase(), 6],
            [String(dev.suggested_area || c.suggested_area || '').toLowerCase(), 6],
            [kind + ' ' + String(c.device_class || '').toLowerCase(), 5],
            [[e.source, e.sourceLabel].filter(Boolean).join(' ').toLowerCase(), 5],
        ];
        let score = 0, ok = true;
        for (const w of ws) {
            let best = 0;
            for (const [text, weight] of fields) if (text.includes(w)) best = Math.max(best, weight);
            if (!best && KIND_WORDS[kind] && KIND_WORDS[kind].includes(w)) best = 5;
            if (!best) { ok = false; break; }
            score += best;
        }
        if (ok) out.push({e, score});
    }
    out.sort((a, b) => b.score - a.score || String(a.e.name).localeCompare(String(b.e.name)));
    return {total: out.length, results: out.slice(0, limit).map(({e}) => e)};
}

// Config fields worth showing a model: where the data is and what the values are.
const CONFIG_KEEP = /(_topic|^topic|^base_topic|^payload_|^state_(on|off|open|closed|locked|unlocked)$|^value_template$|^unit_of_measurement$|^device_class$|^min$|^max$|^step$|^options$|^modes$|^preset_modes$|^schema$|_template$)/;

/** One discovered entity as the model sees it. `catalogue` adds the elements made for it. */
function describeEntity(e, catalogue, clean = v => v) {
    const c = e.config || {};
    const dev = c.device || {};
    const out = {name: e.name, kind: e.component};
    if (dev.name && dev.name !== e.name) out.device = dev.name;
    const room = dev.suggested_area || c.suggested_area;
    if (room) out.room = room;
    if (e.sourceLabel || e.source) out.source = e.sourceLabel || e.source;
    const config = {};
    for (const [k, v] of Object.entries(c)) {
        if (!CONFIG_KEEP.test(k) || v === null || v === undefined || typeof v === 'object' && !Array.isArray(v)) continue;
        if (k === 'availability_topic') continue;
        const text = typeof v === 'string' ? clean(v) : v;          // before it is cut: half a URL hides its password less well
        config[k] = typeof text === 'string' && text.length > 160 ? text.slice(0, 160) + '…' : text;
    }
    out.config = config;
    if (catalogue) {
        const tags = cat.elementsFor(catalogue, e.component, c.device_class);
        if (tags.length) out.elements = tags;
    }
    return out;
}

// ── Bridge-bound tools ──────────────────────────────────────────────────────

const TOPIC_LIMIT = 40;

function searchTopics(query) {
    const all = matchTopics(bridge.getAllTopics(), query, 100000);
    const out = {query, total: all.length, topics: all.slice(0, TOPIC_LIMIT)};
    if (all.length > TOPIC_LIMIT) out.note = `Showing the best ${TOPIC_LIMIT} of ${all.length}. Add a word, or a segment filter ("…, set" / "…, NOT set"), to narrow.`;
    if (!all.length) out.note = 'No topic matches. Try fewer or other words; topics are searched as written on the broker.';
    return out;
}

function getTopicPayload(topic) {
    const rec = bridge.getLastPayload(topic);
    if (!rec) {
        const below = matchPrefix(bridge.getAllTopics(), topic);
        return {topic, found: false,
            note: below.length
                ? `Nothing was published on exactly this topic. Topics below it: ${below.slice(0, 25).join(', ')}${below.length > 25 ? ', …' : ''}`
                : 'No payload is known for this topic (never seen, or not retained). Check the spelling with search_topics.'};
    }
    return {topic, found: true, payload: rec.payload !== undefined ? rec.payload : rec.raw, retained: rec.retain, received: rec.ts};
}

/** Topics directly or further below a prefix (pure). */
function matchPrefix(topics, prefix) {
    const p = String(prefix || '').replace(/\/+$/, '') + '/';
    return p === '/' ? [] : topics.filter(t => t.startsWith(p));
}

function searchDiscovery(query, catalogue, clean) {
    const {total, results} = matchDiscovery(bridge.getDiscoveredEntities(), query);
    const out = {query, total, results: results.map(e => describeEntity(e, catalogue, clean))};
    if (total > results.length) out.note = `Showing ${results.length} of ${total}. Add a word (a room, a kind such as "light") to narrow.`;
    if (!total) out.note = 'No discovered device matches. Discovery only knows devices that announce themselves; try search_topics.';
    return out;
}

// ── Provider-agnostic tool specs + dispatcher ───────────────────────────────

// Sorted by name: the list is part of the cached prompt prefix and must not change order.
const TOOL_SPECS = [
    {
        name: 'get_element',
        description:
            'The full description of one element: what it is for, every attribute with its type, allowed values, ' +
            'default and explanation, where content goes that is not an attribute, its style properties, its default ' +
            'size, which discovered devices it is made for, and a minimal example. Call it for every element you are ' +
            'about to use and have not looked up in this conversation — attribute names differ between elements.',
        parameters: {
            type: 'object',
            properties: {tag: {type: 'string', description: 'The element tag from the index, e.g. "feezal-element-glass-light".'}},
            required: ['tag'],
        },
    },
    {
        name: 'get_topic_payload',
        description:
            'The last payload seen on one exact MQTT topic, so you can see its real shape before configuring an ' +
            'element: a JSON object (pick the field for message-property), or a bare value (copy the real on/off ' +
            'values). Says so when nothing is known for the topic, and lists the topics below it.',
        parameters: {
            type: 'object',
            properties: {topic: {type: 'string', description: 'The exact topic.'}},
            required: ['topic'],
        },
    },
    {
        name: 'search_discovery',
        description:
            'Search the devices feezal discovered on the broker (Home Assistant discovery, zigbee2mqtt, and bridges ' +
            'feezal recognises itself). Words are matched against the name, the device, the room, the kind ' +
            '("light", "climate", "untis", …) and the source. Each result carries the topics and payload values from ' +
            'its config and `elements`: the element tags made for this kind of device. Returns the total number of matches.',
        parameters: {
            type: 'object',
            properties: {query: {type: 'string', description: 'e.g. "kitchen light", "living room", "climate", "untis"'}},
            required: ['query'],
        },
    },
    {
        name: 'search_elements',
        description:
            'Search the installed elements by what they are for: words are matched against tag, name, family, ' +
            'description and the device kind an element is made for. Use it when the index does not make the choice ' +
            'obvious. Returns tag, name, family and a one-line description; get_element has the details.',
        parameters: {
            type: 'object',
            properties: {query: {type: 'string', description: 'e.g. "thermostat", "timetable", "gauge", "untis"'}},
            required: ['query'],
        },
    },
    {
        name: 'search_topics',
        description:
            'Search the MQTT topics seen on the broker. The words before a comma are matched in any order and ' +
            'across separators ("keller licht" finds licht/keller, keller-licht, kellerlicht). After a comma, one ' +
            'word that must be a whole topic segment, optionally negated: "keller licht, set" finds command topics, ' +
            '"keller licht, NOT set" state topics. Returns the total number of matches and the best of them.',
        parameters: {
            type: 'object',
            properties: {query: {type: 'string', description: 'e.g. "keller licht", "keller licht, NOT set"'}},
            required: ['query'],
        },
    },
];

const RESULT_CAP = 8000;
const ELEMENT_CAP = 24000;

function cap(text, max) {
    if (text.length <= max) return text;
    return text.slice(0, max) + `\n…[cut: ${text.length - max} more characters. Narrow the request to see the rest.]`;
}

const fail = message => ({content: message, isError: true});

/**
 * Execute a tool by name. Resolves to {content, isError}: text for the model.
 * `ctx.catalogue` is the request's normalised element catalogue, `ctx.clean`
 * takes credentials out of what comes from the broker.
 */
async function executeTool(name, args, ctx = {}) {
    const a = args && typeof args === 'object' ? args : {};
    const clean = ctx.clean || (text => text);
    const need = key => (typeof a[key] === 'string' && a[key].trim() ? a[key].trim() : null);
    try {
        switch (name) {
            case 'search_topics': {
                const q = need('query');
                if (!q) return fail('search_topics needs a "query" string, e.g. {"query": "kitchen light"}.');
                return {content: cap(clean(JSON.stringify(searchTopics(q))), RESULT_CAP)};
            }
            case 'get_topic_payload': {
                const t = need('topic');
                if (!t) return fail('get_topic_payload needs a "topic" string: one exact topic from search_topics or search_discovery.');
                return {content: cap(clean(JSON.stringify(getTopicPayload(t))), RESULT_CAP)};
            }
            case 'search_discovery': {
                const q = need('query');
                if (!q) return fail('search_discovery needs a "query" string, e.g. {"query": "living room"}.');
                return {content: cap(clean(JSON.stringify(searchDiscovery(q, ctx.catalogue, clean))), RESULT_CAP)};
            }
            case 'search_elements': {
                const q = need('query');
                if (!q) return fail('search_elements needs a "query" string, e.g. {"query": "gauge"}.');
                if (!ctx.catalogue || !ctx.catalogue.list.length) return fail('The editor sent no element catalogue with this request.');
                const r = cat.searchElements(ctx.catalogue, q);
                const out = {query: q, ...r};
                if (!r.total) out.note = 'No element matches. Use English words for what the element is or does, or read the index in your instructions.';
                else if (r.total > r.elements.length) out.note = `Showing ${r.elements.length} of ${r.total}; add a word to narrow.`;
                return {content: cap(JSON.stringify(out), RESULT_CAP)};
            }
            case 'get_element': {
                const t = need('tag');
                if (!t) return fail('get_element needs a "tag" string, e.g. {"tag": "feezal-element-basic-template"}.');
                if (!ctx.catalogue || !ctx.catalogue.list.length) return fail('The editor sent no element catalogue with this request.');
                const text = cat.describeElement(ctx.catalogue, t);
                if (!text) {
                    const near = cat.suggestTags(ctx.catalogue, t);
                    return fail(`There is no element "${t}".` + (near.length ? ` Closest: ${near.join(', ')}.` : ' Use search_elements or the index.'));
                }
                return {content: cap(text, ELEMENT_CAP)};
            }
            default:
                return fail(`There is no tool "${name}". The tools are: ${TOOL_SPECS.map(t => t.name).join(', ')}.`);
        }
    } catch (err) {
        return fail(`${name} failed: ${err.message}. Try once more or go on without it.`);
    }
}

module.exports = {
    // pure (tested)
    fuzzyScore, hasSegment, normAlnum, parseTopicQuery, matchTopics, matchDiscovery, matchPrefix, describeEntity, queryWords,
    // bound tools
    searchTopics, getTopicPayload, searchDiscovery,
    // provider integration
    TOOL_SPECS, executeTool, RESULT_CAP,
};
