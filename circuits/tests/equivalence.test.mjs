// The case-by-case comparison (ADR-0012): every case becomes a whole card
// proof, the case's part as the case says and the rest honest, and goes to
// both card proof circuits:
//
//   Noir    the frozen Noir card proof (noir/card_proof_rs2048, _rs4096)
//   circom  the circom card proof (card-proof/card_proof_rs2048, _rs4096)
//
// Both must agree with the expected accept / reject. The three intended
// differences (the scoped ID, the revocation tree's hash, the field) are in
// the values, not in the verdicts: each side gets the values its own
// specification computes, and an accepting side must output them. Writes the
// table to out/equivalence.md.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { buildCases, CODE, NOW, SCOPE } from "./cases.mjs";
import { buildTbs, serialOf, signWith, spkiOfModulus } from "./lib/cert.mjs";
import { cardCircomAvailable, circomCardInputs, pack31, poseidon7, runCardCircom, scopedIdV2 } from "./lib/circom.mjs";
import { chunkedHash, loadPoseidon2 } from "./lib/hashes.mjs";
import { chainCase, limbs, noirCardProofInputs } from "./lib/inputs.mjs";
import { ROOT, runNoir } from "./lib/run.mjs";
import { Smt } from "./lib/smt.mjs";

const { cases, ca, user } = buildCases();
const rows = [];
let poseidon2;
before(async () => {
  poseidon2 = await loadPoseidon2();
});

// runNoir and runCardCircom return "accept" or "reject" and throw on an
// executor error (tests/lib/run.mjs), so an executor error fails the case.
const verdict = (r) => (r === null ? "n/a" : r.verdict);
const pick = ({ verdict, layer }) => ({ verdict, layer });
const bitsOf = (c) => (c.kind === "chain4096" ? 4096 : 2048);

/**
 * The revocation proof of `serial` over `revoked`, as a tree over `hash`.
 * When the list holds the serial there is no such proof: the proof for the
 * list without it, under the root of the whole list.
 */
function revocationProof(hash, revoked, serial) {
  const tree = new Smt(hash.hash2, hash.hash3);
  for (const s of revoked) if (s !== serial) tree.insert(s);
  const proof = tree.proveAbsent(serial);
  if (revoked.includes(serial)) {
    tree.insert(serial);
    proof.root = tree.root();
  }
  return proof;
}

/**
 * The card's messages and signatures for a case: the case's own, the rest
 * honest. Both card proofs take a 31-byte message: a longer one is given as
 * its first 31 bytes, with the signature over the whole.
 */
function messages(c) {
  const own = c.message?.subarray(0, 31);
  if (c.kind === "scope") return { scope: own, scopeSignature: c.signature, shiftScope: c.shiftLimb, code: CODE };
  if (c.kind === "code") return { scope: SCOPE, code: own, codeSignature: c.signature, shiftCode: c.shiftLimb };
  return { scope: SCOPE, code: CODE };
}

/**
 * The two card proofs' inputs for a case, or null on a side where the case
 * cannot be put (see the case's note).
 */
function cardProofs(c) {
  if (c.kind === "link") return cardProofs({ ...c.chain, kind: "chain2048" });
  const msg = messages(c);
  if (msg.scope.length !== 31 || msg.code.length !== 31) return { noir: null, circom: null }; // the input is 31 bytes
  let chain = c;
  let key = c.cardKey ?? user;
  if (c.kind === "scope" || c.kind === "code") {
    // A key that is not 2048 bits long has no SPKI Node would export in the
    // pinned layout; write its modulus into the 256 bytes instead.
    key = c.key;
    chain = chainCase({ ca, tbs: buildTbs({ spki: key.bits === 2048 ? key.spki : spkiOfModulus(key.modulus) }), currentTime: NOW });
  }
  const serial = serialOf(chain.tbs);
  let circomSmt;
  if (c.revoked) {
    chain = { ...chain, smt: revocationProof(poseidon2, c.revoked, serial) };
    // A forged serial comes with its own proof of absence.
    circomSmt = revocationProof(poseidon7, c.revoked, c.serialNumber ?? serial);
  }
  const noir = noirCardProofInputs({ chain, key, ...msg });
  const circom = circomCardInputs(noir, { serial: c.serialNumber, smt: circomSmt });
  return { noir: c.noirNotApplicable ? null : noir, circom, bits: bitsOf(c), msg, key };
}

describe("the circom and the Noir card proof agree on every case", () => {
  cases.forEach((c) => {
    it(`${c.source}: ${c.expect ? "accepts" : "rejects"} ${c.title}`, async () => {
      const inputs = cardProofs(c);
      const bits = inputs.bits ?? bitsOf(c);
      const noir = inputs.noir === null ? null : await runNoir(`card_proof_rs${bits}`, inputs.noir);
      const circomRun = cardCircomAvailable(bits);
      const circom = inputs.circom === null || !circomRun ? null : await runCardCircom(bits, inputs.circom);
      const expected = c.expect ? "accept" : "reject";
      rows.push([c.source, c.title, expected, verdict(noir),
        inputs.circom !== null && !circomRun ? "not run" : verdict(circom), c.noirNotApplicable ?? c.note ?? ""]);

      if (noir !== null) assert.equal(verdict(noir), expected, noir.error);
      if (circom !== null) assert.equal(verdict(circom), expected, circom.error);

      // An accepting side outputs the values its own specification computes.
      // circom takes them as public inputs (circomCardInputs computed them),
      // so its accepting is the check; Noir returns them.
      if (noir?.ok) {
        const scopeSignature = inputs.noir.scope_signature.reduce((a, l, i) => a + (BigInt(l) << BigInt(120 * i)), 0n);
        assert.equal(BigInt(noir.returnValue.nullifier), chunkedHash(poseidon2, limbs(scopeSignature, 120, 18)));
        assert.equal(BigInt(noir.returnValue.scope_packed), pack31(inputs.msg.scope));
        assert.equal(BigInt(noir.returnValue.declaration_code_packed), pack31(inputs.msg.code));
      }
    });
  });

  it("each side's revocation root is its own hash's", () => {
    const c = cases.find((x) => x.revoked && x.serialNumber === undefined);
    const serial = serialOf(c.tbs);
    const noir = revocationProof(poseidon2, c.revoked, serial).root;
    const circom = revocationProof(poseidon7, c.revoked, serial).root;
    assert.notEqual(noir, circom);
    assert.equal(BigInt(cardProofs(c).circom.smt_root), circom);
    assert.equal(BigInt(cardProofs(c).noir.smt_root), noir);
  });

  it("the honest card's scoped IDs: Poseidon2 for Noir, the v2 SHA-256 for circom", async () => {
    const signature = signWith(user, SCOPE);
    const { noir, circom } = cardProofs(cases.find((x) => x.kind === "link"));
    assert.equal(BigInt(circom.nullifier), scopedIdV2(signature));
    const r = await runNoir("card_proof_rs2048", noir);
    assert.equal(BigInt(r.returnValue.nullifier), chunkedHash(poseidon2, limbs(signature, 120, 18)));
  });

  it("an input the circuit cannot hold is a reject at the ABI on both sides, not an executor error", async () => {
    const { noir, circom } = cardProofs(cases.find((x) => x.kind === "link"));
    const { scope, ...noScope } = noir;
    assert.deepEqual(pick(await runNoir("card_proof_rs2048", noScope)), { verdict: "reject", layer: "abi" });
    if (!cardCircomAvailable(2048)) return;
    const { nullifier, ...noNullifier } = circom;
    assert.deepEqual(pick(await runCardCircom(2048, noNullifier)), { verdict: "reject", layer: "abi" });
  });

  // circom takes the scoped ID as a public input; that it accepts the one
  // its specification computes shows nothing unless it rejects another.
  for (const bits of [2048, 4096]) {
    it(`circom ${bits}: the honest card with its scoped ID is accepted, with another scoped ID rejected`, { skip: !cardCircomAvailable(bits) && "no CARD_PROOF_BUILD" }, async () => {
      const honest = cases.find((x) => x.kind === (bits === 2048 ? "link" : "chain4096") && x.expect && !x.revoked);
      const { circom } = cardProofs(honest);
      assert.equal((await runCardCircom(bits, circom)).verdict, "accept");
      // Another value in the v2 range: the scoped ID of another signature.
      const other = scopedIdV2(signWith(user, CODE));
      assert.notEqual(other, BigInt(circom.nullifier));
      assert.equal((await runCardCircom(bits, { ...circom, nullifier: other.toString() })).verdict, "reject");
    });
  }

  after(() => {
    // worker/test/workflows.test.ts reads results/equivalence.md by this layout (the third line
    // "<n> cases;", the circom column fifth): change one, change the other.
    const head = ["PSE test file", "case", "expected", "Noir", "circom", "note"];
    const line = (cells) => `| ${head.map((_, i) => cells[i] ?? "").join(" | ")} |`;
    const both = rows.filter((r) => r[3] !== "n/a" && !["n/a", "not run"].includes(r[4]));
    const unexpected = rows.filter((r) => [r[3], r[4]].some((v) => !["n/a", "not run", r[2]].includes(v)));
    const text = [
      "# Case-by-case comparison",
      "",
      `${rows.length} cases; ${both.length} run on both sides, ${unexpected.length} with a verdict other than the expected one.`,
      "",
      "Each case is made into a whole card proof (its own part as the case says, the rest honest)",
      "and given to both card proof circuits, the same bytes on both sides:",
      "",
      "- `Noir`: the frozen Noir card proof (`noir/card_proof_rs2048`, `noir/card_proof_rs4096`).",
      "- `circom`: the circom card proof (`card-proof/card_proof_rs2048`, `card-proof/card_proof_rs4096`).",
      "- `n/a`: the case cannot be put into that card proof (see note). `not run`: the circom",
      "  witness generators were not found (`CARD_PROOF_BUILD`).",
      "- `reject` is a constraint that fails, or a value the circuit's inputs cannot hold. An error",
      "  of the executor (noir_js, the witness generator) is not a verdict: it fails the comparison.",
      "",
      "\"Same behaviour\" (ADR-0012) is the same accept or reject. The three intended differences,",
      "the scoped ID, the revocation tree's hash and the field, are in the values each side is",
      "given and outputs, not in the verdicts: the Noir side gets and returns the Poseidon2 values",
      "over BN254's scalar field, the circom side the v2 SHA-256 scoped ID and the Poseidon x^7",
      "tree over Tom-256's scalar field, each computed outside the circuit from its specification.",
      "",
      line(head),
      line(head.map(() => "---")),
      ...rows.map(line),
      "",
    ].join("\n");
    mkdirSync(join(ROOT, "out"), { recursive: true });
    writeFileSync(join(ROOT, "out", "equivalence.md"), text);
  });
});
