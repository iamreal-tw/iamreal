// A small Chrome DevTools Protocol client for the headless browser tests:
// Node's own WebSocket, no package. It starts Chrome with a fresh profile,
// attaches to every target the page opens (its workers, the component's
// window) and records every request each of them makes, so a test can check
// where the page connected to. Clicks are real mouse events (the browser
// counts them as the cardholder's clicks, so a click may open one window).
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

export const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

type Json = Record<string, any>;
type Resize = (width: number, height: number) => Promise<void>;

// A missing event, a blocked command and a hung action must all have a deadline.
class WaitTimeout extends Error {}
class PageTimeout extends WaitTimeout {}
/** The page's process or Chrome itself ended: no reply can come. */
class Gone extends Error {}

export async function bounded<T>(task: Promise<T>, what: string, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new WaitTimeout(`timed out waiting for ${what} (${ms} ms)`)), ms);
  });
  try {
    return await Promise.race([task, expired]);
  } finally {
    clearTimeout(timer);
  }
}

/** A failed restore or shutdown must not replace the original diagnostic. */
export async function withCleanup<T>(run: () => Promise<T>, ...cleanup: (() => Promise<unknown> | undefined)[]): Promise<T> {
  const errors: unknown[] = [];
  let result: T;
  try {
    result = await run();
  } catch (error) {
    errors.push(error);
  }
  for (const close of cleanup) {
    try {
      await close();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 1) throw new AggregateError(errors, "multiple failures during test and cleanup");
  if (errors.length) throw errors[0];
  return result!;
}

export interface RequestSeen {
  url: string;
  method: string;
  /** The target that made it: its type and the URL it had when attached. */
  targetType: string;
  targetUrl: string;
  /** The document it was made for: of a navigation, the page it goes to. */
  documentUrl: string;
  sessionId: string;
}

export interface ResponseSeen {
  url: string;
  status: number;
  headers: Record<string, string>;
  requestId: string;
}

export class Browser {
  private ws!: WebSocket;
  private proc!: ChildProcess;
  private profile!: string;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void; method: string; sessionId?: string }>();
  private readonly listeners: ((method: string, params: Json, sessionId?: string) => void)[] = [];
  readonly sessions = new Map<string, { type: string; url: string; targetId: string }>();
  readonly requests: RequestSeen[] = [];
  readonly responses: ResponseSeen[] = [];
  readonly logs: { level: string; source: string; text: string; url?: string }[] = [];
  /** Every page whose process died. A new one may have loaded since, so a test has to look here (try-step.ts). */
  readonly crashes: string[] = [];
  /** The pages with no process until they go somewhere: Chrome keeps what they are sent, and does not reply. */
  private readonly deadPages = new Map<string, string>();

  static async launch(o: { dir: string; headless?: boolean; args?: string[] }): Promise<Browser> {
    const b = new Browser();
    b.profile = mkdtempSync(join(o.dir, "profile-"));
    const args = [
      ...(o.headless === false ? [] : ["--headless=new"]),
      "--remote-debugging-port=0",
      `--user-data-dir=${b.profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-sync",
      // Chrome gives a hidden tab's process a low priority: on a busy computer (two tests at once) it got no turn for
      // seconds. The tests have several tabs and wait on hidden ones.
      "--disable-renderer-backgrounding",
      // Chrome loads its own page of a site not found again after 1 s: a request the page under test did not make.
      "--disable-auto-reload",
      "--window-size=1280,900",
      // A computer with a mouse, as on a Mac (its touchpad): headless Chrome on Linux without input devices has no
      // pointer (`any-pointer: none`), and the page takes a Linux browser with touch points and no fine pointer for a
      // tablet (#1359). Touch emulation still makes the pointer coarse. 4 is a fine pointer, 2 hover.
      "--blink-settings=availablePointerTypes=4,primaryPointerType=4,availableHoverTypes=2,primaryHoverType=2",
      ...(o.args ?? []),
      "about:blank",
    ];
    b.proc = spawn(CHROME, args, { stdio: "ignore" });
    let ready = false;
    await withCleanup(async () => {
      const portFile = join(b.profile, "DevToolsActivePort");
      let launchError: Error | undefined;
      b.proc.once("error", error => { launchError = error; });
      const t0 = Date.now();
      while (!existsSync(portFile) || readFileSync(portFile, "utf8").split("\n").length < 2) {
        if (launchError) throw launchError;
        if (Date.now() - t0 > 20_000) throw new Error("Chrome did not start");
        await sleep(100);
      }
      const [port, path] = readFileSync(portFile, "utf8").split("\n");
      const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
      await bounded(new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = () => reject(new Error("cannot connect to Chrome"));
      }), "Chrome WebSocket", 10_000);
      b.listen(ws);
      await b.send("Target.setDiscoverTargets", { discover: true });
      await b.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
      ready = true;
    }, () => ready ? undefined : b.close());
    return b;
  }

  /** Takes the open connection to Chrome. */
  listen(ws: WebSocket): void {
    this.ws = ws;
    ws.onclose = () => this.rejectPending(() => true, "Chrome is gone");
    ws.onmessage = (ev) => this.onMessage(JSON.parse(String(ev.data)));
    this.on((method, params, sessionId) => this.record(method, params, sessionId));
  }

  private rejectPending(of: (sessionId?: string) => boolean, why: string): void {
    for (const [id, command] of this.pending) {
      if (!of(command.sessionId)) continue;
      this.pending.delete(id);
      command.reject(new Gone(`${why}, waiting for ${command.method}`));
    }
  }

  private onMessage(m: Json): void {
    if (m.id !== undefined) {
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}`));
      else p.resolve(m.result);
      return;
    }
    for (const l of this.listeners) l(m.method, m.params, m.sessionId);
  }

  on(f: (method: string, params: Json, sessionId?: string) => void): () => void {
    this.listeners.push(f);
    return () => this.listeners.splice(this.listeners.indexOf(f), 1);
  }

  send(method: string, params: Json = {}, sessionId?: string, timeoutMs = 60_000): Promise<Json> {
    const target = sessionId && this.sessions.get(sessionId)?.targetId;
    if (target && method === "Page.navigate") this.deadPages.delete(target);
    const gone = this.ws.readyState !== WebSocket.OPEN ? "Chrome is gone" : target && this.deadPages.get(target);
    if (gone) return Promise.reject(new Gone(`${gone}, waiting for ${method}`));
    const id = this.nextId++;
    const msg: Json = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    const reply = new Promise<Json>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method, sessionId });
      this.ws.send(JSON.stringify(msg));
    });
    return bounded(reply, method, timeoutMs).finally(() => this.pending.delete(id));
  }

  /** Every target that attaches (pages, popups, workers, their workers): record its requests, attach to its children, let it run. */
  private record(method: string, params: Json, sessionId?: string): void {
    if (method === "Target.attachedToTarget") {
      const s = params.sessionId as string;
      const info = params.targetInfo as Json;
      this.sessions.set(s, { type: info.type, url: info.url, targetId: info.targetId });
      const go = async () => {
        await this.send("Network.enable", {}, s).catch(() => undefined);
        if (info.type === "page") {
          await this.send("Log.enable", {}, s).catch(() => undefined);
          await this.send("Page.enable", {}, s).catch(() => undefined);
        }
        await this.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, s).catch(() => undefined);
        await this.send("Runtime.runIfWaitingForDebugger", {}, s).catch(() => undefined);
      };
      void go();
    } else if (method === "Network.requestWillBeSent" && sessionId) {
      const t = this.sessions.get(sessionId);
      this.requests.push({ url: params.request.url, method: params.request.method, targetType: t?.type ?? "?", targetUrl: t?.url ?? "?", documentUrl: params.documentURL ?? "", sessionId });
    } else if (method === "Network.responseReceived" && sessionId) {
      const r = params.response as Json;
      this.responses.push({ url: r.url, status: r.status, headers: lower(r.headers), requestId: params.requestId });
    } else if (method === "Log.entryAdded") {
      const e = params.entry as Json;
      this.logs.push({ level: e.level, source: e.source, text: e.text, url: e.url });
    } else if (method === "Target.targetCrashed") {
      const seen = [...this.sessions.values()].find(({ targetId }) => targetId === params.targetId);
      const crash = `${seen?.type ?? "?"} ${seen && URL.canParse(seen.url) ? new URL(seen.url).pathname : "?"}: ${params.status}, ${params.errorCode}`;
      this.crashes.push(crash);
      // Said here too, for a caller that catches the error.
      console.error(`   (infrastructure: Chrome lost a page's process, no assertion of the test; what made it crash may still be the page: ${crash})`);
      this.deadPages.set(params.targetId, crashedPage(params));
      this.rejectPending(id => id !== undefined && this.sessions.get(id)?.targetId === params.targetId, crashedPage(params));
    } else if (method === "Inspector.targetReloadedAfterCrash" && sessionId) {
      this.deadPages.delete(this.sessions.get(sessionId)?.targetId ?? "");
    } else if (method === "Target.targetInfoChanged") {
      const info = params.targetInfo as Json;
      for (const v of this.sessions.values()) if (v.targetId === info.targetId) v.url = info.url;
    }
  }

  /** Opens a tab and returns its page. */
  async newPage(): Promise<Page> {
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank" });
    const t0 = Date.now();
    for (;;) {
      for (const [sessionId, s] of this.sessions) if (s.targetId === targetId) return new Page(this, sessionId, targetId);
      if (Date.now() - t0 > 10_000) throw new Error("the new tab did not attach");
      await sleep(50);
    }
  }

  async close(): Promise<void> {
    try {
      if (this.ws?.readyState === WebSocket.OPEN) await this.send("Browser.close", {}, undefined, 2000);
    } catch {
      // closing anyway
    }
    this.proc.kill();
    await sleep(300);
    rmSync(this.profile, { recursive: true, force: true });
  }
}

const crashedPage = ({ status, errorCode }: Json) => `the page's process crashed (${status}, ${errorCode})`;

export class Page {
  readonly browser: Browser;
  readonly sessionId: string;
  readonly targetId: string;
  constructor(browser: Browser, sessionId: string, targetId: string) {
    this.browser = browser;
    this.sessionId = sessionId;
    this.targetId = targetId;
  }

  private scriptsDisabled = false;

  async send(method: string, params: Json = {}, timeoutMs?: number): Promise<Json> {
    const result = await this.withState(method, this.browser.send(method, params, this.sessionId, timeoutMs));
    if (method === "Emulation.setScriptExecutionDisabled") this.scriptsDisabled = params.value;
    return result;
  }

  async withState<T>(what: string, task: Promise<T>, timeoutMs?: number): Promise<T> {
    try {
      return await (timeoutMs === undefined ? task : bounded(task, what, timeoutMs));
    } catch (error) {
      if (!(error instanceof WaitTimeout) || error instanceof PageTimeout) throw error;
      throw await this.failure(what, error);
    }
  }

  // Use a separate, short command even if the renderer stopped responding.
  // Never include form values, authentication headers or URL parameters.
  private async failure(what: string, cause?: unknown): Promise<Error> {
    const expression = `(() => {
      const describe = el => el && ({
        tag: el.tagName, id: el.id, name: el.getAttribute("name"), class: el.getAttribute("class"),
        checked: el.checked, disabled: el.disabled, visible: !!el.getClientRects().length,
        rectCount: el.getClientRects().length, outlineStyle: getComputedStyle(el).outlineStyle,
        outlineWidth: getComputedStyle(el).outlineWidth,
        focusVisible: el.matches(":focus-visible"), outline: getComputedStyle(el).outline,
      });
      return {
        path: location.pathname, ready: document.readyState, viewport: [innerWidth, innerHeight],
        visibility: document.visibilityState, hasFocus: document.hasFocus(), activeElement: describe(document.activeElement),
        step: document.querySelector("[data-step]")?.getAttribute("data-step"),
        items: [...document.querySelectorAll("[data-item][data-state]")].slice(0, 10).map(el =>
          [el.getAttribute("data-item"), el.getAttribute("data-state")]),
        rows: [...document.querySelectorAll("[data-phase]")].slice(0, 10).map(row =>
          ({ phase: row.dataset.phase, input: describe(row.querySelector("input")) })),
      };
    })()`;
    const state = await this.browser.send("Runtime.evaluate", { expression, returnByValue: true }, this.sessionId, 1000)
      .then(reply => reply.result.value).catch(error => {
        if (error instanceof Gone) throw error;
      });
    return new PageTimeout(`timed out waiting for ${what}: ${state ? JSON.stringify(state) : await this.silence()}`, { cause });
  }

  /** Whose silence it is. The page's own endless loop looks the same as a stuck Chrome: this does not say which. */
  private silence(): Promise<string> {
    return this.browser.send("Browser.getVersion", {}, undefined, 1000)
      .then(() => "the page does not answer, Chrome does", () => "neither the page nor Chrome answers");
  }

  /** Subscribe before the action, including when the event precedes its return. */
  async during(event: "Page.loadEventFired" | "Page.fileChooserOpened" | "Fetch.requestPaused", act: () => Promise<unknown>, timeoutMs = 15_000): Promise<Json> {
    let off: (() => void) | undefined;
    const received = new Promise<Json>((resolve, reject) => {
      off = this.browser.on((method, params, session) => {
        if (method === event && session === this.sessionId) resolve(params);
        if (method === "Target.targetCrashed" && params.targetId === this.targetId) reject(new Gone(`${crashedPage(params)}, waiting for ${event}`));
      });
    });
    try {
      const [params] = await this.withState(event, Promise.all([received, act()]), timeoutMs);
      return params;
    } finally {
      off?.();
    }
  }

  async goto(url: string): Promise<void> {
    await this.during("Page.loadEventFired", () => this.send("Page.navigate", { url }), 60_000);
  }

  /** Observe the real keyboard result. Do not focus the target or repeat the key. */
  async waitForFocus(selector: string, what = "visible focus"): Promise<void> {
    await this.waitFor(`document.activeElement.matches(${JSON.stringify(selector)}) &&
      document.activeElement.getClientRects().length > 0`, `${what} on ${selector}`, 5000);
  }

  /** Evaluates an expression in the page and returns its value. */
  async eval<T = any>(expression: string, timeoutMs?: number): Promise<T> {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, timeoutMs);
    if (r.exceptionDetails) throw new Error(`evaluate: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    const literal: string | undefined = r.result.unserializableValue;
    if (literal === undefined) return r.result.value as T;
    return (literal.endsWith("n") ? BigInt(literal.slice(0, -1)) : Number(literal)) as T;
  }

  /** Waits until the expression is truthy; returns its value. */
  async waitFor<T = any>(expression: string, what: string, timeoutMs = 60_000): Promise<T> {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const v = await this.eval<T>(expression, Math.max(1, until - Date.now())).catch(error => {
        // A navigation can destroy the execution context. A command timeout
        // already carries the bounded diagnostic, so do not discard it.
        if (error instanceof WaitTimeout || error instanceof Gone) throw error;
        return undefined;
      });
      if (v) return v;
      await sleep(100);
    }
    throw await this.failure(what);
  }

  /** Inside withViewportOverrides: the page is at another size than its window's. */
  viewportOverridden = false;

  /** CSS pixels at scale 1 and mobile emulation below 600px. */
  resize(width: number, height = 900): Promise<Json> {
    return this.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  }

  /** Start at the native window size. Even the first desktop screenshot may
   * grow it. An emulation reply can precede the layout, so wait in both
   * directions before measuring controls or sending the next mouse click. */
  async withViewportOverrides(run: (resize: Resize) => Promise<void>): Promise<void> {
    this.viewportOverridden = true;
    const [width, height] = await this.eval<[number, number]>("[innerWidth, innerHeight]");
    const ready = async (w: number, h: number) => {
      const layout = `viewport at ${w}×${h}`;
      await this.waitFor(`innerWidth === ${w} && innerHeight === ${h}`, layout, 3000);
      await this.waitForPaint(layout);
    };
    const resize: Resize = async (w, h) => {
      await this.resize(w, h);
      await ready(w, h);
    };
    await withCleanup(() => run(resize), async () => {
      await this.send("Emulation.clearDeviceMetricsOverride");
      await ready(width, height);
      this.viewportOverridden = false;
    });
  }

  /** Let Chrome present a frame between callbacks. No-script pages can
   * only force layout before the capture command requests a redraw. */
  async waitForPaint(file: string): Promise<void> {
    const visible = `document.visibilityState === "visible" && document.documentElement.getBoundingClientRect().width > 0`;
    const ready = this.scriptsDisabled ? visible : `${visible} &&
      new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(${visible}))))`;
    if (!await this.eval<boolean>(ready, 2000)) throw new Error(`no visible page for ${file}`);
  }

  /** Retry only a missing capture reply. Never replay the actions or assertions around it. */
  async capturePng(file: string, clip?: Json): Promise<Buffer> {
    const params = { format: "png", clip };
    const capture = () => this.withState(`Page.captureScreenshot for ${file}`,
      this.browser.send("Page.captureScreenshot", params, this.sessionId, 3000));
    const { data } = await capture().catch(async error => {
      if (!(error instanceof PageTimeout)) throw error;
      console.warn(`${error.message}. Activating the tab for one retry.`);
      await this.send("Page.bringToFront", {}, 1500);
      await this.waitForPaint(file);
      return capture();
    });
    const bytes = Buffer.from(data, "base64");
    if (bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a" || bytes.toString("ascii", bytes.length - 8, bytes.length - 4) !== "IEND") {
      throw new Error(`invalid screenshot for ${file}`);
    }
    return bytes;
  }

  async fullPagePng(file: string): Promise<Buffer> {
    const m = await this.send("Page.getLayoutMetrics");
    const height = Math.max(Math.ceil(m.cssContentSize?.height ?? m.contentSize.height), 600);
    // captureBeyondViewport briefly emulates 1x1, hiding .desktop-only and
    // blurring its controls. Grow vertically instead, retaining the desktop
    // breakpoint. A full-page image starts at the top even after tabbing.
    const original = await this.eval<{ width: number; height: number; x: number; y: number }>(
      "({ width: innerWidth, height: innerHeight, x: scrollX, y: scrollY })",
    );
    const grow = height > original.height;
    return withCleanup(async () => {
      if (grow) {
        await this.resize(original.width, height);
        await this.eval("scrollTo(0, 0)");
      }
      return this.capturePng(file);
    }, async () => {
      if (grow) {
        await this.resize(original.width, original.height);
        await this.eval(`scrollTo(${original.x}, ${original.y})`);
      }
    });
  }

  /** A real mouse click in the middle of the element (scrolled into view). */
  async click(selector: string): Promise<void> {
    const box = await this.eval<{ x: number; y: number } | null>(`(() => {
      const e = document.querySelector(${JSON.stringify(selector)});
      if (!e) return null;
      e.scrollIntoView({ block: "center" });
      const r = e.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!box) throw new Error(`no element ${selector}`);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await this.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
    }
  }

  /** Clicks the button whose text is `text`. */
  async clickButton(text: string): Promise<void> {
    const sel = await this.eval<string | null>(`(() => {
      const b = [...document.querySelectorAll("button")].filter((b) => b.textContent === ${JSON.stringify(text)});
      if (b.length !== 1) return null;
      b[0].setAttribute("data-click", "1");
      return '[data-click="1"]';
    })()`);
    if (!sel) throw new Error(`no single button "${text}"`);
    await this.click(sel);
    // The button may lead to another page, with nothing left to clean up.
    await this.eval(`document.querySelector('[data-click="1"]')?.removeAttribute("data-click")`).catch(() => undefined);
  }

  /** Types into the element as keyboard input. */
  async type(selector: string, text: string): Promise<void> {
    await this.click(selector);
    await this.send("Input.insertText", { text });
  }

  text(selector = "main", timeoutMs?: number): Promise<string> {
    return this.eval<string>(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ""`, timeoutMs);
  }
}

/** Wait for a navigation on this tab only. */
export async function loads(page: Page, act: () => Promise<void>): Promise<void> {
  await page.during("Page.loadEventFired", act);
}

function lower(h: Json): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h ?? {})) out[k.toLowerCase()] = String(v);
  return out;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
