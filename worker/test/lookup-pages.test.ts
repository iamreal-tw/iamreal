// The page of a Threads account (/threads/@<name>) and the proof log page
// (/proof-log), through the Worker's HTTP (test/harness.ts): every sentence
// design/copy/ has for the case (account-page.md, proof-log-page.md), in order,
// read from the copy files; the redirects, the 404s, the lookup box, the
// list a page at a time. The cases are the Go backend's
// (e159ab9:server/visitor_test.go).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { runInNewContext } from "node:vm";
import { buttonVariants } from "iamreal-ui/button.tsx";
import { parseDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { WORKER_DIR } from "./build.ts";
import { block, codeBlocks, copyLines, copySection, notOnPage, previewOf, readCopy, unescapeHtml, wantLines, wantPreview } from "./copy.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CARD_A, CARD_B, CLEARED_ON, attributesOf, cardStarting, checkVisitorHeaders, element, elements, getPage, pagesWorld, r, wantOwnerSettingsEntry } from "./pages.ts";
import { freshProofLog, mustSubmit, newCard, publishCrl, publishG3, sub, tw, wantError } from "./records.ts";

/** What a page's copy file says of its preview's image: the one image of every page (proof-page.md, section 7, 預覽圖). */
const SAME_IMAGE_NOTE = "圖是每一頁同一張（`proof-page.md`「預覽圖」）";

let worker: TestWorker;
before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
});
after(() => worker.close());

/**
 * The proof log of the copy files' examples (test/pages.test.ts): card A gives
 * its place to @alice from 2026-08-01, last card proof 2026-11-06; with
 * `withB`, card B gives its place to @alice too, from a later date than A.
 */
async function exampleCards(withB: boolean): Promise<void> {
  const a = cardStarting(CARD_A);
  const b = cardStarting(CARD_B);
  const recs = [r("2026-03-02", a, "threads:bob"), r("2026-05-10", a, "threads:bob"), r("2026-08-01", a, "threads:alice"), r("2026-09-01", b, "threads:alice"), r("2026-11-06", a, "threads:alice"), r("2026-11-15", b, "threads:alice")];
  await pagesWorld(worker, "2026-11-18", withB ? recs : recs.filter((x) => x.card === a));
}

/** Checks the one embed of the page, as it is decided (sandbox without allow-scripts, no referrer, credentialless). */
function wantEmbed(page: string, username: string): void {
  const want = `<iframe class="threads-profile" src="https://www.threads.com/@${username}/embed/" title="Threads 個人檔案：@${username}" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" credentialless></iframe>`;
  assert.equal(page.split("<iframe").length - 1, 1, "one frame");
  // Right under the heading; after it only the small line whose link is the way to the profile on Threads (account-page.md).
  assert.ok(page.includes(`</h2>\n${want}\n<p class="small to-profile">看不到個人檔案？<a href="https://www.threads.com/@${username}">到 Threads 上看</a></p>\n</section>`), `the frame is ${want}, right under the heading, with the line to the profile after it`);
}

/** account-page.md section 3's line of no card. */
const noCard = (): string => copyLines(block("account-page.md", "3. "))[1]!;

/** The project's own words, which a visitor cannot read (GLOSSARY.md, the 對外 lines of 宣告 and 過卡): on no page of an account. */
const INNER_WORDS = ["宣告", "過卡"];

describe("the page of an account", () => {
  test("one card: section 1 of account-page.md, the profile, the link to the card, the preview", async () => {
    await exampleCards(false);
    const { status, page } = await getPage(worker, "/threads/@alice");
    assert.equal(status, 200);
    wantLines(page, copyLines(block("account-page.md", "1. ", 0)));
    notOnPage(page, ...INNER_WORDS);
    wantEmbed(page, "alice");
    assert.ok(page.includes(`<a href="/p/${CARD_A}">看這張島民證明</a>`), "the link to the card");
    // The account the largest words of the first screen (account-page.md): one size smaller past 12 characters.
    assert.ok(page.includes('<span class="account">@alice</span>'), "@alice is at the full size");
    const { title, site } = previewOf("account-page.md", "5. ");
    wantPreview(page, title, site);
    // getPage (pages.ts) checks the image on every page with a preview; the copy file points at the same image.
    assert.ok(copySection("account-page.md", "5. ").includes(SAME_IMAGE_NOTE), "account-page.md section 5: the image of every page");
  });

  test("two cards: section 2, by the date from which, not by the last card proof", async () => {
    // Card B's last card proof is the more recent; it is second all the same.
    await exampleCards(true);
    const { page } = await getPage(worker, "/threads/@alice");
    wantLines(page, copyLines(block("account-page.md", "2. ", 0)));
    wantEmbed(page, "alice");
    // Gone with the layout of the page of a card: the owner's question and the line on the scoped IDs.
    notOnPage(page, "承認的是哪一張", "每張自然人憑證對應到唯一的島民編號", ...INNER_WORDS);
  });

  test("a last card proof today is written 今天", async () => {
    await pagesWorld(worker, "2026-11-18", [r("2026-11-18", cardStarting(CARD_A), "threads:alice")]);
    const { page } = await getPage(worker, "/threads/@alice");
    wantLines(page, ["島民編號 7K2Q9FM4XD 開頭 看這張島民證明", "2026-11-18 起", ...copyLines(block("account-page.md", "1. ", 1))]);
    notOnPage(page, "0 天前", ...INNER_WORDS);
  });

  test("no card: section 3, 200, no profile; an account given once and no longer is one of them", async () => {
    await exampleCards(true);
    for (const name of ["bob", "nobody"]) {
      const { status, page } = await getPage(worker, `/threads/@${name}`);
      assert.equal(status, 200);
      wantLines(page, copyLines(block("account-page.md", "3. "), "@alice", `@${name}`));
      assert.ok(!page.includes("<iframe"), "no profile with no card");
      notOnPage(page, ...INNER_WORDS);
    }
  });

  test("several cards with the same short ID: each under as many characters as tell them apart", async () => {
    const m1 = cardStarting("7K2Q9FM4XD3A");
    const m2 = cardStarting("7K2Q9FM4XD3B");
    await pagesWorld(worker, "2026-11-18", [r("2026-11-01", m2, "threads:alice"), r("2026-11-06", m1, "threads:alice")]);
    const { page } = await getPage(worker, "/threads/@alice");
    wantLines(page, ["島民編號 7K2Q9FM4XD3B 開頭 看這張島民證明 2026-11-01 起", "島民編號 7K2Q9FM4XD3A 開頭 看這張島民證明 2026-11-06 起"]);
  });

  test("an account on another platform of the test log is not one on Threads", async () => {
    await pagesWorld(worker, "2026-11-18", [r("2026-11-01", cardStarting(CARD_A), "test-example:alice")]);
    wantLines((await getPage(worker, "/threads/@alice")).page, copyLines(block("account-page.md", "3. ")));
  });

  test("a name with uppercase letters is redirected (301) to lowercase; one not in the Threads format is the page of section 4, 404, with no profile and no preview, its name not written back; neither asks the proof log's object", async () => {
    await exampleCards(false);
    const notAName = copyLines(block("account-page.md", "4. "));
    const cases = async (): Promise<void> => {
      for (const [typed, to] of [["Alice", "/threads/@alice"], ["ALICE", "/threads/@alice"], ["Carol.TW", "/threads/@carol.tw"]] as const) {
        const res = await worker.fetch(`/threads/@${typed}`, { redirect: "manual" });
        assert.deepEqual([res.status, res.headers.get("location")], [301, to], `@${typed}`);
        checkVisitorHeaders(`@${typed}`, res, { cache: "public, max-age=60", more: ["location"] });
      }
      for (const inUrl of ["a-b", "", "a%20b", "a".repeat(31), "%C3%A5lice", "a/b", "%3Cb%3Ex%22%27", "javascript:alert(1)"]) {
        const { status, page } = await getPage(worker, `/threads/@${inUrl}`);
        assert.equal(status, 404, `@${inUrl}`);
        wantLines(page, notAName);
        notOnPage(page, copyLines(block("account-page.md", "3. "))[1]!);
        assert.ok(page.includes('<a href="/proof-log#q">查一個 Threads 帳號</a>') && !page.includes("<iframe"), `@${inUrl}: the link to the lookup, no profile`);
        assert.ok(!page.includes("<b>x") && !page.includes("&lt;b&gt;") && !page.includes("javascript"), `@${inUrl}: not written back`);
        wantPreview(page, notAName[0]!, null);
      }
    };
    await cases();
    // Without @: no page of an account.
    assert.equal((await getPage(worker, "/threads/alice")).status, 404);

    await worker.proofLog.setStoredSchemaVersion("another");
    await worker.proofLog.restart();
    try {
      const logged = worker.logLines().length;
      const failed = await worker.fetch("/threads/@alice");
      assert.equal(failed.status, 500);
      checkVisitorHeaders("a page that failed", failed, { cache: "no-store" });
      // The one line about it names the page, never the account.
      assert.deepEqual(worker.logLines().slice(logged).map((l) => JSON.parse(l)), [{ event: "internal_error", page: "account", where: "schema", error: "Error" }]);
      await cases();
    } finally {
      await worker.proofLog.setStoredSchemaVersion("the build's");
      await worker.proofLog.restart();
    }
  });
});

describe("preparing a Threads message", () => {
  test("a proof leads to its account's page with two unselected choices and full messages for manual copying", async () => {
    await exampleCards(true);
    const path = "/threads/@alice/settings";
    const proof = (await getPage(worker, `/p/${CARD_A}`)).page;
    const entry = block("proof-page.md", "4. ", 1)[2]!;
    const [, question, link, href] = /^(.+)\[([^\]]+)\]\(([^)]+)\)$/.exec(entry)!;
    assert.equal(href, path);
    const start = proof.indexOf('<section class="bottom">');
    const bottom = proof.slice(start, proof.indexOf("</section>", start));
    assert.ok(bottom.includes(`<p class="small"><span id="owner-account-0">${question}</span><a class="owner-settings-link" href="${path}" aria-describedby="owner-account-0">${link}</a></p>`));
    assert.equal(proof.split('class="owner-settings-link"').length - 1, 1);
    const { status, page } = await getPage(worker, path);
    assert.equal(status, 200);
    assert.match(page, /<script src="\/copy\.js" defer><\/script>/);
    assert.doesNotMatch(page, /<iframe|<form|\schecked[\s>]/);
    assert.equal(elements(page, "input", 'type="radio"', 'name="scope"').length, 2);
    assert.equal(elements(page, "input", 'type="radio"', 'name="proof"').length, 2);
    const [title, account, none, only, restore, choose, , view, label, hint, invalid, copy, copied, confirmation, toThreads] = block("account-owner-settings.md", "準備 Threads 私訊");
    const [noneMessage, onlyMessage, restoreMessage] = block("account-owner-settings.md", "準備 Threads 私訊", 1);
    wantLines(page, [title!, account!, none!, only!, choose!, view!, label!, hint!, invalid!, noneMessage!, onlyMessage!, copy!, confirmation!, toThreads!]);
    notOnPage(page, restore!, restoreMessage!);
    const result = page.slice(page.search(/<div [^>]*data-owner-result/), page.indexOf("</main>"));
    assert.equal(element(result, "div", "data-owner-result").attributes.get("class"), "settings-result");
    // Without the script, every message is on the page to select, 不讓 first; the script shows the one chosen, and the button that copies it.
    const fallback = elements(element(result, "div", "data-owner-fallback").inner, "blockquote");
    assert.equal(fallback[0]!.inner, noneMessage);
    assert.deepEqual(attributesOf(fallback[0]!, "class", "data-owner-deny"), { class: "settings-message", "data-owner-deny": "" });
    const shown = element(result, "blockquote", "data-owner-message");
    assert.deepEqual([shown.inner, shown.attributes.has("hidden")], ["", true]);
    // 複製私訊文字: the shared main button, first in its row, hidden until the script shows it.
    const actions = element(result, "div", 'class="settings-copy-actions"').inner;
    assert.match(actions, /^\s*<button /);
    const button = element(actions, "button", "data-owner-copy");
    assert.equal(button.inner, copy);
    assert.deepEqual(attributesOf(button, "type", "data-copied", "hidden", "data-slot"), { type: "button", "data-copied": copied, hidden: "", "data-slot": "button" });
    for (const [id, date] of [[CARD_A, "2026-11-06"], [CARD_B, "2026-11-15"]]) {
      assert.ok(page.includes(`href="/p/${id}" aria-label="${view}（${id}）">${view}</a>`));
      const message = onlyMessage!.replace("（連結）", `https://test.iamreal.tw/p/${id}`);
      assert.ok(result.includes(`<blockquote class="settings-message">${message}</blockquote>`));
      assert.ok(page.includes(`<time>${date}</time>`));
    }
    assert.match(page, /href="https:\/\/www\.threads\.com\/@iamreal\.tw"/);
  });

  test("the settings page uses the same account spelling and empty state as lookup", async () => {
    const redirect = await worker.fetch("/threads/@Alice/settings", { redirect: "manual" });
    assert.deepEqual([redirect.status, redirect.headers.get("location")], [301, "/threads/@alice/settings"]);
    const invalid = await getPage(worker, "/threads/@alice-red/settings");
    assert.equal(invalid.status, 404);
    wantLines(invalid.page, copyLines(block("account-page.md", "4. ")));
    const empty = await getPage(worker, "/threads/@nobody/settings");
    assert.equal(empty.status, 200);
    wantLines(empty.page, [noCard()]);
    assert.doesNotMatch(empty.page, /value="only" disabled|value="clear"/);
    const noProof = (await getPage(worker, "/threads/@nobody")).page;
    wantOwnerSettingsEntry(noProof, "nobody", false);
    assert.doesNotMatch(noProof, /@alice/);
    const [, , , , , choose, , , , hint, invalidLink] = block("account-owner-settings.md", "準備 Threads 私訊");
    const [label] = block("account-owner-settings.md", "準備 Threads 私訊", 2);
    wantLines(empty.page, [label!, invalidLink!]);
    notOnPage(empty.page, choose!, hint!);
    const fieldset = element(empty.page, "fieldset", "data-owner-proofs");
    assert.equal(fieldset.attributes.get("hidden"), "");
    const proofs = fieldset.inner;
    // The box of the link first, under its label: the shared text box (design/ui).
    assert.ok(proofs.trimStart().startsWith(`<label class="settings-link">${label}`));
    const box = element(element(proofs, "label", 'class="settings-link"').inner, "input", "data-owner-link").attributes;
    assert.ok(box.get("type") === "text" && box.get("data-slot") === "input-group-control");
    assert.doesNotMatch(proofs, /<ul\b|<legend\b|name="proof"|owner-link-hint/);
    const post = await worker.fetch("/threads/@alice/settings", { method: "POST" });
    assert.deepEqual([post.status, post.headers.get("allow")], [405, "GET, HEAD"]);
  });

  test("a paused log without ordinals still lists candidate proofs", async () => {
    await exampleCards(false);
    await worker.proofLog.setStoredRulesVersion("another");
    try {
      await worker.proofLog.forgetOrdinals();
      await worker.proofLog.restart();
      const lookup = await getPage(worker, "/threads/@alice");
      const settings = await getPage(worker, "/threads/@alice/settings");
      assert.equal(lookup.status, 200);
      assert.equal(settings.status, 200);
      assert.ok(lookup.page.includes(`href="/p/${CARD_A}"`));
      assert.ok(settings.page.includes(`href="/p/${CARD_A}"`));
      assert.doesNotMatch(settings.page, /class="proof-card /);
    } finally {
      await worker.proofLog.setStoredRulesVersion("the build's");
      await worker.proofLog.restart();
    }
  });

  test("copying follows the current choice and keeps stale clipboard completions silent", async () => {
    const [none, onlyTemplate, clear] = block("account-owner-settings.md", "準備 Threads 私訊", 1);
    const copied = block("account-owner-settings.md", "準備 Threads 私訊").at(-3)!;
    const only = (id: string) => onlyTemplate!.replace("（連結）", `https://test.iamreal.tw/p/${id}`);
    let scope: string | undefined;
    let selected: string | undefined;
    const choices = Object.assign(new EventTarget(), { hidden: true, querySelector: () => scope === undefined ? null : { value: scope } });
    const proofs = { hidden: true, querySelector: () => selected === undefined ? null : { dataset: { message: only(selected) } } };
    const result = { hidden: false };
    const fallback = { hidden: false };
    const message = { hidden: true, textContent: "" };
    const button = Object.assign(new EventTarget(), { hidden: true, dataset: { copied } });
    const status = { textContent: "" };
    const linkError = { hidden: true };
    const link = { value: "", setAttribute() {}, dataset: { prefix: "https://test.iamreal.tw/p/", message: onlyTemplate } };
    const elements = new Map<string, unknown>([
      ["#owner-link-error", linkError], ["[data-owner-link]", link], ["[data-owner-clear]", { textContent: clear }],
      ["[data-owner-choices]", choices], ["[data-owner-proofs]", proofs], ["[data-owner-result]", result],
      ["[data-owner-fallback]", fallback], ["[data-owner-deny]", { textContent: none }],
      ["[data-owner-message]", message], ["[data-owner-copy]", button], ["[data-owner-status]", status],
    ]);
    const clipboard: string[] = [];
    let finishCopy: () => void = () => assert.fail("no copy is pending");
    const script = await (await worker.fetch("/copy.js")).text();
    runInNewContext(script, {
      document: { querySelector: () => ({ querySelector: (selector: string) => elements.get(selector) }), querySelectorAll: () => [], URL: "" },
      window: new EventTarget(),
      navigator: { clipboard: { writeText(text: string) { clipboard.push(text); return new Promise<void>((resolve) => { finishCopy = resolve; }); } } },
    });
    assert.deepEqual([choices.hidden, proofs.hidden, result.hidden, fallback.hidden, message.hidden], [false, true, true, true, false]);
    const change = () => choices.dispatchEvent(new Event("change"));
    const copy = () => button.dispatchEvent(new Event("click"));
    scope = "only";
    change();
    assert.deepEqual([proofs.hidden, result.hidden], [false, true]);
    copy();
    assert.deepEqual(clipboard, []);
    selected = CARD_A;
    change();
    assert.equal(message.textContent, only(CARD_A));
    copy();
    selected = CARD_B;
    change();
    finishCopy();
    await Promise.resolve();
    assert.deepEqual([message.textContent, status.textContent, result.hidden], [only(CARD_B), "", false]);
    copy();
    finishCopy();
    await Promise.resolve();
    assert.equal(status.textContent, copied);
    scope = "none";
    change();
    assert.deepEqual([proofs.hidden, message.textContent, status.textContent], [true, none, ""]);
    copy();
    assert.deepEqual(clipboard, [only(CARD_A), only(CARD_B), none]);
    finishCopy();
    await Promise.resolve();
    assert.equal(status.textContent, copied);
    selected = undefined;
    scope = "only";
    change();
    const paste = (value: string) => {
      link.value = value;
      choices.dispatchEvent(new Event("input"));
    };
    const vectors = JSON.parse(readFileSync(join(WORKER_DIR, "../spec/vectors/scoped-id.json"), "utf8"));
    for (const { typed, reads_as } of vectors.short_id_in_urls) {
      paste(link.dataset.prefix + typed);
      assert.equal(message.textContent, reads_as === null ? "" : only(reads_as), typed);
      assert.equal(linkError.hidden, reads_as !== null, typed);
    }
    paste(`https://test.iamreal.tw/p/${CARD_A}?v=abcdef123456`);
    copy();
    assert.equal(clipboard.at(-1), only(CARD_A));
    for (const value of ["", "https://elsewhere.example/p/" + CARD_A, link.dataset.prefix + "UUUUUUUUUU", link.dataset.prefix + CARD_A + "/extra"]) {
      paste(value);
      assert.equal(result.hidden, true);
      assert.equal(message.textContent, "");
      assert.equal(linkError.hidden, value === "");
    }
    scope = "clear";
    change();
    assert.equal(result.hidden, false);
    copy();
    assert.equal(clipboard.at(-1), clear);
  });
});

describe("the proof log page", () => {
  /** proof-log-page.md's first block: the whole page. */
  const wholePage = (...replace: string[]): string[] => copyLines(codeBlocks(readCopy("proof-log-page.md"))[0]!, ...replace);
  const rows = (page: string): number => page.split('<li><a href="/p/').length - 1;
  /** The line of the two links (proof-log-page.md, 下載): its index in the whole page, and the words of each link. */
  const linkLine = (): { at: number; download: string; verify: string } => {
    const all = wholePage();
    const at = all.findIndex((l) => /\u3000{2,}/.test(l));
    const [download, verify, ...rest] = (all[at] ?? "").split(/\u3000{2,}/);
    assert.ok(at === all.length - 1 && all[at - 1] === "更多" && download !== undefined && verify !== undefined && rest.length === 0, "proof-log-page.md: one line of two links, the last, below 更多");
    assert.ok(copySection("proof-log-page.md", "下載").includes(`「${verify}」連到 \`verify.md\` 那一頁`), `proof-log-page.md: ${verify} goes to /verify`);
    return { at, download, verify };
  };
  /** The sentence where the list is when the proof log has no record yet. */
  const empty = (): string => block("proof-log-page.md", "清單")[0]!;
  /** The table of proof-log-page.md's 清單: what a row writes for each kind of record. */
  const table = (): Map<string, string> => {
    const t = new Map<string, string>();
    for (const line of copySection("proof-log-page.md", "清單").split("\n")) {
      const cells = line.split("|");
      if (cells.length === 4 && !cells[1]!.startsWith("---") && cells[1]!.trim() !== "這一筆紀錄") t.set(cells[1]!.trim(), cells[2]!.trim());
    }
    return t;
  };
  /** One row of the list: the date, the beginning of the card's scoped ID, and what the table writes for the kind, no account (proof-log-page.md, 清單). */
  const row = (date: string, short: string, kind: string): string => {
    const words = table().get(kind);
    assert.ok(words !== undefined, `proof-log-page.md's 清單 has a row ${kind}`);
    assert.ok(!words.includes("@"), `${kind}: the table writes no account`);
    return `${date} 島民編號 ${short} 開頭 ${words}`;
  };
  /** The list of a page: its <ol>, which must name none of these accounts. */
  const noAccounts = (page: string, ...accounts: string[]): void => {
    const list = /<ol class="rows">.*?<\/ol>/s.exec(page)?.[0] ?? "";
    assert.ok(list !== "", "the page has the list");
    for (const name of accounts) assert.ok(!list.includes(name), `the list does not name ${name}`);
  };
  /** The third card of the copy's example. */
  const CARD_C = "9Q4C2XN7B4";

  test("the lookup box before the numbers, one sentence below them, every valid record on Threads by its place in the proof log, the latest first, a withdrawal too; the two links below the list; the preview", async () => {
    const [a, b, c, gone, old] = [cardStarting(CARD_A), cardStarting(CARD_B), cardStarting(CARD_C), cardStarting("8BN3TX5RJM"), newCard()];
    await pagesWorld(worker, "2026-11-18", [
      r("2026-08-01", old, "threads:erin"), // 109 days before: counted, not in the last three months
      r("2026-11-01", b, "threads:bob"),
      r("2026-11-10", gone, "threads:dave"),
      r("2026-11-10", c, "threads:carol"),
      r("2026-11-12", gone), // withdrawn: no longer counted, and listed
      r("2026-11-17", c, "threads:carol.tw"),
      r("2026-11-18", b, "threads:bob"), // a card proof again: listed, as the latest but one
      r("2026-11-18", a, "threads:alice"),
    ]);
    const { status, page } = await getPage(worker, "/proof-log");
    assert.equal(status, 200);
    wantLines(page, wholePage("1,284", "4", "1,031", "3").filter((l) => l !== "更多"));
    wantLines(page, [
      row("2026-11-18", CARD_A, "新宣告"),
      row("2026-11-18", CARD_B, "再次過卡"),
      row("2026-11-17", CARD_C, "更換"),
      row("2026-11-12", "8BN3TX5RJM", "停用島民證明"),
      row("2026-11-10", CARD_C, "新宣告"),
      row("2026-11-10", "8BN3TX5RJM", "新宣告"),
      row("2026-11-01", CARD_B, "新宣告"),
      row("2026-08-01", shortId(old), "新宣告"),
    ]);
    assert.equal(rows(page), 8);
    noAccounts(page, "@alice", "@bob", "@carol", "@dave", "@erin");
    notOnPage(page, "更多", empty());
    for (const want of [`<li><a href="/p/${CARD_A}"><time>2026-11-18</time>`, `<li><a href="/p/8BN3TX5RJM"><time>2026-11-12</time>`, '<form action="/proof-log" method="get">', 'type="text" id="q"', 'name="q" value=""', `<a href="/verify">${linkLine().verify}</a>`]) {
      assert.ok(page.includes(want), `the page has ${want}`);
    }
    assert.ok(page.indexOf('id="q"') < page.indexOf("現在有"), "the lookup box is before the numbers");
    // One frame around the @ and the box (design/ui's InputGroup), the box valid.
    assert.match(page, /<span data-slot="input-group"[^>]*><span data-slot="input-group-addon"[^>]*>@<\/span><input data-slot="input-group-control"[^>]*id="q"[^>]*\/><\/span>/);
    assert.ok(!page.includes("aria-invalid"), "the box is not marked invalid");
    assert.ok(page.indexOf("</ol>") < page.indexOf(`>${linkLine().download}</a>`), "the two links are below the list");
    assert.ok(!page.includes("<iframe"), "no profile on the proof log page");
    const { title, site } = previewOf("proof-log-page.md", "連結被貼出去時的預覽");
    wantPreview(page, title, site);
    // getPage (pages.ts) checks the image on every page with a preview; the copy file points at the same image.
    assert.ok(copySection("proof-log-page.md", "連結被貼出去時的預覽").includes(SAME_IMAGE_NOTE), "proof-log-page.md's preview: the image of every page");
  });

  test("every kind of record as the table of 清單 writes it; a card's 3 valid records of one day, all of them (the limit of a day at 3); a record refused is not listed", async () => {
    assert.equal(table().size, 6, "the table of 清單 has the 6 rows this test writes");
    const e = cardStarting("E000000000");
    await pagesWorld(worker, "2026-10-08", [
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
    ], { dailyLimit: "3" });
    // A fourth card proof of the card that day is refused (daily_limit): nothing is written, so nothing is listed.
    const root = await publishCrl(worker, { issuer: "G3", number: parseDay("2026-10-08")!, thisUpdate: tw("2026-10-08", "05:00:00"), serials: [11, 12] });
    await wantError(worker, await sub(worker, e, root, "threads:frank"), 400, "daily_limit");
    const { page } = await getPage(worker, "/proof-log");
    const id = "E000000000";
    wantLines(page, [
      row("2026-10-08", id, "停用島民證明後改填別的帳號"),
      row("2026-10-08", id, "停用島民證明"),
      row("2026-10-08", id, "更換"),
      row("2026-10-07", id, "停用島民證明後改填別的帳號"),
      row("2026-10-06", id, "停用島民證明"),
      row("2026-10-05", id, "停用島民證明後填回原本的帳號"),
      row("2026-10-04", id, "停用島民證明"),
      row("2026-10-03", id, "更換"),
      row("2026-10-03", id, "更換"),
      row("2026-10-02", id, "再次過卡"),
      row("2026-10-01", id, "新宣告"),
    ]);
    assert.equal(rows(page), 11);
    noAccounts(page, "@alice", "@bob", "@carol", "@dave", "@erin", "@frank");
  });

  test("下載全部的證明紀錄 links to the part of iamreal-verify's README about downloading", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const { page } = await getPage(worker, "/proof-log");
    assert.ok(copySection("proof-log-page.md", "下載").includes("「下載全部的證明紀錄」連到 `cmd/iamreal-verify/README.md` 講下載的那一段"));
    assert.ok(readFileSync(join(WORKER_DIR, "..", "cmd", "iamreal-verify", "README.md"), "utf8").includes("\n## 下載\n"), "the README has a section 下載");
    const { download, verify } = linkLine();
    assert.ok(page.includes(`<a href="https://github.com/iamreal-tw/iamreal/blob/main/cmd/iamreal-verify/README.md#下載">${download}</a> <a href="/verify">${verify}</a>`));
    assert.ok(!page.includes('href="/proof-log/"'));
  });

  test("no record yet: one sentence where the list is and the two links below it, without the sentence below the numbers and without 更多", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const { status, page } = await getPage(worker, "/proof-log");
    assert.equal(status, 200);
    const all = wholePage("1,284", "0", "1,031", "0");
    // The two links are below where the list is, as with records (proof-log-page.md, 下載).
    wantLines(page, [...all.slice(0, 4), empty(), all[linkLine().at]!]);
    notOnPage(page, all[4]!, "更多");
    assert.ok(!page.includes("<li>"), "no row");
  });

  test("50 at a time; 更多 links to the records before the last one listed, by its place in the proof log: one written meanwhile neither repeats a row nor skips one; a place that does not read lists from the latest", async () => {
    const pad = (n: number): string => String(n).padStart(2, "0");
    const cards = Array.from({ length: 53 }, () => newCard());
    const recs = cards.slice(0, 52).map((card, i) => r(`2026-10-${pad(1 + Math.floor(i / 3))}`, card, `threads:a${pad(i)}`));
    await pagesWorld(worker, "2026-11-18", recs);
    /** The page has a row of card i: the rows name no account, so a row is known by the card it links to. */
    const has = (page: string, i: number): boolean => page.includes(`<li><a href="/p/${shortId(cards[i]!)}">`);
    const { page } = await getPage(worker, "/proof-log");
    assert.equal(rows(page), 50);
    assert.ok(has(page, 51) && has(page, 2) && !has(page, 1));
    noAccounts(page, "@a51", "@a02");
    // 更多 goes to the list of the next page, not to its top, and has the words its script says (site/more.js); the latest page has no way back to itself.
    const [waiting, failed, added, latest] = [0, 1, 2, 3].map((n) => block("proof-log-page.md", "更多", n).join("\n"));
    const link = (after: number): string => `<p class="more"><a class="${buttonVariants({ variant: "secondary" })}" href="/proof-log?after=${after}#list" data-waiting="${waiting}" data-failed="${failed}" data-added="${added!.replace("50", "{n}")}">更多</a></p><p class="said" role="status"></p>`;
    const toLatest = `<section class="log" id="list"><p class="latest"><a href="/proof-log#list">${latest}</a></p><ol class="rows">`;
    assert.ok(page.includes('<section class="log" id="list"><ol class="rows">'), "the list, with nothing above it");
    notOnPage(page, latest!, waiting!, failed!, added!);
    const more = /<a class="[^"]*" href="(\/proof-log\?after=[^"#]*)#list"[^>]*>更多<\/a>/.exec(page);
    assert.ok(more !== null && page.includes(link(3)), "更多");
    assert.ok(page.indexOf(">更多</a>") < page.indexOf(`>${linkLine().download}</a>`), "the two links are below 更多");
    // The place is the last row's: the seq of a02's record.
    assert.equal(unescapeHtml(more[1]!), "/proof-log?after=3");
    // A record written after the first page was opened: the next page is still the rest of the same list.
    const root = await publishCrl(worker, { issuer: "G3", number: parseDay("2026-11-18")!, thisUpdate: tw("2026-11-18", "05:00:00"), serials: [11, 12] });
    await mustSubmit(worker, await sub(worker, cards[52]!, root, "threads:a52"), "threads first");
    const next = (await getPage(worker, unescapeHtml(more[1]!))).page;
    assert.equal(rows(next), 2);
    assert.ok(next.includes(toLatest), "the way back to the latest, above the list");
    wantLines(next, [row("2026-10-01", shortId(cards[1]!), "新宣告"), row("2026-10-01", shortId(cards[0]!), "新宣告")]);
    assert.ok(!has(next, 2) && !has(next, 52));
    notOnPage(next, "更多", empty());
    // The first page now starts with it.
    const again = (await getPage(worker, "/proof-log")).page;
    assert.equal(rows(again), 50);
    assert.ok(has(again, 52) && has(again, 51) && again.indexOf(shortId(cards[52]!)) < again.indexOf(shortId(cards[51]!)), "the new record first");
    assert.ok(again.includes(link(4)));
    // Exactly 50 after a place: all of them, and no 更多 to a page with nothing on it.
    const fifty = (await getPage(worker, "/proof-log?after=51")).page;
    assert.equal(rows(fifty), 50);
    assert.ok(has(fifty, 49) && has(fifty, 0) && !has(fifty, 50));
    notOnPage(fifty, "更多");
    for (const after of ["nothing", "0", "03", "+3", "-3", "3.0", "%203", "2026-10-01.3", "9007199254740992"]) {
      const bad = (await getPage(worker, `/proof-log?after=${after}`)).page;
      assert.ok(rows(bad) === 50 && has(bad, 52), `after=${after}: from the latest`);
      notOnPage(bad, latest!);
    }
    // After the first record: no row, and not the sentence of an empty proof log.
    const end = (await getPage(worker, "/proof-log?after=1")).page;
    assert.equal(rows(end), 0);
    notOnPage(end, empty(), "更多");
    assert.ok(end.includes(toLatest));
  });

  test("the lookup box: a name, with or without @, in any case and with spaces around it, goes to its page (303); nothing is the page as it is; anything else is the page with what was typed and one more line", async () => {
    await exampleCards(false);
    for (const [q, to] of [
      ["alice", "/threads/@alice"],
      ["%40Alice", "/threads/@alice"],
      ["@CAROL.tw", "/threads/@carol.tw"],
      ["%20alice%20", "/threads/@alice"],
      ["%20%40Alice%09", "/threads/@alice"],
      ["%E3%80%80alice", "/threads/@alice"],
      ["+alice+", "/threads/@alice"],
      ["%C2%85alice", "/threads/@alice"],
    ] as const) {
      const res = await worker.fetch(`/proof-log?q=${q}`, { redirect: "manual" });
      assert.deepEqual([res.status, res.headers.get("location")], [303, to], `q=${q}`);
      checkVisitorHeaders(`q=${q}`, res, { cache: "no-store", more: ["location"] });
    }
    const bad = block("proof-log-page.md", "查詢")[0]!;
    for (const q of ["", "%20%20", "%40", "%20%40%20"]) {
      const { status, page } = await getPage(worker, `/proof-log?q=${q}`);
      assert.equal(status, 200, `q=${q}`);
      notOnPage(page, bad);
      assert.ok(page.includes('name="q" value=""'), `q=${q}: the box is empty`);
    }
    for (const [q, kept] of [["a-b", "a-b"], ["%40%40alice", "@alice"], ["a%20b", "a b"], ["%40%C3%A5lice%20", "ålice"], ["%EF%BB%BFalice", "﻿alice"], ["%3Cb%3Ex%22", "&lt;b&gt;x&quot;"], ["a%00b", "a\uFFFDb"]] as const) {
      // The place is before every record: read, it would leave the list empty.
      const { status, page } = await getPage(worker, `/proof-log?q=${q}&after=1`);
      assert.equal(status, 200, `q=${q}`);
      wantLines(page, ["查一個 Threads 帳號", "@查", bad, "現在有"]);
      assert.ok(page.includes(`name="q" value="${kept}"`), `q=${q}: the box keeps ${kept}`);
      // The box says it is not valid, and points at the line that says why.
      assert.match(page, /<input [^>]*aria-invalid="true" aria-describedby="q-bad"/, `q=${q}: the box is marked`);
      assert.ok(page.includes(`<p class="small bad" id="q-bad">${bad}</p>`), `q=${q}: the line the box points at`);
      assert.ok(!page.includes("<b>x"), `q=${q}: escaped`);
      // ?after= is not read with a lookup that is not a name: the list is from the start.
      assert.ok(rows(page) > 0, `q=${q}: the list from the start`);
    }
  });

  test("a request for a fresh page shows a record after it is written, along with the numbers", async () => {
    await freshProofLog(worker, { clearedOn: CLEARED_ON });
    const root = await publishG3(worker);
    const card = cardStarting(CARD_A);
    wantLines((await getPage(worker, "/threads/@alice")).page, [noCard()]);
    wantLines((await getPage(worker, "/proof-log")).page, ["現在有 0 張寫著 Threads 帳號的島民證明"]);
    await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
    wantLines((await getPage(worker, "/threads/@alice")).page, ["現在有 1 張島民證明寫著這個帳號。", "島民編號 7K2Q9FM4XD 開頭 看這張島民證明 2026-11-20 起 上次用自然人憑證簽署：今天（2026-11-20）"]);
    wantLines((await getPage(worker, "/proof-log")).page, [wholePage("1,284", "1", "1,031", "1").find((l) => l.startsWith("現在有"))!, row("2026-11-20", CARD_A, "新宣告")]);
    await mustSubmit(worker, await sub(worker, card, root, "threads:bob"), "threads switch");
    wantLines((await getPage(worker, "/threads/@alice")).page, [noCard()]);
    wantLines((await getPage(worker, "/threads/@bob")).page, ["現在有 1 張島民證明寫著這個帳號。"]);
    const proofLog = (await getPage(worker, "/proof-log")).page;
    wantLines(proofLog, ["現在有 1 張寫著 Threads 帳號的島民證明", row("2026-11-20", CARD_A, "更換"), row("2026-11-20", CARD_A, "新宣告")]);
  });

  test("with an object that answers nothing, the page is 500, and a lookup that goes to a page of an account is answered without it", async () => {
    await exampleCards(false);
    await worker.proofLog.setStoredSchemaVersion("another");
    await worker.proofLog.restart();
    try {
      const logged = worker.logLines().length;
      const failed = await worker.fetch("/proof-log?q=%3Cb%3E");
      assert.equal(failed.status, 500);
      checkVisitorHeaders("a page that failed", failed, { cache: "no-store" });
      // The one line about it names the page, never what was typed.
      assert.deepEqual(worker.logLines().slice(logged).map((l) => JSON.parse(l)), [{ event: "internal_error", page: "proof_log", where: "schema", error: "Error" }]);
      assert.equal((await worker.fetch("/proof-log?q=alice", { redirect: "manual" })).status, 303);
    } finally {
      await worker.proofLog.setStoredSchemaVersion("the build's");
      await worker.proofLog.restart();
    }
  });
});
