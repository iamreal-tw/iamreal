// The checks of the GitHub Actions workflows (.github/workflows/), as a
// function from the files' text to the problems found, so that
// test/workflows.test.ts can run it on the real files and on altered copies.
//
// What it is: a guard against slips and against plain changes to what
// ADR-0029, ADR-0036, ADR-0025 (the daily re-verification holds no key of
// the back end) and CONTRIBUTING.md ("部署會執行到的東西") require: only the deploy
// job's upload step has the token, nothing before it in that job runs code
// of the repository or of a package's install scripts; the keys of the
// apps' uploads are only in the upload jobs, which build nothing
// (upload-android.yml, upload-android-test.yml: in the env of the two steps
// that use them; upload-ios.yml, upload-ios-test.yml: the distribution
// certificate and the profile in the env of the two steps that use them, the
// App Store Connect key in the last step);
// every action is one of a short list at a fixed commit, and what runs a
// pull request's code can only read (the jobs that comment on it with the
// link to its screens can write to pull requests, and run none of its code:
// `screensComment`). It is a whitelist: the files are read by
// a reader of a small part of YAML (below) and anything outside that part
// is a problem, and the deploy workflow's two jobs, the device-core and
// android jobs of checks.yml and the two of its typescript check, the jobs of cache.yml, the jobs of
// upload-android.yml and of upload-android-test.yml, the jobs of
// upload-ios.yml and of upload-ios-test.yml (the production app's with a
// first job that lets only a tested commit be built; only the upload job in the
// environment with the App Store Connect key, the distribution certificate
// and the profile, and the key in its last step only), the two jobs of reverify.yml, the one job of
// checks-circuits.yml, the one of android-flow.yml, the five of checks-ios.yml, the three of
// checks-browser.yml, and the one job of rerun-ios.yml (the
// only one whose GITHUB_TOKEN can write to Actions), must be exactly the
// ones written here.
//
// What it is not: a replacement for reading every line of a change to
// these files, which CONTRIBUTING.md requires. It does not see:
// - what the commands of checks.yml run: they run the repository's code,
//   by design, with no secret and a token that can only read;
// - what the commands of cache.yml leave in the caches it saves: they run
//   the code of main (the builds of device-core/ and android/), and every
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
// - what android-flow.yml runs: the repository's code, with no secret, a
//   token that can only read and caches it cannot save;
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
//   escapes in double quotes, tabs or any byte outside printable ASCII,
//   comments included) to make such a difference unlikely; it is not proven
//   absent. One was found and closed: this reader once took spaces outside
//   ASCII (U+00A0, U+3000, U+2003, ...) for spaces, so a line of them
//   followed by `#` read here as a comment, while libyaml, which takes only
//   ASCII space for a space, read it as the next line of the value above
//   and folded the command after the `#` into a `run`. Every byte outside
//   printable ASCII is now a problem, and only the ASCII space (0x20) counts
//   as a space here.
import { hidingRemoteValues, uploadArgs, WRANGLER_QUIET } from "../scripts/deploy.ts";
import { uploadArgs as studioUploadArgs } from "../../studio/scripts/deploy.ts";
import { PARTS } from "../../android/test/parts.ts";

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
export function readYaml(text: string): Yaml {
  // Printable ASCII and newlines only, comments included: no tab, carriage return, byte-order
  // mark, character some parsers take for a line break, or space other than 0x20.
  const bad = /[^\x20-\x7e\n]/.exec(text);
  if (bad) throw new Error(`line ${text.slice(0, bad.index).split("\n").length}: a character outside printable ASCII (U+${bad[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")})`);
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
  // `actions/cache/restore` only restores. Which workflow may use which: CACHE_MODE, below.
  "actions/cache": { sha: "55cc8345863c7cc4c66a329aec7e433d2d1c52a9", version: "v6.1.0" },
  "actions/cache/restore": { sha: "55cc8345863c7cc4c66a329aec7e433d2d1c52a9", version: "v6.1.0" },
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
export const ROOT_FILES_PATHS: readonly string[] = [".npmrc", ".pnpmfile.cjs", "package.json", "go.work", "go.work.sum", ".cargo/config.toml", ".gitattributes"];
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
  "studio/**",
  "verifier/**",
  "prooflog/**",
  "crl/**",
  "cmd/**",
  "go.mod",
  "go.sum",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "circuits/package.json",
  ...ROOT_FILES_PATHS,
  ".github/workflows/checks-browser.yml",
];

/**
 * The paths whose change runs the iOS check (checks-ios.yml), exactly: the
 * app, the core it links, what the app carries (the circuits, the
 * verification keys) and what its tests read (the vectors, the copy, the
 * hashes of the page's CRS), cache.yml, which is hashed into the keys of
 * the caches the job restores, and the workflow itself. Issue #155: macOS
 * minutes count for more, so the check runs only for these.
 * test/workflows.test.ts checks that every path the tests of ios/Tests/ and
 * ios/check-app.sh name is under one of them.
 */
export const IOS_PATHS: readonly string[] = ["ios/**", "device-core/**", "spec/vectors/**", "design/copy/**", "design/fonts/**", "design/motion/**", "design/tokens.json", "design/screens/proof-og-image.png", "docs/api/card-proof.md", "docs/api/card-proof/**", "web/circuits/**", "verifier/vk/**", "web/scripts/fetch-crs.mjs", ".github/workflows/cache.yml", ".github/workflows/checks-ios.yml"];
/**
 * The paths whose change runs the circuits' check (checks-circuits.yml),
 * exactly (#247): the circuits' source, scripts and tests (circuits/, its
 * package.json among them), the files the rebuild compares with
 * (web/circuits/, verifier/vk/) and strips with
 * (web/scripts/strip-circuit.mjs), the vectors the tests read
 * (spec/vectors/poseidon2.json, spec/vectors/declaration-code.json), what is installed (the lockfile, the
 * workspace, and the package.json of the workspace's other packages, which
 * `pnpm install --frozen-lockfile` compares the lockfile with too), the
 * files at the root that change every check once added (ROOT_FILES_PATHS:
 * a .pnpmfile.cjs can change what bb.js, and with it bb, resolves to; a
 * .gitattributes the bytes of the files rebuild.sh compares) and the
 * workflow itself. test/workflows.test.ts checks that every file outside
 * circuits/ that the sources of circuits/ name is here.
 */
export const CIRCUITS_PATHS: readonly string[] = [
  "circuits/**",
  "web/circuits/**",
  "verifier/vk/**",
  "spec/vectors/poseidon2.json",
  "spec/vectors/declaration-code.json",
  "web/scripts/strip-circuit.mjs",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "protocol/package.json",
  "studio/package.json",
  "web/package.json",
  "worker/package.json",
  ...ROOT_FILES_PATHS,
  ".github/workflows/checks-circuits.yml",
];
/** The one job of checks-circuits.yml. */
export const CIRCUITS_JOB = "circuits";

/**
 * The runner of the iOS check, and the one Xcode it builds with, by its path
 * on that runner's image (.github/README.md gives the sources).
 */
export const IOS_RUNNER = "xcode-27";
export const IOS_DEVELOPER_DIR = "/Applications/Xcode_27.2.app/Contents/Developer";
/**
 * The job that decides what a pull request's changed files call for, by that
 * name in two workflows: in checks.yml, which required checks run (#206); in
 * checks-ios.yml, whether ios-builds runs the tests of its checks (#1084).
 */
export const CHANGES_JOB = "changes";
/** The jobs of checks-ios.yml on that runner, at the same time (#1034). Like the device-core job, they run no bb. */
export const IOS_TESTS_JOB = "ios-tests";
export const IOS_BUILDS_JOB = "ios-builds";
/** The job that is the check of the two: it fails unless both passed. */
export const IOS_JOB = "ios";

export const NODE_VERSION = "22.23.4";
export const PNPM_VERSION = "10.16.1";
/** How every job installs pnpm: from npm's registry, named here so no `.npmrc` can point elsewhere, running no install script. */
export const INSTALL_PNPM = `npm install --global --ignore-scripts --registry=https://registry.npmjs.org/ pnpm@${PNPM_VERSION}`;

/** The SHA-256 of build/amd64-linux/bb in the package @aztec-foundation/bb.js 6.0.0: bb 6.0.0 for Linux on x86-64 (test/workflows.test.ts checks it against the installed package). */
export const BB_AMD64_LINUX_SHA256 = "5bbb64800d431c6760a70d8723be4eaf37ed10e8fbfe2842bb85b8436180c130";
export const BB_PATH = "${{ github.workspace }}/web/node_modules/@aztec-foundation/bb.js/build/amd64-linux/bb";
export const CHECK_BB = `echo "${BB_AMD64_LINUX_SHA256}  $IAMREAL_BB" | sha256sum --check --strict`;

/**
 * The one job that does not check bb's SHA-256: device-core/ runs no bb. The
 * Barretenberg it links is the static library device-core/fetch-barretenberg.sh
 * downloads, whose SHA-256 that script checks against
 * device-core/barretenberg.sha256 before unpacking it. Its tests hand their
 * proofs to bb only when IAMREAL_BB names one, so cargo test runs with it
 * empty; device-core/fetch-crs.sh downloads the common reference string and
 * checks it against device-core/crs.sha256.
 */
export const DEVICE_CORE_JOB = "device-core";
/** How a step of that job gets Barretenberg: the directory the script prints, and nothing if the script fails. */
export const FETCH_BARRETENBERG = 'BB_LIB_DIR="$(./fetch-barretenberg.sh)" && export BB_LIB_DIR && ';

/**
 * The other job that does not check bb's SHA-256: android/ runs no bb
 * either. Its Barretenberg comes from the same script, which
 * android/build-native.sh calls.
 */
export const ANDROID_JOB = "android";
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
/** The one line of that job that runs Gradle. */
export const GRADLE_BUILD = gradlewThroughRetry("build");
/**
 * The id of the step that restores ~/.gradle/caches, in the android job of
 * checks.yml, in cache.yml's and in android-flow.yml's, and what the step that runs Gradle is told
 * in its env: whether that cache was restored. "cache-hit - A string value
 * to indicate an exact match was found for the key"
 * (https://github.com/actions/cache/blob/v6.1.0/restore/README.md); with no
 * restore-keys there is no other match. The uploads restore no cache and
 * tell the script nothing, so they run Gradle with the network, as before.
 */
export const GRADLE_CACHES_STEP = "gradle-caches";
export const GRADLE_STEP_ENV = { GRADLE_CACHE_RESTORED: `\${{ steps.${GRADLE_CACHES_STEP}.outputs.cache-hit }}` };
/**
 * How a job installs libc++ (#825): apt-get, run again when it fails, four
 * times at most with a wait of 30, 60 and 90 seconds between, each apt-get
 * stopped after two minutes, so that four tries end well inside the job's
 * 30 minutes (on 2026-12-01 Ubuntu's archive answered 503 after three
 * minutes, run 46674066913; an apt-get that works takes under half a minute). Written in the step itself, not in
 * a script of the repository: the production app's upload runs this step on
 * a commit that may be older than main (testedParts, below) and may not
 * have the script. test/download-retries.test.ts runs the line, with apt-get replaced.
 */
export const APT_INSTALL_LIBCXX =
  'for attempt in 1 2 3 4; do sudo timeout 120 apt-get update && sudo timeout 120 apt-get install --yes --no-install-recommends libc++-dev libc++abi-dev && exit 0; echo "::warning::apt-get failed, attempt $attempt of 4"; [ "$attempt" = 4 ] || sleep $((attempt * 30)); done; exit 1';
/**
 * The first step of the iOS check and of cache-ios (#825, #838): it waits until the runner reaches
 * github.com, 30 tries of 10 seconds at most with 10 seconds between. A
 * runner has started before its DNS answered, and actions/checkout then
 * failed its three tries within 32 seconds (run 46790218906). It runs before
 * the checkout, so it is written in the step.
 */
export const WAIT_FOR_GITHUB = "for attempt in $(seq 1 30); do curl --silent --show-error --head --output /dev/null --max-time 10 https://github.com && exit 0; sleep 10; done; exit 1";
const WAIT_FOR_GITHUB_STEP: YamlMap = { name: "Wait until the runner reaches github.com", run: WAIT_FOR_GITHUB };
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

/** What each action may be given, exactly. */
const WITH: Readonly<Record<string, YamlMap>> = {
  "actions/checkout": { "persist-credentials": "false" },
  "actions/setup-node": { "node-version": NODE_VERSION, "package-manager-cache": "false" },
  "actions/setup-go": { "go-version-file": "go.mod", cache: "false" },
  "actions/upload-artifact": { name: "worker-build", path: "${{ runner.temp }}/worker-build", "if-no-files-found": "error" },
  "actions/download-artifact": { name: "worker-build", path: "${{ runner.temp }}/worker-build" },
};

/**
 * The second artifact of a deploy: the card proof page, which the build job
 * builds and checks in worker/site/proof/ of its checkout
 * (scripts/build-deploy.ts) and the deploy job puts at the same place of
 * its own, where wrangler finds it among the files of Static Assets
 * (wrangler.jsonc, `assets.directory`).
 */
const PROOF_PAGE_ARTIFACT: YamlMap = { name: "proof-page", path: "worker/site/proof" };

/**
 * The screens (#859): the browser tests and the iOS check keep the screens
 * they take as an artifact, on a pull request and, after a merge, on main
 * (design/screens/README.md). For each: the job that takes them, what the
 * comment on the pull request calls them, and the directory kept. The iOS
 * one is the job that passes when the job that takes them and the other have.
 */
const SCREENS = {
  web: { job: "browser", what: "Screens of the website", path: "${{ runner.temp }}/screens-web" },
  ios: { job: "ios", what: "Screens of the iPhone app", path: "web/test-output/app/screens-ios" },
} as const;
type Screens = keyof typeof SCREENS;
/** What the upload of the screens is given, exactly. */
const screensArtifact = (kind: Screens): YamlMap => ({ name: `screens-${kind}`, path: SCREENS[kind].path, "if-no-files-found": "error" });
/** The step of the browser job that takes the website's screens, with the ones the tests left. */
const SCREENS_WEB_TAKE: YamlMap = {
  name: "The screens of design/screens/README.md, with the ones the tests above took",
  "working-directory": "web",
  run: 'pnpm screens web --last-run --out "$RUNNER_TEMP/screens-web"',
};
/** On a pull request that changes one of the paths, on a push to main that does, and by hand (an artifact is kept for 90 days). */
const screensOn = (paths: readonly string[]): Yaml => ({ pull_request: { paths: [...paths] }, push: { branches: ["main"], paths: [...paths] }, workflow_dispatch: null });
/**
 * The job that says on a pull request where its screens are, exactly. The
 * two of them are the only jobs of a pull request's checks with a token that
 * can write, so each has what a job with such a token must have: no checkout, no action, no code
 * of the pull request; nothing the job before it made, only that it passed;
 * and permission for pull requests alone ("If you specify the access for any
 * of these permissions, all of those that are not specified are set to
 * none", https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions).
 * The values it is given are GitHub's own (a number, a commit, a run's ID),
 * in its env, never in the command. On a pull request from a fork the token
 * could not write whatever the file says, and the job does not run.
 *
 * The mark is after the text: a line that starts with an HTML comment is
 * HTML to the end in GitHub's Markdown, and its link is not a link.
 */
export const SCREENS_COMMENT_RUN =
  'id=$(gh api --paginate "repos/$GITHUB_REPOSITORY/issues/$NUMBER/comments" --jq \'.[] | select(.user.login == "github-actions[bot]" and (.body | contains(env.MARK))) | .id\') && if [ -n "$id" ]; then gh api --silent --method PATCH "repos/$GITHUB_REPOSITORY/issues/comments/${id%%[!0-9]*}" --raw-field "body=$BODY $MARK"; else gh api --silent "repos/$GITHUB_REPOSITORY/issues/$NUMBER/comments" --raw-field "body=$BODY $MARK"; fi';
const screensComment = (kind: Screens): YamlMap => ({
  needs: SCREENS[kind].job,
  if: "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository",
  "runs-on": "ubuntu-24.04",
  "timeout-minutes": "5",
  permissions: { "pull-requests": "write" },
  steps: [
    {
      name: "Comment on the pull request",
      env: {
        GH_TOKEN: "${{ github.token }}",
        NUMBER: "${{ github.event.pull_request.number }}",
        MARK: `<!-- screens-${kind} -->`,
        BODY: `${SCREENS[kind].what} at \${{ github.event.pull_request.head.sha }}: [screens-${kind}](\${{ github.server_url }}/\${{ github.repository }}/actions/runs/\${{ github.run_id }}#artifacts), under Artifacts at the end of the page (design/screens/README.md).`,
      },
      run: SCREENS_COMMENT_RUN,
    },
  ],
});

const uses = (action: string): string => `${action}@${ACTIONS[action]!.sha}`;
const step = (action: string): YamlMap => ({ uses: uses(action), with: WITH[action]! });

/**
 * The jobs of checks-browser.yml but the one that comments, exactly (#1034).
 * browser-tests is the three tests in three parts at the same time, each on a
 * machine of its own: the two halves of web/'s test:ui, and the other two
 * tests; a part is the names of scripts of web/package.json. browser is the
 * check of the parts: it fails unless each passed, then puts their screens
 * together and takes the others.
 */
export const BROWSER_TESTS_JOB = "browser-tests";
export const BROWSER_PARTS: readonly string[] = ["test:ui:1", "test:ui:2", "test:e2e test:worker"];
const CHROME_ENV: YamlMap = { CHROME: "/usr/bin/google-chrome" };
const PNPM_STEPS: readonly YamlMap[] = [step("actions/setup-node"), { name: "Install pnpm", run: INSTALL_PNPM }, { run: "pnpm install --frozen-lockfile" }];
/** Chrome, and a typeface with Chinese, installed as APT_INSTALL_LIBCXX is. */
const CHROME_STEPS: readonly YamlMap[] = [
  { name: "Chrome", run: '"$CHROME" --version' },
  { name: "Install a typeface with Chinese, for the screens", run: APT_INSTALL_LIBCXX.replace("libc++-dev libc++abi-dev", "fonts-noto-cjk") },
];
export const BROWSER_JOBS: Readonly<Record<string, YamlMap>> = {
  [BROWSER_TESTS_JOB]: {
    strategy: { "fail-fast": "false", matrix: { tests: [...BROWSER_PARTS] } },
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "30",
    env: CHROME_ENV,
    steps: [
      step("actions/checkout"),
      step("actions/setup-go"),
      ...PNPM_STEPS,
      { name: "bb is the one of bb.js 6.0.0", run: CHECK_BB },
      ...CHROME_STEPS,
      { name: "web/ fetch-crs", "working-directory": "web", run: "pnpm fetch-crs" },
      { name: "The tests of this part, one after the other", "working-directory": "web", env: { TESTS: "${{ matrix.tests }}" }, run: 'for test in $TESTS; do pnpm run "$test" || exit 1; done' },
      {
        uses: uses("actions/upload-artifact"),
        with: { name: "screens-web-part-${{ strategy.job-index }}", path: "web/test-output/**/screens/*.png", "if-no-files-found": "error", "retention-days": "7", overwrite: "true" },
      },
    ],
  },
  [SCREENS.web.job]: {
    needs: BROWSER_TESTS_JOB,
    // Also when a part failed or was cancelled: without it this job would be skipped, which is not a failure.
    if: "always()",
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "15",
    env: CHROME_ENV,
    steps: [
      { name: "Every part passed", env: { RESULT: `\${{ needs.${BROWSER_TESTS_JOB}.result }}` }, run: 'echo "the parts together ended with $RESULT" && [ "$RESULT" = success ]' },
      step("actions/checkout"),
      ...PNPM_STEPS,
      ...CHROME_STEPS,
      { uses: uses("actions/download-artifact"), with: { pattern: "screens-web-part-*", path: "web/test-output", "merge-multiple": "true" } },
      SCREENS_WEB_TAKE,
      { uses: uses("actions/upload-artifact"), with: screensArtifact("web") },
    ],
  },
};

/**
 * The caches (#203, ADR-0029).
 *
 * Who may write one: only cache.yml, which runs on pushes to main and on
 * nothing else. What holds the others to that is `cache-mode`, at the top of
 * every workflow: `read` "allows cache restores but prevents cache saves",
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
 * `cache-mode` anywhere below the top level is a problem. A mode left out is
 * a problem too: "If you omit `cache-mode`, a `read` or `write` default is
 * used based on the trigger type" (the syntax page).
 *
 * Under that, GitHub scopes a cache to the branch of the run that made it:
 * "Workflow runs can restore caches created in either the current branch or
 * the default branch (usually `main`)", and a cache a pull request's run
 * makes "can only be restored by re-runs of the pull request"
 * (https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache).
 *
 * The actions follow the mode, so that the file says what it does:
 * android-flow.yml, checks.yml and checks-ios.yml (`read`) use only `actions/cache/restore`,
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
export const CACHE_MODE: Readonly<Record<string, "read" | "write">> = { "android-flow.yml": "read", "checks.yml": "read", "checks-ios.yml": "read", [CACHE_WORKFLOW]: "write" };
const cacheMode = (file: string): "read" | "write" | "none" => CACHE_MODE[file] ?? "none";
/** The action each mode is written with. `actions/cache/save` is in no list: nothing here needs it. */
const CACHE_ACTION = { read: "actions/cache/restore", write: "actions/cache" } as const;

/**
 * The files whose hash is in the keys of device-core's caches: what decides
 * which packages cargo builds, with which features and settings, with which
 * Rust, and which Barretenberg they link; and cache.yml itself, which holds
 * the commands that fill the caches, so that a change to them (a flag, a
 * feature) is a new key. A cache is never saved twice under one key ("You
 * cannot change the contents of an existing cache",
 * https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching),
 * so whatever changes what should be in it must change the key. A key is one
 * cache, restored for exactly these files or not at all: no `restore-keys`,
 * so a run never gets a target/ built for another Cargo.lock or another Rust.
 */
const DEVICE_CORE_KEY_FILES: readonly string[] = [
  "device-core/Cargo.lock",
  "device-core/Cargo.toml",
  "device-core/checks/Cargo.toml",
  "device-core/prover/Cargo.toml",
  "device-core/rust-toolchain.toml",
  "device-core/.cargo/config.toml",
  "device-core/barretenberg.sha256",
  "device-core/fetch-barretenberg.sh",
];
/**
 * The files whose hash is in the keys of android's caches: device-core's,
 * as the android job builds device-core/ too; android/build-native.sh, which
 * holds the cargo command, its flags and the C compiler of the NDK that
 * cc-rs is given; the Gradle build files, which name the plugins, the
 * libraries, the SDK, the NDK and minSdk (the API level of that compiler);
 * gradle/verification-metadata.xml, the SHA-256 of every file Gradle
 * downloads, so that a new version of anything is a new key; and the
 * wrapper's properties, which name the Gradle. Not fetch-zig.sh and
 * zig.sha256: Zig only links the app's library, in Gradle's build directory,
 * which is not cached.
 */
const ANDROID_KEY_FILES: readonly string[] = [
  ...DEVICE_CORE_KEY_FILES,
  "android/build-native.sh",
  "android/settings.gradle.kts",
  "android/build.gradle.kts",
  "android/app/build.gradle.kts",
  "android/gradle.properties",
  "android/gradle/verification-metadata.xml",
  "android/gradle/wrapper/gradle-wrapper.properties",
];
/**
 * The files whose hash is in the keys of the iOS jobs' caches: device-core's;
 * ios/build-core.sh, which holds the cargo commands; and
 * ios/Config/Shared.xcconfig, which names the lowest iOS, read by rustc and
 * by the C compiler (IPHONEOS_DEPLOYMENT_TARGET). The Xcode is in cache.yml.
 */
const IOS_KEY_FILES: readonly string[] = [...DEVICE_CORE_KEY_FILES, "ios/build-core.sh", "ios/Config/Shared.xcconfig"];
/**
 * device-core/'s own two packages, every file of them (#838). They are in
 * the keys of the caches that hold target/, after the files above, and not
 * in those of cargo's registry and of Gradle: those hold nothing made from
 * them. With them a restored target/ was built from exactly these sources,
 * so that cargo need not build the two packages again, which with the LTO of
 * the release profile is most of the time.
 */
export const DEVICE_CORE_SOURCES: readonly string[] = ["device-core/checks", "device-core/prover"];
const SOURCE_PATTERNS: readonly string[] = DEVICE_CORE_SOURCES.map((d) => `${d}/**`);
/**
 * The step that makes cargo see that. cargo takes a package of the
 * repository as changed when a source file is newer than what was built
 * from it, and a checkout writes every file anew; so the sources are given
 * one old time. It is safe because the key hashes every file that is given
 * it, and there are no restore-keys: a target/ is restored for exactly these
 * files, or there is none and cargo builds everything. (hashFiles hashes what
 * is in the files, in the order of their paths, and not their names. A file
 * renamed and not changed is a file cargo has not seen, which it builds, or a
 * `mod` line changed with it; only test files that take over each other's
 * names, in the same order and with nothing else changed, would go unseen.)
 * A file outside the two directories keeps the time of the checkout, so
 * cargo builds again whatever it knows to read one (include_str!); a file it
 * does not know of (read by a build.rs that does not say so, or by a macro)
 * would have to be in the key, and there is none. Only checks.yml,
 * checks-ios.yml, android-flow.yml and cache.yml have this step: the uploads restore nothing
 * and build everything.
 */
export const OLD_SOURCES = `find ${DEVICE_CORE_SOURCES.join(" ")} -type f -exec touch -t 202001010000 {} +`;
const OLD_SOURCES_STEP: YamlMap = { name: "Give the sources of device-core/ an old time, so that cargo keeps what was built from exactly these files", run: OLD_SOURCES };
/** cache.yml, the first file of every key: it holds the commands that fill the caches. */
const CACHE_WORKFLOW_PATH = `.github/workflows/${CACHE_WORKFLOW}`;
const hashOf = (files: readonly string[]): string => `\${{ hashFiles(${[CACHE_WORKFLOW_PATH, ...files].map((f) => `'${f}'`).join(", ")}) }}`;
/**
 * Every file a key hashes (android's list and the iOS jobs' hold
 * device-core's), and the directories, written `<directory>/**`.
 * test/workflows.test.ts checks that each one is there: hashFiles skips a
 * path that matches nothing, so a misspelt one would quietly leave its file
 * out of the key.
 */
export const CACHE_KEY_FILES: readonly string[] = [...new Set([CACHE_WORKFLOW_PATH, ...ANDROID_KEY_FILES, ...IOS_KEY_FILES, ...SOURCE_PATTERNS])];
const DEVICE_CORE_HASH = hashOf(DEVICE_CORE_KEY_FILES);
const DEVICE_CORE_TARGET_HASH = hashOf([...DEVICE_CORE_KEY_FILES, ...SOURCE_PATTERNS]);
const ANDROID_HASH = hashOf(ANDROID_KEY_FILES);
const ANDROID_TARGET_HASH = hashOf([...ANDROID_KEY_FILES, ...SOURCE_PATTERNS]);
const IOS_HASH = hashOf(IOS_KEY_FILES);
const IOS_TARGET_HASH = hashOf([...IOS_KEY_FILES, ...SOURCE_PATTERNS]);
const cacheKey = (name: string, hash: string): string => `${name}-\${{ runner.os }}-\${{ runner.arch }}-${hash}`;
/**
 * The caches, exactly: what a step that restores or saves one is given. One
 * path each, because the reader of YAML here reads no value of several lines.
 * cargo's registry holds the packages of Cargo.lock, as downloaded and
 * unpacked; device-core/target holds what was compiled. Neither is checked
 * again after it is restored: cargo checks a package against the checksum
 * in Cargo.lock when it downloads it, not one already in the registry. What
 * a restored cache holds is what the run of cache.yml on main left there.
 */
type Cache = { readonly path: string; readonly key: string };
export const DEVICE_CORE_CACHES = {
  registry: { path: "~/.cargo/registry", key: cacheKey("device-core-cargo-registry", DEVICE_CORE_HASH) },
  target: { path: "device-core/target", key: cacheKey("device-core-target", DEVICE_CORE_TARGET_HASH) },
} as const satisfies Record<string, Cache>;
/**
 * android's caches: cargo's registry; the three directories of target/ the
 * android job's cargo builds into (android/build-native.sh): `release`, the
 * library the unit tests load on the JVM, which also holds the build scripts
 * and procedural macros of the two Android builds, and one directory per
 * Android target; and Gradle's caches and wrapper. One cache per directory,
 * so that `gh cache list` shows each one's size. Only `caches` and `wrapper`
 * of ~/.gradle: not its init scripts, its properties or the daemon's
 * directories. Gradle hashes again each library it takes from the restored
 * cache and checks it against verification-metadata.xml (the hashes it has
 * computed are kept in android/.gradle/, which is not cached); the wrapper
 * checks the distribution only when it downloads it; what Gradle made from
 * the libraries (transforms, compiled build scripts) and cargo's target/ are
 * not checked again (.github/README.md, "快取"). Lock files and gc.properties
 * are taken out before the save (GRADLE_CACHE_CLEANUP).
 */
export const ANDROID_CACHES = {
  registry: { path: "~/.cargo/registry", key: cacheKey("android-cargo-registry", ANDROID_HASH) },
  host: { path: "device-core/target/release", key: cacheKey("android-target-host", ANDROID_TARGET_HASH) },
  aarch64: { path: "device-core/target/aarch64-linux-android", key: cacheKey("android-target-aarch64-linux-android", ANDROID_TARGET_HASH) },
  x86_64: { path: "device-core/target/x86_64-linux-android", key: cacheKey("android-target-x86_64-linux-android", ANDROID_TARGET_HASH) },
  gradleCaches: { path: "~/.gradle/caches", key: cacheKey("android-gradle-caches", ANDROID_HASH) },
  gradleWrapper: { path: "~/.gradle/wrapper", key: cacheKey("android-gradle-wrapper", ANDROID_HASH) },
} as const satisfies Record<string, Cache>;
/**
 * The iOS jobs' caches (#838): cargo's registry, and all of target/, which
 * ios/build-core.sh alone fills: the simulator's library, the library of the
 * tests (target/test-issuers/), the iPhone's, and the build scripts and
 * procedural macros of the Mac.
 */
export const IOS_CACHES = {
  registry: { path: "~/.cargo/registry", key: cacheKey("ios-cargo-registry", IOS_HASH) },
  target: { path: "device-core/target", key: cacheKey("ios-target", IOS_TARGET_HASH) },
} as const satisfies Record<string, Cache>;
const cacheSteps = (use: "read" | "write", caches: Readonly<Record<string, Cache>>): YamlMap[] =>
  Object.values(caches).map((c) => ({ uses: uses(CACHE_ACTION[use]), ...(c === ANDROID_CACHES.gradleCaches ? { id: GRADLE_CACHES_STEP } : {}), with: { ...c } }));
/** The caches each job of checks.yml and checks-ios.yml may restore: its own. */
const CACHES_OF_JOB: Readonly<Record<string, Readonly<Record<string, Cache>>>> = { [DEVICE_CORE_JOB]: DEVICE_CORE_CACHES, [ANDROID_JOB]: ANDROID_CACHES, [IOS_TESTS_JOB]: IOS_CACHES, [IOS_BUILDS_JOB]: IOS_CACHES };

/**
 * The steps the device-core job of checks.yml and the job of cache.yml that
 * fills its caches share, written once: cargo reuses what is in target/ only
 * for the same commands with the same flags, so a change to one job that
 * leaves the other alone would leave a cache nobody uses.
 */
const DEVICE_CORE_SETUP: readonly YamlMap[] = [
  { name: "Install libc++ (Barretenberg's static library is built with it)", run: APT_INSTALL_LIBCXX },
  { name: "Install the Rust of rust-toolchain.toml", "working-directory": "device-core", run: "rustup toolchain install" },
];
const DEVICE_CORE_CLIPPY: YamlMap = { name: "cargo clippy", "working-directory": "device-core", run: `${FETCH_BARRETENBERG}cargo clippy --locked --release --all-targets -- -D warnings` };
const DEVICE_CORE_TEST = `${FETCH_BARRETENBERG}IAMREAL_BB= cargo test --locked --release`;

/**
 * The device-core job, exactly. cargo reads device-core/.cargo/config.toml only when it runs in
 * that directory, and that file is what stops barretenberg-rs from downloading a library nobody
 * checked; so the job is written out here instead of being described by rules.
 */
export const DEVICE_CORE_JOB_STEPS: YamlMap = {
  "runs-on": "ubuntu-24.04",
  "timeout-minutes": "30",
  steps: [
    step("actions/checkout"),
    ...cacheSteps("read", DEVICE_CORE_CACHES),
    OLD_SOURCES_STEP,
    ...DEVICE_CORE_SETUP,
    { name: "cargo fmt --check", "working-directory": "device-core", run: "cargo fmt --check" },
    DEVICE_CORE_CLIPPY,
    { name: "Fetch the common reference string", "working-directory": "device-core", run: "./fetch-crs.sh" },
    { name: "cargo test", "working-directory": "device-core", run: DEVICE_CORE_TEST },
  ],
};

/**
 * The steps the android job of checks.yml, the job of cache.yml that fills
 * its caches and the job of android-flow.yml share, written once, for the reason given at
 * DEVICE_CORE_SETUP: cargo and Gradle reuse what they find only for the same
 * commands with the same SDK and JDK. The same `gradlew build` in the first two: with
 * --no-daemon no Gradle is left running when cache.yml's caches are saved.
 */
const ANDROID_SETUP: readonly YamlMap[] = [
  { name: "Install libc++ (Barretenberg's static library is built with it)", run: APT_INSTALL_LIBCXX },
  { name: "Install the Rust of rust-toolchain.toml, with the targets of Android", "working-directory": "device-core", run: "rustup toolchain install && rustup target add aarch64-linux-android x86_64-linux-android" },
  { name: "Install the parts of the Android SDK that android/app/build.gradle.kts names", run: ANDROID_SDK_PARTS },
  { name: "Get the parameter files", "working-directory": "device-core", run: "./fetch-crs.sh" },
];
const ANDROID_BUILD: readonly YamlMap[] = [...ANDROID_SETUP, { name: "gradlew build", "working-directory": "android", env: GRADLE_STEP_ENV, run: GRADLE_BUILD }];
/**
 * The last step of cache.yml's android job, before actions/cache saves after
 * the job: Gradle's lock files and gc.properties out of ~/.gradle/caches.
 * Gradle's documentation, on copying its dependency cache: "Do not copy the
 * `*.lock` or `gc.properties` files if they exist"
 * (https://docs.gradle.org/current/userguide/dependency_caching.html).
 */
const GRADLE_CACHE_CLEANUP: YamlMap = {
  name: "Leave Gradle's lock files and gc.properties out of the cache",
  run: `find "$HOME/.gradle/caches" -type f \\( -name "*.lock" -o -name gc.properties \\) -delete`,
};

/**
 * The android job of checks.yml, exactly, written out for the same reason
 * as the device-core job: what it runs is the Gradle wrapper of android/
 * (`build`: both installers, the unit tests, lint, the checks of what was
 * built), and everything it links or bundles comes from a script that
 * checks a SHA-256 (android/build-native.sh calls fetch-barretenberg.sh
 * and fetch-zig.sh).
 */
export const ANDROID_JOB_STEPS: YamlMap = {
  "runs-on": "ubuntu-24.04",
  "timeout-minutes": "30",
  steps: [step("actions/checkout"), ...cacheSteps("read", ANDROID_CACHES), OLD_SOURCES_STEP, ...ANDROID_BUILD],
};

/**
 * The steps that build device-core/ for the simulator and for an iPhone,
 * which the iOS jobs and the job of cache.yml that fills their caches share,
 * written once, for the reason given at DEVICE_CORE_SETUP.
 */
const IOS_CORE_SIMULATOR: readonly YamlMap[] = [
  { name: "Install the Rust of rust-toolchain.toml, with the simulator's target", "working-directory": "device-core", run: "rustup toolchain install && rustup target add aarch64-apple-ios-sim" },
  { name: "Build device-core/ for the simulator", "working-directory": "ios", run: "./build-core.sh simulator" },
];
const IOS_CORE_DEVICE: readonly YamlMap[] = [
  { name: "Add the iPhone's target to the Rust of rust-toolchain.toml", "working-directory": "device-core", run: "rustup target add aarch64-apple-ios" },
  { name: "Build device-core/ for the iPhone", "working-directory": "ios", run: "./build-core.sh device" },
];

/**
 * The jobs of the iOS check, exactly (#1034): ios-tests and ios-builds at the
 * same time, each on a machine of its own, and ios, the check of the two.
 * ios/build-core.sh is the one step that gets
 * Barretenberg and the CRS: it calls device-core/fetch-barretenberg.sh and
 * device-core/fetch-crs.sh, which check each SHA-256 before use, then runs
 * cargo in device-core/. Xcode links what that step left. The destination is
 * a simulator the runner's image has (.github/README.md gives the source).
 * ios-tests does not start it before the build: tried once, the machine was
 * so busy with it that the job took longer (#1034).
 * The last steps of ios-builds archive the production app and the test app for an iPhone
 * with the script upload-ios.yml and upload-ios-test.yml run (#176, #484),
 * so that a pull request that breaks an archive or its check is seen before
 * an upload is started by hand; the version and builds are fixed ones, each
 * in its app's range, and the check's test is given the same.
 *
 * Three steps of ios-builds test the checks themselves, the "reverse tests"
 * of #1084 (each breaks what was built in one way and sees the check turn it
 * away): ios/check-app-test.sh, and ios/check-archive-test.sh on each archive. They
 * take about half the job's time and say whether a check still turns away
 * what it should, which most pull requests do not change. So on a pull
 * request they run only when it changes a file of IOS_REVERSE_TESTS_PATHS:
 * ios-builds waits for the changes job of checks-ios.yml (IOS_CHANGES_JOB,
 * below changesJob), and each of the three has IOS_REVERSE_TESTS_IF. They are
 * skipped only when that job wrote `false`; it writes `true` on every other
 * event, so on main they always run. What is skipped is those steps, not the
 * job: the builds, the archives, and check-app.sh and check-archive.sh on
 * what was built run every time. When the changes job does not succeed
 * ios-builds is skipped, and the check ios, which passes only when it
 * succeeded, fails.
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
 * (.github/README.md).
 */
export const IOS_REVERSE_TESTS = "reverse-tests";
export const IOS_REVERSE_TESTS_PATHS: readonly string[] = [
  "ios/check-app.sh",
  "ios/check-app-test.sh",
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
/** Not `== 'true'`: anything but the script's `false` runs the step. */
export const IOS_REVERSE_TESTS_IF = `needs.${CHANGES_JOB}.outputs.${IOS_REVERSE_TESTS} != 'false'`;
const XCODEBUILD = 'xcodebuild -project IamrealApp.xcodeproj -scheme IamrealApp -destination "platform=iOS Simulator,name=iPhone 17" -derivedDataPath build';
const IOS_CHECK_SETUP: readonly YamlMap[] = [step("actions/checkout"), ...cacheSteps("read", IOS_CACHES), OLD_SOURCES_STEP, ...IOS_CORE_SIMULATOR];
/** The last steps of ios-tests, when one before failed: what Xcode and macOS wrote about it, kept for a week. A test that crashed says where only there. */
const IOS_FAILURE_STEPS: readonly YamlMap[] = [
  {
    name: "What Xcode and macOS wrote about the failure",
    if: "failure()",
    run: 'mkdir -p "$RUNNER_TEMP/ios-failure" && { cp -R ios/build/Logs/Test/*.xcresult "$RUNNER_TEMP/ios-failure/" || true; cp "$HOME"/Library/Logs/DiagnosticReports/IamrealApp*.ips "$RUNNER_TEMP/ios-failure/" || true; }',
  },
  { uses: uses("actions/upload-artifact"), if: "failure()", with: { name: "ios-failure", path: "${{ runner.temp }}/ios-failure", "if-no-files-found": "ignore", "retention-days": "7", overwrite: "true" } },
];
/** The three steps of ios-builds that test its checks, in the job's order: the only steps of the job with an `if`. */
export const IOS_REVERSE_TEST_STEPS: readonly YamlMap[] = [
  { name: "check-app.sh turns away what it should", if: IOS_REVERSE_TESTS_IF, "working-directory": "ios", run: "./check-app-test.sh build/Build/Products/Debug-iphonesimulator/IamrealApp.app" },
  { name: "check-archive.sh turns away what it should, on the production app's archive", if: IOS_REVERSE_TESTS_IF, "working-directory": "ios", run: "./check-archive-test.sh build/IamrealApp.xcarchive 2026.1.1 1" },
  { name: "check-archive.sh turns away what it should, on the test app's archive", if: IOS_REVERSE_TESTS_IF, "working-directory": "ios", run: "./check-archive-test.sh --test-app build/IamrealApp-test.xcarchive 2026.1.1 1000001" },
];
export const IOS_JOBS: Readonly<Record<string, YamlMap>> = {
  [IOS_TESTS_JOB]: {
    "runs-on": IOS_RUNNER,
    "timeout-minutes": "45",
    steps: [
      WAIT_FOR_GITHUB_STEP,
      ...IOS_CHECK_SETUP,
      { name: "Build the app and run its tests in the simulator", "working-directory": "ios", run: `${XCODEBUILD} test` },
      { uses: uses("actions/upload-artifact"), with: screensArtifact("ios") },
      ...IOS_FAILURE_STEPS,
    ],
  },
  [IOS_BUILDS_JOB]: {
    needs: CHANGES_JOB,
    "runs-on": IOS_RUNNER,
    "timeout-minutes": "45",
    steps: [
      WAIT_FOR_GITHUB_STEP,
      ...IOS_CHECK_SETUP,
      { name: "Build the app for the simulator", "working-directory": "ios", run: `${XCODEBUILD} build` },
      IOS_REVERSE_TEST_STEPS[0]!,
      { name: "Build the release configuration, with its checks", "working-directory": "ios", run: `${XCODEBUILD} -configuration Release build` },
      ...IOS_CORE_DEVICE,
      { name: "Archive the production app as upload-ios.yml does", "working-directory": "ios", run: "./archive.sh build/IamrealApp.xcarchive 1 2026.1.1" },
      IOS_REVERSE_TEST_STEPS[1]!,
      { name: "Archive the test app as upload-ios-test.yml does", "working-directory": "ios", run: "./archive.sh --test-app build/IamrealApp-test.xcarchive 1000001 2026.1.1" },
      IOS_REVERSE_TEST_STEPS[2]!,
    ],
  },
  [IOS_JOB]: {
    needs: [IOS_TESTS_JOB, IOS_BUILDS_JOB],
    // Also when one of them failed or was cancelled: without it this job would be skipped, which is not a failure.
    if: "always()",
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "5",
    steps: [
      {
        name: "The tests and the builds passed",
        env: { TESTS: `\${{ needs.${IOS_TESTS_JOB}.result }}`, BUILDS: `\${{ needs.${IOS_BUILDS_JOB}.result }}` },
        run: `echo "${IOS_TESTS_JOB} ended with $TESTS, ${IOS_BUILDS_JOB} with $BUILDS" && [ "$TESTS" = success ] && [ "$BUILDS" = success ]`,
      },
    ],
  },
};

/**
 * The circuits job, exactly (#247). Every tool it runs is checked by a
 * script of circuits/ before use, and the job is written out so that no
 * step can take one from elsewhere: nargo is the one fetch-nargo.sh
 * downloads and checks against circuits/nargo.sha256 (rebuild.sh calls it
 * too); bb, which rebuild.sh runs, is the one find-bb.sh checks against
 * circuits/bb.sha256, so the job has no step with CHECK_BB; circom is the
 * one fetch-circom.sh downloads and checks against circuits/circom.sha256,
 * put first on PATH for build-circom.sh alone. The last step fails unless
 * the comparison's table is the committed one, which has a circom verdict
 * for every case: a case whose circom column is "not run" fails it
 * (test/workflows.test.ts checks the committed table).
 */
export const CIRCUITS_JOB_STEPS: YamlMap = {
  "runs-on": "ubuntu-24.04",
  "timeout-minutes": "30",
  steps: [
    step("actions/checkout"),
    step("actions/setup-node"),
    { name: "Install pnpm", run: INSTALL_PNPM },
    { name: "Install the packages (noir_js, and bb.js with its bb)", run: "pnpm install --frozen-lockfile" },
    { name: "Rebuild the two circuits and their verification keys, and compare them with the committed ones", "working-directory": "circuits", run: "./rebuild.sh" },
    { name: "Compile every circuit of the workspace", "working-directory": "circuits", run: '"$(./fetch-nargo.sh)" compile --workspace' },
    { name: "nargo test", "working-directory": "circuits", run: '"$(./fetch-nargo.sh)" test --workspace' },
    { name: "Build the circom witness generators", "working-directory": "circuits", run: 'circom="$(./fetch-circom.sh)" && PATH="${circom%/*}:$PATH" ./build-circom.sh' },
    { name: "pnpm test, with the case-by-case comparison", "working-directory": "circuits", run: "pnpm test" },
    { name: "The comparison's table is the committed one, every case run against circom", "working-directory": "circuits", run: "diff -u results/equivalence.md out/equivalence.md && cat out/equivalence.md" },
  ],
};

/**
 * The line of the upload step: the arguments of `uploadArgs` (scripts/deploy.ts), with wrangler kept quiet, and
 * what it prints of the Worker's settings at Cloudflare without their values (`hidingRemoteValues`).
 */
export const UPLOAD = hidingRemoteValues(
  `${Object.entries(WRANGLER_QUIET)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ")} node_modules/.bin/wrangler ${uploadArgs('"$RUNNER_TEMP/worker-build/index.js"').join(" ")}`,
);

/** The deploy workflow's jobs, exactly. */
export const DEPLOY_JOBS: YamlMap = {
  build: {
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "15",
    steps: [
      step("actions/checkout"),
      step("actions/setup-node"),
      { name: "Install pnpm", run: INSTALL_PNPM },
      { run: "pnpm install --frozen-lockfile" },
      { name: "Build the card proof page and the Worker, and check both builds", "working-directory": "worker", run: 'node --experimental-strip-types scripts/build-deploy.ts "$RUNNER_TEMP/worker-build"' },
      step("actions/upload-artifact"),
      { uses: uses("actions/upload-artifact"), with: { ...PROOF_PAGE_ARTIFACT, "if-no-files-found": "error" } },
    ],
  },
  deploy: {
    needs: "build",
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "15",
    steps: [
      step("actions/setup-node"),
      { name: "Install pnpm", run: INSTALL_PNPM },
      step("actions/checkout"),
      {
        name: "Install wrangler",
        run: "pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-worker",
      },
      step("actions/download-artifact"),
      { uses: uses("actions/download-artifact"), with: PROOF_PAGE_ARTIFACT },
      {
        name: "Upload to iamreal-test",
        "working-directory": "worker",
        env: { CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}", CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}" },
        run: UPLOAD,
      },
    ],
  },
};

/**
 * The studio's deploy workflow (studio/README.md, "部署"; #767): the designers'
 * studio is a Worker of its own (studio/), deployed by a workflow of its
 * own, with a token of its own (ADR-0029: a token to a Worker), so that
 * neither Worker's deploy holds the other's token or waits on the other's
 * build. The same two jobs as DEPLOY_JOBS, with no page to build: "build"
 * has no token and runs the repository's code (studio/scripts/build-deploy.ts),
 * "deploy" runs none before its last step, which alone has the token.
 */
export const STUDIO_DEPLOY_WORKFLOW = "deploy-studio-test.yml";
export const STUDIO_DEPLOY_GROUP = "deploy-studio-test";
const STUDIO_BUILD_ARTIFACT: YamlMap = { name: "studio-build", path: "${{ runner.temp }}/studio-build" };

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
export const STUDIO_UPLOAD = `if [ -z "$CLOUDFLARE_API_TOKEN" ]; then echo "${STUDIO_NOT_DEPLOYED}"; else ${hidingRemoteValues(
  `${Object.entries(WRANGLER_QUIET)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ")} node_modules/.bin/wrangler ${studioUploadArgs('"$RUNNER_TEMP/studio-build/index.js"').join(" ")}`,
)}; fi`;

/** The studio's deploy workflow's jobs, exactly. */
export const STUDIO_DEPLOY_JOBS: YamlMap = {
  build: {
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "15",
    steps: [
      step("actions/checkout"),
      step("actions/setup-node"),
      { name: "Install pnpm", run: INSTALL_PNPM },
      { run: "pnpm install --frozen-lockfile" },
      { name: "Build the studio's Worker, and check the build", "working-directory": "studio", run: 'node --experimental-strip-types scripts/build-deploy.ts "$RUNNER_TEMP/studio-build"' },
      { uses: uses("actions/upload-artifact"), with: { ...STUDIO_BUILD_ARTIFACT, "if-no-files-found": "error" } },
    ],
  },
  deploy: {
    needs: "build",
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "15",
    steps: [
      step("actions/setup-node"),
      { name: "Install pnpm", run: INSTALL_PNPM },
      step("actions/checkout"),
      {
        name: "Install wrangler",
        run: "pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-studio",
      },
      { uses: uses("actions/download-artifact"), with: STUDIO_BUILD_ARTIFACT },
      {
        name: "Upload to iamreal-studio-test",
        "working-directory": "studio",
        env: { CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO_TEST }}", CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}" },
        run: STUDIO_UPLOAD,
      },
    ],
  },
};

/**
 * The commit a production app's upload builds (#641; ADR-0040, on who uploads):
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
 * #484, ADR-0036, ADR-0040): the production app's and the test app's, each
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
/** The GitHub environment whose keys (App Store Connect's, #161; the Android upload key and Google Play's, #162) only main's runs get (ADR-0037), the same for the two apps of each store (ADR-0040). */
export const APP_ENVIRONMENT = "app-test";
/**
 * The jobs of each, exactly, the same but for the step that archives, the
 * app the signing is for, and the production app's first job, "tested"
 * (above). "build" has no key and runs the repository's code, of the commit
 * "tested" handed on in the production app's: the core for an iPhone (ios/build-core.sh, which checks
 * Barretenberg's library and the CRS against their SHA-256), then
 * ios/archive.sh, which archives the app unsigned and checks it
 * (ios/check-archive.sh): the production app with the run number as its
 * build, or with --test-app the test app with the run number and 1,000,000
 * (ADR-0040). The identifier is the configuration's. The archive is unsigned
 * and so carries no entitlements, and the export signs only with what it
 * finds on the app (#143: the first signed app had no NFC tag reading), so
 * the app is then signed ad hoc, with no key and no team, with
 * ios/Config/IamrealApp.entitlements. It hands on the archive in a tar file,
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
 *   (ios/Config/IamrealApp.entitlements), and the export options name it
 *   for the identifier;
 * - the app is signed once without uploading, and the signed app must carry
 *   the entitlements of the app's entitlements file, no more and no less:
 *   the NFC tag reading, exactly TAG, and the associated domains, exactly
 *   the test site's app domain, applinks:test-app.iamreal.tw (ADR-0040,
 *   #532). What Xcode's signature carries is first seen here (ios/README.md);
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
/** The app domain both apps declare until launch (ADR-0040, #532): the test site's. */
const IOS_APP_DOMAIN = "test-app.iamreal.tw";
const iosUploadJobs = (app: { archive: { name: string; run: string }; identifier: string; profileSecret: string; tested?: string }): YamlMap => {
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
            'codesign --force --sign - --timestamp=none --entitlements ios/Config/IamrealApp.entitlements "$RUNNER_TEMP/IamrealApp.xcarchive/Products/Applications/IamrealApp.app"',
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
            `test "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains:0' ${IOS_ENTITLEMENTS})" = applinks:${IOS_APP_DOMAIN}`,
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
  tested: IOS_TEST_UPLOAD_WORKFLOW,
});
export const IOS_TEST_UPLOAD_JOBS: YamlMap = iosUploadJobs({
  archive: { name: "Archive the test app and check it", run: './archive.sh --test-app "$RUNNER_TEMP/IamrealApp.xcarchive" "$((GITHUB_RUN_NUMBER + 1000000))"' },
  identifier: "tw.iamreal.app.test",
  profileSecret: "IOS_TEST_APPSTORE_PROFILE_BASE64",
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
/**
 * The job that re-verifies one proof log, exactly. It runs the repository's
 * Go (the build of iamreal-verify) and the one script; the packages it
 * installs are web/'s only, for bb, with no install script and no
 * .pnpmfile.cjs, from npm's registry, and bb's SHA-256 is checked before
 * the script uses it. 360 minutes is the most a job gets.
 */
const reverifyJob = (proofLog: keyof typeof REVERIFY_DATA): YamlMap => ({
  "runs-on": "ubuntu-24.04",
  "timeout-minutes": "360",
  steps: [
    step("actions/checkout"),
    step("actions/setup-go"),
    step("actions/setup-node"),
    { name: "Install pnpm", run: INSTALL_PNPM },
    {
      name: "Install the packages of web/ (for bb), running no install script",
      run: "pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-web",
    },
    { name: "bb is the one of bb.js 6.0.0", run: CHECK_BB },
    { name: "Build iamreal-verify", run: 'go build -o "$RUNNER_TEMP/iamreal-verify" ./cmd/iamreal-verify' },
    { name: `Re-verify the ${proofLog} proof log from record 1`, run: `bash .github/workflows/${REVERIFY_SCRIPT} ${proofLog} ${REVERIFY_DATA[proofLog]}` },
  ],
});
/**
 * Its jobs, exactly: the test proof log, and the production one, which does
 * not run (`if: false`) until its site is there.
 */
export const REVERIFY_JOBS: YamlMap = {
  test: reverifyJob("test"),
  production: { if: "false", ...reverifyJob("production") },
};

/**
 * How cache.yml is triggered and its concurrency group: pushes to main, one
 * run at a time, none cancelled. The group's name is no other workflow's.
 */
export const CACHE_ON: Yaml = { push: { branches: ["main"] } };
export const CACHE_GROUP = "cache";
/**
 * The jobs of cache.yml, exactly. Each compiles what its job of checks.yml
 * or checks-ios.yml compiles, with the same commands in the same directory (the same
 * constants, above), so that what it saves is what that job's cargo and
 * Gradle look for. cache-device-core: clippy's check of every target and the
 * tests, with --release; the tests are built and not run (`--no-run`).
 * The library c_link.rs links is built too, by the command that test runs:
 * `cargo test --no-run` does not build it.
 * cache-android: the whole `gradlew build` of the android job, tests and
 * lint included. cache-ios: the two builds of device-core/ of the iOS jobs,
 * on the same runner with the same Xcode (#838). A job's id is no id of checks.yml's jobs (REQUIRED_CHECKS,
 * below, on why names are unique across workflows).
 */
export const CACHE_JOBS: YamlMap = {
  "cache-device-core": {
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "30",
    steps: [
      step("actions/checkout"),
      ...cacheSteps("write", DEVICE_CORE_CACHES),
      OLD_SOURCES_STEP,
      ...DEVICE_CORE_SETUP,
      DEVICE_CORE_CLIPPY,
      { name: "cargo test, built and not run", "working-directory": "device-core", run: `${DEVICE_CORE_TEST} --no-run` },
      { name: "cargo build, the library the test c_link links", "working-directory": "device-core", run: `${FETCH_BARRETENBERG}cargo build --locked --package iamreal-device-core --lib --release` },
    ],
  },
  "cache-android": {
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "30",
    steps: [step("actions/checkout"), ...cacheSteps("write", ANDROID_CACHES), OLD_SOURCES_STEP, ...ANDROID_BUILD, GRADLE_CACHE_CLEANUP],
  },
  "cache-ios": {
    "runs-on": IOS_RUNNER,
    "timeout-minutes": "30",
    env: { DEVELOPER_DIR: IOS_DEVELOPER_DIR },
    steps: [WAIT_FOR_GITHUB_STEP, step("actions/checkout"), ...cacheSteps("write", IOS_CACHES), OLD_SOURCES_STEP, ...IOS_CORE_SIMULATOR, ...IOS_CORE_DEVICE],
  },
};

/**
 * upload-android.yml (#175, ADR-0036, ADR-0040) and upload-android-test.yml
 * (#483): build an app of Android, the production app (tw.iamreal.app) and
 * the test app (tw.iamreal.app.test), and put it on its internal testing
 * track of Google Play, when the maintainer starts it by hand
 * (workflow_dispatch) on main. A file for each app, so that their runs are
 * counted apart (the build number, ADR-0040). The jobs of each, exactly,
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
 *   on main (#162), the same for the two apps (ADR-0040). It runs no build:
 *   it signs the bundle the build job checked with the upload key
 *   (android-sign.sh), keeps the signed bundle as an artifact (for when the
 *   API does not take it: .github/README.md), then uploads it to the app's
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
  /** The build-number offset android-version.sh adds to the run's number (ADR-0040). */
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
  "deploy-studio-test.yml:          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO_TEST }}",
  "deploy-studio-test.yml:          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  "deploy-test.yml:          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}",
  "deploy-test.yml:          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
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
 * and that the merge queue waits for (#180): checks.yml's jobs, exactly
 * (with the changes job and the parts of the typescript check, which main
 * does not require: TYPESCRIPT_JOBS), none with a `name`. Required checks are matched by job name ("make sure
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

/**
 * How checks.yml is triggered: on every pull request, and on every merge
 * group of the merge queue (#180), with merge_group's one activity type
 * named ("specifying the activity type will keep your workflow specific if
 * more activity types are added in the future",
 * https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#merge_group).
 */
export const CHECKS_ON: Yaml = { pull_request: null, merge_group: { types: ["checks_requested"] } };

/**
 * checks.yml's concurrency group: a pull request's number, or where the event
 * has none (merge_group) github.ref, the merge group's own branch, so that
 * the merge groups' runs do not cancel each other
 * (.github/workflows/checks.yml, the comment at the top).
 */
export const CHECKS_GROUP = "checks-${{ github.event.pull_request.number || github.ref }}";

/**
 * Skipping by path (#206). On a pull request each required check runs only
 * when the pull request changes a file its list below names; in the merge
 * queue all four always run, so a file missing from a list cannot turn main
 * red. When "A job is skipped by a conditional", "The job reports "Success""
 * (https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks#handling-skipped-but-required-checks).
 *
 * The lists have the format of BROWSER_PATHS and IOS_PATHS and are matched
 * the same way: a pattern matches the whole path from the repository's root,
 * and `**` matches any characters, `/` included. Only two forms are written
 * here, and `pathsProblems` turns away any other: a path with no wildcard
 * (that one file), and `<directory>/**` (every file under it). The lists are
 * given to the changes job as its env, each joined with spaces, and
 * .github/workflows/changed-paths.sh reads them from there: there is no
 * second copy. test/workflows.test.ts checks that each list holds what its
 * check uses, as far as reading the sources finds it (.github/README.md
 * says what that does not find).
 */
/** In every list: the workflow and the script that decides, these rules and their tests, what is installed and how, the Go module, and ROOT_FILES_PATHS. */
export const EVERY_CHECK_PATHS: readonly string[] = [
  ".github/workflows/checks.yml",
  ".github/workflows/changed-paths.sh",
  "worker/test/workflows.ts",
  "worker/test/workflows.test.ts",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "go.mod",
  "go.sum",
  ...ROOT_FILES_PATHS,
];
/**
 * The go job: every directory with a Go package, what their tests read
 * (the vectors and the specifications they quote, the copy), and the package.json files
 * `pnpm install --frozen-lockfile` compares the lockfile with (bb comes from it).
 */
export const GO_PATHS: readonly string[] = [
  ...EVERY_CHECK_PATHS,
  "cmd/**",
  "crl/**",
  "prooflog/**",
  "verifier/**",
  "spec/**",
  "design/copy/**",
  "circuits/package.json",
  "protocol/package.json",
  "studio/package.json",
  "web/package.json",
  "worker/package.json",
];
/**
 * The typescript job: the four packages, what their tests read, the Go
 * programs worker/'s tests build and run, and android/, ios/, device-core/,
 * circuits/ and the workflows, which test/workflows.test.ts reads, and
 * .github/'s README.md and docs/, which test/docs-index.test.ts reads. That is every
 * directory of the repository but docs/, of which the tests read docs/api/card-proof.md and
 * the files of docs/api/card-proof/ (test/docs-index.test.ts; where the card is on its image).
 */
export const TYPESCRIPT_PATHS: readonly string[] = [
  ...EVERY_CHECK_PATHS,
  "protocol/**",
  "worker/**",
  "studio/**",
  "web/**",
  "design/**",
  "docs/api/card-proof.md", "docs/api/card-proof/**",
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
  ".github/README.md",
  ".github/docs/**",
  "circuits/**",
];
/**
 * The device-core job: the Rust, the files of the repository its tests
 * read, and cache.yml, which is hashed into the key of the caches the job
 * restores (a change to it is a job that builds from nothing).
 */
export const DEVICE_CORE_PATHS: readonly string[] = [...EVERY_CHECK_PATHS, "device-core/**", "spec/**", "crl/testdata/**", "web/circuits/**", "verifier/vk/**", ".github/workflows/cache.yml"];
/** The android job: the app, the Rust it links, the files Gradle bundles into the app, the ones its unit tests read, cache.yml, hashed into the keys of its caches like device-core's, and the script it runs Gradle through. */
export const ANDROID_PATHS: readonly string[] = [...EVERY_CHECK_PATHS, "android/**", "device-core/**", "web/circuits/**", "verifier/vk/**", "spec/vectors/**", "design/fonts/**", "design/copy/**", "design/motion/**", "design/screens/proof-og-image.png", "docs/api/card-proof.md", "docs/api/card-proof/**", ".github/workflows/cache.yml", `.github/workflows/${GRADLE_RETRY_SCRIPT}`];
/** A list of patterns for each required check, by the check's name. */
export type CheckLists = Readonly<Record<string, readonly string[]>>;
/** Each required check's list. */
export const CHECK_PATHS: CheckLists = { go: GO_PATHS, typescript: TYPESCRIPT_PATHS, "device-core": DEVICE_CORE_PATHS, android: ANDROID_PATHS };

/** Whether `path`, from the repository's root, matches one of `patterns`, each of the two forms above. */
export const matchesPaths = (patterns: readonly string[], path: string): boolean => patterns.some((p) => (p.endsWith("/**") ? path.startsWith(p.slice(0, -2)) : path === p));

/**
 * The problems in the lists themselves: a pattern of another form, a list
 * without the paths every list has, a list without a file that is hashed
 * into the key of a cache its job restores (a change to that file changes
 * what the job restores, so the job runs), or, where `isDirectory` says which
 * paths are directories of the repository, a directory written without
 * `/**`, which the script takes for one file's name and which then matches
 * nothing.
 */
export function pathsProblems(lists: CheckLists, isDirectory: (path: string) => boolean = () => false): string[] {
  const problems: string[] = [];
  if (!same(Object.keys(lists).sort(), [...REQUIRED_CHECKS].sort())) problems.push(`the lists are not one for each required check: ${Object.keys(lists).join(", ")}`);
  for (const [check, list] of Object.entries(lists)) {
    for (const p of list) if (!/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*(\/\*\*)?$/.test(p) || p.split("/").some((part) => part === "." || part === "..")) problems.push(`${check}: not a path or <directory>/**: ${p}`);
    for (const p of list) if (!p.endsWith("/**") && isDirectory(p)) problems.push(`${check}: a directory without /**: ${p}`);
    for (const p of EVERY_CHECK_PATHS) if (!list.includes(p)) problems.push(`${check}: ${p} is not in the list`);
    // The files a key of the job's caches hashes, as written in the key: `hashFiles('<file>', ...)`.
    const hashed = new Set(Object.values(CACHES_OF_JOB[check] ?? {}).flatMap((c) => [...(/hashFiles\(([^)]*)\)/.exec(c.key)?.[1] ?? "").matchAll(/'([^']*)'/g)].map((m) => m[1]!)));
    for (const f of hashed) if (!matchesPaths(list, f)) problems.push(`${check}: ${f} is in the key of a cache the job restores, and not in the list`);
  }
  return problems;
}

/** The script the changes job (CHANGES_JOB) runs. */
export const CHANGED_PATHS_SCRIPT = ".github/workflows/changed-paths.sh";
/** The name of the env variable that hands a check's list to the script: GO_PATHS, DEVICE_CORE_PATHS. */
export const pathsEnvName = (check: string): string => `${check.toUpperCase().replaceAll("-", "_")}_PATHS`;
/**
 * The changes job, exactly, for these lists. It uses one action, GitHub's
 * own checkout, with the whole history (`fetch-depth: 0`): the script
 * compares the pull request's head with its merge base with the base branch
 * (`git diff base...head`, the "three-dot diff" GitHub's own `paths` filter
 * uses for pull requests), and both commits and what lies between must be
 * there. The event's name and the two commits reach the script through env,
 * not through the text of a command. `checks`: what the script decides, each
 * with its list: the required checks, or, in checks-ios.yml, IOS_REVERSE_TESTS.
 */
export const changesJob = (lists: CheckLists, checks: readonly string[] = REQUIRED_CHECKS): YamlMap => ({
  "runs-on": "ubuntu-24.04",
  "timeout-minutes": "5",
  outputs: Object.fromEntries(checks.map((c) => [c, `\${{ steps.paths.outputs.${c} }}`])),
  env: {
    EVENT_NAME: "${{ github.event_name }}",
    BASE_SHA: "${{ github.event.pull_request.base.sha }}",
    HEAD_SHA: "${{ github.event.pull_request.head.sha }}",
    CHECKS: checks.join(" "),
    ...Object.fromEntries(checks.map((c) => [pathsEnvName(c), (lists[c] ?? []).join(" ")])),
  },
  steps: [
    { uses: uses("actions/checkout"), with: { "persist-credentials": "false", "fetch-depth": "0" } },
    { name: "Which checks the changed paths call for", id: "paths", run: `bash ${CHANGED_PATHS_SCRIPT}` },
  ],
});
/** The changes job of checks-ios.yml (#1084; the comment above IOS_REVERSE_TESTS says what waits for it). */
export const IOS_CHANGES_JOB: YamlMap = changesJob({ [IOS_REVERSE_TESTS]: IOS_REVERSE_TESTS_PATHS }, [IOS_REVERSE_TESTS]);
/**
 * The first step of every required check: it fails unless the changes job
 * succeeded. With the job's `if` (below) this is what makes a required
 * check fail, not skip, when the changes job fails or is cancelled. The
 * result reaches the command through env, like everything the changes job
 * is given.
 */
export const CHANGES_SUCCEEDED_STEP: YamlMap = { name: "The changes job succeeded", env: { CHANGES_RESULT: "${{ needs.changes.result }}" }, run: 'test "$CHANGES_RESULT" = success' };

/** What a job's `if` is evaluated in: the changes job's result and outputs, the event, and whether the run was cancelled. */
export interface IfState {
  readonly result: "success" | "failure" | "cancelled" | "skipped";
  readonly outputs: Readonly<Record<string, string>>;
  readonly event: string;
  readonly runCancelled: boolean;
}

/**
 * Whether a job with this `if` runs in `state`. Reads a small part of
 * GitHub's expressions (strings in single quotes, `==`, `!=`, `!`, `&&`,
 * `||`, parentheses, the status functions, `needs.changes.result`,
 * `needs.changes.outputs.<name>`, `github.event_name`) and throws for
 * anything else. As GitHub does: strings compare without regard to case, an
 * empty string is false, and an `if` that calls no status function is
 * `success() && (...)`: "A default status check of success() is applied
 * unless you include one of these functions"
 * (https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#status-check-functions).
 */
export function jobRuns(expression: string, state: IfState): boolean {
  const t = (expression.match(/\s+|&&|\|\||==|!=|[()!]|'[^']*'|[A-Za-z_][A-Za-z0-9_.-]*|./g) ?? []).filter((x) => !/^\s+$/.test(x));
  let i = 0;
  let statusFunction = false;
  type Value = string | boolean;
  const truthy = (v: Value): boolean => v !== false && v !== "";
  const take = (x: string): void => {
    if (t[i] !== x) throw new Error(`${x} expected, not ${t[i] ?? "the end"}`);
    i++;
  };
  const primary = (): Value => {
    const x = t[i++];
    if (x === undefined) throw new Error("it ends early");
    if (x === "(") {
      const v = or();
      take(")");
      return v;
    }
    if (x.startsWith("'") && x.length >= 2) return x.slice(1, -1);
    if (t[i] === "(") {
      i++;
      take(")");
      statusFunction = true;
      if (x === "always") return true;
      if (x === "cancelled") return state.runCancelled;
      if (x === "success") return !state.runCancelled && state.result === "success";
      if (x === "failure") return !state.runCancelled && state.result === "failure";
      throw new Error(`a function not read here: ${x}`);
    }
    if (x === "needs.changes.result") return state.result;
    if (x === "github.event_name") return state.event;
    if (x.startsWith("needs.changes.outputs.")) return state.outputs[x.slice("needs.changes.outputs.".length)] ?? "";
    throw new Error(`not read here: ${x}`);
  };
  const unary = (): Value => {
    if (t[i] !== "!") return primary();
    i++;
    return !truthy(unary());
  };
  const comparison = (): Value => {
    const a = unary();
    const op = t[i];
    if (op !== "==" && op !== "!=") return a;
    i++;
    const b = unary();
    if (typeof a !== "string" || typeof b !== "string") throw new Error("a comparison of something other than two strings");
    return (a.toLowerCase() === b.toLowerCase()) === (op === "==");
  };
  const and = (): Value => {
    let v = comparison();
    while (t[i] === "&&") {
      i++;
      const w = comparison();
      if (truthy(v)) v = w;
    }
    return v;
  };
  function or(): Value {
    let v = and();
    while (t[i] === "||") {
      i++;
      const w = and();
      if (!truthy(v)) v = w;
    }
    return v;
  }
  const value = or();
  if (i < t.length) throw new Error(`something after the expression: ${t[i]}`);
  return (statusFunction || (!state.runCancelled && state.result === "success")) && truthy(value);
}

/**
 * The problems in how a required check of checks.yml depends on the changes
 * job. It must need that job and no other, start with the step above, and
 * have an `if` under which, whatever the other checks' outputs and whether
 * or not the run was cancelled:
 * - it runs on every event other than pull_request (the merge queue);
 * - it runs whenever the changes job did not succeed, so that the first
 *   step fails it. Without always(), when "A job depends on a failed job",
 *   "The dependent job is skipped and may not block merging" (the table of
 *   the page quoted above, which says to "Use always() with needs for
 *   required checks that depend on other jobs");
 * - it runs when the changes job's output for it is `true`.
 *
 * `name` is the check whose output the `if` reads, and `needs` what the job
 * waits for: the changes job alone, but for the typescript check, which
 * also waits for its parts (TYPESCRIPT_JOBS).
 */
export function requiredCheckProblems(name: string, job: YamlMap, needs: Yaml = CHANGES_JOB): string[] {
  const problems: string[] = [];
  if (!same(job.needs, needs)) problems.push(`does not need ${[needs].flat().join(" and ")}, and nothing else`);
  if (!Array.isArray(job.steps) || !same(job.steps[0], CHANGES_SUCCEEDED_STEP)) problems.push(`the first step is not the one that fails unless the ${CHANGES_JOB} job succeeded`);
  if (typeof job.if !== "string") return [...problems, "no if"];
  const others = REQUIRED_CHECKS.filter((c) => c !== name);
  const skipped = new Set<string>();
  try {
    for (const result of ["success", "failure", "cancelled", "skipped"] as const)
      for (const event of ["pull_request", "merge_group"])
        for (const runCancelled of [false, true])
          for (const own of ["true", "false", ""])
            for (const other of ["true", "false"]) {
              const outputs = { ...Object.fromEntries(others.map((c) => [c, other])), [name]: own };
              if (jobRuns(job.if, { result, outputs, event, runCancelled })) continue;
              if (event !== "pull_request") skipped.add("can be skipped on merge_group");
              if (result !== "success") skipped.add(`is skipped, not failed, when the ${CHANGES_JOB} job's result is ${result}`);
              if (own === "true") skipped.add(`can be skipped when the ${CHANGES_JOB} job says it runs`);
            }
  } catch (e) {
    problems.push(`an if not read here (${(e as Error).message}): ${job.if}`);
  }
  return [...problems, ...skipped];
}

/** The `if` of a required check of checks.yml, and of the parts of the typescript check: what `requiredCheckProblems` asks for. */
export const requiredCheckIf = (check: string): string => `always() && (needs.${CHANGES_JOB}.result != 'success' || github.event_name != 'pull_request' || needs.${CHANGES_JOB}.outputs.${check} == 'true')`;

/**
 * The typescript check in parts (#1070). worker/'s tests took twelve of the
 * job's fifteen minutes, so they are split among the parts, each on a
 * machine of its own at the same time: part i of n runs
 * `node --test --test-shard=i/n` on the same list of test files, which gives
 * it the files whose place in the sorted list is i - 1 modulo n, so that
 * every file is run by exactly one part ("--test-shard: Test suite shard to
 * execute in a format of <index>/<total>",
 * https://nodejs.org/docs/latest-v22.x/api/cli.html#--test-shard;
 * test/workflows.test.ts runs the command on files it makes, for every
 * part). The command is WORKER_TEST, the `test` script of
 * worker/package.json, with that one flag more.
 *
 * TYPESCRIPT_PARTS: for each part, the other checks it runs before its share
 * of worker/'s tests, as `<package>:<script>`; its length is the number of
 * parts. Together they are the typecheck and the tests of the four
 * packages, each once, without worker/'s tests. Three parts, and no part
 * for the other checks alone: GitHub runs twenty jobs of the organization
 * at a time (.github/README.md), and three is the fewest whose slowest
 * part ends before the android check does; the longest of the other checks
 * (studio/'s tests) goes with the lightest share of worker/'s.
 *
 * typescript-parts has the `if` and the first step of a required check, so
 * that it runs, and is skipped, exactly when the typescript check is.
 * typescript is the check main requires: it waits for the parts and fails
 * unless they passed. A part that failed, was cancelled or was skipped
 * leaves the parts' result other than success.
 */
export const TYPESCRIPT_JOB = "typescript";
export const TYPESCRIPT_PARTS_JOB = "typescript-parts";
export const WORKER_TEST = "node --experimental-strip-types --test test/*.test.ts";
export const WORKER_TEST_SHARD = WORKER_TEST.replace(" --test ", ' --test --test-shard="$SHARD" ');
export const TYPESCRIPT_PARTS: readonly (readonly string[])[] = [
  ["studio:typecheck", "studio:test"],
  ["web:typecheck", "web:test"],
  ["protocol:typecheck", "protocol:test", "worker:typecheck"],
];
export const TYPESCRIPT_JOBS: Readonly<Record<string, YamlMap>> = {
  [TYPESCRIPT_PARTS_JOB]: {
    needs: CHANGES_JOB,
    if: requiredCheckIf(TYPESCRIPT_JOB),
    strategy: { "fail-fast": "false", matrix: { include: TYPESCRIPT_PARTS.map((checks, i) => ({ shard: `${i + 1}/${TYPESCRIPT_PARTS.length}`, checks: checks.join(" ") })) } },
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "30",
    steps: [
      CHANGES_SUCCEEDED_STEP,
      step("actions/checkout"),
      // test/compare.test.ts runs the Go verifier's tests and the native bb; without Go and IAMREAL_BB it is skipped.
      step("actions/setup-go"),
      ...PNPM_STEPS,
      { name: "bb is the one of bb.js 6.0.0", run: CHECK_BB },
      { name: "The other checks of this part, one after the other", env: { CHECKS: "${{ matrix.checks }}" }, run: 'for check in $CHECKS; do pnpm --dir "${check%%:*}" run "${check#*:}" || exit 1; done' },
      { name: "worker/ test, this part's share of the test files", "working-directory": "worker", env: { SHARD: "${{ matrix.shard }}" }, run: WORKER_TEST_SHARD },
    ],
  },
  [TYPESCRIPT_JOB]: {
    needs: [CHANGES_JOB, TYPESCRIPT_PARTS_JOB],
    if: requiredCheckIf(TYPESCRIPT_JOB),
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "5",
    steps: [CHANGES_SUCCEEDED_STEP, { name: "Every part passed", env: { RESULT: `\${{ needs.${TYPESCRIPT_PARTS_JOB}.result }}` }, run: 'echo "the parts together ended with $RESULT" && [ "$RESULT" = success ]' }],
  },
};

/**
 * The four workflows of a pull request's checks: each one's trigger, its
 * environment (values that are not secret) and its jobs' environment,
 * exactly, its concurrency group, and its runner when that is not
 * ubuntu-24.04. The groups differ: "concurrency group
 * names must be unique across workflows to avoid canceling in-progress jobs
 * or runs from other workflows"
 * (https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idconcurrency).
 *
 * `requiredChecks`: the workflow's jobs, exactly, none with a `name`, where
 * they are the checks main requires; with them, the changes job that
 * decides which of them a pull request runs (#206). checks-browser.yml, checks-ios.yml and
 * checks-circuits.yml do not run in the merge queue (#180).
 *
 * `screens`: which screens the workflow keeps: its jobs are written out, the
 * upload among them, it has one more job, which
 * comments on the pull request (`screensComment`), and it runs on main too,
 * where no run is cancelled.
 */
const PULL_REQUEST_RULES: Readonly<
  Record<
    string,
    {
      readonly on: Yaml;
      readonly env: YamlMap;
      readonly group: string;
      readonly runsOn?: string;
      readonly envRequired?: true;
      readonly requiredChecks?: readonly string[];
      readonly screens?: Screens;
    }
  >
> = {
  "checks.yml": {
    on: CHECKS_ON,
    env: { IAMREAL_BB: BB_PATH, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" },
    group: CHECKS_GROUP,
    requiredChecks: REQUIRED_CHECKS,
  },
  "checks-browser.yml": {
    on: screensOn(BROWSER_PATHS),
    env: { IAMREAL_BB: BB_PATH },
    group: "checks-browser-${{ github.event.pull_request.number || github.ref }}",
    screens: "web",
  },
  "checks-circuits.yml": {
    on: { pull_request: { paths: [...CIRCUITS_PATHS] } },
    env: {},
    group: "checks-circuits-${{ github.event.pull_request.number }}",
  },
  "checks-ios.yml": {
    on: screensOn(IOS_PATHS),
    env: { DEVELOPER_DIR: IOS_DEVELOPER_DIR },
    group: "checks-ios-${{ github.event.pull_request.number || github.ref }}",
    screens: "ios",
    runsOn: IOS_RUNNER,
    // Without DEVELOPER_DIR the runner's default Xcode builds the app.
    envRequired: true,
  },
};

const isMap = (v: Yaml | undefined): v is YamlMap => typeof v === "object" && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const extra = (v: YamlMap, allowed: readonly string[]): string[] => Object.keys(v).filter((k) => !allowed.includes(k));

/**
 * The problems with caches (CACHE_MODE) that are read line by line as
 * written, so that they hold whatever job or step the line is in: a
 * `cache-mode` below the top level, which would override the workflow's, and
 * a cache action the workflow's mode does not go with. A line with
 * `actions/cache` in it that is not a comment is a use of a cache action. The
 * caches the other actions keep are off where they are used: WITH gives
 * setup-node `package-manager-cache: false` and setup-go `cache: false`,
 * exactly.
 */
function cacheProblems(file: string, text: string): string[] {
  const problems: string[] = [];
  const mode = cacheMode(file);
  for (const [i, l] of text.split("\n").entries()) {
    if (/^ *#/.test(l)) continue;
    if (/cache-mode/.test(l) && !/^cache-mode: /.test(l)) problems.push(`${file}: line ${i + 1}: cache-mode below the top level, or not written as the key of a line`);
    if (!/actions\/cache/.test(l)) continue;
    const action = /uses: (actions\/cache(?:\/[\w.-]+)*)@/.exec(l)?.[1] ?? "actions/cache";
    const p = (s: string): number => problems.push(`${file}: line ${i + 1}: uses ${action}${s}`);
    if (mode === "none") p(": this workflow may use no cache");
    else if (mode === "read" && action !== CACHE_ACTION.read) p(", which saves a cache: this workflow may only restore one");
  }
  return problems;
}

/**
 * The check from outside Cloudflare (#53, #413 "通知"): every hour, and by
 * hand, it runs test/outside-check.ts against the test site; a line that
 * fails fails the job, and GitHub's email for a failed scheduled run is the
 * maintainer's notification (.github/README.md). No secret, a token that can
 * only read, no cache (the rules for every file above), and the packages
 * installed the way deploy-test.yml's upload installs wrangler: no install
 * script, no .pnpmfile.cjs, the worker package only. The minute is 17, not
 * 0: "High load times include the start of every hour. If the load is
 * sufficiently high enough, some queued jobs may be dropped"
 * (https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows#schedule).
 * One run at a time, none cancelled: a run that has not ended is one that
 * would tell.
 */
export const WATCH_WORKFLOW = "watch-test.yml";
export const WATCH_ON: Yaml = { schedule: [{ cron: "17 * * * *" }], workflow_dispatch: null };
export const WATCH_GROUP = "watch-test";
export const WATCH_JOBS: YamlMap = {
  check: {
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "10",
    steps: [
      step("actions/checkout"),
      step("actions/setup-node"),
      { name: "Install pnpm", run: INSTALL_PNPM },
      { run: "pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-worker" },
      { name: "Check the test site from outside Cloudflare", "working-directory": "worker", run: "node --experimental-strip-types test/outside-check.ts" },
    ],
  },
};

/**
 * The check that a pull request's description names a ticket (#826): it
 * reads the description, which reaches the command through env and is never
 * written into it, and runs no code of the pull request (no checkout). On a
 * pull request only, when the description changes and on each push; no
 * secret, a token that can only read, no cache.
 */
export const PR_DESCRIPTION_WORKFLOW = "pr-description.yml";
export const PR_DESCRIPTION_ON: Yaml = { pull_request: { types: ["opened", "edited", "reopened", "synchronize"] } };
export const PR_DESCRIPTION_GROUP = "pr-description-${{ github.event.pull_request.number }}";
export const PR_DESCRIPTION_MESSAGE = 'The pull request description names no ticket. Add a line "Closes #N" for the ticket this pull request closes, or "Refs #N" for one it only relates to (Fixes and Resolves also close).';
/** The command, exactly: closes, fixes, resolves or refs (any case, a colon allowed), then `#` and digits. */
export const PR_DESCRIPTION_RUN = `printf '%s' "$PR_BODY" | grep -Eiq '(^|[^[:alnum:]])(closes|fixes|resolves|refs):? +[#][0-9]+' || { echo "::error::$MESSAGE"; exit 1; }`;
export const PR_DESCRIPTION_JOBS: YamlMap = {
  ticket: {
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "2",
    steps: [
      {
        name: "The description names a ticket",
        env: { PR_BODY: "${{ github.event.pull_request.body }}", MESSAGE: PR_DESCRIPTION_MESSAGE },
        run: PR_DESCRIPTION_RUN,
      },
    ],
  },
};

/**
 * The workflow that runs the iOS check again, once, when GitHub gave its job
 * no machine (rerun-ios.yml, #869). The one workflow started by workflow_run
 * and the one job whose GITHUB_TOKEN can write to Actions (`actions: write`,
 * which the API of a re-run needs; the two others that can write are
 * `screensComment`'s, to pull requests). That token can also approve, cancel and delete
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

/**
 * The Android app's whole card proof flow, in an emulator (android-flow.yml,
 * #911): on a pull request that changes one of these paths, and on every push
 * to main. The maintainer's computer takes the result of main's run for the
 * commit status full-flow (.github/full-flow/full-flow.ts, which looks for
 * exactly this file, a push and main), so what can make that run pass is
 * written out here: its two jobs, exactly. `part` is one of the parts of
 * android/test/parts.ts on each runner (#1034), as many as that table has;
 * `android-flow` passes only when all of them did and they are the whole flow.
 *
 * The paths are the android job's own (what the app is built from), and what
 * starts the flow: web/test/app-backend.ts, what it imports of web/test/, and
 * the scripts of the workflow. Of design/copy/, the two files the app carries
 * and the flow reads, not the directory: the rest is the website's pages,
 * and what only the app's unit tests read (the android job's). Not the back end (worker/ and what it
 * imports): most of its changes are not the app's, and main's run, which has
 * no paths, has them all.
 */
export const ANDROID_FLOW_WORKFLOW = "android-flow.yml";
export const ANDROID_FLOW_SCRIPTS: readonly string[] = ["android-emulator.sh", "android-flow.sh"];
export const ANDROID_FLOW_COPY: readonly string[] = ["design/copy/app.json", "design/copy/card-proof.json"];
export const ANDROID_FLOW_PATHS: readonly string[] = [
  ...ANDROID_PATHS.filter((p) => !EVERY_CHECK_PATHS.includes(p)).flatMap((p) => (p === "design/copy/**" ? ANDROID_FLOW_COPY : [p])),
  "web/test/app-backend.ts",
  "web/test/e2e/worker-site.ts",
  "web/test/fixtures/**",
  ...[...ANDROID_FLOW_SCRIPTS, ANDROID_FLOW_WORKFLOW].map((f) => `.github/workflows/${f}`),
];
export const ANDROID_FLOW_ON: Yaml = { pull_request: { paths: [...ANDROID_FLOW_PATHS] }, push: { branches: ["main"] } };
/** A pull request's own, or main's one: there a run that goes on is not cancelled, and of those that wait GitHub keeps the latest. */
export const ANDROID_FLOW_CONCURRENCY: Yaml = { group: "android-flow-${{ github.event.pull_request.number || github.ref }}", "cancel-in-progress": "${{ github.event_name == 'pull_request' }}" };
export const ANDROID_FLOW_JOBS: YamlMap = {
  part: {
    strategy: { "fail-fast": "false", matrix: { part: PARTS.map((_, i) => String(i + 1)) } },
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "45",
    steps: [
      step("actions/checkout"),
      step("actions/setup-go"),
      step("actions/setup-node"),
      { name: "Install pnpm", run: INSTALL_PNPM },
      { name: "Install the packages", run: "pnpm install --frozen-lockfile" },
      { name: "bb is the one of bb.js 6.0.0", run: CHECK_BB },
      ...cacheSteps("read", ANDROID_CACHES),
      OLD_SOURCES_STEP,
      ...ANDROID_SETUP,
      { name: "Build the app of the test (build type fake)", "working-directory": "android", env: GRADLE_STEP_ENV, run: gradlewThroughRetry(":app:assembleFake") },
      // This step's limit and the next one's are shorter than the job's: the job's end cancels what is left of it, and with it what it would have kept.
      { name: "Start the emulator", "timeout-minutes": "15", run: 'mkdir -p "$RUNNER_TEMP/flow" "$RUNNER_TEMP/emulator" && bash .github/workflows/android-emulator.sh "$RUNNER_TEMP/emulator" "$RUNNER_TEMP/flow/emulator.log"' },
      {
        name: "This part of the card proof flow",
        "timeout-minutes": "25",
        "working-directory": "web",
        env: { ANDROID_SERIAL: "emulator-5554", IAMREAL_SKIP_BUILD: "1" },
        run: 'ANDROID_HOME="$RUNNER_TEMP/emulator/sdk" bash ../.github/workflows/android-flow.sh "$RUNNER_TEMP/flow/flow.log" ${{ matrix.part }}',
      },
      {
        name: "The screens and the logs the test left, beside the two logs",
        if: "always()",
        run: 'mkdir -p "$RUNNER_TEMP/flow" && for d in android/test-output android/test-failures; do if [ -d "$d" ]; then cp -R "$d" "$RUNNER_TEMP/flow/"; fi; done',
      },
      // overwrite: a part run again leaves what it left in place of the time before.
      { uses: uses("actions/upload-artifact"), if: "always()", with: { name: "android-flow-${{ matrix.part }}", path: "${{ runner.temp }}/flow", "retention-days": "14", overwrite: "true" } },
    ],
  },
  "android-flow": {
    needs: "part",
    // Also when a part failed or was cancelled: without it this job would be skipped, which is not a failure.
    if: "always()",
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": "5",
    steps: [
      { name: "Every part passed", env: { RESULT: "${{ needs.part.result }}" }, run: 'echo "the parts together ended with $RESULT" && [ "$RESULT" = success ]' },
      step("actions/checkout"),
      step("actions/setup-node"),
      { uses: uses("actions/download-artifact"), with: { pattern: "android-flow-*", path: "${{ runner.temp }}/parts" } },
      { name: "The parts are the whole flow", run: 'node --experimental-strip-types android/test/flow.ts --all-of "$RUNNER_TEMP/parts"' },
    ],
  },
};

/** The workflows, exactly, by file name: one to a line, in order. */
export const WORKFLOW_FILES: readonly string[] = [
  ANDROID_FLOW_WORKFLOW,
  "cache.yml",
  "checks-browser.yml",
  "checks-circuits.yml",
  "checks-ios.yml",
  "checks.yml",
  STUDIO_DEPLOY_WORKFLOW,
  "deploy-test.yml",
  PR_DESCRIPTION_WORKFLOW,
  RERUN_IOS_WORKFLOW,
  REVERIFY_WORKFLOW,
  UPLOAD_ANDROID_TEST_WORKFLOW,
  UPLOAD_ANDROID_WORKFLOW,
  IOS_TEST_UPLOAD_WORKFLOW,
  IOS_UPLOAD_WORKFLOW,
  WATCH_WORKFLOW,
];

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
      const m = /^ {6}- uses: ([\w.-]+\/[\w.-]+(?:\/[\w.-]+)?)@([0-9a-f]{40}) # (v\d+\.\d+\.\d+)$/.exec(l);
      const known = m && ACTIONS[m[1]!];
      if (!m || !known || known.sha !== m[2] || known.version !== m[3]) problems.push(`${f}: not an action of the list at its commit: ${l.replace(/^ +| +$/g, "")}`);
    }
  }

  for (const f of names) problems.push(...cacheProblems(f, files[f]!));

  for (const f of names) {
    let doc: Yaml;
    try {
      doc = readYaml(files[f]!);
    } catch (e) {
      problems.push(`${f}: ${(e as Error).message}`);
      continue;
    }
    const p = (s: string): number => problems.push(`${f}: ${s}`);
    if (!isMap(doc)) {
      p("not a map");
      continue;
    }
    const wrong = extra(doc, ["name", "on", "permissions", "cache-mode", "concurrency", "env", "jobs"]);
    if (wrong.length) p(`keys not allowed at the top: ${wrong.join(", ")}`);
    if (!same(doc.permissions, { contents: "read" })) p("permissions is not exactly contents: read");
    // What the cache service lets the workflow's jobs do (CACHE_MODE): said in every file, never left to the trigger's default.
    if (doc["cache-mode"] !== cacheMode(f)) p(`cache-mode is not ${cacheMode(f)}`);
    const c = doc.concurrency;
    if (c !== undefined && !(isMap(c) && extra(c, ["group", "cancel-in-progress"]).length === 0 && Object.values(c).every((v) => typeof v === "string"))) p("concurrency is not group and cancel-in-progress");
    if (doc.name !== undefined && typeof doc.name !== "string") p("name is not a string");

    if (f === "deploy-test.yml") {
      if (!same(doc.on, { push: { branches: ["main"] } })) p("not triggered by a push to main only");
      if (doc.env !== undefined) p("an env at the top");
      if (!same(doc.jobs, DEPLOY_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === STUDIO_DEPLOY_WORKFLOW) {
      if (!same(doc.on, { push: { branches: ["main"] } })) p("not triggered by a push to main only");
      if (!same(doc.concurrency, { group: STUDIO_DEPLOY_GROUP, "cancel-in-progress": "false" })) p(`concurrency is not group ${STUDIO_DEPLOY_GROUP}, one run at a time and none cancelled`);
      if (doc.env !== undefined) p("an env at the top");
      if (!same(doc.jobs, STUDIO_DEPLOY_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === REVERIFY_WORKFLOW) {
      // The schedule and by hand only: no push, pull request or other workflow starts it.
      if (!same(doc.on, REVERIFY_ON)) p(`not triggered by its schedule and by hand only: ${JSON.stringify(doc.on)}`);
      if (!same(doc.concurrency, { group: REVERIFY_GROUP, "cancel-in-progress": "false" })) p(`concurrency is not group ${REVERIFY_GROUP}, one run at a time and none cancelled`);
      if (!same(doc.env, { IAMREAL_BB: BB_PATH })) p("the env at the top is not the one in test/workflows.ts");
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
    if (f === PR_DESCRIPTION_WORKFLOW) {
      // A pull request's description edited or pushed to, nothing else: no push to a branch, no pull_request_target.
      if (!same(doc.on, PR_DESCRIPTION_ON)) p(`not triggered by pull_request types opened, edited, reopened, synchronize only: ${JSON.stringify(doc.on)}`);
      if (!same(doc.concurrency, { group: PR_DESCRIPTION_GROUP, "cancel-in-progress": "true" })) p(`concurrency is not group ${PR_DESCRIPTION_GROUP}, cancelling the run before`);
      if (doc.env !== undefined) p("an env at the top");
      if (!same(doc.jobs, PR_DESCRIPTION_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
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
    if (f === ANDROID_FLOW_WORKFLOW) {
      if (!same(doc.on, ANDROID_FLOW_ON)) p(`not triggered by a pull request that changes the paths of test/workflows.ts and by a push to main only: ${JSON.stringify(doc.on)}`);
      if (!same(doc.concurrency, ANDROID_FLOW_CONCURRENCY)) p("concurrency is not a group of its own, cancelling the run before on a pull request and none on main");
      if (!same(doc.env, { IAMREAL_BB: BB_PATH, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" })) p("the env at the top is not the one in test/workflows.ts");
      if (!same(doc.jobs, ANDROID_FLOW_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    if (f === WATCH_WORKFLOW) {
      // On its schedule and by hand only: no push, pull request or other workflow starts it.
      if (!same(doc.on, WATCH_ON)) p(`not triggered on its schedule and by hand only: ${JSON.stringify(doc.on)}`);
      if (!same(doc.concurrency, { group: WATCH_GROUP, "cancel-in-progress": "false" })) p(`concurrency is not group ${WATCH_GROUP}, one run at a time and none cancelled`);
      if (doc.env !== undefined) p("an env at the top");
      if (!same(doc.jobs, WATCH_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    // Whatever saves a cache runs on pushes to main and nothing else: on any other event (a pull
    // request, a merge group, a run started by hand on a branch) the code that runs before the
    // save is not main's. With the rule for every file above (permissions exactly contents: read)
    // and SECRET_LINES, the step that saves holds no secret and a token that can only read.
    if (cacheMode(f) === "write" && !same(doc.on, CACHE_ON)) p(`saves a cache and is not triggered by a push to main only: ${JSON.stringify(doc.on)}`);
    if (f === CACHE_WORKFLOW) {
      if (!same(doc.concurrency, { group: CACHE_GROUP, "cancel-in-progress": "false" })) p(`concurrency is not group ${CACHE_GROUP}, one run at a time and none cancelled`);
      if (doc.env !== undefined) p("an env at the top");
      if (!same(doc.jobs, CACHE_JOBS)) p(`the jobs are not exactly the ones in test/workflows.ts: ${JSON.stringify(doc.jobs)}`);
      continue;
    }
    const rules = PULL_REQUEST_RULES[f];
    if (rules === undefined) continue;

    // Not pull_request_target, workflow_run or any other: "secrets are not passed to the runner
    // when a workflow is triggered from a forked repository" and "The GITHUB_TOKEN has read-only
    // permissions in pull requests from forked repositories" hold for pull_request, while "The
    // workflow started by the workflow_run event is able to access secrets and write tokens"
    // (https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).
    // merge_group only in checks.yml: the documentation does not say that limit holds for a merge
    // group's run, so what keeps it safe is the rest of these rules (no secret, read only).
    // `paths` only where the rules say, as they say: a path left out is a check that does not run.
    if (!same(doc.on, rules.on)) p(`not triggered as written in test/workflows.ts: ${JSON.stringify(doc.on)}`);
    if ((doc.env !== undefined || rules.envRequired) && !same(doc.env, rules.env)) p("the env at the top is not the one in test/workflows.ts");
    const cancel = rules.screens === undefined ? "true" : "${{ github.event_name == 'pull_request' }}";
    if (!same(doc.concurrency, { group: rules.group, "cancel-in-progress": cancel })) p(`concurrency is not group ${rules.group}, cancelling the run before${rules.screens === undefined ? "" : " on a pull request and none on main"}`);
    if (!isMap(doc.jobs) || Object.keys(doc.jobs).length === 0) {
      p("no jobs");
      continue;
    }
    const required = rules.requiredChecks;
    if (required !== undefined && !same(Object.keys(doc.jobs).sort(), [...required, CHANGES_JOB, TYPESCRIPT_PARTS_JOB].sort()))
      p(`the jobs are not exactly the checks main requires, ${required.join(", ")}, with ${CHANGES_JOB} and ${TYPESCRIPT_PARTS_JOB}: ${Object.keys(doc.jobs).join(", ")}`);
    if (required !== undefined) for (const x of pathsProblems(checkPaths)) p(x);
    const screens = rules.screens;
    const screensJobs = screens === "web" ? Object.keys(BROWSER_JOBS) : screens === "ios" ? [CHANGES_JOB, ...Object.keys(IOS_JOBS)] : [];
    if (screens !== undefined && !same(Object.keys(doc.jobs), [...screensJobs, `comment-${screens}`])) p(`the jobs are not exactly ${screensJobs.join(", ")} and the one that comments: ${Object.keys(doc.jobs).join(", ")}`);
    for (const [name, whole] of Object.entries(doc.jobs)) {
      const j = (s: string): number => p(`job ${name}: ${s}`);
      if (!isMap(whole)) {
        j("not a map");
        continue;
      }
      if (screens !== undefined && name === `comment-${screens}`) {
        if (!same(whole, screensComment(screens))) j(`not exactly the job in test/workflows.ts: ${JSON.stringify(whole)}`);
        continue;
      }
      if (screens === "web") {
        // Exactly the jobs written above: no part can be left out, skipped or fail, and the check pass.
        if (!same(whole, BROWSER_JOBS[name])) j(`not exactly the job in test/workflows.ts: ${JSON.stringify(whole)}`);
        continue;
      }
      if (screens === "ios" && name === IOS_JOB) {
        // The one job here that waits for others: exactly the one written above, so that neither of the two can fail, be cancelled or be skipped and the check pass.
        if (!same(whole, IOS_JOBS[IOS_JOB])) j(`not exactly the job in test/workflows.ts: ${JSON.stringify(whole)}`);
        continue;
      }
      if (screens === "ios" && name === CHANGES_JOB) {
        // Exactly the job written above: as the one of checks.yml, with the one list of the steps that test the checks.
        if (!same(whole, IOS_CHANGES_JOB)) j(`not exactly the job in test/workflows.ts: ${JSON.stringify(whole)}`);
        continue;
      }
      let job = whole;
      if (screens === "ios" && name === IOS_BUILDS_JOB) {
        // It waits for the changes job and nothing else; the rest of the job is looked at below as a job that waits for none.
        const { needs, ...rest } = job;
        if (needs !== CHANGES_JOB) j(`does not wait for the ${CHANGES_JOB} job, and only for it`);
        job = rest;
      }
      if (required !== undefined && name === CHANGES_JOB) {
        // Exactly the job written above: one action, GitHub's checkout, then the script, with the lists of this file.
        if (!same(job, changesJob(checkPaths))) j(`not exactly the job in test/workflows.ts: ${JSON.stringify(job)}`);
        continue;
      }
      if (required !== undefined && name in TYPESCRIPT_JOBS) {
        // Exactly the two jobs written above: no part can be left out, fail, be cancelled or be skipped and the check pass. Both are held to what is asked of a required check.
        for (const x of requiredCheckProblems(TYPESCRIPT_JOB, whole, TYPESCRIPT_JOBS[name]!.needs)) j(x);
        if (!same(whole, TYPESCRIPT_JOBS[name])) j(`not exactly the job in test/workflows.ts: ${JSON.stringify(whole)}`);
        continue;
      }
      if (required !== undefined) {
        // How the check depends on the changes job is looked at here; the rest of the job, below, as it was before that job.
        for (const x of requiredCheckProblems(name, job)) j(x);
        const { needs: _needs, if: _if, ...rest } = job;
        job = { ...rest, ...(Array.isArray(job.steps) ? { steps: job.steps.slice(1) } : {}) };
      }
      // A job's name is the name its check reports: none where main requires the checks by id.
      const wrongJob = extra(job, [...(required === undefined ? ["name"] : []), "runs-on", "timeout-minutes", "env", "steps"]);
      if (wrongJob.length) j(`keys not allowed: ${wrongJob.join(", ")}`);
      const runsOn = rules.runsOn ?? "ubuntu-24.04";
      if (job["runs-on"] !== runsOn) j(`runs-on is not ${runsOn}`);
      if (job.env !== undefined) j("an env");
      if (!Array.isArray(job.steps) || job.steps.length === 0) {
        j("no steps");
        continue;
      }
      let checksBb = false;
      for (const [i, s] of job.steps.entries()) {
        const sp = (x: string): number => j(`step ${i + 1}: ${x}`);
        if (!isMap(s)) {
          sp("not a map");
          continue;
        }
        // Two steps run only after a failure, and three only when the changes job does not say `false` (#1084), exactly the ones written above; every other step has no if, so none is skipped.
        if (name === IOS_TESTS_JOB && IOS_FAILURE_STEPS.some((x) => same(s, x))) continue;
        if (name === IOS_BUILDS_JOB && IOS_REVERSE_TEST_STEPS.some((x) => same(s, x))) continue;
        const wrongStep = extra(s, ["name", "uses", "with", "run", "working-directory", "id", "env"]);
        if (wrongStep.length) sp(`keys not allowed: ${wrongStep.join(", ")}`);
        // One step has an id and one an env (#825): the one that restores Gradle's caches, and the one that runs Gradle and is told whether they were restored.
        if (s.id !== undefined && !(s.id === GRADLE_CACHES_STEP && same(s.with, ANDROID_CACHES.gradleCaches))) sp("an id, on a step other than the one that restores Gradle's caches, or another id than the one in test/workflows.ts");
        if (s.env !== undefined && !(s.run === GRADLE_BUILD && same(s.env, GRADLE_STEP_ENV))) sp("an env, on a step other than the one that runs Gradle, or another env than the one in test/workflows.ts");
        if ((s.uses === undefined) === (s.run === undefined)) sp("not exactly one of uses and run");
        if (s["working-directory"] !== undefined && !["protocol", "worker", "studio", "web", "device-core", "android", "ios", "circuits"].includes(s["working-directory"] as string)) sp("a working directory other than protocol, worker, studio, web, device-core, android, ios, circuits");
        if (s.uses !== undefined) {
          const action = Object.keys(ACTIONS).find((a) => s.uses === uses(a));
          if (!action) sp(`an action not in the list: ${JSON.stringify(s.uses)}`);
          else if (action === "actions/upload-artifact" || action === "actions/download-artifact") {
            if (action !== "actions/upload-artifact" || screens === undefined || !same(s.with, screensArtifact(screens))) sp(`${action}, other than the upload of the screens in test/workflows.ts`);
          } else if (action in WITH) {
            if (!same(s.with, WITH[action])) sp(`${action} is not given exactly ${JSON.stringify(WITH[action])}`);
          } else {
            // A cache action: only in a job that has caches, and given exactly one of them.
            const caches = Object.values(CACHES_OF_JOB[name] ?? {});
            if (caches.length === 0) sp("restores a cache that is not this job's");
            else if (!caches.some((c) => same(s.with, c))) sp(`${action} is not given exactly one of ${JSON.stringify(caches)}`);
          }
        } else if (s.with !== undefined) sp("with but no uses");
        if (s.run !== undefined) {
          if (typeof s.run !== "string") sp("run is not one line");
          else {
            if (/\bpnpm@/.test(s.run) && s.run !== INSTALL_PNPM) sp(`pnpm is installed another way: ${s.run}`);
            if (s.run === CHECK_BB) checksBb = true;
          }
        }
      }
      if (f === "checks.yml" && name === DEVICE_CORE_JOB) {
        // Exactly the steps written above: every cargo that links Barretenberg runs in device-core/
        // (where .cargo/config.toml is read) with the library the script checked.
        if (!same(job, DEVICE_CORE_JOB_STEPS)) j(`not exactly the job in test/workflows.ts: ${JSON.stringify(job)}`);
      } else if (f === "checks.yml" && name === ANDROID_JOB) {
        // Exactly the steps written above: Gradle is the wrapper of android/, and Barretenberg, Zig
        // and the parameter files come from the scripts that check their SHA-256.
        if (!same(job, ANDROID_JOB_STEPS)) j(`not exactly the job in test/workflows.ts: ${JSON.stringify(job)}`);
      } else if (f === "checks-ios.yml" && name in IOS_JOBS) {
        // Exactly the steps written above, for the same reason: the one step that gets Barretenberg
        // and the CRS is ios/build-core.sh, which has each checked before cargo or Xcode uses it.
        if (!same(whole, IOS_JOBS[name])) j(`not exactly the job in test/workflows.ts: ${JSON.stringify(whole)}`);
      } else if (f === "checks-circuits.yml" && name === CIRCUITS_JOB) {
        // Exactly the steps written above: nargo, bb and circom each come from the script of circuits/
        // that checks its SHA-256, and the last step turns away a comparison without circom.
        if (!same(job, CIRCUITS_JOB_STEPS)) j(`not exactly the job in test/workflows.ts: ${JSON.stringify(job)}`);
      } else if (!checksBb) j("does not check bb's SHA-256");
    }
  }
  return problems;
}
