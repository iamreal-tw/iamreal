// The CRL mirror's Poseidon2 hash. The builder checks the module's SHA-256
// before bundling it. The mirror moves to the Container in #1325.
import wasm from "../generated/barretenberg.wasm";
import { Barretenberg } from "./barretenberg.ts";
import { Engine } from "./engine.ts";
import { poseidon2On } from "./poseidon2.ts";

export const poseidon2Hash = poseidon2On(new Engine(() => new Barretenberg(wasm)));
