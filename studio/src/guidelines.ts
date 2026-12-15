// The public guidelines (design/face-guidelines.md). The source uses headings,
// paragraphs, numbered rules with stable IDs, a specs table, figures, and links.
import contract from "../../design/face-contract.json" with { type: "json" };
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH } from "../../worker/src/face-list.ts";
import { Html, html } from "../../worker/src/pages/html.ts";
import { IMAGE_HEIGHT, IMAGE_WIDTH } from "../../worker/src/pages/card-image.ts";
import { GUIDELINES } from "./guidelines-assets.ts";
import { page } from "./pages.ts";
import type { StudioSetting } from "./setting.ts";

const [heading, ...lines] = GUIDELINES.split("\n");
const title = heading!.slice(2);
const chapterHeading = /^## \{#([a-z-]+)\} (.+)$/;
const subheading = /^### (?:\{#([a-z-]+)\} )?(.+)$/;
const rule = /^(\d+)\. \{#([a-z-]+)\} ([^。]+)。(.*)$/;
const figure = /^!\[([^\]]+)\]\((\/guidelines\/[a-z-]+\.(png|svg)(?:\?artwork=[a-z-]+(?:#comment-card)?)?)\)$/;
const templateDirectory = "https://github.com/iamreal-tw/iamreal/raw/main/design/face-template/";

/** Returned works use the same order and anchors as the public page. */
export const GUIDELINE_RULES = lines.flatMap((line) => {
  const match = rule.exec(line);
  if (match === null) return [];
  const id = match[2]!;
  if (!Object.hasOwn(contract.rules, id)) throw new Error(`Unknown guideline: ${id}`);
  return [{ id, type: contract.rules[id as keyof typeof contract.rules], title: match[3]!, detail: match[4]!, number: Number(match[1]) }];
});
const rulesById = new Map(GUIDELINE_RULES.map((entry) => [entry.id, entry]));
if (rulesById.size !== GUIDELINE_RULES.length || rulesById.size !== Object.keys(contract.rules).length) {
  throw new Error("Guideline anchors must match the face contract");
}

// Maintainers can also judge the two contrast rules by eye.
const contrastRuleIds = new Set<string>(Object.values(contract.listingRefusals.contrast));
export const RETURN_RULES = GUIDELINE_RULES.filter(({ id, type }) =>
  type === "manual" || (type === "automatic" && contrastRuleIds.has(id)),
);

function inlineCopy(line: string): Html {
  const pieces: Html[] = [];
  let start = 0;
  for (const match of line.matchAll(/\*\*([^*]+)\*\*|\[([^\]]+)\]\((https:\/\/github\.com\/iamreal-tw\/iamreal\/[^\s)]+|face-template\/[a-z.-]+|https:\/\/studio\.iamreal\.tw\/trial#guidelines)\)/g)) {
    const [markup, emphasis, label, url] = match;
    pieces.push(html`${line.slice(start, match.index)}`);
    if (emphasis !== undefined) {
      pieces.push(html`<strong>${emphasis}</strong>`);
    } else if (url?.startsWith("face-template/")) {
      const file = url.slice("face-template/".length);
      pieces.push(html`<a href="${new URL(file, templateDirectory).href}" class="guideline-download">${label!}</a>`);
    } else if (url === "https://studio.iamreal.tw/trial#guidelines") {
      pieces.push(html`<a href="/trial#guidelines">${label!}</a>`);
    } else {
      pieces.push(html`<a href="${url!}">${label!}</a>`);
    }
    start = match.index + markup.length;
  }
  pieces.push(html`${line.slice(start)}`);
  return new Html(pieces.map((piece) => piece.text).join(""));
}

function renderTable(rows: string[]): Html {
  const cells = rows.map((row) => row.slice(1, -1).split("|").map((cell) => cell.trim()));
  const [head, , ...body] = cells;
  // The specs table labels each row; the examples table pairs two equal columns.
  const labelled = head![0] === "項目";
  return html`<table class="${labelled ? "guideline-specs" : "guideline-specs guideline-pairs"}">
  <thead><tr>${head!.map((cell) => html`<th scope="col">${cell}</th>`)}</tr></thead>
  <tbody>${body.map(([first, second]) => labelled
    ? html`<tr><th scope="row">${first!}</th><td>${second!}</td></tr>`
    : html`<tr><td>${first!}</td><td>${second!}</td></tr>`)}</tbody>
</table>`;
}

function renderExamples(rows: string[], eager: boolean): Html {
  return html`<div class="guideline-examples">${rows.map((row) => {
    const [, caption, path, extension] = figure.exec(row)!;
    const artwork = path!.includes("?artwork=");
    const crop = path!.endsWith("#comment-card");
    const [width, height] = artwork ? [PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT]
      : extension === "png" ? [IMAGE_WIDTH, IMAGE_HEIGHT] : [contract.card.widthUnits, contract.card.heightUnits];
    const image = html`<img src="${path!}" alt="" width="${width}" height="${height}" loading="${eager ? "eager" : "lazy"}">`;
    return html`<figure>${crop ? html`<div class="guideline-comment-crop">${image}</div>` : image}<figcaption>${caption!}</figcaption></figure>`;
  })}</div>`;
}

function renderBlock(block: string): Html {
  const rows = block.split("\n");
  const first = rows[0]!;
  const sub = subheading.exec(first);
  if (sub !== null) {
    const [, id, name] = sub;
    return html`<h3${id === undefined ? "" : html` id="${id}" tabindex="-1"`}>${name!}</h3>`;
  }
  if (first.startsWith("|")) return renderTable(rows);
  if (first.startsWith("- [")) {
    return html`<ul class="guideline-downloads">${rows.map((row) => html`<li>${inlineCopy(row.slice(2))}</li>`)}</ul>`;
  }
  if (rule.test(first)) {
    const entries = rows.map((line) => rulesById.get(rule.exec(line)![2]!)!);
    const start = entries[0]!.number;
    return html`<ol class="guideline-rules"${start === 1 ? "" : html` start="${start}"`}>${entries.map(({ id, type, title, detail }) =>
      html`<li id="${id}" data-rule-type="${type}"><a class="rule-link" href="#${id}">${title}。</a>${inlineCopy(detail)}</li>`)}</ol>`;
  }
  if (figure.test(first)) return renderExamples(rows, false);
  return html`<p>${inlineCopy(block)}</p>`;
}

const [date, ...sections] = lines.join("\n").trim().split(/(?=^## )/m);
const chapters = sections.map((chapter) => {
  const [title, ...blocks] = chapter.trim().split(/\n\n+/);
  const [, id, label] = chapterHeading.exec(title!)!;
  return { id: id!, label: label!, blocks };
});

function renderChapter({ id, label, blocks }: typeof chapters[number]): Html {
  const heading = html`<h2 id="${id}" tabindex="-1">${label}</h2>`;
  const lastBlock = blocks.at(-1)?.split("\n");
  if (id === "quick-start" && lastBlock !== undefined && figure.test(lastBlock[0]!)) {
    return html`<section class="guideline-chapter guideline-quick-start">
      <div>${heading}${blocks.slice(0, -1).map(renderBlock)}</div>
      ${renderExamples(lastBlock, true)}
    </section>`;
  }
  return html`<section class="guideline-chapter">${heading}${blocks.map(renderBlock)}</section>`;
}

const body = html`<div class="guidelines">
  <nav class="guideline-outline" aria-label="章節目錄">
    <ul>${chapters.map(({ id, label, blocks }) => {
      const subsections = blocks.flatMap((block) => {
        const match = subheading.exec(block);
        return match?.[1] === undefined ? [] : [html`<li><a href="#${match[1]}">${match[2]!}</a></li>`];
      });
      return html`<li><a href="#${id}">${label}</a>${subsections.length === 0 ? "" : html`<ul>${subsections}</ul>`}</li>`;
    })}</ul>
  </nav>
  <article class="guideline-content">
    <p class="guideline-date">${date!.trim()}</p>
    ${chapters.map(renderChapter)}
  </article>
</div>`;

export const guidelinesPage = (setting: StudioSetting, indexable: boolean): string => page(setting, title, body, { indexable, trialFrom: "guidelines" });

const { widthUnits: sketchWidth, heightUnits: sketchHeight, cornerRadiusWidthPercent } = contract.card;
const sketchRadius = Math.round(sketchWidth * cornerRadiusWidthPercent / 100);
const sketchOutline = `<rect x="1" y="1" width="${sketchWidth - 2}" height="${sketchHeight - 2}" rx="${sketchRadius}" fill="none" stroke="#1A1A1A" stroke-width="2"/>`;
const sketch = (art: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sketchWidth} ${sketchHeight}"><rect width="${sketchWidth}" height="${sketchHeight}" rx="${sketchRadius}" fill="#E2E2E2"/><svg width="${sketchWidth}" height="${sketchHeight}" viewBox="0 0 856 540" preserveAspectRatio="none">${art}</svg>${sketchOutline}</svg>`;

export const LOW_CONTRAST = sketch('<path d="M1 300h854v203a36 36 0 0 1-36 36H37a36 36 0 0 1-36-36Z" fill="#F6F7F7"/><path d="M48 413h322v12H48zm0 32h420v12H48zm0 34h208v28H48z" fill="#FFF"/>');
export const ASSURANCE = sketch('<path d="M428 106c53 31 92 39 132 45v100c0 76-45 128-132 175-87-47-132-99-132-175V151c40-6 79-14 132-45Z" fill="#F6F7F7" stroke="#1A1A1A" stroke-width="4"/>');
