/**
 * The settings screen is built when it is first opened, once, and drawn again
 * rather than built again; then some of what the panel and the page share: the
 * channel of the video, the wheel on the seek bar, the remaining time, the
 * logo, Enter in Search and the comments key.
 */
const { createReporter, bootPage, trustedKey: key, setting, settingRows, wait, stepTime } = require('./harness.cjs');

// With `modern` on the command line, bootPage runs the bundle
// in a Chrome 87 environment with a webOS 23 user agent, instead of a Chrome 38
// environment.
const GREEN = 404;

function boot(bodyClass = 'WEB_PAGE_TYPE_BROWSE', extraHtml = '', setup = null) {
  const { win, errors } = bootPage({
    html: '<!doctype html><html><body class="' + bodyClass + '"><ytlr-app></ytlr-app>' + extraHtml + '</body></html>',
    consoleErrors: false,
    raf: 'manual',
    config: {
      enableAdBlock: true, enableLegacyEmojiFix: true, enableSponsorBlock: true,
      enableReturnYouTubeDislike: true, thumbnailQuality: 'off', enableAutoLogin: true,
      enableScrollSeek: true, timeRemainingMode: 'both', logoStyle: 'premium'
    },
    setup,
    restoreRemove: false
  });
  return { win, errors };
}

const { t, run } = createReporter();
stepTime();
run(async () => {
  // ---- Case 1: built when first opened, and only once ----
  {
    const { win, errors } = boot();
    const panels = () => win.document.querySelectorAll('.foxtended-ui-container');
    t('nothing is built before the settings are opened', panels().length === 0);
    key(win, GREEN);
    const panel = panels()[0];
    t('Green opens them', panels().length === 1 && panel.style.display === 'block');
    const rows = settingRows(win);
    t('every topic has rows, each with a name and a value', panel.querySelectorAll('.cat').length === new Set(rows.map((r) => r.topic)).size &&
      rows.length > 100 && rows.every((r) => r.key && r.name && r.value), rows.filter((r) => !r.name || !r.value).map((r) => r.key).join());
    const keysOf = (topic, kind) => rows.filter((r) => r.topic === topic && kind.test(r.key)).map((r) => r.key.replace(kind, '')).sort().join();
    t('a key is asked about in one place: SponsorBlock has a row for each kind of part, Remote one for each key',
      keysOf('SponsorBlock', /^sbMode_/) === 'filler,highlight,hook,interaction,intro,musicofftopic,outro,preview,selfpromo,sponsor' &&
      keysOf('Remote', /^shortcut_key_/) === '0,1,1056,2,3,33,34,4,413,457,458,5,6,7,8,9,blue,green,red,yellow', keysOf('SponsorBlock', /^sbMode_/) + ' ' + keysOf('Remote', /^shortcut_key_/));
    // Pressed and let go, past the time in which the screen ignores it.
    const green = () => { key(win, GREEN, win.document.body, 'keyup'); key(win, GREEN); };
    await wait(600);
    green();
    t('Green closes them', panel.style.display === 'none');
    await wait(600);
    green();
    t('opened again: the same screen, not another', panels().length === 1 && panels()[0] === panel && panel.style.display === 'block');
    t('no jsdomError across open/close/reopen', errors.length === 0, errors[0]);
  }

  // ---- Case 3: Block the Channel of This Video when the player's author is empty (webOS 25) ----
  {
    const { win, errors } = boot('WEB_PAGE_TYPE_WATCH',
      '<div id="ytlr-player__player-container-player"></div><ytlr-video-title-tray><ytlr-video-metadata-line>' +
      '<yt-formatted-string>Linus Tech Tips</yt-formatted-string><yt-formatted-string>1 M views</yt-formatted-string>' +
      '</ytlr-video-metadata-line></ytlr-video-title-tray>');
    win.document.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ author: '' });
    const channels = setting(win, 'blockedChannels');
    const offered = () => Array.from(channels.open()).map((line) => line.textContent).filter((text) => /^Block this/.test(text)).join();
    t('the channel of the video falls back to the title tray', offered() === 'Block this video\'s channel: Linus Tech Tips', offered());
    channels.pick('Block this video\'s channel: Linus Tech Tips');
    t('OK on it blocks the channel, and it is offered no more', channels.value === '1 channel' && offered() === '', channels.value + ' ' + offered());
    // The same channel again with other letter case: no duplicate, and it says so.
    win.document.querySelector('.foxtended-text-input').value = 'LINUS tech tips';
    win.document.querySelector('[data-do="add"]').click();
    const msgs = [...win.document.querySelectorAll('.message')].map((m) => m.textContent);
    t('a duplicate channel is not added and says Already blocked',
      channels.value === '1 channel' && msgs.includes('Already blocked: LINUS tech tips'), channels.value + ' / ' + msgs.join(' | '));
    // Red on the row: a typed list goes only at the second press.
    channels.open();
    win.document.querySelector('[data-do="back"]').click();
    const empty = () => win.document.querySelector('[data-do="default"]');
    const listed = () => win.document.querySelector('.row[data-key="blockedChannels"] .tip').textContent;
    empty().click();
    t('Default on a list of names asks first', listed() === '1 channel' && /Again to empty/.test(empty().textContent), listed());
    empty().click();
    t('...and empties it at the second press', listed() !== '1 channel' && !empty(), listed());
    // One press of Red can send both of its codes: that is still one press.
    const red = () => { for (const code of [403, 166]) key(win, code, win.document.body); };
    channels.pick('Block this video\'s channel: Linus Tech Tips');
    channels.open();
    win.document.querySelector('[data-do="back"]').click();
    red();
    t('Red that sends two codes asks first too', listed() === '1 channel' && /Again to empty/.test(empty().textContent), listed());
    await wait(150);
    red();
    t('...and its second press empties the list', listed() !== '1 channel' && !empty(), listed());
    // Two taps the page reads together: the question of the first was not seen yet.
    channels.pick('Block this video\'s channel: Linus Tech Tips');
    channels.open();
    win.document.querySelector('[data-do="back"]').click();
    await wait(150);
    for (const type of ['keydown', 'keyup', 'keydown', 'keyup']) key(win, 403, win.document.body, type);
    t('two taps of Red read together ask first too', listed() === '1 channel' && /Again to empty/.test(empty().textContent), listed());
    await wait(60);
    for (const type of ['keydown', 'keyup']) key(win, 403, win.document.body, type);
    t('...and a tap after it empties the list', listed() !== '1 channel' && !empty(), listed());
    t('no jsdomError on the watch page', errors.length === 0, errors[0]);
  }

  // ---- Case 4: scroll-wheel seek when webOS 25 marks the bar with zylon-focus only ----
  {
    const { win } = boot('WEB_PAGE_TYPE_WATCH',
      '<ytlr-progress-bar class="zylon-focus"></ytlr-progress-bar><video></video>');
    const v = win.document.querySelector('video');
    Object.defineProperty(v, 'duration', { value: 600 });
    Object.defineProperty(v, 'currentTime', { value: 100, writable: true });
    win.dispatchEvent(new win.WheelEvent('wheel', { deltaY: -100, cancelable: true }));
    await wait(300);
    t('wheel up on the focused bar seeks +10s', v.currentTime === 110, 'currentTime=' + v.currentTime);
  }

  // ---- Case 5: remaining time is hidden on a live stream with a finite duration (webOS 25) ----
  {
    const { win } = boot('WEB_PAGE_TYPE_WATCH',
      '<div id="ytlr-player__player-container-player"></div>' +
      '<div idomkey="time-label"><span idomkey="duration"></span></div><video></video>');
    const v = win.document.querySelector('video');
    Object.defineProperty(v, 'duration', { value: 39021 });
    Object.defineProperty(v, 'currentTime', { value: 35436, writable: true });
    let live = false;
    win.document.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ isLive: live });
    // The text is on the duration, in our attribute, which a ::before shows.
    const text = () => (win.document.querySelector('[idomkey="duration"]').getAttribute('data-foxtended-remaining') || '');
    await wait(1100);
    t('remaining time shown on a normal video', /ends /.test(text()), text());
    t('Both shows both halves', /^-59:45 · ends \S/.test(text()), text());
    live = true;
    await wait(1100);
    t('remaining time hidden on a live stream', !/ends /.test(text()), text());
  }

  // ---- Case 5b: End Time alone, then Remaining alone (NicholasBly/youtube-webos#195) ----
  {
    const { win } = boot('WEB_PAGE_TYPE_WATCH',
      '<div idomkey="time-label"><span idomkey="duration"></span></div><video></video>',
      (w) => {
        const c = JSON.parse(w.localStorage.getItem('foxtended-configuration'));
        c.timeRemainingMode = 'end';
        w.localStorage.setItem('foxtended-configuration', JSON.stringify(c));
      });
    const v = win.document.querySelector('video');
    Object.defineProperty(v, 'duration', { value: 600 });
    Object.defineProperty(v, 'currentTime', { value: 60, writable: true });
    // The text is on the duration, in our attribute, which a ::before shows.
    const text = () => (win.document.querySelector('[idomkey="duration"]').getAttribute('data-foxtended-remaining') || '');
    await wait(1100);
    t('End Time shows only the end time', /^ends \S/.test(text()), text());
    const row = setting(win, 'timeRemainingMode');
    const value = () => row.value;
    t('the setting is in the settings, on Ends at', value() === 'Ends at', value());
    row.step();
    t('the next choice is Both', value() === 'Both', value());
    t('Both shows at once, without waiting for the next tick', /^-9:00 · ends \S/.test(text()), text());
    row.step();
    t('Off after Both', value() === 'Off', value());
    t('Off clears the text', text() === '', text());
    row.step();
    await wait(1100);
    t('Remaining shows only the remaining time', text() === '-9:00', text());
    // At double speed the 540 s left take 270 s. The mode goes round to Both
    // (End Time, then Both), which writes the text at once. The page's clock
    // stands at 12:00:00 here, so the end is 12:04 (12:09 if the speed were
    // left out), in the page's own time format.
    const fixedNow = new win.Date(2026, 0, 1, 12, 0, 0).getTime();
    const realNow = win.Date.now;
    win.Date.now = () => fixedNow;
    const at = (ms) => new win.Intl.DateTimeFormat(win.navigator.language, { hour: 'numeric', minute: 'numeric' })
      .format(new win.Date(fixedNow + ms));
    Object.defineProperty(v, 'playbackRate', { configurable: true, value: 2 });
    row.step();
    row.step();
    win.Date.now = realNow;
    t('precondition: back on Both, and 270 s and 540 s from the clock read differently', value() === 'Both' &&
      at(270000) !== at(540000), value() + ' ' + at(270000) + ' / ' + at(540000));
    t('at 2x the time left is halved, and the end is 270 s away', text() === `-4:30 · ends ${at(270000)}`,
      text() + ' expected ends ' + at(270000));
    // The controls hidden, YouTube rebuilds the duration: the new one gets the
    // last text at the next tick, so the controls come up with it; the text
    // is not refreshed meanwhile.
    const bar = win.document.createElement('ytlr-progress-bar');
    bar.className = 'zylon-hidden';
    win.document.body.appendChild(bar);
    const shownText = text();
    const old = win.document.querySelector('[idomkey="duration"]');
    const rebuilt = win.document.createElement('span');
    rebuilt.setAttribute('idomkey', 'duration');
    old.parentNode.replaceChild(rebuilt, old);
    Object.defineProperty(v, 'playbackRate', { configurable: true, value: 1 });
    await wait(1100);
    t('a duration rebuilt while the controls are hidden gets the last text back, not refreshed',
      rebuilt.getAttribute('data-foxtended-remaining') === shownText && !old.hasAttribute('data-foxtended-remaining'),
      rebuilt.getAttribute('data-foxtended-remaining') + ' / ' + shownText);
    // Rebuilt again just after a tick, and the controls come up on a key
    // press before the next one: the text is back within 200 ms, not a second.
    // The tick is found by a duration rebuilt while hidden: it gets the text
    // at the tick, so the next one is about a second away.
    const probe = win.document.createElement('span');
    probe.setAttribute('idomkey', 'duration');
    rebuilt.parentNode.replaceChild(probe, rebuilt);
    for (const t0 = Date.now(); !probe.hasAttribute('data-foxtended-remaining') && Date.now() - t0 < 1500;) {
      await wait(10);
    }
    const again = win.document.createElement('span');
    again.setAttribute('idomkey', 'duration');
    probe.parentNode.replaceChild(again, probe);
    bar.className = '';
    key(win, 40);
    await wait(200);
    t('controls up on a key right after a rebuild: the text is there within 200 ms',
      /^-\d+:\d\d · ends \S/.test(again.getAttribute('data-foxtended-remaining') || ''), String(again.getAttribute('data-foxtended-remaining')));
    // A key turns it off (a press on the setting's row): the look 100 ms after
    // the key finds it off and writes nothing back.
    key(win, 40);
    row.step();
    await wait(200);
    t('turned off by a key: nothing is written back after it', value() === 'Off' &&
      !win.document.querySelector('[data-foxtended-remaining]'), value() + ' / ' + text());
  }

  // ---- Case 5c: Time left and the time played, which YouTube writes in whole seconds beside it, add up to the length ----
  {
    const { win } = boot('WEB_PAGE_TYPE_WATCH',
      '<div idomkey="time-label"><span idomkey="duration"></span></div><video></video>',
      (w) => {
        const c = JSON.parse(w.localStorage.getItem('foxtended-configuration'));
        c.timeRemainingMode = 'remaining';
        w.localStorage.setItem('foxtended-configuration', JSON.stringify(c));
      });
    const v = win.document.querySelector('video');
    // A video of 600.9 s which runs with the test's clock, `pace` as fast.
    let from, since, pace, rate;
    const play = (at, speed, runs = speed) => { from = at; since = Date.now(); rate = speed; pace = runs; };
    const played = () => from + (Date.now() - since) / 1000 * pace;
    Object.defineProperty(v, 'duration', { value: 600.9 });
    Object.defineProperty(v, 'currentTime', { get: played });
    Object.defineProperty(v, 'playbackRate', { get: () => rate });
    const text = () => win.document.querySelector('[idomkey="duration"]').getAttribute('data-foxtended-remaining') || '';
    let looks = 0;
    const query = win.document.querySelector;
    win.document.querySelector = function (selector) {
      if (selector === '[idomkey="time-label"] [idomkey="duration"]') looks++;
      return query.call(this, selector);
    };
    /** For 10 s: how often the text was made, and where the two did not add up, from 0.15 s into each second on. */
    const watch = async () => {
      const off = [];
      looks = 0;
      for (let i = 0; i < 400; i++) {
        await wait(25);
        const [minutes, seconds] = text().slice(1).split(':');
        const sum = Math.floor(played()) + minutes * 60 + Number(seconds);
        if (sum !== 600 && played() % 1 >= 0.15) off.push(`${played().toFixed(2)} ${text()}`);
      }
      return { looks, off };
    };
    // A little slower than the clock, as a sound card's own clock can be.
    play(10.5, 1, 0.99);
    await wait(2500);
    const normal = await watch();
    t('time played and time left add up to the length', normal.off.length === 0 && /^-9:3\d$/.test(text()),
      `${normal.off.length} of 400 looks off: ${normal.off.slice(0, 3).join(', ')}; ${text()}`);
    t('...with one look a second', normal.looks === 10, normal.looks);
    play(100.5, 1.5);
    await wait(2500);
    const faster = await watch();
    t('at 1.5x the time left is how long it still plays, one look a second too', faster.looks === 10 &&
      Math.abs((600.9 - played()) / 1.5 - (text().slice(1).split(':')[0] * 60 + Number(text().slice(-2)))) < 1.6, `${faster.looks} ${text()} at ${played()}`);
    // Waiting for data just before a second is over: that second does not come.
    play(200.95, 1, 0);
    await wait(2500);
    const still = await watch();
    t('standing still: one look a second, not one before each second that does not come', still.looks === 10 && text() === '-6:40', `${still.looks} ${text()}`);
  }

  // ---- Case 6: the Premium logo comes back after YouTube repaints the header ----
  {
    const { win } = boot('WEB_PAGE_TYPE_BROWSE',
      '<ytlr-logo-entity><ytlr-thumbnail-details></ytlr-thumbnail-details></ytlr-logo-entity>');
    const img = () => win.document.querySelector('ytlr-thumbnail-details');
    const bg = () => win.getComputedStyle(img()).backgroundImage;
    await wait(50);
    t('premium logo applied at startup', /premium/.test(bg()), bg());
    // YouTube repaints the header with its own wordmark, with no page change.
    img().style.backgroundImage = 'url("https://www.gstatic.com/youtube/img/branding/livingroom/youtube/wordmark/x.png")';
    t('premium logo holds after a repaint', /premium/.test(bg()), bg());
  }

  // ---- Case 7: keyboard Enter submits the search when YouTube types natively (webOS 25) ----
  {
    const { win } = boot('WEB_PAGE_TYPE_SEARCH',
      '<ytlr-search-text-box></ytlr-search-text-box>' +
      '<yt-keyboard-key tabindex="0">A</yt-keyboard-key><yt-keyboard-key>KERESÉS</yt-keyboard-key>');
    const d = win.document;
    const [keyA, keySearch] = d.querySelectorAll('yt-keyboard-key');
    const box = d.querySelector('ytlr-search-text-box');
    for (const k of [keyA, keySearch]) k.getBoundingClientRect = () => ({ left: 0, top: 0, width: 50, height: 50 });
    keyA.focus();
    let searched = 0, okOnA = 0;
    keySearch.addEventListener('mousedown', () => searched++);
    // YouTube's side: types printable keys itself; Enter is OK on the focused key.
    d.addEventListener('keydown', (e) => {
      if (e.defaultPrevented) return;
      if (e.key && e.key.length === 1) box.textContent += e.key;
      else if (e.keyCode === 13 && d.activeElement === keyA) okOnA++;
    });
    const typeKey = (k, code) => {
      key(win, code, d.activeElement, 'keydown', { key: k });
    };
    typeKey('l', 76);
    await wait(500);
    typeKey('o', 79);
    typeKey('Enter', 13);
    t('typed natively', box.textContent === 'lo', box.textContent);
    t('Enter presses the on-screen search key', searched === 1 && okOnA === 0, `searched=${searched} okOnA=${okOnA}`);
  }

  // ---- Case 9: Toggle Comments finds the button by its data, whatever the UI language (webOS 25) ----
  {
    const { win } = boot('WEB_PAGE_TYPE_WATCH',
      '<ytlr-player-actions-container><ytlr-button-renderer idomkey="item-1">' +
      '<yt-button-container aria-label="Megjegyzések"><yt-icon class="MjctSe ieYpu nGYLgf"></yt-icon></yt-button-container>' +
      '</ytlr-button-renderer></ytlr-player-actions-container><video></video>',
      (w) => {
        const c = JSON.parse(w.localStorage.getItem('foxtended-configuration'));
        c.shortcut_key_8 = 'toggle_comments';
        w.localStorage.setItem('foxtended-configuration', JSON.stringify(c));
      });
    const d = win.document;
    d.querySelector('ytlr-button-renderer').__instance = { props: { data: { icon: { iconType: 'COMMENT' } } } };
    let selected = 0;
    d.querySelector('yt-button-container').__instance = { onSelect: () => selected++ };
    key(win, 56);
    t('digit bound to Toggle Comments presses the comments button', selected === 1, 'onSelect calls=' + selected);
  }
});
