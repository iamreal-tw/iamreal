// The settings kept apart from the arrangement's draft (design/copy/admin.md,
// "投稿開關和預設卡面"): topic submissions and the default face. Each
// is confirmed on its own and takes effect at once; the draft is
// neither sent nor dropped, and the result is told where it was asked.
// Setting one again is the same setting, so a lost answer is sent again.
import { Alert, AlertDescription } from "iamreal-ui/alert.tsx";
import { Button } from "iamreal-ui/button.tsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Arrangement, Order } from "../src/arrangement.ts";
import { mayOpenTopic } from "../src/studio-topics.ts";
import { QUIET, WAITING } from "./controls.tsx";

type Card = Arrangement["cards"][number];

const CONFIRM = { type: "button", size: "sm", className: WAITING } as const;
const UNKNOWN = {
  topic: "無法確認投稿設定是否已變更。排列草稿仍在這一頁，請再試一次。",
  default: "無法確認預設卡面是否已更換。排列草稿仍在這一頁，請再試一次。",
};
const DRAWN = "程式繪製的卡面（點排成的台灣）";

/** What a setting's path answered: its status and JSON, or null when no answer was read. */
async function send<T>(path: string, fields: Record<string, string>): Promise<{ status: number; body: T } | null> {
  try {
    const response = await fetch(`/admin/face-settings/${path}`, { method: "POST", mode: "same-origin", redirect: "error", body: new URLSearchParams(fields) });
    if (!response.headers.get("content-type")?.startsWith("application/json")) return null;
    return { status: response.status, body: await response.json() as T };
  } catch {
    return null;
  }
}

/** Where a setting is: shown, being confirmed, being sent, or with what came of it (and whether sending it again is offered). */
type Step = { at: "idle" } | { at: "confirm" } | { at: "busy" } | { at: "told"; message: string; retry?: () => void };

/** The result of a setting, focused when it comes so that the keyboard and a screen reader are where it is told. */
function Told({ step }: { step: Step }) {
  const here = useRef<HTMLDivElement>(null);
  useEffect(() => { if (step.at === "told") here.current?.focus(); }, [step]);
  if (step.at === "busy") return <p role="status">處理中…</p>;
  if (step.at !== "told") return null;
  return <div ref={here} tabIndex={-1} className="setting-told" role="status">
    <Alert><AlertDescription><p>{step.message}</p>
      {step.retry && <Button {...QUIET} onClick={step.retry}>再試一次</Button>}
    </AlertDescription></Alert>
  </div>;
}

/** The check before a setting: what it does, then cancel (focused first, as the admin's other confirmations) and confirm. */
function Check({ children, confirm, label, cancel }: { children: ReactNode; confirm: () => void; label: string; cancel: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  return <div className="setting-check" role="group" aria-label={label}>
    {children}
    <div className="buttons">
      <Button {...QUIET} ref={first} onClick={cancel}>取消</Button>
      <Button {...CONFIRM} onClick={confirm}>{label}</Button>
    </div>
  </div>;
}

/** A category's submissions: opened or closed for designers at once. Only a saved category that may be a topic (#1497) has the switch. */
export function TopicSwitch({ saved, draft, listed, done }: {
  saved?: Order; draft: Order; listed: number; done: (open: boolean) => void;
}) {
  const [step, go] = useState<Step>({ at: "idle" });
  const trigger = useRef<HTMLButtonElement>(null);
  if (!mayOpenTopic(draft.code)) return <p className="topic-switch">這個分類不能開放投稿。</p>;
  if (!saved) return <p className="topic-switch">儲存這個分類後，才能開放投稿。</p>;
  const open = !saved.topic;
  const name = saved.name;
  async function turn() {
    go({ at: "busy" });
    const answer = await send<{ result: string; topic?: boolean }>("category/submissions", { code: saved!.code, open: open ? "yes" : "no" });
    if (answer?.status === 200 && answer.body.topic === open) {
      done(open);
      go({ at: "told", message: open ? `已開放「${name}」投稿。` : `「${name}」已停止接受投稿。` });
    } else if (answer?.status === 400) go({ at: "told", message: "找不到這個分類，投稿設定沒有變更。" });
    else go({ at: "told", message: UNKNOWN.topic, retry: turn });
  }
  const cancel = () => { go({ at: "idle" }); requestAnimationFrame(() => trigger.current?.focus()); };
  return <div className="topic-switch">
    <div className="buttons">
      <p>{saved.topic ? "目前開放投稿。" : "目前不接受投稿。"}</p>
      <Button {...QUIET} ref={trigger} id="topic-switch" disabled={step.at === "confirm" || step.at === "busy"} onClick={() => go({ at: "confirm" })}>
        {saved.topic ? "停止接受投稿" : "開放投稿"}
      </Button>
    </div>
    {step.at === "confirm" && <Check label={open ? "確認開放投稿" : "確認停止接受投稿"} confirm={turn} cancel={cancel}>
      <p>{open ? `確認後，設計師送審和調整題材時，可以選「${name}」。`
        : `確認後，設計師送審和調整題材時，不能再選「${name}」。已在這個分類的 ${listed} 張卡面仍在架上，也留在這個分類。`}</p>
      {(draft.name !== saved.name || draft.description !== saved.description) && <p>設計師看到的是已儲存的名稱和說明。</p>}
      {!open && <p>已送審並選了這個題材的作品，核准時要改選其他題材。</p>}
    </Check>}
    <Told step={step} />
  </div>;
}

/** The default face: one that is listed, or the one the Worker draws (null). */
export function DefaultFace({ cards, face, done }: { cards: Card[]; face: string | null; done: (face: string | null) => void }) {
  const [step, go] = useState<Step>({ at: "idle" });
  const [picking, pick] = useState(false);
  const [chosen, choose] = useState<string | null>(face);
  /** Faces the server refused since the page read the list (taken down or banned meanwhile): no longer offered. */
  const [refused, refuse] = useState<string[]>([]);
  const trigger = useRef<HTMLButtonElement>(null);
  const set = face === null ? undefined : cards.find(c => c.code === face);
  const listed = cards.filter(c => c.listed && !c.limited && !refused.includes(c.code));
  const named = (code: string | null) => code === null ? null : cards.find(c => c.code === code)?.name ?? code;
  const chosenName = named(chosen);
  const close = () => { pick(false); requestAnimationFrame(() => trigger.current?.focus()); };
  async function change() {
    const sent = chosen;
    go({ at: "busy" });
    const answer = await send<{ result: string; defaultFace?: string | null }>("default", { face: sent ?? "" });
    if (answer?.status === 200 && answer.body.defaultFace === sent) {
      done(sent);
      pick(false);
      go({ at: "told", message: sent === null ? "已將預設卡面換成程式繪製的卡面。" : `已將預設卡面換成「${named(sent)}」。` });
    } else if (answer?.status === 400) {
      if (sent !== null) refuse([...refused, sent]);
      choose(face);
      go({ at: "told", message: answer.body.result === "limited_face" ? "限定卡面不能當預設卡面。" : "這張卡面已下架或禁止使用，不能當預設卡面。請重新選擇。" });
    }
    else go({ at: "told", message: UNKNOWN.default, retry: change });
  }
  return <section className="panel" id="default" aria-labelledby="default-title">
    <h2 id="default-title">預設卡面</h2>
    <p>沒有選卡面的島民證明，和所選卡面已下架或禁止使用的島民證明，顯示這一張。</p>
    {set?.listed ? <div className="now"><img alt="" src={`/admin/faces/${set.code}/thumbnail`} /><p>目前是「{set.name}」。</p></div>
      : <p>{face === null ? "目前是程式繪製的卡面（點排成的台灣）。" : `預設卡面設為「${named(face)}」，但這張卡面已下架或禁止使用，目前改顯示程式繪製的卡面。`}</p>}
    {!picking ? <Button {...QUIET} ref={trigger} onClick={() => { choose(face); go({ at: "idle" }); pick(true); }}>更換預設卡面</Button>
      : <fieldset className="default-pick" disabled={step.at === "busy"}>
        <legend className="sr-only">更換預設卡面</legend>
        <div className="pick">
          {[null, ...listed.map(c => c.code)].map(code => <label key={code ?? ""}>
            <input type="radio" name="default-face" value={code ?? ""} checked={chosen === code} autoFocus={chosen === code}
              onChange={() => { choose(code); go({ at: "idle" }); }} />
            {code !== null && <img alt="" loading="lazy" src={`/admin/faces/${code}/thumbnail`} />}
            <span>{code === null ? DRAWN : named(code)}</span>
          </label>)}
        </div>
        {chosen !== face && <p>{chosen === null ? "確認後，沒有選卡面的島民證明，和所選卡面已下架或禁止使用的島民證明，都改顯示程式繪製的卡面。持卡人原本的選擇不變。"
          : `確認後，沒有選卡面的島民證明，和所選卡面已下架或禁止使用的島民證明，都改顯示「${chosenName}」。持卡人原本的選擇不變。`}</p>}
        {chosen !== face && <><p>首頁最上方的示意卡也改用這一張。</p><p>公開頁面可能因快取而延遲更新，最長 60 秒。</p></>}
        <div className="buttons">
          <Button {...QUIET} onClick={close}>取消</Button>
          {chosen !== face && <Button {...CONFIRM} id="confirm-default" onClick={change}>確認更換預設卡面</Button>}
        </div>
      </fieldset>}
    <Told step={step} />
  </section>;
}
