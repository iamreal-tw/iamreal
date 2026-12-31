// Writes the subjectAltName cases of card-proof.jsonl (ADR-0011) to stdout.
// The keys are made on the spot, so a second run gives other bytes for the
// same cases; the file keeps the run that was checked in.
//
//   node tests/vectors/make-subject-alt-name.mjs >> tests/vectors/card-proof.jsonl
import {
  CERT_POLICIES, buildTbs, cardHolderRank, makeKey, name, rfc822Name, subjectAltName, subjectDirectoryAttributes,
  subjectOfLength, tlv, truncate,
} from "../lib/cert.mjs";
import { circomCardInputs } from "../lib/circom.mjs";
import { MAX_TBS_LEN, chainCase, noirCardProofInputs } from "../lib/inputs.mjs";

const issuers = { 2048: makeKey(2048), 4096: makeKey(4096) };
const card = makeKey(2048);
const scope = Buffer.from("iamreal test scope".padEnd(31, "."), "ascii");
const code = Buffer.from("A".padEnd(31, "7"), "ascii");
const SDA = subjectDirectoryAttributes();
const EMAIL = "alice@example.com";
const email = (n) => EMAIL.padStart(n, "a").slice(-n);

function emit(id, bits, expected, tbs, reason) {
  if (tbs.length > MAX_TBS_LEN) throw new Error(`${id}: TBS of ${tbs.length} bytes`);
  const chain = chainCase({ ca: issuers[bits], tbs, currentTime: 270101000000n });
  const inputs = circomCardInputs(noirCardProofInputs({ chain, key: card, scope, code }));
  inputs.tbs = Buffer.from(inputs.tbs.map(Number)).toString("hex");
  const verdict = expected === "accept" ? { expected } : { expected, layer: "constraint", reason };
  console.log(JSON.stringify({ id: `subjectAltName: ${id}`, bits, ...verdict, inputs }));
}

const tbsWith = (holderExtensions, more = {}) => buildTbs({ spki: card.spki, holderExtensions, ...more });
const named = (extension, attributes = SDA) => tbsWith([CERT_POLICIES, extension, attributes]);
// The largest offset the walk can reach: a 20-byte serial, an issuer name of
// 127 bytes and a subject of 255.
const farthest = { serial: Buffer.alloc(20, 0x5a), issuer: name("Test CA", [85]), subject: subjectOfLength(255) };
if (farthest.issuer.length !== 129) throw new Error("issuer length");

for (const n of [1, 21, 116]) emit(`an e-mail address of ${n} byte${n > 1 ? "s" : ""}`, 2048, "accept", named(subjectAltName(email(n))));
emit("an e-mail address of 21 bytes, 4096-bit issuer key", 4096, "accept", named(subjectAltName(email(21))));
for (const bits of [2048, 4096]) {
  emit(`an e-mail address of 116 bytes at the largest offset, ${bits}-bit issuer key`, bits, "accept",
    tbsWith([CERT_POLICIES, subjectAltName(email(116)), SDA], farthest));
  emit(`no subjectAltName at the largest offset, ${bits}-bit issuer key`, bits, "accept", tbsWith([CERT_POLICIES, SDA], farthest));
}

const good = subjectAltName(email(21));
const patched = (at, value) => {
  const copy = Buffer.from(good);
  copy[at] = value;
  return copy;
};
const reject = (id, tbs, reason, bits = 2048) => emit(id, bits, "reject", tbs, reason);
reject("another OID (issuerAltName, 2.5.29.18)", named(patched(6, 0x12)), "the extension after certificatePolicies is neither subjectAltName nor subjectDirectoryAttributes");
reject("marked critical", named(subjectAltName(email(21), { critical: true })), "subjectAltName must not be critical");
reject("marked critical, 4096-bit issuer key", named(subjectAltName(email(21), { critical: true })), "subjectAltName must not be critical", 4096);
reject("two rfc822Names", named(subjectAltName(null, { names: Buffer.concat([rfc822Name(email(10)), rfc822Name(email(9))]) })), "GeneralNames must hold exactly one name");
reject("a dNSName", named(subjectAltName(null, { names: Buffer.concat([Buffer.from([0x82, 21]), Buffer.from(email(21))]) })), "the name must be an rfc822Name");
for (const [layer, at] of [["Extension", 1], ["OCTET STRING", 8], ["GeneralNames", 10], ["rfc822Name", 12]]) {
  reject(`the ${layer} length one more than its content`, named(patched(at, good[at] + 1)), "the four lengths must agree");
  reject(`the ${layer} length one less than its content`, named(patched(at, good[at] - 1)), "the four lengths must agree");
}
reject("an empty e-mail address", named(subjectAltName("")), "the e-mail address must be 1 to 116 bytes");
reject("an e-mail address of 117 bytes", named(subjectAltName(email(117))), "the e-mail address must be 1 to 116 bytes");
{
  // 117 bytes with the Extension and OCTET STRING lengths in the two-byte form.
  const names = tlv(0x30, rfc822Name(email(117)));
  const content = Buffer.concat([Buffer.from("0603551d11", "hex"), Buffer.from([0x04, 0x81, names.length]), names]);
  reject("an e-mail address of 117 bytes, with lengths in two bytes", named(Buffer.concat([Buffer.from([0x30, 0x81, content.length]), content])), "every length must take one byte");
  // Minimal DER for 121 bytes: the extension's own length takes two bytes.
  reject("an e-mail address of 121 bytes", named(subjectAltName(email(121))), "the e-mail address must be 1 to 116 bytes");
}
// The OID's last byte makes it a subjectAltName for the walk; the bytes around it are pinned too.
reject("another OID ending in 11 (2.5.30.17)", named(patched(5, 0x1e)), "the OID must be subjectAltName's");
reject("GeneralNames with a SET tag", named(patched(9, 0x31)), "GeneralNames must be a SEQUENCE");
// DER cannot write these: a length of 128 or more takes two bytes. Every
// length in one byte, as the 13 pinned bytes have them, leaves only the range
// of the e-mail address's length to reject them.
for (const n of [117, 244, 245]) {
  const head = [0x30, n + 11, 0x06, 0x03, 0x55, 0x1d, 0x11, 0x04, n + 4, 0x30, n + 2, 0x81, n].map((byte) => byte & 0xff);
  reject(`an e-mail address of ${n} bytes with every length in one byte`, named(Buffer.concat([Buffer.from(head), Buffer.from(email(n))])), "the e-mail address must be 1 to 116 bytes");
}
reject("an alien-resident certificate", named(good, subjectDirectoryAttributes("1234", [], false, 0x09)), "subjectType must be citizen");
reject("cardHolderRank = secondary", named(good, subjectDirectoryAttributes("1234", [cardHolderRank("secondary")])), "a primary card has no cardHolderRank");
reject("cardHolderRank = mobile", named(good, subjectDirectoryAttributes("1234", [cardHolderRank("mobile")])), "a primary card has no cardHolderRank");
reject("two subjectAltNames", tbsWith([CERT_POLICIES, good, good, SDA]), "at most one subjectAltName");
reject("before certificatePolicies", tbsWith([good, CERT_POLICIES, SDA]), "subjectAltName comes after certificatePolicies");
reject("no subjectDirectoryAttributes after it", tbsWith([CERT_POLICIES, good]), "subjectDirectoryAttributes must follow");
{
  const tbs = named(good);
  const end = tbs.indexOf(SDA) + SDA.length;
  reject("a TBS truncated before the last byte of subjectDirectoryAttributes", truncate(tbs, end - 1), "the bytes read must be signed");
}
