// The admin's style sheet (`GET /admin/admin.css`, #645): the site's tokens
// (design/tokens.json), so that the admin looks like the same house, and
// the system's typeface only, since a feedback may hold any character and
// the site's typeface is a subset. test/style-sheet.test.ts checks it
// against the tokens as it does the visitors' sheet: every value :root sets
// is the token's, every colour is one of them, the narrow layout starts
// below --breakpoint.
//
// What each colour stands for here, as design/DESIGN.md has it:
// raspberry red is what you have to do, so a feedback that is 新的 or
// 待處理, the button that saves, and the links; 不處理 and 處理完 are on the
// soft grey. The button that deletes is drawn in ink, apart from the others,
// never in red: red is not a warning. Teal is not used: it is the default card
// face's only. The parts of a page are set apart by lines, not boxes (線).
//
// The page has no script and no inline style (headers.ts, ADMIN_HEADERS):
// a radio that is chosen is drawn by `:has(:checked)`. This file holds no
// code of the Worker's runtime, so that the test reads it on its own.

/** The admin's style sheet. */
export const ADMIN_CSS = `:root {
  --bg: #FFFFFF;
  --ink: #1A1A1A;
  --text: #1A1A1A;
  --mute: #6B6B6B;
  --line: #E2E2E2;
  --soft: #F6F7F7;
  --you: #BF2150;
  --you-hover: #A51A44;
  --font-body: "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --size-h3: 26px;
  --size-h3-phone: 21px;
  --size-body: 18px;
  --size-body-phone: 16px;
  --size-small: 14px;
  --weight-heading: 700;
  --leading-h3: 1.5;
  --leading-body: 1.85;
  --leading-kicker: 1.6;
  --leading-small: 1.7;
  --gutter: 40px;
  --gutter-phone: 20px;
  --max-width: 1280px;
  --radius: 4px;
  --button-height: 56px;
  --min-target: 44px;
  --focus-ring: 3px;
}

*, *::before, *::after { box-sizing: border-box; }

html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }

body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-body);
  font-size: var(--size-body);
  line-height: var(--leading-body);
  overflow-wrap: anywhere;
}

a { color: var(--you); }
a:hover { color: var(--you-hover); }

a:focus-visible,
button:focus-visible,
input:focus-visible {
  outline: var(--focus-ring) solid var(--ink);
  outline-offset: 2px;
}

h1, h2 { color: var(--ink); font-weight: var(--weight-heading); }
h1 { font-size: var(--size-h3); line-height: var(--leading-h3); margin: 0 0 8px; }
h2 { font-size: var(--size-small); line-height: var(--leading-kicker); margin: 0 0 12px; color: var(--mute); }
p { margin: 0 0 8px; }

/* The bar on top, and the column under it. */
.bar { border-bottom: 1px solid var(--line); }
.bar-in, main { max-width: var(--max-width); margin: 0 auto; padding: 0 var(--gutter); }
.bar-in { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 16px; padding-top: 12px; padding-bottom: 12px; }
.bar-in > a { color: var(--ink); font-weight: var(--weight-heading); text-decoration: none; }
.bar-in > a:hover { color: var(--ink); text-decoration: underline; }
.host { color: var(--mute); font-family: var(--font-mono); font-size: var(--size-small); }
.bar-in > a.side { margin-left: auto; }
.bar-in > a.side, .bar-in > a.side ~ a { color: var(--text); font-weight: normal; }
main { padding-top: 32px; padding-bottom: 64px; }

/* A state, as a label: red for what is to be handled, grey for what is not. */
.state {
  display: inline-block;
  padding: 0 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--soft);
  color: var(--mute);
  font-size: var(--size-small);
  font-weight: var(--weight-heading);
  line-height: var(--leading-small);
  white-space: nowrap;
}
.state-new { background: var(--you); border-color: var(--you); color: var(--bg); }
.state-pending { background: var(--bg); border-color: var(--you); color: var(--you); }
.state-done { color: var(--ink); }
.marks { color: var(--mute); font-size: var(--size-small); }

/* The list: the filters, then a row for each feedback. */
.filters { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0; }
.filters > a, .filters > strong {
  display: inline-flex;
  align-items: center;
  min-height: var(--min-target);
  padding: 0 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  color: var(--text);
  text-decoration: none;
}
.filters > a:hover { border-color: var(--mute); color: var(--ink); }
.filters > strong { background: var(--ink); border-color: var(--ink); color: var(--bg); }
.count { color: var(--mute); font-size: var(--size-small); }

ol.rows {
  list-style: none;
  margin: 16px 0;
  padding: 0;
  border-top: 1px solid var(--line);
  display: grid;
  grid-template-columns: fit-content(22em) minmax(0, 1fr) max-content max-content;
}
ol.rows > li { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; border-bottom: 1px solid var(--line); }
.row {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  column-gap: 20px;
  align-items: baseline;
  padding: 14px 8px;
  color: var(--text);
  text-decoration: none;
}
.row:hover { background: var(--soft); color: var(--ink); }
.row > .sep { display: none; }
.row > .when { grid-column: 3; grid-row: 1; color: var(--mute); font-size: var(--size-small); white-space: nowrap; }
.row > .marks { grid-column: 1; grid-row: 1; }
.row > .until { grid-column: 4; grid-row: 1; color: var(--mute); font-size: var(--size-small); white-space: nowrap; text-align: right; }
.row > .opening { grid-column: 2; grid-row: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; overflow-wrap: normal; }
.row > .gone { color: var(--mute); }
.next { display: inline-flex; align-items: center; min-height: var(--min-target); }

/* One feedback: what it holds on the left, what to do with it on the right. */
.back { display: inline-flex; align-items: center; min-height: var(--min-target); margin-bottom: 8px; }
.head { margin-bottom: 24px; }
.head .marks { color: var(--text); }
.due { color: var(--mute); font-size: var(--size-small); }
.one { display: grid; grid-template-columns: minmax(0, 1fr) 20rem; gap: 24px; align-items: start; }
.one > div { display: grid; gap: 32px; min-width: 0; }
.one > aside { display: grid; gap: 56px; }
.panel { border-top: 1px solid var(--line); padding-top: 16px; min-width: 0; }
.panel > :last-child { margin-bottom: 0; }
.none { color: var(--mute); }

pre.message { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: inherit; font-size: inherit; line-height: var(--leading-body); color: var(--ink); }

table.device { border-collapse: collapse; width: 100%; }
table.device th, table.device td { padding: 6px 0; border-top: 1px solid var(--line); text-align: left; vertical-align: top; }
table.device tr:first-child > * { border-top: none; }
table.device th { width: 9em; padding-right: 16px; color: var(--mute); font-weight: normal; font-size: var(--size-small); }

.screenshots { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 12px; margin: 0; }
.screenshots img { display: block; width: 100%; height: auto; border: 1px solid var(--line); border-radius: var(--radius); }

/* The page of faces: each face its picture, in the card's proportions and corners, and what was said of it. */
ul.faces { list-style: none; margin: 0 0 16px; padding: 0; display: grid; gap: 20px; }
.face { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 16px; align-items: start; }
.face img { display: block; width: 100%; height: auto; aspect-ratio: 85.6 / 54; border-radius: 4.2% / 6.66%; border: 1px solid var(--line); }
.face.unlisted img { opacity: 0.45; }
.face form { margin-top: 8px; }
input[type="file"] { width: 100%; min-height: var(--min-target); font: inherit; }

/* The forms. */
fieldset { border: none; margin: 0 0 16px; padding: 0; min-width: 0; }
legend { padding: 0; margin-bottom: 8px; color: var(--mute); font-size: var(--size-small); }
.choices { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.choices > label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: var(--min-target);
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  cursor: pointer;
}
.choices > label:has(:checked) { border-color: var(--ink); background: var(--soft); color: var(--ink); font-weight: var(--weight-heading); }
input[type="radio"], input[type="checkbox"] { width: 20px; height: 20px; margin: 0; flex: none; accent-color: var(--ink); }
.field { display: block; margin-bottom: 16px; }
.field > span { display: block; margin-bottom: 6px; color: var(--mute); font-size: var(--size-small); }
input[type="text"] {
  width: 100%;
  min-height: var(--min-target);
  padding: 0 12px;
  border: 1px solid var(--mute);
  border-radius: var(--radius);
  background: var(--bg);
  color: var(--ink);
  font: inherit;
}
.check { display: flex; align-items: center; gap: 10px; min-height: var(--min-target); margin-bottom: 16px; cursor: pointer; }
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--button-height);
  min-width: 7em;
  padding: 0 20px;
  border: 1px solid var(--you);
  border-radius: var(--radius);
  background: var(--you);
  color: var(--bg);
  font: inherit;
  font-weight: var(--weight-heading);
  cursor: pointer;
}
button:hover { background: var(--you-hover); border-color: var(--you-hover); }
.delete button { background: var(--bg); border-color: var(--ink); color: var(--ink); }
.delete button:hover { background: var(--soft); border-color: var(--ink); }

@media (width < 760px) {
  .bar-in, main { padding-left: var(--gutter-phone); padding-right: var(--gutter-phone); }
  main { padding-top: 20px; }
  h1 { font-size: var(--size-h3-phone); }
  ol.rows { display: block; }
  ol.rows > li { display: block; }
  .row {
    grid-template-columns: minmax(0, 1fr) max-content;
    grid-template-areas: "marks until" "opening opening" "when when";
    row-gap: 4px;
    padding: 12px 4px;
  }
  .row > .marks { grid-area: marks; }
  .row > .until { grid-area: until; }
  .row > .opening { grid-area: opening; }
  .row > .when { grid-area: when; }
  .row > .opening { white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow-wrap: anywhere; }
  .one { grid-template-columns: minmax(0, 1fr); }
  body { font-size: var(--size-body-phone); }
  .one { gap: 32px; }
  .screenshots { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .face { grid-template-columns: minmax(0, 1fr); }
  button { width: 100%; }
}
`;
