// `POST /api/v1/ballots` (docs/api/ballots.md; ADR-0042; spec/ballot.md): a
// ballot of the vote on card faces, from the request to what the back end
// keeps of it. Against the whole Worker in the local workerd
// (test/harness.ts), with the verifier that judges a proof by its first byte
// (test/records.ts); test/ballots-real.test.ts has real proofs.
//
// What the back end keeps of a ballot is pinned exactly, in the table of
// ballots and in the connection log: a column or a key more is a failure.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { readBallotLine } from "iamreal-protocol/ballot.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { BAD_PROOF, GOOD_PROOF, TEST_SCOPE, UNVERIFIABLE_PROOF, cardState, checkProofLog, circuitOf, freshProofLog, newCard, publishCrl, sub, submit, tw } from "./records.ts";

const DECEMBER = "iamreal-test:faces-2026-12:0___";
const JANUARY = "iamreal-test:faces-2027-01:0___";
const NOVEMBER = "iamreal-test:faces-2026-11:0___";
const PRODUCTION_DECEMBER = "iamreal:faces-2026-12:0________";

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

/** A proof log without a record and no ballot, at noon of 2026-12-10 in Taiwan, with a G3 CRL of that date. */
async function december(settings: Parameters<typeof freshProofLog>[1] = {}): Promise<void> {
  IP = `203.0.113.${++tests}`;
  await worker.failConnectionLog(false);
  await freshProofLog(worker, settings);
  await worker.setClock(tw("2026-12-10", "12:00:00"));
  root = await publishCrl(worker, { issuer: "G3", number: 20, thisUpdate: new Date("2026-12-09T21:00:00Z"), serials: [11, 12] });
  await worker.emptyConnectionLog();
}
beforeEach(() => december());

/** The body of `POST /api/v1/ballots` (docs/api/ballots.md). */
interface BallotBody {
  readonly scope_string: string;
  readonly scoped_id: string;
  readonly face: string;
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
  const res = await worker.fetch("/api/v1/ballots", { method: "POST", body: text, headers: { "CF-Connecting-IP": IP } });
  return { status: res.status, body: JSON.parse(await res.text()), requestId: res.headers.get("X-Request-Id")! };
}
const send = (b: BallotBody, more: Record<string, unknown> = {}): Promise<Sent> => sendText(JSON.stringify({ ...b, ...more }));

/** A ballot of `card` for `face` with a new challenge, in the vote scope of December 2026. */
async function ballot(card: string, face: string, more: Partial<BallotBody> = {}): Promise<BallotBody> {
  return { scope_string: DECEMBER, scoped_id: card, face, challenge: await worker.issueChallenge(), issuer: "G3", smt_root: root, circuit: circuitOf("G3"), proof: GOOD_PROOF, ...more };
}

async function wantKept(b: BallotBody, kind: "new" | "change"): Promise<Sent> {
  const sent = await send(b);
  assert.deepEqual([sent.status, sent.body], [201, { kind }]);
  return sent;
}
async function wantRefused(b: BallotBody, status: number, code: string, what?: string): Promise<void> {
  const sent = await send(b);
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

describe("a ballot is kept", () => {
  test("a card without a record casts a ballot: 201 `new`, and the back end keeps its line as spec/ballot.md writes it", async () => {
    const card = newCard();
    assert.equal((await cardState(worker, card)).last_card_proof, null);
    const b = await ballot(card, "blue-magpie");
    await wantKept(b, "new");

    const rows = await worker.proofLog.ballots();
    assert.equal(rows.length, 1);
    const kept = readBallotLine(DECEMBER, rows[0]!.line as string);
    assert.deepEqual(kept, { scopeString: DECEMBER, scopedId: card, face: "blue-magpie", challenge: b.challenge, issuer: "G3", smtRoot: root, circuit: b.circuit, proof: GOOD_PROOF });
  });

  test("the same card again is `change`, whatever face it names; each ballot is kept, in the order they came; another card's first is `new`", async () => {
    const [card, other] = [newCard(), newCard()];
    await wantKept(await ballot(card, "blue-magpie"), "new");
    await wantKept(await ballot(other, "leopard-cat"), "new");
    await wantKept(await ballot(card, "leopard-cat"), "change");
    await wantKept(await ballot(card, "leopard-cat"), "change");

    const rows = await worker.proofLog.ballots();
    assert.deepEqual(
      rows.filter((r) => r.scoped_id === card).map((r) => [r.n, r.face]),
      [[1, "blue-magpie"], [2, "leopard-cat"], [3, "leopard-cat"]],
    );
    assert.deepEqual(rows.filter((r) => r.scoped_id === other).map((r) => [r.n, r.face]), [[1, "leopard-cat"]]);
  });

  test("what a row of the table holds: the key, the face and the date read from the line, the line; no time, no number that orders the ballots of different cards, nothing of the request", async () => {
    const sent = await wantKept(await ballot(newCard(), "blue-magpie"), "new");
    const [row] = await worker.proofLog.ballots();
    assert.deepEqual(Object.keys(row!).sort(), ["date", "face", "line", "n", "scope_string", "scoped_id"]);
    assert.deepEqual([row!.scope_string, row!.n, row!.face, row!.date], [DECEMBER, 1, "blue-magpie", "2026-12-10"]);
    assert.ok(!JSON.stringify(row).includes(sent.requestId) && !JSON.stringify(row).includes(IP));
  });

  test("the next month: December's vote scope is refused from the first moment of January, and a card that voted in December casts a `new` ballot in January's", async () => {
    const card = newCard();
    await wantKept(await ballot(card, "blue-magpie"), "new");
    // The challenge was issued, and the card signed, in the last minutes of December; the ballot comes after midnight.
    await worker.setClock(tw("2026-12-31", "23:58:00"));
    root = await publishCrl(worker, { issuer: "G3", number: 41, thisUpdate: new Date("2026-12-30T21:00:00Z"), serials: [11, 12] });
    const late = await ballot(card, "leopard-cat");
    await worker.setClock(tw("2027-01-01", "00:00:00"));
    await wantRefused(late, 400, "scope_month", "December's vote scope in January");
    // The same challenge with January's vote scope: its date is not in January.
    await wantRefused({ ...late, scope_string: JANUARY }, 400, "challenge_month");
    assert.equal((await worker.proofLog.ballots()).length, 1);

    await wantKept(await ballot(card, "leopard-cat", { scope_string: JANUARY }), "new");
    await wantKept(await ballot(card, "blue-magpie", { scope_string: JANUARY }), "change");
  });
});

describe("a ballot is refused, each with its own code, and nothing is kept", () => {
  const nothingKept = async (): Promise<void> => assert.deepEqual(await worker.proofLog.ballots(), []);

  test("`scope`: the proof log's scope, the production site's vote scope on a test site, a vote scope spelled another way, a month before the first", async () => {
    for (const scope of [TEST_SCOPE, PRODUCTION_DECEMBER, "iamreal-test:faces-2026-12:0", "iamreal-test:faces-2026-12:1___", "iamreal-test:votes-2026-12:0___", NOVEMBER]) {
      await wantRefused(await ballot(newCard(), "blue-magpie", { scope_string: scope }), 400, "scope", scope);
    }
    await nothingKept();
  });

  test("the production site takes `iamreal`'s vote scope and not `iamreal-test`'s", async () => {
    await december({ kind: "production" });
    await wantRefused(await ballot(newCard(), "blue-magpie"), 400, "scope");
    const card = newCard();
    await wantKept(await ballot(card, "blue-magpie", { scope_string: PRODUCTION_DECEMBER }), "new");
    assert.deepEqual((await worker.proofLog.ballots()).map((r) => [r.scope_string, r.scoped_id]), [[PRODUCTION_DECEMBER, card]]);
  });

  test("`scope_month`: the vote scope of last month, and of next month", async () => {
    await worker.setClock(tw("2027-01-05", "12:00:00"));
    root = await publishCrl(worker, { issuer: "G3", number: 46, thisUpdate: new Date("2027-01-04T21:00:00Z"), serials: [11, 12] });
    await wantRefused(await ballot(newCard(), "blue-magpie"), 400, "scope_month", "last month's");
    await wantRefused(await ballot(newCard(), "blue-magpie", { scope_string: "iamreal-test:faces-2027-02:0___" }), 400, "scope_month", "next month's");
    await nothingKept();
  });

  test("`challenge_month`: the challenge's date is not in the month of the vote scope", async () => {
    const b = await ballot(newCard(), "blue-magpie");
    await wantRefused({ ...b, challenge: `2026-11-30${b.challenge.slice(10)}` }, 400, "challenge_month");
    await nothingKept();
  });

  test("`face_unlisted`: a face that was never listed, and one that was unlisted; listed again, it is taken", async () => {
    await wantRefused(await ballot(newCard(), "never-listed"), 400, "face_unlisted");
    const b = await ballot(newCard(), "gone");
    await wantRefused(b, 400, "face_unlisted");
    await nothingKept();
    // Refused before the challenge was counted: the same ballot is kept once the face is listed.
    assert.equal(await worker.faces.relist("gone"), "done");
    try {
      await wantKept(b, "new");
    } finally {
      assert.equal(await worker.faces.unlist("gone"), "done");
    }
  });

  test("`malformed`: not a ballot's body; a face ID outside its format; a body with a card proof device ID", async () => {
    const b = await ballot(newCard(), "blue-magpie");
    for (const text of ["", "{", "[]", JSON.stringify({ ...b, face: undefined }), JSON.stringify({ ...b, accounts: [] })]) assert.deepEqual((await sendText(text)).body, { error: "malformed" }, text.slice(0, 40));
    for (const face of ["", "Blue-Magpie", "blue magpie", "a".repeat(33), "藍鵲"]) await wantRefused({ ...b, face }, 400, "malformed", face);
    assert.deepEqual((await send(b, { device_id: "0123456789abcdef0123456789abcdef" })).body, { error: "malformed" });
    for (const [key, value] of [["scoped_id", "x"], ["issuer", "G1"], ["smt_root", "00"], ["circuit", "zz"], ["proof", "AAAA"], ["challenge", "2026-12-10"]] as const) await wantRefused({ ...b, [key]: value }, 400, "malformed", key);
    await nothingKept();
    // None of them counted: the ballot itself is still taken.
    await wantKept(b, "new");
  });

  test("the challenge: one the back end did not issue, one that expired, one a ballot was kept for, one a record was written for, the sixth submission", async () => {
    const b = await ballot(newCard(), "blue-magpie");
    await wantRefused({ ...b, challenge: "2026-12-10.00000000000000000000000000" }, 400, "challenge_unknown");
    const expired = await ballot(newCard(), "blue-magpie");
    await worker.setClock(tw("2026-12-10", "12:10:00"));
    await wantRefused(expired, 400, "challenge_unknown", "ten minutes later");

    const kept = await ballot(newCard(), "blue-magpie");
    await wantKept(kept, "new");
    await wantRefused({ ...kept, scoped_id: newCard() }, 400, "challenge_used", "a ballot's challenge, for another ballot");
    const record = { ...(await sub(worker, newCard(), root, "threads:alice")) };
    assert.equal((await submit(worker, record)).status, 201);
    await wantRefused(await ballot(newCard(), "blue-magpie", { challenge: record.challenge }), 400, "challenge_used", "a record's challenge, for a ballot");
    // And the other way: a ballot's challenge writes no record.
    assert.deepEqual(await submit(worker, { ...record, scoped_id: newCard(), challenge: kept.challenge }), { status: 400, body: { error: "challenge_used" } });

    const bad = await ballot(newCard(), "blue-magpie", { proof: BAD_PROOF });
    for (let i = 0; i < 5; i++) await wantRefused(bad, 400, "proof", `submission ${i + 1}`);
    await wantRefused({ ...bad, proof: GOOD_PROOF }, 400, "challenge_attempts");
    assert.equal((await worker.proofLog.ballots()).length, 1);
  });

  test("a challenge is a record's or a ballot's, never both: one that was submitted as a record, and refused, takes no ballot, so no ballot's line holds a challenge that is in the connection log; and the reverse", async () => {
    await worker.emptyConnectionLog();
    // A card proof that counted and was refused: its body, the challenge among it, is in the connection log with the IP address.
    const refused = { ...(await sub(worker, newCard(), root, "threads:alice")), proof: BAD_PROOF };
    const res = await worker.fetch("/api/v1/records", { method: "POST", body: JSON.stringify({ ...refused, device_id: "0123456789abcdef0123456789abcdef" }), headers: { "CF-Connecting-IP": IP } });
    assert.deepEqual([res.status, await res.json()], [400, { error: "proof" }]);
    const [logged] = await entries(1);
    assert.ok(logged!.text.includes(refused.challenge) && logged!.text.includes(IP));
    // The device then casts a ballot with that challenge, which has four submissions and nine minutes left.
    await wantRefused(await ballot(newCard(), "blue-magpie", { challenge: refused.challenge }), 400, "challenge_used");
    await nothingKept();
    await entries(1);
    // It is still a record's: the submission with a proof that verifies is written.
    assert.equal((await submit(worker, { ...refused, proof: GOOD_PROOF })).status, 201);

    // The reverse: a challenge submitted as a ballot, and refused, writes no record, and that submission leaves no entry with its body.
    const b = await ballot(newCard(), "blue-magpie", { proof: BAD_PROOF });
    await wantRefused(b, 400, "proof");
    assert.deepEqual(await submit(worker, { ...(await sub(worker, newCard(), root, "threads:bob")), challenge: b.challenge }), { status: 400, body: { error: "challenge_used" } });
    const found = await entries(3);
    assert.ok(!found.some((f) => f.text.includes(b.challenge)), "no entry holds the ballot's challenge");
    await wantKept({ ...b, proof: GOOD_PROOF }, "new");
  });

  test("`proof`: a proof the verifier does not accept; `500` when the verifier cannot run, and the ballot can be sent again", async () => {
    const b = await ballot(newCard(), "blue-magpie");
    await wantRefused({ ...b, proof: BAD_PROOF }, 400, "proof");
    await wantRefused({ ...b, proof: UNVERIFIABLE_PROOF }, 500, "internal");
    await nothingKept();
    await wantKept(b, "new");
  });

  test("`proof`: a circuit that is not the issuer's, or none that is accepted", async () => {
    await wantRefused(await ballot(newCard(), "blue-magpie", { circuit: circuitOf("G2") }), 400, "proof");
    await wantRefused(await ballot(newCard(), "blue-magpie", { circuit: "0".repeat(64) }), 400, "proof");
    await nothingKept();
  });

  test("`root`: a root that is not the newest CRL's; `crl_stale`: the newest CRL is more than 3 days old", async () => {
    await wantRefused(await ballot(newCard(), "blue-magpie", { smt_root: "0".repeat(63) + "1" }), 400, "root");
    await wantRefused(await ballot(newCard(), "blue-magpie", { issuer: "G2", circuit: circuitOf("G2") }), 503, "crl_stale", "no CRL of G2 at all");
    await worker.setClock(tw("2026-12-14", "12:00:00"));
    await wantRefused(await ballot(newCard(), "blue-magpie"), 503, "crl_stale", "4 days after the CRL date");
    await nothingKept();
  });

  test("`paused`: while the maintainer has stopped taking card proofs", async () => {
    const b = await ballot(newCard(), "blue-magpie");
    await worker.setSettings({ CARD_PROOFS_PAUSED: "true" });
    try {
      await wantRefused(b, 503, "paused");
    } finally {
      await worker.setSettings({ CARD_PROOFS_PAUSED: "false" });
    }
    await nothingKept();
  });
});

describe("the limit of a day (ADR-0042: the back end's policy)", () => {
  const castUntilRefused = async (card: string, scope = DECEMBER): Promise<number> => {
    for (let n = 0; n <= 100; n++) {
      const sent = await send(await ballot(card, n % 2 === 0 ? "blue-magpie" : "leopard-cat", { scope_string: scope }));
      if (sent.status !== 201) {
        assert.deepEqual([sent.status, sent.body], [400, { error: "daily_limit" }], `ballot ${n + 1}`);
        return n;
      }
    }
    assert.fail("no ballot was refused");
  };

  test("set to 3, the production site's number: the fourth ballot of a card on one date is `daily_limit`; another card, and the next date, are taken", async () => {
    await december({ ballotDailyLimit: "3" });
    const card = newCard();
    assert.equal(await castUntilRefused(card), 3);
    await wantKept(await ballot(newCard(), "blue-magpie"), "new");
    await worker.setClock(tw("2026-12-11", "12:00:00"));
    await wantKept(await ballot(card, "blue-magpie"), "change");
    assert.equal((await worker.proofLog.ballots()).filter((r) => r.scoped_id === card).length, 4);
  });

  test("the test site's setting, 20 in wrangler.jsonc", async () => {
    assert.equal(await castUntilRefused(newCard()), 20);
  });

  test("the production site: 3, whatever TEST_BALLOT_DAILY_LIMIT says", async () => {
    await december({ kind: "production", ballotDailyLimit: "twenty" });
    assert.equal(await castUntilRefused(newCard(), PRODUCTION_DECEMBER), 3);
  });

  test("a card's records of the date do not count towards its ballots, nor its ballots towards its records", async () => {
    await december({ ballotDailyLimit: "1", dailyLimit: "1" });
    // The same scoped ID in both, which no card has: the two limits are counted apart all the same.
    const card = newCard();
    assert.equal((await submit(worker, await sub(worker, card, root, "threads:alice"))).status, 201);
    await wantKept(await ballot(card, "blue-magpie"), "new");
    await wantRefused(await ballot(card, "blue-magpie"), 400, "daily_limit");
    assert.deepEqual((await submit(worker, await sub(worker, card, root, "threads:alice"))).body, { error: "daily_limit" });
  });
});

describe("the proof log knows nothing of a ballot", () => {
  test("before and after ballots are kept and refused: the public files, the stored records, the fingerprint and the card's state are byte for byte the same", async () => {
    const card = newCard();
    assert.equal((await submit(worker, await sub(worker, card, root, "threads:alice"))).status, 201);
    // Published once, so that there are the files of the proof log, the fingerprint file and a card state file to compare.
    await worker.setClock(tw("2026-12-11", "00:00:05"));
    await worker.proofLog.runAlarm();
    await worker.setClock(tw("2026-12-11", "12:00:00"));
    const before = await proofLogNow(card);
    const keys = (await worker.files()).map((f) => f.key);
    for (const key of ["proof-log/fingerprints.jsonl", "proof-log/card-state/2026-12-11.jsonl", "proof-log/0000000000000000.jsonl"]) assert.ok(keys.includes(key), `${key} among ${keys.join(", ")}`);

    // The card of the record casts ballots under its scoped ID of the proof log, which no real card does: even so.
    await wantKept(await ballot(card, "blue-magpie"), "new");
    await wantKept(await ballot(card, "leopard-cat"), "change");
    await wantRefused(await ballot(card, "leopard-cat", { proof: BAD_PROOF }), 400, "proof");
    await wantKept(await ballot(newCard(), "leopard-cat"), "new");
    assert.equal((await worker.proofLog.ballots()).length, 3);

    assert.deepEqual(await proofLogNow(card), before);
    assert.equal((await checkProofLog(worker)).length, 1);
    // The next day's publication: its line of the fingerprint file has the count and the fingerprint of the day before.
    await worker.setClock(tw("2026-12-12", "00:00:05"));
    await worker.proofLog.runAlarm();
    const lines = new TextDecoder().decode((await worker.files("proof-log/fingerprints.jsonl"))[0]!.bytes).split("\n").slice(0, -1).map((l) => JSON.parse(l) as { date: string; count: number; fingerprint: string });
    assert.deepEqual(lines.map((l) => [l.date, l.count]), [["2026-12-11", 1], ["2026-12-12", 1]]);
    assert.equal(lines[1]!.fingerprint, lines[0]!.fingerprint);
    // No file of the public data holds a ballot.
    for (const file of await worker.files()) assert.ok(!new TextDecoder().decode(file.bytes).includes("faces-2026-12"), file.key);
  });
});

describe("the connection log of a ballot (ADR-0022, ADR-0042)", () => {
  const KEPT_KEYS = ["request_id", "time", "result", "ip", "country", "asn"];
  const REFUSED_KEYS = ["request_id", "time", "result", "error", "ip", "country", "asn"];

  test("a ballot that is kept: the request ID, the time, 201, where it came from, and no other key; nothing of the ballot", async () => {
    const b = await ballot(newCard(), "blue-magpie");
    const sent = await send(b);
    assert.equal(sent.status, 201);
    const [object] = await entries(1);
    assert.deepEqual(Object.keys(object!.entry), KEPT_KEYS);
    assert.deepEqual([object!.entry.request_id, object!.entry.time, object!.entry.result, object!.entry.ip], [sent.requestId, tw("2026-12-10", "12:00:00").toISOString(), 201, IP]);
    for (const part of [b.scoped_id, b.face, b.challenge, b.smt_root, b.scope_string, "faces-", "new"]) assert.ok(!object!.text.includes(part), part);
    assert.equal(object!.key, `connection/2026-12-10/${object!.entry.time as string}-${sent.requestId}.json`);
  });

  test("a ballot that was counted and not kept: the same and the error code; no body", async () => {
    const card = newCard();
    const cases: [BallotBody, string][] = [
      [await ballot(card, "blue-magpie", { proof: BAD_PROOF }), "proof"],
      [await ballot(card, "leopard-cat", { smt_root: "0".repeat(63) + "1" }), "root"],
      [await ballot(card, "leopard-cat", { proof: UNVERIFIABLE_PROOF }), "internal"],
    ];
    for (const [b] of cases) await send(b);
    const found = await entries(3);
    for (const [b, code] of cases) {
      // The three have the same time, so their keys are in the order of their request IDs.
      const object = found.find((f) => f.entry.error === code)!;
      assert.ok(object !== undefined, code);
      assert.deepEqual(Object.keys(object.entry), REFUSED_KEYS, code);
      assert.deepEqual([object.entry.error, object.entry.ip], [code, IP]);
      for (const part of [b.scoped_id, b.face, b.challenge, b.smt_root, "faces-", "device"]) assert.ok(!object.text.includes(part), `${code}: ${part}`);
      assert.ok(object.text.length < 300, `${code}: ${object.text.length} bytes`);
    }
  });

  test("a change says nothing more than a first ballot: the two entries of one card have the same keys and no word in common but where they came from", async () => {
    const card = newCard();
    await wantKept(await ballot(card, "blue-magpie"), "new");
    await worker.setClock(tw("2026-12-10", "12:01:00"));
    await wantKept(await ballot(card, "leopard-cat"), "change");
    const [first, second] = await entries(2);
    assert.deepEqual(Object.keys(first!.entry), KEPT_KEYS);
    assert.deepEqual(Object.keys(second!.entry), KEPT_KEYS);
    assert.deepEqual({ ...second!.entry, request_id: 0, time: 0 }, { ...first!.entry, request_id: 0, time: 0 });
  });

  test("a ballot the object did not count leaves no entry: malformed, another scope, another month, an unlisted face, a challenge that is unknown or used", async () => {
    const kept = await ballot(newCard(), "blue-magpie");
    await wantKept(kept, "new");
    await entries(1);
    await worker.emptyConnectionLog();
    const b = await ballot(newCard(), "blue-magpie");
    await sendText("{");
    await send(b, { device_id: "0123456789abcdef0123456789abcdef" });
    await send({ ...b, scope_string: TEST_SCOPE });
    await send({ ...b, scope_string: JANUARY });
    await send({ ...b, face: "gone" });
    await send({ ...b, challenge: "2026-12-10.00000000000000000000000000" });
    await send({ ...b, challenge: kept.challenge });
    await entries(0);
  });

  test("the bucket takes no write: the ballot is kept and answered all the same", async () => {
    await worker.failConnectionLog(true);
    await wantKept(await ballot(newCard(), "blue-magpie"), "new");
    await worker.failConnectionLog(false);
    await entries(0);
    assert.ok(worker.logLines().some((l) => l.includes("connection_log_not_written")));
  });

  test("the live log has no line for a ballot, kept or refused", async () => {
    const lines = worker.logLines().length;
    await wantKept(await ballot(newCard(), "blue-magpie"), "new");
    await wantRefused(await ballot(newCard(), "blue-magpie", { proof: BAD_PROOF }), 400, "proof");
    await wantRefused(await ballot(newCard(), "gone"), 400, "face_unlisted");
    await entries(2);
    assert.deepEqual(worker.logLines().slice(lines).filter((l) => !l.includes("alarm")), []);
  });
});
