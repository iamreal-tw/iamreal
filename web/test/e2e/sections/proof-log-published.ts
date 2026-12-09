// The proof log published and re-verified by iamreal-verify.

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { THREADS, EXAMPLE, out, check, SCOPE, repo } from "../tools/run.ts";
import { issuersDir, dayOf } from "../tools/cards.ts";
import { worker, verifyBin } from "../tools/server.ts";
import { tryRecordStep, shown } from "../tools/try-step.ts";
import { doneScreens } from "../tools/done.ts";

// 5. Snapshot and re-verification -----------------------------------------------

/** The kinds of the main card's records, in proof log order, as the screens expected them. */
const KINDS: [string, string][][] = [
  [[THREADS, "first"]],
  [[THREADS, "refresh"]],
  [[THREADS, "switch"]],
  [[EXAMPLE, "first"], [THREADS, "refresh"]],
  [[EXAMPLE, "refresh"], [THREADS, "switch"]],
  [[EXAMPLE, "withdraw"], [THREADS, "refresh"]],
  [[THREADS, "withdraw"]],
  [[EXAMPLE, "refresh"], [THREADS, "refresh"]],
  [[EXAMPLE, "refresh"], [THREADS, "switch"]],
  [[EXAMPLE, "refresh"], [THREADS, "refresh"]],
  [[EXAMPLE, "refresh"], [THREADS, "refresh"]],
  [[EXAMPLE, "refresh"], [THREADS, "switch"]],
  [[EXAMPLE, "refresh"], [THREADS, "switch"]],
];
await tryRecordStep("the proof log published, and iamreal-verify", async () => {
  // The Worker publishes the proof log when the date changes in Taiwan (the last log file and its hash list, the
  // card state file, a line of the fingerprint file): its alarm rang by itself after the clock moved to this
  // day, on which nothing was written yet. Run here once more, so that the publication of this day is done
  // whether or not that alarm has rung already.
  await worker.proofLog.runAlarm();
  // A copy of everything the Worker wrote to its bucket, which is what the data domain serves: iamreal-verify
  // reads it as it does by default (-data), with the real proofs, and rebuilds the CRL archive from its CRLs.
  const data = join(out, "data");
  for (const f of await worker.files()) {
    mkdirSync(dirname(join(data, f.key)), { recursive: true });
    writeFileSync(join(data, f.key), f.bytes);
  }
  check(doneScreens === KINDS.length, `the screens showed ${doneScreens} card proofs done`);
  const spartanVerify = process.env.IAMREAL_SPARTAN_VERIFY ?? join(repo, "verifier", "spartan-verify", "target", "release", "spartan-verify");
  const keys = process.env.IAMREAL_SPARTAN_KEY_DIR;
  if (!keys) throw new Error("set IAMREAL_SPARTAN_KEY_DIR to the rebuilt verifier keys");
  const v = JSON.parse(execFileSync(verifyBin, ["-spartan-verify", spartanVerify, "-vk-dir", keys, "-proof-log", "test", "-json", "-test-issuers", issuersDir, "-data", data], { stdio: ["ignore", "pipe", "pipe"] }).toString());
  writeFileSync(join(out, "verify.json"), JSON.stringify(v, null, 2));
  const kinds = v.results.map((r: { valid: boolean; kinds?: { platform: string; kind: string }[] }) => (r.valid ? r.kinds!.map((k) => [k.platform, k.kind]) : null));
  check(v.valid === true && v.results.every((r: { valid: boolean }) => r.valid) && JSON.stringify(kinds) === JSON.stringify(KINDS), `iamreal-verify: valid, every record valid, the kinds the screens showed: ${JSON.stringify(kinds)}`);
  const scope = v.state.find((s: { scope_string: string }) => s.scope_string === SCOPE);
  const cards = scope?.cards ?? [];
  check(
    cards.length === 1 &&
      JSON.stringify(cards[0].accounts) === JSON.stringify([{ platform: EXAMPLE, username: "a-b" }, { platform: THREADS, username: "frank" }]) &&
      cards[0].last_card_proof === dayOf(7),
    `one card, its list the one the steps after the submission showed last, last card proof ${dayOf(7)}: ${JSON.stringify(cards)}`,
  );
  check(shown.every((s) => s === shortId(cards[0]?.scoped_id ?? "")), `the short ID on the screens is the card's: ${shortId(cards[0]?.scoped_id ?? "")}`);
});
