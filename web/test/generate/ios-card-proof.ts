// Generates the offline iOS flow test's public, throwaway card and CRL.
import { createHash, createPrivateKey } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseCrl } from "../../src/crl/crl.ts";
import { AUTHORITY_KEY_ID, KEY_USAGE_ENCRYPTION, SUBJECT_KEY_ID, buildTbs, certificate, name } from "../fixtures/certs.ts";
import { makeCrl } from "../fixtures/crls.ts";
import { hex, makeKey } from "../fixtures/der-build.ts";
import { SERIAL_HEX, testIssuerKeys } from "../fixtures/world.ts";

const repo = (path: string) => new URL(`../../../${path}`, import.meta.url);
const keys = await testIssuerKeys();
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

async function card(serial: string) {
  const key = await makeKey(2048);
  const tbs = (serialHex: string, leadingExtensions?: Uint8Array[], notAfter?: string) =>
    buildTbs({ spki: key.spki, serial: hex(serialHex), subject: name("測試用戶"), leadingExtensions, notAfter });
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", key.privateKey);
  return {
    certificates: [
      b64(await certificate(tbs(`7${serial.slice(1)}`, [AUTHORITY_KEY_ID, SUBJECT_KEY_ID, KEY_USAGE_ENCRYPTION]), keys.G3)),
      b64(await certificate(tbs(serial), keys.G3)),
    ],
    expired: [b64(await certificate(tbs(serial, undefined, "260601155959Z"), keys.G3))],
    private_key: b64(createPrivateKey({ key: Buffer.from(pkcs8), format: "der", type: "pkcs8" }).export({ format: "der", type: "pkcs1" })),
  };
}

// Re-sign the same list of serials as the g3-leaf vector with this fixture's issuer.
const original = JSON.parse(readFileSync(repo("spec/vectors/revocation-tree.json"), "utf8")) as {
  crls: { name: string; crl: string }[];
};
const standard = parseCrl(hex(original.crls.find((crl) => crl.name === "g3-leaf")!.crl));
const serials = Array.from({ length: standard.entryCount }, (_, i) =>
  BigInt(`0x${Buffer.from(standard.der.subarray(standard.serials[2 * i]!, standard.serials[2 * i + 1]!)).toString("hex")}`));
const der = await makeCrl({ issuer: keys.G3, serials, crlNumber: 1n, thisUpdate: new Date(standard.thisUpdate * 1000) });
const vectors = JSON.parse(readFileSync(repo("spec/vectors/revocation-tree-poseidon7.json"), "utf8")) as {
  crls: { name: string; root: string }[];
};
const root = vectors.crls.find((crl) => crl.name === "g3-leaf")!.root.slice(2);
const { certificates, private_key } = await card(SERIAL_HEX);
const fixture = {
  origin: "https://example.invalid",
  now: "2026-11-16T01:00:00.000Z",
  issuers: (["G2", "G3"] as const).map((issuer) => ({ issuer, modulus: keys[issuer].modulus.toString(16) })),
  certificates,
  signing: 1,
  private_key,
  pin: "834271",
  second: await card("2234567890abcdef1234567890abcdef"),
  crl: b64(der),
  index: { issuer: "G3", crl_number: "1", sha256: createHash("sha256").update(der).digest("hex"), root },
};
writeFileSync(repo("ios/Tests/CardProof/Fixtures/offline.json"), JSON.stringify(fixture, null, 2) + "\n");
