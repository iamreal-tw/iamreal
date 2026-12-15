// Screens stay on the run. Neither check can write to a pull request (#1601).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { jobsIn, readYaml, type Yaml } from "./workflows.ts";

for (const [file, job, artifact, path] of [
  ["checks-browser.yml", "browser", "screens-web", "${{ runner.temp }}/screens-web"],
  ["checks-ios.yml", "ios-tests", "screens-ios", "web/test-output/app/screens-ios"],
] as const) {
  const text = readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), "utf8");
  const jobs = jobsIn(text);
  test(`${file} uploads ${artifact} and fails if there are no screens`, () => {
    const steps = jobs[job]!.steps as { uses?: string; if?: string; with?: Record<string, string> }[];
    const uploads = steps.filter(step => step.uses?.startsWith("actions/upload-artifact@") && step.with?.name === artifact);
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0]!.if, undefined);
    assert.equal(uploads[0]!.with!.path, path);
    assert.equal(uploads[0]!.with!["if-no-files-found"], "error");
  });

  test(`${file} keeps the whole check read-only`, () => {
    assert.deepEqual((readYaml(text) as Record<string, Yaml>).permissions, { contents: "read" });
    for (const [name, job] of Object.entries(jobs)) {
      assert.doesNotMatch(name, /^comment-/);
      assert.equal(job.permissions, undefined);
    }
    assert.doesNotMatch(text, /gh (?:api|pr comment)|github\.token|\bsecrets\b/i);
  });
}
