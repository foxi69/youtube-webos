import { configRead } from './config.js';

// Made by the first showNotification(); the theme and OLED setters do nothing
// until then.
let notificationContainer = null;

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function ensureContainer() {
  if (notificationContainer) return notificationContainer;
  notificationContainer = makeEl('div', 'foxtended-notification-container');
  if (configRead('enableOledCareMode')) notificationContainer.classList.add('oled-care');
  if (configRead('uiTheme') === 'classic-red') notificationContainer.classList.add('theme-classic-red');
  if (configRead('uiTheme') === 'fox') notificationContainer.classList.add('theme-fox');
  document.body.appendChild(notificationContainer);
  return notificationContainer;
}

const NOOP_HANDLE = { remove: () => { }, update: () => { }, isShown: () => false };

// The messages on screen, by their text.
const liveMessages = new Map();

/** `edge`: the colour of the message's left edge, the theme's own without one. */
export function showNotification(text, time = 3000, edge = '') {
  if (configRead('disableNotifications')) return NOOP_HANDLE;

  const container = ensureContainer();

  // A message with the same text is used again and its timer extended, also
  // while it still waits for its fade-in.
  const existing = liveMessages.get(text);
  if (existing && existing.elmInner.isConnected) {
    existing.elmInner.style.borderLeftColor = edge;
    // One kept until its owner removes it (time 0) stays so; a timed one asked
    // to be kept loses its timer.
    if (time > 0) {
      if (existing.elmInner._removeTimer) existing.handle.update(text, time);
    } else if (existing.elmInner._removeTimer) {
      clearTimeout(existing.elmInner._removeTimer);
      existing.elmInner._removeTimer = null;
    }
    return existing.handle;
  }

  const elmInner = makeEl('div', 'message message-hidden', text);
  elmInner.style.borderLeftColor = edge;
  const elm = makeEl('div');
  elm.appendChild(elmInner);
  container.appendChild(elm);

  requestAnimationFrame(() => requestAnimationFrame(() => elmInner.classList.remove('message-hidden')));

  // Set by remove(): the message fades out and leaves the page a second later,
  // unless update() brings it back first.
  let removed = false;
  let detachTimer = null;

  const remove = () => {
    if (elmInner._removeTimer) clearTimeout(elmInner._removeTimer);
    elmInner._removeTimer = null;
    elmInner.classList.add('message-hidden');
    if (liveMessages.get(elmInner.textContent)?.elmInner === elmInner) {
      liveMessages.delete(elmInner.textContent);
    }
    removed = true;
    if (detachTimer) clearTimeout(detachTimer);
    detachTimer = setTimeout(() => {
      detachTimer = null;
      elm.remove();
    }, 1000);
  };

  // Shows a message again after it went: calls off its removal and puts it
  // back.
  const revive = () => {
    removed = false;
    if (detachTimer) clearTimeout(detachTimer);
    detachTimer = null;
    if (!elm.isConnected) ensureContainer().appendChild(elm);
    elmInner.classList.remove('message-hidden');
  };

  if (time > 0) elmInner._removeTimer = setTimeout(remove, time);

  const update = (newText, newTime = 3000) => {
    if (elmInner.textContent === newText && !removed) {
      if (newTime > 0) {
        if (elmInner._removeTimer) clearTimeout(elmInner._removeTimer);
        elmInner._removeTimer = setTimeout(remove, newTime);
      }
      return;
    }
    if (liveMessages.get(elmInner.textContent)?.elmInner === elmInner) {
      liveMessages.delete(elmInner.textContent);
    }
    // Into the text node that is there: a new one at each repeat of a held key
    // would wake every observer of the page. With an emoji drawn in it
    // (emoji-font.js) the message has more than its text.
    if (elmInner.childNodes.length === 1) elmInner.firstChild.data = newText;
    else elmInner.textContent = newText;
    revive();
    if (elmInner._removeTimer) clearTimeout(elmInner._removeTimer);
    if (newTime > 0) elmInner._removeTimer = setTimeout(remove, newTime);
    liveMessages.set(newText, { elmInner, handle });
  };

  const handle = { remove, update, isShown: () => elm.isConnected };
  liveMessages.set(text, { elmInner, handle });
  return handle;
}

export function setNotificationOled(enabled) {
  if (!notificationContainer) return;
  notificationContainer.classList.toggle('oled-care', !!enabled);
}

export function setNotificationTheme(theme) {
  if (!notificationContainer) return;
  notificationContainer.classList.toggle('theme-classic-red', theme === 'classic-red');
  notificationContainer.classList.toggle('theme-fox', theme === 'fox');
}
