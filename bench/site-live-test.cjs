// The site's live parts (docs/assets/live.js): the changelog reader on CHANGELOG.md and on edge cases.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
// A plain browser script (the repo is "type": "module"), so it runs with its own `module`.
const mod = { exports: {} };
new Function('module', fs.readFileSync(path.join(__dirname, '..', 'docs', 'assets', 'live.js'), 'utf8'))(mod);
const { parse, inline, totalDownloads } = mod.exports;

const md = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
const pkg = require('../package.json');
const rel = parse(md, 3);
assert.strictEqual(rel.length, 3);
assert.notStrictEqual(rel[0].version, 'Unreleased');
// The newest released section is the version package.json carries.
assert.strictEqual(rel[0].version, pkg.version);
for (const r of rel) {
  assert.match(r.date, /^\d{4}\/\d{2}\/\d{2}$/, r.version);
  assert.ok(r.html.includes('<li>'), r.version);
  assert.strictEqual(r.html.split('<ul>').length, r.html.split('</ul>').length, r.version);
}

const small = parse([
  '## [Unreleased]', '+ not yet',
  '## [1.0.0] - 2026/01/02', 'Summary line.', '## Added', '+ **A** `x<y>` [r](README.md#a)', '  + nested',
  '', '+ after blank', '<img src="x">',
  '## [0.9.0] - 2025/12/31', '## Fixes', '+ old',
].join('\n'), 5);
assert.deepStrictEqual(small.map(r => r.version), ['1.0.0', '0.9.0']);
assert.strictEqual(small[0].html,
  '<p>Summary line.</p><h4 class="k-added">Added</h4><ul><li><b>A</b> <code>x&lt;y&gt;</code> ' +
  '<a href="https://github.com/foxi69/youtube-webos/blob/main/README.md#a">r</a></li>' +
  '<li class="sub">nested</li><li>after blank</li></ul>');
assert.strictEqual(small[1].html, '<h4 class="k-fixed">Fixes</h4><ul><li>old</li></ul>');
// Nested items do not count; items before any heading neither.
assert.deepStrictEqual(small[0].counts, { added: 2 });
assert.deepStrictEqual(small[1].counts, { fixed: 1 });

// No raw HTML or script: links get through.
assert.strictEqual(inline('<script>'), '&lt;script&gt;');
assert.ok(!inline('[x](javascript:alert(1))').includes('href="javascript:'));
assert.ok(!inline('[x](https://a.b/"onmouseover=1)').includes('"onmouseover'));

// Downloads: every asset of every release; a release without packages adds nothing.
assert.strictEqual(totalDownloads([
  { assets: [{ download_count: 10 }, { download_count: 5 }] }, { assets: [] }, { assets: [{ download_count: 1 }] },
]), 16);
assert.strictEqual(totalDownloads([]), 0);

console.log('site-live-test: ok');
