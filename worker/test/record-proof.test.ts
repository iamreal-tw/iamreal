// The statement the Worker sends to the proof verifier (spec/proof-verification.md).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { hexOf } from "iamreal-protocol/bytes.ts";
import { CIRCUITS, CIRCUIT_NAMES } from "iamreal-protocol/circuits.ts";
import type { RecordFields } from "iamreal-protocol/record.ts";
import { scopedIdText } from "iamreal-protocol/scoped-id.ts";
import type { IssuerKey } from "../src/issuers.ts";
import { recordVerifies } from "../src/record-proof.ts";

const read = (file: string) => JSON.parse(readFileSync(new URL(`../../spec/vectors/${file}.json`, import.meta.url), "utf8"));

const fixture = read("circuit-inputs");
const issuers: IssuerKey[] = fixture.issuers.map((i: { issuer: IssuerKey["name"]; modulus_bits: IssuerKey["bits"]; modulus: string }) => ({
  name: i.issuer,
  bits: i.modulus_bits,
  modulus: i.modulus.slice(2),
}));

const lengths = { G2: 112459, G3: 113003 };

const proofOf = (length: number) => Buffer.alloc(length).toString("base64");

// Every row of an issuer proves the same statement: a record of an earlier row is verified as one of the last row is.
for (const vector of read("circuit-inputs-circom").cases as { crl: string; public_inputs: string[] }[]) for (const circuit of CIRCUIT_NAMES) {
  const card = fixture.cases.find((c: { crl: string }) => c.crl === vector.crl) as { issuer: keyof typeof lengths; scope_string: string };
  const { issuer, verificationKeySha256: digest } = CIRCUITS[circuit];
  if (issuer !== card.issuer) continue;
  const length = lengths[issuer];
  const scopeString = card.scope_string;
  const fields: RecordFields = {
    scopeString,
    scopedId: scopedIdText(BigInt(vector.public_inputs.at(-3)!)),
    accounts: scopeString.startsWith("iamreal-test:") ? [{ platform: "threads", username: "alice", salt: "000G40R40M30E209185GR38E1W" }] : [],
    challenge: "2026-11-16.000G40R40M30E209185GR38E1W",
    issuer: card.issuer,
    smtRoot: vector.public_inputs.at(-5)!.slice(2),
    circuit: digest,
    proof: proofOf(length),
  };

  test(`rebuilds the exact circom public inputs for ${vector.crl}, ${circuit}`, async () => {
    let calls = 0;
    assert.equal(await recordVerifies(fields, issuers, {
      async verify(name, proof, inputs) {
        calls++;
        assert.equal(name, circuit);
        assert.equal(proof.length, length);
        assert.deepEqual(inputs.map((bytes) => `0x${hexOf(bytes)}`), vector.public_inputs);
        return true;
      },
    }), true);
    assert.equal(calls, 1);
  });

  test(`refuses the wrong digest, issuer, proof length or root before verification for ${vector.crl}, ${circuit}`, async () => {
    const other = card.issuer === "G2" ? "G3" : "G2";
    const cases: Record<string, Partial<RecordFields>> = {
      "unlisted key": { circuit: "0".repeat(64) },
      "other issuer": { issuer: other },
      "other circuit's proof length": { proof: proofOf(lengths[other]) },
      "Noir proof length": { proof: proofOf(14656) },
      "noncanonical padding": { proof: fields.proof.slice(0, -1) },
      "root equal to the modulus": { smtRoot: "ffffffff00000001000000000000000000000000ffffffffffffffffffffffff" },
      "scoped ID equal to 2^248": { scopedId: "0".repeat(50) + "0G" },
    };
    for (const [name, edit] of Object.entries(cases)) {
      assert.equal(await recordVerifies({ ...fields, ...edit }, issuers, {
        async verify() { assert.fail(`the proof verifier was called for ${name}`); },
      }), false, name);
    }
  });
}
