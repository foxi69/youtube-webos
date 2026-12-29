/**
 * Search: Upload Date (hooks/json-stringify.ts): an InnerTube search body with
 * no params of its own gets the chosen upload date filter, with the type
 * Videos, on a copy; one that carries params and other request bodies are left
 * alone. The older videos YouTube still mixes into the answer are dropped from
 * it (adblock.js).
 *
 * Usage: node bench/search-filter-test.cjs [bundle] [legacy|modern]
 */
const { createReporter, bootPage, wait } = require('./harness.cjs');

const { t, done } = createReporter();

// The bundle of the command line: `modern` is the bundle
// , in a Chrome 87 environment with a webOS 23 user agent, instead of a Chrome 38
// one. Only page script errors are collected.
function boot(searchUploadDate, enableAdBlock = true, more = {}) {
  const { win, errors } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_SEARCH',
    config: Object.assign({
      enableAdBlock, enableLegacyEmojiFix: false, enableSponsorBlock: false,
      enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false,
      searchUploadDate
    }, more),
    consoleErrors: false
  });
  return { win, errors, send: (body) => JSON.parse(win.JSON.stringify(body)) };
}

const context = { client: { clientName: 'TVHTML5', clientVersion: '7.20250101.00.00' } };

{
  const { send } = boot('week', false);
  t('Ad Blocking off: the search still gets the week filter', send({ context, query: 'nasa' }).params === 'EgQIAxAB');
}

{
  const { send, errors } = boot('week');
  const search = { context, query: 'nasa' };
  const sent = send(search);
  t('This Week: the search gets the week filter, for videos', sent.params === 'EgQIAxAB', JSON.stringify(sent));
  t('the query and context go out unchanged', sent.query === 'nasa' && sent.context.client.clientName === 'TVHTML5');
  t("YouTube's own object is not written", !('params' in search));

  const channel = send({ context, query: 'nasa', params: 'EgZzZWFyY2g=', browseId: 'UC123' });
  t('a request with params of its own is left alone', channel.params === 'EgZzZWFyY2g=', JSON.stringify(channel));

  const next = send({ context, continuation: 'abc' });
  t('a continuation (no query) is left alone', !('params' in next));

  t('a body without context is left alone', !('params' in send({ query: 'local storage value' })));

  const player = send({ context, videoId: 'x', playbackContext: { contentPlaybackContext: { html5Preference: 'x' } } });
  t('player requests still get isInlinePlaybackNoAd',
    player.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd === true && !('params' in player));
  t('no page errors', errors.length === 0, errors.join(' | '));
}
// ---- What the page's own JSON.stringify is handed ----
{
  const asked = [];
  const { win } = bootPage({
    config: { enableAdBlock: true, searchUploadDate: 'any' },
    consoleErrors: false,
    beforeEval: (w) => {
      const own = w.JSON.stringify;
      w.JSON.stringify = function () {
        asked.push(arguments.length);
        return own.apply(this, arguments);
      };
    }
  });
  const handed = (...args) => {
    asked.length = 0;
    const text = win.JSON.stringify(...args);
    return `${asked.join()}: ${text}`;
  };
  // The engine of webOS 3 is six times as slow with a second argument, undefined or not.
  t('a value alone goes on alone', handed({ a: 1 }) === '1: {"a":1}', handed({ a: 1 }));
  t('so does a request, with the flag in it', handed({ context: {}, playbackContext: { contentPlaybackContext: {} } }) ===
    '1: {"context":{},"playbackContext":{"contentPlaybackContext":{"isInlinePlaybackNoAd":true}}}');
  t('a list of names, a function and a space go with it', handed({ a: 1, b: 2 }, ['b']) === '3: {"b":2}' &&
    handed({ a: 1 }, (key, value) => (key ? 5 : value)) === '3: {"a":5}' && handed([1], undefined, 1) === '3: [\n 1\n]',
  handed([1], undefined, 1));
}
{
  const { send } = boot('today');
  t('Today: the today filter, for videos', send({ context, query: 'nasa' }).params === 'EgQIAhAB');
}
{
  const { send } = boot('week', true, { searchType: 'channel' });
  t('This Week with a type of its own: that type', send({ context, query: 'nasa' }).params === 'EgQIAxAC', send({ context, query: 'nasa' }).params);
}
{
  const { send } = boot('any');
  t('Any Time: no filter', !('params' in send({ context, query: 'nasa' })));
}

// ---- Duration, Type and Only ----
// The expected params are built from the field numbers, apart from the bundle.
{
  const { send } = boot('any', true, { searchDuration: 'short' });
  t('Duration Under 4 min', send({ context, query: 'nasa' }).params === 'EgIYAQ==', send({ context, query: 'nasa' }).params);
}
{
  const { send } = boot('any', true, { searchType: 'channel' });
  t('Type Channels', send({ context, query: 'nasa' }).params === 'EgIQAg==', send({ context, query: 'nasa' }).params);
}
{
  const { send } = boot('any', true, { searchFeature: '4k' });
  t('Only 4K', send({ context, query: 'nasa' }).params === 'EgJwAQ==', send({ context, query: 'nasa' }).params);
}
{
  const { send } = boot('week', true, { searchType: 'video', searchDuration: 'long', searchFeature: 'hdr' });
  const sent = send({ context, query: 'nasa' });
  t('all four together: one params (week, videos, over 20 min, HDR, a two-byte field number)',
    sent.params === 'EgkIAxABGALIAQE=', sent.params);
  const own = send({ context, query: 'nasa', params: 'EgZzZWFyY2g=' });
  t('...a request with params of its own is still left alone', own.params === 'EgZzZWFyY2g=');
}
{
  // Stored names of Object.prototype are no filters: each is left out.
  for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    const { send } = boot(name, true, { searchType: name, searchDuration: name, searchFeature: name });
    t('a stored "' + name + '" in all four: no params', !('params' in send({ context, query: 'nasa' })),
      JSON.stringify(send({ context, query: 'nasa' })));
  }
  const { send } = boot('week', true, { searchFeature: 'constructor' });
  t('...beside This Week, "constructor" as Only: the week filter alone', send({ context, query: 'nasa' }).params === 'EgQIAxAB',
    send({ context, query: 'nasa' }).params);
}

// ---- The answer: the videos too old for the upload date go ----
(async () => {
  const AGES = ['59 minutes ago', '1 hour ago', '2 hours ago', '23 hours ago', '1 day ago', '7 days ago', '8 days ago', '4 weeks ago',
    '1 month ago', '11 months ago', '1 year ago', 'Channel only'];
  const items = (title = 'Title') => AGES.map((age, i) => ({
    lockupViewModel: {
      contentId: 'video' + String(i).padStart(6, '0'), contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
      metadata: {
        lockupMetadataViewModel: {
          title: { content: title },
          metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: '3 years ago TV' } }, { text: { content: age } }] }] } }
        }
      }
    }
  }));
  const shelf = (title) => [{ shelfRenderer: { content: { horizontalListRenderer: { items: items(title) } } } }];
  const pad = 'x'.repeat(600);
  const left = (contents) => (contents.length ? contents[0].shelfRenderer.content.horizontalListRenderer.items : [])
    .map((item) => item.lockupViewModel.metadata.lockupMetadataViewModel.metadata.contentMetadataViewModel.metadataRows[0].metadataParts[1].text.content).join();
  const answer = (win) => left(win.JSON.parse(JSON.stringify({ responseContext: { pad }, contents: { sectionListRenderer: { contents: shelf() } } })).contents.sectionListRenderer.contents);
  const more = (win, rest) => left(win.JSON.parse(JSON.stringify(Object.assign({ pad, continuationContents: { sectionListContinuation: { contents: shelf() } } }, rest)))
    .continuationContents.sectionListContinuation.contents);
  const upTo = (n) => AGES.slice(0, n).concat('Channel only').join();
  for (const [date, kept] of [['hour', upTo(2)], ['today', upTo(4)], ['week', upTo(6)], ['month', upTo(8)], ['year', upTo(10)], ['any', upTo(11)]]) {
    const { win, send, errors } = boot(date, date !== 'today');
    send({ context, query: 'nasa' });
    t(`${date}: the answer keeps the videos that new, and those with no age`, answer(win) === kept, answer(win));
    t('...and so does its next part', more(win) === kept, more(win));
    t('...no page errors', errors.length === 0, errors.join(' | '));
  }
  const { win, send } = boot('week');
  t('This Week before any search was sent: nothing is dropped', answer(win) === upTo(11), answer(win));
  send({ context, query: 'nasa', params: 'EgZzZWFyY2g=' });
  t('...nor from the answer to a search with params of its own', answer(win) === upTo(11), answer(win));
  send({ context, query: 'nasa' });
  t('...the next one of ours drops them', answer(win) === upTo(6), answer(win));
  win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
  await wait(50);
  t('...the next part of another page keeps them', more(win) === upTo(11), more(win));
  win.document.body.className = 'WEB_PAGE_TYPE_SEARCH';
  await wait(50);
  const home = { responseContext: { serviceTrackingParams: [{ service: 'GFEEDBACK', params: [{ key: 'browse_id', value: 'FEtopics' }] }] } };
  t('...also one of Home that comes once the search is open', more(win, home) === upTo(11), more(win, home));
  t('...the next part of the search drops them', more(win) === upTo(6), more(win));
  {
    // The answer comes while a Short still shows: webOS 3 and 4 wrap its emoji, nothing is dropped.
    const { win, send } = boot('week', true, { enableLegacyEmojiFix: true });
    send({ context, query: 'nasa' });
    win.document.body.className = 'WEB_PAGE_TYPE_SHORTS';
    await wait(50);
    const sent = 'Title \u{1F600}';
    const { contents } = win.JSON.parse(JSON.stringify({ responseContext: { pad }, contents: { sectionListRenderer: { contents: items(sent) } } })).contents.sectionListRenderer;
    t('...an answer that comes while a Short still shows keeps them', contents.length === AGES.length, contents.length);
    const title = contents.length && contents[0].lockupViewModel.metadata.lockupMetadataViewModel.title.content;
    t('...with its emoji wrapped on webOS 3 and 4', (title !== sent) === (process.argv[3] !== 'modern'), title);
  }
  done();
})();
