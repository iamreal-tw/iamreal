import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { Canvas, png } from "../src/raster.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "./access.ts";
import { START } from "./records.ts";
import { FACE_HEIGHT, FACE_WIDTH, FACE_CACHE, archivedFaceKey, FACES_CACHE, FACES_KEY, FACES_TYPE, faceKey, facePageCopyKey, facesOfLines } from "../src/face-list.ts";
import { unlistOperation, type RelistQuery, type RelistStatus } from "../src/studio-listing.ts";
import type { Publication, PublicationQuery, PublicationStatus, StudioListing } from "../src/studio-listing.ts";
import { darkPicture, lightPicture } from "./face-pictures.ts";
import { CARD_A, cardStarting, getPage, pagesWorld, r } from "./pages.ts";
import { startWorker, type TestWorker } from "./harness.ts";

const terms = "39fcd5c5325a59134faaaacaae228d463d8b28a8c4d26219f6a9fe929f804285";
const dark = await darkPicture();
const light = await lightPicture();
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
let serial = 0;
const id = () => (++serial).toString(16).padStart(32, "0");
const work = (): Publication => ({
  id: id(), operation: id(), revision: 2, terms, rights: true, agree: true, designer: "ds-7k2q9fm4",
  threads: "alice", name: "夜晚", ink: "light", shade: "none", categories: ["plants"], series: null, picture: dark,
});
let worker: TestWorker;
async function publish({ picture, ...request }: Publication, backend = worker): Promise<StudioListing> {
  return await (await backend.fetch("/__test/faces/publish", { method: "POST",
    headers: { "X-Face": encodeURIComponent(JSON.stringify(request)) }, body: picture as BodyInit })).json() as StudioListing;
}
async function status({ designer, id, operation, revision }: PublicationQuery): Promise<PublicationStatus> {
  return await (await worker.fetch("/__test/faces/publication-status", {
    method: "POST", body: JSON.stringify({ designer, id, operation, revision }),
  })).json() as PublicationStatus;
}
const history = async () => new TextDecoder().decode((await worker.files(FACES_KEY))[0]?.bytes);
before(async () => {
  worker = await startWorker({ publicationTerms: terms });
  await worker.setVerifier("stand-in");
  for (const [index, topic] of ["plants", "animals", "official"].entries()) await worker.faces.setCategory(topic, topic, index + 1, []);
});
after(() => worker?.close());

test("the named method stays closed by default, even with a complete submission", async () => {
  const closed = await startWorker();
  try {
    await closed.faces.setCategory("plants", "植物", 1, []);
    assert.equal((await publish(work(), closed)).came, "refused");
    assert.deepEqual(await closed.files("faces/"), []);
  } finally {
    await closed.close();
  }
});

test("configuring the review terms cannot turn them into a publication grant", async () => {
  const review = "e72cc348bb61cdeafc88b415115905b37fd2cc8e5a552986abe88e00322082d8";
  const closed = await startWorker({ publicationTerms: review });
  try {
    await closed.faces.setCategory("plants", "植物", 1, []);
    assert.equal((await publish({ ...work(), terms: review }, closed)).came, "refused");
    assert.deepEqual(await closed.files("faces/"), []);
  } finally {
    await closed.close();
  }
});

test("a mismatched edition closes that operation without publishing anything", async () => {
  const asked = { ...work(), terms: "f".repeat(64) };
  assert.equal((await publish(asked)).came, "refused");
  assert.equal((await status(asked)).result, "refused");
  assert.equal((await publish({ ...asked, terms })).came, "refused");
  assert.deepEqual(await worker.files("faces/"), []);
});

test("checks each grant, edition, permitted fields, topics and actual PNG before publishing any part", async () => {
  for (const change of [
    { operation: undefined }, { revision: 0 }, { terms: "a".repeat(64) }, { agree: false }, { rights: undefined },
    { code: "sika" }, { sha256: digest(dark) }, { licence: "repository" }, { designer: "official" }, { name: "" },
    { series: { name: "" } }, { series: { code: "s-standin0" } }, { categories: [] }, { categories: ["plants", "official"] },
    { categories: ["plants", "plants"] }, { categories: ["politics"] }, { ink: "dark", shade: "deep" },
    { picture: light }, { picture: dark.subarray(0, 20) }, { shade: true },
  ]) {
    assert.equal((await publish({ ...work(), ...change } as Publication)).came, "refused", Object.keys(change).join(","));
  }
  assert.deepEqual(await worker.files("faces/"), []);
});

test("one operation owns a fresh code, including when the PNG is shared", async () => {
  const asked = { ...work(), series: { name: "海邊" }, categories: ["plants", "animals"] };
  const [a, b] = await Promise.all([publish(asked), publish(asked)]);
  assert.ok(a.came === "listed");
  assert.deepEqual(a, b);
  assert.equal(a.picture, faceKey(digest(dark)));
  const file = await history();
  assert.equal(facesOfLines(file).length, 1);
  assert.ok(!file.includes(asked.operation) && !file.includes(asked.id) && !file.includes(terms));
  for (const change of [{ revision: 1 }, { name: "山" }, { operation: id() }, { shade: "deep" }, { picture: light, ink: "dark" }, { categories: ["plants"] }, { id: id() }]) {
    assert.equal((await publish({ ...asked, ...change } as Publication)).came, "refused");
  }
  assert.equal(await history(), file);
  assert.equal((await status(asked)).result, "written");
  assert.equal((await status({ ...asked, revision: 3 })).result, "unknown");
  const other = await publish(work());
  assert.ok(other.came === "listed" && other.code !== a.code && other.picture === a.picture);
});

test("a definitive refusal prevents a delayed retry of the same operation after topics reopen", async () => {
  const asked = { ...work(), categories: ["nature"] };
  assert.equal((await publish(asked)).came, "refused");
  assert.equal((await status(asked)).result, "refused");
  assert.equal(await worker.faces.setCategory("nature", "自然", 4, []), "done");
  assert.equal((await publish(asked)).came, "refused");
  assert.equal((await publish({ ...asked, revision: 3, operation: id() })).came, "listed");
});

test("an interrupted credit change blocks the old signature before any upload", async () => {
  const asked = work();
  const before = await history();
  const interrupted = before + JSON.stringify({ action: "designer", time: "2026-12-12T00:00:00Z", designer: asked.designer, threads: "bob" }) + "\n";
  await worker.putFile(FACES_KEY, interrupted, FACES_CACHE, FACES_TYPE);
  try {
    assert.equal((await publish(asked)).came, "not_written");
    assert.equal(await history(), interrupted);
  } finally {
    await worker.putFile(FACES_KEY, before, FACES_CACHE, FACES_TYPE);
  }
});

test("the original operation alone completes an unconfirmed append, without a second public line", async () => {
  assert.equal((await publish(work())).came, "listed"); // The next append will be the listing, not a new credit.
  const asked = { ...work(), name: "山" };
  const prior = await history();
  await worker.faces.failWrites("unconfirmed");
  try {
    assert.deepEqual(await publish(asked), { came: "not_written" });
  } finally {
    await worker.faces.failWrites(false);
  }
  const appended = await history();
  const first = JSON.parse(appended.slice(prior.length));
  assert.equal(first.action, "list");
  assert.equal((await status(asked)).result, "reserved");
  assert.equal((await publish({ ...asked, id: id() })).came, "refused");
  for (const change of [{ name: "海" }, { operation: id() }, { shade: "deep" }, { picture: light, ink: "dark" }]) {
    assert.equal((await publish({ ...asked, ...change } as Publication)).came, "refused");
  }
  const fields = { code: first.code, name: asked.name, ink: asked.ink, shade: asked.shade, credit: "", creditUrl: "",
    licence: "face-terms", designer: asked.designer, series: null };
  assert.equal((await worker.faces.list(fields, ["plants"], dark)).listed, false);
  assert.equal(await history(), appended);
  const recovered = await publish(asked);
  assert.ok(recovered.came === "listed" && recovered.code === first.code && recovered.at === first.time);
  assert.equal(await history(), appended);
  assert.equal((await status(asked)).result, "written");
});

test("an interrupted upload can resume only under the original reservation", async () => {
  const asked = { ...work(), picture: light, ink: "dark" } as const;
  await worker.faces.failWrites("before");
  try {
    assert.equal((await publish(asked)).came, "not_written");
  } finally {
    await worker.faces.failWrites(false);
  }
  assert.equal((await status(asked)).result, "reserved");
  assert.equal((await publish({ ...asked, operation: id() })).came, "refused");
  assert.equal((await publish(asked)).came, "listed");
  assert.equal((await status(asked)).result, "written");
});

test("neither a replay nor another work can replace a corrupt shared original or copy", async () => {
  const asked = work();
  const receipt = await publish(asked);
  assert.ok(receipt.came === "listed");
  const before = await history();
  for (const key of [receipt.picture, facePageCopyKey(digest(dark))]) {
    const [original] = await worker.files(key);
    await worker.putFile(key, "wrong PNG", "no-cache", "image/png");
    try {
      assert.equal((await publish(asked)).came, "not_written");
      assert.equal((await status(asked)).result, "partial");
      assert.equal((await publish(work())).came, "not_written");
      assert.equal(await history(), before);
      assert.equal(new TextDecoder().decode((await worker.files(key))[0]!.bytes), "wrong PNG");
      await worker.deleteFile(key);
      assert.equal((await publish(asked)).came, "not_written");
      assert.equal((await status(asked)).result, "partial");
      assert.deepEqual(await worker.files(key), []);
    } finally {
      await worker.putFile(key, original!.bytes, original!.cacheControl, original!.contentType);
    }
  }
  assert.deepEqual(await publish(asked), receipt);
});

test("the first receipt survives removal but a replay cannot authorize relisting", async () => {
  const asked = work();
  const receipt = await publish(asked);
  assert.ok(receipt.came === "listed");
  await worker.faces.unlist(receipt.code);
  const before = await history();
  const check = await status(asked);
  assert.ok(check.result === "written" && check.current.state === "unlisted");
  assert.equal(check.first.at, receipt.at);
  assert.deepEqual(await publish(asked), { came: "refused", why: "unlisted" });
  assert.equal(await worker.faces.relist(receipt.code), "authorization_required");
  assert.equal(await history(), before);
});

test("a staged backend still accepts actual legacy approvals", async () => {
  const { id, name, threads, ink, shade, designer, series, categories, picture } = work();
  const approved = await worker.faces.listForStudio({ id, code: null, name, threads, ink, shade, designer, series, categories, picture });
  assert.equal(approved.came, "listed");
});

async function rpc<T>(method: string, query: unknown): Promise<T> {
  const response = await worker.fetch("/__test/faces/" + method, { method: "POST", body: JSON.stringify(query) });
  assert.equal(response.status, 200);
  return response.json();
}

async function remove(asked: Publication, code: string, version = 1) {
  const { designer } = asked;
  const operation = await unlistOperation(asked.id, designer, code, version);
  await rpc("self-unlist", { designer, code, version, operation });
  const result = await status(asked);
  assert.ok(result.result === "written" && result.current.state === "unlisted" && result.current.canRestore);
  return { designer, code, operation: id(), version: result.version, restoreVersion: result.current.restoreVersion };
}

const restore = (query: RelistQuery, changes = {}) => rpc<RelistStatus>("self-relist", {
  ...query, terms, rights: true, agree: true, categories: ["animals"], ...changes,
});

test("only one new listing per grant, including concurrent retries and later removals", async () => {
  const asked = work();
  const first = await publish(asked);
  assert.ok(first.came === "listed");
  const query = await remove(asked, first.code);
  const before = await history();
  assert.equal((await rpc<RelistStatus>("relist-status", query)).result, "not_written");
  const [one, two] = await Promise.all([restore(query), restore(query)]);
  assert.ok(one.result === "written" && one.current.state === "listed" && one.version === 3);
  assert.deepEqual(two, one);
  assert.deepEqual(await rpc("relist-status", query), one);
  const after = await history();
  assert.equal(after.slice(before.length).trim().split("\n").length, 1);
  assert.equal(facesOfLines(after).find(f => f.code === first.code)?.unlistedAt, null);
  const next = await remove(asked, first.code, 3);
  const old = await restore(query);
  assert.ok(old.result === "written" && old.current.state === "unlisted" && old.version === 4);
  assert.equal((await restore(next)).result, "written");
});

test("the holder's rendered proof card and sharing image survive a conflicting replay and a new code", async () => {
  const card = cardStarting(CARD_A);
  await pagesWorld(worker, "2026-11-20", [r("2026-11-06", card, "threads:alice")]);
  const asked = work();
  const receipt = await publish(asked);
  assert.ok(receipt.came === "listed");
  await worker.faces.choose(card, receipt.code);
  const output = new URL("../test-output/studio-publish/", import.meta.url);
  mkdirSync(output, { recursive: true });
  async function rendered(stage: "before" | "after") {
    const { page } = await getPage(worker, "/p/" + CARD_A);
    const html = /<div class="proof-card.*?\n<\/div>\n<\/div>/s.exec(page)![0];
    assert.ok(html.includes(digest(dark)) && html.includes("@alice"));
    const path = /\/p\/7K2Q9FM4XD\/card.png\?v=[a-f0-9]+/.exec(page)![0];
    const png = await worker.fetch(path);
    assert.equal(png.status, 200);
    const bytes = new Uint8Array(await png.arrayBuffer());
    writeFileSync(new URL(stage + ".html", output), html);
    writeFileSync(new URL(stage + ".png", output), bytes);
    return { html, path, bytes };
  }
  const before = await rendered("before");
  assert.equal((await publish({ ...asked, shade: "deep" })).came, "refused");
  assert.equal((await publish({ ...asked, picture: light, ink: "dark" })).came, "refused");
  assert.equal((await publish({ ...work(), shade: "deep" })).came, "listed");
  const grant = await remove(asked, receipt.code);
  assert.equal((await restore(grant)).result, "written");
  assert.deepEqual(await rendered("after"), before);
  const again = await remove(asked, receipt.code, 3);
  const other = await publish({ ...work(), picture: light, ink: "dark" });
  assert.ok(other.came === "listed");
  await worker.faces.choose(card, other.code);
  assert.equal((await restore(again)).result, "written");
  const { page } = await getPage(worker, "/p/" + CARD_A);
  assert.ok(page.includes(digest(light)));
  assert.equal(await (await worker.fetch("/__test/faces/chosen", { method: "POST", body: card })).json(), other.code);
});

test("a grant cannot supply appearance, substitute bytes, reuse the wrong removal or choose curated topics", async () => {
  const asked = work();
  const first = await publish(asked);
  assert.ok(first.came === "listed");
  const query = await remove(asked, first.code);
  const before = await history();
  const prior = await worker.faces.now();
  const files = await worker.files("faces/" + digest(dark));
  for (const patch of [{ picture: light }, { sha256: digest(light) }, { ink: "dark" }, { shade: "deep" },
    { licence: "repository" }, { version: 1 }, { restoreVersion: "0".repeat(64) }, { designer: "ds-aaaaaaaa" },
    { rights: false }, { agree: undefined }, { terms: "0".repeat(64) }, { categories: [] }, { categories: ["plants", "plants"] },
    ...["politics", "official", "popular", "new", "default", "row", "curated", "closed"].map(topic => ({ categories: ["animals", topic] }))]) {
    assert.equal((await restore(query, { operation: id(), ...patch })).result, "refused", Object.keys(patch).join(","));
  }
  assert.equal(await worker.faces.relist(first.code), "authorization_required");
  assert.deepEqual(await publish(asked), { came: "refused", why: "unlisted" });
  assert.deepEqual(await worker.files("faces/" + digest(dark)), files);
  assert.equal(await history(), before);
  assert.deepEqual(await worker.faces.now(), prior);
  await worker.fetch("/__test/faces/before-reasons?actor=unknown", { method: "POST", body: first.code });
  assert.equal((await restore(query)).result, "refused");
  assert.equal(await history(), before);
});

test("shared pictures are checked at both sizes, before and after restoration, in either order", async () => {
  for (const reverse of [false, true]) {
    const picture = await png(new Canvas(FACE_WIDTH, FACE_HEIGHT, [130, 130, reverse ? 130 : 131]));
    const hash = digest(picture);
    const pair: Publication[] = [{ ...work(), picture, ink: "dark" }, { ...work(), picture, shade: "deep" }];
    const grants: RelistQuery[] = [];
    const codes = [];
    for (const item of pair) {
      const first = await publish(item);
      assert.ok(first.came === "listed", JSON.stringify(first));
      codes.push(first.code);
    }
    const files = await worker.files("faces/" + hash);
    assert.equal(files.length, 2);
    for (const [i, item] of pair.entries()) grants.push(await remove(item, codes[i]!));
    assert.deepEqual(await worker.files("faces/" + hash), []);
    if (reverse) grants.reverse();
    const first = grants[0]!;
    const second = grants[1]!;
    assert.equal((await restore(first, { categories: ["plants", "animals"] })).result, "written");
    const before = await history();
    const state = await worker.faces.now();
    for (const file of files) {
      assert.deepEqual((await worker.files(file.key))[0]?.bytes, file.bytes);
      await worker.putFile(file.key, light, FACE_CACHE, "image/png");
      const bad = await worker.files(file.key);
      assert.notEqual((await restore(first, { categories: ["plants", "animals"] })).result, "written");
      assert.equal((await restore(second, { operation: id() })).result, "refused");
      assert.deepEqual(await worker.files(file.key), bad);
      assert.equal(await history(), before);
      assert.deepEqual(await worker.faces.now(), state);
      await worker.putFile(file.key, file.bytes, FACE_CACHE, "image/png");
    }
    assert.equal((await restore(second)).result, "written");
    const now = await worker.faces.now();
    const replay = facesOfLines(await history());
    for (const [i, code] of codes.entries()) {
      const face = now.faces.find(f => f.code === code)!;
      assert.deepEqual(face, replay.find(f => f.code === code));
      assert.deepEqual([face.sha256, face.ink, face.shade, face.unlistedAt, face.licence],
        [hash, pair[i]!.ink, pair[i]!.shade, null, "face-terms"]);
    }
    assert.ok(now.categories.find(c => c.code === "animals")!.faces.includes(second.code));
    assert.ok(!now.categories.find(c => c.code === "plants")!.faces.includes(second.code));
  }
});

test("neither a misplaced archive nor a missing first record can publish any file", async () => {
  for (const index of [0, 1, 2, 3]) {
    const picture = await png(new Canvas(FACE_WIDTH, FACE_HEIGHT, [10, 20, 30 + index]));
    const asked = { ...work(), picture };
    const first = await publish(asked);
    assert.ok(first.came === "listed");
    const grant = await remove(asked, first.code);
    const before = await history();
    if (index === 3) {
      assert.equal((await worker.fetch("/__test/faces/forget-publication", { method: "POST", body: first.code })).status, 204);
    } else if (index === 2) {
      const missing = before.split("\n").filter(raw => !raw.includes(first.code)).join("\n");
      await worker.putFile(FACES_KEY, missing, FACES_CACHE, FACES_TYPE);
    } else {
      const key = index ? facePageCopyKey(digest(picture)) : first.picture;
      await worker.putInConnectionLogBucket(archivedFaceKey(key), "other image");
    }
    const broken = await history();
    assert.equal((await restore(grant)).result, "refused");
    assert.equal(await history(), broken);
    assert.deepEqual(await worker.files("faces/" + digest(picture)), []);
    assert.ok((await worker.faces.now()).faces.find(f => f.code === first.code)?.unlistedAt);
    if (index === 2) await worker.putFile(FACES_KEY, before, FACES_CACHE, FACES_TYPE);
  }
});

test("a hold invalidates the earlier form even after release, which never changes who removed the work", async () => {
  const key = await signingKey("test-key");
  await worker.setAccessCerts(certsOf(key));
  await worker.setClock(START);
  const origin = "https://" + ADMIN.host;
  const jwt = await accessJwt(key, maintainerClaims(START));
  for (const byDesigner of [false, true]) {
    const asked = work();
    const first = await publish(asked);
    assert.ok(first.came === "listed");
    const { code } = first;
    const old = byDesigner ? await remove(asked, code) : undefined;
    const url = origin + "/admin/faces/" + code + "/unlist";
    const headers = { Origin: origin, "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/x-www-form-urlencoded" };
    const decide = async (body: string) => {
      const version = /name="version" value="(\d+)"/.exec(await (await worker.fetch(url, { headers })).text())![1];
      assert.equal((await worker.fetch(url, { method: "POST", redirect: "manual", headers, body: body + "&basis=checked&version=" + version })).status, 303);
    };
    await decide("reason=copyright");
    const before = await history();
    if (old) assert.equal((await restore(old, { operation: id() })).result, "refused");
    await decide("action=release");
    const after = await status(asked);
    assert.ok(after.result === "written" && after.current.state === "unlisted");
    assert.equal(after.current.by, byDesigner ? "designer" : "maintainer");
    assert.equal(after.current.canRestore, byDesigner);
    assert.equal(await worker.faces.relist(code), "authorization_required");
    if (old && after.current.canRestore) {
      assert.equal((await restore(old)).result, "refused");
      assert.equal(await history(), before);
      assert.equal((await restore({ ...old, operation: id(), restoreVersion: after.current.restoreVersion })).result, "written");
    } else assert.equal(await history(), before);
  }
});

test("cancelling an expired grant prevents a delayed retry but preserves completed receipts", async () => {
  const asked = work();
  const first = await publish(asked);
  assert.ok(first.came === "listed");
  const grant = await remove(asked, first.code);
  const cancel = (query: RelistQuery) => rpc<RelistStatus>("self-relist", { ...query, cancel: true });
  assert.equal((await cancel(grant)).result, "refused");
  assert.equal((await restore(grant)).result, "refused");
  const fresh = { ...grant, operation: id() };
  const result = await restore(fresh);
  assert.equal(result.result, "written");
  assert.deepEqual(await cancel(fresh), result);
});

test("a new series name invalidates the offer and survives replay of the original listing", async () => {
  const asked = { ...work(), series: { name: "星空" } };
  const first = await publish(asked);
  assert.ok(first.came === "listed" && first.series);
  const old = await remove(asked, first.code);
  await worker.faces.nameSeries(first.series, "山林");
  assert.equal((await restore(old)).result, "refused");
  const fresh = await status(asked);
  assert.ok(fresh.result === "written" && fresh.current.canRestore);
  assert.equal(fresh.current.seriesName, "山林");
  assert.equal((await restore({ ...old, operation: id(), restoreVersion: fresh.current.restoreVersion })).result, "written");
  const now = await worker.faces.now();
  assert.equal(now.series.find(s => s.code === first.series)?.name, "山林");
  assert.deepEqual(facesOfLines(await history()).find(f => f.code === first.code), now.faces.find(f => f.code === first.code));
});
