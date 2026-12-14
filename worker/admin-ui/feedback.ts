import { FEEDBACK_COPY as COPY } from "../src/admin/feedback-copy.ts";

const workspace = document.querySelector<HTMLElement>("#feedback-workspace")!;
const list = () => workspace.querySelector<HTMLElement>("#feedback-list")!;
const detail = () => workspace.querySelector<HTMLElement>("#feedback-detail")!;
const notice = workspace.querySelector<HTMLElement>("#feedback-notice")!;
const viewer = workspace.querySelector<HTMLDialogElement>("#feedback-image")!;
const issueField = () => detail().querySelector<HTMLInputElement>("input[name=issue]");
const singlePane = () => getComputedStyle(workspace).display !== "grid";

// Both maps live only as long as this workspace. URLs carry filters and case IDs, not drafts.
const drafts = new Map<string, string>();
const listPlaces = new Map<string, { scroll: number; caseId: string | undefined }>();
let reading: AbortController | undefined;
let writing = false;

function say(target: HTMLElement, message: string, retry?: () => void, actionLabel: string = COPY.retry) {
  const line = document.createElement("p");
  line.className = "said";
  line.textContent = message;
  if (retry) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = actionLabel;
    button.addEventListener("click", retry);
    line.append(" ", button);
  }
  target.replaceChildren(line);
}

function restoreDraft() {
  const field = issueField();
  if (!field) return;
  field.value = drafts.get(detail().dataset.name!) ?? "";
  detail().querySelector<HTMLElement>("#feedback-draft")!.hidden = !field.value.trim();
}

function beforeLeaving(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

function draftFor(name: string, value: string) {
  if (value.trim()) drafts.set(name, value);
  else drafts.delete(name);
  if (drafts.size > 0) window.addEventListener("beforeunload", beforeLeaving);
  else window.removeEventListener("beforeunload", beforeLeaving);
}

window.addEventListener("pagehide", () => {
  drafts.clear();
  window.removeEventListener("beforeunload", beforeLeaving);
  restoreDraft();
  detail().querySelector("#feedback-save-status")?.replaceChildren();
});

function replaceFrameParts(source: DocumentFragment) {
  const oldSide = document.querySelector(".side");
  const newSide = source.querySelector(".side");
  if (oldSide && newSide) {
    const menu = newSide.querySelector<HTMLInputElement>(".menu input");
    if (menu) menu.checked = !!oldSide.querySelector<HTMLInputElement>(".menu input")?.checked;
    oldSide.replaceWith(newSide);
  }
  const warning = source.querySelector("main > .switch-alert");
  document.querySelector("main > .switch-alert")?.remove();
  if (warning) workspace.before(warning);
}

type Move = "open" | "back" | "history" | "refresh";

async function visit(href: string, move: Move, focus?: string) {
  reading?.abort();
  const controller = new AbortController();
  reading = controller;
  const oldList = list();
  const oldDetail = detail();
  const wasReading = !!oldDetail.dataset.name;
  const onePane = singlePane();
  const previousDetailScroll = onePane ? scrollY : oldDetail.scrollTop;
  notice.replaceChildren();
  try {
    const url = new URL(href, location.href);
    const response = await fetch(url, { mode: "same-origin", redirect: "error", signal: controller.signal });
    if (controller.signal.aborted) return false;
    if (response.status === 404) {
      const name = url.pathname.split("/").at(-1)!;
      draftFor(name, "");
      say(notice, COPY.missing, () => void visit(oldList.dataset.address!, "back"), COPY.backToList);
      return false;
    }
    if (!response.ok) throw new Error();
    const template = document.createElement("template");
    template.innerHTML = await response.text();
    if (controller.signal.aborted) return false;
    const newList = template.content.querySelector<HTMLElement>("#feedback-list");
    const newDetail = template.content.querySelector<HTMLElement>("#feedback-detail");
    if (!newList || !newDetail) throw new Error();
    const isReading = !!newDetail.dataset.name;
    const destination = newList.dataset.address!;
    const sameList = oldList.dataset.address === destination;
    const restoreList = move === "back" || move === "history";
    if (!wasReading || !onePane) {
      const earlier = listPlaces.get(oldList.dataset.address!);
      listPlaces.set(oldList.dataset.address!, {
        scroll: onePane ? scrollY : oldList.scrollTop,
        caseId: !wasReading && isReading ? newDetail.dataset.name : earlier?.caseId,
      });
    }
    if (sameList && move === "refresh") {
      for (const input of oldList.querySelectorAll<HTMLInputElement>(".tick input:checked")) {
        const replacement = newList.querySelector<HTMLInputElement>(`.tick input[value="${CSS.escape(input.value)}"]`);
        if (replacement) replacement.checked = true;
      }
    }
    if (viewer.open) viewer.close();
    oldList.replaceWith(newList);
    oldDetail.replaceWith(newDetail);
    workspace.classList.toggle("reading", isReading);
    if (move === "open" || move === "back") {
      if (url.href !== location.href) history.pushState(null, "", url);
    }
    replaceFrameParts(template.content);
    restoreDraft();
    const place = sameList || restoreList ? listPlaces.get(destination) : undefined;
    const title = isReading ? newDetail.querySelector<HTMLElement>("#feedback-case") : newList.querySelector<HTMLElement>("#feedback-title");
    const returned = !isReading && restoreList && place?.caseId
      ? newList.querySelector<HTMLElement>(`[data-case="${CSS.escape(place.caseId)}"]`) : null;
    (focus ? workspace.querySelector<HTMLElement>(focus) ?? title : returned || title)?.focus({ preventScroll: true });
    if (!onePane) newList.scrollTop = place?.scroll ?? 0;
    if (!isReading && onePane) window.scrollTo(0, place?.scroll ?? 0);
    if (isReading) {
      if (url.hash === "#face-report" && move !== "refresh") newDetail.querySelector("#face-report")?.scrollIntoView();
      else if (onePane) window.scrollTo(0, move === "refresh" ? previousDetailScroll : 0);
      else if (move === "refresh") newDetail.scrollTop = previousDetailScroll;
    }
    return true;
  } catch {
    if (!controller.signal.aborted) say(notice, COPY.unreadableDetail, () => void visit(href, move, focus));
    return false;
  } finally {
    if (reading === controller) reading = undefined;
  }
}

const saveStatus = () => detail().querySelector<HTMLElement>("#feedback-save-status") ?? notice;

async function save(path: string, body: URLSearchParams, focus: string) {
  if (writing) return;
  writing = true;
  const name = body.get("name") ?? "";
  const bulk = path.endsWith("/state");
  const deleting = body.has("delete");
  const status = deleting ? detail().querySelector<HTMLElement>("#feedback-delete-status")! : bulk ? notice : saveStatus();
  const controls = [...workspace.querySelectorAll<HTMLInputElement | HTMLButtonElement>("input:not(:disabled), button:not(:disabled)")];
  controls.forEach(control => { control.disabled = true; });
  say(status, deleting ? COPY.deleting : COPY.saving);
  try {
    const result = await fetch(path, { method: "POST", body, headers: { Accept: "application/json" }, mode: "same-origin", redirect: "error" });
    if (result.status === 404 && !bulk) {
      draftFor(name, "");
      if (await visit(list().dataset.address!, "back")) say(notice, COPY.missing);
      return;
    }
    if (result.status === 400 && body.has("issue")) {
      const error = (await result.json() as { error: string }).error;
      say(status, error === "limit" ? COPY.issueLimit : COPY.invalidIssue);
      return;
    }
    if (!result.ok) throw new Error();
    if (body.has("issue") || deleting) {
      draftFor(name, "");
      restoreDraft();
    }
    if (bulk) {
      const { back } = await result.json() as { back: string };
      // Keep the selected case while the list updates around it.
      if (detail().dataset.name) {
        const current = new URL(location.href);
        const updated = new URL(back, location.href);
        for (const key of ["state", "marked", "missing"]) current.searchParams.set(key, updated.searchParams.get(key)!);
        await visit(current.href, "refresh", focus);
      } else await visit(back, "back", focus);
    } else if (deleting) {
      if (await visit(list().dataset.address!, "back")) say(notice, COPY.deleted);
    } else if (await visit(location.href, "refresh", focus)) say(saveStatus(), COPY.saved);
  } catch {
    for (const input of detail().querySelectorAll<HTMLInputElement>("input[name=state], input[name=replied]")) input.checked = input.defaultChecked;
    say(status, deleting ? COPY.deleteFailed : COPY.saveFailed, () => void save(path, body, focus));
  } finally {
    controls.forEach(control => { control.disabled = false; });
    writing = false;
    workspace.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }
}

function openImage(link: HTMLAnchorElement) {
  const image = new Image();
  image.alt = link.querySelector("img")?.alt ?? "";
  const content = viewer.querySelector("div")!;
  image.addEventListener("error", () => say(content, COPY.imageError, () => openImage(link)));
  content.replaceChildren(image);
  image.src = link.href;
  if (!viewer.open) viewer.showModal();
}

workspace.addEventListener("error", event => {
  const image = event.target;
  if (image instanceof HTMLImageElement && image.closest("a[data-zoom]")) image.alt = COPY.imageError;
}, true);

document.addEventListener("click", event => {
  const target = event.target;
  if (!(target instanceof Element) || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (target.closest("#copy-feedback")) {
    const status = detail().querySelector<HTMLElement>("#feedback-copy-status")!;
    status.hidden = false;
    void (async () => {
      try {
        await navigator.clipboard.writeText(detail().dataset.name!);
        status.textContent = COPY.copied;
      } catch {
        status.textContent = COPY.copyFailed;
      }
    })();
    return;
  }
  const link = target.closest("a");
  if (!link || link.origin !== location.origin) return;
  const zoom = link.hasAttribute("data-zoom");
  if (!zoom && !/^\/admin\/feedback(?:\/\d[^/]*)?$/.test(link.pathname)) return;
  event.preventDefault();
  if (writing) return;
  if (zoom) openImage(link);
  else void visit(link.href, link.classList.contains("back") ? "back" : "open");
});

workspace.addEventListener("input", event => {
  if (event.target !== issueField()) return;
  const input = event.target as HTMLInputElement;
  draftFor(detail().dataset.name!, input.value);
  detail().querySelector<HTMLElement>("#feedback-draft")!.hidden = !input.value.trim();
});

workspace.addEventListener("change", event => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !detail().contains(input)) return;
  if (input.name !== "state" && input.name !== "replied") return;
  const value = input.name === "replied" ? input.checked ? "yes" : "no" : input.value;
  void save("/admin/feedback/data", new URLSearchParams({ name: detail().dataset.name!, [input.name]: value }), `input[name="${input.name}"][value="${CSS.escape(input.value)}"]`);
});

workspace.addEventListener("submit", event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.method === "dialog") return;
  event.preventDefault();
  if (writing || reading) return;
  if (form.id === "feedback-issue") {
    const input = issueField()!;
    if (!/^#?[1-9]\d{0,6}$/.test(input.value.trim())) return say(saveStatus(), COPY.invalidIssue);
    void save("/admin/feedback/data", new URLSearchParams({ name: detail().dataset.name!, issue: input.value }), "input[name=issue]");
  } else if (form.id === "feedback-delete") {
    if (new FormData(form).get("confirm") === "yes") void save("/admin/feedback/data", new URLSearchParams({ name: detail().dataset.name!, delete: "yes" }), "#feedback-title");
  } else {
    const body = new URLSearchParams();
    for (const [name, value] of new FormData(form, event.submitter)) if (typeof value === "string") body.append(name, value);
    if (!body.has("name")) return say(notice, COPY.noneChecked);
    void save("/admin/feedback/state", body, form.id === "ticked" ? "#ticked button" : "#feedback-title");
  }
});

window.addEventListener("popstate", () => void visit(location.href, "history"));
