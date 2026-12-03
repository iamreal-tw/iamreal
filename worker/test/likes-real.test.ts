// Likes with real proofs, through the verifier the deployed Worker has
// (cmd/iamreal-verify/testdata/like-proofs/, its README.md): the mirror
// fetches the CRLs from a fake MOICA, the back end issues the challenge each
// like was made for, verifies its proof with the like code it computes
// itself, and keeps it. One card likes two faces, and its two lines have
// different scoped IDs; the same proof with anything else of the like
// changed is `proof`, and so is the proof of a card proof sent as a like.
// Nothing here stands in for the verifier. test/likes.test.ts has
// everything that is not about the proof.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { asciiBytes } from "iamreal-protocol/bytes.ts";
import { declarationCode } from "iamreal-protocol/declaration-code.ts";
import { fieldBytes, pack31 } from "iamreal-protocol/field.ts";
import { type Like, likeLine } from "iamreal-protocol/like.ts";
import { likeScopeOf } from "iamreal-protocol/like-scope.ts";
import { decodeProof } from "iamreal-protocol/record.ts";
import { likePublicInputsOf } from "../src/record-proof.ts";
import { CARD_PROOF_TESTDATA, LIKE_TESTDATA, likeIssuers } from "./crls.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { cardState } from "./records.ts";

type Body = Record<"scope_string" | "scoped_id" | "challenge" | "issuer" | "smt_root" | "circuit" | "proof", string>;

interface RealLike {
  /** The back end's clock, in Taiwan time. */
  readonly at: string;
  /** The 16 random bytes of the challenge, in hex. */
  readonly random: string;
  /** Whose card it is: one card for each issuer key. */
  readonly card: "G2" | "G3";
  readonly face: string;
  /** The card signed a declaration code in place of the like code: no like. */
  readonly declaration: boolean;
  readonly body: Body;
}

const likes = JSON.parse(readFileSync(join(LIKE_TESTDATA, "likes.json"), "utf8")) as RealLike[];
const crl = (name: string): Uint8Array => new Uint8Array(readFileSync(join(LIKE_TESTDATA, "crl", name)));
const BLUE = likeScopeOf("test", "blue-magpie");
const LEOPARD = likeScopeOf("test", "leopard-cat");
/** The like of `card` for `face` dated `date`. */
const likeOf = (card: string, face: string, date: string): RealLike => {
  const found = likes.find((l) => !l.declaration && l.card === card && l.face === face && l.at.startsWith(date));
  assert.ok(found !== undefined, `${card} ${face} ${date}`);
  return found;
};
const fieldsOf = (b: Body): Like => ({ scopeString: b.scope_string, scopedId: b.scoped_id, challenge: b.challenge, issuer: b.issuer, smtRoot: b.smt_root, circuit: b.circuit, proof: b.proof });

describe("likes with real proofs, from the challenge to the table of likes", () => {
  let worker: TestWorker;
  before(async () => {
    // The G2 card likes one face on two dates, and no face twice on one: the limit of a day at 1, the production site's.
    worker = await startWorker({ issuers: likeIssuers(), settings: { TEST_LIKE_DAILY_LIMIT: "1" } });
    const picture = await darkPicture();
    assert.equal(await worker.faces.setCategory("animals", "台灣的動物", 1, []), "done");
    for (const code of ["blue-magpie", "leopard-cat"]) {
      const listing = await worker.faces.list({ code, name: code, credit: "以 AI 繪製", creditUrl: "", ink: "light", shade: true, licence: "repository", political: false, designer: "official", series: null }, ["animals"], picture);
      assert.equal(listing.listed, true, code);
    }
    // MOICA publishes A (G2) and B (G3), both of 2026-12-10.
    worker.moica.serve("G2", crl("A-G2.crl"));
    worker.moica.serve("G3", crl("B-G3.crl"));
    await worker.setClock(new Date("2026-12-10T09:00:00+08:00"));
    assert.equal((await worker.runSchedule()).outcome, "ok");
  });
  after(() => worker.close());

  const send = async (body: Record<string, string>): Promise<[number, unknown]> => {
    const res = await worker.fetch("/api/v1/likes", { method: "POST", body: JSON.stringify(body) });
    return [res.status, await res.json()];
  };
  /** Sets the clock to the like's, has the back end issue the challenge it was made for, and sends it. */
  const sendAt = async (l: RealLike): Promise<[number, unknown]> => {
    await worker.setClock(new Date(l.at));
    assert.equal(await worker.issueChallenge(l.random), l.body.challenge);
    return send(l.body);
  };

  test("the like the proof was made for is kept, of a card that has no record; with another face's like scope, another scoped ID or another challenge the same proof is `proof`", async () => {
    const first = likeOf("G2", "blue-magpie", "2026-12-10");
    const other = likeOf("G2", "leopard-cat", "2026-12-10");
    assert.equal(first.body.scope_string, BLUE);
    await worker.setClock(new Date(first.at));
    assert.equal(await worker.issueChallenge(first.random), first.body.challenge);
    assert.deepEqual(await send({ ...first.body, scope_string: LEOPARD }), [400, { error: "proof" }], "the like scope of another face");
    assert.deepEqual(await send({ ...first.body, scope_string: LEOPARD, scoped_id: other.body.scoped_id }), [400, { error: "proof" }], "the like scope of another face with the card's scoped ID there");
    assert.deepEqual(await send({ ...first.body, scoped_id: likeOf("G3", "blue-magpie", "2026-12-10").body.scoped_id }), [400, { error: "proof" }], "another card's scoped ID");
    assert.deepEqual(await send({ ...first.body, challenge: await worker.issueChallenge() }), [400, { error: "proof" }], "another challenge");
    assert.deepEqual(await worker.proofLog.likes(), []);

    assert.deepEqual(await send(first.body), [201, {}]);
    assert.deepEqual((await worker.proofLog.likes()).map((r) => r.line), [likeLine(fieldsOf(first.body))]);
    // The proof log has nothing of this card: not under its scoped ID of the like scope, and the back end knows no other of it.
    assert.equal((await cardState(worker, first.body.scoped_id)).last_card_proof, null);
  });

  test("the same card likes another face: kept, and its scoped ID there is another, so the two rows have nothing in common that says they are one card's", async () => {
    const [first, second] = [likeOf("G2", "blue-magpie", "2026-12-10"), likeOf("G2", "leopard-cat", "2026-12-10")];
    assert.deepEqual(await sendAt(second), [201, {}]);
    const rows = await worker.proofLog.likes();
    assert.deepEqual(rows.map((r) => [r.scope_string, r.scoped_id, r.n]), [[BLUE, first.body.scoped_id, 1], [LEOPARD, second.body.scoped_id, 1]]);
    assert.notEqual(first.body.scoped_id, second.body.scoped_id);
    assert.notEqual(first.body.challenge, second.body.challenge);
    assert.notEqual(first.body.proof, second.body.proof);
  });

  test("another card, of the other issuer key and circuit, likes the first face: kept under a scoped ID of its own", async () => {
    const third = likeOf("G3", "blue-magpie", "2026-12-10");
    assert.deepEqual(await sendAt(third), [201, {}]);
    assert.notEqual(third.body.scoped_id, likeOf("G2", "blue-magpie", "2026-12-10").body.scoped_id);
  });

  test("the first card likes the first face again with the next date's challenge: kept, as the second of its scoped ID there, which is the same as the day before", async () => {
    const [first, again] = [likeOf("G2", "blue-magpie", "2026-12-10"), likeOf("G2", "blue-magpie", "2026-12-11")];
    assert.equal(again.body.scoped_id, first.body.scoped_id);
    assert.deepEqual(await sendAt(again), [201, {}]);
    const rows = (await worker.proofLog.likes()).filter((r) => r.scoped_id === first.body.scoped_id);
    assert.deepEqual(rows.map((r) => [r.scope_string, r.n, r.date, r.line]), [[BLUE, 1, "2026-12-10", likeLine(fieldsOf(first.body))], [BLUE, 2, "2026-12-11", likeLine(fieldsOf(again.body))]]);
  });

  test("what the proof is bound to is the like code: with the declaration code of the same scope string and challenge as the last public input, or one that begins with D in place of L, the like's proof does not verify", async () => {
    const like = fieldsOf(likeOf("G2", "blue-magpie", "2026-12-10").body);
    const statement = await likePublicInputsOf(like, likeIssuers());
    assert.ok(statement !== null);
    const proof = decodeProof(like.proof)!;
    assert.equal(await worker.verify(statement.circuit, proof, statement.inputs), true, "the statement the back end rebuilds, the like code it computed among it");
    // Packed, the first byte of the code is the lowest of the field element (spec/scope.md, "Packing").
    const code = new TextDecoder().decode(statement.inputs.at(-1)!.subarray(1).toReversed());
    assert.match(code, /^L[0-9A-Z]{30}$/);
    const withCode = (bytes: Uint8Array): Uint8Array[] => [...statement.inputs.slice(0, -1), fieldBytes(pack31(bytes))];
    for (const accounts of [[], [{ platform: "threads", username: "alice" }]]) {
      const declared = await declarationCode(like.scopeString, accounts, like.challenge);
      assert.equal(await worker.verify(statement.circuit, proof, withCode(declared)), false, `the declaration code of ${JSON.stringify(accounts)}`);
    }
    assert.equal(await worker.verify(statement.circuit, proof, withCode(asciiBytes(`D${code.slice(1)}`))), false, "the same code with D for L");
  });

  test("a proof whose card signed a declaration code in the like scope, with this Worker's issuer key and a root it takes: it verifies with that declaration code, and sent as a like it is `proof` and nothing is kept", async () => {
    const declared = likes.find((l) => l.declaration);
    assert.ok(declared !== undefined);
    const fields = fieldsOf(declared.body);
    const statement = await likePublicInputsOf(fields, likeIssuers());
    assert.ok(statement !== null);
    const proof = decodeProof(fields.proof)!;
    const code = await declarationCode(fields.scopeString, [], fields.challenge);
    assert.equal(await worker.verify(statement.circuit, proof, [...statement.inputs.slice(0, -1), fieldBytes(pack31(code))]), true, "with the declaration code the card signed");
    assert.equal(await worker.verify(statement.circuit, proof, statement.inputs), false, "with the like code the back end computes");
    const before = await worker.proofLog.likes();
    assert.deepEqual(await sendAt(declared), [400, { error: "proof" }]);
    assert.deepEqual(await worker.proofLog.likes(), before);
  });

  test("the proof of a card proof is not the proof of a like: sent as one, with its own scoped ID, issuer, root and circuit, it is `proof`; and a like's proof writes no record", async () => {
    // A proof that verifies as a record (test/records-real.test.ts), of another card and another issuer key than this
    // Worker has, so this alone does not show what the code does: the test above does, with a proof that verifies.
    const { body } = (JSON.parse(readFileSync(join(CARD_PROOF_TESTDATA, "card-proofs.json"), "utf8")) as { body: Record<string, string> }[])[0]!;
    const challenge = await worker.issueChallenge();
    assert.deepEqual(await send({ scope_string: BLUE, scoped_id: body.scoped_id!, challenge, issuer: body.issuer!, smt_root: body.smt_root!, circuit: body.circuit!, proof: body.proof! }), [400, { error: "proof" }]);
    // The proof log takes no like scope.
    const like = likeOf("G2", "blue-magpie", "2026-12-10").body;
    const res = await worker.fetch("/api/v1/records", { method: "POST", body: JSON.stringify({ ...like, accounts: [{ platform: "threads", username: "alice" }], challenge: await worker.issueChallenge() }) });
    assert.deepEqual([res.status, await res.json()], [400, { error: "scope" }]);
  });
});
