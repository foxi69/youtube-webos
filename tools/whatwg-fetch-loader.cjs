// webpack loader for whatwg-fetch, the fetch of webOS 3 (src/fetch-fallback.cjs),
// which the app's own lookups go through (SponsorBlock, DeArrow, Return YouTube
// Dislike).
//
// It takes every answer as a Blob, which Chromium 38 puts into a temporary file
// and reads back through the browser process. With this the answer is taken as an
// ArrayBuffer and read from memory. A caller sees the same: the text (UTF-8,
// whatever the header says), the type of blob(), and the content type of an answer
// sent without one.
//
// Two kinds are still read through a Blob: one that may begin with the byte order
// mark of UTF-16 or UTF-32, and one whose type runs into its charset ("text/html
// charset=..."), the one way a charset gets through. A Request or Response made of
// a buffer by hand is left alone.
'use strict';

const EDITS = [
  // An engine without TextDecoder keeps the Blobs, and so does a blob: address:
  // the type of its answer is not among the headers.
  [`        xhr.responseType = 'blob'
`, `        xhr.responseType = typeof TextDecoder === 'function' && !/^blob:/i.test(request.url) ? 'arraybuffer' : 'blob'
`],
  // The type Chromium gives the Blob of an answer, kept on the buffer itself,
  // which clone() hands on; an empty answer has none. From the header as it came:
  // the one in options is trimmed of more than Chromium takes away.
  [`      var body = 'response' in xhr ? xhr.response : xhr.responseText
`, `      var body = 'response' in xhr ? xhr.response : xhr.responseText
      if (body && body.byteLength) {
        body.answerType = (xhr.getResponseHeader('content-type') || '').split(/[;,]/)[0].replace(/[\\t\\n\\v\\f\\r ]/g, '') || 'text/xml'
        if (!options.headers.get('content-type')) options.headers.set('content-type', body.answerType)
      }
`],
  [`function readArrayBufferAsText(buf) {
`, `function blobOf(buf, type) {
  var blob = new Blob([buf])
  return type ? blob.slice(0, blob.size, type) : blob
}

function readAnswerAsText(buf, type) {
  var bytes = new Uint8Array(buf)
  if (bytes[0] === 0 || bytes[0] > 0xfd || /charset=/.test(type)) return readBlobAsText(blobOf(buf, type))
  return new TextDecoder('utf-8').decode(bytes)
}

function readArrayBufferAsText(buf) {
`],
  [`      return Promise.resolve(readArrayBufferAsText(this._bodyArrayBuffer))
`, `      var type = this._bodyInit.answerType
      return Promise.resolve(type ? readAnswerAsText(this._bodyArrayBuffer, type) : readArrayBufferAsText(this._bodyArrayBuffer))
`],
  // slice() takes a type as it is, as XMLHttpRequest does: new Blob() makes its
  // capitals small and throws at a letter that is not ASCII.
  [`        return Promise.resolve(new Blob([this._bodyArrayBuffer]))
`, `        return Promise.resolve(blobOf(this._bodyArrayBuffer, this._bodyInit.answerType))
`]
];

module.exports = function whatwgFetchLoader(source) {
  let out = source.replace(/\r\n/g, '\n');
  for (const [from, to] of EDITS) {
    if (out.split(from).length !== 2) throw new Error(`${this.resourcePath}: not once in this version: ${from.trim()}`);
    out = out.replace(from, () => to);
  }
  return out;
};
