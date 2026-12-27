import { bigintOfBytes } from "iamreal-protocol/bytes.ts";
import { TOM256_SCALAR_MODULUS } from "iamreal-protocol/field.ts";
import type { TreeKeys } from "./crl.ts";

/** One try at a tree: the 32 bytes of its root. `signal` aborts at `deadline`, when nobody waits any more. */
export type TreeTry = (keys: TreeKeys, signal: AbortSignal, deadline: number) => Promise<Uint8Array>;

/** A tree that fails is asked for once more. The timeout covers both tries. */
export function triedTwice(attempt: TreeTry, timeoutMs: number): (keys: TreeKeys) => Promise<Uint8Array> {
  return async (keys) => {
    const abort = new AbortController();
    const until = Date.now() + timeoutMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        abort.abort();
        reject(new Error("CRL tree build timed out"));
      }, timeoutMs);
    });
    const build = async (): Promise<Uint8Array> => {
      const root = await attempt(keys, abort.signal, until);
      const value = bigintOfBytes(root);
      if (root.length !== 32 || value >= TOM256_SCALAR_MODULUS || (value === 0n) !== (keys.count === 0)) throw new Error("Invalid CRL tree root");
      return root;
    };
    try {
      const twice = build().catch((error: unknown) => {
        if (abort.signal.aborted) throw error;
        return build();
      });
      return await Promise.race([twice, deadline]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };
}
