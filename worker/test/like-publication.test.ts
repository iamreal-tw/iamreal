// The daily publication of the like logs (#799; #747, 定了的, 6 to 8, 11 and
// 12; spec/like.md, "The published like logs"), and what the list of faces
// gives of it (docs/api/card-proof.md, `GET /api/v1/faces`): the daily work
// of the proof log's object writes each face's like log and the like counts
// file to the data bucket, and the list gives the numbers of that file.
// Against the whole Worker in the local workerd (test/harness.ts), with the
// verifier that judges a proof by its first byte (test/records.ts). The
// object's alarm is held, so its daily work runs only when a test runs it.
// test/like-publication-verify.test.ts has Go count what is written here.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { likeScopeOf } from "iamreal-protocol/like-scope.ts";
import { codeBlocks, copySection } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { freshProofLog, likeBody, newCard, publishCrl, tw } from "./records.ts";

let worker: TestWorker;
let root: string;

/** The faces, listed one a minute apart in this order, so that each is listed later than the one before it. */
const FACES = ["blue-magpie", "leopard-cat", "black-bear"] as const;
type FaceCode = (typeof FACES)[number];

before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  const picture = await darkPicture();
  assert.equal(await worker.faces.setCategory("animals", "台灣的動物", 1, []), "done");
  for (const [i, code] of FACES.entries()) {
    await worker.setClock(new Date(Date.UTC(2026, 10, 30, 4, i)));
    const listing = await worker.faces.list({ code, name: code, credit: "以 AI 繪製", creditUrl: "", ink: "light", shade: true, licence: "repository", political: false }, ["animals"], picture);
    assert.equal(listing.listed, true, code);
  }
});
after(() => worker.close());

let crlNumber = 20;
let IP = "203.0.113.0";
let tests = 0;

/** Noon of `date` in Taiwan, with a G3 CRL of that date. */
async function noon(date: string): Promise<void> {
  await worker.setClock(tw(date, "12:00:00"));
  root = await publishCrl(worker, { issuer: "G3", number: ++crlNumber, thisUpdate: new Date(tw(date, "05:00:00")), serials: [11, 12] });
}

beforeEach(async () => {
  IP = `203.0.113.${++tests}`;
  await freshProofLog(worker);
  await noon("2026-12-10");
  await worker.proofLog.holdAlarm(true);
});

/** A like of `card` for `face`, with a new challenge; it is kept. */
async function like(card: string, face: FaceCode): Promise<void> {
  const res = await worker.fetch("/api/v1/likes", { method: "POST", body: JSON.stringify(await likeBody(worker, card, likeScopeOf("test", face), root)), headers: { "CF-Connecting-IP": IP } });
  assert.equal(res.status, 201, await res.text());
}

/** The date changes in Taiwan, and the object's alarm rings ten seconds into it. */
async function midnight(date: string): Promise<void> {
  await worker.setClock(tw(date, "00:00:10"));
  await worker.proofLog.runAlarm();
}

/** The files under `likes/` of the data bucket, by their name there. */
async function published(): Promise<Map<string, string>> {
  return new Map((await worker.files("likes/")).map((f) => [f.key.slice("likes/".length), new TextDecoder().decode(f.bytes)]));
}
/** The response of `GET /api/v1/faces`, as far as the numbers go. */
interface FaceList {
  faces: { code: string; likes: { cards: number; recent: number } }[];
  categories: { code: string; name: string; faces: string[] }[];
  row: string[];
  likes: { date: string | null; days: number };
}
async function faceList(): Promise<FaceList> {
  const res = await worker.fetch("/api/v1/faces", { headers: { "CF-Connecting-IP": IP } });
  assert.equal(res.status, 200);
  return (await res.json()) as FaceList;
}
/** The two numbers of each face the list gives, `[cards, recent]`, by code; and the date they are of. */
async function numbers(): Promise<{ date: string | null } & Record<string, unknown>> {
  const list = await faceList();
  return { date: list.likes.date, ...Object.fromEntries(list.faces.map((f) => [f.code, [f.likes.cards, f.likes.recent]])) };
}
/** The faces of the first two categories, which are the server's. */
async function orders(): Promise<{ popular: string[]; mostLiked: string[] }> {
  const [popular, mostLiked] = (await faceList()).categories;
  assert.deepEqual([popular!.code, popular!.name, mostLiked!.code, mostLiked!.name], ["popular", copyName("熱門"), "most-liked", copyName("最多人覺得水（好看）")]);
  return { popular: popular!.faces, mostLiked: mostLiked!.faces };
}
/** The name of a category the server makes, as design/copy/ writes it. */
const copyName = (category: string): string => codeBlocks(copySection("faces.md", `分類「${category}」`))[0]![0]!;

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

describe("the like logs are published once a day", () => {
  test("each face with a like has its like log, in the order of the scoped IDs and not in the order they came; the like counts file has the numbers and the SHA-256 of each file", async () => {
    // Three cards whose scoped IDs are in the order a, b, c; their likes come in another.
    const [a, b, c] = [newCard(), newCard(), newCard()].sort() as [string, string, string];
    for (const card of [c, a, b]) await like(card, "blue-magpie");
    await like(b, "leopard-cat");
    await midnight("2026-12-11");

    const files = await published();
    assert.deepEqual([...files.keys()].sort(), ["blue-magpie/0000000000000000.jsonl", "leopard-cat/0000000000000000.jsonl", "likes.json"], "no directory for a face without a like");
    const blue = files.get("blue-magpie/0000000000000000.jsonl")!;
    const leopard = files.get("leopard-cat/0000000000000000.jsonl")!;
    const ids = (text: string): string[] => text.split("\n").slice(0, -1).map((l) => (JSON.parse(l) as { scoped_id: string }).scoped_id);
    assert.deepEqual([ids(blue), ids(leopard)], [[a, b, c], [b]]);
    assert.equal(
      files.get("likes.json"),
      `{"date":"2026-12-11","days":30,"faces":[{"scope_string":"iamreal-test:like-blue-magpie:0","likes":3,"cards":3,"recent":3,"files":[{"name":"0000000000000000.jsonl","sha256":"${sha256(blue)}"}]},{"scope_string":"iamreal-test:like-leopard-cat:0","likes":1,"cards":1,"recent":1,"files":[{"name":"0000000000000000.jsonl","sha256":"${sha256(leopard)}"}]}]}\n`,
    );
    for (const f of await worker.files("likes/")) assert.deepEqual([f.cacheControl, f.contentType], ["public, max-age=60", f.key.endsWith(".json") ? "application/json" : "application/x-ndjson"], f.key);
  });
});

describe("the list of faces gives the numbers that were published", () => {
  test("before the daily work runs, the numbers of the day before; after, the new ones, and the date they are of", async () => {
    await like(newCard(), "blue-magpie");
    await like(newCard(), "blue-magpie");
    await like(newCard(), "leopard-cat");
    const none = { "blue-magpie": [0, 0], "leopard-cat": [0, 0], "black-bear": [0, 0] };
    assert.deepEqual(await numbers(), { date: null, ...none }, "never published yet");
    await worker.setClock(tw("2026-12-10", "23:59:59"));
    await worker.proofLog.runAlarm();
    assert.deepEqual(await numbers(), { date: null, ...none }, "a new object first publishes when the next date begins");

    await midnight("2026-12-11");
    const first = { date: "2026-12-11", "blue-magpie": [2, 2], "leopard-cat": [1, 1], "black-bear": [0, 0] };
    assert.deepEqual(await numbers(), first);
    assert.equal((await faceList()).likes.days, 30);

    await noon("2026-12-11");
    await like(newCard(), "black-bear");
    await worker.proofLog.runAlarm();
    assert.deepEqual(await numbers(), first, "a like kept since is not in the numbers until the next date");
    await midnight("2026-12-12");
    assert.deepEqual(await numbers(), { ...first, date: "2026-12-12", "black-bear": [1, 1] });
  });

  test("a card that likes a face again on a later date counts once in both numbers; its two lines are together, the earlier first", async () => {
    const [card, other] = [newCard(), newCard()];
    await like(card, "blue-magpie");
    await like(other, "blue-magpie");
    await noon("2026-12-11");
    await like(card, "blue-magpie");
    await midnight("2026-12-12");
    assert.deepEqual((await numbers())["blue-magpie"], [2, 2]);
    const lines = (await published()).get("blue-magpie/0000000000000000.jsonl")!.split("\n").slice(0, -1).map((l) => JSON.parse(l) as { scoped_id: string; challenge: string });
    assert.deepEqual(lines.filter((l) => l.scoped_id === card).map((l) => l.challenge.slice(0, 10)), ["2026-12-10", "2026-12-11"]);
    assert.deepEqual(lines.map((l) => l.scoped_id), [card, card, other].sort());
  });

  test("a card that liked 30 dates ago and not since is out of the recent number and stays in the other; one that liked again is in both", async () => {
    const [once, again] = [newCard(), newCard()];
    await like(once, "blue-magpie");
    await like(again, "blue-magpie");
    await noon("2026-12-20");
    await like(again, "blue-magpie");
    await midnight("2027-01-08");
    assert.deepEqual((await numbers())["blue-magpie"], [2, 2], "2026-12-10 is the first of the 30 dates that end with 2027-01-08");
    const before = await worker.files("likes/blue-magpie/");
    await midnight("2027-01-10");
    assert.deepEqual((await numbers())["blue-magpie"], [2, 1], "31 days after 2026-12-10");
    assert.deepEqual(await worker.files("likes/blue-magpie/"), before, "no new like: the like log is as it was, and only its number changed");
    assert.match((await published()).get("likes.json")!, /^\{"date":"2027-01-10","days":30,"faces":\[\{"scope_string":"iamreal-test:like-blue-magpie:0","likes":3,"cards":2,"recent":1,/);
  });
});

describe("the two categories the server makes", () => {
  test("they are the first two: 熱門 by the recent number, 最多人覺得水（好看） by the other, the most first; of faces with as many, the one listed last first; every listed face is in both", async () => {
    // Nobody liked any face: the one listed last is first.
    assert.deepEqual(await orders(), { popular: ["black-bear", "leopard-cat", "blue-magpie"], mostLiked: ["black-bear", "leopard-cat", "blue-magpie"] });
    for (let i = 0; i < 3; i++) await like(newCard(), "blue-magpie");
    await like(newCard(), "leopard-cat");
    await noon("2027-01-09");
    await like(newCard(), "leopard-cat");
    await like(newCard(), "black-bear");
    await midnight("2027-01-10");
    assert.deepEqual(await numbers(), { date: "2027-01-10", "blue-magpie": [3, 0], "leopard-cat": [2, 1], "black-bear": [1, 1] });
    assert.deepEqual(await orders(), { popular: ["black-bear", "leopard-cat", "blue-magpie"], mostLiked: ["blue-magpie", "leopard-cat", "black-bear"] });
    const list = await faceList();
    assert.deepEqual(list.categories.slice(2), [{ code: "animals", name: "台灣的動物", faces: [...FACES] }], "the maintainer's category keeps its own order");
  });

  test("a face that is unlisted is in neither and has no number, and its published like log stays; listed again, its numbers go on from the likes it had", async () => {
    await like(newCard(), "leopard-cat");
    await like(newCard(), "leopard-cat");
    await like(newCard(), "blue-magpie");
    await midnight("2026-12-11");
    await worker.setClock(tw("2026-12-11", "09:00:00"));
    assert.equal(await worker.faces.unlist("leopard-cat"), "done");
    try {
      assert.deepEqual(await orders(), { popular: ["blue-magpie", "black-bear"], mostLiked: ["blue-magpie", "black-bear"] });
      assert.deepEqual(await numbers(), { date: "2026-12-11", "blue-magpie": [1, 1], "black-bear": [0, 0] });
      const before = await worker.files("likes/leopard-cat/");
      assert.equal(before.length, 1);
      await midnight("2026-12-12");
      assert.deepEqual(await worker.files("likes/leopard-cat/"), before);
      assert.match((await published()).get("likes.json")!, /"scope_string":"iamreal-test:like-leopard-cat:0","likes":2,"cards":2,"recent":2,/);
    } finally {
      await worker.setClock(tw("2026-12-12", "09:00:00"));
      assert.equal(await worker.faces.relist("leopard-cat"), "done");
    }
    await noon("2026-12-12");
    await like(newCard(), "leopard-cat");
    await midnight("2026-12-13");
    assert.deepEqual((await numbers())["leopard-cat"], [3, 3]);
    // Listed again it is the one listed last: first of the faces with as many.
    await noon("2026-12-13");
    for (let i = 0; i < 2; i++) await like(newCard(), "blue-magpie");
    await midnight("2026-12-14");
    assert.deepEqual((await orders()).popular, ["leopard-cat", "blue-magpie", "black-bear"]);
  });
});

describe("what a publication is of", () => {
  test("run again on the same date, also with likes kept in between and by an object that started again, every file is byte for byte the same", async () => {
    await like(newCard(), "blue-magpie");
    await midnight("2026-12-11");
    const first = await worker.files("likes/");
    await worker.proofLog.runAlarm();
    assert.deepEqual(await worker.files("likes/"), first);
    await noon("2026-12-11");
    await like(newCard(), "blue-magpie");
    await worker.proofLog.restart();
    await worker.proofLog.runAlarm();
    assert.deepEqual(await worker.files("likes/"), first);
    await midnight("2026-12-12");
    assert.notDeepEqual(await worker.files("likes/"), first, "the next date it is");
  });

  test("no like at all: the like counts file lists none, and there is no directory", async () => {
    await midnight("2026-12-11");
    assert.deepEqual([...(await published())], [["likes.json", '{"date":"2026-12-11","days":30,"faces":[]}\n']]);
  });

  test("a like kept while a like log is being written is in none of its files nor its numbers, and waits for the next date", async () => {
    const [a, b, c] = [newCard(), newCard(), newCard()].sort() as [string, string, string];
    await like(b, "blue-magpie");
    await worker.setClock(tw("2026-12-11", "00:00:10"));
    await worker.proofLog.setBucketFault({ key: "likes/likes.json", how: "put waits" });
    const publishing = worker.proofLog.runAlarm();
    await worker.proofLog.untilWriteWaits();
    await like(a, "blue-magpie");
    await like(c, "blue-magpie");
    assert.ok(!(await published()).has("likes.json"), "the publication is still going on");
    await worker.proofLog.setBucketFault(null);
    await publishing;
    const files = await published();
    const blue = files.get("blue-magpie/0000000000000000.jsonl")!;
    assert.deepEqual([blue.split("\n").length - 1, blue.includes(b)], [1, true]);
    assert.ok(files.get("likes.json")!.includes(`"likes":1,"cards":1,"recent":1,"files":[{"name":"0000000000000000.jsonl","sha256":"${sha256(blue)}"}]`));
    assert.deepEqual((await numbers())["blue-magpie"], [1, 1]);
    await midnight("2026-12-12");
    assert.deepEqual((await numbers())["blue-magpie"], [3, 3]);
  });

  test("a write that fails: the numbers stay those of the day before, a line says so and nothing of the likes, and the next try publishes all of it; the proof log was published all the same", async () => {
    const card = newCard();
    await like(card, "blue-magpie");
    await midnight("2026-12-11");
    await noon("2026-12-11");
    await like(newCard(), "blue-magpie");
    await worker.proofLog.setBucketFault({ key: "likes/likes.json", how: "put fails" });
    const lines = worker.logLines().length;
    await midnight("2026-12-12");
    const said = worker.logLines().slice(lines).filter((l) => l.includes("likes_not_published"));
    assert.equal(said.length, 1);
    assert.ok(!said[0]!.includes(card) && !said[0]!.includes("blue-magpie"), said[0]);
    assert.deepEqual([(await numbers()).date, (await numbers())["blue-magpie"]], ["2026-12-11", [1, 1]]);
    assert.equal((await worker.files("proof-log/card-state/2026-12-12.jsonl")).length, 1, "the proof log is published whatever becomes of the like logs");

    await worker.proofLog.setBucketFault(null);
    await worker.proofLog.runAlarm();
    assert.equal((await numbers()).date, "2026-12-11", "not before the wait is over");
    await worker.setClock(tw("2026-12-12", "00:01:11"));
    await worker.proofLog.runAlarm();
    assert.deepEqual([(await numbers()).date, (await numbers())["blue-magpie"]], ["2026-12-12", [2, 2]]);
  });

  test("an object that does not keep the likes the bucket has writes nothing over them, and says so; once `likes/` is emptied it publishes its own", async () => {
    await like(newCard(), "blue-magpie");
    await like(newCard(), "blue-magpie");
    await midnight("2026-12-11");
    const old = await worker.files("likes/");
    // Another object, without a like, finds the files of the one before it; a like of its own does not make it their writer.
    await freshProofLog(worker);
    for (const f of old) await worker.putFile(f.key, new TextDecoder().decode(f.bytes), f.cacheControl!, f.contentType!);
    await noon("2026-12-11");
    await worker.proofLog.holdAlarm(true);
    // As many likes as the other object had, and one more: it is the file that is another's, not the number.
    for (let i = 0; i < 3; i++) await like(newCard(), "blue-magpie");
    const lines = worker.logLines().length;
    await midnight("2026-12-12");
    assert.deepEqual((await worker.files("likes/")).map((f) => [f.key, sha256(new TextDecoder().decode(f.bytes))]), old.map((f) => [f.key, sha256(new TextDecoder().decode(f.bytes))]));
    assert.equal(worker.logLines().slice(lines).filter((l) => l.includes("like_logs_differ")).length, 1);
    assert.equal((await numbers()).date, null);

    for (const f of old) await worker.deleteFile(f.key);
    await worker.setClock(tw("2026-12-12", "00:01:11"));
    await worker.proofLog.runAlarm();
    assert.deepEqual([(await numbers()).date, (await numbers())["blue-magpie"]], ["2026-12-12", [3, 3]]);
  });

  test("a publication tried again on the same date, also by an object that started again, is of the moment of the first try: the files do not say which of two likes of different tries came first", async () => {
    const [early, between, later] = [newCard(), newCard(), newCard()];
    await like(early, "blue-magpie");
    await worker.proofLog.setBucketFault({ key: "likes/likes.json", how: "put fails" });
    await midnight("2026-12-11");
    const first = await published();
    assert.deepEqual([...first.keys()], ["blue-magpie/0000000000000000.jsonl"]);

    await worker.setClock(tw("2026-12-11", "00:00:40"));
    await like(between, "blue-magpie");
    await like(between, "leopard-cat");
    await worker.setClock(tw("2026-12-11", "00:01:11"));
    await worker.proofLog.runAlarm();
    assert.deepEqual(await published(), first, "the second try failed too, and wrote the same file");

    await like(later, "blue-magpie");
    await worker.proofLog.restart();
    await worker.proofLog.holdAlarm(true);
    await worker.setClock(tw("2026-12-11", "00:03:12"));
    await worker.proofLog.runAlarm();
    const { "likes.json": counts, ...logs } = Object.fromEntries(await published());
    assert.deepEqual([logs, counts!.startsWith('{"date":"2026-12-11",')], [Object.fromEntries(first), true]);
    assert.deepEqual(await numbers(), { date: "2026-12-11", "blue-magpie": [1, 1], "leopard-cat": [0, 0], "black-bear": [0, 0] });

    await midnight("2026-12-12");
    assert.deepEqual(await numbers(), { date: "2026-12-12", "blue-magpie": [3, 3], "leopard-cat": [1, 1], "black-bear": [0, 0] });
  });

  test("the bucket took `likes.json` and its answer was lost: the next try writes the same bytes, whatever was liked in between; on the next date it is still the object's own", async () => {
    await like(newCard(), "blue-magpie");
    await worker.proofLog.setBucketFault({ key: "likes/likes.json", how: "put loses its answer" });
    await midnight("2026-12-11");
    const first = await published();
    assert.equal(first.size, 2);
    assert.equal((await numbers()).date, null);
    await like(newCard(), "blue-magpie");
    await worker.setClock(tw("2026-12-11", "00:01:11"));
    await worker.proofLog.runAlarm();
    assert.deepEqual(await published(), first);
    assert.equal((await numbers()).date, null, "its answer was lost again");

    await worker.proofLog.setBucketFault(null);
    await midnight("2026-12-12");
    assert.deepEqual([(await numbers()).date, (await numbers())["blue-magpie"]], ["2026-12-12", [2, 2]]);
  });

  test("a date whose publication never ended well: the next date takes a moment of its own, with what came meanwhile", async () => {
    await like(newCard(), "blue-magpie");
    await worker.proofLog.setBucketFault({ key: "likes/likes.json", how: "put fails" });
    await midnight("2026-12-11");
    await noon("2026-12-11");
    await like(newCard(), "blue-magpie");
    await worker.proofLog.setBucketFault(null);
    await midnight("2026-12-12");
    assert.deepEqual([(await numbers()).date, (await numbers())["blue-magpie"]], ["2026-12-12", [2, 2]]);
  });

  test("`likes/` emptied behind the object's back: the next publication writes every like log again, also one without a new like", async () => {
    await like(newCard(), "blue-magpie");
    await like(newCard(), "leopard-cat");
    await midnight("2026-12-11");
    const before = (await published()).get("blue-magpie/0000000000000000.jsonl");
    for (const f of await worker.files("likes/")) await worker.deleteFile(f.key);
    await midnight("2026-12-12");
    assert.deepEqual([...(await published()).keys()].sort(), ["blue-magpie/0000000000000000.jsonl", "leopard-cat/0000000000000000.jsonl", "likes.json"]);
    assert.equal((await published()).get("blue-magpie/0000000000000000.jsonl"), before);
  });

  test("while the proof log is paused for its rules' version, the like logs are published", async () => {
    await like(newCard(), "blue-magpie");
    await worker.proofLog.setStoredRulesVersion("another");
    await worker.proofLog.restart();
    await midnight("2026-12-11");
    assert.deepEqual((await numbers())["blue-magpie"], [1, 1]);
    assert.deepEqual(await worker.files("proof-log/fingerprints.jsonl"), []);
  });
});
