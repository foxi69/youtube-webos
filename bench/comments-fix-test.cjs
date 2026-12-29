/**
 * The comments panel fix (comments-fix.js) against the stylesheets it looks
 * for. YouTube's CSS for the panel's closing class collapses the panel to 0x0
 * while the list still measures its rows, so they come back 0 tall on the next
 * open. The fix finds those rules, wherever they are and also when they arrive
 * late, and keeps the panel laid out but invisible.
 *
 *   node bench/comments-fix-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, wait, stepTime } = require('./harness.cjs');

// A clock moved by wait(): the retries come once a second.
stepTime();

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const code = readBundle();

const { t, run } = createReporter();

// The panel as YouTube draws it, closing: overlay, content box, comment row.
const PANEL = `<ytlr-animated-overlay class="frHKed"><div class="AmQJbe">
  <ytlr-engagement-panel-section-list-renderer><div class="row" tabindex="0">A comment</div>
  </ytlr-engagement-panel-section-list-renderer></div></ytlr-animated-overlay>
  <button id="elsewhere" tabindex="0">Home</button>`;
const OVERLAY_SEL = 'ytlr-animated-overlay.frHKed .AmQJbe';

/** The bundle on a page with `css` (YouTube's stylesheet) in <head>. */
function boot(css, opts = {}) {
  const infos = [];
  const { win, doc, errors } = bootPage({
    code,
    head: css ? `<style id="yt-css">${css}</style>` : '',
    bodyClass: 'WEB_PAGE_TYPE_WATCH',
    inner: PANEL,
    url: 'https://www.youtube.com/tv#/watch?v=abcdefghijk',
    console: { info: (...a) => { const s = a.join(' '); if (s.indexOf('[CommentsFix]') !== -1) infos.push(s); } },
    config: {
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      enableDeArrow: false, thumbnailQuality: 'off', enableAutoLogin: false,
      checkForUpdates: false, showWhatsNew: false, enableLegacyEmojiFix: false
    },
    fetch: 'pending',
    beforeEval: opts.before
  });
  const fix = () => doc.getElementById('foxtended-comments-close-fix');
  const fixText = () => (fix() || {}).textContent || '';
  // Focus landing on `el`, as the remote moves it there.
  const focus = (el) => el.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));
  const addSheet = (text) => {
    const s = doc.createElement('style');
    s.textContent = text;
    doc.head.appendChild(s);
  };
  const box = () => win.getComputedStyle(doc.querySelector('.AmQJbe'));
  return { win, doc, errors, infos, fix, fixText, focus, addSheet, box };
}

const until = async (check, ms) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) return false;
    await wait(20);
  }
  return true;
};

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  // ---- YouTube's collapsing rule already on the page ----
  {
    const h = boot(`${OVERLAY_SEL} { height: 0px; }
      ytlr-animated-overlay.frHKed .fade { opacity: 0; }
      .AmQJbe.other { display: none; }`);
    t(n('the override is in <head> at start'), !!h.fix() && h.fix().parentNode === h.doc.head);
    t(n('...for the rule that zero-sizes the panel under the closing class'),
      h.fixText().indexOf(OVERLAY_SEL + ' {') === 0, h.fixText());
    t(n('...not for a closing-class rule that only fades'), h.fixText().indexOf('.fade') === -1, h.fixText());
    t(n('...nor for a rule without the closing class'), h.fixText().indexOf('.other') === -1, h.fixText());
    const cs = h.box();
    t(n('the closing panel keeps its size (the list never measures 0)'),
      cs.height === 'auto' && cs.display === 'block', `height=${cs.height} display=${cs.display}`);
    t(n('...and is invisible while it closes'), cs.visibility === 'hidden', cs.visibility);
    t(n('found at start: reported once'), h.infos.length === 1 && /applied to: ytlr-animated-overlay\.frHKed \.AmQJbe$/.test(h.infos[0]),
      h.infos.join(' | '));
    h.focus(h.doc.querySelector('.row'));
    await wait(30);
    t(n('found: focus in the panel scans no more'), h.infos.length === 1, h.infos.join(' | '));
    t(n('no page errors'), h.errors.length === 0, h.errors.join(' | '));
  }

  // ---- The other closing class, the other ways to collapse, @media ----
  {
    const h = boot(`@media (min-width: 1px) { ytlr-animated-overlay.xmQAdc .AmQJbe { display: none; } }
      @supports (display: block) { @media (min-width: 1px) { .xmQAdc .list { max-height: 0; } } }
      .frHKed .rail { width: 0rem; }
      .frHKed .grow { height: 10px; width: 1px; }`);
    const text = h.fixText();
    t(n('a display:none rule inside @media is found'), text.indexOf('ytlr-animated-overlay.xmQAdc .AmQJbe {') !== -1, text);
    t(n('a max-height: 0 rule two blocks deep is found'), text.indexOf('.xmQAdc .list {') !== -1, text);
    t(n('a width: 0rem rule is found'), text.indexOf('.frHKed .rail {') !== -1, text);
    t(n('a closing-class rule with real sizes is left alone'), text.indexOf('.grow') === -1, text);
    t(n('each override undoes only what its rule collapses, and hides'),
      text === 'ytlr-animated-overlay.xmQAdc .AmQJbe { display: block !important; visibility: hidden !important; }\n' +
      '.xmQAdc .list { max-height: none !important; visibility: hidden !important; }\n' +
      '.frHKed .rail { width: auto !important; visibility: hidden !important; }',
      text);
  }

  // ---- Selectors read as CSS reads them ----
  {
    // A class that only starts like a closing class is another one; an escaped
    // comma and a trailing U+00A0 are part of a name; any zero length counts.
    // jsdom drops the escape that Chrome keeps, so these rules come as Chrome
    // gives them, in an adopted sheet.
    const h = boot('.frHKed-extra, .frHKed .row { height: 0em; }\n.frHKed .tail\u00a0 { max-height: 0.0vh; }', {
      before(win) {
        Object.defineProperty(win.document, 'adoptedStyleSheets', {
          configurable: true,
          value: [{
            cssRules: [
              { selectorText: '.zylon-a, .frHKed .esc\\,x', style: { height: '0px' } },
              { selectorText: '.other\\.frHKed, .pair\\\\.frHKed', style: { height: '0px' } },
              // An escaped quote in a class name starts no quoted value.
              { selectorText: '.lead\\".frHKed .AmQJbe[data-x="yes"]', style: { height: '0px' } },
              // A closing class in a quoted value or inside :not() does not
              // count.
              { selectorText: '.zylon-q[data-label=".frHKed"]', style: { height: '0px' } },
              { selectorText: '.AmQJbe:not(.frHKed), .frHKed .kept:not(.x)', style: { display: 'none' } },
              // Twice negated, the closing class is selected again.
              { selectorText: 'ytlr-animated-overlay:not(:not(.frHKed)) .AmQJbe', style: { height: '0px' } }
            ]
          }]
        });
      }
    });
    const text = h.fixText();
    t(n('selectors: a longer class name is not a closing class'), text.indexOf('.frHKed-extra') === -1, text);
    t(n('selectors: 0em is a zero height'),
      text.indexOf('.frHKed .row { height: auto !important; visibility: hidden !important; }') !== -1, text);
    t(n('selectors: an escaped comma stays in its selector'),
      text.indexOf('.frHKed .esc\\,x { height: auto !important; visibility: hidden !important; }') !== -1 &&
      text.indexOf('zylon-a') === -1, text);
    t(n('selectors: an escaped dot is part of another class name'), text.indexOf('.other\\.frHKed') === -1, text);
    t(n('selectors: a closing class in a quoted value is no closing class'), text.indexOf('zylon-q') === -1, text);
    t(n('selectors: a closing class inside :not() is no closing class; one outside it still is'),
      text.indexOf('.AmQJbe:not(.frHKed)') === -1 && text.indexOf('.frHKed .kept:not(.x) { display: block') !== -1, text);
    t(n('selectors: a closing class inside :not(:not()) is one again'),
      text.indexOf('ytlr-animated-overlay:not(:not(.frHKed)) .AmQJbe { height: auto !important;') !== -1, text);
    t(n('selectors: an escaped quote starts no quoted value'),
      text.indexOf('.lead\\".frHKed .AmQJbe[data-x="yes"] { height: auto !important;') !== -1, text);
    t(n('selectors: a dot after an escaped backslash starts a closing class'),
      text.indexOf('.pair\\\\.frHKed { height: auto !important;') !== -1, text);
    t(n('selectors: U+00A0 at the end of a name stays, and 0.0vh is a zero max-height'),
      text.indexOf('.frHKed .tail\u00a0 { max-height: none !important; visibility: hidden !important; }') !== -1, JSON.stringify(text));
  }

  // ---- A minified list: rules with the same body merged into one ----
  {
    const h = boot(`.zylon-hidden, ${OVERLAY_SEL}, :is(.a, .b).frHKed .x { height: 0px; width: 0px; }
      .zylon-q[data-label="]"], .frHKed .list, .zylon-other[data-label="("], .frHKed .more { display: none; }`, {
      before(win) {
        // YouTube's own inline width on the panel's box.
        win.document.querySelector('.AmQJbe').style.width = '640px';
        const z = win.document.createElement('div');
        z.className = 'zylon-hidden';
        win.document.body.appendChild(z);
      }
    });
    const text = h.fixText();
    t(n('merged list: only its closing-class selectors are overridden'),
      text === `${OVERLAY_SEL} { height: auto !important; width: auto !important; visibility: hidden !important; }\n` +
      ':is(.a, .b).frHKed .x { height: auto !important; width: auto !important; visibility: hidden !important; }\n' +
      '.frHKed .list { display: block !important; visibility: hidden !important; }\n' +
      '.frHKed .more { display: block !important; visibility: hidden !important; }',
      text);
    t(n('merged list: an unrelated class in it keeps its own rule'),
      h.win.getComputedStyle(h.doc.querySelector('.zylon-hidden')).height === '0px' &&
      h.win.getComputedStyle(h.doc.querySelector('.zylon-hidden')).visibility !== 'hidden',
      h.win.getComputedStyle(h.doc.querySelector('.zylon-hidden')).height);
    t(n('merged list: reported per selector'),
      h.infos.length === 1 && h.infos[0].endsWith(`applied to: ${OVERLAY_SEL} , :is(.a, .b).frHKed .x , .frHKed .list , .frHKed .more`), h.infos.join(' | '));
  }
  {
    // Only height collapses: the panel keeps YouTube's inline width.
    const h = boot(`${OVERLAY_SEL} { height: 0px; }`, {
      before(win) { win.document.querySelector('.AmQJbe').style.width = '640px'; }
    });
    t(n('a height-only rule: the inline width stays'), h.box().width === '640px' && h.box().height === 'auto', `${h.box().width} ${h.box().height}`);
  }

  // ---- A constructed sheet, and a cross-origin one that cannot be read ----
  {
    const h = boot('', {
      before(win) {
        // A cross-origin <link> sheet: reading its rules throws, as in Chrome.
        const real = Object.getOwnPropertyDescriptor(win.Document.prototype, 'styleSheets').get;
        const locked = { get cssRules() { throw new win.DOMException('cross-origin', 'SecurityError'); } };
        Object.defineProperty(win.document, 'styleSheets', {
          configurable: true,
          get() { const list = [locked]; const own = real.call(this); for (let i = 0; i < own.length; i++) list.push(own[i]); return list; }
        });
        // A constructed sheet (Chrome 73+), and one whose rules cannot be read.
        const sheet = new win.CSSStyleSheet();
        sheet.insertRule('ytlr-animated-overlay.frHKed .AmQJbe { height: 0px; }', 0);
        win.document.adoptedStyleSheets = [locked, sheet];
      }
    });
    t(n('a rule in an adopted sheet is found, past sheets that cannot be read'),
      h.fixText().indexOf(OVERLAY_SEL + ' {') === 0, h.fixText());
    t(n('unreadable sheets: no page errors'), h.errors.length === 0, h.errors.join(' | '));
  }

  // ---- No rule yet: the fallback, then the scan when a panel takes focus ----
  {
    const h = boot('');
    t(n('no rule at start: the fallback override'),
      h.fixText() === 'ytlr-animated-overlay.frHKed .AmQJbe, ytlr-animated-overlay.frHKed .AmQJbe * { display: revert !important; }',
      h.fixText());
    t(n('...without a report at start'), h.infos.length === 0, h.infos.join(' | '));
    h.focus(h.doc.getElementById('elsewhere'));
    t(n('focus outside a panel scans nothing'), h.infos.length === 0, h.infos.join(' | '));
    // A focusin on the document itself (no element to look up from).
    h.doc.dispatchEvent(new h.win.FocusEvent('focusin'));
    t(n('a focusin with no element scans nothing'), h.infos.length === 0, h.infos.join(' | '));
    h.focus(h.doc.querySelector('.AmQJbe'));
    t(n('focus in the panel scans and reports the fallback'),
      h.infos.length === 1 && /No collapsing close rule found \(scan 1\/3\), using fallback/.test(h.infos[0]), h.infos.join(' | '));
    // YouTube's CSS arrives; the next panel opens before the startup retry.
    h.addSheet(`${OVERLAY_SEL} { height: 0px; }`);
    h.focus(h.doc.querySelector('ytlr-engagement-panel-section-list-renderer .row'));
    t(n('the next panel focus finds the rule at once'), h.fixText().indexOf(OVERLAY_SEL + ' {') === 0, h.fixText());
    t(n('...in the same <style>, not a second one'),
      h.doc.querySelectorAll('#foxtended-comments-close-fix').length === 1);
    t(n('...and the panel keeps its size'), h.box().height === 'auto' && h.box().visibility === 'hidden', h.box().height);
    const before = h.infos.length;
    h.focus(h.doc.querySelector('.row'));
    h.focus(h.doc.querySelector('.row'));
    t(n('found on focus: no more scans'), h.infos.length === before && before === 2, h.infos.join(' | '));
  }

  // ---- At most three focus scans; the startup retry carries on ----
  {
    const h = boot('');
    const row = h.doc.querySelector('.row');
    for (let i = 0; i < 5; i++) h.focus(row);
    const misses = h.infos.filter((s) => /No collapsing close rule found/.test(s));
    t(n('five panel focuses, three scans'), misses.length === 3 && /scan 3\/3/.test(misses[2]), misses.join(' | '));
    // YouTube's CSS comes late, the focus scans spent: the retry finds it.
    h.addSheet(`${OVERLAY_SEL} { height: 0px; }`);
    h.focus(row);
    t(n('...the fourth focus does not scan'), h.fixText().indexOf('display: revert') !== -1, h.fixText());
    const found = await until(() => h.fixText().indexOf(OVERLAY_SEL + ' {') === 0, 5000);
    t(n('the startup retry finds CSS that loads late'), found, h.fixText());
    t(n('...and reports it'), /applied to/.test(h.infos[h.infos.length - 1]), h.infos.join(' | '));
    t(n('scans: no page errors'), h.errors.length === 0, h.errors.join(' | '));
  }

  // ---- What a scan reads: most of YouTube's rules name no closing class ----
  {
    let reads = 0;
    let parsed = 0;
    // A rule that counts how often its selector is asked for, and how often that
    // is read the way CSS does (its quoted values first).
    const rule = (text) => ({
      get selectorText() {
        reads++;
        return Object.assign(new String(text), { replace(...args) { parsed++; return text.replace(...args); } });
      },
      style: { height: '0px' }
    });
    const group = { cssRules: [rule('.zylon-b')] }; // an @media block
    const sheet = { cssRules: [rule('.zylon-a .row'), rule('.zylon-a:not(.x)'), group] };
    const h = boot('', {
      before(win) { Object.defineProperty(win.document, 'adoptedStyleSheets', { configurable: true, value: [sheet] }); }
    });
    t(n('a scan asks each rule for its selector once'), reads === 3, reads);
    t(n('...and reads none that has no text of a closing class'), parsed === 0, parsed);
    await wait(3500);
    t(n('the retries leave a sheet read before alone'), reads === 3, reads);
    // A rule put into a block does not change the sheet's number of rules.
    group.cssRules.push(rule('.frHKed .inner'));
    h.focus(h.doc.querySelector('.row'));
    t(n('focus in a panel reads every sheet again'),
      h.fixText() === '.frHKed .inner { height: auto !important; visibility: hidden !important; }', h.fixText());
    t(n('...a selector with the text of a closing class is read'), parsed > 0, parsed);
  }
  {
    // A rule added to a sheet that was read before.
    const sheet = { cssRules: [{ selectorText: '.zylon-a', style: {} }] };
    const h = boot('', {
      before(win) { Object.defineProperty(win.document, 'adoptedStyleSheets', { configurable: true, value: [sheet] }); }
    });
    await wait(1500);
    t(n('the sheet has no closing rule yet'), h.fixText().indexOf('display: revert') !== -1, h.fixText());
    sheet.cssRules.push({ selectorText: '.frHKed .late', style: { height: '0px' } });
    await wait(1000);
    t(n('a rule added to it is found by the next retry'),
      h.fixText() === '.frHKed .late { height: auto !important; visibility: hidden !important; }', h.fixText());
  }

  // ---- Read from the text: a rule asked for stays in memory ----
  const FALLBACK = 'ytlr-animated-overlay.frHKed .AmQJbe, ytlr-animated-overlay.frHKed .AmQJbe * { display: revert !important; }';
  {
    // How often the page's rules are asked for their selector.
    let asked = 0;
    const before = (win) => {
      asked = 0;
      const own = Object.getOwnPropertyDescriptor(win.CSSStyleRule.prototype, 'selectorText');
      Object.defineProperty(win.CSSStyleRule.prototype, 'selectorText', { configurable: true, get() { asked++; return own.get.call(this); } });
    };
    const h = boot(`.zylon-a { height: 0px; }/*! rtl:ignore */.zylon-b { color: red; }${OVERLAY_SEL}{height:0;width:1px}.zylon-c { width: 0px; }`, { before });
    t(n('text: the closing rule of a <style> is found'),
      h.fixText() === `${OVERLAY_SEL} { height: auto !important; visibility: hidden !important; }`, h.fixText());
    t(n('text: ...and no rule of the page was asked for'), asked === 0, asked);
    // What the text does not tell for sure is left to the sheet's rules.
    const own = [
      ['a quoted brace', '.frHKed .list[data-label="}"]', ''],
      ['a class in an address', '.frHKed .list', '.zylon-a { background: url(x.frHKed.png); }'],
      ['a pseudo-class', '.frHKed .list:hover', ''],
      ['a comment before the rule', '.frHKed .list', '.zylon-a { color: red; } /* .zylon-b */']
    ];
    for (const [what, sel, rest] of own) {
      const g = boot(`${rest} ${sel} { height: 0px; }`, { before });
      t(n(`text: ${what}: the rules are asked, and the closing one is found`),
        asked > 0 && g.fixText() === `${sel} { height: auto !important; visibility: hidden !important; }`, `${asked} ${g.fixText()}`);
    }
    const c = boot(`/* .zylon-a { color: red; } ${OVERLAY_SEL} { height: 0px; } */ .zylon-b { color: red; }`, { before });
    t(n('text: a rule in a comment is no rule'), c.fixText() === FALLBACK, c.fixText());
    // In a block: an engine drops the whole of one it does not know, and a nested rule is no rule without its parent.
    const m = boot(`.zylon-a { color: red; } @media all { .zylon-b { color: red; } ${OVERLAY_SEL} { height: 0px; } }`, { before });
    t(n('text: a rule in a block: the rules are asked, and it is found'),
      asked > 0 && m.fixText() === `${OVERLAY_SEL} { height: auto !important; visibility: hidden !important; }`, `${asked} ${m.fixText()}`);
    const e = boot('.zylon-a { .frHKed .list { height: 0px; } } .zylon-b { color: red; }', { before });
    t(n('text: a rule nested in another is not taken without its parent'), e.fixText() === FALLBACK, e.fixText());
  }
  {
    // Rules put in one by one: the <style> has no text, or keeps the one it had.
    const h = boot('', {
      before(win) {
        const s = win.document.head.appendChild(win.document.createElement('style'));
        s.sheet.insertRule(`${OVERLAY_SEL} { height: 0px; }`, 0);
      }
    });
    t(n('text: a <style> without text is read by its rules'), h.fixText().indexOf(OVERLAY_SEL + ' {') === 0, h.fixText());
    const g = boot('.zylon-a { color: red; }');
    t(n('text: no closing rule yet'), g.fixText() === FALLBACK, g.fixText());
    g.doc.getElementById('yt-css').sheet.insertRule('.frHKed .late { height: 0px; }', 0);
    await wait(1100);
    t(n('text: a rule put into it later is found by the next retry'),
      g.fixText() === '.frHKed .late { height: auto !important; visibility: hidden !important; }', g.fixText());
  }
  {
    // YouTube's one file, a <link>: its text is not in the page, and the closing rule is not in it today.
    let asked = 0;
    const rule = (text) => ({ get selectorText() { asked++; return text; }, style: { height: '0px' } });
    const page = () => {
      asked = 0;
      return boot('', {
        before(win) {
          const file = { ownerNode: win.document.createElement('link'), cssRules: [rule('.zylon-a'), rule('.frHKed .in-file')] };
          const real = Object.getOwnPropertyDescriptor(win.Document.prototype, 'styleSheets').get;
          Object.defineProperty(win.document, 'styleSheets', { configurable: true, get() { return [file].concat(Array.from(real.call(this))); } });
        }
      });
    };
    const found = '.frHKed .in-file { height: auto !important; visibility: hidden !important; }';
    const h = page();
    await wait(9900);
    t(n('file: not read in the first ten seconds'), asked === 0 && h.fixText() === FALLBACK, `${asked} ${h.fixText()}`);
    await wait(200);
    t(n('file: ...then its closing rule is found'), h.fixText() === found, h.fixText());
    const g = page();
    g.focus(g.doc.querySelector('.row'));
    t(n('file: focus in a panel does not wait'), g.fixText() === found, g.fixText());
  }
});
