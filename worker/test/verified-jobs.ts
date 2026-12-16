// Both CLI fixtures use the actual named steps of the called workflows.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jobsIn } from "./workflows.ts";

export function candidateSteps(file: string) {
  const declarations = jobsIn(readFileSync(new URL("../../.github/workflows/" + file, import.meta.url), "utf8"));
  return (name: string, evidence: readonly string[]) => {
    const id = Object.keys(declarations).find(key => name === key || name.startsWith(key + " ("));
    assert.ok(id, name);
    const steps = declarations[id]!.steps as { name?: string; if?: string }[];
    return steps.filter(s => !s.if?.includes("matrix.tests == 'test:ui:1'") || evidence.includes("release-wasm"))
      .flatMap(s => s.name ? [s.name] : []);
  };
}
