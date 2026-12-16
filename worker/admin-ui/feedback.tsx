// The feedback workspace in the browser (#1542, #1683): drawn with React
// from the data the Worker's page carries (`data-workspace`;
// src/admin/feedback-workspace.tsx), and kept in place as a maintainer
// works: another feedback or another filter is read as the Worker's page
// and only its data and the frame's counts are taken from it; a mark is
// saved, then the page is read again around the feedback it was on.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { FEEDBACK_COPY as COPY } from "../src/admin/feedback-copy.ts";
import type { WorkspaceData } from "../src/admin/feedback-data.ts";
import { type Action, FeedbackWorkspace, IDLE, type Said, type Ui } from "../src/admin/feedback-workspace.tsx";

const root = document.querySelector<HTMLElement>("#feedback-workspace")!;
const singlePane = () => getComputedStyle(root).display !== "grid";
const listPane = () => root.querySelector<HTMLElement>("#feedback-list")!;
const detailPane = () => root.querySelector<HTMLElement>("#feedback-detail")!;

/** The data of a page of the workspace, or null if it has none. */
function dataOf(page: ParentNode): WorkspaceData | null {
  const text = page.querySelector<HTMLElement>("#feedback-workspace")?.dataset.workspace;
  return text === undefined ? null : JSON.parse(text) as WorkspaceData;
}

/** The frame's parts a mark can change: the counts beside, and the warning that card proofs are stopped. */
function replaceFrameParts(source: DocumentFragment) {
  const oldSide = document.querySelector(".side");
  const newSide = source.querySelector(".side");
  if (oldSide && newSide) oldSide.replaceWith(newSide);
  const warning = source.querySelector("main > .switch-alert");
  document.querySelector("main > .switch-alert")?.remove();
  if (warning) root.before(warning);
}

function beforeLeaving(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

type Move = "open" | "back" | "history" | "refresh";

// Where each list was left, as long as this workspace lives. URLs carry filters and case IDs, not drafts.
const listPlaces = new Map<string, { scroll: number; caseId: string | undefined }>();

function Workspace({ initial }: { initial: WorkspaceData }) {
  const [data, setData] = useState(initial);
  const [ui, setUi] = useState<Ui>(IDLE);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(new Map());
  const zoomed = useRef<HTMLAnchorElement | null>(null);
  const now = useRef({ data, ui });
  now.current = { data, ui };
  const reading = useRef<AbortController | undefined>(undefined);
  const writing = useRef(false);
  // What is done once React has drawn what was set: focus and scroll.
  const afterwards = useRef<(() => void)[]>([]);
  useLayoutEffect(() => {
    for (const run of afterwards.current.splice(0)) run();
  });
  const afterDrawing = (run: () => void) => afterwards.current.push(run);
  const change = (part: Partial<Ui>) => setUi(u => ({ ...u, ...part }));
  const draftFor = (name: string, value: string) => setDrafts(old => {
    const next = new Map(old);
    if (value.trim()) next.set(name, value);
    else next.delete(name);
    return next;
  });
  const caseName = () => now.current.data.detail?.name;

  // While a screenshot is open, everything else on the page is inert: a modal of the script's own (feedback-workspace.tsx, Viewer).
  // A layout effect: on closing, the page stops being inert before the focus goes back to the thumbnail.
  const viewing = ui.image !== null;
  useLayoutEffect(() => {
    if (!viewing) return;
    // Radix has not put the screenshot on the page yet: it comes after, and is not inert.
    const others = [...document.body.children].filter(element => !element.querySelector("#feedback-image"));
    for (const element of others) element.setAttribute("inert", "");
    return () => { for (const element of others) element.removeAttribute("inert"); };
  }, [viewing]);

  useEffect(() => {
    if (drafts.size === 0) return;
    window.addEventListener("beforeunload", beforeLeaving);
    return () => window.removeEventListener("beforeunload", beforeLeaving);
  }, [drafts.size > 0]);

  async function visit(href: string, move: Move, focus?: string): Promise<boolean> {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    const { list: oldList, detail: oldDetail } = now.current.data;
    const wasReading = oldDetail !== null;
    const onePane = singlePane();
    const previousDetailScroll = onePane ? scrollY : detailPane().scrollTop;
    change({ notice: null });
    try {
      const url = new URL(href, location.href);
      const response = await fetch(url, { mode: "same-origin", redirect: "error", signal: controller.signal });
      if (controller.signal.aborted) return false;
      if (response.status === 404) {
        draftFor(url.pathname.split("/").at(-1)!, "");
        change({ notice: { message: COPY.missing, action: { label: COPY.backToList, run: () => void visit(oldList.address, "back") } } });
        return false;
      }
      if (!response.ok) throw new Error();
      const template = document.createElement("template");
      template.innerHTML = await response.text();
      if (controller.signal.aborted) return false;
      const next = dataOf(template.content);
      if (next === null) throw new Error();
      const isReading = next.detail !== null;
      const destination = next.list.address;
      const sameList = oldList.address === destination;
      const restoreList = move === "back" || move === "history";
      if (!wasReading || !onePane) {
        const earlier = listPlaces.get(oldList.address);
        listPlaces.set(oldList.address, {
          scroll: onePane ? scrollY : listPane().scrollTop,
          caseId: !wasReading && isReading ? next.detail!.name : earlier?.caseId,
        });
      }
      if (move === "open" || move === "back") {
        if (url.href !== location.href) history.pushState(null, "", url);
      }
      replaceFrameParts(template.content);
      const sameCase = next.detail?.name === oldDetail?.name;
      setData(next);
      setUi(u => ({
        ...u, image: null, marks: null,
        // Ticks are kept while the same list is shown, as a draft is (#1543): those of rows still on it.
        // A list that could not be read keeps them all, for when it is read again.
        ticked: !sameList ? new Set() : next.list.rows === null ? u.ticked : new Set([...u.ticked].filter(ticked => next.list.rows!.some(row => row.name === ticked))),
        ...(sameCase ? {} : { status: null, deleteStatus: null, copyStatus: null, confirmed: false, broken: new Set() }),
      }));
      afterDrawing(() => {
        root.classList.toggle("reading", isReading);
        const list = listPane();
        const detail = detailPane();
        const place = sameList || restoreList ? listPlaces.get(destination) : undefined;
        const title = isReading ? detail.querySelector<HTMLElement>("#feedback-case") : list.querySelector<HTMLElement>("#feedback-title");
        const returned = !isReading && restoreList && place?.caseId
          ? list.querySelector<HTMLElement>(`.row[data-case="${CSS.escape(place.caseId)}"]`) : null;
        (focus ? root.querySelector<HTMLElement>(focus) ?? title : returned || title)?.focus({ preventScroll: true });
        if (!onePane) {
          list.scrollTop = place?.scroll ?? 0;
          // The row of another feedback moved to (上一則, 下一則, history), with its buttons, if it is out of view; a save keeps the list where it was.
          if (isReading && !sameCase) list.querySelector(".row[aria-current]")?.closest("li")?.scrollIntoView({ block: "nearest" });
        }
        if (!isReading && onePane) window.scrollTo(0, place?.scroll ?? 0);
        if (isReading) {
          if (url.hash === "#face-report" && move !== "refresh") detail.querySelector("#face-report")?.scrollIntoView();
          else if (onePane) window.scrollTo(0, move === "refresh" ? previousDetailScroll : 0);
          else detail.scrollTop = move === "refresh" ? previousDetailScroll : 0;
        }
      });
      return true;
    } catch {
      if (!controller.signal.aborted) change({ notice: { message: COPY.unreadableDetail, action: { label: COPY.retry, run: () => void visit(href, move, focus) } } });
      return false;
    } finally {
      if (reading.current === controller) reading.current = undefined;
    }
  }

  async function save(path: string, body: URLSearchParams, focus: string) {
    if (writing.current) return;
    writing.current = true;
    const name = body.get("name") ?? "";
    const bulk = path.endsWith("/state");
    const deleting = body.has("delete");
    const where = deleting ? "deleteStatus" : bulk || now.current.data.detail?.kind !== "case" ? "notice" : "status";
    const say = (said: Said | null) => change({ [where]: said });
    change({ busy: true, [where]: { message: deleting ? COPY.deleting : COPY.saving } });
    try {
      const result = await fetch(path, { method: "POST", body, headers: { Accept: "application/json" }, mode: "same-origin", redirect: "error" });
      if (result.status === 404 && !bulk) {
        draftFor(name, "");
        if (await visit(now.current.data.list.address, "back")) change({ notice: { message: COPY.missing } });
        return;
      }
      if (result.status === 400 && body.has("issue")) {
        const error = (await result.json() as { error: string }).error;
        say({ message: error === "limit" ? COPY.issueLimit : COPY.invalidIssue });
        return;
      }
      if (!result.ok) throw new Error();
      if (body.has("issue") || deleting) draftFor(name, "");
      if (bulk) {
        const { back } = await result.json() as { back: string };
        // Keep the selected case while the list updates around it.
        if (caseName() !== undefined) {
          const current = new URL(location.href);
          const updated = new URL(back, location.href);
          for (const key of ["state", "marked", "missing"]) current.searchParams.set(key, updated.searchParams.get(key)!);
          await visit(current.href, "refresh", focus);
        } else await visit(back, "back", focus);
        // The rows marked are no longer ticked; the others stay as they were.
        const marked = body.getAll("name");
        setUi(u => ({ ...u, ticked: new Set([...u.ticked].filter(ticked => !marked.includes(ticked))) }));
      } else if (deleting) {
        if (await visit(now.current.data.list.address, "back")) change({ notice: { message: COPY.deleted } });
      } else if (await visit(location.href, "refresh", focus)) change({ status: { message: COPY.saved } });
    } catch {
      change({ marks: null });
      say({ message: deleting ? COPY.deleteFailed : COPY.saveFailed, action: { label: COPY.retry, run: () => void save(path, body, focus) } });
    } finally {
      writing.current = false;
      change({ busy: false });
      afterDrawing(() => root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true }));
    }
  }

  const markOne = (field: "state" | "replied", value: string, focus: string) =>
    void save("/admin/feedback/data", new URLSearchParams({ name: caseName()!, [field]: value }), focus);

  function act(action: Action) {
    const { data, ui } = now.current;
    const detail = data.detail?.kind === "case" ? data.detail : null;
    switch (action.type) {
      case "tick": {
        const ticked = new Set(ui.ticked);
        if (action.on) ticked.add(action.name);
        else ticked.delete(action.name);
        return change({ ticked });
      }
      case "mark": {
        if (writing.current || reading.current) return;
        if (action.names.length === 0) return change({ notice: { message: COPY.noneChecked } });
        const body = new URLSearchParams(Object.entries(data.list.where));
        for (const name of action.names) body.append("name", name);
        body.append("state", action.state);
        return void save("/admin/feedback/state", body, action.focus);
      }
      case "state":
        if (writing.current || reading.current) return;
        change({ marks: { ...(ui.marks ?? detail!.marks), state: action.state } });
        return markOne("state", action.state, `#state-${action.state}`);
      case "replied":
        if (writing.current || reading.current) return;
        change({ marks: { ...(ui.marks ?? detail!.marks), replied: action.replied } });
        return markOne("replied", action.replied ? "yes" : "no", "#replied");
      case "issue": {
        if (writing.current || reading.current) return;
        const value = drafts.get(detail!.name) ?? "";
        if (!/^#?[1-9]\d{0,6}$/.test(value.trim())) return change({ status: { message: COPY.invalidIssue } });
        return void save("/admin/feedback/data", new URLSearchParams({ name: detail!.name, issue: value }), "#issue");
      }
      case "copy":
        void (async () => {
          try {
            await navigator.clipboard.writeText(detail!.name);
            change({ copyStatus: COPY.copied });
          } catch {
            change({ copyStatus: COPY.copyFailed });
          }
        })();
        return;
      case "confirm":
        return change({ confirmed: action.on });
      case "delete":
        if (writing.current || reading.current || !ui.confirmed) return;
        return void save("/admin/feedback/data", new URLSearchParams({ name: detail!.name, delete: "yes" }), "#feedback-title");
      case "image":
        if (!action.open) change({ image: null });
        return;
      case "imageFailed":
        return ui.image && change({ image: { ...ui.image, failed: true } });
      case "imageRetry":
        return ui.image && change({ image: { n: ui.image.n, failed: false, attempt: ui.image.attempt + 1 } });
      case "thumbnailFailed":
        return change({ broken: new Set([...ui.broken, action.n]) });
    }
  }

  useEffect(() => {
    // Leaving forgets what was typed and not added, and the retry of what was not saved, even into the back-forward cache.
    const leave = () => flushSync(() => {
      setDrafts(new Map());
      change({ status: null });
    });
    const click = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = target.closest("a");
      if (!link || link.origin !== location.origin) return;
      const zoom = link.dataset.zoom;
      if (zoom === undefined && !/^\/admin\/feedback(?:\/\d[^/]*)?$/.test(link.pathname)) return;
      event.preventDefault();
      if (writing.current) return;
      if (zoom !== undefined) {
        zoomed.current = link;
        change({ image: { n: Number(zoom), failed: false, attempt: 0 } });
      } else void visit(link.href, link.classList.contains("back") ? "back" : "open");
    };
    const popstate = () => void visit(location.href, "history");
    window.addEventListener("pagehide", leave);
    document.addEventListener("click", click);
    window.addEventListener("popstate", popstate);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("click", click);
      window.removeEventListener("popstate", popstate);
    };
  }, []);

  const name = data.detail?.name;
  return <FeedbackWorkspace data={data} ui={{ ...ui, draft: name === undefined ? "" : drafts.get(name) ?? "" }} act={act}
    onDraft={event => draftFor(name!, event.target.value)}
    onImageClose={event => {
      // Back to the thumbnail it was opened from, if it is still there.
      event.preventDefault();
      if (zoomed.current?.isConnected) zoomed.current.focus();
    }} />;
}

// Drawn before the page says it is loaded, as the Worker's HTML would be.
const reactRoot = createRoot(root);
flushSync(() => reactRoot.render(<Workspace initial={dataOf(document)!} />));
