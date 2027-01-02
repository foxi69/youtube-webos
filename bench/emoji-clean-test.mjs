// The vendored DeArrow formatter's emoji clean-up (src/vendor/dearrow): a long
// run of joined emoji is cleaned at once, without the time doubling with each
// one, and the results stay the same.
import assert from 'node:assert';
import { cleanEmojis } from '../src/vendor/dearrow/titleFormatter.js';

const fire = '\u2764\uFE0F\u200D\uD83D\uDD25';
const started = Date.now();
assert.strictEqual(cleanEmojis('Pride ' + fire.repeat(22)), 'Pride');
const took = Date.now() - started;
assert.ok(took < 200, `22 joined emoji took ${took} ms`);

assert.strictEqual(cleanEmojis('a ' + fire + ' ' + fire + ' b'), 'a b');
assert.strictEqual(cleanEmojis('Top\uD83D\uDE31Ten \uD83D\uDC4D\uD83C\uDFFD ok'), 'Top Ten ok');
// A title of emoji alone is kept as it is.
assert.strictEqual(cleanEmojis(fire), fire);

console.log('emoji-clean-test: ok');
