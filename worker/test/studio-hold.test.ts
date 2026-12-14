import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { Canvas, png } from "../src/raster.ts";
import { FACE_WIDTH, FACE_HEIGHT, FACES_CACHE, FACES_KEY, FACES_TYPE, archivedFaceKey, faceKey, facePageCopyKey } from "../src/face-list.ts";
import type { CurrentListing, ListingStatus } from "../src/studio-listing.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, serviceTokenClaims, signingKey } from "./access.ts";
import { block } from "./copy.ts";
import { darkPicture, lightPicture } from "./face-pictures.ts";
import { startWorker, type TestWorker } from "./harness.ts";
import { START } from "./records.ts";
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";

const origin = `https://${ADMIN.host}`;
const designer = "ds-7k2q9fm4";
let worker: TestWorker;
let picture: Uint8Array;
let jwt: string, ai: string;
before(async () => {
  worker = await startWorker();
  const key = await signingKey("hold-test");
  // Faces here share pictures, as codes could before #1688: these tests are about bans, not the first listing.
  await worker.faces.sharePictures(true);
  await worker.setAccessCerts(certsOf(key));
  await worker.setClock(START);
  jwt = await accessJwt(key, maintainerClaims(START));
  ai = await accessJwt(key, serviceTokenClaims(START));
  picture = await darkPicture();
  await worker.faces.setCategory("animals", "動物", 1, []);
});
after(() => worker.close());

const admin = (path: string, body?: string, token = jwt) => worker.fetch(origin + "/admin/faces" + path, {
  redirect: "manual",
  headers: { "Cf-Access-Jwt-Assertion": token, Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
  ...(body !== undefined && { method: "POST", body }),
});
const file = async () => new TextDecoder().decode((await worker.files(FACES_KEY))[0]!.bytes);
async function submit(code: string) {
  const id = createHash("sha256").update(code).digest("hex").slice(0, 32);
  const work = { id, code, name: "黑熊", threads: "alice", designer, ink: "light", shade: "standard", series: null, categories: ["animals"], terms: REVIEW_TERMS_SHA256, picture } as const;
  const receipt = await worker.faces.listForStudio(work);
  assert.ok(receipt.came === "listed");
  const query = { id, code, designer, at: receipt.at, sha256: createHash("sha256").update(picture).digest("hex") };
  return { work, query };
}

async function status(query: unknown): Promise<ListingStatus> {
  return (await worker.fetch("/__test/faces/listing-status", { method: "POST", body: JSON.stringify(query) })).json();
}

async function current(query: unknown): Promise<CurrentListing> {
  const result = await status(query);
  assert.ok(result.result === "written");
  return result.current;
}

/** The version the page that asks before a face's ban changes was read at. */
async function version(code: string, page = "ban") {
  const match = /name="version" value="([0-9.]+)"/.exec(await (await admin(`/${code}/${page}`)).text());
  assert.ok(match);
  return match[1]!;
}

const at = START.toISOString().replace(".000Z", "Z");
const [banCopy, unbanCopy, results] = [block("admin.md", "卡面的停止提供與禁止使用", 1), block("admin.md", "卡面的停止提供與禁止使用", 1), block("admin.md", "卡面的停止提供與禁止使用", 2)];

test("a submission taken down before bans is not listed again from the admin", async () => {
  const { work } = await submit("bear");
  assert.equal(await worker.faces.takedown("bear"), "done");
  const before = await file();
  assert.equal((await admin("/bear/relist", "category=animals")).status, 409);
  assert.equal((await admin("/bear/relist")).status, 303);
  assert.equal((await admin("/bear/ban")).status, 303, "nor banned or lifted: it keeps what it had");
  assert.doesNotMatch(await (await admin("")).text(), /bear\/(relist|ban|offering)/);
  assert.deepEqual(await worker.faces.listForStudio(work), { came: "refused", why: "unlisted" });
  assert.equal(await file(), before);
});

test("a ban of a submission: the reason is its designer's and the maintainers' alone, versioned, and lifted with no new authorization", async () => {
  const { work, query } = await submit("fox");
  const path = "/fox/ban";
  const reason = "作品名稱含有條款不允許的字。";
  const form = (v: string) => `action=ban&version=${v}&reason=${encodeURIComponent(reason)}`;
  const asked = await (await admin(path)).text();
  for (const line of [banCopy[9]!, banCopy[11]!]) assert.ok(asked.includes(line), line);
  assert.equal((await admin(path, form(await version("fox")), ai)).status, 403);
  const empty = await admin(path, `action=ban&version=${await version("fox")}&reason=%20`);
  assert.equal(empty.status, 400);
  assert.ok((await empty.text()).includes(results[3]!.replace("{字數}", "240")));
  const banned = await admin(path, form(await version("fox")));
  assert.equal(banned.status, 303);
  assert.equal(banned.headers.get("Location"), "/admin/faces#face-fox");
  const down = await file();
  assert.doesNotMatch(down, /條款不允許/, "the public file has no reason");
  assert.deepEqual(await current(query), { state: "banned", at, reason });
  assert.deepEqual(await status({ ...query, designer: "ds-aaaaaaaa" }), { result: "unknown" }, "nor does another designer's status");
  // A banned face keeps its picture: no new code takes it (#1688).
  await worker.faces.sharePictures(false);
  try {
    assert.deepEqual(await worker.faces.listForStudio({ ...work, id: "f".repeat(32), code: "fox-again" }), { came: "refused", why: "picture_taken" });
  } finally {
    await worker.faces.sharePictures(true);
  }
  assert.equal((await admin("/history?code=fox", undefined, ai)).status, 403);
  const history = await (await admin("/history?code=fox")).json() as { listings: string[] };
  assert.ok(history.listings.at(-1)!.endsWith(" 禁止使用"));
  const lift = await (await admin(path)).text();
  for (const line of [unbanCopy[13]!, unbanCopy[14]!]) assert.ok(lift.includes(line), line);
  assert.ok(lift.includes(unbanCopy[12]!.replace("{提供狀態}", "提供中")));
  const unban = `action=unban&version=${await version("fox")}`;
  assert.equal((await admin(path, unban, ai)).status, 403);
  assert.equal((await admin(path, unban)).status, 303);
  assert.deepEqual(await current(query), { state: "listed", at });
  assert.ok((await (await admin("/history?code=fox")).json() as { listings: string[] }).listings.at(-1)!.endsWith(" 解除禁止"));
  assert.doesNotMatch(await file(), /條款不允許/);
});

test("a form read before another change is stale, and the page is asked again", async () => {
  const { query } = await submit("deer");
  const read = await version("deer");
  const form = `action=ban&version=${read}&reason=x`;
  const replies = await Promise.all([admin("/deer/ban", form), admin("/deer/ban", form)]);
  assert.deepEqual(replies.map(r => r.status).sort(), [303, 409]);
  assert.equal((await current(query)).state, "banned");
  const before = await file();
  // Stopping its offering, from a page read before the ban, is stale too.
  const stale = await admin("/deer/offering", `action=stop&version=${read}`);
  assert.equal(stale.status, 409);
  assert.ok((await stale.text()).includes(results[4]!));
  assert.equal((await admin("/deer/offering", `action=stop&version=${await version("deer", "offering")}`)).status, 303, "banned, its offering is still the maintainer's to change");
  const lifted = await admin("/deer/ban", `action=unban&version=${await version("deer")}`);
  assert.equal(lifted.status, 303);
  assert.deepEqual((await worker.faces.now()).stopped.includes("deer"), true, "lifting the ban leaves the offering stopped");
  assert.notEqual(await file(), before);
});

test("a takedown from before bans with no actor stays unknown, and is no ban", async () => {
  const { query } = await submit("duck");
  await worker.faces.takedown("duck", "copyright");
  await worker.fetch("/__test/faces/before-reasons?actor=unknown", { method: "POST", body: "duck" });
  const removal = await current(query);
  assert.ok(removal.state === "unlisted" && removal.by === "unknown");
  assert.equal(await worker.faces.ban("duck"), "unchanged");
  assert.equal((await admin("/duck/ban")).status, 303);
});

test("a ban whose line is not confirmed is not said to be done, and is finished once", async () => {
  const { query } = await submit("hare");
  const body = `action=ban&version=${await version("hare")}&reason=checked`;
  await worker.faces.failWrites("unconfirmed");
  try {
    const missing = await admin("/hare/ban", body);
    assert.equal(missing.status, 503);
    const message = await missing.text();
    assert.ok(message.includes(block("studio.md", "單件作品的上架結果", 1)[2]!));
  } finally {
    await worker.faces.failWrites(false);
  }
  const once = await file();
  assert.equal((await status(query)).result, "processing");
  const list = await (await admin("")).text();
  assert.ok(list.includes(block("admin.md", "卡面網格與詳情")[6]!));
  assert.doesNotMatch(list, /hare\/(ban|offering|relist)/);
  assert.equal((await admin("/hare/ban")).status, 503);
  assert.equal((await admin("/hare/ban", body)).status, 409, "the ban recovered on the next change, the same form is stale");
  assert.equal((await current(query)).state, "banned");
  assert.equal(await file(), once);
});

test("the first listing binds retries to its owner, bytes, ink and shade regardless of a supplied digest", async () => {
  const { work, query } = await submit("cat");
  const before = await file();
  for (const change of [{ designer: "ds-aaaaaaaa" }, { ink: "dark" }, { shade: "none" }, { picture: picture.slice(0, 20), sha256: query.sha256 }]) {
    assert.equal((await worker.faces.listForStudio({ ...work, ...change })).came, "refused");
  }
  assert.equal(await file(), before);
});

test("lifting a ban verifies the first record and actual PNG before appending", async () => {
  const code = "owl";
  const sha = createHash("sha256").update(picture).digest("hex");
  const fields = { code, name: "夜色", designer: "official", credit: "島民證明提供", creditUrl: "", ink: "light", shade: "standard", series: null, licence: "repository" };
  assert.ok((await worker.faces.list(fields, ["animals"], picture)).listed);
  assert.equal(await worker.faces.ban(code), "done");
  const before = await file();
  for (const changed of ["", before.replace(/("code":"owl".*?"ink":)"light"/, '$1"dark"'), before.replace(/("code":"owl".*?"shade":)"standard"/, '$1"none"')]) {
    assert.notEqual(changed, before);
    await worker.putFile(FACES_KEY, changed, FACES_CACHE, FACES_TYPE);
    const refused = await admin("/owl/ban", `action=unban&version=${await version("owl")}`);
    assert.equal(refused.status, 409);
    assert.ok((await refused.text()).includes(block("admin.md", "官方卡面上架與重新上架").find((line) => line.startsWith("無法核對原上架紀錄"))!));
    assert.equal(await file(), changed);
  }
  await worker.putFile(FACES_KEY, before, FACES_CACHE, FACES_TYPE);
  await worker.putFile(faceKey(sha), "wrong PNG", "public, max-age=86400, must-revalidate", "image/png");
  assert.notEqual(await worker.faces.unban(code), "done");
  assert.equal(await file(), before);
  await worker.putFile(faceKey(sha), picture, "public, max-age=86400, must-revalidate", "image/png");
  assert.equal(await worker.faces.unban(code), "done");
});

test("a damaged private copy cannot publish even the original or displace a valid public file", async () => {
  const code = "crane";
  const png = await lightPicture();
  const sha = createHash("sha256").update(png).digest("hex");
  const fields = { code, name: "日光", designer: "official", credit: "島民證明提供", creditUrl: "", ink: "dark", shade: "none", series: null, licence: "repository" };
  assert.ok((await worker.faces.list(fields, ["animals"], png)).listed);
  const original = faceKey(sha);
  const pageCopy = facePageCopyKey(sha);
  const before = await worker.files(`faces/${sha}`);
  assert.equal(await worker.faces.ban(code), "done");
  const down = await file();
  await worker.putInConnectionLogBucket(archivedFaceKey(pageCopy), "corrupt");
  await worker.faces.failWrites("delete");
  try {
    assert.equal(await worker.faces.unban(code), "picture_not_moved");
    assert.equal(await file(), down);
    assert.equal((await worker.files(original)).length, 0);
  } finally {
    await worker.faces.failWrites(false);
  }
  for (const f of before) await worker.putFile(f.key, f.bytes, f.cacheControl, f.contentType);
  await worker.runSchedule();
  assert.deepEqual((await worker.files(original))[0]?.bytes, png);
  assert.equal(await file(), down);
});

test("an unlisted orphan in the public history is not a lost first-listing reply", async () => {
  const code = "orphan";
  const time = START.toISOString().replace(".000Z", "Z");
  const line = { time, action: "list", code, name: "山林", ink: "light", shade: "standard", licence: "face-terms", designer, series: null, sha256: createHash("sha256").update(picture).digest("hex") };
  const before = await file() + JSON.stringify(line) + "\n" + JSON.stringify({ time, action: "unlist", code }) + "\n";
  await worker.putFile(FACES_KEY, before, FACES_CACHE, FACES_TYPE);
  const work = { id: "b".repeat(32), name: line.name, threads: "alice", designer, ink: line.ink, shade: line.shade, categories: ["animals"], series: null, terms: REVIEW_TERMS_SHA256, picture };
  for (const requested of [null, code]) {
    assert.equal((await worker.faces.listForStudio({ ...work, code: requested })).came, "refused");
    assert.equal(await file(), before);
  }
});

test("failed first-listing checks leave pre-existing public files untouched", async () => {
  const original = await png(new Canvas(FACE_WIDTH, FACE_HEIGHT, [20, 30, 40]));
  const sha = createHash("sha256").update(original).digest("hex");
  await worker.putFile(faceKey(sha), original, "no-cache", "image/png");
  await worker.putFile(facePageCopyKey(sha), "corrupt", "no-cache", "image/png");
  const before = await worker.files(`faces/${sha}`);
  assert.equal(before.length, 2);
  const fields = { code: "dusk", name: "夜色", designer: "official", credit: "島民證明提供", creditUrl: "", ink: "light", shade: "standard", series: null, licence: "repository" };
  assert.deepEqual(await worker.faces.list(fields, ["animals"], original), { listed: false, why: "not_written" });
  assert.deepEqual(await worker.files(`faces/${sha}`), before);
});
