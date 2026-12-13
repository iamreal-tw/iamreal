import assert from "node:assert/strict";
import { block } from "../../worker/test/copy.ts";
import { STUDIO_DESKTOP_WIDTHS } from "./screen-list.ts";
import { waitForWorkEditor, type StudioBrowser } from "./worker-studio-browser.ts";

/** Exercise copies after the designer has published a work in the browser. */
export async function copyDraft(ctx: StudioBrowser, settings: Record<string, unknown>) {
  const { page, studio, here, width, shot, sideways, keyPress } = ctx;
  const copy = block("studio-publish.md", "複製成新草稿");
  const original = await here();
  const detail = `${original}?state=listed`;
  const action = "#copy-work-button";
  const retry = 'main button[type="submit"]';
  const waitForRetry = () => page.waitFor(`location.pathname.endsWith("/copy") && document.readyState === "complete"
    && document.activeElement.matches(${JSON.stringify(retry)})`, "the failed copy puts focus on retry", 5000);
  const focused = (selector: string) => page.eval<boolean>(`document.activeElement.matches(${JSON.stringify(selector + ":focus-visible")})`);
  async function keysTo(selector: string) {
    for (let i = 0; i < 35 && !await focused(selector); i++) await keyPress("Tab", 9);
    assert.ok(await focused(selector), selector);
  }
  async function screens(name: string, focus: string) {
    for (const w of STUDIO_DESKTOP_WIDTHS) {
      await width(w);
      await page.eval("document.fonts.ready");
      await keysTo(focus);
      assert.equal(await sideways(), 0, `${w}: ${name} fits beside the scrollbar`);
      await page.waitFor('[...document.images].every(img => !img.getClientRects().length || img.naturalWidth > 0)', "the work's visible images");
      await shot(`studio-copy-draft-${name}-${w}.png`, w);
    }
    await width(1440);
    await keysTo(focus);
  }

  await studio.askedOfBackEnd();
  await studio.setSettings({ ...settings, TEST_COPY: "corrupt" });
  await page.goto(detail);
  for (const line of copy.slice(0, 5)) assert.ok((await page.text("#copy-work")).includes(line));
  await screens("entry", action);
  await keyPress("Enter", 13);
  await waitForRetry();
  assert.equal(await page.text("main h1"), copy[0]);
  assert.equal(await page.text("[role=alert]"), copy[5]);
  await screens("retry", retry);
  const operation = await page.eval<string>('document.querySelector("[name=operation]").value');
  await page.click('main a[href$="#copy-work-button"]');
  await page.waitFor(`document.activeElement.matches(${JSON.stringify(action)})`, "focus returns to the original copy button", 5000);
  assert.equal(await here(), detail + "#copy-work-button");
  await keyPress("Enter", 13);
  await waitForRetry();
  await studio.setSettings(settings);
  const retried = await page.eval<string>('document.querySelector("[name=operation]").value');
  assert.notEqual(retried, operation, "opening the original allows a new action");
  await keyPress("Enter", 13);
  await waitForWorkEditor(page);
  const newDraft = await here();
  assert.notEqual(newDraft, original);
  const replace = '#work-picture input[type="file"]';
  assert.ok(await ctx.visible(replace));
  await screens("editor", replace);
  assert.deepEqual((await studio.askedOfBackEnd()).map(record => Object.keys(record).sort()),
    Array.from({ length: 3 }, () => ["code", "designer", "method"]));
  await page.click("[data-back]");
  await page.waitFor('location.pathname === "/" && document.readyState === "complete"', "the draft returns to the work wall", 5000);
  assert.equal(await here(), `${ctx.ORIGIN}/#work-${newDraft.split("/").at(-1)}`);
  assert.ok(await ctx.visible("a:target"));
  await studio.setSettings({ ...settings, TEST_HOLD: true });
  await page.goto(detail);
  assert.ok(!await ctx.visible(action));
  await studio.setSettings(settings);
  await page.goto(original);
}
