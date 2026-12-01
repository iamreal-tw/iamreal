// The counts of the vote on card faces in the list of faces (#755; #747,
// 定了的, 6, 9 and 10; docs/api/card-proof.md, `GET /api/v1/faces`): the
// daily work of the proof log's object counts this month's ballots, and the
// list gives each face that count and the category "熱門" in its order.
// Against the whole Worker in the local workerd (test/harness.ts), with the
// verifier that judges a proof by its first byte (test/records.ts). The
// object's alarm is held, so its daily work runs only when a test runs it.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { codeBlocks, copySection } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { GOOD_PROOF, circuitOf, freshProofLog, newCard, publishCrl, tw } from "./records.ts";

const DECEMBER = "iamreal-test:faces-2026-12:0___";
const JANUARY = "iamreal-test:faces-2027-01:0___";

let worker: TestWorker;
let root: string;
let scope = DECEMBER;

/** The faces, listed one a minute apart in this order, so that each is listed later than the one before it. */
const FACES = ["blue-magpie", "leopard-cat", "black-bear", "glass-night", "glass-white"] as const;

before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  const picture = await darkPicture();
  assert.equal(await worker.faces.setCategory("glass", "海棠花玻璃", 1, []), "done");
  assert.equal(await worker.faces.setCategory("animals", "台灣的動物", 2, []), "done");
  for (const [i, code] of FACES.entries()) {
    await worker.setClock(new Date(Date.UTC(2026, 10, 30, 4, i)));
    const listing = await worker.faces.list({ code, name: code, credit: "以 AI 繪製", creditUrl: "", ink: "light", shade: true, licence: "repository", political: false }, [code.startsWith("glass") ? "glass" : "animals"], picture);
    assert.equal(listing.listed, true, code);
  }
  assert.equal(await worker.faces.setRow(["glass-white", "blue-magpie"]), "done");
});
after(() => worker.close());

/** A proof log without a ballot, at noon of 2026-12-10 in Taiwan, with a G3 CRL of that date; its alarm runs only when a test runs it. */
beforeEach(async () => {
  await freshProofLog(worker);
  await worker.setClock(tw("2026-12-10", "12:00:00"));
  root = await publishCrl(worker, { issuer: "G3", number: 20, thisUpdate: new Date("2026-12-09T21:00:00Z"), serials: [11, 12] });
  await worker.proofLog.holdAlarm(true);
  scope = DECEMBER;
});

/** Casts a ballot of `card` for `face` in the vote scope of the month, with a new challenge; it is kept. */
async function vote(card: string, face: string): Promise<void> {
  const body = { scope_string: scope, scoped_id: card, face, challenge: await worker.issueChallenge(), issuer: "G3", smt_root: root, circuit: circuitOf("G3"), proof: GOOD_PROOF };
  const res = await worker.fetch("/api/v1/ballots", { method: "POST", body: JSON.stringify(body), headers: { "CF-Connecting-IP": "203.0.113.7" } });
  assert.equal(res.status, 201, await res.text());
}

/** The clock shows `time` of `date` in Taiwan, and the proof log's alarm runs. */
async function dailyWorkAt(date: string, time: string): Promise<void> {
  await worker.setClock(tw(date, time));
  await worker.proofLog.runAlarm();
}

interface FaceList {
  faces: { code: string; votes: number }[];
  categories: { code: string; name: string; faces: string[] }[];
  row: string[];
  vote: { month: string; counted_on: string | null };
}

async function faceList(): Promise<FaceList> {
  const res = await worker.fetch("/api/v1/faces");
  assert.equal(res.status, 200);
  return (await res.json()) as FaceList;
}

/** Each face's count, by code, as the list gives it. */
async function votes(): Promise<Record<string, number>> {
  return Object.fromEntries((await faceList()).faces.map((f) => [f.code, f.votes]));
}
const none = Object.fromEntries(FACES.map((f) => [f, 0]));

/** The name of the category "熱門", as design/copy/ writes it. */
const [[POPULAR_NAME]] = codeBlocks(copySection("faces.md", "分類「熱門」")) as [[string]];

/** The faces of "熱門", the first category. */
async function popular(): Promise<string[]> {
  const [first] = (await faceList()).categories;
  assert.deepEqual([first!.code, first!.name], ["popular", POPULAR_NAME]);
  return first!.faces;
}

describe("the counts are made once a day", () => {
  test("before the daily work runs the list gives the counts it made last; after, the new ones", async () => {
    await vote(newCard(), "blue-magpie");
    await vote(newCard(), "blue-magpie");
    await vote(newCard(), "leopard-cat");
    // Never counted yet: every face has none. A new object first counts when the date after its first begins.
    assert.deepEqual(await votes(), none);
    assert.deepEqual((await faceList()).vote, { month: "2026-12", counted_on: null });
    await dailyWorkAt("2026-12-10", "23:59:59");
    assert.deepEqual((await faceList()).vote, { month: "2026-12", counted_on: null });

    await dailyWorkAt("2026-12-11", "00:00:00");
    assert.deepEqual(await votes(), { ...none, "blue-magpie": 2, "leopard-cat": 1 });
    assert.deepEqual((await faceList()).vote, { month: "2026-12", counted_on: "2026-12-11" });

    // More ballots the same day: the list gives the counts of midnight until the next date's work.
    await worker.setClock(tw("2026-12-11", "12:00:00"));
    root = await publishCrl(worker, { issuer: "G3", number: 21, thisUpdate: new Date("2026-12-10T21:00:00Z"), serials: [11, 12] });
    await vote(newCard(), "leopard-cat");
    await vote(newCard(), "leopard-cat");
    await dailyWorkAt("2026-12-11", "23:59:59");
    assert.deepEqual(await votes(), { ...none, "blue-magpie": 2, "leopard-cat": 1 });

    await dailyWorkAt("2026-12-12", "00:00:00");
    assert.deepEqual(await votes(), { ...none, "blue-magpie": 2, "leopard-cat": 3 });
    assert.deepEqual((await faceList()).vote, { month: "2026-12", counted_on: "2026-12-12" });
  });

  test("a card that changed its ballot counts once, for the face of its last", async () => {
    const card = newCard();
    await vote(card, "blue-magpie");
    await vote(card, "leopard-cat");
    await vote(card, "black-bear");
    await vote(newCard(), "blue-magpie");
    await dailyWorkAt("2026-12-11", "00:00:00");
    assert.deepEqual(await votes(), { ...none, "blue-magpie": 1, "black-bear": 1 });
  });
});

describe("熱門", () => {
  test("first of the categories; by this month's count, the most first; a tie by last month's; then the face listed last first. The other categories and the row are the maintainer's", async () => {
    // December: black-bear 2, leopard-cat 1.
    await worker.setClock(tw("2026-12-30", "12:00:00"));
    root = await publishCrl(worker, { issuer: "G3", number: 41, thisUpdate: new Date("2026-12-29T21:00:00Z"), serials: [11, 12] });
    await vote(newCard(), "black-bear");
    await vote(newCard(), "black-bear");
    await vote(newCard(), "leopard-cat");
    await dailyWorkAt("2026-12-30", "12:00:01");
    assert.deepEqual(await popular(), ["black-bear", "leopard-cat", "glass-white", "glass-night", "blue-magpie"]);

    // January has begun and its work has not run: the list is December's still, and says so.
    await worker.setClock(tw("2027-01-01", "00:00:00"));
    assert.deepEqual((await faceList()).vote, { month: "2026-12", counted_on: "2026-12-30" });
    assert.deepEqual(await votes(), { ...none, "black-bear": 2, "leopard-cat": 1 });
    // The first work of January: no ballot of January yet, every face has none; December's decide 熱門.
    await dailyWorkAt("2027-01-01", "00:00:00");
    assert.deepEqual((await faceList()).vote, { month: "2027-01", counted_on: "2027-01-01" });
    assert.deepEqual(await votes(), none);
    assert.deepEqual(await popular(), ["black-bear", "leopard-cat", "glass-white", "glass-night", "blue-magpie"]);

    // January: blue-magpie 2, leopard-cat 1, black-bear 1, the glass ones none in either month.
    await worker.setClock(tw("2027-01-05", "12:00:00"));
    root = await publishCrl(worker, { issuer: "G3", number: 46, thisUpdate: new Date("2027-01-04T21:00:00Z"), serials: [11, 12] });
    scope = JANUARY;
    await vote(newCard(), "blue-magpie");
    await vote(newCard(), "blue-magpie");
    await vote(newCard(), "leopard-cat");
    await vote(newCard(), "black-bear");
    // Before the work of the 5th, the list is still the 1st's.
    assert.deepEqual((await faceList()).vote, { month: "2027-01", counted_on: "2027-01-01" });
    await dailyWorkAt("2027-01-05", "12:00:01");

    const list = await faceList();
    assert.deepEqual(list.vote, { month: "2027-01", counted_on: "2027-01-05" });
    assert.deepEqual(await votes(), { ...none, "blue-magpie": 2, "leopard-cat": 1, "black-bear": 1 });
    assert.deepEqual(
      list.categories.map((c) => [c.code, c.name, c.faces]),
      [
        // 2; then 1 and 1, black-bear had 2 in December and leopard-cat 1; then 0 and 0 in both months, glass-white was listed after glass-night.
        ["popular", POPULAR_NAME, ["blue-magpie", "black-bear", "leopard-cat", "glass-white", "glass-night"]],
        ["glass", "海棠花玻璃", ["glass-night", "glass-white"]],
        ["animals", "台灣的動物", ["blue-magpie", "leopard-cat", "black-bear"]],
      ],
    );
    assert.deepEqual(list.row, ["glass-white", "blue-magpie"]);
  });

  test("a face unlisted is in neither the faces nor 熱門, and its ballots are kept; listed again, it has its count", async () => {
    await vote(newCard(), "glass-night");
    await vote(newCard(), "glass-night");
    await dailyWorkAt("2026-12-11", "00:00:00");
    assert.equal((await popular())[0], "glass-night");

    assert.equal(await worker.faces.unlist("glass-night"), "done");
    try {
      const list = await faceList();
      assert.ok(!list.faces.some((f) => f.code === "glass-night"));
      assert.ok(!list.categories.some((c) => c.faces.includes("glass-night")));
      assert.deepEqual(await popular(), ["glass-white", "black-bear", "leopard-cat", "blue-magpie"]);
      assert.deepEqual(
        (await worker.proofLog.ballots()).map((b) => b.face),
        ["glass-night", "glass-night"],
      );
    } finally {
      assert.equal(await worker.faces.relist("glass-night"), "done");
    }
    assert.equal((await votes())["glass-night"], 2);
  });
});
