import assert from "node:assert/strict";
import { test } from "node:test";
import { block } from "../../worker/test/copy.ts";
import type { CurrentListing } from "../../worker/src/studio-listing.ts";
import { listingResult } from "../src/work-pages.ts";

const at = "2026-12-05T00:00:00Z";
const first = { code: "bear", at, series: null, picture: "faces/bear.png" };
const current = { state: "unlisted", at, canRestore: false, by: "maintainer", reason: "review" } as const;
const site = "example.org";
const show = (current: CurrentListing) => listingResult({ result: "written", version: 2, first, current }, { site }).text;

test("restrictions show a fixed disclosure and the configured privacy link, never an internal note", () => {
  const [title, ...lines] = block("studio-hold.md", "設計師查看限制");
  const contact = lines.pop()!;
  for (const [i, restriction] of (["account_control", "copyright", "legal", "other_content"] as const).entries()) {
    const input = { ...current, restriction, basis: "private-evidence" };
    const page = show(input);
    assert.ok(page.includes(title!) && page.includes(lines[i]!));
    assert.ok(page.replace(/<[^>]+>/g, "").includes(contact));
    assert.ok(page.includes(`href="https://${site}/privacy">隱私權說明</a>`));
    assert.doesNotMatch(page, /private-evidence|mailto:|@/);
  }
  for (const line of block("studio-hold.md", "設計師查看限制", 1)) assert.ok(show({ ...current, restriction: "released" }).includes(line));
  assert.doesNotMatch(show(current), /privacy|mailto:/);
});
