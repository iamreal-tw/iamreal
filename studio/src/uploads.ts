// How many uploads one copy of the Worker works on at a time. Cloudflare
// gives each 128 MB for all it answers at once, and an upload takes up to
// about 50 of them: the file, as it came and as it is read, its pixels and
// the pictures made of them. One more is not made to wait (a request cannot
// wait for another's in a Worker: that one may be gone, and never say it is
// done); the page says to try again.

/** The most uploads at once. */
export const UPLOADS_AT_ONCE = 2;
/** How long an upload counts at the most, in milliseconds. One whose request was cut off never says it is done. */
export const UPLOAD_LONGEST = 120_000;

export class Uploads {
  readonly #since = new Set<{ readonly time: number }>();

  /** Counts an upload that starts at `time`: what to call when it is done, or null if there are UPLOADS_AT_ONCE already. */
  start(time: number): (() => void) | null {
    for (const upload of this.#since) if (time - upload.time >= UPLOAD_LONGEST) this.#since.delete(upload);
    if (this.#since.size >= UPLOADS_AT_ONCE) return null;
    const upload = { time };
    this.#since.add(upload);
    return () => this.#since.delete(upload);
  }
}
