// Run the complete legacy flow for test:worker and screens, or just one
// scenario with: node --experimental-strip-types test/worker-studio.ts [account|editor|review]
// A focused run gets its own directory and never replaces the full set
// of screenshots under test-output/worker-studio/screens/.
import { cpSync, readFileSync, readdirSync, truncateSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import contract from "../../design/face-contract.json" with { type: "json" };
import { confirmRegistration } from "../../studio/test/registration.ts";
import { mailedCode, VARS } from "../../studio/test/harness.ts";
import { FACE_HEIGHT, FACE_WIDTH } from "../../worker/src/face-list.ts";
import { readPng } from "../../worker/src/png-read.ts";
import { Canvas, png } from "../../worker/src/raster.ts";
import { block, copySection } from "../../worker/test/copy.ts";
import { checkScreens } from "./screen-list.ts";
import {
  ALICE, BOB, DESKTOP, HOST, PHONE, REVIEW_TIME, loads, register, saveAppearance, tabTools,
  waitForWorkEditor, waitForWorkSave, web, withStudio, workRevision, type StudioBrowser,
} from "./worker-studio-browser.ts";

const TWO_COLUMNS = 960;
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

/** The main site's mark starts the page's top row, before everything else in it, and links to the studio's first page (design/copy/studio.md, "每一頁"). */
async function markAtTopLeft({ page }: StudioBrowser, which: string): Promise<void> {
  const mark = await page.eval<{ left: number; top: number; size: number; href: string | null; alone: boolean; target: number; before: string[] } | null>(`(() => {
    const logo = [...document.querySelectorAll(":is(a.home, a.home-mark) > svg.logo")].find((svg) => svg.getClientRects().length);
    if (!logo) return null;
    const box = logo.getBoundingClientRect();
    const row = logo.closest("header");
    // What else in the row is drawn to the left of the mark.
    const before = [...row.querySelectorAll("a, button, h1, p, span, summary")]
      .filter((el) => !logo.parentElement.contains(el) && el.getClientRects().length && el.getBoundingClientRect().right <= box.left)
      .map((el) => el.outerHTML.slice(0, 60));
    // Alone on a work's toolbar, the link is the whole target (design/DESIGN.md, 無障礙: 44 by 44).
    const link = logo.parentElement.getBoundingClientRect();
    return { left: box.left, top: box.top, size: box.width, href: logo.parentElement.getAttribute("href"), alone: logo.parentElement.matches(".home-mark"), target: Math.min(link.width, link.height), before };
  })()`);
  check(mark !== null && mark.before.length === 0 && mark.top < 48 && mark.size >= 24 && mark.href === "/" && (!mark.alone || mark.target >= 44), `${which}: the mark starts the top row and links to the studio's first page`, JSON.stringify(mark));
}

async function accounts(ctx: StudioBrowser) {
  const { browser, page, studio, ORIGIN, width, here, sideways, shot, baseline, sessionCookies, reviewerHeaders } = ctx;
  await studio.setClock(new Date(REVIEW_TIME.getTime() - 7 * 86_400_000));
  // The two designers are made up: one signs up at each width.
  for (const [w, which, who] of [
    [DESKTOP, "desktop", ALICE],
    [PHONE, "phone", BOB],
  ] as const) {
    await width(w);
    await page.send("Emulation.setScriptExecutionDisabled", { value: true });
    await studio.mails();

    // Without a session the studio's first page is the login form.
    await page.goto(`${ORIGIN}/`);
    must((await here()) === `${ORIGIN}/login` && (await page.text("h1")) === "登入設計師後台", `${which}: without a session, / goes to the login page`, `${await here()}: ${await page.text("body")}`);
    check((await sideways()) === 0, `${which}: the login page does not scroll sideways`, String(await sideways()));
    await shot(`studio-login-${which}.png`);
    await markAtTopLeft(ctx, `${which}: login`);
    if (which === "desktop") await baseline("login", { focus: "#email" });

    // Sign up.
    await loads(page, () => page.click('a[href="/signup"]'));
    must((await page.text("h1")) === "註冊設計師帳號", `${which}: the sign-up page opens`, await page.text("body"));
    check((await sideways()) === 0, `${which}: the sign-up page does not scroll sideways`, String(await sideways()));
    await page.type("#email", who.email);
    await page.type("#threads", who.threads);
    await shot(`studio-signup-${which}.png`);
    const before = browser.requests.length;
    await loads(page, () => page.clickButton("寄送驗證碼"));
    const post = browser.requests.slice(before).find((r) => r.method === "POST");
    check(post?.url === `${ORIGIN}/signup`, `${which}: 寄送驗證碼 sends the form to the studio`, JSON.stringify(post));
    must((await page.text("h1")) === "輸入驗證碼", `${which}: the browser's own form is taken, and the page that takes the code opens`, await page.text("body"));
    check((await page.text("main")).includes(`信已寄到 ${who.email}。`), `${which}: it says where the mail went`, await page.text("main"));
    check((await sideways()) === 0, `${which}: the page of the code does not scroll sideways`, String(await sideways()));
    await shot(`studio-code-${which}.png`);

    let code = await mailedCode(studio, who.email);

    // A wrong code first: the page says so, and no cookie is set.
    await page.type("#code", code === "000000" ? "000001" : "000000");
    await loads(page, () => page.clickButton("登入"));
    check((await page.text('[role="alert"]')) === "驗證碼不正確或已經過期，請按「重新寄送驗證碼」。", `${which}: a wrong code is refused, and the page says so`, await page.text("main"));
    check((await sessionCookies()).length === 0, `${which}: no session's cookie after a wrong code`);
    if (which === "phone") await shot("studio-code-wrong-phone.png");
    if (which === "desktop") {
      await baseline("code-error", { error: '[role="alert"]' });
      await loads(page, () => page.click('form[action="/signup"] button'));
      code = await mailedCode(studio, who.email);
    }

    // The email code logs in; a maintainer must confirm Threads before the workspace opens.
    await page.type("#code", code);
    await loads(page, () => page.clickButton("登入"));
    must((await here()) === `${ORIGIN}/` && (await page.text("h1")) === "等待確認", `${which}: the email code opens the confirmation page`, await page.text("body"));
    check((await page.text("main")).includes(who.threads), `${which}: instructions identify the Threads account`);
    check((await sideways()) === 0, `${which}: the confirmation page does not scroll sideways`);
    check(await page.eval<boolean>('document.querySelector("#copy-registration")?.getBoundingClientRect().height === 0'), `${which}: the copy button stays hidden with script disabled`);
    await page.send("Emulation.setScriptExecutionDisabled", { value: false });
    await page.goto(`${ORIGIN}/`);
    check(await page.eval<boolean>('document.querySelector("#copy-registration")?.getBoundingClientRect().height > 0'), `${which}: the copy script enables the copy button`);
    if (which === "desktop") {
      check(!await ctx.visible('form[action="/works"]'), "no upload while waiting for confirmation");
      await baseline("waiting", { focus: "#registration-message" });
      await studio.setClock(REVIEW_TIME);
      await page.goto(`${ORIGIN}/`);
      check((await page.text("main")).includes(block("studio.md", "等待確認", 2)[0]!)
        && !await ctx.visible("#registration-message"), "the expired Threads message disappears after seven days");
      await loads(page, () => page.click('form[action="/threads/code"] button'));
      must(await ctx.visible("#registration-message"), "the replacement message is available for manual review");
    }
    await page.send("Emulation.setScriptExecutionDisabled", { value: true });
    const [pendingSession] = await sessionCookies();
    must(typeof pendingSession?.value === "string", `${which}: the pending designer has a session`);
    await confirmRegistration(studio, `__Host-studio-session=${pendingSession!.value}`, reviewerHeaders, ORIGIN);
    const notices = await studio.mails();
    check(notices.length === 1 && notices[0]?.to === who.email && notices[0].subject === block("studio.md", "帳號的信", 4)[0]
      && notices[0].text.includes(block("studio.md", "帳號的信", 5)[0]!), `${which}: confirmation sends one notice to the designer`);
    await page.goto(`${ORIGIN}/`);
    must((await page.text("h1")) === "設計師後台", `${which}: the workspace opens after review`, await page.text("body"));
    const openNavigation = async () => {
      if (which === "phone") await page.click(`button[aria-label="${block("studio.md", "作品管理側欄", 1)[0]}"]`);
      check(await ctx.visible('form[action="/logout"] button'), `${which}: logout is directly available`);
    };
    await openNavigation();
    await loads(page, () => page.click('a[href="/account"]'));
    const account = await page.text("main");
    check(account.includes(who.email) && account.includes(who.threads), `${which}: settings shows the account as it was signed up`, account);
    await page.goto(`${ORIGIN}/`);
    const main = await page.text("main");
    const workspace = which === "desktop" ? "上傳卡面" : "請用電腦上傳和編輯";
    check(main.includes(workspace), `${which}: the workspace shows the controls for this screen width`, main);
    check((await sideways()) === 0, `${which}: the account's page does not scroll sideways`, String(await sideways()));
    await shot(`studio-registered-${which}.png`);
    if (which === "desktop") {
      await page.send("Emulation.setScriptExecutionDisabled", { value: false });
      await page.goto(`${ORIGIN}/`);
      await baseline("empty", { focus: "[data-upload-empty]" });
      await page.send("Emulation.setScriptExecutionDisabled", { value: true });
    }

    // The cookie, as the browser took it.
    const cookies = await sessionCookies();
    must(cookies.length === 1, `${which}: the browser keeps one session's cookie`, JSON.stringify(cookies));
    const c = cookies[0]!;
    check(c.httpOnly === true && c.secure === true && c.sameSite === "Lax" && c.path === "/" && c.domain === HOST, `${which}: it is HttpOnly, Secure, SameSite=Lax, this host's only`, JSON.stringify(c));
    const days = (Number(c.expires) * 1000 - Date.now()) / 86_400_000;
    check(days > 29.9 && days < 30.1, `${which}: it lasts 30 days`, String(days));
    check((await page.eval<string>("document.cookie")) === "", `${which}: the page cannot read it`);
    check(await page.eval<boolean>('[...document.scripts].map(s => s.getAttribute("src")).join() === "/desk.js,/editor.js"'),
      `${which}: the desk loads only the local reading and picture form scripts`);

    // A reload is still logged in; then log out.
    await page.goto(`${ORIGIN}/`);
    check((await page.text("h1")) === "設計師後台", `${which}: still logged in after a reload`);
    await openNavigation();
    await loads(page, () => page.clickButton("登出"));
    must((await here()) === `${ORIGIN}/login`, `${which}: after 登出 the login page is back`, await here());
    check((await sessionCookies()).length === 0, `${which}: the browser keeps the cookie no more`);
    await page.goto(`${ORIGIN}/`);
    check((await here()) === `${ORIGIN}/login`, `${which}: and / goes to the login page again`, await here());

    // Log in again by the login form, with a new code.
    await page.type("#email", who.email);
    await loads(page, () => page.clickButton("寄送驗證碼"));
    const again = await mailedCode(studio, who.email);
    must(again !== "" && (await page.text("h1")) === "輸入驗證碼", `${which}: the login form mails a new code`, await page.text("body"));
    await page.type("#code", again);
    await loads(page, () => page.clickButton("登入"));
    check((await here()) === `${ORIGIN}/` && (await page.text("h1")) === "設計師後台", `${which}: and it logs in to the same account`, `${await here()}: ${await page.text("body")}`);
    await openNavigation();
    check((await page.text("main")).includes(who.threads), `${which}: signing back in retains the confirmed credit`);
    await loads(page, () => page.clickButton("登出"));
  }
}

async function login({ page, width, ORIGIN, studio }: StudioBrowser) {
  await width(DESKTOP);
  await page.goto(`${ORIGIN}/login`);
  await page.type("#email", ALICE.email);
  await loads(page, () => page.clickButton("寄送驗證碼"));
  await page.type("#code", await mailedCode(studio, ALICE.email));
  await loads(page, () => page.clickButton("登入"));
  must((await page.text("h1")) === "設計師後台", "the confirmed designer can upload after signing in", await page.text("body"));
}

function workTools(ctx: StudioBrowser) {
  const { page, width, here, sideways, visible, previewLoaded, shot } = ctx;
  /** Chooses a file in the field, as the browser's own dialog does. */
  const choose = async (selector: string, file: string): Promise<void> => {
    const { root } = await page.send("DOM.getDocument");
    const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    await page.send("DOM.setFileInputFiles", { nodeId, files: [file] });
  };
  /** The page of the work, at both widths. */
  const both = async (name: string): Promise<void> => {
    for (const [w, which] of [[PHONE, "phone"], [DESKTOP, "desktop"]] as const) {
      await width(w);
      await page.goto((await here()).split("#")[0]!);
      check((await sideways()) === 0, `${which}: ${name} does not scroll sideways`, String(await sideways()));
      if (await visible(".preview-short")) await previewLoaded("short");
      await shot(`studio-${name}-${which}.png`);
    }
  };
  const customChoice = 'input[name="preview"][value="custom"]';
  const customInput = "#preview-account";
  const showsAccount = (username: string) => page.eval<boolean>(`(() => {
    const visible = [...document.querySelectorAll(".canvas .card-account")].filter((node) => node.getClientRects().length);
    return visible.length === 6 && visible.every((node) => node.textContent === ${JSON.stringify("@" + username)});
  })()`);
  const contextChoice = (context: string) => `input[name="preview-context"][value="${context}"]`;
  const pictureUrl = () => page.eval<string>('document.querySelector(".preview-short img.face").src');
  const comparisonMeasurements = () => page.eval<string>('Array.from(document.querySelectorAll(".appearance-result"), (item) => item.textContent).join("\\n")');
  const workFields = () => page.eval<string>('new URLSearchParams(new FormData(document.querySelector("#work-editor"))).toString()');
  return { ...ctx, choose, both, customChoice, customInput, showsAccount, contextChoice, pictureUrl, comparisonMeasurements, workFields };
}

type Workspace = ReturnType<typeof workTools>;

async function artwork(out: string) {
  const lily = await readPng(readFileSync(join(web, "..", "design", "faces", "lily.png")), 1200, 757);
  const face = new Canvas(FACE_WIDTH, FACE_HEIGHT, [255, 255, 255]);
  face.picture(lily, 0, 0, FACE_WIDTH, FACE_HEIGHT);
  const files = { face: join(out, "face.png"), small: join(out, "small.png") };
  writeFileSync(files.face, await png(face));
  writeFileSync(files.small, readFileSync(join(web, "..", "design", "faces", "lily.png")));
  return { files, face };
}

async function editor(ctx: Workspace) {
  const images = await upload(ctx);
  await previews(ctx);
  await autosave(ctx);
  await replacePicture(ctx, images);
  await editorLayout(ctx);
  return editorWithoutScript(ctx, images.files.face);
}

async function upload(ctx: Workspace) {
  const { browser, page, ORIGIN, out, width, shot, here, sessionCookies, choose } = ctx;
  const { files, face } = await artwork(out);
  await page.send("Emulation.setScriptExecutionDisabled", { value: false });
  await width(DESKTOP);
  await page.goto(`${ORIGIN}/`);
  check(await page.eval<boolean>('document.querySelector("#picture").accept.includes("image/webp")'),
    "the designer can pick WebP from the new-work form when browser conversion is available");
  const conversionCopy = block("studio.md", "瀏覽器轉檔");
  const dimensionsProblem = conversionCopy[9]!;
  const convertedSummary = (before: string): string => conversionCopy[3]!.replace("4044×2552", before);
  const sourcePreview = async (id: string) => {
    await page.waitFor<boolean>(`!document.querySelector("${id}").hidden &&
      document.querySelector("${id} img").naturalWidth === 2022 &&
      document.querySelector("${id} img").naturalHeight === 1276`, "the converted PNG preview loads");
    return page.eval<{ hash: string; left: number[]; right: number[] }>(`(async () => {
      const image = document.querySelector("${id} img");
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const rgb = new Uint8Array(canvas.width * canvas.height * 3);
      for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) rgb.set(rgba.subarray(i, i + 3), j);
      const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", rgb))].map((b) => b.toString(16).padStart(2, "0")).join("");
      return { hash, left: [...rgb.slice(0, 3)], right: [...rgb.slice((canvas.width - 1) * 3, canvas.width * 3)] };
    })()`);
  };
  async function storedPixels() {
    const path = await page.eval<string>("location.pathname");
    const version = await page.eval<string>('document.querySelector("#picture-form").dataset.picture');
    const [cookie] = await sessionCookies();
    const response = await fetch(ORIGIN + path + "/original.png?picture=" + version, { headers: { Cookie: `__Host-studio-session=${cookie?.value}` } });
    must(response.ok, "Studio serves back the stored original");
    return readPng(new Uint8Array(await response.arrayBuffer()), FACE_WIDTH, FACE_HEIGHT);
  }
  const storedPicture = async () => createHash("sha256").update((await storedPixels()).rgb).digest("hex");
  // Measure memory on macOS using Chrome's renderer processes. JS heap metrics
  // leave out the native image decode and canvas backing stores.
  async function measurePreview(label: string, size: number, visiblePreview: string, submit: () => Promise<void>) {
    const run = promisify(execFile);
    const processInfo = process.platform === "darwin" ? await page.browser.send("SystemInfo.getProcessInfo") : null;
    const pids = (processInfo?.processInfo ?? []).filter((p: { type: string }) => p.type === "renderer").map((p: { id: number }) => p.id);
    let before = 0;
    let peak = 0;
    let pending = false;
    async function sample() {
      if (pids.length === 0 || pending) return;
      pending = true;
      try {
        const { stdout } = await run("ps", ["-o", "rss=", "-p", pids.join(",")]);
        const rss = stdout.trim().split(/\s+/).reduce((sum, value) => sum + Number(value), 0);
        peak = Math.max(peak, rss);
      } finally {
        pending = false;
      }
    }
    await sample();
    before = peak;
    const timer = setInterval(() => void sample().catch(() => undefined), 20);
    const start = performance.now();
    try {
      await submit();
      await page.waitFor<boolean>(`!document.querySelector("${visiblePreview}").hidden`, "the converted preview and confirmation are available");
      const time = Math.round(performance.now() - start);
      await sample();
      console.log(`       ${label}: ${(size / 1048576).toFixed(2)} MiB, ${time} ms to visible preview${peak > 0 ? `, summed renderer peak +${((peak - before) / 1024).toFixed(1)} MiB RSS` : ""}`);
    } finally {
      clearInterval(timer);
    }
  }
  const row = ".upload-queue > li";
  await choose("#picture", files.small);
  await page.waitFor('document.querySelector("dialog[open]")', "a one-pixel ratio difference opens the crop");
  await shot("studio-source-crop.png");
  await page.click("[data-crop-confirm]");
  await page.waitFor('document.querySelector("[data-phase=ready] input:checked")', "one confirmation selects the cropped picture");
  await page.click(`${row} [data-remove-upload]`);

  const double = join(out, "face-double.png");
  const doubleFace = new Canvas(FACE_WIDTH * 2, FACE_HEIGHT * 2, [255, 255, 255]);
  doubleFace.picture(face, 0, 0, doubleFace.width, doubleFace.height);
  writeFileSync(double, await png(doubleFace));
  const uploads = () => browser.requests.filter(({ method, url }) => method === "POST" && new URL(url).pathname === "/works").length;
  const before = uploads();
  await choose("#picture", double);
  await page.waitFor(`document.querySelector("${row} img")?.naturalWidth > 0 && !!document.querySelector('[data-phase=conversion]')`, "the converted PNG has a thumbnail and is waiting for confirmation");
  check((await page.text(`${row} [data-result]`)).startsWith(convertedSummary("4044×2552"))
    && uploads() === before, "a two-times PNG is previewed before sending it");
  await shot("studio-source-converted-preview.png");
  await page.click(`${row} [data-confirm-conversion]`);
  await page.waitFor('!document.querySelector("[data-upload-submit]").disabled', "one confirmed picture can be uploaded");
  await loads(page, () => page.click("[data-upload-submit]"));
  must(/^\/works\/[0-9a-f]{32}$/.test(await page.eval<string>("location.pathname")), "a single face opens its draft after uploading", `${await here()}: ${await page.text("body")}`);
  const { rgb } = await storedPixels();
  check([[30, 40], [120, 220], [1700, 600], [1900, 1100]].every(([x, y]) => {
    const output = 3 * (y! * FACE_WIDTH + x!);
    const source = 3 * (y! * 2 * doubleFace.width + x! * 2);
    return rgb.slice(output, output + 3).every((channel, index) => Math.abs(channel - doubleFace.rgb[source + index]!) <= 2);
  }), "the stored pixels preserve the colours of the converted image at submission dimensions");
  check((await page.text("#work-save-status")) === "已儲存"
    && await page.eval<boolean>('!document.querySelector("#work-submit button").disabled'), "the saved draft can proceed without a name or topics");
  return { files, doubleFace, conversionCopy, dimensionsProblem, convertedSummary, sourcePreview, storedPicture, measurePreview };
}

async function previews(ctx: Workspace) {
  const { page, browser, width, shot, sideways, here, visible, previewLoaded, both, customChoice, customInput,
    showsAccount, contextChoice, comparisonMeasurements, workFields } = ctx;
  await waitForWorkEditor(page);
  // Test the low-contrast white lettering independently of the upload recommendation.
  if (await saveAppearance(page, "standard")) await page.goto(await here());
  check(!await visible(".work-list, .work-menu, .work-rules, #name, .work-upload") &&
    await visible(".work-settings #work-appearance"), "the canvas only has appearance, contrast and replacement controls");
  check((await page.text("#work-contrast summary")) === "有 5 處對比未達 3:1。"
    && !(await page.eval<boolean>('document.querySelector("#work-contrast details").open')), "the initial contrast shows a summary with details collapsed");
  const measurement = block("studio.md", "一件作品").find(line => line.startsWith("送審的對比檢查"))!;
  check((await page.text(".work-check")).includes(measurement) && !(await page.text(".work-preview")).includes(measurement),
    "the fixed accounts are explained with the readability result");
  await page.click("#work-contrast summary");
  check((await page.text("#work-contrast .problem")).includes("右上角的日期後面的圖太亮，白色的字讀不清楚（對比 1."), "expanding the contrast shows which words cannot be read", await page.text("main"));
  await previewLoaded("short");
  check((await visible(".preview-short")) && !(await visible(".preview-long")), "the short account is shown first");
  const measured = await comparisonMeasurements();
  await page.click('input[name="preview"][value="long"]');
  await previewLoaded("long");
  check(!(await visible(".preview-short")) && (await visible(".preview-long")), "the long account replaces the short preview");
  check(await page.eval<boolean>(`(() => {
    const visibleCards = [...document.querySelectorAll(".appearance-option .live-card")].filter((card) => card.getClientRects().length);
    return visibleCards.length === 5 && visibleCards.every((card) =>
      card.querySelector(".card-account").textContent === "@the.longest_threads.username30");
  })()`) && measured === await comparisonMeasurements(), "all comparison cards use the long preview account without changing their measurements");
  const account = "m".repeat(26) + "_a.1";
  const originalFields = await workFields();
  const previewRequests = browser.requests.length;
  must(await visible(customChoice), "the editable work offers a custom preview account");
  await page.click(customChoice);
  check(await showsAccount("the.longest_threads.username30"), "an empty custom field keeps the last displayed account");
  await page.type(customInput, account);
  check(await showsAccount(account) && (await page.text("#preview-account-count")) === "30 / 30"
    && await page.eval<boolean>('document.querySelector(".preview-short .card-account").classList.contains("size-6")'), "typing a wide 30-character account updates all six cards at the fitted size");
  await previewLoaded("short");
  await page.waitFor<boolean>('document.querySelector(".appearance-short img").naturalWidth > 0', "the comparison images load");
  await width(DESKTOP, 1050);
  await shot("studio-custom-account.png");
  await width(DESKTOP);
  check(await visible(contextChoice("standard")), "the workbench offers a standard-card view");
  if (await visible(contextChoice("standard"))) {
    await width(1440, 1050);
    await page.click("#preview-zoom");
    check(await page.eval<number>('document.querySelector(".preview-short .proof-card").getBoundingClientRect().width') === contract.pageCopyWidthPx,
      "the standard card zoom reaches the artwork's page-copy width");
    await page.click("#preview-fit");
    await page.eval('document.querySelector("#zoom-in").focus()');
    const fitted = await page.eval<number>('document.querySelector(".preview-card-stage").offsetWidth');
    await ctx.keyPress("Enter", 13);
    check(await page.eval<number>('document.querySelector(".preview-card-stage").offsetWidth') > fitted, "keyboard zoom enlarges the fitted card");
    await page.click("#zoom-out");
    await page.click("#preview-fit");
    check(await page.eval<number>('document.querySelector(".preview-card-stage").offsetWidth') === fitted, "fit restores the full card");
    // Force classic scrollbars even on systems with overlay scrollbars. Measure in the
    // click's own task, before ResizeObserver can correct a fit based on the old zoom.
    check(await page.eval<boolean>(`(() => {
      const viewport = document.querySelector(".preview-card-window");
      const stage = document.querySelector(".preview-card-stage");
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(".preview-card-window::-webkit-scrollbar { width: 15px; height: 15px; }");
      document.adoptedStyleSheets.push(sheet);
      document.querySelector("#preview-zoom").click();
      const hasGutter = viewport.clientWidth < viewport.offsetWidth;
      document.querySelector("#preview-fit").click();
      document.adoptedStyleSheets.pop();
      return hasGutter && stage.offsetWidth === ${fitted};
    })()`), "fit immediately restores the full card after zoom adds scrollbars");
    for (const context of ["standard", "small", "comment"]) {
      if (context === "standard") await page.click(contextChoice(context));
      else await ctx.keyPress("ArrowRight", 39);
      check(await visible(`[data-preview-part="${context}"]`), `the ${context} preview is visible`);
      check(await page.eval<number>('[...document.querySelectorAll("[data-preview-part]")].filter((part) => part.getClientRects().length).length') === 1,
        "only the selected context occupies the large preview");
      check(await visible("#work-appearance") && await visible(customInput) && measured === await comparisonMeasurements(),
        `the ${context} preview preserves the comparison and account controls`);
      check(await visible("#preview-zoom") === (context === "standard"), "only the full card offers zoom");
      if (context === "standard") check(await showsAccount(account), "the full card uses the custom account");
      if (context === "comment") {
        await page.waitFor('document.querySelector(".preview-comment-face img").naturalWidth > 0', "comment image");
        check(await page.eval<boolean>(`(() => {
          const frame = document.querySelector(".preview-comment-face").getBoundingClientRect();
          const img = document.querySelector(".preview-comment-face img").getBoundingClientRect();
          return frame.width === 60 && img.left < frame.left && img.top < frame.top
            && Math.abs(img.right - frame.right) < 1 && img.bottom > frame.bottom;
        })()`), "the comment card crops the right edge of the artwork");
      }
      if (context === "small") {
        await page.waitFor<boolean>(`Array.from(document.querySelectorAll('[data-preview-part="small"] img')).every((img) => img.naturalWidth > 0)`, "all small cards load");
        check(await page.eval<boolean>(`(() => {
          const images = [...document.querySelectorAll(".preview-thumbnails img")];
          return images.length === 5 && images.slice(0, 3).every((img) => img.naturalWidth === ${contract.thumbnailWidthPx})
            && images.at(-1).matches(".current-face") && images.at(-1).naturalWidth === ${contract.thumbnailWidthPx}
            && images.at(-1).getBoundingClientRect().width === 108;
        })()`), "the three bundled posters, lily and the work appear side by side");
        check(!(await visible(".preview-short .proof-card")), "the artwork thumbnails replace the large card");
        check(await page.eval<boolean>(`document.querySelector(".preview-card-window").clientWidth === 0
          && parseInt(document.querySelector("#zoom-level").value) > 0`), "a hidden card does not report zero zoom");
      }
      await page.eval('document.querySelector(".work-preview").scrollTop = 0');
      await shot(`studio-context-${context}.png`);
    }
    await width(TWO_COLUMNS);
    check(await sideways() === 0, "the comment card fits the narrow workbench");
    await page.click(contextChoice("standard"));
    check(await page.eval<boolean>(`document.querySelector("#zoom-level").value ===
      Math.round(document.querySelector(".preview-card-stage").offsetWidth / ${contract.pageCopyWidthPx} * 100) + "%"`),
      "returning to the standard preview reports the fitted size");
    await width(DESKTOP);
  }
  await page.type(customInput, "a");
  check(await showsAccount(account) && (await page.text("#preview-account-count")) === "31 / 30"
    && await visible("#preview-account-error"), "an overlong account gives a reason and keeps the last valid preview");
  await page.eval(`(() => {
    const input = document.querySelector(${JSON.stringify(customInput)});
    input.value = "alice!";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  check(await showsAccount(account) && await visible("#preview-account-error")
    && (await page.text("#preview-account-count")) === "6 / 30", "an invalid character gives a reason and keeps the last valid preview");
  check(measured === await comparisonMeasurements()
    && (await page.text("#work-save-status")) === "已儲存"
    && await workFields() === originalFields, "changing the preview leaves measurements and work settings alone");
  const workPath = await here();
  check(!browser.requests.slice(previewRequests).some((request) => request.method === "POST" || request.url.includes(account)),
    "the browser sends no save or custom account request");
  await page.goto(workPath);
  check(await showsAccount("alice") && !(await visible(customInput)), "reloading restores the short account and hides the custom field");
  await page.click('input[name="preview"][value="long"]');
  await both("work-faint");
}

async function autosave(ctx: Workspace) {
  const { page, browser, visible, previewLoaded, here, baseline } = ctx;
  await waitForWorkEditor(page);
  check(await page.eval<boolean>(`(() => {
    const script = document.createElement("script");
    script.textContent = 'document.documentElement.dataset.inlineRan = "yes"';
    document.head.append(script);
    return !document.documentElement.dataset.inlineRan;
  })()`), "the editor's CSP blocks inline script");
  check(await page.eval<boolean>("!Array.from(document.querySelectorAll('#work-editor button')).length"), "the editor has no Save button");
  check(!await visible("#work-save-retry"), "the retry action is hidden until a request fails");
  check(await page.eval<boolean>('document.querySelectorAll(".preview-short .contrast-frames rect").length === 4'), "the initial preview has four faint blocks");
  const beforeShade = await workRevision(page);
  check(await page.eval<boolean>(`(() => {
    const card = document.querySelector(".preview-short .proof-card");
    const previous = getComputedStyle(card.querySelector(".shade")).backgroundImage;
    document.querySelector("#work-contrast details").open = true;
    const top = card.getBoundingClientRect().top + window.scrollY;
    card.dataset.testTop = String(top);
    document.querySelector('.appearance-option:has(input[value="deep"]) label').click();
    return card.querySelector(".shade-deep") !== null
      && getComputedStyle(card.querySelector(".shade")).backgroundImage !== previous
      && card.getBoundingClientRect().top + window.scrollY === top
      && getComputedStyle(document.querySelector("#work-checking")).visibility === "visible";
  })()`), "shade changes the HTML card before the save");
  await waitForWorkSave(page, beforeShade, "the shade saves");
  check(await page.eval<boolean>(`(() => {
    const card = document.querySelector(".preview-short .proof-card");
    const contrast = document.querySelector("#work-contrast");
    return card.getBoundingClientRect().top + window.scrollY === Number(card.dataset.testTop)
      && document.querySelectorAll(".preview-short .contrast-frames rect").length === 1
      && contrast.querySelector("details").open
      && contrast.textContent.includes("對比 2.16")
      && getComputedStyle(document.querySelector("#work-checking")).visibility === "hidden";
  })()`), "the saved contrast updates without moving the card or closing the details");
  check(await page.eval<boolean>(`(() => {
    document.querySelector('input[name="appearance"][value="deep"]').focus();
    return document.activeElement.checked;
  })()`), "the selected radio receives keyboard focus");
  await ctx.keyPress("ArrowRight", 39);
  check(await page.eval<boolean>(`document.querySelector('input[name="appearance"]:checked').value === "deep"
    && document.querySelector(".preview-short .proof-card").classList.contains("ink-dark")
    && !document.querySelector(".preview-short .shade")`), "the arrow key previews ink without selecting it");
  await ctx.keyPress("Enter", 13);
  check(await page.eval<boolean>(`document.querySelector('input[name="appearance"]:checked').value === "ink"`), "Enter selects ink");
  const workUrl = await here();
  await loads(page, () => page.click("#work-submit button"));
  check(await visible("#work-submit-note") && await page.eval<boolean>('document.querySelector("#work-submit button").disabled'), "an incomplete draft can read the terms and see the missing fields");
  await baseline("details", { focus: "#name" });
  check(await page.eval<boolean>(`(() => {
    const terms = document.querySelector("section.terms");
    const pane = terms.closest(".submission");
    terms.scrollIntoView({ block: "start" });
    return pane.scrollTop > 0 && terms.scrollHeight === terms.clientHeight;
  })()`), "terms scroll with the submission page");
  await ctx.tabTo("input[name=rights]", 30);
  await ctx.keyPress("Tab", 9);
  await page.waitForFocus("input[name=agree]:focus-visible", "the two confirmations are consecutive in the tab order");
  for (const w of [1024, 1440, 1920]) {
    await ctx.width(w);
    await page.eval('document.querySelector("section.terms").scrollIntoView({ block: "start" })');
    const termsFile = `studio-terms-${w}.png`;
    writeFileSync(join(ctx.screens, termsFile), await page.capturePng(termsFile));
    check(await page.eval<boolean>(`(() => {
      document.querySelector("#work-submit").scrollIntoView({ block: "end" });
      return document.activeElement.getBoundingClientRect().top > 0
        && document.querySelector("#work-submit-note").getBoundingClientRect().bottom < innerHeight;
    })()`), w + ": missing fields and agreement are visible together");
    // Full-page capture resets the scroll position of the submission pane.
    await page.eval("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    const file = `studio-missing-${w}.png`;
    writeFileSync(join(ctx.screens, file), await page.capturePng(file));
  }
  await ctx.width(DESKTOP);
  const plants = 'input[name="subject"][value="plants"]';
  await page.click(plants);
  must(await page.eval<boolean>(`document.querySelector(${JSON.stringify(plants)}).checked`), "plants is selected");
  const beforeName = await workRevision(page);
  await page.type("#name", "百");
  await waitForWorkSave(page, beforeName, "a pause while typing saves the settings");
  check(await page.eval<boolean>('document.activeElement.id === "name" && document.activeElement.value === "百"'), "autosave keeps focus and the draft name");
  const beforeNameSuffix = await workRevision(page);
  await page.send("Input.insertText", { text: "合" });
  await waitForWorkSave(page, beforeNameSuffix, "the complete name saves");
  await page.waitFor<boolean>(`document.querySelector("h1").textContent === "送審：百合"
    && !document.querySelector("#work-submit button").disabled`, "the settings autosave");
  await page.click("input[name=rights]");
  const otherTab = await browser.newPage();
  await otherTab.goto(await here());
  await page.send("Page.bringToFront");
  await page.send("Network.setBlockedURLs", { urls: [workUrl] });
  await page.type("#name", "花");
  check(await page.eval<boolean>(`document.querySelector("#work-save-status").textContent === "儲存中"
    && document.querySelector("#work-submit button").disabled
    && !document.querySelector("input[name=rights]").checked
    && !dispatchEvent(new Event("beforeunload", { cancelable: true }))`), "an unsaved change disables submission and warns before leaving");
  await page.waitFor<boolean>('document.querySelector("#work-save-status").textContent === "儲存失敗"', "a failed request appears in the toolbar");
  check(await visible("#work-save-retry") && await page.eval<boolean>('document.querySelector("#work-submit button").disabled'), "a failed save can be retried and submission stays disabled");
  const errors = block("studio.md", "作品的錯誤訊息");
  check(await page.text("#work-save-error") === errors[17], "the failed request explains how to retry");
  await baseline("save-error", { error: "#work-save-error" });
  await page.send("Network.setBlockedURLs", { urls: [] });
  const beforeRetry = await workRevision(page);
  await page.click("#work-save-retry");
  await waitForWorkSave(page, beforeRetry, "the retry saves");
  check(await page.eval<boolean>(`document.querySelector("h1").textContent === "送審：" + document.querySelector("#name").value
    && !document.querySelector("#work-submit button").disabled`), "retry saves the original edit and enables submission");
  check(await page.eval<boolean>('dispatchEvent(new Event("beforeunload", { cancelable: true }))'), "a saved work can be left without a warning");
  const beforeRestore = await workRevision(page);
  await page.eval(`(() => {
    const name = document.querySelector("#name");
    name.value = "百合";
    name.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await waitForWorkSave(page, beforeRestore, "the original name saves again");
  check(await page.text("h1") === "送審：百合", "the original name is restored");
  await otherTab.send("Page.bringToFront");
  await otherTab.type("#name", "舊");
  await otherTab.waitFor(`document.querySelector("#work-save-error").innerText === ${JSON.stringify(errors[16])}`, "the stale editor is told to reload");
  check(await otherTab.eval<boolean>('!document.querySelector("#work-save-error").hidden && document.querySelector("#work-submit button").disabled'),
    "a stale tab cannot submit its unsaved edit");
  await tabTools(otherTab, ctx.screens).baseline("conflict", { error: "#work-save-error" });
  await browser.send("Target.closeTarget", { targetId: otherTab.targetId });
  await page.send("Page.bringToFront");
  await loads(page, () => page.click("[data-back]"));
  check(await here() === workUrl && await page.eval<boolean>(`(() => {
    const previews = [...document.querySelectorAll(".preview-thumbnails .current-face, .preview-comment-face img")];
    return previews.length === 2 && previews.every((img) => img.alt === "百合")
      && !document.querySelector(".preview-short .contrast-frames rect");
  })()`), "the saved name and contrast survive returning to the canvas");
  check(await page.text("h1") === "百合", "the first tab's saved name survives the conflict");
}

async function replacePicture(ctx: Workspace, images: Awaited<ReturnType<typeof upload>>) {
  const { page, customInput, out, choose, shot, here, visible, previewLoaded, pictureUrl, comparisonMeasurements, workFields } = ctx;
  const { files, doubleFace, conversionCopy, dimensionsProblem, convertedSummary, sourcePreview, storedPicture, measurePreview } = images;
  const workUrl = await here();
  const [dropHint, uploading, replaced, restored, , , comparePictures] = block("studio.md", "作品預覽裡的換圖");

  const darkPicture = join(out, "replacement.png");
  writeFileSync(darkPicture, await png(new Canvas(FACE_WIDTH, FACE_HEIGHT, [24, 46, 54])));
  const replacementSettings = async () => {
    const fields = new URLSearchParams(await workFields());
    fields.delete("revision");
    return fields.toString();
  };
  const savedFields = await replacementSettings();
  const savedPicture = await pictureUrl();
  const originalPixels = await storedPicture();
  const savedMeasurements = await comparisonMeasurements();
  const stateBeforeReplacement = await page.text("#current-work-state");
  const drag = async (selector: string, file: string, beforeDrop?: () => Promise<void>): Promise<void> => {
    const point = await page.eval<{ x: number; y: number }>(`(() => {
      const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: (rect.left + rect.right) / 2, y: rect.top + Math.min(100, rect.height / 2) };
    })()`);
    const dispatch = (type: string) => page.send("Input.dispatchDragEvent", {
      type, ...point, data: { items: [], files: [file], dragOperationsMask: 1 },
    });
    await dispatch("dragEnter");
    await dispatch("dragOver");
    await beforeDrop?.();
    await dispatch("drop");
  };
  const dropZone = ".work-preview";
  const waitForCopy = (selector: string, copy: string | undefined): Promise<boolean> =>
    page.waitFor<boolean>(`document.querySelector(${JSON.stringify(selector)}).textContent === ${JSON.stringify(copy)}`, copy ?? selector);
  await drag(".work-toolbar", darkPicture);
  check(await here() === workUrl && await pictureUrl() === savedPicture, "a file dropped outside the preview neither navigates nor replaces the picture");
  await page.click('input[name="preview"][value="custom"]');
  await page.type(customInput, "alice.studio");
  await drag(dropZone, darkPicture, async () => {
    check(await visible("#picture-drop-hint") && await page.text("#picture-drop-hint") === dropHint
      && await page.eval<boolean>('getComputedStyle(document.querySelector(".work-preview")).outlineStyle === "dashed"'), "the preview has a visible drop hint and outline");
  });
  await waitForCopy("#picture-status", uploading);
  await waitForCopy("#picture-status", replaced);
  await previewLoaded("short");
  check(await storedPicture() !== originalPixels, "the replacement changes the saved pixels");
  check(await replacementSettings() === savedFields && await pictureUrl() !== savedPicture
    && await comparisonMeasurements() !== savedMeasurements
    && await page.text("#current-work-state") !== stateBeforeReplacement, "drop replaces the picture and updates its checks while keeping the saved settings");
  await shot("studio-replace-drop-success.png");

  check(await page.text("#picture-compare") === comparePictures?.slice(2, -2), "the comparison control uses the copy file");
  await page.click("#picture-compare");
  await page.waitFor<boolean>(`["#picture-before img.face", "#picture-after img.face"].every((selector) => document.querySelector(selector)?.naturalWidth > 0)`, "both pictures load");
  check(await page.eval<boolean>(`(() => {
    const before = document.querySelector("#picture-before .proof-card");
    const after = document.querySelector("#picture-after .proof-card");
    const pixel = (card) => {
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(card.querySelector("img.face"), 0, 0);
      return ctx.getImageData(0, 0, 1, 1).data.join(",");
    };
    return before.querySelector("img.face").src.startsWith("blob:")
      && before.querySelector("img.face").src !== after.querySelector("img.face").src
      && pixel(before) !== pixel(after) && pixel(after) === "24,46,54,255"
      && before.querySelector(".card-account").textContent === "@alice.studio"
      && before.querySelector(".card-account").textContent === after.querySelector(".card-account").textContent
      && before.className === after.className
      && before.getBoundingClientRect().right < after.getBoundingClientRect().left
      && before.getBoundingClientRect().top === after.getBoundingClientRect().top;
  })()`), "comparison renders side by side with the same test account and appearance");
  await shot("studio-replace-comparison.png");
  await page.click("#picture-compare");
  const replacement = await pictureUrl();
  const measurements = await comparisonMeasurements();
  await choose("#replacement-picture", files.small);
  await page.waitFor('document.querySelector("dialog[open]")', "replacement crop");
  await page.click("[data-crop-cancel]");
  await page.waitFor('!document.querySelector("dialog") && !document.querySelector("#picture-status").textContent', "cancel replacement");
  check(await pictureUrl() === replacement && await replacementSettings() === savedFields
    && await comparisonMeasurements() === measurements, "a cancelled crop keeps the picture, settings, and checks");
  await shot("studio-replace-crop-cancel.png");

  await page.click("#picture-restore");
  await waitForCopy("#picture-status", restored);
  await previewLoaded("short");
  check(await storedPicture() === originalPixels, "restore brings back the original saved pixels");
  check(!await visible("#picture-comparison") && !await visible("#picture-restore")
    && await replacementSettings() === savedFields && await comparisonMeasurements() === savedMeasurements, "restore writes the original picture and brings back its checks");
  await shot("studio-replace-restore.png");
  const canvasFixture = async (type: string, width: number, height: number, paint: string, space = "srgb") =>
    Buffer.from(await page.eval<string>(`(() => {
      const canvas = document.createElement("canvas");
      canvas.width = ${width};
      canvas.height = ${height};
      const ctx = canvas.getContext("2d", { colorSpace: ${JSON.stringify(space)} });
      ${paint}
      return canvas.toDataURL(${JSON.stringify(type)}, 0.95).split(",")[1];
    })()`), "base64");

  const webp = join(out, "source.webp");
  writeFileSync(webp, await canvasFixture("image/webp", FACE_WIDTH, FACE_HEIGHT,
    'ctx.fillStyle = "#297ca4"; ctx.fillRect(0, 0, canvas.width, canvas.height);'));
  const wide = join(out, "source-display-p3.png");
  const wideBytes = await canvasFixture("image/png", FACE_WIDTH, FACE_HEIGHT,
    'ctx.fillStyle = "color(display-p3 0.75 0.45 0.2)"; ctx.fillRect(0, 0, canvas.width, canvas.height);', "display-p3");
  must(wideBytes.includes("iCCP"), "the wide-gamut fixture embeds an ICC profile");
  writeFileSync(wide, wideBytes);

  const jpeg = join(out, "source-exif.jpg");
  const portrait = await canvasFixture("image/jpeg", 638, 1011,
    'ctx.fillStyle = "#e01020"; ctx.fillRect(0, 0, canvas.width, canvas.height / 2);'
    + 'ctx.fillStyle = "#1020e0"; ctx.fillRect(0, canvas.height / 2, canvas.width, canvas.height / 2);');
  // APP1, Exif, little-endian TIFF IFD with one SHORT (orientation = rotate 90° clockwise).
  const exif = Buffer.from("ffe1002245786966000049492a0008000000010012010300010000000600000000000000", "hex");
  writeFileSync(jpeg, Buffer.concat([portrait.subarray(0, 2), exif, portrait.subarray(2)]));

  const noReplacement = () => page.browser.requests.filter(({ method, url }) =>
    method === "POST" && new URL(url).pathname === new URL(workUrl + "/picture").pathname).length;
  const beforeConversions = noReplacement();
  await page.eval(`(() => {
    const decode = window.createImageBitmap;
    window.createImageBitmap = async (...args) => {
      window.createImageBitmap = decode;
      await new Promise((resolve) => { window.releaseFirstPicture = resolve; });
      return decode(...args);
    };
  })()`);
  await drag(dropZone, jpeg);
  await page.waitFor<boolean>('typeof window.releaseFirstPicture === "function"', "the JPEG decode is held");
  await drag(dropZone, webp);
  await page.eval("window.releaseFirstPicture()");
  const latest = await sourcePreview("#replacement-picture-preview");
  check(!await visible("#work-appearance, #work-contrast"), "a pending conversion hides actions on the previous card");
  check(latest.left[0]! < 60 && latest.left[1]! > 100 && latest.left[2]! > 140,
    "a WebP dropped during JPEG conversion replaces the pending preview");
  await page.click("#replacement-picture-preview [data-picture-cancel]");
  check(await visible("#work-appearance") && await visible("#work-contrast"), "cancel restores the saved card's controls");

  const cases = [
    { label: "Exif JPEG", size: "1011×638", pick: () => drag(dropZone, jpeg) },
    { label: "Display P3 PNG", size: "2022×1276", pick: async () => { await choose("#replacement-picture", wide); await page.clickButton("換圖"); } },
    { label: "WebP", size: "2022×1276", pick: () => drag(dropZone, webp) },
  ];
  for (const [index, { label, size, pick }] of cases.entries()) {
    const start = performance.now();
    await pick();
    const converted = await sourcePreview("#replacement-picture-preview");
    check(await page.text("#replacement-picture-preview figcaption") === convertedSummary(size)
      && noReplacement() === beforeConversions + index, `${label} is visible at submission size before the replacement POST`);
    if (label === "Exif JPEG") {
      check(converted.left[2]! > 200 && converted.left[0]! < 30 && converted.right[0]! > 200 && converted.right[2]! < 50,
        "Exif orientation rotates the blue half to the left and red half to the right", JSON.stringify(converted));
    } else if (label === "Display P3 PNG") {
      // sRGB equivalent of the P3 fixture, allowing for 8-bit source and output rounding.
      check(converted.left.every((channel, i) => Math.abs(channel - [204, 109, 30][i]!) <= 3),
        "Display P3 pixels are converted to sRGB", JSON.stringify(converted.left));
    }
    console.log(`       ${label} preview and pixel readback: ${Math.round(performance.now() - start)} ms`);
    await page.clickButton("確認換圖");
    await waitForCopy("#picture-status", replaced);
    check(await storedPicture() === converted.hash, `${label} reaches Studio as an opaque submission PNG matching the preview`);
  }

  // At maximum zoom only the rightmost 1011 × 638 pixels are green.
  const landscape = join(out, "landscape.png");
  const vertical = await canvasFixture("image/png", 1200, 2400,
    'ctx.fillStyle = "#f00"; ctx.fillRect(0, 0, 1200, 2400);'
    + 'ctx.fillStyle = "#187834"; ctx.fillRect(281, 0, 638, 1011);');
  // The PNG eXIf chunk takes just the TIFF data from the JPEG APP1 above.
  writeFileSync(landscape, Buffer.concat([vertical.subarray(0, 33), pngChunk("eXIf", exif.subarray(10)), vertical.subarray(33)]));
  await drag(dropZone, landscape);
  await page.waitFor('document.querySelector("dialog[open]")', "landscape crop");
  const maximize = async () => {
    await page.eval('document.querySelector("dialog input").focus()');
    await ctx.keyPress("End", 35);
  };
  await maximize();
  await page.click("[data-crop-reset]");
  check(await page.eval('document.querySelector("dialog input").value === "0"'), "reset returns to the full height");
  await maximize();
  const point = await page.eval<{ x: number; y: number }>(`(() => {
    const box = document.querySelector("dialog canvas").getBoundingClientRect();
    return { x: Math.floor(box.right - 10), y: Math.floor(box.y + box.height / 2) };
  })()`);
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
  for (const x of [point.x - 20, 100]) {
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: point.y, button: "left", buttons: 1 });
  }
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 100, y: point.y, button: "left" });
  await shot("studio-replace-cropped.png");
  check(await page.eval(`(() => {
    const canvas = document.querySelector("dialog canvas");
    const view = canvas.getContext("2d");
    return [0.2, 0.8].every(x => [0.2, 0.8].every(y =>
      view.getImageData(canvas.width * x, canvas.height * y, 1, 1).data[1] === 120));
  })()`), "drag reaches the right edge and the framed area is green");
  await page.click("[data-crop-confirm]");
  await waitForCopy("#picture-status", replaced);
  const expected = new Canvas(FACE_WIDTH, FACE_HEIGHT, [24, 120, 52]);
  check(await storedPicture() === createHash("sha256").update(expected.rgb).digest("hex"),
    "the PNG contains only the framed pixels, without margins, overlay or blank edges");

  const nearLimit = join(out, "source-near-24mib.png");
  // Controlled noise yields a source near 24 MiB at the largest permitted
  // integer multiple of the template. Produce it from scratch in each run.
  doubleFace.rgb.fill(127);
  let noise = 0x53a9;
  for (let i = 0; i < contract.sourceImage.maxBytes - 128 * 1024; i++) {
    noise ^= noise << 13;
    noise ^= noise >>> 17;
    noise ^= noise << 5;
    doubleFace.rgb[i] = noise & 0xff;
  }
  const nearBytes = await png(doubleFace);
  must(nearBytes.length <= contract.sourceImage.maxBytes && nearBytes.length > 23 * 1048576,
    "the large PNG fixture is near the source byte limit", String(nearBytes.length));
  writeFileSync(nearLimit, nearBytes);
  const beforeCancel = noReplacement();
  await measurePreview("near-24-MiB PNG", nearBytes.length, "#replacement-picture-preview", () => drag(dropZone, nearLimit));
  await page.click("#replacement-picture-preview [data-picture-cancel]");
  check(noReplacement() === beforeCancel, "canceling the converted preview sends no picture");

  const transparent = join(out, "transparent.png");
  writeFileSync(transparent, await canvasFixture("image/png", FACE_WIDTH * 2, FACE_HEIGHT * 2,
    'ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.clearRect(1999, 1201, 1, 1);'));
  const short = join(out, "source-too-small.png");
  writeFileSync(short, await png(new Canvas(1011, 637, [0, 0, 0])));
  const overBytes = join(out, "source-too-many-bytes.png");
  writeFileSync(overBytes, "");
  truncateSync(overBytes, contract.sourceImage.maxBytes + 1);
  const pngBytes = readFileSync(darkPicture);
  const big = join(out, "source-too-many-pixels.png");
  const bigHeader = Buffer.from(pngBytes);
  bigHeader.writeUInt32BE(FACE_WIDTH * 3, 16);
  bigHeader.writeUInt32BE(FACE_HEIGHT * 3, 20);
  bigHeader.writeUInt32BE(crc32(bigHeader.subarray(12, 29)), 29);
  writeFileSync(big, bigHeader);
  const tooWide = join(out, "source-too-wide.png");
  bigHeader.writeUInt32BE(9000, 16);
  bigHeader.writeUInt32BE(5680, 20);
  bigHeader.writeUInt32BE(crc32(bigHeader.subarray(12, 29)), 29);
  writeFileSync(tooWide, bigHeader);

  function pngChunk(name: string, data: Buffer): Buffer {
    const chunk = Buffer.concat([Buffer.alloc(4), Buffer.from(name), data, Buffer.alloc(4)]);
    chunk.writeUInt32BE(data.length, 0);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
    return chunk;
  }
  const animation = join(out, "animation.png");
  const frame = Buffer.alloc(26);
  frame.writeUInt32BE(FACE_WIDTH, 4);
  frame.writeUInt32BE(FACE_HEIGHT, 8);
  frame.writeUInt16BE(1, 20);
  const second = Buffer.from(frame);
  second.writeUInt32BE(1, 0);
  const chunks = [];
  for (let at = 33; at < pngBytes.length;) {
    const length = pngBytes.readUInt32BE(at);
    if (pngBytes.toString("ascii", at + 4, at + 8) === "IDAT") chunks.push(pngBytes.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  writeFileSync(animation, Buffer.concat([
    pngBytes.subarray(0, 33), pngChunk("acTL", Buffer.from([0, 0, 0, 2, 0, 0, 0, 0])),
    pngChunk("fcTL", frame), pngBytes.subarray(33, -12), pngChunk("fcTL", second),
    pngChunk("fdAT", Buffer.concat([Buffer.from([0, 0, 0, 2]), ...chunks])), pngBytes.subarray(-12),
  ]));
  const highAlpha = join(out, "source-16bit-alpha.png");
  const ihdr = pngBytes.subarray(16, 29);
  const highAlphaHeader = Buffer.from(ihdr);
  highAlphaHeader[8] = 16;
  highAlphaHeader[9] = 6;
  const row = 1 + FACE_WIDTH * 8;
  const samples = Buffer.alloc(row * FACE_HEIGHT, 255);
  for (let y = 0; y < FACE_HEIGHT; y++) samples[y * row] = 0;
  samples[8] = 254; // The first alpha is 65534, which an 8-bit readback could round to 255.
  writeFileSync(highAlpha, Buffer.concat([pngBytes.subarray(0, 8), pngChunk("IHDR", highAlphaHeader),
    pngChunk("IDAT", deflateSync(samples)), pngChunk("IEND", Buffer.alloc(0))]));
  const cmyk = join(out, "source-cmyk.jpg");
  // ImageMagick: magick -size 8x8 xc:'#e01020' -colorspace CMYK -strip -quality 90 cmyk.jpg
  writeFileSync(cmyk, Buffer.from(
    "/9j/7gAOQWRvYmUAZAAAAAAC/9sAQwADAgIDAgIDAwMDBAMDBAUIBQUEBAUKBwcGCAwKDAwLCgsLDQ4SEA0OEQ4LCxAWEBETFBUV"
    + "FQwPFxgWFBgSFBUU/9sAQwEDBAQFBAUJBQUJFA0LDRQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQU"
    + "FBQUFBQU/8AAFAgACAAIBAERAAIRAQMRAQQRAP/EABUAAQEAAAAAAAAAAAAAAAAAAAcJ/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/E"
    + "ABUBAQEAAAAAAAAAAAAAAAAAAAcJ/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAA4EAQACEQMRBAAAPwBgKaY6gD//2Q==", "base64"));
  const beforeRefusals = noReplacement();
  const stillStored = await pictureUrl();
  for (const [file, problem] of [
    [short, dimensionsProblem.replace("1010×638", "1011×637")],
    [overBytes, conversionCopy[8]],
    [big, conversionCopy[10]?.replace("9000×5680", "6066×3828")],
    [tooWide, conversionCopy[10]],
    [animation, conversionCopy[11]],
    [transparent, conversionCopy[12]],
    [cmyk, conversionCopy[13]],
    [highAlpha, conversionCopy[17]],
  ] as const) {
    await drag(dropZone, file);
    await waitForCopy("#picture-error", problem);
    check(noReplacement() === beforeRefusals && await pictureUrl() === stillStored,
      `${file.slice(out.length + 1)} is refused before upload and keeps the prior picture`);
  }
  const srgb = join(out, "source-srgb-cicp.png");
  const standard = readFileSync(files.face);
  const tagged = Buffer.concat([standard.subarray(0, 33), pngChunk("cICP", Buffer.from([1, 13, 0, 1])), standard.subarray(33)]);
  writeFileSync(srgb, tagged);
  await page.eval(`(() => {
    const set = FormData.prototype.set;
    FormData.prototype.set = function (name, value, ...rest) {
      if (name === "picture" && value instanceof Blob) window.sentPicture = value;
      return set.call(this, name, value, ...rest);
    };
  })()`);
  await choose("#replacement-picture", srgb);
  await page.clickButton("換圖");
  await waitForCopy("#picture-status", replaced);
  check(await visible("#picture-restore") && await replacementSettings() === savedFields, "the file form uses the same replacement flow");
  const sentHash = await page.eval<string>(`(async () => {
    const digest = await crypto.subtle.digest("SHA-256", await window.sentPicture.arrayBuffer());
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  })()`);
  check(sentHash === createHash("sha256").update(tagged).digest("hex"),
    "a PNG with standard sRGB cICP is sent byte for byte without asking for conversion");
  const noBitmap = await page.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.createImageBitmap = undefined" });
  await page.goto(workUrl);
  check(await visible("#replacement-picture-fallback")
    && await page.text("#replacement-picture-fallback") === conversionCopy[1], "without browser conversion, the picker explains the PNG fallback");
  await drag(dropZone, webp);
  await waitForCopy("#picture-error", conversionCopy[1]);
  const minimum = join(out, "source-minimum.png");
  writeFileSync(minimum, await png(new Canvas(1011, 638, [0, 0, 0])));
  const beforeFallback = noReplacement();
  await choose("#replacement-picture", minimum);
  await page.clickButton("換圖");
  await waitForCopy("#picture-error", conversionCopy[1]);
  check(noReplacement() === beforeFallback, "without browser conversion, a minimum-size PNG is refused before upload");
  await choose("#replacement-picture", files.face);
  await page.clickButton("換圖");
  await waitForCopy("#picture-status", replaced);
  check(!await visible("#replacement-picture-preview"), "the PNG fallback still uploads a conforming PNG");
  await page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: noBitmap.identifier });
  await page.goto(workUrl);
  check(!await visible("#picture-restore") && !await visible("#picture-comparison"), "the replacement history is gone after leaving the page");
}

async function editorLayout(ctx: Workspace) {
  const { page, width, here, sideways, visible, baseline, both, tabTo } = ctx;
  for (const w of [1024, 1440, 1920]) {
    await width(w);
    await page.waitFor<boolean>(`(() => {
      const card = document.querySelector(".preview-short .proof-card").getBoundingClientRect();
      const frame = document.querySelector(".preview-card-window").getBoundingClientRect();
      const inspector = document.querySelector(".work-settings").getBoundingClientRect();
      return card.width > 0 && card.left >= frame.left && card.right <= frame.right + 1
        && card.top >= frame.top && card.bottom <= frame.bottom + 1 && frame.right <= inspector.left;
    })()`, w + ": the entire card fits beside the inspector");
    check(!await sideways() && !await visible(".work-list, .work-menu"), w + ": no sidebar or document overflow");
  }
  await width(DESKTOP);
  const comparisonResults = block("studio.md", "組合的對比").slice(0, 2).map((line) => line.split("N"));
  const comparisonRows = () => page.eval<number>(`new Set([...document.querySelectorAll(".appearance-option")].map(
    (option) => option.getBoundingClientRect().top)).size`);
  check(await comparisonRows() === 5 && await page.eval<boolean>(`(() => {
    const options = [...document.querySelectorAll(".appearance-option")];
    return options.length === 5 && options.every((option) => {
      const result = option.querySelector(".appearance-result").textContent;
      return ${JSON.stringify(comparisonResults)}.some(([before, after]) =>
        result.startsWith(before) && result.endsWith(after) && Number(result.slice(before.length, -after.length)) >= 1);
    }) && options.map((option) => {
      const preview = option.querySelector(".appearance-short .proof-card");
      return preview.matches(".ink-dark") ? "ink" : preview.querySelector(".shade-deep") ? "deep"
        : preview.querySelector(".shade-light") ? "light" : preview.querySelector(".shade") ? "standard" : "none";
    }).join(",") === "none,light,standard,deep,ink"
      && getComputedStyle(document.querySelector(".appearance-option:has(:checked) .appearance-selected")).visibility === "visible";
  })()`), "desktop: five appearances, comparison results and selection occupy the inspector");
  await page.eval('document.querySelector("#work-appearance").scrollIntoView({ block: "nearest" })');
  await page.waitFor<boolean>('document.querySelector(".appearance-short img").naturalWidth > 0', "the comparison images load");
  await markAtTopLeft(ctx, "desktop: work");
  await both("work");
  await baseline("work", { focus: "#work-submit button" });
  await width(PHONE);
  await page.goto(await here());
  await markAtTopLeft(ctx, "phone: work");
  await tabTo("a.home-mark", 3);
  check(await visible(".phone-only") && await visible("[data-back]") && !await visible("input[type=file], .work-preview, .work-settings, #work-submit, #work-save-status"), "phone: the return link and desktop notice are visible, with no upload or editor");
  await width(DESKTOP);
  await loads(page, () => page.click("[data-back]"));
  await page.waitFor('document.querySelector(".works img")?.naturalWidth > 0', "the work's artwork loads in the portfolio");
  const quota = block("studio.md", "設計師的作品")[2]!.replace("2 件", "1 件");
  check((await page.text("main")).includes(quota)
    && await page.eval('document.querySelectorAll(".works > li").length === 1')
    && (await page.text(".works .card-account")) === ALICE.threads, "the designer's page lists the work as a complete card", await page.text("main"));
  check(/\/#work-[0-9a-f]{32}$/.test(await here()), "return targets the newly uploaded work");
  await both("works");
  await baseline("works", { focus: ".works a" });
}

async function editorWithoutScript(ctx: Workspace, file: string) {
  const { page, ORIGIN, visible, previewLoaded, choose, customChoice, customInput, contextChoice, showsAccount, pictureUrl } = ctx;
  // The designer submits it (#770).
  const work = await page.eval<string>("document.querySelector('.works a').getAttribute('href')");
  await page.send("Emulation.setScriptExecutionDisabled", { value: true });
  await page.goto(`${ORIGIN}${work}`);
  check(await page.eval<boolean>(`document.querySelector('input[name=appearance][value=ink]').checked
    && document.querySelector("h1").textContent === "百合"`), "the saved appearance and name survive a reload");
  await previewLoaded("short");
  check(!(await visible(customChoice)) && !(await visible(customInput)) && await showsAccount("alice"),
    "without JavaScript the custom controls stay hidden and the short account is shown");
  check(!(await visible(contextChoice("standard"))) && await visible('[data-preview-part="standard"]')
    && !(await visible('[data-preview-part="small"], #preview-zoom')),
    "without JavaScript the standard card is the only preview context");
  await page.click('input[name="preview"][value="long"]');
  check(await showsAccount("the.longest_threads.username30"), "both fixed account previews switch without JavaScript");
  const saveWithoutScript = block("studio.md", "一件作品").find((line) => line === "[ 儲存作品 ]")!.slice(2, -2);
  await page.click('.appearance-option:has(input[value="standard"]) label');
  await loads(page, () => page.clickButton(saveWithoutScript));
  check(await page.eval<boolean>('document.querySelector("input[name=appearance]:checked").value === "standard"'), "the appearance form saves with JavaScript disabled");
  await page.click('.appearance-option:has(input[value="ink"]) label');
  await loads(page, () => page.clickButton(saveWithoutScript));
  const beforePlainReplacement = await pictureUrl();
  await choose("#replacement-picture", file);
  await loads(page, () => page.clickButton("換圖"));
  check(await pictureUrl() !== beforePlainReplacement && !await visible("#picture-restore, #picture-drop-hint"),
    "without JavaScript the right-hand form replaces the picture");
  return work;
}

/** Make the same draft for a review-only run, without exercising conversion or autosave. */
async function readyForReview({ page, out, choose }: Workspace) {
  const { files } = await artwork(out);
  await choose("#picture", files.face);
  await loads(page, () => page.click('form[action="/works"] button[type=submit]'));
  await page.click('.appearance-option:has(input[value="ink"]) label');
  await loads(page, () => page.click('button[form="work-editor"]'));
  await loads(page, () => page.click("#work-submit button"));
  await page.type("#name", "百合");
  await page.click('input[name="subject"][value="plants"]');
  await loads(page, () => page.click("#work-editor button"));
  await loads(page, () => page.click("[data-back]"));
  return page.eval<string>("location.pathname");
}

async function submit(ctx: Workspace, work: string, first = false, onPhone = false) {
  const { browser, page, both, baseline } = ctx;
  const entry = onPhone ? ".work-return .phone-only a" : "#work-submit button";
  await loads(page, () => page.click(entry));
  must((await page.text("h1")) === "送審：百合" && (await page.text(".terms")).length > 0, "the page that submits a work opens, with the terms on it", await page.text("body"));
  check(await page.eval<boolean>("document.querySelector('#name').value === '百合' && document.querySelector('input[name=subject][value=plants]').checked"), "the saved name and topic are filled in");
  if (onPhone) {
    check(await page.text(".submission .phone-only") === "署名：@alice", "phone: the submission shows the credit");
    check(await page.eval(`[...document.querySelectorAll(".submission label.check")].every(label => label.getBoundingClientRect().height >= 44)`),
      "phone: the submission checkbox labels are at least 44px high");
    const revision = await workRevision(page);
    await page.send("Fetch.enable", { patterns: [{ urlPattern: "*" + work, resourceType: "Fetch", requestStage: "Request" }] });
    const { requestId } = await page.during("Fetch.requestPaused", () => page.click('input[name="subject"][value="taiwan"]'));
    await page.send("Fetch.failRequest", { requestId, errorReason: "Failed" });
    await page.send("Fetch.disable");
    await page.waitFor('document.querySelector("#work-save-retry").getClientRects().length > 0', "phone: a failed save offers a retry");
    check(await page.eval('document.querySelector("#work-confirm button[type=submit]").disabled'), "phone: a failed edit cannot be submitted");
    await page.click("#work-save-retry");
    await waitForWorkSave(page, revision, "the new category saves on a phone");
    check(await ctx.sideways() === 0, "phone: the submission form fits the viewport");
  }
  if (first) {
    await baseline("submission", { focus: "#name" });
    await both("submit");
    await baseline("submit", { focus: "input[name=rights]" });
  }
  // Both boxes are required by the browser as well as the server.
  check(await page.eval<boolean>("!document.querySelector('input[name=rights]:checked, input[name=agree]:checked')"), "both boxes start unchecked");
  for (const [only, missing] of [["agree", "rights"], ["rights", "agree"]]) {
    await page.click(`input[name="${only}"]`);
    const before = browser.requests.length;
    await page.clickButton("送審");
    check(await page.eval<boolean>(`document.querySelector('input[name="${missing}"]').validity.valueMissing`)
      && !browser.requests.slice(before).some(r => r.method === "POST"), `${only} alone cannot submit the work`);
    await page.click(`input[name="${only}"]`);
  }
  await page.click('input[name="rights"]');
  await page.click('input[name="agree"]');
  await loads(page, () => page.clickButton("送審"));
  const selected = "#work-" + work.split("/").at(-1);
  const [notice] = block("studio.md", "作品送審成功");
  must((await page.eval<string>("location.pathname")) === "/" && await page.text(`${selected} + [role=status]`) === notice!.replace("海棠花玻璃・夜晚", "百合"),
    "送審: the wall confirms and identifies the submitted work", await page.text("body"));
  await page.waitFor(`document.querySelector('${selected}').matches(':target')`, "the submitted work is targeted");
  if (first) await page.waitFor("location.search.includes('state=draft')", "the wall keeps the draft filter");
  await loads(page, () => page.click(selected));
  must((await page.eval<string>("location.pathname")) === work && (await page.text("main")).includes("這件作品正在等待審核。") && (await page.text("main")).includes("植物"), "the selected work is in review", await page.text("body"));
}

async function review(ctx: Workspace, reviewer: StudioBrowser["page"], work: string) {
  const { page, studio, ORIGIN, screens, both, width, visible, here, baseline } = ctx;
  const { width: widthOf, shot: shotOf, sideways: reviewSideways } = tabTools(reviewer, screens);
  /** The button of the form that is sent to `action` for `email`. */
  const buttonOf = (action: string, email: string): string => `form[action="${action}"] input[value="${email}"] ~ button`;
  await page.send("Emulation.setScriptExecutionDisabled", { value: false });
  await page.goto(`${ORIGIN}/?state=draft`);
  await loads(page, () => page.click(`a[href="${work}"]`));
  await submit(ctx, work, true);
  await both("work-in-review");
  check(!await visible("#picture-form") && !await visible("#picture-feedback"), "a submitted work has no replacement controls");

  const [, checkTotal, , , canvas, contrast, , , , shade, png] = block("studio.md", "工作台的規範檢查");
  const checkSummary = ".submission-checks > summary";
  const checkValues = ".submission-checks > dl";
  const checksOpen = 'document.querySelector(".submission-checks").open';
  const progressBesidePreview = await page.eval<boolean>(`(() => {
    const preview = document.querySelector(".work-preview .previews").getBoundingClientRect();
    const panel = document.querySelector(".submission-panel").getBoundingClientRect();
    const state = document.querySelector("#current-work-state").getBoundingClientRect();
    return panel.left >= preview.right && state.bottom <= innerHeight;
  })()`);
  check(progressBesidePreview, "desktop: submission progress is beside the preview and visible without scrolling");
  const checkStatus = await page.text(checkSummary);
  check(checkStatus === checkTotal!.replace("N", "4").replace("M", "4"),
    "automatic checks show four completed checks", checkStatus);
  check(!await page.eval<boolean>(checksOpen), "automatic checks start collapsed");
  await ctx.tabTo(checkSummary, 40);
  await ctx.keyPress("Enter", 13);
  await page.waitFor(checksOpen, "keyboard opens the automatic checks");
  const values = await page.text(checkValues);
  const [beforeRatio, afterRatio] = contrast!.split("2.16");
  check([canvas!, png!, shade!.split("：")[0]!, beforeRatio!, afterRatio!].every(value => values.includes(value)) &&
    /[0-9]+\.[0-9]{2}:1/.test(values),
    "expanded checks show measured contrast, the threshold, canvas, PNG and the gradation setting", values);
  await ctx.shot("studio-work-in-review-expanded-desktop.png");
  await ctx.keyPress("Enter", 13);
  await page.waitFor(`!${checksOpen}`, "keyboard closes the automatic checks");
  await page.click(checkSummary);
  check(await page.eval<boolean>(checksOpen), "mouse opens the automatic checks");
  await page.click(checkSummary);
  check(!await page.eval<boolean>(checksOpen), "mouse closes the automatic checks");

  // The designer can withdraw on a phone and then submit the same work again.
  await width(PHONE);
  await page.goto(`${ORIGIN}${work}`);
  await ctx.previewLoaded("short");
  const [designer, submittedOn] = block("studio.md", "唯讀投稿資料");
  const details = await page.text(".work-settings");
  check(await visible(".work-preview .previews") && [designer!, "@alice", submittedOn!, "2026-12-05", "植物"].every(part => details.includes(part)) &&
    !await visible("#work-editor") && await ctx.sideways() === 0,
    "phone: the read-only card, date, credit and category are visible", details);
  check(await page.eval<boolean>(`document.querySelector(".work-preview .previews").getBoundingClientRect().bottom <=
    document.querySelector(".submission-panel").getBoundingClientRect().top`), "phone: submission progress follows the preview");
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  async function tapCheckSummary() {
    const point = await page.eval<{ x: number; y: number }>(`(() => {
      const control = document.querySelector("${checkSummary}");
      control.scrollIntoView({ block: "center" });
      const box = control.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    })()`);
    await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  await tapCheckSummary();
  await page.waitFor(checksOpen, "touch opens the automatic checks");
  check(await ctx.sideways() === 0, "phone: expanded checks fit the viewport");
  await ctx.shot("studio-work-in-review-expanded-phone.png");
  await tapCheckSummary();
  await page.waitFor(`!${checksOpen}`, "touch closes the automatic checks");
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.click('input[name="preview"][value="long"]');
  await ctx.previewLoaded("long");
  const withdraw = `form[action="${work}/withdraw"] button`;
  must(await page.eval<boolean>(`document.querySelector('${withdraw}').getClientRects().length > 0`), "the withdrawal button is visible on a phone");
  await studio.mails();
  await loads(page, () => page.click(withdraw));
  must((await page.eval<string>("location.pathname")) === work && (await page.text("#current-work-state")).includes("草稿"), "撤回: the same work is a draft again", await page.text("body"));
  check((await studio.mails()).length === 0, "withdrawing sends no mail");
  await width(DESKTOP);
  await submit(ctx, work);

  await page.send("Emulation.setScriptExecutionDisabled", { value: false });

  // The maintainer sees it, and returns it.
  /** A review page at both widths. */
  const reviewBoth = async (path: string, name: string): Promise<void> => {
    for (const [w, which] of [[PHONE, "phone"], [DESKTOP, "desktop"]] as const) {
      await widthOf(w);
      await reviewer.goto(`${ORIGIN}${path}`);
      check(await reviewer.eval<boolean>("getComputedStyle(document.body).getPropertyValue('--tool-size').trim() === '14px' && document.querySelector('.side [aria-current]').getAttribute('href') === '/admin/works' && document.querySelectorAll('.side li').length === 12 && !document.querySelector('script')"), `${which}: ${name} uses the shared admin frame`);
      check((await reviewSideways()) === 0, `${which}: ${name} does not scroll sideways`, String(await reviewSideways()));
      await shotOf(`studio-${name}-${which}.png`);
    }
  };
  await reviewBoth("/admin/works", "review-works");
  check((await reviewer.text("main")).includes("1 件作品等待審核。"), "the maintainer's list has the work", await reviewer.text("main"));
  await loads(reviewer, () => reviewer.click(".works a"));
  must((await reviewer.text("h1")) === "百合" && (await reviewer.text("main")).includes("alice@example.com"), "and its page says whose it is", await reviewer.text("body"));
  await reviewBoth(`/admin${work}`, "review-work");
  check(JSON.stringify(await reviewer.eval<number[]>("[...document.images].map((i) => (i.complete ? i.naturalWidth : 0))")) === JSON.stringify([1200, 1200, contract.smallCard.widthPx, 2022]), "with both account cards, the comment card and the picture");
  await studio.mails();
  const firstLine = "右上角的「第 N 張」後面的花太密。";
  const writtenReason = firstLine + "\n請留出空間。";
  const [, curation] = block("studio.md", "退回時引用的規範");
  must(curation !== undefined && curation !== "", "the copy file gives the curation sentence");
  await reviewer.click('input[name="rule"][value="text-contrast"]');
  await reviewer.click('input[name="rule"][value="curation-direction"]');
  await reviewer.type("#reason", writtenReason);
  await loads(reviewer, () => reviewer.clickButton("退回"));
  must((await reviewer.eval<string>("location.pathname")) === "/admin/works" && (await reviewer.text("main")).includes("現在沒有等待審核的作品。"), "退回: the browser's own form is taken, and no work waits", await reviewer.text("body"));
  const returned = await studio.mails();
  check(returned.length === 1 && returned[0]!.to === "alice@example.com" && returned[0]!.subject === "你送審的一件作品被退回", "the designer is mailed", JSON.stringify(returned));

  // The designer reads why, and submits it again.
  await page.goto(`${ORIGIN}/?state=returned`);
  const summary = await page.text(".works .reason");
  check(summary === firstLine + "…", "the wall summarizes the return reason", summary);
  await loads(page, () => page.click(`a[href="${work}"]`));
  const plainReasonShown = (sentence: string) => page.eval<boolean>(`
    [...document.querySelectorAll(".work-return p.reason")].some((reason) =>
      reason.textContent === ${JSON.stringify(sentence)} && !reason.childElementCount && reason.getClientRects().length > 0)`);
  check(await plainReasonShown(writtenReason), "the designer reads the written reason");
  check(await plainReasonShown(curation!), "the curation reason appears in the return box as plain text");
  check(await page.eval<boolean>(`(() => {
    const rule = document.querySelector(".reason a");
    return rule?.getAttribute("href") === "/guidelines#text-contrast"
      && rule.getClientRects().length > 0;
  })()`), "the cited guideline links to its stable anchor");
  check(!await visible(".work-list .reason") && await visible(".work-settings .work-return .reason"), "the return is above the inspector rather than in the list");
  check(await page.eval<boolean>(`document.querySelector(".work-return").lastElementChild.textContent === "修改之後，可以再次送審。"
    && !document.querySelector(".work-preview").textContent.includes("修改之後，可以再次送審。")`), "the resubmission message closes the return box");
  await both("work-returned");
  const citation = '.work-return a[href="/guidelines#text-contrast"]';
  await page.click('input[name="preview"][value="custom"]');
  await page.type("#preview-account", "alice.preview");
  await page.click('input[name="preview-context"][value="comment"]');
  const canvasURL = await page.eval("location.href");
  await page.eval(`document.querySelector(${JSON.stringify(citation)}).focus()`);
  await ctx.keyPress("Enter", 13);
  await page.waitForFocus("#work-guidelines-drawer[open] #text-contrast");
  check(await page.eval<boolean>(`(() => {
    const reading = document.querySelector(".work-guidelines-reading").getBoundingClientRect();
    const rule = document.activeElement.getBoundingClientRect();
    return rule.top >= reading.top && rule.top < reading.bottom;
  })()`), "the cited rule is in view in the drawer");
  await ctx.keyPress("Escape", 27);
  await page.waitForFocus(citation);
  check(await page.eval("location.href") === canvasURL, "the canvas URL stays in place");
  check(await page.eval<boolean>(`document.querySelector("#preview-account").value === "alice.preview"
    && document.querySelector('input[name="preview-context"][value="comment"]').checked`), "the custom account and preview context survive reading");
  await width(PHONE);
  check(await plainReasonShown(curation!) && !await visible(".work-guidelines, #work-editor"), "phone: the curation reason stays visible with the editor hidden");
  await page.click(citation);
  await page.waitForFocus("#work-guidelines-drawer[open] #text-contrast");
  check(await page.eval<boolean>(`document.querySelector("#work-guidelines-drawer").getBoundingClientRect().width === innerWidth`), "phone: the drawer fits the viewport");
  await page.click("#work-guidelines-drawer button");
  await page.waitForFocus(citation);
  await submit(ctx, work, false, true);
  await width(DESKTOP);
  await reviewer.goto(`${ORIGIN}/admin${work}`);
  // The back end (its stand-in: studio/test/listing.test.ts asks the real one) gives no answer the first time; the maintainer asks again from the list (#771).
  await studio.mails();
  await studio.setBackEnd("throws");
  await loads(reviewer, () => reviewer.clickButton("通過並上架"));
  check((await reviewer.text("h1")) === "上架結果尚未確認", "通過: the browser's own form is taken, and the page says the back end did not answer", await reviewer.text("body"));
  await width(PHONE);
  await page.goto(`${ORIGIN}${work}`);
  const [, unknown] = block("studio-publish.md", "發布結果");
  check(await page.text("#current-work-state") === unknown && !await visible("#face-page"),
    "phone: an unconfirmed listing does not offer sharing");
  await studio.setBackEnd(null);
  await page.goto(`${ORIGIN}${work}`);
  const waiting = block("studio.md", "設計師的作品", 1).at(-1);
  check(await page.text("#current-work-state") === waiting && !await visible("#face-page"),
    "phone: a confirmed unwritten listing is waiting to be listed");
  await width(DESKTOP);
  await reviewBoth("/admin/works", "review-approved");
  await loads(reviewer, () => reviewer.clickButton("查詢上架結果"));
  await loads(reviewer, () => reviewer.clickButton("上架"));
  check((await reviewer.eval<string>("location.pathname")) === "/admin/works" && !(await reviewer.text("main")).includes("已通過審核、待核對的作品"), "上架: the browser's own form is taken, and no approved work is left to list", await reviewer.text("body"));
  const facePage = `https://${VARS.STUDIO.site}/faces/d-standin0`;
  const listed = await studio.mails();
  check(listed.length === 1 && listed[0]!.to === "alice@example.com" && listed[0]!.subject === "你送審的一件作品已經上架" && listed[0]!.text.includes(`${facePage}\n`), "the designer is mailed the public face page when the work is listed", JSON.stringify(listed));
  await page.goto(`${ORIGIN}/`);
  check((await page.text("main")).includes("已上架的作品") && (await page.text("main")).includes("還沒上架的作品：0 件，最多 10 件。"), "the designer's page has it among the listed ones", await page.text("main"));
  await both("works-listed");
  await page.goto(`${ORIGIN}${work}`);
  const publicLink = await page.eval<string>("document.querySelector('#face-page a').href");
  const listedPage = await page.text("main");
  check(publicLink === facePage && await visible("#copy-face") && !listedPage.includes("確定刪除"),
    "the listed detail leads with the face page and its copy action", listedPage);
  check(await visible(".work-preview .proof-uses") && (await page.text(".work-preview .proof-uses p")) === "1 張島民證明正在用這張卡面", "the designer sees the number of public proofs using the face in the preview column", listedPage);
  check(await page.eval<boolean>(`(() => {
    const a = document.querySelector('.work-preview .proof-uses a');
    return a?.textContent === '@alice' && a.href === 'https://test.iamreal.tw/p/7K2Q9FM4XD';
  })()`), "the designer sees the account linked to its public proof", await page.text("main"));
  await both("work-listed");
  await baseline("listed", { focus: "#face-page a" });
  await page.click("#preview-zoom");
  check(await page.eval<boolean>(`document.querySelector("#preview-zoom").checked
    && document.querySelector(".listed-card .preview-card-stage").offsetWidth === ${contract.pageCopyWidthPx}`),
    "the listed detail keeps its original full-size preview checkbox");
  await page.click('input[name="preview-context"][value="phone"]');
  check(await page.eval<boolean>(`!document.querySelector("#preview-zoom").checked
    && document.querySelector("#preview-zoom-choice").hidden`), "the listed detail resets zoom when switching previews");
  check(await page.eval<boolean>(`document.scripts.length === 1 && document.scripts[0].getAttribute("src") === "/editor.js"
    && document.querySelector("#picture-form, #work-editor") === null && document.querySelector("#new-picture-form") !== null`),
  "the listed work page can start a new work and cannot edit the listed work");

  // The designers, then disabling Alice.
  for (const [w, which] of [[DESKTOP, "desktop"], [PHONE, "phone"]] as const) {
    await widthOf(w);
    await reviewer.goto(`${ORIGIN}/admin/designers`);
    must((await reviewer.text("h1")) === "設計師", `${which}: the page of the designers opens`, await reviewer.text("body"));
    check((await reviewer.text("main")).includes("設計師帳號：2 個。已停用的帳號：0 個。"), `${which}: it lists the approved designer`, await reviewer.text("main"));
    check((await reviewSideways()) === 0, `${which}: it does not scroll sideways`, String(await reviewSideways()));
    await shotOf(`studio-review-designers-${which}.png`);
  }
  const disable = buttonOf("/admin/designers/disable", ALICE.email);
  // 「審核頁：沒有改動」 is a subsection of 「審核頁」.
  const unchanged = copySection("studio.md", "審核頁");
  const NOT_CONFIRMED = unchanged.slice(unchanged.indexOf("\n### 審核頁：沒有改動")).split("\n").find(line => line.startsWith("請先勾選"))!;
  check(NOT_CONFIRMED !== undefined, "the copy has the words of an unticked disable");
  await reviewer.click(disable);
  await reviewer.waitFor("document.querySelector('#decision')?.dataset.state === 'open'", "the irreversible decision opens");
  const decision = await reviewer.text("#decision");
  const consequences = block("studio.md", "設計師帳號處理", 2).slice(0, 4);
  check(decision.includes(ALICE.email) && consequences.every(line => decision.includes(line)), "the dialog names the target and explains every consequence");
  await reviewer.click("#decision button[type=submit]");
  check(await reviewer.eval<boolean>("document.querySelector('#decision [role=checkbox]').getAttribute('aria-invalid') === 'true' && document.querySelector('#decision [role=status]').innerText === " + JSON.stringify(NOT_CONFIRMED)), "disabling requires explicit confirmation");
  await reviewer.click("#decision [role=checkbox]");
  await reviewer.click("#decision button[type=submit]");
  await reviewer.waitFor("document.querySelector('main').innerText.includes('設計師帳號：1 個。已停用的帳號：1 個。')", "the account leaves the list after disabling");
  check(await reviewer.eval<boolean>("[...document.scripts].filter(s => s.type !== 'application/json').map(s => s.getAttribute('src')).join() === '/admin/review.js' && document.cookie === ''"), "the list runs only the local review script, with no readable cookie");
  await page.goto(`${ORIGIN}/`);
  check((await here()) === `${ORIGIN}/login`, "the disabled designer's session is over", await here());
  await page.type("#email", ALICE.email);
  await loads(page, () => page.clickButton("寄送驗證碼"));
  const told = await studio.mails();
  check((await page.text("h1")) === "輸入驗證碼" && told.length === 1 && told[0]!.subject === "這個 Email 的設計師帳號已經停用", "logging in again shows the same page as for any email, and the mail says the account is disabled", JSON.stringify(told));
}

const scenario = process.argv[2] ?? "all";
if (!["all", "account", "editor", "review"].includes(scenario)) throw new Error("expected account, editor or review");
const suite = scenario === "all" ? "worker-studio" : `worker-studio-${scenario}`;
async function legacy(ctx: StudioBrowser) {
  const { page, browser, studio, ORIGIN, reviewerHeaders } = ctx;
  if (scenario === "all" || scenario === "account") await accounts(ctx);
  else {
    await register(ctx);
    if (scenario === "review") await register(ctx, BOB);
  }
  if (scenario === "account") return;

  // The review pages (#768). A tab of the maintainer's own, which sends the JWT Access would: the designer's tab sends none.
  await page.goto(`${ORIGIN}/admin/`);
  check((await page.text("body")).trim() === "forbidden", "without Access's JWT the review pages answer nothing", await page.text("body"));
  const reviewer = await browser.newPage();
  await reviewer.send("Network.setExtraHTTPHeaders", { headers: reviewerHeaders });
  await studio.mails();

  await reviewer.goto(`${ORIGIN}/admin/`);
  must((await reviewer.eval<string>("location.pathname")) === "/admin/works", "the review landing page opens the works list");

  // Chrome defers lazy images in background tabs. The reviewer was just in front.
  await page.send("Page.bringToFront");
  await page.send("Emulation.setScriptExecutionDisabled", { value: true });
  await login(ctx);
  const workspace = workTools(ctx);
  const work = scenario === "review" ? await readyForReview(workspace) : await editor(workspace);
  if (scenario === "editor") return;
  await review(workspace, reviewer, work);

  if (scenario !== "all") return;
  // Which guideline illustrations load depends on the drawer's reading position.
  const asked = browser.requests.filter((r) => /^https?:/.test(r.url)
    && !(r.method === "GET" && /^\/guidelines\/(?:assurance\.svg|low-contrast\.svg|(?:none|light|standard|deep)\.png)$/.test(new URL(r.url).pathname)));
  // /favicon.ico is the browser's own asking, which the studio answers 404.
  const paths = [...new Set(asked.map((r) => `${r.method} ${new URL(r.url).pathname.replace(/\/works\/[0-9a-f]{32}/, "/works/<ID>")}`))].sort();
  check(JSON.stringify(paths) === JSON.stringify(["GET /", "GET /account", "GET /admin/", "GET /admin/admin.css", "GET /admin/designers", "GET /admin/review.js", "GET /admin/works", "GET /admin/works/<ID>", "GET /admin/works/<ID>/long.png", "GET /admin/works/<ID>/picture.png", "GET /admin/works/<ID>/short.png", "GET /admin/works/<ID>/small.png", "GET /admin/works/<ID>/thumbnail.png", "GET /copy-registration.js", "GET /desk.js", "GET /editor.js", "GET /favicon.ico", "GET /guidelines/lily.png", "GET /login", "GET /signup", "GET /studio.css", "GET /works/<ID>", "GET /works/<ID>/copy.png", "GET /works/<ID>/long.png", "GET /works/<ID>/original.png", "GET /works/<ID>/short.png", "GET /works/<ID>/submit", "GET /works/<ID>/thumbnail.png", "GET /works/upload", "POST /admin/designers/disable", "POST /admin/works/<ID>/approve", "POST /admin/works/<ID>/list", "POST /admin/works/<ID>/return", "POST /login", "POST /login/code", "POST /logout", "POST /signup", "POST /threads/code", "POST /works", "POST /works/<ID>", "POST /works/<ID>/picture", "POST /works/<ID>/submit", "POST /works/<ID>/withdraw"]), "and for these paths only", JSON.stringify(paths));
}

// A timer on the main thread cannot interrupt a blocked synchronous fixture
// build. Run each existing entry point serially with an independent deadline.
async function runScript(script: string, ...args: string[]) {
  const file = join(web, "test", script + ".ts");
  const flags = script === "worker-studio-account" ? ["--test"] : [];
  // Give each scenario its own process group on Linux and macOS so the hard
  // deadline also stops its Chrome and local Worker, leaving other tests alone.
  const group = process.platform !== "win32";
  const child = spawn(process.execPath, ["--experimental-strip-types", ...flags, file, ...args], {
    stdio: "inherit", detached: group,
  });
  const stop = () => {
    if (!group || !child.pid) return child.kill("SIGKILL");
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  const timer = setTimeout(() => {
    console.error(`${script} ${args.join(" ")} exceeded 420 s (pid ${child.pid})`);
    stop();
  }, 420_000);
  try {
    const [status, signal] = await once(child, "exit");
    if (status !== 0) throw new Error(`${script} exited with ${signal ?? status}`);
  } finally {
    clearTimeout(timer);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

if (process.argv[3] === "--legacy") {
  await withStudio(suite, legacy);
  if (failures > 0) throw new Error(`${failures} check(s) failed`);
} else {
  await runScript("worker-studio", scenario, "--legacy");
  if (scenario === "all" || scenario === "review") await runScript("worker-studio-decisions");
  const runEditor = scenario === "all" || scenario === "editor";
  const editorScripts = ["worker-studio-upload", "worker-studio-replace", "worker-studio-contrast", "worker-studio-publish"];
  if (runEditor) {
    await runScript("worker-studio-trial");
    for (const script of editorScripts) await runScript(script);
    await runScript("worker-studio-wall");
    await runScript("worker-studio-arrange");
  }
  if (scenario === "all" || scenario === "account") await runScript("worker-studio-account");
  if (runEditor) {
    const screens = join(web, "test-output", suite, "screens");
    const accountScreens = scenario === "all" ? ["worker-studio-account-menu", "worker-studio-account-delete"] : [];
    // File by file: since Node 26, cpSync throws when a target directory already exists, even with only new files to add.
    for (const child of [...editorScripts, ...accountScreens]) {
      const from = join(web, "test-output", child, "screens");
      for (const file of readdirSync(from)) cpSync(join(from, file), join(screens, file), { force: false, errorOnExist: true });
    }
    if (scenario === "all") checkScreens("studio", screens);
  }
  console.log("\nall checks passed");
}
