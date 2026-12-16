// The signed-in designer's account settings. See design/copy/studio.md. The
// forms are the shared components' (account-forms.tsx), written on the server.
import { createElement } from "react";
import { html } from "../../worker/src/pages/html.ts";
import { hasConfirmedThreads, type Account } from "./account.ts";
import { DeleteAccountBody, EmailChangeBody, EmailCodeBody, piece } from "./account-forms.tsx";
import { deskNavigation } from "./desk.tsx";
import { PROBLEMS, accountProblem, page } from "./pages.ts";
import type { StudioSetting } from "./setting.ts";

export const ACCOUNT_PROBLEMS = {
  email: PROBLEMS.email,
  limited: PROBLEMS.limited,
  code: PROBLEMS.code,
  email_taken: "這個 Email 無法使用，請改用其他 Email。",
  notice_failed: "Email 已更換，但通知信未能寄到原本的 Email。",
  confirm: "請先勾選「確定刪除帳號」。",
  unconfirmed: "帳號沒有刪除，請再試一次。",
} as const;
export type AccountProblem = keyof typeof ACCOUNT_PROBLEMS;

const wrong = (problem?: AccountProblem) => problem === undefined ? undefined : { key: problem, text: ACCOUNT_PROBLEMS[problem] };

export async function accountSettingsPage(setting: StudioSetting, account: Account, problem?: AccountProblem): Promise<string> {
  return page(setting, "帳號設定", html`<div class="account-flow account-overview">
${await accountProblem(problem === undefined ? undefined : ACCOUNT_PROBLEMS[problem])}
<dl class="account-summary">
<div>
<dt>Email</dt>
<dd>${account.email}</dd>
<dd><a href="/account/email">更換登入的 Email</a></dd>
</div>
<div>
<dt>Threads 帳號</dt>
<dd>@${account.threads ?? ""}</dd>
<dd><a href="/threads/change">更換 Threads 帳號</a></dd>
</div>
</dl>
<p class="account-delete-link"><a href="/account/delete">刪除帳號</a></p>
<p><a href="/">返回後台</a></p>
</div>`, { desk: await deskNavigation(setting.host, account, "/account") });
}

export async function emailChangePage(setting: StudioSetting, typed = "", problem?: AccountProblem): Promise<string> {
  return page(setting, "更換登入的 Email", await piece(createElement(EmailChangeBody, { typed, problem: wrong(problem) })));
}

export async function emailChangeCodePage(setting: StudioSetting, email: string, problem?: AccountProblem): Promise<string> {
  return page(setting, "輸入驗證碼", await piece(createElement(EmailCodeBody, { email, problem: wrong(problem) })));
}

/** `listed`: the names of the account's listed works, which stop being offered with it (#1691). */
export async function deleteAccountPage(setting: StudioSetting, account: Account,
  { listed = [], problem }: { listed?: readonly string[]; problem?: AccountProblem } = {}): Promise<string> {
  return page(setting, "刪除帳號", await piece(createElement(DeleteAccountBody, { confirmed: hasConfirmedThreads(account), listed, problem: wrong(problem) })));
}
