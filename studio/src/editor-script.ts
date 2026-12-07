import { CHECK_ACCOUNTS } from "../../worker/src/face-check.ts";
import { threadsFormat } from "../../worker/src/face-list.ts";
import { ACCOUNT_LINE, ACCOUNT_SIZES, accountCharacterWidth, accountSizesForLength } from "../../worker/src/pages/proof-card.ts";

const accountWidths = Object.fromEntries(Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32))
  .filter((ch) => ch === "@" || threadsFormat.accepts(ch))
  .map((ch) => [ch, accountCharacterWidth(ch)]));
const sizesByLength = Array.from({ length: threadsFormat.max + 1 }, (_, length) => accountSizesForLength(length));

// Served as /editor.js by the Worker and loaded only by the editable work page.
// This source is bundled as text, so it runs in the browser only.
export const EDITOR_SCRIPT = String.raw`
"use strict";
{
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
  const [shortAccount, longAccount] = ${JSON.stringify(CHECK_ACCOUNTS)};
  const widths = ${JSON.stringify(accountWidths)};
  const sizes = ${JSON.stringify(ACCOUNT_SIZES)};
  const byLength = ${JSON.stringify(sizesByLength)};
  let shownAccount = shortAccount;
  const selectedWork = document.querySelector(".works [aria-current=page]");
  const request = window.fetch.bind(window);
  const value = (name) => editor.elements.namedItem(name).value;
  const appearance = () => value("appearance");
  let savedAppearance = editor.dataset.appearance;
  let edit = error.hidden ? 0 : 1;
  let savedEdit = 0;
  let saving = false;
  let timer;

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
  }

  function drawPreviewAccount() {
    const choice = previewChoice.querySelector("input[name=preview]:checked").value;
    customField.hidden = choice !== "custom";
    if (choice !== "custom") {
      shownAccount = choice === "long" ? longAccount : shortAccount;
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

  async function save() {
    if (saving || savedEdit === edit) return;
    saving = true;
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

      revision.value = result.revision;
      savedEdit = sentEdit;
      savedAppearance = sentAppearance;
      document.querySelector("h1").textContent = result.name;
      faceName.textContent = result.name;
      for (const image of workArtwork) image.alt = result.name;
      document.title = result.name + document.title.slice(document.title.lastIndexOf("｜"));
      selectedWork.querySelector("span").textContent = result.name;
      selectedWork.closest("li").querySelector(".work-state").textContent = result.state;
      currentState.textContent = result.state;
      const detailsOpen = contrast.querySelector("details")?.open;
      contrast.innerHTML = result.contrast;
      const details = contrast.querySelector("details");
      if (details && detailsOpen) details.open = true;
      for (const [which, frame] of Object.entries(frames)) frame.innerHTML = result.frames[which];
      submit.innerHTML = result.submit;
      submitNote.innerHTML = result.submitNote;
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
      saving = false;
      if (edit !== sentEdit) {
        pending();
        showCheck();
        schedule();
      }
    }
  }

  previewChoice.querySelector('input[value="short"]').checked = true;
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
