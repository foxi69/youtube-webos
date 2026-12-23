// The site's live parts (docs/assets/live.js): the changelog reader on CHANGELOG.md and on edge cases.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
// A plain browser script (the repo is "type": "module"), so it runs with its own `module`.
const mod = { exports: {} };
new Function('module', fs.readFileSync(path.join(__dirname, '..', 'docs', 'assets', 'live.js'), 'utf8'))(mod);
const { parse, inline, published } = mod.exports;

const md = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
const pkg = require('../package.json');
const rel = parse(md, 3);
assert.strictEqual(rel.length, 3);
assert.notStrictEqual(rel[0].version, 'Unreleased');
// The newest released section is the version package.json carries, or that version is still to come:
// newer, with its notes under Unreleased.
const toCome = /^## \[Unreleased\]\s+(?!## \[)\S/m.test(md) &&
  pkg.version.localeCompare(rel[0].version, 'en', { numeric: true }) > 0;
if (!toCome) assert.strictEqual(rel[0].version, pkg.version);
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

// A version with its notes on main but not published yet is not shown as the latest.
const three = [{ version: '1.0.1' }, { version: '1.0.0' }, { version: '0.12.1' }];
assert.deepStrictEqual(published(three, 'v1.0.0').map(r => r.version), ['1.0.0', '0.12.1']);
assert.deepStrictEqual(published(three, 'v1.0.1').map(r => r.version), ['1.0.1', '1.0.0', '0.12.1']);
assert.strictEqual(published(three, undefined), three);
assert.strictEqual(published(three, 'v0.1.0'), three);

// The sections of the website fade in only where its script can end that: IntersectionObserver came
// before isIntersecting (Chrome 51 and 58), and between the two every section stayed invisible.
{
  const { JSDOM } = require('jsdom');
  const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
  for (const [name, observer, entry, hidden] of [
    ['none', false, null, false], ['without isIntersecting', true, {}, false], ['whole', true, { isIntersecting: true }, true]
  ]) {
    let callback = null;
    const { window } = new JSDOM(html, {
      runScripts: 'dangerously',
      url: 'https://localhost/',
      beforeParse(win) {
        win.fetch = () => new Promise(() => { });
        win.matchMedia = () => ({ matches: false, addEventListener() { }, addListener() { } });
        if (!observer) return;
        win.IntersectionObserver = function (cb) { callback = cb; this.observe = () => { }; this.unobserve = () => { }; };
        win.IntersectionObserverEntry = function () { };
        win.IntersectionObserverEntry.prototype = entry;
      }
    });
    const section = window.document.querySelector('.reveal');
    assert.strictEqual(window.getComputedStyle(section).opacity === '0', hidden, `IntersectionObserver ${name}`);
    if (hidden) {
      callback([{ isIntersecting: true, target: section }]);
      assert.strictEqual(window.getComputedStyle(section).opacity, '1', 'shown once it is scrolled to');
    }
    window.close();
  }
}

console.log('site-live-test: ok');
