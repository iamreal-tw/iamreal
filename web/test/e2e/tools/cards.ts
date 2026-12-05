// The issuer keys, the test's clock, the cards and the CRLs.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CERT_POLICIES, KEY_USAGE_ENCRYPTION, AUTHORITY_KEY_ID, SUBJECT_KEY_ID, buildTbs, certificate, name, subjectDirectoryAttributes } from "../../fixtures/certs.ts";
import { makeCrl } from "../../fixtures/crls.ts";
import { type TestKey, hex, makeKey } from "../../fixtures/der-build.ts";
import { randomSerials, testIssuerKeys } from "../../fixtures/world.ts";
import { anchorOffset, taiwanDate } from "../clock.ts";
import { type FakeCardSpec } from "../fake-component.ts";
import { out, PIN } from "./run.ts";

// 1. Keys, cards, CRLs ---------------------------------------------------------

const issuerKeys = await testIssuerKeys();
export const issuers = [
  { name: "G2" as const, modulus: issuerKeys.G2.modulus.toString(16), bits: 2048 as const },
  { name: "G3" as const, modulus: issuerKeys.G3.modulus.toString(16), bits: 4096 as const },
];
// For iamreal-verify (-test-issuers): the keys the CRLs and the cards' certificates are signed by.
export const issuersDir = join(out, "issuers");
mkdirSync(issuersDir);
for (const n of ["G2", "G3"] as const) writeFileSync(join(issuersDir, `issuer-${n}.der`), issuerKeys[n].spki);

const yymmdd = (d: Date) => d.toISOString().slice(2, 10).replace(/-/g, "");
/** The most records of one card the local Worker writes a day (`card-state`'s `daily_limit`; worker/src/settings.ts). */
export const DAILY_LIMIT = 3;
export const MACHINE_START = Date.now();
export const AHEAD = anchorOffset(MACHINE_START);
/** The test's clock: the machine's, `AHEAD`; the whole days come on top. */
export const testNow = () => Date.now() + AHEAD;
/** The date of day `n`, from one fixed instant, the run's start on the test's clock: noon in Taiwan. The clocks that run keep that date (checked last). */
export const dayOf = (n: number) => taiwanDate(MACHINE_START + AHEAD + n * 86_400_000);
export const firstDay = dayOf(0);

export interface TestCard {
  spec: () => FakeCardSpec;
  serial: bigint;
}

export async function makeCard(o: {
  issuer?: TestKey;
  serial: string;
  notBefore?: string;
  notAfter?: string;
  holderExtensions?: Uint8Array[];
  cardKey?: TestKey;
  tries?: number;
}): Promise<TestCard> {
  const key = o.cardKey ?? (await makeKey(2048));
  const issuer = o.issuer ?? issuerKeys.G3;
  const tbs = (serial: string, leading?: Uint8Array[]) =>
    buildTbs({ spki: key.spki, serial: hex(serial), notBefore: o.notBefore, notAfter: o.notAfter, subject: name("測試用戶"), leadingExtensions: leading, holderExtensions: o.holderExtensions });
  const signing = await certificate(tbs(o.serial), issuer);
  const encryption = await certificate(tbs("7" + o.serial.slice(1), [AUTHORITY_KEY_ID, SUBJECT_KEY_ID, KEY_USAGE_ENCRYPTION]), issuer);
  return {
    serial: BigInt("0x" + o.serial),
    spec: () => ({ certificates: [encryption, signing], signingCertificate: signing, signingKey: key.privateKey, pin: PIN, tries: o.tries ?? 3 }),
  };
}

export const main = await makeCard({ serial: "1234567890abcdef1234567890abcdef" });
export const revoked = await makeCard({ serial: "5555567890abcdef1234567890abcdef" });
export const g2card = await makeCard({ serial: "6666567890abcdef1234567890abcdef", issuer: issuerKeys.G2 });
export const expired = await makeCard({ serial: "2345567890abcdef1234567890abcdef", notAfter: "251231155959Z" });
// Valid from 16:00 UTC on a day 40 days from now: 00:00 of the next day in Taiwan.
const notYetUtc = new Date(testNow() + 40 * 86_400_000);
export const notYet = await makeCard({ serial: "3456567890abcdef1234567890abcdef", notBefore: yymmdd(notYetUtc) + "160000Z" });
export const notYetTaiwan = new Date(Date.parse(notYetUtc.toISOString().slice(0, 10)) + 86_400_000).toISOString().slice(0, 10);
export const foreign = await makeCard({ serial: "4567567890abcdef1234567890abcdef", holderExtensions: [CERT_POLICIES, subjectDirectoryAttributes({ subjectKind: 0x09 })] });
export const bigKey = await makeCard({ serial: "5678567890abcdef1234567890abcdef", cardKey: await makeKey(4096) });
export const unknownIssuer = await makeCard({ serial: "6789567890abcdef1234567890abcdef", issuer: await makeKey(2048) });
export const lockable = await makeCard({ serial: "7890567890abcdef1234567890abcdef", tries: 1 });
export const fresh = await makeCard({ serial: "0890567890abcdef1234567890abcdef" });

const now = testNow();
const G3_SERIALS = [...randomSerials(20_000, 3n), revoked.serial];
/** The G3 CRL of day `n`: dated its first second in Taiwan, numbered 300 + n. */
export const g3CrlOf = (n: number) => makeCrl({ issuer: issuerKeys.G3, serials: G3_SERIALS, crlNumber: BigInt(300 + n), thisUpdate: new Date(Date.parse(`${dayOf(n)}T00:00:00+08:00`)) });
export const crls = {
  G3: await g3CrlOf(0),
  // G2: 5 days old (Taiwan dates), more than the 3 days the server allows.
  G2: await makeCrl({ issuer: issuerKeys.G2, serials: randomSerials(2_000, 5n), crlNumber: 200n, thisUpdate: new Date(now - 5 * 86_400_000) }),
};
