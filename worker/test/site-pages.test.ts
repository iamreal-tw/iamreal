// The FAQ (/faq), how to verify the proof log (/verify), how to check a proof
// (/check), what a card proof needs (/prepare), hanging a proof on a profile
// (/hang, /hang/<short ID>) and the copy buttons' script (/copy.js), through
// the Worker's HTTP (test/harness.ts), against the words of design/copy/
// (faq.md, verify.md, check.md, prepare.md, hang.md), read the way
// test/pages.test.ts reads them.
// The cases are the Go backend's (e159ab9:server/site_test.go).
import { buttonVariants } from "iamreal-ui/button.tsx";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { WORKER_DIR } from "./build.ts";
import { OG_DESCRIPTION, block, codeBlocks, copyLines, copySection, faqAnswerHtml, firstMatch, faqCategories, faqLinks, faqQuestions, notOnPage, previewOf, readCopy, squash, testSiteCardAddress, testSiteFaqAnswer, unescapeHtml, visibleText, wantLines, wantPreview } from "./copy.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CARD_A, CARD_B, DECK_SCRIPT, cardStarting, checkVisitorHeaders, countScript, getPage, pagesWorld, r } from "./pages.ts";
import { newCard } from "./records.ts";

/** A second button of the sites (design/ui), a frame of ink on white: 打開 Threads and the demonstration's on /hang. */
const SECOND_BUTTON = buttonVariants({ variant: "secondary", size: "lg" });

const REPO_DIR = join(WORKER_DIR, "..");
const COPY_DIR = join(REPO_DIR, "design", "copy");

let worker: TestWorker;
let proofDir: string;
before(async () => {
  // A stand-in for the build of web/ (#69): the one file of it the pages link to.
  proofDir = mkdtempSync(join(tmpdir(), "proof-"));
  writeFileSync(join(proofDir, "index.html"), "<p>card proof</p>");
  worker = await startWorker({ proofFiles: proofDir });
  await worker.setVerifier("stand-in");
});
after(async () => {
  await worker.close();
  rmSync(proofDir, { recursive: true, force: true });
});

function faqByQuestion(question: string): ReturnType<typeof faqQuestions>[number] {
  const found = faqQuestions().find((q) => q.question === question);
  assert.ok(found !== undefined, `faq.md has the question ${question}`);
  return found;
}

describe("the FAQ", () => {
  test("最多人問的 open at the top, then every question of faq.md under its category, in order, each folded with its id, its answer under it; the button after the last, then the foot", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const { status, page } = await getPage(worker, "/faq");
    assert.equal(status, 200);
    const all = faqCategories();
    assert.deepEqual(all.map((c) => [c.name, c.mostAsked]), [["最多人問的", true], ["關於隱私", false], ["它能證明什麼", false], ["怎麼用", false], ["誰在做", false]], "faq.md's group at the top, then its four categories, in order");
    const categories = all.filter((c) => !c.mostAsked);
    const mostAsked = all[0]!;
    // The six the most asked (#713, #1019): their answers open.
    assert.deepEqual(mostAsked.questions.map((q) => q.question), ["我的個資會外流嗎？", "政府會知道我是哪個帳號嗎？", "這個服務要錢嗎？", "有島民證明，就代表不是網軍嗎？", "沒有島民證明，就代表不是台灣人嗎？", "我還沒有自然人憑證，怎麼辦？"]);
    const questions = faqQuestions();
    assert.equal(questions.length, 27, "faq.md has the 27 questions the page writes");
    // The title, the categories' names (the list of them), then 最多人問的 and each category: its name, its questions and their
    // answers; after the last, the button (faq.md, 最後一題下面).
    const want = [...copyLines(codeBlocks(readCopy("faq.md"))[0]!), ...categories.map((c) => c.name)];
    // A test log's site: the limit of a day is wrangler.jsonc's, 20 (test-site.md).
    for (const c of all) want.push(c.name, ...c.questions.flatMap((q) => [q.question, ...copyLines(testSiteFaqAnswer(q.answer, 20))]));
    const button = copyLines(block("faq.md", "最後一題下面"));
    assert.deepEqual(button, ["取得我的島民證明"]);
    const foot = copyLines(block("home.md", "頁尾"));
    wantLines(page, [...want, ...button, ...foot]);
    assert.ok(squash(visibleText(page)).endsWith(squash(want[want.length - 1]!) + button.map(squash).join("") + foot.map(squash).join("")), "nothing between the last answer and the button, the button and the foot");
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    assert.ok(main.includes(`<p class="ask"><a class="${buttonVariants({ size: "xl" })} big" href="/proof" data-count="start_card_proof">${button[0]}</a></p></div>`), "the button, to a card proof as the bar's is, after the last question");

    // Each question a <details> with its id, the question its <summary>, which opens and closes it without a script and
    // from the keyboard. 最多人問的 open when the page opens; every other question folded, as the home page's are (faq.md, at the
    // top; home.md, 常見問題); the copy buttons' script (copy.js) opens the one the address names (/faq#<id>),
    // web/test/worker-card-proof.ts in a browser.
    const ids = [...page.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]!);
    assert.equal(new Set(ids).size, ids.length, "no id twice");
    for (const c of all) {
      for (const q of c.questions) assert.ok(page.includes(`<details class="question" id="${q.id}"${c.mostAsked ? ' open=""' : ""}><summary>${q.question}</summary>`), `${q.question}: ${c.mostAsked ? "open" : "folded"}, with the id ${q.id}`);
    }
    assert.equal(main.match(/<details\b/g)?.length, questions.length, "a <details> a question, and no other");
    assert.equal(main.match(/<details\b[^>]*\sopen\b/g)?.length, mostAsked.questions.length, "only 最多人問的 open when the page opens");
    assert.ok(/「最多人問的」六題，答案一開始就展開。四類裡的每一題一開始收起來/.test(readCopy("faq.md")) && /每一題可以展開，一開始收起來/.test(readCopy("home.md")), "faq.md folds the questions of its four categories the way home.md does");
    assert.match(readCopy("faq.md"), /連到某一題時，那一題展開/, "faq.md says a link to a question opens it");

    // Each answer's first sentence, to the first 。, answers the question and is bold (#713); 我的個資會外流嗎？ says which.
    for (const q of questions) assert.match(q.answer.join("\n"), /^\*\*[^*。]*。\*\*/, `${q.question}: the first sentence bold`);
    assert.ok(faqByQuestion("我的個資會外流嗎？").answer[0]!.startsWith("**姓名和身分證字號不會，除非你自己寫在回饋裡，或附在截圖裡。**"));

    // The list of the categories: each name a link to its category, in faq.md's order, under the title and above the first question.
    const listName = /螢幕閱讀器唸的名稱是「([^」]*)」/.exec(readCopy("faq.md"))?.[1];
    assert.ok(listName !== undefined, "faq.md names the list of the categories");
    const list = new RegExp(`<nav class="categories" aria-label="${listName}">(.*?)</nav>`, "s").exec(page);
    assert.ok(list !== null, `the page has the list of the categories, named ${listName}`);
    assert.deepEqual(
      [...list[1]!.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map((m) => [m[1], m[2]]),
      categories.map((c) => [`#${c.id}`, c.name]),
      "each category's name, a link to it",
    );
    assert.ok(page.indexOf(list[0]) > page.indexOf('<h1 class="title">常見問題</h1>') && page.indexOf(list[0]) < page.indexOf(`id="${questions[0]!.id}"`), "the list is under the title, above the first question");
    // Each link lands on its category, and each question is in its own category, in order; 最多人問的 first.
    const sections = page.split(/(?=<section class="category[ "])/).slice(1);
    assert.equal(sections.length, all.length, "one section a category, and 最多人問的");
    all.forEach((c, i) => {
      assert.ok(sections[i]!.startsWith(`<section class="category${c.mostAsked ? " most-asked" : ""}" id="${c.id}"><h2>${c.name}</h2>`), `${c.name}: the section #${c.id}, its name the heading`);
      assert.deepEqual([...sections[i]!.matchAll(/<details class="question" id="([^"]*)"/g)].map((m) => m[1]), c.questions.map((q) => q.id), `${c.name}: its questions, in order`);
    });
    // Every link to a question that a copy file writes goes to one.
    for (const file of readdirSync(COPY_DIR, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".md"))) {
      for (const m of readFileSync(join(COPY_DIR, file), "utf8").matchAll(/\/faq#([A-Za-z0-9_-]+)/g)) assert.ok(ids.includes(m[1]!), `${file} links to /faq#${m[1]}, which is on the page`);
    }

    // Each answer exactly as faq.md writes it: its paragraphs, its list, its bold and its links.
    for (const q of questions) {
      const shown = new RegExp(`<details class="question" id="${q.id}"(?: open="")?><summary>[^<]*</summary>(.*?)</details>`, "s").exec(page);
      // React writes the paragraphs and the list one after the other, with no line between them.
      assert.equal(shown?.[1], faqAnswerHtml(testSiteFaqAnswer(q.answer, 20)).replaceAll(">\n<", "><"), `${q.question}: the answer is faq.md's`);
    }
    // An answer answers the question: it sends no one to another page of the site or another question to read on (faq.md, at the top).
    // faq.md allows a link to a feature: the account lookup input. (The sign-up form of the designers' studio is
    // test-site.md's, on a test log's site only.)
    // The one exception faq.md writes: 島民證明服務安全嗎？ ends with a link to /how (#713).
    for (const q of questions) {
      for (const { words, href } of faqLinks(q.answer)) {
        if (q.id === "security" && href === "/how") assert.equal(words, "島民證明如何運作");
        else if (q.id === "owner-settings" && href === "/proof-log#q") assert.equal(words, "查詢你的 Threads 帳號");
        else assert.match(href, /^https:\/\/(?![^/]*iamreal\.tw)/, `${q.question}: ${words} goes to ${href}, not out of the site`);
      }
    }
    assert.deepEqual(faqLinks(faqByQuestion("島民證明服務安全嗎？").answer).map((l) => l.href), ["https://github.com/iamreal-tw/iamreal", "/how"]);

    // Three questions made one (#713): 誰可以用？ in 怎麼用; their ids are gone from the page. The question of the
    // politics in 誰在做, after 誰在做島民證明？; the question of someone else's account, #713's words.
    const use = categories.find((c) => c.id === "cat-use")!;
    assert.equal(use.questions[0]!.question, "誰可以用？");
    assert.equal(use.questions[0]!.id, "who-can-use");
    for (const gone of ["not-a-citizen", "under-18", "mobile-certificate"]) assert.ok(!ids.includes(gone), `#${gone} is no longer on the page`);
    const who = categories.find((c) => c.id === "cat-who")!;
    assert.deepEqual(who.questions.slice(0, 3).map((q) => q.id), ["who", "support", "politics"]);
    assert.equal(faqByQuestion("島民證明有政治立場嗎？").id, "politics");
    assert.equal(faqByQuestion("可以替別人的帳號取得島民證明嗎？").id, "someone-else");
    const ownerSettings = faqByQuestion("有人在簽署島民證明時填了我的帳號，怎麼辦？");
    assert.equal(ownerSettings.id, "owner-settings");
    assert.deepEqual(faqLinks(ownerSettings.answer).map((l) => l.href), ["/proof-log#q"]);

    // The question of the ordinal (#299): in 它能證明什麼, right after the lost card; not on the home page.
    const what = categories.find((c) => c.id === "cat-what")!;
    const ordinal = faqByQuestion("島民證明上的「第 N 張」是什麼？");
    assert.equal(ordinal.id, "ordinal");
    assert.equal(what.questions.findIndex((q) => q.id === "ordinal"), what.questions.findIndex((q) => q.id === "lost-card") + 1);
    notOnPage((await getPage(worker, "/")).page, ordinal.question);

    const { title, site, summary } = previewOf("faq.md", "連結被貼出去時的預覽");
    wantPreview(page, title, site);
    assert.equal(summary, "");
    assert.doesNotMatch(page, OG_DESCRIPTION);
  });

  test("the sentence of the limit of a day: the test site's says its setting, 20 or the 1 the maintainer sets; the production site's is faq.md's own, 3", async () => {
    const answer = faqByQuestion("帳號填錯、想改帳號、想停用島民證明怎麼辦？").answer;
    const production = "同一張自然人憑證，一天取得、更新和停用島民證明，合計最多 3 次。";
    assert.equal(answer.filter((l) => l === production).length, 1, "faq.md writes the production site's sentence once");
    const sentence = async (): Promise<string[]> => {
      // Not getPage: its headers are a test log's site's.
      const res = await worker.fetch("/faq");
      assert.equal(res.status, 200);
      const shown = /<details class="question" id="change-or-remove"><summary>[^<]*<\/summary>(.*?)<\/details>/s.exec(await res.text());
      return [...shown![1]!.matchAll(/<p>(同一張自然人憑證，一天[^<]*)<\/p>/g)].map((m) => m[1]!);
    };
    await pagesWorld(worker, "2026-11-18", []);
    assert.deepEqual(await sentence(), ["同一張自然人憑證，一天取得、更新和停用島民證明，合計最多 20 次。"]);
    await pagesWorld(worker, "2026-11-18", [], { dailyLimit: "1" });
    assert.deepEqual(await sentence(), ["同一張自然人憑證，一天取得、更新和停用島民證明，合計最多 1 次。"]);
    for (const set of ["20", "1"]) {
      await pagesWorld(worker, "2026-11-18", [], { kind: "production", dailyLimit: set });
      assert.deepEqual(await sentence(), [production], set);
    }
    assert.deepEqual(testSiteFaqAnswer(answer, 3), answer, "with 3, the test site's sentence is the production site's");
  });

  test("我想支持島民證明，可以做什麼？: faq.md's two things on the production site, which names no designers' studio; test-site.md's three, with the test studio's sign-up page, on a test log's site", async () => {
    const page = async (): Promise<string> => {
      // Not getPage: its headers are a test log's site's.
      const res = await worker.fetch("/faq");
      assert.equal(res.status, 200);
      return await res.text();
    };
    const shown = (html: string): string | undefined => /<details class="question" id="support"><summary>[^<]*<\/summary>(.*?)<\/details>/s.exec(html)?.[1];
    const written = faqByQuestion("我想支持島民證明，可以做什麼？").answer;
    const onTest = block("test-site.md", "我想支持島民證明，可以做什麼？");
    assert.deepEqual(faqLinks(written), [], "faq.md's answer has no link");
    assert.deepEqual(faqLinks(onTest).map((l) => l.href), ["https://test-studio.iamreal.tw/signup"]);
    assert.deepEqual(testSiteFaqAnswer(written, 20), onTest);
    await pagesWorld(worker, "2026-11-18", []);
    assert.equal(shown(await page()), faqAnswerHtml(onTest).replaceAll(">\n<", "><"));
    await pagesWorld(worker, "2026-11-18", [], { kind: "production" });
    const production = await page();
    assert.equal(shown(production), faqAnswerHtml(written).replaceAll(">\n<", "><"));
    assert.doesNotMatch(production, /studio\.iamreal\.tw/, "the production site's FAQ names no designers' studio");
  });

  test("the home page's six questions are the FAQ's, the same HTML, the ones faq.md marks, in home.md's order", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const home = (await getPage(worker, "/")).page;
    const faq = (await getPage(worker, "/faq")).page;
    const ids = codeBlocks(copySection("home.md", "常見問題"))[1]!;
    // faq.md says, under each question, whether the home page has it.
    const marked = readCopy("faq.md")
      .split("\n### ")
      .slice(1)
      .filter((q) => q.includes("首頁的常見問題有這一題"))
      .map((q) => /這一題在頁面上的 `id`：`([a-z0-9-]+)`/.exec(q)![1]!);
    assert.deepEqual([...ids].sort(), [...marked].sort(), "home.md lists the questions faq.md marks");
    const folded = [...home.matchAll(/<details><summary>([^<]*)<\/summary>(.*?)<\/details>/gs)];
    assert.deepEqual(
      folded.map((f) => f[1]),
      ids.map((id) => faqQuestions().find((q) => q.id === id)!.question),
    );
    for (const [, question, answer] of folded) {
      const q = faqByQuestion(question!);
      const shown = new RegExp(`<details class="question" id="${q.id}"(?: open="")?><summary>[^<]*</summary>(.*?)</details>`, "s").exec(faq);
      assert.equal(shown?.[1], answer, `${question}: the home page's answer is the FAQ's`);
    }
  });
});

/**
 * What a copy button reads once it has copied, as `file` writes it (按了之後按鈕寫「…」), checked against
 * card-proof.json's: the one word for it.
 */
function copiedWord(file: string): string {
  const m = /按了之後按鈕寫「([^」]*)」/.exec(readCopy(file));
  const copied = (JSON.parse(readCopy("card-proof.json")) as { done: { copied: string } }).done.copied;
  assert.ok(m !== null && m[1] === copied && copied === "已複製", `${file}: ${m?.[1]}; card-proof.json's copied is ${copied}`);
  return copied;
}

describe("how to verify the proof log", () => {
  test("every sentence of verify.md, in order; the prompt exactly; its copy button, shown by the one script; the preview", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const { status, page } = await getPage(worker, "/verify");
    assert.equal(status, 200);
    wantLines(page, [
      ...copyLines(block("verify.md", "1. ")),
      ...copyLines(block("verify.md", "2. ")),
      ...copyLines(block("verify.md", "3. ", 0)),
      ...copyLines(block("verify.md", "3. ", 1)),
      ...copyLines(block("verify.md", "3. ", 2)),
      ...copyLines(block("verify.md", "4. ")),
    ]);
    // The prompt, exactly: one character changed is another prompt.
    const prompt = /<pre class="prompt" id="prompt">(.*?)<\/pre>/s.exec(page);
    assert.equal(prompt === null ? null : unescapeHtml(prompt[1]!), block("verify.md", "3. ", 1).join("\n"), "the prompt is verify.md's");
    // Its copy button (verify.md, section 3), hidden until the script shows it.
    const button = copyLines(block("verify.md", "3. ", 2));
    assert.equal(button.length, 1);
    // The shared Button (design/ui), whatever its classes.
    assert.ok(new RegExp(`<button data-slot="button" class="[^"]*" type="button" data-copy="prompt" data-copied="${copiedWord("verify.md")}" hidden="">${button[0]}</button>`).test(page), "the copy button of the prompt");
    assert.ok(page.includes('<a href="https://github.com/iamreal-tw/iamreal/blob/main/cmd/iamreal-verify/README.md">cmd/iamreal-verify</a>'));
    assert.ok(existsSync(join(REPO_DIR, "cmd", "iamreal-verify", "README.md")));
    const { title, site } = previewOf("verify.md", "連結被貼出去時的預覽");
    wantPreview(page, title, site);
  });
});

/** hang.md's pictures (part 2, 示意圖): the four steps' and the one of the result, each its words (its title first) and what a screen reader is told. */
function hangPictures(): { picture: string[]; told: string[] }[] {
  const section = copySection("hang.md", "2. ");
  const pictures = section.slice(section.indexOf("\n### 示意圖\n")).split("\n#### ").slice(1);
  assert.deepEqual(pictures.map((p) => p.slice(0, p.indexOf("\n"))), ["圖 1", "圖 2", "圖 3", "圖 4", "結果圖"], "hang.md has four pictures of the steps and one of the result");
  return pictures.map((p) => {
    const blocks = codeBlocks(p);
    assert.equal(blocks.length, 2, `hang.md, ${p.slice(0, p.indexOf("\n"))}: two code blocks`);
    return { picture: blocks[0]!, told: blocks[1]! };
  });
}

/**
 * Checks the page of hanging a proof against hang.md: every line of `lines` (part 2, then part 3 if it is
 * there) in order, each step's picture after its words and the picture of the result after the two lines of
 * part 3, as hang.md writes them with the examples replaced; each picture its title, what a screen reader is
 * told and its pieces hidden from a screen reader; no inline style.
 */
/** The words of the five screens of the demonstration (hang.md, 示範): the code block that starts with `first`. */
function demoWords(first: string): string[] {
  const found = codeBlocks(copySection("hang.md", "示範")).filter((b) => b[0] === first);
  assert.equal(found.length, 1, `hang.md has one block of the demonstration's words that starts with ${first}`);
  return found[0]!;
}

/** The page of hanging a proof without its demonstration and the demonstration's timeline. */
function withoutDemo(page: string): string {
  const out = page.replace(/<div class="how">\s*<div class="demo"[\s\S]*?<script type="application\/json" id="hang-timeline">[^<]*<\/script>\s*/, "").replace(/<\/ol>\s*<\/div>/, "</ol>");
  assert.ok(!out.includes('class="demo') && !out.includes("hang-timeline"), "the demonstration is one block of the page");
  return out;
}

function wantHangPage(page: string, lines: readonly string[], withResult: boolean, ...replace: string[]): void {
  const pictures = hangPictures().map((p) => ({ picture: copyLines(p.picture, ...replace), told: copyLines(p.told, ...replace).join("") }));
  const shown = withResult ? pictures : pictures.slice(0, 4);
  const told = (p: (typeof pictures)[number]): string[] => [p.picture[0]!, p.told, ...p.picture.slice(1)];
  const want: string[] = [];
  const steps: number[] = [];
  for (const line of lines) {
    want.push(line);
    const n = /^([1-4])\u3000/.exec(line)?.[1];
    if (n === undefined) continue;
    steps.push(Number(n));
    want.push(...told(pictures[Number(n) - 1]!));
  }
  assert.deepEqual(steps, [1, 2, 3, 4], "hang.md has four steps, a picture after each");
  if (withResult) want.push(...told(pictures[4]!));
  wantLines(page, want);
  const figures = [...page.matchAll(/<figure class="sketch[^"]*">([\s\S]*?)<\/figure>/g)].map((m) => m[1]!);
  assert.equal(figures.length, shown.length, `${shown.length} pictures`);
  for (const [i, p] of shown.entries()) {
    const m = /^\s*<figcaption>([^<]*)<\/figcaption>\s*<p class="sr">([^<]*)<\/p>\s*<div class="sketch-body" aria-hidden="true">([\s\S]*)<\/div>\s*$/.exec(figures[i]!);
    assert.ok(m !== null, `picture ${i + 1}: its title, what a screen reader is told and its hidden pieces:\n${figures[i]}`);
    assert.deepEqual([unescapeHtml(m[1]!), unescapeHtml(m[2]!), squash(visibleText(m[3]!))], [p.picture[0], p.told, squash(p.picture.slice(1).join(""))], `picture ${i + 1}: its words`);
    assert.match(p.picture[0]!, /（示意）$/, `picture ${i + 1}: its title says it is an illustration`);
  }
  assert.doesNotMatch(page, /\sstyle=/, "no inline style");
}

describe("hanging a proof on a profile", () => {
  test("/hang/<short ID>: part 2 and part 3 of hang.md for the card's account, a picture under each step and one of the result, the link written in the site's own domain, its copy button shown by the one script; the preview", async () => {
    await pagesWorld(worker, "2026-11-18", [r("2026-11-06", cardStarting(CARD_A), "threads:carol.tw")]);
    const { status, page: whole } = await getPage(worker, `/hang/${CARD_A}`);
    assert.equal(status, 200);
    const onTestSite = ["@alice", "@carol.tw", "iamreal.tw/p/", "test.iamreal.tw/p/"];
    // Without the demonstration (hidden as the page is sent, the next test's), the page is the one it was: what a browser shows when the player does not run.
    const page = withoutDemo(whole);
    wantHangPage(page, [...copyLines(block("hang.md", "2. ", 0), ...onTestSite), ...copyLines(block("hang.md", "3. "))], true, ...onTestSite);
    // The pictures write the card's account, not the example's.
    assert.ok(!page.includes("alice"), "no @alice on the page of @carol.tw");
    assert.equal([...page.matchAll(/<script\b/g)].length, 3, "three scripts, all files of this site: the counts', the copy buttons' and the demonstration's player");
    // The link is the one the page of the card writes (hang.md, part 2: 和島民證明頁面上的寫法相同): on a test
    // log's site, its own domain (design/copy/test-site.md). 複製連結 copies it whole, with https://.
    const address = testSiteCardAddress(CARD_A);
    assert.ok(copySection("hang.md", "2. ").includes("`https://iamreal.tw/p/7K2Q9FM4XD`"), "hang.md says what 複製連結 copies");
    // On this page the whole first line of part 3 is the link to the card's page (hang.md, part 3).
    const hung = copyLines(block("hang.md", "3. "))[0]!;
    for (const want of [
      `<p class="backlink">${address}</p>`,
      `<button data-slot="button" class="${buttonVariants({ size: "lg" })}" type="button" data-copy-text="https://${address}" data-copied="${copiedWord("hang.md")}" data-count="copy_proof_link" hidden="">複製連結</button>`,
      `<a class="${SECOND_BUTTON}" href="https://www.threads.com/@carol.tw" target="_blank" rel="noopener noreferrer">打開 Threads</a>`,
      `<a href="/p/${CARD_A}">${hung}</a>`,
      '<span class="account">@carol.tw</span>',
    ]) {
      assert.ok(page.includes(want), `the page has ${want}`);
    }
    assert.equal(page.split(`href="/p/${CARD_A}"`).length, 2, "one link to the card's page");
    // The link is written without https://; only picture 4 writes it whole, as 複製連結 copied it into 網址.
    notOnPage(page.replace(/<figure class="sketch press">[\s\S]*?<\/figure>/g, ""), "還沒有島民證明？", "https://");
    const { title, site } = previewOf("hang.md", "連結被貼出去時的預覽");
    wantPreview(page, title, site);
  });

  test("/hang/<short ID> has the demonstration of hang.md, hidden until its player shows it: the five screens with the card's account and address, the timeline of design/motion/ as data, the one sentence for a screen reader, its heading, the button that starts it, the other button's two words", async () => {
    await pagesWorld(worker, "2026-11-18", [r("2026-11-06", cardStarting(CARD_A), "threads:carol.tw")]);
    const { page } = await getPage(worker, `/hang/${CARD_A}`);
    const demo = /<div class="demo" data-demo="hang-timeline" hidden="">([\s\S]*?)<script type="application\/json" id="hang-timeline">([^<]*)<\/script>/.exec(page);
    assert.ok(demo !== null, "the demonstration is in the page, hidden, with its timeline after it");
    // The timeline is design/motion/hang.json, whole, and nothing a browser runs.
    assert.deepEqual(JSON.parse(demo[2]!), JSON.parse(readFileSync(join(WORKER_DIR, "..", "design", "motion", "hang.json"), "utf8")));
    const section = copySection("hang.md", "示範");
    // One element for a screen reader, told the one sentence; everything in it hidden.
    const told = /\| 畫面寫 \|\n\|---\|\n\| (.*) \|/.exec(section)?.[1];
    assert.ok(told !== undefined && told.startsWith("示範："), "hang.md has the sentence for a screen reader");
    const picture = /<div class="demo-picture" role="img" aria-label="([^"]*)">\s*<div class="demo-row" aria-hidden="true">([\s\S]*)<\/div>\s*<\/div>\s*<button [^>]*data-demo-start/.exec(demo[1]!);
    assert.ok(picture !== null, "the picture is one image with a label, its screens hidden from a screen reader");
    assert.equal(unescapeHtml(picture[1]!), told);
    // The words of the five screens, in order, with the card's account and the site's own address.
    const words = demoWords("把島民證明放到");
    assert.equal(squash(visibleText(picture[2]!)), squash(copyLines(words, "@alice", "@carol.tw", "iamreal.tw/p/", "test.iamreal.tw/p/").join("")));
    // No small titles over the screens, no labels beside what is pressed: only the line a visitor looks for has one.
    assert.ok(!picture[2]!.includes('class="kick"') && !picture[2]!.includes("mark-tag"), "the demonstration has no titles over its screens and no labels on what is pressed");
    // Every box the timeline names is in the page once, both platforms' way back among them.
    const timeline = JSON.parse(demo[2]!) as { boxes: Record<string, string> };
    const boxes = [...picture[2]!.matchAll(/data-box="([^"]*)"/g)].map((m) => m[1]!);
    assert.deepEqual([...boxes].sort(), Object.keys(timeline.boxes).sort());
    // What a change of the screens shows or moves is one of the timeline's six.
    const changes = [...picture[2]!.matchAll(/data-(?:on|off)="([^"]*)"|data-shift="([^"]*)"/g)].flatMap((m) => (m[1] !== undefined ? [m[1]] : m[2]!.split(" ").map((s) => s.split(":")[0]!)));
    assert.deepEqual([...new Set(changes)].sort(), ["copied", "linkListed", "linkOnProfile", "pasteMenu", "pasted", "resultLabel"]);
    // Before it has played: a heading over it, and the button on its first frame (#882). Both words are hang.md's, and neither is on the page without the player.
    const [title, start] = [/\n\n(.*)\n（示範，中間一顆 \[ (.*) \]）\n/.exec(section)?.[1], /\| 還沒播過（在第一格的中間） \| (.*) \|/.exec(section)?.[1]];
    assert.deepEqual([title, start], ["怎麼放到個人檔案", "播放教學"]);
    assert.ok(demo[1]!.includes(`<h2>${title}</h2>`), "the heading is over the demonstration, inside what is hidden without its player");
    assert.ok(demo[1]!.includes(`<button type="button" class="demo-start" data-demo-start=""><span class="${SECOND_BUTTON} play">${start}</span></button>`));
    assert.ok(demo[1]!.includes('<p class="demo-control" hidden="">'), "nothing to stop or play again before it has played");
    // The button's two words are hang.md's; as sent it says the one that plays.
    const [stop, replay] = [/\| 示範還在動 \| (.*) \|/.exec(section)?.[1], /\| 停了或動完了 \| (.*) \|/.exec(section)?.[1]];
    assert.deepEqual([stop, replay], ["停止播放", "再看一次"]);
    assert.ok(demo[1]!.includes(`<button data-slot="button" class="${SECOND_BUTTON}" type="button" data-demo-button="" data-stop="${stop}" data-replay="${replay}">${replay}</button>`));
    // Each of the four steps says which it is, for the player to mark.
    assert.deepEqual([...page.matchAll(/<li data-step="(\d)">/g)].map((m) => m[1]), ["1", "2", "3", "4"]);
    assert.doesNotMatch(page, /\sstyle=/, "no inline style");
  });

  test("an account of 30 characters is written whole in the demonstration, on lines the style sheet cuts at their end", async () => {
    const long = "abcdefghij.klmnopqrst_uvwxyz12";
    await pagesWorld(worker, "2026-11-18", [r("2026-11-06", cardStarting(CARD_A), `threads:${long}`)]);
    const { page } = await getPage(worker, `/hang/${CARD_A}`);
    assert.ok(page.includes(`<span class="clip">@${long}</span>`) && page.includes(`<span class="handle clip">@${long}</span>`));
    const css = readFileSync(join(WORKER_DIR, "site", "pages.css"), "utf8");
    assert.match(css, /body\.hang \.shot \.clip \{\s*min-width: 0;\s*overflow: hidden;\s*text-overflow: ellipsis;\s*white-space: nowrap;\s*\}/);
  });

  test("/hang without a proof: a picture under each step, no copy button; its demonstration writes hang.md's examples and says which page its first screen is", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const { status, page: whole } = await getPage(worker, "/hang");
    assert.equal(status, 200);
    const page = withoutDemo(whole);
    // The demonstration: the example account and address, in the site's own domain; no card's.
    const row = /<div class="demo-row" aria-hidden="true">([\s\S]*)<\/div>\s*<\/div>\s*<button [^>]*data-demo-start/.exec(whole)?.[1];
    assert.ok(row !== undefined, "the demonstration is in the page");
    const words = demoWords("把島民證明放到");
    assert.equal(squash(visibleText(row)), squash(copyLines(words, "iamreal.tw/p/", "test.iamreal.tw/p/").join("")));
    // The player and nothing else: no copy button, so not its script.
    assert.deepEqual(whole.match(/<script src="[^"]*"/g), ['<script src="/count.js"', '<script src="/demo.js"']);
    // The pictures write hang.md's examples, in the site's own domain.
    wantHangPage(page, copyLines(block("hang.md", "2. ", 1)), false, "iamreal.tw/p/", "test.iamreal.tw/p/");
    for (const want of [`<a class="${SECOND_BUTTON}" href="https://www.threads.com/" target="_blank" rel="noopener noreferrer">打開 Threads</a>`, `<a class="${buttonVariants({ size: "lg" })}" href="/proof" data-count="start_card_proof">取得我的島民證明</a>`]) {
      assert.ok(page.includes(want), `the page has ${want}`);
    }
    // No 複製連結, not the two lines of part 3.
    notOnPage(page, "複製連結", "剛才複製的連結", ...copyLines(block("hang.md", "3. ")));
    assert.ok(!page.includes("<button"), "no button but the demonstration's");
    const { title, site } = previewOf("hang.md", "連結被貼出去時的預覽");
    wantPreview(page, title, site);
  });

  test("the page is the same for every device: it has both ways back from the links, for the player to choose in the browser; the Worker reads nothing of the device", async () => {
    await pagesWorld(worker, "2026-11-18", [r("2026-11-06", cardStarting(CARD_A), "threads:carol.tw")]);
    const section = copySection("hang.md", "示範");
    assert.ok(section.includes("由示範的那支程式在瀏覽器裡決定") && section.includes("裡有 `Android` 的是 Android 的版本"), "hang.md says the rule");
    const agents: (string | null)[] = [
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
      "",
      null,
    ];
    for (const path of ["/hang", `/hang/${CARD_A}`]) {
      const pages: string[] = [];
      for (const agent of agents) {
        const res = await worker.fetch(path, { headers: agent === null ? {} : { "User-Agent": agent } });
        assert.equal(res.status, 200, path);
        checkVisitorHeaders(path, res, { cache: "public, max-age=60", script: true });
        assert.doesNotMatch(res.headers.get("vary") ?? "", /User-Agent/i, `${path}: nothing in the answer depends on the device`);
        pages.push(await res.text());
      }
      assert.equal(new Set(pages).size, 1, `${path}: the same page whatever the device says it is`);
      // The page says no platform; the player does, in the browser. Both ways back are boxes: ✕ at the left, 完成 at the right.
      assert.ok(pages[0]!.includes('<div class="demo" data-demo="hang-timeline" hidden="">') && !pages[0]!.includes("data-variant"), `${path}: no platform chosen in the page`);
      assert.match(pages[0]!, /<p class="top"><span class="act close" data-box="x3">✕[\s\S]*?<\/span><b>連結<\/b><span class="act" data-box="done3">完成/, `${path}: both ways back from the links`);
    }
    // The player chooses by what the browser says it is, and tells the style sheet; the style sheet draws each platform's top.
    const player = readFileSync(join(WORKER_DIR, "demo", "player.js"), "utf8");
    assert.ok(player.includes('const variant = /Android/.test(navigator.userAgent) ? "android" : "ios";') && player.includes("demo.dataset.variant = variant;"));
    const css = readFileSync(join(WORKER_DIR, "site", "pages.css"), "utf8");
    assert.match(css, /body\.hang \.demo\[data-variant="ios"\] \.shot \[data-box="x3"\] \{\s*display: none;\s*\}/);
    assert.match(css, /body\.hang \.demo\[data-variant="android"\] \.shot \[data-box="done3"\] \{\s*color: var\(--dot\);\s*\}/);
    // The hang template and the shared layout have no device-specific rendering.
    for (const file of ["hang.tsx", "layout.ts", "site-frame.tsx"]) assert.doesNotMatch(readFileSync(join(WORKER_DIR, "src", "pages", file), "utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm, ""), /user-agent/i, `src/pages/${file} reads no User-Agent`);
  });

  test("/hang/<short ID> is the page for one card with an account on Threads only (302 to /hang otherwise); another spelling is redirected (301); one that does not read is answered without the proof log's object", async () => {
    const one = cardStarting(CARD_A);
    const m1 = cardStarting("M4T8XR6PZ13A");
    const m2 = cardStarting("M4T8XR6PZ13B");
    const gone = cardStarting(CARD_B);
    const elsewhere = cardStarting("5PZ8KR3XQW");
    await pagesWorld(worker, "2026-11-18", [
      r("2026-11-01", one, "threads:alice"),
      r("2026-11-01", m1, "threads:bob"),
      r("2026-11-01", m2, "threads:carol"),
      r("2026-11-02", gone, "threads:dave"),
      r("2026-11-03", gone),
      r("2026-11-03", elsewhere, "test-example:alice"),
    ]);
    assert.equal((await getPage(worker, `/hang/${CARD_A}`)).status, 200);
    const unreadable = ["7K2Q9FM4X", "7K2Q9FM4XDD", "7K2Q-FM4XD", "", "a/b", "%3Cb%3Ex%22"];
    const cases: [string, string][] = [["2HD5WN0J8C", "no card"], ["M4T8XR6PZ1", "two cards"], [CARD_B, "withdrawn"], ["5PZ8KR3XQW", "an account on another platform only"], ...unreadable.map((u): [string, string] => [u, "does not read"])];
    const redirects = async (): Promise<void> => {
      for (const [typed, to] of [["7k2q9fm4xd", "/hang/7K2Q9FM4XD"], ["7K2Q9FM4XO", "/hang/7K2Q9FM4X0"], ["lK2Q9FM4XD", "/hang/1K2Q9FM4XD"]] as const) {
        const res = await worker.fetch(`/hang/${typed}`, { redirect: "manual" });
        assert.deepEqual([res.status, res.headers.get("location")], [301, to], `/hang/${typed}`);
        checkVisitorHeaders(`/hang/${typed}`, res, { cache: "public, max-age=60", more: ["location"] });
      }
    };
    for (const [typed, why] of cases) {
      const res = await worker.fetch(`/hang/${typed}`, { redirect: "manual" });
      assert.deepEqual([res.status, res.headers.get("location")], [302, "/hang"], `/hang/${typed} (${why})`);
      checkVisitorHeaders(`/hang/${typed}`, res, { cache: "public, max-age=60", more: ["location"] });
      assert.ok(!(await res.text()).includes("<b>x"), `/hang/${typed}: escaped`);
    }
    await redirects();

    // With an object that answers nothing, a short ID that reads is 500; one that does not, and another spelling,
    // are answered as before: the Worker did not ask.
    await worker.proofLog.setStoredSchemaVersion("another");
    await worker.proofLog.restart();
    try {
      const logged = worker.logLines().length;
      const failed = await worker.fetch(`/hang/${CARD_A}`);
      assert.equal(failed.status, 500);
      checkVisitorHeaders("a page that failed", failed, { cache: "no-store" });
      assert.deepEqual(worker.logLines().slice(logged).map((l) => JSON.parse(l)), [{ event: "internal_error", page: "hang", where: "schema", error: "Error" }]);
      for (const typed of unreadable) assert.deepEqual([(await worker.fetch(`/hang/${typed}`, { redirect: "manual" })).status], [302], `/hang/${typed}`);
      await redirects();
      assert.equal((await getPage(worker, "/hang")).status, 200, "/hang does not ask the proof log");
    } finally {
      await worker.proofLog.setStoredSchemaVersion("the build's");
      await worker.proofLog.restart();
    }
  });
});

describe("the demonstration's player", () => {
  test("/demo.js: sent by Static Assets without the Worker, with the pages' headers; it is the file of the repository, and nothing in it reaches another site or asks for anything", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    await worker.seen();
    const res = await worker.fetch("/demo.js");
    assert.deepEqual([res.status, res.headers.get("content-type")], [200, "text/javascript; charset=utf-8"]);
    checkVisitorHeaders("/demo.js", res, { cache: "no-cache" });
    const script = await res.text();
    assert.equal(script, readFileSync(join(WORKER_DIR, "site", "demo.js"), "utf8"));
    // Without its comments: no address, no request, no code made from text, no HTML written, no other page gone to.
    const code = script.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const s of ["http", "fetch", "XMLHttpRequest", "sendBeacon", "WebSocket", "import", "eval", "Function(", "innerHTML", "location", "cookie", "localStorage", ".style"]) assert.ok(!code.includes(s), `demo.js has ${s}`);
    assert.doesNotMatch(script, /[^\x00-\x7f]/, "ASCII only: Static Assets sends no charset on Cloudflare");
    for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await worker.fetch("/demo.js", { method })).status, 405, `${method} /demo.js`);
    assert.deepEqual(await worker.seen(), [], "the Worker's code ran for none of these requests");
  });
});

describe("the script of the home page's deck of cards", () => {
  test("/deck.js: sent by Static Assets without the Worker, with the pages' headers; it is the file of the repository, and nothing in it reaches another site, asks for anything or writes HTML", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    await worker.seen();
    const res = await worker.fetch("/deck.js");
    assert.deepEqual([res.status, res.headers.get("content-type")], [200, "text/javascript; charset=utf-8"]);
    checkVisitorHeaders("/deck.js", res, { cache: "no-cache" });
    const script = await res.text();
    assert.equal(script, readFileSync(join(WORKER_DIR, "site", "deck.js"), "utf8"));
    // Without its comments: no address, no request, no code made from text, no HTML written, no other page gone to, nothing kept.
    const code = script.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const s of ["http", "fetch", "XMLHttpRequest", "sendBeacon", "WebSocket", "import", "eval", "Function(", "innerHTML", "location", "cookie", "localStorage"]) assert.ok(!code.includes(s), `deck.js has ${s}`);
    // The one style it sets itself is where the card under the finger is; every other is a class of the style sheet's.
    assert.deepEqual([...new Set(code.match(/\.style\b[.\w]*/g))], [".style.transform"]);
    // What it looks for is what the home page has: the deck, its cards, the empty card, and the row at the end.
    assert.deepEqual([...code.matchAll(/querySelector\("([^"]*)"\)/g)].map((m) => m[1]), [".fan", ".cards", ".next", ".end .row .cards"]);
    assert.doesNotMatch(script, /[^\x00-\x7f]/, "ASCII only: Static Assets sends no charset on Cloudflare");
    for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await worker.fetch("/deck.js", { method })).status, 405, `${method} /deck.js`);
    assert.deepEqual(await worker.seen(), [], "the Worker's code ran for none of these requests");
  });

  test("the home page loads it, after the counts' script, and no other page does", async () => {
    await pagesWorld(worker, "2026-11-18", [r("2026-11-06", cardStarting(CARD_A), "threads:alice")]);
    const { page } = await getPage(worker, "/");
    assert.deepEqual(page.match(/<script src="[^"]*"/g), ['<script src="/count.js"', '<script src="/deck.js"']);
    assert.ok(page.includes(DECK_SCRIPT) && page.indexOf(DECK_SCRIPT) < page.indexOf("</head>"), "in the head, deferred, holding nothing");
    for (const path of [`/p/${CARD_A}`, "/threads/@alice", "/proof-log", "/faq", "/verify", "/check", "/prepare", "/privacy", "/developers", "/why", "/how", "/hang", `/hang/${CARD_A}`, "/feedback", "/nothing"]) {
      assert.ok(!(await (await worker.fetch(path)).text()).includes("deck.js"), `${path} does not load /deck.js`);
    }
  });
});

describe("the script of the proof log page's 更多", () => {
  test("/more.js: sent by Static Assets without the Worker, with the pages' headers; it is the file of the repository; its one request is to where 更多 goes, the one page it opens is that one, and it writes no HTML and keeps nothing", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    await worker.seen();
    const res = await worker.fetch("/more.js");
    assert.deepEqual([res.status, res.headers.get("content-type")], [200, "text/javascript; charset=utf-8"]);
    checkVisitorHeaders("/more.js", res, { cache: "no-cache" });
    const script = await res.text();
    assert.equal(script, readFileSync(join(WORKER_DIR, "site", "more.js"), "utf8"));
    const code = script.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.deepEqual(code.match(/\bfetch\([^,]*,/g), ["fetch(link.href,"]);
    assert.deepEqual(code.match(/\blocation\b[^;]*/g), ["location.assign(link.href)"]);
    for (const s of ["http", "XMLHttpRequest", "sendBeacon", "WebSocket", "import", "eval", "Function(", "innerHTML", "insertAdjacentHTML", "history", "cookie", "localStorage", "sessionStorage", ".style"]) assert.ok(!code.includes(s), `more.js has ${s}`);
    assert.doesNotMatch(script, /[^\x00-\x7f]/, "ASCII only: Static Assets sends no charset on Cloudflare");
    for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await worker.fetch("/more.js", { method })).status, 405, `${method} /more.js`);
    assert.deepEqual(await worker.seen(), [], "the Worker's code ran for none of these requests");
  });
  // That /proof-log loads it and no other page does is getPage's to check (pages.ts); what it does in a browser, web/test/worker-proof-log.ts's.
});

describe("the counts' script", () => {
  test("/count.js: sent by Static Assets without the Worker, with the pages' headers; it is the file of the repository; its one request is to this origin's counts, and it reads no card proof device ID", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    await worker.seen();
    const res = await worker.fetch("/count.js");
    assert.deepEqual([res.status, res.headers.get("content-type")], [200, "text/javascript; charset=utf-8"]);
    checkVisitorHeaders("/count.js", res, { cache: "no-cache" });
    const script = await res.text();
    assert.equal(script, readFileSync(join(WORKER_DIR, "site", "count.js"), "utf8"));
    // Without its comments: one request, to a path of this origin; no other kind of request, no address, no code made from text.
    const code = script.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.deepEqual(code.match(/fetch\(/g), ["fetch("]);
    assert.ok(code.includes('fetch("/api/v1/counts", {'));
    for (const s of ["http", "XMLHttpRequest", "sendBeacon", "WebSocket", "import", "eval", "Function(", "innerHTML", "location", "cookie", "localStorage", "card_proof_device_id", "device_id", ".style"]) assert.ok(!code.includes(s), `count.js has ${s}`);
    assert.doesNotMatch(script, /[^\x00-\x7f]/, "ASCII only: Static Assets sends no charset on Cloudflare");
    for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await worker.fetch("/count.js", { method })).status, 405, `${method} /count.js`);
    assert.deepEqual(await worker.seen(), [], "the Worker's code ran for none of these requests");
  });
});

describe("the copy buttons' script", () => {
  test("/copy.js: the old back end's and the FAQ's lines, sent by Static Assets without the Worker, with the pages' headers and an ETag to ask again by; nothing in it reaches another site", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    await worker.seen();
    const res = await worker.fetch("/copy.js");
    assert.deepEqual([res.status, res.headers.get("content-type")], [200, "text/javascript; charset=utf-8"]);
    checkVisitorHeaders("/copy.js", res, { cache: "no-cache" });
    const script = await res.text();
    assert.equal(script, readFileSync(join(WORKER_DIR, "site", "copy.js"), "utf8"));
    assert.ok(script.includes('document.querySelectorAll("button[data-copy], button[data-copy-text]")'));
    // On the FAQ it opens the question the address names, when the page opens and when the part after # changes.
    assert.ok(script.includes("document.getElementById(address.slice(hash + 1))") && script.includes('addEventListener("hashchange"'));
    for (const s of ["http", "fetch", "XMLHttpRequest", "sendBeacon", "import", "eval", "innerHTML", "location"]) assert.ok(!script.includes(s), `copy.js has ${s}`);
    const etag = res.headers.get("etag");
    assert.match(etag ?? "", /^"[0-9a-f]+"$/);
    const again = await worker.fetch("/copy.js", { headers: { "If-None-Match": etag! } });
    assert.deepEqual([again.status, await again.text()], [304, ""]);
    checkVisitorHeaders("/copy.js again", again, { cache: "no-cache" });
    assert.equal((await worker.fetch("/copy.js", { headers: { "If-None-Match": '"0000000000000000"' } })).status, 200);
    const head = await worker.fetch("/copy.js", { method: "HEAD" });
    assert.deepEqual([head.status, await head.text(), head.headers.get("etag")], [200, "", etag]);
    // Static Assets' 405 has no Allow.
    for (const method of ["POST", "PUT", "DELETE"]) {
      const no = await worker.fetch("/copy.js", { method });
      assert.deepEqual([no.status, no.headers.get("allow")], [405, null], `${method} /copy.js`);
      checkVisitorHeaders(`${method} /copy.js`, no, { cache: "no-cache" });
    }
    assert.deepEqual(await worker.seen(), [], "the Worker's code ran for none of these requests");
  });
});

/** card-proof.json's sentences that prepare.md says again. `locksAfterThree`: what the web's screen says of the card locking after a wrong PIN, when the number of tries left is not known. */
function cardProofSentences(): { componentUnreachable: string; noReader: string; readAgain: string; popupBlocked: string; locksAfterThree: string } {
  const c = JSON.parse(readCopy("card-proof.json")) as { stops: Record<string, string>; read: Record<string, string>; common: Record<string, string>; pin: Record<string, string> };
  return { componentUnreachable: c.stops.component_unreachable!, noReader: c.stops.no_reader!, readAgain: c.read.read_again!, popupBlocked: c.common.popup_blocked!, locksAfterThree: c.read.pin_tries_unknown! };
}

describe("what a card proof needs", () => {
  test("every sentence of prepare.md, in order, then the foot; its two links to MOICA's site; the preview", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const { status, page } = await getPage(worker, "/prepare");
    assert.equal(status, 200);
    const want = ["1. ", "2. ", "3. ", "4. "].flatMap((heading) => copyLines(block("prepare.md", heading)));
    const foot = copyLines(block("home.md", "頁尾"));
    wantLines(page, [...want, ...foot]);
    assert.ok(squash(visibleText(page)).endsWith(squash(want[want.length - 1]!) + foot.map(squash).join("")), "nothing between the last situation and the foot");
    // The two links, to the addresses prepare.md gives under their sections.
    for (const [heading, words, href] of [
      ["3. ", "內政部憑證管理中心的下載頁", "https://moica.nat.gov.tw/rac_plugin.html"],
      ["4. ", "內政部憑證管理中心的網站", "https://moica.nat.gov.tw/"],
    ] as const) {
      assert.ok(copySection("prepare.md", heading).includes(`「${words}」是連結，連到 \`${href}\``), `prepare.md ${heading} says where ${words} goes`);
      assert.ok(page.includes(`<a href="${href}">${words}</a>`), `the page links ${words} to ${href}`);
    }
    const { title, site, summary } = previewOf("prepare.md", "連結被貼出去時的預覽");
    wantPreview(page, title, site);
    assert.equal(summary, "");
    assert.doesNotMatch(page, OG_DESCRIPTION);
  });

  test("the sentences it shares with the card proof's screens are card-proof.json's", () => {
    const useReader = (JSON.parse(readCopy("card-proof.json")) as { choose: Record<string, string> }).choose.use_reader!;
    assert.ok(block("prepare.md", "3. ").join("\n").includes(`選「${useReader}」`), `prepare.md step 4 says 選「${useReader}」`);
    const situations = block("prepare.md", "4. ").join("\n");
    const s = cardProofSentences();
    const [unreachable] = s.componentUnreachable.split("。");
    const [noReader, checkReader] = s.noReader.split("。");
    const [popupHeading, popupBody] = [s.popupBlocked.slice(0, s.popupBlocked.indexOf("。")), s.popupBlocked.slice(s.popupBlocked.indexOf("。") + 1)];
    for (const shared of [`畫面寫「${unreachable}」`, `按「${s.readAgain}」`, `畫面寫「${noReader}」`, `${checkReader}。`, `${popupHeading}\n${popupBody}`, s.locksAfterThree]) {
      assert.ok(situations.includes(shared), `prepare.md section 4 says ${JSON.stringify(shared)}`);
    }
  });
});

/**
 * check.md's four pictures (示意圖): one for each of the three things of section 2, then the one of the date. Each its
 * words (its title first), what a screen reader is told, and whether its last line is the sentence under the picture
 * (最後一句在圖的下面).
 */
function checkPictures(): { name: string; picture: string[]; told: string[]; note: boolean }[] {
  const pictures = copySection("check.md", "示意圖").split("\n### ").slice(1);
  assert.deepEqual(pictures.map((p) => p.slice(0, p.indexOf("\n"))), ["第 1 塊", "第 2 塊", "第 3 塊", "日期"], "check.md has a picture for each of the three things and one of the date");
  return pictures.map((p) => {
    const name = p.slice(0, p.indexOf("\n"));
    const blocks = codeBlocks(p);
    assert.equal(blocks.length, 2, `check.md, picture ${name}: two code blocks`);
    return { name, picture: blocks[0]!, told: blocks[1]!, note: p.includes("最後一句在圖的下面") };
  });
}

describe("how to check a proof", () => {
  test("every sentence of check.md, in order, then the foot; three things, each its title, its picture and its sentence; the date's picture; the highlighted words only in the pictures; ○ and ✕ only by the domains; the one link, to how to verify; the preview", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const { status, page } = await getPage(worker, "/check");
    assert.equal(status, 200);
    // The test site writes its own domain where check.md writes iamreal.tw, and the rest as it is (check.md, 測試網站).
    const host = "test.iamreal.tw";
    const onTestSite = ["iamreal.tw", host];
    const pictures = checkPictures().map((p) => ({ ...p, picture: copyLines(p.picture, ...onTestSite), told: copyLines(p.told, ...onTestSite).join("") }));
    /** A picture's lines as the page reads: its title, what a screen reader is told, its pieces and the sentence under it. */
    const read = (p: (typeof pictures)[number]): string[] => [p.picture[0]!, p.told, ...p.picture.slice(1)];

    // Section 2: each thing its numbered title, its picture, its sentence. Section 3: its heading, the date's picture, its two sentences.
    const things = copyLines(block("check.md", "2. "), ...onTestSite);
    assert.equal(things.length, 6, "check.md section 2: three things, a title and a sentence each");
    const date = copyLines(block("check.md", "3. "));
    const want = [
      ...copyLines(block("check.md", "1. ")),
      ...[0, 1, 2].flatMap((i) => [things[2 * i]!, ...read(pictures[i]!), things[2 * i + 1]!]),
      date[0]!,
      ...read(pictures[3]!),
      ...date.slice(1),
      ...copyLines(block("check.md", "4. ")),
      ...copyLines(block("check.md", "5. ")),
    ];
    const foot = copyLines(block("home.md", "頁尾"));
    wantLines(page, [...want, ...foot]);
    assert.ok(squash(visibleText(page)).endsWith(squash(want[want.length - 1]!) + foot.map(squash).join("")), "nothing between the last line and the foot");

    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    assert.doesNotMatch(main, /<details|<img|<svg/, "nothing folded, no image");
    assert.doesNotMatch(page, /\sstyle=/, "no inline style");

    const risks = /<section class="intro">[\s\S]*?<ul class="dots">([\s\S]*?)<\/ul>/.exec(main);
    assert.ok(risks !== null, "the introduction lists the risks before the numbered checks");
    assert.deepEqual([...risks[1]!.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]), copyLines(block("check.md", "1. ")).slice(2, -1));

    // The three things: an ordered list, each item its numbered title, then one picture, then its sentence.
    const list = /<ol class="things">([\s\S]*?)<\/ol>/.exec(main);
    assert.ok(list !== null, "the three things are an <ol>");
    const items = [...list[1]!.matchAll(/<li class="thing">([\s\S]*?)<\/li>/g)].map((m) => m[1]!);
    assert.equal(items.length, 3, "one item a thing");
    items.forEach((item, i) => {
      const m = /^\s*<h2><span class="n">(\d)<\/span>([^<]*)<\/h2>\s*<figure class="sketch[^"]*">[\s\S]*?<\/figure>\s*<p>([^<]*)<\/p>\s*$/.exec(item);
      assert.ok(m !== null, `thing ${i + 1}: its title, its picture, its sentence:\n${item}`);
      assert.deepEqual([`${m[1]} ${unescapeHtml(m[2]!)}`, unescapeHtml(m[3]!)], [things[2 * i], things[2 * i + 1]], `thing ${i + 1}: its words`);
    });

    // Each picture: its title, what a screen reader is told, its pieces hidden from a screen reader and, under the
    // picture of the accounts, its one sentence, read as it is (check.md, 示意圖).
    const figures = [...main.matchAll(/<figure class="sketch[^"]*">([\s\S]*?)<\/figure>/g)].map((f) => f[1]!);
    assert.equal(figures.length, 4, "four pictures: one a thing, one of the date");
    assert.ok(main.indexOf(figures[3]!) > main.indexOf("</ol>"), "the date's picture after the three things");
    for (const [i, p] of pictures.entries()) {
      const m = /^\s*<figcaption>([^<]*)<\/figcaption>\s*<p class="sr">([^<]*)<\/p>\s*<div class="sketch-body" aria-hidden="true">([\s\S]*?)<\/div>\s*(?:<p class="sketch-note">([^<]*)<\/p>\s*)?$/.exec(figures[i]!);
      assert.ok(m !== null, `picture ${p.name}: its title, what a screen reader is told, its hidden pieces and the sentence under it:\n${figures[i]}`);
      const note = p.note ? p.picture[p.picture.length - 1]! : undefined;
      const pieces = note === undefined ? p.picture.slice(1) : p.picture.slice(1, -1);
      assert.deepEqual([unescapeHtml(m[1]!), unescapeHtml(m[2]!), squash(visibleText(m[3]!)), m[4] === undefined ? undefined : unescapeHtml(m[4])], [p.picture[0], p.told, squash(pieces.join("")), note], `picture ${p.name}: its words`);
      assert.match(p.picture[0]!, /（示意）$/, `picture ${p.name}: its title says it is an illustration`);
    }
    assert.deepEqual(pictures.map((p) => p.note), [false, true, false, false], "a sentence under the picture of the accounts only");

    // The words to look at, on the highlighter yellow, and only these: the link, the extra underscore, .abc.com, rn and
    // 12 天前 (check.md, 示意圖). Each inside a picture's hidden pieces; never a whole account, never outside a picture.
    const marked = [...page.matchAll(/<mark>([^<]*)<\/mark>/g)].map((m) => unescapeHtml(m[1]!));
    assert.deepEqual(marked, [`${host}/p/7K2Q9FM4XD`, "_", ".abc.com", "rn", "12 天前"]);
    const inPictures = figures.flatMap((f) => [...(/<div class="sketch-body" aria-hidden="true">([\s\S]*?)<\/div>\s*(?:<p class="sketch-note">|$)/.exec(f)?.[1] ?? "").matchAll(/<mark>/g)]);
    assert.equal(inPictures.length, marked.length, "every highlighted word in a picture's hidden pieces");
    assert.ok(figures[1]!.includes("@alice<mark>_</mark>"), "of @alice_, only its underscore");

    // ○ and ✕ mark only the domains, in pairs: none by an account (principles.md, 原則 4). The link of the profile is in a frame.
    const [profile, accounts, domains] = figures;
    assert.doesNotMatch(profile! + accounts! + figures[3]!, /[○✕✓✔]/, "no mark but by the domains");
    assert.match(profile!, /<p class="link-row boxed">[\s\S]*?<mark>/, "the link of the profile in its frame");
    assert.match(accounts!, /＝[\s\S]*≠/, "the accounts compared with ＝ and ≠");
    const marks = [...domains!.matchAll(/<span class="mark">([^<]*)<\/span>\s*<span class="domain">((?:[^<]|<\/?(?:b|mark)>)*)<\/span>/g)].map((m) => [m[1], unescapeHtml(m[2]!.replace(/<\/?(?:b|mark)>/g, ""))]);
    assert.deepEqual(marks, [["○", host], ["✕", `${host}.abc.com`], ["✕", "iarnreal.tw"]], "each domain with its mark, the right one the site's own");
    assert.ok(domains!.includes(`<span class="domain"><b>${host}</b></span>`), "the right domain in bold");

    // What a proof cannot tell: a list of two.
    const limits = /<section class="limits">\s*<h2>([^<]*)<\/h2>\s*<ul>([\s\S]*?)<\/ul>\s*<\/section>/.exec(main);
    assert.ok(limits !== null, "what a proof cannot tell: its heading and a list");
    assert.deepEqual([limits[1], ...[...limits[2]!.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1])], copyLines(block("check.md", "4. ")));

    // Its one link: how to verify the proof log.
    assert.ok(copySection("check.md", "5. ").includes("「如何驗證證明紀錄」是連結，連到 `/verify`"), "check.md says where 如何驗證證明紀錄 goes");
    assert.deepEqual([...main.matchAll(/<a\s[^>]*>[^<]*<\/a>/g)].map((m) => m[0]), ['<a href="/verify">如何驗證證明紀錄</a>']);

    const { title, site, summary } = previewOf("check.md", "連結被貼出去時的預覽");
    wantPreview(page, title, site);
    assert.equal(summary, "");
    assert.doesNotMatch(page, OG_DESCRIPTION);
  });
});

describe("for developers", () => {
  test("every sentence of developers.md, in order, then the foot; the addresses in the monospace of an address, none of them a link; its four links, to the two files of the specification, to how to verify and to the developer document; the preview; counted", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const res = await worker.fetch("/developers");
    const page = await res.text();
    assert.equal(res.status, 200);
    checkVisitorHeaders("/developers", res, { cache: "public, max-age=60", script: true });
    const want = ["1. ", "2. ", "3. ", "4. "].flatMap((heading) => copyLines(block("developers.md", heading)));
    const foot = copyLines(block("home.md", "頁尾"));
    wantLines(page, [...want, ...foot]);
    assert.ok(squash(visibleText(page)).endsWith(squash(want[want.length - 1]!) + foot.map(squash).join("")), "nothing between the last sentence and the foot");
    // Each item of section 2 is three lines: its name, its address, what it is. The address is written as code, not a link.
    const items = block("developers.md", "2. ").slice(2).join("\n").split("\n\n").filter((item) => item.split("\n").length === 3);
    assert.equal(items.length, 5, "developers.md section 2 has five items of three lines");
    for (const item of items) {
      const [name, address] = item.split("\n");
      assert.ok(page.includes(`<dt>${name}</dt>`), `the name ${name}`);
      assert.ok(page.includes(`<code>${address}</code>`), `the address ${address} in code`);
    }
    // The page's four links, where developers.md says they go; and nothing else in <main> is a link.
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    const linked: [string, string, string][] = [
      ["2. ", "spec/record.md", "https://github.com/iamreal-tw/iamreal/blob/main/spec/record.md"],
      ["2. ", "spec/proof-verification.md", "https://github.com/iamreal-tw/iamreal/blob/main/spec/proof-verification.md"],
      ["3. ", "如何驗證證明紀錄", "/verify"],
      ["4. ", "docs/developers.md", "https://github.com/iamreal-tw/iamreal/blob/main/docs/developers.md"],
    ];
    for (const [heading, words, href] of linked) {
      assert.ok(copySection("developers.md", heading).includes(`「${words}」是連結，連到 \`${href}\``), `developers.md ${heading} says where ${words} goes`);
    }
    assert.deepEqual([...main.matchAll(/<a\s[^>]*>[^<]*<\/a>/g)].map((m) => m[0]), linked.map(([, words, href]) => `<a href="${href}">${words}</a>`));
    assert.ok(existsSync(join(REPO_DIR, "docs", "developers.md")));
    for (const path of ["spec/record.md", "spec/proof-verification.md"]) assert.ok(existsSync(join(REPO_DIR, path)), path);
    // The field's name, in the monospace of a field (#711).
    assert.equal([...main.matchAll(/<code>circuit<\/code>/g)].length, 3, "circuit in code, three times");
    const { title, site, summary } = previewOf("developers.md", "連結被貼出去時的預覽");
    wantPreview(page, title, site);
    assert.equal(summary, "");
    assert.doesNotMatch(page, OG_DESCRIPTION);
    assert.ok(page.includes(countScript("/developers")), "the page is counted as developers");
  });

  test("/llms.txt: developers.md's text exactly, as plain text in UTF-8; the same on a test log's site and on the production log's; HEAD has no body; any other method 405", async () => {
    // The first code block after the heading: the text has a "## " heading of its own, so it is not read by sections.
    const copy = readCopy("developers.md");
    const at = copy.indexOf("\n## llms.txt\n");
    assert.ok(at >= 0, "developers.md has a section llms.txt");
    const want = codeBlocks(copy.slice(at))[0]!.join("\n") + "\n";
    for (const kind of ["test", "production"] as const) {
      await pagesWorld(worker, "2026-11-18", [], { kind });
      const res = await worker.fetch("/llms.txt");
      assert.equal(res.status, 200, kind);
      assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8", kind);
      checkVisitorHeaders(`/llms.txt on the ${kind} log's site`, res, { cache: "public, max-age=60", noindex: kind === "test" });
      assert.equal(await res.text(), want, kind);
    }
    await pagesWorld(worker, "2026-11-18", []);
    const head = await worker.fetch("/llms.txt", { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
    const post = await worker.fetch("/llms.txt", { method: "POST" });
    assert.equal(post.status, 405);
    // Its five links: the two raw Markdown files of the specification a record's circuit is in (#711), the page of this site, and two more raw Markdown files; all of them in this repository.
    const raw = "https://raw.githubusercontent.com/iamreal-tw/iamreal/main/";
    const links = [...want.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    assert.deepEqual(links, [`${raw}spec/record.md`, `${raw}spec/proof-verification.md`, "https://iamreal.tw/developers", `${raw}docs/developers.md`, `${raw}spec/README.md`]);
    for (const link of links.filter((link) => link.startsWith(raw))) assert.ok(existsSync(join(REPO_DIR, link.slice(raw.length))), link);
  });
});

describe("why a proof", () => {
  test("every sentence of why.md, in order, then the foot; one post, three threads of comments with one, three and five small cards, two boxes, one button; the drawings hidden from a screen reader; the preview; counted", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const res = await worker.fetch("/why");
    const page = await res.text();
    assert.equal(res.status, 200);
    checkVisitorHeaders("/why", res, { cache: "public, max-age=60", script: true });
    const want = ["1. ", "2. "].flatMap((heading) => codeBlocks(copySection("why.md", heading)).flatMap((b) => copyLines(b)));
    const foot = copyLines(block("home.md", "頁尾"));
    wantLines(page, [...want, ...foot]);
    assert.ok(squash(visibleText(page)).endsWith(squash(want[want.length - 1]!) + foot.map(squash).join("")), "nothing between the button and the foot");
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    // The page's name is its <h1>, the first line of section 1; the kicker of section 3 is an <h2>, and so is section 2's one sentence.
    assert.equal(firstMatch(/<h1[^>]*>([^<]*)<\/h1>/, main), block("why.md", "1. ")[0]);
    const h2 = [...main.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((m) => squash(visibleText(m[1]!)));
    assert.deepEqual(h2, [squash(block("why.md", "2. ")[0]!)]);
    assert.ok(main.includes(`<p class="heading">${copyLines(block("why.md", "1. "))[1]}</p>`), "the heading of section 1, in one line");
    // One example post, its avatars and the grey bars of its accounts hidden from a screen reader; the question right under it.
    assert.equal(main.split('<figure class="post"').length - 1, 1);
    const post = main.slice(main.indexOf('<figure class="post"'), main.indexOf("</figure>", main.indexOf('<figure class="post"')));
    const drawn = post.match(/<span class="(?:avatar a\d+|who)"[^>]*>/g)!;
    for (const d of drawn) assert.match(d, /aria-hidden="true"/);
    // An avatar of its own for the author and for each comment: none of the comments has the author's.
    const avatars = drawn.filter((d) => d.includes("avatar"));
    assert.equal(avatars.length, 4);
    assert.equal(new Set(avatars).size, 4);
    assert.equal(post.match(/<span class="who"/g)!.length, 3, "a grey bar for the account of each of the three comments");
    // The figure: told in one sentence, the drawing hidden; three threads of six comments, the small cards in one, three and five of them, faces only.
    const figure = main.slice(main.indexOf('<figure class="grow"'), main.indexOf("</figure>", main.indexOf('<figure class="grow"')));
    assert.equal(firstMatch(/<p class="sr">([^<]*)<\/p>/, figure), block("why.md", "2. ", 1)[0]);
    assert.match(figure, /<div class="threads" aria-hidden="true">/);
    const threads = figure.split('<div class="thread">').slice(1);
    assert.deepEqual(threads.map((t) => firstMatch(/<p class="label">([^<]*)<\/p>/, t)), block("why.md", "2. ", 2).slice(0, 3));
    assert.deepEqual(threads.map((t) => t.split("<li>").length - 1), [6, 6, 6]);
    assert.deepEqual(threads.map((t) => t.split("face-only").length - 1), [1, 3, 5]);
    // The same six accounts in each thread, an avatar of its own each: which comment has a card changes nothing of them.
    const rows = threads.map((t) => [...t.matchAll(/<li><span class="avatar a(\d+)" aria-hidden="true"><\/span>/g)].map((m) => m[1]));
    assert.equal(new Set(rows[0]).size, 6);
    assert.deepEqual(rows[1], rows[0]);
    assert.deepEqual(rows[2], rows[0]);
    assert.doesNotMatch(figure, /<p class="card-|@/, "the small cards have no words");
    // Two boxes: now in a solid frame, what is hoped for dashed.
    const boxes = [...main.matchAll(/<div class="tier (now|later)"><p class="when">([^<]*)<\/p>/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(boxes, [["now", "現在"], ["later", "願景"]]);
    // The one link is the button, to where the navigation bar's goes.
    assert.deepEqual(main.match(/<a\s[^>]*>[^<]*<\/a>/g), [`<a class="${buttonVariants({ size: "xl" })} big" href="/proof" data-count="start_card_proof">取得我的島民證明</a>`]);
    // No word the outward words leave out (GLOSSARY.md, 對外), and none of the words the page had before (#713).
    notOnPage(main, "過卡", "證明紀錄", "宣告", "一則「真心推薦」", "我們需要更多可以驗證的資訊", "真實台灣人的討論空間", "共同基礎");
    // What the heading of section 1 was, and the section of one sentence that stood between the two (2026-12-02).
    notOnPage(main, "我們看得見聲量", "卻不一定看得清它的來源。", "我們需要可以驗證的資訊。");
    assert.equal(main.split("<section").length - 1, 2, "two sections");
    const { title, site, summary } = previewOf("why.md", "連結被貼出去時的預覽");
    wantPreview(page, title, site);
    assert.ok(copySection("why.md", "連結被貼出去時的預覽").includes(`\`${title}｜島民證明\``), "why.md gives the <title>");
    assert.equal(summary, "");
    assert.doesNotMatch(page, OG_DESCRIPTION);
    assert.ok(page.includes(countScript("/why")), "the page is counted as why");
  });
});

/** how.md's two pictures (示意圖): each its words (its title first, the sentence under it last if it has one) and what a screen reader is told. */
function howPictures(): { picture: string[]; told: string }[] {
  const pictures = copySection("how.md", "示意圖").split("\n### ").slice(1);
  assert.deepEqual(pictures.map((p) => p.slice(0, p.indexOf("\n"))), ["圖 1", "圖 2"], "how.md has two pictures");
  return pictures.map((p) => {
    const blocks = codeBlocks(p);
    assert.equal(blocks.length, 2, `how.md, ${p.slice(0, p.indexOf("\n"))}: two code blocks`);
    return { picture: copyLines(blocks[0]!), told: copyLines(blocks[1]!).join("") };
  });
}

describe("how it works", () => {
  test("every sentence of how.md, in order, with its two pictures where it places them, then the foot; its title the <h1> and each section's heading an <h2>; the two things anyone can check a numbered list; section 6's questions small headings, the quiz's statements each with its mark and why under it, its points led by their first sentence in bold where how.md says; its seven links, to the source and the proof log, the privacy statement, the government's certificate policy and the three ways on, and no button to get one; the preview; counted", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const res = await worker.fetch("/how");
    const page = await res.text();
    assert.equal(res.status, 200);
    checkVisitorHeaders("/how", res, { cache: "public, max-age=60", script: true });
    const sections = ["1. ", "2. ", "3. ", "4. ", "5. ", "6. ", "7. "];
    // A picture is read where its section places it (（圖 N，見「示意圖」）): its title, what a screen reader is
    // told, its words and the sentence under it.
    const pictures = howPictures();
    const read = (raw: string): string[] => {
      const n = /^（圖 (\d)，見「示意圖」）$/.exec(raw.trim());
      if (n === null) return copyLines([raw]);
      const p = pictures[Number(n[1]) - 1]!;
      return [p.picture[0]!, p.told, ...p.picture.slice(1)];
    };
    // A numbered item's number is the list's, not words of the page.
    const want = sections.flatMap((heading) => block("how.md", heading).flatMap(read).map((l) => l.replace(/^\d+\. /, "")));
    assert.equal(want.filter((l) => l === pictures[0]!.picture[0] || l === pictures[1]!.picture[0]).length, 2, "each picture placed once");
    const foot = copyLines(block("home.md", "頁尾"));
    wantLines(page, [...want, ...foot]);
    assert.ok(squash(visibleText(page)).endsWith(squash(want[want.length - 1]!) + foot.map(squash).join("")), "nothing between the last sentence and the foot");
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    // The page's name is its <h1>; sections 2 to 7 each start with an <h2>, their first line.
    assert.equal(firstMatch(/<h1[^>]*>([^<]*)<\/h1>/, main), block("how.md", "1. ")[0]);
    assert.deepEqual([...main.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]), sections.slice(1).map((heading) => block("how.md", heading)[0]));
    // The pictures: what a screen reader is told is hidden from sight, the drawing hidden from a screen reader; no image, no inline style.
    const figures = [...main.matchAll(/<figure class="sketch [^"]*">([\s\S]*?)<\/figure>/g)].map((m) => m[1]!);
    assert.equal(figures.length, 2, "two pictures");
    figures.forEach((f, i) => {
      assert.equal(firstMatch(/<figcaption>([^<]*)<\/figcaption>/, f), pictures[i]!.picture[0]);
      assert.equal(firstMatch(/<p class="sr">([^<]*)<\/p>/, f), pictures[i]!.told);
      assert.match(f, /<div class="sketch-body" aria-hidden="true">/);
    });
    assert.equal(firstMatch(/<p class="sketch-note">([^<]*)<\/p>/, figures[1]!), pictures[1]!.picture[pictures[1]!.picture.length - 1], "picture 2's last line is the sentence under it");
    assert.doesNotMatch(main, /<img|<svg/, "no image");
    assert.doesNotMatch(page, /\sstyle=/, "no inline style");
    // Section 5: the two things, a numbered list.
    const two = block("how.md", "5. ").filter((l) => /^\d+\. /.test(l));
    assert.equal(two.length, 2);
    assert.deepEqual([...main.matchAll(/<ol[^>]*>([\s\S]*?)<\/ol>/g)].map((m) => [...m[1]!.matchAll(/<li>([^<]*)<\/li>/g)].map((li) => li[1])), [two.map((l) => l.replace(/^\d+\. /, ""))]);
    // Section 6: a question or 其他限制 is a small heading; the quiz's statements, each its mark and why under it;
    // the points under 如果島民證明用到的密碼技術被破解…… and 其他限制 led by their first sentence in bold in a list of leads, the others in a plain list. A
    // point's words are how.md's; the page makes one of them a link, checked below.
    const six = block("how.md", "6. ").filter((l) => l.trim() !== "");
    const isHeading = (l: string): boolean => l === "其他限制" || (l.endsWith("？") && !l.startsWith("("));
    assert.deepEqual([...main.matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map((m) => m[1]), six.slice(1).filter(isHeading), "the questions and 其他限制 are the small headings");
    assert.doesNotMatch(main, /<h3[^>]*>Q\./, "no Q. before a question");
    const statements = six.flatMap((l, i) => (/^\((O|X)\) /.test(l) ? [{ mark: l.slice(0, 3), says: l.slice(4), why: six[i + 1]! }] : []));
    assert.deepEqual(statements.map((s) => s.mark), ["(O)", "(X)", "(X)", "(X)", "(X)", "(X)"], "one statement right, five not");
    const quiz = firstMatch(/<ul class="quiz">([\s\S]*?)<\/ul>/, main);
    assert.deepEqual(
      [...quiz.matchAll(/<li[^>]*>[\s\S]*?<\/li>/g)].map((m) => m[0]),
      statements.map((s) => `<li${s.mark === "(O)" ? ' class="right"' : ""}><p class="statement"><span class="mark">${s.mark}</span> ${s.says}</p><p>${s.why}</p></li>`),
    );
    let led = false;
    const unlink = (h: string): string => h.replace(/<a\s[^>]*>([^<]*)<\/a>/g, "$1");
    const itemsOf = (list: string): string[] =>
      [...main.matchAll(new RegExp(`<ul class="${list}">([\\s\\S]*?)</ul>`, "g"))].flatMap((u) => [...u[1]!.matchAll(/<li>(.*?)<\/li>/g)].map((m) => unlink(m[1]!)));
    const leads = itemsOf("leads");
    const plain = itemsOf("points");
    let points = 0;
    for (const l of six) {
      if (isHeading(l)) led = l === "其他限制" || l.startsWith("如果島民證明用到的密碼技術被破解");
      if (!l.startsWith("· ")) continue;
      const point = l.slice(2);
      const lead = point.slice(0, point.indexOf("。") + 1);
      const want = led ? `<strong>${lead}</strong>${point.slice(lead.length)}` : point;
      assert.ok((led ? leads : plain).includes(want), `the point ${lead}${led ? ", led in bold, in a list of leads" : ", in a plain list"}`);
      points++;
    }
    assert.equal(points, 12, "how.md section 6 has twelve points");
    // The page's seven links, where how.md says they go; nothing else in <main> is a link, so no button to get one.
    const linked: [string, string, string][] = [
      ["1. ", "程式碼", "https://github.com/iamreal-tw/iamreal"],
      ["1. ", "證明紀錄", "/proof-log"],
      ["4. ", "隱私權說明", "/privacy"],
      ["6. ", "政府的憑證政策", "https://grca.nat.gov.tw/download/gpki_CP_v2.0.3.pdf"],
      ["7. ", "如何驗證證明紀錄", "/verify"],
      ["7. ", "用島民證明開發服務", "/developers"],
      ["7. ", "GitHub 原始碼", "https://github.com/iamreal-tw/iamreal"],
    ];
    for (const [heading, words, href] of linked) {
      assert.ok(copySection("how.md", heading).includes(`「${words}」是連結，連到 \`${href}\``), `how.md ${heading} says where ${words} goes`);
    }
    assert.deepEqual([...main.matchAll(/<a\s[^>]*>[^<]*<\/a>/g)].map((m) => m[0]), linked.map(([, words, href]) => `<a href="${href}">${words}</a>`));
    assert.doesNotMatch(main, /<button|href="\/proof"/, "no button to get one");
    // What has to be true before the page is on the production site (#718).
    const before = copySection("how.md", "在正式網站上線的前提");
    for (const words of ["資料網域", "正式的證明紀錄"]) assert.ok(before.includes(words), `how.md's prerequisites name ${words}`);
    const { title, site, summary } = previewOf("how.md", "連結被貼出去時的預覽");
    wantPreview(page, title, site);
    assert.ok(copySection("how.md", "連結被貼出去時的預覽").includes(`\`${title}｜島民證明\``), "how.md gives the <title>");
    assert.equal(summary, "");
    assert.doesNotMatch(page, OG_DESCRIPTION);
    assert.ok(page.includes(countScript("/how")), "the page is counted as how");
  });
});

describe("the links", () => {
  test("every link to this site on the home page, the page of a card, the navigation bar, the foot and the pages of this file and of test/lookup-pages.test.ts is 200, with no redirect", async () => {
    const recs = Array.from({ length: 51 }, (_, i) => r("2026-11-01", newCard(), `threads:a${String(i).padStart(2, "0")}`));
    await pagesWorld(worker, "2026-11-18", [...recs, r("2026-11-06", cardStarting(CARD_A), "threads:alice")]);
    const pages = ["/", `/p/${CARD_A}`, "/p/7K2Q9FM4XE", "/threads/@alice", "/threads/@a-b", "/proof-log", "/proof-log?q=a-b", "/faq", "/verify", "/check", "/prepare", "/privacy", "/developers", "/why", "/how", "/hang", `/hang/${CARD_A}`, "/nothing"];
    const links = new Set<string>();
    for (const path of pages) {
      const { page } = await getPage(worker, path);
      for (const m of page.matchAll(/\s(?:href|src|action)="(\/(?!\/)[^"]*)"/g)) links.add(unescapeHtml(m[1]!).replace(/#.*/, ""));
    }
    for (const want of ["/", "/proof", "/privacy", "/developers", "/why", "/how", "/verify", "/proof-log", "/faq", `/hang/${CARD_A}`, `/p/${CARD_A}`, "/pages.css", "/copy.js"]) assert.ok(links.has(want), `a page links to ${want}`);
    assert.ok([...links].some((l) => l.startsWith("/proof-log?after=")), "更多 is among them");
    const failing: string[] = [];
    for (const link of links) {
      const res = await worker.fetch(link, { redirect: "manual" });
      if (res.status !== 200) failing.push(`${link}: ${res.status}`);
    }
    assert.deepEqual(failing, []);
  });
});
