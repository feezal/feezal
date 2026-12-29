// A railing as many furniture models have it: its front and its back are ONE outline each that runs along the foot and
// goes up into every gap by an edge there and back. Lengths in cm; the gaps are 6 wide, 10 apart, their corners round.

export const RAILING = Object.freeze({height: 100, pitch: 10, first: 4, gap: 6, from: 10, to: 90, radius: 3, corner: 3});

/** The railing's width for a number of gaps. */
export const railingWidth = gaps => gaps * RAILING.pitch + 4;

/** @returns {string} the OBJ */
export function railingObj(gaps = 40) {
    const {height, pitch, first, gap, from, to, radius: r, corner} = RAILING;
    const lines = ['g railing', 'usemtl metal'];
    let count = 0;
    const vertex = (x, y, z) => {
        lines.push(`v ${x.toFixed(4)} ${y.toFixed(4)} ${z}`);
        return ++count;
    };
    const width = railingWidth(gaps);
    // around a gap clockwise, a quarter of a circle at each corner
    const ring = x0 => [[x0 + r, from + r, -0.5], [x0 + r, to - r, 1], [x0 + gap - r, to - r, 0.5], [x0 + gap - r, from + r, 0]].flatMap(([x, y, turn]) => Array.from({length: corner + 1}, (_, i) => {
        const a = turn * Math.PI - (i / corner) * Math.PI / 2;
        return [x + r * Math.cos(a), y + r * Math.sin(a)];
    }));
    const side = (z, front) => {
        const outer = [[0, 0], [width, 0], [width, height], [0, height]].map(p => vertex(...p, z));
        const rings = [], outline = [outer[0]];
        for (let g = 0; g < gaps; g++) {
            const x = first + g * pitch;
            const foot = vertex(x, 0, z), hole = ring(x).map(p => vertex(...p, z));
            rings.push(hole);
            outline.push(foot, ...hole, hole[0], foot);
        }
        outline.push(...outer.slice(1));
        lines.push(`f ${(front ? outline : outline.reverse()).join(' ')}`);
        return [outer, ...rings];
    };
    const front = side(2, true), back = side(0, false);
    // the edges: around the outside and inside every gap
    front.forEach((loop, k) => loop.forEach((v, i) => {
        const j = (i + 1) % loop.length;
        lines.push(`f ${v} ${back[k][i]} ${back[k][j]} ${loop[j]}`);
    }));
    return lines.join('\n');
}
