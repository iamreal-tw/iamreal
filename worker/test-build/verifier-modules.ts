// src/verifier-modules.ts of a test build with the verifier's files: the same
// files, and the build of the wasm with entries for tests
// (scripts/verifier-modules.ts, `--test-entries`).
export { default as TEST_WASM } from "../generated/verifier/spartan_verify_stream_test_entries.wasm";
export * from "../src/verifier-modules.ts";
