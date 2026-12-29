// The island proof card (design/DESIGN.md, 島民證明卡), called directly: the
// same four things in the same places on any face, the face a parameter (a
// face that is not the default one is drawn too), the account on one line
// however long, the face alone for a small card, and how the default face
// draws the island in dots. The page of a card shows it at the top
// (test/pages.test.ts); each card's link preview draws the same card
// (test/card-image.test.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseDay } from "iamreal-protocol/date.ts";
import { html } from "../src/pages/html.ts";
import { GLYPHS } from "../src/pages/card-glyphs.ts";
import { ACCOUNT_LINE, ACCOUNT_SIZES, CARD_VIEW, type CardFace, ISLAND_FACE, accountSize, accountWidth, cardFace, islandDots, proofCard } from "../src/pages/proof-card.ts";
import { block, squash } from "./copy.ts";

const checkedOn = parseDay("2026-11-06")!;
const words = { account: "alice", checkedOn, ordinal: 128 };

/** A face for the tests only: plain white words on a flat dark field. */
const TEST_FACE: CardFace = { name: "test-night", ink: "light", art: html`<rect class="test-night" width="${CARD_VIEW.width}" height="${CARD_VIEW.height}"></rect>` };

/** The words of a card, tags removed, in order. */
const textOf = (card: string): string =>
  card
    .replace(/<svg[\s\S]*?<\/svg>/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("the island proof card", () => {
  test("its four things, in their order: the name, the ordinal and the day it was signed, the sentence, the account", () => {
    const card = proofCard(words).text;
    // proof-page.md section 1's card, its example values the ones given here.
    assert.equal(squash(textOf(card)), squash(block("proof-page.md", "1. ", 0).join("")));
    assert.ok(card.startsWith('<div class="proof-card face-island ink-dark">'), "the default face, dark words");
    assert.ok(!card.includes("本國國民") && !card.includes("只對應"), "the two checked facts are not on the card");
    assert.equal(card.split("2026-11-06").length - 1, 1, "the day once");
    assert.ok(card.includes("<time>2026-11-06</time> 簽署"), "the day, then 簽署");
  });

  test("the mark is before the name", () => {
    const card = proofCard(words).text;
    assert.match(card, /<p class="card-name"><svg class="logo"[\s\S]*?<\/svg>島民證明<\/p>/);
  });

  test("the face is a parameter: a face that is not the default one is drawn with the same words in the same places", () => {
    const island = proofCard(words).text;
    const night = proofCard(words, { face: TEST_FACE }).text;
    assert.ok(night.startsWith('<div class="proof-card face-test-night ink-light">'), "the face's name and its light words");
    assert.ok(night.includes('<rect class="test-night"'), "the face's own art");
    assert.ok(!night.includes('class="dot"'), "none of the default face's dots");
    assert.equal(textOf(night), textOf(island));
    // Only the face differs: everything after it is the same.
    const after = (card: string): string => card.slice(card.indexOf("</svg>"));
    assert.equal(after(night), after(island));
  });

  test("the face alone, for a small card: no words, no mark, nothing for a screen reader", () => {
    const small = cardFace().text;
    assert.ok(small.startsWith('<div class="proof-card face-island ink-dark face-only" aria-hidden="true">'));
    assert.equal(textOf(small), "");
    assert.ok(!small.includes('class="logo"'), "no mark");
    assert.equal(small.split('class="dot"').length - 1, islandDots().length, "the same face");
    assert.ok(cardFace(TEST_FACE).text.includes('<rect class="test-night"'), "any face");
  });

  test("with a heading, the whole sentence is the heading a screen reader reads, and the card's split sentence and account are not read again", () => {
    const card = proofCard(words, { heading: "h1" }).text;
    assert.ok(card.includes(`<h1 class="sr">${block("proof-page.md", "1. ", 1)[0]}</h1>`), "proof-page.md section 1's heading");
    assert.ok(card.includes('<p class="card-say" aria-hidden="true">') && card.includes('<p class="card-account account-size-1" aria-hidden="true">@alice</p>'));
    assert.ok(proofCard(words, { heading: "h2" }).text.includes('<h2 class="sr">'));
    assert.ok(!proofCard(words).text.includes('class="sr"'), "no heading unless asked");
  });

  test("the ordinal with a comma between groups of three digits", () => {
    assert.ok(proofCard({ ...words, ordinal: 1284 }).text.includes('<p class="card-ordinal">第 1,284 張</p>'));
  });

  test("the longer the account, the smaller its size, in four sizes", () => {
    const size = (n: number): string => /card-account (account-size-\d)/.exec(proofCard({ ...words, account: "a".repeat(n) }).text)![1]!;
    // With the @: up to 10 characters, up to 16, up to 24, longer.
    assert.deepEqual([1, 9, 10, 15, 16, 23, 24, 30].map(size), ["account-size-1", "account-size-1", "account-size-2", "account-size-2", "account-size-3", "account-size-3", "account-size-4", "account-size-4"]);
  });

  test("the longest account, 30 characters, is one line inside the card at its size: the widest letters too", () => {
    const display = GLYPHS.display;
    // The width by the typeface's own advances, not by accountWidth.
    const width = (text: string): number => [...text].reduce((w, ch) => w + display.glyphs[ch]!.advance / display.unitsPerEm, 0);
    const longest = ["very.long_threads.handle_30chr", "carol.tw_with_thirty_letters__", "m".repeat(30), "w".repeat(30), "0".repeat(30), "_".repeat(30)];
    for (const account of longest) {
      const size = ACCOUNT_SIZES[accountSize(account)];
      assert.ok(width(`@${account}`) * size <= ACCOUNT_LINE, `@${account} at ${size}% of the card's width: ${(width(`@${account}`) * size).toFixed(1)}% of it, in a line of ${ACCOUNT_LINE}%`);
      assert.ok(accountWidth(account) >= width(`@${account}`), "accountWidth is no less than the advances");
    }
    assert.equal(accountSize("very.long_threads.handle_30chr"), "account-size-4", "an account of 30 ordinary characters is in the fourth size");
    // Every character an account can have, 30 times: none is too wide for the smallest size.
    for (const ch of "abcdefghijklmnopqrstuvwxyz0123456789._") {
      const account = ch.repeat(30);
      assert.ok(width(`@${account}`) * ACCOUNT_SIZES[accountSize(account)] <= ACCOUNT_LINE, `30 of ${ch}`);
    }
    assert.ok(ACCOUNT_LINE <= 100 - 2 * 5.6, "the line leaves the card's margin on both sides");
  });

  test("the account is escaped", () => {
    assert.ok(proofCard({ ...words, account: "<b>" }).text.includes(">@&lt;b&gt;</p>"));
  });

  test("the default face: the island of the mark in dots on one grid, inside the card, under the ordinal and the day, above the account's line", () => {
    const dots = islandDots();
    assert.ok(dots.length > 80, `enough dots to read as the island: ${dots.length}`);
    const xs = new Set(dots.map((d) => d.x % CARD_VIEW.pitch));
    const ys = new Set(dots.map((d) => d.y % CARD_VIEW.pitch));
    assert.equal(xs.size, 1, "on one grid across");
    assert.equal(ys.size, 1, "on one grid down");
    for (const d of dots) {
      assert.ok(d.x > CARD_VIEW.width * 0.6 && d.x < CARD_VIEW.width, `x ${d.x}: in the right of the card`);
      // The ordinal and the day end 14% of the card's width down; an account long enough to reach under the island (the third size and smaller) begins 11.6% of it up from the bottom.
      assert.ok(d.y - CARD_VIEW.dot > CARD_VIEW.width * 0.14 && d.y + CARD_VIEW.dot < CARD_VIEW.height - CARD_VIEW.width * 0.116, `y ${d.y}: between the top right words and a long account's line`);
    }
    assert.equal(proofCard(words).text.split('class="dot"').length - 1, dots.length);
  });
});
