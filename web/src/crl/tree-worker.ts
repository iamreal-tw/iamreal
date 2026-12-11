import { bigintOfBytes, bytesOfBigint } from "iamreal-protocol/bytes.ts";
import { KEY_WORDS } from "./crl.ts";
import { TREE_DEPTH, TREE_PART_BYTES, type TreeResult } from "./tree.ts";
import { copyInto, startReactor, type Reactor } from "../prover/wasm.ts";
import type { Reply } from "../prover/worker-call.ts";

export type TreeRequest = { module: WebAssembly.Module } & (
  | { kind: "tree"; keys: Uint32Array; count: number; serial: bigint }
  | { kind: "part"; keys: Uint32Array; splitBits: number; serial?: bigint }
  | { kind: "join"; input: Uint8Array; splitBits: number; serial: bigint }
);

export interface TreeJoinResult {
  tree: TreeResult;
  count: number;
}

const KEY_BYTES = KEY_WORDS * 4;
const TREE_RESULT_BYTES = (TREE_DEPTH + 4) * 32;

function writeKeys(reactor: Reactor, keys: Uint32Array, count: number, serial?: bigint): number {
  const size = count * KEY_BYTES;
  const input = reactor.alloc(size + (serial === undefined ? 0 : KEY_BYTES)) >>> 0;
  const memory = reactor.memory.buffer;
  const view = new DataView(memory, input);
  for (let i = 0; i < count * KEY_WORDS; i++) view.setUint32(i * 4, keys[i]!, true);
  if (serial !== undefined) {
    new Uint8Array(memory, input + size, KEY_BYTES).set(bytesOfBigint(serial, KEY_BYTES));
  }
  return input;
}

function readTree(reactor: Reactor, output: number, status: number): TreeResult {
  const field = (i: number) => bigintOfBytes(new Uint8Array(reactor.memory.buffer, output + i * 32, 32));
  if (status === 2) return { inTree: true, root: field(0) };
  if (status !== 1) throw new Error("invalid revocation tree");
  return { inTree: false, proof: {
    root: field(0),
    siblings: Array.from({ length: TREE_DEPTH }, (_, i) => field(i + 1)),
    oldKey: field(TREE_DEPTH + 1),
    oldValue: field(TREE_DEPTH + 2),
    isOld0: field(TREE_DEPTH + 3) === 1n,
  } };
}

self.onmessage = async ({ data }: MessageEvent<TreeRequest>) => {
  const send = (reply: Reply<TreeResult | TreeJoinResult | ArrayBuffer>, transfer: Transferable[] = []) => self.postMessage(reply, { transfer });
  try {
    const reactor = await startReactor(data.module);
    if (data.kind === "part") {
      const count = data.keys.length / KEY_WORDS;
      const input = writeKeys(reactor, data.keys, count, data.serial);
      const output = reactor.alloc(TREE_PART_BYTES) >>> 0;
      if (!reactor.tree_part(input, count, data.splitBits, data.serial !== undefined, output)) {
        throw new Error("invalid revocation subtree");
      }
      const part = reactor.memory.buffer.slice(output, output + TREE_PART_BYTES);
      send({ result: part }, [part]);
      return;
    }

    if (data.kind === "tree") {
      const output = reactor.alloc(TREE_RESULT_BYTES) >>> 0;
      const status = reactor.tree(writeKeys(reactor, data.keys, data.count, data.serial), data.count, output);
      send({ result: readTree(reactor, output, status) });
      return;
    }

    const output = reactor.alloc(TREE_RESULT_BYTES + 4) >>> 0;
    const countOutput = output + TREE_RESULT_BYTES;
    const status = reactor.tree_join(
      copyInto(reactor, data.input), data.splitBits,
      copyInto(reactor, bytesOfBigint(data.serial, KEY_BYTES)), output, countOutput,
    );
    const tree = readTree(reactor, output, status);
    const count = new DataView(reactor.memory.buffer).getUint32(countOutput, true);
    send({ result: { tree, count } });
  } catch {
    send({ error: true });
  }
};
