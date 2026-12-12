import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { FACES_CACHE, FACES_KEY, FACES_TYPE, faceKey } from "../src/face-list.ts";
import type { CurrentListing, ListingStatus } from "../src/studio-listing.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, serviceTokenClaims, signingKey } from "./access.ts";
import { block } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { startWorker, type TestWorker } from "./harness.ts";
import { START } from "./records.ts";

const origin = `https://${ADMIN.host}`;
const designer = "ds-7k2q9fm4";
let worker: TestWorker;
let picture: Uint8Array;
let jwt: string, ai: string;
before(async () => {
  worker = await startWorker();
  const key = await signingKey("hold-test");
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
  const work = { id, code, name: "黑熊", threads: "alice", designer, ink: "light", shade: "standard", series: null, categories: ["animals"], picture } as const;
  const receipt = await worker.faces.listForStudio(work);
  assert.ok(receipt.came === "listed");
  const query = { id, code, designer, at: receipt.at, sha256: createHash("sha256").update(picture).digest("hex") };
  return { work, query };
}

test("a maintainer cannot substitute an admin relist for a designer's new authorization", async () => {
  const { work } = await submit("bear");
  assert.equal(await worker.faces.unlist("bear"), "done");
  const before = await file();
  assert.equal((await admin("/bear/relist", "category=animals")).status, 409);
  assert.equal((await admin("/bear/relist")).status, 303);
  assert.doesNotMatch(await (await admin("")).text(), /bear\/relist/);
  assert.deepEqual(await worker.faces.listForStudio(work), { came: "refused", why: "unlisted" });
  assert.equal(await file(), before);
});

async function status(query: unknown): Promise<ListingStatus> {
  return (await worker.fetch("/__test/faces/listing-status", { method: "POST", body: JSON.stringify(query) })).json();
}

async function removal(query: unknown): Promise<Extract<CurrentListing, { state: "unlisted" }>> {
  const result = await status(query);
  assert.ok(result.result === "written" && result.current.state === "unlisted");
  return result.current;
}

async function version(code: string) {
  const page = await (await admin(`/${code}/unlist`)).text();
  const match = /name="version" value="(\d+)"/.exec(page);
  assert.ok(match);
  return match[1]!;
}

test("a hold and its release are private, versioned and independent of publication", async () => {
  const { work, query } = await submit("fox");
  const path = "/fox/unlist";
  const hold = `version=${await version("fox")}&reason=copyright&basis=private-evidence`;
  assert.equal((await admin(path, hold, ai)).status, 403);
  const copy = block("studio-hold.md", "管理後台");
  const page = await (await admin(path)).text();
  for (const line of copy.slice(3, 5)) assert.ok(page.includes(line));
  const invalid = await admin(path, "reason=copyright");
  assert.equal(invalid.status, 400);
  assert.ok((await invalid.text()).includes(copy[5]!));
  assert.equal((await admin(path, hold)).status, 303);
  const down = await file();
  assert.doesNotMatch(down, /private-evidence|copyright|hold/);
  const held = await removal(query);
  assert.deepEqual(held, { state: "unlisted", at: START.toISOString().replace(".000Z", "Z"), by: "maintainer", reason: "review", canRestore: false, restriction: "copyright" });
  assert.deepEqual(await status({ ...query, designer: "ds-aaaaaaaa" }), { result: "unknown" });
  const summary = await (await admin("")).text();
  for (const line of [copy[0]!, copy[1]!, copy[7]!, copy[10]!.replace("<依據>", "private-evidence")]) assert.ok(summary.includes(line));
  const release = `version=${await version("fox")}&action=release&basis=resolved`;
  assert.equal((await admin(path, release, ai)).status, 403);
  assert.equal((await admin(path, release)).status, 303);
  assert.deepEqual(await removal(query), { ...held, restriction: "released" });
  assert.deepEqual(await worker.faces.listForStudio(work), { came: "refused", why: "unlisted" });
  assert.equal((await admin("/fox/relist", "category=animals")).status, 409);
  assert.equal((await admin("/fox/relist", "category=animals&shade=none&ink=dark")).status, 400);
  const next = `version=${await version("fox")}&reason=legal&basis=new-evidence`;
  assert.equal((await admin(path, next)).status, 303);
  const stale = await admin(path, release);
  assert.equal(stale.status, 409);
  assert.ok((await stale.text()).includes(copy[6]!));
  assert.equal((await removal(query)).restriction, "legal");
  await worker.setClock(new Date(START.getTime() + 91 * 86400000));
  await worker.runSchedule();
  assert.equal((await removal(query)).restriction, "legal");
  await worker.setClock(START);
  assert.equal(await file(), down);
});

test("the designer got there first, a maintainer may still restrict the face without changing the removal", async () => {
  const { query } = await submit("deer");
  const path = "/deer/unlist";
  const form = `version=${await version("deer")}&reason=account_control&basis=verify`;
  assert.equal(await worker.faces.unlist("deer"), "done");
  await worker.fetch("/__test/faces/before-reasons?actor=designer", { method: "POST", body: "deer" });
  const before = await file();
  const replies = await Promise.all([admin(path, form), admin(path, form)]);
  assert.deepEqual(replies.map(r => r.status).sort(), [303, 409]);
  const current = await removal(query);
  assert.equal(current.by, "designer");
  assert.equal(current.restriction, "account_control");
  assert.equal(current.canRestore, false);
  assert.equal(await file(), before);
});

test("a missing actor does not turn an old reason into a hold or a right to restore", async () => {
  const { query } = await submit("duck");
  await worker.fetch("/__test/faces/unlist?reason=copyright", { method: "POST", body: "duck" });
  await worker.fetch("/__test/faces/before-reasons?actor=unknown", { method: "POST", body: "duck" });
  const current = await removal(query);
  assert.equal(current.by, "unknown");
  assert.equal(current.restriction, undefined);
  assert.equal(current.canRestore, false);
});

test("recovery keeps the private decision with the single committed unlisting", async () => {
  const { query } = await submit("hare");
  const body = `version=${await version("hare")}&reason=other_content&basis=checked`;
  await worker.faces.failWrites("unconfirmed");
  try {
    assert.equal((await admin("/hare/unlist", body)).status, 503);
  } finally {
    await worker.faces.failWrites(false);
  }
  const once = await file();
  assert.equal((await status(query)).result, "processing");
  assert.equal((await admin("/hare/unlist", body)).status, 409);
  assert.equal((await removal(query)).restriction, "other_content");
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

test("an official relist verifies the first record and actual PNG before appending", async () => {
  const code = "owl";
  const sha = createHash("sha256").update(picture).digest("hex");
  const fields = { code, name: "夜色", designer: "official", credit: "島民證明提供", creditUrl: "", ink: "light", shade: "standard", series: null, licence: "repository" };
  assert.ok((await worker.faces.list(fields, ["animals"], picture)).listed);
  assert.equal(await worker.faces.unlist(code), "done");
  const before = await file();
  for (const changed of ["", before.replace(/("code":"owl".*?"ink":)"light"/, '$1"dark"'), before.replace(/("code":"owl".*?"shade":)"standard"/, '$1"none"')]) {
    assert.notEqual(changed, before);
    await worker.putFile(FACES_KEY, changed, FACES_CACHE, FACES_TYPE);
    assert.notEqual(await worker.faces.relist(code), "done");
    assert.equal(await file(), changed);
  }
  await worker.putFile(FACES_KEY, before, FACES_CACHE, FACES_TYPE);
  await worker.putFile(faceKey(sha), "wrong PNG", "public, max-age=86400, must-revalidate", "image/png");
  assert.notEqual(await worker.faces.relist(code), "done");
  assert.equal(await file(), before);
  await worker.putFile(faceKey(sha), picture, "public, max-age=86400, must-revalidate", "image/png");
  assert.equal(await worker.faces.relist(code), "done");
});
