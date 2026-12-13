// Built into Studio alone. Keep the server-rendered rows and the ordinary
// form responses as the source of truth, including after a lost reply.
export const DECISION_COPY = {
  register: "首次確認 Threads 帳號",
  change: "確認更換 Threads 帳號",
  reject: "確定要拒絕這筆申請嗎？",
  disable: "確定要停用這個設計師帳號嗎？",
  busy: "處理中…",
  unknown: "無法確認處理結果，請先重新查詢。",
  retry: "重新查詢",
  unread: "目前無法讀取清單，請重新查詢。",
  refreshed: "已重新查詢，請核對最新清單。",
  confirmed: "已確認 Threads 帳號。",
  rejected: "已拒絕申請，這組代碼已失效。",
  disabled: "已停用設計師帳號。",
  previous: "上次核對的內容",
  close: "關閉",
};

export const REVIEW_SCRIPT = String.raw`
"use strict";
const copy = ${JSON.stringify(DECISION_COPY)};
const request = window.fetch.bind(window);
const dialog = document.querySelector("#decision");
const form = dialog.querySelector("form");
const submit = form.querySelector("[type=submit]");
const cancel = form.querySelector("[type=button]");
const statusLine = dialog.querySelector("[role=status]");
let selected;
let busy = false;

document.addEventListener("click", event => {
  const button = event.target.closest("[data-decision]");
  if (!button || busy || dialog.open) return;
  selected = button;
  form.reset();
  statusLine.textContent = "";
  dialog.querySelector("#decision-title").textContent = copy[button.dataset.decision];
  dialog.querySelector(".facts").replaceWith(button.closest("li").querySelector(".facts").cloneNode(true));
  submit.textContent = button.textContent;
  dialog.showModal();
});
cancel.onclick = () => dialog.close();
dialog.oncancel = event => { if (busy) event.preventDefault(); };
dialog.onclose = () => {
  if (dialog.open) return;
  selected = null;
  dialog.querySelector(".facts").replaceChildren();
};

function message(text) {
  const line = document.createElement("p");
  line.className = "decision-result";
  line.role = "status";
  line.tabIndex = -1;
  line.textContent = text;
  return line;
}

// A new list may contain a different request for the same name. Keep the
// earlier code and time visibly separate from actionable rows until dismissed.
function previous(row, result) {
  const title = document.createElement("strong");
  title.textContent = copy.previous;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "quiet";
  close.textContent = copy.close;
  close.onclick = () => {
    const next = row.nextElementSibling?.querySelector("button") || document.querySelector("h1");
    row.remove();
    next.tabIndex = next.matches("button") ? 0 : -1;
    next.focus();
  };
  row.className = "previous";
  row.replaceChildren(title, row.querySelector(".facts"), result, close);
}

// Confirming one name can retire several requests at once. Place the
// outcome before the next surviving form so Tab reaches that request.
const fieldsOf = form => new URLSearchParams(new FormData(form));
function replaceList(row, fresh, result) {
  const top = row.getBoundingClientRect().top;
  const rows = fresh.querySelector("ul");
  const entries = new Map(Array.from(rows.querySelectorAll("form"), form => [fieldsOf(form).toString(), form.closest("li")]));
  let before = null;
  for (const old of Array.from(row.parentElement.children).reverse()) {
    const oldForm = old.querySelector("form");
    if (oldForm) before = entries.get(fieldsOf(oldForm).toString()) || before;
    if (old.matches(".lookup, .previous")) {
      if (old === row) previous(old, result);
      before = rows.insertBefore(old, before);
    } else if (old === row) {
      const notice = document.createElement("li");
      notice.append(result);
      before = rows.insertBefore(notice, before);
    }
  }
  document.querySelector("#review-list").replaceWith(fresh);
  window.scrollBy(0, result.parentElement.getBoundingClientRect().top - top);
  result.focus({ preventScroll: true });
  result.scrollIntoView({ block: "nearest" });
}

async function readList() {
  const response = await request(location.pathname, { redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error();
  const page = new DOMParser().parseFromString(await response.text(), "text/html");
  const list = page.querySelector("#review-list");
  if (!list) throw new Error();
  return list;
}

// Once sent, a row can only read the current list. Never replay a POST.
function offerLookup(row, outcome, done) {
  const failed = outcome + " " + copy.unread;
  const result = message(done ? failed : outcome);
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "quiet";
  retry.textContent = copy.retry;
  row.className = "lookup";
  row.querySelector("form").replaceWith(result, retry);
  retry.onclick = async () => {
    if (busy) return;
    busy = retry.disabled = true;
    retry.textContent = copy.busy;
    try {
      const fresh = await readList();
      replaceList(row, fresh, message(done ? outcome : copy.refreshed));
    } catch {
      result.textContent = failed;
      result.focus();
    } finally {
      busy = retry.disabled = false;
      retry.textContent = copy.retry;
    }
  };
  result.focus();
}

form.onsubmit = async event => {
  event.preventDefault();
  if (busy || !dialog.open) return;
  busy = submit.disabled = cancel.disabled = true;
  statusLine.textContent = copy.busy;
  const row = selected.closest("li");
  const fields = fieldsOf(selected.form);
  if (form.elements.confirm?.checked) fields.set("confirm", "yes");
  const target = row.querySelector("h2").textContent;
  let outcome = copy.unknown;
  let fresh;
  let done = false;
  try {
    const response = await request(selected.dataset.action || selected.form.action, {
      method: "POST", body: fields, redirect: "error", headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(30000),
    });
    const answer = await response.json();
    if (typeof answer.message !== "string") throw new Error();
    outcome = answer.message;
    done = answer.done === true;
    if (done) {
      outcome = target + "　" + outcome;
      fresh = await readList();
    }
  } catch {
    // Keep a known decision even if reading the updated rows failed.
  } finally {
    busy = submit.disabled = cancel.disabled = false;
    dialog.close();
  }
  if (fresh) replaceList(row, fresh, message(outcome));
  else offerLookup(row, outcome, done);
};
`;

export const REVIEW_CSS = `
.review:has(#review-list) { max-width: 70rem; }
.decisions { list-style: none; padding: 0; margin: 16px 0; border-top: 1px solid var(--line); }
.decisions > li, .decisions .facts { display: grid; gap: 12px; align-items: center; }
.decisions > li { padding: 16px 0; border-bottom: 1px solid var(--line); grid-template-columns: minmax(0, 1fr) auto; }
.decisions .facts { grid-template-columns: 1.2fr 1fr 1.15fr; }
.decisions p, .decisions h2, #decision .facts p, #decision .facts h2 { margin: 0; }
.review .facts strong { font: bold 17px var(--font-mono); letter-spacing: .06em; }
.decisions form, .decision-actions { display: flex; gap: 8px; justify-content: end; }
.decisions .decision-result { grid-column: 1 / -1; border-left: 3px solid var(--you); padding: 8px 12px; }
.decisions .previous { background: var(--soft); padding: 12px; }
.decisions .previous > strong, .decisions .previous .facts { grid-column: 1 / -1; }
.decisions .previous .decision-result, .decisions .lookup .decision-result { grid-column: 1; }
.decisions .decision-result:focus { outline: 2px solid var(--ink); }
#decision { color: var(--ink); width: min(30rem, 94vw); padding: 24px; border: 0; border-radius: var(--radius); }
#decision::backdrop { background: rgb(0 0 0 / 40%); }
#decision > h2 { font-size: var(--tool-size-title); margin: 0; }
#decision > .facts { margin: 16px 0; padding: 12px; background: var(--soft); }
#decision .facts p, #decision form p { margin-top: 8px; }
#decision .check { margin-top: 12px; }
#decision .decision-actions { margin-top: 20px; }
#decision [role=status]:empty { display: none; }
#decision button:disabled, .decisions button:disabled { opacity: .65; cursor: wait; }
@media (width < 1080px) {
  .decisions .facts { grid-template-columns: 1fr; gap: 4px; }
}
@media (width < 760px) {
  .decisions > li { grid-template-columns: minmax(0, 1fr); }
  #decision { padding: 16px; }
}
`;
