// What the studio's forms send, read: the form itself, an email in its one
// spelling, a line a designer typed. Nothing here knows of a route.

/** The largest form read, in bytes, unless its route says otherwise: three fields, the link the longest. */
const MAX_FORM_BYTES = 4096;

/** Room for what a form with a file says besides the file: its own lines. */
const FILE_FORM_BYTES = 4096;

/** A request's body, or null if it is larger than `most`, whatever length it says it has or says nothing of. Read into one piece of memory, of no more than `most` bytes. */
async function bodyUpTo(request: Request, most: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = request.headers.get("Content-Length");
  if (declared !== null && !(Number(declared) <= most)) return null;
  if (request.body === null) return new Uint8Array();
  const body = new Uint8Array(declared === null ? most : Number(declared));
  let length = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return body.subarray(0, length);
    if (length + value.length > body.length) {
      await reader.cancel();
      return null;
    }
    body.set(value, length);
    length += value.length;
  }
}

const isOf = (request: Request, type: string): boolean => (request.headers.get("Content-Type") ?? "").toLowerCase().startsWith(type);

/** The form a page sent, or null if it is larger than `most` bytes or not a form. */
export async function formOf(request: Request, most = MAX_FORM_BYTES): Promise<URLSearchParams | null> {
  if (!isOf(request, "application/x-www-form-urlencoded")) return null;
  const body = await bodyUpTo(request, most);
  return body === null ? null : new URLSearchParams(new TextDecoder().decode(body));
}

export interface PictureUpload {
  readonly picture: Uint8Array;
  readonly series: string | null;
  readonly seriesName: string;
}

/** A bounded multipart upload with its optional draft series fields. */
export async function pictureUploadOf(request: Request, most: number, withSeries: boolean): Promise<PictureUpload | "no_file" | "too_large" | "series" | "series_name" | null> {
  if (!isOf(request, "multipart/form-data")) return null;
  const body = await bodyUpTo(request, most + FILE_FORM_BYTES);
  if (body === null) return "too_large";
  let form: FormData;
  try {
    form = await new Response(body, { headers: { "Content-Type": request.headers.get("Content-Type")! } }).formData();
  } catch {
    return null;
  }
  const file = form.get("picture");
  if (file === null || typeof file === "string" || file.size === 0) return "no_file";
  if (file.size > most) return "too_large";
  const series = withSeries ? form.get("series") : null;
  const name = withSeries ? form.get("series_name") : null;
  if ((series !== null && (typeof series !== "string" || series.length > FILE_FORM_BYTES))
      || (withSeries && form.getAll("series").length > 1)) return "series";
  if ((name !== null && (typeof name !== "string" || name.length > FILE_FORM_BYTES))
      || (withSeries && form.getAll("series_name").length > 1)) return "series_name";
  return { picture: new Uint8Array(await file.arrayBuffer()), series, seriesName: name?.trim() ?? "" };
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

/** What a maintainer typed in a field of several lines, trimmed, its line breaks each one `\n`; null if it is empty, longer than `most` characters, or holds another control character. */
export function linesOf(typed: string | null, most: number): string | null {
  const lines = (typed ?? "").replace(/\r\n?/g, "\n").replaceAll("\t", " ").trim();
  return lines !== "" && [...lines].length <= most && !/[^\P{Cc}\n]/u.test(lines) ? lines : null;
}
