// The entry point of the test build (test/build.ts): the Worker of
// src/index.ts, and in front of it the switches the tests need that the
// deployed Worker must not have. Never in the deployed build
// (test/bundle.test.ts).
//
// - Every request's body is read to the end before the Worker gets the
//   request (`withWholeBody`).
// - The clock, and the environment's settings. The settings a test replaces
//   are kept here, in memory, and laid over the environment the Worker and
//   the object are given. wrangler.jsonc is not touched: the deployed
//   settings are the ones the deploy build reads.
// - Which proof verifier `records` asks. A test worker starts with the one
//   the deployed Worker has (src/proof-container.ts), and the tests about proofs
//   keep it. A proof takes a real card's keys and seconds to make, so the
//   tests about everything else (the challenge, the CRLs, the record rules,
//   the write) switch to a stand-in that judges a proof by its first byte
//   (and on one value of it moves the clock, as a verification that took time),
//   as the Go backend's tests do (e159ab9:server/harness_test.go, fakeProofs). The
//   stand-in is behind the same interface the deployed Worker names its
//   verifier by (src/index.ts).
// - Doors to the proof log's object, for what no request can do. The object of
//   the test build is the deployed one (src/proof-log.ts) with methods added:
//   run its alarm now and read when it is set for; give it a second piece
//   of timed work; choose the random bytes of the next challenge, so that a
//   test gets the challenge a proof was made for; change the versions its
//   tables say they were made by and computed by; write a row of the card
//   state table as it is given, for the states the rules cannot leave;
//   break its tables, or one card's row, or make every write to one of them fail, to see what
//   the API answers when the back end itself fails; drop the table of the
//   newest CRLs; and run the record rules on the object's stored state for
//   an event the API would never write (an invalid record of a proof log),
//   and read the latest valid date and the cards of each account as the
//   object reads and counts them;
//   read the rows it keeps of its records and of the proof log as a whole,
//   which no endpoint shows yet; read the plan SQLite makes for each
//   statement the pages' reads run; and wait before it hashes a record, so
//   that requests sent at once do cross where the deployed object lets
//   them (in the local workerd the hash alone does not let another in);
//   and make a write or a read of the data bucket go wrong, to see what
//   becomes of a full log file that could not be moved there.
// - More circuits than the deployed table has, if the build names them (circuits.ts).
import "./circuits.ts";
import { WorkerEntrypoint } from "cloudflare:workers";
import { openForTests } from "../../verifier/spartan-verify-stream/wasm/verifier.mjs";
import * as verifierModules from "#verifier-modules";
import { byBytes, bytesOfHex } from "iamreal-protocol/bytes.ts";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";
import { parseChallenge } from "iamreal-protocol/challenge.ts";
import { formatDay, parseDay, taiwanDay } from "iamreal-protocol/date.ts";
import { scopeOf } from "iamreal-protocol/scope.ts";
import type { ProofLogRecord } from "iamreal-protocol/record.ts";
import { type CardState, type RecordResult, RULES_VERSION, type SlotState, applyRecord } from "iamreal-protocol/record-rules.ts";
import { type ApiParts, api, isApiPath } from "../src/api.ts";
import { DisplayStops as DeployedDisplayStops, displayStopsOf } from "../src/display-stops.ts";
import { CardProofsSwitch as DeployedCardProofsSwitch, cardProofsSwitchOf } from "../src/card-proofs-switch.ts";
import { copyCards, dropCardsCopy, recordsOnDate, writeCard } from "../src/card-table.ts";
import { Counts as DeployedCounts, countsOf } from "../src/counts.ts";
import { FACES_KEY, type FaceFields, type Setting } from "../src/face-list.ts";
import { BucketTimeout } from "../src/append-line.ts";
import { FaceCatalog as DeployedFaces, facesOf, listFace } from "../src/faces.ts";
import type { NewestCrls } from "../src/crl-index.ts";
import { Canvas } from "../src/raster.ts";
import { ForStudio } from "../src/for-studio.ts";
import worker from "../src/index.ts";
import { ProofContainer as DeployedProofContainer } from "../src/proof-container.ts";
import type { FileBucket } from "../src/proof-log-files.ts";
import { ProofLog as DeployedProofLog, SCHEMA_VERSION, type TimedWork, proofLogOf } from "../src/proof-log.ts";
import { slotOfJson } from "../src/slot-json.ts";
import type { StudioWork } from "../src/studio-listing.ts";
import { VerifierStats as DeployedVerifierStats } from "../src/verifier-stats.ts";
import { verifierOf } from "../src/proof-verifier.ts";
import type { VerificationTiming } from "../src/submit-timing.ts";
import { KEEP_AWAKE_CRON, VerifiersBusy } from "../src/verify.ts";
import { type KeyVerifier, openVerifier } from "../src/verifier-wasm.ts";
import { WorkerVerifier as DeployedWorkerVerifier, type WorkerVerdict, loaded as loadedKeys } from "../src/worker-verifier.ts";
import { verifierMinute } from "../src/verifier-stats-data.ts";
import { VIEW_TABLE_KEYS, clearViews, viewOf, writeView } from "../src/views.ts";
import type { BucketFault, CardToWrite, KeptRecords, PagePlan, PagePlanQuestion, PagePlans, RuleEvent, RuleStateAnswer, StoredProofLog, StoredViews, TestContainerUrl, TestSettings, WorkerVerifierFault } from "./card-door.ts";
import { now, setTestAccessCerts, setTestClock, takeAccessCertsAsked } from "./target.ts";

let testSettings: TestSettings = {};

/** The environment with the settings the test replaced. */
/** What fails of the connection log's bucket, as the test chose (`PUT /__test/connection-log-fault`): nothing, every write, a screenshot's only (a type of `image/`), every listing or every get. */
let connectionLogFails: false | "all" | "images" | "list" | "get" | "feedback-list" = false;

/** A bucket with failures on all writes, just image or owner settings writes, all listings or all gets. */
const failingBucket = (real: R2Bucket, which: "all" | "images" | "list" | "get" | "feedback-list" | "owner-settings" = "all"): R2Bucket =>
  new Proxy(real, {
    get: (target, name) => {
      if (name === "get" && which === "get") return () => Promise.reject(new Error("the test makes this read fail"));
      if (name === "list" && which === "list") return () => Promise.reject(new Error("the test makes this listing fail"));
      if (name === "list" && which === "feedback-list") return (options?: R2ListOptions) => options?.prefix === "feedback/"
        ? Promise.reject(new Error("the test makes the feedback listing fail")) : target.list(options);
      if (name === "put" && which !== "list")
        return (key: string, value: Parameters<R2Bucket["put"]>[1], options?: R2PutOptions) => {
          const type = options?.httpMetadata instanceof Headers ? options.httpMetadata.get("Content-Type") : options?.httpMetadata?.contentType;
          if (which === "all" || (which === "images" && type?.startsWith("image/")) ||
              (which === "owner-settings" && key === "account-owner-settings.jsonl")) {
            return Promise.reject(new Error("the test makes this write fail"));
          }
          return target.put(key, value, options);
        };
      const value = Reflect.get(target, name) as unknown;
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });

/** Whether every call to the proof log's object is turned away as overloaded, as the test chose (`PUT /__test/proof-log-overloaded`). */
let proofLogOverloaded = false;

/**
 * The proof log's namespace with every call to an object rejected the way
 * Cloudflare rejects one to an overloaded object: an Error with
 * `overloaded` set (https://developers.cloudflare.com/durable-objects/best-practices/error-handling/).
 */
const overloadedNamespace = (real: DurableObjectNamespace): DurableObjectNamespace =>
  new Proxy(real, {
    get: (target, name) => {
      if (name === "get") {
        return () =>
          new Proxy(
            {},
            {
              get: () => () => Promise.reject(Object.assign(new Error("Durable Object is overloaded. Too many requests queued."), { overloaded: true, retryable: false })),
            },
          );
      }
      const value = Reflect.get(target, name) as unknown;
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });

/**
 * The stand-in for the `send_email` binding of the mail of new feedback
 * (src/feedback-notice.ts): it keeps every mail it is given, for the test to
 * read (`GET /__test/feedback-mail`), or, as the test chose
 * (`PUT /__test/feedback-mail`), throws as Email Service does on a mail it
 * does not send: an Error with a `code`
 * (https://developers.cloudflare.com/email-service/api/send-emails/workers-api/,
 * read 2026-12-01). The local workerd's own simulation of the binding is
 * never used: it sends nothing, but writes each mail to a file.
 */
let feedbackMailFails = false;
const feedbackMailsTaken: unknown[] = [];
const feedbackMail = {
  async send(message: unknown): Promise<{ messageId: string }> {
    if (feedbackMailFails) throw Object.assign(new Error("the test makes this mail fail"), { code: "E_DELIVERY_FAILED" });
    feedbackMailsTaken.push(message);
    return { messageId: `test-${feedbackMailsTaken.length}` };
  },
} as unknown as Env["FEEDBACK_MAIL"];

declare const __IAMREAL_TEST_PROOF_CONTAINER__: TestContainerUrl;

declare const __IAMREAL_TEST_MOICA__: string;
declare const __IAMREAL_TEST_REQUEST_TIMING__: boolean;

function requestTiming(phase: string, details: Record<string, unknown> = {}): void {
  console.log(`app-backend timing ${JSON.stringify({ phase, atMs: Date.now(), ...details })}`);
}

let containerRequest = 0;

const testProofContainer = (binding: Env["PROOF_CONTAINER"]) => ({
  getByName(name: string) {
    return {
      async fetch(request: Request): Promise<Response> {
        const path = new URL(request.url).pathname;
        const tree = path === "/crl-tree";
        const row = Object.values(CIRCUITS).find((c) => path === `/verify/${c.verificationKeySha256}` || path === `/warm/${c.verificationKeySha256}`);
        const expected = tree ? "crl-tree" : row && `proof-${row.issuer.toLowerCase()}`;
        const issuerInstance = tree ? name : name.replace(/-(primary|standby)$/, "");
        if (issuerInstance !== expected) throw new Error(`Unexpected Container ${name} for ${path}`);
        const local = __IAMREAL_TEST_PROOF_CONTAINER__;
        // A single local process can hold only one key. Warming both would evict it.
        if (typeof local === "string" && path.startsWith("/warm/")) return new Response(null, { status: 204 });
        const origin = typeof local === "string" ? local || (tree ? __IAMREAL_TEST_MOICA__ : "")
          : issuerInstance === "proof-g2" || issuerInstance === "proof-g3" ? local[issuerInstance] : __IAMREAL_TEST_MOICA__;
        if (!origin) return binding.getByName(name).fetch(request);
        const body = await request.arrayBuffer();
        let headers = request.headers;
        const id = __IAMREAL_TEST_REQUEST_TIMING__ ? String(++containerRequest) : undefined;
        if (id !== undefined) {
          headers = new Headers(headers);
          headers.set("x-iamreal-test-container-id", id);
          headers.set("x-iamreal-test-dispatched-ms", String(Date.now()));
          requestTiming("container_dispatch", { containerId: id, operation: tree ? "tree" : "proof" });
        }
        try {
          const response = await fetch(new URL(path, origin), {
            method: request.method,
            headers,
            body,
            redirect: "manual",
            signal: request.signal,
          });
          if (id !== undefined) requestTiming("container_answer", { containerId: id, status: response.status });
          return response;
        } catch (error) {
          if (id !== undefined) requestTiming("container_error", { containerId: id });
          throw error;
        }
      },
    };
  },
}) as unknown as Env["PROOF_CONTAINER"];

// Hold one CRL listing after its round has read the index.
let crlListing: "armed" | "held" | "off" = "off";
function mirrorBucket(bucket: R2Bucket): R2Bucket {
  return new Proxy(bucket, {
    get(target, property) {
      if (property === "list") return async (options: R2ListOptions) => {
        if (options.prefix === "crl/" && crlListing === "armed") {
          crlListing = "held";
          const deadline = Date.now() + 15_000;
          while (crlListing === "held") {
            if (Date.now() > deadline) throw new Error("the test kept the CRL listing held");
            await scheduler.wait(10);
          }
        }
        return target.list(options);
      };
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

const testEnv = (env: Env): Env => ({
  ...env,
  SUBMIT_TIMING: "0",
  PROOF_VERIFIER: "container",
  CRL_TREE_BUILDER: "container",
  // APP_DOMAIN is any value a test gives, a setting the Worker must turn away included (src/app-domain.ts).
  ...(testSettings as Partial<Env>),
  PROOF_CONTAINER: testProofContainer(env.PROOF_CONTAINER),
  ...(connectionLogFails !== false && { CONNECTION_LOG: failingBucket(env.CONNECTION_LOG, connectionLogFails) }),
  ...(proofLogOverloaded && { PROOF_LOG: overloadedNamespace(env.PROOF_LOG) as Env["PROOF_LOG"] }),
  FEEDBACK_MAIL: feedbackMail,
  ...(facesOverloaded && { FACE_CATALOG: overloadedNamespace(env.FACE_CATALOG) as Env["FACE_CATALOG"] }),
  ...(cardProofsSwitchOverloaded && { CARD_PROOFS_SWITCH: overloadedNamespace(env.CARD_PROOFS_SWITCH) as Env["CARD_PROOFS_SWITCH"] }),
});

/**
 * The stand-in verifier: it looks at nothing but the proof's first byte. 0
 * is accepted, 1 is rejected, and on 2 it cannot run, as the Worker's
 * verifier when its Container does not start. 3 is accepted
 * after the test clock is moved one millisecond on: a verification that
 * took time, for the challenge that expires during it. On 4 none is ready in time.
 */
const STAND_IN: ApiParts = {
  verifier: {
    async warm() {},
    async verify(_circuit, proof) {
      if (proof[0] === 2) throw new Error("the stand-in verifier does not start on this proof");
      if (proof[0] === 4) throw new VerifiersBusy();
      if (proof[0] === 3) setTestClock(now().getTime() + 1);
      return proof[0] !== 1;
    },
  },
};

let standIn = false;

/** The requests that reached the Worker's code, the doors aside (`GET /__test/seen`). */
const seen: string[] = [];

/**
 * What a test can make every write to fail on: a table the object writes,
 * or only the mark that a record was written for a challenge (the column
 * `accepted`), which leaves counting a submission as it is.
 */
const FAILING_WRITES = {
  records: "ON records",
  cards: "ON cards",
  proof_log: "ON proof_log",
  challenges: "ON challenges",
  "challenges.accepted": "OF accepted ON challenges",
  view_cards: "ON view_cards",
  view_ordinals: "ON view_ordinals",
  view_slots: "ON view_slots",
  view_history: "ON view_history",
  view_state: "ON view_state",
} as const;
type FailingWrite = keyof typeof FAILING_WRITES;

/** The site-wide limit's object: the deployed one, as it is. */
export { ForStudio };
export { Starts } from "../src/starts.ts";
export { WorkerCrlTree } from "../src/worker-crl-tree.ts";

/** Exercise the deployed forwarding logic against a local process without launching a VM. */
export class ProofContainer extends DeployedProofContainer {
  protected override get container(): DurableObjectState["container"] {
    const origin = __IAMREAL_TEST_PROOF_CONTAINER__;
    if (typeof origin !== "string" || !origin) return super.container;
    return {
      running: true,
      async setInactivityTimeout() {},
      getTcpPort: () => ({
        fetch: (url: string, init: RequestInit) => {
          const { pathname } = new URL(url);
          if (pathname === "/health") return Promise.resolve(new Response(null));
          return fetch(new URL(pathname, origin), init);
        },
      }),
    } as unknown as NonNullable<DurableObjectState["container"]>;
  }
}

/** What goes wrong next with the verifier in the Worker, one word each time (`PUT /__test/worker-verifier-fault`). */
const verifierFaults: WorkerVerifierFault[] = [];
/** Only in a build with the verifier's files (test-build/verifier-modules.ts). */
const { TEST_WASM } = { ...verifierModules } as { TEST_WASM?: WebAssembly.Module };
const takeFault = (...which: WorkerVerifierFault[]): WorkerVerifierFault | undefined =>
  verifierFaults[0] !== undefined && which.includes(verifierFaults[0]) ? verifierFaults.shift() : undefined;

export class WorkerVerifier extends DeployedWorkerVerifier {
  protected override async open(circuit: string, onPiece: () => void): Promise<KeyVerifier> {
    const fault = takeFault("key_bit", "key_short", "key_unreadable", "trap");
    if (fault === undefined) return super.open(circuit, onPiece);
    const key = new Uint8Array(await new Response(new Response(verifierModules.KEYS[circuit]).body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    if (fault === "key_bit") key[key.length >> 1]! ^= 1;
    // The last number of the key has no end now.
    if (fault === "key_unreadable") key[key.length - 1]! |= 0x80;
    const file = new Response(fault === "key_short" ? key.subarray(0, -1) : key).body!;
    if (fault === "key_bit" || fault === "key_short") return openVerifier(verifierModules.WASM!, circuit, file);
    // The tests' build of the module opens a key that is not the pinned one, and aborts when it is told to.
    return openVerifier(TEST_WASM!, circuit, file, async (module, name, pieces) => {
      const { verifier, entries } = fault === "key_unreadable"
        ? await openForTests(module, name, key, "sv_test_key_open_unpinned")
        : await openForTests(module, name, pieces);
      if (fault === "trap") (entries["sv_test_trap_on_next_verify"] as () => void)();
      return verifier;
    });
  }

  override async verify(...proof: Parameters<DeployedWorkerVerifier["verify"]>): Promise<WorkerVerdict> {
    if (takeFault("drop_keys") !== undefined) loadedKeys.clear();
    if (takeFault("object_reset") !== undefined) this.ctx.abort("Durable Object's isolate exceeded its memory limit and was reset.");
    return super.verify(...proof);
  }
}

export class VerifierStats extends DeployedVerifierStats {
  #time?: number;
  #failExport = false;

  testObserve(at: number, issuer: "G2" | "G3", expires: number, woke: boolean): Promise<void> {
    this.#time = at;
    return this.observe(issuer, verifierMinute(expires), woke ? taiwanDay(at) : undefined);
  }

  testFailExport(fail: boolean): void {
    this.#failExport = fail;
  }

  protected override clock(): number {
    return this.#time ?? super.clock();
  }

  protected override get bucket(): R2Bucket {
    return this.#failExport ? writtenThenFailingBucket(super.bucket) : super.bucket;
  }
}

/**
 * The object of the admin's switch that stops taking card proofs: the
 * deployed one, whose writes to the data bucket a test can make fail
 * (`PUT /__test/card-proofs-switch/fail-writes`). Kept in memory.
 */
export class CardProofsSwitch extends DeployedCardProofsSwitch {
  #legacyRead = false;

  testLegacyRead(): void {
    this.#legacyRead = true;
  }

  override state() {
    const state = super.state();
    if (!this.#legacyRead) return state;
    this.#legacyRead = false;
    return { ...state, reason: null };
  }

  #failWrites: false | "before" | "after" = false;

  protected override get bucket(): R2Bucket {
    const real = super.bucket;
    if (this.#failWrites === "before") return failingBucket(real);
    if (this.#failWrites === "after") return writtenThenFailingBucket(real);
    return real;
  }

  testFailWrites(fails: false | "before" | "after"): void {
    this.#failWrites = fails;
  }
}

export class DisplayStops extends DeployedDisplayStops {
  // Use the same currently selected proof log as the visitor pages.
  protected override get logEnv(): Env {
    return testEnv(this.env);
  }

  // Simulate an initial read that preceded concurrent owner changes.
  #earlierVersion: string | undefined;

  testReadVersion(): void {
    this.#earlierVersion = super.displayVersion();
  }

  override displayVersion(): string {
    const version = this.#earlierVersion ?? super.displayVersion();
    this.#earlierVersion = undefined;
    return version;
  }

  testLegacyDate() {
    const sql = this.ctx.storage.sql;
    const rows = () => sql.exec("SELECT * FROM owner_settings ORDER BY username").toArray();
    const before = rows();
    // Adding the legacy column must succeed on a newly created database.
    sql.exec("ALTER TABLE owner_settings ADD COLUMN note_date TEXT");
    sql.exec("UPDATE owner_settings SET note_date = '2026-11-20'");
    this.removeNoteDate();
    this.removeNoteDate();
    return before.length > 0 && JSON.stringify(rows()) === JSON.stringify(before);
  }

  #failWrites: false | "before" | "after" | "owner-settings" = false;

  protected override get bucket(): R2Bucket {
    if (this.#failWrites === "before") return failingBucket(super.bucket);
    if (this.#failWrites === "after") return writtenThenFailingBucket(super.bucket);
    if (this.#failWrites === "owner-settings") return failingBucket(super.bucket, "owner-settings");
    return super.bucket;
  }

  testFailWrites(failure: false | "before" | "after" | "owner-settings"): void {
    this.#failWrites = failure;
  }
}

/** A bucket whose every `put` is done, then fails: a write whose answer does not come. */
const writtenThenFailingBucket = (real: R2Bucket): R2Bucket =>
  new Proxy(real, {
    get: (target, name) => {
      if (name === "put")
        return async (key: string, value: Parameters<R2Bucket["put"]>[1], options?: R2PutOptions) => {
          await target.put(key, value, options);
          throw new Error("the test makes this write fail after it is done");
        };
      const value = Reflect.get(target, name) as unknown;
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });

/**
 * The object of the list of faces: the deployed one, whose writes to the
 * data bucket a test can make fail (`PUT /__test/faces/fail-writes`), as the
 * switch's above. Kept in memory.
 */
export class FaceCatalog extends DeployedFaces {
  #failWrites: false | "before" | "after" | "delete" | "unconfirmed" | "timeout" = false;

  #loseConfirmation = false;

  protected override get bucket(): R2Bucket {
    const real = super.bucket;
    if (this.#failWrites === "before") return failingBucket(real);
    if (this.#failWrites === "after") return writtenThenFailingBucket(real);
    if (this.#failWrites === "delete" || this.#failWrites === "unconfirmed" || this.#failWrites === "timeout") return new Proxy(real, {
      get: (target, name) => {
        if (this.#failWrites === "delete" && name === "delete") return async () => { throw new Error("the test makes this deletion fail"); };
        if ((this.#failWrites === "unconfirmed" || this.#failWrites === "timeout") && name === "put") {
          return async (key: string, value: Parameters<R2Bucket["put"]>[1], options?: R2PutOptions) => {
            if (key === FACES_KEY && this.#failWrites === "timeout") throw new BucketTimeout();
            const result = await target.put(key, value, options);
            if (key !== FACES_KEY) return result;
            this.#loseConfirmation = true;
            throw new Error("the public snapshot was written but the reply was lost");
          };
        }
        if (name === "get" && this.#loseConfirmation) {
          this.#loseConfirmation = false;
          return async () => { throw new Error("the confirming read also failed"); };
        }
        const value = Reflect.get(target, name) as unknown;
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    return real;
  }

  testFailWrites(fails: false | "before" | "after" | "delete" | "unconfirmed" | "timeout"): void {
    this.#failWrites = fails;
  }

  /** Lets new codes take a picture another face has, as codes listed before #1688 could, until `false`. Kept in storage, as the object may start again in between. */
  testSharePictures(share: boolean): void {
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS test_share_pictures (id INTEGER PRIMARY KEY CHECK (id = 1))");
    this.ctx.storage.sql.exec(share ? "INSERT OR IGNORE INTO test_share_pictures VALUES (1)" : "DELETE FROM test_share_pictures");
  }

  protected override pictureTaken(...args: Parameters<DeployedFaces["pictureTaken"]>): boolean {
    const shared = this.ctx.storage.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'test_share_pictures'").toArray().length !== 0 &&
      this.ctx.storage.sql.exec("SELECT 1 FROM test_share_pictures").toArray().length !== 0;
    return !shared && super.pictureTaken(...args);
  }

  /** Makes the table of categories what an object made before topic descriptions (#1696) has, then does what the object does to it when it starts. */
  testBeforeTopicDescriptions(): void {
    this.ctx.storage.sql.exec("ALTER TABLE categories DROP COLUMN description");
    this.addColumns();
  }

  testForgetPublication(code: string): void {
    this.ctx.storage.sql.exec("DELETE FROM face_publications WHERE code = ?", code);
  }

  testTopicReceipt(code: string): string | null {
    return this.ctx.storage.sql.exec<{ operation: string | null }>(
      "SELECT operation FROM topic_versions WHERE code = ?", code).toArray()[0]?.operation ?? null;
  }

  /**
   * Makes a ban of `code` what a maintainer's takedown before bans left: the
   * same line and row, a private record of `reason` by a maintainer instead
   * of the ban's.
   */
  testAsTakedown(code: string, reason: string): void {
    const ban = this.ctx.storage.sql.exec<{ id: number; time: string }>("SELECT id, time FROM face_bans WHERE code = ? ORDER BY id DESC LIMIT 1", code).toArray()[0]!;
    this.ctx.storage.sql.exec("DELETE FROM face_bans WHERE id = ?", ban.id);
    this.ctx.storage.sql.exec("INSERT INTO face_unlistings (code, time, reason, actor) VALUES (?, ?, ?, 'maintainer')", code, ban.time, reason);
  }

  /** Seed legacy records without exposing a studio mutation. */
  testBeforeReasons(code: string, actor: string | null): void {
    if (actor === "unknown") {
      this.ctx.storage.sql.exec("UPDATE face_unlistings SET actor = NULL WHERE code = ?", code);
      return;
    }
    this.ctx.storage.sql.exec("DELETE FROM face_unlistings WHERE code = ?", code);
  }

  /** Makes or changes a category, its place and its faces at once; the admin does it a step at a time. */
  testSetCategory(code: string, name: string, position: number, faces: readonly string[]): Promise<Setting> {
    return this.set(() => {
      this.checkFaces(faces, code);
      this.ctx.storage.sql.exec("INSERT INTO categories (code, name, position) VALUES (?, ?, ?) ON CONFLICT (code) DO UPDATE SET name = excluded.name, position = excluded.position", code, name, position);
      this.put(code, faces);
    });
  }

  /** Makes the row under "你的島民證明" these faces. */
  testSetRow(faces: readonly string[]): Promise<Setting> {
    return this.set(() => {
      this.checkFaces(faces, null);
      this.put(null, faces);
    });
  }
}

/** The object's methods that change a setting a step at a time, by the test build's door (`POST /__test/faces/setting`). */
const FACE_STEPS = ["makeCategory", "nameCategory", "moveCategory", "removeCategory", "addFaces", "moveFace", "dropFace"] as const;
type FaceStep = (typeof FACE_STEPS)[number];

/** Whether every call to the object of the list of faces is turned away as overloaded, as the test chose (`PUT /__test/faces-overloaded`). */
let facesOverloaded = false;

/** Whether every call to the admin switch's object is turned away as overloaded, as the test chose (`PUT /__test/card-proofs-switch-overloaded`). */
let cardProofsSwitchOverloaded = false;

/**
 * The counts' object of the test build: the deployed one, whose alarm a
 * test rings when it has moved the clock (`POST /__test/counts/alarm`). The
 * alarm it sets for itself goes by the real clock, and is the same handler.
 */
export class Counts extends DeployedCounts {
  constructor(ctx: DurableObjectState, env: Env) {
    // The bucket is looked up each time it is used: the object lives on while a test turns the bucket's fault on and off.
    super(ctx, {
      ...env,
      get CONNECTION_LOG() {
        return connectionLogFails !== false ? failingBucket(env.CONNECTION_LOG, connectionLogFails) : env.CONNECTION_LOG;
      },
    });
  }

  testRunAlarm(): Promise<void> {
    return this.alarm();
  }
}

export class ProofLog extends DeployedProofLog {
  /** The second piece of timed work: when it is next due, how long after each run it is due again, and when it ran. */
  #extraDue: number | null = null;
  #extraEvery = 0;
  readonly #extraRuns: number[] = [];
  /** The random bytes of the next challenge, if the test chose them. */
  #nextRandom: Uint8Array | null = null;
  /** How long the object waits before it hashes a record, in milliseconds, and how many records it has hashed. */
  #hashDelayMs = 0;
  #hashes = 0;
  /** How many log files a rollover may read to fix the redaction prefix, or null for as many as the deployed object. */
  #shardReads: number | null = null;
  /** How the object's writes or reads of one object of the data bucket go wrong, if the test chose so. */
  #bucketFault: BucketFault = null;
  #writeWaits = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, testEnv(env));
  }

  #cardPageReads = 0;

  override pageCards(shortId: string): ReturnType<DeployedProofLog["pageCards"]> {
    this.#cardPageReads++;
    return super.pageCards(shortId);
  }

  testTakeCardPageReads(): number {
    const reads = this.#cardPageReads;
    this.#cardPageReads = 0;
    return reads;
  }

  protected override timedWork(): readonly TimedWork[] {
    const extra: TimedWork = {
      due: () => this.#extraDue,
      run: (time) => {
        this.#extraRuns.push(time);
        this.#extraDue = this.#extraDue! + this.#extraEvery;
      },
    };
    return [...super.timedWork(), extra];
  }

  protected override challengeRandom(): Uint8Array {
    const chosen = this.#nextRandom;
    this.#nextRandom = null;
    return chosen ?? super.challengeRandom();
  }

  protected override async hashOf(record: ProofLogRecord): Promise<string> {
    this.#hashes++;
    // A timer, unlike the hash, lets the requests that are waiting run.
    if (this.#hashDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.#hashDelayMs));
    return super.hashOf(record);
  }

  /** The data bucket, with the fault the test chose (BucketFault) on the one object it chose it for. */
  protected override bucket(): FileBucket {
    const real = super.bucket();
    const fault = this.#bucketFault;
    if (fault === null) return real;
    const faulty = {
      put: async (key: string, sent: Uint8Array | ReadableStream<Uint8Array>, options: R2PutOptions): Promise<R2Object | null> => {
        if (key !== fault.key) return real.put(key, sent, options);
        if (fault.how === "put fails") throw new Error("the test makes this write fail");
        if (fault.how === "put breaks off") {
          if (sent instanceof ReadableStream) {
            const reader = sent.getReader();
            await reader.read();
            await reader.cancel();
          }
          throw new Error("the test makes this write break off");
        }
        if (fault.how === "put takes a while") {
          await new Promise((resolve) => setTimeout(resolve, 600));
          return real.put(key, sent, options);
        }
        if (fault.how === "put waits") {
          this.#writeWaits = true;
          for (const until = Date.now() + 30_000; this.#bucketFault === fault; await new Promise((resolve) => setTimeout(resolve, 20))) if (Date.now() > until) throw new Error("the test did not let this write go on");
          return real.put(key, sent, options);
        }
        // The faults below change the bytes or the headers: a stream is read whole first (a test's files are small).
        const value = sent instanceof ReadableStream ? new Uint8Array(await new Response(sent).arrayBuffer()) : sent;
        if (fault.how === "put sends other bytes") return real.put(key, value.subarray(0, -1), options);
        // A bucket that stores other bytes than it was sent: the checksum the object gave is not passed on, or the simulated bucket would refuse them.
        if (fault.how === "put writes other bytes") return real.put(key, value.subarray(0, -1), { ...options, sha256: undefined } as R2PutOptions);
        const headers = options.httpMetadata as R2HTTPMetadata;
        const otherHeaders = fault.how === "put writes another Cache-Control" ? { cacheControl: "public, max-age=60" } : fault.how === "put writes another Content-Type" ? { contentType: "application/octet-stream" } : {};
        const written = await real.put(key, value, { ...options, httpMetadata: { ...headers, ...otherHeaders } });
        if (fault.how === "put loses its answer") throw new Error("the test loses the answer of this write");
        return written;
      },
      get: async (key: string): Promise<R2ObjectBody | null> => {
        if (key === fault.key && fault.how === "get fails") throw new Error("the test makes this read fail");
        return real.get(key);
      },
      list: (options?: R2ListOptions) => real.list(options),
      delete: (keys: string | string[]) => real.delete(keys),
    };
    return faulty as unknown as FileBucket;
  }

  /** From now on the card of `scopedId`, in the scope the pages show, chose the face `face`, or with null none: the row `chooseFace` writes, without a permit. */
  testChooseFace(scopedId: string, face: string | null): void {
    const scope = scopeOf(this.settings.kind);
    if (face === null) this.ctx.storage.sql.exec("DELETE FROM card_faces WHERE scope_string = ? AND scoped_id = ?", scope, scopedId);
    else this.ctx.storage.sql.exec("INSERT OR REPLACE INTO card_faces (scope_string, scoped_id, face) VALUES (?, ?, ?)", scope, scopedId, face);
  }

  /** Every row of `face_permits`, every column, as stored. */
  testFacePermits(): Record<string, SqlStorageValue>[] {
    return this.ctx.storage.sql.exec("SELECT * FROM face_permits ORDER BY scope_string, scoped_id").toArray();
  }

  /** The names of the tables of the object's SQLite, in byte order. */
  testTables(): string[] {
    return this.ctx.storage.sql
      .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .toArray()
      .map((row) => row.name)
      .sort(byBytes);
  }

  /** From now on the object's use of the data bucket goes wrong as `fault` says, or, with null, not at all. Kept in memory. */
  testSetBucketFault(fault: BucketFault): void {
    this.#bucketFault = fault;
    this.#writeWaits = false;
  }

  /** Whether a write has come to the fault "put waits" and is waiting there. */
  testWriteWaits(): boolean {
    return this.#writeWaits;
  }

  /** From now on the object waits this long before it hashes a record. */
  testSetHashDelay(ms: number): void {
    this.#hashDelayMs = ms;
  }

  /** From now on a rollover reads at most this many log files to fix the redaction prefix, or, with null, as many as the deployed object. Kept in memory. */
  testSetShardReads(reads: number | null): void {
    this.#shardReads = reads;
  }

  protected override shardReadsPerRollover(): number {
    return this.#shardReads ?? super.shardReadsPerRollover();
  }

  /** How many times the object has hashed a record since it started. */
  testHashes(): number {
    return this.#hashes;
  }

  /** The next challenge has these 16 bytes in place of random ones. */
  testSetNextRandom(random: Uint8Array): void {
    this.#nextRandom = random;
  }

  /** Gives the object a second piece of timed work, due at `due` and then every `every` milliseconds. */
  async testSetExtraWork(due: number, every: number): Promise<void> {
    this.#extraDue = due;
    this.#extraEvery = every;
    await this.setAlarmForTimedWork();
  }

  /** The times, on the object's clock, at which the second piece of timed work ran. */
  testExtraWorkRuns(): number[] {
    return [...this.#extraRuns];
  }

  /** The handler of the alarm that is running or was last to run, however it was started. */
  #alarms: Promise<void> = Promise.resolve();

  /**
   * The alarm's handler, one run at a time. The deployed object's handler
   * never runs twice at once, and its timed work counts on that
   * (src/proof-log.ts, `#dailyPublication`); only this build has a second way
   * to start it (`testRunAlarm`), which could run it while the alarm
   * itself rings. So here every run, the alarm's own too, waits for the
   * one before it.
   */
  override alarm(): Promise<void> {
    // While a test holds the alarm (`testHoldAlarm`), one that rings by itself does nothing: only the test runs the handler.
    if (this.#alarmHeld()) return Promise.resolve();
    return this.#runAlarm();
  }

  /** Runs the handler once the runs before it have ended, and `first` right before it. */
  #runAlarm(first?: () => Promise<void>): Promise<void> {
    const run = this.#alarms.then(first).then(() => super.alarm());
    this.#alarms = run.catch(() => undefined);
    return run;
  }

  #alarmHeld(): boolean {
    const sql = this.ctx.storage.sql;
    return sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'test_alarm_held'").toArray().length > 0;
  }

  /**
   * From now on the alarm's handler runs only when a test runs it
   * (`testRunAlarm`), or, with false, also when the alarm rings. For a test
   * that looks at what the object keeps between two runs of work that is due
   * at once: the object sets its alarm a second ahead for such work, and
   * that alarm would do the next run before the test looked. Kept in the
   * object's storage, so that it holds when the object starts again.
   */
  testHoldAlarm(hold: boolean): void {
    this.ctx.storage.sql.exec(hold ? "CREATE TABLE IF NOT EXISTS test_alarm_held (id INTEGER PRIMARY KEY)" : "DROP TABLE IF EXISTS test_alarm_held");
  }

  /**
   * Runs the alarm now, whatever time it is set for. As when it rings by
   * itself, the alarm that was set is spent first: the handler then finds
   * none set, and sets the next one. It is spent only once a run under way
   * has ended: that run sets an alarm as it ends, a second ahead if the test
   * has moved the clock to where work is due, and the handler would leave
   * that one as it is (src/proof-log.ts, `setAlarmForTimedWork`).
   */
  testRunAlarm(): Promise<void> {
    return this.#runAlarm(() => this.ctx.storage.deleteAlarm());
  }

  /** The time the alarm is set for, in milliseconds since the epoch on the runtime's clock, or null. */
  testAlarmTime(): Promise<number | null> {
    return this.ctx.storage.getAlarm();
  }

  /** Writes a row of the card state table as it is given (src/card-table.ts): how a test stores a state the rules cannot have left. */
  testWriteCard(scopeString: string, scopedId: string, card: CardState, proofsOnLastDate: number, seq: number): void {
    writeCard(this.ctx.storage.sql, scopeString, scopedId, card, proofsOnLastDate, seq);
  }

  /** Writes rows of the card state table as they are given, in one transaction: how a measurement fills the table with many cards. */
  testWriteCards(cards: readonly { scopeString: string; scopedId: string; card: CardState; proofsOnLastDate: number; seq: number }[]): void {
    this.ctx.storage.transactionSync(() => {
      for (const c of cards) writeCard(this.ctx.storage.sql, c.scopeString, c.scopedId, c.card, c.proofsOnLastDate, c.seq);
    });
  }

  /** Copies the card state table, as a publication does (src/card-table.ts, `copyCards`), or drops the copy: how a measurement times either alone. */
  testCardsCopy(what: "copy" | "drop"): void {
    if (what === "drop") dropCardsCopy(this.ctx.storage.sql);
    else copyCards(this.ctx.storage.sql);
  }

  /** Makes the stored version of the tables another one than the build's, or the build's. Takes effect when the object starts again. */
  testSetStoredSchemaVersion(to: "another" | "the build's"): void {
    this.ctx.storage.sql.exec("UPDATE proof_log SET schema_version = ? WHERE id = 1", to === "another" ? SCHEMA_VERSION + 1 : SCHEMA_VERSION);
  }

  /** Makes the version of the record rules the stored state says it was computed by another one than the build's, or the build's. Takes effect when the object starts again. */
  testSetStoredRulesVersion(to: "another" | "the build's"): void {
    this.ctx.storage.sql.exec("UPDATE proof_log SET rules_version = ? WHERE id = 1", to === "another" ? RULES_VERSION + 1 : RULES_VERSION);
  }

  /** Drops the table of the newest CRLs: the object is then as one made by a build that did not have it yet. */
  testDropNewestCrls(): void {
    this.ctx.storage.sql.exec("DROP TABLE newest_crls");
  }

  /**
   * Makes the tables this build no longer has (src/retired-tables.ts), as
   * the builds that had them made them, with a row in each, and a failure
   * of the timed work that published from them: the object is then as one
   * a test site ran before. `challenge_uses` says `first` was first
   * submitted as something else than a record, and `record` as a record.
   */
  testMakeRetiredTables(first: string, record: string): void {
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE likes (scope_string TEXT NOT NULL, scoped_id TEXT NOT NULL, n INTEGER NOT NULL, date TEXT NOT NULL, line TEXT NOT NULL, PRIMARY KEY (scope_string, scoped_id, n)) WITHOUT ROWID");
    sql.exec("CREATE TABLE like_counts (scope_string TEXT PRIMARY KEY, likes INTEGER NOT NULL, cards INTEGER NOT NULL, recent INTEGER NOT NULL, files TEXT NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE TABLE like_publication (id INTEGER PRIMARY KEY CHECK (id = 1), published TEXT, moment TEXT, in_bucket TEXT, writing TEXT)");
    sql.exec("CREATE TABLE likes_waiting (scope_string TEXT NOT NULL, scoped_id TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (scope_string, scoped_id, n)) WITHOUT ROWID");
    sql.exec("CREATE TABLE challenge_uses (challenge TEXT PRIMARY KEY, use TEXT NOT NULL) WITHOUT ROWID");
    sql.exec("INSERT INTO likes VALUES ('iamreal-test:like-blue-magpie:0', 'x', 1, '2026-12-01', 'a line')");
    sql.exec("INSERT INTO like_counts VALUES ('iamreal-test:like-blue-magpie:0', 1, 1, 1, '[]')");
    sql.exec("INSERT INTO like_publication VALUES (1, '2026-12-02', '2026-12-03', NULL, NULL)");
    sql.exec("INSERT INTO likes_waiting VALUES ('iamreal-test:like-blue-magpie:0', 'x', 1)");
    sql.exec("INSERT INTO challenge_uses VALUES (?, 'like'), (?, 'record')", first, record);
    sql.exec("INSERT OR REPLACE INTO retries (work, failures, again_ms) VALUES ('likes', 3, 0)");
    sql.exec("CREATE TABLE ballots (scope_string TEXT NOT NULL, scoped_id TEXT NOT NULL, n INTEGER NOT NULL, face TEXT NOT NULL, date TEXT NOT NULL, line TEXT NOT NULL, PRIMARY KEY (scope_string, scoped_id, n)) WITHOUT ROWID");
    sql.exec("CREATE TABLE ballot_counts (month TEXT NOT NULL, face TEXT NOT NULL, votes INTEGER NOT NULL, PRIMARY KEY (month, face)) WITHOUT ROWID");
    sql.exec("CREATE TABLE ballots_counted (id INTEGER PRIMARY KEY CHECK (id = 1), date TEXT NOT NULL)");
    sql.exec("INSERT INTO ballots VALUES ('iamreal-test:faces-2026-12:0___', 'x', 1, 'blue-magpie', '2026-12-01', 'a ballot')");
    sql.exec("INSERT INTO ballot_counts VALUES ('2026-12', 'blue-magpie', 1)");
    sql.exec("INSERT INTO ballots_counted VALUES (1, '2026-12-02')");
    sql.exec("CREATE TABLE crl_tree_pending (sha256 TEXT PRIMARY KEY, issuer TEXT NOT NULL, crl_number TEXT NOT NULL) WITHOUT ROWID");
    sql.exec("INSERT INTO crl_tree_pending VALUES (?, 'G3', '9')", "f".repeat(64));
  }

  /** Restores the layout of a build that did not keep CRL arrivals or file digests. */
  testDropCrlArrivals(): void {
    this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      sql.exec("DROP TABLE crl_file_arrivals");
      sql.exec("ALTER TABLE newest_crls DROP COLUMN sha256");
    });
  }

  /**
   * Makes the stored slots of one card text that is not JSON, by putting
   * `not JSON` in front of them, so that reading the row fails; or, with
   * `mend`, takes that away again, which leaves the row as it was. Throws
   * if there is no such row.
   */
  testBreakCard(scopeString: string, scopedId: string, mend: boolean): void {
    const sql = this.ctx.storage.sql;
    const { rowsWritten } = mend
      ? sql.exec("UPDATE cards SET slots = substr(slots, 9) WHERE scope_string = ? AND scoped_id = ? AND slots LIKE 'not JSON%'", scopeString, scopedId)
      : sql.exec("UPDATE cards SET slots = 'not JSON' || slots WHERE scope_string = ? AND scoped_id = ? AND slots NOT LIKE 'not JSON%'", scopeString, scopedId);
    if (rowsWritten !== 1) throw new Error("no such row");
  }

  /** Begins the rebuild from the proof log named `token`, as the object does for a maintainer's (src/proof-log.ts, `beginRebuild`); whether one was begun. */
  testBeginRebuild(token: string): Promise<boolean> {
    return this.beginRebuild(token);
  }

  /** Drops the tables the API reads, so that the object's methods throw until it starts again. */
  testBreak(): void {
    this.ctx.storage.sql.exec("DROP TABLE challenges");
    this.ctx.storage.sql.exec("DROP TABLE cards");
  }

  /**
   * From now on every write to `what` fails, or, with null, none does: a
   * trigger in the object's own SQLite, so that the write fails where the
   * storage would fail it, in the middle of whatever was being written.
   */
  testFailWritesTo(what: FailingWrite | null): void {
    const sql = this.ctx.storage.sql;
    sql.exec("DROP TRIGGER IF EXISTS test_fail_insert");
    sql.exec("DROP TRIGGER IF EXISTS test_fail_update");
    if (what === null) return;
    if (!Object.hasOwn(FAILING_WRITES, what)) throw new Error("not something the object writes");
    const fail = "BEGIN SELECT RAISE(ABORT, 'the test makes this write fail'); END";
    sql.exec(`CREATE TRIGGER test_fail_update BEFORE UPDATE ${FAILING_WRITES[what]} ${fail}`);
    if (what !== "challenges.accepted") sql.exec(`CREATE TRIGGER test_fail_insert BEFORE INSERT ${FAILING_WRITES[what]} ${fail}`);
  }

  /** Every row of the views (src/views.ts), table by table, each in the order of its primary key. */
  testViews(): StoredViews {
    const out: Record<string, Record<string, string | number | null>[]> = {};
    for (const [table, key] of Object.entries(VIEW_TABLE_KEYS)) out[table] = this.ctx.storage.sql.exec<Record<string, string | number | null>>(`SELECT * FROM ${table} ORDER BY ${key}`).toArray();
    return out;
  }

  /**
   * Clears the views, as on an object that has records from before it had
   * them. The object fills them from its records when it starts again.
   */
  testClearViews(): void {
    this.ctx.storage.transactionSync(() => clearViews(this.ctx.storage.sql));
  }

  /**
   * Empties `view_ordinals` and leaves the other views as they are: an
   * object whose views were filled before that table was one. It fills its
   * views again when it starts.
   */
  testForgetOrdinals(): void {
    this.ctx.storage.sql.exec("DELETE FROM view_ordinals");
  }

  /** How many records the object keeps, and the first and the last `seq` among them. */
  testKept(): KeptRecords {
    return this.ctx.storage.sql.exec<{ count: number; first: number | null; last: number | null }>("SELECT COUNT(*) AS count, MIN(seq) AS first, MAX(seq) AS last FROM records").one();
  }

  /** Waits until the object has filled its views, or has given up (src/proof-log.ts, `viewsFilling`). */
  async testViewsFilled(): Promise<void> {
    await this.viewsFilling;
  }

  /** The rows of `records`, in the order of `seq`, and the count and the proof log fingerprint of the row of `proof_log`, as they are stored. */
  testStored(): Response {
    const sql = this.ctx.storage.sql;
    const proofLog = sql.exec<{ count: number; fingerprint: string }>("SELECT count, fingerprint FROM proof_log WHERE id = 1").one();
    const rows = sql.exec<StoredProofLog["records"][number]>("SELECT seq, line, record_hash, fingerprint FROM records ORDER BY seq");
    const encoder = new TextEncoder();
    let separator = "";
    // A full shard exceeds the size of a serialized RPC value. Send the rows as a response body.
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(`{"proofLog":${JSON.stringify(proofLog)},"records":[`));
      },
      pull(controller) {
        const row = rows.next();
        if (row.done) {
          controller.enqueue(encoder.encode("]}"));
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(separator + JSON.stringify(row.value)));
        separator = ",";
      },
    }), { headers: { "Content-Type": "application/json" } });
  }

  /**
   * What the stored state says besides the cards' rows (RuleStateAnswer):
   * the latest valid date as `ruleState` reads it, and the cards of each
   * account as `accountCards` counts them. Which accounts there are is read
   * here from the rows of the card states; the count is the deployed
   * query's, which asks the views.
   */
  testRuleState(scopeString: string, scopedId: string): RuleStateAnswer {
    const { latestValidDate } = this.ruleState(scopeString, scopedId);
    const accounts: { platform: string; username: string; account_cards: number }[] = [];
    for (const platform of this.settings.platforms.map((p) => p.platform).sort(byBytes)) {
      const declared = this.ctx.storage.sql
        .exec<{ username: string }>("SELECT DISTINCT json_extract(slots, ?) AS username FROM cards WHERE scope_string = ? AND json_extract(slots, ?) IS NOT NULL", `$."${platform}".current`, scopeString, `$."${platform}".current`)
        .toArray()
        .map((r) => r.username)
        .sort(byBytes);
      for (const username of declared) accounts.push({ platform, username, account_cards: this.accountCards(scopeString, platform, username) });
    }
    return { latest_valid_date: latestValidDate === null ? null : formatDay(latestValidDate), accounts };
  }

  /**
   * Runs the record rules for one event of spec/vectors/record-rules.json on
   * the state the object stores, and keeps what a valid one leaves: the
   * same reading and the same writing of the state as for a submitted
   * record (src/proof-log.ts, `ruleState`, `keepRuleState`), and the same
   * change to the views (src/views.ts, `viewOf`, `writeView`), which is
   * where the deployed object counts the cards of an account. No record is
   * stored for an event, so the views' own count of records is put back to
   * the proof log's afterwards: the object would otherwise take the views for
   * stale when it next starts, and fill them from records that are not
   * there. The answers the
   * rules take from outside the proof log come with the event. Which
   * challenges were used is kept in a table of the test's own, since the
   * back end never writes an invalid record and so keeps no challenge of
   * one.
   */
  testApplyRuleEvent(e: RuleEvent): RecordResult {
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS test_used_challenges (challenge TEXT PRIMARY KEY) WITHOUT ROWID");
    const date = parseChallenge(e.challenge);
    if (date === null) throw new Error("the event's challenge is not a challenge");
    const challengeUsed = sql.exec("SELECT 1 FROM test_used_challenges WHERE challenge = ?", e.challenge).toArray().length > 0;
    const { card, proofsOnLastDate, latestValidDate } = this.ruleState(e.scope_string, e.scoped_id);
    const outcome = applyRecord({
      platforms: this.settings.platforms,
      record: { accounts: e.accounts, date, verifies: e.verifies },
      card,
      latestValidDate,
      challengeUsed,
      crlDates: e.crl_dates.map((d) => parseDay(d)!),
    });
    this.ctx.storage.transactionSync(() => {
      if (outcome.result.valid) {
        // The back end's count of the card's records of the date, as `accept` keeps it; the rules do not limit it.
        const onDate = recordsOnDate(card.lastCardProof, proofsOnLastDate, date);
        this.keepRuleState(e.scope_string, e.scoped_id, outcome.card, onDate + 1, e.seq, outcome.latestValidDate);
        const { count } = sql.exec<{ count: number }>("SELECT count FROM proof_log WHERE id = 1").one();
        sql.exec("UPDATE view_state SET seq = ? WHERE id = 1", e.seq - 1);
        writeView(sql, viewOf({ seq: e.seq, scopeString: e.scope_string, scopedId: e.scoped_id }, date, outcome.result.kinds, card, outcome.card));
        sql.exec("UPDATE view_state SET seq = ? WHERE id = 1", count);
      }
      sql.exec("INSERT OR IGNORE INTO test_used_challenges (challenge) VALUES (?)", e.challenge);
    });
    return outcome.result;
  }

  /**
   * The plan SQLite makes for every statement the pages' reads run
   * (src/proof-log.ts, `pageCounts`, `pageCards`, `pageAccount`, and
   * `pageLogPart` from the latest record and before a `seq`), and the count of
   * the cards of an account that a submission's answer reads
   * (`accountCards`). The reads are the deployed object's, called as the
   * pages and a submission call them; only the object's SQLite is put
   * behind one that asks `EXPLAIN QUERY PLAN` of each statement, with the
   * same values, before it runs it. The object's own SQLite is back in
   * place when this returns.
   */
  testPagePlans(q: PagePlanQuestion): PagePlans {
    const storage = this.ctx.storage;
    const sql = storage.sql;
    const plans: PagePlan[] = [];
    let read = "";
    const explaining = {
      exec: (statement: string, ...values: SqlStorageValue[]) => {
        plans.push({ read, statement, plan: sql.exec<{ detail: string }>(`EXPLAIN QUERY PLAN ${statement}`, ...values).toArray().map((row) => row.detail) });
        return sql.exec(statement, ...values);
      },
    };
    const reads: [string, () => unknown][] = [
      ["counts", () => this.pageCounts(q.platform)],
      ["cards", () => this.pageCards(q.short_id)],
      ["account", () => this.pageAccount(q.platform, q.username)],
      ["log", () => this.pageLogPart(q.platform, null, 50)],
      ["log before", () => this.pageLogPart(q.platform, q.before, 50)],
      ["account cards", () => this.accountCards(scopeOf(this.settings.kind), q.platform, q.username)],
    ];
    Object.defineProperty(storage, "sql", { value: explaining, configurable: true });
    try {
      for (const [name, run] of reads) {
        read = name;
        run();
      }
    } finally {
      delete (storage as { sql?: unknown }).sql;
    }
    if ((storage.sql as unknown) === explaining) throw new Error("the object's own SQLite is not back in place");
    return plans;
  }
}

/** The proof log's object (src/proof-log.ts, proofLogOf), as the class of the test build. */
const testProofLogOf = (env: Env): DurableObjectStub<ProofLog> => proofLogOf(env) as unknown as DurableObjectStub<ProofLog>;

const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const done = (): Response => new Response(null, { status: 204 });

/**
 * The request with its body already read to the end. Wrangler's test harness
 * has a proxy in front of the local workerd, and the two speak HTTP on
 * connections that are used again. When the Worker answers without having
 * read a body, workerd may close that connection: the answer is then cut
 * short, or the next request on the connection fails, "Network connection
 * lost", a 500 that is not the Worker's (issue #841). The Worker itself still
 * reads as much of the body as it does when deployed.
 */
async function withWholeBody<R extends Request>(request: R): Promise<R> {
  return request.body === null ? request : (new Request(request, { body: await request.arrayBuffer() }) as R);
}

export default {
  ...worker,
  /**
   * - `PUT /__test/clock` with milliseconds since the epoch sets the clock.
   * - `PUT /__test/settings` with a TestSettings replaces settings of the
   *   environment from now on. An object that is running keeps the ones it
   *   started with until it starts again.
   * - `PUT /__test/verifier` with `real` or `stand-in` chooses the proof
   *   verifier `records` asks from now on.
   * - `POST /__test/proof-log/alarm` runs the alarm of the proof log's object,
   *   or with `?object=<name>` of the object of that name;
   *   `GET` answers `{alarm}`, the time it is set for or null, with
   *   `?object=<name>` of the object of that name.
   * - `PUT /__test/proof-log/extra-work` with `{due, every}` gives the object a
   *   second piece of timed work; `GET` answers `{runs}`, when it ran.
   * - `PUT /__test/proof-log/next-random` with 16 bytes in hex: the next
   *   challenge the object issues has them in place of random bytes.
   * - `PUT /__test/proof-log/card` writes a row of the card state table
   *   (CardToWrite); `PUT /__test/proof-log/cards`, a list of them, in one
   *   transaction.
   * - `POST /__test/proof-log/cards-copy` with `{what}`: "copy" copies the
   *   card state table as a publication does, "drop" drops the copy.
   * - `PUT /__test/proof-log/schema-version` and
   *   `PUT /__test/proof-log/rules-version` with `{to}`, "another" or "the
   *   build's", change the version the object's tables say they were made
   *   by, and the version of the rules its state says it was computed by.
   * - `POST /__test/proof-log/break` drops the tables the API reads.
   * - `POST /__test/proof-log/break-card` with `{scope_string, scoped_id,
   *   mend}` makes the stored slots of that card text that is not JSON, or,
   *   with `mend` true, what they were before that.
   * - `PUT /__test/proof-log/fail-writes` with `{what}`, a table, or
   *   `challenges.accepted`, or null: every write to it fails from now on,
   *   or none does.
   * - `POST /__test/proof-log/make-retired-tables` with `{first, record}`,
   *   two challenges, makes the tables this build no longer has, with a row
   *   in each, as an object of a build that had them has them.
   * - `POST /__test/proof-log/drop-newest-crls` drops the table of the newest
   *   CRLs, and `POST /__test/proof-log/drop-crl-arrivals` the table of when
   *   each was first told, as on an object made before the build had it.
   * - `PUT /__test/proof-log/newest-crls` with a NewestCrls tells the object
   *   those, as the CRL mirror does (src/proof-log.ts, `setNewestCrls`).
   * - `POST /__test/proof-log/rule-event` with a RuleEvent runs the record
   *   rules for it on the object's stored state and answers the result.
   * - `POST /__test/proof-log/rule-state` with `{scope_string, scoped_id}`
   *   answers a RuleStateAnswer: the latest valid date the rules read for
   *   that card, and the cards of every declared account of the scope.
   * - `GET /__test/proof-log/views` answers a StoredViews: every row of the
   *   views; `DELETE` clears them, and the object fills them from its
   *   records when it starts again; `DELETE /__test/proof-log/view-ordinals`
   *   empties `view_ordinals` alone. `POST /__test/proof-log/views-filled`
   *   answers once the running object has filled them or given up.
   * - `POST /__test/proof-log/page-plans` with a PagePlanQuestion answers
   *   PagePlans: the plan SQLite makes for each statement the pages' reads
   *   run.
   * - `GET /__test/proof-log/stored` answers a StoredProofLog: the rows the
   *   object keeps of its records, and the count and the proof log
   *   fingerprint of its row of the proof log. `GET /__test/proof-log/kept`
   *   answers a KeptRecords: only how many it keeps, and from which `seq`
   *   to which. `GET /__test/proof-log/tables` answers the names of the
   *   tables of its SQLite.
   * - `PUT /__test/proof-log/hash-delay` with milliseconds: from now on the
   *   object waits that long before it hashes a record it is asked to
   *   write, and other requests run meanwhile; `GET` answers `{hashes}`,
   *   how many times it has hashed one.
   * - `PUT /__test/proof-log/shard-reads` with a number, or `null`: from now
   *   on a rollover reads at most that many log files to fix the redaction
   *   prefix, or as many as the deployed object.
   * - `PUT /__test/proof-log/bucket-fault` with a BucketFault: from now on the
   *   object's writes or reads of one object of the data bucket go wrong
   *   in one way, or, with null, none does. `GET` answers `{waits}`: whether
   *   a write is waiting in the fault "put waits".
   * - `POST /__test/verify` with `{circuit, proof, publicInputs}` (hex, the
   *   inputs as a list) answers `{verified}`: the proof verifier's verdict.
   * - `GET /__test/newest-crls` answers what the proof log's object knows of
   *   the CRL archive (src/proof-log.ts, `newestCrls`).
   *
   * - `PUT /__test/connection-log-fault` with `true`, `images`, `list`, `get` or `false`:
   *   from now on every write to the connection log's bucket fails, every
   *   write of a screenshot (a type of `image/`) does, every listing of it
   *   does, every get does, or nothing does.
   * - `PUT /__test/card-proofs-switch-overloaded` with `true` or `false`:
   *   from now on every call to the admin switch's object is turned away as
   *   overloaded, or none is. `PUT /__test/card-proofs-switch/fail-writes`
   *   with `before`, `after` or `false`: from now on its writes to the data
   *   bucket fail without being done, fail after they are done, or none does.
   * - `PUT /__test/feedback-mail` with `true` or `false`: from now on the
   *   stand-in for the binding of the mail of new feedback throws on every
   *   mail, or takes each. `GET` answers the mails it took since it was
   *   last asked.
   * - `POST /__test/counts/alarm` rings the alarm of the counts' object: a
   *   minute that is over by the test's clock is written.
   * - `POST /__test/faces/list` with a picture as its body and, in the header
   *   `X-Face`, `{fields, categories}` as JSON (URI-encoded): lists a face by
   *   the one action that does (src/faces.ts, `listFace`) and answers what it
   *   came to. `POST /__test/faces/list-for-studio`, with the rest of the
   *   work in `X-Face`, lists a work of the designers' studio
   *   (src/for-studio.ts); `GET /__test/faces/for-studio` answers the names
   *   of what that entrypoint has. `GET /__test/faces/terms` answers the terms each designer's face
   *   was listed under. `GET /__test/faces` answers everything the object of the list
   *   keeps; `POST /__test/faces/setting` with `{category}`,
   *   `{remove_category}`, `{row}` or `{default}` changes a setting, and
   *   `POST /__test/faces/ban` (`?reason=`, for a submission) and `/unban`
   *   (`?category=`) with a code ban a face and lift it, and `/takedown`
   *   (`?reason=`) with a code takes it down as a maintainer did before
   *   bans: what the admin's page of faces asks of the object.
   *   `PUT /__test/faces/chosen` with `{scoped_id, face}`: from now on the
   *   card of that scoped ID, in the scope the pages show, chose that face,
   *   or with null none, written as `card-face` writes it but without a
   *   permit or a look at the list. `PUT /__test/faces/fail-writes` with
   *   `before`, `after` or `false`, as the switch's, or `delete` to fail image removal.
   *   `PUT /__test/faces/share-pictures` with `true` or `false`: from now on a
   *   new code may take a picture another face has, as before #1688, or not.
   *   `PUT /__test/faces-overloaded` with `true` or `false`: from now on
   *   every call to that object is turned away as overloaded, or none is.
   * - `PUT /__test/access-certs` with a JSON body: from now on it is what the
   *   Access team domain's certs answer (test-build/target.ts), the keys the
   *   admin trusts (src/admin/access.ts). `GET` answers the addresses the
   *   admin asked for them at since it was last asked.
   * - `GET /__test/proof-log/face-permits` answers every row of the permits
   *   to choose a face, as stored.
   * - `GET /__test/seen` answers the method and path of every request that
   *   reached this code since it was last asked, the doors aside: what
   *   Static Assets answers by itself is not among them.
   * - `GET /__test/proof-log/card-page-reads` takes the number of `pageCards` calls since the last count.
   * - `POST /__test/log-mark` writes its body to the log as one line.
   *
   * Anything else is the Worker's.
   */
  async fetch(incoming, deployedEnv, ctx): Promise<Response> {
    const id = __IAMREAL_TEST_REQUEST_TIMING__ ? incoming.headers.get("x-iamreal-test-request-id") : null;
    const timed = id !== null && /^\d{1,12}$/.test(id);
    if (timed) requestTiming("workerd_received", { id });
    const request = await withWholeBody(incoming);
    const { pathname } = new URL(request.url);
    const route = `${request.method} ${pathname}`;
    if (route === "GET /__test/seen") return json(seen.splice(0));
    if (!pathname.startsWith("/__test/")) seen.push(route);
    if (route === "POST /__test/log-mark") {
      console.log(await request.text());
      return done();
    }
    if (route === "PUT /__test/clock") {
      const ms = Number(await request.text());
      if (!Number.isSafeInteger(ms)) return new Response(null, { status: 400 });
      setTestClock(ms);
      return done();
    }
    if (route === "PUT /__test/settings") {
      testSettings = (await request.json()) as TestSettings;
      return done();
    }
    const containerDoor = "/__test/proof-container";
    if (request.method === "POST" && pathname.startsWith(`${containerDoor}/`)) {
      const forwarded = new Request(`http://container${pathname.slice(containerDoor.length)}`, request);
      return deployedEnv.PROOF_CONTAINER.getByName("proof-g3-primary").fetch(forwarded);
    }
    if (route === "POST /__test/verifier-stats" || route === "PUT /__test/verifier-stats") {
      const stats = deployedEnv.VERIFIER_STATS.getByName("verifier-stats") as unknown as DurableObjectStub<VerifierStats>;
      if (request.method === "PUT") await stats.testFailExport(await request.json<boolean>());
      else {
        const { at, issuer, expires, woke } = await request.json<{
          at: number; issuer: "G2" | "G3"; expires: number; woke: boolean;
        }>();
        await stats.testObserve(at, issuer, expires, woke);
      }
      return done();
    }
    if (route === "PUT /__test/worker-verifier-fault") {
      verifierFaults.splice(0, Infinity, ...(await request.json<WorkerVerifierFault[]>()));
      return done();
    }
    if (route === "POST /__test/verify") {
      const { circuit, proof, publicInputs } = await request.json<{ circuit: string; proof: string; publicInputs: string[] }>();
      const timing: VerificationTiming = {};
      const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const valid = await verifierOf(testEnv(deployedEnv)).verify(circuit, bytes(proof), publicInputs.map(bytes), timing).catch((e: unknown) => String(e));
      return json({ valid, attempts: timing.attempts ?? [], cold: timing.cold ?? false });
    }
    if (route === "POST /__test/verifier-schedule") {
      await worker.scheduled({ cron: KEEP_AWAKE_CRON, scheduledTime: Date.now(), noRetry() {} } as ScheduledController, testEnv(deployedEnv));
      return done();
    }
    if (route === "PUT /__test/verifier") {
      const which = await request.text();
      if (which !== "real" && which !== "stand-in") return new Response(null, { status: 400 });
      standIn = which === "stand-in";
      return done();
    }
    if (route === "PUT /__test/access-certs") {
      setTestAccessCerts(await request.json());
      return done();
    }
    if (route === "GET /__test/access-certs") return json(takeAccessCertsAsked());
    if (route === "PUT /__test/connection-log-fault") {
      const fails = await request.text();
      connectionLogFails = fails === "true" ? "all" : fails === "images" || fails === "list" || fails === "get" || fails === "feedback-list" ? fails : false;
      return done();
    }
    if (route === "PUT /__test/feedback-mail") {
      feedbackMailFails = (await request.text()) === "true";
      return done();
    }
    if (route === "GET /__test/feedback-mail") return json(feedbackMailsTaken.splice(0));
    if (route === "PUT /__test/proof-log-overloaded") {
      proofLogOverloaded = (await request.text()) === "true";
      return done();
    }
    if (route === "PUT /__test/card-proofs-switch-overloaded") {
      cardProofsSwitchOverloaded = (await request.text()) === "true";
      return done();
    }
    if (route === "PUT /__test/faces-overloaded") {
      facesOverloaded = (await request.text()) === "true";
      return done();
    }
    if (route === "POST /__test/card-proofs-switch/legacy-read") {
      await (cardProofsSwitchOf(deployedEnv) as unknown as DurableObjectStub<CardProofsSwitch>).testLegacyRead();
      return done();
    }
    if (route === "PUT /__test/card-proofs-switch/fail-writes") {
      const fails = await request.text();
      await (cardProofsSwitchOf(deployedEnv) as unknown as DurableObjectStub<CardProofsSwitch>).testFailWrites(fails === "before" || fails === "after" ? fails : false);
      return done();
    }
    if (route === "PUT /__test/faces/fail-writes") {
      const fails = await request.text();
      await (facesOf(deployedEnv) as unknown as DurableObjectStub<FaceCatalog>).testFailWrites(fails === "before" || fails === "after" || fails === "delete" || fails === "unconfirmed" || fails === "timeout" ? fails : false);
      return done();
    }
    if (route === "PUT /__test/faces/fail-measurement") {
      // Used in a dedicated worker, discarded after the test.
      Canvas.prototype.under = () => { throw new Error("the test makes contrast measurement fail"); };
      return done();
    }
    if (route === "POST /__test/faces/list") {
      // The one action that lists a face (src/faces.ts, `listFace`), as whoever asks for it calls it: the body is the picture.
      const { fields, categories } = JSON.parse(decodeURIComponent(request.headers.get("X-Face") ?? "")) as { fields: Partial<FaceFields>; categories: string[] };
      return json(await listFace(deployedEnv, fields, categories, new Uint8Array(await request.arrayBuffer())));
    }
    // What another Worker can call of an entrypoint is what its class has, up to WorkerEntrypoint, which has nothing of its own.
    if (route === "GET /__test/faces/topics") return json(await new ForStudio(ctx, deployedEnv).topics());
    if (route === "POST /__test/faces/confirm-threads") {
      return json(await new ForStudio(ctx, testEnv(deployedEnv)).hasValidThreadsProof(await request.json() as string));
    }
    if (route === "POST /__test/faces/change-designer-threads") {
      const [designer, threads] = await request.json() as [string, string];
      return json(await new ForStudio(ctx, deployedEnv).changeDesignerThreads(designer, threads));
    }
    if (route === "GET /__test/faces/for-studio") return json([Object.getPrototypeOf(ForStudio) === WorkerEntrypoint, ...Object.getOwnPropertyNames(ForStudio.prototype)]);
    if (route === "POST /__test/faces/while-listing") {
      const query = await request.json() as { designer: string; id: string; code: null; sha256: string; at: null };
      const studio = new ForStudio(ctx, deployedEnv);
      let result;
      await facesOf(deployedEnv).whileListing(query.designer, query.id, async () => {
        result = await studio.listingStatus(query);
        return { came: "not_written" };
      });
      return json(result);
    }
    if (route === "POST /__test/faces/designer-order") return json(await new ForStudio(ctx, deployedEnv).designerOrder(await request.json() as never));
    if (route === "POST /__test/faces/change-order") return json(await new ForStudio(ctx, deployedEnv).changeOrder(await request.json() as never));
    if (route === "POST /__test/faces/offering") return json(await new ForStudio(ctx, deployedEnv).offer(await request.json() as never));
    if (route === "POST /__test/faces/close-designer") return json(await new ForStudio(ctx, deployedEnv).closeDesigner(await request.json() as never));
    if (route === "POST /__test/faces/offering-status") return json(await new ForStudio(ctx, deployedEnv).offeringStatus(await request.json() as never));
    if (route === "POST /__test/faces/maintainer-offering") {
      const { code, action } = await request.json() as { code: string; action: "stop" | "resume" };
      return json(await facesOf(deployedEnv).changeOffering(code, action));
    }
    if (route === "POST /__test/faces/listing-status") return json(await new ForStudio(ctx, deployedEnv).listingStatus(await request.json() as never));
    if (route === "POST /__test/faces/proofs-using-face") return json(await new ForStudio(ctx, testEnv(deployedEnv)).proofsUsingFace(await request.text()));
    if (route === "POST /__test/display-stops/read-version") {
      await (displayStopsOf(deployedEnv) as unknown as DurableObjectStub<DisplayStops>).testReadVersion();
      return new Response(null, { status: 204 });
    }
    if (route === "POST /__test/display-stops/legacy-date") {
      return json(await (displayStopsOf(deployedEnv) as unknown as DurableObjectStub<DisplayStops>).testLegacyDate());
    }
    if (route === "PUT /__test/display-stops/fail-writes") {
      const fault = await request.text();
      await (displayStopsOf(deployedEnv) as unknown as DurableObjectStub<DisplayStops>)
        .testFailWrites(fault === "before" || fault === "after" || fault === "owner-settings" ? fault : false);
      return new Response(null, { status: 204 });
    }
    if (route === "POST /__test/studio/review-counts") {
      return json(await new ForStudio(ctx, deployedEnv).reportReviewCounts(await request.json() as never));
    }
    if (route === "POST /__test/faces/change-topics") return json(await new ForStudio(ctx, deployedEnv).changeTopics(await request.json() as never));
    if (route === "PUT /__test/faces/share-pictures") {
      await (facesOf(deployedEnv) as unknown as DurableObjectStub<FaceCatalog>).testSharePictures(await request.json<boolean>());
      return new Response(null, { status: 204 });
    }
    if (route === "POST /__test/faces/publication-status") return json(await new ForStudio(ctx, deployedEnv).publicationStatus(await request.json() as never));
    if (route === "POST /__test/faces/publish") {
      const work = JSON.parse(decodeURIComponent(request.headers.get("X-Face") ?? ""));
      return json(await new ForStudio(ctx, deployedEnv).publish({ ...work, picture: new Uint8Array(await request.arrayBuffer()) }));
    }
    if (route === "POST /__test/faces/list-for-studio") {
      const work = JSON.parse(decodeURIComponent(request.headers.get("X-Face") ?? "")) as Omit<StudioWork, "picture">;
      return json(await new ForStudio(ctx, deployedEnv).list({ ...work, picture: new Uint8Array(await request.arrayBuffer()) }));
    }
    if (route === "GET /__test/faces/patrol") return json(await facesOf(deployedEnv).patrolWorks());
    if (route === "GET /__test/faces") return json(await facesOf(deployedEnv).now());
    if (route === "GET /__test/faces/terms") return json(await facesOf(deployedEnv).licensedTerms());
    if (route === "POST /__test/faces/setting") {
      const set = (await request.json()) as { category?: { code: string; name: string; position: number; faces: string[] }; step?: { method: FaceStep; args: never[] }; row?: string[]; default?: string | null };
      const faces = facesOf(deployedEnv) as unknown as DurableObjectStub<FaceCatalog>;
      if (set.category !== undefined) return json(await faces.testSetCategory(set.category.code, set.category.name, set.category.position, set.category.faces));
      if (set.step !== undefined) {
        if (!FACE_STEPS.includes(set.step.method)) throw new Error(`no step ${set.step.method}`);
        return json(await (faces[set.step.method] as (...args: never[]) => Promise<Setting>)(...set.step.args));
      }
      if (set.row !== undefined) return json(await faces.testSetRow(set.row));
      return json(await faces.setDefault(set.default ?? null));
    }
    if (route === "POST /__test/faces/before-topic-descriptions") {
      await (facesOf(deployedEnv) as unknown as DurableObjectStub<FaceCatalog>).testBeforeTopicDescriptions();
      return new Response(null, { status: 204 });
    }
    if (route === "POST /__test/faces/topic-receipt") {
      return json(await (facesOf(deployedEnv) as unknown as DurableObjectStub<FaceCatalog>).testTopicReceipt(await request.json() as string));
    }
    if (route === "POST /__test/faces/forget-publication") {
      await (facesOf(deployedEnv) as unknown as DurableObjectStub<FaceCatalog>).testForgetPublication(await request.text());
      return new Response(null, { status: 204 });
    }
    if (route === "POST /__test/faces/before-reasons") {
      await (facesOf(deployedEnv) as unknown as DurableObjectStub<FaceCatalog>).testBeforeReasons(await request.text(), new URL(request.url).searchParams.get("actor"));
      return new Response(null, { status: 204 });
    }
    if (route === "POST /__test/faces/ban" || route === "POST /__test/faces/takedown") {
      const code = await request.text();
      const asked = route.endsWith("/ban") ? new URL(request.url).searchParams.get("reason") : null;
      const banned = await facesOf(deployedEnv).ban(code, asked ?? "測試禁止使用的原因。");
      if (banned === "done" && route.endsWith("takedown")) {
        await (facesOf(deployedEnv) as unknown as DurableObjectStub<FaceCatalog>).testAsTakedown(code, new URL(request.url).searchParams.get("reason") ?? "curation");
      }
      return json(banned);
    }
    if (route === "POST /__test/faces/unban") {
      return json(await facesOf(deployedEnv).unban(await request.text(), new URL(request.url).searchParams.getAll("category")));
    }
    const env = testEnv(deployedEnv);
    if (route === "POST /__test/faces/chosen") return json(await testProofLogOf(env).pageFace(await request.text()));
    if (route === "PUT /__test/faces/chosen") {
      const { scoped_id, face } = (await request.json()) as { scoped_id: string; face: string | null };
      await testProofLogOf(env).testChooseFace(scoped_id, face);
      return done();
    }
    if (route === "POST /__test/counts/alarm") {
      await (countsOf(env) as unknown as DurableObjectStub<Counts>).testRunAlarm();
      return done();
    }
    if (route === "POST /__test/proof-log/alarm") {
      // `?object=` names another object than the settings': the one of a proof log that was cleared (README.md, "清空測試的證明紀錄").
      const named = new URL(request.url).searchParams.get("object");
      await testProofLogOf(named === null ? env : { ...env, PROOF_LOG_OBJECT_NAME: named }).testRunAlarm();
      return done();
    }
    if (route === "GET /__test/proof-log/alarm") {
      const named = new URL(request.url).searchParams.get("object");
      return json({ alarm: await testProofLogOf(named === null ? env : { ...env, PROOF_LOG_OBJECT_NAME: named }).testAlarmTime() });
    }
    if (route === "PUT /__test/proof-log/extra-work") {
      const { due, every } = (await request.json()) as { due: number; every: number };
      await testProofLogOf(env).testSetExtraWork(due, every);
      return done();
    }
    if (route === "GET /__test/proof-log/extra-work") return json({ runs: await testProofLogOf(env).testExtraWorkRuns() });
    if (route === "PUT /__test/proof-log/next-random") {
      const random = bytesOfHex(await request.text());
      if (random.length !== 16) return new Response(null, { status: 400 });
      await testProofLogOf(env).testSetNextRandom(random);
      return done();
    }
    if (route === "PUT /__test/proof-log/card" || route === "PUT /__test/proof-log/cards") {
      const many = route === "PUT /__test/proof-log/cards";
      const body = (await request.json()) as CardToWrite | CardToWrite[];
      const cards: { scopeString: string; scopedId: string; card: CardState; proofsOnLastDate: number; seq: number }[] = [];
      for (const c of many ? (body as CardToWrite[]) : [body as CardToWrite]) {
        const slots = new Map<string, SlotState>();
        for (const [platform, s] of Object.entries(c.platforms)) slots.set(platform, slotOfJson(s));
        cards.push({ scopeString: c.scope_string, scopedId: c.scoped_id, card: { lastCardProof: parseDay(c.last_card_proof), slots }, proofsOnLastDate: c.proofs_on_last_date, seq: c.seq });
      }
      const proofLog = testProofLogOf(env);
      if (many) await proofLog.testWriteCards(cards);
      else await proofLog.testWriteCard(cards[0]!.scopeString, cards[0]!.scopedId, cards[0]!.card, cards[0]!.proofsOnLastDate, cards[0]!.seq);
      return done();
    }
    if (route === "POST /__test/proof-log/cards-copy") {
      const { what } = (await request.json()) as { what: "copy" | "drop" };
      if (what !== "copy" && what !== "drop") return new Response(null, { status: 400 });
      await testProofLogOf(env).testCardsCopy(what);
      return done();
    }
    if (route === "PUT /__test/proof-log/schema-version") {
      const { to } = (await request.json()) as { to: "another" | "the build's" };
      await testProofLogOf(env).testSetStoredSchemaVersion(to);
      return done();
    }
    if (route === "PUT /__test/proof-log/rules-version") {
      const { to } = (await request.json()) as { to: "another" | "the build's" };
      await testProofLogOf(env).testSetStoredRulesVersion(to);
      return done();
    }
    if (route === "POST /__test/proof-log/break") {
      await testProofLogOf(env).testBreak();
      return done();
    }
    if (route === "POST /__test/proof-log/break-card") {
      const { scope_string, scoped_id, mend } = (await request.json()) as { scope_string: string; scoped_id: string; mend: boolean };
      await testProofLogOf(env).testBreakCard(scope_string, scoped_id, mend);
      return done();
    }
    if (route === "PUT /__test/proof-log/fail-writes") {
      const { what } = (await request.json()) as { what: FailingWrite | null };
      await testProofLogOf(env).testFailWritesTo(what);
      return done();
    }
    if (route === "POST /__test/proof-log/drop-newest-crls") {
      await testProofLogOf(env).testDropNewestCrls();
      return done();
    }
    if (route === "POST /__test/proof-log/make-retired-tables") {
      const { first, record } = (await request.json()) as { first: string; record: string };
      await testProofLogOf(env).testMakeRetiredTables(first, record);
      return done();
    }
    if (route === "POST /__test/proof-log/drop-crl-arrivals") {
      await testProofLogOf(env).testDropCrlArrivals();
      return done();
    }
    if (route === "PUT /__test/proof-log/newest-crls") {
      await proofLogOf(env).setNewestCrls((await request.json()) as NewestCrls);
      return done();
    }
    if (route === "POST /__test/proof-log/rule-event") return json(await testProofLogOf(env).testApplyRuleEvent((await request.json()) as RuleEvent));
    if (route === "POST /__test/proof-log/rule-state") {
      const { scope_string, scoped_id } = (await request.json()) as { scope_string: string; scoped_id: string };
      return json(await testProofLogOf(env).testRuleState(scope_string, scoped_id));
    }
    if (route === "POST /__test/proof-log/page-plans") return json(await testProofLogOf(env).testPagePlans((await request.json()) as PagePlanQuestion));
    if (route === "PUT /__test/proof-log/alarm-held") {
      await testProofLogOf(env).testHoldAlarm((await request.text()) === "true");
      return done();
    }
    if (route === "POST /__test/proof-log/rebuild") return json({ begun: await testProofLogOf(env).testBeginRebuild(((await request.json()) as { token: string }).token) });
    if (route === "GET /__test/proof-log/rebuild") return json(await testProofLogOf(env).rebuildStatus());
    if (route === "GET /__test/proof-log/card-page-reads") return json(await testProofLogOf(env).testTakeCardPageReads());
    if (route === "GET /__test/proof-log/stored") return testProofLogOf(env).testStored();
    if (route === "GET /__test/proof-log/kept") return json(await testProofLogOf(env).testKept());
    if (route === "GET /__test/proof-log/tables") return json(await testProofLogOf(env).testTables());
    if (route === "GET /__test/proof-log/face-permits") return json(await testProofLogOf(env).testFacePermits());
    if (route === "GET /__test/proof-log/views") return json(await testProofLogOf(env).testViews());
    if (route === "DELETE /__test/proof-log/views") {
      await testProofLogOf(env).testClearViews();
      return done();
    }
    if (route === "DELETE /__test/proof-log/view-ordinals") {
      await testProofLogOf(env).testForgetOrdinals();
      return done();
    }
    if (route === "POST /__test/proof-log/views-filled") {
      await testProofLogOf(env).testViewsFilled();
      return done();
    }
    if (route === "PUT /__test/proof-log/hash-delay") {
      const ms = Number(await request.text());
      if (!Number.isSafeInteger(ms) || ms < 0) return new Response(null, { status: 400 });
      await testProofLogOf(env).testSetHashDelay(ms);
      return done();
    }
    if (route === "PUT /__test/proof-log/shard-reads") {
      const body = await request.text();
      const reads = body === "null" ? null : Number(body);
      if (reads !== null && (!Number.isSafeInteger(reads) || reads < 0)) return new Response(null, { status: 400 });
      await testProofLogOf(env).testSetShardReads(reads);
      return done();
    }
    if (route === "GET /__test/proof-log/hash-delay") return json({ hashes: await testProofLogOf(env).testHashes() });
    if (route === "GET /__test/proof-log/bucket-fault") return json({ waits: await testProofLogOf(env).testWriteWaits() });
    if (route === "PUT /__test/proof-log/bucket-fault") {
      await testProofLogOf(env).testSetBucketFault((await request.json()) as BucketFault);
      return done();
    }
    if (route === "GET /__test/crl-listing") return json(crlListing);
    if (route === "PUT /__test/crl-listing") {
      crlListing = await request.text() === "hold" ? "armed" : "off";
      return done();
    }
    if (route === "GET /__test/newest-crls") return json(await proofLogOf(env).newestCrls());
    if (standIn && isApiPath(pathname)) return api(request, env, STAND_IN, (work) => ctx.waitUntil(work));
    if (!timed) return worker.fetch(request, env, ctx);
    const response = await worker.fetch(request, env, ctx);
    requestTiming("workerd_answer", { id, status: response.status });
    return response;
  },
  /** The schedule, with the settings the test replaced. */
  async scheduled(controller, deployedEnv): Promise<void> {
    if (__IAMREAL_TEST_REQUEST_TIMING__) requestTiming("schedule_begin");
    try {
      await worker.scheduled(controller, testEnv({ ...deployedEnv, DATA: mirrorBucket(deployedEnv.DATA) }));
    } finally {
      if (__IAMREAL_TEST_REQUEST_TIMING__) requestTiming("schedule_end");
    }
  },
} satisfies ExportedHandler<Env>;
