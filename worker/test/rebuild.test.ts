// Rebuilding from the proof log (src/rebuild.ts; ADR-0033, "從證明紀錄重建"),
// seen through the Worker's HTTP and the test build's reading of the object
// (test/harness.ts): what the object computes again from the records is what
// it had; a row of the card states that was wrong is right again; the result
// is put in place only if it is the proof log of the last published line; a
// rebuild that breaks off leaves everything as it was and goes on later; an
// object that has nothing reads the proof log from the data bucket.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "./access.ts";
import { darkPicture } from "./face-pictures.ts";
import { WORKER_DIR } from "./build.ts";
import { after, before, describe, test } from "node:test";
import { accountCommitment } from "iamreal-protocol/declaration-code.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { LINES_PER_FILE, proofLogFileName } from "iamreal-protocol/record.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { type Submission, cardState, checkProofLog, day, freshProofLog, mustSubmit, newCard, publishCrl, publishG3, sub, submit, tw, wantError } from "./records.ts";
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";

let worker: TestWorker;
const maintainer = await signingKey("rebuild");
before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  await worker.setAccessCerts(certsOf(maintainer));
});
after(() => worker.close());

/** The date changes in Taiwan, and the object's alarm rings ten seconds into it: the proof log is published. */
async function midnight(date: string): Promise<void> {
  await worker.setClock(tw(date, "00:00:10"));
  await worker.proofLog.runAlarm();
}

/** Writes records until the proof log has `upTo`: each a first card proof of a new card that declares `@alice`, 20 at a time. Returns the cards. */
async function fillTo(root: string, upTo: number): Promise<string[]> {
  const cards: string[] = [];
  for (let count = (await cardState(worker, newCard())).count as number; count < upTo; ) {
    const submissions: Submission[] = [];
    for (let i = 0; i < Math.min(20, upTo - count); i++) submissions.push(await sub(worker, newCard(), root, "threads:alice"));
    for (const answer of await Promise.all(submissions.map((s) => submit(worker, s)))) assert.equal(answer.status, 201, JSON.stringify(answer.body));
    cards.push(...submissions.map((s) => s.scoped_id));
    count += submissions.length;
  }
  return cards;
}

/** Everything a rebuild computes, as the object has it now: the views, the proof log's row, and the states of these cards. */
async function computed(cards: readonly string[]): Promise<unknown> {
  const states: unknown[] = [];
  for (const card of cards) states.push(await cardState(worker, card));
  return { views: await worker.proofLog.views(), proofLog: (await worker.proofLog.stored()).proofLog, states };
}

/** Runs the alarm until the rebuild is no longer running; returns how many steps it took and how it ended. */
async function rebuildToItsEnd(): Promise<{ steps: number; status: string; reason: string | null; records: number }> {
  for (let steps = 1; steps <= 20; steps++) {
    await worker.proofLog.runAlarm();
    const now = (await worker.proofLog.rebuildStatus())!;
    if (now.status !== "running") return { steps, status: now.status, reason: now.reason, records: now.records };
  }
  throw new Error(`the rebuild is still running after 20 steps: ${worker.logLines().filter((l) => l.includes("rebuild")).slice(-3).join(" | ")}`);
}

/**
 * Begins a rebuild whose steps only this test makes: the object sets its alarm a second ahead for a rebuild that is
 * running, and that alarm would make the next step by itself before the test looked at what is there between two.
 */
async function begin(name: string): Promise<boolean> {
  await worker.proofLog.holdAlarm(true);
  return worker.proofLog.beginRebuild(name);
}

const stagedTables = async (): Promise<string[]> => (await worker.proofLog.tables()).filter((name) => name.startsWith("rebuild_") && name !== "rebuild_state");

/** A proof log of a few cards over two dates, published once: first card proofs, a refresh, a switch, a withdrawal, and records after the published line. */
async function smallProofLog(): Promise<{ root: string; cards: string[]; last: Submission }> {
  await freshProofLog(worker);
  const root = await publishG3(worker);
  const [a, b, c] = [newCard(), newCard(), newCard()];
  await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
  await mustSubmit(worker, await sub(worker, b, root, "threads:bob"), "threads first");
  await midnight("2026-11-21");
  await day(worker, 1);
  await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads refresh");
  await mustSubmit(worker, await sub(worker, b, root, "threads:carol"), "threads switch");
  await mustSubmit(worker, await sub(worker, c, root, "threads:dave"), "threads first");
  const last = await sub(worker, c, root);
  await mustSubmit(worker, last, "threads withdraw");
  return { root, cards: [a!, b!, c!], last };
}

describe("a proof log the object keeps whole", () => {
  test("rebuilt, everything computed from the records is what it was; the staged tables are gone; a challenge that was used is still refused as used", async () => {
    const { cards, last } = await smallProofLog();
    const before = await computed(cards);
    assert.equal(await worker.proofLog.rebuildStatus(), null, "no rebuild yet");
    assert.equal(await begin("first"), true);
    assert.deepEqual(await worker.proofLog.rebuildStatus(), { token: "first", status: "running", records: 0, reason: null });
    assert.deepEqual(await rebuildToItsEnd(), { steps: 1, status: "swapped", reason: null, records: 6 });
    assert.deepEqual(await computed(cards), before);
    assert.deepEqual(await stagedTables(), []);
    await checkProofLog(worker);
    // The challenge of the last record was used: submitted again, it is refused as used, as before the rebuild.
    await wantError(worker, last, 400, "challenge_used");
    // The same name again begins nothing; another name does.
    assert.equal(await begin("first"), false);
    assert.equal(await begin("second"), true);
    assert.equal((await rebuildToItsEnd()).status, "swapped");
    assert.deepEqual(await computed(cards), before);
  });

  test("a row of the card states that is wrong is right again after the rebuild, and so is a view that was changed", async () => {
    const { root, cards } = await smallProofLog();
    const before = await computed(cards);
    await worker.proofLog.breakCard(cards[1]!);
    // The broken row is not a state: the back end fails for that card.
    assert.equal((await worker.fetch("/api/v1/card-state", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope_string: "iamreal-test:public:0__________", scoped_id: cards[1] }) })).status, 500);
    assert.equal(await begin("mend"), true);
    assert.equal((await rebuildToItsEnd()).status, "swapped");
    assert.deepEqual(await computed(cards), before);
    // And the proof log goes on from the rebuilt state: the card that was broken makes its next card proof.
    await mustSubmit(worker, await sub(worker, cards[1]!, root, "threads:carol"), "threads refresh");
  });

  test("while a rebuild runs no challenge is issued and no record taken; the pages and card-state answer from the tables as they were", async () => {
    const { root, cards } = await smallProofLog();
    const waiting = await sub(worker, newCard(), root, "threads:erin");
    const before = await computed(cards);
    assert.equal(await begin("busy"), true);
    assert.equal((await worker.fetch("/api/v1/challenges", { method: "POST" })).status, 503);
    await wantError(worker, waiting, 503, "paused");
    assert.deepEqual(await computed(cards), before);
    assert.equal((await worker.fetch(`/p/${cards[0]!.slice(0, 10)}`)).status, 200);
    assert.equal((await rebuildToItsEnd()).status, "swapped");
    // Challenges from before the rebuild are gone (ADR-0033): the holder asks for another.
    await wantError(worker, waiting, 400, "challenge_unknown");
    await mustSubmit(worker, await sub(worker, newCard(), root, "threads:erin"), "threads first");
  });
});

describe("a proof log with full files in the data bucket", () => {
  test("crossing a file boundary and a date: a step for the file and a step for the records the object keeps; broken off between them, everything is as it was and the pages answer; the next alarm goes on, also after the object started again; a row that was wrong is right again", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    const firstDayCount = LINES_PER_FILE - 10;
    const cards = await fillTo(root, firstDayCount);
    await midnight("2026-11-21");
    await day(worker, 1);
    cards.push(...(await fillTo(root, LINES_PER_FILE + 5)));
    // The full file is moved to the bucket by the alarm; the object keeps the five records after it.
    await worker.proofLog.runAlarm();
    assert.deepEqual(await worker.proofLog.kept(), { count: 5, first: LINES_PER_FILE + 1, last: LINES_PER_FILE + 5 });
    const brokenCard = cards[Math.floor(firstDayCount / 2)]!;
    const some = [cards[0]!, brokenCard, cards[firstDayCount - 1]!, cards[firstDayCount]!, cards.at(-1)!];
    const before = await computed(some);
    await worker.proofLog.breakCard(brokenCard);

    assert.equal(await begin("two-steps"), true);
    await worker.proofLog.runAlarm();
    assert.deepEqual(await worker.proofLog.rebuildStatus(), { token: "two-steps", status: "running", records: LINES_PER_FILE, reason: null });
    // Broken off here: the object is stopped. What it answers from has not changed (the broken row is still broken), and the pages answer.
    await worker.proofLog.restart();
    assert.equal((await worker.fetch(`/p/${cards[0]!.slice(0, 10)}`)).status, 200);
    assert.deepEqual((await worker.proofLog.stored()).proofLog, (before as { proofLog: unknown }).proofLog);
    assert.deepEqual(await worker.proofLog.rebuildStatus(), { token: "two-steps", status: "running", records: LINES_PER_FILE, reason: null });
    assert.deepEqual(await rebuildToItsEnd(), { steps: 1, status: "swapped", reason: null, records: LINES_PER_FILE + 5 });
    assert.deepEqual(await computed(some), before);
    assert.deepEqual(await stagedTables(), []);
    await checkProofLog(worker);
  });

  test("a full file of the bucket that was changed: the rebuild is refused with the file's name, and nothing changes; with the file as it was, another rebuild is made", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    const cards = await fillTo(root, LINES_PER_FILE + 2);
    await worker.proofLog.runAlarm();
    const some = [cards[0]!, cards[LINES_PER_FILE - 1]!, cards.at(-1)!];
    const before = await computed(some);
    const key = `proof-log/${proofLogFileName(0)}`;
    const file = (await worker.files("proof-log/")).find((f) => f.key === key)!;
    const changed = new Uint8Array(file.bytes);
    // One digit of the first record's proof.
    changed[changed.length - 20] = changed[changed.length - 20] === 0x41 ? 0x42 : 0x41;
    await worker.putFile(key, changed, file.cacheControl, file.contentType);
    assert.equal(await begin("changed-file"), true);
    const ended = await rebuildToItsEnd();
    assert.equal(ended.status, "refused");
    assert.ok(ended.reason?.includes(key), ended.reason ?? "");
    assert.deepEqual(await computed(some), before);
    assert.deepEqual(await stagedTables(), []);
    // No challenge is held back by a rebuild that is over.
    assert.equal((await worker.fetch("/api/v1/challenges", { method: "POST" })).status, 200);
    await worker.putFile(key, file.bytes, file.cacheControl, file.contentType);
    assert.equal(await begin("file-back"), true);
    assert.equal((await rebuildToItsEnd()).status, "swapped");
    assert.deepEqual(await computed(some), before);
  });

  test("a bucket that does not answer does not end the rebuild: the step is made again a minute later, and the rebuild is put in place", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    const cards = await fillTo(root, LINES_PER_FILE + 2);
    await worker.proofLog.runAlarm();
    const some = [cards[0]!, cards.at(-1)!];
    const before = await computed(some);
    const started = new Date("2026-11-20T13:00:00+08:00");
    await worker.setClock(started);
    await worker.proofLog.setBucketFault({ key: `proof-log/${proofLogFileName(0)}`, how: "get fails" });
    assert.equal(await begin("no-answer"), true);
    await worker.proofLog.runAlarm();
    assert.deepEqual(await worker.proofLog.rebuildStatus(), { token: "no-answer", status: "running", records: 0, reason: null });
    assert.ok(worker.logLines().some((l) => l.includes('"event":"rebuild_step_failed"')));
    // Not again before the minute is over, whatever rings the alarm.
    await worker.proofLog.setBucketFault(null);
    await worker.proofLog.runAlarm();
    assert.equal((await worker.proofLog.rebuildStatus())!.records, 0);
    await worker.setClock(new Date(started.getTime() + 61_000));
    assert.deepEqual(await rebuildToItsEnd(), { steps: 2, status: "swapped", reason: null, records: LINES_PER_FILE + 2 });
    assert.deepEqual(await computed(some), before);
  });

  test("records the object still keeps because the file could not be moved: a step takes one file's worth of them, not the whole backlog", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    // Every move of the first file fails, so the object keeps every record: 900 lines of G3 proofs are about 136 MB, over a Worker's 128 MB.
    await worker.proofLog.setBucketFault({ key: `proof-log/${proofLogFileName(0)}`, how: "put fails" });
    const backlog = 9 * LINES_PER_FILE;
    const cards = await fillTo(root, backlog);
    await worker.proofLog.runAlarm();
    assert.deepEqual(await worker.proofLog.kept(), { count: backlog, first: 1, last: backlog });
    const some = [cards[0]!, cards[LINES_PER_FILE]!, cards.at(-1)!];
    const before = await computed(some);
    await worker.proofLog.setBucketFault(null);

    assert.equal(await begin("backlog"), true);
    await worker.proofLog.runAlarm();
    assert.deepEqual(await worker.proofLog.rebuildStatus(), { token: "backlog", status: "running", records: LINES_PER_FILE, reason: null });
    assert.deepEqual(await rebuildToItsEnd(), { steps: 8, status: "swapped", reason: null, records: backlog });
    assert.deepEqual(await computed(some), before);
    assert.deepEqual(await stagedTables(), []);
  });
});

describe("an object that has nothing", () => {
  /** The settings name another object, new and empty, and the bucket stays as it is: the object's storage is gone, or the proof log was moved (ADR-0033). */
  let objects = 0;
  const emptyObject = (): Promise<void> => worker.switchProofLog({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: `test-rebuilt-${++objects}` });

  test("a missing record referenced by the bucket keeps intake stopped across restart", async () => {
    await smallProofLog();
    const audit = [11, 15].map(seq => JSON.stringify({ date: "2026-11-21", action: "redact", seq, platform: "threads", reason: "law", kind: "first" }) + "\n").join("");
    await worker.putFile("proof-log/redactions.jsonl", audit);
    await emptyObject();
    await begin("missing-originals");
    const status = await rebuildToItsEnd();
    assert.equal(status.status, "refused");
    assert.match(status.reason ?? "", /11, 15/);
    await worker.proofLog.restart();
    assert.equal((await worker.fetch("/api/v1/challenges", { method: "POST" })).status, 503);
  });


  test("publication leaves a redaction with the wrong event kind outside the fingerprint", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    await fillTo(root, 1);
    await midnight("2026-11-21");
    const target = { seq: 1, platform: "threads", reason: "law" };
    const actions = [
      { date: "2026-11-21", action: "redact", ...target, kind: "switch" },
      { date: "2026-11-21", action: "restore", ...target },
    ];
    await worker.putFile("proof-log/redactions.jsonl", actions.map(a => JSON.stringify(a) + "\n").join(""));
    await midnight("2026-11-22");
    const fingerprints = (await worker.files("proof-log/fingerprints.jsonl"))[0]!;
    const latest = JSON.parse(new TextDecoder().decode(fingerprints.bytes).trimEnd().split("\n").at(-1)!);
    assert.deepEqual([latest.date, latest.redactions], ["2026-11-22", 0]);
  });

  test("partly rewritten records keep the empty redaction prefix at midnight", async () => {
    await freshProofLog(worker);
    await fillTo(await publishG3(worker), LINES_PER_FILE);
    await midnight("2026-11-21");
    const key = "proof-log/" + proofLogFileName(0);
    const file = (await worker.files(key))[0]!;
    const records = new TextDecoder().decode(file.bytes).trimEnd().split("\n").map(line => JSON.parse(line));
    for (const i of [0, 2]) {
      const account = records[i].accounts[0];
      records[i].accounts = [{ platform: account.platform, commitment: await accountCommitment(account) }];
    }
    await worker.putFile(key, records.map(record => JSON.stringify(record) + "\n").join(""));
    const history = [1, 2, 3].map(seq => JSON.stringify({ date: "2026-11-21", action: "redact", seq, platform: "threads", reason: "law", kind: "first" }) + "\n");
    await worker.putFile("proof-log/redactions.jsonl", history.join(""));
    await midnight("2026-11-22");
    const fp = (await worker.files("proof-log/fingerprints.jsonl"))[0]!;
    const latest = JSON.parse(new TextDecoder().decode(fp.bytes).trimEnd().split("\n").at(-1)!);
    assert.deepEqual([latest.date, latest.redactions, latest.redactions_hash], ["2026-11-22", 0, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"]);
  });

  test("a bucket with a declared redaction rebuilds its card state and publishes the next day", async (t) => {
    await freshProofLog(worker);
    await worker.setClock(tw("2026-11-16", "12:00:00"));
    const root = await publishCrl(worker, { issuer: "G3", number: 1, thisUpdate: tw("2026-11-16", "05:00:00") });
    const [card] = await fillTo(root, 1);
    await midnight("2026-11-21");
    const files = await worker.files("proof-log/");
    const key = "proof-log/" + proofLogFileName(0);
    const record = JSON.parse(new TextDecoder().decode(files.find(f => f.key === key)!.bytes));
    async function homeCounts() {
      const response = await worker.fetch("/");
      assert.equal(response.status, 200);
      const html = await response.text();
      return [/<b class="number">([0-9,]+)<\/b>/.exec(html)?.[1], /<p class="recent">[^<0-9]*([0-9,]+)/.exec(html)?.[1]];
    }
    await worker.faces.setCategory("animals", "動物", 1, []);
    const face = await worker.faces.listForStudio({
      id: "1".padStart(32, "0"), code: null, name: "黑熊", threads: "alice", designer: "ds-7k2q9fm4",
      ink: "light", shade: true, categories: ["animals"], terms: REVIEW_TERMS_SHA256, picture: await darkPicture(),
    });
    assert.ok(face.came === "listed");
    const uses = async () => (await worker.fetch("/__test/faces/proofs-using-face", { method: "POST", body: face.code })).json();
    await worker.faces.choose(card!, face.code);
    assert.deepEqual(await uses(), [{ shortId: shortId(card!), username: "alice" }]);
    const visibleCounts = await homeCounts();
    assert.deepEqual(visibleCounts, ["1", "1"]);
    const commitment = await accountCommitment(record.accounts[0]);
    record.accounts = [{ platform: "threads", commitment }];
    const history = JSON.stringify({ date: "2026-11-21", action: "redact", seq: 1, platform: "threads", reason: "law", kind: "first" }) + "\n";
    await worker.putFile("proof-log/redactions.jsonl", history);
    const hasGo = spawnSync("go", ["version"]).status === 0;
    async function checkDirectory(date: string, fixed: number, code?: string) {
      const files = await worker.files("proof-log/");
      const fp = files.find(f => f.key === "proof-log/fingerprints.jsonl")!;
      const latest = JSON.parse(new TextDecoder().decode(fp.bytes).trimEnd().split("\n").at(-1)!);
      assert.deepEqual([latest.date, latest.redactions], [date, fixed]);
      await t.test(`Go verifies the directory on ${date}`, () => {
        if (!hasGo && !process.env.CI && !process.env.IAMREAL_SPARTAN_VERIFY) return;
        const parent = join(WORKER_DIR, "test-output");
        mkdirSync(parent, { recursive: true });
        const out = mkdtempSync(join(parent, "redactions-"));
        try {
          for (const file of files) {
            mkdirSync(dirname(join(out, file.key)), { recursive: true });
            writeFileSync(join(out, file.key), file.bytes);
          }
          const run = spawnSync("go", ["test", "-count=1", "-tags", "iamrealtest", "-run", "^TestWorkerDirectory$", "./cmd/iamreal-verify"], {
            cwd: join(WORKER_DIR, ".."), env: { ...process.env, IAMREAL_WORKER_DIRECTORY: join(out, "proof-log") }, encoding: "utf8",
          });
          assert.equal(run.status, 0, run.stdout + run.stderr);
          const result = JSON.parse(readFileSync(join(out, "verify.json"), "utf8"));
          assert.equal(result.valid, code === undefined, JSON.stringify(result));
          assert.equal(result.code, code);
        } finally {
          rmSync(out, { recursive: true, force: true });
        }
      });
    }
    await midnight("2026-11-22");
    await checkDirectory("2026-11-22", 0, "redactions");
    await worker.putFile(key, JSON.stringify(record) + "\n");
    await checkDirectory("2026-11-22", 0);
    await emptyObject();
    assert.equal(await begin("redacted"), true);
    assert.equal((await rebuildToItsEnd()).status, "swapped");
    const state = await cardState(worker, card!);
    assert.deepEqual(state.platforms, { "test-example": { current: null, last_declared: null, switch_count: 0 }, threads: { current: { commitment }, last_declared: { commitment }, switch_count: 0 } });
    await worker.faces.choose(card!, face.code);
    assert.deepEqual(await uses(), []);
    assert.deepEqual(await homeCounts(), visibleCounts);
    const views = await worker.proofLog.views();
    await worker.proofLog.clearViews();
    await worker.proofLog.restart();
    assert.deepEqual(await worker.proofLog.views(), views);
    const page = await worker.fetch("/p/" + shortId(card!));
    assert.equal(page.status, 200);
    const body = await page.text();
    const copy = JSON.parse(readFileSync(join(WORKER_DIR, "../design/copy/card-proof.json"), "utf8"));
    assert.ok(body.includes(copy.display_stop.redacted));
    assert.ok(!body.includes(commitment));
    assert.ok(!body.includes("@alice"));
    await midnight("2026-11-23");
    await checkDirectory("2026-11-23", 1);
    const renewedRoot = await publishCrl(worker, { issuer: "G3", number: 2, thisUpdate: tw("2026-11-23", "00:00:00") });
    const withdrawn = await submit(worker, await sub(worker, card!, renewedRoot));
    assert.equal(withdrawn.status, 201, JSON.stringify(withdrawn.body));
    assert.deepEqual(withdrawn.body.kinds, [{ platform: "threads", kind: "withdraw", commitment, account_cards: null }]);
    const afterWithdrawal = await cardState(worker, card!);
    assert.equal(afterWithdrawal.count, 2);
    assert.deepEqual((afterWithdrawal.platforms as Record<string, unknown>).threads, { current: null, last_declared: { commitment }, switch_count: 0 });
    await mustSubmit(worker, await sub(worker, card!, renewedRoot, "threads:bob"), "threads switch");
    const afterSwitch = await cardState(worker, card!);
    assert.equal(afterSwitch.count, 3);
    assert.deepEqual((afterSwitch.platforms as Record<string, unknown>).threads, { current: "bob", last_declared: "bob", switch_count: 1 });

  });

  test("rebuilt from the data bucket alone, it is the object that published it: the states, the views, the count and the fingerprint, the records of the last file, the full files, the published lines; it then takes records and publishes the next date", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    const cards = await fillTo(root, LINES_PER_FILE + 3);
    // A refresh and a switch among them, so that the states are not all alike.
    await midnight("2026-11-21");
    await day(worker, 1);
    await mustSubmit(worker, await sub(worker, cards[0]!, root, "threads:alice"), "threads refresh");
    await mustSubmit(worker, await sub(worker, cards[1]!, root, "threads:bob"), "threads switch");
    await midnight("2026-11-22");
    await day(worker, 2);
    const some = [cards[0]!, cards[1]!, cards[LINES_PER_FILE - 1]!, cards.at(-1)!];
    const before = await computed(some);
    const stored = await worker.proofLog.stored();
    const kept = await worker.proofLog.kept();
    const published = await (await worker.fetch("/api/v1/fingerprint")).json();
    assert.equal(stored.proofLog.count, LINES_PER_FILE + 5);

    await emptyObject();
    assert.equal((await worker.proofLog.stored()).proofLog.count, 0, "the new object has no record");
    assert.equal(await begin("from-bucket"), true);
    assert.deepEqual(await rebuildToItsEnd(), { steps: 2, status: "swapped", reason: null, records: LINES_PER_FILE + 5 });
    assert.deepEqual(await computed(some), before);
    assert.deepEqual(await worker.proofLog.stored(), stored);
    assert.deepEqual(await worker.proofLog.kept(), kept);
    assert.deepEqual(await (await worker.fetch("/api/v1/fingerprint")).json(), published);
    assert.deepEqual(await stagedTables(), []);
    await checkProofLog(worker);
    // Which CRLs are the newest is not computed from the proof log: the new object learns it from the mirror's next round, and takes no record before.
    await wantError(worker, await sub(worker, cards[2]!, root, "threads:alice"), 503, "crl_stale");
    // (The round ends as failed here, the fake MOICA having no CRL of the other issuer key; it has told the object by then, as in `publishCrl`.)
    await worker.runSchedule();
    // It goes on as the proof log's object: a record, and the next date's line after the two it found.
    await mustSubmit(worker, await sub(worker, cards[2]!, root, "threads:alice"), "threads refresh");
    await midnight("2026-11-23");
    const lines = new TextDecoder().decode((await worker.files("proof-log/")).find((f) => f.key === "proof-log/fingerprints.jsonl")!.bytes).split("\n").filter((l) => l !== "");
    assert.equal(lines.length, 3);
    assert.equal((JSON.parse(lines[2]!) as { count: number }).count, LINES_PER_FILE + 6);
  });

  test("a log file of the bucket that is not the proof log of the fingerprint file's last line: refused with the reason, and the object stays empty", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    await fillTo(root, 6);
    await midnight("2026-11-21");
    const key = `proof-log/${proofLogFileName(0)}`;
    const file = (await worker.files("proof-log/")).find((f) => f.key === key)!;
    const lines = new TextDecoder().decode(file.bytes).split("\n").filter((l) => l !== "");
    // The file without its last record: every line is a record, and it is not the six records the line of the fingerprint file is of.
    await worker.putFile(key, `${lines.slice(0, 5).join("\n")}\n`, file.cacheControl, file.contentType);
    await emptyObject();
    assert.equal(await begin("short"), true);
    let ended = await rebuildToItsEnd();
    assert.equal(ended.status, "refused");
    assert.match(ended.reason ?? "", /has 5 records, fewer than the 6 of the last line of the fingerprint file/);
    assert.equal((await worker.proofLog.stored()).proofLog.count, 0);
    // Two records in the other order: six well-formed lines, but record 5 is not at its place.
    await worker.putFile(key, `${[...lines.slice(0, 4), lines[5], lines[4]].join("\n")}\n`, file.cacheControl, file.contentType);
    assert.equal(await begin("swapped-lines"), true);
    ended = await rebuildToItsEnd();
    assert.equal(ended.status, "refused");
    assert.match(ended.reason ?? "", /record 5 is not a well-formed line of the proof log/);
    assert.equal((await worker.proofLog.stored()).proofLog.count, 0);
    assert.deepEqual(await stagedTables(), []);
    // With the file as it was published, the object is rebuilt.
    await worker.putFile(key, file.bytes, file.cacheControl, file.contentType);
    assert.equal(await begin("as-published"), true);
    assert.deepEqual(await rebuildToItsEnd(), { steps: 1, status: "swapped", reason: null, records: 6 });
  });
});

describe("after the swap", () => {
  test("the card state file of the last published date is written again from the states at that line's count, also when a row was wrong when it was first written and records came after the line", async () => {
    const { cards } = await smallProofLog();
    const key = "proof-log/card-state/2026-11-21.jsonl";
    const published = (await worker.files("proof-log/")).find((f) => f.key === key)!;
    // The file in the bucket is changed behind the object's back: the rebuild writes the one of the line again.
    await worker.putFile(key, "not the card state file\n", published.cacheControl, published.contentType);
    await worker.proofLog.breakCard(cards[0]!);
    assert.equal(await begin("card-state-file"), true);
    assert.equal((await rebuildToItsEnd()).status, "swapped");
    const again = (await worker.files("proof-log/")).find((f) => f.key === key)!;
    // The states after the line's 2 records, not after all 6: two cards, as first published.
    assert.deepEqual(new TextDecoder().decode(again.bytes), new TextDecoder().decode(published.bytes));
    assert.equal(new TextDecoder().decode(again.bytes).split("\n").filter((l) => l !== "").length, 2);
    assert.deepEqual((await worker.proofLog.tables()).filter((name) => name.startsWith("rebuilt_") || name === "cards_copy"), []);
  });

  test("a proof log paused because its states were computed by another version of the record rules takes card proofs again once it is rebuilt", async () => {
    const { root, cards } = await smallProofLog();
    const before = await computed(cards);
    await worker.proofLog.setStoredRulesVersion("another");
    await worker.proofLog.restart();
    assert.equal((await worker.fetch("/api/v1/challenges", { method: "POST" })).status, 503);
    assert.equal(await begin("new-rules"), true);
    assert.equal((await rebuildToItsEnd()).status, "swapped");
    assert.deepEqual(await computed(cards), before);
    await mustSubmit(worker, await sub(worker, cards[0]!, root, "threads:alice"), "threads refresh");
    // And it stays so when the object starts again: the version it stores is the build's.
    await worker.proofLog.restart();
    assert.equal((await worker.fetch("/api/v1/challenges", { method: "POST" })).status, 200);
  });
});

describe("what the review of the rebuild found", () => {
  const cardStateRows = async (date: string): Promise<number | null> => {
    const file = (await worker.files("proof-log/")).find((f) => f.key === `proof-log/card-state/${date}.jsonl`);
    return file === undefined ? null : new TextDecoder().decode(file.bytes).split("\n").filter((l) => l !== "").length;
  };
  const fingerprintLines = async (): Promise<number> => {
    const file = (await worker.files("proof-log/")).find((f) => f.key === "proof-log/fingerprints.jsonl");
    return file === undefined ? 0 : new TextDecoder().decode(file.bytes).split("\n").filter((l) => l !== "").length;
  };

  test("a last published line of no records: the card state file written again is of no card, whatever was recorded since", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    await midnight("2026-11-21");
    await day(worker, 1);
    assert.equal(await cardStateRows("2026-11-21"), 0);
    await fillTo(root, 2);
    await worker.putFile("proof-log/card-state/2026-11-21.jsonl", "lost\n", "public, max-age=60", "application/x-ndjson");
    assert.equal(await begin("line-of-none"), true);
    assert.deepEqual(await rebuildToItsEnd(), { steps: 1, status: "swapped", reason: null, records: 2 });
    assert.equal(await cardStateRows("2026-11-21"), 0);
  });

  test("the card state file could not be written after the swap: the swap stands, and the file is written a minute later, also by an object that started again in between", async () => {
    const { cards } = await smallProofLog();
    const before = await computed(cards);
    const key = "proof-log/card-state/2026-11-21.jsonl";
    await worker.putFile(key, "lost\n", "public, max-age=60", "application/x-ndjson");
    const started = new Date("2026-11-22T00:01:00+08:00");
    await worker.setClock(started);
    await worker.proofLog.setBucketFault({ key, how: "put fails" });
    assert.equal(await begin("file-later"), true);
    await worker.proofLog.runAlarm();
    assert.deepEqual(await worker.proofLog.rebuildStatus(), { token: "file-later", status: "swapped", records: 6, reason: null });
    assert.deepEqual(await computed(cards), before);
    assert.equal(await cardStateRows("2026-11-21"), 1, "still the lost file");
    assert.deepEqual(await worker.files("proof-log/card-state/2026-11-22.jsonl"), [], "the next publication waits for the post-swap snapshot");
    assert.ok(worker.logLines().some((l) => l.includes('"event":"rebuild_card_state_file_not_written"')));
    await worker.proofLog.setBucketFault(null);
    await worker.proofLog.restart();
    await worker.setClock(new Date(started.getTime() + 61_000));
    await worker.proofLog.runAlarm();
    assert.equal(await cardStateRows("2026-11-21"), 2);
    assert.deepEqual((await worker.proofLog.tables()).filter((name) => name.startsWith("rebuilt_") || name === "cards_copy"), []);
  });

  test("the date changes while a rebuild runs: the proof log is not published from the tables that are about to be replaced, and is once the rebuild is over", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    await fillTo(root, LINES_PER_FILE + 2);
    await worker.proofLog.runAlarm();
    await midnight("2026-11-21");
    assert.equal(await fingerprintLines(), 1);
    assert.equal(await begin("over-midnight"), true);
    await worker.proofLog.runAlarm();
    assert.equal((await worker.proofLog.rebuildStatus())!.status, "running");
    // Midnight, between the rebuild's two steps: the alarm makes the second step, and no line of the new date before it.
    await worker.setClock(tw("2026-11-22", "00:00:10"));
    assert.equal(await fingerprintLines(), 1);
    await worker.proofLog.runAlarm();
    assert.equal((await worker.proofLog.rebuildStatus())!.status, "swapped");
    await worker.proofLog.runAlarm();
    assert.equal(await fingerprintLines(), 2);
    assert.equal(await cardStateRows("2026-11-22"), LINES_PER_FILE + 2);
  });

  test("an empty object and a bucket with log files but no fingerprint file: there is nothing to compare them with, and nothing is put in place", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    await fillTo(root, 3);
    await midnight("2026-11-21");
    await worker.deleteFile("proof-log/fingerprints.jsonl");
    await worker.switchProofLog({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: "test-rebuilt-no-lines" });
    assert.equal(await begin("no-lines"), true);
    const ended = await rebuildToItsEnd();
    assert.equal(ended.status, "refused");
    assert.match(ended.reason ?? "", /log files and no line of the fingerprint file/);
    assert.equal((await worker.proofLog.stored()).proofLog.count, 0);
  });
});

describe("the maintainer asks for a rebuild by a setting (REBUILD_PROOF_LOG)", () => {
  const status = async (): Promise<unknown> => (await worker.fetch("/api/v1/rebuild")).json();
  /** The settings as the dashboard has them after a change, and the object started again with them, as a new version of the Worker starts it. */
  const set = async (name: string, more: { CARD_PROOFS_PAUSED?: string; REBUILD_PROOF_LOG?: string }): Promise<void> => {
    await worker.setSettings({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: name, ...more });
    await worker.proofLog.restart();
  };

  test("only while card proofs are stopped: with the name alone nothing begins; stopped, the object begins when it starts, once for the name; GET /api/v1/rebuild says how far it is and how it ended; afterwards card proofs stay stopped until the maintainer takes them again", async () => {
    const name = await freshProofLog(worker);
    // The rebuild's steps are this test's to make (`begin`, above, says why).
    await worker.proofLog.holdAlarm(true);
    const root = await publishG3(worker);
    const cards = await fillTo(root, 4);
    const before = await computed(cards);
    assert.deepEqual(await status(), { name: null, status: null, records: 0, reason: null });

    // The name without the stop: nothing begins, and one line says why.
    await set(name, { REBUILD_PROOF_LOG: "2026-11-27-1" });
    assert.deepEqual(await status(), { name: null, status: null, records: 0, reason: null });
    assert.ok(worker.logLines().some((l) => l.includes('"event":"rebuild_not_begun"') && l.includes("card proofs are not stopped")));
    await mustSubmit(worker, await sub(worker, newCard(), root, "threads:alice"), "threads first");
    const five = await computed(cards);
    assert.notDeepEqual(five, before);

    // Stopped, with the name: begun as the object starts, and the alarm makes its steps.
    await set(name, { CARD_PROOFS_PAUSED: "true", REBUILD_PROOF_LOG: "2026-11-27-1" });
    assert.deepEqual(await status(), { name: "2026-11-27-1", status: "running", records: 0, reason: null });
    assert.equal((await rebuildToItsEnd()).status, "swapped");
    assert.deepEqual(await status(), { name: "2026-11-27-1", status: "swapped", records: 5, reason: null });
    assert.deepEqual(await computed(cards), five);
    // The object starts again with the same name, as it does whenever it has had nothing to do: no second rebuild.
    await worker.proofLog.restart();
    assert.deepEqual(await status(), { name: "2026-11-27-1", status: "swapped", records: 5, reason: null });
    assert.equal(await worker.proofLog.alarmInMs() === null || (await worker.proofLog.rebuildStatus())!.status === "swapped", true);
    // Card proofs stay stopped: the rebuild does not take them again.
    assert.equal((await worker.fetch("/api/v1/challenges", { method: "POST" })).status, 503);
    // Another name while stopped is another rebuild.
    await set(name, { CARD_PROOFS_PAUSED: "true", REBUILD_PROOF_LOG: "2026-11-27-2" });
    assert.deepEqual(await status(), { name: "2026-11-27-2", status: "running", records: 0, reason: null });
    assert.equal((await rebuildToItsEnd()).status, "swapped");
    // The maintainer takes card proofs again, the name left as it is: nothing is rebuilt, and a record is written.
    await set(name, { CARD_PROOFS_PAUSED: "false", REBUILD_PROOF_LOG: "2026-11-27-2" });
    assert.deepEqual(await status(), { name: "2026-11-27-2", status: "swapped", records: 5, reason: null });
    await mustSubmit(worker, await sub(worker, newCard(), root, "threads:alice"), "threads first");
  });

  test("a value that is not a name is a mistake made on the dashboard: nothing answers rather than guess", async () => {
    const name = await freshProofLog(worker);
    for (const bad of ["a name with spaces", "x".repeat(41), "名字"]) {
      await worker.setSettings({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: name, REBUILD_PROOF_LOG: bad });
      assert.equal((await worker.fetch("/api/v1/config")).status, 500, bad);
    }
    await worker.setSettings({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: name, REBUILD_PROOF_LOG: "" });
    assert.equal((await worker.fetch("/api/v1/config")).status, 200);
  });
});

test("a rebuild from the bucket reports unmatched dated keys and preserves their bytes", async () => {
  await freshProofLog(worker);
  await worker.proofLog.holdAlarm(true);
  const [card] = await fillTo(await publishG3(worker), 1);
  await midnight("2026-11-21");
  const keys = ["proof-log/card-state/2026-11-20.jsonl", "summary/2026-11-01.jsonl", "summary/2026-11-20.jsonl"];
  for (const key of keys) await worker.putFile(key, "unverified snapshot\n");
  await worker.switchProofLog({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: "test-unmatched-dates" });
  await worker.proofLog.setBucketFault({ key: "summary/2026-11-21.jsonl", how: "put fails" });
  await begin("unmatched-dates");
  await rebuildToItsEnd();
  const status = await (await worker.fetch("/api/v1/rebuild")).json() as { unmatched_files?: unknown };
  assert.deepEqual(status.unmatched_files, keys.map(key => ({ key, date: key.slice(-16, -6) })));
  for (const key of keys) assert.equal(new TextDecoder().decode((await worker.files(key))[0]!.bytes), "unverified snapshot\n");
  const jwt = await accessJwt(maintainer, maintainerClaims(tw("2026-11-21", "00:00:00")));
  const origin = "https://" + ADMIN.host;
  const post = (step: string, confirmation = "") => worker.fetch(origin + "/admin/redactions/" + step, {
    method: "POST", headers: { Origin: origin, "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ scoped_id: card!, username: "alice", reason: "law", confirmation }).toString(),
  });
  const preview = await (await post("preview")).text();
  const confirmation = /name="confirmation" value="([a-f0-9]{64})"/.exec(preview)![1]!;
  await worker.proofLog.setBucketFault(null);
  const response = await post("confirm", confirmation);
  assert.equal(response.status, 200, await response.text());
  const latest = (await worker.files("summary/latest.jsonl"))[0]!;
  assert.ok(!new TextDecoder().decode(latest.bytes).includes('"alice"'));
  for (const key of keys) assert.equal(new TextDecoder().decode((await worker.files(key))[0]!.bytes), "unverified snapshot\n");
  await midnight("2026-11-22");
  assert.deepEqual(await worker.files("summary/2026-11-01.jsonl"), [], "later publications resume the usual seven-date retention");
  assert.equal(new TextDecoder().decode((await worker.files(keys[0]!))[0]!.bytes), "unverified snapshot\n");
});

test("a dated file whose date has its fingerprint line by the time the list is shown is not listed: the swap and the date change in one round", async () => {
  const origin = "https://" + ADMIN.host;
  const listed = async () => {
    const shown = await worker.fetch(origin + "/admin/redactions", { headers: { "Cf-Access-Jwt-Assertion": await accessJwt(maintainer, maintainerClaims(tw("2026-11-22", "00:00:00"))) } });
    const page = await shown.text();
    assert.equal(shown.status, 200, page);
    return { api: ((await (await worker.fetch("/api/v1/rebuild")).json()) as { unmatched_files?: unknown }).unmatched_files, page };
  };
  const stale = ["proof-log/card-state/2026-11-20.jsonl", "summary/2026-11-20.jsonl"];
  const dayOfSwap = ["proof-log/card-state/2026-11-22.jsonl", "summary/2026-11-22.jsonl"];
  const cases = [
    { name: "a date without its line stays listed", planted: [...stale, ...dayOfSwap], stillListed: stale },
    { name: "every date has its line, no list", planted: dayOfSwap, stillListed: [] },
  ];
  for (const [i, { name, planted, stillListed }] of cases.entries()) {
    await freshProofLog(worker);
    await worker.proofLog.holdAlarm(true);
    await fillTo(await publishG3(worker), 1);
    await midnight("2026-11-21");
    for (const key of planted) await worker.putFile(key, "unverified snapshot\n");
    await worker.switchProofLog({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: `test-unmatched-${i}` });
    await worker.setClock(tw("2026-11-22", "00:00:10"));
    await begin(`unmatched-then-published-${i}`);
    assert.equal((await rebuildToItsEnd()).status, "swapped", name);
    const fingerprints = new TextDecoder().decode((await worker.files("proof-log/fingerprints.jsonl"))[0]!.bytes);
    assert.ok(fingerprints.includes('"date":"2026-11-22"'), `${name}: the date changed in the round that swapped`);
    const { api, page } = await listed();
    assert.deepEqual(api, stillListed.length ? stillListed.map(key => ({ key, date: "2026-11-20" })) : undefined, name);
    assert.deepEqual(page.match(/(?<=<code>)[^<]*\.jsonl(?=<\/code>)/g) ?? [], stillListed, name);
    // Showing the list leaves the files as they are.
    for (const key of stale.filter(key => planted.includes(key))) assert.equal(new TextDecoder().decode((await worker.files(key))[0]!.bytes), "unverified snapshot\n", key);
  }
});

test("a rebuild keeps the pending action of the second full shard until the swap", async () => {
  await freshProofLog(worker);
  await worker.proofLog.holdAlarm(true);
  const root = await publishG3(worker);
  await fillTo(root, LINES_PER_FILE);
  await worker.proofLog.runAlarm();
  const card = newCard();
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
  await fillTo(root, 2 * LINES_PER_FILE);
  const origin = "https://" + ADMIN.host;
  const jwt = await accessJwt(maintainer, maintainerClaims(tw("2026-11-20", "12:00:00")));
  const post = (step: string, confirmation = "") => worker.fetch(origin + "/admin/redactions/" + step, {
    method: "POST", headers: { Origin: origin, "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ scoped_id: card, username: "alice", reason: "law", confirmation }).toString(),
  });
  const preview = await post("preview");
  const html = await preview.text();
  assert.equal(preview.status, 200, html);
  const confirmation = /name="confirmation" value="([a-f0-9]{64})"/.exec(html)![1]!;
  const result = await post("confirm", confirmation);
  assert.equal(result.status, 200, await result.text());
  await begin("pending-second-shard");
  await worker.proofLog.runAlarm();
  assert.equal((await worker.proofLog.rebuildStatus())?.status, "running");
  assert.deepEqual(await worker.files("proof-log/redactions.jsonl"), []);
  assert.equal((await rebuildToItsEnd()).status, "swapped");
  await worker.proofLog.runAlarm();
  const [audit] = await worker.files("proof-log/redactions.jsonl");
  assert.equal(JSON.parse(new TextDecoder().decode(audit!.bytes)).seq, LINES_PER_FILE + 1);
});
