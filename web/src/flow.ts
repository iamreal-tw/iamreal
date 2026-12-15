import { encodeBase32 } from "iamreal-protocol/base32.ts";
// One card proof, as a state machine without a screen. First the card is
// confirmed, then the cardholder edits the card's whole list of accounts,
// then the list is declared (design/copy/card-proof.md; ADR-0017: one
// record states the card's whole list, at most one account per platform,
// and one card proof covers every platform; three clicks):
//
//   readCard()        read certificates (no PIN); check them; start the
//                     checks that need no signature: the server's config
//                     (CRL age bound, platform table), a challenge, CRL,
//                     tree, witness calculator, proof engine, proving key
//   checksDone()      resolves when every one of those passed; until then
//                     the screen shows no PIN field (`phase` is "checking")
//   confirmCard(pin)  card signs the scope string; scoped ID; card state;
//                     the card's list and each slot's counts (CardStatus)
//   choose(entries)   the account typed on each platform, or none; the list
//                     the card would sign and what it does on every platform
//                     (Consequence). No request, no signature
//   back()            from the consequence to the card's state again
//   proceed(list)     the caller confirms the list it showed; the challenge
//                     of readCard(), or a new one (HELD_CHALLENGE_MS),
//                     checked; card signs the declaration code; PIN dropped;
//                     prove; submit; what the server recorded, against what
//                     was shown (Done.mismatches)
//   retryCardState()  after the server said too many people (429 or busy)
//                     to the card's state: asks it again, nothing signed again
//   resubmit()        after a network failure, the same record again
//   cancel()          drop everything
//
// The screen lists what the page is doing while the card is read and while
// the declaration is made; `onProgress` tells it each thing done (Progress).
// The events report; they change nothing the flow checks, nor the order.
//
// The card is asked for its first signature only after every check that
// needs no signature has passed: the certificate, the CRL (downloaded and
// verified), the tree, the serial number not in it, and the digests of the
// witness calculator, proof engine WASM and proving key. A card that fails
// one of them stops before any request carries its scoped ID. Otherwise the
// server could match a scoped ID that asked for its state and then went
// silent with the CRL its mirror served (ADR-0015, ADR-0016).
//
// Between the two signatures the PIN stays in this object while the
// cardholder reads and picks. If the second signature is not made within
// IDLE_MS of the first, the PIN, the certificate and the signature are
// dropped and the flow stops (`idle`); the caller starts again. This holds
// in every step between the two signatures, while the server is asked for
// the card's state or the challenge too, and the clock is read again just
// before the card is asked for the second signature.
//
// Once the flow stopped (cancel(), the wait ran out, a failed check), a step
// that was waiting writes nothing when its wait ends and sends nothing: each
// step checks after every await.
//
// A step called again while it is under way is out of order (`state`), like
// any step called in the wrong phase; the call under way goes on untouched.
// There is one timer for the wait for the second signature at most.
//
// A window the browser blocked (`popup_blocked`) sent nothing to the card:
// the step can be tried again, and the flow keeps what it held before it.
//
// Where each value comes from and goes to:
//   scope string     the public proof log's, fixed for the page's proof log
//                    (protocol/src/scope.ts); never from a server
//   platform table   the server's config: which platforms are offered,
//                    their display names, their `username` formats (read by
//                    the device itself, protocol/src/username-format.ts).
//                    Not where the scope string comes from
//   the list         the card's state (card-state), as the cardholder
//                    edits it; accounts on platforms the device does not
//                    know are kept as they are
//   current_time     the device's clock, as a Taiwan date; a challenge
//                    dated otherwise stops the flow
//   certificate,     from the card; stay in this object; dropped (bytes
//   signatures       zeroed) after the submission is accepted, on cancel,
//                    or when the flow stops
//   PIN              from the caller; kept in memory until the second
//                    signature is made, the flow stops, or IDLE_MS pass
//                    after the first; never stored
//   failures         returned to the caller; of each, the counts (counts.ts,
//                    ADR-0032) send one code of a fixed table, and nothing
//                    else of it: no request carries its text, a path, a
//                    date, an account or anything read from the card
import { type AcceptedKind, type CardStateResponse, type ReadSlot, type Config, type Fetch, NOTHING_TOLD, type PlatformRow, ServerError, type Submission, requestCardState, requestChallenge, requestConfig, submitRecord } from "./api.ts";
import { type Card, CardError, type CardErrorCode, type CardSignature } from "./card/card.ts";
import { PinHolder } from "./card/pin-holder.ts";
import { type CardCertificate, type CertificateProblem, cardKey, selectCertificate } from "./certificate.ts";
import type { TreeBuilder } from "./crl/build.ts";
import { type RevocationProblem, RevocationError, crlMaxAge, loadCrl } from "./crl/revocation.ts";
import type { AbsenceProof } from "./crl/tree.ts";
import { type IssuerKey, rsaVerify } from "./issuers.ts";
import { ArtifactError, CIRCUITS } from "./prover/artifacts.ts";
import { circuitInputs, circuitOf, expectedPublicInputs, wipeInputs } from "./prover/inputs.ts";
import type { KeyDownloadProgress, Prover } from "./prover/prover.ts";
import { checkChallenge, currentTime } from "iamreal-protocol/challenge.ts";
import { type Day, formatDay, parseDay, taiwanDay } from "iamreal-protocol/date.ts";
import { type Account, type SaltedAccount, declarationCode } from "iamreal-protocol/declaration-code.ts";
import { EMPTY_SLOT, type Kind, MAX_SWITCHES, applyList } from "iamreal-protocol/record-rules.ts";
import { type ProofLog, scopeOf } from "iamreal-protocol/scope.ts";
import { scopedId, scopedIdText, shortId } from "iamreal-protocol/scoped-id.ts";
import { byPlatform, isAnyUsername } from "iamreal-protocol/username-format.ts";
import type { Step, TimedStep } from "iamreal-protocol/counts.ts";
import { type FlowCounts, reasonOf } from "./counts.ts";
import type { CrlNumberStore } from "./storage.ts";
import { bytesOfBigint, equalBytes, wipe } from "iamreal-protocol/bytes.ts";

/**
 * Why the flow stopped. Returned to the caller. The server is sent one code
 * for it, chosen from a fixed table (counts.ts, `reasonOf`; ADR-0032), and
 * nothing else of it.
 */
export type Stop =
  | { code: "redacted_current"; scopedId: string; switchesLeft: number }
  /**
   * `detail` is the short code the screen shows with `card_error` (CardError.detail). `triesLeft`, with `pin_incorrect`: the
   * wrong PINs the card still takes before it locks, when its reader said (CardError.triesLeft).
   */
  | { code: "card"; card: CardErrorCode; detail?: string; triesLeft?: number }
  /** `notAfter` (expired) and `notBefore` (not_yet_valid) are Taiwan dates, YYYY-MM-DD. */
  | { code: "certificate"; problem: CertificateProblem; notAfter?: string; notBefore?: string }
  | { code: "revocation"; problem: RevocationProblem }
  /** The card's certificate is on the CRL (revoked or suspended). */
  | { code: "revoked" }
  /** The card returned a signature that does not verify under its certificate's key. */
  | { code: "card_signature" }
  /** The challenge is not in its one spelling. */
  | { code: "challenge_malformed" }
  /** The challenge is not dated today (Taiwan, by the device's clock). */
  | { code: "challenge_not_today"; challengeDate: string; today: string }
  /**
   * The list is not possible by the record rules, or the server would not write it today:
   *   switch_limit      it switches a slot whose 5 switches are used up (`platform`)
   *   empty             the list is empty and the card declares no account
   *   daily_limit       the server has written its limit of records of the card today
   * With `daily_limit`, `recordsPerDay` is that limit, as the card's state had it (`card-state`'s `daily_limit`).
   */
  | { code: "blocked"; reason: "switch_limit" | "empty" | "daily_limit"; platform?: string; recordsPerDay?: number }
  /** The second signature was not made within IDLE_MS of the first: the PIN, the certificate and the signature were dropped. */
  | { code: "idle" }
  /** A proving asset could not be fetched or did not match its SHA-256. */
  | { code: "artifact"; path: string }
  /** The proof engine could not start or prove. */
  | { code: "engine"; detail: string; operation?: "tree" }
  /** The proof is not 14,656 bytes, or its public inputs are not the ones the device built. */
  | { code: "proof_check" }
  /**
   * The server answered with an error, or a response the device cannot read.
   * `requestId` is the response's X-Request-Id, which the screen shows so
   * that the cardholder can report it (docs/api/card-proof.md). With
   * `daily_limit`, `recordsPerDay` is the server's limit of a day as the card's
   * state had it: the screen says that number.
   */
  | { code: "server"; server: string; status: number; requestId?: string; recordsPerDay?: number; proofUntrusted?: true }
  /** The account typed for `platform` is not in that platform's format. */
  | { code: "username"; platform: string }
  /** The caller called a step out of order. */
  | { code: "state" };

export class FlowStop extends Error {
  readonly stop: Stop;
  constructor(stop: Stop) {
    super(stop.code);
    this.stop = stop;
  }
}

/**
 * Midnight in Taiwan passed since the list was shown: proceed() did not go
 * on, since the record would have another date than the screen said. Not a
 * stop: no second signature was asked for, nothing was submitted, the PIN is
 * kept. `consequence` is the same list on the new date, to be shown and
 * confirmed again.
 */
export class NewDay extends Error {
  readonly consequence: Consequence;
  constructor(consequence: Consequence) {
    super("new_day");
    this.consequence = consequence;
  }
}

export type RedactedChoice = { scopedId: string; action: "switch" | "withdraw" };

export interface FlowDeps {
  redactedChoice?: RedactedChoice;
  /** Which proof log's scope string the card signs. Fixed by the page's build, not by a server. */
  proofLog: ProofLog;
  /** The issuer keys the page trusts: MOICA_ISSUERS in the page, test keys in tests. */
  issuers: readonly IssuerKey[];
  /**
   * The platforms the page has its own definition of (src/platforms.ts). A
   * platform of the server's table is offered only if it is one of them;
   * any other is a platform the device does not know.
   */
  knownPlatforms: ReadonlySet<string>;
  /** The server's API. */
  fetch: Fetch;
  /** The data domain's files: the CRL archive (ADR-0027). Its origin is fixed by the page's build, not by a server. */
  dataFetch: Fetch;
  /** Milliseconds since the epoch (Date.now in the page). */
  clock: () => number;
  store: CrlNumberStore;
  card: Card;
  prover: Prover;
  startTreeBuilder: (signal: AbortSignal) => Promise<TreeBuilder>;
  /** Called once if a background step (CRL, tree, circuit) stops the flow, so the screen can say so before the next click. */
  onBackgroundStop?: (stop: Stop) => void;
  /** Step timings in milliseconds, for progress display and measurements. Stays on the device. */
  onTiming?: (step: string, ms: number) => void;
  /** Notifies the screen once, after an idle flow has stopped and cleared its secrets. */
  onIdle?: (stop: Stop) => void;
  /** Each thing the flow has done, for the screen's lists (Progress). Not called once the flow stopped. Stays on the device. */
  onProgress?: (step: Progress) => void;
  onKeyDownload?: (progress: KeyDownloadProgress) => void;
  /** How long the PIN may wait between the two signatures; IDLE_MS unless a test shortens it. */
  idleMs?: number;
  /**
   * What `config` answered when the card proof started (`GET /api/v1/config?start`,
   * docs/api/card-proof.md): the `config` the reading asks again is not
   * counted against the site-wide limit, and when it is turned away as too
   * many (429, or 503 `busy`) the card proof goes on with this one (ADR-0026).
   */
  startConfig?: Config | null;
  /**
   * The early-access code the cardholder typed (#1759), which the challenge and the submission carry; null for none.
   * The server refusing it (`early_access`) stops the flow before the PIN when the early challenge meets it.
   */
  earlyAccessCode?: string | null;
  /** Runs `f` after `ms` milliseconds; returns a function that cancels it. setTimeout in the page; tests replace it with the clock. */
  setTimer?: (ms: number, f: () => void) => () => void;
  /**
   * The counts (counts.ts; ADR-0032): told each step reached and why the
   * flow stopped, and asked for the card proof device ID the submission
   * carries. They change nothing the flow checks, nor the order; without
   * them (tests) nothing is counted and the submission carries no ID.
   */
  counts?: FlowCounts;
}

/** The step of the counts' table each thing done is (spec/counts.md, "Steps"). */
const STEP_OF: Readonly<Partial<Record<Progress, Step>>> = {
  component: "component",
  certificates: "certificates",
  certificate: "certificate",
  config: "config",
  circuit: "circuit",
  engine: "engine",
  crl: "crl",
  tree: "tree",
  challenge: "challenge",
  signed: "code_signed",
  proved: "proved",
};

/** The longest the PIN, the certificate and the first signature wait for the second signature: 5 minutes. */
export const IDLE_MS = 5 * 60_000;

/**
 * The challenge asked for before the CRL's index (#553) is the one the card
 * signs if the first signature was made less than this after it was asked
 * for, and proceed() comes on the same date in Taiwan; otherwise proceed()
 * asks for a new one. The second signature comes at most IDLE_MS after the
 * first, so the challenge is at most 8 minutes old when the card signs it,
 * of the 10 the server takes it for (spec/challenge.md): at least 2 are left
 * for the proof and the submission.
 */
export const HELD_CHALLENGE_MS = 3 * 60_000;

/**
 * What the flow has done, as it is done. Several happen at the same time
 * (config, circuit, engine, crl and tree run together after the card is
 * read), so they come in any order; each comes at most once per flow.
 *
 *   readCard():
 *     component      the card's reader answered (MOICA's component: its window is ready)
 *     certificates   the card returned its certificates
 *     certificate    one certificate passed the checks on the device
 *   the checks that need no signature (checksDone()):
 *     config         the server answered its CRL age bound and its platform table
 *     circuit        the witness calculator matched its SHA-256
 *     prepared       the witness calculator and proving key are ready
 *     engine         the proof engine is ready and the proving key passed its SHA-256 check
 *     crl_started    the request for the CRL index starts
 *     crl            the CRL was fetched and checked
 *     tree           the tree was built, and the serial number is not in it
 *   proceed():
 *     challenge      the challenge was fetched and checked
 *     signed         the card signed the declaration code, and it verified
 *     witness        the device calculated the witness
 *     proved         the proof was made and passed the device's own check
 */
export type Progress = "component" | "certificates" | "certificate" | "config" | "circuit" | "prepared" | "engine" | "crl_started" | "crl" | "tree" | "challenge" | "signed" | "witness" | "proved" | "checking_submission";

/**
 * What the cardholder picks once the card's state is known: for every
 * platform the screen offers (CardStatus.slots with a row), the account
 * typed, or "" for none. Accounts on platforms the device does not know are
 * not in it: the flow keeps them in the list as they are.
 */
export type Choice = Readonly<Record<string, string>>;

export interface CardRead {
  /** The name on the certificate, for the screen only. */
  name: string;
  issuer: IssuerKey["name"];
}

/** One slot of the card as the server reports it (not checkable by the device), with what the device computes from it. */
export interface SlotStatus {
  platform: string;
  /**
   * The platform's row of the server's table; null for a platform the device
   * does not know, which the card has an account on: kept in the list as it
   * is, and not changed here.
   */
  row: PlatformRow | null;
  current: string | null;
  currentRedacted?: boolean;
  lastDeclared: ReadSlot["lastDeclared"];
  /** 0 to 5 (0 for a platform the device does not know). */
  switchCount: number;
  /** Switches left by the record rules: 5 minus the count. */
  switchesLeft: number;
}

export interface CardStatus {
  scopedId: string;
  shortId: string;
  lastCardProof: string | null;
  /**
   * Every platform of the server's table that has an entry in the card's
   * state, and every account of the card on a platform the device does not
   * know; in ascending order of platform.
   */
  slots: SlotStatus[];
  /** The platforms of the server's table the device knows (a row it can read, and a definition of its own), in ascending order. */
  tablePlatforms: string[];
  /** The card's list now: the `current` of every slot that has one, in ascending order of platform. */
  accounts: Account[];
  /**
   * The server writes no more records of the card today: it has written
   * `daily_limit` of them dated today (docs/api/card-proof.md,
   * `card-state`). No list can be declared today.
   */
  dailyLimit: boolean;
  /** The most records of one card the server writes with one date: `card-state`'s `daily_limit`, which the screen says. */
  recordsPerDay: number;
  today: string;
  /** The number of records of the proof log the answer was computed at. */
  count: number;
}

/** What a list does on one platform, for the screen before the second signature. */
export interface ConsequenceRow {
  platform: string;
  /** The platform's row of the server's table; null for a platform the device does not know. */
  row: PlatformRow | null;
  /** The account of the list on this platform, or for `withdraw` the account withdrawn. */
  username: string;
  /** The kind by the record rules (spec/record-rules.md, "Event rules"). */
  kind: Kind;
  /** The slot's `current` before this card proof. */
  current: string | null;
  /** For a `switch`: the account replaced (`current`, or after a withdrawal `last_declared`). */
  previous: string | null;
  /** For a `switch`: the switches left after it by the rules; null otherwise. */
  switchesLeftAfter: number | null;
}

/** What a choice would do, for the screen before the second signature. */
export interface Consequence {
  /** The list the card will sign: in ascending order of platform, each platform at most once. */
  accounts: Account[];
  /** Every platform the list has a kind on (each account of the list, each account withdrawn), in ascending order of platform. */
  rows: ConsequenceRow[];
  /** The card had no valid record before: this would be its first. */
  firstRecord: boolean;
  today: string;
}

export interface Done {
  /**
   * The record's `seq` and hash, as the server answered the submission;
   * null if the submission's answer was lost and the record was found in
   * the card's state instead (resubmit(), `challenge_used`).
   */
  seq: number | null;
  recordHash: string | null;
  /**
   * The card's ordinal, as the server answered (Accepted.ordinal), for the
   * text suggested for sharing; null when the answer had none that could be
   * read, or the record was found in the card's state (which has no ordinal).
   */
  ordinal: number | null;
  /**
   * The version of the card page's link preview, as the server answered
   * (Accepted.cardImageVersion), for the link suggested for sharing; null
   * when the answer had none that could be read, or the record was found in
   * the card's state.
   */
  cardImageVersion: string | null;
  /**
   * The permit to choose a face for the card for 30 minutes, as the server
   * answered (Accepted.facePermit); null when the answer had none that could
   * be read, or the record was found in the card's state. Held in memory
   * only, by the screen that chooses a face (docs/api/card-proof.md,
   * card-face): never stored.
   */
  facePermit: string | null;
  /**
   * What the server says the record is on each platform (`kinds`); null when
   * the record was found in the card's state, or the answer's `kinds` could
   * not be read. The record is in the proof log either way.
   */
  kinds: AcceptedKind[] | null;
  /** What the screen said the list would do, before the card signed (Consequence.rows). */
  expected: ConsequenceRow[];
  /**
   * The platforms on which `kinds` differs from `expected` (another kind,
   * another account, or one of the two has the platform and the other not),
   * in ascending order. Empty when `kinds` is null: there is nothing to
   * compare. The server's answer cannot be checked here; a difference means
   * the card's state it sent, or this answer, was not what the proof log holds.
   */
  mismatches: string[];
  date: string;
  scopedId: string;
  shortId: string;
  /** The list the card signed: what the record states. */
  accounts: Account[];
  record: Submission;
}

/**
 * Where the flow is. "checking": the card was read and the checks that need
 * no signature are running; the screen does not ask for the PIN yet.
 * "ready_for_pin": they all passed. "status_known": the card signed the
 * scope string and its state is known; the cardholder edits the list.
 * "card_state_failed": the card signed the scope string, and the server
 * said too many people to its state (retryCardState()).
 * "chosen": the consequence of the list is shown; the next step is the
 * second signature. "signing": proceed() is asking for the challenge and the
 * second signature.
 */
export type Phase = "start" | "checking" | "ready_for_pin" | "card_state_failed" | "status_known" | "chosen" | "signing" | "submitting" | "submit_failed" | "done" | "stopped";

interface BackgroundResult {
  tree: AbsenceProof;
  crlNumber: bigint;
  crlDate: Day;
  /** L, the CRL age bound in force (crlMaxAge of the server's figure). */
  maxAgeDays: number;
  /** The rows of the server's platform table the device can read. */
  platforms: readonly PlatformRow[];
}

/** The challenge asked for before the CRL's index: what came, when it was asked for (deps.clock) and on which date in Taiwan. */
interface HeldChallenge {
  challenge: unknown;
  askedAt: number;
  day: Day;
}

interface Background {
  promise: Promise<BackgroundResult>;
  failed: Stop | null;
  /** Set when every check passed. */
  done: BackgroundResult | null;
  /** Set before the CRL is fetched if the server answered; signed by proceed() while it is usable (usableEarlyChallenge()). */
  held: HeldChallenge | null;
}

export class CardProofFlow {
  private readonly deps: FlowDeps;
  private readonly scopeStringValue: string;
  private readonly scopeBytes: Uint8Array;
  private readonly idleMs: number;

  private phaseValue: Phase = "start";
  private stopped: Stop | null = null;
  private cert: CardCertificate | null = null;
  private cardPublicKey: CryptoKey | null = null;
  private background: Background | null = null;
  private readonly pinHolder: PinHolder;
  private scopeSignature: Uint8Array | null = null;
  private codeSignature: Uint8Array | null = null;
  private state: CardStateResponse | null = null;
  private status: CardStatus | null = null;
  private chosen: Consequence | null = null;
  /** What was picked for `chosen`: worked out again when its date is over (newDay()). */
  private chosenEntries: Choice | null = null;
  private readonly work = new AbortController();
  private scopedIdValue: bigint | null = null;
  private submission: Submission | null = null;
  /** When the first signature was made (deps.clock), and the timer that ends the wait for the second. */
  private firstSignedAt: number | null = null;
  private cancelIdleTimer: (() => void) | null = null;
  /**
   * readCard() or confirmCard() is under way. Both wait without leaving
   * their phase, so the phase alone would let a second call in: the card
   * asked again, another card-state, another timer.
   */
  private inStep = false;
  /** resubmit() was called: the submission's earlier answer may have been lost. */
  private resubmitted = false;
  /** The counts were told this card proof begins (readCard). */
  private begun = false;
  /** The counts were told why this card proof stopped (countStop). */
  private stopCounted = false;

  constructor(deps: FlowDeps) {
    this.deps = deps;
    this.scopeStringValue = scopeOf(deps.proofLog);
    this.scopeBytes = new TextEncoder().encode(this.scopeStringValue);
    this.idleMs = deps.idleMs ?? IDLE_MS;
    // The PIN held for the second signature uses elapsed time since the
    // first verified signature, with the clock at zero until then.
    this.pinHolder = new PinHolder(() => this.firstSignedAt === null ? 0 : deps.clock() - this.firstSignedAt);
  }

  get phase(): Phase {
    return this.phaseValue;
  }

  get scopeString(): string {
    return this.scopeStringValue;
  }

  /**
   * The reason the flow stopped for good, if it did. A FlowStop thrown while
   * this is null (a wrong PIN, a blocked window, a choice that is not
   * possible, a submission that did not get through) leaves the step to be
   * tried again.
   */
  get stop(): Stop | null {
    return this.stopped;
  }

  private today(): Day {
    return taiwanDay(this.deps.clock());
  }

  /** Tells the screen and the counts a thing is done, unless the flow stopped. */
  private progress(step: Progress): void {
    if (this.stopped) return;
    const counted = STEP_OF[step];
    if (counted !== undefined) this.reached(counted);
    this.deps.onProgress?.(step);
  }

  /**
   * Tells the counts a step was reached, unless the flow stopped or the
   * counts were told why it will: after its stop a card proof has no step.
   */
  private reached(step: Step): void {
    if (!this.stopped && !this.stopCounted) this.deps.counts?.step(step);
  }

  /**
   * Tells the counts why the card proof stopped, once: a check in the
   * background that failed is told when it fails, and not again when the
   * next step ends the flow on it.
   */
  private countStop(stop: Stop): void {
    if (this.stopCounted) return;
    this.stopCounted = true;
    this.deps.counts?.stop(reasonOf(stop));
  }

  /** A stop that leaves the step to be tried again: the counts are told its code, and it is thrown. */
  private again(stop: Stop): never {
    this.deps.counts?.retry(reasonOf(stop));
    throw new FlowStop(stop);
  }

  /**
   * `p`, timed: onTiming gets the milliseconds (the page's console), and a
   * step of the counts' table (`counted`) its duration, on the flow's clock
   * (spec/counts.md, "Durations"). Only once it is done, and only while the
   * card proof goes on (as reached()): a step that failed sends no duration,
   * and neither does one done in the background after the card proof stopped
   * or was left, which would go into the next card proof's attempt.
   */
  private timed<T>(step: string, p: Promise<T>, counted?: TimedStep): Promise<T> {
    const t = performance.now();
    const started = this.deps.clock();
    return p.then((v) => {
      this.deps.onTiming?.(step, performance.now() - t);
      if (counted !== undefined && !this.stopped && !this.stopCounted) this.deps.counts?.duration(counted, this.deps.clock() - started);
      return v;
    });
  }

  /** Stops the flow: drops every secret and remembers why. */
  private fail(stop: Stop): never {
    this.end(stop);
    throw new FlowStop(this.stopped!);
  }

  private end(stop: Stop): void {
    if (!this.stopped) {
      this.stopped = stop;
      this.countStop(stop);
    }
    this.phaseValue = "stopped";
    this.work.abort();
    this.dropSecrets();
    this.dropState();
  }

  /** The card's scoped ID, state, list and record: not secret, but not kept once the card proof ended. */
  private dropState(): void {
    this.scopedIdValue = null;
    this.status = null;
    this.state = null;
    this.chosen = null;
    this.chosenEntries = null;
    this.submission = null;
  }

  private expect(...phases: Phase[]): void {
    if (this.stopped) throw new FlowStop(this.stopped);
    if (!phases.includes(this.phaseValue)) throw new FlowStop({ code: "state" });
  }

  /**
   * Runs a step that waits in its own phase (readCard, confirmCard). A call
   * while one is under way is out of order (`state`): it touches nothing,
   * and the one under way goes on.
   */
  private async once<T>(step: () => Promise<T>): Promise<T> {
    if (this.inStep) throw new FlowStop({ code: "state" });
    this.inStep = true;
    try {
      return await step();
    } finally {
      this.inStep = false;
    }
  }

  /** True if IDLE_MS passed since the first signature while the second was not made. */
  private idleExpired(): boolean {
    return this.firstSignedAt !== null && this.deps.clock() - this.firstSignedAt >= this.idleMs;
  }

  /** Ends the flow at the deadline before notifying the screen. */
  private expireIdle(): Stop {
    if (this.stopped) return this.stopped;
    const stop = { code: "idle" } as const;
    this.end(stop);
    this.deps.onIdle?.(stop);
    return stop;
  }

  /** Throws `idle` (and ends the flow) if the wait for the second signature is over. */
  private checkIdle(): void {
    if (!this.idleExpired()) return;
    throw new FlowStop(this.expireIdle());
  }

  /**
   * Called after every await: if the flow stopped meanwhile (cancel(), the
   * wait ran out), the step goes no further. `drop` are bytes the step holds
   * and has not stored; they are wiped.
   */
  private live(...drop: (Uint8Array | null | undefined)[]): void {
    if (!this.stopped) return;
    for (const b of drop) wipe(b);
    throw new FlowStop(this.stopped);
  }

  private startIdleTimer(): void {
    // One wait, one timer: a timer left from an earlier start would end the
    // flow later, whatever step it is in by then.
    this.cancelIdleTimer?.();
    this.cancelIdleTimer = null;
    this.firstSignedAt = this.deps.clock();
    const set =
      this.deps.setTimer ??
      ((ms: number, f: () => void) => {
        const t = setTimeout(f, ms);
        return () => clearTimeout(t);
      });
    this.cancelIdleTimer = set(this.idleMs, () => this.expireIdle());
  }

  private stopIdleTimer(): void {
    this.cancelIdleTimer?.();
    this.cancelIdleTimer = null;
    this.firstSignedAt = null;
  }

  private dropSecrets(): void {
    this.stopIdleTimer();
    this.pinHolder.clear();
    wipe(this.scopeSignature);
    wipe(this.codeSignature);
    this.scopeSignature = null;
    this.codeSignature = null;
    if (this.cert) {
      wipe(this.cert.der);
      wipe(this.cert.tbs);
      wipe(this.cert.issuerSignature);
    }
    this.cert = null;
    this.cardPublicKey = null;
  }

  /** Drops everything. The flow cannot continue. */
  cancel(): void {
    if (!this.stopped) this.stopped = { code: "state" };
    this.phaseValue = "stopped";
    this.work.abort();
    this.dropSecrets();
    this.dropState();
  }

  /**
   * The card's reader reports which certificate made a signature (MOICA's
   * component does): it must be the one chosen when the card was read.
   */
  private checkSigner(s: CardSignature): void {
    const same = s.certificate === null || equalBytes(s.certificate, this.cert!.der);
    // The reported copy is not needed once compared.
    wipe(s.certificate);
    if (!same) {
      wipe(s.signature);
      this.fail({ code: "card", card: "card_error", detail: "certificate_mismatch" });
    }
  }

  /**
   * Again on `today`: the certificate is still valid and the CRL no older
   * than L days. Both were checked when the card was read; a card proof can
   * cross midnight since. proceed() calls it before it asks for the challenge
   * and again before the second signature.
   */
  private checkStillValid(today: Day): void {
    const cert = this.cert!;
    const now = currentTime(today);
    if (now > cert.notAfter) this.fail({ code: "certificate", problem: "expired", notAfter: certificateDay(cert.notAfter) });
    if (now < cert.notBefore) this.fail({ code: "certificate", problem: "not_yet_valid", notBefore: certificateDay(cert.notBefore) });
    const bg = this.background!.done!;
    if (today - bg.crlDate > bg.maxAgeDays) this.fail({ code: "revocation", problem: { code: "crl_stale", days: today - bg.crlDate, maxDays: bg.maxAgeDays } });
  }

  // Step 1: read the certificates (no PIN) ------------------------------------

  async readCard(): Promise<CardRead> {
    this.expect("start");
    return this.once(() => {
      // Once for a flow: reading again after a blocked window is the same card proof.
      if (!this.begun) {
        this.begun = true;
        this.deps.counts?.begin();
      }
      this.reached("read");
      return this.readCardStep();
    });
  }

  private async readCardStep(): Promise<CardRead> {
    let ders: Uint8Array[];
    try {
      ders = await this.deps.card.readCertificates(() => this.progress("component"));
    } catch (e) {
      this.live();
      // A blocked window sent nothing to the card: the same step can be tried again.
      if (e instanceof CardError && e.code === "popup_blocked") this.again(cardStop(e));
      this.fail(cardStop(e));
    }
    this.live(...ders);
    // The reader's name, for this attempt's counts from here on (counts.ts checks its form).
    this.deps.counts?.reader(this.deps.card.readerName());
    this.progress("certificates");
    const today = this.today();
    const sel = await selectCertificate(ders, today, this.deps.issuers);
    // Only the chosen certificate is kept; the others (the encryption
    // certificate, with the same name) are wiped now.
    for (const d of ders) if (!sel.ok || d !== sel.cert.der) wipe(d);
    this.live(sel.ok ? sel.cert.der : null);
    if (!sel.ok) {
      const notAfter = sel.notAfter !== undefined ? certificateDay(sel.notAfter) : undefined;
      const notBefore = sel.notBefore !== undefined ? certificateDay(sel.notBefore) : undefined;
      this.fail({ code: "certificate", problem: sel.problem, ...(notAfter && { notAfter }), ...(notBefore && { notBefore }) });
    }
    const key = await cardKey(sel.cert);
    this.live(sel.cert.der);
    this.cert = sel.cert;
    this.cardPublicKey = key;
    this.progress("certificate");
    this.background = this.startBackground(sel.cert, today);
    this.phaseValue = "checking";
    this.background.promise.then(
      () => {
        if (this.phaseValue === "checking") this.phaseValue = "ready_for_pin";
        this.reached("checked");
      },
      () => undefined,
    );
    return { name: sel.cert.name, issuer: sel.cert.issuer.name };
  }

  /**
   * The checks that need no signature, started as soon as the card is read:
   * the server's config (the CRL age bound, and the platform table: without
   * one it can read the device has nothing to offer, docs/api/card-proof.md),
   * the CRL, the tree and the serial number's absence, the witness calculator
   * and proving key digests. Before the CRL, ask for a challenge that
   * proceed() can reuse (usableEarlyChallenge()).
   */
  private startBackground(cert: CardCertificate, today: Day): Background {
    const bg: Background = { failed: null, done: null, held: null, promise: Promise.resolve() as never };
    const circuit = circuitOf(cert);
    const serial = cert.serial;
    const issuer = cert.issuer;
    // Progress only while no check has failed: the screen shows the first failure.
    const progress = (step: Progress): void => {
      if (!bg.failed) this.progress(step);
    };
    const signal = this.work.signal;
    const treeFailed = (error: unknown): never => {
      signal.throwIfAborted();
      throw new FlowStop({ ...engineStop(error), operation: "tree" });
    };
    const run = async () => {
      const circuitP = this.deps.prover.preloadCircuit(circuit).then(() => progress("circuit"));
      const engineP = this.deps.prover.ready();
      const builderP = engineP.then(() => {
        signal.throwIfAborted();
        return this.timed("tree_workers", this.deps.startTreeBuilder(signal)).catch(treeFailed);
      });
      const configP = this.timed("config", this.configNow()).then((config) => {
        signal.throwIfAborted();
        // The maintainer may have stopped taking card proofs since step 1.
        if (config.paused) throw new FlowStop({ code: "server", server: "paused", status: 200, ...(config.pauseReason === "proof_untrusted" && { proofUntrusted: true }) });
        progress("config");
        return config;
      });
      const keyP = Promise.all([configP, engineP]).then(() => {
        signal.throwIfAborted();
        return this.deps.prover.loadKey(circuit, signal, (download) => {
          if (!signal.aborted) this.deps.onKeyDownload?.(download);
        });
      });
      const preparedP = Promise.all([circuitP, keyP]).then(() => progress("prepared"));
      const crlP = configP.then(async (config) => {
        signal.throwIfAborted();
        bg.held = await this.askEarly();
        signal.throwIfAborted();
        const maxAgeDays = crlMaxAge(config.crlMaxAgeDays);
        progress("crl_started");
        const crl = await this.timed("crl", loadCrl({ fetch: this.deps.dataFetch, issuer, today, maxAgeDays, store: this.deps.store, signal }), "crl");
        signal.throwIfAborted();
        progress("crl");
        const builder = await builderP;
        signal.throwIfAborted();
        const result = await this.timed("tree_build", builder.build(crl.keys, crl.count, serial), "tree").catch(treeFailed);
        signal.throwIfAborted();
        if (result.inTree) throw new FlowStop({ code: "revoked" });
        progress("tree");
        return { tree: result.proof, crlNumber: crl.crlNumber, crlDate: crl.crlDay, maxAgeDays };
      });
      const closeBuilder = () => builderP.then((builder) => builder.close(), () => undefined);
      signal.addEventListener("abort", closeBuilder, { once: true });
      try {
        // Include each branch directly so a rejection is seen even while its
        // siblings are waiting for the network or running workers.
        const [config, crl] = await Promise.all([configP, crlP, circuitP, engineP, builderP, keyP, preparedP]);
        signal.throwIfAborted();
        progress("engine");
        bg.done = { ...crl, platforms: config.platforms.filter((r) => this.deps.knownPlatforms.has(r.platform)) };
        return bg.done;
      } finally {
        signal.removeEventListener("abort", closeBuilder);
        if (!signal.aborted) void closeBuilder();
      }
    };
    bg.promise = run().catch((e: unknown) => {
      if (this.stopped) throw new FlowStop(this.stopped);
      const stop = toStop(e);
      bg.failed = stop;
      this.work.abort();
      if (this.phaseValue !== "done" && this.phaseValue !== "stopped") {
        this.countStop(stop);
        this.deps.onBackgroundStop?.(stop);
      }
      throw new FlowStop(stop);
    });
    bg.promise.catch(() => undefined);
    return bg;
  }

  /**
   * A challenge, asked for before the CRL's index is (#553): the server
   * accepts the root of the second newest CRL only for a challenge issued
   * before it learned of the newest, or at most 2 minutes after
   * (spec/revocation-tree.md, "Who checks what"). A challenge asked for
   * before the device read the index is that, whenever the list changes
   * after. Any failure leaves none: proceed() asks then, as it would have.
   * It is checked when it is used, before the card signs. But an early-access
   * code the server refused (`early_access`) stops the flow here, before the
   * PIN: proceed() would meet the same answer after it.
   */
  private async askEarly(): Promise<HeldChallenge | null> {
    const askedAt = this.deps.clock();
    const day = this.today();
    try {
      return { challenge: await requestChallenge(this.deps.fetch, this.work.signal, this.earlyAccessCode()), askedAt, day };
    } catch (e) {
      if (e instanceof ServerError && e.code === "early_access") throw e;
      return null;
    }
  }

  private earlyAccessCode(): string | null {
    return this.deps.earlyAccessCode ?? null;
  }

  /**
   * The challenge of readCard(), if the first signature was made within
   * HELD_CHALLENGE_MS of asking for it and `today` is the date in Taiwan it
   * was asked on; null otherwise. A new date would make it
   * `challenge_not_today`. proceed() called again (a blocked window) signs
   * the same one.
   */
  private usableEarlyChallenge(today: Day): HeldChallenge | null {
    const held = this.background?.held ?? null;
    const first = this.firstSignedAt;
    if (held === null || first === null) return null;
    const age = first - held.askedAt;
    return age >= 0 && age < HELD_CHALLENGE_MS && held.day === today ? held : null;
  }

  /** The server's `config`, or, when the server turned this request away as too many people, the one of the card proof's start. */
  private async configNow(): Promise<Config> {
    try {
      return await requestConfig(this.deps.fetch, { signal: this.work.signal });
    } catch (e) {
      if (tooMany(e) && this.deps.startConfig) return this.deps.startConfig;
      throw e;
    }
  }

  private checkBackground(): void {
    if (this.background?.failed) this.fail(this.background.failed);
  }

  /**
   * Resolves when every check that needs no signature has passed (phase
   * "ready_for_pin"); rejects with the FlowStop of the first that did not.
   */
  async checksDone(): Promise<void> {
    this.expect("checking", "ready_for_pin");
    try {
      await this.background!.promise;
    } catch (e) {
      this.live();
      this.fail(toStop(e));
    }
    this.live();
  }

  // Step 2: the card signs the scope string -----------------------------------

  async confirmCard(pin: string): Promise<CardStatus> {
    this.expect("checking", "ready_for_pin");
    return this.once(() => {
      this.pinHolder.put(pin, Infinity);
      pin = "";
      this.reached("pin");
      return this.confirmCardStep();
    });
  }

  /** The card's state asked again, after the server said too many people to it (cardStateNow). Nothing is signed again. */
  async retryCardState(): Promise<CardStatus> {
    this.expect("card_state_failed");
    this.checkIdle();
    return this.once(() => this.cardStateNow());
  }

  private async confirmCardStep(): Promise<CardStatus> {
    // Nothing is signed, and no request carries the scoped ID, before these pass.
    await this.checksDone();
    let signed: CardSignature;
    let firstTaken = false;
    try {
      signed = await this.deps.card.sign(this.scopeBytes, () => {
        if (firstTaken) return null;
        firstTaken = true;
        const pin = this.pinHolder.take();
        // Keep the second use in the holder. The clock starts when the
        // first signature has been verified. Any failure clears it.
        if (pin !== null) this.pinHolder.put(pin, this.idleMs);
        return pin;
      }, this.work.signal);
    } catch (e) {
      this.live();
      // A blocked window does not end the flow: nothing reached the card, and the
      // screen asks again. Nothing is kept, the PIN included.
      if (e instanceof CardError && e.code === "popup_blocked") {
        this.pinHolder.clear();
        this.again(cardStop(e));
      }
      // A wrong PIN ends it, like any other answer of the card (#951): the card is
      // read again, and its name seen again, before another PIN goes to it.
      this.fail(cardStop(e));
    }
    this.live(signed.signature, signed.certificate);
    this.checkSigner(signed);
    const sig = signed.signature;
    const verified = await rsaVerify(this.cardPublicKey!, 2048, sig, this.scopeBytes);
    this.live(sig);
    if (!verified) {
      wipe(sig);
      this.fail({ code: "card_signature" });
    }
    this.scopeSignature = sig;
    this.reached("scope_signed");
    // The wait for the second signature starts now (IDLE_MS).
    this.startIdleTimer();
    const id = await scopedId(sig);
    this.live();
    this.scopedIdValue = id;
    return this.cardStateNow();
  }

  /**
   * The card's state, asked of the server with the scoped ID. Too many people
   * (429, 503 `busy`) does not end the flow: the card signed already and the
   * PIN is kept, so retryCardState() asks again with nothing signed again
   * (phase "card_state_failed"); the wait for the second signature still
   * counts from the first.
   */
  private async cardStateNow(): Promise<CardStatus> {
    const idText = scopedIdText(this.scopedIdValue!);
    let state: CardStateResponse;
    try {
      state = await requestCardState(this.deps.fetch, this.scopeStringValue, idText, this.background!.done!.platforms, this.today(), true);
    } catch (e) {
      this.live();
      if (tooMany(e)) {
        this.phaseValue = "card_state_failed";
        this.checkIdle();
        this.again(toStop(e));
      }
      this.fail(toStop(e));
    }
    // The wait may have run out while the server answered.
    this.live();
    this.checkIdle();
    const today = this.today();
    // No list can carry an account redacted on a platform the device does not know.
    if (state.redactedUnknown.length > 0) this.fail({ code: "server", server: "unknown_redacted_platform", status: 200 });
    for (const [platform, slot] of state.slots) {
      if (!slot.current || typeof slot.current === "string") continue;
      if (platform !== "threads") this.fail({ code: "server", server: "unknown_redacted_platform", status: 200 });
      const choice = this.deps.redactedChoice;
      const switchesLeft = MAX_SWITCHES - slot.switchCount;
      if (choice?.scopedId !== idText || (choice.action === "switch" && switchesLeft === 0)) {
        this.fail({ code: "redacted_current", scopedId: idText, switchesLeft });
      }
    }
    this.state = state;
    this.status = statusOf(state, this.background!.done!.platforms, idText, today);
    this.phaseValue = "status_known";
    this.reached("state");
    const status = this.status;
    if (status.dailyLimit && status.slots.some(slot => slot.currentRedacted)) this.cancel();
    return status;
  }

  /** The card's state from confirmCard(), while the flow waits for a choice or its confirmation; null otherwise. */
  get cardStatus(): CardStatus | null {
    return this.phaseValue === "status_known" || this.phaseValue === "chosen" ? this.status : null;
  }

  // The cardholder edits the list; nothing is signed or sent -------------------

  /**
   * What the list `entries` makes would do; the next step is proceed(). A
   * list that is not possible (a switch the rules or the web page do not
   * allow, an empty list for a card that declares nothing, 3 records today)
   * or an account not in its platform's format throws without ending the
   * flow: the cardholder can change the list again. Nothing is signed,
   * nothing is sent.
   */
  choose(entries: Choice): Consequence {
    this.expect("status_known", "chosen");
    this.checkIdle();
    if (this.status?.slots.some(slot => slot.currentRedacted)) {
      const action = this.deps.redactedChoice?.action;
      if (!action || (action === "withdraw") !== (entries.threads === "")) this.again({ code: "state" });
    }
    let consequence: Consequence;
    try {
      consequence = this.consequenceOf(entries);
    } catch (e) {
      // A list that is not possible, or an account not in its format: the cardholder changes the list.
      if (e instanceof FlowStop) this.again(e.stop);
      throw e;
    }
    this.chosen = consequence;
    this.chosenEntries = entries;
    this.phaseValue = "chosen";
    this.reached("chosen");
    return consequence;
  }

  /** Back from the consequence to the card's state. Nothing is signed or asked again. */
  back(): CardStatus {
    this.expect("status_known", "chosen");
    this.checkIdle();
    this.chosen = null;
    this.chosenEntries = null;
    this.phaseValue = "status_known";
    return this.status!;
  }

  /**
   * The date in Taiwan is no longer the one the list was shown with:
   * proceed() would throw NewDay. The page asks before it opens the
   * component's window, which would have nothing to sign.
   */
  get dayIsOver(): boolean {
    return this.chosen !== null && this.chosen.today !== formatDay(this.today());
  }

  /** Throws NewDay when the list was shown on another date; the flow then holds the list of today. */
  private sameDay(today: Day): void {
    if (this.chosen!.today === formatDay(today)) return;
    try {
      this.chosen = consequenceOfChoice(this.status!, this.state!, this.chosenEntries!, today);
    } catch (e) {
      // The new day's records are used up (the server's last date was ahead of the device's).
      if (e instanceof FlowStop) this.again(e.stop);
      throw e;
    }
    throw new NewDay(this.chosen);
  }

  /** What `entries` would do now: consequenceOfChoice with the card's state and today's date. */
  private consequenceOf(entries: Choice): Consequence {
    return consequenceOfChoice(this.status!, this.state!, entries, this.today());
  }

  // Step 3: the card signs the declaration code, then prove and submit --------

  /**
   * `confirmed` is the list the consequence showed the cardholder and they
   * confirmed (Consequence.accounts), in its order. The card signs only if it
   * is the list the declaration code will name, and only on the date the
   * consequence had: the record is dated the day of its challenge, and the
   * screen said that date. On another date it throws NewDay, before the
   * challenge is asked for or once it came, and the caller shows what that
   * holds and calls again.
   */
  async proceed(confirmed: readonly Account[]): Promise<Done> {
    this.expect("chosen");
    this.checkIdle();
    const chosen = this.chosen!;
    if (!sameList(confirmed, chosen.accounts)) this.fail({ code: "state" });
    this.checkBackground();
    // The certificate and the CRL, again with today's date: the card may have
    // been read before midnight. No challenge is asked for if they no longer pass.
    const pressed = this.today();
    this.checkStillValid(pressed);
    this.sameDay(pressed);
    const accounts = chosen.accounts;
    this.phaseValue = "signing";
    this.reached("confirmed");

    const held = this.usableEarlyChallenge(this.today());
    let challenge: unknown;
    try {
      challenge = held ? held.challenge : await requestChallenge(this.deps.fetch, undefined, this.earlyAccessCode());
    } catch (e) {
      this.live();
      if (tooMany(e)) {
        // Too many people: nothing was signed, the PIN is kept. The flow is back where it was, and
        // proceed() asks for a challenge again; the wait for the second signature still counts from the first.
        this.phaseValue = "chosen";
        this.checkIdle();
        this.again(toStop(e));
      }
      this.fail(toStop(e));
    }
    this.live();
    const today = this.today();
    // Midnight may have passed while the server answered. The challenge is not used.
    if (today !== pressed) {
      this.phaseValue = "chosen";
      this.checkIdle();
      this.checkStillValid(today);
      this.sameDay(today);
    }
    const checked = checkChallenge(challenge, today);
    if (!checked.ok) {
      this.fail(
        checked.problem === "challenge_malformed"
          ? { code: "challenge_malformed" }
          : { code: "challenge_not_today", challengeDate: formatDay(checked.challengeDay), today: formatDay(checked.today) },
      );
    }
    this.progress("challenge");
    const challengeText = challenge as string;
    let signedAccounts: SaltedAccount[];
    try {
      const salts = new Set<string>();
      signedAccounts = accounts.map(({ platform, username }) => {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        const salt = encodeBase32(bytes);
        if (bytes.length !== 16 || !bytes.some((byte) => byte !== 0) || salts.has(salt)) throw new Error("invalid account randomness");
        salts.add(salt);
        return { platform, username, salt };
      });
    } catch {
      this.fail({ code: "engine", detail: "account randomness" });
    }
    const code = await declarationCode(this.scopeStringValue, signedAccounts, challengeText);
    this.live();
    // The clock again, right before the card is asked: the server may have
    // held the challenge, and the timer may not have run (a background tab).
    this.checkIdle();

    let signed: CardSignature;
    try {
      signed = await this.deps.card.sign(code, () => {
        const pin = this.pinHolder.take();
        if (pin !== null) this.stopIdleTimer();
        return pin;
      }, this.work.signal);
    } catch (e) {
      this.live();
      if (e instanceof CardError && e.detail === "pin_expired") throw new FlowStop(this.expireIdle());
      this.checkIdle();
      if (e instanceof CardError && e.code === "popup_blocked") {
        // Nothing reached the card. The flow is back where it was; the wait
        // for the second signature still counts from the first.
        this.phaseValue = "chosen";
        this.again(cardStop(e));
      }
      this.fail(cardStop(e));
    }
    this.live(signed.signature, signed.certificate);
    this.checkSigner(signed);
    const sig = signed.signature;
    const verified = await rsaVerify(this.cardPublicKey!, 2048, sig, code);
    this.live(sig);
    if (!verified) {
      wipe(sig);
      this.fail({ code: "card_signature" });
    }
    this.codeSignature = sig;
    this.progress("signed");

    let bg;
    try {
      bg = await this.background!.promise;
    } catch (e) {
      this.live();
      this.fail(toStop(e));
    }
    this.live();
    const cert = this.cert!;
    const ct = currentTime(today);
    const circuit = circuitOf(cert);
    const inputs = circuitInputs({
      cert,
      tree: bg.tree,
      currentTime: ct,
      scope: this.scopeBytes,
      scopeSignature: this.scopeSignature!,
      scopedId: this.scopedIdValue!,
      declarationCode: code,
      declarationCodeSignature: sig,
    });
    const expected = expectedPublicInputs(cert, bg.tree.root, ct, this.scopedIdValue!, this.scopeBytes, code);
    let proof;
    try {
      proof = await this.timed("proof", this.deps.prover.prove(
        circuit, inputs, expected, this.work.signal, () => this.progress("witness"),
      ), "proved");
    } catch (e) {
      this.live();
      this.fail(toStop(e));
    } finally {
      // The input map holds the certificate and both signatures too.
      wipeInputs(inputs);
    }
    this.live();
    if (
      proof.proof.length !== CIRCUITS[circuit].proofLength ||
      proof.publicInputs.length !== CIRCUITS[circuit].publicInputCount ||
      proof.publicInputs.length !== expected.length ||
      proof.publicInputs.some((x, i) => x !== expected[i])
    ) {
      this.fail({ code: "proof_check" });
    }
    this.progress("proved");
    this.submission = {
      scope_string: this.scopeStringValue,
      scoped_id: this.status!.scopedId,
      accounts: signedAccounts,
      challenge: challengeText,
      issuer: cert.issuer.name,
      smt_root: bytesToHex(bytesOfBigint(bg.tree.root, 32)),
      circuit: CIRCUITS[circuit].verificationKeySha256,
      proof: base64(proof.proof),
    };
    // The proof holds everything the server needs; the certificate and the
    // signatures are no longer needed by anyone.
    this.dropSecrets();
    this.phaseValue = "submitting";
    return this.submit();
  }

  private async submit(): Promise<Done> {
    const s = this.submission!;
    try {
      const accepted = await this.timed("submit", submitRecord(this.deps.fetch, s, this.deps.counts?.deviceId() ?? null, this.earlyAccessCode()));
      this.live();
      return this.done(s, { seq: accepted.seq, recordHash: accepted.recordHash, ordinal: accepted.ordinal, cardImageVersion: accepted.cardImageVersion, facePermit: accepted.facePermit, kinds: accepted.kinds });
    } catch (e) {
      this.live();
      // Transient: no answer, rate limited, or a server failure. `crl_stale`
      // (503) is the server refusing every card proof until MOICA's CRL is
      // fresh again, and `paused` (503) the server taking none until the
      // maintainer resumes: not something a resubmission fixes.
      if (e instanceof ServerError && (e.code === "network" || e.status === 429 || (e.status >= 500 && e.code !== "crl_stale" && e.code !== "paused"))) {
        // The record can be sent again as it is (up to 5 submissions per challenge).
        this.phaseValue = "submit_failed";
        this.again({ code: "server", server: e.code, status: e.status });
      }
      if (this.resubmitted && e instanceof ServerError && e.code === "challenge_used") return this.foundInCardState(s, e);
      const stop = toStop(e);
      // The card was not at the limit when its state was asked, and is now: the screen says the limit the state had.
      if (stop.code === "server" && stop.server === "daily_limit" && this.state) stop.recordsPerDay = this.state.dailyLimit;
      this.fail(stop);
    }
  }

  /**
   * The card proof is done. What the server says it recorded on each
   * platform (`kinds`) is compared with what the screen said before the card
   * signed (Consequence.rows): every difference is a platform in
   * `mismatches`, for the screen to tell the cardholder (docs/api/card-proof.md
   * cannot be checked by the device; a server that reported a wrong state, for
   * example a `last_declared` that made a switch look like a refresh, shows
   * here).
   */
  private done(s: Submission, r: Pick<Done, "seq" | "recordHash" | "ordinal" | "cardImageVersion" | "facePermit" | "kinds">): Done {
    this.phaseValue = "done";
    this.reached("done");
    this.submission = null;
    const expected = this.chosen!.rows;
    return {
      ...r,
      expected,
      mismatches: mismatchesOf(expected, r.kinds),
      date: s.challenge.slice(0, 10),
      scopedId: s.scoped_id,
      shortId: shortId(s.scoped_id),
      accounts: s.accounts.map(({ platform, username }) => ({ platform, username })),
      record: s,
    };
  }

  /**
   * A resubmission was answered `challenge_used`: a record was accepted for
   * this challenge, which no other card proof has. The earlier submission
   * whose answer was lost (no answer in time, a dropped connection) may have
   * reached the server after all. The card's state, asked again, says
   * whether this card proof's record is in the proof log: the card's list is
   * the list submitted (every platform the device knows has the list's
   * account as `current`, or none where the list has none; every account
   * kept on a platform it does not know is the list's) and
   * `last_card_proof` is the record's date. Then the card proof is done
   * (without `seq`, and without `kinds`: what the server recorded on each
   * platform is not known); otherwise the flow stops on the server's
   * `challenge_used`. The request carries the scoped ID the submission
   * carried already.
   */
  private async foundInCardState(s: Submission, used: ServerError): Promise<Done> {
    this.progress("checking_submission");
    let state: CardStateResponse;
    try {
      state = await requestCardState(this.deps.fetch, s.scope_string, s.scoped_id, this.background!.done!.platforms, this.today());
    } catch (e) {
      this.live();
      this.fail(toStop(e));
    }
    this.live();
    if (state.redactedUnknown.length > 0) this.fail({ code: "server", server: "unknown_redacted_platform", status: 200 });
    const recordDay = parseDay(s.challenge.slice(0, 10));
    const now: Account[] = [...[...state.slots].flatMap(([platform, slot]) => (typeof slot.current !== "string" ? [] : [{ platform, username: slot.current }])), ...state.kept].sort(byPlatform);
    if (state.lastCardProof !== recordDay || !sameList(now, s.accounts)) this.fail(toStop(used));
    // Not the answer's: what the server recorded on each platform, the card's ordinal and its preview's version are not known here.
    return this.done(s, NOTHING_TOLD);
  }

  /**
   * Sends the same record again after a network failure. No new signature.
   * If the server says a record was accepted for its challenge already, the
   * card's state says whether it is this one (foundInCardState).
   */
  async resubmit(): Promise<Done> {
    this.expect("submit_failed");
    this.phaseValue = "submitting";
    this.resubmitted = true;
    this.deps.counts?.action("resubmit");
    return this.submit();
  }
}

/**
 * The list and what it does on each platform, by the event rules of
 * spec/record-rules.md against the slots the server reported, on `today`,
 * the device's date in Taiwan. Every platform offered (a slot with a row)
 * must be in `entries`, and nothing else: an account on a platform the
 * device does not know is kept as the server reported it, not taken from
 * the caller.
 */
export function consequenceOfChoice(status: CardStatus, state: CardStateResponse, entries: Choice, today: Day): Consequence {
  const offered = status.slots.filter((s) => s.row !== null);
  const keys = Object.keys(entries);
  if (keys.length !== offered.length || offered.some((s) => !Object.prototype.hasOwnProperty.call(entries, s.platform) || typeof entries[s.platform] !== "string")) {
    throw new FlowStop({ code: "state" });
  }
  const list = new Map<string, string>();
  for (const s of offered) {
    const u = entries[s.platform]!;
    if (u === "") continue;
    if (!s.row!.format.accepts(u)) throw new FlowStop({ code: "username", platform: s.platform });
    list.set(s.platform, u);
  }
  for (const k of state.kept) list.set(k.platform, k.username);

  const accounts = [...list].map(([platform, username]) => Object.freeze({ platform, username })).sort(byPlatform);

  // The record rules (check 5), on the slots the server reported. A
  // platform the device does not know has only its account: kept as it is,
  // it is the account declared there, whatever the rest of its slot says.
  const before = new Map<string, { slot: ReadSlot; row: PlatformRow | null }>(
    status.slots.map((s) => [s.platform, { row: s.row, slot: s.row === null ? { current: s.current, lastDeclared: s.current, switchCount: 0 } : (state.slots.get(s.platform) ?? EMPTY_SLOT) }]),
  );
  const card = { lastCardProof: state.lastCardProof, slots: new Map([...before].map(([p, b]) => [p, b.slot])) };
  // The table the rules go through: the rows the device read from the
  // server, and for a platform it does not know a row that takes the
  // account as kept (it was checked as any username when it was read).
  const table = status.slots.map((s) => s.row ?? keptRow(s.platform));
  const { result } = applyList(table, card, accounts, today);
  if (!result.valid) throw new FlowStop(result.reason === "switch_limit" ? { code: "blocked", reason: result.reason, platform: result.blockedPlatform } : { code: "blocked", reason: result.reason });
  // Then the server's limit: a list the rules accept that it would not write today.
  if (dailyLimitReached(state, today)) throw new FlowStop({ code: "blocked", reason: "daily_limit", recordsPerDay: state.dailyLimit });
  const rows: ConsequenceRow[] = result.kinds.map(({ platform, kind }) => {
    const { slot, row } = before.get(platform)!;
    const entry = list.get(platform) ?? null;
    return {
      platform,
      row,
      username: kind === "withdraw" ? (typeof slot.current === "string" ? slot.current : "") : entry!,
      kind,
      current: typeof slot.current === "string" ? slot.current : null,
      previous: kind === "switch" && typeof slot.lastDeclared === "string" ? slot.lastDeclared : null,
      switchesLeftAfter: kind === "switch" ? MAX_SWITCHES - slot.switchCount - 1 : null,
    };
  });
  // What the screen shows is what the card signs: the rows that are not a
  // withdrawal are the list, account by account, in its order.
  if (!sameList(rows.filter((r) => r.kind !== "withdraw"), accounts)) throw new FlowStop({ code: "state" });
  return { accounts, rows, firstRecord: state.lastCardProof === null, today: formatDay(today) };
}

/**
 * The row the record rules get for a platform the device does not know: the
 * server's table has no row the device can read, so it has no format to
 * check. Every username the device kept passed isAnyUsername when the
 * card's state was read (api.ts); the rules are given exactly that check.
 * It is never shown and never offered.
 */
function keptRow(platform: string): PlatformRow {
  return { platform, displayName: platform, format: { text: "", min: 1, max: Number.MAX_SAFE_INTEGER, accepts: isAnyUsername } };
}

/**
 * True if the server writes no more records of the card on `day`
 * (docs/api/card-proof.md, `card-state`): its records dated `day` are
 * `daily_limit` or more. A card's dates do not go back, so those are
 * `proofs_on_last_date` when `day` is `last_card_proof` and none when it is
 * later; a `day` before it gives `date_order`, and this counts none.
 */
export function dailyLimitReached(state: Pick<CardStateResponse, "lastCardProof" | "proofsOnLastDate" | "dailyLimit">, day: Day): boolean {
  return (state.lastCardProof === day ? state.proofsOnLastDate : 0) >= state.dailyLimit;
}

/** The card's state as the screen shows it, with what the device computes from it on `today`. */
export function statusOf(state: CardStateResponse, table: readonly PlatformRow[], idText: string, today: Day): CardStatus {
  const slots: SlotStatus[] = [];
  for (const row of table) {
    const slot = state.slots.get(row.platform);
    // A platform of the table without an entry in the card's state is not offered (docs/api/card-proof.md).
    if (!slot) continue;
    slots.push({
      platform: row.platform,
      row,
      current: typeof slot.current === "string" ? slot.current : null,
      ...(slot.current && typeof slot.current === "object" && { currentRedacted: true }),
      lastDeclared: slot.lastDeclared,
      switchCount: slot.switchCount,
      switchesLeft: MAX_SWITCHES - slot.switchCount,
    });
  }
  for (const k of state.kept) {
    slots.push({ platform: k.platform, row: null, current: k.username, lastDeclared: k.username, switchCount: 0, switchesLeft: MAX_SWITCHES });
  }
  for (const r of state.redactedUnknown) {
    slots.push({ platform: r.platform, row: null, current: null, currentRedacted: true, lastDeclared: { commitment: r.commitment }, switchCount: 0, switchesLeft: MAX_SWITCHES });
  }
  slots.sort(byPlatform);
  return {
    scopedId: idText,
    shortId: shortId(idText),
    lastCardProof: state.lastCardProof === null ? null : formatDay(state.lastCardProof),
    slots,
    tablePlatforms: table.map((r) => r.platform),
    accounts: slots.flatMap((s) => (s.current === null ? [] : [Object.freeze({ platform: s.platform, username: s.current })])),
    dailyLimit: dailyLimitReached(state, today),
    recordsPerDay: state.dailyLimit,
    today: formatDay(today),
    count: state.count,
  };
}

/** Two lists with the same accounts in the same order. */
function sameList(a: readonly Account[], b: readonly Account[]): boolean {
  return a.length === b.length && a.every((x, i) => x.platform === b[i]!.platform && x.username === b[i]!.username);
}

/**
 * The platforms on which the server's kinds and the expected rows differ:
 * kind, account, or presence; in ascending order. None when the kinds could
 * not be read: there is nothing to compare (spec/records-response.md,
 * "Comparing with what the screen said").
 */
export function mismatchesOf(expected: readonly Pick<ConsequenceRow, "platform" | "kind" | "username">[], kinds: readonly AcceptedKind[] | null): string[] {
  if (kinds === null) return [];
  const platforms = [...new Set([...expected.map((r) => r.platform), ...kinds.map((k) => k.platform)])].sort();
  return platforms.filter((p) => {
    const e = expected.find((r) => r.platform === p);
    const k = kinds.find((r) => r.platform === p);
    return !e || !k || e.kind !== k.kind || (e.username || null) !== k.username;
  });
}

function toStop(e: unknown): Stop {
  if (e instanceof FlowStop) return e.stop;
  if (e instanceof RevocationError) return { code: "revocation", problem: e.problem };
  if (e instanceof ArtifactError) return { code: "artifact", path: e.path };
  if (e instanceof ServerError) return { code: "server", server: e.code, status: e.status, ...(e.requestId && { requestId: e.requestId }), ...(e.proofUntrusted && { proofUntrusted: true }) };
  if (e instanceof CardError) return cardStop(e);
  return engineStop(e);
}

function engineStop(error: unknown): Extract<Stop, { code: "engine" }> {
  return { code: "engine", detail: error instanceof Error ? error.message.slice(0, 200) : "unknown" };
}

function cardStop(e: unknown): Stop {
  if (!(e instanceof CardError)) return { code: "card", card: "card_error" };
  return { code: "card", card: e.code, ...(e.detail && { detail: e.detail }), ...(e.triesLeft !== null && { triesLeft: e.triesLeft }) };
}

/** A certificate's time, YYMMDDHHMMSS (UTC), as its Taiwan date. */
function certificateDay(t: bigint): string {
  const s = t.toString().padStart(12, "0");
  const ms = Date.UTC(2000 + Number(s.slice(0, 2)), Number(s.slice(2, 4)) - 1, Number(s.slice(4, 6)), Number(s.slice(6, 8)), Number(s.slice(8, 10)), Number(s.slice(10, 12)));
  return formatDay(taiwanDay(ms));
}

function bytesToHex(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s;
}

function base64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * The server turned the request away as too many: rate limited (429), or the
 * proof log overloaded or too many card proofs starting (503 `busy`). Sending
 * the same request again later may get through (ADR-0026).
 */
export function tooMany(e: unknown): boolean {
  return e instanceof ServerError && (e.status === 429 || (e.status === 503 && e.code === "busy"));
}
