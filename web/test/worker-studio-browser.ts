// Local studio and Chrome fixtures shared by the browser scenarios.
// The studio answers on its own domain only (studio/wrangler.jsonc,
// `env.test.vars.STUDIO.host`), over HTTPS. Here it is plain http on this
// computer, and a browser keeps a `Secure` cookie, and one whose name starts
// with `__Host-`, from an http address only when it is this computer's own:
// so the test build is told its domain is `127.0.0.1` (a setting laid over
// the environment's, studio/test-build/index.ts), and the browser opens it
// there, at the Worker's port, and resolves no name at all
// (--host-resolver-rules). There it sends `Sec-Fetch-Site` and keeps the
// cookie as it does on the deployed site. The mails are read from the test
// build's stand-in for the mail binding: none is sent.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { confirmRegistration } from "../../studio/test/registration.ts";
import { mailedCode, VARS, startStudio, type TestStudio } from "../../studio/test/harness.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { block } from "../../worker/test/copy.ts";
import { Browser, bounded, withCleanup, type Page } from "./e2e/cdp.ts";
import { STUDIO_DESKTOP_WIDTHS } from "./studio-widths.ts";

export const web = join(dirname(fileURLToPath(import.meta.url)), "..");
export const HOST = "127.0.0.1";
export const DESKTOP = 1280;
export const PHONE = 375;
export const REVIEW_TIME = new Date("2026-12-05T00:00:00Z");
export const ALICE = { email: "alice@example.com", threads: "@alice" };
export const BOB = { email: "bob@example.com", threads: "@bob" };

export { loads } from "./e2e/cdp.ts";

/** Exercise the 15 px scrollbar used by the Linux browser on the current page. */
export async function studioScrollbar(page: Page): Promise<void> {
  if (process.env.STUDIO_SCROLLBAR !== "15") return;
  await page.send("DOM.enable");
  await page.send("CSS.enable");
  const { frameTree } = await page.send("Page.getFrameTree");
  const { styleSheetId } = await page.send("CSS.createStyleSheet", { frameId: frameTree.frame.id });
  const pane = await page.eval<string>('document.querySelector(".listed-details") ? ".listed-details" : "body"');
  const layout = pane === "body" ? "html { overflow: hidden } body { height: 100vh }" : "";
  await page.send("CSS.setStyleSheetText", { styleSheetId,
    text: layout + pane + " { overflow-y: scroll !important } ::-webkit-scrollbar { width: 15px }" });
  assert.equal(await page.eval(`(() => {
    const el = document.querySelector("${pane}");
    const style = getComputedStyle(el);
    return el.offsetWidth - el.clientWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
  })()`), 15);
}

const studioPageLoaded = `document.readyState === "complete"
    && !!document.querySelector('link[href="/studio.css"]')?.sheet`;

export async function waitForWorkEditor(page: Page): Promise<void> {
  // The defer script reveals the context choices during initialization.
  await page.waitFor<boolean>(`${studioPageLoaded}
    && !!document.querySelector('#work-editor')
    && !!document.querySelector('#preview-contexts:not([hidden])')`, "the loaded work editor");
}

const revisionValue = `Number(document.querySelector('#work-editor input[name="revision"]').value)`;
const [, saved] = block("studio.md", "自動儲存的狀態");

export function workRevision(page: Page): Promise<number> {
  return page.eval<number>(revisionValue);
}

export async function waitForWorkSave(page: Page, previousRevision: number, what: string): Promise<void> {
  // The editor applies this revision from the successful save response.
  await page.waitFor<boolean>(`${revisionValue} > ${previousRevision}
    && document.querySelector("#work-save-status").textContent === ${JSON.stringify(saved)}`, what);
}

/** Returns whether selecting the appearance needed a save. */
export async function saveAppearance(page: Page, value: "standard" | "ink"): Promise<boolean> {
  const input = `.appearance-option input[value="${value}"]`;
  const checked = () => page.eval<boolean>(`document.querySelector(${JSON.stringify(input)}).checked`);
  if (await checked()) {
    assert.equal(await page.text("#work-save-status"), saved);
    return false;
  }
  const before = await workRevision(page);
  await page.eval(`document.querySelector(${JSON.stringify(input)}).click()`);
  assert.ok(await checked(), `the ${value} appearance is selected`);
  await waitForWorkSave(page, before, `the ${value} appearance saves`);
  return true;
}

export function tabTools(page: Page, screens: string) {
  const width = (w: number, height = 900) => page.resize(w, height);
  const shot = async (file: string, windowWidth?: number): Promise<void> => {
    const bytes = await page.fullPagePng(file);
    if (windowWidth !== undefined) assert.equal(bytes.readUInt32BE(16), windowWidth, file);
    writeFileSync(join(screens, file), bytes);
  };
  /** How far the page is wider than the window: 0 when it does not scroll sideways. */
  const sideways = (): Promise<number> => page.eval<number>("document.documentElement.scrollWidth - document.documentElement.clientWidth");
  const here = (): Promise<string> => page.eval<string>("location.href");
  const visible = (selector: string): Promise<boolean> =>
    page.eval<boolean>(`[...document.querySelectorAll(${JSON.stringify(selector)})].some((element) => element.getClientRects().length > 0)`);
  const previewLoaded = (which: "short" | "long"): Promise<boolean> =>
    page.waitFor<boolean>(`[...document.querySelectorAll('.preview-${which} img')].some((img) => img.naturalWidth > 0 && img.getClientRects().length > 0)`, `the ${which} account preview`);
  const keyPress = async (key: "Tab" | "Enter" | "Escape" | "ArrowLeft" | "ArrowRight" | "End", code: number): Promise<void> => {
    for (const type of ["keyDown", "keyUp"]) {
      await page.send("Input.dispatchKeyEvent", {
        type, key, code: key, windowsVirtualKeyCode: code,
        ...(type === "keyDown" && key === "Enter" && { text: "\r" }),
      });
    }
  };

  /** Stop tabbing as soon as the target receives focus. The focus ring can follow later. */
  async function tabTo(selector: string, limit: number) {
    const matches = `document.activeElement.matches(${JSON.stringify(selector)})`;
    for (let i = 0; i < limit && !await page.eval(matches); i++) await keyPress("Tab", 9);
    await page.waitForFocus(selector + ":focus-visible", "Tab reaches the control");
  }

  /** Capture the same state without resubmitting forms or changing the draft. */
  async function baseline(name: string, target: { focus: string } | { error: string }) {
    const previous = await page.eval<number>("innerWidth");
    if ("focus" in target) {
      await page.waitFor<boolean>(studioPageLoaded, "the loaded Studio page before using Tab");
      // Start at the top of the freshly opened page and use real Tab events.
      for (let i = 0; i < 30; i++) {
        await keyPress("Tab", 9);
        if (await page.eval<boolean>(`document.activeElement.matches(${JSON.stringify(target.focus)})`)) break;
      }
    }
    const selector = "focus" in target ? JSON.stringify(target.focus) : "null";
    const visibleFocus = `(() => {
      const el = document.activeElement;
      const selector = ${selector};
      if (selector && (!el.matches(selector) || !el.getClientRects().length)) return "";
      // A field of the shared components shows its focus as a ring (design/ui): on its frame (input-group), or on itself (textarea).
      const style = getComputedStyle(el.closest('[data-slot="input-group"]') ?? el);
      const shown = style.outlineStyle !== "none" || style.boxShadow !== "none";
      if (!el.matches(":focus-visible") || !shown) return "";
      return el.id || el.name || el.innerText.trim();
    })()`;
    for (const w of STUDIO_DESKTOP_WIDTHS) {
      await width(w);
      assert.equal(await page.eval<number>("innerWidth"), w);
      await page.waitFor(`[...document.images].every(i => !i.getClientRects().length || !i.hasAttribute("src") || i.naturalWidth > 0)`, `${w}: ${name} pictures`);
      assert.equal(await sideways(), 0, `${w}: ${name} does not scroll sideways`);
      // The viewport width can be observable before the keyboard focus ring is.
      const focus = "focus" in target
        ? await page.waitFor<string>(visibleFocus, `${w}: ${name} keyboard focus is visible on ${target.focus}`, 5_000)
        : await page.eval<string>(visibleFocus);
      const error = "error" in target ? await page.text(target.error) : "";
      if ("error" in target) assert.ok(error && await visible(target.error), `${w}: ${name} error is visible`);
      console.log(`       ${w} ${name} | focus=${focus || "-"} | error=${error || "-"}`);
      await shot(`studio-${name}-${w}.png`, w);
    }
    await width(previous);
    if ("focus" in target) await page.waitForFocus(target.focus + ":focus-visible", name);
  }

  return { page, width, shot, sideways, here, visible, previewLoaded, keyPress, tabTo, baseline };
}

function context(studio: TestStudio, browser: Browser, page: Page, out: string, reviewerHeaders: Record<string, string>) {
  // The studio, at the Worker's port.
  const ORIGIN = `http://${HOST}:${studio.url.port}`;
  const screens = join(out, "screens");
  mkdirSync(screens, { recursive: true });
  const sessionCookies = async (): Promise<Record<string, unknown>[]> => ((await page.send("Network.getCookies", { urls: [`${ORIGIN}/`] })).cookies as Record<string, unknown>[]).filter((c) => c.name === "__Host-studio-session");
  return { ...tabTools(page, screens), studio, browser, ORIGIN, reviewerHeaders, sessionCookies, screens, out };
}

export type StudioBrowser = ReturnType<typeof context>;

async function prepareReview(studio: TestStudio) {
  // The review pages' Access application, as a test's own: its keys are the test's (studio/test/review.test.ts).
  const REVIEW = { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" };
  const key = await signingKey("test-key-1");
  await studio.setAccessCerts(certsOf(key));
  await studio.setSettings({ STUDIO: { ...VARS.STUDIO, host: HOST }, REVIEW });
  await studio.setClock(REVIEW_TIME);
  return { "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(REVIEW_TIME), aud: [REVIEW.aud] }) };
}

export async function withStudio(scenario: string, run: (ctx: StudioBrowser) => Promise<void>, headless = true) {
  assert.match(scenario, /^worker-studio(?:-[a-z0-9-]+)?$/);
  const out = join(web, "test-output", scenario);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  console.log(`start ${scenario}`);
  const studio = await bounded(startStudio({ rateLimits: { RATE_STUDIO: 10000, RATE_STUDIO_CODES: 1000 } }), `${scenario} startup`, 60_000);
  let browser: Browser | undefined;
  await withCleanup(async () => {
    const reviewerHeaders = await bounded(prepareReview(studio), `${scenario} review setup`, 30_000);
    browser = await Browser.launch({ dir: out, headless, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
    const page = await browser.newPage();
    const ctx = context(studio, browser, page, out, reviewerHeaders);
    // Also bound fixture calls that never pass through DevTools. Only the
    // interactive rehearsal waits for a person to close it.
    if (headless) await page.withState(scenario, run(ctx), 300_000);
    else await run(ctx);
    const outside = browser.requests.filter(r => /^https?:/.test(r.url) && !r.url.startsWith(ctx.ORIGIN + "/"));
    assert.deepEqual(outside.map(r => r.url), [], "the pages only requested local studio resources");
  }, () => browser?.close(), () => bounded(studio.close(), `${scenario} shutdown`, 15_000));
}

/** Start a later scenario without walking through the registration UI. */
export async function requestRegistration({ studio, ORIGIN }: StudioBrowser, who = ALICE) {
  const post = (path: string, fields: Record<string, string>) => studio.fetch(ORIGIN + path, {
    method: "POST", headers: { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
  assert.equal((await post("/signup", who)).status, 200);
  const code = await mailedCode(studio, who.email);
  const login = await post("/login/code", { contact_notice: "shown", ...who, code });
  assert.equal(login.status, 303);
  return login.headers.get("Set-Cookie")!.split(";")[0]!;
}

export async function register(ctx: StudioBrowser, who = ALICE) {
  const { studio, ORIGIN, reviewerHeaders } = ctx;
  const cookie = await requestRegistration(ctx, who);
  await confirmRegistration(studio, cookie, reviewerHeaders, ORIGIN);
  await studio.mails();
  return cookie;
}
