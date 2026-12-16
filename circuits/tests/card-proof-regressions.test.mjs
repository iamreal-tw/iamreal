import { test } from "node:test";
import { replayVectors } from "./lib/replay.mjs";

test("the circom card proofs give the expected verdict on each standard answer", async (t) => {
  const count = await replayVectors(new URL("./vectors/card-proof.jsonl", import.meta.url));
  t.diagnostic(`Replayed ${count} card proof vectors`);
});
