/**
 * The clock's other faces: a dial, flip cards and seven segments, as markup for markup.js. They show the
 * hour and the minute only. Their sizes are in em, so that the drawings of the settings have them too.
 */
import './clock-faces.css';

const ORANGE = '#ff8a3d';
const two = (n) => (n < 10 ? '0' : '') + n;
const turned = (what, by) => `<rect ${what} transform="rotate(${by})"/>`;

function dial(hour, minute) {
  let marks = '';
  for (let i = 0; i < 12; i++) {
    marks += turned(i % 3 ? 'x="-1" y="-49" width="2" height="6" fill="#b8b8b8"' : 'x="-1.6" y="-49" width="3.2" height="10" fill="#fff"', i * 30);
  }
  return `<svg viewBox="-56 -56 112 112"><circle r="56"/><circle class="foxtended-clock-ring" r="54.5"/>${marks}` +
    turned(`class="foxtended-clock-hour" x="-3" y="-29" width="6" height="35" rx="3" fill="${ORANGE}"`, hour % 12 * 30 + minute / 2) +
    turned('class="foxtended-clock-minute" x="-2" y="-43" width="4" height="50" rx="2" fill="#fff"', minute * 6) +
    '<circle r="4.5" fill="#fff"/></svg>';
}

const flip = (hour, minute, shown) => `<b>${shown.trim()}</b><b>${two(minute)}</b>`;

// The seven parts of a figure, and which of them are lit.
const PARTS = {
  a: 'M4,1 24,1 20,6 8,6z', b: 'M26,3 26,24 25,25 21,21 21,8z', c: 'M25,27 26,28 26,49 21,44 21,31z', d: 'M8,46 20,46 24,51 4,51z',
  e: 'M3,27 7,31 7,44 2,49 2,28z', f: 'M2,3 7,8 7,21 3,25 2,24z', g: 'M4,26 8,23 20,23 24,26 20,29 8,29z'
};
const LIT = { ' ': '', 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };

function segments(hour, minute, shown) {
  const figure = (n, i) => {
    const paths = (lit) => Object.keys(PARTS).map((part) => (LIT[n].indexOf(part) !== -1 === lit ? PARTS[part] : '')).join('');
    return `<g transform="translate(${i * 35 + (i > 1 ? 15 : 0)} 0)"><path d="${paths(true)}"/><path d="${paths(false)}" opacity=".09"/></g>`;
  };
  return `<svg viewBox="0 0 148 52" fill="${ORANGE}">${(shown + two(minute)).split('').map(figure).join('')}` +
    '<rect x="72" y="14" width="5" height="5"/><rect x="72" y="33" width="5" height="5"/></svg>';
}

const FACES = { dial, flip, segments };

/** The markup of a face (clockFaces in config.js) at a time (ms), '' for the digits. `hours` is clockHours. */
export function faceAt(face, ms, hours) {
  if (!FACES[face]) return '';
  const time = new Date(ms);
  const hour = time.getHours();
  const twelve = hours === '12h' || (hours !== '24h' && new Intl.DateTimeFormat(navigator.language, { hour: 'numeric' }).resolvedOptions().hour12);
  // In a clock of 12 hours the first place stays empty before ten.
  const shown = twelve ? String(hour % 12 || 12) : two(hour);
  return `<div class="foxtended-clock-own foxtended-clock-${face}">${FACES[face](hour, time.getMinutes(), shown.length > 1 ? shown : ' ' + shown)}</div>`;
}
