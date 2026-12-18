// The two drawings of the public guidelines (guidelines.ts). Their words are
// in design/copy/studio.md (卡面設計規範的示意圖). They are loaded as images,
// so they bring no fonts of their own.
import contract from "../../design/face-contract.json" with { type: "json" };
import tokens from "../../design/tokens.json" with { type: "json" };
import { TOKENS } from "../../worker/src/pages/card-image.ts";
import { ISLAND_PATH, LOGO_DRAWING } from "../../worker/src/pages/logo.ts";

const INK = TOKENS["--ink"];
const MUTE = tokens["--mute"];
const FRAME = tokens["--frame"];
const LINE = tokens["--line"];
const DOT = TOKENS["--dot"];
const FONT = `font-family="'PingFang TC','Noto Sans TC','Noto Sans CJK TC','Microsoft JhengHei',sans-serif"`;

/** The card's proportions, in the drawings' units. */
const FACE_WIDTH = 240;
const FACE_HEIGHT = Math.round(FACE_WIDTH * contract.card.heightUnits / contract.card.widthUnits);
const CORNER = Math.round(FACE_WIDTH * contract.card.cornerRadiusWidthPercent / 100);
/** A made-up face: a sky, a sun and two ridges. */
const ART = `<rect width="240" height="151" fill="#D9ECEA"/><circle cx="188" cy="40" r="15" fill="#FFF"/><path d="M0 151V98L58 62l50 30 52-40 80 52v47Z" fill="#8DB8BB"/><path d="M0 151v-27l70-24 80 28 90-16v39Z" fill="#4C858D"/>`;

const { view, turn, card, chip, island } = LOGO_DRAWING;
const box = ({ x, y, width, height, radius }: typeof card | typeof chip, fill: string): string =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}"/>`;
const logo = (x: number, y: number, size: number): string =>
  `<g transform="translate(${x} ${y}) scale(${size / view})"><g transform="rotate(${turn.degrees} ${turn.x} ${turn.y})">${box(card, TOKENS["--you"])}${box(chip, TOKENS["--bg"])}</g><path d="${ISLAND_PATH}" transform="translate(${island.x} ${island.y}) scale(${island.scale})" fill="${INK}"/></g>`;

/** One sheet of the stack, its top corner `top` down the drawing, seen from above at an angle. */
const sheet = (top: number, inner: string): string =>
  `<g transform="matrix(.546 .24 -.546 .24 107 ${top})"><g clip-path="url(#card)">${inner}</g><rect width="${FACE_WIDTH}" height="${FACE_HEIGHT}" rx="${CORNER}" fill="none" stroke="${INK}" stroke-width="2"/></g>`;
const label = (y: number, name: string, note: string): string =>
  `<path d="M238 ${y}h20" stroke="${FRAME}"/><text x="264" y="${y - 1}" font-size="15" font-weight="700" fill="${INK}">${name}</text><text x="264" y="${y + 17}" font-size="12" fill="${MUTE}">${note}</text>`;
const bar = (x: number, y: number, width: number, height: number, fill: string): string =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${height / 2}" fill="${fill}"/>`;

const LAYER_WORDS = [
  ["字和 logo", "「示意」圖層組，匯出前關閉"],
  ["漸層", "「示意」圖層組，匯出前關閉"],
  ["你的底圖", "只匯出這一層"],
] as const;
/** For screen readers: the caption does not say which layers to turn off. */
export const LAYERS_ALT = LAYER_WORDS.map(([name, note]) => `${name}：${note}。`).join("");
export const LAYERS_SIZE = [428, 244] as const;
/** The template's layers, in the PSD's order: the words and the logo, the gradient, the artwork. */
export const LAYERS = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LAYERS_SIZE.join(" ")}" ${FONT}><defs><clipPath id="card"><rect width="${FACE_WIDTH}" height="${FACE_HEIGHT}" rx="${CORNER}"/></clipPath><linearGradient id="low" x1="0" y1="1" x2=".7" y2=".2"><stop offset="0" stop-color="${contract.shade.shape.colour}" stop-opacity=".7"/><stop offset=".6" stop-color="${contract.shade.shape.colour}" stop-opacity="0"/></linearGradient><linearGradient id="top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${contract.shade.shape.colour}" stop-opacity=".4"/><stop offset=".3" stop-color="${contract.shade.shape.colour}" stop-opacity="0"/></linearGradient></defs>
<path d="M25 46v100M238 68v100M156 104v100" fill="none" stroke="${FRAME}" stroke-dasharray="2 4"/>
${sheet(136, ART)}
${sheet(73, `<rect width="240" height="151" fill="#FFF" fill-opacity=".35"/><rect width="240" height="151" fill="url(#low)"/><rect width="240" height="151" fill="url(#top)"/>`)}
${sheet(10, `<rect width="240" height="151" fill="#FFF" fill-opacity=".5"/>${logo(12, 10, 32)}${bar(50, 21, 50, 10, INK)}${bar(172, 16, 54, 6, MUTE)}${bar(188, 28, 38, 6, MUTE)}${bar(16, 104, 120, 6, MUTE)}${bar(16, 118, 104, 16, INK)}`)}
${LAYER_WORDS.map(([name, note], i) => label(68 + 63 * i, name, note)).join("\n")}
</svg>`;

const { x: cropX, y: cropY, width: cropWidth, height: cropHeight } = contract.smallCard.cropUnits;
const MINI_WIDTH = 44;
const MINI_HEIGHT = Math.round(MINI_WIDTH * cropHeight / cropWidth);
const units = FACE_WIDTH / contract.card.widthUnits;
/** The default crop of the same made-up face, as a browser extension shows it. */
const miniCard = (x: number, y: number): string =>
  `<g transform="translate(${x} ${y})"><clipPath id="mini"><rect width="${MINI_WIDTH}" height="${MINI_HEIGHT}" rx="5"/></clipPath><g clip-path="url(#mini)"><g transform="scale(${MINI_WIDTH / (cropWidth * units)}) translate(${-cropX * units} ${-cropY * units})">${ART}</g></g></g>`;

export const MINI_CARD_SIZE = [380, 186] as const;
/** A thread in which a browser extension shows the mini card beside one author, after the name and the time. */
export const MINI_CARD = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MINI_CARD_SIZE.join(" ")}" ${FONT}><rect width="100%" height="100%" fill="#FFF"/>
<path d="M36 66v42" stroke="${LINE}" stroke-width="2"/>
<circle cx="36" cy="44" r="17" fill="${DOT}"/><text x="64" y="42" font-size="16" font-weight="700" fill="${INK}">@alice</text><text x="126" y="42" font-size="14" fill="${MUTE}">2 小時</text>
${miniCard(176, 22)}
<path d="M226 36h22" stroke="${INK}"/><text x="254" y="41" font-size="14" font-weight="700" fill="${INK}">mini 卡面</text>
${bar(64, 60, 270, 9, LINE)}${bar(64, 77, 180, 9, LINE)}
<circle cx="36" cy="130" r="17" fill="${DOT}"/>${bar(64, 118, 58, 11, DOT)}${bar(64, 142, 230, 9, LINE)}${bar(64, 159, 120, 9, LINE)}
</svg>`;
