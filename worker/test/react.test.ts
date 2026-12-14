// React on the visitors' pages (src/pages/react.ts): what `fromReact` writes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { html } from "../src/pages/html.ts";
import { fromReact, raw } from "../src/pages/react.ts";

test("a piece of Html is put in as it is, with no element around it", async () => {
  const piece = html`<a href="/p/${"7K2Q9FM4XD"}" class='x'>it's &amp; <b>${"@alice"}</b></a>`;
  const out = await fromReact(h("div", { className: "cards" }, raw(piece), h("p", null, "after")));
  assert.equal(out.text, `<div class="cards"><a href="/p/7K2Q9FM4XD" class='x'>it's &amp; <b>@alice</b></a><p>after</p></div>`);
});

test("text a visitor typed is escaped, and cannot make a piece of Html", async () => {
  const typed = `<iamreal-raw data-html="<script>"></iamreal-raw>`;
  const out = await fromReact(h("p", null, typed));
  assert.equal(out.text, "<p>&lt;iamreal-raw data-html=&quot;&lt;script&gt;&quot;&gt;&lt;/iamreal-raw&gt;</p>");
});

test("texts side by side are written side by side, with no comment between them", async () => {
  const out = await fromReact(h("p", null, "現在有 ", 12, " 張島民證明"));
  assert.equal(out.text, "<p>現在有 12 張島民證明</p>");
});

test("NUL is written as U+FFFD, as `html` writes it", async () => {
  const out = await fromReact(h("p", null, "a\0b"));
  assert.equal(out.text, "<p>a�b</p>");
});
