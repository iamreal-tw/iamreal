import { Alert, AlertDescription } from "iamreal-ui/alert.tsx";
import { Button } from "iamreal-ui/button.tsx";
import { Checkbox } from "iamreal-ui/checkbox.tsx";
import { Input } from "iamreal-ui/input.tsx";
import { Label } from "iamreal-ui/label.tsx";
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  type Arrangement, type Conflict, type Order, type SavedArrangement,
  availableCodes, mergeArrangement, orders, resolveConflicts, sameOrder, withHidden,
} from "../src/arrangement.ts";
import { CATEGORY_DESCRIPTION_MOST, CATEGORY_NAME_MOST, isCode, isDescription, isServerCategory, isWords } from "../src/face-list.ts";
import { visibleText } from "../src/visible-text.ts";
import { DefaultFace, SeriesList, TopicSwitch, withSeries } from "./arrangement-settings.tsx";
import { QUIET, TOOL, WAITING } from "./controls.tsx";

const endpoint = "/admin/face-settings/data";
const rowName = "「你的島民證明」下方推薦列";
const listName = (list: Arrangement["lists"][number]) => list.code ? list.name : rowName;
/** What a field of the category's form is called, above it. */
const LABEL = "font-normal leading-normal";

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
  return failed ? <Alert className="failure"><AlertDescription><p>無法讀取排列。</p>
    <Button {...QUIET} onClick={() => { fail(false); retry(attempt + 1); }}>重新載入</Button></AlertDescription></Alert>
    : <p role="status">讀取中…</p>;
}

function useLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}

function Decisions({ state, items, choose }: {
  state: Arrangement; items: Conflict[]; choose: (item: Conflict, latest: boolean) => void;
}) {
  const category = (code: string) => {
    const list = state.lists.find(c => c.code === code);
    return list ? listName(list) : code;
  };
  const card = (code: string) => `${state.cards.find(f => f.code === code)?.name ?? code}（${code}）`;
  return <div className="decisions">
    {items.map(item => {
      const key = item.kind + "." + item.code;
      if (item.kind === "removed") return <section key={key}>
        <h3>分類 <code>{item.code}</code> 已移除，無法儲存這個分類的排列。</h3>
        <Button {...QUIET} onClick={() => choose(item, false)}>保留其他變更</Button>
      </section>;
      if (item.kind === "code_taken" || item.kind === "review_removal") return <section key={key}>
        <h3>{category(item.code)} <code>{item.code}</code></h3>
        <p>{item.kind === "code_taken" ? "已有分類使用這個代號。請改用其他代號。" : "這個分類已有變更。請重新核對移除分類的影響。"}</p>
        {"faces" in item && item.faces.length > 0 && <p>{item.faces.map(card).join("、")}</p>}
        <Button {...QUIET} onClick={() => choose(item, false)}>保留其他變更</Button>
      </section>;
      if (item.kind === "review_topic" && "faces" in item) return <section key={key}>
        <h3>{category(item.code)} <code>{item.code}</code></h3>
        <p>這個分類的投稿設定已有變更。請確認哪些卡面要留在這個分類。</p>
        {item.faces.length > 0 && <p>{item.faces.map(card).join("、")}</p>}
        <div className="buttons"><Button {...QUIET} onClick={() => choose(item, false)}>保留草稿</Button>
          <Button {...QUIET} onClick={() => choose(item, true)}>採用最新資料</Button></div>
      </section>;
      if (!("mine" in item)) return null;
      const topics = item.kind === "topics";
      const describe = (codes: string[]) => item.kind === "name" ? `名稱：${codes[0]}；說明：${codes[1] || "無"}`
        : codes.map(topics || item.kind === "categories" ? category : card).join(topics ? "、" : " → ") || "無";
      return <section key={key}>
        <h3>{topics ? card(item.code) : item.kind === "categories" ? "分類順序" : category(item.code)}</h3>
        <p>{topics ? "這張卡面的題材也有變更。請選擇要保留的題材。" : item.kind === "name" ? "分類名稱或說明已有變更。請選擇要保留的版本。" : "排列也有變更。請選擇要保留的順序。"}</p>
        <p>草稿：{describe(item.mine)}</p><p>最新：{describe(item.latest)}</p>
        <div className="buttons"><Button {...QUIET} onClick={() => choose(item, false)}>保留草稿</Button>
          <Button {...QUIET} onClick={() => choose(item, true)}>採用最新資料</Button></div>
      </section>;
    })}
  </div>;
}

function Removal({ list, saved, cards, remove }: {
  list: Order; saved?: Order; cards: Map<string, Arrangement["cards"][number]>; remove: () => void;
}) {
  const listed = list.faces.filter(code => cards.get(code)?.listed);
  const moved = saved?.faces.filter(code => cards.get(code)?.listed && !list.faces.includes(code)) ?? [];
  const unlisted = list.faces.filter(code => !cards.get(code)?.listed);
  const label = (code: string) => <>{cards.get(code)?.name} <code>{code}</code></>;
  return <section className="category-edit" aria-label="移除分類的影響">
    {listed.length > 0 && <><p>請先從這個分類移出下列上架中的卡面。</p>
      <ul>{listed.map(code => <li key={code}>{label(code)}</li>)}</ul></>}
    {moved.length > 0 && <><p>已從這個分類移出的上架卡面（草稿）</p>
      <ul>{moved.map(code => <li key={code}>{label(code)}</li>)}</ul></>}
    {unlisted.length > 0 && <><p>儲存後，下列已下架卡面將失去在這個分類的位置。</p>
      <ul>{unlisted.map(code => <li key={code}>{label(code)}（第 {(saved ?? list).faces.indexOf(code) + 1} 位）</li>)}</ul></>}
    {!listed.length && !moved.length && !unlisted.length && <p>這個分類沒有卡面。</p>}
    <Button {...QUIET} disabled={listed.length > 0} onClick={remove}>在草稿中移除分類</Button>
  </section>;
}

type Row = { kind: "category" | "face"; code: string };
type Target = Row & { edge: "before" | "after" | "join" | "blocked"; message?: string };

function Grip() {
  return <span aria-hidden="true" className="grip" />;
}

function Editor({ initial }: { initial: Arrangement }) {
  const [current, setCurrent] = useState(initial);
  const [draft, setDraft] = useState(() => orders(initial));
  const [active, select] = useState(() => initial.lists.find(c => location.hash === `#category.${c.code}`)?.code ?? initial.lists[0]!.code);
  const [adding, setAdding] = useState(false);
  const [query, search] = useState("");
  const [selected, check] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, tell] = useState("");
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [adopted, setAdopted] = useState<Conflict[]>([]);
  const [settingsAsked] = useState(() => /^#(default|series)$/.test(location.hash));
  const [categoryAction, setCategoryAction] = useState<"add" | "name" | "remove" | null>(null);
  const positions = useRef(new Map<string, number>());
  const [drag, setDrag] = useState<Row | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const categoryForm = useRef<HTMLFormElement>(null);
  useEffect(() => { categoryForm.current?.querySelector("input")?.focus(); }, [categoryAction]);
  const saved = new Map(current.lists.map(c => [c.code, c]));
  const changed = draft.filter(c => {
    const previous = saved.get(c.code);
    return c.removed || !previous || previous.name !== c.name || previous.description !== c.description || !sameOrder(previous.faces, c.faces);
  });
  const groups = draft.filter(c => !c.removed);
  const savedOrder = current.lists.filter(c => c.code && groups.some(g => g.code === c.code)).map(c => c.code);
  const reordered = !sameOrder(savedOrder, groups.filter(c => c.code && saved.has(c.code)).map(c => c.code));
  const changeCount = changed.length + Number(reordered);
  const dirty = changeCount > 0 || conflicts.length > 0;
  useLeaveWarning(dirty);
  const cards = new Map(current.cards.map(card => [card.code, card]));
  const available = availableCodes(current);
  const index = groups.findIndex(c => c.code === active);
  const list = groups[index]!;
  const savedList = saved.get(active);
  const savedInPicker = savedList?.faces.some(code => cards.get(code)?.selectable);
  const draftInPicker = list.faces.some(code => cards.get(code)?.selectable);
  const visible = list.faces.filter(code => available.has(code));
  const canJoin = (category: string, code: string) => category !== "official" || cards.get(code)!.official;
  const members = new Set(list.faces);
  const candidates = current.cards.filter(f => f.available && !members.has(f.code) && canJoin(active, f.code)).map(f => f.code);
  const matching = (adding ? candidates : visible).filter(code => {
    const face = cards.get(code)!;
    return [face.name, face.credit, code].some(s => s.toLowerCase().includes(query.trim().toLowerCase()));
  });
  const frozen = busy || conflicts.length > 0;

  function tab(code: string, add = false, showNotice = false) {
    if (!adding) positions.current.set(active, window.scrollY);
    const top = add || showNotice ? 0 : positions.current.get(code) ?? 0;
    requestAnimationFrame(() => window.scrollTo(0, top));
    select(code);
    setAdding(add);
    search("");
    check([]);
    setCategoryAction(null);
  }

  function focusGroup(code: string) {
    requestAnimationFrame(() => document.getElementById(code ? `category.${code}` : "row")?.focus({ preventScroll: true }));
  }

  function editCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = visibleText(String(form.get("name"))).trim();
    const description = visibleText(String(form.get("description"))).trim();
    const code = categoryAction === "add" ? String(form.get("code")).trim() : active;
    if (!isCode(code) || isServerCategory(code)) {
      tell("分類代號須為 1 到 40 個字元，只能用小寫英文字母、數字和連字號，且首尾不能是連字號。popular 和 new-listings 為系統保留代號。");
      return;
    }
    if (!isWords(name, CATEGORY_NAME_MOST)) {
      tell(`請填寫分類名稱，最多 ${CATEGORY_NAME_MOST} 個字，不能換行。`);
      return;
    }
    if (!isDescription(description)) {
      tell(`說明最多 ${CATEGORY_DESCRIPTION_MOST} 個字，不能換行。`);
      return;
    }
    if (categoryAction === "add") {
      if (draft.some(c => c.code === code)) { tell("已有分類使用這個代號。"); return; }
      setDraft([...draft.filter(c => c.code), { code, name, description, topic: false, faces: [] }, draft.find(c => !c.code)!]);
      tab(code);
    } else {
      setDraft(draft.map(c => c.code === code ? { ...c, name, description } : c));
      setCategoryAction(null);
    }
    tell("");
    focusGroup(code);
  }

  function moveCategory(step: number) {
    const other = groups[index + step]!;
    setDraft(draft.map(c => c === list ? other : c === other ? list : c));
    focusGroup(active);
  }

  function removeCategory() {
    const target = groups[index + 1] ?? groups[index - 1]!;
    setDraft(savedList ? draft.map(c => c === list ? { ...c, removed: true } : c) : draft.filter(c => c !== list));
    tab(target.code);
    focusGroup(target.code);
  }

  function change(target: string, next: string[]) {
    setDraft(draft.map(c => c.code === target ? { ...c, faces: withHidden(next, saved.get(target)?.faces ?? [], available) } : c));
    tell("");
  }

  function joinProblem(dest: Order, codes: string[]) {
    if (codes.some(code => !canJoin(dest.code, code))) return "設計師投稿的卡面不能加入這個分類。";
    if (codes.every(code => dest.faces.includes(code))) {
      const name = listName(dest);
      return codes.length === 1 ? `「${name}」已有這張卡面。` : `「${name}」已有這些卡面。`;
    }
  }

  function addTo(dest: Order, codes: string[], dropped = false) {
    const problem = joinProblem(dest, codes);
    if (problem) return tell(problem);
    const existing = dest.faces.filter(code => available.has(code));
    change(dest.code, [...new Set([...existing, ...codes])]);
    tab(dest.code, false, dropped);
    if (dropped) tell(`已在草稿中將卡面加入「${listName(dest)}」，原有分類不變。`);
  }

  function move(code: string, at: number) {
    const next = visible.filter(f => f !== code);
    next.splice(at, 0, code);
    change(active, next);
    requestAnimationFrame(() => {
      const row = document.getElementById("place." + code);
      row?.scrollIntoView({ block: "nearest" });
      if (document.activeElement === document.body) row?.querySelector<HTMLElement>("[role=checkbox]")?.focus({ preventScroll: true });
    });
  }

  function endDrag() {
    setDrag(null);
    setTarget(null);
  }

  function draggedFaces(code: string) {
    return selected.includes(code) ? selected : [code];
  }

  function destination(event: DragEvent, row: Row): Target | null {
    if (!drag || frozen) return null;
    if (drag.kind === "face" && row.kind === "category") {
      const dest = groups.find(c => c.code === row.code)!;
      const problem = joinProblem(dest, draggedFaces(drag.code));
      if (problem) return { ...row, edge: "blocked", message: problem };
      return { ...row, edge: "join", message: `放開即可加入「${listName(dest)}」，原有分類不變。` };
    }
    if (drag.kind !== row.kind || drag.code === row.code || !row.code || (adding && row.kind === "face")) return null;
    const bounds = event.currentTarget.getBoundingClientRect();
    return { ...row, edge: event.clientY < bounds.top + bounds.height / 2 ? "before" : "after" };
  }

  function dragProps(kind: Row["kind"], code: string) {
    const row = { kind, code };
    return {
      draggable: !frozen && !!code,
      "data-dragging": drag?.kind === kind && drag.code === code || undefined,
      "data-drop": target?.kind === kind && target.code === code ? target.edge : undefined,
      onDragStart(event: DragEvent) {
        event.dataTransfer.setData("application/x-iamreal-row", code);
        event.dataTransfer.effectAllowed = kind === "category" ? "move" : "copyMove";
        setDrag(row);
      },
      onDragEnd: endDrag,
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(null);
      },
      onDragOver(event: DragEvent) {
        const next = destination(event, row);
        if (next?.code !== target?.code || next?.kind !== target?.kind || next?.edge !== target?.edge) setTarget(next);
        if (!next || next.edge === "blocked") return;
        event.preventDefault();
        event.dataTransfer.dropEffect = next.edge === "join" ? "copy" : "move";
      },
      onDrop(event: DragEvent) {
        event.preventDefault();
        const next = destination(event, row);
        endDrag();
        if (!drag || !next || next.edge === "blocked") return;
        if (next.edge === "join") {
          addTo(groups.find(c => c.code === code)!, draggedFaces(drag.code), true);
          return;
        }
        const offset = next.edge === "after" ? 1 : 0;
        if (kind === "face") {
          move(drag.code, visible.filter(f => f !== drag.code).indexOf(code) + offset);
        } else {
          const remaining = draft.filter(c => c.code !== drag.code);
          remaining.splice(remaining.findIndex(c => c.code === code) + offset, 0, draft.find(c => c.code === drag.code)!);
          setDraft(remaining);
          focusGroup(drag.code);
        }
      },
    };
  }

  /** A topic opened or closed on its own (TopicSwitch): the saved state and the draft both know it, so a later save neither undoes it nor asks about it. */
  function turnedTopic(code: string, topic: boolean) {
    const turn = (lists: Order[]) => lists.map(c => c.code === code ? { ...c, topic } : c);
    setCurrent(latest => ({ ...latest, lists: turn(latest.lists) }));
    setDraft(turn);
  }

  function cancel() {
    setDraft(orders(current));
    setConflicts([]);
    setAdopted([]);
    const code = saved.has(active) ? active : current.lists[0]!.code;
    tab(code);
    focusGroup(code);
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
          const categories = result.draft.filter(c => result.invalid.includes(c.code)).map(c => `${c.name}（${c.code}）`);
          if (result.result === "category_not_empty") message = "請先從這些分類移出上架中的卡面：" + categories.join("、");
          else if (result.result === "category_name") message = `請確認分類名稱和說明：名稱要填，最多 ${CATEGORY_NAME_MOST} 個字；說明最多 ${CATEGORY_DESCRIPTION_MOST} 個字；都不能換行。` + categories.join("、");
          else message = (result.result === "official_only" ? "設計師投稿的卡面不能加入這個分類。" : "每張上架的卡面至少要有一個分類。") + names.join("、");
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
      if (!outcome.draft.some(c => c.code === active && !c.removed)) tab(outcome.draft.find(c => !c.removed)!.code);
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
      <span role="status">{target?.message ?? (busy ? "處理中…" : `尚未儲存的變更有 ${changeCount} 項。`)}</span>
      <div className="buttons">
        <Button {...QUIET} id="discard" disabled={busy || !dirty} onClick={cancel}>放棄全部變更</Button>
        <Button type="button" size="sm" className={WAITING} id="save" disabled={frozen || !changeCount} onClick={() => sync(true)}>儲存全部變更</Button>
      </div>
    </div>
    <div ref={feedback} tabIndex={-1} className="feedback">
      {notice && <Alert><AlertDescription><p>{notice}</p></AlertDescription></Alert>}
      {conflicts.length > 0 && <Decisions state={current} items={conflicts} choose={choose} />}
    </div>
    <fieldset className="workspace" disabled={frozen}>
      <div className="groups">
        <h2>分類</h2>
        <Button {...QUIET} id="add-category" onClick={() => setCategoryAction(categoryAction === "add" ? null : "add")}>新增分類</Button>
        {groups.map(group => <Button {...QUIET} key={group.code} data-group={group.code} id={group.code ? `category.${group.code}` : "row"}
          aria-pressed={group.code === active} onClick={() => tab(group.code)}
          {...dragProps("category", group.code)}>
          {group.code && <Grip />}
          <span>{listName(group)}{changed.includes(group) && <small>未儲存</small>}</span>
          <span>{group.faces.filter(f => available.has(f)).length}</span>
        </Button>)}
      </div>
      <section className="placements">
        <div className="list-title"><h2>{listName(list)}</h2>
          <Button {...QUIET} id="refresh" onClick={() => sync(false)}>更新卡面資料</Button>
        </div>
        {active && <div role="status" className="due">
          <div>{!savedList ? "此分類尚未儲存。" : savedInPicker
            ? "目前顯示在 app 和網頁的卡面選擇清單。" : "目前不顯示在 app 和網頁的卡面選擇清單。"}</div>
          {draftInPicker !== savedInPicker && <div>{draftInPicker
            ? "儲存後，這個分類會顯示在卡面選擇清單。" : "儲存後，這個分類不會顯示在卡面選擇清單。"}</div>}
        </div>}
        {active && <div className="buttons category-controls">
          <Button {...QUIET} onClick={() => setCategoryAction(categoryAction === "name" ? null : "name")}>編輯名稱和說明</Button>
          <Button {...QUIET} aria-label={`往上：分類「${list.name}」`} disabled={index === 0} onClick={() => moveCategory(-1)}>往上</Button>
          <Button {...QUIET} aria-label={`往下：分類「${list.name}」`} disabled={!groups[index + 1]?.code} onClick={() => moveCategory(1)}>往下</Button>
          <Button {...QUIET} onClick={() => setCategoryAction(categoryAction === "remove" ? null : "remove")}>查看移除分類的影響</Button>
        </div>}
        {active && <TopicSwitch key={active} saved={savedList} draft={list} listed={savedList?.faces.filter(code => cards.get(code)?.listed).length ?? 0}
          done={topic => turnedTopic(active, topic)} />}
        {(categoryAction === "add" || categoryAction === "name") && <form ref={categoryForm} className="category-edit" key={categoryAction} onSubmit={editCategory}>
          {categoryAction === "add" && <Label className={LABEL}>分類代號（儲存後無法更改）<Input name="code" required maxLength={40} autoComplete="off" className={TOOL} /></Label>}
          <Label className={LABEL}>分類名稱（最多 {CATEGORY_NAME_MOST} 個字）<Input name="name" required defaultValue={categoryAction === "add" ? "" : list.name} autoComplete="off" className={TOOL} /></Label>
          <Label className={LABEL}>說明（選填，最多 {CATEGORY_DESCRIPTION_MOST} 個字）<Input name="description" defaultValue={categoryAction === "add" ? "" : list.description} autoComplete="off" className={TOOL} /></Label>
          <p>開放投稿時，設計師會在勾選題材的畫面看到這段說明。</p>
          <Button {...QUIET} type="submit">{categoryAction === "add" ? "加入草稿" : "更新草稿"}</Button>
        </form>}
        {categoryAction === "remove" && <Removal list={list} saved={savedList} cards={cards} remove={removeCategory} />}
        {active && list.description && <p className="due">說明：{list.description}</p>}
        {active === "official" && <p>設計師投稿的卡面不能加入這個分類。</p>}
        <div className="buttons tabs">
          <Button {...QUIET} aria-pressed={!adding} onClick={() => tab(active)}>目前排列（{visible.length}）</Button>
          <Button {...QUIET} aria-pressed={adding} onClick={() => tab(active, true)}>可加入的卡面（{candidates.length}）</Button>
        </div>
        <Input type="search" aria-label="搜尋卡面名稱、代號或署名" placeholder="搜尋卡面名稱、代號或署名" value={query} className={TOOL}
          onChange={e => { search(e.target.value); check([]); }} />
        <div className="batch">
          <span>已選 {selected.length} 張</span>
          <Button {...QUIET} id="apply-selection" disabled={!selected.length} onClick={() => {
            if (adding) addTo(list, selected);
            else { change(active, visible.filter(f => !selected.includes(f))); check([]); }
          }}>{adding ? "加入勾選的卡面" : "移除勾選的卡面"}</Button>
        </div>
        {!adding && <p className="due">拖曳分類或卡面，或用往上、往下按鈕調整順序。把卡面拖到其他分類時，原分類仍會保留這張卡面。</p>}
        {!matching.length && <p>{query ? "沒有符合條件的卡面。" : adding ? "沒有可加入的卡面。" : "目前沒有可排列的卡面。"}</p>}
        <ol className="places">
          {matching.map(code => {
            const face = cards.get(code)!;
            const at = visible.indexOf(code);
            return <li key={code} id={"place." + code} data-place={code} {...dragProps("face", code)}>
              <Grip />
              <label>
                <Checkbox checked={selected.includes(code)} onCheckedChange={value => check(value === true ? [...selected, code] : selected.filter(f => f !== code))} />
                {!adding && <span className="position">{at + 1}</span>}
                <img alt="" draggable={false} loading="lazy" src={`/admin/faces/${code}/thumbnail`} />
                <span><strong>{face.name}</strong><code>{code}</code><small>{face.credit}</small></span>
              </label>
              {!adding && <div className="buttons">
                <Button {...QUIET} aria-label={`往上：${face.name}`} disabled={at === 0} onClick={() => move(code, at - 1)}>往上</Button>
                <Button {...QUIET} aria-label={`往下：${face.name}`} disabled={at === visible.length - 1} onClick={() => move(code, at + 1)}>往下</Button>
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
    <details id="other-settings" className="more" open={settingsAsked || undefined}>
      <summary>管理預設卡面和系列</summary>
      <p className="due">這些設定各自確認後立即生效，排列草稿維持原狀。</p>
      <div className="arrange">
        <DefaultFace cards={current.cards} face={current.defaultFace} done={defaultFace => setCurrent(latest => ({ ...latest, defaultFace }))} />
        <SeriesList series={current.series} done={made => setCurrent(latest => ({ ...latest, series: withSeries(latest.series, made) }))} />
      </div>
    </details>
  </>;
}

createRoot(document.getElementById("arrangement")!).render(<Start />);
