import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { circuits, nativeProofFixture } from "../../web/test/fixtures/native-proof-randomness.mjs";

const out = process.argv[2];
assert.ok(out, "give an output directory");
const spec = readFileSync(new URL("../../spec/proof-verification.md", import.meta.url), "utf8");
mkdirSync(out, { recursive: true });
for (const circuit of circuits) {
  const row = spec.split("\n").find(line => line.startsWith(`| \`${circuit}\` |`));
  assert.ok(row, `no verifier specification for ${circuit}`);
  const [, , , count, size, circuitID] = row.split("|").map(value => value.trim().replaceAll("`", ""));
  const { publicInputs, ...fixture } = nativeProofFixture(circuit, { spartan: true });
  assert.equal(publicInputs.length, Number(count));
  assert.match(circuitID, /^[0-9a-f]{64}$/);
  writeFileSync(join(out, `${fixture.issuer}.json`), JSON.stringify({ ...fixture, circuitID, size: Number(size) }));
}
