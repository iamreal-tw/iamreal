// What every page of the visitors has: the document around its content, the
// navigation bar and the foot (design/copy/home.md, 導覽列 and 頁尾;
// design/DESIGN.md, 元件), and on a test log the mark above everything else
// (design/copy/test-site.md).
import { Html, html } from "./html.ts";
// Where the pages' og:image points: /og-image.png with the image's hash as a
// query, which scripts/site-files.ts writes when the image changes, so that a
// platform fetches a new image again (#631). The deploy build's checks see
// that address (scripts/deploy-build-checks.ts, `PAGE_ADDRESSES` and
// `checkOgImagePath`).
import { OG_IMAGE_PATH } from "./og-image-path.ts";
import { SUPPORT_PATH, SUPPORT_TITLE } from "./support.ts";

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

/**
 * The island of the mark (web/src/ui/logo.ts), in its own coordinates: about
 * 29 wide and 58 high. The island proof card's default face draws the same
 * outline in dots (proof-card.ts).
 */
export const ISLAND_PATH =
  "M14.84 45.97 L13.85 48.00 L13.07 50.14 L12.75 52.17 L12.77 54.25 L12.55 56.14 L12.16 58.00 L10.62 57.46 L9.79 56.13 L9.59 53.94 L8.48 51.29 L8.06 50.54 L6.45 49.06 L4.99 48.32 L3.86 47.23 L4.01 47.32 L3.18 45.85 L2.54 44.28 L1.23 39.83 L0.78 38.76 L0.17 37.78 L0.00 36.81 L0.21 35.73 L0.77 34.12 L1.12 32.49 L0.84 30.29 L0.95 28.10 L1.37 27.13 L8.83 13.81 L10.85 10.98 L12.10 9.59 L13.14 8.02 L14.13 6.04 L15.34 4.22 L16.21 3.67 L20.49 2.04 L21.82 0.48 L22.89 0.00 L24.10 0.03 L24.89 0.77 L25.58 1.65 L26.31 2.12 L28.21 2.98 L29.04 3.81 L29.42 5.25 L28.26 6.60 L27.69 7.83 L27.58 9.18 L27.79 11.01 L27.82 12.85 L26.37 17.16 L24.83 19.84 L24.41 21.18 L23.94 24.50 L23.03 27.84 L22.26 32.06 L20.99 36.41 L20.28 38.23 L19.38 39.98 L17.25 43.27 Z";

/**
 * The mark's drawing, in its 64 by 64 box: the card, turned about a point,
 * with its chip; and the island (ISLAND_PATH), moved and scaled, with a line
 * around it in the colour of what is under the mark. LOGO, and the link
 * preview of a card (card-image.ts), draw these numbers.
 */
export const LOGO_DRAWING = {
  view: 64,
  turn: { degrees: -9, x: 27, y: 39 },
  card: { x: 3, y: 24, width: 46, height: 30, radius: 5.5 },
  chip: { x: 9.5, y: 31, width: 10, height: 8, radius: 2 },
  island: { x: 31.5, y: 3, scale: 0.97, stroke: 2.6 },
} as const;

/** The mark, as web/src/ui/logo.ts draws it; its colours are classes of the style sheet. The island proof card draws it before its name (proof-card.ts). */
export const LOGO = (() => {
  const { view, turn, card, chip, island } = LOGO_DRAWING;
  const rect = (r: { x: number; y: number; width: number; height: number; radius: number }, name: string): string => `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${r.radius}" class="${name}"></rect>`;
  return new Html(
    `<svg class="logo" viewBox="0 0 ${view} ${view}" aria-hidden="true" focusable="false"><g class="logo-card"><g transform="rotate(${turn.degrees} ${turn.x} ${turn.y})">${rect(card, "logo-card-body")}${rect(chip, "logo-chip")}</g></g><g class="logo-island"><path d="${ISLAND_PATH}" transform="translate(${island.x} ${island.y}) scale(${island.scale})" class="logo-island-body" stroke-width="${island.stroke}" stroke-linejoin="round" paint-order="stroke"></path></g></svg>`,
  );
})();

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

/** The five links of the navigation bar (home.md, 導覽列), each the whole title of its page, and its one button. */
const NAV_LINKS = html`<a href="/why">為什麼需要島民證明</a>
<a href="/check">如何檢查島民證明</a>
<a href="/proof-log">所有島民證明</a>
<a href="/faq">常見問題</a>
<a href="https://github.com/iamreal-tw/iamreal">GitHub</a>`;
const NAV_BUTTON = html`<a class="button nav-button" href="/proof" data-count="start_card_proof">取得我的島民證明</a>`;

/**
 * The navigation bar (home.md, 導覽列; design/DESIGN.md, 元件). On a wide
 * screen the links and the button are in the bar; below --breakpoint-nav the
 * style sheet hides the links and shows the menu instead: a <details>, which
 * opens without a script and from the keyboard, with the same links, the
 * button staying in the bar; on a phone the button goes into the menu too.
 * The links and the button are in the document twice each, and the style
 * sheet shows one of each.
 * The button is counted when it is pressed (`data-count`, site/count.js),
 * as every link to the card proof page is.
 * The links and the button are one group, so that where they do not fit
 * beside the name they go to the next row together.
 */
const NAV = html`<header class="top">
<div class="bar">
<a class="home" href="/">${LOGO}<b>島民證明</b><span class="domain">iamreal.tw</span></a>
<div class="wide">
<nav class="links">
${NAV_LINKS}
</nav>
${NAV_BUTTON}
</div>
<details class="menu"><summary>選單</summary>
<nav>
${NAV_LINKS}
${NAV_BUTTON}
</nav>
</details>
</div>
</header>`;

/** The foot (home.md, 頁尾). */
const FOOT = html`<footer class="foot">
<div class="bar">
<span class="site"><b>島民證明</b><span>iamreal.tw</span></span>
<a href="/why">為什麼需要島民證明</a>
<a href="/check">如何檢查島民證明</a>
<a href="/proof-log">所有島民證明</a>
<a href="/how">島民證明如何運作</a>
<a href="/verify">如何驗證證明紀錄</a>
<a href="/faq">常見問題</a>
<a href="${SUPPORT_PATH}">${SUPPORT_TITLE}</a>
<a href="/terms">使用條款</a>
<a href="/privacy">隱私權說明</a>
<a href="/feedback">意見回饋</a>
<a href="/developers">用島民證明開發服務</a>
<a href="https://github.com/iamreal-tw/iamreal">GitHub 原始碼</a>
</div>
</footer>`;

/** The mark of a test log, with the date it was last cleared on (design/copy/test-site.md): above everything else on every page of a test log's site, the app domain's too. */
export function testProofLogMark(clearedOn: string): Html {
  return html`<p class="test-proof-log">測試的證明紀錄　不定期清空，上次清空：<time>${clearedOn}</time></p>`;
}

/** The whole document of a page. */
export function layout(site: Site, d: Document): string {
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
`}${NAV}
<main>
${d.content}
</main>
${FOOT}
</body>
</html>
`.text;
}
