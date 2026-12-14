import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { Canvas, png } from "../src/raster.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "./access.ts";
import { block } from "./copy.ts";
import { START } from "./records.ts";
import { FACE_HEIGHT, FACE_WIDTH, FACE_CACHE, archivedFaceKey, FACES_CACHE, FACES_KEY, FACES_TYPE, faceKey, facePageCopyKey, facesOfLines } from "../src/face-list.ts";
import { unlistOperation, type RelistQuery, type RelistStatus, REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";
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
/** A work of its own picture: no two works share one (#1688). */
const work = async (): Promise<Publication> => ({
  id: id(), operation: id(), revision: 2, terms, rights: true, agree: true, designer: "ds-7k2q9fm4",
  threads: "alice", name: "夜晚", ink: "light", shade: "none", categories: ["plants"], series: null, picture: await darkPicture(),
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
    assert.equal((await publish((await work()), closed)).came, "refused");
    assert.deepEqual(await closed.files("faces/"), []);
  } finally {
    await closed.close();
  }
});

test("configuring the review terms cannot turn them into a publication grant", async () => {
  const review = "1e9644da870ac1b3934a45f04cb335aeb699e5663ee5aa7fdde36d0c1d094bbd";
  const closed = await startWorker({ publicationTerms: review });
  try {
    await closed.faces.setCategory("plants", "植物", 1, []);
    assert.equal((await publish({ ...(await work()), terms: review }, closed)).came, "refused");
    assert.deepEqual(await closed.files("faces/"), []);
  } finally {
    await closed.close();
  }
});

test("a mismatched edition closes that operation without publishing anything", async () => {
  const asked = { ...(await work()), terms: "f".repeat(64) };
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
    assert.equal((await publish({ ...(await work()), ...change } as Publication)).came, "refused", Object.keys(change).join(","));
  }
  assert.deepEqual(await worker.files("faces/"), []);
});

test("one operation owns a fresh code, and no other work takes its PNG", async () => {
  const asked = { ...(await work()), series: { name: "海邊" }, categories: ["plants", "animals"] };
  const [a, b] = await Promise.all([publish(asked), publish(asked)]);
  assert.ok(a.came === "listed");
  assert.deepEqual(a, b);
  assert.equal(a.picture, faceKey(digest(asked.picture)));
  const file = await history();
  assert.equal(facesOfLines(file).length, 1);
  assert.ok(!file.includes(asked.operation) && !file.includes(asked.id) && !file.includes(terms));
  for (const change of [{ revision: 1 }, { name: "山" }, { operation: id() }, { shade: "deep" }, { picture: light, ink: "dark" }, { categories: ["plants"] }, { id: id() }]) {
    assert.equal((await publish({ ...asked, ...change } as Publication)).came, "refused");
  }
  assert.equal(await history(), file);
  assert.equal((await status(asked)).result, "written");
  assert.equal((await status({ ...asked, revision: 3 })).result, "unknown");
  assert.deepEqual(await publish({ ...(await work()), picture: asked.picture }), { came: "refused", why: "picture_taken" });
  const other = await publish(await work());
  assert.ok(other.came === "listed" && other.code !== a.code && other.picture !== a.picture);
});

test("a definitive refusal prevents a delayed retry of the same operation after topics reopen", async () => {
  const asked = { ...(await work()), categories: ["nature"] };
  assert.equal((await publish(asked)).came, "refused");
  assert.equal((await status(asked)).result, "refused");
  assert.equal(await worker.faces.setCategory("nature", "自然", 4, []), "done");
  assert.equal((await publish(asked)).came, "refused");
  assert.equal((await publish({ ...asked, revision: 3, operation: id() })).came, "listed");
});

test("an interrupted credit change blocks the old signature before any upload", async () => {
  const asked = (await work());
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
  assert.equal((await publish((await work()))).came, "listed"); // The next append will be the listing, not a new credit.
  const asked = { ...(await work()), name: "山" };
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
  const asked = { ...(await work()), picture: await lightPicture(), ink: "dark" } as const;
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

test("neither a replay nor another work can replace a corrupt original or copy", async () => {
  const asked = (await work());
  const receipt = await publish(asked);
  assert.ok(receipt.came === "listed");
  const before = await history();
  for (const key of [receipt.picture, facePageCopyKey(digest(asked.picture))]) {
    const [original] = await worker.files(key);
    await worker.putFile(key, "wrong PNG", "no-cache", "image/png");
    try {
      assert.equal((await publish(asked)).came, "not_written");
      assert.equal((await status(asked)).result, "partial");
      assert.deepEqual(await publish({ ...(await work()), picture: asked.picture }), { came: "refused", why: "picture_taken" });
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
  const asked = (await work());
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
  const { id, name, threads, ink, shade, designer, series, categories, picture } = (await work());
  const approved = await worker.faces.listForStudio({ id, code: null, name, threads, ink, shade, designer, series, categories, terms: REVIEW_TERMS_SHA256, picture });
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
  const asked = (await work());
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

test("rename and organize preserve the rendered proof card and sharing image through relisting and a conflicting replay", async () => {
  const card = cardStarting(CARD_A);
  await pagesWorld(worker, "2026-11-20", [r("2026-11-06", card, "threads:alice")]);
  const asked = { ...(await work()), designer: "ds-0000000a" };
  const receipt = await publish(asked);
  assert.ok(receipt.came === "listed");
  await worker.faces.choose(card, receipt.code);
  const output = new URL("../test-output/studio-publish/", import.meta.url);
  mkdirSync(output, { recursive: true });
  async function rendered(stage: "before" | "after") {
    const { page } = await getPage(worker, "/p/" + CARD_A);
    const html = /<div class="proof-card.*?\n<\/div>\n<\/div>/s.exec(page)![0];
    assert.ok(html.includes(digest(asked.picture)) && html.includes("@alice"));
    const path = /\/p\/7K2Q9FM4XD\/card.png\?v=[a-f0-9]+/.exec(page)![0];
    const png = await worker.fetch(path);
    assert.equal(png.status, 200);
    const bytes = new Uint8Array(await png.arrayBuffer());
    writeFileSync(new URL(stage + ".html", output), html);
    writeFileSync(new URL(stage + ".png", output), bytes);
    return { html, path, bytes };
  }
  const before = await rendered("before");
  const name = "<月>&夜";
  const escaped = "&lt;月&gt;&amp;夜";
  assert.equal((await changeName(rename(asked, receipt.code, 1, name))).result, "written");
  const face = await (await worker.fetch("/faces/" + receipt.code)).text();
  assert.ok(face.includes("<h1>" + escaped + "</h1>"));
  for (const tag of ["og:title", "og:image:alt"]) assert.ok(face.includes(`property="${tag}" content="${escaped}"`));
  const portfolio = await (await worker.fetch("/designers/" + asked.designer)).text();
  assert.ok(portfolio.includes(`property="og:image:alt" content="${escaped}"`));
  const proof = (await getPage(worker, "/p/" + CARD_A)).page;
  assert.ok(proof.includes(`href="/faces/${receipt.code}">${escaped}</a>`));
  const catalogue = await (await worker.fetch("/api/v1/faces")).json() as { faces: { code: string; name: string }[] };
  assert.equal(catalogue.faces.find(f => f.code === receipt.code)?.name, name);
  const info = await worker.fetch("/api/v1/card-page", { method: "POST", body: JSON.stringify({ short_id: CARD_A }) });
  assert.equal((await info.json() as { cards: { face: { name: string } }[] }).cards[0]!.face.name, name);
  assert.deepEqual(await rendered("after"), before);
  const group = await arrange(await organize(asked, receipt.code, { kind: "create", name: "海邊" }));
  assert.equal(group.result, "written");
  assert.equal((await arrange(await organize(asked, receipt.code, { kind: "rename", series: group.series!.code, name: "潮間帶" }))).result, "written");
  assert.deepEqual(await rendered("after"), before);
  assert.equal((await publish({ ...asked, shade: "deep" })).came, "refused");
  assert.equal((await publish({ ...asked, picture: light, ink: "dark" })).came, "refused");
  assert.equal((await publish({ ...(await work()), shade: "deep" })).came, "listed");
  const grant = await remove(asked, receipt.code);
  assert.equal((await restore(grant)).result, "written");
  assert.deepEqual(await rendered("after"), before);
  const again = await remove(asked, receipt.code, 3);
  const otherPicture = await lightPicture();
  const other = await publish({ ...(await work()), picture: otherPicture, ink: "dark" });
  assert.ok(other.came === "listed");
  await worker.faces.choose(card, other.code);
  assert.equal((await restore(again)).result, "written");
  const { page } = await getPage(worker, "/p/" + CARD_A);
  assert.ok(page.includes(digest(otherPicture)));
  assert.equal(await (await worker.fetch("/__test/faces/chosen", { method: "POST", body: card })).json(), other.code);
});

test("a grant cannot supply appearance, substitute bytes, reuse the wrong removal or choose curated topics", async () => {
  const asked = (await work());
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
    const pair: Publication[] = [{ ...(await work()), picture, ink: "dark" }, { ...(await work()), picture, shade: "deep" }];
    const grants: RelistQuery[] = [];
    const codes = [];
    // Two codes that shared a picture before #1688.
    await worker.faces.sharePictures(true);
    try {
      for (const item of pair) {
        const first = await publish(item);
        assert.ok(first.came === "listed", JSON.stringify(first));
        codes.push(first.code);
      }
    } finally {
      await worker.faces.sharePictures(false);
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
    const asked = { ...(await work()), picture };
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
    const asked = (await work());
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
  const asked = (await work());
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
  const asked = { ...(await work()), series: { name: "星空" } };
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

function rename(asked: Publication, code: string, version: number, name: string) {
  const { designer, id } = asked;
  const operation = digest(new TextEncoder().encode(JSON.stringify(["rename", id, designer, code, version, name])));
  return { code, designer, operation, version, name };
}
const changeName = (query: object) => rpc<{ result: string; name?: string; version?: number }>("rename", query);

test("rename appends one update, surviving same-second retries, stale names and relisting", async () => {
  const asked = { ...(await work()), series: { name: "春" } };
  const first = await publish(asked);
  assert.ok(first.came === "listed" && first.series);
  const { code } = first;
  const before = await history();
  const original = (await worker.faces.now()).faces.find(f => f.code === code)!;
  const one = rename(asked, code, 1, "夏");
  const [a, b] = await Promise.all([changeName(one), changeName(one)]);
  assert.deepEqual(a, { result: "written", name: "夏", version: 2 });
  assert.deepEqual(b, a);
  const after = await history();
  assert.ok(after.startsWith(before));
  const line = JSON.parse(after.slice(before.length));
  assert.deepEqual(line, { time: line.time, action: "update", code, name: "夏", series: first.series });
  assert.deepEqual((await worker.faces.now()).faces.find(f => f.code === code), { ...original, name: "夏" });
  assert.equal((await changeName(rename(asked, code, 1, "過期"))).result, "stale");
  assert.equal((await changeName(rename(asked, code, 2, "秋"))).result, "written");
  assert.deepEqual(await changeName(one), { result: "written", name: "秋", version: 3 });
  const grant = await remove(asked, code);
  assert.equal((await changeName(rename(asked, code, 4, "冬"))).result, "refused");
  assert.equal((await restore(grant)).result, "written");
  const text = await history();
  // The pre-update reader skips unknown actions and compares every list field on relisting.
  const lines = text.trim().split("\n").map(raw => JSON.parse(raw));
  const lists = lines.filter(line => line.action === "list" && line.code === code);
  assert.equal(lists.length, 2);
  assert.deepEqual(lists[1], { ...lists[0], time: lists[1].time });
  const legacy = lines.filter(line => line.action !== "update").map(line => JSON.stringify(line)).join("\n") + "\n";
  assert.deepEqual(facesOfLines(legacy).find(f => f.code === code), { ...original, listedAt: lists[1].time });
  mkdirSync(new URL("../test-output/studio-publish/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../test-output/studio-publish/rename.jsonl", import.meta.url), text);
  const now = (await worker.faces.now()).faces.find(f => f.code === code)!;
  assert.deepEqual(facesOfLines(text).find(f => f.code === code), now);
  assert.equal(now.name, "秋");
});

test("rename reconciles an interrupted append after restart and never revives an old name", async () => {
  const asked = (await work());
  const first = await publish(asked);
  assert.ok(first.came === "listed");
  const { code } = first;
  const before = await history();
  const query = rename(asked, code, 1, "乙");
  const check = () => rpc<{ result: string }>("rename-status", query);
  await worker.faces.failWrites("before");
  try {
    assert.equal((await changeName(query)).result, "recover");
  } finally {
    await worker.faces.failWrites(false);
  }
  assert.equal(await history(), before);
  assert.equal((await check()).result, "recover");
  await worker.faces.failWrites("unconfirmed");
  try {
    assert.equal((await changeName(query)).result, "unavailable");
  } finally {
    await worker.faces.failWrites(false);
  }
  const written = await history();
  assert.equal(written.slice(before.length).trim().split("\n").length, 1);
  await worker.restart();
  assert.equal((await check()).result, "recover");
  assert.equal((await worker.faces.now()).faces.find(f => f.code === code)?.name, asked.name);
  assert.equal((await changeName(query)).result, "written");
  assert.equal(await history(), written);
  assert.equal((await changeName(rename(asked, code, 2, "丙"))).result, "written");
  await worker.restart();
  assert.deepEqual(await check(), { result: "written", version: 3, name: "丙" });
  assert.equal((await changeName(query)).name, "丙");
});

test("rename still reconciles if its PUT lands after the first recovery read", async () => {
  const asked = (await work());
  const first = await publish(asked);
  assert.ok(first.came === "listed");
  const query = rename(asked, first.code, 1, "春");
  const old = await history();
  await worker.faces.failWrites("unconfirmed");
  try {
    assert.equal((await changeName(query)).result, "unavailable");
  } finally {
    await worker.faces.failWrites(false);
  }
  const next = await history();
  await worker.putFile(FACES_KEY, old, FACES_CACHE, FACES_TYPE);
  await worker.restart();
  await worker.faces.setCategory("other", "其他", 4, []);
  assert.equal((await worker.faces.now()).faces.find(f => f.code === first.code)?.name, asked.name);
  await worker.putFile(FACES_KEY, next, FACES_CACHE, FACES_TYPE);
  assert.equal((await changeName(query)).result, "written");
  assert.equal(await history(), next);
  await worker.deleteFile(FACES_KEY);
  try {
    assert.deepEqual(await rpc("rename-status", query), { result: "unavailable" });
  } finally {
    await worker.putFile(FACES_KEY, next, FACES_CACHE, FACES_TYPE);
  }
});

test("an unverifiable pending rename does not block another work's removal", async () => {
  const asked = (await work());
  const other = { ...(await work()), picture: await lightPicture(), ink: "dark" as const };
  const first = await publish(asked);
  const second = await publish(other);
  assert.ok(first.came === "listed" && second.came === "listed");
  const query = rename(asked, first.code, 1, "夏");
  await worker.faces.failWrites("unconfirmed");
  try {
    assert.equal((await changeName(query)).result, "unavailable");
  } finally {
    await worker.faces.failWrites(false);
  }
  await worker.putFile(first.picture, light, FACE_CACHE, "image/png");
  try {
    await remove(other, second.code);
    assert.equal((await changeName(query)).result, "unavailable");
    assert.equal((await worker.faces.now()).faces.find(f => f.code === first.code)?.name, asked.name);
  } finally {
    await worker.putFile(first.picture, asked.picture, FACE_CACHE, "image/png");
  }
  assert.equal((await changeName(query)).result, "written");
  assert.equal((await worker.faces.now()).faces.find(f => f.code === first.code)?.name, "夏");
});

test("rename validates the actual bytes, original receipt, owner, exact intent and Unicode name", async () => {
  const asked = (await work());
  const first = await publish(asked);
  assert.ok(first.came === "listed");
  const { code } = first;
  const valid = rename(asked, code, 1, "🌙".repeat(40));
  const before = await history();
  const now = await worker.faces.now();
  for (const name of ["", " 前", "後　", "分\n行", "甲\u2028乙", "a\u0000", "a\u009f", "🌙".repeat(41)]) {
    assert.equal((await changeName(rename(asked, code, 1, name))).result, "refused");
  }
  for (const more of [{ name: "乙" }, { operation: "0".repeat(64) }, { designer: "ds-00000000" },
    { series: null }, { ink: "dark" }, { shade: "deep" }, { picture: light }, { sha256: digest(light) }, { licence: "repository" }]) {
    assert.equal((await changeName({ ...valid, ...more })).result, "refused");
  }
  for (const key of [first.picture, facePageCopyKey(digest(asked.picture))]) {
    const original = (await worker.files(key))[0]!;
    try {
      await worker.putFile(key, light, FACE_CACHE, "image/png");
      assert.equal((await changeName(valid)).result, "refused");
      assert.deepEqual((await worker.files(key))[0]!.bytes, light);
    } finally {
      await worker.putFile(key, original.bytes, FACE_CACHE, "image/png");
    }
  }
  assert.equal(await history(), before);
  assert.deepEqual(await worker.faces.now(), now);
  assert.equal((await changeName(valid)).result, "written");
  const after = await history();
  await worker.putFile(first.picture, light, FACE_CACHE, "image/png");
  try {
    assert.deepEqual(await rpc("rename-status", valid), { result: "unavailable" });
    assert.equal((await changeName(valid)).result, "unavailable");
  } finally {
    await worker.putFile(first.picture, asked.picture, FACE_CACHE, "image/png");
  }
  assert.equal((await changeName(valid)).result, "written");
  assert.equal((await worker.fetch("/__test/faces/forget-publication", { method: "POST", body: code })).status, 204);
  assert.equal((await changeName(rename(asked, code, 2, "乙"))).result, "refused");
  assert.equal(await history(), after);
});

function topicChange(asked: Publication, code: string, version: string, subjects: string[]) {
  const { id, designer } = asked;
  const operation = digest(new TextEncoder().encode(JSON.stringify(["topics", id, designer, code, version, ...[...subjects].sort()])));
  return { designer, code, operation, version, subjects };
}

test("listed topics are an owner-only edit of open memberships, preserving positions, choices and history", async () => {
  const asked = (await work());
  const receipt = await publish(asked);
  assert.ok(receipt.came === "listed");
  const { code } = receipt;
  const card = cardStarting(CARD_A);
  await worker.faces.choose(card, code);
  const neighbor = await publish({ ...(await work()), designer: "ds-0000000b", threads: "bob", categories: ["plants", "animals"] });
  assert.ok(neighbor.came === "listed");
  assert.equal(await worker.faces.setDefault(neighbor.code), "done");
  const before = await worker.faces.now();
  const file = await history();
  const state = await status(asked);
  assert.ok(state.result === "written" && state.topics);
  assert.deepEqual(state.topics.selected, ["plants"]);
  const edit = topicChange(asked, code, state.topics.version, ["plants", "animals"]);
  const save = (query: object) => rpc("change-topics", query);
  for (const patch of [{ designer: "ds-0000000b" }, { code: neighbor.code }, { subjects: ["animals"] }, { picture: "a" }, { shade: "deep" }, { ink: "dark" },
    { defaultFace: code }, { row: [] }, { categories: ["plants"] }, { version: "0".repeat(64) }]) {
    assert.notEqual(await save({ ...edit, ...patch }), "saved");
  }
  for (const subjects of [[], ["plants", "plants"], ...["politics", "official", "popular", "new-listings", "default", "curated", "absent"].map(c => ["animals", c])]) {
    assert.equal(await save(topicChange(asked, code, edit.version, subjects)), "refused");
  }
  assert.deepEqual(await worker.faces.now(), before);
  const answers = await Promise.all([save(edit), save(edit)]);
  assert.deepEqual(answers.sort(), ["saved", "stale"]);
  const expected = before.categories.map(c => c.code === "animals" ? { ...c, faces: [...c.faces, code] } : c);
  assert.deepEqual(await worker.faces.now(), { ...before, categories: expected });
  assert.equal(await history(), file);
  const fresh = await status(asked);
  assert.ok(fresh.result === "written" && fresh.topics);
  assert.deepEqual(fresh.topics.selected, ["plants", "animals"]);
  assert.deepEqual(Object.keys(fresh.topics).sort(), ["choices", "selected", "version"]);
  assert.equal(await rpc("topic-receipt", code), edit.operation);
  assert.equal(await save(topicChange(asked, code, fresh.topics.version, ["plants"])), "saved");
  assert.equal(await save(edit), "stale");
  assert.deepEqual(await worker.faces.now(), before);
  assert.equal(await history(), file);
  const chosen = await worker.fetch("/__test/faces/chosen", { method: "POST", body: card });
  assert.equal(await chosen.json(), code);
  await remove(asked, code);
  assert.notEqual(await save(edit), "saved");
});

test("listed topics require the original publication and intact image after an admin change or relisting", async () => {
  const asked = (await work());
  const receipt = await publish(asked);
  assert.ok(receipt.came === "listed");
  const { code, picture } = receipt;
  const change = async () => {
    const state = await status(asked);
    assert.ok(state.result === "written" && state.topics);
    return topicChange(asked, code, state.topics.version, ["animals"]);
  };
  const stale = await change();
  const editPlants = topicChange(asked, code, stale.version, ["plants"]);
  const [saved, added] = await Promise.all([rpc("change-topics", editPlants), worker.faces.addFaces("animals", [code])]);
  assert.ok(saved === "stale" || saved === "saved");
  assert.equal(added, "done");
  assert.ok((await worker.faces.now()).categories.find(c => c.code === "animals")!.faces.includes(code));
  assert.equal(await worker.faces.dropFace("animals", code), "done");
  assert.equal(await rpc("change-topics", stale), "stale");
  const old = await change();
  const grant = await remove(asked, code);
  assert.equal((await restore(grant)).result, "written");
  assert.equal(await rpc("change-topics", old), "stale");
  const edit = await change();
  const before = await worker.faces.now();
  const original = (await worker.files(picture))[0]!;
  await worker.putFile(picture, light, FACE_CACHE, "image/png");
  try {
    assert.equal(await rpc("change-topics", edit), "refused");
  } finally {
    await worker.putFile(picture, original.bytes, FACE_CACHE, "image/png");
  }
  assert.equal((await worker.fetch("/__test/faces/forget-publication", { method: "POST", body: code })).status, 204);
  assert.equal(await rpc("change-topics", edit), "refused");
  assert.deepEqual(await worker.faces.now(), before);
});

type Change = { kind: "create"; name: string } | { kind: "move"; series: string | null } | { kind: "rename"; series: string; name: string };
async function organize(asked: Publication, code: string, change: Change) {
  const offer = await status(asked);
  assert.ok(offer.result === "written" && offer.organize);
  const { designer } = asked;
  const { version } = offer.organize;
  const operation = digest(new TextEncoder().encode(JSON.stringify(["series", asked.id, designer, code, version, change.kind,
    "series" in change ? change.series : null, "name" in change ? change.name : null])));
  return { designer, code, version, operation, change };
}
const arrange = (query: object) => rpc<{ result: string; series: { code: string; name: string } | null }>("organize", query);

test("organize creates and joins once, moves, renames a group and leaves without changing a face", async () => {
  const a = { ...(await work()), designer: "ds-abc12345" };
  const b = { ...(await work()), designer: a.designer, shade: "deep" as const };
  const x = await publish(a);
  const y = await publish(b);
  assert.ok(x.came === "listed" && y.came === "listed");
  const before = await history();
  const original = (await worker.faces.now()).faces.find(f => f.code === x.code)!;
  const make = await organize(a, x.code, { kind: "create", name: "春" });
  const reply = await arrange(make);
  assert.equal(reply.result, "written");
  const series = reply.series!.code;
  assert.deepEqual(await arrange(make), reply);
  const lines = (await history()).slice(before.length).trim().split("\n").map(raw => JSON.parse(raw));
  assert.deepEqual(lines.map(l => l.action), ["series", "update"]);
  assert.equal(lines[1].series, series);
  assert.equal((await arrange(await organize(b, y.code, { kind: "create", name: "春" }))).series?.code, series);
  assert.equal((await arrange(await organize(a, x.code, { kind: "rename", series, name: "<夏>" }))).result, "written");
  assert.ok((await (await worker.fetch("/designers/" + a.designer)).text()).includes("<h2>&lt;夏&gt;</h2>"));
  const related = async () => (await (await worker.fetch("/faces/" + x.code)).text()).includes("/faces/" + y.code);
  assert.ok(await related());
  assert.equal((await arrange(await organize(a, x.code, { kind: "move", series: null }))).series, null);
  assert.ok(!await related());
  assert.equal((await arrange(await organize(a, x.code, { kind: "move", series }))).result, "written");
  const catalogue = await (await worker.fetch("/api/v1/faces")).json() as { faces: { code: string; series: string }[]; series: { code: string; name: string }[] };
  for (const { code } of [x, y]) assert.equal(catalogue.faces.find(f => f.code === code)?.series, series);
  assert.equal(catalogue.series.find(g => g.code === series)?.name, "<夏>");
  const grant = await remove(a, x.code);
  assert.equal((await restore(grant)).result, "written");
  const actual = (await worker.faces.now()).faces.find(f => f.code === x.code)!;
  assert.deepEqual(actual, { ...original, listedAt: actual.listedAt, series });
  assert.deepEqual(facesOfLines(await history()).find(f => f.code === x.code), actual);
  assert.deepEqual((await arrange(make)).series, { code: series, name: "<夏>" });
  const text = await history();
  assert.ok(text.startsWith(before));
  const linesAfter = text.slice(before.length).trim().split("\n").map(l => JSON.parse(l));
  assert.deepEqual(linesAfter.map(l => l.action), ["series", "update", "update", "series", "update", "update", "unlist", "list"]);
  assert.equal(linesAfter[4].series, null);
  assert.equal(linesAfter.at(-1).series, null);
  const folder = new URL("../test-output/studio-publish/", import.meta.url);
  mkdirSync(folder, { recursive: true });
  writeFileSync(new URL("series.jsonl", folder), text);
});

test("organize rejects cross-owner, mixed fields, bad names, duplicate names and stale versions", async () => {
  const asked = { ...(await work()), designer: "ds-abc23456", series: { name: "草木" } };
  const first = await publish(asked);
  assert.ok(first.came === "listed" && first.series);
  const { code, series } = first;
  const stale = await organize(asked, code, { kind: "move", series: null });
  for (const designer of ["official", "ds-00000123"]) {
    const foreign = await worker.faces.makeSeries(designer, "別組");
    assert.ok(foreign.made);
    const target = foreign.series.code;
    assert.equal(await rpc("series-names", { designer: asked.designer, codes: [series, target] }), null);
    assert.equal(await rpc("series-names", { designer, codes: [series] }), null);
    assert.equal((await arrange(await organize(asked, code, { kind: "move", series: target }))).result, "refused");
    assert.equal((await arrange(await organize(asked, code, { kind: "rename", series: target, name: "森林" }))).result, "refused");
  }
  const other = await worker.faces.makeSeries(asked.designer, "森林");
  assert.ok(other.made);
  const before = await history();
  assert.equal((await arrange(stale)).result, "refused");
  assert.equal((await arrange(await organize(asked, code, { kind: "rename", series, name: "森林" }))).result, "duplicate");
  for (const name of ["", " 前", "後　", "斷\n行", "甲\u2028乙", "\u0000", "a\u009f", "🌙".repeat(41)]) {
    for (const change of [{ kind: "rename", series, name }, { kind: "create", name }] as const) {
      assert.equal((await arrange(await organize(asked, code, change))).result, "refused");
    }
  }
  const edit = await organize(asked, code, { kind: "rename", series, name: "🌙".repeat(40) });
  for (const more of [{ sha256: digest(dark) }, { ink: "dark" }, { shade: "deep" }, { picture: [1, 2] }, { name: "夾帶" }]) {
    assert.equal((await arrange({ ...edit, ...more })).result, "refused");
    assert.equal((await arrange({ ...edit, change: { ...edit.change, ...more } })).result, "refused");
  }
  assert.equal((await arrange({ ...edit, operation: "0".repeat(64) })).result, "refused");
  assert.equal(await history(), before);
  assert.equal((await arrange(edit)).result, "written");
  assert.ok((await worker.faces.nameSeries(other.series.code, "🌙".repeat(40))).made);
  assert.equal((await arrange(await organize(asked, code, { kind: "create", name: "🌙".repeat(40) }))).result, "duplicate");
  assert.equal((await publish({ ...(await work()), designer: asked.designer, series: { name: "🌙".repeat(40) } })).came, "refused");
  const another = await publish({ ...(await work()), designer: asked.designer, series: { code: other.series.code } });
  assert.ok(another.came === "listed");
  const publicPage = await (await worker.fetch("/designers/" + asked.designer)).text();
  const label = block("designer-page.md", "同名系列")[0]!;
  for (const number of [series, other.series.code]) {
    assert.ok(publicPage.includes(label.replace("春日", "🌙".repeat(40)).replace("s-7k2q9fm4", number)));
  }
  assert.equal((await arrange(await organize(asked, code, { kind: "move", series: other.series.code }))).series?.code, other.series.code);
});

test("organize keeps one atomic append on lost replies and checks every member before renaming", async () => {
  const a = { ...(await work()), designer: "ds-abc34567" };
  const x = await publish(a);
  assert.ok(x.came === "listed");
  const query = await organize(a, x.code, { kind: "create", name: "夏" });
  const before = await history();
  await worker.faces.failWrites("before");
  try {
    assert.equal((await arrange(query)).result, "recover");
  } finally {
    await worker.faces.failWrites(false);
  }
  assert.equal(await history(), before);
  assert.equal((await worker.faces.now()).faces.find(f => f.code === x.code)?.series, null);
  await worker.faces.failWrites("unconfirmed");
  try {
    assert.equal((await arrange(query)).result, "unavailable");
  } finally {
    await worker.faces.failWrites(false);
  }
  const written = await history();
  await worker.restart();
  assert.deepEqual(await rpc("organize-status", query), { result: "recover" });
  assert.equal((await worker.faces.now()).faces.find(f => f.code === x.code)?.series, null);
  await worker.putFile(x.picture, light, FACE_CACHE, "image/png");
  try {
    assert.equal((await arrange(query)).result, "unavailable");
    assert.equal((await worker.faces.now()).faces.find(f => f.code === x.code)?.series, null);
  } finally {
    await worker.putFile(x.picture, a.picture, FACE_CACHE, "image/png");
  }
  const result = await arrange(query);
  assert.equal(result.result, "written");
  assert.equal(await history(), written);
  assert.equal(written.slice(before.length).trim().split("\n").length, 2);
  const series = result.series!.code;
  const secondPicture = await lightPicture();
  const second = await publish({ ...(await work()), designer: a.designer, series: { code: series }, ink: "dark", picture: secondPicture });
  assert.ok(second.came === "listed");
  const edit = await organize(a, x.code, { kind: "rename", series, name: "秋" });
  const unchanged = await history();
  await worker.putFile(second.picture, dark, FACE_CACHE, "image/png");
  try {
    assert.equal((await arrange(edit)).result, "refused");
  } finally {
    await worker.putFile(second.picture, secondPicture, FACE_CACHE, "image/png");
  }
  await worker.fetch("/__test/faces/forget-publication", { method: "POST", body: second.code });
  assert.equal((await arrange(edit)).result, "refused");
  assert.equal(await history(), unchanged);
});

test("a first publication cannot take a picture another face has, official or a designer's, listed or not (#1688)", async () => {
  const official = await darkPicture();
  const officialFace = { code: "samepic", name: "官方", credit: "島民證明提供", creditUrl: "", ink: "light", shade: true,
    licence: "repository", designer: "official", series: null };
  const officialListing = await worker.faces.list(officialFace, ["plants"], official);
  assert.ok(officialListing.listed, JSON.stringify(officialListing));
  const onOfficial = { ...(await work()), picture: official };
  const before = await history();
  const files = await worker.files("faces/");
  assert.deepEqual(await publish(onOfficial), { came: "refused", why: "picture_taken" });
  assert.equal((await status(onOfficial)).result, "refused");
  assert.equal(await history(), before);
  assert.deepEqual((await worker.files("faces/")).map(f => f.key), files.map(f => f.key));

  const mine = await work();
  const listed = await publish(mine);
  assert.ok(listed.came === "listed");
  // Another designer, name, shade or series: the same PNG is still the same picture.
  for (const change of [{ designer: "ds-0000000b", threads: "bob" }, { name: "山" }, { shade: "deep" }, { series: { name: "同一張" } }]) {
    assert.deepEqual(await publish({ ...(await work()), ...change, picture: mine.picture } as Publication), { came: "refused", why: "picture_taken" }, JSON.stringify(change));
  }
  const query = await remove(mine, listed.code);
  assert.deepEqual(await publish({ ...(await work()), picture: mine.picture }), { came: "refused", why: "picture_taken" }, "a removed face keeps its picture");
  assert.equal((await restore(query)).result, "written", "its own code may come back");
  assert.equal(await worker.faces.unlist(officialFace.code), "done");
  assert.deepEqual(await publish({ ...(await work()), picture: official }), { came: "refused", why: "picture_taken" }, "so does a removed official face");
});

test("two works publishing one picture at once get one face (#1688)", async () => {
  const picture = await darkPicture();
  const results = await Promise.all([publish({ ...(await work()), picture }), publish({ ...(await work()), picture, name: "山" })]);
  assert.equal(results.filter(r => r.came === "listed").length, 1);
  assert.deepEqual(results.find(r => r.came !== "listed"), { came: "refused", why: "picture_taken" });
  assert.equal(facesOfLines(await history()).filter(f => f.sha256 === digest(picture)).length, 1);
});

test("an interrupted first publication keeps its picture: its own retry completes, another work is refused (#1688)", async () => {
  const asked = await work();
  await worker.faces.failWrites("before");
  try {
    assert.equal((await publish(asked)).came, "not_written");
  } finally {
    await worker.faces.failWrites(false);
  }
  assert.equal((await status(asked)).result, "reserved");
  assert.deepEqual(await publish({ ...(await work()), picture: asked.picture }), { came: "refused", why: "picture_taken" });
  const done = await publish(asked);
  assert.ok(done.came === "listed");
  assert.deepEqual(await publish(asked), done);
  assert.equal((await status(asked)).result, "written");
});

test("a reservation made before #1688 on a shared picture completes on its retry", async () => {
  const listed = await work();
  const reserved = { ...(await work()), picture: listed.picture };
  await worker.faces.sharePictures(true);
  try {
    assert.equal((await publish(listed)).came, "listed");
    await worker.faces.failWrites("before");
    try {
      assert.equal((await publish(reserved)).came, "not_written");
    } finally {
      await worker.faces.failWrites(false);
    }
  } finally {
    await worker.faces.sharePictures(false);
  }
  assert.equal((await status(reserved)).result, "reserved");
  assert.equal((await publish(reserved)).came, "listed", "its own reservation is no new face");
  assert.equal((await status(reserved)).result, "written");
});

test("a legacy approval cannot take another face's picture; asked again it gives its own face back (#1688)", async () => {
  const { id: work1, name, threads, ink, shade, designer, series, categories, picture } = await work();
  const approval = { id: work1, code: null, name, threads, ink, shade, designer, series, categories, terms: REVIEW_TERMS_SHA256, picture };
  const first = await worker.faces.listForStudio(approval);
  assert.equal(first.came, "listed");
  assert.deepEqual(await worker.faces.listForStudio(approval), first);
  assert.deepEqual(await worker.faces.listForStudio({ ...approval, id: id() }), { came: "refused", why: "picture_taken" });
  assert.deepEqual(await publish({ ...(await work()), picture }), { came: "refused", why: "picture_taken" });
});
