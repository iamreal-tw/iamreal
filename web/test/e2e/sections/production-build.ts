// The production build's step 1.

import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join } from "node:path";
import { build } from "vite";
import { type Browser, sleep } from "../cdp.ts";
import { CONTENT_SECURITY_POLICY, OPENER_HEADERS } from "../headers.ts";
import { out, web, check } from "../tools/run.ts";
import { C } from "../tools/copy.ts";
import { phonePageOn, step, step1LinksOn } from "../tools/screen-copy.ts";
import { screenshot } from "../tools/screenshots.ts";

// The production build's step 1: it knows Threads only, and there is no platform table yet, so
// step 1 goes by that: the one platform named, and nothing about accounts listed together. The
// page is served from a plain local server with the page's headers and opened to step 1 only:
// the production site has an app domain, so the reader's way is chosen first and nothing else
// is clicked, and any request to MOICA's component (the real one's address) is failed
// and counted (there should be none).
export const name = "the production build's step 1: one platform, named";

export async function checkBuild(browser: Browser): Promise<void> {
  const prodDist = join(out, "dist-production");
  await build({ root: web, configFile: join(web, "vite.config.ts"), mode: "production", logLevel: "warn", build: { outDir: prodDist, emptyOutDir: true } });
  const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
  const site = createServer((req, res) => {
    // The page at /proof, its files under /proof/, as the server serves them.
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path === "/store-badges/app-store.svg" || path === "/store-badges/google-play.svg") {
      res.writeHead(200, { "Content-Type": types[".svg"]! }).end(readFileSync(join(web, "..", "design", path)));
      return;
    }
    const file = join(prodDist, path === "/proof" ? "index.html" : path.startsWith("/proof/") ? path.slice("/proof".length) : "/nothing");
    let body: Buffer;
    try {
      if (!file.startsWith(prodDist + "/")) throw new Error("outside");
      body = readFileSync(file);
    } catch {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream", "Content-Security-Policy": CONTENT_SECURITY_POLICY, ...OPENER_HEADERS }).end(body);
  });
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
  const prodUrl = `http://localhost:${(site.address() as AddressInfo).port}/proof`;
  const prod = await browser.newPage();
  const componentRequests: string[] = [];
  const off = browser.on((m, p, s) => {
    if (m !== "Fetch.requestPaused" || s !== prod.sessionId) return;
    componentRequests.push(p.request.url);
    void prod.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "BlockedByClient" }).catch(() => undefined);
  });
  try {
    await prod.send("Page.enable");
    await prod.send("Fetch.enable", { patterns: [{ urlPattern: "http://localhost:61161/*" }, { urlPattern: "http://127.0.0.1:61161/*" }] });
    await prod.goto(prodUrl);
    await prod.waitFor(step("choose"), "the production build's choice of a way");
    check(!await prod.eval<boolean>('!!document.querySelector("main .store-badges")'), "desktop: no store badges");
    await prod.clickButton(C.choose.use_reader);
    await prod.waitFor(step("before"), "the production build's step 1");
    // One platform: what the proof says and that it is public is step 5's first sentence, not step 1's.
    const s1 = await prod.text();
    check(!(await prod.eval<boolean>(`!!document.querySelector('[data-one-proof]')`)) && !s1.includes(C.before.one_proof), "the production build's step 1: no sentence of what the proof lists");
    check(
      [C.before.title, C.before.duration, C.before.prepare_card, C.before.citizens_only, C.before.why_physical, C.before.how_to_get].every((x) => s1.includes(x)) && !s1.includes("島民證明只接受本國國民的自然人憑證"),
      "the production build's step 1: the words of card-proof.md",
    );
    await step1LinksOn("the production build's step 1", prod);
    check(!(await prod.eval<boolean>(`!!document.querySelector('[data-listed-together]')`)) && !(await prod.text()).includes(C.before.listed_together), "the production build's step 1 does not say the accounts are listed together");
    await screenshot("production-1-before", prod);
    await prod.eval(`document.querySelectorAll('details').forEach((d) => (d.open = true))`);
    await screenshot("production-1-before-open", prod);
    await prod.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1" });
    await prod.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
    await prod.goto(prodUrl);
    await prod.waitFor(step("mobile"), "the production build's phone screen");
    check((await prod.text("main h1")) === C.choose.mobile_title && (await prod.text()).includes("iamreal.tw/proof"), "phone with an app domain: use the app or open the site on a computer");
    check(await prod.eval<string>(`document.querySelector("[data-app-link]")?.href`) === "https://app.iamreal.tw/" && (await prod.text("[data-app-link]")) === C.choose.use_app, "phone: the app button uses the production site's app origin");
    check(!(await prod.eval<boolean>(`!!document.querySelector("main button")`)), "phone: no reader path");
    await phonePageOn("the production build's phone screen", "iamreal.tw", prod);
    const badges = await prod.eval<string[][]>(`Promise.all(Array.from(document.querySelectorAll(".store-badges img"), async img => {
      await img.decode();
      const link = img.parentElement;
      return [link.href, img.getAttribute("src"), img.alt, link.target, link.rel];
    }))`);
    check(JSON.stringify(badges) === JSON.stringify([
      ["https://apps.apple.com/app/id6837606453", "/store-badges/app-store.svg", C.choose.app_store, "_blank", "noopener noreferrer"],
      ["https://play.google.com/store/apps/details?id=tw.iamreal.app", "/store-badges/google-play.svg", C.choose.google_play, "_blank", "noopener noreferrer"],
    ]), "phone: both store badges load and link to the production app, App Store first");
    const phone = await prod.text("main");
    check(phone.includes(C.choose.download) && phone.includes(C.choose.trademarks), "phone: download prompt and trademarks");
    await screenshot("mobile-browser", prod);
    await prod.send("Emulation.setUserAgentOverride", {
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
      platform: "Linux x86_64",
    });
    await prod.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await prod.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    const beforeTablet = browser.requests.length;
    await prod.goto(prodUrl);
    await prod.waitFor(step("mobile"), "the Android tablet in desktop mode");
    check(!(await prod.eval<boolean>(`!!document.querySelector("main button")`)), "Android desktop mode: no reader path");
    await screenshot("android-tablet-desktop-mode", prod);
    await sleep(1000);
    check(browser.requests.slice(beforeTablet).every(r => !/\.wasm(?:$|\?)|\/popupForm/.test(r.url)), "Android desktop mode: no WASM or component requests");
    // A Linux laptop with a touch screen and a touchpad: the same user agent and touch points, and a fine pointer (#1359),
    // the mouse every test browser is launched with (cdp.ts).
    await prod.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    const touchScreen = (await prod.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => 10 })`,
    })).identifier as string;
    await prod.goto(prodUrl);
    await prod.waitFor(step("choose"), "the Linux laptop with a touch screen");
    check(await prod.eval<boolean>(`navigator.maxTouchPoints === 10 && matchMedia("(any-pointer: fine)").matches`), "the Linux laptop: touch points and a fine pointer");
    check(await prod.eval<boolean>(`!!document.querySelector("main button")`), "the Linux laptop: a way on to the card reader");
    await prod.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: touchScreen });
    check(componentRequests.length === 0, `the production build's step 1 asked nothing of the component ${JSON.stringify(componentRequests)}`);
  } finally {
    off();
    await browser.send("Target.closeTarget", { targetId: prod.targetId }).catch(() => undefined);
    await new Promise((r) => site.close(r));
  }
}
