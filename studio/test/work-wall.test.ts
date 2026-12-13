// The designer's home and its existing work forms (#1487).
import assert from "node:assert/strict";
import { test } from "node:test";
import { block } from "../../worker/test/copy.ts";
import { type WallStatus, deskPage } from "../src/work-pages.ts";
import type { Work } from "../src/work.ts";

const setting = { host: "studio.iamreal.tw", site: "iamreal.tw", data: "data.iamreal.tw", mail_from: "no-reply@studio.iamreal.tw" };
const alice = { threads: "alice", email: "alice@example.com", designer: "ds-7k2q9fm4" };
function work(n: number, state: Work["state"] = "draft"): Work {
  return {
    id: String(n).padStart(32, "0"), name: "百合 " + n, ink: "light", shade: "standard", subjects: ["plants"],
    contrasts: [], revision: 1, pictureVersion: 1, state, series: null, submitted: null, reason: null, reasonRules: [],
    listed: state === "listed" ? { at: 0, code: "d-7k2q9fm4", picture: "faces/art.png" } : null,
  };
}

test("an empty wall offers templates and upload; one work stays flat; series keep every thumbnail even past twenty", () => {
  const empty = deskPage(setting, alice, []);
  for (const entry of ["/account", "/guidelines", "face-template.psd", 'action="/works"']) assert.ok(empty.includes(entry));
  assert.doesNotMatch(empty, /\/designers\//);
  const sidebar = empty.split('<aside class="desk-side">')[1]!.split("</aside>")[0]!;
  assert.match(sidebar, /<nav>[\s\S]*href="\/account">帳號設定<\/a>[\s\S]*<\/nav>/);
  assert.match(sidebar, /<details class="account-menu">[\s\S]*@alice[\s\S]*action="\/logout"/);
  assert.ok(!sidebar.includes(alice.email) && !sidebar.includes("/threads/change"));
  const flat = deskPage(setting, alice, [work(1)]);
  assert.doesNotMatch(flat, /未加入系列/);
  for (const count of [20, 25]) {
    const works = Array.from({ length: count }, (_, i) => ({
      ...work(i, i > 4 ? "listed" : "draft"),
      series: i % 2 === 0 ? { id: "0123456789abcdef", name: "花與海" } : null,
    }));
    const home = deskPage(setting, alice, works, null, new Map<string, WallStatus>(works.map(w => [w.id, "listed"])));
    assert.equal(home.match(/\/thumbnail.png/g)?.length, count);
    assert.doesNotMatch(home, /\/(original|short|long).png/);
    assert.ok(home.includes("花與海") && home.includes("未加入系列"));
    assert.ok(home.includes("https://iamreal.tw/designers/" + alice.designer));
    assert.ok(home.includes("還沒上架的作品：5 件，最多 10 件。"));
  }
});

test("filters distinguish all current states and keep the quota independent of the selection", () => {
  const works = [work(1), work(2, "returned"), work(3, "in_review"), work(4, "approved"), work(5, "listed"), work(6, "listed"), work(7, "listed")];
  const statuses = new Map<string, WallStatus>([[work(5).id, "listed"], [work(6).id, "unlisted"], [work(7).id, "unknown"]]);
  for (const [index, state] of ["draft", "returned", "in_review", "approved", "listed", "unlisted"].entries()) {
    const home = deskPage(setting, alice, works, null, statuses, state);
    assert.deepEqual([...home.matchAll(/src="\/works\/(\d+)\/thumbnail.png"/g)].map(m => Number(m[1])), [index + 1]);
    assert.ok(home.includes("還沒上架的作品：4 件，最多 10 件。"));
    assert.equal(home.includes('/withdraw"'), state === "in_review");
    assert.equal(home.includes('/delete"'), state === "draft" || state === "returned");
  }
  const all = deskPage(setting, alice, works, null, statuses, "unknown");
  assert.ok(all.includes(block("studio-publish.md", "發布結果")[1]!));
  assert.doesNotMatch(all, /state=unknown|上架狀態待確認/);
  assert.equal(all.match(/\/thumbnail.png/g)?.length, works.length);
  const past = deskPage(setting, alice, works.slice(5), null, statuses);
  assert.doesNotMatch(past, /\/designers\//);
});

test("legacy drafts keep the reason or guideline for the return under the draft filter", () => {
  const reason = "請調整文字對比。";
  const drafts = [{ ...work(1), reason }, { ...work(2), reasonRules: ["text-contrast"] }, work(3)];
  const wall = deskPage(setting, alice, drafts, null, undefined, "draft");
  assert.ok(wall.includes(reason));
  assert.ok(wall.includes('href="/guidelines#text-contrast"'));
  assert.equal(wall.match(/class="reason"/g)?.length, 2);
  assert.equal(wall.match(/\/delete"/g)?.length, 3);
  const returned = deskPage(setting, alice, drafts, null, undefined, "returned");
  assert.ok(!returned.includes(reason) && !returned.includes("/thumbnail.png"));
});

test("opening or dismissing the menu cannot carry confirmation into another attempt", () => {
  const draft = work(1);
  const home = deskPage(setting, alice, [draft]);
  const menu = home.split(`action="/works/${draft.id}/delete">`)[1]!.split("</form>")[0]!;
  assert.match(menu, /<button type="button"[^>]+popovertargetaction="hide" autofocus>/);
  assert.doesNotMatch(menu, /<input[^>]+name="confirm"/);
  assert.match(menu, /<button type="submit" name="confirm" value="yes">/);
});
