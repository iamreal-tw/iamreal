// Poseidon2 for the frozen Noir vectors. Use the circuit test package's
// pinned dependency, which is absent from the browser build.
import { createRequire } from "node:module";
import { inlineRunner } from "./fixtures/noir-build-tree.ts";
import { bytesHasher, type SyncPoseidon2, syncHash } from "./fixtures/noir-hasher.ts";

const require = createRequire(new URL("../../circuits/package.json", import.meta.url));
const { BackendType, BarretenbergSync } = require("@aztec-foundation/bb.js");

let bb: Promise<SyncPoseidon2> | undefined;
const syncBb = (): Promise<SyncPoseidon2> => (bb ??= BarretenbergSync.new({ backend: BackendType.Wasm, threads: 1 }));

export async function poseidon() {
  const b = await syncBb();
  return {
    hash2: (x: bigint, y: bigint) => syncHash(b, x, y),
    hash3: (x: bigint, y: bigint, z: bigint) => syncHash(b, x, y, z),
    hasher: bytesHasher(b),
    runner: () => inlineRunner(bytesHasher(b), (x, y) => syncHash(b, x, y)),
  };
}
