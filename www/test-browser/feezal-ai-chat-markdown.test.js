/**
 * The AI assistant's answers are Markdown from outside: rendered, but without anything that runs (DOMPurify), and
 * with links that open in a new tab. In a real browser — DOMPurify does not support happy-dom.
 */
import {describe, it, expect, beforeEach, afterEach} from 'vitest';
import {render, html} from 'lit';
import '../src/feezal-ai-chat.js';
import {setupFeezal} from './helpers.js';

let box;
beforeEach(() => {
    setupFeezal();
    box = document.createElement('div');
    document.body.append(box);
});
afterEach(() => box.remove());

const show = text => {
    const chat = document.createElement('feezal-ai-chat');
    render(html`${chat._renderMarkdown(text)}`, box);
    return box;
};

describe('AI assistant: Markdown answers', () => {
    it('keeps the formatting', () => {
        const b = show('**bold** and `code`\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |');
        expect(b.querySelector('strong').textContent).toBe('bold');
        expect(b.querySelector('code').textContent).toBe('code');
        expect(b.querySelectorAll('li')).toHaveLength(2);
        expect(b.querySelectorAll('td')).toHaveLength(2);
    });

    it('drops scripts, event handlers and javascript: links', () => {
        const b = show('ok <img src="x" onerror="alert(1)"> <script>alert(2)</script> [x](javascript:alert(3)) <svg onload="alert(4)"></svg>');
        expect(b.textContent).toContain('ok');
        expect(b.querySelector('script, svg')).toBeNull();
        expect(b.innerHTML).not.toMatch(/onerror|onload|javascript:/);
    });

    it('shows nothing the browser would load by itself', () => {
        // a payload the model read can steer its answer; an image address would carry data out unseen
        const b = show('ok ![x](https://collect.invalid/?a=1) <img src="//collect.invalid/2">\n\n' +
            '<div style="background:url(https://collect.invalid/3)">text</div>\n\n' +
            '<video poster="https://collect.invalid/4"></video><input type="image" src="https://collect.invalid/5">');
        expect(b.textContent).toContain('ok');
        expect(b.textContent).toContain('text');
        expect(b.innerHTML).not.toContain('collect.invalid');
    });

    it('opens links in a new tab without an opener', () => {
        const a = show('[docs](https://example.com/)').querySelector('a');
        expect(a.getAttribute('href')).toBe('https://example.com/');
        expect(a.getAttribute('target')).toBe('_blank');
        expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    });
});
