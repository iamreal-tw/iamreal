// Shared HTML responses behind the pages' per-IP limit (ADR-0026).
import { now } from "#target";
import { PROOF_LOG_PAGE_CACHE, PROOF_LOG_PAGE_CACHE_SECONDS, PROOF_LOG_PAGE_REVALIDATE } from "./headers.ts";

const STARTED_AT = "X-Visitor-Cache-Started-At";

export function visitorCacheRequest(request: Request, url: URL, logName: string, clearedOn: string | null): Request | null {
  if (request.method !== "GET" || request.headers.has("Authorization") || request.headers.has("Cookie") ||
      request.headers.has("Range") || /\b(?:no-cache|no-store|max-age\s*=\s*0)\b/i.test(request.headers.get("Cache-Control") ?? "") ||
      request.headers.get("Pragma")?.toLowerCase() === "no-cache") return null;
  const key = new URL(url.origin + url.pathname);
  // Scope entries to the host and log (including a reset of the test log).
  // Use a different version when changing the format of the stored response.
  key.searchParams.set("__visitor_page_v1", JSON.stringify([logName, clearedOn]));
  return new Request(key);
}

function generationKey(site: URL, logName: string, clearedOn: string | null): Request {
  const key = new URL("/__visitor_cache_generation", site);
  key.searchParams.set("log", JSON.stringify([logName, clearedOn]));
  return new Request(key);
}

// Establish the namespace before reading any page data. An in-flight writer
// can then populate only its original namespace, even after a purge.
export async function visitorPageKey(cache: Pick<Cache, "match" | "put">, request: Request, logName: string, clearedOn: string | null): Promise<Request | null> {
  const site = new URL(request.url);
  const base = visitorCacheRequest(request, site, logName, clearedOn);
  if (!base) return null;
  const key = generationKey(site, logName, clearedOn);
  try {
    const active = await cache.match(key);
    let generation = active ? await active.text() : "";
    if (!generation) {
      generation = crypto.randomUUID();
      await cache.put(key, new Response(generation, { headers: { "Cache-Control": "public, max-age=86400" } }));
    }
    const scoped = new URL(base.url);
    scoped.searchParams.set("generation", generation);
    return new Request(scoped);
  } catch {
    return null;
  }
}

export async function invalidateVisitorPages(cache: Pick<Cache, "delete"> | undefined, site: URL, logName: string, clearedOn: string | null): Promise<void> {
  if (cache) await cache.delete(generationKey(site, logName, clearedOn));
}

export function visitorCache(): Cache | undefined {
  return typeof caches === "undefined" ? undefined : (caches as unknown as { default: Cache }).default;
}

/** A cache failure is a miss. Measure age from before reading the log so a
 * slow read and the browser's cache use the same 60 seconds as the edge. */
export async function readVisitorCache(cache: Pick<Cache, "match">, key: Request): Promise<Response | undefined> {
  try {
    const hit = await cache.match(key);
    const startedAt = hit?.headers.get(STARTED_AT);
    if (!hit || !startedAt) return undefined;
    const elapsed = now().getTime() - Number(startedAt);
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= PROOF_LOG_PAGE_CACHE_SECONDS * 1_000) return undefined;
    const response = new Response(hit.body, hit);
    response.headers.delete(STARTED_AT);
    // Cloudflare can raise max-age on a cache hit to the zone's Browser Cache TTL.
    response.headers.set("Cache-Control", PROOF_LOG_PAGE_REVALIDATE);
    for (const header of ["Expires", "CDN-Cache-Control", "Cloudflare-CDN-Cache-Control", "Surrogate-Control"]) {
      response.headers.delete(header);
    }
    response.headers.set("Age", String(Math.ceil(elapsed / 1_000)));
    return response;
  } catch {
    return undefined;
  }
}

/** Give browsers the remaining freshness, including when the edge cache was bypassed. */
export async function finishVisitorPage(response: Response, startedAt: number, cache?: Cache, key?: Request): Promise<void> {
  if (response.headers.get("Cache-Control") !== PROOF_LOG_PAGE_CACHE) return;
  response.headers.set("Cache-Control", PROOF_LOG_PAGE_REVALIDATE);
  if (cache !== undefined && key !== undefined &&
      (response.status === 200 || response.status === 404 || response.status === 302) &&
      !response.headers.has("Set-Cookie") && !response.headers.has("Vary") &&
      now().getTime() - startedAt < PROOF_LOG_PAGE_CACHE_SECONDS * 1_000) {
    try {
      const copy = new Response(response.clone().body, response);
      copy.headers.set(STARTED_AT, String(startedAt));
      await cache.put(key, copy);
    } catch {
      // A cache write must not turn a page that was made successfully into an error.
    }
  }
  const elapsed = now().getTime() - startedAt;
  if (elapsed >= PROOF_LOG_PAGE_CACHE_SECONDS * 1_000) response.headers.set("Cache-Control", "no-store");
  else response.headers.set("Age", String(Math.ceil(elapsed / 1_000)));
}
