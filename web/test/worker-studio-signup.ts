// Desktop entry pages in Chrome against the test Studio Worker (#1476).
// Run with `node --experimental-strip-types web/test/worker-studio-signup.ts`.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { startStudio, VARS } from "../../studio/test/harness.ts";
import { registrationCode } from "../../studio/test/registration.ts";
import { Browser, type Page } from "./e2e/cdp.ts";

const out = fileURLToPath(new URL("../test-output/worker-studio-signup/", import.meta.url));
const widths = [1024, 1440, 1920] as const;
const email = "alice@example.com";
const threads = "@alice";

async function navigateBy(page: Page, selector: string): Promise<void> {
  let off: () => void = () => {};
  const loaded = new Promise<void>((resolve) => {
    off = page.browser.on((method, _params, session) => {
      if (method === "Page.loadEventFired" && session === page.sessionId) resolve();
    });
  });
  try {
    await page.click(selector);
    await loaded;
  } finally {
    off();
  }
}

async function tabsTo(page: Page, ...selectors: string[]): Promise<void> {
  for (const selector of selectors) {
    for (const type of ["rawKeyDown", "keyUp"]) {
      await page.send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    }
    assert.ok(await page.eval(`document.activeElement.matches(${JSON.stringify(selector)})`), `Tab reaches ${selector}`);
    assert.notEqual(await page.eval("getComputedStyle(document.activeElement).outlineStyle"), "none", `${selector} has visible focus`);
  }
}

async function capture(page: Page, screen: string): Promise<void> {
  for (const width of widths) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    const layout = await page.eval(`(() => {
      const visible = (selector) => [...document.querySelectorAll(selector)].filter((el) => el.getBoundingClientRect().width > 0);
      return {
        wide: document.documentElement.scrollWidth > innerWidth,
        fieldWidths: visible("main input, main textarea").map((el) => el.getBoundingClientRect().width),
        buttons: visible("main button:not(.link)").map((el) => el.getBoundingClientRect().width),
      };
    })()`);
    assert.ok(!layout.wide, `${screen} fits at ${width}px`);
    for (const field of layout.fieldWidths) assert.ok(field < width / 2, `${screen} keeps fields compact at ${width}px`);
    for (const button of layout.buttons) assert.ok(button < 200, `${screen} keeps buttons compact at ${width}px`);
    const { data } = await page.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width, height: 900, scale: 1 } });
    writeFileSync(`${out}${screen}-${width}.png`, Buffer.from(data, "base64"));
  }
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
}

test("the designer can use the desktop entry pages, recover from a wrong code, and copy the private message", { timeout: 90_000 }, async (t) => {
  mkdirSync(out, { recursive: true });
  const studio = await startStudio();
  t.after(() => studio.close());
  const host = "127.0.0.1";
  const origin = `http://${host}:${studio.url.port}`;
  await studio.setSettings({ STUDIO: { ...VARS.STUDIO, host } });
  const browser = await Browser.launch({ dir: out, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
  t.after(() => browser.close());
  const page = await browser.newPage();

  await page.goto(`${origin}/login`);
  assert.equal(await page.text("h1"), "登入設計師後台");
  await capture(page, "login");
  await tabsTo(page, "header .bar-in > a", 'header a[href="/guidelines"]', "#trial-entry", 'main a[href="/signup"]', "#email", "main button[type=submit]");
  await navigateBy(page, 'a[href="/signup"]');
  await tabsTo(page, "header .bar-in > a", 'header a[href="/guidelines"]', "#trial-entry", "#email", "#threads", "main button[type=submit]");
  await page.type("#email", email);
  await page.type("#threads", threads);
  await capture(page, "signup");
  await navigateBy(page, 'form[action="/signup"] button');
  assert.equal(await page.text("h1"), "輸入驗證碼");
  await capture(page, "email-code");

  const [mail] = await studio.mails();
  assert.equal(mail?.to, email);
  const code = /驗證碼是 ([0-9]{6})，/.exec(mail.text)?.[1];
  assert.ok(code);
  await page.type("#code", code === "000000" ? "000001" : "000000");
  await navigateBy(page, 'form[action="/login/code"] button');
  assert.match(await page.text('[role="alert"]'), /驗證碼不正確或已經過期/);
  await tabsTo(page, "header .bar-in > a", 'header a[href="/guidelines"]', '[role="alert"]');
  await capture(page, "email-code-error");
  await tabsTo(page, '#code[aria-invalid="true"][aria-describedby="entry-problem"]');
  await page.type("#code", code);
  await navigateBy(page, 'form[action="/login/code"] button');

  assert.equal(await page.text("h1"), "等待確認");
  assert.match(await page.text("main"), /@alice.*@iamreal\.tw。代碼在 7 天內有效/s);
  assert.equal(await page.eval('document.querySelector(\'form[action="/works"]\') === null'), true);
  await page.waitFor('!document.querySelector("#copy-registration").hidden', "the copy button");
  await capture(page, "waiting");
  await tabsTo(page, "header .bar-in > a", 'header a[href="/guidelines"]', "#trial-entry",
    "#registration-message", "#copy-registration", 'form[action="/threads/code"] button', 'form[action="/logout"] button',
    'a[href="/account/delete"]', 'a[href="/guidelines#template-and-examples"]');
  const message = await page.eval<string>('document.querySelector("#registration-message").value');
  assert.equal(message, `我申請成為島民證明設計師，代碼：${registrationCode(message)}`);
  await browser.send("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  await page.click("#copy-registration");
  await page.waitFor('document.querySelector("#registration-copy-status").textContent === "已複製。"', "the copy confirmation");
  assert.equal(await page.eval("navigator.clipboard.readText()"), message);
  await browser.send("Browser.setPermission", { origin, permission: { name: "clipboard-write" }, setting: "denied" });
  await page.click("#copy-registration");
  await page.waitFor('document.querySelector("#registration-copy-status").textContent === "無法自動複製，請手動複製。"', "the manual copy instructions");
  assert.deepEqual(await page.eval('[document.activeElement.selectionStart, document.activeElement.selectionEnd]'), [0, message.length]);

  await navigateBy(page, 'a[href="/guidelines#template-and-examples"]');
  assert.equal(await page.eval('document.querySelector(":target")?.id'), "template-and-examples");
  assert.ok(await page.eval('Array.from(document.querySelectorAll("a")).some((a) => a.textContent.includes("下載分層的 PSD"))'));
  await studio.asLegacyAccount(email, false);
  await page.goto(`${origin}/`);
  assert.equal(await page.text("h1"), "補填 Threads 帳號");
  await tabsTo(page, "header .bar-in > a", 'header a[href="/guidelines"]', "#threads", 'form[action="/threads"] button');
  await page.type("#threads", threads);
  await capture(page, "complete-threads");
  await navigateBy(page, 'form[action="/threads"] button');
  assert.equal(await page.text("h1"), "等待確認");

  for (const { url } of browser.requests) {
    if (/^https?:/.test(url)) assert.equal(new URL(url).origin, origin, `unexpected network request to ${url}`);
  }
});
