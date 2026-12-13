// Stopping and resuming taking card proofs (ADR-0033, #105; ADR-0041, #615):
// the maintainer sets CARD_PROOFS_PAUSED, or turns the admin's switch
// (src/card-proofs-switch.ts), and the Worker refuses challenges and records
// with `paused` before it asks the proof log's object while either says so.
// Everything else goes on. Every turn of the admin's switch adds a line to
// the public file (docs/api/card-proof.md, "Public files").
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { ADMIN, type SigningKey, accessJwt, certsOf, maintainerClaims, serviceTokenClaims, signingKey } from "./access.ts";
import { block, wantLines } from "./copy.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { START, cardState, day, freshProofLog, mustSubmit, newCard, publishG3, sub, submit } from "./records.ts";

let worker: TestWorker;
let name = "";

before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
});
after(() => worker.close());

/** The settings of the proof log the test made, with taking card proofs stopped or not. */
const pause = (paused: string): Promise<void> => worker.setSettings({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: name, CARD_PROOFS_PAUSED: paused });

async function config(): Promise<Record<string, unknown>> {
  const res = await worker.fetch("/api/v1/config");
  assert.equal(res.status, 200);
  return (await res.json()) as Record<string, unknown>;
}

async function challenge(): Promise<{ status: number; body: unknown }> {
  const res = await worker.fetch("/api/v1/challenges", { method: "POST" });
  return { status: res.status, body: await res.json() };
}

const count = async (): Promise<unknown> => (await cardState(worker, newCard())).count;

describe("CARD_PROOFS_PAUSED", () => {
  test("not set, or false: config says not paused, and card proofs are taken", async () => {
    name = await freshProofLog(worker);
    const root = await publishG3(worker);
    assert.equal((await config()).paused, false);
    await pause("false");
    assert.equal((await config()).paused, false);
    await mustSubmit(worker, await sub(worker, newCard(), root, "threads:alice"), "threads first");
  });

  test("true: config says so; challenges and records answer 503 paused; the proof log takes nothing, and the submission does not count", async () => {
    name = await freshProofLog(worker);
    const root = await publishG3(worker);
    await mustSubmit(worker, await sub(worker, newCard(), root, "threads:alice"), "threads first");
    // A challenge issued before the stop, submitted after it.
    const before = await sub(worker, newCard(), root, "threads:bob");
    await pause("true");
    const c = await config();
    assert.equal(c.paused, true);
    assert.equal(c.pause_reason, "maintenance");
    // The rest of config as ever.
    assert.ok(typeof c.crl_max_age_days === "number" && Array.isArray(c.platforms) && typeof c.min_app === "object");
    assert.deepEqual(await challenge(), { status: 503, body: { error: "paused" } });
    for (let i = 0; i < 6; i++) assert.deepEqual(await submit(worker, before), { status: 503, body: { error: "paused" } }, `submission ${i + 1}`);
    assert.equal(await count(), 1, "the proof log took no record");
    // A malformed request is still malformed: its format is read first.
    const res = await worker.fetch("/api/v1/records", { method: "POST", body: "{}" });
    assert.deepEqual([res.status, await res.json()], [400, { error: "malformed" }]);
    // Resumed: the same challenge, submitted six times while stopped, was not counted (at most 5 submissions).
    await pause("false");
    assert.equal((await config()).paused, false);
    await mustSubmit(worker, before, "threads first");
    assert.equal(await count(), 2);
  });

  test("true: the visitors' pages, card-state and the fingerprint answer as ever, and the proof log is published when the date changes", async () => {
    name = await freshProofLog(worker);
    const root = await publishG3(worker);
    const card = newCard();
    await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
    await pause("true");
    for (const path of ["/", "/faq", "/proof-log", "/threads/@alice"]) assert.equal((await worker.fetch(path)).status, 200, path);
    const state = await cardState(worker, card);
    assert.equal(state.count, 1);
    // The next day: the object's alarm publishes the day before, stopped or not.
    await day(worker, 1);
    await worker.proofLog.runAlarm();
    const fp = (await (await worker.fetch("/api/v1/fingerprint")).json()) as { date: string | null; count: number };
    assert.deepEqual([fp.date, fp.count], ["2026-11-21", 1], "the line written on the new date, with the one record");
    assert.ok((await worker.files()).some((f) => f.key.startsWith("proof-log/") && f.key.endsWith(".jsonl")), "the log file was written");
    await pause("false");
  });

  test("proof_untrusted: config and both refusal responses name the incident", async () => {
    name = await freshProofLog(worker);
    const root = await publishG3(worker);
    const before = await sub(worker, newCard(), root, "threads:alice");
    await pause("proof_untrusted");
    try {
      const c = await config();
      assert.equal(c.paused, true);
      assert.equal(c.pause_reason, "proof_untrusted");
      const refused = { status: 503, body: { error: "paused", pause_reason: "proof_untrusted" } };
      assert.deepEqual(await challenge(), refused);
      assert.deepEqual(await submit(worker, before), refused);
      assert.equal(await count(), 0);
    } finally {
      await pause("false");
    }
    assert.equal((await config()).pause_reason, undefined);
  });

  test("an invalid setting: nothing of the API answers but 500", async () => {
    name = await freshProofLog(worker);
    await pause("yes");
    for (const [method, path] of [["POST", "/api/v1/challenges"], ["GET", "/api/v1/config"], ["POST", "/api/v1/records"]] as const) assert.equal((await worker.fetch(path, { method })).status, 500, path);
    await pause("false");
  });
});

describe("the admin's switch (ADR-0041, #615)", () => {
  const ADMIN_ORIGIN = `https://${ADMIN.host}`;
  const FILE = "card-proof-pauses.jsonl";
  let key: SigningKey;

  before(async () => {
    key = await signingKey("pause-test-key");
    await worker.setAccessCerts(certsOf(key));
  });

  // Each test starts with the admin's switch taking card proofs, whatever the one before left it as: a line this writes
  // is deleted with the rest of the bucket by the test's freshProofLog.
  beforeEach(async () => {
    await worker.setAccessCerts(certsOf(key));
    await worker.failCardProofsSwitchWrites(false);
    assert.ok([303, 409].includes(await turn("resume", "reset")));
  });

  /** A JWT of a maintainer, or of the AI's service token, made at START: valid for a month, while the tests' clock is in it. */
  const jwtOf = (who: "maintainer" | "ai"): Promise<string> => accessJwt(key, who === "maintainer" ? maintainerClaims(START) : serviceTokenClaims(START));

  /** Send the same form for the initial read and the final confirmation. */
  async function submitTurn(action: "pause" | "resume" | "change-reason", reason: string, who: "maintainer" | "ai" = "maintainer", pauseReason?: string, confirm?: string): Promise<Response> {
    return worker.fetch(`${ADMIN_ORIGIN}/admin/card-proofs/${action}`, {
      method: "POST",
      redirect: "manual",
      headers: { "Cf-Access-Jwt-Assertion": await jwtOf(who), "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", Origin: ADMIN_ORIGIN },
      body: new URLSearchParams({ reason, ...(confirm && { confirm }), ...(pauseReason === undefined ? {} : { pause_reason: pauseReason }) }).toString(),
    });
  }

  const warnings = block("admin.md", "過卡警示");
  const controls = block("admin.md", "過卡開關");
  const confirmCopy = block("admin.md", "過卡核對");
  const failures = block("admin.md", "過卡變更未確認");

  const confirmation = (body: string): string => {
    const match = /name="confirm" value="([0-9a-f]{64})"/.exec(body);
    assert.ok(match, body.slice(-600));
    return match[1]!;
  };

  async function turnResponse(action: "pause" | "resume" | "change-reason", reason: string, who: "maintainer" | "ai" = "maintainer", pauseReason?: string): Promise<Response> {
    const preview = await submitTurn(action, reason, who, pauseReason);
    if (preview.status !== 200) return preview;
    return submitTurn(action, reason, who, pauseReason, confirmation(await preview.text()));
  }

  async function turn(...args: Parameters<typeof turnResponse>): Promise<number> {
    const res = await turnResponse(...args);
    await res.arrayBuffer();
    return res.status;
  }

  /** The public file's lines, each parsed; none if there is no file. */
  async function lines(): Promise<Record<string, unknown>[]> {
    const file = (await worker.files()).find((f) => f.key === FILE);
    if (file === undefined) return [];
    const text = new TextDecoder().decode(file.bytes);
    assert.ok(text.endsWith("\n"), "every line ends with a newline");
    return text.slice(0, -1).split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
  }

  test("the preview writes nothing, and confirmation applies only to the same reason, switches and action", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    const reason = "<b>測試</b> & @alice";
    const preview = await submitTurn("pause", reason);
    assert.equal(preview.status, 200);
    const html = await preview.text();
    assert.ok(!html.includes(reason) && html.includes("&lt;b&gt;測試&lt;/b&gt;"));
    assert.deepEqual(await lines(), []);
    wantLines(html, [confirmCopy[3]!, ...confirmCopy.slice(6)]);
    const token = confirmation(html);
    assert.equal((await submitTurn("pause", "changed", "maintainer", undefined, token)).status, 409);
    assert.equal((await submitTurn("pause", reason, "maintainer", "proof_untrusted", token)).status, 409);
    assert.equal((await submitTurn("pause", reason, "ai", undefined, token)).status, 403);
    await pause("true");
    const stale = await submitTurn("pause", reason, "maintainer", undefined, token);
    assert.equal(stale.status, 409);
    wantLines(await stale.text(), [failures[0]!, warnings[7]!]);
    assert.deepEqual(await lines(), []);
    await worker.setSettings({ CARD_PROOFS_PAUSED: undefined });
    const unset = confirmation(await (await submitTurn("pause", reason)).text());
    await worker.setSettings({ CARD_PROOFS_PAUSED: null as unknown as string });
    assert.equal((await submitTurn("pause", reason, "maintainer", undefined, unset)).status, 409);
    await pause("true");
    assert.equal(await turn("pause", "停。"), 303);
    const other = confirmation(await (await submitTurn("change-reason", "演練", "maintainer", "proof_untrusted")).text());
    const resume = confirmation(await (await submitTurn("resume", "恢復。")).text());
    assert.equal(await turn("change-reason", "測試", "maintainer", "proof_untrusted"), 303);
    const overtaken = await submitTurn("change-reason", "演練", "maintainer", "proof_untrusted", other);
    assert.equal(overtaken.status, 409);
    wantLines(await overtaken.text(), [failures[0]!, controls[8]!]);
    assert.equal((await submitTurn("resume", "恢復。", "maintainer", undefined, resume)).status, 409);
    assert.equal((await lines()).length, 2);
    assert.equal((await config()).pause_reason, "proof_untrusted");
  });

  test("stopped from the admin: config says so; challenges and records answer 503 paused; the proof log takes nothing; resumed, it takes them; each turn is a line", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    const root = await publishG3(worker);
    await mustSubmit(worker, await sub(worker, newCard(), root, "threads:alice"), "threads first");
    const waiting = await sub(worker, newCard(), root, "threads:bob");
    assert.equal(await turn("pause", "獨立驗證沒有通過，先停下來查。"), 303);
    assert.equal((await config()).paused, true);
    assert.deepEqual(await challenge(), { status: 503, body: { error: "paused" } });
    for (let i = 0; i < 6; i++) assert.deepEqual(await submit(worker, waiting), { status: 503, body: { error: "paused" } }, `submission ${i + 1}`);
    assert.equal(await count(), 1, "the proof log took no record");
    for (const path of ["/", "/proof-log", "/threads/@alice"]) assert.equal((await worker.fetch(path)).status, 200, path);
    assert.deepEqual(await lines(), [{ time: "2026-11-20T04:00:00Z", action: "pause", reason: "獨立驗證沒有通過，先停下來查。" }]);
    const file = (await worker.files()).find((f) => f.key === FILE)!;
    assert.deepEqual([file.contentType, file.cacheControl], ["application/x-ndjson", "public, max-age=60"]);

    // Five minutes on: the challenge's ten have not run out.
    await worker.setClock(new Date(START.getTime() + 5 * 60_000));
    assert.equal(await turn("resume", "查完了，是設定寫錯。"), 303);
    assert.equal((await config()).paused, false);
    // The same challenge, submitted six times while stopped, was not counted.
    await mustSubmit(worker, waiting, "threads first");
    assert.equal(await count(), 2);
    assert.deepEqual((await lines()).map((l) => [l.time, l.action]), [["2026-11-20T04:00:00Z", "pause"], ["2026-11-20T04:05:00Z", "resume"]]);
  });

  test("either switch stops: the setting stopped and the admin's resumed, or the admin's stopped and the setting false", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    await pause("true");
    assert.equal(await turn("pause", "兩個都停。"), 303);
    assert.equal(await turn("resume", "後台恢復，設定值還是停止。"), 303);
    assert.equal((await config()).paused, true);
    assert.deepEqual(await challenge(), { status: 503, body: { error: "paused" } });
    await pause("false");
    assert.equal(await turn("pause", "只有後台停。"), 303);
    assert.equal((await config()).paused, true);
    assert.deepEqual(await challenge(), { status: 503, body: { error: "paused" } });
    assert.equal(await turn("resume", "恢復。"), 303);
    assert.equal((await config()).paused, false);
    assert.equal((await challenge()).status, 200);
    assert.deepEqual((await lines()).map((l) => l.action), ["pause", "resume", "pause", "resume"], "the setting writes no line");
  });

  test("the reason is written as it is, as a JSON string: quotes, a backslash, markup, a line break, an emoji", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    const reason = '「引號」"quoted" \\ <script>alert(1)</script>\n第二行 🙂';
    assert.equal(await turn("pause", reason), 303);
    const text = new TextDecoder().decode((await worker.files()).find((f) => f.key === FILE)!.bytes);
    assert.equal(text, `${JSON.stringify({ time: "2026-11-20T04:00:00Z", action: "pause", reason })}\n`);
    assert.equal(await turn("resume", "x".repeat(200)), 303, "200 characters are taken");
  });

  test("what is not turned writes no line: no reason, a reason of white space or over 200 characters, the switch that way already, the line not written", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    assert.equal(await turn("pause", ""), 400);
    assert.equal(await turn("pause", " \u3000 "), 400);
    assert.equal(await turn("pause", "字".repeat(201)), 400);
    assert.equal(await turn("resume", "沒有停過。"), 409);
    const again = await worker.fetch(`${ADMIN_ORIGIN}/admin/card-proofs/resume`, {
      method: "POST",
      headers: { "Cf-Access-Jwt-Assertion": await jwtOf("maintainer"), "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", Origin: ADMIN_ORIGIN },
      body: "reason=x",
    });
    wantLines(await again.text(), [warnings[2]!, failures[0]!]);
    await worker.failCardProofsSwitchWrites("before");
    const failed = await turnResponse("pause", "寫不進去。");
    assert.equal(failed.status, 503);
    const body = await failed.text();
    wantLines(body, [failures[1]!, controls[6]!, controls[8]!]);
    assert.ok(!body.includes('<form method="post"'));
    await worker.failCardProofsSwitchWrites(false);
    assert.equal((await config()).paused, false, "the switch did not change without its line");
    assert.deepEqual(await lines(), []);
    assert.equal(await turn("pause", "停。"), 303);
    assert.equal(await turn("pause", "再停一次。"), 409);
    assert.deepEqual((await lines()).map((l) => l.reason), ["停。"]);
    assert.equal(await turn("resume", "恢復。"), 303);
  });

  test("a write of the line that is done but whose answer fails: the file is read again, and the switch changes", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    await worker.failCardProofsSwitchWrites("after");
    try {
      assert.equal(await turn("pause", "寫進去了，回答沒到。"), 303);
    } finally {
      await worker.failCardProofsSwitchWrites(false);
    }
    assert.equal((await config()).paused, true);
    assert.deepEqual((await lines()).map((l) => l.action), ["pause"]);
    assert.equal(await turn("resume", "恢復。"), 303);
  });

  // The page is the maintainer's too: what the AI is let do is ADR-0041's table, and the switch is not on its side of it.
  test("the AI's service token cannot turn the switch, nor see its page", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    assert.equal(await turn("pause", "AI 想停。", "ai"), 403);
    assert.equal((await config()).paused, false);
    const page = await worker.fetch(`${ADMIN_ORIGIN}/admin/card-proofs`, { headers: { "Cf-Access-Jwt-Assertion": await jwtOf("ai") } });
    assert.equal(page.status, 403);
    assert.equal(await turn("pause", "維護者停。"), 303);
    assert.equal(await turn("resume", "AI 想恢復。", "ai"), 403);
    assert.equal((await config()).paused, true);
    assert.equal(await turn("resume", "維護者恢復。"), 303);
    assert.deepEqual((await lines()).map((l) => l.reason), ["維護者停。", "維護者恢復。"]);
  });

  test("the page says what each switch is and offers the turn the admin's can make", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    const read = async (): Promise<string> => {
      const res = await worker.fetch(`${ADMIN_ORIGIN}/admin/card-proofs`, { headers: { "Cf-Access-Jwt-Assertion": await jwtOf("maintainer") } });
      assert.equal(res.status, 200);
      return res.text();
    };
    let page = await read();
    wantLines(page, [warnings[2]!, ...controls, confirmCopy[0]!]);
    assert.match(page, /管理後台的開關<\/th><td><span class="state">照常<\/span>/);
    assert.match(page, /action="\/admin\/card-proofs\/pause"/);
    assert.doesNotMatch(page, /action="\/admin\/card-proofs\/change-reason"/);
    assert.match(page, /name="pause_reason"/);
    assert.match(page, /value="proof_untrusted"/);
    assert.match(page, /資料網域的 <code>card-proof-pauses\.jsonl<\/code>/);
    // An invalid setting: the API answers 500, and the page does not say card proofs are taken.
    await pause("yes");
    page = await read();
    assert.match(page, /現在停止收過卡/);
    wantLines(page, [warnings[5]!]);
    assert.doesNotMatch(page, /action="\/admin\/card-proofs\/change-reason"/);
    await pause("false");
    assert.equal(await turn("pause", "停。"), 303);
    page = await read();
    assert.match(page, /現在停止收過卡/);
    assert.match(page, /action="\/admin\/card-proofs\/resume"/);
    assert.match(page, /管理後台的開關<\/th><td><span class="state state-new">停止<\/span> 平常的停止/);
    assert.match(page, /action="\/admin\/card-proofs\/change-reason"/);
    assert.match(page, /<option value="maintenance" selected>/);
    wantLines(page, block("admin.md", "更改停止原因"));
    wantLines(page, block("admin.md", "公開檔"));
    await pause("true");
    wantLines(await read(), [warnings[7]!, confirmCopy[1]!, confirmCopy[2]!]);
    const preview = await submitTurn("resume", "恢復。");
    wantLines(await preview.text(), [confirmCopy[5]!, warnings[7]!]);
    await pause("false");
    assert.equal(await turn("resume", "恢復。"), 303);
  });

  test("a proof incident survives a deploy and takes precedence over ordinary stops from either switch", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    assert.equal(await turn("pause", "停。", "maintainer", "future"), 400);
    assert.deepEqual(await lines(), []);
    assert.equal(await turn("pause", "停。", "maintainer", "proof_untrusted"), 303);

    await worker.restart();
    await worker.setClock(START);
    await worker.setAccessCerts(certsOf(key));
    await pause("true");
    assert.equal((await config()).pause_reason, "proof_untrusted");
    assert.deepEqual(await challenge(), { status: 503, body: { error: "paused", pause_reason: "proof_untrusted" } });

    assert.equal(await turn("resume", "恢復。"), 303);
    assert.equal((await config()).pause_reason, "maintenance");
    assert.equal(await turn("pause", "停。"), 303);
    await pause("proof_untrusted");
    assert.equal((await config()).pause_reason, "proof_untrusted");
  });

  test("changing the admin's pause reason keeps challenges and records paused and logs the transition", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    const root = await publishG3(worker);
    const waiting = await sub(worker, newCard(), root, "threads:alice");
    await pause("false");
    assert.equal(await turn("pause", "先停下來查。"), 303);

    assert.equal((await config()).pause_reason, "maintenance");
    const maintenance = { status: 503, body: { error: "paused" } };
    assert.deepEqual(await challenge(), maintenance);
    assert.deepEqual(await submit(worker, waiting), maintenance);

    await worker.setClock(new Date(START.getTime() + 5 * 60_000));
    assert.equal(await turn("change-reason", "查出證明使用的技術有問題。", "maintainer", "proof_untrusted"), 303);
    const changed = await config();
    assert.equal(changed.paused, true);
    assert.equal(changed.pause_reason, "proof_untrusted");
    const incident = { status: 503, body: { error: "paused", pause_reason: "proof_untrusted" } };
    assert.deepEqual(await challenge(), incident);
    assert.deepEqual(await submit(worker, waiting), incident);
    assert.deepEqual(await lines(), [
      { time: "2026-11-20T04:00:00Z", action: "pause", reason: "先停下來查。" },
      { time: "2026-11-20T04:05:00Z", action: "change_reason", reason: "查出證明使用的技術有問題。", by: "maintainer", from: "maintenance", to: "proof_untrusted" },
    ]);

    await worker.restart();
    await worker.setClock(new Date(START.getTime() + 5 * 60_000));
    await worker.setAccessCerts(certsOf(key));
    assert.equal((await config()).pause_reason, "proof_untrusted");
    await pause("proof_untrusted");
    assert.equal(await turn("change-reason", "後台改回平常的停止。", "maintainer", "maintenance"), 303);
    assert.equal((await config()).pause_reason, "proof_untrusted", "the setting still takes precedence");
    await pause("false");
    assert.equal((await config()).pause_reason, "maintenance");
    assert.deepEqual(await challenge(), maintenance);
    assert.deepEqual(await submit(worker, waiting), maintenance);
  });

  test("a reason change must apply to the admin's stopped switch and have a public line", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    await pause("true");
    assert.equal(await turn("change-reason", "只有設定值停止。", "maintainer", "proof_untrusted"), 409);
    assert.deepEqual(await lines(), []);

    await pause("false");
    assert.equal(await turn("pause", "先停。"), 303);
    const unchanged = await turnResponse("change-reason", "沒換原因。", "maintainer", "maintenance");
    assert.equal(unchanged.status, 409);
    wantLines(await unchanged.text(), block("admin.md", "停止原因未變更"));
    assert.equal(await turn("change-reason", "沒填停止原因。"), 400);
    assert.equal(await turn("change-reason", "原因不認得。", "maintainer", "future"), 400);
    assert.equal(await turn("change-reason", "", "maintainer", "proof_untrusted"), 400);
    try {
      await worker.failCardProofsSwitchWrites("before");
      assert.equal(await turn("change-reason", "寫不進去。", "maintainer", "proof_untrusted"), 503);
      assert.equal((await config()).pause_reason, "maintenance");
      assert.deepEqual(await challenge(), { status: 503, body: { error: "paused" } });
      assert.deepEqual((await lines()).map((line) => line.action), ["pause"]);
    } finally {
      await worker.failCardProofsSwitchWrites(false);
    }
  });

  test("a deploy does not resume what the admin stopped", async () => {
    name = await freshProofLog(worker);
    await worker.setAccessCerts(certsOf(key));
    assert.equal(await turn("pause", "部署前停。"), 303);
    // A new version: the Worker and its objects start again, with what they stored.
    await worker.restart();
    await worker.setClock(START);
    await pause("false");
    await worker.setAccessCerts(certsOf(key));
    assert.equal((await config()).paused, true);
    assert.deepEqual(await challenge(), { status: 503, body: { error: "paused" } });
    assert.equal(await turn("resume", "部署後恢復。"), 303);
    assert.equal((await config()).paused, false);
  });

  test("the switch's object overloaded: the API answers 503 busy, unless the setting stops card proofs", async () => {
    name = await freshProofLog(worker);
    await worker.overloadCardProofsSwitch(true);
    try {
      for (const [method, path] of [["GET", "/api/v1/config"], ["POST", "/api/v1/challenges"]] as const) {
        const res = await worker.fetch(path, { method });
        assert.deepEqual([res.status, await res.json()], [503, { error: "busy" }], path);
      }
      assert.ok(worker.logLines().some((l) => l.includes('"event":"card_proofs_switch_overloaded"')));
      const page = async () => (await worker.fetch(ADMIN_ORIGIN + "/admin/card-proofs", { headers: { "Cf-Access-Jwt-Assertion": await jwtOf("maintainer") } })).text();
      const unknown = await page();
      wantLines(unknown, [warnings[3]!, warnings[4]!]);
      assert.ok(!unknown.includes('<form method="post"'));
      const denied = await submitTurn("pause", "測試");
      assert.equal(denied.status, 503);
      wantLines(await denied.text(), [failures[2]!]);
      await pause("true");
      wantLines(await page(), [warnings[0]!, warnings[4]!, warnings[6]!]);
      assert.equal((await config()).paused, true);
      assert.equal((await config()).pause_reason, undefined, "the other switch might be a proof incident");
      assert.deepEqual(await challenge(), { status: 503, body: { error: "paused" } });
    } finally {
      await worker.overloadCardProofsSwitch(false);
      await pause("false");
    }
  });
});
