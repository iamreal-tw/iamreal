// Account settings in Chrome against the local Studio Worker (#1490).
import assert from "node:assert/strict";
import { test } from "node:test";
import { mailedCode } from "../../studio/test/harness.ts";
import { registrationFields } from "../../studio/test/registration.ts";
import { block, copyLines } from "../../worker/test/copy.ts";
import { ALICE, BOB, REVIEW_TIME, loads, register, withStudio, type StudioBrowser } from "./worker-studio-browser.ts";

const COPY = "studio.md";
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
    await page.waitForFocus(`${menu} ${accountLink}:focus-visible`);
    for (const w of [1024, 1440, 1920]) {
      await width(w);
      await shot(`studio-account-menu-open-${w}.png`, w);
    }
    await width(1440);
    await page.waitForFocus(`${menu} ${accountLink}:focus-visible`);
    await loads(page, () => keyPress("Enter", 13));
    assert.equal(await here(), ORIGIN + "/account");
    assert.equal(await page.text("h1"), block(COPY, "帳號設定")[0]);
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
    const [, , invalidCode, , noticeFailed] = block(COPY, "帳號設定", 4);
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
    assert.equal(await page.text(alert), invalidCode);
    await clickAndLoad(ctx, `main ${accountLink}`);
    assert.match(await page.text("main"), /alice@example\.com/);

    const second = "alice.new@example.com";
    await openEmail();
    await request(second);
    const expired = await readCode(second);
    await baseline("account-email-code", { focus: "#code" });
    await studio.setClock(new Date(REVIEW_TIME.getTime() + 10 * 60_000));
    await verify(expired);
    assert.equal(await page.text(alert), invalidCode);
    assert.ok(await page.eval('document.querySelector("#code").getAttribute("aria-invalid") === "true"'));
    await baseline("account-email-expired", { error: alert });
    await clickAndLoad(ctx, 'form[action="/account/email"] button.link');
    await verify(await readCode(second));
    assert.equal(await here(), ORIGIN + "/account");
    assert.match(await page.text("main"), /alice\.new@example\.com/);
    const [noticeSubject] = block(COPY, "帳號與下架的信", 2);
    assert.deepEqual((await studio.mails()).map(({ to, subject }) => [to, subject]), [[ALICE.email, noticeSubject]]);

    const third = "alice.final@example.com";
    await openEmail();
    await request(third);
    const next = await readCode(third);
    await studio.failMail(true);
    await verify(next);
    assert.equal(await page.text(alert), noticeFailed);
    assert.match(await page.text("main"), /alice\.final@example\.com/);
    await baseline("account-email-notice", { error: alert });
    await studio.failMail(false);
  });
});

test("changing the signature supports waiting, cancellation, an uncertain result and retry", { timeout: 90_000 }, async () => {
  await withStudio("worker-studio-account-threads", async (ctx) => {
    const { page, studio, ORIGIN, here, baseline, reviewerHeaders } = ctx;
    await register(ctx);
    await signIn(ctx, ALICE.email);
    await clickAndLoad(ctx, `main ${accountLink}`);
    const openChange = () => clickAndLoad(ctx, 'a[href="/threads/change"]');
    const requestChange = async () => {
      await page.type("#threads", BOB.threads);
      await submit(ctx, "/threads/change");
      const message = await page.eval<string>('document.querySelector("#registration-message").value');
      const code = /\b[A-HJ-NP-Z2-9]{6}$/.exec(message)?.[0];
      assert.ok(code);
      return code;
    };
    await openChange();
    await baseline("account-threads", { focus: "#threads" });
    await page.type("#threads", "@no_proof");
    await submit(ctx, "/threads/change");
    const problems = block(COPY, "錯誤訊息");
    assert.equal(await page.text(alert), problems[2]);
    await baseline("account-threads-error", { error: alert });
    await page.goto(ORIGIN + "/threads/change");
    await requestChange();
    const waiting = copyLines(block(COPY, "更換 Threads 帳號", 1));
    assert.ok((await page.text("main")).includes(waiting[7]!));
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

    const code = await requestChange();
    const requests = await studio.fetch(ORIGIN + "/admin/registrations", { headers: reviewerHeaders });
    const fields = registrationFields(await requests.text(), code);
    await studio.setBackEnd("throws");
    const confirmed = await studio.fetch(ORIGIN + "/admin/registrations/confirm", {
      method: "POST",
      headers: { ...reviewerHeaders, Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields).toString(),
    });
    assert.equal(confirmed.status, 503);
    await page.goto(ORIGIN + "/threads/change");
    assert.equal(await page.text(alert), problems[8]);
    assert.ok(await page.eval('document.querySelector("#threads").readOnly'));
    await baseline("account-threads-retry", { focus: 'form[action="/threads/change"] button' });

    await studio.setBackEnd(null);
    await studio.failMail(true);
    await submit(ctx, "/threads/change");
    const [changedTitle, noticeFailed] = block(COPY, "更換 Threads 帳號", 6);
    assert.equal(await page.text("h1"), changedTitle);
    assert.equal(await page.text(alert), noticeFailed);
    await baseline("account-threads-notice", { focus: `main ${accountLink}` });
    await clickAndLoad(ctx, `main ${accountLink}`);
    assert.equal(await here(), ORIGIN + "/account");
    assert.equal(await page.text(".account-summary > :last-child dt + dd"), BOB.threads);
  });
});

test("deleting from the waiting page explains the consequences and revokes the session", { timeout: 90_000 }, async () => {
  await withStudio("worker-studio-account-delete", async (ctx) => {
    const { page, studio, ORIGIN, here, baseline, sessionCookies } = ctx;
    const [waitingTitle] = block(COPY, "等待確認");
    await signIn(ctx, ALICE.email, ALICE.threads);
    assert.equal(await page.text("h1"), waitingTitle);
    await submit(ctx, "/logout");
    assert.equal(await here(), ORIGIN + "/login");
    await signIn(ctx, ALICE.email);
    const cookie = await sessionHeader(ctx);
    await clickAndLoad(ctx, 'a[href="/account/delete"]');
    const [, personalData, publicWorks] = block(COPY, "帳號設定", 3);
    const beforeDelete = await page.text("main");
    assert.ok(beforeDelete.includes(personalData!));
    assert.ok(beforeDelete.includes(publicWorks!));
    assert.match(await page.eval<string>('document.querySelector("main a[href*=privacy]").href'), /\/privacy$/);
    await baseline("account-delete-waiting", { focus: 'input[name="confirm"]' });
    await clickAndLoad(ctx, 'main a[href="/"]');
    assert.equal(await page.text("h1"), waitingTitle);
    await clickAndLoad(ctx, 'a[href="/account/delete"]');
    await page.click('input[name="confirm"]');
    await submit(ctx, "/account/delete");
    assert.equal(await here(), ORIGIN + "/login");
    assert.deepEqual(await sessionCookies(), []);
    assert.equal((await studio.fetch(ORIGIN + "/account/delete", { headers: cookie })).headers.get("Location"), "/login");
    await page.type("#email", ALICE.email);
    await submit(ctx, "/login");
    const [disabledSubject] = block(COPY, "信", 4);
    assert.deepEqual((await studio.mails()).map(({ to, subject }) => [to, subject]), [[ALICE.email, disabledSubject]]);
  });
});
