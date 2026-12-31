import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setImmediate as turn } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";
import type { TreeKeys } from "../src/crl.ts";
import { VerifiersBusy, type ContainerVerifier } from "../src/verify.ts";
import type { VerificationTiming } from "../src/submit-timing.ts";
import { withG3Second } from "./second-circuit.ts";

// Exercise the actual DO and the Worker's choice of instance. Only the runtime
// base class and the containers are simulated.
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== "cloudflare:workers") return next(name, context);
    const base = "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }";
    return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(base) };
  },
});
const modulePath = "../src/proof-container.ts";
const { ProofContainer, crlTreeBuilderOf, proofVerifierOf } = await import(modulePath) as {
  ProofContainer: new (ctx: unknown, env: unknown) => { fetch(request: Request): Promise<Response> };
  proofVerifierOf(env: unknown): ContainerVerifier;
  crlTreeBuilderOf(env: unknown, timeoutMs: number): (keys: TreeKeys) => Promise<Uint8Array>;
};
hooks.deregister();
Object.assign(globalThis, { scheduler: { wait: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)) } });

function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => { open = resolve; });
  return { open, wait };
}

const PRIMARY = "proof-g3-primary";
const STANDBY = "proof-g3-standby";
const TREE = "crl-tree";
const CRL_TREE_TIMEOUT_MS = 240_000; // As src/target.ts, which the Node tests do not import.
const NO_INSTANCE = "There is no container instance that can be provided to this Durable Object, try again later";
const valid = () => new Response("valid\n");
const warmed = (cold = false) => new Response(null, {
  status: 204, headers: cold ? { "X-Iamreal-Verifier-Cold": "1" } : {},
});

/** What one instance's container does, which a test replaces. */
class FakeContainer {
  running = false;
  provided = true;
  stuck = false;
  keyLoaded = false;
  readonly calls: string[] = [];
  load: () => Promise<void> = async () => {};
  verify: (init: RequestInit) => Promise<Response> = async () => valid();
  tree: () => Promise<Response> = async () => new Response(new Uint8Array(32));
  start() { this.calls.push("start"); this.running = true; }
  async setInactivityTimeout() {
    if (this.provided) return;
    this.running = false;
    throw new Error(NO_INSTANCE);
  }
  getTcpPort() {
    return { fetch: async (url: string, init: RequestInit) => {
      const op = new URL(url).pathname.split("/")[1]!;
      this.calls.push(op);
      if (!this.running) throw new Error("The container is not running, consider calling start()");
      if (this.stuck) return new Promise<never>(() => {});
      if (op === "health") return new Response();
      if (op === "verify") return this.verify(init);
      if (op === TREE) return this.tree();
      const cold = !this.keyLoaded;
      if (cold) await this.load();
      this.keyLoaded = true;
      return warmed(cold);
    } };
  }
  async destroy() { this.calls.push("destroy"); this.stop(); }
  /** Cloudflare stopped it, for maintenance or a deploy. */
  stop() { this.running = this.keyLoaded = false; }
  count(op: string) { return this.calls.filter((call) => call === op).length; }
}

function site() {
  const containers = new Map<string, FakeContainer>();
  const objects = new Map<string, { fetch(request: Request): Promise<Response> }>();
  const observations: { issuer: string; through: number; wakeDay?: number }[] = [];
  const background: Promise<unknown>[] = [];
  const stub: { error?: (name: string) => Error | undefined } = {};
  const env = {
    PROOF_LOG_KIND: "test", SUBMIT_TIMING: "1",
    VERIFIER_STATS: {
      getByName: () => ({ observe(issuer: string, through: number, wakeDay?: number) { observations.push({ issuer, through, wakeDay }); } }),
    },
    PROOF_CONTAINER: {
      getByName(name: string, options?: unknown) {
        assert.deepEqual(options, name === TREE ? undefined : { locationHint: "apac" });
        const object = objects.get(name);
        assert.ok(object, name);
        return { fetch: async (request: Request) => {
          const error = stub.error?.(name);
          if (error) throw error;
          return object.fetch(request);
        } };
      },
    },
  };
  /** A new object for the instance, as when Cloudflare took the old one out of memory. */
  const place = (name: string) => objects.set(name, new ProofContainer({
    container: containers.get(name), waitUntil: (work: Promise<unknown>) => { background.push(work); },
  }, env));
  for (const name of [PRIMARY, STANDBY, "proof-g2-primary", "proof-g2-standby", TREE]) {
    containers.set(name, new FakeContainer());
    place(name);
  }
  const verifier = proofVerifierOf(env);
  const buildTree = crlTreeBuilderOf(env, CRL_TREE_TIMEOUT_MS);
  function submit(timing?: VerificationTiming, circuit: keyof typeof CIRCUITS = "card_proof_rs4096") {
    const row = CIRCUITS[circuit];
    const inputs = Array.from({ length: row.publicInputCount }, (_, i) => {
      const field = new Uint8Array(32);
      field[31] = i;
      return field;
    });
    return verifier.verify(circuit, new Uint8Array(row.proofLength).fill(42), inputs, timing);
  }
  return {
    primary: containers.get(PRIMARY)!, standby: containers.get(STANDBY)!, containers, observations, background, stub, place,
    treeContainer: containers.get(TREE)!, buildTree: () => buildTree({ count: 0, words: new Uint32Array() }),
    submit, warm: verifier.warm, keepAwake: (perIssuer = 1) => verifier.keepAwake(perIssuer),
  };
}

/** Lets simulated time pass, in steps short enough for each timer that a step starts. */
async function pass(t: TestContext, ms: number) {
  for (let passed = 0; passed < ms; passed += 100) { await turn(); t.mock.timers.tick(100); }
  await turn();
}
/** AbortSignal.timeout is not mocked, and does not fire in these tests. */
const mockTime = (t: TestContext) => t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
const quiet = (t: TestContext) => t.mock.method(console, "error", () => {});

test("an awake primary verifies the proof itself, and the standby is not started", async () => {
  const { primary, standby, keepAwake, warm, submit } = site();
  await keepAwake();
  await warm();
  const timing: VerificationTiming = { detailed: false };
  assert.equal(await submit(timing), true);
  assert.equal(primary.count("start"), 1);
  assert.equal(primary.count("verify"), 1);
  assert.deepEqual(standby.calls, []);
  assert.deepEqual(timing, { detailed: false, attempts: [], status: 200 });
});

test("a primary that runs on after its object left memory is still ready", async () => {
  const { primary, standby, keepAwake, submit, place } = site();
  await keepAwake();
  place(PRIMARY);
  assert.equal(await submit(), true);
  assert.equal(primary.count("start"), 1);
  assert.deepEqual(standby.calls, []);
});

test("the schedule starts a primary that was stopped, and only the primaries", async () => {
  const { primary, containers, keepAwake } = site();
  await keepAwake();
  primary.stop();
  await keepAwake();
  assert.equal(primary.running && primary.keyLoaded, true);
  assert.equal(primary.count("start"), 2);
  assert.equal(containers.get("proof-g2-primary")!.count("start"), 1);
  for (const name of [STANDBY, "proof-g2-standby"]) assert.deepEqual(containers.get(name)!.calls, []);
});

test("the setting keeps both of each issuer's instances awake, or none", async () => {
  const { containers, keepAwake } = site();
  await keepAwake(0);
  for (const container of containers.values()) assert.deepEqual(container.calls, []);
  await keepAwake(2);
  for (const [name, container] of containers) assert.equal(container.keyLoaded, name !== TREE, name);
});

test("the schedule says in the live log which primary has no instance, and tries again the next time", async (t) => {
  mockTime(t);
  const log = quiet(t);
  const { primary, keepAwake } = site();
  primary.provided = false;
  const round = keepAwake();
  await pass(t, 2_000);
  await round;
  assert.deepEqual(log.mock.calls.map(({ arguments: [line] }) => JSON.parse(String(line))), [
    { event: "verifier_not_ready", instance: PRIMARY, reason: "no_instance" },
  ]);
  await pass(t, 20_000);
  primary.provided = true;
  const next = keepAwake();
  await pass(t, 2_000);
  await next;
  assert.equal(primary.keyLoaded, true);
  assert.equal(log.mock.callCount(), 1);
});

test("with none kept awake, a challenge starts the primary alone, and the standby stays asleep while the primary loads", async (t) => {
  mockTime(t);
  const { primary, standby, keepAwake, warm, submit } = site();
  await keepAwake(0);
  const key = gate();
  primary.load = () => key.wait;
  const asked = [warm(), warm()];
  await pass(t, 10_000);
  assert.equal(primary.count("start"), 1);
  assert.deepEqual(standby.calls, []);
  key.open();
  await pass(t, 2_000);
  await Promise.all(asked);
  assert.equal(await submit(), true);
  assert.equal(primary.count("verify"), 1);
  assert.deepEqual(standby.calls, []);
});

test("a challenge starts the standby when the primary gets no instance", async (t) => {
  mockTime(t);
  const { primary, standby, warm, containers } = site();
  primary.provided = false;
  const asked = warm();
  await pass(t, 2_000);
  await asked;
  assert.equal(standby.keyLoaded, true);
  assert.deepEqual(containers.get("proof-g2-standby")!.calls, []);
});

test("a challenge leaves a primary that takes long to load alone", async (t) => {
  mockTime(t);
  const { primary, standby, warm } = site();
  primary.load = () => new Promise(() => {});
  const asked = warm();
  await pass(t, 23_000);
  await asked;
  assert.equal(primary.count("start"), 1);
  assert.deepEqual(standby.calls, []);
});

test("a challenge starts the standby when the primary fails only after some seconds", async (t) => {
  mockTime(t);
  const failures: ((primary: FakeContainer) => void)[] = [
    (primary) => { primary.load = async () => { await new Promise((resolve) => setTimeout(resolve, 5_000)); throw new Error("Network connection lost."); }; },
    (primary) => { primary.setInactivityTimeout = async () => { await new Promise((resolve) => setTimeout(resolve, 3_000)); primary.running = false; throw new Error(NO_INSTANCE); }; },
  ];
  for (const fail of failures) {
    const { primary, standby, warm } = site();
    fail(primary);
    const asked = warm();
    await pass(t, 10_000);
    await asked;
    assert.equal(standby.keyLoaded, true);
  }
});

test("a challenge starts the standby when the primary has a proof in hand", async () => {
  const { primary, standby, warm, submit } = site();
  const verdict = gate();
  primary.verify = async () => { await verdict.wait; return valid(); };
  const verification = submit();
  await turn();
  await warm();
  assert.equal(standby.keyLoaded, true);
  verdict.open();
  assert.equal(await verification, true);
});

for (const [trouble, prepare, reason] of [
  ["gets no instance", (c: FakeContainer) => { c.provided = false; }, "no_instance"],
  ["is loading its key", (c: FakeContainer) => { c.load = () => new Promise(() => {}); }, "loading"],
] as const) {
  test(`a primary that ${trouble} is not given the proof, and the standby verifies it`, async (t) => {
    mockTime(t);
    const { primary, standby, submit } = site();
    prepare(primary);
    const timing: VerificationTiming = { detailed: false };
    const result = submit(timing);
    await pass(t, 2_000);
    assert.equal(await result, true);
    assert.equal(primary.count("verify"), 0);
    assert.equal(standby.count("verify"), 1);
    assert.deepEqual(timing.attempts, [{ instance: PRIMARY, stage: "ready", reason }]);
    assert.equal(timing.cold, true);
  });
}

for (const [answer, verify, reason] of [
  ["502", async () => new Response(null, { status: 502 }), "http_502"],
  ["503", async () => new Response(null, { status: 503 }), "http_503"],
  ["a lost connection", async () => { throw new Error("Network connection lost."); }, "disconnected"],
  ["an unknown error", async () => { throw new Error("private details"); }, "unknown"],
] as const) {
  test(`a primary that answers a proof with ${answer} has it verified by the standby, byte for byte`, async () => {
    const { primary, standby, submit } = site();
    const bodies: Buffer[] = [];
    primary.verify = async (init) => { bodies.push(Buffer.from(init.body as ArrayBuffer)); return verify(); };
    standby.verify = async (init) => { bodies.push(Buffer.from(init.body as ArrayBuffer)); return valid(); };
    const timing: VerificationTiming = { detailed: false };
    assert.equal(await submit(timing), true);
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0]!.length, 114283);
    assert.equal(bodies[0]![0], 42);
    assert.equal(bodies[0]!.at(-1), 39);
    assert.deepEqual(bodies[0], bodies[1]);
    assert.deepEqual(timing.attempts, [{ instance: PRIMARY, stage: "verify", reason }]);
  });
}

test("a verification that hangs is given up in time for the standby", async (t) => {
  mockTime(t);
  const { primary, submit } = site();
  primary.verify = () => new Promise(() => {});
  const timing: VerificationTiming = {};
  let verdict: boolean | undefined;
  void submit(timing).then((answer) => { verdict = answer; });
  await pass(t, 12_100);
  assert.equal(verdict, true);
  assert.deepEqual(timing.attempts, [{ instance: PRIMARY, stage: "verify", reason: "timeout" }]);
});

test("an object that does not answer is passed over", async () => {
  const { submit, stub } = site();
  stub.error = (name) => name === PRIMARY ? Object.assign(new Error("Durable Object is overloaded."), { overloaded: true }) : undefined;
  const timing: VerificationTiming = {};
  assert.equal(await submit(timing), true);
  assert.deepEqual(timing.attempts, [{ instance: PRIMARY, stage: "stub", reason: "overloaded" }]);
});

test("when both fail at once each is probed again and gets the proof a second time, and no more", async (t) => {
  mockTime(t);
  const { primary, standby, submit } = site();
  let failing = 2;
  const flaky = async () => { if (failing-- > 0) throw new Error("Network connection lost."); return valid(); };
  primary.verify = standby.verify = flaky;
  const recovered = submit();
  await pass(t, 1_000);
  assert.equal(await recovered, true);
  // The connection was lost, so the second time starts with a health probe.
  assert.deepEqual(primary.calls, ["start", "health", "warm", "verify", "health", "warm", "verify"]);

  failing = Infinity;
  const lost = assert.rejects(submit());
  await pass(t, 1_000);
  await lost;
  assert.equal(primary.count("verify"), 4);
  assert.equal(standby.count("verify"), 3);
});

test("two proofs at once take one instance each, and a third waits for the one that is free first", async (t) => {
  mockTime(t);
  const { primary, standby, submit } = site();
  const first = gate(), second = gate();
  primary.verify = async () => { await first.wait; return valid(); };
  standby.verify = async () => { await second.wait; return valid(); };
  const results = [submit(), submit()];
  await pass(t, 100);
  const timing: VerificationTiming = { detailed: false };
  const third = submit(timing);
  await pass(t, 3_000);
  assert.deepEqual([primary.count("verify"), standby.count("verify")], [1, 1]);
  assert.deepEqual(timing.attempts, [
    { instance: PRIMARY, stage: "ready", reason: "busy" }, { instance: STANDBY, stage: "ready", reason: "busy" },
  ]);
  assert.equal(timing.cold, undefined);
  second.open();
  await pass(t, 600);
  assert.equal(await third, true);
  assert.deepEqual([primary.count("verify"), standby.count("verify")], [1, 2]);
  first.open();
  assert.deepEqual(await Promise.all(results), [true, true]);
});

test("with neither ready the proof goes to whichever is ready first", async (t) => {
  mockTime(t);
  const { primary, standby, submit } = site();
  const key = gate();
  primary.load = () => new Promise(() => {});
  standby.load = () => key.wait;
  const timing: VerificationTiming = {};
  const result = submit(timing);
  await pass(t, 12_000);
  key.open();
  await pass(t, 2_100);
  assert.equal(await result, true);
  assert.equal(primary.count("verify"), 0);
  assert.equal(standby.count("verify"), 1);
  assert.deepEqual(timing.attempts, [
    { instance: PRIMARY, stage: "ready", reason: "loading" }, { instance: STANDBY, stage: "ready", reason: "loading" },
  ]);
});

test("a submission that finds no instance ready is told to come again before the older apps give up at 30s", async (t) => {
  mockTime(t);
  const { primary, standby, submit } = site();
  primary.provided = standby.provided = false;
  let ended = false;
  const result = assert.rejects(submit(), VerifiersBusy).then(() => { ended = true; });
  await pass(t, 20_000);
  assert.equal(ended, false);
  await pass(t, 5_600);
  assert.equal(ended, true);
  await result;
  // A second between starts, not one for every probe.
  assert.ok(primary.count("start") <= 26);
  assert.equal(primary.count("verify"), 0);
});

test("a container that runs and never answers is destroyed after longer than a key load, and started again", async (t) => {
  mockTime(t);
  quiet(t);
  const { primary, keepAwake } = site();
  await keepAwake();
  primary.stuck = true;
  for (let minute = 0; minute < 2; minute++) {
    void keepAwake();
    await pass(t, 60_000);
  }
  assert.equal(primary.count("destroy"), 0);
  await pass(t, 6_000);
  assert.equal(primary.count("destroy"), 1);
  primary.stuck = false;
  await keepAwake();
  assert.equal(primary.count("start"), 2);
  assert.equal(primary.keyLoaded, true);
});

test("a container the platform could not provide yet is started again, and counts one wake", async (t) => {
  mockTime(t);
  const { primary, keepAwake, observations } = site();
  quiet(t);
  primary.provided = false;
  const round = keepAwake();
  await pass(t, 5_000);
  primary.provided = true;
  await pass(t, 2_000);
  await round;
  assert.equal(primary.keyLoaded, true);
  assert.equal(observations.filter(({ issuer, wakeDay }) => issuer === "G3" && wakeDay !== undefined).length, 1);
});

test("a load outlasts the request that began it, up to the verifier's 120s", async (t) => {
  mockTime(t);
  const { primary, keepAwake, background, submit, standby } = site();
  quiet(t);
  const key = gate();
  primary.load = () => key.wait;
  const round = keepAwake();
  await pass(t, 2_000);
  await round;
  let released = false;
  void Promise.all(background).then(() => { released = true; });
  await pass(t, 117_000);
  assert.equal(released, false);
  // Later requests join the load instead of beginning another.
  assert.equal(primary.count("warm"), 1);
  key.open();
  await pass(t, 100);
  assert.equal(released, true);
  assert.equal(await submit(), true);
  assert.equal(primary.count("verify"), 1);
  assert.deepEqual(standby.calls, []);
});

test("a load that crosses a minute extends the awake estimate", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-13T15:59:58Z") });
  const { primary, keepAwake, observations } = site();
  const key = gate();
  primary.load = () => key.wait;
  const round = keepAwake();
  await turn();
  t.mock.timers.tick(3_000);
  key.open();
  await round;
  await turn();
  assert.deepEqual(observations.filter(({ issuer }) => issuer === "G3"), [
    { issuer: "G3", through: Date.parse("2026-12-13T16:04:00Z") / 60_000, wakeDay: Date.UTC(2026, 11, 13) / 86_400_000 },
    { issuer: "G3", through: Date.parse("2026-12-13T16:05:00Z") / 60_000, wakeDay: undefined },
  ]);
});

test("a verdict is final, and each issuer has its own instances", async () => {
  const { primary, standby, containers, submit } = site();
  primary.verify = async () => new Response("invalid\n");
  assert.equal(await submit(), false);
  assert.equal(primary.count("verify"), 1);
  assert.deepEqual(standby.calls, []);
  assert.equal(await submit(undefined, "card_proof_rs2048"), true);
  assert.equal(containers.get("proof-g2-primary")!.count("verify"), 1);
  assert.equal(primary.count("verify"), 1);
});

test("while two circuits of an issuer are taken each has an instance of its own, so neither key is loaded again", async () => {
  await withG3Second(async (circuit, { verificationKeySha256 }) => {
    const s = site();
    const digests = new Map<string, Set<string>>();
    for (const name of [PRIMARY, STANDBY]) {
      const asked = new Set<string>();
      digests.set(name, asked);
      const container = s.containers.get(name)!;
      const port = container.getTcpPort.bind(container);
      container.getTcpPort = () => ({ fetch: async (url: string, init: RequestInit) => {
        const digest = new URL(url).pathname.split("/")[2];
        if (digest !== undefined) asked.add(digest);
        return port().fetch(url, init);
      } });
    }
    await s.keepAwake(1);
    for (let i = 0; i < 2; i++) {
      assert.equal(await s.submit(undefined, "card_proof_rs4096"), true);
      assert.equal(await s.submit(undefined, circuit), true);
    }
    assert.deepEqual([...digests.get(PRIMARY)!], [verificationKeySha256]);
    assert.deepEqual([...digests.get(STANDBY)!], [CIRCUITS.card_proof_rs4096.verificationKeySha256]);
    assert.equal(s.containers.get("proof-g2-standby")!.running, false);
  });
});

test("an instance that is loading one circuit's key is not ready for another's", async () => {
  await withG3Second(async (_, { verificationKeySha256 }) => {
    const loading = gate();
    const container = new FakeContainer();
    container.load = () => loading.wait;
    const object = new ProofContainer({ container, waitUntil() {} }, {
      PROOF_LOG_KIND: "test", VERIFIER_STATS: { getByName: () => ({ observe() {} }) },
    });
    const warm = (digest: string) => object.fetch(new Request(`http://container/warm/${digest}`, { method: "POST" }));
    const first = warm(CIRCUITS.card_proof_rs4096.verificationKeySha256);
    const other = warm(verificationKeySha256);
    loading.open();
    assert.equal((await first).status, 204);
    assert.equal((await other).status, 503);
    assert.equal((await warm(verificationKeySha256)).status, 204);
  });
});

test("the object answers nothing but its two operations", async () => {
  const { containers, place } = site();
  place(PRIMARY);
  const object = new ProofContainer({ container: containers.get(PRIMARY), waitUntil() {} }, {});
  for (const [method, path] of [["GET", `/verify/${CIRCUITS.card_proof_rs4096.verificationKeySha256}`], ["POST", "/health"], ["POST", `/verify/${"0".repeat(64)}`]] as const) {
    assert.equal((await object.fetch(new Request(`http://container${path}`, { method }))).status, 404);
  }
  assert.deepEqual(containers.get(PRIMARY)!.calls, []);
});

test("both issuers' trees are built when the container takes 70s to start", async (t) => {
  mockTime(t);
  const { treeContainer, buildTree } = site();
  treeContainer.provided = false;
  // One after the other, as the mirror does.
  const trees = buildTree().then(async (first) => [first, await buildTree()]);
  await pass(t, 70_000);
  treeContainer.provided = true;
  await pass(t, 2_000);
  assert.deepEqual(await trees, [new Uint8Array(32), new Uint8Array(32)]);
  assert.equal(treeContainer.count(TREE), 2);
});

test("a tree is asked for again when its object or its container is lost", async (t) => {
  mockTime(t);
  const { treeContainer, buildTree, stub } = site();
  let lost = 0;
  stub.error = () => lost++ === 0 ? new Error("Network connection lost.") : undefined;
  await buildTree();
  assert.equal(treeContainer.count(TREE), 1);

  // The container runs again before the next request, so only its health says that it is not listening yet.
  treeContainer.tree = async () => {
    treeContainer.tree = async () => new Response(new Uint8Array(32));
    throw new Error("Network connection lost.");
  };
  const probes = treeContainer.count("health");
  await buildTree();
  assert.equal(treeContainer.count(TREE), 3);
  assert.equal(treeContainer.count("health"), probes + 1);
});

test("a tree that takes 100s to build is waited for", async (t) => {
  mockTime(t);
  const { treeContainer, buildTree } = site();
  treeContainer.tree = async () => {
    await new Promise((resolve) => setTimeout(resolve, 100_000));
    return new Response(new Uint8Array(32));
  };
  const tree = buildTree();
  await pass(t, 101_000);
  assert.deepEqual(await tree, new Uint8Array(32));
  assert.equal(treeContainer.count(TREE), 1);
});

test("a container lost while it builds has time to start and build again", async (t) => {
  mockTime(t);
  const { treeContainer, buildTree } = site();
  const start = async () => {
    treeContainer.provided = false;
    await pass(t, 67_000);
    treeContainer.provided = true;
    await pass(t, 1_000);
  };
  treeContainer.tree = async () => {
    await new Promise((resolve) => setTimeout(resolve, 30_000));
    treeContainer.stop();
    treeContainer.provided = false;
    treeContainer.tree = async () => {
      await new Promise((resolve) => setTimeout(resolve, 36_000));
      return new Response(new Uint8Array(32));
    };
    throw new Error("Network connection lost.");
  };
  const tree = buildTree();
  await start();
  await pass(t, 30_000);
  await start();
  await pass(t, 37_000);
  assert.deepEqual(await tree, new Uint8Array(32));
  assert.equal(treeContainer.count(TREE), 2);
});

test("a tree that keeps failing is reported after the second try, and in time", async (t) => {
  mockTime(t);
  const { treeContainer, buildTree } = site();
  treeContainer.tree = async () => new Response(null, { status: 503 });
  await assert.rejects(buildTree(), /CRL tree builder unavailable/);
  assert.equal(treeContainer.count(TREE), 2);

  treeContainer.stop();
  treeContainer.provided = false;
  const failed = assert.rejects(buildTree(), /CRL tree build timed out/);
  await pass(t, CRL_TREE_TIMEOUT_MS);
  await failed;
  // Its object gives up too.
  await pass(t, CRL_TREE_TIMEOUT_MS);
  const calls = treeContainer.calls.length;
  await pass(t, 10_000);
  assert.equal(treeContainer.calls.length, calls);
});
