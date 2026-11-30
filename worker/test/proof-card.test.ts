// The island proof card (design/DESIGN.md, 島民證明卡 and 記號), called
// directly: the same words in the same places on any face, the face a
// parameter (a face that is not the default one is drawn too), and how the
// default face draws the island in dots. The page of a card shows it at the
// top (test/pages.test.ts); the home page's first screen and each card's
// link preview are to show it too (#688).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseDay } from "iamreal-protocol/date.ts";
import { html } from "../src/pages/html.ts";
import { CARD_VIEW, type CardFace, ISLAND_FACE, islandDots, proofCard } from "../src/pages/proof-card.ts";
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
  test("its five words, in their order: 島民證明, the sentence, the account, the two checked facts with the day, the ordinal", () => {
    const card = proofCard(words).text;
    // proof-page.md section 1's card, its example values the ones given here.
    assert.equal(squash(textOf(card)), squash(block("proof-page.md", "1. ", 0).join("")));
    assert.ok(card.startsWith('<div class="proof-card face-island ink-dark">'), "the default face, dark words");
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

  test("with a heading, the whole sentence is the heading a screen reader reads, and the card's split sentence and account are not read again", () => {
    const card = proofCard(words, { heading: "h1" }).text;
    assert.ok(card.includes(`<h1 class="sr">${block("proof-page.md", "1. ", 1)[0]}</h1>`), "proof-page.md section 1's heading");
    assert.ok(card.includes('<p class="card-say" aria-hidden="true">') && card.includes('<p class="card-account size-1" aria-hidden="true">@alice</p>'));
    assert.ok(proofCard(words, { heading: "h2" }).text.includes('<h2 class="sr">'));
    assert.ok(!proofCard(words).text.includes('class="sr"'), "no heading unless asked");
  });

  test("the ordinal with a comma between groups of three digits", () => {
    assert.ok(proofCard({ ...words, ordinal: 1284 }).text.includes('<p class="card-ordinal">第 1,284 張</p>'));
  });

  test("the longer the account, the smaller its size: one line up to 14 characters with the @, longer ones on up to two", () => {
    const size = (n: number): string => /card-account (size-\d)/.exec(proofCard({ ...words, account: "a".repeat(n) }).text)![1]!;
    assert.deepEqual([1, 6, 7, 9, 10, 13, 14, 30].map(size), ["size-1", "size-1", "size-2", "size-2", "size-3", "size-3", "size-4", "size-4"]);
  });

  test("the account is escaped", () => {
    assert.ok(proofCard({ ...words, account: "<b>" }).text.includes(">@&lt;b&gt;</p>"));
  });

  test("the default face: the island of the mark in dots on one grid, inside the card, clear of the ordinal's corner and of the words' two thirds", () => {
    const dots = islandDots();
    assert.ok(dots.length > 150, `enough dots to read as the island: ${dots.length}`);
    const xs = new Set(dots.map((d) => d.x % CARD_VIEW.pitch));
    const ys = new Set(dots.map((d) => d.y % CARD_VIEW.pitch));
    assert.equal(xs.size, 1, "on one grid across");
    assert.equal(ys.size, 1, "on one grid down");
    for (const d of dots) {
      assert.ok(d.x > CARD_VIEW.width * 0.66 && d.x < CARD_VIEW.width, `x ${d.x}: in the right third`);
      assert.ok(d.y > 0 && d.y < CARD_VIEW.height * 0.86, `y ${d.y}: above the ordinal's corner`);
    }
    assert.equal(proofCard(words).text.split('class="dot"').length - 1, dots.length);
  });
});
