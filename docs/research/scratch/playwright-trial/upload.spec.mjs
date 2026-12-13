import { chromium, expect, test } from "@playwright/test";
import { join } from "node:path";
import { launch, startTiming, out, ORIGIN, files, screens, file, widths, ready, images, layout, ring, confirm, checked, dimensions, verifyPng, inventory } from "./checks.mjs";

test("Tab to the second picture, capture the background tab, confirm with Enter", async () => {
  test.setTimeout(60000);
  // Use the exact control executable and flags. A normal Playwright context
  // emulates focus on every tab, masking the visibility transition under test.
  const chrome = await launch();
  try {
    const browser = await chromium.connectOverCDP(chrome.ws.url, { noDefaults: true, timeout: 10000 });
    const context = browser.contexts()[0];
    const [name, value] = process.env.TEST_COOKIE.split("=");
    await context.addCookies([{ name, value, domain: "127.0.0.1", path: "/", secure: true }]);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const width = (width, height = 900) => page.setViewportSize({ width, height });
    await width(1440);
    await page.goto(ORIGIN + "/");
    await page.locator("#picture").setInputFiles(files);
    await page.waitForFunction(ready);
    await expect(page.locator(checked)).toBeHidden();
    const finish = startTiming();
    await page.locator("#picture").focus();
    for (let i = 0; i < 12 && !await page.locator(confirm + ":focus").count(); i++) await page.keyboard.press("Tab");
    const focus = (target, where) => test.step(where, async () => {
      const el = page.locator(target + ":focus-visible");
      await expect(el, where).toBeFocused();
      await expect(el, where).toBeVisible();
      await expect.poll(() => page.evaluate(ring), { message: where + " outline" }).toBe(true);
    });
    await focus(confirm, "Tab reaches the control");
    const other = await context.newPage();
    await other.goto(ORIGIN + "/");
    expect(await page.evaluate(() => document.visibilityState)).toBe("hidden");
    await page.bringToFront();
    if (process.env.FAULT) await context.tracing.start({ screenshots: true, snapshots: true });
    try {
      for (const w of widths) {
        await width(w);
        await page.evaluate("document.fonts.ready");
        await page.waitForFunction(() => document.visibilityState === "visible" && document.documentElement.clientWidth > 0 &&
          new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() =>
            resolve(document.visibilityState === "visible" && document.documentElement.clientWidth > 0)))), null, { timeout: 2000 });
        expect(await page.evaluate(layout)).toBe(true);
        await page.waitForFunction(images);
        await focus(confirm, w + ": before screenshot");
        const before = await page.evaluate(dimensions);
        try {
          if (before.full > before.height) {
            await width(w, before.full);
            await page.evaluate(() => scrollTo(0, 0));
          }
          await page.screenshot({ path: join(screens, file(w)), timeout: 3000 });
        } finally {
          if (before.full > before.height) {
            await width(w);
            await page.evaluate(({ x, y }) => scrollTo(x, y), before);
          }
        }
        if (process.env.FAULT && w === 1024) await test.step("blur", () => page.evaluate(() => document.activeElement.blur()));
        await focus(confirm, w + ": after screenshot");
        verifyPng(w, before, await page.evaluate(dimensions));
      }
      await width(1440);
      await focus(confirm, "before Enter");
      await page.keyboard.press("Enter");
      await focus(checked, "after Enter");
      expect(chrome.requests.some(r => r.method === "POST" && new URL(r.url).pathname === "/works")).toBe(false);
      inventory();
      finish();
    } finally {
      if (process.env.FAULT) await context.tracing.stop({ path: join(out, "trace.zip") });
    }
  } finally {
    await chrome.close();
  }
});
