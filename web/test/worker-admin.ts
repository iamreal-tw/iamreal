// The admin's buttons pressed in headless Chrome, against the Worker
// (worker/) in the local workerd (#644): a maintainer opens a feedback,
// changes its state, writes its issues and presses 存下, then ticks the box
// and presses 刪除. The browser fills in `Origin` and `Sec-Fetch-Site`
// itself, by the admin's own `Referrer-Policy`: with `no-referrer` it sends
// `Origin: null` with the form's POST, which the admin refuses (403), and
// this test fails. worker/test/admin.test.ts sends the headers it writes
// itself, and cannot see that.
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
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { startWorker } from "../../worker/test/harness.ts";
import { START } from "../../worker/test/records.ts";
import { Browser, type Page } from "./e2e/cdp.ts";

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

const worker = await startWorker();
let browser: Browser | undefined;
try {
  const key = await signingKey("test-key-1");
  await worker.setAccessCerts(certsOf(key));
  await worker.setClock(START);
  const jwt = await accessJwt(key, maintainerClaims(START));

  const sent = await worker.fetch("/api/v1/feedback", { method: "POST", body: JSON.stringify({ message: "按鈕按不下去", client: "web" }), headers: { "CF-Connecting-IP": "203.0.113.1" } });
  if (sent.status !== 204) throw new Error(`sending the feedback: HTTP ${sent.status}`);
  const kept = (await worker.connectionLog()).filter((o) => /^feedback\/\d{4}-\d{2}-\d{2}\/[^/]+\.json$/.test(o.key));
  if (kept.length !== 1) throw new Error(`the bucket holds ${kept.length} feedback`);
  const feedbackKey = kept[0]!.key;
  const name = /^feedback\/[^/]+\/(.+)\.json$/.exec(feedbackKey)![1]!;
  const feedbackPath = `/admin/feedback/${name}`;
  /** The keys of the feedback and of what is kept under it (its state). */
  const keyBase = feedbackKey.slice(0, -".json".length);

  // The admin's domain, at the Worker's port.
  const ORIGIN = `http://${ADMIN.host}:${worker.url.port}`;
  browser = await Browser.launch({
    dir: out,
    args: [`--host-resolver-rules=MAP ${ADMIN.host} 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=${ORIGIN}`],
  });
  const page = await browser.newPage();
  await page.send("Network.setExtraHTTPHeaders", { headers: { "Cf-Access-Jwt-Assertion": jwt } });

  await page.goto(`${ORIGIN}${feedbackPath}`);
  must((await page.text("h1")).endsWith("收到的回饋"), "the page of the feedback opens", await page.text("body"));

  // 存下: pending, two issues, replied.
  await page.click('input[name="state"][value="pending"]');
  await page.eval(`document.querySelector('input[name="issues"]').value = ""`);
  await page.type('input[name="issues"]', "34, #12");
  await page.click('input[name="replied"]');
  const requestsBefore = browser.requests.length;
  await loads(page, () => page.clickButton("存下"));
  const post = browser.requests.slice(requestsBefore).find((r) => r.method === "POST");
  check(post?.url === `${ORIGIN}${feedbackPath}/state`, "存下 sends the form to the admin", JSON.stringify(post));
  const back = await page.eval<string>("location.href");
  must(back === `${ORIGIN}${feedbackPath}`, "after 存下 the page of the feedback is back", `${back}: ${await page.text("body")}`);
  const shown = await page.eval<{ state: string | null; issues: string; replied: boolean }>(`({
    state: document.querySelector('input[name="state"]:checked')?.value ?? null,
    issues: document.querySelector('input[name="issues"]').value,
    replied: document.querySelector('input[name="replied"]').checked,
  })`);
  check(JSON.stringify(shown) === JSON.stringify({ state: "pending", issues: "12, 34", replied: true }), "the page reads back what was saved", JSON.stringify(shown));
  const state = (await worker.connectionLog()).find((o) => o.key === `${keyBase}/state.json`);
  check(JSON.stringify(state?.entry) === JSON.stringify({ state: "pending", issues: [12, 34], replied: true }), "the bucket holds the state saved", JSON.stringify(state?.entry));

  // 刪除: the box ticked, then the button.
  await page.click('input[name="confirm"]');
  await loads(page, () => page.clickButton("刪除"));
  const afterDelete = await page.eval<string>("location.href");
  must(afterDelete === `${ORIGIN}/admin/`, "after 刪除 the list is back", `${afterDelete}: ${await page.text("body")}`);
  check(!(await page.eval<boolean>(`[...document.querySelectorAll("a")].some((a) => a.getAttribute("href").includes(${JSON.stringify(name)}))`)), "the list has the feedback no more", await page.text("body"));
  const left = (await worker.connectionLog()).filter((o) => o.key.startsWith(keyBase));
  check(left.length === 0, "the bucket holds nothing of it", JSON.stringify(left.map((o) => o.key)));
} finally {
  await browser?.close();
  await worker.close();
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
