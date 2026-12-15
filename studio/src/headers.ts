// The headers of everything the studio answers: the one place they are
// defined. README.md, "頁面送的標頭", gives the reason for each.

/**
 * Sent with every answer.
 *
 *   - X-Content-Type-Options: an answer is read as the type it says.
 *   - Content-Security-Policy: same-origin style sheets, images and forms;
 *     the page cannot be framed. The confirmation and desk pages allow
 *     same-origin scripts; picture forms allow same-origin scripts and blob previews.
 *     The editor also allows same-origin connections.
 *   - Cache-Control: no cache keeps anything of it. A page shows an email.
 *   - Referrer-Policy: same-origin. A link on a page (the privacy statement)
 *     tells the site it leads to nothing; the studio's own forms carry
 *     their real `Origin`. With `no-referrer` a browser sends `Origin: null`
 *     with a form's POST even to this origin, and the studio refuses it
 *     (index.ts, `fromThisSite`).
 *   - Cross-Origin-Opener-Policy: a page that opened this one, or that this
 *     one opens, has no hold on it.
 *   - X-Robots-Tag: only the production guidelines may be indexed.
 */
export const GUIDELINES_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "Cache-Control": "no-store",
  "Referrer-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
};

export const STUDIO_HEADERS: Readonly<Record<string, string>> = { ...GUIDELINES_HEADERS, "X-Robots-Tag": "noindex" };
export const COPY_HEADERS: Readonly<Record<string, string>> = {
  ...STUDIO_HEADERS,
  "Content-Security-Policy": `${STUDIO_HEADERS["Content-Security-Policy"]}; script-src 'self'`,
};
export const PICTURE_FORM_HEADERS: Readonly<Record<string, string>> = {
  ...STUDIO_HEADERS,
  "Content-Security-Policy": `${COPY_HEADERS["Content-Security-Policy"]!.replace("img-src 'self'", "img-src 'self' blob:")}`,
};
// Trial pictures are local blobs. No form or connection can send them.
export const TRIAL_HEADERS: Readonly<Record<string, string>> = {
  ...STUDIO_HEADERS,
  "Content-Security-Policy": "default-src 'none'; style-src 'self'; img-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; script-src 'self'; connect-src 'none'; worker-src 'none'",
};
export const EDITOR_HEADERS: Readonly<Record<string, string>> = {
  ...PICTURE_FORM_HEADERS,
  "Content-Security-Policy": `${PICTURE_FORM_HEADERS["Content-Security-Policy"]}; connect-src 'self'`,
};

/** The name of the session's cookie. `__Host-`: a browser takes it only with `Secure`, `Path=/` and no `Domain`, so it is this host's alone, never a sibling domain's to set or to read. */
export const SESSION_COOKIE = "__Host-studio-session";

/** `Set-Cookie` for a new session of `token`, kept for `seconds`: not readable by a script, sent over HTTPS only, and not with a request another site makes but a link followed to the studio. */
export const sessionCookie = (token: string, seconds: number): string => `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;

/** `Set-Cookie` that takes the session's cookie away. */
export const NO_SESSION_COOKIE = `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

/** The session's token in a request's `Cookie`, if it is in a token's form (43 characters of base64url), or null. */
export function sessionTokenOf(request: Request): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at >= 0 && part.slice(0, at).trim() === SESSION_COOKIE) {
      const value = part.slice(at + 1).trim();
      return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
    }
  }
  return null;
}

/** Only the two interactive review lists can run this script and refresh their own forms. */
export function reviewListHeaders(origin: string, list: "/admin/designers" | "/admin/registrations") {
  const base = origin + list;
  const actions = list === "/admin/designers" ? `${base}/disable` : `${base}/confirm ${base}/reject`;
  return {
    ...STUDIO_HEADERS,
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": `${STUDIO_HEADERS["Content-Security-Policy"]}; script-src ${origin}/admin/review.js; connect-src ${base} ${actions}`,
  };
}
