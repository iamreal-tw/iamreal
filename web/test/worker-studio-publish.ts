// The publication rehearsal, including an edit made before the deferred script takes over.
import assert from "node:assert/strict";
import { STUDIO_DESKTOP_WIDTHS } from "./screen-list.ts";
import { unlist } from "./worker-studio-unlist.ts";
import { copyDraft } from "./worker-studio-copy-draft.ts";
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
  const [failed, unavailable] = block("studio-publish.md", "發布結果");
  assert.equal(await page.text("[role=alert]"), failed);
  assert.ok(!await ctx.visible("main form"));
  await baseline("publish-failed", { error: "[role=alert]" });
  await reload();
  assert.equal(await page.text("[role=alert]"), unavailable);
  assert.ok(!await ctx.visible("main form"));
  await baseline("publish-unavailable", { error: "[role=alert]" });
  await loads(page, () => page.click('main a[href^="/#work-"]'));
  assert.ok(await page.eval('document.activeElement.id === location.hash.slice(1) && location.hash.startsWith("#work-")'));
  await page.goto(ORIGIN + "/account");
  const deletion = 'a[href="/account/delete"]';
  await loads(page, () => page.click(deletion));
  const advice = block("studio.md", "自行上下架後的刪除帳號頁").map(line => line.replace(/\[([^\]]+)\]\(網址\)/g, "$1"));
  await studio.setSettings({ STUDIO: settings.STUDIO });
  await reload();
  const fallback = await page.text("main");
  assert.ok(!fallback.includes("查詢") && fallback.includes("送出下架要求"));
  await baseline("publish-rollback", { focus: 'main a[href="/#works"]' });
  await studio.setSettings(settings);
  await reload();
  const warning = await page.text("main");
  for (const line of advice) assert.ok(warning.includes(line), line);
  assert.ok(!warning.includes("送出下架要求"));
  assert.doesNotMatch(warning, /雜湊|查詢|來信/);
  await baseline("publish-delete", { focus: 'main a[href="/#works"]' });
  await loads(page, () => ctx.keyPress("Enter", 13));
  assert.equal(await ctx.here(), ORIGIN + "/#works");
  await loads(page, () => page.click(".wall .works a"));
  assert.equal(await page.text("[role=alert]"), unavailable);
  await studio.setBackEnd(null);
  const updated = [...publicationText, "新版條款。"];
  const nextEdition = { ...settings, publicationText: updated,
    SELF_PUBLISH_TERMS_SHA256: createHash("sha256").update(updated.join("")).digest("hex") };
  await studio.setSettings(nextEdition);
  await reload();
  await page.waitFor('document.querySelector("#work-editor")', "a closed unwritten operation returns to the draft");
  await loads(page, () => page.click("#work-submit button"));
  assert.ok(await page.eval('!document.querySelector("#work-confirm :checked")'));
  assert.ok((await page.text(".terms")).includes("新版條款。"));
  await baseline("publish-renew", { focus: "#name" });
  await studio.setSettings(settings);
  await reload();
  await studio.failMail(true);
  await agree();
  await loads(page, () => page.clickButton("發布"));
  await baseline("publish-mail", { error: "[role=alert]" });
  await loads(page, () => page.click('main a[href^="/works/"]'));
  await baseline("publish-listed", { focus: 'a[href*="/faces/d-standin0"]' });
  await copyDraft(ctx, settings);
  await unlist(ctx, settings, nextEdition, () => confirmation("relist"));

  const [title, renameWarning, , hint, save, refused] = block("studio-publish.md", "修改作品名稱");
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
  assert.equal(await page.text("main [role=alert]"), failed);
  await baseline("rename-failed", { error: "[role=alert]" });
  await studio.setSettings(settings);
  await reload();
  assert.equal(await ctx.here(), detail);
  assert.equal(await page.text("main h1"), "夜晚");
  await loads(page, () => page.click("#rename"));
  await change("夏夜");
  assert.equal(await ctx.here(), detail + "#rename");
  assert.equal(await page.text("main h1"), "夏夜");
  await page.waitFor('document.activeElement.id === "rename"', "focus returns to the original rename link");
  await baseline("rename-done", { focus: "#rename" });
  const changes = await studio.askedOfBackEnd();
  assert.deepEqual(changes.map(c => c.method), ["rename", "renameStatus", "rename"]);
  assert.deepEqual(changes[0], changes[2]);
  assert.deepEqual(Object.keys(changes[0]!).sort(), ["code", "designer", "method", "name", "operation", "version"]);
  await loads(page, () => ctx.keyPress("Enter", 13));
  await page.eval('document.querySelector("[name=version]").value = "1"');
  await change("舊名稱");
  assert.equal(await page.text("[role=alert]"), refused);
  await baseline("rename-stale", { error: "[role=alert]" });
  await loads(page, () => page.click('main a[href$="#rename"]'));
  assert.equal(await ctx.here(), detail + "#rename");
  assert.equal(await page.text("main h1"), "夏夜");

  const seriesCopy = block("studio-publish.md", "整理系列");
  await page.goto(detail);
  await baseline("series-entry", { focus: "#series" });
  await loads(page, () => ctx.keyPress("Enter", 13));
  assert.equal(await page.text("main h1"), seriesCopy[0]);
  await baseline("series-form", { focus: "#membership" });
  const choose = async (value: string, name = "") => {
    await page.eval(`document.querySelector("#membership").value = ${JSON.stringify(value)}`);
    await page.eval('document.querySelector("#new-series").select()');
    if (name) await page.send("Input.insertText", { text: name });
    await loads(page, () => page.click("[value=move]"));
  };
  await choose("new", " 山林");
  assert.equal(await page.text("[role=alert]"), hint);
  await page.waitFor('document.activeElement.id === "new-series"', "correct the new series name");
  await baseline("series-invalid", { error: "[role=alert]" });
  await studio.setSettings({ ...settings, TEST_SERIES_LOST: true });
  await choose("new", "山林");
  assert.equal(await page.text("[role=alert]"), failed);
  await baseline("series-failed", { error: "[role=alert]" });
  await reload();
  assert.equal(await ctx.here(), detail);
  assert.equal(await page.text("[role=alert]"), unavailable);
  assert.ok(await page.eval('!document.querySelector("main form")'));
  await baseline("series-unavailable", { error: "[role=alert]" });
  await studio.setSettings(settings);
  await reload();
  assert.equal(await ctx.here(), detail);
  assert.ok(!(await page.text(".listed-details")).includes("山林"));
  await loads(page, () => page.click("#series"));
  await choose("new", "山林");
  const edits = (await studio.askedOfBackEnd()).filter(c => String(c.method).startsWith("organize"));
  assert.deepEqual(edits.map(c => c.method), ["organize", "organizeStatus", "organizeStatus", "organize"]);
  assert.deepEqual(edits[0], edits[3]);
  const returned = async (name: string) => {
    assert.equal(await ctx.here(), detail + "#series");
    await page.waitFor('document.activeElement.id === "series"', "the series link receives focus");
    assert.ok((await page.text(".listed-details")).includes(name));
  };
  await returned("山林");
  await baseline("series-joined", { focus: "#series" });
  await loads(page, () => ctx.keyPress("Enter", 13));
  const nameGroup = async (name: string) => {
    await page.eval('document.querySelector("#group-name").select()');
    await page.send("Input.insertText", { text: name });
    await loads(page, () => page.click("[value=rename]"));
  };
  await nameGroup("海邊");
  assert.equal(await page.text("[role=alert]"), seriesCopy[10]);
  await page.waitFor('document.activeElement.id === "group-name"', "correct the conflicting name");
  await baseline("series-duplicate", { error: "[role=alert]" });
  await nameGroup("春日");
  await returned("春日");
  await baseline("series-renamed", { focus: "#series" });
  await page.goto(ORIGIN + "/?state=listed");
  assert.equal(await page.text(".wall-series h3"), "春日");
  await baseline("series-wall", { focus: "[data-upload-series]" });
  await page.goto(detail + "#series");
  await loads(page, () => page.click("#series"));
  await choose("none");
  await returned("不屬於任何系列");
  await baseline("series-leave", { focus: "#series" });
  await loads(page, () => ctx.keyPress("Enter", 13));
  await page.eval('document.querySelector("[name=version]").value = "1"');
  await choose("new", "舊表單");
  assert.equal(await page.text("[role=alert]"), seriesCopy[11]);
  await baseline("series-stale", { error: "[role=alert]" });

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
