import { useEffect, useState, type ReactNode } from "react";
import type { Account, Choice, Review, Setting } from "../src/admin/account-lookup.ts";

export function scope(setting: Setting | null) {
  return !setting ? "未設定" : setting.only === null ? "全部不顯示" : "只顯示一張";
}

const wording = {
  none: {
    after: "全部不顯示", save: "確認全部不顯示",
    scope: "這項設定也適用於日後列出這個帳號的島民證明，沒有到期日。",
    publication: "公開設定檔會列出平台名稱（Threads）、帳號、設定和設定日期。",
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
      <div><small>改後</small>{wording[choice].after}<b>共 {after.length} 張</b></div>
    </div>
    {hidden.length + shown.length === 0 && <p>目前列出的島民證明不變。</p>}
    {hidden.map(id => <p key={id}>隱去帳號　<code>{id}</code></p>)}
    {shown.map(id => <p key={id}>重新顯示　<code>{id}</code></p>)}
    {limited.map(id => <p key={id}>仍受公文限制　<code>{id}</code></p>)}
    {review.previousAbsent && <p>原先指定的島民證明目前沒有列出這個帳號。</p>}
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
    <label htmlFor="reply">回覆私訊</label>
    <textarea id="reply" readOnly rows={4} value={reply} />
    <p className="muted">請在 Threads 核對收件帳號後，再貼上回覆內容。</p>
    <button type="button" onClick={copyReply}>複製回覆</button>
    <p role="status">{copy}</p>
  </div>;
}

async function request(username: string, choice: Choice, version?: string, signal?: AbortSignal) {
  const body = new URLSearchParams({ username, choice, phase: version ? "apply" : "preview" });
  if (version) {
    body.set("version", version);
    body.set("verified_reply", "yes");
  }
  const response = await fetch("/admin/accounts/data", { method: "POST", mode: "same-origin", redirect: "error", body, signal });
  const review = await response.json() as Review;
  if (!review.before || review.before.username !== username || review.choice !== choice) throw Error("no review");
  return { review, status: response.status };
}

export type Editing = {
  busy: boolean; lock: (busy: boolean) => void; update: (account: Account) => void;
};

type Props = {
  account: Account; children: ReactNode; editing: Editing;
  focus: () => void;
};

export function OwnerRequest({ account, children, editing, focus }: Props) {
  const { busy, lock, update } = editing;
  const [prior, compare] = useState<Review>();
  const { username } = account;
  const [choice, choose] = useState<Choice>();
  const [review, show] = useState<Review>();
  const [checked, check] = useState(false);
  const [receipt, finish] = useState<Review>();
  const [notice, tell] = useState("");
  const [unknown, verify] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!choice) return;
    const controller = new AbortController();
    const { signal } = controller;
    request(username, choice, undefined, signal).then(({ review }) => {
      if (!signal.aborted) show(review);
    }).catch(() => {
      if (!signal.aborted) tell("無法讀取變更前後的資料。請再試一次。");
    });
    return () => controller.abort();
  }, [username, choice, attempt]);

  function edit(next: Choice) {
    check(false);
    tell("");
    show(undefined);
    compare(undefined);
    choose(next);
    retry(n => n + 1);
  }

  async function reconcile(sent: Review) {
    tell("無法確認是否儲存，正在重新查詢。請勿重複送出。");
    verify(true);
    lock(true);
    try {
      const { review: current } = await request(username, sent.choice);
      update(current.before);
      verify(false);
      if (current.available) {
        compare(sent);
        show(current);
        tell("已重新查詢，目前的設定與送出的內容不同。請重新核對。");
      } else {
        finish(current);
      }
    } catch {
      tell("無法查到目前的設定。請先重新查詢。");
    } finally {
      lock(false);
      focus();
    }
  }

  async function submit() {
    if (!checked || !review?.available || busy || unknown) return;
    lock(true);
    check(false);
    tell("");
    try {
      const { review: result, status } = await request(username, review.choice, review.version);
      if (status === 409 || status === 503) {
        compare(status === 409 ? review : undefined);
        show(result);
        update(result.before);
        tell(status === 409 ? "帳號設定、公文限制或列出這個帳號的島民證明已變動。這次沒有儲存，請重新核對。" : "設定未儲存。請重新核對後再試一次。");
      } else if (result.saved && result.date) {
        finish(result);
        update({ username, setting: result.choice === "clear" ? null : { only: null, date: result.date }, visible: result.after });
      } else throw Error("no receipt");
      lock(false);
      focus();
    } catch {
      await reconcile(review);
    }
  }

  if (receipt) return <Receipt review={receipt} sent={receipt.saved ? undefined : review} />;
  const current = review?.before ?? account;
  return <>
    {!choice && children}
    <fieldset className="edit-choice" disabled={busy || unknown}>
      <legend>依最新私訊選擇顯示方式</legend>
      <div className="choices">
        <label><input type="radio" name="choice" value="none" disabled={current.setting?.only === null}
          onChange={() => edit("none")} checked={choice === "none"} />全部不顯示</label>
        <label><input type="radio" name="choice" value="clear" disabled={!current.setting}
          onChange={() => edit("clear")} checked={choice === "clear"} />恢復顯示</label>
      </div>
    </fieldset>
    {notice && <p className="notice" role="alert">{notice}</p>}
    {unknown ? !busy && review && <button onClick={() => reconcile(review)}>重新查詢</button>
      : choice && !review ? notice ? <button onClick={() => edit(choice)}>再試一次</button> : <p>讀取中…</p>
      : review && <>
        {prior && <details open><summary>上次核對的內容</summary><Changes title="送出前的預覽" review={prior} /></details>}
        <Changes review={review} />
        {!review.available ? <p>目前已是這項設定。</p> : <>
          <p className="muted">公開處置紀錄只列日期、動作和原因類別。</p>
          <p className="muted">{wording[review.choice].publication}</p>
          <div className="confirm">
            <label><input type="checkbox" disabled={busy} checked={checked} onChange={event => check(event.target.checked)} />
              我已在 Threads 核對私訊來自 @{username}，且設定符合最新要求。</label>
            <button type="button" onClick={submit} disabled={busy || !checked}>{busy ? "送出中…" : wording[review.choice].save}</button>
          </div>
        </>}
      </>}
  </>;
}
