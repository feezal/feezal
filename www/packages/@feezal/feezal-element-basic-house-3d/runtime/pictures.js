// The pictures of a house (format.js, "Pictures"): images inside the file, each on primitives of its own. They are paper —
// lit like everything around them — and they are few and small: a photo as it comes from a camera would take more memory
// than the whole house.
import {CanvasTexture, ClampToEdgeWrapping, Color, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, SRGBColorSpace} from 'three';

/** Pictures drawn per house, in the order of the file; the others are plates in their average colour. */
export const MOST_PICTURES = 8;
/** The longer side a picture is drawn with at most (px), and how sharp it stays seen from the side. */
export const PICTURE_TIERS = Object.freeze({
    low: {size: 256, anisotropy: 1},
    medium: {size: 512, anisotropy: 4},
    high: {size: 512, anisotropy: 8},
});

/** An image drawn into a canvas of w × h, halved step by step: one large step would skip pixels. */
function scaled(image, w, h) {
    let from = image, fw = image.width, fh = image.height;
    for (;;) {
        const last = fw <= w * 2 && fh <= h * 2;
        const [cw, ch] = last ? [w, h] : [Math.max(w, Math.ceil(fw / 2)), Math.max(h, Math.ceil(fh / 2))];
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d', {willReadFrequently: last && w <= 16});
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(from, 0, 0, fw, fh, 0, 0, cw, ch);
        if (last) return canvas;
        [from, fw, fh] = [canvas, cw, ch];
    }
}

class Picture {
    /** @param {Texture|null} source  the texture as it was loaded (null: the image is broken); `plain`: only its colour is drawn */
    constructor(source, plain) {
        this.source = source;
        this.plain = plain || !source;
        this._texture = null;
        this._size = 0;
        this._color = null;
    }

    /** The texture for a tier; the one for the tier before is given back. */
    texture({size, anisotropy}) {
        if (this._size !== size) {
            this._texture?.dispose();
            const {image} = this.source;
            const k = size / Math.max(image.width, image.height);
            const t = k < 1 ? new CanvasTexture(scaled(image, Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k)))) : this.source;
            t.flipY = false; // as in the file: (0, 0) is the upper left corner
            t.colorSpace = SRGBColorSpace;
            t.wrapS = t.wrapT = ClampToEdgeWrapping;
            t.magFilter = LinearFilter;
            t.minFilter = LinearMipmapLinearFilter;
            t.generateMipmaps = true;
            this._texture = t;
            this._size = size;
        }
        if (this._texture.anisotropy !== anisotropy) {
            this._texture.anisotropy = anisotropy;
            this._texture.needsUpdate = true;
        }
        return this._texture;
    }

    /** The picture's average colour (averaged as light, not as numbers of the file); white paper for a broken one. */
    color() {
        if (this._color) return this._color;
        this._color = new Color(0xffffff);
        if (this.source) {
            const n = 16, sum = [0, 0, 0], c = new Color();
            const {data} = scaled(this.source.image, n, n).getContext('2d').getImageData(0, 0, n, n);
            for (let i = 0; i < data.length; i += 4) {
                c.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, SRGBColorSpace);
                [c.r, c.g, c.b].forEach((v, k) => (sum[k] += v / n / n));
            }
            this._color.setRGB(...sum, LinearSRGBColorSpace);
        }
        return this._color;
    }

    /** What a material shows it with. */
    look(tier) {
        return this.plain ? {color: this.color()} : {color: 0xffffff, map: this.texture(tier)};
    }

    dispose() {
        this._texture?.dispose();
        this._texture = null;
        this._size = 0;
    }
}

/** The pictures of one house, by the image they show. */
export class Pictures {
    constructor() {
        this.list = [];
        this._by = new Map();
    }

    /** The picture of a loaded material: the same image is one picture, wherever it hangs. */
    of(material) {
        const map = material?.map?.image?.width > 0 ? material.map : null;
        const key = map ? map.source : null;
        let p = this._by.get(key);
        if (!p) {
            p = new Picture(map, this.list.filter(x => x.source).length >= MOST_PICTURES);
            p.key = this.list.length;
            this.list.push(p);
            this._by.set(key, p);
        }
        return p;
    }

    dispose() {
        for (const p of this.list) p.dispose();
    }
}
