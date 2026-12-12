// Account settings in Chrome against the local Studio Worker (#1490).
import assert from "node:assert/strict";
import { test } from "node:test";
import { mailedCode } from "../../studio/test/harness.ts";
import { ALICE, BOB, REVIEW_TIME, loads, register, withStudio, type StudioBrowser } from "./worker-studio-browser.ts";

const accountLink = 'a[href="/account"]';
const menu = "details.account-menu";
const alert = '[role="alert"]';

function clickAndLoad({ page }: StudioBrowser, selector: string): Promise<void> {
  return loads(page, () => page.click(selector));
}

function submit(ctx: StudioBrowser, path: string): Promise<void> {
  return clickAndLoad(ctx, `form[action="${path}"] button[type="submit"]`);
}

async function signIn(ctx: StudioBrowser, email: string, threads?: string): Promise<void> {
  const { page, studio, ORIGIN } = ctx;
  const path = threads === undefined ? "/login" : "/signup";
  await page.goto(ORIGIN + path);
  await page.type("#email", email);
  if (threads !== undefined) await page.type("#threads", threads);
  await submit(ctx, path);
  await page.type("#code", await mailedCode(studio, email));
  await submit(ctx, "/login/code");
}

async function sessionHeader(ctx: StudioBrowser): Promise<Record<string, string>> {
  const [cookie] = await ctx.sessionCookies();
  assert.equal(typeof cookie?.value, "string");
  return { Cookie: `${cookie!.name}=${cookie!.value}` };
}

test("the account menu leads to settings and ends the session", { timeout: 90_000 }, async () => {
  await withStudio("worker-studio-account-menu", async (ctx) => {
    const { page, studio, ORIGIN, here, baseline, keyPress, sessionCookies, width, shot } = ctx;
    await register(ctx);
    await signIn(ctx, ALICE.email);
    const cookie = await sessionHeader(ctx);
    await baseline("account-menu", { focus: `${menu} > summary` });
    await keyPress("Enter", 13);
    assert.ok(await page.eval(`document.querySelector(${JSON.stringify(menu)}).open`));
    await keyPress("Tab", 9);
    assert.ok(await page.eval(`document.activeElement.matches('${menu} ${accountLink}:focus-visible')`));
    for (const w of [1024, 1440, 1920]) {
      await width(w);
      await shot(`studio-account-menu-open-${w}.png`, w);
    }
    await width(1440);
    await loads(page, () => keyPress("Enter", 13));
    assert.equal(await here(), ORIGIN + "/account");
    assert.equal(await page.text("h1"), "帳號設定");
    assert.ok(await page.eval(`document.querySelector('${accountLink}[aria-current="page"]') !== null`));
    await baseline("account", { focus: 'a[href="/account/email"]' });
    await clickAndLoad(ctx, 'main a[href="/account/delete"]');
    await baseline("account-delete", { focus: 'input[name="confirm"]' });
    await clickAndLoad(ctx, `main ${accountLink}`);
    assert.equal(await here(), ORIGIN + "/account");
    await clickAndLoad(ctx, 'main a[href="/"]');
    assert.equal(await here(), ORIGIN + "/");
    await page.click(`${menu} > summary`);
    await submit(ctx, "/logout");
    assert.equal(await here(), ORIGIN + "/login");
    assert.deepEqual(await sessionCookies(), []);
    const stale = await studio.fetch(ORIGIN + "/account", { headers: cookie });
    assert.equal(stale.headers.get("Location"), "/login");
  });
});

test("changing the login email requires a fresh code and reports an old-address notice failure", { timeout: 90_000 }, async () => {
  await withStudio("worker-studio-account-email", async (ctx) => {
    const { page, studio, ORIGIN, here, baseline } = ctx;
    await register(ctx);
    await register(ctx, BOB);
    await signIn(ctx, ALICE.email);
    await clickAndLoad(ctx, `main ${accountLink}`);
    const openEmail = () => clickAndLoad(ctx, 'a[href="/account/email"]');
    const request = async (email: string) => {
      await page.type("#email", email);
      await submit(ctx, "/account/email");
    };
    const verify = async (code: string) => {
      await page.type("#code", code);
      await submit(ctx, "/account/email/code");
    };
    const readCode = async (email: string) => {
      const sent = await studio.mails();
      assert.deepEqual(sent.map(({ to }) => to), [email]);
      const code = /\b[0-9]{6}\b/.exec(sent[0]!.text)?.[0];
      assert.ok(code);
      return code;
    };

    await openEmail();
    await baseline("account-email", { focus: "#email" });
    await request(BOB.email);
    assert.ok(await page.text('label[for="code"]'));
    assert.deepEqual(await studio.mails(), []);
    await verify("000000");
    assert.match(await page.text(alert), /驗證碼不正確或已經過期/);
    await clickAndLoad(ctx, `main ${accountLink}`);
    assert.match(await page.text("main"), /alice@example\.com/);

    const second = "alice.new@example.com";
    await openEmail();
    await request(second);
    const expired = await readCode(second);
    await baseline("account-email-code", { focus: "#code" });
    await studio.setClock(new Date(REVIEW_TIME.getTime() + 10 * 60_000));
    await verify(expired);
    assert.match(await page.text(alert), /驗證碼不正確或已經過期/);
    assert.ok(await page.eval('document.querySelector("#code").getAttribute("aria-invalid") === "true"'));
    await baseline("account-email-expired", { error: alert });
    await clickAndLoad(ctx, 'form[action="/account/email"] button.link');
    await verify(await readCode(second));
    assert.equal(await here(), ORIGIN + "/account");
    assert.match(await page.text("main"), /alice\.new@example\.com/);
    assert.deepEqual((await studio.mails()).map(({ to, subject }) => [to, subject]), [[ALICE.email, "島民證明設計師後台的登入 Email 已更換"]]);

    const third = "alice.final@example.com";
    await openEmail();
    await request(third);
    const next = await readCode(third);
    await studio.failMail(true);
    await verify(next);
    assert.match(await page.text(alert), /Email 已更換，但通知信未能寄到原本的 Email/);
    assert.match(await page.text("main"), /alice\.final@example\.com/);
    await baseline("account-email-notice", { error: alert });
    await studio.failMail(false);
  });
});

test("changing the signature keeps the old account while waiting and supports cancellation", { timeout: 90_000 }, async () => {
  await withStudio("worker-studio-account-threads", async (ctx) => {
    const { page, ORIGIN, here, baseline } = ctx;
    await register(ctx);
    await signIn(ctx, ALICE.email);
    await clickAndLoad(ctx, `main ${accountLink}`);
    const openChange = () => clickAndLoad(ctx, 'a[href="/threads/change"]');
    await openChange();
    await baseline("account-threads", { focus: "#threads" });
    await page.type("#threads", "@no_proof");
    await submit(ctx, "/threads/change");
    assert.match(await page.text(alert), /請先辦一張列著這個 Threads 帳號的島民證明/);
    await baseline("account-threads-error", { error: alert });
    await page.goto(ORIGIN + "/threads/change");
    await page.type("#threads", BOB.threads);
    await submit(ctx, "/threads/change");
    assert.match(await page.text("main"), /確認前，你的卡面仍以目前的 Threads 帳號署名/);
    assert.match(await page.eval<string>('document.querySelector("#registration-message").value'), /代碼：[A-HJ-NP-Z2-9]{6}/);
    await page.waitFor('!document.querySelector("#copy-registration").hidden', "the copy button");
    await baseline("account-threads-waiting", { focus: "#copy-registration" });
    await clickAndLoad(ctx, `main ${accountLink}`);
    assert.equal(await here(), ORIGIN + "/account");
    assert.equal(await page.text(".account-summary > :last-child dt + dd"), ALICE.threads);
    await openChange();
    await clickAndLoad(ctx, 'button[value="cancel"]');
    assert.equal(await here(), ORIGIN + "/account");
    assert.equal(await page.text(".account-summary > :last-child dt + dd"), ALICE.threads);
    await openChange();
    assert.ok(await page.eval('document.querySelector("#registration-message") === null'));
  });
});

test("deleting from the waiting page explains the consequences and revokes the session", { timeout: 90_000 }, async () => {
  await withStudio("worker-studio-account-delete", async (ctx) => {
    const { page, studio, ORIGIN, here, baseline, sessionCookies } = ctx;
    await signIn(ctx, ALICE.email, ALICE.threads);
    assert.equal(await page.text("h1"), "等待確認");
    await submit(ctx, "/logout");
    assert.equal(await here(), ORIGIN + "/login");
    await signIn(ctx, ALICE.email);
    const cookie = await sessionHeader(ctx);
    await clickAndLoad(ctx, 'a[href="/account/delete"]');
    assert.match(await page.text("main"), /拒絕用同一個 Email 再次註冊或登入/);
    assert.match(await page.text("main"), /上架中的卡面仍會公開，署名照舊/);
    assert.match(await page.eval<string>('document.querySelector("main a[href*=privacy]").href'), /\/privacy$/);
    await baseline("account-delete-waiting", { focus: 'input[name="confirm"]' });
    await clickAndLoad(ctx, 'main a[href="/"]');
    assert.equal(await page.text("h1"), "等待確認");
    await clickAndLoad(ctx, 'a[href="/account/delete"]');
    await page.click('input[name="confirm"]');
    await submit(ctx, "/account/delete");
    assert.equal(await here(), ORIGIN + "/login");
    assert.deepEqual(await sessionCookies(), []);
    assert.equal((await studio.fetch(ORIGIN + "/account/delete", { headers: cookie })).headers.get("Location"), "/login");
    await page.type("#email", ALICE.email);
    await submit(ctx, "/login");
    assert.deepEqual((await studio.mails()).map(({ to, subject }) => [to, subject]), [[ALICE.email, "這個 Email 的設計師帳號已經停用"]]);
  });
});
