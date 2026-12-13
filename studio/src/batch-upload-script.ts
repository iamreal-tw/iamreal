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
  const quotaNote = controls.querySelector("[data-upload-quota]");
  const refresh = controls.querySelector("[data-refresh-quota]");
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
    const chosen = [...items.values()].filter(item => item.check.checked && item.phase === "ready");
    const places = quota ? Math.min(quota.drafts, quota.today) : 0;
    input.disabled = busy;
    submit.disabled = busy || readingQuota || chosen.length === 0 || chosen.length > places;
    quotaNote.textContent = readingQuota ? copy.checkingQuota : quota === null ? copy.quotaUnavailable
      : copy.quota.replace("{drafts}", quota.drafts).replace("{today}", quota.today);
    refresh.hidden = quota !== null || readingQuota;
    refresh.disabled = busy;
    warning.textContent = quota !== null && chosen.length > places
      ? (places === 0 ? copy.quotaBlocked : copy.chooseFewer) : "";
    for (const item of items.values()) {
      item.check.disabled = busy || item.phase !== "ready";
      item.remove.disabled = busy;
      item.confirm.disabled = busy;
      item.retry.disabled = busy;
      item.lookup.disabled = busy;
    }
  }

  function show(item, phase, message) {
    item.phase = item.row.dataset.phase = phase;
    item.note.textContent = message;
    item.note.classList.toggle("problem", ["invalid", "failed", "unknown"].includes(phase));
    item.confirm.hidden = phase !== "conversion";
    item.retry.hidden = phase !== "failed";
    item.lookup.hidden = phase !== "unknown";
    item.remove.hidden = phase === "saved" || phase === "unknown";
    if (phase !== "ready") item.check.checked = false;
    paint();
  }

  function remember(item, outcome) {
    item.file = null;
    if (outcome.deleted) {
      show(item, "deleted", copy.deleted);
      return;
    }
    item.link.href = "/works/" + outcome.id + "?from=upload";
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
      else show(item, "failed", copy.notSaved);
    } catch {
      show(item, "unknown", copy.unknown);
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
      else show(item, "failed", outcome.message);
    } catch {
      await lookUp(item);
    }
  }

  async function updateWall() {
    const address = new URL(location.href);
    const filter = address.searchParams.get("state");
    if (filter && filter !== "all" && filter !== "draft") address.searchParams.set("state", "draft");
    try {
      const response = await request(address, { redirect: "error" });
      if (!response.ok) throw new Error();
      const wall = new DOMParser().parseFromString(await response.text(), "text/html");
      const works = wall.querySelector("#wall-works");
      if (!works) throw new Error();
      document.querySelector("#wall-works").replaceWith(works);
      document.querySelector("#quota").textContent = wall.querySelector("#quota").textContent;
      history.replaceState(null, "", address);
    } catch {
      summary.textContent = copy.wallUnavailable;
    }
  }

  async function run(chosen, action) {
    if (busy || readingQuota || chosen.length === 0) return;
    busy = true;
    summary.textContent = "";
    paint();
    let focus = summary;
    try {
      if (action === "lookup" || action === "retry") {
        const [item] = chosen;
        await lookUp(item);
        if (action === "retry" && item.phase === "failed" && Math.min(quota.drafts, quota.today) > 0) await send(item);
        else if (action === "retry" && item.phase === "failed") summary.textContent = copy.quotaBlocked;
      } else {
        await loadQuota();
        if (!quota || chosen.length > Math.min(quota.drafts, quota.today)) {
          focus = quota ? warning : refresh;
          return;
        }
        for (const item of chosen) await send(item);
      }
      await loadQuota();
      const saved = chosen.filter(item => item.phase === "saved");
      if (items.size === 1 && saved.length === 1) {
        location.assign(saved[0].link.href);
        return;
      }
      if (action === "submit") {
        const uncertain = chosen.some(item => item.phase === "unknown");
        if (uncertain) summary.textContent = copy.unknown;
        else if (saved.length === 0) summary.textContent = copy.noneSaved;
      }
      if (saved.length > 0) summary.textContent = [copy.summary.replace("{saved}", saved.length), summary.textContent].filter(Boolean).join(" ");
      if (saved.length > 0) await updateWall();
      if (action !== "submit" && saved.length === 0 && chosen[0].phase !== "deleted") {
        focus = chosen[0].lookup.hidden ? chosen[0].retry : chosen[0].lookup;
      }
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
          const result = await preparePicture(file, converts, info);
          if (!item.row.isConnected) continue;
          item.file = result.file;
          if (result.before) {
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
        remove: row.querySelector("[data-remove-upload]"), retry: row.querySelector("[data-retry-upload]"),
        lookup: row.querySelector("[data-find-upload]"),
      };
      row.querySelector("[data-filename]").textContent = file.name;
      item.check.setAttribute("aria-label", copy.select.replace("{file}", file.name));
      item.confirm.setAttribute("aria-label", copy.confirmFile.replace("{file}", file.name));
      item.remove.setAttribute("aria-label", copy.removeFile.replace("{file}", file.name));
      item.check.addEventListener("change", paint);
      item.confirm.addEventListener("click", () => {
        item.check.checked = true;
        show(item, "ready", item.note.textContent.replace(" " + copy.needsConfirmation, ""));
        item.check.focus();
      });
      item.remove.addEventListener("click", () => {
        const next = row.nextElementSibling?.querySelector("[data-remove-upload]:not([hidden])");
        if (item.url) URL.revokeObjectURL(item.url);
        items.delete(row);
        row.remove();
        (next ?? input).focus();
        paint();
      });
      item.retry.addEventListener("click", () => void run([item], "retry"));
      item.lookup.addEventListener("click", () => void run([item], "lookup"));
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
    void run([...items.values()].filter(item => item.phase === "ready" && item.check.checked), "submit");
  });
  async function refreshQuota() {
    if (busy || readingQuota) return;
    await loadQuota();
    paint();
  }
  refresh.addEventListener("click", () => void refreshQuota().then(() => {
    if (refresh.hidden) input.focus();
  }));
  void refreshQuota();
  return true;
}
`;
