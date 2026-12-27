import {describe, it, expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {templateProblem} from '../src/feezal-template-check.js';

const here = dirname(fileURLToPath(import.meta.url));
const shared = file => {
    const text = readFileSync(join(here, file), 'utf8');
    const part = /\/\/ ── shared part ──([\s\S]*)\/\/ ── end of the shared part ──/.exec(text);
    return part && part[1];
};

describe('the template check in the browser', () => {
    it('is the code the server runs', () => {
        const server = shared('../../server/src/ai/template-check.js');
        expect(server).toBeTruthy();
        expect(shared('../src/feezal-template-check.js')).toBe(server);
    });

    it('works', () => {
        expect(templateProblem('${msg.payload} °C')).toBeNull();
        expect(templateProblem('${fetch(1)}')).toBe('"fetch"');
    });
});
