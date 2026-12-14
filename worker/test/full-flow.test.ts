// .github/full-flow/full-flow.ts (#837): the run that tests main after a
// merge and writes the commit status "full-flow". Here its steps are small
// shell commands, in a git repository made here, and GitHub is a stand-in
// that keeps the statuses, issues and comments it is sent and answers as
// the REST API does. The real steps need a simulator and are run on the
// maintainer's computer (.github/full-flow/README.md); Android's flow runs
// on GitHub, and here its runs are the stand-in's.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ABOUT, ANDROID_WORKFLOW, androidRun, CONTEXT, fullFlow, type Github, LABEL, marker, merged, type Options, REPOSITORY, shown, type Step, steps, type WorkflowRun } from "../../.github/full-flow/full-flow.ts";

const git = (cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.com", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.com" } }).trim();

/** A checkout of main: three commits as a merge queue leaves them, origin/main at the last, HEAD there too. */
function checkout(t: { after: (f: () => void) => void }): { dir: string; repo: string; logs: string; commits: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-full-flow-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, "repo");
  mkdirSync(repo);
  git(repo, "init", "--quiet", "--initial-branch=main");
  const commits = ["Merge pull request #11 from iamreal-tw/a", "Merge pull request #12 from iamreal-tw/b", "A commit pushed without a pull request", "Merge pull request #14 from iamreal-tw/d"].map((message) => {
    writeFileSync(join(repo, "file"), message);
    git(repo, "add", "file");
    git(repo, "commit", "--quiet", "-m", message);
    return git(repo, "rev-parse", "HEAD");
  });
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  return { dir, repo, logs: join(dir, "logs"), commits };
}

interface Call {
  method: string;
  path: string;
  body?: unknown;
}

/** GitHub, as much of it as the run uses: commit statuses, issues with a label, their comments. */
function github() {
  const statuses: Record<string, { id: number; state: string; context: string; description: string; target_url: string }[]> = {};
  const issues: { number: number; html_url: string; title: string; body: string; labels: string[]; state: string; comments: { body: string }[]; pull_request?: unknown }[] = [];
  const calls: Call[] = [];
  /** What each ask for the runs of android-flow.yml is answered, in turn, and the last one from then on: whatever was asked for, so that what the answer holds is what is judged. */
  const runs: (() => unknown)[] = [];
  let id = 0;
  const api: Github = (method, path, body) => {
    calls.push({ method, path, body });
    const p = path.replace(`repos/${REPOSITORY}/`, "");
    let m: RegExpExecArray | null;
    if (method === "GET" && /^actions\/workflows\/android-flow\.yml\/runs\?head_sha=[0-9a-f]{40}&event=push&branch=main&per_page=100$/.test(p)) return (runs.length > 1 ? runs.shift()! : runs[0]!)();
    if (method === "GET" && (m = /^commits\/([0-9a-f]{40})\/statuses\?per_page=100$/.exec(p))) return [...(statuses[m[1]!] ?? [])].reverse();
    if (method === "POST" && (m = /^statuses\/([0-9a-f]{40})$/.exec(p))) return void (statuses[m[1]!] ??= []).push({ id: ++id, ...(body as { state: string; context: string; description: string; target_url: string }) });
    if (method === "GET" && p === `issues?labels=${LABEL}&state=open&per_page=100`) return issues.filter((i) => i.state === "open" && i.labels.includes(LABEL));
    if (method === "POST" && p === "issues") {
      const number = 900 + issues.length;
      const issue = { number, html_url: `https://github.com/${REPOSITORY}/issues/${number}`, state: "open", comments: [], ...(body as { title: string; body: string; labels: string[] }) };
      issues.push(issue);
      return issue;
    }
    if ((m = /^issues\/(\d+)\/comments(\?per_page=100)?$/.exec(p))) {
      const issue = issues.find((i) => i.number === Number(m![1]))!;
      if (method === "GET") return issue.comments;
      return void issue.comments.push(body as { body: string });
    }
    if (method === "PATCH" && (m = /^issues\/(\d+)$/.exec(p))) return void Object.assign(issues.find((i) => i.number === Number(m![1]))!, body);
    throw new Error(`the stand-in for GitHub has no ${method} ${path}`);
  };
  const latest = (commit: string) => statuses[commit]?.filter((s) => s.context === CONTEXT).at(-1);
  return { api, statuses, issues, calls, runs, latest, writes: () => calls.filter((c) => c.method !== "GET") };
}

const sh = (name: string, script: string, more: Partial<Step> = {}): Step => ({ name, what: `the step ${name}`, cwd: ".", command: ["sh", "-c", script], ...more });
/** The shape of the real steps: one for both apps, then each app's two. */
const STEPS = (android: string, ios = "true"): Step[] => [
  sh("install", "echo installed"),
  sh("android-setup", "true", { after: "install" }),
  sh("android", android, { after: "android-setup" }),
  sh("ios-setup", "true", { after: "install" }),
  sh("ios", ios, { after: "ios-setup" }),
];

const options = (c: { repo: string; logs: string }, gh: ReturnType<typeof github>, steps: Step[], more: Partial<Options> = {}): Options => ({ checkout: c.repo, logs: c.logs, steps, github: gh.api, say: () => {}, ...more });

test("full-flow: every step passing writes the status success on the commit, and nothing else", async (t) => {
  const c = checkout(t);
  const gh = github();
  const head = c.commits[3]!;
  const r = await fullFlow(options(c, gh, STEPS("echo the android flow; echo to stderr >&2")));
  assert.equal(r.outcome, "success");
  assert.equal(r.commit, head);
  assert.deepEqual(r.steps.map((s) => [s.name, s.state]), [["install", "passed"], ["android-setup", "passed"], ["android", "passed"], ["ios-setup", "passed"], ["ios", "passed"]]);
  assert.deepEqual(gh.writes(), [{ method: "POST", path: `repos/${REPOSITORY}/statuses/${head}`, body: { state: "success", context: "full-flow", description: "The full card proof flow of both apps passed", target_url: ABOUT } }]);
  // Each step's output, stderr too, is in its own file, in a directory named after the commit.
  assert.equal(readFileSync(join(c.logs, head, "android.log"), "utf8"), "the android flow\nto stderr\n");
  assert.equal(readFileSync(join(c.logs, head, "install.log"), "utf8"), "installed\n");

  // The next hour, main has not moved: the commit has its status, nothing runs, nothing is written.
  const again = await fullFlow(options(c, gh, STEPS("exit 1")));
  assert.equal(again.outcome, "already");
  assert.equal(gh.writes().length, 1);
  // --force runs it again.
  assert.equal((await fullFlow(options(c, gh, STEPS("true"), { force: true }))).outcome, "success");
  assert.equal(gh.statuses[head]!.length, 2);
});

test("full-flow: a step that fails writes the status failure and opens an issue that says which commit, which step, what was merged since the last success and where the log is", async (t) => {
  const c = checkout(t);
  const gh = github();
  const [, second, , head] = c.commits as [string, string, string, string];
  // The commit two merges ago passed.
  gh.api("POST", `repos/${REPOSITORY}/statuses/${second}`, { state: "success", context: CONTEXT, description: "", target_url: ABOUT });
  gh.calls.length = 0;

  const r = await fullFlow(options(c, gh, STEPS("echo a line of the log; exit 3")));
  assert.equal(r.outcome, "failure");
  // The other app's flow ran all the same.
  assert.deepEqual(r.steps.map((s) => [s.name, s.state, s.code]), [["install", "passed", 0], ["android-setup", "passed", 0], ["android", "failed", 3], ["ios-setup", "passed", 0], ["ios", "passed", 0]]);

  assert.equal(gh.issues.length, 1);
  const issue = gh.issues[0]!;
  assert.equal(r.issue, issue.html_url);
  assert.equal(issue.title, `full-flow 失敗：android（${head.slice(0, 8)}）`);
  assert.deepEqual(issue.labels, ["full-flow", "needs-triage"]);
  const log = join(c.logs, head, "android.log");
  assert.equal(
    issue.body,
    [
      `合併後的完整流程測試（commit status \`full-flow\`）在 \`main\` 的 [\`${head.slice(0, 8)}\`](https://github.com/${REPOSITORY}/commit/${head}) 失敗。`,
      "",
      "失敗的步驟：",
      "",
      `- \`android\`：the step android，結束碼 3。log 在維護者的電腦上：\`${shown(log)}\``,
      "",
      `上一次成功是 [\`${second.slice(0, 8)}\`](https://github.com/${REPOSITORY}/commit/${second})。從那之後進 \`main\` 的：`,
      "",
      "- #14",
      `- ${c.commits[2]!.slice(0, 8)} A commit pushed without a pull request`,
      "",
      `這張票不貼 log 的內容和截圖。修好之後下一次排程會再跑；要馬上再跑同一個提交，見 [\`.github/full-flow/README.md\`](${ABOUT})。之後有一次成功，這張票會自動關閉。`,
      "",
      `<!-- full-flow ${head} android -->`,
    ].join("\n"),
  );
  // Nothing of the log is in what went to GitHub.
  assert.ok(!JSON.stringify(gh.writes()).includes("a line of the log"));
  assert.equal(readFileSync(log, "utf8"), "a line of the log\n");
  // The status points at the issue.
  assert.deepEqual({ ...gh.latest(head), id: 0 }, { id: 0, state: "failure", context: "full-flow", description: "Failed: android", target_url: issue.html_url });
});

test("full-flow: the same failure does not open a second issue, a later one is a comment on the open issue, and a success closes it", async (t) => {
  const c = checkout(t);
  const gh = github();
  const head = c.commits[3]!;
  await fullFlow(options(c, gh, STEPS("exit 1")));
  assert.equal(gh.issues.length, 1);
  const issue = gh.issues[0]!;
  // No commit before it succeeded: the issue says so and lists what it looked at.
  assert.match(issue.body, /往前 30 個提交裡沒有 `full-flow` 成功的。這之間進 `main` 的：\n\n- #14\n- [0-9a-f]{8} A commit pushed without a pull request\n- #12\n- #11\n/);

  // The same commit, the same step, run again by hand: nothing more is said.
  await fullFlow(options(c, gh, STEPS("exit 1"), { force: true }));
  assert.equal(gh.issues.length, 1);
  assert.equal(issue.comments.length, 0);
  assert.equal(gh.statuses[head]!.length, 2);
  assert.equal(gh.latest(head)!.target_url, issue.html_url);

  // Another step failing on it, with the issue still open: a comment there, not an issue more.
  await fullFlow(options(c, gh, STEPS("exit 1", "exit 2"), { force: true }));
  assert.equal(gh.issues.length, 1);
  assert.equal(issue.comments.length, 1);
  assert.match(issue.comments[0]!.body, /- `android`：.*結束碼 1。[^]*- `ios`：.*結束碼 2。/);
  assert.ok(issue.comments[0]!.body.endsWith(`<!-- full-flow ${head} android,ios -->`));
  assert.equal(gh.latest(head)!.description, "Failed: android, ios");

  // main moves on and the next commit fails the same way: a comment again, once.
  writeFileSync(join(c.repo, "file"), "next");
  git(c.repo, "commit", "--quiet", "-am", "Merge pull request #15 from iamreal-tw/e");
  git(c.repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  const next = git(c.repo, "rev-parse", "HEAD");
  await fullFlow(options(c, gh, STEPS("exit 1")));
  await fullFlow(options(c, gh, STEPS("exit 1"), { force: true }));
  assert.equal(gh.issues.length, 1);
  assert.equal(issue.comments.length, 2);
  assert.match(issue.comments[1]!.body, new RegExp(`${next.slice(0, 8)}[^]*- #15\n- #14\n`));

  // Fixed: the status is success, and the issue is closed with a comment that names the commit.
  const fixed = await fullFlow(options(c, gh, STEPS("true"), { force: true }));
  assert.equal(fixed.outcome, "success");
  assert.equal(issue.state, "closed");
  assert.equal(issue.comments.length, 3);
  assert.match(issue.comments[2]!.body, new RegExp(next));
  assert.equal(gh.latest(next)!.state, "success");

  // The next failure, with no issue open, opens one.
  await fullFlow(options(c, gh, STEPS("exit 1"), { force: true }));
  assert.equal(gh.issues.length, 2);
  assert.equal(gh.issues[1]!.state, "open");
});

test("full-flow: a step is skipped when the step before it failed, and a pull request with the label is not taken for the issue", async (t) => {
  const c = checkout(t);
  const gh = github();
  gh.issues.push({ number: 5, html_url: "https://github.com/iamreal-tw/iamreal/pull/5", title: "a pull request", body: "<!-- full-flow x y -->", labels: [LABEL], state: "open", comments: [], pull_request: {} });
  // An issue somebody gave the label by hand, with no marker of a run: not the run's either.
  gh.issues.push({ number: 6, html_url: "https://github.com/iamreal-tw/iamreal/issues/6", title: "about the full flow", body: "a question", labels: [LABEL], state: "open", comments: [] });
  const r = await fullFlow(options(c, gh, [sh("install", "exit 9"), ...STEPS("true").slice(1)]));
  assert.deepEqual(r.steps.map((s) => s.state), ["failed", "skipped", "skipped", "skipped", "skipped"]);
  assert.equal(gh.issues.length, 3);
  assert.match(gh.issues[2]!.body, /因為前一步失敗而沒有跑的：`android-setup`、`android`、`ios-setup`、`ios`/);
  assert.equal(gh.issues[0]!.comments.length, 0);
  assert.equal(gh.issues[1]!.comments.length, 0);
  // A skipped step leaves no log; the one that failed does.
  assert.ok(existsSync(join(c.logs, c.commits[3]!, "install.log")));
  assert.ok(!existsSync(join(c.logs, c.commits[3]!, "android.log")));
  // A success closes the run's own issue, and leaves the other two open.
  assert.equal((await fullFlow(options(c, gh, STEPS("true"), { force: true }))).outcome, "success");
  assert.deepEqual(gh.issues.map((i) => i.state), ["open", "open", "closed"]);
});

/** A run of android-flow.yml that a push to main started on `commit`, as GitHub lists one. */
const run = (commit: string, more: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id: 100,
  path: ANDROID_WORKFLOW,
  event: "push",
  head_branch: "main",
  head_sha: commit,
  head_repository: { full_name: REPOSITORY },
  status: "completed",
  conclusion: "success",
  html_url: `https://github.com/${REPOSITORY}/actions/runs/${more.id ?? 100}`,
  ...more,
});
const list = (...workflow_runs: WorkflowRun[]) => (): unknown => ({ total_count: workflow_runs.length, workflow_runs });
/** Android's result is GitHub's, asked for without waiting between. */
const ON_GITHUB: Partial<Options> = { androidOnGithub: { wait: 5_000, every: 1 } };
const IOS = (script = "true"): Step[] => [sh("install", "true"), sh("ios", script, { after: "install" })];

test("full-flow: Android's result is that of its run on GitHub: success is written when both passed, and only then", async (t) => {
  const c = checkout(t);
  const head = c.commits[3]!;
  const gh = github();
  // Not there yet, waiting, running, then passed: it waits for it, and the iPhone's flow ran meanwhile.
  gh.runs.push(list(), list(), list(run(head, { status: "queued", conclusion: null })), list(run(head, { status: "in_progress", conclusion: null })), list(run(head)));
  const r = await fullFlow(options(c, gh, IOS(), ON_GITHUB));
  assert.equal(r.outcome, "success");
  assert.deepEqual(r.steps.map((s) => [s.name, s.state]), [["install", "passed"], ["ios", "passed"], ["android", "passed"]]);
  assert.deepEqual(gh.writes(), [{ method: "POST", path: `repos/${REPOSITORY}/statuses/${head}`, body: { state: "success", context: "full-flow", description: "The full card proof flow of both apps passed", target_url: ABOUT } }]);

  // The iPhone's failed: a failure, whatever Android's is.
  const ios = github();
  ios.runs.push(list(run(head)));
  assert.equal((await fullFlow(options(c, ios, IOS("exit 1"), ON_GITHUB))).outcome, "failure");
  assert.equal(ios.latest(head)!.description, "Failed: ios");
  const noResult = github();
  noResult.runs.push(list());
  assert.equal((await fullFlow(options(c, noResult, IOS("exit 1"), { androidOnGithub: { wait: 5, every: 1 } }))).outcome, "failure");
  assert.equal(noResult.latest(head)!.description, "Failed: ios");
  assert.match(noResult.issues[0]!.body, /\n還沒有結果的：`android`\n/);
});

test("full-flow: Android's run on GitHub failing is a failure, and the issue links to the run", async (t) => {
  const c = checkout(t);
  const head = c.commits[3]!;
  for (const conclusion of ["failure", "timed_out", "startup_failure"]) {
    const gh = github();
    gh.runs.push(list(run(head, { conclusion })));
    const r = await fullFlow(options(c, gh, IOS(), ON_GITHUB));
    assert.equal(r.outcome, "failure", conclusion);
    assert.equal(gh.latest(head)!.state, "failure");
    assert.equal(gh.latest(head)!.description, "Failed: android");
    assert.equal(gh.issues[0]!.title, `full-flow 失敗：android（${head.slice(0, 8)}）`);
    assert.ok(gh.issues[0]!.body.includes(`\n- \`android\`：Android：GitHub 上的過卡測試（\`.github/workflows/android-flow.yml\`），GitHub 上的結論是 \`${conclusion}\`。log 和截圖在[那一次執行](https://github.com/${REPOSITORY}/actions/runs/100)\n`), gh.issues[0]!.body);
  }
});

test("full-flow: a run of another event, branch, commit, file or repository is not Android's result, whatever it is called and however it ended", async (t) => {
  const c = checkout(t);
  const head = c.commits[3]!;
  const others: Record<string, Partial<WorkflowRun>> = {
    "on a pull request": { event: "pull_request", head_branch: "fix/x" },
    "on a pull request from a branch called main": { event: "pull_request" },
    "started by hand": { event: "workflow_dispatch" },
    "on another branch": { head_branch: "fix/x" },
    "on a branch whose name ends in main": { head_branch: "fix/main" },
    "of another commit": { head_sha: c.commits[2]! },
    "of another file": { path: ".github/workflows/android-flow-2.yml" },
    "of a fork": { head_repository: { full_name: "alice/iamreal" } },
    "of a repository that is gone": { head_repository: null },
  };
  for (const [what, other] of Object.entries(others)) {
    const gh = github();
    gh.runs.push(list(run(head, { id: 999, ...other })));
    assert.equal(androidRun(gh.api, head), undefined, what);
    const r = await fullFlow(options(c, gh, IOS(), { androidOnGithub: { wait: 5, every: 1 } }));
    assert.equal(r.outcome, "undecided", what);
    assert.deepEqual(gh.writes(), [], what);
    // Nor does one that failed count against the commit, beside main's own that passed.
    gh.runs.splice(0, 1, list(run(head, { id: 999, conclusion: "failure", ...other }), run(head)));
    assert.equal((await fullFlow(options(c, gh, IOS(), ON_GITHUB))).outcome, "success", what);
  }
});

test("full-flow: a successful Android call under verification cannot qualify the commit for app upload", async (t) => {
  const c = checkout(t);
  const head = c.commits[3]!;
  // A reusable workflow's run belongs to its caller, even on a push to main.
  const candidate = run(head, { id: 200, path: ".github/workflows/checks-verified-main.yml" });
  for (const [native, outcome, state] of [
    [[], "undecided", undefined],
    [[run(head, { conclusion: "cancelled" })], "undecided", undefined],
    [[run(head, { conclusion: "failure" })], "failure", "failure"],
    [[run(head)], "success", "success"],
  ] as const) {
    const gh = github();
    gh.runs.push(list(candidate, ...native));
    const result = await fullFlow(options(c, gh, IOS(), { androidOnGithub: { wait: 20, every: 1 } }));
    assert.equal(result.outcome, outcome);
    assert.equal(gh.latest(head)?.state, state);
    assert.ok(gh.calls.some(({ path }) => path ===
      `repos/iamreal-tw/iamreal/actions/workflows/android-flow.yml/runs?head_sha=${head}&event=push&branch=main&per_page=100`));
  }
});

test("full-flow: of several runs of main's push on the commit the latest counts, and one running again has no result until it ends", async (t) => {
  const c = checkout(t);
  const head = c.commits[3]!;
  const gh = github();
  gh.runs.push(list(run(head, { id: 101 }), run(head, { id: 102, conclusion: "failure" }), run(head, { id: 100 })));
  assert.equal(androidRun(gh.api, head)!.id, 102);
  assert.equal((await fullFlow(options(c, gh, IOS(), ON_GITHUB))).outcome, "failure");
  // Started again, then passed (the same ID, the next attempt), and the flow run again by hand: the status and the issue follow.
  gh.runs.splice(0, 1, list(run(head, { id: 101 }), run(head, { id: 102, status: "in_progress", conclusion: null })), list(run(head, { id: 101 }), run(head, { id: 102 })));
  assert.equal((await fullFlow(options(c, gh, IOS(), { ...ON_GITHUB, force: true }))).outcome, "success");
  assert.equal(gh.latest(head)!.state, "success");
  assert.equal(gh.issues[0]!.state, "closed");
  assert.equal(gh.runs.length, 1);
});

test("full-flow: with no result of Android's run nothing is written: cancelled, not there, not ended, or not to be read", async (t) => {
  const c = checkout(t);
  const head = c.commits[3]!;
  const ran = join(c.dir, "ran");
  // Cancelled before it starts (GitHub keeps only the latest of the runs that wait): the iPhone's flow is not run for nothing.
  for (const conclusion of ["cancelled", "skipped", "neutral", "stale", "action_required", "something_new", null]) {
    const gh = github();
    gh.runs.push(list(run(head, { conclusion })));
    const r = await fullFlow(options(c, gh, IOS(`touch ${ran}`), ON_GITHUB));
    assert.deepEqual([r.outcome, r.steps], ["undecided", []], String(conclusion));
    assert.deepEqual(gh.writes(), []);
    assert.ok(!existsSync(ran));
  }
  // Cancelled while the iPhone's runs.
  const later = github();
  later.runs.push(list(run(head, { status: "pending", conclusion: null })), list(run(head, { conclusion: "cancelled" })));
  const r = await fullFlow(options(c, later, IOS(), ON_GITHUB));
  assert.deepEqual([r.outcome, r.steps.map((s) => s.state)], ["undecided", ["passed", "passed", "undecided"]]);
  assert.deepEqual(later.writes(), []);
  // Nothing that ends before the wait does.
  const answers: Record<string, () => unknown> = {
    "no run": list(),
    "still running": list(run(head, { status: "in_progress", conclusion: null })),
    // "success" of a run that has not ended is no result.
    "running, with a conclusion": list(run(head, { status: "in_progress" })),
    "an error": () => {
      throw new Error("gh: HTTP 503");
    },
    "not a list of runs": () => ({ message: "Not Found" }),
    nothing: () => null,
  };
  for (const [what, answer] of Object.entries(answers)) {
    const gh = github();
    gh.runs.push(answer);
    const said: string[] = [];
    assert.equal((await fullFlow(options(c, gh, IOS(), { androidOnGithub: { wait: 20, every: 1 }, say: (l) => said.push(l) }))).outcome, "undecided", what);
    assert.deepEqual(gh.writes(), [], what);
    assert.match(said.join("\n"), /no result, and the wait is over/, what);
  }
  // An error that passes is only a delay.
  const back = github();
  back.runs.push(answers["an error"]!, answers["an error"]!, list(run(head)));
  assert.equal((await fullFlow(options(c, back, IOS(), ON_GITHUB))).outcome, "success");
});

test("full-flow: with Android's flow run here (--local-android), GitHub is not asked for its runs", async (t) => {
  const c = checkout(t);
  const gh = github();
  assert.equal((await fullFlow(options(c, gh, STEPS("true")))).outcome, "success");
  assert.deepEqual(gh.calls.filter((x) => x.path.includes("/actions/")), []);
});

test("full-flow: --dry-run runs the steps and writes nothing to GitHub, printing what it would have written", async (t) => {
  const c = checkout(t);
  const gh = github();
  const said: string[] = [];
  const r = await fullFlow(options(c, gh, STEPS("exit 1"), { dryRun: true, say: (l) => said.push(l) }));
  assert.equal(r.outcome, "failure");
  assert.deepEqual(gh.writes(), []);
  const printed = said.join("\n");
  assert.match(printed, /--dry-run, not written: POST repos\/iamreal-tw\/iamreal\/issues\n/);
  assert.match(printed, /--dry-run, not written: POST repos\/iamreal-tw\/iamreal\/statuses\/[0-9a-f]{40}\n/);
  assert.match(printed, /"state": "failure"/);
});

test("full-flow: a step that takes too long is stopped with what it started, and is a failure with no exit code", async (t) => {
  const c = checkout(t);
  const gh = github();
  const started = Date.now();
  const r = await fullFlow(options(c, gh, [sh("slow", "sleep 600 & wait")], { stepTimeout: 300 }));
  assert.ok(Date.now() - started < 10_000);
  assert.deepEqual(r.steps.map((s) => [s.state, s.code]), [["failed", undefined]]);
  assert.match(gh.issues[0]!.body, /`slow`：the step slow，沒有跑完（超過時間上限，或指令啟動不了）/);
  // A command that is not there is the same.
  const none = await fullFlow(options(c, gh, [{ name: "none", what: "nothing", cwd: ".", command: [join(c.dir, "no-such-command")] }], { force: true }));
  assert.deepEqual(none.steps.map((s) => [s.state, s.code]), [["failed", undefined]]);
});

test("full-flow: the lock's command is put before every step's, and the emulator is started for the step that names it and stopped after it", async (t) => {
  const c = checkout(t);
  const gh = github();
  const seen = join(c.dir, "seen");
  const lock = join(c.dir, "lock");
  writeFileSync(lock, `#!/bin/sh\necho "lock: $*" >> ${seen}\nshift 2\nexec "$@"\n`, { mode: 0o755 });
  const emulator = {
    start: async (log: string) => {
      writeFileSync(seen, `emulator started (${log.endsWith("emulator.log")})\n`, { flag: "a" });
      return async () => writeFileSync(seen, "emulator stopped\n", { flag: "a" });
    },
  };
  const r = await fullFlow(options(c, gh, [sh("install", `echo install >> ${seen}`), sh("android", `echo android >> ${seen}`, { emulator: true })], { lock: [lock, "run", "--"], emulator }));
  assert.equal(r.outcome, "success");
  assert.deepEqual(readFileSync(seen, "utf8").trim().split("\n"), [`lock: run -- sh -c echo install >> ${seen}`, "install", "emulator started (true)", `lock: run -- sh -c echo android >> ${seen}`, "android", "emulator stopped"]);

  // An emulator that does not start: the step fails without running, and the log says why.
  const failing = { start: async () => Promise.reject(new Error("no such AVD")) };
  const f = await fullFlow(options(c, gh, [sh("android", `echo android >> ${seen}`, { emulator: true })], { emulator: failing, force: true }));
  assert.deepEqual(f.steps.map((s) => s.state), ["failed"]);
  assert.equal(readFileSync(f.steps[0]!.log, "utf8"), "the emulator did not start: no such AVD\n");
  assert.equal(readFileSync(seen, "utf8").trim().split("\n").length, 6);
});

test("full-flow: it stops before running anything when HEAD is not main's, a tracked file is changed, or a run is going on", async (t) => {
  const c = checkout(t);
  const gh = github();
  const ran = join(c.dir, "ran");
  const one = [sh("install", `touch ${ran}`)];

  // A run that is going on (this process) is not joined; one whose process is gone is.
  mkdirSync(c.logs, { recursive: true });
  writeFileSync(join(c.logs, "running.pid"), `${process.pid}\n`);
  await assert.rejects(fullFlow(options(c, gh, one)), /another run is going on/);
  assert.ok(!existsSync(ran));

  writeFileSync(join(c.repo, "file"), "changed");
  await assert.rejects(fullFlow(options(c, gh, one)), /has changes to tracked files/);
  git(c.repo, "checkout", "--quiet", "file");
  // A file that is not tracked (a build's output) is no change.
  writeFileSync(join(c.repo, "built"), "");

  git(c.repo, "switch", "--quiet", "-c", "elsewhere");
  writeFileSync(join(c.repo, "file"), "on a branch");
  git(c.repo, "commit", "--quiet", "-am", "on a branch");
  await assert.rejects(fullFlow(options(c, gh, one)), /is not in origin\/main's history/);
  assert.ok(!existsSync(ran));
  assert.deepEqual(gh.writes(), []);

  git(c.repo, "switch", "--quiet", "main");
  writeFileSync(join(c.logs, "running.pid"), "999999\n");
  assert.equal((await fullFlow(options(c, gh, one))).outcome, "success");
  assert.ok(existsSync(ran));
  assert.ok(!existsSync(join(c.logs, "running.pid")));
});

test("full-flow: what goes into an issue from this computer and from commits", () => {
  // The home directory is written as ~.
  assert.equal(shown(join(homedir(), "Library", "Logs", "x.log")), "~/Library/Logs/x.log");
  assert.equal(shown("/tmp/x.log"), "/tmp/x.log");
  // A merge names its pull request; another commit is its SHA and subject, with no mention and no markup of its own.
  assert.equal(merged("0123456789abcdef0123456789abcdef01234567\tMerge pull request #831 from iamreal-tw/chore/ci-retries"), "#831");
  assert.equal(merged("0123456789abcdef0123456789abcdef01234567\tThanks @alice for `x` <!-- y -->"), "01234567 Thanks alice for x !-- y --");
  assert.equal(marker("abc", [{ name: "android", what: "", state: "failed", log: "" }, { name: "ios", what: "", state: "failed", log: "" }]), "<!-- full-flow abc android,ios -->");
});

test("full-flow: the Android test reads the emulator ANDROID_SERIAL names, the one the run starts", () => {
  assert.match(readFileSync(join(import.meta.dirname, "..", "..", "android", "test", "emulator.ts"), "utf8"), /ANDROID_SERIAL: serial/);
});

test("full-flow: the real steps are each app's flow as its documents have it, each after what it needs", () => {
  // Android's are run here only with --local-android; without, its result is GitHub's.
  assert.deepEqual(steps("id=A-SIMULATOR", { withAndroid: false }).map((s) => [s.name, s.after]), [["install", undefined], ["ios-setup", "install"], ["ios", "ios-setup"]]);
  const real = steps("id=A-SIMULATOR", { withAndroid: true });
  assert.deepEqual(real.map((s) => [s.name, s.after]), [["install", undefined], ["android-setup", "install"], ["android", "android-setup"], ["ios-setup", "install"], ["ios", "ios-setup"]]);
  const backend = (kinds: string): string[] => ["node", "--experimental-strip-types", "test/app-backend.ts", kinds, "--"];
  const androidSetup = real.find((s) => s.name === "android-setup")!;
  assert.match(androidSetup.command[2]!, /circuits\/card-proof\/rebuild\.sh/);
  assert.match(androidSetup.command[2]!, /--bin iamreal-crl-root/);
  assert.match(androidSetup.command[2]!, /verifier\/spartan-verify\/Cargo.toml/);
  const android = real.find((s) => s.name === "android")!;
  assert.deepEqual([android.cwd, android.emulator, android.command], ["web", true, ["node", "--experimental-strip-types", "../android/test/flow.ts"]]);
  const ios = real.find((s) => s.name === "ios")!;
  assert.deepEqual([ios.cwd, ios.command], ["web", [...backend("first,refresh,refresh,refresh,switch,first,withdraw,switch,withdraw"), "xcodebuild", "test", "-project", "../ios/IamrealApp.xcodeproj", "-scheme", "IamrealApp", "-destination", "id=A-SIMULATOR", "-derivedDataPath", "../ios/build"]]);
  // The two apps' documents give the same commands.
  const document = (app: string, file: string): string => readFileSync(join(import.meta.dirname, "..", "..", app, "docs", file), "utf8");
  assert.ok(document("android", "build.md").includes("\nnode --experimental-strip-types ../android/test/flow.ts\n"));
  assert.ok(document("ios", "build-and-test.md").includes("test/app-backend.ts first,refresh,refresh,refresh,switch,first,withdraw,switch,withdraw -- \\\n  xcodebuild test -project ../ios/IamrealApp.xcodeproj -scheme IamrealApp"));
});

test("run.sh: it brings the checkout to origin/main and starts full-flow.ts with its arguments, and leaves the checkout alone while a run is going on", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-full-flow-run-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // main's repository, with run.sh in it, and the schedule's clone of it, one commit behind.
  const origin = join(dir, "origin");
  mkdirSync(join(origin, ".github", "full-flow"), { recursive: true });
  git(origin, "init", "--quiet", "--initial-branch=main");
  writeFileSync(join(origin, ".github", "full-flow", "run.sh"), readFileSync(join(import.meta.dirname, "..", "..", ".github", "full-flow", "run.sh")), { mode: 0o755 });
  git(origin, "add", ".");
  git(origin, "commit", "--quiet", "-m", "first");
  const clone = join(dir, "clone");
  git(dir, "clone", "--quiet", origin, clone);
  const behind = git(clone, "rev-parse", "HEAD");
  writeFileSync(join(origin, "file"), "next");
  git(origin, "add", ".");
  git(origin, "commit", "--quiet", "-m", "second");
  const head = git(origin, "rev-parse", "HEAD");
  // node, replaced: it writes down its arguments and the commit that is checked out when it starts.
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const started = join(dir, "started");
  writeFileSync(join(bin, "node"), `#!/bin/sh\necho "$* at $(git rev-parse HEAD) in $(pwd -P)" >> ${started}\n`, { mode: 0o755 });
  const logs = join(dir, "logs");
  mkdirSync(logs);
  const run = (...args: string[]) => spawnSync("bash", [join(clone, ".github", "full-flow", "run.sh"), ...args], { cwd: dir, encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH ?? ""}`, HOME: dir, IAMREAL_FULL_FLOW_LOGS: logs } });

  // A run is going on (this process): nothing moves, nothing starts.
  writeFileSync(join(logs, "running.pid"), `${process.pid}\n`);
  const waiting = run();
  assert.equal(waiting.status, 0, waiting.stderr);
  assert.match(waiting.stdout, /a run is going on/);
  assert.equal(git(clone, "rev-parse", "HEAD"), behind);
  assert.ok(!existsSync(started));

  // A file left by a run whose process is gone, or one with no number in it, does not hold it back.
  for (const [left, args] of [["999999\n", ["--force"]], ["", ["--dry-run"]]] as const) {
    writeFileSync(join(logs, "running.pid"), left);
    const r = run(...args);
    assert.equal(r.status, 0, r.stderr);
  }
  assert.equal(git(clone, "rev-parse", "HEAD"), head);
  assert.deepEqual(readFileSync(started, "utf8").trim().split("\n"), ["--force", "--dry-run"].map((a) => `--experimental-strip-types .github/full-flow/full-flow.ts ${a} at ${head} in ${realpathSync(clone)}`));
});
