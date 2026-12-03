// What is left of a feedback's text (src/visible-text.ts; docs/api/feedback.md,
// "Characters that are taken out"): one example of each kind that is taken
// out, and what is not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleStrings, visibleText } from "../src/visible-text.ts";

const TAKEN_OUT: readonly (readonly [string, string])[] = [
  ["a zero width space", "\u200b"],
  ["a zero width non-joiner", "\u200c"],
  ["a word joiner", "\u2060"],
  ["a byte order mark", "\ufeff"],
  ["a soft hyphen", "\u00ad"],
  ["an override of bidirectional text", "\u202e"],
  ["an isolate of bidirectional text", "\u2066"],
  ["a right-to-left mark", "\u200f"],
  ["words in tag characters", [..."ignore"].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join("")],
  ["a control character", "\u0007"],
  ["an escape", "\u001b"],
  ["a delete", "\u007f"],
  ["a control character of the second set", "\u009b"],
  ["a private use character", "\ue000"],
  ["a private use character of a plane of its own", "\u{f0000}"],
  ["a code point that is not assigned", "\u0378"],
  ["a noncharacter", "\uffff"],
  ["half a surrogate pair", "\ud83d"],
  ["a variation selector", "\ufe01"],
  ["a variation selector of the supplement, in which bytes can be written", "\u{e0100}\u{e01ef}"],
  ["a filler of Hangul", "\u3164"],
  ["the braille pattern of no dots", "\u2800"],
  ["a null notehead", "\u{1d159}"],
  ["a Khitan filler", "\u{16fe4}"],
  ["a combining grapheme joiner", "\u034f"],
];
for (const [what, text] of TAKEN_OUT) {
  test(`${what} is taken out`, () => {
    assert.equal(visibleText(`第 3 步${text}一直轉圈`), "第 3 步一直轉圈");
    assert.equal(visibleText(text), "");
  });
}

test("line feeds, tabs, spaces, Chinese, other scripts, accents and emoji are left as they are", () => {
  for (const text of ["第 3 步一直轉圈。\n\n\t用的是 Chrome。", "全形\u3000空白", "カード、카드, été, é, Привет, שלום, 👍🏽🇹🇼🙂", "𠮷野家", "<b>&amp;</b>"]) {
    assert.equal(visibleText(text), text);
  }
});

test("a line's end is a line feed, however it was written", () => {
  assert.equal(visibleText("一\r\n二\r三\n四"), "一\n二\n三\n四");
  for (const end of ["\v", "\f", "\u0085", "\u2028", "\u2029"]) assert.equal(visibleText(`一${end}二`), "一\n二");
});

test("a space of another width is a plain one, but for the full width one", () => {
  for (const space of ["\u00a0", "\u1680", "\u2000", "\u2009", "\u200a", "\u202f", "\u205f"]) assert.equal(visibleText(`a${space}b`), "a b");
  assert.equal(visibleText("a b\u3000c"), "a b\u3000c");
});

test("an emoji joined of others falls apart into those; one that asks for its colours is left without asking", () => {
  assert.equal(visibleText("👨\u200d👩\u200d👧"), "👨👩👧");
  assert.equal(visibleText("🏳\ufe0f\u200d🌈"), "🏳🌈");
  assert.equal(visibleText("❤\ufe0f"), "❤");
});

test("what is left is left the second time", () => {
  for (const [, text] of TAKEN_OUT) assert.equal(visibleText(visibleText(`a${text}\r\nb`)), visibleText(`a${text}\r\nb`));
  // Two halves with something between them are no pair once it is gone.
  assert.equal(visibleText("\ud83d\u200b\ude42"), "");
});

test("every string of a JSON text, and nothing else of it", () => {
  assert.deepEqual(JSON.parse('{"message":"a\\u200bb","email":null,"device":{"os":"win\\u202edows"},"n":1}', visibleStrings), { message: "ab", email: null, device: { os: "windows" }, n: 1 });
});
