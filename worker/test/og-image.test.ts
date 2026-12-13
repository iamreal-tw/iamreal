import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { previewPage } from "../scripts/og-image.ts";
import { OG_IMAGE_SOURCE } from "../scripts/site-files.ts";
import { readPng } from "../src/png-read.ts";
import { block, squash, visibleText } from "./copy.ts";

test("the shared preview shows only the words of proof-page.md, with the domain beside the name", () => {
  const [name, first, second, domain] = block("proof-page.md", "7. ", 3);
  assert.equal(squash(visibleText(previewPage())), squash([name, domain, first, second].join("")));
});

test("the site preview keeps its text apart from both cards in a centred square, even at 400 pixels wide", async () => {
  const { rgb } = await readPng(readFileSync(OG_IMAGE_SOURCE), 1200, 630);
  // At 400 × 210 the square starts at x=95. Leave five pixels inside
  // each cut clear of both the cards and the words.
  const hasInk = (left: number, right: number): boolean => {
    for (let y = 0; y < 630; y++) {
      const start = y * 1200;
      if (rgb.subarray((start + left * 3) * 3, (start + right * 3) * 3).some(v => v < 128)) return true;
    }
    return false;
  };
  assert.ok(hasInk(0, 95), "left card");
  assert.ok(!hasInk(95, 100), "left margin");
  assert.ok(hasInk(100, 300), "headline");
  assert.ok(!hasInk(300, 305), "right margin");
  assert.ok(hasInk(305, 400), "right card");
});
