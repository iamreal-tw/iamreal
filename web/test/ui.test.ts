// Which sentence the screen shows for each stop and under which item of the
// lists; what each item of the lists shows; the card's list and each row's
// lines (step 4), the list to be signed (step 5), the steps after it (6 and 7)
// (src/ui/messages.ts); what the page writes differently per platform
// (src/platforms.ts). The screens themselves run in the headless browser
// test (test/e2e/ui.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { PlatformRow } from "../src/api.ts";
import type { CardStatus, Consequence, ConsequenceRow, Done, Progress, SlotStatus, Stop } from "../src/flow.ts";
import { KNOWN_PLATFORMS, SITE_DOMAIN, cardPath, handle, presentationOf } from "../src/platforms.ts";
import { TEST_EXAMPLE } from "../src/presentations/test-example.ts";
import { scopeOf } from "iamreal-protocol/scope.ts";
import { parseUsernameFormat } from "iamreal-protocol/username-format.ts";
import { COPY, fill } from "../src/ui/copy.ts";
import {
  type AccountsView,
  type DeclaredView,
  type FillView,
  type ItemState,
  type Message,
  PROGRESS_ITEMS,
  READ_ITEMS,
  type Sentence,
  accountsView,
  beforeView,
  chooseView,
  confirmSteps,
  type ConfirmView,
  confirmView,
  daysBetween,
  doneView,
  editListView,
  faceFailure,
  facesExpired,
  firstNotDone,
  itemStates,
  onePlatform,
  pinView,
  progressButtons,
  readItemOf,
  type ReadItem,
  readItemStates,
  downloadDetails,
  rowLines,
  stopMessage,
  switchView,
} from "../src/ui/messages.ts";

const text = (m: Message): string => ("code" in m ? `[${m.code}]` : fill(m.template, m.values));
const t = (s: Sentence): string => fill(s.template, s.values);

// The server's display names differ from the page's own on purpose: the screen shows the page's (src/platforms.ts).
// The production build (which these tests import) has no definition of test-example: the screen names it by its ID.
const EXAMPLE_NAME = "test-example";
const THREADS: PlatformRow = { platform: "threads", displayName: "The server's Threads", format: parseUsernameFormat("[a-z0-9._]{1,30}")! };
const EXAMPLE: PlatformRow = { platform: "test-example", displayName: "The server's example", format: parseUsernameFormat("[a-z0-9-]{1,20}")! };

describe("what the page writes per platform, and the scope string", () => {
  test("Threads: the name, the prefix, the format hint, the profile page", () => {
    const p = presentationOf("threads")!;
    assert.equal(p.name, "Threads");
    assert.equal(handle("threads", "alice"), "@alice");
    assert.equal(COPY.formats[p.formatHint as "threads"], "帳號只能用英文小寫、數字、句點和底線，最多 30 個字。");
    assert.equal(p.profileUrl!("alice"), "https://www.threads.com/@alice");
  });
  test("the production build knows Threads only; test-example is in the headless tests' build", () => {
    assert.deepEqual([...KNOWN_PLATFORMS], ["threads"]);
    assert.equal(presentationOf("test-example"), null);
    // A platform the page does not know: the account as it is.
    assert.equal(handle("test-example", "a-b"), "a-b");
    assert.equal(TEST_EXAMPLE.name, "Example (no real service)");
    assert.equal(TEST_EXAMPLE.formatHint, null);
    assert.equal(TEST_EXAMPLE.profileUrl, null);
  });
  test("the card's page and the scope strings: one for the public proof log, none per platform", () => {
    assert.equal(SITE_DOMAIN, "iamreal.tw");
    assert.equal(cardPath("7K2Q9FM4XD"), "p/7K2Q9FM4XD");
    assert.equal(scopeOf("production"), "iamreal:public:0_______________");
    assert.equal(scopeOf("test"), "iamreal-test:public:0__________");
  });
});

describe("stops", () => {
  // Every stop the flow can give, its sentence, and the item of step 2's list it is written under.
  const cases: [Stop, string, ReadItem | null][] = [
    [{ code: "card", card: "component_unreachable" }, COPY.stops.component_unreachable, "component"],
    [{ code: "card", card: "no_reader" }, COPY.stops.no_reader, "reader"],
    [{ code: "card", card: "no_card" }, COPY.stops.no_card, "reader"],
    [{ code: "card", card: "pin_incorrect" }, COPY.read.pin_incorrect, null],
    [{ code: "card", card: "popup_blocked" }, COPY.common.popup_blocked, null],
    [{ code: "card", card: "card_locked" }, COPY.stops.card_locked, "certificate"],
    [{ code: "card", card: "card_error", detail: "76100009" }, fill(COPY.stops.card_error, { code: "76100009" }), "certificate"],
    [{ code: "card", card: "card_error" }, fill(COPY.stops.card_error, { code: "card_error" }), "certificate"],
    [{ code: "certificate", problem: "no_certificate" }, COPY.stops.no_certificate, "certificate"],
    [{ code: "certificate", problem: "expired", notAfter: "2025-03-01" }, fill(COPY.stops.expired, { expiry_date: "2025-03-01" }), "check"],
    [{ code: "certificate", problem: "not_yet_valid", notBefore: "2026-12-01" }, fill(COPY.stops.not_yet_valid, { valid_from: "2026-12-01" }), "check"],
    [{ code: "certificate", problem: "not_citizen_primary" }, COPY.stops.not_citizen_primary, "check"],
    [{ code: "certificate", problem: "unsupported_format" }, COPY.stops.unsupported_format, "check"],
    [{ code: "certificate", problem: "ambiguous_certificate" }, COPY.stops.two_certificates, "check"],
    [{ code: "certificate", problem: "unknown_issuer" }, COPY.stops.unknown_issuer, "check"],
    [{ code: "artifact", path: "/crs/bn254_g2.dat" }, COPY.stops.artifact, "download"],
    [{ code: "engine", detail: "x" }, COPY.stops.web_engine, "download"],
    [{ code: "engine", detail: "x", operation: "tree" }, COPY.stops.web_engine, "crl"],
    [{ code: "server", server: "network", status: 0 }, fill(COPY.stops.server_unreadable, { code: "network" }), "download"],
    // Also a platform table the device cannot read (config) and a card's state it cannot read (card-state).
    [{ code: "server", server: "malformed_response", status: 200 }, fill(COPY.stops.server_unreadable, { code: "malformed_response" }), "download"],
    [{ code: "revocation", problem: { code: "crl_stale", days: 5, maxDays: 3 } }, fill(COPY.stops.crl_stale, { crl_days: 5 }), "crl"],
    [{ code: "revocation", problem: { code: "crl_unavailable", detail: "index: network", network: true } }, fill(COPY.stops.web_crl_download, { code: "crl_unavailable" }), "crl"],
    [{ code: "revocation", problem: { code: "crl_unavailable", detail: "index: http_503" } }, fill(COPY.stops.web_crl_unavailable, { code: "crl_unavailable" }), "crl"],
    [{ code: "revocation", problem: { code: "crl_hash" } }, fill(COPY.stops.web_crl_unavailable, { code: "crl_hash" }), "crl"],
    [{ code: "revocation", problem: { code: "crl_unusable", reason: "partitioned" } }, fill(COPY.stops.web_crl_unavailable, { code: "crl_unusable" }), "crl"],
    [{ code: "revocation", problem: { code: "crl_rollback", crlNumber: 1n, highest: 2n } }, COPY.stops.crl_rollback, "crl"],
    [{ code: "revoked" }, COPY.stops.revoked, "crl"],
    [{ code: "card_signature" }, fill(COPY.stops.card_error, { code: "card_signature" }), null],
    [{ code: "challenge_malformed" }, fill(COPY.stops.server_unreadable, { code: "challenge_malformed" }), null],
    [{ code: "challenge_not_today", challengeDate: "2026-11-15", today: "2026-11-16" }, COPY.stops.date_mismatch, null],
    [{ code: "proof_check" }, COPY.stops.proof_check, null],
    [{ code: "server", server: "challenge_unknown", status: 400 }, COPY.stops.challenge_expired, "download"],
    [{ code: "server", server: "root", status: 400 }, fill(COPY.stops.rejected, { code: "root" }), "download"],
    [{ code: "server", server: "challenge_used", status: 400 }, fill(COPY.stops.challenge_used, { code: "challenge_used" }), "download"],
    [{ code: "server", server: "platform", status: 400 }, fill(COPY.stops.rejected, { code: "platform" }), "download"],
    [{ code: "server", server: "crl_stale", status: 503 }, COPY.stops.server_crl_stale, "download"],
    // The maintainer stopped taking card proofs, or the server stopped by itself (docs/api/card-proof.md, paused).
    [{ code: "server", server: "paused", status: 503 }, COPY.stops.paused, "download"],
    // The record rules, when the card's state changed after it was asked.
    // The server's limit of a day, from the card's state (`card-state`'s `daily_limit`): 3 on both sites now.
    [{ code: "server", server: "daily_limit", status: 400, recordsPerDay: 3 }, fill(COPY.stops.daily_limit, { daily_limit: 3 }), "download"],
    [{ code: "server", server: "daily_limit", status: 400, recordsPerDay: 1 }, fill(COPY.stops.daily_limit, { daily_limit: 1 }), "download"],
    [{ code: "server", server: "daily_limit", status: 400, recordsPerDay: 20 }, fill(COPY.stops.daily_limit, { daily_limit: 20 }), "download"],
    // Without the card's state there is no number to say: the code alone.
    [{ code: "server", server: "daily_limit", status: 400 }, "[daily_limit]", "download"],
    [{ code: "server", server: "switch_limit", status: 400 }, COPY.stops.switch_limit, "download"],
    [{ code: "server", server: "empty", status: 400 }, COPY.stops.empty, "download"],
    [{ code: "card", card: "card_error", detail: "pin_characters" }, COPY.pin.pin_characters, "certificate"],
    [{ code: "card", card: "card_error", detail: "no_pin" }, fill(COPY.stops.card_error, { code: "no_pin" }), "certificate"],
    [{ code: "username", platform: "threads" }, COPY.formats.threads, null],
    // No hint in the copy for a platform the page has nothing of its own for: the code.
    [{ code: "username", platform: "test-example" }, COPY.accounts.format_no_hint, null],
    [{ code: "state" }, "[state]", null],
    [{ code: "idle" }, COPY.before.idle, null],
    [{ code: "blocked", reason: "empty" }, COPY.accounts.need_one, null],
    [{ code: "blocked", reason: "daily_limit", recordsPerDay: 3 }, fill(COPY.stops.daily_limit, { daily_limit: 3 }), null],
    [{ code: "blocked", reason: "daily_limit", recordsPerDay: 1 }, fill(COPY.stops.daily_limit, { daily_limit: 1 }), null],
    [{ code: "blocked", reason: "daily_limit", recordsPerDay: 20 }, fill(COPY.stops.daily_limit, { daily_limit: 20 }), null],
    // A switch the row says cannot be made: no sentence in the copy for typing one anyway.
    [{ code: "blocked", reason: "switch_limit", platform: "threads" }, COPY.accounts.row_cannot_switch, null],
  ];
  for (const [stop, want, item] of cases) {
    test(JSON.stringify(stop, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), () => {
      assert.equal(text(stopMessage(stop)), want);
      assert.equal(readItemOf(stop), item);
    });
  }

  test("a wrong PIN: what happened, the tries the card's reader said are left, what to do", () => {
    const lines = (stop: Stop): string[] => {
      const m = stopMessage(stop);
      assert.ok(!("code" in m));
      return [t(m), ...(m.more ?? []).map(t)];
    };
    const first = "PIN 碼不正確，這次沒有完成，也沒有公開任何東西。";
    const last = "請先確認 PIN 碼，再讀一次卡片。";
    assert.deepEqual(lines({ code: "card", card: "pin_incorrect", triesLeft: 2 }), [first, "卡片回報還剩 2 次輸入機會；累計輸入錯誤三次，卡片會被鎖住。", last]);
    assert.deepEqual(lines({ code: "card", card: "pin_incorrect", triesLeft: 1 }), [first, "卡片回報只剩 1 次輸入機會：再輸入錯誤一次，卡片就會被鎖住。", last]);
    // The reader did not say: no number.
    assert.deepEqual(lines({ code: "card", card: "pin_incorrect" }), [first, "累計輸入錯誤三次，卡片會被鎖住。", last]);
  });

  test("回報問題 under every stop that is an error (card-proof.md, step 5, the request ID and stops.report); not under 暫停受理, 人太多, nor a hint about what was typed or clicked", () => {
    // The stops of `cases` with no 回報問題, written out: every other one has it.
    const notReported: Stop[] = [
      { code: "card", card: "pin_incorrect" },
      { code: "card", card: "popup_blocked" },
      { code: "server", server: "paused", status: 503 },
      { code: "card", card: "card_error", detail: "pin_characters" },
      { code: "username", platform: "threads" },
      { code: "username", platform: "test-example" },
      { code: "idle" },
      { code: "blocked", reason: "empty" },
      { code: "blocked", reason: "daily_limit", recordsPerDay: 3 },
      { code: "blocked", reason: "daily_limit", recordsPerDay: 1 },
      { code: "blocked", reason: "daily_limit", recordsPerDay: 20 },
      { code: "blocked", reason: "switch_limit", platform: "threads" },
    ];
    const key = (stop: Stop): string => JSON.stringify(stop, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    const none = new Set(notReported.map(key));
    assert.equal(cases.filter(([stop]) => none.has(key(stop))).length, notReported.length, "every one of them is a case");
    for (const [stop] of cases) assert.equal(stopMessage(stop).report === true, !none.has(key(stop)), key(stop));
    for (const server of ["rate_limited", "busy"]) {
      const m = stopMessage({ code: "server", server, status: 429, requestId: "ab" });
      assert.ok(!m.report && m.requestId === "ab", `${server}: the request ID, and no 回報問題`);
    }
    // A submission that did not get through is an error, whether or not it can be sent again.
    assert.equal(stopMessage({ code: "server", server: "internal", status: 500, requestId: "ab" }, true).report, true);
  });

  test("the component cannot be reached: a link to how to prepare", () => {
    const m = stopMessage({ code: "card", card: "component_unreachable" });
    assert.ok(!("code" in m) && m.link === "prepare");
  });

  test("a submission that did not get through: the retry button, and the request ID", () => {
    const m = stopMessage({ code: "server", server: "internal", status: 500, requestId: "0123456789abcdef" }, true);
    assert.equal(text(m), COPY.stops.submit_failed);
    assert.ok(!("code" in m) && m.retry === true);
    assert.equal(m.requestId, "0123456789abcdef");
  });

  test("paused when sending: its own sentence, no retry; only 回到開頭", () => {
    const stop = { code: "server", server: "paused", status: 503, requestId: "ab" } as const;
    const m = stopMessage(stop, true);
    assert.equal(text(m), COPY.stops.paused);
    assert.ok(!("code" in m) && !m.retry);
    assert.equal(m.requestId, "ab");
    for (const phase of ["submit_failed", "stopped", "chosen"]) assert.deepEqual(progressButtons(phase, stop), ["restart"], phase);

    const incident = { ...stop, proofUntrusted: true } as const;
    const duringIncident = stopMessage(incident, true);
    assert.equal(text(duringIncident), COPY.stops.paused_proof_untrusted);
    assert.equal(duringIncident.requestId, "ab");
    assert.deepEqual(progressButtons("stopped", incident), ["restart"]);
  });

  test("every server error carries its request ID", () => {
    for (const server of ["paused", "root", "challenge_unknown", "challenge_used", "crl_stale", "daily_limit", "switch_limit", "empty", "malformed_response", "not_found"]) {
      assert.equal(stopMessage({ code: "server", server, status: 400, requestId: "ab" }).requestId, "ab", server);
    }
  });
});

describe("the lists of steps 2 and 5", () => {
  const states = (seen: Progress[], o: { running?: boolean; stoppedAt?: ReadItem | null; allDone?: boolean } = {}): ItemState[] =>
    readItemStates(new Set(seen), { running: o.running ?? true, stoppedAt: o.stoppedAt ?? null, allDone: o.allDone });

  test("the labels are the copy's, in its order", () => {
    assert.deepEqual(
      READ_ITEMS.map((i) => COPY.read[i.key]),
      [COPY.read.component, COPY.read.reader, COPY.read.certificate, COPY.read.check, COPY.read.download, COPY.read.crl],
    );
    assert.deepEqual(
      PROGRESS_ITEMS.map((i) => (COPY.progress as Record<string, string>)[i.key]),
      [COPY.progress.server, COPY.progress.sign, COPY.progress.witness, COPY.progress.prove, COPY.progress.submit],
    );
  });

  test("top to bottom: the first item not done is in progress, the ones after it show nothing", () => {
    assert.deepEqual(states([]), ["now", "", "", "", "", ""]);
    assert.deepEqual(states(["component"]), ["done", "now", "", "", "", ""]);
    assert.deepEqual(states(["component", "certificates"]), ["done", "done", "done", "now", "", ""]);
    assert.deepEqual(states([], { running: false }), ["", "", "", "", "", ""]);
  });

  test("the files and CRL checks can be in progress or complete independently", () => {
    const connecting: Progress[] = ["component", "certificates", "certificate", "config"];
    assert.deepEqual(states([...connecting, "prepared"]), ["done", "done", "done", "done", "now", ""]);
    const reading: Progress[] = [...connecting, "crl_started"];
    assert.deepEqual(states(reading), ["done", "done", "done", "done", "now", "now"]);
    assert.deepEqual(states([...reading, "crl", "tree"]), ["done", "done", "done", "done", "now", "done"]);
    assert.deepEqual(states([...reading, "prepared"]), ["done", "done", "done", "done", "done", "now"]);
    assert.deepEqual(states([], { allDone: true }), ["done", "done", "done", "done", "done", "done"]);
  });

  test("download details use received compressed bytes and omit an unknown total", () => {
    assert.equal(downloadDetails({ received: 18_000_000, total: 44_000_000 }), fill(COPY.read.downloaded_total, { received: 18, total: 44 }));
    assert.equal(downloadDetails({ received: 1_299_999, total: null }), fill(COPY.read.downloaded, { received: 1.2 }));
  });

  test("stopped: the item stopped at, nothing after it; an item above it not done shows nothing", () => {
    assert.deepEqual(states(["component"], { running: false, stoppedAt: "reader" }), ["done", "halt", "", "", "", ""]);
    // The CRL stopped while the server's item was not done yet.
    assert.deepEqual(states(["component", "certificates", "certificate", "config"], { running: false, stoppedAt: "crl" }), ["done", "done", "done", "done", "", "halt"]);
    // The certificates came back, but none can be used: stopped at item 3 although its event came.
    assert.deepEqual(states(["component", "certificates"], { running: false, stoppedAt: "certificate" }), ["done", "done", "halt", "", "", ""]);
  });

  test("the buttons after step 5 stopped: by whether the engine still holds the PIN", () => {
    // The phase the engine is in after each stop of proceed() and resubmit() (src/flow.ts).
    const cases: [string, string, string[]][] = [
      ["the browser blocked the window of the second signature (the PIN kept)", "chosen", ["back"]],
      ["the submission did not get through (the PIN dropped after the second signature)", "submit_failed", ["read_again", "retry"]],
      ["the challenge expired on the server (challenge_unknown)", "stopped", ["read_again"]],
      ["a challenge of another day", "stopped", ["read_again"]],
      ["the server refused the record", "stopped", ["read_again"]],
      ["the server's 3 records today", "stopped", ["read_again"]],
      ["the card's signature does not verify", "stopped", ["read_again"]],
      ["the device cannot prove", "stopped", ["read_again"]],
    ];
    for (const [label, phase, want] of cases) assert.deepEqual(progressButtons(phase), want, label);
    assert.equal(COPY.read.read_again, "再讀一次卡片");
    assert.equal(COPY.progress.back, "回到上一步");
  });

  test("step 5 stops where it got to: the first item not done", () => {
    const p = (seen: Progress[]) => itemStates(PROGRESS_ITEMS, new Set(seen), { running: false, stoppedAt: null });
    assert.equal(firstNotDone(p([])), 0);
    assert.equal(firstNotDone(p(["challenge"])), 1);
    assert.equal(firstNotDone(p(["challenge", "signed"])), 2);
    assert.equal(firstNotDone(p(["challenge", "signed", "witness"])), 3);
    const proved = new Set<Progress>(["challenge", "signed", "witness", "proved"]);
    assert.equal(firstNotDone(p([...proved])), 4);
    assert.deepEqual(itemStates(PROGRESS_ITEMS, proved, { running: false, stoppedAt: 4 }), ["done", "done", "done", "done", "halt"]);
  });

  test("step 5 advances from witness to proof to submission as each finishes", () => {
    const seen = new Set<Progress>(["challenge", "signed"]);
    const states = () => itemStates(PROGRESS_ITEMS, seen, { running: true, stoppedAt: null });
    assert.deepEqual(states(), ["done", "done", "now", "", ""]);
    seen.add("witness");
    assert.deepEqual(states(), ["done", "done", "done", "now", ""]);
    seen.add("proved");
    assert.deepEqual(states(), ["done", "done", "done", "done", "now"]);
    assert.deepEqual(itemStates(PROGRESS_ITEMS, seen, { running: false, stoppedAt: null, allDone: true }), ["done", "done", "done", "done", "done"]);
  });

  test("the three segments show where the witness or proof failed", () => {
    for (const { seen, item, segments } of [
      { seen: ["challenge", "signed"], item: "witness", segments: ["halt", "", ""] },
      { seen: ["challenge", "signed", "witness"], item: "prove", segments: ["done", "halt", ""] },
    ] satisfies { seen: Progress[]; item: string; segments: ItemState[] }[]) {
      const progress = new Set(seen);
      const stoppedAt = firstNotDone(itemStates(PROGRESS_ITEMS, progress, { running: false, stoppedAt: null }));
      assert.equal(PROGRESS_ITEMS[stoppedAt]?.key, item);
      const states = itemStates(PROGRESS_ITEMS, progress, { running: false, stoppedAt });
      assert.deepEqual(states.slice(2), segments);
    }
  });
});

const TODAY = "2026-11-16";

/** A slot as the engine reports it (CardStatus.slots). */
function slot(row: PlatformRow | null, o: Partial<SlotStatus> = {}): SlotStatus {
  const switchCount = o.switchCount ?? 0;
  return {
    platform: row?.platform ?? "x-new",
    row,
    current: null,
    lastDeclared: null,
    ...o,
    switchCount,
    switchesLeft: 5 - switchCount,
  };
}

function status(slots: SlotStatus[], o: Partial<CardStatus> = {}): CardStatus {
  return {
    scopedId: "7K2Q9FM4XD" + "0".repeat(42),
    shortId: "7K2Q9FM4XD",
    lastCardProof: "2026-11-04",
    slots,
    tablePlatforms: slots.filter((s) => s.row !== null).map((s) => s.platform),
    accounts: slots.flatMap((s) => (s.current === null ? [] : [{ platform: s.platform, username: s.current }])),
    dailyLimit: false,
    recordsPerDay: 3,
    today: TODAY,
    count: 1,
    ...o,
  };
}

const declared = (u: string, o: Partial<SlotStatus> = {}) => slot(THREADS, { current: u, lastDeclared: u, ...o });
const lines = (s: SlotStatus) => rowLines(s).map(t);

describe("your accounts (step 4)", () => {
  const leadOf = (v: { lead: Message[][] }) => v.lead.map((l) => l.map(text).join(""));
  const fillOf = (v: AccountsView): FillView => {
    assert.equal(v.mode, "fill");
    return v as FillView;
  };
  const declaredOf = (v: AccountsView): DeclaredView => {
    assert.equal(v.mode, "declared");
    return v as DeclaredView;
  };

  test("one platform, never declared: the field alone, the preview note; no rules of switching", () => {
    const v = fillOf(accountsView(status([slot(THREADS)], { lastCardProof: null })));
    assert.equal(v.state, "never");
    assert.equal(t(v.title), "你的 Threads 帳號");
    assert.deepEqual(leadOf(v), ["這張卡片還沒有對應過帳號。", "填上你的 Threads 帳號。"]);
    assert.deepEqual(
      v.rows.map((r) => [r.platform, r.name, r.prefix, r.current, r.editable, r.preview, r.lines.map(t)]),
      [["threads", "Threads", "@", "", true, true, []]],
    );
    assert.deepEqual(
      v.notes.map((n) => n.map(t).join("")),
      ["請預覽你的 Threads 個人檔案，避免打錯帳號。一張卡片終身最多只能改 5 次。"],
    );
    assert.equal(v.dailyLimit, null);
  });

  test("one platform, everything withdrawn: the same screen, with what was withdrawn and the switches left under the field", () => {
    const v = fillOf(accountsView(status([slot(THREADS, { lastDeclared: "bob", switchCount: 1 })])));
    assert.equal(v.state, "nothing");
    assert.deepEqual(leadOf(v), ["這張卡片現在沒有對應任何帳號。", "填上你的 Threads 帳號。"]);
    assert.deepEqual(v.rows[0]!.lines.map(t), ["上一次填的是 @bob。填回 @bob 不用掉改帳號的次數。", "改過 1 次，還可以改 4 次。"]);
    assert.deepEqual(
      v.notes.map((n) => n.map(t).join("")),
      ["請預覽你的 Threads 個人檔案，避免打錯帳號。"],
    );
  });

  test("one platform, declared: the account, the last card proof, 更新島民證明 and the two other actions", () => {
    const v = declaredOf(accountsView(status([declared("alice", { switchCount: 1 })])));
    assert.equal(v.state, "declared");
    assert.equal(t(v.title), "你的 Threads 帳號");
    assert.deepEqual(
      v.current.map((c) => [c.name, c.account, c.raw, c.line === null ? null : t(c.line)]),
      [[null, "@alice", false, null]],
    );
    assert.equal(text(v.last), "上次用自然人憑證簽署：12 天前");
    assert.equal(t(v.refreshNote), "帳號不變，把島民證明上的簽署日期更新成今天。");
    assert.equal(v.switchAccount, true);
    assert.equal(t(v.withdraw!), "停用 @alice 的島民證明");
    assert.equal(v.editList, false);
    assert.equal(v.dailyLimit, null);
    // The last card proof today: 今天, not 0 天前.
    assert.equal(text(declaredOf(accountsView(status([declared("alice")], { lastCardProof: TODAY }))).last), "上次用自然人憑證簽署：今天");
  });

  test("more than one platform, declared: the accounts by platform, 修改帳號清單 in place of switching and withdrawing", () => {
    const v = declaredOf(accountsView(status([slot(EXAMPLE), declared("alice"), slot(null, { platform: "x-new", current: "a-b", lastDeclared: "a-b" })])));
    assert.equal(t(v.title), "你的帳號");
    assert.deepEqual(
      v.current.map((c) => [c.name, c.account, c.raw, c.line === null ? null : t(c.line)]),
      [
        ["Threads", "@alice", false, null],
        ["x-new", "a-b", true, "這一頁還不認得這個平台。這個帳號會原樣保留，在這裡不能修改。"],
      ],
    );
    assert.deepEqual([v.switchAccount, v.withdraw, v.editList], [false, null, true]);
  });

  test("more than one platform, 修改帳號清單: one row per platform with its line, how to change the list", () => {
    const v = editListView(status([slot(EXAMPLE), declared("alice", { switchCount: 1 })]));
    assert.equal(v.state, "declared");
    assert.equal(t(v.title), "你的帳號");
    assert.deepEqual(leadOf(v), ["這是這張卡片現在對應的帳號。"]);
    assert.deepEqual(
      v.rows.map((r) => [r.current, r.lines.map(t)]),
      [
        ["", ["還沒有填過。"]],
        ["alice", ["改過 1 次，還可以改 4 次。"]],
      ],
    );
    assert.deepEqual(
      v.notes.map((n) => n.map(t).join("")),
      ["空白的欄位可以填上帳號，清空就是拿掉，填上別的帳號就算改一次。一張卡片在每個平台終身最多只能改 5 次。", "預覽會在新分頁開這個帳號的頁面，讓你小心確認沒有打錯帳號。"],
    );
  });

  test("more than one platform, never declared or everything withdrawn: the list to fill, as before", () => {
    const never = fillOf(accountsView(status([slot(EXAMPLE), slot(THREADS)], { lastCardProof: null })));
    assert.deepEqual(leadOf(never), ["這張卡片還沒有對應過帳號。", "填上你的帳號，至少一個。沒有要填的平台留空白。"]);
    assert.deepEqual(
      never.rows.map((r) => [r.platform, r.name, r.prefix, r.editable, r.preview, r.lines.map(t)]),
      [
        ["test-example", EXAMPLE_NAME, "", true, false, ["還沒有填過。"]],
        ["threads", "Threads", "@", true, true, ["還沒有填過。"]],
      ],
    );
    assert.deepEqual(
      never.notes.map((n) => n.map(t).join("")),
      ["一張卡片在每個平台只能對應一個帳號，之後可以改成別的帳號。一張卡片在每個平台終身最多只能改 5 次。", "預覽會在新分頁開這個帳號的頁面，讓你小心確認沒有打錯帳號。"],
    );
    const nothing = fillOf(accountsView(status([slot(EXAMPLE), slot(THREADS, { lastDeclared: "bob" })])));
    assert.deepEqual(leadOf(nothing), ["這張卡片現在沒有對應任何帳號。", "填上你的帳號，至少一個。沒有要填的平台留空白。"]);
    assert.deepEqual(nothing.notes[0]!.map(t).join(""), "空白的欄位可以填上帳號，清空就是拿掉，填上別的帳號就算改一次。一張卡片在每個平台終身最多只能改 5 次。");
  });

  test("改成別的帳號: the account now, an empty field, what it does and the switches left after it", () => {
    const v = switchView(status([declared("alice", { switchCount: 1 })]));
    assert.equal(t(v.title), "你的 Threads 帳號");
    assert.equal(t(v.intro), "這張卡片現在對應 @alice。");
    assert.deepEqual([v.row!.platform, v.row!.current, v.row!.editable, v.row!.preview, v.row!.lines], ["threads", "", true, true, []]);
    assert.deepEqual(v.lines.map(t), ["改了之後，@alice 不再是這張島民證明現在的帳號。", "一張卡片終身最多只能改 5 次，這次之後還可以改 3 次。"]);
    assert.equal(t(v.previewNote!), "請預覽你的 Threads 個人檔案，避免打錯帳號。");
    // The last one.
    assert.deepEqual(switchView(status([declared("alice", { switchCount: 4 })])).lines.map(t)[1], "這次會用掉最後一次改帳號的機會。之後這個平台不能再改成別的帳號。");
    // Used up: no field, the reason only.
    const used = switchView(status([declared("alice", { switchCount: 5 })]));
    assert.equal(used.row, null);
    assert.deepEqual(used.lines.map(t), ["已經改過 5 次，這個平台不能再改成別的帳號。"]);
    assert.equal(used.previewNote, null);
  });

  test("an exhausted withdrawn redacted slot shows only the limit", () => {
    const hidden = slot(THREADS, { lastDeclared: { commitment: "ab".repeat(32) }, switchCount: 5 });
    const used = fill(COPY.accounts.row_used_up, { switches_used: 5 });
    assert.deepEqual(lines(hidden), [used]);
    assert.equal(text(stopMessage({ code: "blocked", reason: "switch_limit", platform: "threads" }, false, hidden)), used);
  });

  test("the line under each row, by its counts", () => {
    assert.deepEqual(lines(slot(THREADS)), ["還沒有填過。"]);
    assert.deepEqual(lines(declared("alice")), ["還沒有改過，還可以改 5 次。"]);
    assert.deepEqual(lines(declared("alice", { switchCount: 2 })), ["改過 2 次，還可以改 3 次。"]);
    // Withdrawn: the account withdrawn first, then the count.
    assert.deepEqual(lines(slot(THREADS, { lastDeclared: "bob", switchCount: 1 })), ["上一次填的是 @bob。填回 @bob 不用掉改帳號的次數。", "改過 1 次，還可以改 4 次。"]);
    // 3 or 4 switches: the rest of the 5, on the web too.
    assert.deepEqual(lines(declared("alice", { switchCount: 3 })), ["改過 3 次，還可以改 2 次。"]);
    assert.deepEqual(lines(declared("alice", { switchCount: 4 })), ["改過 4 次，還可以改 1 次。"]);
    // 5: used up; the row can be cleared.
    assert.deepEqual(lines(declared("alice", { switchCount: 5 })), ["已經改過 5 次，這個平台不能再改成別的帳號。", "這一列不能改成別的帳號，可以清空。"]);
    assert.deepEqual(lines(slot(THREADS, { lastDeclared: "bob", switchCount: 5 })), ["上一次填的是 @bob。填回 @bob 不用掉改帳號的次數。", "已經改過 5 次，這個平台不能再改成別的帳號。", "這個平台只能填回 @bob。"]);
  });

  test("a platform the device does not know: a row as the server sent it, which cannot be changed", () => {
    const v = editListView(status([slot(null, { platform: "test-example", current: "alice-b", lastDeclared: "alice-b" }), declared("alice")]));
    const r = v.rows[0]!;
    assert.deepEqual([r.platform, r.name, r.prefix, r.current, r.editable, r.preview], ["test-example", "test-example", "", "alice-b", false, false]);
    assert.deepEqual(r.lines.map(t), ["這一頁還不認得這個平台。這個帳號會原樣保留，在這裡不能修改。"]);
  });

  test("3 records today: the accounts as they are, no action, the sentence in place of the buttons", () => {
    const v = declaredOf(accountsView(status([slot(EXAMPLE, { current: "a-b", lastDeclared: "a-b" }), declared("alice")], { lastCardProof: TODAY, dailyLimit: true })));
    assert.equal(text(v.last), "上次用自然人憑證簽署：今天");
    assert.deepEqual(v.current.map((c) => [c.name, c.account]), [["test-example", "a-b"], ["Threads", "@alice"]]);
    assert.deepEqual([v.switchAccount, v.withdraw, v.editList], [false, null, false]);
    assert.equal(t(v.dailyLimit!), "這張卡片今天已經到了一天 3 次的上限，明天才能再取得或更新島民證明。");
    // One platform: the title names it.
    assert.equal(t(accountsView(status([declared("alice")], { lastCardProof: TODAY, dailyLimit: true })).title), "你的 Threads 帳號");
    // Everything withdrawn, 3 records today: the rows as they are, nothing to type in.
    const none = fillOf(accountsView(status([slot(THREADS, { lastDeclared: "bob" })], { lastCardProof: TODAY, dailyLimit: true })));
    assert.ok(none.rows.every((r) => !r.editable && !r.preview && r.lines.length === 0));
    assert.deepEqual(none.notes, []);
    assert.equal(t(none.dailyLimit!), "這張卡片今天已經到了一天 3 次的上限，明天才能再取得或更新島民證明。");
  });

  test("the number in the sentence is the server's limit of a day, not 3", () => {
    for (const n of [1, 3, 20]) {
      const want = `這張卡片今天已經到了一天 ${n} 次的上限，明天才能再取得或更新島民證明。`;
      const declaredView = declaredOf(accountsView(status([declared("alice")], { lastCardProof: TODAY, dailyLimit: true, recordsPerDay: n })));
      assert.equal(t(declaredView.dailyLimit!), want, `declared, ${n}`);
      const fillView = fillOf(accountsView(status([slot(THREADS, { lastDeclared: "bob" })], { lastCardProof: TODAY, dailyLimit: true, recordsPerDay: n })));
      assert.equal(t(fillView.dailyLimit!), want, `fill, ${n}`);
    }
  });

  test("one platform: one platform of the table the device knows, and no account on a platform it does not know", () => {
    // The platform's name: the device's own, not the server's display name.
    assert.equal(onePlatform(status([slot(THREADS)])), "Threads");
    assert.equal(onePlatform(status([declared("alice")])), "Threads");
    assert.equal(onePlatform(status([slot(EXAMPLE), slot(THREADS)])), null);
    // An account on a platform the device does not know counts as more than one.
    assert.equal(onePlatform(status([slot(null, { platform: "test-example", current: "a-b", lastDeclared: "a-b" }), declared("alice")])), null);
    // The table's platforms count, not the rows the card's state has an entry for.
    assert.equal(onePlatform(status([slot(THREADS)], { tablePlatforms: ["test-example", "threads"] })), null);
    assert.equal(onePlatform(status([], { tablePlatforms: [] })), null);
  });

  test("step 1: by the platforms the device knows; one says nothing of the proof, more than one say they are listed together", () => {
    // The production build knows Threads only.
    const one = beforeView();
    assert.deepEqual([one.oneProof, one.listedTogether], [null, false]);
    assert.deepEqual(beforeView(new Set(["threads"])), one);
    const more = beforeView(new Set(["test-example", "threads"]));
    assert.equal(t(more.oneProof!), "一張自然人憑證可以取得一張島民證明，上面列出你填的帳號，每個平台最多一個。");
    assert.equal(more.listedTogether, true);
  });

  test("step 3: by the platforms the device knows, as step 1; one names it in what the card's signature looks up", () => {
    const one = pinView();
    assert.deepEqual([t(one.purpose), t(one.signing)], ["這一步只是查這張卡片現在對應哪個 Threads 帳號。", "卡片確認中，接著查這張卡片現在對應的 Threads 帳號……"]);
    const more = pinView(new Set(["test-example", "threads"]));
    assert.deepEqual([t(more.purpose), t(more.signing)], ["這一步只是查這張卡片現在對應哪些帳號。", "卡片確認中，接著查這張卡片現在對應的帳號……"]);
  });

  test("the choice of a way, before step 1: the site's own page for a reader", () => {
    // The production build's site is iamreal.tw; the test site's build writes its own.
    assert.equal(t(chooseView().readerOnComputer), "有讀卡機的話，請用電腦打開 iamreal.tw/proof。");
    assert.equal(t(chooseView("test.iamreal.tw").readerOnComputer), "有讀卡機的話，請用電腦打開 test.iamreal.tw/proof。");
    assert.equal(chooseView().proofUrl, "https://iamreal.tw/proof");
    assert.equal(chooseView("test.iamreal.tw").proofUrl, "https://test.iamreal.tw/proof");
  });

  test("days between two dates", () => {
    assert.equal(daysBetween("2026-11-04", "2026-11-16"), 12);
    assert.equal(daysBetween("2025-11-16", "2026-11-16"), 365);
  });
});

/** A row of a consequence (Consequence.rows). */
function crow(o: Partial<ConsequenceRow> & Pick<ConsequenceRow, "kind" | "username">): ConsequenceRow {
  return { platform: "threads", row: THREADS, current: null, previous: null, switchesLeftAfter: null, ...o };
}
function consequence(rows: ConsequenceRow[], o: Partial<Consequence> = {}): Consequence {
  return { accounts: rows.filter((r) => r.kind !== "withdraw").map((r) => ({ platform: r.platform, username: r.username })), rows, firstRecord: false, today: TODAY, ...o };
}

/** Step 5's view: with one platform, its name; null for more than one. The card's short ID of the examples. */
const cv = (cq: Consequence, single: string | null = null) => confirmView(cq, single, "7K2Q9FM4XD");

describe("confirm (step 5)", () => {
  const rowsOf = (cq: Consequence) => cv(cq).rows.map((r) => [r.name, r.id, r.account, r.lines.map(t)]);
  const pointsOf = (v: { points: Sentence[] }) => v.points.map(t);
  const POINTS = [
    "公開的資訊不含姓名、身分證字號和自然人憑證卡號。",
    "公開之後無法刪除。即使之後改帳號或停用島民證明，已公開的紀錄也會永久保留。",
  ];
  const POINTS_WITHDRAW = [
    COPY.app_sign.private,
    fill(COPY.app_sign.withdraw_kept, { cannot_delete: COPY.app_sign.cannot_delete }),
  ];
  const framedOf = (v: ConfirmView) => ({ sentence: v.framed!.sentence, account: v.framed!.account, facts: v.framed!.facts.map((f) => [f.label, t(f.value)]) });
  const FACTS = [["簽署日期", TODAY], ["島民編號", "7K2Q9FM4XD 開頭"]];
  const SENTENCE = "有人用一張自然人憑證，表示這個 Threads 帳號是台灣人";

  test("one platform, a first account: the frame with what is made public, and nothing else; the two points; 公開島民證明", () => {
    const v = cv(consequence([crow({ kind: "first", username: "alice" })], { firstRecord: true }), "Threads");
    assert.match(v.agree, /\{terms_of_use\}.*\{privacy_statement\}/);
    assert.deepEqual([v.title, v.intro, v.agree], ["確認公開", "按下後，會公開下列資訊：", COPY.app_sign.agree_publish]);
    assert.deepEqual(framedOf(v), { sentence: SENTENCE, account: "@alice", facts: FACTS });
    assert.deepEqual(v.rows, []);
    assert.deepEqual([v.listedTogether, v.withdrawStays], [false, false]);
    assert.deepEqual(pointsOf(v), POINTS);
    assert.equal(v.button, "公開島民證明");
    // Declared again after a withdrawal: the same.
    assert.equal(cv(consequence([crow({ kind: "refresh", username: "bob", current: null })]), "Threads").button, "公開島民證明");
  });

  test("the words that no record can be deleted are their own part of their point (shown in bold)", () => {
    const v = cv(consequence([crow({ kind: "first", username: "alice" })]), "Threads");
    assert.equal(v.points[1]!.values.cannot_delete, "公開之後無法刪除。");
    const w = cv(consequence([crow({ kind: "withdraw", username: "alice", current: "alice" })]), "Threads");
    assert.equal(w.points[2]!.values.cannot_delete, "公開之後無法刪除。");
  });

  test("one platform, the account unchanged: the same as a first account, the button 更新島民證明", () => {
    const v = cv(consequence([crow({ kind: "refresh", username: "alice", current: "alice" })]), "Threads");
    assert.deepEqual([v.title, v.intro], ["確認公開", "按下後，會公開下列資訊："]);
    assert.deepEqual(framedOf(v), { sentence: SENTENCE, account: "@alice", facts: FACTS });
    assert.deepEqual(pointsOf(v), POINTS);
    assert.equal(v.button, "更新島民證明");
  });

  test("one platform, a switch: the new account in the frame; the first point that anyone can tell the two are of one card, and what it uses up; 改成 @carol.tw", () => {
    const v = cv(consequence([crow({ kind: "switch", username: "carol.tw", current: "alice", previous: "alice", switchesLeftAfter: 3 })]), "Threads");
    assert.deepEqual(framedOf(v), { sentence: SENTENCE, account: "@carol.tw", facts: FACTS });
    assert.deepEqual(pointsOf(v), ["改了之後，任何人都看得出 @alice 和 @carol.tw 用的是同一張自然人憑證。這次會用掉一次改帳號的機會，之後還可以改 3 次。", ...POINTS]);
    assert.equal(v.button, "改成 @carol.tw");
    // The fifth.
    const last = cv(consequence([crow({ kind: "switch", username: "carol.tw", current: "alice", previous: "alice", switchesLeftAfter: 0 })]), "Threads");
    assert.ok(pointsOf(last)[0]!.endsWith("這次會用掉最後一次改帳號的機會。之後這個平台不能再改成別的帳號。"));
    // Withdrawn before, another account: a switch from the account withdrawn.
    const after = cv(consequence([crow({ kind: "switch", username: "carol.tw", current: null, previous: "bob", switchesLeftAfter: 4 })]), "Threads");
    assert.ok(pointsOf(after)[0]!.startsWith("改了之後，任何人都看得出 @bob 和 @carol.tw 用的是同一張自然人憑證。"));
  });

  test("one platform, everything withdrawn: 確認停用, the other first sentence, the record in the frame, the withdrawal's three points; 停用 @alice 的島民證明", () => {
    const v = cv(consequence([crow({ kind: "withdraw", username: "alice", current: "alice" })]), "Threads");
    assert.deepEqual([v.title, v.intro, v.agree], ["確認停用", "按下後，這張島民證明不再寫著任何帳號：", "停用即表示你接受{privacy_statement}。"]);
    assert.deepEqual(framedOf(v), { sentence: "停用這個 Threads 帳號的島民證明", account: "@alice", facts: FACTS });
    assert.deepEqual([v.listedTogether, v.withdrawStays], [false, false]);
    assert.deepEqual(pointsOf(v), ["停用後，在網站上搜尋 @alice，會找不到你的島民證明。之後想恢復，可以再簽署一次。", ...POINTS_WITHDRAW]);
    assert.equal(v.button, "停用 @alice 的島民證明");
  });

  test("more than one platform: each row with the platform's name and ID, the account, what happens; the same points", () => {
    const cq = consequence([
      crow({ platform: "test-example", row: EXAMPLE, kind: "first", username: "a-b" }),
      crow({ kind: "switch", username: "carol.tw", current: "alice", previous: "alice", switchesLeftAfter: 1 }),
    ]);
    assert.deepEqual(rowsOf(cq), [
      [EXAMPLE_NAME, "test-example", "a-b", ["第一次填上"]],
      ["Threads", "threads", "@carol.tw", ["改成別的帳號，原本是 @alice。", "這次會用掉一次改帳號的機會，之後還可以改 1 次。"]],
    ]);
    const v = cv(cq);
    assert.match(v.agree, /\{terms_of_use\}.*\{privacy_statement\}/);
    assert.deepEqual([v.title, v.intro, v.agree], ["確認公開", "按下後，會公開這張卡片的帳號清單：", COPY.app_sign.agree_publish]);
    assert.equal(v.framed, null);
    assert.equal(v.listedTogether, true);
    assert.equal(v.withdrawStays, false);
    assert.deepEqual(pointsOf(v), POINTS);
    assert.equal(v.button, "送出這份帳號清單");
    assert.equal(v.date, TODAY);
  });

  test("the kinds of a row", () => {
    const one = (r: ConsequenceRow) => rowsOf(consequence([r]))[0]![3];
    assert.deepEqual(one(crow({ kind: "refresh", username: "alice", current: "alice" })), ["不變"]);
    assert.deepEqual(one(crow({ kind: "refresh", username: "bob", current: null })), ["填回原本的帳號，不用掉次數"]);
    assert.deepEqual(one(crow({ kind: "withdraw", username: "alice", current: "alice" })), ["拿掉"]);
    // Withdrawn before, another account: a switch from the account withdrawn.
    assert.deepEqual(one(crow({ kind: "switch", username: "carol", current: null, previous: "bob", switchesLeftAfter: 4 })), ["改成別的帳號，原本是 @bob。", "這次會用掉一次改帳號的機會，之後還可以改 4 次。"]);
    // The third and the fourth: the switches left of the 5.
    assert.deepEqual(one(crow({ kind: "switch", username: "carol", current: "bob", previous: "bob", switchesLeftAfter: 2 })), ["改成別的帳號，原本是 @bob。", "這次會用掉一次改帳號的機會，之後還可以改 2 次。"]);
    // The fifth.
    assert.deepEqual(one(crow({ kind: "switch", username: "carol", current: "bob", previous: "bob", switchesLeftAfter: 0 })), ["改成別的帳號，原本是 @bob。", "這次會用掉最後一次改帳號的機會。之後這個平台不能再改成別的帳號。"]);
    // A platform the device does not know: the account as the server sent it, unchanged.
    assert.deepEqual(rowsOf(consequence([crow({ platform: "x-new", row: null, kind: "refresh", username: "alice-b", current: "alice-b" })])), [["x-new", "x-new", "alice-b", ["不變"]]]);
  });

  test("more than one platform, the button by the whole list: 更新島民證明 when nothing changes", () => {
    assert.equal(cv(consequence([crow({ kind: "refresh", username: "alice", current: "alice" })])).button, "更新島民證明");
    assert.equal(cv(consequence([crow({ kind: "refresh", username: "bob", current: null })])).button, "送出這份帳號清單");
    assert.equal(cv(consequence([crow({ kind: "refresh", username: "alice", current: "alice" }), crow({ platform: "test-example", row: EXAMPLE, kind: "withdraw", username: "a-b", current: "a-b" })])).button, "送出這份帳號清單");
  });

  test("more than one platform, an account withdrawn: its row, and that the record stays", () => {
    const cq = consequence([crow({ platform: "test-example", row: EXAMPLE, kind: "withdraw", username: "a-b", current: "a-b" }), crow({ kind: "refresh", username: "alice", current: "alice" })]);
    const v = cv(cq);
    assert.deepEqual(rowsOf(cq)[0], [EXAMPLE_NAME, "test-example", "a-b", ["拿掉"]]);
    assert.equal(v.withdrawStays, true);
    assert.equal(v.listedTogether, true);
  });

  test("more than one platform, everything withdrawn: the withdrawal's points, 停用這張島民證明", () => {
    const more = cv(consequence([crow({ kind: "withdraw", username: "alice", current: "alice" }), crow({ platform: "test-example", row: EXAMPLE, kind: "withdraw", username: "a-b", current: "a-b" })]));
    assert.deepEqual([more.title, more.intro, more.agree], ["確認停用", "按下後，這張島民證明不再寫著任何帳號：", "停用即表示你接受{privacy_statement}。"]);
    assert.deepEqual([more.listedTogether, more.withdrawStays, more.button], [false, false, "停用這張島民證明"]);
    assert.deepEqual(pointsOf(more), POINTS_WITHDRAW);
  });
});

describe("after the submission: your island proof (step 6), hang it (step 7)", () => {
  const ID = "7K2Q9FM4XD" + "0".repeat(42);
  function done(expected: ConsequenceRow[], kinds: Done["kinds"], o: Partial<Done> = {}): Done {
    const accounts = expected.filter((r) => r.kind !== "withdraw").map((r) => ({ platform: r.platform, username: r.username }));
    return {
      seq: 2,
      recordHash: "0".repeat(64),
      ordinal: 128,
      cardImageVersion: "5e3d92c8bbb9",
      facePermit: null,
      kinds,
      expected,
      mismatches: [],
      date: TODAY,
      scopedId: ID,
      shortId: "7K2Q9FM4XD",
      accounts,
      record: { scope_string: scopeOf("test"), scoped_id: ID, accounts: accounts.map((a) => ({ ...a, salt: "000G40R40M30E209185GR38E1W" })), challenge: `${TODAY}.x`, issuer: "G3", smt_root: "", circuit: "", proof: "" },
      ...o,
    };
  }
  const k = (platform: string, kind: ConsequenceRow["kind"], username: string, accountCards: number | null = 1) => ({ platform, kind, username, accountCards });

  test("the card had an account before, by its state when step 5 asked (#1002): the first screen after submission", () => {
    const rows: [ConsequenceRow, boolean][] = [
      [crow({ kind: "refresh", username: "alice", current: "alice" }), true],
      [crow({ kind: "switch", username: "carol.tw", current: "alice", previous: "alice" }), true],
      // After a withdrawal: the same account again, and another.
      [crow({ kind: "refresh", username: "alice", current: null }), false],
      [crow({ kind: "switch", username: "carol.tw", current: null, previous: "alice" }), false],
      [crow({ kind: "first", username: "alice", current: null }), false],
    ];
    for (const [row, had] of rows) {
      assert.equal(doneView(done([row], [k("threads", row.kind, row.username)]), "Threads").hadAccount, had, row.kind);
      assert.equal(doneView(done([row], null), "Threads").hadAccount, had, `${row.kind}, not said`);
    }
  });

  test("the steps there are: seven when an account is new or changed, six (nothing to hang) when none is, five when everything is withdrawn", () => {
    const first = [crow({ kind: "first", username: "alice" })];
    const same = [crow({ kind: "refresh", username: "alice", current: "alice" })];
    const again = [crow({ kind: "refresh", username: "alice", current: null })];
    const sw = [crow({ kind: "switch", username: "carol.tw", current: "alice", previous: "alice", switchesLeftAfter: 4 })];
    const all = [crow({ kind: "withdraw", username: "alice", current: "alice" })];
    const one = [crow({ platform: "test-example", row: EXAMPLE, kind: "withdraw", username: "a-b", current: "a-b" }), ...same];
    // Step 5, by what the list does.
    assert.deepEqual([first, same, again, sw, all, one].map((rows) => confirmSteps(consequence(rows))), [7, 6, 7, 7, 5, 7]);
    // After it, by what the server recorded.
    const steps = (expected: ConsequenceRow[], kinds: Done["kinds"], o: Partial<Done> = {}): number => doneView(done(expected, kinds, o), "Threads").steps;
    assert.equal(steps(first, [k("threads", "first", "alice")]), 7);
    assert.equal(steps(same, [k("threads", "refresh", "alice")]), 6);
    assert.equal(steps(again, [k("threads", "refresh", "alice")]), 7);
    assert.equal(steps(sw, [k("threads", "switch", "carol.tw")]), 7);
    assert.equal(steps(all, [k("threads", "withdraw", "alice", 0)]), 5);
    // Step 5 said nothing changes, the server recorded a switch: there is something to hang.
    assert.equal(steps(same, [k("threads", "switch", "alice")], { mismatches: ["threads"] }), 7);
    // Everything withdrawn, and what was recorded differs: a step more, that says so.
    assert.equal(steps(all, [k("threads", "withdraw", "bob", 0)], { mismatches: ["threads"] }), 6);
    // What was recorded could not be read: as step 5 said.
    assert.deepEqual([steps(same, null), steps(first, null), steps(all, null)], [6, 7, 5]);
  });

  test("the card's page is the link; the card lists the list after the record; the rows of the record", () => {
    const expected = [crow({ platform: "test-example", row: EXAMPLE, kind: "first", username: "a-b" }), crow({ kind: "refresh", username: "alice", current: "alice" })];
    const v = doneView(done(expected, [k("test-example", "first", "a-b"), k("threads", "refresh", "alice")]));
    assert.equal(v.link, "iamreal.tw/p/7K2Q9FM4XD");
    assert.equal(v.url, "https://iamreal.tw/p/7K2Q9FM4XD");
    assert.deepEqual(v.card, [
      { name: EXAMPLE_NAME, account: "a-b", raw: false },
      { name: "Threads", account: "@alice", raw: false },
    ]);
    assert.equal(t(v.record!), "有人用一張有效的自然人憑證，送出了這份帳號清單：");
    assert.deepEqual(
      v.rows.map((r) => [r.name, r.account, t(r.kind!), r.mismatch]),
      [
        [EXAMPLE_NAME, "a-b", "第一次填上", false],
        ["Threads", "@alice", "不變", false],
      ],
    );
    assert.equal(t(v.shortIdLine), "這張卡片的島民編號開頭是 7K2Q9FM4XD。");
    assert.equal(v.withdrawnLink, false);
    assert.deepEqual(v.otherCards, []);
  });

  test("the heading of hang it, and why: every account's profile, or with one platform this platform's; the card names the platforms only with more than one", () => {
    const expected = [crow({ kind: "first", username: "alice" })];
    const several = doneView(done(expected, [k("threads", "first", "alice")]), null);
    assert.deepEqual([t(several.hangTitle), t(several.why)], [COPY.hang.title, COPY.done.anyone]);
    assert.deepEqual(several.card, [{ name: "Threads", account: "@alice", raw: false }]);
    const one = doneView(done(expected, [k("threads", "first", "alice")]), "Threads");
    assert.deepEqual([t(one.hangTitle), t(one.why)], ["放到 Threads 個人檔案", "把連結貼到個人檔案，大家就看得到。"]);
    assert.deepEqual(one.card, [{ name: null, account: "@alice", raw: false }]);
  });

  test("where the links go: the QR code to /hang/ on the build's site, each account's profile, Threads' page to post the link from", () => {
    const expected = [crow({ platform: "test-example", row: EXAMPLE, kind: "first", username: "a-b" }), crow({ kind: "first", username: "alice" })];
    const v = doneView(done(expected, [k("test-example", "first", "a-b"), k("threads", "first", "alice")]));
    assert.equal(v.hangUrl, "https://iamreal.tw/hang/7K2Q9FM4XD");
    // test-example has no public page.
    // The short words on the button, whose profile told to a screen reader.
    assert.deepEqual(v.profiles.map((p) => [t(p.label), t(p.told), p.url]), [["打開 Threads", "打開 @alice 的 Threads 個人檔案", "https://www.threads.com/@alice"]]);
    // More than one platform: the second thing is pasting on Threads, the platform its steps are of.
    assert.equal(t(v.pasteTitle), "到 Threads 貼上");
    // The sentence with the card's ordinal and its Threads account, and on the line under it the card's page with its preview's version.
    const text = encodeURIComponent("我取得了第 128 張島民證明，表示 Threads 的 @alice 是台灣人。\nhttps://iamreal.tw/p/7K2Q9FM4XD?v=5e3d92c8bbb9");
    assert.deepEqual(
      v.shares.map((sh) => [t(sh.button), sh.url]),
      [["分享到 Threads", `https://www.threads.com/intent/post?text=${text}`]],
    );
    assert.equal(v.showRecord, false);
  });

  test("the card in words for a screen reader: the sentence, the ordinal and the day the card writes; without an ordinal, the sentence without one (#923)", () => {
    const said = (o: Partial<Done>, rows: ConsequenceRow[] = [crow({ kind: "first", username: "alice" })]): string => doneView(done(rows, [], o)).said;
    const day = done([], []).date;
    assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(said({}), `島民證明卡：有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人。第 128 張。${day} 簽署。`);
    assert.equal(said({ ordinal: 1284 }), `島民證明卡：有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人。第 1,284 張。${day} 簽署。`);
    assert.equal(said({ ordinal: null }), `島民證明卡：有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人。${day} 簽署。`);
  });

  test("the text suggested for sharing: the card's ordinal, with a comma every three digits; without an ordinal, the sentence without a number; the account the card declares on Threads", () => {
    const expected = [crow({ kind: "first", username: "alice" })];
    const shared = (ordinal: number | null, rows: ConsequenceRow[] = expected): string => {
      const url = new URL(doneView(done(rows, [], { ordinal })).shares[0]!.url);
      assert.deepEqual([...url.searchParams.keys()], ["text"]);
      const [sentence, link] = url.searchParams.get("text")!.split("\n");
      assert.equal(link, "https://iamreal.tw/p/7K2Q9FM4XD?v=5e3d92c8bbb9");
      return sentence!;
    };
    assert.equal(shared(1), "我取得了第 1 張島民證明，表示 Threads 的 @alice 是台灣人。");
    assert.equal(shared(999), "我取得了第 999 張島民證明，表示 Threads 的 @alice 是台灣人。");
    assert.equal(shared(1284), "我取得了第 1,284 張島民證明，表示 Threads 的 @alice 是台灣人。");
    assert.equal(shared(1234567), "我取得了第 1,234,567 張島民證明，表示 Threads 的 @alice 是台灣人。");
    assert.equal(shared(null), "我取得了一張島民證明，表示 Threads 的 @alice 是台灣人。");
    // The account this submission declares on Threads, as the card writes it: after a switch, the new one.
    assert.equal(shared(128, [crow({ kind: "switch", username: "carol.tw" })]), "我取得了第 128 張島民證明，表示 Threads 的 @carol.tw 是台灣人。");
    assert.equal(shared(128, [crow({ platform: "test-example", row: EXAMPLE, kind: "first", username: "a-b" }), crow({ kind: "refresh", username: "alice" })]), "我取得了第 128 張島民證明，表示 Threads 的 @alice 是台灣人。");
    // A card with no account on Threads has nothing to share there.
    assert.deepEqual(doneView(done([crow({ platform: "test-example", row: EXAMPLE, kind: "first", username: "a-b" })], [])).shares, []);
  });

  test("the link shared carries the version of the card page's preview; the link for the profiles never does", () => {
    const expected = [crow({ kind: "first", username: "alice" })];
    const sharedLink = (o: Partial<Done>): string => new URL(doneView(done(expected, [k("threads", "first", "alice")], o)).shares[0]!.url).searchParams.get("text")!.split("\n")[1]!;
    assert.equal(sharedLink({ cardImageVersion: "0a1b2c3d4e5f" }), "https://iamreal.tw/p/7K2Q9FM4XD?v=0a1b2c3d4e5f");
    // No version in the answer (the page has no image of its own, or the answer was lost): the card's page alone.
    assert.equal(sharedLink({ cardImageVersion: null }), "https://iamreal.tw/p/7K2Q9FM4XD");
    const v = doneView(done(expected, [k("threads", "first", "alice")]));
    assert.deepEqual([v.link, v.url], ["iamreal.tw/p/7K2Q9FM4XD", "https://iamreal.tw/p/7K2Q9FM4XD"]);
  });

  test("the record's line: the list, or with one platform the account", () => {
    const expected = [crow({ kind: "first", username: "alice" })];
    assert.equal(t(doneView(done(expected, [k("threads", "first", "alice")]), null).record!), "有人用一張有效的自然人憑證，送出了這份帳號清單：");
    assert.equal(t(doneView(done(expected, [k("threads", "first", "alice")]), "Threads").record!), "有人用一張有效的自然人憑證，填上了這個帳號：");
    // Everything withdrawn, one platform or not: the line of a withdrawal.
    const all = [crow({ kind: "withdraw", username: "alice", current: "alice" })];
    assert.equal(t(doneView(done(all, [k("threads", "withdraw", "alice", 0)]), "Threads").record!), "有人用一張有效的自然人憑證，停用了這張島民證明：");
  });

  test("an account withdrawn, the list not empty: its link can be taken down; the withdrawn account in the record", () => {
    const expected = [crow({ platform: "test-example", row: EXAMPLE, kind: "withdraw", username: "a-b", current: "a-b" }), crow({ kind: "refresh", username: "alice", current: "alice" })];
    const v = doneView(done(expected, [k("test-example", "withdraw", "a-b", 0), k("threads", "refresh", "alice")]));
    assert.equal(v.withdrawnLink, true);
    assert.deepEqual(v.card, [{ name: "Threads", account: "@alice", raw: false }]);
    assert.deepEqual(v.rows.map((r) => [r.account, t(r.kind!)]), [["a-b", "拿掉"], ["@alice", "不變"]]);
  });

  test("everything withdrawn: no card, nothing to share or hang; the record line of a withdrawal", () => {
    const all = [crow({ kind: "withdraw", username: "alice", current: "alice" })];
    const v = doneView(done(all, [k("threads", "withdraw", "alice", 0)]));
    assert.equal(v.withdrawAll, true);
    assert.deepEqual([v.card, v.shares, v.profiles], [[], [], []]);
    assert.equal(t(v.record!), "有人用一張有效的自然人憑證，停用了這張島民證明：");
  });

  test("other cards declare an account of the list: one sentence for each", () => {
    const expected = [crow({ platform: "test-example", row: EXAMPLE, kind: "first", username: "a-b" }), crow({ kind: "first", username: "alice" })];
    const v = doneView(done(expected, [k("test-example", "first", "a-b", 1), k("threads", "first", "alice", 2)]));
    assert.deepEqual(v.otherCards.map(t), [fill(COPY.done.other_cards, { account: "@alice" })]);
    // A number the device could not read, or a withdrawal still declared by others: no sentence.
    assert.deepEqual(doneView(done(expected, [k("test-example", "first", "a-b", null), k("threads", "first", "alice", null)])).otherCards, []);
  });

  test("the kinds could not be read: the card and the link, the date and the one sentence", () => {
    const v = doneView(done([crow({ kind: "first", username: "alice" })], null));
    assert.equal(v.record, null);
    assert.equal(v.kindsUnreadable, true);
    assert.deepEqual(v.rows, []);
    assert.deepEqual(v.card, [{ name: "Threads", account: "@alice", raw: false }]);
    assert.equal(v.link, "iamreal.tw/p/7K2Q9FM4XD");
  });

  test("the server recorded something else than step 5 said: the server's kind, and the code", () => {
    // Step 5 said the account stays (a card's state that hid the switch); the server recorded a switch.
    const expected = [crow({ kind: "refresh", username: "bob", current: "bob" })];
    const v = doneView(done(expected, [k("threads", "switch", "bob")], { mismatches: ["threads"] }));
    // kinds.switch names the account the screen took for the current one.
    assert.deepEqual(v.rows.map((r) => [r.account, t(r.kind!), r.mismatch]), [["@bob", "改成別的帳號，原本是 @bob。", true]]);
    // Only now is what the proof log recorded shown.
    assert.equal(v.showRecord, true);
    // On top, before the title; under the row what step 5 said, and that a switch was used.
    assert.equal(t(v.mismatch!), "公開的紀錄和你確認時畫面說的不同。請看下面標出來的地方。");
    assert.deepEqual(
      v.rows.map((r) => [t(r.expected!), r.switchUsed]),
      [["確認時畫面說的是：不變", true]],
    );
    // A platform the server reports and step 5 did not, and the other way round.
    const w = doneView(done([crow({ kind: "refresh", username: "alice", current: "alice" })], [k("test-example", "withdraw", "a-b", 0)], { mismatches: ["test-example", "threads"] }));
    assert.deepEqual(w.rows.map((r) => [r.platform, r.kind === null ? null : t(r.kind), r.mismatch]), [["test-example", "拿掉", true], ["threads", null, true]]);
    assert.deepEqual(
      w.rows.map((r) => [t(r.expected!), r.switchUsed]),
      [
        ["確認時畫面說的是：沒有這個平台", false],
        ["確認時畫面說的是：不變", false],
      ],
    );
    // No difference: nothing of it.
    const same = doneView(done(expected, [k("threads", "refresh", "bob")]));
    assert.equal(same.mismatch, null);
    assert.equal(same.showRecord, false);
    assert.ok(same.rows.every((r) => r.expected === null && !r.switchUsed));
  });

  test("a switch recorded where step 5 said a switch too: not 'a switch was used' again", () => {
    const expected = [crow({ kind: "switch", username: "bob", current: "alice", previous: "alice", switchesLeftAfter: 3 })];
    const v = doneView(done(expected, [k("threads", "switch", "carol")], { mismatches: ["threads"] }));
    assert.deepEqual(v.rows.map((r) => r.switchUsed), [false]);
  });

  test("an answer the device could not read at all (a 201): that sentence, no rows, the text to share without a number", () => {
    const v = doneView(done([crow({ kind: "first", username: "alice" })], null, { seq: null, recordHash: null, ordinal: null, cardImageVersion: null }));
    assert.equal(v.kindsUnreadable, true);
    assert.deepEqual(v.rows, []);
    assert.equal(new URL(v.shares[0]!.url).searchParams.get("text"), "我取得了一張島民證明，表示 Threads 的 @alice 是台灣人。\nhttps://iamreal.tw/p/7K2Q9FM4XD");
  });

  test("an account of a platform the device does not know is shown as it is (spaces kept)", () => {
    const row = slot(null, { platform: "x-new", current: "a  b ", lastDeclared: "a  b " });
    const a = editListView(status([row]));
    assert.deepEqual([a.rows[0]!.current, a.rows[0]!.raw, a.rows[0]!.name], ["a  b ", true, "x-new"]);
    const d4 = accountsView(status([row]));
    assert.deepEqual(d4.mode === "declared" ? d4.current.map((c) => [c.account, c.raw]) : null, [["a  b ", true]]);
    const cq = consequence([crow({ platform: "x-new", row: null, kind: "refresh", username: "a  b ", current: "a  b " })]);
    assert.deepEqual(cv(cq).rows.map((r) => [r.account, r.raw]), [["a  b ", true]]);
    const d = doneView(done(cq.rows, [k("x-new", "refresh", "a  b ")]));
    assert.deepEqual(d.card, [{ name: "x-new", account: "a  b ", raw: true }]);
    assert.deepEqual(d.rows.map((r) => [r.account, r.raw]), [["a  b ", true]]);
  });
});

describe("choosing a face after the submission (card-proof.md, your island proof and the faces)", () => {
  test("the permit is over, or there was none: faces.expired", () => {
    assert.deepEqual(facesExpired(), { template: "要換卡面，請再用自然人憑證簽署一次。", values: {} });
  });

  test("another failure: the code alone, with the request ID when there is one", () => {
    assert.deepEqual(faceFailure("rate_limited", null), { code: "rate_limited" });
    assert.deepEqual(faceFailure("busy", "3f9c2a7e5b1d4c80"), { code: "busy", requestId: "3f9c2a7e5b1d4c80" });
  });
});
