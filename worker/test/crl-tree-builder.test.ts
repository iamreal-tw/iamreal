// What builds the trees of the CRL mirror (src/crl-tree-builder.ts): the
// setting that chooses it, and what the mirror gets when the object in the
// Worker fails. The object is made up here; test/worker-crl-tree-real.test.ts
// runs the deployed one with its wasm.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { type TestContext, test } from "node:test";
import type { TreeKeys } from "../src/crl.ts";

registerHooks({
  resolve(name, context, next) {
    if (name === "#verifier-modules") return next(new URL("../src/no-verifier-modules.ts", import.meta.url).href, context);
    if (name !== "cloudflare:workers") return next(name, context);
    const base = "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }";
    return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(base) };
  },
});
const { crlTreeBuilderFor } = await import("../src/crl-tree-builder.ts" as string) as {
  crlTreeBuilderFor(env: unknown, timeoutMs: number): (keys: TreeKeys) => Promise<Uint8Array>;
};

const TIMEOUT_MS = 1_000;
const ROOT = new Uint8Array(32).fill(1);
const ONE: TreeKeys = { count: 1, words: new Uint32Array([1, 2, 3, 4, 5]) };

type Build = (words: Uint32Array, deadline: number) => Promise<Uint8Array>;
/** A Worker whose object in the Worker gives these answers in turn, the last one again and again, and whose Container gives `ROOT`. */
function site(builder: unknown, ...answers: Build[]) {
  const asked: string[] = [];
  const env = {
    CRL_TREE_BUILDER: builder,
    WORKER_CRL_TREE: { getByName: (name: string) => ({
      build: (words: Uint32Array, deadline: number) => {
        asked.push(`worker ${name} ${words.length}`);
        return (answers.length > 1 ? answers.shift()! : answers[0]!)(words, deadline);
      },
    }) },
    PROOF_CONTAINER: { getByName: (name: string) => ({
      fetch: async () => {
        asked.push(`container ${name}`);
        return new Response(ROOT);
      },
    }) },
  };
  return { asked, buildTree: crlTreeBuilderFor(env, TIMEOUT_MS) };
}
const fails = (message: string): Build => () => Promise.reject(new Error(message));
const mockTime = (t: TestContext) => t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });

test("the setting chooses who builds the tree, and any other value builds none", async () => {
  const container = site("container", fails("asked"));
  assert.deepEqual(await container.buildTree(ONE), ROOT);
  assert.deepEqual(container.asked, ["container crl-tree"]);
  const worker = site("worker", async () => ROOT);
  assert.deepEqual(await worker.buildTree(ONE), ROOT);
  assert.deepEqual(worker.asked, ["worker crl-tree 5"]);
  for (const wrong of ["", "Worker", undefined]) {
    const { asked, buildTree } = site(wrong, async () => ROOT);
    await assert.rejects(buildTree(ONE), /CRL_TREE_BUILDER is neither container nor worker/);
    assert.deepEqual(asked, []);
  }
});

test("only the keys are sent, not the whole buffer they are a view of", async () => {
  let bytes = 0;
  const { buildTree } = site("worker", async (words) => { bytes = words.buffer.byteLength; return ROOT; });
  await buildTree({ count: 1, words: new Uint32Array(500).subarray(0, 5) });
  assert.equal(bytes, 20);
});

test("an object that was stopped is asked once more, and one that fails again gives the round an error", async () => {
  const once = site("worker", fails("reset"), async () => ROOT);
  assert.deepEqual(await once.buildTree(ONE), ROOT);
  assert.equal(once.asked.length, 2);
  const twice = site("worker", fails("reset"));
  await assert.rejects(twice.buildTree(ONE), /reset/);
  assert.equal(twice.asked.length, 2);
});

test("a tree that takes too long is given up, and the object was told until when", async (t) => {
  mockTime(t);
  let until = 0;
  const { asked, buildTree } = site("worker", (_, deadline) => { until = deadline; return new Promise(() => {}); });
  const failed = assert.rejects(buildTree(ONE), /CRL tree build timed out/);
  t.mock.timers.tick(TIMEOUT_MS);
  await failed;
  assert.equal(until, 1000 + TIMEOUT_MS);
  assert.equal(asked.length, 1);
});

test("what is not a root of these keys is refused", async () => {
  const none: TreeKeys = { count: 0, words: new Uint32Array() };
  const zero = new Uint8Array(32);
  assert.deepEqual(await site("worker", async () => zero).buildTree(none), zero);
  for (const [root, keys] of [[zero, ONE], [ROOT, none], [new Uint8Array(32).fill(255), ONE], [ROOT.subarray(1), ONE]] as const) {
    await assert.rejects(site("worker", async () => root).buildTree(keys), /Invalid CRL tree root/);
  }
});
