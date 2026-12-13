import { BATCH_SERIES_COPY, BATCH_UPLOAD_COPY } from "./batch-upload-copy.ts";

export const BATCH_UPLOAD_SCRIPT = String.raw`
function batchUpload(form) {
  const controls = form.querySelector("[data-batch-upload]");
  if (!controls || typeof crypto.randomUUID !== "function" || typeof fetch !== "function" ||
      typeof URL.createObjectURL !== "function") return false;
  const copy = ${JSON.stringify(BATCH_UPLOAD_COPY)};
  const seriesCopy = ${JSON.stringify(BATCH_SERIES_COPY)};
  const input = form.elements.namedItem("picture");
  const drop = form.querySelector("[data-upload-drop]");
  const rows = controls.querySelector(".upload-queue");
  const template = controls.querySelector("#upload-row");
  const studioFull = controls.querySelector("#upload-full-problem");
  const quotaNote = controls.querySelector("[data-upload-quota]");
  const refresh = controls.querySelector("[data-refresh-quota]");
  const submit = controls.querySelector("[data-upload-submit]");
  const warning = controls.querySelector("[data-upload-warning]");
  const summary = controls.querySelector("[data-upload-summary]");
  const series = form.querySelector("#upload-series");
  const seriesName = form.querySelector("#upload-series-name");
  const seriesNameField = form.querySelector("[data-upload-series-name]");
  const request = window.fetch.bind(window);
  const converts = canConvertPicture();
  const items = new Map();
  const inspections = [];
  let quota = null;
  let busy = false;
  let readingQuota = false;
  let inspecting = false;
  const selectedItems = queued => queued.filter(item => item.check.checked && item.phase === "ready");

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

  function showSeriesName() {
    const creating = series.value === "new";
    seriesNameField.hidden = !creating;
    seriesName.required = creating;
    seriesName.disabled = busy || !creating;
    const name = seriesName.value.trim();
    const max = Number(seriesName.dataset.maxCodePoints);
    const valid = name.length > 0 && name.length <= max * 2 && [...name].length <= max;
    seriesName.setCustomValidity(creating && !valid ? seriesName.dataset.invalid : "");
  }

  const selectedSeries = () => ({ value: series.value, name: series.value === "new" ? seriesName.value.trim() : "" });
  series.addEventListener("change", showSeriesName);
  seriesName.addEventListener("input", showSeriesName);
  document.querySelector("#works").addEventListener("click", event => {
    const entry = event.target.closest("[data-upload-series]");
    if (!entry || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const id = entry.dataset.uploadSeries;
    if (![...series.options].some(option => option.value === id)) return;
    event.preventDefault();
    if (busy) return;
    series.value = id;
    showSeriesName();
    form.closest("details").open = true;
    series.focus();
  });

  function paint() {
    const queued = [...items.values()];
    const chosen = selectedItems(queued);
    const places = quota ? Math.min(quota.drafts, quota.today) : 0;
    input.disabled = busy;
    series.disabled = busy;
    showSeriesName();
    submit.disabled = busy || readingQuota || queued.some(item => item.phase === "checking")
      || chosen.length === 0 || chosen.length > places;
    quotaNote.textContent = readingQuota ? copy.checkingQuota : quota === null ? copy.quotaUnavailable
      : copy.quota.replace("{drafts}", quota.drafts).replace("{today}", quota.today);
    refresh.hidden = quota !== null || readingQuota;
    refresh.disabled = busy;
    warning.textContent = quota !== null && chosen.length > places
      ? (places === 0 ? copy.quotaBlocked : copy.chooseFewer) : "";
    for (const item of queued) {
      item.check.disabled = busy || item.phase !== "ready";
      item.remove.disabled = busy;
      item.confirm.disabled = busy;
      item.retry.disabled = busy;
      item.lookup.disabled = busy;
    }
  }

  function show(item, phase, message, problem) {
    item.phase = item.row.dataset.phase = phase;
    item.note.textContent = message;
    if (problem === "studio_full") item.note.replaceChildren(...studioFull.content.firstElementChild.cloneNode(true).childNodes);
    item.note.classList.toggle("problem", ["invalid", "failed", "unknown", "retryable"].includes(phase));
    item.confirm.hidden = phase !== "conversion";
    item.retry.hidden = phase !== "failed" && phase !== "retryable";
    item.lookup.hidden = phase !== "unknown" && phase !== "retryable";
    item.remove.hidden = phase === "saved" || !item.lookup.hidden;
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
      else if (item.phase !== "failed") show(item, "retryable", copy.notSaved);
    } catch {
      show(item, "unknown", copy.unknown);
    }
  }

  async function send(item) {
    show(item, "uploading", copy.uploading);
    try {
      const body = new FormData();
      body.set("picture", item.file, "card.png");
      body.set("series", item.series.value);
      if (item.series.name) body.set("series_name", item.series.name);
      const response = await request(form.action + "?operation=" + item.operation, { method: "POST", body, redirect: "error" });
      const outcome = await response.json();
      if (response.ok) remember(item, outcome);
      else {
        item.seriesRefused = ["series", "series_name", "series_unclear", "series_duplicate", "series_pending"].includes(outcome.problem);
        show(item, "failed", outcome.message, outcome.problem);
      }
    } catch {
      item.seriesRefused = false;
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
      const latestSeries = wall.querySelector("#upload-series");
      if (latestSeries) {
        const current = series.value;
        series.replaceChildren(...latestSeries.options);
        series.value = [...series.options].some(option => option.value === current) ? current : "none";
      }
      document.querySelector("#wall-works").replaceWith(works);
      document.querySelector("#quota").textContent = wall.querySelector("#quota").textContent;
      history.replaceState(null, "", address);
    } catch {
      summary.textContent = [summary.textContent, copy.wallUnavailable].filter(Boolean).join(" ");
    }
  }

  async function run(chosen, action) {
    if (busy || readingQuota || chosen.length === 0) return;
    const choice = selectedSeries();
    if (action === "retry" && chosen[0].seriesRefused && !form.reportValidity()) return;
    busy = true;
    summary.textContent = "";
    paint();
    let focus = summary;
    try {
      if (action === "lookup" || action === "retry") {
        const [item] = chosen;
        await lookUp(item);
        if (action === "retry" && (item.phase === "failed" || item.phase === "retryable")) {
          if (item.seriesRefused) item.series = choice;
          if (Math.min(quota.drafts, quota.today) > 0) await send(item);
          else summary.textContent = copy.quotaBlocked;
        }
      } else {
        await loadQuota();
        if (!quota || chosen.length > Math.min(quota.drafts, quota.today)) {
          focus = quota ? warning : refresh;
          return;
        }
        for (const item of chosen) {
          item.series = choice;
          await send(item);
        }
      }
      await loadQuota();
      const saved = chosen.filter(item => item.phase === "saved");
      if (items.size === 1 && saved.length === 1) {
        location.assign(saved[0].link.href);
        return;
      }
      if (saved.length > 0) summary.textContent = copy.summary.replace("{saved}", saved.length);
      if (action === "submit") {
        const unknown = chosen.some(item => item.phase === "unknown");
        const retryable = chosen.some(item => item.phase === "retryable");
        if (saved.length === 0) summary.textContent = unknown || retryable ? copy.unknown : copy.noneSaved;
        else {
          if (unknown) summary.textContent += " " + copy.unknown;
          if (retryable || chosen.some(item => item.phase === "failed")) summary.textContent += " " + seriesCopy.partial;
        }
      }
      if (saved.length > 0) await updateWall();
      if (action !== "submit" && saved.length === 0 && chosen[0].phase !== "deleted") {
        focus = chosen[0].retry.hidden ? chosen[0].lookup : chosen[0].retry;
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
      const filename = row.querySelector("[data-filename]");
      filename.textContent = file.name;
      filename.id = "upload-file-" + item.operation;
      for (const action of [item.retry, item.lookup, item.link]) action.setAttribute("aria-describedby", filename.id);
      item.check.setAttribute("aria-label", copy.select.replace("{file}", file.name));
      item.confirm.setAttribute("aria-label", copy.confirmFile.replace("{file}", file.name));
      item.remove.setAttribute("aria-label", copy.removeFile.replace("{file}", file.name));
      item.check.addEventListener("change", paint);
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
      item.retry.addEventListener("click", () => { if (!item.retry.hidden) void run([item], "retry"); });
      item.lookup.addEventListener("click", () => { if (!item.lookup.hidden) void run([item], "lookup"); });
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
    void run(selectedItems([...items.values()]), "submit");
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
