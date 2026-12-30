// The labels above the refuse bins that are due soon: "tomorrow", "today", a ring with the days left. They are HTML over
// the picture, not a part of it: always turned to the viewer, sharp on a screen drawn at a low resolution, in the theme's
// colours, and buttons for the keyboard and a screen reader. Placed again with every frame, so they follow the camera;
// labels that would cover each other are gathered to one (collection.js).
import {Vector3} from 'three';
import {KIND} from '../format.js';
import {gather, hasLabel, ringShare, daysText} from '../collection.js';

const FONT = [14, 20]; // px: the least and the largest size, whatever the distance
const FONT_M = 0.3; // m: how large the text would stand in the house
const LIFT = 10; // px above the lid
const SVG = 'http://www.w3.org/2000/svg';

/** An SVG ring with the days in it. */
function ring(days) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 40 40');
    const round = (cls, share) => {
        const c = document.createElementNS(SVG, 'circle');
        for (const [k, v] of Object.entries({class: cls, cx: 20, cy: 20, r: 16.5, pathLength: 100, 'stroke-dasharray': `${share * 100} 100`, transform: 'rotate(-90 20 20)'})) c.setAttribute(k, v);
        return c;
    };
    const text = document.createElementNS(SVG, 'text');
    text.setAttribute('x', 20);
    text.setAttribute('y', 20);
    text.textContent = days;
    svg.append(round('track', 1), round('left', ringShare(days)), text);
    return svg;
}

export class Labels {
    /** @param {import('./house-view.js').HouseView} view */
    constructor(view) {
        this.view = view;
        this.box = null; // made with the first label: a house without one has nothing over its picture
        this.shown = []; // what gather() laid out last
        this._buttons = new Map(); // key → button
    }

    /** Put the labels where their bins are in the picture now. */
    place() {
        const items = this.view.stateLayer?.bins.labels || [];
        if (!items.length && !this.box) return;
        const {view} = this;
        const w = view.container.clientWidth, h = view.container.clientHeight;
        const overview = view.state === 'house';
        const v = new Vector3(), up = new Vector3(), points = [];
        let scale = 0; // px a metre at the nearest bin
        for (const it of items) {
            const s = view.info.storeys[view.stateLayer._storeyOf(it.level)];
            const {furniture, outdoor} = view.opts;
            if (!hasLabel(it, {overview}) || !s || s.opacity < 0.5 || !furniture || (it.kind === KIND.outdoor && !outdoor)) continue;
            v.set(it.at[0], it.at[1] + s.offset, it.at[2]);
            up.copy(v).setY(v.y + 1).project(view.camera);
            v.project(view.camera);
            if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue; // not in the picture
            const x = ((v.x + 1) / 2) * w, y = ((1 - v.y) / 2) * h;
            scale = Math.max(scale, Math.hypot(((up.x - v.x) / 2) * w, ((up.y - v.y) / 2) * h));
            points.push({...it, x, y: y - LIFT});
        }
        const font = Math.round(Math.max(FONT[0], Math.min(FONT[1], scale * FONT_M)));
        this.shown = gather(points, {font});
        this._draw(this.shown, font, w);
    }

    _draw(labels, font, width) {
        if (!this.box) {
            if (!labels.length) return;
            this.box = document.createElement('div');
            this.box.className = 'due-labels';
            this.view.container.append(this.box);
        }
        this.box.style.fontSize = `${font}px`;
        const keep = new Set();
        for (const l of labels) {
            const key = l.items.map(i => i.id).join();
            keep.add(key);
            let b = this._buttons.get(key);
            if (!b) {
                b = document.createElement('button');
                b.type = 'button';
                b.setAttribute('part', 'due');
                b.addEventListener('click', () => this.view.onState({type: 'label', pieces: b.pieces}));
                this.box.append(b);
                this._buttons.set(key, b);
            }
            b.pieces = l.items.map(i => i.id);
            const text = JSON.stringify([l.rows, l.items.map(i => i.name)]);
            if (b.dataset.rows !== text) {
                b.dataset.rows = text;
                this._write(b, l);
            }
            // within the picture as far as its size is known
            const x = l.w < width ? Math.max(l.w / 2 + 2, Math.min(width - l.w / 2 - 2, l.x)) : l.x;
            b.style.transform = `translate(${x.toFixed(1)}px, ${Math.max(l.h + 2, l.y).toFixed(1)}px) translate(-50%, -100%)`;
        }
        for (const [key, b] of this._buttons) {
            if (keep.has(key)) continue;
            b.remove();
            this._buttons.delete(key);
        }
    }

    _write(b, {rows, items}) {
        const bare = rows.length === 1 && rows[0].ring && !rows[0].text;
        b.className = ['due', bare ? 'bare' : '', rows[0].days <= 1 ? 'soon' : ''].filter(Boolean).join(' ');
        b.setAttribute('aria-label', rows.map(r => `${[...new Set(items.filter(i => i.days === r.days).map(i => i.name))].join(' + ')}: ${daysText(r.days)}`).join('; '));
        b.replaceChildren(...rows.map(r => {
            const row = document.createElement('span');
            if (r.ring) row.append(ring(r.days));
            if (r.text) row.append(r.text);
            return row;
        }));
    }

    dispose() {
        this.box?.remove();
        this.box = null;
        this._buttons.clear();
        this.shown = [];
    }
}
