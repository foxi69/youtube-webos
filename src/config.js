import { backupWrite, backupReadAll } from './config-backup.js';

export const CONFIG_KEY = 'foxtended-configuration';

export const segmentTypes = {
  sponsor: { color: '#00d400', opacity: '0.7', name: 'sponsored' },
  intro: { color: '#00ffff', opacity: '0.7', name: 'intro' },
  outro: { color: '#0202ed', opacity: '0.7', name: 'outro' },
  interaction: { color: '#cc00ff', opacity: '0.7', name: 'interaction reminder' },
  selfpromo: { color: '#ffff00', opacity: '0.7', name: 'self-promotion' },
  musicofftopic: { color: '#ff9900', opacity: '0.7', name: 'non-music part' },
  preview: { color: '#008fd6', opacity: '0.7', name: 'recap or preview' },
  poi_highlight: { color: '#ff1684', opacity: '0.8', name: 'poi_highlight' },
  filler: { color: '#7300ff', opacity: '0.7', name: 'tangents/jokes' },
  hook: { color: '#395699', opacity: '0.7', name: 'hook/greetings' }
};

/**
 * YouTube ships two wordmarks and swaps between them based on the account's
 * Premium status. Both are the same asset family, so switching is a matter of
 * pointing at the other file and matching its intrinsic width - see
 * logo-style.js.
 */
/** Settings panel themes, in the order the Theme control and the logo cycle them. */
export const uiThemes = {
  fox: 'Fox',
  'blue-force-field': 'Blue',
  'classic-red': 'Red'
};

/**
 * Search: Upload Date - only results uploaded in this window. A filter, not a
 * sort: YouTube no longer sorts by upload date (see hooks/json-stringify.ts).
 */
export const searchUploadDateModes = {
  any: 'Any time',
  hour: 'Last hour',
  today: 'Today',
  week: 'This week',
  month: 'This month',
  year: 'This year'
};

/** Search: Duration, Type and Only (hooks/json-stringify.ts). */
export const searchDurationModes = {
  any: 'Any',
  short: 'Under 4 min',
  medium: '4 to 20 min',
  long: 'Over 20 min'
};
export const searchTypeModes = {
  any: 'Any',
  video: 'Videos',
  channel: 'Channels',
  playlist: 'Playlists',
  movie: 'Movies'
};
export const searchFeatureModes = {
  any: 'Any',
  '4k': '4K',
  hdr: 'HDR',
  live: 'Live',
  subtitles: 'Subtitles'
};

/** What the clock in the corner shows (NicholasBly/youtube-webos#126). */
export const clockModes = {
  off: 'Off',
  time: 'Time',
  datetime: 'Date and time',
  daydatetime: 'Short day, date, time',
  fulldaydatetime: 'Full day, date, time'
};

/** The hours of the clock, and of the time a video ends. */
export const clockHourModes = {
  tv: 'As the TV',
  '12h': '12 hours',
  '24h': '24 hours'
};

/** The clock's box: the see-through dark grey, or the old faint one. */
export const clockBackgroundModes = {
  glass: 'Glass',
  faint: 'Faint'
};

// Show Video Quality: a notice when a video starts, the tag under the title, or both.
export const videoQualityDisplayModes = {
  off: 'Off',
  start: 'At start',
  title: 'Under the title',
  both: 'Both'
};

/** What the time label under the seek bar adds before the duration (NicholasBly/youtube-webos#195). */
export const timeRemainingModes = {
  off: 'Off',
  remaining: 'Time left',
  end: 'Ends at',
  both: 'Both'
};

export const logoStyles = {
  default: 'As in YouTube',
  premium: 'Premium',
  hidden: 'Hidden'
};

/**
 * Max Thumbnail Quality: 'off' leaves YouTube's thumbnails as sent; the others
 * are how far above them it reaches.
 *
 * 'safe'    - only ever emit a derivative already known to exist, so a tile can
 *             never land on a 404. Upgrades past that arrive once verified.
 * 'eager'   - go straight to maxresdefault. Sharpest first paint, but videos
 *             with no maxres show a grey box until the correction lands.
 * 'sd'      - 'eager' semantics, but never reaches past sddefault (640x480):
 *             about a quarter of the decode work of maxres per tile, and drawn
 *             from the first frame, so a new tile is never swapped from a lower
 *             rung; the rare video with no sddefault shows a grey box until the
 *             correction lands, and no probe or correction runs while the
 *             remote's arrow keys are moving. The choice for smooth row-to-row
 *             navigation.
 */
export const thumbnailQualityModes = {
  off: 'Off',
  safe: 'Original',
  eager: 'Fast',
  sd: 'Smooth'
};

export const shortcutActions = {
  none: 'None',
  refresh_page: 'Reload the page',
  chapter_skip: 'Next chapter',
  chapter_skip_prev: 'Previous chapter',
  chapter_list: 'Show chapters',
  sb_skip_prev: 'Back to the last skipped part',
  seek_15_fwd: 'Fast forward',
  seek_15_back: 'Rewind',
  play_pause: 'Play or pause',
  toggle_subs: 'Subtitles',
  toggle_comments: 'Comments',
  toggle_description: 'Description',
  save_to_playlist: 'Save or Watch later',
  oled_toggle: 'Black screen',
  sleep_timer: 'Sleep timer',
  audio_only: 'Sound only',
  video_zoom: 'Zoom',
  repeat_video: 'Repeat the video',
  stop_after_video: 'Stop after this video',
  sb_manual_skip: 'Skip or go to highlight',
  sb_whitelist_channel: 'Never skip on this channel',
  jump_to_live: 'Jump to live',
  next_video: 'Next video',
  toggle_stats: 'Stats for nerds',
  config_menu: 'Open settings',
  speed_up: 'Speed up',
  speed_down: 'Speed down',
  speed_reset: 'Speed back to 1x',
  speed_toggle: 'Speed 1x or last',
  speed_1_25: 'Speed 1.25x',
  speed_1_5: 'Speed 1.5x',
  speed_1_75: 'Speed 1.75x',
  speed_2: 'Speed 2x',
  like_video: 'Like',
  queue_add: 'Add to the queue',
  queue_list: 'Show the queue',
  queue_next: 'Next in queue',
  queue_clear: 'Clear the queue',
  long_press_menu: 'Long-press menu',
  open_subscriptions: 'Open Subscriptions',
  open_history: 'Open History',
  open_watch_later: 'Open Watch later',
  continue_video: 'Continue the last video'
};

/** Buttons only some remotes have, by their key codes. Not every TV passes them on to apps. */
export const otherKeys = { 33: 'P+', 34: 'P-', 413: 'Stop', 457: 'Info', 1056: 'List', 458: 'Guide' };

/** What a colour key can do outside a video. ui.js adds None and the actions that work there. */
export const outsideActions = { same: 'Same as in a video' };

export const sbModes = {
  auto_skip: 'Skip',
  manual_skip: 'Ask first',
  seek_bar: 'Show in seek bar',
  disable: 'Off'
};

export const sbModesHighlight = {
  auto_skip: 'Go straight to it',
  ask: 'Ask when it loads',
  seek_bar: 'Show in seek bar',
  disable: 'Off'
};

/**
 * Video Previews: Default leaves YouTube's own previews setting alone, the
 * others force it off or on (auto-login.js), at once: YouTube reads it as each
 * preview starts. Without sound also mutes them (mute-previews.js).
 */
export const videoPreviewModes = {
  default: 'As in YouTube',
  off: 'Off',
  muted: 'Without sound',
  sound: 'With sound'
};

/** The page the app opens on (start-page.js). */
/** Thumbnail Size (tile-size.js): 100% is YouTube's own. */
export const tileSizeModes = { 100: '100%', 90: '90%', 80: '80%', 70: '70%', 60: '60%' };
export const thumbnailTextModes = { scaled: 'With the thumbnail', full: 'Full size' };

export const startPageModes = {
  home: 'Home',
  subscriptions: 'Subscriptions',
  library: 'Library',
  history: 'History'
};

/**
 * Subtitles When a Video Starts (Player): as YouTube turns them on, off
 * (YouTube's default track dropped from the player response), or the
 * Auto-Translate Subtitles language only (YouTube's default dropped too, while
 * a language is set; where the translation cannot be had, none).
 */
export const subtitlesAtStartModes = {
  youtube: 'As in YouTube',
  off: 'Off',
  translated: 'Translated'
};

/**
 * AI Videos (Filters): the videos YouTube labels "AI" are shown as they are,
 * marked with a badge, or removed (Remove needs Ad Blocking).
 */
export const aiVideoModes = {
  show: 'Shown',
  mark: 'Marked',
  remove: 'Hidden'
};

/**
 * Hide Videos Shorter Than, in minutes. The keys are strings, as the panel's
 * cycle rows store them; '0' is off.
 */
export const minVideoLengthModes = {
  0: 'Off',
  1: '1 min',
  2: '2 min',
  3: '3 min',
  5: '5 min',
  10: '10 min',
  20: '20 min'
};

/**
 * Hide Videos Older Than, in days, from the "2 years ago" on the tile
 * (feed-filters.js itemAgeDays). '0' is off.
 */
export const maxVideoAgeModes = {
  0: 'Off',
  7: '1 week',
  30: '1 month',
  90: '3 months',
  180: '6 months',
  365: '1 year',
  730: '2 years'
};

/**
 * Force Max Quality: Off (YouTube picks), Max (the best level the video has)
 * or the best level up to a number of lines (adblock.js drops the formats
 * above it). The keys are not bare numbers, which an object lists first.
 */
export const forceQualityModes = {
  off: 'Off',
  max: 'Max',
  up2160: 'Up to 2160p',
  up1440: 'Up to 1440p',
  up1080: 'Up to 1080p',
  up720: 'Up to 720p',
  up480: 'Up to 480p'
};

/** The lines a Force Max Quality mode stops at: 0 for Off and Max. */
/** Force Max Quality on: a mode of forceQualityModes other than Off (an unknown one stored, say by a later build, is Off). */
export function forceQualityOn(mode) {
  return mode !== 'off' && Object.prototype.hasOwnProperty.call(forceQualityModes, mode);
}

export function forceQualityLines(mode) {
  // Only a limit of the list: an unknown one (up360, say) caps nothing.
  if (!Object.prototype.hasOwnProperty.call(forceQualityModes, mode)) return 0;
  const match = /^up(\d+)$/.exec(String(mode));
  return match ? Number(match[1]) : 0;
}

/** Ignore Segments Shorter Than, in seconds ('0': off). */
export const sbMinSegmentLengthModes = {
  0: 'Off',
  1: '1 s',
  2: '2 s',
  3: '3 s',
  5: '5 s',
  10: '10 s'
};

/**
 * Subtitle Delay (caption-style.js), in milliseconds: m = earlier, p = later.
 * Not bare numbers as keys: an object lists those first, out of order.
 */
export const subtitleDelayModes = {
  m2000: '2 s earlier',
  m1000: '1 s earlier',
  m500: '0.5 s earlier',
  m250: '0.25 s earlier',
  off: 'Off',
  p250: '0.25 s later',
  p500: '0.5 s later',
  p1000: '1 s later',
  p2000: '2 s later'
};

/** A Subtitle Delay mode in milliseconds (negative: earlier); 0 for Off. */
export function subtitleDelayMs(mode) {
  const match = /^([mp])(\d+)$/.exec(String(mode));
  if (!match) return 0;
  return (match[1] === 'm' ? -1 : 1) * Number(match[2]);
}

/** Subtitle Text Colour (subtitle-look.js). */
export const subtitleTextColorModes = {
  default: 'As in YouTube',
  white: 'White',
  lightGrey: 'Light grey',
  grey: 'Grey',
  darkGrey: 'Dark grey',
  yellow: 'Yellow',
  orange: 'Orange',
  red: 'Red',
  lightRed: 'Light red'
};

/** Subtitle Outline (subtitle-look.js). */
export const subtitleOutlineModes = {
  default: 'As in YouTube',
  soft: 'Soft',
  sharp: 'Sharp',
  bold: 'Bold'
};

/** Subtitle Background (subtitle-look.js). */
export const subtitleBackgroundModes = {
  default: 'As in YouTube',
  none: 'None',
  black50: 'Black 50%',
  black75: 'Black 75%',
  black100: 'Black 100%'
};

/** Subtitle Opacity (subtitle-look.js): 100% to 5%. */
export const subtitleOpacityModes = { default: '100%' };
for (let pct = 95; pct >= 5; pct -= 5) subtitleOpacityModes[`p${pct}`] = `${pct}%`;

/** Video Zoom (video-zoom.js): Fit shows the whole picture, Fill crops it to fill the screen. */
export const videoZoomModes = {
  fit: 'Fit',
  fill: 'Fill'
};

/** Subtitle Position (caption-style.js). */
export const subtitlePositionModes = {
  default: 'Normal',
  raised: 'Higher',
  high: 'Highest'
};

/** Left/Right Seek Step, in seconds while the player controls are hidden. '0': YouTube's own. */
export const seekStepModes = {
  0: 'As in YouTube',
  5: '5 s',
  10: '10 s',
  15: '15 s',
  30: '30 s',
  60: '60 s'
};

/**
 * Force Video Codec.
 *
 * 'auto' leaves the player and the server to negotiate, which is what the app
 * has always done. Everything else narrows what the player will accept - see
 * force-codec.js. 'no_av1' is kept separate from 'vp9' because opting out of
 * AV1 (issue #143) should not also cost a set its AVC fallback.
 */
export const videoCodecModes = {
  auto: 'Auto',
  av1: 'AV1',
  vp9: 'VP9',
  avc: 'AVC',
  hevc: 'HEVC',
  no_av1: 'Avoid AV1'
};

// DeArrow title-cases by default only when the browser is in English, as the extension does.
const isEnglishUI = typeof navigator !== 'undefined' && /^en\b/i.test(navigator.language || '');

/** DeArrow's title formatting, in the extension's order (dearrow/titles.js). */
export const dearrowTitleFormats = {
  disable: 'As written',
  title_case: 'Title Case',
  sentence_case: 'Sentence case',
  lower_case: 'lower case',
  first_letter_uppercase: 'First letter',
  capitalize_words: 'Every Word'
};

/**
 * What DeArrow shows for a video nobody submitted a thumbnail for. 'random', the
 * extension's default, is a frame the DeArrow thumbnail server renders on demand
 * (YouTube's start frame stands in until it has); start, middle and end are
 * YouTube's own auto-generated frames (hq1, hq2, hq3).
 */
export const dearrowThumbnailFallbacks = {
  random: 'Random frame',
  start: 'Start frame',
  middle: 'Middle frame',
  end: 'End frame',
  original: "YouTube's own",
  blank: 'Blank'
};

const configOptions = new Map([
  ['uiTheme', { default: 'fox', desc: 'Colours' }],
  // Set once the Fox theme has been made the default for an existing install,
  // so a later switch back to blue or red sticks. Not shown in the panel.
  ['foxThemeApplied', { default: false, desc: 'Fox theme applied once' }],
  ['enableAdBlock', { default: true, desc: 'Ads' }],
  ['enableTrackingBlock', { default: false, desc: 'Less tracking' }],
  // Off until switched on: every video opened sends its id to
  // returnyoutubedislikeapi.com, a third party.
  ['enableReturnYouTubeDislike', { default: false, desc: 'Dislike count' }],
  ['thumbnailQuality', { default: 'off', desc: 'Sharper thumbnails' }],
  ['removeGlobalShorts', { default: false, desc: 'Shorts' }],
  ['removeLiveVideos', { default: false, desc: 'Live videos' }],
  ['removeUpcomingVideos', { default: false, desc: 'Upcoming videos' }],
  ['removeMembersOnly', { default: false, desc: 'Members-only videos' }],
  ['aiVideos', { default: 'show', desc: 'AI videos' }],
  ['removeTopLiveGames', { default: false, desc: 'Top live games' }],
  // YouTube's generated Mix playlists (feed-filters.js isMixItem).
  ['removeMixes', { default: false, desc: 'Mixes' }],
  ['removeMostRelevant', { default: false, desc: '"Most relevant" row' }],
  // The rows under a playing video (NicholasBly/youtube-webos#207).
  ['hideRecommendedVideos', { default: false, desc: 'Videos under the player' }],
  // Feed filters (feed-filters.js). Like the filters above, they need Ad Blocking on.
  ['hideWatchedVideos', { default: false, desc: 'Watched videos' }],
  ['minVideoLength', { default: '0', desc: 'Shorter than' }],
  ['maxVideoAge', { default: '0', desc: 'Older than' }],
  ['hideDuplicateVideos', { default: false, desc: 'Repeated videos' }],
  // Names as YouTube shows them; compared without case.
  ['blockedChannels', { default: [], desc: 'Blocked channels' }],
  ['blockedKeywords', { default: [], desc: 'Words in the title' }],
  ['enableSponsorBlock', { default: true, desc: 'SponsorBlock' }],
  ['enableMutedSegments', { default: false, desc: 'Parts that only mute' }],
  ['sbPeriodicRefresh', { default: true, desc: 'Look for new parts' }],
  ['skipSegmentsOnce', { default: false, desc: 'Skip only once' }],
  ['sbFullVideoLabel', { default: false, desc: 'Mark all-ad videos' }],
  ['sbShowTimeWithSkips', { default: false, desc: 'Length without skips' }],
  // Segments shorter than this, in seconds, are not skipped or muted ('0': all are).
  ['sbMinSegmentLength', { default: '0', desc: 'Leave parts under' }],
  // Skip to Next/Previous Chapter on a video without chapters: SponsorBlock's (ui.js).
  ['sbCommunityChapters', { default: true, desc: "Viewers' chapters" }],
  // Channel names, compared without case: nothing is skipped on their videos.
  ['sbWhitelistChannels', { default: [], desc: 'Never skip on' }],
  // Off until switched on: a third party learns which segments were skipped.
  ['sbReportSkips', { default: false, desc: 'Count my skips' }],
  // The time skipping saved, in seconds, and the number of skips. Not shown as settings.
  ['sbTimeSaved', { default: 0, desc: 'SponsorBlock time saved' }],
  ['sbSkipCount', { default: 0, desc: 'SponsorBlock skips' }],
  ['sbMode_sponsor', { default: 'auto_skip', desc: 'Sponsor' }],
  ['sbMode_intro', { default: 'auto_skip', desc: 'Intro' }],
  ['sbMode_outro', { default: 'auto_skip', desc: 'Credits' }],
  ['sbMode_interaction', { default: 'auto_skip', desc: '"Like and subscribe"' }],
  ['sbMode_selfpromo', { default: 'auto_skip', desc: 'Self-promotion' }],
  ['sbMode_musicofftopic', { default: 'auto_skip', desc: 'Talk in a music video' }],
  ['sbMode_preview', { default: 'seek_bar', desc: 'Preview or recap' }],
  ['sbMode_filler', { default: 'seek_bar', desc: 'Filler' }],
  ['sbMode_hook', { default: 'seek_bar', desc: 'Hook or greeting' }],
  ['sbMode_highlight', { default: 'seek_bar', desc: 'Highlight' }],
  ['hideEndcards', { default: false, desc: 'End cards' }],
  ['hidePromoButtons', { default: false, desc: 'Ask, Thanks, Shopping' }],
  // The chat taken out of a live stream's page, so that YouTube never loads it (adblock.js).
  ['hideLiveChat', { default: false, desc: 'Live chat' }],
  // ui.js: the comments panel at the end of a watched video, autoplay off only.
  ['openCommentsAtEnd', { default: false, desc: 'Comments at the end' }],
  // The player responses say whether subtitles start on; this says off.
  ['subtitlesAtStart', { default: 'youtube', desc: 'When a video starts' }],
  // subtitle-translate.js: with Translated, a video already in the target language starts without subtitles.
  ['noSubtitlesSpokenLanguage', { default: false, desc: 'None if it is spoken' }],
  // Drops the dubbed audio tracks from the player response, so the original plays.
  ['forceOriginalAudio', { default: false, desc: 'Original language' }],
  // audio-only.js: Audio-Only Mode asks the player for the sound alone.
  ['audioOnlyStream', { default: false, desc: 'Sound only saves data' }],
  // caption-style.js: the subtitles lifted above where YouTube puts them.
  ['videoZoom', { default: 'fit', desc: 'Zoom' }],
  // YouTube's own "squeezeback" beside a side menu (player-animation.js).
  ['shrinkVideoBesideMenus', { default: false, desc: 'Shrink beside menus' }],
  // search-over-video.js
  ['searchOverVideo', { default: false, desc: 'Search over the video' }],
  ['subtitlePosition', { default: 'default', desc: 'Position' }],
  // caption-style.js: the subtitles' times moved (subtitleDelayModes).
  ['subtitleDelay', { default: 'off', desc: 'Delay' }],
  // subtitle-look.js: colour, outline and background of the subtitles.
  ['subtitleTextColor', { default: 'default', desc: 'Colour' }],
  ['subtitleOutline', { default: 'default', desc: 'Outline' }],
  ['subtitleBackground', { default: 'default', desc: 'Background' }],
  ['subtitleOpacity', { default: 'default', desc: 'Strength' }],
  // caption-style.js: YouTube's own caption style record, kept. Not shown in the panel.
  ['captionStyleBackup', { default: {}, desc: 'Subtitle style kept' }],
  ['seekStep', { default: '0', desc: 'Left and Right jump' }],
  // Remaining time and/or the wall-clock end time beside the duration.
  ['timeRemainingMode', { default: 'off', desc: 'Time left' }],
  // YouTube's "most replayed" curve above the seek bar (most-replayed.js).
  ['showMostReplayed', { default: false, desc: 'Most replayed graph' }],
  ['enableScrollSeek', { default: false, desc: 'Wheel seeks' }],
  ['enableAutoLogin', { default: true, desc: 'Skip the questions' }],
  ['autoSelectAccount', { default: true, desc: 'Sign in by itself' }],
  ['logoStyle', { default: 'default', desc: 'YouTube logo' }],
  ['clockMode', { default: 'off', desc: 'Clock' }],
  ['clockHours', { default: 'tv', desc: '12 or 24 hours' }],
  ['clockDuringPlayback', { default: false, desc: 'Also during a video' }],
  ['clockHiddenInMenus', { default: false, desc: 'Not in the menus' }],
  // How long videos have played since the app started, after the time (watch-time.js).
  ['showWatchTime', { default: false, desc: 'Time watched' }],
  ['clockBackground', { default: 'glass', desc: 'Clock background' }],
  ['enableOledCareMode', { default: false, desc: 'OLED care' }],
  ['videoShelfOpacity', { default: 100, desc: "Black under the player's rows" }],
  // Takes YouTube's low-memory class off <body> (app-quality-fix.js).
  ['removeLowMemoryStyle', { default: true, desc: 'Remove black text boxes' }],
  ['keyboardSearch', { default: true, desc: 'Type with a keyboard' }],
  ['searchUploadDate', { default: 'any', desc: 'Uploaded' }],
  ['searchDuration', { default: 'any', desc: 'Length' }],
  ['searchType', { default: 'any', desc: 'Kind' }],
  ['searchFeature', { default: 'any', desc: 'Only with' }],
  // Named after what it first did (black borders); it now turns on the Liquid
  // Glass UI (html.foxtended-remove-borders). Not renamed: settings are never
  // migrated, so a new key would switch it off for everyone who has it on.
  ['removeBlackBorders', { default: false, desc: 'Liquid Glass' }],
  ['videoPreviews', { default: 'default', desc: 'Video previews' }],
  // OK on a playing preview carries it on instead of loading the video again (adblock.js).
  ['continuePreviews', { default: false, desc: 'Carry the preview on' }],
  // Off: a playlist page's rows get no preview, and no preview opens the
  // video by itself (adblock.js, fixPreviewCommands).
  ['playlistPreviews', { default: false, desc: 'Previews in playlists' }],
  ['previewsOpenVideo', { default: false, desc: 'Preview opens the video' }],
  // Every webOS (preview-fix.js, #67).
  ['fixBlackPreviews', { default: true, desc: 'Fix black previews' }],
  // About tab (about.js).
  ['checkForUpdates', { default: true, desc: 'Look by itself' }],
  ['showWhatsNew', { default: true, desc: 'Show what is new' }],
  ['fitPageBesideGuide', { default: false, desc: 'Fit the page beside the menu' }],
  // Left menu entries taken out, by browse id (sidebar.js).
  ['hiddenSidebarEntries', { default: [], desc: 'Left menu' }],
  // webOS 3-4 only (emoji-font.js, adblock.js). No switch in the panel: on
  // by default, and nothing is gained by turning it off.
  ['enableLegacyEmojiFix', { default: true, desc: 'Emoji + Characters Fix' }],
  // forceQualityModes: Off, Max or the best level up to a number of lines.
  ['forceQuality', { default: 'off', desc: 'Best quality' }],
  // Drops the formats YouTube upscaled with AI from player responses (adblock.js).
  ['removeUpscaledFormats', { default: true, desc: 'Skip AI-upscaled' }],
  ['showVideoQuality', { default: 'off', desc: 'Show the quality' }],
  ['forceVideoCodec', { default: 'auto', desc: 'Video codec' }],
  ['subtitleTranslateLang', { default: 'off', desc: 'Translate to' }],
  ['enablePlaybackSpeed', { default: true, desc: 'Speed menu' }],
  // playback-speed.js: the speed of the last run, set again at the start.
  ['rememberPlaybackSpeed', { default: false, desc: 'Remember the speed' }],
  // The last speed set, and the last one other than 1x (Toggle Speed). Not shown in the panel.
  ['savedPlaybackSpeed', { default: 1, desc: 'Last playback speed' }],
  ['toggleSpeed', { default: 1.5, desc: 'Speed for Toggle Speed' }],
  ['blockWebosCast', { default: true, desc: "Block LG's own casting" }],
  ['disableNotifications', { default: false, desc: 'Notifications' }],
  // A fox button in the top-right corner that the Magic Remote pointer can
  // click to open the panel: for remotes with no colour buttons (#189).
  ['pointerSettingsButton', { default: true, desc: 'Fox button' }],
  ['disableAnimations', { default: false, desc: 'Animations' }],
  // YouTube closes the app 20 minutes after a pause (screensaver-fix.js).
  ['keepAppOpenWhenPaused', { default: false, desc: 'Stay open when paused' }],
  // Percent, 40-100 in steps of 10: dims the browse UI, never the video.
  ['uiBrightness', { default: 100, desc: 'Menu brightness' }],
  // Each YouTube account on the TV keeps its own settings - see the
  // per-account profile code below.
  ['perAccountSettings', { default: false, desc: 'Settings per account' }],
  ['startPage', { default: 'home', desc: 'Start page' }],
  // tile-size.js: smaller tiles on the browse pages and Search, more in a row.
  ['thumbnailSize', { default: '100', desc: 'Thumbnail size' }],
  ['thumbnailTextSize', { default: 'scaled', desc: 'Text under them' }],
  // Home's focused row is not drawn bigger (adblock.js, fixPreviewCommands).
  ['keepFocusedRowSize', { default: false, desc: "Keep the chosen row's size" }],
  // The focused tile's cut title scrolls up in its box (scroll-titles.js).
  ['scrollLongTitles', { default: false, desc: 'Scroll long titles' }],
  // "Not interested", "Don't recommend channel" and "Block channel" in the
  // long-press menu of a video (long-press-menu.js).
  ['extendLongPressMenu', { default: false, desc: 'More in the long-press menu' }],
  // DeArrow (dearrow/): crowdsourced titles and thumbnails, from
  // NicholasBly/youtube-webos#200. Off until switched on: like Return YouTube
  // Dislike, it asks a third party (sponsor.ajay.app) - by hash prefix, as
  // SponsorBlock does; a video's frames name it to dearrow-thumb.ajay.app.
  ['enableDeArrow', { default: false, desc: 'DeArrow' }],
  ['dearrowShowBadge', { default: true, desc: 'Mark what it changed' }],
  ['dearrowCrowdTitles', { default: true, desc: 'Better titles' }],
  // dearrow/titles.js: YouTube's title stays where casual voters found it fine.
  ['dearrowCasualMode', { default: false, desc: 'Keep the fine ones' }],
  // dearrow/lookup.js: titles as uploaded, not translated by YouTube (oEmbed).
  // The key keeps DeArrow's name from when it was a DeArrow option: no migration.
  ['dearrowUntranslatedTitles', { default: false, desc: 'Original titles' }],
  // Every title shown, crowdsourced or YouTube's own (webOS 3 to 5: Title Case alone).
  ['dearrowTitleFormatting', { default: isEnglishUI ? 'title_case' : 'disable', desc: 'Title style' }],
  ['dearrowCleanEmojis', { default: true, desc: 'Remove emojis' }],
  ['dearrowCrowdThumbnails', { default: true, desc: 'Better pictures' }],
  ['dearrowThumbnailFallback', { default: 'random', desc: 'If there is none' }]
]);

// Register shortcut keys 0-9
for (let i = 0; i < 10; i++) {
  configOptions.set(`shortcut_key_${i}`, { default: i === 5 ? 'chapter_skip' : 'none', desc: String(i) });
}

Object.keys(otherKeys).forEach((code) => {
  configOptions.set(`shortcut_key_${code}`, { default: 'none', desc: otherKeys[code] });
});

// Register shortcut keys Red, Green, Yellow, Blue. Yellow defaults to 'none' so
// YouTube's own binding for it (search) keeps working until it is claimed.
['red', 'green', 'yellow', 'blue'].forEach(color => {
  let def = 'none';
  if (color === 'red') def = 'oled_toggle';
  if (color === 'green') def = 'config_menu';
  if (color === 'blue') def = 'sb_manual_skip';
  const name = color.charAt(0).toUpperCase() + color.slice(1);
  configOptions.set(`shortcut_key_${color}`, { default: def, desc: name });
  configOptions.set(`shortcut_outside_${color}`, { default: 'same', desc: `${name}, outside a video` });
  configOptions.set(`shortcut_hold_${color}`, { default: 'none', desc: `${name}, held` });
});

for (const [key, value] of Object.entries(segmentTypes)) {
  configOptions.set(`${key}Color`, { default: value.color, desc: `Color for ${value.name}` });
}

const defaultConfig = {};
for (const [k, v] of configOptions) { defaultConfig[k] = v.default; }

const changeListeners = new Map();

/*
 * Per-account settings.
 *
 * With `perAccountSettings` off everything lives in CONFIG_KEY, shared by every
 * account, as it always has. With it on, the settings that belong to a person
 * (ad filters, SponsorBlock, theme, button mapping...) are kept per account in
 * `CONFIG_KEY::<profile>`, while the ones that belong to the TV stay in
 * CONFIG_KEY: those that run before an account is chosen (auto login), and the
 * ones about the hardware (codec, emoji fix, cast block...).
 *
 * The account is read from the leanback client's own identity record. The
 * profile name is a hash of that record's id-like fields, so no account id is
 * stored; tokens and timestamps are skipped, they change while the account
 * stays the same. Guest mode gets a profile of its own that is never stored:
 * each guest session starts from the defaults (not from the shared settings,
 * which are some account's), and what it changes lasts until it ends (the
 * device settings are the TV's, and are still kept).
 */
const DEVICE_KEYS = new Set([
  'perAccountSettings',
  'foxThemeApplied',
  'enableAutoLogin',
  'autoSelectAccount',
  'blockWebosCast',
  'forceVideoCodec',
  'enableLegacyEmojiFix',
  'pointerSettingsButton',
  'keyboardSearch',
  'disableAnimations',
  'keepAppOpenWhenPaused',
  // YouTube keeps its caption style once for the TV, not per account.
  'captionStyleBackup',
  // Read when the app starts, before "Who's watching" picks an account.
  'startPage',
  // A matter of the screen's size, not of the account.
  'thumbnailSize',
  'thumbnailTextSize',
  'keepFocusedRowSize'
]);
const IDENTITY_KEY = 'yt.leanback.default::last-identity-used';
// Ids first; names and e-mail only when the record has no id, as a rename
// would otherwise move the account to a fresh profile.
const ID_FIELD_RE = /id$/i;
const FALLBACK_FIELD_RE = /(?:user|email|name)$/i;
// Anything that changes while the account stays the same would leave the
// account's settings behind at the next change.
const VOLATILE_FIELD_RE = /token|expir|time|date|secret|index|session|request|nonce|state/i;

/** A stored JSON object, or null: none, not an object, or storage that cannot be read (SecurityError). */
function loadStored(key) {
  try {
    const storage = window.localStorage.getItem(key);
    if (storage === null) return null;
    const parsed = JSON.parse(storage);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { return null; }
}

function collectIdFields(obj, fieldRe, prefix, out, depth) {
  for (const key of Object.keys(obj)) {
    if (VOLATILE_FIELD_RE.test(key)) continue;
    const value = obj[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if (depth < 1) collectIdFields(value, fieldRe, prefix + key + '.', out, depth + 1);
    } else if (((typeof value === 'string' && value) || typeof value === 'number') && fieldRe.test(key)) {
      out.push(prefix + key + '=' + value);
    }
  }
}

// Two 32-bit FNV-1a passes with different offsets: a short, stable name that
// does not carry the account id itself.
function hashString(str) {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x01000193) ^ (h2 >>> 15);
  }
  return ('0000000' + (h1 >>> 0).toString(16)).slice(-8) + ('0000000' + (h2 >>> 0).toString(16)).slice(-8);
}

// When the last lookup could not tell the account, the identity record's
// field names (never the values), for the settings panel to show.
let unknownIdentityFields = [];

/** The account in use: a short name that does not carry its id, 'guest', or null when it cannot be told. */
export function readAccountProfile() {
  let data;
  try { data = (loadStored(IDENTITY_KEY) || {}).data; } catch { data = null; }
  unknownIdentityFields = [];
  if (!data || typeof data !== 'object') return null;
  if (String(data.identityType || '').indexOf('GUEST') !== -1) return 'guest';
  const parts = [];
  collectIdFields(data, ID_FIELD_RE, '', parts, 0);
  if (!parts.length) collectIdFields(data, FALLBACK_FIELD_RE, '', parts, 0);
  if (!parts.length) {
    unknownIdentityFields = Object.keys(data);
    return null;
  }
  parts.sort();
  return hashString(parts.join('|'));
}

const profileStorageKey = (profile) => CONFIG_KEY + '::' + profile;
// The guest's settings are not kept (see above).
const GUEST_PROFILE = 'guest';
const storesProfile = (profile) => !!profile && profile !== GUEST_PROFILE;
// What builds before this one stored for the guest goes.
try { window.localStorage.removeItem(profileStorageKey(GUEST_PROFILE)); } catch { /* no storage */ }

function pickAccountValues(source) {
  const out = {};
  for (const key of Object.keys(source)) {
    if (!DEVICE_KEYS.has(key) && configOptions.has(key)) out[key] = source[key];
  }
  return out;
}

// MUTATE IN PLACE ONLY — adblock.js (and other modules) hold a module-level
// reference to this object via the configGetAll() snapshot. Reassigning
// localConfig (e.g. for a future "reset to defaults") would silently desync
// those holders. Use Object.assign(localConfig, defaultConfig) to reset.
// sharedConfig is what CONFIG_KEY holds: everything with per-account settings
// off, and the device settings plus the shared profile with them on.
const sharedConfigStored = loadStored(CONFIG_KEY);
const sharedConfig = sharedConfigStored || {};
// The account profile in use, or null while the shared settings are.
let activeProfile = null;
let profileSeeded = false;
let localConfig = Object.assign({}, defaultConfig, sharedConfig);

if (sharedConfig.perAccountSettings) {
  activeProfile = readAccountProfile();
  if (storesProfile(activeProfile)) {
    const stored = loadStored(profileStorageKey(activeProfile));
    // A new account starts from the shared settings, not from the defaults.
    if (stored) Object.assign(localConfig, pickAccountValues(stored));
    else profileSeeded = true;
  } else if (activeProfile === GUEST_PROFILE) {
    // A guest starts from the defaults (the device settings stay the TV's).
    Object.assign(localConfig, pickAccountValues(defaultConfig));
  }
}

// Debounce localStorage writes — rapid input (e.g. color picker drag) was
// stringifying the entire ~50-key config object on every event.
let pendingWriteTimer = null;
// An account record localStorage refused to take (quota), by its key: the
// account's settings as they are now, which win over the older record still
// there when the account is loaded again (after a restore that changed it, or
// a switch to another account and back).
const unwrittenRecords = {};

/*
 * An account with no record in localStorage starts from the shared settings.
 * Its record may only be lost, though: localStorage emptied while the app ran,
 * and a write since put the shared record back, so the next start saw
 * settings and restored nothing. The copy is asked first, and until it has
 * answered the seed is neither stored nor copied over the record there.
 * seedChanges: what was changed in the account meanwhile, kept over the
 * copy's values (the counters are not: a skip in that moment is not counted).
 * seedLeft: the account's settings as it was left for another before the
 * answer came; they are its record then, if the copy has none.
 * A read that failed says nothing of the copy: an account left by then is
 * stored nowhere, and is asked about again when it comes back, its changes
 * (seedChanges, kept for that) laid over what is found then.
 */
const seedsUnchecked = new Set();
const seedChanges = {};
const seedLeft = {};
// What the counters grew by meanwhile, by account: added to the copy's totals.
const seedCounted = {};
/** Stores an account's record, and copies it, whichever account is loaded. */
function storeRecord(key, values) {
  const text = JSON.stringify(values);
  try {
    window.localStorage[key] = text;
    delete unwrittenRecords[key];
    copyToBackup([[key, text]]);
  } catch {
    unwrittenRecords[key] = values;
  }
}
function checkSeedAgainstCopy(profile) {
  const key = profileStorageKey(profile);
  if (seedsUnchecked.has(key)) return;
  seedsUnchecked.add(key);
  if (!seedChanges[key]) seedChanges[key] = {};
  let askAgain = false;
  const done = () => {
    seedsUnchecked.delete(key);
    if (!askAgain) {
      delete seedChanges[key];
      delete seedCounted[key];
      // Kept over a failed read: the account comes back as it was left.
      delete seedLeft[key];
    }
    scheduleWrite();
  };
  // read: the copy's record, null with none there, undefined when the read failed.
  backupReadAll(key).then((entries) => {
    let record = null;
    for (const [k, text] of entries) {
      if (k !== key) continue;
      try { record = JSON.parse(text); } catch { /* not a settings record */ }
    }
    return isRecord(record) ? record : null;
  }, () => undefined).then((read) => {
    let record = read;
    const found = !!read;
    if (found) {
      record = Object.assign(pickAccountValues(record), seedChanges[key]);
      for (const k of Object.keys(seedCounted[key] || {})) record[k] = (Number(record[k]) || 0) + seedCounted[key][k];
      console.info('[Config] Account settings found in the backup copy');
    }
    if (activeProfile !== profile) {
      // A failed read says nothing of the copy: asked again on its return.
      if (read === undefined) {
        askAgain = true;
        return;
      }
      // Left meanwhile: its record is stored from here, the copy's with what
      // was changed since, or (no copy) the settings it was left with.
      const values = found ? record : seedLeft[key] && Object.assign(seedLeft[key], seedChanges[key]);
      if (!values) return;
      if (!restoredRecords) restoredRecords = {};
      restoredRecords[key] = values;
      storeRecord(key, values);
      return;
    }
    // No copy, or none that could be read: the seed the write below stores,
    // with what was changed in the account before an earlier read failed.
    const values = pickAccountValues(Object.assign(pickAccountValues(found ? defaultConfig : localConfig), found ? record : seedChanges[key]));
    for (const k of Object.keys(values)) {
      const oldValue = localConfig[k];
      if (oldValue === values[k]) continue;
      localConfig[k] = values[k];
      notifyChange(k, values[k], oldValue, true);
    }
    if (found) window.dispatchEvent(new CustomEvent('foxtended-profile-change', { detail: { from: profile, to: profile, restored: true, seeded: false } }));
  }).then(done, done);
}

function writeNow() {
  pendingWriteTimer = null;
  const written = [];
  try {
    if (activeProfile) {
      for (const key of DEVICE_KEYS) sharedConfig[key] = localConfig[key];
      const shared = JSON.stringify(sharedConfig);
      // Each record on its own: a shared record refused (quota) does not keep
      // the account's from being written, or kept in memory.
      try {
        window.localStorage[CONFIG_KEY] = shared;
        written.push([CONFIG_KEY, shared]);
      } catch { /* the account's record is still written below */ }
      if (storesProfile(activeProfile) && !seedsUnchecked.has(profileStorageKey(activeProfile))) {
        const key = profileStorageKey(activeProfile);
        const values = pickAccountValues(localConfig);
        const own = JSON.stringify(values);
        // The restored copy of this account is older now: a switch back to it
        // with localStorage emptied meanwhile must not bring the old values.
        if (restoredRecords) restoredRecords[key] = values;
        try {
          window.localStorage[key] = own;
          if (!backupChecked) noteWrittenBeforeRead(key);
          else forgetWrittenBeforeRead(key);
          delete unwrittenRecords[key];
          written.push([key, own]);
        } catch {
          unwrittenRecords[key] = values;
        }
      }
    } else {
      Object.assign(sharedConfig, localConfig);
      const shared = JSON.stringify(localConfig);
      window.localStorage[CONFIG_KEY] = shared;
      written.push([CONFIG_KEY, shared]);
    }
  }
  catch { /* quota / SecurityError on private mode */ }
  if ((!backupChecked || sharedRestorePending) && beforeRestoreChanged) saveBeforeRestore();
  copyToBackup(written);
}

/*
 * The copy of the settings in IndexedDB (config-backup.js), for when YouTube
 * TV empties localStorage. Each write is copied there. An app that starts with
 * no settings in localStorage reads the copy first, and copies nothing until
 * then: the defaults it starts with would replace the copy it is about to read.
 */
// Set in localStorage while the copy has not been read back: a run whose read
// failed leaves it, so the next start tries again instead of taking the
// settings that run stored (its defaults) for the real ones and copying them
// over the copy.
const RECOVERING_KEY = 'foxtended-settings-recovering';
let recovering = false;
try { recovering = window.localStorage.getItem(RECOVERING_KEY) === '1'; } catch { /* no storage */ }
let backupChecked = !!sharedConfigStored && !recovering;
// The copy was read, but localStorage refused its shared record: the mark
// stays until a write stores the shared record, or the next start would take
// the record left there (the failed run's defaults) for the real one.
let sharedRestorePending = false;
// The accounts' records this run wrote before the copy was read (Separate
// Settings for Each Account switched on meanwhile): written from the defaults,
// so they are not newer than their copies, which take their place. Kept in
// localStorage (SEEDED_KEY) until a read has worked: after a failed one the
// next start still knows them for what they are.
const SEEDED_KEY = 'foxtended-settings-seeded';
function readSeeded() {
  try {
    const keys = JSON.parse(window.localStorage.getItem(SEEDED_KEY) || '[]');
    return Array.isArray(keys) ? keys.filter((key) => typeof key === 'string') : [];
  } catch { return []; }
}
const writtenBeforeRead = new Set(recovering ? readSeeded() : []);
function saveSeeded() {
  try {
    window.localStorage.setItem(SEEDED_KEY, JSON.stringify(Array.from(writtenBeforeRead)));
    return true;
  } catch { return false; }
}
function noteWrittenBeforeRead(key) {
  writtenBeforeRead.add(key);
  return saveSeeded();
}
// Stored in localStorage after the read: that record is the newest again.
function forgetWrittenBeforeRead(key) {
  if (writtenBeforeRead.delete(key)) saveSeeded();
}
// The settings changed before the copy was read (CHANGED_KEY, below).
const CHANGED_KEY = 'foxtended-settings-changed';
// The copy read back and the shared record stored: the next start has nothing to recover.
function endRecovery() {
  try {
    window.localStorage.removeItem(RECOVERING_KEY);
    window.localStorage.removeItem(SEEDED_KEY);
    window.localStorage.removeItem(CHANGED_KEY);
  } catch { /* no storage */ }
  writtenBeforeRead.clear();
}
// A write made before the copy was read: copied once it has been.
let backupMissed = false;
// The settings changed before the copy was read (in the panel, say): the
// restore leaves them as they are now. The app's own records are not among
// them: what it wrote meanwhile was the defaults' (foxThemeApplied), and the
// copy's take their place.
const APP_RECORDS = new Set(['foxThemeApplied', 'captionStyleBackup', 'sbTimeSaved', 'sbSkipCount']);
// SponsorBlock's counters before the read: what a skip (or its undo) added,
// added to the copy's totals; after a Reset (configResetCounters), only what
// came after it.
const COUNTERS = new Set(['sbTimeSaved', 'sbSkipCount']);
/*
 * What changed before the read:
 *  shared, sharedCounted: the values made in the shared settings (no account
 *    loaded, or a device setting), and the counters counted with no account
 *    loaded. Only these go into the shared record.
 *  own: by the account they were made in ('' for none loaded: then the
 *    account in use once the copy is read), its settings' values and counters.
 * Kept in localStorage (CHANGED_KEY) while the copy has not been read: a run
 * whose read failed leaves them, so the next start restores the copy under
 * the changes that run stored, instead of the copy's older values over them.
 */
const beforeRestore = { shared: {}, sharedCounted: {}, own: {} };
let beforeRestoreChanged = false;
const isRecord = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
function pickOptions(source) {
  const out = {};
  if (isRecord(source)) for (const key of Object.keys(source)) if (configOptions.has(key)) out[key] = source[key];
  return out;
}
function pickCounted(source) {
  const out = {};
  if (isRecord(source)) {
    for (const key of Object.keys(source)) {
      const c = source[key];
      if (COUNTERS.has(key) && isRecord(c)) out[key] = { reset: c.reset === true, delta: Number(c.delta) || 0 };
    }
  }
  return out;
}
if (recovering) {
  try {
    const saved = JSON.parse(window.localStorage.getItem(CHANGED_KEY) || 'null');
    if (isRecord(saved)) {
      beforeRestore.shared = pickOptions(saved.shared);
      beforeRestore.sharedCounted = pickCounted(saved.sharedCounted);
      if (isRecord(saved.own)) {
        for (const owner of Object.keys(saved.own)) {
          const changes = saved.own[owner];
          if (isRecord(changes)) beforeRestore.own[owner] = { values: pickOptions(changes.values), counted: pickCounted(changes.counted) };
        }
      }
    }
  } catch { /* none kept, or not readable */ }
}
function ownChanges(profile) {
  const owner = profile || '';
  return beforeRestore.own[owner] || (beforeRestore.own[owner] = { values: {}, counted: {} });
}
// Written with the settings themselves (writeNow), so the two agree. Refused
// (quota): still to be written, by the next write of the settings.
function saveBeforeRestore() {
  try {
    window.localStorage.setItem(CHANGED_KEY, JSON.stringify(beforeRestore));
    beforeRestoreChanged = false;
  } catch { beforeRestoreChanged = true; }
}
function countBeforeRestore(key, delta, reset) {
  const targets = activeProfile ? [ownChanges(activeProfile).counted] : [ownChanges(null).counted, beforeRestore.sharedCounted];
  for (const counted of targets) {
    const c = counted[key] || (counted[key] = { reset: false, delta: 0 });
    if (reset) { c.reset = true; c.delta = 0; }
    else c.delta += delta;
  }
  beforeRestoreChanged = true;
}
function applyCounted(record, counted) {
  for (const key of Object.keys(counted)) {
    const c = counted[key];
    record[key] = Math.max(0, (c.reset ? 0 : Number(record[key]) || 0) + c.delta);
  }
}
// The account records the restore merged changes into: copied once the copy
// has been read, as they need not be the account in use (whose writes copy it).
let ownerRecordsToCopy = [];
// The owners (journal keys) whose merged record localStorage refused: their
// counters' additions stay in the journal until the copy has the record.
let ownersAwaitingCopy = [];
// Those records' keys: localStorage still holds an older record for each.
let recordsAwaitingCopy = [];
// The restore put changes made before the read into the shared record.
let sharedChangedByRestore = false;
// No switch of account before the copy was read (or its read failed): the
// changes made before it stay with the one account they were made in.
let restoreSettled = backupChecked;
/** Copies `written` to IndexedDB; `onStored(true)` once the copy has them, (false) when it could not. */
function copyToBackup(written, onStored) {
  if (!written.length) return;
  if (!backupChecked) { backupMissed = true; return; }
  if (sharedRestorePending && written.some(([key]) => key === CONFIG_KEY)) {
    sharedRestorePending = false;
    endRecovery();
  }
  backupWrite(written).then((ok) => { if (onStored) onStored(ok); }, () => { if (onStored) onStored(false); });
}

const flushPendingWrite = () => {
  if (pendingWriteTimer !== null) { clearTimeout(pendingWriteTimer); writeNow(); }
};
const scheduleWrite = () => {
  if (pendingWriteTimer === null) pendingWriteTimer = setTimeout(writeNow, 200);
};
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushPendingWrite);
  window.addEventListener('pagehide', flushPendingWrite);
  // The TV can suspend a hidden app without either of those: a change made
  // just before it went to the background is written now.
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushPendingWrite(); });
}
if (profileSeeded) {
  if (backupChecked) checkSeedAgainstCopy(activeProfile);
  else scheduleWrite();
}

/** Writes a change still waiting now (a module that changes a setting as the app goes to the background). */
export function configFlush() {
  flushPendingWrite();
}

/**
 * True until the copy in IndexedDB was looked at: at a start with no settings,
 * or a recovering one (its values may still come back); after a read that
 * failed or timed out, for the rest of the run.
 */
export function configRestorePending() {
  return !backupChecked;
}

// The counters go into the journal: before the read, and while the shared
// record the restore made is still refused with no account loaded (the
// shared totals then live in no copy yet, so a Reset, or a skip after it,
// would be lost, and the copy's older totals come back at the next start).
function countersJournaled() {
  return !backupChecked || (sharedRestorePending && !activeProfile);
}

function configExists(key) { return configOptions.has(key); }

export function configGetDesc(key) {
  if (!configExists(key)) throw new Error('tried to get desc for unknown config key: ' + key);
  return configOptions.get(key).desc;
}

export function configRead(key) {
  if (!configExists(key)) throw new Error('tried to read unknown config key: ' + key);
  return localConfig[key];
}

// Gate the per-write log behind a flag — configWrite fires per event during
// color-picker drags / opacity-slider scrubs (the localStorage write itself is
// already debounced).
const DEBUG = false;

export function configWrite(key, value) {
  if (!configExists(key)) throw new Error('tried to write unknown config key: ' + key);
  const oldValue = localConfig[key];
  if (oldValue === value) return;

  DEBUG && console.info('Changing key', key, 'from', oldValue, 'to', value);
  if (countersJournaled() && COUNTERS.has(key)) {
    countBeforeRestore(key, (Number(value) || 0) - (Number(oldValue) || 0), false);
  } else if ((!backupChecked || sharedRestorePending) && !APP_RECORDS.has(key)) {
    // Also while the journal is kept for the next start (the shared record
    // still refused): its older value must not come back over this one.
    journalBeforeRestore(key, value);
  }
  const sinceSeed = activeProfile ? seedChanges[profileStorageKey(activeProfile)] : null;
  // A counter only once its reset is in there (configResetCounters): what is counted after it.
  if (sinceSeed && !DEVICE_KEYS.has(key) && (!COUNTERS.has(key) || key in sinceSeed)) sinceSeed[key] = value;
  else if (sinceSeed && COUNTERS.has(key)) {
    const counted = seedCounted[profileStorageKey(activeProfile)] || (seedCounted[profileStorageKey(activeProfile)] = {});
    counted[key] = (counted[key] || 0) + (Number(value) || 0) - (Number(oldValue) || 0);
  }
  localConfig[key] = value;
  scheduleWrite();
  notifyChange(key, value, oldValue);
}

/**
 * SponsorBlock's statistics back to nothing (the Reset button). Before the
 * copy of the settings is read, the reset is kept too: the restored totals
 * do not bring back what it cleared, even when they were nothing already.
 */
export function configResetCounters() {
  const sinceSeed = activeProfile ? seedChanges[profileStorageKey(activeProfile)] : null;
  for (const key of COUNTERS) {
    configWrite(key, 0);
    // An account whose copy is still being read: the copy's totals do not come back.
    if (sinceSeed) {
      sinceSeed[key] = 0;
      if (seedCounted[profileStorageKey(activeProfile)]) delete seedCounted[profileStorageKey(activeProfile)][key];
    }
    if (countersJournaled()) {
      countBeforeRestore(key, 0, true);
      // Counters already at zero: configWrite scheduled nothing to store this.
      scheduleWrite();
    }
  }
}

// Left alone by a reset: where the settings are kept (a reset must not merge
// or drop the accounts' profiles), and the records that are not settings
// (a flag, YouTube's own caption style, SponsorBlock's time saved).
const RESET_KEEPS = new Set(['perAccountSettings', 'foxThemeApplied', 'captionStyleBackup', 'sbTimeSaved', 'sbSkipCount']);

/**
 * Every setting back to its default, told to its listeners as if changed in
 * the panel. With separate settings for each account: this account's, and the
 * device settings (DEVICE_KEYS), which all of them share.
 */
export function configResetAll() {
  for (const [key, option] of configOptions) {
    if (RESET_KEEPS.has(key)) continue;
    const value = Array.isArray(option.default) ? option.default.slice() : option.default;
    // The same for an account whose copy is still being read (checkSeedAgainstCopy).
    const sinceSeed = activeProfile ? seedChanges[profileStorageKey(activeProfile)] : null;
    if (sinceSeed && !DEVICE_KEYS.has(key) && !COUNTERS.has(key) && !APP_RECORDS.has(key)) sinceSeed[key] = value;
    // Before the copy is read, a setting showing its default already is reset
    // too: the copy's value (Up to 480p, say) must not come back over it.
    // configWrite records only a change.
    if (!backupChecked && !COUNTERS.has(key) && !APP_RECORDS.has(key) && localConfig[key] === value) {
      journalBeforeRestore(key, value);
      scheduleWrite();
      continue;
    }
    configWrite(key, value);
  }
}

/** A change made before the copy was read, kept over the copy's value (restoreFromBackup). */
function journalBeforeRestore(key, value) {
  if (!activeProfile || DEVICE_KEYS.has(key)) beforeRestore.shared[key] = value;
  if (!DEVICE_KEYS.has(key)) ownChanges(activeProfile).values[key] = value;
  beforeRestoreChanged = true;
}

// restored: the change came back with the copy of the settings (restoreFromBackup).
function notifyChange(key, newValue, oldValue, restored) {
  const listeners = changeListeners.get(key);
  if (listeners) {
    const syntheticEvent = { detail: { key, newValue, oldValue, restored: !!restored } };
    for (const callback of listeners) {
      try { callback(syntheticEvent); }
      catch (err) { console.warn('[Config] change listener failed for', key, err); }
    }
  }
}

// The records restoreFromBackup took from the copy, kept for the session: a
// profile localStorage refused to take back (quota) is loaded from here, for
// the account in use and for one switched to later. Without it that account
// was seeded afresh, and the smaller record, written, replaced its copy. An
// account's own write since replaces its entry (writeNow).
let restoredRecords = null;

/**
 * Loads `profile`'s settings (null: the shared ones) in place of the current
 * account's, telling every listener of a value that changed - the same as if
 * each had been changed in the panel. The outgoing account's pending write is
 * flushed to its own profile first.
 */
// An account left before the copy answered about its seed: its settings as
// they are, stored as its record if the copy has none (checkSeedAgainstCopy).
function keepLeftSeed() {
  if (storesProfile(activeProfile) && seedsUnchecked.has(profileStorageKey(activeProfile))) {
    seedLeft[profileStorageKey(activeProfile)] = pickAccountValues(localConfig);
  }
}
// restored: the account the copy of the settings was restored into (restoreFromBackup).
// newGuest: the guest was picked again, a session of its own.
function switchProfile(profile, restored = false, newGuest = false) {
  if (profile === activeProfile && !newGuest) return;
  keepLeftSeed();
  flushPendingWrite();
  const previous = activeProfile;
  activeProfile = profile;

  let incoming = null;
  let seeded = false;
  if (storesProfile(profile)) {
    // Restored from the backup copy: its record, also when localStorage
    // refused to take it back (quota), so the account is not seeded afresh.
    const key = profileStorageKey(profile);
    // Back before the copy answered about its seed: as it was left (seedLeft).
    incoming = unwrittenRecords[key] || loadStored(key) || (restoredRecords && restoredRecords[key]) || null;
    if (!incoming && seedLeft[key]) {
      incoming = seedLeft[key];
      // The read failed meanwhile: the copy is asked about this account again.
      if (!seedsUnchecked.has(key) && backupChecked) checkSeedAgainstCopy(profile);
    }
  }
  if (!incoming && profile === GUEST_PROFILE) {
    // Every guest session starts from the defaults: the shared settings are
    // some account's (the one in use when per-account settings came on).
    incoming = pickAccountValues(defaultConfig);
  } else if (!incoming) {
    // An account seen for the first time starts from the shared settings.
    incoming = pickAccountValues(Object.assign({}, defaultConfig, sharedConfig));
    seeded = true;
    if (storesProfile(profile)) {
      // Before the copy was read the restore deals with it (writtenBeforeRead).
      if (backupChecked) checkSeedAgainstCopy(profile);
      else scheduleWrite();
    }
  }
  incoming = pickAccountValues(Object.assign(pickAccountValues(defaultConfig), incoming));

  console.info('[Config] Settings profile:', previous || 'shared', '->', profile || 'shared');
  for (const key of Object.keys(incoming)) {
    const oldValue = localConfig[key];
    const newValue = incoming[key];
    if (oldValue === newValue) continue;
    localConfig[key] = newValue;
    notifyChange(key, newValue, oldValue);
  }
  // detail.from: the profile loaded before (null: none, as at the start or
  // while the copy was read), detail.to: this one; detail.restored: loaded by
  // the restore, whose merge took what was counted with none loaded;
  // detail.seeded: started from the shared settings, their counters included.
  window.dispatchEvent(new CustomEvent('foxtended-profile-change', { detail: { from: previous, to: profile, restored, seeded } }));
}

/**
 * Where the current settings come from, for the panel: 'off' (one set for
 * every account), 'account', 'guest', or 'unknown' when per-account settings
 * are on but no account could be told from the identity record. `fields` lists
 * that record's field names in the 'unknown' case, so it can be reported.
 */
export function configGetProfileStatus() {
  if (!localConfig.perAccountSettings) return { state: 'off', fields: [] };
  if (activeProfile === 'guest') return { state: 'guest', fields: [] };
  if (activeProfile) return { state: 'account', fields: [] };
  return { state: 'unknown', fields: unknownIdentityFields.slice() };
}

/** The account whose settings are loaded: its profile name, 'guest', or null (the shared settings). */
export function configActiveProfile() {
  return activeProfile;
}

function checkAccountChange(guestPicked) {
  if (!localConfig.perAccountSettings || !restoreSettled) return;
  const profile = readAccountProfile();
  // No readable identity (e.g. mid sign-out): keep what is loaded.
  if (profile === null) return;
  switchProfile(profile, false, guestPicked === true && profile === GUEST_PROFILE);
}

// Set while restoreFromBackup applies the copy, which loads the profile itself.
let restoringBackup = false;

configAddChangeListener('perAccountSettings', ({ detail }) => {
  if (restoringBackup) return;
  if (detail.newValue) {
    // The account carries on with exactly the settings it has now.
    activeProfile = readAccountProfile();
    if (!activeProfile) {
      const fields = unknownIdentityFields;
      console.warn('[Config] Per-account settings: no account found in the identity record' +
        (fields.length ? ' (fields: ' + fields.join(', ') + ')' : ''));
    }
  } else {
    // The settings in use become the shared ones, so nothing visibly changes.
    // The account is left as on a switch to another.
    keepLeftSeed();
    activeProfile = null;
  }
  scheduleWrite();
});

// The account is chosen on the account selector, so it is looked up again
// when the selector is left. The identity record may be written a moment after
// the page has moved on, hence the two later looks.
let onSelector = false;
// The viewer picked on the selector now open: left with Back, nobody new came.
let pickedOnSelector = false;
/** A pick on the account selector by the viewer (auto-login.js). */
export function noteSelectorPick() {
  pickedOnSelector = onSelector;
}
if (typeof window !== 'undefined') {
  let recheckTimers = [];
  window.addEventListener('foxtended-page-update', (evt) => {
    const wasOnSelector = onSelector;
    onSelector = !!(evt.detail && evt.detail.isAccountSelector);
    if (onSelector || !wasOnSelector) return;
    const picked = pickedOnSelector;
    pickedOnSelector = false;
    if (!localConfig.perAccountSettings) return;
    for (const timer of recheckTimers) clearTimeout(timer);
    checkAccountChange(picked);
    recheckTimers = [setTimeout(checkAccountChange, 1500), setTimeout(checkAccountChange, 5000)];
  });
}

/**
 * Started with no settings in localStorage: the copy in IndexedDB, if there is
 * one, is written back to localStorage and its values take the place of the
 * defaults, told to every listener as if changed in the panel. The settings of
 * each account go back too, and the account in use gets its own. A setting read
 * only once at start (a codec, say) takes the restored value from the next
 * start.
 */
function restoreFromBackup() {
  backupReadAll(CONFIG_KEY).then((entries) => {
    const records = {};
    for (const [key, text] of entries) {
      try {
        const value = JSON.parse(text);
        if (value && typeof value === 'object') records[key] = value;
      } catch { /* not a settings record */ }
    }
    const shared = records[CONFIG_KEY];
    if (!shared) return false;
    // A write still waiting is made now, by the profile it belongs to: below,
    // with no profile loaded while the copy is applied, switchProfile would
    // flush it into the shared record (an account's change, say, of a key the
    // older copy lacks). Its change is in the journal either way.
    flushPendingWrite();
    // A setting changed before the read keeps its new value, in the record
    // written back and in use: one changed in the shared settings in the
    // shared record, one changed in an account's in that account's (below).
    for (const key of Object.keys(beforeRestore.shared)) shared[key] = beforeRestore.shared[key];
    // What skips before the read saved, on top of the copy's totals.
    applyCounted(shared, beforeRestore.sharedCounted);
    // The shared record is then newer than its copy (also when the changes
    // were kept from a run whose read failed, and none was written in this one).
    sharedChangedByRestore = Object.keys(beforeRestore.shared).length > 0 || Object.keys(beforeRestore.sharedCounted).length > 0;
    const sharedText = JSON.stringify(shared);
    restoredRecords = records;
    // What the app wrote meanwhile (foxThemeApplied, say) was the defaults'
    // and is replaced. One record at a time: one too big for the quota does
    // not keep the others out.
    // An account's record still in localStorage is newer than its copy (a
    // copy can lag: a write that failed, a change before the copy was read)
    // and stays. Written back: the shared record (gone at the start, or the
    // defaults a run whose read failed left), the missing ones, and those
    // written from the defaults before the read (writtenBeforeRead).
    for (const [key, text] of entries) {
      try {
        if (key !== CONFIG_KEY && !writtenBeforeRead.has(key) && window.localStorage.getItem(key) !== null) {
          delete records[key];
          continue;
        }
        window.localStorage.setItem(key, key === CONFIG_KEY ? sharedText : text);
      } catch {
        // Applied from memory below.
        if (key === CONFIG_KEY) sharedRestorePending = true;
        // Over the record this run wrote from the defaults: the copy's, from memory.
        else if (writtenBeforeRead.has(key) && records[key]) unwrittenRecords[key] = records[key];
      }
    }
    console.info('[Config] Settings restored from the backup copy:', entries.length, 'record(s)');
    // The account's profile is loaded below, once the shared values are in:
    // the perAccountSettings listener, told of the change, would make it the
    // active one with the shared values and write those over it.
    restoringBackup = true;
    try {
      for (const key of Object.keys(shared)) {
        if (!configOptions.has(key)) continue;
        sharedConfig[key] = shared[key];
        const oldValue = localConfig[key];
        if (oldValue === shared[key]) continue;
        localConfig[key] = shared[key];
        notifyChange(key, shared[key], oldValue, true);
      }
    } finally {
      restoringBackup = false;
    }
    activeProfile = null;
    const perAccount = !!localConfig.perAccountSettings;
    const profile = readAccountProfile();
    // The accounts' own settings changed before the read keep their change
    // too: each record, from localStorage or the copy, takes them before
    // the account loads it. The account they were made in, else (made in
    // the shared settings: first, as before the switch was turned on) the
    // one in use. Separate settings switched off before the read: an
    // account's changes made while they were on still go to its record (it
    // has them when they are on again); those made in the shared settings
    // are in the shared record already.
    const owners = Object.keys(beforeRestore.own).filter(Boolean);
    if (perAccount && beforeRestore.own['']) owners.unshift('');
    // Two owners can be one account (changes made with per-account off,
    // then on in it): the second starts from the first's merge, which a
    // refused write keeps out of localStorage.
    const merged = {};
    for (const owner of owners) {
      const changes = beforeRestore.own[owner];
      const account = owner || profile;
      const changed = Object.keys(changes.values);
      if (!storesProfile(account) || (!changed.length && !Object.keys(changes.counted).length)) continue;
      const key = profileStorageKey(account);
      // No record of the account to go by (none in the copy, and the one in
      // localStorage, if any, written from the defaults this run): one from
      // the restored shared settings, as the account would start from.
      let record = merged[key] || (!writtenBeforeRead.has(key) && loadStored(key)) || records[key];
      const seeded = !record;
      if (seeded) record = pickAccountValues(Object.assign({}, defaultConfig, sharedConfig));
      for (const k of changed) record[k] = changes.values[k];
      // Counted with no account loaded, these are in the shared totals
      // the seed was just taken from.
      if (!(seeded && owner === '')) applyCounted(record, changes.counted);
      records[key] = record;
      merged[key] = record;
      const text = JSON.stringify(record);
      ownerRecordsToCopy = ownerRecordsToCopy.filter(([k]) => k !== key).concat([[key, text]]);
      try {
        window.localStorage.setItem(key, text);
        forgetWrittenBeforeRead(key);
        delete unwrittenRecords[key];
        // Stored merged with what an earlier owner of this account added (its
        // own write refused): that owner's additions are in it now too.
        ownersAwaitingCopy = ownersAwaitingCopy.filter((o) => profileStorageKey(o || profile) !== key);
      } catch {
        // Refused (quota): applied from memory, over the older record still in localStorage.
        unwrittenRecords[key] = record;
        ownersAwaitingCopy.push(owner);
        recordsAwaitingCopy.push(key);
      }
    }
    if (perAccount && profile !== null) switchProfile(profile, true);
    return true;
  }).then((restored) => {
    restoreSettled = true;
    if (!sharedRestorePending) {
      endRecovery();
    } else if (restored) {
      // The shared record is still to be stored, so the next start reads the
      // copy again: the changes are kept for it. What the counters added in
      // an account is in that account's record, copied with it, so it goes;
      // what they added to the shared totals is in no copy until the shared
      // record is stored (endRecovery clears it then), so it stays. An
      // account whose record localStorage refused too has it only once the
      // copy does: its additions go then (below), not before.
      for (const owner of Object.keys(beforeRestore.own)) {
        if (ownersAwaitingCopy.indexOf(owner) === -1) beforeRestore.own[owner].counted = {};
      }
      saveBeforeRestore();
    }
    backupChecked = true;
    // No copy, while localStorage has settings (a run after a failed read
    // whose copy turned out empty): those are copied.
    if (!restored && sharedConfigStored) copyStoredToBackup();
    // Copied only if something was written meanwhile, or the restore kept
    // changes in the shared record: with nothing changed there is nothing to keep.
    if (backupMissed || sharedChangedByRestore) scheduleWrite();
    const awaiting = sharedRestorePending ? ownersAwaitingCopy : [];
    const awaitingRecords = recordsAwaitingCopy;
    if (ownerRecordsToCopy.length) {
      copyToBackup(ownerRecordsToCopy, awaiting.length ? (ok) => {
        // Not stored: the next start applies them to the copy's older record, once.
        if (!ok || !sharedRestorePending) return;
        // The copy is now ahead of the record localStorage kept, so the next
        // start takes the copy's. Unmarked, the additions stay in the journal.
        if (!awaitingRecords.filter((key) => unwrittenRecords[key]).every(noteWrittenBeforeRead)) return;
        for (const owner of awaiting) if (beforeRestore.own[owner]) beforeRestore.own[owner].counted = {};
        saveBeforeRestore();
      } : undefined);
    }
    ownerRecordsToCopy = [];
    ownersAwaitingCopy = [];
    recordsAwaitingCopy = [];
    // A switch of account that waited for the read.
    checkAccountChange();
  }, () => {
    // The copy could not be read: it is left as it is, nothing is copied over
    // it this run, and the next start reads it again (RECOVERING_KEY stays).
    restoreSettled = true;
    checkAccountChange();
  });
}
/**
 * Settings that were in localStorage at the start are copied as they are, a
 * little after the start, so the copy is there before anything is changed
 * (settings stored by a version without the copy included).
 */
const BACKUP_COPY_DELAY_MS = 1500;
function copyStoredToBackup() {
  const entries = [];
  try {
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key === CONFIG_KEY || (key && key.indexOf(CONFIG_KEY + '::') === 0)) entries.push([key, storage.getItem(key)]);
    }
  } catch { return; }
  copyToBackup(entries);
}
if (typeof window !== 'undefined') {
  if (sharedConfigStored && !recovering) {
    setTimeout(copyStoredToBackup, BACKUP_COPY_DELAY_MS);
  } else {
    try { window.localStorage.setItem(RECOVERING_KEY, '1'); } catch { /* no storage */ }
    restoreFromBackup();
  }
}

export function configAddChangeListener(key, callback) {
  if (!configExists(key)) return;
  if (!changeListeners.has(key)) changeListeners.set(key, new Set());
  changeListeners.get(key).add(callback);
}

export function configRemoveChangeListener(key, callback) {
  if (changeListeners.has(key)) changeListeners.get(key).delete(callback);
}

export function configGetDefault(key) {
  if (!configExists(key)) throw new Error('tried to get default for unknown config key: ' + key);
  return configOptions.get(key).default;
}

// Export the live object reference directly for zero-overhead caching
export function configGetAll() {
  return localConfig;
}
