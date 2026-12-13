import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { GridFace, historyOf } from "../src/admin/faces-page.ts";

const states = { listed: "上架中", unlisted: "已下架", restricted: "限制重新上架", unknown: "狀態未知" };
const orders = { original: "原有順序", name: "名稱", count: "選用數由多到少", status: "狀態", category: "分類", designer: "設計師" };
const imageFailure = "無法載入卡面圖片。";
const search = "搜尋卡面名稱、代號、設計師署名或編號";
const designerId = (face: GridFace) => face.designer ?? "unrecorded";
const designerName = (face: GridFace) => face.designer === null ? "未記錄設計師編號" : face.designer === "official" ? "島民證明提供" : `${face.credit} · ${face.designer}`;
const faces = Array.from(document.querySelectorAll<HTMLTemplateElement>("template[data-face]"), template => ({
  ...JSON.parse(template.dataset.face!) as GridFace, template,
}));
type Item = typeof faces[number];
const designers = new Map(faces.map(f => [designerId(f), designerName(f)]));
const categories = new Map(faces.flatMap(f => f.categories.map(c => [c.code, c.name] as const)));
const blank = { query: "", status: "", category: "", designer: "", order: "original" };

function results({ query, status, category, designer, order }: typeof blank) {
  const term = query.trim().toLowerCase();
  const filtered = faces.filter(f =>
    (!status || status === f.status || (status === "unlisted" && f.status === "restricted")) &&
    (!category || f.categories.some(c => c.code === category)) &&
    (!designer || designerId(f) === designer) &&
    [f.code, f.name, f.credit, designerId(f)].some(value => value.toLowerCase().includes(term)));
  if (order === "original") return filtered;
  if (order === "count") return filtered.sort((a, b) => (b.count ?? -1) - (a.count ?? -1));
  const label = (f: Item) => order === "status" ? states[f.status] : order === "category" ?
    f.categories.map(c => c.name).join("、") : order === "designer" ? designerName(f) : f.name;
  return filtered.sort((a, b) => label(a).localeCompare(label(b), "zh-TW"));
}

function Failure({ message, retry }: { message: string; retry: () => void }) {
  return <p role="alert">{message}<button className="press" onClick={retry}>重新載入</button></p>;
}

function History({ code }: { code: string }) {
  const [records, setRecords] = useState<ReturnType<typeof historyOf> | "failed" | null>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await fetch(`/admin/faces/history?code=${encodeURIComponent(code)}`, { mode: "same-origin", redirect: "error", signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!signal.aborted) setRecords(data);
      } catch {
        if (!signal.aborted) setRecords("failed");
      }
    }
    void load();
    return () => controller.abort();
  }, [code, attempt]);
  return <section className="history">
    <h3>上下架紀錄</h3>
    {records === null ? <p role="status">讀取中…</p> : records === "failed" ?
      <Failure message="無法讀取上下架紀錄。" retry={() => { setRecords(null); retry(attempt + 1); }} /> :
      <>{[records.listings, records.decisions].map((lines, i) => lines.length > 0 &&
        <ul key={i}>{lines.map((line, j) => <li key={j}>{line}</li>)}</ul>)}</>}
  </section>;
}

function Details({ face }: { face: Item }) {
  const content = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useLayoutEffect(() => {
    const node = content.current!;
    const fragment = face.template.content.cloneNode(true) as DocumentFragment;
    const image = fragment.querySelector("img")!;
    image.onerror = () => setFailed(true);
    node.replaceChildren(fragment);
    return () => { image.onerror = null; };
  }, [face, attempt]);
  return <>
    <div className="picture-actions flex items-center justify-between">
      <label><input type="checkbox" checked={preview} onChange={e => setPreview(e.target.checked)} /> 預覽套上帳號的卡面</label>
      <a href={`/admin/faces/${face.code}/picture`}>查看大圖</a>
    </div>
    {failed && <Failure message={imageFailure} retry={() => { setFailed(false); retry(attempt + 1); }} />}
    <div ref={content} className={failed ? "broken" : preview ? "with-words" : "plain"} />
    {face.status !== "unknown" && <History code={face.code} />}
  </>;
}

function Panel({ face, close }: { face?: Item; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog aria-labelledby="face-title" ref={dialog} onCancel={e => { e.preventDefault(); close(); }}>
    <header className="flex items-center justify-between">
      <h2 id="face-title">卡面詳情</h2>
      <button className="press" onClick={close}>關閉</button>
    </header>
    {face ? <Details face={face} /> : <p role="alert">找不到這張卡面。</p>}
  </dialog>;
}

function Tile({ face, open }: { face: Item; open: () => void }) {
  const [failed, setFailed] = useState(false);
  return <li><button className="tile" data-code={face.code} aria-haspopup="dialog" onClick={open}>
    {failed ? <span className="missing">{imageFailure}</span> :
      <img src={`/admin/faces/${face.code}/thumbnail`} loading="lazy" alt="" onError={() => setFailed(true)} />}
    <span className="tile-title flex flex-wrap items-center"><strong>{face.name}</strong>
      {face.isDefault && <span className="state state-done">預設</span>}
    </span>
    <code>{face.code}</code>
    <span className="credit">{face.credit}</span>
    <span className="tile-info flex items-center flex-wrap justify-between">
      <span className={face.status === "listed" ? "state" : "state state-pending"}>{states[face.status]}</span>
      {face.count === null ? "選用數未知" : `選用 ${face.count} 張`}
    </span>
  </button></li>;
}

function Grid() {
  const [filter, setFilter] = useState(blank);
  const [hash, setHash] = useState(location.hash);
  const code = hash.startsWith("#face-") ? hash.slice(6) : null;
  useEffect(() => {
    const sync = () => setHash(location.hash);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  function show(target: string) {
    history.replaceState(null, "", location.pathname + location.search + target);
    setHash(target);
  }
  const list = results(filter);
  function select(key: keyof typeof blank, label: string, options: Iterable<[string, string]>) {
    return <label>{label}<select name={key} value={filter[key]} onChange={e => setFilter({ ...filter, [key]: e.target.value })}>
      {key !== "order" && <option value="">全部</option>}
      {Array.from(options, ([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>;
  }
  return <>
    <div className="controls">
      <input type="search" aria-label={search} placeholder={search} value={filter.query}
        onChange={e => setFilter({ ...filter, query: e.target.value })} />
      {select("status", "狀態", Object.entries(states))}
      {select("category", "分類", categories)}
      {select("designer", "設計師", designers)}
      {select("order", "排序", Object.entries(orders))}
      <button className="press" onClick={() => setFilter(blank)}>清除篩選</button>
    </div>
    <p role="status">{!faces.length ? "還沒有卡面。" : !list.length ? "沒有符合條件的卡面。" : `共 ${list.length} 張`}</p>
    <ul className="tiles-grid">{list.map(face => <Tile key={face.code} face={face} open={() => show("#face-" + face.code)} />)}</ul>
    {code !== null && <Panel key={code} face={faces.find(face => face.code === code)} close={() => show("")} />}
  </>;
}

const root = document.getElementById("face-grid");
if (root) createRoot(root).render(<Grid />);
else document.querySelector("#catalog button")?.addEventListener("click", () => location.reload());
