import assert from "node:assert/strict";
import { test } from "node:test";
import { block } from "../../worker/test/copy.ts";
import type { CurrentListing } from "../../worker/src/studio-listing.ts";
import { listingResult } from "../src/work-pages.ts";

const at = "2026-12-05T00:00:00Z";
const first = { code: "bear", at, series: null, picture: "faces/bear.png" };
const site = "example.org";
const show = (current: CurrentListing) => listingResult({ result: "written", version: 2, first, current }, { site }).text;
const text = (page: string) => page.replace(/<[^>]+>/g, "");

test("a ban shows the designer the reason written for them and the configured privacy link", () => {
  const [title, , contact] = block("studio-hold.md", "設計師查看禁止使用");
  const reason = "作品名稱含有 <條款> 不允許的字。";
  const page = show({ state: "banned", at, reason });
  assert.ok(page.includes(`<h2>${title}</h2>`));
  assert.ok(page.includes("作品名稱含有 &lt;條款&gt; 不允許的字。"), "the reason, escaped and whole");
  assert.ok(text(page).includes(contact!));
  assert.ok(page.includes(`href="https://${site}/privacy">隱私權說明</a>`));
  assert.doesNotMatch(page, /mailto:/);
});

test("a takedown from before bans shows no ban and no privacy link", () => {
  const page = show({ state: "unlisted", at, by: "maintainer", reason: "review" });
  assert.ok(!page.includes(block("studio-hold.md", "設計師查看禁止使用")[0]!));
  assert.doesNotMatch(page, /privacy|mailto:/);
});
