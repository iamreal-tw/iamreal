// The headers of everything the site sends that is not the API's: the one
// place they are defined. README.md, "頁面送的標頭", gives the reason for
// each; the API's are in api.ts. They are the Go backend's
// (e159ab9:server/headers.go, e159ab9:server/visitor.go), word for word.
//
// The Worker sends the ones of the pages it makes (visitor.ts). The files
// (the card proof page's, the style sheet) are sent by Static Assets, past
// the Worker's code, with the headers of site/_headers, which
// scripts/site-files.ts writes from the values here.
import type { ProofLog as ProofLogKind } from "iamreal-protocol/scope.ts";
import { PROVING_KEY_ORIGINS } from "iamreal-protocol/circuits.ts";

/** Sent with every response. */
export const EVERY_RESPONSE: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
};

/**
 * Sent with the visitors' pages and their style sheet, besides
 * EVERY_RESPONSE (the style sheet's by site/_headers).
 *
 *   - Content-Security-Policy: no script at all; the style sheet, the
 *     headings' typeface and images of this origin; frames from https://www.threads.com only (the profile
 *     on the page of a card); forms sent to this origin only (the lookup box
 *     of the proof log page); the page cannot be framed.
 *   - Referrer-Policy: a link on a page tells the site it leads to nothing
 *     of the page's address, which has a short ID in it.
 *   - Cross-Origin-Opener-Policy: a page that opened this one, or that this
 *     one opens, has no hold on it.
 *   - No Cross-Origin-Embedder-Policy and no Document-Isolation-Policy: the
 *     Threads frame would be blocked.
 */
export const VISITOR_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; frame-src https://www.threads.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/**
 * Sent with a store's badge, on the app domain (app-domain.ts) and on the
 * site (visitor.ts), besides EVERY_RESPONSE. The stores' SVGs hold their
 * colours in a style element or in style attributes, which the pages' policy
 * would refuse, and may not be changed. Nothing else is allowed, and the
 * page's own policy stays as it is. A cache keeps a badge an hour.
 */
export const STORE_BADGE_HEADERS: Readonly<Record<string, string>> = {
  "Content-Type": "image/svg+xml",
  "Cache-Control": "public, max-age=3600",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
};

/**
 * VISITOR_HEADERS with scripts of this origin (`script-src 'self'`) and
 * requests to this origin (`connect-src 'self'`): for the pages that load a
 * script of this site, which is every visitor's page the Worker makes but
 * the ones that say a thing is not there or that there were too many
 * requests. Each loads the counts' script (/count.js, ADR-0032), which
 * sends its counts to this origin's `POST /api/v1/counts`; some the copy
 * buttons' too (/faq, /verify, /hang/<short ID>), or the player of the
 * demonstration (/hang, /hang/<short ID>), or the script of 更多 (/proof-log),
 * which asks this origin for the next records. Only scripts of this origin,
 * which are files of site/: no inline script, no other site's. A
 * request only to this origin: a script, of this site or any other, can
 * send nothing anywhere else. The Go backend's `scriptPageHeaders`, with
 * `connect-src` added.
 */
export const SCRIPT_PAGE_HEADERS: Readonly<Record<string, string>> = {
  ...VISITOR_HEADERS,
  "Content-Security-Policy": VISITOR_HEADERS["Content-Security-Policy"]!.replace("default-src 'none'; ", "default-src 'none'; script-src 'self'; connect-src 'self'; "),
};

/**
 * Defaults for everything the admin answers (src/admin/; ADR-0041, "後台本身的
 * 攻擊面"), besides EVERY_RESPONSE: what a stranger wrote is on its pages, so
 * they are as strict as the visitors' and stricter.
 *
 *   - Content-Security-Policy: no script at all, inline or not; the admin's
 *     style sheet and images of this origin only, nothing of another site;
 *     forms sent to this origin only; the page cannot be framed.
 *   - Cache-Control: no cache keeps anything of it, but the thumbnails of the
 *     faces (ADMIN_THUMBNAIL_CACHE).
 *   - Referrer-Policy: same-origin. A link on a page (an issue on GitHub)
 *     tells the site it leads to nothing of the page's address; the admin's
 *     own forms carry its real `Origin`. With `no-referrer` a browser sends
 *     `Origin: null` with a form's POST even to this origin (the Fetch
 *     standard, "append a request `Origin` header"), and the admin refuses it
 *     (src/admin/index.ts, `fromThisSite`; #644).
 *   - Cross-Origin-Opener-Policy: a page that opened this one, or that this
 *     one opens, has no hold on it.
 *   - X-Robots-Tag: not to be listed, on either site.
 */
export const ADMIN_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "Cache-Control": "no-store",
  "Referrer-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "X-Robots-Tag": "noindex",
};

/**
 * Each interactive page names just its own script and data path, including
 * the local test port. The page that lists a face again runs the faces'
 * script to draw its form, which posts it, and reads no data.
 */
export function workspaceHeaders(origin: string, page: "accounts" | "faces" | "face-settings" | "face-list" | "face-relist" | "feedback"): Record<string, string> {
  const script = page === "face-list" || page === "face-relist" ? "faces" : page;
  const data = page === "faces" ? "history" : page === "face-list" ? "list" : "data";
  // The settings' page also sends each setting kept apart from its draft (admin-ui/arrangement-settings.tsx), and no other.
  const connect = page === "feedback" ? `${origin}/admin/feedback ${origin}/admin/feedback/`
    : page === "face-settings" ? ["data", "category/submissions", "default"].map((p) => `${origin}/admin/face-settings/${p}`).join(" ")
    : `${origin}/admin/${script}/${data}`;
  const policy = ADMIN_HEADERS["Content-Security-Policy"]!;
  return {
    ...ADMIN_HEADERS,
    "Content-Security-Policy": `${page === "face-list" ? policy.replace("img-src 'self'", "img-src 'self' blob:") : policy}; script-src ${origin}/admin/${script}/app.js${page === "face-relist" ? "" : `; connect-src ${connect}`}`,
  };
}

/**
 * The data domain of each kind of proof log (ADR-0027, ADR-0028): where its
 * public files are downloaded from, the CRL archive the card proof page
 * reads among them. The page's build names the same one (web/README.md,
 * "資料網域").
 */
export const DATA_ORIGINS: Readonly<Record<ProofLogKind, string>> = { production: "https://data.iamreal.tw", test: "https://test-data.iamreal.tw" };

/**
 * The admin's domain of each kind of proof log's site (ADR-0041; the setting
 * `ADMIN`, src/admin/setting.ts, which the check of a deploy build holds to
 * it): where site/_headers sends ADMIN_SITE_FILE_HEADERS.
 */
export const ADMIN_HOSTS: Readonly<Record<ProofLogKind, string>> = { production: "admin.iamreal.tw", test: "test-admin.iamreal.tw" };

/**
 * Sent, by site/_headers, with every file of Static Assets that is asked for
 * on the admin's domain, besides the file's own: Static Assets does not tell
 * one domain from another, so the card proof page and the visitors' files
 * are there too, past the Worker (README.md, "管理後台"). `sandbox` makes a
 * page among them run no script and have an origin of its own, not the
 * admin's: nothing on the admin's domain but the admin's pages, which have
 * no script, can use a maintainer's login there.
 */
export const ADMIN_SITE_FILE_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": "sandbox",
};

/**
 * Sent with every file of the card proof page (/proof and under /proof/) of
 * a site of that kind of proof log, besides EVERY_RESPONSE: the pages, their
 * scripts, workers and WASM. Static Assets sends them,
 * by site/_headers; nothing of the Worker's code does. The page may connect
 * to its own origin and to its data and proving key domains.
 * web/docs/page-headers.md explains each
 * and quotes both policies; a test checks that what is sent is what it
 * quotes (test/proof-files.test.ts).
 */
export function proofPageHeaders(kind: ProofLogKind): Readonly<Record<string, string>> {
  return {
    "Content-Security-Policy": `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self' ${DATA_ORIGINS[kind]} ${PROVING_KEY_ORIGINS[kind]}; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  };
}

/**
 * Sent with all of the above on a test log's site: no page of it, and no
 * file of it, is to be listed by a search engine (ADR-0028). The pages say
 * the same in a <meta> of their own.
 */
export const TEST_SITE_HEADERS: Readonly<Record<string, string>> = {
  "X-Robots-Tag": "noindex",
};

/**
 * The Cache-Control of the visitors' files: the style sheet, the copy
 * buttons' script and the headings' typeface (site/_headers): asked for again every time they
 * are used, by their ETag, so that a page never has a subset older than
 * its words.
 */
export const VISITOR_FILE_CACHE = "no-cache";

/**
 * How long a page that shows the proof log may be kept by a cache: 60 seconds,
 * whether it found what was asked for or not (ADR-0026).
 */
export const PROOF_LOG_PAGE_CACHE_SECONDS = 60;
export const PROOF_LOG_PAGE_CACHE = `public, max-age=${PROOF_LOG_PAGE_CACHE_SECONDS}`;
export const PROOF_LOG_PAGE_REVALIDATE = `${PROOF_LOG_PAGE_CACHE}, must-revalidate`;

/**
 * The one answer of the admin that is kept, by the maintainer's own browser
 * and for a day: the thumbnail of a face (src/admin/index.ts). A page has one
 * of every face, and each button loads the page again. The face of a code
 * never has another picture, and the picture is in the public data bucket:
 * what is kept is nobody's secret.
 */
export const ADMIN_THUMBNAIL_CACHE = "private, max-age=86400";

/**
 * The admin's style sheets and scripts (src/admin/assets.ts), kept by the
 * maintainer's own browser for as long as it likes: the address names the
 * version, and a deploy that changes one changes its address. The code of the
 * admin's pages is in the public repository; no case is in it.
 */
export const ADMIN_ASSET_CACHE = "private, max-age=31536000, immutable";
