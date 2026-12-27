// The Worker (ADR-0023). So far: the API of a card proof (api.ts), the
// hourly CRL mirror (mirror.ts), and the proof log's Durable Object
// (proof-log.ts), which writes the records and keeps what the mirror tells it,
// the visitors' pages and the card proof page (visitor.ts), the app
// domain's two files, page and store badges (app-domain.ts), the admin (admin/), the
// object of the list of faces (faces.ts), and the one thing the designers'
// studio may ask (for-studio.ts), which no domain leads to.
import { CRL_CATCH_UP_MS, CRL_SOURCES, CRL_TIMEOUT_MS, CRL_TREE_TIMEOUT_MS, ISSUERS, now } from "#target";
import { admin, isAdminHost, isAdminPath, notOnThisDomain } from "./admin/index.ts";
import { patrolSource, runPatrol } from "./admin/face-patrol.ts";
import { clearLeftOver } from "./admin/feedback-store.ts";
import { api, isApiPath } from "./api.ts";
import { cardFacesOf } from "./card-faces.ts";
import { appDomain, isAppDomainHost } from "./app-domain.ts";
import { checkIssuerTable } from "./issuers.ts";
import { CONNECTION_LOG_PREFIX, OLDEST_KEY, isOverdue, oldestDay, oldestFile } from "./connection-log.ts";
import { COUNT_TOTALS_OLDEST_KEY, DAY_TOTALS_PREFIX, type TotalsProofLog, countTotals } from "./count-totals.ts";
import { COUNT_EVENTS_OLDEST_KEY, COUNT_EVENTS_PREFIX } from "./counts.ts";
import { displayStopsOf } from "./display-stops.ts";
import { FEEDBACK_OLDEST_KEY, FEEDBACK_OVERDUE_DAYS, FEEDBACK_PREFIX } from "./feedback.ts";
import { facesOf } from "./faces.ts";
import { noticeNewFeedback } from "./feedback-notice.ts";
import { type CrlMirror, crlMirrorInWorker } from "./mirror.ts";
import { pageDataOfProofLog } from "./page-data.ts";
import { proofLogOf } from "./proof-log.ts";
import { proofLogSettingsOf } from "./settings.ts";
import { chosenTreeBuilder } from "./crl-tree-builder.ts";
import { proofVerifierOf } from "./proof-container.ts";
import { verifierOf, verifierPathOf } from "./proof-verifier.ts";
import { checkVerifier } from "./verifier-check.ts";
import { KEEP_AWAKE_CRON } from "./verify.ts";
import { exportVerifierStats } from "./verifier-stats.ts";
import { type VisitorParts, visitor } from "./visitor.ts";

export { CardProofsSwitch } from "./card-proofs-switch.ts";
export { DisplayStops } from "./display-stops.ts";
export { Counts } from "./counts.ts";
export { FaceCatalog } from "./faces.ts";
export { ForStudio } from "./for-studio.ts";
export { ProofContainer } from "./proof-container.ts";
export { ProofLog } from "./proof-log.ts";
export { Starts } from "./starts.ts";
export { VerifierStats } from "./verifier-stats.ts";
export { WorkerCrlTree } from "./worker-crl-tree.ts";
export { WorkerVerifier } from "./worker-verifier.ts";

// A build whose issuer keys are not one G2 and one G3 key does not start.
checkIssuerTable(ISSUERS);

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    // The admin's domain (src/admin/) before anything else: on it there is nothing but the admin. On every other
    // domain, the app domain's included, the admin's paths are not there.
    if (isAdminHost(env, url.hostname)) return admin(request, env);
    if (isAdminPath(url.pathname)) return notOnThisDomain();
    // Then the app domain (src/app-domain.ts): on it there is no API and no page of the site.
    if (isAppDomainHost(env, url.hostname)) return appDomain(request, env, cardFacesOf(env));
    if (isApiPath(url.pathname)) return api(request, env, { verifier: verifierOf(env) }, (work) => ctx.waitUntil(work));
    // The only place that says where the pages read the proof log from (src/page-data.ts, `PageData`): its Durable Object;
    // and the faces of cards (src/card-faces.ts, `CardFaces`): the object of the list of faces and the data bucket.
    const parts: VisitorParts = { pageData: pageDataOfProofLog(env), faces: cardFacesOf(env) };
    return visitor(request, env, parts);
  },

  /**
   * Every minute (KEEP_AWAKE_CRON), nothing but the verifiers: the containers that are kept awake, if the
   * proofs go to them, and the check of the verifier in the Worker, if this version has not passed it.
   *
   * The hourly schedule (wrangler.jsonc, "triggers"): the date of the
   * connection log's oldest entry is published (connection-log.ts), the
   * date of the oldest file of counts (counts.ts), that of the earliest
   * day of the counts' totals (count-totals.ts), and that of the oldest
   * feedback (feedback.ts), after what is left of feedback that was deleted
   * (admin/feedback-store.ts), each by itself; the mail of new feedback
   * (feedback-notice.ts), by itself; then one
   * round of the CRL mirror, and then the counts' totals.
   */
  async scheduled(controller, env): Promise<void> {
    if (controller.cron === KEEP_AWAKE_CRON) {
      const checked = checkVerifier(env).catch((e: unknown) => {
        console.error(JSON.stringify({ event: "verifier_not_checked", error: e instanceof Error ? e.name : "unknown" }));
      });
      const perIssuer: string = env.VERIFIERS_KEPT_AWAKE;
      if (!/^[012]$/.test(perIssuer)) throw new Error("VERIFIERS_KEPT_AWAKE is not 0, 1 or 2");
      if (verifierPathOf(env) === "container") await proofVerifierOf(env).keepAwake(Number(perIssuer));
      await checked;
      return;
    }
    // First, and by itself: the mirror's trouble is not this file's, nor the other way round. If the bucket
    // cannot be listed or the file cannot be written, the file keeps its earlier time, which is what a check
    // from outside sees; here it is one line in the live log.
    const time = now();
    // Start expiry immediately, independently of the mirror or publishing.
    const patrol = runPatrol(patrolSource(env.DATA, facesOf(env)), env.CONNECTION_LOG, now).catch(() => {
      console.error(JSON.stringify({ event: "face_patrol_incomplete" }));
    });
    // A bucket that does not answer must not keep the mirror waiting: half a minute, then it is this hour's trouble.
    const inTime = async <T>(work: Promise<T>): Promise<T> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([work, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("no answer in 30 s")), 30_000)))]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    };
    const verifierStats = inTime(exportVerifierStats(env, time)).catch(() => {
      console.error(JSON.stringify({ event: "verifier_stats_not_exported" }));
    });
    try {
      await inTime(proofLogOf(env).maintainFileCache());
    } catch (e) {
      console.error(JSON.stringify({ event: "proof_log_cache_not_maintained", error: e instanceof Error ? e.name : "unknown" }));
    }
    // Retry picture moves and update the cache metadata of existing images.
    try {
      await inTime(facesOf(env).maintainPictures());
    } catch (e) {
      console.error(JSON.stringify({ event: "face_pictures_not_maintained", error: e instanceof Error ? e.name : "unknown" }));
    }
    // Seed the current file on the first hourly run, even when no owner has set a preference.
    try {
      await inTime(displayStopsOf(env).ensureOwnerSettingsPublished());
    } catch (e) {
      console.error(JSON.stringify({ event: "owner_settings_not_published", error: e instanceof Error ? e.name : "unknown" }));
    }
    /**
     * Publishes the date of the oldest object under one prefix of the bucket that is not public, as the file
     * `key` of the public data. With `overdue`, a date older than any should be (the bucket's lifecycle rule
     * is not deleting; `days` for what is kept longer than 31) is said in the live log too; whoever checks
     * from outside reads the same from the file. By itself: one's trouble is not the others'.
     */
    const publishOldest = async (prefix: string, key: string, event: string, overdue: boolean, days?: number): Promise<void> => {
      try {
        const oldest = await inTime(oldestDay(env.CONNECTION_LOG, prefix));
        await inTime(env.DATA.put(key, oldestFile(time, oldest), { httpMetadata: { cacheControl: "public, max-age=60", contentType: "application/json" } }));
        if (overdue && isOverdue(oldest, time, days)) console.error(JSON.stringify({ event: `${event}_overdue`, oldest }));
      } catch (e) {
        console.error(JSON.stringify({ event: `${event}_oldest_not_published`, error: e instanceof Error ? e.name : "unknown" }));
      }
    };
    await publishOldest(CONNECTION_LOG_PREFIX, OLDEST_KEY, "connection_log", true);
    // The counts (counts.ts) are in the same bucket under their own prefix, with the same 31 days: the same file, the same bound.
    await publishOldest(COUNT_EVENTS_PREFIX, COUNT_EVENTS_OLDEST_KEY, "count_events", true);
    // The counts' totals are kept for good (count-totals.ts): the earliest day's must stay, and whoever checks from
    // outside sees its date move if a rule deleted it. No bound.
    await publishOldest(DAY_TOTALS_PREFIX, COUNT_TOTALS_OLDEST_KEY, "count_totals", false);
    // Feedback is in the same bucket under its own prefix, kept 90 days (feedback.ts): the same file, a bound of its own.
    // First what is left of feedback the lifecycle rule deleted (admin/feedback-store.ts): a state object written after
    // its feedback is younger than it, and would hold the oldest date back until the rule deleted that too.
    try {
      await inTime(clearLeftOver(env.CONNECTION_LOG));
    } catch (e) {
      console.error(JSON.stringify({ event: "feedback_left_over_not_cleared", error: e instanceof Error ? e.name : "unknown" }));
    }
    await publishOldest(FEEDBACK_PREFIX, FEEDBACK_OLDEST_KEY, "feedback", true, FEEDBACK_OVERDUE_DAYS);
    // The mail of new feedback (feedback-notice.ts), by itself: a mail that is not sent is one line, and not tried again.
    try {
      await inTime(noticeNewFeedback(env, time));
    } catch (e) {
      console.error(JSON.stringify({ event: "feedback_notice_not_sent", error: e instanceof Error ? e.name : "unknown" }));
    }

    // The mirror's trouble does not keep the totals from being made: it is thrown after them.
    let mirrorFailed: { error: unknown } | null = null;
    try {
      await mirrorRound(env);
    } catch (error) {
      mirrorFailed = { error };
    }
    // The counts' totals (count-totals.ts), after the mirror: the mirror's round counts its time from its start.
    try {
      // The settings are read where everything reads them, before the object is asked (settings.ts).
      proofLogSettingsOf(env);
      const proofLog = proofLogOf(env);
      const asked: TotalsProofLog = {
        knownShortIds: (ids, through) => proofLog.totalsKnownShortIds(ids, through),
        shortIdsThrough: (through) => proofLog.totalsShortIdsThrough(through),
        scopedIdsOf: (seqs) => proofLog.totalsScopedIds(seqs),
      };
      await countTotals(env.CONNECTION_LOG, asked, now());
    } catch (e) {
      console.error(JSON.stringify({ event: "count_totals_not_made", error: e instanceof Error ? e.name : "unknown" }));
    }
    await Promise.all([patrol, verifierStats]);
    if (mirrorFailed !== null) throw mirrorFailed.error;
  },
} satisfies ExportedHandler<Env>;

/** One round of the CRL mirror, with its lines in the live log. Throws if it failed, after everything that could be done was done. */
async function mirrorRound(env: Env): Promise<void> {
  // The only place that says which mirror it is (src/mirror.ts, `CrlMirror`).
  const mirror: CrlMirror = crlMirrorInWorker({
    sources: CRL_SOURCES,
    bucket: env.DATA,
    timeoutMs: CRL_TIMEOUT_MS,
    catchUpMs: CRL_CATCH_UP_MS,
    issuers: ISSUERS,
    buildTree: chosenTreeBuilder(env, CRL_TREE_TIMEOUT_MS),
    beginTree: async (issuer, candidate) => {
      proofLogSettingsOf(env);
      await proofLogOf(env).beginCrlTree(issuer, candidate);
    },
    tell: async () => {
      // The settings are read where everything reads them, before the
      // object is asked: with settings that do not fit each other nothing
      // is told (settings.ts).
      proofLogSettingsOf(env);
      await proofLogOf(env).syncCrlArchive();
    },
  });
  const round = await mirror.round();
  const at = now().toISOString();
  // One line per source, one per file that was read and one per patch, in the live log only: nothing here is kept.
  for (const r of round.sources) console.log(JSON.stringify({ event: "crl_mirror", at, ...r }));
  for (const f of round.files) {
    if (f.result === "failed") console.log(JSON.stringify({ event: "crl_index", at, ...f }));
    else {
      const { issuer, crlNumber, crlDate, sha256, root } = f.line;
      console.log(JSON.stringify({ event: "crl_index", at, result: f.result, sha256, issuer, crl_number: crlNumber, crl_date: crlDate, root, entries: f.entries, keys: f.keys, read_ms: f.readMs, tree_ms: f.treeMs }));
    }
  }
  for (const p of round.patches) console.log(JSON.stringify({ event: "crl_patch", at, ...p }));
  // Thrown after everything that could be done was done, so that the run shows as failed.
  if (round.errors.length > 0) throw new Error(`CRL mirror: ${round.errors.join("; ")}`);
}
