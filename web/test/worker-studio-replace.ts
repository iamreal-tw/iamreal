// Run independently with node --experimental-strip-types test/worker-studio-replace.ts.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import contract from "../../design/face-contract.json" with { type: "json" };
import { mailedCode } from "../../studio/test/harness.ts";
import { uploadFile } from "../../studio/test/work-forms.ts";
import { block } from "../../worker/test/copy.ts";
import { darkPicture, lightPicture } from "../../worker/test/face-pictures.ts";
import { ALICE, loads, register, saveAppearance, tabTools, waitForWorkEditor, waitForWorkSave, withStudio, workRevision, type StudioBrowser } from "./worker-studio-browser.ts";

export function runReplacement(screens?: string) {
  return withStudio("worker-studio-replace", ctx => replace(ctx, screens));
}

async function replace(ctx: StudioBrowser, screens = ctx.screens) {
  const { page, studio, ORIGIN, width, visible } = ctx;

  await width(1440);
  await register(ctx);
  await page.goto(ORIGIN + "/login");
  await page.type("#email", ALICE.email);
  await loads(page, () => page.click('form[action="/login"] button'));
  await page.type("#code", await mailedCode(studio, ALICE.email));
  await loads(page, () => page.click('form[action="/login/code"] button'));
  const [cookie] = await ctx.sessionCookies();
  const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", Cookie: cookie!.name + "=" + cookie!.value };
  const upload = await uploadFile(studio, ORIGIN + "/works", await lightPicture(), headers);
  assert.equal(upload.status, 303);
  const url = ORIGIN + upload.headers.get("Location");
  const settings = await studio.fetch(url, {
    method: "POST", headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ name: "百合", appearance: "ink", subject: "plants", revision: "1" }).toString(),
  });
  assert.equal(settings.status, 303);
  await page.goto(url);
  await waitForWorkEditor(page);
  const measurements = (tab = page) => tab.eval('[...document.querySelectorAll(".appearance-result")].map(e => e.textContent)');
  const light = await measurements();
  const shots = async (state: string, tab = page) => {
    const { width, shot, sideways } = tabTools(tab, screens);
    for (const w of [1024, 1440, 1920]) {
      await width(w);
      await tab.waitFor('[...document.images].every(i => !i.getClientRects().length || i.naturalWidth > 0)', state);
      assert.equal(await sideways(), 0);
      await shot(`studio-replace-${state}-${w}.png`, w);
    }
    await width(1440);
  };
  const [lifetime, restoreError, replaceError] = block("studio.md", "作品預覽裡的換圖", 1);
  const file = join(ctx.out, "dark.webp");
  const source = await page.eval<string>(`(async () => {
    const png = atob("${Buffer.from(await darkPicture()).toString("base64")}");
    const image = await createImageBitmap(new Blob([Uint8Array.from(png, ch => ch.charCodeAt(0))]));
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL("image/webp").split(",")[1];
  })()`);
  writeFileSync(file, Buffer.from(source, "base64"));
  async function selectFile(tab: typeof page, path: string) {
    const { root } = await tab.send("DOM.getDocument");
    const { nodeId } = await tab.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#replacement-picture" });
    await tab.send("DOM.setFileInputFiles", { nodeId, files: [path] });
    await tab.click("#picture-form button");
  }
  async function pick() {
    await selectFile(page, file);
    await page.waitFor('document.activeElement.matches("[data-picture-confirm]")', "confirm gets focus");
    assert.ok(!await visible("#work-appearance, #work-contrast, #picture-history"));
  }
  const viewPosition = () => page.eval(`(() => {
    const v = document.querySelector("#preview-card-context .preview-card-window");
    return [v.scrollLeft, v.scrollTop, v.querySelector(".preview-card-stage").offsetWidth];
  })()`);
  await page.click("#preview-zoom");
  await page.eval('document.querySelector(".preview-card-window").scrollTo(95, 108)');
  const position = [95, 108, contract.pageCopyWidthPx];
  assert.deepEqual(await viewPosition(), position);
  await pick();
  await shots("confirm");
  await page.click("[data-picture-cancel]");
  assert.ok(await visible("#replacement-picture:focus"));
  assert.equal(await workRevision(page), 2);
  assert.ok(!ctx.browser.requests.some(r => r.url.includes("/picture?")), "cancel sends no picture");
  assert.deepEqual(await viewPosition(), position);
  await pick();
  await ctx.keyPress("Enter", 13);
  await waitForWorkSave(page, 2, "saved even though ink fails on the new picture");
  assert.deepEqual(await viewPosition(), position);
  assert.equal(await page.text("#picture-history .note"), lifetime);
  await page.waitForFocus("#picture-compare:focus-visible");
  await ctx.keyPress("Enter", 13);
  assert.deepEqual(await viewPosition(), position);
  assert.notDeepEqual(await measurements(), light);
  assert.ok(await visible('.appearance-option [value="ink"]:checked'));
  const previous = await page.eval('document.querySelector("#picture-before img.face").src');
  assert.match(previous, /^blob:/);
  const guidelines = '.work-toolbar a[href="/guidelines"]';
  await page.eval(`document.querySelector(${JSON.stringify(guidelines)}).focus()`);
  await ctx.keyPress("Enter", 13);
  await page.waitForFocus("#work-guidelines-drawer[open] button");
  const [guidelinesTitle] = block("studio.md", "畫布的規範抽屜");
  assert.equal(await page.text("#work-guidelines-title"), guidelinesTitle);
  assert.ok(await visible('#work-guidelines-drawer a[href="/trial#guidelines"][target="_blank"]'));
  assert.ok(await page.eval(`(() => {
    const drawer = document.querySelector("#work-guidelines-drawer").getBoundingClientRect();
    return drawer.right === innerWidth && drawer.left > innerWidth / 2;
  })()`));
  await page.click('#work-guidelines-drawer .guideline-outline a[href="/guidelines#content"]');
  await page.waitForFocus("#work-guidelines-drawer #content");
  await ctx.keyPress("Escape", 27);
  await page.waitForFocus(guidelines);
  assert.ok(!await visible("#work-guidelines-drawer"));
  assert.equal(await page.eval("location.href"), url);
  assert.deepEqual(await viewPosition(), position);
  assert.equal(await page.eval('document.querySelector("#picture-before img.face").src'), previous);
  assert.ok(await visible("#picture-restore"));
  await page.click("#preview-fit");
  await shots("pair");
  assert.deepEqual(await page.eval(`[...document.querySelectorAll("#picture-comparison .preview-short img.face")]
    .map(image => image.naturalWidth)`), [contract.submission.widthPx, contract.submission.widthPx]);
  assert.ok(await visible("#preview-contexts"), "comparison keeps the context switcher");
  assert.ok(await visible("#preview-zoom"), "comparison keeps zoom");
  await page.click('[name="preview"][value="long"]');
  for (const view of ["small", "comment", "standard"]) {
    await page.click('#preview-contexts input[value="' + view + '"]');
    for (const side of ["#picture-before", "#picture-after"]) {
      const part = side + ' [data-preview-part="' + view + '"]';
      if (view !== "standard") {
        const crop = view === "small" ? ".preview-thumbnail:has(.current-face)" : ".preview-comment-face";
        assert.ok(await visible(part + " " + crop + " .preview-mark"), side + " " + crop);
        const src = await page.eval(`document.querySelector('${part} ${crop} img').src`);
        if (side === "#picture-before") assert.equal(src, previous);
        else assert.match(src, /picture=2$/);
      } else {
        assert.ok(await visible(part + " .preview-long .preview-mark"), side + " " + view);
        assert.ok(await visible(part + " .preview-long .ink-dark"));
      }
    }
    if (view === "comment") await shots("crops");
  }

  // Give the two windows classic scrollbars, even on a Mac with overlay scrollbars.
  await page.eval(`(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(".preview-card-window::-webkit-scrollbar { width: 15px; height: 15px; }");
    document.adoptedStyleSheets.push(sheet);
  })()`);
  await page.click("#preview-zoom");
  await page.click("#zoom-in");
  await page.waitFor(`[...document.querySelectorAll("#picture-comparison .preview-card-window")].every(v =>
    Math.abs((v.scrollHeight - v.clientHeight) / 2 - v.scrollTop) < 1)`, "both views centered");
  await page.eval('document.querySelector("#picture-before .preview-card-window").scrollTo(750, 410)');
  await page.waitFor('document.querySelector("#picture-after .preview-card-window").scrollTop === 410', "scroll both cards", 3000);
  assert.deepEqual(await viewPosition(), [750, 410, 1500]);
  assert.ok(await page.eval(`[...document.querySelectorAll("#picture-comparison .preview-card-window")].every(v => {
    const mark = v.querySelector(".preview-long .preview-mark").getBoundingClientRect();
    const rect = v.getBoundingClientRect();
    return v.offsetWidth - v.clientWidth === 15 && v.scrollLeft === 750 && v.scrollTop === 410
      && mark.left >= rect.left && mark.right <= rect.left + v.clientWidth
      && mark.top >= rect.top && mark.bottom <= rect.top + v.clientHeight;
  })`));
  await page.click("#preview-fit");
  assert.ok(await page.eval(`[...document.querySelectorAll("#picture-comparison .preview-card-window")]
    .every(v => v.clientWidth === v.scrollWidth && v.clientHeight === v.scrollHeight)`));
  await page.eval("document.adoptedStyleSheets.pop(); undefined");

  // Drop the response after the server has already written the picture.
  async function loseResponse(start: () => Promise<void>) {
    await page.send("Fetch.enable", { patterns: [{ urlPattern: url + "/picture?*", requestStage: "Response" }] });
    const { requestId } = await page.during("Fetch.requestPaused", start);
    assert.ok(!await visible("#work-contrast, #current-work-state"));
    assert.ok(await page.eval('document.querySelector("#picture-restore").disabled'));
    await page.send("Fetch.failRequest", { requestId, errorReason: "ConnectionClosed" });
    await page.send("Fetch.disable");
    await page.waitFor('!!document.querySelector("#picture-error").textContent', "lost response");
    assert.ok(!await visible("#work-contrast, #current-work-state"));
  }
  await page.click("#picture-compare");
  const displayed = await page.eval('document.querySelector("#preview-card-context img.face").src');
  await loseResponse(() => page.click("#picture-restore"));
  assert.equal(await page.text("#picture-error"), restoreError);
  assert.ok(await visible("#picture-restore:focus"));
  await shots("lost");
  // The server has retired this version. Toggling must not fetch it again.
  await page.click("#picture-compare");
  assert.equal(await page.eval('document.querySelector("#picture-after img.face").src'), displayed);
  assert.ok(await page.eval(`Promise.all([...document.querySelectorAll("#picture-after img.face")]
    .map(image => image.decode())).then(() => true, () => false)`), "the displayed picture survives a stale comparison");
  assert.ok(!await visible("#work-contrast, #current-work-state"));

  const other = await ctx.browser.newPage();
  await other.goto(url);
  await waitForWorkEditor(other);
  assert.equal(await workRevision(other), 4);
  await saveAppearance(other, "standard");
  const next = join(ctx.out, "next.png");
  writeFileSync(next, await darkPicture());
  await selectFile(other, next);
  await waitForWorkSave(other, 5, "another tab replaces the restored picture");
  await other.click("#picture-compare");
  assert.ok(await other.eval(`[...document.querySelectorAll("#picture-comparison .preview-short .ink-light .shade")]
    .filter(layer => layer.getClientRects().length).length === 2`));
  await page.send("Page.bringToFront");
  await page.click("#picture-restore");
  const changed = block("studio.md", "作品的錯誤訊息")[16];
  await page.waitFor(`document.querySelector("#picture-error").textContent === ${JSON.stringify(changed)}`, "stale restoration refused");
  await shots("stale");
  await page.goto(url);
  await waitForWorkEditor(page);
  assert.equal(await workRevision(page), 6);
  assert.ok(!await visible("#picture-history"));
  assert.ok(await page.eval(`(() => {
    const image = new Image();
    image.src = ${JSON.stringify(previous)};
    return image.decode().then(() => false, () => true);
  })()`), "previous image released");
  await other.send("Page.bringToFront");
  await other.click("#picture-restore");
  await waitForWorkSave(other, 6, "restore remeasured");
  assert.ok(await other.eval(`document.querySelector('[name="appearance"]:checked').value === "standard"
    && document.activeElement.matches('[name="preview"]:checked')`));
  assert.deepEqual(await measurements(other), light);
  await shots("restored", other);
  await loads(other, () => other.click("#work-submit button"));
  assert.ok(await other.eval(`document.querySelector("#name").value === "百合" &&
    document.querySelector('[name="subject"][value="plants"]').checked`));

  await page.send("Page.bringToFront");
  await page.goto(url);
  await waitForWorkEditor(page);
  await loseResponse(() => selectFile(page, next));
  assert.equal(await page.text("#picture-error"), replaceError);
  await shots("lost-replacement");
  await page.goto(url);
  await waitForWorkEditor(page);
  assert.equal(await workRevision(page), 8);

  // Neither tab has an editor script to supply or check the revision.
  for (const tab of [page, other]) {
    await tab.send("Emulation.setScriptExecutionDisabled", { value: true });
    await tab.goto(url);
  }
  const first = join(ctx.out, "light.png");
  writeFileSync(first, await lightPicture());
  await loads(other, () => selectFile(other, first));
  const latest = await workRevision(other);
  assert.equal(latest, 9);
  await page.send("Page.bringToFront");
  await loads(page, () => selectFile(page, next));
  assert.equal(await page.text(".work-settings [role=alert]"), changed);
  assert.equal(await workRevision(page), latest);
  await shots("plain-conflict");
  await loads(page, () => page.click(".work-settings [role=alert] a"));
  assert.equal(await page.eval("location.href"), url);
  assert.equal(await workRevision(page), latest);
  assert.deepEqual(await measurements(), light);
  await loads(page, () => page.click(guidelines));
  assert.equal(await page.eval("location.pathname"), "/guidelines");
  assert.equal(await page.text("h1"), guidelinesTitle);
  assert.ok(await visible("#content"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runReplacement();
