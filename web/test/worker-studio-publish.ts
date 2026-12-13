// The publication rehearsal, including an edit made before the deferred script takes over.
import assert from "node:assert/strict";
import { STUDIO_DESKTOP_WIDTHS } from "./screen-list.ts";
import { unlist } from "./worker-studio-unlist.ts";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { mailedCode, publicationText, VARS } from "../../studio/test/harness.ts";
import { block } from "../../worker/test/copy.ts";
import { darkPicture } from "../../worker/test/face-pictures.ts";
import { ALICE, HOST, loads, register, waitForWorkSave, withStudio, workRevision } from "./worker-studio-browser.ts";

await withStudio("worker-studio-publish", async ctx => {
  const { studio, page, ORIGIN, out, baseline, width, screens } = ctx;
  // Full-page screenshots reset the scroll position of the submission pane.
  async function confirmation(view: "missing" | "noscript" | "rights" | "relist") {
    for (const w of STUDIO_DESKTOP_WIDTHS) {
      await width(w);
      assert.equal(await ctx.sideways(), 0);
      const block = view === "relist" ? "center" : "end";
      await page.eval(`document.querySelector("#work-confirm").scrollIntoView({ block: "${block}" })`);
      // Poll from the test process: the no-script page cannot run animation callbacks.
      await page.waitFor(`(() => {
        const form = document.querySelector("#work-confirm").getBoundingClientRect();
        return form.top >= 0 && form.bottom <= innerHeight + 1;
      })()`, w + ": both checks and the publication button are visible together");
      const { data } = await page.send("Page.captureScreenshot", { format: "png" });
      const name = view === "relist" ? "relist-rights" : "publish-" + view;
      const bytes = Buffer.from(data, "base64");
      assert.equal(bytes.readUInt32BE(16), w);
      writeFileSync(join(screens, `studio-${name}-${w}.png`), bytes);
    }
    await width(1440);
  }
  await register(ctx);
  const settings = {
    STUDIO: { ...VARS.STUDIO, host: HOST },
    SELF_PUBLISH_TERMS_SHA256: createHash("sha256").update(publicationText.join("")).digest("hex"),
  };
  await studio.setSettings(settings);
  await width(1440);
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
  await page.waitFor('!document.querySelector("[data-upload-submit]").disabled', "the picture can be uploaded");
  await loads(page, () => page.click("[data-upload-submit]"));
  await loads(page, () => page.clickButton("下一步"));
  assert.ok(await page.text("#work-submit-note"));
  await confirmation("missing");
  const draft = await workRevision(page);
  await page.type("#name", "夜空");
  await page.click('[name=series][value=new]');
  await page.type("#series-name", "海邊");
  await page.click('[name=subject][value=nature]');
  await page.click('[name=subject][value=other]');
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
      input.value = "夜晚";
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
    assert.ok((await page.text("h1")).includes("夜晚"));
  } finally {
    off();
    await page.send("Fetch.disable");
  }

  await loads(page, () => page.click("[data-back]"));
  await loads(page, () => page.clickButton("下一步"));
  assert.equal(await page.eval('document.querySelector("#name").value'), "夜晚");
  const reload = () => loads(page, async () => { await page.send("Page.reload"); });
  await page.send("Emulation.setScriptExecutionDisabled", { value: true });
  await reload();
  assert.ok(await ctx.visible("#work-confirm noscript p"));
  assert.ok(await page.eval('document.querySelector("#work-submit button").disabled'));
  await confirmation("noscript");
  await page.send("Emulation.setScriptExecutionDisabled", { value: false });
  await reload();
  await baseline("publish-details", { focus: "#name" });
  assert.ok(await page.eval('!document.querySelector("#work-confirm :checked")'));
  await confirmation("rights");

  async function agree() {
    await page.click("[name=rights]");
    await page.click("[name=agree]");
    assert.equal(await page.eval('document.querySelectorAll("#work-confirm :checked").length'), 2);
  }
  await agree();
  const revision = await workRevision(page);
  await page.click('[name=subject][value=other]');
  assert.ok(await page.eval('document.querySelector("#work-submit button").disabled && !document.querySelector("#work-confirm :checked")'));
  await waitForWorkSave(page, revision, "save the changed topics before a fresh agreement");

  await agree();
  await studio.setBackEnd({ came: "refused", why: "categories" });
  await loads(page, () => page.clickButton("發布"));
  await baseline("publish-refused", { error: "[role=alert]" });
  await loads(page, () => page.click('main a[href$="/submit"]'));
  assert.ok(await page.eval('document.querySelector("#name").value === "夜晚" && !document.querySelector("#work-confirm :checked")'));
  await agree();
  await studio.setBackEnd("throws");
  await loads(page, () => page.clickButton("發布"));
  await baseline("publish-pending", { focus: "[value=check]" });
  await loads(page, () => page.click('main a[href^="/#work-"]'));
  assert.ok(await page.eval('document.activeElement.id === location.hash.slice(1) && location.hash.startsWith("#work-")'));
  await page.goto(ORIGIN + "/account");
  const deletion = 'a[href="/account/delete"]';
  await loads(page, () => page.click(deletion));
  const advice = block("studio.md", "自行上下架後的刪除帳號頁").map(line => line.replace(/\[([^\]]+)\]\(網址\)/g, "$1"));
  await studio.setSettings({ STUDIO: settings.STUDIO });
  await reload();
  const fallback = await page.text("main");
  assert.ok(fallback.includes(advice[2]!.split("。")[0]!) && fallback.includes("送出下架要求"));
  await baseline("publish-rollback", { focus: 'main a[href="/#works"]' });
  await studio.setSettings(settings);
  await reload();
  const warning = await page.text("main");
  for (const line of advice) assert.ok(warning.includes(line), line);
  assert.ok(!warning.includes("送出下架要求"));
  assert.equal(await page.eval('document.querySelector("main a[href$=privacy]").href'), "https://" + VARS.STUDIO.site + "/privacy");
  await baseline("publish-delete", { focus: 'main a[href="/#works"]' });
  await loads(page, () => ctx.keyPress("Enter", 13));
  assert.equal(await ctx.here(), ORIGIN + "/#works");
  await loads(page, () => page.click(".wall .works a"));
  assert.ok(await ctx.visible("[value=check]"));
  await studio.setBackEnd(null);
  const updated = [...publicationText, "新版條款。"];
  const nextEdition = { ...settings, publicationText: updated,
    SELF_PUBLISH_TERMS_SHA256: createHash("sha256").update(updated.join("")).digest("hex") };
  await studio.setSettings(nextEdition);
  await loads(page, () => page.clickButton("查詢上架結果"));
  assert.ok(!await ctx.visible("[value=retry]"));
  await baseline("publish-expired", { focus: "[value=renew]" });
  await studio.setSettings(settings);
  await loads(page, () => page.clickButton("查詢上架結果"));
  await baseline("publish-retry", { focus: "[value=retry]" });
  await studio.failMail(true);
  await loads(page, () => page.clickButton("重試這次發布"));
  await baseline("publish-mail", { error: "[role=alert]" });
  await loads(page, () => page.click('main a[href^="/works/"]'));
  await baseline("publish-listed", { focus: 'a[href*="/faces/d-standin0"]' });
  await unlist(ctx, settings, nextEdition, () => confirmation("relist"));

  const [title, renameWarning, , hint, save, pending, , , newName, refused] = block("studio-publish.md", "修改作品名稱");
  const detail = (await ctx.here()).split("?")[0]! + "?state=listed";
  await page.goto(detail);
  await baseline("rename-entry", { focus: "#rename" });
  await loads(page, () => ctx.keyPress("Enter", 13));
  assert.equal(await page.text("main h1"), title);
  assert.ok((await page.text("main")).includes(renameWarning!));
  assert.equal(await page.eval('document.querySelector("#new-name").value'), "夜晚");
  await baseline("rename-form", { focus: "#new-name" });
  const change = async (name: string) => {
    await page.eval('document.querySelector("#new-name").select()');
    await page.send("Input.insertText", { text: name });
    await loads(page, () => page.clickButton(save!));
  };
  await change(" 夏夜");
  await page.waitFor('document.activeElement.id === "new-name"', "the invalid name is ready for correction");
  assert.equal(await page.text("[role=alert]"), hint);
  await baseline("rename-invalid", { error: "[role=alert]" });
  await studio.setSettings({ ...settings, TEST_RENAME_LOST: true });
  await change("夏夜");
  assert.ok((await page.text("main")).includes(newName!));
  assert.equal(await page.text("main [role=status]"), pending);
  await baseline("rename-pending", { focus: "[value=check]" });
  await studio.setSettings(settings);
  await loads(page, () => ctx.keyPress("Enter", 13));
  await baseline("rename-retry", { focus: "[value=retry]" });
  await loads(page, () => ctx.keyPress("Enter", 13));
  assert.equal(await ctx.here(), detail + "#rename");
  assert.equal(await page.text("main h1"), "夏夜");
  await page.waitFor('document.activeElement.id === "rename"', "focus returns to the original rename link");
  await baseline("rename-done", { focus: "#rename" });
  const changes = await studio.askedOfBackEnd();
  assert.deepEqual(changes.map(c => c.method), ["rename", "renameStatus", "renameStatus", "rename"]);
  assert.deepEqual(changes[0], changes[3]);
  assert.deepEqual(Object.keys(changes[0]!).sort(), ["code", "designer", "method", "name", "operation", "version"]);
  await loads(page, () => ctx.keyPress("Enter", 13));
  await page.eval('document.querySelector("[name=version]").value = "1"');
  await change("舊名稱");
  assert.equal(await page.text("[role=alert]"), refused);
  await baseline("rename-stale", { error: "[role=alert]" });
  await loads(page, () => page.click('main a[href$="#rename"]'));
  assert.equal(await ctx.here(), detail + "#rename");
  assert.equal(await page.text("main h1"), "夏夜");

  const section = "在架作品的題材";
  const [edit, label, , note] = block("studio-topics.md", section);
  const [choose, explanation, saveTopics] = block("studio-topics.md", section, 1);
  const [missing, stale, , unknown] = block("studio-topics.md", section, 2);
  const topicsLink = "#topics";
  const topicsURL = detail.replace("?", "/topics?");
  const openTopics = () => loads(page, () => page.click(topicsLink));
  const submitTopics = () => loads(page, () => page.clickButton(saveTopics!));
  const selected = () => page.eval<string[]>('[...document.querySelectorAll("[name=subject]:checked")].map(box => box.value)');
  assert.equal(await page.text(topicsLink), edit);
  for (const line of [label, note]) assert.ok((await page.text(".listed-details")).includes(line!));
  await baseline("topics-entry", { focus: topicsLink });
  await loads(page, () => ctx.keyPress("Enter", 13));
  assert.equal(await ctx.here(), topicsURL);
  assert.equal(await page.text("main h1"), edit);
  assert.equal(await page.text("legend"), choose);
  assert.ok((await page.text("main")).includes(explanation!));
  assert.deepEqual(await selected(), ["nature"]);
  await baseline("topics-form", { focus: '[name=subject][value=nature]' });
  const oldVersion = await page.eval<string>('document.querySelector("[name=version]").value');
  await page.click("[value=nature]");
  await submitTopics();
  assert.equal(await page.text("[role=alert]"), missing);
  await baseline("topics-required", { error: "[role=alert]" });
  await page.click("[value=plants]");
  await page.click("[value=animals]");
  await submitTopics();
  assert.equal(await ctx.here(), detail + topicsLink);
  await page.waitFor('document.activeElement.id === "topics"', "focus returns to the topics link");
  assert.ok((await page.text(".listed-details")).includes("植物、動物"));
  await baseline("topics-saved", { focus: topicsLink });
  await openTopics();
  assert.deepEqual(await selected(), ["plants", "animals"]);
  await page.eval(`document.querySelector("[name=version]").value = ${JSON.stringify(oldVersion)}`);
  await page.click("[value=animals]");
  await submitTopics();
  assert.equal(await page.text("[role=alert]"), stale);
  assert.deepEqual(await selected(), ["plants", "animals"]);
  await baseline("topics-stale", { error: "[role=alert]" });
  await studio.setSettings({ ...settings, TEST_TOPICS: "empty" });
  await page.goto(topicsURL);
  assert.equal(await page.text("[role=alert]"), block("studio-topics.md", "分類提示")[1]);
  assert.equal(await page.eval('document.querySelector("main form") === null'), true);
  await baseline("topics-empty", { error: "[role=alert]" });
  await loads(page, () => page.click('main a[href$="#topics"]'));
  assert.equal(await ctx.here(), detail + topicsLink);
  await studio.setSettings({ ...settings, TEST_TOPICS_LOST: true });
  await openTopics();
  await submitTopics();
  assert.equal(await page.text("[role=alert]"), unknown);
  await baseline("topics-unknown", { error: "[role=alert]" });
  const edits = await studio.askedOfBackEnd();
  assert.deepEqual(edits.map(e => e.method), ["changeTopics", "changeTopics"]);
  assert.deepEqual(Object.keys(edits[0]!).sort(), ["code", "designer", "method", "operation", "subjects", "version"]);
  await studio.setSettings(settings);

  await page.goto(ORIGIN + "/account/delete");
  await loads(page, () => page.click('main a[href="/account"]'));
  assert.equal(await ctx.here(), ORIGIN + "/account");
  await loads(page, () => page.click(deletion));
  await loads(page, async () => { await page.eval('document.querySelector("main form").submit()'); });
  assert.equal(await page.text("[role=alert]"), block("studio.md", "帳號設定", 4).at(-1));
  assert.ok((await page.text("main")).includes(advice[2]!));
  await baseline("publish-delete-error", { focus: "input[aria-invalid=true]" });
  await page.click('input[name="confirm"]');
  await loads(page, () => page.click('form[action="/account/delete"] button'));
  assert.equal(await ctx.here(), ORIGIN + "/login");
  assert.deepEqual(await ctx.sessionCookies(), []);
});
