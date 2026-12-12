// Fresh, in-memory test PKI. Node's independent X509 implementation checks the fixture.
import { createHash, generateKeyPairSync, sign, X509Certificate } from "node:crypto";
import assert from "node:assert/strict";

function der(tag: number, ...parts: Buffer[]) {
  const bytes = Buffer.concat(parts);
  const n = bytes.length;
  const size = n < 128 ? [n] : n < 256 ? [129, n] : [130, n >> 8, n & 255];
  return Buffer.concat([Buffer.from([tag, ...size]), bytes]);
}
const hex = (s: string) => Buffer.from(s, "hex");
const seq = (...parts: Buffer[]) => der(48, ...parts);
const name = (cn: string) => seq(der(49, seq(hex("0603550403"), der(12, Buffer.from(cn)))));
const algorithm = hex("300a06082a8648ce3d040303");
const key = (namedCurve = "secp384r1") => generateKeyPairSync("ec", { namedCurve });
const root = key(), intermediate = key(), leaf = key("prime256v1");
type Options = { pathLen?: number; marker?: boolean; expired?: boolean; ca?: boolean; usage?: boolean; extra?: Buffer; issuer?: string };
function cert(subject: string, pair: typeof root, parent: string, signer: typeof root, options: Options = {}) {
  const isLeaf = subject === "Signing";
  const ca = options.ca ?? !isLeaf;
  const usage = options.usage ?? !isLeaf;
  const marker = isLeaf ? "2a864886f76364060b01" : "2a864886f76364060201";
  const extensions = seq(
    seq(hex("0603551d130101ff"), der(4, ca ? seq(hex("0101ff"),
      ...(options.pathLen === undefined ? [] : [der(2, Buffer.of(options.pathLen))])) : seq())),
    seq(hex("0603551d0f0101ff"), der(4, usage ? hex("03020106") : hex("03020780"))),
    ...(subject === "Root" || options.marker === false ? [] : [seq(der(6, hex(marker)), hex("04020500"))]),
    ...(options.extra ? [options.extra] : []),
  );
  const tbs = seq(hex("a003020102020101"), algorithm, name(options.issuer ?? parent),
    seq(der(23, Buffer.from("200101000000Z")), der(23, Buffer.from(options.expired ? "250101000000Z" : "390101000000Z"))),
    name(subject), pair.publicKey.export({ type: "spki", format: "der" }), der(163, extensions));
  return seq(tbs, algorithm, der(3, Buffer.of(0), sign("sha384", tbs, signer.privateKey))).toString("base64");
}
export const signingCert = (opts?: Options) => cert("Signing", leaf, "WWDR", intermediate, opts);
export const issuerCert = (opts?: Options) => cert("WWDR", intermediate, "Root", root, opts);
export const rootCert = (pathLen: number) => cert("Root", root, "Root", root, { pathLen });
export const chain = [signingCert(), issuerCert(), rootCert(1)];
const [end, issuer, anchor] = chain.map(s => new X509Certificate(Buffer.from(s, "base64")));
assert.ok(end!.verify(issuer!.publicKey) && issuer!.ca && issuer!.verify(anchor!.publicKey) && anchor!.ca);
export const pin = createHash("sha256").update(anchor!.raw).digest("hex");
export const apiKey = key("prime256v1");
export const appleSecrets = {
  APPLE_ISSUER_ID: "test-issuer",
  APPLE_KEY_ID: "test-key",
  APPLE_PRIVATE_JWK: JSON.stringify(apiKey.privateKey.export({ format: "jwk" })),
};

export function transaction(id: string, fields = {}, header: object | string = {}) {
  const head = typeof header === "string" ? header : JSON.stringify({ alg: "ES256", x5c: chain, ...header });
  const payload = JSON.stringify({
    bundleId: "tw.iamreal.app.test", environment: "Sandbox", productId: "support.2027",
    transactionId: id, originalTransactionId: id, type: "Non-Consumable", inAppOwnershipType: "PURCHASED",
    signedDate: Date.parse("2026-11-19T00:00:00Z"), ...fields,
  });
  const data = Buffer.from(head).toString("base64url") + "." + Buffer.from(payload).toString("base64url");
  return data + "." + sign("sha256", Buffer.from(data), { key: leaf.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
}
