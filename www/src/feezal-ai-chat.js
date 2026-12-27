/* global feezal */
import './feezal-editor-tokens.js';
import {LitElement, html, css} from 'lit';
import {feezalButtons} from './feezal-editor-buttons.js';
import {unsafeHTML} from 'lit/directives/unsafe-html.js';
import {marked} from 'marked';
import DOMPurify from 'dompurify';
import {buildCatalogue} from './feezal-ai-catalogue.js';
import {templateProblem} from './feezal-template-check.js';
import MATERIAL_ICONS from './material-design-icons.js';

// Open Markdown links in a new tab, safely. Registered once at module load.
DOMPurify.addHook('afterSanitizeAttributes', node => {
    if (node.tagName === 'A') {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
    }
});

/**
 * feezal-ai-chat — the AI assistant panel.
 *
 * A right-docked, resizable chat panel. The model answers with the complete
 * HTML of a view; the server checks that proposal against the element
 * catalogue (and lets the model repair it) before it arrives here. The panel
 * never shows the HTML as the answer: it validates it once more for safety,
 * presents a card that says what would change and what the check still found,
 * and applies it to the canvas through the `onApply` callback when accepted.
 *
 * Theming: all colours route through feezal CSS custom properties so the panel
 * follows the editor's light/dark theme (the app-editor propagates the dark vars
 * into this element's host — see its `:host(.dark) feezal-ai-chat` rule).
 */
const LS_CONV   = 'feezal:ai:conversation';
const LS_CONVID = 'feezal:ai:convId';
const LS_MODEL  = 'feezal:selectedModel';
const LS_AGENT  = 'feezal:ai:agentMode';

function newId() {
    return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'c' + Date.now();
}

const BLOCKED_TAGS = ['script', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'style'];

// A URL that runs code. Browsers ignore control characters inside a scheme.
const codeUrl = value => /javascript:|vbscript:|data:text\/html/i.test(value.replace(/[\u0000-\u0020]/g, ''));

/** Text without entities. A `<` is escaped first, so nothing here becomes an element. */
function decodeEntities(text) {
    const area = document.createElement('textarea');
    area.innerHTML = '\u200b' + String(text).replace(/</g, '&lt;');     // a leading line break would be dropped
    return area.value.slice(1);
}

/** Code as it is compared: without entities, and without regard to white space. */
const sameCode = code => decodeEntities(code).replace(/\s+/g, ' ').trim();

/** Does this attribute get compiled as a template? (The dialogs keep theirs in an attribute.) */
const isTemplateCode = attr => attr.name === 'template' && /\$\{|[`\\]/.test(attr.value);

function fragmentOf(htmlStr) {
    const tpl = document.createElement('template');
    tpl.innerHTML = htmlStr;
    return tpl.content;
}

/** The code a view already contains: templates and scripts, whoever wrote them. */
function codeOf(root, out = new Set()) {
    for (const el of root.querySelectorAll('*')) {
        if (el.tagName === 'TEMPLATE' || el.tagName === 'SCRIPT') out.add(sameCode(el.innerHTML));
        for (const attr of el.attributes) if (isTemplateCode(attr) || attr.value.includes('<')) out.add(sameCode(attr.value));
        if (el.tagName === 'TEMPLATE') codeOf(el.content, out);
    }
    return out;
}

// What an answer may not show: anything the browser would load by itself. The
// text of an answer can be steered by a payload or a device name the model
// read, and an image address is a way to send something out unseen.
const NO_LOADING = {
    USE_PROFILES: {html: true},
    FORBID_TAGS: ['img', 'picture', 'source', 'video', 'audio', 'track', 'image', 'input', 'form', 'button', 'style'],
    FORBID_ATTR: ['style', 'background', 'poster', 'src', 'srcset'],
};

class FeezalAiChat extends LitElement {
    static properties = {
        onApply:           {attribute: false},
        buildSourceContext:{attribute: false},
        editorMode:        {type: String},
        viewNames:         {attribute: false},
        _targetView:       {state: true},
        _messages:        {state: true},
        _input:           {state: true},
        _streaming:       {state: true},
        _streamingText:   {state: true},
        _error:           {state: true},
        _pendingApply:    {state: true},
        _applyError:      {state: true},
        _autoApply:       {state: true},
        _models:          {state: true},
        _selectedModel:   {state: true},
        _provider:        {state: true},
        _toast:           {state: true},
        _history:         {state: true},
        _historyOpen:     {state: true},
        _extraFiles:      {state: true},
        _includeView:     {state: true},
        _dragOver:        {state: true},
        _agentMode:       {state: true},
        _activity:        {state: true},
        _lastCut:         {state: true},
    };

    static styles = [feezalButtons, css`
        /* Buttons take their look from the shared sheet; here only where they sit. */
        .chip { max-width: 160px; }
        .chip.file {
            display: inline-flex; align-items: center; gap: var(--fz-ed-space-1);
            height: var(--fz-ed-control-sm); box-sizing: border-box;
            border: var(--fz-ed-border); border-radius: var(--fz-ed-radius-full);
            padding: 0 var(--fz-ed-space-0) 0 var(--fz-ed-space-2);
            font-size: var(--fz-ed-font-sm); color: var(--fz-ed-color-text);
        }
        .chip.file .material-icons { font-size: var(--fz-ed-icon-sm); opacity: .7; }

        :host {
            display: flex;
            flex-direction: column;
            height: 100%;
            background: var(--feezal-bg, #fff);
            color: var(--feezal-color, #1f2328);
            font-size: var(--fz-ed-font-md);
            box-sizing: border-box;
            border-left: 1px solid var(--feezal-border, #e4e4e7);
        }
        * { box-sizing: border-box; }
        .material-icons {
            font-family: 'Material Icons';
            font-weight: normal; font-style: normal;
            font-size: inherit; line-height: 1; letter-spacing: normal; text-transform: none;
            display: inline-block; white-space: nowrap; word-wrap: normal; direction: ltr;
            -webkit-font-feature-settings: 'liga'; font-feature-settings: 'liga';
            -webkit-font-smoothing: antialiased;
        }

        header {
            display: flex; align-items: center; gap: var(--fz-ed-space-2);
            padding: var(--fz-ed-space-2) var(--fz-ed-space-3);
            border-bottom: 1px solid var(--feezal-border, #e4e4e7);
            background: var(--feezal-bg-sub, #fafafa);
        }
        header .title {
            display: flex; align-items: center; gap: var(--fz-ed-space-2);
            font-weight: 600; font-size: var(--fz-ed-font-md); flex: 1; min-width: 0;
        }
        header .title .material-icons { font-size: var(--fz-ed-icon-md); color: var(--sl-color-primary-600, #0284c7); }
        select.model {
            max-width: 150px;
            background: var(--feezal-bg, #fff); color: var(--feezal-color, #333);
            border: 1px solid var(--feezal-border, #ccc); border-radius: var(--fz-ed-radius-sm);
            padding: var(--fz-ed-space-0) var(--fz-ed-space-1); font-size: var(--fz-ed-font-xs);
        }

        .history-list { display: flex; flex-direction: column; gap: var(--fz-ed-space-0); }
        .history-item {
            display: flex; align-items: center; gap: var(--fz-ed-space-2); padding: var(--fz-ed-space-2) var(--fz-ed-space-2);
            border-radius: var(--fz-ed-radius-md); cursor: pointer;
        }
        .history-item:hover { background: var(--feezal-btn-hover, rgba(0,0,0,0.05)); }
        .history-item.active { background: color-mix(in srgb, var(--sl-color-primary-600, #0284c7) 12%, transparent); }
        .history-item .history-title {
            flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        }
        .history-item .hbtn { opacity: 0; }
        .history-item:hover .hbtn { opacity: 0.7; }

        .stream {
            flex: 1; overflow-y: auto; padding: var(--fz-ed-space-3);
            display: flex; flex-direction: column; gap: var(--fz-ed-space-4);
        }
        .msg { display: flex; flex-direction: column; max-width: 100%; }
        .msg.user { align-items: flex-end; }
        .msg.user .bubble {
            background: var(--sl-color-primary-600, #0284c7); color: #fff;
            border-radius: var(--fz-ed-radius-lg) var(--fz-ed-radius-lg) var(--fz-ed-radius-xs) var(--fz-ed-radius-lg); padding: var(--fz-ed-space-2) var(--fz-ed-space-3);
            max-width: 85%; white-space: pre-wrap; word-break: break-word;
        }
        .msg.assistant .bubble {
            white-space: pre-wrap; word-break: break-word; line-height: 1.5;
        }
        .msg.assistant pre {
            background: var(--feezal-bg-sub, #f4f4f5); border: 1px solid var(--feezal-border, #e4e4e7);
            border-radius: var(--fz-ed-radius-md); padding: var(--fz-ed-space-2); overflow-x: auto; font-size: var(--fz-ed-font-sm);
        }
        .muted { color: var(--sl-color-neutral-600, #777); font-style: italic; }

        .dots span {
            display: inline-block; width: 5px; height: 5px; margin-right: var(--fz-ed-space-1);
            border-radius: 50%; background: var(--sl-color-neutral-600, #888);
            animation: blink 1.4s infinite both;
        }
        .dots span:nth-child(2) { animation-delay: .2s; }
        .dots span:nth-child(3) { animation-delay: .4s; }
        @keyframes blink { 0%, 80%, 100% { opacity: .2; } 40% { opacity: 1; } }

        .card {
            border: 1px solid var(--sl-color-primary-600, #0284c7);
            border-radius: var(--fz-ed-radius-lg); padding: var(--fz-ed-space-3); margin-top: var(--fz-ed-space-2);
            background: color-mix(in srgb, var(--sl-color-primary-600, #0284c7) 7%, transparent);
        }
        .card.err { border-color: var(--sl-color-danger-600, #d32f2f);
            background: color-mix(in srgb, var(--sl-color-danger-600, #d32f2f) 8%, transparent); }
        .card .card-title { font-weight: 600; margin-bottom: var(--fz-ed-space-2); display: flex; align-items: center; gap: var(--fz-ed-space-2); }
        .card .card-title .material-icons { font-size: var(--fz-ed-icon-md); }
        .card .actions { display: flex; gap: var(--fz-ed-space-2); flex-wrap: wrap; }
        .card .raw { margin-top: var(--fz-ed-space-2); }
        .card .raw pre { max-height: 180px; overflow: auto; font-size: var(--fz-ed-font-xs); margin: var(--fz-ed-space-2) 0 0;
            background: var(--feezal-bg-sub, #f4f4f5); border: 1px solid var(--feezal-border, #ddd);
            border-radius: var(--fz-ed-radius-md); padding: var(--fz-ed-space-2); }
        .card summary { cursor: pointer; color: var(--sl-color-neutral-600, #777); font-size: var(--fz-ed-font-sm); }

        .error-banner {
            margin: 0 var(--fz-ed-space-3); padding: var(--fz-ed-space-2) var(--fz-ed-space-3); border-radius: var(--fz-ed-radius-md);
            background: color-mix(in srgb, var(--sl-color-danger-600, #d32f2f) 12%, transparent);
            color: var(--sl-color-danger-700, #b91c1c); font-size: var(--fz-ed-font-sm);
        }

        .composer { border-top: 1px solid var(--feezal-border, #e4e4e7); padding: var(--fz-ed-space-2); }
        .composer.dragover { outline: 2px dashed var(--sl-color-primary-600, #0284c7); outline-offset: -4px; }
        .chips { display: flex; flex-wrap: wrap; gap: var(--fz-ed-space-1); margin-bottom: var(--fz-ed-space-2); }
        .chip.file { cursor: default; }
        .chip .chip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .target-row {
            display: flex; align-items: center; gap: var(--fz-ed-space-2); margin-bottom: var(--fz-ed-space-2);
            font-size: var(--fz-ed-font-xs); color: var(--sl-color-neutral-600, #777);
        }
        .target-row .material-icons { font-size: var(--fz-ed-icon-sm); }
        .target-select {
            flex: 1; min-width: 0; background: var(--feezal-bg, #fff); color: var(--feezal-color, #333);
            border: 1px solid var(--feezal-border, #ccc); border-radius: var(--fz-ed-radius-sm); padding: var(--fz-ed-space-0) var(--fz-ed-space-1); font-size: var(--fz-ed-font-xs);
        }
        .composer .box {
            display: flex; align-items: flex-end; gap: var(--fz-ed-space-2);
            border: 1px solid var(--feezal-border, #ccc); border-radius: var(--fz-ed-radius-lg);
            padding: var(--fz-ed-space-2) var(--fz-ed-space-2) var(--fz-ed-space-2) var(--fz-ed-space-3); background: var(--feezal-bg, #fff);
        }
        .composer textarea {
            flex: 1; border: none; outline: none; resize: none; font: inherit;
            background: transparent; color: var(--feezal-color, #333);
            min-height: 4.2em; max-height: 160px; line-height: 1.4;
        }
        .hint { color: var(--sl-color-neutral-600, #888); font-size: var(--fz-ed-font-xs); margin: var(--fz-ed-space-1) var(--fz-ed-space-0) 0; }

        .toast {
            position: absolute; bottom: 70px; left: 50%; transform: translateX(-50%);
            background: var(--sl-color-neutral-900, #18181b); color: #fff;
            padding: var(--fz-ed-space-2) var(--fz-ed-space-3); border-radius: var(--fz-ed-radius-md); font-size: var(--fz-ed-font-sm); pointer-events: none;
            box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        }
        .empty { text-align: center; color: var(--sl-color-neutral-600, #888);
            margin: auto; padding: var(--fz-ed-space-5); line-height: 1.6; }

        /* ── Activity animation (U27): shiny sweeping border + text shimmer ── */
        .composer .box.busy {
            border: 1px solid transparent;
            background:
                linear-gradient(var(--feezal-bg, #fff), var(--feezal-bg, #fff)) padding-box,
                linear-gradient(90deg,
                    var(--sl-color-primary-500, #38bdf8), #a855f7,
                    var(--sl-color-primary-500, #38bdf8), #a855f7) border-box;
            background-size: 100% 100%, 300% 100%;
            animation: feezal-ai-shine 2.2s linear infinite;
        }
        @keyframes feezal-ai-shine { to { background-position: 0 0, 300% 0; } }

        .shimmer {
            background: linear-gradient(90deg,
                var(--sl-color-neutral-500, #888) 20%,
                var(--sl-color-primary-500, #38bdf8) 50%,
                var(--sl-color-neutral-500, #888) 80%);
            background-size: 200% 100%;
            -webkit-background-clip: text; background-clip: text;
            color: transparent;
            animation: feezal-ai-shimmer 1.6s linear infinite;
        }
        @keyframes feezal-ai-shimmer { to { background-position: -200% 0; } }

        .activity { display: inline-flex; align-items: center; gap: var(--fz-ed-space-1); font-size: var(--fz-ed-font-sm); }
        .activity .material-icons { font-size: var(--fz-ed-icon-sm); }
        .narration { margin-bottom: var(--fz-ed-space-1); font-size: var(--fz-ed-font-md); opacity: 0.9; }

        /* ── Markdown (U28) — theme-agnostic via translucent surfaces ── */
        .markdown > :first-child { margin-top: 0; }
        .markdown > :last-child { margin-bottom: 0; }
        .markdown p { margin: 0 0 var(--fz-ed-space-2); }
        .markdown h1, .markdown h2, .markdown h3, .markdown h4 { margin: var(--fz-ed-space-2) 0 var(--fz-ed-space-1); font-size: var(--fz-ed-font-md); font-weight: 600; line-height: 1.3; }
        .markdown ul, .markdown ol { margin: var(--fz-ed-space-1) 0; padding-left: var(--fz-ed-space-5); }
        .markdown li { margin: var(--fz-ed-space-0) 0; }
        .markdown a { color: var(--sl-color-primary-600, #0284c7); }
        .markdown code { font-family: Consolas, 'Courier New', monospace; font-size: var(--fz-ed-font-sm); background: rgba(127,127,127,0.16); padding: 1px var(--fz-ed-space-1); border-radius: var(--fz-ed-radius-sm); }
        .markdown pre { background: rgba(127,127,127,0.10); border: 1px solid var(--feezal-border, rgba(127,127,127,0.28)); border-radius: var(--fz-ed-radius-md); padding: var(--fz-ed-space-2) var(--fz-ed-space-3); overflow-x: auto; margin: var(--fz-ed-space-2) 0; }
        .markdown pre code { background: none; padding: 0; }
        .markdown blockquote { margin: var(--fz-ed-space-2) 0; padding-left: var(--fz-ed-space-3); border-left: 3px solid var(--feezal-border, rgba(127,127,127,0.4)); color: var(--sl-color-neutral-600, #777); }
        .markdown table { border-collapse: collapse; margin: var(--fz-ed-space-2) 0; font-size: var(--fz-ed-font-sm); display: block; overflow-x: auto; }
        .markdown th, .markdown td { border: 1px solid var(--feezal-border, rgba(127,127,127,0.3)); padding: var(--fz-ed-space-1) var(--fz-ed-space-2); }
        .markdown img { max-width: 100%; }
        .markdown hr { border: none; border-top: 1px solid var(--feezal-border, rgba(127,127,127,0.3)); margin: var(--fz-ed-space-2) 0; }

        .usage { margin-top: var(--fz-ed-space-1); font-size: var(--fz-ed-font-xs); color: var(--sl-color-neutral-600, #777); }
        .notice {
            margin-top: var(--fz-ed-space-2); padding: var(--fz-ed-space-2) var(--fz-ed-space-3); border-radius: var(--fz-ed-radius-md);
            background: color-mix(in srgb, var(--sl-color-warning-600, #d97706) 14%, transparent);
            border: 1px solid color-mix(in srgb, var(--sl-color-warning-600, #d97706) 45%, transparent);
            font-size: var(--fz-ed-font-sm); line-height: 1.45;
        }
        .notice .actions { display: flex; gap: var(--fz-ed-space-2); margin-top: var(--fz-ed-space-2); }
        .card .summary { margin-bottom: var(--fz-ed-space-2); font-size: var(--fz-ed-font-sm); }
        .card ul.findings { margin: 0 0 var(--fz-ed-space-2); padding-left: var(--fz-ed-space-4); font-size: var(--fz-ed-font-sm); line-height: 1.45; }
        .card ul.findings li.error { color: var(--sl-color-danger-700, #b91c1c); }
        .card .fixed { margin-bottom: var(--fz-ed-space-2); font-size: var(--fz-ed-font-xs); color: var(--sl-color-neutral-600, #777); }

        .chip.agent { gap: var(--fz-ed-space-1); }
        .chip.agent input { margin: 0; width: 12px; height: 12px; accent-color: var(--sl-color-primary-600, #0284c7); }

        @media (prefers-reduced-motion: reduce) {
            .composer .box.busy { animation: none; }
            .shimmer { animation: none; color: var(--sl-color-primary-600, #0284c7); }
        }
    `];

    constructor() {
        super();
        this.onApply        = null;
        this.buildSourceContext = null;
        this.editorMode     = 'design';
        this.viewNames      = [];
        this._targetView    = '';
        this._messages      = [];
        this._input         = '';
        this._streaming     = false;
        this._streamingText = null;
        this._error         = null;
        this._pendingApply  = null;
        this._applyError    = null;
        this._autoApply     = false;
        this._models        = [];
        this._selectedModel = localStorage.getItem(LS_MODEL) || '';
        this._provider      = '';
        this._toast         = '';
        this._controller    = null;
        this._toastTimer    = null;
        this._history       = [];
        this._historyOpen   = false;
        this._extraFiles    = [];
        this._includeView   = true;
        this._dragOver      = false;
        this._agentMode     = localStorage.getItem(LS_AGENT) !== '0';   // default on
        this._activity      = '';
        this._lastCut       = false;
        this._sentWithView  = true;
        this._sentView      = '';       // name and HTML of the view the last request was about
        this._sentHtml      = '';
        this._conversationId = localStorage.getItem(LS_CONVID) || newId();
        localStorage.setItem(LS_CONVID, this._conversationId);
        this._restore();
    }

    connectedCallback() {
        super.connectedCallback();
        this._loadConfig();
    }

    // ── Config / models / topics ─────────────────────────────────────────────

    async _loadConfig() {
        try {
            const cfg = await (await fetch('/api/ai/config')).json();
            this._provider = cfg.provider || '';
            if (!this._selectedModel) this._selectedModel = cfg.model || '';
            await this._loadModels(cfg.model);
        } catch { /* panel still usable; errors surface on send */ }
    }

    async _loadModels(fallbackModel) {
        try {
            const res = await fetch('/api/ai/models');
            if (!res.ok) throw new Error();
            const {models} = await res.json();
            this._models = models || [];
        } catch {
            this._models = fallbackModel ? [fallbackModel] : [];
        }
        if (!this._selectedModel && this._models.length) this._selectedModel = this._models[0];
        if (this._selectedModel && !this._models.includes(this._selectedModel)) {
            this._models = [this._selectedModel, ...this._models];
        }
    }

    // ── Context ──────────────────────────────────────────────────────────────

    /**
     * The element catalogue: one entry per installed element, built from the
     * element's own descriptor — description, attributes with type, options,
     * default and help, where content goes that is not an attribute, style
     * properties, default size, discovery mapping (feezal-ai-catalogue.js).
     */
    _catalogue() {
        if (this._catalogueCache) return this._catalogueCache;
        const pkgs = (window.feezal && feezal.elements) || [];
        const tags = [...pkgs].map(p => String(p).replace(/^@[^/]+\//, ''));
        const out = buildCatalogue(tags);
        if (out.length) this._catalogueCache = out;      // elements load lazily: do not cache "none yet"
        return out;
    }

    _catalogueTagSet() {
        const pkgs = (window.feezal && feezal.elements) || [];
        return new Set([...pkgs].map(p => String(p).replace(/^@[^/]+\//, '').toLowerCase()));
    }

    _currentView() {
        return (window.feezal && feezal.view) || null;
    }

    /** Size of a view on the canvas, and whether it is a fixed size or follows the window. */
    _canvasOf(view) {
        if (!view) return null;
        const w = view.style ? view.style.width : '';
        const h = view.style ? view.style.height : '';
        const fixed = /px$/.test(w) && /px$/.test(h);
        const width = fixed ? parseFloat(w) : view.offsetWidth;
        const height = fixed ? parseFloat(h) : view.offsetHeight;
        return width && height ? {width: Math.round(width), height: Math.round(height), fixed} : null;
    }

    /** The active theme and whether it is a dark one (from its background colour). */
    _themeOf(view) {
        const site = window.feezal && feezal.site;
        if (!site) return null;
        const own = view && view.getAttribute('theme');
        const cls = own ? (own.startsWith('feezal-theme-') ? own : 'feezal-theme-' + own)
            : [...site.classList].find(c => c.startsWith('feezal-theme-'));
        const out = {name: cls ? cls.replace(/^feezal-theme-/, '') : 'default'};
        try {
            const bg = getComputedStyle(view || site).getPropertyValue('--primary-background-color').trim();
            const m = /^#([0-9a-f]{3,8})$/i.exec(bg);
            const rgb = m
                ? (m[1].length <= 4 ? [...m[1].slice(0, 3)].map(c => parseInt(c + c, 16)) : [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)))
                : (bg.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
            if (rgb.length === 3) out.dark = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) < 128;
        } catch { /* not measurable */ }
        return out;
    }

    _buildContext() {
        const common = {
            elements: this._catalogue(),
            files: this._extraFiles,
            viewIncluded: this._includeView,
            language: navigator.language || '',
            icons: MATERIAL_ICONS,        // what the bundled icon font really has
            views: (window.feezal && feezal.views ? [...feezal.views] : []).map(v => v.getAttribute('name')).filter(Boolean),
        };
        // Source mode: the active view comes from the Monaco buffer (provided by
        // the host) for the selected target view. Design mode: the live canvas.
        if (this.editorMode === 'source' && typeof this.buildSourceContext === 'function') {
            const base = this._includeView ? (this.buildSourceContext(this._targetView) || {}) : {};
            if (this.viewNames && this.viewNames.length) common.views = this.viewNames;
            return {viewHtml: this._cleanContextHtml(base.viewHtml || ''), viewName: base.viewName || this._targetView, ...common};
        }
        const current = this._currentView();
        const view = this._includeView ? current : null;
        return {
            viewHtml: this._cleanContextHtml(view ? view.innerHTML : ''),
            viewName: current ? (current.getAttribute('name') || '') : '',
            canvas: this._canvasOf(current),
            layout: current ? (current.getAttribute('child-position') || 'absolute') : 'absolute',
            theme: this._themeOf(current),
            ...common,
        };
    }

    /**
     * Strip editor-internal noise from the view HTML before sending it as
     * context, so the model never sees (and echoes) classes like `ds-selectable`
     * or `feezal-editable`. Keeps `feezal-element` and user `feezal-class-*`.
     */
    _cleanContextHtml(htmlStr) {
        if (!htmlStr) return htmlStr;
        const EDITOR = ['feezal-editable', 'feezal-selected', 'iron-selected', 'ds-selectable'];
        const tpl = document.createElement('template');
        tpl.innerHTML = htmlStr;
        tpl.content.querySelectorAll('.dragselect-rectangle').forEach(el => el.remove());
        tpl.content.querySelectorAll('[class]').forEach(el => {
            EDITOR.forEach(c => el.classList.remove(c));
            if (!el.getAttribute('class')) el.removeAttribute('class');
        });
        return [...tpl.content.childNodes]
            .map(n => (n.outerHTML !== undefined ? n.outerHTML : n.textContent)).join('');
    }

    // ── File context ─────────────────────────────────────────────────────────

    _openFilePicker() {
        const input = this.renderRoot.querySelector('#file-input');
        if (input) input.click();
    }
    async _onFilePick(e) {
        await this._addFiles(e.target.files);
        e.target.value = '';
    }
    async _addFiles(fileList) {
        const files = [...(fileList || [])];
        for (const f of files) {
            if (f.size > 200 * 1024) { this._showToast(`${f.name} too large (>200 kB)`); continue; }
            try {
                const content = await f.text();
                this._extraFiles = [...this._extraFiles, {name: f.name, content}];
            } catch { /* unreadable */ }
        }
    }
    _removeFile(idx) {
        this._extraFiles = this._extraFiles.filter((_, i) => i !== idx);
    }
    _onDragOver(e) { e.preventDefault(); this._dragOver = true; }
    _onDragLeave() { this._dragOver = false; }
    async _onDrop(e) {
        e.preventDefault();
        this._dragOver = false;
        if (e.dataTransfer && e.dataTransfer.files) await this._addFiles(e.dataTransfer.files);
    }

    /** What the last request read, as the provider counted it — or nothing before the first one. */
    _sizeHint() {
        const last = [...this._messages].reverse().find(m => m.usage);
        return last ? this._fmtTokens(last.usage.input) + ' context' : '';
    }

    _fmtTokens(n) {
        const v = Number(n) || 0;
        return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(v);
    }

    /** "12.3k in (9.8k cached) · 1.2k out · $0.021" */
    _usageText(u) {
        if (!u) return '';
        const parts = [`${this._fmtTokens(u.input)} in${u.cached ? ` (${this._fmtTokens(u.cached)} cached)` : ''}`,
            `${this._fmtTokens(u.output)} out`];
        if (typeof u.cost === 'number') parts.push('$' + (u.cost < 0.01 ? u.cost.toFixed(4) : u.cost.toFixed(2)));
        if (u.rounds > 1) parts.push(`${u.rounds} rounds`);
        return parts.join(' · ');
    }

    /** Tokens and cost of the whole conversation. */
    _totalText() {
        let cost = 0, priced = false, out = 0, n = 0;
        for (const m of this._messages) {
            if (!m.usage) continue;
            n++;
            out += m.usage.output || 0;
            if (typeof m.usage.cost === 'number') { cost += m.usage.cost; priced = true; }
        }
        if (!n) return '';
        return priced ? `conversation $${cost < 0.01 ? cost.toFixed(4) : cost.toFixed(2)}` : `conversation ${this._fmtTokens(out)} out`;
    }

    updated(changed) {
        if (changed.has('viewNames') && this.viewNames && this.viewNames.length &&
            !this.viewNames.includes(this._targetView)) {
            this._targetView = this.viewNames[0];
        }
    }

    // ── Sending / streaming ──────────────────────────────────────────────────

    async _send(override) {
        const text = (typeof override === 'string' ? override : this._input).trim();
        if (!text || this._streaming) return;
        this._error = null;
        this._pendingApply = null;
        this._applyError = null;
        this._lastCut = false;
        const before = this._messages;
        this._messages = [...this._messages, {role: 'user', content: text}];
        if (typeof override !== 'string') this._input = '';
        this._persist();
        this._streaming = true;
        this._streamingText = '';
        this._activity = '';
        this._sentWithView = this._includeView;
        const controller = this._controller = new AbortController();
        this.updateComplete.then(() => {
            this._scrollDown();
            const ta = this.renderRoot.querySelector('.composer textarea');
            if (ta) ta.style.height = '';   // shrink back to the default size
        });

        try {
            const context = this._buildContext();
            this._sentView = context.viewName;
            this._sentHtml = context.viewHtml;
            const request = await this._requestBody({
                messages: this._messages.map(m => ({role: m.role, content: m.content})),
                context,
                model: this._selectedModel || undefined,
                agent: this._agentMode,
            });
            const res = await fetch('/api/ai/chat', {method: 'POST', ...request, signal: controller.signal});
            if (!res.ok || !res.body) {
                const e = await res.json().catch(() => ({error: 'HTTP ' + res.status}));
                throw new Error(e.error || ('HTTP ' + res.status));
            }
            const done = await this._readStream(res.body);
            if (controller !== this._controller) return;           // another conversation was opened
            // The server's text is the answer as it stands after its check: a
            // proposal that was repaired replaces the one that streamed by.
            const content = typeof done.content === 'string' ? done.content : (this._streamingText || '');
            this._streamingText = null;
            this._streaming = false;
            this._activity = '';
            if (!content.trim() && !done.notice) {
                throw new Error('The assistant returned an empty response. Try again.');
            }
            const message = {role: 'assistant', content: content || '…'};
            if (done.usage) message.usage = done.usage;
            if (done.notice) message.notice = done.notice;
            if (done.stop && done.stop !== 'end') message.stop = done.stop;
            this._messages = [...this._messages, message];
            this._lastCut = done.stop === 'max_tokens';
            this._persist();
            this._afterAssistant(content, done);
        } catch (err) {
            if (controller !== this._controller) return;
            this._streaming = false;
            this._activity = '';
            const aborted = controller.signal.aborted;
            if (aborted && this._streamingText) {
                this._messages = [...this._messages,
                    {role: 'assistant', content: this._streamingText + ' *[stopped]*'}];
                this._persist();
            } else {
                // Nothing was answered: take the message back out of the
                // conversation and hand the text back, so that sending again
                // does not leave the same request in the history twice.
                this._messages = before;
                this._persist();
                if (typeof override !== 'string') this._input = text;
                if (!aborted) this._error = err.message;
            }
            this._streamingText = null;
        }
        this.updateComplete.then(() => this._scrollDown());
    }

    /**
     * The request body, gzipped where the browser can. The element catalogue
     * makes a request close to a megabyte, and a reverse proxy in front of
     * feezal often refuses more than that (nginx: 1 MB by default). Compressed
     * it is about a tenth; the server inflates it like any gzipped body.
     */
    async _requestBody(payload) {
        const json = JSON.stringify(payload);
        const plain = {headers: {'Content-Type': 'application/json'}, body: json};
        if (typeof CompressionStream !== 'function' || json.length < 16384) return plain;
        try {
            const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
            const body = await new Response(stream).arrayBuffer();
            return {headers: {'Content-Type': 'application/json', 'Content-Encoding': 'gzip'}, body};
        } catch {
            return plain;
        }
    }

    /** After a cut answer: ask for the complete block again. */
    _continue() {
        this._send('Your answer was cut off at the output limit. Send the complete answer again from the beginning, more compact.');
    }

    _stop() {
        if (this._controller) this._controller.abort();
    }

    /** Read the answer stream; resolves to the data of the final `done` event. */
    async _readStream(body) {
        const reader = body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        let streamErr = null;
        let done = null;
        for (;;) {
            const {value, done: end} = await reader.read();
            if (end) break;
            buf += decoder.decode(value, {stream: true});
            let idx;
            let stop = false;
            while ((idx = buf.indexOf('\n\n')) >= 0) {
                const frame = buf.slice(0, idx);
                buf = buf.slice(idx + 2);
                const {event, obj} = this._parseFrame(frame);
                if (!obj) continue;
                if (event === 'token') {
                    if ((obj.token || '').trim()) this._activity = '';   // text is arriving
                    this._streamingText = (this._streamingText || '') + (obj.token || '');
                    this._scrollDown();
                } else if (event === 'tool') {
                    this._activity = this._toolLabel(obj);
                } else if (event === 'thinking') {
                    this._activity = 'thinking…';
                } else if (event === 'revise') {
                    // The check found something: the proposal that streamed by is
                    // withdrawn, the model is repairing it.
                    this._streamingText = this._displayText(this._streamingText || '');
                    const n = (obj.errors || 0) + (obj.warnings || 0);
                    this._activity = `checking the proposal: ${n} finding${n === 1 ? '' : 's'}, repairing…`;
                } else if (event === 'error') {
                    streamErr = obj.error || 'stream error'; stop = true; break;
                } else if (event === 'done') {
                    done = obj; stop = true; break;
                }
            }
            if (stop) break;
        }
        try { await reader.cancel(); } catch { /* ignore */ }
        if (streamErr) throw new Error(streamErr);
        // Without the server's last word the answer may be half of one.
        if (!done) throw new Error('The connection was lost before the answer was complete. Try again.');
        return done;
    }

    _parseFrame(frame) {
        let event = 'message';
        let data = '';
        for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) data += line.slice(5).trim();
        }
        if (!data) return {event, obj: null};
        try { return {event, obj: JSON.parse(data)}; } catch { return {event, obj: null}; }
    }

    // ── Proposal handling ────────────────────────────────────────────────────

    /**
     * Turn an answer into a proposal card. `done` is the server's verdict:
     * `proposal` (checked, may carry warnings), `blocked` (the check still
     * finds errors after its repair rounds) or neither (an answer in prose, a
     * cut answer, a refusal).
     */
    _afterAssistant(content, done = {}) {
        if (done.stop && done.stop !== 'end') return;          // cut or refused: never a proposal
        const offer = done.proposal || done.blocked || null;
        let proposed = offer ? offer.html : this._extractHtml(content);
        if (proposed === null || proposed === undefined) return;   // an answer, not an edit
        // New-view directive: `<!-- @new-view: Name -->` at the top of the block
        // targets a brand-new view instead of replacing the current one.
        let newView = offer ? (offer.newView || null) : null;
        const nv = proposed.match(/^\s*<!--\s*@new-view:\s*(.+?)\s*-->\s*/i);
        if (nv) { newView = nv[1].trim(); proposed = proposed.slice(nv[0].length); }
        // Auto-correct the common hallucination: a right-name/wrong-category tag
        // (e.g. <feezal-element-switch> → <feezal-element-material-switch>) so it
        // doesn't dead-end at validation. Only rewrites when the element *name*
        // uniquely matches a real catalogue tag.
        const {html: fixed, fixes} = this._correctTags(proposed);
        if (fixes.length) {
            proposed = fixed;
            this._showToast(`Fixed ${fixes.length} element tag${fixes.length > 1 ? 's' : ''} (${fixes[0][0]} → ${fixes[0][1].replace('feezal-element-', '')})`);
        }
        const findings = Array.isArray(done.findings) ? done.findings : [];
        const pending = {html: proposed, newView, target: this._sentView, findings, fixes: done.fixes || [], summary: offer && offer.summary || null};
        const v = this._validate(proposed);
        if (!v.ok) { this._applyError = v.reason; this._pendingApply = pending; return; }
        if (done.blocked) {
            this._applyError = 'The check still finds problems the assistant could not repair:';
            this._pendingApply = pending;
            return;
        }
        // A view the model was not shown must not be replaced by its answer.
        if (!newView && !this._sentWithView) {
            this._applyError = 'The assistant was not shown this view ("view" was switched off), so its answer cannot replace it. ' +
                'Switch "view" on and ask again, or ask for a new view.';
            this._pendingApply = pending;
            return;
        }
        // "Always accept" covers clean proposals only; one with findings,
        // or one the server did not check, is shown.
        if (this._autoApply && offer && !findings.length) this._doApply(pending);
        else this._pendingApply = pending;
    }

    /**
     * Rewrite unknown `feezal-element-*` tags to a real catalogue tag when the
     * element *name* (last hyphen segment) matches exactly — fixing hallucinated
     * or category-dropped tags like `feezal-element-switch`. Prefers the
     * `material` family when several categories share the name. Returns the
     * (possibly) rewritten HTML plus the list of [from, to] fixes applied.
     */
    _correctTags(htmlStr) {
        const known = this._catalogueTagSet();
        if (!known.size) return {html: htmlStr, fixes: []};
        const elements = this._catalogue();
        const fixes = [];
        const seen = {};
        const html = htmlStr.replace(/<\/?\s*(feezal-element-[a-z0-9-]+)/gi, (m, tag) => {
            const lower = tag.toLowerCase();
            if (known.has(lower)) return m;
            const repl = (lower in seen) ? seen[lower] : (seen[lower] = this._bestTagMatch(lower, elements));
            if (!repl || repl === lower) return m;
            if (!fixes.some(f => f[0] === lower)) fixes.push([lower, repl]);
            return m.replace(tag, repl);
        });
        return {html, fixes};
    }

    _bestTagMatch(unknownTag, elements) {
        const CAT_PREF = ['material', 'basic', 'paper', 'layout'];
        const uLast = unknownTag.replace(/^feezal-element-/, '').split('-').pop();
        let best = null, bestScore = -1;
        for (const e of elements) {
            const tag = String(e.tag || '').toLowerCase();
            const parts = tag.replace(/^feezal-element-/, '').split('-');
            if (parts[parts.length - 1] !== uLast) continue;   // element name must match
            const idx = CAT_PREF.indexOf(parts.length > 1 ? parts[0] : '');
            const score = idx >= 0 ? (10 - idx) : 0;
            if (score > bestScore) { bestScore = score; best = tag; }
        }
        return best;
    }

    /** Extract the proposed view HTML from the first fenced block, or null. */
    _extractHtml(text) {
        const m = text.match(/```html\s*\n?([\s\S]*?)```/i) ||
                  text.match(/```\s*\n?([\s\S]*?)```/);
        if (!m) return null;
        const code = m[1].replace(/\s+$/, '');
        // Only treat a generic (unlabelled) fence as a view edit if it actually
        // contains feezal elements — otherwise it's just an example/answer.
        if (!/```html/i.test(m[0]) && !/<feezal-element/i.test(code)) return null;
        return code;
    }

    /**
     * Client-side safety validation — never trust model output. Works on the
     * DOM the browser makes of it. Code the view already had when it was sent
     * (`_sentHtml`) is the user's own and may stay as it is; any other has to
     * pass.
     */
    _validate(htmlStr) {
        // Only the server can fill in a password it kept from the model.
        if (/FEEZAL_SECRET_[0-9a-f]{16}/.test(htmlStr)) return {ok: false, reason: 'a password or key is in a place where it does not belong'};
        const own = codeOf(fragmentOf(this._sentHtml || ''));
        const reason = this._unsafe(fragmentOf(htmlStr), own, this._catalogueTagSet(), false);
        return reason ? {ok: false, reason} : {ok: true};
    }

    /** The first reason not to accept a fragment, or null. */
    _unsafe(root, own, catalogue, markupOnly) {
        for (const el of root.children) {
            const tag = el.tagName.toLowerCase();
            const isTemplate = tag === 'template';
            if ((isTemplate || (tag === 'script' && el.getAttribute('type') === 'text/feezal')) && own.has(sameCode(el.innerHTML))) continue;
            if (BLOCKED_TAGS.includes(tag)) return `output contains <${tag}>`;
            if (tag.includes('-') && !markupOnly) {
                if (!tag.startsWith('feezal-element-')) return `unknown custom element <${tag}>`;
                if (catalogue.size && !catalogue.has(tag)) return `unknown element <${tag}>`;
            }
            for (const attr of el.attributes) {
                const n = attr.name.toLowerCase();
                if (n.startsWith('on')) return `event-handler attribute "${n}"`;
                if (codeUrl(attr.value)) return `javascript: URL in "${n}"`;
                if (own.has(sameCode(attr.value))) continue;
                const problem = isTemplateCode(attr) && templateProblem(decodeEntities(attr.value));
                if (problem) return `template code: ${problem}`;
                // Some elements render an attribute as HTML.
                const inside = attr.value.includes('<') && this._unsafe(fragmentOf(attr.value), own, catalogue, true);
                if (inside) return `${inside} (in "${n}")`;
            }
            if (isTemplate) {
                const problem = templateProblem(decodeEntities(el.innerHTML));
                if (problem) return `template code: ${problem}`;
            }
            // Template children are inert in the DOM but become markup in the viewer: look inside them too.
            const below = this._unsafe(isTemplate ? el.content : el, own, catalogue, markupOnly || isTemplate);
            if (below) return below;
        }
        return null;
    }

    /**
     * Hand a proposal to the editor. It goes to the view it was made for —
     * the user may have opened another one while the answer was written.
     */
    _doApply(p) {
        const problem = typeof this.onApply === 'function' ? this.onApply(p.html, p.target || '', p.newView || null) : null;
        if (typeof problem === 'string' && problem) {
            this._applyError = problem;
            this._pendingApply = p;
            return;
        }
        this._pendingApply = null;
        this._applyError = null;
        this._showToast(p.newView ? `New view "${p.newView}" created` : 'View updated');
    }

    _accept() { if (this._pendingApply) this._doApply(this._pendingApply); }
    _discard() { this._pendingApply = null; this._applyError = null; }
    _alwaysAccept() {
        this._autoApply = true;
        this._accept();
    }

    _showToast(msg) {
        this._toast = msg;
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => { this._toast = ''; }, 2200);
    }

    // ── Persistence (Phase 1: localStorage) ──────────────────────────────────

    _persist() {
        try { localStorage.setItem(LS_CONV, JSON.stringify(this._messages)); } catch { /* quota */ }
        this._saveServer();
    }
    _restore() {
        try {
            const raw = localStorage.getItem(LS_CONV);
            if (raw) this._messages = JSON.parse(raw) || [];
        } catch { this._messages = []; }
    }
    /** Persist to the server so the conversation appears in the history timeline. */
    _saveServer() {
        if (!this._messages.length) return;
        const firstUser = this._messages.find(m => m.role === 'user');
        const title = (firstUser ? firstUser.content : '').slice(0, 80);
        fetch('/api/ai/conversations/' + encodeURIComponent(this._conversationId), {
            method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({title, messages: this._messages}),
        }).catch(() => { /* offline / no dataDir — localStorage still holds it */ });
    }

    /** Give up a running answer: it belongs to the conversation that is being left. */
    _leaveConversation() {
        const running = this._controller;
        this._controller = null;
        if (running) running.abort();
        this._streaming = false;
        this._streamingText = null;
        this._activity = '';
        this._pendingApply = null;
        this._applyError = null;
        this._error = null;
        this._autoApply = false;            // "Always accept" is a promise about this conversation
        this._historyOpen = false;
    }

    _newConversation() {
        this._leaveConversation();
        this._conversationId = newId();
        localStorage.setItem(LS_CONVID, this._conversationId);
        this._messages = [];
        try { localStorage.setItem(LS_CONV, '[]'); } catch { /* quota */ }
    }

    async _toggleHistory() {
        this._historyOpen = !this._historyOpen;
        if (this._historyOpen) await this._loadHistory();
    }
    async _loadHistory() {
        try {
            const {conversations} = await (await fetch('/api/ai/conversations')).json();
            this._history = conversations || [];
        } catch { this._history = []; }
    }
    async _loadConversation(id) {
        try {
            const c = await (await fetch('/api/ai/conversations/' + encodeURIComponent(id))).json();
            if (!c.id) return;
            this._leaveConversation();
            this._conversationId = c.id;
            localStorage.setItem(LS_CONVID, c.id);
            this._messages = c.messages || [];
            try { localStorage.setItem(LS_CONV, JSON.stringify(this._messages)); } catch { /* quota */ }
            this.updateComplete.then(() => this._scrollDown());
        } catch { /* ignore */ }
    }
    async _deleteConversation(id, e) {
        e.stopPropagation();
        try { await fetch('/api/ai/conversations/' + encodeURIComponent(id), {method: 'DELETE'}); } catch { /* ignore */ }
        if (id === this._conversationId) this._newConversation();
        await this._loadHistory();
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    _onModelChange(e) {
        this._selectedModel = e.target.value;
        localStorage.setItem(LS_MODEL, this._selectedModel);
    }
    _onInput(e) { this._input = e.target.value; this._autoGrow(e.target); }

    _autoGrow(ta) {
        if (!ta) return;
        ta.style.height = 'auto';
        ta.style.height = Math.min(ta.scrollHeight, 160) + 'px';
    }

    _toggleAgent() {
        this._agentMode = !this._agentMode;
        localStorage.setItem(LS_AGENT, this._agentMode ? '1' : '0');
    }

    /** Human label for a tool-activity SSE event (U26 agent mode). */
    _toolLabel(obj) {
        const names = {
            search_topics:     'searching topics',
            get_topic_payload: 'reading payload',
            search_discovery:  'searching devices',
            search_elements:   'searching elements',
            get_element:       'reading element',
        };
        const base = names[obj && obj.name] || ('running ' + ((obj && obj.name) || 'tool'));
        const arg = obj && obj.args && (obj.args.query || obj.args.topic || String(obj.args.tag || '').replace(/^feezal-element-/, ''));
        return arg ? `${base}: ${arg}` : base + '…';
    }
    _onKeydown(e) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this._send(); }
    }
    _scrollDown() {
        const el = this.renderRoot && this.renderRoot.querySelector('.stream');
        if (el) el.scrollTop = el.scrollHeight;
    }
    /** Strip the proposed-view html fence from a message for display. */
    _displayText(content) {
        return content
            .replace(/```html\s*\n?[\s\S]*?```/gi, '')
            .replace(/```\s*\n?[\s\S]*?```/g, m => (/<feezal-element/i.test(m) ? '' : m))
            .replace(/```html[\s\S]*$/i, '')          // a block still being written
            .trim();
    }

    /** Streaming bubble: the running findings narration plus the current tool activity. */
    _streamBubble() {
        const narration = this._streamingText ? this._displayText(this._streamingText) : '';
        return html`
            ${narration ? html`<div class="narration markdown">${this._renderMarkdown(narration)}</div>` : ''}
            ${this._activity
                ? html`<div class="activity shimmer"><span class="material-icons">bolt</span>${this._activity}</div>`
                : (narration ? '' : html`<span class="dots"><span></span><span></span><span></span></span>`)}
        `;
    }

    // ── Render ───────────────────────────────────────────────────────────────

    render() {
        return html`
            <header>
                <div class="title"><span class="material-icons">android</span> Assistant</div>
                <select class="model" @change="${this._onModelChange}" title="Model">
                    ${this._models.length
                        ? this._models.map(m => html`<option value="${m}" ?selected="${m === this._selectedModel}">${m}</option>`)
                        : html`<option>${this._selectedModel || 'no models'}</option>`}
                </select>
                <button class="fz-btn icon small hbtn ${this._historyOpen ? 'on active' : ''}" title="History" @click="${this._toggleHistory}">
                    <span class="material-icons">history</span>
                </button>
                <button class="fz-btn icon small hbtn" title="New conversation" @click="${this._newConversation}">
                    <span class="material-icons">add</span>
                </button>
            </header>

            <div class="stream">
                ${this._historyOpen ? this._renderHistory() : html`
                ${this._messages.length === 0 && !this._streaming ? html`
                    <div class="empty">
                        Ask me to change the current view —<br>
                        e.g. "a view for the living room with its lights and the temperature".
                    </div>` : ''}

                ${this._messages.map(m => this._renderMessage(m))}

                ${this._streaming ? html`
                    <div class="msg assistant">
                        <div class="bubble">${this._streamBubble()}</div>
                    </div>` : ''}

                ${this._renderProposal()}
                `}
            </div>

            ${this._error ? html`<div class="error-banner">${this._error}</div>` : ''}
            ${this._toast ? html`<div class="toast">${this._toast}</div>` : ''}

            <div class="composer ${this._dragOver ? 'dragover' : ''}"
                @dragover="${this._onDragOver}" @dragleave="${this._onDragLeave}" @drop="${this._onDrop}">
                ${this.editorMode === 'source' && this.viewNames && this.viewNames.length ? html`
                    <div class="target-row">
                        <span class="material-icons">layers</span>
                        <span>Working on view:</span>
                        <select class="target-select" @change="${e => { this._targetView = e.target.value; }}">
                            ${this.viewNames.map(n => html`<option value="${n}" ?selected="${n === this._targetView}">${n}</option>`)}
                        </select>
                    </div>` : ''}
                <div class="chips">
                    <button class="fz-btn small pill chip ${this._includeView ? 'on' : ''}" title="Include the current view in context"
                        @click="${() => { this._includeView = !this._includeView; }}">
                        <span class="material-icons">dashboard</span> view
                    </button>
                    ${this._extraFiles.map((f, i) => html`
                        <span class="chip file" title="${f.name}">
                            <span class="material-icons">description</span>
                            <span class="chip-name">${f.name}</span>
                            <button class="fz-btn icon small chip-x" title="Remove" @click="${() => this._removeFile(i)}"><span class="material-icons">close</span></button>
                        </span>`)}
                    <button class="fz-btn small pill chip agent ${this._agentMode ? 'on' : ''}"
                        title="Agent mode — let the assistant search topics, peek payloads and look up discovered devices"
                        @click="${this._toggleAgent}">
                        <input type="checkbox" .checked="${this._agentMode}" tabindex="-1"
                            @click="${e => e.preventDefault()}">
                        agent
                    </button>
                    <button class="fz-btn icon small chip add" title="Add files to context" @click="${this._openFilePicker}"><span class="material-icons">add</span></button>
                    <input id="file-input" type="file" multiple hidden @change="${this._onFilePick}">
                </div>
                <div class="box ${this._streaming ? 'busy' : ''}">
                    <textarea rows="3" placeholder="${this._dragOver ? 'Drop files to add to context…' : 'Describe a change…'}"
                        .value="${this._input}"
                        @input="${this._onInput}"
                        @keydown="${this._onKeydown}"
                        ?disabled="${this._streaming}"></textarea>
                    ${this._streaming
                        ? html`<button class="fz-btn icon primary pill send" title="Stop" @click="${this._stop}"><span class="material-icons">stop</span></button>`
                        : html`<button class="fz-btn icon primary pill send" title="Send" ?disabled="${!this._input.trim()}" @click="${this._send}"><span class="material-icons">arrow_upward</span></button>`}
                </div>
                <div class="hint">Enter to send · Shift+Enter for newline${this._sizeHint() ? ' · ' + this._sizeHint() : ''}${this._totalText() ? ' · ' + this._totalText() : ''}${this._agentMode ? ' · agent on' : ''}${this._autoApply ? ' · auto-apply on' : ''}</div>
            </div>
        `;
    }

    _renderMessage(m) {
        if (m.role === 'user') {
            // User text stays verbatim (may contain topics/JSON/code the user typed).
            return html`<div class="msg user"><div class="bubble">${m.content}</div></div>`;
        }
        const text = this._displayText(m.content);
        const last = m === this._messages[this._messages.length - 1];
        return html`<div class="msg assistant"><div class="bubble markdown">${
            text ? this._renderMarkdown(text) : html`<span class="muted">(proposed a change)</span>`
        }</div>
        ${m.notice ? html`<div class="notice">${m.notice}
            ${m.stop === 'max_tokens' && last && !this._streaming ? html`<div class="actions">
                <button class="fz-btn small btn" @click="${this._continue}">Ask again, more compact</button></div>` : ''}
        </div>` : ''}
        ${m.usage ? html`<div class="usage" title="Tokens the model read and wrote for this answer; the price is an estimate from list prices">${this._usageText(m.usage)}</div>` : ''}
        </div>`;
    }

    /** Render untrusted assistant Markdown as sanitized HTML (U28). */
    _renderMarkdown(text) {
        const rawHtml = marked.parse(String(text || ''), {gfm: true, breaks: true});
        const clean = DOMPurify.sanitize(rawHtml, NO_LOADING);
        return unsafeHTML(clean);
    }

    _renderHistory() {
        return html`
            <div class="history-list">
                ${this._history.length === 0
                    ? html`<div class="empty">No saved conversations yet.</div>`
                    : this._history.map(c => html`
                        <div class="history-item ${c.id === this._conversationId ? 'active' : ''}"
                            @click="${() => this._loadConversation(c.id)}">
                            <span class="material-icons" style="font-size:16px;opacity:.55">chat_bubble_outline</span>
                            <span class="history-title">${c.title || '(untitled)'}</span>
                            <button class="fz-btn icon small hbtn" title="Delete" @click="${e => this._deleteConversation(c.id, e)}">
                                <span class="material-icons">delete</span>
                            </button>
                        </div>`)}
            </div>`;
    }

    /** "adds 4, removes 1, keeps 6" — what accepting would do to the view. */
    _summaryText(p) {
        const sum = p.summary;
        if (!sum) return '';
        if (p.newView) return `${sum.after} element${sum.after === 1 ? '' : 's'} on a new view.`;
        const parts = [];
        if (sum.added) parts.push(`${sum.added} new or changed`);
        if (sum.removed) parts.push(`${sum.removed} removed or changed`);
        parts.push(`${sum.kept} unchanged`);
        return parts.join(' · ');
    }

    _renderFindings(p) {
        const findings = (p && p.findings) || [];
        const fixes = (p && p.fixes) || [];
        return html`
            ${findings.length ? html`<ul class="findings">${findings.map(f =>
                html`<li class="${f.level === 'error' ? 'error' : 'warn'}">${f.message}</li>`)}</ul>` : ''}
            ${fixes.length ? html`<div class="fixed">Corrected automatically: ${fixes.join(' ')}</div>` : ''}`;
    }

    _renderProposal() {
        if (this._applyError) {
            return html`
                <div class="card err">
                    <div class="card-title"><span class="material-icons">error</span> Can't apply</div>
                    <div class="summary">${this._applyError}</div>
                    ${this._renderFindings(this._pendingApply)}
                    <div class="actions">
                        <button class="fz-btn small btn" @click="${this._discard}">Dismiss</button>
                    </div>
                    ${this._pendingApply ? html`
                        <details class="raw"><summary>View as HTML</summary>
                            <pre>${this._pendingApply.html}</pre>
                        </details>` : ''}
                </div>`;
        }
        const p = this._pendingApply;
        if (!p) return '';
        const noted = (p.findings || []).length > 0;
        return html`
            <div class="card">
                <div class="card-title"><span class="material-icons">${p.newView ? 'add_box' : 'auto_fix_high'}</span> ${p.newView ? `Create new view “${p.newView}”?` : (p.target ? `Change the view “${p.target}”?` : 'Change the current view?')}</div>
                ${this._summaryText(p) ? html`<div class="summary">${this._summaryText(p)}</div>` : ''}
                ${noted ? html`<div class="summary">The check found things to look at:</div>` : ''}
                ${this._renderFindings(p)}
                <div class="actions">
                    <button class="fz-btn small primary btn" @click="${this._accept}">Accept</button>
                    <button class="fz-btn small btn" @click="${this._discard}">Discard</button>
                    <button class="fz-btn small btn" @click="${this._alwaysAccept}" title="Apply this and future changes automatically this session. A proposal the check has remarks on is still shown first.">Always accept</button>
                </div>
                <details class="raw"><summary>View as HTML</summary>
                    <pre>${p.html}</pre>
                </details>
            </div>`;
    }

    /** The catalogue as the assistant gets it — also for tools and tests outside the panel. */
    static catalogue() {
        const pkgs = (window.feezal && feezal.elements) || [];
        return buildCatalogue([...pkgs].map(p => String(p).replace(/^@[^/]+\//, '')));
    }
}

window.customElements.define('feezal-ai-chat', FeezalAiChat);
export {FeezalAiChat};
