// The button 更多 of /proof-log pressed in headless Chrome, against the Worker
// (worker/) in the local workerd (#1027; design/copy/proof-log-page.md,
// 更多), with a proof log of 120 made-up card proofs, at a phone's width and
// with a pressed mouse:
//
// 1. The next 50 are listed below the ones there: the page does not move, the
//    first new row has the focus, the count is there for a screen reader, and
//    the page is not counted as opened again. A record written after the page
//    was opened is neither listed nor moves the ones listed: none twice, none
//    missing. After the last ones the button is gone.
// 2. While they are asked for the button says so, and pressed again asks for
//    nothing more; when that fails, the page says so, and the button lists
//    them when it is pressed again. So with an answer that is not 200.
// 3. A row opened, and back: the rows listed and the place are still there
//    (the browser kept the page: its back-forward cache).
// 4. Without the script (blocked): 更多 goes to the list of the next page, not
//    to its top, and 回到最新的 there goes back to the latest.
// 5. In a window too short for the button and a row, the page does not move
//    either; and the second of two presses in a row, which comes when a new
//    row is where the button was, opens nothing.
// 6. The lookup box (#1676), without the script, on a desktop and a phone:
//    Tab reaches the box, whose one frame around @ and the box turns ink with
//    a soft grey glow; a forced-colors mode draws an outline in its place;
//    the button 查 keeps the 3px ink frame. A name that is not one keeps what
//    was typed, marks the box and says why under it; typed again, a name
//    goes to its page, and an account with no card says so.
// 7. The bar's menu, the same on every page, open over a card: on a phone the
//    page of a card, on a desktop too narrow for the links the home page.
//    Nothing of the page shows beside it, from one side of the window to the
//    other. The card's shadow did (#2119). Here for the Worker and the card.
//
//   node --experimental-strip-types test/worker-proof-log.ts   (part of pnpm test:worker)
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { startWorker } from "../../worker/test/harness.ts";
import { block, copyLines } from "../../worker/test/copy.ts";
import { mustSubmit, pagesWorld, r } from "../../worker/test/pages.ts";
import { newCard, publishCrl, sub, tw } from "../../worker/test/records.ts";
import { Browser, type Page, sleep } from "./e2e/cdp.ts";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(web, "test-output", "worker-proof-log");
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "screens"), { recursive: true });

let failures = 0;
function check(ok: boolean, what: string, detail = ""): void {
  console.log(`${ok ? "ok    " : "FAIL  "} ${what}${ok || detail === "" ? "" : `: ${detail}`}`);
  if (!ok) failures++;
}

const [WAITING, FAILED, ADDED, LATEST] = [0, 1, 2, 3].map((n) => block("proof-log-page.md", "更多", n).join("\n")) as [string, string, string, string];
const MORE = ".log .more a";
const RECORDS = 120;
const TODAY = "2026-11-18";

/** What the page shows of the list. */
interface Seen {
  readonly hrefs: string[];
  readonly y: number;
  /** The place of the last row but the new ones on the screen. */
  readonly more: string | null;
  readonly focused: string | null;
  readonly said: string;
  /** Whether what was said is seen, not only read by a screen reader. */
  readonly saidSeen: boolean;
}
const seen = (page: Page): Promise<Seen> =>
  page.eval<Seen>(`(() => {
    const said = document.querySelector(".log .said");
    const at = document.activeElement;
    return {
      hrefs: [...document.querySelectorAll(".log .rows a")].map((a) => a.getAttribute("href")),
      y: scrollY,
      more: document.querySelector(${JSON.stringify(MORE)})?.textContent ?? null,
      focused: at && at.matches(".log .rows a") ? at.getAttribute("href") : null,
      said: said?.textContent ?? "",
      saidSeen: (said?.getBoundingClientRect().width ?? 0) > 1,
    };
  })()`);

const worker = await startWorker();
let browser: Browser | undefined;
try {
  await worker.setVerifier("stand-in");
  const cards = Array.from({ length: RECORDS + 1 }, () => newCard());
  const day = (i: number): string => new Date(Date.UTC(2026, 9, 1 + Math.floor(i / 5))).toISOString().slice(0, 10);
  await pagesWorld(worker, TODAY, cards.slice(0, RECORDS).map((card, i) => r(day(i), card, `threads:a${i}`)));
  /** The rows of the whole list, the latest first. */
  const all = cards.slice(0, RECORDS).map((card) => `/p/${shortId(card)}`).reverse();

  browser = await Browser.launch({ dir: out, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"] });
  const b = browser;
  const page = await b.newPage();
  const width = (w: number): Promise<unknown> => page.send("Emulation.setDeviceMetricsOverride", { width: w, height: 844, deviceScaleFactor: 1, mobile: false });
  const at = (path: string): string => new URL(path, worker.url).href;
  const asked = (): string[] => b.requests.filter((q) => q.url.includes("/proof-log?after=")).map((q) => new URL(q.url).search);
  const opened = (): number => b.requests.filter((q) => q.method === "POST" && q.url.endsWith("/api/v1/counts")).length;
  const shot = async (name: string): Promise<void> => {
    const { data } = await page.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(out, "screens", `${name}.png`), Buffer.from(data as string, "base64"));
  };
  const listed = (n: number): Promise<boolean> => page.waitFor(`document.querySelectorAll(".log .rows a").length === ${n}`, `${n} rows`, 20_000);
  /** Puts the button in the middle of the window, as a visitor who read down to it has, and says where the page is. */
  const toMore = (): Promise<number> => page.eval<number>(`document.querySelector(${JSON.stringify(MORE)}).scrollIntoView({ block: "center" }), scrollY`);

  // 1. Listed below, the place kept ----------------------------------------------------------------------------------
  await width(390);
  await page.goto(at("/proof-log"));
  await page.waitFor(`document.readyState === "complete"`, "the page");
  // A fixed coordinate reproduces negative zero independently of the layout.
  for (const [expression, expected] of [
    ["Math.round(-0.140625)", -0],
    ["NaN", NaN],
    ["Infinity", Infinity],
    ["-Infinity", -Infinity],
    ["-9007199254740993n", -9007199254740993n],
  ] as const) {
    const value = await page.eval(expression);
    check(Object.is(value, expected), `Page.eval preserves ${expression}`, `received ${String(value)}`);
  }
  check((await seen(page)).hrefs.join() === all.slice(0, 50).join(), "the page opens with the latest 50");
  // A record written now: the list goes on from the last one listed all the same.
  const root = await publishCrl(worker, { issuer: "G3", number: parseDay(TODAY)!, thisUpdate: tw(TODAY, "05:00:00"), serials: [11, 12] });
  await mustSubmit(worker, await sub(worker, cards[RECORDS]!, root, "threads:late"), "threads first");
  const counted = opened();
  let y = await toMore();
  await page.click(MORE);
  await listed(100);
  let now = await seen(page);
  check(now.hrefs.join() === all.slice(0, 100).join(), "更多: the next 50 below the first 50, none twice, none missing, with a record written meanwhile");
  check(Math.abs(now.y - y) <= 1, "更多: the page does not move", `${y} to ${now.y}`);
  check(now.focused === all[50], "更多: the focus is on the first new row", String(now.focused));
  check(now.said === ADDED && !now.saidSeen, "更多: how many were added is said to a screen reader and not seen", now.said);
  check(now.more === "更多", "更多: the button is still there, with its words");
  await shot("added-phone");
  y = await toMore();
  await page.click(MORE);
  await listed(RECORDS);
  now = await seen(page);
  check(now.hrefs.join() === all.join(), "the last 20 below them: every record once");
  check(now.more === null && now.said === ADDED.replace("50", "20"), "after the last one the button is gone, and 20 were added", now.said);
  check(now.focused === all[100] && Math.abs(now.y - y) <= 1, "the focus on the first of them, and the page where it was");
  check(asked().length === 2, "each time one request, for what 更多 links to", asked().join());
  await sleep(700); // Long enough for a row to open when it is pressed (below), too.
  check(counted === 1 && opened() === counted, "the page was counted as opened once", `${opened()} counts`);

  // 3. A row opened, and back ----------------------------------------------------------------------------------------
  await page.eval(`addEventListener("pageshow", (e) => { window.kept = e.persisted; })`);
  const row = `.log .rows li:nth-child(110) a`;
  y = await page.eval<number>(`document.querySelector(${JSON.stringify(row)}).scrollIntoView({ block: "center" }), scrollY`);
  await page.click(row);
  await page.waitFor(`location.pathname === ${JSON.stringify(all[109])} && document.readyState === "complete"`, "the page of a card");
  await page.eval(`history.back()`).catch(() => undefined);
  await page.waitFor(`location.pathname === "/proof-log" && document.readyState === "complete"`, "back");
  await sleep(300);
  now = await seen(page);
  check((await page.eval<boolean>(`window.kept === true`)) && now.hrefs.length === RECORDS && Math.abs(now.y - y) <= 1, "a row opened, and back: the rows listed and the place are still there", `${now.hrefs.length} rows, ${y} to ${now.y}, kept: ${await page.eval(`String(window.kept)`)}`);

  // 5. A short window, and two presses in a row ----------------------------------------------------------------------
  await page.send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 1, mobile: false });
  await page.goto(at("/proof-log"));
  // The button at the top of the window, no row to be seen: what a browser keeps in its place by itself is then below the new rows.
  const spot = await page.eval<{ x: number; y: number; scroll: number }>(`(() => {
    const more = document.querySelector(${JSON.stringify(MORE)});
    more.scrollIntoView({ block: "start" });
    const r = more.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, scroll: scrollY };
  })()`);
  const press = async (): Promise<void> => {
    for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x: spot.x, y: spot.y, button: "left", clickCount: 1 });
  };
  await press();
  await listed(100);
  const under = await page.eval<boolean>(`document.elementFromPoint(${spot.x}, ${spot.y})?.closest(".log .rows a") !== null`);
  await press();
  await sleep(700);
  check(under && (await page.eval<string>(`location.pathname`)) === "/proof-log", "pressed twice in a row: the second press, now on a new row, opens nothing", `on a row: ${under}`);
  now = await seen(page);
  check(Math.abs(now.y - spot.scroll) <= 1 && now.focused === now.hrefs[50], "a short window with no row to be seen: the page does not move either", `${spot.scroll} to ${now.y}`);

  // 2. Waiting, and failing ------------------------------------------------------------------------------------------
  await width(1280);
  await page.goto(at("/proof-log"));
  const first = (await seen(page)).hrefs;
  let held: string | null = null;
  const off = b.on((m, p, s) => {
    if (m === "Fetch.requestPaused" && s === page.sessionId) held = p.requestId as string;
  });
  const hold = async (): Promise<string> => {
    for (let i = 0; held === null; i++) {
      if (i > 200) throw new Error("更多 asked for nothing");
      await sleep(50);
    }
    const id = held;
    held = null;
    return id;
  };
  await page.send("Fetch.enable", { patterns: [{ urlPattern: "*/proof-log?after=*" }] });
  await toMore();
  const before = asked().length;
  await page.click(MORE);
  let id = await hold();
  now = await seen(page);
  check(now.more === WAITING && (await page.eval<boolean>(`document.querySelector(${JSON.stringify(MORE)}).getAttribute("aria-disabled") === "true"`)), "while they are asked for the button says so", String(now.more));
  await shot("waiting-desktop");
  await page.click(MORE);
  await sleep(300);
  check(held === null && (await seen(page)).hrefs.length === 50 && new URL(await page.eval<string>(`location.href`)).search === "", "pressed again meanwhile: nothing more is asked for, and the page stays");
  await page.send("Fetch.failRequest", { requestId: id, errorReason: "InternetDisconnected" });
  await page.waitFor(`document.querySelector(".log .said.failed") !== null`, "the failure", 10_000);
  now = await seen(page);
  check(now.said === FAILED && now.saidSeen && now.more === "更多" && now.hrefs.join() === first.join(), "not connected: the page says so, the button is back, and the list as it was", now.said);
  await shot("failed-desktop");
  await width(390);
  await toMore();
  await shot("failed-phone");
  await page.click(MORE);
  id = await hold();
  check((await seen(page)).said === WAITING && !(await seen(page)).saidSeen, "pressed again: what failed is no longer there");
  await page.send("Fetch.fulfillRequest", { requestId: id, responseCode: 429, responseHeaders: [{ name: "Content-Type", value: "text/html; charset=utf-8" }], body: Buffer.from("<ol></ol>").toString("base64") });
  await page.waitFor(`document.querySelector(".log .said.failed") !== null`, "the failure", 10_000);
  check((await seen(page)).hrefs.length === 50, "an answer that is not 200: the page says so too");
  // The proof log was cleared meanwhile (the test site's is, now and then): the page asked for has no row.
  await page.click(MORE);
  await page.send("Fetch.fulfillRequest", { requestId: await hold(), responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html; charset=utf-8" }], body: Buffer.from('<section class="log"><ol class="rows"></ol></section>').toString("base64") });
  await page.waitFor(`document.querySelector(".log .said.failed") !== null`, "the failure", 10_000);
  check((await seen(page)).more === "更多", "an answer with no row: the page says so, and the button stays");
  await page.click(MORE);
  await page.send("Fetch.continueRequest", { requestId: await hold() });
  await listed(100);
  now = await seen(page);
  check(now.said === ADDED && !now.saidSeen && asked().length === before + 4, "pressed again: the next 50 are listed, and nothing says it failed");
  // Cloudflare's challenge in its place (worker/README.md): only a page opened can pass it, so the link is followed.
  await page.goto(at("/proof-log"));
  await page.click(MORE);
  await page.send("Fetch.fulfillRequest", { requestId: await hold(), responseCode: 403, responseHeaders: [{ name: "Content-Type", value: "text/html; charset=utf-8" }, { name: "cf-mitigated", value: "challenge" }], body: "" });
  const followed = await Promise.race([hold().then(async (requestId) => (await page.send("Fetch.continueRequest", { requestId }), true)), sleep(5_000).then(() => false)]).catch(() => false);
  if (followed) await page.waitFor(`location.search !== "" && location.hash === "#list" && document.readyState === "complete"`, "the next page");
  check(followed, "a challenge of Cloudflare's: the next page is opened instead, where the visitor can pass it");
  off();
  await page.send("Fetch.disable");

  // 4. Without the script --------------------------------------------------------------------------------------------
  await page.send("Network.setBlockedURLs", { urls: ["*/more.js"] });
  await page.goto(at("/proof-log"));
  await page.click(MORE);
  await page.waitFor(`location.search !== "" && document.readyState === "complete"`, "the next page");
  await sleep(200);
  const listTop = `Math.round(document.querySelector("#list").getBoundingClientRect().top)`;
  now = await seen(page);
  check(now.hrefs.length === 50 && now.hrefs[0] !== first[0] && (await page.eval<number>(listTop)) === 0, "without the script: 更多 opens the next page at its list", `${now.hrefs.length} rows, the list at ${await page.eval(listTop)}`);
  await shot("after-phone");
  await width(1280);
  await page.eval(`document.querySelector("#list").scrollIntoView()`);
  await shot("after-desktop");
  check((await page.text(".log .latest")) === LATEST, "with the way back to the latest above it");
  await page.click(".log .latest a");
  await page.waitFor(`location.search === "" && document.readyState === "complete"`, "the latest");
  now = await seen(page);
  check(now.hrefs.join() === first.join() && (await page.eval<boolean>(`document.querySelector(".log .latest") === null`)), "回到最新的: the latest 50, with no way back of its own");

  // 6. The lookup box ------------------------------------------------------------------------------------------------
  await page.send("Network.setBlockedURLs", { urls: [] });
  await page.send("Emulation.setScriptExecutionDisabled", { value: true });
  const BAD = block("proof-log-page.md", "查詢")[0]!;
  const NO_CARD = copyLines(block("account-page.md", "3. "))[1]!;
  const key = async (k: "Tab" | "Enter"): Promise<void> => {
    const code = k === "Tab" ? 9 : 13;
    for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: code, ...(type === "keyDown" && k === "Enter" && { text: "\r" }) });
  };
  /** Presses Tab from where the page starts, just opened, until the focus is on `selector`; how many presses it took, or null. */
  const tabTo = async (selector: string): Promise<number | null> => {
    for (let n = 1; n <= 40; n++) {
      await key("Tab");
      if (await page.eval<boolean>(`document.activeElement?.matches(${JSON.stringify(selector)}) ?? false`)) return n;
    }
    return null;
  };
  /** The frame of the box group and the outlines of the box and of 查, as the browser draws them now. */
  const frame = (): Promise<{ border: string; shadow: string; outline: string; input: string; button: string; weights: string }> =>
    page.eval(`(() => {
      const g = getComputedStyle(document.querySelector("[data-slot=input-group]"));
      const i = getComputedStyle(document.querySelector("#q"));
      const b = getComputedStyle(document.querySelector(".query button"));
      const more = document.querySelector(".log .more a");
      return { border: g.borderTopColor + " " + g.borderTopWidth, shadow: g.boxShadow, outline: g.outlineStyle + " " + g.outlineWidth, input: i.outlineStyle, button: b.outlineStyle + " " + b.outlineWidth + " " + b.outlineColor, weights: b.fontWeight + " " + (more ? getComputedStyle(more).fontWeight : "") };
    })()`);
  const INK = "rgb(26, 26, 26)";
  /** The shadows that can be seen: Tailwind writes the ring among transparent ones. */
  const glow = (shadow: string): string => shadow.split(/,(?![^(]*\))/).map((x) => x.trim()).filter((x) => x !== "none" && !x.startsWith("rgba(0, 0, 0, 0)")).join(", ");
  const submitted = (path: string): Promise<void> => page.during("Page.loadEventFired", () => key("Enter")).then(() => page.waitFor(`location.pathname === ${JSON.stringify(path)}`, path));
  for (const [w, name] of [[1280, "desktop"], [390, "phone"]] as const) {
    await width(w);
    await page.goto(at("/proof-log"));
    let f = await frame();
    check(f.border === "rgb(107, 107, 107) 1px" && glow(f.shadow) === "", `${name}: the box has a thin grey frame and no glow`, JSON.stringify(f));
    check(f.weights === "700 700", `${name}: 查 is bold, as 更多 is`, f.weights);
    const presses = await tabTo("#q");
    f = await frame();
    check(presses !== null, `${name}: Tab reaches the box`, String(presses));
    check(f.border === `${INK} 1px` && glow(f.shadow) === "rgb(185, 191, 196) 0px 0px 0px 3px" && f.input === "none" && f.outline.startsWith("none"), `${name}: with the focus, one frame, ink, with a soft grey glow around it`, JSON.stringify(f));
    await shot(`lookup-focus-${name}`);
    await key("Tab");
    f = await frame();
    check((await page.eval<boolean>(`document.activeElement.matches(".query button")`)) && f.button === `solid 3px ${INK}` && glow(f.shadow) === "", `${name}: 查 keeps the 3px ink frame, and the box's glow is gone`, JSON.stringify(f));
    // A name that is not one: kept, marked, and why.
    await page.goto(at("/proof-log"));
    check((await tabTo("#q")) !== null, `${name}: Tab reaches the box again`);
    await page.send("Input.insertText", { text: "a-b" });
    await submitted("/proof-log");
    const bad = await page.eval<{ value: string; invalid: string | null; said: string }>(`(() => {
      const q = document.querySelector("#q");
      return { value: q.value, invalid: q.getAttribute("aria-invalid"), said: document.getElementById(q.getAttribute("aria-describedby") ?? "")?.textContent ?? "" };
    })()`);
    check(bad.value === "a-b" && bad.invalid === "true" && bad.said === BAD, `${name}: a name that is not one is kept, the box marked, and the line under it says why`, JSON.stringify(bad));
    check((await tabTo("#q")) !== null, `${name}: Tab reaches the box on the page that says why`);
    await shot(`lookup-bad-${name}`);
    // Typed again: the account with a card, and then one with none.
    await page.eval(`document.querySelector("#q").select()`);
    await page.send("Input.insertText", { text: "@A5" });
    await submitted("/threads/@a5");
    check((await page.eval<number>(`document.querySelectorAll(".cards li").length`)) === 1, `${name}: typed again, the name goes to its page, with its card`);
    await page.goto(at("/proof-log"));
    check((await tabTo("#q")) !== null, `${name}: Tab reaches the box once more`);
    await page.send("Input.insertText", { text: "nobody" });
    await submitted("/threads/@nobody");
    check((await page.text("main")).includes(NO_CARD), `${name}: an account with no card says so`);
    await shot(`lookup-none-${name}`);
  }
  // A forced-colors mode drops the glow: the frame's outline shows the focus instead.
  await width(1280);
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
  await page.goto(at("/proof-log"));
  check((await tabTo("#q")) !== null, "forced colours: Tab reaches the box");
  const forced = await frame();
  check(forced.outline === "solid 2px" && forced.input === "none", "forced colours: the group draws an outline, the box none", JSON.stringify(forced));
  await shot("lookup-focus-forced-colors");
  await page.send("Emulation.setEmulatedMedia", { features: [] });
  await page.send("Emulation.setScriptExecutionDisabled", { value: false });

  // 7. The open menu covers the page ---------------------------------------------------------------------------------
  for (const [w, path] of [[390, all[0]!], [800, "/"]] as const) {
    await width(w);
    await page.goto(at(path));
    await page.click(".menu summary");
    // The whole width of the window, and the menu's height without the line at its bottom and what rounding adds.
    const clip = await page.eval(`(() => {
      const r = document.querySelector(".menu nav").getBoundingClientRect();
      return { x: 0, y: Math.ceil(r.top), width: document.documentElement.clientWidth, height: Math.floor(r.height) - 3, scale: 1 };
    })()`);
    check(clip.height > 200, `the menu is open at ${w}px`, JSON.stringify(clip));
    const [link, bar] = await page.eval<[number[], number[]]>(`document.fonts.ready.then(() => [".menu nav a", ".top .bar"].map((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return [r.left, r.right];
    }))`);
    check(link.join() === bar.join(), `the open menu at ${w}px: its links are as wide as the bar`, `${link} and ${bar}`);
    await shot(`menu-${w}`);
    await page.waitForPaint(`menu-${w}`);
    const shown = await page.capturePng(`menu-${w}`, clip);
    await page.eval(`document.querySelector("main").style.visibility = "hidden"`);
    await page.waitForPaint(`menu-${w}`);
    check(shown.equals(await page.capturePng(`menu-${w}`, clip)), `the open menu at ${w}px: nothing of the page under it shows beside it`);
    check(await page.eval<boolean>("document.documentElement.scrollWidth <= document.documentElement.clientWidth"), `the open menu at ${w}px: the page is no wider for it`);
  }
} finally {
  await browser?.close();
  await worker.close();
}
console.log(failures === 0 ? `all passed; screenshots in ${join(out, "screens")}` : `${failures} failed`);
process.exitCode = failures === 0 ? 0 : 1;
