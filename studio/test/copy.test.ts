// The words of the studio's pages and mails are design/copy/studio.md's:
// every page, rendered and read as text, is its code block of the copy
// file, line for line and nothing more; every mail is its two blocks. The
// sentences are read from the copy file, never written again here.
import { originalTopics } from "../test-build/topics.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import contract from "../../design/face-contract.json" with { type: "json" };
import { block, codeBlocks, copySection } from "../../worker/test/copy.ts";
import { ACCOUNT_PROBLEMS, accountSettingsPage, deleteAccountPage, emailChangeCodePage, emailChangePage } from "../src/account-pages.ts";
import { mailOf } from "../src/mails.ts";
import { PROBLEMS, changeThreadsPage, codePage, contactNoticePage, loginPage, completeThreadsPage, registrationPage, signupPage, threadsChangeMailProblemPage, tooManyRequestsPage } from "../src/pages.ts";
import { CHECK_ACCOUNTS, WORD_BLOCKS } from "../../worker/src/face-check.ts";
import { WORKS_MOST, type Work } from "../src/work.ts";
import { TERMS, TERMS_SHA256 } from "../src/terms.ts";
import { type WallStatus, WORK_PROBLEMS, listingResult, savedPicture, savedSettings, workPage } from "../src/work-pages.ts";
import { submitPage } from "../src/submit-page.tsx";
import { RETURN_RULES } from "../src/guidelines.ts";
import { deskPage } from "../src/works-wall.tsx";
import { SOURCE_IMAGE_COPY } from "../src/source-image-script.ts";
import { BATCH_UPLOAD_COPY } from "../src/batch-upload-copy.ts";
import { createElement } from "react";
import { fromReact } from "../../worker/src/pages/react.ts";
import { DECISION_COPY } from "../src/review/decisions.ts";
import { DIALOG_WORDS, DecisionNote } from "../src/review/lists.tsx";
import { REVIEW_PROBLEMS, designersPage, registrationsPage, reviewProblemPage, unreadListPage } from "../src/review/pages.ts";
import { REVIEW_WORK_PROBLEMS, refusedSays, reviewWorkPage, reviewWorksPage } from "../src/review/work-pages.ts";

const COPY = "studio.md";
const GUIDELINES = readFileSync(new URL("../../design/face-guidelines.md", import.meta.url), "utf8");
/** The six numbered rules, as the source writes them. */
const RULES = [...GUIDELINES.matchAll(/^(\d+)\. \{#([a-z-]+)\} \*\*([^*]+)。\*\*/gm)].map(([, number, id, title]) => ({ id: id!, title: title!, number: number! }));
/** The rules outside the numbered list, in the order the copy file names them. */
const UNNUMBERED = ["account-neutrality", "wording", "public-names", "text-shade", "text-contrast", "mark-visibility", "canvas", "artwork-only", "png-file", "submission-conduct"];
/** The production studio, as the copy file's examples write it. */
const SETTING = { host: "studio.iamreal.tw", site: "iamreal.tw", data: "data.iamreal.tw", mail_from: "no-reply@studio.iamreal.tw" };

/** A page as its reader sees it: the text between the tags of <body>, its lines joined. */
function textOf(page: string): string {
  const body = page.slice(Math.max(0, page.search(/<body[ >]/)))
    .replace(/<template id="desk-guidelines">[\s\S]*?<\/template>/, "")
    .replace(/<template data-crop=""[\s\S]*?<\/template>/g, "")
    .replace(/<noscript><p class="note">[^<]*<\/p><\/noscript>/g, "")
    .replace(/<p class="note" id="[^"]+-fallback" hidden>[^<]*<\/p>/g, "")
    .replace(/<div id="[^"]+-picture-preview" class="converted-picture" hidden>[\s\S]*?<\/div>/g, "")
    .replace(/<p id="work-checking"[^>]*>[^<]*<\/p>/g, "")
    .replace(/<script type="application\/json"[^>]*>[^<]*<\/script>/g, "");
  const unescaped = body.replace(/<[^>]*>/g, "\n").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  return unescaped.split("\n").map((l) => l.trim()).filter((l) => l !== "").join("");
}

/** The lines of a code block as a page shows them: a button's [ ] and a link's [ ](網址) taken off, with the spaces around a link (`textOf` drops them too), the lines joined. */
const shown = (lines: readonly string[]): string =>
  lines
    .map((l) => l.trim().replace(/\[ ([^\]]*) \]/g, "$1").replace(/ ?\[([^\]]*)\]\(網址\) ?/g, "$1"))
    .filter((l) => l !== "")
    .join("");

/** What every page starts with: the bar's line of the copy file, then the studio's domain. */
const bar = (): string => {
  const [brand, ...links] = block(COPY, "每一頁");
  return brand! + SETTING.host + shown(links);
};

function deskWords(listed: boolean) {
  const [brand] = block(COPY, "每一頁");
  const links = block(COPY, "作品管理側欄");
  return brand! + SETTING.host + shown(listed ? links : links.filter((_, i) => i !== 2));
}

const trialBar = () => bar() + shown(block("studio-trial.md", "入口"));

test("the batch upload interface uses the copy file's words", async () => {
  const examples: Record<string, string> = { file: "夜色.png", drafts: "2", today: "30", saved: "2" };
  assert.deepEqual(Object.values(BATCH_UPLOAD_COPY).map(line => line.replace(/\{(\w+)\}/g, (_match, key) => examples[key]!)),
    block(COPY, "一次上傳多張卡面"));
});

test("the sign-up page is the copy file's", async () => {
  assert.equal(textOf(await signupPage(SETTING)), trialBar() + shown(block(COPY, "註冊")));
});

test("the first login notice is the copy file's", async () => {
  assert.equal(textOf(contactNoticePage(SETTING)), bar() + shown(block(COPY, "保留的測試帳號首次登入")));
});

test("the login page is the copy file's", async () => {
  assert.equal(textOf(await loginPage(SETTING)), trialBar() + shown(block(COPY, "登入")));
});

test("the page that takes a code is the copy file's", async () => {
  assert.equal(textOf(await codePage(SETTING, "alice@example.com")), bar() + shown(block(COPY, "輸入驗證碼")));
});

test("the page of an account that waits is the copy file's", async () => {
  assert.equal(textOf(await completeThreadsPage(SETTING)), bar() + shown(block(COPY, "補填 Threads 帳號")));
});

test("the pending registration and its other states use the copy file", async () => {
  const waiting = block(COPY, "等待確認");
  const [title] = waiting;
  const page = await registrationPage(SETTING, "alice", { status: "waiting", code: "7K2Q9F" });
  const message = waiting.find((line) => line.startsWith("我申請"));
  assert.ok(message);
  assert.match(page, new RegExp(`<textarea(?=[^>]*\\sreadonly)[^>]*>${message}</textarea>`, "i"));
  const [copied, failed] = block(COPY, "等待確認", 1);
  assert.ok(page.includes(`data-copied="${copied}" data-failed="${failed}"`));
  assert.equal(textOf(page), trialBar() + shown(waiting));
  for (const [status, copy] of [["expired", 2], ["taken", 3], ["rejected", 4], ["reserved", 5]] as const) {
    const lines = block(COPY, "等待確認", copy);
    const actions = ["[ 登出 ]", "[刪除帳號](網址)", "[卡面樣板](網址)"];
    const tail = status === "expired" ? ["[ 取得新代碼 ]", ...actions] : actions;
    assert.equal(textOf(await registrationPage(SETTING, "alice", { status })), trialBar() + shown([...(status === "expired" || status === "reserved" ? [title!] : []), ...lines, ...tail]));
  }
});

const ALICE = { email: "alice@example.com", threads: "alice" } as const;

test("the pages that ask for the Threads message link the account it goes to, in a new tab", async () => {
  const link = '<a href="https://www.threads.com/@iamreal.tw" target="_blank" rel="noopener noreferrer">$1</a>';
  const confirmation = { status: "waiting", code: "7K2Q9F" } as const;
  for (const [page, lines] of [
    [await registrationPage(SETTING, "alice", confirmation), block(COPY, "等待確認")],
    [await changeThreadsPage(SETTING, { ...ALICE, threadsChange: { threads: "bob", confirmation } }), block(COPY, "更換 Threads 帳號", 1)],
  ] as const) {
    const line = lines.find((l) => l.startsWith("請用 Threads"))!;
    assert.ok(page.includes(`<p>${line.replace(/\[(@iamreal\.tw)\]\(網址\)/, link)}</p>`), line);
  }
});

test("the Threads change form explains what will be public before saving, using the specified wording", async () => {
  assert.equal(textOf(await changeThreadsPage(SETTING, ALICE)), bar() + shown(block(COPY, "更換 Threads 帳號")));
});

test("the Threads change request and retry use the copy file", async () => {
  const section = "更換 Threads 帳號";
  const waiting = block(COPY, section, 1);
  const requested = { threads: "bob", confirmation: { status: "waiting", code: "7K2Q9F" } } as const;
  assert.equal(textOf(await changeThreadsPage(SETTING, { ...ALICE, threadsChange: requested })), bar() + shown(waiting));
  for (const [offset, status] of (["expired", "taken", "reserved", "rejected"] as const).entries()) {
    const notice = block(COPY, section, 2)[offset]!;
    const expected = waiting.flatMap((line) =>
      line.startsWith("請用 Threads") ? [notice]
        : /^(私訊內容|我申請更換|\[ 複製私訊內容|\[ 取得新代碼)/.test(line) && !(status === "expired" && line === "[ 取得新代碼 ]") ? [] : [line],
    );
    const account = { ...ALICE, threadsChange: { threads: "bob", confirmation: { status } } };
    assert.equal(textOf(await changeThreadsPage(SETTING, account)), bar() + shown(expected));
  }
  const retry = block(COPY, section).map((line) => line === "[ 取得代碼 ]" ? block(COPY, section, 3)[0]! : line);
  retry.splice(3, 0, PROBLEMS.change_unavailable);
  assert.equal(textOf(await changeThreadsPage(SETTING, { ...ALICE, pendingThreads: { threads: "bob", confirmed: true } })), bar() + shown(retry));
  const legacy = block(COPY, section).slice();
  legacy.splice(3, 0, block(COPY, section, 4)[0]!);
  assert.equal(textOf(await changeThreadsPage(SETTING, { ...ALICE, pendingThreads: { threads: "bob", confirmed: false } })), bar() + shown(legacy));
  const legacyWaiting = waiting.map((line) => line.startsWith("確認前") ? block(COPY, section, 5)[0]! : line);
  const pending = { threads: "bob", confirmed: false } as const;
  assert.equal(textOf(await changeThreadsPage(SETTING, { ...ALICE, pendingThreads: pending, threadsChange: requested })), bar() + shown(legacyWaiting));
  assert.equal(textOf(await threadsChangeMailProblemPage(SETTING)), bar() + shown(block(COPY, section, 6)));
});

/** A work every block of which is at `contrast` on both cards, but the ones `faint` says. */
const work = (more: Partial<Work> = {}, faint: Partial<Record<string, number>> = {}): Work => ({
  id: "0123456789abcdef0123456789abcdef",
  name: "海棠花玻璃・夜晚",
  ink: "light",
  shade: "standard",
  subjects: ["plants"],
  contrasts: CHECK_ACCOUNTS.flatMap((account) => WORD_BLOCKS.map((block) => ({ block, account, contrast: faint[block] ?? 9 }))),
  revision: 1,
  pictureVersion: 1,
  state: "draft",
  submitted: null,
  reason: null,
  reasonRules: [],
  listed: null,
  ...more,
});
/** What a work of the copy file's example is once it is listed: on the 5th in Taiwan, which was the 4th in UTC. */
const LISTED_WORK = { state: "listed", subjects: ["taiwan", "plants"], submitted: 0, listed: { at: Date.UTC(2026, 11, 4, 17), code: "d-7k2q9fm4", picture: "faces/3f9a6c0e5b7d18249a0c4e6f7b8d1a2c5e3f4a6b7c8d9e0f1a2b3c4d5e6f7a8b.png" } } as const;
/** The copy file's lines of the check that did not pass. */
const FAINT = "右上角的日期後面的圖太亮，白色的字讀不清楚（對比 2.41，要 3 以上）。";

const phoneNote = (): string => shown(block(COPY, "手機版作品清單"));


test("browser conversion copy follows the designers' copy file", async () => {
  const copy = block(COPY, "瀏覽器轉檔");
  const examples = {
    ...SOURCE_IMAGE_COPY,
    converted: SOURCE_IMAGE_COPY.converted.replace("{before}", "4044×2552").replace("{after}", "2022×1276"),
    dimensions: SOURCE_IMAGE_COPY.dimensions.replace("{size}", "1010×638"),
    side: SOURCE_IMAGE_COPY.side.replace("{size}", "9000×5680"),
    pixels: SOURCE_IMAGE_COPY.pixels.replace("{size}", "4097×4096").replace("{pixels}", "16,781,312"),
  };
  for (const example of Object.values(examples)) {
    assert.ok(copy.some((line) => shown([line]) === example), example);
  }
});

test("the wall, filters, empty states and delete confirmation follow the copy file", async () => {
  const section = "設計師的作品";
  const unnamed = work({ name: "", id: "f".repeat(32) }, { signed: 2.415 });
  const listed = work({ ...LISTED_WORK, id: "e".repeat(32) });
  const drafts = [work(), unnamed];
  const home = await deskPage(SETTING, { ...ALICE, designer: "ds-7k2q9fm4" }, [...drafts, listed], null, new Map<string, WallStatus>([[listed.id, "listed"]]));
  const text = textOf(home);
  assert.ok(text.startsWith(deskWords(true) + "設計師後台" + phoneNote()));
  for (const name of block(COPY, "作品管理側欄", 1)) assert.ok(home.includes(`aria-label="${name}"`));
  for (const line of [...block(COPY, section), ...block(COPY, section, 2)]) assert.ok(text.includes(shown([line])), line);
  const [empty, noMatch] = block(COPY, section, 3);
  assert.ok(textOf(await deskPage(SETTING, ALICE, [])).includes(empty!));
  assert.ok(textOf(await deskPage(SETTING, ALICE, drafts, null, undefined, "returned")).includes(noMatch!));
  const [label, ...filters] = block(COPY, section, 4);
  const states = ["draft", "in_review", "returned", "approved", "listed", "listed", "listed"] as const;
  const works = states.map((state, i) => work({ ...(state === "listed" ? LISTED_WORK : {}), state, id: String(i).repeat(32) }));
  const all = await deskPage(SETTING, ALICE, works, null, new Map<string, WallStatus>([
    [works[3]!.id, "approved"], [works[4]!.id, "listed"], [works[5]!.id, "unlisted"], [works[6]!.id, "unknown"],
  ]));
  const nav = all.split(`aria-label="${label}"`)[1]!.split("</nav>")[0]!;
  assert.deepEqual([...nav.matchAll(/>([^<]+) <span /g)].map(m => m[1]), filters);
  assert.ok(!nav.includes("state=unknown") && all.includes(block("studio-publish.md", "發布結果")[1]!));
  const [menu, ...actions] = block(COPY, section, 5);
  assert.ok(home.includes(`aria-label="${menu}"`) && text.includes(shown(actions)));
  const full = await deskPage(SETTING, ALICE, Array.from({ length: 10 }, () => work()));
  assert.ok(textOf(full).includes(WORK_PROBLEMS.works) && textOf(full).includes("還沒上架的作品：10 件，最多 10 件。"));
  assert.ok(!full.includes('type="file"'));
  assert.ok((await deskPage(SETTING, ALICE, Array.from({ length: 10 }, () => listed))).includes('type="file"'));
});

test("every page starts with the main site's mark, linked to the studio's first page and named by the bar's words", async () => {
  const [brand] = block(COPY, "每一頁");
  const mark = (page: string): string | undefined => /<a class="home(?:-mark)?" href="\/"(?: aria-label="([^"]+)")?[^>]*><svg class="logo"/.exec(page)?.[1];
  const barred = [await loginPage(SETTING), await deskPage(SETTING, ALICE, [work()]), contactNoticePage(SETTING)];
  for (const page of barred) assert.ok(page.includes(`<a class="home" href="/"><svg class="logo"`) && page.includes(`</svg>${brand}</a>`));
  for (const page of [await workPage(SETTING, work()), await workPage(SETTING, work({ state: "in_review" })), await workPage(SETTING, work(LISTED_WORK))]) {
    assert.ok(page.includes(`</svg>${brand}</a>`));
  }
  assert.equal(mark((await submitPage(SETTING, work())).split('class="work-toolbar"')[1]!), brand);
});

test("the canvas opens work details even before the name and topics are chosen", async () => {
  const draft = work({ name: "", subjects: [] });
  const canvas = await workPage(SETTING, draft, null, { topics: originalTopics });
  assert.ok(!/work-list|work-menu|work-manual-rules|name="subject"|id="name"|new-picture-form/.test(canvas));
  const next = block(COPY, "一件作品").at(-2)!;
  assert.equal(/<button [^>]*type="submit"[^>]*>([^<]+)<\/button>/.exec(canvas.split('id="work-submit"')[1]!)?.[1], shown([next]));
  const details = await submitPage(SETTING, draft);
  assert.ok(details.includes('id="name"') && details.includes('id="work-subjects"'));
  assert.ok(details.includes('class="proof-card"') && details.includes('disabled="">送審'));
  assert.doesNotMatch(details, />預覽</);
  // Works are in no series (#1697): neither the editor nor the upload form asks for one.
  for (const page of [canvas, details, await deskPage(SETTING, ALICE, [])]) assert.doesNotMatch(page, /name="series(?:_name)?"/);
});

test("the submission action gives the actual topic problem", async () => {
  const draft = work();
  const [unavailable, empty, stale] = block("studio-topics.md", "分類提示");
  for (const [topics, reason] of [[null, unavailable], [[], empty], [originalTopics.filter(t => t.code !== "plants"), stale]] as const) {
    const details = await submitPage(SETTING, draft, null, { topics });
    const action = details.split('id="work-submit-note"')[1]!;
    assert.ok(action.includes(reason!) && action.includes('disabled="">送審'));
    assert.ok(!action.includes("勾選至少一個分類"));
  }
});

test("every work state uses the desk reader and switches works without an upload form", async () => {
  const [, guidelines] = block(COPY, "作品管理側欄");
  const listed = work(LISTED_WORK);
  const inReview = work({ state: "in_review" });
  const works = Array.from({ length: WORKS_MOST }, (_, i) => work({ id: i.toString(16).padStart(32, "0") }));
  works[0] = inReview;
  const pages = [
    ["draft", await workPage(SETTING, work())],
    ["returned", await workPage(SETTING, work({ state: "returned" }))],
    ["in review at the work limit", await workPage(SETTING, inReview, null, { works })],
    ["approved", await workPage(SETTING, work({ state: "approved" }))],
    ["listed", await workPage(SETTING, listed)],
    ["unlisted", await workPage(SETTING, listed, null, { statuses: new Map([[listed.id, "unlisted"]]) })],
  ] as const;
  for (const [state, page] of pages) {
    assert.equal(page.match(/href="\/guidelines"/g)?.length, 1, state);
    assert.ok(page.includes(`</svg>${shown([guidelines!])}</a>`), state);
    assert.match(page, /<template id="desk-guidelines">/, state);
    assert.doesNotMatch(page, /new-picture-form|work-guidelines-drawer/, state);
    assert.match(page, /href="\/works\/[^"]+" aria-current="page"/, state);
    assert.ok(page.includes('<script src="/editor.js" defer>'), state);
  }
});

test("the page of a work is the copy file's, and what is wrong with it is the copy file's line for each block", async () => {
  const editor = await workPage(SETTING, work(), null, { topics: originalTopics });
  const [pending, saved, failed, retry] = block(COPY, "自動儲存的狀態");
  const toolbar = /<header class="work-toolbar">([\s\S]*?)<\/header>/.exec(editor)![1]!;
  assert.ok(toolbar.includes(`data-failed="${failed}" data-pending="${pending}" data-saved="${saved}">${saved}</p>`));
  assert.match(toolbar, new RegExp(`id="work-save-retry" hidden="">${shown([retry!])}</button>`));
  const [resume] = block(COPY, "從作品查閱規範");
  assert.ok(editor.includes(`>${shown([resume!])}</a>`));
  const words = block(COPY, "一件作品");
  const text = textOf(editor);
  for (const line of words) assert.ok(text.includes(shown([line])), line);
  const [custom, name, count, ...reasons] = block(COPY, "自訂預覽帳號");
  for (const line of [custom!, name!, count!.replace("N", "0")]) assert.ok(text.includes(shown([line])), line);
  for (const reason of reasons) assert.ok(editor.includes(`="${reason}"`), reason);
  const [hint, uploading, replaced, restored, single, failure, ...comparison] = block(COPY, "作品預覽裡的換圖");
  for (const line of [hint!, ...comparison]) assert.ok(text.includes(shown([line])), line);
  for (const line of [uploading, replaced, restored, single, failure]) assert.ok(editor.includes(`="${line}"`), line);
  const [controls, listedControls, link, small] = codeBlocks(copySection(COPY, "情境預覽"));
  assert.ok(controls && listedControls && link && small);
  const listed = await workPage(SETTING, work(LISTED_WORK));
  for (const line of [...listedControls, ...link, ...block(COPY, "情境預覽", 4)]) {
    assert.ok(textOf(listed).includes(shown([line])), line);
  }
  assert.equal((editor.match(/name="preview-context"/g) ?? []).length, 3);
  assert.ok(listed.includes('id="preview-zoom" type="checkbox"'));
  for (const line of block(COPY, "mini 卡面取景")) assert.ok(text.includes(shown([line])), line);
  const [picker, ...artwork] = small;
  const crop = artwork.pop();
  for (const line of [...controls, picker!, crop!]) assert.ok(text.includes(shown([line])), line);
  assert.deepEqual([...editor.matchAll(/src="\/guidelines\/lily\.png\?artwork=[^"]+" alt="([^"]+)"/g)].map((match) => match[1]), artwork);
  const reviewChecks = codeBlocks(copySection(COPY, "審核頁")).flat();
  const passingSummary = reviewChecks.find((line) => line.startsWith("卡上的字和 logo 都清楚"))!;
  assert.ok(text.includes(passingSummary));
  assert.ok(!editor.includes('id="work-submit-note"'));
  assert.ok(textOf(await workPage(SETTING, work({ name: "" }))).includes("還沒有名稱的作品"));

  const [, total, pass, fail, canvas, contrast, manual, , , shade, png] = block(COPY, "工作台的規範檢查");
  const inspector = await workPage(SETTING, work({ state: "in_review" }, { signed: 2.16 }));
  const disclosure = /<details class="submission-checks">([\s\S]*?)<\/details>/.exec(inspector)?.[1];
  assert.ok(disclosure, "automatic checks are collapsed by default");
  assert.ok(textOf(disclosure).includes(shown([total!.replace("N", "3").replace("M", "4")])));
  assert.doesNotMatch(disclosure, /href="\/guidelines#/);
  assert.ok(!textOf(inspector).includes(manual!));
  const [faintSummary] = block(COPY, "對比的摘要");
  assert.ok(inspector.includes(`role="alert">${faintSummary!.replace("N", "1")}</p>\n<details class="submission-checks">`));
  for (const result of [`${pass}· ${canvas}`, `${fail}· ${contrast}`, `${pass}· ${contrast!.replace("2.16", "9.00")}`, shade!, `${pass}· ${png}`]) {
    assert.ok(textOf(disclosure).includes(shown([result])), result);
  }
  const unmeasured = await workPage(SETTING, work({ state: "in_review", contrasts: [] }));
  assert.ok(unmeasured.includes(`role="alert">${shown(block(COPY, "工作台的規範檢查", 1))}</p>`));
  assert.doesNotMatch(unmeasured, /class="submission-checks"/);
  const [intro, line] = block(COPY, "一件作品", 1);
  assert.equal(line, FAINT);
  const faint = textOf(await workPage(SETTING, work({ shade: "none" }, { signed: 2.4199 })));
  assert.ok(faint.includes(intro! + line!));
  assert.ok(!faint.includes("你可以換字的顏色"));
  // The other blocks' names, in the order they are listed; and of ink words the other way round.
  const others = block(COPY, "一件作品", 2).map((name) => shown([name]));
  const all = textOf(await workPage(SETTING, work({ ink: "dark" }, Object.fromEntries(WORD_BLOCKS.map((b) => [b, 1.5])))));
  assert.deepEqual([...all.matchAll(/。?([^。：]+)後面的圖太暗，墨色的(?:字讀|島看)不清楚（對比 1\.50，要 3 以上）/g)].map((m) => m[1]), others);
  assert.ok(all.includes("左上角 logo 裡的台灣島後面的圖太暗，墨色的島看不清楚"));
});

test("what the list and the page of a work say of its state is the copy file's", async () => {
  const states = block(COPY, "設計師的作品", 1);
  const submitted = { subjects: ["taiwan", "plants"], submitted: 0 } as const;
  const inReview = work({ ...submitted, state: "in_review" });
  const returned = work({ ...submitted, state: "returned", reason: "右上角的「第 N 張」後面的花太密。" });
  const approved = work({ ...submitted, state: "approved" });
  const listings = await Promise.all([
    deskPage(SETTING, ALICE, [inReview]),
    deskPage(SETTING, ALICE, [returned]),
    deskPage(SETTING, ALICE, [approved], null, new Map([[approved.id, "approved"]])),
  ]);
  assert.deepEqual(listings.map((home) => /<ul class="works">[\s\S]*?<p class="note work-state">([^<]*)<\/p>/.exec(home)![1]), states);
  const [numbered, unnumbered, notOpen, retired] = block(COPY, "退回時引用的規範");
  const titles = block(COPY, "退回時引用的規範", 1);
  assert.equal(titles.length, UNNUMBERED.length);
  const citedIds = ["canvas", "text-contrast", "mark-visibility", "public-names", "impersonation", "implied-assurance", "targeted-attacks", "account-stance", "brand-marks"];
  const cited = work({ ...returned, reasonRules: ["china-symbols", ...citedIds] });
  const citedPage = await workPage(SETTING, cited);
  for (const id of citedIds) {
    const rule = RULES.find((rule) => rule.id === id);
    const label = new RegExp(`href="/guidelines#${id}">([^<]+)</a>`).exec(citedPage)?.[1];
    if (rule) {
      const sentence = id === "account-stance" || id === "brand-marks" ? notOpen! : numbered!;
      assert.equal(label, sentence.replace("N", rule.number).replace("規範名稱", rule.title), id);
    } else assert.equal(label, unnumbered!.replace("規範名稱", titles[UNNUMBERED.indexOf(id)]!), id);
  }
  // A work returned under a rule the guidelines no longer have still says why, on its page and on the wall.
  assert.ok(citedPage.includes(`<p class="reason">${retired}</p>`));
  const onlyRetired = work({ ...returned, reason: null, reasonRules: ["china-symbols"] });
  assert.ok((await deskPage(SETTING, ALICE, [onlyRetired])).includes(`<p class="reason">${retired}</p>`));
  assert.ok(citedPage.includes(`<p class="reason">${returned.reason}</p>`));
  const [, , , , , , , reasonHeading, appearanceLink] = block(COPY, "工作台的規範檢查");
  assert.ok(citedPage.includes(`<h2>${reasonHeading}</h2>`));
  assert.ok(citedPage.includes(`<a href="#work-appearance">${appearanceLink}</a>`));
  assert.doesNotMatch(citedPage, /china-symbols/);

  assert.ok(!(await workPage(SETTING, returned)).includes('class="work-list"'));
  assert.match(citedPage, /class="work-return"[\s\S]+class="reason"[\s\S]+class="work-guidelines"/);
  assert.ok((await workPage(SETTING, inReview)).includes(`>${shown(block(COPY, "手機版作品清單", 1))}</button>`));
  for (const page of [await workPage(SETTING, work()), await deskPage(SETTING, ALICE, [work()]), await submitPage(SETTING, work())]) {
    assert.ok(page.includes(`<p class="phone-only">${phoneNote()}</p>`));
  }

  const said = (n: number): string => shown(block(COPY, "一件作品", n));
  const inReviewPage = await workPage(SETTING, inReview, null, { topics: originalTopics, previewAccount: "alice" });
  for (const note of block(COPY, "手機版作品清單", 2)) {
    assert.ok(!listings[0]!.includes(note));
    assert.ok(!inReviewPage.includes(note));
  }
  const [designerLabel, dateLabel] = block(COPY, "唯讀投稿資料");
  assert.ok(inReviewPage.includes(`<dt>${designerLabel}</dt>`));
  assert.ok(inReviewPage.includes(`${dateLabel} <time datetime="1970-01-01T00:00:00.000Z">1970-01-01</time>`));
  assert.ok(inReviewPage.includes(shown(block(COPY, "唯讀作品"))));
  const approvedPage = await workPage(SETTING, approved, null, { topics: originalTopics });
  assert.ok(textOf(inReviewPage).includes(said(4)) && textOf(inReviewPage).includes(said(7)));
  assert.ok(textOf(approvedPage).includes(said(5)) && textOf(approvedPage).includes(said(7)));
  assert.doesNotMatch(approvedPage, /class="work-menu"/);
  const listed = work(LISTED_WORK);
  const uses = block(COPY, "誰選用了這張卡面");
  const statuses = new Map<string, WallStatus>([[listed.id, "listed"]]);
  const publicPage = await workPage(SETTING, listed, null, { statuses, proofs: [{ shortId: "7K2Q9FM4XD", username: "alice" }] });
  assert.ok(textOf(publicPage).includes(said(8) + shown(uses)));
  assert.ok(textOf(publicPage).includes(shown(block(COPY, "已上架作品詳情", 1))));
  assert.ok(textOf(await workPage(SETTING, listed, null, { statuses, proofs: [] })).includes(said(8) + shown([uses[0]!, uses[1]!.replace(/^1 /, "0 ")])));
  assert.ok(textOf(await workPage(SETTING, listed, null, { statuses, proofs: null })).includes(said(8) + shown([uses[0]!, ...block(COPY, "誰選用了這張卡面", 1)])));
  const returnBox = /<section class="work-return">([\s\S]*?)<\/section>/.exec(citedPage)![1]!;
  assert.ok(textOf(returnBox).endsWith(said(6)));
  const preview = /<div class="work-preview desktop-only">([\s\S]*?)<div class="previews/.exec(citedPage)![1]!;
  assert.ok(!textOf(preview).includes(said(6)));
  assert.ok(!approvedPage.includes("<dt>系列</dt>"), "a submitted work's details have no series");
  // What a draft lacks before it is submitted.
  assert.ok(textOf(await submitPage(SETTING, work({ name: "", subjects: [] }, { signed: 2 }), null, { topics: originalTopics })).includes(said(3)));
});

test("the page that submits a work is the copy file's, with the terms of design/face-terms.md word for word", async () => {
  const copy = block(COPY, "送審");
  const page = await submitPage(SETTING, work(), null, { owner: "alice", topics: originalTopics });
  const confirmation = page.split('<form id="work-confirm"')[1]!;
  for (const line of block(COPY, "送審", 1)) assert.ok(textOf(page).includes(shown([line])), line);
  assert.deepEqual([...confirmation.matchAll(/<input type="checkbox"[^>]*>/g)].map(([input]) => input), [
    '<input type="checkbox" required="" class="size-4 accent-foreground" name="rights" value="yes"/>',
    '<input type="checkbox" required="" class="size-4 accent-foreground" name="agree" value="yes"/>',
  ]);
  assert.ok(page.includes(`<h1>${copy[0]}</h1>`));
  const saved = savedSettings(work(), originalTopics);
  assert.equal(saved.submissionTitle, copy[0]);
  for (const result of [saved, savedPicture(work(), originalTopics)]) assert.ok(!("submit" in result));
  assert.ok(textOf(page).includes(copy[0]! + "已儲存"));
  assert.ok(textOf(page).includes(shown(copy.slice(1, -2))));
  assert.ok(textOf(confirmation).includes(shown(copy.slice(-2))));
  const terms = /^## 條款\n\n([\s\S]+?)\n\n## /m.exec(readFileSync(new URL("../../design/face-terms.md", import.meta.url), "utf8"))![1]!.split("\n\n");
  const [, document] = /<section class="terms"[^>]*>([\s\S]*?)<\/section>/.exec(page)!;
  assert.deepEqual([...document!.matchAll(/<(p|li)>([^<]+)<\/\1>/g)].map(([, , clause]) => clause), terms);
  assert.ok(page.indexOf(document!) < page.indexOf('<form id="work-confirm"'));
  assert.doesNotMatch(textOf(page), /權利摘要/);
  assert.deepEqual(TERMS, terms);
  assert.equal(TERMS_SHA256, createHash("sha256").update(terms.join("")).digest("hex"));
  for (const problem of ["rights", "agree", "terms"] as const) {
    assert.ok(textOf(await submitPage(SETTING, work(), problem)).includes(phoneNote() + WORK_PROBLEMS[problem]));
  }
});

test("what is wrong with an upload is the copy file's list, each line once", async () => {
  assert.deepEqual(Object.values(WORK_PROBLEMS), [...block(COPY, "作品的錯誤訊息").map((line) => line.replace("[隱私權說明](網址)", "隱私權說明")), ...block("studio-topics.md", "分類提示"), block("studio-contrast.md", "固定帳號的對比").at(-1)]);
  assert.ok(textOf(await deskPage(SETTING, ALICE, [], "studio_full")).includes(WORK_PROBLEMS.studio_full));
  assert.ok(textOf(await workPage(SETTING, work(), "size")).includes(WORK_PROBLEMS.size));
});

test("work forms and previews load the local editor script; work pages have no inline style and load only studio pictures", async () => {
  for (const page of [await deskPage(SETTING, ALICE, [work({ name: '<script>"' })]), await workPage(SETTING, work(LISTED_WORK)), await workPage(SETTING, work({ name: '<script>"', state: "returned", reason: "<script>" })), await submitPage(SETTING, work({ name: "<script>" }))]) {
    const scripts = [...page.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
    assert.deepEqual(scripts, [
      ...(page.includes('id="desk-nav"') ? ['<script src="/desk.js" defer>'] : []),
      ...(/id="(?:work-editor|new-picture-form|work-switcher)"/.test(page) ? ['<script src="/editor.js" defer>'] : []),
    ]);
    assert.ok(!/<style|\sstyle=|\son[a-z]+=|<iframe|<object|<embed/i.test(page));
    const shownPage = page.replace(/<template id="desk-guidelines">[\s\S]*?<\/template>/g, "");
    assert.ok([...shownPage.matchAll(/src="([^"]*)"/g)].every(([, src]) =>
      src === "/editor.js" || src === "/desk.js" || src!.startsWith("/works/") || /^\/guidelines\/lily\.png\?artwork=(p-turtle-2|p-temple|p-hsr|lily)$/.test(src!)));
    const others = [...shownPage.matchAll(/\b(?:href|action)="([^"]*)"/g)].map((m) => m[1]!).filter((u) => !u.startsWith("/") && !u.startsWith("#"));
    assert.deepEqual(others, [
      ...(page.includes('id="upload-full-problem"') ? ["https://iamreal.tw/privacy"] : []),
    ]);
  }
});

test("the page that takes a code after the sign-up form says the same, and carries the form for its button", async () => {
  const page = await codePage(SETTING, "alice@example.com", { threads: "alice" });
  assert.equal(textOf(page), bar() + shown(block(COPY, "輸入驗證碼")));
  /** The form of the button that asks for another code, sent to `action`. */
  const again = (action: string) => new RegExp(`<form(?=[^>]*\\bmethod="post")(?=[^>]*\\baction="${action}")(?=[^>]*\\bclass="again")[^>]*>`);
  assert.match(page, again("/signup"));
  assert.match(await codePage(SETTING, "alice@example.com"), again("/login"));
});

test("no page has a script, an inline style or a handler, and each loads the studio's own style sheet and nothing else", async () => {
  for (const page of [await signupPage(SETTING), await loginPage(SETTING), await codePage(SETTING, "alice@example.com", { threads: "alice" }, "code"), await completeThreadsPage(SETTING), await changeThreadsPage(SETTING, ALICE), tooManyRequestsPage(SETTING)]) {
    assert.ok(!/<script|<style|\sstyle=|\son[a-z]+=|<img|<iframe|<object|<embed/i.test(page));
    assert.deepEqual([...page.matchAll(/<link[^>]*>/g)].map((m) => m[0]), ['<link rel="stylesheet" href="/studio.css">']);
    assert.deepEqual([...page.matchAll(/(?:src|href|action)="([^"]*)"/g)].map((m) => m[1]).filter((u) => !u!.startsWith("/")), page.includes("/privacy#designers") ? ["https://iamreal.tw/privacy#designers"] : []);
  }
});

test("the page of too many requests is the copy file's, which is the site's", async () => {
  assert.equal(textOf(tooManyRequestsPage(SETTING)), bar() + shown(block(COPY, "請求太多")));
  assert.deepEqual(block(COPY, "請求太多"), block("too-many-requests.md", "頁面"));
});

test("each page's title is its heading and the studio's name", async () => {
  assert.match(await signupPage(SETTING), /<title>註冊設計師帳號｜島民證明設計師後台<\/title>/);
  assert.match(await loginPage(SETTING), /<title>登入設計師後台｜島民證明設計師後台<\/title>/);
});

test("what a form says is wrong is the copy file's list, each line once", async () => {
  assert.deepEqual(Object.values(PROBLEMS), block(COPY, "錯誤訊息"));
  assert.ok(textOf(await loginPage(SETTING, "", "not_sent")).includes(PROBLEMS.not_sent));
  assert.ok(textOf(await codePage(SETTING, "alice@example.com", null, "code")).includes(PROBLEMS.code));
});

test("the mails are the copy file's, subject and text", async () => {
  const blocks = codeBlocks(copySection(COPY, "信"));
  assert.equal(blocks.length, 12);
  const mails = [mailOf(SETTING, { kind: "code", code: "123456" }), mailOf(SETTING, { kind: "not_registered" }), mailOf(SETTING, { kind: "disabled" }), mailOf(SETTING, { kind: "returned" }), mailOf(SETTING, { kind: "new_works", count: 3 }), mailOf(SETTING, { kind: "listed", code: LISTED_WORK.listed.code, picture: LISTED_WORK.listed.picture })];
  for (const [i, mail] of mails.entries()) {
    assert.deepEqual([mail.subject], blocks[2 * i]);
    assert.equal(mail.text, `${blocks[2 * i + 1]!.join("\n")}\n`);
  }
});

test("the account pages use the copy file's words", async () => {
  const listed = ["白天", "夜晚"];
  const variants = [await accountSettingsPage(SETTING, ALICE), await emailChangePage(SETTING), await emailChangeCodePage(SETTING, ALICE.email), await deleteAccountPage(SETTING, ALICE, { listed })];
  for (const [i, variant] of variants.entries()) assert.equal(textOf(variant), (i === 0 ? deskWords(false) : bar()) + shown(block(COPY, "帳號設定", i)));
  assert.deepEqual(Object.values(ACCOUNT_PROBLEMS), block(COPY, "帳號設定", 4));
  const deleteCopy = block(COPY, "帳號設定", 3);
  const none = deleteCopy.filter((line) => line !== "會停止提供的作品：" && !listed.includes(line));
  assert.equal(textOf(await deleteAccountPage(SETTING, ALICE)), bar() + shown(none), "with no listed work, no list");
  const waiting = await deleteAccountPage(SETTING, { ...ALICE, registration: { status: "waiting", code: "7K2Q9F" } });
  const [back] = block(COPY, "帳號設定", 5);
  none[none.length - 1] = back!;
  assert.equal(textOf(waiting), bar() + shown(none));
});

test("public status and past listing dates use the copy file's words", async () => {
  const [unlisted, past, unavailable, date] = block(COPY, "作品的公開狀態");
  const listed = work(LISTED_WORK);
  for (const [active, title, state] of [["unlisted", unlisted, block(COPY, "單件作品的上架結果")[2]], ["unknown", past, unavailable]] as const) {
    const statuses = new Map<string, WallStatus>([[listed.id, active]]);
    assert.ok(textOf(await deskPage(SETTING, ALICE, [listed], null, statuses)).includes(shown([state!])));
    assert.ok(textOf(await workPage(SETTING, listed, null, { works: [listed], statuses })).includes(shown([title!])));
    const detail = textOf(await workPage(SETTING, listed, null, { statuses }));
    assert.ok(detail.includes(shown([state!])) && detail.includes(date!.replace("2026-11-20", "2026-12-05")));
  }
});

test("first listing, current availability and disclosure of reasons use the copy file", async () => {
  const section = "單件作品的上架結果";
  const [time, listed, unlisted, ...reasons] = block(COPY, section);
  const at = "2026-12-05T00:00:00Z";
  const receipt = { result: "written", first: { ...LISTED_WORK.listed, at }, version: 1 } as const;
  const down = { state: "unlisted", at } as const;
  assert.equal(textOf(listingResult({ ...receipt, current: { state: "listed", at } }).text), time! + listed);
  for (const [i, reason] of (["requested", "curation", "technical", "review", "unknown"] as const).entries()) {
    const by = reason === "unknown" ? "unknown" : "maintainer";
    assert.equal(textOf(listingResult({ ...receipt, current: { ...down, by, reason } }).text), time! + (by === "unknown" ? unlisted : "") + reasons[i]);
  }
  const messages = (["not_written", "partial", "processing", "unknown", "unavailable"] as const).map((result) => textOf(listingResult({ result }).text));
  assert.deepEqual(messages, block(COPY, section, 1));
  const body = await workPage(SETTING, work({ state: "approved" }), null, { listing: { result: "unknown" } });
  assert.ok(body.includes(block("studio-publish.md", "發布結果")[1]!));
  assert.doesNotMatch(body, /查詢上架結果/);
});

test("the account mails use the copy file's subject and text", async () => {
  const blocks = codeBlocks(copySection(COPY, "帳號的信"));
  const mails = [
    mailOf(SETTING, { kind: "email_change_code", code: "123456" }),
    mailOf(SETTING, { kind: "email_changed" }),
    mailOf(SETTING, { kind: "threads_confirmed" }),
  ];
  for (const [i, mail] of mails.entries()) {
    assert.deepEqual([mail.subject], blocks[2 * i]);
    assert.equal(mail.text, `${blocks[2 * i + 1]!.join("\n")}\n`);
  }
});

test("the privacy statement the sign-up page links to is the site's of this studio", async () => {
  assert.ok((await signupPage(SETTING)).includes('<a href="https://iamreal.tw/privacy#designers">'));
  assert.ok((await signupPage({ ...SETTING, site: "test.iamreal.tw" })).includes('<a href="https://test.iamreal.tw/privacy#designers">'));
});

/** The review pages' copy: block 0 is the local navigation, then each page's. */
const REVIEW = "審核頁";
/** The sidebar and local navigation that every review page starts with. */
const reviewBar = (): string => {
  const [title, back] = block("admin.md", "設計師後台導覽");
  const lists = block(COPY, REVIEW);
  const [, , feedback, , faces, arrange, proofs] = block("admin.md", "側欄和總覽的審核件數");
  const [production, , menu, daily, accounts, gallery, designers, system, redact] = block("admin.md", "分組導覽");
  return [title, production, SETTING.host, menu, back, daily, feedback, accounts, gallery, faces, arrange,
    block("admin.md", "作品巡查")[0], designers, ...lists.slice(0, 3), system, proofs, redact,
    ...lists].join("");
};
/** 2026-12-01 03:04 UTC, which is 11:04 in Taiwan: when the copy file's example signed up. */
const SIGNED_UP = Date.UTC(2026, 11, 1, 3, 4);
const LISTED = { email: "alice@example.com", threads: "alice", designer: "ds-7k2q9fm4" };

const DECISIONS = "設計師帳號處理";

/** What the dialog says under the row it repeats (review-ui/decisions.tsx), as its reader sees it. */
const dialogText = async (disable: boolean): Promise<string> =>
  textOf(`<body>${(await fromReact(createElement(DecisionNote, { disable }))).text}`) + (disable ? DIALOG_WORDS.confirm : "") + DIALOG_WORDS.cancel;

test("review list, confirmation and result text match the copy file", async () => {
  assert.equal(await dialogText(true), shown(block(COPY, DECISIONS, 2)));
  assert.equal(textOf(await designersPage(SETTING, { accounts: [LISTED], disabled: 0 })), reviewBar() + shown(block(COPY, REVIEW, 1)));
  const none = block(COPY, REVIEW, 1).slice(0, 3).map(l => l.replace("設計師帳號：1 個。", block(COPY, REVIEW, 2)[0]!));
  assert.equal(textOf(await designersPage(SETTING, { accounts: [], disabled: 0 })), reviewBar() + shown(none));
  const outcomes = block(COPY, DECISIONS, 3);
  assert.deepEqual(Object.values(DECISION_COPY), outcomes);
  const [, , , , , retry, unread] = outcomes;
  for (const list of ["/admin/designers", "/admin/registrations"] as const) {
    const error = await unreadListPage(SETTING, list);
    assert.ok(textOf(error).endsWith(unread! + retry!));
    assert.ok(error.includes(`<a href="${list}">${retry}</a>`));
    assert.doesNotMatch(error, /<script|<form/);
  }
});

test("the registration, name change and empty queues use the copy file", async () => {
  const expected = block(COPY, "Threads 帳號確認清單");
  assert.equal(await dialogText(false), shown(block(COPY, DECISIONS, 1)));
  const request = { designer: LISTED.designer, threads: "alice", previous: null, code: "7K2Q9F", requested: SIGNED_UP };
  assert.equal(textOf(await registrationsPage(SETTING, [request])), reviewBar() + shown(expected));
  const [change, previous] = block(COPY, DECISIONS);
  const changed = expected.map(line => line === "首次確認（含註冊）" ? change! : line === "@alice" ? "@alice_new" + previous : line);
  assert.equal(textOf(await registrationsPage(SETTING, [{ ...request, threads: "alice_new", previous: "alice" }])), reviewBar() + shown(changed));
  assert.equal(textOf(await registrationsPage(SETTING, [])), reviewBar() + expected[0]! + shown(block(COPY, "Threads 帳號確認清單", 1)));
});

/** The work of the copy file's example, in review since the sign-up's time. */
const IN_REVIEW = { work: work({ state: "in_review", submitted: SIGNED_UP }), email: "alice@example.com", credit: "@alice", link: null };

test("the review pages of works are the copy file's, with one and with none, and what was not filled in is its list", async () => {
  assert.equal(textOf(await reviewWorksPage(SETTING, [IN_REVIEW])), reviewBar() + shown(block(COPY, REVIEW, 3)));
  assert.equal(textOf(await reviewWorksPage(SETTING, [])), reviewBar() + block(COPY, REVIEW, 3)[0]! + block(COPY, REVIEW, 4)[0]!);
  assert.equal(textOf(await reviewWorksPage(SETTING, [], [IN_REVIEW])), reviewBar() + block(COPY, REVIEW, 3)[0]! + block(COPY, REVIEW, 4)[0]! + shown(block(COPY, REVIEW, 5)));
  const [listed, returned] = block(COPY, "審核結果");
  for (const [state, code, line] of [["listed", "d-7k2q9fm4", listed!], ["returned", null, returned!]] as const) {
    const outcome = await reviewWorksPage(SETTING, [], [], { name: IN_REVIEW.work.name, state, code });
    assert.ok(textOf(outcome).includes(shown([line])));
  }
  const titles = block(COPY, "退回時引用的規範", 1);
  const reviewRules = RETURN_RULES.map(({ id }) => {
    const rule = RULES.find((rule) => rule.id === id);
    if (rule === undefined) return titles[UNNUMBERED.indexOf(id)]!;
    return `第 ${rule.number} 條　${rule.title}${id === "account-stance" || id === "brand-marks" ? "（會告訴設計師「目前還沒開放」）" : ""}`;
  });
  const workCopy = block(COPY, REVIEW, 6).flatMap((line) => line === "規範名稱" ? reviewRules : [line]);
  assert.ok(reviewRules.length > 0);
  assert.equal(textOf(await reviewWorkPage(SETTING, IN_REVIEW, null, undefined, originalTopics)), reviewBar() + shown(workCopy));
  assert.deepEqual(Object.values(REVIEW_WORK_PROBLEMS), block(COPY, REVIEW, 7));
  assert.ok(textOf(await reviewWorkPage(SETTING, { ...IN_REVIEW, work: { ...IN_REVIEW.work, terms: "0".repeat(64) } }, null, undefined, originalTopics)).includes(block(COPY, REVIEW, 8)[0]!));
  assert.deepEqual((["code_taken", "unlisted", "picture_taken", "categories", "credit"] as const).map(refusedSays), block(COPY, REVIEW, 9));
  assert.ok(textOf(await reviewWorkPage(SETTING, IN_REVIEW, { refused: "code_taken" })).includes(`海棠花玻璃・夜晚${refusedSays("code_taken")}`));
  assert.ok(textOf(await reviewWorkPage(SETTING, IN_REVIEW, "reason")).includes(`海棠花玻璃・夜晚${REVIEW_WORK_PROBLEMS.reason}`));
  assert.ok(!(await reviewWorkPage(SETTING, IN_REVIEW, null, undefined, originalTopics)).includes("<dt>系列</dt>"), "the review page has no series");
});

test("what the review pages say was not changed is the copy file's list, each line once, on the page of its title", async () => {
  assert.deepEqual(Object.values(REVIEW_PROBLEMS), [...block(COPY, "Threads 帳號確認清單", 2), ...block(COPY, REVIEW, 12)]);
  for (const problem of Object.keys(REVIEW_PROBLEMS) as (keyof typeof REVIEW_PROBLEMS)[]) {
    const [title, back] = block(COPY, REVIEW, problem.endsWith("not_mailed") || problem === "not_kept" ? 11 : 10).filter((l) => l !== "");
    assert.equal(textOf(await reviewProblemPage(SETTING, problem, "/admin/works")), reviewBar() + (problem === "change_unavailable" ? block(COPY, "Threads 帳號確認清單", 3)[0]! : problem === "not_answered" ? block(COPY, "單件作品的上架結果", 2)[1] : title) + REVIEW_PROBLEMS[problem] + back);
  }
});

test("the return link uses the studio site and is absent for an unknown environment", async () => {
  const back = block("admin.md", "設計師後台導覽")[1]!;
  const production = await registrationsPage(SETTING, []);
  assert.match(production, new RegExp(`href="https://admin\\.iamreal\\.tw/admin/" rel="noreferrer"[^>]*>(?:<[^>]+>)*${back}</span></a>`));
  assert.ok(production.includes(`class="environment">${block("admin.md", "分組導覽")[0]}</span>`));
  const unknown = await registrationsPage({ host: "studio.example.com", site: "example.com" }, []);
  assert.ok(!unknown.includes(back) && !unknown.includes('href="https://'));
});

test("only interactive lists load the local script, no review page has an inline style or a handler, and each loads the local shared stylesheet and links only to the corresponding admin", async () => {
  const accounts = { accounts: [LISTED], disabled: 2 };
  const interactive = [await designersPage(SETTING, accounts), await registrationsPage(SETTING, [])];
  for (const page of [...interactive, await reviewProblemPage(SETTING, "not_listed", "/admin/designers"), await reviewWorksPage(SETTING, [IN_REVIEW]), await reviewWorkPage(SETTING, { ...IN_REVIEW, credit: "<script>", link: "https://example.com" })]) {
    const scripts = [...page.matchAll(/<script[\s\S]*?<\/script>/g)].map(m => m[0]);
    // What runs is the local script; the list's data is a block of JSON no browser runs, and it cannot end its element early.
    const data = scripts.filter((s) => s.startsWith('<script type="application/json" id="review-data">'));
    assert.deepEqual(scripts.filter((s) => !data.includes(s)), interactive.includes(page) ? ['<script defer src="/admin/review.js"></script>'] : []);
    assert.equal(data.length, interactive.includes(page) ? 1 : 0);
    for (const block of data) JSON.parse(block.slice(block.indexOf(">") + 1, -"</script>".length));
    assert.ok(data.every((block) => !block.slice(1, -"</script>".length).includes("<")));
    assert.ok(!/<style|\sstyle=|\son[a-z]+=|<iframe|<object|<embed/i.test(page));
    assert.deepEqual([...page.matchAll(/<link[^>]*>/g)].map((m) => m[0]), ['<link rel="stylesheet" href="/admin/admin.css">']);
    assert.deepEqual([...page.matchAll(/(?:src|action)="([^"]*)"/g)].map((m) => m[1]).filter((u) => !u!.startsWith("/")), []);
    assert.deepEqual(
      [...page.matchAll(/href="([^"]*)"/g)].map((m) => m[1]).filter((u) => !u!.startsWith("/")),
      ["/admin/", "/admin/feedback", "/admin/accounts", "/admin/faces", "/admin/face-settings", "/admin/patrol", "/admin/card-proofs", "/admin/redactions"].map((path) => `https://admin.iamreal.tw${path}`),
    );
  }
});

test("without JavaScript, the editor offers a form submission", async () => {
  const editor = await workPage(SETTING, work(), null, { topics: originalTopics });
  const save = block(COPY, "一件作品").find((line) => line === "[ 儲存作品 ]")!;
  assert.match(editor, new RegExp(`<noscript><button [^>]*type="submit" form="work-editor">${shown([save])}</button></noscript>`));
});

test("contrast details are expandable in the inspector, with a slot for the pending check", async () => {
  const html = await workPage(SETTING, work({}, { signed: 2.4, mark: 2.7 }));
  const [summary, pending, failed] = block(COPY, "對比的摘要");
  assert.ok(html.indexOf('class="previews preview-switch"') >= 0 && html.indexOf('class="previews preview-switch"') < html.indexOf('id="work-contrast"'));
  assert.ok(html.includes(`<details>\n<summary>${summary!.replace("N", "2")}</summary>`));
  assert.ok(html.includes(`data-pending="${pending}" data-failed="${failed}">${pending}</p>`));
});
