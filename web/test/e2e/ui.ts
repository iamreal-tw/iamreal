// The whole card proof from the screen, in headless Chrome, against the back
// end: the Worker (worker/) in the local workerd, its test build, with test
// keys, a fake card behind a fake component, a fake MOICA for the mirror.
// Nothing real: no card, no PIN, no certificate, no MOICA key. No Go server
// is built or started; the one Go program here is iamreal-verify, which
// re-verifies what the Worker published.
//
//   IAMREAL_BB=/path/to/bb node --experimental-strip-types test/e2e/ui.ts [1|2]
//
// In two halves, each with a back end, a component and a browser of its own,
// so that the workflow can run them at the same time (#1034,
// checks-browser.yml): the first is one card's days, to the proof log
// published and re-verified; the second is what stops a card proof, the other
// cards, and the two other builds. Without an argument, one after the other.
// Every step is in one of them (`half`, below). Of 6., the headers are looked
// at in the first; the connections, the windows and the storage in both, each
// of its own run.
//
// 1. Makes throwaway issuer keys (G2, G3), cards and CRLs (test/fixtures/).
// 2. Starts the Worker's test build (worker-site.ts, worker/test/harness.ts)
//    with those issuer keys, a fake MOICA, the test log (its platform
//    table: test-example and threads), and the page built in mode "test"
//    (vite.config.ts) as the files of its card proof page (Static Assets).
//    A small server in front of it stands in the place of the data domain:
//    it sends the CRL archive from the Worker's bucket, read-only.
// 3. Runs a fake component (fake-component.ts) on localhost, on a port the
//    system gives, before the page is built: the test build's component
//    address. Two runs at once, each in its own worktree, share no port.
// 4. Clicks through the steps like a cardholder (real mouse events,
//    cdp.ts; design/copy/card-proof.md): one card proof handles the card's
//    whole list of accounts (ADR-0017). With one card: a first declaration
//    of one platform; card proof again with nothing changed; a switch on
//    the day of the first (a switch like any other); 3 records today (step 4 keeps the list and
//    offers nothing but 回到開頭); a second platform added, with 上一步 back
//    and forth; a switch; one account withdrawn; the server finding 3
//    records today when the list is sent; everything withdrawn; an empty
//    list for a card that declares nothing (請至少填一個帳號); both declared
//    again; the third switch, which the server records as a switch where the
//    screen said nothing changes (the card's state changed on its way: the
//    screen tells the cardholder, kind_mismatch); a platform the page does
//    not know (the config without its row): the account kept in the list as
//    it is; then the Worker restarted: the fourth and fifth switches
//    recorded, step 4 saying none is left and refusing another account typed
//    anyway, and a sixth refused by the record rules (switch_limit). Along
//    the way: a submission that did not get through (再試一次), one the
//    server refused (its request ID on the screen); 回到開頭 and 取消 on steps 4 and 5, then card
//    proofs again on the same page with the same proof engine; step 3's
//    上一步; the PIN's wait running out; a window the browser blocked on each
//    of the three clicks; every case that stops before the PIN is asked,
//    each written under its item (and a platform table the page cannot
//    read); a card's state it cannot read; a wrong PIN, a locked card, a PIN
//    that is not sent; 確認卡片 pressed again while the card is confirmed;
//    the preview of a profile (a new tab, nothing else); 複製連結; after the
//    submission, your island proof with the server's list of faces: a face
//    pressed is the one chosen (several pressed in a row: the last), 看全部
//    and the page of faces, where one is only previewed until 換成這一張
//    (#1001), 換一張卡面 in place of the row for a card that had an account
//    (#1002), 分享到 Threads and 下一步 pressed before it was
//    sent, the link shared with the version of the face on the screen, a
//    face not chosen, nothing sent when none is pressed, and a permit that
//    is over; then hang it
//    when an account is new or changed, and the card's page in the same
//    tab, straight from step 5 when everything is withdrawn. The
//    card's records fall on several days: the Worker's clock (its test
//    build's) and the page's (Date.now) move ahead together, and the fake
//    MOICA publishes a CRL each day, fetched by the Worker's mirror.
// 5. Has the Worker publish the proof log as it does when the date changes,
//    and re-verifies everything it wrote with iamreal-verify:
//    every record valid, the kinds those the screens showed, the card's list
//    the one the steps after the submission showed last. Then other cards: two cards declaring the
//    same account (還有別的卡片也宣告了), an answer whose kinds cannot be read
//    (the sentence that says so), and an answer lost after the server appended the
//    record (challenge_used, then the card's state shows the list); a
//    platform table with Threads only (steps 5 and 7 name the one platform).
// 6. Checks the response headers, that the page is cross-origin isolated,
//    that no Content-Security-Policy was violated, that the page and its
//    workers connected to nothing but their own origin (the component's
//    window aside), and that the browser's storage holds the CRL numbers
//    and nothing else; that the PIN is in no field, attribute, storage or
//    global after it was used, and neither are the name, the certificates
//    and the card's signatures once a card proof was left.
// 7. Opens the production build at step 1 (nothing clicked): it knows
//    Threads only, so step 1 names the one platform.
// 8. Opens the test site's build (mode "testsite") at step 1, served by a
//    Worker as a deploy serves it: the mark of a test log above the
//    page, the test site's headers, nothing asked of MOICA's component.
//
// The browser resolves no host name but localhost and 127.0.0.1
// (--host-resolver-rules): the preview's new tab, on the platform's
// address, gets no further than its name.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { SITE_DOMAIN, cardPath, handle, presentationOf } from "../../src/platforms.ts";
import { scopeOf } from "iamreal-protocol/scope.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { VISIT_ID_KEY } from "iamreal-protocol/counts.ts";
import { DEVICE_ID_KEY } from "../../src/counts.ts";
import { CLOSE_AGAIN_MS } from "../../src/card/hipki.ts";
import { STORAGE_KEY_PREFIX } from "../../src/storage.ts";
import { COPY, fill } from "../../src/ui/copy.ts";
import { qrCode } from "../../src/ui/qr.ts";
import { CERT_POLICIES, KEY_USAGE_ENCRYPTION, AUTHORITY_KEY_ID, SUBJECT_KEY_ID, buildTbs, certificate, name, subjectDirectoryAttributes } from "../fixtures/certs.ts";
import { makeCrl } from "../fixtures/crls.ts";
import { type TestKey, hex, makeKey } from "../fixtures/der-build.ts";
import { randomSerials, testIssuerKeys } from "../fixtures/world.ts";
import { Browser, Page, sleep } from "./cdp.ts";
import { RUN_HOURS, anchorOffset, taiwanDate } from "./clock.ts";
import { facesLoaded } from "./faces.ts";
import { FakeComponent, type FakeCardSpec } from "./fake-component.ts";
import { CONTENT_SECURITY_POLICY, ISOLATION_HEADERS, OPENER_HEADERS, TEST_SITE_CONTENT_SECURITY_POLICY } from "./headers.ts";
import { startWorkerSite } from "./worker-site.ts";
import { darkPicture, lightPicture } from "../../../worker/test/face-pictures.ts";

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..");
const repo = join(web, "..");
/** The half of the test this run goes through. */
const HALF = process.argv[2];
if (HALF === undefined) {
  // What an earlier run left is not what this one takes.
  rmSync(join(web, "test-output", "ui"), { recursive: true, force: true });
  // Both, also when the first fails: one run says what is wrong in each.
  const passed = ["1", "2"].map((h) => {
    console.log(`\n=== half ${h} of 2`);
    return spawnSync(process.execPath, ["--experimental-strip-types", fileURLToPath(import.meta.url), h], { stdio: "inherit" }).status === 0;
  });
  console.log(`\n${passed.map((ok, i) => `half ${i + 1}: ${ok ? "passed" : "FAILED"}`).join("\n")}`);
  process.exit(passed.every(Boolean) ? 0 : 1);
}
if ((HALF !== "1" && HALF !== "2") || process.argv.length > 3) throw new Error("test/e2e/ui.ts [1|2]: which half of the test, both without one");
/** The half that what follows in this file is in. It is set between the steps; the other half's steps and days are not gone through. */
let half: "1" | "2" | "both" = "1";
const inThisHalf = (): boolean => half === "both" || half === HALF;
const out = join(web, "test-output", "ui", HALF);
const BB = process.env.IAMREAL_BB;
if (!BB) throw new Error("set IAMREAL_BB to the bb 6.0.0 executable (verifier/README.md)");
const PIN = "834271";
/** The test log's scope string: the first signature signs it (protocol/src/scope.ts). */
const SCOPE = scopeOf("test");
/** The test log's platform table, as the server's config sends it (spec/scope.md). */
const EXAMPLE = "test-example";
const EXAMPLE_NAME = "Example (no real service)";
const THREADS = "threads";
const THREADS_NAME = "Threads";
/**
 * The test build's wait for the second signature (the page's is 5 minutes,
 * test/flow.test.ts): long enough for every case here, short enough to wait out.
 */
const IDLE_MS = 35_000;

let failures = 0;
const check = (ok: boolean, what: string): boolean => {
  console.log(`${ok ? "ok    " : "FAIL  "} ${what}`);
  if (!ok) failures++;
  return ok;
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1. Keys, cards, CRLs ---------------------------------------------------------

const issuerKeys = await testIssuerKeys();
const issuers = [
  { name: "G2" as const, modulus: issuerKeys.G2.modulus.toString(16), bits: 2048 as const },
  { name: "G3" as const, modulus: issuerKeys.G3.modulus.toString(16), bits: 4096 as const },
];
// For iamreal-verify (-test-issuers): the keys the CRLs and the cards' certificates are signed by.
const issuersDir = join(out, "issuers");
mkdirSync(issuersDir);
for (const n of ["G2", "G3"] as const) writeFileSync(join(issuersDir, `issuer-${n}.der`), issuerKeys[n].spki);

const yymmdd = (d: Date) => d.toISOString().slice(2, 10).replace(/-/g, "");
/** The most records of one card the local Worker writes a day (`card-state`'s `daily_limit`; worker/src/settings.ts). */
const DAILY_LIMIT = 3;
/**
 * The test's clock, the Worker's and the page's together, runs `day` whole
 * days ahead of the machine's (setDay below): the back end writes at most 3
 * records of a card a day (docs/api/card-proof.md, `daily_limit`), and this
 * test makes many with one card. Each day the fake MOICA publishes a CRL dated that day.
 *
 * Under those whole days, all three run `AHEAD` of the machine's clock, so
 * that the run starts at noon in Taiwan (clock.ts): what the test expects
 * and what the page shows are never on two sides of midnight (#219).
 */
let day = 0;
const MACHINE_START = Date.now();
const AHEAD = anchorOffset(MACHINE_START);
/** The test's clock: the machine's, `AHEAD`; the whole days come on top. */
const testNow = () => Date.now() + AHEAD;
/** The date of day `n`, from one fixed instant, the run's start on the test's clock: noon in Taiwan. The clocks that run keep that date (checked last). */
const dayOf = (n: number) => taiwanDate(MACHINE_START + AHEAD + n * 86_400_000);
const today = () => dayOf(day);
const firstDay = dayOf(0);

interface TestCard {
  spec: () => FakeCardSpec;
  serial: bigint;
}

async function makeCard(o: {
  issuer?: TestKey;
  serial: string;
  notBefore?: string;
  notAfter?: string;
  holderExtensions?: Uint8Array[];
  cardKey?: TestKey;
  tries?: number;
}): Promise<TestCard> {
  const key = o.cardKey ?? (await makeKey(2048));
  const issuer = o.issuer ?? issuerKeys.G3;
  const tbs = (serial: string, leading?: Uint8Array[]) =>
    buildTbs({ spki: key.spki, serial: hex(serial), notBefore: o.notBefore, notAfter: o.notAfter, subject: name("測試用戶"), leadingExtensions: leading, holderExtensions: o.holderExtensions });
  const signing = await certificate(tbs(o.serial), issuer);
  const encryption = await certificate(tbs("7" + o.serial.slice(1), [AUTHORITY_KEY_ID, SUBJECT_KEY_ID, KEY_USAGE_ENCRYPTION]), issuer);
  return {
    serial: BigInt("0x" + o.serial),
    spec: () => ({ certificates: [encryption, signing], signingCertificate: signing, signingKey: key.privateKey, pin: PIN, tries: o.tries ?? 3 }),
  };
}

const main = await makeCard({ serial: "1234567890abcdef1234567890abcdef" });
const revoked = await makeCard({ serial: "5555567890abcdef1234567890abcdef" });
const g2card = await makeCard({ serial: "6666567890abcdef1234567890abcdef", issuer: issuerKeys.G2 });
const expired = await makeCard({ serial: "2345567890abcdef1234567890abcdef", notAfter: "251231155959Z" });
// Valid from 16:00 UTC on a day 40 days from now: 00:00 of the next day in Taiwan.
const notYetUtc = new Date(testNow() + 40 * 86_400_000);
const notYet = await makeCard({ serial: "3456567890abcdef1234567890abcdef", notBefore: yymmdd(notYetUtc) + "160000Z" });
const notYetTaiwan = new Date(Date.parse(notYetUtc.toISOString().slice(0, 10)) + 86_400_000).toISOString().slice(0, 10);
const foreign = await makeCard({ serial: "4567567890abcdef1234567890abcdef", holderExtensions: [CERT_POLICIES, subjectDirectoryAttributes({ subjectKind: 0x09 })] });
const bigKey = await makeCard({ serial: "5678567890abcdef1234567890abcdef", cardKey: await makeKey(4096) });
const unknownIssuer = await makeCard({ serial: "6789567890abcdef1234567890abcdef", issuer: await makeKey(2048) });
const lockable = await makeCard({ serial: "7890567890abcdef1234567890abcdef", tries: 1 });
const fresh = await makeCard({ serial: "0890567890abcdef1234567890abcdef" });

const now = testNow();
const G3_SERIALS = [...randomSerials(20_000, 3n), revoked.serial];
/** The G3 CRL of day `n`: dated its first second in Taiwan, numbered 300 + n. */
const g3CrlOf = (n: number) => makeCrl({ issuer: issuerKeys.G3, serials: G3_SERIALS, crlNumber: BigInt(300 + n), thisUpdate: new Date(Date.parse(`${dayOf(n)}T00:00:00+08:00`)) });
const crls = {
  G3: await g3CrlOf(0),
  // G2: 5 days old (Taiwan dates), more than the 3 days the server allows.
  G2: await makeCrl({ issuer: issuerKeys.G2, serials: randomSerials(2_000, 5n), crlNumber: 200n, thisUpdate: new Date(now - 5 * 86_400_000) }),
};
/** The highest G3 CRL number published so far: what the browser remembers once it used it. */
let g3Number = 300;

// 2. The Worker and the page ------------------------------------------------------

// The first half alone has a proof log to re-verify.
const verifyBin = join(out, "iamreal-verify");
if (HALF === "1") console.log("building iamreal-verify (tag iamrealtest: it takes the test's issuer keys)");
if (HALF === "1") execFileSync("go", ["build", "-tags", "iamrealtest", "-o", verifyBin, "./cmd/iamreal-verify"], { cwd: repo, stdio: "inherit" });
const crsDir = join(out, "crs");
mkdirSync(crsDir);
// bb verify reads only the first G1 point, (1, 2) (spec/proof-verification.md, "The CRS").
const point = new Uint8Array(64);
point[31] = 1;
point[63] = 2;
writeFileSync(join(crsDir, "bn254_g1.dat"), point);

// 3. The component, before the page: its address goes into the page's build.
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
    __IAMREAL_TEST_IDLE_MS__: JSON.stringify(IDLE_MS),
  },
  build: { outDir: dist, emptyOutDir: true },
});

console.log("starting the Worker (test build) with that page");
const site = await startWorkerSite({ proofFiles: dist, issuers });
const { worker } = site;
/**
 * The list of faces the screens of faces show (docs/api/card-proof.md,
 * faces): two categories, three faces, a row of two; no default face, so a
 * card that chose none is the one the Worker draws itself.
 */
const FACES = [
  { code: "glass-white", name: "海棠花玻璃・白", credit: "島民證明提供", creditUrl: "", ink: "dark", shade: false, categories: ["glass"], light: true },
  { code: "glass-night", name: "海棠花玻璃・夜晚", credit: "島民證明提供", creditUrl: "", ink: "light", shade: true, categories: ["glass"], light: false },
  { code: "black-bear", name: "台灣黑熊", credit: "島民證明提供", creditUrl: "https://example.com/bear", ink: "light", shade: true, categories: ["animals"], light: false },
] as const;
const CATEGORIES = [
  ["glass", "海棠花玻璃"],
  ["animals", "台灣的動物"],
] as const;
const ROW = ["black-bear", "glass-white"];
{
  for (const [i, [code, name]] of CATEGORIES.entries()) if ((await worker.faces.setCategory(code, name, i + 1, [])) !== "done") throw new Error(`category ${code}`);
  const [dark, light] = [await darkPicture(), await lightPicture()];
  for (const f of FACES) {
    const { categories, light: isLight, ...fields } = f;
    const listing = await worker.faces.list({ ...fields, licence: "repository", political: false, designer: "official", series: null }, categories, isLight ? light : dark);
    if (!listing.listed) throw new Error(`listing ${f.code}: ${JSON.stringify(listing)}`);
  }
  if ((await worker.faces.setRow(ROW)) !== "done") throw new Error("the row");
}
const faceNamed = (code: string) => FACES.find((f) => f.code === code)!;
/** Has the Worker's schedule run once: its mirror fetches what the fake MOICA serves now. */
async function mirror(): Promise<void> {
  worker.moica.serve("G2", crls.G2);
  worker.moica.serve("G3", crls.G3);
  const round = await worker.runSchedule();
  if (round.outcome !== "ok") throw new Error(`the Worker's schedule: ${round.outcome}\n${worker.logLines().join("\n")}`);
}
await site.setClockAhead(AHEAD);
await mirror();
{
  const index = new TextDecoder().decode((await worker.files("crl/index.jsonl"))[0]?.bytes ?? new Uint8Array());
  if (index.split("\n").filter(Boolean).length < 2) throw new Error(`the Worker's mirror did not fetch the two CRLs:\n${index}\n${worker.logLines().join("\n")}`);
}
const PAGE_ORIGIN = site.origin;
// The card proof page is at /proof, its files under /proof/ (vite.config.ts `base`, worker/README.md).
const PAGE = `${PAGE_ORIGIN}/proof`;

// 4. The screens -------------------------------------------------------------

// No host name resolves but the test's own: a tab the page opens on another site (the preview) connects nowhere.
const browser = await Browser.launch({ dir: out, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"] });
const page = await browser.newPage();
await page.send("Page.enable");
const C = COPY;
const threadsUrl = presentationOf(THREADS)!.profileUrl!;

// The windows the page opens (the component's). Each has a name of its own
// (src/card/hipki.ts), so none is reused by name: the last one must be
// closed before the next one opens. A script the test adds to every load of
// the page wraps window.open and reports, through a DevTools binding, each
// window's name and how many earlier windows were still open at that moment.
// Every call is recorded too, with its arguments: the preview's (noopener)
// gives the page no window, so it is not counted among the component's.
const windows = { opened: 0, names: new Set<string>(), badNames: [] as string[], openedWhileAnother: 0 };
const windowCalls: { url: string; name: string; features: string; opened: boolean }[] = [];
await page.send("Runtime.enable");
await page.send("Runtime.addBinding", { name: "__iamrealWindowOpened" });
await page.send("Page.addScriptToEvaluateOnNewDocument", {
  source: `(() => {
    const open = window.open.bind(window);
    const opened = [];
    window.open = function (url, name, features) {
      const othersOpen = opened.filter((w) => !w.closed).length;
      const w = open(url, name, features);
      // The tab 分享到 Threads opens is the cardholder's to close: not one of the component's windows.
      if (w && url !== "about:blank") opened.push(w);
      window.__iamrealWindowOpened(JSON.stringify({ url: String(url), name: String(name), features: String(features), opened: !!w, othersOpen }));
      return w;
    };
  })()`,
});
browser.on((m, p, s) => {
  if (m !== "Runtime.bindingCalled" || s !== page.sessionId || p.name !== "__iamrealWindowOpened") return;
  const r = JSON.parse(p.payload) as { url: string; name: string; features: string; opened: boolean; othersOpen: number };
  windowCalls.push({ url: r.url, name: r.name, features: r.features, opened: r.opened });
  if (!r.opened || r.url === "about:blank") return;
  windows.opened++;
  if (windows.names.has(r.name) || !/^iamreal-[0-9a-f]{32}$/.test(r.name)) windows.badNames.push(r.name);
  windows.names.add(r.name);
  if (r.othersOpen > 0) {
    windows.openedWhileAnother++;
    console.log(`   (a window opened while ${r.othersOpen} other(s) still open)`);
  }
});
// Tabs this page opened that cannot reach it (noopener): the preview's. The
// component's windows can (they post their reply to this page).
const previews: { targetId: string; canAccessOpener?: boolean }[] = [];
const PROFILE_ORIGIN = new URL(threadsUrl("x")).origin;
browser.on((m, p) => {
  if (m === "Target.targetCreated" && p.targetInfo.type === "page" && p.targetInfo.openerId === page.targetId && p.targetInfo.canAccessOpener === false) {
    previews.push({ targetId: p.targetInfo.targetId, canAccessOpener: p.targetInfo.canAccessOpener });
  }
});
/** The pages the tabs 分享到 Threads opened went to, once the server had the face on the screen: the address, and the Referer sent with it. */
const sharedTo: { url: string; referer: string; sessionId: string }[] = [];
browser.on((m, p, s) => {
  if (m === "Network.requestWillBeSent" && s && p.request.url.startsWith("https://www.threads.com/intent/")) sharedTo.push({ url: p.request.url, referer: p.request.headers.Referer ?? p.request.headers.referer ?? "", sessionId: s });
});
// The page's clock: Date.now, which the engine reads (src/index.ts), runs
// `AHEAD` and `day` days ahead, in every load of the page, set before its scripts run.
// The setter changes it in a page already loaded (the card proofs on one
// page load); it is not enumerable, so the checks of what the page keeps
// (foundOnPage) see the page's own globals only.
const clockSource = (n: number) => `(() => {
  const now = Date.now.bind(Date);
  let days = ${n};
  Object.defineProperty(window, "__iamrealClockDays", { set: (d) => { days = d; } });
  Date.now = () => now() + ${AHEAD} + days * 86400000;
})()`;
let clockScript = (await page.send("Page.addScriptToEvaluateOnNewDocument", { source: clockSource(0) })).identifier as string;
/**
 * Moves the Worker's and the page's clocks to `n` days ahead, and has the
 * fake MOICA publish that day's CRL, which the Worker's mirror fetches.
 */
async function setDay(n: number): Promise<void> {
  if (!inThisHalf()) return;
  await nextPagesOn(n);
  await page.eval(`window.__iamrealClockDays = ${n}`).catch(() => undefined);
}
/** setDay() but for the page on the screen, whose clock goes on as it is. */
async function nextPagesOn(n: number): Promise<void> {
  day = n;
  await site.setClockAhead(AHEAD + n * 86_400_000);
  crls.G3 = await g3CrlOf(n);
  g3Number = 300 + n;
  await mirror();
  await page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: clockScript });
  clockScript = (await page.send("Page.addScriptToEvaluateOnNewDocument", { source: clockSource(n) })).identifier as string;
  console.log(`\n== day ${n}: ${today()}`);
}
// "複製連結" writes to the clipboard; the test reads it back.
await browser.send("Browser.grantPermissions", { origin: PAGE_ORIGIN, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
const results: Record<string, unknown> = {};

const step = (name: string) => `document.querySelector('[data-step="${name}"]')`;
/**
 * A stop's text without 回報問題 on its last line (card-proof.md: under every stop that is an error, whose own
 * checks are `checkReport`'s), so that the checks of the sentences read the sentences.
 */
const withoutReport = (text: string): string => (text.endsWith(`\n${C.stops.report}`) ? text.slice(0, -(C.stops.report.length + 1)) : text);
const messageText = async () => withoutReport(await page.text("[data-message]"));
/**
 * The screens whose header is one link to the home page, as on the visitor pages: the choice of a way and step 1,
 * where leaving loses nothing. On the steps after it the header is not a link (card-proof.md, on every step).
 */
const HOME_IN_HEADER = new Set(["choose", "before"]);
/** The steps of the web (card-proof.md, at the top): your island proof 6, hang it 7. With no account new or changed there are 6, with everything withdrawn 5. */
const STEPS = 7;
async function checkHeader(name: string, what: string, p: Page = page): Promise<void> {
  const links = await p.eval<{ href: string | null; target: string; mark: boolean; name: string; site: string }[]>(`[...document.querySelectorAll("header a")].map((a) => ({
    href: a.getAttribute("href"), target: a.target, mark: !!a.querySelector("svg"),
    name: a.querySelector("b")?.textContent ?? "", site: a.querySelector("[data-site]")?.textContent ?? "",
  }))`);
  const home = [{ href: "/", target: "", mark: true, name: C.common.service_name, site: C.common.site_name }];
  if (HOME_IN_HEADER.has(name)) check(JSON.stringify(links) === JSON.stringify(home), `${what}: the mark, "${C.common.service_name}" and the site are one link to the home page, in this tab ${JSON.stringify(links)}`);
  else check(links.length === 0, `${what}: the header links nowhere (after step 1) ${JSON.stringify(links)}`);
}
/** Waits for a step's screen, then checks its header (checkHeader). */
async function waitStep(name: string, what: string, ms = 30_000): Promise<void> {
  await page.waitFor(step(name), what, ms);
  await checkHeader(name, what);
}
const whereText = () => page.text("[data-where]");
/** The href of each link on the screen, under the header (checkHeader). */
const linksOnScreen = () => page.eval<string[]>(`[...document.querySelectorAll('#app .col a')].map((a) => a.getAttribute("href"))`);
/** A screen that links to no other page: the default of steps 1 to 5 (docs/design/principles.md, principle 1). */
async function noLinkOut(label: string): Promise<void> {
  const links = await linksOnScreen();
  check(links.length === 0, `${label}: no link to another page ${JSON.stringify(links)}`);
}
const stepLine = (n: number, steps = STEPS) => fill(C.common.step, { step: n, steps });

/** Step 1's two links, in the question on how to get a card: a map's search, MOICA's page on applying; each in a new tab, nothing else (card-proof.md, step 1). */
const STEP1_LINKS = [
  [C.before.find_office, "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("戶政事務所")],
  [C.before.how_to_get_moica, "https://moica.nat.gov.tw/rac.html"],
];
async function step1Links(label: string, p: Page = page): Promise<void> {
  const links = await p.eval<[string, string, string][]>(`[...document.querySelectorAll('#app .col a')].map((a) => [a.textContent, a.getAttribute("href"), a.target + " " + a.rel + " " + !!a.closest('.asks details')])`);
  const want = STEP1_LINKS.map(([text, href]) => [text, href, "_blank noopener noreferrer true"]);
  check(JSON.stringify(links) === JSON.stringify(want), `${label}: the two links of how to get a card, in its question, in new tabs ${JSON.stringify(links)}`);
}

/** A new page load: step 1. */
async function open(): Promise<void> {
  await page.goto(PAGE);
  await waitStep("before", "step 1");
}

const componentCount = (func?: string) => component.requests.filter((r) => func === undefined || r.func === func).length;
const popupCount = () => new Set(browser.requests.filter((r) => r.url.startsWith(COMPONENT + "/popupForm")).map((r) => r.sessionId)).size;
const cardStateCount = () => browser.requests.filter((r) => r.url.endsWith("/api/v1/card-state")).length;
const challengeCount = () => browser.requests.filter((r) => r.url.endsWith("/api/v1/challenges")).length;
/** How many records the proof log has: the Worker has no route that says it between publications, so the test build's door is asked. */
const recordCount = async (): Promise<number> => (await worker.proofLog.stored()).proofLog.count;
/** Whether the Worker answered a request with that error code and that request ID (worker-site.ts). */
const refused = (error: string, requestId?: string): boolean => site.refusals.some((r) => r.error === error && (requestId === undefined || r.requestId === requestId));

/** Buttons on the screen: text and whether they can be pressed. */
const buttons = () => page.eval<{ text: string; disabled: boolean }[]>(`[...document.querySelectorAll('main button')].map((b) => ({ text: b.textContent, disabled: b.disabled }))`);
const buttonTexts = async () => (await buttons()).map((b) => b.text);

/**
 * Clicks the button from a script, with no user activation: the browser's
 * popup blocker blocks the component's window, as it does when a site is not
 * allowed to open windows. Waits first until the activation of the last real
 * click has expired.
 */
async function blockedClick(text: string, label: string, o: { pinCleared?: boolean } = {}): Promise<void> {
  await page.waitFor(`!navigator.userActivation.isActive || null`, "the last click's activation to expire", 15_000);
  const requests = componentCount();
  const popups = popupCount();
  const signs = componentCount("MakeSignature");
  await page.eval(`[...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
  const m = await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText || null`, `${label}: the message`, 10_000).catch(() => "");
  check(m === C.common.popup_blocked, `${label}: a blocked window says "${m}"`);
  await sleep(500);
  check(componentCount() === requests && popupCount() === popups && componentCount("MakeSignature") === signs, `${label}: nothing reached the component`);
  // On step 3 the PIN field is emptied by the click, as always: the button waits for the PIN again.
  check((await buttons()).some((b) => b.text === text && b.disabled === !!o.pinCleared), `${label}: the same button ${o.pinCleared ? "is there, waiting for the PIN" : "can be pressed again"}`);
}

interface Item {
  item: string;
  state: string;
  st: string;
  why: string;
  label: string;
}
const items = (list: "read" | "progress") =>
  page.eval<Item[]>(
    `[...document.querySelectorAll('[data-list="${list}"] [data-item]')].map((li) => ({ item: li.dataset.item, state: li.dataset.state, st: li.querySelector(".st").innerText, label: li.querySelector(".label").innerText, why: li.querySelector("[data-why]")?.innerText ?? "" }))`,
  );
const READ_KEYS = ["component", "reader", "certificate", "check", "server", "crl"];
/** Step 2's list is on the screen: not before 讀取卡片 is pressed; after, through a stop and another try (#738). */
const readListShown = () => page.eval<boolean>(`(() => { const l = document.querySelector('[data-list="read"]'); return !!l && l.checkVisibility(); })()`);

/** Records each state of step 2's list as it changes, in the page. */
async function watchList(): Promise<void> {
  await page.eval(`(() => {
    window.__lists = [];
    if (window.__listObserver) window.__listObserver.disconnect();
    window.__listObserver = new MutationObserver(() => {
      const l = document.querySelector('[data-list="read"]');
      if (!l) return;
      const s = [...l.querySelectorAll('[data-item]')].map((li) => li.dataset.state || "-").join(",");
      if (window.__lists.at(-1) !== s) window.__lists.push(s);
    });
    window.__listObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state"] });
  })()`);
}

/**
 * Step 2: presses 讀取卡片 (or 再讀一次卡片), and resolves when every item is
 * done (下一步 appears), or with the reason under the item where it stopped,
 * or the message of a blocked window.
 */
async function readCard(label = C.read.read_card): Promise<{ done: boolean; item: string; why: string; message: string }> {
  await watchList();
  await page.clickButton(label);
  const r = await page.waitFor<{ done: boolean; item: string; why: string; message: string }>(
    `(() => {
      const m = document.querySelector('[data-message]')?.innerText;
      if (m) return { done: false, item: "", why: "", message: m };
      const halt = document.querySelector('[data-list="read"] [data-state="halt"]');
      if (halt) return { done: false, item: halt.dataset.item, why: halt.querySelector('[data-why]')?.innerText ?? "", message: "" };
      const next = [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.common.next)});
      if (next && !next.disabled && document.querySelector('[data-step="read"]')) return { done: true, item: "", why: "", message: "" };
      return null;
    })()`,
    "step 2's list to end",
    30_000,
  );
  return { ...r, why: withoutReport(r.why), message: withoutReport(r.message) };
}

/** The states step 2's list went through, each "state,state,…" ("-" for none). */
const listsSeen = () => page.eval<string[]>(`window.__lists ?? []`);

/** Every state the list showed: done items on top, then at most one in progress, then nothing. */
function listInOrder(seen: string[]): boolean {
  return seen.every((s) => {
    const st = s.split(",");
    let i = 0;
    while (i < st.length && st[i] === "done") i++;
    if (i < st.length && st[i] === "now") i++;
    while (i < st.length && st[i] === "-") i++;
    return i === st.length;
  });
}

async function confirmPin(pin: string): Promise<void> {
  await page.type("#pin", pin);
  await page.clickButton(C.pin.confirm_card);
}

/** Which of `values` the page keeps anywhere: a field, the HTML, the URL, storage, a global. */
async function foundOnPage(values: string[]): Promise<string[]> {
  return page.eval<string[]>(`(() => {
    const values = ${JSON.stringify(values)};
    const fields = [...document.querySelectorAll('input')].map((f) => f.value).join("\\n");
    let kept = [document.documentElement.outerHTML, document.body.innerText, location.href, fields];
    for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) kept.push(s.key(i) + s.getItem(s.key(i)));
    for (const k of Object.keys(window)) { try { kept.push(String(window[k])); } catch {} }
    return values.filter((v) => kept.some((t) => t.includes(v)));
  })()`);
}

/** Nothing of the PIN anywhere the page keeps things. */
async function pinGone(): Promise<boolean> {
  return (await page.eval<boolean>(`(() => { const f = document.querySelector('#pin'); return !f || f.value === ""; })()`)) && (await foundOnPage([PIN])).length === 0;
}

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

/**
 * After a card proof was left (cancel, the wait ran out, back to the
 * beginning, step 3's back): its PIN, the name, the certificates and the
 * card's signatures are nowhere on the page.
 */
async function lastCardProofGone(label: string, card: TestCard): Promise<void> {
  const spec = card.spec();
  const values: Record<string, string> = { PIN: PIN, name: "測試用戶" };
  for (const [i, c] of spec.certificates.entries()) values[`certificate ${i}`] = b64(c);
  for (const [i, s] of component.signatures.slice(-2).entries()) values[`signature ${i}`] = s;
  const found = await foundOnPage(Object.values(values));
  const names = Object.entries(values).filter(([, v]) => found.includes(v)).map(([k]) => k);
  check(names.length === 0 && (await pinGone()), `${label}: the PIN, the name, the certificates and the signatures are nowhere on the page${names.length ? ` (found: ${names.join(", ")})` : ""}`);
}

/** One row of step 4 as the screen shows it. */
interface RowSeen {
  platform: string;
  name: string;
  /** The field's value; null for a row without a field. */
  value: string | null;
  fixed: boolean;
  /** The account shown in a row without a field. */
  account: string;
  lines: string[];
  preview: boolean;
  why: string;
}

interface AccountsSeen {
  state: string;
  /** Which screen of step 4: fill (rows to fill), declared (what the card declares, and the actions), edit (修改帳號清單), switch (改成別的帳號). */
  mode: string;
  /** With the card declaring accounts: [the platform's name, or "" with one platform; the account]. */
  current: [string, string][];
  /** The line of the last card proof, under what the card declares; "" if none. */
  last: string;
  /** The h1 of step 4. */
  title: string;
  lead: string[];
  rows: RowSeen[];
  buttons: string[];
  main: string;
  /** The href of each link on the screen. */
  links: string[];
}

const rowsOnScreen = () =>
  page.eval<RowSeen[]>(`[...document.querySelectorAll('[data-row]')].map((r) => ({
    platform: r.dataset.row,
    name: r.querySelector('.plat-name').innerText,
    value: r.querySelector('input')?.value ?? null,
    fixed: r.hasAttribute('data-fixed'),
    account: r.querySelector('[data-row-account]')?.innerText ?? "",
    lines: [...r.querySelectorAll('[data-row-line]')].map((e) => e.innerText),
    preview: !!r.querySelector('button.pv'),
    why: r.querySelector('[data-row-message]')?.innerText ?? "",
  }))`);

async function waitAccounts(): Promise<AccountsSeen> {
  await waitStep("accounts", "step 4");
  return {
    state: await page.eval<string>(`document.querySelector('[data-step="accounts"]').dataset.state`),
    mode: await page.eval<string>(`document.querySelector('[data-step="accounts"]').dataset.mode`),
    current: await page.eval<[string, string][]>(`[...document.querySelectorAll('[data-current-row]')].map((r) => [r.querySelector('.plat-name')?.innerText ?? "", r.querySelector('[data-current-account]').innerText])`),
    last: await page.text("[data-last]"),
    title: await page.text(`[data-step="accounts"] h1`),
    lead: await page.eval<string[]>(`[...document.querySelectorAll('[data-status], [data-fact]')].map((e) => e.innerText)`),
    rows: await rowsOnScreen(),
    buttons: await buttonTexts(),
    main: await page.text(),
    links: await linksOnScreen(),
  };
}

/** One row of step 5: the platform's name and ID, the account, what happens. */
interface ConfirmRowSeen {
  platform: string;
  name: string;
  id: string;
  account: string;
  kinds: string[];
}

interface ConfirmSeen {
  intro: string;
  rows: ConfirmRowSeen[];
  buttons: string[];
  main: string;
  listedTogether: boolean;
  /** The points under the list. */
  points: string[];
  /** The words in bold ink in the points. */
  heed: string[];
  /** Everything bold in the points. */
  bold: string[];
  withdrawStays: boolean;
  /** One platform, in the frame: the sentence, the account, and each fact's name and value; "" or none when not there. */
  said: string;
  account: string;
  facts: string[][];
  title: string;
  /** The line above the buttons, to the privacy statement. */
  agree: string;
  /** The parts of the screen in the document's order, by the attribute each has. */
  order: string[];
  /** Each link of the screen: its words, address, target and rel. */
  links: string[];
  where: string;
}

async function waitConfirm(): Promise<ConfirmSeen> {
  await waitStep("confirm", "step 5");
  return {
    intro: await page.text("[data-intro]"),
    rows: await page.eval<ConfirmRowSeen[]>(`[...document.querySelectorAll('dt[data-confirm-row]')].map((dt) => {
      const dd = document.querySelector('dd[data-confirm-row="' + dt.dataset.confirmRow + '"]');
      return {
        platform: dt.dataset.confirmRow,
        name: dt.firstChild.textContent.trim(),
        id: dt.querySelector('[data-platform-id]').innerText,
        account: dd.querySelector('[data-account]').innerText,
        kinds: [...dd.querySelectorAll('[data-kind]')].map((e) => e.innerText),
      };
    })`),
    buttons: await buttonTexts(),
    main: await page.text(),
    listedTogether: await page.eval<boolean>(`!!document.querySelector('[data-step="confirm"] [data-listed-together]')`),
    points: await page.eval<string[]>(`[...document.querySelectorAll('[data-points] li')].map((e) => e.innerText)`),
    heed: await page.eval<string[]>(`[...document.querySelectorAll('[data-points] strong.heed')].map((e) => e.innerText)`),
    bold: await page.eval<string[]>(`[...document.querySelectorAll('[data-points] *')].filter((e) => Number(getComputedStyle(e).fontWeight) > 500).map((e) => e.innerText)`),
    withdrawStays: await page.eval<boolean>(`!!document.querySelector('[data-withdraw-stays]')`),
    said: await page.eval<string>(`document.querySelector('[data-step="confirm"] [data-sentence]')?.innerText ?? ""`),
    account: await page.eval<string>(`document.querySelector('[data-step="confirm"] [data-framed-account]')?.innerText ?? ""`),
    facts: await page.eval<string[][]>(`[...document.querySelectorAll('[data-step="confirm"] [data-framed-facts] > div')].map((e) => [...e.children].map((x) => x.innerText))`),
    title: await page.text('[data-step="confirm"] h1'),
    agree: await page.text("[data-agree]"),
    order: await page.eval<string[]>(`[...document.querySelectorAll('[data-step="confirm"] :is(h1, [data-intro], [data-record], [data-points], [data-agree], .actions)')].map((e) => ["data-intro", "data-record", "data-points", "data-agree"].find((a) => e.hasAttribute(a)) ?? (e.tagName === "H1" ? "h1" : "buttons"))`),
    links: await page.eval<string[]>(`[...document.querySelectorAll('#app .col a')].map((a) => [a.textContent, a.getAttribute("href"), a.target, a.rel].join(" "))`),
    where: await whereText(),
  };
}

/** 修改帳號清單 (the card declares accounts, more than one platform): the rows, each changed on its own. */
async function openEdit(): Promise<AccountsSeen> {
  await page.clickButton(C.accounts.edit_list);
  await page.waitFor(`document.querySelector('[data-step="accounts"][data-mode="edit"]')`, "修改帳號清單", 10_000);
  return waitAccounts();
}

/**
 * Types the rows of step 4 (`entries`: platform → what to type, "" to empty
 * it) and presses 下一步. With the card declaring accounts, 修改帳號清單 first.
 */
async function typeRows(entries: Record<string, string>): Promise<void> {
  if (!(await page.eval<boolean>(`!!document.querySelector('[data-account-field]')`))) await openEdit();
  for (const [platform, typed] of Object.entries(entries)) {
    await page.eval(`document.querySelector('#account-${platform}').value = ""`);
    if (typed !== "") await page.type(`#account-${platform}`, typed);
  }
  await page.clickButton(C.common.next);
}

/** The page is past the submission. */
const AFTER_SUBMISSION = `(document.querySelector('[data-step="your-card"], [data-step="withdrawn"]') || (location.pathname.startsWith("/p/") && document.readyState !== "loading"))`;
/** Where the submission led (your island proof; the card's page, or the screen of a difference, when everything was withdrawn), or where step 5 stopped: the reason under its item, or the message of step 5. */
async function waitDoneOrMessage(): Promise<{ done: boolean; main: string; message: string; item: string }> {
  const r = await page.waitFor<string>(
    `${AFTER_SUBMISSION} ? "done" : (document.querySelector('[data-why]')?.innerText || document.querySelector('[data-message]')?.innerText ? "message" : null)`,
    "done or a message",
    120_000,
  );
  const halted = await page.eval<string>(`document.querySelector('[data-list="progress"] [data-state="halt"]')?.dataset.item ?? ""`);
  const message = withoutReport(await page.text("[data-why]")) || (await messageText());
  return { done: r === "done", main: await page.text(), message, item: halted };
}

const screens = join(out, "screens");
mkdirSync(screens);
/** The whole page, as tall as it is. */
async function screenshot(name: string, p: Page = page): Promise<void> {
  // No scroll bar: the page as wide as the window (design/screens/: 1280px on a desktop). The mouse off every button.
  await p.send("Emulation.setScrollbarsHidden", { hidden: true });
  await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
  const m = await p.send("Page.getLayoutMetrics");
  const h = Math.ceil(m.cssContentSize?.height ?? m.contentSize.height);
  const w = Math.ceil(m.cssLayoutViewport?.clientWidth ?? 1100);
  const { data } = await p.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
  writeFileSync(join(screens, `${name}.png`), Buffer.from(data, "base64"));
}

/**
 * Step 5 as it is, and at a phone's width: there the line of the privacy statement is above the main button, and the
 * button at most one screen down.
 */
async function screenshotConfirm(name: string): Promise<void> {
  await screenshot(name);
  const height = 844;
  await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height, deviceScaleFactor: 1, mobile: true });
  try {
    const at = await page.eval<{ line: number; top: number; bottom: number }>(`(() => {
      const line = document.querySelector("[data-agree]").getBoundingClientRect();
      const main = [...document.querySelectorAll('[data-step="confirm"] .actions button')].pop().getBoundingClientRect();
      return { line: line.bottom + scrollY, top: main.top + scrollY, bottom: main.bottom + scrollY };
    })()`);
    check(at.line <= at.top && at.bottom <= 2 * height, `${name}, on a phone: the line of the privacy statement, then the main button, at most one screen down ${JSON.stringify(at)}`);
    await screenshot(`${name}-phone`);
  } finally {
    await page.send("Emulation.clearDeviceMetricsOverride");
  }
}

/** Answers a same-origin request of the page with other bytes, or fails it. */
async function intercept(pattern: string, act: (p: any) => Promise<unknown>, stage: "Request" | "Response" = "Request"): Promise<() => Promise<void>> {
  await page.send("Fetch.enable", { patterns: [{ urlPattern: pattern, requestStage: stage }] });
  const off = browser.on((m, p, s) => {
    if (m === "Fetch.requestPaused" && s === page.sessionId) act(p).catch((e) => console.log(`   (intercepting ${p.request?.url}: ${e.message})`));
  });
  return async () => {
    off();
    await page.send("Fetch.disable");
  };
}

/**
 * Changes the server's JSON answers on `pattern` on their way to the page
 * (a server that reports something else than its proof log holds, or an answer
 * the page cannot read). `seen` gets each answer as the server sent it.
 */
async function rewrite(pattern: string, f: (body: any) => any, seen: unknown[] = []): Promise<() => Promise<void>> {
  return intercept(
    pattern,
    async (p) => {
      const r = await page.send("Fetch.getResponseBody", { requestId: p.requestId });
      const body = JSON.parse(r.base64Encoded ? Buffer.from(r.body, "base64").toString() : r.body);
      seen.push(JSON.parse(JSON.stringify(body)));
      const changed = f(body) ?? body;
      await page.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: p.responseStatusCode, responseHeaders: p.responseHeaders, body: Buffer.from(JSON.stringify(changed)).toString("base64") });
    },
    "Response",
  );
}

const tryStep = async (label: string, f: () => Promise<void>) => {
  if (!inThisHalf()) return;
  console.log(`\n== ${label}`);
  try {
    await f();
  } catch (e) {
    check(false, `${label}: ${e instanceof Error ? e.stack : String(e)}`);
    // What the screen showed and what the Worker last refused, to tell a stop of the page from a slow computer.
    const screen = await page.text().catch(() => "(the page does not answer)");
    console.log(`   (the screen: ${JSON.stringify(screen.slice(0, 600))}; the Worker's last refusals: ${JSON.stringify(site.refusals.slice(-3))})`);
  }
};

/** The short ID of the card's page each card proof done went to. */
const shown: string[] = [];
/** How many card proofs done were checked to the end. */
let doneScreens = 0;

/** From step 1 (after a page load, 取消, 回到開頭 or the wait running out) to step 2. */
async function toRead(o: { screenshots?: string } = {}): Promise<void> {
  await waitStep("before", "step 1");
  const s1 = await page.text();
  for (const s of [C.before.title, C.before.duration, C.before.prepare_card, C.before.citizens_only, C.before.one_proof, C.before.listed_together, C.before.why_physical, C.before.how_to_get]) check(s1.includes(s), `step 1 says "${s}"`);
  check(s1.indexOf(C.before.duration) < s1.indexOf(C.before.prepare_card), "step 1: how long it takes, first");
  await step1Links("step 1");
  // The test build knows two platforms (test-example and threads): step 1 does not speak of one.
  check((await page.text("[data-one-proof]")) === C.before.one_proof, `step 1: the test build knows more than one platform: "${await page.text("[data-one-proof]")}"`);
  check(!(await page.eval<boolean>(`!!document.querySelector('[data-step="before"] details [data-listed-together]')`)), "step 1: that the accounts are listed together is not in a question to open");
  check((await whereText()).includes(stepLine(1)), `step 1: "${await whereText()}"`);
  check((await page.text("header b")) === C.common.service_name && (await page.text("header [data-site]")) === C.common.site_name, `the header: the mark, "${C.common.service_name}" and the site, as the visitor pages write them`);
  check(!s1.includes(C.choose.title) && !s1.includes(C.choose.use_reader), "step 1: no choice of a way on a site with no app domain");
  check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.common.next]), `step 1: no 上一步 (the first screen on a site with no app domain), only 下一步 ${JSON.stringify(await buttonTexts())}`);
  check(!(await page.eval<boolean>(`!!document.querySelector('#pin') || !!document.querySelector('[data-account-field]')`)), "step 1: no PIN field, no account field");
  if (o.screenshots) {
    await page.eval(`document.querySelectorAll('details').forEach((d) => (d.open = true))`);
    await screenshot(`${o.screenshots}-1-before`);
    await page.eval(`document.querySelectorAll('details').forEach((d) => (d.open = false))`);
  }
  await page.clickButton(C.common.next);
  await waitStep("read", "step 2");
  check((await whereText()).includes(stepLine(2)), "step 2: 第 2 步，共 7 步");
  const list = await items("read");
  check(JSON.stringify(list.map((i) => i.item)) === JSON.stringify(READ_KEYS) && list.every((i) => i.state === "" && i.st === ""), `step 2: the six items, none started ${JSON.stringify(list.map((i) => i.state))}`);
  check(!(await readListShown()), "step 2: before 讀取卡片 is pressed, the list is not on the screen");
  check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.common.back, C.read.read_card]), `step 2: 上一步 and 讀取卡片 ${JSON.stringify(await buttonTexts())}`);
  check(
    await page.eval<boolean>(`[...document.querySelectorAll('main button')].every((b) => b.getBoundingClientRect().bottom <= innerHeight)`),
    "step 2: before 讀取卡片 is pressed, the buttons are seen without scrolling",
  );
  if (o.screenshots) await screenshot(`${o.screenshots}-2-read`);
}

/** The page's clock, until it is set again, as if it were `ms` after the midnight in Taiwan that ends the test's day `n` (before it: negative). */
async function pageAtMidnight(n: number, ms: number): Promise<void> {
  await page.eval(`window.__iamrealClockDays = ${(Date.parse(`${dayOf(n + 1)}T00:00:00+08:00`) + ms - testNow()) / 86_400_000}`);
}

/** Steps 1 to 3, up to step 4. `beforePin`: on step 3, before the PIN is typed. */
async function toAccounts(o: { wrongPinFirst?: boolean; blockClicks?: boolean; screenshots?: string; samePage?: boolean; beforePin?: () => Promise<void> } = {}): Promise<AccountsSeen> {
  // samePage: step 1 is on the screen already (after 取消, 回到開頭 or the wait); no new page load.
  if (!o.samePage) await open();
  await toRead(o);
  if (o.blockClicks) {
    await blockedClick(C.read.read_card, "blocked window, reading the card");
    check(!(await readListShown()), "blocked window, reading the card: nothing was read, so no list");
  }
  const signsBefore = componentCount("MakeSignature");
  const cardStates = cardStateCount();
  const r = await readCard();
  check(r.done, `the card was read; every item done ${r.item} ${r.why} ${r.message}`);
  const list = await items("read");
  check(await readListShown(), "step 2: once 讀取卡片 is pressed, the list is on the screen");
  check(list.every((i) => i.state === "done" && i.st === C.common.done), `step 2: every item 完成 ${JSON.stringify(list.map((i) => i.st))}`);
  const seen = await listsSeen();
  check(seen.length > 2 && listInOrder(seen), `step 2: top to bottom, one at a time ${JSON.stringify(seen)}`);
  check(componentCount("MakeSignature") === signsBefore && cardStateCount() === cardStates, "nothing was signed or asked before the PIN");
  check(!(await page.text()).includes("測試用戶"), "step 2 does not show the name");
  await noLinkOut("step 2, read");
  if (o.screenshots) await screenshot(`${o.screenshots}-2-read-done`);
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3");
  check((await whereText()).includes(stepLine(3)), "step 3: 第 3 步，共 7 步");
  const s3 = await page.text();
  check((await page.text("[data-card-read]")) === [C.pin.card_read, "測試用戶", C.pin.name_note].join("\n"), `step 3: the name, and that it stays here: ${JSON.stringify(await page.text("[data-card-read]"))}`);
  // The test build knows two platforms (test-example too): step 3 does not name one (pinView, ui.test.ts has the one platform).
  for (const s of [C.pin.purpose, C.app_sign.stays]) check(s3.includes(s), `step 3, next to the PIN field: "${s}"`);
  await noLinkOut("step 3");
  if (o.screenshots) await screenshot(`${o.screenshots}-3-pin`);
  if (o.wrongPinFirst) {
    await confirmPin("000000");
    // The card proof ends: back at step 2 with nothing read, which says what happened and what the component said is left (#951).
    await waitStep("read", "wrong PIN: back to step 2");
    const m = await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText`, "the wrong PIN's message");
    check(m === [C.read.pin_incorrect, C.read.pin_tries_2, C.read.pin_check].join("\n"), `wrong PIN: "${m}"`);
    check(await pinGone(), "wrong PIN: no PIN field, the PIN nowhere");
    check(!(await page.text()).includes("測試用戶"), "wrong PIN: the name is gone");
    check(!(await readListShown()), "wrong PIN: step 2 as before the card is read, no list");
    check((await buttons()).some((b) => b.text === C.read.read_card && !b.disabled), "wrong PIN: 讀取卡片 can be pressed");
    if (o.screenshots) await screenshot(`${o.screenshots}-2-read-pin-wrong`);
    await sleep(1500);
    check(componentCount("MakeSignature") === signsBefore + 1 && cardStateCount() === cardStates, "wrong PIN: sent once, not again by itself; the card's state not asked");
    // Another try reads the card and shows its name again before a PIN is typed.
    const again = await readCard();
    check(again.done, `wrong PIN: the card is read again ${again.item} ${again.why} ${again.message}`);
    await page.clickButton(C.common.next);
    await waitStep("pin", "wrong PIN: step 3 again");
    check((await page.text("[data-card-read]")).includes("測試用戶"), "wrong PIN: the name is shown again");
    check(await page.eval<boolean>(`document.querySelector('#pin')?.value === ""`), "wrong PIN: the PIN field is empty");
  }
  if (o.blockClicks) {
    // The PIN is typed without a click (a click would give the page a user activation).
    await page.eval(`document.querySelector('#pin').focus()`);
    await page.send("Input.insertText", { text: PIN });
    await blockedClick(C.pin.confirm_card, "blocked window, confirming the card", { pinCleared: true });
    check(await pinGone(), "blocked window: the PIN field is empty, the PIN nowhere");
    check(await page.eval<boolean>(`document.querySelector('#pin') !== null`), "blocked window: still step 3");
  }
  const signs = componentCount("MakeSignature");
  await watchWorking();
  await o.beforePin?.();
  await confirmPin(PIN);
  const st = await waitAccounts();
  check((await whereText()).includes(stepLine(4)), "step 4: 第 4 步，共 7 步");
  check(await pinGone(), "after the first signature, the PIN is nowhere on the page");
  check(!st.main.includes("測試用戶") && !(await page.eval<boolean>(`document.documentElement.outerHTML.includes("測試用戶")`)), "the name is gone after step 3");
  check(componentCount("MakeSignature") === signs + 1, "the first signature");
  const lastSign = component.requests.filter((x) => x.func === "MakeSignature").at(-1)!;
  check(lastSign.tbs === SCOPE && lastSign.pin === PIN, `the first signature: the test log's public scope string (${lastSign.tbs}), with the PIN`);
  check((await workingSeen()).includes(C.pin.signing), `step 3 said, after 確認卡片, "${C.pin.signing}"`);
  check(!st.main.includes(C.accounts.need_one), "step 4: no message before anything is pressed");
  if (o.screenshots) await screenshot(`${o.screenshots}-4-accounts`);
  return st;
}

/** The status line of step 3 ([data-working]) as it appears, recorded in the page. */
async function watchWorking(): Promise<void> {
  await page.eval(`(() => {
    if (!window.__workingObserver) {
      window.__workingObserver = new MutationObserver(() => {
        const t = document.querySelector('[data-working]')?.textContent;
        if (t && window.__working.at(-1) !== t) window.__working.push(t);
      });
      window.__workingObserver.observe(document.body, { subtree: true, childList: true, characterData: true });
    }
    window.__working = [];
  })()`);
}
const workingSeen = () => page.eval<string[]>(`window.__working ?? []`);

/** A row of step 4 as expected: the name, the account (a field's value, or a fixed row's text), the lines. */
type RowExpected = [name: string, account: string, lines: string[], o?: { fixed?: boolean; preview?: boolean }];

function checkRows(label: string, rows: RowSeen[], want: Record<string, RowExpected>): void {
  check(JSON.stringify(rows.map((r) => r.platform)) === JSON.stringify(Object.keys(want)), `${label}: one row per platform, in order ${JSON.stringify(rows.map((r) => r.platform))}`);
  for (const r of rows) {
    const w = want[r.platform];
    if (!w) continue;
    const [name, account, lines, o] = w;
    const got = o?.fixed ? r.account : r.value;
    check(
      r.name === name && got === account && JSON.stringify(r.lines) === JSON.stringify(lines) && r.fixed === !!o?.fixed && r.preview === (o?.preview ?? (!o?.fixed && r.platform === THREADS)),
      `${label}: the row ${r.platform}: ${JSON.stringify([r.name, got, r.lines, r.fixed, r.preview])}`,
    );
  }
}

/** Step 4 with rows to fill (more than one platform), by the card's state: the notes below the list. */
function checkAccountsNotes(label: string, st: AccountsSeen, kind: "never" | "nothing"): void {
  const has = (s: string) => st.main.includes(s);
  const a = C.accounts;
  check(st.state === kind && st.mode === "fill", `${label}: step 4 is "${st.state}", "${st.mode}"`);
  check(st.title === a.title, `${label}: step 4's title "${st.title}"`);
  check(has(a.preview_note) && has(a.switches_limited), `${label}: step 4, the preview, that switches are limited`);
  check(has(a.how_change) === (kind === "nothing") && has(a.one_per_platform) === (kind === "never"), `${label}: how to change the list`);
  check(!has("還有平台沒填"), `${label}: no nudge to fill every platform`);
  check(st.links.length === 0, `${label}: step 4 links to no other page ${JSON.stringify(st.links)}`);
  check(JSON.stringify(st.buttons.filter((b) => b !== C.accounts.preview)) === JSON.stringify([C.common.next, C.common.cancel]), `${label}: step 4 buttons ${JSON.stringify(st.buttons)}`);
}

/** The line of the last card proof on step 4. */
const lastLine = (daysAgo: number) => (daysAgo === 0 ? C.accounts.last_proof_today : fill(C.accounts.last_proof, { days_ago: daysAgo }));

/**
 * Step 4 with the card declaring accounts: what it declares ([name, account]; the name "" with one
 * platform), the last card proof, 更新島民證明 and the other actions: with one platform 改成別的帳號 and
 * 停用 @… 的島民證明, with more 修改帳號清單.
 */
function checkDeclared(label: string, st: AccountsSeen, current: [string, string][], daysAgo: number): void {
  const a = C.accounts;
  const single = current.every(([name]) => name === "");
  check(st.state === "declared" && st.mode === "declared", `${label}: step 4 is "${st.state}", "${st.mode}"`);
  check(JSON.stringify(st.lead) === JSON.stringify([a.declared_now]) && JSON.stringify(st.current) === JSON.stringify(current), `${label}: step 4, what the card declares ${JSON.stringify(st.current)}`);
  check(st.last === lastLine(daysAgo), `${label}: step 4, "${st.last}"`);
  check(st.main.includes(a.refresh_note), `${label}: step 4, what 更新島民證明 does`);
  const others = single ? [a.switch, fill(a.withdraw, { account: current[0]![1] })] : [a.edit_list];
  check(JSON.stringify(st.buttons) === JSON.stringify([a.refresh, ...others, C.common.cancel]), `${label}: step 4 buttons ${JSON.stringify(st.buttons)}`);
  check(!st.main.includes(a.switches_limited) && !st.main.includes(a.switch_limit.split("，")[0]!), `${label}: step 4 does not speak of the switches' limit before 改成別的帳號`);
  check(st.links.length === 0, `${label}: step 4 links to no other page ${JSON.stringify(st.links)}`);
  check(st.rows.every((r) => r.value === null), `${label}: no field before an action is chosen`);
}

/**
 * Step 5. With one platform (`single`, its name): the sentence the card's page will show, printed as it is, the
 * date and the island ID under it, and for a switch what anyone can tell afterwards; `want` gives the one row
 * (its account, and what happens: step 5's kinds of a row). With more: the whole list to be signed, each row's
 * platform name and ID and what happens. Then the two points and the buttons.
 */
function checkConfirm(label: string, c: ConfirmSeen, want: [platform: string, name: string, account: string, kinds: string[]][], button: string, single: string | null = null): void {
  const f = C.confirm;
  const a = C.app_sign;
  const rows = c.rows.map((r) => [r.platform, r.name, r.account, r.kinds]);
  const empty = want.every((r) => r[3].includes(C.kinds.withdraw));
  // Its one link (card-proof.md, step 5): the privacy statement, in a new tab.
  check(c.agree === fill(empty ? a.agree_withdraw : a.agree_publish, { privacy_statement: f.privacy_statement }), `${label}: step 5, the line above the buttons "${c.agree}"`);
  check(c.title === (empty ? a.confirm_title_withdraw : a.confirm_title), `${label}: step 5's heading "${c.title}"`);
  // The order a screen reader has them in; 取消 is the last, in a row of its own.
  check(JSON.stringify(c.order) === JSON.stringify(["h1", "data-intro", "data-record", "data-points", "data-agree", "buttons", "buttons"]), `${label}: step 5, the heading, what is made public, the points, the privacy statement, the buttons ${JSON.stringify(c.order)}`);
  check(JSON.stringify(c.links) === JSON.stringify([`${f.privacy_statement} /privacy _blank noopener noreferrer`]), `${label}: step 5 links to the privacy statement only, in a new tab ${JSON.stringify(c.links)}`);
  // Hang it is there only when an account is new or changed; with everything withdrawn step 5 is the last.
  const steps = empty ? 5 : want.every((r) => r[3].includes(C.kinds.unchanged)) ? 6 : 7;
  check(c.where.includes(stepLine(5, steps)), `${label}: 第 5 步，共 ${steps} 步 "${c.where}"`);
  let does: string[] = [];
  if (single !== null) {
    const [, , account, kinds] = want[0]!;
    check(want.length === 1 && rows.length === 0, `${label}: step 5, one platform: no list of rows ${JSON.stringify(rows)}`);
    check(c.intro === (empty ? f.intro_withdraw_all : a.confirm_intro), `${label}: step 5's first sentence "${c.intro}"`);
    const said = fill(empty ? a.withdraw : a.sentence, { platform: single }).replace("，", "，\n");
    check(c.said === said && c.account === account, `${label}: step 5, in the frame "${c.said}" "${c.account}"`);
    check(
      c.facts.length === 2 && c.facts[0]!.join() === [a.date, today()].join() && c.facts[1]![0] === f.short_id_label && /^[0-9A-Z]{10} 開頭$/.test(c.facts[1]![1]!),
      `${label}: step 5, in the frame the date and the island ID ${JSON.stringify(c.facts)}`,
    );
    const switchHead = C.kinds.switch.split("{previous}")[0]!;
    const previous = kinds[0]!.startsWith(switchHead) ? kinds[0]!.slice(switchHead.length, -1) : null;
    does = empty ? [fill(a.withdraw_search, { account })] : previous === null ? [] : [`${fill(f.linked, { previous, account })}${kinds[1]}`];
  } else {
    check(JSON.stringify(rows) === JSON.stringify(want), `${label}: step 5's list ${JSON.stringify(rows)}`);
    check(c.rows.every((r) => r.id === r.platform), `${label}: step 5 shows each platform's ID beside its name`);
    check(c.intro === (empty ? f.intro_withdraw_all : f.intro), `${label}: step 5's first sentence "${c.intro}"`);
    check(c.main.includes(today()) && c.main.includes(f.short_id_label), `${label}: step 5, the date, the short ID`);
    check(c.said === "" && c.account === "", `${label}: step 5, more than one platform: no frame`);
  }
  const points = [...does, a.private, fill(empty ? a.withdraw_kept : a.kept_forever, { cannot_delete: a.cannot_delete })];
  check(JSON.stringify(c.points) === JSON.stringify(points), `${label}: step 5's points ${JSON.stringify(c.points)}`);
  check(c.bold.length === 1, `${label}: step 5, nothing else in the points is bold, an account neither ${JSON.stringify(c.bold)}`);
  check(JSON.stringify(c.heed) === JSON.stringify([a.cannot_delete]), `${label}: step 5, "${a.cannot_delete}" in bold ${JSON.stringify(c.heed)}`);
  check(c.listedTogether === (!empty && single === null), `${label}: step 5 ${!empty && single === null ? "says" : "does not say"} the accounts are listed together`);
  check(c.withdrawStays === (!empty && single === null && want.some((r) => r[3].includes(C.kinds.withdraw))), `${label}: step 5, that a withdrawn account's records stay`);
  check(JSON.stringify(c.buttons) === JSON.stringify([C.common.back, button, C.common.cancel]), `${label}: step 5 buttons ${JSON.stringify(c.buttons)}`);
}

/** What step 7 (put it on the profile) shows. */
interface HangSeen {
  title: string;
  link: string;
  /** What the QR code holds. */
  qr: string;
  why: string;
  /** The headings of the two things, the number and the words. */
  parts: string[];
  /** The sentence of the second thing (no demonstration on the web). */
  pasteSteps: string;
  /** The links to the accounts' profiles: [text, what a screen reader is told, href]. */
  profiles: [string, string, string][];
  withdrawnLink: boolean;
  otherCards: string[];
  buttons: string[];
  where: string;
  main: string;
}

/** What was recorded, as the first screen after the submission says it when there is something to say. */
interface RecordSeen {
  rows: [string, string, string[], boolean, string][];
  /** The section of what the proof log recorded is there. */
  shown: boolean;
  kindsUnreadable: boolean;
  /** Under the Threads row: what step 5 said, and that a switch was used. */
  expected: string;
  switchUsed: string;
  /** The first line of the screen itself (under the line of where in the steps). */
  first: string;
  where: string;
  title: string;
  buttons: string[];
  main: string;
}

/** What your island proof shows (card-proof.md, your island proof and the faces). */
interface YourCardSeen {
  title: string;
  where: string;
  /** The faces of the row, by code, in order; null when the list could not be had (faces.unavailable). */
  row: string[] | null;
  /** 換一張卡面 is there. */
  change: boolean;
  /** The face the big card shows ("" for the one the Worker draws itself), once its image is drawn. */
  drawn: string;
  /** The page's own small card is shown in place of the server's image (the face the Worker draws itself). */
  ownCard: boolean;
  /** The mark on it is the animated one. */
  ownMark: boolean;
  /** Its rows: [the platform's name, or "" where the screens speak of one platform; the account]. */
  ownRows: [string, string][];
  /** The line of the face's name and credit under the card. */
  credit: string;
  /** The buttons that share the card's page: [text, href]. */
  shares: [string, string][];
  /** 記得每三個月回來更新島民證明 is there. */
  comeBack: boolean;
  otherCards: string[];
  buttons: string[];
  /** The requests to choose a face the page sent while it was up, before 下一步. */
  chooseRequests: number;
  main: string;
}

interface DoneSeen {
  yourCard: YourCardSeen | null;
  /** The requests to choose a face that 下一步 on your island proof sent. */
  nextRequests: number;
  /** The requests to draw a face the page sent from the submission until it left your island proof. */
  previews: number;
  /** Null when there is none: no account new or changed, or everything withdrawn. */
  hang: HangSeen | null;
  /** Your island proof, or the screen of a difference when everything was withdrawn; null when the submission led straight to the card's page. */
  record: RecordSeen | null;
  /** What the browser keeps, on the last screen, before its button (storageNow); "" when there was no screen. */
  storage: string;
  /** The path the page went to when the card proof was done, in this tab. */
  landed: string;
  /** The card's short ID, from that path. */
  sid: string;
  /** The card's page on the server. */
  pageHtml: string;
  /** The card's ordinal as its page on the server writes it (the number of 第 N 張島民證明); "" when no card is named. */
  pageOrdinal: string;
  /** The version in the address of the card page's link preview, as the page on the server writes it; "" when it has no image of its own. */
  pageVersion: string;
  /** The card's face as card-page gives it; "" for the one the Worker draws. */
  pageFace: string;
}

const recordRows = `[...document.querySelectorAll('dt[data-done-row]')].map((dt) => {
  const dd = dt.nextElementSibling;
  return [dt.innerText, dd.querySelector('.acct').innerText, [...dd.querySelectorAll('[data-kind]')].map((e) => e.innerText), dd.hasAttribute('data-mismatch'), dd.querySelector('[data-code]')?.innerText ?? ""];
})`;

const hangNow = () =>
  page.eval<HangSeen>(`({
    title: document.querySelector('[data-step="hang"] h1').innerText,
    link: document.querySelector('[data-link]')?.innerText ?? "",
    qr: document.querySelector('[data-qr]')?.dataset.qr ?? "",
    why: document.querySelector('[data-why-hang]')?.innerText ?? "",
    parts: [...document.querySelectorAll('.hang-part')].map((e) => e.innerText.replace(/\\s+/g, " ")),
    pasteSteps: document.querySelector('[data-paste-steps]')?.innerText ?? "",
    profiles: [...document.querySelectorAll('a[data-profile]')].map((a) => [a.innerText, a.getAttribute("aria-label"), a.getAttribute("href")]),
    withdrawnLink: !!document.querySelector('[data-withdrawn-link]'),
    otherCards: [...document.querySelectorAll('[data-other-cards]')].map((e) => e.innerText),
    buttons: [...document.querySelectorAll('[data-step="hang"] button')].map((b) => b.textContent),
    where: document.querySelector('[data-where]').innerText,
    main: document.querySelector('main').innerText,
  })`);

const recordNow = () =>
  page.eval<RecordSeen>(`({
    rows: ${recordRows},
    shown: !!document.querySelector('[data-record]'),
    kindsUnreadable: !!document.querySelector('[data-kinds-unreadable]'),
    expected: document.querySelector('dd[data-done-row="${THREADS}"] [data-expected]')?.innerText ?? "",
    switchUsed: document.querySelector('dd[data-done-row="${THREADS}"] [data-switch-used]')?.innerText ?? "",
    first: document.querySelector('[data-step]').innerText.split("\\n").filter(Boolean)[0],
    where: document.querySelector('[data-where]').innerText,
    title: document.querySelector('[data-step] h1').innerText,
    buttons: [...document.querySelectorAll('main .actions button')].map((b) => b.textContent),
    main: document.querySelector('main').innerText,
  })`);

/** The requests to choose a face the page sent since your island proof came up (`chooseBase`): the browser's, as the page may have left. */
const chosenInAll = () => browser.requests.filter((x) => x.url === `${PAGE_ORIGIN}/api/v1/card-face`).length;
let chooseBase = 0;
/** The requests to draw a face the page ever sent, and how many of them when the last submission began (finish). */
const previewsInAll = () => browser.requests.filter((x) => x.url === `${PAGE_ORIGIN}/api/v1/face-preview`).length;
let previewsAtSubmission = 0;
const chooseRequests = async () => chosenInAll() - chooseBase;

const yourCardNow = () =>
  page.eval<Omit<YourCardSeen, "chooseRequests">>(`({
    title: document.querySelector('[data-step="your-card"] h1').innerText,
    where: document.querySelector('[data-where]').innerText,
    row: document.querySelector('[data-faces-unavailable]') ? null : [...document.querySelectorAll('[data-face-row] [data-face]')].map((b) => b.dataset.face),
    change: !!document.querySelector('[data-faces-change]'),
    drawn: document.querySelector('[data-face-card]').dataset.drawn,
    ownCard: !!document.querySelector('[data-step="your-card"] [data-proof]:not([hidden])') && !!document.querySelector('[data-face-card]').closest('[hidden]'),
    ownMark: !!document.querySelector('[data-step="your-card"] [data-proof] svg.logo-animated'),
    ownRows: [...document.querySelectorAll('[data-proof] [data-card-row]')].map((r) => [r.querySelector('[data-card-platform]')?.innerText ?? "", r.querySelector('[data-card-account]').innerText]),
    credit: document.querySelector('[data-face-credit]').innerText,
    shares: [...document.querySelectorAll('a[data-share]')].map((a) => [a.innerText, a.getAttribute("href")]),
    comeBack: !!document.querySelector('[data-return]'),
    otherCards: [...document.querySelectorAll('[data-other-cards]')].map((e) => e.innerText),
    buttons: [...document.querySelectorAll('main .actions button')].map((b) => b.textContent),
    main: document.querySelector('main').innerText,
  })`);

/** Everything the page's origin keeps in this browser, as one string. */
const storageNow = () =>
  page.eval<string>(`(async () => {
    const all = (s) => Object.fromEntries(Array.from({ length: s.length }, (_, i) => s.key(i)).sort().map((k) => [k, s.getItem(k)]));
    return JSON.stringify({ local: all(localStorage), session: all(sessionStorage), idb: (await indexedDB.databases()).map((d) => d.name), caches: await caches.keys(), cookies: document.cookie });
  })()`);

/** The measures of the last card proof done, read before the page leaves. */
let lastTimings: [string, number][] = [];

interface DoneOptions {
  /** The screenshots' prefix. */
  shots?: string;
  /** What to do on your island proof before 下一步. */
  faces?: () => Promise<void>;
  /** What to do on the last screen there is (hang it, or your island proof) before its button. */
  last?: () => Promise<void>;
}

/** The card's page the last card proof ended on. */
let lastLanded = "";

/**
 * After the submission, through every screen there is, to the card's page,
 * which the page goes to in the same tab: your island proof and, with an
 * account new or changed, step 7.
 */
async function doneSeen(o: DoneOptions = {}): Promise<DoneSeen> {
  let hang: HangSeen | null = null;
  let yourCard: YourCardSeen | null = null;
  let record: RecordSeen | null = null;
  let nextRequests = 0;
  let previews = 0;
  let storage = "";
  lastTimings = [];
  if (await page.eval<boolean>(`!!${step("your-card")}`)) {
    await checkHeader("your-card", "your island proof");
    check(await pinGone(), "your island proof: the PIN is nowhere on the page");
    lastTimings = await page.eval<[string, number][]>(`performance.getEntriesByType("measure").map((e) => [e.name, Math.round(e.duration)])`);
    await page.eval(`performance.clearResourceTimings()`);
    chooseBase = chosenInAll();
    const previewsBefore = previewsAtSubmission;
    await facesLoaded(page, "your island proof: the faces and the card");
    if (o.faces) await o.faces();
    yourCard = { ...(await yourCardNow()), chooseRequests: await chooseRequests() };
    record = await recordNow();
    if (o.shots) await sleep(1500); // the mark's animation on the small card, played out
    if (o.shots) await screenshot(`${o.shots}-6-your-card`);
    // Nothing to hang: 完成 goes to the card's page.
    const goesOn = !record.where.includes(stepLine(6, 6));
    if (!goesOn) await o.last?.();
    storage = await storageNow();
    await page.clickButton(goesOn ? C.common.next : C.common.done);
    if (goesOn) await waitStep("hang", "下一步: hang it");
    else await page.waitFor(`location.pathname.startsWith("/p/") || null`, "完成: the card's page", 30_000);
    nextRequests = (await chooseRequests()) - yourCard.chooseRequests;
    previews = previewsInAll() - previewsBefore;
  } else if (await page.eval<boolean>(`!!${step("withdrawn")}`)) {
    record = await recordNow();
    if (o.shots) await screenshot(`${o.shots}-6-withdrawn`);
    await page.clickButton(C.common.next);
  }
  if (await page.eval<boolean>(`!!${step("hang")}`)) {
    hang = await hangNow();
    if (o.shots) await screenshot(`${o.shots}-7-hang`);
    await o.last?.();
    storage = await storageNow();
    await page.clickButton(C.common.done);
  }
  const landed = await page.waitFor<string>(`(location.pathname.startsWith("/p/") && document.readyState !== "loading" && location.pathname + location.search) || null`, "the card's page", 30_000);
  const sid = /^\/p\/([0-9A-Z]{10})$/.exec(landed)?.[1] ?? "";
  lastLanded = landed;
  // Its count would say it was opened from the card proof page (ADR-0039: not joined to a card proof).
  check((await page.eval<string>("document.referrer")) === "", "the card's page was opened without a Referer");
  return { yourCard, nextRequests, previews, hang, record, storage, landed, sid, ...(await cardPage(sid)) };
}

/**
 * What the card's page on the server writes: the proof log's, not the
 * answer's. The ordinal, and the version of its link preview's image.
 */
async function cardPage(sid: string): Promise<{ pageHtml: string; pageOrdinal: string; pageVersion: string; pageFace: string }> {
  if (sid === "" || !/^[0-9A-Z]{10}$/.test(sid)) return { pageHtml: "", pageOrdinal: "", pageVersion: "", pageFace: "" };
  const html = await (await worker.fetch(`/${cardPath(sid)}`)).text();
  return {
    pageHtml: html,
    pageFace: (await cardFaceNow(sid)).face ?? "",
    // On the card (第 N 張), or above the title of a card with no account (第 N 張島民證明): design/copy/proof-page.md sections 1 and 5.
    pageOrdinal: /<p class="(?:card-ordinal">第 ([0-9,]+) 張|ordinal">第 ([0-9,]+) 張島民證明)<\/p>/.exec(html)?.slice(1).find((n) => n !== undefined) ?? "",
    pageVersion: new RegExp(`<meta property="og:image" content="[^"]*/${sid}/card\\.png\\?v=([0-9a-f]+)">`).exec(html)?.[1] ?? "",
  };
}

interface DoneExpected {
  label: string;
  /** The card's list after the record: [name, account]; empty when everything was withdrawn. */
  card: [string, string][];
  /**
   * The record's rows: [name, account, kind sentences]; null when the
   * answer's kinds could not be read. The screen shows them only where they
   * differ from what step 5 said (`mismatch`); elsewhere, that they do not
   * differ is what is checked.
   */
  record: [string, string, string[]][] | null;
  /** Step 7 is there; by default by `record` (a row that is not unchanged), and not when the kinds could not be read (the card proofs here whose kinds are not change no account). */
  hangs?: boolean;
  /** The card declared an account before: no row of faces (#1002). By default by `record` (a row recorded as unchanged, a switch or a withdrawal), and so when the kinds could not be read. */
  had?: boolean;
  withdrawnLink?: boolean;
  otherCards?: string[];
  /** Platforms whose recorded kind is not what step 5 said: the code kind_mismatch under them. */
  mismatch?: string[];
  /** The one platform's name, when the screens speak of one platform. */
  single?: string;
  /** The page has no ordinal to share: the answer was not read, or the record was found in the card's state. */
  unnumbered?: boolean;
  /** What to do on your island proof before 下一步: choosing a face (the checks of its own are in it). */
  faces?: () => Promise<void>;
  /** The face the test pressed just before 下一步: one request in all, and the card's page has it. */
  chosenOnNext?: string;
}

/** The title of a card's page with no account (design/copy/proof-page.md, section 5). */
const NO_ACCOUNT = "這張島民證明現在沒有任何帳號";

/** The version of the link shared, and the day, of each card's last card proof. */
const versions = new Map<string, { day: number; version: string }>();

function checkDone(o: DoneExpected, d: DoneSeen | null, message = ""): void {
  if (!check(d !== null, `${o.label}: done ${message}`)) return;
  const { hang, record: rec, sid } = d!;
  const withdrawAll = o.card.length === 0;
  const mismatch = o.mismatch ?? [];
  const hangs = !withdrawAll && (o.hangs ?? (o.record !== null && o.record.some(([, , kinds]) => JSON.stringify(kinds) !== JSON.stringify([K.unchanged]))));
  const steps = withdrawAll || !hangs ? 6 : 7;
  check(d!.landed === `/${cardPath(sid)}` && sid !== "", `${o.label}: ends on the card's own page, in this tab ${d!.landed}`);
  check(!/[✓✔]/.test((hang?.main ?? "") + (rec?.main ?? "")), `${o.label}: no check mark`);
  doneScreens++;
  shown.push(sid);
  // The server's page of it (the browser may show one it kept for up to 60 seconds: a card proof by hand takes longer).
  if (withdrawAll) {
    check(d!.pageHtml.includes(NO_ACCOUNT), `${o.label}: the card's page says it has no account now`);
    check(hang === null && d!.yourCard === null, `${o.label}: everything withdrawn, no your island proof, no hang it`);
    if (!check((rec !== null) === mismatch.length > 0, `${o.label}: everything withdrawn, ${mismatch.length ? "a screen for the difference" : "straight to the card's page"}`) || rec === null) return;
    check(rec.title === C.done.withdraw_all && JSON.stringify(rec.buttons) === JSON.stringify([C.common.next]), `${o.label}: "${rec.title}", 下一步 ${JSON.stringify(rec.buttons)}`);
  } else {
    for (const [name, account] of o.card) if (name === THREADS_NAME) check(d!.pageHtml.includes(account), `${o.label}: the card's page has ${account}`);
    if (!check(rec !== null, `${o.label}: your island proof`)) return;
  }
  // What is rare about the record, on the first screen after the submission.
  check(rec!.where.includes(stepLine(6, steps)), `${o.label}: 第 6 步，共 ${steps} 步 "${rec!.where}"`);
  check(rec!.main.includes(C.done.mismatch) === mismatch.length > 0 && rec!.shown === mismatch.length > 0, `${o.label}: what the proof log recorded ${mismatch.length ? "is shown, it differs" : "is not shown: it is what step 5 said"}`);
  if (o.record === null) {
    check(rec!.kindsUnreadable && rec!.first === C.done.kinds_unreadable && rec!.rows.length === 0, `${o.label}: the kinds could not be read: that sentence, first of all "${rec!.first}"`);
  } else if (mismatch.length > 0) {
    check(rec!.first === C.done.mismatch, `${o.label}: the difference, first of all "${rec!.first}"`);
    const rows = rec!.rows.map((x) => [x[0], x[1], x[2]]);
    check(JSON.stringify(rows) === JSON.stringify(o.record), `${o.label}: the record's rows ${JSON.stringify(rows)}`);
    const recordLine = withdrawAll ? C.done.record_withdraw_all : o.single ? C.done.record_single : C.done.record_list;
    check(rec!.main.includes(recordLine), `${o.label}: the record's line "${recordLine}"`);
    const differs = rec!.rows.filter((x) => x[3]).map((x) => x[0]);
    const want = mismatch.map((p) => (p === THREADS ? THREADS_NAME : p === EXAMPLE ? EXAMPLE_NAME : p));
    check(JSON.stringify(differs) === JSON.stringify(want) && rec!.rows.every((x) => x[4] === (x[3] ? "kind_mismatch" : "")), `${o.label}: what the server recorded and what step 5 said differ on ${want.join(", ")} (kind_mismatch)`);
    const sidLine = fill(C.done.short_id, { short_id: sid });
    check(rec!.main.includes(sidLine), `${o.label}: ${sidLine}`);
  } else {
    check(!rec!.kindsUnreadable, `${o.label}: the kinds were read`);
  }
  if (withdrawAll) return;
  // Your island proof: the card, the row of faces or 換一張卡面, sharing, when to come back; 下一步 or 完成 (card-proof.md, your island proof and the faces).
  const y = d!.yourCard;
  if (!check(y !== null, `${o.label}: your island proof`)) return;
  check(y!.title === C.faces.title, `${o.label}: your island proof "${y!.title}"`);
  const had = o.had ?? (o.record === null || o.record.some(([, , kinds]) => kinds.some((k) => k !== K.first && k !== K.again)));
  if (had) {
    check(y!.change && JSON.stringify(y!.row) === "[]", `${o.label}: the card had an account: ${C.faces.change}, no row of faces ${JSON.stringify(y!.row)}`);
    check(!y!.main.includes(C.faces.pick) && !y!.main.includes(C.faces.all), `${o.label}: the card had an account: no ${C.faces.pick}, no ${C.faces.all}`);
    // The card itself, where it has a face: the web has the server draw it with `face-preview` too (#736, 25).
    const own = d!.pageFace === "" ? 0 : 1;
    if (!o.faces) check(d!.previews === own, `${o.label}: no row, no face drawn but the card's own (${d!.previews}, of ${own})`);
  } else {
    check(!y!.change && JSON.stringify(y!.row) === JSON.stringify(ROW), `${o.label}: the row of faces, as the server gives it ${JSON.stringify(y!.row)}`);
    check(y!.main.includes(C.faces.pick) && y!.main.includes(C.faces.all), `${o.label}: ${C.faces.pick}, ${C.faces.all}`);
  }
  const onward = hangs ? C.common.next : C.common.done;
  check(JSON.stringify(y!.buttons) === JSON.stringify([onward]), `${o.label}: your island proof, ${onward} only ${JSON.stringify(y!.buttons)}`);
  // No face picked: the card's face as card-page gives it (the one the card chose in an earlier card proof, or the one the Worker draws, with no name or credit).
  if (!o.faces) {
    const want = d!.pageFace === "" ? "" : `${faceNamed(d!.pageFace).name}\u3000${faceNamed(d!.pageFace).credit}`;
    check(y!.chooseRequests === 0 && d!.nextRequests === 0 && y!.drawn === d!.pageFace && y!.credit === want, `${o.label}: no face picked: the card's face as card-page gives it (${d!.pageFace || "the Worker's own"}), nothing sent to choose a face, not even by 下一步 (${y!.chooseRequests}, ${d!.nextRequests}, "${y!.drawn}", "${y!.credit}")`);
  }
  if (o.chosenOnNext) check(y!.chooseRequests + d!.nextRequests === 1, `${o.label}: the face pressed before 下一步 was chosen, one request (${y!.chooseRequests}, ${d!.nextRequests})`);
  else if (o.faces) check(d!.nextRequests === 0, `${o.label}: 下一步 sent nothing more (${d!.nextRequests})`);
  // The page's own small card, where the server has no image of it: what the card declares after the record.
  const card = o.single ? o.card.map(([, account]) => ["", account]) : o.card;
  check(!y!.ownCard || (JSON.stringify(y!.ownRows) === JSON.stringify(card) && y!.ownMark), `${o.label}: the small card, with the mark's animation, lists ${JSON.stringify(y!.ownRows)}`);
  if (!o.unnumbered) check(/^[1-9][0-9,]*$/.test(d!.pageOrdinal), `${o.label}: the card's page writes its ordinal "${d!.pageOrdinal}"`);
  // The account the card declares on Threads, as the card writes it; a card with none there has nothing to share on it.
  const threads = o.card.find(([name]) => name === THREADS_NAME)?.[1];
  const sentence = (account: string): string => (o.unnumbered ? fill(C.done.share_text_unnumbered, { platform: THREADS_NAME, account }) : fill(C.done.share_text, { ordinal: d!.pageOrdinal, platform: THREADS_NAME, account }));
  // The card's page with the version of its preview, as the answer gave it: the page's own (card-proof.md, sharing to
  // Threads). An answer that is not read (unnumbered) has none either.
  const version = o.unnumbered ? "" : d!.pageVersion;
  if (!o.unnumbered && (o.single || o.card.some(([name]) => name === THREADS_NAME))) check(version !== "", `${o.label}: the card's page has an image of its own, whose version the link shared carries`);
  // The card's page says another day after a card proof of another day: so does the version, and the link shared is another.
  const before = versions.get(sid);
  if (before !== undefined && before.day < day && version !== "") check(before.version !== version, `${o.label}: ${day - before.day} days after the last card proof the link shared is another (${before.version}, ${version})`);
  if (version !== "") versions.set(sid, { day, version });
  const link = `https://${SITE_DOMAIN}/${cardPath(sid)}${version === "" ? "" : `?v=${version}`}`;
  const shares = threads === undefined ? [] : [[fill(C.done.share, { platform: THREADS_NAME }), `https://www.threads.com/intent/post?text=${encodeURIComponent(`${sentence(threads)}\n${link}`)}`]];
  if (!o.chosenOnNext) check(JSON.stringify(y!.shares) === JSON.stringify(shares), `${o.label}: sharing to Threads on your island proof, the text${o.unnumbered ? " without a number" : " with the card's ordinal"}, its Threads account and the card's page ${JSON.stringify(y!.shares)}`);
  check(y!.comeBack && y!.main.includes(C.done.return_title) && y!.main.includes(C.done.return_note), `${o.label}: your island proof, when to come back`);
  // The other cards that declare an account: on the last screen there is.
  const others = (o.otherCards ?? []).map((a) => fill(C.done.other_cards, { account: a }));
  check(JSON.stringify([y!.otherCards, hang?.otherCards ?? []]) === JSON.stringify(hangs ? [[], others] : [others, []]), `${o.label}: other cards ${JSON.stringify([y!.otherCards, hang?.otherCards])}`);
  if (!check((hang !== null) === hangs, `${o.label}: ${hangs ? "an account new or changed: step 7" : "no account new or changed: no step 7"}`) || hang === null) return;
  const h = hang;
  check(h.where.includes(stepLine(7)), `${o.label}: 第 7 步，共 7 步 "${h.where}"`);
  // No "連結放好了嗎？", no sentence about a new card: two things (card-proof.md, step 6).
  check(!h.main.includes(C.done.open_proof), `${o.label}: step 7 has no link to the card's page`);
  const hangTitle = o.single ? fill(C.hang.title_single, { platform: o.single }) : C.hang.title;
  check(h.title === hangTitle, `${o.label}: step 7's title "${h.title}"`);
  check(h.why === (o.single ? C.hang.why_single : C.done.anyone), `${o.label}: why put it on "${h.why}"`);
  const parts = [`1 ${C.hang.copy}`, `2 ${fill(C.hang.part_paste, { platform: THREADS_NAME })}`];
  check(JSON.stringify(h.parts) === JSON.stringify(parts), `${o.label}: step 7's two things ${JSON.stringify(h.parts)}`);
  check(h.pasteSteps === C.hang.paste_steps, `${o.label}: the second thing in one sentence "${h.pasteSteps}"`);
  check(h.link === `${SITE_DOMAIN}/${cardPath(sid)}`, `${o.label}: the link is the card's page ${h.link}`);
  check(h.qr === `https://${SITE_DOMAIN}/hang/${sid}`, `${o.label}: the QR code holds the card's page to hang it from ${h.qr}`);
  const profiles = o.card
    .filter(([name]) => name === THREADS_NAME)
    .map(([, account]) => [fill(C.hang.open_threads, { platform: THREADS_NAME }), fill(C.done.open_profile, { account, platform: THREADS_NAME }), `https://www.threads.com/${account}`]);
  check(JSON.stringify(h.profiles) === JSON.stringify(profiles), `${o.label}: the links to the profiles ${JSON.stringify(h.profiles)}`);
  check(h.withdrawnLink === !!o.withdrawnLink, `${o.label}: ${o.withdrawnLink ? "says" : "does not say"} the withdrawn account's link can go`);
  check(JSON.stringify(h.buttons) === JSON.stringify([C.hang.copy, C.common.done]), `${o.label}: step 7's buttons ${JSON.stringify(h.buttons)}`);
}

/** The card page as the Worker says it now (docs/api/card-proof.md, card-page): its face's code and its link preview's version. */
async function cardFaceNow(sid: string): Promise<{ face: string | null; version: string }> {
  const r = await worker.fetch("/api/v1/card-page", { method: "POST", body: JSON.stringify({ short_id: sid }) });
  // No card of the short ID with an account on Threads: no card page to ask about.
  if (r.status === 404) return { face: null, version: "" };
  const b = (await r.json()) as { cards: { face: { code: string } | null; card_image_version: string }[] };
  // An answer of another form fails here, not as a card with no face.
  if (b.cards.length !== 1) throw new Error(`card-page: ${b.cards.length} cards of ${sid}`);
  return { face: b.cards[0]!.face?.code ?? null, version: b.cards[0]!.card_image_version };
}

const faceShown = () => page.eval<{ face: string; credit: string; creditLink: string; pressed: string[] }>(`({
  face: document.querySelector('[data-face-card]').dataset.drawn ?? "(not drawn)",
  credit: document.querySelector('[data-face-credit]').innerText,
  creditLink: document.querySelector('[data-face-credit-link]')?.getAttribute("href") ?? "",
  pressed: [...document.querySelectorAll('[data-face][aria-pressed="true"]')].map((b) => b.dataset.face),
})`);
/** Presses a face's thumbnail and waits for the big card to show it. */
async function pickFace(code: string, label: string): Promise<void> {
  await page.click(`button[data-face="${code}"]`);
  await page.waitFor(`document.querySelector('[data-face-card]')?.dataset.drawn === ${JSON.stringify(code)} || null`, `${label}: the preview of ${code}`, 30_000);
  const f = await faceShown();
  const want = faceNamed(code);
  check(f.credit === `${want.name}\u3000${want.credit}` && f.creditLink === want.creditUrl && JSON.stringify(f.pressed) === JSON.stringify([code]), `${label}: ${code} pressed: the card is its preview, its name and credit under it ${JSON.stringify(f)}`);
}

/** Waits until the server has `code`, and the page shares the link of its version. */
async function chosenOnServer(sid: string, code: string, label: string): Promise<string> {
  for (let i = 0; i < 300; i++) {
    const now = await cardFaceNow(sid);
    if (now.face === code && (await page.eval<string>(`document.querySelector('a[data-share]')?.href ?? ""`)).endsWith(encodeURIComponent(`?v=${now.version}`))) return now.version;
    await sleep(100);
  }
  check(false, `${label}: the server has ${code}, and the link shared its version ${JSON.stringify(await cardFaceNow(sid))}`);
  return "";
}

/** A face pressed, its preview not waited for. */
const pressFace = (code: string) => page.click(`button[data-face="${code}"]`);

/** The tabs of the browser now. */
const tabsOpen = async (): Promise<number> => ((await browser.send("Target.getTargets")).targetInfos as { type: string }[]).filter((t) => t.type === "page").length;

/**
 * A face pressed and 分享到 Threads right after it, before the face was sent
 * (#879): the tab opens at the click, and goes to Threads once the server has
 * the face, with the link of its version. What that link says: its page's
 * preview is the card with that face.
 */
async function shareFace(sid: string, code: string, label: string): Promise<string> {
  const before = { shared: sharedTo.length, calls: windowCalls.length, chosen: await chooseRequests() };
  await pressFace(code);
  await page.click("a[data-share]");
  for (let i = 0; i < 300 && sharedTo.length === before.shared; i++) await sleep(100);
  if (!check(sharedTo.length === before.shared + 1, `${label}: ${code}, 分享到 Threads: a tab went to Threads`)) return "";
  const { url, referer, sessionId } = sharedTo.at(-1)!;
  check(JSON.stringify(windowCalls.slice(before.calls)) === JSON.stringify([{ url: "about:blank", name: "_blank", features: "undefined", opened: true }]), `${label}: the tab was opened in the click ${JSON.stringify(windowCalls.slice(before.calls))}`);
  check(referer === "", `${label}: no Referer to Threads "${referer}"`);
  check((await chooseRequests()) === before.chosen + 1, `${label}: ${code} was sent once (${(await chooseRequests()) - before.chosen})`);
  const link = (new URL(url).searchParams.get("text") ?? "").split("\n")[1] ?? "";
  const version = new URL(link).searchParams.get("v") ?? "";
  // The link, read as Threads reads it.
  const html = await (await worker.fetch(new URL(link).pathname + new URL(link).search)).text();
  const image = /<meta property="og:image" content="https:\/\/[^/"]+([^"]+)">/.exec(html)?.[1] ?? "";
  const preview = Buffer.from(await (await worker.fetch(image)).arrayBuffer());
  const want = Buffer.from(await (await worker.fetch("/api/v1/face-preview", { method: "POST", body: JSON.stringify({ short_id: sid, face: code }) })).arrayBuffer());
  check(image.endsWith(`?v=${version}`) && preview.length > 10_000 && preview.equals(want), `${label}: the link's preview is the card with ${code} (${image}, ${preview.length} bytes)`);
  check((await faceShown()).pressed.join() === code, `${label}: the page shows ${code} still`);
  const target = browser.sessions.get(sessionId)?.targetId;
  // Closed is answered before the tab is gone: whoever counts the tabs next would count it.
  const open = await tabsOpen();
  if (target) {
    await browser.send("Target.closeTarget", { targetId: target }).catch(() => undefined);
    for (let i = 0; i < 50 && (await tabsOpen()) >= open; i++) await sleep(100);
  }
  await page.send("Page.bringToFront");
  return link;
}

/** How long the server takes to draw a preview in `faceAtOnce`: about what it takes on the maintainer's network (#880). */
const PREVIEW_MS = 1_000;

/**
 * Presses a face and says how long after the press the picture on the big
 * card was another one, by its pixels (#880): whatever drew it.
 */
async function pressedToChanged(code: string): Promise<number> {
  await page.eval(`void (window.changedAfter = new Promise((done) => {
    const canvas = document.querySelector("[data-face-card]");
    // Beside the words: the right half of the card, in its middle.
    const seen = () => canvas.closest("[hidden]") ? "" : canvas.getContext("2d").getImageData(700, 250, 250, 120).data.join();
    const before = seen();
    let at = null;
    document.querySelector('button[data-face="${code}"]').addEventListener("click", () => (at = performance.now()), { once: true, capture: true });
    const look = () => (at !== null && seen() !== before ? done(performance.now() - at) : requestAnimationFrame(look));
    requestAnimationFrame(look);
  }))`);
  await pressFace(code);
  return Math.round(await page.eval<number>(`Promise.race([window.changedAfter, new Promise((done) => setTimeout(() => done(99_999), 10_000))])`));
}

/**
 * A face not pressed before, the server taking its time to draw it (#880):
 * the card is another picture at once; the server's image takes its place
 * when it comes, and one that comes late not the place of a face pressed
 * since. Not drawn at all (too many asked), the card stays the face pressed,
 * and the screen says nothing of it.
 */
async function faceAtOnce(code: string, others: string[], label: string): Promise<void> {
  const drawn = (c: string) => page.waitFor(`document.querySelector('[data-face-card]')?.dataset.drawn === ${JSON.stringify(c)} || null`, `${label}: the server's image of ${c}`, 10_000);
  const before = others.at(-1)!;
  let turnedAway = 0;
  const undoTooMany = await intercept("*/api/v1/face-preview", async (p) => {
    turnedAway++;
    await tooMany(p, 429, "rate_limited");
  });
  try {
    const ms = await pressedToChanged(code);
    await sleep(500);
    await screenshot("first-6-faces-thumbnail");
    const f = await faceShown();
    const blank = await page.eval<boolean>(`document.querySelector("[data-face-card]").getContext("2d").getImageData(700, 250, 250, 120).data.every((x) => x === 0)`);
    check(turnedAway === 1 && ms < 100 && !blank && f.pressed.join() === code && f.credit.startsWith(faceNamed(code).name), `${label}: the preview turned away (${turnedAway}): the card is the face pressed all the same, after ${ms} ms ${JSON.stringify(f)}`);
    check((await page.eval<string>(`document.querySelector("[data-message]")?.innerText ?? ""`)) === "", `${label}: the preview turned away: nothing to say`);
    await pressFace(before);
    await drawn(before);
  } finally {
    await undoTooMany();
  }
  const undo = await intercept("*/api/v1/face-preview", async (p) => {
    await sleep(PREVIEW_MS);
    await page.send("Fetch.continueRequest", { requestId: p.requestId });
  });
  try {
    const ms = await pressedToChanged(code);
    console.log(`   ${label}: the card changed ${ms} ms after the press, the preview asked ${PREVIEW_MS} ms late`);
    check(ms < 100, `${label}: a face not pressed before: the card changed within 100 ms (${ms} ms)`);
    for (const other of others) await pressFace(other);
    const last = others.at(-1)!;
    await drawn(last);
    await sleep(PREVIEW_MS + 300);
    check((await faceShown()).face === last && (await faceShown()).pressed.join() === last, `${label}: the image that came late did not take the place of the face pressed last ${JSON.stringify(await faceShown())}`);
  } finally {
    await undo();
  }
}

/**
 * The first card proof's island proof: a face of the row pressed is chosen,
 * sent on its own; several pressed in a row, the last one only; 分享到 Threads
 * right after a press, twice, with another link each time; a face that was
 * not chosen. 看全部 opens the page of faces (the card at the top, the
 * categories in the server's order; a face of the row not sent yet is sent
 * first). A face there is only previewed: 上一步 goes back without it,
 * 換成這一張 with it (#1001).
 */
async function chooseFaces(): Promise<void> {
  const label = "choosing a face";
  // The list as the page has it: read before the card chooses a face, since 熱門 is by the cards that chose each (#899), and the
  // page keeps the list it read when it opened (the answer's `Cache-Control`).
  const listed = (await (await worker.fetch("/api/v1/faces")).json()) as { categories: { code: string; name: string; faces: string[] }[] };
  const y = await yourCardNow();
  check(y.drawn === "" && y.ownCard && y.credit === "", `${label}: at first the card the Worker draws itself: the page's own small card in its place, no name or credit ${JSON.stringify([y.drawn, y.ownCard, y.credit])}`);
  // The short ID is in no address: the card's own link preview is not asked for (#736, 定了的, 25).
  const addressed = await page.eval<string[]>(`performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((p) => p.startsWith("/p/"))`);
  check(addressed.length === 0, `${label}: nothing asked with the short ID in its address ${JSON.stringify(addressed)}`);
  const sid = /\/p\/([0-9A-Z]{10})/.exec(new URL(y.shares[0]![1]).searchParams.get("text") ?? "")?.[1] ?? "";
  const ms = await pressedToChanged("black-bear");
  console.log(`   ${label}, the row: the card changed ${ms} ms after the press`);
  check(ms < 100, `${label}, the row: the card changed within 100 ms (${ms} ms)`);
  await pickFace("black-bear", `${label}, the row`);
  check(!(await yourCardNow()).ownCard, `${label}: a face pressed: the server's preview in place of the small card`);
  await chosenOnServer(sid, "black-bear", `${label}: nothing else pressed`);
  check((await chooseRequests()) === 1, `${label}: a face pressed is chosen, one request (${await chooseRequests()})`);
  // Several in a row: the one they stop at, once.
  for (const code of ["glass-white", "black-bear", "glass-white"]) await pressFace(code);
  await chosenOnServer(sid, "glass-white", `${label}: several in a row`);
  check((await chooseRequests()) === 2, `${label}: several pressed in a row: only the last is sent (${await chooseRequests()})`);
  // The page left right after a press: sent then, not once the presses stop (QUIET_MS).
  for (const code of ["black-bear", "glass-white"]) {
    const before = await chooseRequests();
    await pressFace(code);
    await page.eval(`void window.dispatchEvent(new PageTransitionEvent("pagehide"))`);
    const at = Date.now();
    while ((await chooseRequests()) === before && Date.now() < at + 5_000) await sleep(20);
    check(Date.now() - at < 1_000, `${label}: the page left right after ${code} was pressed: sent at once (${Date.now() - at} ms)`);
    await chosenOnServer(sid, code, `${label}: the page left`);
  }
  // Shared, not posted, another face pressed, shared again (#879).
  const first = await shareFace(sid, "black-bear", `${label}: sharing`);
  const second = await shareFace(sid, "glass-white", `${label}: sharing again`);
  check(first !== "" && second !== "" && first !== second, `${label}: the second link is another (${first}, ${second})`);
  await faceNotChosen(sid, "glass-white", label);
  const openPage = async (what: string): Promise<void> => {
    await page.clickButton(C.faces.all);
    await waitStep("faces", `${label}: ${what}`);
    await facesLoaded(page, `${label}: ${what}`);
  };
  const leavePage = async (button: string): Promise<void> => {
    await page.clickButton(button);
    await waitStep("your-card", `${label}: ${button}`);
    await facesLoaded(page, `${label}: your island proof again`);
  };
  // A face of the row right before 看全部: sent first, and the page has it as the card's.
  await pressFace("black-bear");
  await openPage("the page of faces, right after a press");
  await page.waitFor(`document.querySelector('[data-face="black-bear"] [data-face-tag]')?.innerText || null`, `${label}: the face of the row is the card's`, 10_000);
  check((await cardFaceNow(sid)).face === "black-bear" && (await inUse()).join() === "black-bear", `${label}: a face of the row pressed before ${C.faces.all}: the server has it, and it is the one ${C.faces.in_use}`);
  await leavePage(C.common.back);
  await pickFace("glass-white", `${label}, the row again`);
  await chosenOnServer(sid, "glass-white", `${label}, the row again`);
  await openPage("the page of faces");
  const page1 = await page.eval<{ title: string; where: string; tabs: [string, boolean][]; grid: string[]; sticky: string; buttons: string[] }>(`({
    title: document.querySelector('[data-step="faces"] h1').innerText,
    where: document.querySelector('[data-where]').innerText,
    tabs: [...document.querySelectorAll('[data-category]')].map((b) => [b.innerText, b.getAttribute("aria-pressed") === "true"]),
    grid: [...document.querySelectorAll('[data-face-grid] [data-face]')].map((b) => b.dataset.face),
    sticky: getComputedStyle(document.querySelector('.face-top')).position,
    buttons: [...document.querySelectorAll('main .actions button')].map((b) => b.textContent),
  })`);
  check(page1.title === C.faces.page_title && page1.where.includes(stepLine(6)), `${label}: the page of faces "${page1.title}" "${page1.where}"`);
  // The categories as the server gave them, in its order: the maintainer's, after the one the server makes itself (熱門).
  const tabs = listed.categories.map((c, i) => [c.name, i === 0]);
  const maintainers = listed.categories.filter((c) => CATEGORIES.some(([code]) => code === c.code));
  check(JSON.stringify(maintainers.map((c) => [c.code, c.name])) === JSON.stringify(CATEGORIES), `${label}: the server's categories ${JSON.stringify(listed.categories)}`);
  check(JSON.stringify(page1.tabs) === JSON.stringify(tabs), `${label}: the categories in the server's order, the first shown ${JSON.stringify(page1.tabs)}`);
  check(JSON.stringify(page1.grid) === JSON.stringify(listed.categories[0]!.faces), `${label}: the first category's faces ${JSON.stringify(page1.grid)}`);
  check(page1.sticky === "sticky", `${label}: the card stays at the top (${page1.sticky})`);
  check(JSON.stringify(page1.buttons) === JSON.stringify([C.common.back, C.faces.use]), `${label}: two buttons, ${C.common.back} and ${C.faces.use} ${JSON.stringify(page1.buttons)}`);
  const onPage = await faceShown();
  check(onPage.face === "glass-white" && onPage.pressed.join() === "glass-white", `${label}: the page of faces shows the card's face, marked ${JSON.stringify(onPage)}`);
  const named = await page.eval<string>(`document.querySelector('button[data-face="glass-white"]').getAttribute("aria-label")`);
  check((await inUse()).join() === "glass-white" && named === `${faceNamed("glass-white").name} ${C.faces.in_use}`, `${label}: the card's face alone is ${C.faces.in_use}, told to a screen reader too "${named}"`);
  check(!(await canUse()), `${label}: nothing previewed, ${C.faces.use} cannot be pressed`);
  // The faces of a category in the server's order.
  const facesOf = (code: string): string => listed.categories.find((c) => c.code === code)!.faces.join();
  await page.click(`button[data-category="${CATEGORIES[1][0]}"]`);
  await page.waitFor(`[...document.querySelectorAll('[data-face-grid] [data-face]')].map((b) => b.dataset.face).join() === ${JSON.stringify(facesOf(CATEGORIES[1][0]))} || null`, `${label}: ${CATEGORIES[1][1]}`, 5_000);
  await page.click(`button[data-category="${CATEGORIES[0][0]}"]`);
  await page.waitFor(`[...document.querySelectorAll('[data-face-grid] [data-face]')].map((b) => b.dataset.face).join() === ${JSON.stringify(facesOf(CATEGORIES[0][0]))} || null`, `${label}: ${CATEGORIES[0][1]}`, 5_000);
  check((await page.eval<string>(`document.querySelector('[data-category][aria-pressed="true"]').dataset.category`)) === CATEGORIES[0][0], `${label}: the category pressed is marked`);
  // The first category has every face of the three.
  await page.click(`button[data-category="${listed.categories[0]!.code}"]`);
  await page.waitFor(`[...document.querySelectorAll('[data-face-grid] [data-face]')].map((b) => b.dataset.face).join() === ${JSON.stringify(listed.categories[0]!.faces.join())} || null`, `${label}: the first category again`, 5_000);
  await faceAtOnce("glass-night", ["black-bear", "glass-white"], `${label}, the page of faces`);
  const sent = await chooseRequests();
  // Three previewed, then longer than the row waits for another press (QUIET_MS), the page hidden too: nothing is sent.
  for (const code of ["black-bear", "glass-white", "glass-night"]) await pickFace(code, `${label}, the page of faces`);
  check((await inUse()).join() === "glass-white" && (await canUse()), `${label}: another face previewed: the card's is still the one ${C.faces.in_use}, and ${C.faces.use} can be pressed`);
  await screenshot("first-6-faces");
  await page.eval(`void window.dispatchEvent(new PageTransitionEvent("pagehide"))`);
  await sleep(5_000);
  await pickFace("glass-white", `${label}, the page of faces`);
  check(!(await canUse()), `${label}: the one ${C.faces.in_use} pressed: ${C.faces.use} cannot be pressed`);
  await pickFace("glass-night", `${label}, the page of faces`);
  await leavePage(C.common.back);
  check((await faceShown()).face === "glass-white" && (await cardFaceNow(sid)).face === "glass-white" && (await chooseRequests()) === sent, `${label}: ${C.common.back}: the card is as it was, nothing sent (${(await chooseRequests()) - sent})`);
  await openPage("the page of faces again");
  // Not chosen (too many people): the page stays, the card is the one the server has, and why is written.
  const undo = await intercept("*/api/v1/card-face", (p) => tooMany(p, 503, "busy"));
  try {
    await pickFace("glass-night", `${label}, the page of faces`);
    await page.clickButton(C.faces.use);
    const said = await page.waitFor<string>(`document.querySelector('[data-step="faces"] [data-message]')?.innerText || null`, `${label}: not chosen on the page: the code`, 10_000).catch(() => "");
    await page.waitFor(`document.querySelector('[data-face-card]')?.dataset.drawn === "glass-white" || null`, `${label}: not chosen on the page: the card as it is`, 10_000);
    check(said === "busy" && (await cardFaceNow(sid)).face === "glass-white" && !(await canUse()), `${label}: not chosen on the page of faces: it stays, the card as it was, the code "${said}"`);
  } finally {
    await undo();
  }
  // Chosen: back once the server has it, sent once.
  const tried = await chooseRequests();
  await pickFace("glass-night", `${label}, the page of faces`);
  await leavePage(C.faces.use);
  check((await faceShown()).face === "glass-night" && (await cardFaceNow(sid)).face === "glass-night", `${label}: ${C.faces.use}: your island proof shows the face, and the server has it`);
  await chosenOnServer(sid, "glass-night", `${label}: ${C.faces.use}`);
  check((await chooseRequests()) === tried + 1, `${label}: it was sent once (${(await chooseRequests()) - tried})`);
}

/** The faces of the page of faces with the tag 使用中. */
const inUse = () => page.eval<string[]>(`[...document.querySelectorAll('[data-face-grid] [data-face]')].filter((b) => b.querySelector('[data-face-tag]').innerText === ${JSON.stringify(C.faces.in_use)}).map((b) => b.dataset.face)`);
/** 換成這一張 can be pressed. */
const canUse = () => page.eval<boolean>(`[...document.querySelectorAll('main .actions button')].some((b) => b.textContent === ${JSON.stringify(C.faces.use)} && !b.disabled)`);

/** Your island proof of a card that had an account: 換一張卡面, a face of the page, 換成這一張 (#1002). */
async function changeFace(): Promise<void> {
  await page.clickButton(C.faces.change);
  await waitStep("faces", C.faces.change);
  await facesLoaded(page, `${C.faces.change}: the page of faces`);
  await pickFace("black-bear", C.faces.change);
  await page.clickButton(C.faces.use);
  await waitStep("your-card", `${C.faces.change}: ${C.faces.use}`);
  await facesLoaded(page, `${C.faces.change}: your island proof again`);
  check((await chooseRequests()) === 1 && (await faceShown()).face === "black-bear", `${C.faces.change}: the card is the face chosen there, sent once (${await chooseRequests()})`);
}

/** The server does not take the face (too many people), at 分享到 Threads: no tab goes to Threads, the code is on the screen, and the card is the one the server has. */
async function faceNotChosen(sid: string, has: string, label: string): Promise<void> {
  const before = { shared: sharedTo.length, calls: windowCalls.length };
  const open = await tabsOpen();
  const undo = await intercept("*/api/v1/card-face", (p) =>
    page.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 503, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from(JSON.stringify({ error: "busy" })).toString("base64") }),
  );
  try {
    await pressFace(ROW.find((code) => code !== has)!);
    await page.click("a[data-share]");
    const said = await page.waitFor<string>(`document.querySelector('[data-step="your-card"] [data-message]')?.innerText || null`, `${label}: not chosen: the code`, 10_000).catch(() => "");
    check(said === "busy", `${label}: not chosen: the code on the screen "${said}"`);
    await page.waitFor(`document.querySelector('[data-face-card]')?.dataset.drawn === ${JSON.stringify(has)} || null`, `${label}: not chosen: the card as it is`, 10_000);
    const f = await faceShown();
    check(f.pressed.join() === has && (await cardFaceNow(sid)).face === has, `${label}: not chosen: the card is the one the server has ${JSON.stringify(f)}`);
    check(await page.eval<boolean>(`(() => { const r = document.querySelector('[data-message]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`), `${label}: not chosen: the code is in view`);
    for (let i = 0; i < 50 && (await tabsOpen()) > open; i++) await sleep(100);
    const left = await tabsOpen();
    check(windowCalls.length === before.calls + 1 && left === open && sharedTo.length === before.shared, `${label}: not chosen: the tab opened was closed, and went nowhere (${windowCalls.length - before.calls} opened; ${open} tabs before, ${left} after; ${sharedTo.length - before.shared} to Threads)`);
  } finally {
    await undo();
  }
}

/** On step 7: 複製連結, the links, the QR code; and the page itself, still the card proof page. */
async function hangActions(): Promise<void> {
  check(await page.eval<boolean>("crossOriginIsolated"), `the page on ${PAGE_ORIGIN} is cross-origin isolated`);
  // 複製連結: the whole https:// address of the card's page, to the clipboard.
  const link = await page.text("[data-link]");
  await page.clickButton(C.hang.copy);
  await page.waitFor(`[...document.querySelectorAll('main button')].some((b) => b.textContent === ${JSON.stringify(C.done.copied)}) || null`, "已複製", 5_000).catch(() => undefined);
  const clip = await page.eval<string>(`navigator.clipboard.readText()`).catch((e) => `(${e.message})`);
  check(clip === `https://${link}` && clip.startsWith(`https://${SITE_DOMAIN}/p/`), `複製連結 copied ${clip}`);
  check((await buttons()).some((b) => b.text === C.done.copied), "the button says 已複製");
  // Every link under the header opens a new tab: the steps are still there to come back to.
  const links = await page.eval<string[]>(`[...document.querySelectorAll('main .col a')].map((a) => a.target + " " + a.rel)`);
  check(links.length >= 1 && links.every((h) => h === "_blank noopener noreferrer"), `step 7: every link opens a new tab ${JSON.stringify(links)}`);
  // The QR code is drawn on the page from what it holds, and nothing is asked of another origin for it.
  check(await page.eval<boolean>(`!!document.querySelector('[data-qr] svg path.qr-dark')?.getAttribute("d")`), "step 7: the QR code is an SVG drawn on the page");
}

/** A face of the row pressed right before 下一步, which waits for it (DoneExpected.chosenOnNext). */
async function pickForNext(): Promise<void> {
  // One of the row (ROW), not the card's face now.
  await pickFace("black-bear", "a face pressed before 下一步");
}

/** The permit is over (the server says permit_expired): faces.expired, the card as it is; 下一步 again goes on. */
async function permitExpired(): Promise<void> {
  const label = "the permit expired";
  let refused = 0;
  const undo = await intercept("*/api/v1/card-face", async (p) => {
    refused++;
    await page.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 400, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from(JSON.stringify({ error: "permit_expired" })).toString("base64") });
  });
  try {
    await pressFace("black-bear");
    await page.clickButton(C.common.next);
    await page.waitFor(`document.querySelector('[data-step="your-card"] [data-message]')?.innerText || null`, `${label}: the sentence`, 10_000);
    check((await messageText()) === C.faces.expired, `${label}: "${await messageText()}"`);
    await page.waitFor(`document.querySelector('[data-face-card]')?.dataset.drawn === "" || null`, `${label}: the card as it is`, 10_000);
    const f = await faceShown();
    check(refused === 1 && f.credit === "" && f.pressed.length === 0, `${label}: one request; the card back as it is ${JSON.stringify(f)}`);
    await screenshot("faces-expired");
  } finally {
    await undo();
  }
}

/** From step 5: the last click, in progress, the steps after the submission, to the card's page. */
async function finish(o: DoneExpected & Pick<DoneOptions, "last"> & { button: string; dropFirstSubmission?: boolean; blockClick?: boolean; screenshots?: string; submissions?: Record<string, unknown>[] }): Promise<DoneSeen | null> {
  let seen: DoneSeen | null = null;
  const stored = await storageNow();
  if (o.blockClick) await blockedClick(o.button, "blocked window, the second signature");
  // The request bodies of the submission, as the page sent them.
  const undoCapture = o.submissions
    ? await intercept("*/api/v1/records", async (p) => {
        o.submissions!.push(JSON.parse(p.request.postData));
        await page.send("Fetch.continueRequest", { requestId: p.requestId });
      })
    : null;
  const signs = componentCount("MakeSignature");
  const before = await recordCount();
  previewsAtSubmission = previewsInAll();
  if (o.dropFirstSubmission) {
    let dropped = false;
    const undo = await intercept("*/api/v1/records", async (p) => {
      if (!dropped) {
        dropped = true;
        await page.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "ConnectionFailed" });
      } else await page.send("Fetch.continueRequest", { requestId: p.requestId });
    });
    try {
      await page.clickButton(o.button);
      const d1 = await waitDoneOrMessage();
      check(d1.item === "submit" && d1.message === C.stops.submit_failed, `a submission that did not get through, under 送出: "${d1.message}" (${d1.item})`);
      check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.read.read_again, C.progress.retry]), `stopped at 送出 (the PIN dropped after the second signature): 再讀一次卡片 and 再試一次: ${JSON.stringify(await buttonTexts())}`);
      if (o.screenshots) await screenshot(`${o.screenshots}-5-submit-failed`);
      await page.clickButton(C.progress.retry);
      const d = await waitDoneOrMessage();
      seen = d.done ? await doneSeen({ shots: o.screenshots, faces: o.faces, last: o.last }) : null;
      checkDone(o, seen, d.message);
    } finally {
      await undo();
    }
  } else {
    const at5 = await whereText();
    await page.clickButton(o.button);
    await waitStep("progress", "in progress");
    check((await whereText()) === at5 && [5, 6, 7].some((n) => at5.includes(stepLine(5, n))), `in progress: still step 5, of as many "${at5}"`);
    check((await page.text()).includes(C.progress.keep_open), "in progress: keep the page open");
    const labels = (await items("progress")).map((i) => i.label);
    check(labels[2] === C.progress.compute, `in progress: computing, what it makes and how long "${labels[2]}"`);
    await page.waitFor<boolean>(`document.querySelector('[data-item="compute"]')?.dataset.state === "now" || !!(${AFTER_SUBMISSION}) || null`, "computing", 120_000);
    await noLinkOut("in progress");
    const threadsUsed = Number(await page.waitFor<string>(`document.querySelector('[data-list="progress"]')?.dataset.threads`, "the engine's threads", 30_000).catch(() => "0"));
    check(threadsUsed > 1, `in progress: a multithreaded proof (${threadsUsed} threads)`);
    if (o.screenshots) await screenshot(`${o.screenshots}-5-progress`);
    const d = await waitDoneOrMessage();
    seen = d.done ? await doneSeen({ shots: o.screenshots, faces: o.faces, last: o.last }) : null;
    checkDone(o, seen, d.message);
  }
  await undoCapture?.();
  if (o.chosenOnNext) {
    const now = await cardFaceNow(shown.at(-1) ?? "");
    check(now.face === o.chosenOnNext, `${o.label}: the card's page has the face 下一步 chose ${JSON.stringify(now)}`);
  }
  check((await recordCount()) === before + 1, "one record appended");
  check(componentCount("MakeSignature") === signs + 1, "the second signature, once");
  const sign2 = component.requests.filter((x) => x.func === "MakeSignature").at(-1)!;
  check(/^D[0-9A-Z]{30}$/.test(sign2.tbs ?? "") && sign2.pin === PIN, "the second signature: a declaration code, with the PIN");
  check(await pinGone(), "after the card proof, the PIN is nowhere on the page it went to, nor in the storage");
  // Getting or updating an island proof stores nothing (#736): the same on the last screen as on step 5. The card's page,
  // like any page of a visit, keeps its visit's ID for the tab.
  if (seen?.storage) check(seen.storage === stored, `${o.label}: the browser's storage on the last screen is what it was on step 5 ${seen.storage}, ${stored}`);
  const kept = JSON.parse(await storageNow());
  delete kept.session[VISIT_ID_KEY];
  check(JSON.stringify(kept) === stored, `${o.label}: on the card's page too, but for the visit's ID ${JSON.stringify(kept)}`);
  results[o.label] = { timings: lastTimings };
  return seen;
}

/** Step 1 again, on the same page, with no sentence; nothing of the last card proof on the page. */
async function backAtTheBeginning(label: string, card: TestCard = main): Promise<void> {
  await waitStep("before", `${label}: step 1`);
  check((await messageText()) === "", `${label}: step 1, with no message`);
  await lastCardProofGone(label, card);
}

const K = C.kinds;
const A = C.accounts;
const at = (u: string) => handle(THREADS, u);
const count = (used: number) =>
  used === 0
    ? fill(A.row_no_switches_yet, { switches_left: 5 })
    : used < 5
      ? fill(A.row_switches, { switches_used: used, switches_left: 5 - used })
      : fill(A.row_used_up, { switches_used: used });

component.card = main.spec();

// Day 0 -----------------------------------------------------------------------------

await tryStep("a first declaration of one platform (a wrong PIN first; a blocked window on each click; an empty list; the formats; the preview)", async () => {
  const st = await toAccounts({ wrongPinFirst: true, blockClicks: true, screenshots: "first" });
  check(JSON.stringify(st.lead) === JSON.stringify([A.none_yet, A.fill_one]), `step 4: ${JSON.stringify(st.lead)}`);
  checkAccountsNotes("first", st, "never");
  checkRows("first", st.rows, { [EXAMPLE]: [EXAMPLE_NAME, "", [A.row_unused]], [THREADS]: [THREADS_NAME, "", [A.row_unused]] });
  check(st.buttons.filter((b) => b === A.preview).length === 1, "預覽個人檔案 on the Threads row only (no public page for the other)");
  // Nothing typed: the list is empty and the card declares nothing.
  const signs = componentCount();
  // One challenge for each reading of the card so far (two: the wrong PIN ended the first card proof).
  const challenges = challengeCount();
  await page.clickButton(C.common.next);
  check((await messageText()) === A.need_one && (await page.eval<boolean>(`!!${step("accounts")}`)), `下一步 with no account: "${await messageText()}"`);
  await screenshot("first-4-accounts-need-one");
  // The preview: a name not in the format opens nothing; a good one opens the profile in a new tab.
  const tabs = previews.length;
  await page.type(`#account-${THREADS}`, "al ice");
  await page.clickButton(A.preview);
  await sleep(500);
  const why = (await rowsOnScreen()).find((r) => r.platform === THREADS)!.why;
  check(why === COPY.formats.threads && previews.length === tabs, `preview of an account not in the format: the hint under the row, nothing opened ("${why}")`);
  await screenshot("first-4-accounts-format");
  await page.eval(`document.querySelector('#account-${THREADS}').value = ""`);
  await page.type(`#account-${THREADS}`, "@Alice");
  const requests = browser.requests.length;
  const calls = windowCalls.length;
  await page.clickButton(A.preview);
  for (let i = 0; i < 100 && previews.length === tabs; i++) await sleep(50);
  // The new tab itself does not load under this test's DevTools (it holds every new tab; a
  // noopener tab is not let go even for a local address, tried), so the call is what is checked.
  const call = windowCalls.slice(calls);
  check(
    JSON.stringify(call) === JSON.stringify([{ url: threadsUrl("alice"), name: "_blank", features: "noopener,noreferrer", opened: false }]),
    `the preview: window.open of the profile's page, a new tab, noopener and noreferrer ${JSON.stringify(call)}`,
  );
  check(previews.length === tabs + 1, `the preview opened a tab that cannot reach this page (${previews.length - tabs} tab)`);
  check((await page.eval<boolean>(`!!${step("accounts")}`)) && (await rowsOnScreen()).every((r) => r.why === ""), "the preview: this page stays on step 4, no message");
  const ownRequests = browser.requests.slice(requests).filter((r) => r.sessionId === page.sessionId);
  check(ownRequests.every((r) => new URL(r.url).origin === PAGE_ORIGIN), `the preview: this page itself requested nothing elsewhere ${JSON.stringify(ownRequests.map((r) => r.url))}`);
  for (const p of previews) await browser.send("Target.closeTarget", { targetId: p.targetId }).catch(() => undefined);
  await page.send("Page.bringToFront");
  // A platform the copy has no format hint for: the code, under its row.
  await typeRows({ [EXAMPLE]: "A_B", [THREADS]: "alice" });
  const ex = (await rowsOnScreen()).find((r) => r.platform === EXAMPLE)!.why;
  check(ex === A.format_no_hint && (await page.eval<boolean>(`!!${step("accounts")}`)), `an account not in the format of a platform with no hint in the copy: the general sentence under its row ("${ex}")`);
  await screenshot("first-4-accounts-format-no-hint");
  check(componentCount() === signs && challengeCount() === challenges && challenges === 2, `step 4's messages: nothing signed, no challenge but the readings' (#553) (${challenges})`);
  await typeRows({ [EXAMPLE]: "", [THREADS]: "alice" });
  const c = await waitConfirm();
  check((await whereText()).includes(stepLine(5)), "step 5: 第 5 步，共 7 步");
  checkConfirm("first", c, [[THREADS, THREADS_NAME, at("alice"), [K.first]]], C.confirm.button_declare);
  await screenshot("first-5-confirm");
  await finish({
    label: "first",
    button: C.confirm.button_declare,
    card: [[THREADS_NAME, at("alice")]],
    record: [[THREADS_NAME, at("alice"), [K.first]]],
    blockClick: true,
    screenshots: "first",
    faces: chooseFaces,
    last: hangActions,
  });
});

// The page's headers and isolation, read from the first load.
if (inThisHalf()) {
  const doc = browser.responses.find((r) => r.url === PAGE);
  check(doc?.headers["content-security-policy"] === TEST_SITE_CONTENT_SECURITY_POLICY && readFileSync(join(web, "docs", "page-headers.md"), "utf8").includes(TEST_SITE_CONTENT_SECURITY_POLICY), `the page's Content-Security-Policy: ${doc?.headers["content-security-policy"]}`);
  check(doc?.headers["document-isolation-policy"] === ISOLATION_HEADERS["Document-Isolation-Policy"], `the page's Document-Isolation-Policy: ${doc?.headers["document-isolation-policy"]}`);
  check(doc?.headers["cross-origin-opener-policy"] === OPENER_HEADERS["Cross-Origin-Opener-Policy"], `the page's Cross-Origin-Opener-Policy: ${doc?.headers["cross-origin-opener-policy"]}`);
  const api = browser.responses.find((r) => r.url.endsWith("/api/v1/card-state"));
  check(/^[0-9a-f]{16}$/.test(api?.headers["x-request-id"] ?? ""), `an API response carries X-Request-Id ${api?.headers["x-request-id"]}`);
}

await tryStep("card proof again, nothing changed (the first submission dropped, then 再試一次)", async () => {
  // The server's table names the platforms otherwise: the screen writes the page's own names (src/platforms.ts).
  const seenConfig: any[] = [];
  const undoConfig = await rewrite("*/api/v1/config", (b) => void b.platforms.forEach((r: Record<string, string>) => (r.display_name = "Not " + r.display_name)), seenConfig);
  let st: AccountsSeen;
  try {
    st = await toAccounts({ screenshots: "refresh" });
  } finally {
    await undoConfig();
  }
  check(seenConfig.length === 2 && !st.main.includes("Not "), "the server's display names are not shown; the page's own are (config asked by step 1, whether card proofs are stopped, and by step 2)");
  checkDeclared("refresh", st, [[THREADS_NAME, at("alice")]], 0);
  // 修改帳號清單: each row with its counts, how to change the list; 上一步 goes back.
  const edit = await openEdit();
  check(edit.state === "declared" && JSON.stringify(edit.lead) === JSON.stringify([A.current]), `修改帳號清單: ${edit.state} ${JSON.stringify(edit.lead)}`);
  checkRows("refresh", edit.rows, { [EXAMPLE]: [EXAMPLE_NAME, "", [A.row_unused]], [THREADS]: [THREADS_NAME, "alice", [count(0)]] });
  check(edit.main.includes(A.how_change) && edit.main.includes(A.preview_note), "修改帳號清單: how to change the list, the preview");
  check(JSON.stringify(edit.buttons.filter((b) => b !== A.preview)) === JSON.stringify([C.common.back, C.common.next, C.common.cancel]), `修改帳號清單: the buttons ${JSON.stringify(edit.buttons)}`);
  await screenshot("refresh-4-accounts-edit");
  await page.clickButton(C.common.back);
  checkDeclared("refresh, 上一步", await waitAccounts(), [[THREADS_NAME, at("alice")]], 0);
  // 更新島民證明: the list as it is, nothing typed.
  await page.clickButton(A.refresh);
  checkConfirm("refresh", await waitConfirm(), [[THREADS, THREADS_NAME, at("alice"), [K.unchanged]]], C.confirm.button_refresh);
  await screenshot("refresh-5-confirm");
  await finish({
    label: "refresh",
    button: C.confirm.button_refresh,
    card: [[THREADS_NAME, at("alice")]],
    record: [[THREADS_NAME, at("alice"), [K.unchanged]]],
    dropFirstSubmission: true,
    screenshots: "refresh",
  });
});

// Another account on the day of the first declaration is a switch like any other (ADR-0018).
await tryStep("a switch on the day of the first declaration (@alice to @alicia: one switch used)", async () => {
  await toAccounts();
  await typeRows({ [THREADS]: "alicia" });
  const c = await waitConfirm();
  checkConfirm("same-day switch", c, [[THREADS, THREADS_NAME, at("alicia"), [fill(K.switch, { previous: at("alice") }), fill(C.confirm.uses_switch, { switches_left: 4 })]]], C.confirm.button_declare);
  await screenshot("same-day-switch-5-confirm");
  await finish({
    label: "same-day switch",
    button: C.confirm.button_declare,
    card: [[THREADS_NAME, at("alicia")]],
    record: [[THREADS_NAME, at("alicia"), [fill(K.switch, { previous: at("alice") })]]],
    screenshots: "same-day-switch",
  });
});

await tryStep("3 records today: step 4 keeps the list, says so, and offers the card's page, 重新放上連結 and 回到開頭", async () => {
  const st = await toAccounts();
  check(st.state === "daily_limit" && st.mode === "declared" && JSON.stringify(st.lead) === JSON.stringify([A.declared_now]) && st.last === lastLine(0), `step 4: ${st.state} ${JSON.stringify(st.lead)} ${st.last}`);
  check(JSON.stringify(st.current) === JSON.stringify([[THREADS_NAME, at("alicia")]]), `3 records today: what the card declares ${JSON.stringify(st.current)}`);
  check((await page.text("[data-daily-limit]")) === fill(C.stops.daily_limit, { daily_limit: DAILY_LIMIT }), "step 4: the sentence of 3 records today, with the Worker's limit");
  check(JSON.stringify(st.buttons) === JSON.stringify([A.restart]), `step 4: one button, 回到開頭 ${JSON.stringify(st.buttons)}`);
  // The card's page, and the page that hangs its link: links, out of this card proof that cannot go on today.
  const links = await page.eval<{ open: string | null; hang: string | null; hangText: string | null }>(`({
    open: document.querySelector('[data-daily-limit] ~ .look [data-open-proof]')?.getAttribute('href') ?? null,
    hang: document.querySelector('[data-hang-again]')?.getAttribute('href') ?? null,
    hangText: document.querySelector('[data-hang-again]')?.textContent ?? null,
  })`);
  check(links.open !== null && /^\/p\/[0-9A-Z]{10}$/.test(links.open) && links.hang === links.open.replace("/p/", "/hang/") && links.hangText === C.hang.rehang, `step 4: 打開你的島民證明 and 重新放上連結 go to the card's pages ${JSON.stringify(links)}`);
  check(!(await page.eval<boolean>(`!!document.querySelector('[data-account-field]')`)), "no field to type in");
  await screenshot("daily-limit-4-accounts");
  const signs = componentCount("MakeSignature");
  const challenges = challengeCount();
  await page.clickButton(A.restart);
  await backAtTheBeginning("回到開頭 on step 4, 3 records today");
  await sleep(500);
  check(componentCount("MakeSignature") === signs && challengeCount() === challenges, "3 records today: no second signature, no challenge");
});

// Day 1 -----------------------------------------------------------------------------

await setDay(1);

await tryStep("a second platform added, with 上一步 back and forth", async () => {
  const st = await toAccounts();
  checkDeclared("add", st, [[THREADS_NAME, at("alicia")]], 1);
  checkRows("add", (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE_NAME, "", [A.row_unused]], [THREADS]: [THREADS_NAME, "alicia", [count(1)]] });
  const signs = componentCount();
  const states = cardStateCount();
  const challenges = challengeCount();
  await typeRows({ [EXAMPLE]: "a-b" });
  const want: [string, string, string, string[]][] = [
    [EXAMPLE, EXAMPLE_NAME, "a-b", [K.first]],
    [THREADS, THREADS_NAME, at("alicia"), [K.unchanged]],
  ];
  checkConfirm("add", await waitConfirm(), want, C.confirm.button_declare);
  await screenshot("add-5-confirm");
  await page.clickButton(C.common.back);
  const again = await waitAccounts();
  check(again.rows.find((r) => r.platform === EXAMPLE)?.value === "a-b" && again.rows.find((r) => r.platform === THREADS)?.value === "alicia", "上一步: step 4 with the rows as they were typed");
  await page.clickButton(C.common.next);
  checkConfirm("add, again", await waitConfirm(), want, C.confirm.button_declare);
  check(componentCount() === signs && cardStateCount() === states && challengeCount() === challenges, "back and forth: no signature, no card-state, no challenge");
  await finish({
    label: "add",
    button: C.confirm.button_declare,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at("alicia")],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.first]],
      [THREADS_NAME, at("alicia"), [K.unchanged]],
    ],
    screenshots: "add",
  });
});

await tryStep("a switch on Threads (@alicia to @bob)", async () => {
  await toAccounts();
  await typeRows({ [THREADS]: "bob" });
  checkConfirm(
    "switch",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS, THREADS_NAME, at("bob"), [fill(K.switch, { previous: at("alicia") }), fill(C.confirm.uses_switch, { switches_left: 3 })]],
    ],
    C.confirm.button_declare,
  );
  await screenshot("switch-5-confirm");
  await finish({
    label: "switch",
    button: C.confirm.button_declare,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at("bob")],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS_NAME, at("bob"), [fill(K.switch, { previous: at("alicia") })]],
    ],
    screenshots: "switch",
  });
});

await tryStep("one account withdrawn (the test-example row emptied)", async () => {
  const st = await toAccounts({ screenshots: "withdraw-one" });
  checkRows("withdraw one", (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE_NAME, "a-b", [count(0)]], [THREADS]: [THREADS_NAME, "bob", [count(2)]] });
  await typeRows({ [EXAMPLE]: "" });
  checkConfirm(
    "withdraw one",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.withdraw]],
      [THREADS, THREADS_NAME, at("bob"), [K.unchanged]],
    ],
    C.confirm.button_declare,
  );
  await screenshot("withdraw-one-5-confirm");
  await finish({
    label: "withdraw one",
    button: C.confirm.button_declare,
    card: [[THREADS_NAME, at("bob")]],
    record: [
      [EXAMPLE_NAME, "a-b", [K.withdraw]],
      [THREADS_NAME, at("bob"), [K.unchanged]],
    ],
    withdrawnLink: true,
    screenshots: "withdraw-one",
  });
});

// The card's state says 2 records today (the answer changed on its way); the
// server finds the third already there when the list is sent.
await tryStep("the server finds 3 records today when the list is sent (daily_limit)", async () => {
  const seen: any[] = [];
  const undo = await rewrite("*/api/v1/card-state", (b) => void (b.proofs_on_last_date = 2), seen);
  let st: AccountsSeen;
  try {
    st = await toAccounts();
  } finally {
    await undo();
  }
  check(seen.length === 1 && seen[0].proofs_on_last_date === 3, `the server's card-state said ${seen[0]?.proofs_on_last_date} record(s) today`);
  check(st.state === "declared", `step 4 with 2 records today: ${st.state}`);
  const before = await recordCount();
  await typeRows({ [EXAMPLE]: "a-b" });
  checkConfirm(
    "again",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.again]],
      [THREADS, THREADS_NAME, at("bob"), [K.unchanged]],
    ],
    C.confirm.button_declare,
  );
  const signs = componentCount("MakeSignature");
  await page.clickButton(C.confirm.button_declare);
  const d = await waitDoneOrMessage();
  const id = await page.text("[data-request-id]");
  check(!d.done && d.item === "submit" && d.message === `${fill(C.stops.daily_limit, { daily_limit: seen[0].daily_limit })}\n${fill(C.stops.request_id, { request_id: id })}`, `the server's daily_limit, under 送出: ${JSON.stringify(d.message)} (${d.item})`);
  await checkReport("daily_limit", id);
  const res = browser.responses.filter((r) => r.url.endsWith("/api/v1/records") && r.status === 400).at(-1);
  check(/^[0-9a-f]{16}$/.test(id) && res?.headers["x-request-id"] === id && refused("daily_limit", id), `the request ID on the screen (${id}) is the response's, and the Worker answered it daily_limit`);
  check(componentCount("MakeSignature") === signs + 1, "the second signature, once");
  check((await recordCount()) === before, "nothing was appended");
  check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.read.read_again]), `stopped (the PIN dropped): 再讀一次卡片 only ${JSON.stringify(await buttonTexts())}`);
  await screenshot("daily-limit-5-server");
  // The card proof ended (the PIN was dropped): 再讀一次卡片 is step 2, reading the card in that click.
  const reads = componentCount("GetUserCert");
  await watchList();
  await page.clickButton(C.read.read_again);
  await waitStep("read", "再讀一次卡片: step 2");
  check((await whereText()).includes(stepLine(2)), "再讀一次卡片: 第 2 步");
  const r = await page.waitFor<string>(
    `(() => { const n = [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.common.next)}); return n && !n.disabled ? "read" : (document.querySelector('[data-list="read"] [data-state="halt"]') ? "stopped" : null); })()`,
    "the card read again",
    30_000,
  );
  check(r === "read" && componentCount("GetUserCert") === reads + 1, `再讀一次卡片: the card read again at once (${r})`);
  await lastCardProofGone("再讀一次卡片 after a stop", main);
});

// Day 2 -----------------------------------------------------------------------------

await setDay(2);

await tryStep("everything withdrawn", async () => {
  const st = await toAccounts();
  checkRows("withdraw all", (await openEdit()).rows, {
    [EXAMPLE]: [EXAMPLE_NAME, "", [fill(A.row_withdrawn, { last_declared: "a-b" }), count(0)]],
    [THREADS]: [THREADS_NAME, "bob", [count(2)]],
  });
  await screenshot("withdraw-all-4-accounts");
  await typeRows({ [THREADS]: "" });
  checkConfirm("withdraw all", await waitConfirm(), [[THREADS, THREADS_NAME, at("bob"), [K.withdraw]]], C.confirm.button_withdraw_all);
  await screenshot("withdraw-all-5-confirm");
  // The cardholder looks at their page just before: the browser keeps it for 60 seconds, as it was.
  const before = await browser.newPage();
  await before.send("Page.enable");
  await before.goto(PAGE_ORIGIN + lastLanded);
  check((await before.text("h1")).includes(at("bob")), `the card's page before everything is withdrawn: "${await before.text("h1")}"`);
  await browser.send("Target.closeTarget", { targetId: before.targetId });
  await finish({ label: "withdraw all", button: C.confirm.button_withdraw_all, card: [], record: [[THREADS_NAME, at("bob"), [K.withdraw]]], screenshots: "withdraw-all" });
  // The page the cardholder is on, in this tab.
  check((await page.text("h1")) === NO_ACCOUNT, `everything withdrawn: the card's page as it is now, not as the browser kept it, "${await page.text("h1")}"`);
});

await tryStep("no account now: an empty list is refused; both declared again (not switches)", async () => {
  const st = await toAccounts();
  check(JSON.stringify(st.lead) === JSON.stringify([A.nothing_now, A.fill_one]), `step 4: ${JSON.stringify(st.lead)}`);
  checkAccountsNotes("nothing", st, "nothing");
  checkRows("nothing", st.rows, {
    [EXAMPLE]: [EXAMPLE_NAME, "", [fill(A.row_withdrawn, { last_declared: "a-b" }), count(0)]],
    [THREADS]: [THREADS_NAME, "", [fill(A.row_withdrawn, { last_declared: at("bob") }), count(2)]],
  });
  await page.clickButton(C.common.next);
  check((await messageText()) === A.need_one, `下一步 with an empty list, no account now: "${await messageText()}"`);
  await screenshot("nothing-4-accounts-need-one");
  await typeRows({ [EXAMPLE]: "a-b", [THREADS]: "bob" });
  checkConfirm(
    "both again",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.again]],
      [THREADS, THREADS_NAME, at("bob"), [K.again]],
    ],
    C.confirm.button_declare,
  );
  await screenshot("again-5-confirm");
  await finish({
    label: "both again",
    button: C.confirm.button_declare,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at("bob")],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.again]],
      [THREADS_NAME, at("bob"), [K.again]],
    ],
  });
});

// Day 3 -----------------------------------------------------------------------------

await setDay(3);

// The card's state says the Threads account is @dave already (changed on its way): the screen
// says nothing changes. The proof log records a switch from @bob, and the first screen after it says that what was
// recorded is not what step 5 said.
await tryStep("a list the screen called unchanged, recorded as a switch (the card's state wrong): kind_mismatch", async () => {
  // A state the rules can produce (the device does not read one they cannot): as if the card had switched to @dave.
  const undo = await rewrite("*/api/v1/card-state", (b) => {
    b.platforms.threads.current = "dave";
    b.platforms.threads.last_declared = "dave";
  });
  let st: AccountsSeen;
  try {
    st = await toAccounts();
  } finally {
    await undo();
  }
  checkDeclared("dave already", st, [[EXAMPLE_NAME, "a-b"], [THREADS_NAME, at("dave")]], 1);
  // 更新島民證明: the list as the screen shows it, nothing typed.
  await page.clickButton(A.refresh);
  checkConfirm(
    "said unchanged",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS, THREADS_NAME, at("dave"), [K.unchanged]],
    ],
    C.confirm.button_refresh,
  );
  const seen = await finish({
    label: "recorded a switch",
    button: C.confirm.button_refresh,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at("dave")],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.unchanged]],
      // kinds.switch names the account the screen took for the current one.
      [THREADS_NAME, at("dave"), [fill(K.switch, { previous: at("dave") })]],
    ],
    mismatch: [THREADS],
    screenshots: "mismatch",
  });
  const { expected, switchUsed } = seen!.record!;
  check(
    expected === fill(C.done.mismatch_expected, { expected: K.unchanged }) && switchUsed === C.done.mismatch_switch_used,
    `under the row: what step 5 said ("${expected}"), and that a switch was used ("${switchUsed}")`,
  );
});

// Day 5 -----------------------------------------------------------------------------

await setDay(5);

await tryStep("3 switches: the row says 2 are left; 取消 on step 5", async () => {
  const st = await toAccounts();
  checkRows("three switches", (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE_NAME, "a-b", [count(0)]], [THREADS]: [THREADS_NAME, "dave", [count(3)]] });
  const signs = componentCount("MakeSignature");
  const challenges = challengeCount();
  await typeRows({ [THREADS]: "dave" });
  await waitConfirm();
  await page.clickButton(C.common.cancel);
  await backAtTheBeginning("取消 on step 5");
  await sleep(500);
  check(componentCount("MakeSignature") === signs && challengeCount() === challenges, "取消 on step 5: no second signature, no challenge");
});

// The server's config without the test-example row: a platform the page does
// not know, on which the card has an account. The row cannot be changed, and
// the account goes back into the list as it is (docs/api/card-proof.md).
await tryStep("a platform the page does not know: the account kept in the list as it is", async () => {
  const undo = await rewrite("*/api/v1/config", (b) => void (b.platforms = b.platforms.filter((p: { platform: string }) => p.platform !== EXAMPLE)));
  let st: AccountsSeen;
  try {
    st = await toAccounts();
  } finally {
    await undo();
  }
  checkRows("unknown", (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE, "a-b", [A.row_unknown_platform], { fixed: true }], [THREADS]: [THREADS_NAME, "dave", [count(3)]] });
  // Threads alone on the table, and an account on a platform the page does not know: more than one.
  check(st.title === A.title, `unknown: step 4's title is that of more than one platform "${st.title}"`);
  await screenshot("unknown-4-accounts");
  await page.clickButton(C.common.next);
  checkConfirm(
    "unknown",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE, "a-b", [K.unchanged]],
      [THREADS, THREADS_NAME, at("dave"), [K.unchanged]],
    ],
    C.confirm.button_refresh,
  );
  await screenshot("unknown-5-confirm");
  const submissions: Record<string, unknown>[] = [];
  await finish({
    label: "unknown kept",
    button: C.confirm.button_refresh,
    card: [
      [EXAMPLE, "a-b"],
      [THREADS_NAME, at("dave")],
    ],
    record: [
      [EXAMPLE, "a-b", [K.unchanged]],
      [THREADS_NAME, at("dave"), [K.unchanged]],
    ],
    submissions,
    screenshots: "unknown",
  });
  check(
    JSON.stringify(submissions.map((s) => s.accounts)) === JSON.stringify([[{ platform: EXAMPLE, username: "a-b" }, { platform: THREADS, username: "dave" }]]) &&
      submissions.every((s) => !("action" in s) && !("username" in s)),
    `the list sent: the kept account in its place, in byte order ${JSON.stringify(submissions.map((s) => s.accounts))}`,
  );
});

// From here to the card proof after the PIN's wait ran out, one page load: 取消, 上一步 and
// the wait start the next card proof on the same page, with the same proof engine (ADR-0013).
const crsG1 = "/crs/bn254_g1_compressed_2p18.dat";
let samePage: { timeOrigin: number; crsFetches: number } | null = null;
const crsFetchCount = () => browser.requests.filter((r) => r.url.endsWith(crsG1)).length;

await tryStep("back from the card's page: the beginning, with nothing of the card proof that was done", async () => {
  check((await page.eval<string>("location.pathname")).startsWith("/p/"), "the last card proof left the tab on the card's page");
  await page.eval("history.back()");
  await page.waitFor(`location.href === ${JSON.stringify(PAGE)} || null`, "the card proof page again");
  await backAtTheBeginning("back from the card's page");
  const visit = () => page.eval<string | null>(`sessionStorage.getItem(${JSON.stringify(VISIT_ID_KEY)})`);
  check((await visit()) === null, "back from the card's page: its visit ID is taken away (ADR-0039)");
  // This Chrome may have loaded the page again or kept it whole. A page kept whole is loaded again by itself: the event the
  // browser then sends it, sent here.
  const crsFetches = crsFetchCount();
  await page.eval(`(() => {
    window.__kept = true;
    sessionStorage.setItem(${JSON.stringify(VISIT_ID_KEY)}, "0123456789abcdef0123456789abcdef");
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  })()`);
  await page.waitFor(`window.__kept === undefined && !!${step("before")}`, "the page loaded again");
  check((await visit()) === null, "a page the browser kept whole: loaded again, the visit ID of the page between taken away");
  for (let i = 0; i < 100 && crsFetchCount() === crsFetches; i++) await sleep(100);
});

await tryStep("取消 on step 4", async () => {
  const crsFetches = crsFetchCount();
  await toAccounts();
  samePage = { timeOrigin: await page.eval<number>("performance.timeOrigin"), crsFetches };
  const signs = componentCount("MakeSignature");
  const challenges = challengeCount();
  await page.clickButton(C.common.cancel);
  await backAtTheBeginning("取消 on step 4");
  await sleep(500);
  check(componentCount("MakeSignature") === signs && challengeCount() === challenges, "取消 on step 4: no second signature, no challenge");
});

await tryStep("step 3's 上一步: step 2 again, the card read again", async () => {
  await toRead();
  check((await readCard()).done, "read");
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3");
  await page.type("#pin", PIN);
  const reads = componentCount("GetUserCert");
  const signs = componentCount("MakeSignature");
  await page.clickButton(C.common.back);
  await waitStep("read", "step 2 again");
  const list = await items("read");
  check(list.every((i) => i.state === "") && (await buttons()).some((b) => b.text === C.read.read_card && !b.disabled), "step 2 again: nothing read, 讀取卡片 can be pressed");
  check(!(await readListShown()), "step 2 again: the list is not on the screen until 讀取卡片 is pressed");
  await lastCardProofGone("step 3's 上一步", main);
  check((await readCard()).done, "read again");
  check(componentCount("GetUserCert") === reads + 1 && componentCount("MakeSignature") === signs, "the card read again; nothing signed");
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3 again");
  check(await pinGone(), "step 3 again: the PIN field is empty");
  // Back to step 1 for the next case: step 3's back, step 2's back.
  await page.clickButton(C.common.back);
  await waitStep("read", "step 2");
  await page.clickButton(C.common.back);
  await backAtTheBeginning("上一步 to step 1");
});

await tryStep("the PIN's wait runs out: back to step 1", async () => {
  await toAccounts({ samePage: true });
  const signs = componentCount("MakeSignature");
  await page.clickButton(A.refresh);
  await waitConfirm();
  const t0 = Date.now();
  await waitStep("before", "step 1, after the wait", IDLE_MS + 15_000);
  const waited = Date.now() - t0;
  const m = await messageText();
  check(m === C.before.idle, `back to step 1 after ${Math.round(waited / 1000)} s: "${m}"`);
  check((await whereText()).includes(stepLine(1)), "the wait ran out: 第 1 步");
  await screenshot("idle-1-before");
  check(await pinGone(), "the wait ran out: the PIN is nowhere on the page");
  await lastCardProofGone("the wait ran out", main);
  check(componentCount("MakeSignature") === signs, "no second signature");
});

await tryStep("the same page after 取消, 上一步 and the wait: a card proof", async () => {
  await toAccounts({ samePage: true });
  await page.clickButton(A.refresh);
  await waitConfirm();
  let load = { timeOrigin: 0, engineStarts: 0 };
  await finish({
    last: async () => {
      load = await page.eval(`({ timeOrigin: performance.timeOrigin, engineStarts: performance.getEntriesByName("iamreal:engine_engine_total").length })`);
    },
    label: "refresh, same page",
    button: C.confirm.button_refresh,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at("dave")],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS_NAME, at("dave"), [K.unchanged]],
    ],
  });
  // One page load, one proof engine: the CRS was fetched once, the engine started once.
  check(
    samePage !== null && load.timeOrigin === samePage.timeOrigin && crsFetchCount() === samePage.crsFetches + 1 && load.engineStarts === 1,
    `one page load, one proof engine: CRS fetched ${crsFetchCount() - (samePage?.crsFetches ?? 0)} time(s), engine started ${load.engineStarts} time(s)`,
  );
});

// The Worker restarted ----------

await tryStep("the Worker restarted", async () => {
  // The whole Worker and its Durable Object stop and start again: what they stored and the bucket's files stay,
  // and the clock is set again with the next request.
  const before = await recordCount();
  await worker.restart();
  const config = await (await fetch(`${PAGE_ORIGIN}/api/v1/config`)).json();
  check(Array.isArray(config.platforms) && config.platforms.length === 2 && (await recordCount()) === before, `the Worker answers again, on the same address, with the same proof log of ${before} records`);
});

/** A fourth or fifth switch, made on the web like the first three; the server records it. */
async function lateSwitch(label: string, from: string, to: string, used: number): Promise<void> {
  const st = await toAccounts();
  checkRows(label, (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE_NAME, "a-b", [count(0)]], [THREADS]: [THREADS_NAME, from, [count(used)]] });
  await typeRows({ [THREADS]: to });
  checkConfirm(
    label,
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS, THREADS_NAME, at(to), [fill(K.switch, { previous: at(from) }), used + 1 === 5 ? C.confirm.uses_final_switch : fill(C.confirm.uses_switch, { switches_left: 5 - used - 1 })]],
    ],
    C.confirm.button_declare,
  );
  await finish({
    label,
    button: C.confirm.button_declare,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at(to)],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS_NAME, at(to), [fill(K.switch, { previous: at(from) })]],
    ],
  });
}

await setDay(6);
await tryStep("the fourth switch, accepted by default (@dave to @erin)", () => lateSwitch("the fourth switch", "dave", "erin", 3));
await setDay(7);
await tryStep("the fifth switch (@erin to @frank)", () => lateSwitch("the fifth switch", "erin", "frank", 4));
await setDay(8);

await tryStep("5 switches: step 4 says none is left; another account typed anyway is refused; a sixth refused by the record rules (switch_limit)", async () => {
  const st = await toAccounts();
  checkRows("five switches", (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE_NAME, "a-b", [count(0)]], [THREADS]: [THREADS_NAME, "frank", [count(5), A.row_can_clear]] });
  await screenshot("used-up-4-accounts");
  const requests = componentCount();
  const challenges = challengeCount();
  await typeRows({ [THREADS]: "gina" });
  const why = (await rowsOnScreen()).find((r) => r.platform === THREADS)!.why;
  check(why === A.row_cannot_switch && (await page.eval<boolean>(`!!${step("accounts")}`)), `a sixth switch: refused, the sentence under the row ("${why}")`);
  await screenshot("used-up-4-accounts-refused");
  check(componentCount() === requests && challengeCount() === challenges, "refused: nothing asked of the component, no challenge");
  await page.clickButton(C.common.cancel);
  await backAtTheBeginning("取消 after 5 switches");
  const undo = await rewrite("*/api/v1/card-state", (b) => void (b.platforms.threads.switch_count = 2));
  try {
    await toAccounts({ samePage: true });
  } finally {
    await undo();
  }
  await typeRows({ [THREADS]: "gina" });
  await waitConfirm();
  const before = await recordCount();
  await page.clickButton(C.confirm.button_declare);
  const d = await waitDoneOrMessage();
  const id = await page.text("[data-request-id]");
  check(!d.done && d.item === "submit" && d.message === `${C.stops.switch_limit}\n${fill(C.stops.request_id, { request_id: id })}`, `the record rules' switch_limit, under 送出: ${JSON.stringify(d.message)}`);
  await checkReport("switch_limit", id);
  check((await recordCount()) === before && refused("switch_limit"), "nothing appended; the Worker answered switch_limit");
  await screenshot("switch-limit-5-progress");
});

// 5. Snapshot and re-verification -----------------------------------------------

/** The kinds of the main card's records, in proof log order, as the screens expected them. */
const KINDS: [string, string][][] = [
  [[THREADS, "first"]],
  [[THREADS, "refresh"]],
  [[THREADS, "switch"]],
  [[EXAMPLE, "first"], [THREADS, "refresh"]],
  [[EXAMPLE, "refresh"], [THREADS, "switch"]],
  [[EXAMPLE, "withdraw"], [THREADS, "refresh"]],
  [[THREADS, "withdraw"]],
  [[EXAMPLE, "refresh"], [THREADS, "refresh"]],
  [[EXAMPLE, "refresh"], [THREADS, "switch"]],
  [[EXAMPLE, "refresh"], [THREADS, "refresh"]],
  [[EXAMPLE, "refresh"], [THREADS, "refresh"]],
  [[EXAMPLE, "refresh"], [THREADS, "switch"]],
  [[EXAMPLE, "refresh"], [THREADS, "switch"]],
];
await tryStep("the proof log published, and iamreal-verify", async () => {
  // The Worker publishes the proof log when the date changes in Taiwan (the last log file and its hash list, the
  // card state file, a line of the fingerprint file): its alarm rang by itself after the clock moved to this
  // day, on which nothing was written yet. Run here once more, so that the publication of this day is done
  // whether or not that alarm has rung already.
  await worker.proofLog.runAlarm();
  // A copy of everything the Worker wrote to its bucket, which is what the data domain serves: iamreal-verify
  // reads it as it does by default (-data), with the real proofs, and rebuilds the CRL archive from its CRLs.
  const data = join(out, "data");
  for (const f of await worker.files()) {
    mkdirSync(dirname(join(data, f.key)), { recursive: true });
    writeFileSync(join(data, f.key), f.bytes);
  }
  const v = JSON.parse(execFileSync(verifyBin, ["-bb", BB, "-crs", crsDir, "-proof-log", "test", "-json", "-test-issuers", issuersDir, "-data", data], { stdio: ["ignore", "pipe", "pipe"] }).toString());
  writeFileSync(join(out, "verify.json"), JSON.stringify(v, null, 2));
  const kinds = v.results.map((r: { valid: boolean; kinds?: { platform: string; kind: string }[] }) => (r.valid ? r.kinds!.map((k) => [k.platform, k.kind]) : null));
  check(v.valid === true && v.results.every((r: { valid: boolean }) => r.valid) && JSON.stringify(kinds) === JSON.stringify(KINDS), `iamreal-verify: valid, every record valid, the kinds the screens showed: ${JSON.stringify(kinds)}`);
  check(doneScreens === KINDS.length, `the screens showed ${doneScreens} card proofs done`);
  const scope = v.state.find((s: { scope_string: string }) => s.scope_string === SCOPE);
  const cards = scope?.cards ?? [];
  check(
    cards.length === 1 &&
      JSON.stringify(cards[0].accounts) === JSON.stringify([{ platform: EXAMPLE, username: "a-b" }, { platform: THREADS, username: "frank" }]) &&
      cards[0].last_card_proof === dayOf(7),
    `one card, its list the one the steps after the submission showed last, last card proof ${dayOf(7)}: ${JSON.stringify(cards)}`,
  );
  check(shown.every((s) => s === shortId(cards[0]?.scoped_id ?? "")), `the short ID on the screens is the card's: ${shortId(cards[0]?.scoped_id ?? "")}`);
});

/** Step 3 with the card read; `card` is in the component. */
async function toPin(card: FakeCardSpec): Promise<void> {
  component.card = card;
  await open();
  await toRead();
  check((await readCard()).done, "read");
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3");
}

// The second half: no record of the first one's card is in its proof log. Its day is the one the first half ends on.
half = "2";
await setDay(8);

// After the PIN: a locked card, a challenge dated another day, a card's state the page cannot read.
await tryStep("a wrong PIN that locks the card", async () => {
  await toPin(lockable.spec());
  await confirmPin("000000");
  const m = withoutReport(await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText`, "the message"));
  check(m === C.stops.card_locked, `locked: "${m}"`);
  await checkReport("locked", null);
  check(await pinGone(), "locked: the PIN is nowhere");
  const b = await buttons();
  check(b.find((x) => x.text === C.common.back)?.disabled === false && b.find((x) => x.text === C.pin.confirm_card)?.disabled === true, `locked: 上一步 (to read the card again); 確認卡片 cannot be pressed ${JSON.stringify(b)}`);
  await screenshot("locked-3-pin");
});
/** Component windows opened for a request that was never sent (a PIN the bridge does not send). */
let unusedWindows = 0;
await tryStep("a PIN with +, % or a character that is not ASCII: not sent", async () => {
  for (const bad of ["12+456", "12%456", "１２３４５６"]) {
    await toPin(main.spec());
    const signs = componentCount("MakeSignature");
    const states = cardStateCount();
    const popups = popupCount();
    await confirmPin(bad);
    const m = await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText`, "the message");
    check(m === C.pin.pin_characters, `PIN ${JSON.stringify(bad)}: "${m}"`);
    if (bad === "12+456") await screenshot("pin-characters-3-pin");
    await sleep(500);
    unusedWindows += popupCount() - popups;
    check(componentCount("MakeSignature") === signs && cardStateCount() === states, `PIN ${JSON.stringify(bad)}: nothing sent to the card, no card-state`);
    check((await foundOnPage([bad])).length === 0, `PIN ${JSON.stringify(bad)}: nowhere on the page`);
    check((await buttons()).some((b) => b.text === C.common.back && !b.disabled), `PIN ${JSON.stringify(bad)}: 上一步 is there (to read the card again)`);
  }
});

await tryStep("a card's state the page cannot read (no platforms): stopped under the PIN field", async () => {
  await toPin(fresh.spec());
  const undo = await rewrite("*/api/v1/card-state", (b) => void delete b.platforms);
  try {
    await confirmPin(PIN);
    const m = withoutReport(await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText || null`, "the message"));
    const id = await page.text("[data-request-id]");
    check(m.startsWith(fill(C.stops.server_unreadable, { code: "malformed_response" })), `card-state without platforms: "${m}" (${id})`);
  } finally {
    await undo();
  }
  check(!(await page.eval<boolean>(`!!${step("accounts")}`)) && (await buttons()).some((b) => b.text === C.common.back && !b.disabled), "still step 3, 上一步 to read the card again; no list");
  await screenshot("state-unreadable-3-pin");
});

await tryStep("a challenge dated another day: stopped under 連線", async () => {
  // From the reading on: the page asks for the challenge before the CRL's index (#553), and signs it at step 5.
  const undo = await intercept("*/api/v1/challenges", (p) =>
    page.send("Fetch.fulfillRequest", {
      requestId: p.requestId,
      responseCode: 200,
      responseHeaders: [{ name: "Content-Type", value: "application/json" }],
      body: Buffer.from(JSON.stringify({ challenge: "2026-01-01.000G40R40M30E209185GR38E1W" })).toString("base64"),
    }),
  );
  await toPin(fresh.spec());
  await confirmPin(PIN);
  await waitAccounts();
  await typeRows({ [THREADS]: "alice" });
  await waitConfirm();
  const signs = componentCount("MakeSignature");
  await page.clickButton(C.confirm.button_declare);
  const d = await waitDoneOrMessage();
  await undo();
  check(!d.done && d.item === "server" && d.message === C.stops.date_mismatch, `challenge of another day, under 連線: "${d.message}" (${d.item})`);
  const list = await items("progress");
  check(JSON.stringify(list.map((i) => i.state)) === JSON.stringify(["halt", "", "", ""]), `in progress: 停在這裡, then nothing ${JSON.stringify(list.map((i) => i.state))}`);
  check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.read.read_again]), "再讀一次卡片 only");
  await screenshot("date-5-progress");
  await sleep(500);
  check(componentCount("MakeSignature") === signs, "no second signature");
  const reads = componentCount("GetUserCert");
  await page.clickButton(C.read.read_again);
  await waitStep("read", "再讀一次卡片: step 2");
  for (let i = 0; i < 100 && componentCount("GetUserCert") === reads; i++) await sleep(50);
  check(componentCount("GetUserCert") === reads + 1, "再讀一次卡片: the card read again");
});

// The server says the challenge expired (challenge_unknown) when the record is
// sent: the engine dropped the PIN at the second signature, so the card proof
// starts again from reading the card.
await tryStep("the challenge expired when sent (challenge_unknown): 再讀一次卡片, then the card proof again", async () => {
  await toPin(fresh.spec());
  await confirmPin(PIN);
  await waitAccounts();
  await typeRows({ [THREADS]: "alice" });
  await waitConfirm();
  const before = await recordCount();
  const undo = await intercept("*/api/v1/records", (p) =>
    page.send("Fetch.fulfillRequest", {
      requestId: p.requestId,
      responseCode: 400,
      responseHeaders: [{ name: "Content-Type", value: "application/json" }],
      body: Buffer.from(JSON.stringify({ error: "challenge_unknown" })).toString("base64"),
    }),
  );
  await page.clickButton(C.confirm.button_declare);
  const d = await waitDoneOrMessage();
  await undo();
  check(!d.done && d.item === "submit" && d.message === C.stops.challenge_expired, `the challenge expired, under 送出: "${d.message}" (${d.item})`);
  check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.read.read_again]), `the PIN dropped: 再讀一次卡片 only ${JSON.stringify(await buttonTexts())}`);
  check((await recordCount()) === before, "nothing appended");
  await screenshot("expired-5-progress");
  await watchList();
  await page.clickButton(C.read.read_again);
  const r = await page.waitFor<string>(
    `(() => { const n = [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.common.next)}); return n && !n.disabled && document.querySelector('[data-step="read"]') ? "read" : null; })()`,
    "the card read again",
    30_000,
  );
  check(r === "read", "再讀一次卡片: step 2, every item done");
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3");
  check(await pinGone(), "step 3 again: the PIN field is empty (the PIN is typed again)");
});

// In the first half: the card of it, which declares accounts.
half = "1";
// On step 3, the PIN typed again and 確認卡片 pressed again while the first
// confirmation is under way (the server slow to answer card-state).
await tryStep("確認卡片 pressed again while the card is confirmed: one signature, one card-state", async () => {
  await toPin(main.spec());
  const signs = componentCount("MakeSignature");
  const states = cardStateCount();
  const held: string[] = [];
  let holding = true;
  const undo = await intercept("*/api/v1/card-state", async (p) => {
    if (holding) held.push(p.requestId);
    else await page.send("Fetch.continueRequest", { requestId: p.requestId });
  });
  const release = async (): Promise<void> => {
    holding = false;
    for (const id of held.splice(0)) await page.send("Fetch.continueRequest", { requestId: id }).catch(() => undefined);
  };
  try {
    await confirmPin(PIN);
    for (let i = 0; i < 200 && held.length === 0; i++) await sleep(50);
    check(held.length === 1, "the first card-state is on its way, its answer held");
    const during = await page.eval<{ pin: boolean | null; button: boolean | null; back: boolean | null; working: string }>(`({
      back: [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.common.back)})?.disabled ?? null,
      pin: document.querySelector('#pin')?.disabled ?? null,
      button: [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.pin.confirm_card)})?.disabled ?? null,
      working: document.querySelector('[data-working]')?.innerText ?? "",
    })`);
    check(during.pin === true && during.button === true && during.back === true && during.working === C.pin.signing, `while the card is confirmed, the PIN field, the button and 上一步 cannot be used: ${JSON.stringify(during)}`);
    await screenshot("signing-3-pin");
    // Typed and pressed again anyway, with the keyboard and the mouse.
    await confirmPin(PIN);
    await sleep(1500);
    check(componentCount("MakeSignature") === signs + 1, `pressed again: the card was asked to sign once (${componentCount("MakeSignature") - signs} times)`);
    check(cardStateCount() === states + 1, `pressed again: one card-state (${cardStateCount() - states})`);
    check((await messageText()) === "", `pressed again: no message "${await messageText()}"`);
    await release();
    const st = await waitAccounts();
    check(st.state === "declared", `step 4 after the answer: ${st.state}`);
    await sleep(1000);
    check(componentCount("MakeSignature") === signs + 1 && cardStateCount() === states + 1, "the first confirmation, once: one signature, one card-state");
  } finally {
    await release();
    await undo();
  }
  await page.clickButton(C.common.cancel);
  await backAtTheBeginning("取消 after 確認卡片 pressed again");
});

half = "2";

/**
 * 回報問題 under a stop that is an error (card-proof.md, step 5, the request ID and stops.report): the last line of the stop's text, a link to
 * the feedback page in a new tab, with the stop's request ID after the # if it has one (`id`), and no other ID.
 */
async function checkReport(label: string, id: string | null): Promise<void> {
  const links = await page.eval<string[]>(`[...document.querySelectorAll('[data-report]')].map((a) => [a.textContent, a.getAttribute("href"), a.target, a.rel, a.nextSibling === null].join(" "))`);
  const href = id === null ? "/feedback" : `/feedback#${id}`;
  check((id === null || /^[0-9a-f]{16}$/.test(id)) && JSON.stringify(links) === JSON.stringify([`${C.stops.report} ${href} _blank noopener noreferrer true`]), `${label}: 回報問題 last, opening ${href} in a new tab, and nothing else ${JSON.stringify(links)}`);
}

/** No 回報問題 under a stop that is no error: paused, too many people (card-proof.md, step 5, the request ID and stops.report). */
async function checkNoReport(label: string): Promise<void> {
  const n = await page.eval<number>(`document.querySelectorAll('[data-report]').length`);
  check(n === 0, `${label}: no 回報問題 (${n})`);
}

/** A case that stops on step 2, before the PIN is asked: the reason under its item. */
async function stopsBeforePin(label: string, card: FakeCardSpec | null, expected: string, item: string, o: { setup?: () => Promise<() => Promise<void>>; silent?: boolean; screenshot?: string; requestId?: boolean; link?: string } = {}): Promise<void> {
  component.card = card;
  component.silent = o.silent ?? false;
  await open();
  await toRead();
  const undo = o.setup ? await o.setup() : null;
  const signs = componentCount("MakeSignature");
  const cardStates = cardStateCount();
  const r = await readCard();
  // An answer of the server the page cannot read: its request ID on the next line.
  const why = o.requestId ? r.why.split("\n")[0] : r.why;
  const idLine = o.requestId ? (r.why.split("\n")[1] ?? "") : "";
  check(!r.done && r.item === item && why === expected, `${label}: under "${item}": "${r.why}"`);
  if (o.requestId) {
    check(new RegExp("^" + fill(C.stops.request_id, { request_id: "[0-9a-f]{16}" }) + "$").test(idLine), `${label}: the request ID on the next line: "${idLine}"`);
    await checkReport(label, await page.text("[data-request-id]"));
  } else await checkReport(label, null);
  const list = await items("read");
  const at = READ_KEYS.indexOf(item);
  check(list[at]?.st === C.common.halted && list.slice(at + 1).every((i) => i.state === ""), `${label}: 停在這裡, nothing after it ${JSON.stringify(list.map((i) => i.state))}`);
  if (o.link) {
    const links = await page.eval<string[]>(`[...document.querySelectorAll('main a:not([data-report])')].map((a) => a.getAttribute("href") + " " + a.target + " " + a.rel)`);
    check(links.length === 1 && links[0] === `${o.link} _blank noopener noreferrer`, `${label}: the one link goes to ${o.link}, in a new tab ${JSON.stringify(links)}`);
  }
  if (o.screenshot) await screenshot(o.screenshot);
  await sleep(300);
  check(!(await page.eval<boolean>(`!!document.querySelector('#pin')`)), `${label}: no PIN field`);
  check(componentCount("MakeSignature") === signs, `${label}: nothing signed`);
  check(cardStateCount() === cardStates, `${label}: no card-state request`);
  check((await buttons()).some((b) => b.text === C.read.read_again && !b.disabled), `${label}: 再讀一次卡片`);
  if (undo) await undo();
  component.silent = false;
}

// Every case that stops before the PIN, each under its item.
const tests: [string, FakeCardSpec | null, string, string, Parameters<typeof stopsBeforePin>[4]?][] = [
  ["the component does not answer", main.spec(), C.stops.component_unreachable + " " + C.links.prepare, "component", { silent: true, screenshot: "stop-2-component", link: "/prepare" }],
  ["no reader", { ...main.spec(), noReader: true }, C.stops.no_reader, "reader", { screenshot: "stop-2-no-reader" }],
  ["no card", { ...main.spec(), noCard: true }, C.stops.no_card, "reader", { screenshot: "stop-2-no-card" }],
  ["no certificate on the card", { ...main.spec(), certificates: [] }, C.stops.no_certificate, "certificate", { screenshot: "stop-2-no-certificate" }],
  ["expired", expired.spec(), fill(C.stops.expired, { expiry_date: "2025-12-31" }), "check", { screenshot: "stop-2-expired" }],
  ["not yet valid", notYet.spec(), fill(C.stops.not_yet_valid, { valid_from: notYetTaiwan }), "check", { screenshot: "stop-2-not-yet-valid" }],
  ["not a citizen's primary card", foreign.spec(), C.stops.not_citizen_primary, "check", { screenshot: "stop-2-not-citizen" }],
  ["a format the circuit does not take", bigKey.spec(), C.stops.unsupported_format, "check", { screenshot: "stop-2-unsupported-format" }],
  ["two certificates that pass", { ...main.spec(), certificates: [...main.spec().certificates, ...revoked.spec().certificates] }, C.stops.two_certificates, "check", { screenshot: "stop-2-two-certificates" }],
  ["not issued by MOICA", unknownIssuer.spec(), C.stops.unknown_issuer, "check", { screenshot: "stop-2-unknown-issuer" }],
  ["revoked", revoked.spec(), C.stops.revoked, "crl", { screenshot: "stop-2-revoked" }],
  // 5 days old on the first day; the clock is `day` days ahead by now.
  ["the CRL is 5 days old", g2card.spec(), fill(C.stops.crl_stale, { crl_days: 5 + day }), "crl", { screenshot: "stop-2-crl-stale" }],
  [
    "the mirror's index has no usable CRL",
    main.spec(),
    fill(C.stops.crl_unavailable, { code: "crl_unavailable" }),
    "crl",
    {
      setup: () =>
        intercept("*/crl/index.jsonl", (p) => page.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/jsonl" }], body: "" })),
      screenshot: "stop-2-crl-unavailable",
    },
  ],
  [
    "a circuit file with other bytes",
    main.spec(),
    C.stops.artifact,
    "server",
    {
      setup: () =>
        intercept("*/circuits/card_proof_rs4096.json", (p) =>
          page.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from("{}").toString("base64") }),
        ),
      screenshot: "stop-2-artifact",
    },
  ],
  [
    "the server does not answer",
    main.spec(),
    fill(C.stops.server_unreadable, { code: "network" }),
    "server",
    { setup: () => intercept("*/api/v1/config", (p) => page.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "ConnectionFailed" })), screenshot: "stop-2-server" },
  ],
  [
    "a platform table the page cannot read (no row in the one form of a format)",
    main.spec(),
    fill(C.stops.server_unreadable, { code: "malformed_response" }),
    "server",
    { setup: () => rewrite("*/api/v1/config", (b) => void (b.platforms = b.platforms.map((p: Record<string, string>) => ({ ...p, username_format: "^[a-z]+$" })))), screenshot: "stop-2-platform-table", requestId: true },
  ],
];
for (const [label, card, expected, item, o] of tests) await tryStep(`before the PIN: ${label}`, () => stopsBeforePin(label, card, expected, item, o));

await tryStep("再讀一次卡片 reads the card again", async () => {
  component.card = { ...main.spec(), noCard: true };
  await open();
  await toRead();
  const r1 = await readCard();
  check(!r1.done && r1.item === "reader", "an empty reader first");
  check(await readListShown(), "stopped: the list stays on the screen, the reason under its item");
  component.card = main.spec();
  const r2 = await readCard(C.read.read_again);
  check(r2.done, "the card inserted, 再讀一次卡片: every item done");
  check(await readListShown(), "再讀一次卡片: the list is still on the screen");
});

// Other cards: the same account declared by two cards; answers the page cannot read, or never got.
const other = await makeCard({ serial: "0990567890abcdef1234567890abcdef" });
await tryStep("one card declares @zoe (account_cards 1): no sentence about other cards", async () => {
  component.card = fresh.spec();
  const st = await toAccounts();
  check(st.state === "never", `a new card: ${st.state}`);
  await typeRows({ [THREADS]: "zoe" });
  await waitConfirm();
  await finish({ label: "@zoe, one card", button: C.confirm.button_declare, card: [[THREADS_NAME, at("zoe")]], record: [[THREADS_NAME, at("zoe"), [K.first]]], faces: permitExpired });
});
await tryStep("a second card declares @zoe (account_cards 2): the sentence about other cards", async () => {
  component.card = other.spec();
  await toAccounts();
  await typeRows({ [EXAMPLE]: "z-1", [THREADS]: "zoe" });
  await waitConfirm();
  await finish({
    label: "@zoe, a second card",
    button: C.confirm.button_declare,
    card: [
      [EXAMPLE_NAME, "z-1"],
      [THREADS_NAME, at("zoe")],
    ],
    record: [
      [EXAMPLE_NAME, "z-1", [K.first]],
      [THREADS_NAME, at("zoe"), [K.first]],
    ],
    otherCards: [at("zoe")],
    screenshots: "other-cards",
    faces: pickForNext,
    chosenOnNext: "black-bear",
  });
});
await tryStep("the card refuses the PIN at the second signature: back to step 2 with the same sentences, nothing submitted", async () => {
  component.card = other.spec();
  await toAccounts();
  await page.clickButton(A.refresh);
  await waitConfirm();
  const records = await recordCount();
  // The card in the reader now takes another PIN (as a card changed between the two signatures): it refuses the one the page kept.
  component.card = { ...other.spec(), pin: "999999" };
  await page.clickButton(C.confirm.button_refresh);
  await waitStep("read", "the second signature, wrong PIN: back to step 2");
  const m = await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText`, "the wrong PIN's message");
  check(m === [C.read.pin_incorrect, C.read.pin_tries_2, C.read.pin_check].join("\n"), `the second signature, wrong PIN: "${m}"`);
  check(await pinGone(), "the second signature, wrong PIN: the PIN is nowhere");
  check(!(await readListShown()) && (await buttons()).some((b) => b.text === C.read.read_card && !b.disabled), "the second signature, wrong PIN: step 2 as before the card is read");
  check((await recordCount()) === records, "the second signature, wrong PIN: no record was written");
  component.card = other.spec();
});
await tryStep("the answer's kinds the page cannot read: the sentence that says so", async () => {
  component.card = other.spec();
  await toAccounts();
  await page.clickButton(A.refresh);
  await waitConfirm();
  const seen: any[] = [];
  const undo = await rewrite("*/api/v1/records", (b) => void (b.kinds = [{ platform: THREADS, kind: "renewal", username: "zoe", account_cards: 2 }]), seen);
  try {
    await finish({
      label: "kinds unreadable",
      button: C.confirm.button_refresh,
      card: [
        [EXAMPLE_NAME, "z-1"],
        [THREADS_NAME, at("zoe")],
      ],
      record: null,
      screenshots: "kinds-unreadable",
    });
  } finally {
    await undo();
  }
  check(seen.length === 1 && Array.isArray(seen[0].kinds), "the server's answer had kinds; the page got a kind it does not know");
});

await tryStep("a 201 whose body the page cannot read: a card proof done, not a failure", async () => {
  component.card = other.spec();
  await toAccounts();
  await page.clickButton(A.refresh);
  await waitConfirm();
  const undo = await rewrite("*/api/v1/records", () => ({ unexpected: true }));
  try {
    await finish({
      label: "201 unreadable",
      button: C.confirm.button_refresh,
      card: [
        [EXAMPLE_NAME, "z-1"],
        [THREADS_NAME, at("zoe")],
      ],
      record: null,
      unnumbered: true,
      screenshots: "unreadable-201",
    });
  } finally {
    await undo();
  }
});

await tryStep("the answer to the submission lost, the record appended: 再試一次 gets challenge_used, the card's state shows the list (the real server)", async () => {
  component.card = fresh.spec();
  await toAccounts();
  await page.clickButton(A.refresh);
  await waitConfirm();
  const before = await recordCount();
  previewsAtSubmission = previewsInAll();
  const states = cardStateCount();
  // The first submission reaches the server; its answer is dropped on the way back.
  let dropped = false;
  const undo = await intercept(
    "*/api/v1/records",
    async (p) => {
      if (!dropped) {
        dropped = true;
        await page.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "ConnectionReset" });
      } else await page.send("Fetch.continueRequest", { requestId: p.requestId });
    },
    "Response",
  );
  try {
    await page.clickButton(C.confirm.button_refresh);
    const d1 = await waitDoneOrMessage();
    check(d1.item === "submit" && d1.message === C.stops.submit_failed, `the answer lost: "${d1.message}" under ${d1.item}`);
    check((await recordCount()) === before + 1, "the server appended the record all the same");
    await page.clickButton(C.progress.retry);
    const d = await waitDoneOrMessage();
    const challengeUsed = browser.responses.some((r) => r.url.endsWith("/api/v1/records") && r.status === 400) && refused("challenge_used");
    check(challengeUsed, "the resubmission was answered challenge_used");
    check(cardStateCount() === states + 1, "the card's state asked again");
    // What the server recorded on each platform is not known on this path: the sentence of an answer not read.
    checkDone({ label: "found in the card's state", card: [[THREADS_NAME, at("zoe")]], record: null, unnumbered: true }, d.done ? await doneSeen({ shots: "challenge-used" }) : null, d.message);
    check((await recordCount()) === before + 1, "one record, not two");
  } finally {
    await undo();
  }
});

// The card's state says the account is @zoe.tw (changed on its way): step 5 says @zoe.tw is withdrawn, the proof log
// records @zoe. With everything withdrawn there is no island proof to say it on: one screen does, then the card's page.
await tryStep("everything withdrawn, recorded otherwise than step 5 said: one screen says so, then the card's page", async () => {
  component.card = fresh.spec();
  const undo = await rewrite("*/api/v1/card-state", (b) => {
    b.platforms.threads.current = "zoe.tw";
    b.platforms.threads.last_declared = "zoe.tw";
  });
  try {
    await toAccounts();
  } finally {
    await undo();
  }
  await typeRows({ [THREADS]: "" });
  await waitConfirm();
  await finish({
    label: "withdrawn otherwise",
    button: C.confirm.button_withdraw_all,
    card: [],
    record: [[THREADS_NAME, at("zoe"), [K.withdraw]]],
    mismatch: [THREADS],
    screenshots: "withdraw-mismatch",
  });
});

// The server's table with Threads only (the first release's), and a card with no account
// elsewhere: steps 4, 5 and 7 speak of one platform, by its name. (Step 1 of this build still
// speaks of more than one: it goes by the platforms the build knows, test-example and threads;
// the production build's step 1 is checked last.) One card, from its first declaration to
// everything withdrawn, each by the button step 4 has for it: 下一步 with the field filled,
// 更新島民證明, 改成別的帳號, 停用 @… 的島民證明.
const single = await makeCard({ serial: "0a90567890abcdef1234567890abcdef" });
/** Steps 1 to 4 with the server's table cut to Threads on its way to the page. */
async function toAccountsThreadsOnly(o: { screenshots?: string; seen?: unknown[]; beforePin?: () => Promise<void> } = {}): Promise<AccountsSeen> {
  const undo = await rewrite("*/api/v1/config", (b) => void (b.platforms = b.platforms.filter((p: { platform: string }) => p.platform === THREADS)), o.seen);
  try {
    return await toAccounts({ screenshots: o.screenshots, beforePin: o.beforePin });
  } finally {
    await undo();
  }
}

await tryStep("Threads only: a first declaration (the field alone)", async () => {
  component.card = single.spec();
  const seenConfig: unknown[] = [];
  const st = await toAccountsThreadsOnly({ screenshots: "single", seen: seenConfig });
  check(seenConfig.length === 2, `the config was read by step 1 and step 2, and changed on its way (${seenConfig.length})`);
  check(st.state === "never" && st.mode === "fill", `a new card: ${st.state} ${st.mode}`);
  // The field alone: no line under it, no rules of switching, nothing about who owns the account.
  checkRows("one platform", st.rows, { [THREADS]: [THREADS_NAME, "", []] });
  check(st.title === "你的 Threads 帳號" && st.title === fill(A.title_single, { platform: THREADS_NAME }), `step 4, one platform: the title "${st.title}"`);
  check(JSON.stringify(st.lead) === JSON.stringify([A.none_yet, "填上你的 Threads 帳號。"]), `step 4, one platform: ${JSON.stringify(st.lead)}`);
  check(
    !st.main.includes(A.switches_limited) && !st.main.includes(A.one_per_platform) && !st.main.includes(A.fill_one),
    "step 4, one platform, a first declaration: no rules of switching, not the sentences of more than one",
  );
  check(st.main.includes(fill(A.preview_note_single, { platform: THREADS_NAME })), "step 4, one platform: the preview, with the switches a typo costs");
  check((await page.eval<string>("document.title")) === "你的 Threads 帳號", "step 4, one platform: the page's title");
  check(JSON.stringify(st.buttons) === JSON.stringify([A.preview, C.common.next, C.common.cancel]), `step 4, one platform: the buttons ${JSON.stringify(st.buttons)}`);
  await screenshot("single-4-accounts");
  // The longest account, of the widest letters: on one line, inside the frame, at each width.
  const longest = "w".repeat(30);
  await typeRows({ [THREADS]: longest });
  checkConfirm("one platform, 30 letters", await waitConfirm(), [[THREADS, THREADS_NAME, at(longest), [K.first]]], C.app_sign.button_publish_proof, THREADS_NAME);
  try {
    for (const width of [1280, 390, 320]) {
      await page.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 1000 });
      await sleep(300);
      const fits = await page.eval<{ words: number; frame: number; lines: number; page: number }>(`(() => {
        const e = document.querySelector("[data-framed-account]");
        const range = document.createRange();
        range.selectNodeContents(e);
        const words = range.getBoundingClientRect();
        const frame = document.querySelector("[data-record]").getBoundingClientRect();
        return { words: words.right, frame: frame.right, lines: range.getClientRects().length, page: document.documentElement.scrollWidth - innerWidth };
      })()`);
      check(fits.words <= fits.frame - 18 && fits.lines === 1 && fits.page <= 0, `step 5, an account of 30 letters, ${width} wide: on one line inside the frame ${JSON.stringify(fits)}`);
      await screenshot(`single-5-confirm-longest-${width}`);
    }
  } finally {
    await page.send("Emulation.clearDeviceMetricsOverride");
  }
  await page.clickButton(C.common.back);
  await waitAccounts();
  await typeRows({ [THREADS]: "yui" });
  const c = await waitConfirm();
  checkConfirm("one platform", c, [[THREADS, THREADS_NAME, at("yui"), [K.first]]], C.app_sign.button_publish_proof, THREADS_NAME);
  check(c.intro === "按下後，會公開下列資訊：", `step 5, one platform: "${c.intro}"`);
  check(c.said === "有人用一張自然人憑證，\n表示這個 Threads 帳號是台灣人", `step 5, one platform: "${c.said}"`);
  check(c.buttons.includes("公開島民證明"), `step 5, one platform: the button ${JSON.stringify(c.buttons)}`);
  await screenshotConfirm("single-5-confirm");
  await finish({
    label: "one platform",
    button: C.app_sign.button_publish_proof,
    card: [[THREADS_NAME, at("yui")]],
    record: [[THREADS_NAME, at("yui"), [K.first]]],
    single: THREADS_NAME,
    screenshots: "single",
    last: async () => {
      // The words of design/copy/card-proof.md, putting it on the profile, as written there.
      const hangTitle = await page.text("[data-step=\"hang\"] h1");
      check(hangTitle === "放到 Threads 個人檔案", `step 7, one platform: the heading "${hangTitle}"`);
      check((await page.text("[data-why-hang]")) === "把連結貼到個人檔案，大家就看得到。", `step 7, one platform: "${await page.text("[data-why-hang]")}"`);
      check((await page.text("[data-paste-steps]")) === "在個人檔案按「編輯個人檔案」、「連結」、「新增連結」，在「網址」貼上剛才複製的連結，再按 Threads 上的「完成」。", "step 7: the second thing in one sentence");
      check(!(await page.text()).includes("如果你換了新的自然人憑證"), "step 7: no sentence of a new card (#739)");
      check((await page.eval<string>("document.title")) === "放到 Threads 個人檔案", "step 7: the page's title");
    },
  });
});

await tryStep("Threads only: step 5's button before midnight, the challenge after it: the component's window closed unused, the new date, then the record has it (#1031)", async () => {
  // The first signature is made 17 s before midnight; the wait for the second (IDLE_MS) ends as long after it.
  await toAccountsThreadsOnly({ beforePin: () => pageAtMidnight(day, -17_000) });
  await page.clickButton(A.refresh);
  const want: [string, string, string, string[]][] = [[THREADS, THREADS_NAME, at("yui"), [K.unchanged]]];
  checkConfirm("the challenge over midnight, before", await waitConfirm(), want, C.confirm.button_refresh, THREADS_NAME);
  const signs = componentCount("MakeSignature");
  const records = await recordCount();
  const opened = windows.opened;
  const tabs = await tabsOpen();
  const last = day;
  await nextPagesOn(day + 1);
  const loaded = popupCount();
  const undo = await intercept("*/api/v1/challenges", async (p) => {
    // Once the window has loaded: it is counted at the end.
    for (let i = 0; i < 50 && popupCount() === loaded; i++) await sleep(100);
    await pageAtMidnight(last, 500);
    await page.send("Fetch.continueRequest", { requestId: p.requestId });
  });
  try {
    await page.clickButton(C.confirm.button_refresh);
    await page.waitFor(`document.querySelector('[data-step="confirm"] [data-message]')?.innerText || null`, "the challenge over midnight: the sentence", 10_000);
  } finally {
    await undo();
  }
  check((await messageText()) === C.confirm.new_day, `the challenge over midnight: "${await messageText()}"`);
  checkConfirm("the challenge over midnight, after", await waitConfirm(), want, C.confirm.button_refresh, THREADS_NAME);
  // Closed a few milliseconds after it opened: looked at again by the page, as at step 5 with too many people.
  await sleep(Math.max(...CLOSE_AGAIN_MS) + 500);
  check(windows.opened === opened + 1 && (await tabsOpen()) === tabs, `the challenge over midnight: the window opened was closed (${windows.opened - opened} opened; ${tabs} tabs before, ${await tabsOpen()} after)`);
  check(componentCount("MakeSignature") === signs && (await recordCount()) === records, "the challenge over midnight: no second signature, nothing recorded");
  await finish({ label: "one platform, the challenge over midnight", button: C.confirm.button_refresh, card: [[THREADS_NAME, at("yui")]], record: [[THREADS_NAME, at("yui"), [K.unchanged]]], single: THREADS_NAME });
});

await tryStep("Threads only: step 5 before midnight, its button after it: the new date first, then the record has it (#1031)", async () => {
  const st = await toAccountsThreadsOnly({ beforePin: () => pageAtMidnight(day, -17_000) });
  checkDeclared("one platform, before midnight", st, [["", at("yui")]], 0);
  await page.clickButton(A.refresh);
  const want: [string, string, string, string[]][] = [[THREADS, THREADS_NAME, at("yui"), [K.unchanged]]];
  const before = await waitConfirm();
  checkConfirm("before midnight", before, want, C.confirm.button_refresh, THREADS_NAME);
  const signs = componentCount("MakeSignature");
  const challenges = challengeCount();
  const records = await recordCount();
  const windowsBefore = windows.opened;
  const last = day;
  await nextPagesOn(day + 1);
  await pageAtMidnight(last, 500);
  await page.clickButton(C.confirm.button_refresh);
  await page.waitFor(`document.querySelector('[data-step="confirm"] [data-message]')?.innerText || null`, "after midnight: the sentence", 10_000);
  check((await messageText()) === "已經過了午夜，簽署日期換成今天。請再確認一次。", `after midnight: "${await messageText()}"`);
  // The same screen, dated the new day (checkConfirm reads the test's day).
  const after = await waitConfirm();
  checkConfirm("after midnight", after, want, C.confirm.button_refresh, THREADS_NAME);
  check(before.facts[0]?.[1] === dayOf(last) && after.facts[0]?.[1] === dayOf(last + 1), `the date in the frame: ${before.facts[0]?.[1]}, then ${after.facts[0]?.[1]}`);
  check(componentCount("MakeSignature") === signs && challengeCount() === challenges && (await recordCount()) === records, "after midnight: no second signature, no challenge, nothing recorded");
  check(windows.opened === windowsBefore, "after midnight: no window of the component was opened");
  await screenshot("single-5-confirm-midnight");
  await finish({ label: "one platform, after midnight", button: C.confirm.button_refresh, card: [[THREADS_NAME, at("yui")]], record: [[THREADS_NAME, at("yui"), [K.unchanged]]], single: THREADS_NAME });
});

await tryStep("Threads only, declared: 更新島民證明 (the list as it is), 上一步 and again", async () => {
  await setDay(day + 1);
  const st = await toAccountsThreadsOnly();
  checkDeclared("one platform, declared yesterday", st, [["", at("yui")]], 1);
  check(st.title === "你的 Threads 帳號", `one platform, declared: the title "${st.title}"`);
  await page.eval(`document.activeElement?.blur()`);
  await screenshot("single-4-accounts-existing");
  const signs = componentCount("MakeSignature");
  await page.clickButton(A.refresh);
  const want: [string, string, string, string[]][] = [[THREADS, THREADS_NAME, at("yui"), [K.unchanged]]];
  checkConfirm("one platform, 更新島民證明", await waitConfirm(), want, C.confirm.button_refresh, THREADS_NAME);
  check(C.confirm.button_refresh === A.refresh, "step 5's button is step 4's word: 更新島民證明");
  await screenshotConfirm("single-5-confirm-refresh");
  await page.clickButton(C.common.back);
  checkDeclared("上一步 from 更新島民證明", await waitAccounts(), [["", at("yui")]], 1);
  await page.clickButton(A.refresh);
  checkConfirm("one platform, 更新島民證明 again", await waitConfirm(), want, C.confirm.button_refresh, THREADS_NAME);
  check(componentCount("MakeSignature") === signs, "back and forth: nothing signed");
  await finish({ label: "one platform, 更新島民證明", button: C.confirm.button_refresh, card: [[THREADS_NAME, at("yui")]], record: [[THREADS_NAME, at("yui"), [K.unchanged]]], single: THREADS_NAME, screenshots: "single-refresh", faces: changeFace });
});

await tryStep("Threads only: 改成別的帳號 (@yui to @yui.tw): the limit said only then; 上一步; an empty field; 上一步", async () => {
  const st = await toAccountsThreadsOnly();
  checkDeclared("one platform, declared today", st, [["", at("yui")]], 0);
  await page.clickButton(A.switch);
  const sw = await waitAccounts();
  check(sw.mode === "switch" && sw.title === "你的 Threads 帳號", `改成別的帳號: ${sw.mode} "${sw.title}"`);
  check(JSON.stringify(sw.lead) === JSON.stringify([fill(A.declared_inline, { account: at("yui") })]), `改成別的帳號: ${JSON.stringify(sw.lead)}`);
  checkRows("改成別的帳號", sw.rows, { [THREADS]: [THREADS_NAME, "", []] });
  const lines = await page.eval<string[]>(`[...document.querySelectorAll('[data-switch-lines] p')].map((e) => e.innerText)`);
  check(JSON.stringify(lines) === JSON.stringify([fill(A.switch_effect, { account: at("yui") }) + fill(A.switch_limit, { switches_left: 4 }), fill(A.preview_note_single_counted, { platform: THREADS_NAME })]), `改成別的帳號: what it does, the switches left after it ${JSON.stringify(lines)}`);
  check(JSON.stringify(sw.buttons) === JSON.stringify([A.preview, C.common.back, C.common.next, C.common.cancel]), `改成別的帳號: the buttons ${JSON.stringify(sw.buttons)}`);
  await page.eval(`document.activeElement?.blur()`);
  await screenshot("single-4-accounts-switch");
  // An empty field: nowhere (withdrawing is the other button).
  await page.clickButton(C.common.next);
  const why = (await rowsOnScreen()).find((r) => r.platform === THREADS)?.why;
  check(why === A.need_one && (await page.eval<boolean>(`!!${step("accounts")}`)), `改成別的帳號, empty: "${why}"`);
  // 上一步: back to what the card declares.
  await page.clickButton(C.common.back);
  checkDeclared("上一步", await waitAccounts(), [["", at("yui")]], 0);
  await page.clickButton(A.switch);
  await waitAccounts();
  await typeRows({ [THREADS]: "yui.tw" });
  const want: [string, string, string, string[]][] = [[THREADS, THREADS_NAME, at("yui.tw"), [fill(K.switch, { previous: at("yui") }), fill(C.confirm.uses_switch, { switches_left: 4 })]]];
  const switchButton = fill(C.confirm.button_switch, { account: at("yui.tw") });
  checkConfirm("one platform, a switch", await waitConfirm(), want, switchButton, THREADS_NAME);
  await screenshotConfirm("single-5-confirm-switch");
  await page.clickButton(C.common.back);
  const again = await waitAccounts();
  check(again.mode === "switch" && again.rows[0]?.value === "yui.tw", `上一步: 改成別的帳號 with what was typed (${again.mode}, ${again.rows[0]?.value})`);
  await page.clickButton(C.common.next);
  checkConfirm("one platform, a switch again", await waitConfirm(), want, switchButton, THREADS_NAME);
  await finish({
    label: "one platform, 改成別的帳號",
    button: switchButton,
    card: [[THREADS_NAME, at("yui.tw")]],
    record: [[THREADS_NAME, at("yui.tw"), [fill(K.switch, { previous: at("yui") })]]],
    single: THREADS_NAME,
    screenshots: "single-switch",
  });
});

await tryStep("Threads only: 停用 @yui.tw 的島民證明; the next day, the field again with what was withdrawn under it", async () => {
  const st = await toAccountsThreadsOnly();
  checkDeclared("one platform, switched today", st, [["", at("yui.tw")]], 0);
  const withdraw = fill(A.withdraw, { account: at("yui.tw") });
  await page.clickButton(withdraw);
  const button = fill(C.confirm.button_withdraw, { account: at("yui.tw") });
  check(button === withdraw, "step 5's button is step 4's words: 停用 @yui.tw 的島民證明");
  checkConfirm("one platform, withdrawn", await waitConfirm(), [[THREADS, THREADS_NAME, at("yui.tw"), [K.withdraw]]], button, THREADS_NAME);
  await screenshotConfirm("single-5-confirm-withdraw");
  const submissions: Record<string, unknown>[] = [];
  await finish({ label: "one platform, 收回", button, card: [], record: [[THREADS_NAME, at("yui.tw"), [K.withdraw]]], single: THREADS_NAME, submissions, screenshots: "single-withdraw" });
  check(JSON.stringify(submissions.map((s) => s.accounts)) === JSON.stringify([[]]), `收回: the list sent is empty ${JSON.stringify(submissions.map((s) => s.accounts))}`);
  // 3 records today: the next day, step 4 as for a first declaration, with what was withdrawn and the switches left.
  await setDay(day + 1);
  const none = await toAccountsThreadsOnly();
  check(none.state === "nothing" && none.mode === "fill", `everything withdrawn: ${none.state} ${none.mode}`);
  check(JSON.stringify(none.lead) === JSON.stringify([A.nothing_now, "填上你的 Threads 帳號。"]), `everything withdrawn: ${JSON.stringify(none.lead)}`);
  checkRows("one platform, withdrawn", none.rows, { [THREADS]: [THREADS_NAME, "", [fill(A.row_withdrawn, { last_declared: at("yui.tw") }), count(1)]] });
  await screenshot("single-4-accounts-nothing");
  await page.clickButton(C.common.cancel);
  await waitStep("before", "step 1, after 取消");
});
// The maintainer stops taking card proofs (CARD_PROOFS_PAUSED, #105) and resumes ---------

const pausedCard = await makeCard({ serial: "0b90567890abcdef1234567890abcdef" });
/** Card proofs stopped or taken: the Worker's setting, laid over wrangler.jsonc's (`setSettings`). */
const setPaused = (paused: boolean | "proof_untrusted") => worker.setSettings(paused ? { CARD_PROOFS_PAUSED: paused === true ? "true" : paused } : {});

const pauseCopy = readFileSync(new URL("../../../design/copy/card-proof.md", import.meta.url), "utf8")
  .split("### 停止收過卡時")[1]!
  .split("### 人太多的時候")[0]!;
const [, ordinaryPause, , proofIncident] = pauseCopy.split("```").map((block) => block.trim());

await tryStep("card proofs stopped: step 1 says so before a card is read; stopped on the way, under the server's item; resumed, a card proof is made", async () => {
  component.card = pausedCard.spec();
  try {
    // Stopped before the page opens: step 1 asks config, and its sentence takes the place of 下一步.
    await setPaused(true);
    const reads = componentCount();
    await open();
    await page.waitFor(`document.querySelector('[data-paused]') || null`, "step 1 says card proofs are stopped", 15_000);
    check((await page.text("[data-paused]")) === ordinaryPause, `step 1, stopped: "${await page.text("[data-paused]")}"`);
    check(!(await buttonTexts()).includes(C.common.next), `step 1, stopped: no 下一步 ${JSON.stringify(await buttonTexts())}`);
    check(componentCount() === reads, "step 1, stopped: nothing asked of the component");
    await screenshot("paused-1-before");

    await setPaused("proof_untrusted");
    await open();
    await page.waitFor(`document.querySelector('[data-paused]') || null`, "step 1 says existing proofs may be affected", 15_000);
    check((await page.text("[data-paused]")) === proofIncident, "step 1 shows the proof incident sentence");
    check(!(await buttonTexts()).includes(C.common.next) && componentCount() === reads, "proof incident: no 下一步 and no component request");
    await screenshot("paused-1-before-proof-untrusted");

    // Stopped after step 1 said nothing, before 下一步: 下一步 asks config again (the start, #32) and step 1 says so, before a card is read.
    await setPaused(false);
    await open();
    await page.waitFor(`[...document.querySelectorAll('main button')].some((b) => b.textContent === ${JSON.stringify(C.common.next)}) || null`, "step 1 not stopped: 下一步");
    check(!(await page.eval<boolean>(`!!document.querySelector('[data-paused]')`)), "step 1, taken: no sentence of a stop");
    await setPaused("proof_untrusted");
    await page.clickButton(C.common.next);
    await page.waitFor(`document.querySelector('[data-paused]') || null`, "step 1 says card proofs are stopped, after 下一步", 15_000);
    check((await page.text("[data-paused]")) === proofIncident, "the marked config also shows the proof incident sentence");
    check((await page.eval<string>(`document.querySelector('[data-step]')?.dataset.step`)) === "before" && componentCount() === reads, "下一步 pressed, stopped by then: still step 1, nothing asked of the component");

    // Stopped after the start: step 2 asks config again and stops under 連線, before the PIN.
    await setPaused(false);
    await open();
    await page.waitFor(`[...document.querySelectorAll('main button')].some((b) => b.textContent === ${JSON.stringify(C.common.next)}) || null`, "step 1 not stopped: 下一步");
    await page.clickButton(C.common.next);
    await waitStep("read", "step 2");
    await setPaused("proof_untrusted");
    const r = await readCard();
    check(!r.done && r.item === "server" && r.why === C.stops.paused_proof_untrusted, `step 2, stopped on the way: under 連線 "${r.why}" (${r.item})`);
    await checkNoReport("paused");
    check((await buttonTexts()).includes(C.read.read_again), `step 2, stopped: 再讀一次卡片, as every stop of step 2 ${JSON.stringify(await buttonTexts())}`);
    check(!(await page.eval<boolean>(`!!document.querySelector('#pin')`)), "step 2, stopped: no PIN field");
    await screenshot("paused-2-read");

    // Stopped between step 4 and the last click: no challenge, its sentence under 連線, 回到開頭 only. The
    // challenge the reading asks for (#553) is turned away, so that step 5 asks for its own.
    await setPaused(false);
    const early = await tooManyOn("*/api/v1/challenges", 503, "busy");
    try {
      await toAccounts();
    } finally {
      await early.undo();
    }
    check(early.answered() === 1, "the reading asked for a challenge, and was turned away");
    await typeRows({ [THREADS]: "pia" });
    await waitConfirm();
    await setPaused("proof_untrusted");
    const signs = componentCount("MakeSignature");
    const records = await recordCount();
    await page.clickButton(C.confirm.button_declare);
    const d = await waitDoneOrMessage();
    check(!d.done && d.item === "server" && d.message.startsWith(C.stops.paused_proof_untrusted), `step 5, stopped: under 連線 "${d.message}" (${d.item})`);
    check(!d.message.includes(C.stops.paused), "step 5 omits the invitation to come back later");
    await checkNoReport("paused");
    check(JSON.stringify(await buttonTexts()) === JSON.stringify([A.restart]), `step 5, stopped: 回到開頭 only ${JSON.stringify(await buttonTexts())}`);
    check(refused("paused") && componentCount("MakeSignature") === signs && (await recordCount()) === records, "step 5, stopped: the server answered paused; no second signature, nothing recorded");
    await screenshot("paused-5-progress");
    await page.clickButton(A.restart);
    await waitStep("before", "回到開頭");

    // Resumed: a card proof is made as ever.
    await setPaused(false);
    await toAccounts();
    await typeRows({ [THREADS]: "pia" });
    await waitConfirm();
    await page.clickButton(C.confirm.button_declare);
    const ok = await waitDoneOrMessage();
    check(ok.done && (await recordCount()) === records + 1, `resumed: the card proof is made, one record more (${ok.message})`);
  } finally {
    await setPaused(false);
  }
});

// Too many people (ADR-0026, #32) ---------------------------------------------------

/** Answers the paused request `p` (Fetch.requestPaused) as the Worker answers one it turns away as too many. */
async function tooMany(p: { requestId: string }, status: 429 | 503, code: "rate_limited" | "busy"): Promise<void> {
  await page.send("Fetch.fulfillRequest", {
    requestId: p.requestId,
    responseCode: status,
    responseHeaders: [
      { name: "Content-Type", value: "application/json" },
      { name: "Cache-Control", value: "no-store" },
      { name: "Retry-After", value: "60" },
    ],
    body: Buffer.from(JSON.stringify({ error: code })).toString("base64"),
  });
}

/**
 * The next `n` requests the page sends to `pattern` answered here as the server answers too many people:
 * `status`, `{"error":code}`, `Retry-After: 60`; the ones after go on to the Worker. `answered()` counts them.
 */
async function tooManyOn(pattern: string, status: 429 | 503, code: "rate_limited" | "busy", n = 1, counts?: Record<string, unknown>[]): Promise<{ undo: () => Promise<void>; answered: () => number }> {
  let answered = 0;
  // With `counts`: every request of the API is seen (one pattern a page), the counts' bodies kept, and only `pattern`'s turned away.
  const part = pattern.replaceAll("*", "");
  const undo = await intercept(counts ? "*/api/v1/*" : pattern, async (p) => {
    const url: string = p.request.url;
    if (counts && url.endsWith("/api/v1/counts") && typeof p.request.postData === "string") counts.push(JSON.parse(p.request.postData));
    if (answered < n && (!counts || url.includes(part))) {
      answered++;
      await tooMany(p, status, code);
    } else await page.send("Fetch.continueRequest", { requestId: p.requestId });
  });
  return { undo, answered: () => answered };
}

const busyCards = { start: await makeCard({ serial: "0b90567890abcdef1234567890abcd01" }), records: await makeCard({ serial: "0b90567890abcdef1234567890abcd02" }), overloaded: await makeCard({ serial: "0b90567890abcdef1234567890abcd03" }) };

await tryStep("too many people: the start turned away before a card is read; the reading's config turned away goes on; card state and challenge asked again with 再試一次, the card not read again", async () => {
  component.card = busyCards.start.spec();
  // The start: config?start answered busy (503), then rate limited (429). Step 1 says so above 下一步, which stays.
  await open();
  await page.waitFor(`[...document.querySelectorAll('main button')].some((b) => b.textContent === ${JSON.stringify(C.common.next)}) || null`, "step 1: 下一步");
  const reads = componentCount();
  for (const [status, code] of [[503, "busy"], [429, "rate_limited"]] as const) {
    const counted: Record<string, unknown>[] = [];
    const start = await tooManyOn("*/api/v1/config?start*", status, code, 1, counted);
    try {
      await page.clickButton(C.common.next);
      await page.waitFor(`document.querySelector('[data-busy]') || null`, `step 1: too many people (${status})`, 15_000);
      check(start.answered() === 1, `step 1: 下一步 asked config with the mark of a start (${status})`);
      check((await page.text("[data-busy]")) === C.before.busy, `step 1, ${status} ${code}: "${await page.text("[data-busy]")}"`);
      check((await page.eval<string>(`document.querySelector('[data-step]')?.dataset.step`)) === "before" && (await buttonTexts()).includes(C.common.next), `step 1, ${status}: still step 1, 下一步 there to press again`);
      check(componentCount() === reads, `step 1, ${status}: nothing asked of the component, no window of it opened`);
      // The counts are told, as a retry: step 1 stays (spec/counts.md, "Reasons").
      await new Promise((r) => setTimeout(r, 300));
      const told = counted.filter((c) => c.event !== "step").map((c) => `${String(c.event)} ${String(c.reason)}`);
      check(JSON.stringify(told) === JSON.stringify([`retry server_${code}`]), `step 1, ${status}: one count, a retry with server_${code} (${JSON.stringify(told)})`);
      if (status === 503) await screenshot("busy-1-before");
    } finally {
      await start.undo();
    }
  }

  // Let through; the config the reading asks (without the mark) rate limited: the card proof goes on with the start's. The
  // challenge the reading asks for (#553) rate limited too: that is no stop, and step 5 asks for its own (below).
  let configs = 0;
  let challenges = 0;
  const reading = await intercept("*/api/v1/*", async (p) => {
    const url: string = p.request.url;
    if (url.endsWith("/api/v1/config") && configs < 5) {
      configs++;
      await tooMany(p, 429, "rate_limited");
    } else if (url.endsWith("/api/v1/challenges") && challenges < 1) {
      challenges++;
      await tooMany(p, 429, "rate_limited");
    } else await page.send("Fetch.continueRequest", { requestId: p.requestId });
  });
  try {
    await page.clickButton(C.common.next);
    await waitStep("read", "step 2");
    check(!(await page.eval<boolean>(`!!document.querySelector('[data-busy]')`)), "step 2: no sentence of too many people");
    const r = await readCard();
    check(configs >= 1, `step 2: the reading asked config without the mark, and was turned away (${configs})`);
    check(challenges === 1, "step 2: the reading asked for a challenge, and was turned away");
    check(r.done, `step 2: the card read, every item done, on the start's config (${r.item} ${r.why})`);
  } finally {
    await reading();
  }

  // The card's state turned away as busy: 再試一次 under the PIN field asks it again, nothing signed again.
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3");
  const state = await tooManyOn("*/api/v1/card-state", 503, "busy");
  try {
    const signs = componentCount("MakeSignature");
    await confirmPin(PIN);
    await page.waitFor(`document.querySelector('[data-retry]') || null`, "step 3: 再試一次", 30_000);
    const m = await page.text("[data-message]");
    check(m.startsWith(C.stops.too_many), `step 3, card state busy: "${m}"`);
    await checkNoReport("too many");
    check(componentCount("MakeSignature") === signs + 1 && (await pinGone()), "step 3, card state busy: the card signed once, the PIN is nowhere on the page");
    await screenshot("busy-3-pin");
    await page.clickButton(C.progress.retry);
    await waitAccounts();
    check(state.answered() === 1 && componentCount("MakeSignature") === signs + 1, "step 3, 再試一次: the card's state asked again, step 4, nothing signed again");
  } finally {
    await state.undo();
  }

  // The challenge rate limited: under 連線, 回到上一步 and 再試一次; 再試一次 asks again, the card signs, no PIN typed.
  await typeRows({ [THREADS]: "qin" });
  await waitConfirm();
  const challenge = await tooManyOn("*/api/v1/challenges", 429, "rate_limited");
  try {
    const signs = componentCount("MakeSignature");
    const records = await recordCount();
    await page.clickButton(C.confirm.button_declare);
    const d = await waitDoneOrMessage();
    check(!d.done && d.item === "server" && d.message.startsWith(C.stops.too_many), `step 5, challenge rate limited: under 連線 "${d.message}" (${d.item})`);
    await checkNoReport("too many");
    check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.progress.back, C.progress.retry]), `step 5, challenge rate limited: 回到上一步 and 再試一次 ${JSON.stringify(await buttonTexts())}`);
    check(componentCount("MakeSignature") === signs, "step 5, challenge rate limited: no second signature");
    await screenshot("busy-5-challenge");
    // The window opened for the second signature was closed unused, a few milliseconds after it opened (the challenge was
    // turned away at once): Chrome may keep such a window, and the page closes it again on its schedule (CLOSE_AGAIN_MS).
    // 再試一次 is pressed after the last of those looks, as a cardholder reading the message would.
    await new Promise((r) => setTimeout(r, Math.max(...CLOSE_AGAIN_MS) + 500));
    await page.clickButton(C.progress.retry);
    const ok = await waitDoneOrMessage();
    check(ok.done && (await recordCount()) === records + 1 && componentCount("MakeSignature") === signs + 1, `step 5, 再試一次: a challenge, the second signature, one record more (${ok.message})`);
  } finally {
    await challenge.undo();
  }
});

await tryStep("too many people at the submission: 再試一次 sends the same record again", async () => {
  component.card = busyCards.records.spec();
  await toAccounts();
  await typeRows({ [THREADS]: "ren" });
  await waitConfirm();
  const records = await recordCount();
  const submit = await tooManyOn("*/api/v1/records", 503, "busy");
  try {
    await page.clickButton(C.confirm.button_declare);
    const d = await waitDoneOrMessage();
    check(!d.done && d.item === "submit" && d.message.startsWith(C.stops.too_many), `the submission busy: under 送出 "${d.message}" (${d.item})`);
    await checkNoReport("too many");
    check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.read.read_again, C.progress.retry]), `the submission busy: 再讀一次卡片 and 再試一次 ${JSON.stringify(await buttonTexts())}`);
    const signs = componentCount("MakeSignature");
    await page.clickButton(C.progress.retry);
    const ok = await waitDoneOrMessage();
    check(ok.done && (await recordCount()) === records + 1 && componentCount("MakeSignature") === signs, `再試一次: the same record, one record more, nothing signed again (${ok.message})`);
  } finally {
    await submit.undo();
  }
});

await tryStep("the proof log overloaded (the Worker's own 503 busy): the screen of too many people; 再試一次 once it is not", async () => {
  component.card = busyCards.overloaded.spec();
  // The challenge the reading asks for (#553) is turned away, so that step 5 asks for its own, which the proof log refuses.
  const early = await tooManyOn("*/api/v1/challenges", 503, "busy");
  try {
    await toAccounts();
  } finally {
    await early.undo();
  }
  check(early.answered() === 1, "overloaded: the reading asked for a challenge, and was turned away");
  await typeRows({ [THREADS]: "sol" });
  await waitConfirm();
  const records = await recordCount();
  await worker.overloadProofLog(true);
  try {
    await page.clickButton(C.confirm.button_declare);
    const d = await waitDoneOrMessage();
    check(!d.done && d.item === "server" && d.message.startsWith(C.stops.too_many) && refused("busy"), `overloaded: as when rate limited, under 連線 "${d.message}" (${d.item})`);
    await checkNoReport("too many");
    check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.progress.back, C.progress.retry]), `overloaded: 回到上一步 and 再試一次 ${JSON.stringify(await buttonTexts())}`);
  } finally {
    await worker.overloadProofLog(false);
  }
  await page.clickButton(C.progress.retry);
  const ok = await waitDoneOrMessage();
  check(ok.done && (await recordCount()) === records + 1, `no longer overloaded: 再試一次 makes the card proof (${ok.message})`);
});

// 6. Storage, connections, policy ---------------------------------------------

half = "both";
await tryStep("storage", async () => {
  const st = await page.eval<any>(`(async () => ({
    local: Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).map((k) => [k, localStorage.getItem(k)])),
    session: sessionStorage.length,
    idb: (await indexedDB.databases()).map((d) => d.name),
    caches: await caches.keys(),
    cookies: document.cookie,
  }))()`);
  check(
    /^[0-9a-f]{32}\.\d{4}-\d{2}-\d{2}$/.test(String(st.local[DEVICE_ID_KEY])) && JSON.stringify({ ...st.local, [DEVICE_ID_KEY]: undefined }) === JSON.stringify({ [STORAGE_KEY_PREFIX + "G3"]: String(g3Number) }),
    `localStorage holds only the CRL number (${g3Number}) and the card proof device ID with its date: ${JSON.stringify(st.local)}`,
  );
  check(st.session === 0 && st.idb.length === 0 && st.caches.length === 0 && st.cookies === "", `nothing else stored: ${JSON.stringify(st)}`);
});

half = "2";
// Last, because it leaves a higher CRL number behind.
await tryStep("before the PIN: a CRL older than the one this browser used", () =>
  stopsBeforePin("a CRL older than the one this browser used", main.spec(), C.stops.crl_rollback, "crl", {
    setup: async () => {
      await page.eval(`localStorage.setItem(${JSON.stringify(STORAGE_KEY_PREFIX + "G3")}, "${g3Number + 1}")`);
      return async () => undefined;
    },
  }),
);

{
  const componentOrigin = new URL(COMPONENT).origin;
  // The component's windows: the tabs that loaded its /popupForm. Chrome's own
  // targets (its UI, its built-in extensions' service workers) are not the page's.
  // The preview's tabs are on the platform's site by design (and resolved nothing).
  const popups = new Set(browser.requests.filter((r) => r.url.startsWith(COMPONENT + "/popupForm")).map((r) => r.sessionId));
  const previewSessions = new Set([...browser.sessions.entries()].filter(([, s]) => previews.some((p) => p.targetId === s.targetId)).map(([id]) => id));
  // Nor is the card's page, a visitor's page the tab goes to when a card proof is done, with Threads' own page in its frame.
  const ofCardPage = (r: { documentUrl: string }): boolean => r.documentUrl.startsWith(`${PAGE_ORIGIN}/p/`) || /^https:\/\/www\.threads\.com\/@[a-z0-9._]+\/embed\/$/.test(r.documentUrl);
  // Nor are the tabs 分享到 Threads opened: each asked for Threads' page to post from, and nothing else.
  const shareSessions = new Set(sharedTo.map((r) => r.sessionId));
  const shareRequests = browser.requests.filter((r) => shareSessions.has(r.sessionId) && !/^(about|data):/.test(r.url)); // data: the pictures of Chrome's own page of a site not found
  check(shareRequests.length === sharedTo.length && sharedTo.length === (HALF === "1" ? 2 : 0), `the tabs opened to share asked for Threads' page to post from, once each ${JSON.stringify(shareRequests.map((r) => r.url.slice(0, 60)))}`);
  const ours = browser.requests.filter((r) => ["page", "worker", "iframe"].includes(r.targetType) && !previewSessions.has(r.sessionId) && !shareSessions.has(r.sessionId) && !ofCardPage(r));
  const outside = ours.filter((r) => {
    // Not a connection: about:, and the pictures in Chrome's own page of a frame that did not load (Threads' on the card's page).
    if (r.url.startsWith("about:") || (r.url.startsWith("data:") && r.targetType === "iframe")) return false;
    const origin = new URL(r.url).origin;
    return popups.has(r.sessionId) ? origin !== componentOrigin : origin !== PAGE_ORIGIN;
  });
  const types = [...new Set(ours.map((r) => r.targetType))];
  check(outside.length === 0, `the page and its workers (${types.join(", ")}) connected only to ${PAGE_ORIGIN}; the component's window only to ${componentOrigin}: ${JSON.stringify(outside.slice(0, 5))}`);
  // On its own origin, the page asked for the page itself and its files under /proof/, the API
  // and the CRL mirror, nothing else (the page moved from / to /proof). /favicon.ico is the
  // site's icon, which the page links to (index.html): a file of the site, not of the page's build.
  const own = ours
    .filter((r) => !popups.has(r.sessionId) && !r.url.startsWith("about:") && new URL(r.url).origin === PAGE_ORIGIN)
    .map((r) => new URL(r.url).pathname)
    .filter((p) => p !== "/favicon.ico");
  // The faces' thumbnails too, at the paths the list of faces gives (your island proof).
  const thumbnails = new Set(((await (await worker.fetch("/api/v1/faces")).json()) as { faces: { thumbnail: string }[] }).faces.map((f) => f.thumbnail));
  // And the card's page, asked for again before it is opened (renewPage).
  const elsewhere = own.filter((p) => p !== "/proof" && !/^\/p\/[0-9A-Z]{10}$/.test(p) && !p.startsWith("/proof/") && !p.startsWith("/api/") && !p.startsWith("/crl/") && !thumbnails.has(p));
  check(
    own.includes("/proof") && own.some((p) => p.startsWith("/proof/assets/")) && own.some((p) => p.startsWith("/proof/circuits/")) && own.some((p) => p.startsWith("/proof/crs/")) && own.some((p) => p.startsWith("/proof/bb/")) && elsewhere.length === 0,
    `the page's own requests: /proof and its files under /proof/, the API, the CRLs, the faces' thumbnails and the card's page only ${JSON.stringify([...new Set(elsewhere)].slice(0, 5))}`,
  );
  const previewRequests = browser.requests.filter((r) => previewSessions.has(r.sessionId));
  check(
    previews.length === (HALF === "1" ? 1 : 0) && previewRequests.every((r) => new URL(r.url).origin === PROFILE_ORIGIN),
    `${previews.length === 1 ? "one preview tab" : "no preview tab"}, which asked for nothing but the platform's page: ${JSON.stringify(previewRequests.map((r) => r.url).slice(0, 3))}`,
  );
  check(
    windowCalls.every((c) => c.url === COMPONENT + "/popupForm" || c.url === "about:blank" || (c.url === threadsUrl("alice") && c.features === "noopener,noreferrer")),
    `every window.open of the page: the component's window, the preview, or the tab to share from (${windowCalls.length} calls)`,
  );
  const workers = browser.requests.filter((r) => r.targetType === "worker").length;
  check(workers > 0, `the requests of the workers were seen too (${workers})`);
  const csp = browser.logs.filter((l) => /Content Security Policy/i.test(l.text));
  check(csp.length === 0, `no Content-Security-Policy violation ${JSON.stringify(csp.slice(0, 3))}`);
  // In the second half, six windows had no request: the silent component's, and the five opened for the second
  // signature that the challenge of another day, midnight while the challenge was on its way
  // (#1031), card proofs stopped on step 5, and the challenge turned away as too many people
  // (rate limited, then the proof log overloaded; #32) stopped (each closed unused). The blocked clicks opened none. A PIN the bridge does not send: its
  // window is closed unused (and may not have loaded).
  check(
    popups.size === component.requests.length + (HALF === "2" ? 6 : 0) + unusedWindows && unusedWindows <= 3,
    `one component window per request (${popups.size} windows, ${component.requests.length} requests, ${unusedWindows} closed unused for a PIN not sent)`,
  );
  check(component.requests.every((r) => r.func !== "MakeSignature" || (r.pin ?? "") !== ""), "no signing request without a PIN");
  check(component.requests.every((r) => ["GetUserCert", "MakeSignature"].includes(r.func)), "only GetUserCert and MakeSignature were asked of the component");
  check(
    windows.opened > 0 && windows.opened >= popups.size && windows.openedWhileAnother === 0,
    `each window opened only after the page closed the last one (${windows.opened} windows opened, ${windows.openedWhileAnother} while another was open)`,
  );
  check(windows.badNames.length === 0, `each window a name of its own, iamreal- and 128 random bits (${windows.names.size} names; not so: ${JSON.stringify(windows.badNames.slice(0, 3))})`);
}

// A page on another site opens this page with window.open. With
// Cross-Origin-Opener-Policy: same-origin-allow-popups the opener loses its
// hold on this page, and this page still talks to the component's window it
// opens (README.md, "Cross-Origin-Opener-Policy"). It runs last, after the
// checks of where the page connected, because the other site's pages
// connect elsewhere by design.
//
// The other site's pages are served from the fake component's origin. A
// page can find a window by its name only if it is in the same origin as
// that window (Chrome 157, tried); this is the strongest opener, and the
// one with which, without Cross-Origin-Opener-Policy and with a fixed
// window name, the component's window was taken.
await tryStep("a page on another site opens this page (Cross-Origin-Opener-Policy)", async () => {
  const hits: string[] = [];
  component.pages = (path) => {
    hits.push(path);
    if (path === "/__opener") {
      return `<!doctype html><title>opener</title><button id="go" onclick="window.w = window.open('${PAGE}', '_blank')">open</button><button id="steal">steal</button>`;
    }
    if (path.startsWith("/__elsewhere/")) return `<!doctype html><p>elsewhere ${path}</p>`;
    return null;
  };
  const ELSEWHERE = `${COMPONENT}/__elsewhere`;
  const created: { targetId: string; openerId?: string }[] = [];
  const off = browser.on((m, p) => {
    if (m === "Target.targetCreated" && p.targetInfo.type === "page") created.push({ targetId: p.targetInfo.targetId, openerId: p.targetInfo.openerId });
  });
  const pageOf = async (targetId: string): Promise<Page> => {
    for (let i = 0; i < 200; i++) {
      for (const [sessionId, s] of browser.sessions) if (s.targetId === targetId) return new Page(browser, sessionId, targetId);
      await sleep(50);
    }
    throw new Error(`target ${targetId} did not attach`);
  };
  const urlOf = (targetId: string) => [...browser.sessions.values()].find((s) => s.targetId === targetId)?.url ?? "";
  let release: () => void = () => undefined;
  try {
    const opener = await browser.newPage();
    await opener.send("Page.enable");
    await opener.goto(`${COMPONENT}/__opener`);
    await opener.click("#go");
    for (let i = 0; i < 100 && !created.some((c) => c.openerId === opener.targetId); i++) await sleep(50);
    const t = created.find((c) => c.openerId === opener.targetId);
    if (!check(t !== undefined, "the other site opened this page")) return;
    const ours = await pageOf(t!.targetId);
    await ours.waitFor(step("before"), "step 1 in the page the other site opened");

    // 1. The page is still cross-origin isolated.
    check(await ours.eval<boolean>("crossOriginIsolated"), "opened by another site: the page is cross-origin isolated");
    // 2. The page has no opener.
    check(await ours.eval<boolean>("window.opener === null"), "opened by another site: the page's window.opener is null");
    // 3. The opener's handle on the page is cut. Chrome tells the opener a moment after the page is there, so this
    // waits for it; without Cross-Origin-Opener-Policy it never comes.
    const cut = await opener.waitFor<boolean>("window.w.closed === true", "the handle to close", 10_000).catch(() => false);
    check(cut, "the other site's handle on the page is closed");

    // 4 and 5. The page reads the card through the component's window; while
    // that window waits for the card, the other site opens a window by its
    // name. The component's window is not taken; the reply still comes back.
    component.card = main.spec();
    component.silent = false;
    // The last case above left a higher CRL number behind; this card proof should read the card through.
    await ours.eval(`localStorage.removeItem(${JSON.stringify(STORAGE_KEY_PREFIX + "G3")})`);
    await ours.send("Page.bringToFront");
    await ours.clickButton(C.common.next);
    await ours.waitFor(step("read"), "step 2");
    component.hold = new Promise<void>((r) => (release = r));
    const requests = component.requests.length;
    await ours.clickButton(C.read.read_card);
    for (let i = 0; i < 200 && component.requests.length === requests; i++) await sleep(50);
    check(component.requests.length === requests + 1 && component.requests.at(-1)?.func === "GetUserCert", "the component's window got the page's request");
    const w = created.find((c) => c.openerId === ours.targetId);
    if (!check(w !== undefined, "the page opened the component's window")) return;
    const popup = await pageOf(w!.targetId);
    const name = await popup.eval<string>("window.name");
    check(/^iamreal-[0-9a-f]{32}$/.test(name), `the component's window has a name of its own: ${name}`);
    await opener.eval(`document.getElementById("steal").onclick = () => { window.stolen = window.open(${JSON.stringify(ELSEWHERE + "/stolen-window")}, ${JSON.stringify(name)}); }`);
    await opener.send("Page.bringToFront");
    await opener.click("#steal");
    await sleep(1500);
    // The attempt was made (a window loaded the address), and it did not land in the component's window.
    const attempted = (await opener.eval<boolean>("!!window.stolen")) && hits.includes("/__elsewhere/stolen-window");
    check(
      attempted && urlOf(w!.targetId).startsWith(COMPONENT + "/popupForm"),
      `the other site's window.open by that name (made: ${attempted}) left the component's window where it was: ${urlOf(w!.targetId)}`,
    );
    await ours.send("Page.bringToFront");
    release();
    component.hold = null;
    const done = await ours
      .waitFor<string>(
        `(() => { const h = document.querySelector('[data-list="read"] [data-state="halt"]'); if (h) return "stopped: " + h.innerText;
          const next = [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.common.next)}); return next && !next.disabled ? "read" : null; })()`,
        "step 2's list to end",
        40_000,
      )
      .catch(() => "(nothing)");
    check(done === "read", `the page and the component's window went back and forth: ${done}`);

    // 6. The other site cannot replace the page.
    await opener.eval(`try { window.w.location = ${JSON.stringify(ELSEWHERE + "/tab-replaced")}; } catch (e) {} true`);
    await sleep(1500);
    const href = await ours.eval<string>("location.href").catch(() => "");
    check(href === PAGE && !hits.includes("/__elsewhere/tab-replaced"), `the other site's w.location = … changed nothing: the page is at ${href}`);

    for (const c of created) if (c.targetId !== page.targetId) await browser.send("Target.closeTarget", { targetId: c.targetId }).catch(() => undefined);
    await browser.send("Target.closeTarget", { targetId: opener.targetId }).catch(() => undefined);
  } finally {
    release();
    component.hold = null;
    off();
    component.pages = null;
  }
});

// The production build's step 1: it knows Threads only, and there is no platform table yet, so
// step 1 goes by that: the one platform named, and nothing about accounts listed together. The
// page is served from a plain local server with the page's headers and opened to step 1 only:
// nothing is clicked, and any request to MOICA's component (the real one's address) is failed
// and counted (there should be none).
await tryStep("the production build's step 1: one platform, named", async () => {
  const prodDist = join(out, "dist-production");
  await build({ root: web, configFile: join(web, "vite.config.ts"), mode: "production", logLevel: "warn", build: { outDir: prodDist, emptyOutDir: true } });
  const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
  const site = createServer((req, res) => {
    // The page at /proof, its files under /proof/, as the server serves them.
    const path = new URL(req.url ?? "/", "http://x").pathname;
    const file = join(prodDist, path === "/proof" ? "index.html" : path.startsWith("/proof/") ? path.slice("/proof".length) : "/nothing");
    let body: Buffer;
    try {
      if (!file.startsWith(prodDist + "/")) throw new Error("outside");
      body = readFileSync(file);
    } catch {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream", "Content-Security-Policy": CONTENT_SECURITY_POLICY, ...ISOLATION_HEADERS, ...OPENER_HEADERS }).end(body);
  });
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
  const prodUrl = `http://localhost:${(site.address() as AddressInfo).port}/proof`;
  const prod = await browser.newPage();
  const componentRequests: string[] = [];
  const off = browser.on((m, p, s) => {
    if (m !== "Fetch.requestPaused" || s !== prod.sessionId) return;
    componentRequests.push(p.request.url);
    void prod.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "BlockedByClient" }).catch(() => undefined);
  });
  try {
    await prod.send("Page.enable");
    await prod.send("Fetch.enable", { patterns: [{ urlPattern: "http://localhost:61161/*" }, { urlPattern: "http://127.0.0.1:61161/*" }] });
    await prod.goto(prodUrl);
    await prod.waitFor(step("before"), "the production build's step 1");
    // One platform: what the proof says and that it is public is step 5's first sentence, not step 1's.
    const s1 = await prod.text();
    check(!(await prod.eval<boolean>(`!!document.querySelector('[data-one-proof]')`)) && !s1.includes(C.before.one_proof), "the production build's step 1: no sentence of what the proof lists");
    check(
      [C.before.title, C.before.duration, C.before.prepare_card, C.before.citizens_only, C.before.why_physical, C.before.how_to_get].every((x) => s1.includes(x)) && !s1.includes("島民證明只接受本國國民的自然人憑證"),
      "the production build's step 1: the words of card-proof.md",
    );
    await step1Links("the production build's step 1", prod);
    check(!(await prod.eval<boolean>(`!!document.querySelector('[data-listed-together]')`)) && !(await prod.text()).includes(C.before.listed_together), "the production build's step 1 does not say the accounts are listed together");
    await screenshot("single-1-before", prod);
    await prod.eval(`document.querySelectorAll('details').forEach((d) => (d.open = true))`);
    await screenshot("single-1-before-open", prod);
    await sleep(1000);
    check(componentRequests.length === 0, `the production build's step 1 asked nothing of the component ${JSON.stringify(componentRequests)}`);
  } finally {
    off();
    await browser.send("Target.closeTarget", { targetId: prod.targetId }).catch(() => undefined);
    await new Promise((r) => site.close(r));
  }
});

/** The test site's app domain (design/copy/app-domain.md, src/target-test-site.ts): what the choice of a way links to. */
const TEST_APP_LINK = "https://test-app.iamreal.tw/";

/** The dark modules of the code of `text` as qrSvg draws them (src/ui/qr.ts; qrCode matches qrcodegen, test/qr.test.ts). */
const qrPath = (text: string): string =>
  qrCode(text)
    .modules.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + 4} ${y + 4}h1v1h-1z`] : [])))
    .join("");

/**
 * The choice of a way before step 1 (card-proof.md), on the test site's build: on a computer, the phone's way with the
 * QR code of the app domain's link and the two lines under it centred, "or", the reader's way; not numbered; the header
 * links to the home page. On a phone's width, the app's button alone.
 */
async function checkWays(tab: Page): Promise<void> {
  const ch = C.choose;
  check(!(await tab.eval<boolean>(`!!document.querySelector("[data-where]")`)), "the choice of a way is not numbered");
  check((await tab.eval<string>("document.title")) === ch.title, `the choice of a way: its title "${await tab.eval<string>("document.title")}"`);
  await checkHeader("choose", "the choice of a way", tab);
  const wide = await tab.text();
  const onComputer = [ch.title, ch.by_phone, ch.by_phone_what, ch.scan, ch.after_scan, ch.or, ch.by_reader, ch.by_reader_what, ch.use_reader];
  for (const t of onComputer) check(wide.includes(t), `the choice of a way, on a computer, says "${t}"`);
  const order = onComputer.map((t) => wide.indexOf(t));
  check(order.every((at, i) => i === 0 || at > order[i - 1]!), `the choice of a way, on a computer: the phone's way first, then the reader's ${JSON.stringify(order)}`);
  for (const t of [ch.use_app, ch.no_app, fill(ch.reader_on_computer, { domain: "test.iamreal.tw" })]) check(!wide.includes(t), `the choice of a way, on a computer, does not say "${t}"`);
  check(!wide.includes(fill(C.common.step, { step: 1, steps: 7 })), "the choice of a way: no 第 1 步");
  const code = await tab.eval<{ link: string; d: string; shown: boolean }>(`(() => {
    const q = document.querySelector("[data-way='phone'] [data-qr]");
    return { link: q?.dataset.qr ?? "", d: q?.querySelector("path.qr-dark")?.getAttribute("d") ?? "", shown: !!q && q.getBoundingClientRect().width > 0 };
  })()`);
  check(code.shown && code.link === TEST_APP_LINK, `the QR code is on the screen, of the app domain's link: ${JSON.stringify(code.link)}`);
  check(code.d === qrPath(TEST_APP_LINK), "the QR code drawn is the code of https://test-app.iamreal.tw/, module for module");
  // The QR code and its two lines centred on the phone's way, as one picture and its caption; the rest of the page from the left.
  const layout = await tab.eval<{ way: number[]; code: number[]; caption: number[]; captionAlign: string; whatAlign: string }>(`(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; };
    const way = document.querySelector("[data-way='phone']");
    const caption = way.querySelector("[data-qr] + p");
    return { way: box(way), code: box(way.querySelector("[data-qr] svg")), caption: box(caption), captionAlign: getComputedStyle(caption).textAlign, whatAlign: getComputedStyle(way.querySelector("h2 + p")).textAlign };
  })()`);
  const middle = ([l, r]: number[]) => (l! + r!) / 2;
  check(Math.abs(middle(layout.code) - middle(layout.way)) < 1 && layout.captionAlign === "center" && Math.abs(middle(layout.caption) - middle(layout.way)) < 1, `the QR code and its two lines centred on the phone's way ${JSON.stringify(layout)}`);
  check(layout.whatAlign !== "center", `the rest of the phone's way from the left ${JSON.stringify(layout)}`);
  await screenshot("testsite-0-ways", tab);
  // A phone's width: the same page, the app's way alone.
  await tab.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  try {
    const narrow = await tab.text();
    const onPhone = [ch.title, ch.use_app, ch.no_app, fill(ch.reader_on_computer, { domain: "test.iamreal.tw" })];
    for (const t of onPhone) check(narrow.includes(t), `the choice of a way, on a phone, says "${t}"`);
    const order = onPhone.map((t) => narrow.indexOf(t));
    check(order.every((at, i) => i === 0 || at > order[i - 1]!), `the choice of a way, on a phone: in the order of card-proof.md ${JSON.stringify(order)}`);
    for (const t of [ch.by_phone, ch.scan, ch.after_scan, ch.or, ch.by_reader, ch.use_reader]) check(!narrow.includes(t), `the choice of a way, on a phone, does not say "${t}"`);
    check(!(await tab.eval<boolean>(`(() => { const q = document.querySelector("[data-qr]"); return !!q && q.getBoundingClientRect().width > 0; })()`)), "the choice of a way, on a phone: no QR code");
    const button = await tab.eval<{ href: string; target: string; shown: boolean; text: string }[]>(`[...document.querySelectorAll("#app .col a")].filter((a) => a.getBoundingClientRect().width > 0).map((a) => ({ href: a.getAttribute("href"), target: a.target, shown: true, text: a.textContent }))`);
    check(JSON.stringify(button) === JSON.stringify([{ href: TEST_APP_LINK, target: "", shown: true, text: ch.use_app }]), `the choice of a way, on a phone: one link under the header, the app's button, to the app domain in this tab ${JSON.stringify(button)}`);
    check((await tab.eval<number>(`[...document.querySelectorAll("#app button")].filter((b) => b.getBoundingClientRect().width > 0).length`)) === 0, "the choice of a way, on a phone: no button of the reader's way");
    await screenshot("testsite-0-ways-phone", tab);
  } finally {
    await tab.send("Emulation.clearDeviceMetricsOverride");
  }
}

// The test site's build (mode "testsite"), served as a deploy serves it: by a Worker's Static Assets, with the
// headers of a test log's site. Opened to the choice of a way and step 1 only, nothing else clicked: MOICA's keys and
// the real component's address are in this build, so any request to the component is failed and counted (there should be none).
await tryStep("the test site's build: the mark of a test log, the test site's headers", async () => {
  const CLEARED_ON = "2026-10-31";
  const siteDist = join(out, "dist-testsite");
  process.env.IAMREAL_TEST_PROOF_LOG_CLEARED_ON = CLEARED_ON;
  await build({ root: web, configFile: join(web, "vite.config.ts"), mode: "testsite", logLevel: "warn", build: { outDir: siteDist, emptyOutDir: true } }).finally(() => delete process.env.IAMREAL_TEST_PROOF_LOG_CLEARED_ON);
  const testSite = await startWorkerSite({ proofFiles: siteDist, settings: { TEST_PROOF_LOG_CLEARED_ON: CLEARED_ON } });
  const tab = await browser.newPage();
  const componentRequests: string[] = [];
  const off = browser.on((m, p, s) => {
    if (m !== "Fetch.requestPaused" || s !== tab.sessionId) return;
    componentRequests.push(p.request.url);
    void tab.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "BlockedByClient" }).catch(() => undefined);
  });
  const logsBefore = browser.logs.length;
  try {
    await tab.send("Page.enable");
    await tab.send("Fetch.enable", { patterns: [{ urlPattern: "http://localhost:61161/*" }, { urlPattern: "http://127.0.0.1:61161/*" }] });
    // The mark as the Worker's own pages write it (design/copy/test-site.md): the sentence, then the date.
    const copy = /```\n(.*)\n```/.exec(readFileSync(join(repo, "design", "copy", "test-site.md"), "utf8"))![1]!;
    const mark = copy.replace(/\d{4}-\d{2}-\d{2}$/, CLEARED_ON);
    const markOf = (p: Page) => p.eval<{ first: boolean; text: string; date: string } | null>(`(() => {
      const m = document.querySelector("p.test-proof-log");
      return m ? { first: document.body.firstElementChild === m, text: m.textContent, date: m.querySelector("time")?.textContent ?? "" } : null;
    })()`);
    await tab.goto(`${testSite.origin}/`);
    const home = await markOf(tab);
    check(home?.text === mark, `the Worker's home page has the mark: "${home?.text}"`);
    await tab.goto(`${testSite.origin}/proof`);
    // The test site has an app domain: the card proof starts with the choice of a way; the reader's way goes to step 1,
    // whose 上一步 comes back to it.
    await tab.waitFor(step("choose"), "the test site's build's choice of a way");
    await checkWays(tab);
    await tab.clickButton(C.choose.use_reader);
    await tab.waitFor(step("before"), "the test site's build's step 1");
    check((await tab.text("[data-where]")).includes(stepLine(1)), `the reader's way goes to 第 1 步: "${await tab.text("[data-where]")}"`);
    const s1Buttons = await tab.eval<string[]>(`[...document.querySelectorAll("main button")].map((b) => b.textContent)`);
    check(JSON.stringify(s1Buttons) === JSON.stringify([C.common.back, C.common.next]), `step 1 after the choice of a way: 上一步 and 下一步 ${JSON.stringify(s1Buttons)}`);
    await tab.clickButton(C.common.back);
    await tab.waitFor(step("choose"), "上一步 on step 1: the choice of a way again");
    await tab.clickButton(C.choose.use_reader);
    await tab.waitFor(step("before"), "the test site's build's step 1");
    const shown = await markOf(tab);
    check(mark !== copy && shown !== null && shown.first && shown.text === mark && shown.date === CLEARED_ON, `the card proof page has the same mark, above everything else, its date in an element of its own: ${JSON.stringify(shown)}`);
    // The scope string the build's target has the card sign, as the page that runs says it (src/ui/test-proof-log.ts reads the target the flow reads).
    const signs = await tab.eval<string>(`document.querySelector("p.test-proof-log").dataset.scope`);
    check(signs === SCOPE && signs === "iamreal-test:public:0__________", `the test site's build signs the test log's scope string: ${signs}`);
    // The link of the last screen is the card's page on the test site. The screen itself needs a card proof, which this build
    // makes only with a real card: read from the scripts the page was sent.
    const sent = [...new Set(browser.responses.filter((r) => r.url.startsWith(`${testSite.origin}/proof/assets/`) && r.url.endsWith(".js")).map((r) => r.url))];
    const scripts = (await Promise.all(sent.map(async (u) => (await fetch(u)).text()))).join("\n");
    // iamreal.tw only as the site's name in the header, which stays on the test site (design/copy/test-site.md).
    const withoutName = scripts.replace(/site_name:["'`]iamreal\.tw["'`]/, "");
    check(sent.length > 0 && /["'`]test\.iamreal\.tw["'`]/.test(scripts) && !/["'`]iamreal\.tw["'`]/.test(withoutName), `the scripts the page was sent write links with test.iamreal.tw, not iamreal.tw (${sent.length} scripts)`);
    const doc = browser.responses.filter((r) => r.url === `${testSite.origin}/proof`).at(-1);
    check(
      doc?.headers["content-security-policy"] === TEST_SITE_CONTENT_SECURITY_POLICY &&
        doc.headers["document-isolation-policy"] === ISOLATION_HEADERS["Document-Isolation-Policy"] &&
        doc.headers["cross-origin-opener-policy"] === OPENER_HEADERS["Cross-Origin-Opener-Policy"] &&
        doc.headers["x-robots-tag"] === "noindex",
      `the test site's headers on the page: ${JSON.stringify(doc?.headers)}`,
    );
    check(await tab.eval<boolean>("crossOriginIsolated"), "the test site's build is cross-origin isolated");
    // Threads only, as the production build (#309): step 1 of one platform.
    check(!(await tab.eval<boolean>(`!!document.querySelector('[data-one-proof]')`)), "the test site's build's step 1 is the one of one platform: no sentence of what the proof lists");
    check(!(await tab.text()).includes(C.before.listed_together), "the test site's build's step 1 does not say the accounts are listed together");
    await screenshot("testsite-1-before", tab);
    await tab.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
    await screenshot("testsite-1-before-phone", tab);
    await tab.send("Emulation.clearDeviceMetricsOverride");
    await sleep(1000);
    const requests = browser.requests.filter((r) => r.sessionId === tab.sessionId || browser.sessions.get(r.sessionId)?.url.startsWith(testSite.origin)).map((r) => r.url);
    check(requests.length > 0 && requests.every((u) => u.startsWith("about:") || new URL(u).origin === testSite.origin), `the test site's build's step 1 asked for nothing outside its own origin ${JSON.stringify(requests.filter((u) => !u.startsWith(testSite.origin)).slice(0, 5))}`);
    check(componentRequests.length === 0, `the test site's build's step 1 asked nothing of the component ${JSON.stringify(componentRequests)}`);
    // The help page is gone: its old address, which the apps still link to, is the site's /prepare.
    await tab.goto(`${testSite.origin}/proof/help.html?topic=more`);
    const landed = await tab.waitFor<string>(`location.pathname === "/prepare" ? location.pathname : null`, "the old address of the help page, redirected").catch(() => "");
    check(landed === "/prepare", `/proof/help.html goes to /prepare: ${await tab.eval<string>("location.href")}`);
    const violations = browser.logs.slice(logsBefore).filter((l) => /Content Security Policy/i.test(l.text));
    check(violations.length === 0, `no Content-Security-Policy violation on the test site's build ${JSON.stringify(violations.map((l) => l.text))}`);
  } finally {
    off();
    await browser.send("Target.closeTarget", { targetId: tab.targetId }).catch(() => undefined);
    await testSite.close();
  }
});

// The clocks that run (the page's, the Worker's) kept the date the test counted from: the run took less than RUN_HOURS from noon in Taiwan (clock.ts).
check(Date.now() - MACHINE_START < RUN_HOURS * 3_600_000 && taiwanDate(testNow()) === firstDay, `the run took ${Math.round((Date.now() - MACHINE_START) / 60_000)} minutes, less than ${RUN_HOURS} hours: the test's clock is still on ${firstDay} (${taiwanDate(testNow())})`);

writeFileSync(join(out, "ui-report.json"), JSON.stringify({ results, shown, component: component.requests.map((r) => ({ func: r.func, tbs: r.tbs })) }, null, 2));
await browser.close();
await component.stop();
writeFileSync(join(out, "worker.log"), worker.logLines().join("\n"));
await site.close();
console.log(failures ? `\nhalf ${HALF}: ${failures} check(s) failed` : `\nhalf ${HALF}: all checks passed`);
process.exit(failures ? 1 : 0);
