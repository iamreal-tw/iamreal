import type { Noir } from "@noir-lang/noir_js";
import { bytesOfHex } from "iamreal-protocol/bytes.ts";
import type { CircuitName } from "../../src/issuers.ts";

export interface RandomnessFixture {
  circuit: CircuitName;
  inputs: Record<string, string | number | boolean | string[]>;
}

export function noirInputs({ inputs }: RandomnessFixture): Parameters<Noir["execute"]>[0] {
  return {
    ...inputs,
    ...Object.fromEntries(["tbs", "scope", "declaration_code"].map((key) => [key, [...bytesOfHex(inputs[key] as string)]])),
  };
}
