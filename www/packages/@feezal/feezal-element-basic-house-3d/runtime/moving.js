// Furniture that moves: wardrobe doors, drawers, curtains, a projection screen. Its parts are nodes of their own beside
// the merged furniture of a level (`moving`, see format.js); here the pieces learn which motions they have. No
// three.js: the floor plan and the inspector need it as well as the view.
import {KIND} from '../format.js';

/**
 * Give the pieces of a level the motions of their moving parts: `moves`, e.g. ['gather'] for a curtain. `parts`: the
 * extras of the level's `moving` nodes. Pieces without any are left as they are.
 */
export function withMoves(pieces, parts) {
    const moves = new Map();
    for (const x of parts) {
        if (x?.kind !== KIND.moving || !x.piece || !x.motion?.type) continue;
        if (!moves.has(x.piece)) moves.set(x.piece, new Set());
        moves.get(x.piece).add(x.motion.type);
    }
    return moves.size ? pieces.map(p => (moves.has(p.id) ? {...p, moves: [...moves.get(p.id)]} : p)) : pieces;
}
