// The app domain (ADR-0036; README.md, "app 網域"): through the Worker's
// HTTP (test/harness.ts), a request whose host is the test environment's app
// domain gets the two files a phone's system reads (Android App Links, iOS
// Universal Links) and, for every other path, the page for a phone without
// the app (design/copy/app-domain.md); a request to the test site gets
// neither file. The production environment's app domain has its own page.
// And the check of a deploy build that the configuration gives each
// environment its app domain with the one app it opens.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type ConfiguredAppDomain, checkAppDomains, configuredAppDomains } from "../scripts/deploy-build-checks.ts";
import { STORE_BADGES_FILE, STORE_BADGE_SOURCE_DIR, storeBadgesModule } from "../scripts/store-badges.ts";
import { WORKER_DIR } from "./build.ts";
import { block, copyLines, copySection, squash, testProofLogLine, visibleText, wantLines } from "./copy.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { VISITOR_CSP } from "./pages.ts";

const APP_HOST = "test-app.iamreal.tw";
const APP = `https://${APP_HOST}`;
const SITE = "https://test.iamreal.tw";

/**
 * The SHA-256 of the production app's two signing keys Google made, as Play
 * Console's App signing page shows them (#528): the key in use, the classic
 * one, and the earlier one. Both are listed until a phone shows which one the
 * app is signed with (#534). They are on the production site's app domain.
 */
const PRODUCTION_APP_KEYS = [
  "22:D5:4D:E9:CB:EB:94:9C:B4:A1:E8:0D:B5:4D:4E:98:1D:B9:CF:5C:E2:43:C8:90:79:1F:AF:42:D9:B1:4A:7F",
  "66:06:64:3B:B7:90:85:B0:CC:DD:42:1A:AF:51:E1:59:1B:A4:54:D0:30:8E:1D:DC:B9:BA:59:70:A9:44:94:9B",
];

/** The test app's two, the same way; they are on the test site's app domain. */
const TEST_APP_KEYS = [
  "F4:93:42:D3:29:2F:31:B0:3F:B9:86:90:26:65:F8:9E:00:92:17:40:59:FF:DF:97:B2:BF:8E:99:5D:61:3B:42",
  "FB:D4:77:BE:2F:05:07:01:43:78:8F:3D:DD:9F:B7:40:DD:51:1E:AD:D7:C5:CD:8F:C1:E4:21:28:05:43:B7:8C",
];

/** The Apple team ID (#528). */
const TEAM = "Z59T4S2753";

let worker: TestWorker;
let clearedOn: string;
before(async () => {
  worker = await startWorker();
  clearedOn = "2026-11-07";
  await worker.setSettings({ TEST_PROOF_LOG_CLEARED_ON: clearedOn });
});
after(async () => {
  await worker.close();
});

const get = (url: string, init: RequestInit = {}): Promise<Response> => worker.fetch(url, { redirect: "manual", ...init });

/** The page with each image as its alternative text, which is what the copy file has in its place. */
const withAlt = (page: string): string => page.replace(/<img\s[^>]*alt="([^"]*)"[^>]*>/g, "$1");

/** The headers the Worker set, without the ones the local workerd adds or that say how the body is sent. */
function ownHeaders(res: Response): Record<string, string> {
  const transport = new Set(["content-length", "transfer-encoding", "mf-content-encoding", "content-encoding", "connection", "date", "vary", "etag", "cf-cache-status"]);
  const got: Record<string, string> = {};
  res.headers.forEach((value, name) => {
    if (!transport.has(name)) got[name] = value;
  });
  return got;
}

describe("the two files on the app domain", () => {
  test("/.well-known/assetlinks.json names the test app and its signing keys, not the production app or the development build", async () => {
    const res = await get(`${APP}/.well-known/assetlinks.json`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), [
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: { namespace: "android_app", package_name: "tw.iamreal.app.test", sha256_cert_fingerprints: TEST_APP_KEYS },
      },
    ]);
  });

  test("/.well-known/apple-app-site-association lets the test app open every path, not the production app or the development build", async () => {
    const res = await get(`${APP}/.well-known/apple-app-site-association`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { applinks: { details: [{ appIDs: [`${TEAM}.tw.iamreal.app.test`], components: [{ "/": "*" }] }] } });
  });

  for (const path of ["/.well-known/assetlinks.json", "/.well-known/apple-app-site-association"]) {
    test(`${path}: application/json, no redirect, nothing that keeps a fetcher out, the same for HEAD`, async () => {
      const res = await get(`${APP}${path}`, { headers: { "User-Agent": "Apple-Site-Association-Fetcher" } });
      assert.equal(res.status, 200);
      assert.deepEqual(ownHeaders(res), { "content-type": "application/json", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" });
      const body = await res.text();
      const head = await get(`${APP}${path}`, { method: "HEAD" });
      assert.equal(head.status, 200);
      assert.equal(head.headers.get("content-type"), "application/json");
      assert.equal(await head.text(), "");
      // With no User-Agent at all, the same file.
      const bare = await get(`${APP}${path}`, { headers: { "User-Agent": "" } });
      assert.equal(await bare.text(), body);
    });
  }

  for (const path of ["/.well-known/", "/.well-known", "/.well-known/assetlinks.json/", "/.well-known/apple-app-site-association.json", "/.well-known/security.txt", "/.well-known/assetlinks.json/x"]) {
    test(`${path} on the app domain is 404`, async () => {
      const res = await get(`${APP}${path}`);
      assert.equal(res.status, 404);
      await res.body?.cancel();
    });
  }

  test("another method than GET and HEAD is 405", async () => {
    const res = await get(`${APP}/.well-known/assetlinks.json`, { method: "POST", body: "" });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "GET, HEAD");
    await res.body?.cancel();
  });
});

describe("the test site has neither file", () => {
  for (const host of [SITE, "http://localhost"]) {
    for (const path of ["/.well-known/assetlinks.json", "/.well-known/apple-app-site-association"]) {
      test(`${host}${path} is the page for what is not there, 404`, async () => {
        const res = await get(`${host}${path}`);
        assert.equal(res.status, 404);
        assert.match(await res.text(), /找不到這一頁/);
      });
    }
  }

  test("its home page is the home page, not the page for a phone without the app", async () => {
    const res = await get(`${SITE}/`);
    assert.equal(res.status, 200);
    const page = await res.text();
    assert.ok(!page.includes("「島民證明」測試 app"), "not the app domain's page");
    assert.ok(page.includes(' nav-button" href="/proof"'), "the site's navigation bar");
  });
});

describe("the page for a phone without the app", () => {
  const lines = block("app-domain.md", "測試網站");

  /** Each link of the copy file's block: its words and where it goes, in order. */
  const links = lines.flatMap((l) => [...l.matchAll(/\[\s*([^\]]*?)\s*\]\((https:\/\/[^)\s]+)\)/g)].map((m) => ({ words: m[1]!, href: m[2]! })));

  for (const path of ["/", "/anything", "/p/7K2Q9FM4XD", "/hang/7K2Q9FM4XD", "/proof-log", "/api/v1/config", "/?s=7K2Q9FM4XD&from=card", "/.well-knowns/assetlinks.json"]) {
    test(`${path}: the page of app-domain.md, word for word, 200`, async () => {
      const res = await get(`${APP}${path}`);
      assert.equal(res.status, 200);
      const page = await res.text();
      assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
      wantLines(page, [testProofLogLine(clearedOn), ...copyLines(lines)]);
      // Nothing but the mark and those lines.
      assert.equal(squash(visibleText(page)), squash([testProofLogLine(clearedOn), ...copyLines(lines)].join("")));
    });
  }

  test("the title is its first line; it has the test log's mark above everything, noindex, the style sheet, no script, no link preview", async () => {
    const res = await get(`${APP}/`);
    const page = await res.text();
    assert.match(page, new RegExp(`<title>${lines[0]}｜島民證明</title>`));
    assert.match(page, new RegExp(`<h1 class="title">${lines[0]}</h1>`));
    assert.ok(page.indexOf(testProofLogLine(clearedOn).split("　")[0]!) < page.indexOf("<main>"), "the mark is above everything else");
    assert.ok(page.includes('<meta name="robots" content="noindex">'));
    assert.ok(page.includes('<link rel="stylesheet" href="/pages.css">'));
    assert.ok(page.includes('<link rel="icon" href="/favicon.ico">'));
    assert.doesNotMatch(page, /<\s*script/i, "no script: no counts, no device detection, no redirect");
    assert.doesNotMatch(page, /http-equiv|og:/i, "no refresh, no link preview");
    assert.deepEqual(ownHeaders(res), {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=3600",
      "content-security-policy": VISITOR_CSP,
      "referrer-policy": "no-referrer",
      "cross-origin-opener-policy": "same-origin",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex",
    });
  });

  test("its links are the copy file's, in order: the store's test as a button, and back to the test site", async () => {
    assert.deepEqual(
      links.map((l) => l.words),
      ["Android：加入 Google Play 測試", "回到 test.iamreal.tw"],
    );
    assert.equal(links[1]!.href, `${SITE}/`);
    const page = await (await get(`${APP}/`)).text();
    const onPage = [...page.matchAll(/<a\s([^>]*)>([^<]*)<\/a>/g)].map((m) => ({ attrs: m[1]!, words: m[2]! }));
    assert.deepEqual(
      onPage.map((a) => ({ words: a.words, href: /href="([^"]*)"/.exec(a.attrs)![1] })),
      links,
    );
    assert.deepEqual(
      onPage.map((a) => /class="([^"]*)"/.exec(a.attrs)?.[1] ?? null),
      ["button", null],
    );
  });

  test("HEAD: the same headers and no body; another method is 405", async () => {
    const head = await get(`${APP}/`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(await head.text(), "");
    const post = await get(`${APP}/`, { method: "POST", body: "" });
    assert.equal(post.status, 405);
    await post.body?.cancel();
  });

  test("the proof log is asked nothing: with its object turned away as overloaded, every answer is the same", async () => {
    const paths = ["/", "/p/7K2Q9FM4XD", "/.well-known/assetlinks.json", "/.well-known/apple-app-site-association"];
    const before = await Promise.all(paths.map(async (p) => (await get(`${APP}${p}`)).text()));
    await worker.overloadProofLog(true);
    try {
      // The site itself does ask it: the overload is on.
      const home = await get(`${SITE}/`);
      assert.equal(home.status, 503);
      await home.body?.cancel();
      for (const [i, p] of paths.entries()) {
        const res = await get(`${APP}${p}`);
        assert.equal(res.status, 200, p);
        assert.equal(await res.text(), before[i], p);
      }
    } finally {
      await worker.overloadProofLog(false);
    }
  });
});

describe("the production site's app domain", () => {
  const HOST = "app.iamreal.tw";
  const PRODUCTION = `https://${HOST}`;
  const lines = block("app-domain.md", "正式網站");
  const links = lines.flatMap((l) => [...l.matchAll(/\[\s*([^\]]*?)\s*\]\((https:\/\/[^)\s]+)\)/g)].map((m) => ({ words: m[1]!, href: m[2]! })));
  before(async () => {
    // As wrangler.jsonc gives the production environment (the check of a deploy build, below, holds it to this).
    await worker.setSettings({ PROOF_LOG_KIND: "production", PROOF_LOG_OBJECT_NAME: "proof-log-app-domain", APP_DOMAIN: configuredAppDomains().production!.appDomain });
  });
  after(async () => {
    await worker.setSettings({ TEST_PROOF_LOG_CLEARED_ON: clearedOn });
  });

  test("the two files name the production app, with both of its signing keys, and no other app", async () => {
    const android = await get(`${PRODUCTION}/.well-known/assetlinks.json`);
    assert.equal(android.status, 200);
    assert.deepEqual(await android.json(), [
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: { namespace: "android_app", package_name: "tw.iamreal.app", sha256_cert_fingerprints: PRODUCTION_APP_KEYS },
      },
    ]);
    const apple = await get(`${PRODUCTION}/.well-known/apple-app-site-association`);
    assert.equal(apple.status, 200);
    assert.deepEqual(await apple.json(), { applinks: { details: [{ appIDs: [`${TEAM}.tw.iamreal.app`], components: [{ "/": "*" }] }] } });
    // The files are for whoever fetches them: no noindex header, which only a test log's site sends with everything.
    assert.deepEqual(ownHeaders(apple), { "content-type": "application/json", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" });
  });

  for (const path of ["/", "/anything", "/p/7K2Q9FM4XD", "/api/v1/config"]) {
    test(`${path}: the production page of app-domain.md, word for word, 200, with no mark of a test log`, async () => {
      const res = await get(`${PRODUCTION}${path}`);
      assert.equal(res.status, 200);
      const page = withAlt(await res.text());
      wantLines(page, copyLines(lines));
      assert.equal(squash(visibleText(page)), squash(copyLines(lines).join("")));
      assert.ok(!page.includes("測試"), "nothing of the test site");
    });
  }

  test("the title is its first line; its links are the copy file's, in order: the two stores' badges with their alternative text, and back to the production site", async () => {
    const page = await (await get(`${PRODUCTION}/`)).text();
    assert.match(page, new RegExp(`<title>${lines[0]}｜島民證明</title>`));
    assert.match(page, new RegExp(`<h1 class="title">${lines[0]}</h1>`));
    assert.ok(page.includes('<meta name="robots" content="noindex">'));
    assert.doesNotMatch(page, /<\s*script/i, "no script");
    assert.deepEqual(links, [
      { words: "在 App Store 下載", href: "https://apps.apple.com/app/id6837606453" },
      { words: "在 Google Play 下載", href: "https://play.google.com/store/apps/details?id=tw.iamreal.app" },
      { words: "回到 iamreal.tw", href: "https://iamreal.tw/" },
    ]);
    const onPage = [...withAlt(page).matchAll(/<a\s([^>]*)>([^<]*)<\/a>/g)].map((m) => ({ attrs: m[1]!, words: m[2]! }));
    assert.deepEqual(onPage.map((a) => ({ words: a.words, href: /href="([^"]*)"/.exec(a.attrs)![1] })), links);
  });

  test("the page's badges are the stores' official files, unchanged, from the app domain itself", async () => {
    assert.equal(readFileSync(STORE_BADGES_FILE, "utf8"), storeBadgesModule(), "run scripts/store-badges.ts");
    const page = await (await get(`${PRODUCTION}/`)).text();
    const images = [...page.matchAll(/<img\s[^>]*src="([^"]*)"/g)].map((m) => m[1]!);
    assert.deepEqual(images, ["/store-badges/app-store.svg", "/store-badges/google-play.svg"]);
    for (const path of images) {
      const res = await get(`${PRODUCTION}${path}`);
      assert.equal(res.status, 200, path);
      assert.deepEqual(ownHeaders(res), {
        "content-type": "image/svg+xml",
        "cache-control": "public, max-age=3600",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
        "x-content-type-options": "nosniff",
      });
      assert.equal(await res.text(), readFileSync(join(STORE_BADGE_SOURCE_DIR, path.slice("/store-badges/".length)), "utf8"), path);
    }
  });

  test("the badges keep both stores' rules of size and clear space (design/store-badges/README.md)", async () => {
    const page = await (await get(`${PRODUCTION}/`)).text();
    assert.match(page, /<p class="store-badges"><a [^>]*><img [^>]*><\/a>\s*<a [^>]*><img [^>]*><\/a><\/p>/);
    const css = readFileSync(join(WORKER_DIR, "site", "pages.css"), "utf8");
    const pixels = (re: RegExp): number => Number(re.exec(css)?.[1]);
    const height = pixels(/body\.no-app \.store-badges img \{\s*height: (\d+)px;/);
    const gap = pixels(/body\.no-app \.store-badges \{[^}]*\bgap: (\d+)px;/);
    assert.ok(height >= 40, `at least 40px high, Apple's least: ${height}`);
    assert.ok(gap >= height / 4, `a clear space of a quarter of the height: ${gap}`);
  });

  test("the production site itself has neither file", async () => {
    const res = await get("https://iamreal.tw/.well-known/assetlinks.json");
    assert.equal(res.status, 404);
    await res.body?.cancel();
  });
});

describe("the app domain's setting, as the Worker reads it", () => {
  test("a setting that is not right: the app domain answers 500, the test site goes on", async () => {
    await worker.setSettings({ TEST_PROOF_LOG_CLEARED_ON: clearedOn, APP_DOMAIN: { host: APP_HOST, apple_team_id: TEAM, apps: [{ id: "tw.iamreal.app", android_sha256: ["22:d5"] }] } });
    try {
      for (const path of ["/", "/.well-known/assetlinks.json", "/.well-known/apple-app-site-association"]) {
        const res = await get(`${APP}${path}`);
        assert.equal(res.status, 500, path);
        // A test log's site says noindex in every answer, this one too.
        assert.deepEqual(ownHeaders(res), { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" }, path);
        await res.body?.cancel();
      }
      assert.ok(worker.logLines().some((l) => l.includes('"event":"internal_error","page":"app_domain","where":"settings"')), "one line says so");
      const site = await get(`${SITE}/faq`);
      assert.equal(site.status, 200);
      await site.body?.cancel();
    } finally {
      await worker.setSettings({ TEST_PROOF_LOG_CLEARED_ON: clearedOn });
    }
  });

  test("with no app domain set, its host is only another name of the site", async () => {
    await worker.setSettings({ TEST_PROOF_LOG_CLEARED_ON: clearedOn, APP_DOMAIN: null });
    try {
      const res = await get(`${APP}/.well-known/assetlinks.json`);
      assert.equal(res.status, 404);
      assert.match(await res.text(), /找不到這一頁/);
    } finally {
      await worker.setSettings({ TEST_PROOF_LOG_CLEARED_ON: clearedOn });
    }
  });
});

describe("the check of a deploy build", () => {
  const good = configuredAppDomains();

  type Domain = { host: string; apple_team_id: string; apps: { id: string; android_sha256: string[] }[] };

  test("wrangler.jsonc gives the test site's app domain to the test app and the production site's to the production app", () => {
    assert.deepEqual(Object.keys(good).sort(), ["production", "test"]);
    assert.equal(good.test!.kind, "test");
    assert.equal(good.production!.kind, "production");
    assert.deepEqual(good.test!.appDomain, { host: APP_HOST, apple_team_id: TEAM, apps: [{ id: "tw.iamreal.app.test", android_sha256: TEST_APP_KEYS }] });
    assert.deepEqual(good.production!.appDomain, { host: "app.iamreal.tw", apple_team_id: TEAM, apps: [{ id: "tw.iamreal.app", android_sha256: PRODUCTION_APP_KEYS }] });
    checkAppDomains(good);
  });

  // The cases below alter the production environment's domain, whose app has signing keys, and the test environment's.
  const domain = good.production!.appDomain as Domain;
  const testDomain = good.test!.appDomain as Domain;
  const withDomain = (appDomain: unknown): Record<string, ConfiguredAppDomain> => ({ production: { kind: "production", appDomain } });
  const withApps = (apps: unknown): Record<string, ConfiguredAppDomain> => withDomain({ ...domain, apps });
  const withTestApps = (apps: unknown): Record<string, ConfiguredAppDomain> => ({ test: { kind: "test", appDomain: { ...testDomain, apps } } });
  const production = domain.apps.find((a) => a.id === "tw.iamreal.app")!;
  const testApp = testDomain.apps.find((a) => a.id === "tw.iamreal.app.test")!;

  const bad: [string, Record<string, ConfiguredAppDomain>][] = [
    ["no app domain", withDomain(undefined)],
    ["an app domain that is not an object", withDomain("app.iamreal.tw")],
    ["the test site's host on the production environment", withDomain({ ...domain, host: "test-app.iamreal.tw" })],
    ["the production site's host on the test environment", { test: { kind: "test", appDomain: { ...testDomain, host: "app.iamreal.tw" } } }],
    ["a host with a path", withDomain({ ...domain, host: "app.iamreal.tw/" })],
    ["no team ID", withDomain({ host: domain.host, apps: domain.apps })],
    ["a team ID in lowercase", withDomain({ ...domain, apple_team_id: "z59t4s2753" })],
    ["a team ID one character short", withDomain({ ...domain, apple_team_id: "Z59T4S275" })],
    ["no app", withApps([])],
    ["the test app on the production site's app domain, with the production app", withApps([production, testApp])],
    ["the test app in place of the production app", withApps([testApp])],
    ["the production app on the test site's app domain, with the test app", withTestApps([production, testApp])],
    ["the production app in place of the test app", withTestApps([production])],
    ["one app more: the development build", withApps([production, { id: "tw.iamreal.app.dev", android_sha256: [] }])],
    ["the same app twice", withApps([production, production])],
    ["another app in place of the test app", withTestApps([{ ...testApp, id: "tw.iamreal.app.tests" }])],
    ["a fingerprint in lowercase", withApps([{ ...production, android_sha256: [production.android_sha256[0]!.toLowerCase()] }])],
    ["a fingerprint without the colons", withApps([{ ...production, android_sha256: [production.android_sha256[0]!.replaceAll(":", "")] }])],
    ["a fingerprint a byte short", withApps([{ ...production, android_sha256: [production.android_sha256[0]!.slice(3)] }])],
    ["a SHA-1 fingerprint", withApps([{ ...production, android_sha256: ["14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42"] }])],
    ["the same fingerprint twice", withApps([{ ...production, android_sha256: [production.android_sha256[0]!, production.android_sha256[0]!] }])],
    ["the production app with no fingerprint", withApps([{ ...production, android_sha256: [] }])],
    ["the test app with no fingerprint", withTestApps([{ ...testApp, android_sha256: [] }])],
    ["fingerprints that are not a list", withApps([{ ...production, android_sha256: production.android_sha256[0] }])],
    ["an app with another key", withApps([{ ...production, sha256: production.android_sha256 }])],
    ["another key on the app domain", withDomain({ ...domain, ios: true })],
  ];
  for (const [what, configured] of bad) {
    test(`does not pass: ${what}`, () => {
      assert.throws(() => checkAppDomains(configured), assert.AssertionError);
    });
  }

});

test("app-domain.md has the one section the page is made from", () => {
  assert.match(copySection("app-domain.md", "測試網站"), /test-app\.iamreal\.tw/);
  assert.match(copySection("app-domain.md", "正式網站"), /`app\.iamreal\.tw`/);
});
