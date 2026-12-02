// Writes spec/vectors/like-inputs.json: test cards that signed a like scope
// string and a like code (spec/like.md), with what the circuit takes for
// the proof of each like. Run in web/:
//
//   node --experimental-strip-types test/generate/like-inputs.ts
//
// A like is made with the circuits and verification keys of a card proof
// (ADR-0042): the first message is the like scope string, the second the
// like code. Each run makes new test keys, so every certificate, CRL file
// and signature changes. The private keys are not kept.
//
// What is checked here, not only written: the circuits (circuits/*.json)
// accept every case's input map, and the public outputs they compute
// (nullifier, scope_packed, declaration_code_packed) equal the expected
// public inputs: the last is the like code, packed.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { Noir } from "@noir-lang/noir_js";
import { asciiBytes, hexOf } from "iamreal-protocol/bytes.ts";
import { currentTime } from "iamreal-protocol/challenge.ts";
import { parseDay } from "iamreal-protocol/date.ts";
import { likeCode } from "iamreal-protocol/like.ts";
import { type LikeLog, likeScopeOf } from "iamreal-protocol/like-scope.ts";
import { scopedId } from "iamreal-protocol/scoped-id.ts";
import { checkCertificate } from "../../src/certificate.ts";
import { buildWith } from "../../src/crl/build.ts";
import { usableCrl } from "../../src/crl/crl.ts";
import { checkAbsence } from "../../src/crl/tree.ts";
import { circuitInputs, circuitOf, expectedPublicInputs } from "../../src/prover/inputs.ts";
import { poseidon } from "../bb.ts";
import { makeCrl } from "../fixtures/crls.ts";
import { signWith } from "../fixtures/der-build.ts";
import { type World, makeWorld, randomSerials } from "../fixtures/world.ts";

const GENERATED_BY = "web/test/generate/like-inputs.ts";
const field = (x: bigint): string => "0x" + x.toString(16).padStart(64, "0");
const repo = (path: string): URL => new URL(`../../../${path}`, import.meta.url);

const p = await poseidon();
const hash2 = async (a: bigint, b: bigint): Promise<bigint> => p.hash2(a, b);
const hash3 = async (a: bigint, b: bigint, c: bigint): Promise<bigint> => p.hash3(a, b, c);

const day = parseDay("2026-12-10")!;
const thisUpdate = new Date("2026-12-09T16:30:00Z");
// The example challenge of spec/like.md and spec/vectors/like.json.
const challenge = "2026-12-10.000G40R40M30E209185GR38E1W";

const g3 = await makeWorld({ issuer: "G3" });
const g2 = await makeWorld({ issuer: "G2", name: "測試用戶之二" });
const issuers = (["G2", "G3"] as const).map((name) => ({ issuer: name, modulus_bits: g3.issuerKeys[name].bits, modulus: "0x" + g3.issuerKeys[name].modulus.toString(16) }));

async function likeCase(label: string, world: World, likeLog: LikeLog, face: string, crlNumber: bigint) {
  const issuerKey = world.issuerKeys[world.issuer];
  const crlDer = await makeCrl({ issuer: issuerKey, serials: randomSerials(200, crlNumber), crlNumber, thisUpdate });
  const crl = await usableCrl(crlDer, issuerKey.publicKey, issuerKey.bits);
  const checked = await checkCertificate(world.signingCert, day, world.issuers);
  assert.equal(checked.ok, true);
  if (!checked.ok) throw new Error(`${label}: the certificate does not pass`);
  const cert = checked.cert;
  const built = await buildWith([p.runner()], crl.keys, crl.count, cert.serial);
  assert.equal(built.inTree, false, label);
  if (built.inTree) throw new Error(`${label}: the card is revoked`);
  const tree = built.proof;
  assert.equal(await checkAbsence(tree, cert.serial, hash2, hash3), true);

  const scopeString = likeScopeOf(likeLog, face);
  const scope = asciiBytes(scopeString);
  const code = await likeCode(scopeString, challenge);
  const scopeSignature = await signWith(world.card, scope);
  const likeCodeSignature = await signWith(world.card, code);
  const ct = currentTime(day);
  const inputs = circuitInputs({ cert, tree, currentTime: ct, scope, scopeSignature, declarationCode: code, declarationCodeSignature: likeCodeSignature });
  const id = await scopedId(scopeSignature, hash2);
  const expected = expectedPublicInputs(cert, tree.root, ct, id, scope, code);
  const circuit = circuitOf(cert);

  // The circuit accepts the map, and computes the same public outputs.
  const compiled = JSON.parse(readFileSync(new URL(`../../circuits/${circuit}.json`, import.meta.url), "utf8"));
  const { returnValue } = await new Noir(compiled).execute(inputs as Parameters<Noir["execute"]>[0]);
  const out = returnValue as { nullifier: string; scope_packed: string; declaration_code_packed: string };
  assert.deepEqual([out.nullifier, out.scope_packed, out.declaration_code_packed].map((x) => BigInt(x)), expected.slice(-3));

  return {
    label,
    like_log: likeLog,
    issuer: cert.issuer.name,
    circuit,
    certificate: hexOf(world.signingCert),
    crl: hexOf(crlDer),
    smt_root: field(tree.root),
    current_time: Number(ct),
    scope_string: scopeString,
    challenge,
    scope_signature: hexOf(scopeSignature),
    like_code: new TextDecoder().decode(code),
    like_code_signature: hexOf(likeCodeSignature),
    public_inputs: expected.map(field),
  };
}

const vectors = {
  spec: "like-inputs",
  status: "draft",
  note:
    "Each case: a certificate (DER, hex) issued by one of `issuers` (test keys, not MOICA's; exponent 65537), a CRL (DER, hex) of that issuer dated the day of `challenge` that does not list it, with `smt_root` the root of its tree, " +
    "and the card's signatures (hex) over the like scope string and the like code of `scope_string` and `challenge` (spec/like.md); " +
    "`public_inputs` are the public inputs the proof of the like must carry, in order: as for a card proof (circuit-inputs.json), with the like scope string as `scope_packed` and the like code as `declaration_code_packed`. " +
    "The circuits in web/circuits/ accept every case.",
  issuers,
  generated_by: GENERATED_BY,
  cases: [
    await likeCase("G3 certificate (card_proof_rs4096), a test like log, the longest face ID", g3, "test", "blue-magpie", 2026120900n),
    await likeCase("G2 certificate (card_proof_rs2048), a production like log", g2, "production", "leopard-cat", 2026120901n),
  ],
};

writeFileSync(repo("spec/vectors/like-inputs.json"), JSON.stringify(vectors, null, 2) + "\n");
console.log("wrote spec/vectors/like-inputs.json");
