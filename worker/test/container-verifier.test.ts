import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";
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

const g3 = CIRCUITS.card_proof_rs4096;
const g3Fields = Array.from({ length: g3.publicInputCount }, () => new Uint8Array(32));
const g3Proof = new Uint8Array(g3.proofLength);
const instancesOf = (issuer: string) => [1, 2, 3, 4].map((n) => `proof-${issuer}-${n}`);

test("a warm wakes all four instances of each issuer, even if some fail", async () => {
  const calls: string[] = [];
  const verifier = containerVerifier(async (request, name) => {
    calls.push(`${name} ${request.method} ${new URL(request.url).pathname}`);
    if (name.startsWith("proof-g2")) throw new Error("G2 unavailable");
    return new Response(null, { status: 204 });
  });
  await verifier.warm();
  assert.deepEqual([...calls].sort(), [
    ...instancesOf("g2").map((name) => `${name} POST /warm/${record.circuit}`),
    ...instancesOf("g3").map((name) => `${name} POST /warm/${g3.verificationKeySha256}`),
  ]);
});

test("simultaneous verifications spread over the instances of their issuer, and the next goes to the one that is free", async () => {
  const held: { name: string; answer: () => void }[] = [];
  const send = (_request: Request, name: string) => new Promise<Response>((resolve) => {
    held.push({ name, answer: () => resolve(new Response("valid\n")) });
  });
  // Each request of the Worker makes its own verifier.
  const submit = () => containerVerifier(send).verify("card_proof_rs4096", g3Proof, g3Fields);
  const first = Array.from({ length: 4 }, submit);
  const other = containerVerifier(send).verify(circuit, proof("valid.proof"), inputs("public-inputs.bin"));
  assert.deepEqual(held.slice(0, 4).map(({ name }) => name).sort(), instancesOf("g3"));
  assert.ok(instancesOf("g2").includes(held[4]!.name));
  held[2]!.answer();
  assert.equal(await first[2], true);
  const next = submit();
  assert.equal(held[5]!.name, held[2]!.name);
  for (const { answer } of held) answer();
  assert.deepEqual(await Promise.all([...first, other, next]), Array(6).fill(true));
});

test("a verification that fails frees its instance", async () => {
  const names: string[] = [];
  const verifier = containerVerifier(async (_request, name) => {
    names.push(name);
    throw new Error("unavailable");
  });
  for (let i = 0; i < 4; i++) await assert.rejects(verifier.verify("card_proof_rs4096", g3Proof, g3Fields));
  const held: string[] = [];
  let release!: () => void;
  const open = new Promise<void>((resolve) => { release = resolve; });
  const holding = containerVerifier(async (_request, name) => { held.push(name); await open; return new Response("valid\n"); });
  const all = Array.from({ length: 4 }, () => holding.verify("card_proof_rs4096", g3Proof, g3Fields));
  assert.deepEqual([...held].sort(), instancesOf("g3"));
  release();
  await Promise.all(all);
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

test("the Python verifier reuses a warmed key and reloads after a failed verdict", async (t) => {
  const { startNativeContainer } = await import("./native-container.ts");
  const dir = mkdtempSync(join(tmpdir(), "iamreal-verifier-failure-"));
  let server: Awaited<ReturnType<typeof startNativeContainer>> | undefined;
  t.after(async () => {
    await server?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const verifier = join(dir, "fake-verifier");
  server = await startNativeContainer(dir, { artifacts: dir, verifier, verdictTimeoutSeconds: 1 });
  const target = new URL(`/verify/${record.circuit}`, endpoint(server.origin));
  const warm = new URL(`/warm/${record.circuit}`, target);
  // The command is missing on the first attempt. A later attempt can load it.
  assert.equal((await fetch(warm, { method: "POST" })).status, 503);
  writeFileSync(verifier, `#!/usr/bin/env python3
import sys
import time

sys.stdout.buffer.write(b"ready\\n")
sys.stdout.buffer.flush()
length = 8 + int(sys.argv[3]) + 32 * int(sys.argv[4])
frame = sys.stdin.buffer.read(length)
if frame[8] == 0:
    sys.exit(1)
time.sleep(5)
`, { mode: 0o700 });
  assert.equal((await fetch(new URL("/warm/unknown", target), { method: "POST" })).status, 404);
  assert.equal((await fetch(warm, { method: "POST", body: "unexpected" })).status, 400);
  for (let i = 0; i < 2; i++) {
    const response = await fetch(warm, { method: "POST" });
    assert.equal(response.status, 204);
    assert.equal(response.headers.has("X-Iamreal-Verifier-Timing"), false);
    assert.equal(response.headers.get("X-Iamreal-Verifier-Cold"), i === 0 ? "1" : null);
  }
  for (const [scenario, firstByte] of [["process exits", 0], ["verdict times out", 1]] as const) {
    await t.test(scenario, async () => {
      const bytes = proof("valid.proof");
      bytes[0] = firstByte;
      const response = await fetch(target, {
        method: "POST",
        headers: { "X-Iamreal-Submit-Timing": "1" },
        body: Buffer.concat([bytes, proof("public-inputs.bin")]),
      });
      assert.equal(response.status, 503);
      assert.equal(await response.text(), "");
      // The first verification reuses the warmed key. After the child exits the next loads on demand.
      assert.match(response.headers.get("X-Iamreal-Verifier-Timing") ?? "", firstByte === 0 ? /^0,0$/ : /^1,[0-9]{1,6}$/);
      assert.equal(response.headers.get("X-Iamreal-Verifier-Cold"), firstByte === 0 ? null : "1");
    });
  }
});

test("a key that takes over 20s to load serves both a warm and a direct verification", async (t) => {
  const { startNativeContainer } = await import("./native-container.ts");
  const dir = mkdtempSync(join(tmpdir(), "iamreal-verifier-slow-key-"));
  const servers: Awaited<ReturnType<typeof startNativeContainer>>[] = [];
  t.after(async () => {
    await Promise.all(servers.map((server) => server.close()));
    rmSync(dir, { recursive: true, force: true });
  });
  const verifier = join(dir, "slow-verifier");
  writeFileSync(verifier, `#!/usr/bin/env python3
import sys
import time

time.sleep(21)
sys.stdout.buffer.write(b"ready\\n")
sys.stdout.buffer.flush()
sys.stdin.buffer.read(8 + int(sys.argv[3]) + 32 * int(sys.argv[4]))
sys.stdout.buffer.write(b"valid\\n")
sys.stdout.buffer.flush()
`, { mode: 0o700 });
  const body = Buffer.concat([proof("valid.proof"), proof("public-inputs.bin")]);
  // Each path gets its own service, so both load the key from scratch at the same time.
  await Promise.all(["warm", "verify"].map(async (operation) => {
    const out = join(dir, operation);
    mkdirSync(out);
    const server = await startNativeContainer(out, { artifacts: dir, verifier });
    servers.push(server);
    const response = await fetch(new URL(`/${operation}/${record.circuit}`, endpoint(server.origin)), {
      method: "POST", ...(operation === "verify" ? { body } : {}),
    });
    assert.equal(response.status, operation === "warm" ? 204 : 200);
    assert.equal(await response.text(), operation === "warm" ? "" : "valid\n");
    assert.equal(response.headers.get("X-Iamreal-Verifier-Cold"), "1");
  }));
});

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
    const warm = new URL(`/warm/${CIRCUITS.card_proof_rs4096.verificationKeySha256}`, base);
    assert.equal((await fetch(warm, { method: "POST" })).status, 204);
    await checkTimed("card_proof_rs4096", g3Proof, g3Fields, true, false);
    await checkTimed(circuit, valid, fields, true, true);
  }
  assert.equal(await verifier.verify(circuit, valid, fields), true);
});
