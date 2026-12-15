import assert from "node:assert/strict";
import { test } from "node:test";
import { changeRedaction, redactionsPage } from "../src/admin/redactions.ts";
import { HISTORY_BYTE_LIMIT } from "../src/redaction-write.ts";
import { block } from "./copy.ts";

const MIB = 1024 * 1024;

test("the redaction form, confirmations, results and errors use the approved copy", async () => {
  const frame = { host: "admin.example", section: null, newFeedback: null, pendingFeedback: null, readAt: "2026-12-06T03:14:00.000Z", patrol: { enabled: false, pending: null }, cardProofs: "taken" } as const;
  const scopedId = "0".repeat(52);
  const key = "proof-log/card-state/2026-11-21.jsonl";
  const html = [await redactionsPage(frame, [11, 15], [{ key, date: "2026-11-21" }], HISTORY_BYTE_LIMIT * 0.8)];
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
  const values: Record<string, string> = {
    scoped_id: scopedId, seqs: "11、15", seq: "7", kind: "新宣告", history: "3", username: "alice", published: "3", deferred: "2", skipped: "4",
    percent: "80", used: (HISTORY_BYTE_LIMIT * 0.8 / MIB).toFixed(1), limit: String(HISTORY_BYTE_LIMIT / MIB),
  };
  for (const template of block("admin.md", "遮蔽帳號名稱")) {
    const expected = template.replace(/\{(\w+)\}/g, (_, field: string) => values[field]!);
    assert.ok(html.some(page => page.includes(expected)), expected);
  }
});

test("the redaction page warns the maintainer once the history uses 75% of its limit, pending lines included", async () => {
  const frame = { host: "admin.example", section: null, newFeedback: null, pendingFeedback: null, readAt: "2026-12-06T03:14:00.000Z", patrol: { enabled: false, pending: null }, cardProofs: "taken" } as const;
  const warning = block("admin.md", "遮蔽帳號名稱").find(line => line.includes("{percent}"))!;
  const start = warning.slice(0, warning.indexOf("{"));
  const at = Math.ceil(HISTORY_BYTE_LIMIT * 0.75);
  assert.ok(!(await redactionsPage(frame, [], [], at - 1)).includes(start));
  assert.ok((await redactionsPage(frame, [], [], at)).includes(warning.replace("{percent}", "75").replace("{used}", (at / MIB).toFixed(1)).replace("{limit}", String(HISTORY_BYTE_LIMIT / MIB))));
  assert.ok((await redactionsPage(frame, [], [], HISTORY_BYTE_LIMIT)).includes(start + "100%"));
});
