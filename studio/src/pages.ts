// The studio's pages: their words are design/copy/studio.md's, line for
// line (test/copy.test.ts). Every value a designer typed goes through `html`
// (worker/src/pages/html.ts), which escapes it. No page has a script or an
// inline style (headers.ts).
import { Html, html } from "../../worker/src/pages/html.ts";
import type { Account, Signup } from "./account.ts";
import type { StudioSetting } from "./setting.ts";

/** The most characters of a name works are signed with. */
export const NAME_MOST = 40;
/** The most characters of the link a designer gives. */
export const LINK_MOST = 200;

/** What a form may say above itself (design/copy/studio.md, "錯誤訊息"). */
export const PROBLEMS = {
  email: "請輸入有效的 Email。",
  name: `請填寫署名，最多 ${NAME_MOST} 個字。`,
  link: `請填寫 Threads 帳號或作品集的連結，最多 ${LINK_MOST} 個字。`,
  not_sent: "現在寄不出驗證碼，請稍後再試。",
  limited: "今天寄出的驗證碼已達上限，請明天再試。",
  code: "驗證碼不正確或已經過期，請按「重新寄送驗證碼」。",
} as const;
export type Problem = keyof typeof PROBLEMS;

const NOTHING = new Html("");

export const GUIDELINES_LINK = html`<a href="/guidelines">卡面設計規範</a>`;

/** A whole page: the bar on top, then `body`. The pages of a designer's works (work-pages.ts) are made with it too. */
export function page(setting: StudioSetting, title: string, body: Html, { indexable = false, mainClass }: { indexable?: boolean; mainClass?: "studio-workspace" } = {}): string {
  return html`<!doctype html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${indexable ? NOTHING : html`<meta name="robots" content="noindex">`}
<title>${title}｜島民證明設計師後台</title>
<link rel="stylesheet" href="/studio.css">
</head>
<body>
<header class="bar"><div class="bar-in"><a href="/">島民證明　設計師後台</a> <span class="host">${setting.host}</span> <nav>${GUIDELINES_LINK}</nav></div></header>
<main${mainClass === undefined ? NOTHING : html` class="${mainClass}"`}>
<h1>${title}</h1>
${body}
</main>
</body>
</html>
`.text;
}

const problemOf = (problem: Problem | null): Html => (problem === null ? NOTHING : html`<p class="problem" role="alert">${PROBLEMS[problem]}</p>`);

/** What the sign-up form holds, to show again when something is wrong with it. */
export interface SignupFields {
  readonly email: string;
  readonly name: string;
  readonly link: string;
}

/** The sign-up form (`/signup`). */
export function signupPage(setting: StudioSetting, fields: SignupFields = { email: "", name: "", link: "" }, problem: Problem | null = null): string {
  return page(
    setting,
    "註冊設計師帳號",
    html`<p>想投稿島民證明卡的卡面，請先在這裡註冊，等我們核准。</p>
${problemOf(problem)}
<form method="post" action="/signup">
<label for="email">Email</label>
<input id="email" name="email" type="email" required maxlength="254" autocomplete="email" value="${fields.email}" aria-describedby="email-note">
<p class="note" id="email-note">驗證碼會寄到這個信箱。</p>
<label for="name">署名</label>
<input id="name" name="name" type="text" required autocomplete="off" value="${fields.name}" aria-describedby="name-note">
<p class="note" id="name-note">作品上架時顯示的名字，最多 ${NAME_MOST} 個字。</p>
<label for="link">Threads 帳號或作品集的連結</label>
<input id="link" name="link" type="text" required autocomplete="off" value="${fields.link}" aria-describedby="link-note">
<p class="note" id="link-note">讓我們知道你是誰、畫過哪些作品，最多 ${LINK_MOST} 個字。</p>
<button type="submit">寄送驗證碼</button>
</form>
<p>已經有帳號？<a href="/login">登入</a></p>
<p class="note">這些資料如何保存、誰看得到，請見<a href="https://${setting.site}/privacy#designers">隱私權說明</a>。</p>`,
  );
}

/** The login form (`/login`). */
export function loginPage(setting: StudioSetting, email = "", problem: Problem | null = null): string {
  return page(
    setting,
    "登入設計師後台",
    html`${problemOf(problem)}
<form method="post" action="/login">
<label for="email">Email</label>
<input id="email" name="email" type="email" required maxlength="254" autocomplete="email" value="${email}">
<button type="submit">寄送驗證碼</button>
</form>
<p>還沒有帳號？<a href="/signup">註冊</a></p>`,
  );
}

/**
 * The page that takes the code mailed to `email`. Under the form, the button
 * that asks for another code: it sends what the form before this page sent
 * again, the sign-up form's three fields (`signup`) or the login form's
 * email, so nothing is typed twice and nothing of a sign-up is kept for it.
 */
export function codePage(setting: StudioSetting, email: string, signup: Signup | null = null, problem: Problem | null = null): string {
  const carried = signup === null ? NOTHING : html`<input type="hidden" name="name" value="${signup.name}">
<input type="hidden" name="link" value="${signup.link}">`;
  return page(
    setting,
    "輸入驗證碼",
    html`<p>信已寄到 ${email}。請輸入信裡的六位數驗證碼，驗證碼 10 分鐘內有效。</p>
${problemOf(problem)}
<form method="post" action="/login/code">
<input type="hidden" name="email" value="${email}">
${carried}
<label for="code">驗證碼</label>
<input id="code" name="code" type="text" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code">
<button type="submit">登入</button>
</form>
<form method="post" action="${signup === null ? "/login" : "/signup"}" class="again">
<input type="hidden" name="email" value="${email}">
${carried}
<p>沒收到信？<button type="submit" class="link">重新寄送驗證碼</button></p>
</form>`,
  );
}

/** An account as it was signed up, and the button that logs out. */
export const accountPart = (account: Account): Html => html`<dl>
<dt>Email</dt>
<dd>${account.email}</dd>
<dt>署名</dt>
<dd>${account.name}</dd>
<dt>Threads 帳號或作品集的連結</dt>
<dd>${account.link}</dd>
</dl>
<form method="post" action="/logout">
<button type="submit" class="quiet">登出</button>
</form>`;

/** The designer's own page (`/`) while the account waits (design/copy/studio.md, "等待核准"). Once it is approved, work-pages.ts has it. */
export function pendingPage(setting: StudioSetting, account: Account): string {
  return page(setting, "等待核准", html`<p>已經收到你的申請。核准之後會寄信給你。</p>
${accountPart(account)}`);
}

/** The page of too many requests (design/copy/studio.md, "請求太多"). */
export function tooManyRequestsPage(setting: StudioSetting): string {
  return page(setting, "請稍後再試", new Html("<p>這個網路送出的請求太多，請過一分鐘再試。</p>"));
}
