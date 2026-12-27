'use strict';

/**
 * One user turn of the assistant, for every provider.
 *
 * The model is asked, streams its answer, may call tools, is asked again —
 * until it answers without a tool call. What this loop guarantees:
 *
 *   - Every round is streamed; text reaches the user as it is written.
 *   - The conversation of a turn is append-only. Nothing already sent is
 *     changed or withdrawn, the tool list stays, and a limit is delivered the
 *     way everything else is: as a tool result the model can read.
 *   - Why the model stopped is always looked at. A cut answer, a refusal and a
 *     full context are reported as such, never passed off as an answer.
 *   - Tool calls of one round run side by side; a failed call comes back as an
 *     error result with a sentence the model can act on.
 *   - A proposed view is checked before the user sees it. Findings go back to
 *     the model, for a bounded number of repair rounds; what is left is
 *     reported with the proposal. A proposal with remarks only is kept when
 *     the model answers them in words instead of sending the view again.
 *
 * Events (emit(name, data)):
 *   token {token} · thinking {} · tool {name, args} · revise {errors, warnings}
 * The return value is what the route sends as `done`.
 */

const {createSession} = require('./providers.js');
const {extractProposal, replaceProposal, stripProposal, findingsMessage} = require('./check.js');
const {usageReport} = require('./usage.js');

const DEFAULT_MAX_TOOL_ROUNDS = 20;
const MAX_REPAIR_ROUNDS = 2;
const MAX_PAUSE_RESUMES = 5;

// Findings only the user can answer: they are shown with the proposal and
// keep it from being applied unseen, but there is nothing for the model to repair.
const FOR_THE_USER = new Set(['external-address']);

const NOTICES = {
    max_tokens: 'The answer was cut off at the model\'s output limit, so nothing was applied.',
    refusal: 'The model declined this request.',
    context: 'The conversation no longer fits into the model\'s context window. Start a new conversation.',
    'tool-limit': 'The assistant kept looking things up after its tool budget was used up, and was stopped.',
    other: 'The model stopped without finishing its answer.',
    empty: 'The model finished without an answer. Try again, or rephrase the request.',
};

/**
 * @param {object} o
 * @param {object} o.cfg        AI config (provider, key, endpoint, limits)
 * @param {string} o.model
 * @param {string} o.system     the static instructions (cached prefix)
 * @param {string} o.context    the volatile context, sent with the newest user message
 * @param {Array}  o.history    [{role, content}] — the newest user message last
 * @param {Array}  o.tools      tool specs, or [] for a model without tools
 * @param {(name, args) => Promise<{content, isError}>} o.execTool
 * @param {(html) => object} o.check   checkProposal bound to this request, or null. `shown`, if given, is the
 *                                     HTML for the answer's text, where `html` is the one to apply
 * @param {(event, data) => void} o.emit
 * @param {AbortSignal} o.signal
 */
async function runTurn({cfg, model, system, context, history, tools = [], execTool, check, emit = () => {}, signal}) {
    const maxToolRounds = Math.max(1, Number(cfg.maxToolRounds) || DEFAULT_MAX_TOOL_ROUNDS);
    const effort = cfg.effort === undefined ? 'medium' : cfg.effort;
    const session = createSession(cfg, {model, system, tools, history, context, effort, maxTokens: cfg.maxTokens});

    const usage = [];                // one record per round
    const parts = [];               // the text of each round, in order
    let rounds = 0, toolRounds = 0, repairs = 0, pauses = 0;
    let stop = 'end';
    let stopDetail = '';
    let checked = null;             // the last check result
    let proposal = null;            // where the checked proposal sits in its part
    let fallback = null;            // a proposal with remarks only, kept in case the repair round sends none

    for (;;) {
        if (parts.length && parts[parts.length - 1]) emit('token', {token: '\n\n'});
        const r = await session.round({
            onText: token => emit('token', {token}),
            onThinking: () => emit('thinking', {}),
            signal,
        });
        rounds++;
        usage.push({input: 0, output: 0, cacheRead: 0, cacheWrite: 0, ...r.usage});
        parts.push(r.text || '');
        stop = r.stop;
        stopDetail = r.stopDetail || '';

        if (r.stop === 'pause') {
            if (++pauses > MAX_PAUSE_RESUMES) { stop = 'other'; break; }
            session.resume();
            continue;
        }

        if (r.stop === 'tool_use' && r.toolCalls.length) {
            toolRounds++;
            if (toolRounds > maxToolRounds + 1) { stop = 'tool-limit'; break; }
            let results;
            if (toolRounds > maxToolRounds) {
                // The limit arrives as what it is — a result — and the tools stay declared.
                results = r.toolCalls.map(tc => ({id: tc.id, name: tc.name, isError: true,
                    content: `Not run: the tool budget for this request (${maxToolRounds} rounds) is used up. ` +
                        'Answer now with what you have, and say plainly what you could not look up.'}));
            } else {
                results = await Promise.all(r.toolCalls.map(async tc => {
                    emit('tool', {name: tc.name, args: tc.args});
                    if (tc.invalid !== undefined) {
                        return {id: tc.id, name: tc.name, isError: true,
                            content: `The arguments of ${tc.name} were not valid JSON: ${String(tc.invalid).slice(0, 300)}. Call it again with a JSON object.`};
                    }
                    let out;
                    try { out = await execTool(tc.name, tc.args); } catch (err) {
                        out = {content: `${tc.name} failed: ${err.message}`, isError: true};
                    }
                    return {id: tc.id, name: tc.name, content: String(out.content), isError: Boolean(out.isError)};
                }));
            }
            if (signal && signal.aborted) throw signal.reason || new Error('aborted');
            session.addToolResults(results);
            continue;
        }

        if (r.stop !== 'end' && r.stop !== 'tool_use') break;        // cut, refused, context full
        stop = 'end';

        // An answer. If it proposes a view, check it before anyone sees it.
        const last = parts.length - 1;
        proposal = check ? extractProposal(parts[last]) : null;
        checked = null;
        if (!proposal || proposal.cut) {
            // Asked about remarks, the model answered in words ("that overlap is
            // intended") instead of sending the view again: its proposal stands.
            if (!proposal && fallback) {
                checked = fallback;
                parts[last] += '\n\n```html\n```';
                proposal = extractProposal(parts[last]);
            }
            break;
        }
        checked = check(proposal.code);
        const errors = checked.findings.filter(f => f.level === 'error').length;
        const warnings = checked.findings.filter(f => f.level !== 'error' && !FOR_THE_USER.has(f.code)).length;
        const repair = repairs < MAX_REPAIR_ROUNDS && (errors > 0 || (warnings > 0 && repairs === 0));
        if (!repair) break;
        repairs++;
        fallback = errors ? null : checked;
        emit('revise', {errors, warnings});
        parts[last] = stripProposal(parts[last], '');
        session.addUser(findingsMessage(checked.findings.filter(f => !FOR_THE_USER.has(f.code)), checked.fixes));
    }

    const result = {stop, rounds, toolRounds, repairs, usage: usageReport(model, usage)};
    const last = parts.length - 1;
    if (stop === 'end' && checked && proposal) {
        parts[last] = replaceProposal(parts[last], proposal,
            (checked.newView ? `<!-- @new-view: ${checked.newView} -->\n` : '') + (checked.shown === undefined ? checked.html : checked.shown));
        result.findings = checked.findings;
        result.fixes = checked.fixes;
        const blocked = checked.findings.some(f => f.level === 'error');
        const offer = {html: checked.html, newView: checked.newView, summary: checked.summary};
        if (blocked) result.blocked = offer; else result.proposal = offer;
    }
    result.content = parts.map(p => p.trim()).filter(Boolean).join('\n\n');
    if (stop !== 'end') {
        result.notice = NOTICES[stop] || NOTICES.other;
        if (stop === 'refusal' && stopDetail) result.notice += ' ' + stopDetail;
    } else if (!result.content) {
        result.stop = 'empty';
        result.notice = NOTICES.empty;
    }
    return result;
}

module.exports = {runTurn, DEFAULT_MAX_TOOL_ROUNDS, MAX_REPAIR_ROUNDS, NOTICES};
