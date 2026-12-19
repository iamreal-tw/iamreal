// The navigation bar and the foot of every page of the visitors (home.md,
// 導覽列 and 頁尾; design/DESIGN.md, 元件): React written on the server
// (./react.ts), around a page's content; and the document they are in.
import { buttonVariants } from "iamreal-ui/button.tsx";
import { Html, html } from "./html.ts";
import { COPY_JS_PATH, COUNT_JS_PATH, CSS_PATH, DECK_JS_PATH, DEMO_JS_PATH, type Document, FAVICON_PATH, FEEDBACK_JS_PATH, MORE_JS_PATH, OG_IMAGE_ALT, type Site, testProofLogMark } from "./layout.ts";
import { LOGO } from "./logo.ts";
// Where the pages' og:image points: /og-image.png with the image's hash as a
// query, which scripts/site-files.ts writes when the image changes, so that a
// platform fetches a new image again (#631). The deploy build's checks see
// that address (scripts/deploy-build-checks.ts, `PAGE_ADDRESSES` and
// `checkOgImagePath`).
import { OG_IMAGE_PATH } from "./og-image-path.ts";
import { fromReact, raw } from "./react.ts";

/** The six links of the navigation bar (home.md, 導覽列), each the whole title of its page. */
function NavLinks() {
  return <>
    <a href="/why">為什麼需要島民證明</a>{"\n"}
    <a href="/check">如何檢查島民證明</a>{"\n"}
    <a href="/proof-log">所有島民證明</a>{"\n"}
    <a href="/faces">瀏覽卡面</a>{"\n"}
    <a href="/faq">常見問題</a>{"\n"}
    <a href="https://github.com/iamreal-tw/iamreal">GitHub</a>
  </>;
}

/**
 * The bar's one button, to the card proof. It is counted when it is pressed
 * (`data-count`, site/count.js), as every link to the card proof page is.
 */
function NavButton() {
  return <a className={`${buttonVariants({ size: "lg" })} nav-button`} href="/proof" data-count="start_card_proof">取得我的島民證明</a>;
}

/**
 * The navigation bar. On a wide screen the links and the button are in the
 * bar; below --breakpoint-nav the style sheet hides the links and shows the
 * menu instead: a <details>, which opens without a script and from the
 * keyboard, with the same links, the button staying in the bar; on a phone
 * the button goes into the menu too. The links and the button are in the
 * document twice each, and the style sheet shows one of each. The links and
 * the button are one group, so that where they do not fit beside the name
 * they go to the next row together.
 */
export function Nav() {
  return <header className="top">{"\n"}
    <div className="bar">{"\n"}
      <a className="home" href="/">{raw(LOGO)}<b>島民證明</b><span className="domain">iamreal.tw</span></a>{"\n"}
      <div className="wide">{"\n"}
        <nav className="links">{"\n"}<NavLinks />{"\n"}</nav>{"\n"}
        <NavButton />{"\n"}
      </div>{"\n"}
      <details className="menu"><summary>選單</summary>{"\n"}
        <nav>{"\n"}<NavLinks />{"\n"}<NavButton />{"\n"}</nav>{"\n"}
      </details>{"\n"}
    </div>{"\n"}
  </header>;
}

/** The foot (home.md, 頁尾). */
export function Foot() {
  return <footer className="foot">{"\n"}
    <div className="bar">{"\n"}
      <span className="site"><b>島民證明</b><span>iamreal.tw</span></span>{"\n"}
      <a href="/why">為什麼需要島民證明</a>{"\n"}
      <a href="/check">如何檢查島民證明</a>{"\n"}
      <a href="/proof-log">所有島民證明</a>{"\n"}
      <a href="/faces">瀏覽卡面</a>{"\n"}
      <a href="/how">島民證明如何運作</a>{"\n"}
      <a href="/verify">如何驗證證明紀錄</a>{"\n"}
      <a href="/faq">常見問題</a>{"\n"}
      <a href="/terms">使用條款</a>{"\n"}
      <a href="/privacy">隱私權說明</a>{"\n"}
      <a href="/feedback">意見回饋</a>{"\n"}
      <a href="/developers">用島民證明開發服務</a>{"\n"}
      <a href="https://github.com/iamreal-tw/iamreal">GitHub 原始碼</a>{"\n"}
    </div>{"\n"}
  </footer>;
}

/** The whole document of a page: its head, then the navigation bar, its content and the foot. */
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
<meta name="twitter:card" content="summary_large_image">
`}${d.description === undefined ? new Html("") : html`<meta property="og:description" content="${d.description}">
`}${d.description === undefined || d.noindex === true ? new Html("") : html`<meta name="description" content="${d.description}">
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
`}${await fromReact(<Nav />)}
<main>
${d.content}
</main>
${await fromReact(<Foot />)}
</body>
</html>
`.text;
}
