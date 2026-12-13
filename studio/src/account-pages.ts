// Measure the studio checks for #1611. Do not merge.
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

export function deleteAccountPage(setting: StudioSetting, account: Account,
  { selfPublish = false, pending = false, problem }: { selfPublish?: boolean; pending?: boolean; problem?: AccountProblem } = {}): string {
  const confirmed = hasConfirmedThreads(account);
  const checkResults = html`即使還查不到結果，你的作品也可能已經上架或下架。刪除帳號前，你可以到<a href="/#works">作品管理</a>開啟作品，查詢上架或下架結果。`;
  return page(setting, "刪除帳號", html`<div class="account-flow">
${problemOf(problem)}
${selfPublish ? html`<p>刪除後，你會登出。設計師後台會刪除你的 Email、Threads 帳號資料、設計師編號、作品和授權紀錄，並保留停用時間和 Email 的雜湊。設計師後台會用這份雜湊拒絕以同一個 Email 再次註冊或登入。</p>
<p>上架中的卡面仍會公開，授權繼續有效。已下架的卡面仍維持下架。公開清單仍會保留設計師編號、歷次署名和上下架紀錄。即使另開帳號，你也無法再管理這些作品。</p>
${confirmed ? html`<p>${checkResults}如需下架，請用電腦開啟上架中的作品，按「下架」，確認影響後再按「確認下架」。</p>` : NOTHING}
<p>刪除帳號後，你仍可來信請我們協助查詢上架或下架結果，或將卡面下架。聯絡信箱列在<a href="https://${setting.site}/privacy">隱私權說明</a>。</p>` : html`<p>刪除後，你會登出。後台會刪除你的 Email、Threads 帳號資料和保存在後台的作品，包括草稿和其他未上架的作品。後台會保留停用時間，並保留 Email 的雜湊以拒絕用同一個 Email 再次註冊或登入。</p>
<p>刪除帳號後，你就無法再管理這些作品。上架中的卡面仍會公開，署名照舊。公開清單會保留既有紀錄。</p>
${confirmed && pending ? html`<p>${checkResults}</p>` : NOTHING}
${confirmed ? html`<p>如需申請下架，請在刪除帳號前，從<a href="/#works">作品清單</a>開啟作品並按「送出下架要求」。</p>` : NOTHING}
<p>刪除後仍可來信請我們協助下架。聯絡信箱列在<a href="https://${setting.site}/privacy">隱私權說明</a>。</p>`}
<form method="post" action="/account/delete">
<label class="check"><input type="checkbox" name="confirm" value="yes" required${problem === "confirm" ? invalidField : NOTHING}> 確定刪除帳號</label>
<button type="submit">刪除帳號</button>
</form>
${confirmed ? backToAccount : html`<p><a href="/">返回後台</a></p>`}
</div>`);
}
