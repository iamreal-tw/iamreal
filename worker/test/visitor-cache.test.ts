import assert from "node:assert/strict";
import { test } from "node:test";
import { darkPicture } from "./face-pictures.ts";
import { minuteWithRoom, startWorker } from "./harness.ts";
import { CARD_A, CLEARED_ON, cardStarting, pagesWorld, r } from "./pages.ts";
import { START, freshProofLog, mustSubmit, publishG3, sub } from "./records.ts";

test("cached HTML reapplies the visitor TTL and age after the cache rewrites headers", async (t) => {
  // Load the Worker module without pulling Workers runtime types into the Node test project.
  const { readVisitorCache } = (await import(new URL("../src/visitor-cache.ts", import.meta.url).href)) as {
    readVisitorCache(cache: Pick<Cache, "match">, key: Request): Promise<Response | undefined>;
  };
  const startedAt = Date.parse("2026-11-20T00:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: startedAt + 6_050 });
  const cache = {
    async match() {
      return new Response("proof page", { headers: {
        "X-Visitor-Cache-Started-At": String(startedAt),
        "Cache-Control": "public, max-age=14400, must-revalidate",
        "Expires": "Fri, 20 Nov 2026 04:00:00 GMT",
        "CDN-Cache-Control": "max-age=14400",
        "Cloudflare-CDN-Cache-Control": "max-age=14400",
        "Surrogate-Control": "max-age=14400",
        "Age": "135",
        "CF-Cache-Status": "HIT",
        "X-Content-Type-Options": "nosniff",
      } });
    },
  };
  const hit = await readVisitorCache(cache, new Request("https://example.test/p/7K2Q9FM4XD"));
  assert.ok(hit);
  assert.deepEqual(Object.fromEntries(hit.headers), {
    "age": "7",
    "cache-control": "public, max-age=60, must-revalidate",
    "cf-cache-status": "HIT",
    "content-type": "text/plain;charset=UTF-8",
    "x-content-type-options": "nosniff",
  });
  assert.equal(await hit.text(), "proof page");
});

test("a burst of card page requests shares the warm cache without bypassing the Worker", async (t) => {
  const worker = await startWorker({ visitorCache: true });
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await pagesWorld(worker, "2026-11-18", [r("2026-11-06", cardStarting(CARD_A), "threads:alice")]);
  const path = `/p/${CARD_A}`;
  const reads = async (): Promise<number> => Number(await (await worker.fetch("/__test/proof-log/card-page-reads")).json());

  async function burst(): Promise<{ worker: number; proofLog: number }> {
    await worker.seen();
    await reads();
    await Promise.all(Array.from({ length: 12 }, async () => {
      const reply = await worker.fetch(path);
      assert.equal(reply.status, 200);
      assert.match(await reply.text(), /@alice/);
    }));
    return { worker: (await worker.seen()).filter((line) => line === `GET ${path}`).length, proofLog: await reads() };
  }

  const cold = await burst();
  const warm = await burst();
  t.diagnostic(JSON.stringify({ cold, warm }));
  assert.equal(cold.worker, 12);
  assert.deepEqual(warm, { worker: 12, proofLog: 0 });
});

test("a missing card, a changed account, a changed face and a withdrawal reach visitors within one minute", async (t) => {
  const worker = await startWorker({ visitorCache: true });
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker, { clearedOn: CLEARED_ON });
  const root = await publishG3(worker);
  const card = cardStarting(CARD_A);
  const path = `/p/${CARD_A}`;
  const get = () => worker.fetch(path);
  const clock = (seconds: number) => worker.setClock(new Date(START.getTime() + seconds * 1_000));

  assert.equal((await get()).status, 404);
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
  await clock(59);
  const missing = await get();
  assert.deepEqual([missing.status, missing.headers.get("Cache-Control"), missing.headers.get("Age")], [404, "public, max-age=60, must-revalidate", "59"]);
  await clock(60);
  const original = await get();
  const originalPage = await original.text();
  assert.equal(original.status, 200);
  assert.match(originalPage, /<title>[^<]*@alice/);

  // Both the account and the card's face can change while the same HTML is cached.
  await mustSubmit(worker, await sub(worker, card, root, "threads:bob"), "threads switch");
  assert.equal(await worker.faces.setCategory("glass", "海棠花玻璃", 1, []), "done");
  const listed = await worker.faces.list({
    code: "glass-night", name: "海棠花玻璃・夜晚", credit: "以 AI 繪製", creditUrl: "",
    ink: "light", shade: true, licence: "repository", designer: "official", series: null,
  }, ["glass"], await darkPicture());
  assert.ok(listed.listed, JSON.stringify(listed));
  await worker.faces.choose(card, "glass-night");
  await clock(119);
  const hit = await get();
  assert.equal(hit.headers.get("Age"), "59");
  assert.equal(hit.headers.get("X-Visitor-Cache-Started-At"), null);
  assert.equal(await hit.text(), originalPage);
  await clock(120);
  const changed = await (await get()).text();
  assert.match(changed, /<title>[^<]*@bob/);
  assert.match(changed, /\/face-img\//);
  assert.ok(changed.includes('href="/designers/official"'));
  const facePage = await worker.fetch("/faces/glass-night");
  assert.equal(facePage.headers.get("Cache-Control"), "no-store");
  assert.doesNotMatch(await facePage.text(), /class="face-related"/);

  await clock(121);
  await mustSubmit(worker, await sub(worker, card, root), "threads withdraw");
  await clock(179);
  assert.equal(await (await get()).text(), changed);
  await clock(180);
  assert.doesNotMatch(await (await get()).text(), /class="proof-card/);
});

test("a cached page still has a per-IP limit and requests with credentials do not use it", async (t) => {
  const worker = await startWorker({ visitorCache: true, rateLimits: { RATE_PAGES: 3 } });
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await pagesWorld(worker, "2026-11-18", [r("2026-11-06", cardStarting(CARD_A), "threads:alice")]);
  await minuteWithRoom();
  const path = `/p/${CARD_A}`;
  const request = (more: Record<string, string> = {}, init: RequestInit = {}) =>
    worker.fetch(path, { ...init, headers: { "CF-Connecting-IP": "192.0.2.42", ...more } });
  const warm = await request();
  assert.equal(warm.status, 200);
  await worker.overloadProofLog(true);
  // Another IP can use the same entry, even with an ignored tracking parameter.
  assert.equal((await worker.fetch(`${path}?v=1`, { headers: { "CF-Connecting-IP": "192.0.2.43" } })).status, 200);
  assert.equal((await request({ Cookie: "visitor=example" })).status, 503);
  const head = await request({}, { method: "HEAD" });
  assert.equal(head.status, 503);
  assert.equal(await head.text(), "");
  const limited = await request();
  assert.deepEqual([limited.status, limited.headers.get("Cache-Control"), limited.headers.get("Retry-After")], [429, "no-store", "60"]);
  await worker.overloadProofLog(false);
  assert.equal((await worker.fetch(path, { headers: { "CF-Connecting-IP": "192.0.2.43" } })).status, 200);
});

test("lookups and pagination do not read or fill the shared HTML cache", async (t) => {
  const worker = await startWorker({ visitorCache: true });
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await pagesWorld(worker, "2026-11-18", [r("2026-11-06", cardStarting(CARD_A), "threads:alice")]);
  const list = await worker.fetch("/proof-log");
  assert.equal(list.status, 200);
  const original = await list.text();
  const lookup = await worker.fetch("/proof-log?q=%3Cb%3E", { redirect: "manual" });
  assert.equal(lookup.headers.get("Cache-Control"), "no-store");
  assert.match(await lookup.text(), /value="&lt;b&gt;"/);
  const redirect = await worker.fetch("/proof-log?q=alice", { redirect: "manual" });
  assert.deepEqual([redirect.status, redirect.headers.get("Location"), redirect.headers.get("Cache-Control")], [303, "/threads/@alice", "no-store"]);
  await worker.overloadProofLog(true);
  assert.equal((await worker.fetch("/proof-log?after=1")).status, 503);
  assert.equal(await (await worker.fetch("/proof-log")).text(), original);
});

test("a page read before a purge cannot populate the new generation", async () => {
  const cache = new Map<string, Response>();
  const local = {
    match: async (key: Request) => cache.get(key.url)?.clone(),
    put: async (key: Request, response: Response) => { cache.set(key.url, response); },
    delete: async (key: Request) => cache.delete(key.url),
  };
  const { visitorPageKey, invalidateVisitorPages } = await import(new URL("../src/visitor-cache.ts", import.meta.url).href);
  const page = new Request("https://example.test/p/7K2Q9FM4XD");
  const old = await visitorPageKey(local, page, "test", null);
  await invalidateVisitorPages(local, new URL(page.url), "test", null);
  await local.put(old, new Response("old name"));
  const current = await visitorPageKey(local, page, "test", null);
  assert.notEqual(old.url, current.url);
  assert.equal(await local.match(current), undefined);
});
