// When a refuse bin is collected next: what its topic says, how many calendar days are left, what is shown for it.
// No three.js and no DOM: the binding (bindings.js), the 3D view (runtime/bins.js, runtime/labels.js) and the floor
// plan (plan-view.js) share it.
//
// A day is a number here: the days since 1970-01-01 of a calendar date, whatever the time zone. So a difference of two is
// a number of midnights, also across a change to or from daylight-saving time.

import {currentLocale, resolveLocaleChain} from '@feezal/feezal-element/feezal-locale.js';

const DAY_MS = 86400000;
/** Up to here a number is a count of days left (27 years) … */
const MOST_DAYS = 9999;
/** … and from here on a time in epoch milliseconds (1973). What lies between is neither: unknown. */
const LEAST_EPOCH = 1e11;
/** How long a cycle is when the binding does not say (days). */
export const CYCLE = 14;
/** When the lorry comes when the binding does not say: bags are put out 24 hours before. */
export const COLLECTION_TIME = '6:00';
const LEAST_FILL = 0.06; // a bin whose date is known never looks as if nothing was known

/** The day of a moment on the local calendar. */
export const dayOf = date => Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);

/** The moment a local time (hours, minutes) is reached on a day. */
function momentOf(day, hours = 0, minutes = 0) {
    const d = new Date(day * DAY_MS);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hours, minutes);
}

/**
 * The day a value means, or null when it means none (empty, unknown, malformed):
 *   'YYYY-MM-DD'          that day of the calendar, in every time zone
 *   an ISO timestamp      the local day of that moment
 *   0 … 9999              days left, counted from `since` (when the value was set); a part of a day counts as one
 *   from 100000000000 on  epoch milliseconds: the local day of that moment
 * Numbers may be text. A number in between is no date, and neither is a negative one.
 */
export function parseCollection(value, since = new Date()) {
    if (typeof value === 'string') {
        const s = value.trim();
        let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (m) {
            const [y, mo, d] = m.slice(1).map(Number);
            const t = new Date(Date.UTC(y, mo - 1, d));
            return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t.getTime() / DAY_MS : null;
        }
        m = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s) ? new Date(s.replace(' ', 'T')) : null;
        if (m) return Number.isNaN(m.getTime()) ? null : dayOf(m);
        if (!/^\d+(\.\d+)?$/.test(s)) return null;
        value = Number(s);
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    if (value <= MOST_DAYS) return dayOf(since) + Math.ceil(value);
    if (value < LEAST_EPOCH) return null;
    const t = new Date(value);
    return Number.isNaN(t.getTime()) ? null : dayOf(t);
}

/** '6', '06:30' → [hours, minutes]; what is no time of the day: 6:00. */
export function parseTime(value) {
    const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*$/.exec(value ?? '');
    const [h, min] = m ? [Number(m[1]), Number(m[2] || 0)] : [];
    return h < 24 && min < 60 ? [h, min] : parseTime(COLLECTION_TIME);
}

/** When bags for a day are put out: at the collection's time, the day before. */
const outAt = (day, time) => momentOf(day - 1, ...parseTime(time));

/**
 * What there is to show at a moment, for a day from parseCollection:
 *   day     the day of the collection, null when it is unknown or over
 *   today   the day it is now
 *   days    days left, 0 today; null when unknown
 *   fill    how full the bin looks, 0 … 1: the share of the cycle that has passed; null when unknown
 *   out     are bags in the street: from 24 hours before the collection until its day ends
 */
export function collectionState(day, {cycle, time} = {}, now = new Date()) {
    const today = dayOf(now);
    if (day === null || day === undefined || day < today) return {day: null, today, days: null, fill: null, out: false};
    const days = day - today;
    const length = Number(cycle) > 0 ? Number(cycle) : CYCLE;
    return {day, today, days, fill: Math.max(LEAST_FILL, Math.min(1, 1 - days / length)), out: now >= outAt(day, time)};
}

/** The next moment (ms since the epoch) at which collectionState changes by itself: midnight, or bags put out. */
export function nextChange(day, {time} = {}, now = new Date()) {
    const midnight = momentOf(dayOf(now) + 1).getTime();
    if (day === null || day === undefined) return midnight;
    const out = outAt(day, time).getTime();
    return out > now.getTime() ? Math.min(out, midnight) : midnight;
}

// ---------- words, in the language of the site ----------

// What the browser has no words for; another language gets the English ones. The days ("tomorrow", "in 3 days") and the
// date come from Intl, in every language.
const WORDS = {
    en: {none: 'no date', unknown: 'No collection known', bin: 'Bin'},
    de: {none: 'kein Termin', unknown: 'Keine Abholung bekannt', bin: 'Tonne'},
};

/** A word of WORDS: 'none', 'unknown', 'bin'. */
export const word = (key, locale = currentLocale()) => WORDS[resolveLocaleChain(locale).find(l => WORDS[l])][key];

/** An Intl formatter for a locale, for English where nobody knows the locale. */
function formatter(Kind, locale, options) {
    try {
        return new Kind(locale, options);
    } catch {
        return new Kind('en', options);
    }
}

/** The days left in words: "today", "tomorrow", "in 3 days". */
export function daysText(days, locale = currentLocale()) {
    if (days === null || days === undefined) return word('none', locale);
    return formatter(Intl.RelativeTimeFormat, locale, {numeric: 'auto'}).format(days, 'day');
}

/** The date of a day, e.g. "Tuesday, January 5, 2027". */
export const dateText = (day, locale = currentLocale()) =>
    formatter(Intl.DateTimeFormat, locale, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'}).format(day * DAY_MS);

/** Is a piece bags put out for the collection, and no bin that stands there? (Files before `bag`: by the catalogue.) */
export const isBags = piece => piece?.waste?.bag === true || (piece?.waste?.bag === undefined && piece?.catalogId === 'SourHouse3D#yellow-bag');

// ---------- the labels ----------

/** From this many days on there is no label; in the view of the whole house only for the last OVERVIEW_DAYS. */
export const LABEL_DAYS = 3;
export const OVERVIEW_DAYS = 1;

/** Does a bin have a label in this state? */
export const hasLabel = (st, {overview = false, bags = false} = {}) => st?.days !== null && st?.days !== undefined
    && st.days <= (overview ? OVERVIEW_DAYS : LABEL_DAYS) && (!bags || st.out);

/** How far the ring around the number is closed: a third at three days, whole when it is due. */
export const ringShare = days => Math.max(0, Math.min(1, (LABEL_DAYS + 1 - days) / LABEL_DAYS));

/**
 * The rows of a label for some bins ({name, days}): one a day, the nearest first. A bin alone needs no name, it stands
 * below its label; several are told by their names: "Paper + Organic, tomorrow".
 * Each: {days, ring (the number stands in a ring), text}.
 */
export function labelRows(items) {
    const alone = items.length === 1;
    return [...new Set(items.map(i => i.days))].sort((a, b) => a - b).map(days => {
        const names = alone ? '' : [...new Set(items.filter(i => i.days === days).map(i => i.name))].join(' + ');
        const ring = days > OVERVIEW_DAYS;
        return {days, ring, text: ring ? names : [names, daysText(days)].filter(Boolean).join(', ')};
    });
}

/** About how wide a text is, in em: bold letters, wider ones outside the Latin alphabet, square ones in East Asia. */
const widthOf = text => [...text].reduce((w, c) => w + (c >= '\u2e80' ? 1.05 : c >= '\u0370' ? 0.72 : 0.62), 0);

/** The size of a label at a font size: a close guess, for laying them out without asking the page. */
export function labelSize(rows, font) {
    const width = r => (r.ring ? 2.1 : 0) + (r.text ? widthOf(r.text) + (r.ring ? 0.4 : 0) : 0);
    const bare = rows.length === 1 && rows[0].ring && !rows[0].text; // the ring is the label
    return bare ? [2.1 * font, 2.1 * font] : [(Math.max(...rows.map(width)) + 1.5) * font, (rows.reduce((h, r) => h + (r.ring ? 2.2 : 1.5), 0) + 0.5) * font];
}

/**
 * Put the labels of some bins ({name, days, x, y}: the point above each, y down; `above`: where a label of several ends
 * instead, clear of them) so that none covers another: labels that
 * would are gathered to one, over the middle of its bins. `font`: their font size; `gap`: the least space between two.
 * Returns [{items, rows, x, y (the middle of its lower edge), w, h}].
 */
export function gather(items, {font, gap = 4}) {
    const label = list => {
        const rows = labelRows(list);
        const [w, h] = labelSize(rows, font);
        return {items: list, rows, w, h, x: list.reduce((s, i) => s + i.x, 0) / list.length, y: Math.min(...list.map(i => (list.length > 1 && i.above) || i.y))};
    };
    const out = items.map(i => label([i]));
    const covers = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap && a.y - a.h - gap < b.y && b.y - b.h - gap < a.y;
    for (let i = 0; i < out.length; i++) {
        const j = out.findIndex((b, k) => k > i && covers(out[i], b));
        if (j < 0) continue;
        out[i] = label([...out[i].items, ...out[j].items]);
        out.splice(j, 1);
        i = -1; // the label has grown: look at all of them again
    }
    return out;
}
