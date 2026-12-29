/**
 * Vendored from DeArrow (GPL-3.0) - https://github.com/ajayyy/DeArrow
 * src/titles/titleFormatter.ts @ 482cf997c91efcf226e1c7852db186cc29a75474
 *
 * TypeScript types stripped with @babel/plugin-transform-typescript. Other
 * changes are marked [foxtended]: imports point at ./shim, language detection is
 * dropped and with it every async and await, which were for that alone, the
 * extension-page localisation helpers are dropped, and a pattern with \p{...} is
 * given to like() and times() as text (see shim.js).
 */
// [foxtended] File extensions on the imports: an ES module package resolves them as written.
import Config, { TitleFormatting, like, times, uRegExp } from "./shim.js";
import { acronymBlocklist, allowlistedStartOfWords, allowlistedWords, fancyTextConversions, notStartOfSentence, titleCaseNotCapitalized } from "./titleFormatterData.js";


/**
 * Useful regex expressions:
 * 
 * Characters: \p{L}
 * Upper: \p{Lu}
 * Lower: \p{Ll}
 * 
 * https://javascript.info/regexp-unicode#example-hexadecimal-numbers
 * https://util.unicode.org/UnicodeJsps/character.jsp
 */

export function formatTitleInternal(title, isCustom, titleFormatting, shouldCleanEmojis, formatCustomTitles = true, formatOriginalTitles = true) {
  if (shouldCleanEmojis) {
    title = cleanFancyText(cleanEmojis(title));
  }

  if (!formatCustomTitles && isCustom || !formatOriginalTitles && !isCustom) {
    titleFormatting = TitleFormatting.Disable;
  }

  switch (titleFormatting) {
    case TitleFormatting.CapitalizeWords:
      return toCapitalizeCase(title, isCustom);
    case TitleFormatting.TitleCase:
      return toTitleCase(title, isCustom);
    case TitleFormatting.SentenceCase:
      return toSentenceCase(title, isCustom);
    case TitleFormatting.LowerCase:
      return toLowerCaseTitle(title);
    case TitleFormatting.FirstLetterUppercase:
      return toFirstLetterUppercase(title);
    default:{
        return cleanUnformattedTitle(title);
      }
  }
}

export function toLowerCaseTitle(str) {
  const words = str.split(" ");
  const { isGreek, isTurkiq } = getLangInfo();

  let result = "";
  for (const word of words) {
    if (!isGreek && greekLetterAllowed(word)) {
      result += word + " ";
    } else {
      result += toLowerCase(word, isTurkiq) + " ";
    }
  }

  return cleanResultingTitle(result);
}

export function toFirstLetterUppercase(str) {
  const words = str.split(" ");
  const { isGreek, isTurkiq } = getLangInfo();

  let result = "";
  let index = 0;
  for (const word of words) {
    if (!isGreek && greekLetterAllowed(word)) {
      result += word + " ";
    } else if (startOfSentence(index, words) && !isNumberThenLetter(word)) {
      result += capitalizeFirstLetter(word, isTurkiq) + " ";
    } else {
      result += toLowerCase(word, isTurkiq) + " ";
    }

    index++;
  }

  return cleanResultingTitle(result);
}

export function toSentenceCase(str, isCustom) {
  const words = str.split(" ");
  const inTitleCase = isInTitleCase(words);
  const mostlyAllCaps = isMostlyAllCaps(words);
  const { isGreek, isTurkiq } = getLangInfo();

  let result = "";
  let index = 0;
  for (const word of words) {
    const trustCaps = shouldTrustCaps(mostlyAllCaps, words, index);

    if (like(word, "^[Ii]$|^[Ii]['\u2019][\\p{L}]{1,3}$")) {
      result += capitalizeFirstLetter(word, isTurkiq) + " ";
    } else if (forceKeepFormatting(word) ||
    isAcronymStrict(word) ||
    (!inTitleCase || !isWordCapitalCase(word, false)) && trustCaps && isAcronym(word) ||
    !inTitleCase && trustCaps && word.length === 1 ||
    !inTitleCase && isWordCapitalCase(word, true) ||
    isCustom && isWordCustomCapitalization(word) ||
    !isAllCaps(word) && isWordCustomCapitalization(word) ||
    !isGreek && greekLetterAllowed(word)) {
      // For custom titles, allow any not just first capital
      // For non-custom, allow any that isn't all caps
      // Trust it with capitalization
      result += word + " ";
    } else {
      if (startOfSentence(index, words) && !isNumberThenLetter(word)) {
        if (!isAllCaps(word) && isWordCustomCapitalization(word)) {
          result += word + " ";
        } else {
          result += capitalizeFirstLetter(word, isTurkiq) + " ";
        }
      } else {
        result += toLowerCase(word, isTurkiq) + " ";
      }
    }

    index++;
  }

  return cleanResultingTitle(result);
}

export function toTitleCase(str, isCustom) {
  const words = str.split(" ");
  const mostlyAllCaps = isMostlyAllCaps(words);
  const { isGreek, isTurkiq, isEnglish } = getLangInfo();

  let result = "";
  let index = 0;
  for (const word of words) {
    const processed = wordToTitleCase(word, index, words, {
      isCustom,
      mostlyAllCaps,
      isGreek,
      isTurkiq,
      isEnglish
    });

    if (processed.length > 0) {
      result += processed + " ";
    }

    index++;
  }

  return cleanResultingTitle(result);
}









function wordToTitleCase(word, index, words, params) {
  const { isCustom, mostlyAllCaps, isGreek, isTurkiq, isEnglish } = params;
  const trustCaps = shouldTrustCaps(mostlyAllCaps, words, index);

  if (forceKeepFormatting(word) ||
  isYear(word) ||
  !isGreek && greekLetterAllowed(word)) {
    return word;
  } else if (isCompoundWord(word)) {
    // If this is hyphenated or dashed, run title case on it again
    let result = "";
    let newIndex = 0;

    const wordsInWord = word.split(/([-/])/g);
    const wordsArray = words.slice(0, index).concat(word.split(/[-/]/)).concat(words.slice(index + 1));
    for (const wordInWord of wordsInWord) {
      if (wordInWord.match(/[-/]/)) {
        result += wordInWord;
      } else {
        result += wordToTitleCase(wordInWord, index + newIndex, wordsArray, {
          isCustom,
          mostlyAllCaps,
          isGreek,
          isTurkiq,
          isEnglish
        });

        newIndex++;
      }
    }

    return result;
  } else if (isCustom && isWordCustomCapitalization(word) ||
  !isAllCaps(word) && (isWordCustomCapitalization(word) || isNumberThenLetter(word))) {
    // For custom titles, allow any not just first capital
    // For non-custom, allow any that isn't all caps
    return word;
  } else if ((!Config.config?.onlyTitleCaseInEnglish || isEnglish) &&
  !startOfSentence(index, words) && !endOfSentence(index, words) &&
  listHasWord(titleCaseNotCapitalized, word.toLowerCase())) {
    // Skip lowercase check for the first word
    return toLowerCase(word, isTurkiq);
  } else if (isFirstLetterCapital(word) && (
  trustCaps && isAcronym(word) || isAcronymStrict(word))) {
    // Trust it with capitalization
    return word;
  } else {
    return capitalizeFirstLetter(word, isTurkiq);
  }
}

export function toCapitalizeCase(str, isCustom) {
  const words = str.split(" ");
  const mostlyAllCaps = isMostlyAllCaps(words);
  const { isGreek, isTurkiq } = getLangInfo();

  let result = "";
  let index = 0;
  for (const word of words) {
    const trustCaps = shouldTrustCaps(mostlyAllCaps, words, index);

    if (forceKeepFormatting(word) ||
    isYear(word) ||
    !isGreek && greekLetterAllowed(word)) {
      // For custom titles, allow any not just first capital
      // For non-custom, allow any that isn't all caps
      // Trust it with capitalization
      result += word + " ";
    } else if (isCompoundWord(word)) {
      // If this is hyphenated or dashed, capitalize each part
      const wordsInWord = word.split(/([-/])/g);
      for (const wordInWord of wordsInWord) {
        if (wordInWord.match(/[-/]/)) {
          result += wordInWord;
        } else {
          result += capitalizeFirstLetter(wordInWord, isTurkiq);
        }
      }

      result += " ";
    } else if (isCustom && isWordCustomCapitalization(word) ||
    !isAllCaps(word) && isWordCustomCapitalization(word) ||
    isFirstLetterCapital(word) && (
    trustCaps && isAcronym(word) || isAcronymStrict(word))) {
      // For custom titles, allow any not just first capital
      // For non-custom, allow any that isn't all caps
      // Trust it with capitalization
      result += word + " ";
    } else {
      result += capitalizeFirstLetter(word, isTurkiq) + " ";
    }

    index++;
  }

  return cleanResultingTitle(result);
}

export function isInTitleCase(words) {
  let first = true;
  let capitalCount = 0;
  for (const word of words) {
    const isCaptial = isFirstLetterCapital(word);

    if (!first &&
    !isCaptial &&
    !doesStartWithNonLetter(word) &&
    !isAllCaps(word) &&
    !listHasWord(titleCaseNotCapitalized, word) &&
    word.length > 3) {
      // At least one extra word is lower case, probably not title case
      return false;
    }

    if (isCaptial) {
      capitalCount++;
    }

    first = false;
  }

  return capitalCount > 0;
}

function shouldTrustCaps(mostlyAllCaps, words, index) {
  return !mostlyAllCaps &&
  !(isAllCaps(words[index - 1]) && !forceKeepFormatting(words[index - 1]) ||
  isAllCaps(words[index + 1]) && !forceKeepFormatting(words[index + 1]));
}

export function isMostlyAllCaps(words) {
  let count = 0;
  for (const word of words) {
    // Has at least one char and is upper case
    if (isAllCaps(word)) {
      count++;
    }
  }

  return count > words.length * 0.5;
}

/**
 * Has at least one char and is upper case
 */
function isAllCaps(word) {
  return !!word && like(word, "[\\p{L}]") &&
  word.toUpperCase() === word &&
  !isAcronymStrict(word) &&
  !like(word, "^[\\p{L}]{1,3}[-~\u2014]"); // USB-C not all caps, HANDS-ON is
}

export function capitalizeFirstLetter(word, isTurkiq) {
  let result = "";

  if (startsWithEmojiLetter(word)) {
    // Emoji letter is already "capitalized"
    return toLowerCase(word, isTurkiq);
  }

  for (const char of word) {
    if (like(char, "[\\p{L}]")) {
      // [foxtended] The rest was cut from a list of the word's code points: it is what follows this one.
      return result + toUpperCase(char, isTurkiq) + toLowerCase(word.substring(result.length + char.length), isTurkiq);
    }
    result += char;
  }

  return result;
}

function isWordCapitalCase(word, allowSingleWords) {
  const regex = allowSingleWords ? "^[^\\p{L}]*[\\p{Lu}][^\\p{Lu}]*$" : "^[^\\p{L}]*[\\p{Lu}][^\\p{Lu}]+$";
  const compoundSections = word.split(/[-/]/);
  return like(word, regex) || compoundSections.length > 1 && word.split(/[-/]/).every((w) => like(w, regex));
}

function startsWithEmojiLetter(word) {
  return like(word, "^[^\\p{L}]*[\uD83C\uDD70\uD83C\uDD8E\uD83C\uDD71\uD83C\uDD91\uD83C\uDD7E][^\\p{Lu}]+$");
}

/**
 * Not just capital at start
 */
export function isWordCustomCapitalization(word) {
  if (isCompoundWord(word)) {
    return word.split(/[-/]/).some((w) => isWordCustomCapitalization(w));
  }

  const capitalNumber = times(word, "[\\p{Lu}]");
  return capitalNumber > 1 || capitalNumber === 1 && !isFirstLetterCapital(word);
}

function isCompoundWord(word) {
  return !!word.match(/.-.|.\/./);
}

/**
 * 3rd, 45th
 */
function isNumberThenLetter(word) {
  return like(word, "^[\u300C\u3008\u300A\u3010\u3014\u2997\u300E\u3016\u3018<({[\"'\u2018]*[0-9]+[\\p{L}][\u3019\u3017\u300F\u2998\u3015\u3011\u300B\u3009\u300D)}\\]\"']*");
}

function doesStartWithNonLetter(word) {
  return like(word, "^[^\\p{L}]");
}

function isYear(word) {
  return !!word.match(/^[「〈《【〔⦗『〖〘<({["'‘]*[0-9]{2,4}'?s[〙〗』⦘〕】》〉」)}\]"']*$/);
}

function isFirstLetterCapital(word) {
  return like(word, "^[^\\p{L}]*[\\p{Lu}]");
}

function forceKeepFormatting(word, ignorePunctuation = true) {
  let result = !!word.match(/^>/) ||
  listHasWord(allowlistedWords, word) ||
  listHasStartOfWord(allowlistedStartOfWords, word);

  if (ignorePunctuation) {
    const withoutPunctuation = word.replace(/[:?.!+\]]+$|^[[+:/]+/, "");
    if (word !== withoutPunctuation) {
      result ||= listHasWord(allowlistedWords, withoutPunctuation) ||
      listHasStartOfWord(allowlistedStartOfWords, word);
    }
  }

  // Allow hashtags
  if (word.startsWith("#") && !isAllCaps(word)) {
    return true;
  }

  // Don't capitalize subreddits
  if (word.startsWith("r/")) {
    return true;
  }

  return result;
}

/**
 * Allow mathematical greek symbols
 */
function greekLetterAllowed(word) {
  return !!word.match(/[Ͱ-Ͽ]/);
}

function toLowerCase(word, isTurkiq) {
  if (isTurkiq || word.match(/ı|İ/u)) {
    return word.toLocaleLowerCase("tr-TR");
  } else {
    return word.toLowerCase();
  }
}

function toUpperCase(word, isTurkiq) {
  if (isTurkiq || word.match(/ı|İ/u)) {
    return word.toLocaleUpperCase("az-AZ");
  } else {
    return word.toUpperCase();
  }
}

// [foxtended] No language detection on the TV: cld3 is a large wasm module and
// chrome.i18n does not exist here. Every title is treated as English.
function getLangInfo() {
  return { isGreek: false, isTurkiq: false, isEnglish: true };
}

export function isAcronym(word) {
  // 2 - 3 chars, or has dots after each letter except last word
  // U.S.A allowed
  // US allowed
  return (word.length <= 3 || countLetters(word) <= 3) &&
  word.length > 1 && isAllCaps(word) && !listHasWord(acronymBlocklist, word.toLowerCase()) ||
  isAcronymStrict(word);
}

function countLetters(word) {
  return times(word, "[\\p{L}]");
}

export function isAcronymStrict(word) {
  // U.S.A allowed
  return like(word, "^[^\\p{L}]*(\\S\\.)+(\\S)?$");
}

function startOfSentence(index, words) {
  return index === 0 || isDelimeter(words[index - 1]);
}

function endOfSentence(index, words) {
  return index === words.length - 1 ||
  isDelimeter(words[index]) // "word!" counts as delimeter
  || !!words[index + 1] && isEntirelyDelimeter(words[index + 1]);
}

function isEntirelyDelimeter(word) {
  return word.match(/^[-:;~—–|]$/) !== null;
}

function isDelimeter(word) {
  return (isEntirelyDelimeter(word) ||
  word.match(/[:?.!\]]$/) !== null) &&
  !listHasWord(allowlistedWords, word) &&
  !listHasWord(notStartOfSentence, word.toLowerCase()) && (
  !isAcronymStrict(word) || !word.endsWith("."));
}

export function cleanResultingTitle(title) {
  return cleanUnformattedTitle(cleanPunctuation(title));
}

function cleanUnformattedTitle(title) {
  return title.replace(/(^|\s)>(\S)/g, "$1$2").trim();
}

function cleanWordPunctuation(title) {
  const words = title.trim().split(" ");
  if (words.length > 0 && (
  forceKeepFormatting(words[words.length - 1], false) ||
  isAcronymStrict(words[words.length - 1]) && words[words.length - 1].endsWith("."))) {
    return title;
  }

  let toTrim = 0;
  let questionMarkCount = 0;
  for (let i = title.length - 1; i >= 0; i--) {
    toTrim = i;

    if (title[i] === "?") {
      questionMarkCount++;
    } else if (title[i] !== "!" && title[i] !== "." && title[i] !== " ") {
      break;
    }
  }

  let cleanTitle = toTrim === title.length ? title : title.substring(0, toTrim + 1);
  if (questionMarkCount > 0) {
    cleanTitle += "?";
  }

  return cleanTitle;
}

export function cleanPunctuation(title) {
  title = cleanWordPunctuation(title);
  const words = title.split(" ");

  let result = "";
  let index = 0;
  for (let word of words) {
    if (!forceKeepFormatting(word, false) &&
    index !== words.length - 1) {// Last already handled
      if (word.includes("?")) {
        word = cleanWordPunctuation(word);
      } else if (word.match(/[!]+$/)) {
        if (words.length > index + 1 && !isDelimeter(words[index + 1])) {
          // Insert a period instead
          word = cleanWordPunctuation(word) + ". ";
        } else {
          word = cleanWordPunctuation(word);
        }
      }
    }

    word = word.trim();
    if (word.trim().length > 0) {
      result += word + " ";
    }

    index++;
  }

  return result.trim();
}

export function cleanEmojis(title) {
  // [foxtended] Most titles have none, and the patterns take V8 milliseconds to make ready: \p{Extended_Pictographic}
  // has \u00A9, \u00AE, characters from \u203C to \u3299 and ones from U+1F000 on.
  if (!/[\u00A9\u00AE\u203C-\u3299\uD83C-\uD83F]/.test(title)) return title.trim() || title;

  // \uFE0F is the emoji variation selector, it comes after non colored symbols to turn them into emojis
  // \uFE0E is similar but makes colored emojis into non colored ones
  // \u200D is the zero width joiner, it joins emojis together

  // [foxtended] The group after each emoji was (?:\uFE0F?\uFE0E?\p{Emoji_Modifier}?\u200D?)*:
  // the same strings, but a run of emoji joined with a selector and a joiner
  // could be split in two ways at each, and the time doubled with every one.
  const cleaned = title
  // Clear extra spaces between emoji "words"
  .replace(uRegExp(" ((?=\\p{Extended_Pictographic}|\u2606)(?=[^\uD83C\uDD70\uD83C\uDD8E\uD83C\uDD71\uD83C\uDD91\uD83C\uDD7E])\\S(?:[\\uFE0F\\uFE0E\\u200D]|\\p{Emoji_Modifier})*)+(?= )", "ug"), "")
  // Emojis in between letters should be spaces, varient selector is allowed before to allow B emoji
  .replace(uRegExp("(\\p{L}|[\\uFE0F\\uFE0E\uD83C\uDD8E\uD83C\uDD91])(?:(?=\\p{Extended_Pictographic}|\u2606)(?=[^\uD83C\uDD70\uD83C\uDD8E\uD83C\uDD71\uD83C\uDD91\uD83C\uDD7E])\\S(?:[\\uFE0F\\uFE0E\\u200D]|\\p{Emoji_Modifier})*)+(?=\\p{L}|[\uD83C\uDD70\uD83C\uDD8E\uD83C\uDD71\uD83C\uDD91\uD83C\uDD7E])", "ug"), "$1 ").
  replace(uRegExp("(?=\\p{Extended_Pictographic}|\u2606)(?=[^\uD83C\uDD70\uD83C\uDD8E\uD83C\uDD71\uD83C\uDD91\uD83C\uDD7E])\\S(?:[\\uFE0F\\uFE0E\\u200D]|\\p{Emoji_Modifier})*", "ug"), "").
  trim();

  if (cleaned.length > 0) {
    return cleaned;
  } else {
    return title;
  }
}

export function cleanFancyText(title) {
  // [foxtended] The first fancy letter is \u00AA.
  if (!/[^\x00-\xA9]/.test(title)) return title.trim();

  const replacementsNeeded = new Set();
  for (const character of title) {
    const match = fancyTextConversions.get(character);
    if (match) {
      replacementsNeeded.add([character, match]);
    }
  }

  for (const replacement of replacementsNeeded) {
    // Allow emoji variation selectors on either side of the replacement character
    // Supports emojis such as 🅱️
    title = title.replace(new RegExp(`[\u{fe00}-\u{fe0f}\u{e0100}-\u{e01ef}]?${replacement[0]}[\u{fe00}-\u{fe0f}\u{e0100}-\u{e01ef}]?`,
    "ug"), replacement[1]);
  }

  return title.trim();
}

function listHasWord(list, word) {
  return list.has(word.replace(/[[「〈《【〔⦗『〖〘<({:〙〗』⦘〕】》〉」)}\]]/g, ""));
}

function listHasStartOfWord(list, word) {
  word = word.replace(/[[「〈《【〔⦗『〖〘<({:〙〗』⦘〕】》〉」)}\]]/g, "");

  // [foxtended] Was a loop over the list: all but "osu!" end with their only "_",
  // so what a word has up to its first one is looked up.
  return word.startsWith("osu!") || list.has(word.substring(0, word.indexOf("_") + 1));
}

// [foxtended] localizeHtmlPageWithFormatting / getLocalizedMessageWithFormatting
// removed: they localise the extension's own option pages via chrome.i18n.