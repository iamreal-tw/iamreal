import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

type Setting = { only: string | null; date: string };
type Row = Setting & { username: string };
type Account = { username: string; setting: Setting | null; visible: string[] };

function useAccounts<T>(query: string) {
  const [result, setResult] = useState<T | "loading" | "invalid" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      try {
        const response = await fetch("/admin/accounts/data" + query, { mode: "same-origin", redirect: "error", signal });
        const next = response.ok ? await response.json() : response.status === 400 ? "invalid" : "failed";
        if (!signal.aborted) setResult(next);
      } catch {
        if (!signal.aborted) setResult("failed");
      }
    }
    void read();
    return () => controller.abort();
  }, [query, attempt]);
  return { result, retry() { setResult("loading"); setAttempt(n => n + 1); } };
}

function Failure({ message, retry }: { message: string; retry: () => void }) {
  return <div role="alert" className="failure">
    <p>{message}</p>
    <button type="button" onClick={retry}>再試一次</button>
  </div>;
}

const scope = (setting: Setting) => setting.only === null ? "全部不顯示" : "只顯示一張";
const changeLink = <a href="/admin/display-stops#owner-settings">前往「停止顯示」變更設定</a>;

function Details({ account }: { account: Account }) {
  const { setting, visible } = account;
  return <>
    <dl className="grid gap-[12px]">
      <div><dt>目前設定</dt><dd>{setting ? scope(setting) : "未設定"}</dd></div>
      {setting?.only && <div><dt>指定的島民編號</dt><dd><code>{setting.only}</code></dd></div>}
      {setting && <div><dt>設定日期</dt><dd><time>{setting.date}</time></dd></div>}
    </dl>
    <section>
      <h2>查詢頁列出的島民證明</h2>
      {visible.length === 0 ? <p>目前沒有可顯示的島民證明。</p> : <>
        <p>共 {visible.length} 張</p>
        <ul>{visible.map(id => <li key={id}><code>{id}</code></li>)}</ul>
      </>}
      <p className="muted">查詢頁可能因快取而延遲更新，最長 60 秒。</p>
    </section>
    {changeLink}
  </>;
}

function Panel({ username, close }: { username: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { result, retry } = useAccounts<Account>("?username=" + encodeURIComponent(username));
  useLayoutEffect(() => {
    const panel = ref.current!;
    const narrow = matchMedia("(width < 1100px)");
    function open() {
      if (panel.open) panel.close();
      if (narrow.matches) panel.showModal();
      else panel.show();
      panel.querySelector("h2")!.focus({ preventScroll: true });
    }
    open();
    narrow.addEventListener("change", open);
    return () => {
      narrow.removeEventListener("change", open);
      panel.close();
    };
  }, []);
  return <dialog ref={ref} aria-labelledby="account-title" onCancel={event => { event.preventDefault(); close(); }}
    onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); close(); } }}>
    <header className="flex items-center justify-between gap-[12px]">
      <h2 id="account-title" tabIndex={-1}>{typeof result === "string" ? username : "@" + result.username}</h2>
      <button type="button" onClick={close}>關閉</button>
    </header>
    <div aria-live="polite">
      {result === "loading" ? <p>讀取中…</p>
        : result === "invalid" ? <p role="alert">請檢查 Threads 帳號的格式。</p>
        : result === "failed" ? <Failure message="無法讀取這個帳號的顯示設定和查詢頁列出的島民證明。" retry={retry} />
        : <Details account={result} />}
    </div>
  </dialog>;
}

function Workspace() {
  const { result, retry } = useAccounts<Row[]>("");
  const [filter, setFilter] = useState("all");
  const [selection, select] = useState<{ name: string; trigger: HTMLElement } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const rows = Array.isArray(result) ? result.filter(row => filter === "all" || (row.only === null ? "none" : "only") === filter) : [];
  function close() {
    select(null);
    selection?.trigger.focus({ preventScroll: true });
  }
  return <>
    <div className="workspace min-w-0">
      <div className="content">
        <p className="muted">管理後台　/　日常處理</p>
        <h1>帳號顯示管理</h1>
        <form role="search" onSubmit={event => {
          event.preventDefault();
          select({ name: input.current!.value.trim(), trigger: input.current! });
        }}>
          <label htmlFor="username">Threads 帳號</label>
          <div className="search flex items-center gap-[8px]">
            <div className="relative flex-1 min-w-0">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>
              <input ref={input} id="username" type="search" required maxLength={31} autoComplete="off" autoCapitalize="off"
                spellCheck={false} placeholder="例如 @alice" onChange={() => select(null)} />
            </div>
            <button>搜尋</button>
          </div>
          <p className="muted">帳號格式正確不代表帳號存在。請在 Threads 核對私訊來自哪個帳號。</p>
        </form>
        <div className="list-title flex items-center justify-between gap-[8px]">
          <h2>生效中的帳號設定</h2>
          <select aria-label="顯示範圍" value={filter} onChange={event => { setFilter(event.target.value); select(null); }}>
            <option value="all">全部範圍</option>
            <option value="none">全部不顯示</option>
            <option value="only">只顯示一張</option>
          </select>
        </div>
        <div aria-live="polite">
          {result === "loading" ? <p>讀取中…</p>
            : typeof result === "string" ? <Failure message="無法讀取帳號設定。" retry={retry} />
            : rows.length === 0 ? <p className="empty">{result.length ? "沒有符合篩選條件的設定。" : "目前沒有生效中的帳號設定。"}</p>
            : <div>
              <div className="columns muted"><span>帳號</span><span>目前設定</span><span>設定日期</span></div>
              {rows.map(row => <button type="button" key={row.username} className="columns"
                aria-expanded={selection?.name.replace(/^@/, "").toLowerCase() === row.username}
                onClick={event => select({ name: "@" + row.username, trigger: event.currentTarget })}>
                <strong>@{row.username}</strong>
                <span>{scope(row)}{row.only && <code className="block">{row.only}</code>}</span>
                <time>{row.date}</time>
                <span aria-hidden="true">›</span>
              </button>)}
            </div>}
        </div>
        <footer>{changeLink}</footer>
      </div>
    </div>
    {selection && <Panel key={selection.name} username={selection.name} close={close} />}
  </>;
}

createRoot(document.getElementById("accounts")!).render(<Workspace />);
