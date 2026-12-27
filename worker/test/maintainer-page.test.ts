// The maintainer's page (scripts/maintainer-page.ts, #436): for a fixed set of
// totals files (test/maintainer-page-fixture.ts), the numbers on the page are
// the files' numbers; the page loads nothing from anywhere; and the totals
// the Worker itself writes (src/count-totals.ts, run in the local workerd)
// are read the same way, so that the page's reading of the format cannot
// drift from the program that writes it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { ACTION_WORDS, DAY_TOTALS_PREFIX, DEFAULT_DAYS, KEPT_PER_DAY, MONTH_TOTALS_PREFIX, REASON_WORDS, SITES, STEP_WORDS, type Snapshot, gather, lastRun, optionsOf, pageOf, sourcesOf, worded } from "../scripts/maintainer-page.ts";
import { FINGERPRINTS, FIXTURE_DAYS, RUNS, androidDone, androidStarted, fixtureDays, fixtureMonth, fixtureSources, webDone, webStarted } from "./maintainer-page-fixture.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { freshProofLog, publishG3 } from "./records.ts";

const WORKER_DIR = join(import.meta.dirname, "..");
const NOW = new Date("2026-11-27T03:00:00Z");

/** The text of a piece of the page: tags out, the few entities the page writes back, spaces as one. */
const textOf = (html: string): string =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, c: string) => String.fromCharCode(Number(c)))
    .replace(/\s+/g, " ")
    .trim();

/** The rows of the table whose caption begins with `caption`, each a list of its cells' text, numbers without commas. */
function rowsOf(html: string, caption: string): string[][] {
  const at = html.indexOf(`<caption>${caption}`);
  assert.ok(at >= 0, `no table "${caption}"`);
  const body = html.slice(html.indexOf("<tbody>", at) + 7, html.indexOf("</tbody>", at));
  return [...body.matchAll(/<tr>(.*?)<\/tr>/g)].map((r) => [...r[1]!.matchAll(/<td>(.*?)<\/td>/g)].map((c) => textOf(c[1]!).replace(/(\d),(?=\d{3})/g, "$1")));
}

/** A step's, a reason's or an action's cell, as text. */
const step = (code: string): string => textOf(worded(STEP_WORDS, code));
const reason = (code: string): string => textOf(worded(REASON_WORDS, code));
const action = (code: string): string => textOf(worded(ACTION_WORDS, code));

/** The part of the page under the heading of one client in a section. */
function clientPart(html: string, section: string, client: string): string {
  const s = html.slice(html.indexOf(`<section id="${section}">`));
  const from = s.indexOf(`<h3${section === "card-proofs" ? ` data-client="${client}"` : ""}>${client}</h3>`);
  assert.ok(from >= 0, `no ${client} in ${section}`);
  const rest = s.slice(from + 4);
  const end = Math.min(...[rest.indexOf("<h3"), rest.indexOf("</section>")].filter((i) => i >= 0));
  return rest.slice(0, end);
}

describe("the maintainer's page of a fixed set of files", () => {
  let snapshot: Snapshot;
  let html: string;
  let asked: string[];
  before(async () => {
    const src = fixtureSources();
    snapshot = await gather(src, { site: "test", days: DEFAULT_DAYS, now: NOW });
    html = pageOf(snapshot);
    asked = src.asked;
  });

  test("it reads the days' and the months' totals and nothing else of the bucket, and the public files", () => {
    assert.deepEqual(
      asked.filter((a) => a.startsWith("list") || a.startsWith("get")),
      [`list ${DAY_TOTALS_PREFIX}`, ...FIXTURE_DAYS.map((d) => `get count-totals/day/${d}.json`), `list ${MONTH_TOTALS_PREFIX}`, "get count-totals/month/2026-10.json", "get count-totals/month/2026-11.json", "list count-totals/verifier/", "get count-totals/verifier/2026-11-25.json", "get count-totals/verifier/2026-11-26.json"],
    );
    assert.deepEqual(asked.filter((a) => !a.startsWith("list") && !a.startsWith("get")), ["data /proof-log/fingerprints.jsonl", "data /crl/index.jsonl", "run reverify.yml", "run watch-test.yml"]);
  });

  test("the card proofs of each day: started and done, newest first, as the files have them", () => {
    const web = clientPart(html, "card-proofs", "web");
    assert.deepEqual(
      rowsOf(web, "每天"),
      FIXTURE_DAYS.map((d, i) => [d, String(webStarted(i)), String(webDone(i)), `${((100 * webDone(i)) / webStarted(i)).toFixed(1)}%`]).reverse(),
    );
    const android = clientPart(html, "card-proofs", "android");
    assert.deepEqual(
      rowsOf(android, "每天").map((r) => r.slice(0, 3)),
      FIXTURE_DAYS.map((d, i) => [d, String(androidStarted(i)), String(androidDone(i))]).reverse(),
    );
    // A client with no count in the days has no part.
    assert.ok(!html.includes(`data-client="ios"`));
  });

  test("the funnel: the days' sums of started, then of each step reached, up to done", () => {
    const days = fixtureDays();
    const funnel = rowsOf(clientPart(html, "card-proofs", "web"), "漏斗");
    const started = days.reduce((a, d) => a + d.attempts.web!.started, 0);
    assert.deepEqual(funnel[0]!.slice(0, 2), ["開始", String(started)]);
    const steps = Object.keys(days[0]!.attempts.web!.reached);
    assert.deepEqual(
      funnel.slice(1).map((r) => r.slice(0, 2)),
      steps.map((s) => [step(s), String(days.reduce((a, d) => a + d.attempts.web!.reached[s]!, 0))]),
    );
    // Done is the last step, once: the day's `done` is the attempts that reached it.
    assert.deepEqual(funnel.at(-1)!.slice(0, 2), [step("done"), String(days.reduce((a, d) => a + d.attempts.web!.done, 0))]);
  });

  test("the reasons: each code's sum over the days, most first, none that did not happen", () => {
    const days = fixtureDays();
    const web = clientPart(html, "reasons", "web");
    const sums = (pick: (d: (typeof days)[number]) => Record<string, number>) => {
      const out = new Map<string, number>();
      for (const d of days) for (const [k, v] of Object.entries(pick(d))) out.set(k, (out.get(k) ?? 0) + v);
      return [...out].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [reason(k), String(v)]);
    };
    assert.deepEqual(rowsOf(web, "停下來"), sums((d) => d.stops.web!));
    assert.deepEqual(rowsOf(web, "重試"), sums((d) => d.retries.web!));
  });

  test("the durations: each timed step's levels, summed over the days", () => {
    const days = fixtureDays();
    const web = clientPart(html, "durations", "web");
    const body = web.slice(web.indexOf("<tbody>"));
    const rows = [...body.matchAll(/<tr>(.*?)<\/tr>/g)].map((r) => [...r[1]!.matchAll(/<td>(.*?)<\/td>/g)].map((c) => textOf(c[1]!).replace(/,/g, "")));
    assert.deepEqual(
      rows,
      ["crl", "tree", "proved"].map((s) => [step(s), ...Object.keys(days[0]!.durations.web![s]!).map((l) => String(days.reduce((a, d) => a + d.durations.web![s]![l]!, 0)))]),
    );
  });

  test("the actions: each code's sum over the days, most first, none that did not happen; the two after a card proof was done among them", () => {
    const days = fixtureDays();
    const sums = (client: string) => {
      const out = new Map<string, number>();
      for (const d of days) for (const [k, v] of Object.entries(d.actions[client]!)) out.set(k, (out.get(k) ?? 0) + v);
      return [...out].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [action(k), String(v)]);
    };
    const web = rowsOf(clientPart(html, "actions", "web"), "次數");
    assert.deepEqual(web, sums("web"));
    // Written out by hand: 9 + 10 + … + 15, and 4 + 6 + … + 16.
    assert.deepEqual(web.find((r) => r[0] === "過卡完成後，複製島民證明的連結（done_copy_link）")?.[1], "84");
    assert.deepEqual(web.find((r) => r[0] === action("done_share_threads"))?.[1], "70");
    assert.deepEqual(rowsOf(clientPart(html, "actions", "android"), "次數"), [[action("tap_dropped"), "42"]]);
  });

  test("the months' cells: each value's attempts and done, most attempts first; then the attempts without the value, and other", () => {
    assert.deepEqual(rowsOf(html, "2026-11　web　讀卡機").map((r) => r.slice(0, 3)), [
      ["ACS ACR39U ICC Reader 0", "130", "98"],
      ["Generic Smart Card Reader Interface 0", "70", "50"],
      ["（沒有帶這個值）", "85", "48"],
    ]);
    assert.deepEqual(rowsOf(html, "2026-11　web　瀏覽器和版本").map((r) => r.slice(0, 3)), [
      ["chrome 131", "210", "150"],
      ["edge 131", "60", "41"],
      ["firefox 133", "12", "4"],
      ["other", "3", "1"],
    ]);
    // The reason most attempts stopped for, in words.
    assert.equal(rowsOf(html, "2026-11　web　瀏覽器和版本")[0]![4], "連不上內政部的元件（component_unreachable），30 次");
    assert.deepEqual(rowsOf(html, "2026-11　android　app 版本")[0]!.slice(0, 3), ["1.0.0", "40", "28"]);
  });

  test("the cards of a month, the cards' pages of the last day, and the devices of a month that is over", () => {
    assert.deepEqual(rowsOf(html, "2026-11（前 20 張"), [
      ["7K2Q9FM4XD", "412", "9", "31"],
      ["3MZ8R2KQ0P", "120", "2", "7"],
      ["9QW4T6YH2B", "15", "0", "1"],
      ["全部 3 張", "547", "11", "39"],
    ]);
    assert.deepEqual(rowsOf(html, "2026-11-26：證明紀錄裡的 518 張島民證明"), [
      ["0", "380"],
      ["1–9", "106"],
      ["10–99", "18"],
      ["100 以上", "2"],
    ]);
    const devices = html.slice(html.indexOf('<section id="devices">'));
    const rows = [...devices.slice(devices.indexOf("<tbody>")).matchAll(/<tr>(.*?)<\/tr>/g)].map((r) => [...r[1]!.matchAll(/<td>(.*?)<\/td>/g)].map((c) => textOf(c[1]!)));
    assert.deepEqual(rows, [
      ["2026-11", "月份還沒結束", "", ""],
      ["2026-10", "4", "1", "1"],
    ]);
  });

  test("the operations: the fingerprint file's last lines, each issuer key's newest usable CRL line, the last runs", () => {
    assert.deepEqual(rowsOf(html, "指紋檔的最後幾行"), [...FINGERPRINTS].reverse().map((f) => [f.date, String(f.count)]));
    assert.deepEqual(rowsOf(html, "清冊存檔"), [
      ["G2", "812", "2026-11-26T16:00:00Z", "2026-11-27"],
      ["G3", "4471", "2026-11-26T15:30:00Z", "2026-11-26"],
    ]);
    assert.deepEqual(rowsOf(html, "最近一次執行").map((r) => r.slice(0, 3)), [
      ["每天的獨立驗證（reverify）：測試和正式網站一起跑", RUNS["reverify.yml"]!.conclusion, RUNS["reverify.yml"]!.created_at],
      ["外部檢查（watch-test）", RUNS["watch-test.yml"]!.conclusion, RUNS["watch-test.yml"]!.created_at],
    ]);
  });

  test("the verifier: each day's submissions, the three levels of time, and how often there was no answer, with the sum first", () => {
    const section = html.slice(html.indexOf('<section id="verifier">'));
    assert.deepEqual(rowsOf(section, "每天"), [
      ["全部 2 天", "1241", "311", "930", "1138", "83", "20", "20"],
      ["2026-11-26", "1200", "300", "900", "1100", "80", "20", "20"],
      ["2026-11-25", "41", "11", "30", "38", "3", "0", "0"],
    ]);
  });

  test("the verifier's reasons: added up over instances and stages, the ones that should never happen first and marked, a code with no words by itself", () => {
    assert.deepEqual(rowsOf(html, "沒有驗出結果的原因"), [
      ["驗證程式中途停掉", "wasm_trap", "2", "2026-11-26", "不該出現，請工程師照 worker/docs/proof-verification.md「送出失敗的原因」處理"],
      ["等太久，不再等它", "timeout", "15", "2026-11-26", ""],
      ["其他", "some_new_code", "3", "2026-11-26", ""],
    ]);
  });

  test("the page loads nothing: no script, no file of any kind, a policy that allows none, links only to its own parts and to the runs", () => {
    assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">/);
    for (const re of [/<script/i, /<link/i, /<img/i, /<iframe/i, /<object/i, /<embed/i, /<form/i, /\ssrc=/i, /url\(/i, /@import/i, /srcset/i]) assert.doesNotMatch(html, re);
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!);
    assert.ok(hrefs.length > 0);
    for (const h of hrefs) assert.ok(h.startsWith("#") || h.startsWith("https://github.com/iamreal-tw/iamreal/actions/runs/"), h);
  });
});

describe("the codes in words", () => {
  const spec = readFileSync(join(WORKER_DIR, "..", "spec", "counts.md"), "utf8");
  /** The codes of the table under a heading of spec/counts.md. */
  const codesOf = (heading: string): string[] => {
    const section = spec.split(/^#{2,3} /m).find((s) => s.startsWith(`${heading}\n`));
    assert.ok(section !== undefined, heading);
    const codes = [...section.matchAll(/^\| `([a-z0-9_]+)` \|/gm)].map((m) => m[1]!);
    assert.ok(codes.length > 0, heading);
    return codes;
  };

  for (const [name, words, headings] of [
    ["steps", STEP_WORDS, ["Steps"]],
    ["reasons", REASON_WORDS, ["Reasons"]],
    ["actions", ACTION_WORDS, ["Actions of a card proof", "App actions without IDs", "Actions of a visitor"]],
  ] as const) {
    test(`${name}: every code of spec/counts.md has its words in Chinese, and there is no other`, () => {
      assert.deepEqual(Object.keys(words).sort(), headings.flatMap(codesOf).sort());
      for (const [code, text] of Object.entries(words)) assert.match(text, /\p{Script=Han}/u, code);
    });
  }

  test("a timed step is a step, so it has its words", () => {
    for (const code of codesOf("Timed steps")) assert.ok(Object.hasOwn(STEP_WORDS, code), code);
  });

  test("the words, then the code in brackets; a code with no words is shown by itself, escaped", () => {
    assert.equal(textOf(worded(REASON_WORDS, "pin_incorrect")), "PIN 碼錯誤（pin_incorrect）");
    assert.equal(worded(REASON_WORDS, "toString"), "<code>toString</code>");
    assert.equal(worded(REASON_WORDS, "<b>"), "<code>&#60;b&#62;</code>");
  });
});

describe("one page is of one site", () => {
  test("the bucket of each site is the one its Worker writes to, and the two share no key file and no page file", () => {
    const config = readFileSync(join(WORKER_DIR, "wrangler.jsonc"), "utf8");
    const bucketsOf = (text: string) => [...text.matchAll(/"binding": "CONNECTION_LOG", "bucket_name": "([^"]+)"/g)].map((m) => m[1]);
    const production = config.indexOf('"production": {');
    assert.ok(production > 0);
    assert.deepEqual([bucketsOf(config.slice(0, production)), bucketsOf(config.slice(production))], [[SITES.test.bucket], [SITES.production.bucket]]);
    assert.notEqual(SITES.test.keyFile, SITES.production.keyFile);
    assert.notEqual(optionsOf(["--site", "production"]).out, optionsOf([]).out);
  });

  for (const [site, bucket, data, other] of [["test", "iamreal-test-logs", "test-data.iamreal.tw", "正式網站"], ["production", "iamreal-logs", "data.iamreal.tw", "測試網站"]] as const) {
    test(`${site}: every request goes to its own bucket, under count-totals/, and its own data domain, and the title names it`, async () => {
      const asked: URL[] = [];
      const fetchFn = (async (url: string | URL | Request) => {
        asked.push(new URL(String(url)));
        return new Response("<ListBucketResult></ListBucketResult>", { status: 200 });
      }) as typeof fetch;
      const html = pageOf(await gather(sourcesOf(site, { accountId: "made-up", accessKeyId: "made-up", secretAccessKey: "made-up" }, fetchFn), { site, days: DEFAULT_DAYS, now: NOW }));
      const r2 = asked.filter((u) => u.hostname.endsWith(".r2.cloudflarestorage.com"));
      assert.deepEqual(r2.map((u) => [u.pathname, u.searchParams.get("prefix")]), [DAY_TOTALS_PREFIX, MONTH_TOTALS_PREFIX, "count-totals/verifier/"].map((prefix) => [`/${bucket}`, prefix]));
      assert.deepEqual(asked.filter((u) => u.hostname.endsWith("iamreal.tw")).map((u) => u.href), [`https://${data}/proof-log/fingerprints.jsonl`, `https://${data}/crl/index.jsonl`]);
      // The outside check is the test site's: the production page does not show it.
      assert.equal(asked.some((u) => u.pathname.includes("watch-test.yml")), site === "test");
      assert.equal(html.includes("watch-test"), site === "test");
      for (const tag of ["title", "h1"]) assert.ok(html.includes(`<${tag}>iamreal 維護者的數字：${SITES[site].name}</${tag}>`), tag);
      assert.ok(!html.includes(`這一頁只有${other}`));
    });
  }
});

describe("what other people wrote is only text on the page", () => {
  test("a domain, a reader's name, a short ID: escaped, nothing of them is markup", async () => {
    const days = fixtureDays();
    days[6]!.sources.home!.domains[`"><script>alert(1)</script>`] = 999;
    const months = [{ ...fixtureMonth() }];
    months[0]!.card_proofs.web!.reader!.values[`<img src=x onerror=alert(1)>`] = { attempts: 500, done: 0, stops: {}, retries: {} };
    const html = pageOf(await gather(fixtureSources({ days, months }), { site: "test", days: DEFAULT_DAYS, now: NOW }));
    assert.doesNotMatch(html, /<script|<img/);
    assert.ok(html.includes("&#60;script&#62;") && html.includes("&#60;img src=x"));
  });
});

describe("where the page's numbers come from when something cannot be read", () => {
  test("no totals, no public files, no runs: the page says so, and is made", async () => {
    const src = fixtureSources({ days: [], months: [] });
    const html = pageOf(await gather({ ...src, data: async () => new Response("", { status: 503 }), run: async () => { throw new Error("offline"); } }, { site: "test", days: DEFAULT_DAYS, now: NOW }));
    for (const s of ["還沒有每天的加總", "讀不到指紋檔", "讀不到清冊存檔的索引", "讀不到"]) assert.ok(html.includes(s), s);
  });

  test("the last run of a workflow: GitHub's public API, without a token; anything but a run is none", async () => {
    const asked: { url: string; headers: Record<string, string> }[] = [];
    const answer = (status: number, body: unknown) => async (url: string | URL | Request, init?: RequestInit) => {
      asked.push({ url: String(url), headers: init?.headers as Record<string, string> });
      return new Response(JSON.stringify(body), { status });
    };
    const run = { conclusion: "success", created_at: "2026-11-26T16:31:02Z", html_url: "https://github.com/iamreal-tw/iamreal/actions/runs/1" };
    assert.deepEqual(await lastRun("reverify.yml", answer(200, { workflow_runs: [{ ...run, id: 1 }] }) as typeof fetch), run);
    assert.equal(asked[0]!.url, "https://api.github.com/repos/iamreal-tw/iamreal/actions/workflows/reverify.yml/runs?branch=main&status=completed&per_page=1&exclude_pull_requests=true");
    assert.ok(!Object.keys(asked[0]!.headers).some((h) => h.toLowerCase() === "authorization"));
    // A general User-Agent: no project's name (CONTRIBUTING.md, "工作時對外的請求").
    assert.equal(asked[0]!.headers["User-Agent"], "Mozilla/5.0 (compatible)");
    // A link that is not a run's page of this repository is not put on the page.
    for (const html_url of ["https://example.com/x", "javascript:alert(1)", "https://github.com/iamreal-tw/iamreal/actions/runs/1/../../x"]) assert.equal(await lastRun("reverify.yml", answer(200, { workflow_runs: [{ ...run, html_url }] }) as typeof fetch), null);
    assert.equal(await lastRun("reverify.yml", answer(200, { workflow_runs: [] }) as typeof fetch), null);
    assert.equal(await lastRun("reverify.yml", answer(403, {}) as typeof fetch), null);
  });

  test("the options: --site, --days and --out, and nothing else; the test site unless asked", () => {
    assert.equal(optionsOf([]).days, DEFAULT_DAYS);
    assert.equal(optionsOf([]).site, "test");
    assert.equal(optionsOf(["--site", "production"]).site, "production");
    assert.deepEqual(optionsOf(["--days", "7", "--out", "/tmp/x.html"]), { site: "test", days: 7, out: "/tmp/x.html" });
    for (const bad of [["--site", "prod"], ["--site"], ["--days", "0"], ["--days", "x"], ["--days"], ["--token", "x"]]) assert.throws(() => optionsOf(bad));
  });

  test("a listing that answers a key outside the totals' prefixes: that key is not read", async () => {
    const src = fixtureSources();
    const keys = src.totals.keys;
    src.totals.keys = async (prefix) => [...(await keys(prefix)), "connection/2026-11-20/x.json", `${prefix}../../connection/x.json`];
    await gather(src, { site: "test", days: DEFAULT_DAYS, now: NOW });
    assert.deepEqual(src.asked.filter((a) => a.startsWith("get") && !/^get count-totals\/(day|month|verifier)\/[0-9-]+\.json$/.test(a)), []);
  });

  test("the prefixes and the number of values a day keeps, written again, are src/count-totals.ts's", () => {
    const source = readFileSync(join(WORKER_DIR, "src", "count-totals.ts"), "utf8");
    assert.match(source, new RegExp(`export const KEPT_PER_DAY = ${KEPT_PER_DAY};`));
    assert.match(source, /export const COUNT_TOTALS_PREFIX = "count-totals\/";/);
    assert.match(source, /DAY_TOTALS_PREFIX = `\$\{COUNT_TOTALS_PREFIX\}day\/`;/);
    assert.match(source, /MONTH_TOTALS_PREFIX = `\$\{COUNT_TOTALS_PREFIX\}month\/`;/);
    assert.equal(DAY_TOTALS_PREFIX, "count-totals/day/");
    assert.equal(MONTH_TOTALS_PREFIX, "count-totals/month/");
  });
});

describe("the totals the Worker writes are read as the page reads the fixed ones", () => {
  let worker: TestWorker;
  before(async () => {
    worker = await startWorker();
    await worker.setVerifier("stand-in");
    await freshProofLog(worker);
    await publishG3(worker);
    await worker.emptyConnectionLog();
  });
  after(() => worker.close());

  test("a day with two web attempts, one done and one stopped: the page's numbers are the file's", async () => {
    const D = "2026-11-20";
    const count = (attempt: string, more: Record<string, string>) => ({ client: "web", ...more, device_id: "2".repeat(32), attempt_id: attempt, browser: "chrome", os: "windows", browser_version: "131", os_version: "10.0", reader: "ACS ACR39U ICC Reader 0" });
    const a = "a".repeat(32);
    const b = "b".repeat(32);
    const steps = ["open", "read", "component", "certificates", "certificate", "config", "circuit", "engine", "crl", "tree", "checked", "pin", "scope_signed", "state", "chosen", "confirmed", "challenge", "code_signed", "proved", "done"];
    const counts = [
      ...steps.map((step) => count(a, { event: "step", step })),
      count(a, { event: "duration", step: "proved", took: "10s_30s" }),
      // Pressed after it was done, with its attempt ID.
      count(a, { event: "action", action: "done_copy_link" }),
      count(a, { event: "action", action: "done_share_threads" }),
      count(a, { event: "action", action: "done_share_threads" }),
      count(b, { event: "step", step: "open" }),
      count(b, { event: "step", step: "read" }),
      count(b, { event: "stop", reason: "component_unreachable" }),
    ];
    await worker.putInConnectionLogBucket(`count-events/${D}/${D}T04:00Z.json`, `${JSON.stringify({ minute: `${D}T04:00Z`, counts, dropped: 0 })}\n`);
    await worker.setClock(new Date("2026-11-21T02:00:00Z"));
    await worker.runSchedule();

    const files = new Map((await worker.connectionLog()).map((o) => [o.key, o.text]));
    const dayText = files.get(`count-totals/day/${D}.json`);
    assert.ok(dayText !== undefined, "the Worker wrote the day's totals");
    const day = JSON.parse(dayText);
    const store = {
      keys: async (prefix: string) => [...files.keys()].filter((k) => k.startsWith(prefix)).sort(),
      text: async (key: string) => files.get(key) ?? null,
    };
    const html = pageOf(await gather({ totals: store, data: async () => new Response("", { status: 404 }), run: async () => null }, { site: "test", days: DEFAULT_DAYS, now: NOW }));

    // The file says what was put in, and the page what the file says.
    assert.deepEqual([day.attempts.web.started, day.attempts.web.done], [2, 1]);
    assert.deepEqual(rowsOf(clientPart(html, "card-proofs", "web"), "每天"), [[D, "2", "1", "50.0%"]]);
    assert.deepEqual(rowsOf(clientPart(html, "reasons", "web"), "停下來"), [[reason("component_unreachable"), String(day.stops.web.component_unreachable)]]);
    assert.equal(day.durations.web.proved["10s_30s"], 1);
    assert.match(clientPart(html, "durations", "web"), /<code>proved<\/code>）<\/td>(<td>.*?<\/td>){3}<td><span class="n" data-n="1">1<\/span><\/td>/);
    assert.deepEqual(rowsOf(html, "2026-11　web　讀卡機")[0]!.slice(0, 3), ["ACS ACR39U ICC Reader 0", "2", "1"]);
    // The actions after done: in the day's file and on the page; the attempt they carry is still the one done, not another begun.
    assert.deepEqual([day.actions.web.done_copy_link, day.actions.web.done_share_threads], [1, 2]);
    assert.deepEqual(rowsOf(clientPart(html, "actions", "web"), "次數"), [[action("done_share_threads"), "2"], [action("done_copy_link"), "1"]]);
  });
});
