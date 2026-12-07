import tokens from "../../design/tokens.json" with { type: "json" };

// The studio's style sheet (`GET /studio.css`): the site's tokens
// (design/tokens.json), so that the studio looks like the same house, and
// the system's typeface only: the studio carries no file of a typeface.
// test/style.test.ts checks every value :root sets against the tokens.
//
// Raspberry red is what you have to do (design/DESIGN.md): the button that
// sends a form, and the links. The button that logs out is drawn in ink.
// The pages have no inline style (headers.ts).

/** The studio's style sheet. */
export const STUDIO_CSS = `:root {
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
  --leading-small: 1.7;
  --gutter: 40px;
  --gutter-phone: 20px;
  --measure: 32em;
  --radius: 4px;
  --button-height: 56px;
  --focus-ring: 3px;
  --min-target: 44px;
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
input:focus-visible,
textarea:focus-visible {
  outline: var(--focus-ring) solid var(--ink);
  outline-offset: 2px;
}

/* The bar on top, and the column under it. */
.bar { border-bottom: 1px solid var(--line); }
.bar-in, main { max-width: calc(var(--measure) + 2 * var(--gutter)); margin: 0 auto; padding: 0 var(--gutter); }
.bar-in { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 16px; padding-top: 12px; padding-bottom: 12px; }
.bar-in > a { color: var(--ink); font-weight: var(--weight-heading); text-decoration: none; }
.bar-in > a:hover { color: var(--ink); text-decoration: underline; }
.host { color: var(--mute); font-family: var(--font-mono); font-size: var(--size-small); }
main { padding-top: 32px; padding-bottom: 64px; }

h1 { color: var(--ink); font-size: var(--size-h3); font-weight: var(--weight-heading); line-height: var(--leading-h3); margin: 0 0 16px; }
p { margin: 0 0 16px; }
.note { color: var(--mute); font-size: var(--size-small); line-height: var(--leading-small); }

/* The public guidelines: the rule links and their examples. */
.guideline-rules { padding-inline-start: 1.5em; }
.guideline-rules li { margin-bottom: 16px; padding-inline-start: 4px; scroll-margin-top: 24px; }
.guideline-rules li:target { background: var(--soft); }
a[href="/guidelines"], .rule-link, .guideline-download {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--min-target);
  min-inline-size: var(--min-target);
  max-inline-size: 100%;
}
.rule-link { font-weight: var(--weight-heading); }
.guideline-examples { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 16px; margin-bottom: 24px; }
.guideline-examples figure { margin: 0; }
.guideline-examples img { display: block; width: 100%; height: auto; }
.guideline-examples figcaption { color: var(--mute); font-size: var(--size-small); }

/* What is wrong with a form, above it: a line of ink on the soft grey, never red. */
.problem { margin: 0 0 24px; padding: 12px 16px; border-left: 4px solid var(--ink); background: var(--soft); color: var(--ink); font-weight: var(--weight-heading); }

section { margin: 48px 0 0; }
h2 { margin: 0 0 12px; color: var(--ink); font-size: var(--size-body); font-weight: var(--weight-heading); }

form { margin: 0 0 32px; }
label { display: block; margin: 24px 0 6px; color: var(--ink); font-weight: var(--weight-heading); }
textarea { display: block; width: 100%; padding: 12px 14px; border: 1px solid var(--mute); border-radius: var(--radius); background: var(--bg); color: var(--ink); font: inherit; resize: vertical; }
textarea + .note { margin: 6px 0 0; }
input[type="email"], input[type="text"] {
  display: block;
  width: 100%;
  min-height: var(--button-height);
  padding: 0 14px;
  border: 1px solid var(--mute);
  border-radius: var(--radius);
  background: var(--bg);
  color: var(--ink);
  font: inherit;
}
input + .note { margin: 6px 0 0; }
#code { font-family: var(--font-mono); letter-spacing: 0.3em; }

button {
  display: block;
  width: 100%;
  min-height: var(--button-height);
  margin-top: 32px;
  padding: 0 24px;
  border: 1px solid var(--you);
  border-radius: var(--radius);
  background: var(--you);
  color: var(--bg);
  font: inherit;
  font-weight: var(--weight-heading);
  cursor: pointer;
}
button:hover { background: var(--you-hover); border-color: var(--you-hover); }
button.quiet { background: var(--bg); border-color: var(--ink); color: var(--ink); }
button.quiet:hover { background: var(--soft); border-color: var(--ink); }
/* The button that asks for another code: in a sentence, drawn as a link. */
button.link { display: inline; width: auto; min-height: 0; margin: 0; padding: 0; border: 0; background: none; color: var(--you); font-weight: inherit; text-decoration: underline; }
button.link:hover { background: none; color: var(--you-hover); }

/* The account as it was signed up: a name of a field, then its value, set apart by lines. */
dl { margin: 24px 0 0; border-top: 1px solid var(--line); }
dt { margin-top: 12px; color: var(--mute); font-size: var(--size-small); line-height: var(--leading-small); }
dl + p { margin-top: 24px; }
dd { margin: 0; padding-bottom: 12px; border-bottom: 1px solid var(--line); color: var(--ink); }

/* A work: the list of them, each small with its name; the card of two accounts on one, as wide as the column; the choices of its form. */
input[type="file"] { display: block; width: 100%; padding: 14px; border: 1px solid var(--mute); border-radius: var(--radius); color: var(--ink); font: inherit; }
fieldset { margin: 24px 0 0; padding: 0; border: 0; min-width: 0; }
legend { margin: 0 0 6px; padding: 0; color: var(--ink); font-weight: var(--weight-heading); }
fieldset .note { margin: 0 0 6px; }
button + .note { margin-top: 12px; }
.problem p { margin: 0; }
.problem ul { margin: 8px 0; padding-left: 1.2em; font-weight: normal; }
/* Why a work was returned, with the line breaks it was typed with; and the terms, set apart from the form around them. */
.works .reason { margin: 8px 0 0; white-space: pre-line; }
form h2 { margin-top: 32px; }
.terms { margin: 0 0 24px; padding: 16px 16px 0; border: 1px solid var(--line); border-radius: var(--radius); }
.works { margin: 24px 0 0; padding: 0; list-style: none; border-top: 1px solid var(--line); }
.works > li { padding: 16px 0; border-bottom: 1px solid var(--line); }
.works > li > a { display: flex; align-items: center; gap: 16px; font-weight: var(--weight-heading); }
.works img { flex: none; border-radius: var(--radius); }
.works .note { margin: 6px 0 0; }
.links a { overflow-wrap: anywhere; }
figure { margin: 0 0 24px; }
figure img { display: block; width: 100%; height: auto; border: 1px solid var(--line); }
figcaption { margin-top: 6px; }

/* The review pages: the links to their lists on a line of their own in the bar, and a list of accounts, each with its buttons side by side. */
.lists { display: flex; flex-wrap: wrap; gap: 4px 16px; width: 100%; }
.lists a { color: var(--text); }
.accounts { margin: 24px 0 0; padding: 0; list-style: none; border-top: 1px solid var(--line); }
.accounts > li { padding: 16px 0 24px; border-bottom: 1px solid var(--line); }
.accounts h2, .accounts h3 { margin: 0 0 4px; color: var(--ink); font-size: var(--size-body); font-weight: var(--weight-heading); }
.accounts p { margin: 0; }
.accounts form { display: inline-block; margin: 16px 12px 0 0; vertical-align: bottom; }
.accounts button { width: auto; margin-top: 0; }
label.check { margin: 0 0 12px; font-weight: normal; }

/* The editor shares the same sidebar at all widths. The other two panels
   appear when there is room to edit, next to each other below navigation width. */
.phone-only { display: none; }
.studio-workspace { max-width: 1680px; }
.workspace { display: grid; grid-template-columns: minmax(0, 1fr); gap: 32px; align-items: start; }
.work-list section:first-of-type { margin-top: 0; }
.work-list .works img { width: 64px; height: auto; }
.works [aria-current="page"] { color: var(--ink); }
.works form { margin: 8px 0 0; }
.works form button { width: auto; margin: 0; }
.preview-switch:has(input[value="short"]:checked) .preview-long,
.preview-switch:has(input[value="long"]:checked) .preview-short { display: none; }
.preview-switch fieldset { margin: 0 0 12px; }
.work-settings form:has(input[name="ink"][value="dark"]:checked) label:has(input[name="shade"]) { display: none; }
/* The same card rules as worker/site/pages.css, checked in test/style.test.ts. */
.live-card {
  position: relative;
  --card-ratio: ${tokens["--card-ratio"]};
  --radius-card: ${tokens["--radius-card"]};
  --shadow-card: ${tokens["--shadow-card"]};
  --card-shade: ${tokens["--card-shade"]};
  --card-shade-light: ${tokens["--card-shade-light"]};
  --card-shade-deep: ${tokens["--card-shade-deep"]};
  --mark-light-card: ${tokens["--mark-light-card"]};
  --mark-light-chip: ${tokens["--mark-light-chip"]};
  --mark-light-island: ${tokens["--mark-light-island"]};
  --font-display: ${tokens["--font-display"]};
}
.live-card .sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.live-card .contrast-frames {
  position: absolute;
  width: 100%;
  height: 100%;
  inset: 0;
  pointer-events: none;
  fill: none;
  stroke: var(--you);
  stroke-width: 3;
  filter: drop-shadow(0 0 1px var(--bg));
}
.live-card .contrast-frames.outdated { visibility: hidden; }
.work-check { display: grid; }
.work-check > * { grid-area: 1 / 1; }
#work-checking, .work-check[data-checking] #work-contrast { visibility: hidden; }
.work-check[data-checking] #work-checking { visibility: visible; }
.work-check summary { cursor: pointer; }
.preview-switch figure .proof-card img { border: none; }
.live-card .logo-card-body { fill: var(--you); }
.live-card .logo-chip { fill: var(--bg); }
.live-card .logo-island-body { fill: var(--ink); stroke: var(--bg); }
.editor-fields { margin: 0; padding: 0; border: none; min-width: 0; }
#work-submit[inert] { opacity: 0.65; }
#copy-registration[hidden], #work-save-retry[hidden] { display: none; }
.workspace:has(.editor-fields:disabled) :is(.live-card, .autosave-note) { display: none; }

.proof-card {
  position: relative;
  container-type: inline-size;
  width: 100%;
  aspect-ratio: var(--card-ratio);
  overflow: hidden;
  border-radius: var(--radius-card);
  background: var(--bg);
  box-shadow: var(--shadow-card);
  color: var(--ink);
  font-family: var(--font-body);
}

.proof-card.ink-light {
  color: var(--bg);
}

.proof-card .face {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.proof-card p {
  margin: 0;
}

/* The mark, then the name. The mark keeps its own colours on any face: the red card is the mark's, the one red on
   the card (design/DESIGN.md, 元件). */
.proof-card .card-name {
  position: absolute;
  top: 5cqw;
  left: 5.6cqw;
  display: flex;
  align-items: center;
  font-weight: 700;
  font-size: 3.7cqw;
  line-height: 1.5;
  letter-spacing: 0.04em;
}

.proof-card .card-name .logo {
  flex: none;
  width: 5.4cqw;
  height: 5.4cqw;
  margin-right: 1.5cqw;
}

/* The ordinal, and under it the day the card was last signed on: two small lines, their right ends on one line. */
.proof-card .card-meta {
  position: absolute;
  top: 5cqw;
  right: 5.6cqw;
  text-align: right;
  font-weight: 500;
  font-size: 2.9cqw;
  line-height: 1.55;
  letter-spacing: 0.03em;
  font-variant-numeric: tabular-nums;
}

/* The sentence and the account, from the bottom up. */
.proof-card .card-claim {
  position: absolute;
  right: 5.6cqw;
  bottom: 5cqw;
  left: 5.6cqw;
}

/* The sentence: two lines, broken after the comma; 3.7% of the card's width, about 13px on a phone. */
.proof-card .card-say {
  font-weight: 500;
  font-size: 3.7cqw;
  line-height: 1.55;
}

/* The account: the card's largest words, in the headings' typeface, on one line; smaller the longer it is
   (proof-card.ts, accountSize, ACCOUNT_SIZES: the same numbers); nothing beside it. */
.proof-card .card-account {
  margin-top: 1.4cqw;
  font-family: var(--font-display);
  font-weight: var(--weight-heading);
  line-height: 1.08;
  letter-spacing: 0.005em;
  white-space: nowrap;
}

.proof-card .card-account.size-1 {
  font-size: 10.6cqw;
}

.proof-card .card-account.size-2 {
  font-size: 8cqw;
}

.proof-card .card-account.size-3 {
  font-size: 6.1cqw;
}

.proof-card .card-account.size-4 {
  font-size: 4.5cqw;
}

/* Only an account of the widest letters (thirty of m) comes to these two. */
.proof-card .card-account.size-5 {
  font-size: 3.6cqw;
}

.proof-card .card-account.size-6 {
  font-size: 2.8cqw;
}

/* A face that is a picture (src/pages/proof-card.ts, PictureFace): the picture covers the card. Over it and under the
   white words, if the face has it, the shade: two dark gradients (--card-shade and its variants; face-shade.ts has the same
   numbers, and src/pages/card-image.ts draws them on the link preview). A face of ink words has none. */
.proof-card img.face {
  object-fit: cover;
}

.proof-card .shade {
  position: absolute;
  inset: 0;
  background: var(--card-shade);
}

.proof-card .shade-light {
  background: var(--card-shade-light);
}

.proof-card .shade-deep {
  background: var(--card-shade-deep);
}

/* The mark on a face of white words (src/pages/card-image.ts, REVERSED_MARK): a light island, a lighter red card, a near-black chip
   and line around the island. */
.proof-card.ink-light .logo-card-body {
  fill: var(--mark-light-card);
}

.proof-card.ink-light .logo-chip {
  fill: var(--mark-light-chip);
}

.proof-card.ink-light .logo-island-body {
  fill: var(--mark-light-island);
  stroke: var(--mark-light-chip);
}

.work-upload { padding: 12px 16px; border: 1px solid var(--line); border-radius: var(--radius); }
.work-upload summary { cursor: pointer; color: var(--ink); font-weight: var(--weight-heading); }
summary:focus-visible { outline: var(--focus-ring) solid var(--ink); outline-offset: 2px; }
.work-upload { margin-top: 24px; }
.work-upload[open] > summary { margin-bottom: 12px; }
.work-upload > :last-child { margin-bottom: 0; }

@media (min-width: 760px) {
  .workspace { grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); }
  .work-list { grid-column: 1 / -1; }
}

@media (min-width: 1100px) {
  .workspace { grid-template-columns: minmax(0, 1.15fr) minmax(0, 2.5fr) minmax(0, 1.55fr); }
  .work-list { grid-column: auto; }
}

@media (width < 760px) {
  body { font-size: var(--size-body-phone); }
  .bar-in, main { padding-left: var(--gutter-phone); padding-right: var(--gutter-phone); }
  h1 { font-size: var(--size-h3-phone); }
  .desktop-only { display: none; }
  .phone-only { display: block; }
  .accounts h2, .accounts h3 { font-size: var(--size-body-phone); }
}
`;
