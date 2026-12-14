// Stopping and resuming the offering of a designer's face (#1690, ADR-0043:
// 停止提供、恢復提供): what the studio's entrypoint answers, and what a card
// holder and a visitor then see. The offering is the back end's own: no line
// of the public file says it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { FACES_KEY } from "../src/face-list.ts";
import type { OfferingChange, OfferingStatus, ListingStatus } from "../src/studio-listing.ts";
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";
import { darkPicture, lightPicture } from "./face-pictures.ts";
import { startWorker, type TestWorker } from "./harness.ts";
import { START } from "./records.ts";

const designer = "ds-7k2q9fm4";
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
let worker: TestWorker;
before(async () => {
  worker = await startWorker();
  await worker.setClock(START);
  await worker.faces.setCategory("animals", "動物", 1, []);
});
after(() => worker.close());

const idOf = (code: string) => hash(code).slice(0, 32);
/** The SHA-256 of each listed face's picture: no two drawn pictures are the same (#1688). */
const pictures = new Map<string, string>();

async function listed(code: string, light = false): Promise<void> {
  const picture = light ? await lightPicture() : await darkPicture();
  const receipt = await worker.faces.listForStudio({
    id: idOf(code), code, designer, threads: "alice", name: "黑熊", categories: ["animals"], terms: REVIEW_TERMS_SHA256,
    picture, ink: light ? "dark" : "light", shade: light ? "none" : "standard",
  });
  assert.equal(receipt.came, "listed");
  pictures.set(code, hash(picture));
}

/** The change the studio sends for this face at this version: the operation is the same however often it is made. */
const change = (code: string, action: "stop" | "resume", version: number, owner = designer): OfferingChange => ({
  designer: owner, code, version, action, operation: hash(JSON.stringify(["offering", idOf(code), owner, code, version, action])),
});

async function ask(method: "offering" | "offering-status", query: unknown): Promise<OfferingStatus> {
  const response = await worker.fetch("/__test/faces/" + method, { method: "POST", body: JSON.stringify(query) });
  assert.equal(response.status, 200);
  return response.json();
}
const offer = (query: unknown) => ask("offering", query);
const offeringStatus = (query: unknown) => ask("offering-status", query);
const file = async () => new TextDecoder().decode((await worker.files(FACES_KEY))[0]?.bytes);

async function listingOffering(code: string) {
  const response = await worker.fetch("/__test/faces/listing-status", {
    method: "POST", body: JSON.stringify({ id: idOf(code), designer, code, at: null, sha256: pictures.get(code) }),
  });
  const status = await response.json() as ListingStatus;
  assert.equal(status.result, "written");
  return status.result === "written" ? status.offering : undefined;
}

test("a designer stops offering their face once, however often the same change is sent, and nothing public is written", async () => {
  await listed("bear");
  const before = await file();
  assert.deepEqual(await listingOffering("bear"), { version: 1, current: { state: "offered" } });
  const stop = change("bear", "stop", 1);
  for (const wrong of [{ ...stop, designer: "ds-aaaaaaaa" }, { ...stop, designer: "official" }, { ...stop, operation: hash("other") },
    { ...stop, action: "ban" }, { ...stop, reason: "curation" }, { ...stop, code: "missing" }]) {
    assert.equal((await offer(wrong)).result, "refused");
  }
  assert.deepEqual(await offeringStatus(stop), { result: "not_written", version: 1, offering: { state: "offered" } });
  const [first, again] = await Promise.all([offer(stop), offer(stop)]);
  const stopped = { result: "written", version: 2, offering: { state: "stopped", by: "designer" } };
  assert.deepEqual(first, stopped);
  assert.deepEqual(again, stopped);
  assert.deepEqual(await offer(stop), stopped, "a reply that was lost is asked again and answered the same");
  assert.deepEqual(await offeringStatus(stop), stopped);
  assert.deepEqual(await listingOffering("bear"), { version: 2, current: { state: "stopped", by: "designer" } });
  assert.equal(await file(), before);
  assert.equal((await worker.faces.now()).faces.find((f) => f.code === "bear")?.unlistedAt, null, "the face stays listed");
});

test("a designer resumes only their own stop, and only at the version they saw", async () => {
  await listed("cat", true);
  assert.equal((await offer(change("cat", "resume", 1))).result, "refused", "nothing to resume");
  assert.equal((await offer(change("cat", "stop", 1))).result, "written");
  assert.deepEqual(await offer(change("cat", "stop", 1)), { result: "written", version: 2, offering: { state: "stopped", by: "designer" } });
  const stale = change("cat", "resume", 1);
  assert.deepEqual(await offer(stale), { result: "stale", version: 2, offering: { state: "stopped", by: "designer" } });
  const resumed = await offer(change("cat", "resume", 2));
  assert.deepEqual(resumed, { result: "written", version: 3, offering: { state: "offered" } });
  assert.deepEqual(await offeringStatus(change("cat", "stop", 1)), { result: "written", version: 3, offering: { state: "offered" } },
    "an earlier change that was made is answered as made, with the offering as it is now");

  assert.equal(await worker.faces.changeOffering("cat", "stop"), "done");
  assert.deepEqual(await offer(change("cat", "resume", 4)), { result: "refused" }, "a designer cannot undo our stop");
  assert.deepEqual(await offeringStatus(change("cat", "resume", 4)), { result: "refused" });
  assert.equal((await offer(change("cat", "stop", 4))).result, "refused", "already stopped");
  assert.equal(await worker.faces.changeOffering("cat", "resume"), "done");
  assert.equal((await offer(change("cat", "stop", 5))).result, "written");
});

test("our removal leaves the offering as it was, and neither the designer nor the maintainer can change a removed face's", async () => {
  await listed("fox");
  assert.equal((await offer(change("fox", "stop", 1))).result, "written");
  assert.equal(await worker.faces.ban("fox"), "done");
  assert.deepEqual(await listingOffering("fox"), { version: 2, current: { state: "stopped", by: "designer" } });
  assert.equal((await offer(change("fox", "resume", 2))).result, "refused");
  assert.equal(await worker.faces.changeOffering("fox", "resume"), "unchanged");
  assert.deepEqual(await listingOffering("fox"), { version: 2, current: { state: "stopped", by: "designer" } });
});
