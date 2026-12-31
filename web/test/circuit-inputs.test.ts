// The circuit's inputs and the public inputs the device expects
// (spec/circuit-inputs.md) against spec/vectors/circuit-inputs.json.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { asciiBytes, bytesOfHex } from "iamreal-protocol/bytes.ts";
import { dayOf } from "iamreal-protocol/date.ts";
import { scopedId } from "iamreal-protocol/scoped-id.ts";
import { checkCertificate } from "../src/certificate.ts";
import type { IssuerKey } from "../src/issuers.ts";
import { CIRCUITS } from "../src/prover/artifacts.ts";
import { circuitInputs, circuitOf, expectedPublicInputs } from "../src/prover/inputs.ts";
import { vectors } from "./vectors.ts";

/** The Taiwan date of a `current_time` (YYMMDD155959). */
function dayOfCurrentTime(t: number): number {
  const s = String(t);
  return dayOf(2000 + Number(s.slice(0, 2)), Number(s.slice(2, 4)), Number(s.slice(4, 6)));
}

describe("circuit-inputs.json", async () => {
  const v = vectors("circuit-inputs.json");
  const publicVectors = vectors("circuit-inputs-circom.json").cases;
  const pathVectors = vectors("revocation-tree-poseidon7.json").cases;
  const issuers: IssuerKey[] = v.issuers.map((i: { issuer: "G2" | "G3"; modulus_bits: 2048 | 4096; modulus: string }) => ({
    name: i.issuer,
    modulus: BigInt(i.modulus),
    bits: i.modulus_bits,
  }));

  test("there are cases for both circuits", () => {
    assert.deepEqual(new Set(v.cases.map((c: { circuit: string }) => c.circuit)), new Set(["card_proof_rs2048", "card_proof_rs4096"]));
  });

  for (const c of v.cases) {
    test(c.label, async () => {
      const checked = await checkCertificate(bytesOfHex(c.certificate), dayOfCurrentTime(c.current_time), issuers);
      assert.equal(checked.ok, true);
      if (!checked.ok) return;
      const cert = checked.cert;
      assert.equal(cert.issuer.name, c.issuer);
      // The vector names the circom source, which keeps its name when the issuer gets a new row of the circuit table.
      assert.equal(CIRCUITS[circuitOf(cert)].path.split("/").at(-1), `${c.circuit}.wasm`);

      const scope = asciiBytes(c.scope_string);
      const code = asciiBytes(c.declaration_code);
      const scopeSignature = bytesOfHex(c.scope_signature);
      const path = pathVectors.find((x: { crl: string; serial: string; in_tree: boolean }) => x.crl === c.crl && BigInt(x.serial) === cert.serial && !x.in_tree).path;
      const tree = {
        root: BigInt(path.smt_root),
        siblings: path.smt_siblings.map((x: string) => BigInt(x)),
        isOld0: path.smt_is_old0,
        oldKey: BigInt(path.smt_old_key),
        oldValue: BigInt(path.smt_old_value),
      };
      const inputs = circuitInputs({
        cert,
        tree,
        currentTime: BigInt(c.current_time),
        scope,
        scopeSignature,
        scopedId: await scopedId(scopeSignature),
        declarationCode: code,
        declarationCodeSignature: bytesOfHex(c.declaration_code_signature),
      });
      const publicInputs = publicVectors.find((x: { crl: string }) => x.crl === c.crl).public_inputs.map((x: string) => BigInt(x));

      const id = await scopedId(scopeSignature);
      const expected = expectedPublicInputs(cert, tree.root, BigInt(c.current_time), id, scope, code);
      assert.deepEqual(expected, publicInputs);
      assert.equal(inputs.nullifier, String(id));
      assert.equal(inputs.serial, String(cert.serial));
      assert.equal(inputs.scope_packed, String(publicInputs.at(-2)));
      assert.equal(inputs.declaration_code_packed, String(publicInputs.at(-1)));
      assert.equal(inputs.smt_root, String(tree.root));
    });
  }
});
