import { BASE } from "../base.ts";

export const REACTOR_PATH = `${BASE}spartan/browser_proof.wasm`;

export interface Reactor extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  key_alloc(len: number): number;
  key_update(len: number): number;
  key_check(digest: number): number;
  prove_checked(bits: number, witness: number, wires: number, expected: number, publicCount: number): number;
  proof_public_inputs(proof: number, len: number, out: number, count: number): number;
  tree(keys: number, count: number, output: number): number;
  tree_part(keys: number, count: number, splitBits: number, onPath: boolean, output: number): number;
  tree_join(parts: number, splitBits: number, target: number, output: number, countOutput: number): number;
}

export async function startReactor(module: WebAssembly.Module): Promise<Reactor> {
  let memory: WebAssembly.Memory;
  const wasi = {
    environ_get: () => 0,
    environ_sizes_get(count: number, size: number) {
      const view = new DataView(memory.buffer);
      view.setUint32(count >>> 0, 0, true);
      view.setUint32(size >>> 0, 0, true);
      return 0;
    },
    clock_time_get(clock: number, _precision: bigint, out: number) {
      if (clock !== 0 && clock !== 1) return 28; // EINVAL
      const ms = clock === 0 ? Date.now() : performance.now();
      new DataView(memory.buffer).setBigUint64(out >>> 0, BigInt(Math.round(ms * 1e6)), true);
      return 0;
    },
    random_get(ptr: number, len: number) {
      const bytes = new Uint8Array(memory.buffer, ptr >>> 0, len);
      for (let offset = 0; offset < len; offset += 65536) {
        crypto.getRandomValues(bytes.subarray(offset, offset + 65536));
      }
      return 0;
    },
    fd_write: () => 8, // EBADF. This worker has no file descriptors.
    proc_exit(status: number): never {
      throw new Error(`WASI exited with status ${status}`);
    },
    sched_yield: () => 0,
  };
  const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi });
  const reactor = instance.exports as Reactor;
  memory = reactor.memory;
  const initialize = reactor["_initialize"];
  if (typeof initialize === "function") initialize();
  return reactor;
}

export function copyInto(reactor: Reactor, bytes: Uint8Array): number {
  const ptr = reactor.alloc(bytes.length) >>> 0;
  new Uint8Array(reactor.memory.buffer, ptr, bytes.length).set(bytes);
  return ptr;
}
