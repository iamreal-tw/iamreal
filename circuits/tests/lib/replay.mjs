import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { cardCircomAvailable, runCardCircom } from "./circom.mjs";

/** Replay fixed card proof inputs with the built circom witness generators. */
export async function replayVectors(file) {
  for (const bits of [2048, 4096]) {
    assert.ok(cardCircomAvailable(bits), `missing G${bits === 2048 ? 2 : 3} witness generator: set CARD_PROOF_BUILD to the output of card-proof/rebuild.sh`);
  }

  const data = readFileSync(file);
  const lines = (file.pathname.endsWith(".gz") ? gunzipSync(data) : data).toString("utf8").trimEnd().split("\n");
  const ids = new Set();
  for (const line of lines) {
    const { id, bits, expected, layer, reason, inputs } = JSON.parse(line);
    assert.ok(typeof id === "string" && id && !ids.has(id), `missing or duplicate case ID: ${id}`);
    ids.add(id);
    assert.ok(bits === 2048 || bits === 4096, `${id}: unknown issuer key size`);
    assert.ok(expected === "accept" || expected === "reject", `${id}: invalid expected verdict`);
    if (expected === "reject") {
      assert.ok(layer === "abi" || layer === "constraint", `${id}: missing rejection layer`);
      assert.ok(typeof reason === "string" && reason, `${id}: missing rejection reason`);
    }

    // TBS bytes are stored in hex, including padding and any mutated tail.
    if (Object.hasOwn(inputs, "tbs")) {
      assert.match(inputs.tbs, /^(?:[0-9a-f]{2})*$/, `${id}: invalid TBS bytes`);
      inputs.tbs = Array.from(Buffer.from(inputs.tbs, "hex"), String);
    }
    const result = await runCardCircom(bits, inputs).catch((error) => {
      throw new Error(`${id}: ${error.message}`, { cause: error });
    });
    const context = [id, reason, result.error].filter(Boolean).join(": ");
    assert.equal(result.verdict, expected, context);
    assert.equal(result.layer, layer, context);
  }
  return ids.size;
}
