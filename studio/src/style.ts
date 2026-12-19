import { LISTED_CSS } from "./listed-work-page.ts";
import { CROP_INSET } from "./source-image-script.ts";
import { CARD_CSS } from "./card-css.ts";
import contract from "../../design/face-contract.json" with { type: "json" };
import tokens from "../../design/tokens.json" with { type: "json" };

const { linkPreview, card, pageCopyWidthPx, smallCard: { cropUnits } } = contract;
const linkCardWidth = (linkPreview.heightPx - 2 * linkPreview.verticalInsetPx) * card.widthUnits / card.heightUnits;

// The studio's style sheet (`GET /studio.css`): the site's tokens
// (design/tokens.json), so that the studio looks like the same house, and
// the system's typeface only: the studio carries no file of a typeface.
// test/style.test.ts checks every value :root sets against the tokens.
//
// Raspberry red is what you have to do (design/DESIGN.md): the button that
// sends a form, and the links. The button that logs out is drawn in ink.
// The pages have no inline style (headers.ts).

/** Shared by the editor and the script-free review page. Keep the badge
 * between metadata and claim, and in view when panning a wide card. */
export const PREVIEW_CSS = `
.marked-preview { position: relative; container-type: inline-size; }
.preview-band {
  position: absolute;
  inset: 36% 0 auto;
  transform: translateY(-50%);
  display: flex;
  pointer-events: none;
  user-select: none;
}
.preview-mark {
  position: sticky;
  left: 5.6cqw;
  margin-left: 5.6cqw;
  padding: 0.16em 0.42em;
  border: 1px solid var(--bg);
  border-radius: 0.3em;
  background: var(--ink);
  color: var(--bg);
  font: 700 clamp(11px, 3.6cqw, 28px)/1.2 var(--font-body);
  letter-spacing: 0.08em;
}
.review-comment { width: 60px; overflow: hidden; border-radius: 3px; }
.review-comment img { display: block; width: 100%; }
.review-comment .preview-band { top: auto; bottom: 3px; transform: none; }
.preview-png { max-width: ${linkPreview.widthPx}px; }
/* PNGs include the link preview's two side margins. */
.preview-png .preview-mark { margin-left: ${50 - (50 - 5.6) * linkCardWidth / linkPreview.widthPx}%; }
`;

/** The studio's style sheet. */
export const STUDIO_CSS = `:root {
  --bg: #FFFFFF;
  --ink: #1A1A1A;
  --text: #1A1A1A;
  --mute: #6B6B6B;
  --line: #E2E2E2;
  --soft: #F6F7F7;
  --frame: #B9BFC4;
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
input:focus-visible {
  outline: var(--focus-ring) solid var(--ink);
  outline-offset: 2px;
}

/* The bar on top, and the column under it. */
.bar { border-bottom: 1px solid var(--line); }
.bar-in, main { max-width: calc(var(--measure) + 2 * var(--gutter)); margin: 0 auto; padding: 0 var(--gutter); }
.bar-in { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; padding-top: 12px; padding-bottom: 12px; }
.bar-in > a { color: var(--ink); font-weight: var(--weight-heading); text-decoration: none; }
.bar-in > a:hover { color: var(--ink); text-decoration: underline; }
/* The main site's mark (worker/src/pages/logo.ts) in its colours, before the bar's words or alone on a work's toolbar. */
.bar-in > .home { display: inline-flex; align-items: center; gap: 10px; }
.home-mark { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: var(--min-target); min-height: var(--min-target); }
:is(.home, .home-mark) .logo { width: 30px; height: 30px; flex: none; }
:is(.home, .home-mark) .logo-card-body { fill: var(--you); }
:is(.home, .home-mark) .logo-chip { fill: var(--bg); }
:is(.home, .home-mark) .logo-island-body { fill: var(--ink); stroke: var(--bg); }
.host { color: var(--mute); font-family: var(--font-mono); font-size: var(--size-small); }
main { padding-top: 32px; padding-bottom: 64px; }

h1 { color: var(--ink); font-size: var(--size-h3); font-weight: var(--weight-heading); line-height: var(--leading-h3); margin: 0 0 16px; }
p { margin: 0 0 16px; }
.note { color: var(--mute); font-size: var(--size-small); line-height: var(--leading-small); }

/* Guidelines take the same reading measure inside and outside the desk. */
body:has(main > .guidelines) .bar-in, main:has(> .guidelines) { max-width: 1280px; }
main:has(> .guidelines), .desk-guidelines {
  container: guideline-page / inline-size;
  font-size: var(--size-body);
  line-height: var(--leading-body);
}
.desk-guidelines { padding-block-start: 24px; }
:is(main:has(> .guidelines), .desk-guidelines) > h1 { margin-block-end: 16px; }
.desk-guidelines [data-resume] {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  background: var(--bg);
  align-items: center;
  min-height: var(--min-target);
}
.desk-guidelines:has([data-resume]) .guideline-chapter [id] { scroll-margin-block-start: calc(var(--min-target) + 8px); }
.guideline-outline {
  align-self: start;
  padding-block: 8px;
  border-block: 1px solid var(--line);
  font-size: var(--size-body-phone);
  line-height: 1.5;
  margin-block-end: 20px;
}
.guideline-outline ul { list-style: none; padding: 0; margin: 0; }
.guideline-outline ul ul { padding-inline-start: 16px; }
.guideline-outline a {
  display: flex;
  align-items: center;
  min-block-size: var(--min-target);
  padding: 4px 8px;
  border-radius: var(--radius);
  color: var(--ink);
  text-decoration: none;
}
.guideline-outline > ul > li > a { font-weight: var(--weight-heading); }
.guideline-outline a:hover, .guideline-outline a:focus-visible { background: var(--soft); text-decoration: underline; }
.guideline-content { min-width: 0; max-width: 40em; container-type: inline-size; }
.guideline-date { color: var(--mute); font-size: var(--size-small); }
.guideline-chapter { margin: 36px 0 0; padding-block-start: 24px; border-block-start: 1px solid var(--line); }
.guideline-chapter:first-of-type { margin: 0; }
.guideline-chapter h2 { margin: 0 0 12px; font-size: 1.35em; line-height: 1.45; }
.guideline-chapter h3 { margin: 24px 0 8px; font-size: 1.1em; line-height: 1.5; }
.guideline-chapter [id] { scroll-margin-block-start: 24px; }
.guideline-chapter [tabindex]:focus-visible { outline: var(--focus-ring) solid var(--ink); outline-offset: 3px; }
.guideline-chapter p, .guideline-list { max-width: var(--measure); }
.guideline-list { margin-block: 8px 20px; padding-inline-start: 2em; }
.guideline-list li { margin-block-end: 12px; padding-inline-start: 4px; }
.guideline-chapter :is(li, p):is(:target, :has(> span:target)) { background: var(--soft); }
a[href="/guidelines"] {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--min-target);
  min-inline-size: var(--min-target);
  max-inline-size: 100%;
}
.rule-link { font-weight: var(--weight-heading); }
.guideline-downloads { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
.guideline-download {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--min-target);
  padding: 4px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  font-weight: var(--weight-heading);
  text-decoration: none;
}
.guideline-download:hover { border-color: var(--you-hover); text-decoration: underline; }
.guideline-specs { width: 100%; margin-block-end: 20px; max-width: var(--measure); border-collapse: collapse; text-align: start; }
.guideline-specs th, .guideline-specs td {
  padding: 8px clamp(6px, 2cqi, 12px);
  border-block-end: 1px solid var(--line);
  vertical-align: top;
  text-align: start;
}
.guideline-specs thead { background: var(--soft); }
.guideline-specs th:first-child { width: 25%; }
.guideline-examples {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
  gap: 16px;
  margin-block: 16px 24px;
}
.guideline-examples figure { margin: 0; }
.guideline-examples figure:only-child { max-width: 480px; }
.guideline-comparison { margin: 16px 0 24px; }
.guideline-comparison > .guideline-examples { grid-template-columns: repeat(auto-fit, minmax(min(100%, 116px), 1fr)); gap: 12px; margin-block: 0 8px; }
.guideline-examples img { display: block; width: 100%; height: auto; }
.guideline-chapter figcaption { margin-block-start: 8px; color: var(--mute); font-size: var(--size-body-phone); line-height: 1.5; }
/* The editor's thumbnails (.preview-thumbnails), at the same size: three to a row (with gaps of 10px and a pixel to spare, 345px), two on a very narrow phone. */
.guideline-comparison > .guideline-thumbnails {
  grid-template-columns: repeat(auto-fill, 108px);
  gap: 12px clamp(4px, (100% - 3 * 108px - 1px) / 2, 10px);
  max-width: 345px;
  margin-block-end: 12px;
}
.guideline-thumbnails img { border-radius: 4px; }
.guideline-thumbnails .current-face { outline: 2px solid var(--ink); }
.guideline-thumbnails figcaption { margin-block-start: 6px; font-size: var(--size-small); white-space: nowrap; }
.guideline-thumbnails figure:has(.current-face) figcaption { color: var(--ink); font-weight: var(--weight-heading); }

/* What is wrong with a form, above it: a line of ink on the soft grey, never red. */
.problem { margin: 0 0 24px; padding: 12px 16px; border-left: 4px solid var(--ink); background: var(--soft); color: var(--ink); font-weight: var(--weight-heading); }

section { margin: 48px 0 0; }
h2 { margin: 0 0 12px; color: var(--ink); font-size: var(--size-body); font-weight: var(--weight-heading); }

form { margin: 0 0 32px; }
label:where(:not([data-slot])) { display: block; margin: 24px 0 6px; color: var(--ink); font-weight: var(--weight-heading); }
textarea:where(:not([data-slot])) { display: block; width: 100%; padding: 12px 14px; border-radius: var(--radius); background: var(--bg); color: var(--ink); font: inherit; resize: vertical; }
textarea + .note { margin: 6px 0 0; }
input[type="email"]:where(:not([data-slot])), input[type="text"]:where(:not([data-slot])) {
  display: block;
  width: 100%;
  min-height: var(--button-height);
  padding: 0 14px;
  border-radius: var(--radius);
  background: var(--bg);
  color: var(--ink);
  font: inherit;
}
input + .note, [data-slot="input-group"] + .note { margin: 6px 0 0; }
#code { font-family: var(--font-mono); letter-spacing: 0.3em; }

button:where(:not([data-slot])) {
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
button:where(:not([data-slot])):hover { background: var(--you-hover); border-color: var(--you-hover); }
button.quiet { background: var(--bg); border-color: var(--ink); color: var(--ink); }
button.quiet:hover { background: var(--soft); border-color: var(--ink); }
/* The button that asks for another code: in a sentence, drawn as a link. */
button.link { display: inline; width: auto; min-height: 0; margin: 0; padding: 0; border: 0; background: none; color: var(--you); font-weight: inherit; text-decoration: underline; }
button.link:hover { background: none; color: var(--you-hover); }

/* Entry pages: instructions beside a compact form or the next action. */
.entry-page { font-size: 14px; line-height: 1.65; }
.entry-page .bar-in, .studio-entry { max-width: 1016px; }
.entry-page .host, .studio-entry .note { font-size: 13px; }
.entry-page .bar-in nav { margin-inline-start: auto; }
.studio-entry {
  display: grid;
  grid-template-columns: minmax(0, 330px) minmax(0, 1fr);
  align-items: start;
  gap: clamp(32px, 6vw, 72px);
  padding-block: 64px;
}
.entry-intro { padding-block-start: 20px; }
.entry-intro h1 { font-size: 24px; margin-bottom: 18px; }
.entry-intro > :last-child, .entry-panel > :last-child { margin-bottom: 0; }
.entry-steps { margin: 0; padding-inline-start: 1.5em; }
.entry-steps li { padding-inline-start: 6px; }
.entry-steps li + li { margin-top: 12px; }
.entry-steps li::marker { font-weight: var(--weight-heading); }
.entry-panel { padding: 24px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--soft); }
.entry-panel form { margin-block-end: 16px; }
.entry-panel form label:first-of-type, .entry-message label { margin-top: 0; }
.entry-panel .problem { margin-bottom: 16px; padding: 8px 12px; background: var(--bg); }
.entry-panel .problem:focus-visible, [data-slot="alert"]:focus-visible { outline: var(--focus-ring) solid var(--ink); outline-offset: 2px; }
.entry-message, .entry-actions { margin-bottom: 16px; }
.entry-message [role="status"]:not(:empty) { display: block; margin-top: 6px; }
.entry-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.entry-actions form { margin: 0; }
.entry-resources { padding-top: 12px; border-top: 1px solid var(--line); }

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
/* Why a work was returned, with the line breaks it was typed with. */
.works .reason { margin: 8px 0 0; white-space: pre-line; }
.works .submission-result { margin-top: 8px; font-weight: var(--weight-heading); }
form h2 { margin-top: 32px; }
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

/* The work page has its own density and keeps the preview in the viewport. */
/* The designer's home. The editor and review lists keep their compact rows. */
main.desk {
  --side-width: 248px;
  --desk-bottom: 64px;
  max-width: none;
  padding: 0 var(--gutter) var(--desk-bottom) calc(var(--side-width) + var(--gutter));
  font-size: 14px;
  line-height: 1.65;
}
.desk-content:has(.wall) > h1 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.desk .wall button:where(:not([data-slot])) { width: auto; min-height: 32px; margin: 0; padding: 4px 14px; }
/* One native popover. Keep it in view even when closed on wide screens. */
.desk-side {
  display: flex;
  flex-direction: column;
  position: fixed;
  inset: 0 auto 0 0;
  width: min(var(--side-width), 100%);
  height: 100dvh;
  margin: 0;
  overflow: auto;
  padding: 20px 14px;
  border: 0;
  border-right: 1px solid var(--line);
  background: var(--soft);
  color: var(--ink);
  gap: 24px;
}
.desk-side header { padding-inline: 8px; }
.desk-side .home { display: flex; min-height: var(--min-target); align-items: center; gap: 8px; font-size: 16px; font-weight: bold; text-decoration: none; color: inherit; }
.desk-side .host { display: block; margin-top: 6px; font-size: 13px; }
.desk-side footer { margin-top: auto; padding-top: 16px; border-top: 1px solid var(--line); }
.desk-side footer p { margin: 0 12px 8px; font-weight: bold; }
.desk-side form { margin: 0; }
.desk-side form button { border: 0; background: transparent; font-family: inherit; cursor: pointer; }
.desk-side form button:hover { background: var(--bg); }
.desk button.drawer-toggle { display: none; }
.desk .account-overview { max-width: 760px; }
.desk-content:has(.account-overview) > h1 { padding-top: 28px; font-size: 24px; }
.desk .note { font-size: 13px; }
.wall { position: relative; padding-top: 28px; min-width: 0; }
.wall section { margin-top: 0; }
.wall[data-upload-enhanced] { min-height: calc(100dvh - var(--desk-bottom)); }
.wall:has(.work-upload:not([open])) header { padding-right: 120px; }
.wall .work-upload:not([open]) { position: absolute; top: 28px; right: 0; }
.wall header { display: flex; flex-wrap: wrap; gap: 4px 18px; align-items: baseline; margin-bottom: 16px; }
.wall h2 { margin: 0; font-size: 24px; }
[data-order-list] [draggable="true"] { cursor: grab; }
[data-order-list] [data-order-target] { box-shadow: inset 0 0 0 2px var(--you); }
[data-order-list] button[hidden] { display: none; }
[data-order-unsaved]:empty { margin: 0; }
.wall h3 { margin: 0 0 12px; font-size: 17px; }
.wall #quota { margin: 0; scroll-margin: 52px; }
.wall #quota:target { color: var(--ink); outline: 2px solid var(--you); outline-offset: 4px; }
.wall .work-upload { margin: 0 0 16px; padding: 0; border: 0; }
.wall .work-upload summary {
  width: fit-content;
  padding: 6px 16px;
  min-height: 36px;
  border-radius: var(--radius);
  background: var(--you);
  color: var(--bg);
}
.wall .work-upload summary:hover { background: var(--you-hover); }
.wall .work-upload[open] { max-width: 680px; padding: 20px 24px; background: var(--soft); border-radius: var(--radius); }
.wall .work-upload[open] summary { padding: 0; background: transparent; color: var(--ink); font-size: 18px; }
.wall .work-upload p:last-child { margin-bottom: 0; }
.wall .work-upload form { margin: 0 0 16px; }
.wall .work-upload input { padding: 8px; background: var(--bg); margin-bottom: 8px; }
.wall [data-upload-pick] { margin-inline-start: auto; }
.wall :is([data-upload-pick], [data-upload-empty], #picture, label[for="picture"])[hidden] { display: none; }
.wall[data-upload-enhanced] .work-upload { max-width: none; margin: 0; padding: 0; background: transparent; }
.wall[data-upload-enhanced] .work-upload form { margin: 0; }
.wall[data-upload-enhanced] :is(.work-upload > summary, [data-upload-intro]) { display: none; }
.wall[data-upload-enhanced]:not(:has([data-wall-empty])) [data-upload-help] { display: none; }
[data-batch-upload]:not([hidden]) { margin-block-end: 16px; }
.wall [data-upload-empty]:not([hidden]) {
  width: 100%;
  min-height: 220px;
  border: 1px dashed var(--line);
  white-space: normal;
}
.upload-drag-layer {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
  border: 2px dashed var(--you);
  border-radius: var(--radius);
  text-align: center;
  padding: 16px;
}
.upload-drag-layer span {
  position: sticky;
  top: 16px;
  display: inline-block;
  padding: 8px 16px;
  border-radius: var(--radius);
  background: var(--you);
  color: var(--bg);
}
.upload-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 16px; margin-top: 16px; }
.upload-actions p { margin: 0; flex: 1 1 220px; }
[data-upload-summary], [data-upload-warning] { scroll-margin: 60px; margin: 12px 0; }
[data-upload-summary]:empty, [data-upload-warning]:empty { margin: 0; }
[data-upload-warning]:empty { padding: 0; border: 0; }
.upload-actions [hidden], .upload-row-actions [hidden] { display: none; }
.upload-queue { list-style: none; padding: 0; margin: 0; }
.upload-queue > li {
  display: grid;
  grid-template-columns: 112px minmax(160px, 1fr) minmax(0, auto);
  align-items: center;
  gap: 16px;
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
}
.upload-thumbnail { width: 112px; aspect-ratio: ${contract.submission.widthPx} / ${contract.submission.heightPx}; background: var(--line); border-radius: 4px; overflow: hidden; }
.upload-thumbnail img { width: 100%; height: 100%; object-fit: contain; }
.upload-info { min-width: 0; overflow-wrap: anywhere; }
.upload-info label { display: flex; align-items: baseline; gap: 8px; cursor: pointer; }
.wall .work-upload .upload-info input { margin: 0; padding: 0; }
.upload-info p { margin: 2px 0 0 22px; }
.upload-info p:empty { display: none; }
.upload-row-actions { display: flex; justify-content: end; align-items: center; flex-wrap: wrap; gap: 8px; }
.wall .works {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 290px), 1fr));
  gap: 28px 22px;
  margin: 0 0 32px;
  border: 0;
}
.wall .works > li { position: relative; min-width: 0; padding: 0; border: 0; }
.wall .works > li > a { display: block; color: var(--ink); text-decoration: none; }
.wall .works > li > a:is(:target, [data-wall-current]) { scroll-margin: 56px; }
.wall .works > li > a[data-wall-current] .proof-card,
.wall .works:where(:not(:has(a[data-wall-current]))) > li > a:target .proof-card {
  outline: 2px solid var(--you);
  outline-offset: 4px;
}
.wall .works > li > a:hover { text-decoration: underline; }
.wall .works > li > a:focus-visible { outline-offset: -3px; outline-color: transparent; text-decoration: underline; }
.wall .works > li > a:focus-visible .proof-card { outline: var(--focus-ring) solid var(--ink); outline-offset: 2px; }
.wall .works .wall-name { display: block; margin-top: 10px; font-size: 16px; overflow-wrap: anywhere; }
.wall .works :is(.wall-name, .work-state) { padding-right: calc(var(--min-target) + 8px); }
.wall .works .note { margin-top: 2px; }
.wall-more {
  position: absolute;
  top: calc((100cqw * ${contract.card.heightUnits / contract.card.widthUnits}) + 10px);
  right: 0;
  margin: 0;
}
.wall .works li { container-type: inline-size; }
.wall-more > button {
  min-width: var(--min-target);
  min-height: var(--min-target);
  padding: 0;
}
.wall-actions {
  position-area: block-end span-inline-start;
  position-try-fallbacks: flip-block;
  margin: 4px 0;
  padding: 4px;
  min-width: 120px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--bg);
}
.wall-actions > form { margin: 0; }
.wall-actions > a, .wall-actions > form > button, .wall-delete > button {
  width: 100%;
  min-height: var(--min-target);
  justify-content: start;
  border: 0;
}

.phone-only { display: none; }
.work-page > .bar { display: none; }
.studio-workspace {
  --button-height: 36px;
  max-width: none;
  padding: 0;
  font-size: 14px;
  line-height: 1.55;
  accent-color: var(--ink);
}
.studio-workspace :is(a, a:hover) { color: var(--ink); }
.studio-workspace :is(p, form, figure, h2) { margin: 0 0 10px; }
.studio-workspace h2 { font-size: 15px; }
.studio-workspace .note { font-size: 13px; }
.studio-workspace :is(details, section, fieldset) { margin: 0 0 16px; }
.studio-workspace label { margin: 8px 0 4px; }
.studio-workspace label.check { margin: 0 0 4px; }
.studio-workspace input[type="file"] { padding: 6px; }
.studio-workspace button:where(:not([data-slot])) {
  width: auto;
  margin: 0;
  padding: 0 12px;
  border-color: var(--ink);
  background: var(--bg);
  color: var(--ink);
}
.studio-workspace button:where(:not([data-slot])):hover { background: var(--soft); }
.work-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--line);
}
.work-toolbar :is(p, h1, form, details) { margin: 0; }
.work-identity { flex: 1 1 200px; min-width: 0; }
.work-identity > a { font-size: 12px; }
.work-toolbar h1 { font-size: 18px; }
.listed-share { display: flex; gap: 8px 12px; flex-wrap: wrap; align-items: center; }
.listed-share [hidden] { display: none; }
.listed-share a { display: inline-flex; align-items: center; font-weight: 700; }
.listed-share :is(a, #copy-face) { min-height: var(--min-target); min-width: var(--min-target); }
.listed-share input { width: min(340px, 100%); }
.work-saving { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; max-width: 280px; }
.work-saving .note { width: 100%; }
.workspace { display: grid; grid-template-columns: minmax(0, 1fr); }
.workspace > * { min-width: 0; padding: 14px 16px; }
.work-preview { background: var(--soft); }
.work-preview[data-picture-hover] { outline: 3px dashed var(--you); outline-offset: -4px; }
.picture-message:empty { position: absolute; clip-path: inset(50%); margin: 0; padding: 0; border: 0; }
/* A message a page's script writes (work-editor.tsx, LiveProblem): out of sight while it says nothing, still read out when it does. */
[data-live-problem]:has(> [data-slot="alert-description"]:empty) { position: absolute; clip-path: inset(50%); margin: 0; padding: 0; border: 0; }
.converted-picture { margin-block: 12px; }
.converted-picture figure { margin: 0; }
.converted-picture img { display: block; max-width: 100%; max-height: 55vh; width: auto; height: auto; }
.converted-picture figcaption { margin-block: 8px; }
.picture-crop {
  width: min(92vw, 90vh, 840px);
  margin: auto;
  padding: 20px;
  border: none;
  border-radius: 16px;
  background: var(--bg);
  color: var(--ink);
}
[data-preview-part="comment"]:has(dialog[open]) > :not(dialog) { display: none; }
[data-preview-part="comment"] .picture-crop {
  position: static;
  width: min(100%, 520px);
  text-align: start;
}
.picture-crop::backdrop { background: color-mix(in srgb, var(--ink) 55%, transparent); }
.picture-crop h2 { margin: 0; }
.picture-crop p { margin: 8px 0 16px; }
.picture-crop .preview-comment-face { margin-inline: auto; }
.crop-frame .live-card { height: 100%; }
[data-comment-crop] { margin-top: 16px; }
.crop-stage { position: relative; overflow: hidden; background: var(--ink); }
.crop-stage canvas { display: block; width: 100%; touch-action: none; cursor: grab; }
.crop-stage canvas:active { cursor: grabbing; }
.crop-stage canvas:focus-visible { outline-offset: -3px; }
.crop-frame {
  position: absolute;
  inset: ${100 * CROP_INSET}%;
  outline: 1px solid var(--bg);
  box-shadow: 0 0 0 100vmax color-mix(in srgb, var(--ink) 60%, transparent);
  pointer-events: none;
}
.crop-frame .proof-card { background: var(--card-shade); border-radius: 0; box-shadow: none; }
.picture-crop .tool-row, .picture-crop label { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.picture-crop .tool-row { margin-top: 16px; justify-content: end; }
.picture-crop label { flex: 1 1 190px; }
.picture-crop input { flex: 1; min-width: 0; accent-color: var(--you); }
.converted-picture .tool-row { display: flex; flex-wrap: wrap; gap: 8px; }
#picture-feedback {
  position: sticky;
  top: 0;
  z-index: 1;
  max-width: 760px;
  margin-inline: auto;
  pointer-events: none;
}
#picture-feedback > p:not(:empty):not([hidden]) {
  margin: 0 0 8px;
  padding: 6px 10px;
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 4px;
}
#picture-feedback > p:empty { position: absolute; clip-path: inset(50%); margin: 0; padding: 0; border: 0; }
#picture-feedback > [data-live-problem] { margin: 0 0 8px; padding: 6px 10px; }
#replacement-picture-preview:not([hidden]) { display: flex; flex-wrap: wrap; gap: 8px; align-self: center; }
#replacement-picture-preview figure { width: 100%; }
#picture-history:not([hidden]) { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; }
#picture-history p { margin: 0; }
#picture-comparison:not([hidden]) {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  flex: 1;
  min-height: 0;
  grid-template-rows: minmax(0, 1fr);
}
#picture-comparison > figure, #picture-before, #picture-after {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  margin: 0;
}
#picture-comparison .contrast-frames { display: none; }
#picture-comparison [data-preview-part]:not([data-preview-part="standard"]) { overflow: auto; }
#picture-comparison figcaption { margin-bottom: 4px; font-size: 13px; }
.work-preview .previews, .work-preview > .note { max-width: 760px; margin-inline: auto; }
.work-preview .previews { margin-bottom: 8px; }
#work-switcher {
  inset: 80px auto auto calc(var(--side-width) + 20px);
  margin: 0;
  padding: 16px;
  width: min(340px, 94vw);
  max-height: calc(100dvh - 100px);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  color: var(--ink);
  background: var(--bg);
}
#work-switcher .works { margin: 0; }
#work-switcher ul + h2 { margin-top: 16px; }
#work-switcher li { padding: 0; }
#work-switcher a { padding: 8px; overflow-wrap: anywhere; text-decoration: none; }
#work-switcher a:hover, #work-switcher [aria-current] { background: var(--soft); }
#work-switcher [aria-current] { border-inline-start: 3px solid var(--ink); }
#work-switcher .note { display: block; font-weight: normal; }
.work-check [data-guideline-rule] > a {
  display: flex;
  align-items: center;
  min-height: var(--min-target);
  color: var(--you);
  text-decoration: underline;
}
.work-toolbar h1 button[popovertarget] {
  width: auto;
  max-width: 100%;
  min-height: var(--min-target);
  padding: 0 6px;
  font: inherit;
  text-align: start;
  overflow-wrap: anywhere;
  background: transparent;
  border: 0;
}
.work-toolbar h1 button::after {
  content: "";
  display: inline-block;
  margin: 0 4px 4px 12px;
  width: 8px;
  height: 8px;
  border: solid currentColor;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}

.work-return { padding: 10px; background: var(--soft); border-inline-start: 3px solid var(--ink); }
.work-return .reason { white-space: pre-line; }
.submission-panel { display: grid; gap: 12px; }
.submission-panel :is(p, h2, dl) { margin: 0; }
.submission-progress, .submission-metadata, .submission-metadata dl {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
}
.submission-panel :is(dl, dd) { border: 0; }
.submission-panel dt { margin: 0; }
.submission-panel dd { padding: 0; overflow-wrap: anywhere; }
.submission-metadata dl { gap: 4px 8px; }
.submission-progress h2 { font-size: 18px; }
.submission-checks > summary {
  cursor: pointer;
  align-content: center;
  min-block-size: var(--min-target);
}
.submission-panel form button { min-block-size: var(--min-target); min-inline-size: var(--min-target); }
.submission-checks > dl { display: grid; gap: 8px; padding-block: 4px; }
.submission-checks dt { font-weight: 600; }
.work-rules { list-style: none; padding: 0; margin: 0 0 12px; }
#work-automatic-rules { margin-bottom: 0; }
#work-manual-heading { margin: 10px 0 4px; font-size: 13px; }
.work-rules li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 8px;
  padding: 3px 0;
  border-bottom: 1px solid var(--line);
}
.work-rules li > p { margin: 0; }
.work-settings h2 { scroll-margin: 12px; }
.work-settings #work-editor h2 { margin-top: 12px; }
.works [aria-current="page"] { color: var(--ink); }
.works form { margin: 8px 0 0; }
.works form button:where(:not([data-slot])) { width: auto; margin: 0; }
${PREVIEW_CSS}
#preview-account-choice { display: flex; flex-wrap: wrap; gap: 0 16px; }
#preview-custom-field { flex-basis: 100%; }
.preview-switch fieldset { margin: 0 0 12px; }
#preview-custom-choice[hidden], #preview-custom-field[hidden], #preview-account-error:empty,
.preview-switch:has(input[value="custom"]:checked) .contrast-frames { display: none; }
#preview-custom-field label { margin: 0 0 4px; }
.preview-account-row { display: flex; align-items: center; gap: 8px; }
.preview-account-row #preview-account { width: auto; flex: 1; min-width: 0; }
#preview-account-count { white-space: nowrap; font-variant-numeric: tabular-nums; }
#preview-account-error { margin: 4px 0 0; }
.preview-context-options { display: flex; flex-wrap: wrap; gap: 4px 8px; }
.preview-context-options label {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  padding: 4px 8px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--bg);
  cursor: pointer;
}
.preview-context-options input { margin: 0; accent-color: var(--ink); }
.preview-context-options label:has(:checked) { border-color: var(--ink); }
#preview-zoom-choice[hidden],
[data-preview-part]:not([data-preview-part="link"]) .preview-link-caption,
[data-preview-part]:not([data-preview-part="desktop"], [data-preview-part="phone"]) .preview-face-credit,
[data-preview-part="small"][hidden] { display: none; }

#preview-card-context:has(#preview-zoom:checked) .preview-card-window {
  overflow: auto;
  padding-bottom: 24px;
}
#preview-card-context:has(#preview-zoom:checked) .preview-card-stage { width: ${pageCopyWidthPx}px; }

/* At a 1440px desktop viewport the proof page reaches its 600px card cap
   (worker/site/pages.css, body.proof). Its 375px phone layout has one
   column, with the site's phone gutter on each side. */
[data-preview-part="desktop"] .preview-card-window,
[data-preview-part="phone"] .preview-card-window {
  margin-inline: auto;
  padding: 16px var(--gutter-phone);
  border: 1px solid var(--line);
  background: var(--bg);
  overflow: auto;
}
[data-preview-part="desktop"] .preview-card-window { width: 100%; max-width: calc(600px + 2 * var(--gutter-phone) + 2px); }
[data-preview-part="desktop"] .preview-card-stage { width: 600px; }
[data-preview-part="phone"] .preview-card-window { width: 100%; max-width: calc(375px + 2px); }
[data-preview-part="phone"] .preview-card-stage { width: calc(375px - 2 * var(--gutter-phone)); }
.studio-workspace .preview-face-credit {
  margin: 12px 0 0;
  color: var(--mute);
  font-size: var(--size-small);
  line-height: var(--leading-small);
}

[data-preview-part="link"] .preview-card-window {
  display: grid;
  place-items: center;
  width: min(100%, 480px);
  aspect-ratio: ${linkPreview.widthPx} / ${linkPreview.heightPx};
  margin-inline: auto;
  overflow: hidden;
  outline: 1px solid var(--line);
  background: var(--bg);
}
[data-preview-part="link"] .preview-card-stage { width: ${100 * linkCardWidth / linkPreview.widthPx}%; }
[data-preview-part="link"] .preview-card-stage figure,
[data-preview-part="desktop"] .preview-card-stage figure,
[data-preview-part="phone"] .preview-card-stage figure { margin: 0; }
[data-preview-part]:not([data-preview-part="standard"]) .contrast-frames { display: none; }
.preview-link-caption { width: min(100%, 480px); margin: 8px auto 0; }

.preview-thumbnails { display: flex; gap: clamp(4px, (100% - 5 * 108px) / 4, 10px); overflow: auto; padding: 2px 2px 8px; margin-bottom: 12px; }
.preview-thumbnail { flex: 0 0 108px; }
.preview-thumbnails img {
  display: block;
  width: 108px; /* The 112px face picker tile, inside its 2px border (web/src/ui/style.css). */
  height: auto;
  aspect-ratio: ${card.widthUnits} / ${card.heightUnits};
  border-radius: 4px;
}
.preview-thumbnails .current-face { outline: 2px solid var(--ink); }
.preview-comment-face {
  width: 60px; /* The home page's comment cards (worker/site/pages.css). */
  aspect-ratio: ${cropUnits.width} / ${cropUnits.height};
  overflow: hidden;
  border-radius: 3px;
  position: relative;
}
.preview-comment-face .preview-band, .preview-thumbnail .preview-band { top: auto; bottom: 3px; transform: none; }
.preview-comment-face img {
  position: absolute;
  width: ${100 * card.widthUnits / cropUnits.width}%;
  height: ${100 * card.heightUnits / cropUnits.height}%;
  left: ${-100 * cropUnits.x / cropUnits.width}%;
  top: ${-100 * cropUnits.y / cropUnits.height}%;
}
#work-appearance { max-width: 760px; margin: 16px auto 0; scroll-margin: 12px; }
.appearance-options { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 6px; }
.studio-workspace .appearance-option {
  position: relative;
  min-width: 0;
  margin: 0;
  padding: 5px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--bg);
  cursor: pointer;
}
.studio-workspace .appearance-option label { margin: 0; cursor: pointer; }
.appearance-option label::after { content: ""; position: absolute; inset: 0; }
.appearance-option input {
  position: absolute;
  inset: 0 auto auto 0;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.appearance-option:has(:checked) { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); }
.appearance-option:has(:focus-visible) { outline: 2px solid var(--you); outline-offset: 2px; }
.appearance-art, .appearance-art .live-card, .appearance-name, .appearance-result, .appearance-selected { display: block; }
.appearance-name { margin-top: 5px; font-size: 13px; }
.appearance-result, .appearance-selected { font-size: 12px; }
.appearance-result { font-variant-numeric: tabular-nums; font-weight: normal; word-break: keep-all; overflow-wrap: normal; }
.appearance-option:not(:has(:checked)) .appearance-selected { visibility: hidden; }
.workspace:not(:has([name="preview"][value="owner"]:checked)) :is(.preview-owner, .appearance-owner),
.workspace:not(:has([name="preview"][value="long"]:checked)) :is(.preview-long, .appearance-long),
.workspace:has([name="preview"]:is([value="owner"], [value="long"]):checked) :is(.preview-short, .appearance-short) { display: none; }
/* The same card rules as worker/site/pages.css, checked in test/style.test.ts. */
.live-card {
${CARD_CSS}
  --shadow-card: ${tokens["--shadow-card"]};
  --mark-light-card: ${tokens["--mark-light-card"]};
  --mark-light-chip: ${tokens["--mark-light-chip"]};
  --mark-light-island: ${tokens["--mark-light-island"]};
  --font-display: ${tokens["--font-display"]};
}
:is(.live-card, #preview-contexts) .sr {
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
#work-checking { position: absolute; visibility: hidden; }
.work-check[data-checking] #work-checking { position: static; visibility: visible; }
.work-check[data-checking] :is(.check-total, [data-measured-contrast], #work-contrast > details) { display: none; }
.work-check details { margin: 6px 0 0; }
.work-check summary { cursor: pointer; }
.preview-switch figure .proof-card img { border: none; }
.live-card .logo-card-body { fill: var(--you); }
.live-card .logo-chip { fill: var(--bg); }
.live-card .logo-island-body { fill: var(--ink); stroke: var(--bg); }
#copy-registration[hidden], #work-save-retry[hidden] { display: none; }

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

/* The two editing steps share one toolbar. Only the canvas has an inspector. */
.work-toolbar:has([data-back]) { padding: 14px 24px; }
.work-identity:has([data-back]) { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }
.work-identity [data-back] { font-size: 14px; padding-right: 18px; border-right: 1px solid var(--line); }
.work-identity:has([data-back]) h1 { font-size: 20px; overflow-wrap: anywhere; }
.work-saving #work-save-error { color: var(--you); }
.canvas .work-preview .previews { max-width: none; margin: 0; }
.canvas .previews { display: flex; flex-direction: column; align-items: center; gap: 10px; }
.canvas .previews > fieldset { margin: 0; }
.canvas #preview-account-choice { order: 3; justify-content: center; font-size: 13px; }
.canvas #preview-account-choice legend { margin: 0 auto 4px; }
.canvas #preview-custom-field { max-width: 420px; }
.canvas #preview-contexts { order: 2; }
.canvas [data-preview-part="standard"]:not([hidden]) {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-self: stretch;
  min-height: 0;
  flex: 1;
}
.canvas #preview-zoom-choice:not([hidden]) {
  display: flex;
  gap: 6px;
  align-items: center;
  justify-content: center;
  order: 1;
  margin-top: 12px;
}
#zoom-level { width: 5ch; text-align: center; font-variant-numeric: tabular-nums; }
.canvas [data-preview-part="standard"] .preview-card-window {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
}
.canvas [data-preview-part="standard"] .preview-band { top: clamp(var(--mark-top, 0px), 36%, var(--mark-bottom, 100%)); }
.canvas [data-preview-part="standard"] .preview-card-stage { flex: none; width: var(--standard-width, 100%); margin: auto; }
.canvas .preview-card-stage figure { margin: 0; }
.canvas [data-preview-part]:not([data-preview-part="standard"]) { max-width: 100%; margin: auto; text-align: center; }
.canvas .preview-comment-face { margin-inline: auto; }
.canvas .preview-thumbnails { flex-wrap: wrap; justify-content: center; }
.canvas #work-editor { margin: 0; }
.canvas #work-appearance { margin: 0 0 20px; }
.canvas .appearance-options { grid-template-columns: 1fr; }
.canvas .appearance-option { display: grid; grid-template-columns: 100px 1fr; gap: 10px; align-items: center; padding: 5px; }
.canvas .appearance-art .preview-band { top: 33%; }
.canvas .appearance-art .preview-mark { padding-block: 0; }
.canvas .appearance-option:has(:checked) { border-color: var(--you); box-shadow: inset 0 0 0 1px var(--you); }
.canvas .appearance-name { display: inline; font-size: 14px; }
.canvas .appearance-selected { position: absolute; top: 12px; right: 10px; color: var(--you); }
.canvas .work-guidelines, .canvas #work-picture { border-top: 1px solid var(--line); padding-top: 16px; }
.canvas .work-check[data-checking] #work-contrast { display: none; }
.canvas #work-appearance[data-checking] .appearance-result { visibility: hidden; }
.submission { overflow: auto; padding: 32px clamp(24px, 4vw, 64px) 64px; }
.submission > div { max-width: 1240px; margin-inline: auto; }
.work-details { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: clamp(28px, 5vw, 72px); }
.work-details > figure { align-self: start; position: sticky; top: 0; }
.work-details > figure figcaption { font-weight: bold; margin: 16px 0 4px; }
.work-details h2, .work-rights h2 { font-size: 20px; }
.work-details input[type="text"] { padding: 7px 10px; }
/* Each topic keeps its description under its name, indented past the 16px box and its 8px gap; the editor lays them in columns. */
.topic { margin: 0 0 8px; }
.topic > label.check, .studio-workspace .topic > label.check { margin: 0; }
fieldset .topic > p.topic-note, .topic > p.topic-note { margin: 0 0 0 24px; }
#work-subjects { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr)); gap: 8px 18px; }
#work-subjects .problem { grid-column: 1 / -1; }
#work-subjects .topic { margin: 0; }
.work-rights { border-top: 1px solid var(--line); padding-top: 22px; line-height: 1.75; }
.work-rights ul { padding-left: 22px; }
.work-rights section.terms { max-inline-size: 42em; font-size: 1rem; }
.work-rights .terms h3 { margin: 24px 0 8px; font-size: 1em; font-weight: var(--weight-heading); }
.work-rights .terms li + li { margin-top: 8px; }
.work-rights .publication-terms {
  max-height: 40dvh; overflow: auto; margin: 0 0 24px; padding: 16px 16px 0;
  border: 1px solid var(--line); border-radius: var(--radius);
}
#work-submit-note { margin-top: 14px; color: var(--you); }
#work-confirm #work-submit { margin: 12px 0 8px; }

@container guideline-page (min-width: 20rem) and (width < 50rem) {
  .guideline-outline > ul { columns: 2; column-gap: 12px; }
  .guideline-outline > ul > li { break-inside: avoid; }
}

@container guideline-page (min-width: 50rem) {
  .guidelines {
    display: grid;
    grid-template-columns: 210px minmax(0, 1fr);
    gap: clamp(24px, 3cqi, 48px);
  }
  .desk-guidelines:has([data-resume]) .guideline-outline {
    top: var(--min-target);
    max-height: calc(100dvh - var(--min-target));
  }
  .guideline-outline {
    position: sticky;
    top: 24px;
    max-height: calc(100dvh - 48px);
    overflow-y: auto;
    border-block: 0;
    border-inline-end: 1px solid var(--line);
    margin: 0;
  }
}

@media (min-width: 760px) {
${LISTED_CSS}
  .work-page main.desk:has(.studio-workspace:not([hidden])) { padding: 0 0 0 var(--side-width); }
  main.studio-workspace { display: grid; height: 100dvh; grid-template-rows: auto minmax(0, 1fr); }
  .work-toolbar { max-height: 28dvh; overflow: auto; }
  .canvas .work-preview { display: flex; flex-direction: column; padding: 20px 24px 12px; }
  .canvas .previews { flex: none; min-height: 400px; }
  .canvas .work-settings { padding: 16px 20px; }
  .canvas .work-preview:has(.converted-picture:not([hidden])) .previews { display: none; }
  .canvas .previews:where(:has([data-preview-part="standard"]:not([hidden]))) { height: 65dvh; }
  .work-settings, .listed-details { border-top: 1px solid var(--line); }
}

@media (min-width: 1100px) {
  .canvas .previews { flex: 1; height: auto; }
  .work-settings, .listed-details { border-top: 0; }
  .appearance-options { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .studio-workspace:not([hidden]) { display: grid; height: 100dvh; grid-template-rows: auto minmax(0, 1fr); }
  .workspace { grid-template-columns: minmax(0, 1fr) clamp(338px, 26vw, 400px); grid-template-rows: minmax(0, 1fr); }
  .workspace > * { min-height: 0; overflow: auto; }
  .work-settings { border-inline-start: 1px solid var(--line); }
}

/* Standalone account forms keep the narrow column below the bar. */
body:has(.account-flow) .bar-in, main:where(:not(.desk)):has(> .account-flow) { max-width: 840px; }
main:where(:not(.desk)):has(> .account-flow) {
  position: relative;
  font-size: 14px;
  line-height: 1.65;
}
main:where(:not(.desk)):has(> .account-flow) > h1 { font-size: 24px; }
.account-flow { --button-height: 36px; }
.account-flow .note, .account-summary dt { font-size: 13px; }
.account-flow form { margin-bottom: 20px; }
.publication-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.account-flow label { margin-top: 0; }
.account-flow textarea { max-width: 520px; }
.account-flow #registration-copy-status { display: block; margin-block: 8px; }
.account-flow button:not(.link):where(:not([data-slot])) {
  width: auto;
  min-height: 36px;
  margin-top: 12px;
  padding: 0 12px;
}
.account-flow button.quiet { min-height: 32px; }
.account-flow input + .note, .account-flow [data-slot="input-group"] + .note { margin-top: 8px; }
.account-flow .note p { margin: 8px 0; }
.account-flow [tabindex]:focus-visible {
  outline: var(--focus-ring) solid var(--ink);
  outline-offset: 2px;
}
.account-summary { margin: 0 0 20px; }
.account-summary > div {
  display: grid;
  grid-template-columns: minmax(104px, 1fr) minmax(0, 3fr) auto;
  align-items: baseline;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
}
.account-summary :is(dt, dd) { margin: 0; padding: 0; border: 0; }
.account-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.account-delete-link { padding-top: 16px; border-top: 1px solid var(--line); }
@media (width < 760px) {
  body { font-size: var(--size-body-phone); }
  .bar-in, main { padding-left: var(--gutter-phone); padding-right: var(--gutter-phone); }
  h1 { font-size: var(--size-h3-phone); }
  .entry-page { font-size: var(--size-body-phone); }
  .entry-page .bar-in nav { margin-inline-start: 0; }
  .studio-entry { grid-template-columns: minmax(0, 1fr); gap: 24px; padding-block: 24px 48px; }
  .entry-intro { padding-block-start: 0; }
  .entry-panel { padding: 16px; }
  .desktop-only { display: none; }
  .wall [data-upload-pick] { display: none; }
  .phone-only { display: block; }
  main.desk { padding: 12px var(--gutter-phone) 48px; }
  .wall[data-upload-enhanced] { min-height: 0; }
  .desk-side:not(:popover-open) { display: none; }
  .desk-side:popover-open { --side-width: 310px; padding-top: 12px; }
  .desk:has(> .desk-side:popover-open) > :not(.desk-side) { interactivity: inert; }
  .desk-side::backdrop { background: var(--ink); opacity: 0.3; }
  .desk button.drawer-toggle {
    display: grid;
    place-items: center;
    width: var(--min-target);
    min-height: var(--min-target);
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ink);
  }
  .desk:has(> .desk-guidelines:not([hidden])) > .drawer-toggle {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: var(--radius);
  }
  .desk-guidelines .guideline-chapter [id] { scroll-margin-block-start: calc(var(--min-target) + 8px); }
  .desk-guidelines [data-resume] { margin-left: calc(var(--min-target) + 8px); }
  .desk-side .drawer-toggle { align-self: end; }
  .desk-content:has(.account-overview) > h1 { padding-top: 12px; }
  .desk .account-overview a { display: inline-flex; align-items: center; min-height: var(--min-target); }
  .wall:has(.work-upload:not([open])) header { padding-right: 0; }
  .studio-workspace { --button-height: var(--min-target); padding: 0; }
  .studio-workspace a { display: inline-flex; align-items: center; min-height: var(--min-target); min-width: var(--min-target); }
  .work-toolbar { padding: 12px 16px; }
  .submission { padding: 16px var(--gutter-phone) 48px; }
  .submission .work-details { grid-template-columns: minmax(0, 1fr); }
  .submission label.check { display: flex; align-items: center; gap: 8px; min-height: var(--min-target); }
  .submission label.check input { flex-shrink: 0; }
  #work-switcher { inset: 110px 3vw auto; max-height: calc(100dvh - 130px); }
  .listed-work .work-preview { background: var(--bg); }
  .work-settings:has(.work-return) { grid-row: 1; padding-bottom: 0; }
  .accounts h2, .accounts h3 { font-size: var(--size-body-phone); }
  .account-summary > div { grid-template-columns: minmax(0, 1fr); gap: 4px; }
  .account-flow button:not(.link):where(:not([data-slot])) { min-height: var(--min-target); }
}
`;
