let url = '';

/**
 * The address a blocked XMLHttpRequest gets instead of its own: it answers 200 with nothing, so the
 * caller goes on as if its request had arrived. Not data:text/plain, which fails instead (and
 * a caller may try again): always on webOS 3, and with a request header set on webOS 4 and 5.
 */
export function emptyUrl() {
  return url || (url = URL.createObjectURL(new Blob([])));
}
