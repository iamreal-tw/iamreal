import { ArtifactError } from "./artifacts.ts";

export type Reply<T> = { result: T } | { error: true; artifact?: string; integrity?: true };

function workerError(reply: { error: true; artifact?: unknown; integrity?: unknown }, artifactErrors: boolean): Error {
  const fields = Object.keys(reply);
  if (fields.length === 1 && fields[0] === "error") return new Error("WASM worker failed");
  if (artifactErrors && typeof reply.artifact === "string" &&
      (!("integrity" in reply) || reply.integrity === true) &&
      fields.every((field) => field === "error" || field === "artifact" || field === "integrity")) {
    return new ArtifactError(reply.artifact, "could not be loaded", reply.integrity === true);
  }
  return new Error("WASM worker reply could not be read");
}

export function workerSession(start: () => Worker, signal?: AbortSignal, { artifactErrors = true } = {}) {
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
              reject(workerError(data, artifactErrors));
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
  const session = workerSession(start, signal, { artifactErrors: false });
  try {
    return await session.call<T>(request, transfer);
  } finally {
    session.close();
  }
}
