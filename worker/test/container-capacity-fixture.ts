// Build a synthetic, signed CRL and pass it through the mirror's reader.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { packTreeKeys, readCrl } from "../src/crl.ts";
import { makeCrl, randomSerials, testIssuers } from "./crls.ts";

const output = process.argv[2];
assert.ok(output, "supply an output path for the tree request body");
const entries = 340_000;
const crl = makeCrl({
  issuer: "G2",
  number: 1n,
  thisUpdate: new Date("2026-12-09T00:00:00Z"),
  serials: randomSerials(0, entries),
  entryReasons: true,
});
const started = performance.now();
const parsed = await readCrl(crl, testIssuers());
assert.equal(parsed.issuer, "G2");
assert.equal(parsed.entries, entries);
assert.ok(parsed.keys, parsed.reason);
assert.equal(parsed.keys.count, entries);
const body = packTreeKeys(parsed.keys);
writeFileSync(output, body);
console.log(JSON.stringify({ entries, der_bytes: crl.length, tree_bytes: body.length, read_and_pack_seconds: (performance.now() - started) / 1000 }));
