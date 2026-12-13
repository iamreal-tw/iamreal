import assert from "node:assert/strict";
import { join } from "node:path";
import { baseline, launch, startTiming, ORIGIN, files, screens, ready, images, layout, focused, confirm, checked, dimensions, verifyPng } from "./checks.mjs";
import { file, widths, inventory } from "./inventory.mjs";

const { tabTools } = await import(join(baseline, "worker-studio-browser.ts"));
const browser = await launch();
try {
  const page = await browser.newPage();
  const { width, tabTo, keyPress, shot } = tabTools(page, screens);
  await width(1440);
  const [name, value] = process.env.TEST_COOKIE.split("=");
  await page.send("Network.setCookie", { name, value, url: ORIGIN, path: "/", secure: true });
  await page.goto(ORIGIN + "/");
  const { root } = await page.send("DOM.getDocument");
  const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#picture" });
  await page.send("DOM.setFileInputFiles", { nodeId, files });
  await page.waitFor(`(${ready})()`, "six pictures", 15000);
  assert.ok(!await page.eval(`document.querySelector('${checked}')?.getClientRects().length`));
  const finish = startTiming();
  await page.eval('document.querySelector("#picture").focus()');
  await tabTo(confirm, 12);

  const other = await browser.newPage();
  await other.goto(ORIGIN + "/");
  assert.equal(await page.eval("document.visibilityState"), "hidden");
  await page.send("Page.bringToFront");
  const focus = (target, where) => page.waitFor(`(${focused})(${JSON.stringify(target)})`, where + " on " + target, 5000);
  for (const w of widths) {
    await width(w);
    await page.eval("document.fonts.ready");
    await page.waitForPaint(file(w));
    assert.ok(await page.eval(layout));
    await page.waitFor(`(${images})()`, "visible artwork thumbnails", 15000);
    await focus(confirm, w + ": before screenshot");
    const before = await page.eval(dimensions);
    await shot(file(w), w);
    if (process.env.FAULT && w === 1024) await page.eval("document.activeElement.blur()");
    await focus(confirm, w + ": after screenshot");
    verifyPng(w, before, await page.eval(dimensions));
  }
  await width(1440);
  await focus(confirm, "before Enter");
  await keyPress("Enter", 13);
  await focus(checked, "after Enter");
  assert.ok(!browser.requests.some(r => r.method === "POST" && new URL(r.url).pathname === "/works"));
  inventory(screens);
  finish();
} finally {
  await browser.close();
}
