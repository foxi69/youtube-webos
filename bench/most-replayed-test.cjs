/**
 * src/heatmap-data.js, the lookup behind Show Most Replayed Graph Above the
 * Seek Bar, with a stand-in XMLHttpRequest and clock. The fixture is a trimmed
 * copy of a real /youtubei/v1/next answer: one mutation without a payload, then
 * the heatmap list.
 *
 * Usage: node bench/most-replayed-test.cjs
 */
const path = require('path');
const { pathToFileURL } = require('url');
const { createReporter } = require('./harness.cjs');

const ROOT = path.resolve(__dirname, '..');
const SERVICE = pathToFileURL(path.join(ROOT, 'src/heatmap-data.js')).href;

let clock = 1700000000000;
Date.now = () => clock;

const xhrs = [];
class FakeXHR {
  constructor() {
    this.headers = {};
    this.status = 0;
    this.responseText = '';
    xhrs.push(this);
  }
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(k, v) { this.headers[k] = v; }
  send(body) { this.body = body; }
  abort() { }
}
globalThis.XMLHttpRequest = FakeXHR;

const respond = (x, status, body) => {
  x.status = status;
  x.responseText = typeof body === 'string' ? body : JSON.stringify(body);
  x.onload();
};
const flush = () => new Promise((r) => setImmediate(r));

const NEW_SHAPE = {
  playerOverlays: { playerOverlayRenderer: { decoratedPlayerBarRenderer: { decoratedPlayerBarRenderer: { playerBar: { multiMarkersPlayerBarRenderer: {} } } } } },
  frameworkUpdates: {
    entityBatchUpdate: {
      mutations: [
        {},
        { payload: { macroMarkersListEntity: { markersList: { markerType: 'MARKER_TYPE_CHAPTERS', markers: [] } } } },
        {
          payload: {
            macroMarkersListEntity: {
              markersList: {
                markerType: 'MARKER_TYPE_HEATMAP',
                markers: [
                  { startMillis: '2140', durationMillis: '2140', intensityScoreNormalized: 0.42303155493404082 },
                  { startMillis: '0', durationMillis: '2140', intensityScoreNormalized: 1 },
                  { startMillis: '4280', durationMillis: '2140', intensityScoreNormalized: 0.35330354918098361 }
                ]
              }
            }
          }
        }
      ]
    }
  }
};

const OLD_SHAPE = {
  playerOverlays: {
    playerOverlayRenderer: {
      decoratedPlayerBarRenderer: {
        decoratedPlayerBarRenderer: {
          playerBar: {
            multiMarkersPlayerBarRenderer: {
              markersMap: [
                { key: 'DESCRIPTION_CHAPTERS', value: { chapters: [] } },
                {
                  key: 'HEATSEEKER', value: {
                    heatmap: {
                      heatmapRenderer: {
                        heatMarkers: [
                          { heatMarkerRenderer: { timeRangeStartMillis: 0, markerDurationMillis: 5000, heatMarkerIntensityScoreNormalized: 0.2 } },
                          { heatMarkerRenderer: { timeRangeStartMillis: 5000, markerDurationMillis: 5000, heatMarkerIntensityScoreNormalized: 1.5 } }
                        ]
                      }
                    }
                  }
                }
              ]
            }
          }
        }
      }
    }
  }
};

const { t, done } = createReporter();

let generation = 0;
const fresh = async () => {
  xhrs.length = 0;
  return import(SERVICE + '?case=' + (generation++));
};

async function main() {
  let m = await fresh();

  // ---- parsing ----
  const a = m.parseHeatmap(NEW_SHAPE);
  t('current shape: three markers, sorted, in seconds',
    a && a.length === 3 && a[0].start === 0 && a[0].value === 1 && a[1].start === 2.14 && a[2].duration === 2.14,
    JSON.stringify(a));
  const b = m.parseHeatmap(OLD_SHAPE);
  t('older markersMap shape, value clamped to 1',
    b && b.length === 2 && b[0].value === 0.2 && b[1].value === 1 && b[1].start === 5, JSON.stringify(b));
  t('no heatmap: null', m.parseHeatmap({ frameworkUpdates: { entityBatchUpdate: { mutations: [{}] } } }) === null);
  t('garbage: null', m.parseHeatmap(null) === null && m.parseHeatmap('x') === null && m.parseHeatmap({}) === null);
  t('a single marker is no graph', m.parseHeatmap(OLD_SHAPE.playerOverlays && {
    frameworkUpdates: {
      entityBatchUpdate: {
        mutations: [{
          payload: {
            macroMarkersListEntity: {
              markersList: {
                markerType: 'MARKER_TYPE_HEATMAP', markers: [{ startMillis: '0', durationMillis: '10', intensityScoreNormalized: 1 }]
              }
            }
          }
        }]
      }
    }
  }) === null);

  // ---- graph ----
  const d = m.buildHeatmapPath(a);
  t('path starts at the bottom-left and closes along the bottom', /^M0,100L0,0L/.test(d) && /L1000,100Z$/.test(d), d);
  t('path has one smoothing segment per gap', (d.match(/[CQ]/g) || []).length === 2, d);
  t('path spans 0-1000 only', d.split(/[^\d.-]+/).filter(Boolean).every((n) => +n >= 0 && +n <= 1000), d);

  // Where the line goes: 20 points a segment, a bend by its control points.
  const line = (path) => {
    const at = [];
    let from = [0, 100];
    for (const [, numbers] of path.matchAll(/[MLCQ]([^MLCQZ]*)/g)) {
      const pulls = [from].concat(numbers.trim().split(' ').map((xy) => xy.split(',').map(Number)));
      for (let k = 1; k <= 20; k++) {
        let row = pulls;
        while (row.length > 1) row = row.slice(1).map((b, i) => [0, 1].map((c) => row[i][c] + (b[c] - row[i][c]) * k / 20));
        at.push(row[0]);
      }
      from = pulls[pulls.length - 1];
    }
    return at;
  };
  const graph = (values, lengths) => {
    let start = 0;
    return line(m.buildHeatmapPath(values.map((value, i) => {
      const duration = lengths ? lengths[i] : 10;
      start += duration;
      return { start: start - duration, duration, value };
    })));
  };
  // The parts' middles at 100, 300, ... of 1000, their values downwards from 100.
  const uneven = [0.2, 0.9, 0.3, 0.6, 0.5];
  const bends = graph(uneven);
  const missed = uneven.filter((v, i) => !bends.some((p) => Math.abs(p[0] - (100 + i * 200)) < 0.01 && Math.abs(p[1] - (100 - v * 100)) < 0.01));
  t('the line goes through the middle of each marker, at its value', missed.length === 0, 'not through ' + missed.join());
  const top = (points) => Math.min(...points.map((p) => p[1])).toFixed(1);
  t('a peak of one marker is as high as its value', top(graph([0, 0, 1, 0, 0])) === '0.0', top(graph([0, 0, 1, 0, 0])) + ' of 100 below the top');
  const flat = graph([0, 1, 1, 0, 0, 1]);
  t('it stays in the box beside steep parts', flat.length > 0 && flat.every((p) => p[1] >= 0 && p[1] <= 100), JSON.stringify(flat.filter((p) => p[1] < 0 || p[1] > 100)));
  const along = graph([0.5, 0.1, 0.9, 0.2, 0.4], [1, 90, 1, 1, 60]);
  t('it never runs back, with markers of any length', along.length > 0 && along.every((p, i) => i === 0 || p[0] >= along[i - 1][0]), JSON.stringify(along));
  const uri = m.buildHeatmapUri(a, 6.42);
  t('uri is an SVG data URI without raw quotes or spaces',
    uri.indexOf('data:image/svg+xml,') === 0 && !/["' ]/.test(uri.slice(19)), uri.slice(0, 80));
  // The line is 2px wide and half of it lies above the highest point. 25px and 38px are the graph's heights at 720p and 1080p.
  const svg = decodeURIComponent(uri.slice(19));
  const [, viewTop, viewHeight] = /viewBox="0 (\S+) 1000 (\S+)"/.exec(svg).map(Number);
  t('the line is 2px wide on the screen (precondition)', /stroke-width="2" vector-effect="non-scaling-stroke"/.test(svg), svg.slice(-160));
  t('the bottom of the shape is the bottom of the graph', viewTop + viewHeight === 100, `${viewTop} + ${viewHeight}`);
  for (const height of [25, 38]) {
    const room = -viewTop * height / viewHeight;
    t(`a peak of full height keeps the upper half of its line, in ${height}px`, room >= 1, `${room.toFixed(2)}px above it`);
  }
  t('no markers, no graph', m.buildHeatmapUri(null) === '' && m.buildHeatmapPath([]) === '');

  // ---- lookup ----
  let got = m.getHeatmap('dQw4w9WgXcQ');
  const again = m.getHeatmap('dQw4w9WgXcQ');
  t('one request for two callers', xhrs.length === 1 && got === again);
  const x = xhrs[0];
  t('POST to /next with the fields mask', x.method === 'POST' && x.url.indexOf('/youtubei/v1/next?prettyPrint=false&fields=') === 0 &&
    decodeURIComponent(x.url).indexOf('macroMarkersListEntity.markersList') !== -1);
  const body = JSON.parse(x.body);
  t('WEB client, the video id', body.videoId === 'dQw4w9WgXcQ' && body.context.client.clientName === 'WEB');
  respond(x, 200, NEW_SHAPE);
  const r = await got;
  t('answer parsed', r && r.length === 3);
  got = await m.getHeatmap('dQw4w9WgXcQ');
  t('answer cached', xhrs.length === 1 && got && got.length === 3);

  t('bad id: no request', (await m.getHeatmap('nope')) === null && xhrs.length === 1);

  m = await fresh();
  got = m.getHeatmap('aaaaaaaaaaa');
  respond(xhrs[0], 200, { frameworkUpdates: { entityBatchUpdate: { mutations: [{}] } } });
  t('no heatmap resolves null', (await got) === null);
  await m.getHeatmap('aaaaaaaaaaa');
  t('"no heatmap" is kept', xhrs.length === 1);

  got = m.getHeatmap('bbbbbbbbbbb');
  respond(xhrs[1], 500, '');
  t('HTTP error resolves null', (await got) === null);
  await m.getHeatmap('bbbbbbbbbbb');
  t('failure not retried at once', xhrs.length === 2);
  clock += 61000;
  m.getHeatmap('bbbbbbbbbbb');
  t('failure retried after a minute', xhrs.length === 3);
  xhrs[2].onerror();
  await flush();

  got = m.getHeatmap('ccccccccccc');
  respond(xhrs[3], 200, 'not json');
  t('bad JSON resolves null', (await got) === null);

  got = m.getHeatmap('ddddddddddd');
  xhrs[4].ontimeout();
  t('timeout resolves null', (await got) === null);

  done();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
