// A Set rather than an own-property check: Object.hasOwn needs Chrome 93,
// and the oldest TVs have Chrome 38.
const LOCKUP_VIDEO_TYPES = new Set([
  'LOCKUP_CONTENT_TYPE_VIDEO',
  'LOCKUP_CONTENT_TYPE_MUSIC',
  'LOCKUP_CONTENT_TYPE_SHORT'
]);
const NON_VIDEO_TILE_RE = /PLAYLIST|MIX|CHANNEL/;

/** Whether a lockupViewModel is a video: in the search results songs and music videos have a type of their own (webOS 26, 2026-12-22). */
export const isVideoLockup = (lockup) => /^LOCKUP_CONTENT_TYPE_(?:VIDEO|MUSIC)$/.test(lockup.contentType);

function commandVideoId(command) {
  if (!command) return null;
  const watch = command.watchEndpoint && command.watchEndpoint.videoId;
  const reel = command.reelWatchEndpoint && command.reelWatchEndpoint.videoId;
  const id = watch || reel;
  return typeof id === 'string' ? id : null;
}

function idFromTile(data) {
  if (!data || (typeof data.contentType === 'string' && NON_VIDEO_TILE_RE.test(data.contentType))) return null;
  return commandVideoId(data.onSelectCommand);
}

function idFromLockup(data) {
  if (!data || !LOCKUP_VIDEO_TYPES.has(data.contentType)) return null;
  const contentId = data.contentId;
  if (typeof contentId !== 'string') return null;
  const context = data.rendererContext;
  const command = context && context.commandContext && context.commandContext.onTap &&
    context.commandContext.onTap.innertubeCommand;
  const commandId = commandVideoId(command);
  return commandId && commandId !== contentId ? null : contentId;
}

/** Accepts the inner renderer payload used by DOM cards or a JSON response item. */
export function extractAiVideoId(data) {
  if (!data) return null;
  if (data.lockupViewModel) return idFromLockup(data.lockupViewModel);
  if (data.tileRenderer) return idFromTile(data.tileRenderer);
  if (data.contentType && LOCKUP_VIDEO_TYPES.has(data.contentType)) return idFromLockup(data);
  if (data.contentType || data.onSelectCommand) return idFromTile(data);
  // An entry of the Shorts player's list.
  return commandVideoId(data.command);
}
