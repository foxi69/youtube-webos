# AGENTS.md

Instructions for AI coding agents (Claude Code, Codex, Copilot, Cursor and the like) and for the people who use
them on this repository. If you report a bug, open a pull request or test a build with the help of an AI tool,
read this first. Most of it holds for work done without AI too.

I maintain this app alone, in my free time. Every issue and pull request costs me reading and checking, and so
does every review round. The rules below keep that cost low and the app working on TVs I cannot test myself.

## The short version

- **You are responsible for what your tool writes.** Read every line before you send it. Don't send code you
  cannot explain, or test results you did not see yourself.
- **Never invent results.** "Tested on the TV" means you ran it on a TV and saw it work. Say what you checked
  and what you did not.
- **One problem per issue, one topic per pull request.** Small and focused gets merged; a sweeping rewrite does
  not.
- **English everywhere** on GitHub: issues, pull requests, commits, code comments, docs.
- **Bugs come before features.** A feature request may wait while reported bugs are open.
- **Security problems go privately** through the Security tab ([SECURITY.md](SECURITY.md)), never in a public
  issue.

## What this app is

YouTube Foxtended is a userscript injected into YouTube's TV web app (`youtube.com/tv`) on LG webOS TVs. It
runs on every webOS from **webOS 3 (Chromium 38)** to **webOS 26**, as **one Babel-built ES5 package** with
the app id `io.github.foxi69.foxtended`. There is one `.ipk` for every TV: no legacy or "webOS 22+" build.

What this means for any change:

- YouTube's markup, data and internal globals change without notice. Code must survive missing elements,
  undefined data and odd page states, and must never break YouTube's own features.
- The oldest TVs have a Chromium 38 engine and about 1 GB of memory. Syntax is compiled down by Babel, but
  **APIs are not**: anything newer than Chromium 38 must be polyfilled in `src/polyfills.js` or guarded.
- TVs are slow. Per-frame work, full DOM scans, mutation callbacks and timers all cost visible time.

## Reporting a bug

Use the **Bug report** form: [new issue](https://github.com/foxi69/youtube-webos/issues/new/choose). Blank
issues are off on purpose. Check the [open issues](https://github.com/foxi69/youtube-webos/issues) first.

A report that gets fixed fast has:

1. **The app version**, as the settings show it under *App* (Green button). A test build shows its commit in
   brackets, for example `1.0.0 (a1b2c3d)`.
2. **The webOS version** (*TV Settings → General → About This TV*) and, if you can, the TV model.
3. **What happens and what you expected**, in a few sentences. A phone video or a screenshot helps a lot.
4. **The shortest steps** that make it happen, with **a link to a video** where it happens and roughly **the
   time** in the video.
5. **The settings you changed** from their defaults. Many problems only show with one option on.
6. Whether it **still happens after closing the app fully** and starting it again.
7. Whether **another YouTube app** is installed on the TV (YouTube's own, an older version of this app, another
   ad-free app). Several of them share storage on the TV.

If an AI tool helped you write the report:

- Describe what **you saw on your TV**, not what the tool guesses the cause is. A guess is welcome when it is
  marked as one ("maybe it is X, because Y").
- Keep it short. Don't paste long generated analyses, stack traces from another app, or code that was not
  run against this app.
- Don't uninstall another YouTube app just to test: uninstalling it can sign you out of this one and clear its
  settings.
- Answer follow-up questions yourself, from the TV. A report whose questions stay open for weeks gets closed.

## Asking for a feature

Use the **Feature request** form. Check the [settings list](README.md#%EF%B8%8F-settings) first: it may already
exist under another name. One idea per issue. Say what you want to do on the TV, what gets in the way today, and
which TVs it is for.

## Before you change code

1. **Open an issue first** for anything bigger than a small fix, and wait for an answer. Some ideas have
   already been tried and dropped, and some depend on decisions I have already made (see
   [Settled decisions](#settled-decisions)).
2. Look at the remote branches (`git branch -r`) and closed pull requests too: an "obvious" idea may be there
   already, tried and dropped.
3. Read the module you change and its tests in `bench/` before you edit anything.

## Repository map

| Path | What is there |
|---|---|
| `src/` | The app. `userScript.js` loads the modules; `config.js` holds every setting and its storage; `settings-data.js` and `settings-panel.js` build the settings panel. |
| `src/polyfills.js` | Polyfills for Chromium 38 (webOS 3). Check here before you use an API. |
| `src/hooks/` | Low-level hooks (fetch, JSON, MediaSource buffer limit). |
| `src/speed/` | Playback speed: the MediaSource hook and the app's own audio engine. |
| `src/dearrow/`, `src/sponsorblock*.js`, `src/return-dislike.js` | The SponsorBlock, DeArrow and Return YouTube Dislike integrations. |
| `bench/` | Behaviour tests (`*-test.cjs`), the test harness (`harness.cjs`), smoke tests in real Chromium, the mutation sweep. |
| `tools/` | Release, deploy and fork-watch scripts. |
| `assets/appinfo.json` | The webOS app manifest. |
| `docs/` | The project website (GitHub Pages). |
| `homebrew/`, `repo.json`, `repo-webos22.json` | The Homebrew Channel listings. Release automation writes these: don't edit them by hand. |
| `.github/` | Workflows, issue forms, release notes text. |
| `CHANGELOG.md` | User-facing changes, under `## [Unreleased]` until a release. |

## Building

Node.js `^22.18 || >=23.6` (CI uses Node 26).

```sh
npm ci                        # or npm install
npm run build                 # production bundle in dist/
npm run package               # dist/io.github.foxi69.foxtended_<version>_all.ipk
```

On Windows, `build-local.cmd` does all three. Other builds:

- `npm run build:dev`: unminified, for reading stack traces.
- `npm run build:perf`: with the developer performance monitor (`src/perf_mon.js`); never ship it.

### A test build for someone else

When a reporter is asked to try a fix, build the branch with its commit in the version, so their settings
screen says exactly which build they run:

```sh
FOXTENDED_BUILD=$(git rev-parse --short HEAD) npm run build
npm run package
```

On Windows PowerShell: `$env:FOXTENDED_BUILD = (git rev-parse --short HEAD); npm run build; npm run package`.

Zip the `.ipk` (GitHub does not take `.ipk` attachments) and attach it to the issue with: the branch or pull
request, the commit, what it changes, and exactly what to try. Ask for the version string from the settings in
the answer. Never attach a build of code that is not pushed to a public branch.

### On a TV

The [Development TV setup](README.md#development-tv-setup) section of the README sets up the webOS CLI. Then:

```sh
npm run deploy                                             # install the built package
npm run launch                                             # start it
npm run launch -- -p '{"contentTarget":"v=VIDEO_ID"}'      # start straight into a video
npm run inspect                                            # Chrome DevTools for the app
```

## Testing

```sh
npm test                      # builds the app and runs every bench test (bench/ci.sh)
npm run lint                  # ESLint over src, bench and tools: npm test does NOT lint, CI does
npm run typecheck             # the few .ts files
npm run coverage              # the tests under c8, unminified, with the page already loaded
```

Run all three of `npm test`, `npm run lint` and `npm run typecheck` before every push. A pull request with a
red CI is not reviewed.

The layout is checked too: two-space indent, no doubled spaces, no stray blank lines. `npm run lint -- --fix`
puts it right. `src/vendor` keeps its authors' layout.

One test on its own, against the built bundle:

```sh
npm run build
node bench/<name>-test.cjs dist/webOSUserScripts/userScript.js legacy   # as an old TV
node bench/<name>-test.cjs dist/webOSUserScripts/userScript.js modern   # as a new one
```

`bench/ci.sh` shows which tests take which flavour. Most tests run the real bundle in jsdom with a fake player,
so they test what ships, not the source.

### Writing tests

Every change to behaviour comes with a test, and **the test must fail without your change**. Check that: put
the old code back (`git show HEAD:src/x.js > src/x.js`), run the test, see it fail, restore. Then:

- **Assert exact values**, not "was called" or a count. Check the precondition first (the player is attached,
  the handler ran), so a test cannot pass because nothing happened.
- **A "nothing happens" case needs a control** in the same run that shows the code does act.
- **No real clocks.** Call `stepTime()` (`bench/harness.cjs`) before the first page: `wait()` and `until()` then
  move a clock instead of waiting. Or hold a timer and fire it by hand. A `wait()` that a slow CI
  machine can turn into a pass or a fail is a bug in the test.
- **Stand-ins must behave like the real thing**, including the awkward parts: a fake `localStorage` that
  refuses `setItem` must refuse plain assignment too; a fake `EventTarget` must not call a listener added during
  the dispatch (Node's does, browsers don't).
- **Cover both builds** (legacy and modern) and both sides of every option the code reads.
- **Never wrap assertions in `try/catch`**, and route every error in a harness to its cleanup.

### Mutation sweep

`bench/mutants.json` lists small breaks of the source (a guard dropped, a condition turned round), each of which
some test must catch:

```sh
node bench/mutation-sweep.cjs --only some-id     # one mutant
node bench/mutation-sweep.cjs                    # all of them: slow
```

When you change code that a mutant targets, its `from` text must still occur **exactly once** in its file.
Retarget the mutant; never delete it silently. A mutant that survives is a gap in the tests.

### Old TVs without an old TV

webOS 3 and 4 behaviour can be checked in desktop Chromium **38** and **53** builds (Chromium's snapshot
archive), on a local test page only:

- Start them with a throwaway `--user-data-dir` and `--host-resolver-rules="MAP * 127.0.0.1"`, so the old browser
  reaches nothing on the internet.
- Compile what the page runs to ES5 (`@babel/preset-env`, target `chrome 38`): raw source does not parse there.
- These builds have no H.264: use VP8 WebM, for example from ffmpeg.
- Chromium 38 has no global `SourceBuffer`, and `timestampOffset`/`duration` are plain data properties on the
  instances there. In 53 they are accessors on the prototype.

Say in the pull request which versions you ran and what came out.

### On a real TV

If you test on your own TV with DevTools (`npm run inspect`):

- **Back up every `localStorage` key first** (the app's `foxtended-*` keys and YouTube's `yt.*` keys) and
  restore them afterwards. Compare against the backup at the end.
- **Test playback as a guest** ("Watch as guest" on the account picker): what you play goes into the account's
  watch history and cannot be taken back.
- **Never send account feedback** (Not interested, Don't recommend this channel, Subscribe) from a test.
- **Read the focus before every Enter** a script sends, and **stop the script at the first failed step**. An
  Enter on the wrong item acts on a real account.
- **Never inject code before the page loads** (`Page.addScriptToEvaluateOnNewDocument`, a `JSON.parse`
  wrapper, an accessor on a global). It has once made YouTube delete the TV's account list.
- `Page.captureScreenshot` shows the UI, not the video plane (white during playback). Pause the video for a
  picture of the player bar.
- Leave LAN addresses, account names and device keys out of anything you commit or post.

## Code rules

- **Compatibility.** Babel compiles the syntax of everything in `src/`, so modern syntax is fine there. It adds
  no APIs: every API must exist on Chromium 38, be polyfilled in `src/polyfills.js`, or be guarded. Code that
  runs outside the bundle (a test page for an old Chromium) must be compiled to ES5 itself.
- **YouTube integration.** Handle missing elements, `undefined` data, unexpected page states and SPA navigation.
  Prefer YouTube's data over its markup; avoid brittle selectors. Guard everything that throws on outside data
  (`JSON.parse`, `decodeURIComponent`, null entries).
- **Lifecycle.** Remove listeners, observers, intervals and timeouts when the page or feature they belong to is
  gone. Use a generation token for async work, so a late answer after a navigation or reset is dropped.
- **Performance.** No work per frame unless it must be; no full DOM scans in mutation callbacks; cache lookups;
  debounce what fires often.
- **Network.** Every request can fail, time out or return garbage. A failed SponsorBlock, DeArrow or Return
  YouTube Dislike request must leave YouTube working as before.
- **No silent drops.** A failure is logged or retried a bounded number of times, never swallowed so a feature
  quietly stops.
- **Gate by context.** A feature that only makes sense on the watch page, outside live streams or in one mode
  checks for it.
- **Settings.** A new setting gets its default in `config.js`, a row in the panel, a line in the README's
  settings list and a CHANGELOG entry. Names use `foxtended`, never `ytaf`.
- **Comments** explain why, not what. Keep them true when the code changes.
- **No new dependencies** for something a few lines can do. The package runs on 1 GB TVs.

### Settled decisions

Please don't send pull requests that undo these; they were tried or decided for a reason:

- **No settings migration.** A renamed or reworked setting starts at its default; the old stored value is not
  carried over, and the CHANGELOG says so.
- **`"trustLevel": "netcast"` stays** in `assets/appinfo.json`. Without it the app cannot tell the webOS version.
  Typing on a physical keyboard (#115) needs another way.
- **One app id and one package** (`io.github.foxi69.foxtended`) for every TV.
- **A quality picked by hand in YouTube's menu wins** over *Force Max Quality* for that video, and does not switch
  the setting off.
- **The app is not a fork of webOS YouTube AdFree any more.** Nothing refers to that name, apart from the credits
  the GPL asks for.

## Pull requests

1. **Fork, branch from `main`**, one topic per branch. Keep it rebased or merged with `main`.
2. **Commit messages in English**: a short subject line, then a body that says what was wrong and why the change
   fixes it. Put measurements and test results in the body or the pull request: they outlive local notes.
3. **Open it as a draft** while you still work on it; mark it ready when it is done, tested and CI is green.
4. **The description** says:
   - what was wrong or missing, and `Fixes #N` for the issue;
   - what the change does;
   - **how it was tested**: the tests added (and that they fail without the change), `npm test`, lint, and on
     which TV or old Chromium, if any. Say what was not tested;
   - **whether an AI tool helped**, and what you checked yourself. Say it once, in the description: leave
     tool-made trailers and banners ("Generated with ...", AI `Co-Authored-By` lines) out of commits and
     pull request texts.
5. **CHANGELOG.md**: add a line under `## [Unreleased]`, in the right group (`Added`, `Changed`, `Fixed`), in
   plain words a viewer understands. Name settings as the panel does, in italics, with their topic: *Thumbnail
   size* (*Settings, Appearance*). Don't touch released sections.
6. **Don't** bump versions, edit `repo.json`, `repo-webos22.json`, `homebrew/` or release notes, or change
   workflows in a feature pull request: releases are automated and published only after a TV test.

### Review

- **CodeRabbit** reviews every ready pull request automatically (assertive profile). Its free plan allows about
  **one review an hour for the whole repository**, so don't ask for reviews over and over: push your fixes
  together.
- **Answer every thread**: with the commit that fixes it, or with your reasons if you think it is wrong. Check
  each finding against the code yourself; neither agree nor disagree blindly.
- **Don't resolve review threads yourself.** CodeRabbit closes a thread once it sees the fix.
- After a fix, run the tests again: a fix that breaks another case is common.
- I merge once the head commit has a clean CodeRabbit review, CI is green, and the change has been tried on a
  TV where it matters. A pull request whose open questions stay unanswered for weeks gets closed.

## Releases

Releases are mine. Every push to `main` refreshes a draft release; I test its `.ipk` on the TV and only then
publish it. The details are in the README's [maintainer section](README.md#releases). Contributors don't need to
do anything for a release.

## Writing on GitHub

- English, short, specific. Say what you saw, what you did and what you did not do.
- Be kind to reporters: most are not developers. Ask one clear question at a time.
- Quote the version, the commit and the TV whenever you give a result.
- Don't paste long AI output. Summarise it, and keep only what you checked.
