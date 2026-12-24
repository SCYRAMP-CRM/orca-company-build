// Pure word rules for Listen and Done, shared by the session and the local recogniser.
const REAL_DONE = /\bdone\b/i
const DONE_LIKE = /\b(?:done|dunn?|don)\b/gi

/** A trailing run of Done-like words is Done when it holds a real "done", or when it is three or
 *  more long ("dun dun dun dun", a fast "Done done done done done"). Two near-misses ("dun dun",
 *  "Don Dunn") are not. */
export function doneLikeRun(run: string): boolean {
  return REAL_DONE.test(run) || (run.match(DONE_LIKE)?.length ?? 0) >= 3
}
