// The same signed declaration and CRL from spec/vectors/ for both launches
// of a mobile prover. Nothing here requires a card, PIN or back end.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const vector = (name) => JSON.parse(readFileSync(new URL(`../../../spec/vectors/${name}.json`, import.meta.url), "utf8"));
const { cases, issuers: testIssuers } = vector("circuit-inputs");
const { crls } = vector("revocation-tree");
const { cases: declarations } = vector("declaration-code");
const b64 = (hex) => Buffer.from(hex.replace(/^0x/, ""), "hex").toString("base64");

export const circuits = ["card_proof_rs2048", "card_proof_rs4096"];

const spec = readFileSync(new URL("../../../spec/proof-verification.md", import.meta.url), "utf8");

// Rows are appended: the last row of this issuer is the one these sources build, whatever its name in the table.
// Read from the specification, not protocol/: the Android and iOS checks that run this do not watch protocol/.
export function circuitRow(issuer) {
  const row = [...spec.matchAll(new RegExp(`^\\| \`(card_proof_\\w+)\` \\| \`${issuer}\` \\| (\\d+) \\| (\\d+) \\| \`([a-f0-9]{64})\` \\| \`[a-f0-9]{40}\` \\|$`, "gm"))].at(-1);
  assert.ok(row, `no verifier specification for ${issuer}`);
  return { name: row[1], publicInputCount: Number(row[2]), proofLength: Number(row[3]), verificationKeySha256: row[4] };
}

export function nativeProofFixture(circuit, { spartan = false } = {}) {
  const card = cases.find((c) => c.circuit === circuit && c.scope_string.startsWith("iamreal-test:"));
  assert.ok(card, `no test-log case for ${circuit}`);
  const declaration = declarations.find((d) => d.declaration_code === card.declaration_code && d.scope_string === card.scope_string);
  const { crl } = crls.find((c) => c.name === card.crl);
  const { issuer } = card;
  const challenge = declaration.challenge;
  const sha256 = createHash("sha256").update(Buffer.from(crl, "hex")).digest("hex");
  const publicInputs = spartan
    ? vector("circuit-inputs-circom").cases.find((c) => c.crl === card.crl).public_inputs
    : undefined;
  const root = (publicInputs?.at(-5) ?? card.path.smt_root).slice(2);
  const index = JSON.stringify({ issuer, crl_number: "1", sha256, root }) + "\n";
  return {
    circuit,
    issuer,
    issuers: JSON.stringify(testIssuers.map(({ issuer, modulus }) => ({ issuer, modulus: modulus.replace(/^0x/, "") }))),
    now: Date.parse(`${challenge.slice(0, 10)}T04:00:00Z`) / 1000,
    certificate: b64(card.certificate),
    crl: b64(crl),
    index,
    root,
    publicInputs,
    config: JSON.stringify({ crl_max_age_days: 7, platforms: [] }),
    accounts: JSON.stringify(declaration.accounts),
    challenge,
    scope_signature: b64(card.scope_signature),
    declaration_code_signature: b64(card.declaration_code_signature),
  };
}
