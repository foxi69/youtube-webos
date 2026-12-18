// DeArrow's title formatter (src/vendor/dearrow, GPL-3.0). It needs \p{...} in
// regular expressions, which Chrome 64 brought (webOS 5): older TVs have Title
// Case alone, from formatter-titlecase.js.
import { formatTitleInternal as formatAll } from '../vendor/dearrow/titleFormatter.js';
import { TitleFormatting as AllFormats, unicodeRegExpSupported } from '../vendor/dearrow/shim.js';
import { formatTitleInternal as formatTitleCase, TitleFormatting as TitleCaseOnly } from './formatter-titlecase.js';

export const formatTitleInternal = unicodeRegExpSupported ? formatAll : formatTitleCase;

/** The formats this TV can run. */
export const TitleFormatting = unicodeRegExpSupported ? AllFormats : TitleCaseOnly;
