// The page that submits a work (`/works/<ID>/submit`, design/copy/studio.md
// "送審"): the card with the designer's credit, the work's name and topics,
// the terms and the two confirmations. Written on the server with the three
// sites' shared components (design/ui). The editor's script (editor-script.ts)
// saves the name and topics as they are typed and keeps the submit button in
// step; without it, the two forms are sent as they are.
import { Button } from "iamreal-ui/button.tsx";
import { InputGroup, InputGroupInput } from "iamreal-ui/input-group.tsx";
import { Label } from "iamreal-ui/label.tsx";
import { NAME_MOST } from "../../worker/src/face-list.ts";
import { CHECK_ACCOUNTS, checkWords } from "../../worker/src/face-check.ts";
import { proofCard } from "../../worker/src/pages/proof-card.ts";
import { fromReact, raw } from "../../worker/src/pages/react.ts";
import { HOME_MARK, page } from "./pages.ts";
import { faceOf } from "./picture.ts";
import type { StudioSetting } from "./setting.ts";
import { subjectBoxes } from "./subject-boxes.ts";
import { type PublicationTerms, TERMS, TERMS_SHA256 } from "./terms.ts";
import {
  AGREE_TO_TERMS, CONFIRM_RIGHTS, PHONE_NOTE, WORK_PROBLEMS, type WorkProblem, hasReturn, problemOf, returnedReason,
  submissionControls, submissionTitle,
} from "./work-pages.ts";
import { SaveStatus, markedPreview } from "./work-editor.tsx";
import { type Topics, type Work, type WorkFields, appearanceOf } from "./work.ts";

// The heading labels and paragraph ranges only affect presentation.
const REVIEW_TERM_GROUPS = [
  { title: "作品權利", paragraphs: TERMS.slice(0, 1) },
  { title: "授權範圍", paragraphs: TERMS.slice(1, 6) },
  { title: "投稿與審核", paragraphs: TERMS.slice(6, 8) },
  { title: "上架與公開紀錄", paragraphs: TERMS.slice(8, 9) },
  { title: "停止提供與禁止使用", paragraphs: TERMS.slice(9, 12) },
  { title: "終止授權與已散布的內容", paragraphs: TERMS.slice(12) },
];

const PUBLICATION_SUMMARY = [
  "作品的權利仍屬於你或原權利人。",
  "島民證明可以在提供服務、分享及推廣島民證明時使用卡面。外部服務也可以在顯示島民證明時使用卡面。",
  "作品名稱、分類、設計師編號、Threads 署名和圖檔會公開。公開清單只列出目前上架的卡面，顯示目前的作品名稱和署名。發布中斷時，部分資料或圖檔可能已公開。",
  "他人選用你的卡面，不代表你為對方的帳號背書。",
  "販售卡面、製作實體收藏卡等條款排除的用途，須另行取得授權。",
  "系統檢查通過後即可上架。圖檔、字色和漸層不能更換。",
  "你可以自行下架。下架時本次授權終止，我們會保留私有圖檔。重新上架須重新授權。下架前已合法分享的內容通常不受影響。因侵權、個人資料相關問題或法律要求而下架時，我們會依實際情況處理。",
];

function ReviewTerms() {
  return <>
    <section className="terms" aria-labelledby="review-terms-title">
      <h2 id="review-terms-title">卡面投稿及授權條款</h2>
      {REVIEW_TERM_GROUPS.map(({ title, paragraphs }) => <div key={title}>
        <h3>{title}</h3>
        {paragraphs.length === 1
          ? <p>{paragraphs[0]}</p>
          : <ul>{paragraphs.map(paragraph => <li key={paragraph}>{paragraph}</li>)}</ul>}
      </div>)}
    </section>
    <p>上架後，你不能自行更改作品名稱、圖檔、字色、漸層、分類或 mini 卡面的取景。</p>
  </>;
}

function PublicationConsentText({ terms }: { terms: PublicationTerms }) {
  return <>
    <h2>權利摘要</h2>
    <ul>{PUBLICATION_SUMMARY.map(point => <li key={point}>{point}</li>)}</ul>
    <h2>卡面投稿及授權條款</h2>
    <div className="terms publication-terms" tabIndex={0}>
      {terms.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
    </div>
  </>;
}

/** The settings form, with the values of a save that was not taken. */
function Details({ work, typed, topics, publish }: { work: Work; typed: WorkFields; topics: Topics; publish: boolean }) {
  const action = publish ? "發布" : "送審";
  return <form id="work-editor" method="post" action={`/works/${work.id}`} autoComplete="off">
    <input type="hidden" name="step" value="details" />
    <input type="hidden" name="appearance" value={appearanceOf(typed)} />
    <input type="hidden" name="revision" value={work.revision} />
    <h2>作品資料</h2>
    <Label htmlFor="name" className="mt-6 mb-1.5 block text-[length:inherit] leading-[inherit] font-bold text-foreground">名稱</Label>
    <InputGroup className="min-h-9 px-1.5 max-narrow:min-h-(--min-target)">
      <InputGroupInput id="name" name="name" type="text" autoComplete="off" defaultValue={typed.name} aria-describedby="name-note" className="py-1 text-[length:inherit]" />
    </InputGroup>
    <p className="note" id="name-note">{`${action}前請填寫作品名稱，最多 ${NAME_MOST} 個字。`}</p>
    <fieldset>
      <legend>分類</legend>
      <p className="note">{`這張圖畫的是什麼？${action}前請勾選至少一個分類，可複選。`}</p>
      <div id="work-subjects" tabIndex={-1}>{raw(subjectBoxes(typed.subjects, topics))}</div>
    </fieldset>
    <noscript><Button type="submit" variant="outline" size="sm">儲存作品</Button></noscript>
  </form>;
}

/** The two confirmations: native boxes, so that the form is sent as it is, and both required. */
function Consent() {
  return <>
    <label className="check"><input type="checkbox" name="rights" value="yes" required className="size-4 accent-foreground" />{` ${CONFIRM_RIGHTS}`}</label>
    <label className="check"><input type="checkbox" name="agree" value="yes" required className="size-4 accent-foreground" />{` ${AGREE_TO_TERMS}`}</label>
  </>;
}

/** Only the saved revision is submitted. Editing and consent use separate forms. */
export async function submitPage(setting: StudioSetting, work: Work, problem: WorkProblem | null = null, {
  publication = null, owner = null, topics = null, typed,
}: { publication?: PublicationTerms | null; owner?: string | null; topics?: Topics; typed?: WorkFields } = {}): Promise<string> {
  const publish = !!publication;
  const returned = hasReturn(work);
  const title = submissionTitle(work, publish);
  const credit = owner ? `署名：@${owner}` : null;
  const { canSubmit, note } = submissionControls(work, topics, !!typed, publish);
  const card = proofCard(checkWords(owner ?? CHECK_ACCOUNTS[0]), { face: faceOf(typed ?? work), picturePath: `/works/${work.id}/copy.png?picture=${work.pictureVersion}`, heading: "h2" });
  const changed = publish && !typed && (problem === "changed" || problem === "missing");
  const body = await fromReact(<>
    <header className="work-toolbar">
      {raw(HOME_MARK)}
      <div className="work-identity">
        <a href={`/works/${work.id}`} data-back="">回到畫布</a>
        <h1>{title}</h1>
      </div>
      <SaveStatus problem={typed && problem ? WORK_PROBLEMS[problem] : null} failed={WORK_PROBLEMS.save_failed} onPhone={returned} />
    </header>
    <div className="submission">
      {returned ? null : raw(PHONE_NOTE)}
      <div className={returned ? undefined : "desktop-only"}>
        {changed ? <p className="problem" role="alert">請核對已儲存的作品資料和署名，再重新勾選兩個確認框。</p> : raw(problemOf(setting, typed ? null : problem))}
        {returned ? <section className="work-return"><h2>退回理由</h2>{raw(returnedReason(work))}</section> : null}
        {returned && credit ? <p className="phone-only">{credit}</p> : null}
        <div className="work-details">
          <figure className="desktop-only">
            {raw(markedPreview(card, "live-card"))}
            <figcaption>{credit}</figcaption>
            <p className="note">卡上的帳號、「第 N 張」和日期都是例子。</p>
          </figure>
          <Details work={work} typed={typed ?? work} topics={topics} publish={publish} />
        </div>
        <div className="work-rights">
          {publication ? <PublicationConsentText terms={publication} /> : <ReviewTerms />}
          <form id="work-confirm" method="post" action={`/works/${work.id}/submit`} autoComplete="off">
            <input type="hidden" name="revision" value={work.revision} />
            <input type="hidden" name="terms" value={publication?.hash ?? TERMS_SHA256} />
            {publish ? <input type="hidden" name="publish" value={owner ?? ""} /> : null}
            <Consent />
            <noscript><p>{publish ? "啟用 JavaScript 後才能發布作品。" : "本網站只會送出已儲存的作品內容。如有修改，請先按「儲存作品」再送審。"}</p></noscript>
            <div id="work-submit-note" role="status">{raw(note)}</div>
            <div id="work-submit">
              <Button type="submit" size="sm" disabled={!canSubmit || publish} data-publish-ready={canSubmit && publish ? "" : undefined}
                className="mt-3 min-h-9 text-[length:inherit] max-narrow:min-h-(--min-target)">{publish ? "發布" : "送審"}</Button>
            </div>
            {publish ? null : <p className="note">送審之後不能修改。審核的結果會顯示在作品的頁面上；作品上架或被退回時，會寄信通知你。</p>}
          </form>
        </div>
      </div>
    </div>
  </>);
  return page(setting, title, body, { workspace: true, editor: true });
}
