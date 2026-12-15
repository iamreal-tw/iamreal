// The page's entry point to the card proof engine. Everything a server could
// otherwise influence is fixed here: the proof log whose scope string the card
// signs, the issuer keys, the component's address and the data domain
// (target.ts), the fetch (same origin only; the CRL archive from the data
// domain), the clock, the one storage key.
// The screen (src/ui/) calls startEngine() once when the page opens, then
// createCardProof() with that engine for each card proof (ADR-0013).
import { type CardPage, type Config, type FaceList, type PauseReason, ServerError, chooseFace, dataOriginFetch, requestAccountDisplay, requestCardPage, requestConfig, requestFacePreview, requestFaces, sameOriginFetch } from "./api.ts";
import type { Card } from "./card/card.ts";
import { startTreeBuilder } from "./crl/wasm-tree.ts";
import type { Reason } from "iamreal-protocol/counts.ts";
import { type FlowCounts, cardProofCounts, endVisit, reasonOf } from "./counts.ts";
import { CardProofFlow, type Done, type FlowDeps, tooMany as tooManyOf } from "./flow.ts";
import { proofEngine } from "./prover/engine.ts";
import type { Prover } from "./prover/prover.ts";
import { KNOWN_PLATFORMS } from "./platforms.ts";
import { localStorageStore } from "./storage.ts";
import { DATA_ORIGIN, IDLE_LIMIT_MS, ISSUERS, PROOF_LOG, PROVING_KEY_ORIGIN } from "./target.ts";

export { PROOF_LOG };

/** Creates the page's single-threaded prover. */
export function startEngine(onTiming?: (step: string, ms: number) => void): Prover {
  return proofEngine({ fetch: sameOriginFetch, dataOrigin: PROVING_KEY_ORIGIN, onTiming });
}

let counts: FlowCounts | null = null;

/** Ends the tab's visit of the visitors' pages (counts.ts, endVisit): call it once, when the page opens. */
export function endVisitorsVisit(): void {
  let storage: Storage;
  try {
    storage = sessionStorage;
  } catch {
    return;
  }
  endVisit(storage);
}

/**
 * The counts of this page (src/counts.ts; ADR-0032): one for every card
 * proof made on it. `localStorage` is asked for each time it is used: a
 * browser that refuses it throws there, and the counts go on without it.
 */
export function pageCounts(): FlowCounts {
  return (counts ??= cardProofCounts({
    fetch: sameOriginFetch,
    storage: { getItem: (key) => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) },
    clock: () => Date.now(),
    random: (bytes) => crypto.getRandomValues(bytes as Uint8Array<ArrayBuffer>),
    userAgent: navigator.userAgent,
  }));
}

export function createCardProof(opts: {
  redactedChoice?: FlowDeps["redactedChoice"];
  card: Card;
  /** The page's one engine, from startEngine(). */
  prover: Prover;
  onBackgroundStop?: FlowDeps["onBackgroundStop"];
  onTiming?: FlowDeps["onTiming"];
  onIdle?: FlowDeps["onIdle"];
  onProgress?: FlowDeps["onProgress"];
  onKeyDownload?: FlowDeps["onKeyDownload"];
  /** What `config` answered when the card proof started (askToStart). */
  startConfig?: Config | null;
  /** The early-access code the cardholder typed (#1759), kept in memory only; null for none. */
  earlyAccessCode?: string | null;
}): CardProofFlow {
  return new CardProofFlow({
    redactedChoice: opts.redactedChoice,
    proofLog: PROOF_LOG,
    issuers: ISSUERS,
    knownPlatforms: KNOWN_PLATFORMS,
    fetch: sameOriginFetch,
    dataFetch: dataOriginFetch(DATA_ORIGIN),
    clock: () => Date.now(),
    store: localStorageStore(),
    card: opts.card,
    prover: opts.prover,
    startTreeBuilder: (signal) => startTreeBuilder(sameOriginFetch, signal),
    onBackgroundStop: opts.onBackgroundStop,
    onTiming: opts.onTiming,
    onIdle: opts.onIdle,
    onProgress: opts.onProgress,
    onKeyDownload: opts.onKeyDownload,
    idleMs: IDLE_LIMIT_MS,
    startConfig: opts.startConfig ?? null,
    earlyAccessCode: opts.earlyAccessCode ?? null,
    counts: pageCounts(),
  });
}

/**
 * The cardholder pressed the button that starts a card proof: `config` asked
 * with the mark of a start (`?start`, docs/api/card-proof.md), the one
 * request counted against the site-wide limit (ADR-0026). `turnedAway`
 * when the server turned it away as too many (429, or 503 `busy`): the
 * screen says so before a card is read, and the counts are told, as a
 * `retry` (step 1 stays, to be pressed again), with the reason the flow
 * would give the same answer (counts.ts, reasonOf).
 * The config, with its pause reason if stopped, for the card proof to fall back on (createCardProof's
 * startConfig); null when there was no answer or none that could be read:
 * the card proof goes on, and the reading asks again.
 */
export async function askToStart(): Promise<{ turnedAway: Reason } | Config | null> {
  try {
    return await requestConfig(sameOriginFetch, { start: true });
  } catch (e) {
    if (!tooManyOf(e)) return null;
    const { code, status } = e as ServerError;
    return { turnedAway: reasonOf({ code: "server", server: code, status }) };
  }
}

/**
 * What step 1 says before a card is read: why the maintainer stopped taking
 * card proofs (null when open), and whether a card proof needs an
 * early-access code (#1759). Null when the server did not answer or its
 * answer was not read: step 1 then goes on, and askToStart and step 2 ask
 * again (CardProofFlow.readCard).
 */
export async function beforeConfig(): Promise<{ pauseReason: PauseReason | null; earlyAccess: boolean } | null> {
  try {
    const { pauseReason, earlyAccess } = await requestConfig(sameOriginFetch);
    return { pauseReason, earlyAccess };
  } catch {
    return null;
  }
}

/**
 * The requests of the screens of faces, after a card proof (#687, #736):
 * the list, the card page's face, a preview, and choosing one with the
 * permit the card proof's answer gave (Done.facePermit). Nothing of them is
 * stored. A failure is the server's code (ServerError.code, `network` for
 * no answer), for the screen to show.
 */
export const cardFaces = {
  list: (): Promise<FaceList> => requestFaces(sameOriginFetch),
  cardPage: (shortId: string, ordinal: number | null): Promise<CardPage> => requestCardPage(sameOriginFetch, shortId, ordinal),
  preview: (shortId: string, face: string): Promise<Blob> => requestFacePreview(sameOriginFetch, shortId, face),
  choose: (d: Done, permit: string, face: string): Promise<string> => chooseFace(sameOriginFetch, { scopeString: d.record.scope_string, scopedId: d.scopedId, permit, face }),
};

export const accountDisplay = (account: string) => requestAccountDisplay(sameOriginFetch, account);

/** The server's code of a failure of the requests above, and its request ID; `network` for anything else. */
export const failureOf = (e: unknown): { code: string; requestId: string | null } => (e instanceof ServerError ? { code: e.code, requestId: e.requestId } : { code: "network", requestId: null });

export {
  CardProofFlow,
  FlowStop,
  NewDay,
  IDLE_MS,
  type Choice,
  type Consequence,
  type ConsequenceRow,
  type Stop,
  type CardRead,
  type CardStatus,
  type SlotStatus,
  type Done,
  type Phase,
  type Progress,
  tooMany,
} from "./flow.ts";
export type { RedactedChoice } from "./flow.ts";
export type { AcceptedKind, CardFace, CardPage, Config, FaceItem, FaceList, PauseReason, PlatformRow } from "./api.ts";
export type { Account } from "iamreal-protocol/declaration-code.ts";
export { CardError, type Card, type CardErrorCode } from "./card/card.ts";
export { KNOWN_PLATFORMS, SITE_DOMAIN, cardPath, handle, presentationOf } from "./platforms.ts";
export type { Prover, ThreadMode } from "./prover/prover.ts";
