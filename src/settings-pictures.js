/**
 * The drawings beside the settings: a small TV picture that shows what the
 * chosen row does. `picture(key, scene, look)` returns markup (markup.js).
 * `look` is how the screen sees the settings, a choice that is only being
 * looked at included: get(key), text(key), colour(key), and the logo's address.
 */
import { escapeText } from './markup.js';
import { configGetDesc } from './config.js';
import { skipKeyName } from './sponsorblock-skip-button.js';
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
  ['hideDuplicateVideos', 'A week in the Dolomites by train', '18:24'], ['minVideoLength', 'Trailer', '0:48'],
  ['maxVideoAge', 'Our first video, 2014', '7:21'], ['', 'Night train to Bucharest', '24:50'], ['', 'Fixing the old boat', '16:33'],
  ['', 'Soup for ten', '13:05']
];

function gone(key) {
  if (!key) return false;
  const value = look.get(key);
  if (key === 'aiVideos') return value === 'remove';
  return value !== '0' && !!value;
}

const CLOCK = { time: '20:15', datetime: '18 Dec, 20:15', daydatetime: 'Fri, 18 Dec, 20:15', fulldaydatetime: 'Friday, 18 December, 20:15' };

function home(key) {
  let keep = TILES.map((tile, i) => ({ tile, i })).filter((x) => !gone(x.tile[0]));
  // The kind this row is about comes to the front, so its tile is in the picture.
  const hit = keep.filter((x) => x.tile[0] === key)[0];
  if (hit) {
    keep = keep.filter((x) => x !== hit);
    keep.splice(1, 0, hit);
  }
  const bright = key === 'uiBrightness' ? look.get('uiBrightness') / 100 : 1;
  const logo = look.get('logoStyle');
  const clock = look.get('clockMode');
  const tiles = keep.slice(0, 6).map((x) => {
    const [kind, title, badge] = x.tile;
    return `<div class="t${x === hit ? ' hit' : ''}"><div class="p">${art(x.i)}${kind === 'hideWatchedVideos' ? '<span class="wb"></span>' : ''}` +
      (kind === 'aiVideos' && look.get('aiVideos') === 'mark' ? '<span class="bdg" style="left:5px;right:auto;background:var(--fox);color:var(--foxink)">AI</span>' : '') +
      `<span class="bdg${kind === 'removeLiveVideos' ? ' red' : ''}">${badge}</span></div><div class="n">${title}</div></div>`;
  }).join('');
  return `<div class="yt" style="opacity:${bright}${on('enableOledCareMode') ? ';background:#000' : ''}"><div class="top">` +
    `<span class="logo" style="visibility:${logo === 'hidden' ? 'hidden' : 'visible'}"><i></i>${logo === 'premium' ? 'Premium' : 'YouTube'}</span>` +
    (CLOCK[clock] ? `<span style="font-size:18px;font-weight:600;padding:2px 8px;border-radius:5px;background:rgba(255,255,255,${look.get('clockBackground') === 'faint' ? 0.04 : 0.14})">` +
      `${CLOCK[clock]}${on('showWatchTime') ? ' (1 h 5 min)' : ''}</span>` : '') +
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

function subtitles() {
  if (look.get('subtitlesAtStart') === 'off') return note('No subtitles at the start');
  return `<div class="sub" style="bottom:${{ raised: 66, high: 112 }[look.get('subtitlePosition')] || 22}px;color:${LETTERS[look.get('subtitleTextColor')] || '#fff'};` +
    `opacity:${(parseInt(look.text('subtitleOpacity'), 10) || 100) / 100};text-shadow:${EDGES[look.get('subtitleOutline')] || 'none'}">` +
    `<span style="background:${BEHIND[look.get('subtitleBackground')] || 'rgba(0,0,0,.6)'}">${LINES[look.get('subtitleTranslateLang')] || 'Every evening, time stops here.'}</span></div>` +
    (look.get('subtitleDelay') !== 'off' ? note(escapeText(look.text('subtitleDelay'))) : '');
}

function player(key, scene) {
  const narrow = key === 'videoZoom';
  if (key === 'audioOnlyStream') {
    return '<div class="vid"><svg viewBox="0 0 592 333">' + [40, 90, 150, 70, 190, 120, 60, 160, 100, 50, 130, 80]
      .map((b, i) => `<rect x="${92 + i * 35}" y="${166 - b / 2}" width="18" height="${b}" rx="9" fill="#fbefdd"/>`).join('') + '</svg></div>';
  }
  if (key === 'shrinkVideoBesideMenus') {
    return on(key) ? `<div class="vid" style="background:#0f0f0f"><div style="position:absolute;left:18px;top:62px;width:360px;height:203px;overflow:hidden;border-radius:6px">${film(1)}</div>${commentsMenu()}</div>` :
      `<div class="vid">${film(1)}${commentsMenu()}</div>`;
  }
  if (key === 'searchOverVideo') {
    return `<div class="vid" style="background:#0f0f0f">${on(key) ? film(1) + '<div style="position:absolute;top:0;right:0;bottom:0;left:0;background:rgba(0,0,0,.62)"></div>' : ''}` +
      '<div style="position:absolute;left:24px;right:24px;top:26px;height:46px;line-height:46px;padding-left:20px;border-radius:23px;background:rgba(255,255,255,.16);font-size:21px;font-weight:600">sunset</div>' +
      `<div style="position:absolute;left:12px;top:104px;display:flex">${thumbs([1, 2, 3], 172)}</div>` +
      `<div style="position:absolute;left:12px;top:214px;display:flex">${thumbs([4, 5, 0], 172)}</div></div>`;
  }
  if (key === 'openCommentsAtEnd') {
    return `<div class="vid">${film(1)}<div class="shade"></div><div class="vt">The lake at sundown</div>${bar('<i class="pl" style="width:100%"></i>')}<div class="tm"><span>18:24</span></div>${on(key) ? commentsMenu() : ''}</div>`;
  }
  // The boxes YouTube's memory saving style puts behind the text.
  const box = key === 'removeLowMemoryStyle' && !on(key) ? 'background:#000;padding:2px 8px' : '';
  let h = '<div class="vid">' + film(narrow && look.get('videoZoom') === 'fill' ? 1.34 : 1, narrow);
  if (scene === 'subs') return h + subtitles() + '</div>';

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
  h += times(left === 'remaining' ? '10:42 left' : left === 'end' ? 'ends at 20:26' : left === 'both' ? '10:42 left, ends at 20:26' : '18:24', box);
  if (key === 'enableScrollSeek' && on(key)) {
    h += note('Wheel: back or forward') + '<div style="position:absolute;left:42%;bottom:33px;width:22px;height:22px;border-radius:11px;background:#f03;box-shadow:0 0 0 4px #fff"></div>';
  }
  if (key === 'forceQuality' || (key === 'showVideoQuality' && (shown === 'start' || shown === 'both'))) h += note(quality());
  if (key === 'enablePlaybackSpeed' && on(key)) h += note('0.25x to 2x');
  if (key === 'rememberPlaybackSpeed') h += note(on(key) ? 'Starts at 1.5x' : 'Starts at 1x');
  if (key === 'seekStep') h += note(look.get(key) === '0' ? 'Jumps as YouTube does' : 'Jumps ' + escapeText(look.text(key)));
  if (key === 'hideEndcards' && !on(key)) {
    h += `<div style="position:absolute;right:24px;top:40px;display:flex">${thumbs([1, 2], 150)}</div>`;
  }
  return h + '</div>';
}

// [the part, where it starts and how long it is in percent, its name in the picture]
const PARTS = [['hook', 0, 2.4, 'Hook'], ['intro', 3.4, 6, 'Intro'], ['sponsor', 18, 12, 'Sponsor'], ['filler', 34, 5, 'Filler'],
  ['selfpromo', 43, 8, 'Self-promotion'], ['highlight', 53.5, 1.2, 'Highlight'], ['preview', 58, 5, 'Recap'], ['interaction', 66, 5, 'Reminder'],
  ['musicofftopic', 75, 8, 'Talk'], ['outro', 88, 11, 'Credits']];

function sponsor(key) {
  const part = PARTS.filter((p) => 'sbMode_' + p[0] === key)[0] || PARTS[2];
  const sb = on('enableSponsorBlock');
  const marks = !sb ? '' : PARTS.filter((p) => look.get('sbMode_' + p[0]) !== 'disable').map((p) =>
    `<i style="left:${p[1]}%;width:${p[2]}%;background:${look.colour('sbMode_' + p[0])}${p === part ? ';top:-8px;height:24px;border-radius:4px' : ''}"></i>`).join('');
  const skipKey = skipKeyName();
  const says = {
    auto_skip: part[0] === 'highlight' ? 'Starts at the highlight' : part[3] + ' skipped',
    ask: 'Go to the highlight?', manual_skip: skipKey ? `Press ${skipKey} to skip` : 'Shows a Skip button', seek_bar: 'Plays, marked in colour'
  }[look.get('sbMode_' + part[0])] || 'Plays, not marked';
  return `<div class="vid">${film(1)}<div class="shade"></div>${note(sb ? says : 'Every part plays')}<div class="vt">${part[3]}</div>${bar(marks)}` +
    times('18:24' + (key === 'sbShowTimeWithSkips' && on(key) ? ' (13:52)' : '')) + '</div>';
}

function dearrow() {
  const da = on('enableDeArrow');
  const voted = da && on('dearrowCrowdTitles');
  const format = da ? look.get('dearrowTitleFormatting') : 'disable';
  const title = {
    title_case: ['You Won\'t Believe What This Lake Did', 'What Happens When a Frozen Lake Melts'],
    sentence_case: ['You won\'t believe what this lake did', 'What happens when a frozen lake melts'],
    lower_case: ['you won\'t believe what this lake did!!!', 'what happens when a frozen lake melts'],
    first_letter_uppercase: ['You won\'t believe what this lake did', 'What happens when a frozen lake melts'],
    capitalize_words: ['You Won\'t Believe What This Lake Did', 'What Happens When A Frozen Lake Melts']
  }[format] || ['You WON\'T BELIEVE what this LAKE did!!!', 'what happens when a frozen lake melts'];
  const shot = da && on('dearrowCrowdThumbnails') ? film(1) :
    '<svg viewBox="0 0 300 169"><rect width="300" height="169" fill="#ffd400"/><path d="M300 0v169H150z" fill="#e3262e"/><circle cx="112" cy="84" r="52" fill="#f6c79c"/><circle cx="94" cy="74" r="10" fill="#fff"/><circle cx="130" cy="74" r="10" fill="#fff"/><circle cx="95" cy="75" r="5"/><circle cx="131" cy="75" r="5"/><ellipse cx="112" cy="108" rx="15" ry="19" fill="#5d1218"/><path d="M182 62h54V44l44 34-44 34V94h-54z" fill="#fff"/></svg>';
  return `<div class="big"><div class="t" style="width:300px;flex:none"><div class="p" style="height:169px">${shot}<span class="bdg">18:24</span></div></div>` +
    `<div style="font-size:30px;line-height:1.15;font-weight:600">${title[voted ? 1 : 0]}<div style="margin-top:12px;font-size:20px;font-weight:500;color:#aaa">${da ? 'With DeArrow' : 'As on YouTube'}</div></div></div>`;
}

const COLOUR_KEYS = { red: '#e5383b', green: '#2fae4e', yellow: '#f5c518', blue: '#2f6fe0' };

function remote(key) {
  const button = (name, x, y, w, h, fill, text) => (key === 'shortcut_key_' + name ?
    `<rect x="${x - 7}" y="${y - 7}" width="${w + 14}" height="${h + 14}" rx="${h / 2 + 7}" fill="none" stroke="var(--fox)" stroke-width="5"/>` : '') +
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${fill}"/>` +
    (text ? `<text x="${x + w / 2}" y="${y + h / 2 + 8}" text-anchor="middle" font-size="23" font-weight="600" fill="#fff">${text}</text>` : '');
  const digits = '1234567890'.split('').map((n, i) => button(n, 67 + (i === 9 ? 1 : i % 3) * 62, 38 + Math.floor(i / 3) * 50, 46, 34, '#3a3d40', n)).join('');
  const colours = Object.keys(COLOUR_KEYS).map((name, i) => button(name, 48 + i * 58, 250, 34, 18, COLOUR_KEYS[name])).join('');
  return '<div class="rem"><svg viewBox="0 0 592 333"><path d="M28 34C28 2 70-14 152-14s124 16 124 48v330H28z" fill="#0b1513"/><path d="M36 36C36 8 76-6 152-6s116 14 116 42v330H36z" fill="#1c1f22"/>' +
    `${digits}${colours}</svg><div style="position:absolute;left:316px;right:24px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center">` +
    `<span style="font-size:24px;color:var(--soft)">${escapeText(configGetDesc(key))}</span><span style="font-size:38px;line-height:1.1;font-weight:600;color:var(--ink)">${escapeText(look.text(key))}</span></div></div>`;
}

const CODES = { '@kofi': [qrKofiUrl, 'ko-fi.com/foxi69'], '@github': [qrGithubUrl, 'github.com/foxi69/youtube-webos'] };

function app(key) {
  const code = CODES[key];
  return '<div class="rem" style="display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:25px;font-weight:600">' +
    (code ? `<img alt="" style="width:238px;height:238px;border-radius:10px;background:#fff;margin-bottom:16px" src="${code[0]}"/><span>${code[1]}</span>` :
      `<img alt="" style="width:176px;height:176px" src="${look.logo}"/><span class="foxtended-about-version">YouTube Foxtended ${escapeText(VERSION_LABEL)}</span>`) + '</div>';
}

// In a topic without a drawing beside its rows: the settings whose choices can be seen in one.
export const PICTURED = ['aiVideos', 'minVideoLength', 'maxVideoAge', 'forceQuality', 'uiBrightness', 'logoStyle', 'clockMode'];

export function picture(key, scene, view) {
  look = view;
  if (scene === 'sponsor') return sponsor(key);
  if (scene === 'dearrow') return dearrow();
  if (scene === 'remote') return remote(key);
  if (scene === 'app') return app(key);
  if (scene === 'video' || scene === 'subs' || scene === 'player') return player(key, scene);
  return home(key);
}
