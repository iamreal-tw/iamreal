// ADR-0012: a change of circuit must not change anyone's scoped ID. For the
// public test card of each issuer, the circuit the table's earlier row was
// built from and the circuit of these sources accept the same scoped ID, the
// one spec/scoped-id.md gives, and no other.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadCardCircom, runCardCircom, scopedIdV2, verdictOf } from "./lib/circom.mjs";
import { compileAt, previousCommit } from "./lib/previous-circuit.mjs";
import { ROOT } from "./lib/run.mjs";

const BUILD = process.env.CARD_PROOF_BUILD;
const fromLimbs = (limbs) => limbs.reduce((sum, limb, i) => sum + (BigInt(limb) << BigInt(120 * i)), 0n);

/** The witness input of a public test card, as the rebuild proves it (card-proof/fixture.py). */
function testCard(name) {
  const directory = mkdtempSync(join(tmpdir(), "test-card-"));
  process.on("exit", () => rmSync(directory, { recursive: true, force: true }));
  execFileSync("python3", [join(ROOT, "card-proof/fixture.py"), name, directory]);
  return JSON.parse(readFileSync(join(directory, "input.json"), "utf8"));
}

describe("the scoped ID of a test card does not change with the circuit", () => {
  for (const [issuer, bits] of [["G2", 2048], ["G3", 4096]]) {
    it(`${issuer}: the earlier row's circuit and this one accept the scoped ID of spec/scoped-id.md, and no other`, async () => {
      assert.ok(BUILD, "set CARD_PROOF_BUILD to the output of card-proof/rebuild.sh");
      const inputs = testCard(`${issuer.toLowerCase()}-empty`);
      // fixture.py has checked this value against spec/vectors/scoped-id.json.
      assert.equal(BigInt(inputs.nullifier), scopedIdV2(fromLimbs(inputs.scope_signature)));
      const other = { ...inputs, nullifier: (BigInt(inputs.nullifier) ^ 1n).toString() };

      const previous = await loadCardCircom(compileAt(previousCommit(issuer), bits, BUILD), bits);
      assert.equal((await verdictOf(previous, inputs)).verdict, "accept", "the earlier circuit, the scoped ID");
      assert.equal((await verdictOf(previous, other)).verdict, "reject", "the earlier circuit, another value");
      assert.equal((await runCardCircom(bits, inputs)).verdict, "accept", "this circuit, the scoped ID");
      assert.equal((await runCardCircom(bits, other)).verdict, "reject", "this circuit, another value");
    });
  }
});
