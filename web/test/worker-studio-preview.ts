// Run independently with node --experimental-strip-types test/worker-studio-preview.ts.
// Only the local test Studio and its stand-ins for mail, Access and the back end.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { startStudio, VARS } from "../../studio/test/harness.ts";
import { confirmRegistration } from "../../studio/test/registration.ts";
import { DARK, encodePng, lightPicture } from "../../worker/test/face-pictures.ts";
import { readPng } from "../../worker/test/png.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { block } from "../../worker/test/copy.ts";
import { Browser, type Page } from "./e2e/cdp.ts";
import { saveAppearance, waitForWorkEditor, waitForWorkSave, workRevision } from "./worker-studio-browser.ts";

const out = fileURLToPath(new URL("../test-output/studio-preview/", import.meta.url));
mkdirSync(out, { recursive: true });
// Reload and request all five PNGs repeatedly within a single minute.
const studio = await startStudio({ rateLimits: { RATE_STUDIO: 1000 } });
let browser: Browser | undefined;

async function choose(page: Page, selector: string, file: string) {
  const { root } = await page.send("DOM.getDocument");
  const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  await page.send("DOM.setFileInputFiles", { nodeId, files: [file] });
}

const widths = [1024, 1440, 1920] as const;
async function resize(page: Page, width: number) {
  await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
}

async function shot(page: Page, width: number, view: string) {
  await page.eval('document.querySelector(".work-preview")?.scrollTo(0, 0)');
  await page.waitFor('[...document.images].every(e => !e.getClientRects().length || e.naturalWidth > 0)', view + " images");
  await page.eval(`Promise.all([...document.images].filter(img => img.getClientRects().length).map(img => img.decode()))`);
  await page.eval("document.fonts.ready");
  assert.ok(await page.eval("document.documentElement.scrollWidth <= innerWidth"), view);
  const file = `${width}-${view}.png`;
  const pngStart40 = performance.timeOrigin + performance.now();
  writeFileSync(join(out, file), await page.capturePng(file));
  console.log("SCREEN_MS", "preview", file, pngStart40, performance.timeOrigin + performance.now());
}

const [mark] = block("studio.md", "預覽標記");
async function marked(page: Page, selector: string, count: number) {
  const results = await page.eval(`[...document.querySelectorAll('${selector}')].filter(e => e.getClientRects().length).map(e => {
    const badge = e.querySelector(".preview-mark");
    if (!badge) return "missing";
    const m = badge.getBoundingClientRect();
    const bounds = e.getBoundingClientRect();
    if (m.width < 20 || m.height < 10 || m.left < bounds.left || m.right > bounds.right ||
        m.top < bounds.top || m.bottom > bounds.bottom || !badge.checkVisibility({visibilityProperty:true, opacityProperty:true})) return "clipped";
    for (const text of e.querySelectorAll(".card-name, .card-meta, .card-claim, .contrast-frames rect")) {
      const r = text.getBoundingClientRect();
      if (m.top < r.bottom && m.bottom > r.top && m.left < r.right && m.right > r.left) return "overlaps " + text.tagName;
    }
    return badge.innerText;
  })`);
  assert.deepEqual(results, Array(count).fill(mark), selector);
}

try {
  const host = "127.0.0.1";
  const origin = `http://${host}:${studio.url.port}`;
  const review = { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" };
  const key = await signingKey("test-key-1");
  await studio.setAccessCerts(certsOf(key));
  await studio.setSettings({ STUDIO: { ...VARS.STUDIO, host }, REVIEW: review });
  const reviewer = { "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(new Date()), aud: [review.aud] }) };
  browser = await Browser.launch({
    dir: out,
    args: [
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      // Paint whole tiles before capture and keep fading scrollbars out of the screenshots.
      "--disable-gpu",
      "--disable-partial-raster",
      "--hide-scrollbars",
      "--run-all-compositor-stages-before-draw",
    ],
  });
  const page = await browser.newPage();
  // Keep @alice for the fixed short example. Distinct synthetic variants
  // catch a default stuck on that example and identify any custom input sent.
  const owner = "alice.studio";
  await page.goto(origin + "/signup");
  await page.type("#email", "alice@example.com");
  await page.type("#threads", "@" + owner);
  await page.clickButton("寄送驗證碼");
  await page.waitFor('document.readyState === "complete" && !!document.querySelector("#code")', "email code");
  await page.type("#code", /驗證碼是 ([0-9]{6})，/.exec((await studio.mails())[0]!.text)![1]!);
  await page.clickButton("登入");
  await page.waitFor('document.readyState === "complete" && !!document.querySelector("#copy-registration")', "pending registration");
  const { cookies } = await page.send("Network.getCookies", { urls: [origin] });
  const cookie = "__Host-studio-session=" + cookies.find((c: { name: string }) => c.name === "__Host-studio-session").value;
  await confirmRegistration(studio, cookie, reviewer, origin);
  await page.goto(origin + "/");

  const original = await lightPicture();
  const file = join(out, "light.png");
  writeFileSync(file, original);
  await choose(page, '#new-picture-form input[type="file"]', file);
  await page.waitFor('!document.querySelector("[data-upload-submit]").disabled', "the picture can be uploaded");
  await page.click("[data-upload-submit]");
  await waitForWorkEditor(page);
  const work = await page.eval<string>("location.href");
  // Pin the appearance even if Studio recommends a different one on upload.
  await saveAppearance(page, "standard");
  // Reference pixels before the overlay, independent of PNG compression.
  const reference = {
    short: "b375c477739346ee53266956dced2bbf50d5984153c477ad972c307f2b7be815",
    long: "117b8223e9ced7b6a508540fc6524a0685eaa0e7bd3bd734e42884959c14bfd8",
  };
  const hashes = async (version: number) => {
    const result: Record<string, string> = {};
    for (const path of ["original", "copy", "thumbnail", "short", "long"]) {
      const response = await fetch(`${work}/${path}.png?picture=${version}`, { headers: { Cookie: cookie } });
      assert.equal(response.status, 200, path);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (path === "original") assert.ok(readPng(bytes).rgb.equals(readPng(original).rgb));
      if (version === 1 && (path === "short" || path === "long")) {
        assert.equal(createHash("sha256").update(readPng(bytes).rgb).digest("hex"), reference[path], path);
      }
      result[path] = createHash("sha256").update(bytes).digest("hex");
    }
    return result;
  };
  const before = await hashes(1);
  // On the light fixture only the short username and the long card's
  // claim reach 3:1. Match the actual framed regions, not just their count.
  async function checkMeasurements() {
    for (const which of ["short", "long"]) {
      // Probe one point inside each block in the card's 856 × 540 view box.
      const framed = await page.eval(`(() => {
        const frames = [...document.querySelectorAll(".preview-${which} .contrast-frames rect")];
        const points = [[80, 66], [170, 68], [715, 65], [710, 102], [260, 370], [130, 480]];
        return points.map(([x, y]) => frames.some(frame => {
          const dx = x - frame.x.baseVal.value;
          const dy = y - frame.y.baseVal.value;
          return dx >= 0 && dx <= frame.width.baseVal.value && dy >= 0 && dy <= frame.height.baseVal.value;
        }));
      })()`);
      assert.deepEqual(framed, [true, true, true, true, which === "short", which === "long"], which);
    }
  }
  await checkMeasurements();
  console.log("Unchanged preview files (SHA-256)", before);

  const custom = "alice.preview_1478";
  const sent: string[] = [];
  browser.on((method, params) => {
    if (method === "Network.requestWillBeSent") {
      sent.push(JSON.stringify(params.request));
      for (const entry of params.request.postDataEntries ?? []) {
        if (entry.bytes) sent.push(Buffer.from(entry.bytes, "base64").toString());
      }
    }
  });
  const account = (which: string) => page.click(`input[name="preview"][value="${which}"]`);
  const shown = () => page.eval<string[]>('[...document.querySelectorAll(".canvas .card-account")].filter(e => e.getClientRects().length).map(e => e.textContent)');
  await account("custom");
  await page.type("#preview-account", custom);
  assert.deepEqual(await shown(), Array(6).fill("@" + custom));
  await page.click("#work-submit button");
  await page.waitFor('!!document.querySelector("#name")', "work details");
  await marked(page, ".work-details .live-card", 1);
  const beforeSettings = await workRevision(page);
  await page.type("#name", "百合");
  await page.click('input[name="subject"][value="plants"]');
  assert.ok(await page.eval(`document.querySelector('input[name="subject"][value="plants"]').checked`), "plants selected");
  await waitForWorkSave(page, beforeSettings, "saved settings");
  assert.equal(await page.text("h1"), "送審：百合");
  await page.click("[data-back]");
  await page.waitFor('!!document.querySelector("#preview-account")', "return to canvas");
  assert.deepEqual(await hashes(1), before);
  await checkMeasurements();
  assert.equal(await page.eval("location.href"), work);
  assert.ok(!await page.eval(`JSON.stringify([localStorage, sessionStorage, history.state, document.cookie]).includes("${custom}")`));
  await page.goto(work);
  assert.equal(await page.eval('document.querySelector("#preview-account").value'), "");
  assert.ok(sent.some(r => r.includes("subject=plants")), "observed the actual save body");
  assert.ok(!sent.some(r => r.includes(custom)), "no custom username in outbound requests");
  assert.deepEqual(await shown(), Array(6).fill("@" + owner));
  await marked(page, ".canvas .live-card", 6);
  for (const [which, username] of [["short", "alice"], ["long", "the.longest_threads.username30"], ["owner", owner]] as const) {
    await account(which);
    assert.deepEqual(await shown(), Array(6).fill("@" + username));
    await marked(page, ".canvas .live-card", 6);
  }

  const context = (which: string) => page.click(`input[name="preview-context"][value="${which}"]`);
  for (const width of widths) {
    await resize(page, width);
    await account("owner");
    await context("standard");
    await shot(page, width, "standard");
    await account("long");
    await shot(page, width, "contrast");
    await marked(page, ".canvas .live-card", 6);
    await page.click("#preview-zoom");
    await page.eval('document.querySelector(".preview-card-window").scrollLeft = 1200');
    await shot(page, width, "zoom");
    assert.ok(await page.eval(`(() => {
      const win = document.querySelector(".preview-card-window").getBoundingClientRect();
      const m = document.querySelector(".preview-long .preview-mark").getBoundingClientRect();
      return m.left >= win.left && m.right <= win.right;
    })()`), "the mark stays in the viewport while panning");
    for (let count = 0; count < 5; count++) await page.click("#zoom-in");
    for (const top of [0, 3000]) {
      await page.eval(`document.querySelector(".preview-card-window").scrollTo(3000, ${top})`);
      await page.waitFor(`(() => {
        const win = document.querySelector(".preview-card-window").getBoundingClientRect();
        const mark = document.querySelector(".preview-long .preview-mark").getBoundingClientRect();
        return mark.top >= win.top && mark.bottom <= win.bottom && mark.left >= win.left && mark.right <= win.right;
      })()`, "panning at maximum zoom keeps the preview mark visible");
    }
    await page.click("#preview-fit");
    await account("short");
    for (const view of ["desktop", "phone", "link", "small"]) {
      await context(view);
      await shot(page, width, view);
      if (view === "small") {
        await marked(page, ".preview-thumbnails > *", 5);
        await marked(page, ".preview-comment-face", 1);
      } else {
        await marked(page, ".preview-card-stage .live-card", 1);
        if (view !== "link") assert.ok((await page.text(".preview-face-credit")).endsWith("@" + owner));
      }
    }
  }
  await context("standard");
  await account("custom");
  await page.type("#preview-account", custom);
  await saveAppearance(page, "ink");
  await page.waitFor('!!document.querySelector("#work-contrast [data-guideline-rules]")', "ink passes the contrast check");
  await marked(page, ".canvas .live-card", 6);
  // Load the replacement at the first comparison width.
  await resize(page, widths[0]);
  const replacement = join(out, "replacement.png");
  // A solid replacement stays visually distinct without resampling artwork edges.
  const { width, height } = readPng(original);
  const row = Buffer.alloc(width * 3, Buffer.from(DARK.field));
  writeFileSync(replacement, encodePng({ width, height, colourType: 2, rows: Array.from({ length: height }, () => row) }));
  await choose(page, "#replacement-picture", replacement);
  await page.click("#picture-form button");
  await page.waitFor('!document.querySelector("#picture-history").hidden', "replacement available");
  await marked(page, ".canvas .live-card", 6);
  await page.click("#picture-compare");
  for (const width of widths) {
    await resize(page, width);
    await shot(page, width, "compare");
    await marked(page, "#picture-comparison .live-card", 2);
    assert.deepEqual(await shown(), Array(7).fill("@" + custom));
  }
  await account("owner");
  assert.deepEqual(await shown(), Array(7).fill("@" + owner));
  await page.click("#picture-compare");
  await page.click("#picture-compare");
  await marked(page, "#picture-comparison .live-card", 2);
  await page.click("#picture-restore");
  await page.waitFor('document.querySelector("#picture-form").dataset.picture === "3"', "restored");
  await marked(page, ".canvas .live-card", 6);
  const restored = await hashes(3);
  for (const path of ["original", "copy", "thumbnail"]) assert.equal(restored[path], before[path]);

  await page.send("Emulation.setScriptExecutionDisabled", { value: true });
  await page.goto(work);
  assert.deepEqual(await shown(), Array(6).fill("@" + owner));
  await account("long");
  for (const width of widths) {
    await resize(page, width);
    await shot(page, width, "no-script");
    await marked(page, ".canvas .live-card", 6);
  }
  await page.click("#work-submit button");
  await page.waitFor('document.readyState === "complete" && !!document.querySelector("input[name=rights]")', "submission form");
  await page.click("input[name=rights]");
  await page.click("input[name=agree]");
  assert.ok(await page.eval('document.querySelector("#work-confirm").checkValidity()'), "both consents checked");
  await page.clickButton("送審");
  await page.waitFor(`document.readyState === "complete" && location.href === ${JSON.stringify(work)}`, "read-only work", 10000);
  assert.ok(await page.eval('!!document.querySelector(".preview-png")'), await page.text("body"));
  await marked(page, ".previews .live-card", 1);
  await account("short");
  for (const width of widths) {
    await resize(page, width);
    await shot(page, width, "submitted");
    await marked(page, ".previews .preview-png", 1);
  }
  const admin = await browser.newPage();
  await admin.send("Network.setExtraHTTPHeaders", { headers: reviewer });
  await admin.goto(origin + "/admin" + new URL(work).pathname);
  for (const width of widths) {
    await resize(admin, width);
    await admin.eval('document.querySelector(".previews").scrollIntoView()');
    await shot(admin, width, "review");
    await marked(admin, ".previews figure", 2);
  }
  assert.ok(!sent.some(r => r.includes(custom)), "no custom username during edits, replacement, submission or review");
  assert.ok(!studio.logLines().some(r => r.includes(custom)));
  assert.ok(browser.requests.filter(r => /^https?:/.test(r.url)).every(r => r.url.startsWith(origin + "/")));
  console.log("Studio previews passed at", widths, out);
} finally {
  await browser?.close();
  await studio.close();
}
