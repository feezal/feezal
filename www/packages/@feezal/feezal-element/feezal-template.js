/**
 * @feezal/feezal-element/feezal-template.js
 *
 * Compiles the light-DOM `<template>` child of the elements whose content is
 * written as a template literal (basic-template, paper-card, glass-popup).
 */

// eslint-disable-next-line no-new-func
const compile = source => new Function('msg', 'return `' + source + '`;');

/** The source with the entities inside ${…} turned back into characters. */
function decodeExpressions(source) {
    const chars = {'&gt;': '>', '&lt;': '<', '&amp;': '&', '&nbsp;': ' '};
    let out = '';
    let i = 0;
    while (i < source.length) {
        const start = source.indexOf('${', i);
        if (start < 0) break;
        let end = start + 2;
        for (let depth = 1; end < source.length && depth > 0; end++) {
            if (source[end] === '{') depth++;
            else if (source[end] === '}') depth--;
        }
        out += source.slice(i, start) + source.slice(start, end).replace(/&(gt|lt|amp|nbsp);/g, e => chars[e]);
        i = end;
    }
    return out + source.slice(i);
}

/**
 * innerHTML gives `>`, `<` and `&` back as entities, also inside ${…}, where
 * `${msg.payload > 20 ? …}` then is no valid code. Only a template that does
 * not compile as it is gets them decoded, so every template that worked keeps
 * working the same way.
 */
export function compileTemplate(source, tag = 'feezal template') {
    try {
        return compile(source);
    } catch (error) {
        try {
            return compile(decodeExpressions(source));
        } catch {
            console.error(`${tag}: ${error.message}`);
            return () => '';
        }
    }
}
