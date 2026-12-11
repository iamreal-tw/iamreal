import { bytesOfBigint } from "iamreal-protocol/bytes.ts";
import { startReactor, type Reactor } from "./src/prover/wasm.ts";

const partBytes = 131 * 32;
const resultBytes = 132 * 32;

type Experiment = Reactor & {
  tree_part(input: number, count: number, level: number, onPath: number, output: number): number;
  tree_profile(input: number, count: number, output: number, metrics: number, skipHash: number): number;
  tree_montgomery(input: number, count: number, output: number): number;
};

export interface Request {
  module: WebAssembly.Module;
  keys: Uint32Array;
  target: bigint;
  level: number;
  onPath: boolean;
  mode: "shard" | "profile" | "skip" | "montgomery";
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const start = performance.now();
  const reactor = await startReactor(data.module) as Experiment;
  const ready = performance.now();
  const size = data.keys.byteLength;
  const input = reactor.alloc(size + 20) >>> 0;
  const length = data.mode === "shard" ? partBytes : resultBytes;
  const out = reactor.alloc(length) >>> 0;
  const metrics = reactor.alloc(64) >>> 0;
  const allocated = performance.now();
  const view = new DataView(reactor.memory.buffer, input);
  for (let i = 0; i < data.keys.length; i++) view.setUint32(i * 4, data.keys[i]!, true);
  new Uint8Array(reactor.memory.buffer, input + size, 20).set(bytesOfBigint(data.target, 20));
  const copied = performance.now();
  const count = size / 20;
  let status: number;
  if (data.mode === "shard") {
    status = reactor.tree_part(input, count, data.level, Number(data.onPath), out);
  } else if (data.mode === "montgomery") {
    status = reactor.tree_montgomery(input, count, out);
  } else {
    status = reactor.tree_profile(input, count, out, metrics, Number(data.mode === "skip"));
  }
  const built = performance.now();
  if (!status) {
    self.postMessage({ error: true });
    return;
  }
  const memory = reactor.memory.buffer;
  const raw = memory.slice(out, out + length);
  const diagnostics = Array.from({ length: 8 }, (_, i) => new DataView(memory).getFloat64(metrics + i * 8, true));
  const finished = performance.now();
  self.postMessage({ result: {
    raw, status, diagnostics, memory: memory.byteLength,
    ms: [ready - start, allocated - ready, copied - allocated, built - copied, finished - built],
  } }, { transfer: [raw] });
};
