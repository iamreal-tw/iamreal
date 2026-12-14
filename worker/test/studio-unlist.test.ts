import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { FACE_CACHE, FACES_CACHE, FACES_KEY, FACES_TYPE, archivedFaceKey, faceKey, facePageCopyKey, facesOfLines } from "../src/face-list.ts";
import type { Unlisting, UnlistStatus } from "../src/studio-listing.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "./access.ts";
import { block } from "./copy.ts";
import { CARD_A, cardStarting, getPage, pagesWorld, r } from "./pages.ts";
import { START } from "./records.ts";
import { darkPicture, lightPicture } from "./face-pictures.ts";
import { startWorker, type TestWorker } from "./harness.ts";
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";

const designer = "ds-7k2q9fm4";
const picture = await darkPicture();
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
let worker: TestWorker;
async function start(enabled: boolean) {
  const backend = await startWorker(enabled ? { publicationTerms: "a".repeat(64) } : {});
  await backend.faces.setCategory("animals", "動物", 1, []);
  return backend;
}
const origin = "https://" + ADMIN.host;
const key = await signingKey("test-key");
const headers = { Origin: origin, "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(START)) };
before(async () => {
  worker = await start(true);
  await worker.setAccessCerts(certsOf(key));
  await worker.setClock(START);
});
after(() => worker.close());

async function listed(code: string, backend = worker, light = false): Promise<Unlisting> {
  const id = hash(code).slice(0, 32);
  const receipt = await backend.faces.listForStudio({
    id, code, designer, threads: "alice", name: "黑熊", series: null, categories: ["animals"], terms: REVIEW_TERMS_SHA256,
    picture: light ? await lightPicture() : picture, ink: light ? "dark" : "light", shade: light ? "none" : "standard",
  });
  assert.equal(receipt.came, "listed");
  return { designer, code, version: 1, operation: hash(JSON.stringify(["unlist", id, designer, code, 1])) };
}

async function ask(query: unknown, method = "self-unlist", backend = worker): Promise<UnlistStatus> {
  const response = await backend.fetch("/__test/faces/" + method, { method: "POST", body: JSON.stringify(query) });
  assert.equal(response.status, 200);
  return response.json();
}
const history = async () => new TextDecoder().decode((await worker.files(FACES_KEY))[0]?.bytes);

test("studio copies only the owner's verified, currently public original", async () => {
  const { code } = await listed("copy-source");
  const before = await history();
  const query = { designer, code };
  const copy = (source: unknown, backend = worker) => backend.fetch("/__test/faces/copy-picture", { method: "POST", body: JSON.stringify(source) });
  const found = await copy(query);
  assert.equal(found.status, 200);
  assert.equal(found.headers.get("Content-Type"), "image/png");
  assert.equal(found.headers.get("X-Picture-SHA256"), hash(picture));
  assert.deepEqual(new Uint8Array(await found.arrayBuffer()), picture);
  for (const source of [{ ...query, designer: "ds-aaaaaaaa" }, { ...query, designer: "official" }, { ...query, url: "https://example.com/" },
    { ...query, sha256: hash(picture) }, { ...query, ink: "light" }, { ...query, code: "missing" }]) {
    assert.deepEqual(await (await copy(source)).json(), { result: "refused" });
  }
  assert.equal(await history(), before);
  const wrongAppearance = before.split("\n").map(raw => {
    if (!raw) return raw;
    const line = JSON.parse(raw);
    return line.action === "list" && line.code === code ? JSON.stringify({ ...line, shade: "deep" }) : raw;
  }).join("\n");
  await worker.putFile(FACES_KEY, wrongAppearance, FACES_CACHE, FACES_TYPE);
  assert.deepEqual(await (await copy(query)).json(), { result: "unavailable" });
  await worker.putFile(FACES_KEY, before, FACES_CACHE, FACES_TYPE);
  const key = faceKey(hash(picture));
  await worker.putFile(key, "wrong", FACE_CACHE, "image/png");
  assert.deepEqual(await (await copy(query)).json(), { result: "unavailable" });
  await worker.putFile(key, picture, FACE_CACHE, "image/png");
  assert.equal((await worker.fetch("/__test/faces/remove-during-read", { method: "PUT", body: JSON.stringify({ code, key }) })).status, 204);
  assert.deepEqual(await (await copy(query)).json(), { result: "unavailable" });
  assert.ok((await worker.faces.now()).faces.find(face => face.code === code)?.unlistedAt);
  assert.deepEqual(await (await copy(query)).json(), { result: "refused" });
});

test("the review edition cannot self-unlist even an owned listing", async () => {
  const closed = await start(false);
  try {
    const query = await listed("disabled", closed);
    assert.equal((await ask(query, "self-unlist", closed)).result, "refused");
    const response = await closed.fetch("/__test/faces/copy-picture", { method: "POST", body: JSON.stringify({ designer, code: query.code }) });
    assert.deepEqual(await response.json(), { result: "refused" });
    assert.equal((await closed.faces.now()).faces[0]!.unlistedAt, null);
  } finally {
    await closed.close();
  }
});

test("only the owner and the exact operation can remove a listing, once", async () => {
  const query = await listed("bear");
  const before = await history();
  for (const patch of [{ designer: "official" }, { designer: "ds-aaaaaaaa" }, { operation: hash("wrong") },
    { version: 3 }, { reason: "copyright" }, { proofs: [] }, { defaultFace: "cat" }, { shade: "none" }, { sha256: hash(picture) }]) {
    assert.equal((await ask({ ...query, ...patch })).result, "refused");
  }
  const check = () => ask(query, "unlist-status");
  assert.equal((await check()).result, "not_written");
  assert.equal(await history(), before);
  const [first, duplicate] = await Promise.all([ask(query), ask(query)]);
  assert.ok(first.result === "written" && first.current.state === "unlisted");
  assert.equal(first.version, 2);
  assert.equal(first.current.by, "designer");
  assert.deepEqual(duplicate, first);
  assert.deepEqual(await check(), first);
  assert.deepEqual(await ask(query), first);
  assert.equal(await history(), before + JSON.stringify({ time: first.current.at, action: "unlist", code: query.code }) + "\n");
});

test("the last shared code recovers a lost append and an interrupted move without another line", async () => {
  const one = await listed("first");
  const two = await listed("second");
  const files = () => worker.files("faces/" + hash(picture));
  const original = await files();
  assert.equal(original.length, 2);
  assert.ok(original.every(file => file.cacheControl === FACE_CACHE));
  assert.equal((await ask(one)).result, "written");
  assert.deepEqual(await files(), original);
  await worker.faces.failWrites("unconfirmed");
  assert.equal((await ask(two)).result, "unavailable");
  await worker.faces.failWrites(false);
  const appended = await history();
  assert.equal((await ask(two, "unlist-status")).result, "recover");
  assert.equal((await worker.faces.now()).faces.find(f => f.code === two.code)?.unlistedAt, null);
  const grid = origin + "/admin/faces";
  const pending = await (await worker.fetch(grid, { headers })).text();
  assert.ok(pending.includes(block("admin.md", "卡面網格與詳情")[6]!));
  const prior = await worker.fetch(grid + "/history?code=second", { headers });
  const { listings } = await prior.json() as { listings: string[] };
  assert.equal(listings.length, 1);
  assert.ok(listings[0]!.endsWith(block("admin.md", "卡面網格與詳情", 1)[31]!.replace("{時間}", "")));
  assert.doesNotMatch(pending, /second\/(unlist|relist)/);
  assert.equal((await worker.fetch(grid + "/second/unlist", { headers })).status, 503);
  await worker.faces.failWrites("delete");
  await ask(two);
  assert.equal((await files()).length, 2);
  await worker.faces.failWrites(false);
  assert.equal((await ask(two, "unlist-status")).result, "cleanup");
  assert.equal((await ask(two)).result, "written");
  assert.equal(await history(), appended);
  assert.deepEqual(await files(), []);
  const archive = await worker.connectionLog();
  for (const { key, bytes } of original) assert.deepEqual(archive.find(f => f.key === archivedFaceKey(key))?.bytes, bytes);
  for (const size of ["", ".360", ".small"]) assert.equal((await worker.fetch("/face-img/" + hash(picture) + size + ".png")).status, 404);
});

test("concurrent removals preserve the other code, rejecting mismatched bytes or a changed first listing", async () => {
  const a = await listed("owl");
  const b = await listed("fox");
  const before = await history();
  const archive = async () => (await worker.connectionLog()).filter(f => f.key.startsWith("unlisted-faces/")).map(f => hash(f.bytes));
  const kept = await archive();
  for (const key of [faceKey(hash(picture)), facePageCopyKey(hash(picture))]) {
    const [good] = await worker.files(key);
    await worker.putFile(key, "wrong", FACE_CACHE, "image/png");
    assert.equal((await ask(a)).result, "unavailable");
    assert.equal(await history(), before);
    assert.deepEqual(await archive(), kept);
    assert.equal(new TextDecoder().decode((await worker.files(key))[0]!.bytes), "wrong");
    await worker.putFile(key, good!.bytes, FACE_CACHE, "image/png");
  }
  for (const patch of [{ ink: "dark" }, { shade: "deep" }, { sha256: hash("wrong") }]) {
    const changed = before.trim().split("\n").map(raw => {
      const line = JSON.parse(raw);
      return line.code === a.code ? JSON.stringify({ ...line, ...patch }) : raw;
    }).join("\n") + "\n";
    await worker.putFile(FACES_KEY, changed, FACES_CACHE, FACES_TYPE);
    assert.equal((await ask(a)).result, "unavailable");
    assert.equal(await history(), changed);
  }
  await worker.putFile(FACES_KEY, before, FACES_CACHE, FACES_TYPE);
  const answers = await Promise.all([ask(a), ask(b)]);
  assert.deepEqual(answers.map(s => s.result), ["written", "written"]);
  assert.equal((await history()).slice(before.length).trim().split("\n").length, 2);
  assert.deepEqual(await worker.files("faces/" + hash(picture)), []);
  assert.deepEqual(await archive(), kept);
});

test("a concurrent hold survives either ordering without changing the removal actor", async () => {
  for (const code of ["first-bird", "second-bird", "together"]) {
    const query = await listed(code);
    const restrict = () => worker.fetch(origin + "/admin/faces/" + code + "/unlist", {
      method: "POST", headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" },
      body: "version=0&reason=copyright&basis=private-note", redirect: "manual",
    });
    const before = await history();
    if (code === "first-bird") assert.equal((await ask(query)).result, "written");
    const [hold, removal] = code === "together" ? await Promise.all([restrict(), ask(query)]) : [await restrict(), await ask(query)];
    assert.equal(hold.status, 303);
    const status = await ask(query, "unlist-status");
    assert.ok(status.result === "written" || status.result === "stale");
    assert.equal(status.result, removal.result);
    assert.ok(status.current.state === "unlisted");
    assert.equal(status.current.restriction, "copyright");
    assert.equal(status.current.by, status.result === "written" ? "designer" : "maintainer");
    if (code === "second-bird") assert.equal(status.result, "stale");
    const appended = (await history()).slice(before.length);
    assert.equal(appended.trim().split("\n").length, 1);
    assert.doesNotMatch(appended, /copyright|private-note|designer|maintainer/);
  }
});

test("proof page and sharing PNG fall back to the default then the drawn face, retaining the choice", async () => {
  const card = cardStarting(CARD_A);
  await worker.setVerifier("stand-in");
  await pagesWorld(worker, "2026-11-20", [r("2026-11-06", card, "threads:alice")]);
  async function render() {
    const { page } = await getPage(worker, "/p/" + CARD_A);
    const html = /<div class="proof-card.*?\n<\/div>\n<\/div>/s.exec(page)![0];
    const path = /\/p\/7K2Q9FM4XD\/card.png\?v=[a-f0-9]+/.exec(page)![0];
    const png = await worker.fetch(path);
    assert.equal(png.status, 200);
    return { html, path, png: hash(new Uint8Array(await png.arrayBuffer())) };
  }
  const island = await render();
  assert.match(island.html, /face-island/);
  const fallback = await listed("heron", worker, true);
  assert.equal(await worker.faces.setDefault(fallback.code), "done");
  const light = await render();
  assert.ok(light.html.includes(hash(await lightPicture())));
  assert.notEqual(island.png, light.png);
  const chosen = await listed("magpie");
  await worker.faces.choose(card, chosen.code);
  const original = await render();
  assert.ok(original.html.includes(hash(picture)));
  assert.notEqual(original.png, light.png);
  assert.equal((await ask(chosen)).result, "written");
  assert.deepEqual(await render(), light);
  assert.equal((await ask(fallback)).result, "written");
  assert.deepEqual(await render(), island);
  const response = await worker.fetch("/__test/faces/chosen", { method: "POST", body: card });
  assert.equal(await response.json(), chosen.code);
  assert.equal((await worker.faces.now()).defaultFace, fallback.code);
  const kept = facesOfLines(await history()).find(face => face.code === chosen.code)!;
  assert.deepEqual([kept.sha256, kept.ink, kept.shade], [hash(picture), "light", "standard"]);
});

test("an earlier form cannot remove a later listing even within one second", async () => {
  const query = await listed("later");
  const before = await history();
  const line = before.trim().split("\n").at(-1)!;
  const { time, code } = JSON.parse(line);
  const next = before + JSON.stringify({ time, action: "unlist", code }) + "\n" + line + "\n";
  await worker.putFile(FACES_KEY, next, FACES_CACHE, FACES_TYPE);
  const stale = await ask(query);
  assert.ok(stale.result === "stale" && stale.version === 3 && stale.current.state === "listed");
  assert.equal(await history(), next);
  assert.equal((await worker.faces.now()).faces.find(f => f.code === code)?.unlistedAt, null);
  const operation = hash(JSON.stringify(["unlist", hash(code).slice(0, 32), designer, code, 3]));
  assert.equal((await ask({ ...query, version: 3, operation })).result, "written");
});

test("a public listing ahead of its local row still protects a shared image", async () => {
  const query = await listed("tern");
  const before = await history();
  const line = JSON.parse(before.trim().split("\n").at(-1)!);
  const ahead = before + JSON.stringify({ ...line, code: "another" }) + "\n";
  await worker.putFile(FACES_KEY, ahead, FACES_CACHE, FACES_TYPE);
  const files = () => worker.files("faces/" + hash(picture));
  const original = await files();
  await ask(query);
  assert.equal((await files()).length, 2);
  assert.deepEqual(await files(), original);
});

test("a delayed public append still has its private actor after another writer sees no line", async () => {
  const query = await listed("late", worker, true);
  await worker.setClock(new Date("2030-01-01T00:00:00Z"));
  const before = await history();
  await worker.faces.failWrites("unconfirmed");
  assert.equal((await ask(query)).result, "unavailable");
  await worker.faces.failWrites(false);
  const delayed = await history();
  await worker.setClock(new Date("2030-01-02T00:00:00Z"));
  await worker.putFile(FACES_KEY, before, FACES_CACHE, FACES_TYPE);
  await worker.faces.setDefault(null);
  assert.equal(await history(), before);
  await worker.putFile(FACES_KEY, delayed, FACES_CACHE, FACES_TYPE);
  assert.equal((await ask(query, "unlist-status")).result, "recover");
  const retried = await ask(query);
  assert.ok(retried.result === "written" && retried.current.state === "unlisted" && retried.current.by === "designer");
  assert.equal(retried.current.at, "2030-01-01T00:00:00Z");
  assert.equal(await history(), delayed);
});

test("an absent line can be retried once without blocking a different face", async () => {
  await worker.setClock(new Date("2030-01-02T00:00:00Z"));
  const query = await listed("again", worker, true);
  const other = await listed("neighbor", worker, true);
  const before = await history();
  await worker.faces.failWrites("unconfirmed");
  assert.equal((await ask(query)).result, "unavailable");
  await worker.faces.failWrites(false);
  await worker.putFile(FACES_KEY, before, FACES_CACHE, FACES_TYPE);
  await worker.setClock(new Date("2030-01-03T00:00:00Z"));
  assert.equal((await ask(other)).result, "written");
  assert.equal((await ask(query, "unlist-status")).result, "recover");
  const answers = await Promise.all([ask(query), ask(query)]);
  assert.deepEqual(answers.map(r => r.result), ["written", "written"]);
  assert.ok(answers[0].result === "written");
  assert.equal(answers[0].current.at, "2030-01-03T00:00:00Z");
  assert.equal((await history()).slice(before.length).trim().split("\n").length, 2);
});
