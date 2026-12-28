// Site: the latest version and the newest releases' notes, read from CHANGELOG.md on main,
// and the download and star counts from stats.json, which .github/workflows/pages.yml writes
// beside the page every hour, so the page follows each release without being edited and
// never calls the GitHub API itself. Each part keeps the page's static content when its request fails.
// The page goes out with the releases of that hour in it already (tools/site-static.mjs, which uses the
// functions here), for whoever runs no scripts; this puts the fresh ones in their place.
(function () {
  const REPO = 'https://github.com/foxi69/youtube-webos';

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // The Markdown the changelog uses: `code`, **bold**, *italics* and [links](url). What stands in
  // code waits aside while the others are read: an asterisk there is only an asterisk.
  function inline(s) {
    const code = [];
    return esc(s)
      .replace(/`([^`]+)`/g, (_, text) => '`' + (code.push(text) - 1) + '`')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/\*(\S(?:[^*]*\S)?)\*/g, '<i>$1</i>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, url) => {
        // A repo-relative link points into the repo, never to a script: URL.
        if (!/^https?:\/\//.test(url)) url = REPO + '/blob/main/' + url.replace(/^\.?\//, '');
        return '<a href="' + url + '">' + text + '</a>';
      })
      .replace(/`(\d+)`/g, (_, i) => '<code>' + code[i] + '</code>');
  }

  // The first `count` released versions (Unreleased left out): [{ version, date, html, counts }],
  // counts: top-level items under each heading, e.g. { added: 9, changed: 6, fixed: 12 }.
  function parse(md, count) {
    const out = [];
    let cur = null, inList = false, section = '';
    function closeList() { if (inList) { cur.html += '</ul>'; inList = false; } }
    for (const line of md.split(/\r?\n/)) {
      const v = /^## \[([^\]]+)\](?: - (\S+))?/.exec(line);
      if (v) {
        if (cur) closeList();
        if (out.length === count) break;
        cur = v[1] === 'Unreleased' ? null : { version: v[1], date: v[2] || '', html: '', counts: {} };
        section = '';
        if (cur) out.push(cur);
        continue;
      }
      if (!cur || !line.trim() || line.charAt(0) === '<') continue;
      const item = /^( *)[+*-] (.*)/.exec(line);
      if (item) {
        if (!inList) { cur.html += '<ul>'; inList = true; }
        cur.html += '<li' + (item[1] ? ' class="sub"' : '') + '>' + inline(item[2]) + '</li>';
        if (!item[1] && section) cur.counts[section] = (cur.counts[section] || 0) + 1;
        continue;
      }
      closeList();
      const h = /^#{2,4} (.*)/.exec(line);
      if (h) {
        section = h[1].trim().toLowerCase();
        if (section === 'fixes') section = 'fixed'; // the older releases' heading
        cur.html += '<h4 class="k-' + esc(section.replace(/\W+/g, '-')) + '">' + inline(h[1]) + '</h4>';
      } else cur.html += '<p>' + inline(line) + '</p>';
    }
    if (cur) closeList();
    return out;
  }

  function niceDate(d) {
    const t = new Date(d.replace(/\//g, '-') + 'T12:00:00Z');
    return isNaN(t) ? d : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  const CHIPS = [['added', 'new'], ['changed', 'improved'], ['fixed', 'fixed']];
  function chips(counts) {
    return '<span class="chips">' + CHIPS.filter(c => counts[c[0]])
      .map(c => '<span class="chip k-' + c[0] + '">' + counts[c[0]] + ' ' + c[1] + '</span>').join('') + '</span>';
  }

  // The releases from the published one down: a version whose notes are on main already but
  // which is not out yet (`latest`, from stats.json, names an older one) is left out. Unknown
  // or not among them: as they are.
  function published(rel, latest) {
    const at = rel.findIndex(r => 'v' + r.version === latest);
    return at > 0 ? rel.slice(at) : rel;
  }

  // The three newest releases that are out. More sections than that are read: versions not out yet stand above them.
  function newest(md, latest) { return published(parse(md, 12), latest).slice(0, 3); }

  // The list of them, the first one open but cut to its first part.
  function list(rel) {
    return rel.map((r, i) =>
      '<details' + (i ? '' : ' open') + '><summary>v' + esc(r.version) +
      (i ? '' : ' <span class="tag">Latest</span>') + ' <small>' + esc(niceDate(r.date)) + '</small>' +
      chips(r.counts) + '</summary>' +
      '<div class="notes' + (i ? '' : ' clamp') + '">' + r.html + '</div>' +
      (i ? '' : '<button type="button" class="btn ghost small show-all">Show all changes</button>') + '</details>'
    ).join('');
  }

  if (typeof document === 'undefined') { module.exports = { parse, inline, published, newest, list, niceDate }; return; }

  const changelog = document.getElementById('changelog-list');
  const came = changelog.innerHTML;
  // One press shows all of the latest release, in the list the page came with as in a fresh one.
  changelog.addEventListener('click', e => {
    if (!e.target.classList.contains('show-all')) return;
    e.target.previousElementSibling.classList.remove('clamp');
    e.target.remove();
  });

  // Missing (a failed count, or a local preview of docs/): the strip keeps its own numbers.
  const stats = fetch('stats.json').then(r => (r.ok ? r.json() : Promise.reject(r.status)));

  Promise.all([
    fetch('https://raw.githubusercontent.com/foxi69/youtube-webos/main/CHANGELOG.md').then(r => (r.ok ? r.text() : Promise.reject(r.status))),
    // Not waited for longer than this: the changelog is shown without it then.
    Promise.race([stats.then(s => s.latest, () => undefined), new Promise(r => setTimeout(r, 3000))])
  ])
    .then(([md, tag]) => {
      const rel = newest(md, tag);
      if (!rel.length) return;
      const latest = document.getElementById('latest-version');
      latest.querySelector('b').textContent = 'v' + rel[0].version;
      latest.querySelector('span').textContent = niceDate(rel[0].date);
      latest.hidden = false;
      // Nothing newer than the page came with: left alone, so what the reader has opened by now stays open.
      const fresh = document.createElement('div');
      fresh.innerHTML = list(rel);
      if (fresh.innerHTML !== came) changelog.innerHTML = fresh.innerHTML;
    })
    .catch(() => { /* what the page came with stays */ });

  // A strip item shows the number counting up to its value, with its own label.
  function stat(id, value, label) {
    const el = document.getElementById(id);
    if (!el || !(value > 0)) return;
    const b = el.querySelector('b');
    el.querySelector('span').textContent = label;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { b.textContent = value.toLocaleString('en-US'); return; }
    let t0 = 0;
    requestAnimationFrame(function step(t) {
      t0 = t0 || t;
      const p = Math.min(1, (t - t0) / 1400);
      b.textContent = Math.round(value * (1 - (1 - p) ** 3)).toLocaleString('en-US');
      if (p < 1) requestAnimationFrame(step);
    });
  }

  stats
    .then(s => {
      stat('stat-downloads', s.downloads, 'Downloads from GitHub');
      stat('stat-stars', s.stars, 'Stars on GitHub ★');
    })
    .catch(() => { });
})();
