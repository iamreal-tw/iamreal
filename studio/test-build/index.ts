// The entry point of the test build (test/build.ts): the Worker of
// src/index.ts, and in front of it the switches the tests need that the
// deployed Worker must not have. Never in the deployed build
// (test/config.test.ts).
//
// - `PUT /__test/clock` with milliseconds: the clock.
// - `PUT /__test/settings` with JSON: settings laid over the environment's
//   (the limits of codes; `STUDIO`, for a browser on this computer, which asks 127.0.0.1;
//   `null` for one the environment is to be without).
//   wrangler.jsonc is not touched.
// - The stand-in for the `send_email` binding MAIL: it keeps every mail it
//   is given (`GET /__test/mail` answers and forgets them) or, as the test
//   chose (`PUT /__test/mail` with `true`), throws as Email Service does on
//   a mail it cannot send. The binding of the local workerd is never used.
// - The stand-in for the binding to the back end, BACK_END
//   (worker/src/for-studio.ts): it lists what it is asked to, under the code
//   it is given or another, or, as the test chose (`PUT /__test/back-end`
//   with JSON), gives that answer, throws (`"throws"`), gives none (`"waits"`) until
//   the test says which (`{release}`), whatever else it chose since, or is not there and
//   the back end itself is asked (`"real"`), when that runs alongside.
//   `GET /__test/back-end` answers what the stand-in was asked since, a
//   picture as its SHA-256.
// - `PUT /__test/access-certs` with JSON: from now on it is what the Access
//   team domain's certs answer (test-build/target.ts), the keys the review
//   pages trust. `GET` answers the addresses asked for them since.
// - `POST /__test/scheduled`: runs the hourly schedule at the clock's time.
// - `POST /__test/legacy`: rehearse a transition with the stand-ins only.
//   Use a fresh local process per starting point (docs/listing.md).
// - Doors to the accounts' object, for what no request can do:
//   `POST /__test/sweep` runs its sweep at the clock's time, as its daily
//   alarm does; `GET /__test/stored` answers every row it keeps, for the
//   tests of what is stored (the bytes of a picture as base64);
//   `POST /__test/fill-works` with a number adds works of nobody's until
//   there are that many; `POST /__test/earlier-terms` with a work's ID makes
//   it one submitted under earlier terms; `POST /__test/empty` deletes everything;
//   `POST /__test/before-designers` makes the accounts what they were in an
//   object made before designer numbers (#919), then does what the object
//   does to those when it starts; `POST /__test/before-submissions` the same
//   of the works, before they were submitted (#770).
import { originalTopics } from "./topics.ts";
import { publicationText } from "./publication-text.ts";
import worker from "../src/index.ts";
import { LegacyInbox } from "../src/notice.ts";
import { reconcileLegacy, type LegacyEvidence } from "../src/review/index.ts";
import { Accounts as DeployedAccounts, SUBMISSION_COLUMNS, accountsOf, legacyInventory, returnLegacyDraft, type LegacyWork } from "../src/accounts.ts";
import type { AskedByStudio, ListingStatus, OfferingNow, Publication, PublicationStatus, StudioListing, StudioWork } from "../../worker/src/studio-listing.ts";
import { now, setTestAccessCerts, setTestClock, takeAccessCertsAsked } from "./target.ts";

let testSettings: Record<string, unknown> = {};
let mailFails = false;
// One local stand-in per rehearsal. Only the test build can stop old forms.
let transitioning = false;
const active = new Map<string, number>();
const inbox = new LegacyInbox();
const mailsTaken: unknown[] = [];

const mail = {
  async send(message: unknown): Promise<{ messageId: string }> {
    if (mailFails) throw Object.assign(new Error("the test makes this mail fail"), { code: "E_DELIVERY_FAILED" });
    mailsTaken.push(message);
    return { messageId: `test-${mailsTaken.length}` };
  },
};

const hexOf = async (bytes: Uint8Array): Promise<string> => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>))].map((b) => b.toString(16).padStart(2, "0")).join("");

type BackEndDoes = StudioListing | { readonly release: StudioListing } | "throws" | "waits" | "real" | null;
/** What the stand-in for the back end does: the test's choice, or null to list what it is asked to. */
let backEndDoes: BackEndDoes = null;
const closed = new Set<string>();
const published = new Map<string, StudioWork | Publication>();
const removed = new Map<string, string>();
const topicVersions = new Map<string, number>();
const groups = new Map<string, string>();
let groupVersion = 1;
let membership: string | null = null;
const nameVersions = new Map<string, number>();
const listingTimes = new Map<string, string>();
const relistTimes = new Map<string, string>();
/** The offering of each face the fake back end changed; any other is offered, at version 1. */
const offerings = new Map<string, OfferingNow>();
const offeringOf = (code: string): OfferingNow => offerings.get(code) ?? { version: 1, current: { state: "offered" } };
const asked: unknown[] = [];
const reviewCounts: unknown[] = [];
const waiting = new Set<Promise<unknown>>();
async function fakeListing(work: StudioWork | Publication): Promise<StudioListing> {
  const sha256 = await hexOf(work.picture);
  asked.push({ ...work, picture: sha256 });
  if (backEndDoes === "throws") throw new Error("the test makes the back end give no answer");
  if (backEndDoes === "waits") {
    for (;;) {
      await new Promise((r) => setTimeout(r, 10));
      // The choice is another request's to make, which the type checker does not see.
      const does = backEndDoes as BackEndDoes;
      if (does !== null && typeof does === "object" && "release" in does) return does.release;
    }
  }
  if (backEndDoes !== null && typeof backEndDoes === "object") return "release" in backEndDoes ? backEndDoes.release : backEndDoes;
  const code = ("code" in work ? work.code : null) ?? "d-standin0";
  const at = `${now().toISOString().slice(0, 19)}Z`;
  groups.clear();
  membership = work.series ? "code" in work.series ? work.series.code : "s-standin0" : null;
  if (work.series && membership && "name" in work.series) groups.set(membership, work.series.name);
  published.set(code, work);
  topicVersions.set(code, 1);
  nameVersions.set(code, 1);
  removed.delete(code);
  listingTimes.set(code, at);
  return { came: "listed", code, series: work.series === null ? null : "code" in work.series ? work.series.code : "s-standin0", picture: `faces/${sha256}.png`, at };
}

const backEnd: AskedByStudio = {
  async topics() {
    if (testSettings.TEST_TOPICS_UNAVAILABLE) throw new Error("no topics answer");
    return testSettings.TEST_TOPICS === "empty" ? [] : originalTopics;
  },
  async hasValidThreadsProof(username) {
    return username !== "no_proof";
  },
  async changeDesignerThreads() {
    if (backEndDoes === "throws") throw new Error("the test makes the back end give no answer");
    return "saved";
  },
  async reportReviewCounts(counts) {
    reviewCounts.push(counts);
    if (backEndDoes === "throws") throw new Error("the test makes the back end give no answer");
    return true;
  },
  async listingStatus({ code, at, sha256 }) {
    if (backEndDoes === "throws") throw new Error("no answer");
    if ("TEST_STATUS" in testSettings) return testSettings.TEST_STATUS as ListingStatus;
    if (backEndDoes === "waits") return { result: "processing" };
    if (code === null || at === null) return { result: "not_written" };
    const work = published.get(code);
    if (removed.has(code)) return { result: "written", version: 2, first: { code, at, picture: `faces/${sha256}.png`, series: null },
      current: { state: "unlisted", by: "designer", at: removed.get(code)!, reason: "requested",
        ...(testSettings.TEST_HOLD || !work ? { restriction: "copyright" as const, canRestore: false as const } : { canRestore: true as const, restoreVersion: "a".repeat(64),
          credit: "@" + work.threads, name: work.name, seriesName: work.series && "name" in work.series ? work.series.name : null, categories: work.categories }) } };
    const choices = await backEnd.topics();
    const version = String(topicVersions.get(code)).padStart(64, "0");
    return { result: "written", first: { code, at, picture: `faces/${sha256}.png`, series: null }, version: 1,
      ...(work && { organize: { version: groupVersion, current: membership }, rename: { version: nameVersions.get(code)!, name: work.name },
        topics: { version, choices, selected: work.categories.filter(c => choices.some(t => t.code === c)) } }),
      current: { state: "listed", at, canRestore: false, ...(work && !testSettings.TEST_HOLD && { canCopy: true as const }) }, offering: offeringOf(code) };
  },
  async offer(query) {
    asked.push({ method: "offer", ...query });
    if (backEndDoes === "throws") throw new Error("no answer");
    const { version, current } = offeringOf(query.code);
    const may = query.action === "stop" ? current.state === "offered" : current.state === "stopped" && current.by === "designer";
    if (!may) return { result: "refused" };
    if (query.version !== version) return { result: "stale", version, offering: current };
    const next: OfferingNow = { version: version + 1, current: query.action === "stop" ? { state: "stopped", by: "designer" } : { state: "offered" } };
    offerings.set(query.code, next);
    return { result: "written", version: next.version, offering: next.current };
  },
  async offeringStatus(query) {
    asked.push({ method: "offeringStatus", ...query });
    const { version, current } = offeringOf(query.code);
    return { result: "not_written", version, offering: current };
  },
  async changeTopics(query) {
    asked.push({ method: "changeTopics", ...query });
    const work = published.get(query.code);
    if (!work || removed.has(query.code) || work.designer !== query.designer) return "refused";
    if (testSettings.TEST_TOPICS_LOST) throw new Error("no answer");
    const version = topicVersions.get(query.code)!;
    if (query.version !== String(version).padStart(64, "0")) return "stale";
    published.set(query.code, { ...work, categories: query.subjects });
    topicVersions.set(query.code, version + 1);
    if (testSettings.TEST_TOPICS_AFTER_WRITE) throw new Error("lost reply");
    return "saved";
  },
  async copyPicture({ designer, code }) {
    asked.push({ method: "copyPicture", designer, code });
    const work = published.get(code);
    if (removed.has(code) || work?.designer !== designer || testSettings.TEST_HOLD) return { result: "refused" };
    if (testSettings.TEST_COPY === "unavailable") return { result: "unavailable" };
    const sha256 = await hexOf(work.picture);
    const picture = testSettings.TEST_COPY === "corrupt" ? Uint8Array.of(0) : work.picture;
    return { result: "ready", picture, sha256 };
  },
  async proofsUsingFace(code, withStatus) {
    if (removed.has(code)) return { listedAt: null, proofs: [] };
    if (backEndDoes === "throws" || testSettings.TEST_USAGE_UNAVAILABLE === true) throw new Error("the test makes the back end give no answer");
    const proofs = code === "d-standin0" ? [{ username: "alice", shortId: "7K2Q9FM4XD" }] : [];
    const listedAt = typeof testSettings.TEST_USAGE_AT === "string" ? testSettings.TEST_USAGE_AT : listingTimes.get(code) ?? null;
    return withStatus ? { listedAt, proofs } : proofs;
  },
  async seriesNames(_designer, codes) {
    return codes.map(code => ({ code, name: groups.get(code)! }));
  },
  async organize(query) {
    asked.push({ method: "organize", ...query });
    if (testSettings.TEST_SERIES_LOST) throw new Error("no answer");
    if (!published.has(query.code) || removed.has(query.code) || query.version !== groupVersion) return { result: "refused" };
    const { change } = query;
    if (change.kind === "create") {
      membership = [...groups].find(([, name]) => name === change.name)?.[0] ?? "s-test000" + groups.size;
      groups.set(membership, change.name);
    } else if (change.kind === "move") membership = change.series;
    else groups.set(change.series, change.name);
    groupVersion++;
    return { result: "written", series: membership ? { code: membership, name: groups.get(membership)! } : null };
  },
  async organizeStatus(query) {
    asked.push({ method: "organizeStatus", ...query });
    if (backEndDoes === "throws") throw new Error("no answer");
    if (testSettings.TEST_SERIES_LOST) return { result: "unavailable" };
    return { result: "not_written" };
  },
  async rename(query) {
    asked.push({ method: "rename", ...query });
    if (testSettings.TEST_RENAME_LOST) throw new Error("no answer");
    const work = published.get(query.code);
    if (!work || removed.has(query.code) || query.version !== nameVersions.get(query.code)) return { result: "refused" };
    published.set(query.code, { ...work, name: query.name });
    nameVersions.set(query.code, query.version + 1);
    return { result: "written", version: query.version + 1, name: query.name };
  },
  async renameStatus(query) {
    asked.push({ method: "renameStatus", ...query });
    return { result: "not_written" };
  },
  async unlist(query) {
    asked.push({ method: "unlist", ...query });
    if (backEndDoes === "throws") throw new Error("no answer");
    const at = now().toISOString().replace(".000Z", "Z");
    removed.set(query.code, at);
    return { result: "written", version: 2, current: { state: "unlisted", by: "designer", at, reason: "requested", canRestore: false } };
  },
  async unlistStatus(query) {
    asked.push({ method: "unlistStatus", ...query });
    if (backEndDoes === "throws") throw new Error("no answer");
    const at = listingTimes.get(query.code);
    if (!at) return { result: "refused" };
    return { result: "not_written", version: 1, current: { state: "listed", at, canRestore: false } };
  },
  async relist(grant) {
    asked.push({ method: "relist", ...grant });
    if ("cancel" in grant) return { result: "refused" };
    if (testSettings.TEST_RELIST_LOST) throw new Error("no answer");
    const at = now().toISOString().replace(".000Z", "Z");
    removed.delete(grant.code);
    listingTimes.set(grant.code, at);
    relistTimes.set(grant.operation, at);
    return { result: "written", version: 3, at, current: { state: "listed", at, canRestore: false } };
  },
  async relistStatus(query) {
    asked.push({ method: "relistStatus", ...query });
    const at = relistTimes.get(query.operation);
    if (!at) return { result: "not_written" };
    if (testSettings.TEST_REMOVED_AFTER_RELIST) return { result: "written", version: 4, at,
      current: { state: "unlisted", at, by: "maintainer", reason: "review", canRestore: false } };
    return { result: "written", version: 3, at, current: { state: "listed", at, canRestore: false } };
  },
  async publish(work) {
    if ("cancel" in work) {
      closed.add(work.operation);
      return { came: "refused", why: "series" };
    }
    return fakeListing(work);
  },
  async publicationStatus({ operation }) {
    if (closed.has(operation)) return { result: "refused" };
    if ("TEST_PUBLICATION_STATUS" in testSettings) return testSettings.TEST_PUBLICATION_STATUS as PublicationStatus;
    if (backEndDoes === "throws") throw new Error("no answer");
    if ("TEST_STATUS" in testSettings) return testSettings.TEST_STATUS as PublicationStatus;
    return { result: backEndDoes && typeof backEndDoes === "object" && "came" in backEndDoes && backEndDoes.came === "refused" ? "refused" : "not_written" };
  },
  list: fakeListing,
};

const TABLES = ["accounts", "codes", "email_changes", "sessions", "sends", "disabled", "kept", "works", "draft_uploads", "publications", "series", "pictures", "unresolved_threads", "threads_confirmations", "collaboration_consents"] as const;

const base64 = (bytes: ArrayBuffer): string => {
  let text = "";
  for (const b of new Uint8Array(bytes)) text += String.fromCharCode(b);
  return btoa(text);
};

/** The deployed object with the tests' doors. */
export class Accounts extends DeployedAccounts {
  constructor(ctx: DurableObjectState, env: Env) {
    // The browser harness runs Studio alone. Two-Worker tests have a real binding.
    super(ctx, { ...env, MAIL: mail, BACK_END: env.BACK_END ?? (backEnd as unknown as Env["BACK_END"]) });
  }

  legacyWorks() {
    return legacyInventory(this.ctx.storage.sql);
  }

  backToDraft(work: LegacyWork) {
    return returnLegacyDraft(this.ctx.storage.sql, work);
  }

  retireFulfilled(work: LegacyWork) {
    this.ctx.storage.sql.exec(`UPDATE works SET takedown_for = NULL
      WHERE id = ? AND revision = ? AND code = ? AND takedown_for = ? AND state = 'listed'`,
      work.id, work.revision, work.code, work.takedown_for);
  }

  stored(): Record<string, unknown[]> {
    const sql = this.ctx.storage.sql;
    const hasLegacyChoices = sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'collaboration_consents'").toArray().length > 0;
    return Object.fromEntries(TABLES.map((table) => {
      const rows = table === "collaboration_consents" && !hasLegacyChoices ? [] : sql.exec(`SELECT * FROM ${table}`).toArray();
      return [table, rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof ArrayBuffer ? base64(v) : v])))];
    }));
  }

  /** Simulate an older work with missing readings, including one comparison. */
  incompleteMeasurements(id: string, contrasts: string): void {
    this.ctx.storage.sql.exec("UPDATE works SET contrasts = ?, appearance_contrasts = json_set(appearance_contrasts, '$.deep', json('[]')) WHERE id = ?", contrasts, id);
  }

  /** A work agreed to terms other than the studio's, as one submitted before the terms changed. */
  earlierTerms(id: string): void {
    this.ctx.storage.sql.exec("UPDATE works SET terms = ? WHERE id = ?", "0".repeat(64), id);
  }

  /** Works of other designers, without pictures, until the object keeps `n` in all. */
  fillWorks(n: number): void {
    const sql = this.ctx.storage.sql;
    for (let i = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM works").one().n; i < n; i++) sql.exec("INSERT INTO works (id, designer, made, name, ink, shade, subjects, contrasts, revision) VALUES (?, 'ds-00000000', 0, '', 'light', 1, '[]', '[]', 1)", `fill-${i}`);
  }

  asLegacyAccount(email: string, pending: boolean): void {
    this.ctx.storage.sql.exec("UPDATE accounts SET threads = NULL, threads_confirmed = NULL, name = 'Alice', link = '@alice', state = ? WHERE email = ?", pending ? "pending" : "approved", email);
  }

  beforeThreadsConfirmation(): void {
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM threads_confirmations");
    sql.exec("DROP INDEX accounts_confirmed_threads");
    sql.exec("ALTER TABLE accounts DROP COLUMN threads_confirmed");
    sql.exec("CREATE UNIQUE INDEX accounts_threads ON accounts (threads)");
    this.migrateThreadsConfirmation();
  }

  beforeThreadsChangesRequiredConfirmation(email: string, threads: string): void {
    const sql = this.ctx.storage.sql;
    sql.exec("UPDATE accounts SET pending_threads = ? WHERE email = ?", threads, email);
    sql.exec("ALTER TABLE threads_confirmations DROP COLUMN confirmed");
    this.migrateThreadsConfirmation();
  }

  beforeDesigners(): void {
    this.ctx.storage.sql.exec("DROP INDEX accounts_designer");
    this.ctx.storage.sql.exec("ALTER TABLE accounts DROP COLUMN designer");
    this.numberAccounts();
  }

  beforeSubmissions(): void {
    this.ctx.storage.sql.exec("ALTER TABLE series DROP COLUMN code");
    for (const name of Object.keys(SUBMISSION_COLUMNS)) this.ctx.storage.sql.exec(`ALTER TABLE works DROP COLUMN ${name}`);
    this.submittable();
  }

  beforeContactNotice(email: string, choices: boolean[]): void {
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS collaboration_consents (id INTEGER PRIMARY KEY, designer TEXT NOT NULL, consented INTEGER NOT NULL, at INTEGER NOT NULL)");
    for (const [i, choice] of choices.entries()) {
      sql.exec("INSERT INTO collaboration_consents (designer, consented, at) SELECT designer, ?, created + ? FROM accounts WHERE email = ?", Number(choice), i + 1, email);
    }
    sql.exec("ALTER TABLE accounts DROP COLUMN contact_notice_shown");
    this.migrateContactNotice();
  }

  empty(): void {
    const sql = this.ctx.storage.sql;
    sql.exec("DROP TABLE IF EXISTS collaboration_consents");
    for (const table of TABLES) {
      if (table !== "collaboration_consents") sql.exec(`DELETE FROM ${table}`);
    }
  }
}

const done = (): Response => new Response(null, { status: 204 });

export default {
  async fetch(incoming, env, ctx): Promise<Response> {
    // The whole body is read before the studio gets the request, as in worker/test-build/index.ts (`withWholeBody`):
    // one left unread makes the local workerd close its connection to wrangler's proxy, and a request fails.
    const request = incoming.body === null ? incoming : new Request(incoming, { body: await incoming.arrayBuffer() });
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    const laid = Object.fromEntries(Object.entries({ ...env, publicationText, ...testSettings, MAIL: mail, ...(backEndDoes !== "real" && { BACK_END: backEnd }) }).filter(([, value]) => value !== null)) as unknown as Env;
    if (url.pathname.startsWith("/__test/")) {
      const accounts = accountsOf(env) as unknown as DurableObjectStub<Accounts>;
      if (route === "POST /__test/legacy") {
        if (backEndDoes === "real") return new Response(null, { status: 409 });
        transitioning = true;
        const evidence = await request.json<LegacyEvidence>();
        return Response.json(await reconcileLegacy(laid, accounts, evidence, new Set(active.keys()), inbox));
      }
      if (route === "PUT /__test/clock") {
        setTestClock(Number(await request.text()));
        return done();
      }
      if (route === "PUT /__test/settings") {
        testSettings = (await request.json()) as Record<string, unknown>;
        return done();
      }
      if (route === "PUT /__test/mail") {
        mailFails = (await request.text()) === "true";
        return done();
      }
      if (route === "GET /__test/mail") return Response.json(mailsTaken.splice(0));
      if (route === "PUT /__test/back-end") {
        backEndDoes = (await request.json()) as typeof backEndDoes;
        return done();
      }
      if (route === "GET /__test/review-counts") {
        await Promise.allSettled(waiting);
        return Response.json(reviewCounts.splice(0));
      }
      if (route === "GET /__test/back-end") return Response.json(asked.splice(0));
      if (route === "PUT /__test/access-certs") {
        setTestAccessCerts(await request.json());
        return done();
      }
      if (route === "GET /__test/access-certs") return Response.json(takeAccessCertsAsked());
      if (route === "POST /__test/scheduled") {
        await worker.scheduled(undefined as never, laid, ctx);
        return done();
      }
      if (route === "POST /__test/sweep") {
        await accounts.sweep(now().getTime());
        return done();
      }
      if (route === "GET /__test/stored") return Response.json(await accounts.stored());
      if (route === "POST /__test/legacy-account") {
        const { email, pending } = await request.json<{ email: string; pending: boolean }>();
        await accounts.asLegacyAccount(email, pending);
        return done();
      }
      if (route === "POST /__test/before-contact-notice") {
        const { email, choices } = await request.json<{ email: string; choices: boolean[] }>();
        await accounts.beforeContactNotice(email, choices);
        return done();
      }
      if (route === "POST /__test/before-threads-confirmation") {
        await accounts.beforeThreadsConfirmation();
        return done();
      }
      if (route === "POST /__test/before-threads-changes-required-confirmation") {
        const { email, threads } = await request.json<{ email: string; threads: string }>();
        await accounts.beforeThreadsChangesRequiredConfirmation(email, threads);
        return done();
      }
      if (route === "POST /__test/before-designers") {
        await accounts.beforeDesigners();
        return done();
      }
      if (route === "POST /__test/before-submissions") {
        await accounts.beforeSubmissions();
        return done();
      }
      if (route === "POST /__test/incomplete-measurements") {
        const { id, contrasts } = await request.json<{ id: string; contrasts: unknown }>();
        await accounts.incompleteMeasurements(id, JSON.stringify(contrasts));
        return done();
      }
      if (route === "POST /__test/earlier-terms") {
        await accounts.earlierTerms(await request.text());
        return done();
      }
      if (route === "POST /__test/fill-works") {
        await accounts.fillWorks(Number(await request.text()));
        return done();
      }
      if (route === "POST /__test/empty") {
        await accounts.empty();
        return done();
      }
      return new Response("no such door\n", { status: 404 });
    }
    const id = /^POST \/(?:admin\/)?works\/([0-9a-f]{32})\/(?:approve|list|return|submit|withdraw|takedown)$/.exec(route)?.[1];
    if (id && transitioning) return new Response(null, { status: 409 });
    if (id) active.set(id, (active.get(id) ?? 0) + 1);
    try {
      return await worker.fetch(request as never, laid, {
        waitUntil(promise) {
          waiting.add(promise);
          ctx.waitUntil(promise.finally(() => { waiting.delete(promise); }));
        },
      });
    } finally {
      if (id) {
        const left = active.get(id)! - 1;
        if (left === 0) active.delete(id);
        else active.set(id, left);
      }
    }
  },
} satisfies ExportedHandler<Env>;
