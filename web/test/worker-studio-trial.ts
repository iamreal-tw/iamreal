// Run independently with node --experimental-strip-types test/worker-studio-trial.ts.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { block } from "../../worker/test/copy.ts";
import { splitPicture, submissionCheck } from "../../studio/test/contrast-fixtures.ts";
import { mailedCode } from "../../studio/test/harness.ts";
import { darkPicture } from "../../worker/test/face-pictures.ts";
import { ALICE, loads, withStudio } from "./worker-studio-browser.ts";

const copy = "studio-trial.md";
const [mark] = block("studio.md", "預覽標記");
const [cancelled, , , , converted] = block(copy, "圖檔", 1);
const [entry] = block(copy, "入口");

await withStudio("worker-studio-trial", async ({ page, browser, ORIGIN, width, baseline, out, studio, sessionCookies }) => {
  const log = join(out, "requests.json");
  const steps: { step: string; requests: string[] }[] = [];
  let offset = 0;
  function record(step: string, allowed: string[] = []) {
    const requests = browser.requests.slice(offset)
      .filter(r => !r.url.startsWith("blob:"))
      .map(r => r.method + " " + r.url.replace(ORIGIN, ""));
    offset = browser.requests.length;
    steps.push({ step, requests });
    writeFileSync(log, JSON.stringify(steps, null, 2));
    assert.deepEqual([...requests].sort(), [...allowed].sort(), step);
  }

  const assets = ["GET /trial", "GET /trial.js", "GET /studio.css", "GET /trial.css"];
  async function enter(from: string) {
    assert.equal(await page.text("#trial-entry"), entry!.slice(1, entry!.indexOf("]")));
    // A full-page screenshot needs even the guidelines' below-fold examples.
    await page.eval('for (const image of document.images) image.loading = "eager"');
    await baseline("trial-from-" + from, { focus: "#trial-entry" });
    offset = browser.requests.length;
    await loads(page, () => page.click("#trial-entry"));
    record(from, assets);
    assert.ok(await page.eval('!!document.querySelector("input[type=file]")'));
    assert.equal(await page.eval('document.images.length'), 0);
  }

  // Resize a bundled illustration, then drop a JPEG.
  const lily = readFileSync(new URL("../../design/faces/lily.png", import.meta.url)).toString("base64");
  async function drop(width: number, height: number, capturePng = false) {
    await page.eval(`(async () => {
      const image = new Image();
      image.src = URL.createObjectURL(new Blob([Uint8Array.from(atob("${lily}"), c => c.charCodeAt(0))], {type:"image/png"}));
      await image.decode();
      URL.revokeObjectURL(image.src);
      const canvas = document.createElement("canvas");
      canvas.width = ${width};
      canvas.height = ${height};
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      const jpeg = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg"));
      // Capture the converted preview PNG once without fetching its URL or re-encoding it.
      if (${capturePng}) {
        const create = URL.createObjectURL;
        URL.createObjectURL = blob => {
          URL.createObjectURL = create;
          window.converted = blob;
          return create(blob);
        };
      }
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([jpeg], "alice-test.jpg", {type:"image/jpeg"}));
      document.querySelector("main").dispatchEvent(new DragEvent("drop", {bubbles:true, cancelable:true, dataTransfer}));
    })()`);
  }

  await width(1440);
  await page.goto(ORIGIN + "/login");
  await enter("login");
  await baseline("trial-empty", { focus: "#choose" });
  await drop(1011, 638, true);
  await page.waitFor('document.querySelector("#error").textContent || document.querySelector("#status").textContent === ' + JSON.stringify(converted), "JPEG conversion", 15000);
  assert.equal(await page.text("#error"), "");
  await page.waitFor('document.querySelector("#stage .face").naturalWidth === 2022 && document.querySelector("#stage .face").naturalHeight === 1276', "the minimum-size JPEG previews at submission dimensions");
  assert.equal(await page.text("#stage .card-account"), "@alice");
  assert.deepEqual(await sessionCookies(), []);
  const ready = () => page.waitFor('document.querySelector("#contrast details:not([hidden])") !== null', "local measurements", 15000);
  const chosen = () => page.eval('document.querySelector("[name=appearance]:checked").value');
  await ready();
  const reference = await submissionCheck(Buffer.from(await page.eval<string>(`new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.readAsDataURL(window.converted);
    delete window.converted;
  })`), "base64"));
  assert.equal(await chosen(), reference.first);
  record("drop and convert");

  async function marked() {
    const marks = await page.eval(`[...document.querySelectorAll(".marked-preview")].filter(e => e.getClientRects().length).map(e => {
      const badge = e.querySelector(".preview-mark");
      const m = badge.getBoundingClientRect();
      const r = e.getBoundingClientRect();
      if (m.width < 20 || m.height < 10 || m.left < r.left || m.right > r.right ||
          m.top < r.top || m.bottom > r.bottom || !badge.checkVisibility({opacityProperty:true,visibilityProperty:true})) return "clipped";
      return badge.innerText;
    })`);
    assert.deepEqual(marks, Array(6).fill(mark), "main crop and five comparisons");
  }
  await marked();
  for (const [value, width] of [["desktop", 600], ["phone", 335], ["link", 480], ["small", 108], ["comment", 60], ["standard", 760]] as const) {
    await page.click(`[name=context][value=${value}]`);
    const crop = value === "link" ? ".preview-card-window" : value === "small" ? ".preview-thumbnail" : value === "comment" ? ".preview-comment-face" : "#current";
    assert.equal(await page.eval(`document.querySelector("${crop}").offsetWidth`), width, value);
    await marked();
    await baseline("trial-" + value, { focus: '[name="context"]:checked' });
    record(value);
  }
  async function compare(expected: typeof reference) {
    if (!await page.eval('document.querySelector("#contrast details").open')) await page.click("#contrast summary");
    for (const { value, cells } of expected.appearances) {
      await page.click(`[name=appearance][value=${value}] + span`);
      assert.deepEqual(await page.eval('[...document.querySelectorAll("#contrast td")].map(td => [td.innerText, !!td.querySelector("strong")])'), cells, value);
    }
  }
  await compare(reference);
  for (const value of ["none", "light", "standard", "deep", "ink"]) {
    await page.click(`[name=appearance][value=${value}] + span`);
    assert.equal(await page.eval('!!document.querySelector("#stage .ink-light")'), value !== "ink");
    assert.equal(await page.eval('document.querySelector("#stage .shade")?.className ?? ""'),
      value === "ink" || value === "none" ? "" : value === "standard" ? "shade" : "shade shade-" + value);
    record("appearance " + value);
  }
  await page.click('[name=preview][value="the.longest_threads.username30"]');
  assert.equal(await page.text("#stage .card-account"), "@the.longest_threads.username30");
  await page.click('[name=preview][value=custom]');
  await page.type("#preview-account", "alice.local");
  assert.deepEqual(await page.eval('[...document.querySelectorAll(".card-account")].map(e => e.textContent)'), Array(6).fill("@alice.local"));
  await page.type("#preview-account", "!");
  assert.equal(await page.text("#preview-account-error"), block("studio.md", "自訂預覽帳號").at(-1));
  assert.equal(await page.text("#stage .card-account"), "@alice.local");
  await baseline("trial-custom", { error: "#preview-account-error" });
  record("long, custom and invalid account");

  async function pick(name: string, bytes: Uint8Array) {
    const file = join(out, name);
    writeFileSync(file, bytes);
    const { root } = await page.send("DOM.getDocument");
    const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#picture" });
    await page.send("DOM.setFileInputFiles", { nodeId, files: [file] });
  }
  const source = 'document.querySelector("#stage .face").src';
  // Adjacent greys straddle 3:1 for the unshaded white lettering.
  for (const grey of [148, 149]) {
    const bytes = await splitPicture(grey);
    const previous = await page.eval(source);
    await pick("boundary.png", bytes);
    await page.waitFor(source + " !== " + JSON.stringify(previous), "boundary picture");
    await ready();
    await compare(await submissionCheck(bytes));
    await page.click("[name=appearance][value=none] + span");
    assert.equal(await page.text("#contrast tr:nth-child(2) td"), grey === 148 ? "3.03:1" : "2.99:1");
    record("boundary " + grey);
  }
  await page.click("[name=appearance][value=ink] + span");
  const split = await splitPicture(200);
  const expected = await submissionCheck(split);
  assert.ok(expected.appearances.every(a => a.minimum < 3));
  const original = await page.eval(source);
  await pick("split.png", split);
  await page.waitFor(source + " !== " + JSON.stringify(original), "split picture");
  await ready();
  assert.equal(await chosen(), "ink", "keep manual choice");
  await compare(expected);
  const failed = block("studio.md", "組合的對比")[1]!.split(" · ")[1]!;
  assert.ok(await page.eval(`[...document.querySelectorAll(".appearance-result")].every(e => e.innerText.endsWith("${failed}"))`));
  await page.click("[name=appearance][value=deep] + span");
  assert.ok((await page.text("#contrast summary")).includes(block("studio.md", "一件作品", 2)[3]!));
  record("all five fail with a custom preview account");

  await page.eval("window.savedWorker = Worker; window.Worker = undefined");
  await pick("preview-only.png", await darkPicture());
  const fallback = block(copy, "對比")[1];
  await page.waitFor('document.querySelector("#contrast [role=status]").textContent === ' + JSON.stringify(fallback), "visual fallback");
  assert.equal(await page.eval('document.querySelector("#contrast details").hidden'), true);
  assert.equal(await page.text(".appearance-result"), "");
  await page.eval("window.Worker = window.savedWorker");
  record("visual fallback");
  const before = await page.eval(source);
  const png = Buffer.from(await darkPicture());
  await pick("alice.png", png);
  await page.waitFor(source + " !== " + JSON.stringify(before), "replacement");
  await ready();
  assert.equal(await chosen(), "deep");
  const replacement = await page.eval(source);
  assert.ok(await page.eval('[...document.images].every(i => i.src === ' + JSON.stringify(replacement) + ')'));
  assert.equal(await page.text("#stage .card-account"), "@alice.local");
  record("choose another file");

  const errors = block("studio.md", "瀏覽器轉檔");
  for (const [width, height] of [[3024, 4032], [4080, 3072], [4096, 4096]] as const) {
    await drop(width, height);
    await page.waitFor('document.querySelector("dialog[open]") || document.querySelector("#error").textContent', "source dimensions");
    assert.equal(await page.text("#error"), "", `${width}×${height} should reach cropping`);
    await page.click("dialog [data-crop-cancel]");
    await page.waitFor('!document.querySelector("dialog")', "cancel crop");
  }
  record("phone photos and the pixel limit");

  await drop(1024, 1024);
  await page.waitFor('document.querySelector("dialog[open]") || document.querySelector("#error").textContent', "square image");
  assert.equal(await page.text("#error"), "");
  assert.equal(await page.text("dialog .card-account"), "@alice");
  await baseline("trial-crop", { focus: "dialog [data-crop-reset]" });
  await page.click("dialog [data-crop-cancel]");
  await page.waitFor('!document.querySelector("dialog")', "cancel crop");
  assert.equal(await page.eval(source), replacement);
  record("cancel square crop");

  await drop(1010, 638);
  await page.waitFor('document.querySelector("#error").textContent', "source width below the minimum");
  assert.equal(await page.text("#error"), errors[9]);
  assert.equal(await page.eval(source), replacement);
  await baseline("trial-size", { error: "#error" });
  record("width below the minimum");

  // Break the compressed pixels while leaving the PNG dimensions intact.
  png.writeUInt32BE(0, png.indexOf("IDAT") + 4);
  await pick("damaged.png", png);
  await page.waitFor('document.querySelector("#error").textContent === ' + JSON.stringify(errors[17]), "decoder error", 10000);
  await baseline("trial-damaged", { error: "#error" });
  record("decoding failed");
  // Headless Chrome has no native file dialog. Exercise its cancel event.
  await page.eval('document.querySelector("#picture").dispatchEvent(new Event("cancel"))');
  assert.equal(await page.text("#status"), cancelled);
  assert.equal(await page.eval("document.activeElement.id"), "choose");
  assert.equal(await page.eval(source), replacement);
  await baseline("trial-cancel", { error: "#status" });
  record("cancel");
  await drop(1024, 1024);
  await page.waitFor('document.querySelector("dialog[open]")', "confirm square crop");
  for (const line of errors.slice(19)) {
    assert.ok((await page.text("dialog")).includes(line.replace(/^\[ (.+) \]$/, "$1")), line);
  }
  await page.click("[data-crop-confirm]");
  await page.waitFor(source + " !== " + JSON.stringify(replacement) + ' && document.querySelector("#stage .face").naturalWidth === 2022 && document.querySelector("#stage .face").naturalHeight === 1276', "cropped trial preview");
  record("confirm square crop");
  assert.deepEqual(await page.eval("[localStorage.length, sessionStorage.length]"), [0, 0]);

  async function leave(path: string, ...extra: string[]) {
    await loads(page, () => page.click("#return a:target"));
    assert.equal(await page.eval("location.href"), ORIGIN + path + "#trial-entry");
    await page.waitFor('document.activeElement.id === "trial-entry"', "return focus", 5000);
    if (path === "/guidelines") {
      const images = browser.requests.slice(offset).filter(r => r.url.startsWith(ORIGIN + "/guidelines/"));
      for (const image of images) {
        const resource = image.url.slice(ORIGIN.length);
        assert.match(resource, /^\/guidelines\/(?:lily|none|light|standard|deep|layers|mini-card)\.(png|svg)(\?artwork=[a-z0-9-]+)?$/);
        extra.push("GET " + resource);
      }
    }
    record("return to " + path, ["GET " + path, "GET /studio.css", ...extra]);
  }
  await leave("/login");
  await page.eval("history.back()");
  await page.waitFor('location.pathname === "/trial" && document.readyState === "complete" && !!document.querySelector("#choose")', "return to trial");
  assert.equal(await page.eval("document.images.length"), 0);
  assert.equal(await page.eval('document.querySelector("#picture").files.length'), 0);
  assert.equal(await page.text("#status"), "");
  record("history back", browser.requests.length === offset ? [] : assets);

  await page.goto(ORIGIN + "/guidelines");
  await enter("guidelines");
  await leave("/guidelines");
  await page.goto(ORIGIN + "/signup");
  await enter("signup");
  await leave("/signup");
  assert.deepEqual((await studio.stored()).accounts, []);
  assert.deepEqual(await sessionCookies(), []);

  // Create a pending account outside the trial. No formal work is permitted.
  await page.type("#email", ALICE.email);
  await page.type("#threads", ALICE.threads);
  await loads(page, () => page.click('form[action="/signup"] button'));
  await page.type("#code", await mailedCode(studio, ALICE.email));
  await loads(page, () => page.click('form[action="/login/code"] button'));
  const cookies = await sessionCookies();
  assert.equal(cookies.length, 1);
  const stored = await studio.stored();
  assert.deepEqual(stored.works, []);
  assert.deepEqual(stored.pictures, []);
  await enter("waiting");
  await page.eval("window.savedWorker = Worker; window.Worker = undefined");
  await pick("first-failure.png", await darkPicture());
  await page.waitFor('document.querySelector("#contrast [role=status]")?.textContent === ' + JSON.stringify(fallback), "first check failed");
  await page.eval("window.Worker = window.savedWorker");
  await pick("alice.png", await darkPicture());
  await page.waitFor('!!document.querySelector("#stage .card-account")', "pending preview");
  assert.equal(await page.text("#stage .card-account"), "@alice");
  await marked();
  await ready();
  assert.equal(await chosen(), "none", "the dark picture starts with unshaded white text");
  record("pending preview");
  await leave("/", "GET /copy-registration.js");
  assert.equal(await page.eval('!!document.querySelector("#copy-registration")'), true);
  assert.deepEqual(await sessionCookies(), cookies);
  // Check the visible return link without relying on any trial script.
  await page.send("Emulation.setScriptExecutionDisabled", { value: true });
  for (const [fragment, path] of [["login", "/login"], ["signup", "/signup"], ["waiting", "/"], ["guidelines", "/guidelines"]]) {
    await page.goto(ORIGIN + "/trial#" + fragment);
    const { root } = await page.send("DOM.getDocument");
    const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#return a:target" });
    assert.ok((await page.send("DOM.getBoxModel", { nodeId })).model.width > 0);
    assert.ok((await page.send("DOM.getAttributes", { nodeId })).attributes.includes(path + "#trial-entry"));
    await page.goto(ORIGIN + "/login");
  }
  await page.send("Emulation.setScriptExecutionDisabled", { value: false });
  assert.deepEqual(browser.logs.filter(entry => entry.source === "security"), [], "no blocked attempts during the trial");
  assert.deepEqual(await studio.stored(), stored, "no account, session, draft, upload or quota change");
});
