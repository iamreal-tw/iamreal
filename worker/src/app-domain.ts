// The app domain (ADR-0036; GLOSSARY.md, "app 網域"; README.md, "app 網域"):
// a second custom domain of the same Worker, whose every address opens the
// phone apps. A phone's system reads two files from it to know which apps may
// open it: Android's App Links /.well-known/assetlinks.json, iOS's Universal
// Links /.well-known/apple-app-site-association. Both are made from the
// environment's setting `APP_DOMAIN` (wrangler.jsonc; app-domain-setting.ts), never kept as files:
// Static Assets would send a file on every domain of the Worker, the test
// site's too.
//
//   /.well-known/assetlinks.json                 the apps and their signing keys
//   /.well-known/apple-app-site-association      the apps, by team and identifier
//   anything else under /.well-known/            404
//   /admin and anything under /admin/            404, before this module runs: the
//                                                admin's paths (src/admin/), which
//                                                are on the admin's domain only
//   /store-badges/<store>.svg                    the stores' official badges on the no-app page
//   /faces/<code> of a listed face               the no-app page with this face's name
//   anything else                               the general no-app page
//
// The apps can preselect a listed face from its path (#1050). The browser
// fallback only reads the public face list. Nothing here asks the proof log,
// writes anything or counts anything. The files of Static Assets
// (wrangler.jsonc, "assets") are sent on this domain too, as on any other,
// without the Worker: the page's style sheet, typeface and icon are among
// them.
import { type AppDomain, appDomainProblem, appleAppSiteAssociation, assetLinks } from "./app-domain-setting.ts";
import type { CardFaces } from "./card-faces.ts";
import { isFaceCode } from "./face-list.ts";
import { EVERY_RESPONSE, TEST_SITE_HEADERS, VISITOR_HEADERS } from "./headers.ts";
import type { Site } from "./pages/layout.ts";
import { noAppPage } from "./pages/no-app.ts";
import { proofLogSettingsOf } from "./settings.ts";
import { STORE_BADGES } from "./store-badges.ts";

/** The setting as it is, or undefined for none (absent, or null). */
const settingOf = (env: Env): unknown => (env as { APP_DOMAIN?: unknown }).APP_DOMAIN ?? undefined;

/** The host public pages can link to, if this environment has a valid app domain. */
export function configuredAppDomainHost(env: Env): string | null {
  const setting = settingOf(env);
  return appDomainProblem(setting) === null ? (setting as AppDomain).host : null;
}

/**
 * Whether a request to `hostname` is for the app domain: the setting names
 * that host. Read before the setting's form is checked, so that a setting
 * that is wrong takes down the app domain only, never the site.
 */
export function isAppDomainHost(env: Env, hostname: string): boolean {
  const setting = settingOf(env);
  return typeof setting === "object" && setting !== null && (setting as { host?: unknown }).host === hostname;
}

/** How long a cache may keep what the app domain answers: an hour. Apple's CDN and a phone keep the files longer by themselves. */
export const APP_DOMAIN_CACHE = "public, max-age=3600";

/**
 * The policy of a badge's own answer: the stores' SVGs colour themselves with
 * style attributes, which the pages' policy would refuse, and may not be
 * changed. Sent for the badge alone; the page's policy stays as it is.
 */
const BADGE_CSP = "default-src 'none'; style-src 'unsafe-inline'";

/**
 * Answers a request to the app domain (`isAppDomainHost`). The test log's
 * site says noindex here too; the production site's page asks not to be
 * indexed in its own markup. A setting that is not right answers 500 and
 * says so in one line, with nothing of the request.
 */
export async function appDomain(request: Request, env: Env, faces: Pick<CardFaces, "listed">): Promise<Response> {
  const { pathname } = new URL(request.url);
  let site: Site | null = null;
  let d: AppDomain;
  try {
    const settings = proofLogSettingsOf(env);
    site = { testProofLogClearedOn: settings.testProofLogClearedOn, host: settings.siteHost };
    const setting = settingOf(env);
    const problem = appDomainProblem(setting);
    if (problem !== null) throw new Error(problem);
    d = setting as AppDomain;
  } catch (e) {
    console.error(JSON.stringify({ event: "internal_error", page: "app_domain", where: "settings", error: e instanceof Error ? e.name : "unknown" }));
    // With settings that cannot be read, nothing says this is not a test log's site (as visitor.ts).
    const test = site === null || site.testProofLogClearedOn !== null ? TEST_SITE_HEADERS : {};
    return new Response(request.method === "HEAD" ? null : "internal error\n", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...EVERY_RESPONSE, ...test } });
  }
  const clearedOn = site.testProofLogClearedOn;
  const answer = (status: number, headers: Record<string, string>, body: string): Response =>
    new Response(request.method === "HEAD" ? null : body, { status, headers: { ...headers, ...EVERY_RESPONSE, ...(clearedOn !== null ? TEST_SITE_HEADERS : {}) } });
  if (request.method !== "GET" && request.method !== "HEAD") return answer(405, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", Allow: "GET, HEAD" }, "method not allowed\n");
  const json = (body: string): Response => answer(200, { "Content-Type": "application/json", "Cache-Control": APP_DOMAIN_CACHE }, body);
  if (pathname === "/.well-known/assetlinks.json") return json(assetLinks(d));
  if (pathname === "/.well-known/apple-app-site-association") return json(appleAppSiteAssociation(d));
  if (pathname === "/.well-known" || pathname.startsWith("/.well-known/")) return answer(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": APP_DOMAIN_CACHE }, "not found\n");
  const badge = STORE_BADGES.get(pathname);
  if (badge !== undefined) return answer(200, { "Content-Type": "image/svg+xml", "Cache-Control": APP_DOMAIN_CACHE, "Content-Security-Policy": BADGE_CSP }, badge);
  const faceCode = pathname.startsWith("/faces/") ? pathname.slice("/faces/".length) : null;
  const facePath = !request.url.includes("?") && isFaceCode(faceCode);
  const listed = facePath ? await faces.listed(faceCode).catch(() => null) : null;
  const face = facePath && listed !== null ? { code: faceCode, name: listed.listed.name } : null;
  // A face can appear in or disappear from the list while this link still exists.
  const cache = facePath ? "no-store" : APP_DOMAIN_CACHE;
  return answer(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": cache, ...VISITOR_HEADERS }, noAppPage(site, face));
}
