/**
 * The info hash a magnet link names (`xt=urn:btih:<40 hex>`), in lower case,
 * or null. The AppView indexes a record only when its magnet's hash equals
 * the record's `infoHash`, so this is the hash the author signed. Keep the
 * pattern in step with MAGNET_BTIH_RE in backend/src/atproto/videoPost.ts.
 */
export function infoHashOf(magnetLink: string): string | null {
  const m = /[?&]xt=urn:btih:([0-9a-fA-F]{40})(?:&|$)/.exec(magnetLink);
  return m ? m[1].toLowerCase() : null;
}
