// The Android app of an older commit, and its own test, against the back end
// of this checkout (#1771, README.md). Run from web/ of this checkout:
//
//   node --experimental-strip-types ../.github/old-apps/android.ts <old checkout>
//
// The old checkout has its fake app built (android/app/build/outputs/apk/fake/,
// as android-flow.yml builds it). This runs the part of its card proof flow
// (its android/test/parts.ts) that has the first card proof in it,
// firstProof, with its own card-proof.ts, which knows that app's screens and
// words. The back end, the card, the CRLs and the re-verification of the
// proof log are this checkout's web/test/app-backend.ts, which writes
// backend.json here: the old test reads it from its own web/test-output/app/,
// which is made a link to this one's. The kinds of the records the part
// leaves are the old part's (its parts.ts, plan).
//
// What the two sides share is backend.json and HTTP. app-backend.ts keeps
// both as old tests read them (its header). Of the old commit, this reads
// parts.ts's PARTS and plan and the section firstProof, and runs card-proof.ts
// with a part's number: those files say so too.
//
// Needs what android-flow.yml's part gives a part: IAMREAL_SKIP_BUILD,
// IAMREAL_CARD_PROOF_BUILD (this checkout's verifying keys), IAMREAL_OLD_CARD_PROOF_BUILD
// (the old checkout's, for a circuit this one no longer builds), IAMREAL_SPARTAN_VERIFY,
// IAMREAL_CRL_ROOT, IAMREAL_VERIFY, ANDROID_HOME and a running emulator.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";

const SECTION = "firstProof";

const old = process.argv[2];
if (process.argv.length !== 3 || old === undefined) {
  console.error("usage: android.ts <old checkout>");
  process.exit(2);
}
const oldRoot = resolve(old);
const web = resolve(import.meta.dirname, "..", "..", "web");
const cardProof = join(oldRoot, "android", "test", "card-proof.ts");
if (!existsSync(cardProof)) throw new Error(`no android/test/card-proof.ts in ${oldRoot}`);

interface OldParts {
  readonly PARTS: readonly (readonly string[])[];
  readonly plan: (sections: readonly string[]) => { readonly proofs: readonly { readonly kind: string }[] };
}
const { PARTS, plan } = (await import(join(oldRoot, "android", "test", "parts.ts"))) as OldParts;
const index = PARTS.findIndex((sections) => sections.includes(SECTION));
if (index < 0) throw new Error(`no part of ${oldRoot}/android/test/parts.ts has ${SECTION}`);
const part = index + 1;
const kinds = plan(PARTS[index]!).proofs.map((p) => p.kind).join(",") || "none";

// The old test reads <old>/web/test-output/app/backend.json: that is this checkout's.
const here = join(web, "test-output", "app");
const there = join(oldRoot, "web", "test-output", "app");
mkdirSync(here, { recursive: true });
mkdirSync(join(oldRoot, "web", "test-output"), { recursive: true });
if (lstatSync(there, { throwIfNoEntry: false })) rmSync(there, { recursive: true, force: true });
symlinkSync(here, there);

console.log(`=== ${oldRoot}: part ${part} (${PARTS[index]!.join(", ")}), records ${kinds}, against the back end of ${resolve(web, "..")}`);
const r = spawnSync("node", ["--experimental-strip-types", "test/app-backend.ts", kinds, "--", "node", "--experimental-strip-types", cardProof, String(part)], { cwd: web, stdio: "inherit" });
console.log(`=== ended with ${r.status ?? r.signal ?? r.error?.message}`);
process.exit(r.status === 0 ? 0 : 1);
