// Public inputs reconstructed from normal test records must match the
// independent circuit-input vectors in spec/vectors/.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { recordLine, type RecordFields } from "iamreal-protocol/record.ts";
import { publicInputsOf, recordVerifies } from "../src/record-proof.ts";
import type { IssuerKey } from "../src/issuers.ts";
import { CIRCUITS } from "../src/circuits.ts";

const vectors = JSON.parse(readFileSync(new URL("../../spec/vectors/record-circom.json", import.meta.url), "utf8")) as {
  records: {
    readonly label: string;
    readonly scope_string: string;
    readonly scoped_id: string;
    readonly accounts: RecordFields["accounts"];
    readonly challenge: string;
    readonly issuer: string;
    readonly smt_root: string;
    readonly circuit: string;
    readonly proof: string;
    readonly proof_length: number;
    readonly public_inputs: string[];
  }[];
};
const issuerVectors = JSON.parse(readFileSync(new URL("../../spec/vectors/circuit-inputs.json", import.meta.url), "utf8")) as {
  issuers: { readonly issuer: IssuerKey["name"]; readonly modulus_bits: IssuerKey["bits"]; readonly modulus: string }[];
};
const issuers: IssuerKey[] = issuerVectors.issuers.map((key) => ({ name: key.issuer, bits: key.modulus_bits, modulus: key.modulus.slice(2) }));

test("G2 and G3 record fields rebuild the independent Tom-256 public inputs", async () => {
  for (const record of vectors.records) {
    const fields: RecordFields = {
      scopeString: record.scope_string,
      scopedId: record.scoped_id,
      accounts: record.accounts,
      challenge: record.challenge,
      issuer: record.issuer,
      smtRoot: record.smt_root,
      circuit: record.circuit,
      proof: record.proof,
    };
    const statement = await publicInputsOf(fields, issuers);
    assert.ok(statement, record.label);
    assert.deepEqual(statement.inputs.map((input) => Buffer.from(input).toString("hex")), record.public_inputs, record.label);
  }
});

test("Worker rejects a proof of the Noir length or an out-of-range Tom-256 input before verification", async () => {
  const record = vectors.records[0]!;
  const fields: RecordFields = {
    scopeString: record.scope_string,
    scopedId: record.scoped_id,
    accounts: record.accounts,
    challenge: record.challenge,
    issuer: record.issuer,
    smtRoot: record.smt_root,
    circuit: record.circuit,
    proof: Buffer.alloc(record.proof_length).toString("base64"),
  };
  assert.ok(Buffer.byteLength(recordLine({ seq: 1, ...fields })) <= 160 * 1024, "full-size proof record fits in the Worker request limit");
  let calls = 0;
  const verifier = { async verify() { calls++; return true; } };
  assert.equal(await recordVerifies({ ...fields, proof: Buffer.alloc(14656).toString("base64") }, issuers, verifier), false);
  assert.equal(await recordVerifies({ ...fields, issuer: "G3" }, issuers, verifier), false);
  assert.equal(await recordVerifies({ ...fields, smtRoot: "ffffffff00000001000000000000000000000000ffffffffffffffffffffffff" }, issuers, verifier), false);
  for (const { verificationKeySha256 } of Object.values(CIRCUITS)) {
    assert.equal(await recordVerifies({ ...fields, circuit: verificationKeySha256 }, issuers, verifier), false);
  }
  assert.equal(calls, 0);
  assert.equal(await recordVerifies(fields, issuers, verifier), true);
  assert.equal(calls, 1);
});
