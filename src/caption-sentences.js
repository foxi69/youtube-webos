/**
 * Whole Sentences: automatic subtitles a sentence at a time.
 *
 * YouTube sends them as lines of single words, each with its time, that roll up
 * in one window. Here the words become one event a sentence, which YouTube's
 * player draws as it draws uploaded subtitles.
 */

// Lengths are in letters: one of Chinese, Japanese or Korean is as wide as two.
const MAX_LENGTH = 100;
const LINE_LENGTH = 50;
// The letters of YouTube's normal size that fit in a line, with some room left.
const FITTING = 68;

// How much shorter a line may be to end with a comma.
const COMMA_LETTERS = 6;

const LETTER_MS = 70; // to say one
const SILENCE_MS = 1500; // ends a sentence
const PAUSE_MS = 700; // ends one where the words come without punctuation
const SHORTEST_MS = 1200; // on the screen for less, a sentence takes the next one along
const STAY_MS = 2000; // after its last word
const BLINK_MS = 500; // a gap shorter than this is not left
const BREATH_MS = 300; // between two words, no pause yet

const WIDE = /[\u1100-\u11FF\u2E80-\uD7FF\uF900-\uFAFF\uFE30-\uFF60]/g;
// Written without blanks: Thai, Lao, Burmese, Khmer, Chinese and Japanese.
const NO_BLANKS = /[\u0E00-\u0EFF\u1000-\u109F\u1780-\u17FF\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;
// [Applause] in one piece, a line without blanks cut at its marks, else word by word.
const WORDS = /\[[^[\]]*\]|[^\s、。！，？]*[、。！，？]+[’”」』）]*|\S+/g;
const NEVER_FIRST = /^[!),.:;?’”…、。」』）！，：；？]/;

const SPEAKER = /^>>/;
// [ __ ] is a word YouTube hides, not a sound.
const SOUND = /^\[[\s_]*[^\s_\]].*\]$/;
const END = /([!.?…؟۔।。！？])["'’”»)\]」』）]*$/;
const COMMA = /[,:;—–،؛、，：；]["'’”»)\]」』）]*$/;
// Mr. Mrs. Dr. St. vs., an initial, U.S.
const SHORTENED = /^["'“‘«(]*(?:[A-HJ-Z]|(?:[A-Z]\.)+[A-Z]|[A-Z][bcdfghj-np-tv-xz]{1,2}|Prof|Gen|Capt|Sen|vs)\.$/;

const lengthOf = (text) => text.length + (text.match(WIDE) || []).length;
const endOf = (word) => word.at + word.length * LETTER_MS;

/**
 * The words of an automatic track: { text, gap (what stands before it), length,
 * at }. null for any other track, and for one that is not as expected.
 */
function wordsOf(events) {
  const words = [];
  let last = null;
  let windowId;
  let rolls = false;
  let lineAt = 0;
  // The segment at hand: its first word, its time, and when it is said by its length.
  let first = 0;
  let segAt = 0;
  let saidAt = 0;
  // Counted loops: a long video has thousands of segments, and for...of is slow in ES5.
  for (let e = 0; e < events.length; e++) {
    const event = events[e];
    if (event.id && !windowId) {
      windowId = event.id;
      continue;
    }
    if (!windowId || event.wWinId !== windowId) return null;
    if (event.aAppend) {
      if (event.segs.some((seg) => seg.utf8 !== '\n')) return null;
      rolls = true;
      continue;
    }
    if (!(event.tStartMs >= lineAt)) return null;
    lineAt = event.tStartMs;
    let lineStart = true;
    const { segs } = event;
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      if (seg.pPenId) return null;
      const text = seg.utf8 || '';
      let at = Math.max(segAt, lineAt + (seg.tOffsetMs || 0));
      // The words before were said faster than their length says.
      if (saidAt > at) {
        const rate = (at - segAt) / (saidAt - segAt);
        for (let i = first; i < words.length; i++) words[i].at = Math.round(segAt + (words[i].at - segAt) * rate);
      }
      first = words.length;
      segAt = at;
      let read = 0;
      WORDS.lastIndex = 0;
      for (let found = WORDS.exec(text); found; found = WORDS.exec(text)) {
        const word = found[0];
        const blank = found.index > read;
        // Only a segment has a time: its further words follow at the speed of talk.
        if (read) at += (found.index - read) * LETTER_MS;
        read = WORDS.lastIndex;
        const noBlanks = last && (NO_BLANKS.test(last.text.slice(-1)) || NO_BLANKS.test(word.charAt(0)));
        const gap = last && (blank || (lineStart && !noBlanks)) ? ' ' : '';
        const length = lengthOf(word);
        if (last && !gap && (!noBlanks || NEVER_FIRST.test(word))) {
          last.text += word;
          last.length += length;
        } else {
          last = { text: word, gap, length, at };
          words.push(last);
        }
        at += length * LETTER_MS;
        lineStart = false;
      }
      saidAt = at;
    }
  }
  return rolls && words.length ? words : null;
}

/** Whether a sentence ends between two words. */
function endsBetween(word, next, silence) {
  if (next.at - endOf(word) >= silence || SPEAKER.test(next.text) || SOUND.test(word.text) || SOUND.test(next.text)) return true;
  if (word.text === '♪' && next.text === '♪') return true;
  const mark = END.exec(word.text);
  if (!mark || SHORTENED.test(word.text)) return false;
  // After a dot, a small letter goes on with the sentence.
  const first = next.text.charAt(0);
  return !/[.…]/.test(mark[1]) || first === first.toUpperCase();
}

/** The sentences as [first word, last word], the long ones in parts. */
function sentencesOf(words, measure) {
  const out = [];
  const last = words.length - 1;
  // Punctuation is there when one word in 40 has an end mark; many languages come without any.
  const marks = words.filter((word) => END.test(word.text)).length;
  const silence = marks * 40 > words.length ? SILENCE_MS : PAUSE_MS;
  for (let from = 0, to = 0; from <= last; from = ++to) {
    while (to < last && (words[to + 1].at - words[from].at < SHORTEST_MS || !endsBetween(words[to], words[to + 1], silence))) to++;
    while (from < to && measure(from, to) > MAX_LENGTH) {
      const cut = bestCut(words, measure, from, to);
      out.push([from, cut]);
      from = cut + 1;
    }
    out.push([from, to]);
  }
  return out;
}

/**
 * The word a long sentence is cut after: where a pause, a mark and parts of about
 * the same length speak for it most.
 */
function bestCut(words, measure, from, to) {
  const length = measure(from, to);
  const even = length / Math.ceil(length / MAX_LENGTH);
  let best = from;
  let most = -Infinity;
  for (let i = from; i < to && measure(from, i) <= MAX_LENGTH; i++) {
    const pause = Math.max(0, Math.min(words[i + 1].at - endOf(words[i]) - BREATH_MS, 1000));
    const mark = END.test(words[i].text) ? 800 : COMMA.test(words[i].text) ? 400 : 0;
    const score = pause + mark - Math.abs(measure(from, i) - even) * 12;
    if (score > most) {
      most = score;
      best = i;
    }
  }
  return best;
}

/** The text of a sentence, in lines of about the same length; each speaker starts a new one. */
function textOf(words, measure, from, to, lineLength) {
  let text = '';
  for (let start = from, end = from; start <= to; start = ++end) {
    while (end < to && !SPEAKER.test(words[end + 1].text)) end++;
    const length = measure(start, end);
    const lines = Math.ceil(length / lineLength);
    const spare = length / lines + COMMA_LETTERS <= lineLength ? COMMA_LETTERS : 0;
    let line = 1;
    text += (text && '\n') + words[start].text;
    for (let i = start + 1; i <= end; i++) {
      // After the word nearest to an even share, or after a comma shortly before it.
      const comma = spare && COMMA.test(words[i - 1].text) ? spare : 0;
      const breaks = line < lines && measure(start, i) - words[i].length / 2 + comma > length * line / lines;
      if (breaks) line++;
      text += (breaks ? '\n' : words[i].gap) + words[i].text;
    }
  }
  return text;
}

/**
 * Rewrites an automatic track ("json3", parsed) to one event a sentence; any other
 * stays as it is. `size` is the size of YouTube's letters, 1 the normal one.
 */
export function bySentences(track, size) {
  if (!track || track.wireMagic !== 'pb3' || !Array.isArray(track.events)) return;
  const words = wordsOf(track.events);
  if (!words) return;
  const lineLength = Math.min(LINE_LENGTH, Math.floor(FITTING / size));
  // The letters before each word, so that any run of words is measured at once.
  const before = [0];
  words.forEach((word, i) => { before.push(before[i] + word.gap.length + word.length); });
  const measure = (from, to) => before[to + 1] - before[from] - words[from].gap.length;
  const sentences = sentencesOf(words, measure);
  // A style of its own, empty: the player adds the language and its direction to it. The number 0 is none to the player.
  const styles = Array.isArray(track.wsWinStyles) && track.wsWinStyles.length ? track.wsWinStyles : [{}];
  const style = styles.push({}) - 1;
  track.wsWinStyles = styles;
  track.events = sentences.map(([from, to], i) => {
    const start = words[from].at;
    const next = i + 1 < sentences.length ? words[sentences[i + 1][0]].at : Infinity;
    const end = endOf(words[to]) + STAY_MS;
    return {
      tStartMs: start,
      // Never 0, which is no end to the player.
      dDurationMs: Math.max(1, (next - end < BLINK_MS ? next : end) - start),
      wsWinStyleId: style,
      segs: [{ utf8: textOf(words, measure, from, to, lineLength) }]
    };
  });
}
