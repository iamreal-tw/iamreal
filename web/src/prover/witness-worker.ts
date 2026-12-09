import { WITNESS_CALCULATOR_PATH } from "./artifacts.ts";
import { wipeInputs } from "./inputs.ts";
import type { Reply } from "./worker-call.ts";

export interface WitnessRequest {
  wasm: Uint8Array;
  inputs: Record<string, unknown>;
}

type Calculator = (wasm: Uint8Array) => Promise<{
  calculateBinWitness(inputs: Record<string, unknown>, sanityCheck: number): Promise<Uint8Array<ArrayBuffer>>;
}>;

self.onmessage = async ({ data }: MessageEvent<WitnessRequest>) => {
  const send = (reply: Reply<Uint8Array>, transfer: Transferable[] = []) => self.postMessage(reply, { transfer });
  try {
    const { default: calculator } = await import(/* @vite-ignore */ WITNESS_CALCULATOR_PATH) as { default: Calculator };
    const witness = await (await calculator(data.wasm)).calculateBinWitness(data.inputs, 1);
    send({ result: witness }, [witness.buffer]);
  } catch {
    // Circom diagnostics can include private signals.
    send({ error: true });
  } finally {
    wipeInputs(data.inputs);
  }
};
