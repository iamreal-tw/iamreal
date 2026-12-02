// What the studio's forms send, read: the form itself, an email in its one
// spelling, a line a designer typed. Nothing here knows of a route.

/** The largest form read, in bytes: three fields, the link the longest. */
const MAX_FORM_BYTES = 4096;

/**
 * The form a page sent, or null if it is too large or not a form. No more
 * than MAX_FORM_BYTES and one byte are read of a body, whatever length it
 * says it has or says nothing of.
 */
export async function formOf(request: Request): Promise<URLSearchParams | null> {
  if (!(request.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return null;
  const declared = request.headers.get("Content-Length");
  if (declared !== null && !(Number(declared) <= MAX_FORM_BYTES)) return null;
  if (request.body === null) return new URLSearchParams();
  const reader = request.body.getReader();
  const read = new Uint8Array(MAX_FORM_BYTES + 1);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > MAX_FORM_BYTES) {
      await reader.cancel();
      return null;
    }
    read.set(value, length);
    length += value.length;
  }
  return new URLSearchParams(new TextDecoder().decode(read.subarray(0, length)));
}

/** An email as the studio takes one: a name, an @ and a domain of two labels or more, 254 characters at most, nothing a header or a line of a mail could be broken with. */
const EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** The one spelling of an email a form sent (trimmed, lowercase), or null if it is not one: an account, a code and a day's count are each the email's in this spelling. */
export function emailOf(typed: string | null): string | null {
  const email = (typed ?? "").trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

/** A line a designer typed, trimmed, or null if it is empty, longer than `most` characters, or holds a control character or a line break. */
export function lineOf(typed: string | null, most: number): string | null {
  const line = (typed ?? "").trim();
  return line !== "" && [...line].length <= most && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(line) ? line : null;
}
