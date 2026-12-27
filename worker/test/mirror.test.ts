// The CRL mirror in the local workerd (test/harness.ts), seen from outside:
// the index and the files its rounds leave in the simulated R2 bucket, and
// what the proof log's Durable Object then knows of the archive. The CRLs are
// signed by the test's issuer keys (test/crls.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, describe, test } from "node:test";
import { type KnownCrl, formatIndex, newestCrls, readIndex } from "../src/crl-index.ts";
import { TOM256_SCALAR_MODULUS } from "iamreal-protocol/field.ts";
import { makeCrl } from "./crls.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { sha256Hex } from "./proofs.ts";
import { newCard, sub, submit } from "./records.ts";

interface Line {
  readonly issuer: string;
  readonly crl_number: string;
  readonly this_update: string;
  readonly next_update: string;
  readonly crl_date: string;
  readonly sha256: string;
  readonly root: string;
}

const INDEX = "crl/index.jsonl";
const nameOf = (crl: Uint8Array): string => `crl/${sha256Hex(crl)}.crl`;

/** The index in the bucket: its bytes as text, its lines, and when it was written. */
async function indexOf(worker: TestWorker): Promise<{ text: string; lines: Line[]; uploaded: number; cacheControl: string | undefined }> {
  const [file] = await worker.files(INDEX);
  assert.ok(file, "the bucket has crl/index.jsonl");
  const text = new TextDecoder().decode(file.bytes);
  assert.ok(text === "" || text.endsWith("\n"), "the index ends in LF");
  return { text, lines: text.split("\n").slice(0, -1).map((l) => JSON.parse(l) as Line), uploaded: file.uploaded.getTime(), cacheControl: file.cacheControl };
}

const lineOf = (lines: readonly Line[], crl: Uint8Array): Line | undefined => lines.find((l) => l.sha256 === sha256Hex(crl));
const indexed = (worker: TestWorker): string[] => worker.logLines().filter((l) => l.includes('"crl_index"'));

/** One round; it must end well. */
async function round(worker: TestWorker): Promise<void> {
  assert.equal((await worker.runSchedule()).outcome, "ok", worker.logLines().join("\n"));
}

// 2026-11-19 16:00 UTC is 2026-11-20 in Taiwan.
const THURSDAY = new Date("2026-11-19T15:59:59Z");
const FRIDAY = new Date("2026-11-19T16:00:00Z");
const vectors = JSON.parse(readFileSync(new URL("../../spec/vectors/poseidon7.json", import.meta.url), "utf8")) as {
  revocation_tree: { cases: { serials: string[]; root: string }[] };
};
const knownRoot = (...serials: string[]): string => vectors.revocation_tree.cases.find((c) => c.serials.join(",") === serials.join(","))!.root.slice(2);
const ROOT_OF_5 = knownRoot("0x5");

test("while a newer CRL's tree is being built, and when it cannot be, card proofs go on with the newest published CRL, until the new root is in the index or the published CRL is too old", async (t) => {
  let outage: "none" | "failed" | "disconnected" | "timeout" | "zero" | "short" | "long" | "bom" | "modulus" | "partial" = "none";
  const nextRoot = knownRoot("0x2", "0x4", "0x5");
  let building = (): void => {};
  const container = createServer(async (req, res) => {
    assert.equal(req.url, "/crl-tree");
    let size = 0;
    for await (const chunk of req) size += chunk.length;
    if (size === 0) return res.end(Buffer.alloc(32));
    if (size === 20) return res.end(Buffer.from(ROOT_OF_5, "hex"));
    if (outage === "disconnected") return res.destroy();
    if (outage === "failed") return res.writeHead(503).end();
    if (outage === "timeout") return building();
    if (outage === "partial") return void res.write(Buffer.from(nextRoot.slice(0, 32), "hex"));
    if (outage === "short") return res.end(Buffer.alloc(31));
    if (outage === "long") return res.end(Buffer.alloc(33));
    if (outage === "bom") return res.end(Buffer.from(`efbbbf${nextRoot}`, "hex"));
    if (outage === "modulus") return res.end(Buffer.from(TOM256_SCALAR_MODULUS.toString(16), "hex"));
    return res.end(outage === "zero" ? Buffer.alloc(32) : Buffer.from(nextRoot, "hex"));
  });
  await new Promise<void>((resolve) => container.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    container.closeAllConnections();
    return new Promise<void>((resolve) => container.close(() => resolve()));
  });
  const address = container.address();
  assert.ok(address && typeof address !== "string");
  const worker = await startWorker({ proofContainerUrl: `http://127.0.0.1:${address.port}`, crlTreeTimeoutMs: 1000 });
  t.after(() => worker.close());
  await worker.setClock(FRIDAY);
  await worker.setVerifier("stand-in");
  const g3Old = makeCrl({ issuer: "G3", number: 1n, thisUpdate: THURSDAY, serials: [5n] });
  const g3New = makeCrl({ issuer: "G3", number: 2n, thisUpdate: FRIDAY, serials: [2n, 4n, 5n] });
  worker.moica.serve("G2", makeCrl({ issuer: "G2", number: 1n, thisUpdate: FRIDAY }));
  worker.moica.serve("G3", g3Old);
  await round(worker);
  assert.equal(lineOf((await indexOf(worker)).lines, g3Old)?.root, ROOT_OF_5);
  assert.equal((await submit(worker, await sub(worker, newCard(), ROOT_OF_5, "threads:alice"))).status, 201);

  const historical = makeCrl({ issuer: "G3", number: 0n, thisUpdate: THURSDAY, serials: [2n, 4n, 5n] });
  await worker.putFile(nameOf(historical), historical);
  outage = "failed";
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal((await worker.runSchedule()).outcome, "exception");
    assert.equal(lineOf((await indexOf(worker)).lines, historical), undefined);
    assert.equal((await submit(worker, await sub(worker, newCard(), ROOT_OF_5, "threads:alice"))).status, 201);
  }
  await worker.deleteFile(nameOf(historical));
  await round(worker);
  assert.equal((await submit(worker, await sub(worker, newCard(), ROOT_OF_5, "threads:alice"))).status, 201);

  worker.moica.serve("G3", g3New);
  for (const failure of ["failed", "disconnected", "timeout", "zero", "short", "long", "bom", "modulus", "partial"] as const) {
    outage = failure;
    const logged = (await worker.logLinesSoFar()).length;
    const started = new Promise<void>((resolve) => (building = resolve));
    const running = worker.runSchedule();
    if (failure === "timeout") {
      // The tree is being built, and nothing has failed yet.
      await started;
      assert.equal((await submit(worker, await sub(worker, newCard(), ROOT_OF_5, "threads:alice"))).status, 201);
    }
    assert.equal((await running).outcome, "exception", failure);
    assert.ok((await worker.logLinesSoFar()).slice(logged).some((l) => l.includes('"crl_index"') && l.includes('"result":"failed"') && l.includes(sha256Hex(g3New))), `${failure}: the log names the CRL without a tree`);
    if (failure === "timeout" || failure === "partial") {
      assert.match(worker.logLines().join("\n"), /CRL tree build timed out/);
      await worker.proofLog.restart();
    }
    assert.ok((await worker.files("crl/")).some((f) => f.key === nameOf(g3New)), failure);
    assert.equal(lineOf((await indexOf(worker)).lines, g3New), undefined, failure);
    assert.equal((await submit(worker, await sub(worker, newCard(), ROOT_OF_5, "threads:alice"))).status, 201, failure);
    // The CRL without a tree gives no root to accept.
    assert.deepEqual(await submit(worker, await sub(worker, newCard(), nextRoot, "threads:alice")), { status: 400, body: { error: "root" } }, failure);
  }

  // The published CRL's own age still counts: 2026-11-23 in Taiwan is the fourth day after its date.
  await worker.setClock(new Date("2026-11-22T16:00:00Z"));
  assert.deepEqual(await submit(worker, await sub(worker, newCard(), ROOT_OF_5, "threads:alice")), { status: 503, body: { error: "crl_stale" } });

  outage = "none";
  await round(worker);
  assert.equal(lineOf((await indexOf(worker)).lines, g3New)?.root, nextRoot);
  assert.equal((await submit(worker, await sub(worker, newCard(), nextRoot, "threads:alice"))).status, 201);
});

test("once a CRL was the newest, its line going from the index does not bring the one before it back", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await worker.setClock(FRIDAY);
  await worker.setVerifier("stand-in");
  const older = makeCrl({ issuer: "G3", number: 1n, thisUpdate: FRIDAY, serials: [5n] });
  const newer = makeCrl({ issuer: "G3", number: 2n, thisUpdate: FRIDAY, serials: [2n, 4n, 5n] });
  const [olderRoot, newerRoot] = [ROOT_OF_5, knownRoot("0x2", "0x4", "0x5")];
  const answers = async (root: string): Promise<unknown> => submit(worker, await sub(worker, newCard(), root, "threads:alice"));
  worker.moica.serve("G2", makeCrl({ issuer: "G2", number: 1n, thisUpdate: FRIDAY }));
  for (const crl of [older, newer]) {
    worker.moica.serve("G3", crl);
    await round(worker);
  }

  worker.moica.serve("G3", older);
  await worker.deleteFile(nameOf(newer));
  await round(worker);
  const { lines } = await indexOf(worker);
  assert.ok(lineOf(lines, older) && !lineOf(lines, newer), "the index lists only the older CRL");
  for (const root of [olderRoot, newerRoot]) assert.deepEqual(await answers(root), { status: 503, body: { error: "crl_stale" } });

  worker.moica.serve("G3", newer);
  await round(worker);
  assert.equal(((await answers(newerRoot)) as { status: number }).status, 201);
});

test("a delayed round cannot replace the newest root after a same-number CRL is published", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await worker.setClock(FRIDAY);
  await worker.setVerifier("stand-in");
  const [older, newer] = [[5n], [2n, 4n, 5n]]
    .map((serials) => makeCrl({ issuer: "G3", number: 2n, thisUpdate: FRIDAY, serials }))
    .sort((a, b) => sha256Hex(a).localeCompare(sha256Hex(b)));
  worker.moica.serve("G2", makeCrl({ issuer: "G2", number: 1n, thisUpdate: FRIDAY }));
  worker.moica.serve("G3", older!);
  await round(worker);
  const oldRoot = lineOf((await indexOf(worker)).lines, older!)!.root;

  await worker.fetch("/__test/crl-listing", { method: "PUT", body: "hold" });
  const delayed = worker.runSchedule();
  try {
    const deadline = Date.now() + 10_000;
    while (await (await worker.fetch("/__test/crl-listing")).json() !== "held") {
      assert.ok(Date.now() < deadline, "the older round read its snapshot");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    worker.moica.serve("G3", newer!);
    await round(worker);
  } finally {
    await worker.fetch("/__test/crl-listing", { method: "PUT", body: "release" });
    assert.equal((await delayed).outcome, "ok");
  }
  const newRoot = lineOf((await indexOf(worker)).lines, newer!)!.root;
  assert.notEqual(newRoot, oldRoot);
  assert.deepEqual((await worker.newestCrls()).G3.map((crl) => crl.root), [newRoot, oldRoot]);
  const conflict = worker.logLines().find((line) => line.includes('"event":"crl_number_conflict"'));
  assert.ok(conflict);
  assert.deepEqual(JSON.parse(conflict), {
    event: "crl_number_conflict", issuer: "G3", crl_number: "2",
    sha256: sha256Hex(newer!), conflicting_sha256: [sha256Hex(older!)],
  });

  await worker.proofLog.restart();
  await worker.setClock(new Date(FRIDAY.getTime() + 3 * 60_000));
  assert.deepEqual(await submit(worker, await sub(worker, newCard(), oldRoot, "threads:alice")), {
    status: 400, body: { error: "root" },
  });
  assert.equal((await submit(worker, await sub(worker, newCard(), newRoot, "threads:alice"))).status, 201);
});

test("shared CRL order vectors select the same newest two roots as the Go index", () => {
  const vector = JSON.parse(readFileSync(new URL("../../spec/vectors/crl-index-order.json", import.meta.url), "utf8")) as {
    index_lines: string[];
    sorted_sha256: string[];
    newest_roots: Record<"G2" | "G3", string[]>;
  };
  const lines = readIndex(vector.index_lines.join("\n") + "\n");
  assert.deepEqual(readIndex(formatIndex(lines)).map((line) => line.sha256), vector.sorted_sha256);
  const newest = newestCrls(lines);
  for (const issuer of ["G2", "G3"] as const) {
    assert.deepEqual(newest[issuer].map((line) => line.root), vector.newest_roots[issuer], issuer);
  }
});

describe("a round of the mirror writes the archive and its index", () => {
  let worker: TestWorker;
  before(async () => {
    worker = await startWorker();
  });
  after(() => worker.close());

  const G2_A = makeCrl({ issuer: "G2", number: 2026111901n, thisUpdate: THURSDAY });
  const G3_A = makeCrl({ issuer: "G3", number: 2026111901n, thisUpdate: THURSDAY, serials: [5n] });
  const G3_B = makeCrl({ issuer: "G3", number: 2026112001n, thisUpdate: FRIDAY, serials: [5n, 6n] });
  const HTML = new TextEncoder().encode("<!doctype html><title>Service unavailable</title>");

  test("each CRL is stored and gets one line: who signed it, its number, its times, its date in Taiwan, its SHA-256 and its root", async () => {
    worker.moica.serve("G2", G2_A);
    worker.moica.serve("G3", G3_A);
    await round(worker);

    const { text, lines } = await indexOf(worker);
    assert.equal(
      text,
      `{"issuer":"G2","crl_number":"2026111901","this_update":"2026-11-19T15:59:59Z","next_update":"2026-11-21T03:59:59Z","crl_date":"2026-11-19","sha256":"${sha256Hex(G2_A)}","root":"${"0".repeat(64)}"}\n` +
        `{"issuer":"G3","crl_number":"2026111901","this_update":"2026-11-19T15:59:59Z","next_update":"2026-11-21T03:59:59Z","crl_date":"2026-11-19","sha256":"${sha256Hex(G3_A)}","root":"${ROOT_OF_5}"}\n`,
    );
    assert.equal(lines.length, 2);
    assert.deepEqual((await worker.files("crl/")).map((f) => f.key), [nameOf(G2_A), nameOf(G3_A), INDEX].sort());
  });

  test("every object says how long it may be cached: a CRL file a year, the index a minute", async () => {
    for (const f of await worker.files("crl/")) assert.equal(f.cacheControl, f.key === INDEX ? "public, max-age=60" : "public, max-age=31536000, immutable", f.key);
    assert.equal((await worker.files("crl/")).length, 3);
  });

  test("the same CRLs again: nothing is stored again, no tree is built, and the index is not written again", async () => {
    const before = await worker.files("crl/");
    const builtBefore = indexed(worker).length;
    assert.equal(builtBefore, 2);
    await new Promise((resolve) => setTimeout(resolve, 20)); // so that a rewritten object would have a later time

    await round(worker);

    assert.deepEqual((await worker.files("crl/")).map((f) => [f.key, f.uploaded.getTime()]), before.map((f) => [f.key, f.uploaded.getTime()]));
    assert.equal(indexed(worker).length, builtBefore);
  });

  test("a new CRL: the index gains its line, in the order of the spec, and the earlier lines stay", async () => {
    const before = await indexOf(worker);
    worker.moica.serve("G3", G3_B);
    await round(worker);

    const { text, lines } = await indexOf(worker);
    assert.deepEqual(lines.map((l) => [l.issuer, l.crl_number]), [["G2", "2026111901"], ["G3", "2026111901"], ["G3", "2026112001"]]);
    assert.ok(text.startsWith(before.text));
    assert.equal(lineOf(lines, G3_B)?.crl_date, "2026-11-20");
    assert.match(lineOf(lines, G3_B)!.root, /^[0-9a-f]{64}$/);
    assert.notEqual(lineOf(lines, G3_B)!.root, ROOT_OF_5);
  });

  test("a file that is not a CRL is stored too, and listed as not usable", async () => {
    worker.moica.serve("G2", HTML);
    await round(worker);

    const { lines } = await indexOf(worker);
    assert.deepEqual(lineOf(lines, HTML), { issuer: "-", crl_number: "-", this_update: "-", next_update: "-", crl_date: "-", sha256: sha256Hex(HTML), root: "-not_usable_der" });
    // `-` sorts before G2 and G3.
    assert.equal(lines[0]!.sha256, sha256Hex(HTML));
    assert.equal(lines.length, 4);
    assert.ok((await worker.files("crl/")).some((f) => f.key === nameOf(HTML)));
  });

  test("a CRL signed by a key that is not an issuer key, and one whose bytes were changed, are not usable", async () => {
    // The G2 test key's CRL with one byte of a serial number changed: the signature no longer verifies.
    const changed = makeCrl({ issuer: "G2", number: 3n, thisUpdate: FRIDAY, serials: [0x1234n] });
    const at = changed.findIndex((b, i) => b === 0x12 && changed[i + 1] === 0x34);
    changed[at] = 0x13;
    worker.moica.serve("G2", changed);
    await round(worker);

    const line = lineOf((await indexOf(worker)).lines, changed);
    assert.deepEqual([line?.issuer, line?.crl_number, line?.root], ["-", "3", "-not_usable_signature"]);
  });
});

describe("a round that broke off is made good by the next", () => {
  const G2_A = makeCrl({ issuer: "G2", number: 11n, thisUpdate: THURSDAY, serials: [1n, 2n, 3n] });
  const G3_A = makeCrl({ issuer: "G3", number: 11n, thisUpdate: THURSDAY, serials: [4n] });
  const G3_B = makeCrl({ issuer: "G3", number: 12n, thisUpdate: FRIDAY, serials: [4n, 5n] });

  let worker: TestWorker;
  let whole: string;
  before(async () => {
    worker = await startWorker();
    worker.moica.serve("G2", G2_A);
    worker.moica.serve("G3", G3_A);
    await round(worker);
    worker.moica.serve("G3", G3_B);
    await round(worker);
    whole = (await indexOf(worker)).text;
    assert.equal(whole.split("\n").length - 1, 3);
  });
  after(() => worker.close());

  test("a file stored without its line (the round ended before the index was written) gets its line, even when MOICA no longer serves it", async () => {
    // As the bucket was after G3_B was stored and before its line was written; and MOICA has moved on to a CRL the archive has.
    await worker.putFile(INDEX, whole.split("\n").filter((l) => !l.includes(sha256Hex(G3_B))).join("\n"));
    worker.moica.serve("G3", G3_A);
    await round(worker);
    assert.equal((await indexOf(worker)).text, whole);
  });

  test("no index at all: it is built again from the files", async () => {
    await worker.deleteFile(INDEX);
    await round(worker);
    const index = await indexOf(worker);
    assert.equal(index.text, whole);
    assert.equal(index.cacheControl, "public, max-age=60");
  });

  for (const [what, broken] of [
    ["cut off in the middle of a line", (index: string) => index.slice(0, index.indexOf("\n") + 60)],
    ["with a line that is not as the spec writes it", (index: string) => index.replace('"root":"', '"root": "')],
    ["with a line twice", (index: string) => index + index.slice(0, index.indexOf("\n") + 1)],
    ["with a line of a file the archive does not have", (index: string) => `{"issuer":"-","crl_number":"-","this_update":"-","next_update":"-","crl_date":"-","sha256":"${"0".repeat(64)}","root":"-not_usable_der"}\n${index}`],
    ["that is not text", () => "\u0000�\u0001"],
  ] as const) {
    test(`an index ${what} is replaced by a whole one`, async () => {
      const bad = broken(whole);
      assert.notEqual(bad, whole);
      await worker.putFile(INDEX, bad);
      await round(worker);
      assert.equal((await indexOf(worker)).text, whole);
    });
  }

  test("the proof log's object is told again in every round, so one that missed a round catches up", async () => {
    assert.deepEqual((await worker.newestCrls()).G3.map((c) => c.crlNumber), ["12", "11"]);
  });
});

describe("the proof log's Durable Object keeps the two newest usable CRLs of each issuer key", () => {
  let worker: TestWorker;
  before(async () => {
    worker = await startWorker();
  });
  after(() => worker.close());

  const g3 = (number: bigint, thisUpdate: Date, serials: bigint[]): Uint8Array => makeCrl({ issuer: "G3", number, thisUpdate, serials });
  const G3_5 = g3(5n, new Date("2026-11-17T16:00:00Z"), [5n]);
  const G3_7 = g3(7n, new Date("2026-11-19T16:00:00Z"), [5n, 7n]);
  const G3_6 = g3(6n, new Date("2026-11-18T16:00:00Z"), [5n, 6n]);
  // Two different serial numbers with the same lowest 127 bits: signed by G3, and not usable.
  const G3_99 = g3(99n, new Date("2026-11-20T16:00:00Z"), [5n, (1n << 130n) + 5n]);
  const G2_3 = makeCrl({ issuer: "G2", number: 3n, thisUpdate: new Date("2026-11-19T16:00:00Z") });

  const rootOf = async (crl: Uint8Array): Promise<string> => lineOf((await indexOf(worker)).lines, crl)!.root;

  test("before any round it knows of none", async () => {
    assert.deepEqual(await worker.newestCrls(), { G2: [], G3: [] });
  });

  test("after a round: each key's CRL, with its root, number, date and file digest", async () => {
    worker.moica.serve("G2", G2_3);
    worker.moica.serve("G3", G3_5);
    await round(worker);
    assert.deepEqual(await worker.newestCrls(), {
      G2: [{ root: "0".repeat(64), crlNumber: "3", crlDate: "2026-11-20", sha256: sha256Hex(G2_3) }],
      G3: [{ root: ROOT_OF_5, crlNumber: "5", crlDate: "2026-11-18", sha256: sha256Hex(G3_5) }],
    });
  });

  test("the newest two by CRL number, the newest first, whatever order they arrived in; a CRL that is not usable does not count", async () => {
    for (const crl of [G3_7, G3_6, G3_99]) {
      worker.moica.serve("G3", crl);
      await round(worker);
    }
    assert.equal(await rootOf(G3_99), "-not_usable_collision");
    const expected: KnownCrl[] = [
      { root: await rootOf(G3_7), crlNumber: "7", crlDate: "2026-11-20", sha256: sha256Hex(G3_7) },
      { root: await rootOf(G3_6), crlNumber: "6", crlDate: "2026-11-19", sha256: sha256Hex(G3_6) },
    ];
    assert.deepEqual((await worker.newestCrls()).G3, expected);
    assert.equal(new Set([ROOT_OF_5, ...expected.map((c) => c.root)]).size, 3);
  });

  test("it still knows them after it was stopped and started again", async () => {
    const before = await worker.newestCrls();
    assert.equal(before.G3.length, 2);
    const atOf = (): string => (JSON.parse(worker.logLines().findLast((l) => l.includes('"crl_mirror"'))!) as { at: string }).at;
    await worker.setClock(new Date("2001-01-01T00:00:00Z"));
    await round(worker);
    assert.equal(atOf(), "2001-01-01T00:00:00.000Z");

    await worker.restart();

    assert.deepEqual(await worker.newestCrls(), before);
    // It did start again: the clock the test set was in the Worker's memory, and is gone.
    await round(worker);
    assert.notEqual(atOf(), "2001-01-01T00:00:00.000Z");
  });

  test("a round in which MOICA fails leaves what it knows", async () => {
    const before = await worker.newestCrls();
    worker.moica.fail("G2", 503);
    worker.moica.fail("G3", 503);
    assert.equal((await worker.runSchedule()).outcome, "exception");
    assert.deepEqual(await worker.newestCrls(), before);
  });
});
