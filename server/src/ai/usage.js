'use strict';

/**
 * Token usage and an estimate of what a request cost.
 *
 * Providers report usage in different shapes; the adapters normalise it to
 * {input, output, cacheRead, cacheWrite} where `input` is the uncached part.
 * Prices are list prices in USD per million tokens, kept here because no API
 * reports them. They are an estimate for the user's orientation, not a bill:
 * an unknown model has no price and the chat then shows tokens only.
 */

// As of 2026-12. [input, output, cache read] per million tokens; a cache write
// (5 minutes) costs 1.25 × input. Whole model ids only: a model that is not in
// the list must not get the price of one with a similar name.
const PRICES = [
    [/^claude-(fable|mythos)-5-2$/, [8, 40, 0.2]],
    [/^claude-(fable|mythos)-5-1$/, [10, 50, 0.25]],
    [/^claude-(fable|mythos)-5$/, [10, 50, 1]],
    [/^claude-opus-5-[56]$/, [4, 20, 0.2]],
    [/^claude-opus-(5|4-[5678])$/, [5, 25, 0.5]],
    [/^claude-sonnet-5-[56]$/, [2, 10, 0.1]],
    [/^claude-sonnet-5$/, [2, 10, 0.2]],
    [/^claude-sonnet-4(-[56])?$/, [3, 15, 0.3]],
    // One price up to 100,000 tokens read by a request, another above.
    [/^claude-haiku-5-5$/, [0.1, 0.5, 0.01], {above: 100000, price: [0.5, 2.5, 0.05]}],
    [/^claude-haiku-4-5$/, [1, 5, 0.1]],
];
const CACHE_WRITE_FACTOR = 1.25;

/** List price of a model for a request that reads `promptTokens`, or null. */
function priceFor(model, promptTokens = 0) {
    const id = String(model || '').toLowerCase().replace(/-(\d{8}|latest)$/, '');
    const hit = PRICES.find(([re]) => re.test(id));
    if (!hit) return null;
    const [input, output, cacheRead] = hit[2] && promptTokens > hit[2].above ? hit[2].price : hit[1];
    return {input, output, cacheRead, cacheWrite: input * CACHE_WRITE_FACTOR};
}

const emptyUsage = () => ({input: 0, output: 0, cacheRead: 0, cacheWrite: 0});

function addUsage(total, u) {
    if (!u) return total;
    for (const k of ['input', 'output', 'cacheRead', 'cacheWrite']) total[k] += Number(u[k]) || 0;
    return total;
}

/** USD for the usage of one request, or null when the model has no known price. */
function costOf(model, u) {
    if (!u) return null;
    const p = priceFor(model, u.input + u.cacheRead + u.cacheWrite);
    if (!p) return null;
    const usd = (u.input * p.input + u.output * p.output + u.cacheRead * p.cacheRead + u.cacheWrite * p.cacheWrite) / 1e6;
    return Math.round(usd * 1e6) / 1e6;
}

/** What the chat shows for one answer: the usage of all its rounds, and the sum of what each cost. */
function usageReport(model, perRound) {
    const u = perRound.reduce(addUsage, emptyUsage());
    const costs = perRound.map(r => costOf(model, r));
    return {
        model,
        rounds: perRound.length,
        input: u.input + u.cacheRead + u.cacheWrite,   // everything the model read
        cached: u.cacheRead,
        cacheWrite: u.cacheWrite,
        output: u.output,
        cost: costs.length && costs.every(c => c !== null) ? Math.round(costs.reduce((a, c) => a + c, 0) * 1e6) / 1e6 : null,
        currency: 'USD',
    };
}

module.exports = {priceFor, costOf, usageReport, PRICES};
