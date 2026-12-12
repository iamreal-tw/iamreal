import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { startWorker } from "./harness.ts";
import { type Submission, submit } from "./records.ts";

const vectors = new URL("../../spec/vectors/spartan-verify/", import.meta.url);
const origin = process.env.IAMREAL_PROOF_CONTAINER_URL;

test("the Worker verifies a Spartan2 proof before giving it the first record number", { skip: !origin }, async (t) => {
  const url = new URL(origin!);
  assert.equal(url.protocol, "http:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.notEqual(url.port, "61161");
  const { seq: _, ...fields } = JSON.parse(readFileSync(new URL("record.json", vectors), "utf8")) as Omit<Submission, "proof"> & { seq: number };
  const { issuers } = JSON.parse(readFileSync(new URL("../circuit-inputs.json", vectors), "utf8")) as {
    issuers: { issuer: "G2" | "G3"; modulus_bits: 2048 | 4096; modulus: string }[];
  };
  const worker = await startWorker({
    issuers: issuers.map(({ issuer, modulus_bits, modulus }) => ({ name: issuer, bits: modulus_bits, modulus: modulus.slice(2) })),
    proofContainerUrl: url.origin,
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
  const changed = await submit(worker, withProof("changed-bit.proof"));
  assert.deepEqual(changed, { status: 400, body: { error: "proof" } }, worker.logLines().join("\n"));
  const changedAccount = { ...withProof("valid.proof"), accounts: fields.accounts.map((account) => ({ ...account, username: "alice_" })) };
  assert.deepEqual(await submit(worker, changedAccount), { status: 400, body: { error: "proof" } });
  const submitted = await submit(worker, withProof("valid.proof"));
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  assert.equal(submitted.body.seq, 1);
});
