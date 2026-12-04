// What the studio's forms send, read: the form itself, an email in its one
// spelling, a line a designer typed. Nothing here knows of a route.

/** The largest form read, in bytes: three fields, the link the longest. */
const MAX_FORM_BYTES = 4096;

/** Room for what a form with a file says besides the file: its own lines. */
const FILE_FORM_BYTES = 4096;

/** A request's body, or null if it is larger than `most`: no more than that and one piece as it came are read of it, whatever length it says it has or says nothing of. */
async function bodyUpTo(request: Request, most: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = request.headers.get("Content-Length");
  if (declared !== null && !(Number(declared) <= most)) return null;
  if (request.body === null) return new Uint8Array();
  const reader = request.body.getReader();
  const pieces: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > most) {
      await reader.cancel();
      return null;
    }
    pieces.push(value);
  }
  const body = new Uint8Array(length);
  let at = 0;
  for (const piece of pieces) {
    body.set(piece, at);
    at += piece.length;
  }
  return body;
}

const isOf = (request: Request, type: string): boolean => (request.headers.get("Content-Type") ?? "").toLowerCase().startsWith(type);

/** The form a page sent, or null if it is too large or not a form. */
export async function formOf(request: Request): Promise<URLSearchParams | null> {
  if (!isOf(request, "application/x-www-form-urlencoded")) return null;
  const body = await bodyUpTo(request, MAX_FORM_BYTES);
  return body === null ? null : new URLSearchParams(new TextDecoder().decode(body));
}

/**
 * The file `name` of the form a page sent, `most` bytes at the most;
 * `no_file` when none was chosen, `too_large` for a larger one, and null for
 * what is not such a form.
 */
export async function fileOf(request: Request, name: string, most: number): Promise<Uint8Array | "no_file" | "too_large" | null> {
  if (!isOf(request, "multipart/form-data")) return null;
  const body = await bodyUpTo(request, most + FILE_FORM_BYTES);
  if (body === null) return "too_large";
  let file: unknown;
  try {
    file = (await new Response(body, { headers: { "Content-Type": request.headers.get("Content-Type")! } }).formData()).get(name);
  } catch {
    return null;
  }
  if (file === null || typeof file === "string" || (file as Blob).size === 0) return "no_file";
  return (file as Blob).size > most ? "too_large" : new Uint8Array(await (file as Blob).arrayBuffer());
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
