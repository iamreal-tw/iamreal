import calculator from "iamreal:witness-calculator";
import { wipeInputs } from "./inputs.ts";
import type { Reply } from "./worker-call.ts";

export interface WitnessRequest {
  wasm: Uint8Array;
  inputs: Record<string, unknown>;
}

self.onmessage = async ({ data }: MessageEvent<WitnessRequest>) => {
  const send = (reply: Reply<Uint8Array>, transfer: Transferable[] = []) => self.postMessage(reply, { transfer });
  try {
    const witness = await (await calculator(data.wasm)).calculateBinWitness(data.inputs, 1);
    send({ result: witness }, [witness.buffer]);
  } catch {
    // Circom diagnostics can include private signals.
    send({ error: true });
  } finally {
    wipeInputs(data.inputs);
  }
};
