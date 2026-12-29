import assert from "node:assert/strict";
import { test } from "node:test";
import { CHECK_ACCOUNTS, WORD_BLOCKS } from "../../worker/src/face-check.ts";
import { block } from "../../worker/test/copy.ts";
import { type WallStatus, workPage } from "../src/work-pages.ts";
import { deskPage } from "../src/works-wall.tsx";
import { topicsPage } from "../src/listed-topics.ts";
import { PRODUCTION } from "./harness.ts";
import { mailOf } from "../src/mails.ts";
import type { Work } from "../src/work.ts";

const setting = { host: "test-studio.iamreal.tw", site: "test.iamreal.tw", data: "test-data.iamreal.tw", mail_from: "no-reply@example.com" };
const first = { code: "d-7k2q9fm4", at: "2026-12-04T17:00:00Z", picture: `faces/${"a".repeat(64)}.png` };
const work: Work = {
  id: "1".repeat(32), name: "海棠花玻璃", ink: "light", shade: "standard", subjects: ["plants"],
  contrasts: CHECK_ACCOUNTS.flatMap(account => WORD_BLOCKS.map(block => ({ account, block, contrast: 9 }))),
  revision: 4, pictureVersion: 1, state: "listed",
  submitted: 0, reason: null, reasonRules: [], listed: { ...first, at: Date.parse(first.at) },
};
const offered = { version: 1, current: { state: "offered" } } as const;
const listing = { result: "written", first, version: 1, current: { state: "listed", at: first.at }, offering: offered } as const;
const alice = { username: "alice", shortId: "7K2Q9FM4XD" };
const uses = block("studio.md", "誰選用了這張卡面");

test("the production work and its mails link to the production site, data and studio", async () => {
  const { STUDIO } = PRODUCTION;
  const page = await workPage(STUDIO, work, null, { listing, proofs: [alice] });
  const { text } = mailOf(STUDIO, { kind: "listed", ...first });
  for (const body of [page, text]) {
    assert.ok(body.includes("https://iamreal.tw/faces/d-7k2q9fm4"));
    assert.doesNotMatch(body, /test(-studio|-data)?\.iamreal\.tw/);
  }
  assert.ok(text.includes("https://data.iamreal.tw/" + first.picture));
  assert.ok(text.includes("https://studio.iamreal.tw/login"));
  assert.ok(mailOf(STUDIO, { kind: "code", code: "123456" }).text.includes("https://studio.iamreal.tw/"));
  assert.ok(mailOf(STUDIO, { kind: "new_works", count: 1 }).text.includes("https://studio.iamreal.tw/admin/works"));
});

test("two accounts on one proof link to the same public page and count once", async () => {
  const page = await workPage(setting, work, null, { listing, proofs: [alice, { ...alice, username: "alice.art" }] });
  assert.ok(page.includes(uses[1]!));
  for (const name of ["alice", "alice.art"]) {
    assert.ok(page.includes(`<a href="https://test.iamreal.tw/p/7K2Q9FM4XD">@${name}</a>`));
  }
});

test("the finished work shows its credit and listing dates without the original category or editing controls", async () => {
  const current = { ...listing.current, at: "2026-12-09T22:30:00Z" };
  const page = await workPage(setting, work, null, {
    listing: { ...listing, version: 3, current }, proofs: [alice], designer: "ds-7k2q9fm4", previewAccount: "alice",
    topics: [{ code: "plants", name: "植物", description: "", position: 1 }],
  });
  assert.ok(page.includes('<a href="https://test.iamreal.tw/designers/ds-7k2q9fm4">@alice</a>'));
  const [credit, latest] = block("studio.md", "已上架作品詳情");
  assert.ok(page.includes(`<dt>${credit}</dt>`));
  assert.ok(page.replace(/<[^>]*>/g, "").includes(latest!));
  assert.doesNotMatch(page, /<dt>分類<\/dt>|<dd>植物<\/dd>|這裡顯示的是作品首次上架時的分類。/);
  for (const text of [work.name, "2026-12-05 01:00",
    'href="https://test.iamreal.tw/faces/d-7k2q9fm4"', 'id="preview-contexts"', 'id="preview-account"', 'class="live-card"']) {
    assert.ok(page.includes(text), text);
  }
  const credited = block("studio.md", "情境預覽", 1).at(-1)!;
  assert.ok(page.includes(`<p class="preview-face-credit">${credited.replace("海棠花玻璃・夜晚", work.name!)}</p>`), credited);
  assert.doesNotMatch(page, /\/series"/, "no link to organize series");
  assert.doesNotMatch(page, /id="(?:work-editor|picture-form|picture-history|work-appearance)"|\/delete"/);
});

test("a missing or uncertain listing and a takedown never expose sharing or uses, even with stale rows", async () => {
  const removed = { ...listing, current: { state: "unlisted", by: "maintainer", at: first.at, reason: "curation" } } as const;
  for (const status of [undefined, { result: "unknown" } as const, removed]) {
    const page = await workPage(setting, work, null, { listing: status, proofs: [alice] });
    assert.doesNotMatch(page, /id="face-page"|proof-uses|\/p\/7K2Q9FM4XD|\/offering"/);
  }
});

test("the detail of a banned work shows its reason and the privacy link, without sharing, uses or offering", async () => {
  const page = await workPage(setting, work, null, { listing: { ...listing, current: { state: "banned", at: first.at, reason: "測試的原因。" } }, proofs: [alice] });
  const [title, , contact, state] = block("studio-hold.md", "設計師查看禁止使用");
  assert.ok(page.includes(title!) && page.includes("測試的原因。") && page.includes(state!));
  assert.ok(page.replace(/<[^>]*>/g, "").includes(contact!));
  assert.ok(page.includes(`<a href="https://${setting.site}/privacy">隱私權說明</a>`));
  assert.doesNotMatch(page, /id="copy-face"|proof-uses|\/p\/7K2Q9FM4XD|\/offering|mailto:/);
});

test("sharing targets the public face page even when uses are unavailable, distinct from zero", async () => {
  const words = block("studio.md", "已上架作品詳情");
  for (const proofs of [null, []]) {
    const page = await workPage(setting, work, null, { listing, proofs });
    const zero = uses[1]!.replace(/^1 /, "0 ");
    assert.equal(page.includes(zero), proofs !== null);
    assert.equal(page.includes(block("studio.md", "誰選用了這張卡面", 1)[0]!), proofs === null);
    assert.ok(page.includes('id="face-page"><a href="https://test.iamreal.tw/faces/d-7k2q9fm4">'));
    for (const line of words.slice(2)) assert.ok(page.includes(line.replace(/^\[ | \]$/g, "")), line);
    assert.ok(page.includes('id="copy-face"'));
  }
});

test("a listed work offers to stop, with its uses and what stopping does, in both flows; nothing else unlists it", async () => {
  const [stop, effect] = block("studio.md", "停止提供和恢復提供");
  const [count, unknown, cancel, confirm] = block("studio.md", "停止提供和恢復提供", 1);
  for (const selfUnlist of [false, true]) {
    const page = await workPage(setting, work, null, { listing, proofs: [alice], selfUnlist });
    const popover = page.slice(page.indexOf('id="offering-stop"'));
    assert.ok(page.includes(`popovertarget="offering-stop">${stop}</button>`));
    for (const line of [work.name, count!.replace("N", "1"), effect!, cancel!]) assert.ok(popover.includes(line), line);
    assert.ok(popover.includes('<input type="hidden" name="version" value="1">'));
    assert.ok(popover.includes(`name="action" value="stop">${confirm}</button>`));
    assert.doesNotMatch(page, /\/takedown|\/relist|下架要求|確認下架/);
  }
  const uncounted = await workPage(setting, work, null, { listing, proofs: null });
  assert.ok(uncounted.includes(unknown!) && !uncounted.includes(count!.replace("N", "0")));
});

test("the designer resumes only their own stop; ours shows why there is no button", async () => {
  const [stopped, resume, effect, cancel, confirm] = block("studio.md", "停止提供和恢復提供", 2);
  const [ours] = block("studio.md", "停止提供和恢復提供", 3);
  const detail = (by: "designer" | "maintainer") => workPage(setting, work, null, {
    listing: { ...listing, offering: { version: 2, current: { state: "stopped", by } } }, proofs: [alice],
  });
  const own = await detail("designer");
  for (const line of [stopped!, effect!, cancel!]) assert.ok(own.includes(line), line);
  assert.ok(own.includes(`popovertarget="offering-resume">${resume}</button>`));
  assert.ok(own.includes(`name="action" value="resume">${confirm}</button>`));
  assert.ok(own.includes('name="version" value="2"'));
  assert.ok(!own.includes('value="stop"'));
  const theirs = await detail("maintainer");
  assert.ok(theirs.includes(ours!));
  assert.doesNotMatch(theirs, /\/offering"|popovertarget="offering-/);
});

test("retrying the original listing does not add a second listing date", async () => {
  const page = await workPage(setting, work, null, { listing: { ...listing, version: 2 }, proofs: [] });
  assert.equal(page.split("2026-12-05 01:00").length - 1, 1);
});

test("the wall filter and selected thumbnail survive a status retry or a change of the offering", async () => {
  const statuses = new Map<string, WallStatus>([[work.id, "listed"]]);
  const home = await deskPage(setting, { email: "alice@example.com", threads: "alice" }, [work], null, statuses, "listed");
  assert.ok(home.includes(`id="work-${work.id}" href="/works/${work.id}?state=listed"`));
  const options = { wallFilter: "listed", statuses };
  const page = await workPage(setting, work, null, { ...options, listing });
  assert.ok(page.includes(`href="/?state=listed#work-${work.id}"`));
  assert.ok(page.includes(`action="/works/${work.id}/offering?state=listed"`));
  const retry = await workPage(setting, work, null, { ...options, listing: { result: "unknown" } });
  assert.doesNotMatch(retry, /查詢上架結果|重試下架|\/offering|\/rename/);
  assert.ok(retry.includes(block("studio-publish.md", "發布結果")[1]!));
  const confirmed = await workPage(setting, work, null, { listing, wallFilter: "unknown" });
  assert.ok(confirmed.includes(`href="/#work-${work.id}"`));
  assert.ok(retry.includes(`href="/#work-${work.id}"`));
  const invalid = await workPage(setting, work, null, { listing, wallFilter: "other" });
  assert.ok(invalid.includes(`href="/#work-${work.id}"`));
});

test("the listed view shows current topics only when they can be edited", async () => {
  const section = "在架作品的題材";
  const [edit, label, none, note] = block("studio-topics.md", section);
  const choices = [{ code: "birds", name: "鳥類", description: "", position: 2 }];
  const topics = { choices, version: "a".repeat(64), selected: [] };
  const detail = (selfUnlist: boolean, version: string) => workPage(setting, work, null, {
    selfUnlist, listing: { ...listing, topics: { ...topics, version } },
  });
  const current = await detail(true, topics.version);
  for (const line of [edit, label, none, note]) assert.ok(current.includes(line!), line);
  assert.ok(!current.includes("<dd>plants</dd>"));
  for (const body of [await detail(false, topics.version), await detail(true, "bad")]) {
    assert.doesNotMatch(body, /<dt>分類<\/dt>|<dd>plants<\/dd>|這裡顯示的是作品首次上架時的分類。/);
    for (const line of [edit, label, note]) assert.ok(!body.includes(line!), line);
  }
  const form = topicsPage(setting, work, "", topics);
  for (const line of block("studio-topics.md", section, 1)) assert.ok(form.includes(line), line);
  const labels = block("studio-topics.md", section, 2);
  for (const [i, reason] of (["missing", "stale", "refused"] as const).entries()) {
    const editable = i < 2;
    const body = topicsPage(setting, work, "", editable ? topics : null, reason);
    assert.ok(body.includes(labels[i]!), reason);
    assert.equal(body.includes('name="subject"'), editable);
  }
});
