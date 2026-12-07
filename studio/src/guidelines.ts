// The public guidelines (design/face-guidelines.md). The source uses headings,
// paragraphs, numbered rules with stable IDs, figures, and links.
import contract from "../../design/face-contract.json" with { type: "json" };
import { Html, html } from "../../worker/src/pages/html.ts";
import { IMAGE_HEIGHT, IMAGE_WIDTH } from "../../worker/src/pages/card-image.ts";
import { GUIDELINES } from "./guidelines-assets.ts";
import { page } from "./pages.ts";
import type { StudioSetting } from "./setting.ts";

const [heading, ...lines] = GUIDELINES.split("\n");
const title = heading!.slice(2);
const rule = /^\d+\. \{#([a-z-]+)\} ([^。]+)。(.*)$/;
const figure = /^!\[([^\]]+)\]\((\/guidelines\/[a-z-]+\.(png|svg))\)$/;

/** Returned works use the same order and anchors as the public page. */
export const GUIDELINE_RULES = lines.flatMap((line) => {
  const match = rule.exec(line);
  if (match === null) return [];
  const id = match[1]!;
  if (!Object.hasOwn(contract.rules, id)) throw new Error(`Unknown guideline: ${id}`);
  return [{ id, type: contract.rules[id as keyof typeof contract.rules], title: match[2]!, detail: match[3]! }];
}).map((entry, index) => ({ ...entry, number: index + 1 }));
const rulesById = new Map(GUIDELINE_RULES.map((entry) => [entry.id, entry]));
if (rulesById.size !== GUIDELINE_RULES.length || rulesById.size !== Object.keys(contract.rules).length) {
  throw new Error("Guideline anchors must match the face contract");
}

// Keep the existing return choices until #1236 defines the new choices.
const returnRuleIds = new Set(["canvas", "text-contrast", "mark-visibility", "impersonation", "implied-assurance", "targeted-attacks"]);
export const RETURN_RULES = GUIDELINE_RULES.filter(({ id }) => returnRuleIds.has(id));

function inlineCopy(line: string): Html {
  const pieces: Html[] = [];
  let start = 0;
  for (const match of line.matchAll(/\*\*([^*]+)\*\*|\[([^\]]+)\]\((https:\/\/github\.com\/iamreal-tw\/iamreal\/[^\s)]+)\)/g)) {
    const [markup, emphasis, label, url] = match;
    pieces.push(html`${line.slice(start, match.index)}`);
    if (emphasis !== undefined) {
      pieces.push(html`<strong>${emphasis}</strong>`);
    } else {
      const style = markup === line ? html` class="guideline-download"` : "";
      pieces.push(html`<a href="${url!}"${style}>${label!}</a>`);
    }
    start = match.index + markup.length;
  }
  pieces.push(html`${line.slice(start)}`);
  return new Html(pieces.map((piece) => piece.text).join(""));
}

function render(): Html {
  return html`${lines.join("\n").trim().split(/\n\n+/).map((block) => {
    if (block.startsWith("## ")) return html`<h2>${block.slice(3)}</h2>`;
    if (rule.test(block.split("\n")[0]!)) {
      const entries = block.split("\n").map((line) => rulesById.get(rule.exec(line)![1]!)!);
      const start = entries[0]!.number;
      return html`<ol class="guideline-rules"${start === 1 ? "" : html` start="${start}"`}>${entries.map(({ id, type, title, detail }) =>
        html`<li id="${id}" data-rule-type="${type}"><a class="rule-link" href="#${id}">${title}。</a>${inlineCopy(detail)}</li>`)}</ol>`;
    }
    if (figure.test(block.split("\n")[0]!)) {
      return html`<div class="guideline-examples">${block.split("\n").map((line) => {
        const [, caption, path, extension] = figure.exec(line)!;
        const [width, height] = extension === "png" ? [IMAGE_WIDTH, IMAGE_HEIGHT] : [contract.card.widthUnits, contract.card.heightUnits];
        return html`<figure><img src="${path!}" alt="" width="${width}" height="${height}" loading="lazy"><figcaption>${caption!}</figcaption></figure>`;
      })}</div>`;
    }
    return html`<p>${inlineCopy(block)}</p>`;
  })}`;
}

const body = render();

export const guidelinesPage = (setting: StudioSetting, indexable: boolean): string => page(setting, title, body, { indexable });

const { widthUnits: sketchWidth, heightUnits: sketchHeight, cornerRadiusWidthPercent } = contract.card;
const sketchRadius = Math.round(sketchWidth * cornerRadiusWidthPercent / 100);
const sketchOutline = `<rect x="1" y="1" width="${sketchWidth - 2}" height="${sketchHeight - 2}" rx="${sketchRadius}" fill="none" stroke="#1A1A1A" stroke-width="2"/>`;
const sketch = (art: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sketchWidth} ${sketchHeight}"><rect width="${sketchWidth}" height="${sketchHeight}" rx="${sketchRadius}" fill="#E2E2E2"/><svg width="${sketchWidth}" height="${sketchHeight}" viewBox="0 0 856 540" preserveAspectRatio="none">${art}</svg>${sketchOutline}</svg>`;

export const LOW_CONTRAST = sketch('<path d="M1 300h854v203a36 36 0 0 1-36 36H37a36 36 0 0 1-36-36Z" fill="#F6F7F7"/><path d="M48 413h322v12H48zm0 32h420v12H48zm0 34h208v28H48z" fill="#FFF"/>');
export const ASSURANCE = sketch('<path d="M428 106c53 31 92 39 132 45v100c0 76-45 128-132 175-87-47-132-99-132-175V151c40-6 79-14 132-45Z" fill="#F6F7F7" stroke="#1A1A1A" stroke-width="4"/>');
