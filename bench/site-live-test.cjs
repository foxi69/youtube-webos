// The site's live parts (docs/assets/live.js): the changelog reader on CHANGELOG.md and on edge cases.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
// A plain browser script (the repo is "type": "module"), so it runs with its own `module`.
const mod = { exports: {} };
new Function('module', fs.readFileSync(path.join(__dirname, '..', 'docs', 'assets', 'live.js'), 'utf8'))(mod);
const { parse, inline, published, niceDate } = mod.exports;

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
// What stands in code stays as it is: the notes of 0.12.0 name keys as `*Renderer` and `*ViewModel`.
assert.strictEqual(inline('`*Renderer`, `*ViewModel`, `**x**`, `[a](b)`, *Skip only once* and [`x*`](a.md)*'),
  '<code>*Renderer</code>, <code>*ViewModel</code>, <code>**x**</code>, <code>[a](b)</code>, <i>Skip only once</i> and ' +
  '<a href="https://github.com/foxi69/youtube-webos/blob/main/a.md"><code>x*</code></a>*');
{
  // Every line of both files closes its tags in order: a browser gives back what was written.
  const { JSDOM } = require('jsdom');
  const el = new JSDOM('').window.document.createElement('p');
  for (const line of (md + fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8')).split('\n')) {
    const html = inline(line).replace(/&quot;/g, '"');
    el.innerHTML = html;
    assert.strictEqual(el.innerHTML.replace(/&nbsp;/g, '\u00a0'), html);
  }
}

// The day of a release is the same everywhere: at noon UTC it is the next one in New Zealand.
{
  const zone = process.env.TZ;
  process.env.TZ = 'Pacific/Auckland';
  assert.strictEqual(new Date('2026-12-21T12:00:00Z').getDate(), 22, 'the time zone is taken');
  assert.strictEqual(niceDate('2026/12/21'), '21 Dec 2026');
  if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
}

// A version with its notes on main but not published yet is not shown as the latest.
const three = [{ version: '1.0.1' }, { version: '1.0.0' }, { version: '0.12.1' }];
assert.deepStrictEqual(published(three, 'v1.0.0').map(r => r.version), ['1.0.0', '0.12.1']);
assert.deepStrictEqual(published(three, 'v1.0.1').map(r => r.version), ['1.0.1', '1.0.0', '0.12.1']);
assert.strictEqual(published(three, undefined), three);
assert.strictEqual(published(three, 'v0.1.0'), three);

// The sections of the website fade in only where its script can end that: IntersectionObserver came
// before isIntersecting (Chrome 51 and 58), and between the two a section would stay invisible.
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

// A browser without a clipboard for pages (the TV's own on webOS 4): Copy selects the link, to be copied by hand.
{
  const { JSDOM } = require('jsdom');
  for (const name of ['index.html', 'install.html']) {
    const { window } = new JSDOM(fs.readFileSync(path.join(__dirname, '..', 'docs', name), 'utf8'), {
      runScripts: 'dangerously',
      url: 'https://localhost/',
      beforeParse(win) { win.fetch = () => new Promise(() => { }); win.matchMedia = () => ({ matches: false, addEventListener() { } }); }
    });
    const copy = window.document.querySelector('[data-copy]');
    copy.click();
    assert.strictEqual(copy.textContent, 'Press Ctrl+C', name);
    assert.strictEqual(String(window.getSelection()).trim(), 'https://raw.githubusercontent.com/foxi69/youtube-webos/main/repo.json', name);
    window.close();
  }
}

// ---- The pages as they go out: tools/site-static.mjs writes the newest releases and the README's help
// table into them, for whoever runs no scripts ----
async function staticPages() {
  const os = require('os');
  const { JSDOM } = require('jsdom');
  const root = path.join(__dirname, '..');
  const { writeStatic } = await import('../tools/site-static.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foxtended-site-'));
  try {
    fs.cpSync(path.join(root, 'docs'), dir, { recursive: true });
    const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
    const page = (name) => new JSDOM(read(name)).window.document;
    // As the workflow writes it: the release before the newest one is the one that is out.
    fs.writeFileSync(path.join(dir, 'stats.json'), JSON.stringify({ latest: `v${rel[1].version}` }));
    const pages = ['index.html', 'install.html', 'troubleshooting.html'];

    // ---- What every page needs to be found, before and after ----
    const SITE = 'https://foxi69.github.io/youtube-webos/';
    const addresses = pages.map((name) => SITE + name.replace('index.html', ''));
    const head = (doc, name) => {
      const meta = (key) => doc.querySelector(`meta[name="${key}"], meta[property="${key}"]`)?.content;
      assert.strictEqual(doc.querySelector('link[rel="canonical"]').href, SITE + name.replace('index.html', ''), name);
      assert.strictEqual(meta('og:url'), doc.querySelector('link[rel="canonical"]').href, name);
      assert.strictEqual(meta('robots'), 'max-image-preview:large', name);
      assert.strictEqual(meta('og:image:alt'), 'YouTube Foxtended on an LG TV', name);
      // Longer ones are cut in the results.
      assert.ok(meta('description').length > 70 && meta('description').length <= 160, `${name}: ${meta('description').length}`);
      assert.ok(doc.title.length <= 65, `${name}: ${doc.title}`);
      assert.strictEqual(doc.querySelectorAll('h1').length, 1, name);
      return [doc.title, meta('description'), doc.querySelector('h1').textContent];
    };
    const heads = pages.map((name) => head(page(name), name));
    for (const i of [0, 1, 2]) assert.strictEqual(new Set(heads.map((h) => h[i])).size, pages.length, 'no two pages alike');
    // A link from page to page, or to a part of one, leads somewhere.
    const linksHold = () => {
      let seen = 0;
      for (const name of pages) {
        for (const a of page(name).querySelectorAll('a[href]')) {
          const href = a.getAttribute('href');
          if (/^[a-z]+:/.test(href)) continue;
          const [file, part] = href.replace(/^\.\//, '').split('#');
          const target = file || (href.startsWith('#') ? name : 'index.html');
          assert.ok(pages.includes(target), `${name}: ${href}`);
          if (part) assert.ok(page(target).getElementById(part), `${name}: ${href}`);
          seen++;
        }
      }
      return seen;
    };
    assert.ok(linksHold() > 15);
    for (const name of pages) {
      for (const el of page(name).querySelectorAll('img[src], link[href^="assets/"], script[src]')) {
        assert.ok(fs.existsSync(path.join(dir, el.getAttribute('src') || el.getAttribute('href'))), `${name}: ${el.outerHTML}`);
      }
    }
    // Before: nothing of a release, and a way to the table on GitHub.
    assert.strictEqual(page('index.html').getElementById('changelog-list').innerHTML, '');
    assert.strictEqual(page('troubleshooting.html').querySelectorAll('#answers h2').length, 0);
    assert.ok(page('troubleshooting.html').querySelector('#answers a[href$="#-troubleshooting"]'));

    writeStatic(dir, root);
    assert.deepStrictEqual(pages.map((name) => head(page(name), name)), heads);
    assert.ok(linksHold() > 25);

    // ---- The newest releases ----
    const index = page('index.html');
    const items = (html) => html.split('<li').length - 1;
    assert.deepStrictEqual([...index.querySelectorAll('#changelog-list details')].map((d) => [/^v(\S+)/.exec(d.querySelector('summary').textContent)[1], items(d.innerHTML)]),
      parse(md, 4).slice(1).map((r) => [r.version, items(r.html)]), 'from the one that is out down');
    const pill = index.getElementById('latest-version');
    assert.ok(!pill.hidden && pill.textContent.startsWith(`Latest v${rel[1].version} · `), pill.textContent);
    const data = JSON.parse(index.querySelector('script[type="application/ld+json"]').textContent);
    assert.strictEqual(data.softwareVersion, rel[1].version);
    assert.strictEqual(data.dateModified, rel[1].date.replace(/\//g, '-'));
    assert.strictEqual(data['@type'], 'SoftwareApplication');

    // ---- The README's table, a heading for each row ----
    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
    const part = readme.slice(readme.indexOf('Troubleshooting\n'), readme.indexOf('**Reporting a bug:**'));
    const rows = part.split('\n').filter((line) => line.startsWith('| ')).slice(1);
    const help = page('troubleshooting.html');
    const plain = (s) => s.replace(/`/g, '').replace(/\*/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    assert.ok(rows.length >= 10, String(rows.length));
    assert.deepStrictEqual([...help.querySelectorAll('#answers section')].map((s) => `| ${s.querySelector('h2').textContent} | ${s.querySelector('p').textContent} |`),
      rows.map(plain));
    const ids = [...help.querySelectorAll('#answers section')].map((s) => s.id);
    assert.ok(ids.every((id) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)), ids.join());
    const all = [...help.querySelectorAll('[id]')].map((el) => el.id);
    assert.strictEqual(new Set(all).size, all.length, all.join());
    // A list of them on top leads to each.
    assert.deepStrictEqual([...help.querySelectorAll('#problems a')].map((a) => a.getAttribute('href')), ids.map((id) => `#${id}`));

    // ---- The list of the pages ----
    const map = read('sitemap.xml');
    assert.deepStrictEqual([...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), addresses);
    assert.deepStrictEqual([...map.matchAll(/<loc>([^<]+)<\/loc><lastmod>([^<]+)</g)].map((m) => m[1] + m[2]), [SITE + data.dateModified]);

    // ---- The page's script puts the same list there: nothing moves under the reader ----
    const before = index.getElementById('changelog-list').innerHTML;
    let opens = false;
    const run = async (html, changelog, text = md) => {
      const { window } = new JSDOM(html, {
        runScripts: 'outside-only',
        url: SITE,
        beforeParse(win) {
          win.matchMedia = () => ({ matches: true });
          win.fetch = (url) => Promise.resolve(url === 'stats.json' ? { ok: true, json: () => Promise.resolve({ latest: `v${rel[1].version}`, downloads: 5, stars: 2 }) } :
            { ok: changelog, status: 503, text: () => Promise.resolve(text) });
        }
      });
      window.eval(read('assets/live.js'));
      // A reader who is there before the answer: opens the second release and all of the first.
      const [first, second] = window.document.querySelectorAll('#changelog-list details');
      if (opens) { first.querySelector('.show-all').click(); second.open = true; }
      await new Promise((r) => { setImmediate(r); });
      return window.document;
    };
    const live = await run(read('index.html'), true);
    assert.strictEqual(live.querySelector('#stat-stars b').textContent, '2', 'the script ran');
    assert.strictEqual(live.getElementById('changelog-list').innerHTML, before);
    assert.strictEqual(live.getElementById('latest-version').outerHTML, pill.outerHTML);
    // GitHub refused the changelog: what the page came with stays, and its button works.
    const kept = await run(read('index.html'), false);
    assert.strictEqual(kept.querySelector('#stat-stars b').textContent, '2', 'the script ran');
    assert.strictEqual(kept.getElementById('changelog-list').innerHTML, before);
    for (const doc of [live, kept]) {
      assert.ok(doc.querySelector('.notes').classList.contains('clamp'));
      doc.querySelector('.show-all').click();
      assert.ok(!doc.querySelector('.notes').classList.contains('clamp') && !doc.querySelector('.show-all'));
    }

    opens = true;
    const same = await run(read('index.html'), true);
    assert.strictEqual(same.querySelector('#stat-stars b').textContent, '2', 'the script ran');
    assert.ok(!same.querySelector('.show-all') && same.querySelectorAll('#changelog-list details[open]').length === 2, 'nothing new: what is open stays open');
    const newer = await run(read('index.html'), true, md.replace(`## [${rel[1].version}] - ${rel[1].date}\n`, (heading) => `${heading}\nA line of now.\n`));
    assert.strictEqual(newer.querySelector('#changelog-list .notes p').textContent, 'A line of now.', 'a changed list is put there');

    // ---- Lines of another shape in the two files ----
    const from = path.join(dir, 'from');
    fs.mkdirSync(from);
    const write = (changelog, text) => {
      fs.cpSync(path.join(root, 'docs'), dir, { recursive: true });
      fs.writeFileSync(path.join(from, 'CHANGELOG.md'), changelog);
      fs.writeFileSync(path.join(from, 'README.md'), text);
      writeStatic(dir, from);
      return [...page('troubleshooting.html').querySelectorAll('#answers section')].map((el) => el.outerHTML);
    };
    const table = '| Problem | What to do |\n|---|---|\n';
    const odd = write(md, readme.replace(table, '|Problem|What to do|\n|:--|:-:|\n|Tight|Text|\n' +
      '|  Sound \\| <b>picture</b>  | 1 \\| 2, see [Settings](#settings) and [this](docs/x.md).  |\n'));
    assert.deepStrictEqual(odd.slice(0, 2), ['<section id="tight"><h2>Tight</h2><p>Text</p></section>',
      '<section id="sound-b-picture-b"><h2>Sound | &lt;b&gt;picture&lt;/b&gt;</h2><p>1 | 2, see ' +
      '<a href="https://github.com/foxi69/youtube-webos/blob/main/README.md#settings">Settings</a> and ' +
      '<a href="https://github.com/foxi69/youtube-webos/blob/main/docs/x.md">this</a>.</p></section>']);
    assert.strictEqual(odd.length, rows.length + 2, 'and all the others');
    // The version and its date go into the page's data and the list of pages as they are: only as they should be.
    const top = `## [${rel[0].version}] - ${rel[0].date}`;
    fs.rmSync(path.join(dir, 'stats.json'));
    assert.ok(write(md, readme), 'the control: as they are');
    for (const heading of [`## [${rel[0].version}]`, `## [${rel[0].version}] - soon`, `## [1"<b>] - ${rel[0].date}`]) {
      assert.throws(() => write(md.replace(top, () => heading), readme), /not a version and its date/, heading);
    }

    // ---- A page that has changed so that a part finds no place: an error, and no half-written site ----
    fs.cpSync(path.join(root, 'docs'), dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'troubleshooting.html'), read('troubleshooting.html').replace('id="answers"', 'id="other"'));
    const untouched = pages.map(read).join() + read('sitemap.xml');
    assert.throws(() => writeStatic(dir, root), /answers/);
    assert.strictEqual(pages.map(read).join() + read('sitemap.xml'), untouched);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

staticPages().then(() => console.log('site-live-test: ok'), (e) => { console.error(e); process.exit(1); });
