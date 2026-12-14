import { ACCOUNT_LINE, ACCOUNT_SIZES } from "../../worker/src/pages/proof-card.ts";
import { threadsFormat } from "../../worker/src/face-list.ts";
import { type Html, html } from "../../worker/src/pages/html.ts";
import type { FaceProof, OfferingNow } from "../../worker/src/studio-listing.ts";
import { COPY_DRAFT } from "./copy-draft-copy.ts";
import { page } from "./pages.ts";
import { minuteOf } from "./review/pages.ts";
import { addressesOf, type StudioSetting } from "./setting.ts";
import type { Work } from "./work.ts";

const proofCount = (proofs: readonly FaceProof[]) => new Set(proofs.map(proof => proof.shortId)).size;

/** A fresh view of the public proofs for a listed work, using the studio's site in this environment. */
function proofUses(site: string, proofs: readonly FaceProof[] | null): Html {
  return html`<section class="proof-uses">
<h2>誰選用了這張卡面</h2>
${proofs === null ? html`<p>暫時無法顯示使用這張卡面的島民證明清單。</p>` : html`<p>${proofCount(proofs)} 張島民證明正在用這張卡面</p>
${proofs.length === 0 ? "" : html`<ul>${proofs.map(({ shortId, username }) => html`<li><a href="${new URL(`p/${shortId}`, site).href}">@${username}</a></li>`)}</ul>`}`}
</section>`;
}

type ListedWork = Work & { listed: NonNullable<Work["listed"]> };

interface Details {
  active: boolean;
  latest?: string;
  proofs?: readonly FaceProof[] | null;
  /** Whether other card holders may choose the face, as the back end said; absent when it did not. */
  offering?: OfferingNow;
  canRestore: boolean;
  canOrganize: boolean;
  selfPublish: boolean;
  canRename: boolean;
  canEditTopics: boolean;
  canCopy: boolean;
  designer?: string;
  owner: string | null;
  query: string;
  returnAddress: string;
  result: Html;
  state: string;
  problem: Html;
  sidebar: Html;
  preview: Html;
  fields: Html;
}

const STOP_EFFECT = "停止提供後，只有目前使用這張卡面的持卡人可以繼續使用。換成其他卡面後，就無法再選回這張卡面。";
const RESUME_EFFECT = "恢復提供後，其他持卡人可以再選用這張卡面。";

/** One change of the offering: the button, then the work, what the change does and a form that makes it. */
function offeringChange(work: ListedWork, { query }: Details, version: number, action: "stop" | "resume", impact: Html): Html {
  const [button, confirm] = action === "stop" ? ["停止提供", "確認停止提供"] : ["恢復提供", "確認恢復提供"];
  const id = `offering-${action}`;
  return html`<button type="button" class="quiet" popovertarget="${id}">${button}</button>
<div popover id="${id}" class="offering-change" role="group" aria-labelledby="${id}-title">
<h2 id="${id}-title">${work.name}</h2>
${impact}
<form method="post" action="/works/${work.id}/offering${query}">
<input type="hidden" name="version" value="${version}">
<button type="button" class="quiet" popovertarget="${id}" popovertargetaction="hide" autofocus>取消</button>
<button type="submit" name="action" value="${action}">${confirm}</button>
</form></div>`;
}

/** Stopping and resuming the offering (ADR-0043, 停止提供): no reason, no new grant, the picture stays. */
function offering(work: ListedWork, details: Details): Html {
  const { offering, proofs } = details;
  if (!offering) return html``;
  const { version, current } = offering;
  if (current.state === "offered") {
    const count = html`<p>${proofs ? html`目前可列出的選用紀錄有 ${proofCount(proofs)} 張島民證明。` : "目前無法查到選用張數。"}</p>`;
    return html`<section id="offering" class="desk-menu">
<p>${STOP_EFFECT}</p>
${offeringChange(work, details, version, "stop", html`${count}
<p>${STOP_EFFECT}</p>`)}
</section>`;
  }
  if (current.by === "maintainer") return html`<section id="offering"><p role="status">我們已停止提供這件作品，你無法自行恢復。</p></section>`;
  return html`<section id="offering" class="desk-menu">
<p role="status">你已停止提供這件作品，其他持卡人不能再選用。</p>
${offeringChange(work, details, version, "resume", html`<p>${RESUME_EFFECT}</p>`)}
</section>`;
}

function publicLinks(setting: StudioSetting, work: ListedWork, details: Details): Html {
  const addresses = addressesOf(setting, work.listed);
  const date = minuteOf(details.latest ? Date.parse(details.latest) : work.listed.at).slice(0, 10);
  return html`<p class="note">這件作品已經在 ${date} 上架。</p>
<h2>可以分享的連結：</h2>
<ul class="links">
<li><a href="${addresses.site}">島民證明的網站</a></li>
<li><a href="${addresses.picture}">這張卡面的圖檔</a></li>
<li id="face-page"><a href="${addresses.facePage}">這張卡面的頁面</a></li>
</ul>
${proofUses(addresses.site, details.proofs ?? null)}
<p class="note">只計入目前選用這張卡面且帳號仍公開顯示的島民證明。</p>
${details.canCopy ? html`<form id="copy-work" method="post" action="/works/${work.id}/copy${details.query}">
<p class="note" id="copy-work-note">${COPY_DRAFT.allowance} ${COPY_DRAFT.freshGrant} ${COPY_DRAFT.code} ${COPY_DRAFT.original}</p>
<input type="hidden" name="operation" value="${crypto.randomUUID()}">
<button type="submit" id="copy-work-button" class="quiet" aria-describedby="copy-work-note">${COPY_DRAFT.action}</button>
</form>` : ""}
${offering(work, details)}
`;
}

/** The private detail of one work. Public links and uses require a current listing. */
export function listedWorkPage(setting: StudioSetting, work: ListedWork, details: Details): string {
  const { owner, designer, active, latest } = details;
  return page(setting, work.name, html`<header class="work-toolbar listed-toolbar">
<div class="work-identity">
<a href="${details.returnAddress}#work-${work.id}">回到設計師後台</a>
<h1>${work.name}</h1>
</div>
${active ? html`<div class="listed-share desktop-only">
<span id="copy-result" role="status"></span>
<input type="text" readonly hidden aria-label="這張卡面的頁面" id="face-url">
<button id="copy-face" type="button" hidden data-copied="已複製。" data-failed="無法自動複製，請手動複製。">複製卡面頁連結</button>
</div>` : ""}
</header>
<div class="workspace listed-work">
<aside class="work-list">${details.sidebar}</aside>
<div class="work-preview desktop-only">
<div class="listed-card">${details.preview}</div>
<div class="listed-details">
${details.problem}
<section>
${details.result}
${latest ? html`<p>最近一次上架：<time datetime="${latest}">${minuteOf(Date.parse(latest))}</time></p>` : ""}
${owner ? html`<dl><dt>設計師</dt><dd>${active && designer ? html`<a href="${new URL(`designers/${designer}`, `https://${setting.site}/`).href}">@${owner}</a>` : `@${owner}`}</dd></dl>` : ""}
${details.fields}
${details.canRename ? html`<p><a id="rename" href="/works/${work.id}/rename${details.query}">修改作品名稱</a></p>` : ""}
${details.canOrganize ? html`<p><a id="series" href="/works/${work.id}/series${details.query}">整理系列</a></p>` : ""}
${details.canEditTopics ? html`<p><a id="topics" href="/works/${work.id}/topics${details.query}">調整題材</a></p>
<p class="note">這裡只列出這件作品已選用且目前仍開放投稿的題材。</p>` : html`<p class="note">${details.selfPublish ? "這裡顯示的是作品首次上架時的分類。" : "這裡顯示的是作品首次上架時的系列和分類。"}</p>`}
</section>
${active ? publicLinks(setting, work, details) : html`<p class="note">${details.state}</p>
${details.canRestore ? html`<p><a id="relist" href="/works/${work.id}/relist${details.query}">重新上架</a></p>` : ""}`}
</div>
</div>
</div>`, { workspace: true, editor: true });
}

// Part of /editor.js. The listed view has neither an editor form nor autosave.
export function listedWorkScript(widths: Record<string, number>, sizesByLength: Record<number, readonly string[]>): string {
  return String.raw`
if (document.querySelector(".listed-work")) {
  const copy = document.querySelector("#copy-face");
  if (copy) {
    const result = document.querySelector("#copy-result");
    const field = document.querySelector("#face-url");
    const url = document.querySelector("#face-page a").href;
    copy.hidden = false;
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(url);
        field.hidden = true;
        result.textContent = copy.dataset.copied;
      } catch {
        result.textContent = copy.dataset.failed;
        field.hidden = false;
        field.value = url;
        field.select();
      }
    });
  }

  const contexts = document.querySelector("#preview-contexts");
  const card = document.querySelector("#preview-card-context");
  const small = document.querySelector('[data-preview-part="small"]');
  const zoom = document.querySelector("#preview-zoom");
  contexts.hidden = false;
  document.querySelector("#preview-zoom-choice").hidden = false;
  contexts.addEventListener("input", ({ target }) => {
    card.hidden = target.value === "small";
    small.hidden = !card.hidden;
    card.dataset.previewPart = target.value;
    zoom.checked = false;
    document.querySelector("#preview-zoom-choice").hidden = target.value !== "standard";
  });

  const choices = document.querySelector("#preview-account-choice");
  const input = document.querySelector("#preview-account");
  const error = document.querySelector("#preview-account-error");
  const short = choices.querySelector('[value="short"]').dataset.account;
  const heading = document.querySelector(".preview-short h2.sr");
  const original = heading.textContent;
  const widths = ${JSON.stringify(widths)};
  const sizes = ${JSON.stringify(ACCOUNT_SIZES)};
  const options = ${JSON.stringify(sizesByLength)};
  let account = choices.querySelector("input:checked").dataset.account;
  document.querySelector("#preview-custom-choice").hidden = false;
  choices.addEventListener("input", () => {
    const choice = choices.querySelector("input:checked");
    const custom = choice.value === "custom";
    document.querySelector("#preview-custom-field").hidden = !custom;
    if (custom) {
      const length = [...input.value].length;
      document.querySelector("#preview-account-count").textContent = length + " / ${threadsFormat.max}";
      const issue = length < ${threadsFormat.min} ? error.dataset.empty
        : length > ${threadsFormat.max} ? error.dataset.long
        : input.validity.patternMismatch ? error.dataset.format : "";
      error.textContent = issue;
      input.setAttribute("aria-invalid", String(!!issue));
      if (!issue) account = input.value;
    } else {
      account = choice.dataset.account;
    }
    const handle = "@" + (custom ? account : short);
    const width = [...handle].reduce((sum, ch) => sum + widths[ch], 0);
    const allowed = options[handle.length - 1];
    const size = allowed.find(name => width * sizes[name] <= ${ACCOUNT_LINE}) ?? allowed.at(-1);
    for (const label of document.querySelectorAll(".preview-short .card-account")) {
      label.textContent = handle;
      label.className = "card-account " + size;
    }
    heading.textContent = original.replace("@" + short, handle);
  });
}
`;
}

export const LISTED_CSS = `
.workspace.listed-work { grid-template-columns: clamp(180px, 16vw, 240px) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
.listed-work .work-list { grid-column: 1; max-height: none; border-bottom: 0; border-inline-end: 1px solid var(--line); }
.listed-toolbar h1 { font-size: 24px; }
.listed-toolbar .work-identity > a { font-size: 13px; }
.listed-share { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
.listed-share [hidden] { display: none; }
.listed-share input { width: min(340px, 100%); }
.listed-share #copy-face { background: var(--you); color: var(--bg); border-color: var(--you); }
.listed-share #copy-face:hover { background: var(--you-hover); }
.listed-work .work-preview {
  display: grid;
  grid-column: 2 / -1;
  grid-template-columns: minmax(0, 1fr) clamp(300px, 26vw, 400px);
  padding: 0;
}
.listed-work .listed-card, .listed-details { min-width: 0; overflow: auto; padding: 20px; }
.listed-details { background: var(--bg); border-inline-start: 1px solid var(--line); }
.listed-details .offering-change { width: min(520px, 90vw); max-height: 90dvh; overflow-wrap: anywhere; }
.listed-details .offering-change h2 { margin-top: 0; }
.listed-details .offering-change button[type="submit"] { background: var(--you); color: var(--bg); border-color: var(--you); }
.listed-details .offering-change button[type="submit"]:hover { background: var(--you-hover); }
.listed-details dl { display: grid; border: 0; align-items: baseline; grid-template-columns: 4em 1fr; gap: 8px; margin: 0 0 8px; }
.listed-details dt { margin: 0; color: var(--mute); }
.listed-details dd { margin: 0; padding: 0; border: 0; overflow-wrap: anywhere; }
.listed-details section, .listed-details form { padding-top: 16px; border-top: 1px solid var(--line); }
.listed-details section:first-of-type { padding-top: 0; border-top: 0; }
.listed-details ul { display: flex; flex-wrap: wrap; gap: 8px 16px; padding: 0; margin: 0 0 16px; list-style: none; }
.listed-details .proof-uses ul { max-height: 25dvh; overflow: auto; padding: 4px; overflow-wrap: anywhere; }
.work-preview .listed-card > :is(.previews, .note) { max-width: 900px; margin-inline: auto; }
.listed-card .contrast-frames { display: none; }
`;
