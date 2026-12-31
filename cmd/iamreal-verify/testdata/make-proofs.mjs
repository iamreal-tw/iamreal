// Prove the fixture records from either Go generator with the project's
// browser reactor. Fixed, public blinding randomness is supplied only to
// this process's WASI instance, which sees synthetic inputs exclusively.
import assert from "node:assert/strict";
import { proveFixtures } from "./spartan-fixture.mjs";
import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildTbs, serialOf } from "../../../circuits/tests/lib/cert.mjs";
import { circomCardInputs, poseidon7 } from "../../../circuits/tests/lib/circom.mjs";
import { chainCase, noirCardProofInputs } from "../../../circuits/tests/lib/inputs.mjs";
import { Smt } from "../../../circuits/tests/lib/smt.mjs";

const args = process.argv.slice(2);
if (args.length !== 3) throw new Error("usage: node --experimental-strip-types make-proofs.mjs BUILD REACTOR WORK");
const [build, reactor, work] = args.map((p) => resolve(p));
const input = JSON.parse(readFileSync(join(work, "input.json"), "utf8"));
const prove = await proveFixtures(build, reactor);

// The declaration code of spec/declaration-code.md: the version tag, the
// scope string, one line platform:username per account in the order of the
// list, and the challenge. Written here: circuits/ computes no declaration
// code (its tests read the answers of spec/vectors/declaration-code.json).
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function declarationCode({ scopeString, accounts, challenge }) {
  const commitments = accounts.map(({ platform, username, salt }) => {
    const c = createHash("sha256").update(`iamreal-account-v1\n${platform}:${username}\n${salt}`).digest("hex");
    return `${platform}:${c}`;
  });
  const lines = ["iamreal-declaration-v1", scopeString, ...commitments, challenge];
  const digest = createHash("sha256").update(lines.join("\n"), "utf8").digest();
  let bits = "";
  for (const b of digest) bits += b.toString(2).padStart(8, "0");
  bits = bits.padEnd(Math.ceil(bits.length / 5) * 5, "0");
  let out = "";
  for (let i = 0; i < bits.length; i += 5) out += CROCKFORD[parseInt(bits.slice(i, i + 5), 2)];
  return Buffer.from("D" + out.slice(0, 30), "ascii");
}

function rsaKey(pem) {
  const privateKey = createPrivateKey(pem);
  const publicKey = createPublicKey(privateKey);
  const modulus = BigInt("0x" + Buffer.from(publicKey.export({ format: "jwk" }).n, "base64url").toString("hex"));
  return { privateKey, modulus, bits: publicKey.asymmetricKeyDetails.modulusLength, spki: publicKey.export({ format: "der", type: "spki" }) };
}

const records = [];
for (const [i, record] of input.records.entries()) {
  const ca = rsaKey(input.issuers[record.issuer].key_pem);
  const card = input.cards[record.issuer];
  const key = rsaKey(card.key_pem);
  const serial = Buffer.from(card.serial, "hex");
  const tbs = buildTbs({ spki: key.spki, serial, notBefore: "260101000000Z", notAfter: "310101155959Z" });
  assert.equal(serialOf(tbs), BigInt("0x" + card.serial));
  const tree = new Smt(poseidon7.hash2, poseidon7.hash3);
  for (const revoked of record.revoked) tree.insert(BigInt("0x" + revoked));
  const smt = tree.proveAbsent(serialOf(tbs));
  const code = declarationCode({ scopeString: input.scope, accounts: record.accounts, challenge: record.challenge });
  // Last second of the Taiwan date, as the circuit encodes it in UTC.
  const currentTime = BigInt(record.challenge.slice(2, 10).replaceAll("-", "") + "155959");
  const signals = circomCardInputs(noirCardProofInputs({
    chain: chainCase({ ca, tbs, currentTime, smt }),
    key,
    scope: Buffer.from(input.scope, "ascii"),
    code,
  }), { smt });
  const seed = createHash("sha256").update("iamreal/test-fixture-proof/v1\0")
    .update(JSON.stringify({ index: i + 1, signals, challenge: record.challenge })).digest();
  // A record of an earlier row keeps its published proof: the generator has it.
  if (record.prove) writeFileSync(join(work, `record-${i + 1}.proof`), await prove(ca.bits, signals, seed));
  records.push({
    smt_root: smt.root.toString(16).padStart(64, "0"),
    declaration_code: code.toString("ascii"),
    nullifier: BigInt(signals.nullifier).toString(16),
  });
  console.error(`record ${i + 1}/${input.records.length}: ${record.prove ? "proved" : "kept"}`);
}
writeFileSync(join(work, "output.json"), JSON.stringify({ records }) + "\n");
