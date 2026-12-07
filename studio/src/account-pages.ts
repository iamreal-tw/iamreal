// The signed-in designer's account settings. See design/copy/studio.md.
import { Html, html } from "../../worker/src/pages/html.ts";
import type { Account } from "./account.ts";
import { PROBLEMS, accountPart, page } from "./pages.ts";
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

const problemOf = (problem?: AccountProblem): Html =>
  problem === undefined ? new Html("") : html`<p class="problem" role="alert">${ACCOUNT_PROBLEMS[problem]}</p>`;
const back = html`<p><a href="/account">返回帳號頁</a></p>`;

export function accountSettingsPage(setting: StudioSetting, account: Account, problem?: AccountProblem): string {
  return page(setting, "帳號", html`${problemOf(problem)}
${accountPart(account)}
<form method="post" action="/account/collaboration">
<label class="check"><input type="checkbox" name="collaboration" value="yes" aria-describedby="collaboration-note"${account.collaborationConsent ? " checked" : ""}> 我願意透過 Threads 接收島民證明的創作及商業合作邀請</label>
<p class="note" id="collaboration-note">你可以隨時取消勾選並儲存，撤回同意。這項選擇不影響投稿和上架。同意接收邀請不代表同意任何商業利用。</p>
<button type="submit">儲存合作邀請設定</button>
</form>
<p><a href="/account/email">更換登入的 Email</a></p>
<p><a href="/account/delete">刪除帳號</a></p>
<p><a href="/">返回後台</a></p>`);
}

export function emailChangePage(setting: StudioSetting, typed = "", problem?: AccountProblem): string {
  return page(setting, "更換登入的 Email", html`${problemOf(problem)}
<form method="post" action="/account/email">
<label for="email">新的 Email</label>
<input id="email" name="email" type="email" required autocomplete="email" value="${typed}">
<p class="note">如果新的 Email 可以使用，後台會寄出驗證碼。更換完成後，後台會寄通知到原本的 Email。</p>
<button type="submit">寄送驗證碼</button>
</form>
${back}`);
}

export function emailChangeCodePage(setting: StudioSetting, email: string, problem?: AccountProblem): string {
  return page(setting, "輸入驗證碼", html`${problemOf(problem)}
<p>如果這個 Email 可以使用，你會在 ${email} 收到驗證碼。</p>
<form method="post" action="/account/email/code">
<input type="hidden" name="email" value="${email}">
<label for="code">驗證碼</label>
<input id="code" name="code" type="text" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code">
<button type="submit">更換 Email</button>
</form>
<form method="post" action="/account/email">
<input type="hidden" name="email" value="${email}">
<p>沒收到信？<button type="submit" class="link">重新寄送驗證碼</button></p>
</form>
${back}`);
}

export function deleteAccountPage(setting: StudioSetting, problem?: AccountProblem): string {
  return page(setting, "刪除帳號", html`${problemOf(problem)}
<p>刪除後，你會登出。後台會刪除你的 Email、Threads 帳號資料和保存在後台的作品，包括草稿和其他未上架的作品。後台會保留停用時間，並保留 Email 的雜湊以拒絕用同一個 Email 再次註冊或登入。</p>
<p>已上架的卡面會維持上架，署名照舊。要請我們下架，請在刪除帳號之前，從<a href="/#works">作品清單</a>開啟你想下架的作品，按「送出下架要求」。下架後，公開清單仍會保留紀錄。我們會保留圖檔供重新上架。等最後一張使用這個圖檔的卡面下架後，我們才會收回原網址的圖檔。快取中的圖檔可能暫時還能下載。</p>
<form method="post" action="/account/delete">
<label class="check"><input type="checkbox" name="confirm" value="yes" required> 確定刪除帳號</label>
<button type="submit">刪除帳號</button>
</form>
${back}`);
}
