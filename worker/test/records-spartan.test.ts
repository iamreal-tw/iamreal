import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { startWorker } from "./harness.ts";
import { type Submission, submit } from "./records.ts";

const vectors = new URL("../../spec/vectors/spartan-verify/", import.meta.url);

// The same card and challenge with the older circuit of G2 and with the newer: both are taken (src/record-circuits.ts).
// `wrong` is a proof the record's circuit rejects: one bit changed, or the other circuit's proof of the same statement.
for (const [what, recordFile, valid, wrong] of [
  ["the older circuit", "record.json", "valid.proof", "changed-bit.proof"],
  ["the newer circuit", "v2-record.json", "v2-valid.proof", "valid.proof"],
] as const) test(`the Worker verifies a Spartan2 proof before giving it the first record number, ${what}`, { skip: !process.env.IAMREAL_WORKER_VERIFIER && "requires generated/verifier/ (scripts/verifier-modules.ts)" }, async (t) => {
  const { seq: _, ...fields } = JSON.parse(readFileSync(new URL(recordFile, vectors), "utf8")) as Omit<Submission, "proof"> & { seq: number };
  const { issuers } = JSON.parse(readFileSync(new URL("../circuit-inputs.json", vectors), "utf8")) as {
    issuers: { issuer: "G2" | "G3"; modulus_bits: 2048 | 4096; modulus: string }[];
  };
  const worker = await startWorker({
    issuers: issuers.map(({ issuer, modulus_bits, modulus }) => ({ name: issuer, bits: modulus_bits, modulus: modulus.slice(2) })),
    verifierModules: true,
  });
  t.after(() => worker.close());
  await worker.setClock(new Date("2026-11-16T04:00:00Z"));
  const { crls } = JSON.parse(readFileSync(new URL("../revocation-tree.json", vectors), "utf8")) as {
    crls: { name: string; crl: string }[];
  };
  for (const [issuer, name] of [["G2", "g2-empty"], ["G3", "g3-leaf"]] as const) {
    const fixture = crls.find((crl) => crl.name === name);
    assert.ok(fixture, name);
    worker.moica.serve(issuer, Buffer.from(fixture.crl, "hex"));
  }
  assert.equal((await worker.runSchedule()).outcome, "ok", worker.logLines().join("\n"));
  assert.ok((await worker.newestCrls()).G2.some((crl) => crl.root === fields.smt_root));
  assert.equal(await worker.issueChallenge("000102030405060708090a0b0c0d0e0f"), fields.challenge);

  const withProof = (name: string): Submission => ({ ...fields, proof: readFileSync(new URL(name, vectors)).toString("base64") });
  const changed = await submit(worker, withProof(wrong));
  assert.deepEqual(changed, { status: 400, body: { error: "proof" } }, worker.logLines().join("\n"));
  const changedAccount = { ...withProof(valid), accounts: fields.accounts.map((account) => ({ ...account, username: "alice_" })) };
  assert.deepEqual(await submit(worker, changedAccount), { status: 400, body: { error: "proof" } });
  const submitted = await submit(worker, withProof(valid));
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  assert.equal(submitted.body.seq, 1);
});
