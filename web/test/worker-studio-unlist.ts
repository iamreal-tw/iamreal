import assert from "node:assert/strict";
import { block } from "../../worker/test/copy.ts";
import { loads, type StudioBrowser } from "./worker-studio-browser.ts";

/** Continue with the work just published by the designer. */
export async function unlist(ctx: StudioBrowser, settings: Record<string, unknown>, nextEdition: Record<string, unknown>, confirmation: () => Promise<void>) {
  const { studio, page, browser, keyPress, baseline, here } = ctx;
  const [, count, unknown, impact, restore, licence, cache] = block("studio.md", "自行下架");
  const [failed] = block("studio-publish.md", "發布結果");
  const reload = () => loads(page, async () => { await page.send("Page.reload"); });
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
  assert.equal(await page.text("[role=alert]"), failed);
  await baseline("unlist-failed", { error: "[role=alert]" });
  await studio.setBackEnd(null);
  await reload();
  assert.ok(await ctx.visible(button));
  assert.equal(await here(), detail);
  await page.click(button);
  await loads(page, () => page.click(confirm));
  assert.equal(await here(), detail);
  const requests = await studio.askedOfBackEnd();
  assert.deepEqual(requests.map(r => r.method), ["unlistStatus", "unlist", "unlistStatus"]);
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
  await page.goto(detail);
  assert.ok(!await ctx.visible("#relist"));
  await studio.setSettings(settings);
  await studio.failMail(false);
  await page.goto(detail + "?state=unlisted");
  await baseline("relist-entry", { focus: "#relist" });
  await loads(page, () => keyPress("Enter", 13));
  const text = await page.text("main");
  for (const line of block("studio-publish.md", "重新上架")) assert.ok(text.includes(line), line);
  assert.ok(await ctx.visible(".preview-mark"));
  await baseline("relist-confirm", { focus: "[name=subject]" });
  for (let i = 0; i < 30 && !await page.eval('document.activeElement.matches(".terms")'); i++) await keyPress("Tab", 9);
  assert.ok(await page.eval('document.activeElement.matches(".terms:focus-visible")'));
  await keyPress("Tab", 9);
  assert.ok(await page.eval('document.activeElement.matches("[name=rights]:focus-visible")'));
  await confirmation();
  const blank = () => page.eval('!document.querySelector("[name=rights]:checked, [name=agree]:checked")');
  assert.ok(await blank());
  const submit = async () => {
    await page.click("[name=rights]");
    await page.click("[name=agree]");
    await loads(page, () => page.click("#work-submit button"));
  };
  await studio.setSettings({ ...settings, TEST_TOPICS: "empty" });
  await submit();
  assert.equal(await page.text("[role=alert]"), block("studio-topics.md", "分類提示")[1]);
  assert.equal(await page.eval('document.querySelectorAll("[role=alert]").length'), 1);
  await baseline("relist-stale", { error: "[role=alert]" });
  assert.ok(await blank());
  assert.ok(await page.eval('document.querySelector("#work-submit button").disabled'));
  await studio.setSettings({ ...settings, TEST_RELIST_LOST: true });
  await loads(page, () => page.click(".work-toolbar a"));
  assert.equal(await here(), detail + "?state=unlisted#relist");
  await loads(page, () => page.click("#relist"));
  await submit();
  assert.equal(await page.text("[role=alert]"), failed);
  await baseline("relist-failed", { error: "[role=alert]" });
  await studio.setSettings(nextEdition);
  await reload();
  assert.equal(await here(), detail + "?state=unlisted");
  await loads(page, () => page.click("#relist"));
  assert.ok(await blank());
  await baseline("relist-renew", { focus: "[name=subject]" });
  const closed = (await studio.askedOfBackEnd()).filter(r => r.method !== "unlistStatus");
  assert.deepEqual(closed.map(r => r.method), ["relist", "relistStatus", "relist"]);
  assert.equal(closed[2]!.cancel, true);
  assert.equal(closed[2]!.operation, closed[0]!.operation);
  await studio.setSettings({ ...nextEdition, TEST_RELIST_LOST: true });
  await submit();
  await studio.setSettings(nextEdition);
  await reload();
  await loads(page, () => page.click("#relist"));
  assert.ok(await blank());
  await submit();
  assert.equal(await here(), detail + "?state=unlisted");
  const sent = (await studio.askedOfBackEnd()).filter(r => r.method !== "unlistStatus");
  assert.deepEqual(sent.map(r => r.method), ["relist", "relistStatus", "relist", "relist", "relistStatus"]);
  assert.notEqual(sent[0]!.operation, closed[0]!.operation);
  assert.equal(sent[2]!.operation, sent[0]!.operation);
  assert.equal(sent[2]!.cancel, true);
  assert.notEqual(sent[3]!.operation, sent[0]!.operation);
  assert.deepEqual(Object.keys(sent[0]!).sort(), ["agree", "categories", "code", "designer", "method", "operation", "restoreVersion", "rights", "terms", "version"]);
  await baseline("relist-done", { focus: 'a[href*="/faces/d-standin0"]' });
}
