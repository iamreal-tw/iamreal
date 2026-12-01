// Adds one line to a public file of the data bucket that is only ever added
// to: the file of when taking card proofs was stopped (card-proofs-switch.ts)
// and the list file of faces (faces.ts). Whoever calls writes the line
// first and changes what it keeps only once the line is written, so nothing
// changes without its line.
//
// - The file is written only over the object that was read, with the old
//   lines as they were (`onlyIf`), or only if there is still none.
// - A write that fails or whose answer does not come may have been done all
//   the same, so the file is read again: if the line is its last, it was
//   written. Only when the write is done after that reading too (the bucket
//   answers neither in time) can the file have a line for a change that did
//   not happen; whoever asked tries again, and the later of two lines alike
//   is when it did.

/** How long a read or a write of the bucket is waited for. */
const BUCKET_MS = 10_000;

/** `work`, or an error if it does not end in BUCKET_MS. */
export async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("no answer in time")), BUCKET_MS)))]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Adds `line` (which ends in a line feed) to the file `key` of `bucket`,
 * written with `httpMetadata`. Returns null when the line is the file's
 * last, or the error that kept it from being written.
 */
export async function appendLine(bucket: R2Bucket, key: string, line: string, httpMetadata: R2HTTPMetadata): Promise<Error | null> {
  try {
    const old = await inTime(bucket.get(key));
    const before = old === null ? "" : await inTime(old.text());
    // Written only over the object that was read, or only if there is still none.
    const onlyIf = old === null ? new Headers({ "If-None-Match": "*" }) : { etagMatches: old.etag };
    const written = await inTime(bucket.put(key, before + line, { httpMetadata, onlyIf }));
    if (written === null) throw new Error("the file changed in between");
    return null;
  } catch (e) {
    try {
      const file = await inTime(bucket.get(key));
      if (file !== null && (await inTime(file.text())).endsWith(line)) return null;
    } catch {
      // Not read either: not written, as far as anyone can tell.
    }
    return e instanceof Error ? e : new Error("unknown");
  }
}
