// What every page of the visitors has: the document around its content, the
// navigation bar and the foot (site-frame.tsx), and on a test log the mark
// above everything else (design/copy/test-site.md).
import { createElement } from "react";
import { Html, html } from "./html.ts";
import { fromReact } from "./react.ts";
import { Foot, Nav } from "./site-frame.tsx";
// Where the pages' og:image points: /og-image.png with the image's hash as a
// query, which scripts/site-files.ts writes when the image changes, so that a
// platform fetches a new image again (#631). The deploy build's checks see
// that address (scripts/deploy-build-checks.ts, `PAGE_ADDRESSES` and
// `checkOgImagePath`).
import { OG_IMAGE_PATH } from "./og-image-path.ts";

/** Where the style sheet is served, and what the pages link to. */
export const CSS_PATH = "/pages.css";

/**
 * The site's icon, which every page links to (#356): site/favicon.ico, sent by
 * Static Assets at the address a browser or a link preview asks for by itself,
 * so both get the same image (scripts/favicon.ts).
 */
export const FAVICON_PATH = "/favicon.ico";

/** Where the copy buttons' script is (site/copy.js, sent by Static Assets): loaded by /faq, /verify and /hang/<short ID> only. */
export const COPY_JS_PATH = "/copy.js";

/**
 * Where the counts' script is (site/count.js, sent by Static Assets): loaded
 * by every page the Worker makes for visitors, with which page it is
 * (`Document.count`).
 */
export const COUNT_JS_PATH = "/count.js";

/** Where the player of the demonstration is (site/demo.js, sent by Static Assets): loaded by /hang and /hang/<short ID> only (design/copy/hang.md, 示範). */
export const DEMO_JS_PATH = "/demo.js";

/** Where the script of the home page's deck of cards is (site/deck.js, sent by Static Assets): loaded by the home page only. */
export const DECK_JS_PATH = "/deck.js";

/** Where the script of the proof log page's 更多 is (site/more.js, sent by Static Assets): loaded by /proof-log only (design/copy/proof-log-page.md). */
export const MORE_JS_PATH = "/more.js";

/** Where the feedback form's script is (site/feedback.js, sent by Static Assets): loaded by /feedback only (design/copy/feedback.md). */
export const FEEDBACK_JS_PATH = "/feedback.js";

/**
 * The alt text of the image of every page's link preview but the page of a
 * card that has its own (design/copy/proof-page.md, section 7, 預覽圖). The
 * image is site/og-image.png, sent by Static Assets at /og-image.png, the
 * same on every page, with nothing of the page on it.
 */
export const OG_IMAGE_ALT = "島民證明：在 Threads 上證明你是台灣人。iamreal.tw";

/** What every page says about the site that makes it. */
export interface Site {
  /**
   * For a test log, the date it was last cleared on, `YYYY-MM-DD`: every
   * page then says so at its top and asks not to be indexed. Null for the
   * production log, where only some pages ask (`Document.noindex`).
   */
  readonly testProofLogClearedOn: string | null;
  /**
   * The site's domain, as a page writes it where it writes its own address
   * (`iamreal.tw/p/…`; on a test log's site its own,
   * design/copy/test-site.md), and the domain of the link preview's image
   * (`OG_IMAGE_PATH`): each site's own.
   */
  readonly host: string;
}

/** The root URL of a site described by its configured host. */
export const publicSiteRoot = (site: Pick<Site, "host">): string => `https://${site.host}/`;

/** What the layout reads of a page. */
export interface Document {
  /** The title of the link preview (og:title); the <title> is it followed by ｜島民證明, or `tabTitle` if there is one. */
  readonly title: string;
  readonly tabTitle?: string;
  /** False for a page with no link preview at all (no og:title, no og:site_name, no image). */
  readonly preview?: boolean;
  /** True for a page that loads the copy buttons' script (`COPY_JS_PATH`). */
  readonly script?: boolean;
  /** True for a page that loads the demonstration's player (`DEMO_JS_PATH`): the two pages of hanging a proof. */
  readonly demo?: boolean;
  /** True for the page that loads the deck's script (`DECK_JS_PATH`): the home page. */
  readonly deck?: boolean;
  /** True for the page that loads the script of 更多 (`MORE_JS_PATH`): /proof-log. */
  readonly more?: boolean;
  /** True for the page that loads the feedback form's script (`FEEDBACK_JS_PATH`): /feedback. */
  readonly feedback?: boolean;
  /**
   * A page's own link preview image: its path, alt text and size when it
   * differs from the site's 1200 by 630 preview. Without it, use the site's image.
   */
  readonly image?: { readonly path: string; readonly alt: string; readonly size?: { readonly width: number; readonly height: number } };
  /** og:description, for a page that has one: the home page, and the page of one card with an account. */
  readonly description?: string;
  /**
   * True for a page that asks not to be indexed on the production log's site
   * too: the ones under /p/, /threads/ and /hang/, which name someone's account
   * (proof-page.md, 搜尋引擎). On a test log's site every page asks.
   */
  readonly noindex?: boolean;
  /**
   * Which page this is for the counts (spec/counts.md, "Pages"), and the
   * short ID of the page of a card: the page loads the counts' script
   * (`COUNT_JS_PATH`), which reads them from its <script> element. None for
   * a page that is not counted.
   */
  readonly count?: { readonly page: string; readonly shortId?: string };
  /** Which page: the class of <body>. */
  readonly kind: string;
  readonly content: Html;
}

export { ISLAND_PATH, LOGO, LOGO_DRAWING } from "./logo.ts";

/**
 * The check mark (design/DESIGN.md, 記號): a line drawing of a box with
 * rounded corners and a tick whose upper end leaves the box, in ink, never
 * filled; hidden from a screen reader, which reads the sentence after it.
 * The page of a card has it before each fact checked on the day of the last
 * card proof (proof-page.md, section 3).
 */
export const TICK_SVG = new Html(
  '<svg class="tick" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="1" y="3.5" width="11.5" height="11.5" rx="2.5"></rect><path d="M4 9.2 L7.1 12.2 L14.8 1.6"></path></svg>',
);

/**
 * home.md's 〈兩行介紹〉: the one place the two lines are written, each its own
 * paragraph. The page of a card has them under 這是什麼？, with a sentence of
 * its own between them (proof-page.md, section 4), and the home page under its
 * first screen's drawing (home.md, 第一屏).
 */
export const INTRO = [
  "島民證明是有人用一張自然人憑證自願簽署的證明，表示這個 Threads 帳號是台灣人，並非 Threads 或政府核發的認證。",
  "一張自然人憑證只能對應一個 Threads 帳號，最多只能改 5 次。",
] as const;

/** The mark of a test log, with the date it was last cleared on (design/copy/test-site.md): above everything else on every page of a test log's site, the app domain's too. */
export function testProofLogMark(clearedOn: string): Html {
  return html`<p class="test-proof-log">測試的證明紀錄　不定期清空，上次清空：<time>${clearedOn}</time></p>`;
}

/** The whole document of a page: its head, then the navigation bar, its content and the foot (site-frame.tsx). */
export async function layout(site: Site, d: Document): Promise<string> {
  const test = site.testProofLogClearedOn;
  const image = d.image ?? { path: OG_IMAGE_PATH, alt: OG_IMAGE_ALT };
  const { width, height } = d.image?.size ?? { width: 1200, height: 630 };
  return html`<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${test === null && d.noindex !== true ? new Html("") : new Html('<meta name="robots" content="noindex">\n')}<title>${d.tabTitle ?? `${d.title}｜島民證明`}</title>
${d.preview === false ? new Html("") : html`<meta property="og:title" content="${d.title}">
<meta property="og:site_name" content="島民證明 iamreal.tw">
<meta property="og:image" content="https://${site.host}${image.path}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="${width}">
<meta property="og:image:height" content="${height}">
<meta property="og:image:alt" content="${image.alt}">
`}${d.description === undefined ? new Html("") : html`<meta property="og:description" content="${d.description}">
`}<link rel="stylesheet" href="${CSS_PATH}">
<link rel="icon" href="${FAVICON_PATH}">
${d.count === undefined ? new Html("") : html`<script src="${COUNT_JS_PATH}" defer data-page="${d.count.page}"${d.count.shortId === undefined ? new Html("") : html` data-short-id="${d.count.shortId}"`}></script>
`}${d.script === true ? html`<script src="${COPY_JS_PATH}" defer></script>
` : new Html("")}${d.demo === true ? html`<script src="${DEMO_JS_PATH}" defer></script>
` : new Html("")}${d.deck === true ? html`<script src="${DECK_JS_PATH}" defer></script>
` : new Html("")}${d.more === true ? html`<script src="${MORE_JS_PATH}" defer></script>
` : new Html("")}${d.feedback === true ? html`<script src="${FEEDBACK_JS_PATH}" defer></script>
` : new Html("")}</head>
<body class="${d.kind}">
${test === null ? new Html("") : html`${testProofLogMark(test)}
`}${await fromReact(createElement(Nav))}
<main>
${d.content}
</main>
${await fromReact(createElement(Foot))}
</body>
</html>
`.text;
}
