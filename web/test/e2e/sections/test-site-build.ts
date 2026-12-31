// The test site's build.

import { checkCertificateFormat } from "./certificate-format.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";
import { fill } from "../../../src/ui/copy.ts";
import { qrCode } from "../../../src/ui/qr.ts";
import { type Browser, type Page, sleep } from "../cdp.ts";
import { OPENER_HEADERS, TEST_SITE_CONTENT_SECURITY_POLICY } from "../headers.ts";
import { startWorkerSite } from "../worker-site.ts";
import { check, out, web, repo, SCOPE } from "../tools/run.ts";
import { C } from "../tools/copy.ts";
import { checkHeaderOn, phonePageOn, step, stepLine } from "../tools/screen-copy.ts";
import { screenshot } from "../tools/screenshots.ts";

/** The test site's app domain (design/copy/app-domain.md, src/target-test-site.ts): what the choice of a way links to. */
const TEST_APP_LINK = "https://test-app.iamreal.tw/";

/** The dark modules of the code of `text` as the page draws them (qrPath, src/ui/qr.ts; qrCode matches qrcodegen, test/qr.test.ts). */
const qrPath = (text: string): string =>
  qrCode(text)
    .modules.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + 4} ${y + 4}h1v1h-1z`] : [])))
    .join("");

/**
 * The choice of a way before step 1 (card-proof.md), on the test site's build: on a computer, the phone's way with the
 * QR code of the app domain's link and the two lines under it centred, "or", the reader's way; not numbered; the header
 * links to the home page. On a phone's width, the app's button alone.
 */
async function checkWays(tab: Page): Promise<void> {
  const ch = C.choose;
  check(!(await tab.eval<boolean>(`!!document.querySelector("[data-where]")`)), "the choice of a way is not numbered");
  check((await tab.eval<string>("document.title")) === ch.title, `the choice of a way: its title "${await tab.eval<string>("document.title")}"`);
  await checkHeaderOn("choose", "the choice of a way", tab);
  const wide = await tab.text();
  const onComputer = [ch.title, ch.by_phone, ch.by_phone_what, ch.scan, ch.after_scan, ch.or, ch.by_reader, ch.by_reader_what, ch.use_reader];
  for (const t of onComputer) check(wide.includes(t), `the choice of a way, on a computer, says "${t}"`);
  const order = onComputer.map((t) => wide.indexOf(t));
  check(order.every((at, i) => i === 0 || at > order[i - 1]!), `the choice of a way, on a computer: the phone's way first, then the reader's ${JSON.stringify(order)}`);
  for (const t of [ch.use_app, ch.no_app, fill(ch.reader_on_computer, { proof_address: "test.iamreal.tw/proof" })]) check(!wide.includes(t), `the choice of a way, on a computer, does not say "${t}"`);
  check(!wide.includes(fill(C.common.step, { step: 1, steps: 7 })), "the choice of a way: no 第 1 步");
  const code = await tab.eval<{ link: string; d: string; shown: boolean }>(`(() => {
    const q = document.querySelector("[data-way='phone'] [data-qr]");
    return { link: q?.dataset.qr ?? "", d: q?.querySelector("path.qr-dark")?.getAttribute("d") ?? "", shown: !!q && q.getBoundingClientRect().width > 0 };
  })()`);
  check(code.shown && code.link === TEST_APP_LINK, `the QR code is on the screen, of the app domain's link: ${JSON.stringify(code.link)}`);
  check(code.d === qrPath(TEST_APP_LINK), "the QR code drawn is the code of https://test-app.iamreal.tw/, module for module");
  // The QR code and its two lines centred on the phone's way, as one picture and its caption; the rest of the page from the left.
  const layout = await tab.eval<{ way: number[]; code: number[]; caption: number[]; captionAlign: string; whatAlign: string }>(`(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; };
    const way = document.querySelector("[data-way='phone']");
    const caption = way.querySelector("[data-qr] + p");
    return { way: box(way), code: box(way.querySelector("[data-qr] svg")), caption: box(caption), captionAlign: getComputedStyle(caption).textAlign, whatAlign: getComputedStyle(way.querySelector("h2 + p")).textAlign };
  })()`);
  const middle = ([l, r]: number[]) => (l! + r!) / 2;
  check(Math.abs(middle(layout.code) - middle(layout.way)) < 1 && layout.captionAlign === "center" && Math.abs(middle(layout.caption) - middle(layout.way)) < 1, `the QR code and its two lines centred on the phone's way ${JSON.stringify(layout)}`);
  check(layout.whatAlign !== "center", `the rest of the phone's way from the left ${JSON.stringify(layout)}`);
  await screenshot("testsite-0-ways", tab);
  // A phone's width: the same page, the app's way alone.
  await tab.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  try {
    const narrow = await tab.text();
    const onPhone = [ch.title, ch.use_app, ch.no_app, fill(ch.reader_on_computer, { proof_address: "test.iamreal.tw/proof" })];
    for (const t of onPhone) check(narrow.includes(t), `the choice of a way, on a phone, says "${t}"`);
    const order = onPhone.map((t) => narrow.indexOf(t));
    check(order.every((at, i) => i === 0 || at > order[i - 1]!), `the choice of a way, on a phone: in the order of card-proof.md ${JSON.stringify(order)}`);
    for (const t of [ch.by_phone, ch.scan, ch.after_scan, ch.or, ch.by_reader, ch.use_reader]) check(!narrow.includes(t), `the choice of a way, on a phone, does not say "${t}"`);
    check(!(await tab.eval<boolean>(`(() => { const q = document.querySelector("[data-qr]"); return !!q && q.getBoundingClientRect().width > 0; })()`)), "the choice of a way, on a phone: no QR code");
    const button = await tab.eval<{ href: string; target: string; shown: boolean; text: string }[]>(`[...document.querySelectorAll("#app .col a")].filter((a) => a.getBoundingClientRect().width > 0).map((a) => ({ href: a.getAttribute("href"), target: a.target, shown: true, text: a.textContent }))`);
    check(JSON.stringify(button) === JSON.stringify([{ href: TEST_APP_LINK, target: "", shown: true, text: ch.use_app }]), `the choice of a way, on a phone: one link under the header, the app's button, to the app domain in this tab ${JSON.stringify(button)}`);
    check((await tab.eval<number>(`[...document.querySelectorAll("#app button")].filter((b) => b.getBoundingClientRect().width > 0).length`)) === 0, "the choice of a way, on a phone: no button of the reader's way");
    await screenshot("testsite-0-ways-phone", tab);
  } finally {
    await tab.send("Emulation.clearDeviceMetricsOverride");
  }
}

// The test site's build (mode "testsite"), served as a deploy serves it: by a Worker's Static Assets, with the
// headers of a test log's site. Opened to the choice of a way and step 1 only, nothing else clicked: MOICA's keys and
// the real component's address are in this build, so any request to the component is failed and counted (there should be none).
export const name = "the test site's build: the mark of a test log, the test site's headers";

export async function checkBuild(browser: Browser): Promise<void> {
  const CLEARED_ON = "2026-10-31";
  const siteDist = join(out, "dist-testsite");
  process.env.IAMREAL_TEST_PROOF_LOG_CLEARED_ON = CLEARED_ON;
  await build({ root: web, configFile: join(web, "vite.config.ts"), mode: "testsite", logLevel: "warn", build: { outDir: siteDist, emptyOutDir: true } }).finally(() => delete process.env.IAMREAL_TEST_PROOF_LOG_CLEARED_ON);
  const testSite = await startWorkerSite({ proofFiles: siteDist, settings: { TEST_PROOF_LOG_CLEARED_ON: CLEARED_ON } });
  const tab = await browser.newPage();
  const componentRequests: string[] = [];
  const off = browser.on((m, p, s) => {
    if (m !== "Fetch.requestPaused" || s !== tab.sessionId) return;
    componentRequests.push(p.request.url);
    void tab.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "BlockedByClient" }).catch(() => undefined);
  });
  const logsBefore = browser.logs.length;
  try {
    await tab.send("Page.enable");
    await tab.send("Fetch.enable", { patterns: [{ urlPattern: "http://localhost:61161/*" }, { urlPattern: "http://127.0.0.1:61161/*" }] });
    // The mark as the Worker's own pages write it (design/copy/test-site.md): the sentence, then the date.
    const copy = /```\n(.*)\n```/.exec(readFileSync(join(repo, "design", "copy", "test-site.md"), "utf8"))![1]!;
    const mark = copy.replace(/\d{4}-\d{2}-\d{2}$/, CLEARED_ON);
    const markOf = (p: Page) => p.eval<{ first: boolean; text: string; date: string } | null>(`(() => {
      const m = document.querySelector("p.test-proof-log");
      return m ? { first: document.body.firstElementChild === m, text: m.textContent, date: m.querySelector("time")?.textContent ?? "" } : null;
    })()`);
    await tab.goto(`${testSite.origin}/`);
    const home = await markOf(tab);
    check(home?.text === mark, `the Worker's home page has the mark: "${home?.text}"`);
    await tab.goto(`${testSite.origin}/proof`);
    // The test site has an app domain: the card proof starts with the choice of a way; the reader's way goes to step 1,
    // whose 上一步 comes back to it.
    await tab.waitFor(step("choose"), "the test site's build's choice of a way");
    await checkWays(tab);
    await tab.clickButton(C.choose.use_reader);
    await tab.waitFor(step("before"), "the test site's build's step 1");
    check((await tab.text("[data-where]")).includes(stepLine(1)), `the reader's way goes to 第 1 步: "${await tab.text("[data-where]")}"`);
    const s1Buttons = await tab.eval<string[]>(`[...document.querySelectorAll("main button")].map((b) => b.textContent)`);
    check(JSON.stringify(s1Buttons) === JSON.stringify([C.common.back, C.common.next]), `step 1 after the choice of a way: 上一步 and 下一步 ${JSON.stringify(s1Buttons)}`);
    await tab.clickButton(C.common.back);
    await tab.waitFor(step("choose"), "上一步 on step 1: the choice of a way again");
    await tab.clickButton(C.choose.use_reader);
    await tab.waitFor(step("before"), "the test site's build's step 1");
    const shown = await markOf(tab);
    check(mark !== copy && shown !== null && shown.first && shown.text === mark && shown.date === CLEARED_ON, `the card proof page has the same mark, above everything else, its date in an element of its own: ${JSON.stringify(shown)}`);
    // The scope string the build's target has the card sign, as the page that runs says it (src/ui/test-proof-log.ts reads the target the flow reads).
    const signs = await tab.eval<string>(`document.querySelector("p.test-proof-log").dataset.scope`);
    check(signs === SCOPE && signs === "iamreal-test:public:0__________", `the test site's build signs the test log's scope string: ${signs}`);
    // The link of the last screen is the card's page on the test site. The screen itself needs a card proof, which this build
    // makes only with a real card: read from the scripts the page was sent.
    const sent = [...new Set(browser.responses.filter((r) => r.url.startsWith(`${testSite.origin}/proof/assets/`) && r.url.endsWith(".js")).map((r) => r.url))];
    const scripts = (await Promise.all(sent.map(async (u) => (await fetch(u)).text()))).join("\n");
    // iamreal.tw only as the site's name in the header, which stays on the test site (design/copy/test-site.md).
    const withoutName = scripts.replace(/site_name:["'`]iamreal\.tw["'`]/, "");
    check(sent.length > 0 && /["'`]test\.iamreal\.tw["'`]/.test(scripts) && !/["'`]iamreal\.tw["'`]/.test(withoutName), `the scripts the page was sent write links with test.iamreal.tw, not iamreal.tw (${sent.length} scripts)`);
    const doc = browser.responses.filter((r) => r.url === `${testSite.origin}/proof`).at(-1);
    check(
      doc?.headers["content-security-policy"] === TEST_SITE_CONTENT_SECURITY_POLICY &&
        doc.headers["document-isolation-policy"] === undefined &&
        doc.headers["cross-origin-opener-policy"] === OPENER_HEADERS["Cross-Origin-Opener-Policy"] &&
        doc.headers["x-robots-tag"] === "noindex",
      `the test site's headers on the page: ${JSON.stringify(doc?.headers)}`,
    );
    check(!(await tab.eval<boolean>("crossOriginIsolated")), "the test site runs without cross-origin isolation");
    // Threads only, as the production build (#309): step 1 of one platform.
    check(!(await tab.eval<boolean>(`!!document.querySelector('[data-one-proof]')`)), "the test site's build's step 1 is the one of one platform: no sentence of what the proof lists");
    check(!(await tab.text()).includes(C.before.listed_together), "the test site's build's step 1 does not say the accounts are listed together");
    await screenshot("testsite-1-before", tab);
    await tab.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
    await screenshot("testsite-1-before-phone", tab);
    await tab.send("Emulation.clearDeviceMetricsOverride");
    await tab.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 14) Mobile Chrome/130.0.0.0" });
    await tab.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
    const mobileRequests = browser.requests.length;
    await tab.goto(`${testSite.origin}/proof`);
    await tab.waitFor(step("mobile"), "the test site's phone screen");
    check((await tab.text("main h1")) === C.choose.mobile_title && (await tab.text()).includes("test.iamreal.tw/proof"), "phone with an app domain: use the app or open the site on a computer");
    check(await tab.eval<string>(`document.querySelector("[data-app-link]")?.href`) === "https://test-app.iamreal.tw/" && (await tab.text("[data-app-link]")) === C.choose.use_app, "phone: the app button uses the test site's app origin");
    check(!(await tab.eval<boolean>(`!!document.querySelector("main button")`)), "phone with an app domain: no reader path");
    await phonePageOn("the test site's phone screen", "test.iamreal.tw", tab);
    check(!await tab.eval<boolean>('!!document.querySelector("main .store-badges")'), "test site: no production store badges");
    await screenshot("testsite-mobile-browser", tab);
    await sleep(1000);
    check(browser.requests.slice(mobileRequests).every(r => !/\.wasm(?:$|\?)|\/popupForm/.test(r.url)), "phone: no WASM or component requests");
    const requests = browser.requests.filter((r) => r.sessionId === tab.sessionId || browser.sessions.get(r.sessionId)?.url.startsWith(testSite.origin)).map((r) => r.url);
    check(requests.length > 0 && requests.every((u) => u.startsWith("about:") || new URL(u).origin === testSite.origin), `the test site's build's step 1 asked for nothing outside its own origin ${JSON.stringify(requests.filter((u) => !u.startsWith(testSite.origin)).slice(0, 5))}`);
    check(componentRequests.length === 0, `the test site's build's step 1 asked nothing of the component ${JSON.stringify(componentRequests)}`);
    // The help page is gone: its old address, which the apps still link to, is the site's /prepare.
    await tab.goto(`${testSite.origin}/proof/help.html?topic=more`);
    const landed = await tab.waitFor<string>(`location.pathname === "/prepare" ? location.pathname : null`, "the old address of the help page, redirected").catch(() => "");
    check(landed === "/prepare", `/proof/help.html goes to /prepare: ${await tab.eval<string>("location.href")}`);
    await checkCertificateFormat(browser, testSite.origin);
    const violations = browser.logs.slice(logsBefore).filter((l) => /Content Security Policy/i.test(l.text));
    check(violations.length === 0, `no Content-Security-Policy violation on the test site's build ${JSON.stringify(violations.map((l) => l.text))}`);
  } finally {
    off();
    await browser.send("Target.closeTarget", { targetId: tab.targetId }).catch(() => undefined);
    await testSite.close();
  }
}
