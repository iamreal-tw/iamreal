import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { VerificationTiming } from "../src/submit-timing.ts";
import { containerVerifier } from "../src/verify.ts";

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

test("missing and malformed private timings cannot decide a verdict", async () => {
  const valid = proof("valid.proof");
  const fields = inputs("public-inputs.bin");
  for (const headers of [
    {},
    { "X-Iamreal-Container-Timing": "1,1234567", "X-Iamreal-Verifier-Timing": "1,alice,3" },
    { "X-Iamreal-Container-Timing": "0,-1", "X-Iamreal-Verifier-Timing": "0,1,3" },
  ] as HeadersInit[]) {
    for (const [body, expected] of [["valid\n", true], ["invalid\n", false]] as const) {
      const verifier = containerVerifier(async () => new Response(body, { headers }));
      const timing: VerificationTiming = {};
      assert.equal(await verifier.verify(circuit, valid, fields, timing), expected);
      assert.deepEqual(Object.keys(timing), ["roundTripMs"]);
    }
  }
  const verifier = containerVerifier(async () => new Response("valid\nextra", {
    headers: { "X-Iamreal-Container-Timing": "0,0", "X-Iamreal-Verifier-Timing": "0,0,3" },
  }));
  await assert.rejects(verifier.verify(circuit, valid, fields, {}), /Oversized/);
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

test("the HTTP verifier agrees with the shared Spartan2 vectors", { skip: !origin }, async () => {
  const base = endpoint(origin!);
  const verifier = containerVerifier(async (request) => {
    const response = await fetch(new URL(new URL(request.url).pathname, base), {
      method: request.method,
      headers: request.headers,
      body: await request.arrayBuffer(),
      redirect: "error",
    });
    if (!request.headers.has("X-Iamreal-Submit-Timing")) {
      assert.equal(response.headers.get("X-Iamreal-Verifier-Timing"), null);
    }
    return response;
  });
  const valid = proof("valid.proof");
  const fields = inputs("public-inputs.bin");
  async function checkTimed(circuitName: string, bytes: Uint8Array, publicInputs: readonly Uint8Array[], accepted: boolean, loaded: boolean): Promise<void> {
    const timing: VerificationTiming = {};
    assert.equal(await verifier.verify(circuitName, bytes, publicInputs, timing), accepted);
    assert.equal(timing.keyLoaded, loaded);
    if (loaded) assert.ok(timing.keyLoadMs! > 0);
    else assert.equal(timing.keyLoadMs, 0);
    assert.ok(Number.isInteger(timing.verifyMs) && timing.verifyMs! >= 0);
  }
  await checkTimed(circuit, valid, fields, true, true);
  await checkTimed(circuit, proof("changed-bit.proof"), fields, false, false);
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
    await checkTimed("card_proof_rs4096", g3Proof, g3Fields, true, true);
    await checkTimed(circuit, valid, fields, true, true);
  }
  assert.equal(await verifier.verify(circuit, valid, fields), true);
});
