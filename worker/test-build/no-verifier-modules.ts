// src/verifier-modules.ts of the builds made without the verifier's files
// (test/build.ts): the verifier in the Worker loads no key and says so.
import type * as Deployed from "../src/verifier-modules.ts";

export const WASM: typeof Deployed.WASM = null;
export const KEYS: typeof Deployed.KEYS = {};
export const VALID_PROOFS: typeof Deployed.VALID_PROOFS = {};
