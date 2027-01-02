/**
 * SponsorBlock's extras that the settings panel shares with sponsorblock.js:
 * Never Skip on These Channels, and the time saved as text. A module of its
 * own, so ui.js does not load sponsorblock.js ahead of its turn.
 */
import { configRead, configWrite } from './config.js';
import { showNotification } from './notifications.js';
import { isWatchAddress, openVideoId, playerVideoId, SELECTORS, videoIdOf } from './utils.js';

/**
 * The channel name of the video in the player, or '' while it is not known;
 * with `videoID`, also '' while the player still reports another video. Where
 * the player names no author (webOS 25), the title tray's channel, but only
 * when the player reports `videoID`, as the tray does not say whose it is.
 */
export function currentChannelName(videoID) {
  try {
    const player = document.getElementById(SELECTORS.PLAYER_ID) || document.querySelector('.html5-video-player');
    const data = player && typeof player.getVideoData === 'function' ? player.getVideoData() : null;
    if (!data) return '';
    if (videoID && typeof data.video_id === 'string' && data.video_id && data.video_id !== videoID) return '';
    const author = typeof data.author === 'string' ? data.author.trim() : '';
    if (author) return author;
    return videoID && data.video_id === videoID ? titleTrayChannel() : '';
  } catch {
    return '';
  }
}

/** The first item of the title tray's metadata line (the channel; for a joint video all its channels as one name), or ''. */
function titleTrayLine() {
  const line = document.querySelector('ytlr-video-title-tray ytlr-video-metadata-line yt-formatted-string');
  return line ? line.textContent.trim() : '';
}

/** Who uploaded the joint video on the watch page, or '': the page names its channels one by one ("DESH", " and ", "Young Fly"). */
function jointUploader() {
  const sections = document.querySelector('ytlr-watch-page')?.__instance?.props?.data?.contents?.singleColumnWatchNextResults?.results?.results?.contents;
  for (const section of Array.isArray(sections) ? sections : []) {
    const items = section?.itemSectionRenderer?.contents;
    for (const item of Array.isArray(items) ? items : []) {
      const runs = item?.videoMetadataRenderer?.owner?.videoOwnerRenderer?.title?.runs;
      if (runs?.length > 2 && typeof runs[0]?.text === 'string') return runs[0].text.trim();
    }
  }
  return '';
}

/** The channel of the video on the watch page, a joint one's uploader, or ''. */
export function titleTrayChannel() {
  const line = titleTrayLine();
  const uploader = line && jointUploader();
  // Only the uploader of the video the tray names.
  return uploader && line.indexOf(uploader) === 0 ? uploader : line;
}

/** What tiles name a joint video's channels by, all in one ("DESH and Young Fly"), or ''. */
export function jointName() {
  const line = titleTrayLine();
  return line === titleTrayChannel() ? '' : line;
}

/** Tells the list's entries for channel `name` (compared without case): also those of the joint video open by all its channels' names, as 1.0.1 listed it. */
function isEntryOf(name) {
  const own = name.toLowerCase();
  const names = [own];
  const joint = jointName();
  if (joint && titleTrayChannel().toLowerCase() === own) names.push(joint.toLowerCase());
  return (entry) => typeof entry === 'string' && names.indexOf(entry.trim().toLowerCase()) !== -1;
}

/** Whether `name` is on Never Skip on These Channels. */
export function isChannelWhitelisted(name) {
  if (!name) return false;
  const list = configRead('sbWhitelistChannels');
  return Array.isArray(list) && list.length > 0 && list.some(isEntryOf(name));
}

// The video the player had as an address with none in it opened (a playlist's): the
// player still names it until that playlist's own plays, which can be the same one.
let videoBefore = null;
window.addEventListener('hashchange', () => {
  videoBefore = isWatchAddress(location.hash) && !videoIdOf(location.hash) ? playerVideoId() : null;
});
window.addEventListener('yt-player-state-change', ({ detail }) => {
  if (detail && detail.state === 1) videoBefore = null;
});

/**
 * SponsorBlock: Never Skip on This Channel, a shortcut action: puts the channel
 * of the video playing on the list, or takes it off.
 */
export function toggleChannelWhitelist() {
  // The video being watched, so that the channel of the one before is not taken
  // while the next one loads. With no video open (a Short without v=) there is
  // nothing to check it by.
  const videoID = openVideoId();
  const name = videoID && videoID !== videoBefore ? currentChannelName(videoID) : '';
  if (!name) {
    // No video open: trying again finds none either.
    showNotification(videoID && currentChannelName() ? 'The channel is not known yet: try again in a moment' : 'No channel to add');
    return;
  }
  const list = Array.isArray(configRead('sbWhitelistChannels')) ? configRead('sbWhitelistChannels') : [];
  if (isChannelWhitelisted(name)) {
    const isIts = isEntryOf(name);
    configWrite('sbWhitelistChannels', list.filter((entry) => !isIts(entry)));
    showNotification(`SponsorBlock skips on ${name} again`);
  } else {
    configWrite('sbWhitelistChannels', list.concat([name]));
    showNotification(`SponsorBlock: nothing skipped on ${name}`);
  }
}

/** "1 h 23 min", "4 min 5 s", "12 s". */
export function formatTimeSaved(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h) return `${h} h ${m} min`;
  if (m) return `${m} min ${sec} s`;
  return `${sec} s`;
}
