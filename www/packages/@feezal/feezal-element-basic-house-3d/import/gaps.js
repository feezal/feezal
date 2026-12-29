// Can one still look through it? A railing, a lattice or a frame whose gaps are cut into its faces is little more than
// its gaps: a simplifier that saves triangles by closing them has thrown the thing itself away. The models with such
// faces are looked at from the side of these faces, before and after, as small black-and-white pictures.

const GRID = 256; // cells per side
const CLOSED = 0.2; // the share of the open cells that may be lost: corners get blunt, the gap is still one
const NOTHING = 0.01; // less than this share of the picture is no gap one would miss

/** What a mesh ({pos, idx}) covers of the box [min, max], seen along an axis: one byte per cell, by the cell's middle. */
function silhouette({pos, idx}, axis, min, max) {
    const out = new Uint8Array(GRID * GRID);
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    const su = GRID / (max[u] - min[u] || 1), sv = GRID / (max[v] - min[v] || 1);
    for (let i = 0; i < idx.length; i += 3) {
        const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
        const ax = (pos[a + u] - min[u]) * su, ay = (pos[a + v] - min[v]) * sv;
        const bx = (pos[b + u] - min[u]) * su, by = (pos[b + v] - min[v]) * sv;
        const cx = (pos[c + u] - min[u]) * su, cy = (pos[c + v] - min[v]) * sv;
        const s = Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
        if (!s) continue;
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(GRID, Math.ceil(Math.max(ax, bx, cx)));
        const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(GRID, Math.ceil(Math.max(ay, by, cy)));
        for (let y = y0; y < y1; y++) {
            const py = y + 0.5;
            for (let x = x0; x < x1; x++) {
                const px = x + 0.5;
                if (s * ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) >= 0 && s * ((cx - bx) * (py - by) - (cy - by) * (px - bx)) >= 0
                    && s * ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) >= 0) out[y * GRID + x] = 1;
            }
        }
    }
    return out;
}

/**
 * A measure for simplified versions of a mesh: how much of its gaps, seen along each of `axes` (0…2), is closed — 0 where
 * they are still gaps, else the lost share of the open cells.
 * @returns {(simplified: {pos, idx}) => number}
 */
export function gapLoss(mesh, axes) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < mesh.pos.length; i++) {
        min[i % 3] = Math.min(min[i % 3], mesh.pos[i]);
        max[i % 3] = Math.max(max[i % 3], mesh.pos[i]);
    }
    const before = axes.map(axis => silhouette(mesh, axis, min, max));
    return simplified => {
        let worst = 0;
        axes.forEach((axis, k) => {
            const after = silhouette(simplified, axis, min, max);
            let open = 0, lost = 0;
            for (let i = 0; i < after.length; i++) {
                if (before[k][i]) continue;
                open++;
                lost += after[i];
            }
            if (lost > open * CLOSED && lost > after.length * NOTHING) worst = Math.max(worst, lost / open);
        });
        return worst;
    };
}
