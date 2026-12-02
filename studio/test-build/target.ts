// src/target.ts of the test build (test/build.ts): a clock the test sets
// (test-build/index.ts). Never in the deployed build (test/config.test.ts).

let testClock: number | undefined;

/** The time the test set, or the real time if it set none. */
export function now(): Date {
  return new Date(testClock ?? Date.now());
}

/** From now on `now()` is this many milliseconds after the epoch. */
export function setTestClock(ms: number): void {
  testClock = ms;
}
