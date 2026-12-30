/**
 * What the settings screen shows (settings-panel.js draws it): the topics,
 * their rows with an explanation each, the choices of a setting and what it
 * needs first. The names are in config.js.
 */
import {
  aiVideoModes, clockBackgroundModes, clockCorners, clockFaces, clockHourModes, clockModes, configGetDefault, configRead, dearrowThumbnailFallbacks,
  dearrowTitleFormats, dimIdleModes, forceQualityModes, hiddenOnSubscriptions, liveChatBackgrounds, liveChatSides, liveChatSizes, logoStyles,
  maxVideoAgeModes, maxVideoLengthModes, minVideoLengthModes, outsideActions,
  sbMinSegmentLengthModes, sbModes, sbModesHighlight, searchDurationModes, searchFeatureModes, searchTypeModes, searchUploadDateModes,
  seekStepModes, shortcutActions, subtitleBackgroundModes, subtitleDelayModes, subtitleOpacityModes,
  subtitleOutlineModes, subtitlePositionModes, subtitlesAtStartModes, subtitleTextColorModes, thumbnailQualityModes,
  thumbnailTextModes, tileSizeModes, timeRemainingModes, uiThemes, videoCodecModes, videoPreviewModes,
  videoQualityDisplayModes, videoZoomModes
} from './config.js';
import { titleFormatChoices } from './dearrow/index.js';
import { canForceCodec } from './force-codec.js';
import { GUIDE_FIT_SUPPORTED } from './guide-fit.js';
import { speedRuns, quickSpeedRuns } from './playback-speed.js';
import { startPages } from './sidebar.js';
import { subtitleTranslateLanguages } from './subtitle-translate.js';
import { tileSizeSupported } from './tile-size.js';
import { isRightToLeft } from './utils.js';
import { isWebOS25, simulatorMode } from './webos-utils.js';

/**
 * The topics. A row is a heading (a string) or [key, explanation, when it
 * applies (at once if left out)]; a key that starts with @ is no setting, but a
 * row that does or lists something. `scene` picks the drawing
 * (settings-pictures.js), which stands beside the rows with `picture`, else
 * only beside the choices of one.
 */
const written = () => [
  {
    name: 'Home feed', scene: 'feed', picture: true, rows: [
      'Hide from the feed',
      ['enableAdBlock', 'Takes the ads out of Home, Search and Shorts, and stops them in videos.'],
      ['removeGlobalShorts', 'Takes out the Shorts rows and every Short. One that opens all the same is closed.'],
      ['removeLiveVideos', 'Takes out streams that are live now.'],
      ['removeUpcomingVideos', 'Takes out premieres and streams that have not started.'],
      ['removeMembersOnly', 'Takes out videos you can only watch as a paying member of the channel.'],
      ['removeFilmsToBuy', 'Takes out films you have to buy or rent first. Free films stay.'],
      ['removeMixes', 'Takes out the playlists YouTube makes itself. Albums and charts stay.'],
      ['removeTopLiveGames', 'Takes out the row of games people stream now.'],
      ['removeMostRelevant', 'Takes out the row YouTube puts above your newest subscriptions.'],
      ['hideRecommendedVideos', 'Takes out the rows of recommended videos under a playing video.'],
      ['hideWatchedVideos', 'Takes out videos you have seen 90% of. They stay in History, Library and playlists.'],
      ['hideDuplicateVideos', 'Shows a video only the first time it turns up on a page.'],
      ['subscriptionsFilters', 'Pick what Subscriptions shows. A kind you leave alone follows the other pages.'],
      ['aiVideos', 'Videos YouTube itself labels as AI. Marked puts a badge on them. Hidden needs Ads set to Hidden.'],
      ['minVideoLength', 'Takes out videos shorter than this.'],
      ['maxVideoLength', 'Takes out videos longer than this. A stream that is live now has no length: it stays.'],
      ['maxVideoAge', 'Takes out videos uploaded longer ago than this.'],
      'Never show these',
      ['blockedChannels', "Videos of these channels are taken out everywhere but on the channel's own page and in playlists."],
      ['blockedKeywords', 'Takes out videos with one of these words in the title.'],
      ['blockedWordsInNames', 'The words above also take out videos of a channel with one of them in its name, and rows of Home with one in their name.'],
      ['hiddenRows', 'Rows with one of these names are taken out of Home and its topics, such as Gaming. With More in the long-press menu on, "Hide row" on the first videos of a row adds it.']
    ]
  },
  {
    name: 'Browsing', scene: 'browse', picture: true, rows: [
      'Start and menu',
      ['startPage', 'The page the app opens on.', 'next start'],
      ['hiddenSidebarEntries', 'Pick what the left menu shows. Home always stays.', 'next start'],
      ['fitPageBesideGuide', 'Shrinks the page when the left menu is open, instead of pushing it off the screen.'],
      ['extendLongPressMenu', "Adds Add to queue, Not interested, Don't recommend channel, Block channel and, on Home, Hide row."],
      'Thumbnails and titles',
      ['thumbnailQuality', 'Original is the safest, Fast is the sharpest, Smooth is the lightest for the TV.'],
      ['thumbnailSize', 'Smaller ones, so more fit in a row.'],
      ['thumbnailTextSize', 'Full size keeps the titles as big as at 100%.'],
      ['keepFocusedRowSize', 'YouTube draws the chosen row bigger on Home. This keeps it like the others.'],
      ['scrollLongTitles', 'A title that is cut off scrolls after 2 seconds on it.'],
      ['playlistNumbers', 'Each video of a playlist shows its place in the list. Not where removed or private videos are missing.'],
      ['dearrowUntranslatedTitles', 'Shows titles as the uploader wrote them, not translated into your language.'],
      'Previews',
      ['videoPreviews', 'What plays when you stop on a video in the feed.'],
      ['continuePreviews', 'OK on a playing preview goes on with it full screen, without loading again.'],
      ['previewsOpenVideo', 'A preview left playing opens its video after this time.'],
      ['playlistPreviews', 'Also in Watch later. Some webOS 25 TVs play only their sound.'],
      ['fixBlackPreviews', 'For a preview that has sound but shows a black tile.'],
      'Search',
      ['searchUploadDate', 'Search shows only videos this new.'],
      ['searchDuration', 'Search shows only videos this long.'],
      ['searchType', 'Search shows only this kind.'],
      ['searchFeature', 'Search shows only videos that have this.'],
      ['keyboardSearch', 'The letters of a USB or Bluetooth keyboard go into Search.']
    ]
  },
  {
    name: 'Picture and sound', scene: 'video', picture: true, rows: [
      'Picture',
      ['forceQuality', 'Plays the best quality there is, up to this size. One you pick in the player still wins.'],
      ['removeUpscaledFormats', "Leaves out YouTube's Super resolution levels, made from a smaller video."],
      ['showVideoQuality', 'Tells you which quality is playing.'],
      ['forceVideoCodec', 'Only change this if videos stutter on your TV.', 'next video'],
      ['videoZoom', 'Fill crops the picture to the whole screen, for old 4:3 videos.'],
      'Sound',
      ['forceOriginalAudio', 'Plays the original sound when the video is also dubbed.', 'next video'],
      ['audioOnlyStream', 'In sound-only mode the picture is not downloaded either. Works at normal speed.']
    ]
  },
  {
    name: 'Subtitles', scene: 'subs', picture: true, rows: [
      'Language',
      ['subtitlesAtStart', 'Translated turns on only subtitles in the language below.', 'next video'],
      ['subtitleTranslateLang', 'Adds subtitles in this language when the video has none. YouTube translates them.', 'next video'],
      ['noSubtitlesSpokenLanguage', 'With Translated: a video already in that language starts without subtitles.', 'next video'],
      ['subtitleDelay', 'For subtitles out of step with the sound.', 'next subtitles'],
      'How they look',
      ['subtitleSentences', 'Automatic subtitles come a sentence at a time, not word by word.', 'next subtitles'],
      ['subtitlePosition', 'Lifts the subtitles, for a soundbar that covers the bottom of the picture.'],
      ['subtitleTextColor', 'The colour of the letters.'],
      ['subtitleOutline', 'The dark edge around the letters.'],
      ['subtitleBackground', 'The box behind the letters.'],
      ['subtitleOpacity', 'Lower is fainter. Kind to an OLED screen.']
    ]
  },
  {
    name: 'Player', scene: 'player', picture: true, rows: [
      'Speed and seeking',
      ['enablePlaybackSpeed', 'Adds speeds from 0.25x to 2x to the player. Needs webOS 4 or newer.'],
      ['rememberPlaybackSpeed', 'Starts the app at the speed you last picked, not at 1x.'],
      ['quickSpeedChange', 'A new speed starts without loading the video again. Needs webOS 5 or newer. Applies from the next video.'],
      ['seekStep', 'How far one press jumps while the controls are hidden.'],
      ['enableScrollSeek', "The Magic Remote's wheel moves the video when the seek bar is chosen."],
      'On the screen',
      ['timeRemainingMode', 'Shows how much is left, or when the video will end.'],
      ['showMostReplayed', 'Draws the parts people watch again above the seek bar.'],
      ['enableReturnYouTubeDislike', 'Brings the number back. The id of every video you open goes to Return YouTube Dislike.'],
      ['hideEndcards', 'The video tiles that cover the picture in the last seconds.'],
      ['hidePromoButtons', "Three buttons in the player's row.", 'next video'],
      ['hideLiveChat', "The viewers' messages over a live stream. Hidden, the TV does not load them either.", 'next video'],
      ['liveChatSide', "On the side of the title the chat is not there while the player's bar is up."],
      ['liveChatSize', 'The letters and the pictures get smaller together. Close an open chat and open it again after a change.'],
      ['liveChatBackground', 'Faint: the video shows through behind the messages.'],
      ['shrinkVideoBesideMenus', 'The video gets smaller and plays on next to the comments and menus, not behind them.'],
      ['searchOverVideo', 'Yellow opens the search and the video plays on behind it. Yellow again returns to the video.'],
      ['openCommentsAtEnd', 'Opens the comments when the video is over. With autoplay on, the next video starts 5 seconds after you close them, unless you press a key.'],
      ['nextShortAtEnd', 'At the end of a Short the next one starts. After an hour without a key the Short repeats.'],
      ['removeLowMemoryStyle', 'Takes away the boxes YouTube puts behind titles and times to save memory.']
    ]
  },
  {
    name: 'SponsorBlock', scene: 'sponsor', picture: true, rows: [
      ['enableSponsorBlock', 'Skips the parts other viewers have marked, such as paid promotion.'],
      'What to do with each part, and its colour',
      ['sbMode_sponsor', 'Paid promotion inside the video.'],
      ['sbMode_intro', 'An opening or a pause with nothing in it.'],
      ['sbMode_outro', 'End cards and credits.'],
      ['sbMode_interaction', 'Reminders to like, subscribe or follow.'],
      ['sbMode_selfpromo', "Unpaid promotion: merchandise, donations, the channel's other videos."],
      ['sbMode_musicofftopic', 'Parts of a music video that are not music.'],
      ['sbMode_filler', 'Jokes and detours that the video does not need.'],
      ['sbMode_hook', 'The teaser at the start, and hellos and goodbyes.'],
      ['sbMode_preview', 'What is coming up, or what happened last time.'],
      ['sbMode_highlight', 'The one moment most people came for.'],
      ['@segments', 'The parts marked in the video that is open.'],
      'More',
      ['sbMinSegmentLength', 'Parts shorter than this are played, not skipped.'],
      ['skipSegmentsOnce', 'If you go back to a skipped part, it plays.'],
      ['enableMutedSegments', 'Some parts turn the sound off and let the picture play.'],
      ['sbPeriodicRefresh', 'Asks again while the video plays, for parts marked just now.'],
      ['sbFullVideoLabel', 'Shows an icon when the whole video is an advertisement.'],
      ['sbShowTimeWithSkips', 'Shows how long the video is with the skipped parts left out.'],
      ['sbCommunityChapters', 'Next and Previous chapter use these when the video has none of its own.'],
      ['sbWhitelistChannels', 'Nothing is skipped on the videos of these channels.'],
      ['sbReportSkips', 'Tells SponsorBlock which parts were skipped, for the people who marked them.'],
      ['@saved', 'What skipping has saved you. OK starts the count again.']
    ]
  },
  {
    name: 'DeArrow', scene: 'dearrow', picture: true, rows: [
      ['enableDeArrow', 'Swaps clickbait titles and pictures for ones written by viewers.'],
      ['dearrowShowBadge', 'Puts the DeArrow logo on the tiles of those videos.'],
      'Titles',
      ['dearrowCrowdTitles', 'Uses the title viewers voted for.'],
      ['dearrowCasualMode', 'A title that voters found funny, clever or clear stays as it is.'],
      ['dearrowTitleFormatting', 'Evens out capitals. webOS 3 to 5 have Title Case alone.'],
      ['dearrowCleanEmojis', 'Takes emojis and fancy letters out of titles.'],
      'Pictures',
      ['dearrowCrowdThumbnails', 'Uses the frame viewers voted for.'],
      ['dearrowThumbnailFallback', "For a random frame, the id of every video shown goes to DeArrow's server."]
    ]
  },
  {
    name: 'Remote', scene: 'remote', picture: true, rows: [
      'Colour keys',
      ['shortcut_key_red', 'One press in the app does this.'],
      ['shortcut_key_green', 'One press in the app does this. One press of a colour or number key has to open the settings.'],
      ['shortcut_key_yellow', "One press in the app does this. With None, YouTube's own search key works."],
      ['shortcut_key_blue', 'One press in the app does this.'],
      'Colour keys, outside a video',
      ['shortcut_outside_red', 'What one press does on every page but a video or a Short.'],
      ['shortcut_outside_green', 'What one press does on every page but a video or a Short.'],
      ['shortcut_outside_yellow', 'What one press does on every page but a video or a Short.'],
      ['shortcut_outside_blue', 'What one press does on every page but a video or a Short.'],
      'Colour keys, held for 2 seconds',
      ['shortcut_hold_red', 'With one set, what one press does waits until you let go.'],
      ['shortcut_hold_green', 'With one set, what one press does waits until you let go.'],
      ['shortcut_hold_yellow', 'With one set, what one press does waits until you let go.'],
      ['shortcut_hold_blue', 'With one set, what one press does waits until you let go.'],
      'Number keys, on remotes that have them',
      ['shortcut_key_1', 'One press in the app does this.'],
      ['shortcut_key_2', 'One press in the app does this.'],
      ['shortcut_key_3', 'One press in the app does this.'],
      ['shortcut_key_4', 'One press in the app does this.'],
      ['shortcut_key_5', 'One press in the app does this.'],
      ['shortcut_key_6', 'One press in the app does this.'],
      ['shortcut_key_7', 'One press in the app does this.'],
      ['shortcut_key_8', 'One press in the app does this.'],
      ['shortcut_key_9', 'One press in the app does this.'],
      ['shortcut_key_0', 'One press in the app does this.'],
      'More buttons, on remotes that have them',
      ['shortcut_key_33', 'One press in the app does this. Not every TV passes this button on to apps.'],
      ['shortcut_key_34', 'One press in the app does this. Not every TV passes this button on to apps.'],
      ['shortcut_key_413', "One press in the app does this. With None, YouTube's own Stop works: it leaves the video. Not every TV passes this button on to apps."],
      ['shortcut_key_457', 'One press in the app does this. Not every TV passes this button on to apps.'],
      ['shortcut_key_1056', 'One press in the app does this. Not every TV passes this button on to apps.'],
      ['shortcut_key_458', 'One press in the app does this. Not every TV passes this button on to apps.']
    ]
  },
  {
    name: 'Appearance', scene: 'look', picture: true, rows: [
      'Colours and light',
      ['uiTheme', 'The colours of this settings screen.'],
      ['removeBlackBorders', "YouTube's buttons and this screen look like glass. With OLED care this screen stays black."],
      ['enableOledCareMode', 'True black everywhere, to spare an OLED screen. The frame round a Short goes out 4 seconds after the last key.'],
      ['videoShelfOpacity', 'How strong the black behind the rows under a video is, with OLED care on.'],
      ['uiBrightness', "Dims YouTube's menus and pictures, never the playing video."],
      ['dimIdleMenus', 'When no key is pressed, to spare an OLED screen. Any key brings the light back. Never while a video or a preview plays.'],
      ['disableAnimations', 'Off makes the menus feel quicker on an old TV.'],
      ['logoStyle', 'The logo at the top of every page.'],
      'Clock',
      ['clockMode', 'Shows the time in the corner.'],
      ['clockFace', 'How the clock looks. All but Digits show the time only, without the date.'],
      ['clockCorner', "Top right goes left by itself on a playlist's page. At the bottom the clock is not there while the player's bar is up, and goes to the top over a live chat."],
      ['clockHours', "For the clock, and for the time a video ends. The TV's language decides, unless you pick."],
      ['clockDuringPlayback', 'Keeps the clock on the screen while a video plays.'],
      ['clockHiddenInMenus', 'Hides the clock on Home, Search and the other pages. It shows only with a video.'],
      ['clockOnlyAfterKey', 'The clock goes out 10 seconds after the last key, to spare an OLED screen. Any key brings it back.'],
      ['clockEndTime', 'Beside the clock, while a video is open. It follows a pause, a jump and the speed.'],
      ['showWatchTime', 'Beside the clock: how long videos have played since the app started.'],
      ['clockBackground', 'The box behind the digits. The other clock faces have their own.']
    ]
  },
  {
    name: 'App', scene: 'app', picture: true, rows: [
      'Who is watching',
      ['enableAutoLogin', 'Goes past the screens YouTube stops you with at the start.', 'next start'],
      ['autoSelectAccount', 'Goes straight to your account, without asking who is watching.', 'next start'],
      ['perAccountSettings', 'Each account keeps its own choices and queue.'],
      'On this TV',
      ['enableTrackingBlock', 'Stops part of what YouTube reports about how you use the app.'],
      ['disableNotifications', 'The short messages this app shows in the corner.'],
      ['pointerSettingsButton', "A button in the corner that the Magic Remote's pointer can click to open this screen."],
      ['keepAppOpenWhenPaused', 'YouTube closes itself 20 minutes after you pause. This stops that.'],
      ['blockWebosCast', "LG's casting service gets in the way of casting to the app."],
      'Updates',
      ['@update', ''],
      ['checkForUpdates', 'Once a day, when you open the app.'],
      ['showWhatsNew', 'A list of the changes, once after an update.'],
      'Start again',
      ['@restart', 'As if you closed the app and opened it again. A running sleep timer is then off.'],
      ['@reset', 'Sets every setting back to its default. Settings per account and the time saved stay as they are.'],
      ['@clear', 'For a TV that gets only low quality or keeps loading. Your settings and accounts stay, and the app restarts.'],
      'Support',
      ['@kofi', 'The app is free and stays free. If you would like to support it, scan the code with your phone.'],
      ['@github', 'The list of changes, and the place to report a problem.']
    ]
  }
];

/** The topics as the screen uses them. Made when it is first opened: the start of the app needs none of this. */
export function makeTopics() {
  const topics = written();
  // The row of a setting, with the scene of the topic it belongs to as its last item.
  const rowOf = {};
  topics.forEach((topic) => {
    topic.rows = topic.rows.filter((row) => typeof row === 'string' || offered(row[0]));
    topic.rows.forEach((row) => { if (typeof row !== 'string') rowOf[row[0]] = { key: row[0], text: row[1], when: row[2] || '', scene: topic.scene }; });
  });
  topics.unshift({
    name: 'Overview', scene: 'look',
    rows: ['Used most', ['enableAdBlock'], ['enableSponsorBlock'], ['removeGlobalShorts'], ['forceQuality'],
      'For this TV', ['enableOledCareMode'], ['uiTheme']]
  });
  topics.forEach((topic) => { topic.rows = topic.rows.map((row) => (typeof row === 'string' ? row : rowOf[row[0]])); });
  return topics;
}

/** Whether this TV has any use for the setting. */
function offered(key) {
  switch (key) {
    // Where userScript.js starts it: webOS 25 and newer, not the simulator.
    case 'blockWebosCast': return isWebOS25() && !simulatorMode;
    // From webOS 25 on, the TV does not pass a keyboard's letters to an app.
    case 'keyboardSearch': return !isWebOS25();
    case 'fitPageBesideGuide': return GUIDE_FIT_SUPPORTED;
    case 'thumbnailSize':
    case 'thumbnailTextSize': return tileSizeSupported;
    default: return true;
  }
}

const TABLES = {
  aiVideos: aiVideoModes, minVideoLength: minVideoLengthModes, maxVideoLength: maxVideoLengthModes, maxVideoAge: maxVideoAgeModes,
  thumbnailQuality: thumbnailQualityModes, thumbnailTextSize: thumbnailTextModes, videoPreviews: videoPreviewModes,
  searchUploadDate: searchUploadDateModes, searchDuration: searchDurationModes, searchType: searchTypeModes,
  searchFeature: searchFeatureModes, forceQuality: forceQualityModes, showVideoQuality: videoQualityDisplayModes,
  forceVideoCodec: videoCodecModes, videoZoom: videoZoomModes, subtitlesAtStart: subtitlesAtStartModes,
  subtitleTranslateLang: subtitleTranslateLanguages, subtitleDelay: subtitleDelayModes,
  subtitlePosition: subtitlePositionModes, subtitleTextColor: subtitleTextColorModes,
  subtitleOutline: subtitleOutlineModes, subtitleBackground: subtitleBackgroundModes,
  subtitleOpacity: subtitleOpacityModes, seekStep: seekStepModes, dimIdleMenus: dimIdleModes, timeRemainingMode: timeRemainingModes,
  sbMinSegmentLength: sbMinSegmentLengthModes, sbMode_highlight: sbModesHighlight,
  dearrowTitleFormatting: titleFormatChoices(dearrowTitleFormats), dearrowThumbnailFallback: dearrowThumbnailFallbacks,
  uiTheme: uiThemes, logoStyle: logoStyles, clockMode: clockModes, clockFace: clockFaces, clockCorner: clockCorners, clockHours: clockHourModes,
  clockBackground: clockBackgroundModes, liveChatSide: liveChatSides, liveChatSize: liveChatSizes, liveChatBackground: liveChatBackgrounds
};

// Switches that take something away say so; the two named "disable..." are shown the right way round.
const HIDES = ['enableAdBlock', 'removeGlobalShorts', 'removeLiveVideos', 'removeUpcomingVideos', 'removeMembersOnly', 'removeFilmsToBuy',
  'removeMixes', 'removeTopLiveGames', 'removeMostRelevant', 'hideRecommendedVideos', 'hideWatchedVideos',
  'hideDuplicateVideos', 'hideEndcards', 'hidePromoButtons', 'hideLiveChat'];
const REVERSED = ['disableNotifications', 'disableAnimations'];

function percents(from, to, by) {
  const out = [];
  for (let v = from; v >= to; v -= by) out.push({ value: v, text: v + '%' });
  return out;
}

const made = {};

/** The choices of a setting as [{ value, text }], in the order they are shown. */
export function choicesOf(key) {
  // There YouTube's own place for the chat is on the left.
  if (key === 'liveChatSide' && isRightToLeft()) return [{ value: 'right', text: liveChatSides.left }, { value: 'left', text: liveChatSides.right }];
  // The start pages are not kept: YouTube's menu can come with others.
  return key === 'startPage' ? startPages() : made[key] || (made[key] = makeChoices(key));
}

function makeChoices(key) {
  if (key === 'videoShelfOpacity') return percents(100, 0, 5);
  if (key === 'uiBrightness') return percents(100, 40, 10);
  // On: YouTube's own time.
  if (key === 'previewsOpenVideo') return [{ value: false, text: 'Off' }].concat([5, 10, 20, 30].map((s) => ({ value: s, text: s + ' s' })), { value: true, text: '40 s' });
  const table = key === 'thumbnailSize' ? tileSizeModes : TABLES[key] ||
    (key.indexOf('sbMode_') === 0 ? sbModes : key.indexOf('shortcut_outside_') === 0 ? outsideActions : key.indexOf('shortcut_') === 0 ? shortcutActions : null);
  if (table) {
    const list = Object.keys(table).map((value) => ({ value, text: table[value] }));
    // An object lists number keys upwards: here 100%, YouTube's own size, comes first.
    return key === 'thumbnailSize' || key === 'liveChatSize' ? list.reverse() : list;
  }
  const off = { value: false, text: 'Off' };
  const on = { value: true, text: 'On' };
  if (HIDES.indexOf(key) !== -1) return [{ value: false, text: 'Shown' }, { value: true, text: 'Hidden' }];
  if (REVERSED.indexOf(key) !== -1) return [{ value: false, text: 'On' }, { value: true, text: 'Off' }];
  return [off, on];
}

/** Why a choice of a setting cannot be made, or ''. */
export function refusalOf(key, value) {
  // The clock would be nowhere: at the bottom it is there with a video only by Also during a video.
  if (key === 'clockCorner' && isLow(value) && configRead('clockHiddenInMenus') && !configRead('clockDuringPlayback')) return 'Needs Also during a video';
  return key === 'forceVideoCodec' && !canForceCodec(value) ? 'Not on this TV' : '';
}

const isLow = (corner) => /^bottom/.test(corner);

/** What a row is: 'names' (a list to add to and take from), 'menu' (a list of switches), 'do' (an @ row) or 'choice'. */
export function kindOf(key) {
  if (key.charAt(0) === '@') return 'do';
  if (key === 'hiddenSidebarEntries' || key === 'subscriptionsFilters') return 'menu';
  return Array.isArray(configGetDefault(key)) ? 'names' : 'choice';
}

/** The setting with the seek bar colour of a SponsorBlock part, or null. */
export function colourKeyOf(key) {
  if (key.indexOf('sbMode_') !== 0) return null;
  return key === 'sbMode_highlight' ? 'poi_highlightColor' : key.slice(7) + 'Color';
}

/** What has to be set first for the row to do anything, or that this TV cannot do it; '' for a row that works. */
export function needOf(row) {
  const { key, scene } = row;
  if (((scene === 'feed' && key !== 'enableAdBlock' && key !== 'aiVideos') || key === 'enableTrackingBlock') && !configRead('enableAdBlock')) return 'Set Ads to Hidden first.';
  // The time saved and the list of parts are there to look at either way.
  if (scene === 'sponsor' && key !== 'enableSponsorBlock' && key.charAt(0) !== '@' && !configRead('enableSponsorBlock')) return 'Turn on SponsorBlock first.';
  if (scene === 'dearrow' && key !== 'enableDeArrow' && !configRead('enableDeArrow')) return 'Turn on DeArrow first.';
  if (key === 'dearrowThumbnailFallback' && !configRead('dearrowCrowdThumbnails')) return 'Turn on Better pictures first.';
  if (['clockFace', 'clockCorner', 'clockDuringPlayback', 'clockHiddenInMenus', 'clockOnlyAfterKey', 'clockEndTime', 'showWatchTime', 'clockBackground'].indexOf(key) !== -1 && configRead('clockMode') === 'off') return 'Turn on the clock first.';
  // Turned off again it always can be.
  if ((key === 'clockEndTime' || (key === 'clockHiddenInMenus' && !configRead(key))) && isLow(configRead('clockCorner')) && !configRead('clockDuringPlayback')) return 'Turn on Also during a video first.';
  if (key === 'clockDuringPlayback' && configRead(key) && isLow(configRead('clockCorner')) && configRead('clockHiddenInMenus')) return 'Turn off Not in the menus first.';
  if (key === 'clockHours' && configRead('clockMode') === 'off' && ['end', 'both'].indexOf(configRead('timeRemainingMode')) === -1) return 'Turn on the clock first, or Ends at under Player.';
  if ((key === 'enablePlaybackSpeed' || key === 'rememberPlaybackSpeed') && !speedRuns()) return 'Not on this TV.';
  if (key === 'quickSpeedChange' && !quickSpeedRuns()) return 'Not on this TV.';
  if ((key === 'rememberPlaybackSpeed' || key === 'quickSpeedChange') && !configRead('enablePlaybackSpeed')) return 'Turn on the speed menu first.';
  if (/^liveChat/.test(key) && configRead('hideLiveChat')) return 'Set Live chat to Shown first.';
  if (key === 'videoShelfOpacity' && !configRead('enableOledCareMode')) return 'Turn on OLED care first.';
  if (key === 'fixBlackPreviews' && configRead('enableOledCareMode')) return 'Always on with OLED care.';
  if (key === 'thumbnailTextSize' && configRead('thumbnailSize') === '100') return 'Pick a smaller thumbnail size first.';
  // Hidden on every page: those of Subscriptions have a say of their own.
  if (key === 'nextShortAtEnd' && configRead('enableAdBlock') && configRead('removeGlobalShorts') && hiddenOnSubscriptions('removeGlobalShorts')) return 'Set Shorts to Shown first.';
  return '';
}

/** Seek bar colours to pick from: the defaults of the ten parts first. */
export const COLOURS = ['#00d400', '#00ffff', '#0202ed', '#cc00ff', '#ffff00', '#ff9900', '#008fd6', '#ff1684', '#7300ff', '#395699',
  '#ffffff', '#b8c0c8', '#6b757e', '#e5383b', '#ff6b5e', '#ffb3a7', '#8a4b2a', '#c8e64c', '#1f8a4c', '#8ff0c0', '#14b8a6', '#7cc4ff',
  '#b79cff', '#ff9ae0'];
