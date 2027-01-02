/**
 * The YouTube logo, the live-video filter, the Shorts entry of the left menu,
 * Hide Left Menu Entries, AI videos and Keep App Open When Paused, in the
 * bundle. The page's markup is YouTube's own on webOS 25.
 *
 *   node bench/new-features-test.cjs <bundle> [legacy|modern]
 *
 * `modern`: Chrome 87 instead of Chrome 38; the user agent is webOS 23 on both.
 */
const { createReporter, bootPage, stepTime, trustedKey, wait, UA, setting, settingRows } = require('./harness.cjs');
stepTime();

const PREMIUM_URL = 'https://www.gstatic.com/youtube/img/branding/livingroom/premium/wordmark_truncated/fullcolor_white_57_2x_v2.png';
const DEFAULT_URL = 'https://www.gstatic.com/youtube/img/branding/livingroom/youtube/wordmark/fullcolor_white_57_2x_v2.png';

// Verbatim from the capture (the "Normal" variant).
const LOGO_HTML =
  '<ytlr-logo-entity tabindex="-1" class="wnwire lJjg6 bYrvBd" style="left: 66.375rem; width: 10.125rem;">' +
  '<ytlr-thumbnail-details tabindex="-1" class="cFXl0 XVmJGe cFrowd" ' +
  `style="background-image: url(&quot;${DEFAULT_URL}&quot;);"></ytlr-thumbnail-details></ytlr-logo-entity>`;

function boot(cfg, extraHtml = '', storage = {}, before) {
  // The page's own JSON.stringify, from before the bundle hooks it.
  let NS;
  const { win, frames } = bootPage({
    inner: extraHtml,
    userAgent: UA.webos23,
    config: Object.assign({
      enableAdBlock: true, enableTrackingBlock: false, removeGlobalShorts: false,
      removeLiveVideos: false, aiVideos: 'show', removeTopLiveGames: false, removeMostRelevant: false,
      hideEndcards: false, enableLegacyEmojiFix: false,
      enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      thumbnailQuality: 'off', enableAutoLogin: false, logoStyle: 'default'
    }, cfg),
    storage,
    // The frames wait until the test runs them (pump), each called with 0.
    raf: 'manual',
    frameTime: 0,
    // Before the environment, which takes this fetch away in a legacy run.
    setup(win) {
      win.fetch = () => Promise.reject(new Error('offline'));
      NS = win.JSON.stringify;
    },
    beforeEval: before
  });
  return { win, NS, pump: frames.pump };
}

const reporter = createReporter();
const { t } = reporter;
const pad = 'z'.repeat(600);

// A shelf item in the lockupViewModel shape, with an optional LIVE badge.
function lockupItem(id, live, extraOverlayFirst) {
  const overlays = [];
  // Deliberately put a non-badge overlay first: the badge is not always [0].
  if (extraOverlayFirst) overlays.push({ thumbnailOverlayProgressBarViewModel: { p: 1 } });
  overlays.push({
    thumbnailBottomOverlayViewModel: {
      badges: [
        {
          thumbnailBadgeViewModel: {
            badgeStyle: live
              ? 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE'
              : 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT', text: live ? 'LIVE' : '12:34'
          }
        }
      ]
    }
  });
  return { lockupViewModel: { contentId: id, contentImage: { thumbnailViewModel: { overlays } } } };
}

function browse(items, extra) {
  const o = { responseContext: { _pad: pad } };
  o.contents = {
    tvBrowseRenderer: {
      content: {
        tvSurfaceContentRenderer: {
          content: {
            sectionListRenderer: {
              contents: [
                {
                  shelfRenderer: {
                    title: { runs: [{ text: 'Recommended' }] },
                    content: { horizontalListRenderer: { items } }
                  }
                }
              ]
            }
          }
        }
      }
    }
  };
  if (extra) Object.assign(o, extra);
  return o;
}
const shelfItems = (r) => r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer
  .content.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;

reporter.run(async () => {
  // ---------- 1. Logo selector ----------
  // The wordmark comes from a stylesheet rule: the computed style must beat
  // YouTube's inline one, also on a header painted again later.
  const shown = (win) => {
    const logo = win.document.querySelector('ytlr-logo-entity');
    const img = logo.querySelector('ytlr-thumbnail-details');
    const ls = win.getComputedStyle(logo);
    return { url: win.getComputedStyle(img).backgroundImage, left: ls.left, width: ls.width };
  };
  // jsdom computes rem at 16px: 66.375rem is 1062px, 10.125rem 162px.
  for (const [style, expectUrl, expectLeft, expectWidth] of [
    ['default', DEFAULT_URL, '1062px', '162px'],
    ['premium', PREMIUM_URL, '1052px', '172px']
  ]) {
    // Each starts from the other wordmark, so the rule has something to beat.
    const html = style === 'default' ? LOGO_HTML.split(DEFAULT_URL).join(PREMIUM_URL)
      .replace('left: 66.375rem; width: 10.125rem;', 'left: 65.75rem; width: 10.75rem;') : LOGO_HTML;
    const { win } = boot({ logoStyle: style }, html);
    await wait(50);
    const s = shown(win);
    t(`[logo:${style}] correct wordmark`, s.url.indexOf(expectUrl) !== -1, s.url);
    t(`[logo:${style}] left repositioned`, s.left === expectLeft, s.left);
    t(`[logo:${style}] width matches the asset`, s.width === expectWidth, s.width);
    t(`[logo:${style}] not hidden`,
      !win.document.documentElement.classList.contains('foxtended-hide-logo'));
    t(`[logo:${style}] YouTube's element is not written`,
      win.document.querySelector('ytlr-thumbnail-details').style.backgroundImage.indexOf(expectUrl) === -1);
  }
  {
    const { win } = boot({ logoStyle: 'hidden' }, LOGO_HTML);
    await wait(50);
    const cl = win.document.documentElement.classList;
    t('[logo:hidden] hide class applied', cl.contains('foxtended-hide-logo'));
    t('[logo:hidden] no wordmark class', !cl.contains('foxtended-logo-default') && !cl.contains('foxtended-logo-premium'));
    t('[logo:hidden] logo rendered hidden',
      win.getComputedStyle(win.document.querySelector('ytlr-logo-entity')).visibility === 'hidden');
  }
  {
    // An unknown stored value, even an inherited property's name: Default.
    const { win } = boot({ logoStyle: 'toString' }, LOGO_HTML);
    await wait(50);
    t('[logo] unknown value shows the Default wordmark', shown(win).url.indexOf(DEFAULT_URL) !== -1 &&
      win.document.documentElement.classList.contains('foxtended-logo-default'), shown(win).url);
  }
  {
    // A header painted only after startup, and again later with YouTube's own
    // wordmark: the rule holds with nothing run again.
    const { win } = boot({ logoStyle: 'premium' }, '');
    await wait(50);
    const app = win.document.querySelector('ytlr-app');
    app.innerHTML = LOGO_HTML;
    t('[logo] applied to a header that appears late', shown(win).url.indexOf(PREMIUM_URL) !== -1, shown(win).url);
    await wait(20);
    app.innerHTML = '';
    win.document.dispatchEvent(new win.Event('visibilitychange'));
    app.innerHTML = LOGO_HTML;
    const s = shown(win);
    t('[logo] holds on a header repainted without a page change',
      s.url.indexOf(PREMIUM_URL) !== -1 && s.left === '1052px' && s.width === '172px', JSON.stringify(s));
  }
  {
    // One wordmark class on <html>, and one stylesheet.
    const { win } = boot({ logoStyle: 'premium' }, LOGO_HTML);
    await wait(50);
    const cl = win.document.documentElement.classList;
    t('[logo] one wordmark class at a time',
      cl.contains('foxtended-logo-premium') && !cl.contains('foxtended-logo-default'));
    t('[logo] stylesheet injected once', win.document.querySelectorAll('#foxtended-logo-style').length === 1);
  }

  // ---------- 2. Live filter ----------
  {
    const { win, NS } = boot({ removeLiveVideos: true });
    await wait(300);
    const out = win.JSON.parse(NS(browse([
      lockupItem('a', false), lockupItem('b', true),
      lockupItem('c', true, true), // badge NOT at overlays[0]
      lockupItem('d', false)
    ])));
    const ids = shelfItems(out).map((i) => i.lockupViewModel.contentId);
    t('[live] live items removed', JSON.stringify(ids) === JSON.stringify(['a', 'd']), JSON.stringify(ids));
    t('[live] badge found even when it is not overlays[0]', ids.indexOf('c') === -1);
  }
  {
    // A radio station's picture is in a stack, as a playlist's.
    const { win, NS } = boot({ removeLiveVideos: true });
    await wait(300);
    const stacked = (id, live) => {
      const { contentId, contentImage } = lockupItem(id, live).lockupViewModel;
      return { lockupViewModel: { contentId, contentImage: { collectionThumbnailViewModel: { primaryThumbnail: contentImage } } } };
    };
    const ids = shelfItems(win.JSON.parse(NS(browse([stacked('station', true), stacked('playlist', false)])))).map((i) => i.lockupViewModel.contentId);
    t('[live] a live radio station goes, a playlist stays', ids.join() === 'playlist', ids.join());
  }
  {
    const { win, NS } = boot({ removeLiveVideos: false });
    await wait(300);
    const out = win.JSON.parse(NS(browse([lockupItem('a', false), lockupItem('b', true)])));
    t('[live] nothing removed when the filter is off', shelfItems(out).length === 2);
  }
  {
    // Fallback shapes, for when the viewModel schema changes again.
    const { win, NS } = boot({ removeLiveVideos: true });
    await wait(300);
    const out = win.JSON.parse(NS(browse([
      { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', x: 1 } },
      {
        tileRenderer: {
          header: {
            tileHeaderRenderer: {
              thumbnailOverlays: [
                { thumbnailOverlayTimeStatusRenderer: { style: 'LIVE' } }]
            }
          }
        }
      },
      { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_LIVE' } }
    ])));
    t('[live] tileRenderer fallbacks also filtered', shelfItems(out).length === 1,
      'left ' + shelfItems(out).length);
  }

  // ---------- 4. Shorts guide entry ----------
  {
    const { win, NS } = boot({ removeGlobalShorts: true });
    await wait(300);
    const guide = {
      responseContext: { _pad: pad }, contents: {
        tvBrowseRenderer: {
          content: {
            tvSecondaryNavRenderer: {
              sections: [{
                tvSecondaryNavSectionRenderer: {
                  tabs: [
                    { tabRenderer: { title: 'Home', endpoint: { browseEndpoint: { browseId: 'FEwhat_to_watch' } } } },
                    { tabRenderer: { title: 'Shorts', endpoint: { browseEndpoint: { browseId: 'FEshorts' } } } },
                    { tabRenderer: { title: 'Subscriptions', endpoint: { browseEndpoint: { browseId: 'FEsubscriptions' } } } }
                  ]
                }
              }]
            }
          }
        }
      }
    };
    const out = win.JSON.parse(NS(guide));
    const tabs = out.contents.tvBrowseRenderer.content.tvSecondaryNavRenderer
      .sections[0].tvSecondaryNavSectionRenderer.tabs.map((x) => x.tabRenderer.title);
    t('[guide] Shorts tab removed', JSON.stringify(tabs) === JSON.stringify(['Home', 'Subscriptions']),
      JSON.stringify(tabs));
  }
  {
    const { win, NS } = boot({ removeGlobalShorts: true });
    await wait(300);
    // guideEntryRenderer shape, identified by endpoint rather than title.
    const guide = {
      responseContext: { _pad: pad }, items: [
        { guideEntryRenderer: { title: { simpleText: 'Home' } } },
        {
          guideEntryRenderer: {
            title: { simpleText: 'Kurzfilme' },
            navigationEndpoint: { browseEndpoint: { browseId: 'FEshorts' } }
          }
        },
        { guideEntryRenderer: { title: { simpleText: 'Library' } } }
      ]
    };
    const out = win.JSON.parse(NS(guide));
    const titles = out.items.map((x) => x.guideEntryRenderer.title.simpleText);
    t('[guide] localized Shorts entry removed by endpoint',
      JSON.stringify(titles) === JSON.stringify(['Home', 'Library']), JSON.stringify(titles));
  }
  {
    // A null met before the guide must not end the search for it.
    const { win, NS } = boot({ removeGlobalShorts: true });
    await wait(300);
    const guide = {
      responseContext: { _pad: pad },
      a: { items: null, sections: null }, b: { items: null, sections: null }, c: { items: null, sections: null },
      d: {
        e: {
          guideRenderer: {
            items: [
              { guideEntryRenderer: { title: { simpleText: 'Home' } } },
              { guideEntryRenderer: { title: { simpleText: 'Shorts' }, navigationEndpoint: { browseEndpoint: { browseId: 'FEshorts' } } } }
            ]
          }
        }
      }
    };
    const out = win.JSON.parse(NS(guide));
    const titles = out.d.e.guideRenderer.items.map((x) => x.guideEntryRenderer.title.simpleText);
    t('[guide] nulls on the way do not stop the search for the guide: Shorts goes, Home stays',
      JSON.stringify(titles) === JSON.stringify(['Home']) && out.a.items === null, JSON.stringify(titles));
  }
  {
    // A flat guide `items` list after an `items: null` is still filtered.
    const { win, NS } = boot({ removeGlobalShorts: true });
    await wait(300);
    const guide = {
      responseContext: { _pad: pad }, a: { items: null },
      b: {
        c: {
          items: [
            { guideEntryRenderer: { title: { simpleText: 'Home' } } },
            { guideEntryRenderer: { title: { simpleText: 'Shorts' }, navigationEndpoint: { browseEndpoint: { browseId: 'FEshorts' } } } }
          ]
        }
      }
    };
    const out = win.JSON.parse(NS(guide));
    const titles = out.b.c.items.map((x) => x.guideEntryRenderer.title.simpleText);
    t('[guide] a flat items list after an items: null is filtered: Shorts goes, Home stays',
      JSON.stringify(titles) === JSON.stringify(['Home']) && out.a.items === null, JSON.stringify(titles));
  }
  {
    const { win, NS } = boot({ removeGlobalShorts: false });
    await wait(300);
    const guide = {
      responseContext: { _pad: pad }, items: [
        {
          guideEntryRenderer: {
            title: { simpleText: 'Shorts' },
            navigationEndpoint: { browseEndpoint: { browseId: 'FEshorts' } }
          }
        }
      ]
    };
    const out = win.JSON.parse(NS(guide));
    t('[guide] left alone when Remove Shorts is off', out.items.length === 1);
  }

  // ---------- Hide Left Menu Entries ----------
  // The guide in the shape MickLesk's fork filters: sections of entries.
  const navEntry = (title, endpoint, extra) => ({
    guideEntryRenderer: Object.assign(
      { formattedTitle: { simpleText: title }, navigationEndpoint: endpoint }, extra)
  });
  const browseTo = (id) => ({ browseEndpoint: { browseId: id } });
  const sideGuide = () => ({
    responseContext: { _pad: pad }, items: [
      {
        guideSectionRenderer: {
          items: [
            navEntry('Search', { searchEndpoint: {} }),
            navEntry('Home', browseTo('FEwhat_to_watch')),
            navEntry('Subscriptions', browseTo('FEsubscriptions'))
          ]
        }
      },
      {
        guideSectionRenderer: {
          items: [
            navEntry('Some Channel', browseTo('UCabcdefghijklmnopqrstuv'),
              { thumbnail: { thumbnails: [{ url: 'https://yt3.ggpht.com/x' }] } })
          ]
        }
      },
      {
        guideSectionRenderer: {
          items: [
            navEntry('Music', browseTo('FEtopics_music')),
            navEntry('Gaming', browseTo('FEtopics_gaming'))
          ]
        }
      }
    ]
  });
  const sideTitles = (r) => r.items.map((s) => s.guideSectionRenderer.items
    .map((x) => x.guideEntryRenderer.formattedTitle.simpleText));
  const LEARNT = JSON.stringify([
    { id: 'search', title: 'Search' }, { id: 'FEsubscriptions', title: 'Subscriptions' },
    { id: 'FEtopics_music', title: 'Music' }, { id: 'FEtopics_gaming', title: 'Gaming' }
  ]);
  {
    // Ad Blocking off: the menu is a UI setting, not one of its filters.
    const { win, NS } = boot({ enableAdBlock: false });
    await wait(300);
    const out = win.JSON.parse(NS(sideGuide()));
    t('[sidebar] nothing hidden by default', JSON.stringify(sideTitles(out)) ===
      JSON.stringify([['Search', 'Home', 'Subscriptions'], ['Some Channel'], ['Music', 'Gaming']]),
    JSON.stringify(sideTitles(out)));
    const stored = win.localStorage.getItem('foxtended-sidebar-entries');
    t('[sidebar] the entries are learnt for the panel, without Home and the channels',
      stored === LEARNT, stored);
    win.close();
  }
  {
    // webOS 25's Home (FEtopics) is never hidden, and a saved list loses it.
    const { win, NS } = boot({ enableAdBlock: false, hiddenSidebarEntries: ['FEtopics'] }, '', {
      'foxtended-sidebar-entries': JSON.stringify([{ id: 'FEtopics', title: 'Home' }, { id: 'FEtopics_music', title: 'Music' }])
    });
    await wait(300);
    const out = win.JSON.parse(NS({
      responseContext: { _pad: pad }, items: [{
        guideSectionRenderer: {
          items: [
            navEntry('Home', browseTo('FEtopics')), navEntry('Music', browseTo('FEtopics_music'))]
        }
      }]
    }));
    const stored = win.localStorage.getItem('foxtended-sidebar-entries');
    t('[sidebar] webOS 25 Home (FEtopics) stays and is not listed, also from an older saved list',
      JSON.stringify(sideTitles(out)) === '[["Home","Music"]]' &&
      stored === JSON.stringify([{ id: 'FEtopics_music', title: 'Music' }]), JSON.stringify(sideTitles(out)) + ' ' + stored);
    win.close();
  }
  for (const hidden of [[], ['FEshorts']]) {
    // The Shorts entry opens a player, not a page.
    const { win, NS } = boot({ enableAdBlock: false, hiddenSidebarEntries: hidden });
    await wait(300);
    const out = win.JSON.parse(NS({
      responseContext: { _pad: pad }, items: [{
        guideSectionRenderer: {
          items: [
            navEntry('Home', browseTo('FEtopics')), navEntry('Shorts', { reelWatchEndpoint: {} }), navEntry('Music', browseTo('FEtopics_music'))]
        }
      }]
    }));
    const stored = win.localStorage.getItem('foxtended-sidebar-entries');
    t(`[sidebar] Shorts are listed, and ${hidden.length ? 'taken out when hidden' : 'shown by default'}`,
      JSON.stringify(sideTitles(out)) === (hidden.length ? '[["Home","Music"]]' : '[["Home","Shorts","Music"]]') &&
      stored === JSON.stringify([{ id: 'FEshorts', title: 'Shorts' }, { id: 'FEtopics_music', title: 'Music' }]), JSON.stringify(sideTitles(out)) + ' ' + stored);
    win.close();
  }
  {
    const { win, NS } = boot({
      enableAdBlock: false,
      hiddenSidebarEntries: ['FEtopics_music', 'FEtopics_gaming', 'search']
    });
    await wait(300);
    const out = win.JSON.parse(NS(sideGuide()));
    t('[sidebar] hidden entries, and the section they empty, are taken out',
      JSON.stringify(sideTitles(out)) === JSON.stringify([['Home', 'Subscriptions'], ['Some Channel']]),
      JSON.stringify(sideTitles(out)));
    t('[sidebar] the hidden ones stay listed for the panel',
      win.localStorage.getItem('foxtended-sidebar-entries') === LEARNT, win.localStorage.getItem('foxtended-sidebar-entries'));
    // A flat list of entries, the shape the Shorts tests use.
    const flat = win.JSON.parse(NS({
      responseContext: { _pad: pad }, items: [
        navEntry('Home', browseTo('FEwhat_to_watch')), navEntry('Music', browseTo('FEtopics_music'))]
    }));
    t('[sidebar] a flat guide is filtered too', flat.items.length === 1 &&
      flat.items[0].guideEntryRenderer.formattedTitle.simpleText === 'Home');
    // Hidden ids are only looked for in the guide.
    const other = win.JSON.parse(NS({
      responseContext: { _pad: pad }, items: [
        { tileRenderer: { onSelectCommand: browseTo('FEtopics_music') } }]
    }));
    t('[sidebar] other responses are left alone', other.items.length === 1);
    win.close();
  }
  {
    // The settings list the learnt entries; OK on one hides it from the next guide on.
    const { win, NS } = boot({ enableAdBlock: false }, '', { 'foxtended-sidebar-entries': LEARNT });
    await wait(300);
    const menu = setting(win, 'hiddenSidebarEntries');
    const before = menu.list().map((e) => e.name + ' ' + e.note);
    t('[sidebar] the Left menu row lists the learnt entries, all shown',
      JSON.stringify(before) === JSON.stringify(['Search Shown', 'Subscriptions Shown', 'Music Shown', 'Gaming Shown']), JSON.stringify(before));
    menu.pick('Music');
    await wait(300);
    const saved = JSON.parse(win.localStorage.getItem('foxtended-configuration'));
    t('[sidebar] OK on an entry saves it as hidden',
      JSON.stringify(saved.hiddenSidebarEntries) === JSON.stringify(['FEtopics_music']), JSON.stringify(saved.hiddenSidebarEntries));
    const out = win.JSON.parse(NS(sideGuide()));
    t('[sidebar] and the next guide comes without it',
      JSON.stringify(sideTitles(out)[2]) === JSON.stringify(['Gaming']), JSON.stringify(sideTitles(out)));
    t('[sidebar] the entry is shown as hidden', menu.value === '1 hidden' && menu.list()[2].note === 'Hidden', menu.value);
    win.close();
  }
  {
    // A Hungarian TV's menu: the switches are in English all the same.
    const HU = JSON.stringify([{ id: 'search', title: 'Keresés' }, { id: 'FEsubscriptions', title: 'Feliratkozások' },
      { id: 'FElibrary', title: 'Könyvtár' }, { id: 'FEtopics_podcasts', title: 'Podcastok' }]);
    const { win } = boot({ enableAdBlock: false }, '', { 'foxtended-sidebar-entries': HU });
    await wait(300);
    const names = setting(win, 'hiddenSidebarEntries').list().map((e) => e.name);
    t('[sidebar] the switches are named in English whatever language the menu came in',
      JSON.stringify(names) === JSON.stringify(['Search', 'Subscriptions', 'Library', 'Podcasts']), JSON.stringify(names));
    win.close();
  }
  {
    // A smaller menu (fewer entries) keeps a hidden entry listed, so it can be shown again.
    const { win, NS } = boot({ enableAdBlock: false, hiddenSidebarEntries: ['FEtopics_music'] }, '',
      { 'foxtended-sidebar-entries': LEARNT });
    await wait(300);
    win.JSON.parse(NS({
      responseContext: { _pad: pad }, items: [{
        guideSectionRenderer: {
          items: [
            navEntry('Search', { searchEndpoint: {} }), navEntry('Subscriptions', browseTo('FEsubscriptions'))]
        }
      }]
    }));
    const list = JSON.parse(win.localStorage.getItem('foxtended-sidebar-entries')).map((e) => e.id).join(',');
    t('[sidebar] a smaller menu keeps the hidden entry listed, and drops the others',
      list === 'search,FEsubscriptions,FEtopics_music', list);
    win.close();
  }
  {
    // A stored value that is not a list counts as nothing hidden; the switches still work.
    const { win, NS } = boot({ enableAdBlock: false, hiddenSidebarEntries: 'oops' }, '',
      { 'foxtended-sidebar-entries': LEARNT });
    await wait(300);
    const picked = setting(win, 'hiddenSidebarEntries').pick('Music');
    t('[sidebar] with a broken stored value the entries are still listed', picked === '1 hidden', picked);
    const out = win.JSON.parse(NS(sideGuide()));
    t('[sidebar] and OK on one still hides the entry',
      JSON.stringify(sideTitles(out)[2]) === JSON.stringify(['Gaming']), JSON.stringify(sideTitles(out)));
    win.close();
  }
  {
    // The menu is filtered and learnt with nothing else on.
    const bare = { enableAdBlock: false, enableAutoLogin: false };
    const a = boot(Object.assign({ hiddenSidebarEntries: ['FEtopics_music'] }, bare), '',
      { 'foxtended-sidebar-entries': LEARNT });
    await wait(300);
    const out = a.win.JSON.parse(a.NS(sideGuide()));
    t('[sidebar] a hidden entry keeps the hook in with nothing else on',
      JSON.stringify(sideTitles(out)[2]) === JSON.stringify(['Gaming']), JSON.stringify(sideTitles(out)));
    a.win.close();
    const b = boot(bare);
    await wait(300);
    b.win.JSON.parse(b.NS(sideGuide()));
    t('[sidebar] and so does an empty list to learn',
      b.win.localStorage.getItem('foxtended-sidebar-entries') === LEARNT);
    b.win.close();
  }
  {
    const { win } = boot({}, '');
    await wait(300);
    const menu = setting(win, 'hiddenSidebarEntries');
    menu.open();
    const said = win.document.querySelector('.grp.say');
    t('[sidebar] before the menu has loaded, the row says so', !!said && /None yet/.test(said.textContent));
    win.JSON.parse(win.JSON.stringify(sideGuide()));
    await wait(50);
    // The list that is open, not one opened again.
    const names = () => Array.from(win.document.querySelectorAll('.opt span:not([class])'), (x) => x.textContent).join();
    t('[sidebar] and lists the entries once it has', names() === 'Search,Subscriptions,Music,Gaming', names());
    const chosen = () => (win.document.querySelector('.opt.focus span') || {}).textContent;
    for (let i = 0; i < 2; i++) trustedKey(win, 40, win.document.querySelector('.foxtended-ui-container'));
    const was = chosen();
    const turned = sideGuide();
    turned.items[2].guideSectionRenderer.items.reverse();
    win.JSON.parse(win.JSON.stringify(turned));
    await wait(50);
    t('[sidebar] the chosen entry stays chosen when the menu comes in another order',
      was === 'Music' && names() === 'Search,Subscriptions,Gaming,Music' && chosen() === 'Music', `${was}; ${names()}; ${chosen()}`);
    turned.items[2].guideSectionRenderer.items.pop();
    win.JSON.parse(win.JSON.stringify(turned));
    await wait(50);
    const ok = () => trustedKey(win, 13, win.document.querySelector('.foxtended-ui-container'));
    ok();
    t('[sidebar] with the chosen entry gone none is chosen, and OK hides no other one',
      names() === 'Search,Subscriptions,Gaming' && chosen() === undefined, `${names()}; ${chosen()}`);
    trustedKey(win, 40, win.document.querySelector('.foxtended-ui-container'));
    t('[sidebar] and an arrow in the same list picks one again', chosen() === 'Search' && menu.value === 'All shown', chosen() + '; ' + menu.value);
    win.close();
  }
  // The start page: the four of always, then what the menu has besides them. The settings stay open all through.
  {
    const { win, NS } = boot({ enableAdBlock: false }, '', { 'foxtended-sidebar-entries': LEARNT });
    await wait(300);
    const guide = (...ids) => {
      win.JSON.parse(NS({
        responseContext: { _pad: pad },
        items: [{ guideSectionRenderer: { items: [navEntry('Search', { searchEndpoint: {} }), navEntry('Home', browseTo('FEtopics'))].concat(ids.map((id) => navEntry(id, browseTo(id)))) } }]
      }));
      return wait(50);
    };
    const doc = win.document;
    const textOf = (selector) => (doc.querySelector(selector) || {}).textContent;
    const press = (code) => trustedKey(win, code, doc.querySelector('.foxtended-ui-container'));
    const saved = () => JSON.parse(win.localStorage.getItem('foxtended-configuration')).startPage;
    win.foxtended_showOptionsPanel(true);
    const start = setting(win, 'startPage');
    const names = () => start.list().map((e) => e.name).join();
    // The row's value, whether it is marked as changed, and the line of its list with the tick.
    const row = () => {
      const shown = start.value + (doc.querySelector('.row[data-key="startPage"]').classList.contains('mine') ? ', changed' : '');
      start.open();
      return `${shown}, tick at ${textOf('.opt.cur span')}, stored ${saved()}`;
    };
    t('[startpage] the list: the four of always, then what else the menu has, without the search',
      names() === 'Home,Subscriptions,Library,History,Music,Gaming', names());
    await guide('FEsubscriptions', 'FElibrary', 'FEmy_youtube', 'FEhistory', 'FEshorts', 'FEshorts_tv', 'FEtopics_podcasts');
    const ids = JSON.parse(win.localStorage.getItem('foxtended-sidebar-entries')).map((e) => e.id).join();
    t('[sidebar] the menu is learnt again with nothing hidden',
      ids === 'search,FEsubscriptions,FElibrary,FEmy_youtube,FEhistory,FEshorts,FEshorts_tv,FEtopics_podcasts', ids);
    t('[startpage] the list follows it: nothing twice, and no Shorts', names() === 'Home,Subscriptions,Library,History,Podcasts', names());
    await guide('FEsubscriptions', 'FEtopics_music', 'FEtopics_gaming');
    start.pick('Gaming');
    await wait(300);
    t('[startpage] a page of the menu is picked by its name and stored as its page', row() === 'Gaming, changed, tick at Gaming, stored FEtopics_gaming', row());
    t('[startpage] the picture has it chosen in the left menu, after the four', textOf('.shot').indexOf('YouTubeHomeSubscriptionsLibraryHistoryGamingGaming') === 0, textOf('.shot'));
    await guide('FEsubscriptions', 'FEtopics_music');
    t('[startpage] gone from the menu: the row says Home, the choice stays stored', row() === 'Home, tick at Home, stored FEtopics_gaming', row());
    t('[startpage] and the picture has Home chosen', textOf('.shot').indexOf('YouTubeHomeSubscriptionsLibraryHistoryHome') === 0, textOf('.shot'));
    await guide('FEsubscriptions', 'FEtopics_music', 'FEtopics_gaming');
    t('[startpage] back in the menu: the choice is as before', row() === 'Gaming, changed, tick at Gaming, stored FEtopics_gaming', row());

    // The menu comes while the list is open.
    start.value;
    start.open();
    const chosen = () => textOf('.opt.focus span');
    const was = chosen();
    await guide('FEsubscriptions', 'FEtopics_news', 'FEtopics_music', 'FEtopics_gaming');
    t('[startpage] the chosen page stays chosen when the menu comes with another before it', was === 'Gaming' && chosen() === 'Gaming', `${was}; ${chosen()}`);
    press(38);
    const onMusic = chosen();
    await guide('FEsubscriptions', 'FEtopics_gaming');
    t('[startpage] with the chosen page gone none is chosen, and the picture is of the one that is set',
      onMusic === 'Music' && chosen() === undefined && textOf('.shot').indexOf('YouTubeHomeSubscriptionsLibraryHistoryGamingGaming') === 0, `${onMusic}; ${chosen()}; ${textOf('.shot')}`);
    press(13);
    await wait(300);
    t('[startpage] OK stores nothing then', !!doc.querySelector('.opt') && saved() === 'FEtopics_gaming', saved());
    press(40);
    press(13);
    await wait(300);
    t('[startpage] and the next arrow picks from the top', saved() === 'home', saved());
    win.close();
  }

  // ---------- 3. The settings ----------
  {
    const { win } = boot({});
    await wait(300);
    const rows = settingRows(win);
    t('[settings] rows for the live videos, the AI videos and the YouTube logo',
      ['removeLiveVideos', 'aiVideos', 'logoStyle'].every((key) => rows.some((r) => r.key === key)), rows.length + ' rows');
  }

  {
    // AI videos can be set with the ads shown too: Marked works there.
    const h = boot({ enableAdBlock: false, aiVideos: 'remove' });
    await wait(300);
    const row = setting(h.win, 'aiVideos');
    t('[settings] AI videos shows the stored choice, and says what Hidden needs',
      row.value === 'Hidden' && /Hidden needs Ads set to Hidden/.test(row.text), row.value + ' ' + row.text);
    t('[settings] AI videos can be set with the ads shown', !row.dead && row.pick('Marked') === 'Marked' && setting(h.win, 'enableAdBlock').value === 'Shown', row.value);
    h.win.close();
  }
  {
    const h = boot({});
    await wait(300);
    const row = setting(h.win, 'audioOnlyStream');
    t('[settings] Sound only says what happens to the picture', row.value === 'Picture hidden' && row.step() === 'Picture not downloaded', row.value);
    h.win.close();
  }
  {
    const h = boot({ enableAdBlock: true, aiVideos: 'show' });
    await wait(300);
    const row = setting(h.win, 'aiVideos');
    t('[settings] AI videos starts at Shown', row.value === 'Shown', row.value);
    t('[settings] then Marked', row.step() === 'Marked', row.value);
    row.step();
    await wait(300);
    t('[settings] ...then Hidden', row.value === 'Hidden', row.value);
    const saved = JSON.parse(h.win.localStorage.getItem('foxtended-configuration'));
    t('[settings] the choice persists as one setting', saved.aiVideos === 'remove' && !('markAiVideos' in saved) && !('removeAiVideos' in saved), JSON.stringify([saved.aiVideos, saved.markAiVideos, saved.removeAiVideos]));
    h.win.close();
    const h2 = boot(saved);
    await wait(300);
    t('[settings] the stored choice is shown after a restart', setting(h2.win, 'aiVideos').value === 'Hidden');
    h2.win.close();
  }

  {
    // Keep App Open When Paused: YouTube's exit timer still gets an id, as
    // YouTube clears it on play, and the option is read when it fires.
    const run = (cfg, delay) => {
      const timers = [];
      const h = boot(cfg, '', {}, (win) => {
        win.setTimeout = (fn, delay) => { timers.push({ fn, delay }); return timers.length; };
      });
      const start = timers.length;
      let exited = 0, other = 0;
      const idleId = h.win.setTimeout(function () { h.win.console.info('Exiting app due to playback idleness, last state = 2'); exited++; }, delay);
      const otherFn = function () { other++; };
      h.win.setTimeout(otherFn, delay);
      const odd = function () { other++; };
      odd.toString = () => { throw new Error('no source'); };
      let threw = false;
      try { h.win.setTimeout(odd, delay); } catch { threw = true; }
      const mine = timers.slice(start);
      for (const tm of mine) tm.fn();
      h.win.close();
      return { idle: idleId === start + 1, exited, other, threw, passedOn: mine.length === 3 && mine[1].fn === otherFn && mine[2].fn === odd && mine.every((tm) => tm.delay === delay) };
    };
    // 20 minutes with a display, 2 hours without one.
    for (const delay of [1200000, 7200000]) {
      const off = run({}, delay);
      t(`Keep App Open When Paused off: YouTube's exit timer runs (${delay} ms)`, off.idle && off.exited === 1, JSON.stringify(off));
      const on = run({ keepAppOpenWhenPaused: true }, delay);
      t(`on: the paused-idle exit timer is started but does nothing (${delay} ms)`, on.idle && on.exited === 0, JSON.stringify(on));
      t(`other timers, and one whose source cannot be read, are passed on as they are (${delay} ms)`, on.passedOn && on.other === 2 && !on.threw, JSON.stringify(on));
    }
  }
});
