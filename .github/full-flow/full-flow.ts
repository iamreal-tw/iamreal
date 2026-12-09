// Writes to GitHub whether the full card proof flow of both apps passed on
// the commit of main that is checked out, as that commit's status
// "full-flow" (#837). The two tests (android/test/card-proof.ts, ios/'s
// CardProofTests, each started by web/test/app-backend.ts) need a simulator,
// a local back end and bb. The iPhone's runs here, on the maintainer's
// computer, after the merge, on a schedule (README.md, next to this file:
// how it is installed, stopped and read). Android's runs on GitHub, on every
// push to main (.github/workflows/android-flow.yml, #911), and this reads
// what came of it; --local-android runs it here too, as before that
// workflow, for when GitHub's cannot be used.
// The four upload workflows stop unless the commit they upload has the
// status, success (.github/workflows/full-flow-commit.sh).
//
//   node --experimental-strip-types .github/full-flow/full-flow.ts [--force] [--dry-run] [--local-android]
//
// In a checkout of main, which whoever starts it has brought to origin/main;
// it never moves HEAD itself. run.sh, next to this file, does both: it
// brings the checkout to origin/main, unless a run is going on, and starts
// this.
//
// 1. The commit is HEAD. It stops when HEAD is not in origin/main's
//    history, or when a tracked file is changed: the status would be about
//    something that is not that commit of main.
// 2. A commit that already has a full-flow status is left alone (--force
//    runs it again): the schedule starts this every hour, and most hours
//    main has not moved.
// 3. It runs the steps (steps, below), one after the other, each with its
//    output in a file of its own under the log directory. A step whose
//    earlier step failed is skipped; the two apps do not wait for each
//    other, so one run says whether each of them passes.
//    Then it waits for Android's result on GitHub: the run of
//    android-flow.yml that a push to main started on this very commit
//    (androidRun, below). It is a step like the others, named android. No
//    result (the run was cancelled, as GitHub does with a run that waits
//    when main has moved on; nothing could be read; the wait is over) is
//    never taken for a pass: without it no success is written.
// 4. All passed: the status is success, and an issue an earlier failure
//    opened is closed with a comment that names the commit.
//    None failed and Android has no result: nothing is written, and the
//    schedule's next start, finding no status, begins again, on what main's
//    latest commit then is.
//    A step failed: the status is failure, and an issue says which commit,
//    which step, the pull requests merged since the last commit whose
//    full-flow succeeded, and where the log is. While such an issue is
//    open, a later failure is a comment on it, not an issue more; the same
//    steps failing on the same commit again add nothing.
//
// A commit whose Android run is cancelled already is left alone before
// anything is run, at every start, until that run is started again on GitHub
// or main has a later commit.
//
// --dry-run runs the steps and reads from GitHub, and prints what it would
// have written (the status, the issue, the comment) without writing it.
//
// What it reads from the environment:
//   IAMREAL_FULL_FLOW_IOS_DESTINATION xcodebuild's -destination (default: the simulator named iPhone 17)
//   IAMREAL_FULL_FLOW_LOCK            a command and its arguments, separated by spaces, put before every
//                                     step's command: a lock that makes heavy tests on this computer take turns
//   IAMREAL_FULL_FLOW_LOGS            the log directory (default ~/Library/Logs/iamreal-full-flow)
//   IAMREAL_FULL_FLOW_STEP_MINUTES    how long a step may take, the wait for the lock included (default 180)
// and, with --local-android only:
//   ANDROID_HOME, JAVA_HOME           as for android/'s build
//   ANDROID_SERIAL                    the emulator the Android test uses, emulator-<port> (android/test/emulator.ts
//                                     reads it, #805)
//   IAMREAL_FULL_FLOW_AVD             an AVD to start on ANDROID_SERIAL's port for the Android test when no
//                                     emulator with that serial is running, and to stop after it
//
// GitHub is reached with the gh CLI (`gh api`), as whoever is logged in to
// it: the maintainer, whose token may write a commit status and an issue.
// Nothing of a log goes to GitHub, only where it is on this computer, with
// the home directory written as ~.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPOSITORY = "iamreal-tw/iamreal";
/** The context of the commit status; full-flow-commit.sh reads the same one. */
export const CONTEXT = "full-flow";
/** The label of the issue a failure opens: how the next run finds it. */
export const LABEL = "full-flow";
/** Where a success's status points: what the status means. */
export const ABOUT = `https://github.com/${REPOSITORY}/blob/main/.github/full-flow/README.md`;
/** The workflow whose run on a commit says whether Android's flow passed there, by its file. */
export const ANDROID_WORKFLOW = ".github/workflows/android-flow.yml";
/** How many commits of main, before the one that failed, are asked for the last success. */
const LOOK_BACK = 30;

/** One command of the run. */
export interface Step {
  name: string;
  /** What it is, for the issue. */
  what: string;
  /** Where it runs, from the checkout's root. */
  cwd: string;
  command: string[];
  /** The step that must have passed before this one runs. */
  after?: string;
  /** Whether the Android emulator is started before it and stopped after it (Emulator, below). */
  emulator?: boolean;
}

/** web/test/app-backend.ts in front of a test: the kinds of the records that test leaves, which it checks in the proof log afterwards. */
const backend = (kinds: string): string[] => ["node", "--experimental-strip-types", "test/app-backend.ts", kinds, "--"];

/** Android's steps on this computer, with --local-android. */
const localAndroid: Step[] = [
  {
    name: "android-setup",
    what: "Android：安裝 Rust target、準備電路與金鑰、建置建樹與驗證指令",
    cwd: ".",
    command: ["bash", "-c", [
      "(cd device-core && rustup target add aarch64-linux-android x86_64-linux-android)",
      'artifacts="${IAMREAL_CARD_PROOF_BUILD:-$PWD/android/build/card-proof}"',
      'if [ ! -d "$artifacts" ]; then mkdir -p "$(dirname "$artifacts")" && circuits/card-proof/rebuild.sh "$artifacts"; fi',
      "cargo +1.99.1 build --locked --release --manifest-path device-core/Cargo.toml -p iamreal-device-checks --bin iamreal-crl-root",
      "cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml",
    ].join(" && ")],
    after: "install",
  },
  {
    name: "android",
    what: "Android：模擬器上的過卡測試（`android/test/flow.ts`）",
    cwd: "web",
    // Without a part: all of them, one after the other.
    command: ["bash", "-c", [
      'export IAMREAL_CARD_PROOF_BUILD="${IAMREAL_CARD_PROOF_BUILD:-$PWD/../android/build/card-proof}"',
      'export IAMREAL_SPARTAN_VERIFY="${IAMREAL_SPARTAN_VERIFY:-$PWD/../verifier/spartan-verify/target/release/spartan-verify}"',
      "exec node --experimental-strip-types ../android/test/flow.ts",
    ].join(" && ")],
    after: "android-setup",
    emulator: true,
  },
];

/** The steps run here: what the flows need in a checkout, then each app's flow as its README has it. */
export const steps = (iosDestination: string, { withAndroid }: { withAndroid: boolean }): Step[] => [
  { name: "install", what: "`pnpm install --frozen-lockfile`", cwd: ".", command: ["pnpm", "install", "--frozen-lockfile"] },
  ...(withAndroid ? localAndroid : []),
  {
    name: "ios-setup",
    what: "iOS：建置模擬器核心、建樹與驗證指令",
    cwd: "ios",
    command: ["bash", "-c", [
      "(cd ../device-core && rustup target add aarch64-apple-ios-sim)",
      "./build-core.sh simulator",
      "cargo +1.99.1 build --locked --release --manifest-path ../device-core/Cargo.toml -p iamreal-device-checks --bin iamreal-crl-root",
      "cargo +1.99.1 build --locked --release --manifest-path ../verifier/spartan-verify/Cargo.toml --target-dir build/core/verifier",
    ].join(" && ")],
    after: "install",
  },
  {
    name: "ios",
    what: "iOS：模擬器上的測試，含用假卡片過卡（`CardProofTests`）",
    cwd: "web",
    command: [...backend("first,refresh,refresh,refresh,switch,first,withdraw,switch,withdraw"), "xcodebuild", "test", "-project", "../ios/IamrealApp.xcodeproj", "-scheme", "IamrealApp", "-destination", iosDestination, "-derivedDataPath", "../ios/build"],
    after: "ios-setup",
  },
];

/** GitHub's REST API, as `gh api` reaches it: the answer, parsed. */
export type Github = (method: "GET" | "POST" | "PATCH", path: string, body?: unknown) => unknown;

/** The Android emulator of the run: started before the Android test, stopped after it. */
export interface Emulator {
  /** Starts it when it is not running; resolves to what stops it again (nothing, when it was running already). */
  start(log: string): Promise<() => Promise<void>>;
}

export interface Options {
  /** The checkout of main whose HEAD is tested. */
  checkout: string;
  /** Where each run's logs go, in a directory named after the commit. */
  logs: string;
  steps: Step[];
  github: Github;
  /** Android's result is the one of its run on GitHub, waited for this long, asked for this often (milliseconds). Left out with --local-android: the steps have it. */
  androidOnGithub?: { wait: number; every: number };
  emulator?: Emulator;
  /** Put before every step's command. */
  lock?: string[];
  force?: boolean;
  dryRun?: boolean;
  /** How long a step may take, in milliseconds. */
  stepTimeout?: number;
  env?: NodeJS.ProcessEnv;
  say?: (line: string) => void;
}

export interface StepResult {
  name: string;
  what: string;
  /** "undecided" is Android's alone: its run on GitHub has no result. */
  state: "passed" | "failed" | "skipped" | "undecided";
  /** The exit code of a step that failed; undefined when it was stopped for taking too long, or could not start. */
  code?: number;
  /** What GitHub says of the run that is this step, when it ran there (Android). */
  conclusion?: string;
  /** The file of its output; of a run on GitHub, its page. */
  log: string;
}

export interface Result {
  commit: string;
  /** What was done: nothing (the commit had a status already), nothing written (Android has no result), or the status written. */
  outcome: "already" | "undecided" | "success" | "failure";
  steps: StepResult[];
  /** The issue the failure is in, when it is. */
  issue?: string;
}

interface Status {
  id: number;
  state: string;
  context: string;
}
interface Issue {
  number: number;
  html_url: string;
  body: string | null;
  pull_request?: unknown;
}

const git = (cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** The state of the commit's latest full-flow status, or undefined when it has none. */
function fullFlowState(github: Github, commit: string): string | undefined {
  const statuses = github("GET", `repos/${REPOSITORY}/commits/${commit}/statuses?per_page=100`) as Status[];
  return statuses.filter((s) => s.context === CONTEXT).sort((a, b) => b.id - a.id)[0]?.state;
}

/** A run of a workflow, as much as is read of it ("List workflow runs for a workflow"). */
export interface WorkflowRun {
  id: number;
  path: string;
  event: string;
  head_branch: string | null;
  head_sha: string;
  head_repository: { full_name: string } | null;
  status: string;
  conclusion: string | null;
  html_url: string;
}

/**
 * The latest run of android-flow.yml that a push to main started on exactly this commit, or undefined when there is
 * none. GitHub is asked for just that, and what it answers is held to it again: a run on a pull request, on another
 * branch, of another commit, of another file or of a fork never counts, whatever it is called. A run that is started
 * again keeps its ID, and what the list gives is its latest attempt: running again, it has no conclusion.
 */
export function androidRun(github: Github, commit: string): WorkflowRun | undefined {
  const file = ANDROID_WORKFLOW.split("/").at(-1);
  const answer = github("GET", `repos/${REPOSITORY}/actions/workflows/${file}/runs?head_sha=${commit}&event=push&branch=main&per_page=100`) as { workflow_runs?: WorkflowRun[] };
  if (!Array.isArray(answer.workflow_runs)) throw new Error("GitHub's answer is not a list of runs");
  return answer.workflow_runs
    .filter((r) => r.path === ANDROID_WORKFLOW && r.event === "push" && r.head_branch === "main" && r.head_sha === commit && r.head_repository?.full_name === REPOSITORY)
    .sort((a, b) => b.id - a.id)[0];
}

/** What a run says of Android's flow. Only "success" is a pass; a run that ended in none of these, cancelled above all, says nothing. */
function verdict(run: WorkflowRun | undefined): "passed" | "failed" | "undecided" | "waiting" {
  if (run?.status !== "completed") return "waiting";
  if (run.conclusion === "success") return "passed";
  return ["failure", "timed_out", "startup_failure"].includes(run.conclusion ?? "") ? "failed" : "undecided";
}

/** Waits for the result of Android's run on GitHub, and gives it as a step's. What cannot be read is asked for again until the wait is over. */
async function waitForAndroid(github: Github, commit: string, { wait, every }: { wait: number; every: number }, say: (line: string) => void): Promise<StepResult> {
  const step = { name: "android", what: `Android：GitHub 上的過卡測試（\`${ANDROID_WORKFLOW}\`）` };
  const end = Date.now() + wait;
  let said: string | undefined;
  for (;;) {
    let found: string;
    let url = "";
    try {
      const run = androidRun(github, commit);
      const v = verdict(run);
      url = run?.html_url ?? "";
      found = run === undefined ? "no run on this commit" : `${run.conclusion ?? run.status} (${url})`;
      if (v !== "waiting") {
        say(`android, on GitHub: ${found}`);
        return { ...step, state: v, conclusion: run!.conclusion ?? undefined, log: url };
      }
    } catch (e) {
      found = `could not be read: ${e instanceof Error ? e.message : String(e)}`;
    }
    if (Date.now() >= end) {
      say(`android, on GitHub: no result, and the wait is over: ${found}`);
      return { ...step, state: "undecided", log: url };
    }
    if (found !== said) say(`android, on GitHub: waiting: ${found}`);
    said = found;
    await new Promise((r) => setTimeout(r, every));
  }
}

/** A path of this computer as an issue may show it: the home directory as ~. */
export const shown = (path: string): string => (path.startsWith(`${homedir()}/`) ? `~${path.slice(homedir().length)}` : path);

/** What a failure is recognised by in the issue and its comments: the commit and the steps that failed. */
export const marker = (commit: string, failed: StepResult[]): string => `<!-- ${CONTEXT} ${commit} ${failed.map((s) => s.name).join(",")} -->`;

/** A commit of main between the last success and the failure: the pull request its merge names, or the commit itself. */
export function merged(line: string): string {
  const [sha = "", subject = ""] = line.split("\t");
  const pr = /^Merge pull request #(\d+) /.exec(subject);
  return pr ? `#${pr[1]}` : `${sha.slice(0, 8)} ${subject.replace(/[`<>@]/g, "")}`;
}

/** What an issue says of one step that failed. */
const failure = (s: StepResult): string =>
  s.conclusion !== undefined
    ? `- \`${s.name}\`：${s.what}，GitHub 上的結論是 \`${s.conclusion}\`。log 和截圖在[那一次執行](${s.log})`
    : `- \`${s.name}\`：${s.what}，${s.code === undefined ? "沒有跑完（超過時間上限，或指令啟動不了）" : `結束碼 ${s.code}`}。log 在維護者的電腦上：\`${shown(s.log)}\``;

/** What an issue, or a comment on one that is open, says of a failure. */
export function report(of: { commit: string; failed: StepResult[]; skipped: StepResult[]; undecided: StepResult[]; lastSuccess: string | undefined; since: string[] }): string {
  const link = (sha: string): string => `[\`${sha.slice(0, 8)}\`](https://github.com/${REPOSITORY}/commit/${sha})`;
  return [
    `合併後的完整流程測試（commit status \`${CONTEXT}\`）在 \`main\` 的 ${link(of.commit)} 失敗。`,
    "",
    "失敗的步驟：",
    "",
    ...of.failed.map(failure),
    ...(of.skipped.length === 0 ? [] : ["", `因為前一步失敗而沒有跑的：${of.skipped.map((s) => `\`${s.name}\``).join("、")}`]),
    ...(of.undecided.length === 0 ? [] : ["", `還沒有結果的：${of.undecided.map((s) => `\`${s.name}\``).join("、")}`]),
    "",
    of.lastSuccess === undefined ? `往前 ${LOOK_BACK} 個提交裡沒有 \`${CONTEXT}\` 成功的。這之間進 \`main\` 的：` : `上一次成功是 ${link(of.lastSuccess)}。從那之後進 \`main\` 的：`,
    "",
    ...of.since.map((l) => `- ${l}`),
    "",
    `這張票不貼 log 的內容和截圖。修好之後下一次排程會再跑；要馬上再跑同一個提交，見 [\`.github/full-flow/README.md\`](${ABOUT})。之後有一次成功，這張票會自動關閉。`,
    "",
    marker(of.commit, of.failed),
  ].join("\n");
}

/** Runs one step, its output to its log; resolves to its exit code, or undefined when it could not start or was stopped. */
function run(step: Step, options: Options, log: string): Promise<number | undefined> {
  const [command, ...args] = [...(options.lock ?? []), ...step.command];
  const out = openSync(log, "w");
  return new Promise((done) => {
    // A group of its own, so that a step that takes too long is stopped with everything it started.
    const child = spawn(command!, args, { cwd: join(options.checkout, step.cwd), env: options.env ?? process.env, stdio: ["ignore", out, out], detached: true });
    let stopped = false;
    const signal = (s: NodeJS.Signals): void => {
      try {
        process.kill(-child.pid!, s);
      } catch {
        // Gone already.
      }
    };
    const timer = setTimeout(() => {
      stopped = true;
      signal("SIGTERM");
      setTimeout(() => signal("SIGKILL"), 15_000).unref();
    }, options.stepTimeout ?? 180 * 60_000);
    let ended = false;
    const end = (code: number | undefined): void => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      closeSync(out);
      done(stopped ? undefined : code);
    };
    child.once("error", () => end(undefined));
    child.once("exit", (code) => end(code ?? undefined));
  });
}

/** Whether a process with this id is running. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function fullFlow(options: Options): Promise<Result> {
  const { checkout, github } = options;
  const say = options.say ?? console.log;
  const commit = git(checkout, "rev-parse", "HEAD");
  if (git(checkout, "status", "--porcelain", "--untracked-files=no") !== "") throw new Error(`${checkout} has changes to tracked files: the status would not be about ${commit}`);
  if (spawnSync("git", ["merge-base", "--is-ancestor", commit, "origin/main"], { cwd: checkout }).status !== 0) throw new Error(`${commit} is not in origin/main's history: check out origin/main first`);

  const before = fullFlowState(github, commit);
  if (before !== undefined && !options.force) {
    say(`${commit} already has the status ${CONTEXT}: ${before} (--force runs it again)`);
    return { commit, outcome: "already", steps: [] };
  }

  // A run that GitHub cancelled will not come: nothing is run for a commit that cannot get a success. Not being able to ask is no reason to stop: it is asked again after the steps.
  if (options.androidOnGithub) {
    let onGithub: WorkflowRun | undefined;
    try {
      onGithub = androidRun(github, commit);
    } catch (e) {
      say(`android, on GitHub: could not be read: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (verdict(onGithub) === "undecided") {
      say(`${commit}: its Android run on GitHub is ${onGithub!.conclusion}, so nothing is run and nothing is written (${onGithub!.html_url})`);
      return { commit, outcome: "undecided", steps: [] };
    }
  }

  // One run at a time: the steps write into the checkout.
  mkdirSync(options.logs, { recursive: true });
  const running = join(options.logs, "running.pid");
  if (existsSync(running)) {
    const pid = Number(readFileSync(running, "utf8"));
    if (Number.isInteger(pid) && pid > 0 && alive(pid)) throw new Error(`another run is going on (process ${pid})`);
    rmSync(running);
  }
  // "wx": of two runs that start at once, one finds the file there and stops.
  writeFileSync(running, `${process.pid}\n`, { flag: "wx" });
  try {
    return await testAndReport(options, commit, say);
  } finally {
    rmSync(running, { force: true });
  }
}

/** Runs the steps on the commit and writes what came of it to GitHub. */
async function testAndReport(options: Options, commit: string, say: (line: string) => void): Promise<Result> {
  const { checkout, github } = options;
  const results: StepResult[] = [];
  {
    const logs = join(options.logs, commit);
    rmSync(logs, { recursive: true, force: true });
    mkdirSync(logs, { recursive: true });
    for (const step of options.steps) {
      const log = join(logs, `${step.name}.log`);
      const result = (state: StepResult["state"], code?: number): void => void results.push({ name: step.name, what: step.what, state, code, log });
      if (step.after !== undefined && results.find((r) => r.name === step.after)?.state !== "passed") {
        result("skipped");
        say(`${step.name}: skipped, ${step.after} did not pass`);
        continue;
      }
      say(`${step.name}: ${step.command.join(" ")} (log: ${log})`);
      let stop: (() => Promise<void>) | undefined;
      try {
        if (step.emulator && options.emulator) stop = await options.emulator.start(join(logs, "emulator.log"));
      } catch (e) {
        writeFileSync(log, `the emulator did not start: ${e instanceof Error ? e.message : String(e)}\n`);
        result("failed");
        say(`${step.name}: failed, the emulator did not start`);
        continue;
      }
      let code: number | undefined;
      try {
        code = await run(step, options, log);
      } finally {
        await stop?.();
      }
      result(code === 0 ? "passed" : "failed", code);
      say(`${step.name}: ${code === 0 ? "passed" : code === undefined ? "failed, stopped or not started" : `failed, exit code ${code}`}`);
    }
  }
  if (options.androidOnGithub) results.push(await waitForAndroid(github, commit, options.androidOnGithub, say));
  // What ran is what was checked out: when HEAD has moved since, the results are of no one commit.
  if (git(checkout, "rev-parse", "HEAD") !== commit) throw new Error(`HEAD moved from ${commit} during the run: nothing is written`);

  const failed = results.filter((r) => r.state === "failed");
  const undecided = results.filter((r) => r.state === "undecided");
  if (failed.length === 0 && undecided.length > 0) {
    say(`${commit}: ${undecided.map((s) => s.name).join(", ")} has no result: nothing is written`);
    return { commit, outcome: "undecided", steps: results };
  }

  const write = (method: "POST" | "PATCH", path: string, body: unknown): unknown => {
    if (!options.dryRun) return github(method, path, body);
    say(`--dry-run, not written: ${method} ${path}\n${JSON.stringify(body, null, 2)}`);
    return {};
  };
  const status = (state: "success" | "failure", description: string, target: string): void => void write("POST", `repos/${REPOSITORY}/statuses/${commit}`, { state, context: CONTEXT, description, target_url: target });
  // The issues this run opened before: with the label, and with the marker a report ends with. One somebody else gave
  // the label is theirs: it gets no comment and is not closed.
  const open = (github("GET", `repos/${REPOSITORY}/issues?labels=${LABEL}&state=open&per_page=100`) as Issue[])
    .filter((i) => i.pull_request === undefined && i.body?.includes(`<!-- ${CONTEXT} `))
    .sort((a, b) => a.number - b.number);

  if (failed.length === 0) {
    for (const issue of open) {
      write("POST", `repos/${REPOSITORY}/issues/${issue.number}/comments`, { body: `\`${CONTEXT}\` 在 \`main\` 的 ${commit} 成功了，關閉這張票。` });
      write("PATCH", `repos/${REPOSITORY}/issues/${issue.number}`, { state: "closed", state_reason: "completed" });
    }
    status("success", "The full card proof flow of both apps passed", ABOUT);
    say(`${commit}: ${CONTEXT} is success`);
    return { commit, outcome: "success", steps: results };
  }

  // The commits of main before this one, the latest first, up to the last one whose full-flow succeeded.
  const earlier = git(checkout, "log", "--first-parent", `--format=%H%x09%s`, "-n", String(LOOK_BACK + 1), commit).split("\n");
  const since: string[] = [];
  let lastSuccess: string | undefined;
  for (const [i, line] of earlier.entries()) {
    const sha = line.split("\t")[0]!;
    if (i > 0 && fullFlowState(github, sha) === "success") {
      lastSuccess = sha;
      break;
    }
    since.push(merged(line));
  }
  const body = report({ commit, failed, skipped: results.filter((r) => r.state === "skipped"), undecided, lastSuccess, since });
  const names = failed.map((s) => s.name).join("、");
  let issue = open[0]?.html_url;
  if (open[0] === undefined) {
    const created = write("POST", `repos/${REPOSITORY}/issues`, { title: `${CONTEXT} 失敗：${names}（${commit.slice(0, 8)}）`, body, labels: [LABEL, "needs-triage"] }) as Partial<Issue>;
    issue = created.html_url;
  } else {
    const comments = github("GET", `repos/${REPOSITORY}/issues/${open[0].number}/comments?per_page=100`) as { body: string | null }[];
    const said = [open[0].body, ...comments.map((c) => c.body)].some((b) => b?.includes(marker(commit, failed)));
    if (!said) write("POST", `repos/${REPOSITORY}/issues/${open[0].number}/comments`, { body });
  }
  status("failure", `Failed: ${failed.map((s) => s.name).join(", ")}`, issue ?? ABOUT);
  say(`${commit}: ${CONTEXT} is failure (${names})${issue === undefined ? "" : `: ${issue}`}`);
  return { commit, outcome: "failure", steps: results, issue };
}

/** GitHub through the gh CLI, as whoever is logged in to it. */
const gh: Github = (method, path, body) => {
  const out = execFileSync("gh", ["api", "--method", method, "-H", "Accept: application/vnd.github+json", "-H", "X-GitHub-Api-Version: 2022-11-28", path, ...(body === undefined ? [] : ["--input", "-"])], {
    input: body === undefined ? undefined : JSON.stringify(body),
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
    maxBuffer: 64 * 1024 * 1024,
    // A connection that hangs is an error, not a run that never ends and holds back every later one.
    timeout: 2 * 60_000,
  });
  return out === "" ? {} : JSON.parse(out);
};

/**
 * The emulator IAMREAL_FULL_FLOW_AVD names, on ANDROID_SERIAL's port (android/README.md, "模擬器"): one of the
 * run's own, so that a test in another worktree keeps its emulator. One that is running already is used as it is
 * and left running.
 */
function avdEmulator(env: NodeJS.ProcessEnv): Emulator | undefined {
  const avd = env.IAMREAL_FULL_FLOW_AVD;
  if (avd === undefined || avd === "") return undefined;
  const serial = env.ANDROID_SERIAL ?? "";
  const port = /^emulator-(\d+)$/.exec(serial)?.[1];
  const sdk = env.ANDROID_HOME;
  if (port === undefined || sdk === undefined) throw new Error("IAMREAL_FULL_FLOW_AVD needs ANDROID_SERIAL (emulator-<port>) and ANDROID_HOME");
  const adb = (...args: string[]): string => spawnSync(join(sdk, "platform-tools", "adb"), args, { encoding: "utf8" }).stdout ?? "";
  return {
    async start(log) {
      if (new RegExp(`^${serial}\\tdevice$`, "m").test(adb("devices"))) return async () => {};
      const out = openSync(log, "w");
      // -no-audio: the tests use no sound, and with it the emulator does not wait for the Mac's audio at its start (it
      // hung there, and ended, on 2026-12-03: issue #873).
      const child = spawn(join(sdk, "emulator", "emulator"), ["-avd", avd, "-port", port, "-skin", "1080x2280", "-timezone", "Asia/Taipei", "-no-window", "-no-audio"], { stdio: ["ignore", out, out], detached: true });
      closeSync(out);
      child.unref();
      const stop = async (): Promise<void> => {
        adb("-s", serial, "emu", "kill");
        for (let i = 0; i < 30 && child.exitCode === null; i++) await new Promise((r) => setTimeout(r, 1000));
        if (child.exitCode === null) {
          try {
            process.kill(-child.pid!, "SIGKILL");
          } catch {
            // Gone already.
          }
        }
      };
      for (let i = 0; i < 150; i++) {
        if (child.exitCode !== null) throw new Error(`the emulator ended, exit code ${child.exitCode} (${log})`);
        if (adb("-s", serial, "shell", "getprop", "sys.boot_completed").trim() === "1") return stop;
        await new Promise((r) => setTimeout(r, 2000));
      }
      await stop();
      throw new Error(`${serial} did not start in 5 minutes (${log})`);
    },
  };
}

async function main(args: string[]): Promise<number> {
  const unknown = args.filter((a) => !["--force", "--dry-run", "--local-android"].includes(a));
  if (unknown.length > 0) {
    console.error(`usage: full-flow.ts [--force] [--dry-run] [--local-android] (not: ${unknown.join(" ")})`);
    return 2;
  }
  const env = process.env;
  const minutes = Number(env.IAMREAL_FULL_FLOW_STEP_MINUTES ?? "180");
  if (!(minutes > 0)) {
    console.error("IAMREAL_FULL_FLOW_STEP_MINUTES is not a number of minutes");
    return 2;
  }
  const local = args.includes("--local-android");
  const result = await fullFlow({
    checkout: resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."),
    logs: env.IAMREAL_FULL_FLOW_LOGS ?? join(homedir(), "Library", "Logs", "iamreal-full-flow"),
    steps: steps(env.IAMREAL_FULL_FLOW_IOS_DESTINATION ?? "platform=iOS Simulator,name=iPhone 17", { withAndroid: local }),
    github: gh,
    // Long enough for the run of the commit before, which this one's waits for, and its own: about 40 minutes each.
    androidOnGithub: local ? undefined : { wait: 120 * 60_000, every: 60_000 },
    emulator: local ? avdEmulator(env) : undefined,
    lock: (env.IAMREAL_FULL_FLOW_LOCK ?? "").split(" ").filter((w) => w !== ""),
    force: args.includes("--force"),
    dryRun: args.includes("--dry-run"),
    stepTimeout: minutes * 60_000,
    env,
  });
  return { already: 0, success: 0, failure: 1, undecided: 3 }[result.outcome];
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(2);
    },
  );
}
