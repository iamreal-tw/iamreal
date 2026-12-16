// The copy buttons' script of the visitors' pages, loaded by /faq, /developers, /verify,
// /hang/<short ID>, /threads/@<account>/settings, /privacy and /terms. A
// button
//
//   <button data-copy="ID" data-copied="已複製" hidden>…</button>
//   <button data-copy-text="TEXT" data-copied="已複製" hidden>…</button>
//
// copies the text of the element ID, or TEXT, and then reads data-copied.
// The button is hidden in the page and shown here, so that a page whose
// script does not run has no button that does nothing; what to copy is on
// the page either way, and can be selected. No library, nothing sent
// anywhere.
"use strict";

for (const button of document.querySelectorAll("button[data-copy], button[data-copy-text]")) {
  const source = button.dataset.copy === undefined ? null : document.getElementById(button.dataset.copy);
  const text = button.dataset.copyText ?? (source === null ? null : source.textContent);
  if (text === null || !navigator.clipboard) continue;
  button.hidden = false;
  button.addEventListener("click", () => {
    navigator.clipboard.writeText(text).then(
      () => {
        button.textContent = button.dataset.copied;
      },
      () => {},
    );
  });
}

const settings = document.querySelector("[data-owner-settings]");
if (settings !== null) {
  const choices = settings.querySelector("[data-owner-choices]");
  const proofs = settings.querySelector("[data-owner-proofs]");
  const result = settings.querySelector("[data-owner-result]");
  const fallback = settings.querySelector("[data-owner-fallback]");
  const deny = settings.querySelector("[data-owner-deny]").textContent;
  const clear = settings.querySelector("[data-owner-clear]")?.textContent;
  const link = settings.querySelector("[data-owner-link]");
  const linkError = settings.querySelector("#owner-link-error");
  const message = settings.querySelector("[data-owner-message]");
  const button = settings.querySelector("[data-owner-copy]");
  const status = settings.querySelector("[data-owner-status]");
  const clipboard = navigator.clipboard;
  let revision = 0;

  // Accept the site's proof link (including a share version) or the short ID.
  // Rebuild the address here. Do not request it or copy any other text from it.
  function fromLink() {
    const value = link.value.trim();
    const { prefix, message: template } = link.dataset;
    const id = value.startsWith(prefix) ? value.slice(prefix.length).split(/[?#]/, 1)[0].replace(/\/$/, "") : value;
    if (!/^[0-9a-z]{10}$/i.test(id)) return;
    const canonical = id.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1");
    if (canonical.includes("U")) return;
    return template.replace("（連結）", prefix + canonical);
  }

  function showMessage(event) {
    const scope = choices.querySelector('input[name="scope"]:checked')?.value;
    let selected = proofs.querySelector('input[name="proof"]:checked');
    proofs.hidden = scope !== "only";
    if (event?.target === link && selected) {
      selected.checked = false;
      selected = null;
    }
    if (selected && event?.target === selected) link.value = "";
    let text;
    if (scope === "none") text = deny;
    if (scope === "clear") text = clear;
    if (scope === "only") text = link.value ? fromLink() : selected?.dataset.message;
    linkError.hidden = scope !== "only" || !link.value || !!text;
    link.setAttribute("aria-invalid", String(!linkError.hidden));
    message.textContent = text ?? "";
    result.hidden = !text;
    status.textContent = "";
    revision++;
  }

  choices.addEventListener("input", showMessage);
  choices.addEventListener("change", showMessage);
  window.addEventListener("pageshow", showMessage);
  if (clipboard) {
    button.addEventListener("click", () => {
      const text = message.textContent;
      if (!text) return;
      const copiedRevision = revision;
      status.textContent = "";
      clipboard.writeText(text).then(() => {
        if (copiedRevision === revision) status.textContent = button.dataset.copied;
      }, () => {});
    });
    button.hidden = false;
  }

  fallback.hidden = true;
  message.hidden = false;
  showMessage();
  choices.hidden = false;
}

// On the FAQ every question is a <details>, folded, with the question's id,
// and so is each folded section of /privacy and /terms; its <summary> opens
// and closes it without this script. Opened here: the one the address names
// (/faq#<id>, /privacy#feedback, /terms#display), when the page opens and when the
// part after # changes. A browser scrolls to that <details> but does not
// open it, as it is the target itself and not inside one. Anything else
// the address names (a category, #cat-...) is left as it is. The part
// after # is read from document.URL, which can only be read: :target does
// not match yet when this runs as the page opens, and the test of this
// file keeps out the word for the object that can also send the page to
// another address.
const openNamedQuestion = () => {
  const address = document.URL;
  const hash = address.indexOf("#");
  const named = hash === -1 ? null : document.getElementById(address.slice(hash + 1));
  if (named !== null && named.tagName === "DETAILS") named.open = true;
};
openNamedQuestion();
window.addEventListener("hashchange", openNamedQuestion);
