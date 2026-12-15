import { BATCH_UPLOAD_COPY } from "./batch-upload-copy.ts";

export const BATCH_UPLOAD_SCRIPT = String.raw`
function batchUpload(form) {
  const controls = form.querySelector("[data-batch-upload]");
  if (!controls || typeof crypto.randomUUID !== "function" || typeof fetch !== "function" ||
      typeof URL.createObjectURL !== "function") return false;
  const copy = ${JSON.stringify(BATCH_UPLOAD_COPY)};
  const input = form.elements.namedItem("picture");
  const drop = form.querySelector("[data-upload-drop]");
  const rows = controls.querySelector(".upload-queue");
  const template = controls.querySelector("#upload-row");
  const studioFull = controls.querySelector("#upload-full-problem");
  const quotaNote = controls.querySelector("[data-upload-quota]");
  const submit = controls.querySelector("[data-upload-submit]");
  const warning = controls.querySelector("[data-upload-warning]");
  const summary = controls.querySelector("[data-upload-summary]");
  const request = window.fetch.bind(window);
  const converts = canConvertPicture();
  const items = new Map();
  const inspections = [];
  let quota = null;
  let busy = false;
  let readingQuota = false;
  let inspecting = false;
  const selectable = item => item.phase === "ready" || item.phase === "failed";
  const selectedItems = queued => queued.filter(item => item.check.checked && selectable(item));

  input.multiple = true;
  input.required = false;
  if (converts) {
    input.accept = Object.values(sourceImage.formats).join(",");
    form.querySelector("#picture-note").textContent = imageWords.note;
  } else {
    form.querySelector("#picture-fallback").hidden = false;
  }
  form.querySelector("[data-single-upload]").hidden = true;
  form.dataset.enhanced = "";
  form.querySelector("[data-upload-hint]").hidden = false;
  controls.hidden = false;

  function paint() {
    const queued = [...items.values()];
    const chosen = selectedItems(queued);
    const places = quota ? Math.min(quota.drafts, quota.today) : 0;
    input.disabled = busy;
    submit.disabled = busy || readingQuota || queued.some(item => item.phase === "checking")
      || chosen.length === 0 || chosen.length > places;
    quotaNote.textContent = readingQuota ? copy.checkingQuota : quota === null ? copy.quotaUnavailable
      : copy.quota.replace("{drafts}", quota.drafts).replace("{today}", quota.today);
    warning.textContent = quota !== null && chosen.length > places
      ? (places === 0 ? copy.quotaBlocked : copy.chooseFewer) : "";
    for (const item of queued) {
      item.check.disabled = busy || !selectable(item);
      item.remove.disabled = busy;
      item.confirm.disabled = busy;
    }
  }

  function show(item, phase, message, problem) {
    item.phase = item.row.dataset.phase = phase;
    item.interrupted = problem === "interrupted";
    item.note.textContent = message;
    if (problem === "studio_full") item.note.replaceChildren(...studioFull.content.firstElementChild.cloneNode(true).childNodes);
    item.note.classList.toggle("problem", ["invalid", "failed"].includes(phase));
    item.confirm.hidden = phase !== "conversion";
    item.remove.hidden = phase === "saved";
    if (phase !== "ready") item.check.checked = false;
    paint();
  }

  function remember(item, outcome) {
    item.file = null;
    if (outcome.deleted) {
      show(item, "deleted", copy.deleted);
      return;
    }
    item.link.href = "/works/" + outcome.id;
    item.link.hidden = false;
    show(item, "saved", copy.saved);
  }

  async function readStatus(operation) {
    const response = await request("/works/upload" + (operation ? "?operation=" + operation : ""), { redirect: "error" });
    if (!response.ok) throw new Error();
    return response.json();
  }

  async function loadQuota() {
    readingQuota = true;
    paint();
    try {
      quota = await readStatus();
    } catch {
      quota = null;
    } finally {
      readingQuota = false;
    }
  }

  async function lookUp(item) {
    try {
      quota = await readStatus(item.operation);
      if (quota.result) remember(item, quota.result);
      else show(item, "failed", copy.failed, "interrupted");
    } catch {
      quota = null;
      show(item, "failed", copy.failed, "interrupted");
    }
  }

  async function send(item) {
    show(item, "uploading", copy.uploading);
    try {
      const body = new FormData();
      body.set("picture", item.file, "card.png");
      const response = await request(form.action + "?operation=" + item.operation, { method: "POST", body, redirect: "error" });
      const outcome = await response.json();
      if (response.ok) remember(item, outcome);
      else show(item, "failed", outcome.message, outcome.problem);
    } catch {
      await lookUp(item);
    }
  }

  // While the guidelines are open, the browser address belongs to the
  // reader. Refresh the wall at its own URL and keep its filter in history.
  let wallUrl = new URL(location.href);
  wallUrl.pathname = "/"; // A native upload error can show the wall at POST /works.
  const hasOpenedGuidelines = () => !!document.querySelector(".desk-guidelines");

  async function updateWall() {
    const address = new URL(wallUrl);
    const filter = address.searchParams.get("state");
    const switchToDrafts = filter && filter !== "all" && filter !== "draft" && !hasOpenedGuidelines();
    if (switchToDrafts) address.searchParams.set("state", "draft");
    try {
      const response = await request(address, { redirect: "error" });
      if (!response.ok) throw new Error();
      const wall = new DOMParser().parseFromString(await response.text(), "text/html");
      if (switchToDrafts && hasOpenedGuidelines()) return updateWall();
      const works = wall.querySelector("#wall-works");
      if (!works) throw new Error();
      document.querySelector("#wall-works").replaceWith(works);
      document.querySelector("#quota").textContent = wall.querySelector("#quota").textContent;
      if (switchToDrafts) {
        history.replaceState(null, "", address);
        wallUrl = address;
      }
    } catch {
      summary.textContent = [summary.textContent, copy.wallUnavailable].filter(Boolean).join(" ");
    }
  }

  async function run(chosen) {
    if (busy || readingQuota || chosen.length === 0) return;
    busy = true;
    summary.textContent = "";
    paint();
    let focus = summary;
    try {
      await loadQuota();
      if (!quota || chosen.length > Math.min(quota.drafts, quota.today)) {
        focus = quota ? warning : quotaNote;
        return;
      }
      for (const item of chosen) {
        // A regular second submission still uses this file's original operation.
        if (item.phase === "failed") {
          await lookUp(item);
          if (item.phase !== "failed" || !quota) continue;
        }
        await send(item);
      }
      await loadQuota();
      const saved = chosen.filter(item => item.phase === "saved");
      if (items.size === 1 && saved.length === 1) {
        location.assign(saved[0].link.href);
        return;
      }
      if (saved.length > 0) summary.textContent = copy.summary.replace("{saved}", saved.length);
      if (saved.length > 0) await updateWall();
      else if (chosen.some(item => item.interrupted)) {
        focus = chosen.find(item => item.interrupted).note;
        focus.tabIndex = -1;
      } else summary.textContent = copy.noneSaved;
    } finally {
      busy = false;
      paint();
      focus.focus();
    }
  }

  async function inspectPictures() {
    if (inspecting) return;
    inspecting = true;
    try {
      while (inspections.length > 0) {
        const { file, item } = inspections.shift();
        if (!item.row.isConnected) continue;
        const info = {};
        try {
          const result = await preparePicture(file, converts, { inspect: info, current: () => item.row.isConnected });
          if (!item.row.isConnected) continue;
          if (!result) {
            item.remove.click();
            continue;
          }
          item.file = result.file;
          if (result.needsConfirmation) {
            show(item, "conversion", imageWords.converted.replace("{before}", result.before)
              .replace("{after}", imageSize(submission.widthPx, submission.heightPx)) + " " + copy.needsConfirmation);
          } else {
            item.check.checked = true;
            show(item, "ready", copy.ready);
          }
        } catch (error) {
          if (item.row.isConnected) show(item, "invalid", error instanceof SourceImageError ? error.message : imageWords.damaged);
        } finally {
          if (item.row.isConnected) {
            item.row.querySelector("[data-size]").textContent = info.size ? info.size + " px" : "";
            if (info.thumbnail) {
              item.url = URL.createObjectURL(info.thumbnail);
              const thumbnail = item.row.querySelector("img");
              thumbnail.src = item.url;
              thumbnail.hidden = false;
            }
          }
        }
      }
    } finally {
      inspecting = false;
    }
  }

  function addFiles(files) {
    if (busy) return;
    summary.textContent = "";
    for (const file of files) {
      const row = template.content.firstElementChild.cloneNode(true);
      const item = {
        row, operation: crypto.randomUUID(), file: null,
        check: row.querySelector("input"), note: row.querySelector("[data-result]"),
        link: row.querySelector("[data-open-draft]"), confirm: row.querySelector("[data-confirm-conversion]"),
        remove: row.querySelector("[data-remove-upload]"),
      };
      const filename = row.querySelector("[data-filename]");
      filename.textContent = file.name;
      filename.id = "upload-file-" + item.operation;
      item.link.setAttribute("aria-describedby", filename.id);
      item.check.setAttribute("aria-label", copy.select.replace("{file}", file.name));
      item.confirm.setAttribute("aria-label", copy.confirmFile.replace("{file}", file.name));
      item.remove.setAttribute("aria-label", copy.removeFile.replace("{file}", file.name));
      item.check.addEventListener("change", () => {
        if (item.phase === "failed" && item.check.checked) void refreshQuota();
        else paint();
      });
      item.confirm.addEventListener("click", () => {
        if (busy || item.phase !== "conversion") return;
        item.check.checked = true;
        show(item, "ready", item.note.textContent.replace(" " + copy.needsConfirmation, ""));
        item.check.focus();
      });
      item.remove.addEventListener("click", () => {
        if (busy || item.remove.hidden) return;
        const next = row.nextElementSibling?.querySelector("[data-remove-upload]:not([hidden])");
        if (item.url) URL.revokeObjectURL(item.url);
        items.delete(row);
        row.remove();
        (next ?? input).focus();
        paint();
      });
      rows.append(row);
      items.set(row, item);
      show(item, "checking", imageWords.processing);
      inspections.push({ file, item });
    }
    void inspectPictures();
  }

  input.addEventListener("change", () => {
    addFiles(input.files);
    input.value = "";
  });
  drop.addEventListener("dragover", event => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = busy ? "none" : "copy";
    drop.classList.toggle("drag-over", !busy);
  });
  drop.addEventListener("dragleave", event => {
    if (!drop.contains(event.relatedTarget)) drop.classList.remove("drag-over");
  });
  drop.addEventListener("drop", event => {
    event.preventDefault();
    drop.classList.remove("drag-over");
    addFiles(event.dataTransfer.files);
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (submit.disabled) return;
    void run(selectedItems([...items.values()]));
  });
  async function refreshQuota() {
    if (busy || readingQuota) return;
    await loadQuota();
    paint();
  }
  void refreshQuota();
  return true;
}
`;
