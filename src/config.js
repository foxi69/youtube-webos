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

/** Settings panel themes, in the order the Theme control and the logo cycle them. */
export const uiThemes = {
  fox: 'Fox',
  'blue-force-field': 'Blue',
  'classic-red': 'Red'
};

/**
 * Search: Upload Date, a filter for results uploaded in this time
 * (hooks/json-stringify.ts).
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

/** How the clock is drawn (clock-faces.js). */
export const clockFaces = {
  digits: 'Digits',
  dial: 'Dial',
  flip: 'Flip cards',
  segments: 'Seven segments'
};

/** Where the clock stands. Top right goes left by itself on a playlist's page (watch.js). */
export const clockCorners = {
  topRight: 'Top right',
  topLeft: 'Top left',
  bottomRight: 'Bottom right',
  bottomLeft: 'Bottom left'
};

/** The clock's box: the see-through dark grey, or the old faint one. */
export const clockBackgroundModes = {
  glass: 'Glass',
  faint: 'Faint'
};

/** The live chat's side of the picture, its size and what is behind its messages (live-chat-look.js). */
export const liveChatSides = { right: 'Right', left: 'Left' };
export const liveChatSizes = { 100: '100%', 80: '80%', 65: '65%' };
export const liveChatBackgrounds = { solid: 'Solid', faint: 'Faint' };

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
 * Max Thumbnail Quality: how far above YouTube's own thumbnails it reaches
 * ('off' leaves them as sent).
 *
 * 'safe': only sizes known to exist, so a tile never lands on a 404.
 * 'eager': maxresdefault at once; a video without one shows a grey box until
 * the correction.
 * 'sd': as 'eager', but no higher than sddefault (640x480), which is cheaper to
 * decode, and with no probe or correction while the arrow keys are moving.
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
  show_hidden: 'Show hidden videos',
  chapter_skip: 'Next chapter',
  chapter_skip_prev: 'Previous chapter',
  chapter_list: 'Show chapters',
  sb_skip_prev: 'Back to the last skipped part',
  seek_15_fwd: 'Fast forward',
  seek_15_back: 'Rewind',
  start_over: 'Start the video over',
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
 * Video Previews: Default leaves YouTube's own setting alone, the others force
 * it off or on (auto-login.js). Without sound also mutes them
 * (mute-previews.js).
 */
export const videoPreviewModes = {
  default: 'As in YouTube',
  off: 'Off',
  muted: 'Without sound',
  sound: 'With sound'
};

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
 * Subtitles When a Video Starts: as YouTube turns them on, off (its default
 * track is dropped from the player response), or in the Auto-Translate
 * Subtitles language only (none where the translation cannot be had).
 */
export const subtitlesAtStartModes = {
  youtube: 'As in YouTube',
  off: 'Off',
  translated: 'Translated'
};

/**
 * AI Videos: those YouTube labels "AI" are shown as they are, marked with a
 * badge, or removed (needs Ad Blocking).
 */
export const aiVideoModes = {
  show: 'Shown',
  mark: 'Marked',
  remove: 'Hidden'
};

/** Hide Videos Shorter Than, in minutes; '0' is off. */
export const minVideoLengthModes = {
  0: 'Off',
  1: '1 min',
  2: '2 min',
  3: '3 min',
  5: '5 min',
  10: '10 min',
  20: '20 min'
};

/** Hide Videos Longer Than, in minutes; '0' is off. It starts above where Shorter Than ends, so that the two never hide every video. */
export const maxVideoLengthModes = {
  0: 'Off',
  30: '30 min',
  60: '1 hour',
  90: '1.5 hours',
  120: '2 hours',
  180: '3 hours',
  240: '4 hours'
};

/**
 * Hide Videos Older Than, in days, by the "2 years ago" on the tile
 * (feed-filters.js); '0' is off.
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
 * Force Max Quality: Off (YouTube picks), Max (the best the video has) or the
 * best up to a number of lines (adblock.js drops the formats above it). No bare
 * numbers as keys: an object lists those first.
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

/** Whether Force Max Quality is on. A mode not in the list (stored by a later build, say) counts as Off. */
export function forceQualityOn(mode) {
  return mode !== 'off' && Object.prototype.hasOwnProperty.call(forceQualityModes, mode);
}

export function forceQualityLines(mode) {
  // The lines a mode stops at: 0 for Off, Max and one that is not in the list (up360, say).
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
 * No bare numbers as keys: an object lists those first.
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

/** Menus go darker: seconds without a key. All under a minute, when an LG OLED TV's own screensaver comes. */
export const dimIdleModes = {
  0: 'Off',
  15: 'After 15 s',
  30: 'After 30 s',
  45: 'After 45 s'
};

/**
 * Force Video Codec: 'auto' leaves the choice to the player and the server, the
 * others narrow what the player accepts (force-codec.js). 'no_av1' is apart
 * from 'vp9', as it keeps the AVC fallback.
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
 * extension's default, is a frame the DeArrow server renders on demand; start,
 * middle and end are YouTube's own frames (hq1, hq2, hq3).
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
  // Set once an existing install got the Fox theme, so a later switch back
  // sticks. Not shown in the panel.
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
  ['removeFilmsToBuy', { default: false, desc: 'Films to buy' }],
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
  ['maxVideoLength', { default: '0', desc: 'Longer than' }],
  ['maxVideoAge', { default: '0', desc: 'Older than' }],
  ['hideDuplicateVideos', { default: false, desc: 'Repeated videos' }],
  // What was picked for Subscriptions alone, by kind (subscriptionsKinds): whether it is hidden there. Never
  // written into, only replaced: after a reset it is this default itself.
  ['subscriptionsFilters', { default: {}, desc: 'On Subscriptions' }],
  // Names as YouTube shows them; compared without case.
  ['blockedChannels', { default: [], desc: 'Blocked channels' }],
  ['blockedKeywords', { default: [], desc: 'Words in the title' }],
  ['blockedWordsInNames', { default: false, desc: 'Words in names too' }],
  ['hiddenRows', { default: [], desc: 'Rows on Home' }],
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
  // live-chat-look.js
  ['liveChatSide', { default: 'right', desc: 'Chat side' }],
  ['liveChatSize', { default: '100', desc: 'Chat size' }],
  ['liveChatBackground', { default: 'solid', desc: 'Chat background' }],
  // ui.js: the comments panel at the end of a watched video, autoplay off only.
  ['openCommentsAtEnd', { default: false, desc: 'Comments at the end' }],
  // next-short.js
  ['nextShortAtEnd', { default: false, desc: 'Next Short by itself' }],
  // Set in the player responses, which say whether subtitles start on.
  ['subtitlesAtStart', { default: 'youtube', desc: 'When a video starts' }],
  // subtitle-translate.js: with Translated, a video already in the target language starts without subtitles.
  ['noSubtitlesSpokenLanguage', { default: false, desc: 'None if it is spoken' }],
  // Drops the dubbed audio tracks from the player response, so the original plays.
  ['forceOriginalAudio', { default: false, desc: 'Original language' }],
  // audio-only.js: Audio-Only Mode asks the player for the sound alone.
  ['audioOnlyStream', { default: false, desc: 'Sound only saves data' }],
  ['videoZoom', { default: 'fit', desc: 'Zoom' }],
  // YouTube's own "squeezeback" beside a side menu (player-animation.js).
  ['shrinkVideoBesideMenus', { default: false, desc: 'Shrink beside menus' }],
  // search-over-video.js
  ['searchOverVideo', { default: false, desc: 'Search over the video' }],
  // caption-sentences.js: automatic subtitles a sentence at a time.
  ['subtitleSentences', { default: false, desc: 'Whole sentences' }],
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
  ['clockFace', { default: 'digits', desc: 'Clock face' }],
  ['clockCorner', { default: 'topRight', desc: 'Clock corner' }],
  ['clockHours', { default: 'tv', desc: '12 or 24 hours' }],
  ['clockDuringPlayback', { default: false, desc: 'Also during a video' }],
  ['clockHiddenInMenus', { default: false, desc: 'Not in the menus' }],
  ['clockOnlyAfterKey', { default: false, desc: 'Only after a key press' }],
  // The end of the video open, after the time (time-remaining.js).
  ['clockEndTime', { default: false, desc: 'When the video ends' }],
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
  // Turns on the Liquid Glass UI (html.foxtended-remove-borders). The old name
  // stays: settings are never migrated, so a new key would switch it off for
  // everyone who has it on.
  ['removeBlackBorders', { default: false, desc: 'Liquid Glass' }],
  ['videoPreviews', { default: 'default', desc: 'Video previews' }],
  // OK on a playing preview carries it on instead of loading the video again (adblock.js).
  ['continuePreviews', { default: false, desc: 'Carry the preview on' }],
  // Off: a playlist page's rows get no preview, and no preview opens the
  // video by itself (adblock.js, fixPreviewCommands).
  ['playlistPreviews', { default: false, desc: 'Previews in playlists' }],
  ['previewsOpenVideo', { default: false, desc: 'Preview opens the video' }],
  // On every webOS (preview-fix.js).
  ['fixBlackPreviews', { default: true, desc: 'Fix black previews' }],
  // About tab (about.js).
  ['checkForUpdates', { default: true, desc: 'Look by itself' }],
  ['showWhatsNew', { default: true, desc: 'Show what is new' }],
  ['fitPageBesideGuide', { default: false, desc: 'Fit the page beside the menu' }],
  // Left menu entries taken out, by browse id (sidebar.js).
  ['hiddenSidebarEntries', { default: [], desc: 'Left menu' }],
  // webOS 3-4 only (emoji-font.js, adblock.js). No switch in the panel, as
  // nothing is gained by turning it off.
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
  // The speed of the video that plays changes with no reload (speed/mse-hook.js, changeSpeed).
  ['quickSpeedChange', { default: false, desc: 'Quick speed change' }],
  // The last speed set, and the last one other than 1x (Toggle Speed). Not shown in the panel.
  ['savedPlaybackSpeed', { default: 1, desc: 'Last playback speed' }],
  ['toggleSpeed', { default: 1.5, desc: 'Speed for Toggle Speed' }],
  ['blockWebosCast', { default: true, desc: "Block LG's own casting" }],
  ['disableNotifications', { default: false, desc: 'Notifications' }],
  // A fox button in the top-right corner that opens the panel with the Magic
  // Remote pointer: for remotes with no colour buttons.
  ['pointerSettingsButton', { default: true, desc: 'Fox button' }],
  ['disableAnimations', { default: false, desc: 'Animations' }],
  // YouTube closes the app 20 minutes after a pause (screensaver-fix.js).
  ['keepAppOpenWhenPaused', { default: false, desc: 'Stay open when paused' }],
  // Percent, 40-100 in steps of 10: dims the browse UI, never the video.
  ['uiBrightness', { default: 100, desc: 'Menu brightness' }],
  ['dimIdleMenus', { default: '0', desc: 'Menus go darker' }],
  // Each YouTube account on the TV keeps its own settings (see below).
  ['perAccountSettings', { default: false, desc: 'Settings per account' }],
  ['startPage', { default: 'home', desc: 'Start page' }],
  // tile-size.js: smaller tiles on the browse pages and Search, more in a row.
  ['thumbnailSize', { default: '100', desc: 'Thumbnail size' }],
  ['thumbnailTextSize', { default: 'scaled', desc: 'Text under them' }],
  // Home's focused row is not drawn bigger (adblock.js, fixPreviewCommands).
  ['keepFocusedRowSize', { default: false, desc: "Keep the chosen row's size" }],
  // The focused tile's cut title scrolls up in its box (scroll-titles.js).
  ['scrollLongTitles', { default: false, desc: 'Scroll long titles' }],
  // On the pictures of a playlist's videos, its place in the list (adblock.js, addNumber).
  ['playlistNumbers', { default: false, desc: 'Numbers in playlists' }],
  // "Not interested", "Don't recommend channel", "Block channel" and "Hide row" in the
  // long-press menu of a video (long-press-menu.js).
  ['extendLongPressMenu', { default: false, desc: 'More in the long-press menu' }],
  // DeArrow (dearrow/): crowdsourced titles and thumbnails, from
  // NicholasBly/youtube-webos#200. Off until switched on, as it asks third
  // parties: sponsor.ajay.app by hash prefix, dearrow-thumb.ajay.app by the
  // video's id.
  ['enableDeArrow', { default: false, desc: 'DeArrow' }],
  ['dearrowShowBadge', { default: true, desc: 'Mark what it changed' }],
  ['dearrowCrowdTitles', { default: true, desc: 'Better titles' }],
  // dearrow/titles.js: YouTube's title stays where casual voters found it fine.
  ['dearrowCasualMode', { default: false, desc: 'Keep the fine ones' }],
  // Titles as uploaded, not translated by YouTube (dearrow/lookup.js, oEmbed).
  // The key keeps DeArrow's name, as settings are never migrated.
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

// The colour keys. Yellow defaults to 'none', so YouTube's own use of it
// (search) keeps working.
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
// Told of a change of any setting.
const everyListeners = [];

/*
 * Per-account settings. With `perAccountSettings` on, the settings that belong
 * to a person (filters, SponsorBlock, theme, buttons...) are kept per account
 * in `CONFIG_KEY::<profile>`; those that belong to the TV (DEVICE_KEYS: the
 * hardware, and what runs before an account is chosen) stay in CONFIG_KEY. With
 * it off, all of them are in CONFIG_KEY.
 *
 * The profile name is a hash of the id-like fields of YouTube's own identity
 * record, so no account id is stored. A guest's profile is never stored: each
 * guest session starts from the defaults.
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
// Ids first; a name or e-mail only when the record has no id, as a rename would
// give the account a new profile.
const ID_FIELD_RE = /id$/i;
const FALLBACK_FIELD_RE = /(?:user|email|name)$/i;
// Fields that change while the account stays the same: left out, or the account
// would get a new profile.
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

// Two 32-bit FNV-1a passes: a short, stable name that does not carry the
// account id.
function hashString(str) {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x01000193) ^ (h2 >>> 15);
  }
  return ('0000000' + (h1 >>> 0).toString(16)).slice(-8) + ('0000000' + (h2 >>> 0).toString(16)).slice(-8);
}

// The identity record's field names (never the values), shown in the panel when
// the account could not be told.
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
// What older versions stored for the guest goes.
try { window.localStorage.removeItem(profileStorageKey(GUEST_PROFILE)); } catch { /* no storage */ }

function pickAccountValues(source) {
  const out = {};
  for (const key of Object.keys(source)) {
    if (!DEVICE_KEYS.has(key) && configOptions.has(key)) out[key] = source[key];
  }
  return out;
}

// localConfig: MUTATE IN PLACE ONLY. adblock.js and other modules hold a
// reference to it (configGetAll()).
// sharedConfig is what CONFIG_KEY holds: every setting, or with per-account
// settings on the device settings and the shared profile.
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

// Writes wait a moment (scheduleWrite), so fast input does not stringify all
// the settings on every event.
let pendingWriteTimer = null;
// Account records localStorage refused (quota), by key: newer than what is
// stored there, so they win when the account is loaded again.
const unwrittenRecords = {};

/*
 * An account with no record in localStorage starts from the shared settings
 * (its seed). The record may only be lost, so the copy in IndexedDB is asked
 * first: until it answers, the seed is neither stored nor copied.
 * - seedChanges: what was changed in the account meanwhile, kept over the
 *   copy's values (the counters are not).
 * - seedLeft: the settings of an account left before the answer; they become
 *   its record if the copy has none.
 * After a failed read nothing is stored for an account that was left: the copy
 * is asked again when it comes back.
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
      // The account was left meanwhile: its record is stored here, from the
      // copy or from what it was left with.
      const values = found ? record : seedLeft[key] && Object.assign(seedLeft[key], seedChanges[key]);
      if (!values) return;
      if (!restoredRecords) restoredRecords = {};
      restoredRecords[key] = values;
      storeRecord(key, values);
      return;
    }
    // Without a copy that could be read: the seed, with what was changed in the
    // account before an earlier read failed.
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
      // the account's from being written.
      try {
        window.localStorage[CONFIG_KEY] = shared;
        written.push([CONFIG_KEY, shared]);
      } catch { /* the account's record is still written below */ }
      if (storesProfile(activeProfile) && !seedsUnchecked.has(profileStorageKey(activeProfile))) {
        const key = profileStorageKey(activeProfile);
        const values = pickAccountValues(localConfig);
        const own = JSON.stringify(values);
        // The restored copy of this account is older now: a later switch back
        // to it must not bring the old values.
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
 * The copy of the settings in IndexedDB (config-backup.js), for when YouTube TV
 * empties localStorage. A start with no settings in localStorage reads it first
 * and copies nothing until then, or the defaults would replace it.
 */
// Set in localStorage until the copy was read back: after a failed read the
// next start tries again, instead of taking the defaults that run stored for
// the real settings.
const RECOVERING_KEY = 'foxtended-settings-recovering';
let recovering = false;
try { recovering = window.localStorage.getItem(RECOVERING_KEY) === '1'; } catch { /* no storage */ }
let backupChecked = !!sharedConfigStored && !recovering;
// The copy was read, but localStorage refused its shared record: the mark above
// stays until a write stores it, or the next start would take the defaults left
// there for the real settings.
let sharedRestorePending = false;
// The account records this run wrote before the copy was read: made from the
// defaults, so their copies take their place. Kept in localStorage (SEEDED_KEY)
// until a read has worked, so the next start still knows them.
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
// The app's own records. A setting changed before the copy was read stays over
// the copy's, but these do not: what the app wrote in them meanwhile came from
// the defaults.
const APP_RECORDS = new Set(['foxThemeApplied', 'captionStyleBackup', 'sbTimeSaved', 'sbSkipCount']);
// SponsorBlock's counters: what skips add before the read is added to the
// copy's totals; after a Reset, only what came after it.
const COUNTERS = new Set(['sbTimeSaved', 'sbSkipCount']);
/*
 * What changed before the copy was read:
 * - shared, sharedCounted: the values set, and the counters counted, in the
 *   shared settings (no account loaded, or a device setting).
 * - own: each account's values and counters ('' for no account loaded: these go
 *   to the account in use once the copy is read).
 * Kept in localStorage (CHANGED_KEY) until the copy was read, so after a failed
 * read the next start still puts them over the copy's older values.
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
// (quota), it goes with their next write.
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
// The account records the restore merged changes into: copied once the copy has
// been read.
let ownerRecordsToCopy = [];
// The owners (keys of beforeRestore.own) whose merged record localStorage
// refused: their counters stay in the journal until the copy has the record.
let ownersAwaitingCopy = [];
// Those records' keys: localStorage still holds an older record for each.
let recordsAwaitingCopy = [];
// The restore put changes made before the read into the shared record.
let sharedChangedByRestore = false;
// No switch of account until the copy was read or its read failed, so earlier
// changes stay with the account they were made in.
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
  // The TV can suspend a hidden app without either of those.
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
 * True until the copy in IndexedDB was read, on a start with no settings or a
 * recovering one. After a failed read it stays true for the run.
 */
export function configRestorePending() {
  return !backupChecked;
}

// Whether the counters go into the journal: before the read, and while
// localStorage refuses the restored shared record with no account loaded, as
// the shared totals are in no copy then.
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

/** The kinds of video that Subscriptions can hide, or show, by itself. */
export const subscriptionsKinds = ['removeGlobalShorts', 'removeLiveVideos', 'removeUpcomingVideos', 'removeMembersOnly',
  'removeMixes', 'hideWatchedVideos', 'hideDuplicateVideos'];

/** Whether Subscriptions hides a kind: as picked for it alone, else as the other pages do. */
export function hiddenOnSubscriptions(key) {
  const own = Object(localConfig.subscriptionsFilters);
  return !!(key in own ? own[key] : localConfig[key]);
}

// The log of each write, off: configWrite runs on every step of a colour or
// opacity change.
const DEBUG = false;

export function configWrite(key, value) {
  if (!configExists(key)) throw new Error('tried to write unknown config key: ' + key);
  const oldValue = localConfig[key];
  if (oldValue === value) return;

  DEBUG && console.info('Changing key', key, 'from', oldValue, 'to', value);
  if (countersJournaled() && COUNTERS.has(key)) {
    countBeforeRestore(key, (Number(value) || 0) - (Number(oldValue) || 0), false);
  } else if ((!backupChecked || sharedRestorePending) && !APP_RECORDS.has(key)) {
    // Also while the journal is kept for the next start: its older value must
    // not come back over this one.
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
 * Sets SponsorBlock's statistics back to nothing (the Reset button). Before the
 * copy was read the reset is noted too, so the restored totals do not bring
 * back what it cleared.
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

// Left alone by a reset: the per-account switch (the accounts' profiles must
// stay), and the records that are not settings.
const RESET_KEEPS = new Set(['perAccountSettings', 'foxThemeApplied', 'captionStyleBackup', 'sbTimeSaved', 'sbSkipCount']);

/**
 * Sets every setting back to its default, as if changed in the panel. With
 * separate settings for each account: this account's, and the device settings
 * they share (DEVICE_KEYS).
 */
export function configResetAll() {
  for (const [key, option] of configOptions) {
    if (RESET_KEEPS.has(key)) continue;
    const value = Array.isArray(option.default) ? option.default.slice() : option.default;
    // The same for an account whose copy is still being read (checkSeedAgainstCopy).
    const sinceSeed = activeProfile ? seedChanges[profileStorageKey(activeProfile)] : null;
    if (sinceSeed && !DEVICE_KEYS.has(key) && !COUNTERS.has(key) && !APP_RECORDS.has(key)) sinceSeed[key] = value;
    // Before the copy is read, a setting already at its default is noted too,
    // as the copy's value must not come back over it: configWrite notes only a
    // change.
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
  const syntheticEvent = { detail: { key, newValue, oldValue, restored: !!restored } };
  const tell = (callback) => {
    try { callback(syntheticEvent); }
    catch (err) { console.warn('[Config] change listener failed for', key, err); }
  };
  const listeners = changeListeners.get(key);
  if (listeners) listeners.forEach(tell);
  everyListeners.forEach(tell);
}

// The records restoreFromBackup took from the copy, kept for the session: an
// account whose record localStorage refused (quota) is loaded from here, not
// seeded afresh. The account's next write replaces its entry (writeNow).
let restoredRecords = null;

// Notes the settings of an account left before the copy answered about its
// seed: they become its record if the copy has none (checkSeedAgainstCopy).
function keepLeftSeed() {
  if (storesProfile(activeProfile) && seedsUnchecked.has(profileStorageKey(activeProfile))) {
    seedLeft[profileStorageKey(activeProfile)] = pickAccountValues(localConfig);
  }
}
// Loads `profile`'s settings (null: the shared ones) in place of the current account's,
// and tells the listeners of each value that changed. A waiting write goes to the
// outgoing account first.
// restored: called by restoreFromBackup. newGuest: the guest was picked again, a
// session of its own.
function switchProfile(profile, restored = false, newGuest = false) {
  if (profile === activeProfile && !newGuest) return;
  keepLeftSeed();
  flushPendingWrite();
  const previous = activeProfile;
  activeProfile = profile;

  let incoming = null;
  let seeded = false;
  if (storesProfile(profile)) {
    // A record localStorage refused (quota) is taken from memory, so the
    // account is not seeded afresh.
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
    // some account's.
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
  // from: the profile before (null: none). to: this one. restored: loaded by
  // restoreFromBackup, which has merged what was counted with none loaded.
  // seeded: started from the shared settings, their counters included.
  window.dispatchEvent(new CustomEvent('foxtended-profile-change', { detail: { from: previous, to: profile, restored, seeded } }));
}

/**
 * Where the current settings come from, for the panel: 'off' (one set for every
 * account), 'account', 'guest', or 'unknown' when no account could be told from
 * the identity record; `fields` then lists that record's field names.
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

// The account is looked up again when the account selector is left, and twice
// more a little later, as the identity record may be written after the page has
// moved on.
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
 * After a start with no settings in localStorage: writes the copy in IndexedDB
 * back there, each account's settings too, and puts its values in place of the
 * defaults, as if changed in the panel. A setting read only once at the start
 * (a codec, say) takes its restored value from the next start.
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
    // A waiting write is made now, for the profile it belongs to: below, with
    // no profile loaded, switchProfile would put it into the shared record.
    flushPendingWrite();
    // A shared setting changed before the read keeps its new value; an
    // account's own go into its record below.
    for (const key of Object.keys(beforeRestore.shared)) shared[key] = beforeRestore.shared[key];
    // What skips before the read saved, on top of the copy's totals.
    applyCounted(shared, beforeRestore.sharedCounted);
    // The shared record is then newer than its copy.
    sharedChangedByRestore = Object.keys(beforeRestore.shared).length > 0 || Object.keys(beforeRestore.sharedCounted).length > 0;
    const sharedText = JSON.stringify(shared);
    restoredRecords = records;
    // Written back one by one, so one too big for the quota does not keep the
    // others out: the shared record, the missing ones, and those made from the
    // defaults before the read (writtenBeforeRead). An account's record still
    // in localStorage is newer than its copy, and stays.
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
    // Keeps the perAccountSettings listener out: the account's profile is
    // loaded below, and the listener would write the shared values over it.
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
    // An account's settings changed before the read keep their change too: its
    // record takes them before it is loaded, also with separate settings off
    // again. Those made with no account loaded ('') go first, into the account
    // in use.
    const owners = Object.keys(beforeRestore.own).filter(Boolean);
    if (perAccount && beforeRestore.own['']) owners.unshift('');
    // Two owners can be one account ('' and its own name): the second starts
    // from the first's record, which localStorage may have refused.
    const merged = {};
    for (const owner of owners) {
      const changes = beforeRestore.own[owner];
      const account = owner || profile;
      const changed = Object.keys(changes.values);
      if (!storesProfile(account) || (!changed.length && !Object.keys(changes.counted).length)) continue;
      const key = profileStorageKey(account);
      // With no record of the account to go by, it starts from the restored
      // shared settings.
      let record = merged[key] || (!writtenBeforeRead.has(key) && loadStored(key)) || records[key];
      const seeded = !record;
      if (seeded) record = pickAccountValues(Object.assign({}, defaultConfig, sharedConfig));
      for (const k of changed) record[k] = changes.values[k];
      // Counted with no account loaded: already in the shared totals the seed
      // was taken from.
      if (!(seeded && owner === '')) applyCounted(record, changes.counted);
      records[key] = record;
      merged[key] = record;
      const text = JSON.stringify(record);
      ownerRecordsToCopy = ownerRecordsToCopy.filter(([k]) => k !== key).concat([[key, text]]);
      try {
        window.localStorage.setItem(key, text);
        forgetWrittenBeforeRead(key);
        delete unwrittenRecords[key];
        // What an earlier owner of this account added is in this record too.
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
      // The shared record is still to be stored, so the changes are kept for
      // the next start, which reads the copy again. What the counters added in
      // an account is in that account's record now, so it goes; where
      // localStorage refused that record too, it goes once the copy has it
      // (below). What they added to the shared totals (sharedCounted) stays, as
      // it is in no copy until the shared record is stored.
      for (const owner of Object.keys(beforeRestore.own)) {
        if (ownersAwaitingCopy.indexOf(owner) === -1) beforeRestore.own[owner].counted = {};
      }
      saveBeforeRestore();
    }
    backupChecked = true;
    // No copy, while localStorage has settings: those are copied.
    if (!restored && sharedConfigStored) copyStoredToBackup();
    // Copied only if something was written meanwhile, or the restore kept changes.
    if (backupMissed || sharedChangedByRestore) scheduleWrite();
    const awaiting = sharedRestorePending ? ownersAwaitingCopy : [];
    const awaitingRecords = recordsAwaitingCopy;
    if (ownerRecordsToCopy.length) {
      copyToBackup(ownerRecordsToCopy, awaiting.length ? (ok) => {
        // Not stored: the next start applies them to the copy's older record, once.
        if (!ok || !sharedRestorePending) return;
        // The copy is now ahead of the record in localStorage: marked, so the
        // next start takes the copy's. If the mark is refused, the additions
        // stay in the journal.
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
 * Copies the settings localStorage held at the start, a little after it, so the
 * copy is there before anything is changed.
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

/** For the whole of the app's life, and a change of any setting: which one is in the detail. */
export function configAddListenerForEvery(callback) {
  everyListeners.push(callback);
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
