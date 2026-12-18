// Run with node --experimental-strip-types web/test/worker-studio-upload.ts.
import assert from "node:assert/strict";
import { truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import contract from "../../design/face-contract.json" with { type: "json" };
import { mailedCode } from "../../studio/test/harness.ts";
import { block } from "../../worker/test/copy.ts";
import { darkPicture, encodePng, lightPicture } from "../../worker/test/face-pictures.ts";
import { Canvas, png } from "../../worker/src/raster.ts";
import type { Page } from "./e2e/cdp.ts";
import { STUDIO_DESKTOP_WIDTHS } from "./studio-widths.ts";
import { ALICE, loads, register, tabTools, waitForWorkEditor, withStudio, type StudioBrowser } from "./worker-studio-browser.ts";

const { widthPx, heightPx } = contract.submission;
const ROWS = ".upload-queue > li";
const row = (number: number) => ROWS + ":nth-child(" + number + ")";
const submit = "[data-upload-submit]";
const pick = "[data-upload-pick]";
const emptyDrop = "[data-upload-empty]";

async function choose(page: Page, files: readonly string[], button = pick) {
  await page.send("Page.setInterceptFileChooserDialog", { enabled: true });
  try {
    const { backendNodeId, mode } = await page.during("Page.fileChooserOpened", () => page.click(button));
    assert.equal(mode, "selectMultiple");
    await page.send("DOM.setFileInputFiles", { backendNodeId, files });
  } finally {
    await page.send("Page.setInterceptFileChooserDialog", { enabled: false });
  }
}

async function drop(page: Page, files: readonly string[], target: string, hint: string, belowWorks = false) {
  const point = await page.eval<{ x: number; y: number }>(`(() => {
    const zone = document.querySelector(${JSON.stringify(target)});
    zone.scrollIntoView({ block: "center" });
    const box = zone.getBoundingClientRect();
    return { x: box.left + 20, y: ${belowWorks ? "innerHeight - 100" : "box.top + 20"} };
  })()`);
  for (const type of ["dragEnter", "dragOver", "drop"]) {
    await page.send("Input.dispatchDragEvent", { type, ...point, data: { items: [], files, dragOperationsMask: 1 } });
    if (type === "dragOver") {
      await page.waitFor('document.querySelector("[data-upload-hint]").getClientRects().length', "the drag hint appears over the works area");
      assert.equal(await page.text("[data-upload-hint]"), hint);
    }
  }
  assert.ok(!await page.eval('document.querySelector("[data-upload-hint]").getClientRects().length'));
}

async function artwork({ page, out }: StudioBrowser): Promise<string[]> {
  const files = ["night.png", "minimum.png", "small.png", "clear.png", "too-big.png", "warm.jpg"].map(name => join(out, name));
  const clear = new Uint8Array(widthPx * 4).fill(240);
  clear[3] = 0;
  const transparent = encodePng({ width: widthPx, height: heightPx, colourType: 6, rows: Array(heightPx).fill(clear) });
  const jpeg = await page.eval<string>(`(() => {
    const canvas = document.createElement("canvas");
    canvas.width = ${widthPx};
    canvas.height = ${heightPx};
    const context = canvas.getContext("2d");
    context.fillStyle = "#a75f34";
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  })()`);
  const pictures = [
    await darkPicture(), await png(new Canvas(1011, 638, [236, 240, 232])),
    await png(new Canvas(1010, 638, [24, 46, 54])), transparent, await lightPicture(), Buffer.from(jpeg, "base64"),
  ];
  files.forEach((file, index) => writeFileSync(file, pictures[index]!));
  truncateSync(files[4]!, contract.sourceImage.maxBytes + 1);
  return files;
}

export function runUpload() {
  return withStudio("worker-studio-upload", exercise);
}

async function exercise(ctx: StudioBrowser) {
  const { page, studio, ORIGIN, browser, width, keyPress, sideways, shot, visible } = ctx;
  const copy = block("studio.md", "一次上傳多張卡面");
  const conversion = block("studio.md", "瀏覽器轉檔");
  const errors = block("studio.md", "作品的錯誤訊息");
  await width(1440);
  await register(ctx);
  await page.goto(ORIGIN + "/login");
  await page.type("#email", ALICE.email);
  await loads(page, () => page.click('form[action="/login"] button'));
  await page.type("#code", await mailedCode(studio, ALICE.email));
  await loads(page, () => page.click('form[action="/login/code"] button'));
  await page.goto(ORIGIN + "/?state=returned");
  const files = await artwork(ctx);
  assert.ok(await visible(pick), "the wall offers direct file selection");
  assert.ok(await visible(emptyDrop), "a wall with no works offers a large drop zone");
  assert.equal(await page.text(emptyDrop), copy[0]);
  assert.ok(!await visible("[data-upload-hint]"), "the drop hint only appears during a file drag");
  assert.ok(!await visible('#picture, label[for="picture"]'), "the enhanced wall hides the native form's picker");
  const uploads = () => browser.requests.filter(r => r.method === "POST" && new URL(r.url).pathname === "/works");
  const waitForRows = (phases: string[]) => page.waitFor(
    `JSON.stringify([...document.querySelectorAll(${JSON.stringify(ROWS)})].map(row => row.dataset.phase)) === ${JSON.stringify(JSON.stringify(phases))}`,
    `upload results ${phases.join(", ")}`,
  );
  const screenshots = async (name: string, focus?: string) => {
    for (const w of STUDIO_DESKTOP_WIDTHS) {
      await width(w);
      await page.eval("document.fonts.ready");
      assert.equal(await sideways(), 0, `${w}: the wall fits within the browser's content width`);
      assert.ok(await page.eval(`[...document.querySelectorAll(".upload-queue > li")].every(row => row.scrollWidth <= row.clientWidth)`));
      await page.waitFor('[...document.images].every(img => !img.getClientRects().length || img.naturalWidth > 0)', "visible artwork thumbnails");
      if (focus) await page.waitForFocus(focus, `${w}: ${name}`);
      await shot(`studio-upload-${name}-${w}.png`, w);
      if (focus) await page.waitForFocus(focus, `${w}: ${name}`);
    }
    await width(1440);
  };

  // Preserve the real response boundary, both before and after a write.
  async function pause(stage: "Request" | "Response", start: () => Promise<void>): Promise<string> {
    await page.send("Fetch.enable", { patterns: [{ urlPattern: ORIGIN + "/works?operation=*", requestStage: stage }] });
    const { requestId } = await page.during("Fetch.requestPaused", start);
    return requestId;
  }

  await page.eval(`(() => {
    const bitmap = window.createImageBitmap;
    let calls = 0;
    window.createImageBitmap = async (...args) => {
      if (++calls === 2) await new Promise(resolve => { window.resumeConversion = resolve; });
      return bitmap.call(window, ...args);
    };
  })()`);
  await choose(page, files, emptyDrop);
  await waitForRows(["ready", "checking", "checking", "checking", "checking", "checking"]);
  await page.waitFor('typeof window.resumeConversion === "function"', "the second picture is still being decoded");
  assert.ok(await visible(submit + ":disabled"), "all rows must finish inspection before the selection can be sent");
  await page.eval(`document.querySelector("#new-picture-form").requestSubmit()`);
  assert.equal(uploads().length, 0);
  await page.eval("window.resumeConversion()");
  await waitForRows(["ready", "conversion", "invalid", "invalid", "invalid", "conversion"]);
  await page.waitFor(`!document.querySelector("${submit}").disabled`, "one conforming picture can be sent");
  // A disabled button looks it: the shared button's half opacity (design/ui, button.tsx).
  const submitLook = () => page.eval<string>(`(({ backgroundColor, opacity }) => backgroundColor + " " + opacity)(getComputedStyle(document.querySelector("${submit}")))`);
  const enabledSubmitLook = await submitLook();
  assert.equal(await page.text(submit), copy[1]);
  assert.equal(await page.text(`${row(1)} [data-result]`), copy[7]);
  assert.equal(await page.text(`${row(2)} [data-result]`), conversion[3]!.replace("4044×2552", "1011×638") + " " + copy[8]);
  assert.equal(await page.text(`${row(3)} [data-result]`), conversion[9]);
  assert.equal(await page.text(`${row(4)} [data-result]`), conversion[12]);
  assert.equal(await page.text(`${row(5)} [data-result]`), conversion[8]);
  assert.deepEqual(await page.eval(`[...document.querySelectorAll(".upload-queue [data-size]")].map(note => note.textContent)`),
    ["2022×1276 px", "1011×638 px", "1010×638 px", "2022×1276 px", "", "2022×1276 px"]);
  assert.equal(await page.eval(`document.querySelectorAll(".upload-thumbnail img:not([hidden])").length`), 5);
  assert.ok(!await visible("[data-refresh-quota], [data-retry-upload], [data-find-upload]"));
  assert.ok(!await visible(row(1) + " [data-confirm-conversion]"));
  assert.equal(await page.eval('document.querySelectorAll("[data-retry-upload], [data-find-upload], [data-refresh-quota]").length'), 0);
  assert.ok(!await visible(row(2) + " input:checked"), "a hidden action cannot skip conversion confirmation");
  assert.equal(uploads().length, 0, "preparation and conversion are local");
  await page.eval(`document.querySelector(${JSON.stringify(pick)}).focus()`);
  const confirm = row(2) + " [data-confirm-conversion]";
  await ctx.tabTo(confirm, 12);
  await screenshots("selection", confirm + ":focus-visible");
  await page.waitForFocus(confirm + ":focus-visible");
  await keyPress("Enter", 13);
  await page.waitForFocus(row(2) + " input:checked:focus-visible");
  const tall = join(ctx.out, "tall.png");
  writeFileSync(tall, await png(new Canvas(1011, 1600, [24, 46, 54])));
  await drop(page, [tall, tall], emptyDrop, copy[22]!);
  await page.waitFor('document.querySelector("dialog[open] input:disabled")', "minimum width leaves no zoom");
  await page.click("[data-crop-cancel]");
  await page.waitFor('document.querySelectorAll(".upload-queue > li").length === 7 && document.querySelector("dialog[open]")', "cancel skips only the first picture");
  await page.click("[data-crop-confirm]");
  await waitForRows(["ready", "ready", "invalid", "invalid", "invalid", "conversion", "ready"]);
  assert.ok(await visible(row(7) + " input:checked"), "one confirmation selects the cropped PNG");
  await page.click(row(7) + " [data-remove-upload]");
  await page.click(row(6) + " [data-confirm-conversion]");
  await page.click(row(6) + " input");
  assert.equal(uploads().length, 0, "confirmation selects a picture without sending it");
  const uploadUrl = ORIGIN + "/works?operation=*";
  await page.send("Fetch.enable", { patterns: ["Request", "Response"].map(requestStage => ({ urlPattern: uploadUrl, requestStage })) });
  const { requestId: firstRequest } = await page.during("Fetch.requestPaused", () => page.click(submit));
  const { requestId: first } = await page.during("Fetch.requestPaused", () => page.send("Fetch.continueRequest", { requestId: firstRequest }));
  assert.equal(uploads().length, 1, "the second picture waits for the first response");
  const guidelines = '#desk-nav a[href="/guidelines"]';
  const wall = '#desk-nav a[href="/"]:not(.home)';
  const workScroll = await page.eval<number>("window.scrollY");
  const documentLoads = await page.eval("performance.timeOrigin");
  await page.click(guidelines);
  await page.waitFor('location.pathname === "/guidelines"', "the guidelines open in the desk");
  assert.equal(await page.eval("performance.timeOrigin"), documentLoads);
  assert.ok(await visible(guidelines + '[aria-current="page"]'));
  assert.ok(!await visible(submit));
  assert.equal(await page.eval('getComputedStyle(document.querySelector(".guideline-content")).fontSize'), "18px");
  assert.equal(await page.eval('getComputedStyle(document.querySelector(".guideline-outline")).fontSize'), "16px");
  await page.click('a[href="#legibility"]');
  await page.waitForFocus("#legibility", "the chapter link focuses the heading");
  const readingScroll = await page.eval<number>("window.scrollBy(0, 240); window.scrollY");
  await page.click(guidelines);
  assert.equal(await page.eval("window.scrollY"), readingScroll, "the active navigation link leaves the reading position alone");

  const { requestId: second } = await page.during("Fetch.requestPaused", () =>
    page.send("Fetch.failRequest", { requestId: first, errorReason: "ConnectionClosed" }));
  await page.send("Fetch.failRequest", { requestId: second, errorReason: "ConnectionClosed" });
  await page.send("Fetch.disable");
  await waitForRows(["saved", "failed", "invalid", "invalid", "invalid", "ready"]);
  assert.equal(await page.eval("location.pathname"), "/guidelines", "a partial failure leaves the reader open");
  await page.waitFor(`document.querySelector('a[href="/?state=draft#works"]')?.textContent.trim().endsWith("1")`, "the wall shows the draft from the partial batch");
  await page.click(wall);
  assert.equal(await page.eval("window.scrollY"), workScroll);
  assert.equal(await page.text(row(2) + " [data-result]"), copy[18]);
  await page.click(row(2) + " input");
  await page.waitFor(`!document.querySelector("${submit}").disabled`, "the failed picture can be retried");
  const retry = await pause("Response", () => page.click(submit));
  await page.eval("history.back()");
  await page.waitFor('location.hash === "#legibility" && !document.querySelector(".desk-guidelines").hidden', "return to the reading pane during the retry");
  await page.send("Fetch.continueResponse", { requestId: retry });
  await page.send("Fetch.disable");
  await waitForRows(["saved", "saved", "invalid", "invalid", "invalid", "ready"]);
  assert.equal(await page.eval("location.pathname"), "/guidelines", "the batch finishes while the guidelines stay open");
  await page.waitFor(`document.querySelector('a[href="/?state=draft#works"]')?.textContent.trim().endsWith("2")`, "the drafts filter counts both new works");
  await page.click(wall);
  assert.equal(await page.eval("location.search"), "?state=returned");
  assert.ok(await visible('a[href="/?state=returned#works"][aria-current="page"]'), "the filter stays on returned works");
  await page.eval("history.back()");
  await page.waitFor('location.hash === "#legibility" && window.scrollY === ' + readingScroll, "Back restores the reading position below the chapter heading", 5000);
  await page.click(wall);
  await page.click(guidelines);
  assert.equal(await page.eval("window.scrollY"), readingScroll);
  await page.eval("history.back()");
  await page.waitFor('location.pathname === "/" && document.querySelector("#new-picture-form").getClientRects().length > 0', "Back restores the upload queue");
  assert.equal(await page.eval("performance.timeOrigin"), documentLoads);
  assert.equal(await page.text("[data-upload-summary]"), copy[19]!.replace("2 件", "1 件"));
  assert.equal(await page.text(row(1) + " [data-result]"), copy[15]);
  assert.equal(uploads().length, 3, "only the failed upload was sent again");
  const operationOf = (index: number) => new URL(uploads()[index]!.url).searchParams.get("operation");
  assert.ok(operationOf(1));
  assert.equal(operationOf(1), operationOf(2), "the retry uses the original operation");
  const firstOperation = new URL(uploads()[0]!.url).searchParams.get("operation");
  assert.ok(firstOperation);
  assert.ok(browser.requests.some(r => r.method === "GET" && r.url === ORIGIN + "/works/upload?operation=" + firstOperation));
  const links = await page.eval<string[]>(`[...document.querySelectorAll("[data-open-draft]:not([hidden])")].map(link => link.href)`);
  assert.equal(new Set(links).size, 2);
  const [cookie] = await ctx.sessionCookies();
  const headers = { Cookie: cookie!.name + "=" + cookie!.value };
  for (const [i, expected] of ["none", "ink"].entries()) {
    const editor = await studio.fetch(links[i]!, { headers });
    const html = await editor.text();
    assert.match(html, /<h1><button [^>]+>還沒有名稱的作品<\/button><\/h1>/);
    // The radio button of the expected appearance is the checked one, whatever the order of its attributes.
    assert.match(html, new RegExp('<input(?=[^>]*name="appearance")(?=[^>]*value="' + expected + '")(?=[^>]*form="work-editor")(?=[^>]* checked)[^>]*>'));
  }
  await screenshots("results");

  // A new single upload still opens the canvas when completed rows are visible.
  for (const index of [6, 5, 4, 3]) await page.click(row(index) + " [data-remove-upload]");
  await choose(page, [files[0]!]);
  await waitForRows(["saved", "saved", "ready"]);
  await page.waitFor(`!document.querySelector("${submit}").disabled`, "the new single picture can be sent");
  await loads(page, () => page.click(submit));
  await waitForWorkEditor(page);
  async function deleteDraft(path: string) {
    assert.equal((await studio.fetch(ORIGIN + path + "/delete", {
      method: "POST",
      headers: { ...headers, Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/x-www-form-urlencoded" },
      body: "confirm=yes&revision=1",
    })).status, 303);
  }
  await deleteDraft(await page.eval<string>("location.pathname"));

  await width(375);
  await page.goto(ORIGIN + "/guidelines#template-downloads");
  assert.equal(await page.eval('document.querySelector(":target")?.id'), "template-downloads");
  assert.equal(await sideways(), 0, "the mobile guidelines, including tables and examples, fit");
  assert.ok(await visible(".guideline-outline a[href='#technical']"));
  assert.ok(await visible('.guideline-downloads a[href$="face-template.svg"]'));
  assert.ok(await visible('a[href="/trial#guidelines"]'));
  const drawer = 'button[popovertarget="desk-nav"][popovertargetaction="show"]';
  const belowFold = await page.eval<number>("window.scrollBy(0, 240); window.scrollY");
  const button = await page.eval<{ x: number; y: number }>(`(() => {
    const box = document.querySelector(${JSON.stringify(drawer)}).getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  })()`);
  assert.ok(button.y >= 0 && button.y < 900, "the drawer button is onscreen below the fold");
  // Click at the visible position without the harness centering the sticky button.
  for (const type of ["mousePressed", "mouseReleased"]) {
    await page.send("Input.dispatchMouseEvent", { type, ...button, button: "left", clickCount: 1 });
  }
  assert.equal(await page.eval("window.scrollY"), belowFold, "the drawer opens without scrolling to the top");
  await loads(page, () => page.click(wall));
  assert.equal(await page.eval("location.pathname"), "/");
  assert.ok(!await visible(pick + ", " + emptyDrop), "the phone wall keeps its existing desktop-only upload flow");
  await width(1440);

  // The site now has room for only one draft. Upload it in another tab
  // after the first tab checked its allowance, before its POST is read.
  await studio.fillWorks(499);
  await page.goto(ORIGIN + "/?state=approved");
  assert.ok(!await visible(emptyDrop), "an empty filter is not a wall without works");
  assert.ok(!await visible(submit), "the queue stays out of the way before choosing files");
  await drop(page, [files[0]!, files[0]!], "#wall-works", copy[22]!, true);
  await waitForRows(["ready", "ready"]);
  await page.waitFor(`document.querySelector("[data-upload-warning]").textContent === ${JSON.stringify(copy[12])}`, "two selected files exceed the remaining place");
  assert.equal(await page.text("[data-upload-quota]"), copy[10]!.replace("2 件", "1 件").replace("30 次", "27 次"));
  assert.ok(await visible(submit + ":disabled"));
  assert.notEqual(await submitLook(), enabledSubmitLook);
  const beforeRoomTest = uploads().length;
  await page.click(row(2) + " input");
  const held = await pause("Request", () => page.click(submit));

  const other = await browser.newPage();
  await tabTools(other, ctx.screens).width(1440);
  await other.goto(ORIGIN + "/");
  await choose(other, [files[0]!]);
  await other.waitFor(`!document.querySelector("${submit}").disabled`, "the other tab can use the last draft place");
  await loads(other, () => other.click(submit));
  await waitForWorkEditor(other);
  const draft = await other.eval<string>("location.pathname");
  const back = await other.eval<string>('document.querySelector("[data-back]").hash');
  assert.equal(back, "#work-" + draft.split("/").at(-1));
  await loads(other, () => other.click("[data-back]"));
  assert.ok(await other.eval("document.querySelector(location.hash).matches(':target')"));

  await page.send("Page.bringToFront");
  await page.send("Fetch.continueRequest", { requestId: held });
  await page.send("Fetch.disable");
  await waitForRows(["failed", "ready"]);
  await page.waitFor(`document.querySelector("[data-upload-summary]").textContent === ${JSON.stringify(copy[20])}`, "this batch made no draft");
  assert.equal(await page.text(row(1) + " [data-result]"), errors[8]!.replace("[隱私權說明](網址)", "隱私權說明"));
  assert.ok(await visible(row(1) + ' [data-result] a[href$="/privacy"]'));
  await screenshots("no-room");

  // Remove the competing draft. The first retry loses the connection before
  // it reaches Studio, so only the failed row can be sent again.
  await deleteDraft(draft);
  async function selectFailed() {
    await page.click(row(1) + " input");
    await page.waitFor(`!document.querySelector("${submit}").disabled`, "only the selected file can be sent again");
  }
  await selectFailed();
  const missing = await pause("Request", () => page.click(submit));
  await page.send("Fetch.failRequest", { requestId: missing, errorReason: "ConnectionClosed" });
  await page.send("Fetch.disable");
  await page.waitFor('document.activeElement.matches("[data-result]")', "the interrupted upload has focus");
  assert.equal(await page.text(row(1) + " [data-result]"), copy[18]);
  assert.ok(!await visible("[data-find-upload], [data-retry-upload]"));
  await screenshots("failed");
  await selectFailed();
  await page.click(submit);
  await waitForRows(["saved", "ready"]);
  await page.waitFor('document.querySelectorAll("#wall-works .works > li").length === 3', "only one new draft appears after retry");
  const operations = uploads().slice(beforeRoomTest).map(r => new URL(r.url).searchParams.get("operation"));
  assert.deepEqual(operations, [operations[0], operations[1], operations[0], operations[0]]);
  assert.equal(new Set(operations).size, 2);

  await page.click(row(2) + " [data-remove-upload]");
  await page.waitForFocus(pick + ":focus", "removing the last queued item returns focus to file selection");
  assert.ok(!(await studio.askedOfBackEnd()).some(entry => entry.kind === "publish"));
  assert.equal(await page.eval("location.search"), "?state=draft", "the batch shows its new drafts when the wall stays open");
  await loads(page, () => page.click('.desk-side a[href="/account"]'));
  await page.click('.desk-side nav a[href="/"]');
  await page.waitFor('location.search === "?state=draft" && document.querySelectorAll("#wall-works .works > li").length === 3', "returning from account settings restores the refreshed draft filter");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runUpload();
