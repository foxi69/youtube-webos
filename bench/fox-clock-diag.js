(function () {
  'use strict';

  var SAMPLE_MS = 100; // sampling period
  var LATE_MS = 250; // a longer gap between two samples is a late callback
  var STALL_MS = 1000; // reliable frozen time that confirms a stall
  var MIN_TIMELY = 6; // timely unchanged samples that confirm a stall
  var ROW_MS = 1000; // period of the CSV rows
  var MAX_ROWS = 7200;
  var MAX_FAIL_LOGS = 5;

  // Proof of continuous playback, needed for "during playback".
  //
  // The video's time runs at engine.speed times the wall clock. It may move at
  // every sample, or (webOS 4-6) stand for 0.2-0.5 s and then step. So it is not
  // compared from sample to sample, but from one observed change to a later one.
  //
  // A chain is a run of timely samples, all playing, at one speed. Its first
  // change of currentTime is the anchor (T0, V0) and proves nothing: how long
  // the video stood before it is not known. G0 is the sample gap in which the
  // anchor was seen. Each later change, at time T with value V and sample gap G,
  // must satisfy, with D = T - T0 (all in seconds):
  //
  //   speed * (D * (1 - RATE_TOL) - G  - SLACK) <= V - V0
  //   V - V0 <= speed * (D * (1 + RATE_TOL) + G0 + SLACK)
  //
  // G and G0 are there because a change happens somewhere inside its gap.
  // A change outside these bounds, a step back, a hold longer than HOLD_MS, a
  // late sample, a pause, seek or stall of the video, or a new speed ends the
  // chain. Playback is proved once one chain has MIN_STEPS changes after its
  // anchor and V - V0 >= MIN_VIDEO_S. The proof ends with its chain: a later chain
  // has to prove playback again on its own.
  var MIN_VIDEO_S = 0.3;
  var MIN_STEPS = 3;
  var HOLD_MS = 750; // longest step (500) + longest timely gap (250)
  var RATE_TOL = 0.1;
  var SLACK_S = 0.05; // about one picture
  var EPS_S = 0.000001; // rounding of the subtraction only

  var MIN_CHECKED = 0.8; // share of the time in which a stall would have shown

  var HEADER = 't_ms,ctx_id,ctx_state,ctx_time,rate,frozen_ms,timely,stall,stopped,late_total,' +
    'late_resets,unreliable_ms,checked_pct,quality,' +
    'play,video_t,ready,buf_ahead,speed,dec,pcm,src,lead,anchor,ticks,failed,mark,event';

  // Pasted twice: the earlier run ends first.
  if (window.__foxClockDiag && typeof window.__foxClockDiag.stop === 'function') {
    window.__foxClockDiag.stop();
  }

  var timer = null;
  var rows = [];
  var dropped = 0;
  var st = null; // tracking state of the current context
  var cur = null; // last good snapshot
  var ctxCount = 0; // local context counter (ctx_id)
  var saidNone = false;
  var broken = false; // the previous sample failed: the next one counts as late
  var lateTotal = 0;
  var lateMax = 0;
  var lateResets = 0;
  var failCount = 0;
  var stalls = 0;
  var playStalls = 0;
  var clockStops = 0; // stopped clocks of contexts that were not running
  // Can this run show that there was no stall? Times in ms.
  var checkedMs = 0; // a stall ending here would have been confirmed
  var warmMs = 0; // timely, but the window was not long enough yet
  var unreliableMs = 0; // gaps before late samples
  var notRunningMs = 0; // the context was not running
  var segMs = 0; // timely running time since the last interruption
  var segN = 0;
  var stoppedAt = 0;
  var markLabel = '';
  var lastRowAt = 0;

  function now() {
    return window.performance && performance.now ? performance.now() : Date.now();
  }
  var t0 = now();

  function fix(n, d) {
    return typeof n === 'number' && isFinite(n) ? n.toFixed(d) : '';
  }
  function clean(v) {
    return String(v).replace(/[,"\r\n]+/g, ' ');
  }

  function bufferedAhead(video) {
    var b = video.buffered;
    var t = video.currentTime;
    var i;
    for (i = 0; i < b.length; i++) {
      if (b.start(i) <= t + 0.1 && b.end(i) >= t) return b.end(i) - t;
    }
    return 0;
  }

  // Counts the time since the last sample as checked, warm-up or unreliable.
  // s is null when the context is gone or replaced.
  function measureQuality(gap, late, s) {
    if (late) {
      unreliableMs += gap;
    } else if (!s || s.cs !== 'running' || st.cs !== 'running') {
      notRunningMs += gap;
    } else {
      segMs += gap;
      segN++;
      if (segMs >= STALL_MS && segN >= MIN_TIMELY) checkedMs += gap;
      else warmMs += gap;
      return;
    }
    segMs = 0;
    segN = 0;
  }

  function quality(at) {
    // Samples that are missing right now count too.
    var open = st ? at - st.at : 0;
    var bad = unreliableMs + (open > LATE_MS ? open : 0);
    var total = checkedMs + warmMs + bad;
    var share = total > 0 ? checkedMs / total : 0;
    return { bad: bad, total: total, share: share, ok: checkedMs > 0 && share >= MIN_CHECKED };
  }

  function verdict(q) {
    var pct = Math.floor(q.share * 100) + '% of ' + Math.round(q.total) + ' ms checked, ' +
      Math.round(q.bad) + ' ms unreliable, ' + lateResets + ' late window resets';
    if (stalls > 0) {
      return 'STALL CONFIRMED (' + pct + (q.ok ? ')' : '); there may be more: the measurement is unreliable');
    }
    if (!q.ok) return 'INCONCLUSIVE (' + pct + '): this does NOT show that there was no stall';
    return 'NO STALL CONFIRMED in the checked part (' + pct + '); nothing is known about the rest';
  }

  // Reads everything before any tracking state changes. Null without an engine.
  function snapshot() {
    var app = window.foxtendedSpeed;
    var e = app && typeof app.activeEngine === 'function' ? app.activeEngine() : null;
    var v;
    var s;
    if (!e || !e.ctx) return null;
    v = e.video;
    s = { ctx: e.ctx, cs: e.ctx.state, ct: e.ctx.currentTime, at: now() };
    s.vt = v ? v.currentTime : NaN;
    s.ready = v ? v.readyState : '';
    s.play = !!v && !v.paused && !v.ended && !v.seeking && v.readyState >= 3;
    s.ahead = v ? bufferedAhead(v) : NaN;
    s.speed = e.speed;
    s.dec = e.decoder ? e.decoder.state : 'none';
    s.pcm = e.pcm ? e.pcm.length : '';
    s.src = e.sources ? e.sources.size : '';
    s.lead = e.nextWhen - s.ct;
    s.anchor = e.anchorPending ? 1 : 0;
    s.ticks = e.clockTicks;
    s.failed = e.failed ? 1 : 0;
    return s;
  }

  function store(at, rate, text) {
    var s = st ? cur : null;
    var q = quality(at);
    var level = st ? (st.inPlay ? 2 : st.confirmed ? 1 : 0) : '';
    var line = [
      Math.round(at - t0),
      st ? st.id : 0,
      s ? s.cs : '',
      s ? fix(s.ct, 3) : '',
      fix(rate, 3),
      st ? Math.round(st.relMs + st.lateMs) : '',
      st ? st.timely : '',
      st && st.cs !== 'running' ? 0 : level,
      st && st.cs === 'running' ? 0 : level,
      lateTotal,
      lateResets,
      Math.round(q.bad),
      Math.floor(q.share * 100),
      q.ok ? 'ok' : 'low',
      s ? (s.play ? 1 : 0) : '',
      s ? fix(s.vt, 3) : '',
      s ? s.ready : '',
      s ? fix(s.ahead, 1) : '',
      s ? s.speed : '',
      s ? s.dec : '',
      s ? s.pcm : '',
      s ? s.src : '',
      s ? fix(s.lead, 3) : '',
      s ? s.anchor : '',
      s ? s.ticks : '',
      s ? s.failed : '',
      markLabel,
      clean(text)
    ].join(',');
    rows.push(line);
    if (rows.length > MAX_ROWS) {
      rows.shift();
      dropped++;
    }
    return line;
  }

  function event(text) {
    var at = now();
    store(at, NaN, text);
    console.warn('[clk] ' + Math.round(at - t0) + ' ms: ' + text);
  }

  // Ends the chain, and with it what the chain has proved.
  function breakChain() {
    st.proved = false;
    st.steps = 0;
    st.v0 = null;
  }

  // Follows the video over one timely interval; see "Proof of continuous playback".
  function followVideo(s, gap) {
    var dv = s.vt - st.vt;
    var sp = s.speed;
    var d;
    var adv;
    if (!s.play || !st.play || !(sp > 0) || !isFinite(sp) || sp !== st.speed || !isFinite(dv)) {
      breakChain();
      return;
    }
    if (st.v0 !== null && s.at - st.stepAt > HOLD_MS) breakChain();
    if (dv === 0) return;
    if (st.v0 !== null && dv > 0) {
      d = (s.at - st.v0At) / 1000;
      adv = s.vt - st.v0;
      if (adv >= sp * (d * (1 - RATE_TOL) - gap / 1000 - SLACK_S) &&
          adv <= sp * (d * (1 + RATE_TOL) + st.v0Gap / 1000 + SLACK_S)) {
        st.steps++;
        st.stepAt = s.at;
        st.playAdv += dv;
        if (st.steps >= MIN_STEPS && adv >= MIN_VIDEO_S - EPS_S) st.proved = true;
        return;
      }
    }
    // The first change, a jump, or a step back: a new anchor, no progress, no proof.
    st.proved = false;
    st.steps = 0;
    st.v0 = s.vt;
    st.v0At = s.at;
    st.v0Gap = gap;
    st.stepAt = s.at;
  }

  // Starts the confirmation window again at sample s.
  function restartWindow(s) {
    st.timely = 0;
    st.relMs = 0;
    st.lateMs = 0;
    st.playMs = 0;
    st.playAdv = 0;
    breakChain();
    st.confirmed = false;
    st.inPlay = false;
    st.frozenAt = s.ct;
  }

  function measured() {
    return 'reliable=' + Math.round(st.relMs) + 'ms late=' + Math.round(st.lateMs) +
      'ms playing=' + Math.round(st.playMs) + 'ms video+' + fix(st.playAdv, 2) + 's';
  }

  function endStall(reason) {
    if (!st.confirmed) return;
    event((st.cs === 'running' ? 'STALL END' : 'CLOCK STOP END') + ' ctx=#' + st.id + ' reason=' + reason + ' ' + measured());
  }

  function track(s) {
    var gap = s.at - st.at;
    var late = broken || gap > LATE_MS;
    var step = s.ct - st.ct;
    broken = false;
    measureQuality(gap, late, s);
    st.at = s.at; // counted: quality() must not add it again in an event row
    if (late) {
      lateTotal++;
      if (gap > lateMax) lateMax = gap;
    }

    if (s.cs !== st.cs) {
      endStall('state ' + st.cs + '->' + s.cs);
      restartWindow(s);
      event('CONTEXT STATE ctx=#' + st.id + ' ' + st.cs + '->' + s.cs);
    } else if (step !== 0) {
      endStall((step > 0 ? 'clock advanced' : 'clock went back') + ' step=' + fix(step, 3) +
        's lastgap=' + Math.round(gap) + 'ms' + (late ? ' (late: end time uncertain)' : ''));
      restartWindow(s);
      if (step < 0) event('CLOCK WENT BACK ctx=#' + st.id + ' step=' + fix(step, 3) + 's');
    } else if (late) {
      if (st.confirmed) {
        // Stays confirmed; the gap is no reliable time and no playback time.
        st.lateMs += gap;
        breakChain();
      } else {
        // Nothing seen before the gap may help to confirm a stall after it.
        if (st.timely > 0) lateResets++;
        restartWindow(s);
      }
    } else {
      st.timely++;
      st.relMs += gap;
      if (s.play && st.play) st.playMs += gap;
      followVideo(s, gap);
      if (!st.confirmed && st.relMs >= STALL_MS && st.timely >= MIN_TIMELY) {
        st.confirmed = true;
        if (s.cs === 'running') stalls++;
        else clockStops++;
        event((s.cs === 'running' ? 'STALL CONFIRMED' : 'CLOCK STOPPED (context not running)') +
          ' ctx=#' + st.id + ' state=' + s.cs + ' at=' + fix(st.frozenAt, 3) + ' ' + measured());
      }
      if (st.confirmed && !st.inPlay && st.playMs >= STALL_MS && st.proved) {
        st.inPlay = true;
        if (s.cs === 'running') playStalls++;
        event((s.cs === 'running' ? 'STALL DURING PLAYBACK' : 'NOT RUNNING DURING PLAYBACK') +
          ' ctx=#' + st.id + ' state=' + s.cs + ' ' + measured());
      }
    }

    st.ct = s.ct;
    st.cs = s.cs;
    st.vt = s.vt;
    st.play = s.play;
    st.speed = s.speed;
  }

  // The context is gone or replaced.
  function leaveContext(at, reason) {
    var gap = at - st.at;
    measureQuality(gap, broken || gap > LATE_MS, null);
    st.at = at; // counted: quality() must not add it again
    broken = false;
    endStall(reason);
  }

  function sample() {
    var s = snapshot();
    var rate;
    if (!s) {
      if (st) {
        leaveContext(now(), 'context gone');
        event('CONTEXT #' + st.id + ' GONE');
        st = null;
        cur = null;
      } else if (!saidNone) {
        event('NO ENGINE: play a video at a speed other than 1x');
      }
      broken = false;
      saidNone = true;
      return;
    }
    saidNone = false;
    if (!st || st.ctx !== s.ctx) {
      if (st) leaveContext(s.at, 'context replaced');
      broken = false;
      ctxCount++;
      st = {
        id: ctxCount, ctx: s.ctx, at: s.at, ct: s.ct, cs: s.cs, vt: s.vt, play: s.play, speed: s.speed,
        baseAt: s.at, baseCt: s.ct, rowAt: s.at, rowCt: s.ct
      };
      restartWindow(s);
      cur = s;
      lastRowAt = s.at;
      event('CONTEXT #' + st.id + ' state=' + s.cs + ' sampleRate=' + s.ctx.sampleRate +
        ' time=' + fix(s.ct, 3) + ' speed=' + s.speed);
      return;
    }
    cur = s;
    track(s);
    if (s.at - lastRowAt >= ROW_MS) {
      rate = (s.ct - st.rowCt) / ((s.at - st.rowAt) / 1000);
      st.rowAt = s.at;
      st.rowCt = s.ct;
      lastRowAt = s.at;
      console.log('[clk] ' + store(s.at, rate, ''));
    }
  }

  function onTimer() {
    try {
      sample();
    } catch (err) {
      broken = true;
      failCount++;
      if (failCount <= MAX_FAIL_LOGS) {
        event('SAMPLE FAILED ' + (err && err.message ? err.message : err));
      }
    }
  }

  window.__foxClockDiag = {
    mark: function (label) {
      if (timer === null) return 'stopped: mark not recorded';
      markLabel = clean(label);
      event('MARK ' + markLabel);
      return 'marked ' + markLabel;
    },
    status: function () {
      var q = quality(timer === null ? stoppedAt : now());
      return {
        verdict: verdict(q),
        measurementOk: q.ok,
        running: timer !== null,
        ctxId: st ? st.id : 0,
        contextsSeen: ctxCount,
        ctxState: st ? st.cs : 'none',
        ctxTime: st ? st.ct : null,
        avgRate: st && st.at > st.baseAt ? (st.ct - st.baseCt) / ((st.at - st.baseAt) / 1000) : null,
        // Only a clock that stands although the context says it runs.
        stallOpen: !!st && st.confirmed && st.cs === 'running',
        clockStopOpen: !!st && st.confirmed && st.cs !== 'running',
        stalls: stalls,
        playbackStalls: playStalls,
        clockStops: clockStops,
        checkedPct: Math.floor(q.share * 100),
        checkedMs: Math.round(checkedMs),
        warmupMs: Math.round(warmMs),
        unreliableMs: Math.round(q.bad),
        notRunningMs: Math.round(notRunningMs),
        lateCallbacks: lateTotal,
        lateMaxMs: Math.round(lateMax),
        lateWindowResets: lateResets,
        sampleFailures: failCount,
        rows: rows.length,
        rowsDropped: dropped
      };
    },
    csv: function () {
      return HEADER + '\n' + rows.join('\n');
    },
    stop: function () {
      if (timer === null) return 'already stopped';
      window.clearInterval(timer);
      timer = null;
      stoppedAt = now();
      console.log('[clk] STOPPED ' + verdict(quality(stoppedAt)));
      return 'stopped';
    }
  };

  console.log('[clk] ' + HEADER);
  timer = window.setInterval(onTimer, SAMPLE_MS);
  onTimer();
}());
