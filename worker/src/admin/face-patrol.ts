// ADR-0043: only the public picture and the two public names cross the
// service boundary. A licence kind alone does not identify the terms in force.
import { hexOf } from "iamreal-protocol/bytes.ts";
import { FACES_KEY, faceKey, facesOfLines, isFaceCode, seriesOfLines } from "../face-list.ts";
import { taiwanDate } from "./time.ts";
import { patrolService, type PatrolService, type Submission } from "./patrol-service.ts";

interface PublicFiles {
  get(key: string): Promise<{ text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> } | null>;
}

type Condition = Headers | { etagMatches: string };

interface Store {
  get(key: string): Promise<{ etag: string; text(): Promise<string> } | null>;
  put(key: string, text: string, options: { onlyIf: Condition }): Promise<unknown>;
}

const KEY = "admin/face-patrol.json";
interface Concern {
  parts: readonly (keyof Submission | "terms")[];
  created: number;
  result: "dismissed" | "handled" | null;
}

interface Progress {
  day: string;
  checked: Record<string, { version: string; failedOn?: string; concern?: Concern }>;
}

const LIFETIME = 90 * 86_400_000;
// Leave two spare hourly runs for a late start or a failed sweep.
const SWEEP_AHEAD = 3 * 3_600_000;

interface Snapshot {
  state: Progress;
  onlyIf: Condition;
}

function dropExpired(state: Progress, cutoff: number) {
  let changed = false;
  for (const item of Object.values(state.checked)) {
    if (item.concern && Number.isSafeInteger(item.concern.created) && item.concern.created <= cutoff) {
      delete item.concern;
      changed = true;
    }
  }
  return changed;
}

// A single conditional write keeps a decision and its original deadline
// together. Concurrent jobs cannot overwrite a decision or revive a case.
async function save(store: Store, { state, onlyIf }: Snapshot) {
  return await store.put(KEY, JSON.stringify(state), { onlyIf }) !== null;
}

async function load(store: Store): Promise<Snapshot> {
  const file = await store.get(KEY);
  const state: Progress = file ? JSON.parse(await file.text()) : { day: "", checked: {} };
  return { state, onlyIf: file ? { etagMatches: file.etag } : new Headers({ "If-None-Match": "*" }) };
}

async function loadAndPurge(store: Store, now: () => Date, ahead = 0): Promise<Snapshot> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const snapshot = await load(store);
    const { state } = snapshot;
    if (!dropExpired(state, now().getTime() + ahead - LIFETIME)) return snapshot;
    // Reload after either success or a concurrent write. Both change the ETag.
    await save(store, snapshot);
  }
  throw new Error("patrol cleanup incomplete");
}

async function listed(data: PublicFiles) {
  const text = await (await data.get(FACES_KEY))?.text() ?? "";
  const series = new Map(seriesOfLines(text).map(s => [s.code, s.name]));
  // Timestamps can tie. Index just the positions in the append-only file;
  // face-list.ts still decides membership and which names are current.
  const listing = new Map<string, number>();
  const edits = new Map<string, { name: string; series: string | null; line: number }>();
  const renames = new Map<string, { name: string; line: number }>();
  // The time of each line, by its number: a version is as old as the latest of its lines.
  const times: string[] = [];
  text.split("\n").forEach((raw, i) => {
    if (!raw) return;
    const { action, code, name, series = null, time } = JSON.parse(raw);
    times[i + 1] = time;
    if (action === "list") {
      // An uncertain append can repeat a list line without a withdrawal.
      if (!listing.has(code)) listing.set(code, i + 1);
      if (!edits.has(code)) edits.set(code, { name, series, line: 0 });
    } else if (action === "unlist") {
      listing.delete(code);
    } else if (action === "update") {
      const last = edits.get(code);
      if (last?.name !== name || last?.series !== series) edits.set(code, { name, series, line: i + 1 });
    } else if (action === "series" && renames.get(code)?.name !== name) {
      renames.set(code, { name, line: i + 1 });
    }
  });
  return facesOfLines(text, false).filter(f => f.unlistedAt === null).map(f => {
    const line = listing.get(f.code)!;
    const lines = [line, edits.get(f.code)!.line, f.series === null ? 0 : renames.get(f.series)!.line];
    const version = lines.join("-");
    // When this version went up: the listing, or a later rename of the work or its series.
    const since = times[Math.max(...lines)]!;
    return { code: f.code, version, line, sha256: f.sha256, name: f.name, series: f.series === null ? null : series.get(f.series)!, since };
  });
}

type Work = Awaited<ReturnType<typeof listed>>[number];

async function current(data: PublicFiles, { code, version }: Pick<Work, "code" | "version">) {
  return (await listed(data)).some(w => w.code === code && w.version === version);
}

async function check(data: PublicFiles, work: Work, service: PatrolService): Promise<Concern["parts"] | null> {
  if (!service.authorized(work.code, work.line)) return ["terms"];
  if (!/^[0-9a-f]{64}$/.test(work.sha256)) throw new Error("invalid picture key");
  const image = await (await data.get(faceKey(work.sha256)))?.arrayBuffer();
  if (!image || hexOf(new Uint8Array(await crypto.subtle.digest("SHA-256", image))) !== work.sha256) throw new Error("missing or incorrect picture");
  if (!await current(data, work)) return null;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("patrol timeout"));
      }, 10_000);
    });
    const input = { image: new Uint8Array(image), name: work.name, series: work.series };
    const parts = await Promise.race([service.inspect(input, controller.signal), timeout]);
    if (!Array.isArray(parts) || parts.some(p => p !== "image" && p !== "name" && p !== "series")) throw new Error("invalid patrol reply");
    return [...new Set(parts)];
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

// A maintainer may have closed a different case during the request. Merge
// only this work into the latest snapshot, without repeating the request.
async function recordCheck(store: Store, now: () => Date, snapshot: Snapshot, code: string, result: Progress["checked"][string]) {
  const before = snapshot.state.checked[code];
  for (let attempt = 0; attempt < 4; attempt++) {
    const latest = snapshot.state.checked[code];
    if (latest?.version !== before?.version || latest?.failedOn !== before?.failedOn) return snapshot;
    snapshot.state.checked[code] = result;
    const saved = await save(store, snapshot);
    snapshot = await loadAndPurge(store, now);
    if (saved) return snapshot;
  }
  throw new Error("patrol progress not saved");
}

export async function runPatrol(data: PublicFiles, store: Store, now: () => Date, service: PatrolService | null = patrolService) {
  // Clean up even with the provider disabled or today's round finished.
  let snapshot = await loadAndPurge(store, now, SWEEP_AHEAD);
  const day = taiwanDate(now().getTime());
  if (!service || snapshot.state.day === day) return;
  for (const work of await listed(data)) {
    if (!isFaceCode(work.code)) continue;
    const previous = snapshot.state.checked[work.code];
    if (previous?.version === work.version && (!previous.failedOn || previous.failedOn === day)) continue;
    let parts;
    try {
      parts = await check(data, work, service);
      if (!parts || !await current(data, work)) continue;
    } catch {
      // Leave this version outstanding for tomorrow. Never log a provider
      // response (even an error), and let the rest of the round proceed.
      parts = null;
    }
    const concern = parts?.length ? { parts, created: now().getTime(), result: null } : undefined;
    snapshot = await recordCheck(store, now, snapshot, work.code, { version: work.version, concern, failedOn: parts ? undefined : day });
  }
  snapshot.state.day = day;
  await save(store, snapshot);
}

// Do not interpret damaged progress as a completed round with no concerns.
// Validate the fields used for queue membership, expiry and resolution.
function checkQueueState({ checked }: Progress) {
  if (!checked || typeof checked !== "object" || Array.isArray(checked)) throw new Error("invalid patrol progress");
  for (const { version, concern } of Object.values(checked)) {
    if (typeof version !== "string" || !/^[1-9][0-9]*-[0-9]+-[0-9]+$/.test(version)) throw new Error("invalid patrol version");
    if (concern === undefined) continue;
    if (!Number.isSafeInteger(concern.created) || !Array.isArray(concern.parts) || !concern.parts.length ||
        (concern.result !== null && concern.result !== "dismissed" && concern.result !== "handled")) {
      throw new Error("invalid patrol concern");
    }
  }
}

async function currentCases(data: PublicFiles, state: Progress) {
  if (!Object.values(state.checked).some(item => item.concern)) return [];
  const works = await listed(data);
  return works.flatMap(work => {
    const checked = state.checked[work.code];
    if (checked?.version !== work.version || !checked.concern) return [];
    return [{ ...work, ...checked.concern, expires: checked.concern.created + LIFETIME }];
  });
}

export async function patrolQueue(data: PublicFiles, store: Store, now: () => Date) {
  const { state } = await loadAndPurge(store, now);
  checkQueueState(state);
  return currentCases(data, state);
}

export function unresolvedCount(cases: readonly Concern[]): number {
  return cases.filter(c => c.result === null).length;
}

// A sidebar or feedback read must not write patrol progress or contact the provider.
export async function readPatrolCases(data: PublicFiles, store: Store, now: () => Date) {
  const { state } = await load(store);
  checkQueueState(state);
  dropExpired(state, now().getTime() - LIFETIME);
  return currentCases(data, state);
}

export async function pendingPatrolCount(data: PublicFiles, store: Store, now: () => Date) {
  return unresolvedCount(await readPatrolCases(data, store, now));
}

/** What became of a decision: recorded, or not because the case was closed already, its listing changed or was withdrawn, or it expired. */
export type Resolution = "saved" | "closed" | "changed" | "expired";

export async function resolveConcern(data: PublicFiles, store: Store, now: () => Date, code: string, version: string, result: "dismissed" | "handled"): Promise<Resolution> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const snapshot = await loadAndPurge(store, now);
    const checked = snapshot.state.checked[code];
    if (!await current(data, { code, version }) || checked?.version !== version) return "changed";
    if (!checked.concern || now().getTime() >= checked.concern.created + LIFETIME) return "expired";
    if (checked.concern.result !== null) return "closed";
    checked.concern.result = result;
    if (await save(store, snapshot)) return "saved";
  }
  throw new Error("patrol decision not saved");
}
