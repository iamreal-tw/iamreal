// Builds the tree of a CRL with the wasm of device-core/checks/examples/crl-tree-step.rs,
// in 2^SPLIT_BITS subtrees, and with a pause after each. The check of a deploy
// build and the tests run it in Node too.
import { KEY_WORDS, type TreeKeys, packTreeKeys, reversed } from "./crl.ts";

/** 256 subtrees: other requests then waited 0.8 seconds at most in the local workerd, with MOICA's CRLs of 2026-12 (docs/schedule.md). */
const SPLIT_BITS = 8;
const SUBTREES = 1 << SPLIT_BITS;
const SUBTREE = 0;
const JOIN = 1;

/**
 * Runs the wasm's program with `request` as its stdin, and returns the root it writes to stdout. Throws if it did not
 * succeed. One instance serves a whole tree: with a new one for each step, those not yet collected were seen to hold 68 MiB.
 */
function openSteps(module: WebAssembly.Module): (request: Uint8Array) => Uint8Array {
  let input: Uint8Array = new Uint8Array();
  let read = 0;
  let output = new Uint8Array(32);
  let written = 0;
  let started = false;
  const memory = () => (instance.exports["memory"] as WebAssembly.Memory).buffer;
  /** Calls `each` with every buffer of a WASI vector until one is not used whole, and stores how many bytes were used. */
  const vector = (at: number, count: number, total: number, each: (buffer: Uint8Array) => number): number => {
    const view = new DataView(memory());
    let used = 0;
    for (let i = 0; i < count; i++) {
      const length = view.getUint32(at + 8 * i + 4, true);
      const n = each(new Uint8Array(memory(), view.getUint32(at + 8 * i, true), length));
      used += n;
      if (n < length) break;
    }
    view.setUint32(total, used, true);
    return 0;
  };
  const instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: {
      fd_read: (_fd: number, at: number, count: number, total: number) => vector(at, count, total, (buffer) => {
        const bytes = input.subarray(read, read + buffer.length);
        buffer.set(bytes);
        read += bytes.length;
        return bytes.length;
      }),
      // What it says on stderr is not kept.
      fd_write: (fd: number, at: number, count: number, total: number) => vector(at, count, total, (buffer) => {
        if (fd === 1) {
          if (written + buffer.length > output.length) throw new Error("the CRL tree's wasm wrote more than a root");
          output.set(buffer, written);
          written += buffer.length;
        }
        return buffer.length;
      }),
      environ_sizes_get: (count: number, size: number) => {
        const view = new DataView(memory());
        view.setUint32(count, 0, true);
        view.setUint32(size, 0, true);
        return 0;
      },
      environ_get: () => 0,
      proc_exit: (code: number) => { throw new Error(`the CRL tree's wasm exited with ${code}`); },
    },
  });
  return (request) => {
    input = request;
    output = new Uint8Array(32);
    read = written = 0;
    // `_start` aborts if it is called again. `__main_void`, the program without the C library's start, does not, and returns the exit code.
    const code = (instance.exports[started ? "__main_void" : "_start"] as () => number | undefined)();
    started = true;
    if (code) throw new Error(`the CRL tree's wasm exited with ${code}`);
    if (written !== output.length) throw new Error("the CRL tree's wasm wrote no root");
    return output;
  };
}

/**
 * The root. `pause` is awaited after each subtree, and throws to stop the build.
 * `words` are sorted by the keys' place in the tree (crl.ts), so a subtree's are one run.
 */
export async function buildCrlTree(module: WebAssembly.Module, { words, count }: TreeKeys, pause: () => Promise<void>): Promise<Uint8Array> {
  const step = openSteps(module);
  const join = new Uint8Array(2 + SUBTREES * 36);
  join.set([JOIN, SPLIT_BITS]);
  const counts = new DataView(join.buffer);
  let at = 0;
  for (let path = 0; path < SUBTREES; path++) {
    const from = at;
    while (at < count && words[at * KEY_WORDS]! >>> (32 - SPLIT_BITS) === path) at++;
    if (at === from) continue; // an empty subtree: root 0 and no key, as `join` has it
    const keys = packTreeKeys({ words: words.subarray(from * KEY_WORDS, at * KEY_WORDS), count: at - from });
    const request = new Uint8Array(2 + keys.length);
    request.set([SUBTREE, SPLIT_BITS]);
    request.set(keys, 2);
    // `words` begin with a key's lowest bits in reverse, and the wasm takes the subtrees by those bits as they are.
    const entry = 2 + (reversed(path) >>> (32 - SPLIT_BITS)) * 36;
    join.set(step(request), entry);
    counts.setUint32(entry + 32, at - from, true);
    await pause();
  }
  if (at !== count) throw new Error("the CRL's keys are not in the tree's order");
  return step(join);
}
