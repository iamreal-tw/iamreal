// The home page (/) and the page of a card (/p/<short ID>), through the
// Worker's HTTP (test/harness.ts): every sentence design/copy/ has for the
// case, in order, read from the copy files; the headers; the redirects and
// the 404s; and that what the proof log's object writes shows on the next page.
// What every page shares (the production log, escaping, the methods, the
// 404 page) is here for every page; the other pages are in
// test/lookup-pages.test.ts and test/site-pages.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { icoImages } from "../scripts/favicon.ts";
import { FONT_SOURCE_DIR, FONT_STYLE_FILE, OG_IMAGE_PATH_FILE, fontSource, ogImagePathModule } from "../scripts/site-files.ts";
import { buttonVariants } from "iamreal-ui/button.tsx";
import { cardImagePng } from "../src/pages/card-image.ts";
import { INTRO, TICK_SVG } from "../src/pages/layout.ts";
import { ISLAND_FACE, cardFace, proofCard } from "../src/pages/proof-card.ts";
import { parseDay } from "iamreal-protocol/date.ts";
import { WORKER_DIR } from "./build.ts";
import { OG_DESCRIPTION, OG_SITE, OG_TITLE, TITLE_TAG, block, cardImageAltCopy, cardImageOverLine, codeBlocks, copyLines, copySection, faqQuestions, firstMatch, intro, notOnPage, previewOf, squash, testProofLogLine, testSiteCardAddress, visibleText, wantLines, wantPreview } from "./copy.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CARD_A, CARD_B, CLEARED_ON, FAVICON_PATH, cardImageMeta, cardVersion, FONT_SLICE_PATH, FONT_STYLE_PATH, OG_IMAGE_FILE_PATH, OG_IMAGE_PATH, cardStarting, checkVisitorHeaders, getPage, pagesWorld, r, testProofLogMark } from "./pages.ts";
import { readPng } from "./png.ts";
import { DAY_MS, START, wantNoAlarmSoon, freshProofLog, mustSubmit, newCard, publishG3, sub, tw } from "./records.ts";
import { assertSameBytes } from "./same-bytes.ts";

let worker: TestWorker;
before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
});
after(() => worker.close());

/**
 * The proof log of the copy files' examples: card A has the record of
 * proof-page.md section 3 (now @alice, last card proof 2026-11-06, 12 days
 * before 2026-11-18); with `withB`, card B gives its place to @alice too.
 */
async function exampleCards(withB: boolean): Promise<void> {
  const a = cardStarting(CARD_A);
  const b = cardStarting(CARD_B);
  const recs = [r("2026-03-02", a, "threads:bob"), r("2026-05-10", a, "threads:bob"), r("2026-08-01", a, "threads:alice"), r("2026-09-01", b, "threads:alice"), r("2026-11-06", a, "threads:alice"), r("2026-11-15", b, "threads:alice")];
  await pagesWorld(worker, "2026-11-18", withB ? recs : recs.filter((x) => x.card === a));
}

/** The replacements of the example ordinal of proof-page.md (128) by `n`. */
const ordinal = (n: number): string[] => ["第 128 張", `第 ${n} 張`];

/** The titles of proof-page.md section 7's three other cases: withdrawn, two cards, no card. */
function specialTitles(): string[] {
  const titles = [...copySection("proof-page.md", "7. ").matchAll(/標題是「([^」]+)」/g)].map((m) => m[1]!);
  assert.equal(titles.length, 3);
  return titles;
}

/** proof-page.md section 3's first code block: the last card proof, what was checked that day, the record's heading and rows, the advice. */
const recordBlock = (): string[] => block("proof-page.md", "3. ");
/** Section 3's first line: the last card proof. */
const lastLine = (): string => recordBlock()[0]!;
/** Section 3's 那一天檢查過： and its two checked facts, each after its check mark. */
const checkedLines = (): string[] => {
  const lines = recordBlock().filter((l) => l.startsWith("那一天") || l.startsWith("☑"));
  assert.equal(lines.length, 3, "proof-page.md section 3 has 那一天檢查過： and two checked facts");
  return lines;
};
/** Section 3's heading of the record. */
const recordHeading = (): string => recordBlock().find((l) => l.startsWith("這張島民證明的紀錄"))!;
/** Section 3's last line: the advice, in small words. */
const adviceLine = (): string => recordBlock().at(-1)!;
/** proof-page.md section 4: what this is, under the card (block 0); the small links and the button at the bottom (block 1); the one line at the bottom of the three other cases (block 2). */
const whatIsBlock = (): string[] => block("proof-page.md", "4. ", 0);
const whatIsItems = (): string[] => whatIsBlock().filter((line) => line.startsWith("· "))
  .map((line) => line.slice(2).replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>"));
const bottomBlock = (): string[] => block("proof-page.md", "4. ", 1);
const otherCasesLine = (): string[] => block("proof-page.md", "4. ", 2);
/** The button of section 4's two blocks, to the home page; and the link of the line of the three other cases, to the home page too. */
const MINE_BUTTON = `<a class="${buttonVariants({ size: "lg" })}" href="/">我也要一張島民證明</a>`;
const ABOUT_LINK = '<a href="/">認識島民證明</a>';

/**
 * A row of the record as proof-page.md section 3's table writes the kind
 * `kind`, with its date and its accounts (in order) replaced.
 */
function recordRow(kind: string, date: string, ...accounts: string[]): string {
  const table = new Map<string, string>();
  for (const line of copySection("proof-page.md", "3. ").split("\n")) {
    const cells = line.split("|");
    if (cells.length === 4 && !cells[1]!.startsWith("---") && cells[1]!.trim() !== "這一筆紀錄") table.set(cells[1]!.trim(), cells[2]!.trim());
  }
  assert.equal(table.size, 6, "the table of section 3 has its 6 kinds of rows");
  const words = table.get(kind);
  assert.ok(words !== undefined, `proof-page.md section 3 has a row ${kind}`);
  let i = 0;
  return words.replace(/\d{4}-\d{2}-\d{2}/, date).replace(/@[a-z0-9._]+/g, () => `@${accounts[i++]}`);
}

/** proof-page.md section 1: the card (block 0), the heading a screen reader reads (block 1), the line under a card not confirmed for more than 90 days (block 2). */
const cardBlock = (): string[] => block("proof-page.md", "1. ", 0);
/** Code block `n` of proof-page.md section 1, which is one line. */
function sectionOneLine(n: number): string {
  const b = block("proof-page.md", "1. ", n);
  assert.equal(b.length, 1, `proof-page.md section 1's code block ${n} is one line`);
  return b[0]!;
}
const headingLine = (): string => sectionOneLine(1);
const amberLine = (): string => sectionOneLine(2);

/** The island proof card of a page: from its opening tag to the line under it, or the end of the claim. */
function cardOf(page: string, from = 0): string {
  const at = page.indexOf('<div class="proof-card', from);
  assert.ok(at >= 0, "the page has an island proof card");
  return page.slice(at, page.indexOf("</section>", at));
}

/**
 * The page of a card (proof-page.md): how to check a proof is on the
 * navigation bar and in the foot, not a section of the page's own content;
 * in the content, only the small link 完整的檢查方法 of a card with an
 * account (`checkLink`) goes to /check. No link to /verify there, and
 * nowhere 驗證通過.
 */
function noCheckSection(what: string, page: string, checkLink = false): void {
  const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
  assert.deepEqual([...main.matchAll(/<a\s[^>]*href="\/(check|verify)[^"]*"/g)].map((m) => m[0]), checkLink ? ['<a class="to-check" href="/check"'] : [], `${what}: in the page's content, no link to /verify, and to /check ${checkLink ? "only 完整的檢查方法" : "none"}`);
  assert.ok(page.includes('href="/check"'), `${what}: /check from the navigation bar or the foot`);
  notOnPage(main, block("check.md", "1. ")[0]!);
  notOnPage(page, "驗證通過");
}

describe("the page of a card", () => {
  test("one card: in the order of proof-page.md, the card, what this is, the profile, the last card proof and the record, the small links and the button; its links, the profile, the preview", async () => {
    await exampleCards(true);
    const { status, page } = await getPage(worker, `/p/${CARD_A}`);
    assert.equal(status, 200);
    wantLines(page, [headingLine(), ...copyLines(cardBlock(), ...ordinal(1)), ...copyLines(whatIsBlock()), ...copyLines(block("proof-page.md", "2. ")), ...copyLines(recordBlock()), ...copyLines(bottomBlock())]);
    const what = page.slice(page.indexOf('<section class="what">'), page.indexOf("</section>", page.indexOf('<section class="what">')));
    assert.equal(what, `<section class="what"><h2>${whatIsBlock()[0]}</h2><ul>${whatIsItems().map((l) => `<li>${l}</li>`).join("")}</ul><p class="mine">${MINE_BUTTON}</p>`);
    // Right under the card: the default face has no one to credit, so nothing comes between the card and what this is
    // (proof-page.md section 1, 署名); what this is comes before the profile.
    const shown = proofCard({ account: "alice", checkedOn: parseDay("2026-11-06")!, ordinal: 1 }, { heading: "h1" }).text;
    assert.ok(page.includes(`<section class="claim">${shown}</section><section class="what">`), "the claim is the card alone, and what this is right after it");
    assert.ok(page.indexOf('<section class="what">') < page.indexOf('<section class="owner">'), "what this is before the profile");
    // 這是什麼？ and its button only once on the page: under the card; the button again at the bottom; no 認識島民證明.
    assert.equal(page.split(MINE_BUTTON).length - 1, 2, "我也要一張島民證明 twice, both to the home page");
    assert.ok(!page.includes(ABOUT_LINK), "the line of the three other cases is not on the page of a card with an account");
    // The checked facts: each after a check mark in ink, with nothing after it, no date of its own (DESIGN.md, 記號).
    const checks = checkedLines().slice(1).map((l) => l.replace(/^☑ /, ""));
    assert.ok(page.includes(`<p class="checked">${checkedLines()[0]}</p><ul class="checks">${checks.map((c) => `<li>${TICK_SVG}${c}</li>`).join("")}</ul>`), "那一天檢查過： and the two facts, each after its check mark");
    // The bottom: 完整的檢查方法 to /check, the links for the holder and the account owner, the button; under both columns, outside the first screen's grid.
    assert.ok(page.includes(`<section class="bottom"><p><a class="to-check" href="/check">${bottomBlock()[0]}</a></p>`), "完整的檢查方法 first at the bottom");
    assert.ok(page.indexOf('<section class="bottom">') > page.indexOf('<section class="last">'), "the bottom after the record");
    // The heading a screen reader reads is the whole sentence, the same as the tab's title (proof-page.md sections 1 and 7).
    assert.ok(page.includes(`<h1 class="sr">${headingLine()}</h1>`), "the whole sentence is the page's heading");
    // 12 days: no line under the card (section 1).
    notOnPage(page, "超過建議的三個月");
    const card = cardOf(page);
    // The card's words (DESIGN.md, 島民證明卡): the sentence whole in one element, the account alone in its own with nothing
    // after it, last on the card; no check mark on it; 是台灣人 only in that sentence.
    const [beforeComma, afterComma] = cardBlock().find((l) => l.includes("，"))!.split("，");
    assert.ok(card.includes(`<p class="card-say" aria-hidden="true">${beforeComma}，<br>${afterComma}</p>`), "the sentence in one element, broken after its comma");
    assert.match(card, /<p class="card-account[^"]*" aria-hidden="true">@alice<\/p>/);
    assert.equal(card.replace(/<h1 class="sr">[^<]*<\/h1>/, "").split("是台灣人").length - 1, 1, "是台灣人 once on what the card shows, in the sentence");
    assert.ok(!card.includes("tick") && !card.includes("card-checks"), "no check mark on the card");
    assert.match(card, /@alice<\/p>\n<\/div>\n<\/div>/, "the account is the last thing on the card");
    assert.ok(card.includes('<p class="card-ordinal">第 1 張</p>\n<p class="card-signed"><time>2026-11-06</time> 簽署</p>'), "the ordinal, then the day the card was signed on, once");
    assert.equal(visibleText(page).split("第 1 張").length - 1, 1, "the ordinal once, on the card");

    for (const link of ['<a href="https://www.threads.com/@alice">到 Threads 上看</a>', '<a href="/proof" data-count="start_card_proof">更新島民證明</a>', `<a href="/hang/${CARD_A}">放到 Threads 個人檔案上</a>`, '<a class="to-check" href="/check">完整的檢查方法</a>', MINE_BUTTON]) {
      assert.ok(page.includes(link), `the page has ${link}`);
    }
    // The heading above the profile asks, with no link in it.
    assert.ok(page.includes(`<h2 class="ask">@alice 的個人檔案上，有沒有這個連結？</h2>`), "the heading above the profile");
    noCheckSection("one card", page, true);
    // The address to look for on the profile is written, not a link. A test log's site writes its own domain
    // (design/copy/test-site.md): that is where this card's page is.
    assert.equal(testSiteCardAddress(CARD_A), "test.iamreal.tw/p/7K2Q9FM4XD");
    // The profile, embedded with no script of Threads and nothing sent with the request, right under the address to compare
    // with it (proof-page.md section 2): nothing comes between the two; under the profile, the sentence of section 2 and the small line to the profile on Threads.
    const two = copyLines(block("proof-page.md", "2. "));
    assert.ok(
      page.includes(
        `<p class="backlink">${testSiteCardAddress(CARD_A)}</p><iframe class="threads-profile" src="https://www.threads.com/@alice/embed/" title="Threads 個人檔案：@alice" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" credentialless></iframe><p class="unless">${two.at(-2)}</p><p class="small to-profile">看不到個人檔案？<a href="https://www.threads.com/@alice">到 Threads 上看</a></p></section>`,
      ),
      "the address, right under it the embedded profile, and under that the sentence",
    );
    // Every record listed, none folded (proof-page.md section 3).
    assert.ok(!page.slice(page.indexOf("<main>"), page.indexOf("</main>")).includes("<details"), "no record is folded");
    const { title, site, summary } = previewOf("proof-page.md", "7. ");
    wantPreview(page, title, site);
    assert.ok(summary.includes("@alice"), "section 7 has a 摘要 with the account");
    assert.equal(firstMatch(OG_DESCRIPTION, page), summary, "og:description");
  });

  test("another account: what a proof does not say and the link preview's description are of that account", async () => {
    await pagesWorld(worker, "2026-11-18", [r("2026-11-06", cardStarting(CARD_A), "threads:carol.tw")]);
    const { page } = await getPage(worker, `/p/${CARD_A}`);
    assert.ok(page.includes(`<li>${whatIsItems()[1]!.replaceAll("@alice", "@carol.tw")}</li>`));
    assert.equal(firstMatch(OG_DESCRIPTION, page), previewOf("proof-page.md", "7. ").summary.replace("@alice", "@carol.tw"));
    assert.ok(!page.includes("@alice"));
  });

  test("more than 90 days since the last card proof, by Taiwan's date: the line under the card; 90 days or fewer, none", async () => {
    const c = cardStarting(CARD_A);
    await pagesWorld(worker, "2026-11-18", [r("2026-08-20", c, "threads:alice")]);
    let { page } = await getPage(worker, `/p/${CARD_A}`);
    notOnPage(page, "超過建議的三個月");
    await pagesWorld(worker, "2026-11-18", [r("2026-08-19", c, "threads:alice")]);
    ({ page } = await getPage(worker, `/p/${CARD_A}`));
    wantLines(page, [...copyLines(cardBlock(), "2026-11-06", "2026-08-19", ...ordinal(1)), amberLine().replace("120", "91"), ...copyLines(whatIsBlock()), copyLines([lastLine()], "12 天前", "91 天前", "2026-11-06", "2026-08-19")[0]!, ...copyLines(checkedLines())]);
    // Right under the card, in the claim, not in the record.
    assert.ok(page.includes(`</div><p class="stale">${amberLine().replace("120", "91")}</p></section>`), "the line right under the card");
  });

  test("one card with an account: the link preview's image is the card, at its address with its version; the image is a PNG kept for a minute", async () => {
    await exampleCards(false);
    const version = cardVersion("alice", "2026-11-06", 1);
    const { page } = await getPage(worker, `/p/${CARD_A}`);
    assert.ok(page.includes(cardImageMeta("test.iamreal.tw", CARD_A, version, cardImageAltCopy().replace("第 128 張", "第 1 張"))), "the card's image and its alt text");
    const path = `/p/${CARD_A}/card.png?v=${version}`;
    for (const method of ["GET", "HEAD"]) {
      const res = await worker.fetch(path, { method });
      assert.equal(res.status, 200, `${method} ${path}`);
      assert.equal(res.headers.get("content-type"), "image/png");
      checkVisitorHeaders(`${method} ${path}`, res, { cache: "public, max-age=60, must-revalidate" });
      const body = new Uint8Array(await res.arrayBuffer());
      if (method === "HEAD") {
        assert.equal(body.length, 0, "HEAD: no body");
        continue;
      }
      // The same pixels as the card drawn here: what the page shows at its top, on 2026-11-18.
      const want = readPng(await cardImagePng({ words: { account: "alice", checkedOn: parseDay("2026-11-06")!, ordinal: 1 }, face: ISLAND_FACE, over: "none" }));
      const got = readPng(body);
      assert.deepEqual([got.width, got.height], [1200, 630]);
      assertSameBytes(got.rgb, want.rgb, "the card's image");
    }
    // Asked again, it is the same: kept by this data centre's cache or drawn again.
    assert.equal((await worker.fetch(path)).status, 200);
    // Withdrawn from every account: the same address is the 404 page, though a cache holds the image.
    const c = cardStarting(CARD_A);
    await pagesWorld(worker, "2026-11-18", [r("2026-11-06", c, "threads:alice"), r("2026-11-10", c)]);
    assert.equal((await worker.fetch(path)).status, 404, "withdrawn: no image of the card, cached or not");
  });

  test("the link the cardholder shares, the card's page with ?v=: the same page, 200 and no redirect, whatever the version; the address it prints has none", async () => {
    await exampleCards(false);
    const { page } = await getPage(worker, `/p/${CARD_A}`);
    const version = cardVersion("alice", "2026-11-06", 1);
    for (const v of [version, "000000000000", ""]) {
      const shared = await getPage(worker, `/p/${CARD_A}?v=${v}`);
      assert.equal(shared.status, 200, `?v=${v}`);
      assert.equal(shared.page, page, `?v=${v}: the same page`);
    }
    // The address printed for the visitor to compare with the profile's link, and the page's own address: no version.
    assert.ok(page.includes(`>test.iamreal.tw/p/${CARD_A}<`), "the address printed");
    assert.doesNotMatch(page, new RegExp(`/p/${CARD_A}\\?v=`), "no address of the page with a version");
  });

  test("the image's address changes with what is drawn on it: an old version or none is redirected (302) to the one now", async () => {
    const c = cardStarting(CARD_A);
    await pagesWorld(worker, "2026-11-18", [r("2026-11-01", c, "threads:alice")]);
    const before = cardVersion("alice", "2026-11-01", 1);
    assert.ok((await getPage(worker, `/p/${CARD_A}`)).page.includes(`/p/${CARD_A}/card.png?v=${before}"`));
    // The same card the next day: the same address.
    await worker.setClock(tw("2026-11-19", "12:00:00"));
    assert.ok((await getPage(worker, `/p/${CARD_A}`)).page.includes(`/p/${CARD_A}/card.png?v=${before}"`), "nothing drawn changed: the same address");
    // Another account, checked again on another day: another address.
    await pagesWorld(worker, "2026-11-18", [r("2026-11-01", c, "threads:alice"), r("2026-11-10", c, "threads:bob")]);
    const after = cardVersion("bob", "2026-11-10", 1);
    assert.notEqual(after, before);
    assert.ok((await getPage(worker, `/p/${CARD_A}`)).page.includes(`/p/${CARD_A}/card.png?v=${after}"`));
    // The version before the change too: an address that was the card's once, which a cache may hold.
    for (const old of [`?v=${before}`, `?v=${"0".repeat(12)}`, "", "?v="]) {
      const res = await worker.fetch(`/p/${CARD_A}/card.png${old}`, { redirect: "manual" });
      assert.equal(res.status, 302, `card.png${old}`);
      assert.equal(res.headers.get("location"), `/p/${CARD_A}/card.png?v=${after}`);
      checkVisitorHeaders(`card.png${old}`, res, { cache: "public, max-age=60", more: ["location"] });
    }
  });

  test("more than 90 days since the last card proof: the image has the amber line, and its alt text says so", async () => {
    const c = cardStarting(CARD_A);
    await pagesWorld(worker, "2026-11-18", [r("2026-08-19", c, "threads:alice")]);
    const version = cardVersion("alice", "2026-08-19", 1, "three-months");
    const { page } = await getPage(worker, `/p/${CARD_A}`);
    const alt = `${cardImageAltCopy().replaceAll("2026-11-06", "2026-08-19").replace("第 128 張", "第 1 張")}${cardImageOverLine().replace("2026-08-01", "2026-08-19")}。`;
    assert.ok(page.includes(cardImageMeta("test.iamreal.tw", CARD_A, version, alt)));
    const got = readPng(new Uint8Array(await (await worker.fetch(`/p/${CARD_A}/card.png?v=${version}`)).arrayBuffer()));
    const want = readPng(await cardImagePng({ words: { account: "alice", checkedOn: parseDay("2026-08-19")!, ordinal: 1 }, face: ISLAND_FACE, over: "three-months" }));
    assertSameBytes(got.rgb, want.rgb, "the card with the amber line");
  });

  test("withdrawn, a short ID of two cards, none, or not in its spelling: the page has the image of every page, and the address of a card's image is the 404 page", async () => {
    const c = cardStarting(CARD_A);
    const m1 = cardStarting(CARD_B + "3A");
    const m2 = cardStarting(CARD_B + "3B");
    await pagesWorld(worker, "2026-11-18", [r("2026-11-01", c, "threads:alice"), r("2026-11-05", c), r("2026-11-06", m1, "threads:alice"), r("2026-11-06", m2, "threads:bob")]);
    // getPage holds the page of a withdrawn card and of two cards to the image of every page.
    for (const short of [CARD_A, CARD_B]) {
      const { status, page } = await getPage(worker, `/p/${short}`);
      assert.equal(status, 200);
      assert.ok(!page.includes("card.png"), `/p/${short}: no image of a card`);
    }
    for (const path of [`/p/${CARD_A}/card.png`, `/p/${CARD_B}/card.png?v=${cardVersion("alice", "2026-11-06", 2)}`, "/p/7K2Q9FM4XE/card.png", `/p/${CARD_A.toLowerCase()}/card.png`, "/p/7K2Q9FM4X/card.png"]) {
      const { status } = await getPage(worker, path);
      assert.equal(status, 404, path);
    }
  });

  test("the card writes an account smaller the longer it is; the page of an account one size smaller when longer than 12 characters", async () => {
    const c12 = cardStarting(CARD_A);
    const c13 = cardStarting(CARD_B);
    await pagesWorld(worker, "2026-11-18", [r("2026-11-01", c12, `threads:${"a".repeat(12)}`), r("2026-11-01", c13, `threads:${"a".repeat(13)}`)]);
    assert.ok((await getPage(worker, `/p/${CARD_A}`)).page.includes(`<p class="card-account size-2" aria-hidden="true">@${"a".repeat(12)}</p>`));
    assert.ok((await getPage(worker, `/p/${CARD_B}`)).page.includes(`<p class="card-account size-2" aria-hidden="true">@${"a".repeat(13)}</p>`));
    // The page of an account writes it at the same size (account-page.md).
    assert.ok((await getPage(worker, `/threads/@${"a".repeat(12)}`)).page.includes(`<span class="account">@${"a".repeat(12)}</span>`));
    assert.ok((await getPage(worker, `/threads/@${"a".repeat(13)}`)).page.includes(`<span class="account long">@${"a".repeat(13)}</span>`));
  });

  test("the record: every row of the table of section 3, the newest first", async () => {
    const e = cardStarting("E000000000");
    await pagesWorld(worker, "2026-11-18", [
      r("2026-10-01", e, "threads:bob"),
      r("2026-10-02", e, "threads:bob"),
      r("2026-10-03", e, "threads:alice"),
      r("2026-10-03", e, "threads:dave"), // another on the day of a switch: a switch too
      r("2026-10-04", e), // a withdrawal
      r("2026-10-05", e, "threads:dave"), // declared again
      r("2026-10-06", e),
      r("2026-10-07", e, "threads:carol.tw"), // another, after a withdrawal: a switch
      r("2026-10-08", e, "threads:erin"),
      r("2026-10-08", e),
      r("2026-10-08", e, "threads:frank"), // another, after a withdrawal, the day of a switch: a switch too
    ]);
    const { page } = await getPage(worker, "/p/E000000000");
    wantLines(page, [
      ...copyLines([lastLine()], "12 天前", "41 天前", "2026-11-06", "2026-10-08"),
      recordHeading(),
      recordRow("停用島民證明後改填別的帳號", "2026-10-08", "erin", "frank"),
      recordRow("停用島民證明", "2026-10-08", "erin"),
      recordRow("更換", "2026-10-08", "carol.tw", "erin"),
      recordRow("停用島民證明後改填別的帳號", "2026-10-07", "dave", "carol.tw"),
      recordRow("停用島民證明", "2026-10-06", "dave"),
      recordRow("停用島民證明後填回原本的帳號", "2026-10-05", "dave"),
      recordRow("停用島民證明", "2026-10-04", "dave"),
      recordRow("更換", "2026-10-03", "alice", "dave"),
      recordRow("更換", "2026-10-03", "bob", "alice"),
      recordRow("再次過卡", "2026-10-02"),
      recordRow("新宣告", "2026-10-01", "bob"),
      adviceLine(),
    ]);
  });

  test("a last card proof today is written 今天", async () => {
    const c = cardStarting(CARD_A);
    await pagesWorld(worker, "2026-11-18", [r("2026-11-01", c, "threads:alice"), r("2026-11-06", c, "threads:alice")]);
    let { page } = await getPage(worker, `/p/${CARD_A}`);
    wantLines(page, copyLines([lastLine()]));

    await pagesWorld(worker, "2026-11-18", [r("2026-11-18", c, "threads:alice")]);
    ({ page } = await getPage(worker, `/p/${CARD_A}`));
    wantLines(page, copyLines(block("proof-page.md", "3. ", 1)));
    notOnPage(page, "0 天前");
  });

  test("withdrawn from every account: section 5, then the record and the line of the three other cases; the account is that of the latest withdrawal", async () => {
    const c = cardStarting(CARD_A);
    await pagesWorld(worker, "2026-11-18", [r("2026-11-01", c, "threads:alice"), r("2026-11-05", c), r("2026-11-10", c, "threads:bob"), r("2026-11-15", c)]);
    const { status, page } = await getPage(worker, `/p/${CARD_A}`);
    assert.equal(status, 200);
    wantLines(page, [
      ...copyLines(block("proof-page.md", "5. "), ...ordinal(1), "@alice", "@bob"),
      recordHeading(),
      recordRow("停用島民證明", "2026-11-15", "bob"),
      recordRow("停用島民證明後改填別的帳號", "2026-11-10", "alice", "bob"),
      recordRow("停用島民證明", "2026-11-05", "alice"),
      recordRow("新宣告", "2026-11-01", "alice"),
      ...copyLines(otherCasesLine()),
    ]);
    assert.ok(page.includes(ABOUT_LINK), "認識島民證明 to the home page");
    // No account of section 1, no section 2, no checked facts nor advice in section 3, neither block of section 4: no button.
    const two = block("proof-page.md", "2. ");
    notOnPage(page, cardBlock()[1]!, ...copyLines(two).slice(0, 1), ...copyLines(two).slice(-1), ...copyLines(checkedLines()), adviceLine(), whatIsBlock()[0]!, intro()[1]!, bottomBlock()[0]!, "更新島民證明", "超過建議的三個月", "我也要一張島民證明");
    assert.doesNotMatch(page, /owner-settings-link|\/threads\/@[^/]+\/settings/);
    assert.ok(!page.includes("<iframe"), "no profile on the page of a withdrawn card");
    assert.ok(!page.includes('class="proof-card'), "no card on the page of a withdrawn card");
    noCheckSection("withdrawn", page);
    wantPreview(page, specialTitles()[0]!, "島民證明 iamreal.tw");
  });

  test("a card of the test log with no Threads account ever: no checked facts, no line of a withdrawal", async () => {
    const c = cardStarting(CARD_A);
    await pagesWorld(worker, "2026-11-18", [r("2026-11-06", c, "test-example:a-b")]);
    const { status, page } = await getPage(worker, `/p/${CARD_A}`);
    assert.equal(status, 200);
    wantLines(page, [...copyLines([lastLine()]), recordHeading(), ...copyLines(otherCasesLine())]);
    notOnPage(page, ...copyLines(checkedLines()), "持卡人在那一天停用了");
  });

  test("a short ID of two cards: section 6, both in the order of their scoped IDs, each under as many characters as tell them apart; the line of the three other cases once", async () => {
    const m1 = cardStarting("7K2Q9FM4XD3A");
    const m2 = cardStarting("7K2Q9FM4XD3B");
    await pagesWorld(worker, "2026-11-18", [r("2026-11-01", m2, "threads:bob"), r("2026-11-06", m1, "threads:alice"), r("2026-11-15", m2)]);
    const { status, page } = await getPage(worker, `/p/${CARD_A}`);
    assert.equal(status, 200);
    const each = block("proof-page.md", "6. ", 1);
    wantLines(page, [
      ...copyLines(block("proof-page.md", "6. ", 0)),
      ...copyLines(each, "7K2Q9FM4XD3A", "7K2Q9FM4XD3A"),
      headingLine(),
      ...copyLines(cardBlock(), ...ordinal(2)),
      ...copyLines(block("proof-page.md", "2. ")),
      lastLine(),
      ...copyLines(checkedLines()),
      recordHeading(),
      recordRow("新宣告", "2026-11-06", "alice"),
      adviceLine(),
      ...copyLines(each, "7K2Q9FM4XD3A", "7K2Q9FM4XD3B"),
      ...copyLines(block("proof-page.md", "5. "), ...ordinal(1), "@alice", "@bob"),
      ...copyLines(bottomBlock().slice(0, 3)),
      ...copyLines(otherCasesLine()),
    ]);
    const text = squash(visibleText(page));
    assert.equal(text.split(squash(copyLines(otherCasesLine())[0]!)).length - 1, 1, "the line of the three other cases once");
    assert.equal(text.split(squash(bottomBlock()[0]!)).length - 1, 1, "the small links once, after the last card");
    assert.deepEqual([...page.matchAll(/class="owner-settings-link" href="([^"]+)"/g)].map((m) => m[1]), ["/threads/@alice/settings"]);
    // No 這是什麼？ and no button: one card of the two has an account, so the small links stay, without the button.
    notOnPage(page, whatIsBlock()[0]!, intro()[1]!, "我也要一張島民證明");
    wantPreview(page, specialTitles()[1]!, "島民證明 iamreal.tw");
    noCheckSection("two cards", page, true);
    // Each card's heading is under the page's: h2.
    assert.ok(page.includes(`<h2 class="sr">${headingLine()}</h2>`) && !page.includes('<h1 class="sr">'), "a card's heading under the page's");
  });

  test("a shared short ID names each visible account once by its message link", async () => {
    const claims = ["alice", "bob", "alice"].map((name, i) =>
      r("2026-11-06", cardStarting(`${CARD_A}${i}`), `threads:${name}`));
    await pagesWorld(worker, "2026-11-18", claims);
    const { page } = await getPage(worker, `/p/${CARD_A}`);
    const links = [...page.matchAll(/<span id="(owner-account-\d+)">@([a-z]+) [^<]+<\/span><a class="owner-settings-link" href="([^"]+)" aria-describedby="([^"]+)">/g)];
    assert.deepEqual(links.map(([, , name]) => name), ["alice", "bob"]);
    for (const [, id, name, path, description] of links) {
      assert.equal(path, `/threads/@${name}/settings`);
      assert.equal(description, id);
    }
  });

  test("a short ID that resolves to no card, or does not read: 404 with section 8, what was typed written back; one that does not read is answered without the proof log's object", async () => {
    await exampleCards(false);
    const unreadable = ["7K2Q9FM4X", "7K2Q9FM4XDD", "7K2Q9FM4XU", "7K2Q-FM4XD", "", "a/b"];
    for (const typed of ["7K2Q9FM4XE", ...unreadable]) {
      const { status, page } = await getPage(worker, `/p/${typed}`, { cache: unreadable.includes(typed) ? "no-store" : undefined });
      assert.equal(status, 404, `/p/${typed}`);
      wantLines(page, [...copyLines(block("proof-page.md", "8. "), "7K2Q9FM4XD", typed), ...copyLines(otherCasesLine())]);
      assert.ok(page.includes(ABOUT_LINK) && !page.includes("我也要一張島民證明"), `/p/${typed}: 認識島民證明 to the home page, no button`);
      assert.ok(page.includes(`<span class="typed">${testSiteCardAddress(typed)}</span> 沒有對到任何一張自然人憑證。`), `/p/${typed}: the test site's own domain`);
      assert.ok(page.includes('<a href="/proof-log#q">查一個 Threads 帳號</a>'));
      wantPreview(page, specialTitles()[2]!, "島民證明 iamreal.tw");
    }

    // With an object that answers nothing (its tables are of another version), a short ID that reads is 500
    // and one that does not is still the 404: the Worker did not ask. No alarm rings meanwhile: the lines below are the page's alone.
    await wantNoAlarmSoon(worker);
    await worker.proofLog.setStoredSchemaVersion("another");
    await worker.proofLog.restart();
    try {
      const logged = worker.logLines().length;
      const failed = await worker.fetch(`/p/${CARD_A}`);
      assert.equal(failed.status, 500);
      assert.equal(await failed.text(), "internal error\n");
      checkVisitorHeaders("a page that failed", failed, { cache: "no-store" });
      // The one line about it names the page, never the short ID.
      assert.deepEqual(worker.logLines().slice(logged).map((l) => JSON.parse(l)), [{ event: "internal_error", page: "card", where: "schema", error: "Error" }]);
      assert.equal((await worker.fetch("/")).status, 500);
      for (const typed of unreadable) assert.equal((await getPage(worker, `/p/${typed}`, { cache: "no-store" })).status, 404, `/p/${typed}`);
    } finally {
      await worker.proofLog.setStoredSchemaVersion("the build's");
      await worker.proofLog.restart();
    }
  });

  test("a short ID in another spelling is redirected (301) to its one spelling, without the proof log's object", async () => {
    await exampleCards(false);
    await worker.proofLog.setStoredSchemaVersion("another");
    await worker.proofLog.restart();
    try {
      for (const typed of ["7k2q9fm4xd", "7K2Q9FM4xD", "7K2Q9FM4XO", "7K2Q9FM4Xo", "IL2Q9FM4XD", "il2q9fm4xd"]) {
        const res = await worker.fetch(`/p/${typed}`, { redirect: "manual" });
        const to = typed.toUpperCase().replaceAll("O", "0").replace(/[IL]/g, "1");
        assert.deepEqual([res.status, res.headers.get("location")], [301, `/p/${to}`], `/p/${typed}`);
        checkVisitorHeaders(`/p/${typed}`, res, { cache: "public, max-age=60", more: ["location"] });
      }
    } finally {
      await worker.proofLog.setStoredSchemaVersion("the build's");
      await worker.proofLog.restart();
    }
    assert.equal((await getPage(worker, `/p/${CARD_A}`)).status, 200);
  });

  test("a request for a fresh page shows a record after it is written", async () => {
    await freshProofLog(worker, { clearedOn: CLEARED_ON });
    const root = await publishG3(worker);
    const card = cardStarting(CARD_A);
    assert.equal((await getPage(worker, `/p/${CARD_A}`)).status, 404);
    await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
    let { status, page } = await getPage(worker, `/p/${CARD_A}`);
    assert.equal(status, 200);
    wantLines(page, ["@alice", "上次用自然人憑證簽署：今天（2026-11-20）", "2026-11-20　表示 @alice 是台灣人"]);
    await mustSubmit(worker, await sub(worker, card, root, "threads:bob"), "threads switch");
    ({ status, page } = await getPage(worker, `/p/${CARD_A}`));
    wantLines(page, ["@bob", "2026-11-20　從 @alice 改成 @bob", "2026-11-20　表示 @alice 是台灣人"]);
    // An account on another platform of the test log is not shown: the pages list Threads only.
    await mustSubmit(worker, await sub(worker, card, root, "test-example:a-b", "threads:bob"), "test-example first, threads refresh");
    ({ page } = await getPage(worker, `/p/${CARD_A}`));
    wantLines(page, ["2026-11-20　用自然人憑證再次簽署，帳號沒有改", "2026-11-20　從 @alice 改成 @bob", "2026-11-20　表示 @alice 是台灣人"]);
    notOnPage(page, "a-b");
  });
});

/** The sections of home.md the home page shows, in its order: the navigation bar and the foot are every page's. */
const HOME_SECTIONS = ["導覽列", "第一屏", "現在有幾張", "三個步驟", "不必公開你是誰", "為什麼", "常見問題", "結尾", "頁尾"];

/** The question of faq.md with this id and its answer, as lines of the page. */
function homeQuestion(faq: ReturnType<typeof faqQuestions>, id: string): string[] {
  const q = faq.find((f) => f.id === id);
  assert.ok(q !== undefined, `faq.md has a question with the id ${id}`);
  return [q.question, ...copyLines(q.answer)];
}

/** The one sentence home.md gives each figure for a screen reader, by its section and code block, in the page's order. */
const FIGURES = [
  ["第一屏", 1],
  ["現在有幾張", 1],
  ["三個步驟", 1],
  ["三個步驟", 2],
  ["三個步驟", 3],
  ["為什麼", 1],
  ["結尾", 1],
] as const;

/** A section of the page by its class. */
function homeSection(page: string, name: string): string {
  const s = new RegExp(`<section class="${name}">([\\s\\S]*?)</section>`).exec(page)?.[1];
  assert.ok(s !== undefined, `the home page has a section ${name}`);
  return s;
}

describe("the home page", () => {
  /** Three cards with an account now, two of them with a card proof in the last 90 days; one that withdrew. */
  async function homeWorld(): Promise<void> {
    const gone = newCard();
    await pagesWorld(worker, "2026-11-18", [
      r("2026-08-01", newCard(), "threads:carol"),
      r("2026-11-10", gone, "threads:dave"),
      r("2026-11-12", gone),
      r("2026-11-17", cardStarting(CARD_B), "threads:bob"),
      r("2026-11-18", cardStarting(CARD_A), "threads:alice"),
    ]);
  }

  test("every sentence of home.md, in order, with the six answers of faq.md; its links, the preview", async () => {
    await homeWorld();
    const { status, page } = await getPage(worker, "/");
    assert.equal(status, 200);
    const faq = faqQuestions();
    const want: string[] = [];
    for (const section of HOME_SECTIONS) {
      const blocks = codeBlocks(copySection("home.md", section));
      if (section === "常見問題") {
        // The heading and the link to the FAQ around the six questions, each with its answer in faq.md.
        const [around, ids] = blocks;
        const [heading, more] = copyLines(around!);
        assert.equal(ids!.length, 6, "home.md 常見問題 lists six questions");
        want.push(heading!, ...ids!.flatMap((id) => homeQuestion(faq, id)), more!);
        continue;
      }
      // The navigation bar and the foot as on a wide screen (the narrow one: test/pages.ts, checkNavAndFoot).
      if (section === "導覽列" || section === "頁尾") {
        want.push(...copyLines(blocks[0]!));
        continue;
      }
      if (section === "三個步驟") {
        // Each step's picture (its sentence, then its words) comes before the step: the heading, then picture and step three times.
        const [title, ...steps] = copyLines(blocks[0]!);
        const starts = steps.flatMap((l, i) => (/^\d　/.test(l) ? [i] : []));
        assert.equal(starts.length, 3, "home.md 三個步驟 has three steps");
        // Code blocks 1 to 3: a sentence each; 4 and 5: the words of the second and the third picture (the first has none).
        assert.deepEqual([blocks.length, ...blocks.slice(1, 4).map((b) => b.length)], [6, 1, 1, 1], "home.md 三個步驟: the steps, three sentences, two pictures' words");
        const words = [[], blocks[4]!, blocks[5]!];
        want.push(title!);
        starts.forEach((at, n) => want.push(...copyLines(blocks[1 + n]!), ...copyLines(words[n]!), ...steps.slice(at, starts[n + 1])));
        continue;
      }
      // The example numbers are this proof log's.
      for (const b of blocks) want.push(...copyLines(b, ...(section === "現在有幾張" || section === "結尾" ? ["1,284", "3", "1,031", "2"] : [])));
    }
    wantLines(page, want);
    assert.ok(homeSection(page, "end").includes(`href="/faces">${block("home.md", "結尾", 2)[0]}</a>`));
    // A line all in brackets is a placeholder to copyLines; this one is shown.
    const firstStep = block("home.md", "三個步驟").map((l) => l.trim());
    assert.ok(firstStep.includes("（也可以使用電腦和讀卡機）") && homeSection(page, "get").includes('<span class="or">（也可以使用電腦和讀卡機）</span>'));
    // What #335 took out of home.md: no longer in the copy file, so written here once, to be sure they left the page too.
    notOnPage(
      page,
      "一起建立更值得信任的網路環境。",
      "讓人以為大家都在用。",
      "這些帳號背後是不是真的有那麼多人，只讀內容分不出來。",
      "在 Threads 只能替一個帳號背書。",
      "其他服務可以建立在島民證明上。",
      "島民證明只代表有一個自然人憑證宣稱持有某帳號",
      "這個比例不代表台灣民意",
      "你今天換的這張證明，不只是給自己看的。",
      "怎麼換",
    );
    // What #693 took out.
    notOnPage(page, "你每天看到的討論、動態，背後有多少是真正的台灣人？", "一則留言的帳號", "我們需要更多可以驗證的資訊", "真實台灣人的討論空間", "持有者", "如何換");
    // What #717 took out: the brand line above the headline, the second link and the line of what it needs on the
    // first screen; the fourth step and the two lines under the steps; the mechanism, its figure, the three principles
    // and the slogan of 不必公開你是誰; /why's heading; the ratio bar and the dots; the old end.
    notOnPage(
      page,
      "看其他人的島民證明",
      "需要實體的自然人憑證，和有 NFC 的手機；或讀卡機和電腦。",
      "如何取得島民證明",
      "還沒有自然人憑證？",
      "島民證明只接受本國國民的自然人憑證。",
      "保護隱私，也能建立信任",
      "只送出這一份證明",
      "保護個資",
      "自願參與",
      "無關政治傾向",
      "只能替一個 Threads 帳號背書。",
      "看一張島民證明的樣子",
      "卻不一定看得清它的來源。",
      "看完整的說明",
      "假扮台灣人的成本就越高。",
      "張寫著 Threads 帳號的島民證明",
      "超過三個月沒有用自然人憑證簽署",
      "從我們自己開始。",
    );
    assert.ok(!/class="(ratio|dot-field|rings|crowd)"/.test(page), "no ratio bar and no dots");

    for (const [href, words] of [
      ["/proof", "更新我的島民證明"],
      ["/proof-log", "看大家的島民證明"],
      ["/how", "怎麼做到的"],
      ["/why", "為什麼需要島民證明？"],
      ["/faq", "更多常見問題"],
    ]) {
      assert.match(page, new RegExp(`<a href="${href}"( data-count="start_card_proof")?>${words}</a>`), `the page links ${words} to ${href}`);
    }
    // The one main action, on the first screen and at the end; the link to update one, under each.
    assert.equal(page.split(`<a class="${buttonVariants({ size: "xl" })} big" href="/proof" data-count="start_card_proof">取得我的島民證明</a>`).length - 1, 2);
    assert.equal(page.split('<p class="again">已經有島民證明了？<a href="/proof" data-count="start_card_proof">更新我的島民證明</a></p>').length - 1, 2);
    // The steps' titles are no links.
    assert.ok(!homeSection(page, "get").includes("<a "), "no link in the three steps");
    // The six questions fold, each its own <details>, in home.md's order.
    const ids = codeBlocks(copySection("home.md", "常見問題"))[1]!;
    const summaries = [...page.matchAll(/<details><summary>([^<]*)<\/summary>/g)].map((m) => m[1]);
    assert.deepEqual(summaries, ids.map((id) => faq.find((q) => q.id === id)!.question));

    const { title, site, summary } = previewOf("home.md", "連結被貼出去時的預覽");
    assert.equal(firstMatch(TITLE_TAG, page), "島民證明｜iamreal.tw");
    assert.ok(copySection("home.md", "連結被貼出去時的預覽").includes("`島民證明｜iamreal.tw`"), "home.md gives the <title>");
    assert.deepEqual([firstMatch(OG_TITLE, page), firstMatch(OG_SITE, page), firstMatch(OG_DESCRIPTION, page)], [title, site, summary]);
    const first = copyLines(block("home.md", "第一屏"));
    assert.equal(summary, `${first[0]!}${first[1]!}。${first[2]!}`, "the summary is the headline and the sentence under it");
  });

  test("every figure: one sentence for a screen reader, what is drawn hidden from it; nothing moves", async () => {
    await homeWorld();
    const { page } = await getPage(worker, "/");
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    const said = FIGURES.map(([section, n]) => {
      const b = block("home.md", section, n);
      assert.equal(b.length, 1, `home.md ${section}: a figure's one sentence`);
      return b[0]!;
    });
    // Each figure: its sentence, then a drawing hidden from a screen reader. The deck's is inside the box that also
    // holds the empty card, which is not hidden (the test of the cards).
    const figures = [...main.matchAll(/<figure class="[^"]*">\n?<figcaption class="sr">([^<]*)<\/figcaption>\n?(?:<div class="stack">\n?)?<div class="[^"]*" aria-hidden="true">/g)].map((m) => m[1]);
    assert.deepEqual(figures, said);
    assert.equal(main.split("<figure").length - 1, said.length, "no figure without its sentence");
    const svgs = [...main.matchAll(/<svg\b[^>]*>/g)].map((m) => m[0]);
    assert.ok(svgs.length >= 3, "the card's faces are drawn");
    for (const svg of svgs) assert.match(svg, /aria-hidden="true"/, "a screen reader does not read the drawings");
    // Nothing that moves by itself.
    assert.ok(!/<video|autoplay|<script|class="[^"]*\b(pulse|animate)/.test(main));
  });

  test("the first screen: the headline, a profile on Threads with nothing beside its account, the island proof card under it, the two lines", async () => {
    await homeWorld();
    const { page } = await getPage(worker, "/");
    const first = copyLines(block("home.md", "第一屏"));
    const hero = homeSection(page, "hero");
    assert.ok(hero.includes(`<h1 class="headline"><span class="line">${first[0]}</span><span class="line">${first[1]}</span></h1><p class="lede">${first[2]}</p>`), "the headline in its two lines, then the sentence");
    // The card is the component of the page of a card (src/pages/proof-card.ts), with home.md's fixed example.
    const [, ordinalLine, checked, , , account] = copyLines(block("home.md", "第一屏", 3));
    const card = proofCard({ account: account!.slice(1), checkedOn: parseDay(checked!.slice(0, 10))!, ordinal: Number(/\d+/.exec(ordinalLine!)![0]) }).text;
    assert.deepEqual([account, checked!.slice(0, 10), ordinalLine], ["@alice", "2026-11-06", "第 128 張"]);
    assert.ok(hero.includes(card), "the first screen draws the card with proofCard");
    // The profile above the card: the account alone on its line, no mark in it; the link is this site's address of the example card.
    const profile = /<div class="profile">([\s\S]*?)<\/div><\/div><div class="proof-card/.exec(hero)?.[1] ?? "";
    assert.ok(profile.includes('<span class="handle">@alice</span>'), "the account, with nothing after it");
    assert.ok(!/<svg|tick|✓|✔|☑/.test(profile), "no mark in the profile");
    assert.ok(profile.includes(`${testSiteCardAddress("7K2Q9FM4XD")}</p>`), "the link under the bio is the card's address on this site");
    // No link's mark before an address, here or in the picture of step 3 (home.md, 第一屏, 三個步驟).
    assert.ok(profile.includes(`<p class="link-row boxed">${testSiteCardAddress("7K2Q9FM4XD")}</p>`) && !page.includes("link-icon"), "the address alone in its frame");
    // Under the drawing, the two lines (home.md, 兩行介紹: written once, the page's from src/pages/layout.ts), then the link for a holder.
    const lines = intro();
    assert.deepEqual([...INTRO], [...lines]);
    assert.ok(hero.includes(`</figure><div class="intro"><p>${lines[0]}</p><p>${lines[1]}</p></div><p class="again">`));
    assert.ok(block("home.md", "第一屏", 4).includes("〈兩行介紹〉"));
  });

  test("the cards: a deck of seven with the example accounts, the first three in a fan, and under them the empty card with the button; a small card with no words beside the third, sixth and ninth comment; a row at the end", async () => {
    await homeWorld();
    const { page } = await getPage(worker, "/");
    const fan = homeSection(page, "tally");
    // home.md writes one card's words, and then which account and number each of the seven has, from the top one down.
    const [, ordinalLine, checked, , , account] = copyLines(block("home.md", "現在有幾張", 2));
    const listed = [...copySection("home.md", "現在有幾張").matchAll(/`@([a-z_.]+)`（(?:第 )?(\d+)(?: 張)?）/g)].map((m) => ({ account: m[1]!, ordinal: Number(m[2]) }));
    assert.equal(listed.length, 7, "home.md 現在有幾張 lists seven cards");
    assert.deepEqual([`@${listed[0]!.account}`, `第 ${listed[0]!.ordinal} 張`], [account, ordinalLine], "the card home.md writes out is the top one");
    assert.equal(new Set(listed.map((c) => c.account)).size, 7);
    assert.equal(new Set(listed.map((c) => c.ordinal)).size, 7);
    // Without the script the first three are the fan, by their classes, and the rest are not shown; the cards are
    // the component of the page of a card, hidden from a screen reader together.
    const at = ["front", "right", "left"];
    const cards = listed.map((c, i) => `<div${i < 3 ? ` class="${at[i]}"` : ""}>${proofCard({ account: c.account, checkedOn: parseDay(checked!.slice(0, 10))!, ordinal: c.ordinal }, { lazy: true }).text}</div>`);
    // The empty card is under them, outside what is hidden: its words and its button are read and can be reached.
    const [nextFirst, nextSecond, button] = copyLines(block("home.md", "現在有幾張", 3));
    const next = `<div class="next"><p>${nextFirst}<br/>${nextSecond}</p><a class="${buttonVariants({ size: "lg" })}" href="/proof" data-count="start_card_proof">${button}</a></div>`;
    assert.ok(fan.includes(`<figure class="fan"><figcaption class="sr">${block("home.md", "現在有幾張", 1)[0]}</figcaption><div class="stack"><div class="cards" aria-hidden="true">${cards.join("")}</div>${next}</div><p class="example">${block("home.md", "現在有幾張", 4)[0]}</p></figure>`), "the deck: seven cards, the empty card, the line under them");
    assert.equal(page.split('<div class="cards" aria-hidden="true">').length - 1, 2, "the deck's cards and the row's, each hidden as one");
    assert.ok(!next.includes("aria-hidden") && !/<div class="(stack|next)"[^>]*aria-hidden/.test(fan) && !/<figure class="fan"[^>]*aria-hidden/.test(fan), "nothing around the button is hidden from a screen reader");
    // The button is the first screen's, smaller: the same words, the same address, counted the same.
    assert.ok(copyLines(block("home.md", "第一屏")).includes(button!), "home.md: the first screen has the same button");
    assert.equal(page.split(`<a class="${buttonVariants({ size: "lg" })}" href="/proof" data-count="start_card_proof">取得我的島民證明</a>`).length - 1, 1, "once: the empty card's");
    // The thread: an avatar of its own for every comment, and then every comment the same, a small card the only difference (design/DESIGN.md, 插圖).
    const comments = [...homeSection(page, "reason").matchAll(/<li><span class="avatar a(\d+)" aria-hidden="true"><\/span><div><span class="who"><\/span><p>([^<]*)<\/p><span class="acts">(?:<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="[^"]*"><\/path><\/svg>){4}<\/span><\/div>(.*?)<\/li>/gs)].map((c) => [c[0], c[2]!, c[3]!, c[1]!] as const);
    // Which avatar a comment has goes by where it is in the thread, never by its card: neighbours differ, and those with a card have no avatars of their own.
    const avatars = comments.map((c) => Number(c[3]));
    assert.equal(new Set(avatars).size, avatars.length, "no two comments have the same avatar");
    const author = Number(/<div class="op"><span class="avatar a(\d+)"/.exec(homeSection(page, "reason"))?.[1]);
    assert.ok(author >= 1 && !avatars.includes(author), "and none has the author's: no comment reads as the author's own");
    for (const c of comments) assert.equal(c[0].replace(cardFace().text, "").replace(/a\d+"/, 'aN"').replace(c[1], ""), comments[0]![0].replace(/a\d+"/, 'aN"').replace(comments[0]![1], ""), "a comment with a card is drawn as one without, but for the card");
    assert.deepEqual(
      comments.map((c) => c[1]),
      block("home.md", "為什麼", 3),
    );
    assert.deepEqual(
      comments.flatMap((c, i) => (c[2]!.includes(cardFace().text) ? [i + 1] : [])),
      [3, 6, 9],
    );
    assert.ok(copySection("home.md", "為什麼").includes("旁邊有小卡的是第 3、6、9 則"));
    // The row draws the whole face of each card, not the part a small card beside a comment shows.
    const row = homeSection(page, "end");
    assert.notEqual(cardFace(undefined, { whole: true }).text, cardFace().text);
    assert.ok(row.split(cardFace(undefined, { whole: true }).text).length - 1 >= 8 && !row.includes(cardFace().text), "a row of cards with no words");
    // The steps' drawings: a hand holding a phone against the card with its chip, and the arcs, drawn in one picture with no <text>;
    // one whole box about @alice and its caret, the example account's grey avatar, as on the first screen.
    const steps = homeSection(page, "get");
    const stepOne = /<div class="draw card-phone" aria-hidden="true">(<svg viewBox="0 0 150 110" aria-hidden="true" focusable="false">.*?<\/svg>)<\/div>/s.exec(steps)?.[1] ?? "";
    for (const part of ["id-card", "chip", "on-chip", "hand", "sleeve", "phone", "letters", "thumb"]) assert.equal(stepOne.split(`class="${part}"`).length - 1, 1, `step 1 draws the ${part} once`);
    assert.doesNotMatch(stepOne, /<text|<image|href|style=|fill=|stroke=/, "its letters are outlines, and its colours the style sheet's");
    assert.ok(steps.includes('<span class="box"><span class="typed">@alice</span><i class="caret"></i></span>'));
    // @alice, drawn by itself, has the grey avatar in both places: no colour of a thread's.
    assert.ok(homeSection(page, "hero").includes('<span class="avatar"></span>'));
    assert.ok(steps.includes('<span class="avatar" aria-hidden="true"></span><b>@alice</b>'));
  });

  test("outside 常見問題, the home page has none of the words GLOSSARY.md keeps off it", async () => {
    await homeWorld();
    const { page } = await getPage(worker, "/");
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    const qa = homeSection(main, "qa");
    const text = squash(visibleText(main.replace(qa, "")));
    for (const word of ["換", "宣告", "宣稱", "過卡", "掛上", "掛到", "零知識證明", "證明紀錄", "名額", "收回", "更換", "卡片只能"]) assert.ok(!text.includes(word), `the home page does not write ${word}`);
  });

  test("the two numbers follow the proof log: a declaration, a withdrawal, and a last card proof 90 and 91 days ago", async () => {
    await freshProofLog(worker, { clearedOn: CLEARED_ON });
    const root = await publishG3(worker);
    const numbers = async (): Promise<string[]> => {
      const { page } = await getPage(worker, "/");
      const text = (html: string): string => visibleText(html).replace(/\s+/g, " ");
      const stat = text(/<p class="stat">.*?<\/p>/s.exec(page)?.[0] ?? "");
      const recent = text(/<p class="recent">.*?<\/p>/s.exec(page)?.[0] ?? "");
      const end = text(/<section class="end">.*?<\/h2>/s.exec(page)?.[0] ?? "");
      const first = /現在有 ([\d,]+) 張島民證明/.exec(stat)?.[1] ?? "";
      // The end says the first number again.
      assert.equal(/現在有 ([\d,]+) 張島民證明。/.exec(end)?.[1], first);
      return [first, /其中 ([\d,]+) 張在過去三個月內用自然人憑證簽署過/.exec(recent)?.[1] ?? ""];
    };
    assert.deepEqual(await numbers(), ["0", "0"]);
    const a = newCard();
    await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
    assert.deepEqual(await numbers(), ["1", "1"]);
    await mustSubmit(worker, await sub(worker, newCard(), root, "threads:alice"), "threads first");
    // A card with an account on another platform only is not one of them.
    await mustSubmit(worker, await sub(worker, newCard(), root, "test-example:a-b"), "test-example first");
    assert.deepEqual(await numbers(), ["2", "2"]);
    await mustSubmit(worker, await sub(worker, a, root), "threads withdraw");
    assert.deepEqual(await numbers(), ["1", "1"]);
    // 90 days after that card proof it still counts as recent; 91 days after, it does not. "Today" is Taiwan's date.
    await worker.setClock(new Date(START.getTime() + 90 * DAY_MS + 11 * 3600 * 1000));
    assert.deepEqual(await numbers(), ["1", "1"]);
    await worker.setClock(new Date(START.getTime() + 90 * DAY_MS + 12 * 3600 * 1000));
    assert.deepEqual(await numbers(), ["1", "0"]);
  });

  test("a number above 999 is written with a comma", async () => {
    // What the page does with a number is the page's, whatever the proof log has: a proof log of a thousand cards is not built here.
    const { thousands } = await import("../src/pages/html.ts");
    assert.deepEqual([0, 7, 999, 1000, 1284, 1234567].map(thousands), ["0", "7", "999", "1,000", "1,284", "1,234,567"]);
    assert.ok(block("home.md", "現在有幾張").join("\n").includes("1,284"));
  });
});

describe("every page", () => {
  test("the production log: no mark of a test log, and noindex only on the pages under /p/, /threads/ and /hang/; the pages are otherwise the same", async () => {
    await pagesWorld(worker, "2026-11-18", [r("2026-11-06", cardStarting(CARD_A), "threads:alice")], { kind: "production" });
    for (const path of ["/", `/p/${CARD_A}`, "/p/7K2Q9FM4XE", "/threads/@alice", "/threads/@a-b", "/proof-log", "/faq", "/verify", "/check", "/prepare", "/privacy", "/developers", "/why", "/how", "/hang", `/hang/${CARD_A}`]) {
      const { page } = await getPage(worker, path, { test: false });
      const asks = ["/p/", "/threads/", "/hang/"].some((p) => path.startsWith(p));
      assert.equal(page.split("noindex").length - 1, asks ? 1 : 0, `${path}: noindex`);
      assert.ok(!page.includes("上次清空"), path);
    }
    const card = (await getPage(worker, `/p/${CARD_A}`, { test: false })).page;
    wantLines(card, copyLines(cardBlock(), ...ordinal(1)));
    // The production site's domain, as proof-page.md writes it, in both places that write the page's address.
    assert.ok(card.includes('<p class="backlink">iamreal.tw/p/7K2Q9FM4XD</p>') && !card.includes("test.iamreal.tw"));
    const missing = (await getPage(worker, "/p/7K2Q9FM4XE", { test: false })).page;
    assert.ok(missing.includes('<span class="typed">iamreal.tw/p/7K2Q9FM4XE</span>') && !missing.includes("test.iamreal.tw"));
    const hang = (await getPage(worker, `/hang/${CARD_A}`, { test: false })).page;
    assert.ok(hang.includes('<p class="backlink">iamreal.tw/p/7K2Q9FM4XD</p>') && hang.includes('data-copy-text="https://iamreal.tw/p/7K2Q9FM4XD"') && !hang.includes("test.iamreal.tw"));
    const check = (await getPage(worker, "/check", { test: false })).page;
    const domainTitle = block("check.md", "2. ").find((l) => l.startsWith("3 "))!.slice(2);
    assert.ok(domainTitle.endsWith(" iamreal.tw") && check.includes(`${domainTitle}</h2>`) && check.includes("<mark>iamreal.tw/p/7K2Q9FM4XD</mark>") && !check.includes("test.iamreal.tw"), "/check writes the production site's domain");
    const none = await getPage(worker, "/nothing", { test: false });
    assert.equal(none.status, 404);
    wantLines(none.page, copyLines(block("not-found.md", "頁面")));
    // The style sheet's headers are fixed when the Worker is uploaded: a production log's site is in test/proof-files.test.ts.
  });

  test("the test log: the mark says the date of the setting, as design/copy/test-site.md writes it", async () => {
    await freshProofLog(worker, { clearedOn: "2026-12-31" });
    const page = await (await worker.fetch("/")).text();
    assert.ok(page.includes(testProofLogMark("2026-12-31")));
    assert.equal(testProofLogMark("2026-12-31"), '<p class="test-proof-log">測試的證明紀錄　不定期清空，上次清空：<time>2026-12-31</time></p>');
    assert.equal(testProofLogLine("2026-12-31"), "測試的證明紀錄　不定期清空，上次清空：2026-12-31");
    // A date that is not one: the test site serves no page rather than a mark without its date.
    await freshProofLog(worker, { clearedOn: "soon" });
    assert.equal((await worker.fetch("/")).status, 500);
    assert.equal((await worker.fetch("/p/7K2Q9FM4X")).status, 500);
    assert.equal((await worker.fetch("/nothing")).status, 500);
  });

  test("what the address has is escaped", async () => {
    await exampleCards(false);
    for (const path of ["/p/%3Cb%3Ex%22%27&amp;", "/p/javascript:alert(1)", "/p/%3Cscript%3Ealert(1)%3C/script%3E", "/p/%E5%B3%B6", "/threads/@%3Cb%3Ex%22%27", "/threads/@javascript:alert(1)", "/proof-log?q=%3Cb%3Ex%22%27"]) {
      const { status, page } = await getPage(worker, path, { cache: path.startsWith("/p/") ? "no-store" : undefined });
      assert.equal(status, path.startsWith("/proof-log") ? 200 : 404, path);
      assert.ok(!page.includes("<b>x") && !page.includes(`x"'`) && !page.includes('href="javascript') && !page.includes('src="javascript'), `${path}: escaped`);
    }
    assert.ok((await getPage(worker, "/p/%3Cb%3Ex%22%27&amp;", { cache: "no-store" })).page.includes("test.iamreal.tw/p/&lt;b&gt;x&quot;&#x27;&amp;amp;"), "the address written back is escaped (React writes &quot; and &#x27;)");
    assert.ok((await getPage(worker, "/proof-log?q=%3Cb%3Ex%22")).page.includes('value="&lt;b&gt;x&quot;"'), "the lookup box's value is escaped");
    // A NUL is written as U+FFFD, as the Go backend's html/template wrote it, in text and in a value.
    for (const [path, want] of [["/p/a%00b", "test.iamreal.tw/p/a\uFFFDb"], ["/proof-log?q=a%00b", 'value="a\uFFFDb"']] as const) {
      const { page } = await getPage(worker, path, { cache: path.startsWith("/p/") ? "no-store" : undefined });
      assert.ok(page.includes(want) && !page.includes("\0"), `${path}: the NUL is U+FFFD`);
    }
    // The page for what is no page writes nothing of the address back.
    const none = (await getPage(worker, "/%3Cb%3Ex%22%27?q=%3Ci%3E")).page;
    assert.ok(!none.includes("<b>x") && !none.includes("&lt;b&gt;") && !none.includes("<i>") && !none.includes("&lt;i&gt;"));
  });

  test("the pages, the style sheet, the script, the typeface, the link preview's image and the icon take GET and HEAD only; HEAD has the headers of GET", async () => {
    await exampleCards(false);
    for (const path of ["/", `/p/${CARD_A}`, "/p/7K2Q9FM4XE", "/nothing", "/pages.css", "/threads/@alice", "/threads/@a-b", "/proof-log", "/faq", "/verify", "/check", "/prepare", "/privacy", "/developers", "/why", "/how", "/hang", `/hang/${CARD_A}`, "/copy.js", "/count.js", FONT_STYLE_PATH, FONT_SLICE_PATH, OG_IMAGE_FILE_PATH, FAVICON_PATH]) {
      // The style sheet, the scripts, the typeface, the image and the icon are files of Static Assets.
      const file = path === "/pages.css" || path === "/copy.js" || path === "/count.js" || path === FONT_STYLE_PATH || path === FONT_SLICE_PATH || path === OG_IMAGE_FILE_PATH || path === FAVICON_PATH;
      const cache = file ? "no-cache" : "public, max-age=60";
      const head = await worker.fetch(path, { method: "HEAD" });
      const found = !["/p/7K2Q9FM4XE", "/nothing", "/threads/@a-b"].includes(path);
      assert.equal(head.status, found ? 200 : 404, `HEAD ${path}`);
      assert.equal(await head.text(), "");
      // A page that is found loads the counts' script (and some another); a file, or a page that is not found, none.
      checkVisitorHeaders(`HEAD ${path}`, head, { cache, script: found && !file });
      for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
        const res = await worker.fetch(path, { method });
        // The pages are the Worker's; the style sheet, the script, the typeface and the image are sent by Static Assets, whose 405 has no
        // Allow. A 405 runs no script: its policy is the pages' without one.
        assert.deepEqual([res.status, res.headers.get("allow")], [405, file ? null : "GET, HEAD"], `${method} ${path}`);
        checkVisitorHeaders(`${method} ${path}`, res, { cache: file ? "no-cache" : "no-store", more: ["allow"] });
      }
    }
  });

  test("the style sheet: site/pages.css, sent by Static Assets without the Worker, with the pages' headers and an ETag to ask again by", async () => {
    await freshProofLog(worker, { clearedOn: CLEARED_ON });
    await worker.seen();
    const res = await worker.fetch("/pages.css");
    assert.deepEqual([res.status, res.headers.get("content-type")], [200, "text/css; charset=utf-8"]);
    checkVisitorHeaders("/pages.css", res, { cache: "no-cache" });
    const css = await res.text();
    assert.equal(css, readFileSync(join(WORKER_DIR, "site", "pages.css"), "utf8"));
    // Nothing of another origin, and no script: the one address is the typeface's style sheet of this site, which it imports (test/style-sheet.test.ts).
    assert.doesNotMatch(css, /https?:|expression\(/i);
    assert.deepEqual([...css.matchAll(/@import\b[^;]*;/g)].map((m) => m[0]), [`@import url("${FONT_STYLE_PATH}");`]);
    assert.deepEqual([...css.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]), [`"${FONT_STYLE_PATH}"`]);
    const etag = res.headers.get("etag");
    assert.match(etag ?? "", /^"[0-9a-f]+"$/);
    const again = await worker.fetch("/pages.css", { headers: { "If-None-Match": etag! } });
    assert.equal(again.status, 304);
    checkVisitorHeaders("/pages.css again", again, { cache: "no-cache" });
    assert.deepEqual(await worker.seen(), [], "the Worker's code ran for neither request");
  });

  test("the typeface: the slices of design/fonts/web/ and their style sheet, sent by Static Assets without the Worker, with the pages' headers and an ETag to ask again by", async () => {
    await freshProofLog(worker, { clearedOn: CLEARED_ON });
    await worker.seen();
    const style = await worker.fetch(FONT_STYLE_PATH);
    assert.deepEqual([style.status, style.headers.get("content-type")], [200, "text/css; charset=utf-8"]);
    checkVisitorHeaders(FONT_STYLE_PATH, style, { cache: "no-cache" });
    const css = await style.text();
    assert.equal(css, readFileSync(fontSource(FONT_STYLE_FILE), "utf8"), "the style sheet of design/fonts/web/");
    // Each @font-face's slice, at the address its relative URL gives under /fonts/.
    const slices = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]!);
    assert.ok(slices.length > 1 && slices.every((s) => /^GenRyuMin2TW-B\.\d{3}\.woff2$/.test(s)), "the check read the slices' addresses");
    for (const slice of slices) {
      const res = await worker.fetch(new URL(slice, new URL(FONT_STYLE_PATH, "https://x/")).pathname);
      assert.equal(res.status, 200, slice);
      assert.match(res.headers.get("content-type") ?? "", /^font\/woff2\b/);
      checkVisitorHeaders(slice, res, { cache: "no-cache" });
      assert.ok(Buffer.from(await res.arrayBuffer()).equals(readFileSync(join(FONT_SOURCE_DIR, slice))), `${slice} is the one of design/fonts/web/, byte for byte`);
    }
    const res = await worker.fetch(FONT_SLICE_PATH);
    const etag = res.headers.get("etag");
    assert.match(etag ?? "", /^"[0-9a-f]+"$/);
    const again = await worker.fetch(FONT_SLICE_PATH, { headers: { "If-None-Match": etag! } });
    assert.equal(again.status, 304);
    checkVisitorHeaders(`${FONT_SLICE_PATH} again`, again, { cache: "no-cache" });
    // Nothing else under /fonts/ is a file, and the Worker does not answer for it either.
    assert.equal((await worker.fetch("/fonts/GenRyuMin2TW-R.woff2")).status, 404);
    assert.deepEqual(await worker.seen(), [], "the Worker's code ran for none of the requests");
  });

  test("the link preview's image: design/screens/og-image.png, 1200 by 630, sent by Static Assets without the Worker, with the pages' headers and an ETag to ask again by", async () => {
    await freshProofLog(worker, { clearedOn: CLEARED_ON });
    await worker.seen();
    const res = await worker.fetch(OG_IMAGE_FILE_PATH);
    assert.deepEqual([res.status, res.headers.get("content-type")], [200, "image/png"]);
    checkVisitorHeaders(OG_IMAGE_FILE_PATH, res, { cache: "no-cache" });
    const png = Buffer.from(await res.arrayBuffer());
    assertSameBytes(png, readFileSync(join(WORKER_DIR, "..", "design", "screens", "og-image.png")), "design/screens/og-image.png, byte for byte");
    // The PNG signature, then the IHDR chunk: its width and height (https://www.w3.org/TR/png-3/#11IHDR). The pages say the same.
    assert.ok(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && png.toString("latin1", 12, 16) === "IHDR", "a PNG");
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
    const etag = res.headers.get("etag");
    assert.match(etag ?? "", /^"[0-9a-f]+"$/);
    const again = await worker.fetch(OG_IMAGE_FILE_PATH, { headers: { "If-None-Match": etag! } });
    assert.equal(again.status, 304);
    checkVisitorHeaders(`${OG_IMAGE_FILE_PATH} again`, again, { cache: "no-cache" });
    // The address the pages give, with the image's hash as a query (#631): the same file, still without the Worker.
    const versioned = await worker.fetch(OG_IMAGE_PATH);
    assert.deepEqual([versioned.status, versioned.headers.get("content-type"), versioned.headers.get("etag")], [200, "image/png", etag]);
    checkVisitorHeaders(OG_IMAGE_PATH, versioned, { cache: "no-cache" });
    assertSameBytes(await versioned.arrayBuffer(), png, `${OG_IMAGE_PATH}: the same image`);
    assert.deepEqual(await worker.seen(), [], "the Worker's code ran for none of the requests");
  });

  test("the address of the link preview's image is computed when the image changes, not on each request: src/pages/og-image-path.ts is the one scripts/site-files.ts writes from design/screens/og-image.png", () => {
    assert.equal(readFileSync(OG_IMAGE_PATH_FILE, "utf8"), ogImagePathModule(), "run scripts/site-files.ts after changing design/screens/og-image.png");
    assert.ok(ogImagePathModule().includes(JSON.stringify(OG_IMAGE_PATH)));
  });

  test("the icon: site/favicon.ico, the mark at 16, 32 and 48 pixels, sent by Static Assets without the Worker, with the pages' headers and an ETag to ask again by", async () => {
    await freshProofLog(worker, { clearedOn: CLEARED_ON });
    await worker.seen();
    const res = await worker.fetch(FAVICON_PATH);
    assert.equal(res.status, 200);
    // Static Assets names the type from the extension, as it does for the other files.
    assert.match(res.headers.get("content-type") ?? "", /^image\/(x-icon|vnd\.microsoft\.icon)$/);
    checkVisitorHeaders(FAVICON_PATH, res, { cache: "no-cache" });
    const ico = Buffer.from(await res.arrayBuffer());
    assert.ok(ico.equals(readFileSync(join(WORKER_DIR, "site", "favicon.ico"))), "site/favicon.ico, byte for byte");
    assert.deepEqual(icoImages(ico).map((i) => i.size), [16, 32, 48]);
    const etag = res.headers.get("etag");
    assert.match(etag ?? "", /^"[0-9a-f]+"$/);
    const again = await worker.fetch(FAVICON_PATH, { headers: { "If-None-Match": etag! } });
    assert.equal(again.status, 304);
    checkVisitorHeaders(`${FAVICON_PATH} again`, again, { cache: "no-cache" });
    assert.deepEqual(await worker.seen(), [], "the Worker's code ran for neither request");
  });

  test("what is not a page is the 404 page of design/copy/not-found.md, with what every page has; under /api/ it stays the API's answer", async () => {
    await freshProofLog(worker, { clearedOn: CLEARED_ON });
    const lines = copyLines(block("not-found.md", "頁面"));
    assert.deepEqual(lines, ["找不到這一頁", "這個網址沒有對到任何頁面。請確認網址有沒有抄錯。", "回到首頁"]);
    // Among them what is near a page but none: a slash too many, another case, the path of the proof log's files on
    // the data domain (the old back end had its files on this domain), a page of an account without its @.
    for (const path of ["/index.html", "/pages.css/", "/favicon.ico/", "/P/7K2Q9FM4XD", "/p", "/FAQ", "/faq/", "/proof-log/", "/proof-log/fingerprints.jsonl", "/verify/", "/threads/alice", "/threads", "/copy.js/", "/nothing?q=1"]) {
      // getPage checks the headers (noindex among them), the mark of the test log with its date, the navigation bar and the foot.
      const { status, page } = await getPage(worker, path);
      assert.equal(status, 404, path);
      wantLines(page, lines);
      assert.ok(page.includes('<h1 class="title">找不到這一頁</h1>') && page.includes('<a href="/">回到首頁</a>'), path);
      assert.equal(firstMatch(TITLE_TAG, page), "找不到這一頁｜島民證明");
      wantPreview(page, "找不到這一頁", "島民證明 iamreal.tw");
    }
    // The proof log is not asked: with an object that answers nothing, the page is the same.
    await worker.proofLog.setStoredSchemaVersion("another");
    await worker.proofLog.restart();
    try {
      assert.equal((await getPage(worker, "/nothing")).status, 404);
    } finally {
      await worker.proofLog.setStoredSchemaVersion("the build's");
      await worker.proofLog.restart();
    }
    // Nothing but the pages is cached, and what is not there under /api/ is the API's own 404.
    for (const [path, method] of [["/api/v1/config", "GET"], ["/api/v1/challenges", "POST"], ["/api/v1/nothing", "GET"]] as const) {
      assert.equal((await worker.fetch(path, { method })).headers.get("cache-control"), "no-store", path);
    }
    const api = await worker.fetch("/api/v1/nothing");
    assert.deepEqual([api.status, api.headers.get("content-type"), api.headers.get("x-robots-tag")], [404, "application/json", null]);
  });
});
