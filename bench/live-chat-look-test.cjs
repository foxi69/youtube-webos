/**
 * Chat side, Chat size and Chat background (live-chat-look.js), in the bundle: each choice
 * other than YouTube's own is a class on <html>, at the start and as it is picked. The rules
 * they bring are read here; where the chat then stands is measured in chromium-smoke.cjs.
 *
 * Usage: node bench/live-chat-look-test.cjs [bundle] [legacy|modern]
 */
const { createReporter, flavorFromArgs, bootPage, wait, stepTime, setting } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const { t, run } = createReporter();
stepTime();

const KEYS = ['liveChatSide', 'liveChatSize', 'liveChatBackground'];

async function boot(cfg) {
  const { win, doc, errors } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_WATCH',
    inner: '<div id="ytlr-player__player-container-player"><video></video></div>',
    url: 'https://www.youtube.com/tv#/watch?v=abcdefghijk',
    config: Object.assign({
      enableAdBlock: false, enableTrackingBlock: false, enableAutoLogin: false, enableSponsorBlock: false, enableDeArrow: false,
      enableReturnYouTubeDislike: false, enableLegacyEmojiFix: false, thumbnailQuality: 'off', checkForUpdates: false, showWhatsNew: false
    }, cfg),
    fetch: 'pending'
  });
  await wait(300);
  return {
    win, doc, errors,
    classes: () => String(doc.documentElement.className).split(/\s+/).filter((c) => /^foxtended-chat-/.test(c)).sort().join(),
    values: () => KEYS.map((key) => setting(win, key).value).join(),
    stored: () => { const all = JSON.parse(win.localStorage.getItem('foxtended-configuration')); return KEYS.map((key) => all[key]).join(); }
  };
}

run(async () => {
  const n = (s) => `${modern ? 'modern' : 'legacy'}: ${s}`;
  {
    const env = await boot({});
    t(n('nothing picked: the chat as YouTube draws it'), env.classes() === '' && env.values() === 'Right,100%,Solid', env.classes() + ' ' + env.values());
    const seen = [];
    for (const [key, value] of [['liveChatSide', 'Left'], ['liveChatSize', '80%'], ['liveChatSize', '65%'], ['liveChatBackground', 'Faint'], ['liveChatSize', '100%'], ['liveChatSide', 'Right'], ['liveChatBackground', 'Solid']]) {
      setting(env.win, key).pick(value);
      seen.push(env.classes());
    }
    t(n('each choice is on the page as soon as it is picked, and off again'), seen.join(' ') ===
      'foxtended-chat-left foxtended-chat-80,foxtended-chat-left foxtended-chat-65,foxtended-chat-left foxtended-chat-65,foxtended-chat-faint,foxtended-chat-left ' +
      'foxtended-chat-faint,foxtended-chat-left foxtended-chat-faint ', seen.join(' '));

    const sizes = [0, 1, 2].map(() => setting(env.win, 'liveChatSize').step()).join();
    t(n('the sizes stand from the largest down'), sizes === '80%,65%,100%', sizes);

    setting(env.win, 'liveChatSide').pick('Left');
    setting(env.win, 'liveChatSize').pick('65%');
    setting(env.win, 'liveChatBackground').pick('Faint');
    await wait(1000);
    t(n('...and is stored'), env.stored() === 'left,65,faint', env.stored());

    const dead = () => KEYS.map((key) => { const row = setting(env.win, key); return `${row.dead} ${row.text.indexOf('Set Live chat to Shown first.') === 0}`; }).join();
    const shown = dead();
    setting(env.win, 'hideLiveChat').set(true);
    const hidden = dead();
    setting(env.win, 'hideLiveChat').set(false);
    t(n('with Live chat hidden the three rows wait for it'), shown === 'false false,false false,false false' && hidden === 'true true,true true,true true' && dead() === shown, `${shown} | ${hidden} | ${dead()}`);
    t(n('...and keep their values'), env.values() === 'Left,65%,Faint', env.values());
    t(n('no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    const env = await boot({ liveChatSide: 'left', liveChatSize: '80', liveChatBackground: 'faint' });
    t(n('stored choices are on the page from the start'), env.classes() === 'foxtended-chat-80,foxtended-chat-faint,foxtended-chat-left' && env.values() === 'Left,80%,Faint', env.classes() + ' ' + env.values());
    t(n('...with no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  const SIDES = [['right', '100'], ['right', '80'], ['right', '65'], ['left', '65'], ['left', '80'], ['left', '100']];
  const looks = [], seen = [], fills = [];
  for (const [side, size] of SIDES) {
    const { win, doc, errors } = await boot({ liveChatSide: side, liveChatSize: size, liveChatBackground: side === 'left' ? 'faint' : 'solid' });
    const watch = doc.querySelector('ytlr-app').appendChild(doc.createElement('ytlr-watch-default'));
    watch.tabIndex = -1;
    watch.innerHTML = '<ytlr-live-chat tabindex="-1"><div><ytlr-live-chat-text-message-renderer></ytlr-live-chat-text-message-renderer>' +
      '<ytlr-live-chat-client-message></ytlr-live-chat-client-message><ytlr-live-chat-paid-message-renderer></ytlr-live-chat-paid-message-renderer></div></ytlr-live-chat><button></button>';
    const list = watch.firstChild, box = list.firstChild, button = watch.lastChild;
    const css = (el) => win.getComputedStyle(el);
    const look = () => [css(list).left, css(list).transform, css(list).height, css(list).transformOrigin].join(' ');
    looks.push(look());
    // The focus on the video, on a button of the bar, on the chat, on the video, each marked as YouTube does it (jsdom
    // reads the styles anew only after such a change); then on the button beside a smaller video, where YouTube sizes the chat.
    const at = [watch, button, list, watch].map((el) => {
      for (const other of [watch, list, button]) other.classList.toggle('zylon-focus', other === el);
      el.focus();
      return `${doc.activeElement === el ? '' : 'no focus '}${css(list).visibility}`;
    });
    button.focus();
    list.style.width = '400px';
    seen.push(`${at.join()} ${css(list).visibility} ${look()}`);
    fills.push([].map.call(box.children, (el) => css(el).backgroundColor).join(' '));
    t(n(`${side}, ${size}%: no page errors`), errors.length === 0, errors.join(' | '));
  }
  const OWN = 'none auto 50% 50%';
  t(n('the side and the size, each alone and together'), looks.join(' | ') === [
    `auto ${OWN}`, 'auto scale(.8) 125% calc(100% - 4rem) calc(100% - 1.75rem)', 'auto scale(.65) 154% calc(100% - 4rem) calc(100% - 1.75rem)',
    '16px scale(.65) 154% 3rem calc(100% - 1.75rem)', '16px scale(.8) 125% 3rem calc(100% - 1.75rem)', `16px ${OWN}`].join(' | '), looks.join(' | '));
  const stays = `visible,visible,visible,visible visible auto ${OWN}`, goes = `visible,hidden,visible,visible visible auto ${OWN}`;
  t(n('on the left it goes while a button of the bar has the focus; beside a smaller video it is as YouTube has it'),
    seen.join(' | ') === [stays, stays, stays, goes, goes, goes].join(' | '), seen.join(' | '));
  // A page in Arabic is the other way round: YouTube has the chat on the left there, and the title on the right.
  const mirrored = [];
  for (const [side, size] of SIDES) {
    const { win, doc, errors } = await boot({ liveChatSide: side, liveChatSize: size });
    doc.body.dir = 'rtl';
    const watch = doc.querySelector('ytlr-app').appendChild(doc.createElement('ytlr-watch-default'));
    watch.innerHTML = '<ytlr-live-chat></ytlr-live-chat>';
    const css = win.getComputedStyle(watch.firstChild);
    mirrored.push([css.left, css.right, css.transform, css.height, css.transformOrigin].join(' '));
    const row = setting(win, 'liveChatSide');
    const shown = row.value;
    row.pick(shown === 'Left' ? 'Right' : 'Left');
    t(n(`right to left, ${side}, ${size}%: the row names the side it is on, and the other one can be picked`), shown === (side === 'right' ? 'Left' : 'Right') && row.value !== shown &&
      doc.documentElement.classList.contains('foxtended-chat-left') === (side === 'right') && errors.length === 0, `${shown} ${row.value} ${errors.join()}`);
  }
  t(n('right to left: the side and the size'), mirrored.join(' | ') === [
    `auto auto ${OWN}`, 'auto auto scale(.8) 125% 4rem calc(100% - 1.75rem)', 'auto auto scale(.65) 154% 4rem calc(100% - 1.75rem)',
    'auto 16px scale(.65) 154% calc(100% - 3rem) calc(100% - 1.75rem)', 'auto 16px scale(.8) 125% calc(100% - 3rem) calc(100% - 1.75rem)', `auto 16px ${OWN}`].join(' | '), mirrored.join(' | '));
  const none = 'rgba(0, 0, 0, 0)', faint = 'rgba(6, 6, 6, 0.55)';
  t(n('Faint: the boxes of messages, not a paid one'), fills.join(' | ') === [0, 0, 0, 1, 1, 1].map((on) => (on ? `${faint} ${faint} ${none}` : `${none} ${none} ${none}`)).join(' | '), fills.join(' | '));
});
