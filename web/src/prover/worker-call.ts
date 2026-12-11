import { ArtifactError } from "./artifacts.ts";

export type Reply<T> = { result: T } | { error: true; artifact?: string; integrity?: true };

export function workerSession(start: () => Worker, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const worker = start();
  let closed = false;
  let rejected: ((error: unknown) => void) | undefined;
  const close = (error: unknown = new Error("WASM worker closed")) => {
    if (closed) return;
    closed = true;
    signal?.removeEventListener("abort", abort);
    worker.terminate();
    rejected?.(error);
  };
  const abort = () => close(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  worker.onerror = (event) => {
    event.preventDefault();
    close(new Error("WASM worker could not run"));
  };
  worker.onmessageerror = () => close(new Error("WASM worker reply could not be read"));

  return {
    close,
    async call<T, P = never>(request: unknown, transfer: Transferable[] = [], onProgress?: (progress: P) => void): Promise<T> {
      if (closed || rejected) throw new Error("WASM worker is unavailable");
      try {
        return await new Promise<T>((resolve, reject) => {
          rejected = reject;
          worker.onmessage = ({ data }: MessageEvent<Reply<T> | { progress: P }>) => {
            if (!data || typeof data !== "object") reject(new Error("WASM worker reply could not be read"));
            else if ("progress" in data && onProgress && !("result" in data) && !("error" in data)) onProgress(data.progress);
            else if ("result" in data && !("progress" in data) && !("error" in data)) resolve(data.result);
            else if ("error" in data && data.error === true && !("progress" in data) && !("result" in data)) {
              reject(data.artifact ? new ArtifactError(data.artifact, "could not be loaded", data.integrity) : new Error("WASM worker failed"));
            } else reject(new Error("WASM worker reply could not be read"));
          };
          worker.postMessage(request, transfer);
        });
      } finally {
        rejected = undefined;
      }
    },
  };
}

/** A one-shot worker releases its WASM memory before returning. */
export async function workerCall<T>(
  start: () => Worker,
  request: unknown,
  transfer: Transferable[],
  signal?: AbortSignal,
): Promise<T> {
  const session = workerSession(start, signal);
  try {
    return await session.call<T>(request, transfer);
  } finally {
    session.close();
  }
}
