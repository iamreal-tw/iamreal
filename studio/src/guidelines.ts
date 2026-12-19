// The public guidelines (design/face-guidelines.md). The source uses headings,
// paragraphs, lists, a specs table, figures, and links. A block or list item
// may start with the stable IDs that returned works and other pages link to.
import contract from "../../design/face-contract.json" with { type: "json" };
import { THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH } from "../../worker/src/face-list.ts";
import { Html, html } from "../../worker/src/pages/html.ts";
import { IMAGE_HEIGHT, IMAGE_WIDTH } from "../../worker/src/pages/card-image.ts";
import { GUIDELINES } from "./guidelines-assets.ts";
import { LAYERS_ALT, LAYERS_SIZE, MINI_CARD_SIZE } from "./guidelines-figures.ts";

const [heading, ...lines] = GUIDELINES.split("\n");
export const GUIDELINES_TITLE = heading!.slice(2);
const chapterHeading = /^## \{#([a-z-]+)\} (.+)$/;
const subheading = /^### \{#([a-z-]+)\} (.+)$/;
const anchors = /^(?:\{#[a-z-]+\} )+/;
const rule = /^(\d+)\. \{#([a-z-]+)\} \*\*([^*]+)。\*\* (.+)$/;
const figure = /^!\[([^\]]+)\]\((\/guidelines\/[a-z-]+\.(?:png|svg)(?:\?artwork=[a-z0-9-]+)?)\)$/;
const templatePsd = "https://github.com/iamreal-tw/iamreal/raw/main/design/face-template/face-template.psd";

type RuleId = keyof typeof contract.rules;

/** Names for the rules outside the numbered list, as returns and the checks beside a work cite them (design/copy/studio.md, 退回時引用的規範). */
const UNNUMBERED_TITLES: Partial<Record<RuleId, string>> = {
  "account-neutrality": "配上任何帳號都適用",
  "wording": "圖上的文字和用語",
  "public-names": "作品名稱",
  "text-shade": "字後面的漸層",
  "text-contrast": "字讀得清楚",
  "mark-visibility": "logo 看得清楚",
  "canvas": "畫布",
  "artwork-only": "圖檔只放底圖",
  "png-file": "圖檔格式、尺寸和容量",
  "submission-conduct": "投稿的方式",
};

const numbered = new Map(lines.flatMap((line) => {
  const match = rule.exec(line);
  return match === null ? [] : [[match[2]!, { number: Number(match[1]), title: match[3]! }] as const];
}));
const sourceIds = lines.flatMap((line) => line.startsWith("#") ? []
  : [...(/^(?:- |\d+\. )?((?:\{#[a-z-]+\} )+)/.exec(line)?.[1] ?? "").matchAll(/[a-z-]+/g)].map(([id]) => id));
if (sourceIds.join() !== Object.keys(contract.rules).join()) throw new Error("Guideline anchors must match the face contract");

/** What is checked or reviewed, in the order and with the anchors of the public page. `number` is null outside the numbered list. */
export const GUIDELINE_RULES = Object.entries(contract.rules).flatMap(([id, type]) => {
  if (type === "recommendation") return [];
  const title = numbered.get(id)?.title ?? UNNUMBERED_TITLES[id as RuleId];
  if (title === undefined) throw new Error(`Missing guideline title: ${id}`);
  return [{ id, type, title, number: numbered.get(id)?.number ?? null }];
});

// Maintainers can also judge the two contrast rules by eye.
const contrastRuleIds = new Set<string>(Object.values(contract.listingRefusals.contrast));
export const RETURN_RULES = GUIDELINE_RULES.filter(({ id, type }) => type !== "automatic" || contrastRuleIds.has(id));

function inlineCopy(line: string): Html {
  const pieces: Html[] = [];
  let start = 0;
  for (const match of line.matchAll(/\*\*([^*]+)\*\*|\[([^\]]+)\]\((https:\/\/github\.com\/iamreal-tw\/iamreal\/[^\s)]+|face-template\/[a-z.-]+|\/(?:trial#guidelines)?)\)/g)) {
    const [markup, emphasis, label, url] = match;
    pieces.push(html`${line.slice(start, match.index)}`);
    if (emphasis !== undefined) {
      pieces.push(html`<strong>${emphasis}</strong>`);
    } else if (url?.startsWith("face-template/")) {
      const file = url.slice("face-template/".length);
      pieces.push(html`<a href="${new URL(file, templatePsd).href}" class="guideline-download">${label!}</a>`);
    } else {
      pieces.push(html`<a href="${url!}">${label!}</a>`);
    }
    start = match.index + markup.length;
  }
  pieces.push(html`${line.slice(start)}`);
  return new Html(pieces.map((piece) => piece.text).join(""));
}

function renderTable(rows: string[]): Html {
  const [head, , ...body] = rows.map((row) => row.slice(1, -1).split("|").map((cell) => cell.trim()));
  return html`<table class="guideline-specs">
  <thead><tr>${head!.map((cell) => html`<th scope="col">${cell}</th>`)}</tr></thead>
  <tbody>${body.map(([item, spec]) => html`<tr><th scope="row">${item!}</th><td>${spec!}</td></tr>`)}</tbody>
</table>`;
}

function pictureSize(path: string): readonly [number, number] {
  if (path === "/guidelines/layers.svg") return LAYERS_SIZE;
  if (path === "/guidelines/mini-card.svg") return MINI_CARD_SIZE;
  return path.includes("?artwork=") ? [THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT] : [IMAGE_WIDTH, IMAGE_HEIGHT];
}

/** The example artwork that stands for the reader's own work among the thumbnails. */
const ownThumbnail = "/guidelines/lily.png?artwork=lily";

/** One picture, or a row of them. A last line that is no picture is the caption of the whole row. Bare artwork is shown at the size of the face picker's thumbnails. */
function renderExamples(rows: string[]): Html {
  const shared = figure.test(rows.at(-1)!) ? null : rows.at(-1)!;
  const pictures = (shared === null ? rows : rows.slice(0, -1)).map((row) => {
    const [, caption, path] = figure.exec(row)!;
    const [width, height] = pictureSize(path!);
    return html`<figure><img src="${path!}" alt="${path === "/guidelines/layers.svg" ? LAYERS_ALT : ""}" width="${width}" height="${height}" loading="lazy"${path === ownThumbnail ? html` class="current-face"` : ""}><figcaption>${caption!}</figcaption></figure>`;
  });
  const thumbnails = rows[0]!.includes("?artwork=");
  const row = html`<div class="guideline-examples${thumbnails ? " guideline-thumbnails" : ""}">${pictures}</div>`;
  return shared === null ? row : html`<figure class="guideline-comparison">${row}<figcaption>${shared}</figcaption></figure>`;
}

/** The attributes and leading markers of the stable IDs a block or list item starts with, and the words after them. */
function anchored(source: string): { attributes: Html; content: Html } {
  const marker = anchors.exec(source)?.[0] ?? "";
  const [id, ...others] = [...marker.matchAll(/[a-z-]+/g)].map(([name]) => name);
  return {
    attributes: id === undefined ? html`` : html` id="${id}" tabindex="-1"`,
    content: html`${others.map((other) => html`<span id="${other}" tabindex="-1"></span>`)}${inlineCopy(source.slice(marker.length))}`,
  };
}

const listItem = (source: string): Html => {
  const { attributes, content } = anchored(source);
  return html`<li${attributes}>${content}</li>`;
};

function renderBlock(block: string): Html {
  const rows = block.split("\n");
  const first = rows[0]!;
  const sub = subheading.exec(first);
  if (sub !== null) return html`<h3 id="${sub[1]!}" tabindex="-1">${sub[2]!}</h3>`;
  if (first.startsWith("|")) return renderTable(rows);
  if (rows.every((row) => /^- \[[^\]]+\]\(face-template\//.test(row))) {
    return html`<ul class="guideline-downloads">${rows.map((row) => html`<li>${inlineCopy(row.slice(2))}</li>`)}</ul>`;
  }
  if (first.startsWith("- ")) return html`<ul class="guideline-list">${rows.map((row) => listItem(row.slice(2)))}</ul>`;
  if (rule.test(first)) {
    return html`<ol class="guideline-list">${rows.map((row) => {
      const [, , id, title, detail] = rule.exec(row)!;
      return html`<li id="${id!}"><a class="rule-link" href="#${id!}">${title!}。</a>${inlineCopy(detail!)}</li>`;
    })}</ol>`;
  }
  if (/^\d+\. /.test(first)) return html`<ol class="guideline-list">${rows.map((row) => listItem(row.replace(/^\d+\. /, "")))}</ol>`;
  if (figure.test(first)) return renderExamples(rows);
  const { attributes, content } = anchored(block);
  return html`<p${attributes}>${content}</p>`;
}

const [date, ...sections] = lines.join("\n").trim().split(/(?=^## )/m);
const chapters = sections.map((chapter) => {
  const [title, ...blocks] = chapter.trim().split(/\n\n+/);
  const [, id, label] = chapterHeading.exec(title!)!;
  return { id: id!, label: label!, blocks };
});

function renderChapter({ id, label, blocks }: typeof chapters[number]): Html {
  return html`<section class="guideline-chapter"><h2 id="${id}" tabindex="-1">${label}</h2>${blocks.map(renderBlock)}</section>`;
}

export const GUIDELINES_CONTENT = html`<div class="guidelines">
  <nav class="guideline-outline" aria-label="章節目錄">
    <ul>${chapters.map(({ id, label, blocks }) => {
      const subsections = blocks.flatMap((block) => {
        const match = subheading.exec(block);
        return match === null ? [] : [html`<li><a href="#${match[1]!}">${match[2]!}</a></li>`];
      });
      return html`<li><a href="#${id}">${label}</a>${subsections.length === 0 ? "" : html`<ul>${subsections}</ul>`}</li>`;
    })}</ul>
  </nav>
  <article class="guideline-content">
    <p class="guideline-date">${date!.trim()}</p>
    ${chapters.map(renderChapter)}
  </article>
</div>`;
