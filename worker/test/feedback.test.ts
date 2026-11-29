// Feedback (ADR-0041; issue #610): `POST /api/v1/feedback` against the whole
// Worker in the local workerd (test/harness.ts). Feedback goes in over HTTP
// and what the bucket that is not public then holds is read from the
// simulated bucket: one object for each feedback taken, under `feedback/`,
// with the text, the email, the device's fields and the time it was
// received, and nothing else. The hourly schedule publishes the date of the
// oldest one, and the check from outside reads it.
//
// The tests pin what an object holds, exactly: a member more is a failure.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { type TestWorker, startWorker } from "./harness.ts";
import { FEEDBACK_FILE, checkFromOutside } from "./outside-check.ts";
import type { Reader } from "./site-check.ts";
import { START, freshProofLog } from "./records.ts";

let worker: TestWorker;
let proofLog: string;
let tests = 0;
/** Where the test says its requests come from: an address of its own for each test (ADR-0026). */
let IP = "198.51.100.0";
/** The clock of this test: a day of its own for each test, so that the day's cap starts from nothing. */
let time = START;

before(async () => {
  worker = await startWorker();
});
after(() => worker.close());

beforeEach(async () => {
  tests++;
  IP = `198.51.100.${tests}`;
  await worker.failConnectionLog(false);
  proofLog = await freshProofLog(worker);
  await worker.emptyConnectionLog();
  time = new Date(START.getTime() + tests * 24 * 3_600_000 + 3 * 3_600_000 + 4 * 60_000 + 5_678);
  await worker.setClock(time);
});

/** The device's fields of the web page, in spec/counts.md's order, the order an object keeps them in. */
const WEB = { client: "web", browser: "chrome", os: "windows", browser_version: "131", os_version: "10.0" };

interface Answer {
  readonly status: number;
  readonly body: string;
  readonly headers: Headers;
}
async function sendText(body: string | Uint8Array, init: { headers?: Record<string, string>; method?: string } = {}): Promise<Answer> {
  const res = await worker.fetch("/api/v1/feedback", { method: init.method ?? "POST", body: body as BodyInit, headers: { "CF-Connecting-IP": IP, ...init.headers } });
  return { status: res.status, body: await res.text(), headers: res.headers };
}
const send = (feedback: unknown): Promise<Answer> => sendText(JSON.stringify(feedback));

/** What the bucket that is not public holds, apart: the feedback, and the rest. */
async function bucket(): Promise<{ feedback: { key: string; text: string; entry: Record<string, unknown>; contentType: string | undefined }[]; others: string[] }> {
  const all = await worker.connectionLog();
  return { feedback: all.filter((o) => o.key.startsWith("feedback/")), others: all.filter((o) => !o.key.startsWith("feedback/")).map((o) => o.key) };
}

/** The day of the test's clock, and the time to the second, as a feedback's object writes them. */
const day = (): string => time.toISOString().slice(0, 10);
const received = (): string => `${time.toISOString().slice(0, 19)}Z`;

describe("feedback that is taken", () => {
  test("is answered 204 with nothing, and is one object: the text, the email, the device's fields and when it was received; nothing else", async () => {
    const res = await send({ message: "第 3 步一直轉圈。\n用的是 Chrome。", email: "alice@example.com", ...WEB });
    assert.equal(res.status, 204);
    assert.equal(res.body, "");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(res.headers.get("Content-Type"), null);
    const { feedback, others } = await bucket();
    assert.deepEqual(others, [], "nothing else is written: no entry of the connection log");
    assert.equal(feedback.length, 1);
    const [one] = feedback;
    assert.match(one!.key, new RegExp(`^feedback/${day()}/${received().replaceAll(".", "\\.")}-[0-9a-f]{16}\\.json$`));
    assert.equal(one!.contentType, "application/json");
    assert.equal(one!.text, `${JSON.stringify({ received: received(), message: "第 3 步一直轉圈。\n用的是 Chrome。", email: "alice@example.com", device: WEB })}\n`);
  });

  test("holds no IP address, no header, no request ID, and no ID of 32 hexadecimal digits at all", async () => {
    const res = await sendText(JSON.stringify({ message: "看不懂證明紀錄頁", ...WEB }), { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/131.0.0.0", "Referer": "https://test.iamreal.tw/proof-log" } });
    assert.equal(res.status, 204);
    const id = res.headers.get("X-Request-Id");
    assert.match(id ?? "", /^[0-9a-f]{16}$/);
    const [one] = (await bucket()).feedback;
    assert.ok(!one!.text.includes(IP), "no IP address");
    assert.ok(!one!.text.includes(id!) && !one!.key.includes(id!), "not the request ID");
    assert.ok(!/Mozilla|Referer|proof-log/.test(one!.text), "nothing of a header");
    assert.ok(!/[0-9a-f]{32}/.test(one!.key + one!.text), "no ID of 32 hexadecimal digits");
    assert.deepEqual(Object.keys(one!.entry), ["received", "message", "email", "device"]);
    assert.equal(one!.entry.email, null, "no email: null");
  });

  test("the device's fields in spec/counts.md's order, whatever order they came in; the ones not given are not there", async () => {
    await send({ os_version: "18.1", model: "iPhone15,2", app_version: "1.0.3", client: "ios", message: "提醒沒有響" });
    await send({ message: "沒有裝置的欄位" });
    const [a, b] = (await bucket()).feedback.sort((x, y) => String(x.entry.message).localeCompare(String(y.entry.message)));
    const byMessage = new Map([a, b].map((o) => [o!.entry.message, o!.entry.device]));
    assert.deepEqual(JSON.stringify(byMessage.get("提醒沒有響")), JSON.stringify({ client: "ios", os_version: "18.1", app_version: "1.0.3", model: "iPhone15,2" }));
    assert.deepEqual(byMessage.get("沒有裝置的欄位"), {});
  });

  test("a device's field not in its form is dropped, and the rest is taken", async () => {
    for (const [i, [field, value]] of ([
      ["client", "windows-phone"],
      ["browser", "netscape"],
      ["browser_version", "131.0.0.0.1"],
      ["os", "beos"],
      ["os_version", "15.1 beta"],
      ["app_version", "1.0-rc1"],
      ["model", "我的手機"],
      ["model", "x".repeat(33)],
      ["browser", 131],
      ["os_version", null],
    ] as const).entries()) {
      // A network of its own for each: more than the per-IP limit are sent here.
      IP = `203.0.113.${101 + i}`;
      await worker.emptyConnectionLog();
      const res = await send({ message: `${field} 不對`, ...WEB, [field]: value });
      assert.equal(res.status, 204, `${field} ${JSON.stringify(value)}: taken`);
      const [one] = (await bucket()).feedback;
      const want: Record<string, string> = { ...WEB };
      delete want[field];
      assert.deepEqual(one!.entry.device, want, `${field} ${JSON.stringify(value)}: that field dropped, the rest kept`);
    }
  });

  test("4,000 characters are taken, counted as characters, not bytes or UTF-16 units", async () => {
    for (const message of ["字".repeat(4000), "🙂".repeat(4000), "a".repeat(4000)]) {
      assert.equal((await send({ message })).status, 204);
    }
    assert.equal((await bucket()).feedback.length, 3);
  });
});

describe("feedback that is refused whole", () => {
  const refused = async (what: string, res: Answer, status: number, code: string): Promise<void> => {
    assert.equal(res.status, status, `${what}: ${status}`);
    assert.deepEqual(JSON.parse(res.body), { error: code }, `${what}: ${code}`);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.deepEqual((await bucket()).feedback, [], `${what}: nothing kept`);
  };

  test("a text over 4,000 characters, or a body over 32 KiB: 413 too_large", async () => {
    await refused("4,001 characters", await send({ message: "字".repeat(4001) }), 413, "too_large");
    await refused("a body of 32 KiB and one byte", await sendText(JSON.stringify({ message: "a", email: `${"a".repeat(32 * 1024)}@example.com` })), 413, "too_large");
  });

  test("anything that is not a JSON object with a text of its own, and the known members only: 400 malformed", async () => {
    const cases = [
      ["not JSON", "message=hi"],
      ["an array", JSON.stringify([{ message: "hi" }])],
      ["a string", JSON.stringify("hi")],
      ["no text", JSON.stringify({ ...WEB })],
      ["an empty text", JSON.stringify({ message: "" })],
      ["a text of white space", JSON.stringify({ message: " \n\t　" })],
      ["a text that is not a string", JSON.stringify({ message: 42 })],
      ["an email that is not a string", JSON.stringify({ message: "hi", email: 1 })],
      ["an email that is null: left out, or a string", JSON.stringify({ message: "hi", email: null })],
      ["an email without @", JSON.stringify({ message: "hi", email: "alice.example.com" })],
      ["an email with a space", JSON.stringify({ message: "hi", email: "alice @example.com" })],
      ["an email longer than 254", JSON.stringify({ message: "hi", email: `${"a".repeat(250)}@b.co` })],
      ["a member it does not know", JSON.stringify({ message: "hi", subject: "x" })],
      ["a card proof device ID", JSON.stringify({ message: "hi", device_id: "0123456789abcdef0123456789abcdef" })],
      ["an attempt ID", JSON.stringify({ message: "hi", attempt_id: "0123456789abcdef0123456789abcdef" })],
      ["a visit ID", JSON.stringify({ message: "hi", visit_id: "0123456789abcdef0123456789abcdef" })],
      ["a request ID", JSON.stringify({ message: "hi", request_id: "0123456789abcdef" })],
      ["a key twice", '{"message":"hi","message":"again"}'],
      ["not UTF-8", new Uint8Array([0x7b, 0x22, 0x6d, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d])],
    ] as const;
    for (const [i, [what, body]] of cases.entries()) {
      // A network of its own for each: more than the per-IP limit are sent here.
      IP = `192.0.2.${101 + i}`;
      await refused(what, await sendText(body), 400, "malformed");
    }
  });

  test("another method: 405, Allow POST", async () => {
    const res = await worker.fetch("/api/v1/feedback", { headers: { "CF-Connecting-IP": IP } });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("Allow"), "POST");
  });

  test("when the bucket does not take it: 500 internal, and the one line of the live log has nothing of the feedback", async () => {
    await worker.failConnectionLog(true);
    const before = worker.logLines().length;
    const res = await send({ message: "壞掉的時候", email: "alice@example.com", ...WEB });
    assert.equal(res.status, 500);
    assert.deepEqual(JSON.parse(res.body), { error: "internal" });
    const lines = worker.logLines().slice(before).join("\n");
    assert.match(lines, /"endpoint":"\/api\/v1\/feedback"/);
    assert.ok(!/壞掉的時候|alice|chrome/.test(lines), "nothing of the feedback in the live log");
  });
});

describe("how much is kept", () => {
  test("a day holds FEEDBACK_PER_DAY at most, the whole site together: then 503 full_today, until the next day (UTC)", async () => {
    await worker.setSettings({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: proofLog, FEEDBACK_PER_DAY: "2" });
    assert.equal((await send({ message: "1" })).status, 204);
    IP = "198.51.100.200";
    assert.equal((await send({ message: "2" })).status, 204);
    const full = await send({ message: "3" });
    assert.equal(full.status, 503);
    assert.deepEqual(JSON.parse(full.body), { error: "full_today" });
    assert.equal((await bucket()).feedback.length, 2);
    // A feedback of an earlier day does not count towards today's.
    time = new Date(Date.parse(`${day()}T00:00:00Z`) + 24 * 3_600_000);
    await worker.setClock(time);
    assert.equal((await send({ message: "4" })).status, 204);
    assert.equal((await bucket()).feedback.length, 3);
  });

  test("0 keeps none; a setting that is not a number is 500, and nothing is kept", async () => {
    await worker.setSettings({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: proofLog, FEEDBACK_PER_DAY: "0" });
    assert.equal((await send({ message: "hi" })).status, 503);
    for (const set of ["", "-1", "1.5", "01", "10001", "many"]) {
      await worker.setSettings({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: proofLog, FEEDBACK_PER_DAY: set });
      const res = await send({ message: "hi" });
      assert.equal(res.status, 500, `FEEDBACK_PER_DAY ${JSON.stringify(set)}`);
    }
    assert.deepEqual((await bucket()).feedback, []);
  });

  test("wrangler.jsonc's starting value is a number of feedback a day", async () => {
    await worker.setSettings({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: proofLog });
    assert.equal((await send({ message: "hi" })).status, 204);
  });
});

describe("the per-IP limit of feedback", () => {
  test("a class of its own: over it, 429 rate_limited with Retry-After, nothing kept; other classes go on", async () => {
    const limited = await startWorker({ rateLimits: { RATE_FEEDBACK: 2 } });
    try {
      await limited.setClock(time);
      const post = (path: string, body: unknown) => limited.fetch(path, { method: "POST", body: JSON.stringify(body), headers: { "CF-Connecting-IP": "203.0.113.77" } });
      assert.equal((await post("/api/v1/feedback", { message: "1" })).status, 204);
      assert.equal((await post("/api/v1/feedback", { message: "2" })).status, 204);
      const over = await post("/api/v1/feedback", { message: "3" });
      assert.equal(over.status, 429);
      assert.deepEqual(await over.json(), { error: "rate_limited" });
      assert.equal(over.headers.get("Retry-After"), "60");
      assert.equal((await limited.connectionLog()).filter((o) => o.key.startsWith("feedback/")).length, 2);
      assert.equal((await post("/api/v1/counts", { client: "web", event: "page", page: "home", visit_id: "0123456789abcdef0123456789abcdef", browser: "chrome", os: "windows" })).status, 204, "counts are another class");
    } finally {
      await limited.close();
    }
  });
});

describe("the date of the oldest feedback", () => {
  test("is published every hour, and a feedback older than 92 days fails the check from outside", async () => {
    await send({ message: "今天的" });
    await worker.runSchedule();
    const read = async () => JSON.parse(new TextDecoder().decode((await worker.files(FEEDBACK_FILE))[0]!.bytes)) as { checked: string; oldest: string | null };
    assert.equal((await read()).oldest, day());
    const old = new Date(time.getTime() - 100 * 24 * 3_600_000).toISOString();
    await worker.putInConnectionLogBucket(`feedback/${old.slice(0, 10)}/${old.slice(0, 19)}Z-0123456789abcdef.json`, "{}");
    await worker.runSchedule();
    assert.equal((await read()).oldest, old.slice(0, 10));
    assert.ok(worker.logLines().some((l) => l.includes('"event":"feedback_overdue"')), "a line of the live log says so");
    // The check from outside reads the file as the data domain sends it: its line of feedback fails, and says the date.
    const data: Reader = async (path) => {
      const file = (await worker.files(path.slice(1))).find((f) => `/${f.key}` === path);
      return file === undefined ? new Response(null, { status: 404 }) : new Response(new Blob([new Uint8Array(file.bytes)]));
    };
    const site: Reader = (path, headers) => worker.fetch(path, { redirect: "manual", headers: { ...headers } });
    const lines = (await checkFromOutside({ site, data, now: time.getTime(), clearedOn: "2026-11-01", feedback: true })).filter((l) => l.what.includes(FEEDBACK_FILE));
    assert.deepEqual(lines, [{ ok: false, what: `the data domain: ${FEEDBACK_FILE} says the back end looked in the last 2 hours, and no feedback is older than 92 days: the oldest feedback is of ${old.slice(0, 10)}` }]);
  });
});
