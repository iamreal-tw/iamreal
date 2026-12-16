import assert from "node:assert/strict";
import { test } from "node:test";
import { block, codeBlocks, readCopy } from "../../worker/test/copy.ts";
import { TRIAL_SCRIPT } from "../src/trial-script.ts";
import { trialPage } from "../src/trial.tsx";

test("the trial and its browser messages use the copy file", async () => {
  const page = await trialPage({ host: "studio.iamreal.tw", site: "iamreal.tw", data: "data.iamreal.tw", mail_from: "no-reply@studio.iamreal.tw" });
  const copy = codeBlocks(readCopy("studio-trial.md"));
  for (const line of copy.slice(1).flat()) {
    const text = line.replace(/^\[ (.+) \]$|^\[(.+)\]\(網址\)$/, "$1$2");
    assert.ok(page.includes(text) || TRIAL_SCRIPT.includes(text), line);
  }
  assert.ok(TRIAL_SCRIPT.includes(block("studio.md", "對比的摘要")[1]!));
  for (const text of [
    ...block("studio-contrast.md", "固定帳號的對比").slice(0, 4),
    ...block("studio.md", "一件作品", 2),
  ]) assert.ok(page.includes(text), text);
  for (const line of block("studio.md", "自訂預覽帳號")) {
    if (!line.startsWith("N /")) assert.ok(page.includes(line), line);
  }
  assert.ok(page.includes(block("studio.md", "預覽標記")[0]!));
});
