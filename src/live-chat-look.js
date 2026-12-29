/**
 * The live chat over a stream: its side, its size and the background of its
 * messages. Each choice other than YouTube's own is a class on <html>, for
 * live-chat-look.css.
 */
import { configRead, configAddChangeListener } from './config.js';
import './live-chat-look.css';

const CLASSES = {
  liveChatSide: { left: 'foxtended-chat-left' },
  liveChatSize: { 80: 'foxtended-chat-80', 65: 'foxtended-chat-65' },
  liveChatBackground: { faint: 'foxtended-chat-faint' }
};

Object.keys(CLASSES).forEach((key) => {
  const classes = CLASSES[key];
  const apply = () => Object.keys(classes).forEach((value) => {
    document.documentElement.classList.toggle(classes[value], configRead(key) === value);
  });
  configAddChangeListener(key, apply);
  apply();
});
