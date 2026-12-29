/**
 * The JSON.parse filtering hook, in the bundle: ad, Shorts and shelf-title
 * removal, endcard and attestation stripping, trackingParams blanking, emoji
 * wrapping, and the guards that must not fire.
 *
 *   node bench/adblock-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, flavorFromArgs, bootPage, wait } = require('./harness.cjs');

const legacy = !flavorFromArgs().modern;

// The page's own JSON.stringify, from before the bundle hooks it.
let nativeStringify;
// The first home screen, parsed before the userScript came (early-browse.js).
let earlyBrowse;
const { win } = bootPage({
  config: {
    enableAdBlock: true, enableTrackingBlock: true, removeGlobalShorts: true,
    removeTopLiveGames: true, removeMostRelevant: true,
    hideEndcards: true, enableLegacyEmojiFix: true, enableSponsorBlock: false,
    enableReturnYouTubeDislike: false, thumbnailQuality: 'off'
  },
  setup(win) {
    nativeStringify = win.JSON.stringify;
    earlyBrowse = {
      response: win.JSON.parse(nativeStringify({
        responseContext: { visitorData: 'x' },
        contents: {
          tvBrowseRenderer: {
            content: {
              tvSurfaceContentRenderer: {
                content: {
                  sectionListRenderer: {
                    contents: [
                      {
                        shelfRenderer: {
                          title: { runs: [{ text: 'Keep me' }] }, content: {
                            horizontalListRenderer: {
                              items: [
                                { adSlotRenderer: {} },
                                { tileRenderer: { style: 'TILE_STYLE_YTLR_DEFAULT', metadata: { title: { simpleText: 'Fun \u{1F600}' } } } },
                                { tileRenderer: { style: 'TILE_STYLE_YTLR_SHORTS' } }
                              ]
                            }
                          }
                        }
                      },
                      { shelfRenderer: { tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS' } },
                      { tvMastheadRenderer: {} }
                    ]
                  }
                }
              }
            }
          }
        }
      }))
    };
    win.pendingEarlyBrowse = win.Promise.resolve(earlyBrowse);
  }
});

const { t, run } = createReporter();

run(async () => {
  await wait(400);
  const P = win.JSON.parse;
  const pad = 'z'.repeat(600); // keep every payload over the 200-byte gate

  // --- The early home screen, parsed before the hook ---
  {
    const secs = earlyBrowse.response.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents;
    t('early browse: Shorts shelf and masthead removed', secs.length === 1, 'got ' + secs.length + ' sections');
    const tiles = secs[0]?.shelfRenderer?.content?.horizontalListRenderer?.items || [];
    t('early browse: ad and Shorts tile removed from the first shelf', tiles.length === 1 && !!tiles[0].tileRenderer,
      nativeStringify(tiles));
    t(legacy ? 'early browse: the emoji of a title wrapped for webOS 3 and 4' : 'early browse, webOS 23: the emoji of a title left as it is',
      nativeStringify(tiles[0].tileRenderer.metadata.title) ===
        nativeStringify(legacy ? { runs: [{ text: 'Fun ' }, { text: '\u200B\u{1F600}\u200C' }] } : { simpleText: 'Fun \u{1F600}' }), nativeStringify(tiles));
  }

  // --- HOME_BROWSE: ads, Shorts shelves, titled shelves ---
  const browse = {
    responseContext: { visitorData: 'x', _pad: pad },
    contents: {
      tvBrowseRenderer: {
        content: {
          tvSurfaceContentRenderer: {
            content: {
              sectionListRenderer: {
                contents: [
                  {
                    shelfRenderer: {
                      title: { runs: [{ text: 'Keep me' }] }, content: {
                        horizontalListRenderer: {
                          items: [
                            { tileRenderer: { style: 'TILE_STYLE_YTLR_DEFAULT', trackingParams: 'tp-tile' } },
                            { tileRenderer: { style: 'TILE_STYLE_YTLR_SHORTS' } },
                            { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_SHORT' } },
                            { adSlotRenderer: {} }
                          ]
                        }
                      }
                    }
                  },
                  { shelfRenderer: { title: { runs: [{ text: 'Shorts' }] } } },
                  { shelfRenderer: { tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS' } },
                  { shelfRenderer: { title: { runs: [{ text: 'Top live games' }] } } },
                  { shelfRenderer: { title: { runs: [{ text: 'Most relevant' }] } } },
                  // Hungarian, in the header shape the TV sends.
                  { shelfRenderer: { headerRenderer: { shelfHeaderRenderer: { avatarLockup: { avatarLockupRenderer: { title: { runs: [{ text: 'Legrelevánsabb' }] } } } } } } },
                  { shelfRenderer: { headerRenderer: { shelfHeaderRenderer: { avatarLockup: { avatarLockupRenderer: { title: { runs: [{ text: 'Népszerű élő játékok' }] } } } } } } },
                  { adSlotRenderer: {} },
                  { tvMastheadRenderer: {} }
                ]
              }
            }
          }
        }
      }
    },
    trackingParams: 'tp-root'
  };
  const b = P(nativeStringify(browse));
  const secs = b.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents;
  t('browse: only the keepable shelf survives', secs.length === 1, 'got ' + secs.length + ' sections');
  t('browse: shelf title preserved', secs[0]?.shelfRenderer?.title?.runs?.[0]?.text === 'Keep me');
  const inner = secs[0]?.shelfRenderer?.content?.horizontalListRenderer?.items || [];
  t('browse: nested ad, shorts tile and shorts lockup removed', inner.length === 1, 'got ' + inner.length + ' tiles');
  t('browse: trackingParams blanked at root', b.trackingParams === '');
  t('browse: trackingParams blanked nested', inner[0]?.tileRenderer?.trackingParams === '');

  // --- Subscriptions channel tabs: placeholders keep the trackingParams a
  // later continuation is matched by, the rest are blanked ---
  {
    const placeholder = (n) => ({
      tabRenderer: {
        title: 'Channel ' + n,
        content: {
          tvSurfaceContentRenderer: {
            continuation: { reloadContinuationData: { continuation: 'cont-' + n, clickTrackingParams: 'ctp-' + n } },
            trackingParams: 'tp-tab-' + n
          }
        },
        trackingParams: 'tp-tabrenderer-' + n
      }
    });
    const page = P(nativeStringify({
      responseContext: { _pad: pad },
      contents: {
        tvBrowseRenderer: {
          content: {
            tvSurfaceContentRenderer: {
              content: {
                tvSecondaryNavRenderer: {
                  sections: [{
                    tvSecondaryNavSectionRenderer: {
                      tabs: [placeholder(1), placeholder(2)]
                    }
                  }]
                }
              },
              trackingParams: 'tp-page'
            }
          }
        }
      },
      trackingParams: 'tp-root'
    }));
    const tabs = page.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content
      .tvSecondaryNavRenderer.sections[0].tvSecondaryNavSectionRenderer.tabs;
    t('tab placeholders: own trackingParams kept',
      tabs[0].tabRenderer.content.tvSurfaceContentRenderer.trackingParams === 'tp-tab-1' &&
      tabs[1].tabRenderer.content.tvSurfaceContentRenderer.trackingParams === 'tp-tab-2');
    t('tab placeholders: clickTrackingParams untouched',
      tabs[0].tabRenderer.content.tvSurfaceContentRenderer.continuation.reloadContinuationData.clickTrackingParams === 'ctp-1');
    t('tab placeholders: tabRenderer and root trackingParams blanked',
      tabs[0].tabRenderer.trackingParams === '' && page.trackingParams === '');

    const fill = P(nativeStringify({
      responseContext: { _pad: pad },
      continuationContents: {
        tvSurfaceContentContinuation: {
          content: {
            sectionListRenderer: {
              contents: [{
                shelfRenderer: {
                  content: {
                    horizontalListRenderer: {
                      items: [
                        { tileRenderer: { style: 'TILE_STYLE_YTLR_DEFAULT', title: 'say "trackingParams" {', trackingParams: 'tp-tile' } }
                      ]
                    }
                  }
                }
              }]
            }
          },
          trackingParams: 'tp-tab-2'
        }
      },
      trackingParams: 'tp-root'
    }));
    const cont = fill.continuationContents.tvSurfaceContentContinuation;
    const tile = cont.content.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items[0].tileRenderer;
    t('tab continuation: own trackingParams kept, past its content', cont.trackingParams === 'tp-tab-2');
    t('tab continuation: tile trackingParams blanked', tile.trackingParams === '');
    t('tab continuation: a string holding the key and a brace is left alone', tile.title === 'say "trackingParams" {');
    t('tab continuation: root trackingParams blanked', fill.trackingParams === '');

    const answer = (contents) => nativeStringify({ responseContext: { _pad: pad }, continuationContents: contents });
    const read = (contents) => P(answer(contents)).continuationContents;
    // An object with a key to blank and `n` texts, each with a bracket in it.
    const held = (n) => {
      const out = { trackingParams: 'tp-held' };
      for (let i = 0; i < n; i++) out['text' + i] = 'a {';
      return out;
    };
    const RX = win.RegExp.prototype;
    const exec = RX.exec;
    const search = (n) => {
      let steps = 0;
      RX.exec = function (text) {
        steps++;
        return exec.call(this, text);
      };
      const tab = read({ tvSurfaceContentContinuation: { content: [held(n)], trackingParams: 'tp-own' } }).tvSurfaceContentContinuation;
      RX.exec = exec;
      return { kept: tab.trackingParams + tab.content[0].trackingParams, steps };
    };
    const few = search(2);
    const many = search(40);
    t('tab continuation: the search for its key does not meet the texts in it one by one',
      few.kept === 'tp-own' && many.kept === 'tp-own' && few.steps > 0 && many.steps === few.steps, nativeStringify([few, many]));

    const odd = read({ tvSurfaceContentContinuation: { 'a "trackingParams': 'tp-odd', content: [], trackingParams: 'tp-own' } }).tvSurfaceContentContinuation;
    t('tab continuation: a key that only ends in the name is not its own', odd.trackingParams === 'tp-own' && odd['a "trackingParams'] === '', nativeStringify(odd));
    const without = read({ tvSurfaceContentContinuation: { content: [] }, next: { trackingParams: 'tp-next' } });
    t('tab continuation: without a key of its own, the next one after it is blanked', without.next.trackingParams === '', nativeStringify(without));

    // The key is the 64th token of the first and the 65th of the second.
    const small = (content) => read({ x: { tvSurfaceContentRenderer: { content, trackingParams: 'tp-own' } } }).x.tvSurfaceContentRenderer;
    const placeholders = [small([held(28)]), small([held(28), 'x'])];
    t('tab placeholders: every token counts, the page itself is none',
      placeholders.map((one) => one.trackingParams + '/' + one.content[0].trackingParams).join() === 'tp-own/,/', nativeStringify(placeholders));

    const whole = answer({ tvSurfaceContentContinuation: { content: [held(2), 'say \\"'], trackingParams: 'tp-own' } });
    const errors = [];
    for (let end = whole.indexOf('"content"'); end < whole.length; end++) {
      try {
        P(whole.slice(0, end));
        errors.push('none at ' + end);
      } catch (e) {
        if (e.name !== 'SyntaxError') errors.push(e.name + ' at ' + end);
      }
    }
    t('tab continuation: cut short anywhere, it is refused as without us', P(whole).continuationContents.tvSurfaceContentContinuation.trackingParams === 'tp-own' && errors.length === 0, errors.slice(0, 3).join());
  }

  // --- PLAYER: ads, endcards, attestation, QR overlay ---
  const player = {
    responseContext: { visitorData: 'x', _pad: pad },
    streamingData: { formats: [{ itag: 18 }] },
    adPlacements: [{ a: 1 }, { b: 2 }],
    playerAds: [{ c: 3 }],
    adSlots: [{ d: 4 }],
    attestation: { challenge: 'x' },
    adBreakHeartbeatParams: 'x',
    endscreen: { endscreenRenderer: {} },
    playerOverlays: { playerOverlayRenderer: { timelyActionRenderers: [{ qr: 1 }] } },
    videoDetails: { videoId: 'abc', title: 'Hello \uD83D\uDE00 world' },
    trackingParams: 'tp'
  };
  const p = P(nativeStringify(player));
  t('player: adPlacements cleared', p.adPlacements.length === 0);
  t('player: playerAds cleared', p.playerAds.length === 0);
  t('player: adSlots cleared', p.adSlots.length === 0);
  t('player: attestation removed', p.attestation === undefined);
  t('player: adBreakHeartbeatParams removed', p.adBreakHeartbeatParams === undefined);
  t('player: endscreen removed', p.endscreen === undefined);
  t('player: QR timelyActionRenderers removed', p.playerOverlays.playerOverlayRenderer.timelyActionRenderers === undefined);
  t('player: streamingData untouched', p.streamingData.formats[0].itag === 18);
  if (legacy) {
    // A bare string field: the emoji walker rewrites only simpleText,
    // sectionString, content and runs[].text.
    t('player: bare string fields left alone', p.videoDetails.title === 'Hello \uD83D\uDE00 world');

    // A runs[] title in a shelf gets the sentinels emoji-font.js looks for.
    const emojiShelf = {
      shelfRenderer: {
        title: { runs: [{ text: 'Music \uD83D\uDE00 mix' }] },
        content: {
          horizontalListRenderer: {
            items: [
              {
                tileRenderer: {
                  tileMetadata: {
                    tileMetadataRenderer: {
                      title: { simpleText: 'Song \uD83C\uDFB5 one' }
                    }
                  }
                }
              }
            ]
          }
        }
      }
    };
    const emojiBrowse = { responseContext: { _pad: pad } };
    emojiBrowse.contents = {
      tvBrowseRenderer: {
        content: {
          tvSurfaceContentRenderer: {
            content: { sectionListRenderer: { contents: [emojiShelf] } }
          }
        }
      }
    };
    const eb = P(nativeStringify(emojiBrowse));
    const shelf = eb.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents[0].shelfRenderer;
    const runsText = (shelf.title.runs || []).map((r) => r.text).join('');
    t('emoji: runs[].text sentinel-wrapped', /\u200B\uD83D\uDE00\u200C/.test(runsText), JSON.stringify(runsText));
    const tileTitle = shelf.content.horizontalListRenderer.items[0].tileRenderer.tileMetadata.tileMetadataRenderer.title;
    const tileText = tileTitle.runs ? tileTitle.runs.map((r) => r.text).join('') : tileTitle.simpleText;
    t('emoji: simpleText split into wrapped runs', /\u200B\uD83C\uDFB5\u200C/.test(tileText), JSON.stringify(tileText));
  }

  // --- CONTINUATION grid ---
  const cont = {
    responseContext: { _pad: pad },
    continuationContents: {
      gridContinuation: {
        items: [
          { tileRenderer: { style: 'TILE_STYLE_YTLR_DEFAULT' } },
          { tileRenderer: { style: 'TILE_STYLE_YTLR_SHORTS' } },
          { adSlotRenderer: {} },
          { tileRenderer: { onSelectCommand: { reelWatchEndpoint: {} } } }
        ]
      }
    }
  };
  const c = P(nativeStringify(cont));
  t('continuation: shorts + ads filtered from grid',
    c.continuationContents.gridContinuation.items.length === 1,
    'got ' + c.continuationContents.gridContinuation.items.length);

  // --- ACTION: appended continuation items ---
  const action = {
    responseContext: { _pad: pad },
    onResponseReceivedActions: [{
      appendContinuationItemsAction: {
        continuationItems: [
          { tileRenderer: { style: 'TILE_STYLE_YTLR_DEFAULT' } }, { adSlotRenderer: {} }
        ]
      }
    }]
  };
  const a = P(nativeStringify(action));
  t('action: ads filtered from appended items',
    a.onResponseReceivedActions[0].appendContinuationItemsAction.continuationItems.length === 1);

  // --- Guards that must NOT fire ---
  t('guard: small payload passes through untouched',
    P('{"adPlacements":[{"a":1}],"responseContext":{}}').adPlacements.length === 1);
  t('guard: botguardData payload untouched',
    P(nativeStringify({ responseContext: { _pad: pad }, botguardData: { p: 1 }, adPlacements: [{ a: 1 }] })).adPlacements.length === 1);
  t('guard: unrelated large JSON untouched',
    P(nativeStringify({ someOtherApi: true, adPlacements: [{ a: 1 }], _pad: pad })).adPlacements.length === 1);
  t('guard: arrays parse cleanly', Array.isArray(P(nativeStringify([1, 2, 3, pad]))));
  t('guard: primitives still parse', P('5') === 5 && P('"s"') === 's' && P('null') === null);
  t('guard: reviver still honoured',
    P('{"a":1,"b":2}', (k, v) => (typeof v === 'number' ? v * 2 : v)).a === 2);

  if (legacy) {
    // The emoji rewrite run over its own output changes nothing.
    const mk = () => {
      const sh = {
        shelfRenderer: {
          title: { runs: [{ text: 'Music \uD83D\uDE00 mix' }] },
          content: {
            horizontalListRenderer: {
              items: [
                {
                  tileRenderer: {
                    tileMetadata: {
                      tileMetadataRenderer: {
                        title: { simpleText: 'Song \uD83C\uDFB5 one' }
                      }
                    }
                  }
                }
              ]
            }
          }
        }
      };
      const o = { responseContext: { _pad: pad } };
      o.contents = {
        tvBrowseRenderer: {
          content: {
            tvSurfaceContentRenderer: {
              content: { sectionListRenderer: { contents: [sh] } }
            }
          }
        }
      };
      return o;
    };
    const once = P(nativeStringify(mk()));
    const twice = P(nativeStringify(once));
    const thrice = P(nativeStringify(twice));
    t('emoji rewrite is idempotent (2nd pass)', nativeStringify(once) === nativeStringify(twice),
      nativeStringify(twice).slice(0, 200));
    t('emoji rewrite is idempotent (3rd pass)', nativeStringify(twice) === nativeStringify(thrice));

    // Sentinels in a title are stripped, so they cannot fake a wrapped region.
    const forged = {
      responseContext: { _pad: pad },
      contents: {
        tvBrowseRenderer: {
          content: {
            tvSurfaceContentRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    { shelfRenderer: { title: { runs: [{ text: '\u200Bnot-an-emoji\u200C plain' }] } } }
                  ]
                }
              }
            }
          }
        }
      }
    };
    const f = P(nativeStringify(forged));
    const ftxt = f.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents[0]
      .shelfRenderer.title.runs.map((r) => r.text).join('');
    t('forged sentinels stripped, not honoured', ftxt === 'not-an-emoji plain', JSON.stringify(ftxt));
  }

  // A browse page whose content is a bare grid (History) is filtered too.
  {
    const grid = P(nativeStringify({
      responseContext: { _pad: pad },
      contents: {
        tvBrowseRenderer: {
          content: {
            tvSurfaceContentRenderer: {
              content: {
                gridRenderer: {
                  items: [
                    { tileRenderer: { style: 'TILE_STYLE_YTLR_DEFAULT' } },
                    { tileRenderer: { style: 'TILE_STYLE_YTLR_SHORTS' } },
                    { adSlotRenderer: {} }
                  ]
                }
              }
            }
          }
        }
      }
    })).contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.gridRenderer.items;
    t('browse grid: ad and Shorts tile removed', grid.length === 1, 'got ' + grid.length + ' items');
  }

  // The Library: a bare grid in each tab, the later tabs in a continuation.
  {
    const surface = () => ({
      content: {
        gridRenderer: {
          items: [
            { tileRenderer: { style: 'TILE_STYLE_YTLR_DEFAULT', contentId: 'stays' } },
            { tileRenderer: { style: 'TILE_STYLE_YTLR_SHORTS', contentId: 'short' } },
            { adSlotRenderer: {} }
          ]
        }
      }
    });
    const left = (from) => from.content.gridRenderer.items.map((item) => item.tileRenderer?.contentId).join();
    const tabs = P(nativeStringify({
      responseContext: { _pad: pad },
      contents: {
        tvBrowseRenderer: {
          content: {
            tvSecondaryNavRenderer: {
              sections: [{
                tvSecondaryNavSectionRenderer: {
                  tabs: [{ tabRenderer: { content: { tvSurfaceContentRenderer: surface() } } }]
                }
              }]
            }
          }
        }
      }
    })).contents.tvBrowseRenderer.content.tvSecondaryNavRenderer.sections[0].tvSecondaryNavSectionRenderer.tabs;
    t('grid in a tab: ad and Shorts tile removed', left(tabs[0].tabRenderer.content.tvSurfaceContentRenderer) === 'stays',
      left(tabs[0].tabRenderer.content.tvSurfaceContentRenderer));
    const later = P(nativeStringify({
      responseContext: { _pad: pad },
      continuationContents: { tvSurfaceContentContinuation: surface() }
    })).continuationContents.tvSurfaceContentContinuation;
    t('grid in a tab opened later: ad and Shorts tile removed', left(later) === 'stays', left(later));
  }
});
