// What the tests of the visitors' pages share: a proof log built by submitting
// card proofs over several days, and the checks every page must pass.
// Everything goes through the Worker's HTTP (test/harness.ts).
import { VISITOR_ACTIONS } from "iamreal-protocol/counts.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseDay } from "iamreal-protocol/date.ts";
import { parseScopedId } from "../../protocol/test/noir-scoped-id.ts";
import { FONT_FILES, FONT_STYLE_FILE, OG_IMAGE_SOURCE } from "../scripts/site-files.ts";
import { DRAWING } from "../src/pages/card-image.ts";
import { block, OG_DESCRIPTION, previewImageAlt, squash, testProofLogLine, unescapeHtml, visibleText } from "./copy.ts";
import type { TestWorker } from "./harness.ts";
import { freshProofLog, mustSubmit, newCard, publishCrl, sub, tw } from "./records.ts";

/** The short ID of the copy files' example, and of a second card. */
export const CARD_A = "7K2Q9FM4XD";
export const CARD_B = "3M8T1RZ6WA";

/** The lookup's bottom section has exactly one link, to this account's settings page. */
export function wantOwnerSettingsEntry(page: string, account: string, hasSetting: boolean): void {
  const entry = block("account-owner-settings.md", "查詢頁的入口")[hasSetting ? 1 : 0]!;
  const [, text, link, href] = /^(.+)\[([^\]]+)\]\(([^)]+)\)$/.exec(entry)!;
  assert.equal(href, "/threads/@alice/settings");
  const bottom = /<section class="bottom">(.*?)<\/section>/s.exec(page)?.[1];
  assert.equal(bottom, `<p>${text}<a href="${href.replace("@alice", `@${account}`)}">${link}</a></p>`);
}

/** The date the test log of these tests says it was last cleared on (the setting `TEST_PROOF_LOG_CLEARED_ON`). */
export const CLEARED_ON = "2026-11-07";

/** One card proof of a test log: its date, its card and its list ("platform:username"; none is the empty list). */
export interface Rec {
  readonly date: string;
  readonly card: string;
  readonly accounts: readonly string[];
}

export const r = (date: string, card: string, ...accounts: string[]): Rec => ({ date, card, accounts });

/** A new scoped ID that starts with `prefix`. */
export function cardStarting(prefix: string): string {
  const id = prefix + newCard().slice(prefix.length);
  assert.notEqual(parseScopedId(id), null, `${id} is a scoped ID`);
  return id;
}

/**
 * A new proof log with these card proofs, submitted in order (their dates must
 * not go back), each at noon of its date with a CRL of that date in the
 * mirror; the clock is left at noon of `today`. Every submission must be
 * written.
 *
 * The object's timed work that is due by then is done before this returns:
 * on Cloudflare its alarm would have rung on each of those days, and
 * published the proof log and deleted the challenges that expired. Left
 * undone, all of it would be due at once, and the alarm would be set to
 * ring a second later, by the runtime's clock and not the test's
 * (`setAlarmForTimedWork`): at whatever moment of the test that is, with a
 * line in the log if the publication fails, and with no alarm set while it
 * runs. What is next due is then at least 10 minutes away on the object's
 * clock, which stands still: deleting the challenges of a card proof dated
 * `today`, or else the publication of the day after.
 */
export async function pagesWorld(worker: TestWorker, today: string, recs: readonly Rec[], settings: { kind?: "test" | "production"; dailyLimit?: string } = {}): Promise<void> {
  await freshProofLog(worker, { ...settings, clearedOn: CLEARED_ON });
  let root = "";
  const published = new Set<string>();
  for (const x of recs) {
    await worker.setClock(tw(x.date, "12:00:00"));
    if (!published.has(x.date)) {
      root = await publishCrl(worker, { issuer: "G3", number: parseDay(x.date)!, thisUpdate: tw(x.date, "05:00:00"), serials: [11, 12] });
      published.add(x.date);
    }
    const s = await sub(worker, x.card, root, ...x.accounts);
    const res = await worker.fetch("/api/v1/records", { method: "POST", body: JSON.stringify(settings.kind === "production" ? { ...s, scope_string: "iamreal:public:0_______________" } : s) });
    assert.equal(res.status, 201, `${x.date} ${x.card} ${x.accounts.join(" ")}: ${await res.clone().text()}`);
  }
  await worker.setClock(tw(today, "12:00:00"));
  await worker.proofLog.runAlarm();
}

export { mustSubmit };

/** The policy of the visitors' pages (README.md, "頁面送的標頭"). */
export const VISITOR_CSP = "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; frame-src https://www.threads.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/** The policy of the pages that load a script of this site: the visitors' pages', with scripts of this origin and requests to it (the counts). */
export const SCRIPT_PAGE_CSP = "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; frame-src https://www.threads.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/** Whether the page at a path loads the copy buttons' script when it is found. */
export function withScript(path: string): boolean {
  const p = path.split("?")[0]!;
  return p === "/faq" || p === "/developers" || p === "/verify" || p === "/privacy" || p === "/terms" || p.startsWith("/hang/") || /^\/threads\/@[^/]+\/settings$/.test(p);
}

/**
 * The counts' script as a page that is found writes it (spec/counts.md,
 * "Pages"): which page the path is, and on the page of a card its short ID,
 * which a page that is found has in its one spelling.
 */
export function countScript(path: string): string {
  const p = path.split("?")[0]!;
  const page: Readonly<Record<string, string>> = { "/": "home", "/proof-log": "proof_log", "/faq": "faq", "/verify": "verify", "/check": "check", "/prepare": "prepare", "/terms": "terms", "/privacy": "privacy", "/developers": "developers", "/why": "why", "/how": "how", "/hang": "hang" };
  const kind = page[p] ?? (p.startsWith("/p/") ? "card" : p.startsWith("/threads/") ? "account" : p.startsWith("/hang/") ? "hang" : null);
  assert.ok(kind !== null, `${path} is a page the table has`);
  return `<script src="/count.js" defer data-page="${kind}"${kind === "card" ? ` data-short-id="${p.slice("/p/".length)}"` : ""}></script>`;
}

/** Whether the page at a path has the demonstration when it is found, so loads its player: /hang and /hang/<short ID>. */
export function withDemo(path: string): boolean {
  const p = path.split("?")[0]!;
  return p === "/hang" || p.startsWith("/hang/");
}

/**
 * What a response of the visitors' pages has for headers: these, each with
 * this value, and no other. `noindex` is false on the production log;
 * `script` is true for a page that loads a script of this site (the counts',
 * the copy buttons', the demonstration's player).
 */
export function checkVisitorHeaders(what: string, res: Response, expect: { cache: string; noindex?: boolean; script?: boolean; more?: readonly string[] }): void {
  const want: Record<string, string> = {
    "content-security-policy": expect.script === true ? SCRIPT_PAGE_CSP : VISITOR_CSP,
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "cross-origin-opener-policy": "same-origin",
    "cache-control": expect.cache,
    ...(expect.noindex !== false && { "x-robots-tag": "noindex" }),
  };
  const got: Record<string, string> = {};
  // What the local workerd adds on its way out, or what says how the body is sent, is not the Worker's.
  const transport = new Set(["age", "content-type", "content-length", "transfer-encoding", "mf-content-encoding", "content-encoding", "connection", "date", "vary", "etag", "cf-cache-status", ...(expect.more ?? [])]);
  res.headers.forEach((value, name) => {
    if (name === "cache-control" && expect.cache === "public, max-age=60" && value === "public, max-age=60, must-revalidate") got[name] = expect.cache;
    else if (!transport.has(name)) got[name] = value;
  });
  assert.deepEqual(got, want, `${what}: the headers`);
  assert.equal(res.headers.get("set-cookie"), null, `${what}: no cookie`);
}

/** Where each link of the navigation bar and the foot goes, by its words in home.md (導覽列, 頁尾), as home.md says. */
const LINK_HREFS: Readonly<Record<string, string>> = {
  如何檢查島民證明: "/check",
  所有島民證明: "/proof-log",
  瀏覽卡面: "/faces",
  如何驗證證明紀錄: "/verify",
  常見問題: "/faq",
  GitHub: "https://github.com/iamreal-tw/iamreal",
  取得我的島民證明: "/proof",
  使用條款: "/terms",
  隱私權說明: "/privacy",
  意見回饋: "/feedback",
  用島民證明開發服務: "/developers",
  為什麼需要島民證明: "/why",
  島民證明如何運作: "/how",
  "GitHub 原始碼": "https://github.com/iamreal-tw/iamreal",
};

/** The items of a one-line code block of home.md, apart where two or more ideographic spaces are; a button's [ ] taken off. */
function items(file: string, heading: string, n: number): string[] {
  const lines = block(file, heading, n);
  assert.equal(lines.length, 1, `${file} ${heading} block ${n} is one line`);
  return lines[0]!.trim().split(/\u3000{2,}/).map((item) => item.replace(/^\[\s*(.*?)\s*\]$/, "$1"));
}

/** The links of a piece of a page, in order: where each goes and its words, tags taken off. */
function links(piece: string): [string, string][] {
  return [...piece.matchAll(/<a\s[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gs)].map((m) => [unescapeHtml(m[1]!), squash(visibleText(m[2]!))]);
}

/** The element of the page that starts with `start`, up to its first `end`. */
function piece(what: string, page: string, start: string, end: string): string {
  const at = page.indexOf(start);
  assert.ok(at >= 0, `${what}: the page has ${start}`);
  const stop = page.indexOf(end, at);
  assert.ok(stop >= 0, `${what}: ${start} ends`);
  return page.slice(at, stop + end.length);
}

/**
 * Checks the navigation bar and the foot of a page against home.md (導覽列
 * and 頁尾): their words and links in order; below 1100px the links in a
 * <details> that opens without a script and from the keyboard, the button
 * still outside it; on a phone the button in it too (the style sheet shows
 * which: test/style-sheet.test.ts); the bar first in the body (after the
 * mark of a test log), the page's own content in <main>, the foot after it.
 */
export function checkNavAndFoot(what: string, page: string): void {
  const [brand, ...desktop] = items("home.md", "導覽列", 0);
  const narrow = items("home.md", "導覽列", 1);
  const phone = items("home.md", "導覽列", 2);
  assert.deepEqual([brand, phone.length, phone[0]], ["島民證明\u3000iamreal.tw", 2, brand], "home.md 導覽列: the name, then the links and the button; on a phone the name and the menu");
  assert.deepEqual(narrow, [brand, desktop[desktop.length - 1], phone[1]], "home.md 導覽列: on a narrow desktop the name, the button and the menu");
  const button = desktop[desktop.length - 1]!;
  const navLinks = desktop.slice(0, -1).map((words): [string, string] => [LINK_HREFS[words]!, words]);
  const buttonLink: [string, string] = [LINK_HREFS[button]!, button];
  assert.equal(navLinks.length, 6, "home.md 導覽列 has six links and the button");

  const bar = piece(what, page, '<header class="top">', "</header>");
  // The mark, the name and the domain: one link, to the home page.
  const home = links(bar)[0]!;
  assert.deepEqual(home, ["/", squash(brand!)], `${what}: the name in the bar links to the home page`);
  assert.match(bar, /<a class="home" href="\/"><svg class="logo"/, `${what}: the mark before the name`);
  const wide = piece(what, bar, '<nav class="links">', "</nav>");
  assert.deepEqual(links(wide), navLinks, `${what}: the bar's links`);
  // The bar's button is the sites' main button (design/ui), counted when it is pressed. Its classes are not
  // written out here: web/ and studio/ type check this file without JSX, and design/ui's button is a .tsx.
  assert.ok(bar.includes(` nav-button" href="${buttonLink[0]}" data-count="start_card_proof">${button}</a>`) && /<a class="[^"]*\bbg-primary\b[^"]* nav-button"/.test(bar), `${what}: the bar's button, counted when it is pressed`);
  const menu = piece(what, bar, '<details class="menu">', "</details>");
  assert.ok(menu.startsWith(`<details class="menu"><summary>${phone[1]}</summary>`), `${what}: the menu is a <details> whose <summary> says ${phone[1]}`);
  assert.deepEqual(links(menu), [...navLinks, buttonLink], `${what}: the menu has the six links and the button`);
  // The button outside the menu, which a narrow desktop keeps (the one in the menu is for a phone).
  assert.ok(bar.slice(0, bar.indexOf('<details class="menu">')).includes(` nav-button" href="${buttonLink[0]}"`), `${what}: the bar's button is outside the menu`);
  // How to verify the proof log is in the foot, not in the bar (#335).
  assert.ok(!links(bar).some(([href]) => href.split(/[?#]/)[0] === "/verify"), `${what}: no link of the bar goes to /verify`);
  // Nothing takes the menu, or anything of the bar, away from the keyboard.
  // An attribute, not a class: the main button's classes have Tailwind's disabled: variant.
  assert.doesNotMatch(bar, /\stabindex=|\sinert(?=[\s=>])|\sdisabled(?=[\s=>])/, `${what}: the bar is reached from the keyboard`);

  const [footName, ...footWords] = items("home.md", "頁尾", 0);
  const foot = piece(what, page, '<footer class="foot">', "</footer>");
  assert.ok(squash(visibleText(foot)).startsWith(squash(footName!)), `${what}: the foot starts with ${footName}`);
  assert.deepEqual(links(foot), footWords.map((words) => [LINK_HREFS[words], squash(words)]), `${what}: the foot's links`);

  const body = page.indexOf("<body");
  assert.ok(body < page.indexOf(bar) && page.indexOf(bar) < page.indexOf("<main>") && page.indexOf("</main>") < page.indexOf(foot), `${what}: the bar, then <main>, then the foot`);
}

/** The mark of a test log as the pages write it: the sentence of design/copy/test-site.md, its date in an element of its own, which the style sheet keeps on one line. */
export const testProofLogMark = (date: string): string => `<p class="test-proof-log">${testProofLogLine(date).replace(date, `<time>${date}</time>`)}</p>`;

/** Where the style sheet imports the headings' typeface from: the slices' style sheet, a file of Static Assets. */
export const FONT_STYLE_PATH = `/${FONT_STYLE_FILE}`;

/** One slice of the typeface, the one of the characters used most (design/fonts/README.md): a file of Static Assets. */
export const FONT_SLICE_PATH = `/${FONT_FILES.find((f) => f.endsWith(".001.woff2"))!}`;

/** Where the link preview's image is: a file of Static Assets, a copy of design/screens/og-image.png. */
export const OG_IMAGE_FILE_PATH = "/og-image.png";

/**
 * The path the pages give it (#631; src/pages/og-image-path.ts has the same
 * name): the file's path with the first 12 hex digits of
 * design/screens/og-image.png's SHA-256 as a query, so a new
 * image is a new address, which a platform fetches again. Computed here from
 * the image, not read from the Worker's code: after a new image the pages
 * do not pass until scripts/site-files.ts has written the code again.
 */
export const OG_IMAGE_PATH = `${OG_IMAGE_FILE_PATH}?v=${createHash("sha256").update(readFileSync(OG_IMAGE_SOURCE)).digest("hex").slice(0, 12)}`;

/** Where the site's icon is: a file of Static Assets (scripts/favicon.ts), at the address a browser or a link preview asks for by itself. */
export const FAVICON_PATH = "/favicon.ico";

/** The version of a card's image, as worker/README.md gives it (每一張島民證明的預覽圖): the first 12 hex digits of the SHA-256 of its lines. */
export function cardVersion(account: string, checked: string, ordinal: number, over = "none"): string {
  return createHash("sha256").update(`iamreal card image ${DRAWING}\nface island\naccount ${account}\nchecked ${checked}\nordinal ${ordinal}\nover ${over}\n`).digest("hex").slice(0, 12);
}

/** The icon as every page writes it: the same file at /favicon.ico, so a page and a request for the address by itself get one image (#356). */
export const FAVICON_LINK = `<link rel="icon" href="${FAVICON_PATH}">`;

/**
 * The link preview's image as every page that has a link preview writes it
 * (proof-page.md, section 7, 預覽圖): the same image on each, at the address
 * of the site's own domain with the image's hash (`OG_IMAGE_PATH`), with
 * its size and the alt text of the copy.
 */
export const previewImageMeta = (host: string): string =>
  [
    `<meta property="og:image" content="https://${host}${OG_IMAGE_PATH}">`,
    '<meta property="og:image:type" content="image/png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    `<meta property="og:image:alt" content="${previewImageAlt()}">`,
  ].join("\n");

/**
 * The link preview's image of the page of a card that has its own
 * (proof-page.md, section 7, 預覽圖): the card's image at the site's own
 * domain with its version, its size, and its alt text.
 */
export const cardImageMeta = (host: string, shortId: string, version: string, alt: string): string =>
  [
    `<meta property="og:image" content="https://${host}/p/${shortId}/card.png?v=${version}">`,
    '<meta property="og:image:type" content="image/png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    `<meta property="og:image:alt" content="${alt}">`,
  ].join("\n");

/** What a page with a link preview says of its image's size in a post (home.md and proof-page.md, 連結被貼出去時的預覽). */
export const LARGE_CARD = '<meta name="twitter:card" content="summary_large_image">';

/** The copy buttons' script, as the page writes it, after the counts'. */
export const COPY_SCRIPT = '<script src="/copy.js" defer></script>';

/** The player of the demonstration, as the page of hanging a card's proof writes it, after the copy buttons' script. */
export const DEMO_SCRIPT = '<script src="/demo.js" defer></script>';

/** The script of the deck of cards, as the home page writes it, after the counts' (the home page has neither of the two above). */
export const DECK_SCRIPT = '<script src="/deck.js" defer></script>';

/** The script of 更多, as the proof log page writes it, after the counts' (it has none of the three above). */
export const MORE_SCRIPT = '<script src="/more.js" defer></script>';

/** The script tag of the feedback form: /feedback loads it, and no other script (design/copy/feedback.md). */
export const FEEDBACK_SCRIPT = '<script src="/feedback.js" defer></script>';

/** How the timeline of the demonstration starts in that page: data, which a browser does not run. */
export const DEMO_DATA = '<script type="application/json" id="hang-timeline">';

/** The paths of the pages of a card, of the lookup of an account and of hanging a card's proof: not to be indexed on any site (design/copy/proof-page.md, 搜尋引擎). */
export const NOT_INDEXED = /^\/(?:p\/|threads\/@|hang\/)/;

/**
 * Requests a page and checks what every page of the visitors must be: the
 * headers; HTML with no script (but on a page that is found the counts'
 * script, `countScript`, the copy buttons' script on /faq, /developers, /verify
 * and /hang/<short ID>, `withScript`, the deck's script on the home
 * page and no other, and the script of 更多 on /proof-log and no other; on /feedback its form's script and
 * not the counts', and nothing inline); every link to the
 * card proof page counted when it is pressed; no inline style, no
 * event attribute and no description (but the home page's, and og:description on the page of one card with an account); the link
 * preview's one image, and the large card for it, if the page has a link preview (`previewImageMeta`, `LARGE_CARD`);
 * the navigation bar and the foot; and, on a test log, the mark with the date it was
 * last cleared on, above everything else, and `noindex`, which the pages of
 * `NOT_INDEXED` have on the production log's too. Returns the status and
 * the body.
 */
export async function getPage(worker: TestWorker, path: string, expect: { test?: boolean; cache?: string } = {}): Promise<{ status: number; page: string; res: Response }> {
  const res = await worker.fetch(path, { redirect: "manual" });
  const page = await res.text();
  const test = expect.test !== false;
  const feedback = path.split("?")[0] === "/feedback" && res.status === 200;
  // The feedback page is not counted (#608, "Out of Scope").
  const counted = res.status === 200 && !feedback;
  const copies = withScript(path) && res.status === 200;
  const demo = withDemo(path) && res.status === 200;
  // The home page alone has the deck of cards and its script (design/copy/home.md, 現在有幾張).
  const deck = path.split("?")[0] === "/" && res.status === 200;
  // The proof log page alone has the script of 更多 (design/copy/proof-log-page.md, 更多).
  const more = path.split(/[?#]/)[0] === "/proof-log" && res.status === 200;
  const script = counted || copies || demo || feedback;
  checkVisitorHeaders(path, res, { cache: expect.cache ?? (path.startsWith("/proof-log?") ? "no-store" : "public, max-age=60"), noindex: test, script });
  // No page differs by the device that asks: none says so to a cache. (The local workerd may add what it compresses by.)
  assert.doesNotMatch(res.headers.get("vary") ?? "", /User-Agent/i, `${path}: Vary does not name User-Agent`);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8", `${path}: Content-Type`);
  if (script) {
    // The pages of hanging a proof have the demonstration: its player, and its timeline as data (hang.md, 示範).
    const tag = (whole: string): string => whole.replace("</script>", "");
    const counts = counted ? countScript(path) : "";
    assert.deepEqual(page.match(/<\s*script[^>]*>/gi), [...(counted ? [tag(counts)] : []), ...(copies ? [tag(COPY_SCRIPT)] : []), ...(demo ? [tag(DEMO_SCRIPT), DEMO_DATA] : []), ...(deck ? [tag(DECK_SCRIPT)] : []), ...(more ? [tag(MORE_SCRIPT)] : []), ...(feedback ? [tag(FEEDBACK_SCRIPT)] : [])], `${path}: the scripts are this site's files, and nothing inline that runs`);
    assert.ok((!counted || page.includes(counts)) && (!copies || page.includes(COPY_SCRIPT)) && (!demo || page.includes(DEMO_SCRIPT)) && (!deck || page.includes(DECK_SCRIPT)) && (!more || page.includes(MORE_SCRIPT)) && (!feedback || page.includes(FEEDBACK_SCRIPT)), `${path}: each script is a file and holds nothing`);
  } else assert.doesNotMatch(page, /<\s*script/i, `${path}: no script`);
  // Every link to the card proof page is the action that starts one (spec/counts.md, "Actions of a visitor").
  for (const link of page.match(/<a\s[^>]*href="\/proof"[^>]*>/g) ?? []) assert.match(link, /\sdata-count="start_card_proof"/, `${path}: ${link} is counted when it is pressed`);
  // Nothing is marked to be counted but with an action of the table.
  for (const [, action] of page.matchAll(/\sdata-count="([^"]*)"/g)) assert.ok(Object.hasOwn(VISITOR_ACTIONS, action!), `${path}: data-count="${action}" is an action of a visitor`);
  assert.doesNotMatch(page, /\son[a-z]+\s*=/i, `${path}: no event attribute`);
  assert.doesNotMatch(page, /\sstyle\s*=|<\s*style/i, `${path}: no inline style`);
  // Every page with a link preview has the same image, at its own site's address, but the page of a card that has its
  // own (cardImageMeta; which pages do is tested by each); a page with no link preview has none.
  const preview = page.includes('<meta property="og:title" ');
  const host = test ? "test.iamreal.tw" : "iamreal.tw";
  const own = new RegExp(`<meta property="og:image" content="https://${host.replaceAll(".", "\\.")}/p/([^/"]+)/card\\.png\\?v=[0-9a-f]{12}">`).exec(page);
  // The page of a card, or the link a cardholder shares of it: the same path with ?v= (card-proof.md, step 8).
  if (own !== null) assert.ok(res.status === 200 && path.split("?")[0] === `/p/${own[1]}`, `${path}: the image of a card, on the page of that card`);
  assert.equal(own !== null || page.includes(previewImageMeta(host)), preview, `${path}: the link preview's image`);
  assert.equal(page.split("og:image").length - 1, preview ? 5 : 0, `${path}: the image once, and no other`);
  assert.deepEqual(page.match(/<meta[^>]*twitter:[^>]*>/g) ?? [], preview ? [LARGE_CARD] : [], `${path}: the large card, with a link preview only`);
  // The home page and the page of one card with an account, the page with the image of its own, have og:description; no other.
  const home = path.split("?")[0] === "/";
  assert.equal(page.split("og:description").length - 1, home || own !== null ? 1 : 0, `${path}: og:description`);
  // The description for search results: the home page's alone, the same sentence (home.md, 連結被貼出去時的預覽).
  assert.deepEqual([...page.matchAll(/<meta name="description" content="([^"]*)">/g)].map((m) => m[1]), home ? [OG_DESCRIPTION.exec(page)?.[1]] : [], `${path}: the description`);
  assert.ok(page.includes('<link rel="stylesheet" href="/pages.css">'), `${path}: the page has the style sheet`);
  assert.equal(page.split('rel="icon"').length - 1, 1, `${path}: one icon`);
  assert.ok(page.includes(FAVICON_LINK) && page.indexOf(FAVICON_LINK) < page.indexOf("</head>"), `${path}: the icon is /favicon.ico, in the head`);
  checkNavAndFoot(path, page);
  const mark = testProofLogMark(CLEARED_ON);
  // The mark is outside the page's own text, which may speak of the test log itself (design/copy/privacy/, section 14).
  const frame = page.includes("<main>") ? page.slice(0, page.indexOf("<main>")) + page.slice(page.indexOf("</main>")) : page;
  assert.equal(frame.includes("測試的證明紀錄"), test, `${path}: says 測試的證明紀錄 outside its own text`);
  // On the production log's site, only the pages under /p/, /threads/ and /hang/ ask not to be indexed (proof-page.md, 搜尋引擎).
  assert.equal(page.includes('<meta name="robots" content="noindex">'), test || NOT_INDEXED.test(path), `${path}: noindex in the page`);
  if (test) {
    assert.ok(page.includes(mark), `${path}: the mark of the test log, with the date`);
    assert.ok(page.indexOf(mark) < page.indexOf("<main>"), `${path}: the mark is above everything else`);
  }
  return { status: res.status, page, res };
}

/** An element of a page: its attributes (names in lowercase, as HTML reads them; one with no value is "") and what is between its tags. */
export interface Element {
  readonly attributes: ReadonlyMap<string, string>;
  readonly inner: string;
}

/**
 * The elements `name` of `page` whose attributes include each of `want`
 * (a name with any value, or name="value"), however the page spells them:
 * in any order, `hidden` or `hidden=""`, `novalidate` or `noValidate`. So a
 * test checks what an element is, not how React writes it. `inner` is up to
 * the first end tag of the same name: for elements that hold no other of
 * their kind.
 */
export function elements(page: string, name: string, ...want: string[]): Element[] {
  const found: Element[] = [];
  for (const m of page.matchAll(new RegExp(`<${name}\\b([^>]*)>`, "gi"))) {
    const attributes = new Map<string, string>();
    for (const [, key, value] of m[1]!.matchAll(/([^\s"'=/>]+)(?:="([^"]*)")?/g)) attributes.set(key!.toLowerCase(), value ?? "");
    const ok = want.every((w) => {
      const [, key, value] = /^([^=]+)(?:="(.*)")?$/s.exec(w)!;
      return attributes.has(key!.toLowerCase()) && (value === undefined || attributes.get(key!.toLowerCase()) === value);
    });
    if (!ok) continue;
    const start = m.index! + m[0].length;
    const end = page.indexOf(`</${name}>`, start);
    found.push({ attributes, inner: end < 0 ? "" : page.slice(start, end) });
  }
  return found;
}

/** Some attributes of an element, by name; one it does not have is undefined. To compare with `assert.deepEqual`, which then says which differs. */
export function attributesOf(e: Element, ...names: string[]): Record<string, string | undefined> {
  return Object.fromEntries(names.map((n) => [n, e.attributes.get(n)]));
}

/** The one element `name` with these attributes (`elements`); fails if there is none or more than one. */
export function element(page: string, name: string, ...want: string[]): Element {
  const found = elements(page, name, ...want);
  if (found.length !== 1) throw new Error(`${found.length} <${name}> with ${want.join(" ")}`);
  return found[0]!;
}
