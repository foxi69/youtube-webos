let url = '';

/**
 * The address a blocked XMLHttpRequest gets instead of its own: it answers 200 with nothing, so the
 * caller goes on as if its request had arrived. Not data:text/plain, which can fail on webOS 3 to
 * 5.
 */
export function emptyUrl() {
  return url || (url = URL.createObjectURL(new Blob([])));
}
