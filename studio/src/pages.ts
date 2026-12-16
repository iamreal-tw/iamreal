// The studio's pages: their words are design/copy/studio.md's, line for
// line (test/copy.test.ts). Every value a designer typed goes through `html`
// (worker/src/pages/html.ts), which escapes it, or through React. The
// forms of signing up, logging in and the account are the shared components'
// (account-forms.tsx), written on the server. Pages allow no inline scripts
// or styles (headers.ts).
import { createElement } from "react";
import { Html, html } from "../../worker/src/pages/html.ts";
import { LOGO } from "../../worker/src/pages/logo.ts";
import type { Account, Signup, ThreadsRegistration } from "./account.ts";
import { BackToAccount, CONTACT_NOTICE, ChangeThreadsBody, CodePanel, CompleteThreadsPanel, LoginPanel, RegistrationPanel, SignupPanel, accountProblem as problemPiece, piece } from "./account-forms.tsx";
import { GUIDELINES_CONTENT, GUIDELINES_TITLE } from "./guidelines.ts";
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

type TrialOrigin = "login" | "signup" | "waiting" | "guidelines";

export const GUIDELINES_LINK = html`<a href="/guidelines">卡面設計規範</a>`;

export const WORK_GUIDELINES_DRAWER = html`<template id="work-guidelines-template">
<dialog id="work-guidelines-drawer" aria-labelledby="work-guidelines-title">
  <header>
    <h2 id="work-guidelines-title">${GUIDELINES_TITLE}</h2>
    <form method="dialog"><button class="quiet" autofocus>關閉</button></form>
  </header>
  <div class="work-guidelines-reading">${GUIDELINES_CONTENT}</div>
</dialog>
</template>`;

/** The words of the bar's link to the studio's first page (design/copy/studio.md, "每一頁"). */
const HOME_WORDS = "島民證明　設計師後台";

export const HOME_LINK = html`<a class="home" href="/">${LOGO}${HOME_WORDS}</a>`;

/**
 * The pages of a work hide the bar (style.ts, .work-page): their toolbar
 * starts with the main site's mark alone (worker/src/pages/logo.ts), named by
 * the bar's words. In the editor it waits for a pending save, as the link back
 * does (editor-script.ts).
 */
export const HOME_MARK = html`<a class="home-mark" href="/" aria-label="${HOME_WORDS}" data-leave>${LOGO}</a>`;

const deskGuidelines = (title: string, body: Html) => html`<div class="desk-guidelines">
<h1 id="trial-entry" tabindex="-1">${title}</h1>
${body}
</div>`;

/** A whole page: the bar or the desk navigation, then `body`. The pages of a designer's works (work-pages.ts) are made with it too. */
export function page(setting: StudioSetting, title: string, body: Html, {
  desk, reading = false, indexable = false, workspace = false, editor = false, copyRegistration = false, entry = false, trial = false, trialFrom,
}: { desk?: Html; reading?: boolean; indexable?: boolean; workspace?: boolean; editor?: boolean; copyRegistration?: boolean; entry?: boolean; trial?: boolean; trialFrom?: TrialOrigin } = {}): string {
  const content = reading ? deskGuidelines(title, body)
    : desk ? html`<div class="desk-content">
<h1 tabindex="-1">${title}</h1>
${body}
</div>
<template id="desk-guidelines">${deskGuidelines(GUIDELINES_TITLE, GUIDELINES_CONTENT)}</template>`
      : html`${workspace || entry ? NOTHING : html`<h1>${title}</h1>`}
${body}`;
  return html`<!doctype html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${indexable ? NOTHING : html`<meta name="robots" content="noindex">`}
<title>${title}｜島民證明設計師後台</title>
<link rel="stylesheet" href="/studio.css">
${trial ? html`<link rel="stylesheet" href="/trial.css"><script src="/trial.js" defer></script>` : NOTHING}
${desk ? html`<script src="/desk.js" defer></script>` : NOTHING}
${editor ? html`<script src="/editor.js" defer></script>` : NOTHING}
${copyRegistration ? html`<script src="/copy-registration.js" defer></script>` : NOTHING}
</head>
<body${workspace ? html` class="work-page"` : entry ? html` class="entry-page"` : NOTHING}>
${desk ? NOTHING : html`<header class="bar"><div class="bar-in">${HOME_LINK} <span class="host">${setting.host}</span> <nav>${GUIDELINES_LINK}${trialFrom ? html`　<a id="trial-entry" href="/trial#${trialFrom}">試作卡面</a>` : NOTHING}</nav></div></header>`}
<main${desk ? html` class="desk"` : workspace ? html` class="studio-workspace"` : entry ? html` class="studio-entry"` : NOTHING}>
${desk ?? NOTHING}
${content}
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

/** What the sign-up form holds, to show again when something is wrong with it. */
export interface SignupFields {
  readonly email: string;
  readonly threads: string;
}

/** What is wrong with a form, as its panel takes it. */
const wrong = (problem: Problem | null) => problem === null ? null : { key: problem, text: PROBLEMS[problem] };

/** The sign-up form (`/signup`). */
export async function signupPage(setting: StudioSetting, fields: SignupFields = { email: "", threads: "" }, problem: Problem | null = null): Promise<string> {
  return entryPage(
    setting,
    "註冊設計師帳號",
    html`<ol class="entry-steps">
<li>請準備一個列在有效島民證明上的 Threads 帳號。</li>
<li>收取 Email 驗證碼並登入後，請用這個 Threads 帳號私訊 @iamreal.tw。</li>
<li>等我們核對帳號和代碼後，就能上傳作品。</li>
</ol>`,
    await piece(createElement(SignupPanel, { site: setting.site, email: fields.email, threads: fields.threads, problem: wrong(problem) })),
    "signup",
  );
}

/** Once after login for an account retained on the test site. */
export function contactNoticePage(setting: StudioSetting): string {
  return page(setting, "設計師後台", html`<div class="account-flow">
<p id="contact-notice">${CONTACT_NOTICE}</p>
<p><a href="/">返回後台</a></p>
</div>`);
}

/** The login form (`/login`). */
export async function loginPage(setting: StudioSetting, email = "", problem: Problem | null = null): Promise<string> {
  return entryPage(
    setting,
    "登入設計師後台",
    html`<p>第一次投稿？請先註冊設計師帳號。已有帳號可直接用 Email 登入。</p>
<p><a href="/signup">註冊</a></p>`,
    await piece(createElement(LoginPanel, { email, problem: wrong(problem) })),
    "login",
  );
}

/**
 * The page that takes the code mailed to `email`. Under the form, the button
 * that asks for another code: it sends what the form before this page sent
 * again, the sign-up form's two fields (`signup`) or the login form's
 * email, so nothing is typed twice and nothing of a sign-up is kept for it.
 */
export async function codePage(setting: StudioSetting, email: string, signup: Signup | null = null, problem: Problem | null = null, showContactNotice = false): Promise<string> {
  return entryPage(
    setting,
    "輸入驗證碼",
    html`<p>信已寄到 ${email}。請輸入信裡的六位數驗證碼，驗證碼 10 分鐘內有效。</p>`,
    await piece(createElement(CodePanel, { email, threads: signup?.threads ?? null, problem: wrong(problem), showContactNotice })),
  );
}

/** What is wrong, above an account page's form: the shared components' alert. */
export const accountProblem = (message?: string): Promise<Html> => problemPiece(message);

export async function completeThreadsPage(setting: StudioSetting, typed = "", problem: Problem | null = null): Promise<string> {
  return entryPage(setting, "補填 Threads 帳號", html`<p>請補填島民證明上列出的 Threads 帳號。</p>`,
    await piece(createElement(CompleteThreadsPanel, { site: setting.site, threads: typed, problem: wrong(problem) })));
}

export async function registrationPage(setting: StudioSetting, threads: string, registration: ThreadsRegistration): Promise<string> {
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
  return entryPage(setting, status === "waiting" ? "等待確認" : notices[status].title, introduction,
    await piece(createElement(RegistrationPanel, { threads, code: registration.status === "waiting" ? registration.code : "", status })), "waiting", status === "waiting");
}

export async function changeThreadsPage(setting: StudioSetting, account: Account, typed = "", problem: Problem | null = null): Promise<string> {
  const pending = account.pendingThreads;
  const change = account.threadsChange;
  const reason = problem ?? (pending?.confirmed ? "change_unavailable" : null);
  return page(setting, "更換 Threads 帳號", await piece(createElement(ChangeThreadsBody, {
    site: setting.site,
    current: account.threads ?? "",
    revision: account.threadsRevision ?? 0,
    typed,
    pending: pending === undefined ? undefined : { threads: pending.threads, confirmed: pending.confirmed === true },
    change: change === undefined ? undefined : {
      threads: change.threads,
      status: change.confirmation.status,
      code: change.confirmation.status === "waiting" ? change.confirmation.code : "",
    },
    notice: change === undefined || change.confirmation.status === "waiting" ? undefined : changeNotices[change.confirmation.status],
    problem: wrong(reason),
  })), { copyRegistration: change?.confirmation.status === "waiting" });
}

export async function threadsChangeMailProblemPage(setting: StudioSetting): Promise<string> {
  return page(setting, "Threads 帳號已更換", html`<div class="account-flow">
${await accountProblem("確認通知信沒有寄出。")}
${await piece(createElement(BackToAccount))}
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
