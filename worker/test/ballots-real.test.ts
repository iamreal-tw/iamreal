// Ballots with real proofs, through the verifier the deployed Worker has
// (cmd/iamreal-verify/testdata/ballots/, described in the README.md beside
// it, "卡面票選"): the back end issues the challenge a ballot was made for,
// verifies its proof with the ballot code it computes itself, and keeps it;
// the same proof with anything else of the ballot changed is `proof`, and
// so is the proof of a card proof sent as a ballot. Nothing here stands in
// for the verifier. test/ballots.test.ts has everything that is not about
// the proof.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { type Ballot, readBallotLine } from "iamreal-protocol/ballot.ts";
import { asciiBytes } from "iamreal-protocol/bytes.ts";
import { declarationCode } from "iamreal-protocol/declaration-code.ts";
import { fieldBytes, pack31 } from "iamreal-protocol/field.ts";
import { decodeProof } from "iamreal-protocol/record.ts";
import { ballotPublicInputsOf } from "../src/record-proof.ts";
import { ALPHABET } from "iamreal-protocol/base32.ts";
import { BALLOT_TESTDATA, CARD_PROOF_TESTDATA, ballotIssuers } from "./crls.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";

const SCOPE = "iamreal-test:faces-2026-12:0___";

/** The ballots of the testdata's log, by the date of their challenges. */
const ballots = new Map(
  readFileSync(join(BALLOT_TESTDATA, "log", "0000000000000000.jsonl"), "utf8")
    .split("\n")
    .slice(0, -1)
    .map((line) => {
      const ballot = readBallotLine(SCOPE, `${line}\n`);
      assert.ok(ballot !== null, "a line of the testdata's ballot log");
      return [ballot.challenge.slice(0, 10), ballot] as const;
    }),
);

/** The 16 random bytes of a challenge, in hex: its 26 base32 characters are 130 bits, the last two of them zero. */
function randomOf(challenge: string): string {
  let bits = "";
  for (const ch of challenge.slice(11)) bits += ALPHABET.indexOf(ch).toString(2).padStart(5, "0");
  return BigInt(`0b${bits.slice(0, 128)}`).toString(16).padStart(32, "0");
}

const bodyOf = (b: Ballot): Record<string, string> => ({ scope_string: b.scopeString, scoped_id: b.scopedId, face: b.face, challenge: b.challenge, issuer: b.issuer, smt_root: b.smtRoot, circuit: b.circuit, proof: b.proof });

describe("ballots with real proofs, from the challenge to the table of ballots", () => {
  let worker: TestWorker;
  before(async () => {
    worker = await startWorker({ issuers: ballotIssuers() });
    const picture = await darkPicture();
    assert.equal(await worker.faces.setCategory("animals", "台灣的動物", 1, []), "done");
    for (const code of ["blue-magpie", "leopard-cat"]) {
      const listing = await worker.faces.list({ code, name: code, credit: "以 AI 繪製", creditUrl: "", ink: "light", shade: true, licence: "repository", political: false }, ["animals"], picture);
      assert.equal(listing.listed, true, code);
    }
    // MOICA publishes the testdata's G2 CRL of 2026-12-10; it has none of G3 that day, so the round ends as failed with the G2 one fetched.
    worker.moica.serve("G2", new Uint8Array(readFileSync(join(BALLOT_TESTDATA, "crl", "G2-2026121005.crl"))));
    await worker.setClock(new Date("2026-12-10T09:00:00+08:00"));
    await worker.runSchedule();
    assert.equal((await worker.newestCrls()).G2[0]?.root, ballots.get("2026-12-10")!.smtRoot);
  });
  after(() => worker.close());

  const send = async (body: Record<string, string>): Promise<[number, unknown]> => {
    const res = await worker.fetch("/api/v1/ballots", { method: "POST", body: JSON.stringify(body) });
    return [res.status, await res.json()];
  };

  test("the ballot the proof was made for is kept; with another face, another scoped ID or another challenge the same proof is `proof`", async () => {
    const first = ballots.get("2026-12-10")!;
    assert.equal(await worker.issueChallenge(randomOf(first.challenge)), first.challenge);
    const body = bodyOf(first);
    assert.equal(first.face, "blue-magpie");
    assert.deepEqual(await send({ ...body, face: "leopard-cat" }), [400, { error: "proof" }], "another face");
    assert.deepEqual(await send({ ...body, scoped_id: ballots.get("2026-12-20")!.scopedId }), [400, { error: "proof" }], "another card's scoped ID");
    const other = await worker.issueChallenge();
    assert.deepEqual(await send({ ...body, challenge: other }), [400, { error: "proof" }], "another challenge");
    assert.deepEqual(await worker.proofLog.ballots(), []);

    assert.deepEqual(await send(body), [201, { kind: "new" }]);
    const rows = await worker.proofLog.ballots();
    assert.deepEqual(rows.map((r) => r.line), [readFileSync(join(BALLOT_TESTDATA, "log", "0000000000000000.jsonl"), "utf8").split("\n").find((l) => l.includes(first.challenge))! + "\n"]);
  });

  test("the card's second ballot, two days later, is `change`", async () => {
    const second = ballots.get("2026-12-12")!;
    assert.equal(second.scopedId, ballots.get("2026-12-10")!.scopedId);
    await worker.setClock(new Date("2026-12-12T09:00:00+08:00"));
    assert.equal(await worker.issueChallenge(randomOf(second.challenge)), second.challenge);
    assert.deepEqual(await send(bodyOf(second)), [201, { kind: "change" }]);
  });

  test("what the proof is bound to is the ballot code: with the declaration code of the same scope string and challenge as the last public input, or one that begins with D in place of V, the ballot's proof does not verify", async () => {
    const ballot = ballots.get("2026-12-10")!;
    const statement = await ballotPublicInputsOf(ballot, ballotIssuers());
    assert.ok(statement !== null);
    const proof = decodeProof(ballot.proof)!;
    assert.equal(await worker.verify(statement.circuit, proof, statement.inputs), true, "the statement the back end rebuilds");
    // Packed, the first byte of the code is the lowest of the field element (spec/scope.md, "Packing").
    const code = new TextDecoder().decode(statement.inputs.at(-1)!.subarray(1).toReversed());
    assert.match(code, /^V[0-9A-Z]{30}$/);
    const withCode = (bytes: Uint8Array): Uint8Array[] => [...statement.inputs.slice(0, -1), fieldBytes(pack31(bytes))];
    for (const accounts of [[], [{ platform: "threads", username: "alice" }]]) {
      const declared = await declarationCode(ballot.scopeString, accounts, ballot.challenge);
      assert.equal(await worker.verify(statement.circuit, proof, withCode(declared)), false, `the declaration code of ${JSON.stringify(accounts)}`);
    }
    assert.equal(await worker.verify(statement.circuit, proof, withCode(asciiBytes(`D${code.slice(1)}`))), false, "the same code with D for V");
  });

  test("the proof of a card proof is not the proof of a ballot: sent as one, with its own scoped ID, issuer, root and circuit, it is `proof`", async () => {
    // A proof that verifies as a record (test/records-real.test.ts), of another card and another issuer key than this
    // Worker has, so this alone does not show what the code does: the test above does, with a proof that verifies.
    const { body } = (JSON.parse(readFileSync(join(CARD_PROOF_TESTDATA, "card-proofs.json"), "utf8")) as { body: Record<string, string> }[])[0]!;
    const challenge = await worker.issueChallenge();
    assert.deepEqual(await send({ scope_string: SCOPE, scoped_id: body.scoped_id!, face: "blue-magpie", challenge, issuer: body.issuer!, smt_root: body.smt_root!, circuit: body.circuit!, proof: body.proof! }), [400, { error: "proof" }]);
    // And a ballot's proof writes no record: the proof log takes no vote scope.
    const ballot = ballots.get("2026-12-10")!;
    const res = await worker.fetch("/api/v1/records", { method: "POST", body: JSON.stringify({ scope_string: SCOPE, scoped_id: ballot.scopedId, accounts: [{ platform: "threads", username: "alice" }], challenge: await worker.issueChallenge(), issuer: ballot.issuer, smt_root: ballot.smtRoot, circuit: ballot.circuit, proof: ballot.proof }) });
    assert.deepEqual([res.status, await res.json()], [400, { error: "scope" }]);
  });
});
