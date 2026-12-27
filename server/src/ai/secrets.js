'use strict';

/**
 * Credentials stay on the server: what goes to the provider carries a
 * placeholder instead, and a proposal gets the original value back — but only
 * where it belongs.
 *
 * What is recognised: `scheme://user:password@host`, query parameters that are
 * plainly secrets (`?token=…`), attributes and JSON fields with such a name,
 * and the PIN of the PIN element. A password in free text or inside a script
 * is not.
 *
 *   const s = createSecrets({viewHtml});
 *   s.redact(text)   → text with placeholders (any text: HTML, JSON, prose)
 *   s.restore(html)  → {html, misplaced: [{placeholder, node, attribute}]}
 *
 * The model may have been talked into carrying a password somewhere else, so a
 * placeholder is filled in only
 *   1. in an attribute, a template, a script or a text that is the same as one
 *      in the current view, or
 *   2. in an attribute that loads an image, a stream or a page, in the same
 *      place of a URL with the same scheme, host and port.
 * Everywhere else it stays a placeholder and is reported.
 *
 * A placeholder is derived from the value with a key that lives as long as the
 * process: the same credential has the same placeholder in every message of a
 * conversation, nobody can compute it from a guessed password, and there is no
 * table to store. The values are known only to the object of one request.
 */

const crypto = require('crypto');
const {parse, serialize, decode} = require('./html.js');

const PROCESS_KEY = crypto.randomBytes(32);
const PLACEHOLDER = /FEEZAL_SECRET_[0-9a-f]{16}/;
const PLACEHOLDERS = new RegExp(PLACEHOLDER.source, 'g');
const has = text => PLACEHOLDER.test(text);

// Names that say "this is a secret", alone or behind a prefix (client_secret).
// A bare "code" or "pin" says nothing (a status code, a GPIO), an "alarm_code" does.
const PLAIN = 'password|passwort|passwd|pwd|psw|loginpas|token|api[-_]?key|secret|signature|passcode|' +
    'pin[-_]?code|(?:alarm|access|security|unlock|lock|door|entry|user)[-_]?code';
const NAME = `(?:[a-z0-9]+[-_])*(?:${PLAIN})|authtoken|accesstoken`;
const QUERY_NAME = `${NAME}|pass|auth|key|sig`;

const SECRET_ATTRIBUTE = new RegExp(`^(?:${NAME}|pin)$`, 'i');
const ATTRIBUTE = new RegExp(`(\\s(${NAME}|pin)=")([^"]+)(?=")`, 'gi');
const JSON_FIELD = new RegExp(`((\\\\*"|&quot;)(${NAME})\\2\\s*:\\s*\\2)((?:(?!\\2)[\\s\\S]){1,500}?)(?=\\2)`, 'gi');

// The same with a number for a value; and "pin" with four digits or more, quoted or not.
const NUMBER = '-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?(?![\\w.])';
const JSON_NUMBER = new RegExp(`((\\\\*"|&quot;)(${NAME})\\2\\s*:\\s*)(${NUMBER})`, 'gi');
const JSON_PIN = new RegExp('((\\\\*"|&quot;)(pin)\\2\\s*:\\s*)(\\2)?(\\d{4,})(?![\\w.])\\4', 'gi');

// `&` belongs to a value, an entity that ends an attribute or a tag does not.
const AMP = '&(?!quot;|lt;|gt;|nbsp;|#34;|#39;)';
const USERINFO = new RegExp(
    '((?:[a-z][a-z0-9+.-]{0,20}:|(?<![:\\w/\\\\]))\\\\?/\\\\?/)' +
    `((?:${AMP}|[^\\s"'<>\`/?#\\\\&]){1,1000}|(?:${AMP}|[^\\s"<>/?#\\\\&:]){1,500}:(?:${AMP}|[^\\s"<>/?#\\\\&]){0,500})@` +
    '([^\\s"\'<>`/?#\\\\)&,;]*)', 'gi');
const QUERY = new RegExp(`((?:[?&#]|&amp;|\\\\u0026)(${QUERY_NAME})=)((?:[^\\s"'<>&#\\\\\`]|'(?![),;\\]}\\s]|$)){1,2000})`, 'gi');

// Attributes and JSON keys whose URL the element itself loads. Not links, not
// texts, and nothing that is published or subscribed to.
const LOADS = /^(?!subscribe|publish|payload|message)(?:.*-)?(?:src|url|uri|image|img|poster|logo|stream|snapshot|photo|picture)$/i;

// Attributes that hold a JSON list of such things. A payload may be JSON with a "url" in it, too: not here.
const LISTS = /^(?:cameras|images|slides|streams|sources)$/i;

/** Scheme, host and port of an address; 'own' for one on the feezal server; null when it has none. */
function originOf(address) {
    try {
        const url = new URL(address, 'http://own.feezal.invalid');
        if (url.host === 'own.feezal.invalid') return 'own';
        return `${url.protocol}//${url.host.toLowerCase()}`;
    } catch { return null; }
}

/** The address a query parameter at the end of `before` belongs to. */
function addressBefore(before) {
    const piece = before.slice(-2000).replace(/\\\//g, '/').split(/[\s"'<>`(]|&quot;/).pop();
    const starts = [...piece.matchAll(/(?:[a-z][a-z0-9+.-]{0,20}:)?\/\//gi)];
    const at = starts.length ? starts[starts.length - 1].index : 0;
    return piece.slice(at).split(/[?#]/)[0].replace(/^([a-z][a-z0-9+.-]*:\/\/|\/\/)[^/]*@/i, '$1');
}

const sameText = text => decode(String(text)).replace(/\s+/g, ' ').trim();

function createSecrets({viewHtml = ''} = {}) {
    const known = new Map();            // placeholder → {value, kind, name, origin}

    function placeholderFor(written, kind, name, origin) {
        const value = decode(written);
        const id = crypto.createHmac('sha256', PROCESS_KEY).update(JSON.stringify([kind, name.toLowerCase(), origin, value])).digest('hex').slice(0, 16);
        const placeholder = 'FEEZAL_SECRET_' + id;
        known.set(placeholder, {value, kind, name: name.toLowerCase(), origin});
        return placeholder;
    }
    const open = value => value && !has(value) && !/\$\{|\{\{/.test(value);

    const redactValues = text => text
        .replace(JSON_FIELD, (m, before, q, name, value) => (open(value) ? before + placeholderFor(value, 'field', name, null) : m))
        // The placeholder of a number needs quotes, or the model would get broken JSON. The number itself
        // comes back with the whole attribute or script it is in.
        .replace(JSON_NUMBER, (m, before, q, name, value) => before + q + placeholderFor(value, 'field', name, null) + q)
        .replace(JSON_PIN, (m, before, q, name, quoted, value) => before + q + placeholderFor(value, 'field', name, null) + q)
        .replace(USERINFO, (m, start, userinfo, host) => (open(userinfo)
            ? start + placeholderFor(userinfo, 'login', '', originOf(start.replace(/\\/g, '') + host)) + '@' + host : m))
        .replace(QUERY, (m, start, name, raw, at, whole) => {
            const value = raw.replace(/['),;:.\]}!]+$/, '');         // the sentence or the url(…) around it
            if (!open(value)) return m;
            return start + placeholderFor(value, 'query', name, originOf(addressBefore(whole.slice(0, at)))) + raw.slice(value.length);
        });

    function redact(text) {
        const s = String(text === undefined || text === null ? '' : text);
        return redactValues(s.replace(ATTRIBUTE, (m, before, name, value) => (open(value) ? before + placeholderFor(value, 'field', name, null) : m)));
    }

    // ── what the view holds, by how the model sees it ───────────────────────
    const attributes = new Map();
    const codes = new Map();
    const texts = new Map();
    const attributeKey = (tag, name, value) => `${tag}\u0000${name}\u0000${value}`;
    (function learn(parent) {
        for (const node of parent.children || []) {
            if (node.type !== 'element') {
                const seen = redactValues(node.text);
                if (seen !== node.text) texts.set(sameText(seen), node.text);
                continue;
            }
            for (const a of node.attrs) {
                const seen = SECRET_ATTRIBUTE.test(a.name) && open(a.value) ? placeholderFor(a.value, 'field', a.name, null) : redactValues(a.value);
                if (seen !== a.value) attributes.set(attributeKey(node.tag, a.name, seen), a.value);
            }
            if (node.tag === 'template' || node.tag === 'script') {
                const seen = redact(node.inner || '');
                if (seen !== node.inner) codes.set(sameText(seen), node.inner);
            } else {
                learn(node);
            }
        }
    })(parse(viewHtml));

    /** A URL with its credentials, if every placeholder in it is where it came from. Else unchanged. */
    function restoreUrl(address) {
        if (!has(address) || /[\s\\\u0000-\u001f]|\$\{|\{\{/.test(address)) return address;
        const origin = originOf(address);
        let url;
        try { url = new URL(address, 'http://own.feezal.invalid'); } catch { return address; }
        let out = address;
        const login = known.get(url.username);
        if (login && !url.password && login.kind === 'login' && login.origin && login.origin === origin) {
            out = out.replace('//' + url.username + '@', () => '//' + login.value + '@');
        }
        for (const [name, value] of url.searchParams) {
            const s = known.get(value);
            if (s && s.kind === 'query' && s.origin && s.origin === origin && s.name === name.toLowerCase()) {
                out = out.replace(`${name}=${value}`, () => `${name}=${s.value}`);
            }
        }
        return has(out) ? address : out;
    }

    function restoreAttribute(tag, name, value) {
        const same = attributes.get(attributeKey(tag, name, value));
        if (same !== undefined) return same;
        if (name === 'style') return value.replace(/url\((['"]?)([^'")]*)\1\)/gi, (m, q, address) => `url(${q}${restoreUrl(address)}${q})`);
        if (LOADS.test(name) && has(restoreUrl(value.trim())) === false) return restoreUrl(value.trim());
        if (LISTS.test(name)) {
            try {
                return JSON.stringify(JSON.parse(value), (key, v) => (typeof v === 'string' && LOADS.test(key) ? restoreUrl(v) : v));
            } catch { /* no JSON */ }
        }
        return value;
    }

    function restore(html) {
        const source = String(html || '');
        const misplaced = [];
        if (!has(source)) return {html: source, misplaced};
        const root = parse(source);
        const report = (text, node, attribute) => {
            for (const placeholder of new Set(String(text).match(PLACEHOLDERS) || [])) misplaced.push({placeholder, tag: node.tag, attribute});
        };
        (function visit(parent) {
            for (const node of parent.children || []) {
                if (node.type !== 'element') {
                    if (!has(node.text)) continue;
                    node.text = texts.get(sameText(node.text)) ?? node.text;
                    report(node.text, parent);
                    continue;
                }
                for (const a of node.attrs) {
                    if (has(a.value)) a.value = restoreAttribute(node.tag, a.name, a.value);
                    report(a.name + a.value, node, a.name);
                }
                if (node.tag === 'template' || node.tag === 'script') {
                    if (!has(node.inner || '')) continue;
                    const same = codes.get(sameText(node.inner));
                    if (same === undefined) { report(node.inner, node); continue; }
                    node.inner = same;
                    node.children = [{type: 'text', text: same}];
                } else {
                    visit(node);
                }
            }
        })(root);
        return {html: serialize(root), misplaced};
    }

    /** What the check says about placeholders that stayed one. */
    function findingsFor(misplaced) {
        return misplaced.map(({placeholder, tag, attribute}) => {
            const s = known.get(placeholder);
            const place = attribute ? `"${attribute}" of <${tag}>` : tag ? `the content of <${tag}>` : 'the text';
            return {level: 'error', code: 'secret-moved', ...(tag ? {tag} : {}), message:
                (s ? `${placeholder} stands for a credential of the user${s.origin && s.origin !== 'own' ? ` for ${s.origin}` : ''}, and must not be used in ${place}. `
                    : `${placeholder} in ${place} stands for nothing that is known. `) +
                'A credential is only filled in where it already was, or in an attribute that loads an image or a stream from the same address. ' +
                'Put it back unchanged, or leave the address out and tell the user to enter it in the inspector.'};
        });
    }

    return {redact, restore, findingsFor};
}

module.exports = {createSecrets, PLACEHOLDER};
