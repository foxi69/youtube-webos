import { configRead, configAddChangeListener, configRemoveChangeListener } from './config';
import { debounce, isShortsPage, isWatchPage, localTimeFormat } from './utils';
import { watchTimeMs, formatWatchTime } from './watch-time.js';
import { whenLeftAlone } from './viewer-presses.js';
import './watch.css';

// In the locale's own order: "Oct 12, 2:05 PM" (datetime), "Mon, Oct 12, 2:05
// PM" (daydatetime), "Monday, Oct 12, 2:05 PM" (fulldaydatetime).
const CLOCK_FORMATS = {
  time: { hour: 'numeric', minute: 'numeric' },
  datetime: { month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' },
  daydatetime: { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' },
  fulldaydatetime: { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' }
};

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

    this.createElement();
    this.setMode(mode);
    this.startClock();
    this.setupGlobalListeners();

    configAddChangeListener('clockDuringPlayback', this.updateVisibility);
    configAddChangeListener('clockHiddenInMenus', this.updateVisibility);
    window.addEventListener('foxtended-page-update', this.updateVisibility);
    this.refreshText = this.refreshText.bind(this);
    configAddChangeListener('showWatchTime', this.refreshText);
    this.setBackground = this.setBackground.bind(this);
    configAddChangeListener('clockBackground', this.setBackground);
    this.setBackground();
    this.placeByPage = this.placeByPage.bind(this);
    window.addEventListener('hashchange', this.placeByPage);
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
   * Top left on a playlist page (#/browse?c=VL..., Watch Later and Liked too):
   * top right it would cover the titles of the first rows.
   */
  placeByPage() {
    this._watch.classList.toggle('foxtended-clock-left', /^#\/browse\?(?:[^#]*&)?c=VL/.test(location.hash));
  }

  /** Time only, or the date with it; shown at once. */
  setMode(mode) {
    this._format = localTimeFormat(CLOCK_FORMATS[mode] || CLOCK_FORMATS.time, configRead('clockHours'));
    this.refreshText();
  }

  /** The time, and with Show Watch Time the playback of this session after it. */
  refreshText() {
    if (!this._watch) return;
    let text = this._format(Date.now());
    if (configRead('showWatchTime')) text += ` \u00b7 ${formatWatchTime(watchTimeMs())} watched`;
    // textContent is faster than innerText
    this._watch.textContent = text;
  }

  startClock() {
    // Re-armed to each minute: a TV coming back from standby does not catch up
    // on timers, so a plain interval would stay off the minute.
    clearTimeout(this._timer);
    if (!this._watch) return;
    this.refreshText();
    // Safety check on the minute mark
    this.updateVisibility();
    this._timer = setTimeout(() => this.startClock(), (60 - new Date().getSeconds()) * 1000);
  }

  /** Runs at each focus move: a style is written only when it changes, as webOS 3 makes a frame for any write. */
  updateVisibility() {
    if (!this._watch || this._out) return;

    if (configRead('clockHiddenInMenus') && !isWatchPage() && !isShortsPage()) {
      if (this._watch.style.display !== 'none') this._watch.style.display = 'none';
      return;
    }

    // Keep the Clock On During Playback: shown over the video too. The OLED
    // black overlay and Hide Controls still cover it (ui.css, ui.js).
    if (configRead('clockDuringPlayback')) {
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

    const shouldHide = isHybridFocused || isPlayerElementActive || isOverlayActive;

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
    this.boundStateChange = (e) => {
      const state = e.detail.state;
      if (state === 1 || state === 2 || state === -1) {
        this.debouncedUpdate();
      }
    };
    window.addEventListener('yt-player-state-change', this.boundStateChange);

    const addListener = (type, handler) => {
      document.addEventListener(type, handler, true);
      this._globalListeners.push({ type, fn: handler });
    };

    // focusin only: every focusout here is followed by one.
    addListener('focusin', this.debouncedUpdate);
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
    configRemoveChangeListener('clockBackground', this.setBackground);
    window.removeEventListener('hashchange', this.placeByPage);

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
