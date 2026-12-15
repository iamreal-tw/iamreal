// Bundled into trial.js. Only the prepared PNG crosses this boundary.
import { trialResults } from "./contrast.ts";
import { measureKept } from "./picture.ts";

declare const self: {
  onmessage: (event: { data: Blob }) => void;
  postMessage(result: ReturnType<typeof trialResults> | null): void;
};

self.onmessage = async ({ data }) => {
  try {
    const measurements = await measureKept(new Uint8Array(await data.arrayBuffer()));
    self.postMessage(measurements && trialResults(measurements));
  } catch {
    self.postMessage(null);
  }
};
