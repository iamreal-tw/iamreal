// The CRLs' trees built in the Worker (src/worker-crl-tree.ts), with the wasm
// of `scripts/verifier-modules.ts`: the roots are those of the CRLs in
// crl/testdata/ and those the unmodified native `iamreal-crl-root` gives, the
// Container's (test/check-container.sh) or the one built on this computer.
// Runs only where IAMREAL_WORKER_VERIFIER is set.
//
// With IAMREAL_PUBLISHED_CRLS, a directory with files of the public archive
// (`<sha256>.crl`) and its index.jsonl, their roots are compared with the
// published ones too. That takes about a minute for both issuers' (docs/schedule.md).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { treeKeysOf } from "../scripts/deploy-build-checks.ts";
import { type TreeKeys, packTreeKeys } from "../src/crl.ts";
import { buildCrlTree } from "../src/crl-tree-wasm.ts";
import { type IssuerKey, MOICA_ISSUERS } from "../src/issuers.ts";
import { WORKER_DIR } from "./build.ts";
import { CRL_TESTDATA, makeCrl, testIssuers, testdataIssuer } from "./crls.ts";
import { CRL_ROOT_COMMAND, type TestWorker, startWorker } from "./harness.ts";

const containerUrl = process.env.IAMREAL_PROOF_CONTAINER_URL;
const published = process.env.IAMREAL_PUBLISHED_CRLS;
const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

interface Line { readonly sha256: string; readonly issuer: "G2" | "G3"; readonly root: string }
const linesOf = (jsonl: string): Line[] => jsonl.split("\n").filter(Boolean).map((line) => JSON.parse(line) as Line);

/** A Worker that builds its trees itself: nothing listens where its Container should be. */
const start = (issuers: readonly IssuerKey[]): Promise<TestWorker> =>
  startWorker({ verifierModules: true, issuers, crlTreeTimeoutMs: 240_000, proofContainerUrl: "http://127.0.0.1:9", settings: { CRL_TREE_BUILDER: "worker" } });
const indexOf = async (worker: TestWorker): Promise<Map<string, string>> =>
  new Map(linesOf(new TextDecoder().decode((await worker.files("crl/index.jsonl"))[0]!.bytes)).map((line) => [line.sha256, line.root]));

async function nativeRoot(keys: TreeKeys): Promise<string> {
  const body = packTreeKeys(keys);
  if (containerUrl) {
    const response = await fetch(new URL("/crl-tree", containerUrl), { method: "POST", body });
    assert.equal(response.status, 200);
    return hex(new Uint8Array(await response.arrayBuffer()));
  }
  const run = spawnSync(CRL_ROOT_COMMAND, { input: body });
  assert.equal(run.status, 0, `${CRL_ROOT_COMMAND}: ${run.error?.message ?? run.stderr}`);
  return hex(run.stdout);
}

describe("the CRLs' trees built in the Worker", { skip: !process.env.IAMREAL_WORKER_VERIFIER && "requires generated/verifier/ (scripts/verifier-modules.ts)" }, () => {
  test("the mirror publishes the roots of crl/testdata/, without the Container", async () => {
    const cases = (JSON.parse(readFileSync(join(CRL_TESTDATA, "expected.json"), "utf8")) as { name: string; usable: boolean; sha256: string; root: string }[]).filter((c) => c.usable);
    assert.ok(cases.length >= 10);
    const worker = await start([testdataIssuer(), testIssuers()[1]!]);
    try {
      worker.moica.serve("G3", makeCrl({ issuer: "G3", number: 1n, thisUpdate: new Date("2026-11-19T16:00:00Z"), serials: [] }));
      for (const c of cases) {
        worker.moica.serve("G2", readFileSync(join(CRL_TESTDATA, `${c.name}.crl`)));
        assert.equal((await worker.runSchedule()).outcome, "ok", worker.logLines().join("\n"));
      }
      const roots = await indexOf(worker);
      for (const c of cases) assert.equal(roots.get(c.sha256), c.root, c.name);
      // The live log says how long each tree took.
      const built = worker.logLines().filter((line) => line.includes('"event":"crl_index"')).map((line) => JSON.parse(line) as { tree_ms: unknown });
      assert.ok(built.length >= cases.length && built.every((line) => typeof line.tree_ms === "number"));
    } finally {
      await worker.close();
    }
  });

  test("random keys give the root the native builder gives", async () => {
    const module = new WebAssembly.Module(readFileSync(join(WORKER_DIR, "generated", "verifier", "crl_tree_step.wasm")));
    let made = 0;
    const random = (): Buffer => createHash("sha256").update(`crl-tree:${made++}`).digest();
    for (let i = 0; i < 60; i++) {
      const count = i < 6 ? i : 1 + random().readUInt32BE() % (i === 59 ? 3_000 : 200);
      const serials = new Map<bigint, bigint>();
      while (serials.size < count) {
        const bytes = random().subarray(0, 20);
        bytes[0]! &= 0x7f;
        // A third share their lowest 88 bits, so that all are in one subtree with long paths; another third are short.
        if (i % 3 === 1) bytes.fill(0xa5, 9);
        if (i % 3 === 2) bytes.fill(0, 0, 8);
        const serial = BigInt(`0x${hex(bytes)}`);
        serials.set(serial & ((1n << 127n) - 1n), serial);
      }
      const keys = treeKeysOf([...serials.values()]);
      assert.equal(hex(await buildCrlTree(module, keys, async () => {})), await nativeRoot(keys), `set ${i}, ${count} keys`);
    }
  });

  test("a build is left at the first pause that throws, and keys in another order are refused", async () => {
    const module = new WebAssembly.Module(readFileSync(join(WORKER_DIR, "generated", "verifier", "crl_tree_step.wasm")));
    const keys = treeKeysOf([1n, 2n, 3n]);
    let pauses = 0;
    await assert.rejects(buildCrlTree(module, keys, async () => { pauses++; throw new Error("late"); }), /late/);
    assert.equal(pauses, 1);
    const swapped = { count: 2, words: Uint32Array.from([...treeKeysOf([1n]).words, ...treeKeysOf([2n]).words]) };
    await assert.rejects(buildCrlTree(module, swapped, async () => {}), /not in the tree's order/);
  });

  test("the published CRLs of both issuers have their published roots, and the Worker answers other requests meanwhile", { skip: !published && "requires IAMREAL_PUBLISHED_CRLS" }, async () => {
    const lines = linesOf(readFileSync(join(published!, "index.jsonl"), "utf8")).filter((line) => existsSync(join(published!, `${line.sha256}.crl`)));
    assert.deepEqual(readdirSync(published!).filter((name) => name.endsWith(".crl")).length, 2);
    assert.deepEqual(lines.map((line) => line.issuer).sort(), ["G2", "G3"]);
    const worker = await start(MOICA_ISSUERS);
    try {
      for (const { issuer, sha256 } of lines) worker.moica.serve(issuer, readFileSync(join(published!, `${sha256}.crl`)));
      let running = true;
      const waits: number[] = [];
      const asking = (async () => {
        while (running) {
          const asked = performance.now();
          assert.equal((await worker.fetch("/api/v1/config")).status, 200);
          waits.push(performance.now() - asked);
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      })();
      const round = await worker.runSchedule().finally(() => { running = false; });
      await asking;
      assert.equal(round.outcome, "ok", worker.logLines().join("\n"));
      const roots = await indexOf(worker);
      for (const { issuer, sha256, root } of lines) assert.equal(roots.get(sha256), root, issuer);
      waits.sort((a, b) => a - b);
      console.log(JSON.stringify({ requests: waits.length, median_ms: Math.round(waits[waits.length >> 1]!), longest_ms: Math.round(waits.at(-1)!) }));
      for (const line of worker.logLines()) if (line.includes('"event":"crl_index"')) console.log(line);
      assert.ok(waits.length > 50, "requests were answered while the trees were built");
    } finally {
      await worker.close();
    }
  });
});
