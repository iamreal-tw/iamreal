// The check of a deployed site that needs no card (test/site-check.ts), run
// on the local Worker: it passes on a Worker as it is deployed, and each
// thing it is for makes it fail. The data domain is the simulated R2 bucket,
// with the CORS rule the maintainer set on the real one: GET from every origin.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { gzipSync } from "node:zlib";
import { provingKeyPath } from "iamreal-protocol/circuits.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CRL_TIME, freshProofLog, publishCrl, tw } from "./records.ts";
import { type Reader, checkSite } from "./site-check.ts";

/** The date the pages of this test's proof log say it was last cleared on: the test's own, not wrangler.jsonc's. It is the day the proof log's object first runs. */
const CLEARED_ON = "2026-11-20";
const SITE_ORIGIN = "https://test.iamreal.tw";
const FIXTURE_KEYS = [
  { keySha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824", raw: "hello" },
  { keySha256: "486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7", raw: "world" },
].map((key) => ({ ...key, keyBytes: Buffer.byteLength(key.raw), gzipSha256: createHash("sha256").update(gzipSync(key.raw)).digest("hex") }));
const KEY_HEADERS = {
  "Content-Type": "application/gzip",
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Cache-Control": "public, max-age=31536000, immutable",
};

let worker: TestWorker;
let proofFiles: string;
before(async () => {
  // A card proof page of made-up files, with a script of the site's own as the built page has: the check asks
  // whether the page is there, and what scripts it has.
  proofFiles = mkdtempSync(join(tmpdir(), "site-check-"));
  writeFileSync(join(proofFiles, "index.html"), '<!DOCTYPE html><title>proof</title><script type="module" crossorigin src="/proof/assets/index.js"></script><body></body>');
  worker = await startWorker({ proofFiles, publishFaceMap: "test" });
  await freshProofLog(worker, { clearedOn: CLEARED_ON });
  // A usable CRL of each issuer key, dated 2026-11-20 in Taiwan.
  await publishCrl(worker, { issuer: "G2", number: 1, thisUpdate: CRL_TIME });
  await publishCrl(worker, { issuer: "G3", number: 1, thisUpdate: CRL_TIME });
  // The proof log's object starts on 2026-11-20, and is published at the next midnight.
  await worker.fetch("/api/v1/fingerprint");
  await worker.setClock(tw("2026-11-21", "00:00:00"));
  await worker.proofLog.runAlarm();
});
after(async () => {
  await worker.close();
  rmSync(proofFiles, { recursive: true, force: true });
});

const site: Reader = (path, headers) => worker.fetch(path, { redirect: "manual", headers: { ...headers } });
/** The data domain: the files of the bucket, with the headers they were stored with, readable from the pages of every site. */
const data: Reader = async (path, headers) => {
  const file = (await worker.files(path.slice(1))).find((f) => `/${f.key}` === path);
  if (file === undefined) return new Response(null, { status: 404 });
  const etag = `"${file.etag}"`;
  const unchanged = headers?.["If-None-Match"] === etag;
  return new Response(unchanged ? null : new Uint8Array(file.bytes), {
    status: unchanged ? 304 : 200,
    headers: { ETag: etag, "Cache-Control": file.cacheControl ?? "", ...(headers?.Origin !== undefined && { "Access-Control-Allow-Origin": "*" }) },
  });
};

const keys: Reader = async (path, headers) => {
  const key = FIXTURE_KEYS.find((key) => provingKeyPath(key) === path);
  assert.ok(key, `unexpected key request ${path}`);
  if (headers?.Origin === "https://example.com" || headers?.Origin === "https://iamreal.tw") return new Response();
  assert.equal(headers?.Origin, SITE_ORIGIN);
  return new Response(new Uint8Array(gzipSync(key.raw)), { headers: KEY_HEADERS });
};

const keyWith = (path: string, answer: (headers?: Readonly<Record<string, string>>) => Response): Reader =>
  (p, headers) => p === path ? Promise.resolve(answer(headers)) : keys(p, headers);

type Parts = Parameters<typeof checkSite>[0];
const AS_DEPLOYED: Parts = { site, data, keys, faceMap: true, today: "2026-11-21", clearedOn: CLEARED_ON, provingKeys: FIXTURE_KEYS };
/** What each failing line is about: its text up to the problem. */
const failed = async (parts: Partial<Parts>): Promise<string[]> => (await checkSite({ ...AS_DEPLOYED, ...parts })).filter((l) => !l.ok).map((l) => l.what);
/** The site, with the answer for one path changed. */
const siteWith = (path: string, change: (res: Response, body: string, headers?: Readonly<Record<string, string>>) => Response): Reader => async (p, headers) => {
  const res = await site(p, headers);
  return p === path ? change(res, await res.text(), headers) : res;
};
/** The data domain, with the answer for one path replaced. */
const dataWith = (path: string, answer: (res: Response, headers?: Readonly<Record<string, string>>) => Response | Promise<Response>): Reader => async (p, headers) => {
  const res = await data(p, headers);
  return p === path ? answer(res, headers) : res;
};
/** Fails exactly the line that starts with `line`. */
async function failsOnly(parts: Partial<Parts>, line: string, saying?: RegExp): Promise<void> {
  const lines = await failed(parts);
  assert.equal(lines.length, 1, lines.join("\n") || `nothing failed, ${line} should have`);
  assert.ok(lines[0]!.startsWith(`${line}: `), lines[0]);
  if (saying !== undefined) assert.match(lines[0]!, saying);
}

test("every check passes on the Worker as it is deployed, with a card proof page and CRLs of both issuer keys", async () => {
  const lines = await checkSite(AS_DEPLOYED);
  assert.deepEqual(lines.filter((l) => !l.ok), []);
  assert.equal(lines.length, 39, "a line for each thing checked");
  // The day after, before the alarm of midnight has run, the last line is yesterday's: that passes too.
  assert.deepEqual(await failed({ today: "2026-11-22" }), []);
});

test("downloads both proving keys and rejects missing, inaccessible or invalid gzip files", async () => {
  for (const key of FIXTURE_KEYS) {
    const path = provingKeyPath(key);
    await failsOnly({ keys: keyWith(path, () => new Response(null, { status: 404 })) }, `the proving key domain: GET ${path}`, /HTTP 404/);
  }
  const path = provingKeyPath(FIXTURE_KEYS[0]!);
  const cases = [
    ["hello", { "Access-Control-Allow-Origin": "https://example.com" }, /Access-Control-Allow-Origin/],
    ["hello", { "Access-Control-Allow-Origin": "*" }, /Access-Control-Allow-Origin/],
    ["hello", { "Cache-Control": "public, max-age=31536000" }, /Cache-Control/],
    ["hello", { "Content-Type": "application/octet-stream" }, /gzip HTTP metadata/],
    ["hello", { "Content-Encoding": "gzip" }, /gzip HTTP metadata/],
    ["hi", {}, /uncompressed length/],
    ["world", {}, /uncompressed SHA-256/],
  ] as const;
  for (const [raw, headers, reason] of cases) {
    const reader = keyWith(path, () => new Response(new Uint8Array(gzipSync(raw)), { headers: { ...KEY_HEADERS, ...headers } }));
    await failsOnly({ keys: reader }, `the proving key domain: GET ${path}`, reason);
  }
  const gzip = gzipSync("hello");
  const altered = [
    [gzipSync("hello", { level: 1 }), /public gzip SHA-256 differs from R2/],
    [Buffer.concat([gzip, Buffer.from([0])]), /gzip has trailing data or another member/],
    [Buffer.concat([gzip, gzipSync("")]), /gzip has trailing data or another member/],
  ] as const;
  for (const [body, reason] of altered) {
    await failsOnly({
      keys: keyWith(path, () => new Response(new Uint8Array(body), { headers: KEY_HEADERS })),
    }, `the proving key domain: GET ${path}`, reason);
  }
  await failsOnly({
    keys: keyWith(path, (headers) => headers?.Origin === "https://example.com"
      ? new Response()
      : new Response(new Uint8Array(gzipSync("hello")), {
        headers: { ...KEY_HEADERS, "Access-Control-Allow-Origin": headers!.Origin! },
      })),
  }, `the proving key domain: GET ${path}`, /set for https:\/\/iamreal\.tw/);
});

test("a CRL older than 3 days fails, and so does an issuer key without a usable CRL", async () => {
  // The proof log's own date is another line's to judge: here it is published on the day asked about.
  const publishedOn = (date: string): Reader => siteWith("/api/v1/fingerprint", (res, body) => new Response(body.replace("2026-11-21", date), { headers: res.headers }));
  const fingerprintsOn = (date: string): Reader => dataWith("/proof-log/fingerprints.jsonl", async (res) => new Response((await res.text()).replace("2026-11-21", date), { headers: res.headers }));
  const on = (date: string): Partial<Parts> => ({ today: date, site: publishedOn(date), data: fingerprintsOn(date) });
  assert.deepEqual(await failed(on("2026-11-23")), []);
  const late = await failed(on("2026-11-24"));
  assert.equal(late.length, 2, late.join("\n"));
  assert.match(late[0]!, /G2.*2026-11-20/);
  assert.match(late[1]!, /G3.*2026-11-20/);
  const withoutG2 = dataWith("/crl/index.jsonl", async (res) => new Response((await res.text()).split("\n").filter((l) => !l.includes('"G2"')).join("\n"), { headers: res.headers }));
  await failsOnly({ data: withoutG2 }, "the data domain: a usable CRL of G2 at most 3 days old", /no usable CRL of G2/);
});

test("a page: another status, a header missing, a cookie, no noindex in the page, another date beside the mark; each fails", async () => {
  const without = (name: string) => (res: Response, body: string): Response => {
    const headers = new Headers(res.headers);
    headers.delete(name);
    return new Response(body, { status: res.status, headers });
  };
  await failsOnly({ site: siteWith("/faq", without("Content-Security-Policy")) }, "GET /faq", /Content-Security-Policy/);
  await failsOnly({ site: siteWith("/proof-log", without("X-Robots-Tag")) }, "GET /proof-log", /X-Robots-Tag/);
  const withoutRevalidation = (res: Response, body: string): Response => {
    const headers = new Headers(res.headers);
    headers.set("Cache-Control", "public, max-age=60");
    return new Response(body, { status: res.status, headers });
  };
  await failsOnly({ site: siteWith("/proof-log", withoutRevalidation) }, "GET /proof-log", /must-revalidate/);
  await failsOnly({ site: siteWith("/proof-log", (res, body) => new Response(body, { status: 500, headers: res.headers })) }, "GET /proof-log", /status is 500/);
  // The page of a card that is not on the proof log must be a 404, whatever it says.
  await failsOnly({ site: siteWith("/p/7K2Q9FM4XD", (res, body) => new Response(body, { status: 200, headers: res.headers })) }, "GET /p/7K2Q9FM4XD", /status is 200/);
  const withCookie = (res: Response, body: string): Response => {
    const headers = new Headers(res.headers);
    headers.append("Set-Cookie", "a=b");
    return new Response(body, { status: res.status, headers });
  };
  await failsOnly({ site: siteWith("/", withCookie) }, "GET /", /cookie/);
  await failsOnly({ site: siteWith("/verify", (res, body) => new Response(body.replace('<meta name="robots" content="noindex">', ""), { status: res.status, headers: res.headers })) }, "GET /verify", /noindex/);
  const otherDate = await failed({ clearedOn: "2026-11-22" });
  assert.equal(otherDate.length, 14, otherDate.join("\n"));
  assert.ok(otherDate.every((w) => w.includes("the date 2026-11-22")), otherDate.join("\n"));
});

test("a script added to a page on its way to a browser fails: one of another origin, or one written into the page", async () => {
  // What a proxy in front of the site does: only a request that accepts HTML gets the page with the script.
  const adding = (script: string): Reader =>
    siteWith("/faq", (res, body, headers) => new Response(headers?.Accept === "text/html" ? body.replace("</body>", `${script}</body>`) : body, { status: res.status, headers: res.headers }));
  const line = "no page has a script that is not a file of this site";
  await failsOnly({ site: adding('<script type="module" src="https://example.com/beacon.js"></script>') }, line, /\/faq has <script type="module" src="https:\/\/example\.com/);
  await failsOnly({ site: adding('<script src="//example.com/a.js"></script>') }, line, /\/faq/);
  await failsOnly({ site: adding("<script>1</script>") }, line, /\/faq has <script>/);
  // A block of data is none (the timeline on the pages of hanging a proof); one that only says it is data, and could run, is.
  await failsOnly({ site: adding('<script type="application/json" id="x" async>1</script>') }, line, /\/faq has <script type="application\/json" id="x" async>/);
  // The card proof page is read for the same.
  const added = siteWith("/proof", (res, body, headers) => new Response(headers?.Accept === "text/html" ? body.replace("</body>", '<script type="module" src="https://example.com/beacon.js"></script></body>') : body, { status: res.status, headers: res.headers }));
  await failsOnly({ site: added }, line, /\/proof has <script type="module" src="https:\/\/example\.com/);
});

test("a site without the card proof page, one that still has its help page, a style sheet kept by caches: each fails", async () => {
  await failsOnly({ site: siteWith("/proof", () => new Response(null, { status: 404 })) }, "GET /proof", /404/);
  await failsOnly({ site: siteWith("/proof/help.html", () => new Response("<p>help</p>", { status: 200 })) }, "GET /proof/help.html", /200/);
  await failsOnly({ site: siteWith("/pages.css", (res, body) => new Response(body, { headers: { ...Object.fromEntries(res.headers), "cache-control": "public, max-age=60" } })) }, "GET /pages.css", /Cache-Control/);
});

test("config: the production log's platforms, another age for CRLs, an answer a cache may keep; each fails", async () => {
  const config = (change: (c: Record<string, unknown>) => void, headers?: Record<string, string>): Reader =>
    siteWith("/api/v1/config", (res, body) => {
      const c = JSON.parse(body) as Record<string, unknown>;
      change(c);
      return new Response(JSON.stringify(c), { headers: { ...Object.fromEntries(res.headers), ...headers } });
    });
  await failsOnly({ site: config((c) => (c.platforms = (c.platforms as { platform: string }[]).filter((p) => p.platform !== "test-example"))) }, "GET /api/v1/config", /platforms/);
  await failsOnly({ site: config((c) => (c.crl_max_age_days = 7)) }, "GET /api/v1/config", /crl_max_age_days/);
  await failsOnly({ site: config(() => undefined, { "cache-control": "public, max-age=60" }) }, "GET /api/v1/config", /Cache-Control/);
});

test("the fingerprint file: a last line that is not what the API answers fails; no file passes only when the API says nothing was published", async () => {
  const line = `{"date":"2026-11-20","count":0,"fingerprint":"${"0".repeat(64)}"}\n`;
  await failsOnly({ data: dataWith("/proof-log/fingerprints.jsonl", () => new Response(line)) }, "the data domain: the last line of /proof-log/fingerprints.jsonl is what GET /api/v1/fingerprint answers", /ends with/);
  // The file is gone and the API still answers a date: the bucket was emptied under a proof log that was published.
  const noFile = dataWith("/proof-log/fingerprints.jsonl", () => new Response(null, { status: 404 }));
  await failsOnly({ data: noFile }, "the data domain: the last line of /proof-log/fingerprints.jsonl is what GET /api/v1/fingerprint answers", /there is no file/);
});

test("a proof log that was never published passes on the day it was cleared and the two days after, and no longer", async () => {
  // As after a clearing: no file, no date.
  const neverPublished = siteWith("/api/v1/fingerprint", (res) => new Response(`{"date":null,"count":0,"fingerprint":"${"0".repeat(64)}"}`, { headers: res.headers }));
  const noFile = dataWith("/proof-log/fingerprints.jsonl", () => new Response(null, { status: 404 }));
  // Cleared on 2026-11-20: the first line is due at the midnight of the 21st, or of the 22nd if the object first ran on the 21st.
  assert.deepEqual(await failed({ site: neverPublished, data: noFile, today: "2026-11-20" }), []);
  assert.deepEqual(await failed({ site: neverPublished, data: noFile, today: "2026-11-22" }), []);
  // The 23rd: the object does not publish. (The CRLs of the 20th are still young enough that day.)
  await failsOnly({ site: neverPublished, data: noFile, today: "2026-11-23" }, "GET /api/v1/fingerprint: the proof log was published today or yesterday, or was cleared at most 2 days ago and not published yet", /nothing was published yet.*2026-11-20; today is 2026-11-23/);
});

test("a proof log whose daily publication stopped fails: the last line is older than yesterday", async () => {
  await failsOnly({ today: "2026-11-23" }, "GET /api/v1/fingerprint: the proof log was published today or yesterday, or was cleared at most 2 days ago and not published yet", /"2026-11-21"; today is 2026-11-23/);
});

test("the data domain's CORS: not allowing the site fails, and so does allowing the site only", async () => {
  const line = "the data domain: CORS allows every origin (Access-Control-Allow-Origin: *)";
  const stripped = (res: Response): Headers => {
    const headers = new Headers(res.headers);
    headers.delete("Access-Control-Allow-Origin");
    return headers;
  };
  await failsOnly({ data: dataWith("/crl/index.jsonl", (res) => new Response(res.body, { headers: stripped(res) })) }, line, new RegExp(`for ${SITE_ORIGIN}`));
  // The rule before 2026-11-30 (#664): the site's origin only.
  const siteOnly = dataWith("/crl/index.jsonl", (res, headers) => {
    const out = stripped(res);
    if (headers?.Origin === SITE_ORIGIN) out.set("Access-Control-Allow-Origin", SITE_ORIGIN);
    return new Response(res.body, { headers: out });
  });
  await failsOnly({ data: siteOnly }, line, new RegExp(`for ${SITE_ORIGIN}, Access-Control-Allow-Origin is "${SITE_ORIGIN}"`));
});

test("the face map must be readable cross-origin and revalidate with its ETag", async () => {
  const line = "the data domain: GET /face-map.jsonl";
  const path = "/face-map.jsonl";
  await failsOnly({ data: dataWith(path, () => new Response(null, { status: 404 })) }, line, /404/);
  for (const header of ["Access-Control-Allow-Origin", "ETag", "Cache-Control"]) {
    await failsOnly({ data: dataWith(path, res => {
      res.headers.delete(header);
      return res;
    }) }, line, new RegExp(header));
  }
  await failsOnly({ data: dataWith(path, res => res.status === 304 ? new Response() : res) }, line, /304/);
  assert.deepEqual(await failed({ faceMap: false, data: dataWith(path, () => { throw new Error("not published"); }) }), []);
});

test("on the local Worker of `pnpm local` (local: true), the data is the site's own origin: no CORS is asked, and a proof log that was never published passes whenever it was cleared", async () => {
  const noCors: Reader = async (p, headers) => {
    const res = await data(p, headers);
    const out = new Headers(res.headers);
    out.delete("Access-Control-Allow-Origin");
    return new Response(res.body, { status: res.status, headers: out });
  };
  const lines = await checkSite({ ...AS_DEPLOYED, data: noCors, local: true });
  assert.deepEqual(lines.filter((l) => !l.ok), []);
  assert.equal(lines.length, 34, "the two lines about Cloudflare's running of the proof log are not there");
  assert.ok(!lines.some((l) => l.what.startsWith("the data domain: CORS") || l.what.startsWith("GET /api/v1/fingerprint: the proof log was published")));
  // A local proof log publishes only on a midnight the command was running over: never published, long after the clearing, passes.
  const neverPublished = siteWith("/api/v1/fingerprint", (res) => new Response(`{"date":null,"count":0,"fingerprint":"${"0".repeat(64)}"}`, { headers: res.headers }));
  const noFile = dataWith("/proof-log/fingerprints.jsonl", () => new Response(null, { status: 404 }));
  assert.deepEqual(await failed({ site: neverPublished, data: noFile, today: "2026-11-23", local: true }), []);
  // The rest is checked as on the deployed site: a CRL older than 3 days still fails.
  assert.ok((await failed({ local: true, today: "2026-11-30" })).some((l) => l.startsWith("the data domain: a usable CRL of G2")));
});
