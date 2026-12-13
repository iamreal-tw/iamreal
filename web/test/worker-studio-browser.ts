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
import { Browser, type Page } from "./e2e/cdp.ts";
import { STUDIO_DESKTOP_WIDTHS } from "./screen-list.ts";

export const web = join(dirname(fileURLToPath(import.meta.url)), "..");
export const HOST = "127.0.0.1";
export const DESKTOP = 1280;
export const PHONE = 375;
export const REVIEW_TIME = new Date("2026-12-05T00:00:00Z");
export const ALICE = { email: "alice@example.com", threads: "@alice" };
export const BOB = { email: "bob@example.com", threads: "@bob" };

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

/** Runs `act` and waits for the tab's next load. */
export async function loads(page: Page, act: () => Promise<void>): Promise<void> {
  const loaded = new Promise<void>((resolve) => {
    const off = page.browser.on((m, _p, s) => {
      if (m === "Page.loadEventFired" && s === page.sessionId) {
        off();
        resolve();
      }
    });
  });
  await act();
  await loaded;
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

function focusState(page: Page, selector: string) {
  return page.eval(`(() => {
    const el = document.activeElement;
    const style = getComputedStyle(el);
    return {
      activeElement: { tag: el.tagName, id: el.id, name: el.getAttribute("name"), class: el.className },
      matchesTarget: el.matches(${JSON.stringify(selector)}),
      rectCount: el.getClientRects().length,
      focusVisible: el.matches(":focus-visible"),
      outline: style.outline,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
    };
  })()`);
}

export function tabTools(page: Page, screens: string) {
  const width = (w: number, height = 900): Promise<unknown> => page.send("Emulation.setDeviceMetricsOverride", { width: w, height, deviceScaleFactor: 1, mobile: w < 600 });
  const shot = async (file: string, windowWidth?: number): Promise<void> => {
    const m = await page.send("Page.getLayoutMetrics");
    // clientWidth excludes Chrome's scrollbar on tall pages.
    const viewport = m.cssLayoutViewport ?? m.layoutViewport;
    const w = windowWidth ?? Math.ceil(viewport.clientWidth);
    const height = Math.max(Math.ceil(m.cssContentSize?.height ?? m.contentSize.height), 600);
    // captureBeyondViewport can briefly resize Chrome to 1x1, hiding .desktop-only
    // and blurring the focused control. Don't resize for a viewport-sized shot.
    const capture = w === viewport.clientWidth && height === viewport.clientHeight
      ? {}
      : { captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height, scale: 1 } };
    const { data } = await page.send("Page.captureScreenshot", { format: "png", ...capture });
    const bytes = Buffer.from(data, "base64");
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
  const keyPress = async (key: "Tab" | "Enter" | "Escape" | "ArrowLeft" | "ArrowRight", code: number): Promise<void> => {
    for (const type of ["keyDown", "keyUp"]) {
      await page.send("Input.dispatchKeyEvent", {
        type, key, code: key, windowsVirtualKeyCode: code,
        ...(type === "keyDown" && key === "Enter" && { text: "\r" }),
      });
    }
  };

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
      if (!el.matches(":focus-visible") || getComputedStyle(el).outlineStyle === "none") return "";
      return el.id || el.name || el.innerText.trim();
    })()`;
    for (const w of STUDIO_DESKTOP_WIDTHS) {
      await width(w);
      assert.equal(await page.eval<number>("innerWidth"), w);
      await page.waitFor(`[...document.images].every(i => !i.getClientRects().length || !i.hasAttribute("src") || i.naturalWidth > 0)`, `${w}: ${name} pictures`);
      assert.equal(await sideways(), 0, `${w}: ${name} does not scroll sideways`);
      // The viewport width can be observable before the keyboard focus ring is.
      const focus = "focus" in target
        ? await page.waitFor<string>(visibleFocus, `${w}: ${name} keyboard focus is visible`, 5_000).catch(async error => {
          const state = await focusState(page, target.focus).catch(() => "unavailable");
          console.error(`${w}: ${name} expected ${target.focus}`, state);
          throw error;
        })
        : await page.eval<string>(visibleFocus);
      const error = "error" in target ? await page.text(target.error) : "";
      if ("error" in target) assert.ok(error && await visible(target.error), `${w}: ${name} error is visible`);
      console.log(`       ${w} ${name} | focus=${focus || "-"} | error=${error || "-"}`);
      await shot(`studio-${name}-${w}.png`, w);
    }
    await width(previous);
  }

  return { page, width, shot, sideways, here, visible, previewLoaded, keyPress, baseline };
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

export async function withStudio(scenario: string, run: (ctx: StudioBrowser) => Promise<void>, headless = true) {
  assert.match(scenario, /^worker-studio(?:-[a-z0-9-]+)?$/);
  const out = join(web, "test-output", scenario);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const studio = await startStudio({ rateLimits: { RATE_STUDIO: 10000, RATE_STUDIO_CODES: 1000 } });
  let browser: Browser | undefined;
  try {
    // The review pages' Access application, as a test's own: its keys are the test's (studio/test/review.test.ts).
    const REVIEW = { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" };
    const key = await signingKey("test-key-1");
    await studio.setAccessCerts(certsOf(key));
    await studio.setSettings({ STUDIO: { ...VARS.STUDIO, host: HOST }, REVIEW });
    await studio.setClock(REVIEW_TIME);
    const reviewerHeaders = { "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(REVIEW_TIME), aud: [REVIEW.aud] }) };
    browser = await Browser.launch({ dir: out, headless, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
    const page = await browser.newPage();
    const ctx = context(studio, browser, page, out, reviewerHeaders);
    await run(ctx);
    const outside = browser.requests.filter(r => /^https?:/.test(r.url) && !r.url.startsWith(ctx.ORIGIN + "/"));
    assert.deepEqual(outside.map(r => r.url), [], "the pages only requested local studio resources");
  } finally {
    await browser?.close();
    await studio.close();
  }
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
