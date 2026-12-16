import assert from "node:assert/strict";
import { test } from "node:test";
import { changeRedaction, redactionsPage } from "../src/admin/redactions.ts";
import { HISTORY_BYTE_LIMIT } from "../src/redaction-write.ts";
import { block, notOnPage, squash, visibleText, wantLines } from "./copy.ts";

const frame = { host: "admin.example", section: "redactions", newFeedback: null, pendingFeedback: null, readAt: "2026-12-06T03:14:00.000Z", stylesheet: "/admin/admin.css?v=00000000000000", patrol: { enabled: false, pending: null }, cardProofs: "taken" } as const;
const scopedId = "0".repeat(52);
type Result = Awaited<ReturnType<Parameters<typeof changeRedaction>[0]>>;
type Step = "preview" | "confirm" | "restore";
const ask = (result: Result, step: Step = "preview", fields: Record<string, string> = {}) =>
  changeRedaction(async () => result, "test", frame, new URLSearchParams({ scoped_id: scopedId, username: "alice", reason: "law", ...fields }), step);
const copy = block("admin.md", "遮蔽帳號名稱");
const line = (start: string) => copy.find(l => l.startsWith(start))!;
const none = { missing: [], unmatched: [] };
const PUBLIC_LOG = 'href="https://test-data.iamreal.tw/proof-log/redactions.jsonl"';

const MIB = 1024 * 1024;

test("the redaction form, confirmations, results and errors use the approved copy", async () => {
  const key = "proof-log/card-state/2026-11-21.jsonl";
  const html = [await redactionsPage(frame, "test", { missing: [11, 15], unmatched: [{ key, date: "2026-11-21" }], historyBytes: HISTORY_BYTE_LIMIT * 0.8 })];
  assert.ok(html[0]!.includes(key));
  assert.ok(!(await redactionsPage(frame, "test", none)).includes("重建後仍沒有對應指紋的日期檔"));
  async function check(result: Result, step: Step = "preview", fields: Record<string, string> = {}) {
    const response = await ask(result, step, fields);
    if (result.overBudget) assert.equal(response.status, 400);
    if (result.publicationWaiting) assert.equal(response.status, 409);
    if (result.confirmation) assert.ok(visibleText(response.body).includes("確認遮蔽"));
    html.push(response.body);
  }
  for (const kind of ["first", "refresh", "switch", "blocked"] as const) await check({ rows: [{ seq: 7, kind, pending: false }], confirmation: "test" });
  await check({ withheld: [{ seq: 7, history: 3 }] });
  for (const result of [{ overBudget: true }, { publicationWaiting: true }, { waiting: true }, { stale: true }, { missing: 7 }, { invalid: 7 }, { conflict: 7 }, { rows: [] }]) await check(result);
  await check({ published: 3, deferred: 2, skipped: 4 }, "confirm");
  await check({}, "restore", { reason: "error" });
  await check({ published: 3, deferred: 2 }, "restore", { reason: "error", openings: JSON.stringify([{ seq: 7, history: 1, salt: "test" }]) });
  await check({}, "preview", { username: "" });
  const values: Record<string, string> = { scoped_id: scopedId, seqs: "11、15", seq: "7", kind: "新宣告", history: "3", username: "alice", published: "3", deferred: "2", skipped: "4", total: "1", records_published: "1", records_pending: "0",
    percent: "80", used: (HISTORY_BYTE_LIMIT * 0.8 / MIB).toFixed(1), limit: String(HISTORY_BYTE_LIMIT / MIB) };
  const text = html.map(page => squash(visibleText(page)));
  for (const template of copy) {
    const expected = squash(template.replace(/\{(\w+)\}/g, (_, field: string) => values[field]!));
    // The example in the account's box is its placeholder, not text of the page.
    assert.ok(text.some(page => page.includes(expected)) || html.some(page => page.includes(`placeholder="${template}"`)), expected);
  }
});

test("the form takes the whole anonymous ID and the account, for the one reason the law gives", async () => {
  const page = await redactionsPage(frame, "test", none);
  assert.match(page, /<input[^>]*id="scoped_id" required="" minLength="52" maxLength="52"[^>]*name="scoped_id"/);
  assert.ok(!page.includes("<select"), "the reason is fixed, not a choice");
  assert.ok(page.includes('<input type="hidden" name="reason" value="law"/>'));
  wantLines(page, [line("遮蔽帳號名稱會改寫"), "匿名編號", line("請填完整的匿名編號"), "Threads 帳號", "原因", "依法必須停止提供", "列出受影響的紀錄", "公開的遮蔽紀錄"]);
  assert.ok(page.includes(PUBLIC_LOG));
  // 返回修改 comes back with what was typed; nothing else of the query is read.
  const again = await redactionsPage(frame, "test", none, new URLSearchParams({ scoped_id: scopedId, username: "@alice", other: "unread-query" }));
  assert.ok(again.includes(`value="${scopedId}"`));
  assert.ok(again.includes('value="@alice"'));
  assert.ok(!again.includes("unread-query"));
});

test("a preview lists each record, published or pending, what the redaction does, and binds the button to them", async () => {
  const response = await ask({ rows: [{ seq: 3, kind: "first", pending: false }, { seq: 9, kind: "switch", pending: true }], confirmation: "a".repeat(64) });
  assert.equal(response.status, 200);
  const page = response.body;
  wantLines(page, [
    "確認遮蔽帳號名稱", `匿名編號：${scopedId}`, "Threads 帳號：@alice", "原因：依法必須停止提供",
    "受影響的紀錄：共 2 筆，已公布 1 筆，待公布 1 筆。",
    "第 3 筆（新宣告）", "已公布", "第 9 筆（更換帳號）", "待公布",
    "確認後", line("證明紀錄："), line("這張卡片："), "之後的過卡：遮蔽期間，本網站拒收這張卡片列有 @alice 的過卡。", line("公開留痕："),
    line("恢復需要"), "確認遮蔽", "返回修改", "公開的遮蔽紀錄",
  ]);
  assert.ok(page.includes(`name="confirmation" value="${"a".repeat(64)}"`));
  assert.ok(page.includes(`name="scoped_id" value="${scopedId}"`));
  assert.ok(page.includes('name="username" value="alice"'));
  assert.ok(page.includes(`href="/admin/redactions?scoped_id=${scopedId}&amp;username=%40alice"`));
  assert.ok(page.includes(PUBLIC_LOG));
});

test("a refused preview or confirmation shows the form again as it was typed", async () => {
  const refusals: [Result, Step, number][] = [
    [{ stale: true }, "confirm", 409], [{ waiting: true }, "confirm", 409], [{ publicationWaiting: true }, "preview", 409], [{ rows: [] }, "preview", 404],
  ];
  for (const [result, step, status] of refusals) {
    const response = await ask(result, step, { username: "@alice" });
    assert.equal(response.status, status);
    assert.ok(response.body.includes('role="alert"'));
    assert.ok(response.body.includes(`value="${scopedId}"`));
    assert.ok(response.body.includes('value="@alice"'));
    assert.ok(response.body.includes('action="/admin/redactions/preview"'));
  }
  // What the redaction waits on is said again with the refused form.
  const waiting = await changeRedaction(async () => ({ stale: true }), "test", frame, new URLSearchParams({ scoped_id: scopedId, username: "alice", reason: "law", confirmation: "x" }), "confirm", { missing: [11], unmatched: [{ key: "proof-log/card-state/2026-11-21.jsonl", date: "2026-11-21" }] });
  wantLines(waiting.body, ["已停止收件。遮蔽紀錄缺少對應的原始紀錄，序號：11。", "重建後仍沒有對應指紋的日期檔", "受影響的紀錄已變更，請重新核對。"]);
  // A short ID, the opening of an island ID, is not matched to any card.
  let asked = false;
  const short = await changeRedaction(async () => { asked = true; return {}; }, "test", frame, new URLSearchParams({ scoped_id: "7K2Q9FM4XD", username: "alice", reason: "law" }), "preview");
  assert.equal(short.status, 400);
  assert.equal(asked, false);
  assert.ok(short.body.includes('value="7K2Q9FM4XD"'));
  // Another reason is refused too.
  assert.equal((await ask({}, "preview", { reason: "error" })).status, 400);
});

test("a refused restoration repeats none of what was sent", async () => {
  const salt = "s".repeat(32);
  const response = await ask({ invalid: 7 }, "restore", { reason: "error", openings: JSON.stringify([{ seq: 7, history: 1, salt }]) });
  assert.equal(response.status, 400);
  assert.ok(!response.body.includes(salt));
  assert.ok(!response.body.includes("alice"));
  notOnPage(response.body, "列出受影響的紀錄");
});

test("the result says how many lines are public now and how many wait, and links the public log", async () => {
  const response = await ask({ published: 1, deferred: 1 }, "confirm", { confirmation: "a".repeat(64) });
  assert.equal(response.status, 200);
  wantLines(response.body, ["已遮蔽帳號名稱。", "已寫入公開的遮蔽紀錄：1 筆。下一次公布時寫入：1 筆。", "查看公開的遮蔽紀錄", "回到遮蔽帳號名稱"]);
  assert.ok(response.body.includes(PUBLIC_LOG));
  assert.ok(response.body.includes('href="/admin/redactions"'));
});

test("the form warns the maintainer once the redaction history uses 75% of its limit, pending lines included", async () => {
  const warning = line("遮蔽紀錄已達上限的");
  const at = Math.ceil(HISTORY_BYTE_LIMIT * 0.75);
  const shown = async (historyBytes: number) => squash(visibleText(await redactionsPage(frame, "test", { ...none, historyBytes })));
  assert.ok(!(await shown(at - 1)).includes("遮蔽紀錄已達上限的"));
  assert.ok((await shown(at)).includes(squash(warning.replace("{percent}", "75").replace("{used}", (at / MIB).toFixed(1)).replace("{limit}", String(HISTORY_BYTE_LIMIT / MIB)))));
  assert.ok((await shown(HISTORY_BYTE_LIMIT)).includes("遮蔽紀錄已達上限的100%"));
  // Both numbers are rounded down: just under the limit is not shown as the limit.
  assert.ok((await shown(HISTORY_BYTE_LIMIT - 1)).includes(squash(`99%：${(HISTORY_BYTE_LIMIT / MIB - 0.1).toFixed(1)} MiB`)));
});
