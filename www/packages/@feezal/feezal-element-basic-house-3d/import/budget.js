// The triangle budget of a house. Every piece wants a budget that grows with its size; the house as a whole
// has a ceiling (measured on a cheap wall panel: about 150k triangles in all, 100k of them furniture).
// When the pieces want more than the ceiling, vegetation gives first, then everything else in proportion.

export const DEFAULT_BUDGET = {
    total: 150000, // the whole house: structure, doors, windows, lamps, furniture
    furniture: 100000, // furniture indoors and outdoors
    perSquareMetre: 400, // a piece wants perSquareMetre × (box diagonal in m)² triangles …
    min: 100, // … at least this many …
    max: 1500, // … and at most this many
    floor: 12, // no piece goes below this when the house has to shrink
    error: 0.02, // the simplifier's error bound, relative to the piece's size
};

/** The budget a piece wants from its size (metres). */
export function wantedBudget(size, b = DEFAULT_BUDGET) {
    const d2 = size[0] ** 2 + size[1] ** 2 + size[2] ** 2;
    return Math.round(Math.min(b.max, Math.max(b.min, b.perSquareMetre * d2)));
}

const VEGETATION = /tree|plant|bush|hedge|flower|palm|grass|shrub|conifer|poplar|cypress|fern|cactus|ivy|bamboo|baum|pflanze|hecke|busch|blume|strauch|tanne|arbre|plante|haie/i;

export function looksLikeVegetation(piece) {
    return VEGETATION.test(`${piece.name || ''} ${piece.catalogId || ''}`);
}

const sumAt = (items, fVeg, fRest, floor) => {
    let s = 0;
    for (const it of items) s += budgetAt(it, it.vegetation ? fVeg : fRest, floor);
    return s;
};

function budgetAt(it, f, floor) {
    return Math.max(Math.min(floor, it.source), Math.min(it.source, Math.round(it.wanted * f)));
}

/**
 * Fit the items' budgets under `target`. Each item: {wanted, source, vegetation}. Vegetation is scaled down
 * first (to the floor if needed), then the rest. Returns {budgets: number[], planned, over} — `over` when even
 * the floors do not fit.
 */
export function allocate(items, target, floor = DEFAULT_BUDGET.floor) {
    const plain = items.map(it => Math.min(it.source, it.wanted));
    const planned = plain.reduce((s, x) => s + x, 0);
    if (planned <= target) return {budgets: plain, planned, over: false, scaled: {vegetation: 1, rest: 1}};
    const solve = (fixedVeg, fixedRest, which) => {
        let lo = 0, hi = 1;
        for (let i = 0; i < 30; i++) {
            const mid = (lo + hi) / 2;
            const s = which === 'veg' ? sumAt(items, mid, fixedRest, floor) : sumAt(items, fixedVeg, mid, floor);
            if (s <= target) lo = mid;
            else hi = mid;
        }
        return lo;
    };
    let fVeg = 1, fRest = 1;
    if (sumAt(items, 0, 1, floor) <= target) fVeg = solve(0, 1, 'veg');
    else {
        fVeg = 0;
        fRest = solve(0, 1, 'rest');
    }
    const budgets = items.map(it => budgetAt(it, it.vegetation ? fVeg : fRest, floor));
    const sum = budgets.reduce((s, x) => s + x, 0);
    return {budgets, planned: sum, over: sum > target, scaled: {vegetation: fVeg, rest: fRest}};
}
