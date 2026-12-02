// The list of screens (design/screens/README.md) against what takes them
// (screens.ts) and what git keeps: that each is taken when its turn comes is
// checked by the command itself, which fails on a file it did not write.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ANDROID_RECORDS, CARD_PROOF, PAGES, SCREENS_DIR, listed, readArgs } from "./screens.ts";

const filesOf = (group: string | null): string[] => listed().filter((l) => l.group === group).map((l) => l.file).sort();

test("the README lists each screen once", () => {
  const files = listed().map((l) => l.file);
  assert.ok(files.length > 100);
  assert.deepEqual(files.filter((f, i) => files.indexOf(f) !== i), []);
});

test("the pages and the steps of the web card proof the README lists are the ones screens.ts takes", () => {
  assert.deepEqual(PAGES.flatMap((name) => [`${name}-desktop.png`, `${name}-phone.png`]).sort(), filesOf("pages"));
  assert.deepEqual(Object.keys(CARD_PROOF).sort(), filesOf("card-proof"));
});

test("the screens of the apps the README lists are named in the tests that take them", () => {
  for (const [group, source] of [["ios", "ios/Tests/ScreensTests.swift"], ["android", "android/test/card-proof.ts"]] as const) {
    const text = readFileSync(join(SCREENS_DIR, "..", "..", source), "utf8");
    const named = (file: string): boolean => [file, file.slice(0, -".png".length), file.slice(0, -"-phone.png".length)].some((n) => text.includes(JSON.stringify(n)));
    assert.deepEqual(filesOf(group).filter((f) => !named(f)), [], source);
  }
});

test("the Android card proof test is run with the records android/README.md gives", () => {
  assert.ok(readFileSync(join(SCREENS_DIR, "..", "..", "android", "README.md"), "utf8").includes(`\n  ${ANDROID_RECORDS} -- node --experimental-strip-types ../android/test/card-proof.ts\n`));
});

test("git keeps the screens no workflow takes, and ignores the others", () => {
  const kept = listed().filter((l) => l.group === null || l.group === "android").map((l) => l.file).sort();
  const tracked = execFileSync("git", ["ls-files", "-z", "--", "*.png"], { cwd: SCREENS_DIR, encoding: "utf8" }).split("\0").filter((f) => f !== "");
  assert.deepEqual(tracked.sort(), kept, "a screen a workflow takes is not committed (design/screens/README.md)");
  const rules = readFileSync(join(SCREENS_DIR, ".gitignore"), "utf8").split("\n").filter((l) => l !== "" && !l.startsWith("#"));
  assert.deepEqual(rules, ["*.png", ...kept.map((f) => `!${f}`)]);
});

test("a version the README does not explain is not read as one it does", () => {
  assert.throws(() => listed("| `x-desktop.png` | a page | 草稿 |"), /x-desktop\.png has a version not known here: 草稿/);
});

test("the command's arguments: every group without one, `web` for the website's, in the order they are taken", () => {
  assert.deepEqual(readArgs([]), { groups: ["pages", "card-proof", "studio", "maintainer", "ios", "android"], out: SCREENS_DIR, lastRun: false });
  assert.deepEqual(readArgs(["web", "--last-run", "--out", "/x/y"]), { groups: ["pages", "card-proof", "studio", "maintainer"], out: "/x/y", lastRun: true });
  assert.deepEqual(readArgs(["ios", "pages"]).groups, ["pages", "ios"]);
  for (const args of [["home"], ["--out"], ["--fast"]]) assert.throws(() => readArgs(args), /pnpm screens \[web\|pages/);
});
