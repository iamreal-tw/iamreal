import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createTreeBuilder, treeSplitBits } from "../src/crl/wasm-tree.ts";
import type { TreeRequest } from "../src/crl/tree-worker.ts";
import { TREE_DEPTH, TREE_PART_BYTES } from "../src/crl/tree.ts";
import { fakeTreePart } from "./fixtures/tree-part.ts";

class TestWorker {
  request?: TreeRequest;
  onmessage?: (event: { data: unknown }) => void;
  onerror?: (event: { preventDefault(): void }) => void;
  onmessageerror?: () => void;
  terminated = false;

  postMessage(request: TreeRequest) {
    this.request = request;
  }

  terminate() {
    assert.ok(!this.terminated, "a worker is terminated once");
    this.terminated = true;
  }

  reply(data: unknown) {
    this.onmessage?.({ data });
  }

  replyPart() {
    assert.equal(this.request?.kind, "part");
    this.reply({ result: fakeTreePart(this.request) });
  }
}

function workers(t: TestContext) {
  const current = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const started: TestWorker[] = [];
  function install(failAt?: number) {
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      value: class extends TestWorker {
        constructor() {
          super();
          if (started.length === failAt) throw new Error("could not start worker");
          started.push(this);
        }
      },
    });
  }
  install();
  t.after(() => {
    if (current) Object.defineProperty(globalThis, "Worker", current);
    else Reflect.deleteProperty(globalThis, "Worker");
  });
  return { started, install };
}

const module = new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
const words = (...serials: number[]) => Uint32Array.from(serials.flatMap((key) => [key, 0, 0, 0, 0]));
const revoked = { inTree: true, root: 7n };

test("tree workers leave a core for the page and key and weigh device memory", () => {
  for (const [cores, memory, count, expected] of [
    [undefined, 8, 339764, 0],
    [1, 8, 339764, 0],
    [2, 8, 339764, 0],
    [3, 8, 339764, 1],
    [4, 8, 339764, 1],
    [5, 8, 339764, 2],
    [9, 8, 337027, 2],
    [10, 8, 179999, 2],
    [10, 8, 180000, 3],
    [10, 8, 184419, 3],
    [16, 8, 337027, 3],
    [16, 8, 4096, 2],
    [16, 4, 339764, 0],
    [16, undefined, 339764, 1],
    [16, 8, 4095, 0],
  ] as const) {
    assert.equal(treeSplitBits(count, { hardwareConcurrency: cores, deviceMemory: memory }), expected);
  }
});

test("only the target subtree receives the target and the join waits for all workers", async (t) => {
  const { started } = workers(t);
  const builder = createTreeBuilder(module, () => 2);
  const result = builder.build(words(4, 3, 2, 9, 5, 15, 100), 6, 5n);
  assert.equal(started.length, 4);
  assert.deepEqual(started.map(({ request }) => request?.kind === "part" && request.serial), [undefined, 5n, undefined, undefined]);
  assert.deepEqual(
    started.map(({ request }) => request?.kind === "part" && [...request.keys]),
    [[...words(4)], [...words(9, 5)], [...words(2)], [...words(3, 15)]],
  );
  for (const id of [2, 0, 3, 1]) started[id]!.replyPart();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.ok(started.slice(0, 4).every((worker) => worker.terminated));
  assert.equal(started[4]?.request?.kind, "join");
  started[4]!.reply({ result: { tree: revoked, count: 6 } });
  assert.deepEqual(await result, revoked);
  assert.ok(started[4]!.terminated);
});

test("subtree failure stops its siblings, and a later build can start", async (t) => {
  const { started } = workers(t);
  const builder = createTreeBuilder(module, (count) => count === 1 ? 0 : 2);
  const result = builder.build(words(0, 1, 2, 3), 4, 1n);
  started[2]!.reply({ error: true });
  await assert.rejects(result, /WASM worker failed/);
  assert.equal(started.length, 4);
  assert.ok(started.every((worker) => worker.terminated));

  const retry = builder.build(words(1), 1, 1n);
  assert.equal(started[4]?.request?.kind, "tree");
  started[4]!.reply({ result: revoked });
  assert.deepEqual(await retry, revoked);
  assert.ok(started[4]!.terminated);
});

test("failures starting a worker terminate workers that have already started", async (t) => {
  const { started, install } = workers(t);
  install(2);
  const builder = createTreeBuilder(module, () => 2);
  await assert.rejects(builder.build(words(0, 1, 2, 3), 4, 1n), /could not start worker/);
  assert.equal(started.length, 2);
  assert.ok(started.every((worker) => worker.terminated));
});

test("closing the builder stops every subtree and prevents the join", async (t) => {
  const { started } = workers(t);
  const builder = createTreeBuilder(module, () => 2);
  const result = builder.build(words(0, 1, 2, 3), 4, 1n);
  started[0]!.replyPart();
  builder.close();
  builder.close();
  await assert.rejects(result, { name: "AbortError" });
  assert.equal(started.length, 4);
  assert.ok(started.every((worker) => worker.terminated));
  await assert.rejects(builder.build(words(0, 1, 2, 3), 4, 2n), { name: "AbortError" });
});

test("unreadable subtree responses cancel the whole build", async (t) => {
  const { started } = workers(t);
  const builder = createTreeBuilder(module, () => 1);
  for (const [response, expected] of [
    [null, /WASM worker reply could not be read/],
    [{ unknown: true }, /WASM worker reply could not be read/],
    [{ progress: 1 }, /WASM worker reply could not be read/],
    [{ error: "true" }, /WASM worker reply could not be read/],
    [{ error: true, artifact: "unexpected" }, /WASM worker reply could not be read/],
    [{ error: true, integrity: true }, /WASM worker reply could not be read/],
    [{ error: true, unknown: true }, /WASM worker reply could not be read/],
    [{ result: new ArrayBuffer(0) }, /invalid revocation subtree/],
    [{ result: revoked }, /invalid revocation subtree/],
  ] as const) {
    const first = started.length;
    const result = builder.build(words(0, 1), 2, 1n);
    started[first]!.reply(response);
    await assert.rejects(result, expected);
    assert.equal(started.length, first + 2);
    assert.ok(started.every((worker) => worker.terminated));
  }
});

test("subtree fields must match the sent keys and target", async (t) => {
  const { started } = workers(t);
  const builder = createTreeBuilder(module, () => 1);
  for (const [group, offset, byte] of [
    [0, TREE_PART_BYTES - 32, 0], // Drops the key count.
    [0, TREE_PART_BYTES - 1, 0], // Omits the target's path end.
    [0, TREE_PART_BYTES - 1, 1], // Claims the target's singleton is empty.
    [0, TREE_PART_BYTES - 33, 0], // Drops the singleton key.
    [1, TREE_PART_BYTES - 1, 1], // Claims a path in the group without the target.
    [1, 31, 1], // Gives an empty group a nonzero root.
    [1, 63, 1], // Supplies siblings without a target.
  ] as const) {
    const first = started.length;
    const pending = builder.build(words(2), 1, 2n);
    const worker = started[first + group]!;
    assert.equal(worker.request?.kind, "part");
    const part = fakeTreePart(worker.request);
    new Uint8Array(part)[offset] = byte;
    worker.reply({ result: part });
    await assert.rejects(pending, /invalid revocation subtree/);
    assert.equal(started.length, first + 2);
    assert.ok(started.every((w) => w.terminated));
  }
});

test("a final tree result needs the fields of its declared variant", async (t) => {
  const { started } = workers(t);
  const builder = createTreeBuilder(module, () => 0);
  const proof = { root: 7n, siblings: Array<bigint>(TREE_DEPTH).fill(0n), isOld0: true, oldKey: 0n, oldValue: 0n };
  for (const result of [
    new ArrayBuffer(TREE_PART_BYTES),
    { inTree: true, root: "7" },
    { inTree: 0, proof },
    { inTree: false, proof: { ...proof, root: undefined } },
    { inTree: false, proof: { ...proof, siblings: [] } },
    { inTree: false, proof: { ...proof, siblings: Array(TREE_DEPTH) } },
    { inTree: false, proof: { ...proof, isOld0: 1 } },
    { inTree: false, proof: { ...proof, oldKey: undefined } },
    { inTree: false, proof: { ...proof, oldValue: 0 } },
  ]) {
    const pending = builder.build(words(0), 1, 1n);
    started.at(-1)!.reply({ result });
    await assert.rejects(pending, /invalid revocation tree result/);
    assert.ok(started.at(-1)!.terminated);
  }
});

test("closing after all subtrees have replied terminates the join and ignores a late reply", async (t) => {
  const { started } = workers(t);
  const builder = createTreeBuilder(module, () => 1);
  const result = builder.build(words(0, 1), 2, 0n);
  started[0]!.replyPart();
  started[1]!.replyPart();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(started[2]?.request?.kind, "join");
  builder.close();
  started[2]!.reply({ result: { tree: revoked, count: 2 } });
  await assert.rejects(result, { name: "AbortError" });
  assert.ok(started.every((worker) => worker.terminated));
});

test("join must report the total number of keys in the parts", async (t) => {
  const { started } = workers(t);
  const builder = createTreeBuilder(module, () => 1);
  const result = builder.build(words(0, 1), 2, 0n);
  started[0]!.replyPart();
  started[1]!.replyPart();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(started[2]?.request?.kind, "join");
  started[2]!.reply({ result: { tree: revoked, count: 1 } });
  await assert.rejects(result, /invalid revocation tree key count/);
  assert.ok(started.every((worker) => worker.terminated));
});

test("the card flow's abort signal stops all running subtrees without waiting for close", async (t) => {
  const { started } = workers(t);
  const flow = new AbortController();
  const builder = createTreeBuilder(module, () => 2, flow.signal);
  const result = builder.build(words(0, 1, 2, 3), 4, 1n);
  const reason = new Error("another background check failed");
  flow.abort(reason);
  assert.equal(started.length, 4);
  assert.ok(started.every((worker) => worker.terminated));
  await assert.rejects(result, (error) => error === reason);
  await assert.rejects(builder.build(words(0, 1, 2, 3), 4, 0n), (error) => error === reason);
});
