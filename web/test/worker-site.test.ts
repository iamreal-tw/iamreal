import assert from "node:assert/strict";
import { Agent, get } from "node:http";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { startWorkerSite } from "./e2e/worker-site.ts";

test("an app connection survives pauses between requests to the local Worker", { timeout: 30_000 }, async ({ signal }) => {
  const site = await startWorkerSite();
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const configPort = () => new Promise<number>((resolve, reject) => {
    const request = get(`${site.origin}/api/v1/config`, { agent, signal }, (response) => {
      const port = response.socket.localPort;
      response.resume().on("end", () => {
        if (response.statusCode === 200 && port !== undefined) resolve(port);
        else reject(new Error(`config returned HTTP ${response.statusCode}`));
      });
      response.on("error", reject);
    });
    request.on("error", reject);
  });
  try {
    const before = await configPort();
    await setTimeout(6_500, undefined, { signal });
    assert.equal(await configPort(), before, "the idle timeout must outlast gaps between app requests");
  } finally {
    agent.destroy();
    await site.close();
  }
});
