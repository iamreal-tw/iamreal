// The admin's buttons pressed in headless Chrome, against the Worker
// (worker/) in the local workerd (#644): a maintainer opens a feedback,
// changes its state, adds an issue, and confirms early deletion (#645, #1542).
// The browser fills in `Origin`
// and `Sec-Fetch-Site` itself, by the admin's own `Referrer-Policy`: with
// `no-referrer` it sends `Origin: null` with the form's POST, which the admin
// refuses (403), and this test fails. worker/test/admin.test.ts sends the
// headers it writes itself, and cannot see that.
//
// Then a face is listed with the form (#935), after a picture that is too
// small was refused and what was typed was still there, unlisted on the page
// that asks first, and listed again, at a phone's width.
//
// Then the page of the switch that stops taking card proofs (#615): a
// reason typed and 停止收過卡 pressed, then 恢復收過卡, at a phone's width;
// the API says it stopped, and the public file has the two lines.
//
// Before that, every page of the admin at a desktop's width and at a phone's
// (#645, #931): none scrolls sideways, and each is saved as a screenshot
// (test-output/worker-admin/screens/). What they show is made up here, a few
// feedback in each state and two faces.
//
//   node --experimental-strip-types test/worker-admin.ts   (part of pnpm test:worker)
//
// The admin is on its own domain (wrangler.jsonc, `env.test.vars.ADMIN.host`). The
// browser resolves that one name to 127.0.0.1, and no other but localhost
// (--host-resolver-rules), opens it at the Worker's port, and takes it as a
// secure origin (it is http here, not https), so that it sends
// `Sec-Fetch-Site` as it does on the deployed site. Cloudflare Access is
// not here: every request of the tab carries a maintainer's JWT, signed with
// a key of the test's own that the test build is told to trust
// (worker/test/access.ts).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { darkPicture, lightPicture, smallPicture } from "../../worker/test/face-pictures.ts";
import { startWorker } from "../../worker/test/harness.ts";
import { patrol } from "../../worker/test/patrol-cases.ts";
import { block } from "../../worker/test/copy.ts";
import { documentFields, officialStops, workspace } from "../../worker/test/account-workspace.ts";
import { CARD_A, CARD_B, cardStarting, pagesWorld, r } from "../../worker/test/pages.ts";
import { START } from "../../worker/test/records.ts";
import { Browser, loads, withCleanup } from "./e2e/cdp.ts";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(web, "test-output", "worker-admin");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

let failures = 0;
function check(ok: boolean, what: string, detail = ""): boolean {
  console.log(`${ok ? "ok    " : "FAIL  "} ${what}${ok || detail === "" ? "" : `: ${detail}`}`);
  if (!ok) failures++;
  return ok;
}

/** A check the next steps cannot go on without: throws when it fails. */
function must(ok: boolean, what: string, detail = ""): void {
  if (!check(ok, what, detail)) throw new Error(`stopped: ${what}`);
}

const worker = await startWorker();
let browser: Browser | undefined;
try {
  const key = await signingKey("test-key-1");
  await worker.setAccessCerts(certsOf(key));
  /** The time the Worker's clock is at: a maintainer's JWT is made for it. */
  let clock = START;

  // The admin's domain, at the Worker's port.
  const ORIGIN = `http://${ADMIN.host}:${worker.url.port}`;
  browser = await Browser.launch({
    dir: out,
    args: [`--host-resolver-rules=MAP ${ADMIN.host} 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=${ORIGIN}`],
  });
  const page = await browser.newPage();

  /** A screenshot of a phone's screen, drawn in the browser: a PNG of `width` by `height`. */
  const drawnScreen = async (width: number, height: number): Promise<Uint8Array> =>
    Buffer.from(
      (
        await page.eval<string>(`(() => {
          const c = document.createElement("canvas");
          c.width = ${width}; c.height = ${height};
          const g = c.getContext("2d");
          g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
          g.fillStyle = "#141414"; g.font = "bold 28px sans-serif"; g.fillText("@alice", 32, 96);
          g.font = "20px sans-serif";
          for (let y = 160; y < c.height - 160; y += 48) g.fillText("7K2Q9FM4XD", 32, y);
          g.fillStyle = "#bf2150"; g.fillRect(32, c.height - 120, c.width - 64, 56);
          return c.toDataURL("image/png");
        })()`)
      ).split(",")[1]!,
      "base64",
    );

  /** Sends one feedback through the form's API, with screenshots if any, at `at`; returns its name. */
  const send = async (at: Date, feedback: Record<string, unknown>, screenshots: readonly Uint8Array[] = []): Promise<string> => {
    clock = at;
    await worker.setClock(at);
    const before = new Set((await worker.connectionLog()).map((o) => o.key));
    const form = new FormData();
    form.append("feedback", JSON.stringify(feedback));
    for (const shot of screenshots) form.append("screenshot", new Blob([shot as BlobPart], { type: "image/png" }), "screenshot.png");
    const encoded = new Response(form);
    const sent = await worker.fetch("/api/v1/feedback", { method: "POST", body: new Uint8Array(await encoded.arrayBuffer()), headers: { "CF-Connecting-IP": "203.0.113.1", "Content-Type": encoded.headers.get("Content-Type")! } });
    if (sent.status !== 204) throw new Error(`sending a feedback: HTTP ${sent.status} ${await sent.text()}`);
    const added = (await worker.connectionLog()).filter((o) => !before.has(o.key) && /^feedback\/\d{4}-\d{2}-\d{2}\/[^/]+\.json$/.test(o.key));
    if (added.length !== 1) throw new Error(`the bucket holds ${added.length} new feedback`);
    return /^feedback\/[^/]+\/(.+)\.json$/.exec(added[0]!.key)![1]!;
  };
  /** Marks a feedback as a maintainer's page would, without the browser. */
  const mark = async (name: string, body: string): Promise<void> => {
    const res = await worker.fetch(`https://${ADMIN.host}/admin/feedback/${name}/state`, {
      method: "POST",
      body,
      redirect: "manual",
      headers: { "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(clock)), "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", Origin: `https://${ADMIN.host}` },
    });
    if (res.status !== 303) throw new Error(`marking ${name}: HTTP ${res.status}`);
  };

  // Made-up feedback over a few days, the one the buttons are pressed on first.
  const hours = (n: number): Date => new Date(START.getTime() + n * 3_600_000);
  const name = await send(
    hours(0),
    { message: "第 6 步按「送出」之後一直轉圈，等了兩分鐘還是沒有反應。\n重新整理之後要從頭再過一次卡。\n\n請求編號 0123456789abcdef", email: "alice@example.com", client: "web", browser: "chrome", browser_version: "131.0", os: "android", os_version: "14" },
    [await drawnScreen(390, 844), await drawnScreen(390, 844)],
  );
  await mark(await send(hours(5), { message: "島民證明頁的帳號名稱太長時，手機上會超出畫面，例如 @alice 後面再接二十幾個字的名稱。", client: "ios", app_version: "1.0.3", os: "ios", os_version: "18.1", model: "iPhone15,2" }), "state=pending&issues=612");
  const spam = [await send(hours(26), { message: "可以支援 Instagram 嗎？", client: "android", app_version: "1.0.3", os: "android", os_version: "15", model: "Pixel 8" })];
  spam.push(await send(hours(30), { message: "測試", client: "web" }));
  await mark(spam[1]!, "state=wontfix");
  await mark(await send(hours(50), { message: "掛上去那一步的示範影片在 Safari 上不會動，換 Chrome 就可以。", email: "alice@example.com", client: "web", browser: "safari", browser_version: "18.1", os: "macos", os_version: "15.1" }), "state=done&issues=640, 641&replied=yes");
  // Ten days on: each says how many days are left until it is deleted.
  clock = hours(10 * 24);
  await worker.setClock(clock);
  const jwt = await accessJwt(key, maintainerClaims(clock));

  const feedbackKey = (await worker.connectionLog()).find((o) => o.key.endsWith(`/${name}.json`))!.key;
  const feedbackPath = `/admin/feedback/${name}`;
  /** The keys of the feedback and of what is kept under it (its state). */
  const keyBase = feedbackKey.slice(0, -".json".length);

  await page.send("Network.setExtraHTTPHeaders", { headers: { "Cf-Access-Jwt-Assertion": jwt } });

  // The list and the feedback's page, at a desktop's width and at a phone's.
  const screens = join(out, "screens");
  mkdirSync(screens, { recursive: true });
  const PHONE = 375;
  const DESKTOP = 1280;
  const workAreaSizes = [[DESKTOP, "desktop"], [1920, "wide"], [PHONE, "phone"]] as const;
  const width = (w: number) => page.resize(w);
  const shot = async (file: string): Promise<void> => {
    writeFileSync(join(screens, file), await page.fullPagePng(file));
  };
  /** How far the page is wider than the window: 0 when it does not scroll sideways. */
  const sideways = (): Promise<number> => page.eval<number>("document.documentElement.scrollWidth - document.documentElement.clientWidth");
  const keyPress = async (key: string, code: number) => {
    for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", {
      type, key, code: key, windowsVirtualKeyCode: code, ...(type === "keyDown" && key === "Enter" && { text: "\r" }),
    });
  };
  const checkActionContrast = async (selector: string, name: string) => {
    const button = `document.querySelector(${JSON.stringify(selector)})`;
    const paint = () => page.eval<{ contrast: number; background: string; ring: boolean }>(`(() => {
      const button = ${button};
      const style = getComputedStyle(button);
      const luminance = color => color.match(/\\d+/g).slice(0, 3).map(channel => {
        const s = Number(channel) / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0);
      const levels = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => b - a);
      return { contrast: (levels[0] + 0.05) / (levels[1] + 0.05), background: style.backgroundColor,
        ring: button.matches(':focus-visible') && style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2 };
    })()`);
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
    const normal = await paint();
    const point = await page.eval<{ x: number; y: number }>(`(() => {
      const rect = ${button}.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    const hover = await paint();
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
    await keyPress("Tab", 9);
    await page.eval(`${button}.focus()`);
    const focus = await paint();
    check(normal.contrast >= 4.5 && hover.contrast >= 4.5 && focus.contrast >= 4.5 && normal.background !== hover.background && focus.ring,
      `${name}: readable at rest, on hover and with a keyboard focus ring`, JSON.stringify({ normal, hover, focus }));
    await page.eval(`${button}.blur()`);
  };
  const facesUrl = ORIGIN + "/admin/faces";
  const labels = block("admin.md", "側欄和總覽的審核件數");
  const timeZone = labels[11]!;
  const faceCopy = block("admin.md", "卡面網格與詳情");
  const faceLabels = block("admin.md", "卡面網格與詳情", 1);
  const [clearFilters, , noMatches, emptyGrid] = faceLabels.slice(12);
  const [closePanel, , sampleNumber, , , historyError, , missingFace] = faceLabels.slice(20);
  const [defaultScope, stoppedLabel, orderNote] = faceLabels.slice(-3);
  const gridReady = () => page.waitFor('document.querySelector("#catalog input[type=search]") !== null', "the face search", 5000);
  const panelClosed = () => page.waitFor('!document.querySelector("#details-panel")', "back to the grid", 5000);
  const pickFilter = (name: string, value: string) => page.eval(`(() => {
    const select = document.querySelector('select[name="${name}"]');
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change', {bubbles:true}));
  })()`);
  const faceButtons = '[...document.querySelectorAll(\'button[aria-haspopup="dialog"]\')].filter(button => button.querySelector("code"))';
  const gridCodes = () => page.eval<string>(`${faceButtons}.map(button => button.querySelector("code").textContent).join()`);
  const openFace = async (code: string) => {
    await gridReady();
    await page.click(`button[data-code="${code}"]`);
    await page.waitFor('!!document.querySelector("#details-panel")', "face details", 5000);
  };
  await page.goto(facesUrl);
  await gridReady();
  check((await page.text("main")).includes(emptyGrid!), "the empty catalog is distinct from no matches");
  // Two faces, one of them banned and one in a series, so that the page of faces has what it shows.
  must((await worker.faces.setCategory("sample", "範例", 1, [])) === "done", "a category of faces is made");
  const series = await worker.faces.makeSeries("official", "範例的系列");
  if (!series.made) throw new Error(`the series is not made: ${series.why}`);
  await worker.setClock(new Date(clock.getTime() - 120_000));
  for (const [code, name, ink, picture] of [["light", "範例的卡面二", "dark", await lightPicture()], ["dark", "範例的卡面一", "light", await darkPicture()]] as const) {
    const listing = await worker.faces.list({ code, name, credit: "島民證明", creditUrl: "", ink, shade: ink === "light", licence: "repository", designer: "official", series: code === "dark" ? series.series.code : null }, ["sample"], picture);
    must(listing.listed, `the face ${code} is listed`, JSON.stringify(listing));
    await worker.setClock(new Date(clock.getTime() - 60_000));
  }
  await worker.setClock(clock);
  await worker.faces.ban("light");
  // More of them, one a designer's, and a category of this project's faces: what the page of the order puts in order.
  must((await worker.faces.makeCategory("official", "島民證明")) === "done" && (await worker.faces.makeCategory("empty", "還沒有卡面的")) === "done", "two more categories are made");
  for (const [i, name] of ["範例的卡面四", "範例的卡面五", "範例的卡面六"].entries()) {
    const hers = i === 2;
    const listing = await worker.faces.list({ code: `more-${i + 4}`, name, credit: hers ? "某某" : "島民證明", creditUrl: "", ink: i === 1 ? "dark" : "light", shade: i !== 1, licence: hers ? "face-terms" : "repository", designer: hers ? "ds-7k2q9fm4" : "official", series: null }, hers ? ["sample"] : ["sample", "official"], i === 1 ? await lightPicture() : await darkPicture());
    must(listing.listed, `the face more-${i + 4} is listed`, JSON.stringify(listing));
  }
  // The one that is listed is the default face and in the row too: what asks before it is banned says both.
  must((await worker.faces.setDefault("dark")) === "done" && (await worker.faces.setRow(["dark"])) === "done", "the default face and the row are set");

  // Switching pages from the sidebar (#1860): the second time round, every
  // style sheet and script is the browser's own, and no request for one
  // reaches the Worker. Reloading, Back, Forward and a typed address still
  // draw each workspace, styled.
  {
    await width(DESKTOP);
    const ready: Record<string, string> = {
      "/admin/feedback": '!!document.querySelector("ol.rows")',
      "/admin/faces": '!!document.querySelector("#catalog input[type=search]")',
      "/admin/face-settings": '!!document.querySelector(".placements")',
    };
    // A sheet the browser refused (a 400) has no rules: each one linked has some.
    const styled = '[...document.querySelectorAll("link[rel=stylesheet]")].every((l) => l.sheet?.cssRules.length > 0)';
    const drawn = (path: string, how: string) => page.waitFor(`location.pathname === ${JSON.stringify(path)} && document.readyState === "complete" && ${ready[path]} && ${styled}`, `${path} drawn and styled, ${how}`, 5000);
    // The paths of worker/src/admin/assets.ts, which this test does not import (web/test reads only worker/test).
    const assetsAsked = async () => (await worker.seen()).filter((r) => /\/admin\/(?:admin\.css|[a-z-]+\/app\.(?:css|js))/.test(r));
    await page.goto(ORIGIN + "/admin/");
    for (const path of Object.keys(ready)) {
      await page.during("Page.loadEventFired", () => page.click(`nav a[href="${path}"]`));
      await drawn(path, "first switch");
    }
    check((await assetsAsked()).length > 0, "the first round asks for the style sheets and scripts");
    for (const path of Object.keys(ready)) {
      await page.during("Page.loadEventFired", () => page.click(`nav a[href="${path}"]`));
      await drawn(path, "second switch");
    }
    const again = await assetsAsked();
    check(again.length === 0, "the second round asks the Worker for no style sheet or script again", JSON.stringify(again));
    await page.during("Page.loadEventFired", () => page.send("Page.reload", {}));
    await drawn("/admin/face-settings", "reloaded");
    // Chrome may bring a page back from its back/forward cache, with no load event: wait for the page itself.
    await page.eval("history.back()");
    await drawn("/admin/faces", "Back");
    await page.eval("history.forward()");
    await drawn("/admin/face-settings", "Forward");
    await page.goto(ORIGIN + "/admin/feedback");
    await drawn("/admin/feedback", "typed address");
    // A new tab, which shares the browser's cache.
    const tab = await browser.newPage();
    await tab.send("Network.setExtraHTTPHeaders", { headers: { "Cf-Access-Jwt-Assertion": jwt } });
    await tab.goto(ORIGIN + "/admin/faces");
    await tab.waitFor(`document.readyState === "complete" && ${ready["/admin/faces"]} && ${styled}`, "/admin/faces drawn and styled, in a new tab", 5000);
    check((await assetsAsked()).length === 0, "a new tab asks the Worker for no style sheet or script either");
    await browser.send("Target.closeTarget", { targetId: tab.targetId });
  }

  // The catalog has all five states. The category starts with more-6, and light was listed before dark.
  const sampleOrder = ["dark", "light", "more-4", "more-5", "more-6"];
  must(await worker.faces.setCategory("sample", "範例", 1, ["more-6", "more-4", "dark", "light", "more-5"]) === "done", "category order differs from code order");
  must(await worker.faces.changeOffering("more-4", "stop") === "done", "one face is stopped");
  must(await worker.faces.takedown("more-5") === "done", "one face is taken down");
  await worker.faces.failWrites("unconfirmed");
  must(await worker.faces.ban("more-6") === "not_written", "one face has an unconfirmed state");
  await page.goto(facesUrl);
  await gridReady();
  check(await page.eval('document.querySelector("select[name=status]").selectedOptions[0].textContent') === defaultScope, "the catalog shows its default scope");
  check(await page.eval('document.querySelector("select[name=order]").selectedOptions[0].textContent') === faceLabels[9], "the catalog names code order explicitly");
  check((await page.text("main")).includes(orderNote!), "the catalog explains the order the holder sees");
  check(await gridCodes() === "dark,light,more-4,more-6", "default code order includes every state except unlisted");
  for (const [status, codes, label] of [
    ["", "dark,light,more-4,more-5,more-6", faceLabels[4]],
    ["offered", "dark", faceLabels[5]], ["unlisted", "more-5", faceLabels[6]],
    ["banned", "light", faceLabels[7]], ["unknown", "more-6", faceLabels[8]], ["stopped", "more-4", stoppedLabel],
  ] as const) {
    await pickFilter("status", status);
    check(await gridCodes() === codes && await page.eval('document.querySelector("select[name=status]").selectedOptions[0].textContent') === label,
      `the selected scope shows only its faces: ${label}`);
  }
  await pickFilter("status", "");
  await pickFilter("designer", "official");
  check(await gridCodes() === "dark,light,more-4,more-5", "the designer filter hides the submission");
  await pickFilter("category", "official");
  check(await gridCodes() === "more-4,more-5", "the category narrows the official faces");
  await page.type("input[type=search]", "more-4");
  check(await gridCodes() === "more-4", "search combines with status, category and designer");
  const filteredTop = await page.eval<number>("scrollY");
  await page.eval('location.hash = "#face-more-5"');
  const unlistedDetails = faceLabels.find(label => label.startsWith("這張卡面已下架，"))!.split("，")[0]!;
  const showsUnlisted = (code: string) => `(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return dialog?.innerText.includes(${JSON.stringify(unlistedDetails)}) &&
      [...dialog.querySelectorAll("code")].some(label => label.textContent === ${JSON.stringify(code)});
  })()`;
  await page.waitFor(showsUnlisted("more-5"), "the unlisted face opens despite the filters", 5000);
  await page.clickButton(closePanel!);
  await panelClosed();
  check(await gridCodes() === "more-4" && await page.eval('document.activeElement === document.querySelector("input[type=search]")') &&
    await page.eval("scrollY") === filteredTop, "closing a filtered-out face restores the list, position and search focus");
  await page.type("input[type=search]", "xxx");
  await page.waitFor(`document.querySelector("#catalog [role=status]").textContent === ${JSON.stringify(noMatches)}`, "no results with combined filters", 5000);
  await page.clickButton(clearFilters!);
  check(await gridCodes() === "dark,light,more-4,more-6", "clearing the controls returns to the default scope and order");
  await page.goto(facesUrl + "/list");
  await page.goto(facesUrl + "#face-more-5");
  await page.waitFor(showsUnlisted("more-5"), "a direct request opens the unlisted face", 5000);
  await page.clickButton(closePanel!);
  await panelClosed();
  check(await gridCodes() === "dark,light,more-4,more-6", "closing a direct link leaves the unlisted face hidden");
  await page.resize(390, 400);
  await page.eval('document.querySelector("button[data-code=more-6]").scrollIntoView({block:"center"})');
  const scrolledTop = await page.eval<number>("scrollY");
  await page.eval('location.hash = "#face-more-5"');
  await page.waitFor(showsUnlisted("more-5"), "load a hidden face from the scrolled list", 5000);
  await page.clickButton(closePanel!);
  await panelClosed();
  check(scrolledTop > 0 && await page.eval("scrollY") === scrolledTop && await page.eval(`(() => {
    const active = document.activeElement;
    const { top } = active.getBoundingClientRect();
    return ${faceButtons}.includes(active) && top >= 0 && top < innerHeight;
  })()`), "closing a hidden face restores the scrolled list and focuses a visible tile");
  for (const w of [1280, 1920, 390]) {
    await width(w);
    check(await page.eval(`(() => {
      const order = document.querySelector('select[name="order"]');
      const style = getComputedStyle(order);
      const canvas = document.createElement("canvas").getContext("2d");
      canvas.font = style.font;
      const available = order.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return canvas.measureText(order.selectedOptions[0].textContent).width <= available;
    })()`), `the full order label fits at ${w}px`);
    await page.eval("Promise.all([...document.images].map(i => { i.loading = 'eager'; return i.decode(); })).then(() => true)");
    await shot(`faces-mixed-states-${w}.png`);
  }

  await worker.faces.failWrites(false);
  const recover = await worker.faces.unban("more-6");
  must(recover === "done", "recover the unconfirmed face", JSON.stringify(recover));
  must(await worker.faces.unban("more-5", ["sample", "official"]) === "done", "restore the taken-down face");
  must(await worker.faces.changeOffering("more-4", "resume") === "done", "restore the stopped face");
  must(await worker.faces.setCategory("sample", "範例", 1, sampleOrder) === "done", "restore the original category order");

  let desktopColumns = 0;
  for (const w of [1280, 1920, 390]) {
    await width(w);
    await page.goto(ORIGIN + "/admin/faces/list");
    await page.goto(facesUrl);
    await gridReady();
    check(await page.eval('document.querySelector("input[type=search]").placeholder') === faceCopy[0], "search label matches design/copy");
    await page.eval("Promise.all([...document.images].map(i => i.decode())).then(() => true)");
    await shot(`faces-grid-${w}.png`);
    if (w !== 390) {
      const columns = await page.eval<number>(`(() => {
        const tiles = ${faceButtons};
        return tiles.filter(tile => tile.offsetTop === tiles[0].offsetTop).length;
      })()`);
      if (w === 1280) desktopColumns = columns;
      else {
        check(columns > desktopColumns, "more faces fit across a wide desktop");
        await openFace("dark");
        check(await page.eval(`${faceButtons}.every(tile =>
          tile.getBoundingClientRect().right <= document.querySelector('[role="dialog"]').getBoundingClientRect().left)`),
          "wide details sit beside the grid without covering it");
        await page.waitFor('!!document.querySelector("#details-panel .history li")', "wide details show the history", 5000);
        await page.eval("document.querySelector('#details-panel img').decode().then(() => true)");
        await shot("faces-grid-and-details-1920.png");
        await page.eval("history.back()");
        await panelClosed();
        check(await page.eval('document.activeElement.dataset.code === "dark"'), "browser Back closes details and restores the tile");
        await page.resize(w, 460);
        await page.eval('document.querySelector("button[data-code=more-6]").scrollIntoView({block:"center"})');
        const before = await page.eval<number>("scrollY");
        await openFace("more-6");
        check(await page.eval(`(() => {
          const tile = ${faceButtons}.at(-1).getBoundingClientRect();
          return tile.bottom > 0 && tile.top < innerHeight;
        })()`), "the last tile stays in view when the wide grid reflows");
        await keyPress("Escape", 27);
        await panelClosed();
        check(await page.eval("scrollY") === before, "closing wide details restores the scrolled grid");
        await width(w);
      }
    }
    if (w === 390) {
      await page.eval('document.querySelector("[data-code=more-6]").scrollIntoView({block:"center"})');
      const top = await page.eval<number>("scrollY");
      await openFace("more-6");
      await page.clickButton(closePanel!);
      await panelClosed();
      check(top > 0 && await page.eval("scrollY") === top, "closing the last tile restores a scrolled grid");
    }
    await page.type("input[type=search]", "DS-7K");
    await page.waitFor('document.querySelectorAll("[data-code]").length === 1', "one submission", 5000);
    await page.eval('document.querySelector("[data-code]").focus()');
    const scroll = await page.eval<number>("scrollY");
    await keyPress("Enter", 13);
    await page.waitFor(`document.querySelector("#details-panel li")?.textContent.includes(${JSON.stringify(timeZone)})`, "listing history", 5000);
    check(await page.eval('location.hash === "#face-more-6" && document.activeElement.closest("#details-panel") !== null'), "keyboard opens the selected face");
    await page.click("#details-panel [role=checkbox]");
    await page.eval("document.querySelector('#details-panel img').decode().then(() => true)");
    check((await page.text("#details-panel")).includes("@alice") && (await page.text("#details-panel")).includes(sampleNumber!), "preview uses the sample account and proof number");
    check(await sideways() === 0 && await page.eval('document.querySelector("#details-panel").scrollWidth <= document.querySelector("#details-panel").clientWidth'), "the panel fits");
    await shot(`faces-preview-${w}.png`);
    await keyPress("Escape", 27);
    await panelClosed();
    check(await page.eval('document.activeElement.dataset.code === "more-6" && document.querySelector("input[type=search]").value === "DS-7K"') && await page.eval("scrollY") === scroll, "focus, search and position restored");
    await page.type("input[type=search]", "xxx");
    check((await page.text("main")).includes(noMatches!), "no matching faces");
    await page.eval('location.hash = "#face-light"');
    await page.waitFor('!!document.querySelector("#details-panel a[href$=\'/light/ban\']")', "deep link to the banned face", 5000);
    await page.clickButton(closePanel!);
    await page.eval('location.hash = "#face-missing"');
    await page.waitFor(`document.querySelector("#details-panel")?.innerText.includes(${JSON.stringify(missingFace)})`, "missing face", 5000);
  }

  await page.goto(ORIGIN + "/admin/faces/list");
  await page.send("Network.setBlockedURLs", { urls: [facesUrl + "/*/thumbnail", facesUrl + "/*/picture", facesUrl + "/history*"] });
  await page.goto(facesUrl + "#face-more-6");
  await page.waitFor(`document.querySelector("#details-panel")?.innerText.includes(${JSON.stringify(historyError)})`, "failed history", 5000);
  check((await page.text("#details-panel")).includes(faceCopy[7]!), "a broken picture leaves the submission details readable");
  await page.send("Network.setBlockedURLs", { urls: [] });
  await page.click(".history button");
  await page.waitFor('!!document.querySelector(".history li")', "history retry", 5000);
  await page.clickButton(closePanel!);
  await pickFilter("status", "banned");
  await pickFilter("designer", "official");
  await pickFilter("category", "sample");
  check(await page.eval('document.querySelectorAll("[data-code]").length === 1 && !!document.querySelector("[data-code=light]")'), "combine status, designer and category");
  check((await page.text(".tile")).includes(faceCopy[7]!), "thumbnail failure keeps the official face accessible");
  await page.clickButton(clearFilters!);
  await pickFilter("order", "name");
  check(await page.eval(`[...document.querySelectorAll("[data-code]")].map(b => b.dataset.code).join() === "dark,light,more-5,more-6,more-4"`), "name order after resetting filters");

  /** Every page of the admin: its address, its heading, the sidebar's item it is under, and the name of its screenshot. */
  const PAGES: readonly (readonly [string, string, string | null, string])[] = [
    ["/admin/", "總覽", "總覽", "overview"],
    ["/admin/feedback?show=all", "回饋", "回饋", "list"],
    [feedbackPath, "收到的回饋", "回饋", "feedback"],
    ["/admin/faces", "卡面", "卡面", "faces"],
    ["/admin/faces/list", "上架一張卡面", "卡面", "faces-list"],
    ["/admin/faces/dark/offering", "停止提供「範例的卡面一」", "卡面", "faces-offering"],
    ["/admin/faces/dark/ban", "禁止使用「範例的卡面一」", "卡面", "faces-ban"],
    ["/admin/face-settings", "分類和排列", "分類和排列", "arrange"],
    ["/admin/card-proofs", "現在照常收過卡", "過卡", "card-proofs"],
    ["/admin/display-stops", "公文處置", "公文處置", "display-stops"],
    ["/admin/nothing", "找不到", null, "not-found"],
  ];
  /** Opens a page at a width, checks it is there, under its item, and does not scroll sideways, and saves its screenshot. */
  const look = async (w: number, which: string, one: (typeof PAGES)[number]): Promise<void> => {
    await width(w);
    await page.goto(`${ORIGIN}${one[0]}`);
    await lookHere(which, one);
  };
  /** The same, of the page that is open. */
  const lookHere = async (which: string, [path, heading, item, file]: (typeof PAGES)[number]): Promise<void> => {
    if (file === "arrange") await page.waitFor('!!document.querySelector(".placements")', "arrangement", 5000);
    must((await page.text(file === "feedback" ? "#feedback-case" : "h1")).endsWith(heading), `${which}: ${path} opens`, await page.text("body"));
    const current = await page.eval<string | null>(`document.querySelector(".side a[aria-current]")?.firstElementChild.textContent.trim() ?? null`);
    check(current === item, `${which}: ${path} is under ${item ?? "no item"}`, String(current));
    check((await sideways()) === 0, `${which}: ${path} does not scroll sideways`, String(await sideways()));
    await page.eval(`Promise.all([...document.images].map((i) => { i.loading = "eager"; return i.decode(); })).then(() => 0)`);
    await shot(`${file}-${which}.png`);
  };
  for (const [w, which] of [[DESKTOP, "desktop"], [PHONE, "phone"]] as const) {
    for (const one of PAGES) {
      await look(w, which, one);
      if (one[3] === "list") check((await page.eval<number>(`document.querySelectorAll("ol.rows > li").length`)) === 5, `${which}: the list has a row for each feedback`, await page.text("main"));
      // The buttons of a row are as large as a finger needs on a phone, and the link beside them has room for the text.
      if (one[3] === "list" || one[3] === "overview") {
        const least = await page.eval<{ button: number; text: number }>(`({
          button: Math.min(...[...document.querySelectorAll(".mark button, .marking button, .tick")].map((b) => Math.min(b.getBoundingClientRect().height, b.getBoundingClientRect().width))),
          text: Math.min(...[...document.querySelectorAll("ol.rows .facts")].map((f) => f.getBoundingClientRect().width)),
        })`);
        check(least.button >= (w === PHONE ? 44 : 34) && least.text >= 200, `${which}: ${one[0]} has rows that can be pressed and read`, JSON.stringify(least));
      }
      if (one[3] === "overview") check((await page.eval<number>(`document.querySelectorAll("ol.rows > li").length`)) === 3, `${which}: the overview has a row for each that is new or pending`, await page.text("main"));
      if (one[3] === "feedback") {
        const pictures = await page.eval<number[]>(`[...document.querySelectorAll(".screenshots img")].map((i) => (i.complete ? i.naturalWidth : 0))`);
        check(JSON.stringify(pictures) === "[390,390]", `${which}: its two screenshots are shown`, JSON.stringify(pictures));
      }
    }
  }

  await look(1920, "wide", PAGES[0]!);
  // Compare equal heights and exclude any space the browser reserves for a scrollbar.
  const overviewWidth = async (w: number) => {
    await page.waitFor(`innerWidth === ${w} && innerHeight === 900`, "overview viewport", 3000);
    await page.waitForPaint("overview");
    return page.eval<{ available: number; content: number }>(`({
      available: document.documentElement.clientWidth,
      content: document.querySelector(".tiles").getBoundingClientRect().width,
    })`);
  };
  const wide = await overviewWidth(1920);
  check(await page.eval('document.querySelector("main").getBoundingClientRect().right === document.documentElement.clientWidth'), "wide: the workspace fills the remaining width");
  await width(DESKTOP);
  const desktop = await overviewWidth(DESKTOP);
  check(wide.content > desktop.content && wide.content - desktop.content === wide.available - desktop.available,
    "wide: the overview uses the extra width", JSON.stringify({ wide, desktop }));
  await page.resize(DESKTOP, 540);
  await page.waitForPaint("short desktop");
  await page.eval(`document.querySelector('.side a[href="/admin/redactions"]').focus()`);
  check(await page.eval(`(() => {
    const account = document.querySelector(".side footer");
    const last = document.activeElement.getBoundingClientRect();
    return account?.textContent === "maintainer@example.com" && account.getBoundingClientRect().bottom === innerHeight
      && last.bottom <= account.getBoundingClientRect().top && last.top >= document.querySelector(".place").getBoundingClientRect().bottom;
  })()`), "short desktop: keyboard reaches the last item above the signed-in account");
  writeFileSync(join(screens, "overview-short.png"), await page.capturePng("overview-short.png"));

  // Missing reports, a real zero and a failed read are different states.
  const tasks = block("admin.md", "總覽與待辦數");
  const sizes = [[1440, "desktop"], [390, "phone"]] as const;
  for (const [w, which] of sizes) {
    await look(w, which, ["/admin/", "總覽", "總覽", "overview-missing"]);
    check((await page.text(".tiles")).includes(labels[9]!), which + ": no studio report yet");
  }
  const report = async () => {
    const counts = await worker.fetch("/__test/studio/review-counts", { method: "POST", body: JSON.stringify({ registrations: 2, works: 4 }) });
    check(counts.ok && (await counts.json()) === true, "the studio's review counts are recorded for the overview");
  };
  await worker.putInConnectionLogBucket("admin/review-counts.json", "{}");
  for (const [w, which] of sizes) {
    await look(w, which, ["/admin/", "總覽", "總覽", "overview-unreadable"]);
    check((await page.text(".tiles")).includes(tasks[9]!), which + ": a damaged report is marked unreadable");
  }
  await worker.setClock(new Date(clock.getTime() - 60_000));
  await report();
  await worker.setClock(clock);
  for (const [w, which] of sizes) {
    await look(w, which, ["/admin/", "總覽", "總覽", "overview-tasks"]);
    const task = (path: string) => `.tiles a[href="${path}"]`;
    const pending = task("/admin/feedback?show=pending");
    check(await page.eval('document.querySelector("main .count time").dateTime !== document.querySelector(".tiles time").dateTime'), which + ": the studio receipt predates this read");
    const studio = "https://test-studio.iamreal.tw/admin/";
    for (const [link, label, value] of [[pending, tasks[3], "1"], [task(studio + "registrations"), tasks[4], "2"], [task(studio + "works"), labels[8], "4"]] as const) {
      check((await page.text(link)).includes(label!) && (await page.text(link + " strong")).startsWith(value), which + ": separate queues for " + label);
    }
    if (w === 390) {
      await page.eval('document.querySelector(".side .menu").focus()');
      await keyPress("Enter", 13);
      await page.waitForFocus(".side .close-menu");
      check(await page.eval('document.activeElement.getAttribute("aria-label")') === block("studio.md", "作品管理側欄", 1)[1], "phone: the close button has a name");
      await keyPress("Tab", 9);
      await page.waitForFocus('.side a[href="/admin/"]');
      await shot("overview-menu-phone.png");
      await keyPress("Escape", 27);
      await page.waitForFocus(".side .menu");
      await keyPress("Enter", 13);
      await keyPress("Tab", 9);
      await keyPress("Tab", 9);
      await page.waitForFocus('.side a[href="/admin/feedback"]');
      await keyPress("Enter", 13);
      await page.waitFor('location.pathname === "/admin/feedback" && !!document.querySelector("ol.rows")', "keyboard opens feedback", 5000);
      await page.goto(ORIGIN + "/admin/");
    }
    await page.eval(`document.querySelector('${task("/admin/feedback?show=new")}').focus()`);
    await keyPress("Tab", 9);
    await page.waitForFocus(pending + ":focus-visible", which + ": tab reaches the pending queue");
    await keyPress("Enter", 13);
    await page.waitFor('location.search === "?show=pending" && !!document.querySelector("ol.rows")', "pending feedback", 5000);
    await page.eval("history.back()").catch(() => undefined);
    await page.waitFor('location.pathname === "/admin/" && !!document.querySelector(".tiles")', "return to overview", 5000);
    check(await page.eval(`document.querySelector('${pending}').getBoundingClientRect().top >= 0 && document.querySelector('${pending}').getBoundingClientRect().bottom <= innerHeight`), which + ": the queue is in view after Back");
  }

  const feedbackCopy = block("admin.md", "回饋清單與逐筆處理");
  const row = (id: string) => `.row[data-case="${id}"]`;
  const caseReady = (id: string) => page.waitFor(`document.querySelector("#feedback-detail").dataset.name === ${JSON.stringify(id)}`, "selected feedback", 5000);
  const shown = (selector: string, phrase: string) => page.waitFor(`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(phrase)})`, phrase, 5000);
  const saved = () => shown("#feedback-save-status", feedbackCopy[20]!);
  const state = (id: string) => (worker.connectionLog()).then(entries => entries.find(o => o.key.endsWith(`/${id}/state.json`))?.entry);
  const issueInput = "#issue";
  const hasDraft = () => page.eval<boolean>('!window.dispatchEvent(new Event("beforeunload", {cancelable: true}))');

  // Desktop: open with the keyboard, keep the list and its scroll position, and zoom within the workspace.
  await width(DESKTOP);
  await page.goto(`${ORIGIN}/admin/feedback`);
  await page.eval(`document.querySelector(${JSON.stringify(row(name))}).focus()`);
  await keyPress("Enter", 13);
  await caseReady(name);
  check(await page.eval('document.activeElement.id === "feedback-case" && document.querySelector("#feedback-list").getClientRects().length > 0'), "desktop: both panes present and focus moves to the detail");
  check(await page.eval(`["#feedback-list", "#feedback-detail"].every(pane => document.querySelector(pane).getBoundingClientRect().bottom <= innerHeight)`), "desktop: each pane scrolls within the window, the list beside the feedback");
  await page.click('a[data-zoom]');
  await page.waitFor('document.querySelector("#feedback-image img")?.naturalWidth === 390', "screenshot zoomed", 5000);
  await shot("feedback-zoom-desktop.png");
  await keyPress("Escape", 27);
  await page.waitFor('!document.querySelector("#feedback-image") && document.activeElement.hasAttribute("data-zoom")', "Escape closes zoom and restores focus", 5000);

  // The copy operation is observed with a fake clipboard, so it only handles the case number.
  await page.eval('Object.defineProperty(navigator, "clipboard", { value: { writeText: async text => { window.copiedCase = text; } } })');
  await page.click("#copy-feedback");
  check(await page.eval(`window.copiedCase === ${JSON.stringify(name)}`), "the clipboard receives just the case number");

  // An issue draft stays in its own case through other changes and warns before unloading.
  await page.type(issueInput, "1542");
  must(await hasDraft(), "a pending issue warns before leaving");
  await shot("feedback-draft-desktop.png");
  // A tick in the list stays too, while the list is the same (#1862).
  const tickOf = (id: string) => `ol.rows li:has(${row(id)}) [role="checkbox"]`;
  await page.click(tickOf(spam[0]!));
  await page.click(row(spam[0]!));
  await caseReady(spam[0]!);
  check(await page.eval(`!document.querySelector(${JSON.stringify(issueInput)}).value`), "the other case has its own empty draft");
  await page.click("#replied");
  await saved();
  await page.click(row(name));
  await caseReady(name);
  check(await page.eval(`document.querySelector(${JSON.stringify(issueInput)}).value === "1542"`), "returning to the first case restores its draft");
  check(await page.eval(`document.querySelector(${JSON.stringify(tickOf(spam[0]!))}).getAttribute("aria-checked") === "true"`), "the tick stays through other cases and saves");
  await page.click(tickOf(spam[0]!));
  check(await state(name) === undefined, "typing the number does not write the first case");
  await page.eval(`document.querySelector(${JSON.stringify(issueInput)}).focus()`);
  await keyPress("Enter", 13);
  await saved();
  check(!await hasDraft(), "submitting the draft removes the leave reminder");
  check(await page.eval(`!!document.querySelector('.marks a[href$="/1542"]')`), "saved issue is a GitHub link");
  await page.click("#state-done");
  await shown("#feedback-detail", feedbackCopy[7]!);
  check(await page.eval(`location.pathname === ${JSON.stringify(feedbackPath)} && !document.querySelector(${JSON.stringify(row(name))})`), "changing state removes the row from the filter and keeps the detail");
  check(JSON.stringify(await state(name)) === JSON.stringify({ state: "done", issues: [1542], replied: false }), "state save preserves the first issue");
  check(JSON.stringify(await state(spam[0]!)) === JSON.stringify({ state: "new", issues: [], replied: true }), "the second case keeps its own reply mark");

  // A temporary write failure keeps the detail and the attempted operation can be retried.
  await worker.failConnectionLog(true);
  try {
    await page.click("#replied");
    await shown("#feedback-save-status", feedbackCopy[21]!);
    await shot("feedback-error-desktop.png");
  } finally {
    await worker.failConnectionLog(false);
  }
  await page.click("#feedback-save-status button");
  await saved();
  check(await page.eval('document.querySelector("#replied").getAttribute("aria-checked") === "true"'), "retry saves the reply mark");

  await page.type(issueInput, "1543");
  await worker.failConnectionLog(true);
  try {
    await page.clickButton(feedbackCopy[15]!);
    await shown("#feedback-save-status", feedbackCopy[21]!);
  } finally {
    await worker.failConnectionLog(false);
  }
  await page.eval('window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))');
  check(await page.eval('!document.querySelector("#issue").value && !document.querySelector("#feedback-save-status button")') && !await hasDraft(), "leaving clears the unsent number and its retry even if the page is cached");

  // A failed screenshot can be retried from the open dialog.
  await page.send("Network.setCacheDisabled", { cacheDisabled: true });
  await worker.failConnectionLog("get");
  try {
    await page.click('a[data-zoom]');
    await shown("#feedback-image", feedbackCopy[29]!);
  } finally {
    await worker.failConnectionLog(false);
  }
  await page.click("#feedback-image .picture button");
  await page.waitFor('document.querySelector("#feedback-image img")?.naturalWidth === 390', "screenshot retry", 5000);
  await page.send("Network.setCacheDisabled", { cacheDisabled: false });
  await keyPress("Escape", 27);

  // 下一則, with the keyboard, in a short window brings the row of the feedback moved to into the list's view (#1862).
  await page.resize(DESKTOP, 420);
  await page.goto(`${ORIGIN}/admin/feedback?show=all`);
  await page.click("ol.rows li:first-child .row");
  await page.waitFor('!!document.querySelector("#feedback-detail").dataset.name', "the newest feedback", 5000);
  for (let n = 1; n < 5; n++) {
    await page.eval('document.querySelector("#feedback-detail .steps .step:last-child").focus()');
    await keyPress("Enter", 13);
    await page.waitFor(`document.querySelector("ol.rows li:nth-child(${n + 1}) .row[aria-current]") !== null`, `feedback ${n + 1} of the list`, 5000);
  }
  check(await page.eval(`(() => {
    const list = document.querySelector("#feedback-list").getBoundingClientRect();
    const current = document.querySelector(".row[aria-current]").closest("li").getBoundingClientRect();
    return current.top >= list.top && current.bottom <= list.bottom;
  })()`), "下一則 keeps the current row in the list's view");
  await shot("feedback-next-short.png");
  // A wide window puts the message and what is done with it side by side; a phone's, one under the other.
  for (const [w, beside] of [[1920, true], [PHONE, false]] as const) {
    await page.resize(w, 900);
    await page.waitFor(`innerWidth === ${w}`, `${w} wide`, 3000);
    check(await page.eval(`(() => {
      const message = document.querySelector("pre.message").getBoundingClientRect();
      const side = document.querySelector(".feedback-side").getBoundingClientRect();
      return ${beside} ? side.left >= message.right && side.top < message.bottom : side.top >= message.bottom;
    })()`), `${w}: the state ${beside ? "beside" : "under"} the message`);
    if (beside) await shot("feedback-case-wide.png");
  }

  // Phone: the case occupies the screen, then returns focus and scroll to the same row.
  await width(PHONE);
  await page.goto(`${ORIGIN}/admin/feedback?show=all`);
  await page.eval(`document.querySelector(${JSON.stringify(row(name))}).scrollIntoView({block: "center"})`);
  const scrollBefore = await page.eval<number>("scrollY");
  await page.click(row(name));
  await caseReady(name);
  check(await page.eval('!document.querySelector("#feedback-list").getClientRects().length && document.activeElement.id === "feedback-case"'), "phone: the detail occupies the workspace and receives focus");
  await shot("feedback-selected-phone.png");
  await page.click(".steps .back");
  await page.waitFor('!document.querySelector("#feedback-detail").dataset.name', "back to the filtered list", 5000);
  check(await page.eval(`document.activeElement.dataset.case === ${JSON.stringify(name)} && Math.abs(scrollY - ${scrollBefore}) <= 2`), "phone: back restores the original row and scroll");
  await page.click(row(name));
  await caseReady(name);
  await page.click("a[data-zoom]");
  await page.waitFor('!!document.querySelector("#feedback-image")', "phone screenshot opened", 5000);
  await page.eval("history.back()");
  await page.waitFor('!document.querySelector("#feedback-detail").dataset.name', "browser Back to the list", 5000);
  await page.waitFor(`!document.querySelector("#feedback-image") && document.activeElement.dataset.case === ${JSON.stringify(name)}`, "browser Back closes the screenshot and restores row focus", 5000);
  await page.click(row(name));
  await caseReady(name);

  // More actions reveals a confirmation. Leaving the checkbox unchecked preserves the case.
  await page.click("#feedback-detail summary");
  await page.clickButton(feedbackCopy[24]!);
  check(await page.eval(`location.pathname === ${JSON.stringify(feedbackPath)}`), "early deletion requires the confirmation checkbox");
  await shot("feedback-delete-phone.png");
  await page.click("#confirm-delete");
  await page.clickButton(feedbackCopy[24]!);
  await shown("#feedback-notice", feedbackCopy[26]!);
  check(await page.eval(`!document.querySelector(${JSON.stringify(row(name))}) && location.search === "?show=all"`), "deletion returns to the filtered list and removes the row");
  check(!(await worker.connectionLog()).some(o => o.key.startsWith(keyBase)), "the bucket holds nothing of the deleted case");

  // Existing batch and row actions still return to the list.
  const ofName = (id: string): string => `ol.rows li:has(.row[data-case="${id}"]) [role="checkbox"]`;
  await page.clickButton("把勾選的標成不處理");
  await shown("#feedback-notice", feedbackCopy[35]!);
  await page.click(ofName(spam[0]!));
  await page.click(ofName(spam[1]!));
  await shot("list-ticked-phone.png");
  await page.clickButton("把勾選的標成不處理");
  await shown("#feedback-list .said", "2 份標成「不處理」。");
  await shot("list-marked-phone.png");
  await page.click(`.marking[data-case="${spam[0]}"] button[value="pending"]`);
  await shown("#feedback-list .said", "1 份標成「待處理」。");
  check(await page.eval('document.activeElement.id === "feedback-title"'), "a row's button leaves focus on the list's title");
  const states = await Promise.all(spam.map(state));
  check(JSON.stringify(states) === JSON.stringify([{ state: "pending", issues: [], replied: true }, { state: "wontfix", issues: [], replied: false }]), "batch and single row actions keep other marks");

  // Check an upload, fix it in the same form, and lose the receipt after confirmation.
  const official = block("admin.md", "官方卡面上架與重新上架");
  const listingUrl = ORIGIN + "/admin/faces/list";
  await page.goto(facesUrl);
  await gridReady();
  await page.type('input[type="search"]', "範例");
  await loads(page, () => page.click('.catalog-title a'));
  const another = (): Promise<string> => page.eval<string>(`getComputedStyle(document.querySelector(".licence > .another")).display`);
  check((await another()) === "none", "nothing more is said of the licence that is chosen at first");
  // The colour of the words is asked, not assumed: the form is not sent while none is chosen.
  check(await page.eval<boolean>(`document.querySelector('#official-listing input[name="ink"]').matches(":invalid")`), "the form is not sent before the colour of the words is chosen");
  await page.click('[role=checkbox][value="sample"]');
  await page.type('input[name="name"]', "範例的卡面三");
  await page.type('input[name="code"]', "third");
  check((await page.eval<string>(`document.querySelector('input[name="credit"]').value`)) === "島民證明", "the form starts with the credit 島民證明");
  for (const [field, value] of [["ink", "light"], ["licence", "repository"]]) await page.click(`[role=radio][value="${value}"]`);
  const shade = 'select[name="shade"]';
  check((await page.eval<string>(`document.querySelector('${shade}').value`)) === "standard", "the form starts with the standard shade");
  await page.eval(`document.querySelector('${shade}').value = "deep"`);
  check((await another()) !== "none", "with another licence the form says once more that it never changes");
  const pick = async (file: string, bytes: Uint8Array): Promise<void> => {
    writeFileSync(join(out, file), bytes);
    const { root } = await page.send("DOM.getDocument");
    const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: 'input[name="picture"]' });
    await page.send("DOM.setFileInputFiles", { nodeId, files: [join(out, file)] });
  };
  await pick("small.png", await smallPicture());
  await page.clickButton(official[0]!);
  await page.waitFor('document.querySelector("input[name=picture]").getAttribute("aria-invalid") === "true"', "the picture is marked for correction", 10000);
  must((await page.text(".wrong")).includes("圖要是 2022 × 1276 像素。"), "a picture that is too small is refused, on the form");
  check(await page.eval('document.activeElement.matches("[role=alert]") && document.querySelector("input[name=picture]").files[0].name === "small.png"'), "failure receives focus and retains the file");
  // One larger than any form that is read whole: the browser still gets the page, though the Worker stopped reading.
  await pick("large.png", new Uint8Array(14 * 1024 * 1024));
  await page.clickButton(official[0]!);
  await page.waitFor('document.querySelector(".wrong")?.textContent.includes("圖檔超過 12 MB。")', "an oversized picture is refused", 10000);
  const typed = await page.eval<unknown>(`(() => { const f = new FormData(document.querySelector("form.sections")); return [...f].filter(([k]) => k !== "picture"); })()`);
  const want = [["category", "sample"], ["name", "範例的卡面三"], ["code", "third"], ["series", ""], ["credit", "島民證明"], ["credit_url", ""], ["ink", "light"], ["shade", "deep"], ["licence", "repository"]];
  check(JSON.stringify(typed) === JSON.stringify(want), "what was typed and chosen is there still", JSON.stringify(typed));
  for (const [w, which] of [[DESKTOP, "desktop"], [PHONE, "phone"]] as const) {
    await width(w);
    await lookHere(which, ["/admin/faces/list", "上架一張卡面", "卡面", "faces-refused"]);
  }
  await pick("dark.png", await darkPicture());
  await page.clickButton(official[0]!);
  await page.waitFor('!document.querySelector(".official-confirmation").hidden', "the checked proof card", 10000);
  check(await page.eval('document.activeElement.matches(".official-confirmation h2")'), "confirmation receives keyboard focus");
  check((await page.text(".official-confirmation")).includes("@alice") &&
    !(await worker.faces.now()).faces.some(face => face.code === "third"), "preview shows the sample and does not publish");
  for (const [w, which] of [[DESKTOP, "desktop"], [PHONE, "phone"]] as const) {
    await width(w);
    await lookHere(which, ["/admin/faces/list", "上架一張卡面", "卡面", "faces-confirm"]);
  }
  await page.clickButton(official[5]!);
  check(await page.eval('document.activeElement.matches("form button[type=submit]") && document.querySelector("input[name=picture]").files[0].name === "dark.png"'), "editing keeps the file and restores focus");
  await page.eval('document.querySelector("input[name=code]").value = "collision"');
  await page.clickButton(official[0]!);
  await page.waitFor('!document.querySelector(".official-confirmation").hidden', "preview with an available code", 10000);
  const competing = await worker.faces.list({
    code: "collision", name: "其他卡面", credit: "島民證明", creditUrl: "", ink: "light",
    shade: "deep", licence: "repository", designer: "official", series: null,
  }, ["official"], await darkPicture());
  must(competing.listed, "another window lists the same code first");
  await page.clickButton(official[3]!);
  await page.waitFor('document.querySelector("input[name=code]").getAttribute("aria-invalid") === "true"', "a code collision returns to editing", 10000);
  check(await page.eval('document.querySelector("input[name=picture]").files[0].name === "dark.png"'), "a code collision keeps the selected picture");
  await page.eval('document.querySelector("input[name=code]").value = "third"');
  await page.clickButton(official[0]!);
  await page.waitFor('!document.querySelector(".official-confirmation").hidden', "the checked proof card", 10000);
  await page.send("Fetch.enable", { patterns: [{ urlPattern: listingUrl, requestStage: "Response" }] });
  const requests = browser.requests;
  const beforeConfirmation = requests.length;
  await withCleanup(async () => {
    const lost = await page.during("Fetch.requestPaused", () => page.clickButton(official[3]!), 10000);
    await page.send("Fetch.failRequest", { requestId: lost.requestId, errorReason: "Failed" });
    await page.waitFor('!!document.querySelector(".wrong a[href$=third]")', "the link to verify the result", 10000);
    check(await page.eval('document.querySelector("[data-publish]").disabled'), "unknown result blocks resending");
    const listingRequests = requests.slice(beforeConfirmation).filter(request => request.url.startsWith(listingUrl));
    check(listingRequests.map(request => request.method).join(",") === "POST,GET",
      "a lost response is followed by a read of both lists");
    await shot("faces-uncertain-phone.png");
  }, async () => { await page.send("Fetch.disable"); });
  await loads(page, () => page.click('.wrong a'));
  await gridReady();
  await page.waitFor('!!document.querySelector("#details-panel")', "the listing reached the catalog", 5000);
  check((await page.text("#details-panel")).includes("範例的卡面三") && await page.eval('document.querySelector("input[type=search]").value === "範例"'), "the catalog verifies the listing and restores the search");
  const closeFace = () => page.clickButton(closePanel!);

  check((await worker.faces.now()).faces.find((f) => f.code === "third")?.shade === "deep", "the face is listed with the selected shade");

  // 停止提供, 恢復提供, 禁止使用 and 解除禁止 each open a page for confirmation.
  const unlisted = async (): Promise<boolean> => (await worker.faces.now()).faces.find((f) => f.code === "third")!.unlistedAt !== null;
  const stopped = async (): Promise<boolean> => (await worker.faces.now()).stopped.includes("third");
  const offering = () => loads(page, () => page.click('#details-panel a[href="/admin/faces/third/offering"]'));
  await offering();
  must((await page.text("h1")) === "停止提供「範例的卡面三」" && !(await stopped()), "停止提供 leads to a page that asks, and changes nothing", await page.text("body"));
  await loads(page, () => page.clickButton("確認停止提供"));
  await page.waitFor('!!document.querySelector("#details-panel")', "return to the stopped face", 5000);
  check(await stopped() && (await page.text("#details-panel")).includes("由維護者停止提供。"), "its button stops offering the face, and the details say so");
  await offering();
  await loads(page, () => page.clickButton("確認恢復提供"));
  await page.waitFor('!!document.querySelector("#details-panel")', "return to the offered face", 5000);
  check(!(await stopped()), "恢復提供 offers it again");
  await loads(page, () => page.click('#details-panel a[href="/admin/faces/third/ban"]'));
  must((await page.text("h1")) === "禁止使用「範例的卡面三」" && !(await unlisted()), "禁止使用 leads to a page that asks, and changes nothing", await page.text("body"));
  await loads(page, () => page.clickButton("確認禁止使用"));
  await page.waitFor('!!document.querySelector("#details-panel")', "return to the banned face", 5000);
  must(await unlisted(), "its button bans the face", await page.text("body"));
  await closeFace();
  check(await page.eval('document.querySelector("input[type=search]").value === "範例"'), "banning returns to the faces with the search kept");
  await page.eval('document.querySelector("[data-code=third]").scrollIntoView({block:"center"})');
  const liftPosition = await page.eval<number>("scrollY");
  await openFace("third");
  await loads(page, () => page.click('#details-panel a[href="/admin/faces/third/ban"]'));
  check(await unlisted() && await page.eval('!document.querySelector("input[name=category]")'), "existing categories are shown without requiring a new selection");
  for (const [w, which] of [[DESKTOP, "desktop"], [PHONE, "phone"]] as const) {
    await width(w);
    await lookHere(which, ["/admin/faces/third/ban", "解除禁止「範例的卡面三」", "卡面", "faces-unban-kept"]);
  }
  await loads(page, () => page.clickButton("確認解除禁止"));
  await page.waitFor('!!document.querySelector("#details-panel")', "return to the restored face", 5000);
  check(!(await unlisted()) && (await page.text("#details-panel")).includes("提供中"), "解除禁止 refreshes the details");
  await closeFace();
  check(await page.eval('document.querySelector("input[type=search]").value === "範例"') &&
    await page.eval("scrollY") === liftPosition &&
    await page.eval('document.activeElement.dataset.code === "third"'), "lifting a ban preserves search, scroll position and focus");

  // One local draft, even across categories and the independent row.
  const settingsUrl = ORIGIN + "/admin/face-settings";
  const messages = block("admin.md", "卡面與推薦列排列草稿");
  const placement = block("admin.md", "卡面與推薦列排列草稿", 1);
  const decisions = block("admin.md", "卡面與推薦列排列草稿", 2);
  const refreshed = decisions[1]!;
  const inSample = async (): Promise<readonly string[]> => (await worker.faces.now()).categories.find((c) => c.code === "sample")!.faces;
  // Tab changes restore the scroll position on the next frame. Let that finish
  // before the next mouse press and release can land on different elements.
  const waitForScroll = () => page.eval("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
  const clickAndWaitForScroll = async (selector: string) => {
    await page.click(selector);
    await waitForScroll();
  };
  const group = (code: string) => clickAndWaitForScroll(`[data-group="${code}"]`);
  const tick = (code: string) => page.click(`[data-place="${code}"] [role=checkbox]`);
  const waitMessage = (line: string) => page.waitFor(`document.querySelector("#arrangement").innerText.includes(${JSON.stringify(line)})`, line, 5000);
  const draftScreens = async (state: string) => {
    for (const w of [1440, 390]) {
      await width(w);
      await page.eval("window.scrollTo(0,0);Promise.all([...document.querySelectorAll('.places img')].map(i => i.decode())).then(() => true)");
      check(await sideways() === 0, `${state} at ${w} fits the viewport`);
      await shot(`arrange-${state}-${w}.png`);
    }
  };
  await worker.faces.setCategory("plants", "植物", 8, []);
  await worker.faces.setCategory("animals", "動物", 9, []);
  await page.goto(settingsUrl);
  await page.waitFor('!!document.querySelector("[data-place=more-5]")', "initial arrangement", 5000);
  check(await page.eval('document.querySelector(".placements input[type=search]").placeholder') === placement[3], "arrangement search label");
  const moveLabels = block("admin.md", "卡面與推薦列排列草稿", 3);
  const controls = await page.eval<string[]>('Array.from(document.querySelectorAll("[data-place=more-5] [data-slot=button]"), b => b.getAttribute("aria-label"))');
  const cardTitle = await page.text("[data-place=more-5] strong");
  check(controls.length === 2 && controls.every((text, i) => text === moveLabels[i]!.replace("{卡面名稱}", cardTitle)), "movement buttons identify their face");
  await page.resize(1440, 1250);
  const dragRow = async (from: string, to: string, after: boolean, options: { screen?: string; cancel?: boolean; hint?: string } = {}) => {
    const point = (selector: string, fraction: number) => page.eval<{ x: number; y: number }>(`(() => {
      const r = document.querySelector('${selector}').getBoundingClientRect();
      return { x: r.left + 14, y: r.top + r.height * ${fraction} };
    })()`);
    const start = await point(from, 0.5);
    const end = await point(to, after ? 0.8 : 0.2);
    const mouse = (type: string, x: number, y: number) =>
      page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    await mouse("mousePressed", start.x, start.y);
    await mouse("mouseMoved", start.x + 10, start.y);
    await mouse("mouseMoved", end.x, end.y);
    await mouse("mouseMoved", end.x + 1, end.y);
    await waitForScroll();
    if (options.hint) await waitMessage(options.hint);
    if (options.screen) await shot(`arrange-${options.screen}.png`);
    if (options.cancel) await page.send("Input.cancelDragging");
    await mouse("mouseReleased", end.x + 1, end.y);
    await waitForScroll();
  };
  const visibleOrder = () => page.eval<string>('Array.from(document.querySelectorAll("[data-place]"), item => item.dataset.place).join()');
  const groupOrder = () => page.eval<string>('Array.from(document.querySelectorAll("[data-group]"), item => item.dataset.group).join()');
  const initialGroups = await groupOrder();
  await waitMessage(placement[7]!);
  await shot("arrange-before.png");
  await dragRow("[data-group=animals]", "[data-group=sample]", false, { cancel: true, screen: "category-cancel" });
  check(await groupOrder() === initialGroups && await page.eval('document.querySelector("#save").disabled'), "cancelling leaves the draft untouched");
  await dragRow("[data-group=animals]", "[data-group=sample]", false);
  check((await groupOrder()).startsWith("animals,sample,"), "drag the last category to the front");
  await dragRow("[data-group=animals]", "[data-group=plants]", true);
  check(await groupOrder() === initialGroups, "drag back to the end before the independent row");
  await dragRow("[data-place=dark]", "[data-place=more-6]", false, { screen: "during" });
  check(await page.eval('document.querySelector("[data-place=more-6]").previousElementSibling.dataset.place === "dark"'), "drop above the target inserts before it");
  await dragRow("[data-place=dark]", "[data-place=third]", true);
  check((await visibleOrder()).endsWith("third,dark"), "drop below the final face");
  await dragRow("[data-place=dark]", "[data-place=more-4]", false);
  check(await page.eval('document.querySelector("#save").disabled'), "return to the first position without changing the draft");
  await width(390);
  const scrolled = await page.eval<number>('window.scrollTo(0, 180); window.scrollY');
  await page.eval('document.querySelector("[data-group=plants]").click()');
  await page.waitFor("scrollY === 0", "new category starts at the top", 3000);
  await group("sample");
  await page.waitFor(`scrollY === ${scrolled}`, "restore the previous category position", 3000);
  check(scrolled > 0, "switching categories returns to a scrolled list");
  const originalOrder = JSON.stringify(await inSample());
  const dirtyWarning = () => page.eval<boolean>('!window.dispatchEvent(new Event("beforeunload", {cancelable:true}))');
  await page.eval('document.querySelector("[data-place=more-5] [data-slot=button]").focus()');
  await keyPress("Enter", 13);
  check(await visibleOrder() === "dark,more-5,more-4,more-6,third", "keyboard moves past the visible face only");
  await page.waitFor('document.activeElement.closest("[data-place]")?.dataset.place === "more-5"', "keyboard focus follows the moved face", 5000);
  check(await dirtyWarning() && JSON.stringify(await inSample()) === originalOrder, "leaving warns before any changes are published");
  await page.resize(1440, 1250);
  await waitForScroll();
  await dragRow("[data-place=more-5]", "[data-place=more-4]", true);
  check(!await dirtyWarning(), "dragging back clears the change count");
  await dragRow("[data-place=more-6]", "[data-group=plants]", false, { screen: "join", hint: placement[16]!.replace("{分類名稱}", "植物") });
  await waitMessage(placement[17]!.replace("{分類名稱}", "植物"));
  await waitMessage(messages[0]!.replace("{項數}", "1"));
  check(await visibleOrder() === "more-6", "drop onto another category adds the face");
  await clickAndWaitForScroll("#discard");
  check(!await dirtyWarning() && (await worker.faces.now()).categories.find(c => c.code === "plants")!.faces.length === 0, "discard writes nothing");
  await group("sample");
  await tick("more-6");
  must(await page.eval('document.querySelector("[data-place=more-6] [role=checkbox]").getAttribute("aria-checked") === "true"'), "the face is checked after restoring the category position");
  await page.click("#apply-selection");
  await page.click("#save");
  await waitMessage(messages[4]!);
  check(JSON.stringify(await inSample()) === originalOrder, "an invalid final state leaves all categories in place");
  await clickAndWaitForScroll("#discard");
  await clickAndWaitForScroll("[data-place=more-5] [data-slot=button]");
  await group("");
  await clickAndWaitForScroll(".tabs button:last-child");
  await page.type(".placements input[type=search]", "more-");
  await tick("more-5");
  await tick("more-6");
  await draftScreens("ticked");
  await clickAndWaitForScroll("#apply-selection");
  await tick("dark");
  await page.click("#apply-selection");
  await group("plants");
  await clickAndWaitForScroll(".tabs button:last-child");
  await tick("more-6");
  await clickAndWaitForScroll("#apply-selection");
  await waitMessage(messages[0]!.replace("{項數}", "3"));
  await group("sample");
  await draftScreens("draft");
  await page.send("Network.setBlockedURLs", { urls: [settingsUrl + "/data"] });
  await page.click("#save");
  await waitMessage(messages[7]!);
  check(await dirtyWarning() && JSON.stringify((await worker.faces.now()).row) === '["dark"]', "network failure retains the draft");
  await page.send("Network.setBlockedURLs", { urls: [] });
  await worker.faces.addFaces("animals", ["more-6"]);
  await page.click("#save");
  await waitMessage(messages[5]!);
  await draftScreens("conflict");
  check((await page.text(".decisions")).includes("more-6") && JSON.stringify(await inSample()) === originalOrder, "conflict publishes no partial arrangement");
  await page.clickButton(decisions[10]!);
  await page.click("#save");
  await waitMessage(messages[8]!);
  check(!await dirtyWarning(), "a successful save removes the exit warning");
  check(JSON.stringify(await inSample()) === JSON.stringify(["dark", "light", "more-5", "more-4", "more-6", "third"]), "unlisted face retains its slot");
  const savedArrangement = await worker.faces.now();
  check(JSON.stringify(savedArrangement.row) === JSON.stringify(["more-5", "more-6"]), "recommendations are independent of the topic choice");
  check(savedArrangement.categories.find(c => c.code === "animals")!.faces.includes("more-6") &&
    !savedArrangement.categories.find(c => c.code === "plants")!.faces.length, "the selected topic wins");

  const categoryCopy = block("admin.md", "分類草稿");
  const addEmptyCategory = async (code: string, name: string) => {
    await page.clickButton(categoryCopy[0]!);
    await page.waitFor('document.activeElement.name === "code"', "new category code receives focus", 5000);
    await page.type('.category-edit [name="code"]', code);
    await page.type('.category-edit [name="name"]', name);
    await clickAndWaitForScroll('.category-edit button[type="submit"]');
    await page.waitFor(`document.activeElement.dataset.group === ${JSON.stringify(code)}`, "new category receives focus", 5000);
  };
  const addCategory = async () => {
    await addEmptyCategory("birds", "鳥類");
    await group("sample");
    await page.resize(1440, 1250);
    await dragRow("[data-place=more-6]", "[data-group=birds]", false);
    // Dropping onto a category also switches tabs and restores its scroll position.
    await waitForScroll();
  };
  await group("sample");
  await addCategory();
  check(await visibleOrder() === "more-6" && !(await worker.faces.now()).categories.some(c => c.code === "birds"), "new category accepts a card before publication");
  await clickAndWaitForScroll("#discard");
  check(!await page.eval('!!document.querySelector("[data-group=birds]")'), "discard removes the new category and its placements");
  await group("sample");
  await addCategory();
  const renameCategory = ".category-controls > button:first-child";
  check(await page.text(renameCategory) === categoryCopy[5], "category rename uses the reviewed label");
  await page.click(renameCategory);
  await page.waitFor('document.activeElement.name === "name"', "category rename receives focus", 5000);
  await page.eval('document.activeElement.select()');
  await page.send("Input.insertText", { text: "候鳥" });
  await keyPress("Enter", 13);
  await page.waitFor('document.querySelector(".placements h2").textContent === "候鳥"', "category draft rename", 5000);
  const categoryUp = categoryCopy[6]!.replace("{分類名稱}", "候鳥");
  await page.eval(`document.querySelector('button[aria-label=' + JSON.stringify(${JSON.stringify(categoryUp)}) + ']').focus()`);
  await keyPress("Enter", 13);
  await page.waitFor('document.activeElement.dataset.group === "birds"', "keyboard focus returns to moved category", 5000);
  await draftScreens("category-draft");
  await page.click("#save");
  await waitMessage(messages[8]!);
  const savedBirds = (await worker.faces.now()).categories;
  check(savedBirds.at(-2)?.code === "birds" && savedBirds.at(-2)?.name === "候鳥" && savedBirds.at(-2)?.faces[0] === "more-6", "category and card placement save in the selected order");
  await page.resize(1440, 1250);
  await group("sample");
  await dragRow("[data-group=animals]", "[data-group=official]", false, { screen: "category" });
  await dragRow("[data-place=third]", "[data-place=dark]", false);
  for (let step = 0; step < 2; step++) {
    await page.eval('document.querySelector("[data-place=more-5] button:last-child[data-slot=button]").focus()');
    await keyPress("Enter", 13);
    await waitForScroll();
  }
  await dragRow("[data-place=dark]", "[data-group=plants]", false);
  await waitMessage(placement[17]!.replace("{分類名稱}", "植物"));
  await shot("arrange-complete.png");
  const plantsUp = categoryCopy[6]!.replace("{分類名稱}", "植物");
  for (let step = 0; step < 2; step++) {
    await page.eval(`document.querySelector('button[aria-label=' + JSON.stringify(${JSON.stringify(plantsUp)}) + ']').focus()`);
    await keyPress("Enter", 13);
    await waitForScroll();
  }
  await page.click("#save");
  await waitMessage(messages[8]!);
  await page.goto(settingsUrl);
  await page.waitFor('!!document.querySelector("[data-place=third]")', "reopened arrangement", 5000);
  check((await groupOrder()).includes("animals,plants,official") && await visibleOrder() === "third,dark,more-4,more-6,more-5", "both orders and the source membership survive reopening");
  await dragRow("[data-place=dark]", "[data-group=plants]", false, { screen: "duplicate", hint: placement[18]!.replace("{分類名稱}", "植物") });
  await tick("dark");
  await tick("more-5");
  await dragRow("[data-place=dark]", "[data-group=sample]", false, { hint: placement[19]!.replace("{分類名稱}", "範例") });
  check(await page.eval('document.querySelector("#save").disabled'), "a duplicate drop creates no draft");
  await group("plants");
  check(await visibleOrder() === "dark", "the destination contains exactly one copy");
  await group("birds");
  await page.clickButton(categoryCopy[8]!);
  check((await page.text(".category-edit")).includes(categoryCopy[10]!) && (await page.text(".category-edit")).includes("more-6") &&
    await page.eval('document.querySelector(".category-edit [data-slot=button]").disabled'), "removal names the listed card and requires moving it out first");

  // The settings confirmed apart from the draft (#1550): each is checked, sent, told where it was asked, and sent again
  // after a lost answer; the draft is neither sent nor dropped, and saving or discarding it later undoes none of them.
  const [openTopic, closeTopic] = block("studio-topics.md", "分類和排列");
  const [, apartNote, cancelLabel, retryLabel] = block("admin.md", "投稿開關、預設卡面與系列");
  const topicCopy = block("admin.md", "投稿開關、預設卡面與系列", 1);
  const defaultCopy = block("admin.md", "投稿開關、預設卡面與系列", 2);
  const seriesCopy = block("admin.md", "投稿開關、預設卡面與系列", 3);
  const topicButton = "#topic-switch";
  const told = (line: string) => page.waitFor(`[...document.querySelectorAll(".setting-told")].some(e => e.innerText.includes(${JSON.stringify(line)}) && e.contains(document.activeElement))`, line, 5000);
  const focused = (what: string, on: string) => page.waitFor(on, what, 5000);
  const birdsOpen = async () => ((await (await worker.fetch("/__test/faces/topics")).json()) as { code: string }[]).some((t) => t.code === "birds");
  const blocked = (path: string) => page.send("Network.setBlockedURLs", { urls: [`${settingsUrl}/${path}`] });
  const unblocked = () => page.send("Network.setBlockedURLs", { urls: [] });
  const settingScreens = async (state: string, selector: string) => {
    for (const w of [1440, 390]) {
      await width(w);
      await page.eval(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "center" })`);
      check(await sideways() === 0, `${state} at ${w} fits the viewport`);
      await shot(`arrange-${state}-${w}.png`);
    }
    await width(1440);
  };
  const renameDraft = async (name: string) => {
    await page.click(renameCategory);
    await page.waitFor('document.activeElement.name === "name"', "category rename receives focus", 5000);
    await page.eval("document.activeElement.select()");
    await page.send("Input.insertText", { text: name });
    await keyPress("Enter", 13);
    await page.waitFor(`document.querySelector(".placements h2").textContent === ${JSON.stringify(name)}`, "category draft rename", 5000);
    // The editor moves the keyboard to the renamed category on the next frame: wait for it before pressing anything else.
    await page.waitFor('document.activeElement.dataset.group === "birds"', "focus returns to the renamed category", 5000);
  };
  // A category of the draft only has no switch.
  await page.clickButton(categoryCopy[0]!);
  await page.waitFor('document.activeElement.name === "code"', "new category code receives focus", 5000);
  await page.type('.category-edit [name="code"]', "fish");
  await page.type('.category-edit [name="name"]', "魚類");
  await clickAndWaitForScroll('.category-edit button[type="submit"]');
  check(await page.text(".topic-switch") === topicCopy[2] && !await page.eval(`!!document.querySelector("${topicButton}")`), "an unsaved category cannot be opened");
  await group("official");
  check(await page.text(".topic-switch") === topicCopy[3], "the official category is never a topic");
  await group("birds");
  await renameDraft("候鳥類");
  check(await page.text(".topic-switch p") === topicCopy[1] && await page.text(topicButton) === openTopic, "new categories start closed for submissions");
  // Cancelled: nothing is sent, and the keyboard is back on the switch.
  await page.click(topicButton);
  await focused("cancel has focus first", `document.activeElement.textContent === ${JSON.stringify(cancelLabel)}`);
  const asking = await page.text(".setting-check");
  check(asking.includes(topicCopy[4]!.replace("{分類名稱}", "候鳥")) && asking.includes(topicCopy[6]!), "the check names the saved category and says the draft's name is not shown yet", asking);
  await settingScreens("topic-check", ".topic-switch");
  await keyPress("Enter", 13);
  await focused("cancel returns to the switch", `document.activeElement.id === "topic-switch"`);
  check(!await birdsOpen(), "cancelling leaves the topic closed");
  // A lost answer: told so, and sent again.
  await page.click(topicButton);
  await blocked("category/submissions");
  await page.clickButton(topicCopy[7]!);
  await told(topicCopy[12]!);
  check(!await birdsOpen() && await dirtyWarning(), "a failure keeps the topic and the draft as they were");
  await unblocked();
  await page.clickButton(retryLabel!);
  await told(topicCopy[9]!.replace("{分類名稱}", "候鳥"));
  check(await birdsOpen() && await page.text(topicButton) === closeTopic, "sent again, the topic is open and the switch says so");
  check(await dirtyWarning() && await page.text(".placements h2") === "候鳥類", "opening a topic keeps the draft unsent");
  await settingScreens("topic-done", ".topic-switch");
  await page.click("#save");
  await waitMessage(messages[8]!);
  check(await birdsOpen() && (await worker.faces.now()).categories.some((c) => c.code === "birds" && c.name === "候鳥類") &&
    (await worker.faces.now()).categories.some((c) => c.code === "fish"), "saving the draft afterwards asks nothing and keeps the topic open");
  // Closed while the draft is not saved: the faces stay listed and in it, and discarding the draft does not reopen it.
  await renameDraft("候鳥");
  await page.click(topicButton);
  const closing = await page.text(".setting-check");
  check(closing.includes(topicCopy[5]!.replace("{分類名稱}", "候鳥類").replace("{張數}", "1")) && closing.includes(topicCopy[13]!), "closing says the listed faces stay and works in review choose again");
  await page.clickButton(topicCopy[8]!);
  await told(topicCopy[10]!.replace("{分類名稱}", "候鳥類"));
  check(!await birdsOpen() && await dirtyWarning(), "a topic is closed while the draft waits");
  await clickAndWaitForScroll("#discard");
  check(!await birdsOpen() && await page.text(topicButton) === openTopic && (await worker.faces.now()).faces.find((f) => f.code === "more-6")?.unlistedAt === null,
    "discarding the draft does not reopen the topic, and its face stays listed");

  // The default face and the series, beside the draft (a draft that differs from what is saved: 候鳥類 is).
  await renameDraft("候鳥");
  const firstDefault = (await worker.faces.now()).defaultFace;
  const chosen = (await worker.faces.now()).faces.find((f) => f.code === "more-5")!.name;
  await page.click("#other-settings summary");
  check((await page.text("#other-settings")).includes(apartNote!), "the settings say they leave the draft as it is");
  await page.clickButton(defaultCopy[5]!);
  await page.click('input[name="default-face"][value="more-5"]');
  const defaultCheck = await page.text(".default-pick");
  check(defaultCheck.includes(defaultCopy[7]!.replace("{卡面名稱}", chosen)) && defaultCheck.includes(defaultCopy[14]!) && defaultCheck.includes(defaultCopy[15]!),
    "the check says which proofs change, that the home page's card does too, and the cache");
  await settingScreens("default-check", ".default-pick");
  await blocked("default");
  await page.click("#confirm-default");
  await told(defaultCopy[13]!);
  check((await worker.faces.now()).defaultFace === firstDefault, "a failure keeps the default face");
  await unblocked();
  await page.clickButton(retryLabel!);
  await told(defaultCopy[10]!.replace("{卡面名稱}", chosen));
  check((await worker.faces.now()).defaultFace === "more-5" && await dirtyWarning(), "the default face is changed and the draft waits");
  check((await page.text("#default")).includes(defaultCopy[2]!.replace("{卡面名稱}", chosen)), "the section shows the new default");
  await page.clickButton(defaultCopy[5]!);
  await page.click('input[name="default-face"][value=""]');
  await page.clickButton(cancelLabel!);
  await focused("cancel returns to the default's button", `document.activeElement.textContent === ${JSON.stringify(defaultCopy[5])}`);
  check((await worker.faces.now()).defaultFace === "more-5", "cancelling keeps the default face");

  await page.clickButton(seriesCopy[4]!);
  await page.clickButton(cancelLabel!);
  await focused("cancel returns to the new series' button", `document.activeElement.textContent === ${JSON.stringify(seriesCopy[4])}`);
  await page.clickButton(seriesCopy[4]!);
  await focused("the new series' name has focus", 'document.activeElement.name === "name" && !!document.activeElement.closest(".series-edit")');
  await page.send("Input.insertText", { text: "測試系列" });
  // The public list file cannot be written: told so, and nothing is made.
  await worker.faces.failWrites("before");
  try {
    await page.clickButton(seriesCopy[7]!);
    await told(seriesCopy[13]!);
  } finally {
    await worker.faces.failWrites(false);
  }
  check((await page.text(".series-edit")).includes(seriesCopy[6]!), "the check says the name is public for good");
  await settingScreens("series-check", ".series-edit");
  await blocked("series");
  await page.clickButton(seriesCopy[7]!);
  await told(seriesCopy[14]!);
  check(!(await worker.faces.now()).series.some((x) => x.name === "測試系列"), "a failure makes no series");
  await unblocked();
  await page.clickButton(retryLabel!);
  await told(seriesCopy[9]!.replace("{系列名稱}", "測試系列"));
  const testSeries = (await worker.faces.now()).series.find((x) => x.name === "測試系列");
  must(testSeries !== undefined, "the series is made once it is sent again");
  await page.click(`[data-series="${testSeries!.code}"] .series-name button`);
  await focused("the series' name has focus", 'document.activeElement.name === "name"');
  await page.eval("document.activeElement.select()");
  await page.send("Input.insertText", { text: "測試系列二" });
  await page.clickButton(seriesCopy[8]!);
  await told(seriesCopy[10]!.replace("{系列名稱}", "測試系列二"));
  // A name another series has is not sent: making it would give that one back, naming one so would make two of a name.
  const seriesBefore = JSON.stringify((await worker.faces.now()).series);
  await page.click(`[data-series="${testSeries!.code}"] .series-name button`);
  await focused("the series' name has focus", 'document.activeElement.name === "name"');
  await page.eval("document.activeElement.select()");
  await page.send("Input.insertText", { text: "範例的系列" });
  await page.clickButton(seriesCopy[8]!);
  await told(seriesCopy[16]!);
  check(JSON.stringify((await worker.faces.now()).series) === seriesBefore, "a name another series has changes nothing");
  await page.clickButton(cancelLabel!);
  await focused("cancel returns to the series' button", `document.activeElement.closest("[data-series]")?.dataset.series === ${JSON.stringify(testSeries!.code)}`);
  check((await worker.faces.now()).series.find((x) => x.code === testSeries!.code)?.name === "測試系列二" && await dirtyWarning(), "the series is named again and the draft waits");
  await settingScreens("settings-done", "#series");
  await page.click("#save");
  await waitMessage(messages[8]!);
  check((await worker.faces.now()).defaultFace === "more-5" && (await worker.faces.now()).series.some((x) => x.name === "測試系列二"), "saving the draft keeps the default face and the series");
  must(await worker.faces.setDefault(firstDefault) === "done", "the default face is put back");

  // A face whose category was taken away while it was banned is lifted into one that is chosen first.
  must((await worker.faces.addFaces("empty", ["third"])) === "done" && (await worker.faces.dropFace("sample", "third")) === "done" && (await worker.faces.ban("third")) === "done", "a face that is only in the category to be taken away is banned");
  await page.goto(`${ORIGIN}/admin/face-settings`);
  await page.waitFor('!!document.querySelector("[data-group=empty]")', "arrangement loaded before removal", 5000);
  await group("empty");
  await page.clickButton(categoryCopy[8]!);
  const slot = categoryCopy[13]!.replace("{卡面名稱}", "範例的卡面三").replace("{卡面代號}", "third").replace("{位置}", "1");
  check((await page.text(".category-edit")).includes(categoryCopy[12]!) && (await page.text(".category-edit")).includes(slot), "removal shows the unlisted card and its saved slot");
  await draftScreens("category-removal");
  await page.clickButton(categoryCopy[15]!);
  check((await worker.faces.now()).categories.some(c => c.code === "empty"), "removal remains a draft until save");
  await page.click("#save");
  await waitMessage(messages[8]!);
  check(!(await worker.faces.now()).categories.some((c) => c.code === "empty"), "a category with no listed face is taken away");
  await page.goto(`${ORIGIN}/admin/faces`);
  await openFace("third");
  await loads(page, () => page.click('#details-panel a[href="/admin/faces/third/ban"]'));
  for (const [w, which] of [[DESKTOP, "desktop"], [PHONE, "phone"]] as const) {
    await width(w);
    await lookHere(which, ["/admin/faces/third/ban", "解除禁止「範例的卡面三」", "卡面", "faces-unban"]);
  }
  await page.click('input[name="category"][value="sample"]');
  await loads(page, () => page.clickButton("確認解除禁止"));
  check(!(await unlisted()) && (await inSample()).includes("third"), "with a category chosen the ban is lifted, in it");

  // Empty categories can be planned together. The public picker only lists those with a selectable face.
  const [pickerShown, pickerHidden, categoryUnsaved, pickerWillShow, pickerWillHide] = block("admin.md", "卡面選擇清單的分類狀態") as [string, string, string, string, string];
  const picker = async (): Promise<{ code: string; faces: string[] }[]> => {
    const response = await worker.fetch("/api/v1/faces");
    must(response.ok, "the shared card picker API responds");
    return (await response.json() as { categories: { code: string; faces: string[] }[] }).categories;
  };
  const saveDraft = async () => {
    await page.click("#save");
    await waitMessage(messages[8]!);
  };
  await page.goto(settingsUrl);
  await page.waitFor('!!document.querySelector(".placements")', "arrangement is ready", 5000);
  await addEmptyCategory("markets", "市場");
  await addEmptyCategory("trains", "火車");
  await waitMessage(categoryUnsaved);
  await waitMessage(pickerWillHide);
  await waitMessage(messages[0]!.replace("{項數}", "2"));
  await draftScreens("empty-category-draft");
  await saveDraft();
  await page.goto(settingsUrl);
  await page.waitFor('!!document.querySelector("[data-group=trains]")', "both empty categories survive reopening", 5000);
  await group("markets");
  await waitMessage(pickerHidden);
  await group("trains");
  await waitMessage(pickerHidden);
  check(!(await picker()).some(c => c.code === "markets" || c.code === "trains"), "the picker omits both saved empty categories");
  check((await page.text(".topic-switch")).includes(topicCopy[1]!), "saving an empty category leaves submissions closed");

  await page.click(renameCategory);
  await page.waitFor('document.activeElement.name === "name"', "saved empty category can be renamed", 5000);
  await page.eval("document.activeElement.select()");
  await page.send("Input.insertText", { text: "鐵道" });
  await keyPress("Enter", 13);
  await page.click(`button[aria-label='${categoryCopy[6]!.replace("{分類名稱}", "鐵道")}']`);
  await saveDraft();
  await page.goto(settingsUrl);
  await page.waitFor('!!document.querySelector("[data-group=trains]")', "renamed empty category survives reopening", 5000);
  const categoryOrder = (await groupOrder()).split(",");
  check(categoryOrder.includes("markets") && categoryOrder.indexOf("trains") < categoryOrder.indexOf("markets") &&
    (await page.text("[data-group=trains]")).includes("鐵道"), "the saved empty category keeps its new name and order");

  const pickInTrains = async () => (await picker()).find(c => c.code === "trains")?.faces.join();
  await group("trains");
  await clickAndWaitForScroll(".tabs button:last-child");
  await tick("more-6");
  await clickAndWaitForScroll("#apply-selection");
  await waitMessage(pickerHidden);
  await waitMessage(pickerWillShow);
  check(await pickInTrains() === undefined, "adding a card in the draft does not publish the category");
  await saveDraft();
  await waitMessage(pickerShown);
  check(await pickInTrains() === "more-6", "saving the first selectable card lists the category in the picker");

  must(await worker.faces.changeOffering("more-6", "stop") === "done", "the only face in the category stops being offered");
  await page.click("#refresh");
  await waitMessage(refreshed);
  await waitMessage(pickerHidden);
  check(await visibleOrder() === "more-6" && await pickInTrains() === undefined, "a stopped face remains in its category and the picker omits it");
  await draftScreens("empty-category-saved");
  must(await worker.faces.changeOffering("more-6", "resume") === "done", "the only face in the category is offered again");
  await page.click("#refresh");
  await waitMessage(pickerShown);
  await tick("more-6");
  await page.click("#apply-selection");
  await waitMessage(pickerShown);
  await waitMessage(pickerWillHide);
  check(await pickInTrains() === "more-6", "removing the last selectable card in the draft keeps the saved category in the picker");
  await saveDraft();
  await waitMessage(pickerHidden);
  check(await pickInTrains() === undefined, "saving the removal leaves the category editable and takes it out of the picker");

  // Patrol (#1551): two cases from a fake service, one of them reported in a feedback.
  const patrolCopy = block("admin.md", "作品巡查");
  const reportCopy = block("admin.md", "回饋提到的卡面");
  await patrol(worker, clock, (n) => n === "範例的卡面一" ? ["image", "name"] : n === "範例的卡面五" ? ["name"] : []);
  const reported = await send(clock, { message: "https://test.iamreal.tw/faces/dark\n\n範例的回報：卡面名稱和圖案不符。", client: "web" });
  const patrolUrl = `${ORIGIN}/admin/patrol`;
  const inView = (selector: string) => page.eval<boolean>(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; })()`);
  const displayed = (selector: string) => page.eval<boolean>(`!!document.querySelector(${JSON.stringify(selector)})?.offsetParent`);
  for (const [w, which] of [[DESKTOP, "desktop"], [PHONE, "phone"]] as const) {
    await look(w, which, ["/admin/patrol", "作品巡查", "作品巡查", "patrol"]);
    check((await page.text("main")).includes(patrolCopy[19]!), `${which}: the patrol says it is not running`);
    check(await page.eval<number>(`document.querySelectorAll("#patrol-list ol.rows > li").length`) === 2, `${which}: two pending cases`);
    // The keyboard reaches a case from the list, and the case is in sight with its details first.
    await page.eval(`document.querySelector('#case-dark a').focus()`);
    await loads(page, () => keyPress("Enter", 13));
    check(new URL(await page.eval<string>("location.href")).search === "?case=dark", `${which}: Enter opens the case`);
    check(await displayed("#patrol-case") && (await displayed("#patrol-list")) === (w === DESKTOP), `${which}: ${w === DESKTOP ? "the list stays beside the case" : "only the case is shown"}`);
    check((await page.text("#patrol-case")).includes(patrolCopy[25]!) && await inView("#patrol-case-title"), `${which}: the case is in sight`);
    // Chrome focuses the fragment's target after the load event: a Tab sent before it is overtaken.
    await page.waitFor('document.activeElement.id === "patrol-case"', `${which}: the focus moves to the case after the fragment navigation`, 5000);
    await keyPress("Tab", 9);
    await page.waitForFocus('#patrol-case a.back:focus-visible', `${which}: Tab goes on into the case`);
    check((await sideways()) === 0, `${which}: the case does not scroll sideways`);
    await page.eval(`Promise.all([...document.images].map((i) => { i.loading = "eager"; return i.decode(); })).then(() => 0)`);
    await shot(`patrol-case-${which}.png`);
    check(await page.eval<number>(`document.querySelector(".patrol-picture img").naturalWidth`) > 0, `${which}: the case shows its picture`);
    // To the face's details and back: the case is where it was.
    await loads(page, () => page.click('#patrol-case a[href="/admin/faces#face-dark"]'));
    await page.waitFor('!!document.querySelector("#details-panel")', "face details from the patrol", 5000);
    await page.eval("history.back()").catch(() => undefined);
    await page.waitFor('location.pathname === "/admin/patrol" && location.search === "?case=dark" && !!document.querySelector("#patrol-case-title")', "back to the case", 5000);
    check(await inView("#patrol-case-title"), `${which}: Back returns to the case in sight`);
    // Back to the list, at the row of the case.
    await loads(page, () => page.click("#patrol-case a.back"));
    check(await displayed("#case-dark") && await inView("#case-dark"), `${which}: the list returns at the case's row`);
  }
  // The related feedback, and from it to the case: the way back keeps the place.
  await width(DESKTOP);
  await page.goto(`${patrolUrl}?case=dark#patrol-case`);
  check((await page.text("#patrol-reports")).includes(patrolCopy[28]!) && !(await page.text("main")).includes("範例的回報"), "the case links its reports and shows none of their words");
  await loads(page, () => page.click(`#patrol-reports a[href^="/admin/feedback/${reported}"]`));
  await page.waitFor('!!document.querySelector("#face-report")', "the report's face", 5000);
  check(await page.eval<boolean>(`!!document.querySelector('#face-report a[href="/admin/faces#face-dark"]')`), "the report links the face's details");
  await loads(page, () => page.click('#face-report a[href="/admin/patrol?case=dark#patrol-case"]'));
  check((await page.text("#patrol-case-title")).includes("範例的卡面一"), "the report leads to its patrol case", await page.text("#patrol-case"));
  // A decision, then the same one again from the page as it was.
  await loads(page, () => page.clickButton(patrolCopy[13]!));
  check(new URL(await page.eval<string>("location.href")).search === "?case=dark" && (await page.text("#patrol-case")).includes(`${patrolCopy[3]}　${patrolCopy[13]}`), "the decision is shown on the case");
  check((await page.text("#patrol-list")).indexOf("範例的卡面一") > (await page.text("#patrol-list")).indexOf(patrolCopy[3]!), "the case moved under the results");
  await shot("patrol-resolved-desktop.png");
  check(!(await worker.faces.now()).faces.find((f) => f.code === "dark")!.unlistedAt, "a decision never unlists the face");
  await page.goto(`${patrolUrl}?case=more-5`);
  await worker.faces.ban("more-5");
  await loads(page, () => page.clickButton(patrolCopy[14]!));
  check((await page.text("main")).includes(patrolCopy[17]!), "a changed listing is said, not recorded");
  await shot("patrol-changed-desktop.png");

  await page.goto(`${patrolUrl}?case=dark#patrol-case`);
  must(await worker.faces.takedown("dark") === "done", "the face is taken down after its patrol link was rendered");
  await loads(page, () => page.click('#patrol-case a[href^="/admin/faces#"]'));
  await page.waitFor(showsUnlisted("dark"), "the patrol link still opens the now-unlisted face", 5000);
  await page.goto(`${ORIGIN}/admin/feedback/${reported}`);
  await page.waitFor('!!document.querySelector("#face-report")', "the report about the now-unlisted face", 5000);
  await loads(page, () => page.click('#face-report a[href^="/admin/faces#"]'));
  await page.waitFor(showsUnlisted("dark"), "the feedback link opens the unlisted face", 5000);
  await page.clickButton(closePanel!);
  await panelClosed();
  check(!(await gridCodes()).split(",").includes("dark"), "closing from feedback leaves the taken-down face hidden");

  // Inspect both switches, the confirmation, and the resulting public file.
  const switchPage = `${ORIGIN}/admin/card-proofs`;
  const warn = block("admin.md", "過卡警示");
  const review = block("admin.md", "過卡核對");
  const issue = block("admin.md", "過卡變更未確認");
  const paused = async () => (await (await worker.fetch("/api/v1/config")).json()) as { paused: boolean; pause_reason?: string };
  const captureSwitch = async (file: string) => {
    for (const [w, which] of sizes) {
      await width(w);
      check((await sideways()) === 0, which + ": " + file + " fits");
      await shot(`switch-${file}-${which}.png`);
    }
  };
  const cardProofsBeyondWindow = (): Promise<number> =>
    page.eval<number>(`[...document.querySelectorAll('.side a[href="/admin/card-proofs"]')].find(a => a.getClientRects().length).getBoundingClientRect().right - document.documentElement.clientWidth`);
  const switchActions = {
    pause: { section: "pause", start: review[0]!, confirm: review[3]! },
    change: { section: "change-reason", start: review[1]!, confirm: review[4]! },
    resume: { section: "resume", start: review[2]!, confirm: review[5]! },
  };
  const previewTurn = async (action: keyof typeof switchActions, reason: string) => {
    const { section, start, confirm } = switchActions[action];
    if (action === "change") await page.eval('document.querySelector("#change-reason select").value = "proof_untrusted"');
    await page.type(`#${section} input[name="reason"]`, reason);
    await loads(page, () => page.clickButton(start));
    must(await page.text("h1") === confirm, "opens the right confirmation", await page.text("main"));
    check((await page.text(".switch-reason")) === reason && (await page.text(".switch-check")).includes(review[8]!), "review shows the public reason and the limit on editing");
    await page.waitFor('document.activeElement.matches(".switch-check form a[href]")', "cancel has focus first", 5000);
  };
  const commitTurn = async () => {
    await keyPress("Tab", 9);
    await page.waitForFocus(".switch-check button:focus-visible", "Tab reaches confirm");
    await loads(page, () => keyPress("Enter", 13));
  };
  await width(1440);
  await page.goto(switchPage);
  await previewTurn("pause", "測試取消。");
  await loads(page, () => keyPress("Enter", 13));
  await page.waitFor('document.activeElement.id === "pause"', "return to the original action", 5000);
  check(!(await paused()).paused, "cancelling leaves the switch unchanged");
  await page.goto(switchPage);
  await captureSwitch("ready");
  const refreshSwitch = block("admin.md", "過卡開關")[6]!;
  const switchRequests = browser.requests;
  const recheckSwitch = async (device: string) => {
    const before = await paused();
    const from = switchRequests.length;
    await loads(page, () => page.clickButton(refreshSwitch));
    const rechecked = switchRequests.slice(from).some(req => req.method === "GET" && new URL(req.url).pathname === "/admin/card-proofs");
    check(rechecked && JSON.stringify(await paused()) === JSON.stringify(before), `${device}: rechecking leaves the switch unchanged`);
  };
  for (const [w, device] of workAreaSizes) {
    await width(w);
    await recheckSwitch(device);
    check(await page.eval<boolean>(`(() => {
      const refresh = document.querySelector('form[method=get][action="/admin/card-proofs"] button');
      const status = refresh.closest('section').getBoundingClientRect();
      const log = refresh.closest('section').nextElementSibling.getBoundingClientRect();
      const action = document.querySelector('#pause').getBoundingClientRect();
      return log.top - refresh.getBoundingClientRect().bottom >= 16 && (${w === PHONE}
        ? action.top - log.bottom >= 16
        : action.top === status.top && action.left > status.right);
    })()`), `${device}: switch status, public log and action have room for comparison`);
    await shot(`switch-layout-${device}.png`);
    if (device === "wide") await checkActionContrast('form[method="get"][action="/admin/card-proofs"] button', refreshSwitch);
  }
  for (const [action, reason] of [["pause", "獨立驗證沒有通過，先停下來查。"], ["change", "測試更改原因。"], ["resume", "查完了。"]] as const) {
    if (action === "resume") {
      await worker.setSettings({ CARD_PROOFS_PAUSED: "true" });
      await page.goto(switchPage);
    }
    await previewTurn(action, reason);
    if (action === "resume") check((await page.text(".switch-check")).includes(warn[7]!), "resuming just one switch still leaves a stop");
    await captureSwitch(action);
    if (action === "change") await width(1440);
    await commitTurn();
    const at = await page.eval<string>("location.href");
    const after = warn[0]!;
    must(at === switchPage + "#status" && (await page.text("h1")) === after, action + ": the result re-reads both switches", `${at}: ${await page.text("body")}`);
    await page.waitFor('document.activeElement.id === "status"', "focus moves to the result after the fragment navigation", 5000);
    check(await page.eval('document.activeElement.getBoundingClientRect().bottom <= innerHeight'), "the focused status is in view");
    check((await paused()).paused, "visitor requests are paused");
    if (action === "change") check((await paused()).pause_reason === "proof_untrusted", "the new incident category is effective");
    if (action === "resume") {
      check((await page.text(".switches")).includes(warn[7]!), "the other stop is visible after resume");
      await captureSwitch("other-stop");
    }
    if (action === "pause") {
      await recheckSwitch("while stopped");
      for (const [w, which] of [[DESKTOP, "desktop"], [PHONE, "phone"]] as const) {
        await look(w, which, ["/admin/", "總覽", "總覽", "overview-paused"]);
        check((await page.text(".tiles .stopped")).includes(reason), `${which}: the overview says why`, await page.text(".tiles"));
        // The item that says it is in sight on a phone too, without scrolling the row.
        const right = await cardProofsBeyondWindow();
        check(right <= 0, `${which}: the sidebar's 過卡 is in sight`, `${right} px beyond the window`);
        await look(w, which, ["/admin/card-proofs", after, "過卡", "card-proofs-paused"]);
      }
      for (const [w, which] of sizes) {
        await look(w, which, ["/admin/", "總覽", "總覽", "overview-stopped"]);
      }
      await page.goto(`${ORIGIN}/admin/`);
      await page.click(".side .menu");
      const sidebar = await page.text(".side");
      check(sidebar.includes("審核") && sidebar.includes("收到時間"), "phone: the sidebar includes the review counts and received time", sidebar);
      const right = await cardProofsBeyondWindow();
      check(right <= 0, "phone: the sidebar's 過卡 is in sight with review counts", `${right} px beyond the window`);
      check((await sideways()) === 0, "phone: the overview with review counts does not scroll sideways", String(await sideways()));
      await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 180, deviceScaleFactor: 1, mobile: false });
      await page.goto(`${ORIGIN}/admin/feedback?show=all`);
      check(await page.eval(`(() => {
        const button = document.querySelector("#ticked button");
        const pane = document.querySelector("#feedback-list");
        pane.scrollTop = pane.scrollHeight;
        const r = button.getBoundingClientRect();
        return pane.scrollTop > 0 && r.top >= 0 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === button;
      })()`), "the stop warning leaves the pinned feedback action clickable after scrolling");
      await width(PHONE);
      await page.goto(`${ORIGIN}/admin/feedback`);
      await captureSwitch("warning");
      await loads(page, () => page.click(".switch-alert a"));
      await captureSwitch("stopped");
    }
  }
  const file = (await worker.files()).find((f) => f.key === "card-proof-pauses.jsonl");
  const lines = file === undefined ? [] : new TextDecoder().decode(file.bytes).trim().split("\n").map((l) => (JSON.parse(l) as { action: string; reason: string }));
  check(JSON.stringify(lines.map((l) => [l.action, l.reason])) === JSON.stringify([["pause", "獨立驗證沒有通過，先停下來查。"], ["change_reason", "測試更改原因。"], ["resume", "查完了。"]]), "the public file has a line for each", JSON.stringify(lines));
  await worker.setSettings({});
  await page.goto(switchPage);
  await worker.failCardProofsSwitchWrites("before");
  try {
    await previewTurn("pause", "測試未寫入。");
    await commitTurn();
    check((await page.text("main")).includes(issue[1]!) && await page.eval('!document.querySelector("form[method=post]")'), "recheck is required after failure");
    await captureSwitch("failed");
  } finally {
    await worker.failCardProofsSwitchWrites(false);
  }
  check(!(await paused()).paused, "a failed append never turns the switch");
  await worker.overloadCardProofsSwitch(true);
  try {
    await page.goto(switchPage);
    await captureSwitch("unknown");
    check((await page.text("h1")) === warn[3], "unknown is not normal");
  } finally {
    await worker.overloadCardProofsSwitch(false);
  }
  await loads(page, () => page.click(".switches form[method=get] button"));
  check((await page.text("h1")) === warn[2] && await page.eval('!!document.querySelector("#pause")'), "refreshing on the same page reads the recovered switch");
  // The lookup never leaves the admin. Start with a declaration without a setting.
  await worker.setVerifier("stand-in");
  await pagesWorld(worker, "2026-11-20", [r("2026-11-20", cardStarting(CARD_A), "threads:alice")]);
  await worker.setAccessCerts(certsOf(key));
  const assertion = await accessJwt(key, maintainerClaims(START));
  await page.send("Network.setExtraHTTPHeaders", { headers: { "Cf-Access-Jwt-Assertion": assertion } });
  const start = browser.requests.length;
  const list = block("admin.md", "帳號顯示管理");
  const panel = block("admin.md", "帳號顯示管理", 1);
  const copyOf = async (selector: string, words: readonly string[]) => {
    const text = await page.eval<string[]>(`Array.from(document.querySelectorAll(${JSON.stringify(selector)}), el => el.textContent.trim())`);
    check(JSON.stringify(text) === JSON.stringify(words), selector + " matches design/copy", text.join(", "));
  };
  const expectPanel = async (line: string) => {
    await page.waitFor(`document.querySelector("#account-panel")?.innerText.includes(${JSON.stringify(line)})`, line, 5000);
    check((await sideways()) === 0, "the panel fits the viewport");
  };
  const accounts = ORIGIN + "/admin/accounts";
  await width(1440);
  await page.send("Network.setBlockedURLs", { urls: [accounts + "/data"] });
  await page.goto(accounts);
  await page.waitFor(`document.querySelector(".failure")?.innerText.includes(${JSON.stringify(list[15])})`, "list error", 5000);
  check((await page.text(".failure button")) === list[16], "list failure offers a retry");
  await page.send("Network.setBlockedURLs", { urls: [] });
  await page.click(".failure button");
  await page.waitFor('!!document.querySelector(".empty")', "the empty settings list", 5000);
  check((await page.text()).includes(list[12]!), "the active list starts empty");
  check(await page.eval('document.activeElement.matches(".list-title h2")'), "retry keeps the list heading focused");
  check((await page.text("form")).includes(list[3]!) && await page.eval("document.querySelector('#username').placeholder") === list[1], "search gives an example and explains the format check");
  await copyOf("form label, .search button, .list-title h2", [list[0]!, list[2]!, list[8]!]);
  await copyOf("select option", list.slice(5, 8));
  check(await page.eval('document.querySelector("select").getAttribute("aria-label")') === list[4], "the filter is labelled");
  await page.type("#username", "@alice");
  await page.click(".search button");
  await expectPanel(panel[1]!);
  check((await page.text("#account-panel")).includes(CARD_A), "an unset account lists its visible proof");
  check((await page.text("#account-panel")).includes(panel[7]!), "the panel explains the cache delay");
  await shot("accounts-unset-desktop.png");
  // At an ordinary desktop's width and a wide one, the panel is beside the search and the list, and covers neither (#1862).
  for (const w of [DESKTOP, 1920]) {
    await width(w);
    await page.waitFor(`innerWidth === ${w}`, `${w} wide`, 3000);
    check(await page.eval(`(() => {
      const panel = document.querySelector("#account-panel");
      const left = panel.getBoundingClientRect().left;
      return !panel.hasAttribute("aria-modal") && [".search button", ".list-title select", ".empty"].every(s => document.querySelector(s).getBoundingClientRect().right <= left);
    })()`), `${w}: the account panel covers none of the list`);
    await shot(`accounts-beside-${w}.png`);
  }
  await width(1440);
  await keyPress("Escape", 27);
  await page.waitForFocus("#username", "Escape returns focus to the search field");

  const choices = block("admin.md", "變更帳號的顯示設定");
  const done = block("admin.md", "變更帳號的顯示設定", 1);
  const warnings = block("admin.md", "變更帳號的顯示設定", 2);
  const recheck = block("admin.md", "變更帳號的顯示設定", 5);
  const choose = async (value: string) => {
    await page.click('[role=radio][value="' + value + '"]');
    await expectPanel(choices[2]!);
    check(await page.eval('document.querySelector(".confirm [data-slot=button]").disabled && !(document.querySelector(".confirm [role=checkbox]").getAttribute("aria-checked") === "true")'), "each choice needs a new confirmation");
  };
  const confirmChoice = async () => {
    await page.click(".confirm [role=checkbox]");
    await page.click(".confirm [data-slot=button]");
  };
  const actions = workspace(worker, ORIGIN, { "Cf-Access-Jwt-Assertion": assertion, Origin: ORIGIN });
  const one = block("admin.md", "指定一張");
  const approved = block("admin.md", "指定一張", 1).join("\n").replaceAll("https://iamreal.tw", "https://test.iamreal.tw");
  const proof = async (text: string) => {
    await page.eval('document.querySelector("input[name=only]").select()');
    await page.send("Input.insertText", { text });
  };
  const pickProof = async (text: string) => {
    check(await page.eval('!document.querySelector("input[name=only]")'), "the proof field starts hidden");
    await page.click("[role=radio][value=only]");
    await expectPanel(one[0]!);
    check(await page.eval('document.activeElement.name === "only"'), "focus moves to the proof field");
    check(await page.eval('document.activeElement.offsetHeight === (innerWidth < 760 ? 44 : 34)'), "proof input uses the tool control height");
    await proof(text);
  };
  const reply = async () => page.eval<string>('document.querySelector("#account-panel textarea").value');
  for (const [w, device] of [[1440, "desktop"], [390, "phone"]] as const) {
    await width(w);
    await page.click(".search button");
    await expectPanel(panel[1]!);
    await pickProof("https://example.com/p/" + CARD_A);
    await expectPanel(one[1]!);
    await proof("https://iamreal.tw/p/" + CARD_A);
    if (w === 1440) {
      // The panel is the same component either side of the width where it starts to cover the list (accounts.tsx, Panel).
      const kept = `document.querySelector("input[name=only]")?.value === ${JSON.stringify("https://iamreal.tw/p/" + CARD_A)}`;
      await width(900);
      await page.waitFor(`document.querySelector("#account-panel").getAttribute("aria-modal") === "true" && document.querySelector("main").closest("[inert]") !== null`, "a modal panel", 5000);
      check(await page.eval(kept), "narrowing the window keeps the request and makes the panel modal");
      await width(1440);
      await page.waitFor('!document.querySelector("#account-panel").hasAttribute("aria-modal") && !document.querySelector("[inert]")', "the panel beside the list", 5000);
      check(await page.eval(kept), "widening it keeps the request beside the list");
    }
    await expectPanel(one[6]!);
    await expectPanel(one[4]!);
    await expectPanel(one[5]!);
    await page.click(".confirm [role=checkbox]");
    await proof(CARD_B);
    await expectPanel(one[2]!);
    check(await page.eval('!document.querySelector(".confirm, .receipt")'), "a missing proof cancels confirmation");
    await proof(w === 390 ? CARD_A : "https://iamreal.tw/p/" + CARD_A);
    await expectPanel(one[6]!);
    check(await page.eval('document.querySelector(".confirm [data-slot=button]").disabled'), "editing the target resets confirmation");
    await shot(`only-preview-${device}.png`);
    if (w === 390) {
      await page.send("Network.setBlockedURLs", { urls: [accounts + "/data"] });
      await confirmChoice();
      await expectPanel(warnings[5]!);
      check(await page.eval('!document.querySelector(".confirm, .receipt") && document.querySelector("input[name=only]").value') === CARD_A,
        "an unknown result keeps the proof without offering submission or copy");
      await shot("only-offline-phone.png");
      await page.send("Network.setBlockedURLs", { urls: [] });
      await page.clickButton(warnings[6]!);
      await expectPanel(warnings[8]!);
    }
    await confirmChoice();
    await expectPanel(done[0]!);
    check(await reply() === approved, "the approved reply links to both pages on the test site");
    await shot(`only-saved-${device}.png`);
    await keyPress("Escape", 27);
    check((await page.text("button.columns")).includes(one[7]!), "the list keeps the manual source");
    if (w === 1440) {
      must((await actions.change({ username: "alice", choice: "clear" })).ok, "reset the selection for the phone");
      await page.goto(accounts);
      await page.type("#username", "@alice");
    }
  }
  const filter = async (value: string) => page.eval(`(() => {
    const select = document.querySelector("select");
    select.value = "${value}";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  for (const [w, device] of [[1440, "desktop"], [390, "phone"]] as const) {
    await width(w);
    await page.goto(accounts);
    await page.waitFor('!!document.querySelector("button.columns")', "the active account", 5000);
    if (w === 390) {
      await page.click(".side .menu");
      check((await page.text(".side")).includes(block("admin.md", "分組導覽")[4]!), "phone: expand navigation");
      await shot("accounts-menu-phone.png");
      await page.click(".side .close-menu");
    }
    await filter("none");
    check((await page.text()).includes(list[13]!), "filter excludes the single selection");
    await filter("only");
    if (w === 1440) await copyOf("div.columns span", list.slice(9, 12));
    await shot(`accounts-list-${device}.png`);
    await page.eval('document.querySelector("button.columns").focus()');
    await keyPress("Enter", 13);
    await expectPanel(panel[2]!);
    await page.waitForFocus("#account-title", "focus moves to the panel heading");
    await copyOf("#account-panel header button, #account-panel dt, #account-panel section h2", [panel[0]!, list[10]!, panel[2]!, list[11]!, panel[3]!]);
    const body = await page.text("#account-panel");
    check(body.includes(list[7]!), "the panel names the single selection");
    check(body.split(CARD_A).length === 3 && body.includes("2026-11-20") && body.includes(panel[4]!.replace("{count}", "1")), "the selection and visible proofs are separate", body);
    if (w === 390) check(await page.text("#account-panel .environment") === await page.text(".side .environment"), "phone: the open panel identifies the environment");
    await shot(`accounts-detail-${device}.png`);
    await page.click("#account-panel header button");
    check(await page.eval('document.activeElement.matches("button.columns") && document.querySelector("select").value === "only"'), "closing restores the row and preserves the filter");
    if (w === 1440) {
      await page.click("button.columns");
      await expectPanel(panel[2]!);
    }
    await worker.overloadProofLog(true);
    await page.click("button.columns");
    await expectPanel(panel[6]!);
    check(!(await page.text("#account-panel")).includes(panel[5]!), "read failure does not say zero proofs");
    await shot(`accounts-error-${device}.png`);
    await worker.overloadProofLog(false);
    await page.click(".failure button");
    await expectPanel(panel[2]!);
    check(await page.eval('document.activeElement.id === "account-title"'), "retry keeps keyboard focus in the panel");
    await keyPress("Escape", 27);
    await page.waitForFocus("button.columns", "Escape after retry returns to the row");
    // A short viewport puts the trigger below the fold even with one fixture.
    await page.send("Emulation.setDeviceMetricsOverride", { width: w, height: 280, deviceScaleFactor: 1, mobile: w < 600 });
    const offset = () => page.eval<number>('window.scrollY + document.querySelector(".workspace").scrollTop');
    await page.eval('document.querySelector("button.columns").focus(); document.querySelector("button.columns").scrollIntoView({block:"center"})');
    const top = await offset();
    await keyPress("Enter", 13);
    await expectPanel(panel[2]!);
    await keyPress("Escape", 27);
    check(top > 0 && await offset() === top, device + ": return to the same scroll position", top + " / " + await offset());
  }
  await width(1440);
  // Switch from a valid, maximum-length name with no records to the active row.
  await page.type("#username", "a".repeat(30));
  await page.click(".search button");
  await expectPanel(panel[5]!);
  await page.click("button.columns");
  await expectPanel(panel[2]!);
  check(await page.text("#account-title") === "@alice" && await page.eval('document.activeElement.id === "account-title"'), "switch accounts without closing the panel");
  await page.eval('document.querySelector("#username").select()');
  await page.send("Input.insertText", { text: "<img src=x>" });
  await page.click(".search button");
  await expectPanel(list[17]!);
  check(await page.eval('!document.querySelector("#account-panel img") && document.querySelector("#account-panel").textContent.includes("<img src=x>")'), "input remains plain text");
  await page.click("button.columns");
  await expectPanel(panel[2]!);
  check(await page.eval('document.activeElement.id === "account-title" && !document.querySelector("#account-panel").textContent.includes("<img")'), "switching from search to the row replaces the panel and focuses it");
  await keyPress("Escape", 27);
  await page.waitForFocus("button.columns", "after switching, Escape returns to the latest row");
  // An earlier selection remains valid even when that proof no longer lists the account.
  await pagesWorld(worker, "2026-11-20", []);
  await worker.setAccessCerts(certsOf(key));
  await page.click("button.columns");
  await expectPanel(panel[5]!);
  await page.click('[role=radio][value="none"]');
  await expectPanel(recheck[0]!);
  await pagesWorld(worker, "2026-11-20", [r("2026-11-20", cardStarting(CARD_A), "threads:alice")]);
  await worker.setAccessCerts(certsOf(key));
  must((await actions.change({ username: "alice", choice: "none" })).ok, "hide every proof");
  await page.goto(accounts);
  await page.waitFor('!!document.querySelector("button.columns")', "the changed setting", 5000);
  await page.click("button.columns");
  await expectPanel(panel[5]!);
  check((await page.text("#account-panel")).includes(list[6]!), "a setting remains visible even with zero proofs");
  await shot("accounts-none-desktop.png");
  for (const [w, device] of [[1440, "desktop"], [390, "phone"]] as const) {
    await width(w);
    await page.goto(accounts);
    await page.waitFor('!!document.querySelector("button.columns")', "active selection", 5000);
    await page.click("button.columns");
    await expectPanel(panel[5]!);
    await choose("clear");
    check((await page.text("#account-panel")).includes(choices[6]!), "restoring shows the actual proof");
    const visibleCopy = async (words: readonly string[]) => {
      const text = await page.text("#account-panel");
      for (const word of words) check(text.includes(word.replace("{username}", "alice")), "display request copy: " + word);
    };
    await visibleCopy([choices[0]!, choices[1]!, choices[3]!, choices[4]!, choices[9]!, choices[13]!, choices[15]!, choices[16]!, choices[18]!]);
    await shot(`restore-preview-${device}.png`);
    if (w === 1440) {
      await page.send("Network.setBlockedURLs", { urls: [accounts + "/data"] });
      await confirmChoice();
      await expectPanel(warnings[5]!);
      check(await page.eval('!document.querySelector(".confirm")'), "an unknown outcome requires a read before retry");
      await shot("restore-offline-desktop.png");
      await page.send("Network.setBlockedURLs", { urls: [] });
      await page.clickButton(warnings[6]!);
      await expectPanel(warnings[8]!);
      check(await page.eval('document.querySelector(".confirm [data-slot=button]").disabled'), "the fresh state requires confirmation");
    }
    await confirmChoice();
    await expectPanel(done[0]!);
    check(await reply() === block("admin.md", "變更帳號的顯示設定", 4).join("\n").replace("https://iamreal.tw", "https://test.iamreal.tw"), "the approved restore reply uses the test site");
    await visibleCopy(done.slice(1, 2).concat(done.slice(3, 7)));
    await shot(`restore-saved-${device}.png`);
    check(await page.eval('document.querySelector(".receipt a").href') === "https://test.iamreal.tw/threads/@alice", "the receipt links to the current site");
    await page.click(".receipt button");
    await page.waitFor(`document.querySelector(".receipt [role=status]")?.innerText.length > 0`, "copy feedback", 5000);
    check([done[7], done[8]].includes(await page.text(".receipt [role=status]")), "copy is manual, with a fallback");
    await keyPress("Escape", 27);
    await page.waitForFocus(".list-title h2", "focus returns to the list when the row disappears");
    await page.type("#username", "@alice");
    await page.click(".search button");
    await expectPanel(panel[1]!);
    await choose("none");
    await visibleCopy([choices[5]!, choices[8]!, choices[11]!, choices[14]!, choices[17]!]);
    await shot(`hide-preview-${device}.png`);
    const fault = (body: string) => worker.fetch("/__test/display-stops/fail-writes", { method: "PUT", body });
    if (w === 1440) {
      await fault("before");
      await confirmChoice();
      await expectPanel(warnings[3]!);
      check(await page.eval('document.querySelector("[role=radio][value=none]").getAttribute("aria-checked") === "true" && !(document.querySelector(".confirm [role=checkbox]").getAttribute("aria-checked") === "true")'), "failed write keeps the choice");
      await fault("owner-settings");
    }
    await confirmChoice();
    await expectPanel(done[0]!);
    check(await reply() === block("admin.md", "變更帳號的顯示設定", 3).join("\n").replace("https://iamreal.tw", "https://test.iamreal.tw"), "the approved hide reply uses the test site");
    await expectPanel(done[w === 1440 ? 2 : 1]!);
    await fault("none");
    await shot(`hide-saved-${device}.png`);
    await keyPress("Escape", 27);
    await page.waitForFocus("#username", "saving preserves search focus");
    check(await page.eval('document.querySelector("#username").value === "@alice"'), "saving preserves search");
  }
  await width(1440);
  await page.click("button.columns");
  await expectPanel(panel[5]!);
  await choose("clear");
  const order = await officialStops(worker, ORIGIN, { "Cf-Access-Jwt-Assertion": assertion, Origin: ORIGIN }).stop(documentFields(CARD_A));
  must(order.status === 200, "a document arrives while checking the request");
  await confirmChoice();
  await expectPanel(warnings[0]!);
  check((await page.text("#account-panel")).includes(choices[12]!) && await page.eval('!(document.querySelector(".confirm [role=checkbox]").getAttribute("aria-checked") === "true")'), "a changed impact requires confirmation");
  check((await page.text("details")).includes(recheck[3]!) && (await page.text("details")).includes(choices[6]!), "the previous preview remains available beside the new impact");
  await shot("restore-conflict-desktop.png");
  await confirmChoice();
  await expectPanel(done[0]!);
  check((await page.text("#account-panel")).includes(choices[7]!), "restoring respects document stops");
  // Lose the response only after the Worker has committed the change.
  await keyPress("Escape", 27);
  await page.goto(accounts);
  await page.waitFor('!!document.querySelector(".empty")', "the cleared list", 5000);
  await page.type("#username", "@alice");
  await page.click(".search button");
  await expectPanel(panel[1]!);
  await page.send("Network.setBlockedURLs", { urls: [accounts + "/data"] });
  await pickProof(CARD_A);
  await expectPanel(warnings[2]!);
  await page.send("Network.setBlockedURLs", { urls: [] });
  await page.clickButton(list[16]!);
  await expectPanel(choices[2]!);
  await page.send("Fetch.enable", { patterns: [{ urlPattern: accounts + "/data", requestStage: "Response" }] });
  await withCleanup(async () => {
    const lost = await page.during("Fetch.requestPaused", confirmChoice, 5000);
    await expectPanel(choices[19]!);
    const read = await page.during("Fetch.requestPaused", () =>
      page.send("Fetch.failRequest", { requestId: lost.requestId, errorReason: "Failed" }), 5000);
    await expectPanel(warnings[4]!);
    await page.send("Fetch.continueRequest", { requestId: read.requestId });
    await expectPanel(warnings[7]!);
  }, async () => {
    await page.send("Fetch.disable");
  });
  check(await page.eval('!document.querySelector(".confirm")'), "a lost receipt is followed by a read, never a second write");
  await expectPanel(recheck[1]!);
  await expectPanel(recheck[2]!);
  check(await reply() === approved, "the matching setting is verified before offering the reply");
  await shot("only-recovered-desktop.png");
  // With no declarations the setting still applies to future cards.
  await pagesWorld(worker, "2026-11-20", []);
  await worker.setAccessCerts(certsOf(key));
  await page.goto(accounts);
  await page.waitFor('!!document.querySelector("button.columns")', "setting retained", 5000);
  await page.click("button.columns");
  await expectPanel(panel[5]!);
  await choose("clear");
  await expectPanel(choices[10]!);
  await expectPanel(recheck[0]!);
  await shot("restore-empty-desktop.png");
  await confirmChoice();
  await expectPanel(done[0]!);
  await keyPress("Escape", 27);
  await page.type("#username", "@alice");
  await page.click(".search button");
  await expectPanel(panel[1]!);
  await choose("none");
  await expectPanel(choices[10]!);
  must((await actions.change({ username: "alice", choice: "none" })).ok, "another maintainer sets the same choice before any declaration");
  await confirmChoice();
  await expectPanel(warnings[1]!);
  check(await page.eval('!document.querySelector(".confirm")'), "the same setting cannot be submitted twice");
  // Swap cards without changing the count. Recheck a changed history before each write.
  const day = "2026-11-20";
  const a = cardStarting(CARD_A);
  const b = cardStarting(CARD_B);
  const first = r(day, a, "threads:alice");
  const second = r(day, b, "threads:alice");
  const world = async (...records: Parameters<typeof pagesWorld>[2]) => {
    await pagesWorld(worker, day, records);
    await worker.setAccessCerts(certsOf(key));
  };
  for (const [w, device] of [[1440, "desktop"], [390, "phone"]] as const) {
    await width(w);
    await world(first, second);
    must((await actions.change({ username: "alice", choice: "only", only: CARD_B })).ok, "select the other proof");
    await page.goto(accounts);
    await page.waitFor('!!document.querySelector("button.columns")', "active setting", 5000);
    await page.click("button.columns");
    await expectPanel(panel[2]!);
    await pickProof(CARD_A);
    await expectPanel(one[6]!);
    const changes = await page.text(".changes");
    check(changes.includes(choices[5]!) && changes.includes(choices[6]!) &&
      await page.eval('Array.from(document.querySelectorAll(".changes p code"), el => el.textContent).join()') === [CARD_B, CARD_A].join(),
      "one for one shows both the hidden and the restored card", changes);
    await world(first, second, r(day, a));
    await confirmChoice();
    await expectPanel(warnings[0]!);
    await expectPanel(one[3]!);
    check(await page.eval('!(document.querySelector(".confirm [role=checkbox]").getAttribute("aria-checked") === "true")'), "a withdrawal requires a new confirmation");
    await confirmChoice();
    await expectPanel(done[0]!);
    check(await reply() === approved, "a unique past match can be saved with zero proofs");
    await keyPress("Escape", 27);
    await page.click("button.columns");
    await expectPanel(panel[5]!);
    await pickProof(CARD_A);
    await expectPanel(one[3]!);
    check(!(await page.text("#account-panel")).includes(recheck[0]!), "the same absent selection needs only one explanation");
    await shot(`only-withdrawn-${device}.png`);
    await proof(CARD_B);
    await expectPanel(one[6]!);
    await page.send("Network.setBlockedURLs", { urls: [accounts + "/data"] });
    await confirmChoice();
    await expectPanel(warnings[5]!);
    await world(first, second, r(day, cardStarting(CARD_B), "threads:alice"));
    await page.send("Network.setBlockedURLs", { urls: [] });
    await page.clickButton(warnings[6]!);
    await expectPanel(one[2]!);
    check(await page.eval('document.querySelector("#account-panel dd code").textContent') === CARD_A &&
      await page.eval('document.querySelector("input[name=only]:enabled").value') === CARD_B,
      "a match lost while offline shows the current setting and keeps the draft editable");
    await proof(CARD_A);
    await expectPanel(warnings[1]!);
    must((await actions.change({ username: "alice", choice: "none" })).ok, "the setting changes between two failed matches");
    await world(first, r(day, cardStarting(CARD_A), "threads:alice"));
    await proof("https://iamreal.tw/p/" + CARD_A);
    await expectPanel(one[2]!);
    check(await page.eval('!document.querySelector(".confirm, .receipt")'), "ambiguous history gives no confirmation or reply");
    check((await page.text("#account-panel dd")) === list[6]!, "each failed match shows a fresh setting");
    await shot(`only-unmatched-${device}.png`);
    await proof("invalid");
    await expectPanel(one[1]!);
    check(await page.eval('!document.querySelector("#account-panel dd")'), "a failed read never presents an earlier setting as current");
    check(await page.eval('document.querySelector("[role=radio][value=none]").disabled && !document.querySelector("[role=radio][value=clear]").disabled'),
      "changing the proof keeps radio availability based on the latest setting");
    await keyPress("Escape", 27);
  }
  const fromReply = await worker.fetch(ORIGIN + "/admin/display-stops/reply", {
    method: "POST", redirect: "manual", headers: { "Cf-Access-Jwt-Assertion": assertion, Origin: ORIGIN },
    body: new URLSearchParams({ reply_id: "1701", reply_username: "alice", reply_text: "不同意任何島民證明",
      reply_time: "2026-11-20T04:00:00Z", verified_reply: "yes" }),
  });
  must(fromReply.status === 303, "the existing verified reply still works");
  await page.goto(accounts);
  await page.waitFor('!!document.querySelector("button.columns")', "setting from a reply", 5000);
  check((await page.text("button.columns")).includes(one[8]!), "the list keeps the reply source");
  // 公文處置 (#1555): lift the document's stop from the list, then stop again through the form, at both widths.
  const officialPage = ORIGIN + "/admin/display-stops";
  const officialList = block("display-stops.md", "管理後台");
  const officialPreview = block("display-stops.md", "管理後台的預覽");
  const officialDone = block("display-stops.md", "管理後台的結果");
  const shotHere = async (name: string, device: string) => {
    check((await sideways()) === 0, `${device}: ${name} does not scroll sideways`, String(await sideways()));
    await shot(`official-${name}-${device}.png`);
  };
  for (const [w, device] of workAreaSizes) {
    await width(w);
    await page.goto(officialPage);
    check((await page.text("h1")) === officialList[0], `${device}: 公文處置 opens`);
    check(await page.eval<boolean>(`(() => {
      const form = document.querySelector('#stop').getBoundingClientRect();
      const list = document.querySelector('#current').getBoundingClientRect();
      const preview = document.querySelector('#stop button').getBoundingClientRect();
      return ${w === PHONE} ? list.top - preview.bottom >= 16 : list.top === form.top && list.left > form.right;
    })()`), `${device}: the preview and the stops in effect have room for comparison`);
    await shotHere("list", device);
    if (device === "wide") await checkActionContrast("#stop button", officialList[7]!);
    const ordinal = /第 (\d+) 張/.exec(await page.text("#current li"))?.[1] ?? "";
    // Lift it: preview from its row, tick, confirm.
    await loads(page, () => page.clickButton(officialList[11]!));
    check((await page.text("h1")) === officialPreview[1], `${device}: lifting is previewed first`);
    check((await page.text("main")).includes(officialPreview[24]!), `${device}: the owner's setting still hides it`, await page.text("main"));
    await shotHere("resume-preview", device);
    check(await page.eval<boolean>('document.querySelector("input[name=checked]").required'), `${device}: the box must be ticked before confirming`);
    await page.click("input[name=checked]");
    await loads(page, () => page.clickButton(officialPreview[30]!));
    check((await page.text("h1")) === officialDone[1], `${device}: lifted`, await page.text("main"));
    await shotHere("resume-done", device);
    await loads(page, () => page.click(`a[href="/admin/display-stops#current"]`));
    check(await page.eval<boolean>('location.hash === "#current"') && (await page.text("#current")).includes(officialList[10]!), `${device}: back at the list, now empty`);
    // Stop it again from the form: a link of the site and a typed account; 修改 keeps them.
    await page.type("#proof", `https://test.iamreal.tw/p/${CARD_A}`);
    await page.type("#username", "@alice");
    await page.type("#authority", "測試機關");
    await page.type("#reference", "測字第002號");
    await loads(page, () => keyPress("Enter", 13));
    // Two cards of this short ID have declared @alice in this world: the form asks which, choosing none, and keeps what was typed.
    check((await page.text("#stop")).includes(block("display-stops.md", "管理後台的錯誤")[2]!) && await page.eval<boolean>(`document.querySelectorAll("input[name=ordinal]").length === 2 && !document.querySelector("input[name=ordinal]:checked") && document.querySelector("#reference").value === "測字第002號"`),
      `${device}: two matching cards are asked about`, await page.text("main"));
    await shotHere("stop-ordinal", device);
    await page.click(`input[name=ordinal][value="${ordinal}"]`);
    await loads(page, () => page.clickButton(officialList[7]!));
    check((await page.text("h1")) === officialPreview[0], `${device}: choosing the card previews`, await page.text("main"));
    check((await page.text("main")).includes(officialPreview[15]!) && (await page.text("main")).includes(officialPreview[20]!), `${device}: the preview says the owner's setting already hides it`, await page.text("main"));
    await shotHere("stop-preview", device);
    await loads(page, () => page.clickButton(officialPreview[31]!));
    check(await page.eval<boolean>(`document.querySelector("#proof").value === "https://test.iamreal.tw/p/${CARD_A}" && document.querySelector("#reference").value === "測字第002號" && document.querySelector("input[name=ordinal]:checked")?.value === "${ordinal}"`), `${device}: 修改 keeps what was typed and the card chosen`);
    await loads(page, () => page.clickButton(officialList[7]!));
    await page.click("input[name=checked]");
    await loads(page, () => page.clickButton(officialPreview[29]!));
    check((await page.text("h1")) === officialDone[0], `${device}: stopped`, await page.text("main"));
    check(await page.eval<boolean>('document.querySelector(`a[href="https://test-data.iamreal.tw/display-stops.jsonl"]`) !== null'), `${device}: the result links the public file`);
    await shotHere("stop-done", device);
    await loads(page, () => page.click(`a[href="/admin/display-stops#current"]`));
    check((await page.text("#current")).includes("測字第002號"), `${device}: the stop is listed`);
  }
  check(browser.requests.slice(start).every(req => req.url.startsWith(ORIGIN + "/admin/") || req.url === ORIGIN + "/favicon.ico"), "no external requests", browser.requests.slice(start).map(req => req.url).join(", "));

  // 遮蔽帳號名稱 (#1556), by keyboard. Both records are in the published shard by now; a pending one is worker/test/redaction-operation.test.ts's.
  const redacted = cardStarting(CARD_A);
  await pagesWorld(worker, "2026-11-20", [r("2026-11-19", redacted, "threads:alice"), r("2026-11-20", redacted, "threads:alice")]);
  await worker.setAccessCerts(certsOf(key));
  const redactions = ORIGIN + "/admin/redactions";
  const redactionCopy = block("admin.md", "遮蔽帳號名稱");
  const fieldsAre = (scopedId: string, username: string) =>
    page.eval<boolean>(`document.querySelector("#scoped_id").value === ${JSON.stringify(scopedId)} && document.querySelector("#username").value === ${JSON.stringify(username)}`);
  /** Types the account and the whole ID into the form, and sends it with Enter. */
  const askRedaction = async (scopedId: string, username: string) => {
    await page.goto(redactions);
    await page.type("#scoped_id", scopedId);
    await page.type("#username", username);
    await loads(page, () => keyPress("Enter", 13));
  };
  for (const [w, which] of [[DESKTOP, "desktop"], [PHONE, "phone"]] as const) {
    await width(w);
    await page.goto(redactions);
    check(await page.eval<boolean>(`!document.querySelector("select") && document.querySelector("input[name=reason]").value === "law"`), `${which}: the reason is the one the law gives, not a choice`);
    check((await sideways()) === 0, `${which}: the redaction form does not scroll sideways`);
    await shot(`redactions-form-${which}.png`);
  }
  // An island ID's opening is not taken as a card: the browser does not send it.
  await width(DESKTOP);
  await page.goto(redactions);
  await page.type("#scoped_id", CARD_A);
  check(await page.eval<boolean>(`!document.querySelector("form[action$='/preview']").checkValidity()`), "a short ID is not a whole anonymous ID");
  // An account this card never declared: the form comes back as it was typed.
  await askRedaction(redacted, "@bob");
  check((await page.text('[role="alert"]')).includes(redactionCopy.find(l => l.startsWith("找不到"))!), "no record of that pair is said");
  check(await fieldsAre(redacted, "@bob"), "a refused preview keeps what was typed");
  await shot("redactions-refused-desktop.png");
  for (const [w, which] of [[DESKTOP, "desktop"], [PHONE, "phone"]] as const) {
    await width(w);
    await askRedaction(redacted, "@alice");
    must((await page.text("h1")) === "確認遮蔽帳號名稱", `${which}: the preview opens`, await page.text("main"));
    check((await page.text("main")).includes("受影響的紀錄：共 2 筆，已公布 2 筆，待公布 0 筆。"), `${which}: the preview counts published and pending records`, await page.text("main"));
    check((await sideways()) === 0, `${which}: the preview does not scroll sideways`);
    await shot(`redactions-preview-${which}.png`);
  }
  // 返回修改 brings the form back with both fields as they were.
  await width(DESKTOP);
  await loads(page, () => page.click('a[href^="/admin/redactions?"]'));
  check(await fieldsAre(redacted, "@alice"), "返回修改 keeps the ID and the account");
  await page.click("#username");
  await loads(page, () => keyPress("Enter", 13));
  // The confirmation button is reached and pressed by keyboard.
  await page.eval(`document.querySelector("form[action$='/confirm'] button").focus()`);
  await loads(page, () => keyPress("Enter", 13));
  check((await page.text("main")).includes("已遮蔽帳號名稱。"), "the redaction is done", await page.text("main"));
  check((await page.text("main")).includes("已寫入公開的遮蔽紀錄：2 筆。下一次公布時寫入：0 筆。"), "the result counts the lines public now and those that wait", await page.text("main"));
  check(await page.eval<boolean>(`document.querySelector('a[href="https://test-data.iamreal.tw/proof-log/redactions.jsonl"]') !== null`), "the result links the public redaction log");
  for (const [w, which] of [[DESKTOP, "desktop"], [PHONE, "phone"]] as const) {
    await width(w);
    check((await sideways()) === 0, `${which}: the result does not scroll sideways`);
    await shot(`redactions-done-${which}.png`);
  }
} finally {
  await browser?.close();
  await worker.close();
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
