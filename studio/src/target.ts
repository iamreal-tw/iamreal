// What the studio trusts that the test build replaces: the clock. This file
// is the deployed build's: the rest of src/ imports it as `#target`
// (package.json, "imports"). The test build puts test-build/target.ts in its
// place (test/build.ts); test/config.test.ts checks that the deployed build
// holds nothing of that one.

/** The time. */
export function now(): Date {
  return new Date();
}
