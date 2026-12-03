// The signed permit to choose a face (#901; #900, 許可; src/face-permits.ts):
// what an environment with the key (the secret `FACE_PERMIT_KEY`) gives and
// takes. Everything goes through the Worker's HTTP, with fake cards
// (test/records.ts). The unsigned permit, of an environment without the
// key, is test/face-choice.test.ts.
//
// The keys here are made up for the tests, written out and used nowhere
// else. The test computes the HMAC by itself, from the lines
// src/face-permits.ts says a permit is signed over: so the format is pinned
// here, and a permit the back end must refuse is one the test makes with
// everything right but the one thing it is about.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CLEARED_ON, getPage } from "./pages.ts";
import { LINES_PER_FILE } from "iamreal-protocol/record.ts";
import { type Submission, TEST_SCOPE, freshProofLog, mustSubmit, newCard, publishG3, sub, submit, tw } from "./records.ts";

/** Made up: 32 bytes in hex, as the secret is written. */
const KEY = "5a".repeat(32);
const OTHER_KEY = "a5".repeat(32);

let worker: TestWorker;
let root: string;
let proofLogName: string;

/** The settings of the proof log the tests are in, with this key, or with null none. */
const settingsWith = (key: string | null) => ({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: proofLogName, TEST_PROOF_LOG_CLEARED_ON: CLEARED_ON, ...(key !== null && { FACE_PERMIT_KEY: key }) });

/** From now on the environment has this key, as after the maintainer set the secret: the proof log's object starts again with it. */
async function setKey(key: string | null): Promise<void> {
  await worker.setSettings(settingsWith(key));
  await worker.proofLog.restart();
}

before(async () => {
  // More requests to `card-face` in a minute than the deployed limit of one IP address allows.
  worker = await startWorker({ rateLimits: { RATE_CARD_FACE: 1000 } });
  await worker.setVerifier("stand-in");
  proofLogName = await freshProofLog(worker, { clearedOn: CLEARED_ON, facePermitKey: KEY });
  root = await publishG3(worker);
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
  const fields = (code: string, political: boolean) => ({ code, name: "測試的卡面", credit: "島民證明提供", creditUrl: "", ink: "light" as const, shade: true, licence: "repository", political, designer: "official", series: null });
  assert.equal((await worker.faces.list(fields("black-bear", false), ["animals"], await darkPicture())).listed, true);
  assert.equal((await worker.faces.list(fields("a-party", true), ["animals"], await darkPicture())).listed, true);
});
after(() => worker.close());

interface Over {
  log: string;
  scope: string;
  card: string;
  seq: number;
  record: string;
  issued: number;
  expires: number;
}

/** A permit over these values under this key, by the lines of src/face-permits.ts. */
function permitOf(key: string, o: Over): string {
  const lines = `iamreal face permit 2\nlog ${o.log}\nscope ${o.scope}\ncard ${o.card}\nseq ${o.seq}\nrecord ${o.record}\nissued ${o.issued}\nexpires ${o.expires}\n`;
  return `2.${o.seq}.${o.issued}.${o.expires}.${createHmac("sha256", Buffer.from(key, "hex")).update(lines).digest("hex")}`;
}

const seconds = (date: string, time: string): number => tw(date, time).getTime() / 1000;

async function chooseText(body: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await worker.fetch("/api/v1/card-face", { method: "POST", body });
  return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> };
}
/** Chooses as the clients do today: the request names the card. */
const choose = (card: string, permit: string, face = "black-bear") => chooseText(JSON.stringify({ scope_string: TEST_SCOPE, scoped_id: card, face_permit: permit, face }));
/** Chooses with the permit alone. */
const chooseAlone = (permit: string, face = "black-bear") => chooseText(JSON.stringify({ face_permit: permit, face }));
const UNKNOWN = { status: 400, body: { error: "permit_unknown" } };
const EXPIRED = { status: 400, body: { error: "permit_expired" } };
const drawnWithFace = async (card: string): Promise<boolean> => (await getPage(worker, `/p/${card.slice(0, 10)}`)).page.includes("/face-img/");

/** A card's first card proof at this moment, on the date of the CRL the tests published, and what its permit is signed over. */
async function proves(card: string, account: string, date: string, time: string): Promise<{ permit: string; over: Over }> {
  await worker.setClock(tw(date, time));
  const answer = await mustSubmit(worker, await sub(worker, card, root, `threads:${account}`), "threads first");
  const over: Over = { log: "test", scope: TEST_SCOPE, card, seq: answer.seq, record: answer.record_hash, issued: seconds(date, time), expires: answer.face_permit_expires };
  return { permit: answer.face_permit, over };
}

describe("a signed permit", () => {
  test("is the HMAC under the key of the record it was given for; it expires when the card's page begins to say three months have passed; the back end keeps nothing of it", async () => {
    const card = newCard();
    const { permit, over } = await proves(card, "alice", "2026-11-20", "13:00:00");
    // The record's date and 90 days are 2027-02-18: the page says nothing that day, and says it from the first moment of the next.
    assert.equal(over.expires, seconds("2027-02-19", "00:00:00"));
    assert.equal(permit, permitOf(KEY, over));
    assert.match(permit, /^[0-9a-f.]{1,128}$/, "what the clients take as a permit (spec/records-response.md)");
    assert.deepEqual(await worker.proofLog.facePermits(), []);

    assert.equal((await choose(card, permit)).status, 200);
    assert.equal(await drawnWithFace(card), true);
    await worker.setClock(new Date(tw("2027-02-19", "00:00:00").getTime() - 1000));
    assert.equal((await choose(card, permit)).status, 200, "the last second of the three months");
    assert.ok(!(await getPage(worker, `/p/${card.slice(0, 10)}`)).page.includes("超過建議的三個月"));
    await worker.setClock(tw("2027-02-19", "00:00:00"));
    assert.deepEqual(await choose(card, permit), EXPIRED);
    assert.deepEqual(await chooseAlone(permit), EXPIRED);
    assert.ok((await getPage(worker, `/p/${card.slice(0, 10)}`)).page.includes("超過建議的三個月"));
  });

  test("chooses with nothing but itself, for the card of its record and no other", async () => {
    const [card, other] = [newCard(), newCard()];
    const { permit } = await proves(card, "bob", "2026-11-20", "13:10:00");
    await proves(other, "carol", "2026-11-20", "13:10:01");
    assert.equal((await chooseAlone(permit)).status, 200);
    assert.equal(await drawnWithFace(card), true);
    assert.equal(await drawnWithFace(other), false);
    assert.deepEqual(await chooseText(JSON.stringify({ face_permit: permit })), { status: 400, body: { error: "malformed" } });
    assert.deepEqual(await chooseText(JSON.stringify({ scoped_id: card, face_permit: permit, face: "black-bear" })), { status: 400, body: { error: "malformed" } }, "a card half named");
    assert.deepEqual(await chooseAlone(permit, "nobody"), { status: 400, body: { error: "face_unknown" } });
  });

  test("with any one thing changed, another card's, another site's, another key's or not in the format, is refused with one and the same answer", async () => {
    const [card, other] = [newCard(), newCard()];
    const mine = await proves(card, "dave", "2026-11-20", "13:20:00");
    const theirs = await proves(other, "erin", "2026-11-20", "13:20:01");
    const { over, permit } = mine;
    const [, seq, issued, expires, mac] = permit.split(".") as [string, string, string, string, string];
    const refused: [string, string][] = [
      ["`expires` a day later, the HMAC as it was", `2.${seq}.${issued}.${Number(expires) + 86400}.${mac}`],
      ["`issued` later, the HMAC as it was", `2.${seq}.${Number(issued) + 3600}.${expires}.${mac}`],
      ["`seq` another card's, the HMAC as it was", `2.${theirs.over.seq}.${issued}.${expires}.${mac}`],
      ["`seq` of no record", `2.999999.${issued}.${expires}.${mac}`],
      ["one digit of the HMAC changed", `2.${seq}.${issued}.${expires}.${mac.slice(0, 63)}${mac.endsWith("0") ? "1" : "0"}`],
      ["the version another", `3.${seq}.${issued}.${expires}.${mac}`],
      ["the other card's permit, whole", theirs.permit],
      ["signed for the other card, with this card's record", permitOf(KEY, { ...over, card: other })],
      ["signed for another scope", permitOf(KEY, { ...over, scope: "iamreal-test:public:1__________" })],
      ["signed for another record hash: a proof log cleared since, with a record of the card at the same `seq`", permitOf(KEY, { ...over, record: "3f".repeat(32) })],
      ["the production site's, were its key the same", permitOf(KEY, { ...over, log: "production" })],
      ["under another key: another site's, or the one before this", permitOf(OTHER_KEY, over)],
      ["under another key, and its moment has come: not told from any other forgery", permitOf(OTHER_KEY, { ...over, expires: 1 })],
      ["its moment has come, the HMAC as it was", `2.${seq}.${issued}.1.${mac}`],
      ["a number with a zero before it", `2.0${seq}.${issued}.${expires}.${mac}`],
      ["the HMAC in capitals", `2.${seq}.${issued}.${expires}.${mac.toUpperCase()}`],
      ["a part more", `${permit}.00`],
      ["an unsigned permit", `${expires}.${"6a".repeat(32)}`],
      ["no permit at all", ""],
    ];
    for (const [what, text] of refused) {
      assert.deepEqual(await choose(card, text), UNKNOWN, what);
      // Alone, the other card's permit is a permit: it chooses for the other card, below.
      if (text !== theirs.permit) assert.deepEqual(await chooseAlone(text), UNKNOWN, `${what}, alone`);
    }
    assert.equal((await chooseAlone(theirs.permit)).status, 200);
    assert.equal(await drawnWithFace(other), true);
    assert.equal(await drawnWithFace(card), false, "none of them chose a face for the card");
    assert.equal((await choose(card, permit)).status, 200, "and the permit as it was given chooses");
  });

  test("ends with the card's next record, wherever that is made, and with the record that withdraws every account", async () => {
    const card = newCard();
    const first = await proves(card, "frank", "2026-11-20", "13:30:00");
    // From another device: all the back end is told of a device is the device ID beside the submission, which is no part of the record.
    const second = await mustSubmit(worker, { ...(await sub(worker, card, root, "threads:frank")), device_id: "0f".repeat(16) } as Submission, "threads refresh");
    assert.deepEqual(await choose(card, first.permit), UNKNOWN);
    assert.deepEqual(await chooseAlone(first.permit), UNKNOWN);
    assert.equal((await choose(card, second.face_permit)).status, 200);
    const withdrawn = await mustSubmit(worker, await sub(worker, card, root), "threads withdraw");
    assert.equal(withdrawn.face_permit, null);
    assert.equal(withdrawn.face_permit_expires, null);
    assert.deepEqual(await choose(card, second.face_permit), UNKNOWN);
  });

  test("chooses a political face only in the 30 minutes after it was issued", async () => {
    const card = newCard();
    const { permit } = await proves(card, "grace", "2026-11-20", "14:00:00");
    await worker.setClock(new Date(tw("2026-11-20", "14:30:00").getTime() - 1000));
    assert.equal((await choose(card, permit, "a-party")).status, 200);
    await worker.setClock(tw("2026-11-20", "14:30:00"));
    assert.deepEqual(await choose(card, permit, "a-party"), EXPIRED);
    assert.deepEqual(await chooseAlone(permit, "a-party"), EXPIRED);
    assert.equal((await choose(card, permit, "black-bear")).status, 200, "any other face, as before");
  });

  test("nothing the back end writes has it: what the proof log's object stores, every file of the data bucket, the connection log, the log lines", async () => {
    const card = newCard();
    const logged = worker.logLines().length;
    const { permit } = await proves(card, "heidi", "2026-11-20", "15:00:00");
    assert.equal((await choose(card, permit)).status, 200);
    assert.deepEqual(await choose(card, `${permit.slice(0, -1)}${permit.endsWith("0") ? "1" : "0"}`), UNKNOWN);
    await worker.setClock(tw("2026-11-21", "00:00:01"));
    await worker.proofLog.runAlarm();
    const mac = permit.split(".")[4]!;
    const has = (text: string): boolean => text.includes(mac) || text.includes(KEY);
    assert.ok(!has(JSON.stringify(await worker.proofLog.stored())));
    const files = await worker.files();
    assert.ok(files.some((f) => f.key.startsWith("proof-log/")));
    for (const file of files) assert.ok(!has(new TextDecoder().decode(file.bytes)), file.key);
    const entries = await worker.connectionLog();
    assert.ok(entries.length > 0);
    for (const entry of entries) assert.ok(!has(entry.text), entry.key);
    for (const line of worker.logLines().slice(logged)) assert.ok(!has(line), line);
  });
});

describe("the key", () => {
  test("another key ends every permit; without the key the back end gives and takes unsigned permits of 30 minutes, and no signed one; with it, no unsigned one", async () => {
    const card = newCard();
    const signed = await proves(card, "ivan", "2026-11-20", "16:00:00");
    assert.equal((await choose(card, signed.permit)).status, 200);

    await setKey(OTHER_KEY);
    assert.deepEqual(await choose(card, signed.permit), UNKNOWN, "signed with the key before");
    assert.deepEqual(await chooseAlone(signed.permit), UNKNOWN);
    assert.equal((await choose(card, permitOf(OTHER_KEY, signed.over))).status, 200, "the same permit under the new key, which only the back end can make");

    await setKey(null);
    assert.deepEqual(await choose(card, signed.permit), UNKNOWN);
    assert.deepEqual(await choose(card, permitOf(OTHER_KEY, signed.over)), UNKNOWN);
    const unsigned = await mustSubmit(worker, await sub(worker, card, root, "threads:ivan"), "threads refresh");
    assert.match(unsigned.face_permit, /^[0-9]+\.[0-9a-f]{64}$/);
    assert.equal(unsigned.face_permit_expires, seconds("2026-11-20", "16:30:00"));
    assert.equal((await choose(card, unsigned.face_permit)).status, 200);
    assert.deepEqual(await chooseAlone(unsigned.face_permit), UNKNOWN, "an unsigned permit does not say which card");

    await setKey(KEY);
    assert.deepEqual(await choose(card, unsigned.face_permit), UNKNOWN, "an unsigned permit, where signed ones are given");
    // The card's next record deletes the row its unsigned permit left, though it gives a signed one.
    const again = await mustSubmit(worker, await sub(worker, card, root, "threads:ivan"), "threads refresh");
    assert.equal(again.face_permit, permitOf(KEY, { ...signed.over, seq: again.seq, record: again.record_hash, expires: again.face_permit_expires }));
    assert.deepEqual((await worker.proofLog.facePermits()).filter((p) => p.scoped_id === card), []);
  });

  test("a rebuild from the proof log leaves a permit as it was", async () => {
    const card = newCard();
    const { permit } = await proves(card, "judy", "2026-11-20", "17:00:00");
    await worker.proofLog.holdAlarm(true);
    assert.equal(await worker.proofLog.beginRebuild("permits-kept"), true);
    for (let steps = 0; (await worker.proofLog.rebuildStatus())!.status === "running"; steps++) {
      assert.ok(steps < 20, "the rebuild ends");
      await worker.proofLog.runAlarm();
    }
    assert.equal((await worker.proofLog.rebuildStatus())!.status, "swapped");
    await worker.proofLog.holdAlarm(false);
    assert.equal((await choose(card, permit)).status, 200);
  });

  test("a permit outlasts its record's log file: moved to the data bucket, the record is no longer in the object, and the permit chooses as before", async () => {
    proofLogName = await freshProofLog(worker, { clearedOn: CLEARED_ON, facePermitKey: KEY });
    root = await publishG3(worker);
    const card = newCard();
    const { permit, over } = await proves(card, "alice", "2026-11-20", "13:00:00");
    assert.equal(over.seq, 1);
    for (let count = 1; count < LINES_PER_FILE + 3; ) {
      const submissions: Submission[] = [];
      for (let i = 0; i < Math.min(20, LINES_PER_FILE + 3 - count); i++) submissions.push(await sub(worker, newCard(), root, "threads:alice"));
      for (const answer of await Promise.all(submissions.map((s) => submit(worker, s)))) assert.equal(answer.status, 201, JSON.stringify(answer.body));
      count += submissions.length;
    }
    await worker.proofLog.runAlarm();
    assert.deepEqual(await worker.proofLog.kept(), { count: 3, first: LINES_PER_FILE + 1, last: LINES_PER_FILE + 3 });
    assert.equal((await choose(card, permit)).status, 200);
    assert.equal((await chooseAlone(permit)).status, 200);
    assert.deepEqual(await chooseAlone(permitOf(OTHER_KEY, over)), UNKNOWN);
    // And it still ends with the card's next record.
    await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads refresh");
    assert.deepEqual(await choose(card, permit), UNKNOWN);
  });

  test("a proof log cleared since: the same card's record at the same `seq` does not bring the old permit back", async () => {
    const card = newCard();
    const cleared = async (): Promise<{ permit: string; over: Over }> => {
      proofLogName = await freshProofLog(worker, { clearedOn: CLEARED_ON, facePermitKey: KEY });
      root = await publishG3(worker);
      return proves(card, "alice", "2026-11-20", "13:00:00");
    };
    const [old, now] = [await cleared(), await cleared()];
    assert.deepEqual([old.over.seq, old.over.issued, old.over.expires], [now.over.seq, now.over.issued, now.over.expires]);
    assert.deepEqual(await choose(card, old.permit), UNKNOWN);
    assert.equal((await choose(card, now.permit)).status, 200);
  });

  test("a key that is not 64 lowercase hex digits: nothing answers, and no line says what it was", async () => {
    const logged = worker.logLines().length;
    for (const wrong of [`${KEY}\n`, KEY.toUpperCase(), KEY.slice(2), "not a key"]) {
      await worker.setSettings(settingsWith(wrong));
      assert.equal((await worker.fetch("/api/v1/config")).status, 500, JSON.stringify(wrong));
      assert.equal((await chooseAlone("2.1.1.1.00")).status, 500);
    }
    for (const line of worker.logLines().slice(logged)) assert.ok(!line.includes(KEY) && !line.toLowerCase().includes(KEY.slice(2)) && !line.includes("not a key"), line);
    // Unset, the site is back, with the unsigned permits.
    await worker.switchProofLog(settingsWith(null));
    assert.equal((await worker.fetch("/api/v1/config")).status, 200);
  });
});
