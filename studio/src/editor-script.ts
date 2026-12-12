import { CHECK_ACCOUNTS } from "../../worker/src/face-check.ts";
import { threadsFormat } from "../../worker/src/face-list.ts";
import { ACCOUNT_LINE, ACCOUNT_SIZES, accountCharacterWidth, accountSizesForLength } from "../../worker/src/pages/proof-card.ts";
import { listedWorkScript } from "./listed-work-page.ts";
import { PICTURE_PICKER_SCRIPT, SOURCE_IMAGE_SCRIPT } from "./source-image-script.ts";

const accountWidths = Object.fromEntries(Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32))
  .filter((ch) => ch === "@" || threadsFormat.accepts(ch))
  .map((ch) => [ch, accountCharacterWidth(ch)]));
const sizesByLength = Array.from({ length: threadsFormat.max + 1 }, (_, length) => accountSizesForLength(length));

// Served as /editor.js by the Worker on pages with work forms.
// This source is bundled as text, so it runs in the browser only.
export const EDITOR_SCRIPT = String.raw`
"use strict";
${SOURCE_IMAGE_SCRIPT}
${PICTURE_PICKER_SCRIPT}
${listedWorkScript(accountWidths, sizesByLength)}
if (document.querySelector("#work-editor")) {
  const editor = document.querySelector("#work-editor");
  const options = document.querySelector("#work-appearance");
  const revision = editor.elements.namedItem("revision");
  const series = document.querySelector("#work-series");
  const status = document.querySelector("#work-save-status");
  const error = document.querySelector("#work-save-error");
  const retry = document.querySelector("#work-save-retry");
  const contrast = document.querySelector("#work-contrast");
  const checking = document.querySelector("#work-checking");
  const submit = document.querySelector("#work-submit");
  const submitNote = document.querySelector("#work-submit-note");
  const currentState = document.querySelector("#current-work-state");
  const cards = document.querySelectorAll(".previews .live-card .proof-card");
  const frames = {
    short: document.querySelector(".preview-short .contrast-frames"),
    long: document.querySelector(".preview-long .contrast-frames"),
  };
  const previewChoice = document.querySelector("#preview-account-choice");
  const contextChoices = document.querySelector("#preview-contexts");
  const cardContext = document.querySelector("#preview-card-context");
  const smallContext = document.querySelector('[data-preview-part="small"]');
  const zoomChoice = document.querySelector("#preview-zoom-choice");
  const zoom = document.querySelector("#preview-zoom");
  const faceName = document.querySelector("#preview-face-name");
  const workArtwork = smallContext.querySelectorAll(".current-face, .preview-comment-face img");
  const customChoice = document.querySelector("#preview-custom-choice");
  const customField = document.querySelector("#preview-custom-field");
  const customInput = document.querySelector("#preview-account");
  const customCount = document.querySelector("#preview-account-count");
  const customError = document.querySelector("#preview-account-error");
  const accountLabels = document.querySelectorAll(".preview-short .card-account, .appearance-short .card-account");
  const accountHeading = document.querySelector(".preview-short h2.sr");
  const fixedHeading = accountHeading.textContent;
  const dropTarget = document.querySelector(".work-preview");
  const dropHint = document.querySelector("#picture-drop-hint");
  const pictureForm = document.querySelector("#picture-form");
  const pictureInput = pictureForm.elements.namedItem("picture");
  const pictureStatus = document.querySelector("#picture-status");
  const pictureError = document.querySelector("#picture-error");
  const history = document.querySelector("#picture-history");
  const comparison = document.querySelector("#picture-comparison");
  const compare = document.querySelector("#picture-compare");
  const restore = document.querySelector("#picture-restore");
  const shortAccount = ${JSON.stringify(CHECK_ACCOUNTS[0])};
  const defaultChoice = previewChoice.querySelector("input[checked]");
  const widths = ${JSON.stringify(accountWidths)};
  const sizes = ${JSON.stringify(ACCOUNT_SIZES)};
  const byLength = ${JSON.stringify(sizesByLength)};
  let shownAccount = defaultChoice.dataset.account;
  const selectedWork = document.querySelector(".works [aria-current=page]");
  const request = window.fetch.bind(window);
  const value = (name) => editor.elements.namedItem(name).value;
  const appearance = () => value("appearance");
  let savedAppearance = editor.dataset.appearance;
  let edit = error.hidden ? 0 : 1;
  let savedEdit = 0;
  let saving;
  let timer;
  let previousPicture;
  let previousUrl;
  let pageGeneration = 0;
  let replacing = false;
  let dragDepth = 0;

  function showAccount(account) {
    const handle = "@" + account;
    const width = [...handle].reduce((sum, ch) => sum + widths[ch], 0);
    const choices = byLength[account.length];
    const size = choices.find((choice) => width * sizes[choice] <= ${ACCOUNT_LINE}) ?? choices.at(-1);
    for (const label of accountLabels) {
      label.textContent = handle;
      label.className = "card-account " + size;
    }
    accountHeading.textContent = fixedHeading.replace("@" + shortAccount, handle);
    drawComparison();
  }

  function drawComparison() {
    if (comparison.hidden) return;
    const choice = previewChoice.querySelector("input:checked").value;
    const which = choice === "custom" ? "short" : choice;
    const card = document.querySelector(".preview-" + which + " .proof-card");
    const before = card.cloneNode(true);
    before.querySelector("img.face").src = previousUrl;
    document.querySelector("#picture-before").replaceChildren(before);
    document.querySelector("#picture-after").replaceChildren(card.cloneNode(true));
  }

  function showComparison(open) {
    comparison.hidden = !open;
    compare.setAttribute("aria-expanded", String(open));
    if (open) drawComparison();
    else for (const card of comparison.querySelectorAll("#picture-before, #picture-after")) card.replaceChildren();
  }

  function clearPreviousPicture() {
    showComparison(false);
    history.hidden = true;
    if (previousUrl) URL.revokeObjectURL(previousUrl);
    previousUrl = previousPicture = undefined;
  }

  function drawPreviewAccount() {
    const choice = previewChoice.querySelector("input[name=preview]:checked");
    customField.hidden = choice.value !== "custom";
    if (choice.value !== "custom") {
      shownAccount = choice.dataset.account;
      showAccount(shortAccount);
      return;
    }
    const account = customInput.value;
    const length = [...account].length;
    customCount.textContent = length + " / ${threadsFormat.max}";
    const problem = length < ${threadsFormat.min} ? customError.dataset.empty
      : length > ${threadsFormat.max} ? customError.dataset.long
      : customInput.validity.patternMismatch ? customError.dataset.format : "";
    customError.textContent = problem;
    customInput.setAttribute("aria-invalid", String(Boolean(problem)));
    if (!problem) shownAccount = account;
    showAccount(shownAccount);
  }

  function drawPreviewContext() {
    const context = contextChoices.querySelector("input:checked").value;
    cardContext.hidden = context === "small";
    smallContext.hidden = context !== "small";
    cardContext.dataset.previewPart = context === "small" ? "standard" : context;
    zoomChoice.hidden = context !== "standard";
    zoom.checked = false;
  }

  function draw() {
    const white = appearance() !== "ink";
    const shade = white ? appearance() : "none";
    const shadeLabel = contrast.querySelector("[data-current-shade]");
    if (shadeLabel) {
      shadeLabel.textContent = options.querySelector("input:checked").labels[0].querySelector("[data-shade]").dataset.shade;
    }
    for (const card of cards) {
      card.classList.toggle("ink-light", white);
      card.classList.toggle("ink-dark", !white);
      const layer = card.querySelector(".shade");
      if (shade === "none") {
        layer?.remove();
      } else {
        const next = layer ?? document.createElement("div");
        next.className = shade === "standard" ? "shade" : "shade shade-" + shade;
        if (!layer) card.querySelector(".face").after(next);
      }
    }
    showCheck();
    drawComparison();
  }

  function showCheck(failed = false) {
    const waiting = appearance() !== savedAppearance;
    checking.textContent = failed ? checking.dataset.failed : checking.dataset.pending;
    contrast.parentElement.toggleAttribute("data-checking", waiting);
    for (const frame of Object.values(frames)) frame.classList.toggle("outdated", waiting);
  }

  function warnOfChanges(event) {
    event.preventDefault();
    event.returnValue = true;
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  }

  function pending() {
    submit.querySelector("button").disabled = true;
    retry.hidden = true;
    error.hidden = true;
    status.textContent = status.dataset.pending;
  }

  function failed(message) {
    status.textContent = status.dataset.failed;
    error.textContent = message;
    error.hidden = false;
    retry.hidden = false;
    showCheck(true);
  }

  function applySavedPreview(result) {
    revision.value = result.revision;
    selectedWork.closest("li").querySelector(".work-state").textContent = result.state;
    currentState.textContent = result.state;
    const detailsOpen = contrast.querySelector("details")?.open;
    contrast.innerHTML = result.contrast;
    const details = contrast.querySelector("details");
    if (details && detailsOpen) details.open = true;
    for (const [which, frame] of Object.entries(frames)) frame.innerHTML = result.frames[which];
    submit.innerHTML = result.submit;
    submitNote.innerHTML = result.submitNote;
    // A later edit already owns the checkboxes. Its save will refresh them.
    const subjects = editor.querySelector("#work-subjects");
    if (subjects && edit === savedEdit && typeof result.subjects === "string") {
      const active = document.activeElement;
      const focused = subjects.contains(active);
      subjects.innerHTML = result.subjects;
      if (focused) {
        const same = [...subjects.querySelectorAll("input[name=subject]")].find(input => input.value === active.value);
        (same || subjects).focus({ preventScroll: true });
      }
    }
  }

  function save() {
    if (saving || savedEdit === edit) return saving;
    saving = saveSettings().finally(() => { saving = undefined; });
    return saving;
  }

  async function saveSettings() {
    retry.hidden = true;
    const sentEdit = edit;
    const sentAppearance = appearance();
    const form = new URLSearchParams(new FormData(editor));
    try {
      const response = await request(editor.action, {
        method: "POST",
        mode: "same-origin",
        redirect: "error",
        headers: { Accept: "application/json" },
        body: form,
      });
      const result = await response.json();
      if (!response.ok) {
        failed(result.message);
        return;
      }

      savedEdit = sentEdit;
      savedAppearance = sentAppearance;
      document.querySelector("h1").textContent = result.name;
      faceName.textContent = result.name;
      for (const image of workArtwork) image.alt = result.name;
      document.title = result.name + document.title.slice(document.title.lastIndexOf("｜"));
      selectedWork.querySelector("span").textContent = result.name;
      applySavedPreview(result);
      // A pause while typing may save a partial name. Keep the active input
      // and its caret so the designer can finish the name.
      if (!series.contains(document.activeElement)
          && form.get("series") === "new" && value("series") === "new"
          && form.get("series_name") === value("series_name")) {
        series.innerHTML = result.series;
      }
      draw();
      if (edit === savedEdit) {
        status.textContent = status.dataset.saved;
        removeEventListener("beforeunload", warnOfChanges);
      }
    } catch {
      failed(error.dataset.failed);
    } finally {
      if (edit !== sentEdit) {
        pending();
        showCheck();
        schedule();
      }
    }
  }

  function pictureAddress(kind, version) {
    return editor.action + "/" + kind + ".png?picture=" + version;
  }

  const chooseReplacement = picturePicker(pictureInput, document.querySelector("#replacement-picture-preview"),
    replacePicture, (progress, problem) => {
      pictureStatus.textContent = progress;
      pictureError.textContent = problem;
    });

  async function replacePicture(file, restoring = false) {
    if (!file || replacing) return;
    replacing = true;
    const generation = pageGeneration;
    const focused = document.activeElement;
    for (const area of [editor, options, submit]) area.inert = true;
    for (const control of pictureForm.elements) control.disabled = true;
    restore.disabled = true;
    pictureError.textContent = "";
    pictureStatus.textContent = pictureStatus.dataset.pending;
    try {
      await saving;
      if (edit !== savedEdit) {
        clearTimeout(timer);
        await save();
        if (edit !== savedEdit) {
          pictureError.textContent = error.textContent;
          return;
        }
      }
      let original;
      if (!restoring) {
        const response = await request(pictureAddress("original", pictureForm.dataset.picture), { redirect: "error" });
        if (response.status === 404) {
          pictureError.textContent = pictureError.dataset.changed;
          return;
        }
        if (!response.ok) throw new Error("original picture unavailable");
        original = await response.blob();
      }
      const body = new FormData();
      body.set("picture", file, file.name || "original.png");
      const address = new URL(pictureForm.action);
      address.searchParams.set("revision", revision.value);
      const response = await request(address, {
        method: "POST",
        mode: "same-origin",
        redirect: "error",
        headers: { Accept: "application/json" },
        body,
      });
      const result = await response.json();
      if (!response.ok) {
        pictureError.textContent = result.message;
        return;
      }
      const version = result.pictureVersion;
      const copy = pictureAddress("copy", version);
      const thumbnail = pictureAddress("thumbnail", version);
      for (const image of dropTarget.querySelectorAll(".proof-card img.face, .preview-comment-face img")) image.src = copy;
      for (const image of [selectedWork.querySelector("img"), smallContext.querySelector(".current-face")]) image.src = thumbnail;
      for (const choice of options.querySelectorAll(".appearance-option")) {
        choice.querySelector(".appearance-result").textContent = result.appearances[choice.querySelector("input").value];
      }
      pictureForm.dataset.picture = version;
      applySavedPreview(result);
      clearPreviousPicture();
      if (original && generation === pageGeneration) {
        previousPicture = original;
        previousUrl = URL.createObjectURL(original);
        history.hidden = false;
      } else if (restoring) {
        previewChoice.querySelector("input:checked").focus();
      }
      pictureStatus.textContent = restoring ? pictureStatus.dataset.restored : pictureStatus.dataset.saved;
    } catch {
      pictureError.textContent = pictureError.dataset.failed;
    } finally {
      replacing = false;
      for (const area of [editor, options, submit]) area.inert = false;
      for (const control of pictureForm.elements) control.disabled = false;
      restore.disabled = false;
      if (pictureForm.contains(focused) && document.activeElement === document.body) focused.focus();
      if (pictureError.textContent) pictureStatus.textContent = "";
    }
  }

  const isFileDrag = (event) => event.dataTransfer?.types.includes("Files");
  function showDropHint(active) {
    dropTarget.toggleAttribute("data-picture-hover", active);
    dropHint.hidden = !active;
  }
  dropTarget.addEventListener("dragenter", (event) => {
    if (isFileDrag(event) && !replacing) {
      dragDepth++;
      showDropHint(true);
    }
  });
  dropTarget.addEventListener("dragleave", () => {
    if (dragDepth > 0 && --dragDepth === 0) showDropHint(false);
  });
  addEventListener("dragover", (event) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = !replacing && dropTarget.contains(event.target) ? "copy" : "none";
  });
  addEventListener("drop", (event) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth = 0;
    showDropHint(false);
    if (replacing || !dropTarget.contains(event.target)) return;
    const files = event.dataTransfer.files;
    if (files.length === 1) void chooseReplacement(files[0]);
    else if (files.length > 1) {
      pictureStatus.textContent = "";
      pictureError.textContent = pictureError.dataset.single;
    }
  });
  pictureForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void chooseReplacement(pictureInput.files[0]);
  });
  compare.addEventListener("click", () => showComparison(comparison.hidden));
  restore.addEventListener("click", () => void replacePicture(previousPicture, true));
  addEventListener("pagehide", () => {
    pageGeneration++;
    clearPreviousPicture();
  });

  defaultChoice.checked = true;
  customInput.value = "";
  customChoice.hidden = false;
  previewChoice.addEventListener("input", drawPreviewAccount);
  contextChoices.querySelector('input[value="standard"]').checked = true;
  contextChoices.addEventListener("input", drawPreviewContext);
  drawPreviewContext();
  contextChoices.hidden = false;
  draw();
  if (edit !== savedEdit) {
    retry.hidden = false;
    showCheck(true);
    addEventListener("beforeunload", warnOfChanges);
  }
  function changed() {
    edit++;
    draw();
    pending();
    addEventListener("beforeunload", warnOfChanges);
    schedule();
  }
  editor.addEventListener("input", changed);
  options.addEventListener("input", changed);
  editor.addEventListener("submit", (event) => {
    event.preventDefault();
    void save();
  });
  retry.addEventListener("click", () => {
    showCheck();
    pending();
    void save();
  });
}
`;
