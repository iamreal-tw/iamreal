// The signed-in designer's account settings. See design/copy/studio.md.
import { Html, html } from "../../worker/src/pages/html.ts";
import { hasConfirmedThreads, type Account } from "./account.ts";
import { PROBLEMS, accountMenu, accountProblem, backToAccount, page } from "./pages.ts";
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
type AccountProblem = keyof typeof ACCOUNT_PROBLEMS;

const NOTHING = new Html("");
const problemOf = (problem?: AccountProblem): Html => accountProblem(problem === undefined ? undefined : ACCOUNT_PROBLEMS[problem]);

const invalidField = html` aria-invalid="true" aria-describedby="account-problem"`;

export function accountSettingsPage(setting: StudioSetting, account: Account, problem?: AccountProblem): string {
  return page(setting, "帳號設定", html`<div class="account-flow account-overview">
${accountMenu(account, true)}
${problemOf(problem)}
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
</div>`);
}

export function emailChangePage(setting: StudioSetting, typed = "", problem?: AccountProblem): string {
  return page(setting, "更換登入的 Email", html`<div class="account-flow">
${problemOf(problem)}
<form method="post" action="/account/email">
<label for="email">新的 Email</label>
<input id="email" name="email" type="email" required autocomplete="email" value="${typed}"${problem === "email" || problem === "email_taken" ? invalidField : html` aria-describedby="email-note"`}>
<p class="note" id="email-note">如果新的 Email 可以使用，後台會寄出驗證碼。更換完成後，後台會寄通知到原本的 Email。</p>
<button type="submit">寄送驗證碼</button>
</form>
${backToAccount}
</div>`);
}

export function emailChangeCodePage(setting: StudioSetting, email: string, problem?: AccountProblem): string {
  return page(setting, "輸入驗證碼", html`<div class="account-flow">
${problemOf(problem)}
<p>如果這個 Email 可以使用，你會在 ${email} 收到驗證碼。</p>
<form method="post" action="/account/email/code">
<input type="hidden" name="email" value="${email}">
<label for="code">驗證碼</label>
<input id="code" name="code" type="text" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"${problem === "code" ? invalidField : NOTHING}>
<button type="submit">更換 Email</button>
</form>
<form method="post" action="/account/email">
<input type="hidden" name="email" value="${email}">
<p>沒收到信？<button type="submit" class="link">重新寄送驗證碼</button></p>
</form>
${backToAccount}
</div>`);
}

/** `listed`: the names of the account's listed works, which stop being offered with it (#1691). */
export function deleteAccountPage(setting: StudioSetting, account: Account,
  { listed = [], problem }: { listed?: readonly string[]; problem?: AccountProblem } = {}): string {
  const confirmed = hasConfirmedThreads(account);
  return page(setting, "刪除帳號", html`<div class="account-flow">
${problemOf(problem)}
<p>刪除帳號後，你無法再登入設計師後台。你不能用同一個 Email 重新註冊。草稿會一併刪除，你無法自行復原。</p>
<p>你上架的卡面都會停止提供，其他持卡人不能再選用。已下架或被禁止使用的卡面維持原狀，其他卡面在已經選用的島民證明上照常顯示。公開的上架紀錄會保留設計師編號、歷次署名和上架、下架時間。即使另開帳號，你也無法再管理這些作品。</p>
${listed.length === 0 ? NOTHING : html`<p>會停止提供的作品：</p>
<ul>${listed.map(name => html`<li>${name}</li>`)}</ul>`}
<form method="post" action="/account/delete">
<label class="check"><input type="checkbox" name="confirm" value="yes" required${problem === "confirm" ? invalidField : NOTHING}> 確定刪除帳號</label>
<button type="submit">刪除帳號</button>
</form>
${confirmed ? backToAccount : html`<p><a href="/">返回後台</a></p>`}
</div>`);
}
