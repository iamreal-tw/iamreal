import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setImmediate as turn } from "node:timers/promises";
import { test } from "node:test";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";
import type { ContainerVerifier } from "../src/verify.ts";
import type { VerificationTiming } from "../src/submit-timing.ts";

// Exercise the actual DO and the Worker's stub adapter. Only the runtime
// base class and the two ends of the transport are simulated.
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== "cloudflare:workers") return next(name, context);
    const base = "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }";
    return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(base) };
  },
});
const modulePath = "../src/proof-container.ts";
const { ProofContainer, proofVerifierOf } = await import(modulePath) as {
  ProofContainer: new (ctx: unknown, env: unknown) => { fetch(request: Request): Promise<Response> };
  proofVerifierOf(env: unknown): ContainerVerifier;
};
hooks.deregister();
Object.assign(globalThis, { scheduler: { wait: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)) } });

function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => { open = resolve; });
  return { open, wait };
}

type Port = (op: string, init: RequestInit) => Promise<Response>;
const valid = () => new Response("valid\n");
const warmed = (cold = false) => new Response(null, {
  status: 204, headers: cold ? { "X-Iamreal-Verifier-Cold": "1" } : {},
});

function site(port: Port, stubError?: (attempt: number) => Error | undefined) {
  let stubs = 0;
  const calls: string[] = [];
  const instances: string[] = [];
  const observations: { issuer: string; through: number; wakeDay?: number }[] = [];
  const container = {
    running: false,
    start() { calls.push("start"); this.running = true; },
    async setInactivityTimeout() {},
    getTcpPort() {
      return { fetch(url: string, init: RequestInit) {
        const op = new URL(url).pathname.split("/")[1]!;
        calls.push(op);
        return port(op, init);
      } };
    },
  };
  const env = {
    PROOF_LOG_KIND: "test", SUBMIT_TIMING: "1",
    VERIFIER_STATS: {
      getByName() {
        return { observe(issuer: string, through: number, wakeDay?: number) { observations.push({ issuer, through, wakeDay }); } };
      },
    },
    PROOF_CONTAINER: {
      getByName(name: string) {
        // One object stands for all of an issuer's instances: these tests are about what one does.
        if (/^proof-g3-[1-4]$/.test(name)) {
          const error = stubError?.(++stubs);
          instances.push(name);
          return { fetch: async (request: Request) => {
            if (error) throw error;
            return g3.fetch(request);
          } };
        }
        assert.match(name, /^proof-g2-[1-4]$/);
        return { fetch: (request: Request) => g2.fetch(request) };
      },
    },
  };
  const background: Promise<unknown>[] = [];
  const waitUntil = (work: Promise<unknown>) => { background.push(work); };
  const g3 = new ProofContainer({ container, waitUntil }, env);
  const g2 = new ProofContainer({ waitUntil, container: { ...container, running: true, getTcpPort: () => ({
    fetch: async (url: string) => url.includes("/warm/") ? warmed() : valid(),
  }) } }, env);
  const verifier = proofVerifierOf(env);
  function submit(timing?: VerificationTiming, circuit: keyof typeof CIRCUITS = "card_proof_rs4096") {
    const row = CIRCUITS[circuit];
    const inputs = Array.from({ length: row.publicInputCount }, (_, i) => {
      const field = new Uint8Array(32);
      field[31] = i;
      return field;
    });
    return verifier.verify(circuit, new Uint8Array(row.proofLength).fill(42), inputs, timing);
  }
  return { calls, instances, observations, background, submit, warm: verifier.warm, container };
}

test("the first submission waits for both HTTP and the key, independently per issuer", async () => {
  const health = gate(), key = gate();
  const { calls, warm, submit } = site(async (op) => {
    if (op === "health") await health.wait;
    if (op === "warm") { await key.wait; return warmed(true); }
    return valid();
  });
  const waking = warm();
  const firstMetrics: VerificationTiming = { detailed: false };
  const first = submit(firstMetrics);
  await turn();
  assert.deepEqual(calls, ["start", "health"]);
  health.open();
  await turn();
  const secondMetrics: VerificationTiming = { detailed: false };
  const second = submit(secondMetrics);
  const duplicate = warm();
  assert.equal(await submit(undefined, "card_proof_rs2048"), true);
  await turn();
  assert.deepEqual(calls, ["start", "health", "warm"]);
  key.open();
  await Promise.all([waking, duplicate]);
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.deepEqual(calls, ["start", "health", "warm", "verify", "verify"]);
  assert.deepEqual(firstMetrics, { detailed: false, cold: true });
  assert.deepEqual(secondMetrics, firstMetrics);
  const warmMetrics: VerificationTiming = { detailed: false };
  assert.equal(await submit(warmMetrics), true);
  assert.deepEqual(warmMetrics, { detailed: false });
});

test("a shared warm counts one wake and extends the awake estimate on crossing a minute", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-13T15:59:58Z") });
  const hold = gate();
  const { warm, observations } = site(async (op) => {
    if (op === "warm") { await hold.wait; return warmed(true); }
    return valid();
  });
  const first = warm();
  await turn();
  const joined = warm();
  t.mock.timers.tick(3_000);
  hold.open();
  await Promise.all([first, joined]);
  await turn();
  assert.deepEqual(observations.filter(({ issuer }) => issuer === "G3"), [
    { issuer: "G3", through: Date.parse("2026-12-13T16:04:00Z") / 60_000, wakeDay: Date.UTC(2026, 11, 13) / 86_400_000 },
    { issuer: "G3", through: Date.parse("2026-12-13T16:05:00Z") / 60_000, wakeDay: undefined },
  ]);
});

test("verification arriving first loads on demand and suppresses a later warm", async () => {
  const hold = gate();
  const { calls, warm, submit } = site(async (op) => {
    if (op === "verify") await hold.wait;
    return valid();
  });
  const first = submit();
  await turn();
  await warm();
  assert.deepEqual(calls, ["start", "health", "verify"]);
  hold.open();
  assert.equal(await first, true);
});

for (const failure of ["503", "disconnect", "setup"]) {
  test(`a failed warm (${failure}) leaves on-demand verification available`, async () => {
    const { calls, warm, submit, container } = site(async (op) => {
      if (op === "warm") {
        if (failure === "disconnect") throw new Error("Network connection lost.");
        return new Response(null, { status: 503 });
      }
      return valid();
    });
    if (failure === "setup") container.setInactivityTimeout = async () => {
      container.setInactivityTimeout = async () => {};
      throw new Error("failed to set idle timeout");
    };
    const waking = warm();
    assert.equal(await submit(), true);
    await waking;
    assert.deepEqual(calls, ["start", "health", "warm", "health", "verify"]);
  });
}

// What Cloudflare answers when it has no instance to give yet: the start itself
// returns, then `running` turns false and the calls after it reject.
for (const noticed of ["setup", "health"]) {
  test(`a container the platform could not provide yet (${noticed}) is started again within the startup budget`, async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
    const { container, submit, calls, observations } = site(async (op) => {
      if (op === "health" && !container.running) throw new Error("The container is not running, consider calling start()");
      return valid();
    });
    let starts = 0;
    let timeouts = 0;
    const start = container.start;
    container.start = function () { starts++; start.call(this); };
    container.setInactivityTimeout = async () => {
      if (starts < 3) {
        container.running = false;
        if (noticed === "setup") throw new Error("There is no container instance that can be provided to this Durable Object, try again later");
      }
      timeouts = starts;
    };
    const result = submit();
    result.catch(() => {});
    // On past the end of the budget, so that a startup that gives up is seen to.
    for (let ms = 0; ms <= 20_000; ms += 100) { await turn(); t.mock.timers.tick(100); }
    assert.equal(await result, true);
    assert.equal(calls.filter((op) => op === "verify").length, 1);
    // The container that runs has its idle timeout, and only it counts as a wake.
    assert.equal(timeouts, 3);
    await turn();
    assert.equal(observations.filter(({ wakeDay }) => wakeDay !== undefined).length, 1);
  });
}

test("a container the platform never provides fails after one replay, without a start for every probe", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { container, submit, calls, instances } = site(async () => valid());
  container.setInactivityTimeout = async () => {
    container.running = false;
    throw new Error("There is no container instance that can be provided to this Durable Object, try again later");
  };
  let ended = false;
  const result = assert.rejects(submit()).then(() => { ended = true; });
  for (let ms = 0; ms < 29_900; ms += 100) { await turn(); t.mock.timers.tick(100); }
  await turn();
  assert.equal(ended, false);
  t.mock.timers.tick(100);
  await result;
  // Ten seconds for the first attempt and twenty for the replay, a second between starts.
  assert.equal(instances.length, 2);
  assert.equal(calls.length, 30);
  assert.ok(calls.every((op) => op === "start"));
});

test("a startup that hangs in setup has an absolute 10s, and 20s on the replay", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { container, submit, calls, instances } = site(async () => valid());
  container.setInactivityTimeout = () => new Promise(() => {});
  const result = assert.rejects(submit());
  await turn();
  t.mock.timers.tick(9_999);
  await turn();
  assert.equal(instances.length, 1);
  t.mock.timers.tick(1);
  await turn();
  assert.equal(instances.length, 2);
  t.mock.timers.tick(20_000);
  await result;
  assert.deepEqual(calls, ["start"]);
});

test("35s includes the remaining key wait even when the port ignores cancellation", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const hold = gate();
  const { submit, warm, calls } = site(async (op) => {
    if (op === "warm") { await hold.wait; return warmed(); }
    return valid();
  });
  const waking = warm();
  await turn();
  const result = assert.rejects(submit());
  await turn();
  t.mock.timers.tick(35_000);
  hold.open();
  await result;
  await waking;
  assert.deepEqual(calls, ["start", "health", "warm"]);
});

test("a warm outlasts the verifier's 60s key load, so later submissions still find the key", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const key = gate();
  const { submit, warm, calls, background } = site(async (op) => {
    if (op === "warm") { await key.wait; return warmed(true); }
    return valid();
  });
  const waking = warm();
  await turn();
  // The object keeps the load alive itself, even if the Worker disconnects.
  let released = false;
  void Promise.all(background).then(() => { released = true; });
  t.mock.timers.tick(60_000);
  await turn();
  assert.equal(released, false);
  const timing: VerificationTiming = { detailed: false };
  const verification = submit(timing);
  await turn();
  key.open();
  await waking;
  assert.equal(await verification, true);
  assert.deepEqual(calls, ["start", "health", "warm", "verify"]);
  assert.deepEqual(timing, { detailed: false, cold: true });
});

const transient = () => Object.assign(new Error("disconnected"), { retryable: true });

test("a replay preserves the cold flag from its first attempt with detailed timings disabled", async () => {
  const hold = gate();
  let tries = 0;
  const { submit, warm, calls } = site(async (op, init) => {
    if (op === "warm") { await hold.wait; return warmed(true); }
    if (op === "verify") {
      assert.equal(new Headers(init.headers).has("X-Iamreal-Submit-Timing"), false);
      if (++tries === 1) throw transient();
    }
    return valid();
  });
  const timing: VerificationTiming = { detailed: false };
  const waking = warm();
  const verification = submit(timing);
  await turn();
  hold.open();
  await waking;
  assert.equal(await verification, true);
  assert.deepEqual(calls, ["start", "health", "warm", "verify", "health", "verify"]);
  assert.deepEqual(timing, { detailed: false, cold: true });
});
test("a stale port is probed again and only the exact verification bytes are replayed", async () => {
  const bodies: Buffer[] = [];
  const { submit, calls } = site(async (op, init) => {
    if (op === "verify") {
      assert.equal(new Headers(init.headers).has("X-Iamreal-Retry-By"), false);
      bodies.push(Buffer.from(init.body as ArrayBuffer));
      if (bodies.length === 1) throw new Error("Network connection lost.");
    }
    return valid();
  });
  assert.equal(await submit(), true);
  assert.deepEqual(calls, ["start", "health", "verify", "health", "verify"]);
  assert.equal(bodies[0]!.length, 114283);
  assert.equal(bodies[0]![0], 42);
  assert.equal(bodies[0]!.at(-1), 39);
  assert.deepEqual(bodies[0], bodies[1]);
});

test("a replay to an instance that is loading its key waits for the warm instead of probing it", async () => {
  const key = gate();
  let loading = false;
  let replays = 0;
  const { submit, warm, calls } = site(async (op) => {
    // Python answers one request at a time.
    if (op === "health" && loading) throw new Error("no answer while the key loads");
    if (op === "warm") { loading = true; await key.wait; loading = false; return warmed(true); }
    return valid();
  }, () => replays++ === 1 ? transient() : undefined);
  const waking = warm();
  await turn();
  const result = submit();
  await turn();
  key.open();
  await waking;
  assert.equal(await result, true);
  assert.deepEqual(calls, ["start", "health", "warm", "verify"]);
});

for (const message of [
  "Container is taking too long to accept the connection; the application could be overwhelmed with load",
  "The container is not listening in the TCP address 10.0.0.1:8080",
  "The container is not running, consider calling start()",
]) {
  test(`a proof the container never accepted is replayed (${message.slice(0, 40)})`, async () => {
    let tries = 0;
    const { submit, instances } = site(async (op) => {
      if (op === "verify" && ++tries === 1) throw new Error(message);
      return valid();
    });
    assert.equal(await submit(), true);
    assert.equal(tries, 2);
    assert.notEqual(instances[0], instances[1]);
  });
}

test("a replay goes to another instance of the issuer", async () => {
  let tries = 0;
  const { submit, instances } = site(async (op) => {
    if (op === "verify" && ++tries % 2 === 1) throw transient();
    return valid();
  });
  for (let i = 0; i < 20; i++) assert.equal(await submit(), true);
  assert.equal(instances.length, 40);
  for (let i = 0; i < 40; i += 2) assert.notEqual(instances[i], instances[i + 1]);
});

test("a verification whose container never starts is replayed once, on another instance", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { container, submit, calls, instances } = site(async () => valid());
  const start = Date.now();
  container.setInactivityTimeout = async () => {
    if (Date.now() - start < 10_000) {
      container.running = false;
      throw new Error("There is no container instance that can be provided to this Durable Object, try again later");
    }
  };
  const timing: VerificationTiming = {};
  const result = submit(timing);
  for (let ms = 0; ms < 11_000; ms += 100) { await turn(); t.mock.timers.tick(100); }
  assert.equal(await result, true);
  assert.equal(calls.filter((op) => op === "verify").length, 1);
  assert.equal(instances.length, 2);
  assert.notEqual(instances[0], instances[1]);
  assert.equal(timing.retryStage, "start");
});

test("a retryable stub failure is replayed on a fresh stub", async () => {
  const { submit, calls } = site(async () => valid(), (n) => n === 2 ? transient() : undefined);
  assert.equal(await submit(), true);
  assert.equal(await submit(), true);
  assert.deepEqual(calls, ["start", "health", "verify", "verify"]);
});

test("a container stopped while its key loads, and not provided again, has its verification replayed", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const key = gate();
  let provided = true;
  const { container, submit, warm, calls, instances } = site(async (op) => {
    if (op === "warm") { await key.wait; provided = container.running = false; throw new Error("Network connection lost."); }
    return valid();
  });
  container.setInactivityTimeout = async () => {
    if (!provided) { container.running = false; throw new Error("There is no container instance that can be provided to this Durable Object, try again later"); }
  };
  const waking = warm();
  await turn();
  const result = submit();
  result.catch(() => {});
  await turn();
  const before = instances.length;
  key.open();
  await waking;
  for (let ms = 0; ms < 20_000; ms += 100) { await turn(); t.mock.timers.tick(100); }
  provided = true;
  for (let ms = 0; ms < 2_000; ms += 100) { await turn(); t.mock.timers.tick(100); }
  assert.equal(await result, true);
  assert.equal(instances.length, before + 1);
  assert.equal(calls.filter((op) => op === "verify").length, 1);
});

for (const order of ["stub-port", "port-stub", "port-port", "stub-stub"]) {
  test(`one retry shared by both transports (${order})`, async () => {
    let stubs = 0;
    const { submit, calls } = site(async (op) => {
      if (op === "verify") throw transient();
      return valid();
    }, (n) => {
      stubs = n;
      return order.split("-")[n - 1] === "stub" ? transient() : undefined;
    });
    await assert.rejects(submit());
    assert.equal(stubs, 2);
    assert.equal(calls.filter((op) => op === "verify").length, order.split("-").filter((op) => op === "port").length);
  });
}

test("overload, abort, unknown errors, HTTP failures and verdicts are never retried", async () => {
  for (const outcome of [
    Object.assign(transient(), { overloaded: true }), new DOMException("aborted", "AbortError"),
    new Error("bad input"), new Response(null, { status: 503 }), new Response("wrong"), new Response("invalid\n"),
  ]) {
    const { submit, calls } = site(async (op) => {
      if (op !== "verify") return valid();
      if (outcome instanceof Error) throw outcome;
      return outcome;
    });
    assert.equal(await submit().catch(() => false), false);
    assert.deepEqual(calls, ["start", "health", "verify"]);
  }
  let stubs = 0;
  const { submit } = site(async () => valid(), (n) => {
    stubs = n;
    return Object.assign(transient(), { cause: { overloaded: true } });
  });
  await assert.rejects(submit());
  assert.equal(stubs, 1);
});

test("a re-probe uses only what remains of the original 35s", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { submit, calls } = site(async (op) => {
    if (op === "verify") {
      t.mock.timers.tick(34_900);
      throw transient();
    }
    if (calls.length > 3) t.mock.timers.tick(101);
    return valid();
  });
  await assert.rejects(submit());
  assert.deepEqual(calls, ["start", "health", "verify", "health"]);
});

test("timings separate startup from the remaining warm wait, including a successful retry", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const key = gate();
  let tries = 0;
  const { warm, submit } = site(async (op) => {
    if (op === "health") t.mock.timers.tick(25);
    if (op === "warm") { await key.wait; return warmed(); }
    if (op === "verify" && ++tries === 1) throw transient();
    return valid();
  });
  const timing: VerificationTiming = {};
  const waking = warm();
  const first = submit(timing);
  await turn();
  t.mock.timers.tick(1350);
  key.open();
  await waking;
  assert.equal(await first, true);
  assert.deepEqual({ ...timing, roundTripMs: 0 }, {
    coldStart: true, readyMs: 50, joinedStart: true, joinedWarm: true, warmWaitMs: 1350,
    stage: "reply", retryStage: "port", retryable: true, overloaded: false, status: 200, roundTripMs: 0,
  });
});

test("failed port and stub calls report only fixed stages and flags", async () => {
  for (const stage of ["port", "stub"]) {
    const timing: VerificationTiming = {};
    const { submit } = site(async (op) => {
      if (op === "verify") throw new Error("private details");
      return valid();
    }, () => stage === "stub" ? Object.assign(transient(), { overloaded: true }) : undefined);
    await assert.rejects(submit(timing));
    assert.equal(timing.stage, stage);
    assert.equal(timing.overloaded, stage === "stub");
    assert.doesNotMatch(JSON.stringify(timing), /private details|disconnected/);
  }
});

test("a running container still waits for its port and may start again after idle", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  let probes = 0;
  const { container, submit, calls } = site(async (op) => {
    if (op === "health" && ++probes === 1) throw new Error("connection refused");
    return valid();
  });
  container.running = true;
  const first = submit();
  await turn();
  assert.deepEqual(calls, ["health"]);
  t.mock.timers.tick(100);
  assert.equal(await first, true);
  container.running = false;
  assert.equal(await submit(), true);
  assert.deepEqual(calls, ["health", "health", "verify", "start", "health", "verify"]);
});

test("a failed stub cannot start a second budget or retry an abort", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  for (const failure of ["deadline", "AbortError", "TimeoutError"]) {
    let stubs = 0;
    const { submit } = site(async () => valid(), (n) => {
      stubs = n;
      if (failure === "deadline") t.mock.timers.tick(35_000);
      return Object.assign(transient(), { name: failure });
    });
    await assert.rejects(submit());
    assert.equal(stubs, 1);
  }
});

test("a warm failure clears the shared wait and a subsequent warm can succeed", async () => {
  let loads = 0;
  const { warm, submit, calls } = site(async (op, init) => {
    assert.equal(new Headers(init.headers).has("X-Iamreal-Retry-By"), false);
    if (op !== "warm") return valid();
    assert.equal((init.body as ArrayBuffer).byteLength, 0);
    if (++loads === 1) throw new DOMException("cancelled", "AbortError");
    return warmed();
  });
  await warm();
  await warm();
  assert.equal(await submit(), true);
  assert.deepEqual(calls, ["start", "health", "warm", "health", "warm", "verify"]);
});

test("a 200 is not a verdict until EOF within the same 35s, even after retry", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  let cancelled = false;
  let tries = 0;
  const { submit, calls } = site(async (op) => {
    if (op !== "verify") return valid();
    if (++tries === 1) {
      t.mock.timers.tick(34_900);
      throw transient();
    }
    return new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode("valid\n")); },
      cancel() { cancelled = true; },
    }));
  });
  const result = assert.rejects(submit());
  await turn();
  t.mock.timers.tick(100);
  await result;
  assert.equal(cancelled, true);
  assert.deepEqual(calls, ["start", "health", "verify", "health", "verify"]);
});
