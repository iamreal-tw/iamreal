import assert from "node:assert/strict";
import { test } from "node:test";
import { type BlockContrast, CHECK_ACCOUNTS, WORD_BLOCKS } from "../../worker/src/face-check.ts";
import { firstAppearance } from "../src/work.ts";

const blocks = (contrast: number): BlockContrast[] =>
  CHECK_ACCOUNTS.flatMap((account) => WORD_BLOCKS.map((block) => ({ account, block, contrast })));

test("an unshaded first appearance uses the higher minimum before truncation, white on a tie", () => {
  const passing = { none: blocks(3.001), ink: blocks(3.002), light: blocks(4), standard: blocks(5), deep: blocks(6) };
  assert.equal(firstAppearance(passing), "ink");
  assert.equal(firstAppearance({ ...passing, none: blocks(3.003) }), "none");
  assert.equal(firstAppearance({ ...passing, none: blocks(3.002) }), "none");
});

test("a single faint block on either account rules out white, even when only ink passes", () => {
  for (const faint of blocks(2.9999)) {
    const none = blocks(5).map((c) => c.block === faint.block && c.account === faint.account ? faint : c);
    assert.equal(firstAppearance({ none, ink: blocks(3), light: blocks(2), standard: blocks(2), deep: blocks(2) }), "ink", `${faint.account} ${faint.block}`);
  }
});

test("the lightest passing shade wins at 3:1 when both unshaded options fail", () => {
  const shaded = { none: blocks(2.9999), ink: blocks(2), light: blocks(3), standard: blocks(4), deep: blocks(5) };
  assert.equal(firstAppearance(shaded), "light");
  assert.equal(firstAppearance({ ...shaded, light: blocks(2.99) }), "standard");
  assert.equal(firstAppearance({ ...shaded, light: blocks(2.9), standard: blocks(2.99) }), "deep");
});

test("when all fail, keep the highest minimum and break ties in first-upload order", () => {
  const failing = { none: blocks(2), ink: blocks(2), light: blocks(2), standard: blocks(2), deep: blocks(2) };
  assert.equal(firstAppearance(failing), "none");
  assert.equal(firstAppearance({ ...failing, ink: blocks(2.8), light: blocks(2.8) }), "ink");
  assert.equal(firstAppearance({ ...failing, light: blocks(2.8), standard: blocks(2.8) }), "light");
  assert.equal(firstAppearance({ ...failing, standard: blocks(2.801), deep: blocks(2.802) }), "deep");
});

test("there is no first appearance until all five have complete readings", () => {
  const pass = blocks(4);
  const complete = { none: pass, ink: pass, light: pass, standard: pass, deep: pass };
  for (const key of Object.keys(complete)) {
    assert.equal(firstAppearance({ ...complete, [key]: [] }), null, key);
  }
  assert.equal(firstAppearance({ none: [], ink: [], light: [], standard: [], deep: [] }), null);
});
