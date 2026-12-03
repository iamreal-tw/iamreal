// What is left of a feedback's text (src/visible-text.ts; docs/api/feedback.md,
// "Characters that are taken out"): one example of each kind that is taken
// out, and what is not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleStrings, visibleText } from "../src/visible-text.ts";

const TAKEN_OUT: readonly (readonly [string, string])[] = [
  ["a zero width space", "​"],
  ["a zero width non-joiner", "‌"],
  ["a word joiner", "⁠"],
  ["a byte order mark", "﻿"],
  ["a soft hyphen", "­"],
  ["an override of bidirectional text", "‮"],
  ["an isolate of bidirectional text", "⁦"],
  ["a right-to-left mark", "‏"],
  ["words in tag characters", [..."ignore"].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join("")],
  ["a control character", "\u0007"],
  ["an escape", "\u001b"],
  ["a delete", "\u007f"],
  ["a control character of the second set", "\u0085"],
  ["a private use character", ""],
  ["a private use character of a plane of its own", "\u{f0000}"],
  ["a code point that is not assigned", "͸"],
  ["a noncharacter", "￿"],
  ["half a surrogate pair", "\ud83d"],
  ["a variation selector", "︁"],
  ["a variation selector of the supplement, in which bytes can be written", "\u{e0100}\u{e01ef}"],
  ["a filler of Hangul", "ㅤ"],
  ["a combining grapheme joiner", "͏"],
];
for (const [what, text] of TAKEN_OUT) {
  test(`${what} is taken out`, () => {
    assert.equal(visibleText(`第 3 步${text}一直轉圈`), "第 3 步一直轉圈");
    assert.equal(visibleText(text), "");
  });
}

test("line feeds, tabs, spaces, Chinese, other scripts, accents and emoji are left as they are", () => {
  for (const text of ["第 3 步一直轉圈。\n\n\t用的是 Chrome。", "全形　空白", "カード、카드, été, é, Привет, שלום, 👍🏽🇹🇼🙂", "𠮷野家", "<b>&amp;</b>"]) {
    assert.equal(visibleText(text), text);
  }
});

test("a line's end is a line feed, however it was written", () => {
  assert.equal(visibleText("一\r\n二\r三\n四"), "一\n二\n三\n四");
});

test("an emoji joined of others falls apart into those; one that asks for its colours is left without asking", () => {
  assert.equal(visibleText("👨‍👩‍👧"), "👨👩👧");
  assert.equal(visibleText("🏳️‍🌈"), "🏳🌈");
  assert.equal(visibleText("❤️"), "❤");
});

test("what is left is left the second time", () => {
  for (const [, text] of TAKEN_OUT) assert.equal(visibleText(visibleText(`a${text}\r\nb`)), visibleText(`a${text}\r\nb`));
  // Two halves with something between them are no pair once it is gone.
  assert.equal(visibleText("\ud83d​\ude42"), "");
});

test("every string of a JSON text, and nothing else of it", () => {
  assert.deepEqual(JSON.parse('{"message":"a\\u200bb","email":null,"device":{"os":"win\\u202edows"},"n":1}', visibleStrings), { message: "ab", email: null, device: { os: "windows" }, n: 1 });
});
