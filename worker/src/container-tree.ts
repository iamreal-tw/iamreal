import { bigintOfBytes } from "iamreal-protocol/bytes.ts";
import { TOM256_SCALAR_MODULUS } from "iamreal-protocol/field.ts";
import { type TreeKeys, packTreeKeys } from "./crl.ts";

export const TREE_URL = "http://container/crl-tree";

/** A tree that fails is asked for once more. The timeout covers both tries: startup, the request and the complete reply. */
export function containerTreeBuilder(send: (request: Request) => Promise<Response>, timeoutMs: number) {
  return async (keys: TreeKeys): Promise<Uint8Array> => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        abort.abort();
        reject(new Error("CRL tree build timed out"));
      }, timeoutMs);
    });
    const build = async (): Promise<Uint8Array> => {
      const response = await send(new Request(TREE_URL, {
        method: "POST",
        body: packTreeKeys(keys),
        headers: { "Content-Type": "application/octet-stream" },
        redirect: "manual",
        signal: abort.signal,
      }));
      if (response.status !== 200) {
        void response.body?.cancel().catch(() => {});
        throw new Error("CRL tree builder unavailable");
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error("Missing CRL tree root from Container");
      const root = new Uint8Array(32);
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value.length > root.length - size) {
            void reader.cancel().catch(() => {});
            throw new Error("Oversized CRL tree root from Container");
          }
          root.set(value, size);
          size += value.length;
        }
      } finally {
        reader.releaseLock();
      }
      const value = bigintOfBytes(root);
      if (size !== root.length || value >= TOM256_SCALAR_MODULUS || (value === 0n) !== (keys.count === 0)) {
        throw new Error("Invalid CRL tree root from Container");
      }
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
