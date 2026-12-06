import { now, threadsManageReplyUrl, threadsRepliesUrl, THREADS_REFRESH_URL } from "#target";
import { byBytes, sha256Hex } from "iamreal-protocol/bytes.ts";
import type { OwnerReply } from "./display-stops.ts";
import { type FeedbackNotice, feedbackNoticeProblem } from "./feedback-notice-setting.ts";
import { applyOwnerReply, compareReplyIds, readOwnerReply } from "./owner-replies.ts";
import { type ProofLogSettings, proofLogSettingsOf } from "./settings.ts";

export const OWNER_REPLY_CRON = "*/5 * * * *";
const POLL_OBJECT = "threads-owner-reply-poller";
const POLL_STATE = "threads-owner-poll";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const REFRESH_AHEAD = 30 * DAY;
const EXPIRING = 7 * DAY;
const READ_FAILURES_TO_REPORT = 3;
const THREADS_ID = /^\d{1,32}$/;
const TOKEN = /^[A-Za-z0-9._~+/=-]+$/;
const FIELDS = "id,username,text,timestamp";

interface Credential {
  readonly token: string;
  readonly expiresAt: number;
}

export interface OwnerReplyPollSettings {
  readonly posts: readonly string[];
  readonly seed: Credential;
  readonly logName: string;
  readonly logKind: ProofLogSettings["kind"];
  readonly hideReplies: "none" | "applied" | "all";
}

const PROBLEMS = {
  refresh_failed: "Threads 權杖換新失敗。",
  token_expiring: "Threads 權杖將到期或已到期。",
  read_failed: "連續讀取回覆失敗。",
  apply_failed: "套用回覆失敗。",
} as const;
type Problem = keyof typeof PROBLEMS;

interface PollState {
  readonly seedFingerprint: string;
  refreshed?: Credential;
  attemptedRefreshAt?: number;
  refreshFailed?: boolean;
  readFailures: number;
  lastReport: Partial<Record<Problem, number>>;
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function readSeed(secret: string): Credential {
  const value = asObject(JSON.parse(secret));
  const token = value?.access_token;
  const expiresAt = typeof value?.expires_at === "string" ? Date.parse(value.expires_at) : NaN;
  if (typeof token !== "string" || !TOKEN.test(token) || !Number.isFinite(expiresAt)) throw new Error("Invalid seed credential");
  return { token, expiresAt };
}

async function threadsRequest(url: URL, signal: AbortSignal, token?: string, method = "GET"): Promise<Record<string, unknown>> {
  const headers = new Headers({ Accept: "application/json", "User-Agent": "Mozilla/5.0" });
  if (token !== undefined) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(url, {
    method,
    headers,
    redirect: "manual",
    signal,
  });
  const body = response.ok ? asObject(await response.json()) : undefined;
  if (body === undefined || body.error !== undefined) throw new Error("Threads request did not succeed");
  return body;
}

async function refreshToken(token: string, time: number): Promise<Credential> {
  const url = new URL(THREADS_REFRESH_URL);
  url.searchParams.set("grant_type", "th_refresh_token");
  url.searchParams.set("access_token", token);
  const { access_token, expires_in } = await threadsRequest(url, AbortSignal.timeout(15_000));
  if (typeof access_token !== "string" || !TOKEN.test(access_token) ||
      typeof expires_in !== "number" || !Number.isSafeInteger(expires_in) || expires_in <= 0 ||
      !Number.isSafeInteger(time + expires_in * 1000)) throw new Error("Invalid refresh response");
  return { token: access_token, expiresAt: time + expires_in * 1000 };
}

interface ReceivedReply {
  readonly id: string;
  readonly hidden: boolean;
  readonly reply: OwnerReply | null;
}

async function readReplies(settings: OwnerReplyPollSettings, token: string, signal: AbortSignal): Promise<ReceivedReply[]> {
  const replies = new Map<string, ReceivedReply>();
  for (const post of settings.posts) {
    const url = new URL(threadsRepliesUrl(post));
    url.searchParams.set("fields", settings.hideReplies === "none" ? FIELDS : FIELDS + ",hide_status");
    const cursors = new Set<string>();
    for (;;) {
      const { data, paging } = await threadsRequest(url, signal, token);
      if (!Array.isArray(data)) throw new Error("Invalid replies response");
      for (const value of data) {
        const { id, username, text, timestamp, hide_status } = asObject(value) ?? {};
        if (typeof id !== "string" || !THREADS_ID.test(id) || replies.has(id)) continue;
        const reply = typeof username === "string" && typeof text === "string" && typeof timestamp === "string"
          ? readOwnerReply(username, text, id, timestamp) : null;
        replies.set(id, { id, hidden: hide_status === "HIDDEN", reply });
      }
      const page = asObject(paging);
      if (!page?.next) break;
      // Rebuild the request on the configured endpoint. Only the cursor comes from the response.
      const after = asObject(page.cursors)?.after;
      if (typeof after !== "string" || after.length === 0 || cursors.has(after)) throw new Error("Invalid replies cursor");
      cursors.add(after);
      url.searchParams.set("after", after);
    }
  }
  return [...replies.values()].sort((a, b) => byBytes(a.reply?.time ?? "", b.reply?.time ?? "") || compareReplyIds(a.id, b.id));
}

async function hideReply(id: string, token: string, signal: AbortSignal): Promise<void> {
  const url = new URL(threadsManageReplyUrl(id));
  url.searchParams.set("hide", "true");
  const { success } = await threadsRequest(url, AbortSignal.any([signal, AbortSignal.timeout(15_000)]), token, "POST");
  if (success !== true) throw new Error("Reply was not hidden");
}

/** Runs serially in the poller's own DisplayStops instance. Applying a reply calls the instance that owns the settings. */
export async function pollOwnerReplies(env: Env, storage: DurableObjectStorage, settings: OwnerReplyPollSettings, time: number): Promise<Problem[]> {
  const seedFingerprint = await sha256Hex(new TextEncoder().encode(settings.seed.token));
  const stored = await storage.get<PollState>(POLL_STATE);
  const state: PollState = stored?.seedFingerprint === seedFingerprint
    ? stored : { seedFingerprint, readFailures: 0, lastReport: {} };
  let credential = state.refreshed ?? settings.seed;
  const remaining = credential.expiresAt - time;
  if (remaining > 0 && remaining <= REFRESH_AHEAD &&
      (state.attemptedRefreshAt === undefined || time - state.attemptedRefreshAt >= HOUR)) {
    state.attemptedRefreshAt = time;
    try {
      credential = await refreshToken(credential.token, time);
      state.refreshed = credential;
      state.refreshFailed = false;
    } catch {
      state.refreshFailed = true;
    }
    // Keep a renewed token even if a later page or state change fails.
    await storage.put(POLL_STATE, state);
  }
  const problems: Problem[] = [];
  if (state.refreshFailed) problems.push("refresh_failed");
  if (credential.expiresAt - time < EXPIRING) problems.push("token_expiring");

  let replies: ReceivedReply[] | undefined;
  const signal = AbortSignal.timeout(4 * 60_000);
  if (credential.expiresAt > time) {
    try {
      replies = await readReplies(settings, credential.token, signal);
      state.readFailures = 0;
    } catch {
      state.readFailures = Math.min(state.readFailures + 1, READ_FAILURES_TO_REPORT);
      if (state.readFailures === READ_FAILURES_TO_REPORT) problems.push("read_failed");
    }
  }
  if (replies !== undefined) {
    // A failed page or write must not let a newer reply advance the progress.
    const replyEnv = { ...env, PROOF_LOG_OBJECT_NAME: settings.logName, PROOF_LOG_KIND: settings.logKind };
    let hideFailures = 0;
    for (const { id, hidden, reply } of replies) {
      let result: Awaited<ReturnType<typeof applyOwnerReply>> = "invalid";
      try {
        if (reply !== null) result = await applyOwnerReply(replyEnv, reply.username, reply.text, reply.id, reply.time);
      } catch {
        result = "not_written";
      }
      const applied = result === "changed" || result === "already_applied";
      if (!hidden && (settings.hideReplies === "all" || (settings.hideReplies === "applied" && applied))) {
        try {
          await hideReply(id, credential.token, signal);
        } catch {
          // A later poll sees the reply again, even if the request succeeded but the response was lost.
          hideFailures++;
        }
      }
      if (result === "not_written") {
        problems.push("apply_failed");
        break;
      }
    }
    if (hideFailures > 0) console.error(JSON.stringify({ event: "threads_owner_reply_hide_failed", count: hideFailures }));
  }

  const due = problems.filter((problem) => time - (state.lastReport[problem] ?? -Infinity) >= HOUR);
  state.lastReport = Object.fromEntries(problems.map((problem) => [problem, due.includes(problem) ? time : state.lastReport[problem]]));
  await storage.put(POLL_STATE, state);
  return due;
}

export async function runOwnerReplySchedule(env: Env): Promise<void> {
  const { THREADS_OWNER_POST_IDS: postIds, THREADS_OWNER_TOKEN: secret, THREADS_OWNER_HIDE_REPLIES: hide = "all" } = env as Env & {
    THREADS_OWNER_POST_IDS?: string;
    THREADS_OWNER_TOKEN?: string;
    THREADS_OWNER_HIDE_REPLIES?: string;
  };
  if (!postIds?.trim() || !secret?.trim()) return;
  try {
    const posts = [...new Set(postIds.split(",").map((post) => post.trim()))];
    if (!posts.every((post) => THREADS_ID.test(post))) throw new Error("Invalid post IDs");
    if (hide !== "none" && hide !== "applied" && hide !== "all") throw new Error("Invalid hide setting");
    const seed = readSeed(secret);
    const { kind } = proofLogSettingsOf(env);
    const settings: OwnerReplyPollSettings = {
      posts, seed, logName: env.PROOF_LOG_OBJECT_NAME, logKind: kind, hideReplies: hide,
    };
    const problems = await env.DISPLAY_STOPS.getByName(POLL_OBJECT).pollReplies(settings, now().getTime());
    if (problems.length === 0) return;
    console.error(JSON.stringify({ event: "threads_owner_reply_poll", problems }));
    if (feedbackNoticeProblem(env.FEEDBACK_NOTICE) === null && env.FEEDBACK_MAIL !== undefined) {
      const { to, from } = env.FEEDBACK_NOTICE as FeedbackNotice;
      const site = kind === "production" ? "正式網站" : "測試網站";
      await env.FEEDBACK_MAIL.send({ to, from, subject: `${site}的 Threads 回覆排程需要檢查`, text: problems.map((problem) => PROBLEMS[problem]).join("\n") });
    }
  } catch {
    // A request or its error may contain credentials, cursors or reply data.
    console.error(JSON.stringify({ event: "threads_owner_reply_schedule_failed" }));
  }
}
