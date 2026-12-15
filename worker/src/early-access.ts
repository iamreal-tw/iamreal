// The early-access switch (#1759; docs/api/card-proof.md, "Early access";
// docs/early-access.md): for a time before the public launch, only a
// request that carries one of a few shared codes may start or submit a
// card proof. The maintainer turns it on by setting the secret
// `EARLY_ACCESS_CODES` and off by clearing it: no deploy, no app release.
//
// The secret is the codes with a comma between them; the space around each
// is not part of it, and an empty one is none. No code at all, the secret
// absent or empty, is the switch off. A code is compared as it is written,
// letter case included.
//
// The code a request carries is never kept or written anywhere: not in the
// proof log, the connection log, the counts, nor a line of the live log.
// It is read here, compared, and dropped.

/** The name of the secret that holds the codes. */
export const EARLY_ACCESS_SETTING = "EARLY_ACCESS_CODES";

/** The header a request carries its code in. */
export const EARLY_ACCESS_HEADER = "Early-Access-Code";

/** The requests that need a code while the switch is on: the challenge and the submission of a card proof. */
export const NEEDS_EARLY_ACCESS: ReadonlySet<string> = new Set(["/api/v1/challenges", "/api/v1/records"]);

/** The codes of the environment, in the order the secret has them; empty when the switch is off. */
export function earlyAccessCodesOf(env: object): readonly string[] {
  const value: unknown = (env as Record<string, unknown>)[EARLY_ACCESS_SETTING];
  if (typeof value !== "string") return [];
  return value.split(",").map((c) => c.trim()).filter((c) => c !== "");
}

/** Whether the switch is on (`config`'s `early_access`). */
export const earlyAccessOn = (env: object): boolean => earlyAccessCodesOf(env).length > 0;

const sha256 = async (text: string): Promise<Uint8Array> => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

/**
 * Whether `request` may go on: the switch is off, or the request carries
 * one of the codes. The comparison takes the same time whichever code, if
 * any, matches and wherever two differ: the SHA-256 of the code sent is
 * compared with the SHA-256 of every code, each byte of each, with no early
 * end.
 */
export async function earlyAccessAllows(env: object, request: Request): Promise<boolean> {
  const codes = earlyAccessCodesOf(env);
  if (codes.length === 0) return true;
  const sent = await sha256((request.headers.get(EARLY_ACCESS_HEADER) ?? "").trim());
  let matched = 0;
  for (const code of codes) {
    const want = await sha256(code);
    let diff = 0;
    for (let i = 0; i < want.length; i++) diff |= want[i]! ^ sent[i]!;
    matched |= diff === 0 ? 1 : 0;
  }
  // No header is the empty code, which no code is.
  return matched === 1;
}
