// These checks catch programming and transfer errors. The workers run this page's own code
// and use a WASM module checked against a pinned digest, so this is not a defense against a malicious worker.
// The proof and its verification by the backend are the final revocation check.
import { bigintOfBytes } from "iamreal-protocol/bytes.ts";
import type { Fetch } from "../api.ts";
import { reactorModule } from "../prover/engine.ts";
import { workerCall } from "../prover/worker-call.ts";
import type { TreeBuilder } from "./build.ts";
import { KEY_WORDS, keyAt } from "./crl.ts";
import type { TreeJoinResult, TreeRequest } from "./tree-worker.ts";
import { TREE_DEPTH, TREE_PART_BYTES, type AbsenceProof, type TreeResult } from "./tree.ts";

type SplitBits = 0 | 1 | 2 | 3;

interface TreeCapacity {
  hardwareConcurrency?: number;
  deviceMemory?: number;
}

export function treeSplitBits(count: number, { hardwareConcurrency = 1, deviceMemory }: TreeCapacity): SplitBits {
  if (count < 4096 || (deviceMemory !== undefined && deviceMemory <= 4)) return 0;
  // Reserve two cores for the page and key on large CRLs (G3 was
  // 184,419 keys in web-crl-tree-time-2026-12-12.md).
  if (hardwareConcurrency >= 10 && deviceMemory !== undefined && deviceMemory > 4 && count >= 180_000) return 3;
  // Without a memory hint, keep the two-worker cap.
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
          return await callTreeWorker({ kind: "tree", module, keys, count, serial }, keys.buffer as ArrayBuffer, work.signal);
        }
        const groups = partitionKeys(keys, count, splitBits);
        const targetGroup = Number(serial & BigInt(groups.length - 1));
        const parts = await Promise.all(groups.map(async (group, index) => {
          const groupCount = group.length / KEY_WORDS;
          const singleton = groupCount === 1 ? keyAt(group, 0) : undefined;
          const target = index === targetGroup ? serial : undefined;
          const part = await callTreeWorker({
            kind: "part", module, keys: group, splitBits, serial: target,
          }, group.buffer, work.signal);
          if (!validPart(part, groupCount, singleton, target, splitBits)) {
            throw new Error("invalid revocation subtree");
          }
          return part;
        }));
        work.signal.throwIfAborted();
        // Each subtree worker is terminated before its call resolves.
        const input = new Uint8Array(parts.length * TREE_PART_BYTES);
        parts.forEach((part, index) => input.set(new Uint8Array(part), index * TREE_PART_BYTES));
        const joined = await callTreeWorker({ kind: "join", module, input, splitBits, serial }, input.buffer, work.signal);
        // The parts partitioned exactly count keys and each part's count was checked above.
        if (joined.count !== count) throw new Error("invalid revocation tree key count");
        return joined.tree;
      } finally {
        work.abort();
        lifetime.signal.removeEventListener("abort", close);
        flowSignal?.removeEventListener("abort", abort);
      }
    },
    close: () => lifetime.abort(),
  };
}

type TreeReplies = { tree: TreeResult; part: ArrayBuffer; join: TreeJoinResult };

function validPart(part: ArrayBuffer, count: number, singleton: bigint | undefined, target: bigint | undefined, splitBits: SplitBits): boolean {
  const bytes = new Uint8Array(part);
  // Part::write in device-core/checks/src/tree.rs defines this field order.
  const endKeyOffset = (TREE_DEPTH + 1) * 32;
  const singletonOffset = endKeyOffset + 32;
  const metadata = bytes.subarray(singletonOffset + 32);
  const tag = metadata[31];
  if (new DataView(part, metadata.byteOffset).getUint32(0, true) !== count ||
      metadata.subarray(4, 31).some((byte) => byte !== 0)) return false;
  if (count === 0 && bytes.subarray(0, 32).some((byte) => byte !== 0)) return false;
  if (bigintOfBytes(bytes.subarray(singletonOffset, metadata.byteOffset)) !== (singleton ?? 0n)) return false;

  // Only the target's path may have siblings, starting at the split level.
  const unusedSiblingsEnd = target === undefined || count < 2 ? endKeyOffset : (splitBits + 1) * 32;
  if (bytes.subarray(32, unusedSiblingsEnd).some((byte) => byte !== 0)) return false;
  const endKey = bigintOfBytes(bytes.subarray(endKeyOffset, singletonOffset));
  if (tag !== 3 && endKey !== 0n) return false;
  if (target === undefined) return tag === 0;
  if (count === 0) return tag === 1;
  if (count === 1) return singleton === target ? tag === 2 : tag === 3 && endKey === singleton;
  const groupMask = (1n << BigInt(splitBits)) - 1n;
  return tag === 1 || tag === 2 || (tag === 3 && endKey !== target &&
    endKey < (1n << BigInt(KEY_WORDS * 32)) && ((endKey ^ target) & groupMask) === 0n);
}

function isTreeResult(value: unknown): value is TreeResult {
  if (!value || typeof value !== "object" || !("inTree" in value)) return false;
  if (value.inTree === true) return "root" in value && typeof value.root === "bigint";
  if (value.inTree !== false || !("proof" in value) || !value.proof || typeof value.proof !== "object") return false;
  const { root, siblings, isOld0, oldKey, oldValue } = value.proof as Partial<AbsenceProof>;
  if (typeof root !== "bigint" || typeof isOld0 !== "boolean" ||
      typeof oldKey !== "bigint" || typeof oldValue !== "bigint" ||
      !Array.isArray(siblings) || siblings.length !== TREE_DEPTH) return false;
  for (const sibling of siblings) {
    if (typeof sibling !== "bigint") return false;
  }
  return true;
}

const validReply: { [K in keyof TreeReplies]: (value: unknown) => value is TreeReplies[K] } = {
  tree: isTreeResult,
  part: (value): value is ArrayBuffer => value instanceof ArrayBuffer && value.byteLength === TREE_PART_BYTES,
  join: (value): value is TreeJoinResult => !!value && typeof value === "object" &&
    "count" in value && typeof value.count === "number" && Number.isSafeInteger(value.count) &&
    "tree" in value && isTreeResult(value.tree),
};

async function callTreeWorker<K extends TreeRequest["kind"]>(
  request: TreeRequest & { kind: K },
  transfer: ArrayBuffer,
  signal: AbortSignal,
): Promise<TreeReplies[K]> {
  const result = await workerCall<unknown>(
    () => new Worker(new URL("./tree-worker.ts", import.meta.url), { type: "module" }),
    request, [transfer], signal,
  );
  if (!validReply[request.kind](result)) {
    throw new Error(request.kind === "part" ? "invalid revocation subtree" : "invalid revocation tree result");
  }
  return result;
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
