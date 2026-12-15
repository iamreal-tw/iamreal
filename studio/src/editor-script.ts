import contract from "../../design/face-contract.json" with { type: "json" };
import { CHECK_ACCOUNTS } from "../../worker/src/face-check.ts";
import { threadsFormat } from "../../worker/src/face-list.ts";
import { ACCOUNT_LINE, ACCOUNT_SIZES, accountCharacterWidth, accountSizesForLength } from "../../worker/src/pages/proof-card.ts";
import { BATCH_UPLOAD_SCRIPT } from "./batch-upload-script.ts";
import { WORKS_WALL_SCRIPT } from "./works-wall-script.ts";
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
${WORKS_WALL_SCRIPT}
${SOURCE_IMAGE_SCRIPT}
${PICTURE_PICKER_SCRIPT}
${BATCH_UPLOAD_SCRIPT}
// Reload the work with GET instead of resubmitting an unanswered POST.
const reloadWork = document.querySelector("[data-reload-work]");
if (reloadWork) history.replaceState(null, "", reloadWork.href);
const newPictureForm = document.querySelector("#new-picture-form");
if (newPictureForm && !batchUpload(newPictureForm)) newPicturePicker(newPictureForm);
${listedWorkScript(accountWidths, sizesByLength)}
const guidelinesDrawer = document.querySelector("#work-guidelines-template")?.content.firstElementChild;
if (typeof guidelinesDrawer?.showModal === "function") {
  const drawer = guidelinesDrawer;
  const reading = drawer.querySelector(".work-guidelines-reading");
  for (const link of reading.querySelectorAll("a[href]")) {
    const href = link.getAttribute("href");
    // Keep chapter links shareable and linked resources from replacing the canvas.
    if (href.startsWith("#")) link.setAttribute("href", "/guidelines" + href);
    else link.target = "_blank";
  }
  let opener;
  const usesCurrentPage = event => !event.defaultPrevented && event.button === 0
    && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
  const goToSection = hash => {
    const target = reading.querySelector("#" + CSS.escape(hash.slice(1)));
    if (!target) return;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  };
  for (const link of document.querySelectorAll('.work-toolbar a[href="/guidelines"], .canvas .work-return a[href^="/guidelines#"]')) {
    link.setAttribute("aria-haspopup", "dialog");
    link.addEventListener("click", event => {
      if (!usesCurrentPage(event)) return;
      event.preventDefault();
      opener = link;
      if (!drawer.isConnected) document.body.append(drawer);
      drawer.showModal();
      if (link.hash) goToSection(link.hash);
      else reading.scrollTop = 0;
    });
  }
  reading.addEventListener("click", event => {
    const link = event.target.closest('a[href^="/guidelines#"]');
    if (!link || !usesCurrentPage(event)) return;
    event.preventDefault();
    goToSection(link.hash);
  });
  drawer.addEventListener("close", () => opener.focus({ preventScroll: true }));
}

const commentFrame = ${JSON.stringify(contract.smallCard.cropUnits)};
function commentSize(percent) {
  return [commentFrame.width * 100 / percent, commentFrame.height * 100 / percent];
}
function commentPosition(value) {
  return value ? value.split("-").map(Number) : [commentFrame.x, commentFrame.y, 100];
}
function showComment(image, x, y, percent) {
  const [width, height] = commentSize(percent);
  image.style.width = 100 * ${contract.card.widthUnits} / width + "%";
  image.style.height = 100 * ${contract.card.heightUnits} / height + "%";
  image.style.left = -100 * x / width + "%";
  image.style.top = -100 * y / height + "%";
}
for (const image of document.querySelectorAll("img[data-crop-value]")) showComment(image, ...commentPosition(image.dataset.cropValue));
if (document.querySelector("#work-editor")) {
  const editor = document.querySelector("#work-editor");
  const options = document.querySelector("#work-appearance");
  const revision = editor.elements.namedItem("revision");
  const status = document.querySelector("#work-save-status");
  const error = document.querySelector("#work-save-error");
  const retry = document.querySelector("#work-save-retry");
  const submit = document.querySelector("#work-submit");
  const submitNote = document.querySelector("#work-submit-note");
  const confirmation = document.querySelector("#work-confirm");
  const request = window.fetch.bind(window);
  const value = (name) => editor.elements.namedItem(name).value;
  const appearance = () => value("appearance");
  let edit = error.hidden ? 0 : 1;
  let savedEdit = 0;
  let saving;
  let timer;
  let replacing = false;

  function warnOfChanges(event) {
    event.preventDefault();
    event.returnValue = true;
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  }

  function pending() {
    if (confirmation) {
      submit.querySelector("button").disabled = true;
      submitNote.textContent = status.dataset.pending;
    }
    retry.hidden = true;
    error.hidden = true;
    status.textContent = status.dataset.pending;
  }

  function failed(message) {
    status.textContent = status.dataset.failed;
    if (confirmation) submitNote.textContent = message;
    error.textContent = message;
    error.hidden = false;
    retry.hidden = false;
    canvas?.showCheck(true);
  }

  function applySavedPreview(result) {
    revision.value = result.revision;
    if (canvas) {
      // A superseded save advances the revision for the next request only.
      if (edit === savedEdit) canvas.refresh(result);
      return;
    }
    confirmation.reset();
    confirmation.elements.revision.value = result.revision;
    if (edit !== savedEdit) return;
    submit.querySelector("button").disabled = !result.canSubmit;
    submitNote.innerHTML = result.submitNote;
    const heading = document.querySelector("h1");
    heading.textContent = result.submissionTitle;
    document.title = heading.textContent + document.title.slice(document.title.lastIndexOf("｜"));
    if (location.href !== confirmation.action) window.history.replaceState(null, "", confirmation.action);
    // A later edit already owns the checkboxes. Its save will refresh them.
    const subjects = editor.querySelector("#work-subjects");
    if (subjects.innerHTML !== result.subjects) {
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

  // Wait for an earlier request, then flush only the edit that prompted navigation or replacement.
  async function flush() {
    const requested = edit;
    clearTimeout(timer);
    await saving;
    if (requested !== edit || !error.hidden) return false;
    if (edit !== savedEdit) await save();
    return requested === edit && edit === savedEdit;
  }

  async function saveSettings() {
    retry.hidden = true;
    const sentEdit = edit;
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

      if (canvas && (!canvas.matches(result, form.get("appearance")) || result.crop !== form.get("crop"))) {
        failed(error.dataset.failed);
        return;
      }
      savedEdit = sentEdit;
      applySavedPreview(result);
      if (edit === savedEdit) {
        status.textContent = status.dataset.saved;
        removeEventListener("beforeunload", warnOfChanges);
      }
    } catch {
      failed(error.dataset.failed);
    } finally {
      if (edit !== sentEdit) {
        pending();
        canvas?.showCheck();
        schedule();
      }
    }
  }

  function startCanvas() {
    const contrast = document.querySelector("#work-contrast");
    const checking = document.querySelector("#work-checking");
    const detailsButton = submit.querySelector("button");
    const currentState = document.querySelector("#current-work-state");
    const frames = {
      short: document.querySelector(".preview-short .contrast-frames"),
      long: document.querySelector(".preview-long .contrast-frames"),
    };
    const previewChoice = document.querySelector("#preview-account-choice");
    const contextChoices = document.querySelector("#preview-contexts");
    const cardContext = document.querySelector("#preview-card-context");
    const parts = [...document.querySelectorAll("[data-preview-part]")];
    const zoomChoice = document.querySelector("#preview-zoom-choice");
    const zoom = document.querySelector("#preview-zoom");
    const customChoice = document.querySelector("#preview-custom-choice");
    const customField = document.querySelector("#preview-custom-field");
    const customInput = document.querySelector("#preview-account");
    const customCount = document.querySelector("#preview-account-count");
    const customError = document.querySelector("#preview-account-error");
    const fixedHeading = document.querySelector(".preview-short h2.sr").textContent;
    const dropTarget = document.querySelector(".work-preview");
    const dropHint = document.querySelector("#picture-drop-hint");
    const pictureForm = document.querySelector("#picture-form");
    const pictureInput = pictureForm.elements.namedItem("picture");
    const pictureStatus = document.querySelector("#picture-status");
    const pictureError = document.querySelector("#picture-error");
    const converted = document.querySelector("#replacement-picture-preview");
    const pictureHistory = document.querySelector("#picture-history");
    const comparison = document.querySelector("#picture-comparison");
    const compare = document.querySelector("#picture-compare");
    const restore = document.querySelector("#picture-restore");
    const shortAccount = ${JSON.stringify(CHECK_ACCOUNTS[0])};
    const defaultChoice = previewChoice.querySelector("input[checked]");
    const widths = ${JSON.stringify(accountWidths)};
    const sizes = ${JSON.stringify(ACCOUNT_SIZES)};
    const byLength = ${JSON.stringify(sizesByLength)};
    let shownAccount = defaultChoice.dataset.account;
    let previousPicture;
    let previousUrl;
    let pageGeneration = 0;
    let dragDepth = 0;

    function showAccount(account) {
      const handle = "@" + account;
      const width = [...handle].reduce((sum, ch) => sum + widths[ch], 0);
      const choices = byLength[account.length];
      const size = choices.find((choice) => width * sizes[choice] <= ${ACCOUNT_LINE}) ?? choices.at(-1);
      for (const label of document.querySelectorAll(".preview-short .card-account, .appearance-short .card-account")) {
        label.textContent = handle;
        label.className = "card-account " + size;
      }
      for (const heading of dropTarget.querySelectorAll(".preview-short h2.sr")) {
        heading.textContent = fixedHeading.replace("@" + shortAccount, handle);
      }
    }

    const adjust = dropTarget.querySelector("[data-comment-crop]");
    const artwork = dropTarget.querySelector("img[data-crop-value]");
    adjust.onclick = async () => {
      if (replacing || !artwork.naturalWidth) return;
      const field = editor.elements.namedItem("crop");
      const crop = await framePicture(artwork, 1, ${contract.card.widthUnits}, ${contract.card.heightUnits}, null, {
        ...commentFrame, ...${JSON.stringify(contract.smallCard.zoomPercent)}, position: commentPosition(field.value), size: commentSize, show: showComment,
      });
      if (crop === null || crop === field.value) return;
      field.value = crop;
      for (const image of dropTarget.querySelectorAll("img[data-crop-value]")) showComment(image, ...commentPosition(crop));
      changed();
    };
    // Use the live view on the right. The left uses the same account and
    // appearance controls, but never the new picture's measurement frames.
    const before = document.querySelector("#picture-before");
    const after = document.querySelector("#picture-after");
    let previousViewport;
    cardContext.before(zoomChoice);

    function displayPicture(root, source, thumbnail = source) {
      for (const image of root.querySelectorAll("img.face, .preview-comment-face img")) image.src = source;
      root.querySelector(".current-face").src = thumbnail;
    }

    function showComparison(open) {
      if (open !== comparison.hidden) return;
      const { scrollLeft, scrollTop } = viewport;
      comparison.hidden = !open;
      compare.setAttribute("aria-expanded", String(open));
      if (open) {
        after.append(...parts);
        before.append(...parts.map(part => part.cloneNode(true)));
        for (const element of before.querySelectorAll("[id]")) element.removeAttribute("id");
        for (const frame of before.querySelectorAll(".contrast-frames, [data-comment-crop]")) frame.remove();
        displayPicture(before, previousUrl);
        previousViewport = before.querySelector(".preview-card-window");
        previousViewport.addEventListener("scroll", syncScroll);
      } else {
        comparison.after(...parts);
        previousViewport.removeEventListener("scroll", syncScroll);
        previousViewport = undefined;
        before.replaceChildren();
      }
      drawZoom();
      scrollView(scrollLeft, scrollTop);
    }

    function clearPreviousPicture() {
      showComparison(false);
      pictureHistory.hidden = true;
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

    const stage = document.querySelector(".preview-card-stage");
    const viewport = document.querySelector(".preview-card-window");
    const actual = ${contract.pageCopyWidthPx};
    let scale;

    // Ignore delayed scroll events from our own writes, e.g. a pan on the
    // left can arrive before the right has reported centering after zoom.
    let syncedLeft, syncedTop;
    function syncScroll(event) {
      const { scrollLeft, scrollTop } = event.target;
      if (scrollLeft === syncedLeft && scrollTop === syncedTop) return;
      scrollView(scrollLeft, scrollTop);
    }
    viewport.addEventListener("scroll", syncScroll);

    function scrollView(left, top) {
      viewport.scrollTo(left, top);
      syncedLeft = viewport.scrollLeft;
      syncedTop = viewport.scrollTop;
      previousViewport?.scrollTo(syncedLeft, syncedTop);
      keepMarkVisible();
    }

    // At high zoom the mark's normal position can scroll off either vertical edge.
    function keepMarkVisible() {
      dropTarget.style.setProperty("--mark-top", viewport.scrollTop + 26 + "px");
      dropTarget.style.setProperty("--mark-bottom", viewport.scrollTop + viewport.clientHeight - 26 + "px");
    }

    function drawZoom() {
      // Fit the borderless standard view without the scrollbars left by the previous zoom.
      const { offsetWidth, offsetHeight } = viewport;
      if (!offsetWidth || !offsetHeight) return;
      const width = scale ? actual * scale : Math.min(offsetWidth, offsetHeight * ${contract.card.widthUnits / contract.card.heightUnits});
      dropTarget.style.setProperty("--standard-width", Math.floor(width) + "px");
      keepMarkVisible();
      document.querySelector("#zoom-level").value = Math.round(width / actual * 100) + "%";
    }

    function fit() {
      scale = undefined;
      drawZoom();
      scrollView(0, 0);
    }

    function magnify(factor) {
      scale = factor === 1 ? 1 : Math.min(3, Math.max(.1, stage.offsetWidth / actual * factor));
      drawZoom();
      scrollView((viewport.scrollWidth - viewport.clientWidth) / 2, (viewport.scrollHeight - viewport.clientHeight) / 2);
    }

    function drawPreviewContext() {
      const context = contextChoices.querySelector("input:checked").value;
      // Both small views have no lettering. Show the full card while trying an appearance.
      const visible = trial ? "standard" : context;
      for (const part of dropTarget.querySelectorAll("[data-preview-part]")) {
        part.hidden = part.dataset.previewPart !== visible;
      }
      zoomChoice.hidden = context !== "standard";
      fit();
    }

    // Preview never changes the form value, even while an earlier save is in flight.
    let trial;
    function preview(choice) {
      trial = choice;
      draw();
    }

    const choices = [...options.querySelectorAll("input[name=appearance]")];
    options.querySelector("[data-preview-hint]").hidden = false;
    for (const [index, input] of choices.entries()) {
      const option = input.closest(".appearance-option");
      option.addEventListener("pointerenter", () => preview(input));
      option.addEventListener("pointerleave", () => preview(choices.find(choice => choice === document.activeElement && !choice.checked)));
      input.addEventListener("focus", () => preview(input));
      input.addEventListener("blur", () => preview());
      input.addEventListener("keydown", event => {
        if (event.altKey || event.metaKey || event.ctrlKey) return;
        const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
        if (step) {
          event.preventDefault();
          choices[(index + step + choices.length) % choices.length].focus();
        } else if (event.key === "Enter") {
          event.preventDefault();
          input.click();
        }
      });
    }
    options.addEventListener("input", () => { trial = undefined; });

    function draw() {
      if (!contextChoices.querySelector('input[value="standard"]').checked) drawPreviewContext();
      const choice = trial?.value ?? appearance();
      const white = choice !== "ink";
      const shade = white ? choice : "none";
      for (const card of dropTarget.querySelectorAll(".live-card .proof-card")) {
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

    let uncertainPicture = false;
    const checkPending = () => edit !== savedEdit || replacing || uncertainPicture;
    function showCheck(failed = !error.hidden) {
      const waiting = checkPending();
      const checkFailed = failed || (uncertainPicture && !replacing);
      const trying = trial !== undefined && !trial.checked;
      checking.textContent = trying && !waiting
        ? trial.closest("label").querySelector(".appearance-result").textContent
        : checkFailed ? checking.dataset.failed : checking.dataset.pending;
      const hideSaved = waiting || trying;
      contrast.parentElement.toggleAttribute("data-checking", hideSaved);
      currentState.hidden = hideSaved || !converted.hidden;
      options.toggleAttribute("data-checking", replacing || uncertainPicture);
      detailsButton.disabled = uncertainPicture;
      for (const frame of Object.values(frames)) frame.classList.toggle("outdated", hideSaved);
    }

    function pictureAddress(kind, version) {
      return editor.action + "/" + kind + ".png?picture=" + version;
    }

    function enableActions() {
      for (const action of contrast.querySelectorAll("[data-apply], [data-jump-hint]")) action.hidden = false;
      for (const jump of contrast.querySelectorAll("[data-jump]")) jump.disabled = false;
    }

    let applying;
    contrast.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!button || checkPending()) return;
      const { apply, jump, block } = button.dataset;
      if (apply) {
        applying = choices.find(choice => choice.value === apply);
        applying.focus({ preventScroll: true });
        applying.click();
        return;
      }
      // Only fixed accounts on the fitted standard card have measurement frames.
      showComparison(false);
      previewChoice.querySelector('input[value="' + jump + '"]').checked = true;
      drawPreviewAccount();
      contextChoices.querySelector('input[value="standard"]').checked = true;
      drawPreviewContext();
      for (const rect of dropTarget.querySelectorAll(".contrast-frames rect")) {
        rect.removeAttribute("stroke-width");
      }
      const region = frames[jump].querySelector('[data-block="' + block + '"]');
      region.setAttribute("stroke-width", "7");
      region.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    enableActions();

    function matches(result, expected, newPicture = false) {
      return result.revision === Number(revision.value) + 1 && result.appearance === expected &&
        result.pictureVersion === Number(pictureForm.dataset.picture) + (newPicture ? 1 : 0);
    }

    function refresh(result) {
      uncertainPicture = false;
      submit.elements.revision.value = result.revision;
      currentState.textContent = result.state;
      const detailsOpen = contrast.querySelector("details")?.open;
      contrast.innerHTML = result.contrast;
      for (const choice of choices) {
        choice.closest(".appearance-option").querySelector(".appearance-result").textContent = result.appearances[choice.value];
      }
      enableActions();
      const details = contrast.querySelector("details");
      if (details && detailsOpen && !details.querySelector("summary[data-guideline-rules]")) details.open = true;
      for (const [which, frame] of Object.entries(frames)) frame.innerHTML = result.frames[which];
      showCheck();
      if (applying && document.activeElement === applying) details?.querySelector("summary").focus();
      applying = undefined;
    }

    // A converted file awaiting confirmation takes the place of the saved card.
    new MutationObserver(() => {
      showCheck();
      options.hidden = !converted.hidden;
      contrast.closest(".work-guidelines").hidden = !converted.hidden;
    }).observe(converted, { attributes: true, attributeFilter: ["hidden"] });

    const chooseReplacement = picturePicker(pictureInput, converted,
      replacePicture, (progress, problem) => {
        restore.disabled = Boolean(progress);
        pictureStatus.textContent = progress;
        pictureError.textContent = problem;
      });

    async function replacePicture(file, restoring = false) {
      if (!file || replacing) return;
      replacing = true;
      preview();
      const generation = pageGeneration;
      const focused = document.activeElement;
      for (const area of [editor, options, submit]) area.inert = true;
      for (const control of pictureForm.elements) control.disabled = true;
      restore.disabled = true;
      pictureError.textContent = "";
      pictureStatus.textContent = pictureStatus.dataset.pending;
      let sent = false;
      try {
        if (!await flush()) {
          pictureError.textContent = error.textContent;
          return;
        }
        let original;
        if (!restoring) {
          const response = await request(pictureAddress("original", pictureForm.dataset.picture), { redirect: "error" });
          if (response.status === 404) {
            uncertainPicture = true;
            pictureError.textContent = pictureError.dataset.changed;
            return;
          }
          if (!response.ok) throw new Error("original picture unavailable");
          original = await response.blob();
        }
        if (generation !== pageGeneration) return;
        const body = new FormData();
        body.set("picture", file, file.name || "original.png");
        const address = new URL(pictureForm.action);
        address.searchParams.set("revision", revision.value);
        sent = true;
        const response = await request(address, {
          method: "POST",
          mode: "same-origin",
          redirect: "error",
          headers: { Accept: "application/json" },
          body,
        });
        const result = await response.json();
        if (!response.ok) {
          if (response.status === 409) uncertainPicture = true;
          pictureError.textContent = result.message;
          return;
        }
        if (!matches(result, appearance(), true) || generation !== pageGeneration) {
          uncertainPicture = true;
          pictureError.textContent = pictureError.dataset.changed;
          return;
        }
        pictureInput.value = "";
        pictureForm.dataset.picture = result.pictureVersion;
        clearPreviousPicture();
        const copy = pictureAddress("copy", result.pictureVersion);
        // Keep the live side at the previous picture's resolution. Toggling
        // comparison later must not refetch a version another tab retired.
        if (restoring) displayPicture(dropTarget, copy, pictureAddress("thumbnail", result.pictureVersion));
        else displayPicture(dropTarget, pictureAddress("original", result.pictureVersion));
        for (const image of options.querySelectorAll("img.face")) image.src = copy;
        applySavedPreview(result);
        if (original && generation === pageGeneration) {
          previousPicture = original;
          previousUrl = URL.createObjectURL(original);
          pictureHistory.hidden = false;
          if (document.activeElement === document.body) compare.focus();
        } else if (restoring) {
          previewChoice.querySelector("input:checked").focus();
        }
        pictureStatus.textContent = restoring ? pictureStatus.dataset.restored : pictureStatus.dataset.saved;
      } catch {
        if (sent) {
          uncertainPicture = true;
          pictureError.textContent = restoring ? restore.dataset.failed : pictureError.dataset.unknown;
        } else {
          pictureError.textContent = pictureError.dataset.failed;
        }
      } finally {
        replacing = false;
        showCheck();
        for (const area of [editor, options, submit]) area.inert = false;
        for (const control of pictureForm.elements) control.disabled = false;
        restore.disabled = false;
        if (pictureError.textContent && document.activeElement === document.body) {
          (restoring ? restore : pictureForm.contains(focused) ? focused : pictureInput).focus();
        }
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
      pictureInput.value = "";
      clearPreviousPicture();
    });

    zoom.addEventListener("click", () => magnify(1));
    document.querySelector("#preview-fit").addEventListener("click", fit);
    document.querySelector("#zoom-in").addEventListener("click", () => magnify(1.25));
    document.querySelector("#zoom-out").addEventListener("click", () => magnify(.8));
    new ResizeObserver(drawZoom).observe(viewport);
    defaultChoice.checked = true;
    customInput.value = "";
    customChoice.hidden = false;
    previewChoice.addEventListener("input", drawPreviewAccount);
    contextChoices.querySelector('input[value="standard"]').checked = true;
    contextChoices.addEventListener("input", drawPreviewContext);
    drawPreviewContext();
    contextChoices.hidden = false;
    draw();
    return { draw, showCheck, refresh, matches, pictureIsUncertain: () => uncertainPicture };
  }

  const canvas = options ? startCanvas() : null;
  if (confirmation) {
    // A restored page must never carry an agreement over to another revision.
    addEventListener("pageshow", () => confirmation.reset());
    confirmation.addEventListener("submit", event => {
      if (edit !== savedEdit) event.preventDefault();
    });
  }
  // Finish a pending save before either navigation, without leaving on failure.
  async function leave(event) {
    const target = event.currentTarget;
    if (replacing || (target === submit && canvas?.pictureIsUncertain())) {
      event.preventDefault();
      return;
    }
    if (edit === savedEdit) return;
    event.preventDefault();
    if (!error.hidden) { retry.focus(); return; }
    if (!await flush() || replacing) return;
    if (target === submit) submit.requestSubmit();
    else location.assign(target.href);
  }
  for (const link of document.querySelectorAll("[data-back], [data-leave]")) link.addEventListener("click", leave);
  if (!confirmation) submit.addEventListener("submit", leave);
  if (edit !== savedEdit) {
    retry.hidden = false;
    canvas?.showCheck(true);
    addEventListener("beforeunload", warnOfChanges);
  }
  function changed() {
    edit++;
    confirmation?.reset();
    pending();
    canvas?.draw();
    addEventListener("beforeunload", warnOfChanges);
    schedule();
  }
  editor.addEventListener("input", changed);
  if (confirmation?.elements.publish) {
    if ([...editor.querySelectorAll("input")].some(input => input.value !== input.defaultValue || input.checked !== input.defaultChecked)) changed();
    else if (submit.querySelector("[data-publish-ready]")) submit.querySelector("button").disabled = false;
  }
  options?.addEventListener("input", changed);
  editor.addEventListener("submit", (event) => {
    event.preventDefault();
    void save();
  });
  retry.addEventListener("click", () => {
    pending();
    canvas?.showCheck();
    void save();
  });
}
`;
