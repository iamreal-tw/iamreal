// Runs the card proof flow of the app, or one part of it (parts.ts), and says
// whether the parts together are the whole flow (#1034). Run from web/:
//
//   node --experimental-strip-types ../android/test/flow.ts [<part>]
//   IAMREAL_ANDROID_NO_RECORDS=1 node --experimental-strip-types ../android/test/flow.ts [<part>]
//   node --experimental-strip-types ../android/test/flow.ts --all-of <directory>
//
// With a part, that one; without, all of them one after the other, and then
// what --all-of does with what they left. A part that fails does not keep the
// next one from running: one run says what is wrong with each.
//
// Each part is web/test/app-backend.ts with a back end, a card and a proof
// log of its own, and card-proof.ts as its command; app-backend.ts has Go's
// iamreal-verify re-verify the proof log that part left, with exactly the
// part's records in it. What they need is at the top of card-proof.ts.
//
// --all-of reads the done.json files under <directory>, which card-proof.ts
// leaves only when it passed, and fails unless they are one of each part and
// every section of the flow is in them once. This is what makes the job
// android-flow of the workflow fail when a part is not there.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Done, NO_RECORD_PARTS, PARTS, plan, wrongWithAll } from "./parts.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const web = join(repo, "web");
const out = join(here, "..", "test-output");
const noRecords = process.env.IAMREAL_ANDROID_NO_RECORDS === "1";
const parts = noRecords ? NO_RECORD_PARTS : PARTS;
const env = {
  ...process.env,
  IAMREAL_CARD_PROOF_BUILD: process.env.IAMREAL_CARD_PROOF_BUILD ?? join(repo, "android/build/card-proof"),
  IAMREAL_SPARTAN_VERIFY: process.env.IAMREAL_SPARTAN_VERIFY ?? join(repo, "verifier/spartan-verify/target/release/spartan-verify"),
};

/** The command of a part, run in web/. */
const command = (part: number): string[] => {
  const kinds = plan(parts[part - 1]!).proofs.map((p) => p.kind).join(",") || "none";
  return ["--experimental-strip-types", "test/app-backend.ts", kinds, "--", "node", "--experimental-strip-types", "../android/test/card-proof.ts", String(part)];
};

function run(part: number): boolean {
  const sections = parts[part - 1]!;
  if (sections.length === 0) {
    console.error(`part ${part} has no sections that run without records`);
    return false;
  }
  console.log(`\n=== part ${part} of ${PARTS.length}: ${sections.join(", ")}`);
  const began = Date.now();
  const r = spawnSync("node", command(part), { cwd: web, env, stdio: "inherit" });
  console.log(`=== part ${part} of ${PARTS.length} ended with ${r.status ?? r.signal ?? r.error?.message} after ${Math.round((Date.now() - began) / 1000)} seconds`);
  return r.status === 0;
}

/** Whether the results under `dir` are the whole flow's; prints what is wrong. */
function allOf(dir: string): boolean {
  const files = existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => /(^|\/)done\.json$/.test(f)).sort() : [];
  const done = files.map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Done);
  const wrong = wrongWithAll(done);
  for (const d of done) console.log(`part ${d.part}: ${d.sections.join(", ")}; asked for the card after the submission's answer, in ms: ${d.asked.map((a) => `${a.proof} ${a.ms}`).join(", ") || "no card proof"}`);
  // Once in a run is the emulator; more than that is said, as one run of the whole flow would (#898). It does not fail the flow.
  const lost = done.reduce((n, d) => n + d.lostWindows, 0);
  if (lost > 1) console.log(`warning: the system gave up the app's window ${lost} times in all the parts (#898): the computer is too busy for the emulator, or something new is wrong with how the app draws`);
  for (const w of wrong) console.log(`FAIL   ${w}`);
  console.log(wrong.length === 0 ? `all ${PARTS.length} parts passed, and they are the whole flow` : "the parts are not the whole flow");
  return wrong.length === 0;
}

const args = process.argv.slice(2);
if (args.length === 2 && args[0] === "--all-of") process.exit(allOf(args[1]!) ? 0 : 1);
if (args.length > 1 || (args.length === 1 && !PARTS.some((_, i) => String(i + 1) === args[0]))) {
  console.error(`usage: flow.ts [<part, 1 to ${PARTS.length}>], or flow.ts --all-of <directory>`);
  process.exit(2);
}
if (args.length === 1) process.exit(run(Number(args[0])) ? 0 : 1);
if (noRecords) {
  const passed = parts.flatMap((sections, index) => sections.length === 0 ? [] : [run(index + 1)]);
  process.exit(passed.every(Boolean) ? 0 : 1);
}

// All of them. The parts of a run before are not this one's; what else is in test-output/ stays.
for (const d of existsSync(out) ? readdirSync(out) : []) if (/^part-\d+$/.test(d)) rmSync(join(out, d), { recursive: true });
const passed = PARTS.map((_, i) => run(i + 1));
const whole = allOf(out);
console.log(`\n${passed.map((ok, i) => `part ${i + 1}: ${ok ? "passed" : "FAILED"}`).join("\n")}`);
process.exit(whole && passed.every(Boolean) ? 0 : 1);
