// The builds of the apps in the stores and which of them checks-old-apps.yml
// runs against the back end of the commit under test (.github/old-apps/, #1771).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseStoreBuilds, planOf, recordOf, withRecord, type StoreBuild } from "../../.github/old-apps/store-builds.ts";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);
const bound = (android: number, ios: number, from = "2027-03-01") => ({ android: { build: android, from }, ios: { build: ios, from } });
const DAY_BEFORE = Date.parse("2027-02-28T15:59:59Z"); // 2027-02-28 23:59:59 in Taiwan
const DAY_OF = Date.parse("2027-02-28T16:00:00Z"); // 2027-03-01 00:00 in Taiwan

test("the file in the repository is a list of store builds", () => {
  const text = readFileSync(join(import.meta.dirname, "..", "..", ".github", "old-apps", "store-builds.json"), "utf8");
  assert.doesNotThrow(() => parseStoreBuilds(JSON.parse(text)));
});

test("a store build is a platform, a build number, a whole commit and the upload's run", () => {
  assert.deepEqual(parseStoreBuilds([{ platform: "ios", build: 9, commit: A, run: 123 }]), [{ platform: "ios", build: 9, commit: A, run: 123 }]);
  assert.deepEqual(parseStoreBuilds([]), []);
  const bad: unknown[] = [
    {},
    [{ platform: "web", build: 9, commit: A, run: 1 }],
    [{ platform: "ios", build: 0, commit: A, run: 1 }],
    [{ platform: "ios", build: 9.5, commit: A, run: 1 }],
    [{ platform: "ios", build: 2_100_000_001, commit: A, run: 1 }],
    [{ platform: "ios", build: 9, commit: "abc1234", run: 1 }],
    [{ platform: "ios", build: 9, commit: A.toUpperCase(), run: 1 }],
    [{ platform: "ios", build: 9, commit: A }],
    [{ platform: "ios", build: 9, commit: A, run: 1, note: "x" }],
    [{ platform: "ios", build: 9, commit: A, run: 1 }, { platform: "ios", build: 9, commit: B, run: 2 }],
  ];
  for (const b of bad) assert.throws(() => parseStoreBuilds(b), Error, JSON.stringify(b));
});

test("a build the minimum app version still lets through is run; one it stops is not", () => {
  const builds: StoreBuild[] = [
    { platform: "android", build: 11, commit: A, run: 1 },
    { platform: "android", build: 12, commit: B, run: 2 },
    { platform: "ios", build: 8, commit: C, run: 3 },
  ];
  // Every build at or above the bound: all run.
  assert.deepEqual(planOf(builds, bound(11, 8), DAY_OF), {
    android: [{ build: 11, commit: A }, { build: 12, commit: B }],
    ios: [{ build: 8, commit: C }],
    stopped: [],
  });
  // Below the bound, before its date (ok_until): still run, the app goes on.
  assert.deepEqual(planOf(builds, bound(12, 9), DAY_BEFORE), {
    android: [{ build: 11, commit: A }, { build: 12, commit: B }],
    ios: [{ build: 8, commit: C }],
    stopped: [],
  });
  // From the date on: the app stops and asks for an update, so the job expects that and does not run it.
  assert.deepEqual(planOf(builds, bound(12, 9), DAY_OF), {
    android: [{ build: 12, commit: B }],
    ios: [],
    stopped: [builds[0], builds[2]],
  });
});

test("a commit given by hand runs on both platforms, whatever the file holds", () => {
  const builds: StoreBuild[] = [{ platform: "android", build: 11, commit: A, run: 1 }];
  assert.deepEqual(planOf(builds, bound(12, 9), DAY_OF, B), { android: [{ build: null, commit: B }], ios: [{ build: null, commit: B }], stopped: [] });
});

const run = (over: Record<string, unknown> = {}) => ({
  path: ".github/workflows/upload-ios.yml",
  event: "workflow_dispatch",
  head_branch: "main",
  status: "completed",
  conclusion: "success",
  run_number: 41,
  id: 49000000001,
  display_title: `upload-ios ${A}`,
  ...over,
});

test("an upload's run gives the store build: its platform, its run number and the commit in its title", () => {
  assert.deepEqual(recordOf(run()), { platform: "ios", build: 41, commit: A, run: 49000000001 });
  // Android's versionCode is the run number with the production app's offset, 0 (android-version.sh).
  assert.deepEqual(recordOf(run({ path: ".github/workflows/upload-android.yml", display_title: `upload-android ${B}` })), { platform: "android", build: 41, commit: B, run: 49000000001 });
});

test("a run that is not a finished production upload on main is no store build", () => {
  const bad = [
    run({ path: ".github/workflows/upload-ios-test.yml", display_title: `upload-ios-test ${A}` }),
    run({ conclusion: "failure" }),
    run({ status: "in_progress", conclusion: null }),
    run({ head_branch: "feature" }),
    run({ event: "push" }),
    run({ display_title: "upload-ios" }), // before the title carried the commit
    run({ display_title: `upload-android ${A}` }),
  ];
  for (const r of bad) assert.throws(() => recordOf(r), Error, JSON.stringify(r));
});

test("a new record is added, or replaces the platform's records", () => {
  const list: StoreBuild[] = [
    { platform: "android", build: 11, commit: A, run: 1 },
    { platform: "ios", build: 8, commit: C, run: 3 },
  ];
  const next: StoreBuild = { platform: "android", build: 12, commit: B, run: 2 };
  assert.deepEqual(withRecord(list, next, false), [...list, next]);
  assert.deepEqual(withRecord(list, next, true), [list[1], next]);
  assert.throws(() => withRecord(list, { ...next, build: 11 }, false), /already/);
});
