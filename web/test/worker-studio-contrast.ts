// Run against the local Studio with node --experimental-strip-types test/worker-studio-contrast.ts.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import contract from "../../design/face-contract.json" with { type: "json" };
import { mailedCode } from "../../studio/test/harness.ts";
import { uploadFile } from "../../studio/test/work-forms.ts";
import { block } from "../../worker/test/copy.ts";
import { encodePng, lightPicture } from "../../worker/test/face-pictures.ts";
import { ALICE, loads, register, tabTools, waitForWorkEditor, waitForWorkSave, withStudio, workRevision, type StudioBrowser } from "./worker-studio-browser.ts";

// Keep the test account isolated, but include the screenshots in the calling scenario.
export function runContrast(screens?: string) {
  return withStudio("worker-studio-contrast", ctx => contrast(ctx, screens));
}

async function contrast(ctx: StudioBrowser, screens = ctx.screens) {
  const { page, studio, ORIGIN, browser, width, keyPress } = ctx;
  const { shot } = tabTools(page, screens);
  await width(1440);
  await register(ctx);
  await page.goto(ORIGIN + "/login");
  await page.type("#email", ALICE.email);
  await loads(page, () => page.click('form[action="/login"] button'));
  await page.type("#code", await mailedCode(studio, ALICE.email));
  await loads(page, () => page.click('form[action="/login/code"] button'));
  const [cookie] = await ctx.sessionCookies();
  const light = await lightPicture();
  const upload = await uploadFile(studio, ORIGIN + "/works", light, {
    Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", Cookie: cookie!.name + "=" + cookie!.value,
  });
  assert.equal(upload.status, 303);
  const url = ORIGIN + upload.headers.get("Location");
  await page.goto(url);
  await waitForWorkEditor(page);
  const posts = () => browser.requests.filter(r => r.url === url && r.method === "POST").length;
  const chosen = () => page.eval('document.querySelector("[name=appearance]:checked").value');
  const choices = () => page.eval<string[]>(`[...document.querySelectorAll(".appearance-result")].map(label => label.textContent)`);
  const [passes, fails] = block("studio.md", "組合的對比");
  const withoutRatio = (result: string) => result.replace(/\d+\.\d{2}(?=:1)/, "N");
  const shown = () => page.eval(`(() => {
    const card = document.querySelector(".preview-short .proof-card");
    return card.matches(".ink-dark") ? "ink" : card.querySelector(".shade-deep") ? "deep"
      : card.querySelector(".shade-light") ? "light" : card.querySelector(".shade") ? "standard" : "none";
  })()`);
  const move = async (selector: string) => {
    const point = await page.eval<{ x: number; y: number }>(`(() => {
      const box = document.querySelector('${selector}').getBoundingClientRect();
      return { x: box.left + 10, y: box.top + 10 };
    })()`);
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  };
  assert.equal(await chosen(), "ink");
  const initialResults = await choices();
  assert.equal(initialResults.length, 5);
  assert.ok(initialResults.every(result => [passes, fails].includes(withoutRatio(result))));
  assert.equal(withoutRatio(initialResults[4]!), passes);
  await page.waitFor(`[...document.querySelectorAll(".appearance-short img")].filter(img => img.complete && img.naturalWidth > 0).length === 5`, "five thumbnails of the uploaded work");
  for (const value of ["none", "light", "standard", "deep", "ink"]) {
    await move('.appearance-option:has(input[value="' + value + '"])');
    assert.equal(await shown(), value);
    assert.equal(await chosen(), "ink");
    await move(".preview-card-window");
    assert.equal(await shown(), "ink");
  }
  await page.eval('document.querySelector("[name=appearance]:checked").focus()');
  await keyPress("ArrowLeft", 37);
  assert.equal(await shown(), "deep");
  await move('.appearance-option:has(input[value="none"])');
  assert.equal(await shown(), "none");
  await move(".preview-card-window");
  assert.equal(await shown(), "deep", "leaving the hover restores the keyboard preview");
  assert.equal(await page.text("#work-checking"), await page.text('.appearance-option:has(input[value="deep"]) .appearance-result'));
  assert.equal(await chosen(), "ink");
  await page.eval("new Promise(resolve => setTimeout(resolve, 600))");
  await keyPress("Tab", 9);
  assert.equal(await shown(), "ink");
  assert.equal(posts(), 0);
  const revision = await workRevision(page);
  await page.eval('document.querySelector("[name=appearance]:checked").focus()');
  await keyPress("ArrowLeft", 37);
  await keyPress("Enter", 13);
  await waitForWorkSave(page, revision, "confirmed appearance");
  assert.equal(await chosen(), "deep");
  assert.equal(posts(), 1);
  await page.goto(url);
  await waitForWorkEditor(page);
  assert.equal(await chosen(), "deep", "opening a saved draft preserves the designer's choice");

  const copy = block("studio-contrast.md", "固定帳號的對比");
  assert.equal(await page.text("[data-preview-hint]"), block("studio-contrast.md", "暫看外觀")[0]);
  await page.click("#work-contrast summary");
  const problem = '#work-contrast a[href="/guidelines#text-contrast"]';
  assert.ok(await page.eval(`document.querySelector('${problem}').getBoundingClientRect().height >= 44`));
  await page.click(problem);
  await page.waitForFocus("#text-contrast a");
  await page.eval("history.back(); void 0");
  await page.waitForFocus(problem);
  const table = await page.text("#work-contrast table");
  for (const line of copy.slice(0, 4)) assert.ok(table.includes(line));
  assert.equal(await page.text("[data-jump-hint]"), copy[4]);
  assert.equal(await page.text("[data-apply]"), copy[6]);
  await page.click('[name=preview][value=custom]');
  await page.type("#preview-account", "alice");
  await page.click('[name=preview-context][value=small]');
  await page.eval('document.querySelector("#work-appearance").scrollIntoView()');
  await move('.appearance-option:has(input[value="ink"])');
  assert.ok(await ctx.visible(".preview-short .ink-dark"), "even thumbnail previews can try the lettering");
  await move(".preview-card-window");
  assert.ok(await ctx.visible('[data-preview-part="small"]'));
  assert.equal(await chosen(), "deep");
  assert.equal(await page.text("#work-contrast table"), table);
  const target = '[data-jump="long"][data-block="signed"]';
  await page.eval(`document.querySelector('${target}').focus()`);
  await keyPress("Enter", 13);
  await ctx.previewLoaded("long");
  assert.ok(await ctx.visible('.preview-long .contrast-frames [data-block="signed"][stroke-width]'));
  assert.ok(await ctx.visible(".preview-long .preview-mark"));
  await page.waitForFocus(target + ":focus-visible");
  assert.equal(posts(), 1);
  const shots = async (name: string) => {
    for (const w of [1024, 1440, 1920]) {
      await width(w);
      await page.eval("document.fonts.ready");
      const file = `studio-contrast-${name}-${w}.png`;
      await page.waitForPaint(file);
      assert.equal(await ctx.sideways(), 0);
      assert.ok(await page.eval(`[...document.querySelectorAll(".work-settings,#work-contrast")].every(e => e.scrollWidth <= e.clientWidth)`));
      await shot(file, w);
    }
  };
  await shots("jump");
  const beforeApply = await workRevision(page);
  await page.click("[data-apply]");
  await waitForWorkSave(page, beforeApply, "apply the passing ink option");
  assert.equal(posts(), 2);
  assert.equal(await chosen(), "ink");
  assert.ok(await ctx.visible("#work-contrast summary[data-guideline-rules]"));
  assert.ok(!await ctx.visible("[data-jump]"));
  assert.ok(await page.eval('document.activeElement.matches("#work-contrast summary")'));
  assert.equal(await page.eval('document.querySelector("#work-contrast details").open'), false);
  await page.goto(url);
  await waitForWorkEditor(page);
  assert.equal(await page.eval('document.querySelector("#work-contrast details").open'), false);
  await shots("pass");
  await page.eval('document.querySelector("[name=appearance]:checked").focus()');
  await keyPress("ArrowLeft", 37);
  await shots("preview");
  await page.waitForFocus("[name=appearance]:focus-visible");
  await keyPress("Tab", 9);

  // The first response is already on its way when the designer selects again.
  const select = (value: string) => page.eval(`document.querySelector('[name=appearance][value="${value}"]').click()`);
  await page.send("Fetch.enable", { patterns: [{ urlPattern: url, requestStage: "Response" }] });
  const { requestId } = await page.during("Fetch.requestPaused", () => select("standard"));
  const { requestId: latest } = await page.during("Fetch.requestPaused", async () => {
    await select("ink");
    await page.send("Fetch.continueRequest", { requestId });
  });
  assert.equal(await page.text("#work-checking"), block("studio.md", "對比的摘要")[1]);
  await shots("checking");
  assert.ok(!await ctx.visible("#work-contrast summary"));
  assert.ok(await page.eval('!!document.querySelector("#work-contrast summary[data-guideline-rules]")'), "a superseded response never replaces the last displayed check");
  await page.click('#desk-nav a[href="/guidelines"]');
  await page.waitForFocus(".desk-guidelines h1");
  await page.send("Fetch.continueRequest", { requestId: latest });
  await page.send("Fetch.disable");
  await waitForWorkSave(page, beforeApply + 2, "latest result");
  assert.ok(await ctx.visible(".desk-guidelines"), "the save completes while reading the guidelines");
  await page.click("[data-resume]");
  await page.waitForFocus('#desk-nav a[href="/guidelines"]');

  await loads(page, () => page.click("#work-submit button"));
  const detailsRevision = await workRevision(page);
  await page.type("#name", "海棠花玻璃・夜晚");
  await page.click('#work-subjects input[value="plants"]');
  await waitForWorkSave(page, detailsRevision, "save complete submission details");
  assert.ok(await page.eval('!document.querySelector("#work-submit button").disabled'));
  await page.goto(url);
  await waitForWorkEditor(page);

  const other = await browser.newPage();
  await other.goto(url);
  await waitForWorkEditor(other);
  // The other editor stays open for the stale-save check. A hidden tab can
  // receive clicks yet stop producing frames for Page.captureScreenshot.
  await page.send("Page.bringToFront");
  // The bright date and black background behind the username cannot both pass.
  const { widthPx, heightPx } = contract.submission;
  const bright = new Uint8Array(widthPx * 3).fill(200);
  const dark = new Uint8Array(bright.length);
  const file = join(ctx.out, "split.png");
  writeFileSync(file, encodePng({
    width: widthPx, height: heightPx, colourType: 2,
    rows: Array.from({ length: heightPx }, (_, y) => y < heightPx / 2 ? bright : dark),
  }));
  const { root } = await page.send("DOM.getDocument");
  const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#replacement-picture" });
  await page.send("DOM.setFileInputFiles", { nodeId, files: [file] });
  const previous = await workRevision(page);
  // A measurement refusal keeps the old picture and its result. The next attempt can succeed.
  await page.send("Fetch.enable", { patterns: [{ urlPattern: url + "/picture?*", requestStage: "Request" }] });
  const { requestId: replacement } = await page.during("Fetch.requestPaused", () => page.click("#picture-form button"));
  await page.send("Fetch.fulfillRequest", {
    requestId: replacement, responseCode: 400,
    body: Buffer.from(JSON.stringify({ message: copy[9] })).toString("base64"),
  });
  await page.send("Fetch.disable");
  await page.waitFor('!!document.querySelector("#picture-error").textContent', "measurement failed");
  assert.equal(await page.text("#picture-error"), copy[9]);
  assert.equal(await workRevision(page), previous);
  assert.ok(!await ctx.visible("#work-save-retry"));
  await shots("measurement-error");

  // An unanswered request might have committed. The old result must stay
  // hidden and the designer must be able to retry without submitting it.
  async function replaceWithoutReply(requestStage: "Request" | "Response") {
    await page.send("Fetch.enable", { patterns: [{ urlPattern: url + "/picture?*", requestStage }] });
    const paused = await page.during("Fetch.requestPaused", () => page.click("#picture-form button"));
    if (requestStage === "Response") assert.equal(paused.responseStatusCode, 200);
    await page.send("Fetch.failRequest", { requestId: paused.requestId, errorReason: "Failed" });
    await page.send("Fetch.disable");
    await page.waitFor(`document.querySelector("#work-checking").textContent === ${JSON.stringify(block("studio.md", "對比的摘要")[2])}`, "unconfirmed replacement");
    assert.ok(await page.eval('document.querySelector("#work-submit button").disabled'));
    assert.ok(!await ctx.visible("#work-contrast summary"));
    assert.equal(await page.eval('getComputedStyle(document.querySelector(".appearance-result")).visibility'), "hidden");
  }
  await replaceWithoutReply("Request");
  await page.click("#picture-form button");
  await waitForWorkSave(page, previous, "replacement measurements");
  await page.click("#work-contrast summary");
  await page.click('[data-jump="short"][data-block="account"]');
  assert.ok((await page.text("#work-contrast")).includes(copy[8]!));
  assert.ok(!await ctx.visible("[data-apply]"));
  assert.deepEqual((await choices()).map(withoutRatio), Array(5).fill(fails));
  await shots("no-solution");
  await select("deep");
  await waitForWorkSave(page, previous + 1, "save even with no passing combination");

  // The replacement has a bright top and dark bottom. Keep the top left, then reset.
  const comment = async () => {
    await page.click('[name=preview-context][value=comment]');
    await page.waitFor('document.querySelector(".preview-comment-face img").naturalWidth > 0', "comment picture");
    return page.eval<number[]>(`(() => {
      const frame = document.querySelector(".preview-comment-face").getBoundingClientRect();
      const image = document.querySelector(".preview-comment-face img").getBoundingClientRect();
      return [frame.width, image.left - frame.left, image.top - frame.top, image.width].map(Math.round);
    })()`);
  };
  const initial = await comment();
  const adjust = async () => {
    await page.click("[data-comment-crop]");
    await page.waitFor('!!document.querySelector("dialog.picture-crop[open]")', "comment crop opens");
  };
  await adjust();
  await page.eval('document.querySelector(".picture-crop input").focus()');
  await keyPress("End", 35);
  const point = await page.eval<{ x: number; y: number }>(`(() => {
    const box = document.querySelector(".picture-crop canvas").getBoundingClientRect();
    return { x: box.left + 10, y: box.top + 10 };
  })()`);
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
  for (const [x, y] of [[point.x + 20, point.y + 20], [point.x + 1500, point.y + 900]]) {
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 });
  }
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x + 1500, y: point.y + 900, button: "left" });
  await width(900, 620);
  assert.ok(await page.eval(`document.querySelector("#preview-account-choice").getBoundingClientRect().bottom <=
    document.querySelector(".work-settings").getBoundingClientRect().top`), "the open crop fits above the inspector");
  await width(1440);
  const beforeReading = posts();
  const pending = await page.eval('document.querySelector(".picture-crop input").value');
  const guide = '#desk-nav a[href="/guidelines"]';
  await page.click('[name=preview-context][value=small]');
  for (const back of [false, true]) {
    await page.click(guide);
    await page.waitForFocus(".desk-guidelines h1");
    if (back) await page.eval("history.back(); void 0");
    else await page.click("[data-resume]");
    await page.waitForFocus(guide);
    assert.ok(await ctx.visible(".preview-thumbnails"));
    await page.click('[name=preview-context][value=comment]');
    assert.equal(await page.eval('document.querySelector(".picture-crop input").value'), pending);
    assert.equal(posts(), beforeReading);
    if (!back) await page.click('[name=preview-context][value=small]');
  }
  await page.click("[data-crop-confirm]");
  await waitForWorkSave(page, previous + 2, "save comment crop");
  await page.goto(url);
  await waitForWorkEditor(page);
  const cropped = await comment();
  assert.deepEqual(cropped.slice(0, 3), [60, 0, 0]);
  assert.ok(cropped[3]! > initial[3]!);
  await adjust();
  await page.click("[data-crop-reset]");
  await page.click("[data-crop-confirm]");
  await waitForWorkSave(page, previous + 3, "reset comment crop");
  await page.goto(url);
  await waitForWorkEditor(page);
  assert.deepEqual(await comment(), initial);

  await other.send("Page.bringToFront");
  await other.click('.appearance-option:has(input[value="light"])');
  await other.waitFor('!document.querySelector("#work-save-error").hidden', "a stale tab must reload");
  assert.equal(await other.text("#work-checking"), block("studio.md", "對比的摘要")[2]);
  assert.equal(await other.text("#work-save-status"), block("studio.md", "自動儲存的狀態")[2]);
  await other.click("#work-submit button");
  assert.equal(await other.eval("location.href"), url);
  assert.ok(await other.eval('document.activeElement.matches("#work-save-retry")'));

  await page.send("Page.bringToFront");
  await loads(page, () => page.click("#work-submit button"));
  assert.equal(new URL(await page.eval<string>("location.href")).pathname, new URL(url).pathname + "/submit");
  assert.ok(await page.eval('document.querySelector("#work-submit button").disabled'));

  await page.goto(url);
  await waitForWorkEditor(page);
  assert.equal(await chosen(), "deep", "a failing appearance can be saved and reopened");
  const lightFile = join(ctx.out, "light.png");
  writeFileSync(lightFile, light);
  const reopened = await page.send("DOM.getDocument");
  const input = await page.send("DOM.querySelector", { nodeId: reopened.root.nodeId, selector: "#replacement-picture" });
  await page.send("DOM.setFileInputFiles", { nodeId: input.nodeId, files: [lightFile] });
  const beforeLostReply = await workRevision(page);
  await replaceWithoutReply("Response");
  await page.goto(url);
  await waitForWorkEditor(page);
  assert.equal(await workRevision(page), beforeLostReply + 1, "reload recovers the replacement that committed");
  assert.equal(await chosen(), "deep");
  assert.deepEqual(await choices(), initialResults);
  assert.ok(await page.eval('!document.querySelector("#work-submit button").disabled'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runContrast();
