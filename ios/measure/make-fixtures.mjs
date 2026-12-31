import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { circuitRow, circuits, nativeProofFixture } from "../../web/test/fixtures/native-proof-randomness.mjs";

const out = process.argv[2];
assert.ok(out, "give an output directory");
for (const circuit of circuits) {
  const { publicInputs, ...fixture } = nativeProofFixture(circuit, { spartan: true });
  const row = circuitRow(fixture.issuer);
  assert.equal(publicInputs.length, row.publicInputCount);
  writeFileSync(join(out, `${fixture.issuer}.json`), JSON.stringify({ ...fixture, size: row.proofLength, circuitID: row.verificationKeySha256 }));
}
