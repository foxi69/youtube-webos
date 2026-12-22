/**
 * tools/yt-tv-snapshot.cjs: a snapshot built from a capture keeps what the
 * preview fixes rely on and nothing that identifies a viewer, and the diff
 * names each kind of change on YouTube's side (a value, a field, a place, a
 * name in the code) and stays quiet when nothing changed.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { build, diff } = require('../tools/yt-tv-snapshot.cjs');
const { createReporter } = require('./harness.cjs');

const { t, run } = createReporter();

const command = (over = {}) => Object.assign({
  playbackEndpoint: { clickTrackingParams: 'SECRETTRACKING', watchEndpoint: { videoId: 'vvvvvvvvvv1' } },
  delayMs: 3000, durationMs: 40000, autotransitionDelayMs: 39000, forceSeamlessAutotransition: true,
  blockAdoption: true, resumeVideo: true
}, over);
const browse = (cmd) => ({
  responseContext: { visitorData: 'SECRETVISITOR' },
  contents: {
    tvBrowseRenderer: {
      content: {
        items: [
          { tileRenderer: { contentId: 'vvvvvvvvvv1', header: { title: 'A private title' }, onFocusCommand: { startInlinePlaybackCommand: cmd } } }
        ]
      }
    }
  }
});
const CODE = 'x;a.blockAdoption&&b();c.forceSeamlessAutotransition;d.autotransitionDelayMs;e.graftPlayback(f);';

function capture(name, cmd, code = CODE) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-snap-' + name + '-'));
  fs.writeFileSync(path.join(dir, '05_x_main.js'), code);
  fs.writeFileSync(path.join(dir, '01.json'), JSON.stringify(browse(cmd)));
  fs.writeFileSync(path.join(dir, '02.json'), JSON.stringify({ responseContext: {}, playabilityStatus: {} }));
  return dir;
}

const base = build(capture('base', command()));
const text = JSON.stringify(base);
t('the preview command\'s values are kept', base.previewCommands.length === 1 &&
  base.previewCommands[0].fields.autotransitionDelayMs === 39000 && base.previewCommands[0].fields.blockAdoption === true,
JSON.stringify(base.previewCommands));
t('where it sits is kept', JSON.stringify(Object.keys(base.previewCommandPaths)) === '["items.[].tileRenderer.onFocusCommand"]',
  JSON.stringify(base.previewCommandPaths));
t('the names in the code are counted', base.code.anchors.blockAdoption.count === 1 && base.code.anchors.graftPlayback.count === 1 &&
  base.code.anchors.disableInlineAdoption.count === 0, JSON.stringify(base.code.anchors.blockAdoption));
t('a player response is not counted as a feed', base.responses === 1, String(base.responses));
t('nothing that identifies a viewer: no ids, titles, tracking or visitor data',
  !/vvvvvvvvvv1|A private title|SECRETTRACKING|SECRETVISITOR/.test(text), text.slice(0, 300));

t('the same capture again: no change', diff(base, build(capture('same', command()))).length === 0);

const value = diff(base, build(capture('value', command({ autotransitionDelayMs: 20000 }))));
t('a value changed is named', value.some((c) => /autotransitionDelayMs 39000 -> 20000/.test(c)), value.join(' | '));
const added = diff(base, build(capture('added', command({ blockAdoptionOnOk: true }))));
t('a new field is named', added.some((c) => /new field blockAdoptionOnOk/.test(c)), added.join(' | '));
const gone = diff(base, build(capture('gone', command({ forceSeamlessAutotransition: undefined }))));
t('a field gone is named', gone.some((c) => /forceSeamlessAutotransition is gone/.test(c)), gone.join(' | '));
const renamed = diff(base, build(capture('code', command(), CODE.replace('blockAdoption', 'disallowAdoption'))));
t('a name gone from the code is named', renamed.some((c) => /"blockAdoption" is gone/.test(c)), renamed.join(' | '));

const movedDir = capture('moved', command());
fs.writeFileSync(path.join(movedDir, '01.json'), JSON.stringify({
  responseContext: {}, contents: {
    x: {
      items: [
        { lockupViewModel: { onFocusCommand: { startInlinePlaybackCommand: command() } } }]
    }
  }
}));
const moved = diff(base, build(movedDir));
t('the command at a new place is named', moved.some((c) => /new place: .*lockupViewModel/.test(c)) &&
  moved.some((c) => /no longer at: items/.test(c)), moved.join(' | '));
const none = diff(base, build(capture('none', undefined)));
t('no preview command at all is named', none.some((c) => /no preview command/.test(c)), none.join(' | '));

// ---- A capture of several bundles (b0..b3-main.js, as the TV loads them) ----
function bundles(name, files) {
  const dir = capture(name, command());
  fs.unlinkSync(path.join(dir, '05_x_main.js'));
  for (const [file, code] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), code);
  return dir;
}
const ours = { tileRenderer: ['a.js'], heatmapRenderer: ['b.js'] };
const withHeat = build(capture('heat', command()), ours);
t('a capture keeps the names src/ uses that its responses hold',
  JSON.stringify(withHeat.serverNames) === '["tileRenderer"]', JSON.stringify(withHeat.serverNames));
const lost = diff(Object.assign({}, withHeat, { serverNames: ['heatmapRenderer', 'tileRenderer'] }), withHeat, ours);
t('diff: a server name the new capture lacks is listed',
  lost.length === 1 && lost[0] === 'server: "heatmapRenderer" is not in the new capture', lost.join(' | '));
const unused = diff(Object.assign({}, withHeat, { serverNames: ['heatmapRenderer', 'tileRenderer'] }), withHeat, { tileRenderer: ['a.js'] });
t('diff: a server name src/ no longer uses is not called missing', unused.length === 0, unused.join(' | '));
const asTextDir = capture('text', command());
fs.writeFileSync(path.join(asTextDir, '03.json'), JSON.stringify({ messageRenderer: { text: 'heatmapRenderer' } }));
const asText = build(asTextDir, ours);
t('build: a name that is only a text in a response is not a key it holds',
  JSON.stringify(asText.serverNames) === '["tileRenderer"]', JSON.stringify(asText.serverNames));
fs.writeFileSync(path.join(asTextDir, '03.json'), '{"heatmapRenderer" : {}}');
t('build: a key with a space before its colon counts',
  JSON.stringify(build(asTextDir, ours).serverNames) === '["heatmapRenderer","tileRenderer"]');
// A snapshot written into the capture's own folder, as its usage line does:
// the old one holds forceSeamlessAutotransition as a key (its preview
// command's fields), the new responses do not, so read as a response it
// would bring the name back.
const besideDir = capture('beside', command({ forceSeamlessAutotransition: undefined }));
const oursBeside = { tileRenderer: ['a.js'], forceSeamlessAutotransition: ['b.js'] };
const oldSnap = build(capture('beside-old', command()), oursBeside);
fs.writeFileSync(path.join(besideDir, 'old.json'), JSON.stringify(oldSnap, null, 2));
const beside = build(besideDir, oursBeside);
t('build: a snapshot beside the responses brings no name back',
  /"forceSeamlessAutotransition":/.test(fs.readFileSync(path.join(besideDir, 'old.json'), 'utf8')) &&
  JSON.stringify(beside.serverNames) === '["tileRenderer"]', JSON.stringify(beside.serverNames));

const split = build(bundles('split', { 'b0-main.js': 'var q=1;', 'b1-main.js': CODE, 'b2-main.js': 'z.graftPlayback(y);' }));
t('several bundles: the one naming the most anchors is kept, not the first or the last',
  !!split.code && split.code.bundle === 'b1-main.js' && split.code.anchors.blockAdoption.count === 1 &&
  split.code.anchors.forceSeamlessAutotransition.count === 1, JSON.stringify(split.code && split.code.bundle));
const splitDiff = diff(base, split).filter((c) => c.startsWith('code:'));
t('...and against a one-bundle capture of the same code, no code change', splitDiff.length === 0, splitDiff.join(' | '));
const unnamed = build(bundles('unnamed', { 'b1-main.js': 'var r=2;', 'b0-main.js': 'var q=1;' }));
const unnamedDiff = diff(base, unnamed);
t('no bundle names any: the first is kept and the names show as gone',
  !!unnamed.code && unnamed.code.bundle === 'b0-main.js' && unnamedDiff.some((c) => c === 'code: "blockAdoption" is gone (1 -> 0)'),
  JSON.stringify(unnamed.code && unnamed.code.bundle) + ' ' + unnamedDiff.join(' | '));

// ---- watch-code: the daily check of the public bundle, the network stubbed ----
const { mainBundleUrl, watchCode, codeAnchors, ourNames } = require('../tools/yt-tv-snapshot.cjs');
const BASE = '/s/_/kabuki/_/js/k=kabuki.base_cr.en_US.abc.es5.O/am=AAAA/d=1/excm=main/rs=XYZ/m=base';
const PAGE = '<html><script nonce="n">var a="' + BASE + '";</script>' +
  '<link href="/s/_/kabuki/_/ss/k\\u003dkabuki.base_cr.W.L.W.O/m\\u003dmain"></html>';
t('the main bundle\'s URL is the base one with m=main',
  mainBundleUrl(PAGE) === 'https://www.youtube.com' + BASE.replace(/m=base$/, 'm=main'), String(mainBundleUrl(PAGE)));
t('a page without a base bundle gives none', mainBundleUrl('<html>nothing</html>') === null);

// The TV capture's own counts, as a real snapshot holds them: --write must not touch these.
const TV_CODE = { bundle: '_excm_main_m_main.js', bytes: CODE.length, anchors: codeAnchors(CODE) };
const pad = 'x'.repeat(120000);
const BUNDLE = pad + CODE;
const BUILD = 'kabuki.base_cr.en_US.abc.es5.O';
function snapshotFile(withPublic, extra = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-snap-watch-')), 'snap.json');
  const snap = { taken: '2026-11-14', code: TV_CODE };
  if (withPublic) {
    snap.publicCode = Object.assign({ taken: '2026-11-14', build: BUILD, bytes: BUNDLE.length, anchors: codeAnchors(BUNDLE), names: [] }, extra);
  }
  fs.writeFileSync(file, JSON.stringify(snap));
  return file;
}
const stub = (page, bundle) => async (url) => (url.indexOf('m=main') !== -1 ? bundle : page);

run(async () => {
  const same = await watchCode(snapshotFile(true), { fetchFn: stub(PAGE, BUNDLE) });
  t('watch: the same bundle is status 0', same.status === 0 && /No change/.test(same.report), JSON.stringify(same));

  const changedBundle = pad + CODE.replace('blockAdoption', 'disallowAdoption') + 'x.graftPlayback(y);';
  const changed = await watchCode(snapshotFile(true), { fetchFn: stub(PAGE, changedBundle) });
  t('watch: a changed bundle is status 1 and names each change', changed.status === 1 &&
    /"blockAdoption" is gone/.test(changed.report) && /"graftPlayback" found 1 -> 2 times/.test(changed.report),
  changed.report);

  const down = await watchCode(snapshotFile(true), { fetchFn: async () => { throw new Error('network down'); } });
  t('watch: a fetch that fails is status 2, not a change', down.status === 2 && /network down/.test(down.report), down.report);
  const reset = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
  const refused = await watchCode(snapshotFile(true), { fetchFn: async () => { throw new TypeError('fetch failed', { cause: reset }); } });
  t('watch: the report names the network reason behind "fetch failed"', /fetch failed \(ECONNRESET\)/.test(refused.report), refused.report);
  const noBundle = await watchCode(snapshotFile(true), { fetchFn: stub('<html></html>', BUNDLE) });
  t('watch: a page without the bundle is status 2', noBundle.status === 2 && /no base bundle/.test(noBundle.report), noBundle.report);
  const tiny = await watchCode(snapshotFile(true), { fetchFn: stub(PAGE, 'blocked') });
  t('watch: a bundle too small to be one (a block page) is status 2', tiny.status === 2 && /only 7 bytes/.test(tiny.report),
    tiny.report);

  const fresh = snapshotFile(false);
  const first = await watchCode(fresh, { fetchFn: stub(PAGE, BUNDLE) });
  t('watch: no stored public bundle yet is status 1', first.status === 1 && /no publicCode/.test(first.report), first.report);
  const writing = snapshotFile(true);
  await watchCode(writing, { write: true, fetchFn: stub(PAGE, changedBundle) });
  const after = await watchCode(writing, { fetchFn: stub(PAGE, changedBundle) });
  t('watch --write: the new counts are taken, the next check is status 0', after.status === 0, after.report);
  const kept = JSON.parse(fs.readFileSync(writing, 'utf8')).code;
  t('watch --write: the TV capture\'s code part is left alone',
    Object.keys(TV_CODE.anchors).length > 0 && TV_CODE.anchors.blockAdoption.count === 1 &&
    JSON.stringify(kept) === JSON.stringify(TV_CODE), JSON.stringify(kept).slice(0, 300));
  const unwritten = snapshotFile(true);
  const before = fs.readFileSync(unwritten, 'utf8');
  await watchCode(unwritten, { fetchFn: stub(PAGE, changedBundle) });
  t('watch without --write leaves the snapshot as it was', fs.readFileSync(unwritten, 'utf8') === before);

  // The YouTube names src/ uses: one the bundle had and has no more is a
  // change, with the files that use it.
  const names = { 'ytlr-foo-renderer': ['a.js', 'b.css'], fooViewModel: ['a.js'], 'yt-never-there': ['c.js'] };
  const tracked = { names: ['fooViewModel', 'ytlr-foo-renderer'] };
  const kept2 = await watchCode(snapshotFile(true, tracked), { names, fetchFn: stub(PAGE, BUNDLE + 'ytlr-foo-renderer fooViewModel') });
  t('watch names: all still in the bundle is status 0', kept2.status === 0, kept2.report);
  const gone = await watchCode(snapshotFile(true, tracked), { names, fetchFn: stub(PAGE, BUNDLE + 'fooViewModel') });
  t('watch names: one gone is status 1, with the files that use it', gone.status === 1 &&
    /name "ytlr-foo-renderer" is gone \(used in a\.js, b\.css\)/.test(gone.report) && !/fooViewModel/.test(gone.report) &&
    !/yt-never-there/.test(gone.report), gone.report);
  const longer = await watchCode(snapshotFile(true, tracked), { names, fetchFn: stub(PAGE, BUNDLE + 'fooViewModel ytlr-foo-renderer-header') });
  t('watch names: one left only inside a longer name is gone', longer.status === 1 && /"ytlr-foo-renderer" is gone/.test(longer.report), longer.report);
  const dropped = await watchCode(snapshotFile(true, tracked), { names: { fooViewModel: ['a.js'] }, fetchFn: stub(PAGE, BUNDLE + 'fooViewModel') });
  t('watch names: one our code no longer uses is not a change', dropped.status === 0, dropped.report);
  const unlisted = await watchCode(snapshotFile(true, { names: undefined }), { names, fetchFn: stub(PAGE, BUNDLE) });
  t('watch names: a snapshot with no name list yet is status 1', unlisted.status === 1 && /no name list/.test(unlisted.report), unlisted.report);
  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-snap-src-'));
  fs.mkdirSync(path.join(srcDir, 'sub'));
  fs.writeFileSync(path.join(srcDir, 'a.js'), "q('ytlr-one-renderer')");
  fs.writeFileSync(path.join(srcDir, 'b.ts'), 'x.twoEndpoint');
  fs.writeFileSync(path.join(srcDir, 'sub', 'c.js'), "q('ytlr-one-renderer', 'yt-three')");
  fs.writeFileSync(path.join(srcDir, 'notes.md'), 'fourCommand');
  const scanned = JSON.stringify(ourNames(srcDir));
  t('ourNames: .ts files and folders inside src/ count too', scanned ===
    '{"ytlr-one-renderer":["a.js","sub/c.js"],"twoEndpoint":["b.ts"],"yt-three":["sub/c.js"]}', scanned);
  const naming = snapshotFile(true);
  await watchCode(naming, { write: true, names, fetchFn: stub(PAGE, BUNDLE + 'ytlr-foo-renderer') });
  t('watch --write: the names the bundle has are taken, sorted',
    JSON.stringify(JSON.parse(fs.readFileSync(naming, 'utf8')).publicCode.names) === '["ytlr-foo-renderer"]');
  const rebuilt = await watchCode(snapshotFile(true, { build: 'kabuki.base_cr.en_US.old.es5.O' }), { names, fetchFn: stub(PAGE, BUNDLE) });
  t('watch: a new YouTube build alone is status 0, with a line saying so', rebuilt.status === 0 &&
    rebuilt.report.includes(`YouTube's build: kabuki.base_cr.en_US.old.es5.O -> ${BUILD}.`), rebuilt.report);
});
