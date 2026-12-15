// The trial includes the decoder, never the form or the editor.
import contract from "../../design/face-contract.json" with { type: "json" };
import { threadsFormat } from "../../worker/src/face-list.ts";
import { ACCOUNT_LINE, ACCOUNT_SIZES, accountCharacterWidth, accountSizesForLength } from "../../worker/src/pages/proof-card.ts";
import { TRIAL_WORKER } from "./trial-assets.ts";
import { sourceImageScript, SOURCE_IMAGE_COPY } from "./source-image-script.ts";

const { maxBytes, widthPx, heightPx } = contract.submission;

/** The appearance the trial starts with: the default shade (trial.tsx reads it here, as a .tsx file cannot import JSON in the tests). */
export const TRIAL_APPEARANCE = contract.shade.defaultLevel;
const words = {
  ...SOURCE_IMAGE_COPY,
  unsupported: "這個瀏覽器無法轉檔。請改用其他瀏覽器試作。",
  cmyk: "無法確認這張四通道 JPEG 的顏色。請先將圖檔轉成 sRGB 再試。",
  pngBytes: `圖檔超過 ${maxBytes / 1048576} MiB，請縮小檔案後再試。`,
  converted: `已將圖檔轉成 PNG，尺寸為 ${widthPx}×${heightPx} 像素。`,
};

const accountWidths = Object.fromEntries(Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32))
  .filter(ch => ch === "@" || threadsFormat.accepts(ch))
  .map(ch => [ch, accountCharacterWidth(ch)]));
const sizesByLength = Array.from({ length: threadsFormat.max + 1 }, (_, length) => accountSizesForLength(length));

export const TRIAL_SCRIPT = String.raw`
"use strict";
${sourceImageScript(words)}
const choose = document.querySelector("#choose");
const picture = document.querySelector("#picture");
const preview = document.querySelector("#preview");
const progress = document.querySelector("#status");
const problem = document.querySelector("#error");
const originalLabel = choose.textContent;
let url;
let generation = 0;

function report(message, error = "") {
  progress.textContent = message;
  problem.textContent = error;
}

// Apply the proof card's actual glyph widths and size choices locally.
const accountWidths = ${JSON.stringify(accountWidths)};
const sizes = ${JSON.stringify(ACCOUNT_SIZES)};
const sizesByLength = ${JSON.stringify(sizesByLength)};

function updateAccount() {
  const selected = preview.querySelector("[name=preview]:checked").value;
  const input = preview.querySelector("#preview-account");
  const custom = selected === "custom";
  preview.querySelector("#preview-custom-field").hidden = !custom;
  const account = custom ? input.value : selected;
  const length = [...account].length;
  const error = preview.querySelector("#preview-account-error");
  preview.querySelector("#preview-account-count").textContent = length + " / ${threadsFormat.max}";
  const issue = length < ${threadsFormat.min} ? error.dataset.empty
    : length > ${threadsFormat.max} ? error.dataset.long
    : custom && input.validity.patternMismatch ? error.dataset.format : "";
  error.textContent = issue;
  input.setAttribute("aria-invalid", String(!!issue));
  if (issue) return;
  const handle = "@" + account;
  const width = [...handle].reduce((total, ch) => total + accountWidths[ch], 0);
  const size = sizesByLength[length].find(name => width * sizes[name] <= ${ACCOUNT_LINE}) ?? sizesByLength[length].at(-1);
  for (const label of preview.querySelectorAll(".card-account")) {
    label.textContent = handle;
    label.className = "card-account " + size;
  }
}

let worker;
let choices;
// Keep a manual choice or the first successful recommendation across replacements.
let keepAppearance = false;

function stopCheck() {
  worker?.terminate();
  worker = undefined;
}

function checkPicture(file) {
  stopCheck();
  choices = undefined;
  const status = preview.querySelector("#contrast [role=status]");
  status.textContent = "正在更新對比結果。";
  preview.querySelector("#contrast details").hidden = true;
  for (const label of preview.querySelectorAll(".appearance-result")) label.textContent = "";
  function finish(result) {
    stopCheck();
    if (!result) {
      status.textContent = "這次未能檢查對比，只能預覽卡面。";
      return;
    }
    choices = result.choices;
    for (const input of preview.querySelectorAll("[name=appearance]")) {
      input.closest(".appearance-option").querySelector(".appearance-result").textContent = choices[input.value].summary;
      if (!keepAppearance && input.value === result.first) input.checked = true;
    }
    keepAppearance = true;
    status.textContent = "";
    showAppearance();
  }
  try {
    const source = URL.createObjectURL(new Blob([${JSON.stringify(TRIAL_WORKER)}], { type: "text/javascript" }));
    try {
      worker = new Worker(source);
    } finally {
      URL.revokeObjectURL(source);
    }
    const current = worker;
    worker.onmessage = event => { if (current === worker) finish(event.data); };
    worker.onerror = worker.onmessageerror = () => { if (current === worker) finish(null); };
    worker.postMessage(file);
  } catch {
    finish(null);
  }
}

function showAppearance() {
  const selected = preview.querySelector("[name=appearance]:checked").closest(".appearance-option");
  preview.querySelector("#current").replaceChildren(selected.querySelector(".live-card").cloneNode(true));
  if (!choices) return;
  const result = choices[selected.querySelector("input").value];
  const details = preview.querySelector("#contrast details");
  for (const { account, block, ratio, failed } of result.cells) {
    const cell = details.querySelector('[data-account="' + account + '"][data-block="' + block + '"]');
    cell.textContent = ratio;
    if (failed) {
      const strong = document.createElement("strong");
      strong.append(cell.firstChild);
      cell.append(strong);
    }
  }
  details.querySelector("summary").textContent = [result.summary, ...result.faint].join(" · ");
  details.hidden = false;
}

preview.addEventListener("input", ({ target }) => {
  if (target.name === "appearance") {
    keepAppearance = true;
    return showAppearance();
  }
  if (target.name !== "context") return updateAccount();
  const stage = preview.querySelector("#stage");
  stage.dataset.previewPart = target.value;
  stage.querySelector(".preview-card-window").hidden = ["small", "comment"].includes(target.value);
  stage.querySelector(".preview-thumbnails").hidden = target.value !== "small";
  stage.querySelector(".comment").hidden = target.value !== "comment";
});

async function select(files) {
  const started = ++generation;
  const file = files[0];
  if (files.length !== 1) return report("", "一次只能試作一張圖，請重新選擇。");
  report(imageWords.processing);
  try {
    if (!canConvertPicture()) throw new SourceImageError(imageWords.unsupported);
    const prepared = await preparePicture(file, true, { current: () => started === generation });
    if (started !== generation) return;
    if (!prepared) {
      choose.focus();
      return report("");
    }
    const next = URL.createObjectURL(prepared.file);
    if (url) URL.revokeObjectURL(url);
    url = next;
    const cards = preview.childElementCount ? preview : document.querySelector("#cards").content.cloneNode(true);
    for (const image of cards.querySelectorAll("img")) image.src = url;
    if (cards !== preview) {
      preview.append(cards);
      showAppearance();
    }
    checkPicture(prepared.file);
    choose.textContent = choose.dataset.replace;
    report(prepared.before ? imageWords.converted : "");
  } catch (error) {
    if (started === generation) report("", error instanceof SourceImageError ? error.message : imageWords.damaged);
  }
}

choose.disabled = false;
choose.addEventListener("click", () => picture.click());
picture.addEventListener("change", () => {
  void select(picture.files);
  picture.value = "";
});
picture.addEventListener("cancel", () => {
  generation++;
  report("已取消選擇圖檔。");
  choose.focus();
});
addEventListener("dragover", event => {
  event.preventDefault();
  document.body.toggleAttribute("data-drag", event.dataTransfer.types.includes("Files"));
});
addEventListener("dragleave", event => {
  if (!event.relatedTarget) document.body.removeAttribute("data-drag");
});
addEventListener("drop", event => {
  event.preventDefault();
  document.body.removeAttribute("data-drag");
  if (document.querySelector(".picture-crop[open]")) return;
  if (event.dataTransfer.files.length) void select(event.dataTransfer.files);
});

addEventListener("pagehide", () => {
  generation++;
  stopCheck();
  choices = undefined;
  keepAppearance = false;
  preview.replaceChildren();
  if (url) URL.revokeObjectURL(url);
  url = undefined;
  picture.value = "";
  choose.textContent = originalLabel;
  report("");
});
`;
