// The Worker Cache API is local to the data centre handling this request.
export const localCache = (): Cache | null =>
  typeof caches === "undefined" ? null : (caches as unknown as { default?: Cache }).default ?? null;

/** Skip cache errors so a withdrawn resource still returns its normal response. */
export async function removeFromLocalCache(url: string): Promise<void> {
  try {
    await localCache()?.delete(new Request(url));
  } catch (error) {
    console.error(JSON.stringify({ event: "local_cache_delete_failed", error: error instanceof Error ? error.name : "unknown" }));
  }
}
