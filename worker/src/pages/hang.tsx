// Hanging a proof on a profile: design/copy/hang.md, laid out after
// design/screens/hang-proof-*.png and hang-*.png. This file only turns data
// into HTML; the Worker (src/visitor.ts) reads the address and the proof log.
//
// With a card's account (/hang/<short ID>): part 2 and the two lines of
// part 3, the first of them a link as a whole. The link is written out
// without https://, selectable, as the page of the card writes it (hang.md:
// 和島民證明頁面上的寫法相同), so on a test log's site in its own domain
// (design/copy/test-site.md); the copy buttons' script (/copy.js) shows the
// button that copies it whole, with https://, hidden without the script.
// Without one (/hang): part 2 as it is 沒有帶著島民證明時, with no copy button
// and so without that script.
//
// Each of the four steps has its picture under its words, and the page of a
// card has one more under the two lines of part 3: what the profile looks
// like with the link on it (hang.md, 示意圖). They are drawn with
// ./sketch.tsx, with what to press framed in raspberry. They write the
// card's account and its address, or hang.md's fixed examples on the page
// without a proof, in the site's own domain.
//
// Both pages have the demonstration (hang.md, 示範): the five
// screens of design/motion/hang.json in a row, hidden as the page is sent, and
// that timeline as data the browser does not run. The page without a proof
// writes hang.md's fixed examples in it. The link's last step differs by
// platform (design/motion/README.md, 框): the page has both ways back from the
// links, and the player chooses by the browser it runs in, so the Worker sends
// every device the same page and reads nothing of the device. The player (/demo.js)
// shows it in place of the pictures, with a heading over it, still on its
// first frame until its button there is pressed (#882); without the player the
// page is the one above. Every box the timeline names is a [data-box]; what a
// change of the screens shows or moves says so in data-on, data-off and
// data-shift (demo/player.js). The paste bubble is inside its box, not the box
// itself: its ring goes on where the bubble was after the bubble is gone
// (design/motion/README.md, 按). Nothing inline: the looks are the style
// sheet's, and what moves is the player's.
//
// The title is broken after 放到 by hand (design/DESIGN.md, 字: 標題的斷行要手動指定).
import { Button, buttonVariants } from "iamreal-ui/button.tsx";
import type { ReactNode } from "react";
import { HANG_TIMELINE_JSON } from "./hang-timeline.ts";
import type { Document, Site } from "./layout.ts";
import { isThreadsUsername } from "./proof.ts";
import { fromReact } from "./react.ts";
import { ProfileDrawing, Sketch, Tag } from "./sketch.tsx";

const TITLE = "把島民證明放到個人檔案";

/** hang.md's examples, for the page without a proof. */
const EXAMPLE_ACCOUNT = "alice";
const EXAMPLE_SHORT = "7K2Q9FM4XD";

/** The link of the card of `short` whole, as 複製連結 copies it and as picture 4 pastes it (the one way the pages write it: scripts/deploy-build-checks.ts). */
const proofLink = (site: Site, short: string): string => `https://${site.host}/p/${short}`;

/** A second button, a frame of ink on white (design/DESIGN.md, 元件): 打開 Threads, and the demonstration's. */
const SECOND = buttonVariants({ variant: "secondary", size: "lg" });
/** The page's main button, 複製連結 (`<Button size="lg">`): the demonstration's first screen draws it with the same classes. */
const MAIN = buttonVariants({ size: "lg" });

/**
 * The four steps, each its words and the picture under them, for the account `account` (without its @) and the
 * card of `short`; `what` is what step 4 pastes (hang.md: 剛才複製的連結, or 你的島民證明的連結 without a proof).
 */
function Steps({ site, account, short, what }: { site: Site; account: string; short: string; what: string }) {
  const link = proofLink(site, short);
  const four: [string, ReactNode][] = [
    [
      "打開你的個人檔案，按「編輯個人檔案」",
      <Sketch kind="press" title="Threads 的個人檔案（示意）" told={`你的個人檔案：帳號 @${account}，大頭貼在右邊，最下面兩顆按鈕。要按的是左邊的「編輯個人檔案」。`}>
        <ProfileDrawing name={null} account={`@${account}`} followers={null} edit="按這裡" />
      </Sketch>,
    ],
    [
      "按「連結」",
      <Sketch kind="press" title="按了「編輯個人檔案」之後（示意）" told="一份清單：名稱、用戶名稱、個人簡介、興趣、連結、精選。要按的是「連結」。">
        <div className="screen">
          {["名稱", "用戶名稱", "個人簡介", "興趣"].map((item) => <p key={item} className="row"><span>{item}</span><span className="blank"></span></p>)}
          <p className="row press"><span>連結</span><span className="chevron"></span></p>
          <Tag words="按這裡" kind="press" />
          <p className="row"><span>精選</span><span className="blank"></span></p>
        </div>
      </Sketch>,
    ],
    [
      "按「新增連結」",
      <Sketch kind="press" title="按了「連結」之後（示意）" told="標題是「連結」的畫面，裡面一列「新增連結」，要按的就是它。已經有連結時，會列在「新增連結」上面。">
        <div className="screen">
          <p className="screen-title">連結</p>
          <p className="row press"><span>新增連結</span></p>
          <Tag words="按這裡" kind="press" />
        </div>
      </Sketch>,
    ],
    [
      `在「網址」貼上${what}，按右上角的「完成」`,
      <Sketch kind="press" title="按了「新增連結」之後（示意）" told={`標題是「新增連結」的畫面，兩個欄位：「網址」填著 ${link}，「標題（選填）」空著。貼好網址，再按右上角的「完成」。`}>
        <div className="screen">
          <p className="screen-top"><span className="screen-title">新增連結</span><span className="press">完成</span></p>
          <p className="end"><Tag words="再按這裡" kind="press" /></p>
          <p className="field-label">網址</p>
          <p className="field press">{link}</p>
          <Tag words="貼在這裡" kind="press" />
          <p className="field-label">標題（選填）</p>
          <p className="field"></p>
        </div>
      </Sketch>,
    ],
  ];
  return <ol className="steps">
    {four.map(([words, picture], i) =>
      <li key={i} data-step={i + 1}><span className="n">{i + 1}</span><p className="say">{words}</p>{picture}</li>)}
  </ol>;
}

/** Where the demonstration's timeline is in the page: the id of its data block. */
const TIMELINE_ID = "hang-timeline";

/** What a screen reader is told of the whole demonstration (hang.md, 示範). */
const DEMO_TOLD = "示範：按「複製連結」，到 Threads 的個人檔案按「編輯個人檔案」、「連結」、「新增連結」，貼上網址後按「完成」，個人檔案上多了一行連結。";

/**
 * The red frame around what to press, there while the timeline marks the box. No words beside it: the demonstration goes
 * by too fast to read them (hang.md, 五個示意畫面).
 */
const MARK = <span className="mark"></span>;

/** What a box that is pressed has: the ink that darkens it, and the ring. */
const PRESS = <><span className="pressed"></span><span className="ring"></span></>;

/** A row of the two lists: its words, then a grey bar or what stands in its place. */
function Row({ words }: { words: string }) {
  return <p className="row"><span>{words}</span><span className="blank"></span></p>;
}

/**
 * The demonstration for the account `account` (without its @) and the card of `short`, with its heading, the button
 * that starts it, the one that stops it and plays it again, and its timeline. No words over its screens but the line a visitor looks for: it goes by too fast to read them.
 */
function Demo({ site, account, short }: { site: Site; account: string; short: string }) {
  const address = `${site.host}/p/${short}`;
  const link = proofLink(site, short);
  // The links' top has both ways back: 完成 at the right, which the iPhone's demonstration presses, and ✕ at the left,
  // which Android's does. The player says which platform it shows (data-variant), and the style sheet then takes ✕
  // out on the iPhone's and greys 完成 on Android's.
  const linksTop = <p className="top"><span className="act close" data-box="x3">✕{MARK}{PRESS}</span><b>連結</b><span className="act" data-box="done3">完成{MARK}{PRESS}</span></p>;
  return <>
    <div className="demo" data-demo={TIMELINE_ID} hidden>
      <h2>怎麼放到個人檔案</h2>
      <div className="demo-stage">
        <div className="demo-picture" role="img" aria-label={DEMO_TOLD}>
          <div className="demo-row" aria-hidden="true">
            <div className="shot s0" data-box="s0"><p className="heading"><span>把島民證明放到</span><span className="cut"><span className="clip">@{account}</span> 的個人檔案</span></p>
              <p className="address">{address}</p>
              <p className="pair"><span data-box="copy"><span className={MAIN}><span className="swap"><span data-off="copied">複製連結</span><span className="over" data-on="copied">已複製</span></span></span>{MARK}{PRESS}</span><span data-box="open"><span className={SECOND}>打開 Threads</span>{MARK}{PRESS}</span></p>
              <p className="lines"><span className="blank"></span><span className="blank"></span><span className="blank"></span><span className="blank"></span></p>
            </div>
            <div className="shot s1" data-box="s1"><p className="who"><span><span className="blank name"></span><span className="handle clip">@{account}</span></span><span className="avatar"></span></p>
              <p className="bio"><span className="blank"></span><span className="blank"></span></p>
              <div className="below">
                <p className="link-row" data-box="linkrow" data-on="linkOnProfile"><span className="link-icon"></span><span className="clip">{address}</span><span className="found" data-on="resultLabel"></span><span className="found-tag" data-on="resultLabel">訪客找的就是這一行</span></p>
                <div className="rest" data-shift="linkOnProfile:38 resultLabel:46">
                  <p className="blank followers"></p>
                  <p className="buttons"><span data-box="edit">編輯個人檔案{MARK}{PRESS}</span><span><span className="blank"></span></span></p>
                </div>
              </div>
            </div>
            <div className="shot s2" data-box="s2"><p className="top"><b>編輯個人檔案</b></p>
              {["名稱", "用戶名稱", "個人簡介", "興趣"].map((item) => <Row key={item} words={item} />)}
              <p className="row" data-box="links"><span>連結</span><span className="chevron"></span>{MARK}{PRESS}</p>
              <Row words="精選" />
            </div>
            <div className="shot s3" data-box="s3">{linksTop}
              <div className="below">
                <p className="row added" data-on="linkListed"><span className="clip">{address}</span></p>
                <p className="row" data-box="add" data-shift="linkListed:54"><span>新增連結</span>{MARK}{PRESS}</p>
              </div>
            </div>
            <div className="shot s4" data-box="s4"><p className="top"><b>新增連結</b><span className="act" data-box="done4">完成{MARK}{PRESS}</span></p>
              <p className="field-label">網址</p>
              <p className="field" data-box="urlfield"><span className="clip" data-on="pasted">{link}</span><span className="paste-at" data-box="paste"><span className="paste" data-on="pasteMenu" data-off="pasted">貼上</span>{PRESS}</span>{MARK}{PRESS}</p>
              <p className="field-label">標題（選填）</p>
              <p className="field"></p>
            </div>
          </div>
        </div>
        <button type="button" className="demo-start" data-demo-start=""><span className={`${SECOND} play`}>播放教學</span></button>
      </div>
      <p className="demo-control" hidden><Button type="button" variant="secondary" size="lg" data-demo-button="" data-stop="停止播放" data-replay="再看一次">再看一次</Button></p>
    </div>
    <script type="application/json" id={TIMELINE_ID} dangerouslySetInnerHTML={{ __html: HANG_TIMELINE_JSON.replaceAll("<", "\\u003c") }}></script>
  </>;
}

/** /hang: the page from the home page, without a proof. */
export async function hangWithout(site: Site): Promise<Document> {
  const content = await fromReact(
    <section className="hang">
      <h1 className="title"><span className="line">把島民證明放到</span> <span className="line">Threads 的個人檔案</span></h1>
      <p className="actions"><a className={SECOND} href="https://www.threads.com/" target="_blank" rel="noopener noreferrer">打開 Threads</a></p>
      <div className="how">
        <Demo site={site} account={EXAMPLE_ACCOUNT} short={EXAMPLE_SHORT} />
        <Steps site={site} account={EXAMPLE_ACCOUNT} short={EXAMPLE_SHORT} what="你的島民證明的連結" />
      </div>
      <p className="none-yet">還沒有島民證明？ <a className={buttonVariants({ size: "lg" })} href="/proof" data-count="start_card_proof">取得我的島民證明</a></p>
    </section>,
  );
  return { title: TITLE, kind: "hang", demo: true, content };
}

/** /hang/<short ID>: the page for the card of the short ID `short` (in its one spelling), whose account on Threads is `account`. */
export async function hangPage(site: Site, short: string, account: string): Promise<Document> {
  if (!isThreadsUsername(account)) throw new Error("pages: the account is not in the Threads format");
  const address = `${site.host}/p/${short}`;
  const content = await fromReact(
    <section className="hang">
      <h1 className="title"><span className="line">把島民證明放到</span> <span className="line"><span className="account">@{account}</span> 的個人檔案</span></h1>
      <p className="backlink">{address}</p>
      <p className="actions"><Button type="button" size="lg" data-copy-text={proofLink(site, short)} data-copied="已複製" data-count="copy_proof_link" hidden>複製連結</Button> <a className={SECOND} href={`https://www.threads.com/@${account}`} target="_blank" rel="noopener noreferrer">打開 Threads</a></p>
      <div className="how">
        <Demo site={site} account={account} short={short} />
        <Steps site={site} account={account} short={short} what="剛才複製的連結" />
      </div>
      <p className="done"><a href={`/p/${short}`}>放好了嗎？打開你的島民證明看看。</a></p>
      <p className="small">頁面上的個人檔案裡看得到這個連結，就成功了。</p>
      <Sketch kind="result" title="放好之後的個人檔案（示意）" told={`你的個人檔案：帳號 @${account}，簡介下面多了一行粗體的連結 ${address}。訪客在你的個人檔案上找的就是這一行。`}>
        <ProfileDrawing name={null} account={`@${account}`} followers={null} link={{ address, found: "訪客找的就是這一行" }} />
      </Sketch>
    </section>,
  );
  return { title: TITLE, kind: "hang", noindex: true, script: true, demo: true, content };
}
