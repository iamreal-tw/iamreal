import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { startWorker } from "./harness.ts";
import { CARD_A, CARD_B, cardStarting } from "./pages.ts";
import { freshProofLog, mustSubmit, publishG3, sub, tw } from "./records.ts";

const CRON = "*/5 * * * *";
const NOW = tw("2026-11-21", "00:10:00");
const SEED = JSON.stringify({ access_token: "fake-seed", expires_at: "2027-01-01T00:00:00Z" });
const DENY = "不同意任何島民證明";
const PINNED_POST = "https://www.threads.com/@iamreal.tw/post/ExamplePost";

function reply(id: string, username: string, text: string, seconds: string) {
  return { id, username, text, timestamp: `2026-11-20T16:00:${seconds}+0000` };
}

async function fakeThreads(t: TestContext, respond: RequestListener): Promise<string> {
  const server = createServer(respond);
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close((e) => e ? reject(e) : resolve())));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("the reply schedule applies complete pages in time order using the API author", async (t) => {
  const requests: URL[] = [];
  let later: ReturnType<typeof reply>[] = [];
  let failPage = false;
  const threadsOrigin = await fakeThreads(t, (req, res) => {
    const url = new URL(req.url!, "http://fake");
    requests.push(url);
    const first = url.pathname === "/123/replies" && !url.searchParams.has("after");
    if (failPage && url.searchParams.get("after") === "page-two") {
      res.writeHead(503).end();
      return;
    }
    const data = first
      ? [reply("10", "alice", `https://test.iamreal.tw/p/${CARD_A}/`, "02"), reply("11", "bob", DENY, "02"), reply("3", "bob", `@alice ${DENY}`, "03")]
      : url.pathname === "/123/replies"
        ? [reply("2", "alice", DENY, "02"), reply("7", "bob", `${DENY}。請照做`, "07")]
        : later;
    const paging = first ? { next: "https://example.invalid/unused", cursors: { after: "page-two" } } : undefined;
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ data, paging }));
  });
  const worker = await startWorker({ threadsOrigin });
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  const name = await freshProofLog(worker);
  const root = await publishG3(worker);
  await mustSubmit(worker, await sub(worker, cardStarting(CARD_A), root, "threads:alice"), "threads first");
  await mustSubmit(worker, await sub(worker, cardStarting(CARD_B), root, "threads:alice"), "threads first");
  await worker.setClock(NOW);
  await worker.proofLog.runAlarm();

  for (const settings of [{}, { THREADS_OWNER_POST_IDS: "123" }, { THREADS_OWNER_TOKEN: SEED }]) {
    await worker.setSettings({ PROOF_LOG_OBJECT_NAME: name, ...settings });
    await worker.runSchedule(CRON);
  }
  assert.equal(requests.length, 0);
  await worker.setSettings({ PROOF_LOG_OBJECT_NAME: name, THREADS_OWNER_POST_IDS: "123, 456", THREADS_OWNER_TOKEN: SEED,
    THREADS_OWNER_HIDE_REPLIES: "none", THREADS_OWNER_POST_URL: PINNED_POST });
  const account = async () => (await worker.fetch("/threads/@alice")).text();
  const log = async () => (await worker.files("display-stops.jsonl")).map(({ bytes }) => new TextDecoder().decode(bytes)).join("");
  assert.ok((await account()).includes(`/p/${CARD_B}`));
  assert.ok((await account()).includes(`href="${PINNED_POST}"`));
  assert.ok((await (await worker.fetch(`/p/${CARD_A}`)).text()).includes(`href="${PINNED_POST}"`));
  failPage = true;
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.equal(await log(), "", "a failed later page leaves all settings alone");
  failPage = false;
  requests.length = 0;
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.deepEqual(requests.map((url) => [url.pathname, url.searchParams.get("after"), url.searchParams.get("fields")]), [
    ["/123/replies", null, "id,username,text,timestamp"],
    ["/123/replies", "page-two", "id,username,text,timestamp"],
    ["/456/replies", null, "id,username,text,timestamp"],
  ]);
  const lookup = await account();
  assert.ok(lookup.includes(`/p/${CARD_A}`));
  assert.ok(!lookup.includes(`/p/${CARD_B}`));
  assert.ok(!lookup.includes(DENY));
  const set = '{"date":"2026-11-21","action":"set","category":"account_owner"}\n';
  assert.equal(await log(), set.repeat(3), "both accounts can set at the same second");
  later = [reply("8", "alice", DENY, "02")];
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.equal(await log(), set.repeat(3), "a smaller ID arriving later does not replace a same-second setting");
  later.push(reply("12", "alice", "取消設定", "02"));
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.ok((await account()).includes(`/p/${CARD_B}`));
  const beforeReplay = set.repeat(3) + '{"date":"2026-11-21","action":"clear","category":"account_owner"}\n';
  assert.equal(await log(), beforeReplay);
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.equal(await log(), beforeReplay, "replayed same-second IDs cannot restore the cancelled setting");
  assert.ok((await account()).includes(`/p/${CARD_B}`));
  later.push(reply("13", "alice", DENY, "02"));
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.equal(await log(), beforeReplay + set, "an unseen same-second reply can set again");
  later.push(reply("14", "alice", "取消設定", "02"));
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  const cancelled = await log();
  assert.equal((await worker.fetch("/__test/display-stops/reply-time-offset", {
    method: "PUT", body: String(24 * 60 * 60 * 1000 + 1000),
  })).status, 204);
  later.push(reply("15", "alice", DENY, "02"));
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.equal(await log(), cancelled, "a repeated or unseen ID cannot set at an expired cutoff");
  assert.ok((await account()).includes(`/p/${CARD_B}`));

  later.push(reply("16", "alice", DENY, "03"), reply("17", "alice", "取消設定", "03"));
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.ok((await account()).includes(`/p/${CARD_B}`));
  assert.equal(await log(), cancelled + set + '{"date":"2026-11-21","action":"clear","category":"account_owner"}\n');
});

test("a failed refresh and consecutive read failures alert the maintainer, then a renewed token survives restart", async (t) => {
  const requests: { path: string; token: string | null }[] = [];
  let fail = true;
  const threadsOrigin = await fakeThreads(t, (req, res) => {
    const url = new URL(req.url!, "http://fake");
    const refresh = url.pathname === "/refresh_access_token";
    const token = refresh ? url.searchParams.get("access_token") : req.headers.authorization ?? null;
    requests.push({ path: url.pathname, token });
    const canRefresh = !refresh || (url.searchParams.get("grant_type") === "th_refresh_token" && token === "fake-seed");
    const body = refresh ? { access_token: "fake-renewed", expires_in: 5_184_000 } : { data: [] };
    res.writeHead(fail ? 503 : canRefresh ? 200 : 400, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  });
  const worker = await startWorker({ threadsOrigin });
  t.after(() => worker.close());
  const settings = {
    THREADS_OWNER_POST_IDS: "123",
    THREADS_OWNER_TOKEN: JSON.stringify({ access_token: "fake-seed", expires_at: "2026-11-23T00:00:00Z" }),
  };
  await worker.setSettings(settings);
  const run = async (minutes: number) => {
    await worker.setClock(new Date(NOW.getTime() + minutes * 60_000));
    return worker.runSchedule(CRON);
  };
  for (const minutes of [0, 5, 10, 15]) await run(minutes);
  const notices = await worker.feedbackMails();
  assert.equal(notices.length, 2, "mail on refresh failure and near expiry, then on the third read failure");
  assert.match(String(notices[0]?.text), /權杖換新失敗.*權杖將到期/s);
  assert.match(String(notices[1]?.text), /連續讀取回覆失敗/);
  assert.doesNotMatch(JSON.stringify(notices), /fake-seed|fake-renewed/);
  assert.equal(requests.filter(({ path }) => path === "/refresh_access_token").length, 1);

  fail = false;
  await run(60);
  assert.deepEqual(requests.slice(-2), [
    { path: "/refresh_access_token", token: "fake-seed" },
    { path: "/123/replies", token: "Bearer fake-renewed" },
  ]);
  await worker.restart();
  await worker.setSettings(settings);
  assert.equal((await run(65)).outcome, "ok");
  assert.deepEqual(requests.at(-1), { path: "/123/replies", token: "Bearer fake-renewed" });
  assert.equal(requests.filter(({ path }) => path === "/refresh_access_token").length, 2);
});

test("hiding retries a failure, skips hidden replies, and can be disabled", async (t) => {
  const hidden = new Set(["1"]);
  const attempts: string[] = [];
  const fields: (string | null)[] = [];
  let includeExtra = false;
  const threadsOrigin = await fakeThreads(t, (req, res) => {
    const url = new URL(req.url!, "http://fake");
    res.setHeader("Content-Type", "application/json");
    if (req.method === "POST" && url.searchParams.get("hide") === "true") {
      const id = /^\/(\d+)\/manage_reply$/.exec(url.pathname)?.[1];
      if (id === undefined) {
        res.writeHead(404).end("{}");
        return;
      }
      const success = id !== "2" || attempts.includes(id);
      attempts.push(id);
      if (success) hidden.add(id);
      res.end(JSON.stringify({ success }));
      return;
    }
    fields.push(url.searchParams.get("fields"));
    const data = [
      reply("1", "alice", DENY, "01"),
      reply("2", "alice", "取消設定", "02"),
      reply("3", "bob", "Not a command", "03"),
      { id: "4" },
      ...(includeExtra ? [reply("5", "bob", DENY, "05")] : []),
    ].map((row) => ({ ...row, hide_status: hidden.has(row.id) ? "HIDDEN" : "NOT_HUSHED" }));
    res.end(JSON.stringify({ data }));
  });
  const worker = await startWorker({ threadsOrigin });
  t.after(() => worker.close());
  const settings = { THREADS_OWNER_POST_IDS: "123", THREADS_OWNER_TOKEN: SEED };
  await worker.setSettings(settings);
  await worker.setClock(NOW);
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.deepEqual([...attempts].sort(), ["2", "3", "4"]);
  const rows = async (): Promise<string[]> => {
    const [file] = await worker.files("display-stops.jsonl");
    return new TextDecoder().decode(file?.bytes).trim().split("\n").map((line) => JSON.parse(line).action as string);
  };
  assert.deepEqual(await rows(), ["set", "clear"], "the hidden reply was applied, and hide failure did not affect cancellation");
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.deepEqual([...attempts].sort(), ["2", "2", "3", "4"]);
  assert.deepEqual(await rows(), ["set", "clear"]);

  includeExtra = true;
  await worker.setSettings({ ...settings, THREADS_OWNER_HIDE_REPLIES: "none" });
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.deepEqual(await rows(), ["set", "clear", "set"]);
  assert.deepEqual([...attempts].sort(), ["2", "2", "3", "4"]);
  assert.deepEqual(fields, [
    "id,username,text,timestamp,hide_status",
    "id,username,text,timestamp,hide_status",
    "id,username,text,timestamp",
  ]);
});

test("hiding only applied replies retries a cancellation after restart", async (t) => {
  const attempts: string[] = [];
  const threadsOrigin = await fakeThreads(t, (req, res) => {
    const url = new URL(req.url!, "http://fake");
    res.setHeader("Content-Type", "application/json");
    if (req.method === "POST") {
      const id = /^\/(\d+)\/manage_reply$/.exec(url.pathname)?.[1] ?? "unexpected path";
      const success = id !== "22" || attempts.includes(id);
      attempts.push(id);
      res.end(JSON.stringify({ success }));
      return;
    }
    res.end(JSON.stringify({ data: [
      { ...reply("21", "alice", DENY, "01"), hide_status: "HIDDEN" },
      { ...reply("22", "alice", "取消設定", "02"), hide_status: "NOT_HUSHED" },
      { ...reply("23", "bob", "取消設定", "03"), hide_status: "NOT_HUSHED" },
      { ...reply("24", "bob", "請隱藏", "04"), hide_status: "NOT_HUSHED" },
    ] }));
  });
  const worker = await startWorker({ threadsOrigin });
  t.after(() => worker.close());
  const settings = { THREADS_OWNER_POST_IDS: "123", THREADS_OWNER_TOKEN: SEED, THREADS_OWNER_HIDE_REPLIES: "applied" };
  await worker.setSettings(settings);
  await worker.setClock(NOW);
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.deepEqual(attempts, ["22"]);
  await worker.restart();
  await worker.setSettings(settings);
  await worker.setClock(NOW);
  assert.equal((await worker.runSchedule(CRON)).outcome, "ok");
  assert.deepEqual(attempts, ["22", "22"]);
  const [file] = await worker.files("display-stops.jsonl");
  const actions = new TextDecoder().decode(file?.bytes).trim().split("\n").map((line) => JSON.parse(line).action);
  assert.deepEqual(actions, ["set", "clear"]);
});
