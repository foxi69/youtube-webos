/**
 * SponsorBlock on the seek bar, in the bundle: the segment marks drawn beside
 * YouTube's progress bar (colours, positions, the highlight, what is left off),
 * the list of the parts in the settings, the full-video badge and the time with
 * skips removed, settings changed in the panel mid-video, and the bar or the
 * overlay rebuilt by YouTube (a late bar, a replaced one, a replay).
 *
 *   node bench/sponsorblock-bar-test.cjs <bundle> [legacy|modern]
 *
 * The <video> is a stand-in whose time and duration are set by hand, the API is
 * faked, and settings are changed through their own rows. The skip itself is in
 * sponsorblock-skip-test.
 */
const { createReporter, flavorFromArgs, wait, stepTime, setting } = require('./harness.cjs');
const { BAR_MULTI, BAR_OLD, seg, bootSponsorBlock } = require('./sponsorblock-fixtures.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();

const { t, run } = createReporter();
stepTime();

// '#00d400' -> 'rgb(0, 212, 0)', as the element's style reads it back.
const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
const near = (a, b) => Math.abs(a - b) < 0.01;

/**
 * The bundle on a watch page whose API answers `segments`
 * (sponsorblock-fixtures.cjs). opts.bar: the bar markup in the player
 * (BAR_MULTI by default, '' for none yet); opts.fastPoll: the bar poll (every
 * 250 ms, ~10 s in all) ten times as fast, so a test can outlast it.
 */
async function boot(cfg, segments, opts = {}) {
  // `polls` holds the bar polls still running.
  const polls = new Set();
  const measure = { fn: null, id: -7 };
  const env = await bootSponsorBlock(cfg, segments, Object.assign({}, opts, {
    bar: opts.bar === undefined ? BAR_MULTI : opts.bar,
    beforeEval: (win) => {
      if (opts.fastPoll) {
        const realInterval = win.setInterval.bind(win);
        const realClear = win.clearInterval.bind(win);
        win.setInterval = (fn, ms, ...args) => {
          const id = realInterval(fn, ms === 250 ? 25 : ms, ...args);
          if (ms === 250) polls.add(id);
          return id;
        };
        win.clearInterval = (id) => { polls.delete(id); return realClear(id); };
      }
      // opts.holdMeasure: the look for the chapter pieces' width (every 1 s) is
      // not timed; measureTick() runs it once, measuring() tells it is set.
      if (opts.holdMeasure) {
        const nextInterval = win.setInterval.bind(win);
        const nextClear = win.clearInterval.bind(win);
        win.setInterval = (fn, ms, ...args) => {
          if (ms !== 1000) return nextInterval(fn, ms, ...args);
          measure.fn = fn;
          return measure.id;
        };
        win.clearInterval = (id) => { if (id === measure.id) { measure.fn = null; return undefined; } return nextClear(id); };
      }
    }
  }));
  const { win, doc } = env;
  /** A seek bar colour picked in the settings (one of COLOURS in settings-data.js). */
  const pickColor = async (key, hex) => {
    setting(win, key).open();
    doc.querySelector(`.sws button[aria-label="Colour ${hex}"]`).click();
    await wait(30);
  };
  return Object.assign(env, {
    pickColor, polls: () => polls.size,
    measureTick: () => { if (measure.fn) measure.fn(); }, measuring: () => !!measure.fn
  });
}

// The bar of a video with chapters as YouTube draws it now: ytlr-progress-bar around the renderer.
const BAR_NOW = '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
  '<div idomkey="progress-bar"></div></ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>';

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  // ---- The marks on the bar ----
  {
    const env = await boot({ selfpromoColor: '#123456', sbMode_intro: 'disable' }, [
      seg('sponsor', 30, 60),
      seg('selfpromo', 120, 150),
      seg('intro', 200, 210), // its category switched off
      seg('preview', 300, 320), // Show in Seek Bar (the default)
      seg('poi_highlight', 400, 400, 'poi'),
      seg('sponsor', 0, 0, 'full'), // a full-video label
      seg('sponsor', 500, 510, 'mute') // muting is off
    ]);
    const o = env.overlay();
    const host = env.doc.querySelector('.bar-host');
    const renderer = env.doc.querySelector('ytlr-multi-markers-player-bar-renderer');
    t(n('the overlay is drawn beside the bar renderer, not inside it'),
      !!o && o.parentNode === host && o.previousSibling === renderer && !renderer.contains(o),
      o ? o.parentNode.className + ' / ' + (o.previousSibling && o.previousSibling.nodeName) : 'no overlay');
    const m = env.marks();
    t(n('one mark per segment shown: sponsor, self-promo, preview, highlight'), m.length === 4, String(m.length));
    const [sponsor, selfpromo, preview, highlight] = m;
    t(n('the sponsor mark: 0:30-1:00 of 10:00 is 5% in, 5% wide'),
      !!sponsor && near(parseFloat(sponsor.style.left), 5) && near(parseFloat(sponsor.style.width), 5),
      sponsor && sponsor.style.cssText);
    t(n('...in the sponsor colour'), !!sponsor && sponsor.style.backgroundColor === rgb('#00d400'),
      sponsor && sponsor.style.backgroundColor);
    t(n('the self-promo mark in the colour set for it'), !!selfpromo && selfpromo.style.backgroundColor === rgb('#123456') &&
      near(parseFloat(selfpromo.style.left), 20), selfpromo && selfpromo.style.cssText);
    t(n('a Show in Seek Bar segment has its mark too'), !!preview && preview.style.backgroundColor === rgb('#008fd6') &&
      near(parseFloat(preview.style.left), 50), preview && preview.style.cssText);
    t(n('the highlight: a point mark above the others'), !!highlight && highlight.classList.contains('highlight') &&
      near(parseFloat(highlight.style.left), 400 / 6) && highlight.style.width === '' &&
      highlight.style.zIndex === '2001' && highlight.style.backgroundColor === rgb('#ff1684'),
    highlight && highlight.style.cssText);
    t(n('segment marks are see-through, the highlight is not'), !!sponsor && sponsor.style.opacity === '0.7' &&
      sponsor.style.zIndex === '2000' && !!highlight && highlight.style.opacity === '');
    t(n('marks: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- The overlay follows the bar's track ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    const host = env.doc.querySelector('.bar-host');
    const renderer = env.doc.querySelector('ytlr-multi-markers-player-bar-renderer');
    const track = env.doc.querySelector('[idomkey="progress-bar"]');
    t(n('the bar\'s box becomes the overlay\'s positioning context'), host.style.position === 'relative', host.style.cssText);
    const rect = (top, left, width, height) => () => ({ top, left, right: left + width, bottom: top + height, width, height });
    host.getBoundingClientRect = rect(600, 40, 1300, 60);
    track.getBoundingClientRect = rect(612, 70, 1200, 8);
    Object.defineProperty(track, 'offsetWidth', { configurable: true, get: () => 1200 });
    Object.defineProperty(track, 'offsetHeight', { configurable: true, get: () => 8 });
    env.win.dispatchEvent(new env.win.Event('resize'));
    await wait(20);
    const st = env.overlay().style;
    t(n('the overlay covers the track exactly: 12px down, 30px in, 1200x8'),
      st.top === '12px' && st.left === '30px' && st.width === '1200px' && st.height === '8px' && st.opacity === '1',
      st.cssText);
    // The bar has the focus: a transform of YouTube's makes a track without chapters twice as tall.
    track.getBoundingClientRect = rect(608, 70, 1200, 16);
    env.win.dispatchEvent(new env.win.Event('resize'));
    await wait(20);
    t(n('...and all of it while YouTube draws it scaled, from 8px down and 16px tall'),
      track.offsetHeight === 8 && st.top === '8px' && st.left === '30px' && st.width === '1200px' && st.height === '16px', st.cssText);
    renderer.classList.add('zylon-hidden');
    env.win.dispatchEvent(new env.win.Event('resize'));
    await wait(20);
    t(n('the bar hidden with the player controls: the overlay too'), env.overlay().style.opacity === '0',
      env.overlay().style.cssText);
    renderer.classList.remove('zylon-hidden');
    track.getBoundingClientRect = rect(650, 70, 1200, 8);
    env.win.dispatchEvent(new env.win.Event('resize'));
    await wait(20);
    t(n('...shown again, and moved with the bar'), env.overlay().style.opacity === '1' &&
      env.overlay().style.top === '50px', env.overlay().style.cssText);
  }

  // ---- The bar hidden with the player's controls, the video playing ----
  // `opacity`: of the marks then. They stand beside the bar, and are hidden
  // with ytlr-progress-bar by our own style sheet.
  for (const [what, bar, hides, opacity] of [
    ['a plain bar', BAR_OLD, 'ytlr-progress-bar', '1'],
    ['the renderer around ytlr-progress-bar', BAR_MULTI, 'ytlr-multi-markers-player-bar-renderer', '0'],
    ['ytlr-progress-bar around the renderer', BAR_NOW, 'ytlr-progress-bar', '1']
  ]) {
    const env = await boot({}, [seg('sponsor', 300, 360)], { bar });
    const box = env.doc.querySelector('.bar-host');
    const track = env.doc.querySelector('[idomkey="slider"], [idomkey="progress-bar"]');
    const hiding = env.doc.querySelector(hides);
    const seen = () => `${env.overlay().style.opacity} ${env.win.getComputedStyle(env.overlay()).visibility}`;
    let looks = 0, top = 612, at = 10;
    box.getBoundingClientRect = () => { looks++; return { top: 600, left: 40 }; };
    track.getBoundingClientRect = () => ({ top, left: 70 });
    // `times` timeupdates, 250 ms apart: how often the marks' place is looked at.
    const play = async (times) => {
      looks = 0;
      for (let i = 0; i < times; i++) { await env.playTo(at += 0.25); await wait(210); }
      return looks;
    };
    await play(4);
    const shown = await play(9);
    t(n(`${what}: the marks are beside it`), env.overlay().parentNode === box && box.firstChild.contains(track));
    t(n('...shown: their place is looked at every third timeupdate (more than 0.5 s apart)'), shown === 3 &&
      env.overlay().style.top === '12px' && seen() === '1 visible', `${shown} ${env.overlay().style.top} ${seen()}`);
    hiding.classList.add('zylon-hidden');
    const first = await play(3);
    t(n('...hidden: looked at once more, the marks hidden too'), first === 1 && seen() === `${opacity} ${opacity === '1' ? 'hidden' : 'visible'}`,
      `${first} ${seen()}`);
    top = 640;
    const later = await play(12);
    t(n('...then not at all'), later === 0 && env.overlay().style.top === '12px', `${later} ${env.overlay().style.top}`);
    hiding.classList.remove('zylon-hidden');
    t(n('...back: hidden by our style sheet, they are with the bar'), seen() === `${opacity} visible`, seen());
    const back = await play(1);
    t(n('...looked at by the first timeupdate, and over the track'), back === 1 && env.overlay().style.top === '40px' && seen() === '1 visible',
      `${back} ${env.overlay().style.top} ${seen()}`);
    const again = await play(9);
    hiding.classList.add('zylon-hidden');
    const second = await play(6);
    t(n('...every third again, and once more when it hides again'), again === 3 && second === 1, `${again} ${second}`);
    t(n(`${what}: no page errors`), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // A build that hides them with an inline opacity, on either element.
    const env = await boot({}, [seg('sponsor', 30, 60)], { bar: BAR_NOW });
    const outer = env.doc.querySelector('ytlr-progress-bar');
    const inner = env.doc.querySelector('ytlr-multi-markers-player-bar-renderer');
    const got = [];
    for (const [el, value] of [[outer, '0'], [outer, '0.5'], [inner, '0'], [inner, '']]) {
      el.style.opacity = value;
      env.win.dispatchEvent(new env.win.Event('resize'));
      got.push(env.overlay().style.opacity);
      if (el === outer && value === '0.5') el.style.opacity = '';
    }
    inner.classList.add('zylon-hidden');
    env.win.dispatchEvent(new env.win.Event('resize'));
    got.push(env.overlay().style.opacity);
    t(n('hidden by an inline opacity of 0 on the bar or on the renderer in it, or by the class on that: the marks too'), got.join() === '0,1,0,1,0', got.join());
  }
  {
    // The parts only shown in the bar: nothing follows the video, so the change itself has to be seen.
    const env = await boot({ sbMode_sponsor: 'seek_bar' }, [seg('sponsor', 30, 60)], { bar: BAR_NOW });
    const outer = env.doc.querySelector('ytlr-progress-bar');
    const got = [env.overlay().style.opacity];
    for (const value of ['0', '']) {
      outer.style.opacity = value;
      await wait(100);
      got.push(env.overlay().style.opacity);
    }
    t(n('only shown in the bar, the bar hidden by its opacity: the marks go and come back with it'), got.join() === '1,0,1', got.join());
  }

  // ---- What follows the bar ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)], {
      bar: BAR_MULTI.replace(/<\/div>$/, '<div idomkey="time-label"><span idomkey="duration">10:00</span></div></div>')
    });
    const o = env.overlay();
    const label = env.doc.querySelector('[idomkey="time-label"]');
    t(n('with the time label after the bar: the overlay goes last, so YouTube need not move its label'), !!o &&
      label.previousSibling === env.doc.querySelector('ytlr-multi-markers-player-bar-renderer') &&
      o.previousSibling === label && o.nextSibling === null);
  }

  // ---- The bar drawn again by YouTube ----
  // Its renderer (incremental DOM) moves a child that is not where it belongs
  // and removes what is left over at the end. The bar's own children: at every
  // key on a chaptered bar and once a second. Those of the box around it, the
  // marks among them: now and then.
  {
    const piece = (i, cls = '') => `<div idomkey="chapter-${i}" class="${cls}" style="width: 100px; margin-right: 10px"></div>`;
    const env = await boot({ sbMode_filler: 'seek_bar', sbMode_intro: 'disable' }, [seg('filler', 150, 450), seg('intro', 0, 60)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer><div idomkey="progress-bar">' +
        `${piece(0)}${piece(1)}<div idomkey="segment"></div></div></ytlr-multi-markers-player-bar-renderer>` +
        '<ytlr-playhead></ytlr-playhead><div idomkey="time-label"></div></ytlr-progress-bar></div>'
    });
    const { win, doc } = env;
    const bar = doc.querySelector('ytlr-progress-bar');
    const box = bar.parentNode;
    const track = doc.querySelector('[idomkey="segment"]');
    const pieces = Array.from(doc.querySelectorAll('[idomkey^="chapter-"]'));
    const own = new Map([bar, box].map((el) => [el, Array.from(el.children).filter((child) => child.id !== 'previewbar')]));
    const at = () => env.marks().map((m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`).join(' ');
    let moved = 0;
    const youtubeDraws = (el = box) => {
      let next = el.firstChild;
      for (const child of own.get(el)) {
        if (child === next) next = next.nextSibling;
        else { el.insertBefore(child, next); moved++; }
      }
      while (next) { const after = next.nextSibling; next.remove(); next = after; }
    };
    let width = 100;
    for (const el of pieces) Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => width });
    // Laid out now, and the marks placed by it: from here on nothing is to be read again.
    win.dispatchEvent(new win.Event('resize'));
    await wait(40);
    const two = '22.73/22.73 50.00/22.73'; // 50-100 of 220 and 110-160 of 220
    let read = 0;
    const realStyle = win.getComputedStyle.bind(win);
    win.getComputedStyle = (el, ...rest) => { if (pieces.includes(el)) read++; return realStyle(el, ...rest); };
    let looks = 0;
    const sb = env.sb();
    const realLook = sb.checkForProgressBar.bind(sb);
    sb.checkForProgressBar = () => { looks++; return realLook(); };
    // The first time after the bar was laid out anew it is set up again.
    youtubeDraws();
    await wait(40);
    const first = env.overlay();
    t(n('the bar drawn again: precondition: two marks by the chapters'), !!first && at() === two, at());

    read = looks = moved = 0;
    youtubeDraws(bar);
    const stay = env.overlay() === first;
    await wait(40);
    t(n('the bar\'s own parts drawn again: the marks stay as they are, and nothing is looked at'), stay && env.overlay() === first &&
      looks === 0 && read === 0 && moved === 0 && own.get(bar).every((el, i) => bar.children[i] === el), `${stay} ${looks} ${read} ${moved}`);
    youtubeDraws();
    const gone = !env.overlay();
    await wait(40);
    t(n('the box around it drawn again: the marks are taken out, and go back as they are'), gone && env.overlay() === first && at() === two &&
      first.parentNode === box, `${gone} ${env.overlay() === first} ${at()}`);
    t(n('...with no chapter piece measured again'), read === 0, String(read));
    t(n('...one look at the bar, none for the marks put back'), looks === 1, String(looks));
    t(n('...and none of YouTube\'s own nodes moved'), moved === 0 && box.firstChild === bar, String(moved));

    // Something changed while they were out: drawn anew.
    env.state.duration = 1200;
    youtubeDraws();
    await wait(40);
    t(n('...another length meanwhile: placed by it'), env.overlay() !== first && at() === '11.36/22.73', at());
    // One category switched off and another on while the video has no length to draw by.
    env.state.duration = NaN;
    setting(win, 'sbMode_filler').pick('Off');
    setting(win, 'sbMode_intro').pick('Skip');
    const kept = at();
    env.state.duration = 1200;
    youtubeDraws();
    await wait(40);
    // The intro, 0-10 of 220.
    t(n('...another category shown meanwhile: its mark'), kept === '11.36/22.73' && at() === '0.00/4.55', `${kept} then ${at()}`);
    env.state.duration = 600;
    setting(win, 'sbMode_filler').pick('Show in seek bar');
    setting(win, 'sbMode_intro').pick('Off');
    pieces[1].style.width = '300px';
    Object.defineProperty(pieces[1], 'offsetWidth', { configurable: true, get: () => 300 });
    youtubeDraws();
    await wait(40);
    // The first chapter is 150 s now: the segment is the second one's, 110-310 of 420.
    t(n('...a chapter of another width meanwhile: placed by it'), at() === '26.19/47.62', at());
    // Its inline style written anew by YouTube, ours gone from it: the bar is set up again.
    const had = box.style.position;
    box.setAttribute('style', '');
    youtubeDraws();
    await wait(40);
    t(n('...the box\'s style written anew: made the marks\' box again'), had === 'relative' && box.style.position === 'relative' && at() === '26.19/47.62',
      `${had} ${box.style.cssText}`);
    // Another segment element, before the one followed until now.
    const other = doc.createElement('div');
    other.setAttribute('idomkey', 'segment');
    const rect = (top) => () => ({ top, left: 0, right: 0, bottom: top, width: 0, height: 0 });
    track.getBoundingClientRect = rect(20);
    other.getBoundingClientRect = rect(30);
    track.parentNode.insertBefore(other, track);
    youtubeDraws();
    await wait(40);
    t(n('...another track: followed'), sb.progressBar === other && env.overlay().style.top === '30px', env.overlay() && env.overlay().style.top);
    t(n('the bar drawn again: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // Taken out hidden: back hidden, and on a bar that is shown seen at once, not by the 0.2 s of their transition.
    const env = await boot({}, [seg('sponsor', 300, 360)], { bar: BAR_MULTI });
    const renderer = env.doc.querySelector('ytlr-multi-markers-player-bar-renderer');
    const o = env.overlay();
    renderer.classList.add('zylon-hidden');
    await env.playTo(10);
    await wait(600);
    await env.playTo(11);
    const hidden = o.style.opacity;
    o.remove();
    await wait(40);
    t(n('taken out hidden: back hidden'), hidden === '0' && env.overlay() === o && o.style.opacity === '0',
      `${hidden} ${env.overlay() === o} ${o.style.opacity}`);
    const laidOut = [];
    Object.defineProperty(env.doc.querySelector('[idomkey="progress-bar"]'), 'offsetWidth', {
      configurable: true, get: () => { laidOut.push(o.isConnected ? env.win.getComputedStyle(o).opacity || '1' : 'out'); return 1200; }
    });
    renderer.classList.remove('zylon-hidden');
    o.remove();
    await wait(40);
    t(n('...back on a shown bar: laid out as seen, as new marks are'), env.overlay() === o &&
      laidOut.join() === '1' && o.style.opacity === '1', `${env.overlay() === o} ${laidOut.join()} ${o.style.opacity}`);
  }
  // Marks drawn before the bar was laid out (by inline widths, or on the plain
  // line) and taken out: placed by the pieces' width once laid out.
  for (const [width, drawn] of [['100px', '25.00/25.00 50.00/25.00'], ['calc(100px)', '25.00/50.00']]) {
    const env = await boot({ sbMode_filler: 'seek_bar' }, [seg('filler', 150, 450)], {
      holdMeasure: true,
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer><div idomkey="progress-bar">' +
        `<div idomkey="chapter-0" style="width: ${width}"></div><div idomkey="chapter-1" style="width: ${width}"></div>` +
        '<div idomkey="segment"></div></div></ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = () => env.marks().map((m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`).join(' ');
    env.overlay().remove();
    await wait(40);
    const before = at();
    const [a, b] = env.doc.querySelectorAll('[idomkey^="chapter-"]');
    Object.defineProperty(a, 'offsetWidth', { configurable: true, get: () => 300 });
    Object.defineProperty(b, 'offsetWidth', { configurable: true, get: () => 200 });
    env.overlay().remove();
    await wait(40);
    // The first chapter is 360 s now: 125-300 and 300-375 of 500.
    t(n(`taken out before the bar was laid out (${width}): placed by the measured widths, not put back`), before === drawn &&
      at() === '25.00/35.00 60.00/15.00', `${before} then ${at()}`);
  }
  {
    // The track moved into another bar, the old one still there: the marks go beside the new one.
    const env = await boot({}, [seg('sponsor', 60, 120)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><div idomkey="slider"></div></ytlr-progress-bar><div class="other"></div></div>'
    });
    const other = env.doc.querySelector('.other');
    const had = env.overlay().parentNode.className;
    other.appendChild(env.doc.createElement('ytlr-progress-bar')).appendChild(env.doc.querySelector('[idomkey="slider"]'));
    env.overlay().remove();
    await wait(40);
    t(n('taken out as the track moved into another bar: beside that one'), had === 'bar-host' && env.overlay().parentNode === other,
      `${had} then ${env.overlay() && env.overlay().parentNode.className}`);
  }
  {
    // A bar of neither known element is followed with no observer on it: put back at the next play.
    const env = await boot({}, [seg('sponsor', 60, 120)], { bar: '<div class="bar-host"><div class="afTAdb"></div></div>' });
    const o = env.overlay();
    o.remove();
    await wait(40);
    const gone = !env.overlay();
    env.win.dispatchEvent(new env.win.CustomEvent('yt-player-state-change', { detail: { state: 1 } }));
    t(n('taken out of a bar with no observer: put back at the next play'), gone && env.overlay() === o && env.errors.length === 0,
      env.errors.join(' | '));
    const bar = env.doc.querySelector('.afTAdb');
    const seen = [];
    for (const how of ['add', 'remove']) {
      bar.classList[how]('zylon-hidden');
      env.win.dispatchEvent(new env.win.Event('resize'));
      seen.push(o.style.opacity);
    }
    t(n('...hidden by the class on itself, where no rule of ours hides the marks: they are too, and are back with it'), seen.join() === '0,1', seen.join());
  }

  {
    // Drawn again between the video's new length and its 'durationchange': the segment is cut at the end of the
    // old one until that comes, and not after it.
    const env = await boot({}, [seg('sponsor', 300, 360)], { duration: 330, bar: BAR_NOW });
    const at = () => env.marks().map((m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`).join(' ');
    env.state.duration = 600;
    env.overlay().remove();
    await wait(40);
    const early = at();
    await env.setDuration(600);
    const told = at();
    env.overlay().remove();
    await wait(40);
    t(n('taken out as the length changed: with \'durationchange\' the segment has its own end, and keeps it'),
      early === (modern ? '50.00/5.00' : '50.00/4.95') && told === '50.00/10.00' && at() === told, `${early} then ${told} then ${at()}`);
  }

  // ---- The older bar layout ----
  {
    const env = await boot({}, [seg('sponsor', 60, 120)], { bar: BAR_OLD });
    const pb = env.doc.querySelector('ytlr-progress-bar');
    const o = env.overlay();
    t(n('older layout: the overlay beside ytlr-progress-bar'), !!o && o.previousSibling === pb &&
      env.marks().length === 1 && near(parseFloat(env.marks()[0].style.left), 10), o ? o.outerHTML.slice(0, 120) : 'none');
  }

  // ---- The list of the parts in the settings ----
  {
    const env = await boot({ sbMode_intro: 'disable', sbMode_highlight: 'ask' }, [
      seg('selfpromo', 3725, 3760),
      seg('sponsor', 30, 60),
      seg('intro', 200, 210),
      seg('poi_highlight', 400, 400, 'poi'),
      seg('sponsor', 0, 0, 'full'),
      seg('sponsor', 500, 510, 'mute')
    ], { duration: 4000 });
    t(n('the settings say how many parts are marked'), setting(env.win, '@segments').value === '4', setting(env.win, '@segments').value);
    const r = env.rows();
    t(n('one row per segment, in time order, no full-video label, no mute segment while muting is off'),
      r.map((x) => x.name).join() === 'Sponsor,Intro,Highlight,Self-promotion', JSON.stringify(r));
    t(n('a row gives the segment\'s times'), r[0] && r[0].time === '0:30 to 1:00', r[0] && r[0].time);
    t(n('...past an hour with the hours'), r[3] && r[3].time === '1:02:05 to 1:02:40', r[3] && r[3].time);
    t(n('...the highlight a single time'), r[2] && r[2].time === '6:40', r[2] && r[2].time);
    t(n('...and a dot in the category\'s colour'), r[0] && r[0].color === rgb('#00d400') &&
      r[3] && r[3].color === rgb('#ffff00'), JSON.stringify(r.map((x) => x.color)));
    await env.toggle('enableMutedSegments');
    t(n('muting switched on: the mute segment is listed'), env.rows().length === 5 &&
      env.rows()[3].name === 'Sponsor' && env.rows()[3].time === '8:20 to 8:30', JSON.stringify(env.rows()));
    await env.pickColor('sbMode_sponsor', '#e5383b');
    t(n('a colour picked in the settings: the list\'s dots follow'), env.rows()[0].color === rgb('#e5383b'), env.rows()[0].color);
    t(n('list: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- The full-video badge and the time with skips removed ----
  {
    const env = await boot({ sbFullVideoLabel: true, sbShowTimeWithSkips: true, sbMode_intro: 'disable' }, [
      seg('selfpromo', 0, 0, 'full'),
      seg('sponsor', 30, 60),
      seg('selfpromo', 50, 90), // overlaps the sponsor read
      seg('preview', 300, 320), // Show in Seek Bar counts too
      seg('intro', 400, 460) // switched off: plays
    ]);
    const css = env.labelsCss();
    t(n('a self-promo video: the badge before the title says so'), /title-text"\]::before\{content:"Self Promo";background-color:#ffff00;color:#000;\}/.test(css), css);
    t(n('the duration gets the time with skips removed, overlaps counted once'),
      /\[idomkey="duration"\]::after\{content:"\(8:40\)";\}/.test(css), css);
    t(n('the full-video label has no mark on the bar'), env.marks().length === 3, String(env.marks().length));
    await env.openPanel();
    await env.toggle('sbFullVideoLabel');
    t(n('the badge switched off in the settings: gone at once'), !/::before/.test(env.labelsCss()) &&
      /\(8:40\)/.test(env.labelsCss()), env.labelsCss());
    await env.cycle('sbMode_preview', true); // Show in seek bar -> Ask first
    t(n('...the time follows a category\'s setting'), /\(8:40\)/.test(env.labelsCss()), env.labelsCss());
    await env.cycle('sbMode_preview', true); // Ask first -> Skip
    await env.cycle('sbMode_preview', true); // Skip -> Off
    t(n('...a category switched off plays, and is not taken off'), /\(9:00\)/.test(env.labelsCss()), env.labelsCss());
  }
  {
    // Ignore Segments Shorter Than 5 s: the 3 s one plays, only the 20 s one comes off.
    const env = await boot({ sbShowTimeWithSkips: true, sbMinSegmentLength: '5' }, [seg('sponsor', 30, 33), seg('selfpromo', 100, 120)]);
    t(n('the time with skips removed leaves in a segment too short to skip'), /\(9:40\)/.test(env.labelsCss()), env.labelsCss());
    t(n('...and that segment keeps its mark on the bar'), env.marks().length === 2, String(env.marks().length));
  }
  {
    // At the boundary, one segment each (on 600 s, 5 s and 4.9 s off would both
    // round to 9:55): 3.2 to 8.2 is 5 s and comes off the time.
    const env = await boot({ sbShowTimeWithSkips: true, sbMinSegmentLength: '5' }, [seg('sponsor', 3.2, 8.2)]);
    t(n('the time with skips removed: a segment of exactly the minimum, in fractions, comes off'), /\(9:55\)/.test(env.labelsCss()), env.labelsCss());
  }
  {
    // 13.2 to 18.1 is a tenth shorter: nothing comes off, so no time is shown.
    // The full-video badge shows that the labels were drawn.
    const env = await boot({ sbShowTimeWithSkips: true, sbFullVideoLabel: true, sbMinSegmentLength: '5' },
      [seg('selfpromo', 0, 0, 'full'), seg('selfpromo', 13.2, 18.1)]);
    t(n('the time with skips removed: a segment a tenth under the minimum stays in'), !/\(\d+:\d\d\)/.test(env.labelsCss()), env.labelsCss());
    t(n('...precondition: the labels were drawn (the full-video badge shows)'), /content:"Self Promo"/.test(env.labelsCss()), env.labelsCss());
    t(n('...and the segment keeps its mark on the bar'), env.marks().length === 1, String(env.marks().length));
  }
  {
    // Never Skip on These Channels: nothing is skipped, so no time comes off.
    // The full-video badge shows that the labels were drawn.
    const listed = await boot({ sbShowTimeWithSkips: true, sbFullVideoLabel: true, sbWhitelistChannels: ['listed channel'] },
      [seg('selfpromo', 0, 0, 'full'), seg('sponsor', 30, 60)], { author: 'Listed Channel' });
    const other = await boot({ sbShowTimeWithSkips: true, sbFullVideoLabel: true, sbWhitelistChannels: ['Other Channel'] },
      [seg('selfpromo', 0, 0, 'full'), seg('sponsor', 30, 60)], { author: 'Listed Channel' });
    t(n('the time with skips removed: control: a channel not on the list gets it, beside the same badge'),
      /\(9:30\)/.test(other.labelsCss()) && /content:"Self Promo"/.test(other.labelsCss()), other.labelsCss());
    t(n('the time with skips removed: precondition: the listed video’s labels are drawn (its full-video badge)'),
      /content:"Self Promo"/.test(listed.labelsCss()), listed.labelsCss());
    t(n('the time with skips removed: a channel on Never Skip gets none'), !/\(\d+:\d\d\)/.test(listed.labelsCss()), listed.labelsCss());
  }
  {
    const env = await boot({ sbFullVideoLabel: true }, [seg('sponsor', 0, 0, 'full')]);
    t(n('only a full-video label: no overlay on the bar'), env.overlay() === null &&
      env.doc.querySelector('.bar-host').children.length === 1);
    t(n('...the badge is shown'), /content:"Sponsor"/.test(env.labelsCss()), env.labelsCss());
    await env.openPanel();
    t(n('...and nothing in the list'), env.rows().length === 0 && setting(env.win, '@segments').value === 'None');
  }

  // ---- Settings changed mid-video ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60), seg('selfpromo', 120, 150), seg('poi_highlight', 400, 400, 'poi')]);
    const lefts = () => env.marks().map((m) => Math.round(parseFloat(m.style.left))).join();
    t(n('mid-video: three marks to start with'), lefts() === '5,20,67', lefts());
    await env.openPanel();
    t(n('Sponsor set to Off in the settings'), await env.cycle('sbMode_sponsor', true) === 'Off');
    t(n('...its mark goes at once'), lefts() === '20,67', lefts());
    await env.playTo(10);
    await env.playTo(30.2);
    t(n('...and it is no longer skipped'), env.state.time === 30.2 && env.state.seeks.length === 0, env.state.seeks.join(','));
    t(n('Sponsor back to Skip'), await env.cycle('sbMode_sponsor') === 'Skip');
    t(n('...its mark is back'), lefts() === '5,20,67', lefts());
    await env.playTo(20);
    await env.playTo(30.5);
    t(n('...and it is skipped again'), env.state.time === 60, env.state.seeks.join(','));
    t(n('Sponsor set to Ask first'), await env.cycle('sbMode_sponsor') === 'Ask first');
    env.video.currentTime = 20;
    await wait(40);
    await env.playTo(30.5);
    t(n('...the segment is offered, not skipped'), env.state.time === 30.5 && !!env.doc.querySelector('.foxtended-sb-skip-button'),
      env.toasts());
    const before = env.overlay();
    await env.pickColor('sbMode_selfpromo', '#e5383b');
    const sp = env.marks()[1];
    t(n('a colour picked in the settings: the mark is redrawn in it'), !!sp && sp.style.backgroundColor === rgb('#e5383b') &&
      env.overlay() !== before, sp && sp.style.backgroundColor);
    t(n('Highlight set to Off'), await env.cycle('sbMode_highlight') === 'Off');
    t(n('...the highlight mark goes'), lefts() === '5,20' && !env.doc.querySelector('.previewbar.highlight'), lefts());
    t(n('settings mid-video: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    const env = await boot({}, [seg('sponsor', 30, 60), seg('sponsor', 200, 260, 'mute')]);
    t(n('a mute segment has no mark while muting is off'), env.marks().length === 1);
    await env.openPanel();
    await env.toggle('enableMutedSegments');
    const m = env.marks();
    t(n('muting switched on: its mark appears'), m.length === 2 && near(parseFloat(m[1].style.left), 200 / 6) &&
      near(parseFloat(m[1].style.width), 10), m.map((x) => x.style.cssText).join(' | '));
    await env.playTo(100);
    await env.playTo(210);
    t(n('...and it mutes'), env.state.muted === true && env.state.time === 210);
    await env.cycle('sbMode_sponsor', true); // Skip -> Off
    t(n('every segment\'s category switched off: the bar is left clean'), env.overlay() === null &&
      env.doc.querySelector('.bar-host').children.length === 1);
  }

  // ---- The duration: early and short, then the real one ----
  {
    const env = await boot({}, [seg('sponsor', 50, 150)], { duration: 100 });
    const m0 = env.marks()[0];
    // On webOS 3 an end at the very end is pulled 0.3 s in (the TV's seek to
    // the end never fires 'ended').
    const cut = modern ? 50 : 49.7;
    t(n('a segment past the end is drawn up to the end'), !!m0 && near(parseFloat(m0.style.left), 50) &&
      near(parseFloat(m0.style.width), cut), m0 && m0.style.cssText);
    await env.setDuration(600);
    const m1 = env.marks()[0];
    t(n('the real duration: the mark is redrawn to the segment\'s own end'), !!m1 &&
      near(parseFloat(m1.style.left), 50 / 6) && near(parseFloat(m1.style.width), 100 / 6), m1 && m1.style.cssText);
    await env.playTo(40);
    await env.playTo(50.2);
    t(n('...and the skip goes to that end, not the early one'), env.state.time === 150, env.state.seeks.join(','));
  }

  // ---- The bar rebuilt by YouTube ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60), seg('intro', 300, 330)]);
    const host = env.doc.querySelector('.bar-host');
    const first = env.overlay();
    // The host re-rendered: the renderer and the overlay beside it replaced.
    host.innerHTML = BAR_MULTI.replace(/^<div class="bar-host">|<\/div>$/g, '');
    await wait(100);
    const renderer = env.doc.querySelector('ytlr-multi-markers-player-bar-renderer');
    const o = env.overlay();
    t(n('the bar re-rendered: the overlay is drawn again beside the new one'), !!o && o !== first &&
      o.previousSibling === renderer && env.marks().length === 2, o ? 'prev ' + (o.previousSibling && o.previousSibling.nodeName) : 'none');
    o.parentNode.removeChild(o);
    await wait(100);
    t(n('the overlay alone removed: put back'), !!env.overlay() && env.overlay().parentNode === host &&
      env.doc.querySelectorAll('#previewbar').length === 1 && env.marks().length === 2);
    t(n('re-render: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    const env = await boot({}, [seg('sponsor', 30, 60)], { bar: '' });
    t(n('no bar yet: nothing drawn'), env.overlay() === null);
    env.doc.querySelector('ytlr-app').insertAdjacentHTML('beforeend', BAR_MULTI);
    await wait(100);
    t(n('the bar mounting later: the overlay is drawn on it'), !!env.overlay() && env.marks().length === 1 &&
      env.overlay().previousSibling === env.doc.querySelector('ytlr-multi-markers-player-bar-renderer'));
  }
  {
    const env = await boot({}, [seg('sponsor', 30, 60)], { bar: '', fastPoll: true });
    await wait(100);
    // Outside ytlr-app, where the observer does not look: the poll finds it.
    env.doc.body.insertAdjacentHTML('beforeend', BAR_OLD);
    await wait(300);
    t(n('a bar the observer cannot see: the poll still finds it'), !!env.overlay() && env.marks().length === 1);
  }

  // ---- A chaptered bar: the marks follow the chapters, not a plain line ----
  {
    // One piece per chapter with a margin after it, beside the tracked segment
    // element. Two 100 px chapters with a 10 px gap: 210 px of bar, chapter 1
    // from 110 px; 0-300 s, then 300-600 s.
    const piece = (i, mr) => `<div idomkey="chapter-${i}" style="width: 100px; margin-right: ${mr}px"></div>`;
    const BAR_CHAPTERS = '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
      `<div idomkey="progress-bar">${piece(0, 10)}${piece(1, 0)}<div idomkey="segment"></div></div>` +
      '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>';
    const env = await boot({ sbMode_highlight: 'manual_skip' },
      [seg('sponsor', 150, 450), seg('selfpromo', 60, 120), seg('poi_highlight', 300, 300, 'poi')], { bar: BAR_CHAPTERS });
    const pct = (px) => (px / 210) * 100;
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width || '0').toFixed(2)}`;
    const marks = env.marks();
    const plain = marks.filter((m) => !m.classList.contains('highlight'));
    const sponsor = plain.filter((m) => m.style.backgroundColor === rgb('#00d400'));
    t(n('chapters: a segment across the gap is one mark per chapter, each in its chapter'),
      sponsor.length === 2 && near(parseFloat(sponsor[0].style.left), pct(50)) && near(parseFloat(sponsor[0].style.width), pct(50)) &&
      near(parseFloat(sponsor[1].style.left), pct(110)) && near(parseFloat(sponsor[1].style.width), pct(50)),
      marks.map(at).join(' '));
    const other = plain.filter((m) => m.style.backgroundColor !== rgb('#00d400'));
    t(n('chapters: a segment inside the first chapter keeps to its pixels'),
      other.length === 1 && near(parseFloat(other[0].style.left), pct(20)) && near(parseFloat(other[0].style.width), pct(20)),
      marks.map(at).join(' '));
    const hl = marks.filter((m) => m.classList.contains('highlight'));
    t(n('chapters: a highlight at a chapter\'s start sits at that chapter, past the gap'),
      hl.length === 1 && near(parseFloat(hl[0].style.left), pct(110)), marks.map(at).join(' '));
    t(n('chapters: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // The chapter pieces drawn after the marks: drawn again over them.
    const env = await boot({}, [seg('sponsor', 150, 450)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="segment"></div></div></ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    t(n('late chapters: precondition: without chapters, the plain line'),
      env.marks().length === 1 && near(parseFloat(env.marks()[0].style.left), 25) && near(parseFloat(env.marks()[0].style.width), 50),
      env.marks().map(at).join(' '));
    const track = env.doc.querySelector('ytlr-multi-markers-player-bar-renderer [idomkey="progress-bar"]');
    track.insertAdjacentHTML('afterbegin',
      '<div idomkey="chapter-0" style="width: 100px; margin-right: 10px"></div><div idomkey="chapter-1" style="width: 100px"></div>');
    await wait(600);
    // Drawn again by the chapter observer or the bar's own check of the
    // insert, else at the overlay's sync (at most every 500 ms): any of them.
    await env.playTo(10);
    const marks = env.marks();
    t(n('late chapters: the marks are drawn again by the chapters'),
      marks.length === 2 && near(parseFloat(marks[0].style.left), (50 / 210) * 100) && near(parseFloat(marks[1].style.left), (110 / 210) * 100),
      marks.map(at).join(' '));
    // The gap grows, the widths stay: drawn again with the new gap.
    const first = track.querySelector('[idomkey="chapter-0"]');
    first.style.marginRight = '20px';
    await wait(600);
    await env.playTo(20);
    t(n('late chapters: a wider inline gap moves the marks'),
      env.marks().length === 2 && near(parseFloat(env.marks()[1].style.left), (120 / 220) * 100), env.marks().map(at).join(' '));
    // A class whose CSS sets the gap, as YouTube's own.
    const style = env.doc.createElement('style');
    style.textContent = '.wide-gap { margin-right: 30px !important; }';
    env.doc.head.appendChild(style);
    first.className = 'wide-gap';
    await wait(600);
    await env.playTo(30);
    t(n('late chapters: a gap changed by a class moves the marks'),
      env.marks().length === 2 && near(parseFloat(env.marks()[1].style.left), (130 / 230) * 100), env.marks().map(at).join(' '));
  }
  {
    // Chapter pieces with no width to read yet (a hidden bar, a calc() width):
    // the plain line, and drawn again by the chapters once they have one.
    const env = await boot({}, [seg('sponsor', 150, 450)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: calc(100px); margin-right: 10px"></div>' +
        '<div idomkey="chapter-1" style="width: calc(100px)"></div><div idomkey="segment"></div></div>' +
        '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    t(n('unmeasured chapters: precondition: the plain line'),
      env.marks().length === 1 && near(parseFloat(env.marks()[0].style.left), 25) && near(parseFloat(env.marks()[0].style.width), 50),
      env.marks().map(at).join(' '));
    // Still no width: a sync leaves the overlay as it is (no rebuild on every sync).
    const before = env.doc.getElementById('previewbar');
    await wait(600);
    await env.playTo(5);
    t(n('unmeasured chapters: no width yet, the overlay is not rebuilt'),
      !!before && env.doc.getElementById('previewbar') === before && env.marks().length === 1, env.marks().map(at).join(' '));
    // The measure poll is held, so only the position sync may draw the marks
    // again here: a timer id in place keeps it from starting.
    env.win.clearInterval(env.sb()._measureTimer);
    env.sb()._measureTimer = -1;
    for (const el of env.doc.querySelectorAll('[idomkey^="chapter-"]')) {
      Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => 100 });
    }
    await wait(600);
    await env.playTo(10); // the overlay's own sync, at most every 500 ms
    const marks = env.marks();
    t(n('unmeasured chapters: once measurable, drawn again by the chapters'),
      marks.length === 2 && near(parseFloat(marks[0].style.left), (50 / 210) * 100) && near(parseFloat(marks[0].style.width), (50 / 210) * 100) &&
      near(parseFloat(marks[1].style.left), (110 / 210) * 100) && near(parseFloat(marks[1].style.width), (50 / 210) * 100),
      marks.map(at).join(' '));
    // Measured now: the next sync keeps the overlay (the wait is over).
    const drawn = env.doc.getElementById('previewbar');
    await wait(600);
    await env.playTo(15);
    t(n('unmeasured chapters: after the redraw, a sync keeps the overlay'),
      !!drawn && env.doc.getElementById('previewbar') === drawn && env.marks().length === 2, env.marks().map(at).join(' '));
  }
  {
    // A hidden bar with inline pixel widths: placed by them. Once laid out, a
    // stylesheet makes the second piece 200 px: the first sync then places the
    // marks by what the pieces measure.
    const env = await boot({}, [seg('sponsor', 150, 450)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 100px; margin-right: 10px"></div>' +
        '<div idomkey="chapter-1" style="width: 100px"></div><div idomkey="segment"></div></div>' +
        '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    t(n('hidden inline widths: precondition: placed by the inline widths'),
      env.marks().length === 2 && near(parseFloat(env.marks()[0].style.left), (50 / 210) * 100) &&
      near(parseFloat(env.marks()[1].style.left), (110 / 210) * 100) && !env.sb()._chapterUnmeasured,
      env.marks().map(at).join(' '));
    const [a, b] = env.doc.querySelectorAll('[idomkey^="chapter-"]');
    Object.defineProperty(a, 'offsetWidth', { configurable: true, get: () => 100 });
    Object.defineProperty(b, 'offsetWidth', { configurable: true, get: () => 200 });
    await wait(600);
    await env.playTo(10); // the overlay's own sync, at most every 500 ms
    const marks = env.marks();
    // Chapter 0 spans 0-200 s (100 of 300 px), chapter 1 200-600 s.
    t(n('hidden inline widths: the first laid-out sync places them by the measured widths'),
      marks.length === 2 && near(parseFloat(marks[0].style.left), (75 / 310) * 100) && near(parseFloat(marks[0].style.width), (25 / 310) * 100) &&
      near(parseFloat(marks[1].style.left), (110 / 310) * 100) && near(parseFloat(marks[1].style.width), (125 / 310) * 100),
      marks.map(at).join(' '));
    const drawn = env.doc.getElementById('previewbar');
    await wait(600);
    await env.playTo(15);
    t(n('hidden inline widths: after the redraw, a sync keeps the overlay'),
      !!drawn && env.doc.getElementById('previewbar') === drawn && env.marks().length === 2, env.marks().map(at).join(' '));
  }
  {
    // Shown on the seek bar only (no skip, so no time listener), the bar made
    // visible by a parent: with no sync, the marks still follow the chapters
    // once the pieces have a width. The look is run by hand (holdMeasure).
    const env = await boot({ sbMode_sponsor: 'seek_bar' }, [seg('sponsor', 150, 450)], {
      holdMeasure: true,
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: calc(100px); margin-right: 10px"></div>' +
        '<div idomkey="chapter-1" style="width: calc(100px)"></div><div idomkey="segment"></div></div>' +
        '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    t(n('no sync: precondition: hidden, the plain line, and a look scheduled'),
      env.marks().length === 1 && env.measuring(), env.marks().map(at).join(' '));
    env.measureTick();
    t(n('no sync: a look with no width yet draws nothing new'), env.marks().length === 1 && env.measuring(), env.marks().map(at).join(' '));
    for (const el of env.doc.querySelectorAll('[idomkey^="chapter-"]')) {
      Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => 100 });
    }
    env.measureTick();
    const marks = env.marks();
    t(n('no sync: once the pieces have a width, the marks follow the chapters'),
      marks.length === 2 && near(parseFloat(marks[0].style.left), (50 / 210) * 100) && near(parseFloat(marks[1].style.left), (110 / 210) * 100),
      marks.map(at).join(' '));
    env.measureTick();
    t(n('no sync: and the look stops'), !env.measuring() && !env.sb()._measureTimer);
  }
  {
    // A hidden bar, one piece sized inline, one by a stylesheet: not drawn by
    // the inline one alone, but by both once laid out, with no sync.
    const env = await boot({ sbMode_sponsor: 'seek_bar' }, [seg('sponsor', 150, 450)], {
      holdMeasure: true,
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 100px; margin-right: 10px"></div>' +
        '<div idomkey="chapter-1"></div><div idomkey="segment"></div></div>' +
        '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    t(n('stylesheet width: precondition: hidden, the plain line, and a look scheduled'),
      env.marks().length === 1 && near(parseFloat(env.marks()[0].style.left), 25) && env.measuring(), env.marks().map(at).join(' '));
    for (const el of env.doc.querySelectorAll('[idomkey^="chapter-"]')) {
      Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => 100 });
    }
    env.measureTick();
    const marks = env.marks();
    t(n('stylesheet width: once laid out, the marks follow both pieces'),
      marks.length === 2 && near(parseFloat(marks[0].style.left), (50 / 210) * 100) && near(parseFloat(marks[1].style.left), (110 / 210) * 100),
      marks.map(at).join(' '));
  }
  {
    // A relative width on a hidden bar is not a pixel width: one piece in
    // pixels and one in percent wait for the layout, then follow it.
    const env = await boot({}, [seg('sponsor', 150, 450)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 100px; margin-right: 10px"></div>' +
        '<div idomkey="chapter-1" style="width: 50%"></div><div idomkey="segment"></div></div>' +
        '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    t(n('relative chapter width: while hidden, the plain line'),
      env.marks().length === 1 && near(parseFloat(env.marks()[0].style.left), 25) && near(parseFloat(env.marks()[0].style.width), 50),
      env.marks().map(at).join(' '));
    const [first, second] = env.doc.querySelectorAll('[idomkey^="chapter-"]');
    Object.defineProperty(first, 'offsetWidth', { configurable: true, get: () => 100 });
    Object.defineProperty(second, 'offsetWidth', { configurable: true, get: () => 200 });
    await wait(600);
    await env.playTo(10);
    // 310 px in all: 0-200 s in 0-100 px, then a 10 px gap, 200-600 s in 110-310 px.
    const pct = (px) => (px / 310) * 100;
    const marks = env.marks();
    t(n('relative chapter width: once laid out, the marks follow the measured pieces'),
      marks.length === 2 && near(parseFloat(marks[0].style.left), pct(75)) && near(parseFloat(marks[0].style.width), pct(25)) &&
      near(parseFloat(marks[1].style.left), pct(110)) && near(parseFloat(marks[1].style.width), pct(125)),
      marks.map(at).join(' '));
  }
  {
    // A piece at 0% on a bar that is laid out (a chapter too short to draw): it
    // is 0 px, not waiting for a width.
    const env = await boot({}, [seg('sponsor', 150, 450)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 100px; margin-right: 10px"></div>' +
        '<div idomkey="chapter-1" style="width: 0%"></div>' +
        '<div idomkey="chapter-2" style="width: 100px"></div><div idomkey="segment"></div></div>' +
        '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    t(n('0% piece: precondition: hidden, the plain line'), env.marks().length === 1, env.marks().map(at).join(' '));
    const [a, b, c] = env.doc.querySelectorAll('[idomkey^="chapter-"]');
    Object.defineProperty(a, 'offsetWidth', { configurable: true, get: () => 100 });
    Object.defineProperty(b, 'offsetWidth', { configurable: true, get: () => 0 });
    Object.defineProperty(c, 'offsetWidth', { configurable: true, get: () => 100 });
    await wait(600);
    await env.playTo(10);
    // 210 px: 0-300 s in 0-100 px, the 0 px piece, 300-600 s in 110-210 px.
    const pct = (px) => (px / 210) * 100;
    const marks = env.marks();
    t(n('0% piece: laid out, the marks follow the other pieces, with no page error'),
      env.errors.length === 0 && marks.length === 2 && near(parseFloat(marks[0].style.left), pct(50)) &&
      near(parseFloat(marks[0].style.width), pct(50)) && near(parseFloat(marks[1].style.left), pct(110)) &&
      near(parseFloat(marks[1].style.width), pct(50)),
      env.errors.join(' | ') + ' ' + marks.map(at).join(' '));
  }
  {
    // The renderer tracked as the bar: the pieces deeper inside are found.
    const env = await boot({}, [seg('sponsor', 150, 450)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer><div class="row">' +
        '<div idomkey="chapter-0" style="width: 100px; margin-right: 10px"></div><div idomkey="chapter-1" style="width: 100px"></div>' +
        '</div></ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    const marks = env.marks();
    t(n('renderer as the bar: precondition: it is the tracked element'),
      !!env.sb().progressBar && env.sb().progressBar.tagName === 'YTLR-MULTI-MARKERS-PLAYER-BAR-RENDERER',
      env.sb().progressBar && env.sb().progressBar.tagName);
    t(n('renderer as the bar: its chapter pieces place the marks'),
      marks.length === 2 && near(parseFloat(marks[1].style.left), (110 / 210) * 100), marks.map(at).join(' '));
  }
  {
    // The renderer is the bar (seek bar only): YouTube replaces the chapter row
    // with an equal one, and the new row's later gap moves the marks.
    const env = await boot({ sbMode_sponsor: 'seek_bar' }, [seg('sponsor', 150, 450)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer><div class="row">' +
        '<div idomkey="chapter-0" style="width: 100px; margin-right: 10px"></div><div idomkey="chapter-1" style="width: 100px"></div>' +
        '</div></ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    const renderer = env.doc.querySelector('ytlr-multi-markers-player-bar-renderer');
    t(n('renderer row replaced: precondition: the renderer is the bar, drawn by the chapters'),
      env.sb().progressBar === renderer && env.marks().length === 2 && near(parseFloat(env.marks()[1].style.left), (110 / 210) * 100),
      env.marks().map(at).join(' '));
    const row = env.doc.querySelector('.row');
    const fresh = row.cloneNode(true);
    row.parentNode.replaceChild(fresh, row);
    // The bar's check of the replace (on an animation frame) over before the
    // gap changes: only an observer on the new row's piece can move the marks.
    await wait(150);
    t(n('renderer row replaced: the same pieces, the marks unchanged'),
      env.sb().progressBar === renderer && !row.isConnected && env.marks().length === 2 &&
      near(parseFloat(env.marks()[1].style.left), (110 / 210) * 100), env.marks().map(at).join(' '));
    fresh.querySelector('[idomkey="chapter-0"]').style.marginRight = '30px';
    await wait(300);
    t(n('renderer row replaced: the new row is watched, its new gap moves the marks'),
      env.marks().length === 2 && near(parseFloat(env.marks()[1].style.left), (130 / 230) * 100), env.marks().map(at).join(' '));
  }
  {
    // The same with no chapter-0 among the pieces (keyed from 1): still found.
    const env = await boot({}, [seg('sponsor', 150, 450)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer><div class="row">' +
        '<div idomkey="chapter-1" style="width: 100px; margin-right: 10px"></div><div idomkey="chapter-2" style="width: 100px"></div>' +
        '</div></ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    const marks = env.marks();
    t(n('renderer as the bar, no chapter-0: its pieces place the marks'),
      marks.length === 2 && near(parseFloat(marks[1].style.left), (110 / 210) * 100), marks.map(at).join(' '));
  }
  {
    // Laid out, with negative margins that take the whole length back: the
    // plain line at once, and no look for a width.
    const env = await boot({}, [seg('sponsor', 150, 450)], {
      holdMeasure: true,
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 100px; margin-right: -100px"></div>' +
        '<div idomkey="chapter-1" style="width: 100px; margin-left: -100px"></div><div idomkey="segment"></div></div>' +
        '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    for (const el of env.doc.querySelectorAll('[idomkey^="chapter-"]')) {
      Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => 100 });
    }
    env.sb().lastOverlayHash = null;
    env.sb().drawOverlay();
    await wait(600);
    await env.playTo(5);
    t(n('zero extent: laid out, the plain line'), env.marks().length === 1 && near(parseFloat(env.marks()[0].style.left), 25),
      env.marks().map((m) => m.style.left).join());
    // The look set while hidden ends at its next step: nothing to wait for.
    env.measureTick();
    t(n('zero extent: the look for a width ends, no page error'), !env.measuring() && !env.sb()._chapterUnmeasured && env.errors.length === 0,
      env.errors.join(' | '));
  }

  {
    // A hidden bar with a relative margin: not read as pixels (a hidden
    // subtree gives "1%" back as it is), so the plain line until laid out.
    const env = await boot({ sbMode_sponsor: 'seek_bar' }, [seg('sponsor', 150, 450)], {
      holdMeasure: true,
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 100px; margin-right: 5%"></div>' +
        '<div idomkey="chapter-1" style="width: 100px"></div><div idomkey="segment"></div></div>' +
        '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    t(n('relative margin: hidden, the plain line and a look scheduled'),
      env.marks().length === 1 && near(parseFloat(env.marks()[0].style.left), 25) && env.measuring(), env.marks().map(at).join(' '));
    // Laid out: the piece's margin as computed then (10 px in this layout).
    const [a, b] = env.doc.querySelectorAll('[idomkey^="chapter-"]');
    Object.defineProperty(a, 'offsetWidth', { configurable: true, get: () => 100 });
    Object.defineProperty(b, 'offsetWidth', { configurable: true, get: () => 100 });
    const realStyle = env.win.getComputedStyle.bind(env.win);
    env.win.getComputedStyle = (el, ...rest) => {
      const cs = realStyle(el, ...rest);
      return el === a ? { marginLeft: '0px', marginRight: '10px', getPropertyValue: (p) => cs.getPropertyValue(p) } : cs;
    };
    env.measureTick();
    const marks = env.marks();
    t(n('relative margin: once laid out, the marks follow the chapters'),
      marks.length === 2 && near(parseFloat(marks[1].style.left), (110 / 210) * 100), marks.map(at).join(' '));
  }
  {
    // The look for a width also ends at a draw with no marks (segments gone).
    const env = await boot({ sbMode_sponsor: 'seek_bar' }, [seg('sponsor', 150, 450)], {
      holdMeasure: true,
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: calc(100px); margin-right: 10px"></div>' +
        '<div idomkey="chapter-1" style="width: calc(100px)"></div><div idomkey="segment"></div></div>' +
        '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    t(n('look ends: precondition: a look scheduled'), env.measuring());
    env.sb().segments = [];
    env.sb().drawOverlay();
    env.measureTick();
    t(n('look ends: a draw with no segments stops it'), !env.measuring() && !env.sb()._measureTimer);
  }
  {
    // Chapter pieces changed while the duration is not known: the marks
    // wait for it, and the overlay still follows the bar meanwhile.
    const env = await boot({}, [seg('sponsor', 150, 450)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 100px; margin-right: 10px"></div>' +
        '<div idomkey="chapter-1" style="width: 100px"></div><div idomkey="segment"></div></div>' +
        '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    await wait(600);
    await env.playTo(5);
    const overlay = env.doc.getElementById('previewbar');
    const bar = env.sb().progressBar;
    t(n('no duration: precondition: an overlay on a tracked bar'), !!overlay && !!bar);
    env.state.duration = NaN;
    env.doc.querySelector('[idomkey="chapter-0"]').style.marginRight = '20px';
    Object.defineProperty(bar, 'offsetWidth', { configurable: true, get: () => 333 });
    await wait(600);
    await env.playTo(10);
    t(n('no duration: the overlay still takes the bar\'s width'),
      env.doc.getElementById('previewbar') === overlay && overlay.style.width === '333px', overlay.style.width);
  }
  {
    // Another chapter left out, the same two pieces in the DOM: the marks move.
    const host = '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
      '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 100px; margin-right: 10px"></div>' +
      '<div idomkey="chapter-1" style="width: 100px"></div><div idomkey="segment"></div></div>' +
      '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>';
    const env = await boot({}, [seg('sponsor', 300, 330)], { bar: host });
    const renderer = env.doc.querySelector('ytlr-multi-markers-player-bar-renderer');
    renderer.__instance = { props: { data: { chapters: [{ start: 0, width: 100 }, { start: 200, width: 100 }, { start: 400, width: 0 }] } } };
    await wait(600);
    await env.playTo(5);
    const pct = (px) => (px / 210) * 100;
    // 0-200 s in 0-100 px, 200-600 s in 110-210 px: 300 s at 110 + 100 * 100/400 = 135 px.
    t(n('drawn chapters: precondition: placed by the chapters drawn'),
      env.marks().length === 1 && near(parseFloat(env.marks()[0].style.left), pct(135)), env.marks().map((m) => m.style.left).join());
    renderer.__instance = { props: { data: { chapters: [{ start: 0, width: 100 }, { start: 200, width: 0 }, { start: 400, width: 100 }] } } };
    await wait(600);
    await env.playTo(10);
    // Now 0-400 s in 0-100 px: 300 s at 75 px.
    t(n('drawn chapters: another chapter left out, same pieces: the marks move'),
      env.marks().length === 1 && near(parseFloat(env.marks()[0].style.left), pct(75)), env.marks().map((m) => m.style.left).join());
  }
  {
    // Pieces in percent on a bar that grows: the marks follow at the next sync.
    const host = '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
      '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 50%; margin-right: 10px"></div>' +
      '<div idomkey="chapter-1" style="width: 50%"></div><div idomkey="segment"></div></div>' +
      '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>';
    const env = await boot({}, [seg('sponsor', 150, 450)], { bar: host });
    const [a, b] = env.doc.querySelectorAll('[idomkey^="chapter-"]');
    let piece = 100;
    Object.defineProperty(a, 'offsetWidth', { configurable: true, get: () => piece });
    Object.defineProperty(b, 'offsetWidth', { configurable: true, get: () => piece });
    const bar = env.sb().progressBar;
    Object.defineProperty(bar, 'offsetWidth', { configurable: true, get: () => piece * 2 + 10 });
    await wait(1300);
    await env.playTo(5);
    t(n('resized bar: precondition: marks by the pieces at 100 px'),
      env.marks().length === 2 && near(parseFloat(env.marks()[1].style.left), (110 / 210) * 100), env.marks().map((m) => m.style.left).join());
    piece = 200;
    await wait(600);
    await env.playTo(10);
    t(n('resized bar: the pieces at 200 px, the marks follow'),
      env.marks().length === 2 && near(parseFloat(env.marks()[1].style.left), (210 / 410) * 100), env.marks().map((m) => m.style.left).join());
    // Hidden by a parent, the bar and its pieces are at 0 px: not drawn again
    // then, nor when it is back at the same width.
    const drawn = env.doc.getElementById('previewbar');
    const width = piece;
    Object.defineProperty(bar, 'offsetWidth', { configurable: true, get: () => (piece ? piece * 2 + 10 : 0) });
    piece = 0;
    await wait(600);
    await env.playTo(15);
    t(n('resized bar: hidden (0 px), the marks are not drawn again'),
      env.doc.getElementById('previewbar') === drawn && env.marks().length === 2, env.marks().map((m) => m.style.left).join());
    piece = width;
    await wait(600);
    await env.playTo(20);
    t(n('resized bar: shown again at its width, still not drawn again'),
      env.doc.getElementById('previewbar') === drawn && env.marks().length === 2 &&
      near(parseFloat(env.marks()[1].style.left), (210 / 410) * 100), env.marks().map((m) => m.style.left).join());
  }
  {
    // A first piece YouTube keeps at 0 px: the first piece shown starts at 0,
    // so a segment at the start of the video has its mark.
    const env = await boot({}, [seg('sponsor', 5, 50)], {
      bar: '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
        '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 0px"></div>' +
        '<div idomkey="chapter-1" style="width: 100px; margin-right: 10px"></div>' +
        '<div idomkey="chapter-2" style="width: 100px"></div><div idomkey="segment"></div></div>' +
        '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>'
    });
    env.doc.querySelector('ytlr-multi-markers-player-bar-renderer').__instance =
      { props: { data: { chapters: [{ start: 0 }, { start: 10 }, { start: 200 }] } } };
    await wait(600);
    await env.playTo(1);
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    // 210 px: 0-200 s in 0-100 px, 200-600 s in 110-210 px.
    const pct = (px) => (px / 210) * 100;
    const marks = env.marks();
    t(n('a 0 px first piece: the first piece shown starts at 0, the mark covers 5-50 s'),
      marks.length === 1 && near(parseFloat(marks[0].style.left), pct(2.5)) && near(parseFloat(marks[0].style.width), pct(22.5)),
      marks.map(at).join(' '));
  }

  // ---- Chapter start times from the renderer ----
  {
    // The renderer's start times place the chapters, not the pieces' widths:
    // two 100 px pieces, a 10 px gap, the second chapter from 200 s of 600.
    const host = '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
      '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 100px; margin-right: 10px"></div>' +
      '<div idomkey="chapter-1" style="width: 100px"></div><div idomkey="segment"></div></div>' +
      '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>';
    const pct = (px) => (px / 210) * 100;
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    const env = await boot({}, [seg('sponsor', 150, 450)], { bar: host });
    env.doc.querySelector('ytlr-multi-markers-player-bar-renderer').__instance =
      { props: { data: { chapters: [{ start: 0 }, { start: 200 }] } } };
    await wait(600);
    await env.playTo(10);
    const marks = env.marks();
    t(n('start times: each chapter spans its own times'),
      marks.length === 2 && near(parseFloat(marks[0].style.left), pct(75)) && near(parseFloat(marks[0].style.width), pct(25)) &&
      near(parseFloat(marks[1].style.left), pct(110)) && near(parseFloat(marks[1].style.width), pct(62.5)),
      marks.map(at).join(' '));
    // The same number of chapters, other start times: drawn again by the new times.
    env.doc.querySelector('ytlr-multi-markers-player-bar-renderer').__instance =
      { props: { data: { chapters: [{ start: 0 }, { start: 300 }] } } };
    await wait(600);
    await env.playTo(15);
    t(n('start times: new times with the same count move the marks'),
      env.marks().length === 2 && near(parseFloat(env.marks()[0].style.left), pct(50)) && near(parseFloat(env.marks()[0].style.width), pct(50)),
      env.marks().map(at).join(' '));
    // Fewer pieces than chapters (a long video): which piece is which is not known.
    env.doc.querySelector('ytlr-multi-markers-player-bar-renderer').__instance =
      { props: { data: { chapters: [{ start: 0 }, { start: 200 }, { start: 400 }] } } };
    await wait(600);
    await env.playTo(20);
    t(n('start times: a bar with only some of the chapters gets the plain line'),
      env.marks().length === 1 && near(parseFloat(env.marks()[0].style.left), 25) && near(parseFloat(env.marks()[0].style.width), 50),
      env.marks().map(at).join(' '));
    // The bar leaves out a chapter too short to draw (width 0 in the data): the
    // pieces are the other chapters, and the first one starts at 0.
    env.doc.querySelector('ytlr-multi-markers-player-bar-renderer').__instance =
      { props: { data: { chapters: [{ start: 0, width: 0 }, { start: 10, width: 100 }, { start: 200, width: 100 }] } } };
    await wait(600);
    await env.playTo(25);
    const left = env.marks();
    t(n('start times: a chapter the bar leaves out is skipped, the others keep their pieces'),
      left.length === 2 && near(parseFloat(left[0].style.left), pct(75)) && near(parseFloat(left[0].style.width), pct(25)) &&
      near(parseFloat(left[1].style.left), pct(110)) && near(parseFloat(left[1].style.width), pct(62.5)),
      left.map(at).join(' '));
  }
  {
    // Seek bar only (no skip, no time listener): a changed gap moves the marks.
    const host = '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
      '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: 100px; margin-right: 10px"></div>' +
      '<div idomkey="chapter-1" style="width: 100px"></div><div idomkey="segment"></div></div>' +
      '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>';
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    const env = await boot({ sbMode_sponsor: 'seek_bar' }, [seg('sponsor', 150, 450)], { bar: host });
    t(n('seek bar only: precondition: drawn by the chapters'),
      env.marks().length === 2 && near(parseFloat(env.marks()[1].style.left), (110 / 210) * 100), env.marks().map(at).join(' '));
    env.doc.querySelector('[idomkey="chapter-0"]').style.marginRight = '20px';
    await wait(300);
    t(n('seek bar only: a wider gap moves the marks with no playback'),
      env.marks().length === 2 && near(parseFloat(env.marks()[1].style.left), (120 / 220) * 100), env.marks().map(at).join(' '));
    // YouTube replaces the pieces with equal ones: their later gap counts too.
    const old = env.doc.querySelector('[idomkey="chapter-0"]');
    const fresh = old.cloneNode(true);
    old.parentNode.replaceChild(fresh, old);
    // The bar's own check of the replace is over before the gap changes: only
    // the observer on the new piece can move the marks.
    await wait(150);
    fresh.style.marginRight = '30px';
    await wait(300);
    t(n('seek bar only: a replaced piece is watched, its new gap moves the marks'),
      env.marks().length === 2 && near(parseFloat(env.marks()[1].style.left), (130 / 230) * 100), env.marks().map(at).join(' '));
  }
  {
    // Pieces sized by percent: a resize changes their measured width and no
    // attribute, so only the resize itself can redraw the marks.
    const host = '<div class="bar-host"><ytlr-progress-bar><ytlr-multi-markers-player-bar-renderer>' +
      '<div idomkey="progress-bar"><div idomkey="chapter-0" style="width: calc(50% - 5px); margin-right: 10px"></div>' +
      '<div idomkey="chapter-1" style="width: calc(50% - 5px)"></div><div idomkey="segment"></div></div>' +
      '</ytlr-multi-markers-player-bar-renderer></ytlr-progress-bar></div>';
    const at = (m) => `${parseFloat(m.style.left).toFixed(2)}/${parseFloat(m.style.width).toFixed(2)}`;
    const env = await boot({}, [seg('sponsor', 150, 450)], { bar: host });
    const pieces = env.doc.querySelectorAll('[idomkey^="chapter-"]');
    const measure = (px) => {
      for (const p of pieces) Object.defineProperty(p, 'offsetWidth', { configurable: true, get: () => px });
    };
    measure(100);
    env.win.dispatchEvent(new env.win.Event('resize'));
    await wait(30);
    t(n('resize: precondition: placed by the measured width'),
      env.marks().length === 2 && near(parseFloat(env.marks()[1].style.left), (110 / 210) * 100), env.marks().map(at).join(' '));
    measure(200);
    env.win.dispatchEvent(new env.win.Event('resize'));
    await wait(30);
    t(n('resize: a wider bar moves the marks'),
      env.marks().length === 2 && near(parseFloat(env.marks()[1].style.left), (210 / 410) * 100), env.marks().map(at).join(' '));
  }

  // ---- Replay: the player chrome torn down at the end, rebuilt later ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)], { fastPoll: true });
    t(n('replay: drawn before the end'), !!env.overlay());
    env.playerState(0); // ENDED
    env.doc.querySelector('.bar-host').remove();
    await wait(50);
    env.playerState(1); // PLAYING again
    // Past the poll's tries: only an observer re-armed on PLAYING sees the new bar.
    const pollEnd = Date.now() + 5000;
    while (env.polls() > 0 && Date.now() < pollEnd) await wait(25);
    t(n('...the bar poll has run out'), env.polls() === 0, `${env.polls()} still running`);
    t(n('...nothing drawn while the bar is gone'), env.overlay() === null);
    env.doc.querySelector('ytlr-app').insertAdjacentHTML('beforeend', BAR_MULTI);
    await wait(100);
    t(n('...the rebuilt bar gets its marks again'), !!env.overlay() && env.marks().length === 1 &&
      env.overlay().parentNode === env.doc.querySelector('.bar-host'));
    t(n('replay: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
});
