// The draft inspector, including the exact publishing threshold (#1515).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CHECK_ACCOUNTS, WORD_BLOCKS } from "../../worker/src/face-check.ts";
import { Canvas } from "../../worker/src/raster.ts";
import { darkPicture } from "../../worker/test/face-pictures.ts";
import { block } from "../../worker/test/copy.ts";
import { trialResults } from "../src/contrast.ts";
import { measureKept, takePicture } from "../src/picture.ts";
import { checked, savedSettings } from "../src/work-pages.ts";
import { type Work, missingOf } from "../src/work.ts";

function draft(longAccount = 3): Work {
  const contrasts = CHECK_ACCOUNTS.flatMap(account => WORD_BLOCKS.map(block => ({
    block, account, contrast: account === CHECK_ACCOUNTS[1] && block === "account" ? longAccount : 3,
  })));
  return {
    id: "0".repeat(32), name: "百合", ink: "light", shade: "none", subjects: ["plants"],
    contrasts, revision: 1, pictureVersion: 1, state: "draft", submitted: null,
    reason: null, reasonRules: [], listed: null,
  };
}

test("a draft whose stored PNG cannot be measured has no result to cache", async () => {
  assert.equal(await measureKept(new Uint8Array()), null);
});

test("unmeasurable glyphs leave no result to upload or cache for an older draft", async t => {
  const picture = await darkPicture();
  t.mock.method(Canvas.prototype, "under", () => {});
  assert.equal(await measureKept(picture), null);
  assert.equal(await takePicture(picture), "measurement");
});

test("a missing reading in a full-length array shows the measurement warning", () => {
  const work = draft();
  const contrasts = JSON.parse(JSON.stringify([null, ...work.contrasts.slice(1)]));
  assert.ok(checked({ ...work, contrasts }).text.includes(block("studio-contrast.md", "固定帳號的對比")[9]!));
});

test("missingOf requires all twelve readings before accepting contrast", () => {
  const work = draft();
  const { contrasts } = work;
  for (const incomplete of [
    [], contrasts.slice(1), contrasts.filter(c => c.account === CHECK_ACCOUNTS[0]),
    [...contrasts.slice(1), contrasts[1]!], draft(NaN).contrasts, draft(Infinity).contrasts,
  ]) {
    assert.deepEqual(missingOf({ ...work, contrasts: incomplete }), ["contrast"]);
  }
  assert.deepEqual(missingOf({ ...work, contrasts: JSON.parse('{"length":12}') }), ["contrast"]);
  assert.deepEqual(missingOf(work), []);
});

test("saved previews tolerate null readings and array-like legacy data", () => {
  for (const contrasts of [JSON.parse('[null]'), JSON.parse('{"length":12}')]) {
    const saved = savedSettings({ ...draft(), contrasts }, []);
    assert.equal(saved.canSubmit, false);
    assert.deepEqual(saved.frames, { short: "", long: "" });
  }
});

test("submitted works cannot report passing guidelines with only the short account", () => {
  const work = draft();
  const contrasts = work.contrasts.filter(c => c.account === CHECK_ACCOUNTS[0]);
  const saved = savedSettings({ ...work, state: "in_review", contrasts }, []);
  assert.ok(saved.contrast.includes(block("studio-contrast.md", "固定帳號的對比")[9]!));
  assert.doesNotMatch(saved.contrast, /data-measured-contrast><strong>/);
});

test("3:1 passes in all twelve cells and only the summary is initially visible", () => {
  const result = checked(draft(), true).text;
  assert.match(result, /^<details>\s*<summary[^>]*>[^<]+<\/summary>/);
  for (const name of block("studio.md", "一件作品", 2)) assert.ok(result.includes(name));
  assert.equal(result.match(/3\.00:1/g)?.length, 12);
  assert.doesNotMatch(result, /<button/);
});

test("saving an appearance returns the five summaries after measuring an older draft", () => {
  const [passed, failed] = block("studio.md", "組合的對比");
  const work = draft();
  const pass = work.contrasts;
  const fail = draft(2.999).contrasts;
  const saved = savedSettings({ ...work, appearanceContrasts: { none: pass, light: pass, standard: pass, deep: pass, ink: fail } }, []);
  assert.deepEqual(saved.appearances, {
    none: passed!.replace("N", "3.00"), light: passed!.replace("N", "3.00"),
    standard: passed!.replace("N", "3.00"), deep: passed!.replace("N", "3.00"), ink: failed!.replace("N", "2.99"),
  });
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
  const missing = savedSettings({ ...work, contrasts: fail.slice(0, -1) }, [{ code: "plants", name: "植物", description: "", position: 1 }]);
  assert.equal(missing.canSubmit, false);
  assert.ok(missing.contrast.includes(copy[9]!));
});

test("the trial reports the same 3:1 boundary for each fixed account and identifies the failing block", () => {
  const pass = draft().contrasts;
  const fail = draft(2.999).contrasts;
  const result = trialResults({ none: fail, light: pass, standard: pass, deep: pass, ink: fail });
  const [passed, failed] = block("studio.md", "組合的對比");
  assert.equal(result.first, "light");
  assert.equal(result.choices.light.summary, passed!.replace("N", "3.00"));
  assert.equal(result.choices.none.summary, failed!.replace("N", "2.99"));
  assert.deepEqual(result.choices.none.faint, [block("studio.md", "一件作品", 2)[5]]);
  assert.deepEqual(result.choices.none.cells.filter(cell => cell.failed), [
    { account: CHECK_ACCOUNTS[1], block: "account", ratio: "2.99:1", failed: true },
  ]);
});
