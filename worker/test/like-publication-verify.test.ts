// The published like logs, counted again by Go (#799, #796): fake cards like
// two faces, one of them more than a file holds, over several dates; the
// back end publishes the like logs while more likes come in; then
// `iamreal-verify -likes`, as its README tells anyone to run it, reads what
// is in the bucket over HTTP, counts it again and compares its numbers with
// the like counts file the back end wrote.
//
// The likes carry placeholder proofs (the stand-in verifier here, the fake
// one of cmd/iamreal-verify's tests there); real ones are in
// likes-real.test.ts and the command's own tests. Everything else is each
// side's own.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { likeScopeOf } from "iamreal-protocol/like-scope.ts";
import { WORKER_DIR } from "./build.ts";
import { testIssuerSpki } from "./crls.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { GOOD_PROOF, circuitOf, freshProofLog, newCard, publishCrl, tw } from "./records.ts";

const FACES = ["blue-magpie", "leopard-cat"] as const;

let worker: TestWorker;
before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  const picture = await darkPicture();
  assert.equal(await worker.faces.setCategory("animals", "台灣的動物", 1, []), "done");
  for (const code of FACES) assert.equal((await worker.faces.list({ code, name: code, credit: "以 AI 繪製", creditUrl: "", ink: "light", shade: true, licence: "repository", political: false }, ["animals"], picture)).listed, true, code);
});
after(() => worker.close());

// Without go this is skipped on a developer's machine; where it must run, a missing go is a failure, as in publication-verify.test.ts.
const hasGo = spawnSync("go", ["version"]).status === 0;
const goRequired = Boolean(process.env.CI) || Boolean(process.env.IAMREAL_BB);

describe("the like logs the back end published, counted again by Go's iamreal-verify", { skip: !hasGo && !goRequired ? "go is not installed" : false }, () => {
  test("every like log is whole and in its order, and the like counts file is the one Go writes", async () => {
    assert.ok(hasGo, "go is not installed, and CI or IAMREAL_BB is set: this must run here");
    await freshProofLog(worker);
    let root = "";
    const noon = async (date: string, number: number): Promise<void> => {
      await worker.setClock(tw(date, "12:00:00"));
      root = await publishCrl(worker, { issuer: "G3", number, thisUpdate: new Date(tw(date, "05:00:00")), serials: [11, 12] });
    };
    let sent = 0;
    /** One like, from an address of its own, so that no limit by address is in the way. */
    const like = async (card: string, face: (typeof FACES)[number]): Promise<void> => {
      const body = { scope_string: likeScopeOf("test", face), scoped_id: card, challenge: await worker.issueChallenge(), issuer: "G3", smt_root: root, circuit: circuitOf("G3"), proof: GOOD_PROOF };
      const ip = `198.18.${sent >> 8}.${sent++ & 255}`;
      const res = await worker.fetch("/api/v1/likes", { method: "POST", body: JSON.stringify(body), headers: { "CF-Connecting-IP": ip } });
      assert.equal(res.status, 201, await res.text());
    };

    // 2026-11-20: 1,005 cards like the first face, so that its like log is two files.
    await noon("2026-11-20", 1);
    await worker.proofLog.holdAlarm(true);
    const cards = Array.from({ length: 1005 }, newCard);
    for (let i = 0; i < cards.length; i += 15) await Promise.all(cards.slice(i, i + 15).map((card) => like(card, "blue-magpie")));
    await like(cards[0]!, "leopard-cat");
    // 2026-12-19: three of them like it again, and two new cards like the second.
    await noon("2026-12-19", 2);
    for (const card of cards.slice(0, 3)) await like(card, "blue-magpie");
    await like(newCard(), "leopard-cat");
    await like(newCard(), "leopard-cat");

    // 2026-12-20: while the first file is being written, likes come in whose places are in it and in the second.
    await worker.setClock(tw("2026-12-20", "00:00:10"));
    const first = "likes/blue-magpie/0000000000000000.jsonl";
    await worker.proofLog.setBucketFault({ key: first, how: "put waits" });
    const publishing = worker.proofLog.runAlarm();
    // Once this file is in the bucket the publication of the like logs, the alarm's last work, is next.
    for (const until = Date.now() + 20_000; Date.now() < until && (await worker.files("summary/latest.jsonl")).length === 0; ) await new Promise((resolve) => setTimeout(resolve, 20));
    await new Promise((resolve) => setTimeout(resolve, 200));
    const sorted = [...cards].sort();
    // Cards that liked before, whose new lines would be right after their old ones: in the first file, and among the
    // last lines, which the second file holds and which are read only after these likes are kept.
    for (const card of [sorted[0]!, sorted[500]!, sorted.at(-4)!]) await like(card, "blue-magpie");
    for (let i = 0; i < 20; i++) await like(newCard(), "blue-magpie");
    assert.equal((await worker.files(first)).length, 0, "the publication is still writing the first file");
    await worker.proofLog.setBucketFault(null);
    await publishing;

    const files = await worker.files();
    assert.deepEqual(files.map((f) => f.key).filter((k) => k.startsWith("likes/")), ["likes/blue-magpie/0000000000000000.jsonl", "likes/blue-magpie/0000000000001000.jsonl", "likes/leopard-cat/0000000000000000.jsonl", "likes/likes.json"]);
    const counts = JSON.parse(new TextDecoder().decode(files.find((f) => f.key === "likes/likes.json")!.bytes)) as { date: string; faces: { likes: number; cards: number; recent: number }[] };
    assert.equal(counts.date, "2026-12-20");
    // 2026-11-20 is 30 days before 2026-12-20, so not one of its 30 dates: only the likes of 2026-12-19 are recent.
    assert.deepEqual(counts.faces.map((f) => [f.likes, f.cards, f.recent]), [[1008, 1005, 3], [3, 3, 2]]);

    mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
    const out = mkdtempSync(join(WORKER_DIR, "test-output", "likes-"));
    try {
      for (const f of files) {
        mkdirSync(dirname(join(out, "data", f.key)), { recursive: true });
        writeFileSync(join(out, "data", f.key), f.bytes);
      }
      mkdirSync(join(out, "issuers"));
      for (const issuer of ["G2", "G3"] as const) writeFileSync(join(out, "issuers", `issuer-${issuer}.der`), testIssuerSpki(issuer));
      const run = spawnSync("go", ["test", "-count=1", "-tags", "iamrealtest", "-run", "^TestWorkerLikes$", "./cmd/iamreal-verify"], { cwd: join(WORKER_DIR, ".."), env: { ...process.env, IAMREAL_WORKER_LIKES: out }, encoding: "utf8" });
      assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
      const said = readFileSync(join(out, "verify.txt"), "utf8");
      assert.equal(readFileSync(join(out, "verify.code"), "utf8"), "0", said);
      const counted = JSON.parse(readFileSync(join(out, "verify.json"), "utf8")) as { date: string; faces: { face: string; valid: boolean; likes: number; cards: number; recent: number; results: { valid: boolean }[] }[]; like_counts_file: string; compared: { same: boolean } };
      assert.equal(counted.date, "2026-12-20");
      assert.deepEqual(counted.faces.map((f) => [f.face, f.valid, f.likes, f.cards, f.recent, f.results.every((r) => r.valid)]), [["blue-magpie", true, 1008, 1005, 3, true], ["leopard-cat", true, 3, 3, 2, true]]);
      assert.equal(counted.compared.same, true);
      rmSync(out, { recursive: true, force: true });
    } catch (e) {
      throw new Error(`${e instanceof Error ? e.message : String(e)}\nThe copy of the bucket and what Go printed are kept in ${out}`, { cause: e });
    }
  });
});
