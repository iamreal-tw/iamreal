import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { containerVerifier } from "../src/verify.ts";
import { startNativeContainer } from "./native-container.ts";

const vectors = new URL("../../spec/vectors/spartan-verify/", import.meta.url);
const proof = (name: string) => new Uint8Array(readFileSync(new URL(name, vectors)));
function inputs(name: string): Uint8Array[] {
  return fieldsOf(proof(name));
}
const record = JSON.parse(readFileSync(new URL("record.json", vectors), "utf8")) as { circuit: string };
const circuit = "card_proof_rs2048";

test("the verifier sends the circuit digest, proof and big-endian public inputs to the Container", async () => {
  const verifier = containerVerifier(async (request) => {
    assert.equal(new URL(request.url).pathname, `/verify/${record.circuit}`);
    assert.equal(request.method, "POST");
    assert.equal(request.redirect, "manual");
    assert.deepEqual(Buffer.from(await request.arrayBuffer()), Buffer.concat([proof("valid.proof"), proof("public-inputs.bin")]));
    return new Response("valid\n");
  });
  assert.equal(await verifier.verify(circuit, proof("valid.proof"), inputs("public-inputs.bin")), true);
});

test("malformed proofs and noncanonical Tom-256 inputs never reach the Container", async () => {
  const verifier = containerVerifier(async () => assert.fail("the Container was called"));
  const valid = proof("valid.proof");
  const fields = inputs("public-inputs.bin");
  assert.equal(await verifier.verify("toString", valid, fields), false);
  assert.equal(await verifier.verify(circuit, proof("short.proof"), fields), false);
  assert.equal(await verifier.verify(circuit, valid, fields.slice(1)), false);
  assert.equal(await verifier.verify(circuit, valid, [new Uint8Array(31), ...fields.slice(1)]), false);
  assert.equal(await verifier.verify(circuit, valid, [new Uint8Array(32).fill(255), ...fields.slice(1)]), false);
});

test("the Worker distinguishes a rejection from an absent or malformed verdict", async () => {
  const valid = proof("valid.proof");
  const fields = inputs("public-inputs.bin");
  const rejecting = containerVerifier(async () => new Response("invalid\n"));
  assert.equal(await rejecting.verify(circuit, valid, fields), false);
  for (const [body, status] of [["valid\n", 503], ["valid\n", 302], ["valid\nmore", 200], ["", 200]] as const) {
    const verifier = containerVerifier(async () => new Response(body, { status }));
    await assert.rejects(verifier.verify(circuit, valid, fields));
  }
  const disconnected = containerVerifier(async () => { throw new Error("disconnected"); });
  await assert.rejects(disconnected.verify(circuit, valid, fields));
});

test("the Worker accepts only complete byte-for-byte verdicts", async () => {
  const validProof = proof("valid.proof");
  const fields = inputs("public-inputs.bin");
  const cases = [
    ["a BOM before an affirmative verdict", [Buffer.from("\uFEFFvalid\n")]],
    ["extra bytes after an affirmative verdict", [Buffer.from("valid\n"), Buffer.from("x")]],
    ["bytes after a maximum-length verdict", [Buffer.from("invalid\n"), Buffer.from("x")]],
    ["a truncated affirmative verdict", [Buffer.from("valid")]],
    ["a truncated negative verdict", [Buffer.from("invalid")]],
  ] as const;
  for (const [name, chunks] of cases) {
    const verifier = containerVerifier(async () => new Response(new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    })));
    await assert.rejects(verifier.verify(circuit, validProof, fields), name);
  }

  const fragmented = containerVerifier(async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.from("in"));
      controller.enqueue(Buffer.from("valid\n"));
      controller.close();
    },
  })));
  assert.equal(await fragmented.verify(circuit, validProof, fields), false);
});

test("the Worker cancels an oversized verdict without draining its stream", async () => {
  let cancelled = false;
  const verifier = containerVerifier(async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.from("invalid\nX"));
    },
    cancel() { cancelled = true; },
  })));
  await assert.rejects(verifier.verify(circuit, proof("valid.proof"), inputs("public-inputs.bin")));
  assert.equal(cancelled, true);
});

test("the iOS harness resends a stalled verification frame once, and still needs a verdict", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-verifier-retry-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const command = join(dir, "verifier");
  const attempts = join(dir, "attempts");
  writeFileSync(command, `#!/usr/bin/env python3
from pathlib import Path
import sys
import time

attempts = Path(__file__).with_name("attempts")
size = 8 + int(sys.argv[3]) + 32 * int(sys.argv[4])
print("ready", flush=True)
while frame := sys.stdin.buffer.read(size):
    tag = str(frame[8])
    requests = attempts.read_text() if attempts.exists() else ""
    attempts.write_text(requests + tag)
    if tag == "2" or (tag == "0" and tag not in requests):
        time.sleep(60)
    print("invalid" if tag == "1" else "valid", flush=True)
`, { mode: 0o700 });
  const native = await startNativeContainer(dir, {
    artifacts: dir, verifier: command, verdictTimeoutSeconds: 1, verifierRetryBudgetSeconds: 5,
  });
  t.after(() => native.close());

  const verifier = verifierAt(endpoint(native.origin));
  const payload = proof("valid.proof");
  const fields = inputs("public-inputs.bin");
  payload[0] = 0;
  assert.equal(await verifier.verify(circuit, payload, fields), true);
  payload[0] = 1;
  assert.equal(await verifier.verify(circuit, payload, fields), false);
  payload[0] = 2;
  await assert.rejects(verifier.verify(circuit, payload, fields));
  assert.equal(readFileSync(attempts, "utf8"), "00122");
});

function fieldsOf(bytes: Uint8Array): Uint8Array[] {
  return Array.from({ length: bytes.length / 32 }, (_, i) => bytes.slice(i * 32, (i + 1) * 32));
}

const origin = process.env.IAMREAL_PROOF_CONTAINER_URL;
function endpoint(url: string): URL {
  const result = new URL(url);
  assert.equal(result.protocol, "http:");
  assert.equal(result.hostname, "127.0.0.1");
  assert.notEqual(result.port, "61161");
  return result;
}

function verifierAt(base: URL) {
  return containerVerifier(async (request) => fetch(new URL(new URL(request.url).pathname, base), {
    method: request.method,
    headers: request.headers,
    body: await request.arrayBuffer(),
    redirect: "error",
  }));
}

test("the HTTP verifier agrees with the shared Spartan2 vectors", { skip: !origin }, async () => {
  const base = endpoint(origin!);
  const verifier = verifierAt(base);
  const valid = proof("valid.proof");
  const fields = inputs("public-inputs.bin");
  assert.equal(await verifier.verify(circuit, valid, fields), true);
  assert.equal(await verifier.verify(circuit, proof("changed-bit.proof"), fields), false);
  assert.equal(await verifier.verify(circuit, valid, inputs("changed-input.bin")), false);
  const short = await fetch(new URL(`/verify/${record.circuit}`, base), {
    method: "POST",
    body: Buffer.concat([proof("short.proof"), proof("public-inputs.bin")]),
  });
  assert.equal(short.status, 400);
  const g3 = process.env.IAMREAL_SPARTAN_G3_FIXTURE;
  if (g3 !== undefined) {
    const g3Proof = new Uint8Array(readFileSync(join(g3, "card.proof")));
    const g3Fields = fieldsOf(new Uint8Array(readFileSync(join(g3, "expected.bin"))));
    assert.equal(await verifier.verify("card_proof_rs4096", g3Proof, g3Fields), true);
  }
  assert.equal(await verifier.verify(circuit, valid, fields), true);
});
