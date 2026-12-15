import assert from "node:assert/strict";
import { test } from "node:test";
import { changeRedaction, redactionsPage } from "../src/admin/redactions.ts";
import { block } from "./copy.ts";

test("the redaction form, confirmations, results and errors use the approved copy", async () => {
  const frame = { host: "admin.example", section: null, newFeedback: null, pendingFeedback: null, readAt: "2026-12-06T03:14:00.000Z", patrol: { enabled: false, pending: null }, cardProofs: "taken" } as const;
  const scopedId = "0".repeat(52);
  const key = "proof-log/card-state/2026-11-21.jsonl";
  const html = [await redactionsPage(frame, [11, 15], [{ key, date: "2026-11-21" }])];
  assert.ok(html[0]!.includes(key));
  assert.ok(!(await redactionsPage(frame, [])).includes("重建後仍沒有對應指紋的日期檔"));
  const fields = new URLSearchParams({ scoped_id: scopedId, username: "alice", reason: "law" });
  type Result = Awaited<ReturnType<Parameters<typeof changeRedaction>[0]>>;
  async function check(result: Result, step: "preview" | "confirm" | "restore" = "preview") {
    const response = await changeRedaction(async () => result, "test", frame, fields, step);
    if (result.overBudget) assert.equal(response.status, 400);
    if (result.publicationWaiting) assert.equal(response.status, 409);
    if (result.confirmation) assert.ok(response.body.includes("<button>確認遮蔽</button>"));
    html.push(response.body);
  }
  for (const kind of ["first", "refresh", "switch", "blocked"] as const) await check({ rows: [{ seq: 7, kind }], confirmation: "test" });
  await check({ withheld: [{ seq: 7, history: 3 }] });
  for (const result of [{ overBudget: true }, { publicationWaiting: true }, { waiting: true }, { stale: true }, { missing: 7 }, { invalid: 7 }, { conflict: 7 }, { rows: [] }]) await check(result);
  await check({ published: 3, deferred: 2, skipped: 4 }, "confirm");
  fields.set("reason", "error");
  await check({}, "restore");
  fields.set("openings", JSON.stringify([{ seq: 7, history: 1, salt: "test" }]));
  await check({ published: 3, deferred: 2 }, "restore");
  fields.delete("username");
  await check({});
  const values: Record<string, string> = { scoped_id: scopedId, seqs: "11、15", seq: "7", kind: "新宣告", history: "3", username: "alice", published: "3", deferred: "2", skipped: "4" };
  for (const template of block("admin.md", "遮蔽帳號名稱")) {
    const expected = template.replace(/\{(\w+)\}/g, (_, field: string) => values[field]!);
    assert.ok(html.some(page => page.includes(expected)), expected);
  }
});
