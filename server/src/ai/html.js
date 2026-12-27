'use strict';

/**
 * A small, tolerant HTML reader for view fragments — what the assistant
 * proposes and what a view holds: custom elements with attributes, nested
 * children, comments and `<template>` children. It is not a browser parser and
 * does not try to be one: no implied tags, no foreign content. It exists so a
 * proposal can be checked on the server (attributes, content, geometry) before
 * anyone sees it, without a DOM dependency.
 *
 * parse(html) → {children: [node]} with
 *   element: {type:'element', tag, attrs:[{name,value,quoted}], children, raw, inner, start, end}
 *   text:    {type:'text', text}
 *   comment: {type:'comment', text}
 * `inner` is the element's inner HTML exactly as written; a `<template>` is
 * re-written from it, so template source survives a round trip byte for byte.
 */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);

const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0'};

function decode(s) {
    return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
        if (e[0] === '#') {
            const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
        }
        const v = ENTITIES[e.toLowerCase()];
        return v === undefined ? m : v;
    });
}

const escapeAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

function parse(html) {
    const src = String(html || '');
    const root = {type: 'root', children: []};
    const stack = [root];
    let i = 0;
    const top = () => stack[stack.length - 1];

    while (i < src.length) {
        const lt = src.indexOf('<', i);
        if (lt < 0) { top().children.push({type: 'text', text: src.slice(i)}); break; }
        if (lt > i) top().children.push({type: 'text', text: src.slice(i, lt)});
        i = lt;

        if (src.startsWith('<!--', i)) {
            const end = src.indexOf('-->', i + 4);
            const stop = end < 0 ? src.length : end + 3;
            top().children.push({type: 'comment', text: src.slice(i + 4, end < 0 ? src.length : end)});
            i = stop;
            continue;
        }
        if (src.startsWith('</', i)) {
            const m = /^<\/\s*([a-zA-Z][^\s>/]*)\s*>/.exec(src.slice(i));
            if (!m) { top().children.push({type: 'text', text: '<'}); i++; continue; }
            const tag = m[1].toLowerCase();
            const at = stack.map(n => n.tag).lastIndexOf(tag);
            if (at > 0) {
                while (stack.length > at) {
                    const node = stack.pop();
                    node.inner = src.slice(node.innerStart, i);
                    node.end = i + (stack.length === at ? m[0].length : 0);
                    node.raw = src.slice(node.start, node.end);
                }
            }
            i += m[0].length;
            continue;
        }
        const open = /^<([a-zA-Z][^\s>/]*)/.exec(src.slice(i));
        if (!open) { top().children.push({type: 'text', text: '<'}); i++; continue; }

        const tag = open[1].toLowerCase();
        const node = {type: 'element', tag, attrs: [], children: [], start: i};
        i += open[0].length;
        let selfClosed = false;
        // attributes
        for (;;) {
            while (i < src.length && /\s/.test(src[i])) i++;
            if (i >= src.length) break;
            if (src[i] === '>') { i++; break; }
            if (src.startsWith('/>', i)) { i += 2; selfClosed = true; break; }
            if (src[i] === '/') { i++; continue; }
            const nm = /^[^\s=>/]+/.exec(src.slice(i));
            if (!nm) { i++; continue; }
            const name = nm[0].toLowerCase();
            i += nm[0].length;
            let j = i;
            while (j < src.length && /\s/.test(src[j])) j++;
            if (src[j] !== '=') { node.attrs.push({name, value: '', quoted: false}); continue; }
            j++;
            while (j < src.length && /\s/.test(src[j])) j++;
            const q = src[j];
            if (q === '"' || q === "'") {
                const close = src.indexOf(q, j + 1);
                const stop = close < 0 ? src.length : close;
                node.attrs.push({name, value: decode(src.slice(j + 1, stop)), quoted: true});
                i = Math.min(src.length, stop + 1);
            } else {
                const v = /^[^\s>]*/.exec(src.slice(j))[0];
                node.attrs.push({name, value: decode(v), quoted: false});
                i = j + v.length;
            }
        }
        node.innerStart = i;
        top().children.push(node);
        if (selfClosed || VOID.has(tag)) {
            node.inner = '';
            node.end = i;
            node.raw = src.slice(node.start, i);
            continue;
        }
        if (RAW_TEXT.has(tag)) {
            const close = src.toLowerCase().indexOf('</' + tag, i);
            const stop = close < 0 ? src.length : close;
            node.inner = src.slice(i, stop);
            if (node.inner) node.children.push({type: 'text', text: node.inner});
            const gt = close < 0 ? src.length : src.indexOf('>', close);
            i = gt < 0 ? src.length : Math.min(src.length, gt + 1);
            node.end = i;
            node.raw = src.slice(node.start, i);
            continue;
        }
        stack.push(node);
    }
    while (stack.length > 1) {
        const node = stack.pop();
        node.inner = src.slice(node.innerStart);
        node.end = src.length;
        node.raw = src.slice(node.start);
        node.unclosed = true;
    }
    return root;
}

function serializeNode(node) {
    if (node.type === 'text') return node.text;
    if (node.type === 'comment') return `<!--${node.text}-->`;
    const attrs = node.attrs.map(a => (a.value === '' && !a.quoted ? ` ${a.name}` : ` ${a.name}="${escapeAttr(a.value)}"`)).join('');
    if (VOID.has(node.tag)) return `<${node.tag}${attrs}>`;
    // A template's source is kept exactly as written (it is code, not markup).
    const inner = node.tag === 'template' && node.inner !== undefined && !node.rewritten
        ? node.inner
        : node.children.map(serializeNode).join('');
    return `<${node.tag}${attrs}>${inner}</${node.tag}>`;
}

const serialize = root => root.children.map(serializeNode).join('');

/** Depth-first walk over elements; `fn(node, parent, depth)`. Template content is walked too. */
function walk(root, fn, parent = null, depth = 0) {
    for (const node of root.children || []) {
        if (node.type !== 'element') continue;
        fn(node, parent, depth);
        walk(node, fn, node, depth + 1);
    }
}

const attr = (node, name) => {
    const a = node.attrs.find(x => x.name === name);
    return a ? a.value : undefined;
};

function setAttr(node, name, value) {
    const a = node.attrs.find(x => x.name === name);
    if (a) { a.value = value; a.quoted = true; } else node.attrs.push({name, value, quoted: true});
}

function removeAttr(node, name) {
    node.attrs = node.attrs.filter(x => x.name !== name);
}

/** Inline style as an object of lower-case property → value. */
function styleOf(node) {
    const out = {};
    const raw = attr(node, 'style') || '';
    for (const part of raw.split(';')) {
        const at = part.indexOf(':');
        if (at < 0) continue;
        const k = part.slice(0, at).trim().toLowerCase();
        if (k) out[k] = part.slice(at + 1).trim();
    }
    return out;
}

module.exports = {parse, serialize, serializeNode, walk, attr, setAttr, removeAttr, styleOf, decode, escapeAttr};
