// Purchases through HTTP. Both OAuth and the Play API go to this loopback server.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, verify } from "node:crypto";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { startWorker, type TestWorker } from "./harness.ts";
import { darkPicture, lightPicture } from "./face-pictures.ts";
import { day, freshProofLog, mustSubmit, newCard, publishG3, START, sub, TEST_SCOPE } from "./records.ts";

import { apiKey, appleSecrets, chain, issuerCert, pin, rootCert, signingCert, transaction } from "./apple-fixture.ts";

const appleResponses = new Map<string, string | number>();
const appleCalls: string[] = [];
const appleRetryMs = new Map<string, number>();
const product = "support.2027";
const token = "fake+secret/token";
const purchase = { store: "google", credential: token, product_id: product };
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const secrets = { ...appleSecrets, PLAY_CLIENT_EMAIL: "test@example.com", PLAY_PRIVATE_JWK: JSON.stringify(privateKey.export({ format: "jwk" })), PLAY_ACK_KEY: "ab".repeat(32) };
let base = "/androidpublisher/v3/applications/tw.iamreal.app.test/purchases/";
let worker: TestWorker;
let settings: typeof secrets & { PROOF_LOG_OBJECT_NAME: string };
let root: string;
let clock = START;
const calls: string[] = [];
const failGet = new Map<string, number>();
let expireDuringRefresh = false;
const expireOn401 = new Set<string>();
const failAck = new Map<string, number>();
const voided: string[] = [];
let failPage = false;
const completed = new Map<string, string>();
const acknowledged = new Set<string>();
// Hold only the first matching request, leaving other HTTP calls free to finish.
const holds = new Map<string, () => Promise<void>>();
function holdRequest(key: string) {
  let signal!: () => void;
  let release!: () => void;
  const arrived = new Promise<void>(resolve => { signal = resolve; });
  const resume = new Promise<void>(resolve => { release = resolve; });
  holds.set(key, () => {
    holds.delete(key);
    signal();
    return resume;
  });
  const wait = (request: Promise<unknown>) => Promise.race([arrived, request.then(() => assert.fail("Request finished before reaching the fake store"))]);
  return { wait, release };
}
const server = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const url = new URL(req.url!, "http://127.0.0.1");
  const json = (value: unknown, status = 200) => {
    if (status === 401) {
      res.setHeader("X-Test-Store-Unauthorized", "1");
      status = 200;
    }
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };
  assert.doesNotMatch(String(req.headers["cf-connecting-ip"]), /^203\.0\.113\./);
  if (url.pathname.startsWith("/api.storekit")) {
    const id = decodeURIComponent(url.pathname.split("/").at(-1)!);
    const production = url.pathname.startsWith("/api.storekit.apple.com/");
    const host = production ? "api.storekit.apple.com" : "api.storekit-sandbox.apple.com";
    assert.equal(req.url, "/" + host + "/inApps/v1/transactions/" + encodeURIComponent(id));
    assert.equal(req.method, "GET");
    assert.equal(body, "");
    assert.match(req.headers.authorization!, /^Bearer /);
    const [h, p, s] = req.headers.authorization!.slice(7).split(".");
    assert.ok(verify("sha256", Buffer.from(h + "." + p), { key: apiKey.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s!, "base64url")));
    assert.deepEqual(JSON.parse(Buffer.from(h!, "base64url").toString()), { alg: "ES256", typ: "JWT", kid: "test-key" });
    const iat = Math.floor(clock.getTime() / 1000);
    const bundleId = production ? "tw.iamreal.app" : "tw.iamreal.app.test";
    assert.deepEqual(JSON.parse(Buffer.from(p!, "base64url").toString()), { iss: "test-issuer", iat, exp: iat + 300, aud: "appstoreconnect-v1", bid: bundleId });
    appleCalls.push(id);
    const answer = appleResponses.get(id) ?? transaction(id, { bundleId, environment: production ? "Production" : "Sandbox" });
    await holds.get("apple:" + id)?.();
    if (typeof answer === "number") {
      if (answer === 429) res.setHeader("Retry-After", String(clock.getTime() + (appleRetryMs.get(id) ?? 120000)));
      return json({}, answer);
    }
    return json({ signedTransactionInfo: answer });
  }
  calls.push(req.method + " " + req.url);

  if (url.pathname === "/token") {
    const params = new URLSearchParams(body);
    assert.equal(params.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
    const [head, payload, signature] = params.get("assertion")!.split(".");
    assert.equal(JSON.parse(Buffer.from(head!, "base64url").toString()).alg, "RS256");
    const claims = JSON.parse(Buffer.from(payload!, "base64url").toString());
    assert.equal(claims.iss, secrets.PLAY_CLIENT_EMAIL);
    assert.equal(claims.aud, "https://oauth2.googleapis.com/token");
    assert.equal(claims.scope, "https://www.googleapis.com/auth/androidpublisher");
    assert.ok(claims.exp > claims.iat && claims.exp <= claims.iat + 3600);
    assert.ok(verify("RSA-SHA256", Buffer.from(head + "." + payload), publicKey, Buffer.from(signature!, "base64url")));
    if (expireDuringRefresh) {
      expireDuringRefresh = false;
      await advance(2);
    }
    return json({ access_token: "test-access", expires_in: 3600, token_type: "Bearer" });
  }
  assert.equal(req.headers.authorization, "Bearer test-access");
  assert.ok(url.pathname.startsWith(base));
  const path = url.pathname.slice(base.length);
  if (path === "voidedpurchases") {
    if (url.searchParams.has("pageSelection.token")) {
      assert.equal(url.searchParams.get("pageSelection.token"), "page-2");
      if (failPage) return json({}, 503);
      return json({ voidedPurchases: voided.map((purchaseToken) => ({ purchaseToken })) });
    }
    assert.equal(url.searchParams.get("type"), "0");
    assert.ok(Number(url.searchParams.get("startTime")) < Number(url.searchParams.get("endTime")));
    return json({ tokenPagination: { nextPageToken: "page-2" } });
  }
  const key = decodeURIComponent(path.split("/").at(-1)!.replace(/:acknowledge$/, ""));
  if (req.method === "POST") {
    assert.equal(path, "products/" + product + "/tokens/" + encodeURIComponent(key) + ":acknowledge");
    assert.deepEqual(JSON.parse(body), {});
    const held = holds.get(key + ":acknowledge");
    if (held) {
      await held();
      return json({}, 409);
    }
    if (expireOn401.delete(key)) {
      expireDuringRefresh = true;
      return json({}, 401);
    }
    if (failAck.has(key)) return json({}, failAck.get(key));
    acknowledged.add(key);
    if (key === "lost") return json({}, 503);
    res.writeHead(204).end();
    return;
  }
  assert.equal(path, "productsv2/tokens/" + encodeURIComponent(key));
  if (failGet.has(key)) return json({}, failGet.get(key));
  if (key === "bad" || /^[a-f0-9]{64}$/.test(key)) return json({ purchaseStateContext: {}, productLineItem: [], testPurchaseContext: {} });
  if (failAck.has(key) && calls.some((c) => c.endsWith("/" + key + ":acknowledge"))) {
    if (key === "lost-404") return json({}, 404);
    if (key === "lost-pending") return json({ purchaseStateContext: { purchaseState: "PENDING" }, testPurchaseContext: {}, productLineItem: [{ productId: product }] });
  }
  if (key === "slow") return json({}, 429);
  await holds.get(key)?.();
  if (!completed.has(key)) completed.set(key, clock.toISOString());
  return json({
    productLineItem: [{ productId: key === "wrong" ? "another" : product, productOfferDetails: { quantity: 1 } }],
    purchaseStateContext: { purchaseState: key === "pending" ? "PENDING" : "PURCHASED" },
    ...(!key.startsWith("real-") && key !== "other-environment" && { testPurchaseContext: { fopType: "TEST" } }),
    purchaseCompletionTime: completed.get(key),
    acknowledgementState: "ACKNOWLEDGEMENT_STATE_" + (acknowledged.has(key) ? "ACKNOWLEDGED" : "PENDING"),
  });
});

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = "http://127.0.0.1:" + address.port;
  worker = await startWorker({ playOrigin: origin, apple: { origin, pin } });
  await worker.setVerifier("stand-in");
  settings = { ...secrets, PROOF_LOG_OBJECT_NAME: await freshProofLog(worker) };
  root = await publishG3(worker);
  await worker.setSettings(settings);
  await listFaces(worker);
});

async function listFaces(worker: TestWorker) {
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
  const fields = { name: "測試", credit: "島民證明提供", creditUrl: "", shade: true, licence: "repository", designer: "official", series: null };
  // All purchases exercise a listed face whose sale has already ended.
  assert.ok((await worker.faces.list({ ...fields, code: "paid", ink: "light", productId: product, saleEndDate: "2026-11-19" }, ["animals"], await darkPicture())).listed);
  assert.ok((await worker.faces.list({ ...fields, code: "free", ink: "dark" }, ["animals"], await lightPicture())).listed);
}

after(async () => {
  await worker?.close();
  server.closeAllConnections();
  server.close();
});
let ip = 1;
async function post(path: string, body: object) {
  const res = await worker.fetch("/api/v1/" + path, { method: "POST", body: JSON.stringify(body), headers: { "CF-Connecting-IP": "203.0.113." + ++ip } });
  return { status: res.status, body: await res.json() };
}
const register = (credential: string) => post("purchases", { ...purchase, credential });
const error = (error: string, status = 400) => ({ status, body: { error } });
const active = { status: 200, body: { status: "active" } };

test("registration has no card, verifies the actual item and acknowledges only completed purchases", async () => {
  await worker.emptyConnectionLog();
  for (const extra of ["device_id", "short_id", "scoped_id", "face_permit"]) {
    assert.deepEqual(await post("purchases", { ...purchase, [extra]: "ignored" }), error("malformed"));
  }
  assert.deepEqual(await post("purchases", { ...purchase, product_id: "unknown" }), error("product_mismatch"));
  assert.equal(calls.length, 0);
  const pending = await register("pending");
  assert.deepEqual(pending, error("purchase_pending", 409));
  assert.deepEqual(await register("bad"), error("purchase_invalid"));
  assert.deepEqual(await register("wrong"), error("product_mismatch"));
  assert.deepEqual(await register(token), active);
  assert.deepEqual(await register(token), active);
  assert.deepEqual([...acknowledged], [token]);
  assert.equal(calls.filter((c) => c.endsWith(":acknowledge")).length, 1);
  assert.deepEqual(await worker.connectionLog(), []);
});

test("a valid purchase moves between permitted cards, never by order number or hash", async () => {
  const card = async (user: string) => {
    const scoped_id = newCard();
    const { face_permit } = await mustSubmit(worker, await sub(worker, scoped_id, root, "threads:" + user), "threads first");
    return { scoped_id, scope_string: TEST_SCOPE, face_permit };
  };
  const a = await card("alice"), b = await card("alice");
  const choose = (who: typeof a, credential = token) => post("card-face", { ...who, face: "paid", store: "google", credential });
  const faceOf = async (who: typeof a) => {
    const { body } = await post("card-page", { short_id: who.scoped_id.slice(0, 10) });
    return (body as { cards: { face: { code: string } | null }[] }).cards[0]!.face?.code ?? null;
  };
  await worker.emptyConnectionLog();
  const checked = calls.length;
  assert.deepEqual(await choose({ ...b, face_permit: a.face_permit }), error("permit_card"));
  assert.deepEqual(await post("card-face", { ...a, face: "paid", store: "google", credential: token, device_id: "extra" }), error("malformed"));
  assert.equal(calls.length, checked);
  assert.deepEqual(await choose(a, createHash("sha256").update(token).digest("hex")), error("purchase_invalid"));
  assert.deepEqual(await choose(a, "bad"), error("purchase_invalid"));
  assert.deepEqual(await choose(a, "wrong"), error("product_mismatch"));
  assert.equal((await choose(a)).status, 200);
  assert.equal(await faceOf(a), "paid");
  assert.equal((await choose(b)).status, 200);
  assert.equal(await faceOf(a), null);
  assert.equal(await faceOf(b), "paid");
  assert.equal((await post("card-face", { ...b, face: "free" })).status, 200);
  assert.equal((await choose(a)).status, 200);
  assert.equal(await faceOf(b), "free");
  assert.deepEqual(await worker.connectionLog(), []);
  assert.ok(!worker.logLines().join("").includes(token));
});

async function advance(seconds: number) {
  clock = new Date(clock.getTime() + seconds * 1000);
  await worker.setClock(clock);
}
const reads = (key: string) => calls.filter((c) => c.endsWith("/tokens/" + encodeURIComponent(key))).length;

test("a lost response is checked, transient failures keep only a sealed retry, and revoked jobs stop", async () => {
  assert.deepEqual(await register("slow"), error("busy", 503));
  assert.deepEqual(await register("lost"), active);
  assert.equal(reads("lost"), 2);
  for (const key of ["try-again", "void-job", "unknown-400"]) {
    failAck.set(key, key === "unknown-400" ? 400 : 503);
    assert.deepEqual(await register(key), error("busy", 503));
  }
  for (const key of ["lost-404", "lost-pending"]) failAck.set(key, 503);
  assert.deepEqual(await register("lost-404"), error("busy", 503));
  assert.deepEqual(await register("lost-pending"), error("purchase_pending", 409));
  voided.push("void-job");
  failAck.clear();
  const before = calls.length;
  await advance(65);
  await worker.runSchedule();
  assert.ok(acknowledged.has("try-again"));
  const retried = ["try-again", "unknown-400", "lost-404"];
  assert.deepEqual(calls.slice(before).filter((c) => c.includes("/tokens/")).map((c) => c.split("/").at(-1)).sort(), retried.flatMap(k => [k, k + ":acknowledge"]).sort());
  await advance(65);
  const after = calls.length;
  await worker.runSchedule();
  assert.equal(calls.length, after);
  assert.deepEqual(await register("void-job"), error("purchase_revoked"));
});

test("a rotated key cannot unlock a job, expiration removes it even if the shop is disabled", async () => {
  failAck.set("rotate", 503);
  assert.deepEqual(await register("rotate"), error("busy", 503));
  await worker.setSettings({ ...settings, PLAY_ACK_KEY: "cd".repeat(32) });
  const before = reads("rotate");
  await advance(65);
  await worker.runSchedule();
  assert.equal(reads("rotate"), before);
  assert.match(worker.logLines().join(""), /purchase_ack_decrypt_failed/);
  await worker.setSettings({ ...settings, PLAY_ACK_KEY: "" });
  assert.deepEqual(await register("disabled"), error("busy", 503));
  assert.equal(reads("disabled"), 0);
  const scoped_id = newCard();
  const { face_permit } = await mustSubmit(worker, await sub(worker, scoped_id, root, "threads:alice"), "threads first");
  const free = { scope_string: TEST_SCOPE, scoped_id, face_permit, face: "free" };
  assert.equal((await post("card-face", free)).status, 200);
  assert.deepEqual(await post("card-face", { ...free, face: "paid", credential: "rotate", store: "google" }), error("busy", 503));
  const since = worker.logLines().length;
  await advance(56);
  await worker.proofLog.runAlarm();
  assert.match(worker.logLines().slice(since).join(""), /purchase_ack_near_deadline/);
  await advance(60);
  await worker.proofLog.runAlarm();
  assert.match(worker.logLines().join(""), /purchase_ack_expired/);
  await worker.setSettings(settings);
  await worker.runSchedule();
  assert.equal(reads("rotate"), before);
  failAck.clear();
});

test("a daily refund after rebuild removes only the current assignment and cannot be undone by stale Play replies", async () => {
  await freshShop();
  await worker.runSchedule();
  const id = newCard();
  const { face_permit } = await mustSubmit(worker, await sub(worker, id, root, "threads:alice"), "threads first");
  const choice = { face_permit, scoped_id: id, scope_string: TEST_SCOPE, face: "paid", store: "google", credential: token };
  assert.equal((await post("card-face", choice)).status, 200);
  const page = async () => (await worker.fetch("/p/" + id.slice(0, 10))).text();
  await worker.proofLog.holdAlarm(true);
  assert.ok(await worker.proofLog.beginRebuild("paid-faces"));
  for (let n = 0; (await worker.proofLog.rebuildStatus())!.status === "running"; n++) {
    assert.ok(n < 20);
    await worker.proofLog.runAlarm();
  }
  assert.equal((await worker.proofLog.rebuildStatus())!.status, "swapped");
  assert.match(await page(), /proof-card face-picture/);
  voided.push(token);
  failPage = true;
  await advance(86400);
  await worker.runSchedule();
  assert.match(await page(), /proof-card face-picture/);
  failPage = false;
  const restarts = calls.filter((c) => c.includes("startTime="));
  await advance(3600);
  await worker.runSchedule();
  assert.equal(calls.filter((c) => c.includes("startTime=")).length, restarts.length + 1);
  assert.equal(calls.filter((c) => c.includes("startTime=")).at(-1), restarts.at(-1));
  assert.match(await page(), /proof-card face-island/);
  assert.deepEqual(await register(token), error("purchase_revoked"));
  const fresh = newCard();
  const proof = await mustSubmit(worker, await sub(worker, fresh, root, "threads:alice"), "threads first");
  assert.deepEqual(await post("card-face", { ...choice, scoped_id: fresh, face_permit: proof.face_permit }), error("purchase_revoked"));
  for (const f of await worker.files("proof-log/")) assert.ok(!new TextDecoder().decode(f.bytes).includes(token));
  for (const value of [token, encodeURIComponent(token), "test-access", secrets.PLAY_CLIENT_EMAIL, secrets.PLAY_ACK_KEY]) {
    assert.ok(!worker.logLines().join("").includes(value));
  }
});

test("signed permits need no card fields, and a later refund leaves a free choice intact", async () => {
  clock = START;
  const key = "5a".repeat(32);
  const name = await freshProofLog(worker, { facePermitKey: key });
  root = await publishG3(worker);
  await worker.setSettings({ ...secrets, PROOF_LOG_OBJECT_NAME: name, FACE_PERMIT_KEY: key });
  const id = newCard();
  const { face_permit } = await mustSubmit(worker, await sub(worker, id, root, "threads:alice"), "threads first");
  const paid = { face_permit, face: "paid", store: "google", credential: "signed" };
  assert.deepEqual(await post("card-face", { face_permit, face: "paid" }), error("purchase_required"));
  assert.equal((await post("card-face", paid)).status, 200);
  assert.equal(await worker.faces.unlist("paid"), "done");
  assert.deepEqual(await post("card-face", paid), error("face_unknown"));
  const page = async () => (await worker.fetch("/p/" + id.slice(0, 10))).text();
  assert.match(await page(), /proof-card face-island/);
  assert.equal(await worker.faces.relist("paid"), "done");
  assert.match(await page(), /proof-card face-picture/);
  assert.equal((await post("card-face", { face_permit, face: "free" })).status, 200);
  voided.push("signed");
  await worker.runSchedule();
  assert.deepEqual(await register("signed"), error("purchase_revoked"));
  assert.match(await page(), /proof-card face-picture/);
});

test("the package and test context are enforced and a flood from distinct IPs has a shared cap", async () => {
  assert.deepEqual(await register("other-environment"), error("purchase_invalid"));
  const config = { packageName: "tw.iamreal.app.test", allowTest: true, perMinute: 1, perDay: 1000 };
  const request = async (play: object) => {
    await worker.setSettings({ ...settings, PLAY: play });
    return register("bad");
  };
  await advance(120);
  const before = calls.length;
  assert.deepEqual(await request({ ...config, packageName: "tw.iamreal.app" }), error("busy", 503));
  assert.deepEqual(await request({ ...config, perDay: 0 }), error("busy", 503));
  assert.equal(calls.length, before);
  assert.deepEqual(await request(config), error("purchase_invalid"));
  assert.deepEqual(await request(config), error("busy", 503));
  assert.equal(calls.length, before + 1);
});

async function freshProduction() {
  clock = START;
  const log = await freshProofLog(worker, { kind: "production" });
  const play = { packageName: "tw.iamreal.app", perMinute: 30, perDay: 1000, allowTest: false };
  base = "/androidpublisher/v3/applications/tw.iamreal.app/purchases/";
  const production = { ...secrets, PROOF_LOG_OBJECT_NAME: log, PROOF_LOG_KIND: "production", PLAY: play };
  await worker.setSettings(production);
  return production;
}

test("production rejects test payments by default and stops retries three days from completion", async () => {
  const production = await freshProduction();
  assert.deepEqual(await register("test-on-production"), error("purchase_invalid"));
  await worker.setSettings({ ...production, PLAY: { ...production.PLAY, allowTest: true } });
  assert.deepEqual(await register("test-on-production"), active);
  await worker.setSettings(production);
  failAck.set("real-outage", 503);
  failAck.set("real-hour", 503);
  for (const key of failAck.keys()) assert.deepEqual(await register(key), error("busy", 503));
  failAck.delete("real-hour");
  await advance(3600);
  await worker.runSchedule();
  assert.ok(acknowledged.has("real-hour"));
  assert.ok(!acknowledged.has("real-outage"));
  const since = worker.logLines().length;
  await advance(70 * 3600);
  await worker.runSchedule();
  assert.match(worker.logLines().slice(since).join(""), /purchase_ack_near_deadline/);
  const previous = reads("real-outage");
  failAck.clear();
  await advance(3600);
  await worker.proofLog.runAlarm();
  await worker.runSchedule();
  assert.equal(reads("real-outage"), previous);
  assert.ok(!acknowledged.has("real-outage"));
});

test("Publisher 401 refreshes once, rechecks after a failed acknowledgement and keeps the job through a GET outage", async () => {
  await freshProduction();
  const key = "real-auth";
  const before = calls.length;
  failAck.set(key, 401);
  assert.deepEqual(await register(key), error("busy", 503));
  const requests = calls.slice(before).map(c => c === "POST /token" ? "oauth" : c.split(" ")[0]);
  if (requests[0] === "oauth") requests.shift();
  assert.deepEqual(requests, ["GET", "POST", "oauth", "POST", "oauth", "GET"]);
  assert.match(worker.logLines().join(""), /purchase_play_authorization_failed/);
  failAck.clear();
  failGet.set(key, 401);
  await advance(3600);
  await worker.runSchedule();
  assert.equal(reads(key), 4);
  assert.ok(!acknowledged.has(key));
  failGet.set(key, 403);
  await advance(3600);
  await worker.runSchedule();
  assert.equal(reads(key), 5);
  failGet.clear();
  await advance(3600);
  await worker.runSchedule();
  assert.ok(acknowledged.has(key));
  assert.equal(reads(key), 6);
  await advance(3600);
  await worker.runSchedule();
  assert.equal(reads(key), 6);
});

async function freshShop() {
  clock = START;
  base = "/androidpublisher/v3/applications/tw.iamreal.app.test/purchases/";
  settings = { ...secrets, PROOF_LOG_OBJECT_NAME: await freshProofLog(worker) };
  root = await publishG3(worker);
  await worker.setSettings(settings);
}

test("without an acknowledgement key the shop still collects revocations and alerts", async () => {
  await freshShop();
  const key = "missing-key";
  assert.deepEqual(await register(key), active);
  voided.push(key);
  await worker.setSettings({ ...settings, PLAY_ACK_KEY: "" });
  const since = worker.logLines().length;
  await worker.runSchedule();
  assert.match(worker.logLines().slice(since).join(""), /purchase_ack_key_unavailable/);
  assert.deepEqual(await register(key), error("busy", 503));
  await worker.setSettings(settings);
  assert.deepEqual(await register(key), error("purchase_revoked"));
});

async function permittedCard(credential: string, store = "google") {
  const scoped_id = newCard();
  const { face_permit } = await mustSubmit(worker, await sub(worker, scoped_id, root, "threads:alice"), "threads first");
  return {
    choose: () => post("card-face", { face_permit, scope_string: TEST_SCOPE, scoped_id, face: "paid", store, credential }),
    free: () => post("card-face", { face_permit, scope_string: TEST_SCOPE, scoped_id, face: "free" }),
    without: () => post("card-face", { face_permit, scope_string: TEST_SCOPE, scoped_id, face: "paid" }),
    page: async () => (await worker.fetch("/p/" + scoped_id.slice(0, 10))).text(),
  };
}

test("a void before the first local record defeats a delayed successful restore", { timeout: 15000 }, async () => {
  await freshShop();
  const key = "void-before-first";
  acknowledged.add(key);
  const a = await permittedCard(key);
  const hold = holdRequest(key);
  const pending = a.choose();
  try {
    await hold.wait(pending);
    voided.push(key);
    await worker.runSchedule();
  } finally {
    hold.release();
  }
  assert.deepEqual(await pending, error("purchase_revoked"));
  assert.match(await a.page(), /proof-card face-island/);
  assert.deepEqual(await register(key), error("purchase_revoked"));
});

test("two cards use the same purchase concurrently and only the last committed choice survives", { timeout: 15000 }, async () => {
  await freshShop();
  const key = "concurrent";
  acknowledged.add(key);
  const a = await permittedCard(key);
  const b = await permittedCard(key);
  const hold = holdRequest(key);
  const first = a.choose();
  try {
    await hold.wait(first);
    assert.equal((await b.choose()).status, 200);
    assert.match(await b.page(), /proof-card face-picture/);
  } finally {
    hold.release();
  }
  assert.equal((await first).status, 200);
  assert.match(await a.page(), /proof-card face-picture/);
  assert.match(await b.page(), /proof-card face-island/);
});

test("a failed first scan keeps the same end but respects the moving 30-day lower bound", async () => {
  await freshShop();
  const latest = () => new URL(calls.filter(c => c.includes("startTime=")).at(-1)!.slice(4), "http://127.0.0.1").searchParams;
  failPage = true;
  try {
    await worker.runSchedule();
  } finally {
    failPage = false;
  }
  const first = latest();
  await advance(3600);
  await worker.runSchedule();
  assert.equal(latest().get("endTime"), first.get("endTime"));
  assert.equal(Number(latest().get("startTime")) - Number(first.get("startTime")), 3600_000);
});

test("clear purchases on the named test log before switching, and never accept a late write there", { timeout: 15000 }, async () => {
  await freshShop();
  const card = await permittedCard("before-clear");
  assert.equal((await card.choose()).status, 200);
  failAck.set("clear-job", 503);
  assert.deepEqual(await register("clear-job"), error("busy", 503));
  failAck.clear();
  const name = settings.PROOF_LOG_OBJECT_NAME;
  await worker.setSettings({ ...settings, clearPurchasesFor: name + "-other" });
  await worker.proofLog.restart();
  assert.match(await card.page(), /proof-card face-picture/);
  const since = worker.logLines().length;
  const hold = holdRequest("in-flight");
  const pending = register("in-flight");
  try {
    await hold.wait(pending);
    await worker.setSettings({ ...settings, clearPurchasesFor: name });
    await worker.proofLog.restart();
  } finally {
    hold.release();
  }
  assert.deepEqual(await pending, error("busy", 503));
  assert.match(await card.page(), /proof-card face-island/);
  assert.deepEqual(await register("after-clear"), error("busy", 503));
  assert.ok(worker.logLines().slice(since).some(l => l.includes(JSON.stringify({ event: "test_purchases_cleared", object: name }))));
  await worker.setSettings(settings);
  await worker.proofLog.restart();
  assert.deepEqual(await register("after-clear"), error("busy", 503));
  const before = reads("clear-job");
  await advance(65);
  await worker.runSchedule();
  assert.equal(reads("clear-job"), before);
  assert.ok(!acknowledged.has("clear-job"));
  await freshShop();
  assert.deepEqual(await register("after-clear"), active);
});

test("the test clearing step cannot retire a production log", async () => {
  const env = await freshProduction();
  const name = env.PROOF_LOG_OBJECT_NAME;
  assert.deepEqual(await register("real-keep"), active);
  await worker.setSettings({ ...env, clearPurchasesFor: name });
  await worker.proofLog.restart();
  assert.deepEqual(await register("real-keep"), active);
});

for (const source of ["foreground", "scheduled"]) {
  test(source + " acknowledgement never sends the token again when OAuth refresh crosses expiry", async () => {
    await freshShop();
    const key = "expiry-" + source;
    completed.set(key, clock.toISOString());
    if (source === "scheduled") {
      failAck.set(key, 403);
      assert.deepEqual(await register(key), error("busy", 503));
      failAck.delete(key);
    }
    await advance(179);
    const before = calls.length;
    expireOn401.add(key);
    const result = source === "scheduled" ? await worker.runSchedule() : await register(key);
    const sent = calls.slice(before).filter(c => c.includes(key) || c === "POST /token");
    assert.deepEqual(sent.map(c => c === "POST /token" ? "oauth" : c.split(" ")[0]).slice(-3), ["GET", "POST", "oauth"]);
    assert.equal(sent.filter(c => c.includes(key)).length, 2);
    assert.ok(!acknowledged.has(key));
    if (source === "foreground") assert.deepEqual(result, error("purchase_invalid"));
    await advance(3600);
    await worker.runSchedule();
    assert.ok(!acknowledged.has(key));
  });
}

test("resubmission keeps the earlier deadline together with its authenticated ciphertext", async () => {
  await freshShop();
  const keys = ["later-completion", "earlier-completion"];
  for (const key of keys) {
    failAck.set(key, 403);
    assert.deepEqual(await register(key), error("busy", 503));
  }
  await advance(30);
  completed.set("later-completion", clock.toISOString());
  completed.set("earlier-completion", new Date(START.getTime() - 30_000).toISOString());
  for (const key of keys) assert.deepEqual(await register(key), error("busy", 503));
  const before = keys.map(reads);
  await advance(65);
  await worker.runSchedule();
  // A mismatched IV, deadline or ciphertext would have prevented these retries.
  assert.deepEqual(keys.map(reads), before.map(n => n + 2));
  failAck.clear();
  // The revised earlier deadline is at 150 seconds, the original at 180.
  for (const advanceBy of [56, 30]) {
    const since = worker.logLines().length;
    await advance(advanceBy);
    await worker.proofLog.runAlarm();
    assert.match(worker.logLines().slice(since).join(""), /purchase_ack_expired/);
  }
  await worker.runSchedule();
  assert.deepEqual(keys.map(reads), before.map(n => n + 2));
});

test("a foreground resend cannot move the original deadline past an OAuth refresh", async () => {
  await freshShop();
  const key = "cannot-extend";
  failAck.set(key, 403);
  assert.deepEqual(await register(key), error("busy", 503));
  failAck.delete(key);
  await advance(179);
  completed.set(key, new Date(START.getTime() + 30_000).toISOString());
  expireOn401.add(key);
  assert.deepEqual(await register(key), error("purchase_invalid"));
  assert.ok(!acknowledged.has(key));
  await worker.runSchedule();
  assert.ok(!acknowledged.has(key));
});

test("registration and face selection both see a pending acknowledgement and converge after a duplicate reply", { timeout: 15000 }, async () => {
  await freshShop();
  const key = "duplicate";
  const card = await permittedCard(key);
  const hold = holdRequest(key + ":acknowledge");
  const registration = register(key);
  try {
    await hold.wait(registration);
    assert.equal((await card.choose()).status, 200);
  } finally {
    hold.release();
  }
  assert.deepEqual(await registration, active);
  assert.equal(calls.filter(c => c.endsWith("/" + key + ":acknowledge")).length, 2);
  assert.equal(reads(key), 3);
  assert.match(await card.page(), /proof-card face-picture/);
});

test("a face permit that expires during verification cannot change the card", { timeout: 15000 }, async () => {
  await freshShop();
  const key = "expiring-permit";
  acknowledged.add(key);
  const card = await permittedCard(key);
  const hold = holdRequest(key);
  const pending = card.choose();
  try {
    await hold.wait(pending);
    await advance(31 * 60);
  } finally {
    hold.release();
  }
  assert.deepEqual(await pending, error("permit_expired"));
  assert.match(await card.page(), /proof-card face-island/);
});

const appleRegister = (credential: string) => post("purchases", { store: "apple", credential, product_id: product });

test("Apple registration verifies a restore against the signed original transaction", async () => {
  await freshShop();
  const id = "90071992547409931";
  // The API decides the first registration even for an older, superseded JWS.
  assert.deepEqual(await appleRegister(transaction(id, { revocationDate: 1 })), active);
  const restored = transaction(id, { transactionId: "90071992547409932" });
  assert.deepEqual(await appleRegister(restored), active);
  assert.equal(appleCalls.at(-1), id);
  appleResponses.set(id, transaction(id, { revocationDate: clock.getTime() }));
  assert.deepEqual(await appleRegister(restored), error("purchase_revoked"));
  appleResponses.delete(id);
  assert.deepEqual(await appleRegister(restored), error("purchase_revoked"));
});

test("Apple refuses malformed chains, signatures and unrelated entitlements before lookup", async () => {
  await freshShop();
  await advance(240);
  const before = appleCalls.length;
  const id = "2000000000000009";
  const valid = transaction(id);
  const flip = (base64: string) => base64.slice(0, -6) + (base64.at(-6) === "a" ? "b" : "a") + base64.slice(-5);
  const leaf = chain[0]!, issuer = chain[1]!, anchor = chain[2]!;
  const changed = (cert: string) => transaction(id, {}, { x5c: [cert, issuer, anchor] });
  for (const credential of [
    valid + ".", flip(valid),
    ...[63, 65].map(n => valid.slice(0, valid.lastIndexOf(".") + 1) + Buffer.alloc(n).toString("base64url")),
    transaction(id, {}, { b64: true }), transaction(id, {}, { b64: false }),
    transaction(id, {}, '{"alg":"none","alg":"ES256","x5c":' + JSON.stringify(chain) + '}'),
    transaction(id, { signedDate: Date.parse("2019-12-31T23:59:59Z") }),
    transaction(id, {}, { alg: "none" }), transaction(id, {}, { crit: ["unknown"] }),
    ...[[leaf, issuer], [issuer, leaf, anchor], [leaf, issuer, flip(anchor)], [leaf, flip(issuer), anchor],
        [leaf, issuerCert({ marker: false }), anchor], [leaf, issuerCert({ ca: false }), anchor],
        [leaf, issuerCert({ expired: true }), anchor]].map(x5c => transaction(id, {}, { x5c })),
    changed(flip(leaf)), changed("MAA="), changed(Buffer.concat([Buffer.from(leaf, "base64"), Buffer.of(0)]).toString("base64")),
    ...[{ marker: false }, { usage: true }, { issuer: "Other" }, { ca: true }, { expired: true },
        { extra: Buffer.from("300b06022a030101ff04020500", "hex") }].map(opt => changed(signingCert(opt))),
    ...[{ bundleId: "tw.iamreal.app" }, { environment: "Production" }, { environment: "Xcode" }, { type: "Consumable" },
      { inAppOwnershipType: "FAMILY_SHARED" }, { inAppOwnershipType: "ASSIGNED" }, { originalTransactionId: 123 },
      { revocationDate: null }, { signedDate: clock.getTime() + 61000 }].map(fields => transaction(id, fields)),
  ]) assert.deepEqual(await appleRegister(credential), error("purchase_invalid"));
  await advance(60);
  assert.deepEqual(await appleRegister(transaction(id, { productId: "another" })), error("product_mismatch"));
  assert.equal(appleCalls.length, before);
  assert.deepEqual(await appleRegister(valid), active);
});

for (const store of ["apple", "google"]) {
  test(store + " transfers one purchase, then rolls back only its current assignment on a refund", { timeout: 30000 }, async () => {
    await freshShop();
    const id = "2000000000000081";
    const credential = store === "apple" ? transaction(id) : id;
    const a = await permittedCard(credential, store), b = await permittedCard(credential, store);
    await worker.emptyConnectionLog();
    assert.deepEqual(await a.without(), error("purchase_required"));
    const hold = holdRequest(store === "apple" ? "apple:" + id : id);
    const choice = a.choose();
    try {
      await hold.wait(choice);
      assert.equal((await b.choose()).status, 200);
      assert.match(await b.page(), /proof-card face-picture/);
    } finally {
      hold.release();
    }
    assert.equal((await choice).status, 200);
    assert.match(await b.page(), /proof-card face-island/);
    assert.equal((await b.free()).status, 200);
    assert.match(await a.page(), /proof-card face-picture/);
    await worker.proofLog.holdAlarm(true);
    assert.ok(await worker.proofLog.beginRebuild("paid-faces"));
    for (let n = 0; (await worker.proofLog.rebuildStatus())!.status === "running"; n++) {
      assert.ok(n < 20);
      await worker.proofLog.runAlarm();
    }
    assert.equal((await worker.proofLog.rebuildStatus())!.status, "swapped");
    assert.match(await a.page(), /proof-card face-picture/);
    if (store === "apple") appleResponses.set(id, transaction(id, { revocationDate: clock.getTime() }));
    else voided.push(id);
    await advance(86400);
    await worker.runSchedule();
    assert.match(await a.page(), /proof-card face-island/);
    assert.match(await b.page(), /proof-card face-picture/);
    appleResponses.delete(id);
    assert.deepEqual(await post("purchases", { store, credential, product_id: product }), error("purchase_revoked"));
    assert.deepEqual(await worker.connectionLog(), []);
    assert.ok(!worker.logLines().join("").includes(id));
    await worker.proofLog.runAlarm();
    const files = await worker.files("proof-log/");
    assert.ok(files.length);
    for (const file of files) assert.ok(!new TextDecoder().decode(file.bytes).includes(id));
  });
}

test("Apple 401 alerts and a failed transfer leaves both cards unchanged", async () => {
  await freshShop();
  const id = "2000000000000791";
  const credential = transaction(id);
  const a = await permittedCard(credential, "apple"), b = await permittedCard(credential, "apple");
  assert.equal((await a.choose()).status, 200);
  const start = worker.logLines().length;
  appleResponses.set(id, 401);
  assert.deepEqual(await b.choose(), error("busy", 503));
  assert.match(worker.logLines().slice(start).join(""), /purchase_apple_authorization_failed/);
  appleResponses.set(id, 404);
  assert.deepEqual(await b.choose(), error("busy", 503));
  assert.match(await a.page(), /proof-card face-picture/);
  assert.match(await b.page(), /proof-card face-island/);
  appleResponses.delete(id);
  assert.equal((await b.choose()).status, 200);
});

test("Apple retries a persistent lookup failure each hour without rescanning successful purchases", async () => {
  await freshShop();
  await advance(840);
  const bad = "2000000000000077", good = "2000000000000078";
  for (const id of [bad, good]) assert.deepEqual(await appleRegister(transaction(id)), active);
  appleResponses.set(bad, 403);
  const at = appleCalls.length;
  await worker.runSchedule();
  await advance(3600);
  await worker.runSchedule();
  appleResponses.set(bad, transaction(bad, { revocationDate: clock.getTime() }));
  await advance(3600);
  await worker.runSchedule();
  assert.deepEqual(appleCalls.slice(at), [bad, good, bad, bad]);
  appleResponses.delete(bad);
  assert.deepEqual(await appleRegister(transaction(bad)), error("purchase_revoked"));
  assert.deepEqual(await appleRegister(transaction(good)), active);
});

test("Apple scans in bounded pages, keeps moving after failures and warns only past seven days", { timeout: 60000 }, async () => {
  await freshShop();
  await advance(960);
  const keys = Array.from({ length: 62 }, (_, i) => String(1000000000 + i));
  for (let i = 0; i < keys.length; i++) {
    if (i && i % 25 === 0) await advance(60);
    assert.deepEqual(await appleRegister(transaction(keys[i]!)), active);
  }
  const first = keys[0]!, last = keys.at(-1)!;
  appleResponses.set(first, 404);
  appleResponses.set(last, transaction(last, { revocationDate: clock.getTime() }));
  const at = appleCalls.length;
  await worker.runSchedule();
  assert.deepEqual(appleCalls.slice(at), keys.slice(0, 60));
  await worker.runSchedule();
  assert.equal(appleCalls.length, at + 60);
  const since = worker.logLines().length;
  assert.doesNotMatch(worker.logLines().join(""), /purchase_apple_scan_overdue/);
  await advance(7 * 86400);
  await worker.proofLog.restart();
  appleResponses.set(first, transaction(first, { revocationDate: clock.getTime() }));
  const hold = holdRequest("apple:" + last);
  const completing = worker.runSchedule();
  try {
    await hold.wait(completing);
    assert.doesNotMatch(worker.logLines().slice(since).join(""), /purchase_apple_scan_overdue/);
    await advance(1);
  } finally {
    hold.release();
  }
  await completing;
  assert.match(worker.logLines().slice(since).join(""), /purchase_apple_scan_overdue/);
  assert.deepEqual(appleCalls.slice(at + 60).sort(), [first, ...keys.slice(60)]);
  for (const id of [first, last]) {
    appleResponses.delete(id);
    assert.deepEqual(await appleRegister(transaction(id)), error("purchase_revoked"));
  }
});

test("a revocation beats a delayed Apple restore even before the first local purchase", { timeout: 15000 }, async () => {
  await freshShop();
  const id = "2000000000000071";
  const token = transaction(id);
  const card = await permittedCard(token, "apple");
  const hold = holdRequest("apple:" + id);
  const pending = card.choose();
  try {
    await hold.wait(pending);
    appleResponses.set(id, transaction(id, { revocationDate: clock.getTime() }));
    assert.deepEqual(await appleRegister(token), error("purchase_revoked"));
  } finally {
    appleResponses.delete(id);
    hold.release();
  }
  assert.deepEqual(await pending, error("purchase_revoked"));
  assert.match(await card.page(), /proof-card face-island/);
});

test("Apple rechecks the permit after lookup and cannot write to a cleared test log", { timeout: 15000 }, async () => {
  await freshShop();
  const id = "2000000000000072";
  const token = transaction(id);
  const card = await permittedCard(token, "apple");
  const hold = holdRequest("apple:" + id);
  const pending = card.choose();
  try {
    await hold.wait(pending);
    await advance(1860);
  } finally {
    hold.release();
  }
  assert.deepEqual(await pending, error("permit_expired"));
  assert.match(await card.page(), /proof-card face-island/);
  const next = await permittedCard(token, "apple");
  assert.equal((await next.choose()).status, 200);
  const scan = holdRequest("apple:" + id);
  const schedule = worker.runSchedule();
  try {
    await scan.wait(schedule);
    await worker.setSettings({ ...settings, clearPurchasesFor: settings.PROOF_LOG_OBJECT_NAME });
    await worker.proofLog.restart();
  } finally {
    scan.release();
  }
  await schedule;
  assert.match(await next.page(), /proof-card face-island/);
  await worker.setSettings(settings);
  await worker.proofLog.restart();
  assert.deepEqual(await appleRegister(token), error("busy", 503));
  const at = appleCalls.length;
  await advance(86400);
  await worker.runSchedule();
  assert.equal(appleCalls.length, at);
});

test("Apple lookup errors never revoke, activate or fall back to another environment", async () => {
  await freshShop();
  await advance(480);
  const id = "2000000000000010";
  const credential = transaction(id);
  const before = appleCalls.length;
  for (const answer of [400, 401, 403, 404, 500, "bad", transaction(id, { productId: "wrong" }),
    transaction(id, { originalTransactionId: "another" }), transaction(id, { transactionId: "another", revocationDate: 1 }),
    transaction(id, { environment: "Production" }), transaction(id, { revocationDate: "bad" }), 429]) {
    appleResponses.set(id, answer);
    assert.deepEqual(await appleRegister(credential), error("busy", 503));
  }
  appleResponses.delete(id);
  await advance(119);
  assert.deepEqual(await appleRegister(credential), error("busy", 503));
  assert.equal(appleCalls.length - before, 12);
  await advance(1);
  assert.deepEqual(await appleRegister(credential), active);
  assert.deepEqual(await appleRegister(transaction(id, { revocationDate: 1 })), active);
  const prod = await freshProduction();
  await advance(720);
  const official = transaction(id, { bundleId: "tw.iamreal.app", environment: "Production" });
  await worker.setSettings({ ...prod, APPLE: { bundleId: "tw.iamreal.app", environment: "Production", perDay: 1000, perMinute: 30 } });
  assert.deepEqual(await appleRegister(credential), error("purchase_invalid"));
  assert.deepEqual(await appleRegister(official), active);
});

const sandboxSettings = { bundleId: "tw.iamreal.app.test", environment: "Sandbox", perMinute: 30, perDay: 2 };

test("Apple spends the shared quota only after local verification, never during a pause", async () => {
  await freshShop();
  const id = "2000000000000101";
  const credential = transaction(id);
  // A new UTC day for the site's counters, independent of prior tests.
  await day(worker, 2);
  clock = new Date(START.getTime() + 2 * 86400_000);
  const card = await permittedCard(credential, "apple");
  const invalid = await permittedCard(transaction(id, { bundleId: "other" }), "apple");
  await worker.setSettings({ ...settings, APPLE: sandboxSettings });
  const before = appleCalls.length;
  assert.deepEqual(await invalid.choose(), error("purchase_invalid"));
  assert.deepEqual(await appleRegister("bad"), error("purchase_invalid"));
  assert.deepEqual(await appleRegister(transaction(id, { environment: "Production" })), error("purchase_invalid"));
  assert.deepEqual(await appleRegister(transaction(id, { productId: "another" })), error("product_mismatch"));
  assert.equal(appleCalls.length, before);
  appleResponses.set(id, 429);
  assert.deepEqual(await appleRegister(credential), error("busy", 503));
  appleResponses.delete(id);
  await advance(60);
  assert.deepEqual(await appleRegister(credential), error("busy", 503));
  assert.equal(appleCalls.length, before + 1);
  await advance(60);
  assert.equal((await card.choose()).status, 200);
  assert.deepEqual(await appleRegister(credential), error("busy", 503));
  assert.deepEqual(await card.choose(), error("busy", 503));
  assert.deepEqual(await appleRegister("bad"), error("purchase_invalid"));
  assert.deepEqual(await invalid.choose(), error("purchase_invalid"));
  assert.equal(appleCalls.length, before + 2);
});

test("an excessive Apple Retry-After pauses both paths for only an hour and alerts", async () => {
  await freshShop();
  await advance(3 * 86400);
  const id = "2000000000000102", token = transaction(id);
  assert.deepEqual(await appleRegister(token), active);
  const since = worker.logLines().length;
  appleResponses.set(id, 429);
  appleRetryMs.set(id, 24 * 3600_000);
  assert.deepEqual(await appleRegister(token), error("busy", 503));
  appleResponses.delete(id);
  appleRetryMs.delete(id);
  const at = appleCalls.length;
  await advance(3599);
  await worker.runSchedule();
  assert.deepEqual(await appleRegister(token), error("busy", 503));
  assert.equal(appleCalls.length, at);
  await advance(1);
  assert.deepEqual(await appleRegister(token), active);
  await worker.runSchedule();
  assert.deepEqual(appleCalls.slice(at), [id, id]);
  assert.match(worker.logLines().slice(since).join(""), /purchase_apple_retry_after_capped/);
});

test("an unconfigured Apple store is quiet, partial settings and bad keys stop before scanning", async () => {
  await freshShop();
  const site = { PROOF_LOG_OBJECT_NAME: settings.PROOF_LOG_OBJECT_NAME };
  const token = transaction("2000000000000103");
  await advance(4 * 86400);
  assert.deepEqual(await appleRegister(token), active);
  const at = appleCalls.length;
  const configEvent = /purchase_apple_configuration_unavailable/;
  await worker.setSettings({ ...site, APPLE: null });
  const disabled = worker.logLines().length;
  await worker.runSchedule();
  assert.deepEqual(await appleRegister(token), error("busy", 503));
  assert.doesNotMatch(worker.logLines().slice(disabled).join(""), configEvent);

  for (const config of [site, { ...settings, APPLE_PRIVATE_JWK: "{" },
    { ...settings, APPLE_PRIVATE_JWK: JSON.stringify(apiKey.publicKey.export({ format: "jwk" })) }]) {
    await worker.setSettings(config);
    const start = worker.logLines().length;
    await worker.runSchedule();
    assert.match(worker.logLines().slice(start).join(""), configEvent);
    assert.deepEqual(await appleRegister(token), error("busy", 503));
    assert.doesNotMatch(worker.logLines().slice(start).join(""), /purchase_apple_lookup_failed|purchase_unavailable/);
  }
  assert.equal(appleCalls.length, at);
  await worker.setSettings(settings);
  await worker.runSchedule();
  assert.equal(appleCalls.length, at + 1);
});

test("Apple accepts a signed JWS at 8192 characters and refuses an extra character before lookup", async () => {
  await freshShop();
  await advance(5 * 86400);
  // ES256 uses 86 characters and the two separators use two. Align the
  // header to a full base64 quantum so the payload can fill the rest.
  const id = "2000000000000104";
  const head = JSON.stringify({ alg: "ES256", x5c: chain });
  const padded = head.padEnd(Math.ceil(head.length / 3) * 3);
  const empty = transaction(id, { padding: "" }, padded);
  const used = Buffer.from(empty.split(".")[1]!, "base64url").length;
  const length = (8192 - 88) * 3 / 4 - padded.length - used;
  const exact = transaction(id, { padding: "x".repeat(length) }, padded);
  assert.equal(exact.length, 8192);
  const before = appleCalls.length;
  assert.deepEqual(await appleRegister(exact), active);
  assert.deepEqual(await appleRegister(exact + "x"), error("malformed"));
  assert.equal(appleCalls.length, before + 1);
});

test("a pinned Apple root with pathLen zero cannot issue an intermediate", async () => {
  const anchor = rootCert(0);
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const other = await startWorker({ apple: {
    origin: "http://127.0.0.1:" + address.port,
    pin: createHash("sha256").update(Buffer.from(anchor, "base64")).digest("hex"),
  } });
  try {
    await other.setClock(START);
    await other.setSettings(appleSecrets);
    await listFaces(other);
    const credential = transaction("2000000000000105", {}, { x5c: [chain[0], chain[1], anchor] });
    const before = appleCalls.length;
    const res = await other.fetch("/api/v1/purchases", {
      method: "POST", body: JSON.stringify({ store: "apple", credential, product_id: product }),
    });
    assert.deepEqual({ status: res.status, body: await res.json() }, error("purchase_invalid"));
    assert.equal(appleCalls.length, before);
  } finally {
    await other.close();
  }
});
