import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDay } from "../src/date.ts";
import { platformsOf } from "../src/platforms.ts";
import { RedactionLog } from "../src/redactions.ts";
import { applyList, applyRecord, newCard } from "../src/record-rules.ts";
import type { PublishedAccount } from "../src/declaration-code.ts";
import { vectors } from "./vectors.ts";

const v = vectors("redactions.json");
const pair = v.pair_refresh;
const table = platformsOf("production");
const date = parseDay("2026-12-07")!;
const lines = (entries: unknown[]) => entries.map(entry => JSON.stringify(entry) + "\n").join("");

function replay(log: RedactionLog, lists: PublishedAccount[][]) {
  let card = newCard(table);
  return lists.map((accounts, i) => {
    const out = applyList(table, card, accounts, date, log.kinds(i + 1, accounts));
    assert.ok(out.result.valid);
    card = out.card;
    const slot = card.slots.get("threads")!;
    return { current: slot.current, last_declared: slot.lastDeclared, switch_count: slot.switchCount };
  });
}

test("a redacted refresh replaces both commitments and withdrawal preserves the latest", async () => {
  const log = new RedactionLog(lines(pair.redactions));
  assert.equal(await log.prefixHash(2), pair.redactions_hash);
  assert.deepEqual(replay(log, pair.redacted_lists), pair.redacted_slots);
  const restored = new RedactionLog(lines([...pair.redactions, ...pair.restorations]));
  assert.equal(await restored.prefixHash(2), pair.redactions_hash);
  const slots = replay(restored, pair.full_lists);
  assert.deepEqual(slots[1], pair.restored_refresh_slot);
  assert.deepEqual(slots[2], pair.restored_withdraw_slot);
});

for (const c of v.invalid_histories) {
  test(c.name, () => assert.throws(() => {
    const log = new RedactionLog(lines(c.lines));
    log.checkCount(3);
    replay(log, pair.redacted_lists);
  }, /^Error: redactions$/));
}

for (const c of v.slot_cases) {
  test(c.name, () => {
    let card = newCard(table);
    for (const [i, entry] of c.entries.entries()) {
      const account = typeof entry === "string" ? { platform: "threads", username: entry } : { platform: "threads", ...entry };
      const out = applyList(table, card, [account], date, typeof entry === "string" ? undefined : new Map([["threads", c.kinds[i]]]));
      if (c.kinds[i] === "blocked") {
        assert.deepEqual(out.result, { valid: false, reason: "switch_limit", blockedPlatform: "threads" });
        assert.deepEqual(out.card, card);
        continue;
      }
      assert.ok(out.result.valid);
      assert.equal(out.result.kinds[0]?.kind, c.kinds[i]);
      card = out.card;
    }
    const slot = card.slots.get("threads")!;
    assert.deepEqual({ current: slot.current, last_declared: slot.lastDeclared, switch_count: slot.switchCount }, c.final_slot);
  });
}

test("a tail line waits for its record, a fixed line must already have a published record", async () => {
  const c = v.publication;
  const log = new RedactionLog(lines(c.lines));
  for (const s of c.snapshots) {
    const checked = log.checkPublication(s.count, s.redactions, s.redactions_hash);
    if (s.code) await assert.rejects(checked, /^Error: redactions$/);
    else assert.equal(await checked, s.pending_redactions);
  }
});

test("a record that fails its proof still needs a redact entry for every hidden account", () => {
  const record = { accounts: pair.redacted_lists[0], date, verifies: false };
  const input = { record, platforms: table, card: newCard(table), latestValidDate: null, challengeUsed: false, crlDates: [] };
  assert.throws(() => applyRecord(input), /^Error: redactions$/);
  const redactionKinds = new RedactionLog(lines(pair.redactions)).kinds(1, record.accounts);
  assert.deepEqual(applyRecord({ ...input, record: { ...record, redactionKinds } }).result, { valid: false, reason: "proof" });
});

test("recorded kinds must refer to accounts in the submitted list", () => {
  const before = applyList(table, newCard(table), pair.full_lists[0], date).card;
  for (const platform of ["threads", "not-in-table"]) {
    const recorded = new Map([[platform, "refresh" as const]]);
    assert.throws(() => applyList(table, before, [], date, recorded), /^Error: redactions$/);
    assert.throws(() => applyRecord({
      platforms: table, card: before, latestValidDate: date, challengeUsed: false, crlDates: [date],
      record: { accounts: [], date, verifies: false, redactionKinds: recorded },
    }), /^Error: redactions$/);
  }
});

for (const c of v.publication_prefixes) {
  test(c.name, async () => {
    const history = new RedactionLog(lines(c.actions.map((item: string) => {
      const [action, seq] = item.split(":");
      return { date: "2026-12-07", action, seq: Number(seq), platform: "threads", reason: "law", ...(action === "redact" ? { kind: "first" } : {}) };
    })));
    const accounts = new Map([1, 2, 3].map(seq => [seq, c.redacted.includes(seq) ? pair.redacted_lists[0] : pair.full_lists[0]]));
    assert.equal(await history.publicationPrefix(accounts, c.previous, (_seq, _platform, kind) => kind === "first"), c.expected);
  });
}


test("the redaction log checks the exact bytes of each history line", () => {
  for (const text of v.invalid_history_text) assert.throws(() => new RedactionLog(text), /^Error: redactions$/);
});

test("a blocked platform still checks another platform's recorded kind", () => {
  const c = v.blocked_with_contradiction;
  const platforms = platformsOf("test");
  let card = newCard(platforms);
  for (const username of c.prior_names) {
    card = applyList(platforms, card, [{ platform: c.blocked_platform, username }], date).card;
  }
  const accounts = [c.blocked_platform, c.other_platform].map(platform => ({ platform, ...c.entry }));
  assert.throws(() => applyList(platforms, card, accounts, date, new Map([[c.blocked_platform, "blocked"], [c.other_platform, c.other_kind]])), /^Error: redactions$/);
});
