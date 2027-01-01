/**
 * Autostart can open the app before the TV is online, and YouTube then stops on
 * its error page. While the TV says it is offline (navigator.onLine), this shows
 * a note and waits for the 'online' event; OK goes on at once. The idea is from
 * webosbrew/youtube-webos PR #487.
 */

/** The note's id: in the page for just as long as it waits. */
export const WAITING_ID = 'foxtended-waiting';

export function whenOnline(go) {
  const nav = window.navigator;
  if (!nav || nav.onLine !== false) {
    go();
    return;
  }

  const note = document.createElement('p');
  note.id = WAITING_ID;
  note.textContent = 'Waiting for an internet connection. YouTube opens by itself. Press OK to open it now.';
  note.style.cssText = 'position:fixed;top:40%;left:10%;right:10%;margin:0;color:#eee;font:28px sans-serif;text-align:center';
  document.documentElement.style.background = '#111';
  (document.body || document.documentElement).appendChild(note);

  let done = false;
  const onKey = (evt) => {
    if (evt.keyCode === 13) finish();
  };
  function finish() {
    if (done) return;
    done = true;
    window.removeEventListener('online', finish);
    document.removeEventListener('keydown', onKey, true);
    if (note.parentNode) note.parentNode.removeChild(note);
    go();
  }
  window.addEventListener('online', finish);
  document.addEventListener('keydown', onKey, true);
}
