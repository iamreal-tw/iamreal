// The screen's text comes from design/copy/card-proof.json, the form of
// design/copy/card-proof.md a program can read. These tests keep the two the
// same, both ways:
//
//   - every entry of the JSON, with the example values the Markdown uses,
//     appears in the Markdown word for word (no sentence the document does
//     not have);
//   - every line of the Markdown's screens (its code blocks) and every cell
//     of its tables that the screen shows is made of JSON entries and
//     nothing else (no sentence of the document missing). Besides entries,
//     a line may hold the values the screen shows as they are (an account,
//     a date, the name on the card, a link, a platform's display name or ID,
//     the prefix from src/platforms.ts) and the marks the document draws
//     buttons, list items and expandable questions with.
//
// And no file of the screen has a sentence of its own: no CJK character in
// src/ui/ or in the HTML pages.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { SITE_DOMAIN, cardPath, presentationOf } from "../src/platforms.ts";
import { type Copy, fill } from "../src/ui/copy.ts";
import { cardProofCopy } from "./card-proof-copy.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const web = join(here, "..");
// The whole document: card-proof.md's opening and the files of card-proof/ its index lists (#1093).
const md = cardProofCopy();
const copy = JSON.parse(readFileSync(join(web, "..", "design", "copy", "card-proof.json"), "utf8")) as Copy & Record<string, Record<string, string>>;

/** The values the Markdown's examples use ("例子裡的 … 是會換掉的值"). */
const EXAMPLES: Record<string, string> = {
  account: "@alice",
  last_declared: "@bob",
  previous: "@alice",
  name: "王小明",
  expiry_date: "2025-03-01",
  valid_from: "2026-12-01",
  crl_days: "5",
  code: "X",
  days_ago: "12",
  switches_used: "1",
  switches_left: "4",
  // stops.daily_limit: the server's most records of one card a day (`card-state`'s `daily_limit`), as on both sites now.
  daily_limit: "3",
  today: "2026-11-16",
  // app_sign.date_today: the date of the record.
  date: "2026-11-16",
  // hang.look: the link in the sentence.
  open_proof: "打開你的島民證明",
  // app_sign.kept_forever, app_sign.withdraw_kept: the words in bold, which end the sentence.
  cannot_delete: "公開之後無法刪除。",
  // app_sign.agree_publish and the others: the link in the sentence.
  terms_of_use: "使用條款",
  privacy_statement: "隱私權說明",
  short_id: "7K2Q9FM4XD",
  // app_faces.under_way_title: the name of the face the update changes the card to.
  face: "台灣藍鵲",
  // app_sign.card_not_this: the link in the sentence.
  change_card: "換一張卡片",
  request_id: "3f9c2a7e5b1d4c80",
  step: "2",
  steps: "7",
  domain: SITE_DOMAIN,
  // choose.reader_on_computer: the link in the sentence, on a phone.
  proof_address: `${SITE_DOMAIN}/proof`,
  // done.share_text: the card's ordinal.
  ordinal: "128",
  // faces.limited_badge: a limited face's upper limit.
  limit: "1,000",
  // The one platform's name, where the screens speak of one platform.
  platform: "Threads",
  // The app's: the start date of the minimum version, the store, where the card goes, the seconds of computing.
  min_app_from: "2027-03-01",
  store: "App Store",
  spot: "手機背面的上方",
  seconds: "5",
  received: "18",
  total: "44",
  // done.mismatch_expected: the sentences of step 5's row (it stays as it is).
  expected: "不變",
  // The app's reminder (step 6): the day and the time it is set for, about how far off, the day the certificate expires.
  day: "2027-02-08（星期一）",
  time: "晚上 9:00",
  interval: "三個月",
  valid_until: "2027-01-15",
  // app_faces.daily_limit: the card's records today, at the server's limit.
  count: "3",
};
/** Entries whose example in the Markdown differs from EXAMPLES. */
const OVERRIDES: Record<string, Record<string, string>> = {
  "stops.rejected": { code: "root" },
  "stops.challenge_used": { code: "challenge_used" },
  "faces.all": { count: "128" },
  // The app writes the name masked, and only after a PIN the card refused.
  "app_before.whose_card": { name: "王○明" },
  "accounts.row_no_switches_yet": { switches_left: "5" },
  "accounts.row_used_up": { switches_used: "5" },
  "confirm.uses_switch": { switches_left: "1" },
  "accounts.switch_limit": { switches_left: "3" },
  // Step 5, a switch: the account switched to.
  "confirm.linked": { account: "@carol.tw" },
  "confirm.button_switch": { account: "@carol.tw" },
};
/**
 * Values the screen shows on their own, not in a sentence: the example
 * accounts, date, name and link, the platforms' display names (from the
 * server's table; Threads and X in the examples), a platform ID and an
 * account shown as the server sent them (a platform the device does not
 * know), and the prefix of src/platforms.ts.
 */
/** The example link of the last screen, a value shown as it is. */
const LINK = `${SITE_DOMAIN}/${cardPath(EXAMPLES.short_id!)}`;
/** The second line of the text to share: the card's page with the version of its preview, which the device puts together. */
const SHARED_LINK = `https://${LINK}?v=5e3d92c8bbb9`;
const VALUES = new Set([
  EXAMPLES.account!,
  "@alice_tw",
  "@carol.tw",
  "alice",
  "carol.tw",
  "alice-b",
  "test-example",
  EXAMPLES.today!,
  EXAMPLES.name!,
  // The app shows the name masked.
  "王○明",
  LINK,
  "Threads",
  "X",
  presentationOf("threads")!.prefix,
]);
/**
 * A face's name and credit, and a category's name, shown as the list of
 * faces the server gives has them (docs/api/card-proof.md, faces): taken out
 * of a line before the entries, as one of them may hold an entry's words
 * (the credit 島民證明). The credit is taken out with the full-width space
 * before it, as it follows a name: the words 島民證明 are in entries too.
 */
const FACE_VALUES = ["海棠花玻璃・白", "　島民證明", "台灣藍鵲", "海棠花玻璃", "台灣的動物", "熱門"];
/** Entries that are not in card-proof.md on purpose. */
const NOT_IN_MD = new Set<string>();

// The Markdown writes codes in backticks; the screen shows them without.
const mdText = md.replace(/`/g, "");

function entries(): [string, string][] {
  const out: [string, string][] = [];
  for (const [section, group] of Object.entries(copy)) {
    for (const [key, text] of Object.entries(group)) out.push([`${section}.${key}`, text]);
  }
  return out;
}

function example(key: string, text: string): string {
  return fill(text, { ...EXAMPLES, ...OVERRIDES[key] });
}

test("every entry of card-proof.json is in card-proof.md, word for word", () => {
  for (const [key, text] of entries()) {
    if (NOT_IN_MD.has(key)) continue;
    assert.equal(typeof text, "string", key);
    const placeholders = [...text.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!);
    for (const p of placeholders) assert.ok(p in EXAMPLES, `${key}: no example for {${p}}`);
    assert.ok(mdText.includes(example(key, text)), `${key}: "${example(key, text)}" is not in card-proof.md`);
  }
});

/** The columns of the Markdown's tables that hold what the screen writes; the others describe the case. */
const SCREEN_COLUMNS = new Set(["畫面寫", "標題", "證明紀錄會公開記下", "按鈕"]);

/** The tables that say which screens come, not what they say, by their first header. */
const TABLES_OF_WAYS = new Set(["來意", "不同的地方"]);

/** The text the screens show: the lines of the code blocks, and the table cells of the screen's columns. */
function screenText(): string[] {
  const lines: string[] = [];
  // The code blocks are found in the Markdown as written (mdText has no backticks, so no fences).
  const blocks = [...md.matchAll(/^```\n([\s\S]*?)^```$/gm)].map((m) => m[1]!.replace(/`/g, ""));
  assert.ok(blocks.length >= 10, `card-proof.md: ${blocks.length} screens found`);
  for (const b of blocks) lines.push(...b.split("\n"));
  let columns: boolean[] | null = null;
  let tables = 0;
  for (const line of mdText.split("\n")) {
    if (!line.startsWith("|")) {
      columns = null;
      continue;
    }
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (columns === null) {
      columns = cells.map((h) => SCREEN_COLUMNS.has(h)); // the header row
      assert.ok(columns.some(Boolean) || TABLES_OF_WAYS.has(cells[0]!), `card-proof.md: a table with no column of the screen's text: ${line}`);
      tables++;
      continue;
    }
    if (cells.every((c) => /^-+$/.test(c))) continue;
    lines.push(...cells.filter((_, i) => columns![i]));
  }
  assert.ok(tables >= 4, `card-proof.md: ${tables} tables found`);
  return lines;
}

test("every sentence of the screens in card-proof.md is in card-proof.json", () => {
  // Longest first, so that a short entry does not cut a longer one apart.
  const rendered = entries()
    .filter(([key]) => !NOT_IN_MD.has(key))
    .flatMap(([key, text]) => OVERRIDES[key] ? [example(key, text), fill(text, EXAMPLES)] : [example(key, text)])
    .sort((a, b) => b.length - a.length);
  const namingFace = entries()
    .filter(([key, text]) => !NOT_IN_MD.has(key) && text.includes("{face}"))
    .map(([key, text]) => example(key, text));
  for (const line of screenText()) {
    // Notes of the document, not text of the screen: where the QR code or the demonstration goes, a cell that points at another table,
    // the pictures of the faces' screens (the card, the row of faces, the grid).
    // The link first: the site's name in the header (common.site_name) is the start of it.
    let rest = line.replace(/（QR code）|（示範）|第 2 步那張表裡同一種情況的句子|（卡(，固定在上面)?）|（一排卡面）|（格狀的清單）/g, "").split(SHARED_LINK).join(" ").split(LINK).join(" ");
    // An entry that names a face ({face}) first: taking the face's name out would cut it apart.
    for (const r of namingFace) rest = rest.split(r).join(" ");
    for (const v of FACE_VALUES) rest = rest.split(v).join(" ");
    for (const r of rendered) rest = rest.split(r).join(" ");
    // What may remain: bullets, the input boxes, the buttons' brackets, the arrows of
    // buttons and questions, the circles of list items, the numbers of numbered steps;
    // and values shown as they are.
    const left = rest
      .replace(/^([1-9]　|○)/, " ")
      .replace(/[·[\]›▸]/g, " ")
      .split(/\s+/)
      .filter((t) => t !== "" && !VALUES.has(t));
    assert.deepEqual(left, [], `card-proof.md: "${line}" is not made of card-proof.json's entries`);
  }
});

// The app's sentences are the groups whose name starts with "app_". The
// group "choose" is the web page's: the choice of a way, before step 1.
test("the app's sentences never say 這台裝置 or 這台電腦", () => {
  const app = entries().filter(([key]) => key.startsWith("app_"));
  assert.ok(app.length > 0, "card-proof.json has no app_ group");
  for (const [key, text] of app) assert.doesNotMatch(text, /這台裝置|這台電腦/, key);
});

test("the screen's files hold no sentence of their own", () => {
  const cjk = /[　-〿㐀-鿿＀-￯]/;
  const files = [
    ...readdirSync(join(web, "src", "ui")).map((f) => join(web, "src", "ui", f)),
    ...readdirSync(web).filter((f) => f.endsWith(".html")).map((f) => join(web, f)),
  ];
  assert.ok(files.length > 3);
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    const line = text.split("\n").findIndex((l) => cjk.test(l));
    assert.equal(line, -1, `${f}:${line + 1} has CJK text; the screen's text comes from design/copy/card-proof.json`);
  }
});

// Safari has lookbehind from 16.4 only, and an older one does not run a script that holds one at all: the page would be
// blank, where an iPhone is to be shown the way to the app (iOS 15 and later).
test("the page's source has no regular expression with a lookbehind", () => {
  const files = readdirSync(join(web, "src"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
  assert.ok(files.length > 20);
  for (const f of files) assert.doesNotMatch(readFileSync(join(web, "src", f), "utf8"), /\(\?<[=!]/, f);
});

// The words of #736's table (point 26) are not on the screens of getting and
// updating an island proof, on the web or in the apps: card-proof.json, and
// app.json for the apps' own screens. They stay in what contributors read
// (card-proof.md's notes, GLOSSARY.md). Each word with what the screens say
// instead, in card-proof.md's opening notes.
const OLD_WORDS = ["過卡", "宣告", "更換", "收回", "掛上", "掛好", "證明紀錄", "簽章", "零知識證明", "廢止清冊"];
/** The web's button that has the card sign (pin.confirm_card). */
const OLD_APP_BUTTONS = ["確認卡片"];
/**
 * Where a word means something else, and the screen keeps it (card-proof.md's opening notes):
 * the legal term of who can apply for a card, how a card and a mobile certificate sign, and
 * that a mobile certificate's keys are replaced every year; iOS's reason for reading NFC,
 * a setting of the build left for the project owner to decide (app.md); and the PIN screen's
 * line of what never leaves the device, which names the card's signature on purpose (the project
 * owner, 2026-12-01: card-proof.md, step 3); and where the old island proof stays once the card is
 * replaced (the project owner, 2026-12-04: card-proof.md, 換了新的自然人憑證).
 */
const OTHER_MEANINGS: Record<string, string[]> = {
  "before.how_to_get_counter": ["宣告"],
  "before.why_physical_card": ["簽章"],
  "before.why_physical_mobile": ["簽章", "更換"],
  "nfc.usage": ["簽章"],
  "app_sign.stays": ["簽章"],
  "app_new_card.old_stays": ["證明紀錄"],
  // A copy downloaded before redaction can link the original and new accounts (#1277).
  "confirm.linked_redacted": ["證明紀錄"],
  // The stopped-account confirmation names the public record to distinguish it from the island proof page (#1219).
  "display_stop.record_public": ["證明紀錄"],
  "display_stop.record_intro": ["證明紀錄"],
};

test("the old words of the flow are on no screen of getting and updating an island proof, nor in the apps", () => {
  const appCopy = JSON.parse(readFileSync(join(web, "..", "design", "copy", "app.json"), "utf8")) as Record<string, Record<string, string>>;
  const all: [string, string][] = [...entries(), ...Object.entries(appCopy).flatMap(([g, kv]) => Object.entries(kv).map(([k, v]): [string, string] => [`${g}.${k}`, v]))];
  assert.ok(all.length > 300);
  for (const [key, text] of all) {
    const allowed = OTHER_MEANINGS[key] ?? [];
    for (const w of OLD_WORDS) if (!allowed.includes(w)) assert.ok(!text.includes(w), `${key} says ${w}: "${text}"`);
    const app = key.startsWith("app_") || !(key.split(".")[0]! in copy);
    if (app) for (const w of OLD_APP_BUTTONS) assert.ok(!text.includes(w), `${key} says ${w}: "${text}"`);
  }
  // The exceptions still hold the word: a key renamed or reworded drops out of the list.
  for (const [key, words] of Object.entries(OTHER_MEANINGS)) {
    const text = all.find(([k]) => k === key)?.[1];
    assert.ok(text !== undefined, `${key} is gone`);
    for (const w of words) assert.ok(text.includes(w), `${key} no longer says ${w}`);
  }
});
