// The pages that ask before a maintainer changes a face's offering or its
// ban (#1546; ADR-0043, 停止提供和禁止使用是兩件事; design/copy/admin.md,
// 卡面的停止提供與禁止使用). Each says whom the change reaches, before the
// button: how many cards chose the face, what they show then, the default
// face and the row, and what becomes of the public picture. The form sends
// the version it was read at (faces.ts, `handlingVersion`); one sent after
// another change is stale, and the page is shown again as it is now.
//
// Written on the server with the shared components (design/ui), as the
// frame is: a native form, no script. Going back to the faces changes
// nothing. Every name is a maintainer's or a designer's words, which React
// escapes.
import { Alert, AlertDescription } from "iamreal-ui/alert.tsx";
import { Button } from "iamreal-ui/button.tsx";
import { Field, FieldDescription, FieldLabel } from "iamreal-ui/field.tsx";
import { Textarea } from "iamreal-ui/textarea.tsx";
import { BAN_REASON_MOST, isSubmission } from "../face-hold.ts";
import type { FaceHandling } from "../faces.ts";
import { html } from "../pages/html.ts";
import { fromReact, raw } from "../pages/react.ts";
import { visibleText } from "../visible-text.ts";
import { thumbnail, type Category } from "./faces-page.ts";
import { type Frame, layout } from "./frame.tsx";

const BACK = "不變更，回卡面";

/** What is said of how many cards chose the face: `cards` is null if that cannot be told now. */
const chosenBy = (cards: number | null): string =>
  cards === null ? "選用這張卡面、現在有帳號的島民證明：目前無法讀取" : `選用這張卡面、現在有帳號的島民證明：${cards} 張`;

function Asked({ handling, cards, problem }: { handling: FaceHandling; cards: number | null; problem?: string }) {
  const { face, version } = handling;
  return <>
    {problem && <Alert role="alert"><AlertDescription><p>{problem}</p></AlertDescription></Alert>}
    <div className="face asked">
      {raw(thumbnail(face))}
      <div>
        <p>代號 <code>{face.code}</code> · 版本 {version}</p>
        <p>{chosenBy(cards)}</p>
      </div>
    </div>
  </>;
}

function Confirm({ path, version, label, children }: { path: string; version: string; label: string; children?: React.ReactNode }) {
  return <form method="post" action={path} className="grid gap-3">
    <input type="hidden" name="version" value={version} />
    {children}
    <p><Button type="submit" size="sm">{label}</Button></p>
  </form>;
}

const back = (code: string) => `/admin/faces#face-${code}`;

/**
 * The page that asks before a face's offering is stopped or resumed
 * (`GET /admin/faces/{code}/offering`). A face whose designer's account was
 * closed has no resume: the page says only what it is.
 */
export async function offeringPage(frame: Frame, handling: FaceHandling, cards: number | null, problem?: string): Promise<string> {
  const { face, offering, version, ban, defaultFace } = handling;
  const stop = offering.state === "offered";
  const name = visibleText(face.name);
  const title = stop ? `停止提供「${name}」` : `恢復提供「${name}」`;
  const content = await fromReact(<>
    <p><a className="back" href={back(face.code)}>{BACK}</a></p>
    <div className="head"><h1>{title}</h1></div>
    <Asked handling={handling} cards={cards} problem={problem} />
    <section className="panel">
      {ban.banned !== null && <p><strong>這張卡面禁止使用中，現在沒有島民證明顯示它，也沒有人能選用。這次的變更在解除禁止後才生效。</strong></p>}
      <p>{stop ? "停止提供後，只有目前使用這張卡面的持卡人可以繼續使用。換成其他卡面後，就無法再選回這張卡面。" : "恢復提供後，持卡人可以再選用這張卡面。"}</p>
      {stop && defaultFace?.code === face.code && <p>這張卡面是網站預設的卡面。停止提供後，沒有選卡面的島民證明仍顯示它。</p>}
      <Confirm path={`/admin/faces/${face.code}/offering`} version={version} label={stop ? "確認停止提供" : "確認恢復提供"}>
        <input type="hidden" name="action" value={stop ? "stop" : "resume"} />
      </Confirm>
    </section>
  </>);
  return layout(title, frame, content);
}

/**
 * The page that asks before a face is banned or its ban lifted (`GET
 * /admin/faces/{code}/ban`). A ban of a submission asks for the reason its
 * designer reads; a face in no category asks which it is listed into again
 * when the ban is lifted (`categories`, those it may be in).
 */
export async function banPage(frame: Frame, handling: FaceHandling, cards: number | null, categories: readonly Category[] | null, problem?: string, reason = ""): Promise<string> {
  const { face, ban, offering, version, shared, defaultFace, inRow, pictureMoving } = handling;
  const lifting = ban.banned !== null;
  const name = visibleText(face.name);
  const title = lifting ? `解除禁止「${name}」` : `禁止使用「${name}」`;
  const isDefault = defaultFace?.code === face.code;
  const shownInstead = defaultFace === null || isDefault ?
    "禁止使用後，使用這張卡面的島民證明都改顯示程式繪製的卡面，持卡人原本的選擇會保留。禁止使用期間，其他持卡人不能選用這張卡面。" :
    `禁止使用後，使用這張卡面的島民證明都改顯示預設卡面「${visibleText(defaultFace.name)}」，持卡人原本的選擇會保留。禁止使用期間，其他持卡人不能選用這張卡面。`;
  const path = `/admin/faces/${face.code}/ban`;
  const content = await fromReact(<>
    <p><a className="back" href={back(face.code)}>{BACK}</a></p>
    <div className="head"><h1>{title}</h1></div>
    <Asked handling={handling} cards={cards} problem={problem} />
    {lifting && pictureMoving && <section className="panel">
      <Alert role="status"><AlertDescription><p>圖檔還沒移到私有儲存空間，原網址可能仍提供這個圖檔。</p></AlertDescription></Alert>
      <Confirm path={path} version={version} label="再移一次圖檔">
        <input type="hidden" name="action" value="ban" />
      </Confirm>
    </section>}
    {lifting ? <section className="panel">
      <p>解除禁止後，沒有改選的島民證明會再顯示這張卡面。這張卡面維持{offering.state === "offered" ? "提供中" : "停止提供"}。</p>
      <p>解除前，本網站會核對公開清單的紀錄和保留的圖檔副本。核對不符時，不會解除禁止。</p>
      <p>公開清單會新增一筆上架紀錄。</p>
      <Confirm path={path} version={version} label="確認解除禁止">
        <input type="hidden" name="action" value="unban" />
        {categories && <fieldset className="grid gap-1">
          <legend>這張卡面不屬於任何分類，要先選至少一個才能重新上架。</legend>
          {categories.map((c) => <label key={c.code} className="check"><input type="checkbox" name="category" value={c.code} /> {c.name}</label>)}
        </fieldset>}
      </Confirm>
    </section> : <section className="panel">
      <p>{shownInstead}</p>
      {isDefault && <p><strong>這張卡面是網站預設的卡面。禁止使用後，沒有選卡面的島民證明也改顯示程式繪製的卡面。</strong></p>}
      {inRow && <p>這張卡面在「你的島民證明」那一排。禁止使用期間，那一排不列出這張卡面。</p>}
      <p>{shared.length ? `其他卡面（${shared.join("、")}）仍使用同一個圖檔，原網址會繼續提供這個圖檔。` :
        "本網站會停止從原網址提供圖檔，在私有儲存空間保留一份副本，供解除禁止時重新從原網址提供。快取中的圖檔可能暫時還能下載。"}</p>
      <p>公開清單會新增一筆下架紀錄。{isSubmission(face) ? "原因只給設計師看。" : ""}</p>
      <Confirm path={path} version={version} label="確認禁止使用">
        <input type="hidden" name="action" value="ban" />
        {isSubmission(face) && <Field>
          <FieldLabel htmlFor="reason">給設計師看的原因</FieldLabel>
          <FieldDescription>{`只寫設計師需要知道的事。不貼檢舉原文、聯絡資料或其他人的個人資料。最多 ${BAN_REASON_MOST} 字。`}</FieldDescription>
          <Textarea id="reason" name="reason" rows={3} maxLength={BAN_REASON_MOST} required defaultValue={reason} />
        </Field>}
      </Confirm>
    </section>}
  </>);
  return layout(title, frame, html`${content}`);
}
