import assert from "node:assert/strict";
import { test } from "node:test";
import { assertProofRandomness } from "./fixtures/proof-randomness.mjs";

const first = Buffer.alloc(14_656);
const changed = Buffer.alloc(14_656, 1);

test("rejects identical proofs", () => {
  assert.throws(() => assertProofRandomness(first, Buffer.from(first)), /Gemini/);
});

test("rejects proofs with the same masks even when other fields change", () => {
  const second = Buffer.from(changed);
  first.copy(second, 8 * 32, 8 * 32, 12 * 32);
  first.copy(second, 44 * 32, 44 * 32, 49 * 32);
  assert.throws(() => assertProofRandomness(first, second), /Gemini.*Libra commitment.*Libra:Sum/);
});

test("checks each witness commitment and each remaining field", () => {
  const second = Buffer.from(changed);
  first.copy(second, 16 * 32, 16 * 32, 20 * 32);
  first.copy(second, 303 * 32, 303 * 32, 304 * 32);
  assert.throws(() => assertProofRandomness(first, second), /witness commitment 2.*303/);
});

test("allows equal coordinates within changed commitments and equal public fields", () => {
  const second = Buffer.from(changed);
  first.copy(second, 0, 0, 8 * 32);
  first.copy(second, 275 * 32, 275 * 32, 303 * 32);
  for (let i = 8; i < 48; i += 4) first.copy(second, i * 32, i * 32, (i + 3) * 32);
  assert.doesNotThrow(() => assertProofRandomness(first, second));
});

test("rejects incorrect proof lengths", () => {
  assert.throws(() => assertProofRandomness(first, changed.subarray(32)), /14656 bytes/);
});
