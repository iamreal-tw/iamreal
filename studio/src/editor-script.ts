// Served as /editor.js by the Worker and loaded only by the editable work page.
// This source is bundled as text, so it runs in the browser only.
export const EDITOR_SCRIPT = String.raw`
"use strict";
{
  const editor = document.querySelector("#work-editor");
  const fields = editor.querySelector(".editor-fields");
  const shades = editor.querySelector("[name=shade]").closest("fieldset");
  const revision = editor.elements.namedItem("revision");
  const series = document.querySelector("#work-series");
  const status = document.querySelector("#work-save-status");
  const retry = document.querySelector("#work-save-retry");
  const contrast = document.querySelector("#work-contrast");
  const checking = document.querySelector("#work-checking");
  const submit = document.querySelector("#work-submit");
  const cards = document.querySelectorAll(".live-card .proof-card");
  const frames = {
    short: document.querySelector(".preview-short .contrast-frames"),
    long: document.querySelector(".preview-long .contrast-frames"),
  };
  const selectedWork = document.querySelector(".works [aria-current=page]");
  const request = window.fetch.bind(window);
  const value = (name) => editor.elements.namedItem(name).value;
  const appearanceOf = (ink, shade) => ink + ":" + (ink === "dark" ? "none" : shade);
  const appearance = () => appearanceOf(value("ink"), value("shade"));
  let savedAppearance = appearanceOf(editor.dataset.ink, editor.dataset.shade);
  let edit = 0;
  let savedEdit = 0;
  let saving = false;
  let timer;

  function draw() {
    const white = value("ink") === "light";
    const shade = white ? value("shade") : "none";
    shades.disabled = !white;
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

  async function save() {
    if (saving || savedEdit === edit) return;
    saving = true;
    retry.hidden = true;
    const sentEdit = edit;
    const sentAppearance = appearance();
    const form = new URLSearchParams(new FormData(editor));
    form.set("shade", value("shade"));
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
        status.textContent = result.message;
        showCheck(true);
        return;
      }

      revision.value = result.revision;
      savedEdit = sentEdit;
      savedAppearance = sentAppearance;
      document.querySelector("h1").textContent = result.name;
      document.title = result.name + document.title.slice(document.title.lastIndexOf("｜"));
      selectedWork.querySelector("span").textContent = result.name;
      selectedWork.closest("li").querySelector(".work-state").textContent = result.state;
      const detailsOpen = contrast.querySelector("details")?.open;
      contrast.innerHTML = result.contrast;
      const details = contrast.querySelector("details");
      if (details && detailsOpen) details.open = true;
      for (const [which, frame] of Object.entries(frames)) frame.innerHTML = result.frames[which];
      submit.innerHTML = result.submit;
      // A pause while typing may save a partial name. Keep the active input
      // and its caret so the designer can finish the name.
      if (!series.contains(document.activeElement)
          && form.get("series") === "new" && value("series") === "new"
          && form.get("series_name") === value("series_name")) {
        series.innerHTML = result.series;
      }
      draw();
      if (edit === savedEdit) {
        submit.inert = false;
        status.textContent = status.dataset.saved;
        removeEventListener("beforeunload", warnOfChanges);
      }
    } catch {
      status.textContent = status.dataset.failed;
      showCheck(true);
      retry.hidden = false;
    } finally {
      saving = false;
      if (edit !== sentEdit) {
        retry.hidden = true;
        submit.inert = true;
        status.textContent = status.dataset.pending;
        showCheck();
        schedule();
      }
    }
  }

  fields.disabled = false;
  draw();
  editor.addEventListener("input", () => {
    edit++;
    draw();
    submit.inert = true;
    retry.hidden = true;
    status.textContent = status.dataset.pending;
    addEventListener("beforeunload", warnOfChanges);
    schedule();
  });
  editor.addEventListener("submit", (event) => {
    event.preventDefault();
    void save();
  });
  retry.addEventListener("click", () => {
    showCheck();
    status.textContent = status.dataset.pending;
    void save();
  });
}
`;
