import type { Fetch } from "../api.ts";
import { reactorModule } from "../prover/engine.ts";
import { workerCall } from "../prover/worker-call.ts";
import type { TreeBuilder } from "./build.ts";
import { KEY_WORDS } from "./crl.ts";
import type { TreeRequest } from "./tree-worker.ts";
import { TREE_PART_BYTES, type TreeResult } from "./tree.ts";

type SplitBits = 0 | 1 | 2 | 3;

interface TreeCapacity {
  hardwareConcurrency?: number;
  deviceMemory?: number;
}

export function treeSplitBits(count: number, { hardwareConcurrency = 1, deviceMemory }: TreeCapacity): SplitBits {
  if (count < 4096 || (deviceMemory !== undefined && deviceMemory <= 4)) return 0;
  // Leave capacity for the page and the key worker. When memory is unknown,
  // use at most two WASM instances while building subtrees.
  if (hardwareConcurrency >= 5 && deviceMemory !== undefined) return 2;
  return hardwareConcurrency >= 3 ? 1 : 0;
}

export async function startTreeBuilder(fetch: Fetch, signal: AbortSignal): Promise<TreeBuilder> {
  signal.throwIfAborted();
  const module = await reactorModule(fetch);
  signal.throwIfAborted();
  return createTreeBuilder(module, (count) => treeSplitBits(count, navigator), signal);
}

export function createTreeBuilder(
  module: WebAssembly.Module,
  splitBitsForCount: (count: number) => SplitBits,
  flowSignal?: AbortSignal,
): TreeBuilder {
  const lifetime = new AbortController();
  return {
    async build(keys, count, serial) {
      flowSignal?.throwIfAborted();
      lifetime.signal.throwIfAborted();
      if (!Number.isSafeInteger(count) || count < 0 || count > Math.floor(keys.length / KEY_WORDS)) {
        throw new Error("invalid revocation tree key count");
      }
      const splitBits = splitBitsForCount(count);
      // A local failure stops the sibling workers. Closing the builder or
      // aborting the card flow also stops any active build, even before join.
      const work = new AbortController();
      const close = () => work.abort(lifetime.signal.reason);
      const abort = () => work.abort(flowSignal?.reason);
      lifetime.signal.addEventListener("abort", close, { once: true });
      flowSignal?.addEventListener("abort", abort, { once: true });
      try {
        if (splitBits === 0) {
          return await callTreeWorker<TreeResult>({ kind: "tree", module, keys, count, serial }, keys.buffer as ArrayBuffer, work.signal);
        }
        const groups = partitionKeys(keys, count, splitBits);
        const targetGroup = Number(serial & BigInt(groups.length - 1));
        const parts = await Promise.all(groups.map(async (group, index) => {
          const part = await callTreeWorker<ArrayBuffer>({
            kind: "part", module, keys: group, splitBits, serial: index === targetGroup ? serial : undefined,
          }, group.buffer, work.signal);
          if (!(part instanceof ArrayBuffer) || part.byteLength !== TREE_PART_BYTES) {
            throw new Error("invalid revocation subtree");
          }
          return part;
        }));
        work.signal.throwIfAborted();
        // Each subtree worker is terminated before its call resolves.
        const input = new Uint8Array(parts.length * TREE_PART_BYTES);
        parts.forEach((part, index) => input.set(new Uint8Array(part), index * TREE_PART_BYTES));
        return await callTreeWorker<TreeResult>({ kind: "join", module, input, splitBits, serial }, input.buffer, work.signal);
      } finally {
        work.abort();
        lifetime.signal.removeEventListener("abort", close);
        flowSignal?.removeEventListener("abort", abort);
      }
    },
    close: () => lifetime.abort(),
  };
}

function callTreeWorker<T>(request: TreeRequest, transfer: ArrayBuffer, signal: AbortSignal): Promise<T> {
  return workerCall<T>(
    () => new Worker(new URL("./tree-worker.ts", import.meta.url), { type: "module" }),
    request, [transfer], signal,
  );
}

function partitionKeys(keys: Uint32Array, count: number, splitBits: SplitBits): Uint32Array<ArrayBuffer>[] {
  const size = 1 << splitBits;
  const mask = size - 1;
  const offsets = new Uint32Array(size);
  const end = count * KEY_WORDS;
  for (let i = 0; i < end; i += KEY_WORDS) {
    const group = keys[i]! & mask;
    offsets[group] = offsets[group]! + KEY_WORDS;
  }
  const groups = Array.from(offsets, (words) => new Uint32Array(words));
  offsets.fill(0);
  for (let i = 0; i < end; i += KEY_WORDS) {
    const group = keys[i]! & mask;
    const offset = offsets[group]!;
    for (let word = 0; word < KEY_WORDS; word++) groups[group]![offset + word] = keys[i + word]!;
    offsets[group] = offset + KEY_WORDS;
  }
  return groups;
}
