/**
 * The webOS version matrix: the bundle loaded with the user agent of each webOS generation it serves,
 * checking the branches that depend on the version (src/webos-utils.js and its callers): the cast block and
 * its panel option (webOS 25 and newer), the legacy emoji fix and the buffer limit (webOS 4 and older), and
 * a platform year past the table (2026 -> 26, not the simulator fallback).
 *
 *   node bench/webos-version-test.cjs <bundle> legacy   webOS 3, 4, 5, 6 and the simulator
 *   node bench/webos-version-test.cjs <bundle> modern   webOS 22-26, webOS 25 and 26 by
 *                                                        firmware version, the simulator
 *
 * Also, read from the bundle itself: which console lines its outermost function prints. From Chromium 79 on
 * (webOS 6) such a line has the whole bundle parsed once more, so only the one for webOS 3 and 4 may stand
 * there.
 *
 * A legacy run has the Chrome 38 environment, a modern one the Chrome 87 one; each page gets the user agent
 * of its row in the matrix.
 */
const { parseSync } = require('@babel/core');
const { createReporter, flavorFromArgs, readBundle, bootPage, wait, stepTime, settingRows } = require('./harness.cjs');

const { flavor } = flavorFromArgs();
const code = readBundle();

const ua = (chrome, year) => 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  `Chrome/${chrome} Safari/537.36 WebAppManager` + (year ? ` webOS.TV-${year}` : '');

// The Chrome version each generation ships, and the version its platform year maps to
// (WEBOS_YEAR_MAP in src/webos-utils.js; past 2025, year - 2000). The firmware version
// (_TV_O18/33.x webOS 25, 43.x webOS 26) wins when it names a newer webOS than the year (a TV
// upgraded by webOS Re:New). With neither, the Chrome version tells (simulator mode: 132 and up
// 26, 120 and up 25, 53 and below 4, else 6); the cast block is off then, and not in the panel.
const MATRIX = {
  legacy: [
    { name: 'webOS 3', ua: ua('38.0.2125.122', 2016), version: 3 },
    { name: 'webOS 4', ua: ua('53.0.2785.34', 2018), version: 4 },
    { name: 'webOS 5', ua: ua('68.0.3440.106', 2020), version: 5 },
    { name: 'webOS 6', ua: ua('79.0.3945.79', 2021), version: 6 },
    { name: 'simulator, Chrome 53', ua: ua('53.0.2785.34'), version: 4, via: 'simulator' },
    { name: 'simulator, Chrome 79', ua: ua('79.0.3945.79'), version: 6, via: 'simulator' },
  ],
  modern: [
    { name: 'webOS 22', ua: ua('87.0.4280.88', 2022), version: 22 },
    { name: 'webOS 23', ua: ua('94.0.4606.31', 2023), version: 23 },
    { name: 'webOS 24', ua: ua('108.0.5359.211', 2024), version: 24 },
    { name: 'webOS 25', ua: ua('120.0.6099.270', 2025), version: 25 },
    { name: 'webOS 26', ua: ua('132.0.6834.207', 2026), version: 26 },
    { name: 'webOS 25 by firmware', ua: ua('120.0.6099.270') + ' _TV_O18/33.10.20', version: 25, via: 'firmware' },
    { name: 'webOS 26 by firmware', ua: ua('132.0.6834.207') + ' _TV_O18/43.21.71', version: 26, via: 'firmware' },
    // webOS Re:New: a 2023 TV upgraded to webOS 26 (firmware 43.x).
    { name: '2023 TV on webOS 26', ua: ua('132.0.6834.207', 2023) + ' _TV_O18/43.21.71', version: 26, via: 'firmware' },
    { name: '2025 TV on webOS 26', ua: ua('132.0.6834.207', 2025) + ' _TV_O18/43.21.71', version: 26, via: 'firmware' },
    // Firmware below 33 says nothing: the year decides.
    { name: 'webOS 23, firmware 13.x', ua: ua('94.0.4606.31', 2023) + ' _TV_O18/13.30.10', version: 23 },
    { name: 'simulator, Chrome 120', ua: ua('120.0.6099.270'), version: 25, via: 'simulator' },
    { name: 'simulator, Chrome 132', ua: ua('132.0.6834.207'), version: 26, via: 'simulator' },
  ],
}[flavor];

const HTML = `<!doctype html><html><head></head><body class="WEB_PAGE_TYPE_BROWSE"><ytlr-app>
  <div id="ytlr-player__player-container"><video></video></div>
</ytlr-app></body></html>`;

const { t, run } = createReporter();
stepTime();

function load(entry) {
  const info = [];
  const fetched = [];
  const { win, errors, threw } = bootPage({
    code,
    modern: flavor === 'modern',
    html: HTML,
    userAgent: entry.ua,
    webOS: true,
    errorStacks: true,
    console: { info: (...a) => info.push(a.join(' ')) },
    // The legacy page stays without Element#remove.
    restoreRemove: false,
    // A fetch that records what reaches it (the cast block cancels before).
    // jsdom has no Request, which src/hooks/fetch.ts checks every request
    // against: without one each request fails, which would pass for a block.
    // Modern only: in a legacy run a Request would turn the fetch polyfill off.
    beforeEval(win) {
      if (flavor === 'modern') win.Request = Request;
      win.fetch = (resource) => {
        fetched.push(String(resource && resource.url || resource));
        return Promise.resolve({ ok: true, status: 204 });
      };
    },
    catchThrow: true
  });
  return { win, errors, info, threw, fetched };
}

// The console calls whose own function is the one around the whole bundle, apart
// from those in a catch: they only print when something failed.
function printedAtTopLevel() {
  const found = [];
  const walk = (node, around) => {
    if (Array.isArray(node)) for (const n of node) walk(n, around);
    if (!node || typeof node.type !== 'string' || node.type === 'CatchClause') return;
    if (/Function/.test(node.type)) around = node;
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.object.name === 'console' &&
      around && around.end - around.start > code.length / 2) found.push(node.arguments[0].value);
    for (const key in node) if (typeof node[key] === 'object' && key !== 'loc') walk(node[key], around);
  };
  walk(parseSync(code, { configFile: false, babelrc: false, sourceType: 'script', compact: true }).program, null);
  return found;
}

run(async () => {
  const printed = JSON.stringify(printedAtTopLevel());
  t(`${flavor} the only console line at the bundle's top level is the one of webOS 3 and 4`,
    printed === '["Initiating buffer limit"]', printed);

  for (const entry of MATRIX) {
    const v = entry.version;
    const { win, errors, info, threw, fetched } = load(entry);
    await wait(600);
    const n = `${flavor} ${entry.name}: `;

    t(n + 'loads without throwing', !threw, threw && String(threw.stack || threw).split('\n').slice(0, 3).join(' | '));
    const via = entry.via || 'platform year';
    // The log names the version the detection returned, after it is set.
    const detected = new RegExp(`Detected webOS ${v} via ${via === 'simulator' ? 'Chrome version: \\d+ \\(simulator mode\\)'
      : via === 'firmware' ? 'firmware version' : 'platform year'}`);
    t(n + `detected as webOS ${v} by ${via}`, info.some((l) => detected.test(l)),
      info.filter((l) => /WebOSUtils/.test(l)).join(' | ') || '(no detection logged)');

    // On from webOS 25, except in simulator mode.
    const blocks = v >= 25 && via !== 'simulator';
    const castBlock = info.some((l) => /Enabling webOS Google Cast Block/.test(l));
    t(n + (blocks ? 'the cast block is on' : 'no cast block'), castBlock === blocks);
    const castLines = info.filter((l) => /Cast(?: Block|\])/.test(l)).join(' | ');
    t(n + (blocks ? 'it logs its two lines, in order' : 'it logs nothing'), castLines === (blocks
      ? '[Main] Enabling webOS Google Cast Block | [Block WebOS Cast] Initialized' : ''), castLines);

    // What the cast block does (src/block-webos-cast.ts): YouTube's wake of
    // the webOS cast service is cancelled, unless the app was launched to cast.
    const reaches = async (url) => {
      const before = fetched.length;
      let rejected = false;
      try { await win.fetch(url); } catch { rejected = true; }
      return !rejected && fetched.length > before;
    };
    t(n + `wake_cast_core ${blocks ? 'blocked' : 'let through'}`,
      (await reaches('/wake_cast_core')) === !blocks);
    t(n + 'any other request let through', await reaches('/youtubei/v1/browse'));
    if (blocks) {
      // The relaunch navigates: jsdom's "Not implemented" is no error of ours.
      const before = errors.length;
      win.document.dispatchEvent(new win.CustomEvent('webOSRelaunch',
        { detail: { contentTarget: 'https://www.youtube.com/tv?dialLaunch=watch&v=x' } }));
      const rest = errors.splice(before).filter((e) => !/Not implemented: navigation/.test(e));
      errors.push(...rest);
      t(n + 'after a cast launch, wake_cast_core let through', await reaches('/wake_cast_core'));
    }

    // The modules for webOS 4 and older only.
    const oldTv = flavor === 'legacy' && v <= 4;
    const emojiClass = win.document.documentElement.classList.contains('foxtended-legacy-emoji');
    t(n + (oldTv ? 'the legacy emoji fix is on' : 'no legacy emoji fix'), emojiClass === oldTv);
    const bufferLimit = info.some((l) => /Initiating buffer limit/.test(l));
    t(n + (oldTv ? 'the buffer limit is on' : 'no buffer limit'), bufferLimit === oldTv);

    let keys = null, threwThere = null;
    try { keys = settingRows(win).map((r) => r.key); } catch (e) { threwThere = e; }
    t(n + 'the settings open', !threwThere && !!keys && keys.length > 100, threwThere && threwThere.message);
    if (keys) {
      t(n + `settings: Block LG's own casting ${blocks ? 'offered' : 'not offered'}`, keys.includes('blockWebosCast') === blocks);
      // From webOS 25 on, the TV does not pass a keyboard's letters to an app.
      t(n + `settings: Type with a keyboard ${v >= 25 ? 'not offered' : 'offered'}`, keys.includes('keyboardSearch') === (v < 25));
      t(n + 'settings: Fix black previews offered', keys.includes('fixBlackPreviews'));
    }
    t(n + 'no console.error / jsdomError', errors.length === 0, errors.slice(0, 2).join(' || '));
    win.close();
  }
});
