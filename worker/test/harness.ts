// The tool every test of the back end uses: the whole Worker in the local
// workerd, built with the test build (test/build.ts), next to a fake MOICA.
// A test sends it HTTP requests, runs its schedule, reads the files it wrote
// to the simulated R2 bucket, and sets its clock. Nothing here needs a
// Cloudflare account, and nothing sends a request to MOICA.
import { spawn } from "node:child_process";
import { copyFileSync, cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { Agent, type IncomingMessage, type Server, type ServerResponse, createServer, request as httpRequest } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import * as zlib from "node:zlib";
import { type Unstable_RawConfig, createTestHarness, experimental_readRawConfig, unstable_readConfig } from "wrangler";
import { siteHeaders } from "../scripts/site-files.ts";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";
import type { NewestCrls } from "../src/crl-index.ts";
import type { FaceFields, FacesNow, Listing, Relisting, Setting, Step } from "../src/face-list.ts";
import type { OfferingChanged } from "../src/studio-listing.ts";
import type { IssuerKey, IssuerName } from "../src/issuers.ts";
import { CRL_CATCH_UP_MS } from "../src/round-budget.ts";
import type { StudioListing, StudioWork } from "../src/studio-listing.ts";
import type { VerifierAttempt } from "../src/submit-timing.ts";
import type { BucketFault, CardToWrite, KeptRecords, PagePlanQuestion, PagePlans, RuleEvent, RuleStateAnswer, StoredProofLog, StoredViews, TestCircuits, TestContainerUrl, TestSettings, WorkerVerifierFault } from "../test-build/card-door.ts";
import { TEST_CRL_PATHS } from "../test-build/crl-paths.ts";
import { WORKER_DIR, buildWorker } from "./build.ts";
import { testIssuers } from "./crls.ts";


/** How the lines `logLinesSoFar` has the Worker write to its log begin. */
const LOG_MARK = "__test log mark ";
export { testIssuers } from "./crls.ts";

/** The same Rust binary built into the image. Ordinary Worker tests need no Docker. */
export const CRL_ROOT_COMMAND = process.env.IAMREAL_CRL_ROOT ?? join(WORKER_DIR, "../device-core/target/release/iamreal-crl-root");

export function sendTreeRoot(req: IncomingMessage, res: ServerResponse): void {
  const child = spawn(CRL_ROOT_COMMAND, { stdio: ["pipe", "pipe", "ignore"] });
  const chunks: Buffer[] = [];
  child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
  child.on("error", () => res.writeHead(503).end("Build iamreal-crl-root before running the mirror tests"));
  child.stdin.on("error", () => {}); // The exit status is the verdict.
  child.on("close", (code) => {
    if (res.writableEnded) return;
    if (code !== 0) res.writeHead(503).end();
    else res.end(Buffer.concat(chunks));
  });
  res.on("close", () => {
    if (!res.writableFinished) child.kill();
  });
  req.pipe(child.stdin);
}

/** The cron expression of the test environment (wrangler.jsonc). */
export const HOURLY = "0 * * * *";

/** What the fake MOICA does with a request for one issuer key's CRL. */
type Answer =
  | { readonly kind: "body"; readonly body: Uint8Array; readonly chunked: boolean; readonly validators: Validators }
  | { readonly kind: "status"; readonly status: number }
  | { readonly kind: "cut"; readonly sent: Uint8Array; readonly contentLength: number | undefined }
  | { readonly kind: "stall"; readonly sent: Uint8Array | undefined };

/** The `ETag` and the `Last-Modified` the fake MOICA sends with a body, and answers 304 to when a request names them. */
export interface Validators {
  readonly etag?: string;
  readonly lastModified?: string;
}

/** One request the fake MOICA received. */
export interface MoicaRequest {
  readonly issuer: IssuerName | undefined;
  readonly path: string;
  readonly userAgent: string | undefined;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

/** A local server in MOICA's place: one CRL per issuer key, or one of the ways an answer goes wrong. */
export class FakeMoica {
  readonly origin: string;
  readonly requests: MoicaRequest[] = [];
  readonly #server: Server;
  readonly #answers = new Map<string, Answer>();

  private constructor(server: Server) {
    this.#server = server;
    this.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  static async start(): Promise<FakeMoica> {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const moica = new FakeMoica(server);
    server.on("request", (req, res) => {
      const path = req.url ?? "";
      if (req.method === "POST" && path === "/crl-tree") return sendTreeRoot(req, res);
      const issuer = (Object.keys(TEST_CRL_PATHS) as IssuerName[]).find((i) => TEST_CRL_PATHS[i] === path);
      moica.requests.push({ issuer, path, userAgent: req.headers["user-agent"], headers: req.headers });
      const answer = moica.#answers.get(path);
      const type = { "Content-Type": "application/pkix-crl" };
      if (answer === undefined) return void res.writeHead(404).end();
      switch (answer.kind) {
        case "status":
          return void res.writeHead(answer.status).end("error");
        case "body": {
          const { etag, lastModified } = answer.validators;
          const said = { ...(etag !== undefined && { ETag: etag }), ...(lastModified !== undefined && { "Last-Modified": lastModified }) };
          // As a server does (RFC 9110, 13.1.3): If-Modified-Since counts only for a request without If-None-Match.
          const noneMatch = req.headers["if-none-match"];
          const same = noneMatch !== undefined ? etag !== undefined && noneMatch === etag : lastModified !== undefined && req.headers["if-modified-since"] === lastModified;
          if (same) return void res.writeHead(304, said).end();
          // Without Content-Length, Node sends the body chunked.
          return void res.writeHead(200, { ...type, ...said, ...(!answer.chunked && { "Content-Length": answer.body.length }) }).end(answer.body);
        }
        case "cut":
          // Without Content-Length, Node sends the body chunked.
          res.writeHead(200, { ...type, ...(answer.contentLength !== undefined && { "Content-Length": answer.contentLength }) });
          return void res.write(answer.sent, () => res.socket?.destroy());
        case "stall":
          if (answer.sent === undefined) return; // not even the status line
          res.writeHead(200, { ...type, "Content-Length": answer.sent.length + 1000 });
          return void res.write(answer.sent);
      }
    });
    return moica;
  }

  /**
   * From now on this issuer's address gives these bytes; with `validators`, it says them of the bytes, and answers 304 to
   * a request that is conditional on them.
   */
  serve(issuer: IssuerName, body: Uint8Array, how: "with Content-Length" | "chunked" = "with Content-Length", validators: Validators = {}): void {
    this.#answers.set(TEST_CRL_PATHS[issuer], { kind: "body", body, chunked: how === "chunked", validators });
  }

  /** From now on this issuer's address answers with this HTTP status. */
  fail(issuer: IssuerName, status: number): void {
    this.#answers.set(TEST_CRL_PATHS[issuer], { kind: "status", status });
  }

  /**
   * From now on this issuer's address answers 200, sends `sent` and closes
   * the connection: with a Content-Length that promised `contentLength`
   * bytes, or chunked, without the chunk that ends the body.
   */
  cutOff(issuer: IssuerName, sent: Uint8Array, contentLength: number | "chunked"): void {
    this.#answers.set(TEST_CRL_PATHS[issuer], { kind: "cut", sent, contentLength: contentLength === "chunked" ? undefined : contentLength });
  }

  /**
   * From now on this issuer's address keeps the connection open and sends
   * nothing more: nothing at all, or 200 and `sent` of a longer body.
   */
  stall(issuer: IssuerName, sent?: Uint8Array): void {
    this.#answers.set(TEST_CRL_PATHS[issuer], { kind: "stall", sent });
  }

  async close(): Promise<void> {
    this.#server.closeAllConnections();
    await new Promise((resolve) => this.#server.close(resolve));
  }
}

/** A file in the simulated R2 bucket. */
export interface StoredFile {
  readonly etag: string;
  readonly key: string;
  readonly bytes: Uint8Array;
  readonly cacheControl: string | undefined;
  readonly contentType: string | undefined;
  readonly uploaded: Date;
}

/** What the tests use of an R2 bucket binding. */
interface Bucket {
  put(key: string, value: Uint8Array | string, options?: { httpMetadata?: { cacheControl?: string; contentType?: string }; customMetadata?: Record<string, string> }): Promise<unknown>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; cursor?: string }): Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer>; httpMetadata?: { cacheControl?: string; contentType?: string }; uploaded: Date; etag: string } | null>;
}

export interface TestWorker {
  /** Where the Worker listens: the address the requests of `fetch` are sent to. */
  readonly url: URL;
  readonly moica: FakeMoica;
  /** Sends the Worker an HTTP request. A relative address is the Worker's own. */
  fetch(input: string, init?: RequestInit): Promise<Response>;
  /** Runs the hourly schedule once and waits for it. `outcome` is "ok" unless it threw. */
  runSchedule(): Promise<{ outcome: string }>;
  /** The files in the simulated R2 bucket, in the order of their keys. */
  files(prefix?: string): Promise<StoredFile[]>;
  /**
   * Puts a file into the simulated R2 bucket, or takes one out, behind the
   * Worker's back: how a test leaves the bucket as a round that broke off
   * would have left it. `cacheControl` and `contentType` are the
   * `Cache-Control` and the `Content-Type` the file carries; without
   * them, none.
   */
  putFile(key: string, bytes: Uint8Array | string, cacheControl?: string, contentType?: string, customMetadata?: Record<string, string>): Promise<void>;
  deleteFile(key: string): Promise<void>;
  /**
   * The objects of the connection log's bucket (ADR-0022), in the order of
   * their keys: each one's key, its bytes, and the JSON it holds, as text and
   * read; a screenshot's (a type of `image/`) is not JSON, and its `entry` is
   * empty.
   */
  connectionLog(): Promise<{ key: string; text: string; bytes: Uint8Array; entry: Record<string, unknown>; contentType: string | undefined; uploaded: Date; etag: string }[]>;
  /**
   * Rings the alarm of the counts' object (test build, `POST
   * /__test/counts/alarm`): the minute it holds is written if, by the
   * Worker's clock, it is over.
   */
  ringCounts(): Promise<void>;
  /** From now on every write to the bucket that is not public fails (true), a screenshot's only (`images`), listings (`list`), reads (`get`), or none (false). */
  failConnectionLog(fails: boolean | "images" | "list" | "get" | "feedback-list"): Promise<void>;
  /**
   * From now on the stand-in for the `send_email` binding of the mail of new
   * feedback throws on every mail (true), or takes each (false), as it does
   * when the Worker starts (test build, `PUT /__test/feedback-mail`).
   */
  failFeedbackMail(fails: boolean): Promise<void>;
  /** The mails that stand-in took since this was last asked, as the Worker gave them (test build, `GET /__test/feedback-mail`). */
  feedbackMails(): Promise<Record<string, unknown>[]>;
  /** From now on every call to the proof log's object is turned away as overloaded, or, with false, none is. */
  overloadProofLog(overloaded: boolean): Promise<void>;
  /** From now on every call to the object of the admin's switch that stops taking card proofs is turned away as overloaded, or, with false, none is. */
  overloadCardProofsSwitch(overloaded: boolean): Promise<void>;
  /** From now on every write of that object to the data bucket fails without being done (`before`), fails after it is done (`after`), or, with false, none does. Kept in its memory. */
  failCardProofsSwitchWrites(fails: false | "before" | "after"): Promise<void>;
  /** The list of faces (src/faces.ts), by the doors of the test build (`/__test/faces/…`). */
  readonly faces: {
    /** Lists a face by the one action that does (`listFace`): the fields as they would be typed, the categories, the picture. */
    list(fields: { readonly [K in keyof FaceFields]?: unknown }, categories: readonly string[], picture: Uint8Array): Promise<Listing>;
    /** Lists a work of the designers' studio, as its one entrypoint does (src/for-studio.ts). */
    listForStudio(work: { readonly [K in keyof StudioWork]?: unknown } & { readonly picture: Uint8Array }): Promise<StudioListing>;
    /** Whether that entrypoint's class extends WorkerEntrypoint itself, and the names of everything it has: all that another Worker can call. */
    forStudioHas(): Promise<unknown[]>;
    /** Everything the object of the list keeps. */
    patrolWorks(): Promise<import("../src/admin/face-patrol.ts").PatrolWork[]>;
    now(): Promise<FacesNow>;
    /** The terms each face of a designer was listed under, by code (test build, `GET /__test/faces/terms`). */
    licensedTerms(): Promise<Record<string, string>>;
    /** Makes a category what this says, whole: the test build's own, as `setRow` is (the admin changes one a step at a time). Its code and name are not looked at, as `makeCategory` does; which faces it may have is. */
    setCategory(code: string, name: string, position: number, faces: readonly string[]): Promise<Setting>;
    makeCategory(code: string, name: string): Promise<Setting>;
    nameCategory(code: string, name: string): Promise<Setting>;
    moveCategory(code: string, step: Step): Promise<Setting>;
    removeCategory(code: string): Promise<Setting>;
    /** The steps of a category's faces, or with null of the row's. */
    addFaces(category: string | null, faces: readonly string[]): Promise<Setting>;
    moveFace(category: string | null, face: string, step: Step): Promise<Setting>;
    dropFace(category: string | null, face: string): Promise<Setting>;
    setRow(faces: readonly string[]): Promise<Setting>;
    setDefault(code: string | null): Promise<Setting>;
    /** Bans a face as a maintainer does (src/faces.ts, `ban`), a submission with a reason for its designer. */
    ban(code: string): Promise<Relisting>;
    /** Takes a face down as a maintainer did before bans, for `reason` (curation if none): what such a face is now. */
    takedown(code: string, reason?: string): Promise<Relisting>;
    /** Lifts a ban, or lists again an official face taken down before bans, into `categories` too (none, if it is in one; `unban`). */
    unban(code: string, categories?: readonly string[]): Promise<Relisting>;
    /** Stops or resumes the offering of a face as a maintainer does (src/faces.ts, `changeOffering`). */
    changeOffering(code: string, action: "stop" | "resume"): Promise<OfferingChanged>;
    /** From now on the card of this scoped ID chose this face, or with null none: what #725 is to let a card holder do. */
    choose(scopedId: string, code: string | null): Promise<void>;
    /** From now on every call to the object is turned away as overloaded, or, with false, none is. */
    overload(overloaded: boolean): Promise<void>;
    /** Inject failures before or after a data bucket put, during confirmation, or during deletion. */
    failWrites(fails: false | "before" | "after" | "delete" | "unconfirmed" | "timeout"): Promise<void>;
    /** From now on a new code may take a picture another face has, as codes listed before #1688 could, or with false not. */
    sharePictures(share: boolean): Promise<void>;
    /** Makes the table of categories what an object made before topic descriptions has, then does what the object does to it when it starts (src/faces.ts, `addColumns`). */
    beforeTopicDescriptions(): Promise<void>;
  };
  /** Sends a request to the Worker of this name that runs alongside (`StartOptions.alongside`). */
  alongside(name: string): (input: string, init?: RequestInit) => Promise<Response>;
  /**
   * From now on the Access team domain's certs are `certs` (test build, `PUT
   * /__test/access-certs`): the keys the admin trusts (src/admin/access.ts).
   */
  setAccessCerts(certs: unknown): Promise<void>;
  /** The addresses the admin asked for the team domain's certs at since this was last asked (test build, `GET /__test/access-certs`). */
  accessCertsAsked(): Promise<string[]>;
  /** Takes every object out of the connection log's bucket. */
  emptyConnectionLog(): Promise<void>;
  /** Puts an object into the connection log's bucket behind the Worker's back, under any key. */
  putInConnectionLogBucket(key: string, body: string | Uint8Array, contentType?: string): Promise<void>;
  /** Takes one object out of the connection log's bucket behind the Worker's back. */
  deleteInConnectionLogBucket(key: string): Promise<void>;
  /**
   * What the proof log's Durable Object knows of the CRL archive, through the
   * test build's `GET /__test/newest-crls`.
   */
  newestCrls(): Promise<NewestCrls>;
  /**
   * Stops the whole Worker and its Durable Objects and starts them again.
   * What they keep in storage and the bucket's files stay; what they held
   * in memory, the test clock and the test's settings included, is gone.
   * (`proofLog.restart()` stops only the proof log's object.)
   */
  restart(): Promise<void>;
  /** From now on the Worker's clock shows `time`. */
  setClock(time: Date): Promise<void>;
  /**
   * From now on the environment has these settings in place of
   * wrangler.jsonc's (test build, `PUT /__test/settings`). A proof log's object
   * that is running keeps the ones it started with until `proofLog.restart()`;
   * one they no longer name is started anew at the next `switchProofLog`.
   */
  setSettings(settings: TestSettings): Promise<void>;
  /**
   * `setSettings`, as the deploy that names another proof log's object does
   * it (README.md, "清空測試的證明紀錄"): after a deploy an object starts
   * with the new settings, at the latest some minutes later, so the object
   * the settings named until now is stopped, and started with the new
   * settings, which make it a replaced one: it says so in one line and has
   * no alarm from then on. Without this it would go on running with the
   * settings it started with (the local workerd never lets an object
   * hibernate), still taking itself for the proof log's object, and its
   * alarm would publish its proof log into the bucket the next one uses, at
   * whatever moment it rings, in any later test. So is every object that
   * an earlier `setSettings` stopped naming. With settings no object starts
   * with (the Worker answers 500), they are only stopped, and started at the
   * next of these whose settings they start with.
   */
  switchProofLog(settings: TestSettings): Promise<void>;
  /** What the Worker has written to its log since it started, as far as it has reached the test; not the marks of `logLinesSoFar`. */
  logLines(): string[];
  /**
   * What the Worker has written to its log since it started, up to now. The
   * lines reach the test through workerd's output, not with the answers, so
   * a line written before an answer may arrive after it: this has the Worker
   * write a line of its own (test build, `POST /__test/log-mark`) and waits
   * for it, and the output keeps its order. Without that line, or any
   * earlier one of these: the lines are those `logLines` gives.
   */
  logLinesSoFar(): Promise<string[]>;
  /**
   * The method and path of every request that reached the Worker's code
   * since this was last asked (test build, `GET /__test/seen`), in order:
   * a request Static Assets answered by itself is not among them.
   */
  seen(): Promise<string[]>;
  /**
   * Asks `POST /api/v1/challenges` for a challenge and returns it. With
   * `randomHex`, 16 bytes in hex, the challenge has those bytes in place of
   * random ones (test build, `PUT /__test/proof-log/next-random`): how a test
   * gets the challenge a proof was made for, or the same challenges in two
   * runs.
   */
  issueChallenge(randomHex?: string): Promise<string>;
  /**
   * Which proof verifier `records` asks from now on (test build,
   * `PUT /__test/verifier`): "real" is the deployed Worker's, and what a
   * test worker starts with; "stand-in" judges a proof by its first byte
   * alone (0 accepted, 1 rejected, 2 the verifier cannot run, 3 accepted
   * with the clock a millisecond later), for the
   * tests that are about everything but the proof.
   */
  setVerifier(which: "real" | "stand-in"): Promise<void>;
  /** What goes wrong next with the verifier in the Worker, one after another (test build, `PUT /__test/worker-verifier-fault`). For a Worker with `verifierModules`. */
  setWorkerVerifierFaults(faults: readonly WorkerVerifierFault[]): Promise<void>;
  /** Asks the verifier the setting `PROOF_VERIFIER` names for one proof (test build, `POST /__test/verify`). `valid` is what went wrong if there is no verdict. */
  verifyProof(circuit: string, proof: Uint8Array, publicInputs: readonly Uint8Array[]): Promise<{ valid: boolean | string; attempts: readonly VerifierAttempt[]; cold: boolean }>;
  /** Runs the schedule of every minute (test build, `POST /__test/verifier-schedule`). */
  runVerifierSchedule(): Promise<void>;
  /** Removes one of the verifier's objects from memory, as Cloudflare does when it is idle. */
  evictWorkerVerifier(name: string): Promise<void>;
  /**
   * The object of a proof log that was cleared: one the settings named before
   * they were given another name (README.md, "清空測試的證明紀錄"). No request
   * reaches it any more; it is still there, with what it stored.
   */
  clearedProofLog(name: string): {
    /** Stops the running object, as a deploy does: it starts again when its alarm rings. */
    restart(): Promise<void>;
    /** Runs the object's alarm now, as when it rings by itself (test build, `POST /__test/proof-log/alarm?object=`). */
    runAlarm(): Promise<void>;
    /** Whether the object has an alarm set (test build, `GET /__test/proof-log/alarm?object=`). Asking starts an object that is not running. */
    hasAlarm(): Promise<boolean>;
  };
  /** The proof log's Durable Object, beyond what the API shows of it. */
  readonly proofLog: {
    /**
     * Stops the running object; the next request starts it again from what
     * it stored. Whatever it held only in memory is gone.
     */
    restart(): Promise<void>;
    /** Runs the object's alarm now, whatever time it is set for (test build, `POST /__test/proof-log/alarm`). */
    runAlarm(): Promise<void>;
    /** How many milliseconds from now the object's alarm is set for, or null if it has none (test build, `GET /__test/proof-log/alarm`). */
    alarmInMs(): Promise<number | null>;
    /**
     * How long the object meant to wait when it set its alarm, or null if it
     * has none. Once set, the test's clock stands still, and the alarm goes by the real
     * one, so this is known only to within the real time since `setClock`:
     * the wait is between `least` and `most`, however slow the test is. For
     * an alarm the object set after the last `setClock`.
     */
    alarmWait(): Promise<{ readonly least: number; readonly most: number } | null>;
    /**
     * Gives the object a second piece of timed work next to its own: due at
     * `due` on the object's clock, and after each run due again `everyMs`
     * later (test build, `PUT /__test/proof-log/extra-work`). It is kept in
     * memory: gone when the object starts again.
     */
    setExtraWork(due: Date, everyMs: number): Promise<void>;
    /** The times, on the object's clock, at which that second piece ran. */
    extraWorkRuns(): Promise<Date[]>;
    /**
     * Changes the version the object's tables say they were made by: to
     * another one than the build's, or back (test build,
     * `PUT /__test/proof-log/schema-version`). The object compares when it
     * starts: `restart()` after this.
     */
    setStoredSchemaVersion(to: "another" | "the build's"): Promise<void>;
    /**
     * Changes the version of the record rules the object's stored state
     * says it was computed by: to another one than the build's, or back
     * (test build, `PUT /__test/proof-log/rules-version`). The object compares
     * when it starts: `restart()` after this.
     */
    setStoredRulesVersion(to: "another" | "the build's"): Promise<void>;
    /**
     * From now on every write of the object to this table fails (or, for
     * `challenges.accepted`, only marking a challenge as accepted), or, with
     * null, none does (test build, `PUT /__test/proof-log/fail-writes`).
     */
    failWritesTo(what: "records" | "cards" | "proof_log" | "challenges" | "challenges.accepted" | "view_cards" | "view_ordinals" | "view_slots" | "view_history" | "view_state" | null): Promise<void>;
    /**
     * Every row of the views the object keeps for the pages (src/views.ts),
     * table by table (test build, `GET /__test/proof-log/views`): for the one
     * thing no page can show, that the views written again from the records
     * are row for row the views written record by record.
     */
    views(): Promise<StoredViews>;
    /**
     * The plan SQLite makes for each statement the pages' reads run, and the
     * count of the cards of an account a submission's answer reads, each
     * asked for what the question gives (test build, `POST
     * /__test/proof-log/page-plans`).
     */
    pagePlans(question: PagePlanQuestion): Promise<PagePlans>;
    /**
     * Clears the views (test build, `DELETE /__test/proof-log/views`): the
     * object is then as one that has records from before it had the views.
     * It fills them from its records when it starts: `restart()` after this.
     */
    clearViews(): Promise<void>;
    /**
     * Empties `view_ordinals` alone (test build, `DELETE
     * /__test/proof-log/view-ordinals`): the object is then as one whose
     * views were filled before that table was one. `restart()` after this.
     */
    forgetOrdinals(): Promise<void>;
    /**
     * Waits until the object that is running has filled its views, or has
     * given up filling them (test build, `POST /__test/proof-log/views-filled`):
     * an object that has log files in the data bucket fills them after
     * it has started, while it already answers.
     */
    viewsFilled(): Promise<void>;
    /**
     * Runs the record rules for one event of spec/vectors/record-rules.json
     * on the state the object stores, keeps what a valid one leaves, and
     * returns the result (test build, `POST /__test/proof-log/rule-event`).
     */
    applyRuleEvent(event: RuleEvent): Promise<{ valid: boolean; reason?: string; kinds?: { platform: string; kind: string }[] }>;
    /**
     * The latest valid date the record rules read for a card, and the cards
     * of every declared account of its scope as the object counts them
     * (test build, `POST /__test/proof-log/rule-state`).
     */
    ruleState(scopeString: string, scopedId: string): Promise<RuleStateAnswer>;
    /**
     * Of the challenges `POST /api/v1/challenges` has given out through
     * `fetch` or `issueChallenge` since this worker started, the ones the
     * back end still takes a submission for, sorted. It asks the API: for
     * each, a `POST /api/v1/records` with that challenge and a proof that
     * does not verify, which is `challenge_unknown` for a challenge the back
     * end does not know (never issued by this proof log, expired, deleted) and
     * `proof` or `challenge_attempts` for one it knows. Each question counts
     * as a submission of the challenge.
     */
    knownChallenges(): Promise<string[]>;
    /**
     * Writes a row of the card state table as it is given (test build,
     * `PUT /__test/proof-log/card`): for the stored states no request to this
     * build can leave, a broken one or one from before a platform was added.
     */
    writeCard(card: CardToWrite): Promise<void>;
    /** Writes rows of the card state table as they are given, in one transaction (test build, `PUT /__test/proof-log/cards`): how a measurement fills it with many cards. */
    writeCards(cards: readonly CardToWrite[]): Promise<void>;
    /**
     * "copy": copies the card state table as a publication does; "drop":
     * drops the copy (test build, `POST /__test/proof-log/cards-copy`). How a
     * measurement times either alone.
     */
    cardsCopy(what: "copy" | "drop"): Promise<void>;
    /**
     * Makes the stored slots of one card of the test log text that is
     * not JSON (test build, `POST /__test/proof-log/break-card`): what reads
     * that row then fails, `card-state` for the card and whatever looks at
     * every card of its scope. `mendCard` puts the slots back as they
     * were.
     */
    breakCard(scopedId: string): Promise<void>;
    mendCard(scopedId: string): Promise<void>;
    /** Drops the tables the API reads, so that the back end itself fails (test build, `POST /__test/proof-log/break`). */
    breakTables(): Promise<void>;
    /**
     * Drops the table of the newest CRLs (test build,
     * `POST /__test/proof-log/drop-newest-crls`): the object is then as one
     * made by a build that did not have that table yet. `restart()` after
     * this.
     */
    dropNewestCrls(): Promise<void>;
    /**
     * Drops the table of when each CRL was first told (test build,
     * `POST /__test/proof-log/drop-crl-arrivals`): the object is then as one
     * made by a build that did not have that table yet. `restart()` after
     * this.
     */
    dropCrlArrivals(): Promise<void>;
    /**
     * Makes the tables this build no longer has (src/retired-tables.ts),
     * with a row in each (test build,
     * `POST /__test/proof-log/make-retired-tables`): the object is then as
     * one of a build that had them, which counted the challenge `first` as
     * something else than a record's and `record` as a record's.
     * `restart()` after this.
     */
    makeRetiredTables(first: string, record: string): Promise<void>;
    /** Tells the object these newest CRLs, as the CRL mirror does (test build, `PUT /__test/proof-log/newest-crls`). */
    setNewestCrls(newest: NewestCrls): Promise<void>;
    /**
     * The rows the object keeps of its records, in the order of `seq`, and
     * the count and the proof log fingerprint of its row of the proof log (test
     * build, `GET /__test/proof-log/stored`). `checkProofLog` of test/records.ts
     * is what checks them.
     */
    stored(): Promise<StoredProofLog>;
    /**
     * How many records the object keeps, and the first and the last `seq`
     * among them (test build, `GET /__test/proof-log/kept`), without reading the records.
     */
    kept(): Promise<KeptRecords>;
    /** The names of the tables of the object's SQLite, in byte order (test build, `GET /__test/proof-log/tables`). */
    tables(): Promise<string[]>;
    /** Every row of the permits to choose a face, every column, as stored (test build, `GET /__test/proof-log/face-permits`). */
    facePermits(): Promise<Record<string, unknown>[]>;
    /**
     * Begins the rebuild from the proof log named `token` (src/rebuild.ts;
     * test build, `POST /__test/proof-log/rebuild`); whether one was begun: not
     * if the last one the object began has that name. Its steps are the
     * alarm's: `runAlarm()` makes one.
     */
    beginRebuild(token: string): Promise<boolean>;
    /**
     * From now on the object's alarm does its work only when the test runs
     * it (`runAlarm`), or, with false, also when it rings by itself (test
     * build, `PUT /__test/proof-log/alarm-held`). Kept with the object: it
     * holds across `restart()`, and a new object starts without it.
     */
    holdAlarm(hold: boolean): Promise<void>;
    /** What the object knows of the last rebuild it began, or null (test build, `GET /__test/proof-log/rebuild`). */
    rebuildStatus(): Promise<{ token: string; status: "running" | "swapped" | "refused"; records: number; reason: string | null } | null>;
    /**
     * From now on the object waits this many milliseconds before it hashes
     * a record it is asked to write (test build,
     * `PUT /__test/proof-log/hash-delay`): other requests run during the wait,
     * which they do not during the hash itself in the local workerd. Kept
     * in memory: gone when the object starts again.
     */
    setHashDelay(ms: number): Promise<void>;
    /**
     * From now on a rollover reads at most `reads` log files to fix the
     * redaction prefix, or with null as many as the deployed object (test
     * build, `PUT /__test/proof-log/shard-reads`). Kept in memory.
     */
    setShardReads(reads: number | null): Promise<void>;
    /** How many times the object has hashed a record since it started: more than the submissions it was asked to write, if any was hashed again for another `seq`. */
    hashes(): Promise<number>;
    /**
     * From now on the object's writes or reads of one object of the data
     * bucket go wrong in one way, or, with null, none does (test build,
     * `PUT /__test/proof-log/bucket-fault`). Kept in memory: gone when the
     * object starts again.
     */
    setBucketFault(fault: BucketFault): Promise<void>;
    /** Returns once a write is waiting in the fault "put waits" (test build, `GET /__test/proof-log/bucket-fault`); throws after 20 seconds. */
    untilWriteWaits(): Promise<void>;
  };
  close(): Promise<void>;
}

export type { BucketFault, CardToWrite, KeptRecords, RuleEvent, RuleStateAnswer, StoredProofLog, StoredViews, TestSettings };

/**
 * The name of the proof log's object in the test environment (wrangler.jsonc,
 * `PROOF_LOG_OBJECT_NAME`), read from the file: clearing the test log
 * changes it there (README.md, "清空測試的證明紀錄"), and nothing here.
 */
const DEPLOYED_PROOF_LOG_OBJECT = String(unstable_readConfig({ config: join(WORKER_DIR, "wrangler.jsonc"), env: "test" }, { hideWarnings: true }).vars.PROOF_LOG_OBJECT_NAME);

export interface StartOptions {
  readonly publishFaceMap?: "test" | "production";
  readonly publicationTerms?: string;
  /** Loopback address of a shared verifier or one address per issuer. */
  readonly proofContainerUrl?: TestContainerUrl;
  /** Timestamp the app harness's requests in Node and in the test Worker. */
  readonly requestTiming?: boolean;
  /** With the files of the verifier in the Worker (test/build.ts). The setting `PROOF_VERIFIER` says whether proofs go to it. */
  readonly verifierModules?: boolean;
  /** How long the mirror waits for the fake MOICA, in milliseconds. The deployed build waits minutes (src/target.ts). */
  readonly crlTimeoutMs?: number;
  /** Override the build deadline to exercise timeout without a minute-long wait. */
  readonly crlTreeTimeoutMs?: number;
  /**
   * Settings of the environment to start with in place of wrangler.jsonc's:
   * which proof log (`PROOF_LOG_KIND`) and the name of its object
   * (`PROOF_LOG_OBJECT_NAME`). The configuration file is not changed. With a
   * production log the files of Static Assets get the headers of a
   * production log's site (scripts/site-files.ts): those are fixed when
   * the Worker starts, and `setSettings` does not change them.
   */
  readonly settings?: TestSettings;
  /**
   * Other Workers that run in the same workerd, with their service bindings
   * to this one connected as Cloudflare connects them: the designers' studio
   * (studio/test/harness.ts). Each is sent requests with `alongside`.
   */
  readonly alongside?: readonly { readonly configPath: string; readonly env: string; readonly prebuiltWorkerDir: string }[];
  /** For how long a round goes on starting files an earlier round left without a line, in milliseconds. By default the deployed build's (src/round-budget.ts). */
  readonly crlCatchUpMs?: number;
  /** The issuer keys of the build, one G2 and one G3. By default the test's own, which sign the CRLs of test/crls.ts. */
  readonly issuers?: readonly IssuerKey[];
  /** Circuits added to the table, and dates from which the test log takes no new record of a circuit. By default none (test/build.ts). */
  readonly circuits?: TestCircuits;
  /**
   * A directory whose files Static Assets serves as the card proof page
   * (/proof is its index.html, /proof/… the rest): a build of web/, or
   * files a test made up. By default there is none, as in a deploy made
   * before web/ is built for it.
   */
  readonly proofFiles?: string;
  /** Exercise shared visitor HTML caching instead of requesting fresh pages after fixture changes. */
  readonly visitorCache?: boolean;
  /**
   * Other limits than wrangler.jsonc has for the per-IP classes
   * (ADR-0026), by binding: the copy of the configuration this Worker runs
   * from gets these numbers in place of its own. The file in the
   * repository is not changed.
   */
  readonly rateLimits?: Readonly<Partial<Record<RateBinding, number>>>;
}

/** The bindings of the per-IP limits (wrangler.jsonc, "ratelimits"). */
export type RateBinding = "RATE_CHALLENGES" | "RATE_CARD_STATE" | "RATE_RECORDS" | "RATE_CARD_FACE" | "RATE_PUBLIC_READS" | "RATE_PAGES" | "RATE_COUNTS" | "RATE_FEEDBACK" | "RATE_FACE_PREVIEWS" | "RATE_CARD_PAGES";

/** Replaces the specified limits in a copy of the test environment's configuration. */
export function withRateLimits(config: Unstable_RawConfig, limits: Readonly<Partial<Record<RateBinding, number>>>): Unstable_RawConfig {
  const out = structuredClone(config);
  const bindings = out.env?.test?.ratelimits ?? [];
  for (const [name, limit] of Object.entries(limits)) {
    const matching = bindings.filter((binding) => binding.name === name);
    if (matching.length !== 1) throw new Error(`Expected exactly one test environment rate limit for ${name}`);
    matching[0]!.simple.limit = limit;
  }
  return out;
}

/** The headers of a request that are not passed on: node:http or `toWorker` writes its own. */
const NOT_PASSED_ON = new Set(["connection", "keep-alive", "transfer-encoding", "content-length", "host", "expect"]);
/** The content codings undici's fetch decodes, as miniflare's `dispatchFetch` gets bodies back. */
const DECODERS: Readonly<Record<string, (bytes: Buffer) => Buffer>> = {
  gzip: zlib.gunzipSync,
  "x-gzip": zlib.gunzipSync,
  deflate: zlib.inflateSync,
  br: zlib.brotliDecompressSync,
  ...("zstdDecompressSync" in zlib && { zstd: (zlib as unknown as { zstdDecompressSync: (bytes: Buffer) => Buffer }).zstdDecompressSync }),
};
/** The statuses whose response has no body (Fetch). */
const NULL_BODY = new Set([204, 205, 304]);
/** How many redirects fetch follows. */
const REDIRECTS = 20;

/** What came back on the connection: the body as workerd sent it. */
interface WorkerAnswer {
  readonly status: number;
  readonly statusText: string;
  readonly headers: Headers;
  readonly bytes: Buffer;
}

/** How long a connection may have been idle and still be used, as in miniflare's pool. workerd closes an idle one later: after 5 s, says miniflare; one was still open after 12 s when it was measured. */
const IDLE_MS = 1000;

/**
 * A whole turn of the event loop (the second wait ends after a poll). A test may hold the loop for longer than workerd
 * keeps an idle connection, as one that runs another program and waits for it does; the timers that close idle
 * connections and the closes workerd sent are then all still waiting, and a request made right away goes out on a
 * connection workerd has closed: "fetch failed" (issues #809, #1088). After the turn they have run.
 */
async function loopTurn(): Promise<void> {
  await setImmediate();
  await setImmediate();
}

/**
 * The connections to the Worker at `entry`. One is used again only when it was idle for less than `IDLE_MS` by the clock
 * when the next request is made: a timer, as in miniflare's pool, runs late when a test holds the event loop, and the
 * request then goes out on a connection workerd has closed (issue #809). Not a new one for every request: each leaves a
 * port in TIME_WAIT, and a busy run uses all the ports up (EADDRNOTAVAIL).
 */
class Connections extends Agent {
  readonly #entry: URL;
  readonly #idleSince = new WeakMap<Socket, number>();
  readonly #closeAfterAnswer = new WeakSet<Socket>();

  constructor(entry: URL) {
    super({ keepAlive: true });
    this.#entry = entry;
  }

  /** Node asks this when the answer is in: whether to keep the connection. */
  override keepSocketAlive(socket: Socket): boolean {
    if (this.#closeAfterAnswer.has(socket)) return false;
    this.#idleSince.set(socket, performance.now());
    // It answers a boolean (Node's documentation); @types/node has void.
    return (super.keepSocketAlive as (socket: Socket) => boolean).call(this, socket);
  }

  #closeIdle(): void {
    const now = performance.now();
    for (const socket of Object.values(this.freeSockets).flatMap((sockets) => (sockets ?? []) as Socket[])) {
      if (now - (this.#idleSince.get(socket) ?? 0) >= IDLE_MS) socket.destroy();
    }
  }

  /** One request and its answer. */
  async roundTrip(method: string, path: string, headers: Record<string, string>, body: Buffer | undefined, signal: AbortSignal | undefined): Promise<WorkerAnswer> {
    // So that a close that arrived while a test held the loop is seen before a connection is chosen.
    await loopTurn();
    this.#closeIdle();
    return new Promise((resolve, reject) => {
      const req = httpRequest(this.#entry, { method, path, headers, agent: this, ...(signal !== undefined && { signal }) }, (res) => {
        // The Worker refuses some requests before it reads their body (a 404, a 429), and workerd may then close the
        // connection (issue #827). Which ones were read cannot be seen from here.
        if (body !== undefined && (res.statusCode ?? 0) >= 400) this.#closeAfterAnswer.add(res.socket);
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const out = new Headers();
          for (let i = 0; i < res.rawHeaders.length; i += 2) out.append(res.rawHeaders[i]!, res.rawHeaders[i + 1]!);
          resolve({ status: res.statusCode ?? 0, statusText: res.statusMessage ?? "", headers: out, bytes: Buffer.concat(chunks) });
        });
        res.on("error", reject);
      });
      req.on("error", reject);
      req.end(body);
    });
  }
}

/** The body of `answer` without its content codings, as undici's fetch gives it; a body in a coding it does not know, as it came. */
function decoded(answer: WorkerAnswer): Buffer {
  const codings = (answer.headers.get("content-encoding") ?? "").split(",").map((c) => c.trim().toLowerCase()).filter((c) => c !== "");
  if (answer.bytes.length === 0 || codings.some((c) => DECODERS[c] === undefined)) return answer.bytes;
  return codings.reduceRight((bytes, c) => DECODERS[c]!(bytes), answer.bytes);
}

/**
 * A request to the Worker the test harness started at `entry`, on one of `connections`. Not wrangler's `server.fetch`:
 * miniflare sends it on a kept-alive connection from a pool of its own, and when workerd has closed that connection the
 * request fails with "fetch failed" (issue #809, as in #735); nothing a request says changes how the pool keeps them.
 *
 * The Worker gets what `server.fetch` sent it: the URL in `MF-Original-URL`, the headers undici's fetch adds to
 * every request (not those it adds to a conditional or a range request). A body workerd encoded comes back decoded, its
 * encoding in `MF-Content-Encoding`; an exception the Worker did not catch is a
 * 500; a redirect to the same origin is followed as fetch follows one, and one to another origin, which would leave the
 * local workerd, is an error.
 */
async function toWorker(connections: Connections, entry: URL, input: string, init: RequestInit = {}, requestTiming = false): Promise<Response> {
  const first = new Request(new URL(input, entry), init);
  const timingId = requestTiming ? first.headers.get("x-iamreal-test-request-id") : null;
  let target = new URL(first.url);
  let method = first.method;
  let body = first.body === null ? undefined : Buffer.from(await first.arrayBuffer());
  const sent: Record<string, string> = {};
  first.headers.forEach((value, name) => {
    if (!NOT_PASSED_ON.has(name)) sent[name] = value;
  });
  for (let redirects = 0; ; redirects++) {
    const headers: Record<string, string> = {
      accept: "*/*",
      "accept-encoding": target.protocol === "https:" ? "br, gzip, deflate" : "gzip, deflate",
      "accept-language": "*",
      "sec-fetch-mode": "cors",
      "user-agent": "undici",
      ...sent,
      connection: "keep-alive",
      "mf-original-url": target.href,
      "mf-disable-pretty-error": "true",
      ...(body !== undefined && { "content-length": String(body.length) }),
    };
    const dispatched = timingId === null ? 0 : performance.now();
    const answer = await connections.roundTrip(method, `${target.pathname}${target.search}`, headers, body, init.signal ?? undefined);
    const received = timingId === null ? 0 : performance.now();
    const bytes = decoded(answer);
    const encoding = answer.headers.get("content-encoding");
    if (timingId !== null) {
      console.log(`app-backend timing ${JSON.stringify({ phase: "worker_body", id: timingId, atMs: Date.now(), status: answer.status,
        roundTripMs: +(received - dispatched).toFixed(2), decodeMs: +(performance.now() - received).toFixed(2),
        encodedBytes: answer.bytes.length, decodedBytes: bytes.length })}`);
    }
    if (encoding !== null) {
      answer.headers.delete("content-encoding");
      answer.headers.set("mf-content-encoding", encoding);
    }
    const location = answer.headers.get("location");
    if (first.redirect !== "manual" && [301, 302, 303, 307, 308].includes(answer.status) && location !== null) {
      const next = new URL(location, target);
      if (first.redirect === "error" || redirects === REDIRECTS || next.origin !== target.origin) {
        throw new Error(`${method} ${target.href}: ${answer.status} to ${next.href}, which the harness does not follow (send redirect: "manual")`);
      }
      // As fetch does: a 303, and a 301 or 302 to a POST, is followed with a GET and no body.
      if (answer.status === 303 ? method !== "HEAD" : (answer.status === 301 || answer.status === 302) && method === "POST") {
        method = "GET";
        body = undefined;
        for (const name of ["content-type", "content-language", "content-location", "content-encoding"]) delete sent[name];
      }
      target = next;
      continue;
    }
    const noBody = NULL_BODY.has(answer.status) || method === "HEAD";
    return new Response(noBody ? null : new Uint8Array(bytes), { status: answer.status, statusText: answer.statusText, headers: answer.headers });
  }
}

/**
 * Waits, if need be, until the real minute has ten seconds left. The local workerd counts the per-IP limits in fixed
 * minutes of the real clock, so a test that fills a class and then expects 429 fails when the minute changes in between
 * (issue #841). Called right before such a test's requests, which take less than that.
 */
export async function minuteWithRoom(): Promise<void> {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 10_000) await new Promise((resolve) => setTimeout(resolve, left + 50));
}

/** Builds the test build and starts it in the local workerd, with a fake MOICA that has no CRL yet. */
export async function startWorker(options: StartOptions = {}): Promise<TestWorker> {
  // Validate the overrides before opening the fake MOICA server.
  const { rawConfig } = experimental_readRawConfig({ config: join(WORKER_DIR, "wrangler.jsonc") });
  const config = options.rateLimits === undefined ? rawConfig : withRateLimits(rawConfig, options.rateLimits);
  config.dev = { ...config.dev, enable_containers: false };
  {
    const test = config.env?.test;
    if (test === undefined) throw new Error("wrangler.jsonc has no test environment");
    if (options.publicationTerms) test.vars = { ...test.vars, SELF_PUBLISH_TERMS_SHA256: options.publicationTerms };
    if (options.publishFaceMap) test.vars = { ...test.vars, PUBLISH_FACE_MAP: options.publishFaceMap };
    else if (test.vars) delete test.vars.PUBLISH_FACE_MAP;
  }
  mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
  const dir = mkdtempSync(join(WORKER_DIR, "test-output", "worker-"));
  // The assets resolve beside the copy. Only the Container tests start an
  // image, separately, with rebuilt keys. Most suites use the stand-in.
  const run = mkdtempSync(join(WORKER_DIR, "test-output", "run-"));
  copyFileSync(join(WORKER_DIR, "container.Dockerfile"), join(run, "container.Dockerfile"));
  writeFileSync(join(run, "wrangler.jsonc"), JSON.stringify(config));
  cpSync(join(WORKER_DIR, "site"), join(run, "site"), { recursive: true, filter: (source) => source !== join(WORKER_DIR, "site", "proof") });
  if (options.proofFiles !== undefined) cpSync(options.proofFiles, join(run, "site", "proof"), { recursive: true });
  // site/_headers in the repository is a test log's site's; a production log's has its own.
  if (options.settings?.PROOF_LOG_KIND === "production") writeFileSync(join(run, "site", "_headers"), siteHeaders("production"));
  const server = createTestHarness({ root: run, workers: [{ configPath: "wrangler.jsonc", env: "test", prebuiltWorkerDir: dir }, ...(options.alongside ?? [])] });
  const moica = await FakeMoica.start();
  let url: URL;
  try {
    buildWorker("test", dir, {
      moica: moica.origin,
      proofContainerUrl: options.proofContainerUrl,
      requestTiming: options.requestTiming,
      verifierModules: options.verifierModules,
      crlTreeTimeoutMs: options.crlTreeTimeoutMs,
      issuers: options.issuers ?? testIssuers(),
      circuits: options.circuits,
      crlTimeoutMs: options.crlTimeoutMs ?? 2000,
      crlCatchUpMs: options.crlCatchUpMs ?? CRL_CATCH_UP_MS,
    });
    ({ url } = await server.listen());
  } catch (e) {
    await Promise.allSettled([server.close(), moica.close()]);
    rmSync(dir, { recursive: true, force: true });
    rmSync(run, { recursive: true, force: true });
    throw e;
  }
  const worker = server.getWorker<{ DATA: Bucket; CONNECTION_LOG: Bucket }>();
  /**
   * The Worker's bindings, its `scheduled` and its objects are reached through miniflare's proxy, on kept-alive connections
   * from miniflare's pool, which closes one that was idle for a second, by a timer. Every call from a test on `worker`
   * starts here, after `loopTurn`: the timer has then run, however long the test held the event loop (issue #1088). The
   * other requests on that pool, `alongside` and `untilWriteWaits`, and `restart`, wait for the turn themselves.
   */
  const viaProxy = async (): Promise<typeof worker> => {
    await loopTurn();
    return worker;
  };
  const bindings = async () => (await viaProxy()).getEnv();
  const evict = async (name: string): Promise<void> => {
    await (await viaProxy()).evictDurableObject("PROOF_LOG" as never, { name });
  };
  const connections = new Connections(url);
  /** A request to the Worker (`toWorker`): the harness's own to `/__test/…`, and those of `fetch` below, which also keeps the challenges it is given. */
  const send = (input: string, init?: RequestInit): Promise<Response> => toWorker(connections, url, input, init, options.requestTiming);
  let settings: TestSettings = {};
  /** How many marks `logLinesSoFar` has written. */
  let logMarks = 0;
  const proofLogObject = (): { name: string } => ({ name: settings.PROOF_LOG_OBJECT_NAME ?? DEPLOYED_PROOF_LOG_OBJECT });
  /** The objects the settings named before and no longer do, that `switchProofLog` has yet to start with settings that make them replaced ones. */
  const replaced = new Set<string>();
  const setSettings = async (next: TestSettings): Promise<void> => {
    const res = await send("/__test/settings", { method: "PUT", body: JSON.stringify(next) });
    if (res.status !== 204) throw new Error(`replacing the settings: HTTP ${res.status}`);
    replaced.add(proofLogObject().name);
    settings = next;
    replaced.delete(proofLogObject().name);
  };
  /** Every challenge `POST /api/v1/challenges` has given out through this object. */
  const issued: string[] = [];
  /** When the test last set the clock, by the real one (`alarmWait`). */
  let clockSetAt = Date.now();
  const fetch = async (input: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    if (options.visitorCache !== true && !headers.has("Cache-Control")) headers.set("Cache-Control", "no-cache");
    const res = await send(input, { ...init, headers });
    if (res.status === 200 && init?.method === "POST" && input === "/api/v1/challenges") {
      const body = (await res.clone().json()) as { challenge?: unknown };
      if (typeof body.challenge === "string") issued.push(body.challenge);
    }
    return res;
  };
  if (options.settings !== undefined) await setSettings(options.settings);

  /** Runs the alarm of the object the settings name, or of the one named `name`; answers the HTTP status. */
  const alarmStatus = async (name: string | null): Promise<number> =>
    (await send(`/__test/proof-log/alarm${name === null ? "" : `?object=${encodeURIComponent(name)}`}`, { method: "POST" })).status;
  /** When the object's alarm is set for, by the real clock, or null. */
  const alarmTime = async (): Promise<number | null> => {
    const res = await send("/__test/proof-log/alarm");
    if (res.status !== 200) throw new Error(`reading the alarm: HTTP ${res.status}`);
    return ((await res.json()) as { alarm: number | null }).alarm;
  };
  const runAlarmOf = async (name: string | null): Promise<void> => {
    const status = await alarmStatus(name);
    if (status !== 204) throw new Error(`running the alarm${name === null ? "" : ` of ${name}`}: HTTP ${status}`);
  };

  return {
    setSettings,
    async switchProofLog(next) {
      await setSettings(next);
      for (const name of [...replaced]) {
        try {
          await evict(name);
        } catch (e) {
          if (!(e instanceof Error && e.message.includes("not currently running"))) throw e;
        }
        // Its alarm, which then finds the object replaced and sets none: started now, not when the alarm would ring.
        // Also an object that was not running: it may still have an alarm set.
        // 500: the settings are ones no object starts with; it is started at the next switch.
        const status = await alarmStatus(name);
        if (status === 204) replaced.delete(name);
        else if (status !== 500) throw new Error(`running the alarm of ${name}: HTTP ${status}`);
      }
    },
    url,
    moica,
    fetch,
    runSchedule: async () => (await viaProxy()).scheduled({ cron: HOURLY, scheduledTime: new Date() }),
    async files(prefix = "") {
      const { DATA } = await bindings();
      const keys: string[] = [];
      for (let cursor: string | undefined; ; ) {
        const page = await DATA.list({ prefix, ...(cursor !== undefined && { cursor }) });
        keys.push(...page.objects.map((o) => o.key));
        if (!page.truncated) break;
        cursor = page.cursor;
      }
      const out: StoredFile[] = [];
      for (const key of keys.sort()) {
        const object = await DATA.get(key);
        if (!object) throw new Error(`${key} was listed but is not there`);
        out.push({ key, etag: object.etag, bytes: new Uint8Array(await object.arrayBuffer()), cacheControl: object.httpMetadata?.cacheControl, contentType: object.httpMetadata?.contentType, uploaded: new Date(object.uploaded) });
      }
      return out;
    },
    async setClock(time) {
      clockSetAt = Date.now();
      const res = await send("/__test/clock", { method: "PUT", body: String(time.getTime()) });
      if (res.status !== 204) throw new Error(`setting the clock: HTTP ${res.status}`);
    },
    logLines: () => server.getLogs().map((l) => l.message).filter((line) => !line.startsWith(LOG_MARK)),
    async logLinesSoFar() {
      const mark = `${LOG_MARK}${++logMarks}`;
      const res = await send("/__test/log-mark", { method: "POST", body: mark });
      if (res.status !== 204) throw new Error(`writing a mark to the log: HTTP ${res.status}`);
      for (const end = Date.now() + 10_000; ; await new Promise((resolve) => setTimeout(resolve, 10))) {
        const lines = server.getLogs().map((l) => l.message);
        const at = lines.indexOf(mark);
        if (at !== -1) return lines.slice(0, at).filter((line) => !line.startsWith(LOG_MARK));
        if (Date.now() > end) throw new Error("the log mark did not reach the test in 10 s");
      }
    },
    async seen() {
      const res = await send("/__test/seen");
      if (res.status !== 200) throw new Error(`asking what reached the Worker: HTTP ${res.status}`);
      return (await res.json()) as string[];
    },
    async issueChallenge(randomHex) {
      if (randomHex !== undefined) {
        const set = await send("/__test/proof-log/next-random", { method: "PUT", body: randomHex });
        if (set.status !== 204) throw new Error(`setting the next challenge's bytes: HTTP ${set.status}`);
      }
      const res = await fetch("/api/v1/challenges", { method: "POST" });
      if (res.status !== 200) throw new Error(`asking for a challenge: HTTP ${res.status} ${await res.text()}`);
      return ((await res.json()) as { challenge: string }).challenge;
    },
    async setVerifier(which) {
      const res = await send("/__test/verifier", { method: "PUT", body: which });
      if (res.status !== 204) throw new Error(`choosing the verifier: HTTP ${res.status}`);
    },
    async setWorkerVerifierFaults(faults) {
      const res = await send("/__test/worker-verifier-fault", { method: "PUT", body: JSON.stringify(faults) });
      if (res.status !== 204) throw new Error(`setting the verifier's faults: HTTP ${res.status}`);
    },
    async verifyProof(circuit, proof, publicInputs) {
      const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
      const res = await send("/__test/verify", { method: "POST", body: JSON.stringify({ circuit, proof: base64(proof), publicInputs: publicInputs.map(base64) }) });
      if (res.status !== 200) throw new Error(`verifying a proof: HTTP ${res.status}`);
      return await res.json() as Awaited<ReturnType<TestWorker["verifyProof"]>>;
    },
    async runVerifierSchedule() {
      const res = await send("/__test/verifier-schedule", { method: "POST" });
      if (res.status !== 204) throw new Error(`the verifiers' schedule: HTTP ${res.status}`);
    },
    async evictWorkerVerifier(name) {
      await (await viaProxy()).evictDurableObject("WORKER_VERIFIER" as never, { name });
    },

    async putFile(key, bytes, cacheControl, contentType, customMetadata) {
      await (await bindings()).DATA.put(key, bytes, { ...(customMetadata && { customMetadata }), httpMetadata: { ...(cacheControl !== undefined && { cacheControl }), ...(contentType !== undefined && { contentType }) } });
    },
    async deleteFile(key) {
      await (await bindings()).DATA.delete(key);
    },
    async connectionLog() {
      const { CONNECTION_LOG } = await bindings();
      const keys: string[] = [];
      for (let cursor: string | undefined; ; ) {
        const page = await CONNECTION_LOG.list({ ...(cursor !== undefined && { cursor }) });
        keys.push(...page.objects.map((o) => o.key));
        if (!page.truncated) break;
        cursor = page.cursor;
      }
      const out = [];
      for (const key of keys.sort()) {
        const object = await CONNECTION_LOG.get(key);
        if (!object) throw new Error(`${key} was listed but is not there`);
        const bytes = new Uint8Array(await object.arrayBuffer());
        const text = new TextDecoder().decode(bytes);
        const contentType = object.httpMetadata?.contentType;
        const entry = contentType?.startsWith("image/") ? {} : (JSON.parse(text) as Record<string, unknown>);
        out.push({ key, text, bytes, entry, contentType, uploaded: object.uploaded, etag: object.etag });
      }
      return out;
    },
    async ringCounts() {
      const res = await send("/__test/counts/alarm", { method: "POST" });
      if (res.status !== 204) throw new Error(`ringing the counts' alarm: HTTP ${res.status} ${await res.text()}`);
    },
    faces: (() => {
      const door = async <T>(path: string, init: RequestInit): Promise<T> => {
        const res = await fetch(`/__test/faces${path}`, init);
        if (res.status !== 200) throw new Error(`the faces' door ${path}: HTTP ${res.status} ${await res.text()}`);
        return (await res.json()) as T;
      };
      const setting = (body: unknown): Promise<Setting> => door("/setting", { method: "POST", body: JSON.stringify(body) });
      /** One of the object's own methods that change a setting a step at a time. */
      const step = (method: string, args: readonly unknown[]): Promise<Setting> => setting({ step: { method, args } });
      return {
        list: (fields, categories, picture) => door<Listing>("/list", { method: "POST", headers: { "X-Face": encodeURIComponent(JSON.stringify({ fields, categories })) }, body: picture as BodyInit }),
        listForStudio: ({ picture, ...work }) => door<StudioListing>("/list-for-studio", { method: "POST", headers: { "X-Face": encodeURIComponent(JSON.stringify(work)) }, body: picture as BodyInit }),
        forStudioHas: () => door<unknown[]>("/for-studio", {}),
        patrolWorks: () => door("/patrol", {}),
        now: () => door<FacesNow>("", {}),
        licensedTerms: () => door<Record<string, string>>("/terms", {}),
        setCategory: (code, name, position, faces) => setting({ category: { code, name, position, faces } }),
        makeCategory: (...args) => step("makeCategory", args),
        nameCategory: (...args) => step("nameCategory", args),
        moveCategory: (...args) => step("moveCategory", args),
        removeCategory: (...args) => step("removeCategory", args),
        addFaces: (...args) => step("addFaces", args),
        moveFace: (...args) => step("moveFace", args),
        dropFace: (...args) => step("dropFace", args),
        setRow: (faces) => setting({ row: faces }),
        setDefault: (code) => setting({ default: code }),
        ban: (code) => door<Relisting>("/ban", { method: "POST", body: code }),
        takedown: (code, reason = "curation") => door<Relisting>(`/takedown?${new URLSearchParams({ reason })}`, { method: "POST", body: code }),
        unban: (code, categories = []) => door<Relisting>(`/unban?${new URLSearchParams(categories.map((c) => ["category", c]))}`, { method: "POST", body: code }),
        changeOffering: (code, action) => door<OfferingChanged>("/maintainer-offering", { method: "POST", body: JSON.stringify({ code, action }) }),
        async choose(scopedId, code) {
          const res = await send("/__test/faces/chosen", { method: "PUT", body: JSON.stringify({ scoped_id: scopedId, face: code }) });
          if (res.status !== 204) throw new Error(`choosing a face: HTTP ${res.status}`);
        },
        async overload(overloaded) {
          const res = await send("/__test/faces-overloaded", { method: "PUT", body: String(overloaded) });
          if (res.status !== 204) throw new Error(`setting the overload of the faces' object: HTTP ${res.status}`);
        },
        async failWrites(fails) {
          const res = await send("/__test/faces/fail-writes", { method: "PUT", body: String(fails) });
          if (res.status !== 204) throw new Error(`setting the faces' failing writes: HTTP ${res.status}`);
        },
        async sharePictures(share) {
          const res = await send("/__test/faces/share-pictures", { method: "PUT", body: String(share) });
          if (res.status !== 204) throw new Error(`letting faces share pictures: HTTP ${res.status}`);
        },
        async beforeTopicDescriptions() {
          const res = await send("/__test/faces/before-topic-descriptions", { method: "POST" });
          if (res.status !== 204) throw new Error(`the faces before topic descriptions: HTTP ${res.status}`);
        },
      };
    })(),
    alongside: (name) => async (input, init) => {
      await loopTurn();
      return (await server.getWorker(name).fetch(input, { redirect: "manual", ...init } as never)) as unknown as Response;
    },
    async setAccessCerts(certs) {
      const res = await send("/__test/access-certs", { method: "PUT", body: JSON.stringify(certs) });
      if (res.status !== 204) throw new Error(`setting the Access certs: HTTP ${res.status}`);
    },
    async accessCertsAsked() {
      const res = await send("/__test/access-certs");
      if (res.status !== 200) throw new Error(`reading what was asked of the Access certs: HTTP ${res.status}`);
      return (await res.json()) as string[];
    },
    async putInConnectionLogBucket(key, body, contentType) {
      await (await bindings()).CONNECTION_LOG.put(key, body, contentType ? { httpMetadata: { contentType } } : undefined);
    },
    async deleteInConnectionLogBucket(key) {
      await (await bindings()).CONNECTION_LOG.delete(key);
    },
    async emptyConnectionLog() {
      const { CONNECTION_LOG } = await bindings();
      for (;;) {
        const page = await CONNECTION_LOG.list();
        if (page.objects.length === 0) return;
        for (const o of page.objects) await CONNECTION_LOG.delete(o.key);
      }
    },
    async failConnectionLog(fails) {
      const res = await send("/__test/connection-log-fault", { method: "PUT", body: String(fails) });
      if (res.status !== 204) throw new Error(`setting the connection log's fault: HTTP ${res.status}`);
    },
    async failFeedbackMail(fails) {
      const res = await send("/__test/feedback-mail", { method: "PUT", body: String(fails) });
      if (res.status !== 204) throw new Error(`setting the mail binding's fault: HTTP ${res.status}`);
    },
    async feedbackMails() {
      const res = await send("/__test/feedback-mail");
      if (res.status !== 200) throw new Error(`reading the mails taken: HTTP ${res.status}`);
      return (await res.json()) as Record<string, unknown>[];
    },
    async overloadProofLog(overloaded) {
      const res = await send("/__test/proof-log-overloaded", { method: "PUT", body: String(overloaded) });
      if (res.status !== 204) throw new Error(`setting the proof log's overload: HTTP ${res.status}`);
    },
    async overloadCardProofsSwitch(overloaded) {
      const res = await send("/__test/card-proofs-switch-overloaded", { method: "PUT", body: String(overloaded) });
      if (res.status !== 204) throw new Error(`setting the switch's overload: HTTP ${res.status}`);
    },
    async failCardProofsSwitchWrites(fails) {
      const res = await send("/__test/card-proofs-switch/fail-writes", { method: "PUT", body: String(fails) });
      if (res.status !== 204) throw new Error(`setting the switch's failing writes: HTTP ${res.status}`);
    },
    async newestCrls() {
      const res = await send("/__test/newest-crls");
      if (res.status !== 200) throw new Error(`asking the proof log's object: HTTP ${res.status} ${await res.text()}`);
      return (await res.json()) as NewestCrls;
    },
    async restart() {
      await loopTurn();
      await server.update((current) => ({ ...current }));
    },
    clearedProofLog: (name) => ({
      restart: () => evict(name),
      runAlarm: () => runAlarmOf(name),
      async hasAlarm() {
        const res = await send(`/__test/proof-log/alarm?object=${encodeURIComponent(name)}`);
        if (res.status !== 200) throw new Error(`reading the alarm of ${name}: HTTP ${res.status}`);
        return ((await res.json()) as { alarm: number | null }).alarm !== null;
      },
    }),
    proofLog: {
      restart: () => evict(proofLogObject().name),
      async dropNewestCrls() {
        const res = await send("/__test/proof-log/drop-newest-crls", { method: "POST" });
        if (res.status !== 204) throw new Error(`dropping the table of the newest CRLs: HTTP ${res.status}`);
      },
      async makeRetiredTables(first, record) {
        const res = await send("/__test/proof-log/make-retired-tables", { method: "POST", body: JSON.stringify({ first, record }) });
        if (res.status !== 204) throw new Error(`making the retired tables: HTTP ${res.status}`);
      },
      async dropCrlArrivals() {
        const res = await send("/__test/proof-log/drop-crl-arrivals", { method: "POST" });
        if (res.status !== 204) throw new Error(`dropping the table of when each CRL was first told: HTTP ${res.status}`);
      },
      async setNewestCrls(newest) {
        const res = await send("/__test/proof-log/newest-crls", { method: "PUT", body: JSON.stringify(newest) });
        if (res.status !== 204) throw new Error(`telling the newest CRLs: HTTP ${res.status}`);
      },
      async setExtraWork(due, everyMs) {
        const res = await send("/__test/proof-log/extra-work", { method: "PUT", body: JSON.stringify({ due: due.getTime(), every: everyMs }) });
        if (res.status !== 204) throw new Error(`setting the extra work: HTTP ${res.status}`);
      },
      async extraWorkRuns() {
        const res = await send("/__test/proof-log/extra-work");
        if (res.status !== 200) throw new Error(`reading the extra work: HTTP ${res.status}`);
        return ((await res.json()) as { runs: number[] }).runs.map((ms) => new Date(ms));
      },
      runAlarm: () => runAlarmOf(null),
      async alarmInMs() {
        const alarm = await alarmTime();
        return alarm === null ? null : alarm - Date.now();
      },
      async alarmWait() {
        const alarm = await alarmTime();
        return alarm === null ? null : { least: alarm - Date.now(), most: alarm - clockSetAt };
      },
      async setStoredSchemaVersion(to) {
        const res = await send("/__test/proof-log/schema-version", { method: "PUT", body: JSON.stringify({ to }) });
        if (res.status !== 204) throw new Error(`changing the stored schema version: HTTP ${res.status}`);
      },
      async setStoredRulesVersion(to) {
        const res = await send("/__test/proof-log/rules-version", { method: "PUT", body: JSON.stringify({ to }) });
        if (res.status !== 204) throw new Error(`changing the stored rules version: HTTP ${res.status}`);
      },
      async failWritesTo(what) {
        const res = await send("/__test/proof-log/fail-writes", { method: "PUT", body: JSON.stringify({ what }) });
        if (res.status !== 204) throw new Error(`making writes fail: HTTP ${res.status} ${await res.text()}`);
      },
      async applyRuleEvent(event) {
        const res = await send("/__test/proof-log/rule-event", { method: "POST", body: JSON.stringify(event) });
        if (res.status !== 200) throw new Error(`applying a rule event: HTTP ${res.status} ${await res.text()}`);
        return (await res.json()) as { valid: boolean; reason?: string; kinds?: { platform: string; kind: string }[] };
      },
      async knownChallenges() {
        const known: string[] = [];
        for (const challenge of issued) {
          const production = (settings.PROOF_LOG_KIND ?? "test") === "production";
          const body = {
            scope_string: production ? "iamreal:public:0_______________" : "iamreal-test:public:0__________",
            scoped_id: "0400000000000000000000000000000000000000000000000000",
            accounts: [],
            challenge,
            issuer: "G3",
            smt_root: "0".repeat(64),
            // A challenge lookup happens before circuit selection. An unknown
            // digest avoids invoking the Container for a known challenge.
            circuit: "0".repeat(64),
            proof: Buffer.alloc(CIRCUITS.card_proof_rs4096.proofLength, 1).toString("base64"),
          };
          const res = await send("/api/v1/records", { method: "POST", body: JSON.stringify(body) });
          const { error } = (await res.json()) as { error?: string };
          if (error === "proof" || error === "challenge_attempts") known.push(challenge);
          else if (error !== "challenge_unknown") throw new Error(`asking whether a challenge is known: HTTP ${res.status} ${error}`);
        }
        return known.sort();
      },
      async writeCard(card) {
        const res = await send("/__test/proof-log/card", { method: "PUT", body: JSON.stringify(card) });
        if (res.status !== 204) throw new Error(`writing a card: HTTP ${res.status}`);
      },
      async writeCards(cards) {
        const res = await send("/__test/proof-log/cards", { method: "PUT", body: JSON.stringify(cards) });
        if (res.status !== 204) throw new Error(`writing cards: HTTP ${res.status}`);
      },
      async cardsCopy(what) {
        const res = await send("/__test/proof-log/cards-copy", { method: "POST", body: JSON.stringify({ what }) });
        if (res.status !== 204) throw new Error(`the copy of the card state table: HTTP ${res.status} ${await res.text()}`);
      },
      async ruleState(scopeString, scopedId) {
        const res = await send("/__test/proof-log/rule-state", { method: "POST", body: JSON.stringify({ scope_string: scopeString, scoped_id: scopedId }) });
        if (res.status !== 200) throw new Error(`reading the rule state: HTTP ${res.status} ${await res.text()}`);
        return (await res.json()) as RuleStateAnswer;
      },
      async views() {
        const res = await send("/__test/proof-log/views");
        if (res.status !== 200) throw new Error(`reading the views: HTTP ${res.status} ${await res.text()}`);
        return (await res.json()) as StoredViews;
      },
      async pagePlans(question) {
        const res = await send("/__test/proof-log/page-plans", { method: "POST", body: JSON.stringify(question) });
        if (res.status !== 200) throw new Error(`reading the plans of the pages' reads: HTTP ${res.status} ${await res.text()}`);
        return (await res.json()) as PagePlans;
      },
      async viewsFilled() {
        const res = await send("/__test/proof-log/views-filled", { method: "POST" });
        if (res.status !== 204) throw new Error(`waiting for the views: HTTP ${res.status}`);
      },
      async clearViews() {
        const res = await send("/__test/proof-log/views", { method: "DELETE" });
        if (res.status !== 204) throw new Error(`clearing the views: HTTP ${res.status}`);
      },
      async forgetOrdinals() {
        const res = await send("/__test/proof-log/view-ordinals", { method: "DELETE" });
        if (res.status !== 204) throw new Error(`emptying view_ordinals: HTTP ${res.status}`);
      },
      async stored() {
        const res = await send("/__test/proof-log/stored");
        if (res.status !== 200) throw new Error(`reading the stored proof log: HTTP ${res.status} ${await res.text()}`);
        return (await res.json()) as StoredProofLog;
      },
      async kept() {
        const res = await send("/__test/proof-log/kept");
        if (res.status !== 200) throw new Error(`reading what the proof log keeps: HTTP ${res.status} ${await res.text()}`);
        return (await res.json()) as KeptRecords;
      },
      async beginRebuild(token) {
        const res = await send("/__test/proof-log/rebuild", { method: "POST", body: JSON.stringify({ token }) });
        if (res.status !== 200) throw new Error(`beginning a rebuild: HTTP ${res.status} ${await res.text()}`);
        return ((await res.json()) as { begun: boolean }).begun;
      },
      async holdAlarm(hold) {
        const res = await send("/__test/proof-log/alarm-held", { method: "PUT", body: String(hold) });
        if (res.status !== 204) throw new Error(`holding the alarm: HTTP ${res.status}`);
      },
      async rebuildStatus() {
        const res = await send("/__test/proof-log/rebuild");
        if (res.status !== 200) throw new Error(`reading the rebuild: HTTP ${res.status} ${await res.text()}`);
        return (await res.json()) as Awaited<ReturnType<TestWorker["proofLog"]["rebuildStatus"]>>;
      },
      async tables() {
        const res = await send("/__test/proof-log/tables");
        if (res.status !== 200) throw new Error(`reading the object's tables: HTTP ${res.status} ${await res.text()}`);
        return (await res.json()) as string[];
      },
      async facePermits() {
        const res = await send("/__test/proof-log/face-permits");
        if (res.status !== 200) throw new Error(`reading the permits: HTTP ${res.status} ${await res.text()}`);
        return (await res.json()) as Record<string, unknown>[];
      },
      async setHashDelay(ms) {
        const res = await send("/__test/proof-log/hash-delay", { method: "PUT", body: String(ms) });
        if (res.status !== 204) throw new Error(`setting the wait before a hash: HTTP ${res.status}`);
      },
      async setShardReads(reads) {
        const res = await send("/__test/proof-log/shard-reads", { method: "PUT", body: JSON.stringify(reads) });
        if (res.status !== 204) throw new Error(`setting the reads of a rollover: HTTP ${res.status}`);
      },
      async hashes() {
        const res = await send("/__test/proof-log/hash-delay");
        if (res.status !== 200) throw new Error(`reading the number of hashes: HTTP ${res.status}`);
        return ((await res.json()) as { hashes: number }).hashes;
      },
      async setBucketFault(fault) {
        const res = await send("/__test/proof-log/bucket-fault", { method: "PUT", body: JSON.stringify(fault) });
        if (res.status !== 204) throw new Error(`setting the bucket's fault: HTTP ${res.status}`);
      },
      async untilWriteWaits() {
        await loopTurn();
        for (const until = Date.now() + 20_000; Date.now() < until; await new Promise((resolve) => setTimeout(resolve, 20))) {
          const res = await server.fetch("/__test/proof-log/bucket-fault");
          if (((await res.json()) as { waits: boolean }).waits) return;
        }
        throw new Error("no write came to the bucket's fault");
      },
      async breakCard(scopedId) {
        const res = await send("/__test/proof-log/break-card", { method: "POST", body: JSON.stringify({ scope_string: "iamreal-test:public:0__________", scoped_id: scopedId, mend: false }) });
        if (res.status !== 204) throw new Error(`breaking a card's row: HTTP ${res.status}`);
      },
      async mendCard(scopedId) {
        const res = await send("/__test/proof-log/break-card", { method: "POST", body: JSON.stringify({ scope_string: "iamreal-test:public:0__________", scoped_id: scopedId, mend: true }) });
        if (res.status !== 204) throw new Error(`mending a card's row: HTTP ${res.status}`);
      },
      async breakTables() {
        const res = await send("/__test/proof-log/break", { method: "POST" });
        if (res.status !== 204) throw new Error(`breaking the tables: HTTP ${res.status}`);
      },
    },
    async close() {
      connections.destroy();
      await server.close();
      await moica.close();
      rmSync(dir, { recursive: true, force: true });
      rmSync(run, { recursive: true, force: true });
    },
  };
}
