// The designer's home and its existing work forms (#1487).
import assert from "node:assert/strict";
import { test } from "node:test";
import { deskPage } from "../src/work-pages.ts";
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
  const flat = deskPage(setting, alice, [work(1)]);
  assert.doesNotMatch(flat, /未加入系列/);
  for (const count of [20, 25]) {
    const works = Array.from({ length: count }, (_, i) => ({
      ...work(i, i > 4 ? "listed" : "draft"),
      series: i % 2 === 0 ? { id: "0123456789abcdef", name: "花與海" } : null,
    }));
    const home = deskPage(setting, alice, works, null, new Map(works.map(w => [w.id, true])), { designer: alice.designer });
    assert.equal(home.match(/\/thumbnail.png/g)?.length, count);
    assert.doesNotMatch(home, /\/(original|short|long).png/);
    assert.ok(home.includes("花與海") && home.includes("未加入系列"));
    assert.ok(home.includes("https://iamreal.tw/designers/" + alice.designer));
    assert.ok(home.includes("還沒上架的作品：5 件，最多 10 件。"));
  }
});

test("filters distinguish all current states and keep the quota independent of the selection", () => {
  const works = [work(1), work(2, "returned"), work(3, "in_review"), work(4, "approved"), work(5, "listed"), work(6, "listed"), work(7, "listed")];
  const statuses = new Map([[work(5).id, true], [work(6).id, false], [work(7).id, null]]);
  for (const [index, state] of ["draft", "returned", "in_review", "approved", "listed", "unlisted", "unknown"].entries()) {
    const home = deskPage(setting, alice, works, null, statuses, { query: new URLSearchParams({ state }), designer: alice.designer });
    assert.deepEqual([...home.matchAll(/src="\/works\/(\d+)\/thumbnail.png"/g)].map(m => Number(m[1])), [index + 1]);
    assert.ok(home.includes("還沒上架的作品：4 件，最多 10 件。"));
    assert.equal(home.includes('/withdraw"'), state === "in_review");
    assert.equal(home.includes('/delete"'), state === "draft" || state === "returned");
    if (state === "unknown") assert.match(home, /目前無法確認作品是否仍在上架。/);
  }
  const past = deskPage(setting, alice, works.slice(5), null, statuses, { designer: alice.designer });
  assert.doesNotMatch(past, /\/designers\//);
});

test("cancelling uses a separate GET form, with focus back on the same menu and a fresh confirmation", () => {
  const draft = work(1);
  const query = new URLSearchParams({ state: "draft", focus: draft.id });
  const home = deskPage(setting, alice, [work(2), draft], null, undefined, { query });
  assert.match(home, /<form hidden method="get" id="cancel-delete" action="\/">\s*<input type="hidden" name="state" value="draft">/);
  assert.ok(home.includes(`form="cancel-delete" name="focus" value="${draft.id}"`));
  assert.deepEqual([...home.matchAll(/popovertarget="menu-(\d+)" autofocus/g)].map(match => match[1]), [draft.id]);
  assert.doesNotMatch(home, /name="confirm"[^>]*checked/);
});
