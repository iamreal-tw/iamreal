import { DurableObject } from "cloudflare:workers";
import { TREE_WASM } from "#verifier-modules";
import { KEY_WORDS } from "./crl.ts";
import { triedTwice } from "./crl-tree.ts";
import { buildCrlTree } from "./crl-tree-wasm.ts";

/**
 * Builds the tree of a CRL. An object of its own, so that the tree has an invocation's
 * CPU time to itself and does not take the mirror's. It stores nothing.
 */
export class WorkerCrlTree extends DurableObject<Env> {
  /** `words` as in `TreeKeys` (crl.ts). `deadline`: when the caller stops waiting, and the tree is left. */
  async build(words: Uint32Array, deadline: number): Promise<Uint8Array> {
    if (TREE_WASM === null) throw new Error("This build has no CRL tree builder");
    return buildCrlTree(TREE_WASM, { words, count: words.length / KEY_WORDS }, async () => {
      // The other requests of this isolate have their turn, and the clock, which stands still while code runs, moves on.
      await scheduler.wait(1);
      if (Date.now() >= deadline) throw new Error("CRL tree build timed out");
    });
  }
}

export function workerTreeBuilderOf(env: Env, timeoutMs: number) {
  return triedTwice(({ words }, _signal, deadline) => {
    // A view would be sent with all of its buffer.
    const sent = words.byteLength === words.buffer.byteLength ? words : words.slice();
    return env.WORKER_CRL_TREE.getByName("crl-tree").build(sent, deadline);
  }, timeoutMs);
}
