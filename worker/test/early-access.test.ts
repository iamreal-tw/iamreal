// The early-access switch (src/early-access.ts; #1759): `config` says whether
// it is on; while it is, a card proof's challenge and submission need one of
// the codes of the secret `EARLY_ACCESS_CODES`, and the code is kept nowhere.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { type TestWorker, startWorker } from "./harness.ts";
import { GOOD_PROOF, START, TEST_SCOPE, circuitOf, freshProofLog, list, newCard, publishG3 } from "./records.ts";

/** Made-up codes, as the maintainer would set them: with spaces around them and an empty one at the end. */
const CODES = " 7K2Q9FM4XD-alice , second-code ,";
const CODE = "7K2Q9FM4XD-alice";

let worker: TestWorker;
let name: string;
let root: string;

/** The settings of this file's proof log, with these codes, or none. */
const withCodes = (codes: string | null): Promise<void> =>
  worker.setSettings({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: name, ...(codes !== null && { EARLY_ACCESS_CODES: codes }) });

before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  name = await freshProofLog(worker);
  root = await publishG3(worker);
});
after(() => worker.close());

const earlyAccess = async (): Promise<unknown> => ((await (await worker.fetch("/api/v1/config")).json()) as { early_access?: unknown }).early_access;

/** A request with this code in the header, or none. */
const headed = (code: string | null): Record<string, string> => (code === null ? {} : { "Early-Access-Code": code });

async function challenge(code: string | null): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await worker.fetch("/api/v1/challenges", { method: "POST", headers: headed(code) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function submitWith(code: string | null, card: string, account: string, challengeText: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const body = JSON.stringify({ scope_string: TEST_SCOPE, scoped_id: card, accounts: list(`threads:${account}`), challenge: challengeText, issuer: "G3", smt_root: root, circuit: circuitOf("G3"), proof: GOOD_PROOF });
  const res = await worker.fetch("/api/v1/records", { method: "POST", body, headers: headed(code) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const REFUSED = { status: 403, body: { error: "early_access" } };

describe("with the secret absent or empty", () => {
  test("config says false, and a card proof needs no code", async () => {
    for (const codes of [null, "", " , "]) {
      await withCodes(codes);
      await worker.setClock(START);
      assert.equal(await earlyAccess(), false, JSON.stringify(codes));
      const c = await challenge(null);
      assert.equal(c.status, 200, JSON.stringify(codes));
      assert.equal((await submitWith(null, newCard(), "alice", c.body.challenge as string)).status, 201, JSON.stringify(codes));
    }
  });
});

describe("with codes set", () => {
  before(() => withCodes(CODES));

  test("config says true", async () => {
    assert.equal(await earlyAccess(), true);
  });

  test("a challenge without a code, with an empty one or with one not listed is refused; with a listed one, given", async () => {
    await worker.setClock(START);
    for (const code of [null, "", "  ", "7k2q9fm4xd-alice", `${CODE}x`, "second", CODES, "7K2Q9FM4XD-alice,second-code"]) assert.deepEqual(await challenge(code), REFUSED, JSON.stringify(code));
    for (const code of [CODE, "second-code", ` ${CODE} `]) assert.equal((await challenge(code)).status, 200, code);
  });

  test("a submission without a listed code is refused before anything of it is read; with one, it is written", async () => {
    await worker.setClock(START);
    const c = await challenge(CODE);
    const card = newCard();
    assert.deepEqual(await submitWith(null, card, "bob", c.body.challenge as string), REFUSED);
    assert.deepEqual(await submitWith("wrong", card, "bob", c.body.challenge as string), REFUSED);
    // Not even read: a body that is not JSON is refused the same.
    const res = await worker.fetch("/api/v1/records", { method: "POST", body: "{", headers: headed("wrong") });
    assert.deepEqual({ status: res.status, body: await res.json() }, REFUSED);
    assert.equal((await submitWith(CODE, card, "bob", c.body.challenge as string)).status, 201);
  });

  test("the other requests need no code", async () => {
    assert.equal((await worker.fetch("/api/v1/config")).status, 200);
    const res = await worker.fetch("/api/v1/card-state", { method: "POST", body: JSON.stringify({ scope_string: TEST_SCOPE, scoped_id: newCard() }) });
    assert.equal(res.status, 200);
  });

  test("nothing the back end writes has the code: what the proof log's object stores, every file of the data bucket, the connection log, the log lines", async () => {
    await worker.setClock(START);
    const logged = worker.logLines().length;
    const card = newCard();
    const c = await challenge(CODE);
    assert.deepEqual(await submitWith("refused-carol", card, "carol", c.body.challenge as string), REFUSED);
    assert.equal((await submitWith(CODE, card, "carol", c.body.challenge as string)).status, 201);
    // A submission the back end refuses after reading it is written to the connection log with its body: still no code.
    assert.ok((await submitWith(CODE, card, "carol", c.body.challenge as string)).status >= 400);
    await worker.setClock(new Date(START.getTime() + 24 * 3600_000));
    await worker.proofLog.runAlarm();
    const has = (text: string): boolean => text.includes("7K2Q9FM4XD-alice") || text.includes("second-code") || text.includes("refused-carol");
    assert.ok(!has(JSON.stringify(await worker.proofLog.stored())));
    const files = await worker.files();
    assert.ok(files.some((f) => f.key.startsWith("proof-log/")));
    for (const file of files) assert.ok(!has(new TextDecoder().decode(file.bytes)), file.key);
    const entries = await worker.connectionLog();
    assert.ok(entries.length > 0);
    for (const entry of entries) assert.ok(!has(entry.text), entry.key);
    for (const line of worker.logLines().slice(logged)) assert.ok(!has(line), line);
  });

  test("clearing the secret turns it off at once", async () => {
    await withCodes("");
    assert.equal(await earlyAccess(), false);
    assert.equal((await challenge(null)).status, 200);
    await withCodes(CODES);
  });
});
