/**
 * [foxtended] Stand-ins for the DeArrow extension modules that titleFormatter.js
 * imports, and the patterns it asks a word with. Only formatTitleInternal() is
 * called from here, and it takes every setting as an argument, so the settings
 * just need to exist.
 */
export const TitleFormatting = {
  Disable: -1,
  CapitalizeWords: 0,
  TitleCase: 1,
  SentenceCase: 2,
  LowerCase: 3,
  FirstLetterUppercase: 4
};

const Config = { config: { onlyTitleCaseInEnglish: false } };
export default Config;

/**
 * [foxtended] The formatter's \p{...} regexes are built from strings at runtime.
 * As literals, Babel expands them into enormous character classes
 * (~200 KB); browsers without \p{Extended_Pictographic} (webOS 5 and below;
 * \p{...} itself is Chrome 64) can't run them, so formatter.js uses the Title
 * Case one there.
 */
export const unicodeRegExpSupported = (() => {
  try {
    new RegExp('[\\p{L}\\p{Extended_Pictographic}]', 'u');
    return true;
  } catch {
    return false;
  }
})();

const regExpCache = new Map();
/** The pattern, made once; replace() and match() start a shared global one at the first character each time. */
export function uRegExp(source, flags) {
  const key = flags + source;
  let re = regExpCache.get(key);
  if (!re) regExpCache.set(key, (re = new RegExp(source, flags)));
  return re;
}

// [foxtended] A pattern with \p{L} or \p{Lu} costs V8 milliseconds the first
// times it runs, once for every pattern, and DeArrow has a dozen: tens of
// milliseconds for the first titles. A word is asked in plain letters instead:
// outside ASCII every capital letter is an "A" to the pattern and every other
// letter an "a", so [A-Z] and [A-Za-z] find in it what \p{Lu} and \p{L} would.
// The two are asked of a letter outside ASCII alone, and all else stays as written:
// quotes, dashes and the like too, \u2000 to \u206F, which has no letters.
const plainShape = (char) => (uRegExp('\\p{Lu}', 'u').test(char) ? 'A' : uRegExp('\\p{L}', 'u').test(char) ? 'a' : char);

// The last word outside ASCII and its shape: a word is asked several things in a row.
let shapedWord = '';
let shape = '';

function shapeOf(word) {
  if (!/[^\x00-\x7f\u2000-\u206f]/.test(word)) return word;
  if (word !== shapedWord) {
    shape = word.replace(/[\ud800-\udbff][\udc00-\udfff]|[^\x00-\x7f]/g, plainShape);
    shapedWord = word;
  }
  return shape;
}

const plainPatterns = new Map();
function plainPattern(source) {
  let re = plainPatterns.get(source);
  if (!re) {
    re = new RegExp(source.replace(/\\p\{Lu\}/g, 'A-Z').replace(/\\p\{L\}/g, 'A-Za-z'), 'gu');
    plainPatterns.set(source, re);
  }
  return re;
}

/** Whether a word matches a pattern of DeArrow's; \p{L} and \p{Lu} in it stand in a class ([...]). */
export const like = (word, source) => shapeOf(word).search(plainPattern(source)) !== -1;

/** How many times it does. */
export const times = (word, source) => (shapeOf(word).match(plainPattern(source)) || []).length;
