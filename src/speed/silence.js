/**
 * Silent audio in the format an audio track already plays, for in-place.js:
 * while the app's own engine plays the sound, the TV's audio track must go on,
 * or the picture stops with it.
 */
import { parseInitInfo, audioConfigFromInit, audioConfigFromWebmInit, findTimecodeScale } from './containers.js';

// One frame of silence each, by the number of channels.
const OPUS_FRAMES = { 1: [0xf8, 0xff, 0xfe], 2: [0xfc, 0xff, 0xfe] };
const AAC_FRAMES = { 1: [0x01, 0x18, 0x20, 0x07], 2: [0x21, 0x10, 0x04, 0x60, 0x8c, 0x1c] };
const OPUS_FRAME_S = 0.02;
const AAC_FRAME_SAMPLES = 1024;
// Where an OpusHead says how its channels are mapped: 0 is plain mono or stereo.
const OPUS_FAMILY_AT = 18;
// The time of a block in a WebM cluster is a signed 16-bit number.
const MAX_BLOCK_TICKS = 32767;

/** The silent frame for this decoder configuration and its length in seconds, or null. */
function silentFrame(cfg) {
  const d = cfg.description;
  if (cfg.unsupported || !d) return null;
  if (cfg.codec === 'opus') {
    const data = OPUS_FRAMES[cfg.numberOfChannels];
    return data && d[OPUS_FAMILY_AT] === 0 ? { data, seconds: OPUS_FRAME_S } : null;
  }
  // AAC LC with 1024 samples in a frame, its sample rate one of the listed ones.
  if (cfg.codec !== 'mp4a.40.2' || d.length < 2 || !(cfg.sampleRate > 0)) return null;
  const listedRate = (((d[0] & 7) << 1) | (d[1] >> 7)) !== 15;
  const shortFrames = !!(d[1] & 4);
  const data = AAC_FRAMES[(d[1] >> 3) & 15];
  return data && listedRate && !shortFrames ? { data, seconds: AAC_FRAME_SAMPLES / cfg.sampleRate } : null;
}

/** `seconds` in ticks of a clock with `perSecond` of them; 0 when that is no whole number. */
function wholeTicks(seconds, perSecond) {
  const ticks = Math.round(seconds * perSecond);
  return Math.abs(ticks - seconds * perSecond) < 1e-6 ? ticks : 0;
}

const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const u64 = (v) => u32(Math.floor(v / 0x100000000)).concat(u32(v % 0x100000000));

const box = (type, body) => u32(body.length + 8).concat(Array.from(type, (c) => c.charCodeAt(0)), body);

function mp4Silence(frame, ticks, trackId) {
  return (first, count) => {
    const size = frame.length;
    // Default duration, size and flags for every sample, their data after this moof.
    const tfhd = box('tfhd', [0, 0x02, 0, 0x38].concat(u32(trackId), u32(ticks), u32(size), u32(0)));
    const tfdt = box('tfdt', [1, 0, 0, 0].concat(u64(first * ticks)));
    const moof = (dataAt) => box('moof', box('mfhd', [0, 0, 0, 0].concat(u32(1)))
      .concat(box('traf', tfhd.concat(tfdt, box('trun', [0, 0, 0, 1].concat(u32(count), u32(dataAt)))))));
    const head = moof(moof(0).length + 8).concat(u32(count * size + 8), [0x6d, 0x64, 0x61, 0x74]);
    const out = new Uint8Array(head.length + count * size);
    out.set(head);
    for (let i = 0; i < count; i++) out.set(frame, head.length + i * size);
    return out;
  };
}

function webmSilence(frame, ticks, track) {
  const perCluster = Math.floor(MAX_BLOCK_TICKS / ticks) + 1;
  const blockSize = frame.length + 6;
  const clusterSize = (n) => 10 + n * blockSize;
  return (first, count) => {
    const clusters = Math.ceil(count / perCluster);
    const out = new Uint8Array(clusters * 8 + clusterSize(0) * clusters + count * blockSize);
    let p = 0;
    const put = (list) => { out.set(list, p); p += list.length; };
    for (let done = 0; done < count; done += perCluster) {
      const n = Math.min(perCluster, count - done);
      // Cluster, its size, its Timecode; then a SimpleBlock for each frame.
      put([0x1f, 0x43, 0xb6, 0x75].concat(u32(0x10000000 + clusterSize(n)), [0xe7, 0x88], u64((first + done) * ticks)));
      for (let i = 0; i < n; i++) {
        const at = i * ticks;
        put([0xa3, 0x80 | (frame.length + 4), 0x80 | track, at >> 8, at & 255, 0x80].concat(frame));
      }
    }
    return out;
  };
}

/**
 * What makes silence for the track of this init: { seconds, make }, with the
 * length of a frame and make(first, count) for the media of `count` frames from
 * frame number `first`. Null when the format is not one of the known ones.
 */
export function silenceFor(init, isMp4) {
  const cfg = isMp4 ? audioConfigFromInit(init) : audioConfigFromWebmInit(init);
  const frame = silentFrame(cfg);
  if (!frame) return null;
  if (isMp4) {
    const info = parseInitInfo(init);
    const ticks = info ? wholeTicks(frame.seconds, info.timescale) : 0;
    return ticks && info.trex ? { seconds: frame.seconds, make: mp4Silence(frame.data, ticks, info.trex.trackId) } : null;
  }
  const scale = findTimecodeScale(init);
  const ticks = wholeTicks(frame.seconds, 1e9 / (scale ? scale.value : 1000000));
  // A track number of one byte.
  return ticks && cfg.trackNumber < 127 ? { seconds: frame.seconds, make: webmSilence(frame.data, ticks, cfg.trackNumber) } : null;
}
