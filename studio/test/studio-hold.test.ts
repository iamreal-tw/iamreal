import assert from "node:assert/strict";
import { test } from "node:test";
import { block } from "../../worker/test/copy.ts";
import type { CurrentListing } from "../../worker/src/studio-listing.ts";
import { listingResult } from "../src/work-pages.ts";

const at = "2026-12-05T00:00:00Z";
const first = { code: "bear", at, series: null, picture: "faces/bear.png" };
const current = { state: "unlisted", at, canRestore: false, by: "maintainer", reason: "review" } as const;
const show = (current: CurrentListing) => listingResult({ result: "written", version: 2, first, current }).text;

test("restrictions show a fixed disclosure and the published contact, never an internal note", () => {
  const [title, ...lines] = block("studio-hold.md", "設計師查看限制");
  const contact = lines.pop()!;
  for (const [i, restriction] of (["account_control", "copyright", "legal", "other_content"] as const).entries()) {
    const input = { ...current, restriction, basis: "private-evidence" };
    const page = show(input);
    assert.ok(page.includes(title!) && page.includes(lines[i]!));
    assert.ok(page.replace(/<[^>]+>/g, "").includes(contact));
    assert.match(page, /href="mailto:th33ts@gmail\.com"/);
    assert.doesNotMatch(page, /private-evidence/);
  }
  for (const line of block("studio-hold.md", "設計師查看限制", 1)) assert.ok(show({ ...current, restriction: "released" }).includes(line));
  assert.doesNotMatch(show(current), /mailto:/);
});
