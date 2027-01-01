// DeArrow's Title Case for webOS 3 to 5, in place of DeArrow's own formatter
// (formatter.js): a port that needs no \p{...} regular expressions
// (src/vendor/bolli, from Bolli YouTube). The other formats, language detection
// and Turkish and Greek casing are in formatter.js only.
import { toTitleCase, cleanEmojis, cleanFancyText, unmark } from '../vendor/bolli/title-format.ts';

/** The formatter's modes, as formatter.js names them: the one there is here. */
export const TitleFormatting = { Disable: -1, TitleCase: 1 };

/**
 * As formatter.js's: takes emojis and fancy letters out of `title` when asked,
 * then puts it in Title Case, or only takes the ">" markers out.
 */
export function formatTitleInternal(title, isCustom, titleFormatting, shouldCleanEmojis) {
  if (shouldCleanEmojis) title = cleanFancyText(cleanEmojis(title));
  return Promise.resolve(titleFormatting === TitleFormatting.TitleCase
    ? toTitleCase(title, isCustom)
    : unmark(title).trim());
}
