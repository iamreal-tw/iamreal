// `POST /api/v1/likes` (docs/api/likes.md; ADR-0042; spec/like.md): one
// card's like of one card face, from the request to what the back end keeps
// of it. Against the whole Worker in the local workerd (test/harness.ts),
// with the verifier that judges a proof by its first byte (test/records.ts);
// test/likes-real.test.ts has real proofs, and with them what only a real
// card shows: that one card's scoped IDs in two like scopes differ.
//
// What the back end keeps of a like is pinned exactly, in the table of likes
// and in the connection log: a column or a key more is a failure.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { readLikeLine } from "iamreal-protocol/like.ts";
import { likeScopeOf } from "iamreal-protocol/like-scope.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { BAD_PROOF, GOOD_PROOF, TEST_SCOPE, UNVERIFIABLE_PROOF, cardState, checkProofLog, circuitOf, freshProofLog, newCard, publishCrl, sub, submit, tw } from "./records.ts";

const BLUE = likeScopeOf("test", "blue-magpie");
const LEOPARD = likeScopeOf("test", "leopard-cat");
const GONE = likeScopeOf("test", "gone");
const PRODUCTION_BLUE = likeScopeOf("production", "blue-magpie");

let worker: TestWorker;
let root: string;

before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  const picture = await darkPicture();
  assert.equal(await worker.faces.setCategory("animals", "台灣的動物", 1, []), "done");
  for (const [code, name] of [["blue-magpie", "台灣藍鵲"], ["leopard-cat", "石虎"], ["gone", "拿掉的卡面"]] as const) {
    const listing = await worker.faces.list({ code, name, credit: "以 AI 繪製", creditUrl: "", ink: "light", shade: true, licence: "repository", political: false }, ["animals"], picture);
    assert.equal(listing.listed, true, code);
  }
  assert.equal(await worker.faces.unlist("gone"), "done");
});
after(() => worker.close());

/** Where the test says its requests come from: an address of its own for each test, so that none is over a per-IP limit for what another sent. */
let IP = "203.0.113.0";
let tests = 0;

/** A proof log without a record and no like, at noon of 2026-12-10 in Taiwan, with a G3 CRL of that date. */
async function december(settings: Parameters<typeof freshProofLog>[1] = {}): Promise<void> {
  IP = `203.0.113.${++tests}`;
  await worker.failConnectionLog(false);
  await freshProofLog(worker, settings);
  await worker.setClock(tw("2026-12-10", "12:00:00"));
  root = await publishCrl(worker, { issuer: "G3", number: 20, thisUpdate: new Date("2026-12-09T21:00:00Z"), serials: [11, 12] });
  await worker.emptyConnectionLog();
}
beforeEach(() => december());

/** The body of `POST /api/v1/likes` (docs/api/likes.md). */
interface LikeBody {
  readonly scope_string: string;
  readonly scoped_id: string;
  readonly challenge: string;
  readonly issuer: string;
  readonly smt_root: string;
  readonly circuit: string;
  readonly proof: string;
}

interface Sent {
  readonly status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly body: any;
  readonly requestId: string;
}

async function sendText(text: string): Promise<Sent> {
  const res = await worker.fetch("/api/v1/likes", { method: "POST", body: text, headers: { "CF-Connecting-IP": IP } });
  return { status: res.status, body: JSON.parse(await res.text()), requestId: res.headers.get("X-Request-Id")! };
}
const send = (l: LikeBody, more: Record<string, unknown> = {}): Promise<Sent> => sendText(JSON.stringify({ ...l, ...more }));

/** A like of the face of `scope` under the scoped ID `card`, with a new challenge. */
async function like(card: string, scope: string, more: Partial<LikeBody> = {}): Promise<LikeBody> {
  return { scope_string: scope, scoped_id: card, challenge: await worker.issueChallenge(), issuer: "G3", smt_root: root, circuit: circuitOf("G3"), proof: GOOD_PROOF, ...more };
}

/** A like that is kept is answered `201` and an empty object, the first of its card and any later one alike. */
async function wantKept(l: LikeBody): Promise<Sent> {
  const sent = await send(l);
  assert.deepEqual([sent.status, sent.body], [201, {}]);
  return sent;
}
async function wantRefused(l: LikeBody, status: number, code: string, what?: string): Promise<void> {
  const sent = await send(l);
  assert.deepEqual([sent.status, sent.body], [status, { error: code }], what);
}

type Entries = Awaited<ReturnType<TestWorker["connectionLog"]>>;
/** The connection log once it holds `n` objects, and still no more a while later: the answer does not wait for the write. */
async function entries(n: number): Promise<Entries> {
  for (const until = Date.now() + 5_000; Date.now() < until && (await worker.connectionLog()).length < n; ) await new Promise((resolve) => setTimeout(resolve, 50));
  await new Promise((resolve) => setTimeout(resolve, 300));
  const found = await worker.connectionLog();
  assert.equal(found.length, n, `the connection log holds ${found.length} objects: ${found.map((f) => f.key).join(", ")}`);
  return found;
}

/** Everything of the proof log anyone can read: the public files byte for byte, what the object stores of its records, and the state of a card. */
async function proofLogNow(card: string): Promise<unknown> {
  const files = (await worker.files()).filter((f) => !f.key.startsWith("faces/")).map((f) => [f.key, Buffer.from(f.bytes).toString("base64"), f.cacheControl, f.contentType]);
  return { files, stored: await worker.proofLog.stored(), fingerprint: await (await worker.fetch("/api/v1/fingerprint")).json(), card: await cardState(worker, card) };
}

describe("a like is kept", () => {
  test("a card without a record likes a face: 201, and the back end keeps its line as spec/like.md writes it", async () => {
    const card = newCard();
    assert.equal((await cardState(worker, card)).last_card_proof, null);
    const l = await like(card, BLUE);
    await wantKept(l);

    const rows = await worker.proofLog.likes();
    assert.equal(rows.length, 1);
    const kept = readLikeLine(BLUE, rows[0]!.line as string);
    assert.deepEqual(kept, { scopeString: BLUE, scopedId: card, challenge: l.challenge, issuer: "G3", smtRoot: root, circuit: l.circuit, proof: GOOD_PROOF });
  });

  test("the same card likes the same face again the next date: the same answer as the first, which says nothing of the likes before; each like is kept, in the order they came", async () => {
    const [card, other] = [newCard(), newCard()];
    const first = await wantKept(await like(card, BLUE));
    await wantKept(await like(other, BLUE));
    await worker.setClock(tw("2026-12-11", "12:00:00"));
    const again = await wantKept(await like(card, BLUE));
    assert.deepEqual(again.body, first.body);

    const rows = await worker.proofLog.likes();
    assert.deepEqual(rows.filter((r) => r.scoped_id === card).map((r) => [r.n, r.date]), [[1, "2026-12-10"], [2, "2026-12-11"]]);
    assert.deepEqual(rows.filter((r) => r.scoped_id === other).map((r) => [r.n, r.date]), [[1, "2026-12-10"]]);
  });

  test("the likes of each face are kept under its own like scope string, and counted apart: a like of one face is the first of its scoped ID there, whatever was kept for another face", async () => {
    // One scoped ID in two like scopes, which no real card has (test/likes-real.test.ts): even so each face counts by itself.
    const card = newCard();
    await wantKept(await like(card, BLUE));
    await wantKept(await like(card, LEOPARD));
    assert.deepEqual((await worker.proofLog.likes()).map((r) => [r.scope_string, r.scoped_id, r.n]), [[BLUE, card, 1], [LEOPARD, card, 1]]);
  });

  test("what a row of the table holds: the key, the date read from the line, the line; no column for the face, no time, no number that orders the likes of different cards or faces, nothing of the request", async () => {
    const sent = await wantKept(await like(newCard(), BLUE));
    const [row] = await worker.proofLog.likes();
    assert.deepEqual(Object.keys(row!).sort(), ["date", "line", "n", "scope_string", "scoped_id"]);
    assert.deepEqual([row!.scope_string, row!.n, row!.date], [BLUE, 1, "2026-12-10"]);
    assert.ok(!JSON.stringify(row).includes(sent.requestId) && !JSON.stringify(row).includes(IP));
  });
});

describe("a like is refused, each with its own code, and nothing is kept", () => {
  const nothingKept = async (): Promise<void> => assert.deepEqual(await worker.proofLog.likes(), []);

  test("`scope`: the proof log's scope, the production site's like scope on a test site, a like scope spelled another way, a face ID outside its format, the vote scope of the monthly vote", async () => {
    for (const scope of [TEST_SCOPE, PRODUCTION_BLUE, "iamreal-test:like-gone:0", "iamreal-test:like-gone:0______", "iamreal-test:like-gone:0________", "iamreal-test:like-gone:1_______", "iamreal-test:likes-gone:0______", "iamreal-test:like-Gone:0_______", "iamreal-test:like-gone-:0______", "iamreal-test:like-:0___________", "iamreal-test:faces-2026-12:0___"]) {
      await wantRefused(await like(newCard(), scope), 400, "scope", scope);
    }
    await nothingKept();
  });

  test("the production site takes `iamreal`'s like scopes and not `iamreal-test`'s", async () => {
    await december({ kind: "production" });
    await wantRefused(await like(newCard(), BLUE), 400, "scope");
    const card = newCard();
    await wantKept(await like(card, PRODUCTION_BLUE));
    assert.deepEqual((await worker.proofLog.likes()).map((r) => [r.scope_string, r.scoped_id]), [[PRODUCTION_BLUE, card]]);
  });

  test("`face_unlisted`: a face that was never listed, and one that was unlisted; listed again, it is taken", async () => {
    await wantRefused(await like(newCard(), likeScopeOf("test", "never")), 400, "face_unlisted");
    const l = await like(newCard(), GONE);
    await wantRefused(l, 400, "face_unlisted");
    await nothingKept();
    // Refused before the challenge was counted: the same like is kept once the face is listed.
    assert.equal(await worker.faces.relist("gone"), "done");
    try {
      await wantKept(l);
    } finally {
      assert.equal(await worker.faces.unlist("gone"), "done");
    }
  });

  test("`malformed`: not a like's body; a key more, a key for the face or a card proof device ID among them; a field outside its format", async () => {
    const l = await like(newCard(), BLUE);
    for (const text of ["", "{", "[]", JSON.stringify({ ...l, challenge: undefined }), JSON.stringify({ ...l, accounts: [] })]) assert.deepEqual((await sendText(text)).body, { error: "malformed" }, text.slice(0, 40));
    assert.deepEqual((await send(l, { face: "blue-magpie" })).body, { error: "malformed" });
    assert.deepEqual((await send(l, { device_id: "0123456789abcdef0123456789abcdef" })).body, { error: "malformed" });
    for (const [key, value] of [["scoped_id", "x"], ["issuer", "G1"], ["smt_root", "00"], ["circuit", "zz"], ["proof", "AAAA"], ["challenge", "2026-12-10"]] as const) await wantRefused({ ...l, [key]: value }, 400, "malformed", key);
    await nothingKept();
    // None of them counted: the like itself is still taken.
    await wantKept(l);
  });

  test("the challenge: one the back end did not issue, one that expired, one a like was kept for (also for another face), one a record was written for, the sixth submission", async () => {
    const l = await like(newCard(), BLUE);
    await wantRefused({ ...l, challenge: "2026-12-10.00000000000000000000000000" }, 400, "challenge_unknown");
    const expired = await like(newCard(), BLUE);
    await worker.setClock(tw("2026-12-10", "12:10:00"));
    await wantRefused(expired, 400, "challenge_unknown", "ten minutes later");

    const kept = await like(newCard(), BLUE);
    await wantKept(kept);
    await wantRefused({ ...kept, scoped_id: newCard() }, 400, "challenge_used", "a like's challenge, for another like");
    // One challenge in the like logs of two faces would say the two lines are one card's.
    await wantRefused({ ...kept, scope_string: LEOPARD, scoped_id: newCard() }, 400, "challenge_used", "a like's challenge, for a like of another face");
    const record = { ...(await sub(worker, newCard(), root, "threads:alice")) };
    assert.equal((await submit(worker, record)).status, 201);
    await wantRefused(await like(newCard(), BLUE, { challenge: record.challenge }), 400, "challenge_used", "a record's challenge, for a like");
    // And the other way: a like's challenge writes no record.
    assert.deepEqual(await submit(worker, { ...record, scoped_id: newCard(), challenge: kept.challenge }), { status: 400, body: { error: "challenge_used" } });

    const bad = await like(newCard(), BLUE, { proof: BAD_PROOF });
    for (let i = 0; i < 5; i++) await wantRefused(bad, 400, "proof", `submission ${i + 1}`);
    await wantRefused({ ...bad, proof: GOOD_PROOF }, 400, "challenge_attempts");
    assert.equal((await worker.proofLog.likes()).length, 1);
  });

  test("a challenge is a record's or a like's, never both: one that was submitted as a record, and refused, takes no like, so no like's line holds a challenge that is in the connection log; and the reverse", async () => {
    await worker.emptyConnectionLog();
    // A card proof that counted and was refused: its body, the challenge among it, is in the connection log with the IP address.
    const refused = { ...(await sub(worker, newCard(), root, "threads:alice")), proof: BAD_PROOF };
    const res = await worker.fetch("/api/v1/records", { method: "POST", body: JSON.stringify({ ...refused, device_id: "0123456789abcdef0123456789abcdef" }), headers: { "CF-Connecting-IP": IP } });
    assert.deepEqual([res.status, await res.json()], [400, { error: "proof" }]);
    const [logged] = await entries(1);
    assert.ok(logged!.text.includes(refused.challenge) && logged!.text.includes(IP));
    // The device then sends a like with that challenge, which has four submissions and nine minutes left.
    await wantRefused(await like(newCard(), BLUE, { challenge: refused.challenge }), 400, "challenge_used");
    await nothingKept();
    await entries(1);
    // It is still a record's: the submission with a proof that verifies is written.
    assert.equal((await submit(worker, { ...refused, proof: GOOD_PROOF })).status, 201);

    // The reverse: a challenge submitted as a like, and refused, writes no record, and that submission leaves no entry with its body.
    const l = await like(newCard(), BLUE, { proof: BAD_PROOF });
    await wantRefused(l, 400, "proof");
    assert.deepEqual(await submit(worker, { ...(await sub(worker, newCard(), root, "threads:bob")), challenge: l.challenge }), { status: 400, body: { error: "challenge_used" } });
    const found = await entries(3);
    assert.ok(!found.some((f) => f.text.includes(l.challenge)), "no entry holds the like's challenge");
    await wantKept({ ...l, proof: GOOD_PROOF });
  });

  test("`proof`: a proof the verifier does not accept; `500` when the verifier cannot run, and the like can be sent again", async () => {
    const l = await like(newCard(), BLUE);
    await wantRefused({ ...l, proof: BAD_PROOF }, 400, "proof");
    await wantRefused({ ...l, proof: UNVERIFIABLE_PROOF }, 500, "internal");
    await nothingKept();
    await wantKept(l);
  });

  test("`proof`: a circuit that is not the issuer's, or none that is accepted", async () => {
    await wantRefused(await like(newCard(), BLUE, { circuit: circuitOf("G2") }), 400, "proof");
    await wantRefused(await like(newCard(), BLUE, { circuit: "0".repeat(64) }), 400, "proof");
    await nothingKept();
  });

  test("`root`: a root that is not the newest CRL's; `crl_stale`: the newest CRL is more than 3 days old", async () => {
    await wantRefused(await like(newCard(), BLUE, { smt_root: "0".repeat(63) + "1" }), 400, "root");
    await wantRefused(await like(newCard(), BLUE, { issuer: "G2", circuit: circuitOf("G2") }), 503, "crl_stale", "no CRL of G2 at all");
    await worker.setClock(tw("2026-12-14", "12:00:00"));
    await wantRefused(await like(newCard(), BLUE), 503, "crl_stale", "4 days after the CRL date");
    await nothingKept();
  });

  test("`paused`: while the maintainer has stopped taking card proofs", async () => {
    const l = await like(newCard(), BLUE);
    await worker.setSettings({ CARD_PROOFS_PAUSED: "true" });
    try {
      await wantRefused(l, 503, "paused");
    } finally {
      await worker.setSettings({ CARD_PROOFS_PAUSED: "false" });
    }
    await nothingKept();
  });

  test("the ballots of the monthly vote are not taken any more: `POST /api/v1/ballots` is no endpoint", async () => {
    const res = await worker.fetch("/api/v1/ballots", { method: "POST", body: "{}", headers: { "CF-Connecting-IP": IP } });
    assert.deepEqual([res.status, await res.json()], [404, { error: "not_found" }]);
  });

  test("an object that took ballots drops their three tables when it next starts, with the ballots a test site kept; its likes and everything else stay", async () => {
    const kept = await like(newCard(), BLUE);
    await wantKept(kept);
    const tables = await worker.proofLog.tables();
    assert.ok(tables.includes("likes") && !tables.some((t) => t.startsWith("ballot")), tables.join(", "));
    await worker.proofLog.makeBallotTables();
    assert.deepEqual((await worker.proofLog.tables()).filter((t) => t.startsWith("ballot")), ["ballot_counts", "ballots", "ballots_counted"]);
    await worker.proofLog.restart();
    assert.deepEqual(await worker.proofLog.tables(), tables);
    assert.deepEqual((await worker.proofLog.likes()).map((r) => r.scoped_id), [kept.scoped_id]);
    await wantKept(await like(newCard(), BLUE));
  });
});

describe("the limit of a day (ADR-0042: the back end's policy)", () => {
  const likeUntilRefused = async (card: string, scope = BLUE): Promise<number> => {
    for (let n = 0; n <= 100; n++) {
      const sent = await send(await like(card, scope));
      if (sent.status !== 201) {
        assert.deepEqual([sent.status, sent.body], [400, { error: "daily_limit" }], `like ${n + 1}`);
        return n;
      }
    }
    assert.fail("no like was refused");
  };

  test("set to 1, the production site's number: a card's second like of a face on one date is `daily_limit`; another face, another card and the next date's challenge are taken", async () => {
    await december({ likeDailyLimit: "1" });
    const card = newCard();
    assert.equal(await likeUntilRefused(card), 1);
    await wantKept(await like(card, LEOPARD));
    await wantKept(await like(newCard(), BLUE));
    await worker.setClock(tw("2026-12-11", "12:00:00"));
    await wantKept(await like(card, BLUE));
    assert.deepEqual((await worker.proofLog.likes()).filter((r) => r.scoped_id === card).map((r) => [r.scope_string, r.n, r.date]), [[BLUE, 1, "2026-12-10"], [BLUE, 2, "2026-12-11"], [LEOPARD, 1, "2026-12-10"]]);
  });

  test("the date is the challenge's: a challenge issued before midnight and sent after it is still of the day before, and the day's limit holds for it", async () => {
    await december({ likeDailyLimit: "1" });
    const card = newCard();
    await worker.setClock(tw("2026-12-10", "23:58:00"));
    await wantKept(await like(card, BLUE));
    const late = await like(card, BLUE);
    await worker.setClock(tw("2026-12-11", "00:01:00"));
    await wantRefused(late, 400, "daily_limit");
    await wantKept(await like(card, BLUE));
  });

  test("the test site's setting, 20 in wrangler.jsonc", async () => {
    assert.equal(await likeUntilRefused(newCard()), 20);
  });

  test("the production site: 1, whatever TEST_LIKE_DAILY_LIMIT says", async () => {
    await december({ kind: "production", likeDailyLimit: "twenty" });
    assert.equal(await likeUntilRefused(newCard(), PRODUCTION_BLUE), 1);
  });

  test("a card's records of the date do not count towards its likes, nor its likes towards its records", async () => {
    await december({ likeDailyLimit: "1", dailyLimit: "1" });
    // The same scoped ID in both, which no card has: the two limits are counted apart all the same.
    const card = newCard();
    assert.equal((await submit(worker, await sub(worker, card, root, "threads:alice"))).status, 201);
    await wantKept(await like(card, BLUE));
    await wantRefused(await like(card, BLUE), 400, "daily_limit");
    assert.deepEqual((await submit(worker, await sub(worker, card, root, "threads:alice"))).body, { error: "daily_limit" });
  });
});

describe("the proof log knows nothing of a like", () => {
  test("before and after likes are kept and refused: the public files, the stored records, the fingerprint and the card's state are byte for byte the same", async () => {
    const card = newCard();
    assert.equal((await submit(worker, await sub(worker, card, root, "threads:alice"))).status, 201);
    // Published once, so that there are the files of the proof log, the fingerprint file and a card state file to compare.
    await worker.setClock(tw("2026-12-11", "00:00:05"));
    await worker.proofLog.runAlarm();
    await worker.setClock(tw("2026-12-11", "12:00:00"));
    const before = await proofLogNow(card);
    const keys = (await worker.files()).map((f) => f.key);
    for (const key of ["proof-log/fingerprints.jsonl", "proof-log/card-state/2026-12-11.jsonl", "proof-log/0000000000000000.jsonl"]) assert.ok(keys.includes(key), `${key} among ${keys.join(", ")}`);

    // The card of the record sends likes under its scoped ID of the proof log, which no real card does: even so.
    await wantKept(await like(card, BLUE));
    await wantKept(await like(card, LEOPARD));
    await wantRefused(await like(card, LEOPARD, { proof: BAD_PROOF }), 400, "proof");
    await wantKept(await like(newCard(), LEOPARD));
    assert.equal((await worker.proofLog.likes()).length, 3);

    assert.deepEqual(await proofLogNow(card), before);
    assert.equal((await checkProofLog(worker)).length, 1);
    // The next day's publication: its line of the fingerprint file has the count and the fingerprint of the day before.
    await worker.setClock(tw("2026-12-12", "00:00:05"));
    await worker.proofLog.runAlarm();
    const lines = new TextDecoder().decode((await worker.files("proof-log/fingerprints.jsonl"))[0]!.bytes).split("\n").slice(0, -1).map((l) => JSON.parse(l) as { date: string; count: number; fingerprint: string });
    assert.deepEqual(lines.map((l) => [l.date, l.count]), [["2026-12-11", 1], ["2026-12-12", 1]]);
    assert.equal(lines[1]!.fingerprint, lines[0]!.fingerprint);
    // No file of the public data holds a like: this build publishes no like log.
    for (const file of await worker.files()) assert.ok(!new TextDecoder().decode(file.bytes).includes(":like-"), file.key);
  });
});

describe("the connection log of a like (ADR-0022, ADR-0042)", () => {
  const KEPT_KEYS = ["request_id", "time", "result", "ip", "country", "asn"];
  const REFUSED_KEYS = ["request_id", "time", "result", "error", "ip", "country", "asn"];

  test("a like that is kept: the request ID, the time, 201, where it came from, and no other key; no scoped ID, face ID, scope string or challenge", async () => {
    const l = await like(newCard(), BLUE);
    const sent = await send(l);
    assert.equal(sent.status, 201);
    const [object] = await entries(1);
    assert.deepEqual(Object.keys(object!.entry), KEPT_KEYS);
    assert.deepEqual([object!.entry.request_id, object!.entry.time, object!.entry.result, object!.entry.ip], [sent.requestId, tw("2026-12-10", "12:00:00").toISOString(), 201, IP]);
    for (const part of [l.scoped_id, "blue-magpie", l.scope_string, "like-", l.challenge, l.smt_root, "device"]) assert.ok(!object!.text.includes(part), part);
    assert.equal(object!.key, `connection/2026-12-10/${object!.entry.time as string}-${sent.requestId}.json`);
  });

  test("a like that was counted and not kept: the same and the error code; no body", async () => {
    const card = newCard();
    await wantKept(await like(card, LEOPARD));
    await entries(1);
    await worker.emptyConnectionLog();
    const cases: [LikeBody, string][] = [
      [await like(card, BLUE, { proof: BAD_PROOF }), "proof"],
      [await like(card, BLUE, { smt_root: "0".repeat(63) + "1" }), "root"],
      [await like(card, BLUE, { proof: UNVERIFIABLE_PROOF }), "internal"],
    ];
    for (const [l] of cases) await send(l);
    const found = await entries(3);
    for (const [l, code] of cases) {
      const object = found.find((f) => f.entry.error === code)!;
      assert.ok(object !== undefined, code);
      assert.deepEqual(Object.keys(object.entry), REFUSED_KEYS, code);
      assert.deepEqual([object.entry.error, object.entry.ip], [code, IP]);
      for (const part of [l.scoped_id, "blue-magpie", "like-", l.challenge, l.smt_root, "device", "body"]) assert.ok(!object.text.includes(part), `${code}: ${part}`);
      assert.ok(object.text.length < 300, `${code}: ${object.text.length} bytes`);
    }
  });

  test("a second like of a face that is over the day's limit: its entry says `daily_limit`, and not of which face or which card", async () => {
    await december({ likeDailyLimit: "1" });
    const card = newCard();
    await wantKept(await like(card, BLUE));
    await entries(1);
    await worker.emptyConnectionLog();
    const l = await like(card, BLUE);
    await wantRefused(l, 400, "daily_limit");
    const [object] = await entries(1);
    assert.deepEqual(Object.keys(object!.entry), REFUSED_KEYS);
    for (const part of [l.scoped_id, "blue-magpie", "like-", l.challenge]) assert.ok(!object!.text.includes(part), part);
  });

  test("a card's likes of two faces, and a later like of the first: the entries have the same keys and no word in common but where they came from", async () => {
    const card = newCard();
    await wantKept(await like(card, BLUE));
    await worker.setClock(tw("2026-12-10", "12:01:00"));
    await wantKept(await like(card, LEOPARD));
    await worker.setClock(tw("2026-12-11", "12:02:00"));
    await wantKept(await like(card, BLUE));
    const found = await entries(3);
    for (const object of found) {
      assert.deepEqual(Object.keys(object.entry), KEPT_KEYS);
      assert.deepEqual({ ...object.entry, request_id: 0, time: 0 }, { ...found[0]!.entry, request_id: 0, time: 0 });
    }
  });

  test("a like the object did not count leaves no entry: malformed, another scope, an unlisted face, a challenge that is unknown or used", async () => {
    const kept = await like(newCard(), BLUE);
    await wantKept(kept);
    await entries(1);
    await worker.emptyConnectionLog();
    const l = await like(newCard(), BLUE);
    await sendText("{");
    await send(l, { device_id: "0123456789abcdef0123456789abcdef" });
    await send({ ...l, scope_string: TEST_SCOPE });
    await send({ ...l, scope_string: GONE });
    await send({ ...l, challenge: "2026-12-10.00000000000000000000000000" });
    await send({ ...l, challenge: kept.challenge });
    await entries(0);
  });

  test("the bucket takes no write: the like is kept and answered all the same", async () => {
    await worker.failConnectionLog(true);
    await wantKept(await like(newCard(), BLUE));
    await worker.failConnectionLog(false);
    await entries(0);
    assert.ok(worker.logLines().some((l) => l.includes("connection_log_not_written")));
  });

  test("the live log has no line for a like, kept or refused", async () => {
    const lines = worker.logLines().length;
    await wantKept(await like(newCard(), BLUE));
    await wantRefused(await like(newCard(), BLUE, { proof: BAD_PROOF }), 400, "proof");
    await wantRefused(await like(newCard(), GONE), 400, "face_unlisted");
    await entries(2);
    assert.deepEqual(worker.logLines().slice(lines).filter((l) => !l.includes("alarm")), []);
  });
});
