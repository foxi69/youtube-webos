#!/usr/bin/env bash
# The CI test run: builds the app and runs every bench test that checks
# behaviour. Each test exits non-zero on a failure, which stops the run.
#
#   npm test            release builds (minified)
#   npm run coverage    the same under c8, with unminified, source-mapped builds,
#                       and with the page already loaded when the bundle runs (--late)
#
# Also tools/fork-watch-test.py and tools/build-repo-test.py (Python; skipped
# without it, outside CI).
#
# Left out: the timing benches (hook-bench, panel-bench, module-hotpath-bench,
# emoji-amplify-test), which measure rather than pass or fail.
set -euo pipefail
cd "$(dirname "$0")/.."

node bench/lifecycle-audit-test.cjs
node bench/mutation-sweep-test.cjs
node bench/site-live-test.cjs
node bench/emoji-clean-test.mjs

B=dist/webOSUserScripts/userScript.js
env=()
for arg in "$@"; do
  case "$arg" in
    --coverage)
      env=(--env coverage)
      # Names the bundle the tests eval, so c8 can map it back to src/.
      export NODE_OPTIONS="${NODE_OPTIONS:-} --require ./bench/coverage-preload.cjs"
      ;;
    --late)
      # The page already loaded when the bundle runs, as on a TV
      # (bench/late-injection-preload.cjs).
      export NODE_OPTIONS="${NODE_OPTIONS:-} --require ./bench/late-injection-preload.cjs"
      ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

build() { echo "=== build $*"; npx webpack --mode=production --stats errors-warnings "${env[@]}" "$@"; }
# The tests run side by side, CI_JOBS at a time (the number of CPUs by
# default; CI_JOBS=1 runs them one after another): `run` queues one, `flush`
# runs the queue and waits, before each build replaces the bundle the queued
# tests read. Each test's last line is printed in queue order, with its time;
# on a failure its FAIL lines too, with the line under each, so the CI log
# says which case failed.
JOBS="${CI_JOBS:-$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2)}"
queue=()
run() { queue+=("$*"); }
flush() {
  [ ${#queue[@]} -eq 0 ] && return 0
  local dir i status=0
  dir="$(mktemp -d)"
  for i in "${!queue[@]}"; do
    while [ "$(jobs -rp | wc -l)" -ge "$JOBS" ]; do wait -n || true; done
    (
      set +e
      read -r -a args <<< "${queue[$i]}"
      start=$SECONDS
      node "bench/${args[0]}.cjs" "${args[@]:1}" > "$dir/$i.out" 2>&1
      echo "$? $((SECONDS - start))" > "$dir/$i.rc"
    ) &
  done
  wait
  for i in "${!queue[@]}"; do
    local name="${queue[$i]%% *}" rc secs
    read -r rc secs < "$dir/$i.rc"
    echo "--- $name (${secs}s)"
    grep -v '^[[:space:]]*$' "$dir/$i.out" | tail -n 1
    if [ "$rc" -ne 0 ]; then
      grep -A1 '^FAIL' "$dir/$i.out" || tail -n 20 "$dir/$i.out"
      status=1
    fi
  done
  rm -rf "$dir"
  queue=()
  return "$status"
}

# tools/fork-watch.py and the repo.json steps of build_repo.yml with GitHub's
# API faked. They need Python 3: without it they are skipped, except in CI,
# where that is a failure.
python_test() {
  echo "--- $1"
  local py=""
  for candidate in python3 python; do
    # On Windows, "python3" can be a stub that only offers to install Python.
    if command -v "$candidate" >/dev/null 2>&1 &&
      "$candidate" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' >/dev/null 2>&1; then
      py="$candidate"
      break
    fi
  done
  if [ -z "$py" ]; then
    if [ -n "${CI:-}" ]; then
      echo "FAIL no Python 3 for tools/$1.py"
      return 1
    fi
    echo "skipped: no Python 3"
    return 0
  fi
  local out status=0
  out="$("$py" "tools/$1.py" 2>&1)" || status=$?
  printf '%s\n' "$out" | grep -v '^[[:space:]]*$' | tail -n 1
  if [ "$status" -ne 0 ]; then
    printf '%s\n' "$out" | grep -A1 '^FAIL' || printf '%s\n' "$out" | tail -n 20
    return "$status"
  fi
}

python_test fork-watch-test
python_test build-repo-test
# perf_mon is a dev tool, not part of the app, and not measured. Before the
# app's own build, so that dist/ is left with the app in it.
if [ ${#env[@]} -eq 0 ]; then
  build --env perf
  run perfmon-test "$B" legacy
  flush
fi
build
run polyfill-conformance
run luna-release-test
run launch-test
run release-bump-test
run release-notes-test
run appinfo-test
run harness-test
run fox-clock-diag-test
run yt-tv-snapshot-test
run smoke "$B" legacy
run webos-version-test "$B" legacy
run adblock-test "$B" legacy
run new-features-test "$B"
run dependency-test "$B"
run dislike-timing-test "$B" legacy
run module-behaviour-test "$B"
run panel-test "$B"
run per-account-test "$B"
run feed-features-test "$B"
run video-formats-test "$B" legacy
run settings-backup-test "$B" legacy
run caption-style-test "$B" legacy
run subtitle-look-test "$B" legacy
run oled-gradients-test "$B" legacy
run speed-remember-test "$B" legacy
run sponsorblock-extras-test "$B" legacy
run audio-only-test "$B" legacy
run queue-shelf-test "$B" legacy
run queue-keys-test "$B" legacy
run open-page-test "$B" legacy
run shorts-leave-test "$B" legacy
run shorts-frame-test "$B" legacy
run next-short-test "$B" legacy
run live-chat-look-test "$B" legacy
run early-browse-test "$B" legacy
run pivot-filters-test "$B"
run settings-reset-test "$B"
run clear-player-data-test "$B"
run upstream-fixes-test "$B"
run preview-handover-test "$B"
run dearrow-test "$B" legacy
run ai-label-test
run most-replayed-test
run speed-audio-offer-test
run speed-restore-test
run speed-keep-state-test
run speed-reload-state-test "$B" legacy
run speed-legacy-decoder-test
run speed-core-test
run speed-button-test
run speed-engine-test
run speed-mse-test
run speed-quick-test
run speed-quick-player-test "$B" legacy
run buffer-limit-test
run speed-legacy-install-test "$B"
run speed-preview-test "$B"
run whats-new-test "$B"
run guide-fit-test "$B"
run keyboard-search-test "$B"
run ai-filter-test "$B" legacy
run emoji-loop-test "$B" 40
run force-codec-test "$B"
run screensaver-test "$B"
run quality-tag-test "$B"
run watch-time-test "$B"
run search-filter-test "$B"
run sponsorblock-labels-test "$B"
run sponsorblock-skip-test "$B" legacy
run panel-nav-test "$B" legacy
run fetch-hook-test "$B" legacy
run most-replayed-bundle-test "$B" legacy
run preview-fix-test "$B" legacy
run search-over-video-test "$B" legacy
run screensaver-cases-test "$B" legacy
run subtitle-translate-test "$B" legacy
run auto-login-test "$B" legacy
run whos-watching-test "$B" legacy
run about-test "$B" legacy
run launch-params-test "$B" legacy
run clock-test "$B" legacy
run menu-dim-test "$B" legacy
run tile-size-test "$B" legacy
run sponsorblock-bar-test "$B" legacy
run sponsorblock-lifecycle-test "$B" legacy
run dislike-panel-test "$B" legacy
run keyboard-search-cases-test "$B" legacy
run math-letters-test
run viewer-presses-test
run adblock-cases-test "$B" legacy
run shortcut-actions-test "$B" legacy
run comments-at-end-test "$B" legacy
run page-bridge-test "$B" legacy
run comments-fix-test "$B" legacy
run rows-ahead-test "$B" legacy
run settings-dependencies-test "$B" legacy
run settings-keyboard-test "$B" legacy
run lang-settings-fix-test "$B" legacy
run app-quality-fix-test "$B" legacy
run emoji-font-test "$B" legacy
run ai-filter-cases-test "$B" legacy
run speed-uninstall-test
run speed-cases-test "$B" legacy
run thumbnail-quality-test "$B" legacy
run video-quality-cases-test "$B" legacy
run dearrow-cases-test "$B" legacy
run low-memory-style-test "$B"
run review-fixes-test "$B"
run search-font-test "$B"
run scroll-titles-test "$B"
run preview-autoopen-test "$B"
run preview-end-test "$B" legacy
run preview-countdown-test "$B"
run preview-history-test "$B" legacy
run watched-bar-test "$B" legacy
run page-store-test "$B" legacy
run show-hidden-test "$B" legacy
run app-exit-test "$B" legacy

# The same bundle again as webOS 22 and newer run it.
M="$B"
run modern-smoke "$M"
run webos-version-test "$M" modern
# A newer TV takes other paths (no polyfills, emoji font or buffer limit), so
# the bundle tests run in a Chrome 87 environment (webOS 22) too. Left out:
# dependency-test (the emoji fix), speed-legacy-install-test and
# emoji-loop-test, which are about webOS 3 and 4.
for t in smoke adblock-test panel-test module-behaviour-test upstream-fixes-test \
  new-features-test feed-features-test video-formats-test settings-backup-test caption-style-test subtitle-look-test oled-gradients-test speed-remember-test sponsorblock-extras-test audio-only-test queue-shelf-test queue-keys-test open-page-test shorts-leave-test next-short-test live-chat-look-test shorts-frame-test early-browse-test dislike-timing-test per-account-test \
  pivot-filters-test settings-reset-test clear-player-data-test preview-handover-test speed-preview-test \
  whats-new-test guide-fit-test keyboard-search-test screensaver-test quality-tag-test \
  watch-time-test search-filter-test low-memory-style-test review-fixes-test \
  search-font-test scroll-titles-test preview-autoopen-test preview-end-test preview-countdown-test preview-history-test watched-bar-test sponsorblock-skip-test \
  panel-nav-test fetch-hook-test most-replayed-bundle-test preview-fix-test search-over-video-test \
  screensaver-cases-test subtitle-translate-test auto-login-test about-test \
  launch-params-test clock-test menu-dim-test tile-size-test sponsorblock-bar-test sponsorblock-lifecycle-test \
  dislike-panel-test keyboard-search-cases-test adblock-cases-test shortcut-actions-test \
  page-bridge-test comments-fix-test rows-ahead-test settings-dependencies-test settings-keyboard-test lang-settings-fix-test app-quality-fix-test \
  emoji-font-test ai-filter-cases-test speed-cases-test thumbnail-quality-test \
  video-quality-cases-test dearrow-cases-test \
  whos-watching-test comments-at-end-test page-store-test show-hidden-test app-exit-test; do
  run "$t" "$M" modern
done
run dearrow-test "$M" modern
run ai-filter-test "$M" modern
run quality-reload-test "$M"
run speed-reload-state-test "$M" modern
run speed-quick-player-test "$M" modern
run handover-quality-test "$M"

flush

echo "=== all tests passed"
