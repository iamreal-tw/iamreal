// A request of the page stopped on its way, or its answer rewritten.

import { page, browser } from "./browser.ts";

/** Answers a same-origin request of the page with other bytes, or fails it. */
export async function intercept(pattern: string | string[], act: (p: any) => Promise<unknown>, stage: "Request" | "Response" = "Request"): Promise<() => Promise<void>> {
  const patterns = (Array.isArray(pattern) ? pattern : [pattern]).map(urlPattern => ({ urlPattern, requestStage: stage }));
  const disable = () => page.send("Fetch.disable", {}, 5000);
  try {
    await page.send("Fetch.enable", { patterns }, 5000);
  } catch (error) {
    // Chrome may have enabled interception even if its reply never arrived.
    await disable().catch(cleanup => { throw new AggregateError([error, cleanup], "setting up request interception"); });
    throw error;
  }
  const off = browser.on((m, p, s) => {
    if (m === "Fetch.requestPaused" && s === page.sessionId) act(p).catch((e) => console.log(`   (intercepting ${p.request?.url}: ${e.message})`));
  });
  return async () => {
    off();
    await disable();
  };
}

/**
 * Changes the server's JSON answers on `pattern` on their way to the page
 * (a server that reports something else than its proof log holds, or an answer
 * the page cannot read). `seen` gets each answer as the server sent it.
 */
export async function rewrite(pattern: string | string[], f: (body: any, url: string) => any, seen: unknown[] = []): Promise<() => Promise<void>> {
  return intercept(
    pattern,
    async (p) => {
      const r = await page.send("Fetch.getResponseBody", { requestId: p.requestId });
      const body = JSON.parse(r.base64Encoded ? Buffer.from(r.body, "base64").toString() : r.body);
      seen.push(JSON.parse(JSON.stringify(body)));
      const changed = f(body, p.request.url) ?? body;
      await page.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: p.responseStatusCode, responseHeaders: p.responseHeaders, body: Buffer.from(JSON.stringify(changed)).toString("base64") });
    },
    "Response",
  );
}
