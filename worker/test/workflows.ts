// The checks of the GitHub Actions workflows (.github/workflows/), as a
// function from the files' text to the problems found, so that
// test/workflows.test.ts can run it on the real files and on altered copies.
//
// What it is: a guard against slips and against plain changes to what
// ADR-0029, ADR-0036, ADR-0025 (the daily re-verification holds no key of
// the back end) and CONTRIBUTING.md ("部署會執行到的東西") require, in the two
// levels of CONTRIBUTING.md (LEVEL_ONE and LEVEL_TWO, below).
//
// Level one, the workflows that build and deploy the sites, upload, re-verify every day and
// re-run the iOS check: deploy credentials are scoped to their upload
// steps and isolated traffic observations, and the deploy jobs do not run package install scripts. The
// keys of the apps' uploads are only in the
// upload jobs, which build nothing (upload-android.yml,
// upload-android-test.yml: in the env of the two steps that use them;
// upload-ios.yml, upload-ios-test.yml: the distribution certificate and the
// profile in the env of the two steps that use them, the App Store Connect
// key in the last step). For these it is a whitelist: the files are read by
// a reader of a small part of YAML (below), anything outside that part is a
// problem, the files hold printable ASCII only, and how each is triggered
// and every job of each must be exactly what is written here (the
// production apps' uploads with a first job that lets only a tested commit
// be built; rerun-ios.yml's one job is the only one whose GITHUB_TOKEN can
// write to Actions).
//
// Level two, the workflows that only run checks, on pull requests and on
// main: what their jobs run is not written here. They are read by the same
// reader and held to this: no line with the word "secrets"; a token that can
// only read; every action one of a short list
// at a fixed commit; no pull_request_target; only cache.yml can save a
// cache, and only on a push to an allowed branch; the checks main requires are there
// under their ids; the paths they run by are the lists written here.
//
// What it is not: a replacement for reading every line of a change to
// these files, which CONTRIBUTING.md requires. It does not see:
// - what the workflows of level two run, and whether a job of theirs can
//   pass when what it runs fails, is skipped or is left out: they run the
//   repository's code, by design, with no secret and a token that can only
//   read. Who changes them and who reviews the change read each line;
// - what the commands of cache.yml leave in the caches it saves: they run
//   the code of the branch pushed (the builds of device-core/ and android/), and every
//   later check that restores a cache builds on what that run left in it;
// - what the scripts the two Android uploads run do (android-version.sh,
//   android-sign.sh, play-upload.sh): test/upload-android.test.ts runs them,
//   with curl replaced, and Google Play's own answers are seen only on GitHub;
// - what tested-commit.sh, the first job of the production apps' uploads,
//   does: test/tested-commit.test.ts runs it in a repository it makes, with
//   curl replaced, and GitHub's own answers are seen only on GitHub;
// - what rerun-ios.sh, which rerun-ios.yml runs with a token that can write
//   to Actions, does: test/rerun-ios.test.ts runs it, with curl replaced, and
//   GitHub's own answers are seen only on GitHub;
// - what gradle-retry.sh, which every job that runs Gradle runs it through,
//   does: test/gradle-retry.test.ts runs it, with Gradle replaced;
// - what android-flow.sh and android-emulator.sh do:
//   test/android-flow.test.ts runs android-flow.sh with the flow replaced,
//   and android-emulator.sh is seen to work only on GitHub;
// - what reverify.yml runs: the repository's Go (the build of
//   iamreal-verify) and reverify.sh, with no secret, a token that can only
//   read and no cache; test/workflows.test.ts runs the script with
//   iamreal-verify replaced, and what the command itself checks is Go's
//   to test (cmd/iamreal-verify);
// - what the build jobs of upload-ios.yml and upload-ios-test.yml make (ios/build-core.sh,
//   ios/archive.sh, Xcode and cargo on the repository's code): its archive
//   is what gets signed and uploaded; ios/check-archive.sh looks for the
//   known ways the wrong build could get in, not for everything;
// - what the code run by the build job (scripts/build-deploy.ts and what it
//   imports) does: its output is what gets uploaded; its checks
//   (scripts/deploy-build-checks.ts) look for the known ways the test
//   build could get in, not for everything;
// - what the pinned actions do at their commits, what the lockfile resolves
//   to (wrangler, its dependencies), what pnpm 10.16.1 on npm is (no hash
//   is checked), and the parts of the repository the deploy job reads:
//   wrangler.jsonc, pnpm-workspace.yaml, pnpm-lock.yaml (some of this is
//   checked by test/workflows.test.ts, not all);
// - a difference between this reader and the YAML parser GitHub uses, for
//   a file inside the part of YAML read here. The part is kept small (no
//   flow style, quoted keys, anchors, tags, block or multi-line scalars,
//   escapes in double quotes or tabs; in the workflows of level one, no
//   byte outside printable ASCII, comments included) to make such a
//   difference unlikely; it is not proven
//   absent. One was found and closed: this reader once took spaces outside
//   ASCII (U+00A0, U+3000, U+2003, ...) for spaces, so a line of them
//   followed by `#` read here as a comment, while libyaml, which takes only
//   ASCII space for a space, read it as the next line of the value above
//   and folded the command after the `#` into a `run`. Only the ASCII space
//   (0x20) counts as a space here now, in both levels, and in a workflow of
//   level one every byte outside printable ASCII is a problem.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { hidingRemoteValues, uploadArgs, WRANGLER_QUIET } from "../scripts/deploy.ts";
import { uploadArgs as studioUploadArgs } from "../../studio/scripts/deploy.ts";
import { PARTS } from "../../android/test/parts.ts";
import circuitPaths from "../../.github/circuits-paths.json" with { type: "json" };

/** A value of the part of YAML read here: a plain or quoted string, nothing (`key:` with nothing under it), a list or a map. */
export type Yaml = string | null | Yaml[] | { [key: string]: Yaml };
type YamlMap = { [key: string]: Yaml };

interface Line {
  readonly n: number;
  readonly indent: number;
  readonly text: string;
}

const KEY = /^([A-Za-z_][A-Za-z0-9_-]*):(?: (.*))?$/;

// Only the ASCII space (0x20) is a space here: not trim*(), not \s, which take Unicode spaces too.
/** How many spaces `s` starts with. */
const leadingSpaces = (s: string): number => /^ */.exec(s)![0].length;
/** `s` without the spaces it ends with. */
const withoutTrailingSpaces = (s: string): string => s.replace(/ +$/, "");
/** Whether `s` is only spaces, or spaces then `#`: a blank line or a comment. */
const isBlankOrComment = (s: string): boolean => /^ *(#.*)?$/.test(s);

/** A scalar after `key: ` or `- `, with its comment taken off. Throws for anything outside the part of YAML read here. */
function scalar(raw: string, n: number): string {
  const s = withoutTrailingSpaces(raw);
  // YAML drops the spaces before a value; here they would stay in it, and `on:  pull_request_target` would read as another event's name.
  if (s.startsWith(" ")) throw new Error(`line ${n}: more than one space before a value`);
  const rest = (after: string): void => {
    if (!/^( +#.*)?$/.test(after)) throw new Error(`line ${n}: something after the quoted value: ${after}`);
  };
  if (s.startsWith("'")) {
    let j = 1;
    let value = "";
    for (;;) {
      if (j >= s.length) throw new Error(`line ${n}: a single-quoted value is not closed on its line`);
      if (s[j] === "'" && s[j + 1] === "'") {
        value += "'";
        j += 2;
      } else if (s[j] === "'") break;
      else value += s[j++];
    }
    rest(s.slice(j + 1));
    return value;
  }
  if (s.startsWith('"')) {
    const end = s.indexOf('"', 1);
    if (end < 0) throw new Error(`line ${n}: a double-quoted value is not closed on its line`);
    const value = s.slice(1, end);
    if (value.includes("\\")) throw new Error(`line ${n}: an escape in a double-quoted value`);
    rest(s.slice(end + 1));
    return value;
  }
  if (/^[[\]{}&*!|>%@`,?#-]/.test(s) || s === "") throw new Error(`line ${n}: a value written in a way not read here: ${s}`);
  const value = s.replace(/ +#.*$/, "");
  if (/: |:$/.test(value)) throw new Error(`line ${n}: a plain value with ": " in it`);
  return value;
}

/**
 * Reads `text`, a file in the small part of YAML described above, into a
 * value. Throws, naming the line, for anything outside that part.
 */
export function readYaml(text: string, onlyAscii = true): Yaml {
  // Printable ASCII and newlines only, comments included: no tab, carriage return, byte-order
  // mark, character some parsers take for a line break, or space other than 0x20. Without
  // `onlyAscii` (the workflows of level two), other characters outside ASCII may be there: none
  // of them is a space or the end of a line to this reader or to libyaml.
  const bad = (onlyAscii ? /[^\x20-\x7e\n]/ : /[\x00-\x09\x0b-\x1f\x7f\u0085\u2028\u2029\ufeff]/).exec(text);
  if (bad) throw new Error(`line ${text.slice(0, bad.index).split("\n").length}: a character ${onlyAscii ? "outside printable ASCII" : "that is not printable, or that some parsers take for the end of a line"} (U+${bad[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")})`);
  const lines: Line[] = [];
  for (const [i, raw] of text.split("\n").entries()) {
    if (isBlankOrComment(raw)) continue;
    const indent = leadingSpaces(raw);
    lines.push({ n: i + 1, indent, text: withoutTrailingSpaces(raw.slice(indent)) });
  }
  if (lines.length === 0) throw new Error("an empty file");

  function block(i: number, indent: number): [Yaml, number] {
    return lines[i]!.text === "-" || lines[i]!.text.startsWith("- ") ? list(i, indent) : map(i, indent);
  }

  /** The value after `key:` or a list item: the block under it if the next line is deeper, else nothing. */
  function under(i: number, indent: number): [Yaml, number] {
    const next = lines[i + 1];
    return next !== undefined && next.indent > indent ? block(i + 1, next.indent) : [null, i + 1];
  }

  function noDeeperLine(i: number, indent: number): void {
    const next = lines[i];
    if (next !== undefined && next.indent > indent) throw new Error(`line ${next.n}: a line deeper than a value on the line before it`);
  }

  function map(i: number, indent: number): [Yaml, number] {
    const out: YamlMap = {};
    while (i < lines.length && lines[i]!.indent === indent) {
      const line = lines[i]!;
      const m = KEY.exec(line.text);
      if (!m) throw new Error(`line ${line.n}: not \`key:\` or \`key: value\`: ${line.text}`);
      const key = m[1]!;
      if (Object.hasOwn(out, key)) throw new Error(`line ${line.n}: ${key} twice`);
      let value: Yaml;
      if (m[2] === undefined) [value, i] = under(i, indent);
      else {
        value = scalar(m[2], line.n);
        i++;
        noDeeperLine(i, indent);
      }
      out[key] = value;
    }
    return [out, i];
  }

  function list(i: number, indent: number): [Yaml, number] {
    const out: Yaml[] = [];
    while (i < lines.length && lines[i]!.indent === indent) {
      const line = lines[i]!;
      if (!line.text.startsWith("- ")) throw new Error(`line ${line.n}: a list item that is not \`- something\`: ${line.text}`);
      const item = line.text.slice(2);
      if (KEY.test(item)) {
        // `- key: …` starts a map whose keys are at the column of `key`.
        lines[i] = { n: line.n, indent: indent + 2, text: item };
        const [value, next] = map(i, indent + 2);
        out.push(value);
        i = next;
      } else {
        out.push(scalar(item, line.n));
        i++;
        noDeeperLine(i, indent);
      }
    }
    return [out, i];
  }

  if (lines[0]!.indent !== 0) throw new Error(`line ${lines[0]!.n}: the first line is indented`);
  const [value, end] = block(0, 0);
  if (end < lines.length) throw new Error(`line ${lines[end]!.n}: indented in a way that fits no block above it`);
  return value;
}

/** The actions a workflow may use: each at one commit, with the version that commit is. */
export const ACTIONS: Readonly<Record<string, { readonly sha: string; readonly version: string }>> = {
  "actions/checkout": { sha: "3d3c42e5aac5ba805825da76410c181273ba90b1", version: "v7.0.1" },
  "actions/setup-node": { sha: "949feb2413d6458794dcd2491c4babbbce0c15c1", version: "v7.1.0" },
  "actions/setup-go": { sha: "b7ad1dad31e06c5925ef5d2fc7ad053ef454303e", version: "v7.0.0" },
  "actions/upload-artifact": { sha: "cf430e030ddbb5b0abf93d22962f4752f3646cd9", version: "v7.0.2" },
  "actions/download-artifact": { sha: "9000827ccba6bdab643e8b6fd33ac0654aef8333", version: "v8.0.2" },
  // One repository, one commit: `actions/cache` restores and has a step after the job that saves;
  // `actions/cache/restore` only restores, and `actions/cache/save` only saves.
  // Which workflow may use which: CACHE_MODE, below.
  "actions/cache": { sha: "55cc8345863c7cc4c66a329aec7e433d2d1c52a9", version: "v6.1.0" },
  "actions/cache/restore": { sha: "55cc8345863c7cc4c66a329aec7e433d2d1c52a9", version: "v6.1.0" },
  "actions/cache/save": { sha: "55cc8345863c7cc4c66a329aec7e433d2d1c52a9", version: "v6.1.0" },
};

/**
 * Files at the root that are not in the repository now, and that would
 * change every check if a pull request added one: where and how pnpm
 * installs (.npmrc, .pnpmfile.cjs, a package.json at the root), the Go
 * workspace (go.work), a cargo configuration every cargo run below the
 * root would read (.cargo/config.toml), and how git checks files out
 * (.gitattributes). A pattern for a file that is not there matches the pull
 * request that adds it.
 */
export const ROOT_FILES_PATHS: readonly string[] = circuitPaths.rootFiles;
/**
 * The paths whose change runs the browser tests (checks-browser.yml,
 * `on.pull_request.paths`), exactly. Each is a pattern of GitHub's (`**`
 * matches any characters, `/` included; a pattern matches the whole path
 * from the repository's root:
 * https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onpushpull_requestpull_request_targetpathspaths-ignore).
 * test/workflows.test.ts checks that every top-level directory and file the
 * browser tests use is here. spec/ is here though the check does not find
 * it used: the page's rules and their answers change together. worker/ is
 * here since the tests run against the Worker (#69), and studio/ since one of them walks the designers' studio (#767).
 * circuits/package.json is here as a package of the workspace: the job
 * runs `pnpm install --frozen-lockfile`, which compares the lockfile with
 * every package's package.json (the other four are in directories listed
 * whole). And ROOT_FILES_PATHS, as in the lists of the required checks: the
 * job installs with pnpm, builds Go and checks files out.
 */
export const BROWSER_PATHS: readonly string[] = [
  "web/**",
  "protocol/**",
  "design/**",
  "spec/**",
  "worker/**",
  "device-core/**",
  "studio/**",
  "verifier/**",
  "prooflog/**",
  "crl/**",
  "cmd/**",
  "go.mod",
  "go.sum",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "circuits/**",
  "device-core/**",
  ...ROOT_FILES_PATHS,
  ".github/workflows/browser-fonts.sh",
  ".github/workflows/cache-summary.py",
  ".github/workflows/checks-browser.mjs",
  ".github/workflows/checks-browser.yml",
];

export const BROWSER_SELECTOR = ".github/workflows/checks-browser.mjs";

/** The selector receives git diff -z on PRs and no paths on main or manual runs. */
export function browserSelection(...paths: string[]) {
  const output = execFileSync(process.execPath, [join(import.meta.dirname, "../..", BROWSER_SELECTOR)], {
    input: paths.map(path => path + "\0").join(""), encoding: "utf8",
  });
  const values = Object.fromEntries(output.trim().split("\n").map(line => line.split("=")));
  return { parts: JSON.parse(values.tests) as string[], screens: values.screens, pages: values.pages };
}

/** Explicit PR allowlist. Main verification always runs the full iOS check (#1709, .github/docs/README.md). */
export const IOS_PATHS: readonly string[] = [
  "ios/**",
  "device-core/**",
  "circuits/card-proof/**",
  "circuits/sha256.sh",
  "circuits/download.sh",
  "spec/proof-verification.md",
  "spec/vectors/**",
  "design/copy/app.json",
  "design/copy/app.md",
  "design/copy/card-proof.json",
  "design/copy/card-proof.md",
  "design/copy/card-proof/**",
  "design/fonts/GenRyuMin2TW-B.otf",
  "design/motion/hang.json",
  "design/motion/sense.json",
  "design/tokens.json",
  "design/face-contract.json",
  "design/screens/proof-og-image.png",
  "design/screens/proof-og-image-over.png",
  "docs/api/card-proof/face-preview.md",
  "web/circuits/**",
  "web/scripts/build-wasm.sh",
  "web/test/app-backend.ts",
  "web/test/verify-ios-proofs.ts",
  "worker/test/ios-proof-recording.ts",
  "worker/src/api.ts",
  "worker/src/submission.ts",
  "worker/src/record-proof.ts",
  "worker/src/proof-log.ts",
  "worker/src/slot-json.ts",
  "worker/src/settings.ts",
  "worker/src/min-app.ts",
  "worker/src/rate-limit.ts",
  "worker/src/starts.ts",
  "worker/src/card-proofs-switch.ts",
  "worker/src/page-data.ts",
  "worker/src/card-faces.ts",
  "worker/src/face-copies.ts",
  "worker/src/counts.ts",
  "worker/src/feedback.ts",
  "protocol/**",
  ".cargo/config.toml",
  ".gitattributes",
  ".github/workflows/cache.yml",
  ".github/workflows/cache-summary.py",
  ".github/workflows/checks-ios.yml",
];

/**
 * The pull request paths for checks-circuits.yml (#247). The check rebuilds
 * the circom circuits and reads their standard answers. Keep the existing
 * triggers for the archived materials and workspace files. The path test
 * verifies referenced files and detects gaps in this list.
 */
export const CIRCUITS_PATHS: readonly string[] = [...circuitPaths.inputs, ...ROOT_FILES_PATHS, circuitPaths.workflow];
/**
 * The runner of the iOS check, and the one Xcode it builds with, by its path
 * on that runner's image (.github/docs/README.md gives the sources).
 */
export const IOS_RUNNER = "xcode-27";
export const IOS_DEVELOPER_DIR = "/Applications/Xcode_27.2.app/Contents/Developer";
/**
 * The job that decides what a pull request's changed files call for, by that
 * name in two workflows: in checks.yml, which required checks run (#206); in
 * checks-ios.yml, whether the simulator and archive jobs run their reverse tests (#1084).
 */
export const CHANGES_JOB = "changes";
export const NODE_VERSION = "26.15.1";
export const PNPM_VERSION = "10.16.1";
/** How every job installs pnpm: from npm's registry, named here so no `.npmrc` can point elsewhere, running no install script. */
export const INSTALL_PNPM = `npm install --global --ignore-scripts --registry=https://registry.npmjs.org/ pnpm@${PNPM_VERSION}`;

/**
 * The script every job that runs Gradle runs it through, from android/:
 * it runs Gradle again when it failed resolving a plugin or a library,
 * four runs at most, and on any other failure stops at once. With
 * GRADLE_CACHE_RESTORED=true it first runs Gradle with --offline, which
 * asks no repository for anything (#825; test/gradle-retry.test.ts runs it).
 */
export const GRADLE_RETRY_SCRIPT = "gradle-retry.sh";
/** How a job runs the Gradle wrapper of the repository, with the runner's JDK 17, through GRADLE_RETRY_SCRIPT, with these arguments after --no-daemon. */
export const gradlewThroughRetry = (args: string): string => `JAVA_HOME="$JAVA_HOME_17_X64" bash ../.github/workflows/${GRADLE_RETRY_SCRIPT} ./gradlew --no-daemon ${args}`;
/** How that job gets the NDK, the platform and the build tools android/app/build.gradle.kts names, with the SDK manager the runner has. */
export const ANDROID_SDK_PARTS = '$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager "ndk;29.0.14206865" "platforms;android-36" "build-tools;36.0.0" > /dev/null';
/**
 * The Gradle the wrapper downloads and the SHA-256 it checks the download
 * against, and the SHA-256 of the wrapper's own jar in the repository, which
 * android/gradlew (a shell script, read like any other of the repository)
 * starts. Both are the ones Gradle publishes
 * for this version (https://gradle.org/release-checksums/);
 * test/workflows.test.ts checks the files of android/gradle/wrapper/ against them.
 */
export const GRADLE_VERSION = "9.9.1";
export const GRADLE_DISTRIBUTION_SHA256 = "d8a18a7a841dd5df825d35a685fad6f2d7f12ac0c280e57b67c27b4a520ba228";
export const GRADLE_WRAPPER_JAR_SHA256 = "621008afc4f5d59357fcf06ffa644dd5aade5e091bdc363742710445f73cdaf8";

const deployArtifact = (name: string): string => name + "-${{ env.DEPLOY_SHA }}-${{ github.run_id }}-${{ github.run_attempt }}";
/** What each action may be given, exactly. */
const WITH: Readonly<Record<string, YamlMap>> = {
  "actions/checkout": { "persist-credentials": "false" },
  "actions/setup-node": { "node-version": NODE_VERSION, "package-manager-cache": "false" },
  "actions/setup-go": { "go-version-file": "go.mod", cache: "false" },
  "actions/upload-artifact": { name: deployArtifact("worker-build"), path: "${{ runner.temp }}/worker-build", "if-no-files-found": "error" },
  "actions/download-artifact": { name: deployArtifact("worker-build"), path: "${{ runner.temp }}/worker-build" },
};

/**
 * The second artifact of a deploy: the card proof page, which the build job
 * builds and checks in worker/site/proof/ of its checkout
 * (scripts/build-deploy.ts) and the deploy job puts at the same place of
 * its own, where wrangler finds it among the files of Static Assets
 * (wrangler.jsonc, `assets.directory`).
 */
const PROOF_PAGE_ARTIFACT: YamlMap = { name: deployArtifact("proof-page"), path: "worker/site/proof" };

export const IOS_PROOF_RESULTS = {
  CARD_PROOF: "${{ needs.ios-card-proof.result }}",
  PROOF_VERIFICATION: "${{ needs.ios-card-proof-verify.result }}",
};

const uses = (action: string): string => `${action}@${ACTIONS[action]!.sha}`;
const step = (action: string): YamlMap => ({ uses: uses(action), with: WITH[action]! });

/**
 * The caches (#203, ADR-0029).
 *
 * Who may write one: only cache.yml, which runs on pushes to main. The others
 * are held to `cache-mode`, at the top of every workflow: `read` "allows
 * cache restores but prevents cache saves",
 * `none` "prevents all cache access"
 * (https://github.blog/changelog/2026-09-10-control-github-actions-cache-access-with-cache-mode),
 * and "Access is enforced with scoped cache tokens, so a job cannot restore
 * or save caches beyond the mode it is granted"
 * (https://docs.github.com/actions/reference/workflows-and-actions/workflow-syntax#cache-mode).
 * That is the boundary, and not which action a step uses: the commands of
 * checks.yml run a pull request's code, and code in a job can talk to the
 * cache service with the job's own token, without any action
 * (https://adnanthekhan.com/2024/12/21/cacheract-the-monster-in-your-build-cache/).
 * "Job-level settings override workflow-level settings" (the changelog), so
 * reject all overrides except the verified circuit call narrowing read to
 * none. The job and call are checked together. A mode left out is
 * a problem too: "If you omit `cache-mode`, a `read` or `write` default is
 * used based on the trigger type" (the syntax page).
 *
 * Under that, GitHub scopes a cache to the branch of the run that made it:
 * "Workflow runs can restore caches created in either the current branch or
 * the default branch (usually `main`)". Pull requests can also read their
 * base branch's caches. A cache created by a pull request run can only be
 * restored by reruns of that pull request.
 * (https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache).
 *
 * The actions follow the mode, so that the file says what it does:
 * android-flow.yml, checks.yml, checks-browser.yml, checks-ios.yml and ios-card-proof-nightly.yml (`read`) use only `actions/cache/restore`,
 * which "works similarly to the `cache` action except that it doesn't have a
 * post step to save the cache" (https://github.com/actions/cache/blob/v6.1.0/restore/README.md);
 * a workflow with `none` uses no cache action. A step that is not permitted
 * would not fail ("the cache step logs an informational message and
 * continues", the syntax page), so the wrong action would go unseen.
 *
 * CACHE_MODE: each workflow's `cache-mode`, exactly. A file not named here,
 * a new one too, must say `none`.
 */
export const CACHE_WORKFLOW = "cache.yml";
export const IOS_NIGHTLY_WORKFLOW = "ios-card-proof-nightly.yml";
const IOS_NIGHTLY_ON: Yaml = { schedule: [{ cron: "23 18 * * *" }], workflow_dispatch: null };

export const VERIFIED_MAIN = "checks-verified-main.yml";
export const CACHE_MODE: Readonly<Record<string, "read" | "write">> = { [VERIFIED_MAIN]: "read", "android-flow.yml": "read", "checks.yml": "read", "checks-browser.yml": "read", "checks-ios.yml": "read", [IOS_NIGHTLY_WORKFLOW]: "read", [CACHE_WORKFLOW]: "write" };
const cacheMode = (file: string): "read" | "write" | "none" => CACHE_MODE[file] ?? "none";
const CACHE_RESTORE = "actions/cache/restore";

/**
 * The steps that make a runner ready to build the Android app, in the build
 * job of its uploads. The android job of checks.yml, cache.yml and
 * android-flow.yml have the same steps, each in its own file.
 */
const ANDROID_SETUP: readonly YamlMap[] = [
  step("actions/setup-node"),
  { name: "Install the native witness build prerequisites", run: "sh android/install-ci-host-deps.sh" },
  { name: "Install the Rust of rust-toolchain.toml, with the targets of Android", "working-directory": "device-core", run: "rustup toolchain install && rustup target add aarch64-linux-android x86_64-linux-android" },
  { name: "Install the parts of the Android SDK that android/app/build.gradle.kts names", run: ANDROID_SDK_PARTS },
  { name: "Rebuild and check the G2 and G3 circuit artifacts", run: 'mkdir -p android/build && circuits/card-proof/rebuild.sh "$PWD/android/build/card-proof"' },
];
/**
 * Three steps test the iOS build checks themselves (#1084): check-app-test.sh
 * in ios-tests and check-archive-test.sh for both archives in ios-builds.
 * Both jobs wait for changes, which chooses the reverse tests by path.
 * If changes fails, both jobs are skipped and the aggregate ios check fails.
 * On main (a candidate) changes compares the commit with main before its
 * push (github.event.before; a retry by hand has none, and all three run),
 * and only check-app-test.sh follows its answer: the archive tests run every
 * time, and ios-card-proof-nightly.yml runs check-app-test.sh every night
 * (#1789). A change outside the list, or one in a push whose verification a
 * later push replaced while it waited, is then seen the next day at the
 * latest.
 *
 * The list: the two checks, their tests and the script that archives; what
 * the checks read besides the app and the sources of App/ (Config/, the
 * project file, the privacy manifest, the two bridging headers); the two
 * files of device-core/ that hold the name idc_testing_session_open, which
 * two cases of check-app-test.sh look for in the app; the
 * workflow; and the script that reads this list, these rules and their
 * tests. The last three are in no `paths` of checks-ios.yml, so they count
 * only in a pull request that runs the workflow for another file. The rest
 * of what check-app.sh reads (the other sources of ios/App/, device-core/,
 * the files the app carries) is left out on purpose: with it nearly every
 * pull request that runs the workflow would run the three steps. The cost: a
 * change to one of those can leave the check passing and a case of its test
 * not holding, and that is seen on main after the merge
 * (.github/docs/README.md).
 */
export const IOS_REVERSE_TESTS = "reverse-tests";
export const IOS_REVERSE_TESTS_PATHS: readonly string[] = [
  "ios/check-app.sh",
  "ios/check-app-test.sh",
  "ios/check-proving-key.py",
  "ios/check-archive.sh",
  "ios/check-archive-test.sh",
  "ios/archive.sh",
  "ios/Config/**",
  "ios/IamrealApp.xcodeproj/**",
  "ios/App/PrivacyInfo.xcprivacy",
  "ios/App/Bridge.h",
  "ios/Tests/Bridge.h",
  "device-core/prover/src/lib.rs",
  "device-core/include/iamreal_device_core_testing.h",
  ".github/workflows/checks-ios.yml",
  ".github/workflows/changed-paths.sh",
  "worker/test/workflows.ts",
  "worker/test/workflows.test.ts",
];
/**
 * The line of the upload step: the arguments of `uploadArgs` (scripts/deploy.ts), with wrangler kept quiet, and
 * what it prints of the Worker's settings at Cloudflare without their values (`hidingRemoteValues`).
 */
const CONTAINER_UPLOAD = "set -e -o pipefail; [[ \"$CLOUDFLARE_ACCOUNT_ID\" =~ ^[a-f0-9]{32}$ ]]; image=\"iamreal-proof-verifier:$DEPLOY_SHA\"; repository=\"registry.cloudflare.com/$CLOUDFLARE_ACCOUNT_ID/iamreal-proof-verifier\"; WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true node_modules/.bin/wrangler containers push \"$image\" --env-file=/dev/null; digests=$(docker image inspect --format '{{join .RepoDigests \"\\n\"}}' \"$repository:$DEPLOY_SHA\"); reference=$(printf '%s\\n' \"$digests\" | awk -v prefix=\"$repository@\" 'index($0, prefix) == 1'); if ! [[ \"$reference\" == \"$repository@\"* && \"${reference#*@}\" =~ ^sha256:[a-f0-9]{64}$ ]]; then printf \"%s\\n\" \"Expected one manifest digest for the pushed proof Container\" >&2; exit 1; fi; sed \"s|\\\"\\./container\\.Dockerfile\\\"|\\\"$reference\\\"|\" wrangler.jsonc > wrangler-upload.jsonc; grep -Fq \"\\\"$reference\\\"\" wrangler-upload.jsonc; ";
const deployUpload = (kind: "test" | "production"): string => CONTAINER_UPLOAD + hidingRemoteValues(
  `${Object.entries(WRANGLER_QUIET)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ")} node_modules/.bin/wrangler ${uploadArgs('"$RUNNER_TEMP/worker-build/index.js"', "wrangler-upload.jsonc", kind).join(" ")}`,
).replace(/^set -o pipefail; /, "");
export const UPLOAD = deployUpload("test");
export const PRODUCTION_DEPLOY_WORKFLOW = "deploy-production.yml";
export const TEST_DEPLOY_SUCCEEDED_SCRIPT = "test-deploy-succeeded.sh";
/** What TEST_DEPLOY_SUCCEEDED_SCRIPT runs after the tag check: S's verification and pairing (#1607). */
export const PRODUCTION_EVIDENCE_SCRIPT = "production_evidence.py";

const pairedWorkflow = "deploy-verified-test.yml";
const deployEnv = { DEPLOY_SHA: "${{ inputs.verified_sha }}", BUILD_RUN: "${{ inputs.build_run || github.run_id }}" };
/** To download from another run, and to look for one: nothing more than reading. */
const READ_ACTIONS: YamlMap = { actions: "read", contents: "read" };
/**
 * The deploy job's download of an artifact of the build, from the run that
 * test_build.py checked or from this one (#2129). Both are first attempts:
 * test_build.py requires it of the one, deployGate of the other.
 */
const downloadBuilt = (name: string, path: string): YamlMap => ({
  uses: uses("actions/download-artifact"),
  with: { name: name + "-${{ env.DEPLOY_SHA }}-${{ env.BUILD_RUN }}-1", path, "run-id": "${{ env.BUILD_RUN }}", "github-token": "${{ github.token }}" },
});
/** The same build steps, each skipped when a build is handed in. Not the job: a skipped job would skip all that need it. */
const unlessBuilt = (steps: readonly YamlMap[]): YamlMap[] =>
  steps.map((s) => {
    const [[key, value], ...rest] = Object.entries(s) as [[string, Yaml], ...[string, Yaml][]];
    return { [key]: value, if: "inputs.build_run == ''", ...Object.fromEntries(rest) };
  });
const deployGate = "github.workflow_ref == 'iamreal-tw/iamreal/.github/workflows/deploy-verified-test.yml@refs/heads/main' && github.ref == 'refs/heads/main' && github.run_attempt == 1";
const deploySource: YamlMap = { name: "Check the deployment commit", id: "source", run: "test \"${#DEPLOY_SHA}\" = 40 && [[ \"$DEPLOY_SHA\" =~ ^[0-9a-f]+$ ]] && test \"$(git rev-parse HEAD)\" = \"$DEPLOY_SHA\"" };
const deployCheckout: YamlMap[] = [
  { uses: uses("actions/checkout"), with: { "persist-credentials": "false", ref: "${{ env.DEPLOY_SHA }}" } },
  deploySource,
];
/**
 * The checkout of a job that rebuilds the verification keys: the whole
 * history, because rebuild-keys.sh rebuilds from its commit each row of the
 * circuit table that the checkout's sources do not build (spec/proof-verification.md).
 */
const keyBuildCheckout: YamlMap[] = [
  { uses: uses("actions/checkout"), with: { "persist-credentials": "false", "fetch-depth": "0", ref: "${{ env.DEPLOY_SHA }}" } },
  deploySource,
];

const receiptSteps = (site: string): YamlMap[] => [
  {
    name: "Record the test deployment",
    id: "receipt",
    if: "always() && steps.source.outcome == 'success'",
    env: { UPLOAD_RESULT: "${{ steps.upload.outcome }}", NOT_CONFIGURED: "${{ steps.upload.outputs.not_configured }}" },
    run: 'bash .github/workflows/test-deploy-evidence.sh record ' + site + ' > "$RUNNER_TEMP/receipt.json"',
  },
  {
    uses: uses("actions/upload-artifact"),
    name: "Keep the test deployment receipt",
    if: "always() && steps.receipt.outcome == 'success'",
    with: { name: deployArtifact("receipt-" + site), path: "${{ runner.temp }}/receipt.json", "if-no-files-found": "error" },
  },
  { name: "Require an upload receipt", id: "version", run: "jq -er 'select(.upload == \"uploaded\" and .version_id != null) | \"id=\" + .version_id' \"$RUNNER_TEMP/receipt.json\" >> \"$GITHUB_OUTPUT\"" },
];

const VERIFIER_CHECK: YamlMap = {
  name: "Check the verifier of the deployed Worker",
  env: { VERSION: "${{ steps.version.outputs.id }}" },
  run: 'node --experimental-strip-types worker/scripts/wait-for-verifier-check.ts test "$VERSION"',
};

/** The build job's steps before the Worker build, the same for both deploys: the keys, and the verifier that is uploaded with the Worker. */
const VERIFIER_STEPS: YamlMap[] = [
  { name: "Install the pinned Rust toolchain", run: "rustup toolchain install 1.99.1 --profile minimal --target wasm32-wasip1" },
  { name: "Rebuild the public keys, and build the verifier in the Worker from them", run: 'verifier/spartan-verify/rebuild-keys.sh "$RUNNER_TEMP/card-proof" && node --experimental-strip-types worker/scripts/verifier-modules.ts "$RUNNER_TEMP/card-proof/vk"' },
];

/** The build job's steps after the Worker build, the same for the test and the production deploy: the Container, the proving keys and the artifacts. */
const CONTAINER_AND_ARTIFACT_STEPS: YamlMap[] = [
  { name: "Build the proof and CRL tree Container", run: "node --experimental-strip-types worker/scripts/build-container.ts \"$RUNNER_TEMP/card-proof/vk\" \"iamreal-proof-verifier:$DEPLOY_SHA\" && docker save \"iamreal-proof-verifier:$DEPLOY_SHA\" -o \"$RUNNER_TEMP/proof-container.tar\"" },
  { name: "Pack the rebuilt web proving keys", run: 'gzip --version && node --experimental-strip-types worker/scripts/proving-keys.ts pack "$RUNNER_TEMP/card-proof" "$RUNNER_TEMP/proving-keys"' },
  { uses: uses("actions/upload-artifact"), with: { name: deployArtifact("proving-keys"), path: "${{ runner.temp }}/proving-keys", "if-no-files-found": "error", "compression-level": "0" } },
  { uses: uses("actions/upload-artifact"), with: { name: deployArtifact("proof-container"), path: "${{ runner.temp }}/proof-container.tar", "if-no-files-found": "error" } },
  step("actions/upload-artifact"),
  { uses: uses("actions/upload-artifact"), with: { ...PROOF_PAGE_ARTIFACT, "if-no-files-found": "error" } },
];

/** How the test site is built: on the push to main, or in the deploy workflow when there is no such build. */
const WEB_BUILD_STEPS: readonly YamlMap[] = [
  ...keyBuildCheckout,
  step("actions/setup-node"),
  { name: "Install pnpm", run: INSTALL_PNPM },
  { run: "pnpm install --frozen-lockfile" },
  ...VERIFIER_STEPS,
  { name: "Build the card proof page and the Worker, and check both builds", "working-directory": "worker", run: 'node --experimental-strip-types scripts/build-deploy.ts "$RUNNER_TEMP/worker-build"' },
  ...CONTAINER_AND_ARTIFACT_STEPS,
];

/** The deploy workflow's jobs, exactly. */
export const DEPLOY_JOBS: YamlMap = {
  build: {
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "45",
    steps: unlessBuilt(WEB_BUILD_STEPS),
  },
  deploy: {
    needs: "build",
    if: deployGate,
    permissions: READ_ACTIONS,
    outputs: { version: "${{ steps.version.outputs.id }}" },
    environment: "test",
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "15",
    steps: [
      step("actions/setup-node"),
      { name: "Install pnpm", run: INSTALL_PNPM },
      ...deployCheckout,
      {
        name: "Install wrangler",
        run: "pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-worker",
      },
      downloadBuilt("worker-build", "${{ runner.temp }}/worker-build"),
      downloadBuilt("proof-page", "worker/site/proof"),
      downloadBuilt("proof-container", "${{ runner.temp }}"),
      { name: "Load the prebuilt proof Container", run: 'docker load -i "$RUNNER_TEMP/proof-container.tar" && docker image inspect "iamreal-proof-verifier:$DEPLOY_SHA" > /dev/null' },
      downloadBuilt("proving-keys", "${{ runner.temp }}/proving-keys"),
      {
        name: "Publish the web proving keys",
        env: {
          CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
          R2_PROVING_KEYS_ACCESS_KEY_ID: "${{ secrets.R2_PROVING_KEYS_ACCESS_KEY_ID_TEST }}",
          R2_PROVING_KEYS_SECRET_ACCESS_KEY: "${{ secrets.R2_PROVING_KEYS_SECRET_ACCESS_KEY_TEST }}",
        },
        run: 'node --experimental-strip-types worker/scripts/proving-keys.ts upload test "$RUNNER_TEMP/proving-keys"',
      },
      { name: "Check the public web proving keys before deploying", run: 'node --experimental-strip-types worker/scripts/proving-keys.ts check test "$RUNNER_TEMP/proving-keys"' },
      {
        name: "Upload to iamreal-test",
        id: "upload",
        "working-directory": "worker",
        env: { CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}", CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}", WRANGLER_OUTPUT_FILE_PATH: "${{ runner.temp }}/deploy.jsonl" },
        run: UPLOAD,
      },
      { name: "Check the published web proving keys", run: 'node --experimental-strip-types worker/scripts/proving-keys.ts check test "$RUNNER_TEMP/proving-keys"' },
      ...receiptSteps("iamreal-test"),
      VERIFIER_CHECK,
    ],
  },
};

const STUDIO_BUILD_ARTIFACT: YamlMap = { name: deployArtifact("studio-build"), path: "${{ runner.temp }}/studio-build" };

const studioUpload = (environment: "test" | "production"): string => hidingRemoteValues(
  `${Object.entries(WRANGLER_QUIET)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ")} node_modules/.bin/wrangler ${studioUploadArgs('"$RUNNER_TEMP/studio-build/index.js"', environment).join(" ")}`,
);

const PRODUCTION_HEADERS = { name: deployArtifact("production-headers"), path: "worker/site" };
/** The production deploy workflow's jobs, exactly: the test deploy's build and upload for the production environment. The upload waits for both `tested` and `build`, which start together (#2135). */
const PRODUCTION_DEPLOY_JOBS: YamlMap = {
  tested: {
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "75",
    permissions: { actions: "read", contents: "read" },
    steps: [
      // Main's whole history, for S's place on main's first-parent chain.
      { uses: uses("actions/checkout"), with: { "persist-credentials": "false", "fetch-depth": "0", ref: "${{ env.DEPLOY_SHA }}" } },
      deploySource,
      { name: "Require the tagged commit's full verification and both test sites' deployment of it", env: { GH_TOKEN: "${{ github.token }}" }, run: `bash .github/workflows/${TEST_DEPLOY_SUCCEEDED_SCRIPT}` },
    ],
  },
  build: {
    outputs: { studio: "${{ steps.studio.outcome }}" },
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "45",
    steps: [
      ...keyBuildCheckout,
      step("actions/setup-node"),
      { name: "Install pnpm", run: INSTALL_PNPM },
      { run: "pnpm install --frozen-lockfile" },
      ...VERIFIER_STEPS,
      { name: "Build the card proof page and the Worker, and check both builds", "working-directory": "worker", run: 'node --experimental-strip-types scripts/build-deploy.ts "$RUNNER_TEMP/worker-build" production' },
      { name: "Build the studio's Worker, and check the build", id: "studio", if: "vars.DEPLOY_STUDIO == 'true'", "working-directory": "studio", run: 'node --experimental-strip-types scripts/build-deploy.ts "$RUNNER_TEMP/studio-build" production' },
      { uses: uses("actions/upload-artifact"), if: "steps.studio.outcome == 'success'", with: { ...STUDIO_BUILD_ARTIFACT, "if-no-files-found": "error" } },
      ...CONTAINER_AND_ARTIFACT_STEPS,
      { uses: uses("actions/upload-artifact"), with: { ...PRODUCTION_HEADERS, path: "worker/site/_headers", "if-no-files-found": "error" } },
    ],
  },
  deploy: {
    needs: ["tested", "build"],
    environment: "production",
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "15",
    steps: [
      step("actions/setup-node"),
      { name: "Install pnpm", run: INSTALL_PNPM },
      ...deployCheckout,
      {
        name: "Install wrangler",
        run: "pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-worker --filter iamreal-studio",
      },
      step("actions/download-artifact"),
      { uses: uses("actions/download-artifact"), if: "needs.build.outputs.studio == 'success'", with: STUDIO_BUILD_ARTIFACT },
      { uses: uses("actions/download-artifact"), with: PROOF_PAGE_ARTIFACT },
      { uses: uses("actions/download-artifact"), with: PRODUCTION_HEADERS },
      { uses: uses("actions/download-artifact"), with: { name: deployArtifact("proof-container"), path: "${{ runner.temp }}" } },
      { name: "Load the prebuilt proof Container", run: 'docker load -i "$RUNNER_TEMP/proof-container.tar" && docker image inspect "iamreal-proof-verifier:$DEPLOY_SHA" > /dev/null' },
      { uses: uses("actions/download-artifact"), with: { name: deployArtifact("proving-keys"), path: "${{ runner.temp }}/proving-keys" } },
      {
        name: "Publish the web proving keys",
        env: {
          CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
          R2_PROVING_KEYS_ACCESS_KEY_ID: "${{ secrets.R2_PROVING_KEYS_ACCESS_KEY_ID }}",
          R2_PROVING_KEYS_SECRET_ACCESS_KEY: "${{ secrets.R2_PROVING_KEYS_SECRET_ACCESS_KEY }}",
        },
        run: 'node --experimental-strip-types worker/scripts/proving-keys.ts upload production "$RUNNER_TEMP/proving-keys"',
      },
      { name: "Check the public web proving keys before deploying", run: 'node --experimental-strip-types worker/scripts/proving-keys.ts check production "$RUNNER_TEMP/proving-keys"' },
      {
        name: "Upload to iamreal",
        "working-directory": "worker",
        env: { CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN }}", CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}" },
        run: deployUpload("production"),
      },
      { name: "Check the published web proving keys", run: 'node --experimental-strip-types worker/scripts/proving-keys.ts check production "$RUNNER_TEMP/proving-keys"' },
      {
        name: "Upload to iamreal-studio",
        if: "needs.build.outputs.studio == 'success'",
        "working-directory": "studio",
        env: { CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO }}", CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}" },
        run: 'set -e; test -n "$CLOUDFLARE_API_TOKEN"; [[ "$CLOUDFLARE_ACCOUNT_ID" =~ ^[a-f0-9]{32}$ ]]; ' + studioUpload("production"),
      },
    ],
  },
};

/**
 * The studio's deploy workflow (studio/README.md, "部署"; #767): the designers'
 * studio is a Worker of its own (studio/), deployed by a workflow of its
 * own, with a token of its own (ADR-0029: a token to a Worker), so that
 * neither Worker's deploy holds the other's token. The parent waits for the
 * back end before publishing the studio. The same two jobs as DEPLOY_JOBS, with no page to build: "build"
 * has no token and runs the repository's code (studio/scripts/build-deploy.ts),
 * "deploy" runs none until after the upload, which alone has the token.
 */
export const STUDIO_DEPLOY_WORKFLOW = "deploy-studio-test.yml";
export const STUDIO_DEPLOY_GROUP = "deploy-studio-test";
/** What the studio's upload step says when the repository has no token for it yet: one notice on the run's page. */
export const STUDIO_NOT_DEPLOYED = "::notice::No CLOUDFLARE_API_TOKEN_STUDIO_TEST yet, so the studio is not deployed (studio/README.md)";

/**
 * The line of the studio's upload step: the arguments of `uploadArgs`
 * (studio/scripts/deploy.ts), with wrangler kept quiet. Until the maintainer
 * has made the Worker and its token (studio/README.md, "維護者在 Cloudflare 和
 * GitHub 上設的"), the step has no token: it then uploads nothing, says so
 * (STUDIO_NOT_DEPLOYED) and succeeds, so that a merge to main is not a
 * failed run for a Worker that is not there yet. With a token it uploads,
 * and a failed upload fails the run as before. An empty token is the only
 * thing it looks at: a token that is set and wrong is wrangler's to refuse.
 */
export const STUDIO_UPLOAD = `if [ -z "$CLOUDFLARE_API_TOKEN" ]; then echo "not_configured=true" >> "$GITHUB_OUTPUT"; echo "${STUDIO_NOT_DEPLOYED}"; else ${studioUpload("test")}; fi`;

/** How the test studio is built, in the same two places as WEB_BUILD_STEPS. */
const STUDIO_BUILD_STEPS: readonly YamlMap[] = [
  ...deployCheckout,
  step("actions/setup-node"),
  { name: "Install pnpm", run: INSTALL_PNPM },
  { run: "pnpm install --frozen-lockfile" },
  { name: "Build the studio's Worker, and check the build", "working-directory": "studio", run: 'node --experimental-strip-types scripts/build-deploy.ts "$RUNNER_TEMP/studio-build" test' },
  { uses: uses("actions/upload-artifact"), with: { ...STUDIO_BUILD_ARTIFACT, "if-no-files-found": "error" } },
];

/** The studio's deploy workflow's jobs, exactly. */
export const STUDIO_DEPLOY_JOBS: YamlMap = {
  build: {
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "15",
    steps: unlessBuilt(STUDIO_BUILD_STEPS),
  },
  deploy: {
    needs: "build",
    if: deployGate,
    permissions: READ_ACTIONS,
    outputs: { version: "${{ steps.version.outputs.id }}" },
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "15",
    steps: [
      step("actions/setup-node"),
      { name: "Install pnpm", run: INSTALL_PNPM },
      ...deployCheckout,
      {
        name: "Install wrangler",
        run: "pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-studio",
      },
      downloadBuilt("studio-build", "${{ runner.temp }}/studio-build"),
      {
        name: "Upload to iamreal-studio-test",
        id: "upload",
        "working-directory": "studio",
        env: { CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO_TEST }}", CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}", WRANGLER_OUTPUT_FILE_PATH: "${{ runner.temp }}/deploy.jsonl" },
        run: STUDIO_UPLOAD,
      },
      ...receiptSteps("iamreal-studio-test"),
    ],
  },
};

/**
 * Both builds on every push to main, before the commit is verified (#2129):
 * no deploy credential, a token that only reads the code, no cache. Only a
 * push to main starts it: no pull request, of a fork or not, and nobody by hand.
 */
export const TEST_BUILD_WORKFLOW = "deploy-test-build.yml";
export const TEST_BUILD_JOBS: YamlMap = {
  web: { "runs-on": "ubuntu-24.04", "timeout-minutes": "45", steps: [...WEB_BUILD_STEPS] },
  studio: { "runs-on": "ubuntu-24.04", "timeout-minutes": "15", steps: [...STUDIO_BUILD_STEPS] },
};

const siteSecrets = {
  web: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN_TEST", "R2_PROVING_KEYS_ACCESS_KEY_ID_TEST", "R2_PROVING_KEYS_SECRET_ACCESS_KEY_TEST"],
  studio: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN_STUDIO_TEST"],
};
type TestSite = keyof typeof siteSecrets;
const deployOn = (site: TestSite) => ({
  workflow_call: {
    inputs: { verified_sha: { required: "true", type: "string" }, build_run: { required: "false", type: "string" } },
    secrets: Object.fromEntries(siteSecrets[site].map(name => [name, { required: "true" }])),
    outputs: { version: { description: "Worker version from the upload receipt", value: "${{ jobs.deploy.outputs.version }}" } },
  },
});
function deployCall(site: TestSite): YamlMap {
  return {
    needs: site === "web" ? "plan" : ["plan", "web"],
    permissions: READ_ACTIONS,
    uses: "./.github/workflows/" + (site === "web" ? "deploy-test.yml" : STUDIO_DEPLOY_WORKFLOW),
    with: { verified_sha: "${{ needs.plan.outputs.sha }}", build_run: "${{ needs.plan.outputs.build_run }}" },
    secrets: Object.fromEntries(siteSecrets[site].map(name => [name, "${{ secrets." + name + " }}"])),
  };
}

function observe(site: TestSite, needs: string[]): YamlMap {
  const worker = site === "web" ? "iamreal-test" : "iamreal-studio-test";
  return {
    needs,
    ...(site === "web" ? { environment: "test", outputs: { deployment: "${{ steps.traffic.outputs.deployment }}" } } : {}),
    "runs-on": "ubuntu-24.04", "timeout-minutes": "3",
    steps: [{
      name: "Verify effective " + worker + " version", id: "traffic",
      env: {
        SITE: worker, EXPECTED: "${{ needs." + site + ".outputs.version }}",
        CLOUDFLARE_API_TOKEN: site === "web" ? "${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}" : "${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO_TEST }}",
        CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
      },
      run: "set -euo pipefail; [[ \"$CLOUDFLARE_ACCOUNT_ID\" =~ ^[a-f0-9]{32}$ && -n \"$CLOUDFLARE_API_TOKEN\" && \"$EXPECTED\" =~ ^[0-9a-f-]{36}$ ]]; id=$(printf 'Authorization:%s%s\\n' ' Bearer ' \"$CLOUDFLARE_API_TOKEN\" | curl -qfsS --max-time 60 --header @- \"https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts/$SITE/deployments\" | jq -esr --arg expected \"$EXPECTED\" 'select(length == 1) | .[0] | select(.success == true) | .result.deployments[0] | select(.versions | type == \"array\" and length == 1 and .[0].percentage == 100 and .[0].version_id == $expected) | .id' 2>/dev/null); [[ \"$id\" =~ ^[a-f0-9-]{36}$ ]]; echo \"deployment=$id\" >> \"$GITHUB_OUTPUT\"; echo \"$SITE $EXPECTED deployment $id $(date -u +%FT%TZ)\" >> \"$GITHUB_STEP_SUMMARY\"",
    }],
  };
}

const deployEligible = "github.repository == 'iamreal-tw/iamreal' && github.ref == 'refs/heads/main' && github.run_attempt == 1 && (github.event_name != 'workflow_run' || (github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.run_attempt == 1))";
const deployGroup = "${{ " + deployEligible + " && 'deploy-verified-test' || format('skip-deploy-{0}', github.run_id) }}";
const pairedJobs: YamlMap = {
  plan: {
    if: deployEligible,
    permissions: READ_ACTIONS,
    "runs-on": "ubuntu-24.04", "timeout-minutes": "20",
    outputs: { sha: "${{ steps.plan.outputs.sha }}", build_run: "${{ steps.build.outputs.build_run }}" },
    steps: [
      { uses: uses("actions/checkout"), with: { "persist-credentials": "false", "fetch-depth": "0", ref: "refs/heads/main" } },
      { name: "Select the latest verified commit", id: "plan", env: { GH_TOKEN: "${{ github.token }}" },
        run: "python3 -I -B .github/workflows/test_deployment.py" },
      { name: "Find the build of that commit", id: "build", env: { GH_TOKEN: "${{ github.token }}", SHA: "${{ steps.plan.outputs.sha }}" },
        run: "python3 -I -B .github/workflows/test_build.py" },
    ],
  },
  web: deployCall("web"), studio: deployCall("studio"),
  "after-web": observe("web", ["web", "studio"]),
  "after-studio": observe("studio", ["studio", "after-web"]),
  "recheck-web": observe("web", ["web", "after-studio"]),
  pair: {
    name: "Pair ${{ needs.plan.outputs.sha }} ${{ needs.web.outputs.version }} ${{ needs.studio.outputs.version }}",
    if: "always() && needs.plan.outputs.sha != ''",
    needs: ["plan", "web", "studio", "after-web", "after-studio", "recheck-web"],
    "runs-on": "ubuntu-24.04", "timeout-minutes": "3",
    steps: [{ name: "Confirm both sites", env: { RESULTS: "${{ toJSON(needs) }}" }, run: "jq -e 'all(.[]; .result == \"success\") and (.\"after-web\".outputs.deployment | length > 0) and .\"after-web\".outputs.deployment == .\"recheck-web\".outputs.deployment' <<< \"$RESULTS\"" }],
  },
};

/**
 * The commit a production app's upload builds (#641; ADR-0036, "Who uploads and who releases"):
 * one the test app of the same store was uploaded from, so that what the
 * production app's testers get is what was tested on the test site, not
 * what main has become since. upload-android.yml and upload-ios.yml are
 * started by hand with one input, the commit, which they may not be started
 * without (`required`); the test apps' uploads take no input and build main
 * as it is. The production app's upload has a first job, "tested", before
 * the build: it stops unless the commit is in main's history and the test
 * app's upload succeeded on it (TESTED_COMMIT_SCRIPT), and hands the
 * commit's whole SHA on; the build job needs it and checks out that commit,
 * so the scripts the build runs (ios/archive.sh, android-version.sh,
 * gradle-retry.sh, ...) are that commit's. The workflow itself, its steps,
 * and the Android upload job's checkout with its two scripts are main's,
 * where the run was started.
 *
 * "tested" holds no secret. Its token may read the code and, to list the
 * test app's runs, the runs (`actions: read`); a job's permissions replace
 * the workflow's, so both are named. It checks out main with its whole
 * history, for git to tell whether the commit is in it. The input reaches
 * the script through env, not through the text of a command: "an attacker
 * could inject their own malicious commands" through an expression in a
 * run (GitHub's "Script injections",
 * https://docs.github.com/en/actions/concepts/security/script-injections).
 */
export const TESTED_COMMIT_SCRIPT = "tested-commit.sh";
/**
 * The script that stops an upload unless the commit to upload has the commit
 * status "full-flow", success (#837): the full card proof flow of both apps
 * passed on it after it was merged
 * (.github/full-flow/README.md). Every upload has it before its build: the
 * production app's as the second step of "tested", for the commit that step
 * handed on; the test app's as a first job of its own, "full-flow", for the
 * commit the run builds (GITHUB_SHA). The job's token may read the statuses
 * (`statuses: read`) and nothing more than the code besides.
 */
export const FULL_FLOW_COMMIT_SCRIPT = "full-flow-commit.sh";
const TESTED_JOB = "tested";
const FULL_FLOW_JOB = "full-flow";
/**
 * The title of a run of a production upload: the workflow and the commit it
 * was given, which the run's inputs do not show in the API. What the stores
 * got from which commit is read from it (.github/old-apps/store-builds.ts, #1771).
 */
export const productionUploadTitle = (workflow: string): string => `${workflow.replace(/\.yml$/, "")} \${{ inputs.commit }}`;
const productionUploadOn = (testWorkflow: string): Yaml => ({
  workflow_dispatch: { inputs: { commit: { description: `The commit of main to build, one that ${testWorkflow} uploaded the test app from`, required: "true", type: "string" } } },
});
const ONLY_FROM_MAIN: YamlMap = { name: "Only from main", run: 'test "$GITHUB_REF" = refs/heads/main' };
const testedJob = (testWorkflow: string): YamlMap => ({
  "runs-on": "ubuntu-24.04",
  "timeout-minutes": "5",
  permissions: { actions: "read", contents: "read", statuses: "read" },
  outputs: { commit: "${{ steps.tested.outputs.commit }}" },
  steps: [
    ONLY_FROM_MAIN,
    { uses: uses("actions/checkout"), with: { "persist-credentials": "false", "fetch-depth": "0" } },
    {
      name: `The commit is in main's history, and ${testWorkflow} uploaded the test app from it`,
      id: "tested",
      env: { COMMIT: "${{ inputs.commit }}", GH_TOKEN: "${{ github.token }}" },
      run: `bash .github/workflows/${TESTED_COMMIT_SCRIPT} ${testWorkflow} "$COMMIT"`,
    },
    {
      name: "The full card proof flow of both apps passed on the commit",
      env: { COMMIT: "${{ steps.tested.outputs.commit }}", GH_TOKEN: "${{ github.token }}" },
      run: `bash .github/workflows/${FULL_FLOW_COMMIT_SCRIPT} "$COMMIT"`,
    },
  ],
});
/** The first job of a test app's upload, which builds main as it is: the commit of the run. */
const FULL_FLOW_JOB_OF_TEST_UPLOAD: YamlMap = {
  "runs-on": "ubuntu-24.04",
  "timeout-minutes": "5",
  permissions: { contents: "read", statuses: "read" },
  steps: [
    ONLY_FROM_MAIN,
    step("actions/checkout"),
    {
      name: "The full card proof flow of both apps passed on this commit",
      env: { GH_TOKEN: "${{ github.token }}" },
      run: `bash .github/workflows/${FULL_FLOW_COMMIT_SCRIPT} "$GITHUB_SHA"`,
    },
  ],
};
/** The build job's checkout, in a production app's upload: the commit "tested" handed on. */
const TESTED_CHECKOUT: YamlMap = { uses: uses("actions/checkout"), with: { "persist-credentials": "false", ref: `\${{ needs.${TESTED_JOB}.outputs.commit }}` } };
/** The first job and the build job's start: for an upload that builds a tested commit (`tested`: the test app's upload workflow), "tested"; for a test app's, "full-flow". */
const testedParts = (tested: string | undefined): { first: YamlMap; needs: YamlMap; checkout: YamlMap } =>
  tested === undefined
    ? { first: { [FULL_FLOW_JOB]: FULL_FLOW_JOB_OF_TEST_UPLOAD }, needs: { needs: FULL_FLOW_JOB }, checkout: step("actions/checkout") }
    : { first: { [TESTED_JOB]: testedJob(tested) }, needs: { needs: TESTED_JOB }, checkout: TESTED_CHECKOUT };

/**
 * The two workflows that upload the iPhone app to App Store Connect (#176,
 * #484, ADR-0036): the production app's and the test app's, each
 * its own so that their run numbers, which their build numbers come from,
 * are counted apart. Each is started by hand only (the production app's
 * with the commit to build, above), one run at a time, none cancelled; the
 * group's name is no other workflow's. Their environment is
 * the one Xcode of checks-ios.yml.
 */
export const IOS_UPLOAD_WORKFLOW = "upload-ios.yml";
export const IOS_TEST_UPLOAD_WORKFLOW = "upload-ios-test.yml";
export const IOS_TEST_UPLOAD_ON: Yaml = { workflow_dispatch: null };
export const IOS_UPLOAD_ON: Yaml = productionUploadOn(IOS_TEST_UPLOAD_WORKFLOW);
export const IOS_UPLOAD_GROUP = "upload-ios";
export const IOS_TEST_UPLOAD_GROUP = "upload-ios-test";
/** The GitHub environment whose keys (App Store Connect's, #161; the Android upload key and Google Play's, #162) only main's runs get, the same for the two apps of each store (ADR-0036). */
export const APP_ENVIRONMENT = "app-test";
/**
 * The jobs of each, exactly, the same but for the step that archives, the
 * app the signing is for, and the production app's first job, "tested"
 * (above). "build" has no key and runs the repository's code, of the commit
 * "tested" handed on in the production app's: the core for an iPhone
 * (ios/build-core.sh, which checks the proving keys and witness data against
 * their SHA-256), then
 * ios/archive.sh, which archives the app unsigned and checks it
 * (ios/check-archive.sh): the production app with the run number as its
 * build, or with --test-app the test app with the run number and 1,000,000
 * (ADR-0036). The identifier is the configuration's. The archive is unsigned
 * and so carries no entitlements, and the export signs only with what it
 * finds on the app (#143: the first signed app had no NFC tag reading), so
 * the app is then signed ad hoc, with no key and no team, with the app's
 * entitlements file (ios/Config/IamrealAppProduction.entitlements for the
 * production app, ios/Config/IamrealApp.entitlements for the test app). It hands on the archive in a tar file,
 * so that its files keep their modes (an artifact does not keep them), with
 * ios/ExportOptions.plist.
 * "upload" is the only job in the environment app-test. It does not check
 * out the repository and runs no script of it: it unpacks the tar file and
 * runs Xcode's export, which signs and uploads. The App Store Connect key, a
 * team key with the Developer role, may not sign with a certificate Apple
 * keeps (#143), so the export signs by hand (ios/ExportOptions.plist,
 * signingStyle manual) with the Apple Distribution certificate and the App
 * Store profile the maintainer made, from the environment (ADR-0036):
 * - the team, the environment's variable APPLE_TEAM_ID (not a secret: every
 *   signed app shows it), goes into the export options;
 * - the certificate and its key go into a keychain of this job's own, with a
 *   password made for the run, where only codesign may use the key; the
 *   .p12 is removed once imported. The runner is GitHub's and is destroyed
 *   after the job, so nothing removes the keychain;
 * - the profile must be for this app's identifier under the team and allow
 *   the NFC tag reading and the associated domains the app asks for
 *   (its entitlements file), and the export options name it
 *   for the identifier;
 * - the app is signed once without uploading, and the signed app must carry
 *   the entitlements of the app's entitlements file, no more and no less:
 *   the NFC tag reading, exactly TAG, and the associated domains, exactly
 *   the app domain of the site the app talks to (ADR-0036, #532):
 *   applinks:app.iamreal.tw for the production app,
 *   applinks:test-app.iamreal.tw for the test app. What Xcode's signature carries is first seen here (ios/README.md);
 * - only the last step has the App Store Connect key: it writes the key to a
 *   file only it reads, and xcodebuild signs again and uploads.
 * Each secret is in the env of the one step that uses it.
 */
const IOS_UPLOAD_ARTIFACT: YamlMap = { name: "ios-upload", path: "${{ runner.temp }}/ios-upload" };
const IOS_KEYCHAIN = '"$RUNNER_TEMP/signing.keychain-db"';
const IOS_PROFILE = '"$RUNNER_TEMP/profile.plist"';
const IOS_MOBILEPROVISION = '"$RUNNER_TEMP/app.mobileprovision"';
const IOS_ENTITLEMENTS = '"$RUNNER_TEMP/entitlements.plist"';
const IOS_ARCHIVE = '-archivePath "$RUNNER_TEMP/IamrealApp.xcarchive"';
/** `entitlements` is the app's file in ios/Config/, `appDomain` the one app domain it declares (ADR-0036, #532): the one of the site the app talks to. */
const iosUploadJobs = (app: { archive: { name: string; run: string }; identifier: string; profileSecret: string; entitlements: string; appDomain: string; tested?: string }): YamlMap => {
  const tested = testedParts(app.tested);
  return {
    ...tested.first,
    build: {
      ...tested.needs,
      "runs-on": IOS_RUNNER,
      "timeout-minutes": "30",
      steps: [
        tested.checkout,
        { name: "Install the Rust of rust-toolchain.toml, with the iPhone's target", "working-directory": "device-core", run: "rustup toolchain install && rustup target add aarch64-apple-ios" },
        { name: "Build device-core/ for the iPhone", "working-directory": "ios", run: "./build-core.sh device" },
        { name: app.archive.name, "working-directory": "ios", run: app.archive.run },
        {
          name: "Sign the app ad hoc with its entitlements, for the export to read",
          run: [
            `codesign --force --sign - --timestamp=none --entitlements ios/Config/${app.entitlements} "$RUNNER_TEMP/IamrealApp.xcarchive/Products/Applications/IamrealApp.app"`,
            'codesign --verify "$RUNNER_TEMP/IamrealApp.xcarchive/Products/Applications/IamrealApp.app"',
          ].join(" && "),
        },
        {
          name: "Pack the archive, keeping its files' modes, with the export options",
          run: 'mkdir "$RUNNER_TEMP/ios-upload" && tar -C "$RUNNER_TEMP" -cf "$RUNNER_TEMP/ios-upload/IamrealApp.xcarchive.tar" IamrealApp.xcarchive && cp ios/ExportOptions.plist "$RUNNER_TEMP/ios-upload/"',
        },
        { uses: uses("actions/upload-artifact"), with: { ...IOS_UPLOAD_ARTIFACT, "if-no-files-found": "error" } },
      ],
    },
    upload: {
      needs: "build",
      "runs-on": IOS_RUNNER,
      "timeout-minutes": "30",
      environment: APP_ENVIRONMENT,
      steps: [
        { uses: uses("actions/download-artifact"), with: IOS_UPLOAD_ARTIFACT },
        { name: "Unpack the archive", run: 'tar -C "$RUNNER_TEMP" -xf "$RUNNER_TEMP/ios-upload/IamrealApp.xcarchive.tar"' },
        {
          name: "Name the team in the export options",
          env: { APPLE_TEAM_ID: "${{ vars.APPLE_TEAM_ID }}" },
          run: 'test -n "$APPLE_TEAM_ID" && plutil -replace teamID -string "$APPLE_TEAM_ID" "$RUNNER_TEMP/ios-upload/ExportOptions.plist"',
        },
        {
          name: "Put the distribution certificate in a keychain of this job's own",
          env: { IOS_DIST_P12_BASE64: "${{ secrets.IOS_DIST_P12_BASE64 }}", IOS_DIST_P12_PASSWORD: "${{ secrets.IOS_DIST_P12_PASSWORD }}" },
          run: [
            "umask 077",
            `printf '%s' "$IOS_DIST_P12_BASE64" | base64 --decode > "$RUNNER_TEMP/dist.p12"`,
            'password="$(openssl rand -hex 24)"',
            `security create-keychain -p "$password" ${IOS_KEYCHAIN}`,
            `security set-keychain-settings -lut 21600 ${IOS_KEYCHAIN}`,
            `security unlock-keychain -p "$password" ${IOS_KEYCHAIN}`,
            `security import "$RUNNER_TEMP/dist.p12" -k ${IOS_KEYCHAIN} -f pkcs12 -P "$IOS_DIST_P12_PASSWORD" -T /usr/bin/codesign`,
            'rm "$RUNNER_TEMP/dist.p12"',
            `security set-key-partition-list -S 'apple-tool:,apple:' -s -k "$password" ${IOS_KEYCHAIN} > /dev/null`,
            `security list-keychains -d user -s ${IOS_KEYCHAIN}`,
            `security find-identity -v -p codesigning ${IOS_KEYCHAIN} | grep -q 'Apple Distribution'`,
          ].join(" && "),
        },
        {
          name: `Install the App Store profile of ${app.identifier} and name it in the export options`,
          env: { [app.profileSecret]: `\${{ secrets.${app.profileSecret} }}`, APPLE_TEAM_ID: "${{ vars.APPLE_TEAM_ID }}" },
          run: [
            `printf '%s' "$${app.profileSecret}" | base64 --decode > ${IOS_MOBILEPROVISION}`,
            `security cms -D -i ${IOS_MOBILEPROVISION} -o ${IOS_PROFILE}`,
            `test "$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:application-identifier' ${IOS_PROFILE})" = "$APPLE_TEAM_ID.${app.identifier}"`,
            `/usr/libexec/PlistBuddy -c 'Print :Entitlements:com.apple.developer.nfc.readersession.formats' ${IOS_PROFILE} | grep -qw TAG`,
            `/usr/libexec/PlistBuddy -c 'Print :Entitlements:com.apple.developer.associated-domains' ${IOS_PROFILE} > /dev/null`,
            `uuid="$(/usr/libexec/PlistBuddy -c 'Print :UUID' ${IOS_PROFILE})"`,
            'mkdir -p "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles" "$HOME/Library/MobileDevice/Provisioning Profiles"',
            `cp ${IOS_MOBILEPROVISION} "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles/$uuid.mobileprovision"`,
            `cp ${IOS_MOBILEPROVISION} "$HOME/Library/MobileDevice/Provisioning Profiles/$uuid.mobileprovision"`,
            `/usr/libexec/PlistBuddy -c 'Add :provisioningProfiles dict' -c "Add :provisioningProfiles:${app.identifier} string $uuid" "$RUNNER_TEMP/ios-upload/ExportOptions.plist"`,
          ].join(" && "),
        },
        {
          name: "Sign without uploading, and check that the app has its entitlements",
          env: { APPLE_TEAM_ID: "${{ vars.APPLE_TEAM_ID }}" },
          run: [
            'cp "$RUNNER_TEMP/ios-upload/ExportOptions.plist" "$RUNNER_TEMP/check.plist"',
            'plutil -replace destination -string export "$RUNNER_TEMP/check.plist"',
            `xcodebuild -exportArchive ${IOS_ARCHIVE} -exportOptionsPlist "$RUNNER_TEMP/check.plist" -exportPath "$RUNNER_TEMP/check"`,
            'unzip -q "$RUNNER_TEMP"/check/*.ipa -d "$RUNNER_TEMP/ipa"',
            `codesign -d --entitlements - --xml "$RUNNER_TEMP/ipa/Payload/IamrealApp.app" > ${IOS_ENTITLEMENTS}`,
            `test "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.developer.nfc.readersession.formats:0' ${IOS_ENTITLEMENTS})" = TAG`,
            `! /usr/libexec/PlistBuddy -c 'Print :com.apple.developer.nfc.readersession.formats:1' ${IOS_ENTITLEMENTS} > /dev/null 2>&1`,
            `test "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains:0' ${IOS_ENTITLEMENTS})" = applinks:${app.appDomain}`,
            `! /usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains:1' ${IOS_ENTITLEMENTS} > /dev/null 2>&1`,
            `test "$(/usr/libexec/PlistBuddy -c 'Print :application-identifier' ${IOS_ENTITLEMENTS})" = "$APPLE_TEAM_ID.${app.identifier}"`,
          ].join(" && "),
        },
        {
          name: "Sign and upload to App Store Connect",
          env: {
            APP_STORE_CONNECT_API_KEY_P8: "${{ secrets.APP_STORE_CONNECT_API_KEY_P8 }}",
            APP_STORE_CONNECT_API_KEY_ID: "${{ secrets.APP_STORE_CONNECT_API_KEY_ID }}",
            APP_STORE_CONNECT_API_ISSUER_ID: "${{ secrets.APP_STORE_CONNECT_API_ISSUER_ID }}",
          },
          run: [
            "umask 077",
            `printf '%s\\n' "$APP_STORE_CONNECT_API_KEY_P8" > "$RUNNER_TEMP/key.p8"`,
            `xcodebuild -exportArchive ${IOS_ARCHIVE} -exportOptionsPlist "$RUNNER_TEMP/ios-upload/ExportOptions.plist" -exportPath "$RUNNER_TEMP/export" -allowProvisioningUpdates -authenticationKeyPath "$RUNNER_TEMP/key.p8" -authenticationKeyID "$APP_STORE_CONNECT_API_KEY_ID" -authenticationKeyIssuerID "$APP_STORE_CONNECT_API_ISSUER_ID"`,
          ].join(" && "),
        },
      ],
    },
  };
};
export const IOS_UPLOAD_JOBS: YamlMap = iosUploadJobs({
  archive: { name: "Archive the production app and check it", run: './archive.sh "$RUNNER_TEMP/IamrealApp.xcarchive" "$GITHUB_RUN_NUMBER"' },
  identifier: "tw.iamreal.app",
  profileSecret: "IOS_APPSTORE_PROFILE_BASE64",
  entitlements: "IamrealAppProduction.entitlements",
  appDomain: "app.iamreal.tw",
  tested: IOS_TEST_UPLOAD_WORKFLOW,
});
export const IOS_TEST_UPLOAD_JOBS: YamlMap = iosUploadJobs({
  archive: { name: "Archive the test app and check it", run: './archive.sh --test-app "$RUNNER_TEMP/IamrealApp.xcarchive" "$((GITHUB_RUN_NUMBER + 1000000))"' },
  identifier: "tw.iamreal.app.test",
  profileSecret: "IOS_TEST_APPSTORE_PROFILE_BASE64",
  entitlements: "IamrealApp.entitlements",
  appDomain: "test-app.iamreal.tw",
});

/**
 * reverify.yml (#421, ADR-0025, ADR-0028): the maintainer's daily
 * re-verification of the published proof logs, each from record 1, by the
 * command anyone runs (cmd/iamreal-verify) on the files anyone reads.
 * Started by the schedule and by hand, and by nothing a change can bring
 * about; one run at a time, none cancelled. It holds no secret (SECRET_LINES
 * names no line of it), its token can only read and it uses no cache (the
 * rules for every file), so a run can touch neither the back end nor
 * another run.
 *
 * The schedule is 00:30 in Taiwan (16:30 UTC), after the change of day
 * there, when the back end publishes (a run that comes first checks up to
 * the line of the day before).
 */
export const REVERIFY_WORKFLOW = "reverify.yml";
export const REVERIFY_ON: Yaml = { schedule: [{ cron: "30 16 * * *" }], workflow_dispatch: null };
export const REVERIFY_GROUP = "reverify";
/** The script of .github/workflows/ that each of its jobs runs. */
export const REVERIFY_SCRIPT = "reverify.sh";
/** Where each proof log is published (ADR-0027, ADR-0028). */
export const REVERIFY_DATA = { test: "https://test-data.iamreal.tw/", production: "https://data.iamreal.tw/" } as const;
/** The job builds both commands and rebuilds every key of the circuit table from its row's commit. */
const reverifyJob = (proofLog: keyof typeof REVERIFY_DATA): YamlMap => ({
  "runs-on": "ubuntu-24.04",
  "timeout-minutes": "360",
  steps: [
    // The whole history: each key is rebuilt from the commit its row of the circuit table names.
    { uses: uses("actions/checkout"), with: { "persist-credentials": "false", "fetch-depth": "0" } },
    step("actions/setup-go"),
    step("actions/setup-node"),
    { name: "Install the pinned Rust toolchain", run: "rustup toolchain install 1.99.1 --profile minimal" },
    { name: "Build spartan-verify", run: 'cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml --target-dir "$RUNNER_TEMP/spartan-verify"' },
    { name: "Rebuild the verification keys", run: 'verifier/spartan-verify/rebuild-keys.sh "$RUNNER_TEMP/card-proof" --from-commits' },
    { name: "Build iamreal-verify", run: 'go build -o "$RUNNER_TEMP/iamreal-verify" ./cmd/iamreal-verify' },
    { name: `Re-verify the ${proofLog} proof log from record 1`, id: "reverify", run: `bash .github/workflows/${REVERIFY_SCRIPT} ${proofLog} ${REVERIFY_DATA[proofLog]}` },
    { name: "Notify maintainer of repeated proof randomness", if: "steps.reverify.outputs.repeated-randomness == 'true'", run: `echo "::warning::The ${proofLog} proof log passed re-verification with repeated proof randomness. See the re-verification step for the affected records."; exit 1` },
  ],
});
/** Its jobs, exactly: the test proof log and the production one. */
export const REVERIFY_JOBS: YamlMap = {
  test: reverifyJob("test"),
  production: reverifyJob("production"),
};

/** Cache writers are triggered only by pushes to main. */
export const CACHE_ON: Yaml = { push: { branches: ["main"] } };
/**
 * upload-android.yml (#175, ADR-0036) and upload-android-test.yml
 * (#483): build an app of Android, the production app (tw.iamreal.app) and
 * the test app (tw.iamreal.app.test), and put it on its internal testing
 * track of Google Play, when the maintainer starts it by hand
 * (workflow_dispatch) on main. A file for each app, so that their runs are
 * counted apart (the build number, ADR-0036). The jobs of each, exactly,
 * the same but for the app (androidUploadJobs), and the production app's
 * first job, "tested" (above), which the build job needs:
 *
 * - build: no secret. It stops first when the run is not on main, and
 *   checks out main, or in the production app's the commit "tested" handed
 *   on. Then
 *   the version (.github/workflows/android-version.sh: the date in Taiwan
 *   and the run's number, plus the app's number), the steps of the android
 *   check up to Gradle, and the app's bundle task with that version, which
 *   runs the checks of the bundle (android/app/build.gradle.kts:
 *   checkBundle, checkManifest, checkLibraries); it hands the bundle on as
 *   an artifact.
 * - upload: `environment: app-test`, whose secrets GitHub gives only to jobs
 *   on main (#162), the same for the two apps (ADR-0036). It runs no build:
 *   it signs the bundle the build job checked with the upload key
 *   (android-sign.sh), keeps the signed bundle as an artifact (for when the
 *   API does not take it: .github/docs/README.md), then uploads it to the app's
 *   package (play-upload.sh). Each secret is in the env of the one step that
 *   uses it.
 *
 * Its token reads the code only (`permissions`), and it has no cache
 * (`cache-mode: none`).
 */
export const UPLOAD_ANDROID_WORKFLOW = "upload-android.yml";
export const UPLOAD_ANDROID_TEST_WORKFLOW = "upload-android-test.yml";
export const UPLOAD_ANDROID_TEST_ON: Yaml = { workflow_dispatch: null };
export const UPLOAD_ANDROID_ON: Yaml = productionUploadOn(UPLOAD_ANDROID_TEST_WORKFLOW);
export const UPLOAD_ANDROID_GROUP = "upload-android";
export const UPLOAD_ANDROID_TEST_GROUP = "upload-android-test";
/** The scripts of .github/workflows/ that the two upload workflows run. */
export const UPLOAD_ANDROID_SCRIPTS: readonly string[] = ["android-version.sh", "android-sign.sh", "play-upload.sh"];

/** What tells the two apps' uploads apart. */
interface AndroidApp {
  /** The build type (android/app/build.gradle.kts), and so the bundle task and where AGP leaves the bundle. */
  buildType: string;
  /** The step's name for the version and the build task. */
  versionStep: string;
  buildStep: string;
  /** The build-number offset android-version.sh adds to the run's number (ADR-0036). */
  offset: string;
  /** The artifacts. */
  artifact: string;
  /** The step's name for the upload, and the package on Google Play. */
  uploadStep: string;
  packageName: string;
  /** For the production app: the test app's upload workflow, which must have succeeded on the commit built. */
  tested?: string;
}

/** The two jobs of an app's upload workflow. */
function androidUploadJobs(app: AndroidApp): YamlMap {
  const task = `bundle${app.buildType[0]!.toUpperCase()}${app.buildType.slice(1)}`;
  const file = `app-${app.buildType}.aab`;
  // Where the build job leaves the bundle (AGP's place for it), and where the upload job puts the signed one.
  const unsigned: YamlMap = { name: app.artifact, path: `android/app/build/outputs/bundle/${app.buildType}/${file}` };
  const signed = `signed/${file}`;
  const tested = testedParts(app.tested);
  return {
    ...tested.first,
    build: {
      ...tested.needs,
      "runs-on": "ubuntu-24.04",
      "timeout-minutes": "30",
      steps: [
        { name: "Only from main", run: 'test "$GITHUB_REF" = refs/heads/main' },
        tested.checkout,
        {
          name: app.versionStep,
          id: "version",
          run: `bash .github/workflows/android-version.sh "$GITHUB_RUN_NUMBER" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" ${app.offset} >> "$GITHUB_OUTPUT"`,
        },
        ...ANDROID_SETUP,
        {
          name: app.buildStep,
          "working-directory": "android",
          env: { VERSION_NAME: "${{ steps.version.outputs.name }}", VERSION_CODE: "${{ steps.version.outputs.code }}" },
          run: gradlewThroughRetry(`${task} -Piamreal.versionName="$VERSION_NAME" -Piamreal.versionCode="$VERSION_CODE"`),
        },
        { uses: uses("actions/upload-artifact"), with: { ...unsigned, "if-no-files-found": "error" } },
      ],
    },
    upload: {
      needs: "build",
      "runs-on": "ubuntu-24.04",
      "timeout-minutes": "20",
      environment: APP_ENVIRONMENT,
      steps: [
        step("actions/checkout"),
        { uses: uses("actions/download-artifact"), with: { name: app.artifact, path: "${{ runner.temp }}/bundle" } },
        {
          name: "Sign the bundle with the upload key",
          env: { ANDROID_UPLOAD_KEYSTORE_BASE64: "${{ secrets.ANDROID_UPLOAD_KEYSTORE_BASE64 }}", ANDROID_UPLOAD_KEYSTORE_PASSWORD: "${{ secrets.ANDROID_UPLOAD_KEYSTORE_PASSWORD }}" },
          run: `JAVA_HOME="$JAVA_HOME_17_X64" bash .github/workflows/android-sign.sh "$RUNNER_TEMP/bundle/${file}" "$RUNNER_TEMP/${signed}"`,
        },
        { uses: uses("actions/upload-artifact"), with: { name: `${app.artifact}-signed`, path: `\${{ runner.temp }}/${signed}`, "if-no-files-found": "error" } },
        {
          name: app.uploadStep,
          env: { PLAY_SERVICE_ACCOUNT_JSON: "${{ secrets.PLAY_SERVICE_ACCOUNT_JSON }}" },
          run: `bash .github/workflows/play-upload.sh ${app.packageName} "$RUNNER_TEMP/${signed}"`,
        },
      ],
    },
  };
}

export const UPLOAD_ANDROID_JOBS: YamlMap = androidUploadJobs({
  buildType: "release",
  versionStep: "The version, the date in Taiwan, and the run's number",
  buildStep: "gradlew bundleRelease, with the checks of the bundle",
  offset: "0",
  artifact: "android-bundle",
  uploadStep: "Upload to Google Play's internal testing",
  packageName: "tw.iamreal.app",
  tested: UPLOAD_ANDROID_TEST_WORKFLOW,
});
export const UPLOAD_ANDROID_TEST_JOBS: YamlMap = androidUploadJobs({
  buildType: "trial",
  versionStep: "The version, the date in Taiwan, and the run's number plus 1,000,000",
  buildStep: "gradlew bundleTrial, the test app, with the checks of the bundle",
  offset: "1000000",
  artifact: "android-test-bundle",
  uploadStep: "Upload to Google Play's internal testing of the test app",
  packageName: "tw.iamreal.app.test",
});

/** The only lines of all the workflows with the word "secrets" in them, comments included. */
export const SECRET_LINES: readonly string[] = [
  "deploy-production.yml:          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "deploy-production.yml:          R2_PROVING_KEYS_ACCESS_KEY_ID: ${{ secrets.R2_PROVING_KEYS_ACCESS_KEY_ID }}",
  "deploy-production.yml:          R2_PROVING_KEYS_SECRET_ACCESS_KEY: ${{ secrets.R2_PROVING_KEYS_SECRET_ACCESS_KEY }}",
  "deploy-production.yml:          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}",
  "deploy-production.yml:          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "deploy-production.yml:          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO }}",
  "deploy-production.yml:          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "deploy-studio-test.yml:    secrets:",
  "deploy-studio-test.yml:          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO_TEST }}",
  "deploy-studio-test.yml:          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "deploy-test.yml:    secrets:",
  "deploy-test.yml:          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "deploy-test.yml:          R2_PROVING_KEYS_ACCESS_KEY_ID: ${{ secrets.R2_PROVING_KEYS_ACCESS_KEY_ID_TEST }}",
  "deploy-test.yml:          R2_PROVING_KEYS_SECRET_ACCESS_KEY: ${{ secrets.R2_PROVING_KEYS_SECRET_ACCESS_KEY_TEST }}",
  "deploy-test.yml:          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}",
  "deploy-test.yml:          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "deploy-verified-test.yml:    secrets:",
  "deploy-verified-test.yml:      CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "deploy-verified-test.yml:      CLOUDFLARE_API_TOKEN_TEST: ${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}",
  "deploy-verified-test.yml:      R2_PROVING_KEYS_ACCESS_KEY_ID_TEST: ${{ secrets.R2_PROVING_KEYS_ACCESS_KEY_ID_TEST }}",
  "deploy-verified-test.yml:      R2_PROVING_KEYS_SECRET_ACCESS_KEY_TEST: ${{ secrets.R2_PROVING_KEYS_SECRET_ACCESS_KEY_TEST }}",
  "deploy-verified-test.yml:    secrets:",
  "deploy-verified-test.yml:      CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "deploy-verified-test.yml:      CLOUDFLARE_API_TOKEN_STUDIO_TEST: ${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO_TEST }}",
  "deploy-verified-test.yml:          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}",
  "deploy-verified-test.yml:          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "deploy-verified-test.yml:          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO_TEST }}",
  "deploy-verified-test.yml:          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "deploy-verified-test.yml:          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}",
  "deploy-verified-test.yml:          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "upload-android-test.yml:          ANDROID_UPLOAD_KEYSTORE_BASE64: ${{ secrets.ANDROID_UPLOAD_KEYSTORE_BASE64 }}",
  "upload-android-test.yml:          ANDROID_UPLOAD_KEYSTORE_PASSWORD: ${{ secrets.ANDROID_UPLOAD_KEYSTORE_PASSWORD }}",
  "upload-android-test.yml:          PLAY_SERVICE_ACCOUNT_JSON: ${{ secrets.PLAY_SERVICE_ACCOUNT_JSON }}",
  "upload-android.yml:          ANDROID_UPLOAD_KEYSTORE_BASE64: ${{ secrets.ANDROID_UPLOAD_KEYSTORE_BASE64 }}",
  "upload-android.yml:          ANDROID_UPLOAD_KEYSTORE_PASSWORD: ${{ secrets.ANDROID_UPLOAD_KEYSTORE_PASSWORD }}",
  "upload-android.yml:          PLAY_SERVICE_ACCOUNT_JSON: ${{ secrets.PLAY_SERVICE_ACCOUNT_JSON }}",
  "upload-ios-test.yml:          IOS_DIST_P12_BASE64: ${{ secrets.IOS_DIST_P12_BASE64 }}",
  "upload-ios-test.yml:          IOS_DIST_P12_PASSWORD: ${{ secrets.IOS_DIST_P12_PASSWORD }}",
  "upload-ios-test.yml:          IOS_TEST_APPSTORE_PROFILE_BASE64: ${{ secrets.IOS_TEST_APPSTORE_PROFILE_BASE64 }}",
  "upload-ios-test.yml:          APP_STORE_CONNECT_API_KEY_P8: ${{ secrets.APP_STORE_CONNECT_API_KEY_P8 }}",
  "upload-ios-test.yml:          APP_STORE_CONNECT_API_KEY_ID: ${{ secrets.APP_STORE_CONNECT_API_KEY_ID }}",
  "upload-ios-test.yml:          APP_STORE_CONNECT_API_ISSUER_ID: ${{ secrets.APP_STORE_CONNECT_API_ISSUER_ID }}",
  "upload-ios.yml:          IOS_DIST_P12_BASE64: ${{ secrets.IOS_DIST_P12_BASE64 }}",
  "upload-ios.yml:          IOS_DIST_P12_PASSWORD: ${{ secrets.IOS_DIST_P12_PASSWORD }}",
  "upload-ios.yml:          IOS_APPSTORE_PROFILE_BASE64: ${{ secrets.IOS_APPSTORE_PROFILE_BASE64 }}",
  "upload-ios.yml:          APP_STORE_CONNECT_API_KEY_P8: ${{ secrets.APP_STORE_CONNECT_API_KEY_P8 }}",
  "upload-ios.yml:          APP_STORE_CONNECT_API_KEY_ID: ${{ secrets.APP_STORE_CONNECT_API_KEY_ID }}",
  "upload-ios.yml:          APP_STORE_CONNECT_API_ISSUER_ID: ${{ secrets.APP_STORE_CONNECT_API_ISSUER_ID }}",
];

/**
 * The checks the ruleset of main requires before a pull request is merged,
 * and that the merge queue waits for (#180): jobs of checks.yml, by their
 * ids, none with a `name`. Required checks are matched by job name ("make sure
 * that job names are unique across all workflows. Using the same job name in
 * multiple workflows can cause ambiguous status check results",
 * https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches),
 * and `name` sets "a name for the job, which is displayed in the GitHub UI"
 * (https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idname).
 * That a job with no `name` reports under its id is not written there; it is
 * what is seen: the ruleset of main requires go, typescript and device-core,
 * the ids of these jobs, none with a name (read 2026-11-21). android, the job
 * added after that, goes into the ruleset with the merge queue (#180). A job
 * renamed or given a name reports a check the ruleset does not wait for, and
 * the one it waits for never comes.
 */
export const REQUIRED_CHECKS: readonly string[] = ["go", "typescript", "device-core", "android"];

const ANDROID_PARTS = ["android-apk", "android-jvm"] as const;
const ANDROID_AGGREGATE_STEP: YamlMap = {
  name: "Both Android parts passed",
  env: { APK: "${{ needs.android-apk.result }}", JVM: "${{ needs.android-jvm.result }}" },
  run: 'printf \'android-apk %s / android-jvm %s\\n\' "$APK" "$JVM" && [ "$APK" = success ] && [ "$JVM" = success ]',
};
const GO_PARTS = ["go-tests", "go-container"] as const;
const GO_AGGREGATE_STEP: YamlMap = {
  name: "Both Go parts passed",
  env: { TESTS: "${{ needs.go-tests.result }}", CONTAINER: "${{ needs.go-container.result }}" },
  run: 'printf \'go-tests %s / go-container %s\\n\' "$TESTS" "$CONTAINER" && [ "$TESTS" = success ] && [ "$CONTAINER" = success ]',
};
const SPLIT_CHECKS = {
  go: { parts: GO_PARTS, label: "Go", aggregate: GO_AGGREGATE_STEP },
  android: { parts: ANDROID_PARTS, label: "Android", aggregate: ANDROID_AGGREGATE_STEP },
} as const;

/** Each required check and build part uses this output of the changes job. */
export const GATED_JOBS: Readonly<Record<string, string>> = {
  "go-tests": "go", "go-container": "go", go: "go",
  "typescript-parts": "typescript", typescript: "typescript", "device-core": "device-core",
  "android-apk": "android", "android-jvm": "android", android: "android",
};

/**
 * Both conditions let a job run if changes fails: only an explicit false from a successful changes job allows a skip.
 * A required check keeps always(): skipped, even by a cancellation, it would count as passed. The parts stop when the
 * run is cancelled, so the next push does not wait for them (#1986); their required check then fails.
 */
const gatedIf = (job: string, output: string): string => {
  const selected = `(needs.changes.result != 'success' || needs.changes.outputs.${output} != 'false')`;
  return REQUIRED_CHECKS.includes(job) ? `always() && ${selected}` : `\${{ !cancelled() && ${selected} }}`;
};

/**
 * PRs select checks by path (#206, #1379). Merge groups skip all four
 * (#1652). Full verification and a failed changes job run all checks.
 * When "A job is skipped by a conditional", "The job reports "Success""
 * (https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks#handling-skipped-but-required-checks).
 *
 * The lists accept a literal path, `<directory>/**`, a basename anywhere
 * in the tree and the suffix pattern for Go files. The lists are
 * given to the changes job as its env, each joined with spaces, and
 * .github/workflows/changed-paths.sh reads them from there: there is no
 * second copy. test/workflows.test.ts checks that each list holds what its
 * check uses, as far as reading the sources finds it (.github/docs/README.md
 * says what that does not find).
 */
/** Every check runs these workflows and scripts. */
const CHECK_SCRIPTS = [
  ".github/workflows/checks.yml",
  ".github/workflows/changed-paths.sh",
  ".github/workflows/cache-summary.py",
];
const INSTALL_PATHS = [
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "go.mod",
  "go.sum",
  "**/.gitattributes",
  ...ROOT_FILES_PATHS,
];
const GO_SHARED_PATHS = [...CHECK_SCRIPTS, ...INSTALL_PATHS];
const TYPESCRIPT_AND_DEVICE_CORE_SHARED_PATHS = [
  ...CHECK_SCRIPTS,
  "worker/test/workflows.ts",
  "worker/test/workflows.test.ts",
  ...INSTALL_PATHS,
];
/**
 * The go job: all Go files, every directory with a Go package, what their tests read
 * (the vectors and the specifications they quote, the copy), and the package.json files
 * `pnpm install --frozen-lockfile` compares with the lockfile.
 * The Container step also exercises the Worker test build, record submission,
 * publication and redaction through the shared protocol code.
 */
export const GO_PATHS: readonly string[] = [
  ...GO_SHARED_PATHS,
  "**/*.go",
  "**/go.mod",
  ".pnpmfile.js",
  ".pnpmfile.mjs",
  "patches/**",
  "cmd/**",
  "crl/**",
  "prooflog/**",
  "verifier/**",
  "spec/**",
  "design/copy/**",
  "design/face-contract.json",
  "design/fonts/web/**",
  "worker/container-verify.py",
  "worker/container.Dockerfile",
  "worker/container.Dockerfile.dockerignore",
  "worker/scripts/build-container.ts",
  "worker/src/**",
  "worker/site/**",
  "worker/tsconfig.json",
  "device-core/**",
  "worker/src/proof-container.ts",
  "worker/src/container-tree.ts",
  "worker/src/mirror.ts",
  "worker/src/verify.ts",
  "protocol/src/**",
  "worker/src/admin/access.ts",
  "worker/src/admin/index.ts",
  "worker/src/admin/redactions.ts",
  "worker/src/admin/routes.ts",
  "worker/src/api.ts",
  "worker/src/card-proofs-switch.ts",
  "worker/src/card-table.ts",
  "worker/src/crl-index.ts",
  "worker/src/crl-patch.ts",
  "worker/src/crl-time.ts",
  "worker/src/crl.ts",
  "worker/src/index.ts",
  "worker/src/issuers.ts",
  "worker/src/json.ts",
  "worker/src/proof-log-files.ts",
  "worker/src/proof-log.ts",
  "worker/src/rate-limit.ts",
  "worker/src/rebuild.ts",
  "worker/src/record-proof.ts",
  "worker/src/redaction-write.ts",
  "worker/src/round-budget.ts",
  "worker/src/settings.ts",
  "worker/src/submission.ts",
  "worker/src/views.ts",
  "worker/scripts/deploy.ts",
  "worker/scripts/deploy-build-checks.ts",
  "worker/scripts/deploy-environment.ts",
  "worker/scripts/face-css.ts",
  "worker/scripts/issuers-in-spec.ts",
  "worker/scripts/proof-page.ts",
  "worker/scripts/site-files.ts",
  "worker/scripts/verifier-modules.ts",
  "worker/test-build/**",
  "worker/test/access.ts",
  "worker/test/build.ts",
  "worker/test/harness.ts",
  "worker/test/native-container.ts",
  "worker/test/records-real.test.ts",
  "worker/test/records.ts",
  "worker/test/proofs.ts",
  "worker/test/check-container.sh",
  "worker/test/container-verifier.test.ts",
  "worker/test/crl-testdata.test.ts",
  "worker/test/crls.ts",
  "worker/test/container-capacity.py",
  "worker/test/container-capacity-fixture.ts",
  "worker/test/records-spartan.test.ts",
  "worker/test/worker-verifier-real.test.ts",
  "worker/test/worker-crl-tree-real.test.ts",
  "worker/wrangler.jsonc",
  "circuits/card-proof/**",
  "circuits/sha256.sh",
  "circuits/download.sh",
  "web/scripts/build-wasm.sh",
  "circuits/package.json",
  "protocol/package.json",
  "studio/package.json",
  "web/package.json",
  "worker/package.json",
  // The Container tests bundle the Worker, whose pages import the shared components.
  "design/ui/**",
];
/**
 * The typescript job: the five packages, what their tests read, the Go
 * programs worker/'s tests build and run, and android/, ios/, device-core/,
 * circuits/ and .github/, which the workflow and documentation tests read.
 * The tests also forbid package configuration files across the repository.
 * In docs/ the tests read docs/api/card-proof.md and the files of
 * docs/api/card-proof/ (test/docs-index.test.ts; where the card is on its image)
 * and the example in docs/developers.md (test/display-stops.test.ts).
 */
export const TYPESCRIPT_PATHS: readonly string[] = [
  ...TYPESCRIPT_AND_DEVICE_CORE_SHARED_PATHS,
  "**/*.go",
  "**/.npmrc",
  "**/.pnpmfile.cjs",
  "**/.pnpmfile.js",
  "**/.pnpmfile.mjs",
  "patches/**",
  "protocol/**",
  "worker/**",
  "studio/**",
  "web/**",
  "design/**",
  "docs/api/card-proof.md", "docs/api/card-proof/**", "docs/developers.md", "docs/playbooks/restore-redacted-account.md",
  "spec/**",
  "cmd/**",
  "crl/**",
  "prooflog/**",
  "verifier/**",
  "android/**",
  "ios/**",
  "device-core/**",
  ".github/workflows/**",
  ".github/full-flow/**",
  ".github/docs/**",
  ".github/**",
  "circuits/**",
];
/**
 * The device-core job: the Rust, circom witness build inputs, and files
 * that the tests read.
 */
export const DEVICE_CORE_PATHS: readonly string[] = [...TYPESCRIPT_AND_DEVICE_CORE_SHARED_PATHS, "device-core/**", "spec/**", "crl/testdata/**", "web/circuits/**", "verifier/vk/**", ".github/workflows/cache.yml", "circuits/card-proof/**", "circuits/sha256.sh", "circuits/download.sh", "android/install-ci-host-deps.sh", "verifier/spartan-verify/**", "rustfmt.toml", ".rustfmt.toml", "clippy.toml", ".clippy.toml", "web/scripts/build-wasm.sh"];
export const ANDROID_FLOW_COPY: readonly string[] = ["design/copy/app.json", "design/copy/card-proof.json"];
/** Inputs shared by the app build and the emulator flow. */
const ANDROID_SOURCES = [
  "android/**", "device-core/**", "circuits/card-proof/**", "circuits/sha256.sh", "circuits/download.sh",
  "spec/proof-verification.md", "spec/vectors/**",
];
const ANDROID_BUILD_SCRIPTS = [
  ".github/workflows/cache.yml", `.github/workflows/${GRADLE_RETRY_SCRIPT}`, "web/scripts/build-wasm.sh",
];
export const ANDROID_PATHS: readonly string[] = [
  ...CHECK_SCRIPTS, "**/.gitattributes", ".cargo/config.toml", ...ANDROID_SOURCES,
  "design/fonts/GenRyuMin2TW-B.otf", ...ANDROID_FLOW_COPY, "design/motion/hang.json", "design/motion/sense.json",
  "design/screens/proof-og-image.png", ...ANDROID_BUILD_SCRIPTS,
  // Additional files read by the JVM tests.
  "design/copy/app.md", "design/copy/card-proof/1-before.md", "docs/api/card-proof/face-preview.md",
  "design/tokens.json", "design/face-contract.json", "design/screens/proof-og-image-over.png",
];
/** A list of patterns for each required check, by the check's name. */
export type CheckLists = Readonly<Record<string, readonly string[]>>;
/** Each required check's list. */
export const CHECK_PATHS: CheckLists = { go: GO_PATHS, typescript: TYPESCRIPT_PATHS, "device-core": DEVICE_CORE_PATHS, android: ANDROID_PATHS };

// Exact, reviewed files only (#1611). A file on both lists needs both suites.
// The review pages use the admin frame, style and clock, and report counts to the Worker.
export const STUDIO_FILES = [
  "design/copy/studio-contrast.md", "design/copy/studio-hold.md", "design/copy/studio-publish.md",
  "design/copy/studio-topics.md", "design/copy/studio.md", "design/screens/studio.md", "studio/README.md",
  "studio/docs/README.md", "studio/docs/accounts-and-workers.md", "studio/docs/guidelines.md",
  "studio/docs/listing.md", "studio/docs/review-counts.md", "studio/src/account-pages.ts", "studio/src/account.ts",
  "studio/src/accounts.ts", "studio/src/batch-upload-copy.ts", "studio/src/batch-upload-script.ts",
  "studio/src/card-css.ts", "studio/src/editor-script.ts", "studio/src/forms.ts", "studio/src/guidelines-assets.ts",
  "studio/src/guidelines-picture.ts", "studio/src/guidelines.ts", "studio/src/headers.ts",
  "studio/src/hold-notice.ts", "studio/src/index.ts", "studio/src/limits.ts", "studio/src/listed-work-page.ts",
  "studio/src/listing.ts", "studio/src/mail.ts", "studio/src/mails.ts", "studio/src/notice.ts",
  "studio/src/pages.ts", "studio/src/picture.ts", "studio/src/review-counts.ts", "studio/src/review/access.ts",
  "studio/src/review/decisions.ts", "studio/src/review/index.ts", "studio/src/review/pages.ts",
  "studio/src/review/routes.ts", "studio/src/review/work-pages.ts", "studio/src/routes.ts",
  "studio/src/setting.ts", "studio/src/source-image-script.ts", "studio/src/style.ts",
  "studio/src/subject-boxes.ts", "studio/src/target.ts", "studio/src/terms.ts", "studio/src/threads.ts",
  "studio/src/uploads.ts",
  "studio/src/work-pages.ts", "studio/src/work.ts", "studio/test-build/index.ts",
  "studio/test-build/publication-text.ts", "studio/test-build/target.ts", "studio/test-build/topics.ts",
  "studio/test/apart.test.ts", "studio/test/build.ts", "studio/test/config.test.ts",
  "studio/test/contact-notice.test.ts", "studio/test/contrast.test.ts", "studio/test/copy.test.ts",
  "studio/test/face-contract.test.ts", "studio/test/first-appearance.test.ts", "studio/test/harness.ts",
  "studio/test/imports.test.ts", "studio/test/legacy.test.ts", "studio/test/limits.test.ts",
  "studio/test/listed-work-page.test.ts", "studio/test/listing.test.ts", "studio/test/publish-deploy.test.ts",
  "studio/test/publish.test.ts", "studio/test/registration.ts", "studio/test/review.test.ts",
  "studio/test/studio-hold.test.ts", "studio/test/studio.test.ts", "studio/test/style.test.ts",
  "studio/test/topics.test.ts", "studio/test/work-forms.ts",
  "studio/test/work-wall.test.ts", "studio/test/works.test.ts", "web/test/studio-widths.ts", "web/test/worker-studio-account.ts",
  "web/test/worker-studio-browser.ts", "web/test/worker-studio-contrast.ts", "web/test/worker-studio-decisions.ts",
  "web/test/worker-studio-preview.ts", "web/test/worker-studio-publish.ts", "web/test/worker-studio-replace.ts",
  "web/test/worker-studio-signup.ts",
  "web/test/worker-studio-upload.ts", "web/test/worker-studio.ts",
  "worker/src/admin/frame.tsx", "worker/src/admin/review-counts.ts", "worker/src/admin/style.ts",
  "worker/src/admin/time.ts",
];
export const ADMIN_FILES = [
  "design/copy/admin.md", "design/copy/studio-hold.md", "web/test/worker-admin.ts", "worker/admin-ui/README.md",
  "worker/admin-ui/accounts.css", "worker/admin-ui/accounts.tsx", "worker/admin-ui/faces.css",
  "worker/admin-ui/faces.tsx", "worker/admin-ui/owner-request.tsx", "worker/docs/admin.md",
  "worker/src/admin/access.ts", "worker/src/admin/account-assets.ts", "worker/src/admin/account-lookup.ts",
  "worker/src/admin/arrange-page.ts", "worker/src/admin/display-stops.ts", "worker/src/admin/face-assets.ts",
  "worker/src/admin/face-patrol.ts", "worker/src/admin/faces-page.ts", "worker/src/admin/frame.tsx",
  "worker/src/admin/index.ts", "worker/src/admin/owner-settings.ts", "worker/src/admin/pages.ts",
  "worker/src/admin/patrol-page.ts", "worker/src/admin/patrol-service.ts", "worker/src/admin/redactions.ts",
  "worker/src/admin/review-counts.ts", "worker/src/admin/routes.ts", "worker/src/admin/style.ts",
  "worker/src/admin/time.ts", "worker/src/admin/views.ts", "worker/test/admin.test.ts",
  "worker/test/face-patrol-admin.test.ts",
];

/** Whether repository-relative `path` is included by the ordered path filter. */
export function matchesPaths(patterns: readonly string[], path: string): boolean {
  // GitHub's paths filter uses the last matching pattern. The shell-based
  // required checks use positive patterns only (see pathsProblems).
  let included = false;
  for (const pattern of patterns) {
    const exclude = pattern.startsWith("!");
    const p = exclude ? pattern.slice(1) : pattern;
    let matches: boolean;
    if (p === "**/*.go") matches = path.endsWith(".go");
    else if (p.startsWith("**/")) matches = path.split("/").at(-1) === p.slice(3);
    else if (p.endsWith("/**")) matches = path.startsWith(p.slice(0, -2));
    else matches = path === p;
    if (matches) included = !exclude;
  }
  return included;
}

/**
 * The problems in the lists themselves: a pattern of another form, a list
 * without the paths every list has, or, where `isDirectory` says which
 * paths are directories of the repository, a directory written without
 * `/**`, which the script takes for one file's name and which then matches
 * nothing.
 */
export function pathsProblems(lists: CheckLists, isDirectory: (path: string) => boolean = () => false): string[] {
  const problems: string[] = [];
  if (!same(Object.keys(lists).sort(), [...REQUIRED_CHECKS].sort())) problems.push(`the lists are not one for each required check: ${Object.keys(lists).join(", ")}`);
  for (const [check, list] of Object.entries(lists)) {
    for (const p of list) {
      const valid = p === "**/*.go" || /^\*\*\/[A-Za-z0-9._-]+$/.test(p) || /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*(\/\*\*)?$/.test(p);
      if (!valid || p.split("/").some((part) => part === "." || part === "..")) problems.push(`${check}: invalid path pattern: ${p}`);
    }
    for (const p of list) if (!p.endsWith("/**") && isDirectory(p)) problems.push(`${check}: a directory without /**: ${p}`);
    const required = check === "android" ? CHECK_SCRIPTS : check === "go" ? GO_SHARED_PATHS : TYPESCRIPT_AND_DEVICE_CORE_SHARED_PATHS;
    for (const p of required) if (!list.includes(p)) problems.push(`${check}: ${p} is not in the list`);
  }
  return problems;
}

// Level one: verify the complete evidence before a future deployment (#1599).
export const VERIFIED_COMMIT_SCRIPTS = ["verified-commit.sh", "verified_commit.py"] as const;
/** The script the changes job (CHANGES_JOB) runs. */
export const CHANGED_PATHS_SCRIPT = ".github/workflows/changed-paths.sh";
/** The name of the env variable that hands a check's list to the script: GO_PATHS, DEVICE_CORE_PATHS. */
export const pathsEnvName = (check: string): string => `${check.toUpperCase().replaceAll("-", "_")}_PATHS`;
const isMap = (v: Yaml | undefined): v is YamlMap => typeof v === "object" && v !== null && !Array.isArray(v);
const verifiedCheckout = {
  uses: uses("actions/checkout"),
  with: { "persist-credentials": "false", "fetch-depth": "0", ref: "${{ github.sha }}" },
};
const verifiedScript = "python3 -I -B .github/workflows/verified_round.py";
const verifiedRead = { GH_TOKEN: "${{ github.token }}" };
const verifiedChecks = ["checks", "checks-browser", "checks-ios", "checks-circuits", "android-flow"];
const verifiedCalls = Object.fromEntries(verifiedChecks.map(id => [id, {
  name: id + ".yml", needs: "verified-plan",
  ...(id === "checks-circuits" ? { "cache-mode": "none" } : {}),
  uses: `./.github/workflows/${id}.yml`, with: { candidate: "${{ needs.verified-plan.outputs.sha }}" },
}]));
const verifiedJobs = {
  "verified-plan": {
    "runs-on": "ubuntu-24.04", "timeout-minutes": "5",
    outputs: { sha: "${{ steps.plan.outputs.sha }}" },
    steps: [verifiedCheckout, { name: "Plan full verification", id: "plan", env: verifiedRead, run: verifiedScript + " plan" }],
  },
  ...verifiedCalls,
  verified: {
    if: "always()", needs: ["verified-plan", ...verifiedChecks],
    "runs-on": "ubuntu-24.04", "timeout-minutes": "10",
    steps: [
      verifiedCheckout,
      { uses: uses("actions/download-artifact"), if: "needs.checks-browser.result == 'success'",
        with: { name: "screens-web", path: "${{ runner.temp }}/screens" } },
      { name: "Check full verification", id: "evidence",
        env: { ...verifiedRead, NEEDS_JSON: "${{ toJSON(needs) }}" }, run: verifiedScript + " finish" },
      { name: "Complete verified round", if: "success() && steps.evidence.outcome == 'success'", run: 'echo "Verified $GITHUB_SHA"' },
    ],
  },
};
const verifiedTriggers = {
  push: { branches: ["main"] },
  workflow_dispatch: { inputs: {
    failed_run: { description: "Failed main push run ID", required: "true", type: "string" },
    reason: { description: "Reason for a full retry", required: "true", type: "choice", options: ["infrastructure", "flaky-test"] },
  } },
};
const verifiedTitle = "${{ github.event_name == 'push' && 'Verify main' || format('Retry {0} {1}', inputs.failed_run, inputs.reason) }}";

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const extra = (v: YamlMap, allowed: readonly string[]): string[] => Object.keys(v).filter((k) => !allowed.includes(k));

/**
 * The problems with caches (CACHE_MODE) that are read line by line as
 * written, so that they hold whatever job or step the line is in: a
 * `cache-mode` below the top level (except the exact cold circuit call), and
 * a cache action the workflow's mode does not go with. Cache keys must
 * match exactly, so no workflow may set `restore-keys`. A line with
 * `actions/cache` in it that is not a comment is a use of a cache action. The
 * caches the other actions keep are off where the jobs written here use
 * them: WITH gives setup-node `package-manager-cache: false` and setup-go
 * `cache: false`, exactly. In the workflows of level two, what those actions
 * are given is not looked at.
 */
function cacheProblems(file: string, text: string): string[] {
  const problems: string[] = [];
  const mode = cacheMode(file);
  for (const [i, l] of text.split("\n").entries()) {
    if (/^ *#/.test(l)) continue;
    // Only the exact circuit call in verifiedJobs can opt out of all caches.
    if (file === VERIFIED_MAIN && l === "    cache-mode: none") continue;
    if (/cache-mode/.test(l) && !/^cache-mode: /.test(l)) problems.push(`${file}: line ${i + 1}: cache-mode below the top level, or not written as the key of a line`);
    if (/^ *["']?restore-keys["']? *:/.test(l)) problems.push(`${file}: line ${i + 1}: restore-keys allows a partial cache match`);
    if (!/actions\/cache/.test(l)) continue;
    const action = /uses: (actions\/cache(?:\/[\w.-]+)*)@/.exec(l)?.[1] ?? "actions/cache";
    const p = (s: string): number => problems.push(`${file}: line ${i + 1}: uses ${action}${s}`);
    if (mode === "none") p(": this workflow may use no cache");
    else if (mode === "read" && action !== CACHE_RESTORE) p(", which saves a cache: this workflow may only restore one");
  }
  return problems;
}

/**
 * The workflow that runs the iOS check again, once, when GitHub gave its job
 * no machine (rerun-ios.yml, #869). This workflow started by workflow_run
 * and the one job whose GITHUB_TOKEN can write to Actions (`actions: write`,
 * which the API of a re-run needs). That token can also approve, cancel and delete
 * runs, delete caches and artifacts, and start the workflows started by
 * hand, so what runs with it is written here:
 * two steps, GitHub's checkout at its commit and the script, of main (with
 * workflow_run, GITHUB_SHA is the "Last commit on default branch",
 * https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run),
 * never a pull request's. No secret, no cache, no artifact of the run before;
 * of the event only the run's number goes to the script, through env.
 */
export const RERUN_IOS_WORKFLOW = "rerun-ios.yml";
export const RERUN_IOS_SCRIPT = "rerun-ios.sh";
export const RERUN_IOS_ON: Yaml = { workflow_run: { workflows: ["checks-ios"], types: ["completed"] } };
export const RERUN_IOS_JOBS: YamlMap = {
  rerun: {
    if: "github.event.workflow_run.event == 'pull_request' && github.event.workflow_run.conclusion == 'failure' && github.event.workflow_run.run_attempt == 1",
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "5",
    permissions: { actions: "write", contents: "read" },
    steps: [
      { uses: uses("actions/checkout"), with: { "persist-credentials": "false" } },
      {
        name: "Run the iOS check again when no runner took it",
        env: { GH_TOKEN: "${{ github.token }}", RUN_ID: "${{ github.event.workflow_run.id }}" },
        run: `bash .github/workflows/${RERUN_IOS_SCRIPT} "$RUN_ID"`,
      },
    ],
  },
};

/** The off-site copy (ADR-0033), independent of the daily re-verification. */
export const OFFSITE_COPY_WORKFLOW = "offsite-copy.yml";
export const OFFSITE_COPY_SCRIPT = "offsite-copy.sh";
const OFFSITE_COPY_ON: Yaml = { schedule: [{ cron: "45 16 * * *" }], workflow_dispatch: null };
const OFFSITE_COPY_MAIN = "github.repository == 'iamreal-tw/iamreal' && github.ref == 'refs/heads/main'";
/**
 * The production job runs in its own environment (ADR-0033): the AWS role
 * trusts that environment's OIDC subject, which GitHub gives only to main
 * (the environment's setting, not in the repository; #111).
 */
const OFFSITE_COPY_PRODUCTION_ENVIRONMENT = "offsite-copy-production";
const offsiteCopyJob = (kind: string, site: string, bucket: string, environment?: string): YamlMap => ({
  if: OFFSITE_COPY_MAIN,
  "runs-on": "ubuntu-24.04",
  "timeout-minutes": "60",
  ...(environment === undefined ? {} : { environment }),
  permissions: { contents: "read", "id-token": "write" },
  steps: [
    step("actions/checkout"),
    step("actions/setup-go"),
    { name: "Build iamreal-verify", run: 'go build -o "$RUNNER_TEMP/iamreal-verify" ./cmd/iamreal-verify' },
    { name: `Copy the ${kind} proof log and CRL archive`, run: `bash .github/workflows/${OFFSITE_COPY_SCRIPT} ${kind} ${site} ${bucket}` },
  ],
});
const OFFSITE_COPY_JOBS: YamlMap = {
  test: offsiteCopyJob("test", "https://test-data.iamreal.tw/", "iamreal-offsite-test"),
  production: offsiteCopyJob("production", "https://data.iamreal.tw/", "iamreal-offsite-prod", OFFSITE_COPY_PRODUCTION_ENVIRONMENT),
};

/**
 * Android's whole card proof flow (#911) runs on matching PRs and on
 * every formal verification of main, regardless of paths.
 *
 * The paths are the android job's own (what the app is built from), and what
 * starts the flow: the test backend and its native Container harness, and the
 * scripts of the workflow. Of design/copy/, the two files the app carries
 * and the flow reads, not the directory: the rest is the website's pages,
 * and what only the app's unit tests read (the android job's). Not the back end (worker/ and what it
 * imports): most of its changes are not the app's, and formal verification
 * covers all paths.
 */
export const ANDROID_FLOW_WORKFLOW = "android-flow.yml";
export const ANDROID_FLOW_PARTS = PARTS.map((_, index) => String(index + 1));
export const ANDROID_FLOW_INPUT_SCRIPT = "android-flow.inputs.sh";
export const ANDROID_FLOW_INPUTS = {
  "build-app": "android-fake-app",
  "build-tools": "android-test-tools",
} as const;
export const ANDROID_FLOW_SCRIPTS: readonly string[] = [ANDROID_FLOW_INPUT_SCRIPT, "android-emulator.sh", "android-flow.sh"];
export const ANDROID_FLOW_PATHS: readonly string[] = [
  ...ANDROID_SOURCES, "design/fonts/**", ...ANDROID_FLOW_COPY, "design/motion/**",
  "design/screens/proof-og-image.png", "docs/api/card-proof/**", ...ANDROID_BUILD_SCRIPTS,
  "verifier/spartan-verify/**",
  "web/test/app-backend.ts",
  "worker/container-verify.py",
  "worker/test/native-container.ts",
  "web/test/e2e/redacted-slot.ts",
  "worker/test/access.ts",
  "web/test/e2e/worker-site.ts",
  "web/test/fixtures/**",
  ".github/workflows/cache-summary.py",
  ...[...ANDROID_FLOW_SCRIPTS, ANDROID_FLOW_WORKFLOW].map((f) => `.github/workflows/${f}`),
];
/**
 * The workflows, exactly, by file name, in the two levels of CONTRIBUTING.md
 * ("部署會執行到的東西"). A new file is in neither, and that is a problem: whoever
 * adds one says which level it is.
 *
 * Level one: what builds and deploys the sites, uploads, re-verifies every
 * day, and re-runs the iOS check. Their jobs are written out above and must be exactly those, and
 * the files hold printable ASCII only.
 *
 * Level two: workflows that only run checks. They are held to the common rules (no line with "secrets", the actions
 * of the list at their commits, `permissions` of the workflow exactly
 * `contents: read`, the `cache-mode` of CACHE_MODE) and to levelTwoProblems.
 * A file with a secret or a token that can write is turned away here, so it
 * can only be of level one.
 */
export const LEVEL_ONE: readonly string[] = [pairedWorkflow, TEST_BUILD_WORKFLOW, STUDIO_DEPLOY_WORKFLOW, "deploy-test.yml", PRODUCTION_DEPLOY_WORKFLOW, OFFSITE_COPY_WORKFLOW, RERUN_IOS_WORKFLOW, REVERIFY_WORKFLOW, IOS_NIGHTLY_WORKFLOW, UPLOAD_ANDROID_TEST_WORKFLOW, UPLOAD_ANDROID_WORKFLOW, IOS_TEST_UPLOAD_WORKFLOW, IOS_UPLOAD_WORKFLOW];
export const CHECKS_WORKFLOW = "checks.yml";
/**
 * The apps holders already have against the back end of this commit (#1771,
 * .github/old-apps/README.md): on a pull request, by these paths only; on a
 * push to main, every night and by hand, whatever changed.
 */
export const OLD_APPS_WORKFLOW = "checks-old-apps.yml";
export const OLD_APPS_PATHS: readonly string[] = [".github/old-apps/**", `.github/workflows/${OLD_APPS_WORKFLOW}`];
/**
 * The verifier that reads the key's matrices once against the unmodified
 * spartan-verify (#2056, verifier/spartan-verify-stream/README.md): on a
 * pull request, by these paths only (the package, what it is compared
 * with, and what the keys are rebuilt from); every night and by hand,
 * whatever changed.
 */
export const STREAM_VERIFIER_WORKFLOW = "checks-stream-verifier.yml";
export const STREAM_VERIFIER_PATHS: readonly string[] = [
  "verifier/spartan-verify-stream/**", "verifier/spartan-verify/**", "spec/vectors/spartan-verify/**", "spec/proof-verification.md",
  "cmd/iamreal-verify/testdata/card-proofs/**", "circuits/card-proof/**", "circuits/sha256.sh", "circuits/download.sh",
  "device-core/rust-toolchain.toml", `.github/workflows/${STREAM_VERIFIER_WORKFLOW}`,
];
export const LEVEL_TWO: readonly string[] = [VERIFIED_MAIN, ANDROID_FLOW_WORKFLOW, CACHE_WORKFLOW, "checks-browser.yml", "checks-circuits.yml", "checks-ios.yml", CHECKS_WORKFLOW, OLD_APPS_WORKFLOW, STREAM_VERIFIER_WORKFLOW, "pr-description.yml", "watch-test.yml"];
export const WORKFLOW_FILES: readonly string[] = [...LEVEL_ONE, ...LEVEL_TWO].sort();

/** The paths a workflow of level two runs by on a pull request (`on.pull_request.paths`), by file. */
const ON_PATHS: Readonly<Record<string, readonly string[]>> = { [ANDROID_FLOW_WORKFLOW]: ANDROID_FLOW_PATHS, "checks-browser.yml": BROWSER_PATHS, "checks-circuits.yml": CIRCUITS_PATHS, "checks-ios.yml": IOS_PATHS, [OLD_APPS_WORKFLOW]: OLD_APPS_PATHS, [STREAM_VERIFIER_WORKFLOW]: STREAM_VERIFIER_PATHS };

/** The lists a workflow's changes job hands to changed-paths.sh, other than checks.yml's (CHECK_PATHS), by file. */
const CHANGES_LISTS: Readonly<Record<string, CheckLists>> = { "checks-ios.yml": { [IOS_REVERSE_TESTS]: IOS_REVERSE_TESTS_PATHS } };

/**
 * The problems in a set of workflow files, by file name. None, for files
 * that keep to everything described at the top of this file.
 */
export function workflowProblems(files: Readonly<Record<string, string>>, checkPaths: CheckLists = CHECK_PATHS): string[] {
  const problems: string[] = [];
  const names = Object.keys(files).sort();
  if (!same(names, WORKFLOW_FILES)) problems.push(`the workflows are ${names.join(", ")}, not ${WORKFLOW_FILES.join(", ")}`);

  // Where the word "secrets" is, read line by line as written, comments included.
  const secretLines = names.flatMap((f) =>
    files[f]!.split("\n")
      .filter((l) => /secrets/i.test(l))
      .map((l) => `${f}:${l}`),
  );
  if (!same(secretLines, SECRET_LINES)) problems.push(`the lines with "secrets" in them are ${JSON.stringify(secretLines)}`);

  // Every line that mentions `uses`: an action of the list, at its commit, with its version. (The word, not the
  // letters: `statuses: read` is a job's permission to read the commit statuses, #837.)
  for (const f of names) {
    for (const l of files[f]!.split("\n")) {
      if (!/\buses\b/.test(l) || /^ *#/.test(l)) continue;
      if (f === VERIFIED_MAIN && verifiedChecks.some(id => l === `    uses: ./.github/workflows/${id}.yml`)) continue;
      if (f === pairedWorkflow && (l === "    uses: ./.github/workflows/deploy-test.yml" || l === "    uses: ./.github/workflows/deploy-studio-test.yml")) continue;
      const m = /^ {6}- uses: ([\w.-]+\/[\w.-]+(?:\/[\w.-]+)?)@([0-9a-f]{40}) # (v\d+\.\d+\.\d+)$/.exec(l);
      const known = m && ACTIONS[m[1]!];
      if (!m || !known || known.sha !== m[2] || known.version !== m[3]) problems.push(`${f}: not an action of the list at its commit: ${l.replace(/^ +| +$/g, "")}`);
    }
  }

  for (const f of names) problems.push(...cacheProblems(f, files[f]!));

  for (const f of names) {
    let doc: Yaml;
    try {
      doc = readYaml(files[f]!, !LEVEL_TWO.includes(f));
    } catch (e) {
      problems.push(`${f}: ${(e as Error).message}`);
      continue;
    }
    const p = (s: string): number => problems.push(`${f}: ${s}`);
    if (!isMap(doc)) {
      p("not a map");
      continue;
    }
    if (isMap(doc.jobs) && (f === VERIFIED_MAIN || Object.values(doc.jobs).some(job => isMap(job) && job.uses !== undefined))) {
      for (const problem of candidateCallProblems(f, doc.jobs)) p(problem);
    }
    const titled = f === VERIFIED_MAIN || f === UPLOAD_ANDROID_WORKFLOW || f === IOS_UPLOAD_WORKFLOW;
    const wrong = extra(doc, ["name", ...(titled ? ["run-name"] : []), "on", "permissions", "cache-mode", "concurrency", "env", "jobs"]);
    if ((f === UPLOAD_ANDROID_WORKFLOW || f === IOS_UPLOAD_WORKFLOW) && doc["run-name"] !== productionUploadTitle(f)) p(`run-name is not ${productionUploadTitle(f)}`);
    if (wrong.length) p(`keys not allowed at the top: ${wrong.join(", ")}`);
    if (!same(doc.permissions, { contents: "read" })) p("permissions is not exactly contents: read");
    // What the cache service lets the workflow's jobs do (CACHE_MODE): said in every file, never left to the trigger's default.
    if (doc["cache-mode"] !== cacheMode(f)) p(`cache-mode is not ${cacheMode(f)}`);
    const c = doc.concurrency;
    if (c !== undefined && !(isMap(c) && extra(c, ["group", "cancel-in-progress"]).length === 0 && Object.values(c).every((v) => typeof v === "string"))) p("concurrency is not group and cancel-in-progress");
    if (doc.name !== undefined && typeof doc.name !== "string") p("name is not a string");

    if (f === pairedWorkflow) {
      if (!same(doc.on, { workflow_run: { workflows: ["Verify main"], branches: ["main"], types: ["completed"] },
        workflow_dispatch: null })) p("unexpected paired deployment triggers");
      if (!same(c, { group: deployGroup, "cancel-in-progress": "false" })) p("wrong deployment lock");
      if (doc.env !== undefined || !same(doc.jobs, pairedJobs)) p("unexpected paired deployment jobs or environment");
      continue;
    }
    if (f === TEST_BUILD_WORKFLOW) {
      if (!same(doc.on, { push: { branches: ["main"] } })) p("not triggered by a push to main only");
      if (c !== undefined) p("a concurrency, which could cancel the build of the next verified commit");
      if (!same(doc.env, { DEPLOY_SHA: "${{ github.sha }}" })) p("unexpected build commit source");
      if (!same(doc.jobs, TEST_BUILD_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === "deploy-test.yml") {
      if (!same(doc.on, deployOn("web")) || !same(c, { group: "deploy-test", "cancel-in-progress": "false" })) p("unexpected deployment interface");
      if (!same(doc.env, deployEnv)) p("unexpected deployment commit source");
      if (!same(doc.jobs, DEPLOY_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === PRODUCTION_DEPLOY_WORKFLOW) {
      if (!same(doc.on, { push: { tags: ["v*"] } })) p("not triggered by a push of a version tag only");
      if (!same(c, { group: "deploy-production", "cancel-in-progress": "false" })) p("concurrency is not group deploy-production, one run at a time and none cancelled");
      if (!same(doc.env, { DEPLOY_SHA: "${{ github.sha }}" })) p("unexpected deployment commit source");
      if (!same(doc.jobs, PRODUCTION_DEPLOY_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === STUDIO_DEPLOY_WORKFLOW) {
      if (!same(doc.on, deployOn("studio"))) p("unexpected studio deployment interface");
      if (!same(doc.concurrency, { group: STUDIO_DEPLOY_GROUP, "cancel-in-progress": "false" })) p(`concurrency is not group ${STUDIO_DEPLOY_GROUP}, one run at a time and none cancelled`);
      if (!same(doc.env, deployEnv)) p("unexpected deployment commit source");
      if (!same(doc.jobs, STUDIO_DEPLOY_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === REVERIFY_WORKFLOW) {
      // The schedule and by hand only: no push, pull request or other workflow starts it.
      if (!same(doc.on, REVERIFY_ON)) p(`not triggered by its schedule and by hand only: ${JSON.stringify(doc.on)}`);
      if (!same(doc.concurrency, { group: REVERIFY_GROUP, "cancel-in-progress": "false" })) p(`concurrency is not group ${REVERIFY_GROUP}, one run at a time and none cancelled`);
      if (doc.env !== undefined) p("an env at the top");
      if (!same(doc.jobs, REVERIFY_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === UPLOAD_ANDROID_WORKFLOW || f === UPLOAD_ANDROID_TEST_WORKFLOW) {
      const [group, jobs] = f === UPLOAD_ANDROID_WORKFLOW ? [UPLOAD_ANDROID_GROUP, UPLOAD_ANDROID_JOBS] : [UPLOAD_ANDROID_TEST_GROUP, UPLOAD_ANDROID_TEST_JOBS];
      // By hand only: no push, pull request or other workflow starts an upload.
      if (!same(doc.on, f === UPLOAD_ANDROID_WORKFLOW ? UPLOAD_ANDROID_ON : UPLOAD_ANDROID_TEST_ON)) p(`not triggered by hand (workflow_dispatch) only, with the inputs written in test/workflows.ts: ${JSON.stringify(doc.on)}`);
      if (!same(doc.concurrency, { group, "cancel-in-progress": "false" })) p(`concurrency is not group ${group}, one run at a time and none cancelled`);
      if (doc.env !== undefined) p("an env at the top");
      if (!same(doc.jobs, jobs)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === IOS_UPLOAD_WORKFLOW || f === IOS_TEST_UPLOAD_WORKFLOW) {
      const [group, jobs] = f === IOS_UPLOAD_WORKFLOW ? [IOS_UPLOAD_GROUP, IOS_UPLOAD_JOBS] : [IOS_TEST_UPLOAD_GROUP, IOS_TEST_UPLOAD_JOBS];
      // Started by hand only: not on a push, a pull request or any event a change can bring about.
      if (!same(doc.on, f === IOS_UPLOAD_WORKFLOW ? IOS_UPLOAD_ON : IOS_TEST_UPLOAD_ON)) p(`not triggered by hand only, with the inputs written in test/workflows.ts: ${JSON.stringify(doc.on)}`);
      if (!same(doc.env, { DEVELOPER_DIR: IOS_DEVELOPER_DIR })) p("the env at the top is not the one in test/workflows.ts");
      if (!same(doc.concurrency, { group, "cancel-in-progress": "false" })) p(`concurrency is not group ${group}, one run at a time and none cancelled`);
      if (!same(doc.jobs, jobs)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === RERUN_IOS_WORKFLOW) {
      // When a run of checks-ios.yml ends, nothing else.
      if (!same(doc.on, RERUN_IOS_ON)) p(`not triggered by the end of a run of checks-ios only: ${JSON.stringify(doc.on)}`);
      if (doc.concurrency !== undefined) p("a concurrency");
      if (doc.env !== undefined) p("an env at the top");
      if (!same(doc.jobs, RERUN_IOS_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === OFFSITE_COPY_WORKFLOW) {
      if (!same(doc.on, OFFSITE_COPY_ON)) p(`not triggered by its schedule and by hand only: ${JSON.stringify(doc.on)}`);
      if (!same(doc.concurrency, { group: "offsite-copy", "cancel-in-progress": "false" })) p("off-site copies can overlap or cancel a running copy");
      if (!same(doc.env, { TEST_FINGERPRINT_BRANCH: "ots-trial-redactions", PRODUCTION_FINGERPRINT_BRANCH: "main" })) p("unexpected independent fingerprint branch settings");
      if (!same(doc.jobs, OFFSITE_COPY_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === IOS_NIGHTLY_WORKFLOW) {
      if (!same(doc.on, IOS_NIGHTLY_ON)) p(`not triggered by its daily schedule and by hand only: ${JSON.stringify(doc.on)}`);
      if (!same(doc.concurrency, { group: "ios-card-proof-nightly-${{ github.ref }}", "cancel-in-progress": "false" })) p("nightly runs can overlap or cancel a running flow on the same ref");
      if (!same(doc.env, { DEVELOPER_DIR: IOS_DEVELOPER_DIR })) p("the env at the top is not the one in test/workflows.ts");
      if (!isMap(doc.jobs) || !same(Object.keys(doc.jobs), ["ios-card-proof-build", "ios-card-proof", "ios-card-proof-verify"])) p("the nightly workflow must run exactly the three iOS proof jobs");
      for (const x of levelTwoProblems(f, doc, checkPaths)) p(x);
      continue;
    }
    if (LEVEL_ONE.includes(f)) {
      p("a workflow of level one whose jobs are not written in test/workflows.ts");
      continue;
    }
    if (!LEVEL_TWO.includes(f)) continue;
    // No line with the word "secrets", comments included, whatever SECRET_LINES holds.
    for (const [i, l] of files[f]!.split("\n").entries()) if (/secrets/i.test(l)) p(`line ${i + 1}: the word "secrets" in a workflow of level two`);
    for (const x of levelTwoProblems(f, doc, checkPaths)) p(x);
  }
  return problems;
}

/** The jobs of a workflow of level two, from its text: for the tests that run what a workflow runs, as the file has it. */
export const jobsIn = (text: string): Record<string, Record<string, Yaml>> => (readYaml(text, false) as Record<string, Record<string, Record<string, Yaml>>>).jobs!;

/** The events that start a workflow, as `on` names them: one name, a list of names, or the keys of a map. */
const events = (on: Yaml | undefined): string[] => (typeof on === "string" ? [on] : Array.isArray(on) ? on.map((e) => (typeof e === "string" ? e : "")) : isMap(on) ? Object.keys(on) : []);

/** The files `hashFiles(...)` names anywhere in `value`: what the keys of the caches a job uses are made from. */
const hashedIn = (value: Yaml | undefined): string[] => [...JSON.stringify(value ?? null).matchAll(/hashFiles\(([^)]*)\)/g)].flatMap((m) => [...m[1]!.matchAll(/'([^']*)'/g)].map((q) => q[1]!));

const DRAFT_AWARE_PR_TYPES = ["opened", "synchronize", "reopened", "ready_for_review", "converted_to_draft"];

/** The jobs that must all succeed for a candidate. PR comments are never evidence. */
const candidateJobs: Record<string, string[]> = {
  "checks.yml": ["changes", ...Object.keys(GATED_JOBS)],
  "checks-browser.yml": ["changes", "browser-tests", "browser"],
  "checks-ios.yml": ["changes", "ios-circuits", "ios-tests", "ios-builds", "ios-card-proof-build", "ios-card-proof", "ios-card-proof-verify", "ios"],
  "checks-circuits.yml": ["circuits"],
};

/** Check the call sites independently of admitting the parent workflow (#1602). */
export function candidateCallProblems(file: string, jobs: YamlMap): string[] {
  if (file === pairedWorkflow) return same(jobs, pairedJobs) ? [] : ["unexpected deployment call"];
  if (file !== VERIFIED_MAIN) return ["unexpected caller"];
  const calls = Object.entries(jobs).filter(([, job]) => isMap(job) && job.uses !== undefined);
  if (calls.length !== verifiedChecks.length) return ["unexpected number of candidate calls"];
  return verifiedChecks.filter(id => !same(jobs[id], verifiedCalls[id])).map(id => "unexpected call to " + id);
}

function candidateProblems(file: string, doc: YamlMap, jobs: YamlMap): string[] {
  if (file === ANDROID_FLOW_WORKFLOW) {
    const call = {
      inputs: { candidate: { required: "true", type: "string" } },
      outputs: { passed: { description: "All required jobs completed successfully",
        value: "${{ jobs.build-app.result == 'success' && jobs.build-tools.result == 'success' && jobs.part.result == 'success' && jobs.android-flow.result == 'success' }}" } },
    };
    // levelTwoProblems checks the PR paths and event types.
    return isMap(doc.on) && same(events(doc.on).sort(), ["pull_request", "workflow_call"]) &&
      same(doc.on.workflow_call, call) ? [] : ["unexpected Android triggers or candidate interface"];
  }
  const required = candidateJobs[file];
  if (!required) return events(doc.on).includes("workflow_call") ? ["unexpected workflow_call"] : [];
  const problems: string[] = [];
  const call = {
    inputs: { candidate: { type: "string", required: "true" } },
    outputs: { passed: {
      description: "All required jobs completed successfully",
      value: `\${{ ${required.map(id => `jobs.${id}.result == 'success'`).join(" && ")} }}`,
    } },
  };
  const native = file === CHECKS_WORKFLOW
    ? { pull_request: null, merge_group: { types: ["checks_requested"] } }
    : file === "checks-circuits.yml"
      ? { pull_request: { paths: CIRCUITS_PATHS } }
      : {
        pull_request: { types: DRAFT_AWARE_PR_TYPES, paths: ON_PATHS[file] },
        workflow_dispatch: null,
      };
  if (!same(doc.on, { ...native, workflow_call: call })) problems.push("unexpected triggers or candidate interface");
  if (!same(Object.keys(jobs).sort(), required.toSorted())) problems.push("unexpected candidate job set");
  if (!isMap(doc.env) || doc.env.CANDIDATE !== "${{ inputs.candidate }}") problems.push("candidate input is not bound");
  if (file === CHECKS_WORKFLOW && (!isMap(jobs["typescript-parts"]) || !isMap(jobs["typescript-parts"].strategy))) {
    problems.push("missing TypeScript matrix");
  }
  for (const id of required) {
    const job = jobs[id];
    if (!isMap(job) || !Array.isArray(job.steps)) continue;
    for (const step of job.steps) {
      if (!isMap(step) || step.uses !== uses("actions/checkout")) continue;
      if (!isMap(step.with) || step.with.ref !== "${{ inputs.candidate }}" || step.with["persist-credentials"] !== "false") {
        problems.push(`job ${id}: checkout is not pinned to the candidate`);
      }
    }
  }
  return problems;
}

/**
 * The problems of a workflow of level two, beyond those every file is read
 * for (no line with "secrets", the actions, the caches, `permissions` and
 * `cache-mode` at the top): what its jobs run is not written here.
 */
function levelTwoProblems(f: string, doc: YamlMap, checkPaths: CheckLists): string[] {
  const problems: string[] = [];
  const p = (s: string): number => problems.push(s);
  // Not pull_request_target: it runs with the base repository's token and caches for a pull request from a fork
  // (https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request_target).
  const on = events(doc.on);
  if (on.length === 0 || on.includes("")) p("on is not an event, a list of events or a map of them");
  if (on.includes("pull_request_target")) p("triggered by pull_request_target");
  if (f === VERIFIED_MAIN) {
    if (!same(doc.on, verifiedTriggers) || doc.env !== undefined || doc.name !== "Verify main" || doc["run-name"] !== verifiedTitle) p("unexpected verification trigger or title");
    if (!same(doc.concurrency, { group: "verified-main", "cancel-in-progress": "false" })) p("wrong verification group");
    if (!same(doc.jobs, verifiedJobs)) p("unexpected verification plan, child calls or aggregate");
  }
  // Limit cache writers to pushes to main.
  if (cacheMode(f) === "write" && !same(doc.on, CACHE_ON)) p(`saves a cache outside the allowed push triggers: ${JSON.stringify(doc.on)}`);
  if (!isMap(doc.jobs) || Object.keys(doc.jobs).length === 0) return [...problems, "no jobs"];
  const jobs = doc.jobs;
  problems.push(...candidateProblems(f, doc, jobs));

  for (const [name, job] of Object.entries(jobs)) {
    if (!isMap(job)) {
      p(`job ${name}: not a map`);
      continue;
    }
    const permissions = job.permissions;
    if (permissions !== undefined && !(isMap(permissions) && Object.values(permissions).every((v) => v === "read" || v === "none"))) p(`job ${name}: permissions other than read: ${JSON.stringify(permissions)}`);
  }

  // The checks main requires, each by the id of its job (REQUIRED_CHECKS).
  if (f === CHECKS_WORKFLOW) {
    for (const check of REQUIRED_CHECKS) {
      const job = jobs[check];
      if (!isMap(job)) p(`no job ${check}, a check main requires`);
      else if (job.name !== undefined) p(`job ${check}: a name, so the check reports under it and not as ${check}`);
    }
    for (const [check, { parts, label, aggregate }] of Object.entries(SPLIT_CHECKS)) {
      const job = jobs[check];
      if (isMap(job)) {
        if (!same(job.needs, [CHANGES_JOB, ...parts])) p(`job ${check}: does not wait for both ${label} parts and changes`);
        if (!same(job.steps, [aggregate]) || job["continue-on-error"] !== undefined) {
          p(`job ${check}: does not require both ${label} parts to succeed`);
        }
      }
      for (const part of parts) {
        const job = jobs[part];
        if (!isMap(job)) p(`no job ${part}, a part of the ${label} check`);
        else if (job.needs !== CHANGES_JOB || job["continue-on-error"] !== undefined) {
          p(`job ${part}: must run independently after changes and report its own result`);
        }
      }
    }
    // A job GitHub skips counts as a check that passed. Require the tests to
    // run when changes failed or was skipped, regardless of any path outputs.
    for (const [name, output] of Object.entries(GATED_JOBS)) {
      const job = jobs[name];
      if (!isMap(job)) continue;
      const needs = typeof job.needs === "string" ? [job.needs] : Array.isArray(job.needs) ? job.needs : [];
      if (!needs.includes(CHANGES_JOB)) p(`job ${name}: does not need ${CHANGES_JOB}`);
      if (job.if !== gatedIf(name, output)) p(`job ${name}: its if is not ${gatedIf(name, output)}`);
    }
  }

  // The paths: the lists written above are the ones the workflow runs by.
  const paths = ON_PATHS[f];
  if (paths !== undefined) {
    const pr = isMap(doc.on) ? doc.on.pull_request : undefined;
    if (!isMap(pr) || !same(pr.paths, paths)) p("the paths of pull_request are not the list in test/workflows.ts");
    if (f !== "checks-circuits.yml" && (!isMap(pr) || !same(pr.types, DRAFT_AWARE_PR_TYPES))) {
      p("pull_request must include the draft transitions and the ordinary events");
    }
  }
  const lists = f === CHECKS_WORKFLOW ? checkPaths : CHANGES_LISTS[f];
  if (lists !== undefined) {
    const changes = jobs[CHANGES_JOB];
    const env = isMap(changes) && isMap(changes.env) ? changes.env : {};
    if (env.CHECKS !== Object.keys(lists).join(" ")) p(`job ${CHANGES_JOB}: CHECKS is not ${Object.keys(lists).join(" ")}`);
    for (const [check, list] of Object.entries(lists)) if (env[pathsEnvName(check)] !== list.join(" ")) p(`job ${CHANGES_JOB}: ${pathsEnvName(check)} is not the list in test/workflows.ts`);
    if (f === CHECKS_WORKFLOW) {
      for (const [name, files] of Object.entries({ STUDIO_FILES, ADMIN_FILES })) {
        if (env[name] !== files.join(" ")) p(`job ${CHANGES_JOB}: ${name} is not the list in test/workflows.ts`);
      }
    }
  }
  if (f === CHECKS_WORKFLOW) {
    for (const x of pathsProblems(checkPaths)) p(x);
    // A file hashed into the key of a cache a job restores: a change to it changes what the job restores, so the job runs.
    for (const [check, list] of Object.entries(checkPaths)) {
      const split = Object.entries(SPLIT_CHECKS).find(([name]) => name === check)?.[1];
      const checkJobs = [check, ...(split?.parts ?? [])];
      for (const file of new Set(checkJobs.flatMap((name) => hashedIn(jobs[name])))) {
        if (!matchesPaths(list, file)) p(`${check}: ${file} is in the key of a cache the job restores, and not in the list`);
      }
    }
  } else if (paths !== undefined) {
    for (const file of new Set(hashedIn(jobs))) if (!matchesPaths(paths, file)) p(`${file} is in the key of a cache a job restores, and not in the paths`);
  }
  return problems;
}
