import { PROVING_KEYS, PROVING_KEY_STORAGE, provingKeyPath } from "iamreal-protocol/circuits.ts";

const KEY_PATHS = new Set(Object.values(PROVING_KEYS).map(provingKeyPath));

/** Stream a pinned test key on localhost, where the public bucket's CORS rule does not apply. */
export async function localProvingKey(request: Request, upstream = fetch): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (request.method !== "GET" || !KEY_PATHS.has(pathname)) return null;
  const response = await upstream(new URL(pathname, PROVING_KEY_STORAGE.test.origin), { redirect: "manual" });
  if (response.status !== 200 || response.headers.get("Content-Type") !== "application/gzip" || response.headers.has("Content-Encoding")) {
    await response.body?.cancel();
    return new Response(null, { status: response.status === 404 ? 404 : 502 });
  }
  return new Response(response.body, { headers: { "Content-Type": "application/gzip", "X-Content-Type-Options": "nosniff" } });
}
