// How to check a proof: design/copy/check.md. The three things to check,
// each a block of its numbered title, its picture and its sentence, side by
// side on a desktop and one under another on a phone; then the date, with a
// small picture of its line; then what a proof cannot tell; then the line to
// how to verify the proof log. The third thing writes the site's own domain
// (design/copy/test-site.md).
//
// The pictures (./sketch.tsx, check.md 示意圖): the profile with its link in a
// frame, the accounts compared with ＝ and ≠, the domains marked with ○ and
// ✕, the line of the date. The marks are by a domain only, never by an
// account (docs/design/principles.md, 原則 4). The words to look at are on
// the highlighter yellow (<mark>), only inside a picture and never a whole
// account. The profile's link and the picture of the domains write the
// site's own domain too.
import type { ReactNode } from "react";
import type { Document, Site } from "./layout.ts";
import { fromReact } from "./react.ts";
import { ProfileDrawing, Sketch } from "./sketch.tsx";

/** The short ID of the examples (CONTRIBUTING.md). */
const EXAMPLE_SHORT_ID = "7K2Q9FM4XD";

/** One row of the picture of the accounts: what is seen on Threads, ＝ or ≠, the account on the proof. */
function AccountRow({ seen, same }: { seen: ReactNode; same: boolean }) {
  return <div className={`pair${same ? "" : " differ"}`}>
    <p className="side"><span className="label">Threads 上看到的帳號</span><span className="account">{seen}</span></p>
    <span className="relation">{same ? "＝" : "≠"}</span>
    <p className="side"><span className="label">島民證明上的帳號</span><span className="account">@alice</span></p>
  </div>;
}

/** One row of the picture of the domains: its mark, the domain, and under a wrong one what is wrong with it. */
function DomainRow({ domain, why }: { domain: ReactNode; why?: string }) {
  return why === undefined
    ? <p className="domain-row right"><span className="mark">○</span><span className="domain"><b>{domain}</b></span></p>
    : <>
      <p className="domain-row wrong"><span className="mark">✕</span><span className="domain">{domain}</span></p>
      <p className="domain-note">{why}</p>
    </>;
}

/** One of the three things: its numbered title, its picture, its sentence. */
function Thing({ n, title, picture, sentence }: { n: number; title: string; picture: ReactNode; sentence: string }) {
  return <li className="thing">
    <h2><span className="n">{String(n)}</span>{title}</h2>
    {picture}
    <p>{sentence}</p>
  </li>;
}

export async function checkPage(site: Site): Promise<Document> {
  const link = `${site.host}/p/${EXAMPLE_SHORT_ID}`;
  const content = await fromReact(
    <>
      <section className="intro">
        <h1 className="title">如何檢查島民證明</h1>
        <p>看到一張島民證明時，請留意以下幾種情況：</p>
        <ul className="dots">
          <li>有人可能仿冒本網站，製作假的島民證明。</li>
          <li>有人可能把別人的島民證明放在自己的 Threads 個人檔案上，冒充自己有島民證明。</li>
          <li>有人可能在帳號擁有者不知情的情況下，替別人的帳號取得島民證明。</li>
        </ul>
        <p className="lead">因此，請檢查以下三件事。</p>
      </section>
      <ol className="things">
        <Thing
          n={1}
          title="從個人檔案點進來"
          picture={
            <Sketch kind="profile-link" title="Threads 的個人檔案（示意）" told={`@alice 的 Threads 個人檔案。個人簡介下面有一條連結 ${link}，用粗框框起來。`}>
              <ProfileDrawing name={null} account="@alice" link={{ address: link, framed: true, marked: true }} />
            </Sketch>
          }
          sentence="本網站無法阻止有人填上別人的帳號。帳號的個人檔案上有這張證明的連結，才代表這個帳號承認這張證明。"
        />
        <Thing
          n={2}
          title="帳號一字不差"
          picture={
            <Sketch kind="accounts" title="兩邊對照（示意）" told="兩列對照。上一列，Threads 上看到的帳號 @alice 和島民證明上的帳號 @alice 相同；下一列，Threads 上看到的帳號 @alice_（結尾多了一個底線）和島民證明上的帳號 @alice 不同。" note="多了一個底線，是另一個帳號">
              <AccountRow seen="@alice" same={true} />
              <AccountRow seen={<>@alice<mark>_</mark></>} same={false} />
            </Sketch>
          }
          sentence="島民證明上的帳號，要和你看到的 Threads 帳號一模一樣。"
        />
        <Thing
          n={3}
          title={`網域是 ${site.host}`}
          picture={
            <Sketch kind="domains" title="畫面最上方的網域（示意）" told={`三個網域。${site.host} 是島民證明的網站。${site.host}.abc.com 在 ${site.host} 後面多了字，iarnreal.tw 的 rn 看起來像 m，這兩個網域都不是島民證明的網站。`}>
              <DomainRow domain={site.host} />
              <DomainRow domain={<>{site.host}<mark>.abc.com</mark></>} why="後面多了字" />
              <DomainRow domain={<>ia<mark>rn</mark>real.tw</>} why="rn 看起來像 m" />
            </Sketch>
          }
          sentence={`畫面最上方的網域要是 ${site.host}。多一個字，或有一個字只是長得像，都不是。`}
        />
      </ol>
      <section className="date">
        <h2>再看一眼日期</h2>
        <Sketch kind="confirmed" title="島民證明的頁面（示意）" told="島民證明的頁面上的一行：上次用自然人憑證簽署是 12 天前。">
          <p className="date-line">上次用自然人憑證簽署：<mark>12 天前</mark></p>
        </Sketch>
        <p>離上次用自然人憑證簽署越久，越難確定那張卡片現在還有沒有效。我們建議每三個月用自然人憑證簽署一次島民證明。</p>
      </section>
      <section className="limits">
        <h2>島民證明看不出來的事</h2>
        <ul>
          <li>帳號擁有者是否持有自然人憑證。這張島民證明可能是別人替這個帳號取得的。</li>
          <li>島民證明只證明 Threads 上的這個帳號，無法判斷其他平台的同名帳號是不是同一個人。</li>
        </ul>
      </section>
      <p className="verify-line">想驗證每一張島民證明都來自簽署時有效的自然人憑證，請見「<a href="/verify">如何驗證證明紀錄</a>」。</p>
    </>,
  );
  return { title: "如何檢查島民證明", kind: "check", content };
}
