/**
 * The features ported from MickLesk's fork: the feed filters (watched, length, channels, title
 * keywords), Prefer Original Audio, the long-press menu entries and their actions, the panel
 * rows and list editors, the Left/Right seek step and the Start Page. Also Hide Recommended
 * Videos Under the Player.
 *
 * Usage: node bench/feed-features-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, trustedKey, wait, stepTime, UA, setting, settingRows } = require('./harness.cjs');

const ENTER = 13;
const RIGHT = 39;
const pad = 'z'.repeat(600);

function boot(cfg, opts = {}) {
  let NS;
  const { win, errors, frames } = bootPage({
    // An empty body class is the browse page too.
    bodyClass: opts.bodyClass || 'WEB_PAGE_TYPE_BROWSE',
    inner: opts.html || '',
    url: opts.url,
    // The webOS 23 user agent in both runs.
    userAgent: UA.webos23,
    launchParams: opts.launchParams || '{}',
    storage: opts.storage,
    raf: 'manual',
    config: Object.assign({
      enableAdBlock: true, enableLegacyEmojiFix: false, enableSponsorBlock: false,
      enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false
    }, cfg),
    consoleErrors: false,
    setup: (w) => {
      if (opts.yttv) w._yttv = opts.yttv(w);
      if (opts.hl) w.ytcfg = { get: (k) => (k === 'HL' ? opts.hl : undefined) };
      // webOS 3-5: no Intl.RelativeTimeFormat, so the table is read.
      if (opts.noIntl) { const intl = Object.create(w.Intl); intl.RelativeTimeFormat = undefined; w.Intl = intl; }
      NS = w.JSON.stringify;
    },
    // Set after the downgrade, so the bundle's polyfill leaves it in place.
    fetch: opts.fetch || (() => Promise.reject(new Error('offline')))
  });
  const parse = (obj) => win.JSON.parse(NS(obj));
  const config = () => JSON.parse(win.localStorage.getItem('foxtended-configuration'));
  return { win, errors, parse, config, pump: frames.pump };
}

// A key on `target`, or on what has the focus.
function key(win, code, target, type = 'keydown') {
  return trustedKey(win, code, target || win.document.activeElement || win.document.body, type);
}

const { t, run } = createReporter();
stepTime();

// --- Items in the shapes YouTube sends ---

function tile(id, { title = 'Video ' + id, channel = 'Some Channel', watched, duration = '10:00', style = 'TILE_STYLE_YTLR_DEFAULT', longPress } = {}) {
  const overlays = [];
  if (duration) overlays.push({ thumbnailOverlayTimeStatusRenderer: { text: { simpleText: duration } } });
  if (watched !== undefined) overlays.push({ thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: watched } });
  return {
    tileRenderer: {
      style, contentId: id,
      onSelectCommand: { watchEndpoint: { videoId: id } },
      header: { tileHeaderRenderer: { thumbnailOverlays: overlays, thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' }] } } },
      metadata: {
        tileMetadataRenderer: {
          title: { simpleText: title }, lines: [
            { lineRenderer: { items: [{ lineItemRenderer: { text: { runs: [{ text: channel }] } } }] } }
          ]
        }
      },
      onLongPressCommand: longPress
    }
  };
}

function lockup(id, { title = 'Video ' + id, channel = 'Some Channel', watched, duration = '10:00', longPress } = {}) {
  const badges = duration ? [{ thumbnailBadgeViewModel: { text: duration, badgeStyle: 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT' } }] : [];
  const bottom = { badges };
  if (watched !== undefined) bottom.progressBar = { thumbnailOverlayProgressBarViewModel: { startPercent: watched } };
  return {
    lockupViewModel: {
      contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
      contentImage: {
        thumbnailViewModel: {
          image: { sources: [{ url: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' }] },
          overlays: [{ thumbnailBottomOverlayViewModel: bottom }]
        }
      },
      metadata: {
        lockupMetadataViewModel: {
          title: { content: title }, metadata: {
            contentMetadataViewModel: {
              metadataRows: [{ metadataParts: [{ text: { content: channel } }] }]
            }
          }
        }
      },
      rendererContext: { commandContext: { onTap: { innertubeCommand: { watchEndpoint: { videoId: id } } }, onLongPress: longPress } }
    }
  };
}

function browse(items, browseId) {
  const responseContext = { _pad: pad };
  if (browseId) responseContext.serviceTrackingParams = [{ service: 'GFEEDBACK', params: [{ key: 'browse_id', value: browseId }] }];
  return {
    responseContext, contents: {
      tvBrowseRenderer: {
        content: {
          tvSurfaceContentRenderer: {
            content: {
              sectionListRenderer: {
                contents: [{
                  shelfRenderer: {
                    title: { runs: [{ text: 'Recommended' }] },
                    content: { horizontalListRenderer: { items } }
                  }
                }]
              }
            }
          }
        }
      }
    }
  };
}
const itemsOf = (r) => r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content
  .sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
const ids = (r) => itemsOf(r).map((i) => (i.tileRenderer || i.lockupViewModel).contentId).join(',');

run(async () => {
  // ---- Feed filters ----
  {
    const filters = { hideWatchedVideos: true, minVideoLength: '5', blockedChannels: ['Spam Channel'], blockedKeywords: ['clickbait'] };
    const feed = () => browse([
      tile('watched95__', { watched: 95 }),
      tile('watched50__', { watched: 50 }),
      lockup('short310___', { duration: '3:10' }),
      lockup('long1234___', { duration: '12:34', channel: 'Good' }),
      lockup('spamchan___', { channel: 'SPAM channel' }),
      tile('keyword____', { title: 'This CLICKBAIT will shock you' }),
      lockup('lockwatch__', { watched: 100 }),
      lockup('noduration_', { duration: null }),
      lockup('hourlong___', { duration: '1:02:03' })
    ]);
    const { win, parse, errors } = boot(filters);
    t('feed filters drop watched, short, blocked channel and keyword items',
      ids(parse(feed())) === 'watched50__,long1234___,noduration_,hourlong___', ids(parse(feed())));
    {
      // A badge that is no length is passed over, the length after it is read.
      const badged = (id, duration) => {
        const item = lockup(id, { duration });
        item.lockupViewModel.contentImage.thumbnailViewModel.overlays[0].thumbnailBottomOverlayViewModel.badges
          .unshift({ thumbnailBadgeViewModel: { text: 'NEW' } });
        return item;
      };
      const r = ids(parse(browse([badged('newshort___', '3:10'), badged('newlong____', '12:34')])));
      t('a badge that is no length (NEW) is passed over: the length after it still drops a short video, keeps a long one',
        r === 'newlong____', r);
    }

    {
      // Finnish, Danish, Indonesian and Sinhala write 3.10.
      const r = ids(parse(browse([lockup('dotshort___', { duration: '3.10' }), lockup('dotlong____', { duration: '12.34' }), tile('dothour____', { duration: '1.02.03' })])));
      t('a length written with dots is read too', r === 'dotlong____,dothour____', r);
    }

    t('the history keeps watched videos (browse_id in the response)',
      ids(parse(Object.assign(feed(), browse(itemsOf(feed()), 'FEhistory')))).indexOf('watched95__') !== -1);
    win.location.hash = '#/browse?c=VLWL';
    t('a playlist in the address keeps watched videos', ids(parse(feed())).indexOf('lockwatch__') !== -1);
    win.location.hash = '#/browse?c=FEsubscriptions';
    t('Subscriptions hides watched videos', ids(parse(feed())).indexOf('watched95__') === -1);
    // A malformed escape in the address names no page: the filters still run.
    win.location.hash = '#/browse?c=%E0%A4%A';
    t('a malformed c= in the address still filters the feed',
      ids(parse(feed())) === 'watched50__,long1234___,noduration_,hourlong___', ids(parse(feed())));
    win.location.hash = '#/browse?c=FEsubscriptions';

    const watchNext = {
      responseContext: { _pad: pad },
      contents: {
        singleColumnWatchNextResults: {
          pivot: {
            sectionListRenderer: {
              contents: [
                { shelfRenderer: { content: { horizontalListRenderer: { items: [lockup('pivotspam__', { channel: 'Spam Channel' }), lockup('pivotok____')] } } } }
              ]
            }
          }
        }
      }
    };
    const next = parse(watchNext);
    const pivotIds = next.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents[0]
      .shelfRenderer.content.horizontalListRenderer.items.map((i) => i.lockupViewModel.contentId).join(',');
    t('the videos beside the player are filtered too', pivotIds === 'pivotok____', pivotIds);
    t('no jsdomError (feed filters)', errors.length === 0, errors[0]);
  }
  // ---- Longer than ----
  {
    // A stream live now has a word where the length is, a playlist its number of videos.
    const feed = () => [tile('short059___', { duration: '0:59' }), tile('under2h____', { duration: '1:59:59' }), tile('just2h_____', { duration: '2:00:00' }), tile('over2h_____', { duration: '2:00:01' }),
      lockup('lockup1h___', { duration: '1:00:00' }), lockup('lockup11h__', { duration: '11:54:58' }), tile('livenow____', { duration: 'LIVE' }), tile('nolength___', { duration: null }),
      lockup('playlist___', { duration: '312 videos' }), { videoRenderer: { videoId: 'oldlong____', title: { simpleText: 'Old' }, lengthText: { simpleText: '3:10:00' } } }];
    const ofAll = (r) => itemsOf(r).map((i) => (i.videoRenderer ? i.videoRenderer.videoId : (i.tileRenderer || i.lockupViewModel).contentId)).join();
    const all = ofAll(browse(feed()));
    const long = boot({ maxVideoLength: '120' });
    let got = ofAll(long.parse(browse(feed())));
    t('Longer than 2 hours: longer ones go, one of just that length, a live stream and what has no length stay',
      got === 'short059___,under2h____,just2h_____,lockup1h___,livenow____,nolength___,playlist___', got);
    got = ofAll(boot({}).parse(browse(feed())));
    t('...Off: all of them stay', got === all && setting(long.win, 'maxVideoLength').value === '2 hours' && setting(boot({}).win, 'maxVideoLength').value === 'Off', got);
    got = ofAll(boot({ maxVideoLength: '30', minVideoLength: '1' }).parse(browse(feed())));
    t('...30 minutes with Shorter than 1 minute: what is between them stays, and what has no length', got === 'livenow____,nolength___,playlist___', got);
    got = ofAll(boot({ maxVideoLength: '30', enableAdBlock: false, extendLongPressMenu: true }).parse(browse(feed())));
    t('...it needs Ads on Hidden, as the others do', got === all, got);
    // More of a grid, on another page.
    const more = long.parse({ responseContext: { _pad: pad }, continuationContents: { gridContinuation: { items: feed() } } }).continuationContents.gridContinuation.items.length;
    t('...and it acts further down a page', more === 7, more);
    t('Longer than: no page errors', long.errors.length === 0, long.errors.join(' | '));
  }

  // ---- Words in names too ----
  {
    // The page's rows, one a title: [title, items]. YouTube's newer header has the title in a line with a picture.
    const page = (named, rows) => {
      const r = browse([], named);
      r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents = rows.map(([title, items], i) => ({
        shelfRenderer: {
          headerRenderer: { shelfHeaderRenderer: i % 2 ? { title: { runs: [{ text: title }] } } : { avatarLockup: { avatarLockupRenderer: { title: { simpleText: title } } } } },
          content: { horizontalListRenderer: { items } }
        }
      }));
      return r;
    };
    const rowsOf = (r) => r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents
      .map((s) => s.shelfRenderer.content.horizontalListRenderer.items.map((i) => (i.tileRenderer || i.lockupViewModel).contentId).join()).join(' | ');
    const feed = () => [
      ['Recommended', [tile('titled_____', { title: 'Chess tonight' }), tile('named______', { channel: 'The CHESS Club' }), lockup('lockupname_', { channel: 'Chessable' }), tile('neither____')]],
      ['Chess for everyone', [tile('inrow1_____')]], [' ', [tile('noname_____')]], ['Gaming', [tile('inrow2_____')]]];
    const ALL = 'titled_____,named______,lockupname_,neither____ | inrow1_____ | noname_____ | inrow2_____';
    const TITLES = 'named______,lockupname_,neither____ | inrow1_____ | noname_____ | inrow2_____';
    const names = boot({ blockedKeywords: ['chess'], blockedWordsInNames: true });
    let got = rowsOf(boot({ blockedKeywords: ['chess'] }).parse(page('FEtopics', feed())));
    t('Words in the title: the title alone counts, not the name of the channel or of the row', got === TITLES, got);
    got = ['FEtopics', 'FEwhat_to_watch', 'FEtopics_gaming'].map((named) => rowsOf(names.parse(page(named, feed()))));
    t('Words in names too: the channels and the rows with the word go as well, on Home and its topics', got.every((x) => x === 'neither____ | noname_____ | inrow2_____'), got.join(' // '));
    got = ['UCsome-channel', 'FEsubscriptions'].map((named) => rowsOf(names.parse(page(named, feed())))).concat(rowsOf(names.parse(page(undefined, feed()))));
    t('...on another page the rows stay, whatever their name: a search has the word looked for in it', got.every((x) => x === 'neither____ | inrow1_____ | noname_____ | inrow2_____'), got.join(' // '));
    got = rowsOf(boot({ blockedKeywords: [], blockedWordsInNames: true }).parse(page('FEtopics', feed())));
    t('...with no word in the list all stay', got === ALL, got);
    got = rowsOf(boot({ blockedKeywords: ['chess'], blockedWordsInNames: true, enableAdBlock: false, extendLongPressMenu: true }).parse(page('FEtopics', feed())));
    t('...and with Ads shown', got === ALL, got);

    // Rows that come further down Home, and more of a row whose tiles are all of such a channel.
    const more = names.parse({
      responseContext: browse([], 'FEwhat_to_watch').responseContext,
      continuationContents: { sectionListContinuation: { contents: page('', feed()).contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents } }
    }).continuationContents.sectionListContinuation.contents.length;
    t('...the rows further down the page too', more === 3, more);

    // The channel's own page, where all of them have the name; one of its videos can have the word in its title.
    const own = page('UCchess-club', [['Videos', [tile('ownvideo___', { channel: 'Chess Club' }), tile('owntitled__', { title: 'Chess tonight', channel: 'Chess Club' }), tile('guest______', { channel: 'Chess Guests' })]]]);
    own.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.header = { channelHeaderRenderer: { title: { simpleText: 'Chess Club' } } };
    got = rowsOf(names.parse(own));
    t('...on the channel\'s own page its videos stay, but for one with the word in its title', got === 'ownvideo___', got);
    // The row of the playlist the video plays from.
    const next = (list) => {
      const inList = tile('inlist_____', { channel: 'Chess Club' });
      inList.tileRenderer.onSelectCommand.watchEndpoint.playlistId = 'PLmine';
      const rows = [[inList], [tile('besides____', { channel: 'Chess Club' }), tile('besides2___')]].map((items) => ({ shelfRenderer: { content: { horizontalListRenderer: { items } } } }));
      const r = names.parse({
        responseContext: { _pad: pad }, currentVideoEndpoint: { watchEndpoint: list ? { videoId: 'v', playlistId: 'PLmine' } : { videoId: 'v' } },
        contents: { singleColumnWatchNextResults: { pivot: { sectionListRenderer: { contents: rows } } } }
      });
      return r.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents.map((s) => s.shelfRenderer.content.horizontalListRenderer.items.map((i) => i.tileRenderer.contentId).join()).join(' | ');
    };
    got = next(true) + ' // ' + next(false);
    t('...under a video the playlist it plays from stays whole, a recommended video goes', got === 'inlist_____ | besides2___ // besides2___', got);
    t('Words in names too: no page errors', names.errors.length === 0, names.errors.join(' | '));

    // ---- Rows on Home ----
    {
      const menu = () => ({ showMenuCommand: { menu: { menuRenderer: { items: [] } } } });
      const news = () => [
        ['Breaking news', [tile('break1_____', { longPress: menu() }), lockup('break2_____', { longPress: { innertubeCommand: menu() } })]], ['Breaking news: sport', [tile('sport______', { longPress: menu() })]],
        [' ', [tile('noname_____', { longPress: menu() })]], ['Top stories', [tile('stories____')]]];
      const WHOLE = 'break1_____,break2_____ | sport______ | noname_____ | stories____';
      const hidden = boot({ hiddenRows: ['  breaking NEWS ', 'Top stories'] });
      let seen = ['FEtopics', 'FEwhat_to_watch', 'FEtopics_news'].map((named) => rowsOf(hidden.parse(page(named, news()))));
      t('Rows on Home: a row with one of the names goes from Home and its topics, one with more to its name and one with none stay',
        seen.every((x) => x === 'sport______ | noname_____'), seen.join(' // '));
      seen = ['UCsome-channel', 'FEsubscriptions', undefined].map((named) => rowsOf(hidden.parse(page(named, news()))));
      t('...on other pages all stay', seen.every((x) => x === WHOLE), seen.join(' // '));
      seen = [boot({}), boot({ hiddenRows: ['Breaking news'], enableAdBlock: false, extendLongPressMenu: true })].map((env) => rowsOf(env.parse(page('FEtopics', news()))));
      t('...with no name in the list, and with Ads shown', seen.every((x) => x === WHOLE), seen.join(' // '));
      const further = hidden.parse({
        responseContext: browse([], 'FEtopics').responseContext,
        continuationContents: { sectionListContinuation: { contents: page('', news()).contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents } }
      }).continuationContents.sectionListContinuation.contents.length;
      t('...the rows further down the page too', further === 2, further);

      // The entry in the menu of a video, with OK held on it.
      const sent = [];
      const env = boot({ extendLongPressMenu: true }, { yttv: () => ({ resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand: (cmd) => { sent.push(cmd); return 'original'; } } }) }) });
      await wait(300);
      const entries = (item) => {
        const holder = item.tileRenderer ? item.tileRenderer.onLongPressCommand : item.lockupViewModel.rendererContext.commandContext.onLongPress.innertubeCommand;
        return holder.showMenuCommand.menu.menuRenderer.items;
      };
      const textsOf = (r) => r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents.slice(0, 3)
        .map((s) => s.shelfRenderer.content.horizontalListRenderer.items.map((i) => entries(i).map((x) => x.menuServiceItemRenderer.text.runs[0].text).join('|')).join()).join(' / ');
      const shown = env.parse(page('FEtopics', news()));
      const PLAIN = 'Add to queue|Block channel: Some Channel';
      const got39 = textsOf(shown);
      t('OK held on a video of a row of Home: Hide row with the name the row has, none where it has none',
        got39 === `${PLAIN}|Hide row: Breaking news,${PLAIN}|Hide row: Breaking news / ${PLAIN}|Hide row: Breaking news: sport / ${PLAIN}`, got39);
      const others = textsOf(env.parse(page('FEsubscriptions', news()))) + ' // ' + textsOf(boot({ extendLongPressMenu: true, enableAdBlock: false }).parse(page('FEtopics', news())));
      t('...no such entry on another page, nor with Ads shown', others === [`${PLAIN},${PLAIN} / ${PLAIN} / ${PLAIN}`, `${PLAIN},${PLAIN} / ${PLAIN} / ${PLAIN}`].join(' // '), others);
      const part = env.parse({ responseContext: browse([], 'FEtopics').responseContext, continuationContents: { horizontalListContinuation: { items: [tile('part2______', { longPress: menu() })] } } })
        .continuationContents.horizontalListContinuation.items[0];
      t('...nor on what the row loads later, whose name is not in the answer', entries(part).map((x) => x.menuServiceItemRenderer.text.runs[0].text).join('|') === PLAIN);
      // Where YouTube opens its feedback panel, and a video that stands under the rows.
      const panel = { innertubeCommand: { showEngagementPanelEndpoint: { identifier: { tag: 'PANEL_ID' }, globalConfiguration: { params: 'PARAMS' } } } };
      const loose = page('FEtopics', [['Breaking news', [lockup('panelled___', { longPress: panel })]]]);
      loose.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents.push(tile('loose______', { longPress: menu() }));
      const [inRow, under] = env.parse(loose).contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents;
      const last = [inRow.shelfRenderer.content.horizontalListRenderer.items[0], under].map((item) => entries(item).pop().menuServiceItemRenderer.text.runs[0].text).join(' / ');
      t('...it is in the menu that takes the place of YouTube\'s feedback panel too, not in that of a video under the rows', last === 'Hide row: Breaking news / Block channel: Some Channel', last);
      sent.length = 0;
      const press = () => env.win._yttv.resolver.instance.resolveCommand(entries(shown.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents[0]
        .shelfRenderer.content.horizontalListRenderer.items[1]).pop().menuServiceItemRenderer.serviceEndpoint);
      press();
      await wait(300);
      const said = () => Array.from(env.win.document.querySelectorAll('.message')).pop().textContent;
      t('...pressed: the name goes into the list, a message says so, and the page is loaded again without the row',
        JSON.stringify(env.config().hiddenRows) === '["Breaking news"]' && said() === 'Row hidden: Breaking news' && sent.filter((c) => c.signalAction).map((c) => c.signalAction.signal).join() === 'SOFT_RELOAD_PAGE' &&
        rowsOf(env.parse(page('FEtopics', news()))) === 'sport______ | noname_____ | stories____', JSON.stringify(env.config().hiddenRows) + ' ' + said() + ' ' + JSON.stringify(sent));
      const row = setting(env.win, 'hiddenRows');
      const listed = row.value;
      const box = row.open() && env.win.document.querySelector('.foxtended-text-input').placeholder;
      Array.from(env.win.document.querySelectorAll('.opt')).find((line) => /^Breaking news/.test(line.textContent.trim())).click();
      await wait(300);
      t('...the settings list it, and OK on it there brings the row back', listed === '1 row' && box === 'Name of a row' && JSON.stringify(env.config().hiddenRows) === '[]' &&
        rowsOf(env.parse(page('FEtopics', news()))) === WHOLE, listed + ' ' + box + ' ' + JSON.stringify(env.config().hiddenRows));
      t('Rows on Home: no page errors', hidden.errors.length + env.errors.length === 0, hidden.errors.concat(env.errors).join(' | '));
    }
  }

  // ---- Films to buy ----
  {
    // A film to buy or rent opens the film's own page. A free one plays, or opens such a page too: its menu then
    // leads to the channel of YouTube's free films. All have the same kind of badge.
    const FREE = 'UCuVPpxrm2VAgpH3Ktln4HXg', SHOP = 'UCsome-film-of-its-own';
    const toChannel = (id) => ({ showMenuCommand: { menu: { menuRenderer: { items: [null, { menuServiceItemRenderer: {} }, { menuNavigationItemRenderer: { navigationEndpoint: { browseEndpoint: { browseId: id } } } }] } } } });
    const film = (id, badge, command, channel) => {
      const item = tile(id, Object.assign({ duration: '2:01:00' }, channel && { longPress: toChannel(channel) }));
      Object.assign(item.tileRenderer, { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: command });
      item.tileRenderer.metadata.tileMetadataRenderer.lines.push({ lineRenderer: { items: [{ lineItemRenderer: { badge: { metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_YPC', label: badge } } } }] } });
      return item;
    };
    const asLockup = (id, command, channel) => {
      const item = lockup(id);
      item.lockupViewModel.contentType = 'LOCKUP_CONTENT_TYPE_MOVIE';
      item.lockupViewModel.rendererContext.commandContext.onTap.innertubeCommand = command;
      if (channel) item.lockupViewModel.rendererContext.commandContext.onLongPress = { innertubeCommand: toChannel(channel) };
      return item;
    };
    const page = (id) => ({ browseEndpoint: { browseId: 'MV' + id } });
    const films = () => [film('buyorrent__', 'Buy or rent', page('buyorrent__')), film('shopchannel', 'Buy or rent', page('shopchannel'), SHOP), film('freepage___', 'Free with ads', page('freepage___'), FREE), film('freewithads', 'Free with ads', { watchEndpoint: { videoId: 'freewithads' } }),
      asLockup('lockupbuy__', page('lockupbuy__'), SHOP), asLockup('lockuppage_', page('lockuppage_'), FREE), asLockup('lockupfree_', { watchEndpoint: { videoId: 'lockupfree_' } }),
      film('achannel___', 'Try now', { browseEndpoint: { browseId: 'UCsome-channel' } }), film('nocommand__', 'Buy', undefined), tile('video______')];
    const ALL = films().map((i) => (i.tileRenderer || i.lockupViewModel).contentId).join();
    const LEFT = 'freepage___,freewithads,lockuppage_,lockupfree_,achannel___,nocommand__,video______';
    const { win, errors, parse } = boot({ removeFilmsToBuy: true });
    let got = [undefined, 'FEwhat_to_watch', 'FEtopics_gaming', 'UCsome-channel'].map((named) => ids(parse(browse(films(), named))));
    t('Films to buy on Hidden: what opens a film\'s own page goes, a free film, a channel and a video stay', got.every((x) => x === LEFT), got.join(' // '));
    got = ['FEstorefront', 'FEtopics_movies', 'MVbuyorrent__', 'FElibrary', 'FEhistory', 'VLPLmyfilms'].map((named) => ids(parse(browse(films(), named))));
    t('...they stay in the store, on the Films page, on a film\'s page, in the Library, in History and in playlists', got.every((x) => x === ALL), got.join(' // '));
    got = ids(boot({}).parse(browse(films())));
    t('...Shown: all stay', got === ALL, got);
    got = ids(boot({ removeFilmsToBuy: true, enableAdBlock: false, extendLongPressMenu: true }).parse(browse(films())));
    t('...and with Ads shown', got === ALL, got);
    // More of the store's grid names no page; the address has it.
    const more = () => parse({ responseContext: { _pad: pad }, continuationContents: { gridContinuation: { items: films() } } }).continuationContents.gridContinuation.items.length;
    got = [more()];
    win.location.hash = '#/browse?c=FEstorefront';
    got.push(more());
    t('...the store\'s further films stay by its address, elsewhere they go', got.join() === '7,10', got.join());
    t('Films to buy: no page errors', errors.length === 0, errors.join(' | '));
  }

  // ---- Titles and channels elsewhere than under the picture ----
  {
    const line = (text) => ({ lineRenderer: { items: [{ lineItemRenderer: { text: { simpleText: text } } }] } });
    const own = (tile) => tile.tileRenderer.metadata.tileMetadataRenderer;
    // A film has them over its picture, a carousel tile in its focus command.
    const film = (id, title, ...lines) => {
      const item = tile(id);
      Object.assign(item.tileRenderer, { contentType: 'TILE_CONTENT_TYPE_VIDEO', metadata: {} });
      item.tileRenderer.header.tileHeaderRenderer.thumbnailOverlays.unshift(null, { tileMetadataRenderer: { title: { simpleText: title }, lines: lines.map(line) } });
      return item;
    };
    const carousel = (id, title, ...bylines) => {
      const item = tile(id, { style: 'TILE_STYLE_YTLR_CAROUSEL' });
      delete item.tileRenderer.metadata;
      const shown = { updateCarouselHeaderCommand: { spotlight: { entityMetadataRenderer: { title: { runs: [{ text: title }] }, bylines: bylines.map(line) } } } };
      item.tileRenderer.onFocusCommand = { commandExecutorCommand: { commands: [{ setAppBackgroundCommand: {} }, shown] } };
      return item;
    };
    const left = (cfg, list) => { const env = boot(cfg); return ids(env.parse(browse(list))) + env.errors.join(); };

    let got = left({ blockedKeywords: ['clickbait'] }, [film('filmbait___', 'This CLICKBAIT will shock you', 'Good'), film('filmgood___', 'A film', 'clickbait'),
      carousel('spotbait___', 'More clickbait', 'Good'), carousel('spotgood___', 'A video', 'clickbait')]);
    t('Words in the title: a film with its title over the picture and a tile of the carousel go too', got === 'filmgood___,spotgood___', got);

    // The Library's row of its own pages has the names over the pictures too.
    const page = (id, title, browseId, contentType) => {
      const item = film(id, title);
      Object.assign(item.tileRenderer, { contentType, style: 'TILE_STYLE_YTLR_WORMHOLE_RECTANGULAR', onSelectCommand: { browseEndpoint: { browseId } } });
      return item;
    };
    got = left({ blockedKeywords: ['history', 'later'] }, [page('pagehistory', 'History', 'FEhistory'), page('pagelater__', 'Watch Later', 'VLWL', 'TILE_CONTENT_TYPE_PLAYLIST'),
      film('filmhistory', 'A history of film'), film('filmgood___', 'A film')]);
    t('...a tile that opens a page of YouTube\'s own (History in the Library) stays', got === 'pagehistory,pagelater__,filmgood___', got);

    got = left({ blockedChannels: ['Spam Channel'] }, [film('filmspam___', 'A film', 'SPAM channel', '1.2M views'), film('filmgood___', 'Spam Channel', 'Good'),
      carousel('spotspam___', 'A video', 'Spam Channel', '1.2M views'), carousel('spotgood___', 'Spam Channel', 'Good', 'Spam Channel')]);
    t('Blocked channels: ...go too, one that only has the name for its title stays', got === 'filmgood___,spotgood___', got);

    got = left({ maxVideoAge: '365' }, [carousel('spotold____', 'A video', 'Good', '2 years ago'), carousel('spotnew____', 'A video', '3 years ago', '2 days ago'),
      film('filmold____', 'A film', 'Good', '2 years ago')]);
    t('Older than: ...go too', got === 'spotnew____', got);

    // Nothing to read: no text anywhere, or a command of another shape.
    const bare = (id, extra) => { const item = tile(id); delete item.tileRenderer.metadata; Object.assign(item.tileRenderer, extra); return item; };
    got = left({ blockedChannels: ['Spam Channel'], blockedKeywords: ['clickbait'], maxVideoAge: '365' }, [
      bare('nothing____', { header: undefined }), bare('nocommands_', { onFocusCommand: { commandExecutorCommand: {} } }),
      bare('oddcommands', { onFocusCommand: { commandExecutorCommand: { commands: { 0: null } } } }), bare('nospotlight', { onFocusCommand: { updateCarouselHeaderCommand: {} } }),
      carousel('spotnolines', 'A video'), bare('alonebait__', { onFocusCommand: { updateCarouselHeaderCommand: { spotlight: { entityMetadataRenderer: { title: { simpleText: 'clickbait' } } } } } })]);
    t('tiles with no text, no lines or another command stay (one with the carousel\'s command alone goes)',
      got === 'nothing____,nocommands_,oddcommands,nospotlight,spotnolines', got);

    // A channel's own tile has the name for its title, over its handle.
    const titled = (item, title, contentType, style) => {
      const box = item.tileRenderer || item.lockupViewModel;
      Object.assign(box, { contentType }, style && { style });
      if (item.tileRenderer) own(item).title = { simpleText: title }; else box.metadata.lockupMetadataViewModel.title = { content: title };
      return item;
    };
    const handle = { channel: '@spam', duration: null };
    got = left({ blockedChannels: ['Spam Channel'] }, [
      titled(tile('chanround__', handle), 'Spam Channel', 'TILE_CONTENT_TYPE_CHANNEL', 'TILE_STYLE_YTLR_ROUND'),
      titled(tile('chanother__', handle), 'Spam Channel Fans', 'TILE_CONTENT_TYPE_CHANNEL', 'TILE_STYLE_YTLR_ROUND'),
      titled(tile('gametile___', handle), 'Spam Channel', 'TILE_CONTENT_TYPE_CHANNEL', 'TILE_STYLE_YTLR_GAME'),
      titled(tile('videotile__', handle), 'Spam Channel', 'TILE_CONTENT_TYPE_VIDEO'),
      titled(tile('listtile___', handle), 'Spam Channel', 'TILE_CONTENT_TYPE_PLAYLIST'),
      titled(lockup('chanlock___', handle), 'Spam Channel', 'LOCKUP_CONTENT_TYPE_CHANNEL'),
      titled(lockup('chanlock2__', handle), 'Spam', 'LOCKUP_CONTENT_TYPE_CHANNEL'),
      titled(lockup('videolock__', handle), 'Spam Channel', 'LOCKUP_CONTENT_TYPE_VIDEO')]);
    t('Blocked channels: the channel itself goes; a game, a video or a playlist of that title stays',
      got === 'chanother__,gametile___,videotile__,listtile___,chanlock2__,videolock__', got);

    // A Short names its channel in its long-press menu alone, over its views.
    const subtitled = (text) => ({ showMenuCommand: { subtitle: { runs: [{ text }] } } });
    const short = (id, text, channel = '1.2M views') => titled(tile(id, { channel, longPress: subtitled(text), duration: null }), 'A Short', 'TILE_CONTENT_TYPE_SHORTS', 'TILE_STYLE_YTLR_SHORTS');
    const shortLockup = (id, text) => titled(lockup(id, { channel: '1.2M views', longPress: { innertubeCommand: subtitled(text) }, duration: null }), 'A Short', 'LOCKUP_CONTENT_TYPE_SHORT');
    const shorts = () => [short('shortspam__', 'Spam Channel • @spam'), short('shortgood__', 'Good • @spam'), short('shortbullet', 'Spam Channel • Music • @spammusic'),
      short('shortviews_', 'Spam Channel • 1.2M views'), short('shortline__', 'Good', 'Spam Channel'), short('shortnomenu', ''),
      shortLockup('lockspam___', 'Spam Channel • @spam'), shortLockup('lockgood___', 'Good • @good'),
      tile('ordinary___', { longPress: subtitled('Spam Channel • @spam') })];
    got = left({ blockedChannels: ['Spam Channel'] }, shorts());
    t('Blocked channels: a Short whose menu names the channel goes; one of another channel with a bullet in its name stays, and an ordinary video goes by its line',
      got === 'shortgood__,shortbullet,shortviews_,shortnomenu,lockgood___,ordinary___', got);
    got = left({ blockedChannels: ['Spam Channel • Music'] }, shorts());
    t('...and goes when it is the one blocked', got === 'shortspam__,shortgood__,shortviews_,shortline__,shortnomenu,lockspam___,lockgood___,ordinary___', got);
    got = left({ blockedChannels: [] }, shorts());
    t('...none blocked: all stay', got === 'shortspam__,shortgood__,shortbullet,shortviews_,shortline__,shortnomenu,lockspam___,lockgood___,ordinary___', got);

    // A search for a channel brings a row of its own, a cluster shelf: its videos, and its podcasts beside them.
    const cluster = (videos, casts, again) => ({ clusterShelfRenderer: {
      clusters: [videos, casts].map((items) => ({ clusterRenderer: { items } })), ...(again && { contents: [{ contents: again }] }) } });
    const rowsLeft = (cfg, ...rows) => {
      const env = boot(cfg);
      const { contents } = env.parse({ responseContext: { _pad: pad }, contents: { sectionListRenderer: { contents: rows } } }).contents.sectionListRenderer;
      const names = (items) => items.map((item) => item.lockupViewModel.contentId).join('+');
      return contents.map(({ clusterShelfRenderer: shelf }) => (shelf ? [...shelf.clusters.map((c) => c.clusterRenderer.items), ...(shelf.contents || []).map((c) => c.contents)].map(names).join('|') : 'row')).join() + env.errors.join();
    };
    const spam = (id) => lockup(id, { channel: 'Spam Channel' });
    const others = () => ({ shelfRenderer: { content: { horizontalListRenderer: { items: [lockup('searchgood_')] } } } });
    const blocked = { blockedChannels: ['Spam Channel'] };
    const channelRow = () => cluster([spam('spamvideo1_'), spam('spamvideo2_')], [spam('spamcast___')], [spam('spamvideo1_')]);
    got = rowsLeft(blocked, others(), channelRow());
    t('Blocked channels: the row a search brings of the channel goes whole', got === 'row', got);
    got = rowsLeft({ blockedChannels: [] }, others(), channelRow());
    t('...none blocked: it stays', got === 'row,spamvideo1_+spamvideo2_|spamcast___|spamvideo1_', got);
    got = rowsLeft(blocked, cluster([spam('spamvideo1_')], [lockup('goodcast___')]), cluster([spam('spamvideo1_')], [], [lockup('goodvideo__')]), cluster([], []));
    t('...one with anything else in it, in either copy, stays as sent, and so does an empty one', got === 'spamvideo1_|goodcast___,spamvideo1_||goodvideo__,|', got);
  }
  // ---- Blocked channels: a blocked channel's own page ----
  {
    const SPAM = 'UCspam-page-of-its-own-00';
    const NAME = 'Spam Channel';
    const resolved = [];
    const yttv = () => ({ resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand: (cmd) => { resolved.push(cmd); return 'original'; } } }) });
    // One of its own, of another blocked channel and of a third; then two of its own that other filters take out, and a Short of its own.
    const list = (tag) => [tile('own' + tag, { channel: NAME }), tile('other' + tag, { channel: 'Other Spam' }), tile('good' + tag),
      tile('bait' + tag, { channel: NAME, title: 'This clickbait' }), tile('brief' + tag, { channel: NAME, duration: '0:40' }),
      tile('short' + tag, { channel: '1.2M views', duration: null, style: 'TILE_STYLE_YTLR_SHORTS', longPress: { showMenuCommand: { subtitle: { simpleText: NAME + ' • @spam' } } } })];
    const all = (tag) => ['own', 'good', 'short'].map((x) => x + tag).join();
    const idsIn = (items) => items.map((item) => item.tileRenderer.contentId).join();
    const context = (id) => browse([], id).responseContext;
    const page = (id, title, items, header = 'channelHeaderRenderer', name = { title: { simpleText: title } }) => {
      const answer = browse(items, id);
      answer.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.header = { [header]: name };
      return answer;
    };
    // More of a row, and the page of its videos (or its Shorts) with the part that loads further down: they
    // name the channel's page, and none has its header.
    const row = (id, tag) => ({ responseContext: context(id), continuationContents: { horizontalListContinuation: { items: list(tag) } } });
    const grid = (id, tag) => ({ responseContext: context(id), continuationContents: { gridContinuation: { items: list(tag) } } });
    const videos = (id, tag) => ({
      responseContext: context(id), contents: {
        tvBrowseRenderer: {
          content: {
            tvSecondaryNavRenderer: {
              title: { simpleText: 'Videos' }, sections: [{
                tvSecondaryNavSectionRenderer: { tabs: [{ tabRenderer: { title: 'Latest', selected: true, content: { tvSurfaceContentRenderer: { content: { gridRenderer: { items: list(tag) } } } } } }] }
              }]
            }
          }
        }
      }
    });
    const inTab = (r) => idsIn(r.contents.tvBrowseRenderer.content.tvSecondaryNavRenderer.sections[0].tvSecondaryNavSectionRenderer.tabs[0].tabRenderer.content.tvSurfaceContentRenderer.content.gridRenderer.items);
    const cfg = { blockedChannels: ['SPAM channel', 'Other Spam'], blockedKeywords: ['clickbait'], minVideoLength: '1' };
    const { parse, errors } = boot(cfg);
    const inRow = (r) => idsIn(r.continuationContents.horizontalListContinuation.items);

    let got = ids(parse(browse(list('__home1'), 'FEwhat_to_watch')));
    t('Blocked channels: precondition: on Home both blocked channels go', got === 'good__home1', got);
    got = ids(parse(page(SPAM, NAME, list('__page_'))));
    t('...on its own page its videos stay, another blocked channel\'s go, and so do its own by the other filters', got === all('__page_'), got);
    got = ids(parse(page('UCspam-with-another-header', NAME, list('__field'), undefined, { attributedTitle: { content: NAME } })));
    t('...also with its name in the other field YouTube\'s app takes it from', got === all('__field'), got);
    got = inRow(parse(row(SPAM, '__row__')));
    t('...in more of a row there too', got === all('__row__'), got);
    got = inTab(parse(videos(SPAM, '__videos')));
    t('...on the page of its videos too', got === all('__videos'), got);
    got = idsIn(parse(grid(SPAM, '__more_')).continuationContents.gridContinuation.items);
    t('...and in what loads further down on that one', got === all('__more_'), got);

    got = ids(parse(page('UCgood-page-of-its-own-00', 'Some Channel', list('__other'))));
    t('...on another channel\'s page it goes', got === 'good__other', got);
    got = ids(parse(browse(list('__home2'), 'FEwhat_to_watch'))) + ' ' + ids(parse(browse(list('__none_'))));
    t('...on Home it goes as before, and in an answer that names no page', got === 'good__home2 good__none_', got);
    // A series has a channel's header with its own title in it, a game's page a channel's id.
    got = ids(parse(page('VLPLseries', NAME, list('__serie')))) + ' ' + ids(parse(page('UCgame-with-the-same-name', NAME, list('__game_'), 'tvSurfaceHeaderRenderer')));
    t('...a playlist\'s page stays whole, whoever is in it, as in YouTube\'s other layout of one; a game\'s page with the channel\'s name does not',
      got === 'own__serie,other__serie,good__serie,brief__serie,short__serie good__game_', got);
    got = ids(parse(page('MPSPPLof-that-name', NAME, list('__noch_'))));
    t('...nor does one that is no channel\'s, with a channel\'s header, as a series has', got === 'good__noch_', got);
    got = inRow(parse(row(SPAM, '__again')));
    t('...back on its own page it stays', got === all('__again'), got);
    // The pages of 50 channels are kept in mind: that of one opened long ago is not.
    const others = (from, to) => { for (let i = from; i < to; i++) parse(page(`UCanother-channel-page-${i}`, 'Channel ' + i, [])); };
    others(0, 40);
    got = inRow(parse(row(SPAM, '__near_')));
    t('...also after 40 other channels', got === all('__near_'), got);
    others(40, 90);
    got = inRow(parse(row(SPAM, '__long_')));
    t('...after 90 it is forgotten', got === 'good__long_', got);

    // In some languages the header has a name of the channel its videos do not have; both have its @handle.
    const ABROAD = 'UCspam-page-in-Japanese-0';
    const abroad = { title: { simpleText: NAME + ' スパム' }, subtitle: { lineRenderer: { items: [{ lineItemRenderer: { text: { runs: [{ text: '@spam' }] } } }, { lineItemRenderer: { text: { simpleText: '•' } } }] } } };
    const by = (name, handle) => ({ showMenuCommand: { subtitle: { simpleText: name + ' • ' + handle }, menu: { menuRenderer: { items: [] } } } });
    const mixed = (tag) => [tile('own' + tag, { channel: NAME, longPress: by(NAME, '@spam') }), list(tag)[5], tile('twin' + tag, { channel: NAME, longPress: by(NAME, '@spam2') }),
      tile('other' + tag, { channel: 'Other Spam', longPress: by('Other Spam', '@other') }), { videoRenderer: { videoId: 'old' + tag, ownerText: { simpleText: 'Other Spam' }, title: { simpleText: 'Old' } } },
      tile('good' + tag, { longPress: by('Good', '@good') })];
    const mixedIn = (items) => items.map((item) => (item.tileRenderer ? item.tileRenderer.contentId : item.videoRenderer.videoId)).join();
    got = mixedIn(itemsOf(parse(page(ABROAD, '', mixed('__trans'), undefined, abroad))));
    t('...with another name in its header, as in Japanese, too: known by its @handle, which another channel of its name does not have', got === 'own__trans,short__trans,good__trans', got);
    const further = grid(ABROAD, '');
    further.continuationContents.gridContinuation.items = mixed('__deep_');
    got = mixedIn(parse(further).continuationContents.gridContinuation.items);
    t('...and further down there', got === 'own__deep_,short__deep_,good__deep_', got);
    got = mixedIn(itemsOf(parse(browse(mixed('__home3'), 'FEwhat_to_watch'))));
    t('...while on Home both of the name go', got === 'good__home3', got);
    t('a blocked channel\'s own page: no page errors', errors.length === 0, errors.join(' | '));

    // Blocked on its own page, with OK held on one of its videos.
    const env = boot({ blockedChannels: [], extendLongPressMenu: true }, { yttv });
    await wait(300);
    env.parse(page(SPAM, NAME, list('__first')));
    env.win.location.hash = '#/browse?c=' + SPAM + '&params=abc';
    const block = (name, videoId) => {
      resolved.length = 0;
      env.win._yttv.resolver.instance.resolveCommand({ playlistEditEndpoint: { foxtendedAction: { action: 'blockChannel', params: { name, videoId } } } });
    };
    const taken = () => resolved.filter((command) => command.removeItemAction).map((command) => command.removeItemAction.childId).join();
    block(NAME, 'ownvideo___');
    await wait(300);
    t('Block channel on the channel\'s own page: the channel is blocked', JSON.stringify(env.config().blockedChannels) === '["Spam Channel"]', JSON.stringify(env.config().blockedChannels));
    t('...and its video stays there', taken() === '', taken());
    got = inTab(env.parse(videos(SPAM, '__later')));
    t('...as on the page of its videos opened after that', got === 'own__later,other__later,good__later,bait__later,brief__later,short__later', got);
    block('Other Spam', 'othervideo_');
    await wait(300);
    t('...the video of another channel goes from it', taken() === 'othervideo_', taken());
    env.win.location.hash = '#/browse?c=FEwhat_to_watch';
    block(NAME, 'homevideo__');
    await wait(300);
    t('...and on Home one of the channel goes', taken() === 'homevideo__', taken());
    env.win.location.hash = '#/browse?c=VLPLmixed';
    block(NAME, 'listvideo__');
    await wait(300);
    t('...and in a playlist, which keeps all its videos, it stays', taken() === '', taken());
    t('blocked on its own page: no page errors', env.errors.length === 0, env.errors.join(' | '));

    // The same with the menus' own entries, on the page with another name in its header.
    const there = boot({ blockedChannels: [], extendLongPressMenu: true }, { yttv });
    await wait(300);
    const shown = itemsOf(there.parse(page(ABROAD, '', mixed('__menus'), undefined, abroad)));
    there.win.location.hash = '#/browse?c=' + ABROAD;
    const press = (id) => {
      resolved.length = 0;
      const { items } = shown.find((item) => item.tileRenderer?.contentId === id).tileRenderer.onLongPressCommand.showMenuCommand.menu.menuRenderer;
      there.win._yttv.resolver.instance.resolveCommand(items.find((item) => item.menuServiceItemRenderer.text.runs[0].text === 'Block channel: ' + NAME).menuServiceItemRenderer.serviceEndpoint);
    };
    press('own__menus');
    await wait(300);
    t('Block channel on a page with another name in its header: the channel is blocked by the name its videos have, and the video stays',
      JSON.stringify(there.config().blockedChannels) === '["Spam Channel"]' && taken() === '', JSON.stringify(there.config().blockedChannels) + ' ' + taken());
    press('twin__menus');
    await wait(300);
    t('...the video of another channel of that name goes', taken() === 'twin__menus', taken());
    t('...no page errors', there.errors.length === 0, there.errors.join(' | '));
  }
  // ---- Hide Videos Older Than ----
  {
    // A tile's second line, or a lockup's second metadata row, says how old it is.
    const dated = (id, age, opts = {}) => {
      const item = tile(id, opts);
      item.tileRenderer.metadata.tileMetadataRenderer.lines.push(
        { lineRenderer: { items: [{ lineItemRenderer: { text: { runs: [{ text: '1.2M views' }] } } }, { lineItemRenderer: { text: { simpleText: age } } }] } });
      return item;
    };
    const datedLockup = (id, age) => {
      const item = lockup(id);
      item.lockupViewModel.metadata.lockupMetadataViewModel.metadata.contentMetadataViewModel.metadataRows.push(
        { metadataParts: [{ text: { content: '12K views' } }, { text: { content: age } }] });
      return item;
    };
    const feed = (browseId) => browse([
      dated('en3years___', '3 years ago'),
      dated('en11months_', '11 months ago'),
      dated('streamed2y_', 'Streamed 2 years ago'),
      dated('hu2eve_____', '2 éve'),
      dated('hu5napja___', '5 napja'),
      dated('hutv2evvel_', '2 évvel ezelőtt'),
      dated('hutv3hettel', '3 héttel ezelőtt'),
      dated('hutv1nappal', '1 nappal ezelőtt'),
      dated('de2jahre___', 'vor 2 Jahren'),
      dated('es3meses___', 'hace 3 meses'),
      dated('zh2months__', '45万次观看 · 2个月前'),
      dated('zh2years___', '2年前'),
      dated('ru1god_____', '1 год назад'),
      dated('ru2goda____', '2 года назад'),
      dated('ko3years___', '3년 전'),
      dated('titleold___', '1 day ago', { title: 'What I did 5 years ago' }),
      dated('channelold_', '1 day ago', { channel: 'Class of 2 years ago' }),
      dated('hours23____', '23 hours ago'),
      tile('nodate_____'),
      datedLockup('lock4years_', '4 years ago'),
      datedLockup('lock2weeks_', '2 weeks ago')
    ], browseId);
    const { parse, errors } = boot({ maxVideoAge: '365' });
    t('Hide Videos Older Than a year: older ones go, in every language read; the title and the channel do not count, no date stays',
      ids(parse(feed())) === 'en11months_,hu5napja___,hutv3hettel,hutv1nappal,es3meses___,zh2months__,titleold___,channelold_,hours23____,nodate_____,lock2weeks_', ids(parse(feed())));
    t('the history keeps old videos', itemsOf(parse(feed('FEhistory'))).length === 21);
    const week = boot({ maxVideoAge: '7' }).parse(feed());
    t('a week: only what came out within 7 days stays, hours too', ids(week) === 'hu5napja___,hutv1nappal,titleold___,channelold_,hours23____,nodate_____', ids(week));
    const edge = (mode, list, opts) => ids(boot({ maxVideoAge: mode }, opts).parse(browse(list.map(([id, age]) => dated(id, age)))));
    for (const [how, opts] of [['', {}], [' (table, no Intl)', { noIntl: true }]]) {
      const yearEdge = edge('365', [['en1year____', '1 year ago'], ['en12months_', '12 months ago'], ['hutv1evvel_', '1 évvel ezelőtt']], opts);
      t('a year' + how + ': "1 year ago" goes (it is shown up to 2 years), "12 months ago" stays', yearEdge === 'en12months_', yearEdge);
      const weekEdge = edge('7', [['en1week____', '1 week ago'], ['en6days____', '6 days ago']], opts);
      t('a week' + how + ': "1 week ago" goes, "6 days ago" stays', weekEdge === 'en6days____', weekEdge);
    }
    const tableOnly = ids(boot({ maxVideoAge: '365' }, { hl: 'sv', noIntl: true }).parse(browse([dated('sv2ar______', 'för 2 år sedan')])));
    t('with no Intl only the table is read: Swedish stays unread', tableOnly === 'sv2ar______', tableOnly);
    const undated = ids(boot({ maxVideoAge: '365' }).parse(browse([tile('chan1year__', { channel: '1 year ago' }), dated('fresh______', '1 day ago')])));
    t('a tile with no date whose channel reads "1 year ago" stays', undated === 'chan1year__,fresh______', undated);
    {
      // The channel in several runs, which the age texts would get one by one.
      const split = tile('chanruns___');
      split.tileRenderer.metadata.tileMetadataRenderer.lines[0].lineRenderer.items[0].lineItemRenderer.text = { runs: [{ text: 'Channel ' }, { text: '1 year ago' }] };
      const lockupSplit = lockup('lockruns___');
      lockupSplit.lockupViewModel.metadata.lockupMetadataViewModel.metadata.contentMetadataViewModel.metadataRows[0].metadataParts[0].text = { content: '1 year ago' };
      const runs = ids(boot({ maxVideoAge: '365' }).parse(browse([split, lockupSplit, dated('fresh______', '1 day ago')])));
      t("a channel in several runs, or a lockup's channel, is not read as a date", runs === 'chanruns___,lockruns___,fresh______', runs);
    }
    const off = boot({ maxVideoAge: '0' }).parse(feed());
    t('Off keeps every video', itemsOf(off).length === 21, ids(off));
    const swedish = boot({ maxVideoAge: '365' }, { hl: 'sv' }).parse(browse([
      dated('sv2ar______', 'för 2 år sedan'),
      dated('sv3manader_', 'för 3 månader sedan'),
      dated('sv1dag_____', 'för 1 dag sedan')
    ]));
    t('a language with no pattern of its own (Swedish): read from Intl.RelativeTimeFormat in YouTube\'s language', ids(swedish) === 'sv3manader_,sv1dag_____', ids(swedish));
    const persian = boot({ maxVideoAge: '365' }, { hl: 'fa' }).parse(browse([
      dated('fa2years___', '۲ سال پیش'),
      dated('fa3months__', '۳ ماه پیش')
    ]));
    t('Persian digits are read', ids(persian) === 'fa3months__', ids(persian));
    const arabic = boot({ maxVideoAge: '365' }, { hl: 'ar' }).parse(browse([
      dated('ar2years___', 'قبل سنتين'),
      dated('ar11months_', 'قبل 11 شهرًا')
    ]));
    t('a wording with no number in it (Arabic "two years ago") is read', ids(arabic) === 'ar11months_', ids(arabic));
    {
      // YouTube's language becomes known after a first feed was read.
      const late = boot({ maxVideoAge: '365' });
      late.parse(feed());
      late.win.ytcfg = { get: (k) => (k === 'HL' ? 'sv' : undefined) };
      const after = late.parse(browse([dated('sv2ar______', 'för 2 år sedan'), dated('sv1dag_____', 'för 1 dag sedan')]));
      t('the patterns follow YouTube\'s language when it is known later', ids(after) === 'sv1dag_____', ids(after));
    }
    // Under the player: the row of a playlist being played stays whole, the
    // recommendations beside it are filtered as ever.
    const inList = (item) => {
      item.tileRenderer.onSelectCommand.watchEndpoint.playlistId = 'PLmine';
      return item;
    };
    const next = (how) => {
      const shelf = (items) => ({ shelfRenderer: { content: { horizontalListRenderer: { items } } } });
      const r = {
        responseContext: { _pad: pad }, contents: {
          singleColumnWatchNextResults: {
            pivot: {
              sectionListRenderer: {
                contents: [
                  shelf([inList(dated('listold____', '3 years ago')), inList(dated('listnew____', '2 days ago'))]),
                  shelf([dated('recold_____', '3 years ago'), dated('recnew_____', '2 days ago')])
                ]
              }
            }
          }
        }
      };
      if (how === 'panel') r.contents.singleColumnWatchNextResults.playlist = { playlist: { playlistId: 'PLmine' } };
      if (how === 'endpoint') r.currentVideoEndpoint = { watchEndpoint: { videoId: 'listnew____', playlistId: 'PLmine' } };
      return r;
    };
    const row = (r, i) => r.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents[i]
      .shelfRenderer.content.horizontalListRenderer.items.map((x) => x.tileRenderer.contentId).join(',');
    const plain = parse(next(null));
    t('under the player, an old video goes', row(plain, 0) === 'listnew____' && row(plain, 1) === 'recnew_____', row(plain, 0) + ' | ' + row(plain, 1));
    for (const how of ['panel', 'endpoint']) {
      const r = parse(next(how));
      t(`a playlist being played (${how}) keeps its row whole, the other rows are filtered`,
        row(r, 0) === 'listold____,listnew____' && row(r, 1) === 'recnew_____', row(r, 0) + ' | ' + row(r, 1));
    }
    // Named only by the address; a malformed escape there is no playlist.
    const byAddress = boot({ maxVideoAge: '365' }, { url: 'https://www.youtube.com/tv#/watch?v=listnew____&list=PLmine' }).parse(next(null));
    t('a playlist named only by the address keeps its row whole',
      row(byAddress, 0) === 'listold____,listnew____' && row(byAddress, 1) === 'recnew_____', row(byAddress, 0) + ' | ' + row(byAddress, 1));
    const badUrl = boot({ maxVideoAge: '365' }, { url: 'https://www.youtube.com/tv#/watch?v=listnew____&list=%E0%A4%A' });
    const bad = badUrl.parse(next(null));
    t('a malformed list= in the address is no playlist, and breaks nothing',
      row(bad, 0) === 'listnew____' && row(bad, 1) === 'recnew_____' && badUrl.errors.length === 0, row(bad, 0) + ' | ' + row(bad, 1));
    {
      // Hide Watched Videos: the playlist's row stays whole here too.
      const r = next('panel');
      const rows = r.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents;
      rows[0].shelfRenderer.content.horizontalListRenderer.items = [inList(tile('listseen___', { watched: 100 })), inList(tile('listseen2__', { watched: 95 }))];
      rows[1].shelfRenderer.content.horizontalListRenderer.items = [tile('recseen____', { watched: 100 }), tile('recopen____')];
      const seen = boot({ hideWatchedVideos: true }).parse(r);
      const left = seen.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents;
      t('Hide Watched Videos keeps the row of the playlist being played whole',
        left.length === 2 && row(seen, 0) === 'listseen___,listseen2__' && row(seen, 1) === 'recopen____', left.length + ' rows: ' + row(seen, 0));
    }
    {
      // The lengths: one the viewer put into the playlist stays there.
      const r = next('panel');
      const rows = r.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents;
      const three = (tag, of = (item) => item) => [of(tile('short' + tag, { duration: '0:40' })), of(tile('right' + tag, { duration: '10:00' })), of(tile('lengthy' + tag, { duration: '3:00:00' }))];
      rows[0].shelfRenderer.content.horizontalListRenderer.items = three('list', inList);
      rows[1].shelfRenderer.content.horizontalListRenderer.items = three('rec');
      const left = boot({ minVideoLength: '1', maxVideoLength: '60' }).parse(r);
      t('Shorter than and Longer than keep the row of the playlist being played whole',
        row(left, 0) === 'shortlist,rightlist,lengthylist' && row(left, 1) === 'rightrec', row(left, 0) + ' | ' + row(left, 1));
    }
    {
      // Blocked channels: the playlist's page keeps a blocked channel's videos, and so does its row.
      const sent = [];
      const yttv = () => ({ resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand: (cmd) => { sent.push(cmd); return 'original'; } } }) });
      const channels = (tag, of = (item) => item) => [of(tile('spam' + tag, { channel: 'Spam Channel', longPress: menu() })), of(tile('good' + tag, { longPress: menu() }))];
      const menu = () => ({ showMenuCommand: { menu: { menuRenderer: { items: [] } } } });
      const answer = (how) => {
        const r = next(how);
        const rows = r.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents;
        rows[0].shelfRenderer.content.horizontalListRenderer.items = channels('list___', inList);
        rows[1].shelfRenderer.content.horizontalListRenderer.items = channels('rec____');
        return r;
      };
      const blocked = boot({ blockedChannels: ['Spam Channel'] });
      for (const how of ['panel', 'endpoint']) {
        const r = blocked.parse(answer(how));
        t(`Blocked channels keeps the row of the playlist being played (${how}) whole, in the other rows the channel's videos go`,
          row(r, 0) === 'spamlist___,goodlist___' && row(r, 1) === 'goodrec____', row(r, 0) + ' | ' + row(r, 1));
      }
      const alone = blocked.parse(answer(null));
      t('...with no playlist playing they go from both', row(alone, 0) === 'goodlist___' && row(alone, 1) === 'goodrec____', row(alone, 0) + ' | ' + row(alone, 1));

      // A long playlist's row comes in parts: the others are answers of their own.
      const part = (id) => {
        const r = next('panel');
        r.contents.singleColumnWatchNextResults = { playlist: { playlist: { playlistId: 'PLmine' } } };
        r.continuationContents = { horizontalListContinuation: { items: channels('part___', (item) => { item.tileRenderer.onSelectCommand.watchEndpoint.playlistId = id; return item; }) } };
        return blocked.parse(r).continuationContents.horizontalListContinuation.items.map((x) => x.tileRenderer.contentId).join(',');
      };
      t('Blocked channels keeps the further parts of that row whole too', part('PLmine') === 'spampart___,goodpart___', part('PLmine'));
      t('...not those of another row', part(undefined) === 'goodpart___', part(undefined));
      // A Mix is YouTube's own pick.
      const mix = JSON.parse(JSON.stringify(answer('panel')).split('PLmine').join('RDmine_____'));
      const mixed = blocked.parse(mix);
      t('Blocked channels takes the channel out of the row of a Mix being played', row(mixed, 0) === 'goodlist___' && row(mixed, 1) === 'goodrec____', row(mixed, 0) + ' | ' + row(mixed, 1));

      // Block channel pressed there: the video stays in the playlist's row, and goes from another one.
      const env = boot({ blockedChannels: [], extendLongPressMenu: true }, { yttv, url: 'https://www.youtube.com/tv#/watch?v=goodlist___&list=PLmine' });
      await wait(300);
      const shown = env.parse(answer('panel'));
      const press = async (i) => {
        const { items } = shown.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents[i]
          .shelfRenderer.content.horizontalListRenderer.items[0].tileRenderer.onLongPressCommand.showMenuCommand.menu.menuRenderer;
        env.win._yttv.resolver.instance.resolveCommand(items.find((item) => item.menuServiceItemRenderer.text.runs[0].text === 'Block channel: Spam Channel').menuServiceItemRenderer.serviceEndpoint);
        await wait(300);
        return sent.filter((command) => command.removeItemAction).map((command) => command.removeItemAction.childId).join();
      };
      const first = await press(0);
      t('Block channel on a video in the row of the playlist being played: the channel is blocked, the video stays',
        JSON.stringify(env.config().blockedChannels) === '["Spam Channel"]' && first === '', JSON.stringify(env.config().blockedChannels) + ' ' + first);
      const second = await press(1);
      t('...in another row it goes', second === 'spamrec____', second);
      t('Blocked channels and a playlist: no page errors', blocked.errors.length === 0 && env.errors.length === 0, blocked.errors.concat(env.errors).join(' | '));
    }
    t('no jsdomError (Hide Videos Older Than)', errors.length === 0, errors[0]);
  }

  // ---- A later part of a row, emptied by the filters ----
  {
    // YouTube's row takes a part with no item for its end and asks for no more.
    const STAND_IN = '[{"counterfactualRenderer":{}}]';
    const next = [{ nextContinuationData: { continuation: 'part-3' } }];
    const seen = (...ids) => ids.map((id) => tile(id, { watched: 100 }));
    const row = (items, continuations) => ({ shelfRenderer: { content: { horizontalListRenderer: { items, continuations } } } });
    const what = (list) => JSON.stringify(list.items.map((i) => (i.tileRenderer ? i.tileRenderer.contentId : i))) + ' then ' + JSON.stringify(list.continuations);
    const more = (page, kind, list, browseId) => page.parse({
      responseContext: browse([], browseId).responseContext, continuationContents: { [kind]: list }
    }).continuationContents[kind];
    const ofRow = (page, items, continuations) => what(more(page, 'horizontalListContinuation', { items, continuations }));
    const home = boot({ hideWatchedVideos: true });
    let got = ofRow(home, seen('part2seen_1', 'part2seen_2'), next);
    t('a part of a row with only watched videos: an item that draws nothing in their place, so YouTube asks for the next part',
      got === STAND_IN + ' then ' + JSON.stringify(next), got);
    got = ofRow(home, seen('part2seen_1').concat(tile('part2new__1')), next);
    t('...none beside a video that stays', got === '["part2new__1"] then ' + JSON.stringify(next), got);
    const last = home.parse({
      responseContext: { _pad: pad }, continuationContents: { horizontalListContinuation: { items: seen('part2seen_1', 'part2seen_2') } },
      onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: seen('actionseen1').concat(tile('actionnew_1')) } }]
    });
    got = what(last.continuationContents.horizontalListContinuation) + ' | ' +
      last.onResponseReceivedActions[0].appendContinuationItemsAction.continuationItems.map((i) => i.tileRenderer.contentId).join();
    t('...none in the last part, which has no next one; what else is in its answer is filtered as ever', got === '[] then undefined | actionnew_1', got);
    const back = [{ previousContinuationData: { continuation: 'part-1' } }];
    got = ofRow(home, seen('part2seen_1'), back);
    t('...nor in one that only names the part before it', got === '[] then ' + JSON.stringify(back), got);
    got = ofRow(home, [], next);
    t('...nor in one YouTube sent empty', got === '[] then ' + JSON.stringify(next), got);
    got = ofRow(boot({}), seen('part2seen_1', 'part2seen_2'), next);
    t('...and with no filter on the part is as it came', got === '["part2seen_1","part2seen_2"] then ' + JSON.stringify(next), got);
    // A grid asks on after an empty part by itself.
    got = what(more(home, 'gridContinuation', { items: seen('gridseen__1'), continuations: next }));
    t('a part of a grid with only watched videos is left empty', got === '[] then ' + JSON.stringify(next), got);

    // More of a search's row comes as a section list with that one shelf in it.
    const search = boot({ hideWatchedVideos: true, removeGlobalShorts: true }, { bodyClass: 'WEB_PAGE_TYPE_SEARCH' });
    const rows = (page, contents, browseId) => more(page, 'sectionListContinuation', { contents }, browseId).contents
      .map((s) => what(s.shelfRenderer.content.horizontalListRenderer)).join(' | ');
    got = rows(search, [row(seen('part2seen_1', 'part2seen_2'), next)]);
    t('a part of a search\'s row with only watched videos: the shelf stays, with the same item in it',
      got === STAND_IN + ' then ' + JSON.stringify(next), got);
    got = rows(search, [row(seen('part2seen_1'))]);
    t('...the last part\'s shelf goes', got === '', got);
    got = rows(search, [row(seen('part2seen_1'), next), row([tile('part2new__1')], next)]);
    t('...as does an emptied one among more rows of the search', got === '["part2new__1"] then ' + JSON.stringify(next), got);
    got = rows(search, [row(seen('part2seen_1'), next)], 'FEtopics');
    t('...and one of the page before it, which comes late', got === '', got);
    got = rows(search, [row([], next)]);
    t('...one YouTube sent empty is as it came', got === '[] then ' + JSON.stringify(next), got);
    const shorts = row([tile('part2short1')], next);
    shorts.shelfRenderer.tvhtml5ShelfRendererType = 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS';
    got = rows(search, [shorts]);
    t('...and a shelf that goes as a whole (Remove Shorts) does not come back', got === '', got);
    got = rows(home, [row(seen('part2seen_1'), next)]);
    t('more rows of another page: an emptied one goes, or its title would stand over nothing', got === '', got);

    // The readers after the filters, and the filters with an item of this kind sent by YouTube.
    const all = boot({
      hideWatchedVideos: true, hideDuplicateVideos: true, removeGlobalShorts: true, removeAiVideos: true, removeMixes: true, minVideoLength: '5',
      maxVideoAge: '7', blockedChannels: ['Spam Channel'], blockedKeywords: ['clickbait'], thumbnailQuality: 'eager', enableDeArrow: true,
      extendLongPressMenu: true, enableLegacyEmojiFix: true
    });
    got = ofRow(all, seen('part2seen_1', 'part2seen_2'), next);
    t('with every reader of the items on, the item stays as it is', got === STAND_IN + ' then ' + JSON.stringify(next), got);
    const list = more(all, 'horizontalListContinuation', {
      items: [{ counterfactualRenderer: {} }].concat(seen('part3seen_1'), tile('part3new__1', { longPress: { showMenuCommand: { menu: { menuRenderer: { items: [] } } } } })),
      continuations: next
    });
    got = what(list);
    t('...and one YouTube sent is passed over: the video behind it is kept, the watched one goes',
      got === '[{"counterfactualRenderer":{}},"part3new__1"] then ' + JSON.stringify(next), got);
    const kept = (list.items[1] || {}).tileRenderer;
    got = kept && kept.onLongPressCommand.showMenuCommand.menu.menuRenderer.items.map((i) => i.menuServiceItemRenderer.text.runs[0].text).join('|') + ' ' +
      kept.header.tileHeaderRenderer.thumbnail.thumbnails[0].url;
    t('...the kept one with its long-press entries and its sharper thumbnail',
      got === 'Add to queue|Block channel: Some Channel https://i.ytimg.com/vi/part3new__1/maxresdefault.jpg', got);
    t('no jsdomError (a later part of a row)', [home, search, all].every((page) => page.errors.length === 0), home.errors.concat(search.errors, all.errors)[0]);
  }

  // ---- Hide Repeated Videos ----
  {
    const twoShelves = (browseId) => {
      const r = browse([tile('aaaaaaaaaaa'), lockup('bbbbbbbbbbb')], browseId);
      r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents.push(
        {
          shelfRenderer: {
            title: { runs: [{ text: 'Again' }] }, content: {
              horizontalListRenderer: {
                items: [tile('bbbbbbbbbbb'), tile('ccccccccccc'), lockup('aaaaaaaaaaa'), tile('ccccccccccc')]
              }
            }
          }
        });
      return r;
    };
    const shelf = (r, i) => r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer
      .contents[i].shelfRenderer.content.horizontalListRenderer.items.map((x) => (x.tileRenderer || x.lockupViewModel).contentId).join(',');
    const { parse, errors } = boot({ hideDuplicateVideos: true });
    const first = parse(twoShelves());
    t('Hide Repeated Videos: a video keeps its first place only',
      shelf(first, 0) === 'aaaaaaaaaaa,bbbbbbbbbbb' && shelf(first, 1) === 'ccccccccccc', shelf(first, 0) + ' | ' + shelf(first, 1));
    const again = parse(twoShelves());
    t('a page loaded again counts anew: it is the same', shelf(again, 0) === 'aaaaaaaaaaa,bbbbbbbbbbb' && shelf(again, 1) === 'ccccccccccc',
      shelf(again, 0) + ' | ' + shelf(again, 1));
    const playlist = parse(twoShelves('VLPLsomething'));
    t('a playlist keeps its repeats', shelf(playlist, 1) === 'bbbbbbbbbbb,ccccccccccc,aaaaaaaaaaa,ccccccccccc', shelf(playlist, 1));
    const off = boot({ hideDuplicateVideos: false }).parse(twoShelves());
    t('off keeps the repeats', shelf(off, 1) === 'bbbbbbbbbbb,ccccccccccc,aaaaaaaaaaa,ccccccccccc', shelf(off, 1));
    const noAdBlock = boot({ enableAdBlock: false, hideDuplicateVideos: true, maxVideoAge: '7' }).parse(twoShelves());
    t('both do nothing with Ad Blocking off', shelf(noAdBlock, 1) === 'bbbbbbbbbbb,ccccccccccc,aaaaaaaaaaa,ccccccccccc', shelf(noAdBlock, 1));
    // Under the player: a recommendation of a video in the playlist being
    // played is the repeat, even in a row above the playlist's.
    const inPlaylist = (id) => {
      const item = tile(id);
      item.tileRenderer.onSelectCommand.watchEndpoint.playlistId = 'PLmine';
      return item;
    };
    const row = (items) => ({ shelfRenderer: { content: { horizontalListRenderer: { items } } } });
    const watchNext = parse({
      responseContext: { _pad: pad },
      currentVideoEndpoint: { watchEndpoint: { videoId: 'listfirst__', playlistId: 'PLmine' } },
      contents: {
        singleColumnWatchNextResults: {
          pivot: {
            sectionListRenderer: {
              contents: [
                row([tile('sharedvideo'), tile('recommended')]),
                row([inPlaylist('listfirst__'), inPlaylist('sharedvideo'), inPlaylist('listfirst__')])
              ]
            }
          }
        }
      }
    });
    const pivotRow = (i) => watchNext.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents[i]
      .shelfRenderer.content.horizontalListRenderer.items.map((x) => x.tileRenderer.contentId).join(',');
    t('under a playlist, a recommendation of one of its videos is the repeat, and the playlist stays whole',
      pivotRow(0) === 'recommended' && pivotRow(1) === 'listfirst__,sharedvideo,listfirst__', pivotRow(0) + ' | ' + pivotRow(1));
    // A playlist row that goes by its title shows none of its videos.
    const titled = row([inPlaylist('listfirst__'), inPlaylist('sharedvideo')]);
    titled.shelfRenderer.title = { simpleText: 'Most Relevant' };
    const rowGone = boot({ hideDuplicateVideos: true, removeMostRelevant: true }).parse({
      responseContext: { _pad: pad },
      currentVideoEndpoint: { watchEndpoint: { videoId: 'listfirst__', playlistId: 'PLmine' } },
      contents: {
        singleColumnWatchNextResults: {
          pivot: {
            sectionListRenderer: {
              contents: [
                row([tile('sharedvideo'), tile('recommended')]), titled
              ]
            }
          }
        }
      }
    }).contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents;
    {
      // Home comes in parts: a video of an earlier one is a repeat in the next.
      const { win, parse: feed } = boot({ hideDuplicateVideos: true }, { url: 'https://www.youtube.com/tv#/browse?c=FEwhat_to_watch' });
      // Its answers name another page than its address does.
      const HOME = 'FEtopics', GAMING = 'FEtopics_gaming';
      const answer = (name, rest) => feed(Object.assign({ responseContext: browse([], name).responseContext }, rest));
      const shown = (list) => list.map((x) => x.shelfRenderer.content.horizontalListRenderer.items.map((i) => i.tileRenderer.contentId).join(',')).join('|');
      const page = (name, ...ids) => itemsOf(feed(browse(ids.map((id) => tile(id)), name))).map((x) => x.tileRenderer.contentId).join(',');
      const rows = (name, ...lists) => shown(answer(name, {
        continuationContents: { sectionListContinuation: { contents: lists.map((ids) => row(ids.map((id) => tile(id)))) } }
      }).continuationContents.sectionListContinuation.contents);
      const part = (name, ...ids) => rows(name, ids);
      // A video's page, and more of a row.
      const watch = (...lists) => answer('', {
        contents: { singleColumnWatchNextResults: { pivot: { sectionListRenderer: { contents: lists.map((ids) => row(ids.map((id) => tile(id)))) } } } }
      });
      const moreOfRow = (name, ...ids) => answer(name, { continuationContents: { horizontalListContinuation: { items: ids.map((id) => tile(id)) } } })
        .continuationContents.horizontalListContinuation.items.map((x) => x.tileRenderer.contentId).join(',');
      page(HOME, 'aaaaaaaaaaa', 'bbbbbbbbbbb');
      // A preview's answer in between lists nothing.
      answer(HOME, { streamingData: { formats: [] }, videoDetails: { videoId: 'aaaaaaaaaaa' } });
      const second = ['ccccccccccc', 'bbbbbbbbbbb', 'ddddddddddd'];
      let got = part(HOME, ...second);
      t('the next part of the page: a video of the first one is the repeat', got === 'ccccccccccc,ddddddddddd', got);
      got = part(HOME, 'eeeeeeeeeee', 'ccccccccccc');
      t('...and so is one of the part before it', got === 'eeeeeeeeeee', got);
      got = part(HOME, 'aaaaaaaaaaa', 'hhhhhhhhhhh', 'iiiiiiiiiii');
      t('...also when it is the first of its part', got === 'hhhhhhhhhhh,iiiiiiiiiii', got);
      got = rows(HOME, ['aaaaaaaaaaa', 'bbbbbbbbbbb'], ['jjjjjjjjjjj', 'kkkkkkkkkkk', 'lllllllllll']);
      t('...also a whole row of them, which goes', got === 'jjjjjjjjjjj,kkkkkkkkkkk,lllllllllll', got);
      got = moreOfRow(HOME, 'mmmmmmmmmmm', 'jjjjjjjjjjj');
      t('...and in more of a row', got === 'mmmmmmmmmmm', got);
      got = part(HOME, ...second);
      t('a part YouTube asks for again keeps its own videos, not those of the rows above it', got === 'ccccccccccc,ddddddddddd', got);
      got = part(HOME, 'ddddddddddd', 'ccccccccccc', 'wwwwwwwwwww');
      t('...another part with mostly the same videos does not', got === 'wwwwwwwwwww', got);
      page(GAMING, 'xxxxxxxxxxx');
      got = part(GAMING, 'aaaaaaaaaaa', 'xxxxxxxxxxx', 'bbbbbbbbbbb');
      t('another page counts its own videos only', got === 'aaaaaaaaaaa,bbbbbbbbbbb', got);
      // A video opened and left at once: its answers come with the page back on, and name none.
      win.location.hash = '#/browse?c=' + GAMING;
      watch(['rrrrrrrrrrr', 'sssssssssss']);
      got = moreOfRow('', 'xxxxxxxxxxx', 'ttttttttttt');
      t('more of the row under a video left at once is whole', got === 'xxxxxxxxxxx,ttttttttttt', got);
      got = part(GAMING, 'rrrrrrrrrrr', 'ttttttttttt', 'xxxxxxxxxxx');
      t('...and the page still counts its own videos only', got === 'rrrrrrrrrrr,ttttttttttt', got);
      got = part(HOME, 'xxxxxxxxxxx', 'aaaaaaaaaaa', 'nnnnnnnnnnn');
      t('back on Home, which YouTube kept: its rows from before count, those of the other page do not', got === 'xxxxxxxxxxx,nnnnnnnnnnn', got);
      const tab = (name, ...ids) => shown(answer(name, {
        continuationContents: { tvSurfaceContentContinuation: { content: { sectionListRenderer: { contents: [row(ids.map((id) => tile(id)))] } } } }
      }).continuationContents.tvSurfaceContentContinuation.content.sectionListRenderer.contents);
      got = tab(HOME, 'aaaaaaaaaaa', 'ooooooooooo');
      t('another tab of the page is whole', got === 'aaaaaaaaaaa,ooooooooooo', got);
      got = part(HOME, 'ooooooooooo', 'aaaaaaaaaaa', 'ppppppppppp');
      t('...and so is the next part, which can be of either', got === 'ooooooooooo,aaaaaaaaaaa,ppppppppppp', got);
      page(HOME, 'aaaaaaaaaaa', 'ooooooooooo');
      got = itemsOf(feed(Object.assign(browse([tile('aaaaaaaaaaa'), tile('ooooooooooo'), tile('uuuuuuuuuuu')], HOME),
        { continuationContents: { sectionListContinuation: { contents: [row([tile('ppppppppppp')])] } } }))).map((x) => x.tileRenderer.contentId).join(',');
      t('the page loaded again is whole, also with a part of it in the same answer', got === 'aaaaaaaaaaa,ooooooooooo,uuuuuuuuuuu', got);
      got = part(HOME, 'aaaaaaaaaaa', 'qqqqqqqqqqq');
      t('...which counts on from there', got === 'qqqqqqqqqqq', got);
      // The part that came in the page's own answer, asked for again: only what it brought is let go.
      page(HOME, 'zzzzzzzzzz0');
      feed(Object.assign(browse([tile('aaaaaaaaaaa'), tile('bbbbbbbbbbb')], HOME),
        { continuationContents: { sectionListContinuation: { contents: [row([tile('ppppppppppp'), tile('qqqqqqqqqqq')])] } } }));
      got = part(HOME, 'ppppppppppp', 'qqqqqqqqqqq');
      t('a part that came with the page, asked for again, keeps its videos', got === 'ppppppppppp,qqqqqqqqqqq', got);
      got = part(HOME, 'aaaaaaaaaaa', 'ppppppppppp', 'yyyyyyyyyyy');
      t('...and the page\'s own still count', got === 'yyyyyyyyyyy', got);
      // Chips over a row: the one chosen puts another list in the row's place, in an answer like more of the row.
      const chips = { chipCloudRenderer: { chips: [] } };
      const withChips = browse([tile('aaaaaaaaaaa'), tile('bbbbbbbbbbb')], HOME);
      withChips.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents[0].shelfRenderer.headerRenderer = chips;
      feed(withChips);
      got = moreOfRow(HOME, 'bbbbbbbbbbb', 'vvvvvvvvvvv');
      t('chips over a row: the list of the one chosen is whole', got === 'bbbbbbbbbbb,vvvvvvvvvvv', got);
      page(HOME, 'aaaaaaaaaaa', 'bbbbbbbbbbb');
      const chipRow = row([tile('ccccccccccc'), tile('ddddddddddd')]);
      chipRow.shelfRenderer.headerRenderer = chips;
      answer(HOME, { continuationContents: { sectionListContinuation: { contents: [chipRow] } } });
      got = moreOfRow(HOME, 'ddddddddddd', 'aaaaaaaaaaa');
      t('...also with the row in a later part of the page', got === 'ddddddddddd,aaaaaaaaaaa', got);

      // Any other page can hold more than one list, and a part does not say whose it is.
      const SUBSCRIPTIONS = 'FEsubscriptions';
      page(SUBSCRIPTIONS, 'aaaaaaaaaaa', 'bbbbbbbbbbb');
      tab(SUBSCRIPTIONS, 'channelvid1', 'channelvid2');
      got = part(SUBSCRIPTIONS, 'channelvid1', 'aaaaaaaaaaa', 'channelvid1');
      t('Subscriptions after a look at one channel: more of the list keeps that channel\'s videos, once', got === 'channelvid1,aaaaaaaaaaa', got);
      win.location.hash = '#/watch?v=listedvid_1&list=PLmine';
      watch(['listedvid_1', 'listedvid_2'], ['listedvid_3', 'recommended']);
      got = moreOfRow('', 'listedvid_3', 'listedvid_4');
      t('under a playlist: more of its row is whole, also with a video recommended before', got === 'listedvid_3,listedvid_4', got);
    }
    t('a playlist row removed as "Most Relevant" does not hide its videos elsewhere',
      rowGone.length === 1 && rowGone[0].shelfRenderer.content.horizontalListRenderer.items.map((x) => x.tileRenderer.contentId).join(',') === 'sharedvideo,recommended', JSON.stringify(rowGone).slice(0, 300));
    t('no jsdomError (Hide Repeated Videos)', errors.length === 0, errors[0]);
  }
  // ---- Remove Mixes ----
  {
    const mixFeed = () => browse([
      // The MIX types.
      { tileRenderer: { contentId: 'tilemixtype', contentType: 'TILE_CONTENT_TYPE_MIX', onSelectCommand: { watchEndpoint: { videoId: 'aaaaaaaaaaa', playlistId: 'RDaaaaaaaaaaa' } } } },
      { lockupViewModel: { contentId: 'RDMMlockmix', contentType: 'LOCKUP_CONTENT_TYPE_MIX' } },
      // Playlist type with a Mix id: by its watch-playlist endpoint, its watch endpoint, its browse endpoint, as a lockup.
      { tileRenderer: { contentId: 'tilewplmix_', onSelectCommand: { watchPlaylistEndpoint: { playlistId: 'RDEMxyz' } } } },
      { tileRenderer: { contentId: 'tileplmix__', contentType: 'TILE_CONTENT_TYPE_PLAYLIST', onSelectCommand: { watchEndpoint: { videoId: 'bbbbbbbbbbb', playlistId: 'RDbbbbbbbbbbb' } } } },
      { tileRenderer: { contentId: 'tilebrowse_', contentType: 'TILE_CONTENT_TYPE_PLAYLIST', onSelectCommand: { browseEndpoint: { browseId: 'VLRDAMVMccc' } } } },
      { lockupViewModel: { contentId: 'RDcccccccccc', contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST' } },
      // A Mix id only in the tile's own id; a Mix page without a type; a lockup whose tap opens the Mix.
      { tileRenderer: { contentId: 'RDEMtileid', contentType: 'TILE_CONTENT_TYPE_PLAYLIST', onSelectCommand: { watchEndpoint: { videoId: 'eeeeeeeeeee' } } } },
      { tileRenderer: { contentId: 'tilenotype_', onSelectCommand: { browseEndpoint: { browseId: 'VLRDfffffffffff' } } } },
      {
        lockupViewModel: {
          contentId: 'opaquelock_', contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
          rendererContext: { commandContext: { onTap: { innertubeCommand: { browseEndpoint: { browseId: 'VLRDggggggggggg' } } } } }
        }
      },
      // These stay: a YouTube Music album (RDCLAK), an ordinary playlist, and a video playing inside a Mix.
      { lockupViewModel: { contentId: 'RDCLAK5uy_album', contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST' } },
      {
        lockupViewModel: {
          contentId: 'opaquealbum', contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
          rendererContext: { commandContext: { onTap: { innertubeCommand: { browseEndpoint: { browseId: 'VLRDCLAK5uy_x' } } } } }
        }
      },
      { tileRenderer: { contentId: 'notypepl___', onSelectCommand: { browseEndpoint: { browseId: 'VLPLordinary' } } } },
      { tileRenderer: { contentId: 'PLordinary_', contentType: 'TILE_CONTENT_TYPE_PLAYLIST', onSelectCommand: { watchEndpoint: { videoId: 'ddddddddddd', playlistId: 'PLordinary' } } } },
      { tileRenderer: { contentId: 'videoinmix_', contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: 'videoinmix_', playlistId: 'RDvideoinmix_' } } } },
      tile('plainvideo_')
    ]);
    const { parse, errors } = boot({ removeMixes: true });
    t('Remove Mixes drops Mix tiles and lockups, keeps albums, playlists and videos in a Mix',
      ids(parse(mixFeed())) === 'RDCLAK5uy_album,opaquealbum,notypepl___,PLordinary_,videoinmix_,plainvideo_', ids(parse(mixFeed())));
    const watchNext = {
      responseContext: { _pad: pad },
      contents: {
        singleColumnWatchNextResults: {
          pivot: {
            sectionListRenderer: {
              contents: [
                { shelfRenderer: { content: { horizontalListRenderer: { items: [{ lockupViewModel: { contentId: 'RDpivotmix_', contentType: 'LOCKUP_CONTENT_TYPE_MIX' } }, lockup('pivotok____')] } } } }
              ]
            }
          }
        }
      }
    };
    const pivotIds = parse(watchNext).contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents[0]
      .shelfRenderer.content.horizontalListRenderer.items.map((i) => i.lockupViewModel.contentId).join(',');
    t('Remove Mixes alone drops the Mix beside the player', pivotIds === 'pivotok____', pivotIds);
    t('no jsdomError (Remove Mixes)', errors.length === 0, errors[0]);
    const off = boot({ removeMixes: false }).parse(mixFeed());
    t('Remove Mixes off keeps every Mix', itemsOf(off).length === 15, ids(off));
    const noAdBlock = boot({ enableAdBlock: false, removeMixes: true }).parse(mixFeed());
    t('Remove Mixes does nothing with Ad Blocking off', itemsOf(noAdBlock).length === 15, ids(noAdBlock));
    // The older radio renderers.
    const radios = () => browse([
      { radioRenderer: { playlistId: 'RDradio1' } },
      { compactRadioRenderer: { playlistId: 'RDradio2' } },
      { gridRadioRenderer: { playlistId: 'RDradio3' } },
      tile('afterradio_')
    ]);
    const kept = (r) => itemsOf(r).map((i) => Object.keys(i)[0]).join(',');
    t('Remove Mixes drops the older radio renderers', kept(parse(radios())) === 'tileRenderer', kept(parse(radios())));
    t('and keeps them when off', itemsOf(boot({ removeMixes: false }).parse(radios())).length === 4);
  }
  {
    const { parse } = boot({ enableAdBlock: false, hideWatchedVideos: true, blockedKeywords: ['clickbait'] });
    const r = parse(browse([tile('watched95__', { watched: 95 }), tile('keyword____', { title: 'clickbait' })]));
    t('feed filters do nothing with Ad Blocking off', ids(r) === 'watched95__,keyword____', ids(r));
  }

  // ---- Prefer Original Audio ----
  {
    const b64url = (str) => Buffer.from(str, 'latin1').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const xtags = (kind) => b64url('\n\u0015\n\u0005acont\u0012\f' + kind);
    const player = (formats) => ({ responseContext: { _pad: pad }, streamingData: { adaptiveFormats: formats } });
    const video = { itag: 137, mimeType: 'video/mp4' };
    const audio = (itag, id, isDefault, kind) => {
      const f = { itag, mimeType: 'audio/mp4', audioTrack: { id, displayName: id, audioIsDefault: isDefault } };
      if (kind) f.xtags = xtags(kind);
      return f;
    };
    const itags = (r) => r.streamingData.adaptiveFormats.map((f) => f.itag).join(',');

    const { parse } = boot({ forceOriginalAudio: true });
    t('original audio: the default track is kept, the dub dropped',
      itags(parse(player([video, audio(140, 'en.4', true), audio(141, 'de.3', false)]))) === '137,140');
    t('original audio: xtags win over audioIsDefault',
      itags(parse(player([video, audio(140, 'de.3', true, 'dubbed-auto'), audio(141, 'en.4', false, 'original')]))) === '137,141');
    t('original audio: one track is left alone',
      itags(parse(player([video, audio(140, 'en.4', true), audio(139, 'en.4', true)]))) === '137,140,139');
    t('original audio: a format of the original track without xtags of its own stays',
      itags(parse(player([video, audio(251, 'en.4', false, 'original'), audio(140, 'en.4', false), audio(141, 'de.3', true, 'dubbed-auto'), audio(139, 'de.3', true)]))) === '137,251,140');
    t('original audio: formats without tracks are left alone',
      itags(parse(player([video, { itag: 140, mimeType: 'audio/mp4' }]))) === '137,140');
    const wrapped = parse({
      responseContext: { _pad: pad }, playerResponse: player([video, audio(140, 'en.4', true), audio(141, 'de.3', false)]),
      contents: { singleColumnWatchNextResults: {} }
    });
    t('original audio: a playerResponse inside a watch response',
      itags(wrapped.playerResponse) === '137,140', itags(wrapped.playerResponse));

    const off = boot({ forceOriginalAudio: false });
    t('original audio off: nothing dropped',
      itags(off.parse(player([video, audio(140, 'en.4', true), audio(141, 'de.3', false)]))) === '137,140,141');
  }

  // ---- Long-press menu ----
  {
    const resolved = [];
    const feedback = [];
    let channelListed = true;
    let feedbackListed = true;
    let blockItem;
    const yttv = (_win) => ({
      resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand: (cmd) => { resolved.push(cmd); return 'original'; } } }),
      services: {
        mappings: {}, get: (name) => (name === 'KabukiInnerTubeClient' ? {
          fetch: ({ path, payload }) => ({
            subscribe: (next) => {
              feedback.push({ path, payload });
              if (path === '/youtubei/v1/get_panel') {
                next({
                  content: {
                    engagementPanelSectionListRenderer: {
                      content: {
                        listViewModel: {
                          listItems: [
                            { listItemViewModel: { rendererContext: { commandContext: { onTap: { innertubeCommand: { feedbackEndpoint: { feedbackToken: 'TOKEN_NOT_INTERESTED' } } } } } } },
                            { listItemViewModel: { title: 'Save' } },
                            { listItemViewModel: { rendererContext: { commandContext: { onTap: { innertubeCommand: { browseEndpoint: { browseId: 'FEwhat_to_watch' } } } } } } },
                            { listItemViewModel: { rendererContext: { commandContext: { onTap: { innertubeCommand: { browseEndpoint: { browseId: 'UCother', params: 'home' } } } } } } },
                            { listItemViewModel: { rendererContext: { commandContext: { onTap: { innertubeCommand: { feedbackEndpoint: { feedbackToken: 'TOKEN_NO_CHANNEL' } } } } } } }
                          ].filter((x) => (channelListed || !JSON.stringify(x).includes('UCother')) && (feedbackListed || !JSON.stringify(x).includes('TOKEN')))
                        }
                      }
                    }
                  }
                });
              } else next({});
            }
          })
        } : null)
      }
    });
    const { win, parse, config } = boot({ extendLongPressMenu: true }, { yttv });
    await wait(50);

    const menu = { showMenuCommand: { menu: { menuRenderer: { items: [{ menuServiceItemRenderer: { text: { runs: [{ text: 'Save' }] } } }] } } } };
    const panel = { innertubeCommand: { showEngagementPanelEndpoint: { identifier: { tag: 'PANEL_ID' }, globalConfiguration: { params: 'PARAMS' } } } };
    const r = parse(browse([tile('tilemenu___', { channel: 'Chan', longPress: menu }), lockup('lockpanel__', { channel: 'Other', longPress: panel }),
      tile('shorttile__', { style: 'TILE_STYLE_YTLR_SHORTS', longPress: menu })]));
    const [tileItem, lockItem, shortItem] = itemsOf(r);

    const menuItems = tileItem.tileRenderer.onLongPressCommand.showMenuCommand.menu.menuRenderer.items;
    blockItem = menuItems[menuItems.length - 1];
    t('long press: a menu gets "Add to queue" and "Block channel"', menuItems.length === 3 &&
      menuItems[1].menuServiceItemRenderer.text.runs[0].text === 'Add to queue' &&
      blockItem.menuServiceItemRenderer.text.runs[0].text === 'Block channel: Chan', JSON.stringify(menuItems[1]));
    const built = lockItem.lockupViewModel.rendererContext.commandContext.onLongPress.innertubeCommand;
    const builtTexts = built && built.showMenuCommand ? built.showMenuCommand.menu.menuRenderer.items.map((i) =>
      (i.menuServiceItemRenderer || i.menuNavigationItemRenderer).text.runs[0].text) : [];
    t('long press: the feedback panel becomes a menu with the feedback entries',
      builtTexts.join('|') === "Play|Save to Watch later|Save to playlist|Go to channel|Add to queue|Not interested|Don't recommend channel|Block channel: Other",
      builtTexts.join('|'));
    // A channel's row in the search results: a cluster shelf, with its videos
    // by cluster and again as plain contents.
    const search = parse({
      responseContext: { _pad: pad }, contents: {
        sectionListRenderer: {
          contents: [
            { shelfRenderer: { content: { horizontalListRenderer: { items: [lockup('searchtop01', { longPress: { innertubeCommand: menu } })] } } } },
            {
              clusterShelfRenderer: {
                clusters: [{ clusterRenderer: { items: [lockup('cluster0001', { longPress: { innertubeCommand: menu } })] } }],
                contents: [{ contents: [lockup('cluster0001', { longPress: { innertubeCommand: menu } })] }]
              }
            }
          ]
        }
      }
    });
    const menuTexts = (item) => item.lockupViewModel.rendererContext.commandContext.onLongPress.innertubeCommand
      .showMenuCommand.menu.menuRenderer.items.map((i) => i.menuServiceItemRenderer.text.runs[0].text).join('|');
    const [top, cluster] = search.contents.sectionListRenderer.contents;
    t('long press: a search result gets our entries', menuTexts(top.shelfRenderer.content.horizontalListRenderer.items[0]) ===
      'Save|Add to queue|Block channel: Some Channel', menuTexts(top.shelfRenderer.content.horizontalListRenderer.items[0]));
    t('long press: a channel\'s row in the search results (a cluster shelf) gets them too, in both its copies',
      menuTexts(cluster.clusterShelfRenderer.clusters[0].clusterRenderer.items[0]) === 'Save|Add to queue|Block channel: Some Channel' &&
      menuTexts(cluster.clusterShelfRenderer.contents[0].contents[0]) === 'Save|Add to queue|Block channel: Some Channel',
      menuTexts(cluster.clusterShelfRenderer.clusters[0].clusterRenderer.items[0]) + ' / ' + menuTexts(cluster.clusterShelfRenderer.contents[0].contents[0]));
    t('long press: Shorts tiles are left alone',
      shortItem.tileRenderer.onLongPressCommand.showMenuCommand.menu.menuRenderer.items.length === 1);
    {
      // A Mix and a playlist come as lockups too, with a watch endpoint, but
      // our entries are for videos only. The video lockup beside them is the
      // control.
      const typed = (id, contentType) => {
        const item = lockup(id, { longPress: { innertubeCommand: menu } });
        item.lockupViewModel.contentType = contentType;
        item.lockupViewModel.rendererContext.commandContext.onTap.innertubeCommand.watchEndpoint.playlistId = 'RD' + id;
        return item;
      };
      const [video, mix, playlist, music] = itemsOf(parse(browse([typed('videolock01', 'LOCKUP_CONTENT_TYPE_VIDEO'),
        typed('mixlock0001', 'LOCKUP_CONTENT_TYPE_MIX'), typed('playlistlk1', 'LOCKUP_CONTENT_TYPE_PLAYLIST'),
        typed('musiclock01', 'LOCKUP_CONTENT_TYPE_MUSIC')])));
      t('long press: a Mix or a playlist lockup is left alone, a video lockup beside them gets our entries',
        menuTexts(video) === 'Save|Add to queue|Block channel: Some Channel' && menuTexts(mix) === 'Save' && menuTexts(playlist) === 'Save',
        menuTexts(video) + ' / ' + menuTexts(mix) + ' / ' + menuTexts(playlist));
      t('long press: ...and so does a song in the search results', menuTexts(music) === 'Save|Add to queue|Block channel: Some Channel', menuTexts(music));
    }
    {
      // Without a channel on the tile: Add to queue, but no Block channel.
      const [nameless, named] = itemsOf(parse(browse([tile('nochannel01', { channel: '', longPress: menu }),
        tile('channel0001', { channel: 'Chan', longPress: menu })]))).map((i) => i.tileRenderer.onLongPressCommand
        .showMenuCommand.menu.menuRenderer.items.map((x) => x.menuServiceItemRenderer.text.runs[0].text).join('|'));
      t('long press: a tile without a channel gets no Block channel entry, one with a channel does',
        nameless === 'Save|Add to queue' && named === 'Save|Add to queue|Block channel: Chan', nameless + ' / ' + named);
    }
    {
      // The first lines on a channel's own page: its own video names no channel
      // (an icon with no text, then the views and the age), one made with
      // another channel names both, then the views and the age.
      const item = (text) => ({ lineItemRenderer: text === null ? {} : { text: { simpleText: text } } });
      const menuOf = (id, texts) => {
        const one = tile(id, { longPress: menu });
        one.tileRenderer.metadata.tileMetadataRenderer.lines[0].lineRenderer.items = texts.map(item);
        return itemsOf(parse(browse([one])))[0].tileRenderer.onLongPressCommand
          .showMenuCommand.menu.menuRenderer.items.map((x) => x.menuServiceItemRenderer.text.runs[0].text).join('|');
      };
      const own = menuOf('ownpage0001', [null, '1,2 M', '   ', '9 napja']);
      const shared = menuOf('ownpage0002', ['YouTube and Lilly Singh', '   ', null, '685 E', '   ', '3 napja']);
      t('long press: a channel page\'s own video (no channel on its line) gets no Block channel, one that names a channel before its views does',
        own === 'Save|Add to queue' && shared === 'Save|Add to queue|Block channel: YouTube and Lilly Singh', own + ' / ' + shared);
    }
    {
      // The fallback walk finds the watch-next rows twice, as the pivot's
      // section list and as the first section list: the menu keeps one set of
      // our entries.
      const moved = parse({
        responseContext: { _pad: 'z'.repeat(11000) }, contents: {
          movedWatchNextResults: {
            pivot: {
              sectionListRenderer: {
                contents: [
                  { shelfRenderer: { content: { horizontalListRenderer: { items: [lockup('fallback001', { longPress: { innertubeCommand: menu } })] } } } }
                ]
              }
            }
          }
        }
      });
      const texts = menuTexts(moved.contents.movedWatchNextResults.pivot.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items[0]);
      t('long press: a menu the fallback walk meets twice gets our entries once', texts === 'Save|Add to queue|Block channel: Some Channel', texts);
    }

    {
      // A playlist's own page: its rows, and those that load further down.
      const row = (id) => tile(id, { channel: 'Chan', longPress: menu, style: 'TILE_STYLE_YTLR_VERTICAL_LIST' });
      const textsOf = (item) => item.tileRenderer.onLongPressCommand.showMenuCommand.menu.menuRenderer.items
        .map((x) => x.menuServiceItemRenderer.text.runs[0].text).join('|');
      const page = parse({
        responseContext: { _pad: pad }, contents: {
          tvBrowseRenderer: {
            content: {
              tvSurfaceContentRenderer: {
                content: {
                  twoColumnRenderer: { leftColumn: {}, rightColumn: { playlistVideoListRenderer: { contents: [row('plrow000001')] } } }
                }
              }
            }
          }
        }
      });
      const first = page.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.twoColumnRenderer
        .rightColumn.playlistVideoListRenderer.contents[0];
      const more = parse({ responseContext: { _pad: pad }, continuationContents: { playlistVideoListContinuation: { contents: [row('plrow000002')] } } });
      const second = more.continuationContents.playlistVideoListContinuation.contents[0];
      t('long press: the videos of a playlist page get our entries, also those loaded further down',
        textsOf(first) === 'Save|Add to queue|Block channel: Chan' && textsOf(second) === 'Save|Add to queue|Block channel: Chan',
        textsOf(first) + ' / ' + textsOf(second));
    }

    const resolve = win._yttv.resolver.instance.resolveCommand;
    // A channel blocked drops the pages YouTube keeps as well (page-store-test).
    const passed = () => resolved.filter((command) => !command.clearPersistentCacheAction && !command.removeItemAction);
    const gone = () => resolved.filter((command) => command.removeItemAction).map((command) => command.removeItemAction.childId).join();
    t('long press: our action is not passed to YouTube', resolve(blockItem.menuServiceItemRenderer.serviceEndpoint) === true && resolved.length === 0);
    await wait(300);
    t('long press: Block channel adds the channel', JSON.stringify(config().blockedChannels) === '["Chan"]', JSON.stringify(config().blockedChannels));
    t('long press: ...and the video goes from the page', gone() === 'tilemenu___', gone());
    t('long press: YouTube\'s own playlist edits pass through',
      resolve({ playlistEditEndpoint: { playlistId: 'WL', actions: [] } }) === 'original' && passed().length === 1);
    // webOS 25 wraps the entry's endpoint after a CLOSE_POPUP signal.
    const builtEndpoint = (text) => built.showMenuCommand.menu.menuRenderer.items[builtTexts.indexOf(text)].menuServiceItemRenderer.serviceEndpoint;
    const blockOther = builtEndpoint('Block channel: Other');
    const wrapped = resolve({ commandExecutorCommand: { commands: [{ signalAction: { signal: 'CLOSE_POPUP' } }, blockOther] } });
    await wait(300);
    t('long press: a wrapped action runs, and the signal beside it still reaches YouTube',
      wrapped === true && JSON.stringify(config().blockedChannels) === '["Chan","Other"]' &&
      passed().length === 2 && passed()[1].signalAction?.signal === 'CLOSE_POPUP', JSON.stringify(config().blockedChannels));
    const order = resolved.map((command) => Object.keys(command)[0]).filter((name) => name !== 'clearPersistentCacheAction').join();
    t('long press: ...the video goes after the menu has closed', gone() === 'tilemenu___,lockpanel__' &&
      order === 'removeItemAction,playlistEditEndpoint,signalAction,removeItemAction', gone() + ' ' + order);

    resolve(builtEndpoint('Not interested'));
    resolve(builtEndpoint("Don't recommend channel"));
    await wait(20);
    const sent = feedback.filter((f) => f.path === '/youtubei/v1/feedback').map((f) => f.payload.feedbackTokens[0]).join(',');
    t('long press: the feedback entries send their panel\'s tokens',
      sent === 'TOKEN_NOT_INTERESTED,TOKEN_NO_CHANNEL' && feedback[0].payload.panelId === 'PANEL_ID', sent);
    t('long press: ...and the video goes with each', gone() === 'tilemenu___,lockpanel__,lockpanel__,lockpanel__', gone());
    // The page left before YouTube has answered: the same video on another page stays there.
    resolve(builtEndpoint('Not interested'));
    win.location.hash = '#/browse?c=FEsubscriptions';
    await wait(20);
    t('long press: ...but not from a page opened meanwhile', gone() === 'tilemenu___,lockpanel__,lockpanel__,lockpanel__' &&
      feedback.filter((f) => f.path === '/youtubei/v1/feedback').length === 3, gone());
    win.location.hash = '#/';
    await wait(20);
    feedbackListed = false;
    resolve(builtEndpoint('Not interested'));
    await wait(20);
    t('long press: ...but stays when YouTube did not take it', gone() === 'tilemenu___,lockpanel__,lockpanel__,lockpanel__' &&
      /Feedback not available/.test(win.document.querySelector('.foxtended-notification-container').textContent), gone());
    // YouTube's own entry of the panel our menu replaces; a tile does not name its channel's id.
    const before = passed().length;
    resolve(builtEndpoint('Go to channel'));
    await wait(20);
    t('long press: Go to channel opens the channel the panel names',
      JSON.stringify(passed().slice(before)) === '[{"browseEndpoint":{"browseId":"UCother","params":"home"}}]', JSON.stringify(passed().slice(before)));
    channelListed = false;
    resolve(builtEndpoint('Go to channel'));
    await wait(20);
    const said = win.document.querySelector('.foxtended-notification-container').textContent;
    t('...and says so when the panel names none', passed().length === before + 1 && /Could not open the channel/.test(said), said);
    // YouTube's answer comes with a video opened meanwhile: that one is not left, and nothing is said over it.
    for (const listed of [true, false]) {
      channelListed = listed;
      const messages = win.document.querySelector('.foxtended-notification-container');
      messages.textContent = '';
      resolve(builtEndpoint('Go to channel'));
      win.location.hash = '#/watch?v=openedvideo';
      await wait(20);
      t(`...a video opened before the answer ${listed ? 'stays open' : 'without a channel: no message'}`,
        passed().length === before + 1 && messages.textContent === '', JSON.stringify(passed().slice(before + 1)) + messages.textContent);
      win.location.hash = '#/';
      await wait(20);
    }

    const off = boot({ extendLongPressMenu: false });
    const r2 = off.parse(browse([tile('tilemenu___', { channel: 'Chan', longPress: menu })]));
    t('long press off: the menu is left alone',
      itemsOf(r2)[0].tileRenderer.onLongPressCommand.showMenuCommand.menu.menuRenderer.items.length === 1);
  }

  // ---- Video queue ----
  {
    const played = [];
    const yttv = () => ({
      resolver: Object.assign(function Resolver() { }, {
        instance: {
          resolveCommand: (cmd) => {
            if (cmd.watchEndpoint?.videoId === 'failing0001') throw new Error('refused');
            if (cmd.watchEndpoint) played.push(cmd.watchEndpoint.videoId);
            return 'original';
          }
        }
      })
    });
    const { win, parse } = boot({ extendLongPressMenu: true, shortcut_key_1: 'queue_clear' },
      { yttv, url: 'https://www.youtube.com/tv#/watch?v=current0001', bodyClass: 'WEB_PAGE_TYPE_WATCH' });
    await wait(50);
    const menu = () => ({ showMenuCommand: { menu: { menuRenderer: { items: [] } } } });
    const r = parse(browse([tile('queued00001', { title: 'First', longPress: menu() }), tile('queued00002', { title: 'Second', longPress: menu() })]));
    const entries = itemsOf(r).map((i) => i.tileRenderer.onLongPressCommand.showMenuCommand.menu.menuRenderer.items[0].menuServiceItemRenderer.serviceEndpoint);
    const resolve = win._yttv.resolver.instance.resolveCommand;
    const state = (n, videoId) => win.dispatchEvent(new win.CustomEvent('yt-player-state-change', { detail: { state: n, videoId } }));
    t('queue: the entry does not reach YouTube', resolve(entries[0]) === true && resolve(entries[1]) === true);
    resolve(entries[0]);
    state(1);
    state(0);
    await wait(50);
    t('queue: the first video plays when the current one ends', played.join() === 'queued00001', played.join());
    state(0);
    await wait(50);
    t('queue: one end moves on once', played.join() === 'queued00001', played.join());
    state(1);
    state(0);
    await wait(50);
    t('queue: the next one plays after that, and a video added twice only once', played.join() === 'queued00001,queued00002', played.join());
    state(1);
    state(0);
    await wait(50);
    t('queue: an empty queue leaves the end to YouTube', played.length === 2, played.join());
    resolve(entries[0]);
    win.location.hash = '#/';
    state(1);
    state(0);
    await wait(50);
    t('queue: a preview ending on the home screen starts nothing', played.length === 2, played.join());

    const page = async (hash, bodyClass) => {
      win.location.hash = hash;
      win.document.body.className = bodyClass;
      await wait(50);
    };
    await page('#/', 'WEB_PAGE_TYPE_BROWSE');
    key(win, 49);
    await page('#/watch?v=current0001', 'WEB_PAGE_TYPE_WATCH');
    state(1);
    state(0);
    await wait(50);
    t('queue: Clear Queue works away from a video', played.length === 2, played.join());

    const queueEntry = (item) => itemsOf(parse(browse([item])))[0].tileRenderer.onLongPressCommand.showMenuCommand.menu.menuRenderer.items[0].menuServiceItemRenderer.serviceEndpoint;
    const other = tile('tilecontent', { title: 'Other', longPress: menu() });
    other.tileRenderer.onSelectCommand.watchEndpoint.videoId = 'playable001';
    resolve(queueEntry(other));
    state(1);
    state(0);
    await wait(50);
    t('queue: plays the video that Play opens', played[2] === 'playable001', played.join());

    resolve(queueEntry(tile('failing0001', { title: 'Broken', longPress: menu() })));
    state(1);
    state(0);
    await wait(50);
    const toasts = win.document.querySelector('.foxtended-notification-container').textContent;
    t('queue: a video that will not play is reported', /Could not play: Broken/.test(toasts), toasts);

    // YouTube answers for a video it refuses in bursts, about half a second apart.
    const refuse = () => parse({ responseContext: { _pad: pad }, playabilityStatus: { status: 'ERROR', reason: 'Gone' } });
    const count = (id) => played.filter((v) => v === id).length;
    resolve(queueEntry(tile('missing0001', { title: 'Missing', longPress: menu() })));
    resolve(queueEntry(tile('afterit0001', { title: 'After', longPress: menu() })));
    resolve(queueEntry(tile('spare000001', { title: 'Spare', longPress: menu() })));
    state(1);
    state(0);
    await wait(50);
    await page('#/watch?v=missing0001', 'WEB_PAGE_TYPE_WATCH');
    refuse();
    refuse();
    await wait(500);
    refuse();
    await wait(2300);
    const refused = win.document.querySelector('.foxtended-notification-container').textContent;
    t('queue: a video YouTube refuses is reported', /Could not play: Missing/.test(refused), refused);
    t('queue: the video behind it plays, once', count('afterit0001') === 1 && count('spare000001') === 0, played.join());

    await page('#/watch?v=afterit0001', 'WEB_PAGE_TYPE_WATCH');
    state(1, 'afterit0001');
    refuse();
    await wait(2300);
    t('queue: a refusal after the video plays moves nothing', count('spare000001') === 0, played.join());
    state(0);
    await wait(50);
    t('queue: the video behind a late refusal still plays, once', count('spare000001') === 1, played.join());

    // As short as a refusal can be: YouTube sends its answers without indents.
    resolve(queueEntry(tile('missing0002', { title: 'Gone too', longPress: menu() })));
    resolve(queueEntry(tile('afterit0002', { title: 'After it', longPress: menu() })));
    await page('#/watch?v=spare000001', 'WEB_PAGE_TYPE_WATCH');
    state(1, 'spare000001');
    state(0);
    await wait(50);
    await page('#/watch?v=missing0002', 'WEB_PAGE_TYPE_WATCH');
    const short = { responseContext: { visitorData: 'v'.repeat(80), maxAgeSeconds: 0 }, playabilityStatus: { status: 'ERROR', reason: 'Video unavailable' } };
    parse(short);
    await wait(2300);
    t('queue: a refusal of a few hundred characters is taken too', JSON.stringify(short).length < 250 &&
      count('missing0002') === 1 && count('afterit0002') === 1, JSON.stringify(short).length + ' ' + played.join());
  }

  // ---- Hide Recommended Videos Under the Player (NicholasBly/youtube-webos#207) ----
  {
    const next = (playlistId) => {
      const row = (title, items) => ({ shelfRenderer: { title: { runs: [{ text: title }] }, content: { horizontalListRenderer: { items } } } });
      const inList = (id) => { const t = tile(id); t.tileRenderer.onSelectCommand.watchEndpoint.playlistId = 'PLqueue'; return t; };
      return {
        responseContext: { _pad: pad },
        currentVideoEndpoint: { watchEndpoint: playlistId ? { videoId: 'playing0001', playlistId } : { videoId: 'playing0001' } },
        contents: {
          singleColumnWatchNextResults: {
            autoplay: { autoplay: { sets: [{ nextVideoRenderer: {} }] } },
            pivot: {
              sectionListRenderer: {
                contents: [row('Up next', [inList('queue000001'), inList('queue000002')]), row('Recommended', [tile('recommend01')]), row('From the channel', [lockup('channel0001')])],
                continuations: [{ nextContinuationData: { continuation: 'more' } }]
              }
            }
          }
        }
      };
    };
    const on = boot({ hideRecommendedVideos: true }, { bodyClass: 'WEB_PAGE_TYPE_WATCH' });
    const plain = on.parse(next(null)).contents.singleColumnWatchNextResults;
    t('recommended rows under the player are hidden', !plain.pivot, JSON.stringify(plain.pivot));
    t('autoplay stays', !!plain.autoplay);
    const fromList = on.parse(next('PLqueue')).contents.singleColumnWatchNextResults;
    const rows = fromList.pivot && fromList.pivot.sectionListRenderer.contents.map((r) => r.shelfRenderer.title.runs[0].text);
    t('the row of the playlist the video plays from stays', JSON.stringify(rows) === '["Up next"]', JSON.stringify(rows));
    t('and no more rows are loaded', fromList.pivot && !fromList.pivot.sectionListRenderer.continuations);
    const off = boot({}, { bodyClass: 'WEB_PAGE_TYPE_WATCH' });
    const kept = off.parse(next(null)).contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents.length;
    t('off: the rows stay', kept === 3, kept);
    const noAdBlock = boot({ hideRecommendedVideos: true, enableAdBlock: false }, { bodyClass: 'WEB_PAGE_TYPE_WATCH' });
    t('it needs Ad Blocking, like the other filters', !!noAdBlock.parse(next(null)).contents.singleColumnWatchNextResults.pivot);
  }

  // ---- Numbers in playlists ----
  {
    const b64 = (bytes) => Buffer.from(bytes, 'latin1').toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
    // The token of a playlist's next part as YouTube makes it: the place that part begins at, packed three times.
    const sized = (bytes) => String.fromCharCode(bytes.length) + bytes;
    const token = (next, id) => {
      const place = next < 128 ? String.fromCharCode(next) : String.fromCharCode(128 | (next & 127), next >> 7);
      const inner = '\x08\x01z' + sized('PT:' + b64('\x08' + place + '"' + sized('1234567890ABCDEF')).replace(/=/g, ''));
      return encodeURIComponent(b64('\xe2\xa9\x85\xb2\x02' + sized('\x12' + sized('VL' + id) + '\x1a' + sized(encodeURIComponent(b64(inner))))));
    };
    const list = (items, next, id = 'PLlong') => Object.assign({ contents: items, playlistId: id }, next && { continuations: [{ nextContinuationData: { continuation: typeof next === 'number' ? token(next, id) : next } }] });
    // The head of the page: the owner, the number of videos (in some languages behind a word), the views.
    const head = (count) => (count === undefined ? {} : { entityMetadataRenderer: { bylines: [{ lineRenderer: { items: [{ badge: {} }, { text: { runs: [{ text: '2000' }] } }, { text: { runs: count } }, { text: { runs: [{ text: '99 views' }] } }, { text: { simpleText: '99' } }].map((x) => ({ lineItemRenderer: x })) } }] } });
    const page = (items, next, id = 'PLlong', count = undefined) => ({
      responseContext: browse([], 'VL' + id).responseContext,
      contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: { twoColumnRenderer: { leftColumn: head(count), rightColumn: { playlistVideoListRenderer: list(items, next, id) } } } } } } }
    });
    const part = (items, next, id = 'PLlong') => ({ responseContext: browse([], 'VL' + id).responseContext, continuationContents: { playlistVideoListContinuation: list(items, next, id) } });
    const itemsIn = (r) => (r.contents ? r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.twoColumnRenderer.rightColumn.playlistVideoListRenderer : r.continuationContents.playlistVideoListContinuation).contents;
    const overlays = (i) => (i.tileRenderer ? i.tileRenderer.header.tileHeaderRenderer.thumbnailOverlays : i.lockupViewModel.contentImage.thumbnailViewModel.overlays);
    const number = (i) => (overlays(i) || []).map((o) => o.thumbnailOverlayBadgeViewModel).filter((o) => o && o.position === 'THUMBNAIL_OVERLAY_BADGE_POSITION_TOP_START')
      .map((o) => o.thumbnailBadges.map((b) => b.thumbnailBadgeViewModel.text).join('+')).join('+') || '-';
    const numbers = (items) => items.filter((i) => i && (i.tileRenderer || i.lockupViewModel)).map(number).join(' ');
    const three = (tag) => [1, 2, 3].map((i) => tile('list' + tag + i, { style: 'TILE_STYLE_YTLR_VERTICAL_LIST' }));
    const { win, errors, parse } = boot({ playlistNumbers: true });
    const seen = (answer) => numbers(itemsIn(parse(answer)));

    let got = [page(three('a'), 3), part(three('b'), 6), part(three('b'), 6), part(three('c').slice(1))].map(seen).join(' | ');
    t('Numbers in playlists: a playlist\'s first part starts at 1, a later one where its own token says, whenever it comes; the last one where the part before it said', got === '1 2 3 | 4 5 6 | 4 5 6 | 7 8', got);
    got = [page(three('f'), 3), part(three('g'), 6), part(three('h'), 9), part(three('g'), 6), part(three('i').slice(1))].map(seen).join(' | ');
    t('...also when an earlier part came once more before it', got === '1 2 3 | 4 5 6 | 7 8 9 | 4 5 6 | 10 11', got);
    const long = Array.from({ length: 1500 }, (_, i) => tile('long' + i));
    got = [page(long, 1500), part(three('d'), 1503), part(three('e'), undefined, 'PLother'), part(three('e'))].map(seen).map((x) => x.split(' ').slice(-3).join(' ')).join(' | ');
    t('...far down a long list too; the last part of another playlist, whose place nothing says, gets none', got === '1498 1499 1500 | 1501 1502 1503 | - - - | 1504 1505 1506', got);
    // YouTube leaves out removed and private videos, and does not say which: the next part's token is further on than the videos of this one.
    got = [page(three('p'), 5), part(three('q'), 8), part(three('r'), 12), part(three('s'), 15), part(three('q'), 8), part(three('r'), 12)].map(seen).join(' | ');
    t('...a part with videos missing gets none, the whole ones around it theirs, also when they come again', got === '- - - | 6 7 8 | - - - | 13 14 15 | 6 7 8 | - - -', got);
    // The last part, or the only one, by the number of videos on the page.
    const videos = (n) => [{ text: n }, { text: ' videos' }];
    got = [page(three('u'), 3, 'PLlong', videos('5')), part(three('v').slice(1)), page(three('u'), 3, 'PLlong', videos('6')), part(three('v').slice(1)), page(three('w'), undefined, 'PLlong', videos('3')),
      page(three('w'), undefined, 'PLlong', [{ text: 'videos: ' }, { text: '4' }])].map(seen).join(' | ');
    t('...the last part by the number of videos the page tells', got === '1 2 3 | 4 5 | 1 2 3 | - - | 1 2 3 | - - -', got);
    got = [page(long, 1500, 'PLlong', videos('1.503')), part(three('x')), page(long, 1500, 'PLlong', videos('1\u202f504')), part(three('x'))].map(seen).map((x) => x.split(' ').slice(-3).join(' ')).join(' | ');
    t('...in the ways a language writes it', got === '1498 1499 1500 | 1501 1502 1503 | 1498 1499 1500 | - - -', got);
    got = [page(three('f'), 'CAES'), part(three('g'), '4qmFsgJ%zz'), part(three('h'))].map(seen).join(' | ');
    t('...a token that does not say it: no numbers after the first part, rather than wrong ones', got === '1 2 3 | - - - | - - -', got);
    // The places of the last 50 playlists opened are kept.
    const others = (from, to) => { for (let i = from; i < to; i++) parse(page(three('o'), 3, 'PLother' + i)); };
    parse(page(three('l'), 3, 'PLfirst'));
    others(0, 49);
    got = seen(part(three('m').slice(1), undefined, 'PLfirst'));
    parse(page(three('l'), 3, 'PLfirst'));
    others(50, 100);
    got += ' | ' + seen(part(three('m').slice(1), undefined, 'PLfirst'));
    t('...of the last 50 playlists opened', got === '4 5 | - -', got);
    // A chart's videos have their place in their menu, whatever the part says.
    const charted = (id, index) => tile(id, { style: 'TILE_STYLE_YTLR_VERTICAL_LIST', longPress: { showMenuCommand: { menu: { menuRenderer: { items: [{ menuNavigationItemRenderer: { navigationEndpoint: { watchEndpoint: { videoId: id, index } } } }] } } } } });
    got = [page(three('k'), 3), part([charted('chart1_____', 40), tile('chart2_____'), charted('chart3_____', 42)], 6)].map(seen).join(' | ');
    t('...a place the video itself names counts first', got === '1 2 3 | 41 5 43', got);

    // What the tile says is as it came, and the number is not put on twice.
    const plain = itemsIn(boot({}).parse(page(three('i'), 3)));
    const once = parse(page(three('i'), 3));
    const metadata = (items) => JSON.stringify(items.map((i) => i.tileRenderer.metadata));
    got = numbers(plain) + ' ' + (metadata(itemsIn(once)) === metadata(plain)) + ' ' + JSON.stringify(overlays(itemsIn(once)[0])[0]) + ' ' + seen(once);
    t('...the title and the lines stay as they came, the length too; an answer read again keeps one number; off: none',
      got === '- - - true {"thumbnailOverlayTimeStatusRenderer":{"text":{"simpleText":"10:00"}}} 1 2 3', got);
    const bare = tile('bare_______', { duration: null });
    delete bare.tileRenderer.header.tileHeaderRenderer.thumbnailOverlays;
    got = seen(page([bare, lockup('lockup_____'), null, { continuationItemRenderer: {} }, tile('fifth______')], 5));
    t('...on a picture with nothing on it, and on a tile of the newer kind; what is no video is passed over', got === '1 2 5', got);

    // The row of the playlist under the player: each video names its place. YouTube leaves out what does not play here.
    const next = (id, items) => ({
      responseContext: { _pad: pad }, currentVideoEndpoint: { watchEndpoint: Object.assign({ videoId: 'v' }, id && { playlistId: id }) },
      contents: { singleColumnWatchNextResults: { pivot: { sectionListRenderer: { contents: [items, [tile('recommended')]].map((row) => ({ shelfRenderer: { content: { horizontalListRenderer: { items: row } } } })) } } } }
    });
    const inRow = (id, ...places) => places.map((index) => {
      const item = tile('inrow' + index);
      Object.assign(item.tileRenderer.onSelectCommand.watchEndpoint, { playlistId: id, index });
      return item;
    });
    const rows = (answer) => parse(answer).contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents.map((s) => numbers(s.shelfRenderer.content.horizontalListRenderer.items)).join(' | ');
    got = rows(next('PLmine', inRow('PLmine', 0, 1, 4))) + ' // ' + rows(next('RDmine', inRow('RDmine', 0, 1, 4))) + ' // ' + rows(next(null, inRow('PLmine', 0, 1, 4)));
    t('...in the row under the player by the place each video names, with its gaps; not in a recommended row, a Mix, or without a playlist', got === '1 2 5 | - // - - - | - // - - - | -', got);
    const more = next('PLmine', []);
    more.continuationContents = { horizontalListContinuation: { items: inRow('PLmine', 20, 22) } };
    got = numbers(parse(more).continuationContents.horizontalListContinuation.items);
    t('...and in what that row loads later', got === '21 23', got);
    got = numbers(itemsOf(parse(browse(inRow('PLmine', 3), 'FEwhat_to_watch'))));
    t('...a video on Home that opens in a playlist gets none', got === '-', got);
    const shown = boot({ playlistNumbers: true, enableAdBlock: false });
    got = numbers(itemsIn(shown.parse(page(three('j'), 3))));
    t('...with Ads shown too: it hides nothing', got === '1 2 3', got);
    t('Numbers in playlists: a class for the AI badge, which stands in the same corner', win.document.documentElement.classList.contains('foxtended-playlist-numbers') &&
      !boot({}).win.document.documentElement.classList.contains('foxtended-playlist-numbers'));
    t('Numbers in playlists: no page errors', errors.concat(shown.errors).length === 0, errors.concat(shown.errors).join(' | '));
  }

  // ---- Settings panel ----
  {
    const { win, config, errors } = boot({});
    const rows = settingRows(win);
    const has = (key) => rows.some((r) => r.key === key);
    const keywords = setting(win, 'blockedKeywords');
    const box = () => win.document.querySelector('.foxtended-text-input');
    keywords.open();
    t('the words to hide have a text box, with the focus in it', !!box() && win.document.activeElement === box());
    const typed = key(win, 65, box());
    t('typing in the text box is not blocked by the settings', !typed.defaultPrevented);
    box().value = 'ab';
    box().setSelectionRange(1, 1);
    const right = key(win, RIGHT, box());
    t('Right inside the text moves the cursor, not the focus', win.document.activeElement === box() && !right.defaultPrevented);
    box().value = '  Spoiler  ';
    key(win, ENTER, box());
    box().value = 'spoiler';
    key(win, ENTER, box());
    await wait(300);
    t('OK in the text box adds the entry once', JSON.stringify(config().blockedKeywords) === '["Spoiler"]', JSON.stringify(config().blockedKeywords));
    t('...and the row counts it', keywords.value === '1 word', keywords.value);
    keywords.open().find((line) => line.textContent === 'Spoiler').click();
    // Looked at before anything else draws the settings again.
    t('the focus stays in the settings after a removal', win.document.querySelector('.foxtended-ui-container').contains(win.document.activeElement));
    await wait(300);
    t('OK on the entry takes it out', JSON.stringify(config().blockedKeywords) === '[]');

    const ads = setting(win, 'enableAdBlock').set(false);
    t('the feed filters wait for Ads while those are shown', keywords.dead && setting(win, 'blockedChannels').dead);
    ads.set(true);
    t('and come back with it', !keywords.dead);

    t('rows for the original language, the jump, the start page, the long-press menu, DeArrow and the videos under the player',
      ['forceOriginalAudio', 'seekStep', 'startPage', 'extendLongPressMenu', 'enableDeArrow', 'hideRecommendedVideos'].every(has));
    t('no jsdomError (settings)', errors.length === 0, errors[0]);
  }

  // ---- Left/Right seek step ----
  {
    const { win } = boot({ seekStep: '10' }, { bodyClass: 'WEB_PAGE_TYPE_WATCH', html: '<video></video><yt-focus-container idomkey="controls"></yt-focus-container>' });
    await wait(10);
    const video = win.document.querySelector('video');
    let time = 100;
    Object.defineProperty(video, 'duration', { get: () => 600, configurable: true });
    Object.defineProperty(video, 'currentTime', { get: () => time, set: (v) => { time = v; }, configurable: true });
    const down = key(win, RIGHT, win.document.body);
    key(win, RIGHT, win.document.body);
    await wait(260);
    t('Right with the controls hidden seeks by the step, presses add up', time === 120 && down.defaultPrevented, 'time ' + time);
    win.document.querySelector('yt-focus-container').classList.add('zylon-focus');
    key(win, RIGHT, win.document.body);
    await wait(260);
    t('with the controls shown Right is left to YouTube', time === 120, 'time ' + time);

    const unknown = boot({ seekStep: '10' }, { bodyClass: 'WEB_PAGE_TYPE_WATCH', html: '<video></video>' });
    const u = key(unknown.win, RIGHT, unknown.win.document.body);
    t('without the controls in the page Right is left to YouTube', !u.defaultPrevented);

    const off = boot({ seekStep: '0' }, { bodyClass: 'WEB_PAGE_TYPE_WATCH', html: '<video></video><yt-focus-container idomkey="controls"></yt-focus-container>' });
    const e = key(off.win, RIGHT, off.win.document.body);
    t('seek step off: Right is left to YouTube', !e.defaultPrevented);
  }

  // ---- Open Long-Press Menu shortcut ----
  {
    const resolved = [];
    let refuse = false;
    const yttv = () => ({
      resolver: Object.assign(function Resolver() { }, {
        instance: {
          resolveCommand: (cmd) => {
            if (refuse) throw new Error('refused');
            resolved.push(cmd);
            return 'original';
          }
        }
      })
    });
    const html = '<ytlr-tile-renderer id="tile"><div id="inner" tabindex="0"></div></ytlr-tile-renderer>' +
      '<yt-lockup-view-model id="lockup"></yt-lockup-view-model>' +
      '<ytlr-playlist-panel-video-wrapper-renderer id="row"></ytlr-playlist-panel-video-wrapper-renderer>' +
      '<ytlr-tile-renderer id="bare"><div id="bareInner" tabindex="0"></div></ytlr-tile-renderer>' +
      '<div id="elsewhere" tabindex="0"></div>';
    // Two keys in turn: the same one twice so soon would count as one press.
    const { win, parse } = boot({ extendLongPressMenu: true, shortcut_key_2: 'long_press_menu', shortcut_key_3: 'long_press_menu' }, { yttv, html });
    await wait(50);
    const doc = win.document;
    const menu = () => ({ showMenuCommand: { menu: { menuRenderer: { items: [{ menuServiceItemRenderer: { text: { runs: [{ text: 'Save' }] } } }] } } } });
    const [tileItem, lockItem, rowItem] = itemsOf(parse(browse([
      tile('tilefocus01', { longPress: menu() }),
      lockup('lockmarked1', { longPress: { innertubeCommand: menu() } }),
      lockup('rowlockup01', { longPress: { innertubeCommand: menu() } })
    ])));
    const setData = (id, data) => { doc.getElementById(id).__instance = { props: { data } }; };
    setData('tile', tileItem.tileRenderer);
    setData('lockup', lockItem.lockupViewModel);
    setData('row', { primaryRenderer: rowItem });
    setData('bare', tile('nolongpress').tileRenderer);
    const texts = (cmd) => (cmd && cmd.showMenuCommand ? cmd.showMenuCommand.menu.menuRenderer.items : [])
      .map((i) => i.menuServiceItemRenderer.text.runs[0].text).join('|');
    const toasts = () => { const c = doc.querySelector('.foxtended-notification-container'); return c ? c.textContent : ''; };
    let press = 0;
    const pressKey = async () => { key(win, press++ % 2 ? 51 : 50); await wait(0); };

    doc.getElementById('inner').focus();
    await pressKey();
    t('long-press key: the focused tile\'s menu is opened, with our entries',
      resolved.length === 1 && resolved[0] === tileItem.tileRenderer.onLongPressCommand &&
      texts(resolved[0]) === 'Save|Add to queue|Block channel: Some Channel', texts(resolved[0]));

    doc.getElementById('elsewhere').focus();
    doc.getElementById('lockup').className = 'zylon-focus';
    await pressKey();
    t('long-press key: a lockup YouTube marks focused opens its menu, out of its wrapper',
      resolved.length === 2 && resolved[1] === lockItem.lockupViewModel.rendererContext.commandContext.onLongPress.innertubeCommand,
      JSON.stringify(resolved[1]));
    doc.getElementById('lockup').className = '';

    doc.getElementById('row').className = 'zylon-focus';
    await pressKey();
    t('long-press key: a playlist row opens the menu of the video it holds',
      resolved.length === 3 && resolved[2] === rowItem.lockupViewModel.rendererContext.commandContext.onLongPress.innertubeCommand,
      JSON.stringify(resolved[2]));
    doc.getElementById('row').className = '';

    await pressKey();
    t('long-press key: with no tile focused nothing is opened, and that is told',
      resolved.length === 3 && /No video tile focused/.test(toasts()), toasts());

    doc.getElementById('bareInner').focus();
    await pressKey();
    t('long-press key: a tile without a long-press menu opens nothing, and that is told',
      resolved.length === 3 && /This tile has no long-press menu/.test(toasts()), toasts());

    doc.getElementById('inner').focus();
    refuse = true;
    await pressKey();
    refuse = false;
    t('long-press key: a menu YouTube refuses is reported',
      resolved.length === 3 && /Could not open the menu/.test(toasts()), toasts());

    win.location.hash = '#/watch?v=current0001';
    doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    await wait(50);
    await pressKey();
    t('long-press key: works on the watch page too',
      resolved.length === 4 && resolved[3] === tileItem.tileRenderer.onLongPressCommand, String(resolved.length));
  }

  // ---- Language setting (lang-settings-fix.ts) ----
  {
    const resolved = [];
    const yttv = () => ({ resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand: (cmd) => { resolved.push(cmd); return 'original'; } } }) });
    const { win } = boot({}, { yttv });
    await wait(50);
    const resolve = win._yttv.resolver.instance.resolveCommand;
    const setLang = (extra) => ({ setClientSettingEndpoint: { settingDatas: [Object.assign({ clientSettingEnum: { item: 'I18N_LANGUAGE' } }, extra)] } });
    const missing = setLang({});
    const r1 = resolve(missing);
    t('a language setting with no language goes to YouTube untouched',
      r1 === 'original' && win.document.cookie.indexOf('hl=') === -1 && resolved.length === 1 && resolved[0] === missing,
      r1 + ' / ' + win.document.cookie + ' / ' + JSON.stringify(resolved));
    const notText = setLang({ stringValue: 42 });
    resolve(notText);
    t('a language that is not text goes to YouTube untouched too',
      win.document.cookie.indexOf('hl=') === -1 && resolved.length === 2 && resolved[1] === notText, win.document.cookie);
    resolved.length = 0;
    resolve(setLang({ stringValue: 'hu' }));
    t('a language setting reloads the page',
      resolved.length === 1 && JSON.stringify(resolved[0]) === '{"signalAction":{"signal":"RELOAD_PAGE"}}', JSON.stringify(resolved));
    t('a language setting stores hl in the PREF cookie', /PREF=[^;]*hl=hu/.test(win.document.cookie), win.document.cookie);
  }

  // ---- Start Page ----
  {
    const start = (opts) => {
      const b = boot({ startPage: 'subscriptions' }, Object.assign({ bodyClass: '' }, opts));
      b.win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
      return b;
    };
    let b = start({ url: 'https://www.youtube.com/tv#/?env_forceFullAnimation=1' });
    await wait(20);
    t('Start Page opens Subscriptions on a plain start', b.win.location.hash === '#/browse?c=FEsubscriptions', b.win.location.hash);
    b = start({ url: 'https://www.youtube.com/tv#/?env_forceFullAnimation=1&v=abcdefghijk' });
    await wait(20);
    t('Start Page leaves a launch into a video alone', b.win.location.hash.indexOf('v=abcdefghijk') !== -1, b.win.location.hash);
    // As handleLaunch builds the address: the query before the hash.
    b = start({ url: 'https://www.youtube.com/tv?env_forceFullAnimation=1&env_enableWebSpeech=1&env_enableVoice=1#/' });
    await wait(20);
    t('Start Page opens Subscriptions on a plain start (query before the hash)', b.win.location.hash === '#/browse?c=FEsubscriptions', b.win.location.hash);
    b = start({ url: 'https://www.youtube.com/tv?env_forceFullAnimation=1&v=abcdefghijk#/' });
    await wait(20);
    t('Start Page leaves a launch into a video alone (query before the hash)', b.win.location.hash === '#/', b.win.location.hash);
    b = start({ url: 'https://www.youtube.com/tv?env_forceFullAnimation=1&inApp=true&vs=9&launch=voice&vq=cats#/' });
    await wait(20);
    t('Start Page leaves a voice search alone (query before the hash)', b.win.location.hash === '#/', b.win.location.hash);
    // Each parameter on its own, the cast ones with and without a value.
    for (const param of ['c=FEtopics', 'list=PL1', 'vq=cats', 'va=play', 'launch=voice', 'inApp=true', 'search_query=cats',
      'pairingCode=1', 'dialLaunch=1', 'cc2=1', 'dialLaunch', 'pairingCode', 'cc2']) {
      b = start({ url: `https://www.youtube.com/tv?env_forceFullAnimation=1&${param}#/` });
      await wait(20);
      t(`Start Page leaves a launch with ${param} alone`, b.win.location.hash === '#/', b.win.location.hash);
    }
    // A name-only one with another parameter after it.
    for (const param of ['dialLaunch', 'pairingCode', 'cc2']) {
      b = start({ url: `https://www.youtube.com/tv?env_forceFullAnimation=1&${param}&vs=9#/` });
      await wait(20);
      t(`Start Page leaves a launch with ${param}, then another parameter, alone`, b.win.location.hash === '#/', b.win.location.hash);
    }
    // A parameter that only starts like one of them is no launch target.
    b = start({ url: 'https://www.youtube.com/tv?env_forceFullAnimation=1&vs=9&cc2x=1#/' });
    await wait(20);
    t('Start Page: a look-alike parameter is a plain start', b.win.location.hash === '#/browse?c=FEsubscriptions', b.win.location.hash);
    b = start({ url: 'https://www.youtube.com/tv#/', launchParams: '{"contentTarget":"v=abcdefghijk"}' });
    await wait(20);
    t('Start Page leaves a launch with a target alone', b.win.location.hash === '#/', b.win.location.hash);
    b = boot({ startPage: 'home' }, { url: 'https://www.youtube.com/tv#/' });
    await wait(20);
    t('Start Page Home changes nothing', b.win.location.hash === '#/', b.win.location.hash);
    // Any page of the left menu, as the menu had them last time.
    const entries = (...ids) => ({ 'foxtended-sidebar-entries': JSON.stringify(ids.map((id) => ({ id, title: id }))) });
    const LEARNT = entries('search', 'FEshorts', 'FEsubscriptions', 'FEtopics_music', 'FEtopics_gaming');
    for (const [picked, stored, opened, what] of [
      ['library', undefined, '#/browse?c=FEmy_youtube', 'the Library'],
      ['history', undefined, '#/browse?c=FEhistory', 'the History'],
      ['subscriptions', undefined, '#/browse?c=FEsubscriptions', 'Subscriptions, no menu known'],
      ['FEtopics_gaming', LEARNT, '#/browse?c=FEtopics_gaming', 'an entry of the menu'],
      ['FEtopics_gaming', entries('search', 'FEsubscriptions', 'FEtopics_music'), '#/', 'nothing where the menu has lost the entry'],
      ['FEtopics_gaming', undefined, '#/', 'nothing where no menu is known'],
      ['FEtopics_gaming', { 'foxtended-sidebar-entries': '{oops' }, '#/', 'nothing where the known menu cannot be read'],
      ['search', LEARNT, '#/', 'nothing for the search, which has no page'],
      ['FEshorts', LEARNT, '#/', 'nothing for Shorts, which open a player'],
      ['constructor', LEARNT, '#/', 'nothing for a value that is no page'],
      [{ id: 'FEtopics_gaming' }, LEARNT, '#/', 'nothing for a value that is no text']
    ]) {
      b = boot({ startPage: picked }, { url: 'https://www.youtube.com/tv#/', storage: stored });
      await wait(20);
      t(`Start Page ${JSON.stringify(picked)} opens ${what}`, b.win.location.hash === opened, b.win.location.hash);
    }
    b = boot({ startPage: 'FEtopics_gaming' }, { url: 'https://www.youtube.com/tv?v=abcdefghijk#/', storage: LEARNT });
    await wait(20);
    t('Start Page leaves a launch into a video alone with an entry of the menu too', b.win.location.hash === '#/', b.win.location.hash);
    // The viewer moves before Home is up, then comes back to it: that is no plain start any more.
    b = boot({ startPage: 'subscriptions' }, { bodyClass: 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR', url: 'https://www.youtube.com/tv#/?env_forceFullAnimation=1' });
    await wait(20);
    t('Start Page waits while Home is not up yet', b.win.location.hash === '#/?env_forceFullAnimation=1', b.win.location.hash);
    b.win.location.hash = '#/search';
    await wait(20);
    b.win.location.hash = '#/';
    await wait(20);
    b.win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(20);
    t('Start Page leaves a viewer who went somewhere before Home was up where they are',
      b.win.location.hash === '#/', b.win.location.hash);
  }
});
