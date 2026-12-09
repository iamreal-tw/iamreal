// The Worker restarted.

import { check } from "../tools/run.ts";
import { worker, PAGE_ORIGIN } from "../tools/server.ts";
import { recordCount } from "../tools/counts.ts";
import { tryRecordStep } from "../tools/try-step.ts";

// The Worker restarted ----------

await tryRecordStep("the Worker restarted", async () => {
  // The whole Worker and its Durable Object stop and start again: what they stored and the bucket's files stay,
  // and the clock is set again with the next request.
  const before = await recordCount();
  await worker.restart();
  const config = await (await fetch(`${PAGE_ORIGIN}/api/v1/config`)).json();
  check(Array.isArray(config.platforms) && config.platforms.length === 2 && (await recordCount()) === before, `the Worker answers again, on the same address, with the same proof log of ${before} records`);
});
