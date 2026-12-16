import { checkCrl, keyAt, parseCrl } from "./src/crl/crl.ts";
import { makeCrl } from "./test/fixtures/crls.ts";
import { makeKey } from "./test/fixtures/der-build.ts";

const keys = new Uint32Array(await fetch("/input.bin").then((response) => response.arrayBuffer()));
const count = keys.length / 5;
const issuer = await makeKey(2048);
const der = await makeCrl({
  issuer,
  serials: Array.from({ length: count }, (_, i) => keyAt(keys, i)),
  crlNumber: 1n,
  thisUpdate: new Date("2026-11-20T12:00:00Z"),
});

async function bench() {
  const started = performance.now();
  const parsed = parseCrl(der);
  const parsedAt = performance.now();
  const crl = await checkCrl(parsed, issuer.publicKey, issuer.bits);
  const checkedAt = performance.now();
  if (crl.count !== count || !crl.keys.every((word, i) => word === keys[i])) {
    throw new Error("CRL produced different tree keys");
  }
  const stages = (globalThis as typeof globalThis & { crlProfile: object }).crlProfile;
  return {
    count, derBytes: der.length,
    parseMS: parsedAt - started, checkMS: checkedAt - parsedAt,
    ...stages,
  };
}

Object.assign(window, { bench, validate: () => "pass" });
