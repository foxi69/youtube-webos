# Audio clock diagnostic (`fox-clock-diag.js`)

At a speed other than 1×, the app plays the sound itself and times it by the clock of an `AudioContext`
(`ctx.currentTime`). This script records whether that clock ever stands still while the context says it is
`running`: a **clock stall**. It only observes. It makes no sound, writes nothing to the engine or the video, and
fixes nothing.

> **The Node tests do not prove that a real webOS `AudioContext` clock stall happens.** They run the script against
> a simulated clock and only show that it counts and reports correctly. Whether a TV has the stall can only be
> answered by a measurement on a real TV.

## Before you start

- Set up the TV as in the README's [Development TV setup](../README.md#development-tv-setup), with the app installed.
- Watch as a guest: what you play goes into the account's watch history. See also *On a real TV* in
  [AGENTS.md](../AGENTS.md).
- Write down the app version, the webOS version and the TV model.

## 1. Load the script

1. Start the app, then open its DevTools on the computer: `npm run inspect`.
2. Play a video and set a speed other than 1×, for example 1.5×. At 1× there is no engine to watch.
3. Paste the whole of `bench/fox-clock-diag.js` into the **Console** and press Enter. If Chrome refuses to paste,
   type `allow pasting` first.

Paste it only once the page has loaded; never inject it before the page loads. A reload of the page or a restart
of the app ends the script and loses its data: export first, then paste it again. Pasting it a second time in
the same page stops the earlier run and starts from zero.

The console now gets one `[clk]` line a second, and a warning for each event. `NO ENGINE` means that no video
plays through the app's own audio engine yet; the script goes on waiting for one.

## 2. Check its state

```js
__foxClockDiag.status()
```

| Field | Meaning |
|---|---|
| `running` | The script is sampling. |
| `ctxId`, `ctxState` | The context it watches now; `0` and `none` without an engine. |
| `verdict` | The result so far, in words. |
| `measurementOk`, `checkedPct` | Whether at least 80% of the time was measured well enough to show a stall. |
| `stalls`, `playbackStalls` | Confirmed stalls, and those of them proved to be during playback. |
| `clockStops` | Clocks that stood while the context was *not* running, for example `suspended`. Not a stall. |
| `sampleFailures` | Should be `0`. |

The verdict is one of:

- `STALL CONFIRMED`: the clock stood for at least 1 s of reliable samples in a running context.
- `NO STALL CONFIRMED in the checked part`: none in the part that was measured; nothing is known about the rest.
- `INCONCLUSIVE`: too little was measured. This does **not** show that there was no stall. It is normal for the
  first few seconds.

## 3. Mark what you do

```js
__foxClockDiag.mark('seek +10 s')
```

Do this right before each action, and whenever you hear or see the problem (`mark('sound gone')`). The mark gets
its own row, and its label stays in the `mark` column until the next one. Commas, quotes and line breaks in it
become spaces.

## 4. What to measure

- One thing at a time: one video, one speed, and first **5 to 10 minutes of undisturbed playback** as a baseline.
- Then the situations in which the sound has failed, each after a `mark()`: seeks (single, and several quick ones),
  pause and resume, a change of speed, the next video, buffering.
- Leave some 10 s between actions. A stall shows only after 1 s of a frozen clock, and the measurement needs 1 s
  to warm up again after every interruption.
- Note what you **hear and see** at the time. The script cannot tell whether the sound was audible.
- Keep the app in the foreground and leave the DevTools **Performance** and **Memory** recordings off: they slow
  the TV down and cause late samples.
- Repeat a run that shows a stall, and do one with the same steps at another speed.
- The script keeps the last 7200 rows, about two hours. Export before that; `rowsDropped` in `status()` should be `0`.

## 5. Export the CSV

Stop first (step 6) for a final state, or export while it runs. In the DevTools console:

```js
copy(__foxClockDiag.csv())
```

`copy()` is a DevTools helper that puts the text on the computer's clipboard. Paste it into a text file and save it as
`.csv`. If `copy` is not there, `console.log(__foxClockDiag.csv())` prints it for copying by hand.

Export the status the same way, as `.json`:

```js
copy(JSON.stringify(__foxClockDiag.status(), null, 2))
```

## 6. Stop

```js
__foxClockDiag.stop()
```

This ends the script's timer and prints the verdict. `status()` and `csv()` still work until the page is reloaded.

## What to look at

Events, in the `event` column:

| Event | Meaning |
|---|---|
| `STALL CONFIRMED` | The clock stands in a running context. |
| `STALL DURING PLAYBACK` | The same, with the video proved to be moving on. **The most important one.** |
| `STALL END` | How it ended (`reason`), and for how long the clock was frozen (`reliable`, `late`). |
| `CLOCK STOPPED`, `NOT RUNNING DURING PLAYBACK`, `CLOCK STOP END` | The clock stands because the context is not running: another problem than a stall. |
| `CONTEXT STATE` | The context changed its state. |
| `CLOCK WENT BACK` | The clock jumped back; it never should. |
| `CONTEXT #n`, `CONTEXT #n GONE` | A new engine, or none any more (a new video, a new speed, back to 1×). |
| `SAMPLE FAILED` | The script could not read the engine. Report it. |

Columns:

| Column | Meaning |
|---|---|
| `ctx_time`, `rate` | The audio clock, and how fast it runs. About `1.000` whatever the playback speed; `0.000` is a frozen clock. |
| `stall` | `0` none, `1` confirmed, `2` confirmed during playback. `stopped` is the same for a context that is not running. |
| `frozen_ms`, `timely` | How long the clock has stood, and the timely samples that saw it. |
| `ctx_state`, `play`, `video_t`, `ready`, `buf_ahead` | Whether the context runs, and whether the video plays and has data. |
| `late_total`, `unreliable_ms`, `checked_pct`, `quality` | How far to trust the measurement. With `quality` = `low`, a missing stall means nothing. |
| `lead`, `src`, `pcm`, `dec`, `anchor`, `ticks`, `failed` | The engine: sound planned ahead (s), sources playing or planned, decoded blocks, the decoder's state, waiting for the video to move, its ticks since the video's time last changed, failed. |

No sound while `rate` stays near `1.000` and `stall` is `0` points away from a clock stall: look at the engine columns
then.

## Share the result

Attach to the issue, in a zip:

1. the whole `.csv`, not an extract: the rows before an event matter as much as the event;
2. the `.json` of `status()`;
3. the app version with its commit, the webOS version and the TV model;
4. the video link, its codecs if you know them (*Stats for nerds*), and the speed;
5. what you did, in order, and what you heard and saw at which mark.

The CSV holds no account name, address or video title, only times, states and your own marks: keep private things out
of those. Report an `INCONCLUSIVE` run as such, not as "no stall".

## Working on the script

It is pasted as it is, without Babel, so it must stay ES5. Its tests:

```sh
node bench/fox-clock-diag-test.cjs
```

`npm test` runs them too.
