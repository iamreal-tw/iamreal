import { Alert, AlertDescription } from "iamreal-ui/alert.tsx";
import { Button } from "iamreal-ui/button.tsx";
import { Checkbox } from "iamreal-ui/checkbox.tsx";
import { Field, FieldLabel, FieldLegend, FieldSet } from "iamreal-ui/field.tsx";
import { Input } from "iamreal-ui/input.tsx";
import { Label } from "iamreal-ui/label.tsx";
import { RadioGroup, RadioGroupItem } from "iamreal-ui/radio-group.tsx";
import { Textarea } from "iamreal-ui/textarea.tsx";
import { useEffect, useState, type ReactNode } from "react";
import type { Account, Current, Review, Selection, Setting } from "../src/admin/account-lookup.ts";

export function scope(setting: Setting | null) {
  return !setting ? "未設定" : setting.only === null ? "全部不顯示" : "只顯示一張";
}

const wording = {
  none: {
    after: "全部不顯示", save: "確認全部不顯示",
    scope: "這項設定也適用於日後列出這個帳號的島民證明，沒有到期日。",
    publication: "公開設定檔會列出平台名稱（Threads）、帳號、設定和設定日期。",
  },
  only: {
    after: "只顯示一張", save: "確認只顯示這一張",
    scope: "只有這張島民證明能顯示這個帳號。這項設定沒有到期日，公文限制仍然有效。",
    publication: "公開設定檔會列出平台名稱（Threads）、帳號、指定卡片的完整島民編號和設定日期。",
  },
  clear: {
    after: "未設定", save: "確認恢復顯示",
    scope: "取消設定後，日後的島民證明也能顯示這個帳號。公文限制仍然有效。",
    publication: "公開設定檔會移除這個帳號的設定。",
  },
};

function Changes({ review, title = "查詢頁的變化" }: { review: Review; title?: string }) {
  const { before, choice, after, hidden, shown, limited } = review;
  return <div className="changes">
    <h2>{title}</h2>
    <div className="comparison">
      <div><small>改前</small>{scope(before.setting)}{before.setting?.only && <code>{before.setting.only}</code>}<b>共 {before.visible.length} 張</b></div>
      <span aria-hidden="true">→</span>
      <div><small>改後</small>{wording[choice].after}{review.selected && <code>{review.selected}</code>}<b>共 {after.length} 張</b></div>
    </div>
    {hidden.length + shown.length === 0 && <p>目前列出的島民證明不變。</p>}
    {hidden.map(id => <p key={id}>隱去帳號　<code>{id}</code></p>)}
    {shown.map(id => <p key={id}>重新顯示　<code>{id}</code></p>)}
    {limited.map(id => <p key={id}>仍受公文限制　<code>{id}</code></p>)}
    {review.selectedAbsent && <p>這次指定的島民證明目前沒有列出這個帳號。</p>}
    {review.previousAbsent && review.available && <p>原先指定的島民證明目前沒有列出這個帳號。</p>}
    {review.declarations === 0 && <p>目前沒有島民證明列出這個帳號。</p>}
    {choice === "none" && <p>全部不顯示時，查詢頁不會列出島民證明。</p>}
    <p className="muted">{wording[review.choice].scope}</p>
  </div>;
}

function Receipt({ review, sent }: { review: Review; sent?: Review }) {
  const [copy, setCopy] = useState("");
  const { before, choice, saved, pending, url } = review;
  const reply = (choice === "none"
    ? "已依你的要求設定，所有島民證明都不會顯示 @" + before.username + "。"
    : choice === "only"
    ? "已依你的要求設定，只允許以下這張島民證明顯示 @" + before.username + "。\n" + new URL("/p/" + review.selected, url).href
    : "已依你的要求取消 @" + before.username + " 原本的顯示設定。") + "\n\n查看結果：" + url;
  async function copyReply() {
    try {
      await navigator.clipboard.writeText(reply);
      setCopy("已複製");
    } catch {
      setCopy("無法複製，請選取上方的文字自行複製。");
    }
  }
  return <div className="receipt">
    <h2>{saved ? "設定已儲存" : "已重新查詢，目前的設定與送出的內容相同。"}</h2>
    {saved && <p>{saved}</p>}
    {sent ? <>
      <p>無法確認這次儲存的時間和實際影響。</p>
      <p>目前設定　{scope(before.setting)}</p>
      <p>查詢頁列出的島民證明　共 {before.visible.length} 張</p>
      {before.visible.map(id => <p key={id}><code>{id}</code></p>)}
      <Changes title="送出前的預覽" review={sent} />
    </> : <Changes review={review} />}
    <p>{pending ? "公開設定檔仍在更新。" : "公開設定檔已更新。"}</p>
    <p className="muted">查詢頁可能因快取而延遲更新，最長 60 秒。</p>
    <a href={url} target="_blank" rel="noreferrer">開啟查詢頁</a>
    <Label htmlFor="reply">回覆私訊</Label>
    <Textarea id="reply" readOnly rows={choice === "only" ? 6 : 4} value={reply} />
    <p className="muted">請在 Threads 核對收件帳號後，再貼上回覆內容。</p>
    <Button type="button" size="sm" onClick={copyReply}>複製回覆</Button>
    <p role="status">{copy}</p>
  </div>;
}

class ProofIssue extends Error {
  current?: Current;
}

async function request(username: string, selection: Selection, version?: string, signal?: AbortSignal) {
  const body = new URLSearchParams({ username, ...selection, phase: version ? "apply" : "preview" });
  const { choice } = selection;
  if (version) {
    body.set("version", version);
    body.set("verified_reply", "yes");
  }
  const response = await fetch("/admin/accounts/data", { method: "POST", mode: "same-origin", redirect: "error", body, signal });
  const review = await response.json() as Review & { error?: string };
  if (choice === "only") {
    if (response.status === 400 && review.error === "invalid_request") throw new ProofIssue("請輸入本網站的島民證明連結或島民編號。");
    if (response.status === 404 && review.error === "not_unique" && review.before?.username === username) {
      const issue = new ProofIssue("無法確定這個帳號和島民編號對應到哪一張島民證明。請核對帳號，以及你輸入的連結或編號。");
      issue.current = review;
      throw issue;
    }
  }
  if (!review.before || review.before.username !== username || review.choice !== choice) throw Error("no review");
  return { review, status: response.status };
}

export type Editing = {
  busy: boolean; lock: (busy: boolean) => void; update: (current: Current) => void;
};

type Props = {
  account: Account; children: (current: Account) => ReactNode; editing: Editing;
  focus: () => void;
};

/** A button that cannot be pressed yet, as the admin draws one: grey words on the soft grey in a grey frame, not a faded red. */
export const WAITING = "disabled:border disabled:border-line disabled:bg-accent disabled:text-muted-foreground disabled:opacity-100";

export function OwnerRequest({ account, children, editing, focus }: Props) {
  const { busy, lock, update } = editing;
  const [prior, compare] = useState<Review>();
  const { username } = account;
  const [selection, choose] = useState<Selection>();
  const [current, setCurrent] = useState(account);
  const [unmatched, showUnmatched] = useState(false);
  const choice = selection?.choice;
  const empty = selection?.choice === "only" && !selection.only.trim();
  const [review, setReview] = useState<Review>();
  const [checked, check] = useState(false);
  const [receipt, finish] = useState<Review>();
  const [notice, tell] = useState("");
  const [unknown, verify] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!selection || empty) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      request(username, selection, undefined, signal).then(({ review }) => {
        if (!signal.aborted) show(review);
      }).catch(error => {
        if (signal.aborted) return;
        if (error instanceof ProofIssue) failedMatch(error);
        else tell("無法讀取變更前後的資料。請再試一次。");
      });
    }, choice === "only" ? 200 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [username, selection, choice, empty, attempt]);

  function show(next: Review | undefined) {
    // Keep the latest known setting for the radio buttons while editing the proof.
    if (next) setCurrent(next.before);
    setReview(next);
  }

  function edit(next: Selection) {
    check(false);
    tell("");
    show(undefined);
    showUnmatched(false);
    compare(undefined);
    choose(next);
    retry(n => n + 1);
  }

  function failedMatch(issue: ProofIssue) {
    if (issue.current) {
      setCurrent(issue.current.before);
      showUnmatched(true);
      update(issue.current);
    }
    verify(false);
    show(undefined);
    tell(issue.message);
  }

  async function reconcile(sent: Review) {
    if (!selection) return;
    tell("無法確認是否儲存，正在重新查詢。請勿重複送出。");
    verify(true);
    lock(true);
    try {
      const { review: current } = await request(username, selection);
      update(current);
      verify(false);
      if (current.available) {
        compare(sent);
        show(current);
        tell("已重新查詢，目前的設定與送出的內容不同。請重新核對。");
      } else {
        finish(current);
      }
    } catch (error) {
      if (error instanceof ProofIssue && error.current) failedMatch(error);
      else tell("無法查到目前的設定。請先重新查詢。");
    } finally {
      lock(false);
      focus();
    }
  }

  async function submit() {
    if (!selection || !checked || !review?.available || busy || unknown) return;
    lock(true);
    check(false);
    tell("");
    try {
      const { review: result, status } = await request(username, selection, review.version);
      if (status === 409 || status === 503) {
        compare(status === 409 ? review : undefined);
        show(result);
        update(result);
        tell(status === 409 ? "帳號設定、公文限制或列出這個帳號的島民證明已變動。這次沒有儲存，請重新核對。" : "設定未儲存。請重新核對後再試一次。");
      } else if (result.saved && result.date) {
        finish(result);
        const setting = result.choice === "clear" ? null : { only: result.selected, date: result.date };
        update({ before: { username, setting, visible: result.after }, source: setting ? "manual" : null });
      } else throw Error("no receipt");
      lock(false);
      focus();
    } catch (error) {
      if (error instanceof ProofIssue) {
        failedMatch(error);
        lock(false);
        focus();
      } else await reconcile(review);
    }
  }

  if (receipt) return <Receipt review={receipt} sent={receipt.saved ? undefined : review} />;
  return <>
    {(!choice || unmatched) && children(current)}
    <FieldSet className="edit-choice" disabled={busy || unknown}>
      <FieldLegend>依最新私訊選擇顯示方式</FieldLegend>
      <RadioGroup className="grid-cols-2 gap-1.5" value={choice ?? ""} disabled={busy || unknown}
        onValueChange={value => edit(value === "only" ? { choice: "only", only: "" } : { choice: value as "none" | "clear" })}>
        {/* shadcn's choice card: the whole frame is the label. The one chosen is in ink on the soft grey, as the admin's choices are. */}
        {([["none", "全部不顯示", current.setting?.only === null], ["only", "只顯示一張", false], ["clear", "恢復顯示", !current.setting]] as const).map(([value, name, off]) =>
          <FieldLabel key={value} htmlFor={"choice-" + value}
            className="cursor-pointer font-normal has-data-[state=checked]:border-foreground has-data-[state=checked]:bg-accent has-data-[state=checked]:font-bold has-data-disabled:cursor-default has-data-disabled:text-muted-foreground [&>*]:data-[slot=field]:px-2.5 [&>*]:data-[slot=field]:py-0">
            <Field orientation="horizontal" className="min-h-[34px] items-center gap-1.5 max-narrow:min-h-(--min-target)">
              <RadioGroupItem id={"choice-" + value} value={value} disabled={off} />
              {name}
            </Field>
          </FieldLabel>)}
      </RadioGroup>
      {selection?.choice === "only" && <Field className="proof gap-1.5">
        <FieldLabel htmlFor="only">島民證明的連結或島民編號</FieldLabel>
        <Input autoFocus id="only" type="text" name="only" value={selection.only} autoComplete="off" spellCheck={false}
          onChange={event => edit({ choice: "only", only: event.target.value })}
          className="h-[34px] text-sm max-narrow:h-(--min-target) max-narrow:text-base" />
      </Field>}
    </FieldSet>
    {notice && <Alert className="notice"><AlertDescription><p>{notice}</p></AlertDescription></Alert>}
    {unknown ? !busy && review && <Button size="sm" onClick={() => reconcile(review)}>重新查詢</Button>
      : selection && !empty && !review ? notice ? <Button size="sm" onClick={() => edit(selection)}>再試一次</Button> : <p>讀取中…</p>
      : review && <>
        {prior && <details open><summary>上次核對的內容</summary><Changes title="送出前的預覽" review={prior} /></details>}
        <Changes review={review} />
        {!review.available ? <p>目前已是這項設定。</p> : <>
          <p className="muted">公開處置紀錄只列日期、動作和原因類別。</p>
          <p className="muted">{wording[review.choice].publication}</p>
          <div className="confirm">
            <Field orientation="horizontal" className="mb-3 items-start">
              <Checkbox id="verified" disabled={busy} checked={checked} onCheckedChange={value => check(value === true)} className="mt-0.5" />
              <FieldLabel htmlFor="verified" className="font-normal leading-normal">我已在 Threads 核對私訊來自 @{username}，且設定符合最新要求。</FieldLabel>
            </Field>
            <Button type="button" size="sm" className={"w-full " + WAITING} onClick={submit} disabled={busy || !checked}>{busy ? "送出中…" : wording[review.choice].save}</Button>
          </div>
        </>}
      </>}
  </>;
}
