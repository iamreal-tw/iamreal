// The two files of site/ that tell Static Assets how to send the others
// (wrangler.jsonc, "assets"; README.md, "Static Assets"):
//
//   site/_headers    the headers of the card proof page's files, of the
//                    style sheet and of the copy buttons' script, written here from src/headers.ts, the one
//                    place they are defined. A test log's site and a
//                    production log's differ in one header (noindex) and
//                    in the data domain the card proof page may connect to,
//                    so the file is written for one kind of proof log.
//   site/_redirects  the one address of the card proof page.
//   site/fonts/      a copy of the headings' typeface for the pages, the
//                    slices of design/fonts/web/ and their style sheet
//                    (design/fonts/README.md), byte for byte.
//   site/og-image.png
//                    a copy of the image of every page's link preview,
//                    design/screens/og-image.png (design/copy/proof-page.md,
//                    section 8), byte for byte.
//
// Both are in the repository as a test log's site needs them, the only
// environment there is: the job that uploads checks the repository out and
// runs none of its scripts, so what it uploads is what a reader of the
// repository sees. Every deploy build checks that they are the ones written
// here for the proof log of each environment (deploy-build-checks.ts,
// `checkSiteFiles`), and test/proof-files.test.ts that the local workerd
// sends what they say.
//
//   site/demo.js     the player of the demonstration on the page of hanging a
//                    proof, from src/teaching-animation.ts and demo/player.js
//                    (`demoScript`).
//   site/count.js    the counts of the visitors' pages, from
//                    protocol/src/families.ts and count/visitor.js
//                    (`countScript`).
//   site/feedback.js the form of the feedback page, from
//                    protocol/src/families.ts, protocol/src/versions.ts and
//                    feedback/form.js (`feedbackScript`).
//
// And two files of the Worker's own code: src/pages/hang-timeline.ts, its copy
// of design/motion/hang.json, which that page writes into itself; and
// src/pages/og-image-path.ts, the address of the link preview's image with
// the image's hash in it (`ogImagePathModule`).
//
// `node --experimental-strip-types scripts/site-files.ts` writes all of them again,
// after a change of src/headers.ts, of the slices or of the image.
//
// Static Assets also sends site/favicon.ico, the site's icon, which
// scripts/favicon.ts draws and this script does not touch (`FAVICON_FILE`),
// and three scripts written by hand, which it does not touch either:
// site/copy.js, the copy buttons', site/deck.js, the home page's deck of
// example cards and its row (`DECK_FILE`), and site/more.js, the button 更多 of
// the proof log page (`MORE_FILE`).
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COUNT_ID, SOURCE, VERSION, VISIT_ID_KEY } from "iamreal-protocol/counts.ts";
import { MESSAGE_MOST, SCREENSHOTS_MOST, SCREENSHOT_LONG_SIDE, SCREENSHOT_MOST_BYTES } from "../src/feedback-limits.ts";
import { ADMIN_HOSTS, ADMIN_SITE_FILE_HEADERS, EVERY_RESPONSE, VISITOR_FILE_CACHE, TEST_SITE_HEADERS, VISITOR_HEADERS, proofPageHeaders } from "../src/headers.ts";

import { faceCss } from "./face-css.ts";

const SITE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "site");

/**
 * `assets.run_worker_first` of wrangler.jsonc: the Worker runs first for
 * every path but the files' own, where Static Assets looks for a file
 * first. In the local workerd a request for one of those never runs the
 * Worker, whether the file is there or not. On Cloudflare that was seen
 * for a file that is not there, and not yet for one that is (README.md,
 * "Static Assets"). The Worker cannot send a file either way: it has no
 * binding to them.
 */
export const RUN_WORKER_FIRST: readonly string[] = ["/*", "!/copy.js", "!/count.js", "!/deck.js", "!/demo.js", "!/favicon.ico", "!/feedback.js", "!/fonts/*", "!/more.js", "!/og-image.png", "!/pages.css", "!/proof", "!/proof/*"];

/** The headings' typeface for the pages: its slices and their style sheet, in design/fonts/web/ (design/fonts/README.md). */
export const FONT_SOURCE_DIR = join(SITE_DIR, "..", "..", "design", "fonts", "web");

/**
 * The headings' typeface under site/fonts/, by its path under site/,
 * sorted: a copy of every file of design/fonts/web/, which this script
 * writes and test/font.test.ts and a deploy build check byte for byte. The
 * style sheet (`FONT_STYLE_FILE`) is one of them; pages.css imports it.
 */
export const FONT_FILES: readonly string[] = readdirSync(FONT_SOURCE_DIR).sort().map((name) => `fonts/${name}`);

/** The style sheet of the slices under site/, one @font-face each with its unicode-range: pages.css imports it. */
export const FONT_STYLE_FILE = "fonts/GenRyuMin2TW-B.css";

/** The file of design/fonts/web/ a file of `FONT_FILES` is a copy of. */
export const fontSource = (file: string): string => join(FONT_SOURCE_DIR, file.slice("fonts/".length));

/**
 * The image of every page's link preview under site/, where the pages'
 * og:image points to (src/pages/site-frame.tsx): a copy of
 * design/screens/og-image.png, which this script writes and a deploy build
 * checks byte for byte (deploy-build-checks.ts, `checkSiteFiles`).
 */
export const OG_IMAGE_FILE = "og-image.png";

/** The image OG_IMAGE_FILE is a copy of (design/screens/README.md). */
export const OG_IMAGE_SOURCE = join(SITE_DIR, "..", "..", "design", "screens", "og-image.png");

/**
 * The address the pages' og:image gives (src/pages/site-frame.tsx): the image's
 * path with the first 12 hex digits of its SHA-256 as a query. A platform
 * keeps a link preview's image by its address (#631): a new image is a new
 * address, which it fetches again. Static Assets sends the same file
 * whatever the query, without the Worker ("!/og-image.png" of
 * `RUN_WORKER_FIRST` matches the path only).
 */
export function ogImagePath(): string {
  return `/${OG_IMAGE_FILE}?v=${createHash("sha256").update(readFileSync(OG_IMAGE_SOURCE)).digest("hex").slice(0, 12)}`;
}

/** Where the Worker has it from: computed here, when the image changes, and not on each request. */
export const OG_IMAGE_PATH_FILE = join(SITE_DIR, "..", "src", "pages", "og-image-path.ts");

/**
 * The text of src/pages/og-image-path.ts: `ogImagePath` as a constant.
 * test/pages.test.ts checks that it is the one design/screens/og-image.png
 * gives, and a deploy build that the code holds no other address of the
 * image (deploy-build-checks.ts, `checkOgImagePath`).
 */
export function ogImagePathModule(): string {
  return `// Written by scripts/site-files.ts from design/screens/og-image.png: change that file and run the script, not this one.\n\n/** Where the link preview's image is, with the first 12 hex digits of its SHA-256 (scripts/site-files.ts, \`ogImagePath\`). */\nexport const OG_IMAGE_PATH = ${JSON.stringify(ogImagePath())};\n`;
}

/**
 * The player of the demonstration on the page of hanging a proof
 * (design/copy/hang.md, 示範) under site/, loaded by /hang/<short ID>: written
 * by this script from the two files of `demoScript`, and in the repository as
 * written, like the copy buttons' script. test/demo.test.ts checks that it is
 * the one those two files give.
 */
export const DEMO_FILE = "demo.js";

/** The home page's deck of example cards and its row (site/deck.js), in the repository as written. */
export const DECK_FILE = "deck.js";

/** The script of the proof log page's 更多 (site/more.js), in the repository as written. */
export const MORE_FILE = "more.js";

/** What DEMO_FILE is made of: the states of the teaching animations, which the answers of spec/vectors/ are for, and the player that draws them. */
export const DEMO_SOURCES: readonly string[] = [join(SITE_DIR, "..", "src", "teaching-animation.ts"), join(SITE_DIR, "..", "demo", "player.js")];

/**
 * The text of site/demo.js: src/teaching-animation.ts with its types taken
 * off (Node's own stripping, which puts spaces where they were), then
 * demo/player.js, in one function of their own so that nothing of them is a
 * name of the page. The lines the stripping left empty are taken out, and
 * `export`, which a script that is not a module cannot say.
 */
export function demoScript(): string {
  const [states, player] = DEMO_SOURCES.map((file) => readFileSync(file, "utf8")) as [string, string];
  const stripped = stripTypeScriptTypes(states).replace(/^export /gm, "");
  const lines = `${stripped}\n${player}`.split("\n").map((line) => line.trimEnd());
  const body = lines.filter((line, i) => line !== "" || (i > 0 && lines[i - 1] !== "")).join("\n").trim();
  return `// Written by scripts/site-files.ts from src/teaching-animation.ts and demo/player.js: change those, not this file.\n"use strict";\n(() => {\n${body}\n})();\n`;
}

/**
 * The counts of the visitors' pages (spec/counts.md; ADR-0032, ADR-0039)
 * under site/, loaded by every page the Worker makes for visitors: written
 * by this script from the two files of `COUNT_SOURCES`, and in the
 * repository as written, like the demonstration's player.
 * test/count-script.test.ts checks that it is the one those two files give.
 */
export const COUNT_FILE = "count.js";

/** What COUNT_FILE is made of besides three values of protocol/src/counts.ts: the names of the browser and the operating system, as the card proof page has them, and the script that sends the counts. */
export const COUNT_SOURCES: readonly string[] = [join(SITE_DIR, "..", "..", "protocol", "src", "families.ts"), join(SITE_DIR, "..", "count", "visitor.js")];

/**
 * The text of site/count.js: protocol/src/families.ts with its types (and
 * its one import, of types) taken off, the name of the visit ID's key and
 * the forms of an ID and of a source (protocol/src/counts.ts), then
 * count/visitor.js, in one function of their own so that nothing of them is
 * a name of the page. The lines the stripping left empty are taken out, and
 * `export`, which a script that is not a module cannot say.
 */
export function countScript(): string {
  const [families, visitor] = COUNT_SOURCES.map((file) => readFileSync(file, "utf8")) as [string, string];
  const stripped = stripTypeScriptTypes(families).replace(/^export /gm, "");
  const key = [
    "// From protocol/src/counts.ts: where the visit ID is kept in sessionStorage, and the forms of an ID and of a source.",
    `const VISIT_ID_KEY = ${JSON.stringify(VISIT_ID_KEY)};`,
    `const COUNT_ID = ${COUNT_ID.toString()};`,
    `const SOURCE = ${SOURCE.toString()};`,
  ].join("\n");
  const lines = `${stripped}\n${key}\n\n${visitor}`.split("\n").map((line) => line.trimEnd());
  const body = lines.filter((line, i) => line !== "" || (i > 0 && lines[i - 1] !== "")).join("\n").trim();
  return `// Written by scripts/site-files.ts from protocol/src/families.ts and count/visitor.js: change those, not this file.\n"use strict";\n(() => {\n${body}\n})();\n`;
}

/**
 * The form of the feedback page (design/copy/feedback.md; ADR-0041) under
 * site/, loaded by /feedback only: written by this script from the three
 * files of `FEEDBACK_SOURCES`, and in the repository as written, like the
 * counts' script. test/feedback-script.test.ts checks that it is the one
 * those files give.
 */
export const FEEDBACK_SCRIPT_FILE = "feedback.js";

/** What FEEDBACK_SCRIPT_FILE is made of besides two values: the names of the browser and the operating system and their versions, as the card proof page has them, and the form. */
export const FEEDBACK_SOURCES: readonly string[] = [
  join(SITE_DIR, "..", "..", "protocol", "src", "families.ts"),
  join(SITE_DIR, "..", "..", "protocol", "src", "versions.ts"),
  join(SITE_DIR, "..", "feedback", "form.js"),
];

/**
 * The text of site/feedback.js: protocol/src/families.ts and
 * protocol/src/versions.ts with their types and imports taken off, the form
 * of a version (protocol/src/counts.ts) and the limits of a feedback, its
 * text and its screenshots (src/feedback-limits.ts), then feedback/form.js, in one function of their own
 * so that nothing of them is a name of the page. The lines the stripping left
 * empty are taken out, and `export`, which a script that is not a module
 * cannot say.
 */
export function feedbackScript(): string {
  const [families, versions, form] = FEEDBACK_SOURCES.map((file) => readFileSync(file, "utf8")) as [string, string, string];
  const strip = (ts: string): string => stripTypeScriptTypes(ts).replace(/^export /gm, "").replace(/^import [^;]*;$/gm, "");
  const values = [
    "// From protocol/src/counts.ts and src/feedback-limits.ts: the form of a version; the longest text, in characters; the most screenshots, the largest, in bytes, and the longest side of one, in pixels.",
    `const VERSION = ${VERSION.toString()};`,
    `const MESSAGE_MOST = ${MESSAGE_MOST};`,
    `const SCREENSHOTS_MOST = ${SCREENSHOTS_MOST};`,
    `const SCREENSHOT_MOST_BYTES = ${SCREENSHOT_MOST_BYTES};`,
    `const SCREENSHOT_LONG_SIDE = ${SCREENSHOT_LONG_SIDE};`,
  ].join("\n");
  const lines = `${strip(families)}\n${strip(versions)}\n${values}\n\n${form}`.split("\n").map((line) => line.trimEnd());
  const body = lines.filter((line, i) => line !== "" || (i > 0 && lines[i - 1] !== "")).join("\n").trim();
  return `// Written by scripts/site-files.ts from protocol/src/families.ts, protocol/src/versions.ts and feedback/form.js: change those, not this file.\n"use strict";\n(() => {\n${body}\n})();\n`;
}

/** The timeline the demonstration plays: design/motion/hang.json (design/motion/README.md). */
export const HANG_TIMELINE_SOURCE = join(SITE_DIR, "..", "..", "design", "motion", "hang.json");

/** Where the Worker has it from: its code imports nothing outside worker/ and protocol/, so this script writes it a copy. */
export const HANG_TIMELINE_FILE = join(SITE_DIR, "..", "src", "pages", "hang-timeline.ts");

/**
 * The text of src/pages/hang-timeline.ts: design/motion/hang.json as one
 * line of JSON, which the page of hanging a proof writes into itself as data
 * (src/pages/hang.tsx). test/demo.test.ts checks that it is that file's.
 */
export function hangTimelineModule(): string {
  const json = JSON.stringify(JSON.parse(readFileSync(HANG_TIMELINE_SOURCE, "utf8")));
  return `// Written by scripts/site-files.ts from design/motion/hang.json: change that file, not this one.\n\n/** design/motion/hang.json, as one line of JSON. */\nexport const HANG_TIMELINE_JSON = ${JSON.stringify(json)};\n`;
}

/**
 * The site's icon under site/, at the address a browser or a link preview
 * asks for by itself, and the one every page links to (src/pages/layout.ts,
 * #356): the mark, drawn by scripts/favicon.ts. Committed as it is, like
 * pages.css and copy.js; a deploy build checks it is the one of HEAD.
 */
export const FAVICON_FILE = "favicon.ico";

/**
 * Every file of site/ a deploy uploads besides the card proof page's, by
 * its path under site/, sorted: the copy buttons' script, the visitors' counts, the demonstration's player, the icon, the feedback page's form, the typeface, the proof log page's script, the
 * link preview's image, the style sheet and the two files of rules. The page's files are under site/proof/, which
 * is not in the repository (.gitignore): a deploy builds them there
 * (deploy.ts, `buildSite`) and checks what the directory then holds
 * (proof-page.ts).
 */
export const SITE_FILES: readonly string[] = ["_headers", "_redirects", "copy.js", COUNT_FILE, DECK_FILE, DEMO_FILE, FAVICON_FILE, FEEDBACK_SCRIPT_FILE, ...FONT_FILES, MORE_FILE, OG_IMAGE_FILE, "pages.css"];

/** Which proof log a site is of (wrangler.jsonc, `PROOF_LOG_KIND`). */
export type ProofLogKind = "test" | "production";

const block = (path: string, headers: Readonly<Record<string, string>>, more: readonly string[] = []): string =>
  [path, ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`), ...more.map((line) => `  ${line}`)].join("\n");

/** The headers of the visitors' files, the style sheet, the script, the icon, the typeface and the image: the pages' (`VISITOR_HEADERS`), asked for again by their ETag each time. */
const visitorFile = (path: string, every: Readonly<Record<string, string>>): string => block(path, { ...VISITOR_HEADERS, ...every }, ["! Cache-Control", `Cache-Control: ${VISITOR_FILE_CACHE}`]);

/**
 * The text of site/_headers for a site of that kind of proof log.
 *
 * - /proof and everything under it: the card proof page's headers
 *   (`proofPageHeaders`, with the data domain of that kind of proof log). In the local workerd a rule matches whether or
 *   not there is a file, so a 404, a redirect and a 405 under /proof have
 *   them too. On Cloudflare the 404 and the redirect were seen to; the
 *   405 needs a file to be there (README.md, "Static Assets").
 * - /pages.css, /copy.js, /count.js, /deck.js, /demo.js, /favicon.ico, /feedback.js, /fonts/*, /more.js and /og-image.png: the visitors' pages' headers
 *   (`VISITOR_HEADERS`), and `VISITOR_FILE_CACHE` in place of the
 *   Cache-Control Static Assets sends by itself (taken off with "!", then
 *   set: two values would be joined). The script's policy has no
 *   script-src: it is the page that loads it whose policy says what runs.
 * - Both: `EVERY_RESPONSE`, and on a test log's site `TEST_SITE_HEADERS`.
 * - Every file, asked for on that kind's admin domain (`ADMIN_HOSTS`):
 *   `ADMIN_SITE_FILE_HEADERS` as well. A rule of a whole URL matches only on
 *   its host; a second policy is sent beside the file's own, and a browser
 *   keeps to both.
 */
export function siteHeaders(kind: ProofLogKind): string {
  const every = { ...EVERY_RESPONSE, ...(kind === "test" ? TEST_SITE_HEADERS : {}) };
  const proof = { ...proofPageHeaders(kind), ...every };
  return `${[
    `# The headers Static Assets sends with the files of this directory, for a ${kind} log's site.`,
    "# Written by scripts/site-files.ts from src/headers.ts: change them there, not here.",
    "",
    block("/proof", proof),
    "",
    block("/proof/*", proof),
    "",
    visitorFile("/pages.css", every),
    "",
    visitorFile("/copy.js", every),
    "",
    visitorFile(`/${COUNT_FILE}`, every),
    "",
    visitorFile(`/${DECK_FILE}`, every),
    "",
    visitorFile(`/${DEMO_FILE}`, every),
    "",
    visitorFile(`/${FAVICON_FILE}`, every),
    "",
    visitorFile(`/${FEEDBACK_SCRIPT_FILE}`, every),
    "",
    visitorFile("/fonts/*", every),
    "",
    visitorFile(`/${MORE_FILE}`, every),
    "",
    visitorFile(`/${OG_IMAGE_FILE}`, every),
    "",
    block(`https://${ADMIN_HOSTS[kind]}/*`, ADMIN_SITE_FILE_HEADERS),
  ].join("\n")}\n`;
}

/**
 * The text of site/_redirects: /proof is the build's index.html, sent at
 * that address (200); the two other addresses it could have are redirected
 * to it, as the Go backend did. The help page the card proof page had is
 * gone (#292): its address goes to the site's page of what a card proof
 * needs, /prepare, where the Android and iOS apps' links to it land until
 * they change. Every other file is at its own path and nowhere else
 * ("html_handling": "none").
 */
export const SITE_REDIRECTS = `# The card proof page is at /proof and nowhere else (scripts/site-files.ts).
/proof /proof/index.html 200
/proof/ /proof 301
/proof/index.html /proof 301
/proof/help.html /prepare 301
`;

/** Replace the generated section of the handwritten site style sheet. */
export function siteCardCss(sheet: string): string {
  const block = /(?<=\/\* Card properties generated by scripts\/site-files\.ts\. \*\/\n)[\s\S]*?(?=  \/\* End generated card properties\. \*\/)/g;
  if ([...sheet.matchAll(block)].length !== 1) throw new Error("Expected one generated card properties block in pages.css");
  return sheet.replace(block, () => `${faceCss()}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pagesCss = join(SITE_DIR, "pages.css");
  writeFileSync(pagesCss, siteCardCss(readFileSync(pagesCss, "utf8")));
  writeFileSync(join(SITE_DIR, "_headers"), siteHeaders("test"));
  writeFileSync(join(SITE_DIR, "_redirects"), SITE_REDIRECTS);
  rmSync(join(SITE_DIR, "fonts"), { recursive: true, force: true });
  mkdirSync(join(SITE_DIR, "fonts"));
  for (const file of FONT_FILES) copyFileSync(fontSource(file), join(SITE_DIR, file));
  copyFileSync(OG_IMAGE_SOURCE, join(SITE_DIR, OG_IMAGE_FILE));
  writeFileSync(join(SITE_DIR, DEMO_FILE), demoScript());
  writeFileSync(join(SITE_DIR, COUNT_FILE), countScript());
  writeFileSync(join(SITE_DIR, FEEDBACK_SCRIPT_FILE), feedbackScript());
  writeFileSync(HANG_TIMELINE_FILE, hangTimelineModule());
  writeFileSync(OG_IMAGE_PATH_FILE, ogImagePathModule());
  console.log(`Wrote _headers, _redirects, ${DEMO_FILE}, ${COUNT_FILE}, ${FEEDBACK_SCRIPT_FILE}, fonts/ and ${OG_IMAGE_FILE} in ${SITE_DIR}, for a test log's site, and ${HANG_TIMELINE_FILE} and ${OG_IMAGE_PATH_FILE}.`);
}
