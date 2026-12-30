// Refuse bins in the 3D house: how full a bin is drawn says how near its collection is. The body is opaque, so the
// filling is painted on it: below the level the shader draws the bin's own colour brighter, up to a bright edge — it looks
// as if the content shone through. That costs a material and no geometry, and the vertices of the file stay as they are.
//
// On the eve of the collection the bin glows, on the day its lid opens once in a while, and when the date has passed the
// level runs down once. Bags have neither level nor lid: they are there from 24 hours before the collection until its day
// ends. A bin nothing is known of has the material of its look, like one without a device.
//
// Nothing here asks for steady frames: a change of a state is one frame, the short movements end by themselves.
import {Color, Mesh, MeshBasicMaterial, PlaneGeometry, AdditiveBlending, Matrix4, Vector4} from 'three';
import {KIND} from '../format.js';
import {partOf} from './parts.js';
import {motionOf, drawnState} from './motion.js';
import {isBags, hasLabel} from '../collection.js';

const EMPTY_MS = 1600; // the level runs down once the bin has been collected …
const REFILL_MS = 700; // … and rises to where the next collection has it
const FADE_MS = 900; // bags are put out, or are gone
const LID_EVERY_MS = 20000; // on the day of the collection
const LID_FIRST_MS = 3000;
const LID_MS = 900; // one way
const LID_HOLD_MS = 700;
const LID_OPEN = 0.8; // how far, of its whole turn
export const FAINT = 0.28; // bags that are not out, in the editor

const ease = t => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** The box that fills: the bin's body as the file has it, else the whole piece (one bound by hand). */
function bodyOf(piece) {
    const {position, size} = piece.waste?.level || {};
    if (position?.every(Number.isFinite) && size?.[1] > 0) return {bottom: position[1], height: size[1]};
    return {bottom: piece.position?.[1] || 0, height: piece.size?.[1] || 1};
}

/** The place of a label: above the lid as the file has it, else above the piece. */
function topOf(piece) {
    if (piece.waste?.top?.every(Number.isFinite)) return piece.waste.top;
    const [x, y, z] = piece.position || [0, 0, 0];
    return [x, y + (piece.size?.[1] || 0), z];
}

/**
 * Give a material (a copy of the look's) a level and a glow. `plain`: the look's one colour where it does not show the
 * file's (clay): it stays what the bin is painted with, only the filling has the bin's own.
 */
function paintLevel(material, u, plain) {
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, u);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying float vFzHeight;\nuniform vec4 fzUp;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFzHeight = dot(fzUp, vec4(position, 1.0));');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying float vFzHeight;\nuniform float fzLevel, fzGlow;\nuniform vec3 fzPlain, fzGlowColor;')
            .replace('#include <color_fragment>', `#include <color_fragment>
                vec3 fzOwn = diffuseColor.rgb;
                ${plain ? 'diffuseColor.rgb = fzPlain;' : ''}
                float fzEdge = max(fwidth(vFzHeight), 1e-4);
                float fzIn = smoothstep(fzEdge, -fzEdge, vFzHeight - fzLevel);
                float fzTop = fzIn * smoothstep(-0.035 - fzEdge, -0.035 + fzEdge, vFzHeight - fzLevel);
                vec3 fzFull = min(fzOwn * 1.9 + 0.028, vec3(1.0));
                diffuseColor.rgb = mix(diffuseColor.rgb, mix(fzFull, min(fzFull * 1.5 + 0.1, vec3(1.0)), fzTop), fzIn);`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                totalEmissiveRadiance += diffuseColor.rgb * fzIn * 0.12 + (fzGlowColor * 0.03 + diffuseColor.rgb * 0.4) * fzGlow;`);
    };
    material.customProgramCacheKey = () => `fz-bin-level${plain ? '-plain' : ''}`;
}

export class Bins {
    /** @param {import('./state-layer.js').StateLayer} layer */
    constructor(layer) {
        this.layer = layer;
        this.view = layer.view;
        this._bins = new Map(); // piece id → what is shown of it
        this._running = new Set(); // bins whose level or fade is on its way
        this._closing = new Map(); // lid → the timer that closes it again
        this.labels = []; // {id, name, days, at, level, kind}: see labels.js
    }

    /**
     * Show the bins. `list`: [{piece, st (collection.js collectionState), name}]; `faint`: bags that are not out stay
     * faintly there (the editor); `taken`: pieces that show something else now (picked in the editor, a device that is on).
     */
    apply(list, {faint = false, taken = new Set(), colour}) {
        this.labels = [];
        const seen = new Set();
        for (const {piece, st, name} of list) {
            if (seen.has(piece.id)) continue; // one device a piece
            seen.add(piece.id);
            const bin = this._bins.get(piece.id) || this._add(piece);
            const was = bin.st;
            const first = !was || was.heard === false; // what the first message says is there at once
            bin.st = st;
            const move = !first && this.view.mayMove;
            if (bin.bags) {
                this._run(bin, 'fade', [[st.out ? 1 : faint ? FAINT : 0, FADE_MS]], move);
            } else {
                const goal = st.fill ?? 0;
                // the day it was due is here or over, and there is another one now, or none
                const collected = !first && st.heard !== false && was.day !== null && was.day <= st.today && st.day !== was.day;
                if (collected && move) this._run(bin, 'level', [[0, EMPTY_MS], ...(goal ? [[goal, REFILL_MS]] : [])], true);
                else if (bin.run) this._aim(bin, goal); // the next date came while it empties
                else bin.level = goal;
            }
            bin.glow = st.days === 1 && (!bin.bags || st.out) ? 1 : 0;
            bin.taken = taken.has(piece.id);
            this._paint(bin, colour);
            if (bin.glow) this._halo(bin, colour);
            if (hasLabel(st, {bags: bin.bags})) this.labels.push({id: piece.id, name, days: st.days, at: topOf(piece), level: piece.level, kind: bin.kind});
        }
        for (const [id, bin] of this._bins) {
            if (seen.has(id)) continue;
            // no device any more: as drawn
            this._bins.delete(id);
            this._running.delete(bin);
            Object.assign(bin, {level: 0, glow: 0, fade: 1, st: {fill: null}, taken: taken.has(id)});
            this._paint(bin, colour);
        }
        this._lids();
    }

    _add(piece) {
        const {layer} = this;
        const movers = layer.movers.get(piece.id) || [];
        const all = layer.pieceMeshes(piece.id);
        const lid = new Set();
        for (const n of movers) n.traverse(o => o.isMesh && lid.add(o));
        const lids = movers.filter(n => n.userData.part === 'lid' || (movers.length === 1 && motionOf(n).type === 'tilt'));
        const bin = {
            piece, bags: isBags(piece), kind: layer.pieceNodes.get(piece.id)?.merged.userData.kind ?? KIND.furniture,
            body: all.filter(m => !lid.has(m)), lid: [...lid], lids, storey: layer._storeyOf(piece.level), level: 0, fade: 1, glow: 0, st: null, run: null,
        };
        this._bins.set(piece.id, bin);
        return bin;
    }

    /** Bring `level` or `fade` of a bin to the end of `steps` ([[value, ms] …]), on the way or at once. */
    _run(bin, key, steps, move) {
        const goal = steps.at(-1)[0];
        if (!move) {
            bin.run = null;
            this._running.delete(bin);
            bin[key] = goal;
            return;
        }
        if (bin.run ? bin.run.steps.at(-1)[0] === goal : steps.length === 1 && bin[key] === goal) return;
        bin.run = {key, steps, from: bin[key], t0: performance.now()};
        this._running.add(bin);
    }

    /** Another goal for a level that is on its way: it runs down all the same. */
    _aim({run}, goal) {
        const down = run.steps[0][0] === 0;
        run.steps = [...(down ? [run.steps[0]] : []), ...(goal || !down ? [[goal, REFILL_MS]] : [])];
    }

    get animating() {
        return this._running.size > 0;
    }

    /** One frame of what is on its way; returns whether more are needed. */
    step(now) {
        for (const bin of this._running) {
            const {run} = bin, [to, ms] = run.steps[0];
            const t = Math.min(1, Math.max(0, (now - run.t0) / ms));
            bin[run.key] = run.from + (to - run.from) * ease(t);
            if (t >= 1) {
                bin.run = run.steps.length > 1 ? {...run, steps: run.steps.slice(1), from: to, t0: now} : null;
                if (!bin.run) this._running.delete(bin);
            }
            this._paint(bin);
        }
        return this._running.size > 0;
    }

    // ---------- what is drawn ----------

    /** The meshes of a bin as its state has them. */
    _paint(bin, colour = null) {
        const {view} = this;
        const drawn = bin.fade > 0.005;
        const filled = !bin.bags && (bin.st.fill !== null || bin.run);
        const plain = !filled && !bin.glow && bin.fade >= 1; // nothing to show: the look's own material, to the pixel
        for (const m of [...bin.body, ...bin.lid]) {
            const rec = view.info.meshes.find(x => x.mesh === m);
            const away = !drawn && !bin.taken;
            if (rec && !!rec.away !== away) {
                rec.away = away; // not there: no picture, no shadow, nothing to tap
                m.visible = view._pieceShown(rec);
            }
            if (bin.taken) continue; // it has the colour of what else it shows
            if (plain) {
                m.material = view._roleMaterial(m);
                continue;
            }
            const material = this._material(bin, m);
            m.material = material;
            const u = material.userData.fzBin;
            if (u) {
                const {bottom, height} = bodyOf(bin.piece);
                u.fzLevel.value = filled && !bin.lid.includes(m) ? bottom + height * bin.level : -1e6;
                u.fzGlow.value = bin.glow;
                if (colour) u.fzGlowColor.value.copy(colour);
            }
            material.userData.fzFade = bin.fade;
            const opacity = view.info.storeys[bin.storey]?.opacity ?? 1;
            const base = rec?.role === 'glass' ? 0.3 : 1;
            const transparent = base * bin.fade * opacity < 0.999;
            if (material.transparent !== transparent) {
                material.transparent = transparent;
                material.needsUpdate = true;
            }
            material.opacity = base * bin.fade * opacity;
        }
    }

    _material(bin, m) {
        const {view, layer} = this;
        return view._ownMaterial(bin.storey, `bin:${m.uuid}`, () => {
            const look = view._roleMaterial(m);
            const mat = look.clone();
            mat.userData = {glass: partOf(m) === 'glass'};
            if (partOf(m) !== 'opaque') return mat;
            // how high a vertex lies in its storey, whatever the storey is lifted by
            const node = layer.levelNodes.get(bin.piece.level);
            node.updateWorldMatrix(true, false);
            m.updateWorldMatrix(true, false);
            const e = new Matrix4().copy(node.matrixWorld).invert().multiply(m.matrixWorld).elements;
            const plain = !look.vertexColors && !!m.geometry.attributes.color;
            const u = {
                fzUp: {value: new Vector4(e[1], e[5], e[9], e[13])}, fzLevel: {value: -1e6}, fzGlow: {value: 0},
                fzPlain: {value: look.color.clone()}, fzGlowColor: {value: new Color(1, 1, 1)},
            };
            if (plain) {
                mat.vertexColors = true;
                mat.color.set(0xffffff);
            }
            mat.userData.fzBin = u;
            paintLevel(mat, u, plain);
            return mat;
        });
    }

    /** The soft light around a bin that is to be put out: a spot on the ground. */
    _halo(bin, colour) {
        const {piece} = bin, [w, , d] = piece.size || [0.6, 1, 0.6];
        const r = Math.max(w, d) * 1.5;
        const spot = new Mesh(new PlaneGeometry(r * 2, r * 2), new MeshBasicMaterial({map: this.layer._spotTex(), color: colour, transparent: true, blending: AdditiveBlending, depthWrite: false}));
        spot.rotation.x = -Math.PI / 2;
        spot.position.set(piece.position[0], piece.position[1] + 0.03, piece.position[2]);
        spot.name = `halo:${piece.id}`;
        this.layer._overlay(spot, piece.level, 0.42);
        const opts = this.view.opts;
        spot.userData.off = !opts.furniture || (bin.kind === KIND.outdoor && !opts.outdoor);
    }

    // ---------- the lids ----------

    /** On the day of the collection the lids open once in a while, where things may move. */
    _lids() {
        const due = this._due;
        for (const lid of this._closing.keys()) if (!due.includes(lid)) this._close(lid);
        if (due.length) this.view.clock?.every('lids', LID_EVERY_MS, () => this._lift(), LID_FIRST_MS);
        else this.view.clock?.stop('lids');
    }

    /** The lids of the bins that are due today; one a contact moves is the contact's. */
    get _due() {
        return [...this._bins.values()].filter(b => b.st.days === 0).flatMap(b => b.lids).filter(n => !this.layer._driven.has(n));
    }

    _lift() {
        for (const lid of this._due) {
            if (this._closing.has(lid)) continue;
            lid.userData.leafSeen = true;
            this.layer._move(lid, LID_OPEN, LID_MS);
            this._closing.set(lid, setTimeout(() => this._close(lid), LID_MS + LID_HOLD_MS));
        }
    }

    _close(lid) {
        clearTimeout(this._closing.get(lid));
        this._closing.delete(lid);
        if (!this.layer._driven.has(lid)) this.layer._move(lid, drawnState(lid), LID_MS);
    }

    dispose() {
        this.view.clock?.stop('lids');
        for (const t of this._closing.values()) clearTimeout(t);
        this._closing.clear();
        this._bins.clear();
        this._running.clear();
        this.labels = [];
    }
}
