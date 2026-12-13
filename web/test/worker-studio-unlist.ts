import assert from "node:assert/strict";
import { block } from "../../worker/test/copy.ts";
import { loads, type StudioBrowser } from "./worker-studio-browser.ts";

/** Continue with the work just published by the designer. */
export async function unlist(ctx: StudioBrowser, settings: Record<string, unknown>) {
  const { studio, page, browser, keyPress, baseline, here } = ctx;
  const [, count, unknown, impact, restore, licence, cache] = block("studio.md", "自行下架");
  const [pending] = block("studio.md", "自行下架", 1);
  const detail = await here();
  const button = '[popovertarget="unlist"].quiet:not([popovertargetaction])';
  const confirm = '#unlist [value="confirm"]';
  await studio.askedOfBackEnd();

  async function open(usageUnavailable: boolean) {
    await studio.setSettings({ ...settings, TEST_USAGE_UNAVAILABLE: usageUnavailable });
    await page.goto(detail);
    if (process.env.STUDIO_SCROLLBAR === "15") {
      await page.send("DOM.enable");
      await page.send("CSS.enable");
      const { frameTree } = await page.send("Page.getFrameTree");
      const { styleSheetId } = await page.send("CSS.createStyleSheet", { frameId: frameTree.frame.id });
      await page.send("CSS.setStyleSheetText", { styleSheetId,
        text: ".listed-details { overflow-y: scroll !important } ::-webkit-scrollbar { width: 15px }" });
      assert.equal(await page.eval('(() => { const el = document.querySelector(".listed-details"); return el.offsetWidth - el.clientWidth - parseFloat(getComputedStyle(el).borderLeftWidth) })()'), 15);
    }
    await page.eval(`document.querySelector('${button}').focus()`);
    await keyPress("Enter", 13);
    await page.waitFor('document.activeElement.matches("#unlist [autofocus]")', "focus starts on cancel");
    const text = await page.text("#unlist");
    for (const line of [usageUnavailable ? unknown : count!.replace("N", "1"), impact, restore, licence, cache]) assert.ok(text.includes(line!), line);
    assert.ok(!text.includes("@alice"));
    await baseline(usageUnavailable ? "unlist-unknown" : "unlist-confirm", { focus: confirm });
  }

  const before = browser.requests.length;
  await open(false);
  await page.click("#unlist [autofocus]");
  assert.ok(await page.eval(`document.activeElement.matches('${button}')`));
  assert.equal(browser.requests.slice(before).some(request => request.method === "POST"), false);
  await open(true);
  await studio.setBackEnd("throws");
  await loads(page, () => keyPress("Enter", 13));
  assert.ok((await page.text("body")).includes(pending!));
  await baseline("unlist-pending", { focus: '[value="check"]' });
  await studio.setBackEnd(null);
  await loads(page, () => keyPress("Enter", 13));
  assert.ok(!(await page.text("body")).includes(pending!));
  await baseline("unlist-retry", { focus: '[value="retry"]' });
  await loads(page, () => keyPress("Enter", 13));
  assert.equal(await here(), detail);
  const requests = await studio.askedOfBackEnd();
  assert.deepEqual(requests.map(r => r.method), ["unlistStatus", "unlistStatus", "unlistStatus", "unlist"]);
  for (const request of requests) {
    assert.deepEqual(Object.keys(request).sort(), ["code", "designer", "method", "operation", "version"]);
    assert.equal(request.operation, requests[0]!.operation);
  }
  assert.ok((await page.text(".listed-details")).includes(block("studio.md", "單件作品的上架結果")[3]!));
  assert.ok(!await ctx.visible(button));
  await baseline("unlist-done", { focus: ".listed-toolbar a" });
  await loads(page, () => keyPress("Enter", 13));
  assert.ok(await page.eval('document.activeElement.id === location.hash.slice(1) && location.hash.startsWith("#work-")'));
  await baseline("unlist-wall", { focus: ".wall .works a" });
  await studio.setSettings({ ...settings, TEST_HOLD: true });
  await page.goto(ctx.ORIGIN + "/?state=unlisted");
  assert.ok((await page.text(".work-state")).includes(block("studio-hold.md", "設計師查看限制")[0]!));
  await baseline("unlist-held", { focus: ".wall .works a" });
}
