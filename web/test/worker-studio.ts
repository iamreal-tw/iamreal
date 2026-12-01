// The designers' studio in headless Chrome, against its Worker (studio/) in
// the local workerd (#767): a designer signs up, types the code of the mail,
// sees the account waiting and logs out, once at a desktop's width and once
// at a phone's. The browser fills in `Origin` and `Sec-Fetch-Site` itself,
// by the studio's own `Referrer-Policy`, and keeps the session's cookie by
// its own rules: studio/test/studio.test.ts writes those headers and that
// cookie itself, and cannot see whether a browser's are taken.
//
// Each page is saved as a screenshot at both widths
// (test-output/worker-studio/screens/); the ones of design/screens/ are
// copies of those (studio/README.md, "瀏覽器裡走一次").
//
//   node --experimental-strip-types test/worker-studio.ts   (part of pnpm test:worker)
//
// The studio answers on its own domain only (studio/wrangler.jsonc,
// `env.test.vars.STUDIO.host`), over HTTPS. Here it is plain http on this
// computer, and a browser keeps a `Secure` cookie, and one whose name starts
// with `__Host-`, from an http address only when the host is localhost: so
// the test build is told its domain is `localhost` (a setting laid over the
// environment's, studio/test-build/index.ts), and the browser opens it there,
// at the Worker's port. The browser resolves localhost to 127.0.0.1 and no
// other name at all (--host-resolver-rules). On localhost it sends
// `Sec-Fetch-Site` and keeps the cookie as it does on the deployed site.
// The mails are read from the test build's stand-in for the mail binding:
// none is sent.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { VARS, startStudio } from "../../studio/test/harness.ts";
import { Browser, type Page } from "./e2e/cdp.ts";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(web, "test-output", "worker-studio");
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

/** Runs `act` and waits for the tab's next load. */
async function loads(page: Page, act: () => Promise<void>): Promise<void> {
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

const studio = await startStudio();
let browser: Browser | undefined;
try {
  const HOST = "localhost";
  await studio.setSettings({ STUDIO: { ...VARS.STUDIO, host: HOST } });
  // The studio, at the Worker's port.
  const ORIGIN = `http://${HOST}:${studio.url.port}`;
  browser = await Browser.launch({ dir: out, args: ["--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
  const page = await browser.newPage();

  const screens = join(out, "screens");
  mkdirSync(screens, { recursive: true });
  const PHONE = 375;
  const DESKTOP = 1280;
  const width = (w: number): Promise<unknown> => page.send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 600 });
  const shot = async (file: string): Promise<void> => {
    const m = await page.send("Page.getLayoutMetrics");
    const w = Math.ceil(m.cssLayoutViewport?.clientWidth ?? m.layoutViewport.clientWidth);
    const height = Math.max(Math.ceil(m.cssContentSize?.height ?? m.contentSize.height), 600);
    const { data } = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height, scale: 1 } });
    writeFileSync(join(screens, file), Buffer.from(data, "base64"));
  };
  /** How far the page is wider than the window: 0 when it does not scroll sideways. */
  const sideways = (): Promise<number> => page.eval<number>("document.documentElement.scrollWidth - document.documentElement.clientWidth");
  const here = (): Promise<string> => page.eval<string>("location.href");
  const sessionCookies = async (): Promise<Record<string, unknown>[]> => ((await page.send("Network.getCookies", { urls: [`${ORIGIN}/`] })).cookies as Record<string, unknown>[]).filter((c) => c.name === "__Host-studio-session");

  // The two designers are made up: one signs up at each width.
  for (const [w, which, who] of [
    [DESKTOP, "desktop", { email: "alice@example.com", name: "Alice", link: "@alice" }],
    [PHONE, "phone", { email: "bob@example.com", name: "Bob", link: "https://example.com/bob" }],
  ] as const) {
    await width(w);
    await studio.mails();

    // Without a session the studio's first page is the login form.
    await page.goto(`${ORIGIN}/`);
    must((await here()) === `${ORIGIN}/login` && (await page.text("h1")) === "登入設計師後台", `${which}: without a session, / goes to the login page`, `${await here()}: ${await page.text("body")}`);
    check((await sideways()) === 0, `${which}: the login page does not scroll sideways`, String(await sideways()));
    await shot(`studio-login-${which}.png`);

    // Sign up.
    await loads(page, () => page.click('a[href="/signup"]'));
    must((await page.text("h1")) === "註冊設計師帳號", `${which}: the sign-up page opens`, await page.text("body"));
    check((await sideways()) === 0, `${which}: the sign-up page does not scroll sideways`, String(await sideways()));
    await page.type("#email", who.email);
    await page.type("#name", who.name);
    await page.type("#link", who.link);
    await shot(`studio-signup-${which}.png`);
    const before = browser.requests.length;
    await loads(page, () => page.clickButton("寄送驗證碼"));
    const post = browser.requests.slice(before).find((r) => r.method === "POST");
    check(post?.url === `${ORIGIN}/signup`, `${which}: 寄送驗證碼 sends the form to the studio`, JSON.stringify(post));
    must((await page.text("h1")) === "輸入驗證碼", `${which}: the browser's own form is taken, and the page that takes the code opens`, await page.text("body"));
    check((await page.text("main")).includes(`我們寄了一封信到 ${who.email}。`), `${which}: it says where the mail went`, await page.text("main"));
    check((await sideways()) === 0, `${which}: the page of the code does not scroll sideways`, String(await sideways()));
    await shot(`studio-code-${which}.png`);

    const mails = await studio.mails();
    must(mails.length === 1 && mails[0]!.to === who.email, `${which}: one mail, to the email typed`, JSON.stringify(mails.map((m) => m.to)));
    const code = /驗證碼是 ([0-9]{6})，/.exec(mails[0]!.text)?.[1] ?? "";
    must(code !== "", `${which}: the mail has a code`);

    // A wrong code first: the page says so, and no cookie is set.
    await page.type("#code", code === "000000" ? "000001" : "000000");
    await loads(page, () => page.clickButton("登入"));
    check((await page.text(".problem")) === "驗證碼不正確或已經過期，請重新寄送驗證碼。", `${which}: a wrong code is refused, and the page says so`, await page.text("main"));
    check((await sessionCookies()).length === 0, `${which}: no session's cookie after a wrong code`);
    if (which === "phone") await shot("studio-code-wrong-phone.png");

    // The code of the mail: logged in, the account waits.
    await page.type("#code", code);
    await loads(page, () => page.clickButton("登入"));
    must((await here()) === `${ORIGIN}/` && (await page.text("h1")) === "等待核准", `${which}: with the mail's code, the account's page opens and says it waits`, `${await here()}: ${await page.text("body")}`);
    const main = await page.text("main");
    check(main.includes("已經收到你的申請。核准之後會寄信給你。") && main.includes(who.email) && main.includes(who.name) && main.includes(who.link), `${which}: it shows the account as it was signed up`, main);
    check((await sideways()) === 0, `${which}: the account's page does not scroll sideways`, String(await sideways()));
    await shot(`studio-pending-${which}.png`);

    // The cookie, as the browser took it.
    const cookies = await sessionCookies();
    must(cookies.length === 1, `${which}: the browser keeps one session's cookie`, JSON.stringify(cookies));
    const c = cookies[0]!;
    check(c.httpOnly === true && c.secure === true && c.sameSite === "Lax" && c.path === "/" && c.domain === HOST, `${which}: it is HttpOnly, Secure, SameSite=Lax, this host's only`, JSON.stringify(c));
    const days = (Number(c.expires) * 1000 - Date.now()) / 86_400_000;
    check(days > 29.9 && days < 30.1, `${which}: it lasts 30 days`, String(days));
    check((await page.eval<string>("document.cookie")) === "", `${which}: the page cannot read it`);
    check((await page.eval<number>("document.scripts.length")) === 0, `${which}: the page has no script`);

    // A reload is still logged in; then log out.
    await page.goto(`${ORIGIN}/`);
    check((await page.text("h1")) === "等待核准", `${which}: still logged in after a reload`);
    await loads(page, () => page.clickButton("登出"));
    must((await here()) === `${ORIGIN}/login`, `${which}: after 登出 the login page is back`, await here());
    check((await sessionCookies()).length === 0, `${which}: the browser keeps the cookie no more`);
    await page.goto(`${ORIGIN}/`);
    check((await here()) === `${ORIGIN}/login`, `${which}: and / goes to the login page again`, await here());

    // Log in again by the login form, with a new code.
    await page.type("#email", who.email);
    await loads(page, () => page.clickButton("寄送驗證碼"));
    const again = /驗證碼是 ([0-9]{6})，/.exec((await studio.mails())[0]?.text ?? "")?.[1] ?? "";
    must(again !== "" && (await page.text("h1")) === "輸入驗證碼", `${which}: the login form mails a new code`, await page.text("body"));
    await page.type("#code", again);
    await loads(page, () => page.clickButton("登入"));
    check((await here()) === `${ORIGIN}/` && (await page.text("h1")) === "等待核准", `${which}: and it logs in to the same account`, `${await here()}: ${await page.text("body")}`);
    await loads(page, () => page.clickButton("登出"));
  }

  // Everything the pages asked for was the studio's own. (The browser's own pages, chrome:// and chrome-extension://, are not the studio's asking.)
  const asked = browser.requests.filter((r) => /^https?:/.test(r.url));
  const others = [...new Set(asked.map((r) => r.url).filter((u) => !u.startsWith(`${ORIGIN}/`)))];
  check(others.length === 0, "the pages asked for nothing but the studio's own pages and style sheet", JSON.stringify(others));
  // /favicon.ico is the browser's own asking, which the studio answers 404.
  const paths = [...new Set(asked.map((r) => `${r.method} ${new URL(r.url).pathname}`))].sort();
  check(JSON.stringify(paths) === JSON.stringify(["GET /", "GET /favicon.ico", "GET /login", "GET /signup", "GET /studio.css", "POST /login", "POST /login/code", "POST /logout", "POST /signup"]), "and for these paths only", JSON.stringify(paths));
} finally {
  await browser?.close();
  await studio.close();
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
