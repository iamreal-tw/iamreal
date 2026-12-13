// Run from this directory with Node 22 --experimental-strip-types.
import assert from "node:assert/strict";
import { once } from "node:events";
import { widths, file } from "./inventory.mjs";
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, openSync, closeSync, symlinkSync, writeFileSync, truncateSync, readFileSync, appendFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { startStudio, VARS } from "../../../../studio/test/harness.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../../../worker/test/access.ts";
import { darkPicture, encodePng, lightPicture, smallPicture } from "../../../../worker/test/face-pictures.ts";
import { Canvas, png } from "../../../../worker/src/raster.ts";
import contract from "../../../../design/face-contract.json" with { type: "json" };

const base = "1bd7c2208d3a33b0c95b76b673a2797a0dae1dc7";
const rounds = Number(process.argv[2] ?? 10);
assert.ok(Number.isSafeInteger(rounds) && rounds > 0);
const dir = mkdtempSync(join(tmpdir(), "pw-studio-"));
console.log(dir);
// Load the unchanged control helpers from the PR, even if main has moved.
const baseline = join(dir, "web/test");
mkdirSync(join(baseline, "e2e"), { recursive: true });
for (const name of ["studio", "worker", "design"]) symlinkSync(resolve("../../../..", name), join(dir, name));
for (const name of ["e2e/cdp.ts", "worker-studio-browser.ts", "screen-list.ts"]) {
  writeFileSync(join(baseline, name), execFileSync("git", ["show", base + ":web/test/" + name]));
}
writeFileSync(join(dir, "web/package.json"), JSON.stringify({ type: "module" }));
const { Browser, CHROME } = await import(join(baseline, "e2e/cdp.ts"));
const { HOST, REVIEW_TIME, register } = await import(join(baseline, "worker-studio-browser.ts"));

// Same local registration, clock, and six pictures for every fresh browser.
const studio = await startStudio();
try {
  const ORIGIN = "http://" + HOST + ":" + studio.url.port;
  const REVIEW = { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" };
  const key = await signingKey("test-key-1");
  await studio.setAccessCerts(certsOf(key));
  await studio.setSettings({ STUDIO: { ...VARS.STUDIO, host: HOST }, REVIEW });
  await studio.setClock(REVIEW_TIME);
  const reviewerHeaders = { "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(REVIEW_TIME), aud: [REVIEW.aud] }) };
  const cookie = await register({ studio, ORIGIN, reviewerHeaders });
  const files = await artwork();
  const fixture = { ORIGIN, files, baseline, executablePath: CHROME };
  const expected = new Map();
  writeFileSync(join(dir, "fixture.json"), JSON.stringify(fixture));
  for (let round = 1; round <= rounds + 1; round++) {
    const fault = round > rounds;
    const names = round % 2 ? ["cdp", "playwright"] : ["playwright", "cdp"];
    for (const name of names) {
      const out = join(dir, (fault ? "fault" : round) + "-" + name);
      mkdirSync(join(out, "screens"), { recursive: true });
      const args = name === "cdp" ? ["--experimental-strip-types", "cdp.mjs"]
        : ["node_modules/@playwright/test/cli.js", "test", "upload.spec.mjs", "--workers=1", "--retries=0", "--reporter=line", "--output=" + join(out, "results")];
      const log = openSync(join(out, "run.log"), "w");
      const start = performance.now();
      const child = spawn(process.execPath, args, {
        env: { ...process.env, TRIAL: out, TEST_COOKIE: cookie, FAULT: fault ? "blur" : "" },
        stdio: ["ignore", log, log], detached: true,
      });
      closeSync(log);
      const code = await waitForRun(child);
      const ms = Math.round(performance.now() - start);
      const output = readFileSync(join(out, "run.log"), "utf8");
      const record = { round, name, fault, code, ms, captureRetry: output.includes("Activating the tab for one retry") };
      if (!fault && code === 0) {
        record.interaction = Number(readFileSync(join(out, "interaction-ms")));
        record.png = [];
        for (const width of widths) {
          const layout = readFileSync(join(out, width + ".json"), "utf8");
          const png = readFileSync(join(out, "screens", file(width)));
          const hash = createHash("sha256").update(png).digest("hex");
          if (!expected.has(width)) expected.set(width, layout);
          assert.equal(layout, expected.get(width), "matching viewport, document, scroll and fonts");
          record.png.push(hash);
        }
      }
      console.log(JSON.stringify(record));
      appendFileSync(join(dir, "runs.jsonl"), JSON.stringify(record) + "\n");
      if (fault ? code !== 1 || !output.includes("1024: after screenshot") : code !== 0) process.exitCode = 1;
    }
  }
  assert.ok(!(await studio.askedOfBackEnd()).some(entry => entry.kind === "publish"));
} finally {
  await studio.close();
}

// Each run owns a process group on macOS and Linux, including Chrome and the test worker.
async function waitForRun(child) {
  const stop = () => {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };
  const timer = setTimeout(stop, 90_000);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const [code, signal] = await once(child, "exit");
    if (signal) throw new Error("Trial terminated by " + signal);
    return code;
  } finally {
    clearTimeout(timer);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

async function artwork() {
  const { widthPx: w, heightPx: h } = contract.submission;
  const clear = new Uint8Array(w * 4).fill(240);
  clear[3] = 0;
  const browser = await Browser.launch({ dir });
  try {
    const page = await browser.newPage();
    console.log((await page.send("Browser.getVersion")).product);
    const jpeg = await page.eval(`(() => {
      const canvas = document.createElement("canvas");
      canvas.width = ${w};
      canvas.height = ${h};
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#a75f34";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg").split(",")[1];
    })()`);
    const files = ["night.png", "double.png", "small.png", "clear.png", "too-big.png", "warm.jpg"].map(f => join(dir, f));
    const pictures = [await darkPicture(), await png(new Canvas(w * 2, h * 2, [236, 240, 232])), await smallPicture(),
      encodePng({ width: w, height: h, colourType: 6, rows: Array(h).fill(clear) }), await lightPicture(), Buffer.from(jpeg, "base64")];
    files.forEach((file, i) => writeFileSync(file, pictures[i]));
    truncateSync(files[4], contract.sourceImage.maxBytes + 1);
    return files;
  } finally {
    await browser.close();
  }
}
