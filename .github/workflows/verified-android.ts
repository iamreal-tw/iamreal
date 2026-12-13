// Select Android evidence for ONE serialized main candidate (#1600).
// verified-commit.sh android owns provenance, pagination and the complete
// job/step checklist at S (#1599). Never read a run conclusion in its place.
import { execFileSync } from "node:child_process";

const nativeStates = ["success", "failure", "unknown", "superseded", "in_progress"] as const;
const supplementStates = ["success", "failure", "unknown", "none", "in_progress"] as const;

interface Request { sha: string; main: string; version: number }
interface Source { run_id: number; attempt: number; url: string }
interface Verdict {
  sha: string;
  version: number;
  state: typeof nativeStates[number];
  reason: string;
  sources: Source[];
  replacement?: Source & { sha: string };
  supplement: { state: typeof supplementStates[number]; sources: Source[] };
}

const sha = (value: unknown) => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const source = (s: Source) => positive(s.run_id) && positive(s.attempt) &&
  s.url === `https://github.com/iamreal-tw/iamreal/actions/runs/${s.run_id}/attempts/${s.attempt}`;

function matches(request: Request, value: unknown): value is Verdict {
  if (!value || typeof value !== "object") return false;
  // The android response can omit the full-query envelope. Never use a
  // round's sources as Android's, even if its candidate happens to match.
  if ("workflows" in value || "base" in value || "cold_rebuild" in value) return false;
  if ("query" in value || "main" in value) {
    if (!("query" in value) || value.query !== "android") return false;
    if (!("main" in value) || value.main !== request.main) return false;
  }
  const v = value as Verdict;
  return v.sha === request.sha && v.version === request.version && typeof v.reason === "string" && v.reason.length > 0 &&
    nativeStates.includes(v.state) && supplementStates.includes(v.supplement?.state) &&
    Array.isArray(v.sources) && v.sources.every(source) &&
    Array.isArray(v.supplement.sources) && v.supplement.sources.every(source) &&
    (v.supplement.state === "unknown" || v.supplement.sources.length === (v.supplement.state === "none" ? 0 : 1));
}

function supplementEvidenceKey(v: Verdict) {
  if (v.state === "superseded" && v.sources.length === 1 && v.replacement && source(v.replacement) &&
      sha(v.replacement.sha) && v.replacement.sha !== v.sha && v.replacement.run_id !== v.sources[0]!.run_id) {
    return `replaced:${v.sources[0]!.url}:${v.replacement.url}:${v.replacement.sha}`;
  }
  if (v.state === "unknown" && v.reason === "no_native_run" && !v.sources.length) return "absent";
  return undefined;
}

export async function decideAndroid(request: Request, read: (request: Request) => unknown,
  { reconcile = false, polls = 61, interval = 60_000 } = {}) {
  const scope = { query: "android", sha: request.sha, main: request.main, version: request.version };
  const stop = (reason: string, evidence?: Verdict) => ({
    ...scope, action: "stop" as const, reason, evidence,
    state: evidence?.state === "failure" || evidence?.supplement.state === "failure" ? "failure" : "unknown",
  });
  // Only the full verifier can supply the round's top-level sources.
  const use = (evidence: Verdict, source: "push" | "supplement") => {
    const sources = source === "push" ? evidence.sources : evidence.supplement.sources;
    return {
      ...scope, action: "use" as const, source, evidence,
      workflows: { "android-flow.yml": { state: "success", reason: "complete", sources } },
    };
  };
  if (!sha(request.sha) || !sha(request.main) || !positive(request.version)) return stop("invalid_request");
  let confirmation: string | undefined;
  let previous: Verdict | undefined;
  try {
    for (let i = 0; i < polls; i++) {
      const v = read(request);
      if (!matches(request, v)) return stop("invalid_response");
      const extra = v.supplement;
      // A native run can acquire a new complete attempt. A supplement must
      // remain the same run AND attempt (both pinned in its validated URL).
      if (previous?.sources.some((old) => !v.sources.some((s) => s.run_id === old.run_id && s.attempt >= old.attempt)) ||
          previous?.supplement.sources.some((old) => old.url !== extra.sources[0]?.url)) return stop("missing_run");
      previous = v;
      if (v.state === "failure") return stop(v.reason, v);
      if (extra.state === "unknown") return stop("supplement_unknown", v);
      if (extra.state === "failure") return stop("supplement_failed", v);
      const evidence = supplementEvidenceKey(v);
      const passed = v.state === "success" && v.sources.length > 0;
      if (passed && extra.state !== "in_progress") return use(v, "push");
      if (evidence && extra.state === "success") return use(v, "supplement");
      if ((v.state === "in_progress" && v.sources.length) || ((passed || evidence) && extra.state === "in_progress")) {
        confirmation = undefined;
        if (i + 1 < polls) await new Promise((resolve) => setTimeout(resolve, interval));
        continue;
      }
      if (!evidence || extra.state !== "none" || (evidence === "absent" && !reconcile)) return stop(v.reason, v);
      if (confirmation) {
        if (confirmation !== evidence) return stop("conflicting_evidence");
        return { ...scope, action: "supplement" as const, state: "unknown", reason: v.reason, evidence: v };
      }
      confirmation = evidence;
    }
    return stop("timeout", previous);
  } catch {
    return stop("query_failed");
  }
}

if (import.meta.main) {
  const [candidate = "", main = "", version, ...flags] = process.argv.slice(2);
  if (flags.length > 1 || (flags.length === 1 && flags[0] !== "--reconcile")) {
    throw new Error("usage: verified-android.ts SHA MAIN VERSION [--reconcile]");
  }
  const result = await decideAndroid({ sha: candidate, main, version: Number(version) }, (input) =>
    JSON.parse(execFileSync("bash", [".github/workflows/verified-commit.sh", "android"], {
      encoding: "utf8", input: JSON.stringify(input) + "\n", timeout: 60_000,
    })), { reconcile: flags.length === 1 });
  console.log(JSON.stringify(result));
  if (result.action === "stop") process.exitCode = 1;
}
