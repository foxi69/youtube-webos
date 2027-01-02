import { configRead, configAddChangeListener, configRemoveChangeListener } from './config';
import { debounce, getVideo, isShortsPage, isWatchPage, localTimeFormat } from './utils';
import { watchTimeMs, formatWatchTime } from './watch-time.js';
import { whenLeftAlone } from './viewer-presses.js';
import { faceAt } from './clock-faces.js';
import { endsText } from './time-remaining.js';
import { escapeText, fillWith } from './markup.js';
import './watch.css';

// In the locale's own order: "Oct 12, 2:05 PM" (datetime), "Mon, Oct 12, 2:05
// PM" (daydatetime), "Monday, Oct 12, 2:05 PM" (fulldaydatetime).
const CLOCK_FORMATS = {
  time: { hour: 'numeric', minute: 'numeric' },
  datetime: { month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' },
  daydatetime: { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' },
  fulldaydatetime: { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' }
};

// What moves the end of a video.
const END_MOVES = ['play', 'playing', 'pause', 'seeked', 'ratechange', 'durationchange', 'emptied'];

// Only after a key press: twice as long as YouTube's own controls stay after a key.
const OUT_AFTER_MS = 10000;

class Watch {
  constructor(mode) {
    this._format = null;
    this._watch = null;
    this._timer = null;
    this._globalListeners = [];

    this._PLAYER_SELECTOR = 'ytlr-watch-default';
    this._DEBOUNCE_DELAY = 50;
    this._cachedPlayer = null;
    this._cachedOverlay = null;

    this.updateVisibility = this.updateVisibility.bind(this);

    this.debouncedUpdate = debounce(this.updateVisibility, this._DEBOUNCE_DELAY);
    // A live chat comes after its video has begun to play.
    this.lateUpdate = debounce(this.updateVisibility, 5000);

    this.createElement();
    this.setMode(mode);
    this.startClock();
    this.setupGlobalListeners();

    configAddChangeListener('clockDuringPlayback', this.updateVisibility);
    configAddChangeListener('clockHiddenInMenus', this.updateVisibility);
    window.addEventListener('foxtended-page-update', this.updateVisibility);
    this.refreshText = this.refreshText.bind(this);
    this.startClock = this.startClock.bind(this);
    configAddChangeListener('showWatchTime', this.refreshText);
    configAddChangeListener('clockFace', this.refreshText);
    configAddChangeListener('clockEndTime', this.startClock);
    this.setBackground = this.setBackground.bind(this);
    configAddChangeListener('clockBackground', this.setBackground);
    this.setBackground();
    this.placeByPage = this.placeByPage.bind(this);
    window.addEventListener('hashchange', this.placeByPage);
    configAddChangeListener('clockCorner', this.placeByPage);
    configAddChangeListener('clockCorner', this.updateVisibility);
    this.placeByPage();
    this.setGoesOut = this.setGoesOut.bind(this);
    configAddChangeListener('clockOnlyAfterKey', this.setGoesOut);
    this.setGoesOut();

    this.updateVisibility();
  }

  createElement() {
    this._watch = document.createElement('div');
    this._watch.className = 'webOs-watch';
    this._watch.setAttribute('aria-hidden', 'true');
    document.body.appendChild(this._watch);
  }

  /** Faint: the old box, almost clear (watch.css). */
  setBackground() {
    this._watch.classList.toggle('foxtended-clock-faint', configRead('clockBackground') === 'faint');
  }

  /**
   * In the corner picked. Top right turns into top left on a playlist page
   * (#/browse?c=VL..., Watch Later and Liked too), where it would cover the
   * titles of the first rows, and a lower corner into the upper one over a chat.
   */
  placeByPage() {
    const corner = configRead('clockCorner');
    this._left = /Left$/.test(corner) || (corner === 'topRight' && /^#\/browse\?(?:[^#]*&)?c=VL/.test(location.hash));
    this._bottom = /^bottom/.test(corner) && !this.isOverChat();
    this._watch.classList.toggle('foxtended-clock-left', this._left);
    this._watch.classList.toggle('foxtended-clock-bottom', this._bottom);
    this.refreshText();
  }

  /** Whether a live chat stands on the clock's side of the page: its newest message is in the lower corner. */
  isOverChat() {
    const chat = isWatchPage() && document.querySelector('ytlr-live-chat');
    if (!chat) return false;
    const { left, right, width } = chat.getBoundingClientRect();
    return width > 0 && (left + right < window.innerWidth) === this._left;
  }

  /** Time only, or the date with it; shown at once. */
  setMode(mode) {
    this._format = localTimeFormat(CLOCK_FORMATS[mode] || CLOCK_FORMATS.time, configRead('clockHours'));
    this.refreshText();
  }

  /**
   * The time, and if they are on, when the video ends and the playback of this session after it: in one box,
   * or beside a face drawn in the corner. Only what differs from the last time is written.
   */
  refreshText() {
    if (!this._watch) return;
    const now = Date.now();
    const face = faceAt(configRead('clockFace'), now, configRead('clockHours'));
    const words = face ? [] : [this._format(now)];
    const ends = configRead('clockEndTime') && endsText();
    if (ends) words.push(ends);
    if (configRead('showWatchTime')) words.push(`${formatWatchTime(watchTimeMs())} watched`);
    const box = words.length ? `<span class="foxtended-clock-box">${escapeText(words.join(' \u00b7 '))}</span>` : '';
    this._drawn = fillWith(this._watch, this._left ? face + box : box + face, this._drawn);
  }

  startClock() {
    // Re-armed to each minute: a TV coming back from standby does not catch up
    // on timers, so a plain interval would stay off the minute.
    clearTimeout(this._timer);
    if (!this._watch || this._out) return;
    this.refreshText();
    // Safety check on the minute mark
    this.updateVisibility();
    // While the video is paused its end moves on, and its minute turns at a second of its own.
    const moving = !document.hidden && configRead('clockEndTime') && getVideo()?.paused && endsText();
    this._timer = setTimeout(() => this.startClock(), moving ? 1000 : (60 - new Date().getSeconds()) * 1000);
  }

  /** Runs at each focus move: a style is written only when it changes, as webOS 3 makes a frame for any write. */
  updateVisibility() {
    if (!this._watch || this._out) return;
    if (/^bottom/.test(configRead('clockCorner')) && this._bottom === this.isOverChat()) this.placeByPage();

    if (configRead('clockHiddenInMenus') && !isWatchPage() && !isShortsPage()) {
      if (this._watch.style.display !== 'none') this._watch.style.display = 'none';
      return;
    }

    // Keep the Clock On During Playback: shown over the video too. The OLED
    // black overlay and Hide Controls still cover it (ui.css, ui.js). In a lower
    // corner the player's bar lies there: then only while that is not up.
    const during = configRead('clockDuringPlayback');
    const low = this._bottom && isWatchPage();
    if (during && !low) {
      if (this._watch.style.display !== 'block') this._watch.style.display = 'block';
      return;
    }

    if (!this._cachedPlayer || !this._cachedPlayer.isConnected) {
      this._cachedPlayer = document.querySelector(this._PLAYER_SELECTOR);
    }

    if (!this._cachedPlayer) {
      if (this._watch.style.display !== 'block') {
        this._watch.style.display = 'block';
      }
      return;
    }

    if (!this._cachedOverlay || !this._cachedOverlay.isConnected) {
      this._cachedOverlay = document.querySelector('.AmQJbe');
    }

    const isHybridFocused = this._cachedPlayer.getAttribute('hybridnavfocusable') === 'true';
    const isPlayerElementActive = document.activeElement === this._cachedPlayer || document.activeElement === document.body;
    const isOverlayActive = !!this._cachedOverlay;

    const videoAlone = isHybridFocused || isPlayerElementActive;
    const shouldHide = low ? !during || !videoAlone : videoAlone || isOverlayActive;

    const newDisplay = shouldHide ? 'none' : 'block';

    if (this._watch.style.display !== newDisplay) {
      this._watch.style.display = newDisplay;
    }
  }

  /** Only after a key press: out once the remote was left alone, back with the next press. */
  setGoesOut() {
    if (this._endWait) this._endWait();
    this._endWait = configRead('clockOnlyAfterKey') ? whenLeftAlone(OUT_AFTER_MS, () => this.putOut(true), () => this.putOut(false)) : null;
    if (this._out) this.putOut(false);
  }

  /** Out, it has no timer and nothing is written to it. Back, the time is right before it shows. */
  putOut(out) {
    this._out = out;
    if (!out) {
      this.startClock();
      return;
    }
    clearTimeout(this._timer);
    this._watch.style.display = 'none';
  }

  setupGlobalListeners() {
    // Once things are quiet: a held key jumps many times a second.
    this.followEnd = debounce(() => { if (configRead('clockEndTime')) this.startClock(); }, 250);
    window.addEventListener('foxtended-page-update', this.followEnd);
    this.boundStateChange = (e) => {
      this.followEnd();
      const state = e.detail.state;
      if (state === 1 || state === 2 || state === -1) {
        this.debouncedUpdate();
      }
      if (state === 1) this.lateUpdate();
    };
    window.addEventListener('yt-player-state-change', this.boundStateChange);

    const addListener = (type, handler) => {
      document.addEventListener(type, handler, true);
      this._globalListeners.push({ type, fn: handler });
    };

    // focusin only: every focusout here is followed by one.
    addListener('focusin', this.debouncedUpdate);
    for (const type of END_MOVES) addListener(type, this.followEnd);
    addListener('visibilitychange', () => { if (!document.hidden) this.startClock(); });
  }

  destroy() {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }

    // A debounced visibility check still pending runs once more: harmless.

    configRemoveChangeListener('clockDuringPlayback', this.updateVisibility);
    configRemoveChangeListener('clockHiddenInMenus', this.updateVisibility);
    configRemoveChangeListener('clockOnlyAfterKey', this.setGoesOut);
    if (this._endWait) this._endWait();
    window.removeEventListener('foxtended-page-update', this.updateVisibility);
    configRemoveChangeListener('showWatchTime', this.refreshText);
    configRemoveChangeListener('clockFace', this.refreshText);
    configRemoveChangeListener('clockEndTime', this.startClock);
    configRemoveChangeListener('clockBackground', this.setBackground);
    window.removeEventListener('hashchange', this.placeByPage);
    configRemoveChangeListener('clockCorner', this.placeByPage);
    configRemoveChangeListener('clockCorner', this.updateVisibility);
    window.removeEventListener('foxtended-page-update', this.followEnd);

    if (this.boundStateChange) {
      window.removeEventListener('yt-player-state-change', this.boundStateChange);
    }

    this._globalListeners.forEach(l => {
      document.removeEventListener(l.type, l.fn, true);
    });
    this._globalListeners = [];

    if (this._watch) {
      this._watch.remove();
      this._watch = null;
    }
  }
}

let watchInstance = null;

/** 'off' or one of CLOCK_FORMATS (clockModes in config.js). */
function applyClockMode(mode) {
  if (CLOCK_FORMATS[mode]) {
    if (watchInstance) watchInstance.setMode(mode);
    else watchInstance = new Watch(mode);
  } else if (watchInstance) {
    watchInstance.destroy();
    watchInstance = null;
  }
}

// The clock needs <body>.
if (document.body) applyClockMode(configRead('clockMode'));
else document.addEventListener('DOMContentLoaded', () => applyClockMode(configRead('clockMode')));

configAddChangeListener('clockMode', (evt) => {
  applyClockMode(evt.detail.newValue);
});
configAddChangeListener('clockHours', () => { applyClockMode(configRead('clockMode')); });
