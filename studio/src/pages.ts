// The studio's pages: their words are design/copy/studio.md's, line for
// line (test/copy.test.ts). Every value a designer typed goes through `html`
// (worker/src/pages/html.ts), which escapes it. Pages allow no inline
// scripts or styles (headers.ts).
import { Html, html } from "../../worker/src/pages/html.ts";
import type { Account, Signup, ThreadsRegistration } from "./account.ts";
import type { StudioSetting } from "./setting.ts";

/** What a form may say above itself (design/copy/studio.md, "錯誤訊息"). */
export const PROBLEMS = {
  email: "請輸入有效的 Email。",
  threads: "請輸入 Threads 帳號名稱，例如 @alice。",
  no_proof: "請先辦一張列著這個 Threads 帳號的島民證明。",
  threads_taken: "這個 Threads 帳號已用於另一個設計師帳號。",
  proof_unavailable: "目前無法確認島民證明，請稍後再試。",
  not_sent: "現在寄不出驗證碼，請稍後再試。",
  limited: "今天寄出的驗證碼已達上限，請明天再試。",
  code: "驗證碼不正確或已經過期，請按「重新寄送驗證碼」。",
  change_unavailable: "目前無法確認更換結果。請再次送出同一個 Threads 帳號。",
  change_stale: "這份表單已過期。請確認要更換的 Threads 帳號後再送出。",
  change_choose_other: "這個 Threads 帳號先前已送出。目前無法確認新的署名是否已記入公開的上架紀錄，請填寫另一個帳號。",
} as const;
export type Problem = keyof typeof PROBLEMS;

const NOTHING = new Html("");
const CONTACT_NOTICE = html`<p id="contact-notice">島民證明可能透過你的 Threads 帳號，與你聯繫作品相關事宜，包括作品管理、創作邀請及授權合作。任何超出原授權範圍的商業利用，皆須另行取得你的同意。</p>`;
const CONTACT_NOTICE_FIELD = html`<input type="hidden" name="contact_notice" value="shown">`;

type TrialOrigin = "login" | "signup" | "waiting" | "guidelines";

export const GUIDELINES_LINK = html`<a href="/guidelines">卡面設計規範</a>`;

/** A whole page: the bar on top, then `body`. The pages of a designer's works (work-pages.ts) are made with it too. */
export function page(setting: StudioSetting, title: string, body: Html, {
  indexable = false, workspace = false, editor = false, copyRegistration = false, entry = false, trial = false, trialFrom,
}: { indexable?: boolean; workspace?: boolean; editor?: boolean; copyRegistration?: boolean; entry?: boolean; trial?: boolean; trialFrom?: TrialOrigin } = {}): string {
  return html`<!doctype html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${indexable ? NOTHING : html`<meta name="robots" content="noindex">`}
<title>${title}｜島民證明設計師後台</title>
<link rel="stylesheet" href="/studio.css">
${trial ? html`<link rel="stylesheet" href="/trial.css"><script src="/trial.js" defer></script>` : NOTHING}
${editor ? html`<script src="/editor.js" defer></script>` : NOTHING}
${copyRegistration ? html`<script src="/copy-registration.js" defer></script>` : NOTHING}
</head>
<body${workspace ? html` class="work-page"` : entry ? html` class="entry-page"` : NOTHING}>
<header class="bar"><div class="bar-in"><a href="/">島民證明　設計師後台</a> <span class="host">${setting.host}</span> <nav>${GUIDELINES_LINK}${trialFrom ? html`　<a id="trial-entry" href="/trial#${trialFrom}">試作卡面</a>` : NOTHING}</nav></div></header>
<main${workspace ? html` class="studio-workspace"` : entry ? html` class="studio-entry"` : NOTHING}>
${workspace || entry ? NOTHING : html`<h1>${title}</h1>`}
${body}
</main>
</body>
</html>
`.text;
}

function entryPage(setting: StudioSetting, title: string, introduction: Html, panel: Html, trialFrom?: TrialOrigin, copyRegistration = false): string {
  return page(setting, title, html`<div class="entry-intro">
<h1>${title}</h1>
${introduction}
</div>
<div class="entry-panel">${panel}</div>`, { entry: true, trialFrom, copyRegistration });
}

const problemOf = (problem: Problem | null, entry = false): Html => problem === null ? NOTHING : html`
<p class="problem" role="alert"${entry ? html` id="entry-problem" tabindex="0"` : NOTHING}>${PROBLEMS[problem]}</p>`;

function entryFieldState(invalid: boolean, note?: string): Html {
  const descriptions = [note, invalid ? "entry-problem" : undefined].filter(Boolean).join(" ");
  return html`${invalid ? html` aria-invalid="true"` : NOTHING}${descriptions ? html` aria-describedby="${descriptions}"` : NOTHING}`;
}

/** What the sign-up form holds, to show again when something is wrong with it. */
export interface SignupFields {
  readonly email: string;
  readonly threads: string;
}

const emailField = (typed: string, invalid: boolean, note?: string): Html => html`<label for="email">Email</label>
<input id="email" name="email" type="email" required maxlength="254" autocomplete="email" value="${typed}"${entryFieldState(invalid, note)}>`;

const threadsField = (typed: string, problem: Problem | null): Html => html`<label for="threads">Threads 帳號</label>
<input id="threads" name="threads" type="text" required autocomplete="off" value="${typed}"${entryFieldState(problem === "threads" || problem === "no_proof" || problem === "threads_taken", "threads-note")}>
<p class="note" id="threads-note">請填寫島民證明上列出的 Threads 帳號。作品上架時，這個帳號會公開顯示為署名。</p>`;

/** The sign-up form (`/signup`). */
export function signupPage(setting: StudioSetting, fields: SignupFields = { email: "", threads: "" }, problem: Problem | null = null): string {
  return entryPage(
    setting,
    "註冊設計師帳號",
    html`<ol class="entry-steps">
<li>請準備一個列在有效島民證明上的 Threads 帳號。</li>
<li>收取 Email 驗證碼並登入後，請用這個 Threads 帳號私訊 @iamreal.tw。</li>
<li>等我們核對帳號和代碼後，就能上傳作品。</li>
</ol>`,
    html`${problemOf(problem, true)}
<form method="post" action="/signup">
${CONTACT_NOTICE_FIELD}
${emailField(fields.email, problem === "email", "email-note")}
<p class="note" id="email-note">驗證碼會寄到這個信箱。</p>
${threadsField(fields.threads, problem)}
${CONTACT_NOTICE}
<button type="submit">寄送驗證碼</button>
</form>
<p>已經有帳號？<a href="/login">登入</a></p>
<p class="note">這些資料如何保存、誰看得到，請見<a href="https://${setting.site}/privacy#designers">隱私權說明</a>。</p>`,
    "signup",
  );
}

/** Once after login for an account retained on the test site. */
export function contactNoticePage(setting: StudioSetting): string {
  return page(setting, "設計師後台", html`<div class="account-flow">
${CONTACT_NOTICE}
<p><a href="/">返回後台</a></p>
</div>`);
}

/** The login form (`/login`). */
export function loginPage(setting: StudioSetting, email = "", problem: Problem | null = null): string {
  return entryPage(
    setting,
    "登入設計師後台",
    html`<p>第一次投稿？請先註冊設計師帳號。已有帳號可直接用 Email 登入。</p>
<p><a href="/signup">註冊</a></p>`,
    html`${problemOf(problem, true)}
<form method="post" action="/login">
${emailField(email, problem === "email")}
<button type="submit">寄送驗證碼</button>
</form>`,
    "login",
  );
}

/**
 * The page that takes the code mailed to `email`. Under the form, the button
 * that asks for another code: it sends what the form before this page sent
 * again, the sign-up form's two fields (`signup`) or the login form's
 * email, so nothing is typed twice and nothing of a sign-up is kept for it.
 */
export function codePage(setting: StudioSetting, email: string, signup: Signup | null = null, problem: Problem | null = null, showContactNotice = false): string {
  const carried = signup === null ? NOTHING : html`<input type="hidden" name="threads" value="${signup.threads}">${CONTACT_NOTICE_FIELD}`;
  return entryPage(
    setting,
    "輸入驗證碼",
    html`<p>信已寄到 ${email}。請輸入信裡的六位數驗證碼，驗證碼 10 分鐘內有效。</p>`,
    html`${problemOf(problem, true)}
<form method="post" action="/login/code">
<input type="hidden" name="email" value="${email}">
${carried}
<label for="code">驗證碼</label>
<input id="code" name="code" type="text" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"${entryFieldState(problem === "code")}>
${showContactNotice ? CONTACT_NOTICE : NOTHING}
<button type="submit">登入</button>
</form>
<form method="post" action="${signup === null ? "/login" : "/signup"}" class="again">
<input type="hidden" name="email" value="${email}">
${carried}
<p>沒收到信？<button type="submit" class="link">重新寄送驗證碼</button></p>
</form>`,
  );
}

export function accountSettingsLink(current = false): Html {
  return html`<a href="/account"${current ? html` aria-current="page"` : NOTHING}>帳號設定</a>`;
}

/** Native disclosure works on signed-in pages without a script. */
export function accountMenu(account: Account, current = false): Html {
  return html`<details class="account-menu">
<summary>帳號選單${account.threads === null ? NOTHING : html` <span>@${account.threads}</span>`}</summary>
<div class="account-menu-actions">
${accountSettingsLink(current)}
<form method="post" action="/logout">
<button type="submit" class="quiet">登出</button>
</form>
</div>
</details>`;
}

export const backToAccount = html`<p><a href="/account">返回帳號頁</a></p>`;

export function accountProblem(message?: string): Html {
  return message === undefined ? NOTHING : html`<p id="account-problem" class="problem" role="alert" tabindex="0">${message}</p>`;
}

export function completeThreadsPage(setting: StudioSetting, typed = "", problem: Problem | null = null): string {
  return entryPage(setting, "補填 Threads 帳號", html`<p>請補填島民證明上列出的 Threads 帳號。</p>`, html`
${problemOf(problem, true)}
<form method="post" action="/threads">
${threadsField(typed, problem)}
<button type="submit">儲存帳號</button>
</form>
<div class="entry-actions">
<form method="post" action="/logout">
<button type="submit" class="quiet">登出</button>
</form>
<a href="/account/delete">刪除帳號</a>
</div>
<p class="note">這些資料如何保存、誰看得到，請見<a href="https://${setting.site}/privacy#designers">隱私權說明</a>。</p>`);
}

function threadsMessage(threads: string, code: string, message: string): Html {
  return html`<p>請用 Threads 帳號 @${threads} 把下面這句話私訊給 @iamreal.tw。代碼在 7 天內有效。</p>
<label for="registration-message">私訊內容</label>
<textarea id="registration-message" rows="2" readonly>${message}，代碼：${code}</textarea>
<button id="copy-registration" type="button" hidden data-copied="已複製。" data-failed="無法自動複製，請手動複製。">複製私訊內容</button>
<span id="registration-copy-status" role="status"></span>`;
}

export function registrationPage(setting: StudioSetting, threads: string, registration: ThreadsRegistration): string {
  const { status } = registration;
  const notices = {
    taken: { title: "Threads 帳號已由其他設計師確認", text: `@${threads} 已由另一個設計師帳號確認。` },
    rejected: { title: "註冊未通過", text: "我們已拒絕這筆註冊。" },
    reserved: { title: "等待確認", text: "目前無法確認這個 Threads 帳號，請稍後再查看。" },
    expired: { title: "等待確認", text: "這組代碼已過期。請取得新代碼，再從 Threads 私訊。" },
  };
  const introduction = status === "waiting"
    ? html`<p>我們會核對私訊的傳訊帳號和代碼，避免別人冒用你的署名。確認後，我們會寄信通知你。你就可以開始上傳卡面。</p>`
    : html`<p>${notices[status].text}</p>`;
  return entryPage(setting, status === "waiting" ? "等待確認" : notices[status].title, introduction, html`
${status === "waiting" ? html`
<div class="entry-message">${threadsMessage(threads, registration.code, "我申請成為島民證明設計師")}</div>` : NOTHING}
<div class="entry-actions">
${status === "waiting" || status === "expired" ? html`<form method="post" action="/threads/code">
<button type="submit"${status === "waiting" ? html` class="quiet"` : NOTHING}>取得新代碼</button>
</form>` : NOTHING}
<form method="post" action="/logout">
<button type="submit" class="quiet">登出</button>
</form>
<a href="/account/delete">刪除帳號</a>
</div>
<p class="entry-resources"><a href="/guidelines#template-and-examples">樣板和例圖</a></p>`, "waiting", status === "waiting");
}

export function changeThreadsPage(setting: StudioSetting, account: Account, typed = "", problem: Problem | null = null): string {
  const pending = account.pendingThreads;
  const change = account.threadsChange;
  const revision = html`<input type="hidden" name="revision" value="${account.threadsRevision ?? 0}">`;
  const reason = problem ?? (pending?.confirmed ? "change_unavailable" : null);
  const invalid = reason === "threads" || reason === "no_proof" || reason === "threads_taken";
  return page(setting, "更換 Threads 帳號", html`<div class="account-flow">
<p>目前的 Threads 帳號：@${account.threads ?? ""}</p>
${accountProblem(reason === null ? undefined : PROBLEMS[reason])}
${pending !== undefined && !pending.confirmed && change === undefined ? html`<p>先前更換的結果尚未確認。請用同一個 Threads 帳號取得代碼。</p>` : NOTHING}
${change === undefined ? html`<form method="post" action="/threads/change">
${revision}
<label for="threads">新的 Threads 帳號</label>
<input id="threads" name="threads" type="text" required autocomplete="off" value="${pending === undefined ? typed : `@${pending.threads}`}"${pending === undefined ? NOTHING : html` readonly`}${invalid ? html` aria-invalid="true"` : NOTHING} aria-describedby="${invalid ? "threads-note account-problem" : "threads-note"}">
<div class="note" id="threads-note">
<p>請填寫有效島民證明上列出的 Threads 帳號。我們會先核對私訊的傳訊帳號和代碼。</p>
<p>更換署名時，新帳號會寫入公開的卡面清單。更換完成後，使用同一個設計師編號的卡面都會改用新帳號署名。清單上已公開的 Threads 帳號無法更改或刪除。任何人都能查到同一個設計師編號在清單上列過的帳號。</p>
</div>
<button type="submit">${pending?.confirmed ? "重試更換" : "取得代碼"}</button>
</form>` : html`
<p>新的 Threads 帳號：@${change.threads}</p>
${change.confirmation.status === "waiting"
    ? threadsMessage(change.threads, change.confirmation.code, "我申請更換島民證明設計師的 Threads 帳號")
    : html`<p>${changeNotices[change.confirmation.status]}</p>`}
<p>${pending === undefined
    ? "確認前，你的卡面仍以目前的 Threads 帳號署名。"
    : "公開的上架紀錄裡可能已有你先前更換的署名。取消只會作廢這次的代碼。"}</p>
<form class="account-actions" method="post" action="/threads/change">
${revision}
<input type="hidden" name="threads" value="${change.threads}">
${change.confirmation.status === "waiting" || change.confirmation.status === "expired" ? html`<button type="submit" name="action" value="renew">取得新代碼</button>` : NOTHING}
<button type="submit" name="action" value="cancel" class="quiet">取消這次更換</button>
</form>`}
${backToAccount}
<p class="note">這些資料如何保存、誰看得到，請見<a href="https://${setting.site}/privacy#designers">隱私權說明</a>。</p>
</div>`, { copyRegistration: change?.confirmation.status === "waiting" });
}

export function threadsChangeMailProblemPage(setting: StudioSetting): string {
  return page(setting, "Threads 帳號已更換", html`<div class="account-flow">
${accountProblem("確認通知信沒有寄出。")}
${backToAccount}
</div>`);
}

const changeNotices = {
  expired: "這組代碼已過期。請取得新代碼，再從 Threads 私訊。",
  taken: "這個 Threads 帳號已由另一個設計師帳號確認。",
  reserved: "目前無法確認這個 Threads 帳號，請稍後再查看。",
  rejected: "我們已拒絕這次更換。",
} as const;

/** The page of too many requests (design/copy/studio.md, "請求太多"). */
export function tooManyRequestsPage(setting: StudioSetting): string {
  return page(setting, "請稍後再試", new Html("<p>這個網路送出的請求太多，請過一分鐘再試。</p>"));
}
