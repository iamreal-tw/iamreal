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
import { type TestWorker, minuteWithRoom, startWorker } from "./harness.ts";
import { FEEDBACK_FILE, checkFromOutside } from "./outside-check.ts";
import type { Reader } from "./site-check.ts";
import { START, freshProofLog } from "./records.ts";
import { assertSameBytes } from "./same-bytes.ts";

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
async function bucket(): Promise<{ feedback: { key: string; text: string; bytes: Uint8Array; entry: Record<string, unknown>; contentType: string | undefined }[]; others: string[] }> {
  const all = await worker.connectionLog();
  return { feedback: all.filter((o) => o.key.startsWith("feedback/")), others: all.filter((o) => !o.key.startsWith("feedback/")).map((o) => o.key) };
}

/** The day of the test's clock, and the time to the second, as a feedback's object writes them. */
const day = (): string => time.toISOString().slice(0, 10);
const received = (): string => `${time.toISOString().slice(0, 19)}Z`;

describe("feedback that is taken", () => {
  test("is kept without the characters that cannot be seen, and measured without them", async () => {
    assert.equal((await send({ message: `第 3 步\u200b一直\u{e0068}\u{e0069}轉圈。\r\n\t用的是\u202e Chrome。`, ...WEB })).status, 204);
    assert.deepEqual((await bucket()).feedback.map((o) => o.entry.message), ["第 3 步一直轉圈。\n\t用的是 Chrome。"]);
    assert.equal((await send({ message: "字".repeat(4000) + "\u200b".repeat(100) })).status, 204);
    assert.ok((await bucket()).feedback.some((o) => o.entry.message === "字".repeat(4000)));
  });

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
    await send({ os_version: "18.1", model: "iPhone15,2", app_build: "1000042", app_version: "1.0.3", client: "ios", message: "提醒沒有響" });
    await send({ message: "沒有裝置的欄位" });
    const [a, b] = (await bucket()).feedback.sort((x, y) => String(x.entry.message).localeCompare(String(y.entry.message)));
    const byMessage = new Map([a, b].map((o) => [o!.entry.message, o!.entry.device]));
    assert.deepEqual(JSON.stringify(byMessage.get("提醒沒有響")), JSON.stringify({ client: "ios", os_version: "18.1", app_version: "1.0.3", app_build: "1000042", model: "iPhone15,2" }));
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
      // The same as device-core's (prover/tests/c_count.rs): the format is docs/api/feedback.md's, "A build number".
      ["app_build", "12345678"],
      ["app_build", "1.0"],
      ["app_build", ""],
      ["app_build", "-1"],
      ["app_build", "1e6"],
      ["app_build", " 1"],
      ["app_build", "１２"],
      ["app_build", 1000042],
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
      ["an email with a zero width space", JSON.stringify({ message: "hi", email: "alice@exam\u200bple.com" })],
      ["an email with a variation selector", JSON.stringify({ message: "hi", email: "alice\ufe01@example.com" })],
      ["an email with a tag character", JSON.stringify({ message: "hi", email: "alice\u{e0061}@example.com" })],
      ["a text of characters that cannot be seen", JSON.stringify({ message: "\u200b\u{e0068}\u{e0069}\n\ufeff" })],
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

/** The first bytes of a PNG and a JPEG: what the back end reads a screenshot's type by. */
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_HEAD = [0xff, 0xd8, 0xff];
/** A file of `length` bytes that begins as `head` does. */
const fileOf = (head: readonly number[], length: number, fill = 0x41): Uint8Array => {
  const bytes = new Uint8Array(length).fill(fill);
  bytes.set(head);
  return bytes;
};
const png = (length = 300): Uint8Array => fileOf(PNG_HEAD, length, 0x01);
const jpeg = (length = 400): Uint8Array => fileOf(JPEG_HEAD, length, 0x02);

/** One part of a form: a name, and a text or a file (bytes, its type and a file name). */
type Part = readonly [string, string | { readonly bytes: Uint8Array; readonly type: string; readonly filename?: string }];
/** A feedback with screenshots, as a page or an app sends one (docs/api/feedback.md): `multipart/form-data`. */
async function sendForm(parts: readonly Part[]): Promise<Answer> {
  const form = new FormData();
  for (const [name, value] of parts) {
    if (typeof value === "string") form.append(name, value);
    else form.append(name, new Blob([value.bytes as BlobPart], { type: value.type }), value.filename ?? "screenshot");
  }
  const encoded = new Response(form);
  return sendText(new Uint8Array(await encoded.arrayBuffer()), { headers: { "Content-Type": encoded.headers.get("Content-Type")! } });
}
const feedbackPart = (feedback: unknown): Part => ["feedback", JSON.stringify(feedback)];
const shot = (bytes: Uint8Array, type: string, filename?: string): Part => ["screenshot", { bytes, type, ...(filename !== undefined && { filename }) }];

describe("feedback with screenshots", () => {
  test("is one object as without them, and one object for each screenshot under its own key, of the type its first bytes are, in the order sent", async () => {
    const a = png();
    const b = jpeg();
    const res = await sendForm([feedbackPart({ message: "第 3 步的畫面", email: "alice@example.com", ...WEB }), shot(a, "image/png", "我的截圖.png"), shot(b, "image/jpeg")]);
    assert.equal(res.status, 204, res.body);
    assert.equal(res.body, "");
    const { feedback, others } = await bucket();
    assert.deepEqual(others, []);
    const [one, ...shots] = feedback;
    const name = /^feedback\/\d{4}-\d{2}-\d{2}\/(.+)\.json$/.exec(one!.key)?.[1];
    assert.ok(name !== undefined, one!.key);
    assert.equal(one!.text, `${JSON.stringify({ received: received(), message: "第 3 步的畫面", email: "alice@example.com", device: WEB })}\n`);
    assert.deepEqual(
      shots.map((o) => [o.key, o.contentType]),
      [
        [`feedback/${day()}/${name}/screenshot-1.png`, "image/png"],
        [`feedback/${day()}/${name}/screenshot-2.jpg`, "image/jpeg"],
      ],
    );
    for (const [o, sent] of [[shots[0], a], [shots[1], b]] as const) assertSameBytes(o?.bytes, sent, o?.key);
    assert.ok(!shots.some((o) => o.key.includes("我的截圖")), "not the file's name");
  });

  test("three are taken, of 1 MiB (1,048,576 bytes) each at most; a form with none is a feedback without screenshots", async () => {
    assert.equal((await sendForm([feedbackPart({ message: "三張" }), shot(png(1_048_576), "image/png"), shot(jpeg(1_048_576), "image/jpeg"), shot(png(), "image/png")])).status, 204);
    IP = "198.51.100.201";
    assert.equal((await sendForm([feedbackPart({ message: "沒有截圖" })])).status, 204);
    const keys = (await bucket()).feedback.map((o) => o.key);
    assert.equal(keys.filter((k) => k.endsWith(".json")).length, 2);
    assert.equal(keys.filter((k) => /\/screenshot-[123]\.(png|jpg)$/.test(k)).length, 3);
  });
});

describe("feedback with screenshots that is refused whole", () => {
  const refused = async (what: string, res: Answer, status: number, code: string): Promise<void> => {
    assert.equal(res.status, status, `${what}: ${status} ${res.body}`);
    assert.deepEqual(JSON.parse(res.body), { error: code }, `${what}: ${code}`);
    assert.deepEqual((await bucket()).feedback, [], `${what}: nothing kept, neither the feedback nor any screenshot`);
  };

  test("a screenshot over 1 MiB, or a body over what a feedback and three of them take: 413 too_large", async () => {
    await refused("a screenshot of 1 MiB and one byte", await sendForm([feedbackPart({ message: "hi" }), shot(png(), "image/png"), shot(jpeg(1_048_577), "image/jpeg")]), 413, "too_large");
    IP = "198.51.100.202";
    await refused("a text over 4,000 characters", await sendForm([feedbackPart({ message: "字".repeat(4001) }), shot(png(), "image/png")]), 413, "too_large");
    IP = "198.51.100.203";
    const big = new Uint8Array(4 * 1024 * 1024).fill(0x41);
    await refused("a body of 4 MiB", await sendText(big, { headers: { "Content-Type": "multipart/form-data; boundary=x" } }), 413, "too_large");
  });

  test("four screenshots, one that is not a PNG or a JPEG by its first bytes, or a form not as docs/api/feedback.md has it: 400 malformed", async () => {
    const html = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");
    const cases: readonly (readonly [string, readonly Part[]])[] = [
      ["four screenshots", [feedbackPart({ message: "hi" }), shot(png(), "image/png"), shot(png(), "image/png"), shot(png(), "image/png"), shot(png(), "image/png")]],
      ["an HTML file named .png, said to be image/png", [feedbackPart({ message: "hi" }), shot(html, "image/png", "screenshot.png")]],
      ["a GIF", [feedbackPart({ message: "hi" }), shot(fileOf([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 100), "image/gif")]],
      ["a JPEG said to be image/png", [feedbackPart({ message: "hi" }), shot(jpeg(), "image/png")]],
      ["a PNG said to be image/webp", [feedbackPart({ message: "hi" }), shot(png(), "image/webp")]],
      ["an empty file", [feedbackPart({ message: "hi" }), shot(new Uint8Array(0), "image/png")]],
      ["no feedback part", [shot(png(), "image/png")]],
      ["the feedback part twice", [feedbackPart({ message: "hi" }), feedbackPart({ message: "again" })]],
      ["the feedback part as a file", [["feedback", { bytes: new TextEncoder().encode(JSON.stringify({ message: "hi" })), type: "application/json" }]]],
      ["a screenshot part that is text", [feedbackPart({ message: "hi" }), ["screenshot", "iVBORw0KGgo="]]],
      ["a part it does not know", [feedbackPart({ message: "hi" }), ["attachment", { bytes: png(), type: "image/png" }]]],
      ["a feedback with a card proof device ID", [feedbackPart({ message: "hi", device_id: "0123456789abcdef0123456789abcdef" }), shot(png(), "image/png")]],
      ["a feedback that is not JSON", [["feedback", "message=hi"], shot(png(), "image/png")]],
    ];
    for (const [i, [what, parts]] of cases.entries()) {
      IP = `192.0.2.${150 + i}`;
      await refused(what, await sendForm(parts), 400, "malformed");
    }
    IP = "192.0.2.199";
    await refused("a body that is not a form", await sendText("not a form", { headers: { "Content-Type": "multipart/form-data; boundary=x" } }), 400, "malformed");
  });

  test("when the bucket does not take the feedback, or one of its screenshots: 500 internal, and no feedback is kept", async () => {
    for (const fails of [true, "images"] as const) {
      await worker.failConnectionLog(fails);
      const res = await sendForm([feedbackPart({ message: "壞掉的時候" }), shot(png(), "image/png"), shot(jpeg(), "image/jpeg")]);
      assert.equal(res.status, 500, `${fails}`);
      assert.deepEqual(JSON.parse(res.body), { error: "internal" });
      await worker.failConnectionLog(false);
      assert.deepEqual((await bucket()).feedback, [], `${fails}: nothing of it is left`);
    }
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
      await minuteWithRoom();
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
