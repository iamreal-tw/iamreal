// The designer's home and its existing work forms (#1487).
import assert from "node:assert/strict";
import { test } from "node:test";
import { block } from "../../worker/test/copy.ts";
import type { WallStatus } from "../src/work-pages.ts";
import { deskPage } from "../src/works-wall.tsx";
import type { Work } from "../src/work.ts";

const setting = { host: "studio.iamreal.tw", site: "iamreal.tw", data: "data.iamreal.tw", mail_from: "no-reply@studio.iamreal.tw" };
const alice = { threads: "alice", email: "alice@example.com", designer: "ds-7k2q9fm4" };
function work(n: number, state: Work["state"] = "draft"): Work {
  return {
    id: String(n).padStart(32, "0"), name: "百合 " + n, ink: "light", shade: "standard", subjects: ["plants"],
    contrasts: [], revision: 1, pictureVersion: 1, state, submitted: null, reason: null, reasonRules: [],
    listed: state === "listed" ? { at: 0, code: "d-7k2q9fm4", picture: "faces/art.png" } : null,
  };
}

test("an empty wall offers templates and upload; the wall is one flat list and keeps every preview even past twenty", async () => {
  const empty = await deskPage(setting, alice, []);
  for (const entry of ["/account", 'href="/trial"', 'href="/guidelines#template-downloads"', 'action="/works"']) assert.ok(empty.includes(entry), entry);
  assert.doesNotMatch(empty, /\/designers\//);
  assert.equal(empty.match(/href="\/account"/g)?.length, 1);
  const sidebar = empty.match(/<aside[^>]*>([\s\S]*?)<\/aside>/)![1]!;
  assert.match(sidebar, /@alice[\s\S]*href="\/account"[\s\S]*action="\/logout"/);
  assert.doesNotMatch(sidebar, /<details/);
  assert.ok(!sidebar.includes(alice.email) && !sidebar.includes("/threads/change"));
  assert.doesNotMatch(empty, /name="series(_name)?"/);
  for (const count of [20, 25]) {
    const works = Array.from({ length: count }, (_, i) => work(i, i > 4 ? "listed" : "draft"));
    const home = await deskPage(setting, alice, works, null, new Map<string, WallStatus>(works.map(w => [w.id, "listed"])));
    assert.equal(home.match(/\/copy.png/g)?.length, count);
    assert.doesNotMatch(home, /\/(original|short|long|thumbnail).png/);
    assert.doesNotMatch(home, /系列/, "the wall has no series headings");
    assert.ok(home.includes("https://iamreal.tw/designers/" + alice.designer));
    assert.ok(home.includes("還沒上架的作品：5 件，最多 10 件。"));
  }
});

test("filters distinguish all current states and keep the quota independent of the selection", async () => {
  const works = [work(1), work(2, "returned"), work(3, "in_review"), work(4, "approved"), work(5, "listed"), work(6, "listed"), work(7, "listed")];
  const statuses = new Map<string, WallStatus>([[work(4).id, "approved"], [work(5).id, "listed"], [work(6).id, "unlisted"], [work(7).id, "unknown"]]);
  const [label] = block("studio.md", "設計師的作品", 5);
  const [more, withdraw, view] = block("studio.md", "設計師的作品", 6);
  for (const [index, state] of ["draft", "returned", "in_review", "approved", "listed", "unlisted"].entries()) {
    const home = await deskPage(setting, alice, works, null, statuses, state);
    assert.deepEqual([...home.matchAll(/src="\/works\/(\d+)\/copy\.png\?picture=1"/g)].map(m => Number(m[1])), [index + 1]);
    assert.ok(home.includes("還沒上架的作品：4 件，最多 10 件。"));
    assert.ok(home.includes(`aria-label="${label!.replace("海棠花玻璃・夜晚", `百合 ${index + 1}`)}"`));
    assert.ok(home.includes(`>${more}</button>`));
    assert.equal(home.includes(`>${withdraw}</button>`), state === "in_review");
    assert.equal(home.includes(`>${view}</a>`), ["approved", "listed", "unlisted"].includes(state));
    assert.equal(home.includes('/withdraw"'), state === "in_review");
    assert.equal(home.includes('/delete"'), state === "draft" || state === "returned");
  }
  const all = await deskPage(setting, alice, works, null, statuses, "unknown");
  assert.ok(all.includes(block("studio-publish.md", "發布結果")[1]!));
  assert.doesNotMatch(all, /state=unknown|上架狀態待確認/);
  assert.equal(all.match(/\/copy.png/g)?.length, works.length);
  const past = await deskPage(setting, alice, works.slice(5), null, statuses);
  assert.doesNotMatch(past, /\/designers\//);
});

test("legacy drafts keep the reason or guideline for the return under the draft filter", async () => {
  const reason = "請調整文字對比。";
  const drafts = [{ ...work(1), reason }, { ...work(2), reasonRules: ["text-contrast"] }, work(3)];
  const wall = await deskPage(setting, alice, drafts, null, undefined, "draft");
  assert.ok(wall.includes(reason));
  assert.ok(wall.includes('href="/guidelines#text-contrast"'));
  assert.equal(wall.match(/class="reason"/g)?.length, 2);
  assert.equal(wall.match(/\/delete"/g)?.length, 3);
  const returned = await deskPage(setting, alice, drafts, null, undefined, "returned");
  assert.ok(!returned.includes(reason) && !returned.includes("/copy.png"));
});

test("opening or dismissing the confirmation cannot carry confirmation into another attempt", async () => {
  const draft = work(1);
  const home = await deskPage(setting, alice, [draft]);
  const menu = home.split(`action="/works/${draft.id}/delete"`)[1]!.split("</form>")[0]!;
  const [cancel, confirm, ...more] = [...menu.matchAll(/<button [^>]*>/g)].map(m => m[0]);
  assert.deepEqual(more, []);
  for (const attribute of ['type="button"', 'popoverTargetAction="hide"', 'autofocus=""']) assert.ok(cancel!.includes(attribute), attribute);
  assert.doesNotMatch(menu, /<input[^>]+name="confirm"/);
  for (const attribute of ['type="submit"', 'name="confirm"', 'value="yes"']) assert.ok(confirm!.includes(attribute), attribute);
});
