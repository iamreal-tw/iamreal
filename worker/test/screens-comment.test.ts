// The line that comments on a pull request where its screens are (#859), run
// as a step runs it (bash -e) with gh replaced by a stand-in, which notes
// what it is asked and answers the comments there are with the IDs the test
// gives it. That the workflows hold exactly this line, and in which job, is
// checked by test/workflows.test.ts; GitHub's own answers are seen only there.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SCREENS_COMMENT_RUN } from "./workflows.ts";

/** Runs the line. `ids`: what the question for this job's own comments answers; `listing`: the exit status of that question. Returns the writes, an argument to a line. */
function comment(ids: string, listing = 0): { status: number | null; writes: string[][] } {
  const dir = mkdtempSync(join(tmpdir(), "screens-comment-"));
  try {
    writeFileSync(join(dir, "gh"), `#!/usr/bin/env bash\ncase "$*" in *--paginate*) printf '%s' "$IDS"; exit ${listing} ;; esac\nprintf '%s\\n' "$@" END >> "${dir}/writes"\n`);
    chmodSync(join(dir, "gh"), 0o755);
    const env = { PATH: `${dir}:${process.env.PATH ?? ""}`, IDS: ids, GITHUB_REPOSITORY: "iamreal-tw/iamreal", NUMBER: "7", MARK: "<!-- screens-web -->", BODY: "Screens: [screens-web](https://example.com/1#artifacts)" };
    const { status } = spawnSync("bash", ["-e", "-c", SCREENS_COMMENT_RUN], { cwd: dir, env });
    let text = "";
    try {
      text = readFileSync(join(dir, "writes"), "utf8");
    } catch {
      // Nothing was written.
    }
    return { status, writes: text.split("END\n").filter((w) => w !== "").map((w) => w.trimEnd().split("\n")) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const BODY = "body=<!-- screens-web --> Screens: [screens-web](https://example.com/1#artifacts)";

test("with no comment of this job on the pull request, one is added", () => {
  assert.deepEqual(comment(""), { status: 0, writes: [["api", "--silent", "repos/iamreal-tw/iamreal/issues/7/comments", "--raw-field", BODY]] });
});

test("with one there, it is changed in place; with two, the first", () => {
  const changed = { status: 0, writes: [["api", "--silent", "--method", "PATCH", "repos/iamreal-tw/iamreal/issues/comments/123", "--raw-field", BODY]] };
  assert.deepEqual(comment("123\n"), changed);
  assert.deepEqual(comment("123\n456\n"), changed);
});

test("when the comments cannot be read, nothing is written and the step fails", () => {
  const { status, writes } = comment("", 1);
  assert.notEqual(status, 0);
  assert.deepEqual(writes, []);
});
