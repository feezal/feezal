import {describe, it, expect} from 'vitest';

import {computeBindingOutput, lerpColor} from '../packages/@feezal/feezal-element-basic-svg/feezal-element-basic-svg.js';

// The pure mapping functions. Everything that mounts the element runs in real browsers
// (test-browser/feezal-element-basic-svg.test.js): the SVG goes through DOMPurify, which does not support happy-dom.

describe('computeBindingOutput (E51 mapping semantics)', () => {
    it('map: discrete lookup, unmatched key → revert', () => {
        const row = {map: {on: '#ffb300', off: '#334455'}};
        expect(computeBindingOutput(row, 'on')).toEqual({matched: true, out: '#ffb300'});
        expect(computeBindingOutput(row, 'off')).toEqual({matched: true, out: '#334455'});
        expect(computeBindingOutput(row, 'weird')).toEqual({matched: false, out: null});
    });

    it('range: clamped linear interpolation for numbers', () => {
        const row = {range: {in: [0, 40], out: [-45, 225]}};
        expect(computeBindingOutput(row, 0).out).toBe('-45');
        expect(computeBindingOutput(row, 20).out).toBe('90');
        expect(computeBindingOutput(row, 40).out).toBe('225');
        expect(computeBindingOutput(row, 100).out).toBe('225');   // clamped
        expect(computeBindingOutput(row, -5).out).toBe('-45');    // clamped
    });

    it('range: non-numeric payload → revert', () => {
        const row = {range: {in: [0, 40], out: [0, 1]}};
        expect(computeBindingOutput(row, 'hot')).toEqual({matched: false, out: null});
        expect(computeBindingOutput(row, '')).toEqual({matched: false, out: null});
    });

    it('range: color interpolation', () => {
        const row = {range: {in: [20, 80], out: ['#000000', '#ffffff']}};
        expect(computeBindingOutput(row, 20).out).toBe('#000000');
        expect(computeBindingOutput(row, 50).out).toBe('#808080');
        expect(computeBindingOutput(row, 80).out).toBe('#ffffff');
    });

    it('format: ${value} template', () => {
        const row = {format: '${value} °C'};
        expect(computeBindingOutput(row, '21.5').out).toBe('21.5 °C');
        expect(computeBindingOutput(row, 21.5).out).toBe('21.5 °C');
    });

    it('no mapping field → raw passthrough (objects stringified)', () => {
        expect(computeBindingOutput({}, 'red').out).toBe('red');
        expect(computeBindingOutput({}, {a: 1}).out).toBe('{"a":1}');
    });
});

describe('lerpColor', () => {
    it('interpolates #rrggbb and #rgb', () => {
        expect(lerpColor('#000000', '#ffffff', 0.5)).toBe('#808080');
        expect(lerpColor('#f00', '#00f', 0)).toBe('#ff0000');
        expect(lerpColor('#f00', '#00f', 1)).toBe('#0000ff');
    });

    it('falls back to a hard switch for non-hex colors', () => {
        expect(lerpColor('red', 'blue', 0.2)).toBe('red');
        expect(lerpColor('red', 'blue', 0.8)).toBe('blue');
    });
});
