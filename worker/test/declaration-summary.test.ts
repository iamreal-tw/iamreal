// The declaration summary (spec/declaration-summary.md) the daily publication
// writes beside the log directory, seen through the files of the simulated R2
// bucket (test/harness.ts): `summary/<date>.jsonl` and `summary/latest.jsonl`,
// written after the line of the date, of the line's count; a summary that
// cannot be written does not hold the line up; the summaries of dates before
// the last 7 are deleted.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { parseDay } from "iamreal-protocol/date.ts";
import { type SummaryCard, declarationSummaryWriter } from "iamreal-protocol/declaration-summary.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "./access.ts";
import { type StoredFile, type TestWorker, startWorker } from "./harness.ts";
import { PROOF_LOG_FILE_TYPE, day, freshProofLog, mustSubmit, newCard, publishG3, sub, tw } from "./records.ts";

let worker: TestWorker;
before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
});
after(() => worker.close());

/** The `Cache-Control` of everything the daily publication writes (ADR-0027). */
const MINUTE = "public, max-age=60";
const LATEST = "latest.jsonl";
const FINGERPRINTS = "proof-log/fingerprints.jsonl";
const text = (file: StoredFile | undefined): string => new TextDecoder().decode(file!.bytes);

/** The files under `summary/`, by their name there. */
async function summaries(): Promise<Map<string, StoredFile>> {
  return new Map((await worker.files("summary/")).map((f) => [f.key.slice("summary/".length), f]));
}

/** The clock shows `time` of `date` in Taiwan, and the object's alarm rings. */
async function alarmAt(date: string, time: string): Promise<void> {
  await worker.setClock(tw(date, time));
  await worker.proofLog.runAlarm();
}

/** The lines of a file. */
const linesOf = (file: StoredFile | undefined): string[] => text(file).split("\n").slice(0, -1);

/** The number of cards the card state file of a date has: the cards with a valid record among the line's records. */
async function cardsOfDate(date: string): Promise<number> {
  return linesOf((await worker.files("proof-log/card-state/")).find((f) => f.key === `proof-log/card-state/${date}.jsonl`)).length;
}

const d = (s: string): number => parseDay(s)!;
/** A row of the test log's summary, by hand: spans are [username, from, to]. */
function row(scopedId: string, first: string, last: string, accounts: Record<string, [string, string, string | null][]>, counts: Record<string, number>): string {
  const card: SummaryCard = {
    scopedId,
    first: d(first),
    switchCount: new Map(Object.entries(counts)),
    lastCardProof: d(last),
    accounts: new Map(Object.entries(accounts).map(([p, spans]) => [p, spans.map(([username, from, to]) => ({ username, from: d(from), to: to === null ? null : d(to) }))])),
  };
  return declarationSummaryWriter("test")(card);
}

/** Starts the proof log's object on START's date: nothing is published on the date an object first runs. */
async function wake(): Promise<void> {
  assert.equal((await worker.fetch("/api/v1/fingerprint")).status, 200);
}

const notPublished = (): number => worker.logLines().filter((l) => l.includes('"proof_log_not_published"')).length;
const notWritten = (): number => worker.logLines().filter((l) => l.includes('"summary_not_written"')).length;

/** The fingerprint file. */
async function fingerprints(): Promise<StoredFile | undefined> {
  return (await worker.files("proof-log/")).find((f) => f.key === FINGERPRINTS);
}

describe("the declaration summary of each date", () => {
  test("every card with a valid record, in the order of its first one; the newest under its own name; as many rows as the card state file", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    const [a, b, c] = [newCard(), newCard(), newCard()];
    await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
    await mustSubmit(worker, await sub(worker, b, root, "test-example:bob-example", "threads:bob"), "test-example first, threads first");
    await mustSubmit(worker, await sub(worker, a, root, "threads:carol"), "threads switch");
    assert.deepEqual([...(await summaries()).keys()], [], "nothing is published before the date changes");

    await alarmAt("2026-11-21", "00:00:00");
    let files = await summaries();
    assert.deepEqual([...files.keys()], ["2026-11-21.jsonl", LATEST]);
    assert.equal(
      text(files.get("2026-11-21.jsonl")),
      row(a, "2026-11-20", "2026-11-20", { threads: [["alice", "2026-11-20", "2026-11-20"], ["carol", "2026-11-20", null]] }, { threads: 1 }) +
        row(b, "2026-11-20", "2026-11-20", { "test-example": [["bob-example", "2026-11-20", null]], threads: [["bob", "2026-11-20", null]] }, { "test-example": 0, threads: 0 }),
    );
    assert.equal(text(files.get(LATEST)), text(files.get("2026-11-21.jsonl")));
    assert.equal(linesOf(files.get(LATEST)).length, await cardsOfDate("2026-11-21"));
    for (const file of files.values()) assert.deepEqual([file.cacheControl, file.contentType], [MINUTE, PROOF_LOG_FILE_TYPE], file.key);

    // Records of the next date: a switch back, a new card, and a withdrawal by leaving an account out.
    await day(worker, 1);
    await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads switch");
    await mustSubmit(worker, await sub(worker, c, root, "threads:alice"), "threads first");
    await mustSubmit(worker, await sub(worker, b, root, "test-example:bob-example"), "test-example refresh, threads withdraw");
    const first = files;
    await worker.proofLog.runAlarm();
    assert.deepEqual(await summaries(), first, "nothing is published again on the same date");

    await alarmAt("2026-11-22", "00:00:05");
    files = await summaries();
    assert.deepEqual([...files.keys()], ["2026-11-21.jsonl", "2026-11-22.jsonl", LATEST]);
    assert.equal(
      text(files.get("2026-11-22.jsonl")),
      row(a, "2026-11-20", "2026-11-21", { threads: [["alice", "2026-11-20", "2026-11-20"], ["carol", "2026-11-20", "2026-11-21"], ["alice", "2026-11-21", null]] }, { threads: 2 }) +
        row(b, "2026-11-20", "2026-11-21", { "test-example": [["bob-example", "2026-11-20", null]], threads: [["bob", "2026-11-20", "2026-11-21"]] }, { "test-example": 0, threads: 0 }) +
        row(c, "2026-11-21", "2026-11-21", { threads: [["alice", "2026-11-21", null]] }, { threads: 0 }),
    );
    assert.equal(text(files.get(LATEST)), text(files.get("2026-11-22.jsonl")));
    assert.deepEqual(files.get("2026-11-21.jsonl"), first.get("2026-11-21.jsonl"), "the summary of the day before stays");
    assert.equal(linesOf(files.get(LATEST)).length, await cardsOfDate("2026-11-22"));
    assert.equal(notPublished(), 0);
  });

  test("redaction and restoration change names only, even when identical spans hide different switch counts", async () => {
    await freshProofLog(worker, { dailyLimit: "4" });
    const root = await publishG3(worker);
    const [same, different] = [newCard(), newCard()];
    const openings: { seq: number; history: number; salt: string }[] = [];
    for (const card of [same, different]) {
      await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
      await mustSubmit(worker, await sub(worker, card, root), "threads withdraw");
      const next = await sub(worker, card, root, card === same ? "threads:alice" : "threads:bob");
      const { seq } = await mustSubmit(worker, next, card === same ? "threads refresh" : "threads switch");
      if (card === different) openings.push({ seq, history: 1, salt: next.accounts[0]!.salt });
    }
    await alarmAt("2026-11-21", "00:00:00");
    await day(worker, 1);
    for (const card of [same, different]) await mustSubmit(worker, await sub(worker, card, root, "threads:carol"), "threads switch");
    await alarmAt("2026-11-22", "00:00:00");

    const check = async (alice: string | null, bob: string | null) => {
      const files = await summaries();
      const rows = (file: string) => linesOf(files.get(file)).map(line => JSON.parse(line));
      const earlier = rows("2026-11-21.jsonl");
      const latest = rows(LATEST);
      assert.equal(text(files.get(LATEST)), text(files.get("2026-11-22.jsonl")));
      for (const [i, second] of [alice, bob].entries()) {
        const spans = [
          { username: alice, from: "2026-11-20", to: "2026-11-20" },
          { username: second, from: "2026-11-20", to: null },
        ];
        assert.deepEqual(earlier[i].accounts.threads, spans);
        assert.deepEqual(earlier[i].switch_count, { threads: i });
        assert.deepEqual(latest[i].accounts.threads, [
          spans[0], { ...spans[1], to: "2026-11-21" }, { username: "carol", from: "2026-11-21", to: null },
        ]);
        assert.deepEqual(latest[i].switch_count, { threads: i + 1 });
      }
    };
    const key = await signingKey("summary-redaction");
    await worker.setAccessCerts(certsOf(key));
    const origin = "https://" + ADMIN.host;
    const jwt = await accessJwt(key, maintainerClaims(tw("2026-11-22", "00:00:00")));
    const post = async (step: string, scoped_id: string, username: string, extra: Record<string, string> = {}) => {
      const response = await worker.fetch(origin + "/admin/redactions/" + step, {
        method: "POST", headers: { Origin: origin, "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ scoped_id, username, reason: "law", ...extra }).toString(),
      });
      const body = await response.text();
      assert.equal(response.status, 200, body);
      return body;
    };
    const redact = async (card: string, username: string) => {
      const preview = await post("preview", card, username);
      const confirmation = /name="confirmation" value="([a-f0-9]{64})"/.exec(preview)![1]!;
      await post("confirm", card, username, { confirmation });
    };
    await check("alice", "bob");
    await redact(same, "alice");
    await redact(different, "alice");
    await check(null, "bob");
    await redact(different, "bob");
    await check(null, null);
    await post("restore", different, "bob", { reason: "error", openings: JSON.stringify(openings) });
    await check(null, "bob");
  });

  test("a proof log without a record: the empty file, under both names", async () => {
    await freshProofLog(worker);
    await wake();
    await alarmAt("2026-11-21", "00:00:00");
    const files = await summaries();
    assert.deepEqual([...files.keys()], ["2026-11-21.jsonl", LATEST]);
    for (const file of files.values()) assert.equal(file.bytes.length, 0, file.key);
  });

  test("of one moment: a record written while the summary is being written is not in it", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    const [a, late] = [newCard(), newCard()];
    await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
    await worker.setClock(tw("2026-11-20", "23:59:00"));
    const lateRecord = await sub(worker, late, root, "threads:alice");
    const switched = await sub(worker, a, root, "threads:bob");

    await worker.proofLog.setBucketFault({ key: "summary/2026-11-21.jsonl", how: "put waits" });
    await worker.setClock(tw("2026-11-21", "00:00:00"));
    const publishing = worker.proofLog.runAlarm();
    await worker.proofLog.untilWriteWaits();
    assert.deepEqual([...(await summaries()).keys()], [], "the publication is still writing the summary");
    // A record of a card in the summary, and one of a new card.
    await mustSubmit(worker, switched, "threads switch");
    await mustSubmit(worker, lateRecord, "threads first");
    await worker.proofLog.setBucketFault(null);
    await publishing;

    const files = await summaries();
    const expected = row(a, "2026-11-20", "2026-11-20", { threads: [["alice", "2026-11-20", null]] }, { threads: 0 });
    assert.equal(text(files.get("2026-11-21.jsonl")), expected);
    assert.equal(text(files.get(LATEST)), expected);
    assert.match(text((await worker.files("proof-log/")).find((f) => f.key === FINGERPRINTS)), /^\{"date":"2026-11-21","count":1,/);
  });

  test("a summary that cannot be written does not hold the line up, and is tried again of the line's count", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    const a = newCard();
    await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
    const [published, failed] = [notPublished(), notWritten()];

    await worker.proofLog.setBucketFault({ key: "summary/latest.jsonl", how: "put fails" });
    await alarmAt("2026-11-21", "00:00:00");
    assert.equal(notPublished(), published);
    assert.equal(notWritten(), failed + 1);
    assert.equal(linesOf(await fingerprints()).length, 1, "the line is written");
    assert.equal(await cardsOfDate("2026-11-21"), 1, "and the card state file");
    assert.deepEqual([...(await summaries()).keys()], ["2026-11-21.jsonl"], "the dated one was written, the newest not");

    // Tried again a minute later, of the line's count: the record written meanwhile is not in it.
    await worker.proofLog.setBucketFault(null);
    await mustSubmit(worker, await sub(worker, a, root, "threads:bob"), "threads switch");
    await mustSubmit(worker, await sub(worker, newCard(), root, "threads:alice"), "threads first");
    await alarmAt("2026-11-21", "00:01:00");
    const files = await summaries();
    const expected = row(a, "2026-11-20", "2026-11-20", { threads: [["alice", "2026-11-20", null]] }, { threads: 0 });
    assert.deepEqual([...files.keys()], ["2026-11-21.jsonl", LATEST]);
    assert.equal(text(files.get("2026-11-21.jsonl")), expected);
    assert.equal(text(files.get(LATEST)), expected);
    assert.equal(notWritten(), failed + 1);
  });

  test("a date whose summary is never written is skipped: the newest stays the one before, and the next date's is written", async () => {
    await freshProofLog(worker);
    const root = await publishG3(worker);
    const [a, b] = [newCard(), newCard()];
    await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
    await alarmAt("2026-11-21", "00:00:00");
    const first = (await summaries()).get(LATEST);
    const [published, failed] = [notPublished(), notWritten()];

    await day(worker, 1);
    await mustSubmit(worker, await sub(worker, b, root, "threads:bob"), "threads first");
    await worker.proofLog.setBucketFault({ key: "summary/2026-11-22.jsonl", how: "put fails" });
    await alarmAt("2026-11-22", "00:00:00");
    await alarmAt("2026-11-22", "00:01:00");
    await alarmAt("2026-11-22", "23:59:00");
    assert.ok(notWritten() > failed + 1, "tried again during the date");
    assert.deepEqual([...(await summaries()).keys()], ["2026-11-21.jsonl", LATEST]);
    assert.deepEqual((await summaries()).get(LATEST), first, "the newest stays the one before");
    assert.equal(linesOf(await fingerprints()).length, 2, "the line of the date is written all the same");

    await worker.proofLog.setBucketFault(null);
    await alarmAt("2026-11-23", "00:00:00");
    const files = await summaries();
    assert.deepEqual([...files.keys()], ["2026-11-21.jsonl", "2026-11-23.jsonl", LATEST], "the date skipped has none");
    const expected =
      row(a, "2026-11-20", "2026-11-20", { threads: [["alice", "2026-11-20", null]] }, { threads: 0 }) + row(b, "2026-11-21", "2026-11-21", { threads: [["bob", "2026-11-21", null]] }, { threads: 0 });
    assert.equal(text(files.get("2026-11-23.jsonl")), expected);
    assert.equal(text(files.get(LATEST)), expected);
    assert.equal(linesOf(await fingerprints()).length, 3);
    assert.equal(notPublished(), published);
  });

  test("the summaries of 7 dates are kept: the date published and the 6 before; the newest and other files stay", async () => {
    await freshProofLog(worker);
    await wake();
    await worker.putFile("summary/README.txt", "not a summary", MINUTE, "text/plain");
    // A summary of a date long before, left by a publication of another time: deleted as well.
    await worker.putFile("summary/2026-01-01.jsonl", "", MINUTE, PROOF_LOG_FILE_TYPE);
    const dates = ["2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"];
    for (const date of dates.slice(0, 7)) await alarmAt(date, "00:00:00");
    assert.deepEqual([...(await summaries()).keys()], [...dates.slice(0, 7).map((x) => `${x}.jsonl`), "README.txt", LATEST]);

    await alarmAt("2026-11-28", "00:00:00");
    await alarmAt("2026-11-29", "00:00:00");
    assert.deepEqual([...(await summaries()).keys()], [...dates.slice(2).map((x) => `${x}.jsonl`), "README.txt", LATEST]);

    // A date on which the alarm did not ring: the 7 dates are counted back from the one published.
    await alarmAt("2026-12-02", "00:00:00");
    assert.deepEqual([...(await summaries()).keys()], ["2026-11-26.jsonl", "2026-11-27.jsonl", "2026-11-28.jsonl", "2026-11-29.jsonl", "2026-12-02.jsonl", "README.txt", LATEST]);
  });
});
