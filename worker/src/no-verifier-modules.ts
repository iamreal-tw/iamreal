// In place of verifier-modules.ts in the builds made without the verifier's
// files, which are never deployed (scripts/deploy.ts, `bundleWorker`): the verifier in the Worker loads no key and says so.
import type * as Deployed from "./verifier-modules.ts";

export const WASM: typeof Deployed.WASM = null;
export const KEYS: typeof Deployed.KEYS = {};
export const VALID_PROOFS: typeof Deployed.VALID_PROOFS = {};
