import { bigintOfBytes, bytesOfBigint } from "iamreal-protocol/bytes.ts";
import { startReactor, type Reactor } from "./src/prover/wasm.ts";
import { workerCall } from "./src/prover/worker-call.ts";
import type { TreeResult } from "./src/crl/tree.ts";
import type { Request } from "./experiment-worker.ts";

interface WorkerResult {
  raw: ArrayBuffer;
  status: number;
  diagnostics: number[];
  memory: number;
  ms: number[];
}

const resultBytes = 132 * 32;
const partBytes = 131 * 32;
let module: WebAssembly.Module;
let merger: Promise<Reactor>;
let latest: Record<string, unknown>;

export async function loadExperiment() {
  module = await WebAssembly.compileStreaming(fetch("/shard.wasm"));
  merger = startReactor(module);
}

async function buildWorker(request: Omit<Request, "module">) {
  return workerCall<WorkerResult>(
    () => new Worker(new URL("./experiment-worker.ts", import.meta.url), { type: "module" }),
    { module, ...request } satisfies Request, [request.keys.buffer as ArrayBuffer],
  );
}

function decode(raw: ArrayBuffer, status: number): TreeResult {
  const field = (index: number) => bigintOfBytes(new Uint8Array(raw, index * 32, 32));
  if (status === 2) return { inTree: true, root: field(0) };
  if (status !== 1) throw new Error("invalid tree");
  return { inTree: false, proof: {
    root: field(0), siblings: Array.from({ length: 128 }, (_, i) => field(i + 1)),
    oldKey: field(129), oldValue: field(130), isOld0: field(131) === 1n,
  } };
}

export function experimentBuild(mode: "profile" | "skip" | "montgomery") {
  return async (keys: Uint32Array, _count: number, target: bigint) => {
    const { raw, status, ...stats } = await buildWorker({ keys, target, level: 0, onPath: true, mode });
    const start = performance.now();
    const result = decode(raw, status);
    latest = { ...stats, decodeMS: performance.now() - start };
    return result;
  };
}

function groupKeys(keys: Uint32Array, number: number) {
  const mask = number - 1;
  const counts = new Uint32Array(number);
  for (let i = 0; i < keys.length; i += 5) counts[keys[i]! & mask]++;
  const groups = Array.from(counts, (count) => new Uint32Array(count * 5));
  const offsets = new Uint32Array(number);
  const first = new Array<Uint8Array>(number);
  for (let i = 0; i < keys.length; i += 5) {
    const group = keys[i]! & mask;
    for (let word = 0; word < 5; word++) groups[group]![offsets[group]! + word] = keys[i + word]!;
    offsets[group] += 5;
  }
  // The join uses a key only for a singleton group. Save it before transfer.
  for (let index = 0; index < number; index++) {
    const raw = new Uint8Array(20);
    const view = new DataView(raw.buffer);
    if (counts[index] === 1) {
      for (let word = 0; word < 5; word++) view.setUint32((4 - word) * 4, groups[index]![word]!, false);
    }
    first[index] = raw;
  }
  return { groups, counts, first };
}

export function parallelBuild(number: number) {
  return async (keys: Uint32Array, _count: number, target: bigint) => {
    const start = performance.now();
    const level = Math.log2(number);
    const targetGroup = Number(target & BigInt(number - 1));
    const { groups, counts, first } = groupKeys(keys, number);
    const partitioned = performance.now();
    const shards = await Promise.all(groups.map((keys, index) => buildWorker({
      keys, level, target, onPath: index === targetGroup, mode: "shard",
    }).then((reply) => ({ ...reply, finished: performance.now() - partitioned }))));
    const finished = performance.now();
    const reactor = await merger;
    // Reserve the maximum eight shard slots once for this process.
    const ptr = joinPointers ??= {
      parts: reactor.alloc(partBytes * 8) >>> 0, counts: reactor.alloc(8 * 4) >>> 0,
      target: reactor.alloc(20) >>> 0, output: reactor.alloc(resultBytes) >>> 0,
    };
    const memory = reactor.memory.buffer;
    const view = new DataView(memory);
    for (let index = 0; index < number; index++) {
      new Uint8Array(memory, ptr.parts + index * partBytes, partBytes).set(new Uint8Array(shards[index]!.raw));
      if (counts[index] === 1) {
        new Uint8Array(memory, ptr.parts + (index + 1) * partBytes - 20, 20).set(first[index]!);
      }
      view.setUint32(ptr.counts + index * 4, counts[index]!, true);
    }
    new Uint8Array(memory, ptr.target, 20).set(bytesOfBigint(target, 20));
    const join = reactor.tree_join as (p: number, c: number, l: number, t: number, out: number) => number;
    const status = join(ptr.parts, ptr.counts, level, ptr.target, ptr.output);
    const result = decode(reactor.memory.buffer.slice(ptr.output, ptr.output + resultBytes), status);
    latest = {
      partitionMS: partitioned - start, joinMS: performance.now() - finished,
      shards: shards.map(({ raw: _raw, ...stats }) => stats),
    };
    return result;
  };
}

let joinPointers: { parts: number; counts: number; target: number; output: number } | undefined;

export function latestStats() { return latest; }
