/**
 * SponsorBlock's core, end to end in the bundle: segments from the (faked) API,
 * picked by the settings, and what playback does at each one (the skip, the
 * start chain, the manual skip, muting, the highlight, "skip to previous").
 *
 *   node bench/sponsorblock-skip-test.cjs <bundle> [legacy|modern]
 *
 * The <video> is a stand-in whose time the test moves: a 'timeupdate' after
 * each move, 'seeking'/'seeked' after each seek the bundle makes.
 */
const { createReporter, flavorFromArgs, wait, stepTime, setting, trustedKey, dispatchTrusted } = require('./harness.cjs');
const { VIDEO_ID, OTHER_ID, PRIMARY, FALLBACK, BAR_OLD, seg, bootSponsorBlock } = require('./sponsorblock-fixtures.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();

const { t, run } = createReporter();
stepTime();

// The bundle on a watch page with `segments` from the API (sponsorblock-fixtures.cjs).
const boot = (cfg, segments, opts = {}) => {
  if (opts.consoleErrors === undefined) opts.consoleErrors = false;
  return bootSponsorBlock(cfg, segments, opts);
};

/** Plays to each time in turn: '' when nothing jumped on the way, else where it did. */
async function through(env, times) {
  for (const at of times) {
    await env.playTo(at);
    if (env.state.time !== at) return `${at} -> ${env.state.time}`;
  }
  return '';
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  // ---- Auto skip ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    t(n('the handler fetched this video\'s segments'), env.sb() && env.sb().videoID === VIDEO_ID &&
      env.asked.length === 1 && env.asked[0].indexOf(PRIMARY) === 0, env.asked.join(' '));
    await env.playTo(10);
    t(n('before the segment nothing is skipped'), env.state.time === 10 && env.state.seeks.length === 0);
    await env.playTo(30.2);
    t(n('a sponsor segment is skipped to its end'), env.state.time === 60, String(env.state.time));
    t(n('...with a toast naming it'), /Skipped sponsored segment/i.test(env.toasts()), env.toasts());
    await env.playTo(61);
    t(n('...and playback goes on after it'), env.state.time === 61 && env.state.seeks.length === 1, env.state.seeks.join(','));
    t(n('auto skip: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- Segments back to back are skipped in one jump ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60), seg('selfpromo', 60.1, 90)]);
    await env.playTo(10);
    await env.playTo(30.2);
    t(n('two segments back to back: one jump past both'), env.state.time === 90 && env.state.seeks.length === 1,
      env.state.seeks.join(','));
    t(n('...and the toast names both'), / and /.test(env.toasts()), env.toasts());
  }

  // ---- The start chain: segments from 0:00 skipped as the video opens ----
  {
    const env = await boot({}, [seg('intro', 0, 15), seg('sponsor', 15.1, 40)]);
    t(n('segments from 0:00 on: skipped at once to the end of the chain'), env.state.time === 40,
      env.state.seeks.join(','));
  }

  // ---- The start chain takes in a segment that adds under a second ----
  {
    const env = await boot({}, [seg('intro', 0, 15), seg('sponsor', 15.1, 15.8)]);
    t(n('a chain whose last segment adds 0.7 s: one jump to that segment\'s end'),
      env.state.time === 15.8 && env.state.seeks.join() === '15.8', env.state.seeks.join(','));
    t(n('...with one toast naming both'), env.toasts() === 'Skipped intro, sponsored', env.toasts());
  }

  // ---- A manual segment from 0:00 is not part of a start chain ----
  {
    const env = await boot({ sbMode_sponsor: 'manual_skip' }, [seg('sponsor', 0, 20), seg('intro', 20.1, 40)]);
    const list = (env.sb() && env.sb().skipSegments || []).map((s) => `${s.start}-${s.end}:${s.mode}`).join();
    // The list is built right before the start chain runs, in the same task.
    t(n('manual segment from 0:00: both segments are in the skip list'),
      list === '0-20:manual_skip,20.1-40:auto_skip', list);
    t(n('...and the video does not jump as it opens'), env.state.time === 0 && env.state.seeks.length === 0,
      env.state.seeks.join(','));
    await env.playTo(0.2);
    const offer = env.win.document.querySelector('.foxtended-sb-skip-button');
    t(n('...the Skip button offers it, with the blue key'), !!offer &&
      offer.querySelector('.foxtended-sb-skip-label').textContent === 'Skip Sponsored' &&
      offer.querySelector('.foxtended-sb-skip-key').textContent === 'Blue', offer ? offer.textContent : 'no button');
    const handled = env.sb().handleBlueButton();
    await wait(40);
    t(n('...which skips it to its end'), handled === true && env.state.seeks.join() === '20', env.state.seeks.join(','));
  }

  // ---- The start chain when the segments come before the video's metadata ----
  {
    const env = await boot({}, [seg('intro', 0, 15), seg('sponsor', 15.1, 40)], { readyState: 0 });
    t(n('segments before the metadata: no jump yet'), env.state.time === 0 && env.state.seeks.length === 0,
      env.state.seeks.join(','));
    env.state.ready = 1;
    env.video.dispatchEvent(new env.win.Event('loadedmetadata'));
    await wait(40);
    t(n('...the chain is skipped once the metadata is in'), env.state.time === 40 && env.state.seeks.length === 1,
      env.state.seeks.join(','));
  }

  // ---- Close to a segment: the skip comes at its start, not with the next timeupdate ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    await env.playTo(10);
    await env.playTo(29.5);
    t(n('half a second before a segment: nothing skipped yet'), env.state.time === 29.5 && env.state.seeks.length === 0);
    // Playback crosses the start between two timeupdates (they come about every 250 ms).
    env.state.time = 30.05;
    await wait(100);
    t(n('...crossing its start skips it without waiting for a timeupdate'), env.state.time === 60,
      String(env.state.time));
  }

  // ---- What each category's setting does ----
  {
    const env = await boot({ sbMode_sponsor: 'disable' }, [seg('sponsor', 30, 60)]);
    await env.playTo(10);
    await env.playTo(30.2);
    t(n('a disabled category is not skipped'), env.state.time === 30.2 && env.state.seeks.length === 0);
  }
  {
    const env = await boot({ sbMode_sponsor: 'seek_bar' }, [seg('sponsor', 30, 60)]);
    await env.playTo(10);
    await env.playTo(30.2);
    t(n('a category shown on the bar only is not skipped'), env.state.time === 30.2 && env.state.seeks.length === 0);
  }
  {
    const env = await boot({ sbMode_sponsor: 'manual_skip' }, [seg('sponsor', 30, 60)]);
    await env.playTo(10);
    await env.playTo(30.2);
    t(n('manual skip: playback stays in the segment'), env.state.time === 30.2 && env.state.seeks.length === 0);
    const skipButton = () => env.win.document.querySelector('.foxtended-sb-skip-button');
    t(n('...and the Skip button offers it, with the blue key'), !!skipButton() &&
      skipButton().querySelector('.foxtended-sb-skip-label').textContent === 'Skip Sponsored' &&
      skipButton().querySelector('.foxtended-sb-skip-key').textContent === 'Blue', skipButton() ? skipButton().textContent : 'no button');
    const handled = env.sb().handleBlueButton();
    await wait(40);
    t(n('...which skips it to its end'), handled === true && env.state.time === 60, String(env.state.time));
  }
  // Its setting changed while the button is up: the button and the key follow it at once.
  for (const [choice, stays] of [['Show in seek bar', false], ['Off', false], ['Ask first', true]]) {
    const env = await boot({ sbMode_sponsor: 'manual_skip' }, [seg('sponsor', 30, 60)]);
    const skipButtons = () => env.win.document.querySelectorAll('.foxtended-sb-skip-button').length;
    await env.playTo(30.2);
    t(n(`"${choice}" picked while the Skip button is up: it is up`), skipButtons() === 1, String(skipButtons()));
    t(n(`..."${choice}" is taken`), setting(env.win, 'sbMode_sponsor').pick(choice) === choice);
    await env.playTo(31);
    t(n(`...the Skip button ${stays ? 'stays' : 'is gone'}`), skipButtons() === (stays ? 1 : 0), String(skipButtons()));
    const handled = env.sb().handleBlueButton();
    await wait(40);
    t(n(`...and the blue key ${stays ? 'skips' : 'skips nothing'}`), handled === stays && env.state.time === (stays ? 60 : 31),
      `${handled} ${env.state.time}`);
  }

  // ---- Mute segments ----
  {
    const env = await boot({ enableMutedSegments: true }, [seg('sponsor', 30, 60, 'mute')]);
    await env.playTo(10);
    await env.playTo(35);
    t(n('a mute segment mutes, and is not skipped'), env.state.muted === true && env.state.time === 35);
    t(n('...with a toast'), /Muted Sponsored segment/.test(env.toasts()), env.toasts());
    await env.playTo(61);
    t(n('...and the sound comes back after it'), env.state.muted === false);
  }
  {
    const env = await boot({ enableMutedSegments: false }, [seg('sponsor', 30, 60, 'mute')]);
    await env.playTo(10);
    await env.playTo(35);
    t(n('with "Allow segments that mute audio" off a mute segment does nothing'),
      env.state.muted === false && env.state.time === 35 && env.state.seeks.length === 0);
  }
  {
    const env = await boot({ enableMutedSegments: true }, [seg('sponsor', 30, 60, 'mute')]);
    env.state.muted = true; // the viewer's own mute
    await env.playTo(35);
    await env.playTo(61);
    t(n('the viewer\'s own mute stays after a mute segment'), env.state.muted === true);
  }

  // ---- Skip Segments Once ----
  for (const once of [true, false]) {
    const env = await boot({ skipSegmentsOnce: once }, [seg('sponsor', 30, 60)]);
    await env.playTo(10);
    await env.playTo(30.2);
    env.video.currentTime = 20; // the viewer goes back
    await wait(40);
    await env.playTo(30.2);
    t(n(`Skip Segments Once ${once ? 'on: the second time it plays' : 'off: skipped again'}`),
      once ? env.state.time === 30.2 : env.state.time === 60, env.state.seeks.join(','));
  }

  {
    // A manual segment inside the auto one cuts its skip short at 40: the
    // auto one is not done with, and its rest is skipped after the manual one.
    const env = await boot({ skipSegmentsOnce: true, sbMode_selfpromo: 'manual_skip' }, [seg('sponsor', 30, 60), seg('selfpromo', 40, 45)]);
    await env.playTo(10);
    await env.playTo(30.2);
    t(n('Skip Segments Once: a skip stops at a manual segment inside it'), env.state.time === 40, String(env.state.time));
    await env.playTo(45.5);
    t(n('...and the rest of the segment is skipped after it'), env.state.time === 60, env.state.seeks.join(','));
  }

  // ---- Skip to previous segment: that segment then plays ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    await env.playTo(10);
    await env.playTo(30.2);
    await env.playTo(70);
    const ok = env.sb().skipToPreviousSegment();
    await wait(40);
    t(n('skip to previous: back to the segment\'s start'), ok === true && env.state.time === 30, String(env.state.time));
    await env.playTo(31);
    t(n('...and that segment then plays'), env.state.time === 31, env.state.seeks.join(','));
  }
  {
    // A self-promo inside the sponsor: to its start would be skipped on at once by the sponsor.
    const env = await boot({}, [seg('sponsor', 30, 60), seg('selfpromo', 40, 45)]);
    await env.playTo(10);
    await env.playTo(30.2);
    await env.playTo(70);
    env.sb().skipToPreviousSegment();
    await wait(40);
    t(n('skip to previous, one inside another: back to the outer one\'s start'), env.state.time === 30, String(env.state.time));
    await env.playTo(31);
    t(n('...which then plays'), env.state.time === 31, env.state.seeks.join(','));
  }
  {
    // One over the start of the next, which holds a third: the last one skipped on its own, whole.
    const env = await boot({}, [seg('sponsor', 30, 60), seg('selfpromo', 50, 90), seg('interaction', 70, 80)]);
    await env.playTo(10);
    await env.playTo(30.2);
    const landed = env.state.time;
    await env.playTo(100);
    env.sb().skipToPreviousSegment();
    await wait(40);
    t(n('skip to previous, a chain of three: back to the last one that lies in no other'), landed === 90 && env.state.time === 50, `${landed} ${env.state.time}`);
    const jump = await through(env, [51, 61, 75, 89]);
    t(n('...which plays to its end, the first one over it or not'), jump === '', jump);
  }
  {
    // One right after the other: two parts, and the key goes back one at a time.
    const env = await boot({}, [seg('sponsor', 30, 60), seg('selfpromo', 60, 90)]);
    await env.playTo(10);
    await env.playTo(30.2);
    const landed = env.state.time;
    await env.playTo(100);
    env.sb().skipToPreviousSegment();
    await wait(40);
    const back = env.state.time;
    const jump = await through(env, [61, 75, 89]);
    t(n('skip to previous, two that touch: the second one, to its end'), landed === 90 && back === 60 && jump === '',
      `${landed} ${back} ${jump}`);
    await env.playTo(61);
    env.sb().skipToPreviousSegment();
    await wait(40);
    t(n('...and pressed again at its start, the first one'), env.state.time === 30, String(env.state.time));
  }
  // The limit for a second press: 3 s into the part, as with Previous chapter.
  for (const [into, to] of [[2.9, 30], [3.1, 100]]) {
    const env = await boot({}, [seg('sponsor', 30, 60), seg('selfpromo', 100, 130)]);
    await env.playTo(10);
    await env.playTo(30.2);
    await env.playTo(100.2);
    env.sb().skipToPreviousSegment();
    await wait(40);
    const back = env.state.time;
    await env.playTo(100 + into);
    env.sb().skipToPreviousSegment();
    await wait(40);
    t(n(`skip to previous, pressed again ${into} s into the part: to ${to === 30 ? 'the one before' : 'its start'}`),
      back === 100 && env.state.time === to, `${back} ${env.state.time}`);
  }
  {
    // Too short to be skipped, but under the end of one that is: it plays all the same.
    const env = await boot({ sbMinSegmentLength: '5' }, [seg('sponsor', 30, 60), seg('selfpromo', 58, 62)]);
    await env.playTo(70);
    env.sb().skipToPreviousSegment();
    await wait(40);
    const back = env.state.time;
    await env.playTo(59);
    t(n('skip to previous, a short one under another\'s end: it plays'), back === 58 && env.state.time === 59, `${back} ${env.state.time}`);
  }
  {
    // Two from the same start, and one inside both: the longest is gone back to, and plays to its end.
    const env = await boot({}, [seg('sponsor', 30, 40), seg('selfpromo', 30, 60), seg('interaction', 35, 38), seg('sponsor', 100, 120)]);
    await env.playTo(10);
    await env.playTo(30.2);
    const landed = env.state.time;
    await env.playTo(70);
    env.sb().skipToPreviousSegment();
    await wait(40);
    const back = env.state.time;
    const jump = await through(env, [31, 36, 41, 50, 59]);
    t(n('skip to previous, two from one start: the longer one plays to its end'), landed === 60 && back === 30 && jump === '',
      `${landed} ${back} ${jump}`);
    await env.playTo(90);
    await env.playTo(100.2);
    t(n('...and the one after it is skipped as ever'), env.state.time === 120, String(env.state.time));
  }
  {
    // One to ask about inside one skipped by itself: it is offered at its own start, so back to that.
    const env = await boot({ sbMode_selfpromo: 'manual_skip' }, [seg('sponsor', 30, 60), seg('selfpromo', 40, 45)]);
    await env.playTo(10);
    await env.playTo(30.2);
    const landed = env.state.time;
    await env.playTo(70);
    env.sb().skipToPreviousSegment();
    await wait(40);
    t(n('skip to previous, a manual one inside: back to its own start'), landed === 40 && env.state.time === 40,
      `${landed} ${env.state.time}`);
  }

  // ---- The highlight ----
  {
    const env = await boot({ sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 120, 120, 'poi')]);
    t(n('highlight on Auto Skip to Start: the video opens at it'), env.state.time === 120, env.state.seeks.join(','));
    t(n('...with a toast'), /Jumped to Highlight/.test(env.toasts()), env.toasts());
  }
  {
    // YouTube's resume seek undoing the jump, a moment after it: jumped again.
    const env = await boot({ sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 120, 120, 'poi')]);
    env.video.currentTime = 45;
    await wait(40);
    t(n('highlight: a seek away right after the jump (YouTube resuming) is undone'), env.state.time === 120,
      env.state.seeks.join(','));
  }
  {
    // A segment that starts right after the highlight: its skip is
    // SponsorBlock's own, not one to undo.
    const env = await boot({ sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 120, 120, 'poi'), seg('sponsor', 122, 140)],
      { holdClock: true });
    await env.playTo(122.2);
    await wait(40);
    t(n('highlight, then a segment right after it: skipped, and not jumped back'), env.state.time === 140 &&
      env.state.seeks.join() === '120,140', env.state.seeks.join(','));
    await env.playTo(141);
    t(n('...and playback goes on after it'), env.state.time === 141 && env.state.seeks.join() === '120,140',
      env.state.seeks.join(','));
  }
  for (const once of [true, false]) {
    // The highlight at the start of a segment: the highlight's own 'seeked'
    // skips the segment; the skip's 'seeked' must not jump back to the highlight.
    const env = await boot({ sbMode_highlight: 'auto_skip', skipSegmentsOnce: once },
      [seg('poi_highlight', 120, 120, 'poi'), seg('sponsor', 120, 140)], { holdClock: true });
    await wait(60);
    t(n(`highlight at a segment's start (Skip Segments Once ${once ? 'on' : 'off'}): skipped, not jumped back`),
      env.state.time === 140 && env.state.seeks.join() === '120,140', env.state.seeks.join(','));
  }
  {
    const env = await boot({ sbMode_highlight: 'ask' }, [seg('poi_highlight', 120, 120, 'poi')]);
    t(n('highlight on Ask: offered, not jumped to'), env.state.time === 0 && /Highlight available/.test(env.toasts()),
      env.toasts());
    const ok = env.sb().handleBlueButton();
    await wait(40);
    t(n('...the blue key jumps to it'), ok === true && env.state.time === 120, String(env.state.time));
  }
  for (const [where, keys, message] of [
    ['Blue', {}, 'Highlight available: Press Blue to jump'],
    ['Red', { shortcut_key_blue: 'none', shortcut_key_red: 'sb_manual_skip' }, 'Highlight available: Press Red to jump'],
    ['no button', { shortcut_key_blue: 'none' }, 'Highlight available']
  ]) {
    const env = await boot(Object.assign({ sbMode_highlight: 'ask' }, keys), [seg('poi_highlight', 120, 120, 'poi')]);
    const said = Array.from(env.win.document.querySelectorAll('.foxtended-notification-container .message'), (m) => m.textContent)
      .filter((text) => /Highlight/.test(text)).join(' | ');
    t(n(`highlight on Ask, its action on ${where}: the message names the button`), said === message, said);
  }
  {
    // A video YouTube cannot play ("This video isn't available"): the <video>
    // is left with no source, readyState 0 and no duration.
    const env = await boot({ sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 120, 120, 'poi')],
      { readyState: 0, duration: NaN });
    await wait(60);
    t(n('highlight on an unplayable video: not jumped to'), env.state.seeks.length === 0, env.state.seeks.join(','));
    t(n('...and no toast says it jumped'), !/Jumped to Highlight/.test(env.toasts()), env.toasts());
    const ok = env.sb().handleBlueButton();
    await wait(40);
    t(n('...the blue key does not jump either'), ok === false && env.state.seeks.length === 0 &&
      !/Jumped to Highlight/.test(env.toasts()), `${ok} ${env.state.seeks.join(',')} ${env.toasts()}`);
    env.video.dispatchEvent(new env.win.Event('durationchange'));
    env.video.dispatchEvent(new env.win.Event('loadedmetadata'));
    await wait(40);
    t(n('...nor later, while it stays unloaded'), env.state.seeks.length === 0 && !/Jumped/.test(env.toasts()),
      env.state.seeks.join(','));
  }
  {
    // A playable video whose <video> loads after the segments came: jumped to then.
    const env = await boot({ sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 120, 120, 'poi')],
      { readyState: 0 });
    t(n('highlight before the video loaded: waits'), env.state.seeks.length === 0, env.state.seeks.join(','));
    env.state.ready = 1;
    env.video.dispatchEvent(new env.win.Event('loadedmetadata'));
    await wait(40);
    t(n('...and jumps once it has loaded, with the toast'), env.state.time === 120 &&
      /Jumped to Highlight/.test(env.toasts()), `${env.state.seeks.join(',')} ${env.toasts()}`);
  }
  {
    // Highlight set to another choice while the video still loads.
    const env = await boot({ sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 120, 120, 'poi')],
      { readyState: 0 });
    const mode = setting(env.win, 'sbMode_highlight').step();
    await wait(30);
    env.state.ready = 1;
    env.video.dispatchEvent(new env.win.Event('loadedmetadata'));
    await wait(40);
    t(n('highlight mode changed while it waited: no jump once loaded'), env.state.seeks.length === 0 &&
      !/Jumped to Highlight/.test(env.toasts()), `${mode} | ${env.state.seeks.join(',')} ${env.toasts()}`);
  }

  // ---- A TV that comes out before the place of a jump, inside the segment again ----
  const jumps = (env) => env.state.seeks.join(',');
  const said = (env) => (env.toasts().match(/Skipped/g) || []).length;
  const counted = async (env) => {
    await wait(250); // stored 0.2 s later
    const cfg = JSON.parse(env.win.localStorage.getItem('foxtended-configuration'));
    return `${cfg.sbSkipCount} skips, ${Math.round(cfg.sbTimeSaved)} s`;
  };
  const happens = async (env, type) => {
    env.video.dispatchEvent(new env.win.Event(type));
    await wait(40);
  };
  // Plays on a quarter of a second at a time, from wherever a jump comes
  // out: 'playing' is sent after each one, as a browser does.
  const playOn = async (env, end) => {
    let made = -1;
    for (let i = 0; i < 120 && env.state.time < end; i++) {
      if (env.state.seeks.length !== made) {
        made = env.state.seeks.length;
        await happens(env, 'playing');
      }
      await env.playTo(Math.round(env.state.time * 100 + 25) / 100);
    }
  };
  // The picture a decoder can start with, one every 5 s.
  const keyframe = (to) => Math.floor(to / 5) * 5;
  {
    const env = await boot({}, [seg('sponsor', 30, 63)], { land: keyframe });
    await env.playTo(10);
    await env.playTo(30.2);
    t(n('a jump comes out 3 s early, in the segment again'), jumps(env) === '63' && env.state.time === 60,
      `${jumps(env)} at ${env.state.time}`);
    await happens(env, 'playing');
    await env.playTo(60.25);
    t(n('...it is made once more, a hair further on'), jumps(env) === '63,63.02' && env.state.time === 60,
      `${jumps(env)} at ${env.state.time}`);
    const total = await counted(env);
    t(n('...said and counted once'), said(env) === 1 && total === '1 skips, 33 s', `${env.toasts()} | ${total}`);
    await playOn(env, 66);
    t(n('...and no third time: the rest of the segment plays'), jumps(env) === '63,63.02' && env.state.time >= 66,
      `${jumps(env)} at ${env.state.time}`);
    env.state.land = null;
    await env.seekTo(40);
    t(n('...gone back into later, it is skipped again'), jumps(env) === '63,63.02,40,63' && env.state.time === 63,
      `${jumps(env)} at ${env.state.time}`);
  }
  {
    const env = await boot({}, [seg('sponsor', 30, 63)], { land: keyframe });
    await env.playTo(10);
    await env.playTo(30.2);
    await happens(env, 'playing');
    await env.playTo(60.25);
    await playOn(env, 66);
    env.state.land = null;
    env.sb().undoLastSkip();
    t(n('a jump made twice, taken back: to where the first one started'), jumps(env) === '63,63.02,30.2', jumps(env));
  }
  {
    // The first one comes out before the segment.
    const env = await boot({}, [seg('sponsor', 30, 63)], { land: () => 28 });
    await env.playTo(10);
    await env.playTo(30.2);
    env.state.land = null;
    await playOn(env, 66);
    env.sb().undoLastSkip();
    t(n('a jump that came out before the segment and was made again, taken back'), jumps(env) === '63,63.02,30.2', jumps(env));
  }
  {
    // One at the very start, that the TV comes out of where it began.
    const env = await boot({}, [seg('intro', 0, 1.5)], { land: () => 0 });
    await env.playTo(0.1);
    const made = jumps(env);
    env.state.land = null;
    await playOn(env, 3);
    env.sb().undoLastSkip();
    t(n('a jump that came out right where it started, taken back'), made !== '' && env.state.time < 1, `${jumps(env)} at ${env.state.time}`);
  }
  {
    const env = await boot({}, [seg('sponsor', 30, 63)], { land: (to) => to - 0.9 });
    await env.playTo(10);
    await env.playTo(30.2);
    await playOn(env, 66);
    t(n('a jump that comes out 0.9 s early is left at that'), jumps(env) === '63' && env.state.time >= 66,
      `${jumps(env)} at ${env.state.time}`);
  }
  {
    const env = await boot({}, [seg('sponsor', 30, 50), seg('intro', 50, 63)], { land: keyframe });
    await env.playTo(10);
    await env.playTo(30.2);
    await playOn(env, 66);
    t(n('one jump over two parts that comes out in the second: made once more, said once'), jumps(env) === '63,63.02' &&
      said(env) === 1 && env.toasts().includes('Skipped sponsored and intro segment'), `${jumps(env)} | ${env.toasts()}`);
  }
  // Blue takes back a skip that was made twice as well, to where the first one began.
  for (const [short, seeks] of [[0, '60'], [1.5, '60,60.02'], [3, '60,60.02'], [5, '60,60.02']]) {
    let late = short;
    const env = await boot({ sbMode_highlight: 'ask' }, [seg('sponsor', 30, 60), seg('poi_highlight', 400, 400, 'poi')],
      { land: (to) => { const at = to - late; late = 0; return at; } });
    await env.playTo(10);
    await env.playTo(30.2);
    await playOn(env, 61);
    const made = jumps(env);
    trustedKey(env.win, 406);
    trustedKey(env.win, 406, env.doc.body, 'keyup');
    await wait(40);
    const total = await counted(env);
    t(n(`Blue after a jump that came out ${short} s early${short ? ' and was made again' : ' (control)'}: the skip is taken back`), made === seeks && jumps(env) === seeks + ',30.2' &&
      /Skip undone/.test(env.toasts()) && total === '0 skips, 0 s', `${jumps(env)} | ${env.toasts()} | ${total}`);
  }
  {
    const env = await boot({}, [seg('intro', 0, 3)], { land: keyframe });
    await playOn(env, 6);
    t(n('the start chain that comes out at 0:00 again: made once more, then the segment plays'),
      jumps(env) === '3,3.02' && env.state.time >= 6, `${jumps(env)} at ${env.state.time}`);
    const total = await counted(env);
    t(n('...said and counted once'), said(env) === 1 && total === '1 skips, 3 s', `${env.toasts()} | ${total}`);
  }
  {
    // Paused, nothing but 'seeked' looks at the time: the start chain makes the second jump itself.
    const env = await boot({}, [seg('intro', 0, 3)], { land: keyframe, seeking: true });
    env.video.pause();
    env.state.seeking = false;
    await happens(env, 'seeked');
    t(n('the start chain that comes out at 0:00 again while paused: made once more'), jumps(env) === '3,3.02' &&
      env.state.time === 0, `${jumps(env)} at ${env.state.time}`);
    const total = await counted(env);
    t(n('...said and counted once'), said(env) === 1 && total === '1 skips, 3 s', `${env.toasts()} | ${total}`);
  }
  {
    // The second one's jump comes out inside the first one.
    const env = await boot({}, [seg('sponsor', 10, 20), seg('selfpromo', 20.5, 23)], { land: (to) => Math.min(to, 17) });
    await env.playTo(9);
    await env.playTo(10.1);
    await playOn(env, 26);
    t(n('two segments whose jumps come out in the first one: two jumps each, no circle'),
      jumps(env) === '20,20.02,23,23.02' && env.state.time >= 26, `${jumps(env)} at ${env.state.time}`);
  }
  {
    // Gone back before the segment by hand while its jump was still coming out early.
    const env = await boot({}, [seg('sponsor', 30, 63)], { land: (to) => (to >= 63 ? 60 : to) });
    await env.playTo(10);
    await env.playTo(30.2);
    await playOn(env, 61);
    env.state.land = null;
    await env.seekTo(20);
    await happens(env, 'playing');
    await env.playTo(30.2);
    t(n('...and by hand to before it: skipped again as playback comes to it'), jumps(env) === '63,63.02,20,63' &&
      env.state.time === 63, `${jumps(env)} at ${env.state.time}`);
  }

  // ---- The viewer goes back into a part just skipped: skipped each time ----
  const key = (env) => {
    trustedKey(env.win, 37);
    trustedKey(env.win, 37, env.doc.body, 'keyup');
  };
  for (const [by, press, earlier = () => { }] of [
    ['a key', key],
    ['the pointer', (env) => dispatchTrusted(env.doc.body, new env.win.MouseEvent('mousedown', { bubbles: true }))],
    // The control: YouTube's player, or a TV that comes out early.
    ['nobody', () => { }],
    ['nobody (a key pressed long before)', () => { }, key]
  ]) {
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    earlier(env);
    await env.playTo(10);
    await env.playTo(30.2);
    const first = jumps(env);
    for (const to of [55, 50, 45]) {
      press(env);
      await env.seekTo(to);
    }
    const nobody = by.startsWith('nobody');
    t(n(`gone back into a part just skipped three times, by ${by}: ${nobody ? 'it plays from the second on' : 'skipped each time'}`),
      first === '60' && jumps(env) === (nobody ? '60,55,60.02,50,45' : '60,55,60,50,60,45,60'), jumps(env));
    const total = await counted(env);
    t(n('...and counted each time it was by hand'), total === (nobody ? '1 skips, 30 s' : '4 skips, 60 s'), total);
  }
  {
    // Within the 4 s in which YouTube's own seek after it is undone.
    const env = await boot({ sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 120, 120, 'poi')]);
    const first = jumps(env);
    trustedKey(env.win, 39);
    await env.seekTo(125);
    t(n("highlight: the viewer's own jump right after it stays"), first === '120' && jumps(env) === '120,125' && env.state.time === 125, jumps(env));
  }

  // ---- A jump forward near the end stops 5 s before the part that is skipped up to it ----
  {
    const END = { seekStep: '60' };
    const auto = [seg('outro', 280, 300)];
    // On webOS 3 a part up to the end is skipped to 0.3 s before it: that bit plays.
    const rest = modern ? 0 : 0.3;
    // A video of 300 s, Right with 60 s at 4:10 (`at`): where it goes. `ready` runs before that.
    const jumpNearEnd = async (label, cfg, segments, want, { at = 250, ready = () => { } } = {}) => {
      const env = await boot(Object.assign({}, END, cfg), segments,
        { duration: 300, author: 'Some Channel', bar: '<yt-focus-container idomkey="controls"></yt-focus-container>' });
      env.doc.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ video_id: VIDEO_ID, author: 'Some Channel', isLive: false });
      await env.playTo(at - 1);
      await ready(env);
      await env.playTo(at);
      env.state.seeks.length = 0;
      trustedKey(env.win, 39);
      const place = Number(env.state.seeks[0].toFixed(2));
      trustedKey(env.win, 39, env.doc.body, 'keyup');
      t(n(`a jump near the end, ${label}: to ${want}`), place === want, jumps(env));
      return env;
    };
    await jumpNearEnd('no part there', {}, [seg('sponsor', 30, 60)], 295);
    const env = await jumpNearEnd('an outro that is skipped', {}, auto, 275 + rest);
    await env.playTo(279);
    const before = jumps(env);
    await env.playTo(280.2);
    t(n('...the 5 s play, then the outro is skipped'), before === String(275 + rest) && env.state.time === (modern ? 300 : 299.75), `${before} ${jumps(env)}`);
    await jumpNearEnd('an outro with a Skip button', { sbMode_outro: 'manual_skip' }, auto, 295);
    await jumpNearEnd('an outro only marked', { sbMode_outro: 'seek_bar' }, auto, 295);
    await jumpNearEnd('an outro up to 3 s before the end', {}, [seg('outro', 280, 297)], 278);
    await jumpNearEnd('an outro up to 6 s before the end', {}, [seg('outro', 280, 294)], 295);
    await jumpNearEnd('two parts, one after the other', {}, [seg('sponsor', 270, 280), seg('outro', 280, 300)], 265 + rest);
    await jumpNearEnd('a part inside another', {}, [seg('outro', 280, 300), seg('sponsor', 285, 290)], 275 + rest);
    await jumpNearEnd('a part inside another, near its end', {}, [seg('outro', 280, 300), seg('sponsor', 285, 298)], 275 + rest);
    await jumpNearEnd('two parts, the first one\'s end in the second', {}, [seg('outro', 280, 299), seg('sponsor', 285, 300)], 275 + rest);
    await jumpNearEnd('two parts, 2 s between them', {}, [seg('sponsor', 270, 293), seg('outro', 295, 300)], 267 + rest);
    await jumpNearEnd('a part with a Skip button inside one that is skipped', { sbMode_selfpromo: 'manual_skip' }, [seg('outro', 280, 300), seg('selfpromo', 285, 295)], 290 + rest);
    await jumpNearEnd('a part with a Skip button, listed past the end', { sbMode_outro: 'manual_skip' }, [seg('outro', 290, 310)], 295);
    await jumpNearEnd('a part of a longer version, wholly past the end', {}, [seg('outro', 305, 320)], 295);
    await jumpNearEnd('a channel never skipped on', { sbWhitelistChannels: ['some channel'] }, auto, 295);
    await jumpNearEnd('from within the 5 s before the part', {}, auto, 337, { at: 277 });
    // A part that will play does not count.
    const skipFirst = (after) => async (e) => {
      await e.playTo(280.2);
      await after(e);
      await wait(1300);
    };
    await jumpNearEnd('the outro skipped, then gone back', {}, auto, 275 + rest, { ready: skipFirst((e) => e.seekTo(240)) });
    await jumpNearEnd('...with Skip Segments Once', { skipSegmentsOnce: true }, auto, 295, { ready: skipFirst((e) => e.seekTo(240)) });
    await jumpNearEnd('Skip Segments Once, not skipped yet', { skipSegmentsOnce: true }, auto, 275 + rest);
    await jumpNearEnd('the skip undone', {}, auto, 295, { ready: skipFirst((e) => { e.sb().undoLastSkip(); return e.seekTo(240); }) });
    await jumpNearEnd('the outro gone back to with its key', {}, auto, 295, {
      at: 285, ready: (e) => {
        e.sb().skipToPreviousSegment();
        return wait(40);
      }
    });
  }

  // ---- Fast forward and Rewind around a part ----
  const KEYS = { shortcut_key_4: 'seek_15_back', shortcut_key_6: 'seek_15_fwd' };
  const BACK = 52;
  const FORWARD = 54;
  const tap = async (env, code, times, gap) => {
    for (let i = 0; i < times; i++) {
      trustedKey(env.win, code);
      trustedKey(env.win, code, env.doc.body, 'keyup');
      await wait(gap);
    }
  };
  const message = (env) => Array.from(env.doc.querySelectorAll('.foxtended-notification-container .message'), (m) => m.textContent)
    .filter((text) => /^Skipped [+-]/.test(text)).pop();
  // At `at`, past a part from 0:30 to 1:00, or before it.
  const around = async (at) => {
    const env = await boot(KEYS, [seg('sponsor', 30, 60)]);
    if (at > 30) {
      await env.playTo(10);
      await env.playTo(30.2);
      env.state.seeks.length = 0;
    }
    await env.playTo(at);
    return env;
  };
  for (const [gap, made] of [[120, '57,60,27'], [300, '57,60,52,60,47,60,42,60,37,60,32,60,27']]) {
    const env = await around(62);
    await tap(env, BACK, 7, gap);
    await wait(300);
    t(n(`Rewind seven times, ${gap} ms apart, right after a part: to before it`), jumps(env) === made && env.state.time === 27, jumps(env));
    t(n('...as the message says'), message(env) === 'Skipped -35s · 0:27', message(env));
    await env.playTo(30.2);
    t(n('...and the part is skipped as playback comes to it'), env.state.time === 60, jumps(env));
  }
  for (const [gap, made] of [[120, '32,60,42,60'], [230, '32,60,37,60,42,60']]) {
    const env = await around(27);
    await tap(env, FORWARD, 3, gap);
    await wait(300);
    t(n(`Fast forward three times, ${gap} ms apart, right before a part: 15 s further is in it, so to its end`), jumps(env) === made && env.state.time === 60, jumps(env));
    t(n('...as the message says'), message(env) === 'Skipped +15s · 0:42', message(env));
  }
  {
    const env = await around(27);
    await tap(env, FORWARD, 1, 700);
    const first = jumps(env);
    trustedKey(env.win, FORWARD);
    t(n('Fast forward, the part is skipped, and once more after a look: on from its end, at once'), first === '32,60' && jumps(env) === '32,60,65', jumps(env));
    t(n('...as the message says'), message(env) === 'Skipped +5s · 1:05', message(env));
    trustedKey(env.win, FORWARD, env.doc.body, 'keyup');
    await wait(700);
    await tap(env, FORWARD, 1, 300);
    t(n('...and a third time: the two are counted together'), jumps(env) === '32,60,65,70' && message(env) === 'Skipped +10s · 1:10', `${jumps(env)} ${message(env)}`);
  }
  {
    // A long part, and presses that go on after the picture has jumped to its end: the video goes on with them.
    const env = await boot(KEYS, [seg('sponsor', 30, 210)]);
    await env.playTo(27);
    await tap(env, FORWARD, 8, 300);
    await wait(300);
    t(n('Fast forward eight times, 300 ms apart, right before a long part: on from its end half a second after it was skipped'),
      jumps(env) === '32,210,37,210,215,220,225,230,235,240', jumps(env));
  }
  {
    // One part passed that way, then quick presses into the next one: they belong together again.
    const env = await boot(KEYS, [seg('sponsor', 30, 60), seg('sponsor', 100, 130)]);
    await env.playTo(27);
    await tap(env, FORWARD, 2, 120);
    await wait(1500);
    const first = jumps(env);
    await env.playTo(97);
    await tap(env, FORWARD, 3, 120);
    await wait(300);
    t(n('Fast forward three times, 120 ms apart, right before the next part: to its end'), first === '32,60,37,60' && jumps(env) === `${first},102,130,112,130`, jumps(env));
  }
  {
    const env = await around(27);
    await tap(env, FORWARD, 1, 700);
    await tap(env, BACK, 1, 300);
    t(n('Fast forward into a part, then Rewind: back where it was'), jumps(env) === '32,60,27' && env.state.time === 27, jumps(env));
  }
  {
    // A run of presses ends after 1.2 s.
    const env = await around(27);
    await tap(env, FORWARD, 1, 1500);
    await tap(env, BACK, 1, 300);
    t(n('...with 1.5 s between them: from where the video is'), jumps(env) === '32,60,55,60' && message(env) === 'Skipped -5s · 0:55', `${jumps(env)} ${message(env)}`);
  }
  {
    // Moved on by something else since the skip: the presses count from there.
    const env = await around(62);
    await tap(env, BACK, 1, 300);
    const first = jumps(env);
    await env.seekTo(200);
    await tap(env, BACK, 1, 300);
    t(n('Rewind into a part, a jump elsewhere, Rewind: from there'), first === '57,60' && jumps(env) === '57,60,200,195', jumps(env));
  }
  {
    // The part was skipped before the presses, not since: they count from where the video is.
    const env = await around(62);
    await wait(4000);
    await env.playTo(64);
    await tap(env, FORWARD, 2, 120);
    await wait(300);
    t(n('Fast forward twice, 4 s after a part: from where the video is'), jumps(env) === '69,74', jumps(env));
    // On a TV that takes 0.4 s for a seek the first jump is not out yet as the second comes.
    for (const [code, from, made, text] of [[FORWARD, 64, '69,74', 'Skipped +10s · 1:14'], [BACK, 72, '67,62', 'Skipped -10s · 1:02']]) {
      const slow = await around(62);
      await wait(4000);
      await slow.playTo(from);
      slow.state.seekMs = 400;
      await tap(slow, code, 2, 60);
      await wait(180);
      t(n(`...the first jump not out yet: from there too (${text})`), jumps(slow) === made && slow.state.seeking && message(slow) === text,
        `${jumps(slow)} ${slow.state.seeking} ${message(slow)}`);
    }
    const back = await around(62);
    await wait(4000);
    await back.playTo(72);
    await tap(back, BACK, 2, 120);
    await wait(300);
    t(n('...and so does Rewind'), jumps(back) === '67,62', jumps(back));
  }
  {
    // Another video opened before the run of presses is over.
    const env = await around(62);
    env.net.other = [seg('sponsor', 10, 40)];
    await tap(env, BACK, 1, 100);
    const first = jumps(env);
    env.state.time = 0;
    env.win.location.hash = `#/watch?v=${OTHER_ID}`;
    await wait(1000);
    await env.playTo(9);
    await env.playTo(10.2);
    await wait(600);
    await tap(env, BACK, 1, 100);
    t(n('Rewind into a part, then in the next video: from where that one is'), first === '57,60' && jumps(env) === '57,60,40,35,40', jumps(env));
  }
  {
    // A TV that takes 0.4 s for the skip: the next jump does not wait for it.
    const env = await around(62);
    await tap(env, BACK, 1, 0);
    env.state.seekMs = 400;
    await wait(100);
    const first = `${jumps(env)} ${env.state.seeking}`;
    await tap(env, BACK, 6, 20);
    await wait(190);
    t(n('...with the skip still loading: at once'), first === '57,60 true' && jumps(env) === '57,60,27', `${first} | ${jumps(env)}`);
  }
  {
    // The Magic Remote's wheel on the seek bar, 10 s a notch: no key, but the viewer's own all the same.
    const env = await boot({ enableScrollSeek: true }, [seg('sponsor', 30, 60)], { bar: BAR_OLD });
    await env.playTo(10);
    await env.playTo(30.2);
    env.state.seeks.length = 0;
    const bar = env.doc.querySelector('ytlr-progress-bar');
    bar.classList.add('zylon-focus');
    for (let i = 0; i < 4; i++) {
      bar.dispatchEvent(new env.win.WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
      await wait(300);
    }
    t(n('Scroll wheel seeks, four notches back over a part just skipped: skipped each time, then before it'), jumps(env) === '50,60,40,60,30,60,20', jumps(env));
  }
  {
    const env = await around(27);
    await tap(env, FORWARD, 1, 300);
    const first = jumps(env);
    const handled = env.sb().handleBlueButton();
    await wait(40);
    t(n('Fast forward into a part, skipped, and the skip taken back: from where that jump led'), first === '32,60' && handled === true && jumps(env) === '32,60,32', `${handled} ${jumps(env)}`);
    await env.playTo(40);
    t(n('...where the part plays'), env.state.time === 40, jumps(env));
  }

  // ---- Repeat Video, or played again after its end: each round is skipped like the first ----
  for (const once of [false, true]) {
    const env = await boot({ shortcut_key_5: 'repeat_video', skipSegmentsOnce: once },
      [seg('intro', 0, 8), seg('sponsor', 30, 60), seg('outro', 580, 600)], { author: 'Some Channel' });
    env.player.getVideoData = () => ({ video_id: VIDEO_ID, author: 'Some Channel', isLive: false });
    trustedKey(env.win, 53, env.doc.body, 'keydown');
    await wait(40);
    t(n(`repeat (Skip Segments Once ${once ? 'on' : 'off'}): on, the intro skipped`), /Repeat Video On/.test(env.toasts()) &&
      jumps(env) === '8', `${jumps(env)} ${env.toasts()}`);
    const rounds = [];
    for (let i = 0; i < 4; i++) {
      const from = env.state.seeks.length;
      for (const at of [10, 30.2, 62, 300, 580.2]) await env.playTo(at);
      rounds.push(env.state.seeks.slice(from).join(','));
    }
    // To the outro's end, from there to the start, and past the intro again.
    const round = `60,${modern ? 600 : 599.75},0,8`;
    t(n('...four rounds, every part skipped in each'), rounds.join(' | ') === [round, round, round, round].join(' | '), rounds.join(' | '));
    const total = await counted(env);
    t(n('...and counted in each'), total.indexOf('13 skips') === 0, total);
  }
  {
    // Played to its end, not skipped there: Repeat Video sends it back a moment before.
    const env = await boot({ shortcut_key_5: 'repeat_video', skipSegmentsOnce: true }, [seg('sponsor', 30, 60)], { author: 'Some Channel' });
    env.player.getVideoData = () => ({ video_id: VIDEO_ID, author: 'Some Channel', isLive: false });
    trustedKey(env.win, 53, env.doc.body, 'keydown');
    for (const at of [10, 30.2, 62, 300, 599.9]) await env.playTo(at);
    await wait(150);
    t(n('repeat, Skip Segments Once, played to the end: back at the start'), jumps(env) === '60,0' && env.state.time === 0,
      `${jumps(env)} at ${env.state.time}`);
    for (const at of [10, 30.2]) await env.playTo(at);
    t(n('...where the part is skipped again'), jumps(env) === '60,0,60', jumps(env));
  }
  {
    // Nothing at the start to jump to, and no 'playing' after the seek.
    const env = await boot({ shortcut_key_5: 'repeat_video' }, [seg('sponsor', 30, 60), seg('outro', 580, 600)], { author: 'Some Channel' });
    env.player.getVideoData = () => ({ video_id: VIDEO_ID, author: 'Some Channel', isLive: false });
    trustedKey(env.win, 53, env.doc.body, 'keydown');
    await wait(40);
    for (let i = 0; i < 2; i++) for (const at of [10, 30.2, 62, 300, 580.2]) await env.playTo(at);
    const round = `60,${modern ? 600 : 599.75},0`;
    t(n('repeat, no part at the start: skipped in both rounds'), jumps(env) === `${round},${round}`, jumps(env));
  }
  {
    // The outro's skip taken back in the first round: that holds for this round.
    const env = await boot({ shortcut_key_5: 'repeat_video' }, [seg('sponsor', 30, 60), seg('outro', 580, 600)], { author: 'Some Channel' });
    env.player.getVideoData = () => ({ video_id: VIDEO_ID, author: 'Some Channel', isLive: false });
    for (const at of [10, 30.2, 62, 300, 580.2]) await env.playTo(at);
    trustedKey(env.win, 406);
    trustedKey(env.win, 406, env.doc.body, 'keyup');
    await wait(40);
    trustedKey(env.win, 53, env.doc.body, 'keydown');
    await wait(40);
    const end = modern ? 600 : 599.75;
    const undone = jumps(env);
    for (const at of [585, 599.9]) await env.playTo(at);
    await wait(150);
    t(n('repeat, the outro\'s skip taken back: it plays, then the video starts over'), undone === `60,${end},580.2` && jumps(env) === `${undone},0`, jumps(env));
    for (const at of [10, 30.2, 62, 300, 580.2]) await env.playTo(at);
    t(n('...and in the next round it is skipped'), jumps(env) === `${undone},0,60,${end},0`, jumps(env));
  }
  // ---- Stop after this video: an outro up to the end is skipped to where the video plays on to the stop, in one jump ----
  for (const on of [true, false]) {
    const env = await boot(on ? { shortcut_key_5: 'stop_after_video' } : {}, [seg('sponsor', 30, 60), seg('outro', 580, 600)], { author: 'Some Channel' });
    env.player.getVideoData = () => ({ video_id: VIDEO_ID, author: 'Some Channel', isLive: false });
    trustedKey(env.win, 53, env.doc.body, 'keydown');
    for (const at of [10, 30.2, 62, 300, 580.2]) await env.playTo(at);
    const place = on ? 598.5 : modern ? 600 : 599.75;
    t(n(`stop after this video ${on ? 'on' : 'off'}, an outro: skipped to ${place} s of 600`), jumps(env) === `60,${place}` && env.state.time === place, jumps(env));
    if (!on) continue;
    env.playerState(1);
    for (const at of [598.6, 598.9, 599.2]) await env.playTo(at);
    t(n('...from there it plays on, not skipped again'), jumps(env) === '60,598.5' && !env.state.paused, jumps(env));
    // More than half a second of the outro left, enough for a skip of its own.
    await env.playTo(599.45);
    await wait(250);
    t(n('...and stops at the end, where it stays'), env.state.paused && env.state.time === 599.45 && jumps(env) === '60,598.5', `${jumps(env)} at ${env.state.time}`);
    const total = await counted(env);
    t(n('...the outro counted by what was skipped of it'), total === '2 skips, 48 s', total);
  }
  {
    const env = await boot({ skipSegmentsOnce: true }, [seg('sponsor', 30, 60)]);
    await env.playTo(10);
    await env.playTo(30.2);
    await env.seekTo(20);
    await env.playTo(30.2);
    t(n('Skip Segments Once, gone back by hand: the part plays'), jumps(env) === '60,20' && env.state.time === 30.2,
      `${jumps(env)} at ${env.state.time}`);
    env.playerState(0);
    await env.seekTo(0);
    env.playerState(1);
    await env.playTo(30.2);
    t(n('...played again after its end: skipped as the first time'), jumps(env) === '60,20,0,60' && env.state.time === 60,
      `${jumps(env)} at ${env.state.time}`);
  }
  for (const once of [true, false]) {
    // From the end back into the part skipped last, to see it: that is going back, not playing the video again.
    const env = await boot({ skipSegmentsOnce: once }, [seg('sponsor', 30, 60), seg('outro', 580, 600)]);
    const end = modern ? 600 : 599.75;
    await env.playTo(579);
    await env.playTo(580.2);
    env.playerState(0);
    await env.seekTo(590);
    env.playerState(1);
    await env.playTo(590.3);
    if (once) {
      t(n('Skip Segments Once, gone back from the end: the part plays'), jumps(env) === `${end},590` && env.state.time === 590.3,
        `${jumps(env)} at ${env.state.time}`);
    } else {
      const total = await counted(env);
      t(n('...with it off: skipped again, and counted again'), jumps(env) === `${end},590,${end}` && total.indexOf('2 skips') === 0,
        `${jumps(env)} | ${total}`);
    }
  }
  for (const seek of [true, false]) {
    // By a seek to the start, or with the video loaded anew: no 'seeked' then, only the player's state.
    const env = await boot({ skipSegmentsOnce: true }, [seg('intro', 0, 8), seg('sponsor', 30, 60)]);
    await env.playTo(10);
    await env.playTo(30.2);
    env.playerState(0);
    if (seek) await env.seekTo(0);
    else {
      env.state.time = 0;
      env.playerState(1);
      await wait(40);
    }
    const start = seek ? '8,60,0,8' : '8,60,8';
    t(n(`Skip Segments Once, played again ${seek ? 'by a seek' : 'without a seek'}: the part at the start skipped at once`), jumps(env) === start,
      `${jumps(env)} at ${env.state.time}`);
    await env.playTo(30.2);
    t(n('...and the next one'), jumps(env) === `${start},60`, `${jumps(env)} at ${env.state.time}`);
  }

  // ---- The edge of the skip's message has the colour the part has on the seek bar ----
  {
    const hex = (colour) => (/^rgb/.test(colour) ? '#' + colour.match(/\d+/g).map((c) => (+c).toString(16).padStart(2, '0')).join('') : colour);
    const messages = (env) => Array.from(env.doc.querySelectorAll('.foxtended-notification-container .message'))
      .filter((el) => /^Skipped/.test(el.textContent)).map((el) => `${el.textContent} ${hex(el.style.borderLeftColor) || 'theme'}`).join(' | ');
    const env = await boot({ sbMode_selfpromo: 'manual_skip', sbMode_filler: 'manual_skip', sponsorColor: '#123456' }, [
      seg('intro', 0, 8), seg('sponsor', 30, 60), seg('sponsor', 100, 120), seg('sponsor', 120.1, 140), seg('sponsor', 200, 220), seg('intro', 220.1, 230),
      seg('selfpromo', 300, 310), seg('filler', 312, 320)
    ]);
    t(n('a part skipped as the video opens: the edge in its colour'), messages(env) === 'Skipped intro #00ffff', messages(env));
    for (const [at, name, want] of [
      [30.2, "in the viewer's own colour", 'Skipped sponsored segment #123456'],
      [100.2, 'two parts of one kind in one skip: its colour', 'Skipped sponsored segment #123456'],
      [200.2, "two kinds in one skip: the theme's colour", 'Skipped sponsored and intro segment theme']
    ]) {
      await env.playTo(at - 5);
      await wait(4100);
      await env.playTo(at);
      t(n(`a skip's message, ${name}`), messages(env) === want, messages(env));
    }
    await env.playTo(295);
    await wait(4100);
    // Both messages have the same words: the second is the first one again.
    for (const [at, want] of [[300.2, '#ffff00'], [312.2, '#7300ff']]) {
      await env.playTo(at);
      env.sb().handleBlueButton();
      await wait(100);
      t(n(`a part skipped by hand at ${at}: the edge in its colour`), messages(env).split(' | ').indexOf(`Skipped Segment ${want}`) !== -1, messages(env));
    }
    env.win.close();
  }
  for (const one of [true, false]) {
    // The start chain takes in parts of two kinds, or of one.
    const env = await boot({}, [seg('intro', 0, 15), seg(one ? 'intro' : 'sponsor', 15.1, 40)]);
    const el = env.doc.querySelector('.foxtended-notification-container .message');
    t(n(`${one ? 'two parts of one kind' : 'two kinds'} from 0:00: the edge ${one ? 'in its' : "in the theme's"} colour`), !!el && /^Skipped intro/.test(el.textContent) && el.style.borderLeftColor.replace(/ /g, '') === (one ? 'rgb(0,255,255)' : ''),
      el && `${el.textContent} ${el.style.borderLeftColor}`);
    env.win.close();
  }

  // ---- Start the video over ----
  for (const once of [false, true]) {
    const env = await boot({ shortcut_key_5: 'start_over', skipSegmentsOnce: once }, [seg('intro', 0, 8), seg('sponsor', 30, 60)]);
    env.player.seekTo = (to) => { env.video.currentTime = to; };
    env.player.playVideo = () => { env.video.play(); };
    const rounds = [];
    for (let i = 0; i < 4; i++) {
      const from = env.state.seeks.length;
      if (i) {
        trustedKey(env.win, 53, env.doc.body, 'keydown');
        trustedKey(env.win, 53, env.doc.body, 'keyup');
        await wait(120);
      }
      for (const at of [10, 30.2, 62]) await env.playTo(at);
      rounds.push(env.state.seeks.slice(from).join());
    }
    t(n(once ? 'start over, Skip Segments Once: what was skipped plays' : 'start over: every part is skipped in each round'),
      rounds.join(' | ') === (once ? '60 | 0 | 0 | 0' : '60 | 0,8,60 | 0,8,60 | 0,8,60'), rounds.join(' | '));
    env.win.close();
  }
  {
    const env = await boot({ shortcut_key_5: 'start_over', sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 200, 200)]);
    env.player.seekTo = (to) => { env.video.currentTime = to; };
    env.player.playVideo = () => { env.video.play(); };
    await wait(40);
    const first = jumps(env);
    trustedKey(env.win, 53, env.doc.body, 'keydown');
    await wait(120);
    for (const at of [1, 5]) await env.playTo(at);
    t(n('start over, Go straight to it: the highlight is gone to as the video opens, not again'), first === '200' && jumps(env) === '200,0' && env.state.time === 5,
      `${first} ${jumps(env)} at ${env.state.time}`);
    env.win.close();
  }

  // ---- Less than half a second of a part left: not worth the jump ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    await env.seekTo(59.6);
    await env.playTo(59.65);
    const total = await counted(env);
    t(n('a seek to 0.4 s before the end of a part: no jump, nothing said or counted'), jumps(env) === '59.6' &&
      env.state.time === 59.65 && said(env) === 0 && total === '0 skips, 0 s', `${jumps(env)} | ${env.toasts()} | ${total}`);
    await env.playTo(60.2);
    await env.seekTo(59.4);
    t(n('...to 0.6 s before it: skipped'), jumps(env) === '59.6,59.4,60' && env.state.time === 60 && said(env) === 1,
      `${jumps(env)} | ${env.toasts()}`);
  }

  // ---- A mute starts and ends at its own time, not at the next 'timeupdate' (up to 250 ms apart) ----
  for (const rate of [1, 2]) {
    const env = await boot({ enableMutedSegments: true }, [seg('sponsor', 30, 30.4, 'mute')]);
    env.video.playbackRate = rate;
    env.state.time = 29.7;
    env.video.dispatchEvent(new env.win.Event('timeupdate'));
    await wait(300 / rate - 10);
    t(n(`mute at ${rate}x: not before its start`), env.state.muted === false, String(env.state.muted));
    env.state.time = 30.01;
    await wait(20);
    t(n('...on at its start'), env.state.muted === true, String(env.state.muted));
    env.state.time = 30.3;
    await wait(390 / rate - 30);
    t(n('...on to its end'), env.state.muted === true, String(env.state.muted));
    env.state.time = 30.41;
    await wait(40);
    t(n('...off at its end'), env.state.muted === false, String(env.state.muted));
  }
  {
    // The time a TV gives can stand still for a while: looked at again until it is there.
    const env = await boot({ enableMutedSegments: true }, [seg('sponsor', 30, 30.4, 'mute')]);
    env.state.time = 29.9;
    env.video.dispatchEvent(new env.win.Event('timeupdate'));
    await wait(180);
    const early = env.state.muted;
    env.state.time = 30.1;
    await wait(110);
    t(n('a mute on a TV whose time stands still for a while: on once it moves'), early === false && env.state.muted === true,
      `${early} ${env.state.muted}`);
    env.video.pause();
    await wait(500);
    env.state.time = 30.41;
    await wait(500);
    t(n('...paused: nothing goes on looking'), env.state.muted === true, String(env.state.muted));
    env.state.paused = false;
    env.video.dispatchEvent(new env.win.Event('timeupdate'));
    t(n('...playing again: off at once'), env.state.muted === false, String(env.state.muted));
  }

  // ---- A seek of YouTube's own under way: its player would not hear of ours ----
  {
    const env = await boot({}, [seg('intro', 0, 15)], { seeking: true });
    t(n('a segment from 0:00 while YouTube seeks: no jump yet'), jumps(env) === '', jumps(env));
    env.state.seeking = false;
    await happens(env, 'seeked');
    t(n('...one once that seek is over'), jumps(env) === '15' && env.state.time === 15, `${jumps(env)} at ${env.state.time}`);
  }
  {
    const env = await boot({ sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 120, 120, 'poi')], { seeking: true });
    t(n('highlight on Go straight to it while YouTube seeks: no jump yet'), jumps(env) === '' && !/Jumped/.test(env.toasts()),
      `${jumps(env)} ${env.toasts()}`);
    env.state.seeking = false;
    await happens(env, 'seeked');
    t(n('...one once that seek is over, with its toast'), jumps(env) === '120' && /Jumped to Highlight/.test(env.toasts()),
      `${jumps(env)} ${env.toasts()}`);
  }
  {
    // The seek's 'seeked' is lost.
    const env = await boot({ sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 120, 120, 'poi')], { seeking: true });
    t(n("highlight, a seek of YouTube's own without its 'seeked': no jump yet"), jumps(env) === '', jumps(env));
    env.state.seeking = false;
    await happens(env, 'playing');
    t(n('...one once the video plays'), jumps(env) === '120', jumps(env));
  }
  {
    const env = await boot({}, [seg('intro', 0, 15)], { seeking: true });
    env.state.seeking = false;
    await happens(env, 'playing');
    await env.playTo(0.25);
    t(n("a segment from 0:00, YouTube's seek without its 'seeked': skipped as the video plays"), jumps(env) === '15',
      `${jumps(env)} at ${env.state.time}`);
  }

  // ---- The fallback server ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)], { api: { primary: 500 } });
    t(n('the official server failing: the mirror is asked'), env.asked.length === 2 &&
      env.asked[0].indexOf(PRIMARY) === 0 && env.asked[1].indexOf(FALLBACK) === 0, env.asked.join(' '));
    await env.playTo(10);
    await env.playTo(30.2);
    t(n('...and its segments are skipped'), env.state.time === 60, String(env.state.time));
  }
  {
    const env = await boot({}, [seg('sponsor', 30, 60)], { api: { primary: 404 } });
    t(n('a 404 is an answer (no segments): the mirror is not asked'), env.asked.length === 1, env.asked.join(' '));
    // The stand-in's 404 carries a segment in its body all the same: it must not be read.
    await env.playTo(10);
    await env.playTo(30.2);
    t(n('...and nothing is skipped from a 404\'s body'), env.state.time === 30.2 && env.state.seeks.length === 0,
      `${env.state.time} ${env.state.seeks.join()}`);
  }
});
