import { Alert, AlertDescription } from "iamreal-ui/alert.tsx";
import { Button } from "iamreal-ui/button.tsx";
import { Checkbox } from "iamreal-ui/checkbox.tsx";
import { Dialog, DialogContent, DialogTitle } from "iamreal-ui/dialog.tsx";
import { Input } from "iamreal-ui/input.tsx";
import { Label } from "iamreal-ui/label.tsx";
import { NativeSelect, NativeSelectOption } from "iamreal-ui/native-select.tsx";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { GridFace, historyOf, ListingStart, RelistStart } from "../src/admin/faces-page.ts";
import { PRESS, TOOL } from "./controls.tsx";
import { OfficialListing, Relist } from "./official-listing.tsx";

const states: Record<GridFace["status"], string> = { offered: "提供中", stopped: "停止提供", banned: "禁止使用", unlisted: "已下架", unknown: "狀態未知" };

const orders = { original: "代號由小到大", name: "名稱", count: "選用數由多到少", status: "狀態", category: "分類", designer: "設計師" };
const imageFailure = "無法載入卡面圖片。";
const search = "搜尋卡面名稱、代號、設計師署名或編號";
const designerId = (face: GridFace) => face.designer ?? "unrecorded";
const designerName = (face: GridFace) => face.designer === null ? "未記錄設計師編號" : face.designer === "official" ? "島民證明" : `${face.credit} · ${face.designer}`;
const faces = Array.from(document.querySelectorAll<HTMLTemplateElement>("template[data-face]"), template => ({
  ...JSON.parse(template.dataset.face!) as GridFace, template,
}));
type Item = typeof faces[number];
const designers = new Map(faces.map(f => [designerId(f), designerName(f)]));
const categories = new Map(faces.flatMap(f => f.categories.map(c => [c.code, c.name] as const)));
const defaults = { query: "", status: "not-unlisted", category: "", designer: "", order: "original" };
const statuses = [[defaults.status, "不含已下架"], ["", "全部"], ...Object.entries(states)] as const;
const gridPosition = "admin-faces-position";
type Position = { filter: typeof defaults; top: number; focus: string };

function results({ query, status, category, designer, order }: typeof defaults) {
  const term = query.trim().toLowerCase();
  const filtered = faces.filter(f =>
    (status === defaults.status ? f.status !== "unlisted" : !status || status === f.status) &&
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
  return <Alert className="failure"><AlertDescription>
    <p>{message}</p>
    <Button type="button" variant="outline" size="sm" className={PRESS} onClick={retry}>重新載入</Button>
  </AlertDescription></Alert>;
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
      <Label className="min-h-(--min-target) cursor-pointer font-normal">
        <Checkbox checked={preview} onCheckedChange={value => setPreview(value === true)} /> 預覽套上帳號的卡面
      </Label>
      <a href={`/admin/faces/${face.code}/picture`}>查看大圖</a>
    </div>
    {failed && <Failure message={imageFailure} retry={() => { setFailed(false); retry(attempt + 1); }} />}
    <div ref={content} className={failed ? "broken" : preview ? "with-words" : "plain"} />
    <History code={face.code} />
  </>;
}

/** The details of a face, beside the grid and over it: a modal dialog (Radix), which Escape or 關閉 closes, as the native one did, and not a click beside it. Grid gives the focus back to the tile. */
function Panel({ face, close }: { face?: Item; close: () => void }) {
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent id="details-panel" aria-describedby={undefined} onCloseAutoFocus={e => e.preventDefault()} onInteractOutside={e => e.preventDefault()}>
      <header className="flex items-center justify-between">
        <DialogTitle>卡面詳情</DialogTitle>
        <Button type="button" variant="outline" size="sm" className={PRESS} onClick={close}>關閉</Button>
      </header>
      {face ? <Details face={face} /> : <Alert><AlertDescription><p>找不到這張卡面。</p></AlertDescription></Alert>}
    </DialogContent>
  </Dialog>;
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
      <span className={face.status === "offered" ? "state" : "state state-pending"}>{states[face.status]}</span>
      {face.count === null ? "選用數未知" : `選用 ${face.count} 張`}
    </span>
  </button></li>;
}

const tiles = () => Array.from(document.querySelectorAll<HTMLButtonElement>("#catalog button[data-code]"));
function inView(element: HTMLElement): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  return top >= 0 && top < innerHeight && bottom > top;
}

function Grid() {
  const [position] = useState<Position | null>(() => {
    const stored = sessionStorage.getItem(gridPosition);
    sessionStorage.removeItem(gridPosition);
    return stored ? JSON.parse(stored) as Position : null;
  });
  const [filter, setFilter] = useState(position?.filter ?? defaults);
  const [hash, setHash] = useState(location.hash);
  const code = hash.startsWith("#face-") ? hash.slice(6) : null;
  const lastFace = useRef(code);
  const gridTop = useRef(position?.top ?? scrollY);
  useEffect(() => {
    const sync = () => {
      if (!lastFace.current) gridTop.current = scrollY;
      setHash(location.hash);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  useLayoutEffect(() => {
    if (!position) return;
    const tile = tiles().find(button => button.dataset.code === position.focus);
    const upload = document.querySelector<HTMLAnchorElement>(".catalog-title a");
    if (!location.hash) (tile ?? upload)?.focus({ preventScroll: true });
    window.scrollTo(0, position.top);
  }, [position]);
  useLayoutEffect(() => {
    const closed = lastFace.current;
    lastFace.current = code;
    const buttons = tiles();
    if (code) {
      // The wide grid reflows beside the panel; keep the selected tile in sight.
      buttons.find(button => button.dataset.code === code)?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (!closed) return;
    window.scrollTo(0, gridTop.current);
    const tile = buttons.find(button => button.dataset.code === closed && inView(button));
    const search = document.querySelector<HTMLInputElement>("#catalog input[type=search]")!;
    (tile ?? (inView(search) ? search : buttons.find(inView) ?? search)).focus({ preventScroll: true });
  }, [code]);
  useEffect(() => {
    function remember(event: MouseEvent) {
      const link = (event.target as Element).closest<HTMLAnchorElement>(".catalog-title a, #details-panel a.press");
      if (link && !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        sessionStorage.setItem(gridPosition, JSON.stringify({ filter, top: code ? gridTop.current : scrollY, focus: code ?? "" }));
      }
    }
    document.addEventListener("click", remember);
    return () => document.removeEventListener("click", remember);
  }, [code, filter]);
  function open(faceCode: string) {
    gridTop.current = scrollY;
    const target = "#face-" + faceCode;
    history.pushState({ ...history.state, adminFace: target }, "", target);
    setHash(target);
  }
  function close() {
    if (history.state?.adminFace === hash) {
      history.back();
      return;
    }
    history.replaceState(history.state, "", location.pathname + location.search);
    setHash("");
  }
  const list = results(filter);
  function select(key: keyof typeof defaults, label: string, options: Iterable<readonly [string, string]>) {
    return <Label className="grid gap-1 text-[13px] leading-normal font-normal text-muted-foreground">{label}
      <NativeSelect name={key} value={filter[key]} className={TOOL} onChange={e => setFilter({ ...filter, [key]: e.target.value })}>
        {(key === "category" || key === "designer") && <NativeSelectOption value="">全部</NativeSelectOption>}
        {Array.from(options, ([id, name]) => <NativeSelectOption key={id} value={id}>{name}</NativeSelectOption>)}
      </NativeSelect>
    </Label>;
  }
  return <>
    <div className="controls">
      <Input type="search" aria-label={search} placeholder={search} value={filter.query} className={TOOL}
        onChange={e => setFilter({ ...filter, query: e.target.value })} />
      {select("status", "狀態", statuses)}
      {select("category", "分類", categories)}
      {select("designer", "設計師", designers)}
      {select("order", "排序", Object.entries(orders))}
      <Button type="button" variant="outline" size="sm" className={PRESS} onClick={() => setFilter(defaults)}>清除篩選</Button>
    </div>
    <p className="list-order-note">此排序只影響管理清單。持卡人仍會看到各分類原有的卡面順序。</p>
    <p role="status">{!faces.length ? "還沒有卡面。" : !list.length ? "沒有符合條件的卡面。" : `共 ${list.length} 張`}</p>
    <ul className="tiles-grid">{list.map(face => <Tile key={face.code} face={face} open={() => open(face.code)} />)}</ul>
    {code !== null && <Panel key={code} face={faces.find(face => face.code === code)} close={close} />}
  </>;
}

const root = document.getElementById("face-grid");
if (root) createRoot(root).render(<Grid />);
else document.querySelector("#catalog button")?.addEventListener("click", () => location.reload());

/** What the server handed a form of the page to draw it from (faces-page.ts). */
const startOf = <T,>(root: HTMLElement): T => JSON.parse(root.dataset.start!) as T;
const listing = document.getElementById("official-listing");
if (listing) createRoot(listing).render(<OfficialListing start={startOf<ListingStart>(listing)} />);
const relist = document.getElementById("relist");
if (relist) createRoot(relist).render(<Relist start={startOf<RelistStart>(relist)} />);
