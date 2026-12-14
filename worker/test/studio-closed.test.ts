// A designer's account that is deleted or disabled (#1691, ADR-0043): the
// studio tells the back end the designer number is closed before it deletes
// the account, and every face of that number is then stopped, the ones
// listed later too. What was stopped stays stopped, what was unlisted stays
// unlisted, and no line of the public file says any of it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { FACES_KEY } from "../src/face-list.ts";
import type { ListingStatus, OfferingChange, OfferingStatus } from "../src/studio-listing.ts";
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";
import { darkPicture, lightPicture } from "./face-pictures.ts";
import { startWorker, type TestWorker } from "./harness.ts";
import { START } from "./records.ts";

const designer = "ds-7k2q9fm4";
const other = "ds-aaaaaaaa";
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const idOf = (code: string) => hash(code).slice(0, 32);
const pictures = new Map<string, string>();
let worker: TestWorker;
before(async () => {
  worker = await startWorker();
  await worker.setClock(START);
  await worker.faces.setCategory("animals", "動物", 1, []);
});
after(() => worker.close());

/** Every picture drawn is another file (face-pictures.ts), as no two listed faces may share one (#1688). */
async function listed(code: string, owner = designer): Promise<void> {
  const light = pictures.size % 2 === 1;
  const picture = light ? await lightPicture() : await darkPicture();
  const receipt = await worker.faces.listForStudio({
    id: idOf(code), code, designer: owner, threads: owner === designer ? "alice" : "bob", name: "黑熊", series: null, categories: ["animals"],
    terms: REVIEW_TERMS_SHA256, picture, ink: light ? "dark" : "light", shade: light ? "none" : "standard",
  });
  assert.equal(receipt.came, "listed", code);
  pictures.set(code, hash(picture));
}

const close = async (number: unknown) => {
  const response = await worker.fetch("/__test/faces/close-designer", { method: "POST", body: JSON.stringify(number) });
  assert.equal(response.status, 200);
  return response.json();
};

async function offering(code: string, owner = designer) {
  const response = await worker.fetch("/__test/faces/listing-status", {
    method: "POST", body: JSON.stringify({ id: idOf(code), designer: owner, code, at: null, sha256: pictures.get(code) }),
  });
  const status = await response.json() as ListingStatus;
  assert.equal(status.result, "written", code);
  return status.result === "written" ? status.offering?.current : undefined;
}

const offered = async () => ((await (await worker.fetch("/api/v1/faces")).json()) as { faces: { code: string }[] }).faces.map((f) => f.code);
const file = async () => new TextDecoder().decode((await worker.files(FACES_KEY))[0]?.bytes);

const change = (code: string, action: "stop" | "resume", version: number): OfferingChange => ({
  designer, code, version, action, operation: hash(JSON.stringify(["offering", idOf(code), designer, code, version, action])),
});
const offer = async (query: OfferingChange): Promise<OfferingStatus> =>
  (await worker.fetch("/__test/faces/offering", { method: "POST", body: JSON.stringify(query) })).json();

test("a designer number with no face closes as well", async () => {
  assert.equal(await close("ds-bbbbbbbb"), "done");
  assert.equal(await close("ds-bbbbbbbb"), "done");
});

test("closing stops every face of the number, now and listed later, and nothing public is written", async () => {
  await listed("bear");
  await listed("cat");
  await listed("fox");
  await listed("owl", other);
  assert.equal((await offer(change("cat", "stop", 1))).result, "written");
  assert.equal(await worker.faces.unlist("fox"), "done");
  const before = await file();
  for (const wrong of ["official", "ds-1", "", null, 7, ["ds-7k2q9fm4"]]) assert.equal(await close(wrong), "refused", JSON.stringify(wrong));

  const [first, again] = await Promise.all([close(designer), close(designer)]);
  assert.equal(first, "done");
  assert.equal(again, "done", "a reply that was lost is asked again and answered the same");
  assert.equal(await close(designer), "done");

  assert.deepEqual(await offering("bear"), { state: "stopped", by: "account" });
  assert.deepEqual(await offering("cat"), { state: "stopped", by: "account" });
  assert.deepEqual(await offering("owl", other), { state: "offered" });
  const list = await offered();
  assert.ok(!list.includes("bear") && !list.includes("cat") && !list.includes("fox"), "none of them can be chosen");
  assert.ok(list.includes("owl"));
  assert.equal((await worker.fetch(`/designers/${designer}`)).status, 404, "the designer page has nothing left to offer");
  assert.equal(await file(), before, "no line of the public file is written");
  assert.equal((await worker.faces.now()).faces.find((f) => f.code === "bear")?.unlistedAt, null, "the face stays listed for the cards that have it");
  assert.notEqual((await worker.faces.now()).faces.find((f) => f.code === "fox")?.unlistedAt, null, "the unlisted one stays unlisted");

  // A publication still on its way when the account went is stopped as it lands.
  await listed("deer");
  assert.deepEqual(await offering("deer"), { state: "stopped", by: "account" });
  assert.ok(!(await offered()).includes("deer"));
});

test("nobody resumes a closed designer's face, not a maintainer either", async () => {
  assert.equal(await worker.faces.changeOffering("bear", "resume"), "unchanged");
  assert.equal(await worker.faces.changeOffering("cat", "resume"), "unchanged", "not even the designer's own stop from before");
  assert.equal(await worker.faces.changeOffering("bear", "stop"), "unchanged", "it is stopped already");
  assert.equal((await offer(change("cat", "resume", 2))).result, "refused");
  assert.deepEqual(await offering("fox"), { state: "stopped", by: "account" }, "the unlisted one is stopped too, for when the unlisting is lifted");
});
