/**
 * The drawings beside the settings: a small TV picture of what the chosen row
 * does. `picture(key, scene, look)` returns markup (markup.js). `look` gives
 * the settings as the screen sees them, a choice only being looked at included:
 * get(key), text(key), colour(key), and the logo's address. `line` is the id of
 * the chosen line of an open list.
 */
import { faceAt } from './clock-faces.js';
import { escapeText } from './markup.js';
import { configGetDesc, hiddenOnSubscriptions, otherKeys, subscriptionsKinds } from './config.js';
import { entryName, getSidebarEntries } from './sidebar.js';
import { skipKeyName } from './sponsorblock-skip-button.js';
import { isRightToLeft, localTimeFormat } from './utils.js';
import { VERSION_LABEL } from './version.js';
import qrKofiUrl from './icons/qr-kofi.svg';
import qrGithubUrl from './icons/qr-github.svg';

let look = null;
const on = (key) => !!look.get(key);

const ART = [
  ['#f4b36b', '#d9683a', '#7c2f2b', '#fbe3b1'], ['#8fd0d6', '#3f8f96', '#1d4c57', '#f7f2d8'], ['#c9b5e8', '#7a5fb0', '#3b2a63', '#ffe9c9'],
  ['#f2a7a0', '#b9474f', '#541c33', '#ffe1c4'], ['#b9d98a', '#5f9446', '#2c5230', '#fff3bf'], ['#9db9ee', '#4763b3', '#202f66', '#ffdfa8']
];

function art(i) {
  const a = ART[i % ART.length];
  return `<svg viewBox="0 0 164 92" preserveAspectRatio="xMidYMid slice"><rect width="164" height="92" fill="${a[0]}"/>` +
    `<circle cx="${30 + (i * 37) % 100}" cy="30" r="13" fill="${a[3]}"/>` +
    `<path d="M0 62C30 ${34 + (i % 4) * 5} 62 44 92 58s50 4 72-10v44H0z" fill="${a[1]}"/>` +
    `<path d="M0 78c40-18 70 4 104-8 24-8 42-4 60 2v20H0z" fill="${a[2]}"/></svg>`;
}

// [the setting that takes it away, title, badge]
const TILES = [
  ['', 'A week in the Dolomites by train', '18:24'], ['enableAdBlock', 'Switch your bank today', 'Ad'],
  ['removeGlobalShorts', 'He did not expect that', 'Short'], ['removeLiveVideos', 'Harbour camera, live', 'LIVE'],
  ['', 'How a clock keeps time', '11:02'], ['hideWatchedVideos', 'Bread without kneading', '9:40'],
  ['removeMixes', 'Mix: evening jazz', 'Mix'], ['', 'Repairing a 1974 radio', '31:15'], ['aiVideos', 'The lost city, rebuilt', '12:08'],
  ['removeUpcomingVideos', 'Premiere on Friday', 'Soon'], ['removeMembersOnly', 'Behind the scenes', 'Members'],
  ['removeFilmsToBuy', 'The Lighthouse Keeper', 'Buy'],
  ['hideDuplicateVideos', 'A week in the Dolomites by train', '18:24'], ['minVideoLength', 'Trailer', '0:48'],
  ['maxVideoLength', 'A fireplace, all night', '10:00:00'],
  ['maxVideoAge', 'Our first video, 2014', '7:21'], ['', 'Night train to Bucharest', '24:50'], ['', 'Fixing the old boat', '16:33'],
  ['', 'Soup for ten', '13:05'], ['removeTopLiveGames', 'Boss fight, live', 'LIVE'], ['removeMostRelevant', 'Most relevant for you', '6:15'],
  ['blockedChannels', 'From a channel you block', '10:10'], ['blockedKeywords', 'A title with your word', '8:30'],
  ['blockedWordsInNames', 'A channel with your word', '14:20'],
  ['hiddenRows', 'From a row you hide', '3:45']
];

function gone(key) {
  if (!key) return false;
  const value = look.get(key);
  if (Array.isArray(value)) return value.length > 0;
  if (key === 'aiVideos') return value === 'remove';
  return value !== '0' && !!value;
}

const CLOCK = { time: '20:15', datetime: '18 Dec, 20:15', daydatetime: 'Fri, 18 Dec, 20:15', fulldaydatetime: 'Friday, 18 December, 20:15' };

// A quarter past eight and later, as the app writes it.
const inEvening = (minute) => new Date(2026, 11, 18, 20, minute).getTime();
const evening = (minute) => localTimeFormat({ hour: 'numeric', minute: 'numeric' }, look.get('clockHours'))(inEvening(minute));

/** The clock, a face of its own at `size`. The large one lies over a video, its box on black. */
function clockBox(mode, goesOut, size = 9, ends = '') {
  if (!CLOCK[mode]) return '';
  const seen = goesOut ? 'opacity:.3;' : '';
  const face = faceAt(look.get('clockFace'), inEvening(15), look.get('clockHours'));
  const words = [face ? '' : CLOCK[mode].replace('20:15', evening(15)), ends, on('showWatchTime') ? '1 h 5 min watched' : ''].filter(Boolean).join(' \u00b7 ');
  const white = `rgba(255,255,255,${look.get('clockBackground') === 'faint' ? 0.04 : 0.14})`;
  const left = size > 9 && /Left$/.test(look.get('clockCorner'));
  return `<div style="display:flex;align-items:center${left ? ';flex-direction:row-reverse' : ''}">` +
    (words ? `<span style="${seen}font-size:18px;font-weight:600;padding:2px 8px;border-radius:5px;background:${size > 9 ? `linear-gradient(${white},${white}),rgba(0,0,0,.5)` : white}">${words}</span>` : '') +
    (face ? `<div style="${seen}margin-${left ? 'right' : 'left'}:${words ? 6 : 0}px;font-size:${size}px">${face}</div>` : '') + '</div>';
}

function home(key) {
  // Too short or too long goes whatever its kind, but for the tile this row is about.
  const minutes = (time) => parseInt(time, 10) * (/:.*:/.test(time) ? 60 : 1);
  const outside = (x) => x.tile[0] !== key && (minutes(x.tile[2]) < look.get('minVideoLength') || minutes(x.tile[2]) >= (Number(look.get('maxVideoLength')) || Infinity));
  let keep = TILES.map((tile, i) => ({ tile, i })).filter((x) => !gone(x.tile[0]) && !outside(x));
  // The kind this row is about comes to the front, so its tile is in the picture.
  const hit = keep.filter((x) => x.tile[0] === key)[0];
  if (hit) {
    keep = keep.filter((x) => x !== hit);
    keep.splice(1, 0, hit);
  }
  const bright = key === 'uiBrightness' ? look.get(key) / 100 : key === 'dimIdleMenus' && look.get(key) !== '0' ? 0.2 : 1;
  const logo = look.get('logoStyle');
  // A row greyed out until something else is on is drawn as with that on: here, and for DeArrow and SponsorBlock.
  const clock = key === 'clockHiddenInMenus' && on(key) ? 'off' :
    !CLOCK[look.get('clockMode')] && /^(?:clockFace|clockHours|clockHiddenInMenus|clockOnlyAfterKey|showWatchTime|clockBackground)$/.test(key) ? 'time' : look.get('clockMode');
  const tiles = keep.slice(0, 6).map((x) => {
    const [kind, title, badge] = x.tile;
    return `<div class="t${x === hit ? ' hit' : ''}"><div class="p">${art(x.i)}${kind === 'hideWatchedVideos' ? '<span class="wb"></span>' : ''}` +
      (kind === 'aiVideos' && look.get('aiVideos') === 'mark' ? '<span class="bdg" style="left:5px;right:auto;background:var(--fox);color:var(--foxink)">AI</span>' : '') +
      `<span class="bdg${kind === 'removeLiveVideos' ? ' red' : ''}">${badge}</span></div><div class="n">${title}</div></div>`;
  }).join('');
  return `<div class="yt" style="opacity:${bright}${on('enableOledCareMode') ? ';background:#000' : ''}"><div class="top">` +
    `<span class="logo" style="visibility:${logo === 'hidden' ? 'hidden' : 'visible'}"><i></i>${logo === 'premium' ? 'Premium' : 'YouTube'}</span>` +
    clockBox(clock, key === 'clockOnlyAfterKey' && on(key)) +
    `</div><div class="menu"><i></i><i></i><i></i><i></i><i></i></div><div class="grid">${tiles}</div></div>`;
}

// The film every player picture shows: a lake at sundown.
function film(zoom, narrow) {
  return `<svg viewBox="0 0 592 333" preserveAspectRatio="xMidYMid slice" style="transform:scale(${zoom || 1})">` +
    '<rect width="592" height="333" fill="#f3b27a"/><rect width="592" height="90" fill="#eb9a6c"/><circle cx="398" cy="132" r="40" fill="#fde6b4"/>' +
    '<path d="M0 168c60-58 112-70 168-22 40-40 92-36 136 10 52-34 120-40 180 2 40-26 76-26 108-6v60H0z" fill="#b8604f"/>' +
    '<path d="M0 196c84-32 150-22 226-2 96-26 220-22 366 4v30H0z" fill="#6f3a45"/><rect y="214" width="592" height="119" fill="#33475b"/>' +
    '<path d="M330 222h136l-18 6h-100zM346 238h104l-22 6h-60zM366 254h64l-14 5h-36z" fill="#fde6b4"/>' +
    '<path d="M0 262c70-22 150-18 214 12 40 18 70 40 84 59H0z" fill="#1a2430"/>' +
    '<path d="M120 262l10-30 9 12h16l9-12 10 30c-4 14-12 22-27 26-15-4-23-12-27-26z" fill="#1a2430"/>' +
    (narrow ? '<rect width="74" height="333" fill="#000"/><rect x="518" width="74" height="333" fill="#000"/>' : '') + '</svg>';
}

const note = (text) => `<div class="note">${text}</div>`;
const bar = (inside) => `<div class="bar">${inside}</div>`;
const times = (right, box) => `<div class="tm"><span style="${box || ''}">7:42</span><span style="${box || ''}">${right}</span></div>`;
const thumbs = (list, width) => list.map((i) => `<div class="t" style="width:${width}px;margin-left:12px"><div class="p">${art(i)}</div></div>`).join('');

function quality() {
  const mode = look.get('forceQuality');
  return mode === 'off' || mode === 'max' ? '2160p60' : escapeText(look.text('forceQuality')).replace('Up to ', '');
}

const commentsMenu = () => '<div style="position:absolute;right:0;top:0;bottom:0;width:196px;padding:20px 16px;background:#212121;font-size:19px;font-weight:600">Comments' +
  [130, 150, 110, 144].map((w) => `<div style="margin-top:20px;width:${w}px;height:9px;border-radius:5px;background:#777"></div><div style="margin-top:8px;width:${w - 34}px;height:9px;border-radius:5px;background:#4b4b4b"></div>`).join('') + '</div>';

const LINES = { hu: 'Itt minden este megáll az idő.', de: 'Hier steht abends die Zeit still.', es: 'Aquí el tiempo se para cada tarde.', fr: 'Ici, le temps s\u2019arrête chaque soir.', it: 'Qui ogni sera il tempo si ferma.' };
const LETTERS = { white: '#fff', lightGrey: '#cfcfcf', grey: '#9a9a9a', darkGrey: '#5f5f5f', yellow: '#ffe14a', orange: '#ffa640', red: '#f33', lightRed: '#ff8a8a' };
const BEHIND = { none: 'none', black50: 'rgba(0,0,0,.5)', black75: 'rgba(0,0,0,.75)', black100: '#000' };
const EDGES = {
  soft: '0 0 6px #000,0 0 6px #000', sharp: '1px 1px 0 #000,-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000',
  bold: '3px 0 0 #000,-3px 0 0 #000,0 3px 0 #000,0 -3px 0 #000,2px 2px 0 #000,-2px -2px 0 #000,2px -2px 0 #000,-2px 2px 0 #000'
};

function subtitles(key) {
  if (look.get('subtitlesAtStart') === 'off' && key !== 'subtitleSentences') return note('No subtitles at the start');
  const line = LINES[look.get('subtitleTranslateLang')] || 'Every evening, time stops here.';
  // Word by word: the last ones have not come yet.
  const text = key === 'subtitleSentences' && !on(key) ? line.split(' ').slice(0, -2).join(' ') : line;
  return `<div class="sub" style="bottom:${{ raised: 66, high: 112 }[look.get('subtitlePosition')] || 22}px;color:${LETTERS[look.get('subtitleTextColor')] || '#fff'};` +
    `opacity:${(parseInt(look.text('subtitleOpacity'), 10) || 100) / 100};text-shadow:${EDGES[look.get('subtitleOutline')] || 'none'}">` +
    `<span style="background:${BEHIND[look.get('subtitleBackground')] || 'rgba(0,0,0,.6)'}">${text}</span></div>` +
    (look.get('subtitleDelay') !== 'off' ? note(escapeText(look.text('subtitleDelay'))) : '');
}

const at = (style, inside) => `<div style="position:absolute;${style}">${inside || ''}</div>`;
const searchBar = (text) => at('left:24px;right:24px;top:26px;height:46px;line-height:46px;padding-left:20px;border-radius:23px;background:rgba(255,255,255,.16);font-size:21px;font-weight:600', text);

function player(key, scene) {
  const narrow = key === 'videoZoom';
  if (key === 'audioOnlyStream') {
    return '<div class="vid"><svg viewBox="0 0 592 333">' + [40, 90, 150, 70, 190, 120, 60, 160, 100, 50, 130, 80]
      .map((b, i) => `<rect x="${92 + i * 35}" y="${166 - b / 2}" width="18" height="${b}" rx="9" fill="#fbefdd"/>`).join('') + `</svg>${note(on(key) ? 'Only the sound is downloaded' : 'The unseen picture is downloaded too')}</div>`;
  }
  if (key === 'shrinkVideoBesideMenus') {
    return on(key) ? `<div class="vid" style="background:#0f0f0f"><div style="position:absolute;left:18px;top:62px;width:360px;height:203px;overflow:hidden;border-radius:6px">${film(1)}</div>${commentsMenu()}</div>` :
      `<div class="vid">${film(1)}${commentsMenu()}</div>`;
  }
  if (key === 'searchOverVideo') {
    return `<div class="vid" style="background:#0f0f0f">${on(key) ? film(1) + '<div style="position:absolute;top:0;right:0;bottom:0;left:0;background:rgba(0,0,0,.62)"></div>' : ''}` +
      searchBar('sunset') +
      `<div style="position:absolute;left:12px;top:104px;display:flex">${thumbs([1, 2, 3], 172)}</div>` +
      `<div style="position:absolute;left:12px;top:214px;display:flex">${thumbs([4, 5, 0], 172)}</div></div>`;
  }
  if (key === 'openCommentsAtEnd') {
    return `<div class="vid">${film(1)}<div class="shade"></div><div class="vt">The lake at sundown</div>${bar('<i class="pl" style="width:100%"></i>')}<div class="tm"><span>18:24</span></div>${on(key) ? commentsMenu() : ''}</div>`;
  }
  // The boxes YouTube's memory saving style puts behind the text.
  const box = key === 'removeLowMemoryStyle' && !on(key) ? 'background:#000;padding:2px 8px' : '';
  let h = '<div class="vid">' + film(narrow && look.get('videoZoom') === 'fill' ? 1.34 : 1, narrow);
  if (scene === 'subs') return h + subtitles(key) + '</div>';

  const shown = look.get('showVideoQuality');
  const about = [];
  if (key === 'showVideoQuality' && (shown === 'title' || shown === 'both')) about.push(quality());
  if (key === 'enableReturnYouTubeDislike' && on(key)) about.push('12K likes, 214 dislikes');
  if (key === 'hidePromoButtons' && !on(key)) about.push('Ask &nbsp; Thanks &nbsp; Shop');
  h += `<div class="shade"></div><div class="vt" style="${box}">The lake at sundown</div><div class="vm">${about.join(' ')}</div>${bar('<i class="pl" style="width:42%"></i>')}`;
  if (key === 'showMostReplayed' && on(key)) {
    h += '<svg viewBox="0 0 544 44" style="left:24px;right:24px;bottom:48px;top:auto;width:544px;height:44px"><path d="M0 44V34c40-4 60-24 96-20s50 22 90 20 44-34 84-32 46 34 90 30 60-18 96-14 52 14 88 16v10z" fill="rgba(255,255,255,.62)"/></svg>';
  }
  const left = key === 'timeRemainingMode' ? look.get(key) : 'off';
  h += times(left === 'remaining' ? '10:42 left' : left === 'end' ? `ends at ${evening(26)}` : left === 'both' ? `10:42 left, ends at ${evening(26)}` : '18:24', box);
  if (key === 'enableScrollSeek' && on(key)) {
    h += note('Wheel: back or forward') + '<div style="position:absolute;left:42%;bottom:33px;width:22px;height:22px;border-radius:11px;background:#f03;box-shadow:0 0 0 4px #fff"></div>';
  }
  if (key === 'forceQuality' || (key === 'showVideoQuality' && (shown === 'start' || shown === 'both'))) h += note(quality());
  if (key === 'enablePlaybackSpeed' && on(key)) h += note('0.25x to 2x');
  if (key === 'rememberPlaybackSpeed') h += note(on(key) ? 'Starts at 1.5x' : 'Starts at 1x');
  if (key === 'quickSpeedChange') h += note(on(key) ? 'Goes on at 1.5x' : 'Loads, then 1.5x');
  if (key === 'seekStep') h += note(look.get(key) === '0' ? 'Jumps as YouTube does' : 'Jumps ' + escapeText(look.text(key)));
  if (key === 'hideEndcards' && !on(key)) {
    h += `<div style="position:absolute;right:24px;top:40px;display:flex">${thumbs([1, 2], 150)}</div>`;
  }
  if (key === 'hideLiveChat' && !on(key)) h += chat('right:24px;top:84px;background:rgba(0,0,0,.6)');
  return h + '</div>';
}

const chat = (style) => at(`width:226px;padding:10px 14px;border-radius:10px;font-size:17px;line-height:27px;font-weight:500;${style}`,
  [['Anna', 'Hello from Oslo'], ['Ben', 'What a view!'], ['Mia', 'Is this live?']].map(([name, says]) => `<div><b style="color:#aaa">${name}</b>&nbsp; ${says}</div>`).join(''));

/** The chat over the video alone: its side, its size and its background. */
function chatLook() {
  const side = (look.get('liveChatSide') === 'left') === isRightToLeft() ? 'right' : 'left';
  return `<div class="vid">${film(1)}` + chat(`${side}:24px;bottom:24px;transform:scale(${look.get('liveChatSize') / 100});transform-origin:${side} bottom;` +
    `background:rgba(6,6,6,${look.get('liveChatBackground') === 'faint' ? 0.55 : 1})`) + '</div>';
}

// [the part, where it starts and how long it is in percent, its name in the picture]
const PARTS = [['hook', 0, 2.4, 'Hook'], ['intro', 3.4, 6, 'Intro'], ['sponsor', 18, 12, 'Sponsor'], ['filler', 34, 5, 'Filler'],
  ['selfpromo', 43, 8, 'Self-promotion'], ['highlight', 53.5, 1.2, 'Highlight'], ['preview', 58, 5, 'Recap'], ['interaction', 66, 5, 'Reminder'],
  ['musicofftopic', 75, 8, 'Talk'], ['outro', 88, 11, 'Credits']];

function sponsor(key) {
  const part = PARTS.filter((p) => 'sbMode_' + p[0] === key)[0] || PARTS[2];
  const sb = key !== 'enableSponsorBlock' || on(key);
  const marks = !sb ? '' : PARTS.filter((p) => look.get('sbMode_' + p[0]) !== 'disable').map((p) =>
    `<i style="left:${p[1]}%;width:${p[2]}%;background:${look.colour('sbMode_' + p[0])}${p === part ? ';top:-8px;height:24px;border-radius:4px' : ''}"></i>`).join('');
  const skipKey = skipKeyName();
  const says = {
    auto_skip: part[0] === 'highlight' ? 'Starts at the highlight' : part[3] + ' skipped',
    ask: 'Go to the highlight?', manual_skip: skipKey ? `Press ${skipKey} to skip` : 'Shows a Skip button', seek_bar: 'Plays, marked in colour'
  }[look.get('sbMode_' + part[0])] || 'Plays, not marked';
  const chapters = key !== 'sbCommunityChapters' ? '' : on(key) ? [16, 33, 52, 71].map((x) => `<i style="left:${x}%;width:5px;background:#000"></i>`).join('') : ' ';
  const told = {
    sbMinSegmentLength: look.get('sbMinSegmentLength') === '0' ? 'Short parts are skipped too' : `Parts under ${escapeText(look.text('sbMinSegmentLength'))} play`,
    skipSegmentsOnce: on('skipSegmentsOnce') ? 'Gone back to: it plays' : 'Gone back to: skipped again',
    enableMutedSegments: on('enableMutedSegments') ? 'Sound off in this part' : 'Plays with its sound',
    sbPeriodicRefresh: on('sbPeriodicRefresh') ? 'Marked just now: skipped too' : 'Only parts known at the start',
    sbFullVideoLabel: on('sbFullVideoLabel') ? 'The whole video is an ad' : 'Not marked',
    sbCommunityChapters: on('sbCommunityChapters') ? 'Chapters from the viewers' : 'No chapters',
    sbWhitelistChannels: look.get('sbWhitelistChannels').length ? 'Nothing is skipped on these' : 'Skips on every channel'
  }[key];
  return `<div class="vid">${film(1)}<div class="shade"></div>${note(sb ? told || says : 'Every part plays')}<div class="vt">${told ? (key === 'sbFullVideoLabel' && on(key) ? '<span style="padding:1px 9px;margin-right:9px;border-radius:5px;background:#00d400;color:#000">Ad</span>' : '') + 'The lake at sundown' : part[3]}</div>${bar(chapters || marks)}` +
    times('18:24' + (key === 'sbShowTimeWithSkips' && on(key) ? ' (13:52)' : '')) + '</div>';
}

const ARROW = (px, style) => `<svg viewBox="0 0 36 36" style="width:${px}px;height:${px}px;${style}"><circle cx="18" cy="18" r="18" fill="#1213bd"/><circle cx="18" cy="18" r="13" fill="#88c9f9"/><circle cx="18" cy="18" r="7" fill="#0a62a5"/></svg>`;

function dearrow(key) {
  const da = key !== 'enableDeArrow' || on(key);
  const kept = key === 'dearrowCasualMode' && on(key);
  const voted = da && on('dearrowCrowdTitles') && !kept;
  const spare = key === 'dearrowThumbnailFallback' ? look.get(key) : '';
  const badge = key === 'dearrowShowBadge' && on(key);
  const format = da ? look.get('dearrowTitleFormatting') : 'disable';
  const title = {
    title_case: ['You Won\'t Believe What NASA Found in a Lake', 'What NASA Found in a Frozen Lake'],
    sentence_case: ['You won\'t believe what NASA found in a lake', 'What NASA found in a frozen lake'],
    lower_case: ['you won\'t believe what nasa found in a lake', 'what nasa found in a frozen lake'],
    first_letter_uppercase: ['You won\'t believe what nasa found in a lake', 'What nasa found in a frozen lake'],
    capitalize_words: ['You Won\'t Believe What NASA Found In A Lake', 'What NASA Found In A Frozen Lake']
  }[format] || ['You WON\'T BELIEVE what NASA found in a LAKE!!!', 'what NASA found in a frozen lake'];
  const shot = spare === 'blank' ? '' : da && (spare ? spare !== 'original' : on('dearrowCrowdThumbnails')) ? film({ start: 1, middle: 1.25, end: 1.5 }[spare] || 1) :
    '<svg viewBox="0 0 300 169"><rect width="300" height="169" fill="#ffd400"/><path d="M300 0v169H150z" fill="#e3262e"/><circle cx="112" cy="84" r="52" fill="#f6c79c"/><circle cx="94" cy="74" r="10" fill="#fff"/><circle cx="130" cy="74" r="10" fill="#fff"/><circle cx="95" cy="75" r="5"/><circle cx="131" cy="75" r="5"/><ellipse cx="112" cy="108" rx="15" ry="19" fill="#5d1218"/><path d="M182 62h54V44l44 34-44 34V94h-54z" fill="#fff"/></svg>';
  return `<div class="big"><div class="t" style="width:300px;flex:none"><div class="p" style="height:169px">${shot}${badge ? ARROW(34, 'left:8px;top:8px;right:auto;bottom:auto') : ''}<span class="bdg">${spare ? escapeText(look.text(key)) : '18:24'}</span></div></div>` +
    `<div style="font-size:30px;line-height:1.15;font-weight:600">${badge ? ARROW(28, 'position:static;margin-right:8px;vertical-align:-4px') : ''}${title[voted ? 1 : 0]}${key === 'dearrowCleanEmojis' && !on(key) ? ' \u2605\u2605 \u2665' : ''}` +
    `<div style="margin-top:12px;font-size:20px;font-weight:500;color:#aaa">${kept ? 'Voters found it funny: it stays' : da ? 'With DeArrow' : 'As on YouTube'}</div></div></div>`;
}

const COLOUR_KEYS = { red: '#e5383b', green: '#2fae4e', yellow: '#f5c518', blue: '#2f6fe0' };

function remote(key) {
  const chosen = key.replace(/^shortcut_[a-z]+_/, '');
  const button = (name, x, y, w, h, fill, text) => (name === chosen ?
    `<rect x="${x - 7}" y="${y - 7}" width="${w + 14}" height="${h + 14}" rx="${h / 2 + 7}" fill="none" stroke="var(--fox)" stroke-width="5"/>` : '') +
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${fill}"/>` +
    (text ? `<text x="${x + w / 2}" y="${y + h / 2 + 8}" text-anchor="middle" font-size="${text.length > 2 ? 17 : 23}" font-weight="600" fill="#fff">${text}</text>` : '');
  const digits = '1234567890'.split('').map((n, i) => button(n, 67 + (i === 9 ? 1 : i % 3) * 62, 38 + Math.floor(i / 3) * 50, 46, 34, '#3a3d40', n)).join('');
  const others = [[1056, 67, 188], [458, 191, 188], [33, 46, 286], [34, 101, 286], [413, 156, 286], [457, 211, 286]]
    .map(([code, x, y]) => button(String(code), x, y, 46, y > 200 ? 30 : 34, '#3a3d40', otherKeys[code])).join('');
  const colours = Object.keys(COLOUR_KEYS).map((name, i) => button(name, 48 + i * 58, 250, 34, 18, COLOUR_KEYS[name])).join('');
  return '<div class="rem"><svg viewBox="0 0 592 333"><path d="M28 34C28 2 70-14 152-14s124 16 124 48v330H28z" fill="#0b1513"/><path d="M36 36C36 8 76-6 152-6s116 14 116 42v330H36z" fill="#1c1f22"/>' +
    `${digits}${others}${colours}</svg><div style="position:absolute;left:316px;right:24px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center">` +
    `<span style="font-size:24px;color:var(--soft)">${escapeText(configGetDesc(key))}</span><span style="font-size:38px;line-height:1.1;font-weight:600;color:var(--ink)">${escapeText(look.text(key))}</span></div></div>`;
}

const CODES = { '@kofi': [qrKofiUrl, 'ko-fi.com/foxi69'], '@github': [qrGithubUrl, 'github.com/foxi69/youtube-webos'] };

function app(key) {
  const code = CODES[key];
  return '<div class="rem" style="display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:25px;font-weight:600">' +
    (code ? `<img alt="" class="foxtended-qr" style="width:238px;height:238px;border-radius:10px;background:#fff;margin-bottom:16px" src="${code[0]}"/><span>${code[1]}</span>` :
      `<img alt="" style="width:176px;height:176px" src="${look.logo}"/><span class="foxtended-about-version">YouTube Foxtended ${escapeText(VERSION_LABEL)}</span>`) + '</div>';
}

// ---- A page of YouTube, for the settings of Browsing ----

const NAMES = TILES.filter((x) => !x[0]);
const page = (inside) => `<div class="yt"><div class="top"><span class="logo"><i></i>YouTube</span></div><div class="menu"><i></i><i></i><i></i><i></i><i></i></div>${inside}</div>`;

/** One video: `o` has its width, what is in it, its badge and the style of its title. */
function tile(i, title, o) {
  return `<div class="t${o.hit ? ' hit' : ''}" style="flex:none;width:${o.w}px;margin:0 ${o.gap || 12}px ${o.gap || 12}px 0"><div class="p" style="height:${Math.round(o.w * 0.537)}px;${o.frame || ''}">${o.body || art(i)}` +
    `${o.badge ? `<span class="bdg${o.badge === 'LIVE' ? ' red' : ''}">${o.badge}</span>` : ''}</div>${title ? `<div class="n" style="${o.text || ''}">${title}</div>` : ''}</div>`;
}

// A row goes on past the right edge, as on YouTube.
const row = (from, count, o) => '<div style="display:flex">' + Array.apply(null, Array(count)).map((x, n) => {
  const i = from + n;
  return tile(i, NAMES[i % NAMES.length][1], Object.assign({}, o, { hit: o.hit && n === 0, badge: NAMES[i % NAMES.length][2] }));
}).join('') + '</div>';

/** Thumbnails at `size` percent, the text under them with them or full size. */
function sized(size, full) {
  const k = size / 100;
  const text = full ? '' : `font-size:${15 * k}px;height:${34 * k}px`;
  const high = 100 * k + 5 + (full ? 34 : 34 * k);
  return page([0, 1, 2, 3].filter((r) => r * high < 290).map((r) => row(r * 5, Math.ceil(528 / (176 * k)), { w: Math.round(164 * k), gap: Math.round(12 * k), text })).join(''));
}

// Eight names fit; more of them are drawn smaller, so that the last one is seen too.
const guide = (names, chosen) => {
  const k = Math.min(1, 8 / names.length);
  return at(`left:0;top:0;bottom:0;width:178px;padding:42px 10px 0;background:#181818;font-size:${18 * k}px;font-weight:600`, names.map((name) =>
    `<div style="margin-bottom:${4 * k}px;padding:${6 * k}px 10px;border-radius:8px;white-space:nowrap;overflow:hidden;${name === chosen ? 'background:#f1f1f1;color:#0f0f0f' : ''}">${escapeText(name)}</div>`).join(''));
};
const besideGuide = (w, inside) => `<div style="margin-left:132px">${inside || ''}${row(0, 3, { w })}${row(3, 3, { w })}</div>`;

const menuBox = (lines, added) => at('right:22px;top:34px;width:268px;padding:8px 0;border-radius:10px;background:#282828;font-size:19px;font-weight:600', lines.map((line, i) =>
  `<div style="padding:6px 16px;${added && i >= added ? 'color:var(--fox)' : ''}">${line}</div>`).join(''));

/** A video the viewer stopped on, with what it does. */
const stopped = (body, says, badge) => page(`<div style="display:flex">${tile(1, says, { w: 372, hit: true, body, badge, text: 'font-size:21px' })}${tile(4, NAMES[1][1], { w: 164 })}</div>`);

const big = (i, title, under) => `<div class="big">${tile(i, '', { w: 300 })}<div style="font-size:30px;line-height:1.15;font-weight:600">${title}<div style="margin-top:12px;font-size:20px;font-weight:500;color:#aaa">${under}</div></div></div>`;

/** Search with six results: [badge, text under it, the frame's style] for each, gone through again. */
const found = (list) => '<div class="vid" style="background:#0f0f0f">' + searchBar('sunset') + [0, 3].map((from) => at(`left:24px;top:${from ? 212 : 92}px;display:flex`,
  [0, 1, 2].map((n) => { const [badge, text, frame] = list[(from + n) % list.length]; return tile(from + n, text || '', { w: 172, gap: 13, badge, frame, text: 'height:18px' }); }).join(''))).join('') + '</div>';

const watch = (inside) => `<div class="vid">${film(1)}<div class="shade"></div><div class="vt">The lake at sundown</div>${bar('<i class="pl" style="width:42%"></i>')}${times('18:24')}${inside || ''}</div>`;
/** The clock over the video, in its corner. In a lower one it is seen only without the player's bar. */
function overVideo(ends) {
  const corner = look.get('clockCorner');
  const low = /^bottom/.test(corner);
  const clock = at(`${/Left$/.test(corner) ? 'left' : 'right'}:22px;${low ? 'bottom' : 'top'}:18px`,
    clockBox(CLOCK[look.get('clockMode')] ? look.get('clockMode') : 'time', false, 18, ends));
  return low ? `<div class="vid">${film(1)}${clock}</div>` : watch(clock);
}
const rowsUnder = (black) => `<div class="vid">${film(1)}${at(`left:0;right:0;bottom:0;height:142px;background:rgba(0,0,0,${black})`)}${at('left:12px;bottom:22px;display:flex', thumbs([1, 2, 3], 172))}</div>`;
const overHome = (inside) => home().slice(0, -6) + inside + '</div>';

const AGES = {
  any: ['3 years ago', '2 hours ago', '5 months ago'], hour: ['20 min ago', '5 min ago', '41 min ago'], today: ['3 hours ago', '1 hour ago', '8 hours ago'],
  week: ['2 days ago', '6 days ago', '4 days ago'], month: ['2 weeks ago', '5 days ago', '3 weeks ago'], year: ['5 months ago', '2 months ago', '10 months ago']
};
const LENGTHS = { any: ['3:10', '12:08', '48:20'], short: ['3:10', '1:45', '2:32'], medium: ['12:08', '7:21', '18:24'], long: ['48:20', '31:15', '1:24:50'] };
const CHANNEL = ['', 'Channel', 'width:92px;margin:0 40px;border-radius:46px'];
const PLAYLIST = ['12 videos', 'Playlist', 'box-shadow:0 -5px 0 -2px #777'];
const KINDS = { any: [['18:24', 'Video'], CHANNEL, PLAYLIST], video: [['18:24', 'Video'], ['11:02', 'Video'], ['7:21', 'Video']], channel: [CHANNEL], playlist: [PLAYLIST], movie: [['1:42:10', 'Movie'], ['2:05:33', 'Movie']] };
const HAS = { any: ['18:24', '4K', 'LIVE'], '4k': ['4K'], hdr: ['HDR'], live: ['LIVE'], subtitles: ['CC'] };

// A stored value that is no choice (also a name on Object.prototype) is drawn as Any.
const pick = (map, v) => (Object.prototype.hasOwnProperty.call(map, v) ? map[v] : map.any);

const who = () => '<div class="vid" style="background:#0f0f0f;text-align:center;padding-top:62px;font-size:28px;font-weight:600">Who is watching?<div style="margin-top:34px;font-size:18px">' +
  ['#d9683a', '#3f8f96', '#7a5fb0'].map((c, i) => `<div style="display:inline-block;margin:0 18px"><div style="width:96px;height:96px;margin-bottom:10px;border-radius:48px;background:${c};${i ? '' : 'box-shadow:0 0 0 4px #fff'}"></div>${['Anna', 'Ben', 'Guest'][i]}</div>`).join('') + '</div></div>';

/** The settings with a drawing of their own: what they look like on (or which choice). */
const OWN = {
  hideRecommendedVideos: (is) => (is ? watch() : rowsUnder(0.6)),
  startPage: () => {
    const name = look.text('startPage');
    const always = ['Home', 'Subscriptions', 'Library', 'History'];
    return page(guide(always.indexOf(name) === -1 ? always.concat([name]) : always, name) + besideGuide(164, `<div style="margin-bottom:10px;font-size:24px;font-weight:600">${escapeText(name)}</div>`));
  },
  hiddenSidebarEntries: (is, hidden) => {
    const known = getSidebarEntries();
    const names = known.length ? known.filter((e) => hidden.indexOf(e.id) === -1).map(entryName) : ['Search', 'Subscriptions', 'Library'];
    return page(guide(['Home'].concat(names), 'Home') + besideGuide(164));
  },
  // The feed as Subscriptions has it, with the kind of the chosen line in it.
  subscriptionsFilters: () => {
    const { get } = look;
    look = Object.assign({}, look, { get: (key) => (subscriptionsKinds.indexOf(key) === -1 ? get(key) : hiddenOnSubscriptions(key)) });
    return home(look.line);
  },
  fitPageBesideGuide: (is) => page(guide(['Home', 'Subscriptions', 'Library', 'History'], 'Home') + besideGuide(is ? 116 : 164)),
  extendLongPressMenu: (is) => page(row(0, 3, { w: 164, hit: true }) + row(3, 3, { w: 164 }) + menuBox(['Play', 'Save to playlist'].concat(is ? ['Add to queue', 'Not interested', 'Don\'t recommend channel', 'Block channel', 'Hide row'] : []), 2)),
  thumbnailQuality: (is, mode) => {
    const blur = { off: 3, sd: 1.2 }[mode] || 0;
    return page(tile(1, mode === 'off' ? 'As YouTube loads them' : escapeText(look.text('thumbnailQuality')), { w: 430, text: 'font-size:23px', body: blur ? `<div style="height:100%;-webkit-filter:blur(${blur}px);filter:blur(${blur}px)">${art(1)}</div>` : '' }));
  },
  thumbnailSize: (is, size) => sized(Number(size), look.get('thumbnailTextSize') === 'full'),
  // Nothing to see at 100%: drawn at 70% then.
  thumbnailTextSize: (is, mode) => sized(Math.min(Number(look.get('thumbnailSize')) || 100, 70), mode === 'full'),
  keepFocusedRowSize: (is) => page(row(0, 4, { w: is ? 164 : 232, hit: true }) + row(3, 3, { w: 164 })),
  scrollLongTitles: (is) => page(tile(1, `<div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span style="${is ? 'margin-left:-150px' : ''}">A week in the Dolomites by train, without a plan</span></div>`, { w: 380, hit: true, text: 'font-size:25px' })),
  playlistNumbers: (is) => page([0, 1, 2].map((i) => `<div style="display:flex">${tile(i, '', { w: 158, hit: i === 1, body: art(i) + (is ? `<span class="bdg" style="right:auto;bottom:auto;left:6px;top:6px">${i + 14}</span>` : ''), badge: NAMES[i][2] })}<div style="padding:14px 8px;font-size:20px;font-weight:600">${NAMES[i][1]}</div></div>`).join('')),
  dearrowUntranslatedTitles: (is) => big(0, is ? 'Una settimana nelle Dolomiti in treno' : 'A week in the Dolomites by train', is ? 'As the uploader wrote it' : 'Translated by YouTube'),
  videoPreviews: (is, mode) => stopped(mode === 'off' ? '' : film(1), { off: 'Stays a picture', muted: 'Plays without sound', sound: 'Plays with sound' }[mode] || 'Plays as set in YouTube', mode === 'off' ? '18:24' : ''),
  continuePreviews: (is) => (is ? `<div class="vid">${film(1)}<div class="shade"></div>${note('Goes on full screen')}${bar('<i class="pl" style="width:6%"></i>')}<div class="tm"><span>0:12</span><span>18:24</span></div></div>` :
    `<div class="vid">${note('Loads again')}${at('left:266px;top:136px;width:60px;height:60px;box-sizing:border-box;border-radius:30px;border:7px solid #444;border-top-color:#fff')}</div>`),
  previewsOpenVideo: (is) => stopped(film(1), is ? 'Opens by itself after ' + look.text('previewsOpenVideo') : 'Plays in its tile'),
  playlistPreviews: (is) => page([0, 1, 2].map((i) => `<div style="display:flex">${tile(i, '', { w: 158, hit: i === 1, body: is && i === 1 ? film(1) : '', badge: is && i === 1 ? 'Preview' : NAMES[i][2] })}<div style="padding:14px 8px;font-size:20px;font-weight:600">${NAMES[i][1]}</div></div>`).join('')),
  fixBlackPreviews: (is) => stopped(is ? film(1) : '<div style="height:100%;background:#000"></div>', is ? 'Picture and sound' : 'Sound, but a black tile'),
  searchUploadDate: (is, v) => found(pick(AGES, v).map((text) => ['', text])),
  searchDuration: (is, v) => found(pick(LENGTHS, v).map((time) => [time])),
  searchType: (is, v) => found(pick(KINDS, v)),
  searchFeature: (is, v) => found(pick(HAS, v).map((mark) => [mark])),
  keyboardSearch: (is) => '<div class="vid" style="background:#0f0f0f">' + searchBar(is ? 'sunset over the lake|' : '<span style="color:#999">Search</span>') +
    '<svg viewBox="0 0 592 333"><rect x="96" y="126" width="400" height="160" rx="14" fill="#2b2b2b"/>' + [0, 1, 2].map((r) => Array.apply(null, Array(10)).map((x, n) =>
    `<rect x="${112 + n * 37}" y="${140 + r * 34}" width="31" height="28" rx="5" fill="${is && (r * 10 + n) % 7 === 3 ? 'var(--fox)' : '#555'}"/>`).join('')).join('') + '<rect x="196" y="244" width="200" height="28" rx="5" fill="#555"/></svg></div>',

  removeUpscaledFormats: (is) => watch(menuBox((is ? [] : ['2160p Super resolution', '1440p Super resolution']).concat(['1080p', '720p', '480p']))),
  forceVideoCodec: () => watch(note('Codec: ' + escapeText(look.text('forceVideoCodec')))),
  forceOriginalAudio: (is) => watch(note(is ? 'Sound: the original' : 'Sound: may be dubbed')),
  // The Short at its end, and what comes from below.
  nextShortAtEnd: (is) => {
    const short = (top, i) => `<div class="vid" style="left:203px;right:auto;top:${top}px;bottom:auto;width:187px;height:333px;border-radius:12px">${art(i)}</div>`;
    return `<div class="vid" style="background:#0f0f0f">${is ? short(-130, 1) + short(215, 4) : short(0, 1)}${note(is ? 'The next one starts' : 'Starts again')}</div>`;
  },
  noSubtitlesSpokenLanguage: (is) => `<div class="vid">${film(1)}${note('Already in your language')}${is ? '' : '<div class="sub" style="bottom:22px"><span style="background:rgba(0,0,0,.6)">Every evening, time stops here.</span></div>'}</div>`,

  uiTheme: () => '<div class="rem" style="padding:26px 34px;font-size:22px;font-weight:600;color:var(--ink)">' + ['Ads', 'Shorts', 'SponsorBlock', 'Clock'].map((name, i) =>
    `<div style="height:56px;line-height:56px;margin-bottom:12px;padding:0 20px;border-radius:12px;position:relative;${i === 1 ? 'box-shadow:0 0 0 4px var(--fox)' : ''}">${name}` +
    at(`right:20px;top:13px;width:58px;height:30px;border-radius:15px;background:${i === 3 ? '#666' : 'var(--fox)'}`, at(`${i === 3 ? 'left' : 'right'}:3px;top:3px;width:24px;height:24px;border-radius:12px;background:#fff`)) + '</div>').join('') + '</div>',
  removeBlackBorders: (is) => watch(at('left:0;right:0;top:96px;text-align:center', ['M30 20v26l-20-13z', 'M16 14v38l32-19z', 'M22 20v26l20-13z'].map((d) =>
    `<div style="display:inline-block;width:78px;height:78px;margin:0 12px;box-sizing:border-box;border-radius:39px;${is ? 'background:rgba(255,255,255,.26);border:2px solid rgba(255,255,255,.6)' : 'background:rgba(0,0,0,.86)'}"><svg viewBox="0 0 60 66" style="width:50px;height:55px;margin:10px 0 0 4px"><path d="${d}" fill="#fff"/></svg></div>`).join(''))),
  videoShelfOpacity: (is, strength) => rowsUnder(Number(strength) / 100),
  // True is Off here.
  disableAnimations: (off) => page((off ? '' : [[70, 0.25], [35, 0.5]].map(([x, seen]) => at(`left:${58 + x}px;top:40px;opacity:${seen}`, row(0, 3, { w: 164, text: 'visibility:hidden' }))).join('')) + `<div style="position:relative">${row(0, 3, { w: 164 })}${row(3, 3, { w: 164 })}</div>`),
  liveChatSide: chatLook,
  liveChatSize: chatLook,
  liveChatBackground: chatLook,
  clockFace: () => overVideo(),
  clockCorner: () => overVideo(),
  clockEndTime: (is) => overVideo(is ? `ends ${evening(26)}` : ''),
  clockDuringPlayback: (is) => (is ? overVideo() : watch()),

  enableAutoLogin: (is) => (is ? home() : who()),
  autoSelectAccount: (is) => (is ? home() : who()),
  // True is Off here.
  disableNotifications: (off) => overHome(off ? '' : at('right:18px;bottom:18px;padding:12px 18px;border-radius:10px;background:#f1f1f1;color:#0f0f0f;font-size:20px;font-weight:600', 'Added to the queue')),
  pointerSettingsButton: (is) => overHome(is ? at('right:18px;bottom:18px;width:62px;height:62px;border-radius:31px;background:rgba(0,0,0,.8);box-shadow:0 0 0 3px var(--fox)', `<img alt="" style="width:46px;height:46px;margin:8px" src="${look.logo}"/>`) : ''),
  keepAppOpenWhenPaused: (is) => watch(note(is ? 'Still here after 20 min' : 'Closes after 20 min') + at('left:268px;top:120px;width:18px;height:66px;background:#fff;box-shadow:38px 0 0 #fff')),
  showWhatsNew: (is) => overHome(is ? at('left:118px;top:64px;width:356px;height:206px;padding:20px 24px;box-sizing:border-box;border-radius:14px;background:#282828;font-size:24px;font-weight:600', 'What is new' +
    [270, 220, 290, 180].map((w) => `<div style="margin-top:20px;width:${w}px;height:11px;border-radius:6px;background:#777"></div>`).join('')) : '')
};

export function picture(key, scene, view) {
  look = view;
  if (OWN[key]) return OWN[key](on(key), look.get(key));
  if (scene === 'sponsor') return sponsor(key);
  if (scene === 'dearrow') return dearrow(key);
  if (scene === 'remote') return remote(key);
  if (scene === 'app') return app(key);
  if (scene === 'video' || scene === 'subs' || scene === 'player') return player(key, scene);
  return home(key);
}
