// The draft inspector, including the exact publishing threshold (#1515).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CHECK_ACCOUNTS, WORD_BLOCKS } from "../../worker/src/face-check.ts";
import { block } from "../../worker/test/copy.ts";
import { measureKept } from "../src/picture.ts";
import { checked, savedSettings } from "../src/work-pages.ts";
import type { Work } from "../src/work.ts";

function draft(longAccount = 3): Work {
  const contrasts = CHECK_ACCOUNTS.flatMap(account => WORD_BLOCKS.map(block => ({
    block, account, contrast: account === CHECK_ACCOUNTS[1] && block === "account" ? longAccount : 3,
  })));
  return {
    id: "0".repeat(32), name: "百合", ink: "light", shade: "none", subjects: ["plants"],
    contrasts, revision: 1, pictureVersion: 1, state: "draft", series: null, submitted: null,
    reason: null, reasonRules: [], listed: null,
  };
}

test("a draft whose stored PNG cannot be measured has no result to cache", async () => {
  assert.equal(await measureKept(new Uint8Array()), null);
});

test("3:1 passes in all twelve cells and only the summary is initially visible", () => {
  const result = checked(draft(), true).text;
  assert.match(result, /^<details>\s*<summary[^>]*>[^<]+<\/summary>/);
  for (const name of block("studio.md", "一件作品", 2)) assert.ok(result.includes(name));
  assert.equal(result.match(/3\.00:1/g)?.length, 12);
  assert.doesNotMatch(result, /<button/);
});

test("a failure on the long account alone identifies its block and offers the recommended passing alternative", () => {
  const copy = block("studio-contrast.md", "固定帳號的對比");
  const work = draft(2.999);
  const fail = work.contrasts;
  const pass = draft().contrasts;
  const result = checked({ ...work, appearanceContrasts: { none: fail, light: fail, standard: pass, deep: pass, ink: fail } }, true).text;
  assert.equal(result.match(/data-jump=/g)?.length, 1);
  assert.match(result, /data-jump="long" data-block="account"[^>]*>2.99:1</);
  assert.match(result, /data-apply="standard"/);
  assert.ok(result.includes(copy[7]!));
  assert.ok(result.includes(copy[5]!.replace("@alice", "@" + CHECK_ACCOUNTS[1])));
  assert.doesNotMatch(result, /data-apply="deep"/);
});

test("only five complete failures call for changing the picture. Incomplete results never pass", () => {
  const copy = block("studio-contrast.md", "固定帳號的對比");
  const work = draft(2);
  const fail = work.contrasts;
  const measurements = { none: fail, light: fail, standard: fail, deep: fail, ink: fail };
  const result = checked({ ...work, appearanceContrasts: measurements }, true).text;
  assert.ok(result.includes(copy[8]!));
  assert.doesNotMatch(result, /data-apply/);
  const incomplete = checked({ ...work, appearanceContrasts: { ...measurements, light: [] } }, true).text;
  assert.ok(incomplete.includes(copy[9]!) && !incomplete.includes(copy[8]!));
  const missing = savedSettings({ ...work, contrasts: fail.slice(0, -1) }, [], [{ code: "plants", name: "植物", position: 1 }]);
  assert.equal(missing.canSubmit, false);
  assert.ok(missing.contrast.includes(copy[9]!));
});
