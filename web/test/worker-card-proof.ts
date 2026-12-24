// One card proof from the screen, in headless Chrome, against the Worker
// (worker/) in the local workerd, then the page of the card it made. Nothing
// real: test keys, a fake card behind a fake component, a fake MOICA.
//
//   node --experimental-strip-types test/worker-card-proof.ts   (pnpm test:worker)
//
// 1. Makes throwaway issuer keys (G2, G3), a card and a CRL of each
//    (test/fixtures/).
// 2. Builds the page in mode "test" (vite.config.ts) with those keys, and
//    starts the Worker's test build (worker/test/harness.ts) with the same
//    keys and that build as its card proof page (Static Assets). The Worker
//    verifies the proof with its own verifier and writes the record.
// 3. Has the Worker's hourly schedule mirror the two CRLs from the fake
//    MOICA into the simulated R2 bucket.
// 4. The page is opened through the small server in front of the Worker
//    that stands in the place of the data domain (test/e2e/worker-site.ts):
//    it answers /crl/… from the Worker's bucket, read-only, and hands every
//    other request to the Worker as it is.
// 5. Clicks through the seven steps like a cardholder (real mouse events,
//    cdp.ts), declaring @alice on Threads; presses 分享到 Threads on step 6
//    (你的島民證明; its new tab not opened), 複製連結 and 完成 on step 7,
//    which opens the card's page in the same tab.
// 6. Opens the home page and /p/<short ID>: the page of the card lists the
//    account just declared, by the sentences of design/copy/proof-page.md.
//    Takes screenshots of both at a desktop's and a phone's width, and
//    measures the bottom of the page of the card (proof-bottom.ts). Opens
//    how to check a proof (/check, design/copy/check.md): on a phone's
//    390×700, sections 1 and 2 are on the first screen, and item 2 of the
//    list breaks after its comma. Screenshots of it too.
// 7. Opens the FAQ (/faq, design/copy/faq.md): every question folded;
//    a click, or Enter, opens one and closes
//    it again; a link to a category opens none; a link to a question, on
//    the page or from another, opens that one, on the screen; without the
//    script (/copy.js, blocked) a question is still opened by a click.
//    Screenshots of the page as it opens and with one question opened by
//    its address.
// 8. Opens the card's page of hanging its proof (/hang/<short ID>,
//    design/copy/hang.md, 示範): the demonstration plays in place of the five
//    pictures once its button on the first frame is pressed, never by itself,
//    to its last frame; its other button stops it there and plays it again;
//    the step being shown is marked; beside the steps on a desktop, above
//    them on a phone; with reduced motion it plays all the same; without its
//    player (/demo.js, blocked) the page is the five pictures. Screenshots of
//    the three. The page without a proof (/hang) plays it too, with the
//    examples; a device that says it is Android shows Android's way back from
//    the links on both.
// 9. The counts the visitors' pages send (/count.js; spec/counts.md,
//    ADR-0032, ADR-0039), read from the Worker's bucket: every kind of page
//    once, of the right kind, the page of a card with its short ID; the
//    source is the domain of the Referer and nothing of any address's query;
//    a link to /proof is the action that starts a card proof, with the
//    card's short ID, and 複製連結 on /hang/<short ID> is copy_proof_link;
//    the card proof page takes the visit ID away, so the page after it has a
//    new one; the visitors' counts carry no card proof device ID, and the
//    card proof's no visit ID; without the script (/count.js, blocked) the
//    page is the same. The two buttons pressed after the card proof was done
//    are a count each, with its attempt ID.
// 10. Opens the feedback page (/feedback, design/copy/feedback.md): it shows
//    what it will send of the device, as the card proof page's counts read
//    it; over 4,000 characters it says so and 送出 is disabled; a feedback
//    sent is the one the Worker's bucket then holds, and the form gives way
//    to 收到了; with screenshots, a JPEG longer than 2,000 pixels with a
//    place, a camera and a turn in its EXIF and a PNG, each is kept as it
//    was made anew in the browser: no EXIF, turned as it is to be seen, no
//    longer than 2,000 pixels, no larger than 1 MiB; each is shown as a
//    thumbnail of what is sent (選好的截圖), square, named for a screen reader
//    by its place in the row, with 處理中 and 送出 disabled while it is
//    being made; a file that is not a PNG or a JPEG is not taken, and says
//    so; 移除 takes one away, and the rest are numbered again; on a full day
//    it says so and stays. Opened as a
//    card proof that stopped opens it, with a request ID after the #: the ID
//    is the box's first line, with the sentence that says what it is for; no
//    request holds it, and with the line deleted the feedback kept has it
//    nowhere; left there, it goes with the text only. Something after the #
//    that is not a request ID is nothing. It asks for nothing of another site.
//    Screenshots at a desktop's and a phone's width.
//
// The screens' own sentences, every way a card proof stops and every kind
// of record are test/e2e/ui.ts's, which runs against the Worker too (#69);
// what only this file looks at is the visitors' pages after a card proof.
// The checks of a pull request run it with the other two browser tests
// (.github/workflows/checks-browser.yml).
//
// The browser resolves no host name but localhost and 127.0.0.1
// (--host-resolver-rules): the profile a page of a card embeds gets no
// further than its name.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { VISIT_ID_KEY, readCount } from "iamreal-protocol/counts.ts";
import { familiesOf } from "iamreal-protocol/families.ts";
import { versionsOf } from "iamreal-protocol/versions.ts";
import { block, copySection } from "../../worker/test/copy.ts";
import { startNativeContainer } from "../../worker/test/native-container.ts";
import { COPY } from "../src/ui/copy.ts";
import { Browser, type Page, sleep } from "./e2e/cdp.ts";
import { anchorOffset, taiwanDate } from "./e2e/clock.ts";
import { facesLoaded } from "./e2e/faces.ts";
import { FakeComponent } from "./e2e/fake-component.ts";
import { serveProvingKeys } from "./e2e/proving-key-files.ts";
import { startWorkerSite } from "./e2e/worker-site.ts";
import { AUTHORITY_KEY_ID, KEY_USAGE_ENCRYPTION, SUBJECT_KEY_ID, buildTbs, certificate, name } from "./fixtures/certs.ts";
import { makeCrl } from "./fixtures/crls.ts";
import { EXIF_CAMERA, holds, jpegMarkers, jpegSize, pngSize, withExifPlace } from "./fixtures/exif.ts";
import { hex, makeKey } from "./fixtures/der-build.ts";
import { randomSerials, testIssuerKeys } from "./fixtures/world.ts";
import { proofBottomProblems } from "./proof-bottom.ts";


const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..");
const repo = join(web, "..");
const out = join(web, "test-output", "worker");
const PIN = "834271";
const C = COPY;
/** A code block of design/copy/feedback.md, its lines. */
const feedbackBlock = (heading: string, n = 0): string[] => block("feedback.md", heading, n);
/** The sentences of a table of design/copy/feedback.md's section: the last cell of each row, its backquotes taken off. */
const feedbackCopy = (heading: string): string[] =>
  copySection("feedback.md", heading)
    .split("\n")
    .filter((l) => l.startsWith("| ") && !l.startsWith("|---"))
    .slice(1)
    .map((l) => l.slice(2, -2).split(" | ").at(-1)!.replace(/^`(.*)`$/, "$1"));

let failures = 0;
const check = (ok: boolean, what: string): boolean => {
  console.log(`${ok ? "ok    " : "FAIL  "} ${what}`);
  if (!ok) failures++;
  return ok;
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1. Keys, a card, CRLs ----------------------------------------------------------

const issuerKeys = await testIssuerKeys();
const issuers = [
  { name: "G2" as const, modulus: issuerKeys.G2.modulus.toString(16), bits: 2048 as const },
  { name: "G3" as const, modulus: issuerKeys.G3.modulus.toString(16), bits: 4096 as const },
];
const cardKey = await makeKey(2048);
const SERIAL = "1234567890abcdef1234567890abcdef";
const tbs = (serial: string, leading?: Uint8Array[]): Uint8Array => buildTbs({ spki: cardKey.spki, serial: hex(serial), subject: name("測試用戶"), leadingExtensions: leading });
const signing = await certificate(tbs(SERIAL), issuerKeys.G3);
const encryption = await certificate(tbs(`7${SERIAL.slice(1)}`, [AUTHORITY_KEY_ID, SUBJECT_KEY_ID, KEY_USAGE_ENCRYPTION]), issuerKeys.G3);
/**
 * How far the test's clocks, the Worker's and every page's, run ahead of the machine's: from noon in Taiwan of the
 * machine's date (e2e/clock.ts), so that a run that starts just before midnight still finds the pages on the date it
 * expects (#1627).
 */
const machineStart = Date.now();
const AHEAD = anchorOffset(machineStart);
/** The run's date in Taiwan: the card proof's, and the CRLs', which are dated its first second. */
const today = taiwanDate(machineStart + AHEAD);
const crlTime = new Date(Date.parse(`${today}T00:00:00+08:00`));
const crls = {
  G2: await makeCrl({ issuer: issuerKeys.G2, serials: randomSerials(2_000, 5n), crlNumber: 200n, thisUpdate: crlTime }),
  G3: await makeCrl({ issuer: issuerKeys.G3, serials: randomSerials(20_000, 3n), crlNumber: 300n, thisUpdate: crlTime }),
};

// 2. The page and the Worker -------------------------------------------------------

// The fake component, before the page: its address goes into the page's build.
const component = new FakeComponent();
const COMPONENT = await component.start();

console.log("building the page (mode test)");
const dist = join(out, "dist");
await build({
  root: web,
  configFile: join(web, "vite.config.ts"),
  mode: "test",
  logLevel: "warn",
  define: {
    __IAMREAL_TEST_ISSUERS__: JSON.stringify(issuers),
    __IAMREAL_TEST_COMPONENT__: JSON.stringify(COMPONENT),
    __IAMREAL_TEST_IDLE_MS__: JSON.stringify(25_000),
  },
  build: { outDir: dist, emptyOutDir: true },
});

console.log("starting the Worker (test build) with that page");
const container = await startNativeContainer(out);
const site = await startWorkerSite({ proofFiles: dist, issuers, own: serveProvingKeys, proofContainerUrl: container.origin }).catch(async (error: unknown) => {
  await Promise.all([component.stop(), container.close()]);
  throw error;
});
const { worker } = site;
await site.setClockAhead(AHEAD);
let browser: Browser | undefined;

try {
  // 3. The mirror ----------------------------------------------------------------
  worker.moica.serve("G2", crls.G2);
  worker.moica.serve("G3", crls.G3);
  const round = await worker.runSchedule();
  const index = new TextDecoder().decode((await worker.files("crl/index.jsonl"))[0]?.bytes ?? new Uint8Array());
  check(round.outcome === "ok" && index.split("\n").filter(Boolean).length === 2, `the Worker's schedule mirrored the two CRLs (${round.outcome})`);

  // 4. In the place of the data domain: the server in front of the Worker.
  const ORIGIN = site.origin;
  component.card = { certificates: [encryption, signing], signingCertificate: signing, signingKey: cardKey.privateKey, pin: PIN, tries: 3 };

  // 5. Get a record for the visitor pages.
  const chrome = await Browser.launch({ dir: out, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"] });
  browser = chrome;
  /** A new tab whose clock, Date.now (src/index.ts), runs `AHEAD` like the Worker's, in every load, before the page's scripts. */
  const newPage = async (): Promise<Page> => {
    const tab = await chrome.newPage();
    await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const now = Date.now.bind(Date); Date.now = () => now() + ${AHEAD}; })()` });
    return tab;
  };
  const page = await newPage();
  await page.send("Page.enable");
  await page.send("Runtime.enable");
  const step = (n: string): string => `document.querySelector('[data-step="${n}"]')`;
  const where = (): Promise<string> => page.text("[data-where]");
  const stepLine = (n: number): string => C.common.step.replace("{step}", String(n)).replace("{steps}", "7");
  const stopped = `(document.querySelector('[data-list] [data-state="halt"] [data-why]')?.innerText || document.querySelector('[data-message]')?.innerText || "")`;
  /** Waits for a step, or stops with what the page says where it stopped. */
  const waitStep = async (n: string, what: string, ms = 60_000): Promise<void> => {
    const r = await page.waitFor<string>(`${step(n)} ? "there" : (${stopped} || null)`, what, ms);
    if (r !== "there") throw new Error(`${what}: the page stopped with "${r}"`);
  };

  await page.goto(`${ORIGIN}/proof`);
  await waitStep("before", "step 1");
  check((await where()).includes(stepLine(1)), `step 1 (開始之前): "${await where()}"`);
  check(!(await page.eval<boolean>("crossOriginIsolated")), "the page runs without cross-origin isolation");
  await page.clickButton(C.common.next);
  await waitStep("read", "step 2");
  check((await where()).includes(stepLine(2)), "step 2 (讀取卡片)");
  await page.clickButton(C.read.read_card);
  const read = await page.waitFor<string>(
    `(() => {
      const why = ${stopped};
      if (why) return why;
      const next = [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.common.next)});
      return next && !next.disabled ? "done" : null;
    })()`,
    "step 2's list to end",
    60_000,
  );
  check(read === "done", `the card was read, its certificate checked against the CRL the Worker mirrored: ${read}`);
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3");
  check((await where()).includes(stepLine(3)), "step 3 (輸入 PIN 碼)");
  await page.type("#pin", PIN);
  await page.clickButton(C.pin.confirm_card);
  await waitStep("accounts", "step 4");
  check((await where()).includes(stepLine(4)), "step 4 (你的帳號): the Worker answered for the card's state");
  await page.type("#account-threads", "alice");
  await page.clickButton(C.common.next);
  await waitStep("confirm", "step 5");
  check((await where()).includes(stepLine(5)), "step 5 (確認)");
  await page.waitFor(`!!document.querySelector('[data-confirm-sign]:enabled') || null`, "step 5: the account display lookup has completed");
  await page.clickButton(C.confirm.button_declare);
  await waitStep("your-card", "step 6", 180_000);
  check((await where()).includes(stepLine(6)), "step 6 (你的島民證明): the Worker verified the proof and wrote the record");
  await facesLoaded(page, "step 6: the faces and the card");
  await page.waitFor(`!!document.querySelector('[data-share]') || null`, "step 6: sharing is available");
  // Pressed after the card proof was done: each is a count of its own (spec/counts.md, "Actions of a card proof"), read in 9.
  // The share opens Threads in a new tab: the click is real, the tab is not opened (nothing here goes past localhost).
  await page.eval(`document.addEventListener("click", (e) => { if (e.target.closest("[data-share]")) e.preventDefault(); }, true)`);
  await page.click("main a[data-share]");
  // No face pressed: 下一步 chooses nothing.
  await page.clickButton(C.common.next);
  await waitStep("hang", "step 7");
  check((await where()).includes(stepLine(7)), "step 7 (掛上去)");
  const hang = await page.text();
  const short = /iamreal\.tw\/p\/([0-9A-Z]{10})/.exec(hang)?.[1] ?? "";
  check(short !== "", `step 7 gives the card's link: iamreal.tw/p/${short}`);
  await page.clickButton(C.hang.copy);
  await page.clickButton(C.common.done);
  const landed = await page.waitFor<string>(`(location.pathname.startsWith("/p/") && document.readyState === "complete" && location.pathname) || null`, "the card's page", 30_000);
  check(landed === `/p/${short}` && (await page.text()).includes("@alice"), `完成 opens the card's page in this tab: ${landed}`);
  const records = component.requests.filter((r) => r.func === "MakeSignature").length;
  check(records === 2, `the card signed twice (${records})`);

  // 6. The pages -----------------------------------------------------------------
  const screens = join(out, "screens");
  mkdirSync(screens, { recursive: true });
  const shot = async (p: Page, file: string, width: number): Promise<void> => {
    await p.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    const m = await p.send("Page.getLayoutMetrics");
    const height = Math.ceil(m.cssContentSize?.height ?? m.contentSize.height);
    const { data } = await p.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
    writeFileSync(join(screens, file), Buffer.from(data, "base64"));
  };
  const proofCopy = readFileSync(join(repo, "design", "copy", "proof-page.md"), "utf8");
  /**
   * The lines of the first code block of a section of proof-page.md, the example account kept (this card proof
   * declared @alice too), the example ordinal (第 128 張) replaced: this card is the first of a proof log that was empty;
   * the example day the card was signed on (2026-11-06) replaced by today, the day of this card proof.
   */
  const section = (heading: string): string[] => {
    const text = proofCopy.slice(proofCopy.indexOf(`\n## ${heading}`));
    return /```\n([\s\S]*?)\n```/.exec(text)![1]!
      .split("\n")
      .map((l) => l.trim().replace("第 128 張", "第 1 張").replace("2026-11-06", today))
      .filter((l) => l !== "" && !/^（[^）]*）$/.test(l));
  };
  const squash = (s: string): string => s.replace(/\s/gu, "");

  const visitor = await newPage();
  await visitor.send("Page.enable");
  await visitor.send("Runtime.enable");
  const res = await fetch(`${ORIGIN}/p/${short}`);
  check(res.status === 200 && res.headers.get("cache-control") === "public, max-age=60, must-revalidate", `GET /p/${short}: ${res.status}, cached for at most 60 seconds`);
  await visitor.goto(`${ORIGIN}/p/${short}`);
  await shot(visitor, "card-desktop.png", 1100);
  await shot(visitor, "card-phone.png", 390);
  for (const width of [320, 390, 1100]) {
    const problems = await proofBottomProblems(visitor, width);
    check(problems.length === 0, `the bottom of the page of the card at ${width}: ${problems.join("; ") || "even gaps and line heights, the dot between its links"}`);
  }
  const card = squash(await visitor.text("body"));
  for (const line of section("1. ")) check(card.includes(squash(line)), `the page of the card says "${line}"`);
  // Section 2's heading and the address to look for; section 3: the last card proof today, what was checked that day, the
  // record's heading, the one record of the first card proof and the advice after it; section 4's small link to /check.
  const record = section("3. ");
  const checked = record.filter((l) => l.startsWith("那一天") || l.startsWith("☑")).map((l) => l.replace(/^☑ /, ""));
  for (const line of [section("2. ")[0]!, `iamreal.tw/p/${short}`, `上次用自然人憑證簽署：今天（${today}）`, ...checked, record.find((l) => l.startsWith("這張島民證明的紀錄"))!, `${today}　表示 @alice 是台灣人`, record.at(-1)!, "完整的檢查方法"]) {
    check(card.includes(squash(line)), `the page of the card says "${line}"`);
  }
  // The mark of a test log (design/copy/test-site.md), with the date of the Worker's setting in place of the example's.
  const mark = /```\n(.*)\n```/.exec(readFileSync(join(repo, "design", "copy", "test-site.md"), "utf8"))![1]!;
  const marked = new RegExp(squash(mark).replace(/\d{4}-\d{2}-\d{2}/, "\\d{4}-\\d{2}-\\d{2}"));
  check(/\d{4}-\d{2}-\d{2}$/.test(mark) && marked.test(card), `the page of the card has the mark of a test log: "${mark}", with its own date`);

  await visitor.goto(`${ORIGIN}/`);
  const home = squash(await visitor.text("body"));
  check(home.includes(squash("現在有 1 張島民證明")) && home.includes(squash("其中 1 張在過去三個月內用自然人憑證簽署過")) && home.includes(squash("現在有 1 張島民證明。")), "the home page counts the card (design/copy/home.md, 現在有幾張 and 結尾)");
  await shot(visitor, "home-desktop.png", 1100);
  await shot(visitor, "home-phone.png", 390);
  // The pictures of steps 2 and 3 (home.md, 三個步驟): what is drawn in step 3's is nowhere nearer to the edges of its
  // panel than step 2's box is to its own, to 4px, the typefaces of this computer being what they are.
  for (const width of [320, 390, 430, 1100]) {
    await visitor.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    const [margin2, margin3] = await visitor.eval<[number, number]>(`document.fonts.ready.then(() => [".field", ".holder"].map((kind) => {
      const panel = document.querySelector(".get .draw" + kind);
      const p = panel.getBoundingClientRect();
      return Math.min(...[...panel.children].map((c) => c.getBoundingClientRect()).flatMap((c) => [c.left - p.left, p.right - c.right, c.top - p.top, p.bottom - c.bottom]));
    }))`);
    check(margin3 >= margin2 - 4, `the home page at ${width}: step 3's picture keeps ${margin3.toFixed(1)}px at its edges, step 2's ${margin2.toFixed(1)}px`);
  }
  check(await visitor.eval<boolean>("document.cookie === ''"), "the pages set no cookie");

  // How to check a proof (design/copy/check.md): on a phone's 390 no scrolling sideways, the three things one under
  // another; on a desktop's 1100 the three side by side, their pictures starting on one line.
  await visitor.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 700, deviceScaleFactor: 1, mobile: true });
  await visitor.goto(`${ORIGIN}/check`);
  /** How wide the page is, and the top of each of the three things' pictures. */
  const checkLayout = (): Promise<{ width: number; tops: number[] }> =>
    visitor.eval(`document.fonts.ready.then(() => ({
      width: document.documentElement.scrollWidth,
      tops: [...document.querySelectorAll(".things .thing .sketch")].map((f) => Math.round(f.getBoundingClientRect().top)),
    }))`);
  const phoneCheck = await checkLayout();
  check(phoneCheck.width <= 390, `/check: a phone's 390 does not scroll sideways (${phoneCheck.width})`);
  check(phoneCheck.tops.length === 3 && phoneCheck.tops[0]! < phoneCheck.tops[1]! && phoneCheck.tops[1]! < phoneCheck.tops[2]!, `/check: on a phone the three things one under another (${phoneCheck.tops.join()})`);
  await visitor.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });
  const desktopCheck = await checkLayout();
  check(desktopCheck.tops.length === 3 && new Set(desktopCheck.tops).size === 1, `/check: on a desktop the three things side by side (${desktopCheck.tops.join()})`);
  await shot(visitor, "check-phone.png", 390);
  await shot(visitor, "check-desktop.png", 1100);

  // 7. The FAQ: all questions folded; a link to one opens it (design/copy/faq.md, at the top) ----
  /** The ids of the questions that are open. */
  const openIds = (p: Page): Promise<string[]> => p.eval<string[]>(`[...document.querySelectorAll("details.question[open]")].map((d) => d.id)`);
  /** Whether the top of the element with this id is on the screen. */
  const onScreen = (p: Page, id: string): Promise<boolean> =>
    p.eval<boolean>(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; })()`);
  /** Back to a desktop's width, after a screenshot at a phone's. */
  const desktop = (p: Page): Promise<unknown> => p.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });
  await desktop(visitor);
  await visitor.goto(`${ORIGIN}/faq`);
  const questions = await visitor.eval<number>(`document.querySelectorAll("details.question").length`);
  check(questions > 20 && (await openIds(visitor)).length === 0, `/faq: all ${questions} questions folded`);
  await shot(visitor, "faq-desktop.png", 1100);
  await shot(visitor, "faq-phone.png", 390);
  await desktop(visitor);
  // A click on a question opens it, another closes it; from the keyboard too.
  await visitor.click("#account-public > summary");
  check((await openIds(visitor)).join() === "account-public", "/faq: a click on a question opens it");
  await visitor.click("#account-public > summary");
  check((await openIds(visitor)).length === 0, "/faq: a second click closes it");
  await visitor.eval(`document.querySelector("#what-we-see > summary").focus()`);
  for (const type of ["keyDown", "keyUp"]) await visitor.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" && { text: "\r" }) });
  check((await visitor.waitFor<string>(`document.querySelector("#what-we-see").open ? "open" : null`, "the question to open from the keyboard", 5_000).catch(() => "")) === "open", "/faq: Enter on a question opens it");
  // A link to a category scrolls to it and opens nothing.
  await visitor.goto(`${ORIGIN}/faq`);
  await visitor.click('.categories a[href="#cat-use"]');
  check((await visitor.waitFor<boolean>(`location.hash === "#cat-use"`, "the link to a category", 5_000)) && (await onScreen(visitor, "cat-use")) && (await openIds(visitor)).length === 0, "/faq#cat-use from the list of the categories: the category on the screen, no question opened");
  // A link on the same page to a question opens it.
  await visitor.eval(`(() => { const a = document.createElement("a"); a.href = "#lost-card"; a.id = "to-lost-card"; a.textContent = "lost-card"; document.querySelector(".categories").append(a); })()`);
  await visitor.click("#to-lost-card");
  await visitor.waitFor<boolean>(`document.querySelector("#lost-card").open`, "the question a link on the page goes to, to open", 5_000).catch(() => false);
  check((await openIds(visitor)).join() === "lost-card" && (await onScreen(visitor, "lost-card")), "/faq: a link on the page to #lost-card opens that question, on the screen");
  // An address that names a question, from another page: that question open, on the screen; no other.
  await visitor.goto(`${ORIGIN}/`);
  await visitor.goto(`${ORIGIN}/faq#personal-data`);
  check((await openIds(visitor)).join() === "personal-data" && (await onScreen(visitor, "personal-data")), "/faq#personal-data: only the named question in 最多人問的 opens");
  await visitor.goto(`${ORIGIN}/`);
  await visitor.goto(`${ORIGIN}/faq#threads-knows`);
  check((await openIds(visitor)).join() === "threads-knows" && (await onScreen(visitor, "threads-knows")), "/faq#threads-knows: that question open, on the screen, no other");
  // The whole page from its top, the question left open: a screenshot taken scrolled down leaves rows of it blank.
  await visitor.eval("scrollTo(0, 0)");
  await shot(visitor, "faq-question-desktop.png", 1100);
  await shot(visitor, "faq-question-phone.png", 390);
  // (From another page: Page.navigate from /faq#… to /faq#… is a navigation in the page, with no load event to wait for.)
  await visitor.goto(`${ORIGIN}/`);
  await visitor.goto(`${ORIGIN}/faq#cat-privacy`);
  check((await openIds(visitor)).length === 0 && (await onScreen(visitor, "cat-privacy")), "/faq#cat-privacy: the category on the screen, no question opened");
  // Without the script: the browser scrolls to the question but does not open it; a click does.
  const noScript = await newPage();
  await noScript.send("Page.enable");
  await noScript.send("Runtime.enable");
  await noScript.send("Network.enable");
  await noScript.send("Network.setBlockedURLs", { urls: ["*/copy.js"] });
  await desktop(noScript);
  await noScript.goto(`${ORIGIN}/faq#threads-knows`);
  check((await openIds(noScript)).length === 0 && (await onScreen(noScript, "threads-knows")), "/faq#threads-knows without the script: the question on the screen, folded (the script is what opens it)");
  await noScript.click("#threads-knows > summary");
  check((await openIds(noScript)).join() === "threads-knows", "/faq without the script: a click on a question opens it");

  // 8. Hanging the proof: the demonstration of design/copy/hang.md (示範), played by /demo.js -----------------
  /** What the page shows of the demonstration: whether it plays, the button's word, the steps marked, how far the timeline is (ms). */
  const demoNow = (p: Page): Promise<{ playing: string | undefined; button: string; marked: string[]; at: number; still: number }> =>
    p.eval(`(() => {
      const demo = document.querySelector("[data-demo]");
      const row = demo.querySelector(".demo-row");
      const shown = (e) => e !== null && e.getClientRects().length > 0;
      return {
        playing: demo.dataset.playing,
        // The one button of the demonstration there is to press: the one on its first frame, then the one under it.
        button: [...demo.querySelectorAll("button")].filter(shown).map((b) => b.textContent).join(),
        marked: [...document.querySelectorAll("[data-step].now")].map((e) => e.dataset.step),
        // In whole milliseconds: Chrome has given the end, 20700, as 20699.999999999996.
        at: row.getAnimations().length === 0 ? -1 : Math.round(Number(row.getAnimations()[0].currentTime)),
        still: [...document.querySelectorAll("figure.sketch")].filter(shown).length,
      };
    })()`);
  /** The whole timeline, in ms (design/motion/hang.json). */
  const DEMO_LENGTH = 20_700;
  const demoCopy = /\n## 示範\n([\s\S]*?)\n## /.exec(readFileSync(join(repo, "design", "copy", "hang.md"), "utf8"))![1]!;
  const startWord = /\| 還沒播過（在第一格的中間） \| (.*) \|/.exec(demoCopy)![1]!;
  const stopWord = /\| 示範還在動 \| (.*) \|/.exec(demoCopy)![1]!;
  const replayWord = /\| 停了或動完了 \| (.*) \|/.exec(demoCopy)![1]!;
  const hangUrl = `${ORIGIN}/hang/${short}`;
  /** Scrolls the demonstration onto the screen, gives it time to start, and checks that it has not. */
  const checkWaits = async (p: Page, where: string): Promise<void> => {
    await p.eval(`document.querySelector(".demo-picture").scrollIntoView({ block: "center" })`);
    await sleep(800);
    const now = await demoNow(p);
    check(now.playing === "false" && now.at === 0 && now.button === startWord && now.still === 0 && now.marked.length === 0, `${where}: on the screen the demonstration waits at its first frame, its one button says ${startWord}: ${JSON.stringify(now)}`);
  };
  // A tab in the background is not drawn, so nothing comes onto its screen: each page here is brought to the front first.
  await visitor.send("Page.bringToFront");
  await desktop(visitor);
  await visitor.goto(hangUrl);
  // In place of the five pictures as the page opens, still on its first frame, and it stays there when it is on the screen: only its button plays it.
  check((await visitor.waitFor<string>(`document.querySelector("[data-demo]").dataset.playing`, "the player to show the demonstration", 10_000)) !== undefined, "the player shows the demonstration");
  await checkWaits(visitor, "/hang/<short ID>");
  await visitor.clickButton(startWord);
  await visitor.waitFor(`document.querySelector("[data-demo]").dataset.playing === "true"`, "the demonstration to start", 10_000);
  let demo = await demoNow(visitor);
  check(demo.at < 2_000, `${startWord} plays it from its first frame: ${JSON.stringify(demo)}`);
  check(demo.button === stopWord && demo.still === 0, `/hang/<short ID>: the demonstration plays in place of the pictures, its button says ${stopWord}: ${JSON.stringify(demo)}`);
  check(await visitor.eval<boolean>(`(() => { const d = document.querySelector("[data-demo]"); const r = d.querySelector(".demo-picture").getBoundingClientRect(); return !d.hidden && Math.abs(r.width / r.height - 4 / 5) < 0.01; })()`), "the picture is shown, 4:5");
  // On a desktop the four steps are beside it; the first screen writes the card's account and address.
  check(await visitor.eval<boolean>(`document.querySelector(".steps").getBoundingClientRect().left >= document.querySelector(".demo-picture").getBoundingClientRect().right`), "on a desktop the four steps are to the right of the demonstration");
  check(squash(await visitor.eval<string>(`document.querySelector('[data-box="s0"]').textContent`)).includes(squash("@alice 的個人檔案")) && (await visitor.eval<string>(`document.querySelector('[data-box="s0"] .address').textContent`)).endsWith(`/p/${short}`), "the first screen writes the card's account and its address");
  // The step being shown is marked: at 6 s that is step 2 (the timeline's `step` events), and no other.
  await visitor.eval(`(() => { for (const a of document.getAnimations()) a.currentTime = 6000; })()`);
  await visitor.waitFor(`document.querySelector('[data-step="2"]').classList.contains("now")`, "step 2 to be marked", 5_000);
  demo = await demoNow(visitor);
  check(demo.marked.join() === "2" && demo.playing === "true", `at 6 s step 2 is the one marked, and it still plays: ${JSON.stringify(demo)}`);
  // 停止播放, halfway: straight to the last frame, and the button plays it again.
  await visitor.clickButton(stopWord);
  demo = await demoNow(visitor);
  check(demo.playing === "false" && demo.button === replayWord && demo.at === DEMO_LENGTH && demo.marked.length === 0, `${stopWord} goes to the last frame, the button then says ${replayWord}: ${JSON.stringify(demo)}`);
  const lastFrame = (p: Page): Promise<boolean> =>
    p.eval<boolean>(`(() => {
      const picture = document.querySelector(".demo-picture").getBoundingClientRect();
      const line = document.querySelector('[data-box="linkrow"]');
      const r = line.getBoundingClientRect();
      const tag = line.querySelector(".found-tag");
      return getComputedStyle(line).opacity === "1" && getComputedStyle(tag).opacity === "1" && r.left >= picture.left && r.right <= picture.right && r.top >= picture.top && r.bottom <= picture.bottom;
    })()`);
  check(await lastFrame(visitor), "the last frame: the line of the link on the profile, with its label, inside the picture");
  await shot(visitor, "hang-proof-demo-desktop.png", 1100);
  await desktop(visitor);
  // 再看一次: from the start.
  await visitor.clickButton(replayWord);
  demo = await demoNow(visitor);
  check(demo.playing === "true" && demo.button === stopWord && demo.at < 2_000, `${replayWord} plays it from the start: ${JSON.stringify(demo)}`);
  // Left alone it plays to the end and stops there by itself (the last second of it, here).
  await visitor.eval(`(() => { for (const a of document.getAnimations()) a.currentTime = ${DEMO_LENGTH - 1000}; })()`);
  await visitor.waitFor(`document.querySelector("[data-demo]").dataset.playing === "false"`, "the demonstration to end", 10_000);
  demo = await demoNow(visitor);
  check(demo.button === replayWord && demo.at === DEMO_LENGTH && (await lastFrame(visitor)), `played to the end it stops on the last frame, the button says ${replayWord}: ${JSON.stringify(demo)}`);
  // From the keyboard: the button takes the focus, shows it, and Enter plays.
  await visitor.eval(`document.querySelector("[data-demo-button]").focus()`);
  for (const type of ["keyDown", "keyUp"]) await visitor.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" && { text: "\r" }) });
  check((await visitor.waitFor<string>(`document.querySelector("[data-demo]").dataset.playing === "true" ? "playing" : null`, "Enter to play it", 5_000).catch(() => "")) === "playing", "Enter on the button plays it");
  check(await visitor.eval<boolean>(`(() => { const b = document.querySelector("[data-demo-button]"); return document.activeElement === b && b.matches(":focus-visible") && getComputedStyle(b).outlineStyle !== "none"; })()`), "used from the keyboard, the button shows its focus ring");
  await visitor.clickButton(stopWord);

  // On a phone the demonstration is above the four steps, and scrolling it onto the screen does not start it.
  const phone = await newPage();
  await phone.send("Page.enable");
  await phone.send("Runtime.enable");
  await phone.send("Page.bringToFront");
  await phone.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 420, deviceScaleFactor: 1, mobile: true });
  await phone.goto(hangUrl);
  await phone.waitFor(`document.querySelector("[data-demo]").dataset.playing`, "the player to show the demonstration on the phone", 10_000);
  check(await phone.eval<boolean>(`document.querySelector(".steps").getBoundingClientRect().top >= document.querySelector(".demo-picture").getBoundingClientRect().bottom`), "on a phone the four steps are under the demonstration");
  await phone.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await checkWaits(phone, "/hang/<short ID> on a phone");
  // From the keyboard: the button takes the focus and shows it, Enter plays, and the focus goes on to the button that stops it.
  await phone.eval(`document.querySelector("[data-demo-start]").focus()`);
  check(await phone.eval<boolean>(`(() => { const b = document.querySelector("[data-demo-start]"); return document.activeElement === b && getComputedStyle(b).outlineStyle !== "none"; })()`), `${startWord} shows its focus ring`);
  for (const type of ["keyDown", "keyUp"]) await phone.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" && { text: "\r" }) });
  await phone.waitFor(`document.querySelector("[data-demo]").dataset.playing === "true"`, "Enter to play the demonstration", 10_000);
  demo = await demoNow(phone);
  check(demo.button === stopWord && (await phone.eval<boolean>(`document.activeElement === document.querySelector("[data-demo-button]")`)), `Enter on ${startWord} plays it, and the focus is on ${stopWord}: ${JSON.stringify(demo)}`);
  // Another width while it plays: the same moment, aimed again.
  await phone.eval(`(() => { for (const a of document.getAnimations()) a.currentTime = ${DEMO_LENGTH - 500}; })()`);
  await phone.waitFor(`document.querySelector("[data-demo]").dataset.playing === "false"`, "the demonstration to end on the phone", 10_000);
  await phone.send("Emulation.setDeviceMetricsOverride", { width: 340, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(500);
  check(await lastFrame(phone), "at another width the last frame is aimed again: the line of the link inside the picture");
  await shot(phone, "hang-proof-demo-phone.png", 390);

  // With the system set to reduce motion it plays all the same (#369, the comment of 2026-11-26): the button is how to stop it.
  const calm = await newPage();
  await calm.send("Page.enable");
  await calm.send("Runtime.enable");
  await calm.send("Page.bringToFront");
  await calm.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await desktop(calm);
  await calm.goto(hangUrl);
  await calm.waitFor(`document.querySelector("[data-demo]").dataset.playing`, "the player to show the demonstration", 10_000);
  await calm.clickButton(startWord);
  await calm.waitFor(`document.querySelector("[data-demo]").dataset.playing === "true"`, "the demonstration to start with reduced motion", 10_000);
  check(await calm.eval<boolean>(`matchMedia("(prefers-reduced-motion: reduce)").matches`), "with reduced motion the demonstration plays, with its button");

  // Without the player (blocked): the page as it was, the four pictures and the one of the result, no button of the demonstration.
  const noPlayer = await newPage();
  await noPlayer.send("Page.enable");
  await noPlayer.send("Runtime.enable");
  await noPlayer.send("Page.bringToFront");
  await noPlayer.send("Network.enable");
  await noPlayer.send("Network.setBlockedURLs", { urls: ["*/demo.js"] });
  await desktop(noPlayer);
  await noPlayer.goto(hangUrl);
  await sleep(300);
  check(
    await noPlayer.eval<boolean>(`(() => { const shown = (e) => e.getClientRects().length > 0; return !shown(document.querySelector("[data-demo]")) && !shown(document.querySelector("[data-demo-button]")) && [...document.querySelectorAll("figure.sketch")].filter(shown).length === 5 && document.querySelectorAll("[data-step].now").length === 0; })()`),
    "/hang/<short ID> without the player: the five pictures, no demonstration and no button of it",
  );
  await shot(noPlayer, "hang-proof-still-desktop.png", 1100);
  // The page without a proof, without the player: its four pictures (it has none of the result), as it was.
  await desktop(noPlayer);
  await noPlayer.goto(`${ORIGIN}/hang`);
  await sleep(300);
  check(
    await noPlayer.eval<boolean>(`(() => { const shown = (e) => e.getClientRects().length > 0; return !shown(document.querySelector("[data-demo]")) && !shown(document.querySelector("[data-demo-button]")) && [...document.querySelectorAll("figure.sketch")].filter(shown).length === 4 && !document.querySelector("main").classList.contains("with-demo"); })()`),
    "/hang without the player: the four pictures, no demonstration and no button of it",
  );

  // The page without a proof (/hang) plays the same demonstration, with hang.md's examples.
  const entry = await newPage();
  await entry.send("Page.enable");
  await entry.send("Runtime.enable");
  await entry.send("Page.bringToFront");
  await desktop(entry);
  await entry.goto(`${ORIGIN}/hang`);
  await entry.waitFor(`document.querySelector("[data-demo]").dataset.playing`, "the player to show the demonstration on /hang", 10_000);
  await checkWaits(entry, "/hang");
  await entry.clickButton(startWord);
  await entry.waitFor(`document.querySelector("[data-demo]").dataset.playing === "true"`, "the demonstration to start on /hang", 10_000);
  check(squash(await entry.eval<string>(`document.querySelector('[data-box="s0"]').textContent`)).includes(squash("@alice 的個人檔案")) && (await entry.eval<string>(`document.querySelector('[data-box="s0"] .address').textContent`)).endsWith("/p/7K2Q9FM4XD"), "/hang: the demonstration writes the example account and address");
  check((await entry.eval<string>(`document.querySelector("[data-demo]").dataset.variant`)) === "ios" && (await entry.eval<boolean>(`document.querySelector('[data-box="x3"]').getClientRects().length === 0`)), "/hang on a desktop: the iPhone's way back, ✕ not shown");
  await entry.eval(`(() => { for (const a of document.getAnimations()) a.currentTime = ${DEMO_LENGTH - 1000}; })()`);
  await entry.waitFor(`document.querySelector("[data-demo]").dataset.playing === "false"`, "the demonstration to end on /hang", 10_000);
  demo = await demoNow(entry);
  check(demo.button === replayWord && demo.at === DEMO_LENGTH && demo.still === 0 && (await lastFrame(entry)), `/hang: played to the end it stops on the last frame: ${JSON.stringify(demo)}`);
  await shot(entry, "hang-demo-desktop.png", 1100);

  // A browser that says it is Android shows Android's way back, on both pages: ✕ at the top left is marked and pressed, 完成 is grey.
  // The player chooses in the browser; the page is the one every device gets.
  const android = await newPage();
  await android.send("Page.enable");
  await android.send("Runtime.enable");
  await android.send("Page.bringToFront");
  await android.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36" });
  await android.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  for (const url of [`${ORIGIN}/hang`, hangUrl]) {
    await android.goto(url);
    await android.waitFor(`document.querySelector("[data-demo]").dataset.playing`, "the player to show the demonstration on Android", 10_000);
    check((await android.eval<string>(`document.querySelector("[data-demo]").dataset.variant`)) === "android", `${url} on Android: Android's version`);
    // 16.7 s: the tap that goes back has just started (the timeline's `back`, 16.65 s).
    await android.eval(`(() => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = 16700; } })()`);
    check(
      await android.eval<boolean>(`(() => {
        const picture = document.querySelector(".demo-picture").getBoundingClientRect();
        const x = document.querySelector('[data-box="x3"]');
        const done = document.querySelector('[data-box="done3"]');
        const r = x.getBoundingClientRect();
        const inside = r.left >= picture.left && r.right <= picture.right && r.top >= picture.top && r.bottom <= picture.bottom;
        return inside && getComputedStyle(x.querySelector(".mark")).opacity === "1" && Number(getComputedStyle(x.querySelector(".ring")).opacity) > 0.5 && getComputedStyle(done.querySelector(".mark")).opacity === "0" && getComputedStyle(done).color !== getComputedStyle(x).color;
      })()`),
      `${url} on Android: going back, the camera is on ✕ at the top left, marked and pressed; 完成 is grey and not marked`,
    );
    await android.eval(`(() => { for (const a of document.getAnimations()) a.finish(); })()`);
    check(await lastFrame(android), `${url} on Android: the last frame is the line of the link`);
  }

  // 9. The visitors' counts -------------------------------------------------------
  const counted = await newPage();
  await counted.send("Page.enable");
  await counted.send("Runtime.enable");
  await counted.send("Page.bringToFront");
  await desktop(counted);
  const storedVisitId = `sessionStorage.getItem(${JSON.stringify(VISIT_ID_KEY)})?.split(".")[0] ?? null`;
  /** Opens a page as a link on another site does: with that `Referer`, and waits for its counts' script to have made the visit ID. */
  const openFrom = async (url: string, referrer: string): Promise<void> => {
    const loaded = new Promise<void>((resolve) => {
      const off = browser!.on((m, _p, s) => {
        if (m === "Page.loadEventFired" && s === counted.sessionId) {
          off();
          resolve();
        }
      });
    });
    await counted.send("Page.navigate", { url, referrer });
    await loaded;
  };
  // http: the local site is http, and a browser sends no Referer from https to http.
  const THREADS_LINK = "http://l.threads.com/?u=https%3A%2F%2Fiamreal.tw%2Fp%2Fsecret-in-query&e=AT0secret";
  await openFrom(`${ORIGIN}/p/${short}?utm_campaign=secret-in-query#also-secret`, THREADS_LINK);
  const before = await counted.waitFor<string>(storedVisitId, "the page of the card to make a visit ID", 5_000);
  // 複製連結 on the page of hanging this card's proof, then back; then 更新島民證明 on the page of the card: the card proof page opens.
  await counted.goto(`${ORIGIN}/hang/${short}`);
  await counted.eval(`document.querySelector('[data-count="copy_proof_link"]').click()`);
  await counted.goto(`${ORIGIN}/p/${short}`);
  await counted.click('main a[href="/proof"]');
  const ended = await counted
    .waitFor<boolean>(`location.pathname === "/proof" && document.querySelector('[data-step="before"]') !== null && sessionStorage.getItem(${JSON.stringify(VISIT_ID_KEY)}) === null`, "the card proof page to open and take the visit ID away", 30_000)
    .catch(() => false);
  check(ended === true, "the card proof page opened from 更新島民證明, and the tab's visit ID is gone");
  // Every kind of visitor's page after it: one visit, a new one; nothing of the addresses' queries counted.
  const kinds: [string, string][] = [
    ["/", "home"],
    [`/p/${short}`, "card"],
    ["/threads/@alice", "account"],
    ["/proof-log?q=secret-in-query", "proof_log"],
    ["/faq", "faq"],
    ["/verify", "verify"],
    ["/check", "check"],
    ["/prepare", "prepare"],
    ["/privacy", "privacy"],
    ["/developers", "developers"],
    ["/why", "why"],
    ["/how", "how"],
    ["/hang", "hang"],
  ];
  for (const [path] of kinds) {
    await counted.goto(`${ORIGIN}${path}`);
    await counted.waitFor<string>(storedVisitId, `${path} to make or read the visit ID`, 5_000);
  }
  const after = await counted.eval<string | null>(storedVisitId);
  check(after !== null && after !== before, `a visitor's page after the card proof page has a new visit ID (${before} → ${after})`);
  // Without the script: the page of the card is the same, and nothing is counted of it.
  const noCount = await newPage();
  await noCount.send("Page.enable");
  await noCount.send("Runtime.enable");
  await noCount.send("Network.enable");
  await noCount.send("Network.setBlockedURLs", { urls: ["*/count.js"] });
  await desktop(noCount);
  await noCount.goto(`${ORIGIN}/p/${short}?blocked`);
  const blockedCard = squash(await noCount.text("body"));
  check(blockedCard.includes("@alice") && blockedCard.includes(squash(`iamreal.tw/p/${short}`)) && (await noCount.eval<string | null>(`sessionStorage.getItem(${JSON.stringify(VISIT_ID_KEY)})`)) === null, "/p/<short ID> without /count.js: the page is the same, and no visit ID is made");
  await shot(noCount, "card-without-count-desktop.png", 1100);
  await shot(noCount, "card-without-count-phone.png", 390);

  // The minute the counts are in is over by the Worker's clock: its file is written, and every file is read.
  await sleep(1_000);
  await site.setClockAhead(AHEAD + 120_000);
  await worker.ringCounts();
  const files = (await worker.connectionLog()).filter((o) => o.key.startsWith("count-events/"));
  const all = files.flatMap((f) => (f.entry as { counts: Record<string, string>[] }).counts);
  check(files.every((f) => (f.entry as { dropped: number }).dropped === 0) && all.length > 20, `the counts were kept: ${all.length} in ${files.length} minutes, none dropped`);
  check(
    all.every((c) => JSON.stringify(readCount(c)) === JSON.stringify(c)),
    "every count kept is one the table takes, as it was kept",
  );
  check(all.every((c) => !(c.visit_id !== undefined && c.device_id !== undefined)) && all.some((c) => c.visit_id !== undefined), "the visitors' counts carry no card proof device ID");
  check(!JSON.stringify(all).includes("secret"), "nothing of an address's query or of the Referer's path is in a count");
  check(all.some((c) => c.event === "step" && c.device_id !== undefined), "the card proof step counts carry a device ID");
  // The two pressed after the card proof was done (5.): one each, with the attempt ID of the card proof that was done, and only the members of a card proof's count.
  const doneAttempt = all.find((c) => c.event === "step" && c.step === "done")?.attempt_id;
  const afterDone = all.filter((c) => c.event === "action" && c.action?.startsWith("done_") === true);
  const members = ["client", "event", "action", "device_id", "attempt_id", "browser", "os", "browser_version", "os_version", "reader"];
  check(
    JSON.stringify(afterDone.map((c) => c.action).sort()) === JSON.stringify(["done_copy_link", "done_share_threads"]) &&
      afterDone.every((c) => c.attempt_id === doneAttempt && c.client === "web" && Object.keys(c).every((k) => members.includes(k))),
    `分享到 Threads on step 6 and 複製連結 on step 7: one count each, with the attempt ID of the card proof that was done, and no member but a card proof's: ${JSON.stringify(afterDone)}`,
  );
  const ofVisit = (id: string | null): Record<string, string>[] => all.filter((c) => c.visit_id === id);
  const first = ofVisit(before);
  check(
    first.some((c) => c.event === "page" && c.page === "card" && c.short_id === short && c.source === "l.threads.com"),
    `the page of the card opened from Threads: its short ID, and l.threads.com as its source ${JSON.stringify(first.filter((c) => c.event === "page"))}`,
  );
  check(first.some((c) => c.event === "page" && c.page === "hang" && c.short_id === undefined && c.source === undefined), "/hang/<short ID> is the page hang, without the short ID, and no source when opened from this site");
  check(first.some((c) => c.event === "action" && c.action === "copy_proof_link" && c.short_id === undefined), "複製連結 on /hang/<short ID>: copy_proof_link");
  check(first.some((c) => c.event === "action" && c.action === "start_card_proof" && c.short_id === short), "更新島民證明 on the page of the card: start_card_proof, with the card's short ID");
  const second = ofVisit(after).filter((c) => c.event === "page");
  check(JSON.stringify(second.map((c) => c.page)) === JSON.stringify(kinds.map(([, kind]) => kind)), `after the card proof page, one count for each page opened, of its kind: ${second.map((c) => c.page).join(", ")}`);
  check(second.every((c) => (c.page === "card") === (c.short_id === short)), "the page of the card has its short ID, and no other page has one");
  check(second.filter((c) => c.source !== undefined).every((c) => c.source === new URL(ORIGIN).hostname), `a page opened from the card proof page has this site as its source, and none has another (${JSON.stringify(second.map((c) => c.source ?? null))})`);

  // 10. The feedback page (design/copy/feedback.md; ADR-0041) ----------------------------------------
  const form = await newPage();
  await form.send("Page.enable");
  await form.send("Runtime.enable");
  await form.send("Network.enable");
  const requestUrls: string[] = [];
  /** Every request of the form's tab, whole: its address, its headers, its body. Not CDP's `urlFragment`, the part after the #, which is not sent. */
  const wholeRequests: string[] = [];
  const offRequests = browser.on((m, params, s) => {
    if (m === "Network.requestWillBeSent" && s === form.sessionId) {
      const { urlFragment: _, ...request } = (params as { request: { url: string; urlFragment?: string } }).request;
      requestUrls.push(request.url);
      wholeRequests.push(JSON.stringify(request));
    }
  });
  await desktop(form);
  await worker.emptyConnectionLog();
  await form.goto(`${ORIGIN}/feedback`);
  await form.waitFor<boolean>(`!document.querySelector('#feedback button[type="submit"]').hidden`, "the form's script to show its button", 5_000);
  const userAgent = await form.eval<string>("navigator.userAgent");
  const { browser: browserCode, os } = familiesOf(userAgent);
  const versions = versionsOf(userAgent);
  // What is sent of the device is not listed on the form: the privacy page says it (#634).
  const formText = await form.text("#feedback");
  check(!formText.includes("送出時會一起帶上") && !formText.includes("作業系統"), `/feedback does not list what it will send of the device: ${formText}`);
  check(await form.eval<boolean>(`document.querySelector('#feedback button[type="submit"]').disabled`), "/feedback: 送出 is disabled while there is no text");
  // Over 4,000 characters: the sentence, and 送出 disabled; back within them, both gone.
  const tooLong = feedbackCopy("送出之後")[0]!;
  await form.eval(`(() => { const t = document.getElementById("feedback-message"); t.value = "字".repeat(4001); t.dispatchEvent(new Event("input")); })()`);
  check((await form.text("[data-error]")) === tooLong && (await form.eval<boolean>(`document.querySelector('#feedback button[type="submit"]').disabled`)), `/feedback over 4,000 characters: ${tooLong}, and 送出 disabled`);
  check((await form.text(".count")).replace(/\s/g, "") === "4001/4,000", "/feedback counts the characters");
  await form.eval(`(() => { const t = document.getElementById("feedback-message"); t.value = ""; t.dispatchEvent(new Event("input")); })()`);
  await form.type("#feedback-message", "第 3 步一直轉圈。");
  await form.type("#feedback-email", "alice@example.com");
  check((await form.text("[data-error]")) === "" && !(await form.eval<boolean>(`document.querySelector('#feedback button[type="submit"]').disabled`)), "/feedback within 4,000 characters: no sentence, 送出 enabled");
  await form.click('#feedback button[type="submit"]');
  const received = await form.waitFor<boolean>(`!document.querySelector("[data-done]").hidden && document.getElementById("feedback").hidden`, "the form to say it was received", 10_000).catch(() => false);
  check(received === true && (await form.text("[data-done]")) === feedbackBlock("送出之後", 1)[0], "/feedback sent: the form gives way to 收到了");
  const kept = (await worker.connectionLog()).filter((o) => o.key.startsWith("feedback/"));
  const want = { message: "第 3 步一直轉圈。", email: "alice@example.com", device: { client: "web", browser: browserCode, os, ...versions } };
  check(kept.length === 1 && JSON.stringify({ message: kept[0]!.entry.message, email: kept[0]!.entry.email, device: kept[0]!.entry.device }) === JSON.stringify(want), `the feedback kept is what was written and the device's fields: ${JSON.stringify(kept.map((o) => o.entry))}`);
  // With screenshots (ADR-0041, "回饋收什麼"): made anew in the browser, and kept as they were made.
  const screenshotSentences = feedbackCopy("附上截圖時");
  await form.send("DOM.enable");
  /** Chooses `paths` in the form's file box, as the window to choose files does. */
  const choose = async (paths: string[]): Promise<void> => {
    const box = await form.send("Runtime.evaluate", { expression: `document.getElementById("feedback-screenshots")` });
    await form.send("DOM.setFileInputFiles", { files: paths, objectId: box.result.objectId });
  };
  /** A picture drawn in the browser, `width` by `height`, saved as `type`: a photo's gradient, or, flat, what a screen looks like (flat colours and words), which a PNG keeps small. */
  const drawn = async (width: number, height: number, type: string, flat = false): Promise<Uint8Array> =>
    Buffer.from(
      (
        await form.eval<string>(`(() => {
          const c = document.createElement("canvas");
          c.width = ${width}; c.height = ${height};
          const g = c.getContext("2d");
          if (${flat}) {
            g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
            g.fillStyle = "#bf2150"; g.fillRect(0, 0, c.width, 240);
            g.fillStyle = "#141414"; g.font = "64px sans-serif";
            for (let y = 400; y < c.height; y += 160) g.fillText("@alice 7K2Q9FM4XD", 80, y);
          } else {
            const fill = g.createLinearGradient(0, 0, c.width, c.height);
            fill.addColorStop(0, "#bf2150"); fill.addColorStop(1, "#141414");
            g.fillStyle = fill; g.fillRect(0, 0, c.width, c.height);
            g.fillStyle = "#fff"; g.font = "120px sans-serif"; g.fillText("@alice 7K2Q9FM4XD", 100, 300);
          }
          return c.toDataURL(${JSON.stringify(type)}, 0.95);
        })()`)
      ).split(",")[1]!,
      "base64",
    );
  // Turned a quarter clockwise (EXIF orientation 6): it is to be seen 2,000 pixels wide and 3,000 high.
  const photo = withExifPlace(await drawn(3000, 2000, "image/jpeg"), 25.0478, 121.5319, 6);
  const photoPath = join(out, "photo-with-place.jpg");
  writeFileSync(photoPath, photo);
  const screen = await drawn(1170, 2532, "image/png", true);
  const screenPath = join(out, "screen.png");
  writeFileSync(screenPath, screen);
  const notImagePath = join(out, "not-an-image.png");
  writeFileSync(notImagePath, "<!doctype html><title>not an image</title>");
  check(holds(photo, "Exif") && holds(photo, EXIF_CAMERA) && jpegMarkers(photo).includes(0xe1) && jpegSize(photo).width === 3000, "the photo chosen has a place and a camera in its EXIF, and is 3,000 pixels wide");
  await form.goto(`${ORIGIN}/feedback`);
  await form.waitFor<boolean>(`!document.querySelector('#feedback button[type="submit"]').hidden`, "the form's script to show its button", 5_000);
  /** The thumbnails shown (選好的截圖), by the names a screen reader reads of each and of its 移除. */
  const listed = (): Promise<string[]> => form.eval<string[]>(`[...document.querySelectorAll("[data-screenshots] li [role=img]")].map((i) => i.getAttribute("aria-label"))`);
  const removes = (): Promise<string[]> => form.eval<string[]>(`[...document.querySelectorAll("[data-screenshots] li .remove")].map((b) => b.textContent + "|" + b.getAttribute("aria-label"))`);
  const [making] = feedbackBlock("選好的截圖", 0);
  const [thumbnailName, removeName] = feedbackBlock("選好的截圖", 1) as [string, string];
  const named = (name: string, n: number): string[] => Array.from({ length: n }, (_, i) => name.replace("{number}", String(i + 1)));
  // A text, so that 送出 is held back by the screenshots being made and nothing else.
  await form.type("#feedback-message", "第 3 步的畫面，附兩張截圖。");
  // Each change of the row, as it is: the cells with no thumbnail yet, and whether 送出 is disabled then.
  await form.eval(`(() => {
    window.rowSeen = [];
    const row = document.querySelector("[data-screenshots]");
    new MutationObserver(() => window.rowSeen.push({ making: [...row.children].filter((c) => c.querySelector("canvas") === null).map((c) => c.textContent), disabled: document.querySelector('#feedback button[type="submit"]').disabled })).observe(row, { childList: true, subtree: true });
  })()`);
  await choose([photoPath, screenPath, screenPath]);
  await form.waitFor<boolean>(`document.querySelectorAll("[data-screenshots] li canvas").length === 3`, "three thumbnails to be shown", 20_000);
  check(JSON.stringify(await listed()) === JSON.stringify(named(thumbnailName, 3)) && JSON.stringify(await removes()) === JSON.stringify(named(removeName, 3).map((n) => `移除|${n}`)) && (await form.eval<boolean>(`document.getElementById("feedback-pick").disabled`)), `three chosen are three thumbnails, named 截圖 1 to 3, each with its 移除 (移除截圖 1 to 3), and 選擇截圖 is disabled: ${JSON.stringify([await listed(), await removes()])}`);
  check(!(await form.text("#feedback")).includes("photo-with-place.jpg") && !(await form.text("#feedback")).includes("screen.png"), "no file's name is shown");
  const rowSeen = await form.eval<{ making: string[]; disabled: boolean }[]>("window.rowSeen");
  check(rowSeen.some((r) => r.making.length > 0 && r.making.every((t) => t === making)) && rowSeen.every((r) => r.making.length === 0 || r.disabled), `while one is being made its cell says ${making}, and 送出 is disabled: ${JSON.stringify(rowSeen)}`);
  const cells = await form.eval<{ width: number; height: number; top: number; enlarges: boolean }[]>(`[...document.querySelectorAll("[data-screenshots] li canvas")].map((i) => { const r = i.getBoundingClientRect(); return { width: Math.round(r.width), height: Math.round(r.height), top: Math.round(r.top), enlarges: i.closest("a, button") !== null || i.tabIndex >= 0 }; })`);
  check(cells.every((c) => c.width > 0 && c.width === c.height && c.width === cells[0]!.width && c.top === cells[0]!.top && !c.enlarges), `the thumbnails are squares of one size, in one row, and none is a link or a button: ${JSON.stringify(cells)}`);
  await choose([screenPath]);
  const fourth = await form.waitFor<string>(`document.querySelector("[data-error]").hidden ? "" : document.querySelector("[data-error]").innerText`, "the form to say why a fourth is not taken", 10_000).catch(() => "");
  check(fourth === screenshotSentences[0] && (await listed()).length === 3, `a fourth: ${fourth}, and it is not listed`);
  await form.eval(`document.querySelectorAll("[data-screenshots] li .remove")[1].click()`);
  check(JSON.stringify(await listed()) === JSON.stringify(named(thumbnailName, 2)) && JSON.stringify(await removes()) === JSON.stringify(named(removeName, 2).map((n) => `移除|${n}`)) && !(await form.eval<boolean>(`document.getElementById("feedback-pick").disabled`)) && (await form.text("[data-error]")) === "", `移除 takes the second away: two are left, numbered 1 and 2 again, 選擇截圖 is enabled again, and the sentence is gone: ${JSON.stringify([await listed(), await removes()])}`);
  // With the focus on the first 移除 (from the keyboard), a file that is not an image: its cell comes and goes, and the focus stays where it was.
  await form.eval(`document.querySelector("[data-screenshots] li .remove").focus()`);
  await choose([notImagePath]);
  const notImage = await form.waitFor<string>(`document.querySelector("[data-error]").hidden ? "" : document.querySelector("[data-error]").innerText`, "the form to say why a file that is not an image is not taken", 10_000).catch(() => "");
  check(notImage === screenshotSentences[1] && (await listed()).length === 2, `an HTML file named .png: ${notImage}, and it is not listed`);
  const focused = await form.eval<string | null>(`document.activeElement.getAttribute("aria-label")`);
  check(focused === named(removeName, 1)[0], `the focus stays on 移除截圖 1 while another cell is made and taken out: ${focused}`);
  await shot(form, "feedback-screenshots-desktop.png", 1100);
  await shot(form, "feedback-screenshots-phone.png", 390);
  await form.click('#feedback button[type="submit"]');
  const sentWithShots = await form.waitFor<boolean>(`!document.querySelector("[data-done]").hidden`, "the form with screenshots to say it was received", 20_000).catch(() => false);
  check(sentWithShots === true, "/feedback with screenshots sent: 收到了");
  const keptAll = await worker.connectionLog();
  const withShots = keptAll.find((o) => o.key.endsWith(".json") && o.entry.message === "第 3 步的畫面，附兩張截圖。");
  const name = withShots?.key.slice(withShots.key.lastIndexOf("/") + 1, -".json".length) ?? "-";
  const shotsKept = keptAll.filter((o) => o.key.includes(`/${name}/screenshot-`));
  check(withShots !== undefined && JSON.stringify(Object.keys(withShots.entry)) === JSON.stringify(["received", "message", "email", "device"]), "the feedback with screenshots is kept as one without them is");
  check(JSON.stringify(shotsKept.map((o) => [o.key.slice(o.key.lastIndexOf("/") + 1), o.contentType])) === JSON.stringify([["screenshot-1.jpg", "image/jpeg"], ["screenshot-2.png", "image/png"]]), `two screenshots kept under the feedback's name, in the order chosen, of the type each was: ${JSON.stringify(shotsKept.map((o) => o.key))}`);
  const keptPhoto = shotsKept.find((o) => o.contentType === "image/jpeg");
  if (keptPhoto !== undefined) {
    const photoSize = jpegSize(keptPhoto.bytes);
    check(!jpegMarkers(keptPhoto.bytes).includes(0xe1) && !holds(keptPhoto.bytes, "Exif") && !holds(keptPhoto.bytes, EXIF_CAMERA), `the photo kept has no EXIF, neither the place nor the camera (its segments: ${jpegMarkers(keptPhoto.bytes).map((m) => m.toString(16)).join(" ")})`);
    check(photoSize.width === 1333 && photoSize.height === 2000 && keptPhoto.bytes.length <= 1_048_576, `the photo kept is turned as its EXIF says, 2,000 pixels on its long side, and 1 MiB at most: ${photoSize.width}×${photoSize.height}, ${keptPhoto.bytes.length} bytes`);
  }
  // Each thumbnail, pixel for pixel, is the whole of the picture kept (選好的截圖), not of the file chosen: the photo's,
  // turned as it is sent, fitted in its square, its long side the square's; on the two other sides is the cell's own
  // background, nothing drawn.
  const sent = shotsKept.map((o) => ({ type: o.contentType, base64: Buffer.from(o.bytes).toString("base64") }));
  const asSent = await form.eval<{ same: boolean; wide: boolean; ends: number[]; middle: number }[]>(`(async () => {
    const shown = [...document.querySelectorAll("[data-screenshots] li canvas")];
    return Promise.all(${JSON.stringify(sent)}.map(async ({ type, base64 }, i) => {
      const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type }));
      const c = document.createElement("canvas");
      const side = (c.width = c.height = shown[i].width);
      const scale = side / Math.max(picture.width, picture.height);
      const [w, h] = [picture.width * scale, picture.height * scale];
      c.getContext("2d").drawImage(picture, (side - w) / 2, (side - h) / 2, w, h);
      const want = c.getContext("2d").getImageData(0, 0, side, side).data;
      const got = shown[i].getContext("2d").getImageData(0, 0, side, side).data;
      const alpha = (x, y) => got[(y * side + x) * 4 + 3];
      const wide = picture.width > picture.height;
      const half = Math.floor(side / 2);
      return {
        same: shown.length === ${sent.length} && want.length === got.length && want.every((v, j) => v === got[j]),
        wide,
        ends: wide ? [alpha(half, 0), alpha(half, side - 1)] : [alpha(0, half), alpha(side - 1, half)],
        middle: alpha(half, half),
      };
    }));
  })()`);
  check(asSent.length === 2 && asSent.every((t) => t.same), `each thumbnail is the picture sent, in its order: ${JSON.stringify(asSent.map((t) => t.same))}`);
  const photoShown = asSent.find((t) => !t.wide);
  check(photoShown !== undefined && photoShown.ends.every((a) => a === 0) && photoShown.middle === 255, `the photo, taller than wide, is shown whole: nothing drawn left and right of it, the cell's background there: ${JSON.stringify(photoShown)}`);
  const keptScreen = shotsKept.find((o) => o.contentType === "image/png");
  if (keptScreen !== undefined) {
    const screenSize = pngSize(keptScreen.bytes);
    check(Math.max(screenSize.width, screenSize.height) === 2000 && keptScreen.bytes.length <= 1_048_576, `the screen kept is 2,000 pixels on its long side, and 1 MiB at most: ${screenSize.width}×${screenSize.height}, ${keptScreen.bytes.length} bytes`);
  }
  // The day is full: the form says so, and stays.
  await worker.setSettings({ FEEDBACK_PER_DAY: "1" });
  await form.goto(`${ORIGIN}/feedback`);
  await form.waitFor<boolean>(`!document.querySelector('#feedback button[type="submit"]').hidden`, "the form's script to show its button", 5_000);
  await form.type("#feedback-message", "今天的第二份");
  await form.click('#feedback button[type="submit"]');
  const fullToday = feedbackCopy("送出之後").find((sentence) => sentence.startsWith("現在收不下"))!;
  const full = await form.waitFor<string>(`document.querySelector("[data-error]").hidden ? "" : document.querySelector("[data-error]").innerText`, "the form to say why it was not sent", 10_000).catch(() => "");
  check(full === fullToday && !(await form.eval<boolean>(`document.getElementById("feedback").hidden`)), `/feedback on a full day: ${fullToday}, and the form stays`);
  await shot(form, "feedback-desktop.png", 1100);
  await shot(form, "feedback-phone.png", 390);
  await desktop(form);
  await worker.setSettings({});
  // From a card proof that stopped (feedback.md, 從過卡出錯的畫面打開時): the request ID after the # is the box's
  // first line, with the sentence that says what it is for. No request holds it, but the one that sends a text that
  // still has it; a feedback sent with that line deleted is kept without it.
  const requestId = "3f9c2a7e5b1d4c80";
  const [requestLine] = feedbackBlock("從過卡出錯的畫面打開時", 0);
  const [requestNote] = feedbackBlock("從過卡出錯的畫面打開時", 1);
  const openWith = async (hash: string): Promise<void> => {
    await form.goto("about:blank");
    await form.goto(`${ORIGIN}/feedback#${hash}`);
    await form.waitFor<boolean>(`!document.querySelector('#feedback button[type="submit"]').hidden`, "the form's script to show its button", 5_000);
  };
  const box = () => form.eval<string>(`document.getElementById("feedback-message").value`);
  const note = () => form.eval<string | null>(`(() => { const n = document.querySelector("[data-request-note]"); return n.hidden ? null : n.innerText; })()`);
  /** The feedback the Worker's bucket holds. */
  const keptFeedback = async () => (await worker.connectionLog()).filter((o) => o.key.startsWith("feedback/"));
  /** Opens the page with the request ID, on an empty bucket and with no request seen yet. */
  const freshOpen = async (): Promise<void> => {
    await worker.emptyConnectionLog();
    wholeRequests.length = 0;
    await openWith(requestId);
  };
  const send = async (): Promise<void> => {
    await form.click('#feedback button[type="submit"]');
    await form.waitFor<boolean>(`!document.querySelector("[data-done]").hidden`, "the form to say it was received", 10_000);
  };
  await openWith("not-a-request-id");
  check((await box()) === "" && (await note()) === null, "/feedback#<not a request ID>: the box is empty, and no sentence of the request ID");
  await freshOpen();
  check((await box()) === `${requestLine}\n\n` && (await note()) === requestNote, `/feedback#<request ID>: the box's first line is ${requestLine}, with the sentence ${requestNote}: ${JSON.stringify([await box(), await note()])}`);
  check(await form.eval<boolean>(`document.getElementById("feedback-message").getAttribute("aria-describedby").split(" ").includes("feedback-request-note")`), "the sentence describes the box");
  check(!(await form.eval<boolean>(`document.querySelector('#feedback button[type="submit"]').disabled`)), "/feedback#<request ID>: 送出 enabled, as the box has a text");
  check(wholeRequests.length > 0 && wholeRequests.every((r) => !r.includes(requestId)), `/feedback#<request ID>: no request the page made holds the ID ${JSON.stringify(wholeRequests.filter((r) => r.includes(requestId)))}`);
  // The cardholder deletes the line, and writes.
  await form.eval(`(() => { const t = document.getElementById("feedback-message"); t.value = ""; t.dispatchEvent(new Event("input")); })()`);
  await form.type("#feedback-message", "第 5 步停住了。");
  await send();
  const withoutId = await keptFeedback();
  check(withoutId.length === 1 && withoutId[0]!.entry.message === "第 5 步停住了。" && !JSON.stringify(withoutId[0]!.entry).includes(requestId), `the request ID deleted from the text: the feedback kept has it nowhere ${JSON.stringify(withoutId.map((o) => o.entry))}`);
  check(wholeRequests.every((r) => !r.includes(requestId)), `the request ID deleted from the text: no request holds it ${JSON.stringify(wholeRequests.filter((r) => r.includes(requestId)))}`);
  // Left in the text: it goes with the text, and in no other field.
  await freshOpen();
  await form.type("#feedback-message", "第 5 步停住了。");
  await send();
  const withId = await keptFeedback();
  const holding = wholeRequests.filter((r) => r.includes(requestId)).map((r) => JSON.parse(r) as { url: string; postData?: string });
  check(withId.length === 1 && withId[0]!.entry.message === `${requestLine}\n\n第 5 步停住了。`, `the request ID left in the text: the feedback kept has it as the text's first line ${JSON.stringify(withId.map((o) => o.entry))}`);
  check(holding.length === 1 && holding[0]!.url === `${ORIGIN}/api/v1/feedback` && Object.entries(JSON.parse(holding[0]!.postData ?? "{}") as Record<string, string>).every(([k, v]) => k === "message" || !v.includes(requestId)), `the request ID left in the text: only the feedback's text holds it ${JSON.stringify(holding)}`);
  await openWith(requestId);
  offRequests();
  check(requestUrls.length > 0 && requestUrls.every((u) => u.startsWith(`${ORIGIN}/`) || u === "about:blank"), `/feedback asks for nothing of another site: ${JSON.stringify([...new Set(requestUrls.map((u) => new URL(u).origin))])}`);
  await shot(form, "feedback-request-id-desktop.png", 1100);
  await shot(form, "feedback-request-id-phone.png", 390);

  const violations = browser.logs.filter((l) => /Content Security Policy/i.test(l.text) && !/threads\.com/.test(l.text));
  check(violations.length === 0, `no Content-Security-Policy violation on the card proof page or the visitors' pages ${JSON.stringify(violations.map((l) => l.text))}`);
} catch (e) {
  check(false, e instanceof Error ? (e.stack ?? e.message) : String(e));
} finally {
  await browser?.close().catch(() => undefined);
  await component.stop().catch(() => undefined);
  await Promise.all([site.close(), container.close()]);
}

console.log(failures === 0 ? "\nall passed" : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
