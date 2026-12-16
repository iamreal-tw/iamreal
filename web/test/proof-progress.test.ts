import assert from "node:assert/strict";
import { test } from "node:test";
import { proofProgressClock } from "../src/ui/proof-progress.ts";

test("retry picks up the elapsed time with the wait for the cardholder left out", () => {
  let now = 1_000;
  const clock = proofProgressClock(() => now);
  clock.resume();
  now += 25_500;
  // The move from the witness to the proof and from the proof to submission
  // can both ask the screen to render the clock again.
  clock.resume();
  now += 4_000;
  clock.pause();
  assert.deepEqual(clock.sample(), { seconds: 29, announceLonger: false });

  now += 90_000;
  assert.deepEqual(clock.sample(), { seconds: 29, announceLonger: false });
  clock.resume();
  assert.deepEqual(clock.sample(), { seconds: 29, announceLonger: false });
  now += 500;
  assert.deepEqual(clock.sample(), { seconds: 30, announceLonger: false });
});

test("the longer wait is announced once after more than 60 seconds of work", () => {
  let now = 1_000;
  const clock = proofProgressClock(() => now);
  clock.resume();
  now += 45_000;
  clock.pause();
  now += 80_000;
  clock.resume();
  now += 15_000;
  assert.deepEqual(clock.sample(), { seconds: 60, announceLonger: false });
  now += 1;
  assert.deepEqual(clock.sample(), { seconds: 60, announceLonger: true });
  now += 1_000;
  assert.deepEqual(clock.sample(), { seconds: 61, announceLonger: false });
  clock.pause();
  now += 5_000;
  clock.resume();
  assert.deepEqual(clock.sample(), { seconds: 61, announceLonger: false });
});

test("a new card proof starts from zero and can announce a longer wait again", () => {
  let now = 1_000;
  const previous = proofProgressClock(() => now);
  previous.resume();
  now += 61_000;
  assert.deepEqual(previous.sample(), { seconds: 61, announceLonger: true });
  previous.pause();

  const next = proofProgressClock(() => now);
  now += 100_000;
  next.resume();
  assert.deepEqual(next.sample(), { seconds: 0, announceLonger: false });
  now += 61_000;
  assert.deepEqual(next.sample(), { seconds: 61, announceLonger: true });
});
