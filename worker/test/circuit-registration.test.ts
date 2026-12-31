// circuit_registration of spec/vectors/record.json: an issuer that has a
// circuit gets a second one, and the records of the first stay valid. The
// modules read the circuit table as they start, so each table has copies of
// them of its own.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { IssuerKey } from "../src/issuers.ts";
import type * as RecordProof from "../src/record-proof.ts";

// By a name this project's types do not follow: target.ts leads to files of the Worker's.
const { ISSUERS } = await import("../src/target.ts" as string) as { ISSUERS: readonly IssuerKey[] };
interface Row { circuit: string; issuer: string; proof_bytes: number }
const { circuit_registration: vector } = JSON.parse(readFileSync(new URL("../../spec/vectors/record.json", import.meta.url), "utf8")) as {
  circuit_registration: {
    initial_table: Row[];
    added_row: Row;
    proof_log: "production";
    lines: string[];
    expected: { file_well_formed: boolean; record_results: string[]; verifier_calls: number[] };
  };
};

const tables = [vector.initial_table, [...vector.initial_table, vector.added_row]];
registerHooks({
  resolve(name, context, next) {
    const table = /\?table=\d$/.exec(context.parentURL ?? "")?.[0];
    const found = next(name, context);
    return table === undefined || !found.url.startsWith("file:") ? found : { ...found, url: found.url + table };
  },
  load(url, context, next) {
    const table = /\/protocol\/src\/circuits\.ts\?table=(\d)$/.exec(url)?.[1];
    if (table === undefined) return next(url, context);
    const rows = Object.fromEntries(tables[Number(table)]!.map((row, i) => [`circuit_${i}`, { issuer: row.issuer, publicInputCount: 40, proofLength: row.proof_bytes, verificationKeySha256: row.circuit }]));
    return { shortCircuit: true, format: "module", source: `export const CIRCUITS = ${JSON.stringify(rows)}; export const CIRCUIT_NAMES = Object.keys(CIRCUITS);` };
  },
});

for (const [i, what] of ["the initial table", "the table with the added row"].entries()) {
  test(`a file with records of two circuits of one issuer, with ${what}`, async () => {
    const { recordVerifies, readRecordLine } = await import(`./circuit-registration.ts?table=${i}`) as typeof RecordProof & typeof import("iamreal-protocol/record.ts");
    const results: string[] = [];
    const calls: number[] = [];
    for (const [index, line] of vector.lines.entries()) {
      const record = readRecordLine(vector.proof_log, line);
      assert.equal(record !== null, vector.expected.file_well_formed);
      const verifies = await recordVerifies(record!, ISSUERS, { async verify() { calls.push(index + 1); return true; } });
      results.push(verifies ? "valid" : "proof");
    }
    assert.deepEqual(results, vector.expected.record_results);
    assert.deepEqual(calls, vector.expected.verifier_calls);
  });
}
