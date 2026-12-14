// The navigation bar and the foot of every page of the visitors (home.md,
// 導覽列 and 頁尾; design/DESIGN.md, 元件): React written on the server
// (./react.ts), put around a page's content by the layout (./layout.ts).
import { buttonVariants } from "iamreal-ui/button.tsx";
import { LOGO } from "./logo.ts";
import { raw } from "./react.ts";

/** The five links of the navigation bar (home.md, 導覽列), each the whole title of its page. */
function NavLinks() {
  return <>
    <a href="/why">為什麼需要島民證明</a>{"\n"}
    <a href="/check">如何檢查島民證明</a>{"\n"}
    <a href="/proof-log">所有島民證明</a>{"\n"}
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
