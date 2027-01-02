/**
 * The keys of the settings' own keyboard (settings-panel.js): a-z, the digits, a few
 * signs, and the letters of YouTube's language and of the TV's.
 */
import { escapeText } from './markup.js';
import { uiLang } from './utils.js';

const LATIN = 'abcdefghijklmnopqrstuvwxyz-\'.&';
// The letters a language has besides a-z. The last five of Vietnamese are tones: each goes onto the letter before it.
const LETTERS = {
  hu: 'áéíóöőúüű', de: 'äöüß', es: 'áéíñóúü', fr: 'àâæçéèêëîïôœùûüÿ', it: 'àèéìòù', pt: 'áàâãçéêíóôõú', ca: 'àçèéíïòóúü', nl: 'éëï',
  pl: 'ąćęłńóśźż', cs: 'áčďéěíňóřšťúůýž', sk: 'áäčďéíĺľňóôŕšťúýž', ro: 'ăâîșț', hr: 'čćđšž', bs: 'čćđšž', sl: 'čšž', sr: 'čćđšž',
  tr: 'çğıöşü', sv: 'åäö', fi: 'äöå', da: 'æøå', no: 'æøå', nb: 'æøå', et: 'äõöüšž', lv: 'āčēģīķļņšūž', lt: 'ąčęėįšųūž',
  vi: 'ăâđêôơư\u0300\u0309\u0303\u0301\u0323'
};
// The alphabets of their own. Hebrew and Arabic are written from the right: each ten here are a row from its left end.
const ALPHABETS = {
  ru: 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя', uk: 'абвгґдеєжзиіїйклмнопрстуфхцчшщьюя', bg: 'абвгдежзийклмнопрстуфхцчшщъьюя',
  sr: 'абвгдђежзијклљмнњопрстћуфхцчџш', el: 'αβγδεζηθικλμνξοπρσςτυφχψωάέήίόύώϊϋΐΰ',
  iw: 'יטחזוהדגבאפעסןנםמלךכתשרקץצף', ar: 'رذدخحجثتبافغعظطضصشسزةىيوهنملكقئؤآإأء'
};
const ROW = 10;

/** The rows of keys. An alphabet of its own comes before a-z, the letters added to a-z after them. */
export function keyboardMarkup() {
  const langs = [uiLang(), String(navigator.language).toLowerCase()].map((lang) => lang.split('-')[0]).map((lang) => (lang === 'he' ? 'iw' : lang));
  // Each letter once: two languages can share some.
  const of = (table) => langs.map((lang) => (Object.prototype.hasOwnProperty.call(table, lang) ? table[lang] : '')).join('').split('')
    .filter((letter, i, all) => all.indexOf(letter) === i);
  const rows = [];
  for (const keys of [of(ALPHABETS), LATIN.split(''), of(LETTERS), '0123456789'.split('')]) {
    for (let i = 0; i < keys.length; i += ROW) rows.push(keys.slice(i, i + ROW));
  }
  rows.push(['Space', 'Delete', 'Done']);
  // A tone needs something to stand on.
  return rows.map((keys, i) => `<div>${keys.map((key, j) => `<button tabindex="-1" data-at="${i} ${j}">${/[\u0300-\u0323]/.test(key) ? '&nbsp;' : ''}${escapeText(key)}</button>`).join('')}</div>`).join('');
}

/** What a text is after a key, named by what stands on it. */
export function afterKey(text, key) {
  // An emoji of a keyboard on the TV's USB counts two.
  if (key === 'Delete') return Array.from(text).slice(0, -1).join('');
  return (text + (key === 'Space' ? ' ' : key.slice(-1))).normalize('NFC');
}
