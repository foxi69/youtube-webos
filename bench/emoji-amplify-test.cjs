/**
 * Does emoji-font.js add to YouTube's own DOM changes, or only watch them?
 * Rewrites the texts of a few tiles in place, as YouTube does, and counts the
 * mutation records with the emoji fix on and off.
 *
 *   ratio ~1.0  -> the observer only sees YouTube's own changes
 *   ratio >1.0  -> our own writes are feeding back into the observer
 *
 * Usage: node bench/emoji-amplify-test.cjs [bundle]
 */
const { bootPage } = require('./harness.cjs');

const TICKS = 40;

function run(emojiOn, withEmojiText) {
  return new Promise((resolve) => {
    // On webOS 3 (the emoji fix is for 3 and 4), in the
    // Chrome 38 environment. Animation frames run when pumpFrame() says so.
    const { win, frames } = bootPage({
      modern: false,
      raf: 'manual',
      config: {
        enableLegacyEmojiFix: emojiOn, enableAdBlock: true, enableSponsorBlock: false,
        enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false
      }
    });
    const pumpFrame = frames.pump;

    setTimeout(async () => {
      let records = 0;
      const spy = new win.MutationObserver((m) => { records += m.length; });
      spy.observe(win.document.body, { childList: true, subtree: true, characterData: true });

      const app = win.document.querySelector('ytlr-app');
      // A shelf of tiles, like a real home screen.
      const titles = [];
      for (let i = 0; i < 12; i++) {
        const d = win.document.createElement('div');
        const s = win.document.createElement('span');
        s.textContent = withEmojiText
          ? `Track ${i} \u200B\uD83C\uDFB5\u200C live \u200B\uD83D\uDE00\u200C`
          : `Track ${i} plain title text`;
        d.appendChild(s);
        app.appendChild(d);
        titles.push(s);
      }
      const tick = () => new Promise((r) => setTimeout(r, 0));
      pumpFrame(); await tick(); pumpFrame(); await tick();

      const baseRecords = records;
      const baseNodes = win.document.getElementsByTagName('*').length;

      // YouTube's incremental-dom updates a text node's data in place.
      for (let t = 0; t < TICKS; t++) {
        const s = titles[t % titles.length];
        const tn = s.firstChild;
        // An idom-style rewrite: the same text written again, which is still a mutation.
        // eslint-disable-next-line no-self-assign
        if (tn && tn.nodeType === 3) tn.data = tn.data;
        pumpFrame();
        await tick();
      }
      const endNodes = win.document.getElementsByTagName('*').length;
      resolve({
        records: records - baseRecords, nodeGrowth: endNodes - baseNodes,
        injected: win.document.querySelectorAll('.twemoji-injected').length
      });
    }, 400);
  });
}

(async () => {
  const off = await run(false, true);
  const onNo = await run(true, false);
  const onYes = await run(true, true);
  console.log(`${TICKS} YouTube-style in-place text updates on a 12-tile shelf:\n`);
  console.log(`  emoji fix OFF, emoji in text : ${String(off.records).padStart(5)} records   node growth ${off.nodeGrowth}`);
  console.log(`  emoji fix ON,  plain text    : ${String(onNo.records).padStart(5)} records   node growth ${onNo.nodeGrowth}`);
  console.log(`  emoji fix ON,  emoji in text : ${String(onYes.records).padStart(5)} records   node growth ${onYes.nodeGrowth}   injected spans ${onYes.injected}`);
  const amp = off.records ? (onYes.records / off.records) : Infinity;
  console.log(`\n  amplification with emoji present: ${amp.toFixed(2)}x baseline churn`);
  console.log(amp > 1.5
    ? '  -> our own writes ARE feeding the observer'
    : '  -> the observer is largely a passive witness to YouTube churn');
})();
