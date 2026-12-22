/**
 * The speed button YouTube is made to show (src/playback-speed.js,
 * enableSpeedButton): a disabled Speed button in the player's controls is
 * switched on, and pressing it opens the speed menu, also when YouTube sent
 * the button with a command of its own (one that only says the speed is not
 * available). A button already switched on, or already opening the speed
 * menu, is left as it is; the return value counts the buttons switched on.
 *
 * The bundle's side (JSON.parse patched, Playback Speed Control on and off)
 * is speed-cases-test's; the return value is not seen from the bundle, so the
 * module is imported here. Without a window it installs nothing when loaded.
 *
 * Usage: node bench/speed-button-test.cjs
 */
const path = require('path');
const { pathToFileURL } = require('url');

// mse-hook.js imports '../custom-event-target' (a .ts file) without its extension.
require('./ts-resolve.cjs');

const { createReporter } = require('./harness.cjs');

const MODULE = pathToFileURL(path.resolve(__dirname, '../src/playback-speed.js')).href;
const SPEED = 'TRANSPORT_CONTROLS_BUTTON_TYPE_SPEED_BUTTON';
const OVERLAY = JSON.stringify({ openClientOverlayAction: { type: 'CLIENT_OVERLAY_TYPE_VIDEO_PLAYBACK_SPEED' } });

const { t, run } = createReporter();

const action = (renderer, type = SPEED) => ({ type, button: { buttonRenderer: renderer } });
const top = (actions) => ({ transportControls: { transportControlsRenderer: { actions } } });
const command = (a) => JSON.stringify(a.button.buttonRenderer.command);

run(async () => {
  const { enableSpeedButton } = await import(MODULE);
  t('the module loads without a window and exports enableSpeedButton', typeof enableSpeedButton === 'function');

  {
    const a = action({ isDisabled: true });
    const n = enableSpeedButton(top([a]));
    t('a disabled button with no command is switched on and opens the speed menu',
      n === 1 && a.button.buttonRenderer.isDisabled === false && command(a) === OVERLAY, `${n} ${JSON.stringify(a)}`);
  }

  // YouTube's own commands for a disabled button: none opens the speed menu.
  const theirs = {
    'a message that the speed is not available': { showUnavailableMessageCommand: { text: 'Not available' } },
    'another overlay': { openClientOverlayAction: { type: 'CLIENT_OVERLAY_TYPE_CAPTIONS_LANGUAGE' } },
    'an overlay with no type': { openClientOverlayAction: {} },
    'an empty overlay action': { openClientOverlayAction: null }
  };
  for (const [name, cmd] of Object.entries(theirs)) {
    const a = action({ isDisabled: true, command: cmd });
    const n = enableSpeedButton(top([a]));
    t(`a disabled button with ${name} gets the speed menu's command instead`,
      n === 1 && a.button.buttonRenderer.isDisabled === false && command(a) === OVERLAY, `${n} ${JSON.stringify(a)}`);
  }

  {
    const own = { openClientOverlayAction: { type: 'CLIENT_OVERLAY_TYPE_VIDEO_PLAYBACK_SPEED' }, clickTrackingParams: 'abc' };
    const a = action({ isDisabled: true, command: own });
    const n = enableSpeedButton(top([a]));
    t('a disabled button already opening the speed menu keeps its own command',
      n === 1 && a.button.buttonRenderer.isDisabled === false && a.button.buttonRenderer.command === own &&
      JSON.stringify(own) === JSON.stringify({ openClientOverlayAction: { type: 'CLIENT_OVERLAY_TYPE_VIDEO_PLAYBACK_SPEED' }, clickTrackingParams: 'abc' }),
      `${n} ${JSON.stringify(a)}`);
  }

  {
    // Beside a disabled one in the same response, which shows the call acts.
    const cmd = { showUnavailableMessageCommand: { text: 'Not available' } };
    const on = action({ isDisabled: false, command: cmd });
    const off = action({ isDisabled: true });
    const n = enableSpeedButton(top([on, off]));
    t('a button already switched on is left as YouTube sent it',
      n === 1 && JSON.stringify(on) === JSON.stringify(action({ isDisabled: false, command: { showUnavailableMessageCommand: { text: 'Not available' } } })) &&
      on.button.buttonRenderer.command === cmd && off.button.buttonRenderer.isDisabled === false && command(off) === OVERLAY,
      `${n} ${JSON.stringify([on, off])}`);
  }

  {
    const a = action({ isDisabled: true, command: { showUnavailableMessageCommand: {} } });
    const other = action({ isDisabled: true }, 'TRANSPORT_CONTROLS_BUTTON_TYPE_CAPTIONS');
    const n = enableSpeedButton({
      playerOverlays: {
        playerOverlayRenderer: {
          transportControls: {
            transportControlsRenderer: {
              bottomActions: [other, a], label: 'x'
            }
          }
        }
      }
    });
    t('under playerOverlays.playerOverlayRenderer too, and only the speed button',
      n === 1 && a.button.buttonRenderer.isDisabled === false && command(a) === OVERLAY &&
      other.button.buttonRenderer.isDisabled === true && other.button.buttonRenderer.command === undefined,
      `${n} ${JSON.stringify([other, a])}`);
  }

  {
    const response = {
      transportControls: {
        transportControlsRenderer: {
          actions: [action({ isDisabled: true }), action({ isDisabled: false }), null, action({ isDisabled: true }, 'OTHER')],
          bottomActions: [action({ isDisabled: true, command: { openClientOverlayAction: { type: 'X' } } })]
        }
      }
    };
    t('the return value counts the buttons switched on', enableSpeedButton(response) === 2);
    t('a second call finds none left to switch on', enableSpeedButton(response) === 0);
    t('no controls in the response: nothing', enableSpeedButton({}) === 0 && enableSpeedButton(null) === 0 &&
      enableSpeedButton({ playerOverlays: {} }) === 0);
  }
});
