// A designer orders their own faces (#1698, ADR-0043): their page lists them
// in that order, their faces' pages recommend the others in it, and the
// page's link preview is the first one shown. A face first listed comes
// last; a stopped or banned one is left out and keeps its place. The order
// is the back end's alone: no line of the public file says it.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { FACES_KEY } from "../src/face-list.ts";
import type { DesignerOrder, OrderChange, OrderResult, StudioWork } from "../src/studio-listing.ts";
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";
import { darkPicture } from "./face-pictures.ts";
import { startWorker, type TestWorker } from "./harness.ts";
import { START } from "./records.ts";

const ALICE = "ds-7k2q9fm4";
const BOB = "ds-aaaaaaaa";
// 甲, 乙, 丙, 丁; listed in this order, so the order is 甲, 乙, 丙 at first.
const NAMES: Record<string, string> = { jia: "甲", yi: "乙", bing: "丙", ding: "丁", bob: "鮑" };
let worker: TestWorker;
let id = 0;

async function list(code: string, designer = ALICE): Promise<void> {
  const work: Partial<StudioWork> = {
    id: String(++id).padStart(32, "0"), code, designer, threads: designer === ALICE ? "alice" : "bob", name: NAMES[code]!,
    ink: "light", shade: "standard", categories: ["animals"], terms: REVIEW_TERMS_SHA256,
  };
  const listed = await worker.faces.listForStudio({ ...work, picture: await darkPicture() });
  assert.equal(listed.came, "listed", JSON.stringify(listed));
}

before(async () => {
  worker = await startWorker();
  await worker.setClock(START);
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
  for (const code of ["jia", "yi", "bing"]) await list(code);
  await list("bob", BOB);
});
after(() => worker?.close());

const orderOf = async (designer: unknown): Promise<DesignerOrder | null> =>
  (await worker.fetch("/__test/faces/designer-order", { method: "POST", body: JSON.stringify(designer) })).json();
const change = async (query: OrderChange | Record<string, unknown>): Promise<OrderResult> =>
  (await worker.fetch("/__test/faces/change-order", { method: "POST", body: JSON.stringify(query) })).json();
const codes = async (designer = ALICE) => (await orderOf(designer))!.map((f) => f.code);

/** The faces the designer's page lists, in order, and the name its link preview is. */
async function designerPage(): Promise<{ faces: string[]; preview: string | null; status: number }> {
  const response = await worker.fetch(`/designers/${ALICE}`);
  const page = await response.text();
  return {
    status: response.status,
    faces: [...page.matchAll(/href="\/faces\/([a-z-]+)"/g)].map((m) => m[1]!),
    preview: /property="og:image:alt" content="([^"]*)"/.exec(page)?.[1] ?? null,
  };
}

/** The faces a face's page recommends, in order. */
async function recommended(code: string): Promise<string[]> {
  const page = await (await worker.fetch(`/faces/${code}`)).text();
  const related = page.slice(page.indexOf('class="face-related"'));
  return page.includes('class="face-related"') ? [...related.matchAll(/href="\/faces\/([a-z-]+)"/g)].map((m) => m[1]!) : [];
}

/** That the designer's page lists `faces` with the first as its preview, and each face's page recommends the others in the same order. */
async function shownAs(faces: string[]): Promise<void> {
  const page = await designerPage();
  assert.deepEqual(page.faces, faces);
  assert.equal(page.preview, NAMES[faces[0]!]);
  for (const code of faces) assert.deepEqual(await recommended(code), faces.filter((f) => f !== code), code);
}

test("a designer's order is their page's, their faces' recommendations' and the preview's, through every change of its faces", async () => {
  const file = new TextDecoder().decode((await worker.files(FACES_KEY))[0]?.bytes);
  const catalog = async () => (await worker.fetch("/api/v1/faces")).text();
  const choices = await catalog();
  await shownAs(["jia", "yi", "bing"]);
  assert.deepEqual(await orderOf(ALICE), [{ code: "jia", shown: true }, { code: "yi", shown: true }, { code: "bing", shown: true }]);

  assert.equal(await change({ designer: ALICE, previous: ["jia", "yi", "bing"], faces: ["yi", "jia", "bing"] }), "saved");
  assert.equal(await change({ designer: ALICE, previous: ["jia", "yi", "bing"], faces: ["yi", "jia", "bing"] }), "saved", "a reply that was lost is asked again and answered the same");
  await shownAs(["yi", "jia", "bing"]);
  assert.equal(new TextDecoder().decode((await worker.files(FACES_KEY))[0]?.bytes), file, "no line of the public file says the order");
  assert.equal(await catalog(), choices, "what card holders choose from, its categories, popular and new listings, is as it was");

  await list("ding");
  assert.deepEqual(await codes(), ["yi", "jia", "bing", "ding"], "a face first listed comes last");
  await shownAs(["yi", "jia", "bing", "ding"]);

  assert.equal(await worker.faces.changeOffering("yi", "stop"), "done");
  await shownAs(["jia", "bing", "ding"]);
  assert.deepEqual((await orderOf(ALICE))![0], { code: "yi", shown: false }, "a stopped face keeps its place");
  assert.equal(await worker.faces.ban("yi"), "done");
  assert.equal(await worker.faces.unban("yi"), "done");
  await shownAs(["jia", "bing", "ding"]);
  assert.equal(await worker.faces.changeOffering("yi", "resume"), "done");
  await shownAs(["yi", "jia", "bing", "ding"]);

  assert.equal(await worker.faces.ban("jia"), "done");
  await shownAs(["yi", "bing", "ding"]);
  assert.deepEqual((await orderOf(ALICE))![1], { code: "jia", shown: false }, "a banned face keeps its place");
  assert.equal(await worker.faces.unban("jia"), "done");
  await shownAs(["yi", "jia", "bing", "ding"]);
});

test("a face that is not shown can be moved, and comes back where it was put", async () => {
  assert.equal(await worker.faces.changeOffering("ding", "stop"), "done");
  assert.equal(await change({ designer: ALICE, previous: ["yi", "jia", "bing", "ding"], faces: ["ding", "yi", "jia", "bing"] }), "saved");
  await shownAs(["yi", "jia", "bing"]);
  assert.equal(await worker.faces.changeOffering("ding", "resume"), "done");
  await shownAs(["ding", "yi", "jia", "bing"]);
});

test("an order made of one that is not the current one is not saved, nor one that is not of one's own faces exactly", async () => {
  const now = await codes();
  assert.equal(await change({ designer: ALICE, previous: ["yi", "jia", "bing", "ding"], faces: ["bing", "ding", "yi", "jia"] }), "stale", "another tab saved since");
  assert.equal(await change({ designer: ALICE, previous: ["ding", "yi", "jia"], faces: ["yi", "ding", "jia"] }), "stale", "a face was listed since");
  for (const faces of [["ding", "yi", "jia"], ["ding", "yi", "jia", "bing", "bob"], ["ding", "yi", "jia", "jia"], ["ding", "yi", "jia", "bob"]]) {
    assert.equal(await change({ designer: ALICE, previous: now, faces }), "refused", JSON.stringify(faces));
  }
  assert.equal(await change({ designer: BOB, previous: ["bob"], faces: ["bob"] }), "saved");
  assert.equal(await change({ designer: BOB, previous: ["bob"], faces: ["jia"] }), "refused", "nobody orders another's face");
  for (const query of [
    { designer: "official", previous: [], faces: [] },
    { designer: "ds-1", previous: now, faces: now },
    { designer: ALICE, previous: now, faces: now.join(",") },
    { designer: ALICE, previous: now, faces: now, extra: 1 },
  ]) assert.equal(await change(query), "refused", JSON.stringify(query));
  assert.deepEqual(await codes(), now);
  assert.deepEqual(await codes(BOB), ["bob"]);
  for (const designer of ["official", "ds-1", 7]) assert.equal(await orderOf(designer), null, JSON.stringify(designer));
  assert.deepEqual(await orderOf("ds-bbbbbbbb"), [], "a designer with no face has an empty order");
});
