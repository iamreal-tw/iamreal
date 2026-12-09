import type { Fetch } from "../api.ts";
import { reactorModule } from "../prover/engine.ts";
import { workerCall } from "../prover/worker-call.ts";
import type { TreeBuilder } from "./build.ts";
import type { TreeRequest } from "./tree-worker.ts";
import type { TreeResult } from "./tree.ts";

export async function startTreeBuilder(fetch: Fetch): Promise<TreeBuilder> {
  const module = await reactorModule(fetch);
  const controller = new AbortController();
  return {
    build: (keys, count, serial) => workerCall<TreeResult>(
      () => new Worker(new URL("./tree-worker.ts", import.meta.url), { type: "module" }),
      { module, keys, count, serial } satisfies TreeRequest,
      [keys.buffer as ArrayBuffer], controller.signal,
    ),
    close: () => controller.abort(),
  };
}
