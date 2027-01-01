/**
 * YouTube's answers on the "AI" label (youtube-ai-label.js), kept from one start
 * of the app to the next: Home shows much the same videos each time, and without
 * this each of them would be asked about again. A video found to be AI is known
 * for 30 days, so adblock.js can take it out before it is drawn. One that is
 * drawn is asked about again after a week, with the label or without: a label can
 * come and go.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const WRITE_DELAY_MS = 3000;
const AI_DAYS = 30;
const ASK_AGAIN_DAYS = 7;

/**
 * At most `max` video ids, each kept for `days`. Stored as "id:day,id:day" (the
 * day it runs out, in days since 1970), not JSON: they are read with one split.
 */
function idList(key, max, days) {
  // id -> the time it runs out; insertion order is age order.
  let entries = null;
  let writeTimer = null;

  function put(id, until) {
    entries.delete(id);
    entries.set(id, until);
    if (entries.size > max) entries.delete(entries.keys().next().value);
  }

  function load() {
    if (entries) return entries;
    entries = new Map();
    let parts = [];
    try { parts = (localStorage.getItem(key) || '').split(','); } catch { /* Storage disabled: remembered until the app closes. */ }
    const now = Date.now();
    for (let i = 0; i < parts.length; i++) {
      const sep = parts[i].lastIndexOf(':');
      const until = sep > 0 ? Number(parts[i].slice(sep + 1)) * DAY_MS : NaN;
      // Not later than a new entry would run out: a clock set back, or a file
      // written by hand, cannot keep an answer for good.
      if (until > now && until <= now + (days + 1) * DAY_MS) put(parts[i].slice(0, sep), until);
    }
    return entries;
  }

  function saveSoon() {
    if (writeTimer !== null) return;
    writeTimer = setTimeout(() => {
      writeTimer = null;
      try {
        const out = [];
        entries.forEach((until, id) => { out.push(id + ':' + Math.round(until / DAY_MS)); });
        localStorage.setItem(key, out.join(','));
      } catch { /* Storage disabled or full: remembered until the app closes. */ }
    }, WRITE_DELAY_MS);
  }

  function remove(id) {
    if (load().delete(id)) saveSoon();
  }

  return {
    remove,
    add(id) {
      load();
      put(id, Date.now() + days * DAY_MS);
      saveSoon();
    },
    /** The time until which `id` is known, or 0. */
    until(id) {
      const until = load().get(id);
      if (!until || until > Date.now()) return until || 0;
      remove(id);
      return 0;
    }
  };
}

const ai = idList('foxtended-ai-videos', 2000, AI_DAYS);
const notAi = idList('foxtended-not-ai-videos', 3000, ASK_AGAIN_DAYS);

export function isAiVideoStored(id) {
  return ai.until(id) !== 0;
}

export function keepAnswer(id, isAi) {
  (isAi ? notAi : ai).remove(id);
  (isAi ? ai : notAi).add(id);
}

/** The answer kept for `id`, as getAiLabel gives one, while it need not be asked for again, or null. */
export function keptAnswer(id) {
  let expiresAt = ai.until(id) - (AI_DAYS - ASK_AGAIN_DAYS) * DAY_MS;
  if (expiresAt > Date.now()) return { status: 'ai', expiresAt };
  expiresAt = notAi.until(id);
  return expiresAt ? { status: 'not_ai', expiresAt } : null;
}
