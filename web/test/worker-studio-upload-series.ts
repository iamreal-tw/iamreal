// Run with node --experimental-strip-types web/test/worker-studio-upload-series.ts.
import assert from "node:assert/strict";
import { withCleanup } from "./e2e/cdp.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mailedCode } from "../../studio/test/harness.ts";
import { block } from "../../worker/test/copy.ts";
import { darkPicture, lightPicture } from "../../worker/test/face-pictures.ts";
import { STUDIO_DESKTOP_WIDTHS } from "./studio-widths.ts";
import { ALICE, loads, register, waitForWorkEditor, waitForWorkSave, withStudio, workRevision, type StudioBrowser } from "./worker-studio-browser.ts";

const SELECT = "#upload-series";
const NAME = "#upload-series-name";
const SEND = "[data-upload-submit]";
const SUMMARY = "[data-upload-summary]";
const GROUPS = "#wall-works .wall-series";
const FIRST = "夜色";
const SECOND = "晨光";

export function runUploadSeries() {
  return withStudio("worker-studio-upload-series", exercise);
}

async function exercise(ctx: StudioBrowser) {
  const { page, browser, studio, ORIGIN, out, width, shot, sideways, visible, keyPress } = ctx;
  const copy = block("studio.md", "整批選擇系列");
  const batchCopy = block("studio.md", "一次上傳多張卡面");
  await width(1440);
  await register(ctx);
  await page.goto(ORIGIN + "/login");
  await page.type("#email", ALICE.email);
  await loads(page, () => page.click('form[action="/login"] button'));
  await page.type("#code", await mailedCode(studio, ALICE.email));
  await loads(page, () => page.click('form[action="/login/code"] button'));

  const files = ["night.png", "dawn.png", "twilight.png"].map(name => join(out, name));
  const dark = await darkPicture();
  for (const [i, contents] of [dark, await lightPicture(), dark].entries()) writeFileSync(files[i]!, contents);
  async function choose(paths: readonly string[]) {
    const { root } = await page.send("DOM.getDocument");
    const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#picture" });
    await page.send("DOM.setFileInputFiles", { nodeId, files: paths });
    await page.waitFor(`document.querySelectorAll(".upload-queue [data-phase=ready]").length === ${paths.length}`, "the selected PNG files are ready");
  }
  async function select(value: string) {
    await page.eval(`(() => {
      const series = document.querySelector("${SELECT}");
      series.value = ${JSON.stringify(value)};
      series.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
  }
  const sent = () => browser.requests.filter(r => r.method === "POST" && new URL(r.url).pathname === "/works");
  const headings = () => page.eval<string[]>(`[...document.querySelectorAll("${GROUPS} h3")].map(h => h.textContent)`);
  const hasDrafts = (count: number) => page.waitFor(`document.querySelectorAll("#wall-works .works li").length === ${count}`, `the wall contains ${count} drafts`);
  async function screenshots(name: string) {
    for (const w of STUDIO_DESKTOP_WIDTHS) {
      await width(w);
      await page.eval("document.fonts.ready");
      assert.equal(await sideways(), 0, `${w}: the wall fits its content width`);
      await page.waitFor('[...document.images].every(img => !img.getClientRects().length || img.naturalWidth > 0)', "wall and upload thumbnails");
      await shot(`studio-upload-series-${name}-${w}.png`, w);
    }
    await width(1440);
  }

  assert.equal(await page.text(`label[for="${SELECT.slice(1)}"]`), copy[2]);
  assert.ok(!await visible(NAME), "the name field is only shown for a new series");
  await select("new");
  await page.eval(`(() => {
    const name = document.querySelector("${NAME}");
    name.value = "夜".repeat(4097);
    name.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  assert.equal(await page.eval(`document.querySelector("${NAME}").checkValidity()`), false);
  await page.eval(`document.querySelector("${NAME}").value = ""`);
  await page.type(NAME, FIRST);
  assert.equal(await page.text("#upload-series-note"), copy[3]);
  await choose(files.slice(0, 1));
  await page.click("[data-remove-upload]");
  assert.ok(await visible("#picture:focus"), "removing the selection returns to the picker");
  assert.equal(sent().length, 0);
  assert.deepEqual(await headings(), []);
  assert.deepEqual((await studio.stored()).series, []);

  await choose(files);
  await page.waitFor(`!document.querySelector("${SEND}").disabled`, "all three pictures can be sent");
  await page.send("Fetch.enable", { patterns: [{ urlPattern: ORIGIN + "/works?operation=*", requestStage: "Request" }] });
  let seen = 0;
  const pending: Promise<unknown>[] = [];
  const off = browser.on((method, event, session) => {
    if (method !== "Fetch.requestPaused" || session !== page.sessionId) return;
    const requestId = event.requestId;
    pending.push(++seen === 3
      ? page.send("Fetch.failRequest", { requestId, errorReason: "ConnectionClosed" })
      : page.send("Fetch.continueRequest", { requestId }));
  });
  await withCleanup(async () => {
    await page.click(SEND);
    await hasDrafts(2);
    await Promise.all(pending);
  }, async () => {
    off();
    await page.send("Fetch.disable");
  });
  assert.equal(seen, 3);
  const partial = await page.text(SUMMARY);
  assert.equal(partial, batchCopy[19]);
  assert.equal(await page.text('[data-phase="failed"] [data-result]'), batchCopy[18]);
  assert.ok(await visible(`${SUMMARY}:focus`));
  assert.deepEqual(await headings(), [FIRST]);
  await screenshots("partial");

  // A different choice for future files does not change a retry's original series.
  await select("none");
  assert.ok(!await visible("[data-retry-upload]"));
  await page.click('[data-phase="failed"] input');
  await page.waitFor(`!document.querySelector("${SEND}").disabled`, "only the failed upload is selected");
  await page.click(SEND);
  await hasDrafts(3);
  assert.deepEqual(await headings(), [FIRST]);
  assert.equal(sent().length, 4);
  assert.equal(sent()[2]!.url, sent()[3]!.url);
  const [series] = (await studio.stored()).series;
  assert.equal(series?.name, FIRST);
  assert.ok((await studio.stored()).works.every(work => work.series === series!.id && work.name === ""));

  // Remove the series from one draft through its regular details page.
  await loads(page, () => page.click("#wall-works .works a[id^=work-]"));
  await waitForWorkEditor(page);
  const work = await page.eval<string>("location.pathname");
  await loads(page, () => page.click("#work-submit button"));
  assert.ok(await page.eval(`document.querySelector('input[name=series]:checked').value === ${JSON.stringify(series!.id)}`));
  const revision = await workRevision(page);
  await page.click('input[name=series][value=none]');
  await waitForWorkSave(page, revision, "one draft leaves the series");
  await loads(page, () => page.click("[data-back]"));
  await loads(page, () => page.click("[data-back]"));
  assert.equal(await page.eval("location.hash"), "#work-" + work.split("/").at(-1));
  assert.ok(await visible(".works a:target"));
  assert.equal(await page.eval(`[...document.querySelectorAll("${GROUPS}")].find(group => group.querySelector("h3").textContent === ${JSON.stringify(FIRST)}).parentElement.querySelectorAll(".works > li").length`), 2);
  await screenshots("wall");

  // Starting at a series can still create a different series or clear the choice.
  const entry = `[data-upload-series="${series!.id}"]`;
  await page.eval(`document.querySelector(${JSON.stringify(entry)}).focus()`);
  await keyPress("Enter", 13);
  await page.waitForFocus(`${SELECT}:focus-visible`);
  assert.equal(await page.eval(`document.querySelector("${SELECT}").value`), series!.id);
  assert.equal(await page.text(entry), copy[0]);
  assert.equal(await page.eval(`document.querySelector(${JSON.stringify(entry)}).getAttribute("aria-label")`), copy[1]);
  await screenshots("choose");
  await select("none");
  assert.equal(await page.eval(`document.querySelector("${SELECT}").value`), "none");
  await select("new");
  await page.type(NAME, SECOND);
  await choose(files.slice(0, 1));
  await page.waitFor(`!document.querySelector("${SEND}").disabled`, "the single picture can be sent");
  await loads(page, () => page.click(SEND));
  await waitForWorkEditor(page);
  await loads(page, () => page.click("#work-submit button"));
  assert.ok(await page.eval(`document.querySelector('input[name=series]:checked').parentElement.textContent.trim() === ${JSON.stringify(SECOND)}`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runUploadSeries();
