import type { TreeKeys } from "./crl.ts";
import { crlTreeBuilderOf } from "./proof-container.ts";
import { workerTreeBuilderOf } from "./worker-crl-tree.ts";

/** What builds the trees of this site: the setting `CRL_TREE_BUILDER` (wrangler.jsonc). Any other value is a mistake: no tree is built rather than guess. */
export function crlTreeBuilderFor(env: Env, timeoutMs: number): (keys: TreeKeys) => Promise<Uint8Array> {
  return async (keys) => {
    const path: string = env.CRL_TREE_BUILDER;
    if (path !== "container" && path !== "worker") throw new Error("CRL_TREE_BUILDER is neither container nor worker");
    return (path === "worker" ? workerTreeBuilderOf : crlTreeBuilderOf)(env, timeoutMs)(keys);
  };
}
