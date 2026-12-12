import { replayVectors } from "../tests/lib/replay.mjs";

const count = await replayVectors(new URL("./main1.jsonl.gz", import.meta.url));
console.log(`Replayed ${count} card proof vectors from main1`);
