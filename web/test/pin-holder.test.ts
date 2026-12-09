import assert from "node:assert/strict";
import { test } from "node:test";
import { PinHolder } from "../src/card/pin-holder.ts";

test("the PIN can be taken once before the deadline", () => {
  const holder = new PinHolder(() => 99);
  holder.put("123456", 100);
  assert.equal(holder.take(), "123456");
  assert.equal(holder.take(), null);
});

test("taking at the deadline clears the PIN even if the clock goes back", () => {
  let now = 100;
  const holder = new PinHolder(() => now);
  holder.put("123456", 100);
  assert.equal(holder.take(), null);
  now = 99;
  assert.equal(holder.take(), null);
});
