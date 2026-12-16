// The admin's style sheet (`GET /admin/admin.css`, #645, #931): a tool's, so
// that a screen holds many rows. The colours are the site's
// (design/tokens.json), the sizes and the spacing are its own, `--tool-…`:
// the site's are for reading a page through. The system's typeface only,
// since a feedback may hold any character and the site's typeface is a
// subset. test/style-sheet.test.ts checks it: a value of :root is the token's
// of its name or a `--tool-` one, every colour is a token, the narrow layout
// starts below --breakpoint.
//
// This file holds no code of the Worker's runtime and nothing of the admin
// but its class names: the test reads it on its own, and the review pages of
// the designers' studio, which are in the same frame, can take it as it is
// (#931, "外框和樣式").
//
// What each colour stands for here, as design/DESIGN.md has it:
// raspberry red is what you have to do, so a feedback that is 新的 or
// 待處理, card proofs that are stopped, the button that saves, and the links;
// 不處理 and 處理完 are on the soft grey. The button that deletes is drawn as
// a second button, white in a grey frame: it is not what you have to do; so
// is a link to a page with a form. What was wrong with a form is in ink: red
// is for no warning and no error. Teal is not
// used: it is the default card face's only. The parts of a page are set apart
// by lines, not boxes (線).
//
// The shared controls work without script or inline style:
// a radio that is chosen is drawn by `:has(:checked)`.
//
// The shared components (design/ui) draw themselves with the Tailwind
// utilities that follow this sheet in /admin/admin.css (utilities.ts): the
// sizing rules for buttons, text boxes and selects leave out their controls
// (`[data-slot]`), and the sidebar's items and counts are theirs.

/** The style sheet of the admin. */
import { CARD_RADIUS_CSS, CARD_RATIO_CSS } from "../face-geometry.ts";

export const ADMIN_CSS = `:root {
  --bg: #FFFFFF;
  --ink: #1A1A1A;
  --text: #1A1A1A;
  --mute: #6B6B6B;
  --line: #E2E2E2;
  --frame: #B9BFC4;
  --soft: #F6F7F7;
  --you: #BF2150;
  --you-hover: #A51A44;
  --font-body: "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --weight-heading: 700;
  --radius: 4px;
  --min-target: 44px;
  --button-height: 56px;
  --focus-ring: 3px;
  --tool-size: 14px;
  --tool-size-small: 12px;
  --tool-size-title: 20px;
  --tool-size-number: 22px;
  --tool-size-input-phone: 16px;
  --tool-leading: 1.5;
  --tool-side: 252px;
  --tool-gutter: 24px;
  --tool-gutter-phone: 12px;
  --tool-control: 34px;
}

*, *::before, *::after { box-sizing: border-box; }

html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }

body {
  display: grid;
  grid-template-columns: var(--tool-side) minmax(0, 1fr);
  min-height: 100vh;
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-body);
  font-size: var(--tool-size);
  line-height: var(--tool-leading);
  overflow-wrap: anywhere;
}

a { color: var(--you); }
a:hover { color: var(--you-hover); }

a:focus-visible,
button:focus-visible,
input:focus-visible,
summary:focus-visible {
  outline: var(--focus-ring) solid var(--ink);
  outline-offset: 2px;
}

h1, h2 { color: var(--ink); font-weight: var(--weight-heading); }
h1 { font-size: var(--tool-size-title); margin: 0 0 8px; }
h2 { font-size: var(--tool-size); margin: 0 0 8px; }
p { margin: 0 0 6px; }

/* The sidebar, and the page beside it. */
.side { display: flex; flex-direction: column; position: sticky; top: 0; height: 100dvh; overflow: auto; border-right: 1px solid var(--line); background: var(--soft); }
.place { display: flex; align-items: center; justify-content: space-between; padding: 24px 20px 16px; font-weight: var(--weight-heading); font-size: 17px; }
.environment { padding: 2px 6px; border: 1px solid var(--mute); border-radius: var(--radius); font-size: var(--tool-size-small); vertical-align: middle; }
.side .host { margin-top: 6px; }
.side .menu, .side .close-menu, .side .quick { display: none; }
.side ul { list-style: none; margin: 0; padding: 0; }
#sections { display: flex; flex-direction: column; position: static; flex: 1; min-height: 0; width: 100%; margin: 0; padding: 0; border: 0; background: var(--soft); color: inherit; }
.side .links { flex: 1; overflow: auto; padding-block: 4px 16px; scroll-padding-block: 6px; }
.side .item-name { display: flex; align-items: center; gap: 8px; margin-right: auto; }
.side .item-name svg { flex: none; }
.side footer { padding: 14px 20px; border-top: 1px solid var(--line); overflow-wrap: anywhere; max-height: 25dvh; overflow: auto; }
.host { display: block; color: var(--mute); font-family: var(--font-mono); font-size: var(--tool-size-small); font-weight: normal; }
.side .links > time { display: block; margin: 4px 20px; word-break: keep-all; }
.side .links > time, .side .hint { color: var(--mute); font-size: var(--tool-size-small); }
.side .hint { margin-left: auto; }
.side [aria-current] .hint { color: inherit; }
/* Read out, not drawn. */
.unseen { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
main { width: 100%; min-width: 0; padding: 16px var(--tool-gutter) 48px; }

/* Put the switches above the four queues, with the two other links below. */
.tiles { list-style: none; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 0 0 24px; padding: 0; }
.tiles > li { display: grid; min-width: 0; }
.tiles > li:first-child { grid-column: 1 / -1; }
.tiles > li:first-child > a { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; }
.tiles > li:first-child .why { overflow-wrap: anywhere; }
.tiles > li:nth-last-child(-n + 2) { grid-column: span 2; }
.tiles > li > * { display: block; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius); color: var(--text); text-decoration: none; }
.tiles > li > a:hover { border-color: var(--mute); color: var(--ink); }
.tiles a { position: relative; }
.tiles a::after {
  content: "";
  position: absolute;
  top: 16px;
  right: 12px;
  width: 6px;
  height: 6px;
  border: solid currentColor;
  border-width: 1px 1px 0 0;
  transform: rotate(45deg);
}
.tiles a .what, .tiles > li:first-child > a { padding-right: 20px; }
.tiles .what { display: block; color: var(--mute); font-size: var(--tool-size-small); }
.tiles strong { display: block; color: var(--ink); font-size: var(--tool-size-number); line-height: 1.4; }
.tiles .why { display: block; font-size: var(--tool-size-small); }
.tiles > li > a.stopped { border-color: var(--you); background: var(--you); color: var(--bg); }
.tiles > li > a.stopped:hover { background: var(--you-hover); }
.tiles > li > a.stopped > * { color: var(--bg); }

/* A state, as a label: red for what is to be handled, grey for what is not. */
.state {
  display: inline-block;
  padding: 0 6px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--soft);
  color: var(--mute);
  font-size: var(--tool-size-small);
  font-weight: var(--weight-heading);
  white-space: nowrap;
}
.state-new { background: var(--you); border-color: var(--you); color: var(--bg); }
.state-pending { background: var(--bg); border-color: var(--you); color: var(--you); }
.state-done { color: var(--ink); }
.marks { color: var(--mute); font-size: var(--tool-size-small); }

/* The list: the filters, then a row for each feedback. */
.filters { display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0; }
.filters > a, .filters > strong {
  display: inline-flex;
  align-items: center;
  min-height: var(--tool-control);
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  color: var(--text);
  text-decoration: none;
}
.filters > a:hover { border-color: var(--mute); color: var(--ink); }
.filters > strong { background: var(--ink); border-color: var(--ink); color: var(--bg); }
.count { color: var(--mute); font-size: var(--tool-size-small); }

/* What was just marked. */
.said { margin: 8px 0; padding: 6px 12px; border-radius: var(--radius); background: var(--soft); color: var(--ink); font-weight: var(--weight-heading); }
/* The button for what is ticked stays in sight while the rows scroll under it. */
#ticked { position: sticky; top: 0; z-index: 1; padding: 6px 0; background: var(--bg); }

/* A row: the box, the state, the opening of the text with the facts under it, and the buttons that mark it. */
ol.rows { list-style: none; margin: 8px 0; padding: 0; border-top: 1px solid var(--line); }
ol.rows > li { display: flex; align-items: center; gap: 4px; border-bottom: 1px solid var(--line); }
ol.rows > li:hover { background: var(--soft); }
.tick { display: flex; flex: none; align-items: center; justify-content: center; width: var(--tool-control); min-height: var(--tool-control); cursor: pointer; }
.row {
  display: grid;
  flex: 1;
  grid-template-columns: 5em minmax(0, 1fr);
  column-gap: 8px;
  align-items: baseline;
  min-width: 0;
  padding: 6px 4px;
  color: var(--text);
  text-decoration: none;
}
.row:hover { color: var(--ink); }
.row > .state { justify-self: start; }
.row > .opening { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; overflow-wrap: normal; color: var(--ink); }
.row > .facts { grid-column: 2; color: var(--mute); font-size: var(--tool-size-small); }
.row > .gone { color: var(--mute); }
.mark { display: flex; flex: none; gap: 4px; }
.mark button { min-width: 0; padding: 0 10px; background: var(--bg); border-color: var(--mute); color: var(--ink); font-weight: normal; }
.mark button:hover { background: var(--line); border-color: var(--ink); }
.mark button:disabled { background: none; border-color: var(--line); color: var(--mute); cursor: default; }
.next { display: inline-flex; align-items: center; min-height: var(--tool-control); }

/* Feedback detail links and text. */
.back, .step { display: inline-flex; align-items: center; min-height: var(--tool-control); }
.steps { display: flex; flex-wrap: wrap; gap: 0 16px; }
/* The feedback's name, all of it selected by one click, with no script. */
.name { padding: 2px 6px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--soft); color: var(--ink); cursor: text; -webkit-user-select: all; user-select: all; }
.head { margin-bottom: 16px; }
.head .marks { color: var(--text); }
.due { color: var(--mute); font-size: var(--tool-size-small); }
.panel { border-top: 1px solid var(--line); padding-top: 10px; min-width: 0; }
.panel > :last-child { margin-bottom: 0; }
.none { color: var(--mute); }

pre.message { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: inherit; font-size: inherit; line-height: 1.7; color: var(--ink); }

table.device { border-collapse: collapse; width: 100%; }
table.device th, table.device td { padding: 4px 0; border-top: 1px solid var(--line); text-align: left; vertical-align: top; }
table.device tr:first-child > * { border-top: none; }
table.device th { width: 9em; padding-right: 12px; color: var(--mute); font-weight: normal; }

.screenshots { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 12px; margin: 0; }
.screenshots img { display: block; width: 100%; height: auto; border: 1px solid var(--line); border-radius: var(--radius); }

/* The pages of faces: each face its picture, in the card's proportions and corners, and what was said of it. */
ul.faces { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 14px; }
.face { display: grid; grid-template-columns: 160px minmax(0, 1fr); gap: 14px; align-items: start; }
.face img { display: block; width: 100%; height: auto; aspect-ratio: ${CARD_RATIO_CSS}; border-radius: ${CARD_RADIUS_CSS}; border: 1px solid var(--line); }
.face.unlisted img { opacity: 0.45; }
.face form { margin-top: 6px; }
.face.asked { margin-bottom: 24px; }
/* The patrol page (patrol-page.ts): the cases beside the one chosen, one under the other where the two do not fit side by side, and only one of them on a phone. */
#patrol { display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-start; }
#patrol-list { flex: 1 1 18rem; min-width: 0; }
#patrol-case { flex: 999 1 28rem; min-width: 0; scroll-margin-top: 12px; }
/* The pane is where a link to a case lands, and takes the focus there: a region, not a control, so no ring. */
#patrol-case:focus { outline: none; }
#patrol-list .row[aria-current] { background: var(--soft); box-shadow: inset 3px 0 var(--you); }
.patrol-picture img { display: block; width: 100%; max-width: 360px; height: auto; aspect-ratio: ${CARD_RATIO_CSS}; border-radius: ${CARD_RADIUS_CSS}; border: 1px solid var(--line); }
.decide { display: flex; flex-wrap: wrap; gap: 8px; }
/* A page read from the top down, one part under the other, no wider than a line is read. */
.sections { display: grid; gap: 24px; max-width: 40rem; }
/* The categories and the row: each face a row with its buttons. What a button moved is where the page opens again, with what is around it in sight. */
.arrange { display: grid; gap: 32px; max-width: 56rem; }
.arrange > section { display: grid; gap: 12px; align-content: start; }
.category { display: grid; gap: 8px; padding-bottom: 16px; border-bottom: 1px solid var(--line); scroll-margin-top: 8px; }
.title { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
h3 { margin: 0; color: var(--ink); font-size: var(--tool-size); font-weight: var(--weight-heading); }
.title > .count { flex: 1; }
ol.arranged { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line); }
ol.arranged > li { display: flex; align-items: center; gap: 8px; padding: 4px 0; border-bottom: 1px solid var(--line); scroll-margin-top: 40vh; }
ol.arranged > li:target { background: var(--soft); }
ol.arranged img, .pick img, .now img { display: block; flex: none; width: 72px; height: auto; aspect-ratio: ${CARD_RATIO_CSS}; border: 1px solid var(--line); border-radius: ${CARD_RADIUS_CSS}; }
.arranged .what { flex: 1; min-width: 0; color: var(--ink); }
.arranged .mark:last-child { justify-content: flex-end; min-width: 6rem; }
.now { display: flex; align-items: center; gap: 12px; }
.more > summary { display: flex; align-items: center; min-height: var(--tool-control); color: var(--you); cursor: pointer; text-decoration: underline; }
.more > summary:hover { color: var(--you-hover); }
.pick { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 6px; margin-bottom: 12px; }
.pick > label { display: flex; align-items: center; gap: 8px; min-height: var(--min-target); padding: 4px 8px; border: 1px solid var(--line); border-radius: var(--radius); cursor: pointer; }
.pick > label:has(:checked) { border-color: var(--ink); background: var(--soft); color: var(--ink); }
/* What was wrong with what was sent, above the form that has it still. */
.wrong { max-width: 40rem; margin-bottom: 16px; padding: 8px 12px; border: 1px solid var(--ink); border-radius: var(--radius); color: var(--ink); }
.wrong > :last-child { margin-bottom: 0; }
/* A licence that is not the usual one: said once it is chosen. */
.licence > .another { margin-top: 6px; color: var(--ink); font-weight: var(--weight-heading); }
input[type="file"] { width: 100%; min-height: var(--tool-control); font: inherit; }

/* Review pages on the studio domain. */
.review { max-width: 52rem; }
.review-lists { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; margin-bottom: 16px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
.review-lists a[href="/guidelines"] { display: inline-flex; align-items: center; min-height: var(--min-target); min-width: var(--min-target); }
.review-lists [aria-current] { font-weight: var(--weight-heading); }
.review .accounts, .review .works { margin: 12px 0; padding: 0; list-style: none; border-top: 1px solid var(--line); }
.review .accounts > li, .review .works > li { padding: 10px 0; border-bottom: 1px solid var(--line); }
.review .accounts form { display: inline-block; margin: 6px 8px 0 0; }
.review .works > li > a { display: flex; align-items: center; gap: 12px; font-weight: var(--weight-heading); }
.review img { display: block; max-width: 100%; height: auto; border: 1px solid var(--line); border-radius: var(--radius); }
.review figure { margin: 0 0 12px; }
.review .note { color: var(--mute); font-size: var(--tool-size-small); }
.review .problem { padding: 8px 12px; border: 1px solid var(--ink); }
.review dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 12px; margin: 12px 0; }
.review dd { margin: 0; }
.review section { margin: 16px 0; padding-top: 12px; border-top: 1px solid var(--line); }
.review textarea { display: block; width: 100%; padding: 6px 10px; border-radius: var(--radius); font: inherit; resize: vertical; }
.review button.quiet { background: var(--bg); border-color: var(--ink); color: var(--ink); }
.review button.quiet:hover { background: var(--soft); }
.review button + .note { margin-top: 6px; }

/* The forms. */
fieldset { border: none; margin: 0 0 12px; padding: 0; min-width: 0; }
legend { padding: 0; margin-bottom: 4px; color: var(--mute); font-size: var(--tool-size-small); }
.choices { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.choices > label {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: var(--tool-control);
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  cursor: pointer;
}
.choices > label:has(:checked) { border-color: var(--ink); background: var(--soft); color: var(--ink); font-weight: var(--weight-heading); }
input[type="radio"], input[type="checkbox"] { width: 16px; height: 16px; margin: 0; flex: none; accent-color: var(--ink); }
.field { display: block; max-width: 40rem; margin-bottom: 12px; }
.field > span { display: block; margin-bottom: 4px; color: var(--mute); font-size: var(--tool-size-small); }
input[type="text"]:where(:not([data-slot])), select:where(:not([data-slot])) {
  width: 100%;
  min-height: var(--tool-control);
  padding: 0 10px;
  border-radius: var(--radius);
  background: var(--bg);
  color: var(--ink);
  font: inherit;
}
.check { display: flex; align-items: center; gap: 8px; min-height: var(--tool-control); margin-bottom: 8px; cursor: pointer; }
button:where(:not([data-slot])) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--tool-control);
  min-width: 6em;
  padding: 0 14px;
  border: 1px solid var(--you);
  border-radius: var(--radius);
  background: var(--you);
  color: var(--bg);
  font: inherit;
  font-weight: var(--weight-heading);
  cursor: pointer;
}
button:where(:not([data-slot])):hover { background: var(--you-hover); border-color: var(--you-hover); }
.delete button { background: var(--bg); border-color: var(--mute); color: var(--ink); }
.delete button:hover { background: var(--soft); border-color: var(--mute); }
/* A link to a page with a form, drawn as a button that saves nothing. */
.press {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--tool-control);
  min-width: 6em;
  padding: 0 14px;
  border: 1px solid var(--mute);
  border-radius: var(--radius);
  color: var(--ink);
  font-weight: var(--weight-heading);
  text-decoration: none;
}
.press:hover { background: var(--soft); color: var(--ink); }

/* Place operations beside current facts when both have enough room. */
.operation-layout, .operation-stack { display: grid; align-items: start; gap: 20px; }
.operation-layout { max-width: 72rem; margin-top: 16px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr)); }
.operation-layout > *, .operation-stack > * { min-width: 0; }
.operation-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }

/* Management-only switch warning and the review of a public entry. */
.switch-alert {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0 16px;
  margin-bottom: 16px;
  padding: 6px 12px;
  background: var(--you);
  color: var(--bg);
  border-radius: var(--radius);
}
.switch-alert strong { margin-right: 8px; }
.switch-alert a { display: inline-flex; align-items: center; min-height: var(--tool-control); color: inherit; }
.switch-alert a:focus-visible { outline-color: currentColor; }
.switches .device, .switch-check .device { margin-bottom: 16px; }
.switches .panel:target, #status:target { scroll-margin-top: 12px; }
.switches .panel:target { border-color: var(--you); }
.switch-check { max-width: 40rem; }
.switch-check form { display: flex; flex-wrap: wrap; gap: 12px; margin: 20px 0 12px; }
.switch-reason { white-space: pre-wrap; overflow-wrap: anywhere; padding: 12px; background: var(--soft); }
/* The feedback list already pins its bulk action at the top. */
main:not(:has(#ticked)) > .switch-alert { position: sticky; top: 0; z-index: 2; }
html:has(.switch-alert):not(:has(#ticked)) { scroll-padding-top: 96px; }

@media (width < 760px) {
  main:not(:has(#ticked)) > .switch-alert { position: static; }
  html:has(.switch-alert):not(:has(#ticked)) { scroll-padding-top: 0; }
  .switch-alert a, .switches .next, .switch-check .next { min-height: var(--min-target); }
  .switches button, .switch-check form > :is(a, button) { width: 100%; }
  .operation-layout { grid-template-columns: minmax(0, 1fr); }
  body { display: block; }
  .side { position: static; height: auto; border-right: none; border-bottom: 1px solid var(--line); }
  .place { padding: 6px 16px; font-size: var(--tool-size); }
  .side .host { margin: 0; }
  .side .quick, .side .menu, .side .close-menu { display: flex; align-items: center; gap: 4px; min-height: var(--min-target); cursor: pointer; }
  .side button:is(.menu, .close-menu) { width: auto; min-width: var(--min-target); padding: 0 10px; border-color: var(--line); background: var(--bg); color: var(--ink); }
  .side .close-menu { align-self: flex-end; margin: 8px 12px 4px; }
  #sections { position: fixed; inset: 0 auto 0 0; width: min(320px, 100%); height: 100dvh; border-right: 1px solid var(--line); }
  #sections:not(:popover-open) { display: none; }
  main { padding: 12px var(--tool-gutter-phone) 40px; }
  .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  /* The buttons of a row are under it, as wide as it is. */
  ol.rows > li { flex-wrap: wrap; align-items: flex-start; padding-bottom: 8px; }
  .tick { width: var(--min-target); min-height: var(--min-target); }
  /* The state takes no more than its own width, and the facts the whole row's. */
  .row { flex-basis: calc(100% - var(--min-target) - 4px); grid-template-columns: max-content minmax(0, 1fr); padding-top: 10px; }
  .row > .facts { grid-column: 1 / -1; }
  .row > .opening { white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow-wrap: anywhere; }
  .mark { flex: 1 0 100%; }
  .screenshots { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  ol.arranged > li { flex-wrap: wrap; }
  .arranged .what { flex-basis: calc(100% - 88px); }
  .arranged .mark { flex: 1; }
  .arranged .mark:last-child { justify-content: flex-start; min-width: 0; }
  .arranged .mark:first-of-type { flex: 2; }
  .title > .count { flex-basis: 60%; }
  .pick { grid-template-columns: minmax(0, 1fr); }
  .face { grid-template-columns: 112px minmax(0, 1fr); gap: 10px; }
  #patrol:not(.reading) #patrol-case, #patrol.reading #patrol-list { display: none; }
  /* What is pressed is as large as a finger needs, and a field's letters are the size below which a phone zooms into it. */
  .filters > a, .filters > strong, .choices > label, .check, .back, .step, .next, .press, .more > summary, button:where(:not([data-slot])) { min-height: var(--min-target); }
  input[type="text"]:where(:not([data-slot])), input[type="file"], select:where(:not([data-slot])) { min-height: var(--min-target); font-size: var(--tool-size-input-phone); }
  button:where(:not([data-slot])), .press { width: 100%; }
  .mark button { flex: 1; width: auto; }
}
`;
