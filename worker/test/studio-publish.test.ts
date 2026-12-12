import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { FACES_KEY, faceKey, facesOfLines } from "../src/face-list.ts";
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

test("the original operation alone completes an unconfirmed append, without a second public line", async () => {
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

test("the holder's rendered proof card and sharing image survive a conflicting replay and a new code", async () => {
  const card = cardStarting(CARD_A);
  await pagesWorld(worker, "2026-11-20", [r("2026-11-06", card, "threads:alice")]);
  const asked = work();
  const receipt = await publish(asked);
  assert.ok(receipt.came === "listed");
  await worker.faces.choose(card, receipt.code);
  async function rendered() {
    const { page } = await getPage(worker, "/p/" + CARD_A);
    const html = /<div class="proof-card.*?\n<\/div>\n<\/div>/s.exec(page)![0];
    assert.ok(html.includes(digest(dark)) && html.includes("@alice"));
    const path = /\/p\/7K2Q9FM4XD\/card.png\?v=[a-f0-9]+/.exec(page)![0];
    const png = await worker.fetch(path);
    assert.equal(png.status, 200);
    return { html, path, bytes: new Uint8Array(await png.arrayBuffer()) };
  }
  const before = await rendered();
  assert.equal((await publish({ ...asked, shade: "deep" })).came, "refused");
  assert.equal((await publish({ ...asked, picture: light, ink: "dark" })).came, "refused");
  assert.equal((await publish({ ...work(), shade: "deep" })).came, "listed");
  assert.deepEqual(await rendered(), before);
});
