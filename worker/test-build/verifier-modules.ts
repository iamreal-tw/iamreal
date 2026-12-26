// src/verifier-modules.ts of a test build with the verifier's files: the same
// files, and the build of the wasm that can be made to abort
// (scripts/verifier-modules.ts, `--test-trap`).
export { default as TRAP_WASM } from "../generated/verifier/spartan_verify_stream_test_trap.wasm";
export * from "../src/verifier-modules.ts";
