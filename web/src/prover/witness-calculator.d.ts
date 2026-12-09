declare module "iamreal:witness-calculator" {
  export default function calculator(wasm: Uint8Array): Promise<{
    calculateBinWitness(inputs: Record<string, unknown>, sanityCheck: number): Promise<Uint8Array<ArrayBuffer>>;
  }>;
}
