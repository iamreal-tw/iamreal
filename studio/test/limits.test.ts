// The studio's limits (issue #767; ADR-0026, the third layer): the per-IP
// classes of the studio's own, and the day's limits of mails of a code, to
// one email, from one network and in all. And what is kept for them, and
// for how long: the sweep of the accounts' object.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { minuteWithRoom } from "../../worker/test/harness.ts";
import { ORIGIN, type TestStudio, startStudio } from "./harness.ts";

const START = new Date(Date.UTC(2026, 11, 1, 3, 4, 5, 678));
const DAY = 24 * 3_600_000;

let studio: TestStudio;
let tests = 0;
let time = START;

before(async () => {
  studio = await startStudio({ rateLimits: { RATE_STUDIO: 12, RATE_STUDIO_CODES: 3 } });
});
after(() => studio.close());

beforeEach(async () => {
  tests++;
  time = new Date(START.getTime() + tests * 40 * DAY);
  await studio.setClock(time);
  await studio.setSettings({});
  await studio.failMail(false);
  await studio.empty();
  await studio.mails();
});

/** An address no other test of this file uses: `n` is the test's own number for it. */
const ip = (n: number): string => `198.51.${tests}.${n}`;

const get = (path: string, from: string | null): Promise<Response> => studio.fetch(path, { headers: { ...(from !== null && { "CF-Connecting-IP": from }) } });
const post = (path: string, fields: Record<string, string>, from: string | null): Promise<Response> =>
  studio.fetch(path, {
    method: "POST",
    headers: { ...(from !== null && { "CF-Connecting-IP": from }), "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", Origin: ORIGIN },
    body: new URLSearchParams(fields).toString(),
  });
const askCode = (email: string, from: string | null): Promise<Response> => post("/login", { email }, from);

describe("the per-IP limits", () => {
  // These bindings count by workerd's real clock. Wait after the shared setup, which sets the studio's test clock.
  beforeEach(minuteWithRoom);

  test("the studio's requests: over the limit, the page of too many requests, 429 with Retry-After", async () => {
    for (let i = 0; i < 12; i++) assert.equal((await get("/login", ip(1))).status, 200, `request ${i + 1}`);
    const res = await get("/login", ip(1));
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("Retry-After"), "60");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.ok((await res.text()).includes("這個網路送出的請求太多，請過一分鐘再試。"));
    assert.equal((await get("/studio.css", ip(1))).status, 429, "every path counts");
    assert.equal((await get("/login", ip(2))).status, 200, "another network is not stopped");
    assert.equal((await get("/login", null)).status, 200, "a request without an address is not counted");
  });

  test("an IPv6 address is counted by its /64", async () => {
    const net = `2001:db8:${tests}:1`;
    for (let i = 0; i < 12; i++) assert.equal((await get("/login", `${net}::${i + 1}`)).status, 200);
    assert.equal((await get("/login", `${net}:ffff::1`)).status, 429);
    assert.equal((await get("/login", `2001:db8:${tests}:2::1`)).status, 200);
  });

  test("asking for a code and trying one are a class of their own, with a smaller limit", async () => {
    for (let i = 0; i < 3; i++) assert.equal((await askCode(`a${i}@example.com`, ip(1))).status, 200);
    const res = await askCode("a3@example.com", ip(1));
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("Retry-After"), "60");
    assert.equal((await post("/login/code", { email: "a0@example.com", code: "000000" }, ip(1))).status, 429, "trying a code is the same class");
    assert.equal((await post("/signup", { email: "a4@example.com", name: "A", link: "@a" }, ip(1))).status, 429, "signing up too");
    assert.equal((await get("/login", ip(1))).status, 200, "the pages are not stopped by it");
    assert.equal((await studio.mails()).length, 3, "nothing was mailed for a request that was turned away");
  });

  test("a request another site sent is refused before it is counted as one for a code", async () => {
    for (let i = 0; i < 5; i++) assert.equal((await studio.fetch("/login", { method: "POST", headers: { "CF-Connecting-IP": ip(1), "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "cross-site" }, body: "email=a@example.com" })).status, 403);
    assert.equal((await askCode("a@example.com", ip(1))).status, 200);
  });
});

describe("the day's limits of mails of a code", () => {
  const LIMITS = { CODES_PER_EMAIL_PER_DAY: "2", CODES_PER_NETWORK_PER_DAY: "3", CODES_PER_DAY: "5" };
  const limited = async (res: Response): Promise<void> => {
    assert.equal(res.status, 429);
    assert.ok((await res.text()).includes('<p class="problem" role="alert">今天寄出的驗證碼已達上限，請明天再試。</p>'));
  };

  test("to one email: whichever network asks, and whether the email has an account or not", async () => {
    await studio.setSettings(LIMITS);
    assert.equal((await askCode("alice@example.com", ip(1))).status, 200);
    assert.equal((await askCode("Alice@Example.com", ip(2))).status, 200, "the same email in another spelling");
    await limited(await askCode("alice@example.com", ip(3)));
    await limited(await post("/signup", { email: "alice@example.com", name: "Alice", link: "@alice" }, ip(4)));
    assert.equal((await askCode("bob@example.com", ip(3))).status, 200, "another email is not stopped");
    assert.equal((await studio.mails()).length, 3);
  });

  test("from one network: whichever email it asks for", async () => {
    // Under the per-IP class of a minute (3 here), so that it is the day's limit that stops the third.
    await studio.setSettings({ ...LIMITS, CODES_PER_NETWORK_PER_DAY: "2" });
    const net = `2001:db8:${tests}:9`;
    assert.equal((await askCode("a0@example.com", `${net}::1`)).status, 200);
    assert.equal((await askCode("a1@example.com", `${net}::2`)).status, 200, "another address of the same /64");
    await limited(await askCode("a2@example.com", `${net}::3`));
    assert.equal((await askCode("a2@example.com", ip(1))).status, 200, "another network is not stopped");
    assert.equal((await studio.mails()).length, 3);
  });

  test("a network's day is over its limit: nothing is mailed, nothing counted against the email", async () => {
    await studio.setSettings({ ...LIMITS, CODES_PER_NETWORK_PER_DAY: "1" });
    assert.equal((await askCode("a@example.com", ip(1))).status, 200);
    await limited(await askCode("b@example.com", ip(1)));
    await limited(await askCode("b@example.com", ip(1)));
    assert.equal((await askCode("b@example.com", ip(2))).status, 200);
    assert.equal((await askCode("b@example.com", ip(3))).status, 200, "the two that were turned away did not count against the email's two");
    assert.equal((await studio.mails()).length, 3);
  });

  test("in all: the whole studio's, whoever asks", async () => {
    await studio.setSettings(LIMITS);
    for (let i = 0; i < 5; i++) assert.equal((await askCode(`a${i}@example.com`, ip(i + 1))).status, 200);
    await limited(await askCode("a5@example.com", ip(6)));
    await limited(await askCode("a6@example.com", null));
    assert.equal((await studio.mails()).length, 5);
  });

  test("asked at once: no more is mailed than the limit", async () => {
    await studio.setSettings(LIMITS);
    const asked = await Promise.all(Array.from({ length: 3 }, (_, i) => askCode("alice@example.com", ip(i + 1))));
    assert.deepEqual(asked.map((r) => r.status).sort(), [200, 200, 429]);
    assert.equal((await studio.mails()).length, 2);
  });

  test("a mail that could not be sent is counted all the same", async () => {
    await studio.setSettings(LIMITS);
    await studio.failMail(true);
    assert.equal((await askCode("alice@example.com", ip(1))).status, 503);
    assert.equal((await askCode("alice@example.com", ip(2))).status, 503);
    await studio.failMail(false);
    await limited(await askCode("alice@example.com", ip(3)));
  });

  test("the next day, by Taiwan's clock, the counts start again", async () => {
    await studio.setSettings(LIMITS);
    // Midnight in Taiwan is 16:00 UTC of the day before.
    const day = new Date(Date.UTC(time.getUTCFullYear(), time.getUTCMonth(), time.getUTCDate(), 16));
    await studio.setClock(new Date(day.getTime() + DAY - 1));
    assert.equal((await askCode("alice@example.com", ip(1))).status, 200);
    assert.equal((await askCode("alice@example.com", ip(1))).status, 200);
    await limited(await askCode("alice@example.com", ip(1)));
    await studio.setClock(new Date(day.getTime() + DAY));
    assert.equal((await askCode("alice@example.com", ip(2))).status, 200);
    const { sends } = await studio.stored();
    assert.ok(sends.every((s) => s.day === new Date(day.getTime() + DAY + 8 * 3_600_000).toISOString().slice(0, 10)), "no count of an earlier day is kept");
  });

  test("the counts are kept under hashes: no email and no address is in them", async () => {
    assert.equal((await askCode("alice@example.com", "203.0.113.77")).status, 200);
    const { sends } = await studio.stored();
    assert.deepEqual(sends.map((s) => String(s.key).replace(/:[0-9a-f]{64}$/, ":<hash>")).sort(), ["all", "email:<hash>", "network:<hash>"]);
    assert.ok(!JSON.stringify(sends).includes("alice") && !JSON.stringify(sends).includes("203.0.113"));
    assert.ok(!studio.logLines().some((l) => l.includes("203.0.113.77")), "no address in the live log");
  });

  test("a setting that is not a number: 500, and nothing is mailed", async () => {
    await studio.setSettings({ CODES_PER_DAY: "many" });
    assert.equal((await get("/login", ip(1))).status, 500);
    assert.equal((await askCode("alice@example.com", ip(1))).status, 500);
    assert.deepEqual(await studio.mails(), []);
  });
});

describe("what is kept, and for how long", () => {
  const signUp = async (email: string): Promise<string> => {
    assert.equal((await post("/signup", { email, name: "Alice", link: "@alice" }, null)).status, 200);
    const code = /驗證碼是 ([0-9]{6})，/.exec((await studio.mails())[0]!.text)![1]!;
    const res = await post("/login/code", { email, name: "Alice", link: "@alice", code }, null);
    assert.equal(res.status, 303);
    return /=([A-Za-z0-9_-]{43});/.exec(res.headers.get("Set-Cookie")!)![1]!;
  };
  const later = async (ms: number): Promise<void> => {
    time = new Date(time.getTime() + ms);
    await studio.setClock(time);
  };

  test("the sweep deletes a code that ran out, a session that ran out and an earlier day's counts", async () => {
    await signUp("alice@example.com");
    await askCode("alice@example.com", ip(1));
    const before = await studio.stored();
    assert.equal(before.codes.length, 1);
    assert.equal(before.sessions.length, 1);
    await later(10 * 60_000);
    await studio.sweep();
    assert.deepEqual((await studio.stored()).codes, []);
    await later(30 * DAY - 10 * 60_000 - 1);
    await studio.sweep();
    const kept = await studio.stored();
    assert.equal(kept.sessions.length, 1, "a millisecond before 30 days");
    assert.deepEqual(kept.sends, []);
  });

  test("an account that was not approved is deleted 30 days after it was made, with its sessions", async () => {
    const token = await signUp("alice@example.com");
    await later(30 * DAY - 1);
    await studio.sweep();
    assert.equal((await studio.stored()).accounts.length, 1, "a millisecond before 30 days");
    await later(1);
    await studio.sweep();
    const kept = await studio.stored();
    assert.deepEqual(kept.accounts, []);
    assert.deepEqual(kept.sessions, []);
    const res = await studio.fetch("/", { headers: { Cookie: `__Host-studio-session=${token}` } });
    assert.equal(res.status, 303);
    assert.ok(!JSON.stringify(kept).includes("alice"), "nothing of the email is left");
  });
});
