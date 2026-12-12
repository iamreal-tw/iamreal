// A deferred editor must account for a change made before it takes over.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { mailedCode, publicationText, VARS } from "../../studio/test/harness.ts";
import { darkPicture } from "../../worker/test/face-pictures.ts";
import { ALICE, HOST, loads, register, waitForWorkSave, withStudio, workRevision } from "./worker-studio-browser.ts";

await withStudio("worker-studio-publish", async ctx => {
  const { studio, page, ORIGIN, out } = ctx;
  await register(ctx);
  await studio.setSettings({
    STUDIO: { ...VARS.STUDIO, host: HOST },
    SELF_PUBLISH_TERMS_SHA256: createHash("sha256").update(publicationText.join("")).digest("hex"),
  });
  await page.goto(ORIGIN + "/login");
  await page.type("#email", ALICE.email);
  await loads(page, () => page.clickButton("寄送驗證碼"));
  await page.type("#code", await mailedCode(studio, ALICE.email));
  await loads(page, () => page.clickButton("登入"));

  const file = join(out, "night.png");
  writeFileSync(file, await darkPicture());
  const { root } = await page.send("DOM.getDocument");
  const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#picture" });
  await page.send("DOM.setFileInputFiles", { nodeId, files: [file] });
  await loads(page, () => page.clickButton("上傳"));
  await loads(page, () => page.clickButton("下一步"));
  const draft = await workRevision(page);
  await page.type("#name", "夜晚");
  await page.click('[name=subject][value=nature]');
  await waitForWorkSave(page, draft, "save a complete draft");
  const saved = await workRevision(page);

  // Pause the deferred script, then the autosave triggered by its initialization.
  const paused: string[] = [];
  const off = page.browser.on((method, params, session) => {
    if (method === "Fetch.requestPaused" && session === page.sessionId) paused.push(params.requestId);
  });
  const next = async () => {
    for (let i = 0; !paused.length && i < 500; i++) await delay(20);
    assert.ok(paused.length, "the browser sent the expected request");
    return paused.shift()!;
  };
  await page.send("Fetch.enable", { patterns: [{ urlPattern: "*/editor.js" }, { urlPattern: "*/works/*", resourceType: "Fetch" }] });
  try {
    await page.send("Page.reload", { ignoreCache: true });
    const script = await next();
    await page.waitFor('document.readyState === "interactive" && document.querySelector("#work-confirm") !== null', "form without its script");
    assert.ok(await page.eval('document.querySelector("#work-submit button").disabled'));
    await page.eval(`{
      const input = document.querySelector("#name");
      input.value = "夜空";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector("[name=rights]").click();
      document.querySelector("[name=agree]").click();
    }`);
    assert.equal(await page.eval('document.querySelectorAll("#work-confirm :checked").length'), 2);
    await loads(page, async () => { await page.send("Fetch.continueRequest", { requestId: script }); });
    assert.ok(await page.eval('document.querySelector("#work-submit button").disabled && !document.querySelector("#work-confirm :checked")'));
    const save = await next();
    assert.equal(await workRevision(page), saved);
    assert.deepEqual(await studio.askedOfBackEnd(), []);
    await page.send("Fetch.continueRequest", { requestId: save });
    await waitForWorkSave(page, saved, "save the edit made before the script loaded");
    assert.ok(await page.eval('!document.querySelector("#work-submit button").disabled && !document.querySelector("#work-confirm :checked")'));
    assert.ok((await page.text("h1")).includes("夜空"));
  } finally {
    off();
    await page.send("Fetch.disable");
  }
});
