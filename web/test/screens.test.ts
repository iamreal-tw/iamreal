// The list of screens (design/screens/README.md) against what takes them
// (screens.ts) and what git keeps: that each is taken when its turn comes is
// checked by the command itself, which fails on a file it did not write.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SCREENS_DIR, checkScreens, listed } from "./screen-list.ts";
import { CARD_PROOF, PAGE_FILES, readArgs } from "./screens.ts";

const filesOf = (group: string | null): string[] => listed().filter((l) => l.group === group).map((l) => l.file).sort();

test("the screenshot tables list each screen once", () => {
  const files = listed().map((l) => l.file);
  assert.ok(files.length > 100);
  assert.deepEqual(files.filter((f, i) => files.indexOf(f) !== i), []);
});

test("the index links to the Studio table and only that table lists Studio screens", () => {
  const index = readFileSync(join(SCREENS_DIR, "README.md"), "utf8");
  assert.match(index, /\[設計師後台截圖清單\]\(studio\.md\)/);
  const studio = readFileSync(join(SCREENS_DIR, "studio.md"), "utf8");
  assert.ok(filesOf("studio").includes("studio-login-phone.png"));
  for (const { file, group } of listed()) {
    assert.equal(index.includes(file), group !== "studio", file);
    assert.equal(studio.includes(file), group === "studio", file);
  }
});

test("a split inventory cannot hide missing, duplicate or misplaced screens", () => {
  const home = "| `home-phone.png` | / | 實作版 |";
  const login = "| `studio-login-phone.png` | login | 實作版 |";
  assert.throws(() => listed(home, ""), /studio.md/);
  assert.throws(() => listed(home, login + "\n" + login), /studio-login-phone.png/);
  assert.throws(() => listed(home, home), /home-phone.png/);
  assert.throws(() => listed(login, login), /studio-login-phone.png/);
  assert.throws(() => listed(home, login.replace("實作版", "實作版（iOS）")), /studio-login-phone.png/);
  assert.throws(() => listed(home, login + "\n" + login.replace("login-phone", "INVALID")), /studio.md/);
});

test("the pages and the steps of the web card proof the README lists are the ones screens.ts takes", () => {
  assert.deepEqual([...PAGE_FILES].sort(), filesOf("pages"));
  assert.deepEqual(Object.keys(CARD_PROOF).sort(), filesOf("card-proof"));
});

test("the Studio browser test names each missing screenshot, even when there are extra files", () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-screens-"));
  try {
    const missing = ["studio-work-1440.png", "studio-details-1440.png"];
    const files = filesOf("studio");
    for (const file of [...files, "extra.png"]) {
      if (!missing.includes(file)) writeFileSync(join(dir, file), "");
    }
    assert.throws(() => checkScreens("studio", dir), { message: `studio did not take ${missing.join(", ")}` });
    for (const file of missing) writeFileSync(join(dir, file), "");
    checkScreens("studio", dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the screens of the apps the README lists are named in the tests that take them", () => {
  // The Android test is card-proof.ts, its sections and what they share.
  const android = join(SCREENS_DIR, "..", "..", "android", "test");
  const androidFiles = ["card-proof.ts", ...["sections", "tools"].flatMap((d) => readdirSync(join(android, d)).filter((f) => f.endsWith(".ts")).map((f) => join(d, f)))].map((f) => `android/test/${f}`);
  for (const [group, source, files] of [["ios", "ios/Tests/ScreensTests.swift", ["ios/Tests/ScreensTests.swift"]], ["android", "android/test/card-proof.ts", androidFiles]] as const) {
    const text = files.map((f) => readFileSync(join(SCREENS_DIR, "..", "..", f), "utf8")).join("\n");
    const named = (file: string): boolean => [file, file.slice(0, -".png".length), file.slice(0, -"-phone.png".length)].some((n) => text.includes(JSON.stringify(n)));
    assert.deepEqual(filesOf(group).filter((f) => !named(f)), [], source);
  }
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
