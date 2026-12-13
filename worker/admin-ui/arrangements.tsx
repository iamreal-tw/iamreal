import { useEffect, useRef, useState, type DragEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  type Arrangement, type Conflict, type SavedArrangement,
  availableCodes, mergeArrangement, orders, resolveConflicts, sameOrder, withHidden,
} from "../src/arrangement.ts";

const endpoint = "/admin/face-settings/data";
const rowName = "「你的島民證明」下方推薦列";
const listName = (list: Arrangement["lists"][number]) => list.code ? list.name : rowName;

async function readArrangement(signal?: AbortSignal): Promise<Arrangement> {
  const response = await fetch(endpoint, { mode: "same-origin", redirect: "error", signal });
  if (!response.ok) throw new Error();
  return response.json();
}

function Start() {
  const [initial, setInitial] = useState<Arrangement | null>(null);
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    readArrangement(signal).then(data => { if (!signal.aborted) setInitial(data); })
      .catch(() => { if (!signal.aborted) fail(true); });
    return () => controller.abort();
  }, [attempt]);
  if (initial) return <Editor initial={initial} />;
  return failed ? <p role="alert">無法讀取排列。 <button onClick={() => { fail(false); retry(attempt + 1); }}>重新載入</button></p>
    : <p role="status">讀取中…</p>;
}

function useLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    const forms = Array.from(document.querySelectorAll<HTMLFormElement>("#other-settings form"));
    for (const form of forms) { form.target = "_blank"; form.rel = "noopener"; }
    return () => {
      window.removeEventListener("beforeunload", warn);
      for (const form of forms) { form.removeAttribute("target"); form.removeAttribute("rel"); }
    };
  }, [dirty]);
}

function Decisions({ state, items, choose }: {
  state: Arrangement; items: Conflict[]; choose: (item: Conflict, latest: boolean) => void;
}) {
  const category = (code: string) => listName(state.lists.find(c => c.code === code)!);
  const card = (code: string) => `${state.cards.find(f => f.code === code)!.name}（${code}）`;
  return <div className="decisions">
    {items.map(item => {
      const key = item.kind + "." + item.code;
      if (item.kind === "removed") return <section key={key}>
        <h3>分類 <code>{item.code}</code> 已移除，無法儲存這個分類的排列。</h3>
        <button onClick={() => choose(item, false)}>保留其他變更</button>
      </section>;
      const topics = item.kind === "topics";
      const describe = (codes: string[]) => codes.map(topics ? category : card).join(topics ? "、" : " → ") || "無";
      return <section key={key}>
        <h3>{topics ? card(item.code) : category(item.code)}</h3>
        <p>{topics ? "這張卡面的題材也有變更。請選擇要保留的題材。" : "排列也有變更。請選擇要保留的順序。"}</p>
        <p>草稿：{describe(item.mine)}</p><p>最新：{describe(item.latest)}</p>
        <div className="buttons"><button onClick={() => choose(item, false)}>保留草稿</button>
          <button onClick={() => choose(item, true)}>採用最新資料</button></div>
      </section>;
    })}
  </div>;
}

function Editor({ initial }: { initial: Arrangement }) {
  const [current, setCurrent] = useState(initial);
  const [draft, setDraft] = useState(() => orders(initial));
  const [active, select] = useState(() => initial.lists[0]!.code);
  const [adding, setAdding] = useState(false);
  const [query, search] = useState("");
  const [selected, check] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, tell] = useState("");
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [adopted, setAdopted] = useState<Conflict[]>([]);
  const positions = useRef(new Map<string, number>());
  const drag = useRef<string | null>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const changed = draft.filter((list, i) => !sameOrder(list.faces, current.lists[i]!.faces));
  const dirty = changed.length > 0 || conflicts.length > 0;
  useLeaveWarning(dirty);
  const cards = new Map(current.cards.map(card => [card.code, card]));
  const available = availableCodes(current);
  const index = draft.findIndex(c => c.code === active);
  const list = draft[index]!;
  const info = current.lists[index]!;
  const visible = list.faces.filter(code => available.has(code));
  const canJoin = (category: string, code: string) => category !== "official" || cards.get(code)!.official;
  const members = new Set(list.faces);
  const candidates = current.cards.filter(f => f.available && !members.has(f.code) && canJoin(active, f.code)).map(f => f.code);
  const matching = (adding ? candidates : visible).filter(code => {
    const face = cards.get(code)!;
    return [face.name, face.credit, code].some(s => s.toLowerCase().includes(query.trim().toLowerCase()));
  });
  const frozen = busy || conflicts.length > 0;

  function tab(code: string, add = false) {
    if (!adding) positions.current.set(active, window.scrollY);
    const top = add ? 0 : positions.current.get(code) ?? 0;
    requestAnimationFrame(() => window.scrollTo(0, top));
    select(code);
    setAdding(add);
    search("");
    check([]);
  }

  function change(target: string, next: string[]) {
    setDraft(draft.map((c, i) => c.code === target ? { ...c, faces: withHidden(next, current.lists[i]!.faces, available) } : c));
    tell("");
  }

  function addTo(target: string, codes: string[]) {
    const dest = draft.find(c => c.code === target)!;
    if (codes.some(code => !canJoin(target, code))) {
      tell("設計師投稿的卡面不能加入這個分類。");
      return;
    }
    const existing = dest.faces.filter(code => available.has(code));
    change(target, [...new Set([...existing, ...codes])]);
    tab(target);
  }

  function move(code: string, at: number) {
    const next = visible.filter(f => f !== code);
    next.splice(at, 0, code);
    change(active, next);
    requestAnimationFrame(() => {
      const row = document.getElementById("place." + code);
      row?.scrollIntoView({ block: "nearest" });
      if (document.activeElement === document.body) row?.querySelector("input")?.focus({ preventScroll: true });
    });
  }

  function startDrag(event: DragEvent, code: string) {
    drag.current = code;
    event.dataTransfer.setData("text/plain", code);
    event.dataTransfer.effectAllowed = "copyMove";
  }

  function drop(event: DragEvent, target: string, at?: number) {
    event.preventDefault();
    const code = drag.current;
    drag.current = null;
    if (!code || frozen) return;
    if (at !== undefined && !adding) move(code, at);
    else addTo(target, selected.includes(code) ? selected : [code]);
  }

  function cancel() {
    setDraft(orders(current));
    setConflicts([]);
    setAdopted([]);
    tab(active);
    tell("已放棄全部變更。");
  }

  async function sync(save: boolean) {
    if (frozen) return;
    setBusy(true);
    tell("");
    try {
      const base = orders(current);
      let outcome: ReturnType<typeof mergeArrangement>;
      let message = "";
      if (save) {
        const response = await fetch(endpoint, {
          method: "POST", mode: "same-origin", redirect: "error",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ base, draft }),
        });
        if (![200, 409, 422].includes(response.status)) throw new Error();
        const result: SavedArrangement = await response.json();
        outcome = result;
        if (result.result === "done") message = "已儲存排列。";
        if (result.invalid.length) {
          const names = result.current.cards.filter(c => result.invalid.includes(c.code)).map(c => `${c.name}（${c.code}）`);
          message = (result.result === "official_only" ? "設計師投稿的卡面不能加入這個分類。" : "每張上架的卡面至少要有一個分類。") + names.join("、");
        }
      } else {
        outcome = mergeArrangement(base, draft, await readArrangement());
        message = "已更新卡面資料。";
      }
      const unavailable = outcome.current.cards.filter(f => !f.available && available.has(f.code));
      if (unavailable.length) {
        message += "以下卡面已下架或狀態待確認，保留原來的設定：" + unavailable.map(f => `${f.name}（${f.code}）`).join("、");
      }
      setCurrent(outcome.current);
      setDraft(outcome.draft);
      setConflicts(outcome.conflicts);
      check([]);
      if (!outcome.draft.some(c => c.code === active)) tab(outcome.draft[0]!.code);
      tell(outcome.conflicts.length ? "請先處理以下變更，再儲存排列。" + message : message);
    } catch {
      tell(save ? "無法確認是否已儲存排列。草稿仍在這一頁，請再試一次。" : "無法更新卡面資料。草稿仍在這一頁。");
    } finally {
      setBusy(false);
      requestAnimationFrame(() => feedback.current?.focus());
    }
  }

  function choose(item: Conflict, latest: boolean) {
    const chosen = latest ? [...adopted, item] : adopted;
    const remaining = conflicts.filter(c => c !== item);
    setConflicts(remaining);
    if (remaining.length) setAdopted(chosen);
    else {
      setDraft(resolveConflicts(draft, current, chosen));
      setAdopted([]);
      tell("");
    }
    requestAnimationFrame(() => feedback.current?.focus());
  }

  return <>
    <div className="save-bar">
      <span role="status">{busy ? "處理中…" : `尚未儲存的變更有 ${changed.length} 項。`}</span>
      <div className="buttons">
        <button id="discard" disabled={busy || !dirty} onClick={cancel}>放棄全部變更</button>
        <button id="save" disabled={frozen || !changed.length} onClick={() => sync(true)}>儲存全部變更</button>
      </div>
    </div>
    <div ref={feedback} tabIndex={-1} className="feedback">
      {notice && <p role="alert">{notice}</p>}
      {conflicts.length > 0 && <Decisions state={current} items={conflicts} choose={choose} />}
    </div>
    <fieldset className="workspace" disabled={frozen}>
      <div className="groups">
        <h2>分類</h2>
        {current.lists.map((group, i) => <button key={group.code} data-group={group.code}
          aria-pressed={group.code === active} onClick={() => tab(group.code)}
          onDragOver={e => e.preventDefault()} onDrop={e => drop(e, group.code)}>
          <span>{listName(group)}{changed.includes(draft[i]!) && <small>未儲存</small>}</span>
          <span>{draft[i]!.faces.filter(f => available.has(f)).length}</span>
        </button>)}
      </div>
      <section className="placements">
        <div className="list-title"><h2>{listName(info)}</h2>
          <button id="refresh" onClick={() => sync(false)}>更新卡面資料</button>
        </div>
        {active === "official" && <p>設計師投稿的卡面不能加入這個分類。</p>}
        <div className="buttons tabs">
          <button aria-pressed={!adding} onClick={() => tab(active)}>目前排列（{visible.length}）</button>
          <button aria-pressed={adding} onClick={() => tab(active, true)}>可加入的卡面（{candidates.length}）</button>
        </div>
        <input type="search" aria-label="搜尋卡面名稱、代號或署名" placeholder="搜尋卡面名稱、代號或署名" value={query}
          onChange={e => { search(e.target.value); check([]); }} />
        <div className="batch">
          <span>已選 {selected.length} 張</span>
          <button id="apply-selection" disabled={!selected.length} onClick={() => {
            if (adding) addTo(active, selected);
            else { change(active, visible.filter(f => !selected.includes(f))); check([]); }
          }}>{adding ? "加入勾選的卡面" : "移除勾選的卡面"}</button>
        </div>
        {!adding && <p className="due">拖曳卡面或使用按鈕調整順序。把卡面拖到其他分類後，這張卡面會留在原分類，也會加入新分類。</p>}
        {!matching.length && <p>{query ? "沒有符合條件的卡面。" : adding ? "沒有可加入的卡面。" : "目前沒有可排列的卡面。"}</p>}
        <ol className="places">
          {matching.map(code => {
            const face = cards.get(code)!;
            const at = visible.indexOf(code);
            return <li key={code} id={"place." + code} data-place={code} draggable={!frozen}
              onDragStart={e => startDrag(e, code)} onDragEnd={() => { drag.current = null; }}
              onDragOver={e => e.preventDefault()} onDrop={e => drop(e, active, at)}>
              <label>
                <input type="checkbox" checked={selected.includes(code)} onChange={e => check(e.target.checked ? [...selected, code] : selected.filter(f => f !== code))} />
                {!adding && <span className="position">{at + 1}</span>}
                <img alt="" draggable={false} loading="lazy" src={`/admin/faces/${code}/thumbnail`} />
                <span><strong>{face.name}</strong><code>{code}</code><small>{face.credit}</small></span>
              </label>
              {!adding && <div className="buttons">
                <button aria-label={`往上：${face.name}`} disabled={at === 0} onClick={() => move(code, at - 1)}>往上</button>
                <button aria-label={`往下：${face.name}`} disabled={at === visible.length - 1} onClick={() => move(code, at + 1)}>往下</button>
              </div>}
            </li>;
          })}
        </ol>
        {list.faces.length > visible.length && <details className="more">
          <summary>保留位置的卡面（{list.faces.length - visible.length}）</summary>
          <p>已下架或狀態待確認的卡面會保留位置，但不列入目前顯示的排列。</p>
          {list.faces.filter(code => !available.has(code)).map(code => <p key={code}>{cards.get(code)!.name} <code>{code}</code></p>)}
        </details>}
      </section>
    </fieldset>
    {dirty && <p className="due">離開後，尚未儲存的排列會消失。</p>}
  </>;
}

const settings = document.querySelector<HTMLDetailsElement>("#other-settings")!;
if (location.hash && settings.contains(document.getElementById(location.hash.slice(1)))) {
  settings.open = true;
}
createRoot(document.getElementById("arrangement")!).render(<Start />);
