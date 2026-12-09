// Regenerate the Noir input maps from the published signed fixtures, then
// execute them against the frozen card circuits.
import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { noirCardProofInputs } from "./lib/inputs.mjs";
import { runNoir } from "./lib/run.mjs";

const { cases, issuers } = JSON.parse(readFileSync(new URL("../../spec/vectors/circuit-inputs.json", import.meta.url), "utf8"));
const bigint = (bytes) => BigInt(`0x${bytes.toString("hex")}`);
const hexInt = (hex) => bigint(Buffer.from(hex, "hex"));

/** The canonical DER lengths of the fixture certificate's three children. */
function derElement(bytes, start, tag) {
  assert.equal(bytes[start], tag);
  let pos = start + 2;
  let len = bytes[start + 1];
  if (len >= 0x80) {
    const width = len - 0x80;
    assert.ok(width > 0 && width <= 2);
    len = bytes.readUIntBE(pos, width);
    pos += width;
  }
  return { content: pos, end: pos + len };
}

for (const fixture of cases) {
  test(fixture.label, async () => {
    const der = Buffer.from(fixture.certificate, "hex");
    const cert = derElement(der, 0, 0x30);
    const tbs = derElement(der, cert.content, 0x30);
    const algorithm = derElement(der, tbs.end, 0x30);
    const signature = derElement(der, algorithm.end, 0x03);
    assert.equal(signature.end, der.length);
    assert.equal(der[signature.content], 0);
    const { modulus, modulus_bits } = issuers.find(i => i.issuer === fixture.issuer);
    const card = new X509Certificate(der).publicKey.export({ format: "jwk" });
    const path = fixture.path;
    const inputs = noirCardProofInputs({
      chain: {
        ca: { modulus: BigInt(modulus), bits: modulus_bits },
        tbs: der.subarray(cert.content, tbs.end),
        currentTime: fixture.current_time,
        signature: bigint(der.subarray(signature.content + 1)),
        smt: { root: BigInt(path.smt_root), siblings: path.smt_siblings.map(BigInt), oldKey: BigInt(path.smt_old_key), oldValue: BigInt(path.smt_old_value), isOld0: path.smt_is_old0 },
      },
      key: { modulus: bigint(Buffer.from(card.n, "base64url")), bits: 2048 },
      scope: Buffer.from(fixture.scope_string, "ascii"),
      code: Buffer.from(fixture.declaration_code, "ascii"),
      scopeSignature: hexInt(fixture.scope_signature),
      codeSignature: hexInt(fixture.declaration_code_signature),
    });
    const fixed = { ...fixture.inputs };
    for (const field of ["tbs", "scope", "declaration_code"]) fixed[field] = Array.from(Buffer.from(fixed[field], "hex"));
    const normalize = (map) => Object.fromEntries(Object.entries(map).map(([name, value]) => [name,
      Array.isArray(value) && typeof value[0] === "string" ? value.map(BigInt) : typeof value === "string" ? BigInt(value) : value,
    ]));
    assert.deepEqual(normalize(inputs), normalize(fixed));
    const result = await runNoir(fixture.circuit, inputs);
    assert.equal(result.ok, true, result.error);
    const { nullifier, scope_packed, declaration_code_packed } = result.returnValue;
    const actual = [...inputs.issuer_modulus, inputs.smt_root, inputs.current_time, nullifier, scope_packed, declaration_code_packed];
    assert.deepEqual(actual.map(BigInt), fixture.public_inputs.map(BigInt));
  });
}
