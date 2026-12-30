// Which sentence of the copy the screen shows for each reason the flow
// stopped (web/README.md, the table of stops) and under which item of the
// lists; what each item of the two lists shows; the card's list and what
// each row says (step 4 of design/copy/card-proof.md); the list to be
// signed (step 5); after the submission (steps 6 and 7). Pure functions,
// tested in Node (test/ui.test.ts). Where the copy has no sentence, the screen shows the
// code alone: `{ code }`.
import type { AcceptedKind } from "../api.ts";
import type { CardStatus, Consequence, ConsequenceRow, Done, Progress, SlotStatus, Stop } from "../flow.ts";
import { KNOWN_PLATFORMS, SITE_DOMAIN, cardPath, handle, hangPath, presentationOf } from "../platforms.ts";
import type { KeyDownloadProgress } from "../prover/prover.ts";
import { COPY, type Values, fill, thousands } from "./copy.ts";

export interface Sentence {
  template: string;
  values: Values;
}

/** The one help link of steps 1 to 5 (links.prepare, after stops.component_unreachable): to the site's page /prepare. The other link under a stop, stops.report, is `report`. */
export type HelpTopic = "prepare";

export type Message =
  | (Sentence & {
      /** Sentences after it, each on a line of its own. */
      more?: Sentence[];
      /** A link to the site's page after the sentence. */
      link?: HelpTopic;
      /** The server's X-Request-Id, shown on the next line. */
      requestId?: string;
      /** The screen offers the retry button (the same record, sent again). */
      retry?: boolean;
      /** stops.report under it: the stop is an error the cardholder can report (`reportable`). */
      report?: boolean;
    })
  /** No sentence in the copy: the screen shows the code. */
  | { code: string; requestId?: string; report?: boolean };

const s = COPY.stops;
const say = (template: string, values: Values = {}): Sentence => ({ template, values });

/** The card is at the server's limit of a day, `limit` (`card-state`'s `daily_limit`): the sentence says it. */
const dailyLimitSentence = (limit: number): Sentence => say(s.daily_limit, { daily_limit: limit });
/** The same, from a stop; without the limit there is no number to say, and the screen shows the code alone. */
const dailyLimitMessage = (limit: number | undefined): Message => (limit === undefined ? { code: "daily_limit" } : dailyLimitSentence(limit));

/**
 * Codes of a submission the server did not accept, which the copy has no
 * sentence of their own for (design/copy/card-proof.md, step 5, the row of the other codes,
 * the codes other than the rows below it; `platform`, a list naming a
 * platform the proof log does not accept, is one of them).
 */
const REJECTED = new Set(["scope", "platform", "malformed", "challenge_attempts", "proof", "root", "date_order"]);

/** The format hint of a platform (design/copy/card-proof.json, `formats`); null if the copy has none. */
export function formatHint(platform: string): Sentence | null {
  const key = presentationOf(platform)?.formatHint ?? null;
  const hint = key === null ? undefined : (COPY.formats as Record<string, string>)[key];
  return hint === undefined ? null : say(hint);
}

/**
 * Whether a stop is an error the cardholder can report, with stops.report
 * to the feedback page under its sentence (design/copy/card-proof.md, step 5, the request ID and stops.report).
 * Every stop is, but these: the server taking no card proof for now
 * (`paused`) or too many people (429, `busy`), which are no fault; nor a
 * hint about what was typed or clicked (a wrong PIN, which its own sentences say what to do about, a PIN the bridge does
 * not send, a blocked window, an account's format, a list that cannot be
 * sent), nor the PIN's 5 minutes running out.
 */
function reportable(stop: Stop): boolean {
  switch (stop.code) {
    case "card":
      return stop.card !== "pin_incorrect" && stop.card !== "popup_blocked" && !(stop.card === "card_error" && stop.detail === "pin_characters");
    case "server":
      return stop.server !== "paused" && stop.server !== "rate_limited" && stop.server !== "busy";
    case "username":
    case "blocked":
    case "idle":
      return false;
    // Every other stop, the page's own mistakes (`state`) too.
    default:
      return true;
  }
}

/**
 * The message for a stop. `submitFailed`: the flow's phase is
 * "submit_failed" (the submission did not get through and can be sent
 * again as it is).
 */
export function stopMessage(stop: Stop, submitFailed = false, slot?: SlotStatus): Message {
  const m = messageOf(stop, submitFailed, slot);
  return reportable(stop) ? { ...m, report: true } : m;
}

/** The message for a stop, before `reportable` adds stops.report. */
function messageOf(stop: Stop, submitFailed: boolean, slot?: SlotStatus): Message {
  switch (stop.code) {
    case "card":
      switch (stop.card) {
        case "component_unreachable":
          return { ...say(s.component_unreachable), link: "prepare" };
        case "no_reader":
          return say(s.no_reader);
        case "no_card":
          return say(s.no_card);
        case "pin_incorrect": {
          // The card proof ended and the screen is back at step 2 (card-proof.md, step 2, after a wrong PIN): what
          // happened, the tries the card's reader said are left (nothing of a number it did not say), what to do.
          const r = COPY.read;
          const tries = stop.triesLeft === 2 ? r.pin_tries_2 : stop.triesLeft === 1 ? r.pin_tries_1 : r.pin_tries_unknown;
          return { ...say(r.pin_incorrect), more: [say(tries), say(r.pin_check)] };
        }
        case "popup_blocked":
          return say(COPY.common.popup_blocked);
        case "card_locked":
          return say(s.card_locked);
        case "card_error":
          // A PIN the bridge does not send (hipki.ts) has a sentence of its own.
          if (stop.detail === "pin_characters") return say(COPY.pin.pin_characters);
          return say(s.card_error, { code: stop.detail || "card_error" });
      }
      break;
    case "certificate":
      switch (stop.problem) {
        case "expired":
          return stop.notAfter ? say(s.expired, { expiry_date: stop.notAfter }) : { code: "expired" };
        case "not_yet_valid":
          return stop.notBefore ? say(s.not_yet_valid, { valid_from: stop.notBefore }) : { code: "not_yet_valid" };
        case "not_citizen_primary":
          return say(s.not_citizen_primary);
        case "unsupported_format":
          return say(s.unsupported_format);
        case "ambiguous_certificate":
          return say(s.two_certificates);
        case "unknown_issuer":
          return say(s.unknown_issuer);
        case "no_certificate":
          return say(s.no_certificate);
      }
      break;
    case "revocation":
      switch (stop.problem.code) {
        case "crl_stale":
          return say(s.crl_stale, { crl_days: stop.problem.days });
        case "crl_rollback":
          return say(s.crl_rollback);
        case "crl_unavailable":
          return say(stop.problem.network ? s.web_crl_download : s.web_crl_unavailable, { code: stop.problem.code });
        case "crl_hash":
        case "crl_unusable":
          return say(s.web_crl_unavailable, { code: stop.problem.code });
      }
      break;
    case "revoked":
      return say(s.revoked);
    case "card_signature":
      return say(s.card_error, { code: "card_signature" });
    case "redacted_current":
      return say(stop.switchesLeft ? COPY.accounts.redacted_current : COPY.accounts.redacted_exhausted);
    case "challenge_malformed":
      return say(s.server_unreadable, { code: "challenge_malformed" });
    case "challenge_not_today":
      return say(s.date_mismatch);
    case "artifact":
      return say(s.artifact);
    case "engine":
      return say(s.web_engine);
    case "proof_check":
      return say(s.proof_check);
    case "username":
      // The platform's hint; for a platform the copy has no hint for, the general sentence.
      return formatHint(stop.platform) ?? say(COPY.accounts.format_no_hint);
    case "server": {
      const id = stop.requestId ? { requestId: stop.requestId } : {};
      // The server takes no card proof for now (docs/api/card-proof.md, `paused`): not a failure to send again.
      if (stop.server === "paused") return { ...say(stop.proofUntrusted ? s.paused_proof_untrusted : s.paused), ...id };
      // Too many people (429, or 503 `busy`; ADR-0026): the same request can be sent again, the card not read again.
      if (stop.server === "rate_limited" || stop.server === "busy") return { ...say(s.too_many), retry: true, ...id };
      if (stop.server === "unknown_redacted_platform") return say(COPY.accounts.redacted_unknown);
      if (stop.server === "account_redacted") return { ...say(s.account_redacted), ...id };
      if (submitFailed) return { ...say(s.submit_failed), retry: true, ...id };
      if (stop.server === "challenge_unknown") return { ...say(s.challenge_expired), ...id };
      // The server's newest CRL is more than 3 days old (docs/api/card-proof.md).
      if (stop.server === "crl_stale") return { ...say(s.server_crl_stale), ...id };
      // The record rules, when the card's state changed since it was asked.
      // The number is the server's limit as the card's state had it; without it, the code alone.
      if (stop.server === "daily_limit") return { ...dailyLimitMessage(stop.recordsPerDay), ...id };
      if (stop.server === "switch_limit") return { ...say(s.switch_limit), ...id };
      if (stop.server === "empty") return { ...say(s.empty), ...id };
      // A record was accepted for this card proof's challenge: it may be public.
      if (stop.server === "challenge_used") return { ...say(s.challenge_used, { code: stop.server }), ...id };
      if (REJECTED.has(stop.server)) return { ...say(s.rejected, { code: stop.server }), ...id };
      return { ...say(s.server_unreadable, { code: stop.server }), ...id };
    }
    case "blocked":
      // The list is empty and the card declares nothing: accounts.need_one
      if (stop.reason === "empty") return say(COPY.accounts.need_one);
      // The screen offers no change on a day the card is at the server's limit; the engine refuses one too.
      if (stop.reason === "daily_limit") return dailyLimitMessage(stop.recordsPerDay);
      // Another account typed on a row whose 5 switches are used up (switch_limit).
      if (slot && typeof slot.lastDeclared === "object" && slot.lastDeclared !== null) return say(COPY.accounts.row_used_up, { switches_used: slot.switchCount });
      return say(COPY.accounts.row_cannot_switch);
    // The wait for the second signature ran out: the screen is back at step 1.
    case "idle":
      return say(COPY.before.idle);
    // No sentence in the copy: a step called out of order.
    case "state":
      break;
  }
  return { code: stop.code };
}

// The two lists ----------------------------------------------------------------------

/** What an item of a list shows after it: nothing yet, in progress, done, stopped here (common.working, done, halted). */
export type ItemState = "" | "now" | "done" | "halt";

export interface ListItem {
  /** The key of its label in the copy's group (read or progress). */
  key: string;
  /** Detail shown and announced while the item is in progress. */
  workingDetail?: string;
  /** The engine's Progress events that, all seen, complete the item. */
  doneWhen: readonly Progress[];
}

/**
 * Step 2, reading the card (design/copy/card-proof.md, step 2). The
 * file preparation and CRL checks run independently after the card is read.
 */
export const READ_ITEMS = [
  { key: "component", doneWhen: ["component"] },
  { key: "reader", doneWhen: ["certificates"] },
  { key: "certificate", doneWhen: ["certificates"] },
  { key: "check", doneWhen: ["certificate"] },
  { key: "download", doneWhen: ["config", "prepared", "crl_started"] },
  { key: "crl", doneWhen: ["crl", "tree"] },
] as const satisfies readonly ListItem[];

export type ReadItem = typeof READ_ITEMS[number]["key"];

/** Step 5, in progress. The last item is done when the card proof is. */
export const PROGRESS_ITEMS: readonly ListItem[] = [
  { key: "server", doneWhen: ["challenge"] },
  { key: "sign", doneWhen: ["signed"] },
  { key: "witness", doneWhen: ["witness"] },
  { key: "prove", doneWhen: ["proved"] },
  { key: "submit", doneWhen: [], workingDetail: COPY.progress.submit_detail },
];

/**
 * Under which item of step 2's list a stop is written (the table of
 * where it stops, card-proof.md step 2); null if the table has no row for it (the
 * screen then writes it under the first item not done).
 */
export function readItemOf(stop: Stop): ReadItem | null {
  switch (stop.code) {
    case "card":
      if (stop.card === "component_unreachable") return "component";
      if (stop.card === "no_reader" || stop.card === "no_card") return "reader";
      if (stop.card === "card_locked" || stop.card === "card_error") return "certificate";
      return null;
    case "certificate":
      return stop.problem === "no_certificate" ? "certificate" : "check";
    case "engine":
      return stop.operation === "tree" ? "crl" : "download";
    // This row includes config, the proof engine, the witness calculator and the proving key.
    case "artifact":
    case "server":
      return "download";
    case "revocation":
    case "revoked":
      return "crl";
    default:
      return null;
  }
}

/**
 * What each item shows. An item shows done only once every item above it
 * has (the engine does some at once; the list reads top to bottom). While
 * the step runs, the first item not done shows in progress; when it stopped,
 * the item `stoppedAt` shows stopped here and the items after it nothing.
 */
export function itemStates(items: readonly ListItem[], seen: ReadonlySet<Progress>, o: { running: boolean; stoppedAt: number | null; allDone?: boolean }): ItemState[] {
  const out: ItemState[] = [];
  let prefixDone = true;
  for (const [i, item] of items.entries()) {
    const done = o.allDone === true || (item.doneWhen.length > 0 && item.doneWhen.every((p) => seen.has(p)));
    prefixDone = prefixDone && done;
    if (o.stoppedAt !== null) {
      out.push(i < o.stoppedAt ? (prefixDone ? "done" : "") : i === o.stoppedAt ? "halt" : "");
    } else if (prefixDone) {
      out.push("done");
    } else {
      out.push(o.running && (i === 0 || out[i - 1] === "done") ? "now" : "");
    }
  }
  return out;
}

/** The CRL check can start or finish while the files are still being prepared. */
export function readItemStates(seen: ReadonlySet<Progress>, o: { running: boolean; stoppedAt: ReadItem | null; allDone?: boolean }): ItemState[] {
  const states = itemStates(READ_ITEMS, seen, { ...o, stoppedAt: o.stoppedAt === null ? null : READ_ITEMS.findIndex((item) => item.key === o.stoppedAt) });
  const crl = READ_ITEMS.findIndex((item) => item.key === "crl");
  if (!o.allDone && o.stoppedAt !== "crl") {
    states[crl] = seen.has("tree") ? "done" : o.running && seen.has("crl_started") ? "now" : "";
  }
  return states;
}

export function downloadDetails({ received, total }: KeyDownloadProgress): string {
  const mb = Math.floor(received / 100_000) / 10;
  return total === null
    ? fill(COPY.read.downloaded, { received: mb })
    : fill(COPY.read.downloaded_total, { received: mb, total: Math.floor(total / 100_000) / 10 });
}

/**
 * The buttons under step 5's list when it stopped (design/copy/card-proof.md,
 * in progress). `phase`: the flow's phase after the stop.
 *
 *   back        progress.back: the PIN is still in the engine ("chosen": the
 *               browser blocked the window of the second signature), so the
 *               confirm screen's button works again
 *   read_again  read.read_again: the engine dropped the PIN (every other
 *               stop: the flow ended, or the second signature was made); the
 *               card proof starts again from reading the card
 *   retry       progress.retry, besides: the submission did not get through
 *               ("submit_failed") and can be sent again as it is; or the
 *               server said too many people when the challenge was asked
 *               ("chosen"): it is asked again, the card signs, no PIN typed again
 */
export function progressButtons(phase: string, stop?: Stop): ("back" | "read_again" | "retry" | "restart")[] {
  // The server takes no card proof for now: reading the card again or sending again meets the same answer.
  if (stop?.code === "server" && stop.server === "paused") return ["restart"];
  // Too many people when the challenge was asked: nothing was signed, the PIN is kept; the challenge asked again.
  if (phase === "chosen" && stop?.code === "server" && (stop.server === "rate_limited" || stop.server === "busy")) return ["back", "retry"];
  if (phase === "chosen") return ["back"];
  if (phase === "submit_failed") return ["read_again", "retry"];
  return ["read_again"];
}

/** The first item not done (where a step that runs in order stopped). */
export function firstNotDone(states: readonly ItemState[]): number {
  const i = states.findIndex((st) => st !== "done");
  return i < 0 ? states.length - 1 : i;
}

// One platform -------------------------------------------------------------------------

/**
 * Whether the screens speak of one platform (design/copy/card-proof.md,
 * the section on one platform): the server's table has one platform the
 * device knows, and the card has no account on a platform the device does
 * not know (one there counts as more than one). The platform's name (the
 * device's own, src/platforms.ts) if so; null otherwise.
 */
export function onePlatform(st: Pick<CardStatus, "tablePlatforms" | "slots">): string | null {
  if (st.tablePlatforms.length !== 1 || !st.slots.every((sl) => sl.row !== null)) return null;
  return presentationOf(st.tablePlatforms[0]!)?.name ?? null;
}

export interface BeforeView {
  /** before.one_proof, with more than one platform; null with one (what the proof says and that it is public is step 5's first sentence). */
  oneProof: Sentence | null;
  /** before.listed_together: more than one platform. */
  listedTogether: boolean;
}

/** Step 3's sentences that speak of the card's accounts. */
export interface PinView {
  /** pin.purpose, or pin.purpose_single with one platform. */
  purpose: Sentence;
  /** pin.signing, or pin.signing_single with one platform. */
  signing: Sentence;
}

/**
 * Step 3. The card's accounts are not known yet: as step 1, it goes by the
 * platforms the device has its own definition of; with one, the sentences
 * name it (card-proof.md, step 3).
 */
export function pinView(known: ReadonlySet<string> = KNOWN_PLATFORMS): PinView {
  const p = COPY.pin;
  const only = known.size === 1 ? (presentationOf([...known][0]!)?.name ?? null) : null;
  if (only === null) return { purpose: say(p.purpose), signing: say(p.signing) };
  return { purpose: say(p.purpose_single, { platform: only }), signing: say(p.signing_single, { platform: only }) };
}

/**
 * Step 1. There is no platform table yet, nor the card's accounts: it goes
 * by the platforms the device has its own definition of (src/platforms.ts).
 */
export function beforeView(known: ReadonlySet<string> = KNOWN_PLATFORMS): BeforeView {
  return known.size === 1 ? { oneProof: null, listedTogether: false } : { oneProof: say(COPY.before.one_proof), listedTogether: true };
}

export interface ChooseView {
  /** choose.reader_on_computer: where the reader's way is, on this build's site. */
  readerOnComputer: Sentence;
  /** The address in that sentence as a link: the phone's page has it, to copy or share to a computer. */
  proofUrl: string;
}

/** The page before step 1, where a site has an app domain (card-proof.md, the choice of a way): the site the build's links are written with. */
export function chooseView(domain: string = SITE_DOMAIN): ChooseView {
  const address = `${domain}/proof`;
  return { readerOnComputer: say(COPY.choose.reader_on_computer, { proof_address: address }), proofUrl: `https://${address}` };
}

// Step 4: the card's list ------------------------------------------------------------

/** Whole days from `from` to `to` (YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);
}

/**
 * A platform's name on the screen: the device's own (src/platforms.ts), not
 * the display name of the server's table; for a platform the device does
 * not know (`row` null), its ID.
 */
export function platformName(slot: { platform: string; row: unknown }): string {
  return (slot.row === null ? null : presentationOf(slot.platform)?.name) ?? slot.platform;
}

export interface AccountRowView {
  platform: string;
  /** The display name, or the platform ID for a platform the device does not know. */
  name: string;
  /** What the screen writes before the account (`@`); "" for a platform the device does not know (shown as the server sent it). */
  prefix: string;
  /** An account of a platform the device does not know: shown exactly as the server sent it, spaces included. */
  raw: boolean;
  /** The account the row holds now ("" for none): what the field starts with. */
  current: string;
  /** A field the cardholder can type in; false for a platform the device does not know (kept as it is), and on a day with 3 records. */
  editable: boolean;
  /** accounts.preview: the platform has a public page for an account. */
  preview: boolean;
  /** The lines under the row (design/copy/card-proof.md, step 4, the table of the line under each row). */
  lines: Sentence[];
}

/**
 * never: the card has no valid record; declared: it declares at least one
 * account now; nothing: it declared before and withdrew everything.
 */
export type AccountsState = "never" | "declared" | "nothing";

/** Step 4 as rows to fill: the card declares nothing, or (more than one platform) the list opened with accounts.edit_list. */
export interface FillView {
  mode: "fill";
  state: AccountsState;
  /** accounts.title, or with one platform accounts.title_single. */
  title: Sentence;
  /** The lines above the list. */
  lead: Message[][];
  rows: AccountRowView[];
  /** The lines below the list, before the button; each line one or two sentences. Nothing follows them: the card proof's screens link to no other page. */
  notes: Sentence[][];
  /** 3 records of the card today: the list as it is, this sentence, and accounts.restart only. */
  dailyLimit: Sentence | null;
}

/** Step 4 when the card declares accounts: what it declares, accounts.refresh, and the other actions. */
export interface DeclaredView {
  mode: "declared";
  state: "declared";
  title: Sentence;
  /** The accounts declared now, under accounts.declared_now: `name` null with one platform; `line` for a platform the device does not know. */
  current: { platform: string; name: string | null; account: string; raw: boolean; line: Sentence | null }[];
  /** accounts.last_proof, or accounts.last_proof_today. */
  last: Message;
  /** Under accounts.refresh: accounts.refresh_note. */
  refreshNote: Sentence;
  /** accounts.switch: one platform, not on a day with 3 records. */
  switchAccount: boolean;
  /** accounts.withdraw, naming the account: one platform, not on a day with 3 records. */
  withdraw: Sentence | null;
  /** accounts.edit_list in place of the two: more than one platform, not on a day with 3 records. */
  editList: boolean;
  /** 3 records of the card today: the accounts as they are, this sentence, and accounts.restart only. */
  dailyLimit: Sentence | null;
}

export type AccountsView = FillView | DeclaredView;

/** Step 4 after accounts.switch (one platform, the card declares an account). */
export interface SwitchView {
  title: Sentence;
  /** accounts.declared_inline */
  intro: Sentence;
  /** The field, empty; null when no switch is left. */
  row: AccountRowView | null;
  /** Below the field: what changing it does and the switches left after it; or that no switch is left. */
  lines: Sentence[];
  /** accounts.preview_note_single_counted (accounts.preview_note with several platforms); null without a field or a preview. */
  previewNote: Sentence | null;
}

/** The lines under one row (step 4, the table of the line under each row). */
export function rowLines(slot: SlotStatus): Sentence[] {
  const a = COPY.accounts;
  if (slot.row === null) return [say(a.row_unknown_platform)];
  if (slot.lastDeclared === null) return [say(a.row_unused)];
  const used = slot.switchCount;
  // The switches left by the record rules: 5 minus the switches used.
  const count =
    used === 0
      ? say(a.row_no_switches_yet, { switches_left: slot.switchesLeft })
      : slot.switchesLeft > 0
        ? say(a.row_switches, { switches_used: used, switches_left: slot.switchesLeft })
        : say(a.row_used_up, { switches_used: used });
  const lines: Sentence[] = [];
  if (typeof slot.lastDeclared !== "string") return [count];
  const last = handle(slot.platform, slot.lastDeclared);
  if (slot.current === null) lines.push(say(a.row_withdrawn, { last_declared: last }));
  lines.push(count);
  if (slot.switchesLeft === 0) lines.push(slot.current !== null ? say(a.row_can_clear) : say(a.row_only_back, { last_declared: last }));
  return lines;
}

/** The title of step 4: with one platform (onePlatform), it names it. */
function accountsTitle(single: string | null): Sentence {
  return single !== null ? say(COPY.accounts.title_single, { platform: single }) : say(COPY.accounts.title);
}

/** A row of the list to fill; `lines` whether the row says its counts. */
function rowView(slot: SlotStatus, o: { daily: boolean; lines: boolean; current?: string }): AccountRowView {
  return {
    platform: slot.platform,
    name: platformName(slot),
    prefix: slot.row === null ? "" : (presentationOf(slot.platform)?.prefix ?? ""),
    raw: slot.row === null,
    current: o.current ?? slot.current ?? "",
    editable: slot.row !== null && !o.daily,
    preview: slot.row !== null && !o.daily && (presentationOf(slot.platform)?.profileUrl ?? null) !== null,
    lines: o.daily || !o.lines ? [] : rowLines(slot),
  };
}

/**
 * The sentence under the fields about the preview, when a row has one. One
 * platform: named, with the switches a typo costs unless the rows already
 * say how many are left (`counted`).
 */
function previewNotes(rows: readonly AccountRowView[], single: string | null, counted: boolean): Sentence[][] {
  return rows.some((r) => r.preview) ? [[previewNote(single, counted)]] : [];
}

function previewNote(single: string | null, counted: boolean): Sentence {
  const a = COPY.accounts;
  if (single === null) return say(a.preview_note);
  return say(counted ? a.preview_note_single_counted : a.preview_note_single, { platform: single });
}

function lastCardProof(st: CardStatus): Message {
  const a = COPY.accounts;
  if (st.lastCardProof === null) return { code: "no_last_card_proof" };
  return st.lastCardProof === st.today ? say(a.last_proof_today) : say(a.last_proof, { days_ago: daysBetween(st.lastCardProof, st.today) });
}

/**
 * Step 4 as it opens (design/copy/card-proof.md, step 4): rows to fill when
 * the card declares nothing; what it declares and the actions when it does.
 */
export function accountsView(st: CardStatus): AccountsView {
  const a = COPY.accounts;
  const daily = st.dailyLimit;
  const single = onePlatform(st);
  const title = accountsTitle(single);
  const dailyLimit = daily ? dailyLimitSentence(st.recordsPerDay) : null;
  if (st.accounts.length > 0) {
    const current = st.slots
      .filter((slot) => slot.current !== null)
      .map((slot) => ({
        platform: slot.platform,
        name: single !== null ? null : platformName(slot),
        account: slot.row === null ? slot.current! : handle(slot.platform, slot.current!),
        raw: slot.row === null,
        line: slot.row === null ? say(a.row_unknown_platform) : null,
      }));
    const only = single !== null ? current[0]! : null;
    return {
      mode: "declared",
      state: "declared",
      title,
      current,
      last: lastCardProof(st),
      refreshNote: say(a.refresh_note),
      switchAccount: only !== null && !daily,
      withdraw: only !== null && !daily ? say(a.withdraw, { account: only.account }) : null,
      editList: single === null && !daily,
      dailyLimit,
    };
  }
  // Nothing declared now: the rows to fill. One platform: no line under a row never declared, and no rules of switching.
  const never = st.lastCardProof === null;
  const rows = st.slots.map((slot) => rowView(slot, { daily, lines: single === null || !never }));
  const fillOne = single !== null ? say(a.fill_one_single, { platform: single }) : say(a.fill_one);
  const rules = single !== null ? [] : [never ? [say(a.one_per_platform), say(a.switches_limited)] : [say(a.how_change), say(a.switches_limited)]];
  return {
    mode: "fill",
    state: never ? "never" : "nothing",
    title,
    lead: [[say(never ? a.none_yet : a.nothing_now)], [fillOne]],
    rows,
    notes: daily ? [] : [...rules, ...previewNotes(rows, single, !never)],
    dailyLimit,
  };
}

/** Step 4 after accounts.edit_list (more than one platform): one row per platform, each changed on its own. */
export function editListView(st: CardStatus): FillView {
  const a = COPY.accounts;
  const rows = st.slots.map((slot) => rowView(slot, { daily: false, lines: true }));
  return {
    mode: "fill",
    state: "declared",
    title: accountsTitle(onePlatform(st)),
    lead: [[say(a.current)]],
    rows,
    notes: [[say(a.how_change), say(a.switches_limited)], ...previewNotes(rows, onePlatform(st), true)],
    dailyLimit: null,
  };
}

/** Step 4 after accounts.switch (one platform): the account now, a field for another, and what it costs. */
export function switchView(st: CardStatus): SwitchView {
  const a = COPY.accounts;
  const slot = st.slots.find(sl => sl.currentRedacted) ?? st.slots.find(sl => sl.row !== null && sl.current !== null)!;
  const now = slot.current ? handle(slot.platform, slot.current) : "";
  const intro = slot.currentRedacted ? say(a.redacted_original) : say(a.declared_inline, { account: now });
  const single = onePlatform(st);
  const title = accountsTitle(single);
  // Used up: no other account can be declared.
  if (slot.switchesLeft === 0) return { title, intro, row: null, lines: [say(a.row_used_up, { switches_used: slot.switchCount })], previewNote: null };
  const row = rowView(slot, { daily: false, lines: false, current: "" });
  const cost = slot.switchesLeft === 1 ? say(COPY.confirm.uses_final_switch) : say(a.switch_limit, { switches_left: slot.switchesLeft - 1 });
  return { title, intro, row, lines: slot.currentRedacted ? [cost] : [say(a.switch_effect, { account: now }), cost], previewNote: row.preview ? previewNote(single, true) : null };
}

// Step 5: the list to be signed ------------------------------------------------------

/** The sentence of what a row does (step 5, the table of what each row does; your island proof uses the same, when what was recorded differs). */
export function kindSentence(r: { kind: ConsequenceRow["kind"]; username: string | null; current: string | null; previous: string | null; platform: string }): Sentence {
  const k = COPY.kinds;
  switch (r.kind) {
    case "first":
      return say(k.first);
    case "refresh":
      // The account it declares now: unchanged; declared again after a withdrawal: not a switch.
      return r.current === r.username ? say(k.unchanged) : say(k.again);
    case "switch":
      return r.previous === null && r.username !== null ? say(COPY.confirm.linked_redacted, { account: handle(r.platform, r.username) }) : say(k.switch, { previous: handle(r.platform, r.previous ?? "") });
    case "withdraw":
      return say(k.withdraw);
  }
}

/** For a switch, the sentence after it: what it uses up (step 5, the table after it). */
export function switchSentence(r: ConsequenceRow): Sentence | null {
  const c = COPY.confirm;
  if (r.kind !== "switch") return null;
  if (r.switchesLeftAfter === 0) return say(c.uses_final_switch);
  return say(c.uses_switch, { switches_left: r.switchesLeftAfter! });
}

/** What step 5 writes under a row: what it does, and for a switch what it uses up. */
export function rowSentences(r: ConsequenceRow): Sentence[] {
  return [kindSentence(r), switchSentence(r)].filter((x): x is Sentence => x !== null);
}

export interface ConfirmRowView {
  platform: string;
  name: string;
  /** The platform ID, shown beside the name. */
  id: string;
  account: string;
  /** An account of a platform the device does not know, shown exactly as sent. */
  raw: boolean;
  lines: Sentence[];
}

/** All of what is made public, and nothing else, in one frame: the sentence as on the island proof, the account, the date and the island ID. */
export interface Framed {
  sentence: string;
  account: string;
  facts: { label: string; value: Sentence }[];
}

/** The same words as the apps' (card-proof.md, step 5). */
export interface ConfirmView {
  title: string;
  intro: string;
  /** One platform (`single`): what is made public, or the account withdrawn. Null with more than one platform: the rows say it. */
  framed: Framed | null;
  /** More than one platform: the whole list to be signed, each row's consequence. Empty with one platform. */
  rows: ConfirmRowView[];
  date: string;
  /** confirm.withdraw_stays: more than one platform, an account withdrawn, the list not empty. */
  withdrawStays: boolean;
  /** confirm.listed_together: the list is not empty, and the screens speak of more than one platform (onePlatform). */
  listedTogether: boolean;
  /** First what this one does, then the two that are so of every record; in the last, the value `cannot_delete` is shown in bold. */
  points: Sentence[];
  /** The line above the buttons, with the placeholders for the agreement links. */
  agree: string;
  button: string;
}

/** Every row of the list unchanged: card proof again. */
function allUnchanged(rows: readonly { kind: string; username: string | null; current: string | null }[]): boolean {
  return rows.every((r) => r.kind === "refresh" && r.current === r.username);
}

/**
 * `single`: the one platform's name when the screens speak of one platform
 * (onePlatform of the card's status); null otherwise. `shortId`: the card's
 * short ID, shown with the date.
 */
export function confirmView(cq: Consequence, single: string | null, shortId: string): ConfirmView {
  const c = COPY.confirm;
  const a = COPY.app_sign;
  const empty = cq.accounts.length === 0;
  const unchanged = allUnchanged(cq.rows);
  const title = empty ? a.confirm_title_withdraw : a.confirm_title;
  const agree = empty ? a.agree_withdraw : a.agree_publish;
  const hiddenWithdrawal = cq.rows.some(r => r.kind === "withdraw" && r.username === "");
  const kept = hiddenWithdrawal ? COPY.accounts.redacted_withdraw_kept : empty ? a.withdraw_kept : a.kept_forever;
  const points = [say(a.private), say(kept, { cannot_delete: a.cannot_delete })];
  const only = single !== null && cq.rows.length === 1 && cq.rows[0]!.username !== "" ? cq.rows[0]! : null;
  if (only !== null) {
    const account = handle(only.platform, only.username);
    const sw = switchSentence(only);
    // A withdrawal: the account's search finds the card no more. A switch: what anyone can tell afterwards, and what it uses up.
    const does = empty
      ? [say(a.withdraw_search, { account })]
      : sw !== null
        ? [say((only.previous === null ? c.linked_redacted : c.linked) + sw.template, { previous: only.previous === null ? "" : handle(only.platform, only.previous), account, ...sw.values })]
        : [];
    return {
      title,
      intro: empty ? c.intro_withdraw_all : a.confirm_intro,
      framed: {
        sentence: fill(empty ? a.withdraw : a.sentence, { platform: single! }),
        account,
        facts: [
          { label: a.date, value: say("{date}", { date: cq.today }) },
          { label: c.short_id_label, value: say(c.short_id, { short_id: shortId }) },
        ],
      },
      rows: [],
      date: cq.today,
      withdrawStays: false,
      listedTogether: false,
      points: [...does, ...points],
      agree,
      button: empty
        ? fill(c.button_withdraw, { account })
        : unchanged
          ? c.button_refresh
          : only.kind === "switch"
            ? fill(c.button_switch, { account })
            : a.button_publish_proof,
    };
  }
  const rows = cq.rows.map((r) => ({
    platform: r.platform,
    name: platformName(r),
    id: r.platform,
    account: r.row === null || !r.username ? r.username : handle(r.platform, r.username),
    raw: r.row === null,
    lines: rowSentences(r),
  }));
  return {
    title,
    intro: empty ? c.intro_withdraw_all : c.intro,
    framed: null,
    rows,
    date: cq.today,
    withdrawStays: !empty && single === null && cq.rows.some((r) => r.kind === "withdraw" && r.username !== ""),
    listedTogether: !empty && single === null,
    points,
    agree,
    button: empty ? c.button_withdraw_all : unchanged ? c.button_refresh : c.button_declare,
  };
}

// After the submission: your island proof (step 6), hang it (step 7) -----------

/**
 * The steps of the web (card-proof.md, at the top): before you start, read
 * the card, the PIN, your accounts, confirm, your island proof, hang it.
 */
export const STEPS = 7;

export interface DoneRecordRow {
  platform: string;
  name: string;
  account: string;
  /** An account of a platform the device does not know, shown exactly as sent. */
  raw: boolean;
  /** What the server says was recorded on this platform; null where it has nothing for a platform the screen said it would. */
  kind: Sentence | null;
  /** The server's answer differs from what step 5 said for this platform. */
  mismatch: boolean;
  /** Where it differs: what step 5 said for this row (done.mismatch_expected). */
  expected: Sentence | null;
  /** Where it differs and the server recorded a switch that step 5 did not call one: done.mismatch_switch_used. */
  switchUsed: boolean;
}

export interface DoneView {
  /** Hang it comes after your island proof: an account is new or changed, by what the server recorded. */
  hangs: boolean;
  /** The card declared an account before this record: faces.change opens the picker. */
  hadAccount: boolean;
  /**
   * How many steps this card proof has, by what the server recorded (confirmSteps is what step 5 said). Everything
   * withdrawn and recorded otherwise than step 5 said: one step more, that says so.
   */
  steps: number;
  /** The list is empty: no card, nothing to share or hang. */
  withdrawAll: boolean;
  /** The card's list after this record: what the small card shows; `name` is null when the screens speak of one platform. */
  card: { name: string | null; account: string; raw: boolean }[];
  /** The card the server draws, in words for a screen reader (design/DESIGN.md, accessibility): done.card_told for each account, all the card writes. */
  said: string;
  /** What the server recorded differs from what step 5 said: done.mismatch, above everything. */
  mismatch: Sentence | null;
  date: string;
  shortId: string;
  /** hang.title, or with one platform hang.title_single. */
  hangTitle: Sentence;
  /** Why to hang it: done.anyone, or with one platform hang.why_single. */
  why: Sentence;
  /** The heading of the second thing of hang it (hang.part_paste): the one platform's name, or Threads' (the platform the steps are of). */
  pasteTitle: Sentence;
  /** The link to put on the profiles, as the screen writes it (no scheme): the card's page. */
  link: string;
  /** The link as it is copied: a whole https:// URL. */
  url: string;
  /** What the QR code holds: the page to hang the card's page from, on this build's site (hang.md, part 2). */
  hangUrl: string;
  /** For each account of the card whose platform has a public page: hang.open_threads on the button, done.open_profile told to a screen reader, and the profile it opens. */
  profiles: { label: Sentence; told: Sentence; url: string }[];
  /** done.share and the page it opens, with the text suggested (`shareText`) and the link shared (`sharedLink`), for each platform of the build with a page to share from on which the card declares an account. */
  shares: { platform: string; button: Sentence; url: string }[];
  /** An account was withdrawn and the list is not empty: its link can be taken down (hang it). */
  withdrawnLink: boolean;
  /** The proof log's record is shown only when what it recorded differs from what step 5 said. */
  showRecord: boolean;
  /** The proof log's line (record_list, with one platform record_single, record_withdraw_all), or null when the answer's kinds could not be read. */
  record: Sentence | null;
  rows: DoneRecordRow[];
  /** done.kinds_unreadable */
  kindsUnreadable: boolean;
  /** One per account of the list that other cards declare too (`account_cards` above 1). */
  otherCards: Sentence[];
  shortIdLine: Sentence;
}

/** Whether there is something to hang: the card declares an account, and one is new or changed (a withdrawal too). */
const somethingToHang = (accounts: readonly unknown[], rows: Parameters<typeof allUnchanged>[0]): boolean => accounts.length > 0 && !allUnchanged(rows);

/** How many steps a card proof of this list has (card-proof.md, on every step): without hang it one less, with no account left your island proof is not there either. */
const stepsOf = (accounts: readonly unknown[], hangs: boolean): number => (accounts.length === 0 ? STEPS - 2 : hangs ? STEPS : STEPS - 1);

/** The steps there are from step 5 on, by what the list to be signed does; before step 5, STEPS. */
export const confirmSteps = (cq: Consequence): number => stepsOf(cq.accounts, somethingToHang(cq.accounts, cq.rows));

/** Whether there is something to hang, by what the server recorded; as step 5 said when its kinds could not be read. */
function recordedHangs(d: Done): boolean {
  const current = new Map(d.expected.map((r) => [r.platform, r.current]));
  return somethingToHang(d.accounts, d.kinds === null ? d.expected : d.kinds.map((k) => ({ ...k, current: current.get(k.platform) ?? null })));
}

/**
 * The card declared an account before this record (an update, another account): the first screen is your island proof. By the
 * card's state as step 5 had it: what the server recorded does not tell an update from the same account again after a withdrawal,
 * both `refresh` (spec/record-rules.md).
 */
const hadAccount = (d: Done): boolean => d.expected.some((r) => r.current !== null);

/**
 * The text suggested for sharing the card's page, on the line above its link: with the
 * card's ordinal, written as the card's page writes it (a comma every three
 * digits), or without a number when the answer had none; `platform`, the name
 * of the platform shared to, and `account`, the account the card declares
 * there, as the card writes it (design/copy/card-proof.md, sharing to Threads).
 */
export function shareText(ordinal: number | null, platform: string, account: string): string {
  return ordinal === null ? fill(COPY.done.share_text_unnumbered, { platform, account }) : fill(COPY.done.share_text, { ordinal: thousands(ordinal), platform, account });
}

/**
 * The card the server draws, in words for a screen reader: all the card
 * writes, as the alt text of its link preview has it (design/copy/card-proof.md,
 * the section on your island proof and the faces; #923). The words on the
 * card's picture need only come to 3:1 (design/DESIGN.md, accessibility), so
 * the ordinal and the day are told here too. `date` is the record's
 * (`YYYY-MM-DD`); without an ordinal in the answer, the sentence without one.
 */
export function cardTold(ordinal: number | null, platform: string, account: string, date: string): string {
  return ordinal === null ? fill(COPY.done.card_told_unnumbered, { platform, account, date }) : fill(COPY.done.card_told, { ordinal: thousands(ordinal), platform, account, date });
}

/**
 * The link on the line under the text suggested for sharing: the card's
 * page with the version of its link preview (`?v=`): an address that
 * changes whenever anything drawn on the card does, so that a platform
 * which keeps previews by address shows the card as it is now; the card's
 * page alone when the answer had no version
 * (spec/records-response.md). Only this link carries it: the one for the
 * profiles is the card's page as that page writes it.
 */
export function sharedLink(url: string, version: string | null): string {
  return version === null ? url : `${url}?v=${version}`;
}

/** `single`: the one platform's name when the screens speak of one platform (onePlatform of the card's status before this card proof); null otherwise. */
export function doneView(d: Done, single: string | null = null): DoneView {
  const t = COPY.done;
  const hangs = recordedHangs(d);
  const expected = new Map(d.expected.map((r) => [r.platform, r]));
  // A platform step 5 did not show (the server's answer differs) is named as the device knows it.
  const rowOf = (platform: string): { platform: string; row: unknown } => expected.get(platform) ?? { platform, row: presentationOf(platform) };
  const nameOf = (platform: string): string => platformName(rowOf(platform));
  const rawOf = (platform: string): boolean => rowOf(platform).row === null;
  const accountOf = (platform: string, username: string | null): string => username === null ? "" : rawOf(platform) ? username : handle(platform, username);
  // done.mismatch_expected: step 5's sentences of the row, or that it had no such row.
  const expectedOf = (platform: string): Sentence => {
    const e = expected.get(platform);
    const said = e ? rowSentences(e).map((x) => fill(x.template, x.values)).join("") : t.mismatch_no_platform;
    return say(t.mismatch_expected, { expected: said });
  };
  const link = `${SITE_DOMAIN}/${cardPath(d.shortId)}`;
  const rows: DoneRecordRow[] = [];
  if (d.kinds !== null) {
    for (const k of d.kinds) {
      const e = expected.get(k.platform);
      // The sentence of the kind recorded; kinds.switch names the account the screen knew was replaced.
      const previous = e ? e.previous ?? e.current : null;
      const sentence = k.kind === "switch" && previous === null ? null : kindSentence({ ...k, current: e ? e.current : null, previous });
      const mismatch = d.mismatches.includes(k.platform);
      rows.push({
        platform: k.platform,
        name: nameOf(k.platform),
        account: accountOf(k.platform, k.username),
        raw: rawOf(k.platform),
        kind: sentence,
        mismatch,
        expected: mismatch ? expectedOf(k.platform) : null,
        switchUsed: mismatch && k.kind === "switch" && e?.kind !== "switch",
      });
    }
    for (const e of d.expected) {
      if (d.kinds.some((k) => k.platform === e.platform)) continue;
      rows.push({ platform: e.platform, name: nameOf(e.platform), account: accountOf(e.platform, e.username), raw: rawOf(e.platform), kind: null, mismatch: true, expected: expectedOf(e.platform), switchUsed: false });
    }
    rows.sort((a, b) => (a.platform < b.platform ? -1 : a.platform > b.platform ? 1 : 0));
  }
  const withdrawAll = d.accounts.length === 0;
  const withdrew = (d.kinds ?? d.expected).some((k) => k.kind === "withdraw");
  // Shared on a platform: the account the card declares there, so a card with none there has nothing to share on it.
  const shares = [...KNOWN_PLATFORMS].flatMap((id) => {
    const p = presentationOf(id)!;
    const account = d.accounts.find((a) => a.platform === id);
    if (!p.shareUrl || account === undefined) return [];
    const text = `${shareText(d.ordinal, p.name, accountOf(id, account.username))}\n${sharedLink(`https://${link}`, d.cardImageVersion)}`;
    return [{ platform: id, button: say(t.share, { platform: p.name }), url: p.shareUrl(text) }];
  });
  const h = COPY.hang;
  return {
    hangs,
    hadAccount: hadAccount(d),
    steps: stepsOf(d.accounts, hangs) + (d.accounts.length === 0 && d.mismatches.length > 0 ? 1 : 0),
    withdrawAll,
    card: d.accounts.map((a) => ({ name: single !== null ? null : nameOf(a.platform), account: accountOf(a.platform, a.username), raw: rawOf(a.platform) })),
    said: d.accounts.map((a) => cardTold(d.ordinal, nameOf(a.platform), accountOf(a.platform, a.username), d.date)).join("\n"),
    mismatch: d.mismatches.length > 0 ? say(t.mismatch) : null,
    date: d.date,
    shortId: d.shortId,
    hangTitle: single !== null ? say(h.title_single, { platform: single }) : say(h.title),
    why: single !== null ? say(h.why_single) : say(t.anyone),
    pasteTitle: say(h.part_paste, { platform: single ?? presentationOf("threads")!.name }),
    link,
    url: `https://${link}`,
    hangUrl: `https://${SITE_DOMAIN}/${hangPath(d.shortId)}`,
    profiles: d.accounts.flatMap((a) => {
      const p = rawOf(a.platform) ? null : presentationOf(a.platform);
      return p?.profileUrl ? [{ label: say(h.open_threads, { platform: p.name }), told: say(t.open_profile, { account: accountOf(a.platform, a.username), platform: p.name }), url: p.profileUrl(a.username) }] : [];
    }),
    shares,
    withdrawnLink: withdrew && !withdrawAll,
    showRecord: d.mismatches.length > 0,
    record: d.kinds === null ? null : say(withdrawAll ? t.record_withdraw_all : single !== null ? t.record_single : t.record_list),
    rows,
    kindsUnreadable: d.kinds === null,
    otherCards: (d.kinds ?? [])
      .filter((k: AcceptedKind) => k.kind !== "withdraw" && k.accountCards !== null && k.accountCards > 1)
      .map((k) => say(t.other_cards, { account: accountOf(k.platform, k.username) })),
    shortIdLine: say(t.short_id, { short_id: d.shortId }),
  };
}

/** The permit to choose a face is over (`permit_expired`, `permit_unknown`), or there was none: faces.expired. */
export const facesExpired = (): Message => say(COPY.faces.expired);

/** Why a face was not chosen, other than the permit: the code alone (no sentence in the copy), with the request ID when the answer had one. */
export const faceFailure = (code: string, requestId: string | null): Message => (requestId ? { code, requestId } : { code });
