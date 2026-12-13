// Site: the latest version and the newest releases' notes, read from CHANGELOG.md on main,
// and the download and star counts from the GitHub API, so the page follows each release
// without being edited. Each part keeps the page's static content when its request fails.
(function () {
  var REPO = 'https://github.com/foxi69/youtube-webos';

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // The Markdown the changelog uses: `code`, **bold** and [links](url).
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, text, url) {
        // A repo-relative link points into the repo, never to a script: URL.
        if (!/^https?:\/\//.test(url)) url = REPO + '/blob/main/' + url.replace(/^\.?\//, '');
        return '<a href="' + url + '">' + text + '</a>';
      });
  }

  // The first `count` released versions (Unreleased left out): [{ version, date, html, counts }],
  // counts: top-level items under each heading, e.g. { added: 9, changed: 6, fixed: 12 }.
  function parse(md, count) {
    var out = [], cur = null, inList = false, section = '';
    function closeList() { if (inList) { cur.html += '</ul>'; inList = false; } }
    var lines = md.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var v = /^## \[([^\]]+)\](?: - (\S+))?/.exec(line);
      if (v) {
        if (cur) closeList();
        if (out.length === count) break;
        cur = v[1] === 'Unreleased' ? null : { version: v[1], date: v[2] || '', html: '', counts: {} };
        section = '';
        if (cur) out.push(cur);
        continue;
      }
      if (!cur || !line.trim() || line.charAt(0) === '<') continue;
      var item = /^( *)[+*-] (.*)/.exec(line);
      if (item) {
        if (!inList) { cur.html += '<ul>'; inList = true; }
        cur.html += '<li' + (item[1] ? ' class="sub"' : '') + '>' + inline(item[2]) + '</li>';
        if (!item[1] && section) cur.counts[section] = (cur.counts[section] || 0) + 1;
        continue;
      }
      closeList();
      var h = /^#{2,4} (.*)/.exec(line);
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
    var t = new Date(d.replace(/\//g, '-') + 'T12:00:00Z');
    return isNaN(t) ? d : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  var CHIPS = [['added', 'new'], ['changed', 'improved'], ['fixed', 'fixed']];
  function chips(counts) {
    return '<span class="chips">' + CHIPS.filter(function (c) { return counts[c[0]]; }).map(function (c) {
      return '<span class="chip k-' + c[0] + '">' + counts[c[0]] + ' ' + c[1] + '</span>';
    }).join('') + '</span>';
  }

  // Every download of every published release's packages (drafts are not listed without a token).
  function totalDownloads(releases) {
    return releases.reduce(function (sum, r) {
      return sum + r.assets.reduce(function (s, a) { return s + (a.download_count || 0); }, 0);
    }, 0);
  }

  if (typeof document === 'undefined') { module.exports = { parse: parse, inline: inline, totalDownloads: totalDownloads }; return; }

  var API = 'https://api.github.com/repos/foxi69/youtube-webos';
  function getJson(url) { return fetch(url).then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); }); }

  // A strip item shows the number counting up to its value, with its own label.
  function stat(id, value, label) {
    var el = document.getElementById(id);
    if (!el || !(value > 0)) return;
    var b = el.querySelector('b');
    el.querySelector('span').textContent = label;
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still || !window.requestAnimationFrame) { b.textContent = value.toLocaleString('en-US'); return; }
    var t0 = 0;
    requestAnimationFrame(function step(t) {
      t0 = t0 || t;
      var p = Math.min(1, (t - t0) / 1400);
      b.textContent = Math.round(value * (1 - Math.pow(1 - p, 3))).toLocaleString('en-US');
      if (p < 1) requestAnimationFrame(step);
    });
  }

  // shortcut: one page of 100 releases; page through the Link header past 100 releases.
  getJson(API + '/releases?per_page=100')
    .then(function (rel) { stat('stat-downloads', totalDownloads(rel), 'Downloads from GitHub'); })
    .catch(function () {});
  getJson(API)
    .then(function (repo) { stat('stat-stars', repo.stargazers_count, 'Stars on GitHub ★'); })
    .catch(function () {});

  fetch('https://raw.githubusercontent.com/foxi69/youtube-webos/main/CHANGELOG.md')
    .then(function (r) { return r.ok ? r.text() : Promise.reject(r.status); })
    .then(function (md) {
      var rel = parse(md, 3);
      if (!rel.length) return;
      var latest = document.getElementById('latest-version');
      latest.querySelector('b').textContent = 'v' + rel[0].version;
      latest.querySelector('span').textContent = niceDate(rel[0].date);
      latest.hidden = false;
      document.getElementById('changelog-list').innerHTML = rel.map(function (r, i) {
        return '<details' + (i ? '' : ' open') + '><summary>v' + esc(r.version) +
          (i ? '' : ' <span class="tag">Latest</span>') + ' <small>' + esc(niceDate(r.date)) + '</small>' +
          chips(r.counts) + '</summary>' +
          '<div class="notes' + (i ? '' : ' clamp') + '">' + r.html + '</div>' +
          (i ? '' : '<button type="button" class="btn ghost small show-all">Show all changes</button>') + '</details>';
      }).join('');
      // The latest release opens cut to its first part; one press shows all of it.
      document.querySelector('#changelog-list .show-all').addEventListener('click', function () {
        this.previousElementSibling.classList.remove('clamp');
        this.remove();
      });
    })
    .catch(function () { /* the static link to the full changelog stays */ });
})();
