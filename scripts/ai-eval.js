#!/usr/bin/env node
'use strict';

/**
 * Run the assistant's evaluation set against a REAL model. Opt-in, by hand,
 * never in CI: every run is billed to the key you give it.
 *
 *     ANTHROPIC_API_KEY=… node scripts/ai-eval.js                # prints the plan and an estimate, calls nothing
 *     ANTHROPIC_API_KEY=… node scripts/ai-eval.js --yes          # runs it
 *     … --model claude-opus-5-6,claude-sonnet-5-6,claude-haiku-5-5   compare models
 *     … --effort high          low | medium | high | xhigh | max (Anthropic)
 *     … --only school-hours,question
 *     … --provider openai-compatible --endpoint http://localhost:1234/v1 --model my-model   (key: FEEZAL_AI_KEY)
 *     … --provider ollama --endpoint http://localhost:11434 --model llama3.1
 *     … --out report.json      the full transcript of every case
 *
 * What runs: the cases of server/test/ai-eval/cases.js — the requests of the
 * scripted suite — through the real route, loop, tools and proposal check,
 * against an invented household (server/test/helpers/ai-world.js) and the
 * catalogue snapshot of the tests. Each outcome is graded by the same
 * programmatic checks: the proposal validates, every topic exists, nothing of
 * the view is lost, the integration's own elements are used, labels are
 * names and not ids, and so on. No broker, no real devices, no data of yours.
 *
 * The key is read from the environment, passed to a server instance in this
 * process whose data directory is a temp dir, and removed with it.
 */

const path = require('path');

const root = path.join(__dirname, '..');
const server = p => require(path.join(root, 'server', p));

const args = process.argv.slice(2);
const flag = name => args.includes('--' + name);
const opt = (name, fallback) => {
    const i = args.indexOf('--' + name);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};

if (flag('help') || flag('h')) {
    console.log(require('fs').readFileSync(__filename, 'utf8').split('*/')[0].replace(/^#!.*\n'use strict';\n\n\/\*\*\n/, '').replace(/^ \* ?/gm, ''));
    process.exit(0);
}

const provider = opt('provider', 'anthropic');
const models = opt('model', provider === 'anthropic' ? 'claude-opus-5-6' : '').split(',').map(s => s.trim()).filter(Boolean);
const effort = opt('effort', 'medium');
const endpoint = opt('endpoint', '');
const only = opt('only', '').split(',').map(s => s.trim()).filter(Boolean);
const out = opt('out', '');
const key = provider === 'anthropic' ? (process.env.ANTHROPIC_API_KEY || process.env.FEEZAL_AI_KEY || '') : (process.env.FEEZAL_AI_KEY || '');

const {cases} = server('test/ai-eval/cases.js');
const {loadWorld} = server('test/helpers/ai-world.js');
const {buildInstructions, profileFor} = server('src/ai/prompt.js');
const {normalise} = server('src/ai/catalogue.js');
const {priceFor} = server('src/ai/usage.js');
const tools = server('src/ai/tools.js');
const bridge = server('src/mqtt/bridge.js');
const CATALOGUE = server('test/fixtures/ai/catalogue.json');

loadWorld();
const world = {topics: () => bridge.getAllTopics()};
const all = cases(world);
const selected = only.length ? all.filter(c => only.includes(c.id)) : all;

const usd = n => '$' + (n < 0.01 ? n.toFixed(4) : n.toFixed(2));

/**
 * A rough estimate before anything is sent. Assumptions, stated so they can be
 * argued with: four rounds per case; the instructions are written to the cache
 * once per model and read in every later round; each round adds about 1500
 * tokens of tool results; a case writes about 1500 tokens (thinking included).
 */
function estimate(model) {
    const profile = profileFor({provider});
    const prefix = Math.ceil((buildInstructions({catalogue: normalise(CATALOGUE), tools: true, profile}).length +
        JSON.stringify(tools.TOOL_SPECS).length) / 3.5);
    const rounds = 4, perRound = 1500, output = 1500;
    const n = selected.length;
    const read = prefix * (rounds * n - 1);
    const write = prefix + n * rounds * perRound;
    const fresh = n * (600 + perRound * rounds * (rounds - 1) / 2);
    const p = priceFor(model);
    const cost = p ? (read * p.cacheRead + write * p.cacheWrite + fresh * p.input + n * output * p.output) / 1e6 : null;
    return {prefix, read, write, fresh, output: n * output, cost};
}

function plan() {
    console.log(`feezal assistant evaluation — ${selected.length} case${selected.length === 1 ? '' : 's'}, provider ${provider}${endpoint ? ' at ' + endpoint : ''}`);
    console.log(`cases: ${selected.map(c => c.id).join(', ')}`);
    if (!models.length) { console.log('\nNo model given: add --model <id>.'); return false; }
    let total = 0, priced = true;
    for (const m of models) {
        const e = estimate(m);
        console.log(`\n${m}${provider === 'anthropic' ? ', effort ' + effort : ''}`);
        console.log(`  instructions and tools: about ${e.prefix} tokens, cached after the first request`);
        console.log(`  estimated: ${e.read} tokens read from the cache, ${e.write} written to it, ${e.fresh} uncached input, ${e.output} output`);
        if (e.cost === null) { priced = false; console.log('  cost: no list price known for this model'); } else { total += e.cost; console.log(`  cost: about ${usd(e.cost)} (list prices; a real run can differ by a factor of two either way)`); }
    }
    if (priced && models.length > 1) console.log(`\nall models together: about ${usd(total)}`);
    return true;
}

async function main() {
    const ok = plan();
    if (!ok) process.exit(2);
    if (!flag('yes')) {
        console.log('\nNothing was sent. This run is billed to your key: add --yes to start it.');
        return;
    }
    if (provider !== 'ollama' && !key) {
        console.error(`\nNo key: set ${provider === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'FEEZAL_AI_KEY'} in the environment.`);
        process.exit(2);
    }

    const {startAiApp, user} = server('test/helpers/ai-chat.js');
    const app = await startAiApp();
    const report = {date: new Date().toISOString(), provider, effort, models: {}};
    let failedAny = false;
    try {
        for (const model of models) {
            await app.configure({provider, endpoint, apiKey: key, model, effort: provider === 'anthropic' ? effort : undefined});
            console.log(`\n── ${model} ──`);
            const rows = [];
            let cost = 0, priced = false;
            for (const c of selected) {
                const started = Date.now();
                let r, failed;
                try {
                    r = await app.chat({messages: user(c.ask),
                        context: {elements: CATALOGUE, viewHtml: '', viewName: 'main', viewIncluded: true, ...(c.context || {})}});
                    failed = r.error ? [`request failed: ${r.error}`] : c.grade.map(g => g(r)).filter(Boolean);
                } catch (err) {
                    failed = [`crashed: ${err.message}`];
                }
                const u = (r && r.done && r.done.usage) || {};
                if (typeof u.cost === 'number') { cost += u.cost; priced = true; }
                if (failed.length) failedAny = true;
                console.log(`${failed.length ? 'FAIL' : 'ok  '}  ${c.id.padEnd(20)} ${String(u.rounds || '?').padStart(2)} rounds, ` +
                    `${String(r && r.done ? r.done.repairs : '?')} repair(s), ${Math.round((Date.now() - started) / 1000)} s` +
                    (typeof u.cost === 'number' ? `, ${usd(u.cost)}` : ''));
                for (const f of failed) console.log(`        ${f}`);
                rows.push({id: c.id, ask: c.ask, passed: !failed.length, failed, usage: u,
                    tools: r ? r.of('tool') : [], revisions: r ? r.of('revise') : [], done: r ? r.done : null});
            }
            const passed = rows.filter(x => x.passed).length;
            console.log(`${passed} of ${rows.length} passed${priced ? `, ${usd(cost)} spent` : ''}`);
            report.models[model] = {passed, total: rows.length, cost: priced ? cost : null, cases: rows};
        }
    } finally {
        await app.close();
    }
    if (out) {
        require('fs').writeFileSync(out, JSON.stringify(report, null, 2));
        console.log(`\ntranscripts written to ${out}`);
    }
    process.exitCode = failedAny ? 1 : 0;
}

main().catch(err => { console.error(err); process.exit(1); });
