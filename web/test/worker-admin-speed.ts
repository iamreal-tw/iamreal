// How long a maintainer waits when the admin's sidebar is clicked (#1860):
// the same made-up feedback and faces, the sidebar's links to 回饋, 卡面 and
// 分類和排列 clicked in turn, each switch timed in the browser.
//
//   node --experimental-strip-types test/worker-admin-speed.ts [rounds] [rtt-ms]
//
// For each switch: from the click to the first paint of anything new
// (first visible response), to the page being usable (its workspace drawn),
// and the time the Worker took to answer the page's HTML (TTFB), which holds
// the sidebar's reads. `rtt-ms` adds that much latency to every request
// (Network.emulateNetworkConditions), a stand-in for the distance to the
// edge and Access; the Worker's own reads stay as fast as the local
// workerd's. Prints a table and writes test-output/worker-admin-speed/switches-rtt<ms>.json,
// one file for each latency, so that two runs can be compared.
// Not part of the checks: run it by hand before and after a change.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { darkPicture, lightPicture } from "../../worker/test/face-pictures.ts";
import { startWorker } from "../../worker/test/harness.ts";
import { START } from "../../worker/test/records.ts";
import { Browser } from "./e2e/cdp.ts";

const rounds = Number(process.argv[2] ?? 10);
const rtt = Number(process.argv[3] ?? 0);
const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(web, "test-output", "worker-admin-speed");
mkdirSync(out, { recursive: true });

/** What each page is usable at: its workspace drawn by its script. */
const READY: Record<string, string> = {
  "/admin/feedback": "document.readyState !== 'loading'",
  "/admin/faces": "!!document.querySelector('#catalog input[type=search]')",
  "/admin/face-settings": "!!document.querySelector('.placements')",
};

// Kept in each new document: the click's time (sessionStorage, as the old
// page has gone), the first paint, and when its workspace was there.
const PROBE = `(() => {
  addEventListener("click", e => { if (e.target.closest("nav a")) sessionStorage.clickAt = String(performance.timeOrigin + performance.now()); }, true);
  const ready = { ${Object.entries(READY).map(([path, test]) => `${JSON.stringify(path)}: () => ${test}`).join(", ")} }[location.pathname];
  window.__speed = {};
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name === "first-contentful-paint") window.__speed.fcp = e.startTime; }).observe({ type: "paint", buffered: true });
  if (ready) {
    const look = () => { if (window.__speed.ready === undefined && ready()) { window.__speed.ready = performance.now(); } };
    new MutationObserver(look).observe(document, { subtree: true, childList: true });
    document.addEventListener("readystatechange", look);
    addEventListener("load", look);
  }
})()`;

const worker = await startWorker();
let browser: Browser | undefined;
try {
  const key = await signingKey("test-key-1");
  await worker.setAccessCerts(certsOf(key));
  const ORIGIN = `http://${ADMIN.host}:${worker.url.port}`;
  browser = await Browser.launch({
    dir: out,
    args: [`--host-resolver-rules=MAP ${ADMIN.host} 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=${ORIGIN}`],
  });
  const page = await browser.newPage();

  // Feedback over a few days, each from another address (the form's limit is per address).
  await worker.setClock(START);
  for (let i = 0; i < 30; i++) {
    const form = new FormData();
    form.append("feedback", JSON.stringify({ message: `第 ${i + 1} 則：@alice 的島民證明頁在手機上會超出畫面。短編號 7K2Q9FM4XD。`, client: "web" }));
    const encoded = new Response(form);
    const sent = await worker.fetch("/api/v1/feedback", { method: "POST", body: new Uint8Array(await encoded.arrayBuffer()), headers: { "CF-Connecting-IP": `203.0.113.${i + 1}`, "Content-Type": encoded.headers.get("Content-Type")! } });
    if (sent.status !== 204) throw new Error(`feedback ${i}: HTTP ${sent.status}`);
  }
  // Twelve faces in two categories.
  if ((await worker.faces.setCategory("sample", "範例", 1, [])) !== "done") throw new Error("category");
  if ((await worker.faces.makeCategory("official", "島民證明")) !== "done") throw new Error("category");
  for (let i = 0; i < 12; i++) {
    const listing = await worker.faces.list({ code: `face-${i}`, name: `範例的卡面 ${i}`, credit: "島民證明", creditUrl: "", ink: i % 2 ? "dark" : "light", shade: i % 2 === 0, licence: "repository", designer: "official", series: null }, i % 3 ? ["sample"] : ["sample", "official"], i % 2 ? await lightPicture() : await darkPicture());
    if (!listing.listed) throw new Error(`face ${i}: ${JSON.stringify(listing)}`);
  }
  const clock = new Date(START.getTime() + 3_600_000);
  await worker.setClock(clock);
  await page.send("Network.setExtraHTTPHeaders", { headers: { "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(clock)) } });
  if (rtt > 0) await page.send("Network.emulateNetworkConditions", { offline: false, latency: rtt, downloadThroughput: -1, uploadThroughput: -1 });
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: PROBE });
  await page.resize(1440);

  const order = ["/admin/feedback", "/admin/faces", "/admin/face-settings"] as const;
  await page.goto(ORIGIN + order[order.length - 1]);
  interface Switch { readonly to: string; readonly firstPaint: number; readonly usable: number; readonly ttfb: number; readonly htmlDone: number; readonly assets: number }
  const switches: Switch[] = [];
  for (let round = 0; round < rounds + 1; round++) {
    for (const to of order) {
      await page.waitFor(`!!document.querySelector('nav a[href="${to}"]') && window.__speed?.ready !== undefined`, "the page before usable", 10_000);
      const rect = await page.eval<{ x: number; y: number }>(`(() => { const r = document.querySelector('nav a[href="${to}"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await page.during("Page.loadEventFired", async () => {
        for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...rect, button: "left", clickCount: 1 });
      });
      await page.waitFor(`location.pathname === ${JSON.stringify(to)} && window.__speed.ready !== undefined && window.__speed.fcp !== undefined`, `${to} usable`, 10_000);
      const s = await page.eval<Omit<Switch, "to">>(`(() => {
        const nav = performance.getEntriesByType("navigation")[0];
        const since = performance.timeOrigin - Number(sessionStorage.clickAt);
        const assets = Math.max(0, ...performance.getEntriesByType("resource").map(r => r.responseEnd));
        return { firstPaint: since + window.__speed.fcp, usable: since + window.__speed.ready, ttfb: nav.responseStart - nav.requestStart, htmlDone: since + nav.responseEnd, assets: since + assets };
      })()`);
      // The first round warms the browser and the Worker up; not counted.
      if (round > 0) switches.push({ to, ...s });
    }
  }
  writeFileSync(join(out, `switches-rtt${rtt}.json`), `${JSON.stringify(switches, null, 2)}\n`);
  const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };
  const p90 = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(s.length * 0.9) - 1)]!; };
  console.log(`rounds ${rounds}, added latency ${rtt} ms per request; median (p90) in ms`);
  console.log("to                     click→first paint  click→usable  HTML TTFB   click→HTML done  click→last asset");
  for (const to of order) {
    const of = switches.filter((s) => s.to === to);
    const col = (k: keyof Omit<Switch, "to">) => `${median(of.map((s) => s[k])).toFixed(0)} (${p90(of.map((s) => s[k])).toFixed(0)})`.padEnd(17);
    console.log(`${to.padEnd(22)} ${col("firstPaint")}  ${col("usable")} ${col("ttfb")} ${col("htmlDone")} ${col("assets")}`);
  }
} finally {
  await browser?.close();
  await worker.close();
}
