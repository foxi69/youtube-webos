/**
 * [foxtended] Stand-ins for the DeArrow extension modules that titleFormatter.js
 * imports. Only formatTitleInternal() is called from here, and it takes every
 * setting as an argument, so these just need to exist.
 */
export const TitleFormatting = {
  Disable: -1,
  CapitalizeWords: 0,
  TitleCase: 1,
  SentenceCase: 2,
  LowerCase: 3,
  FirstLetterUppercase: 4
};

const Config = { config: { onlyTitleCaseInEnglish: false, titleFormatting: TitleFormatting.Disable } };
export default Config;

export const getTitleFormatting = async () => Config.config.titleFormatting;
export const shouldCleanEmojis = async () => false;
export const chromeP = null;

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
export function uRegExp(source, flags) {
  // Global regexes carry lastIndex state, so only the others are shared.
  if (flags.indexOf('g') !== -1) return new RegExp(source, flags);
  const key = flags + source;
  let re = regExpCache.get(key);
  if (!re) regExpCache.set(key, (re = new RegExp(source, flags)));
  return re;
}
