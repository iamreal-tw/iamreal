// The builds of the apps that holders may have (store-builds.json, next to
// this file), and which of them checks-old-apps.yml runs against the back end
// of the commit under test (#1771, README.md).
//
//   node --experimental-strip-types .github/old-apps/store-builds.ts plan [<commit>]
//   node --experimental-strip-types .github/old-apps/store-builds.ts record <run id> [--replace]
//
// plan: for each record, the verdict of the minimum app version
// (spec/min-app.md) of this commit's production site (worker/src/min-app.ts)
// for that build, today in Taiwan. A build the app goes on with (ok,
// ok_until) is to be run; a build it stops with (stop) is not: the app asks
// for an update before it reads the card, which is what the job expects of
// it. Writes android=<JSON> and ios=<JSON>, the builds to run, to
// $GITHUB_OUTPUT and says which and why in $GITHUB_STEP_SUMMARY (or on
// stdout). With a commit, that commit on both platforms instead of the file,
// for a run by hand.
//
// record: reads the run of upload-android.yml or upload-ios.yml with the gh
// CLI and adds the build it uploaded to store-builds.json: the platform, the
// build number (the run's number: iOS's build number, Android's versionCode
// with the production app's offset 0, android-version.sh) and the commit
// (the run's title, run-name of the workflow). --replace first removes the
// platform's earlier records.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_BUILD, minAppVerdict, type AppClient, type MinAppEntry } from "../../protocol/src/min-app.ts";
import { MIN_APP } from "../../worker/src/min-app.ts";

export type Platform = AppClient;
export const PLATFORMS: readonly Platform[] = ["android", "ios"];

/** A build holders may have: what was uploaded, from which commit, by which run. */
export interface StoreBuild {
  readonly platform: Platform;
  /** The store's build number: Android's versionCode, iOS's build number. */
  readonly build: number;
  /** The whole SHA of the commit of main the build was made from. */
  readonly commit: string;
  /** The run of upload-android.yml or upload-ios.yml that uploaded it. */
  readonly run: number;
}

/** A build to run: its store build number (null for a commit given by hand) and its commit. */
export interface Run {
  readonly build: number | null;
  readonly commit: string;
}

export interface Plan {
  readonly android: readonly Run[];
  readonly ios: readonly Run[];
  /** The records the minimum app version stops: the app asks for an update. */
  readonly stopped: readonly StoreBuild[];
}

const SHA = /^[0-9a-f]{40}$/;
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isBuild = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= MAX_BUILD;

/** The records of store-builds.json; throws on anything else. */
export function parseStoreBuilds(json: unknown): StoreBuild[] {
  if (!Array.isArray(json)) throw new Error("store-builds.json is not a list");
  const builds = json.map((r, i): StoreBuild => {
    const where = `store-builds.json, record ${i + 1}`;
    if (!isObject(r) || Object.keys(r).sort().join() !== "build,commit,platform,run") throw new Error(`${where}: not exactly platform, build, commit and run`);
    const { platform, build, commit, run } = r;
    if (!PLATFORMS.includes(platform as Platform)) throw new Error(`${where}: the platform is not android or ios`);
    if (!isBuild(build)) throw new Error(`${where}: the build is not a whole number from 1 to ${MAX_BUILD}`);
    if (typeof commit !== "string" || !SHA.test(commit)) throw new Error(`${where}: the commit is not a whole SHA in lowercase`);
    if (typeof run !== "number" || !Number.isSafeInteger(run) || run < 1) throw new Error(`${where}: the run is not a run's ID`);
    return { platform: platform as Platform, build, commit, run };
  });
  const keys = builds.map((b) => `${b.platform} ${b.build}`);
  if (new Set(keys).size !== keys.length) throw new Error("store-builds.json: a platform's build is there twice");
  return builds;
}

/** Which records to run, at `nowMs`, by the minimum app version `minApp`; or `commit` on both platforms. */
export function planOf(builds: readonly StoreBuild[], minApp: Readonly<Record<Platform, MinAppEntry | { build: number; from: string }>>, nowMs: number, commit?: string): Plan {
  if (commit !== undefined) return { android: [{ build: null, commit }], ios: [{ build: null, commit }], stopped: [] };
  const config = { min_app: minApp };
  const runs: Record<Platform, Run[]> = { android: [], ios: [] };
  const stopped: StoreBuild[] = [];
  for (const b of builds) {
    const verdict = minAppVerdict(config, b.platform, b.build, nowMs);
    if (verdict === null) throw new Error(`the minimum app version of ${b.platform} in worker/src/min-app.ts cannot be read`);
    if (verdict.kind === "stop") stopped.push(b);
    else runs[b.platform].push({ build: b.build, commit: b.commit });
  }
  return { ...runs, stopped };
}

/** What `gh api repos/<repo>/actions/runs/<id>` says of a run, the fields read here. */
export interface UploadRun {
  readonly path: unknown;
  readonly event: unknown;
  readonly head_branch: unknown;
  readonly status: unknown;
  readonly conclusion: unknown;
  readonly run_number: unknown;
  readonly id: unknown;
  readonly display_title: unknown;
}

const UPLOADS: Readonly<Record<string, Platform>> = {
  ".github/workflows/upload-android.yml": "android",
  ".github/workflows/upload-ios.yml": "ios",
};

/** The store build a finished production upload on main made; throws for any other run. */
export function recordOf(run: UploadRun): StoreBuild {
  const platform = typeof run.path === "string" ? UPLOADS[run.path] : undefined;
  if (platform === undefined) throw new Error(`the run is of ${String(run.path)}, not upload-android.yml or upload-ios.yml`);
  if (run.event !== "workflow_dispatch" || run.head_branch !== "main") throw new Error("the run was not started by hand on main");
  if (run.status !== "completed" || run.conclusion !== "success") throw new Error(`the run did not succeed: ${String(run.status)}, ${String(run.conclusion)}`);
  const title = typeof run.display_title === "string" ? new RegExp(`^upload-${platform} ([0-9a-f]{40})$`).exec(run.display_title) : null;
  if (title === null) throw new Error(`the run's title is not "upload-${platform} <commit>": ${String(run.display_title)} (a run from before #1771 has no commit in its title)`);
  if (!isBuild(run.run_number) || typeof run.id !== "number") throw new Error("the run has no number or ID");
  return { platform, build: run.run_number, commit: title[1]!, run: run.id };
}

/** `list` with `record` added; with `replace`, without the platform's earlier records. */
export function withRecord(list: readonly StoreBuild[], record: StoreBuild, replace: boolean): StoreBuild[] {
  const kept = replace ? list.filter((b) => b.platform !== record.platform) : [...list];
  if (kept.some((b) => b.platform === record.platform && b.build === record.build)) throw new Error(`${record.platform} build ${record.build} is already in store-builds.json`);
  return [...kept, record];
}

const FILE = join(import.meta.dirname, "store-builds.json");
const REPO = "iamreal-tw/iamreal";

function plan(commit: string | undefined): void {
  if (commit !== undefined && !SHA.test(commit)) throw new Error(`not a whole SHA in lowercase: ${commit}`);
  const builds = parseStoreBuilds(JSON.parse(readFileSync(FILE, "utf8")));
  const p = planOf(builds, MIN_APP.production, Date.now(), commit);
  const lines = [
    commit === undefined ? `${builds.length} store builds in .github/old-apps/store-builds.json` : `the commit ${commit}, given by hand, on both platforms`,
    ...PLATFORMS.flatMap((platform) => p[platform].map((r) => `- run: ${platform} ${r.build === null ? "(no store build)" : `build ${r.build}`}, ${r.commit}`)),
    ...p.stopped.map((b) => `- not run: ${b.platform} build ${b.build}, ${b.commit}: below the minimum app version ${MIN_APP.production[b.platform].build} from ${MIN_APP.production[b.platform].from} (worker/src/min-app.ts), so the app asks for an update before it reads the card`),
  ];
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, `${lines.join("\n")}\n`);
  console.log(lines.join("\n"));
  const output = process.env.GITHUB_OUTPUT;
  if (output) appendFileSync(output, `android=${JSON.stringify(p.android)}\nios=${JSON.stringify(p.ios)}\n`);
}

function record(id: string, replace: boolean): void {
  if (!/^[1-9][0-9]{0,15}$/.test(id)) throw new Error(`not a run's ID: ${id}`);
  const run = JSON.parse(execFileSync("gh", ["api", `repos/${REPO}/actions/runs/${id}`], { encoding: "utf8" })) as UploadRun;
  const next = withRecord(parseStoreBuilds(JSON.parse(readFileSync(FILE, "utf8"))), recordOf(run), replace);
  writeFileSync(FILE, `[\n${next.map((b) => `  ${JSON.stringify(b)}`).join(",\n")}${next.length ? "\n" : ""}]\n`);
  console.log(`store-builds.json: ${JSON.stringify(next.at(-1))}`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "plan" && args.length <= 1) plan(args[0] || undefined);
  else if (command === "record" && (args.length === 1 || (args.length === 2 && args[1] === "--replace"))) record(args[0]!, args.length === 2);
  else {
    console.error("usage: store-builds.ts plan [<commit>] | store-builds.ts record <run id> [--replace]");
    process.exit(2);
  }
}
