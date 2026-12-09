import { bigintOfBytes, bytesOfBigint } from "iamreal-protocol/bytes.ts";
import { KEY_WORDS } from "./crl.ts";
import type { TreeResult } from "./tree.ts";
import { startReactor } from "../prover/wasm.ts";
import type { Reply } from "../prover/worker-call.ts";

export interface TreeRequest {
  module: WebAssembly.Module;
  keys: Uint32Array;
  count: number;
  serial: bigint;
}

const DEPTH = 128;
const KEY_BYTES = KEY_WORDS * 4;

self.onmessage = async ({ data }: MessageEvent<TreeRequest>) => {
  const { module, keys, count, serial } = data;
  const send = (reply: Reply<TreeResult>) => self.postMessage(reply);
  try {
    const reactor = await startReactor(module);
    const input = reactor.alloc((count + 1) * KEY_BYTES) >>> 0;
    const output = reactor.alloc((DEPTH + 4) * 32) >>> 0;
    const memory = reactor.memory.buffer;
    const view = new DataView(memory, input);
    for (let i = 0; i < count * KEY_WORDS; i++) view.setUint32(i * 4, keys[i]!, true);
    new Uint8Array(memory, input + count * KEY_BYTES, KEY_BYTES).set(bytesOfBigint(serial, KEY_BYTES));
    const status = reactor.tree(input, count, output);
    if (!status) throw new Error("invalid revocation tree");
    const field = (i: number) => bigintOfBytes(new Uint8Array(reactor.memory.buffer, output + i * 32, 32));
    const root = field(0);
    if (status === 2) return send({ result: { inTree: true, root } });
    send({ result: { inTree: false, proof: {
      root,
      siblings: Array.from({ length: DEPTH }, (_, i) => field(i + 1)),
      oldKey: field(DEPTH + 1),
      oldValue: field(DEPTH + 2),
      isOld0: field(DEPTH + 3) === 1n,
    } } });
  } catch {
    send({ error: true });
  }
};
