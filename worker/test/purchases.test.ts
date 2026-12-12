// Purchases through HTTP. Both OAuth and the Play API go to this loopback server.
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { type TestWorker, startWorker } from "./harness.ts";
import { darkPicture, lightPicture } from "./face-pictures.ts";
import { START, TEST_SCOPE, freshProofLog, mustSubmit, newCard, publishG3, sub } from "./records.ts";

const product = "support.2027";
const token = "fake+secret/token";
const purchase = { store: "google", credential: token, product_id: product };
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const secrets = { PLAY_CLIENT_EMAIL: "test@example.com", PLAY_PRIVATE_JWK: JSON.stringify(privateKey.export({format: "jwk"})), PLAY_ACK_KEY: "ab".repeat(32) };
const base = "/androidpublisher/v3/applications/tw.iamreal.app.test/purchases/";
let worker: TestWorker;
let settings: typeof secrets & {PROOF_LOG_OBJECT_NAME: string};
let root: string;
let clock = START;
const calls: string[] = [];
const acknowledged = new Set<string>();
const server = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const url = new URL(req.url!, "http://127.0.0.1");
  calls.push(req.method + " " + req.url);
  const json = (value: unknown, status = 200) => {
    res.writeHead(status, {"Content-Type": "application/json"});
    res.end(JSON.stringify(value));
  };
  assert.doesNotMatch(String(req.headers["cf-connecting-ip"]), /^203\.0\.113\./);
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
    return json({access_token: "test-access", expires_in: 3600, token_type: "Bearer"});
  }
  assert.equal(req.headers.authorization, "Bearer test-access");
  assert.ok(url.pathname.startsWith(base));
  const path = url.pathname.slice(base.length);
  if (path === "voidedpurchases") return json({});
  const key = decodeURIComponent(path.split("/").at(-1)!.replace(/:acknowledge$/, ""));
  if (req.method === "POST") {
    assert.equal(path, "products/" + product + "/tokens/" + encodeURIComponent(key) + ":acknowledge");
    assert.deepEqual(JSON.parse(body), {});
    acknowledged.add(key);
    res.writeHead(204).end();
    return;
  }
  assert.equal(path, "productsv2/tokens/" + encodeURIComponent(key));
  if (key === "bad") return json({}, 404);
  return json({
    productLineItem: [{productId: key === "wrong" ? "another" : product, productOfferDetails: {quantity: 1}}],
    purchaseStateContext: {purchaseState: key === "pending" ? "PENDING" : "PURCHASED"},
    testPurchaseContext: {fopType: "TEST"},
    purchaseCompletionTime: clock.toISOString(),
    acknowledgementState: "ACKNOWLEDGEMENT_STATE_" + (acknowledged.has(key) ? "ACKNOWLEDGED" : "PENDING"),
  });
});

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  worker = await startWorker({playOrigin: "http://127.0.0.1:" + address.port});
  await worker.setVerifier("stand-in");
  settings = {...secrets, PROOF_LOG_OBJECT_NAME: await freshProofLog(worker)};
  root = await publishG3(worker);
  await worker.setSettings(settings);
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
  const fields = {name: "測試", credit: "島民證明提供", creditUrl: "", shade: true, licence: "repository", designer: "official", series: null};
  assert.ok((await worker.faces.list({...fields, code: "paid", ink: "light", productId: product, saleEndDate: "2027-12-31"}, ["animals"], await darkPicture())).listed);
  assert.ok((await worker.faces.list({...fields, code: "free", ink: "dark"}, ["animals"], await lightPicture())).listed);
});
after(async () => {
  await worker?.close();
  server.closeAllConnections();
  server.close();
});
let ip = 1;
async function post(path: string, body: object) {
  const res = await worker.fetch("/api/v1/" + path, {method: "POST", body: JSON.stringify(body), headers: {"CF-Connecting-IP": "203.0.113." + ++ip}});
  return {status: res.status, body: await res.json()};
}
const register = (credential: string) => post("purchases", {...purchase, credential});
const error = (error: string, status = 400) => ({status, body: {error}});
const active = {status: 200, body: {status: "active"}};

test("registration has no card, verifies the actual item and acknowledges only completed purchases", async () => {
  await worker.emptyConnectionLog();
  for (const extra of ["device_id","short_id","scoped_id","face_permit"]) assert.deepEqual(await post("purchases",{...purchase,[extra]:"ignored"}),error("malformed"));
  assert.deepEqual(await post("purchases",{...purchase,product_id:"unknown"}),error("product_mismatch"));
  assert.equal(calls.length, 0);
  const pending = await register("pending");
  assert.deepEqual(pending,error("purchase_pending",409));
  assert.deepEqual(await register("bad"),error("purchase_invalid"));
  assert.deepEqual(await register("wrong"),error("product_mismatch"));
  assert.deepEqual(await register(token),active);
  assert.deepEqual(await register(token),active);
  assert.deepEqual([...acknowledged],[token]);
  assert.equal(calls.filter((c) => c.endsWith(":acknowledge")).length,1);
  assert.deepEqual(await worker.connectionLog(),[]);
});

test("a valid purchase moves between permitted cards, never by order number or hash", async () => {
  const card = async (user: string) => {
    const scoped_id = newCard();
    const {face_permit} = await mustSubmit(worker, await sub(worker, scoped_id, root, "threads:" + user), "threads first");
    return {scoped_id, scope_string: TEST_SCOPE, face_permit};
  };
  const a = await card("alice"), b = await card("bob");
  const choose = (who: typeof a, credential = token) => post("card-face", {...who,face:"paid",store:"google",credential});
  const faceOf = async (who: typeof a) => {
    const {body} = await post("card-page", {short_id: who.scoped_id.slice(0,10)});
    return (body as {cards: {face: {code: string} | null}[]}).cards[0]!.face?.code ?? null;
  };
  await worker.emptyConnectionLog();
  const checked = calls.length;
  assert.deepEqual(await choose({...b,face_permit:a.face_permit}),error("permit_card"));
  assert.deepEqual(await post("card-face",{...a,face:"paid",store:"google",credential:token,device_id:"extra"}),error("malformed"));
  assert.equal(calls.length,checked);
  assert.deepEqual(await choose(a,"bad"),error("purchase_invalid"));
  assert.deepEqual(await choose(a,"wrong"),error("product_mismatch"));
  assert.equal((await choose(a)).status,200);
  assert.equal(await faceOf(a),"paid");
  assert.equal((await choose(b)).status,200);
  assert.equal(await faceOf(a),null);
  assert.equal(await faceOf(b),"paid");
  assert.equal((await post("card-face",{...b,face:"free"})).status,200);
  assert.equal((await choose(a)).status,200);
  assert.equal(await faceOf(b),"free");
  assert.deepEqual(await worker.connectionLog(),[]);
  assert.ok(!worker.logLines().join("").includes(token));
});
