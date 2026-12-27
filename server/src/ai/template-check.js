'use strict';

/**
 * Is the code of a proposed template harmless?
 *
 * A template is compiled as a JavaScript template literal and runs in the
 * viewer (and on the editor's canvas) with everything the page can do. What
 * the assistant proposes may have been influenced by text from the broker, so
 * it may only read the message and format it. A list of forbidden words cannot
 * guarantee that — `self['fe' + 'tch']`, `[]['constructor']`, an escaped
 * character or a stray backtick all get around one — so this works the other
 * way: the code is read token by token, and only what is known to be harmless
 * passes. When in doubt the answer is no; the model gets the reason and can
 * write it more simply.
 *
 *   templateProblem(source) → null, or what is wrong, in words
 *
 * `source` is the template's text with HTML entities already decoded.
 * www/src/feezal-template-check.js is the same code for the browser; a test
 * keeps the two alike.
 */

// ── shared part ──
const GLOBALS = new Set(['msg', 'seconds', 'Math', 'Number', 'String', 'Boolean', 'Date', 'JSON', 'Array', 'Intl',
    'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'encodeURIComponent']);
const WORDS = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity']);
const OPERATORS = new Set(['typeof', 'new', 'in', 'instanceof', 'return', 'const', 'let']);
// Names for arrow parameters and constants. None of them is a global of the browser.
const LOCALS = new RegExp('^(_|[a-z][a-z0-9]?|item|items|entry|entries|index|idx|key|val|value|values|row|rows|day|days|date|time|num|acc|sum|' +
    'total|cur|prev|next|list|text|temp|hour|hours|minute|minutes|min|max|sec|secs|state|data|label|pad|fmt|round|out|res|result|unit|payload|topic)$');
const FORBIDDEN = /^(constructor|prototype|__\w+__)$/;
const OBJECT_HELPERS = /^Object\s*\.\s*(keys|values|entries)\b/;
const LITERAL_INDEX = /^\[\s*(?:\d+|'([^'\\]*)'|"([^"\\]*)"|[\w$.]+\.length\s*-\s*\d+)\s*\]/;

function templateProblem(source) {
    const s = String(source || '');
    let i = 0;
    const stop = why => { throw new SyntaxError(why); };

    /** The text of a template literal, up to its closing backtick (nested) or the end. */
    function text(nested) {
        while (i < s.length) {
            if (s[i] === '\\') stop('a backslash outside ${…} (write the character itself)');
            if (s[i] === '`') {
                if (!nested) stop('a backtick outside ${…}');
                i++;
                return;
            }
            if (s.startsWith('${', i)) { i += 2; expression(); } else i++;
        }
        if (nested) stop('a template literal that does not end');
    }

    function string(quote) {
        const start = ++i;
        for (; i < s.length && s[i] !== quote; i++) {
            if (s[i] === '\n') stop('a string that does not end');
            if (s[i] === '\\') {
                if (!/[nrt'"\\]/.test(s[i + 1] || '')) stop('an escaped character in a string (write the character itself)');
                i++;
            }
        }
        if (i >= s.length) stop('a string that does not end');
        if (FORBIDDEN.test(s.slice(start, i))) stop(`"${s.slice(start, i)}"`);
        i++;
    }

    function regex() {
        let inClass = false;
        for (i++; i < s.length; i++) {
            if (s[i] === '\n') break;
            if (s[i] === '\\') { i++; continue; }
            if (s[i] === '[') inClass = true;
            else if (s[i] === ']') inClass = false;
            else if (s[i] === '/' && !inClass) {
                i++;
                while (/[a-z]/.test(s[i] || '')) i++;
                return;
            }
        }
        stop('a regular expression that does not end');
    }

    /** The code of one ${…}, up to its closing brace. */
    function expression() {
        const open = [];
        let last = 'operator';      // operator | operand | member (after a dot) | brace (after a closing one)
        let lastChar = '{';
        while (i < s.length) {
            const c = s[i];
            if (/\s/.test(c)) { i++; continue; }
            const word = /^[A-Za-z_$][\w$]*/.exec(s.slice(i, i + 200));
            if (word) {
                const name = word[0];
                const rest = s.slice(i + name.length);
                const isKey = open[open.length - 1] === '{' && (lastChar === '{' || lastChar === ',') && /^\s*:/.test(rest);
                if (last === 'member' || isKey) {
                    if (FORBIDDEN.test(name)) stop(`"${name}"`);
                    last = 'operand';
                } else if (OPERATORS.has(name)) {
                    last = 'operator';
                } else if (GLOBALS.has(name) || WORDS.has(name) || LOCALS.test(name) || OBJECT_HELPERS.test(s.slice(i))) {
                    last = 'operand';
                } else {
                    stop(`"${name}"`);
                }
                i += name.length;
                lastChar = 'a';
                continue;
            }
            if (/\d/.test(c)) { i += /^[\w.]+/.exec(s.slice(i))[0].length; last = 'operand'; lastChar = '0'; continue; }
            if (c === '"' || c === "'") { string(c); last = 'operand'; lastChar = c; continue; }
            if (c === '`') { i++; text(true); last = 'operand'; lastChar = c; continue; }
            if (c === '/') {
                if (s[i + 1] === '/' || s[i + 1] === '*') stop('a comment');
                if (last === 'brace') stop('a "/" after a closing brace');
                if (last === 'operand') { i++; last = 'operator'; } else { regex(); last = 'operand'; }
                lastChar = c;
                continue;
            }
            if (s.startsWith('...', i)) { i += 3; last = 'operator'; lastChar = '…'; continue; }
            if (s.startsWith('?.', i) && !/\d/.test(s[i + 2] || '')) { i += 2; last = 'member'; lastChar = '.'; continue; }
            if (c === '.') { i++; last = 'member'; lastChar = c; continue; }
            // Which also keeps out the comment openers of old HTML.
            if (s.startsWith('++', i) || s.startsWith('--', i)) stop('"++" or "--"');
            if (c === '[') {
                if (last !== 'operator') {
                    const m = LITERAL_INDEX.exec(s.slice(i));
                    if (!m) stop('a computed index (use a number, a quoted name or .at())');
                    if (FORBIDDEN.test(m[1] || m[2] || '')) stop(`"${m[1] || m[2]}"`);
                } else if (open[open.length - 1] === '{' && (lastChar === '{' || lastChar === ',')) {
                    stop('a computed property name');
                }
                open.push(c); i++; last = 'operator'; lastChar = c;
                continue;
            }
            if (c === '(' || c === '{') { open.push(c); i++; last = 'operator'; lastChar = c; continue; }
            if (c === ')' || c === ']' || c === '}') {
                if (c === '}' && !open.length) { i++; return; }
                if (open.pop() !== {')': '(', ']': '[', '}': '{'}[c]) stop('brackets that do not match');
                i++; last = c === '}' ? 'brace' : 'operand'; lastChar = c;
                continue;
            }
            if (/[-+*%<>=!&|^~?:,;]/.test(c)) { i++; last = 'operator'; lastChar = c; continue; }
            stop(`the character "${c}"`);
        }
        stop('a ${ that does not end');
    }

    try {
        text(false);
        return null;
    } catch (err) {
        if (err instanceof SyntaxError) return err.message;
        throw err;
    }
}
// ── end of the shared part ──

module.exports = {templateProblem};
