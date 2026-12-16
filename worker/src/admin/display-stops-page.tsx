// The pages of 公文處置 (display-stops.ts): the form and the stops in
// effect, a preview, and what was done. Written on the server with the
// shared components (design/ui), as the frame is: native forms, no script.
// A form that is turned away is shown again with what was typed. The
// authority and the reference are a maintainer's words, which React
// escapes; they are never published.
import { Alert, AlertDescription } from "iamreal-ui/alert.tsx";
import { Button } from "iamreal-ui/button.tsx";
import { Input } from "iamreal-ui/input.tsx";
import { Label } from "iamreal-ui/label.tsx";
import { TOOL } from "../../admin-ui/controls.tsx";
import type { ActiveStop, OfficialReview, Shown } from "../display-stops.ts";
import { fromReact } from "../pages/react.ts";
import { DISPLAY_STOPS_PATH, DISPLAY_STOPS_TITLE, NO_FIELDS, OFFICIAL_PROBLEMS, type OfficialProblem, type Places, STOP_FIELDS, type StopFields, type StopForm } from "./display-stops.ts";
import { type Frame, layout } from "./frame.tsx";

const ACTION = { stop: "停止顯示", resume: "恢復顯示" } as const;
const SHOWN: Record<Shown, string> = { shown: "顯示", account_owner: "依帳號擁有者的設定隱去", official_document: "依公文隱去" };
const BACK = "不變更，回公文處置";
const CACHE = "本網站的頁面可能因快取而延遲更新，最長 60 秒。";
const THREADS_PREVIEW = "Threads 上已貼出的連結預覽，要等 Threads 重新讀取島民證明頁才會更新。";
/** A list of facts: the names in a narrow column, as the review pages have them. */
const FACTS = "my-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 [&_dd]:m-0 [&_dt]:text-muted-foreground";

function Problem({ problem }: { problem: OfficialProblem | undefined }) {
  return problem === undefined ? null : <Alert role="alert"><AlertDescription><p>{OFFICIAL_PROBLEMS[problem]}</p></AlertDescription></Alert>;
}

function TextField({ name, label, value, max }: { name: keyof StopFields; label: string; value: string; max: number }) {
  return <div className="field">
    <Label htmlFor={name} className="mb-1.5">{label}</Label>
    <Input id={name} name={name} type="text" className={TOOL} required maxLength={max} defaultValue={value} autoComplete="off" spellCheck={false} />
  </div>;
}

/** The page of 公文處置: the form to stop display, shown again with what was typed when it is turned away, and the stops in effect. */
export async function officialStopsPage(frame: Frame, stops: readonly ActiveStop[], places: Places, form: StopForm = {}): Promise<string> {
  const fields = form.fields ?? NO_FIELDS;
  const content = await fromReact(<>
    <h1>{DISPLAY_STOPS_TITLE}</h1>
    <p>依公文停止顯示一張島民證明上的一個 Threads 帳號。帳號擁有者自己的要求，請到「<a href="/admin/accounts">帳號顯示管理</a>」處理。</p>
    <div className="operation-layout">
      <section className="panel" id="stop" tabIndex={-1}>
        <h2>停止顯示</h2>
        <Problem problem={form.problem} />
        <form method="post" action={`${DISPLAY_STOPS_PATH}/stop`}>
          <TextField name="proof" label="島民證明的連結或島民編號" value={fields.proof} max={256} />
          <TextField name="username" label="Threads 帳號" value={fields.username} max={32} />
          {form.ordinals && <fieldset>
            <legend>第幾張島民證明</legend>
            <div className="choices">
              {form.ordinals.map(n => <label key={n}><input type="radio" name="ordinal" value={String(n)} required defaultChecked={fields.ordinal.trim() === String(n)} />{`第 ${n} 張島民證明`}</label>)}
            </div>
          </fieldset>}
          <TextField name="authority" label="機關" value={fields.authority} max={100} />
          <TextField name="reference" label="文號" value={fields.reference} max={100} />
          <div className="operation-actions"><Button type="submit" size="sm">預覽</Button></div>
        </form>
      </section>
      <section className="panel" id="current" tabIndex={-1}>
        <h2>生效中的公文處置</h2>
        <p><a className="next" href={places.log} rel="noreferrer">查看公開紀錄</a></p>
        {stops.length === 0 ? <p>目前沒有依公文停止顯示的帳號。</p> : <ul className="grid gap-1 p-0">{stops.map(stop =>
          <li key={stop.stopId} id={`stop-${stop.stopId}`} tabIndex={-1} className="list-none bg-accent px-3 py-2.5">
            <p><code>{stop.shortId}</code>{` · 第 ${stop.ordinal} 張島民證明 · @${stop.username} · ${stop.date}`}</p>
            <p>{`機關 ${stop.authority} · 文號 ${stop.reference}`}</p>
            <form method="post" action={`${DISPLAY_STOPS_PATH}/resume`}>
              <input type="hidden" name="stop_id" value={stop.stopId} />
              <Button type="submit" size="sm" variant="outline">預覽恢復顯示</Button>
            </form>
          </li>)}</ul>}
      </section>
    </div>
  </>);
  return layout(DISPLAY_STOPS_TITLE, frame, content);
}

/** The target, the document and what the pages show, as the preview and the result say them. */
function Facts({ review, places }: { review: OfficialReview; places: Places }) {
  const { target, evidence, before, after } = review;
  const proof = new URL(`/p/${target.shortId}`, places.site).href;
  const account = new URL(`/threads/@${target.username}`, places.site).href;
  return <>
    <section className="panel">
      <h2>對象</h2>
      <dl className={FACTS}>
        <dt>島民編號</dt><dd><code>{target.shortId}</code>{` · 第 ${target.ordinal} 張島民證明`}</dd>
        <dt>Threads 帳號</dt><dd>{`@${target.username}`}</dd>
      </dl>
      <p>{target.current ? "這張島民證明目前宣告這個帳號。" : "這張島民證明曾宣告這個帳號，目前沒有宣告它。"}</p>
      <p><a className="next" href={proof} rel="noreferrer">開啟島民證明頁</a>{" "}<a className="next" href={account} rel="noreferrer">開啟查詢頁</a></p>
    </section>
    <section className="panel">
      <h2>依據</h2>
      <dl className={FACTS}>
        <dt>原因類別</dt><dd>公文</dd>
        <dt>機關</dt><dd>{evidence.authority}</dd>
        <dt>文號</dt><dd>{evidence.reference}</dd>
      </dl>
    </section>
    <section className="panel">
      <h2>顯示的變化</h2>
      <dl className={FACTS}>
        <dt>改前</dt><dd>{SHOWN[before]}</dd>
        <dt>改後</dt><dd>{SHOWN[after]}</dd>
      </dl>
      {review.action === "stop" ? <>
        <p>{target.current ? `島民證明頁、預覽圖和紀錄清單不再顯示 @${target.username}。` : `島民證明頁的紀錄清單不再顯示 @${target.username}。`}</p>
        {target.current && before === "shown" && <p>查詢頁不再列出這張島民證明。</p>}
        {before === "account_owner" && <p>即使帳號擁有者之後取消設定，這張島民證明仍不會顯示這個帳號。</p>}
      </> : after === "shown" ? <>
        <p>{target.current ? `島民證明頁、預覽圖和紀錄清單會重新顯示 @${target.username}。` : `島民證明頁的紀錄清單會重新顯示 @${target.username}。`}</p>
        {target.current && <p>查詢頁會重新列出這張島民證明。</p>}
      </> : <p>恢復後，這張島民證明仍依帳號擁有者的設定隱去這個帳號。帳號擁有者的設定不會改變。</p>}
    </section>
  </>;
}

/** The line of the public file, in words. */
const lineWords = ({ line }: OfficialReview): string => `日期 ${line.date}、動作「${ACTION[line.action]}」、原因類別「公文」`;

/** The preview of a stop or of its lifting: what is confirmed, and the button. */
export async function officialPreviewPage(frame: Frame, review: OfficialReview, places: Places, fields: StopFields | null, problem?: OfficialProblem): Promise<string> {
  const title = `預覽${ACTION[review.action]}`;
  const path = `${DISPLAY_STOPS_PATH}/${review.action}`;
  const back = review.stopId ? `${DISPLAY_STOPS_PATH}#stop-${review.stopId}` : `${DISPLAY_STOPS_PATH}#stop`;
  const kept = fields === null ? [["stop_id", review.stopId!]] : [...STOP_FIELDS.filter(name => name !== "ordinal").map(name => [name, fields[name]]), ["ordinal", String(review.target.ordinal)]];
  const content = await fromReact(<>
    <h1>{title}</h1>
    <Problem problem={problem} />
    <div className="operation-stack">
      <Facts review={review} places={places} />
      <section className="panel">
        <h2>會公開的內容</h2>
        <p>{`公開處置紀錄會新增一行：${lineWords(review)}。`}</p>
        <p>機關和文號不會公開。</p>
        <p>{`證明紀錄和宣告總覽不受影響，仍留有 @${review.target.username}。`}</p>
      </section>
      <form method="post" action={path} className="panel">
        {kept.map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <input type="hidden" name="version" value={review.version} />
        <label className="check"><input type="checkbox" name="checked" value="yes" required />我已核對公文載明的對象、機關和文號。</label>
        <div className="operation-actions">
          <Button type="submit" size="sm">{`確認${ACTION[review.action]}`}</Button>
          {fields !== null && <Button type="submit" size="sm" variant="outline" name="edit" value="yes" formNoValidate>修改</Button>}
        </div>
      </form>
      <p><a className="back" href={back}>{BACK}</a></p>
    </div>
  </>);
  return layout(title, frame, content);
}

/** What was done, and where to check it. */
export async function officialDonePage(frame: Frame, review: OfficialReview, places: Places): Promise<string> {
  const title = `已${ACTION[review.action]}`;
  const content = await fromReact(<>
    <h1>{title}</h1>
    <Facts review={review} places={places} />
    <section className="panel">
      <h2>公開處置紀錄</h2>
      <p>{`已新增一行：${lineWords(review)}。`}</p>
      <p><a className="next" href={places.log} rel="noreferrer">查看公開紀錄</a></p>
      <p className="text-muted-foreground">{CACHE}</p>
      <p className="text-muted-foreground">{THREADS_PREVIEW}</p>
    </section>
    <p><a className="back" href={`${DISPLAY_STOPS_PATH}#current`}>回公文處置</a></p>
  </>);
  return layout(title, frame, content);
}
