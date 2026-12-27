import { packTreeKeys } from "./crl.ts";
import { triedTwice } from "./crl-tree.ts";

export const TREE_URL = "http://container/crl-tree";

/** The timeout covers startup, the request and the complete reply, twice if the first fails. */
export function containerTreeBuilder(send: (request: Request) => Promise<Response>, timeoutMs: number) {
  return triedTwice(async (keys, signal) => {
    const response = await send(new Request(TREE_URL, {
      method: "POST",
      body: packTreeKeys(keys),
      headers: { "Content-Type": "application/octet-stream" },
      redirect: "manual",
      signal,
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
    return root.subarray(0, size);
  }, timeoutMs);
}
