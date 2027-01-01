// The verifier in the Worker (src/worker-verifier.ts): how its objects take
// turns, load a key and are replaced by one another. The class and the front
// that asks it are the deployed ones; only the key is made up here, and the
// objects are called directly. test/worker-verifier-real.test.ts runs the
// real keys in the local workerd.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { type TestContext, test } from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import { encodeBase32 } from "iamreal-protocol/base32.ts";
import { CIRCUITS, CIRCUIT_NAMES, type CircuitName, PROVING_KEYS, currentCircuit } from "iamreal-protocol/circuits.ts";
import { checkVerifierSettings, configuredVerifiers } from "../scripts/deploy-build-checks.ts";
import { readCheck } from "../scripts/wait-for-verifier-check.ts";
import { CIRCUITS_STOPPED } from "../src/record-circuits.ts";
import type { VerifierCheck } from "../src/verifier-check-file.ts";
import type { VerificationTiming } from "../src/submit-timing.ts";
import { Fault, type FaultReason, type KeyVerifier, openVerifier } from "../src/verifier-wasm.ts";
import { VerifiersBusy, type WarmableVerifier } from "../src/verify.ts";

const vectors = new URL("../../spec/vectors/spartan-verify/", import.meta.url);
/** The valid proof of each circuit and its public inputs. The two circuits of an issuer have the same public inputs. */
const VECTORS: Readonly<Record<CircuitName, readonly [proof: string, publicInputs: string]>> = {
  card_proof_rs2048: ["valid.proof", "public-inputs.bin"],
  card_proof_rs4096: ["g3-valid.proof", "g3-public-inputs.bin"],
  card_proof_rs2048_v2: ["v2-valid.proof", "public-inputs.bin"],
  card_proof_rs4096_v2: ["g3-v2-valid.proof", "g3-public-inputs.bin"],
};
registerHooks({
  resolve(name, context, next) {
    // The check of a deployed version has its proofs from there too.
    if (name === "#verifier-modules" && context.parentURL?.includes("verifier-check.ts")) {
      const read = (file: string) => `new Uint8Array(readFileSync(new URL(${JSON.stringify(new URL(file, vectors).href)}))).buffer`;
      const proofs = Object.entries(VECTORS).map(([circuit, [proof, publicInputs]]) => `${circuit}: { proof: ${read(proof)}, publicInputs: ${read(publicInputs)} }`);
      const source = `import { readFileSync } from "node:fs"; export const VALID_PROOFS = { ${proofs.join(", ")} };`;
      return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(source) };
    }
    if (name === "#verifier-modules") return next(new URL("../src/no-verifier-modules.ts", import.meta.url).href, context);
    if (name !== "cloudflare:workers") return next(name, context);
    const base = "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }";
    return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(base) };
  },
});
/** src/worker-verifier.ts's, which this project's types cannot name: it is the Worker's. */
interface WorkerVerdict {
  readonly verdict: "valid" | "invalid" | null;
  readonly reason?: string;
  readonly cold: boolean;
  readonly version: string;
  readonly isolate: string;
}
interface Verifying {
  warm(circuit: string): Promise<string | null>;
  isolate(): string;
  verify(circuit: string, proof: Uint8Array, publicInputs: Uint8Array, deadline: number): Promise<WorkerVerdict>;
}
/** A copy of the module, with an isolate's keys of its own. */
let isolates = 0;
const isolate = async () => await import(`../src/worker-verifier.ts?isolate=${++isolates}`) as {
  WorkerVerifier: new (ctx: unknown, env: unknown) => Verifying;
  workerVerifierOf(env: unknown): WarmableVerifier;
};
const { workerVerifierOf } = await isolate();
Object.assign(globalThis, { scheduler: { wait: (ms: number) => ms === 0 ? turn() : new Promise((resolve) => setTimeout(resolve, ms)) } });

const read = (name: string) => new Uint8Array(readFileSync(new URL(name, vectors)));
const fields = (bytes: Uint8Array) => Array.from({ length: bytes.length / 32 }, (_, i) => bytes.slice(32 * i, 32 * i + 32));
const proofOf = (circuit: CircuitName) => [circuit, read(VECTORS[circuit][0]), fields(read(VECTORS[circuit][1]))] as const;
/** The older circuit of each issuer, and the one a device proves with now. */
const G2 = proofOf("card_proof_rs2048");
const G3 = proofOf("card_proof_rs4096");
const G2V2 = proofOf("card_proof_rs2048_v2");
const G3V2 = proofOf("card_proof_rs4096_v2");
const ALL = [G2, G3, G2V2, G3V2];
/** How the objects of each circuit are named, in the order of the table. */
const OBJECTS = ["g2", "g3", "g2v2", "g3v2"];
const digestOf = (circuit: CircuitName): string => CIRCUITS[circuit].verificationKeySha256;

/** What happens at each key load, in turn: a fault, or a verifier. The last one stays. */
type Load = FaultReason | ((onPiece: () => void) => Promise<KeyVerifier>);
const answers = (verdict: boolean | FaultReason): KeyVerifier => ({
  verify() {
    if (typeof verdict === "boolean") return verdict;
    throw new Fault(verdict);
  },
});
const loads = (verdict: boolean | FaultReason) => async () => answers(verdict);

/** The second object is any idle one: the first of them here, unless a test says otherwise. */
let random = 0;
Math.random = () => random;

/**
 * `apart`: each object in an isolate of its own, as the objects of different names were when tried on Cloudflare
 * (docs/proof-verification.md). Otherwise all in one, which Cloudflare may do and the local workerd does.
 */
async function site(plan: Load[], perIssuer = "4", apart = false) {
  const { WorkerVerifier, workerVerifierOf } = await isolate();
  const opened: string[] = [];
  const verifierIn = (Deployed: typeof WorkerVerifier) => class extends Deployed {
    async open(circuit: string, onPiece: () => void): Promise<KeyVerifier> {
      opened.push(circuit);
      const next = plan.length > 1 ? plan.shift()! : plan[0]!;
      if (typeof next === "string") throw new Fault(next);
      return next(onPiece);
    }
  };
  const Verifier = verifierIn(WorkerVerifier);
  const own = new Map<string, typeof Verifier>();
  if (apart) {
    for (const circuit of OBJECTS) {
      for (let n = 1; n <= Number(perIssuer); n++) own.set(`${circuit}-${n}`, verifierIn((await isolate()).WorkerVerifier));
    }
  }
  const objects = new Map<string, Verifying>();
  const asked: string[] = [];
  /** Taken in place of the object's answer, once each. */
  const stubErrors: (Error | undefined)[] = [];
  const env = {
    CF_VERSION_METADATA: { id: "v1" },
    PROOF_LOG_KIND: "test",
    WORKER_VERIFIERS_PER_ISSUER: perIssuer,
    WORKER_VERIFIER: {
      getByName(name: string, options: unknown) {
        assert.deepEqual(options, { locationHint: "apac" });
        const object = objects.get(name) ?? new (apart ? own.get(name)! : Verifier)({ waitUntil() {} }, env);
        objects.set(name, object);
        return {
          warm: (circuit: string) => { asked.push(`warm ${name}`); return object.warm(circuit); },
          isolate: async () => object.isolate(),
          async verify(...proof: Parameters<Verifying["verify"]>) {
            asked.push(name);
            const error = stubErrors.shift();
            if (error) throw error;
            return object.verify(...proof);
          },
        };
      },
    },
  };
  return { verifier: workerVerifierOf(env), env, objects, asked, opened, stubErrors };
}

const fakeTime = (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-26T00:00:00Z") });
  return async (ms: number) => {
    for (let i = 0; i < 20; i++) await turn();
    t.mock.timers.tick(ms);
    for (let i = 0; i < 20; i++) await turn();
  };
};

test("why the package's verifier gave no verdict becomes one fixed word", async () => {
  const none = (cause?: unknown) => Object.assign(new Error(cause === undefined ? "out of memory for the request" : "the verifier gave no verdict"), cause !== undefined && { cause });
  for (const [thrown, reason] of [
    [none(), "out_of_memory"],
    [none(new WebAssembly.RuntimeError("unreachable")), "wasm_trap"],
    [none(new RangeError("Maximum call stack size exceeded")), "wasm_trap"],
    [none(new Error("the key could not be read")), "key_fault"],
  ] as const) {
    const verifier = await openVerifier({} as Parameters<typeof openVerifier>[0], "", (async function* () {})(), async () => ({ memoryBytes: 0, verify() { throw thrown; } }));
    assert.throws(() => verifier.verify(new Uint8Array(1), new Uint8Array(1)), (error: unknown) => error instanceof Fault && error.reason === reason, reason);
  }
});

test("the key is loaded once in an isolate, and stays when the object is made anew", async () => {
  const { verifier, objects, opened } = await site([loads(true)]);
  const first: VerificationTiming = {};
  assert.equal(await verifier.verify(...G2, first), true);
  assert.equal(first.cold, true);
  objects.clear();
  const second: VerificationTiming = {};
  assert.equal(await verifier.verify(...G2, second), true);
  assert.equal(second.cold, undefined);
  assert.equal(second.version, "v1");
  assert.match(second.isolate!, /^[0-9a-f]{8}$/);
  assert.equal(second.isolate, first.isolate);
  assert.deepEqual(opened, [CIRCUITS.card_proof_rs2048.verificationKeySha256]);
  assert.equal(await verifier.verify(...G3), true);
  assert.deepEqual(opened, [digestOf("card_proof_rs2048"), digestOf("card_proof_rs4096")]);
});

test("a rejected proof is a verdict: no other object is asked", async () => {
  const { verifier, asked } = await site([loads(false)]);
  const timing: VerificationTiming = {};
  assert.equal(await verifier.verify(...G2, timing), false);
  assert.deepEqual(asked, ["g2-1"]);
  assert.deepEqual(timing.attempts, []);
});

test("a proof or public inputs of another form are invalid, and no object is asked", async () => {
  const { verifier, asked } = await site([loads(true)]);
  const [circuit, proof, inputs] = G2;
  assert.equal(await verifier.verify("toString", proof, inputs), false);
  assert.equal(await verifier.verify(circuit, read("short.proof"), inputs), false);
  assert.equal(await verifier.verify(circuit, proof, inputs.slice(1)), false);
  assert.equal(await verifier.verify(circuit, proof, [new Uint8Array(32).fill(255), ...inputs.slice(1)]), false);
  assert.deepEqual(asked, []);
});

for (const reason of ["wasm_trap", "key_fault"] as const) {
  test(`a verifier that ends with ${reason} is not used again, and the proof is verified by another object`, async () => {
    const { verifier, asked, opened } = await site([loads(reason), loads(true)]);
    const timing: VerificationTiming = {};
    assert.equal(await verifier.verify(...G2, timing), true);
    assert.deepEqual(asked, ["g2-1", "g2-2"]);
    assert.deepEqual(timing.attempts, [{ instance: "g2-1", stage: "verify", reason }]);
    assert.equal(opened.length, 2);
    assert.equal(await verifier.verify(...G2), true);
    assert.equal(opened.length, 2, "the new one stays");
  });
}

test("a key that is not the pinned one gives no verdict: two objects are asked, and the next proof tries again", async () => {
  const { verifier, asked, opened } = await site(["key_rejected"]);
  const timing: VerificationTiming = {};
  await assert.rejects(verifier.verify(...G2, timing), (e) => !(e instanceof VerifiersBusy) && /key_rejected/.test(String(e)));
  assert.deepEqual(asked, ["g2-1", "g2-2"]);
  assert.deepEqual(timing.attempts, ["g2-1", "g2-2"].map((instance) => ({ instance, stage: "verify", reason: "key_rejected" })));
  await assert.rejects(verifier.verify(...G2));
  assert.equal(opened.length, 4, "a failed load is not kept");
});

test("an object Cloudflare stopped is replaced by another, and why is said in a fixed word", async () => {
  for (const [message, reason] of [
    ["Durable Object's isolate exceeded its memory limit and was reset.", "exceeded_memory"],
    ["Durable Object exceeded its CPU time limit and was reset.", "exceeded_cpu"],
    ["Durable Object reset because its code was updated.", "unknown"],
    ["@alice", "unknown"],
  ] as const) {
    const { verifier, asked, stubErrors } = await site([loads(true)]);
    stubErrors.push(new Error(message));
    const timing: VerificationTiming = {};
    assert.equal(await verifier.verify(...G3, timing), true);
    assert.deepEqual(asked, ["g3-1", "g3-2"]);
    assert.deepEqual(timing.attempts, [{ instance: "g3-1", stage: "verify", reason }]);
    stubErrors.push(new Error(message), new Error(message));
    await assert.rejects(verifier.verify(...G3), (e) => !(e instanceof VerifiersBusy));
  }
});

/** A challenge with this first random byte (spec/challenge.md). */
const challengeOf = (byte: number) => `2026-12-26.${encodeBase32(new Uint8Array(16).fill(byte, 0, 1))}`;

test("the proofs of many challenges are spread evenly over the objects, though each isolate sees only its own", async () => {
  for (const perIssuer of [1, 4]) {
    const asked: string[] = [];
    for (let byte = 0; byte < 32; byte++) {
      const one = await site([loads(true)], String(perIssuer));
      for (const [circuit, proof, inputs] of ALL) assert.equal(await one.verifier.verify(circuit, proof, inputs, {}, challengeOf(byte)), true);
      asked.push(...one.asked);
    }
    for (const circuit of OBJECTS) {
      for (let n = 1; n <= perIssuer; n++) assert.equal(asked.filter((name) => name === `${circuit}-${n}`).length, 32 / perIssuer);
    }
  }
});

test("an object verifies one proof at a time, and loads the key once for all that wait", async () => {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => { open = resolve; });
  const { verifier, opened } = await site([async () => { await gate; return answers(true); }], "1");
  const waiting = Promise.all([verifier.warm(challengeOf(0)), verifier.verify(...G2), verifier.verify(...G2)]);
  for (let i = 0; i < 20; i++) await turn();
  assert.equal(opened.filter((circuit) => circuit === CIRCUITS.card_proof_rs2048.verificationKeySha256).length, 1);
  open();
  assert.deepEqual((await waiting).slice(1), [true, true]);
  assert.equal(opened.length, CIRCUIT_NAMES.length, "one for each circuit the challenge may use");
});

test("two objects of an isolate that need the key at once load it once, and one that failed does not keep the other waiting", async () => {
  const { verifier, opened, asked } = await site([async () => { await new Promise((resolve) => setTimeout(resolve, 20)); return answers(true); }]);
  assert.deepEqual(await Promise.all([0, 1].map((byte) => verifier.verify(...G2, {}, challengeOf(byte)))), [true, true]);
  assert.deepEqual(asked, ["g2-1", "g2-2"]);
  assert.equal(opened.length, 1);

  const other = await site(["key_rejected", loads(true)]);
  assert.deepEqual(await Promise.all([0, 1].map((byte) => other.verifier.verify(...G2, {}, challengeOf(byte)))), [true, true]);
  assert.equal(other.opened.length, 2);
});

test("a challenge has its own object of each circuit load the key, and its proof goes there", async () => {
  const { verifier, asked, opened } = await site([loads(true)], "4", true);
  await verifier.warm(challengeOf(6));
  assert.deepEqual(asked.splice(0), OBJECTS.map((circuit) => `warm ${circuit}-3`));
  // Older and newer circuits in turn: each object still has its key.
  for (const proof of [G2, G2V2, G3, G3V2, G2]) {
    const timing: VerificationTiming = {};
    assert.equal(await verifier.verify(...proof, timing, challengeOf(6)), true);
    assert.equal(timing.cold, undefined);
  }
  assert.deepEqual(asked, ["g2-3", "g2v2-3", "g3-3", "g3v2-3", "g2-3"]);
  assert.equal(opened.length, CIRCUIT_NAMES.length);
});

test("many challenges for an object whose key does not load do not queue up before a proof", async () => {
  const { verifier, opened } = await site([...CIRCUIT_NAMES.map(() => "key_stream" as const), loads(true)]);
  const waiting = Promise.all(Array.from({ length: 10 }, () => verifier.warm(challengeOf(0))));
  assert.equal(await verifier.verify(...G2, {}, challengeOf(0)), true);
  await waiting;
  assert.equal(opened.length, CIRCUIT_NAMES.length + 1, "one failed load of each circuit, and the proof's own");
});

test("a failed warm-up throws nothing, and the proof loads the key itself", async () => {
  const { verifier } = await site(["key_stream", "key_stream", loads(true)]);
  await verifier.warm(challengeOf(0));
  assert.equal(await verifier.verify(...G2), true);
});

test("an object that takes too long is given up in time for another, and both too long is busy, not a verdict", async (t) => {
  const pass = fakeTime(t);
  const { verifier, asked, opened } = await site([() => new Promise<never>(() => {})]);
  const timing: VerificationTiming = {};
  const done = assert.rejects(verifier.verify(...G2, timing), VerifiersBusy);
  await pass(14_999);
  assert.deepEqual(asked, ["g2-1"]);
  await pass(1);
  assert.deepEqual(asked, ["g2-1", "g2-2"]);
  for (let i = 0; i < 200; i++) await pass(50);
  await done;
  assert.equal(opened.length, 2);
  assert.deepEqual(timing.attempts, ["g2-1", "g2-2"].map((instance) => ({ instance, stage: "verify", reason: "timeout" })));
});

test("the second object is not one that has a proof of this isolate, or took too long", async (t) => {
  const pass = fakeTime(t);
  const never = () => new Promise<never>(() => {});
  const { verifier, asked, stubErrors } = await site([never, never, loads(true)]);
  const slow = assert.rejects(verifier.verify(...G2, {}, challengeOf(0)), VerifiersBusy);
  await pass(15_000);
  assert.deepEqual(asked, ["g2-1", "g2-2"]);
  stubErrors.push(new Error("Durable Object reset because its code was updated."));
  const next = verifier.verify(...G2, {}, challengeOf(3)).catch(() => {});
  await pass(1);
  assert.deepEqual(asked.slice(2), ["g2-4", "g2-3"]);
  await pass(25_000);
  await slow;
  await next;
});

test("the second object is any idle one", async (t) => {
  t.after(() => { random = 0; });
  for (const [value, second] of [[0, "g2-1"], [0.5, "g2-3"], [0.99, "g2-4"]] as const) {
    random = value;
    const { verifier, asked } = await site(["wasm_trap", loads(true)]);
    assert.equal(await verifier.verify(...G2, {}, challengeOf(1)), true);
    assert.deepEqual(asked, ["g2-2", second]);
  }
});

test("overloaded objects are busy, not a failure", async () => {
  const { verifier, stubErrors } = await site([loads(true)]);
  const overloaded = () => Object.assign(new Error("Durable Object is overloaded. Too many requests queued."), { overloaded: true });
  stubErrors.push(overloaded(), overloaded());
  const timing: VerificationTiming = {};
  await assert.rejects(verifier.verify(...G2, timing), VerifiersBusy);
  assert.deepEqual(timing.attempts!.map((a) => a.reason), ["overloaded", "overloaded"]);
});

test("an object whose isolate's other object was stopped while loading loads the key itself after five seconds", async (t) => {
  const pass = fakeTime(t);
  const { env, opened } = await site([() => new Promise<never>(() => {}), loads(true)]);
  const { verificationKeySha256 } = CIRCUITS.card_proof_rs2048;
  const objectOf = (name: string) => env.WORKER_VERIFIER.getByName(name, { locationHint: "apac" });
  void objectOf("g2-1").verify(verificationKeySha256, new Uint8Array(1), new Uint8Array(1), Date.now() + 15_000);
  await pass(1_000);
  const answer = objectOf("g2-2").verify(verificationKeySha256, new Uint8Array(1), new Uint8Array(1), Date.now() + 24_000);
  for (let i = 0; i < 105; i++) await pass(50);
  assert.equal((await answer).verdict, "valid");
  assert.equal(opened.length, 2);
});

test("a load stopped long ago makes nobody wait", async (t) => {
  const pass = fakeTime(t);
  const { env, opened } = await site([() => new Promise<never>(() => {}), loads(true)]);
  const { verificationKeySha256 } = CIRCUITS.card_proof_rs2048;
  const verify = (name: string) => env.WORKER_VERIFIER.getByName(name, { locationHint: "apac" }).verify(verificationKeySha256, new Uint8Array(1), new Uint8Array(1), Date.now() + 15_000);
  void verify("g2-1");
  await pass(600_000);
  const answer = verify("g2-2");
  // No timer runs: it does not look again even once.
  await pass(0);
  assert.equal(opened.length, 2);
  assert.equal((await answer).verdict, "valid");
});

test("an object waits for a slow load that goes on, also when its isolate was busy for longer than five seconds", async (t) => {
  const pass = fakeTime(t);
  let onPiece!: () => void;
  let done!: (verifier: KeyVerifier) => void;
  const { env, opened } = await site([(piece) => { onPiece = piece; return new Promise((resolve) => { done = resolve; }); }, loads(false)]);
  const { verificationKeySha256 } = CIRCUITS.card_proof_rs2048;
  const verify = (name: string) => env.WORKER_VERIFIER.getByName(name, { locationHint: "apac" }).verify(verificationKeySha256, new Uint8Array(1), new Uint8Array(1), Date.now() + 60_000);
  const answers = [verify("g2-1"), verify("g2-2")];
  for (let i = 0; i < 90; i++) await pass(50);
  // Another proof is verified: no timer runs until it is done.
  await pass(8_000);
  onPiece();
  for (let i = 0; i < 90; i++) await pass(50);
  assert.equal(opened.length, 1);
  done(await loads(true)());
  await pass(50);
  await pass(50);
  for (const answer of await Promise.all(answers)) assert.equal(answer.verdict, "valid");
  assert.equal(opened.length, 1);
});

test("the detailed timing says the isolate of an object that was stopped, or took too long, and the plain one does not", async (t) => {
  const pass = fakeTime(t);
  const { verifier, stubErrors } = await site([loads(true)]);
  for (const detailed of [true, false]) {
    stubErrors.push(new Error("Durable Object's isolate exceeded its memory limit and was reset."));
    const timing: VerificationTiming = { detailed };
    assert.equal(await verifier.verify(...G2, timing), true);
    assert.deepEqual(timing.attempts, [{ instance: "g2-1", stage: "verify", reason: "exceeded_memory", ...(detailed && { isolate: timing.isolate }) }]);
  }
  const slow = await site([() => new Promise<never>(() => {})]);
  const timing: VerificationTiming = { detailed: true };
  const busy = assert.rejects(slow.verifier.verify(...G2, timing), VerifiersBusy);
  await pass(15_000);
  await pass(10_000);
  await busy;
  assert.equal(timing.isolate, undefined);
  for (const attempt of timing.attempts!) assert.match(attempt.isolate!, /^[0-9a-f]{8}$/);
});

test("an issuer has two circuits, each with objects of its own: an isolate that has them all keeps the key of the last proof", async () => {
  const { verifier, asked, opened } = await site([loads(true)]);
  // Devices that have the newer circuits and devices that do not yet, in turn.
  const proofs = [G2, G2V2, G3, G3V2, G2, G2V2, G2V2, G3V2, G3];
  const cold: (boolean | undefined)[] = [];
  for (const proof of proofs) {
    const timing: VerificationTiming = {};
    assert.equal(await verifier.verify(...proof, timing, challengeOf(6)), true);
    cold.push(timing.cold);
  }
  assert.deepEqual(asked, ["g2-3", "g2v2-3", "g3-3", "g3v2-3", "g2-3", "g2v2-3", "g2v2-3", "g3v2-3", "g3-3"]);
  assert.deepEqual(cold, [true, true, true, true, true, true, undefined, true, true], "only the key loaded last is kept");
  assert.deepEqual(opened, proofs.filter((_, i) => cold[i]).map(([circuit]) => digestOf(circuit)), "each took the place of the one before, and was loaded again when its turn came");
});

test("a challenge has every circuit's key loaded in turn in an isolate that has all the objects, and the last one stays", async () => {
  const { verifier, asked, opened } = await site([loads(true)]);
  await verifier.warm(challengeOf(6));
  assert.deepEqual(asked.splice(0), OBJECTS.map((circuit) => `warm ${circuit}-3`));
  assert.deepEqual(opened.splice(0), CIRCUIT_NAMES.map(digestOf));
  const last: VerificationTiming = {};
  assert.equal(await verifier.verify(...G3V2, last, challengeOf(6)), true);
  assert.equal(last.cold, undefined);
  const other: VerificationTiming = {};
  assert.equal(await verifier.verify(...G2, other, challengeOf(6)), true);
  assert.equal(other.cold, true);
  assert.deepEqual(opened, [digestOf("card_proof_rs2048")]);
});

test("an isolate's objects do not load two keys at once, whichever circuits their proofs are of", async () => {
  let now = 0;
  let most = 0;
  const { verifier, opened } = await site([async () => {
    most = Math.max(most, ++now);
    await new Promise((resolve) => setTimeout(resolve, 20));
    now--;
    return answers(true);
  }]);
  // The second proof of the older G3 circuit waits behind the first in the same object, and has its key still.
  assert.deepEqual(await Promise.all([G3, G3V2, G2, G2V2, G3].map((proof) => verifier.verify(...proof))), [true, true, true, true, true]);
  assert.deepEqual([...opened].sort(), CIRCUIT_NAMES.map(digestOf).sort());
  assert.equal(most, 1);
});

test("a load that was taken over and ends after all does not leave two keys", async (t) => {
  const pass = fakeTime(t);
  try {
    let end!: () => void;
    const stalled = new Promise<void>((resolve) => { end = resolve; });
    const { objects, env, opened } = await site([async () => { await stalled; return answers(true); }, loads(true)]);
    const older = digestOf("card_proof_rs4096");
    const newer = digestOf("card_proof_rs4096_v2");
    const one = env.WORKER_VERIFIER.getByName("g3-1", { locationHint: "apac" });
    const two = env.WORKER_VERIFIER.getByName("g3v2-1", { locationHint: "apac" });
    assert.equal(objects.size, 2);
    const slow = one.warm(older);
    await pass(0);
    const takesOver = two.warm(newer);
    for (let i = 0; i < 110; i++) await pass(50);
    assert.equal(await takesOver, null);
    end();
    assert.equal(await slow, null);
    assert.deepEqual(opened, [older, newer]);
    const again = two.warm(newer);
    await pass(0);
    assert.equal(await again, null);
    assert.deepEqual(opened, [older, newer, newer], "the key loaded last took the other's place");
  } finally {
    t.mock.timers.reset();
  }
});

test("a challenge does not load the key of a circuit its record may not use", async () => {
  const stopped = CIRCUITS_STOPPED.test as Record<string, string>;
  stopped.card_proof_rs4096 = "2026-12-26";
  try {
    const { verifier, asked } = await site([loads(true)]);
    await verifier.warm(challengeOf(0));
    assert.deepEqual(asked, ["warm g2-1", "warm g2v2-1", "warm g3v2-1"]);
  } finally {
    delete stopped.card_proof_rs4096;
  }
});

test("a version passes its check once, by its own code alone, and one that does not is checked ten times", async () => {
  const { checkVerifier } = await import("../src/verifier-check.ts" as string) as { checkVerifier(env: unknown): Promise<void> };
  const right = async (): Promise<KeyVerifier> => ({ verify: (proof) => ALL.some(([, valid]) => Buffer.compare(valid, proof) === 0) });
  // The check asks the front of its own copy of the module, and the objects are those of `site`, which run "v1".
  const check = async (verifier: Load, id: string, times: number) => {
    const { env } = await site([verifier]);
    let file = "";
    let runs = 0;
    const DATA = { get: async () => file === "" ? null : { json: async () => JSON.parse(file) as unknown }, put: async (_: string, body: string) => { runs++; file = body; } };
    for (let i = 0; i < times; i++) await checkVerifier({ ...env, DATA, CF_VERSION_METADATA: { id } });
    const { version, passed, tries, proofs } = JSON.parse(file) as VerifierCheck;
    return { runs, version, passed, tries, proofs };
  };
  // One of each circuit, the older ones too: published records name them.
  const verdicts = (valid: boolean | null, changed: boolean | null) => CIRCUIT_NAMES.map((circuit) => ({ issuer: CIRCUITS[circuit].issuer, valid, changed }));
  assert.deepEqual(await check(right, "v1", 3), { runs: 1, version: "v1", passed: true, tries: 1, proofs: verdicts(true, false) });
  assert.deepEqual(await check(right, "v2", 12), { runs: 10, version: "v2", passed: false, tries: 10, proofs: verdicts(null, null) });
  assert.deepEqual(await check(loads(true), "v1", 1), { runs: 1, version: "v1", passed: false, tries: 1, proofs: verdicts(true, true) });
  assert.deepEqual(await check("key_rejected", "v1", 1), { runs: 1, version: "v1", passed: false, tries: 1, proofs: verdicts(null, null) });
});

test("a check sends its proofs one at a time: objects that share an isolate verify in turn, and a proof's time is not spent waiting for another of the check", async () => {
  const { checkVerifier } = await import("../src/verifier-check.ts" as string) as { checkVerifier(env: unknown): Promise<void> };
  const { env, asked } = await site([loads(true)]);
  await checkVerifier({ ...env, DATA: { get: async () => null, put: async () => {} }, CF_VERSION_METADATA: { id: "v1" } });
  assert.deepEqual(asked, OBJECTS.flatMap((circuit) => [`${circuit}-1`, `${circuit}-1`]));
});

test("a failure and then a timeout is a failure", async (t) => {
  const pass = fakeTime(t);
  const { verifier } = await site(["wasm_trap", () => new Promise<never>(() => {})]);
  const done = assert.rejects(verifier.verify(...G2), (e) => !(e instanceof VerifiersBusy) && /wasm_trap/.test(String(e)));
  await pass(25_000);
  await done;
});

test("an object does not verify a proof whose caller has stopped waiting", async (t) => {
  const pass = fakeTime(t);
  let verified = 0;
  let open!: () => void;
  const gate = new Promise<void>((resolve) => { open = resolve; });
  const { env } = await site([async () => { await gate; return { verify: () => { verified++; return true; } }; }]);
  const object = env.WORKER_VERIFIER.getByName("g2-1", { locationHint: "apac" });
  const { verificationKeySha256 } = CIRCUITS.card_proof_rs2048;
  const late = object.verify(verificationKeySha256, new Uint8Array(1), new Uint8Array(1), Date.now() + 1_000);
  const inTime = object.verify(verificationKeySha256, new Uint8Array(1), new Uint8Array(1), Date.now() + 5_000);
  await pass(1_000);
  open();
  const { isolate: _, ...lateAnswer } = await late;
  assert.deepEqual(lateAnswer, { verdict: null, reason: "timeout", cold: true, version: "v1" });
  assert.equal((await inTime).verdict, "valid");
  assert.equal(verified, 1);
});

test("a setting that is not one of its values verifies nothing", async () => {
  const { env } = await site([loads(true)]);
  assert.equal(await workerVerifierOf(env).verify(...G2), true);
  for (const wrong of [{ WORKER_VERIFIERS_PER_ISSUER: "0" }, { WORKER_VERIFIERS_PER_ISSUER: "10" }]) {
    await assert.rejects(workerVerifierOf({ ...env, ...wrong }).verify(...G2), /WORKER_VERIFIERS_PER_ISSUER/);
    await assert.rejects(workerVerifierOf({ ...env, ...wrong }).warm(challengeOf(0)), /WORKER_VERIFIERS_PER_ISSUER/);
  }
});

test("a deploy waits for its own version's check, and only a passed one ends the wait", () => {
  const proofs = [{ issuer: "G2", valid: true, changed: false }];
  const file = { version: "a", checked: "2026-12-26T00:00:00.000Z", passed: true, proofs };
  assert.equal(readCheck(file, "a"), "passed");
  for (const other of [{ ...file, version: "b" }, { ...file, passed: false }, { ...file, passed: "true" }, {}, null, []]) assert.notEqual(readCheck(other, "a"), "passed");
});

test("the settings the deploy checks are the ones the Worker takes", () => {
  checkVerifierSettings(configuredVerifiers());
  for (const wrong of ["0", "10", 4, undefined]) assert.throws(() => checkVerifierSettings({ test: "4", production: wrong }));
});

test("a proof of the wrong size, or with a public input that is not one, is invalid and no object is asked", async () => {
  const { env } = await site([loads(true)]);
  const verifier = workerVerifierOf({ ...env, WORKER_VERIFIER: { getByName: () => assert.fail("an object was asked") } });
  const [circuit, valid, inputs] = G2;
  assert.equal(await verifier.verify("toString", valid, inputs), false);
  assert.equal(await verifier.verify(circuit, read("short.proof"), inputs), false);
  assert.equal(await verifier.verify(circuit, valid, inputs.slice(1)), false);
  assert.equal(await verifier.verify(circuit, valid, [new Uint8Array(31), ...inputs.slice(1)]), false);
  assert.equal(await verifier.verify(circuit, valid, [new Uint8Array(32).fill(255), ...inputs.slice(1)]), false);
});

test("the circuit table agrees with the proof verification specification", () => {
  const spec = readFileSync(new URL("../../spec/proof-verification.md", import.meta.url), "utf8");
  const rows = [...spec.matchAll(/^\| `(card_proof_\w+)` \| `(G\d+)` \| (\d+) \| (\d+) \| `([a-f0-9]{64})` \| `[a-f0-9]{40}` \|$/gm)]
    .map(([, name, issuer, count, length, digest]) => [name!, {
      issuer: issuer!, publicInputCount: Number(count), proofLength: Number(length), verificationKeySha256: digest!,
    }] as const);
  assert.equal(rows.length, 4);
  assert.deepEqual(CIRCUITS, Object.fromEntries(rows));
  assert.deepEqual(Object.keys(CIRCUITS), rows.map(([name]) => name), "in the order of the table");
  // A device proves with the last row of its issuer, and only those have a proving key.
  assert.deepEqual(Object.keys(PROVING_KEYS), [currentCircuit("G2"), currentCircuit("G3")]);
  assert.deepEqual([currentCircuit("G2"), currentCircuit("G3")], ["card_proof_rs2048_v2", "card_proof_rs4096_v2"]);
});
