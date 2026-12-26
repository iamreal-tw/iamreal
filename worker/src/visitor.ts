// What the Worker serves that is not the API: the visitors' pages, the Go
// backend's (e159ab9:server/visitor.go), moved as they were.
//
//   /                 the home page (design/copy/home.md)
//   /p/…              the page of a card (design/copy/proof-page.md)
//   /p/…/card.png     the link preview's image of a card, a PNG
//                     (proof-page.md, section 7, 預覽圖; pages/card-image.ts)
//   /faces           the gallery (design/copy/browse-faces.md)
//   /faces/…         the page of a card face (design/copy/face-page.md)
//   /designers/…     the portfolio of a designer (design/copy/designer-page.md)
//   /face-img/….png   the picture of a card's face, as the page of a card
//                     shows it (faces.ts; README.md, "卡面的清單"), its
//                     thumbnail, as the list of faces gives it (api.ts),
//                     and the part of it a small card shows (the home page
//                     and /why, pages/example-faces.ts)
//   /store-badges/….svg the stores' official badges on the page of a card
//                     face (store-badges.ts)
//   /threads/@…       the page of a Threads account (design/copy/account-page.md)
//   /threads/@…/settings prepares a message for the owner (design/copy/account-owner-settings.md)
//   /proof-log           the proof log page (design/copy/proof-log-page.md)
//   /faq              the FAQ (design/copy/faq.md)
//   /verify           how to verify the proof log (design/copy/verify.md)
//   /check            how to check a proof (design/copy/check.md)
//   /prepare          what a card proof needs (design/copy/prepare.md)
//   /terms            the terms of use (design/copy/terms.md)
//   /privacy          the privacy statement (design/copy/privacy/)
//   /developers       for developers (design/copy/developers.md)
//   /why              why a proof (design/copy/why.md)
//   /how              how it works (design/copy/how.md)
//   /llms.txt         for AI assistants, plain text, not a page and not
//                     counted (design/copy/developers.md, llms.txt)
//   /feedback         the feedback page (design/copy/feedback.md), which
//                     is not counted (ADR-0041) and loads its form's script
//   /hang, /hang/…    hanging a proof on a profile (design/copy/hang.md)
//   anything else     the page for what is not there
//                     (design/copy/not-found.md), with 404
//
// A network that asked for too many pages in a minute gets, in place of any
// of them, the page that says so (design/copy/too-many-requests.md), with
// 429 and Retry-After (rate-limit.ts; ADR-0026).
//
// The pages are made here, from what `PageData` answers (page-data.ts).
// Every page here that is there (200) loads the counts' script (/count.js,
// ADR-0032), which sends which page it is, and on the page of a card its
// short ID, from its <script> element: the HTML is still the same for
// everyone. The pages that say a thing is not there, the one that says
// there were too many requests, and the feedback page load none.
//
// Their style sheet (/pages.css), the counts' script (/count.js), the copy
// buttons' script that /faq, /verify and /hang/… load (/copy.js), the player of the demonstration that /hang and
// /hang/… load (/demo.js), the script of the deck of cards that the home page loads (/deck.js), the script of 更多 that /proof-log loads (/more.js), the feedback form's script that /feedback loads (/feedback.js) and the card proof page (/proof and everything
// under it) are not: they are files of Static Assets, which
// sends them itself, and a request for one of those paths does not run the
// Worker at all (wrangler.jsonc, "assets"; README.md, "Static Assets"). The
// Worker has no binding to read those files by.
//
// Every page takes GET and HEAD only and sets no cookie. A page is made from
// the request's method and path, and the query of /proof-log. Nothing is
// written for a request that is answered, but one line when / or /why is
// answered without the list of faces (`facesOfExamples`), and one when the
// per-IP limit cannot be asked (rate-limit.ts); when the back end
// itself fails, one line says which kind of page and where, never the short
// ID, the account or anything else of the address.
import { now } from "#target";
import type { PAGES } from "iamreal-protocol/counts.ts";
import { readShortIdInUrl } from "iamreal-protocol/scoped-id.ts";
import { configuredAppDomainHost } from "./app-domain.ts";
import { OFFICIAL, isDesigner } from "./generated-id.ts";
import { EVERY_RESPONSE, PROOF_LOG_PAGE_CACHE, SCRIPT_PAGE_HEADERS, STORE_BADGE_HEADERS, TEST_SITE_HEADERS, VISITOR_HEADERS } from "./headers.ts";
import type { PageData } from "./page-data.ts";
import { accountPage, notAName } from "./pages/account.tsx";
import { accountOwnerSettingsPage } from "./pages/account-owner-settings.tsx";
import { checkPage } from "./pages/check.tsx";
import { browseFacesPage } from "./pages/browse-faces.tsx";
import { designerPage } from "./pages/designer.tsx";
import { LLMS_TXT, developersPage } from "./pages/developers.tsx";
import { type ExampleFaces, exampleFaces } from "./pages/example-faces.ts";
import { facePage } from "./pages/face-page.tsx";
import { type FaqSite, faqPage } from "./pages/faq.tsx";
import { feedbackPage } from "./pages/feedback.tsx";
import { hangPage, hangWithout } from "./pages/hang.tsx";
import { homePage } from "./pages/home.tsx";
import type { Document, Site } from "./pages/layout.ts";
import { layout } from "./pages/site-frame.tsx";
import { OWNER_SETTINGS_SUFFIX, ownerSettingsPath } from "./pages/display-stops.ts";
import { notFoundPage } from "./pages/not-found.tsx";
import { preparePage } from "./pages/prepare.tsx";
import { termsPage } from "./pages/terms.tsx";
import { privacyPage } from "./pages/privacy.tsx";
import { type CardFaces, facesOfCards, withPicture } from "./card-faces.ts";
import { type Face, FACE_CACHE, FACE_IMAGE_DIR, PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, THUMBNAIL_WIDTH, isFaceCode } from "./face-list.ts";
import { localCache, removeFromLocalCache } from "./local-cache.ts";
import { isOfferedFace } from "./faces.ts";
import { smallOf } from "./face-copies.ts";
import { type CardImage, cardImageAlt, cardImagePath, cardImagePng, cardImageVersion } from "./pages/card-image.ts";
import { type CardFace, isPicture } from "./pages/proof-card.ts";
import { readPng } from "./png-read.ts";
import { PLATFORM, cardImageOf, isThreadsUsername, visibleAccount } from "./pages/proof.ts";
import { proofMissing, proofPage } from "./pages/proof-page.tsx";
import { PAGE_SIZE, proofLogPage, readAfter } from "./pages/proof-log-page.tsx";
import { verifyPage } from "./pages/verify.tsx";
import { howPage } from "./pages/how.tsx";
import { whyPage } from "./pages/why.tsx";
import { OTHER_SCHEMA } from "./proof-log.ts";
import { busyPage, tooManyRequestsPage } from "./pages/too-many-requests.tsx";
import { RETRY_AFTER_SECONDS, withinLimit } from "./rate-limit.ts";
import { isOverloaded } from "./overloaded.ts";
import { proofLogSettingsOf } from "./settings.ts";
import { STORE_BADGES } from "./store-badges.ts";
import { finishVisitorPage, readVisitorCache, visitorCache, visitorPageKey } from "./visitor-cache.ts";

/** What the pages are given besides the environment: the piece that is behind an interface, so that it can be replaced by itself. */
export interface VisitorParts {
  /** What the pages read of the proof log (page-data.ts). */
  readonly pageData: PageData;
  /** What the pages read of the faces of cards (card-faces.ts). */
  readonly faces: CardFaces;
}

/** Where the back end failed, as the one line about it says (`where`). */
type Where = "settings" | "schema" | "proof_log" | "faces" | "render";

class Internal extends Error {
  readonly where: Where;
  constructor(where: Where, cause: unknown) {
    super(where, { cause });
    this.where = where;
  }
}

/** Asks for the proof log's data; a failure is `proof_log`, or `schema` when the object says its tables are of another version. */
async function ask<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    throw new Internal(e instanceof Error && e.message === OTHER_SCHEMA ? "schema" : "proof_log", e);
  }
}

/** The face each of `cards` is drawn with, by scoped ID: the one it chose if that is listed, or else the default (card-faces.ts). A failure is `faces`. */
async function drawnFaces(parts: VisitorParts, cards: readonly { readonly scopedId: string }[]): Promise<Map<string, CardFace>> {
  try {
    return await facesOfCards(parts.faces, cards);
  } catch (e) {
    throw new Internal("faces", e);
  }
}

/** `image` with its face's picture read (card-faces.ts, `withPicture`); a failure is `faces`. */
async function picturedImage(parts: VisitorParts, image: CardImage): Promise<CardImage> {
  try {
    return await withPicture(parts.faces, image);
  } catch (e) {
    throw new Internal("faces", e);
  }
}

/**
 * Which kind of page a path is, for the log and the counts (spec/counts.md,
 * "Pages"): never the short ID or the account in it. `feedback` and
 * `llms_txt` (not a page) are for the log only: neither is counted.
 */
type Kind = (typeof PAGES)[number] | "card_image" | "face_picture" | "face_thumbnail" | "face_small" | "store_badge" | "feedback" | "llms_txt" | "none";

function kindOf(pathname: string): Kind {
  if (pathname === "/") return "home";
  if (CARD_IMAGE.test(pathname)) return "card_image";
  if (FACE_PICTURE.test(pathname)) return "face_picture";
  if (FACE_THUMBNAIL.test(pathname)) return "face_thumbnail";
  if (FACE_SMALL.test(pathname)) return "face_small";
  if (STORE_BADGES.has(pathname)) return "store_badge";
  if (pathname === "/faces") return "faces";
  if (pathname.startsWith("/faces/")) return "face";
  if (pathname.startsWith("/designers/")) return "designer";
  if (pathname.startsWith("/p/")) return "card";
  if (pathname.startsWith("/threads/")) return "account";
  if (pathname === "/proof-log") return "proof_log";
  if (pathname === "/faq") return "faq";
  if (pathname === "/verify") return "verify";
  if (pathname === "/check") return "check";
  if (pathname === "/prepare") return "prepare";
  if (pathname === "/terms") return "terms";
  if (pathname === "/privacy") return "privacy";
  if (pathname === "/feedback") return "feedback";
  if (pathname === "/developers") return "developers";
  if (pathname === "/why") return "why";
  if (pathname === "/how") return "how";
  if (pathname === "/llms.txt") return "llms_txt";
  if (pathname === "/hang" || pathname.startsWith("/hang/")) return "hang";
  return "none";
}

/** The path of a card's link preview image: /p/<short ID>/card.png. */
const CARD_IMAGE = /^\/p\/([^/]+)\/card\.png$/;

/** The path of a face's picture as the page of a card shows it (pages/proof-card.ts, `facePicturePath`): /face-img/<SHA-256>.png. */
const FACE_PICTURE = new RegExp(`^${FACE_IMAGE_DIR}([0-9a-f]{64})\\.png$`);

/** The path of a face's thumbnail, as the list of faces gives it (face-list.ts, `faceThumbnailPath`): /face-img/<SHA-256>.360.png. */
const FACE_THUMBNAIL = new RegExp(`^${FACE_IMAGE_DIR}([0-9a-f]{64})\\.${THUMBNAIL_WIDTH}\\.png$`);

/** The path of a comment card, with its optional crop in the cache key (face-list.ts, `faceSmallPath`). */
const FACE_SMALL = new RegExp(`^${FACE_IMAGE_DIR}([0-9a-f]{64})\\.small(?:\\.([0-9]{1,3}-[0-9]{1,3}-[0-9]{2,3}))?\\.png$`);

/** What a page handler answers, before the headers every answer of its kind has. */
interface Answer {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: string | Uint8Array | null;
  /** A page that loads a script of this site (the copy buttons', the demonstration's player): its policy lets scripts of this origin run. */
  readonly script?: boolean;
  /** Headers in place of the ones every page has: a store's badge has a policy of its own. */
  readonly own?: Readonly<Record<string, string>>;
}

const text = (status: number, body: string): Answer => ({ status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }, body });

/**
 * A page. One that is there (`counted`: its kind, and the short ID of the
 * page of a card) loads the counts' script; one that says a thing is not
 * there does not.
 */
async function page(site: Site, status: number, document: Document, counted?: Document["count"]): Promise<Answer> {
  const d: Document = counted === undefined ? document : { ...document, count: counted };
  let body: string;
  try {
    body = await layout(site, d);
  } catch (e) {
    throw new Internal("render", e);
  }
  return { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": PROOF_LOG_PAGE_CACHE }, body, script: d.script === true || d.demo === true || d.deck === true || d.feedback === true || d.count !== undefined };
}

/**
 * The faces of the example cards (pages/example-faces.ts), by the list as it
 * is now. They are only how the examples look, so a list that cannot be read
 * does not keep the page from being answered, as it does the page of a card:
 * the examples have the face this site draws itself, and one line of the
 * live log says so.
 */
async function facesOfExamples(parts: VisitorParts, kind: Kind): Promise<ExampleFaces | null> {
  try {
    return exampleFaces(await parts.faces.now());
  } catch (e) {
    console.error(JSON.stringify({ event: "example_faces_not_read", page: kind, error: e instanceof Error ? e.name : "unknown" }));
    return null;
  }
}

/** `GET /`: the home page, with the proof log's two numbers and the faces of its example cards, asked for at the same time. */
async function home(site: Site, parts: VisitorParts): Promise<Answer> {
  const [numbers, faces] = await Promise.all([ask(() => parts.pageData.counts(PLATFORM)), facesOfExamples(parts, "home")]);
  try {
    const answer = await page(site, 200, await homePage(site, numbers, faces ?? exampleFaces(null)), { page: "home" });
    return faces === null ? withoutCache(answer) : answer;
  } catch (e) {
    throw e instanceof Internal ? e : new Internal("render", e);
  }
}

const withoutCache = (answer: Answer): Answer => ({ ...answer, headers: { ...answer.headers, "Cache-Control": "no-store" } });

/** A redirect, kept by a cache as long as a page (ADR-0026). */
const redirect = (status: 301 | 302 | 303, location: string): Answer => ({ status, headers: { Location: location, "Cache-Control": PROOF_LOG_PAGE_CACHE }, body: null });

/** What was typed after `prefix` in the path, percent-encoding read; as it is if it is not percent-encoding. */
function typedAfter(pathname: string, prefix: string): string {
  const typed = pathname.slice(prefix.length);
  try {
    return decodeURIComponent(typed);
  } catch {
    return typed;
  }
}

/**
 * `GET /p/<short ID>`: the page of a card. The short ID is read as
 * spec/scoped-id.md reads one in a URL; another spelling of a short ID is
 * redirected (301) to its one spelling. One that does not read is the page
 * of section 9 with `404`, and so is one that resolves to no card; only for
 * the second is the proof log asked (ADR-0026).
 */
async function card(site: Site, parts: VisitorParts, pathname: string): Promise<Answer> {
  const typed = typedAfter(pathname, "/p/");
  const short = readShortIdInUrl(typed);
  if (short !== null && short !== typed) return redirect(301, `/p/${short}`);
  if (short === null) return withoutCache(await page(site, 404, await proofMissing(site, typed)));
  const found = await ask(() => parts.pageData.cards(short));
  if (found.cards.length === 0) return page(site, 404, await proofMissing(site, typed));
  const faces = await drawnFaces(parts, found.cards);
  try {
    const image = cardImageOf(found, faces);
    const preview = image === null ? undefined : { path: cardImagePath(short, await cardImageVersion(image)), alt: cardImageAlt(image) };
    return page(site, 200, await proofPage(site, short, found, preview, faces), { page: "card", shortId: short });
  } catch (e) {
    throw e instanceof Internal ? e : new Internal("render", e);
  }
}

/**
 * `GET /p/<short ID>/card.png?v=<version>`: the link preview's image of the
 * card of a short ID that has one (pages/proof.ts, `cardImageOf`), a PNG
 * drawn when it is asked for (#694). The short ID must be in its one
 * spelling. The proof log is asked every time: a short ID
 * that does not read, or that resolves to no such card now (withdrawn from
 * every account, two cards, none), is the 404 page, whatever any cache
 * holds. With another version than the card's now, or none, a redirect
 * (302) to the address with the version now: a platform that kept an old
 * address gets the card as it is now, which says its own date. With the
 * version now, the image can be cached for one minute. This data centre reuses
 * its cached PNG only after checking visibility.
 */
async function cardImage(site: Site, parts: VisitorParts, url: URL): Promise<Answer> {
  const typed = typedAfter(url.pathname, "/p/").slice(0, -"/card.png".length);
  const short = readShortIdInUrl(typed);
  if (short === null || short !== typed) return page(site, 404, await notFoundPage());
  const found = await ask(() => parts.pageData.cards(short));
  const headers = { "Content-Type": "image/png", "Cache-Control": PROOF_LOG_PAGE_CACHE };
  const faces = await drawnFaces(parts, found.cards);
  try {
    const image = cardImageOf(found, faces);
    if (image === null) return page(site, 404, await notFoundPage());
    const now = await cardImageVersion(image);
    if (url.searchParams.get("v") !== now) return { status: 302, headers: { Location: cardImagePath(short, now), "Cache-Control": PROOF_LOG_PAGE_CACHE }, body: null };
    // Kept by the address with the version only: another query is the same image.
    return (await keptPng(`${url.origin}${cardImagePath(short, now)}&__drawn_card=1`, headers, async () => cardImagePng(await picturedImage(parts, image))))!;
  } catch (e) {
    throw e instanceof Internal ? e : new Internal("render", e);
  }
}

/** The page of a face, including a face that has been unlisted. */
async function oneFace(site: Site, parts: VisitorParts, pathname: string, userAgent: string, env: Env): Promise<Answer> {
  const code = pathname.slice("/faces/".length);
  if (!isFaceCode(code)) return page(site, 404, await notFoundPage());
  const now = await parts.faces.now().catch((e: unknown) => { throw new Internal("faces", e); });
  const face = now.faces.find((item) => item.code === code);
  if (face === undefined) return page(site, 404, await notFoundPage());
  // An iPod can mention "iPhone OS" without being an iPhone.
  const showStores = /\b(?:Android\b|iPhone\b(?! OS\b))/.test(userAgent);
  const appHost = showStores ? configuredAppDomainHost(env) : null;
  const lastOrdinal = face.maxOrdinal !== undefined && face.unlistedAt === null && !now.stopped.includes(code)
    ? await ask(() => parts.pageData.lastOrdinal()) : undefined;
  const answer = await page(site, 200, await facePage(face, now, showStores, appHost, lastOrdinal), { page: "face" });
  if (face.unlistedAt !== null) return withoutCache(answer);
  // The links vary by device, so this response is not cacheable.
  return withoutCache({ ...answer, headers: { ...answer.headers, Vary: "User-Agent" } });
}

/** Both the gallery and the official portfolio retire limited works at the same ordinal. */
async function beforeLimit(parts: VisitorParts, offered: readonly Face[]): Promise<readonly Face[]> {
  if (!offered.some(face => face.maxOrdinal !== undefined)) return offered;
  const last = await ask(() => parts.pageData.lastOrdinal());
  return offered.filter(face => face.maxOrdinal === undefined || last < face.maxOrdinal);
}

async function oneDesigner(site: Site, parts: VisitorParts, pathname: string): Promise<Answer> {
  const designer = pathname.slice("/designers/".length);
  if (!isDesigner(designer)) return page(site, 404, await notFoundPage());
  let works = await parts.faces.designerWorks(designer).catch((e: unknown) => { throw new Internal("faces", e); });
  if (designer === OFFICIAL && works !== null) {
    const faces = await beforeLimit(parts, works.faces);
    works = faces.length === 0 ? null : { ...works, faces };
  }
  if (works === null) return withoutCache(await page(site, 404, await notFoundPage()));
  return withoutCache(await page(site, 200, await designerPage(works), { page: "designer" }));
}

/**
 * `GET /face-img/<SHA-256>.png`: the picture of a face as the page of a card
 * shows it, from this site and not from the data domain, so that the pages'
 * policy stays at images of this origin (headers.ts, VISITOR_HEADERS). It is
 * the copy the Worker made when the face was listed (faces.ts,
 * `facePageCopyKey`), named by the SHA-256 of the picture as it was
 * uploaded. Only pictures used by a listed face are served.
 */
async function facePicture(site: Site, parts: VisitorParts, pathname: string): Promise<Answer> {
  const sha256 = FACE_PICTURE.exec(pathname)![1]!;
  let copy;
  try {
    copy = await parts.faces.hasListedPicture(sha256) ? await parts.faces.pageCopy(sha256) : null;
  } catch (e) {
    throw new Internal("faces", e);
  }
  if (copy === null) return page(site, 404, await notFoundPage());
  return { status: 200, headers: { "Content-Type": "image/png", "Cache-Control": FACE_CACHE }, body: copy };
}

/**
 * `GET /face-img/<SHA-256>.360.png` and `GET /face-img/<SHA-256>.small.png`:
 * read the stored thumbnail or draw the small card's crop on demand.
 * Check the listing before looking in the local cache for either.
 */
async function cachedFacePicture(site: Site, parts: VisitorParts, url: URL, path: RegExp): Promise<Answer> {
  const match = path.exec(url.pathname)!;
  const sha256 = match[1]!;
  const crop = match[2];
  const listed = await parts.faces.hasListedPicture(sha256, path === FACE_SMALL ? crop ?? null : undefined).catch((e: unknown) => { throw new Internal("faces", e); });
  // Kept by the address with no query: another query is the same image.
  const key = `${url.origin}${url.pathname}`;
  if (!listed) {
    await removeFromLocalCache(key);
    return page(site, 404, await notFoundPage());
  }
  const kept = await keptPng(key, { "Content-Type": "image/png", "Cache-Control": FACE_CACHE }, async () => {
    let copy;
    try {
      if (path === FACE_THUMBNAIL) return await parts.faces.thumbnail(sha256);
      copy = await parts.faces.pageCopy(sha256);
    } catch (e) {
      throw new Internal("faces", e);
    }
    if (copy === null) return null;
    try {
      return await smallOf(await readPng(copy, PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT), crop);
    } catch (e) {
      throw new Internal("render", e);
    }
  });
  return kept ?? await page(site, 404, await notFoundPage());
}

/**
 * A PNG kept in this data centre's cache (the Cache API) under `key`, an
 * address of this site: the one kept there, or else the one `draw` makes,
 * which is then kept. With `draw` answering null nothing is kept, and the
 * answer is null. Where there is no such cache, `draw` every time.
 */
async function keptPng(key: string, headers: Record<string, string>, draw: () => Promise<Uint8Array | null>): Promise<Answer | null> {
  const kept = new Request(key);
  const cache = localCache();
  const hit = cache === null ? undefined : await cache.match(kept);
  if (hit !== undefined) return { status: 200, headers, body: new Uint8Array(await hit.arrayBuffer()) };
  const png = await draw();
  if (png === null) return null;
  if (cache !== null) await cache.put(kept, new Response(png, { headers }));
  return { status: 200, headers, body: png };
}

/** A–Z made lowercase and nothing else: Threads names are ASCII, and other letters stay as they are so that they fail the format check. */
const lowerAscii = (s: string): string => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

/** The lookup path itself, including when the visitor opens its settings page. */
function threadsLookupPath(pathname: string): string {
  return pathname.endsWith(OWNER_SETTINGS_SUFFIX) ? pathname.slice(0, -OWNER_SETTINGS_SUFFIX.length) : pathname;
}

/**
 * `GET /threads/@<name>`: the page of a Threads account, `200` whether or
 * not a card gives its place to it. A name with uppercase letters is
 * redirected (301) to lowercase; a name not in the Threads format has a page
 * of its own (account-page.md, section 4), `404`. Only a name in the format
 * is asked of the proof log (ADR-0026). A path without the @ is no page.
 */
async function threadsAccount(site: Site, parts: VisitorParts, pathname: string): Promise<Answer> {
  const accountPath = threadsLookupPath(pathname);
  const settings = accountPath !== pathname;
  const rest = typedAfter(accountPath, "/threads/");
  if (!rest.startsWith("@")) return page(site, 404, await notFoundPage());
  const typed = rest.slice(1);
  const name = lowerAscii(typed);
  if (!isThreadsUsername(name)) return page(site, 404, await notAName());
  if (name !== typed) return redirect(301, settings ? ownerSettingsPath(name) : `/threads/@${name}`);
  const cards = await ask(() => parts.pageData.account(PLATFORM, name, settings));
  if (!settings) return page(site, 200, await accountPage(name, cards), { page: "account" });
  const faces = await drawnFaces(parts, cards.cards.filter((card) => card.ordinal !== undefined));
  const document = await accountOwnerSettingsPage(site, name, cards, faces);
  return page(site, 200, document, { page: "account" });
}

/**
 * White space at both ends taken off, as Go's `strings.TrimSpace` takes it
 * (`unicode.IsSpace`: the ASCII spaces, U+0085, U+00A0 and the Unicode
 * separators). JavaScript's `trim` differs at two characters: it keeps
 * U+0085 and takes off U+FEFF.
 */
const trimSpace = (s: string): string => s.replace(/^[\t\n\v\f\r \u0085\p{Z}]+|[\t\n\v\f\r \u0085\p{Z}]+$/gu, "");

/**
 * `GET /proof-log`: the proof log page. `?after=` lists the records before a
 * `seq` (the link 更多); one that does not read lists from the latest.
 * `?q=` is the lookup box (proof-log-page.md, 查詢): with the spaces
 * around it and a leading @ taken off, a Threads name in any case is
 * redirected (303) to its page, without asking the proof log; nothing left
 * shows the page as it is; anything else shows the page with what was
 * typed in the box and a line under it, from the latest record.
 */
async function proofLog(site: Site, parts: VisitorParts, query: URLSearchParams): Promise<Answer> {
  const typed = trimSpace(query.get("q") ?? "").replace(/^@/, "");
  let badQuery: string | null = null;
  if (typed !== "") {
    const name = lowerAscii(typed);
    if (isThreadsUsername(name)) return redirect(303, `/threads/@${name}`);
    badQuery = typed;
  }
  const after = badQuery === null && query.has("after") ? readAfter(query.get("after")!) : null;
  const { counts, rows } = await ask(() => parts.pageData.logPart(PLATFORM, after, PAGE_SIZE + 1));
  return page(site, 200, await proofLogPage({ counts, rows: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE, after: after !== null, badQuery }), { page: "proof_log" });
}

/**
 * `GET /hang` and `GET /hang/<short ID>`: hanging a proof on a profile,
 * without a proof, or with the proof of a card. The short ID is read as
 * `/p/` reads it, and another spelling redirected (301) to its one
 * spelling. A short ID that does not read, resolves to no card or to
 * several, or to a card with no account on Threads, is redirected (302) to
 * /hang; only a short ID that reads is asked of the proof log.
 */
async function hang(site: Site, parts: VisitorParts, pathname: string): Promise<Answer> {
  if (pathname === "/hang") return page(site, 200, await hangWithout(site), { page: "hang" });
  const typed = typedAfter(pathname, "/hang/");
  const short = readShortIdInUrl(typed);
  if (short !== null && short !== typed) return redirect(301, `/hang/${short}`);
  if (short === null) return redirect(302, "/hang");
  const { cards } = await ask(() => parts.pageData.cards(short));
  const account = cards.length === 1 ? visibleAccount(cards[0]!) : null;
  if (account === null) return redirect(302, "/hang");
  return page(site, 200, await hangPage(site, short, account), { page: "hang" });
}

/** Only URLs for pages backed by the proof log, in their canonical spelling.
 * The log's lookup and pagination use the query; the other routes ignore it.
 * Malformed URLs need no read and may echo a visitor's input. */
function canSharePage(kind: Kind, { pathname, search }: URL): boolean {
  if (kind === "home") return true;
  if (kind === "proof_log") return search === "";
  if (kind === "account") {
    const accountPath = threadsLookupPath(pathname);
    return accountPath.startsWith("/threads/@") && accountPath === lowerAscii(accountPath) && isThreadsUsername(accountPath.slice("/threads/@".length));
  }
  if (kind !== "card" && kind !== "hang") return false;
  const short = pathname.slice(kind === "card" ? "/p/".length : "/hang/".length);
  return short === readShortIdInUrl(short);
}

/**
 * Answers a request for anything that is not the API's: a page, or, for a
 * path that is none, the page that says so, with 404. That one has what
 * every page has (on a test log the mark, the date and noindex), and is
 * kept by a cache as long as the others.
 */
export async function visitor(request: Request, env: Env, parts: VisitorParts): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const kind = kindOf(pathname);
  let answer: Answer;
  let site: Site | null = null;
  let faqSite: FaqSite | null = null;
  let cache: Cache | undefined;
  let key: Request | null = null;
  let startedAt: number | undefined;
  try {
    try {
      const settings = proofLogSettingsOf(env);
      site = { testProofLogClearedOn: settings.testProofLogClearedOn, host: settings.siteHost };
      faqSite = { dailyLimit: settings.dailyLimit, testLog: settings.testProofLogClearedOn !== null };
    } catch (e) {
      throw new Internal("settings", e);
    }
    if (request.method !== "GET" && request.method !== "HEAD") answer = { ...text(405, "method not allowed\n"), headers: { ...text(405, "").headers, Allow: "GET, HEAD" } };
    // Every page that reaches the Worker is counted, the ones that ask the proof log's object nothing too
    // (ADR-0026): before the object is asked. The page that says so is not kept by any cache.
    else if (!(await withinLimit(env, "pages", request))) {
      const told = await page(site, 429, await tooManyRequestsPage());
      answer = { ...told, headers: { ...told.headers, "Cache-Control": "no-store", "Retry-After": String(RETRY_AFTER_SECONDS) } };
    } else {
      if (canSharePage(kind, url)) {
        cache = visitorCache();
        key = cache === undefined ? null : await visitorPageKey(cache, request, env.PROOF_LOG_OBJECT_NAME, site.testProofLogClearedOn);
        if (cache !== undefined && key !== null) {
          const hit = await readVisitorCache(cache, key);
          if (hit !== undefined) return hit;
        }
      }
      if (kind === "home" || kind === "card" || kind === "card_image" || kind === "account" || kind === "proof_log" || kind === "hang") {
        startedAt = now().getTime();
      }
      answer = await visitorPage(url, kind, site, faqSite, parts, request, env);
    }
  } catch (e) {
    const cause = e instanceof Internal ? e.cause : e;
    if (site !== null && isOverloaded(cause)) {
      // The proof log's object is overloaded (ADR-0026): the page of too many people, not kept by any cache.
      console.error(JSON.stringify({ event: "proof_log_overloaded", page: kind }));
      const told = await page(site, 503, await busyPage());
      answer = { ...told, headers: { ...told.headers, "Cache-Control": "no-store", "Retry-After": String(RETRY_AFTER_SECONDS) } };
    } else {
      console.error(JSON.stringify({ event: "internal_error", page: kind, where: e instanceof Internal ? e.where : "render", error: cause instanceof Error ? cause.name : "unknown" }));
      answer = text(500, "internal error\n");
    }
  }
  const headers = new Headers({
    ...answer.headers,
    ...EVERY_RESPONSE,
    ...(answer.script === true ? SCRIPT_PAGE_HEADERS : VISITOR_HEADERS),
    ...answer.own,
    // With settings that cannot be read, nothing says this is not a test log's site.
    ...(site === null || site.testProofLogClearedOn !== null ? TEST_SITE_HEADERS : {}),
  });
  const response = new Response(request.method === "HEAD" ? null : answer.body, { status: answer.status, headers });
  if (startedAt !== undefined) await finishVisitorPage(response, startedAt, cache, key ?? undefined);
  return response;
}


async function visitorPage(url: URL, kind: Kind, site: Site, faqSite: FaqSite, parts: VisitorParts, request: Request, env: Env): Promise<Answer> {
  const { pathname } = url;
  if (kind === "home") return home(site, parts);
  if (kind === "card") return card(site, parts, pathname);
  if (kind === "card_image") return cardImage(site, parts, url);
  if (kind === "faces") {
    const catalog = await parts.faces.now().catch((e: unknown) => { throw new Internal("faces", e); });
    const stopped = new Set(catalog.stopped);
    const faces = await beforeLimit(parts, catalog.faces.filter(face => isOfferedFace(face, stopped)));
    const gallery = await browseFacesPage({ ...catalog, faces }, url.searchParams.get("topic"), faqSite.testLog);
    return withoutCache(await page(site, 200, gallery, { page: kind }));
  }
  if (kind === "face") return oneFace(site, parts, pathname, request.headers.get("User-Agent") ?? "", env);
  if (kind === "designer") return oneDesigner(site, parts, pathname);
  if (kind === "face_picture") return facePicture(site, parts, pathname);
  if (kind === "face_thumbnail") return cachedFacePicture(site, parts, url, FACE_THUMBNAIL);
  if (kind === "face_small") return cachedFacePicture(site, parts, url, FACE_SMALL);
  if (kind === "store_badge") return { status: 200, headers: {}, body: STORE_BADGES.get(pathname)!, own: STORE_BADGE_HEADERS };
  if (kind === "proof_log") {
    const answer = await proofLog(site, parts, url.searchParams);
    return url.search === "" ? answer : withoutCache(answer);
  }
  if (kind === "account") return threadsAccount(site, parts, pathname);
  if (kind === "hang") return hang(site, parts, pathname);
  if (kind === "faq") return page(site, 200, await faqPage(faqSite), { page: kind });
  if (kind === "verify") return page(site, 200, await verifyPage(), { page: kind });
  if (kind === "check") return page(site, 200, await checkPage(site), { page: kind });
  if (kind === "prepare") return page(site, 200, await preparePage(), { page: kind });
  if (kind === "terms") return page(site, 200, await termsPage(), { page: kind });
  if (kind === "privacy") return page(site, 200, await privacyPage(faqSite.testLog), { page: kind });
  if (kind === "developers") return page(site, 200, await developersPage(), { page: kind });
  if (kind === "why") return page(site, 200, await whyPage(await facesOfExamples(parts, kind) ?? exampleFaces(null)), { page: kind });
  if (kind === "how") return page(site, 200, await howPage(), { page: kind });
  // Plain text, the same on every site; kept by a cache as long as a page.
  if (kind === "llms_txt") return { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": PROOF_LOG_PAGE_CACHE }, body: LLMS_TXT };
  // Not counted: how often the feedback page is opened is not among the things counted (#608, "Out of Scope").
  if (kind === "feedback") return page(site, 200, await feedbackPage());
  return page(site, 404, await notFoundPage());
}
