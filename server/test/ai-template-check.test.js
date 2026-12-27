/**
 * What code a proposed template may contain. The refused ones are ways around
 * a list of forbidden words; all of them ran before.
 */
import {describe, it, expect} from 'vitest';
import {createRequire} from 'module';

const require = createRequire(import.meta.url);
const {templateProblem} = require('../src/ai/template-check.js');

describe('code that reads the message and formats it', () => {
    it.each([
        'Living room',
        'costs 5 $ and {braces}',
        '${msg.payload}',
        '${msg.payload.val ? msg.payload.val.slice(11, 16) : "–"}',
        '${Number(msg.payload).toFixed(1)} °C',
        '${msg.payload > 20 && msg.payload < 30 ? "ok" : \'no\'}',
        '${msg.payload?.sensors?.[0]?.value ?? "–"}',
        '${msg.payload["outdoor temp"]}',
        '${msg.payload.list[msg.payload.list.length - 1]}',
        '${new Date(msg.payload.ts).toLocaleTimeString("de", {hour: "2-digit", minute: "2-digit"})}',
        '${msg.payload.items.map(i => `<li>${i.name}: ${(i.a + i.b) / 2}</li>`).join("")}',
        '${Object.entries(msg.payload).map(([k, v]) => `<b>${k}</b> ${v}`).join("<br>")}',
        '${String(msg.payload).replace(/^\\s*(\\d+)[/x].*$/, "$1")}',
        '${JSON.stringify(msg.payload, null, 2)}',
        '${Math.round(msg.payload / 60)} min',
        '${(() => { const h = Math.floor(msg.payload / 60); return h + " h"; })()}',
    ])('%s', source => {
        expect(templateProblem(source)).toBeNull();
    });
});

describe('code that reaches further', () => {
    it.each([
        '${fetch("//x.invalid")}',
        '${self["fe" + "tch"]("//x.invalid")}',
        '${top.location}',
        '${this.alert(1)}',
        '${new Image().src = "//x.invalid"}',
        '${setTimeout("alert(1)")}',
        '${feezal.connection.pub("a", "b")}',
        '${[]["constructor"]["constructor"]("alert(1)")()}',
        '${[].constructor.constructor("alert(1)")()}',
        '${[]["con" + "structor"]}',
        '${(k => msg[k][k])("con" + "structor")("alert(1)")()}',
        '${(({["con" + "structor"]: c}) => c)(msg)}',
        '${(({constructor: c}) => c)(msg)}',
        '${Object.getPrototypeOf(msg)}',
        '${msg.__proto__}',
        // out of the literal without any ${…}
        '`;alert(1);`',
        // escapes: in the code, in a string, in the text around it
        '${\\u0066etch("//x.invalid")}',
        '${msg["\\x63onstructor"]}',
        '<img src=x \\x6fnerror=alert(1)>',
        // hiding code from a reader that takes it for a string, a regex or a comment
        '${msg.a++/fetch("x")/1}',
        '${{}/"/+fetch(1)+"/"}',
        '${1 /* " */ + fetch(1) /* " */}',
        '${`${fetch(1)}`}',
        '${(function () { return 1; })()}',
        '${import("//x.invalid")}',
        '${msg.payload',
    ])('%s', source => {
        expect(templateProblem(source)).toBeTruthy();
    });
});
