/**
 * Vendored from DeArrow (GPL-3.0) - https://github.com/ajayyy/DeArrow
 * src/titles/titleFormatterData.ts @ 482cf997c91efcf226e1c7852db186cc29a75474
 *
 * [foxtended] The lists and the letters themselves stand in
 * src/vendor/bolli/title-format.ts, which has the same ones written shorter:
 * twice in the bundle they were 28 KB more. "bell hooks" is not among them, as
 * a title is looked up word by word.
 */
import { plainOf } from "../bolli/title-format.ts";

export {
  SMALL_WORDS as titleCaseNotCapitalized,
  KEEP_WORDS as allowlistedWords,
  KEEP_STARTS as allowlistedStartOfWords,
  NOT_ACRONYMS as acronymBlocklist,
  NOT_SENTENCE_ENDS as notStartOfSentence
} from "../bolli/title-format.ts";

// [foxtended] The three letters only DeArrow has, and the code points Unicode
// leaves empty among the mathematical letters: only the other table has those.
const ONLY_HERE = { "1": "1", "\u2139": "i", "\uD83D\uDD1F": "10" };
const EMPTY = "1d455 1d49d 1d4a0 1d4a1 1d4a3 1d4a4 1d4a7 1d4a8 1d4ad 1d4ba 1d4bc 1d4c4 " +
  "1d506 1d50b 1d50c 1d515 1d51d 1d53a 1d53f 1d545 1d547 1d548 1d549 1d551";

/**
 * List based on https://github.com/gc/confusables and https://gist.github.com/ajayyy/2db5acc76fb2e0cb305b06549445e0aa
 */
export const fancyTextConversions = {
  get(character) {
    const codePoint = character.codePointAt(0);
    if (codePoint > 0xffff && EMPTY.indexOf(codePoint.toString(16)) !== -1) return undefined;
    return ONLY_HERE[character] || plainOf(character, codePoint);
  }
};
