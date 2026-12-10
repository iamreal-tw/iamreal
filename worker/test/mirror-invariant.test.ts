// What must hold whatever the bucket does: every time the mirror tells the
// proof log's object of a root, the index in the bucket lists that root at
// that moment; and a CRL patch that cannot be written keeps neither the
// index nor the proof log's object waiting. The local workerd's bucket
// cannot be made to fail, so here the mirror (src/mirror.ts,
// `crlMirrorInWorker`) runs in Node over a stand-in for the bucket whose
// writes can go wrong, and the check is made
// inside `tell`. The hash is a stand-in too: the roots are
// not what is tested.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, test } from "node:test";
import { type NewestCrls, newestCrls, readIndex } from "../src/crl-index.ts";
import { makeCrl, testIssuers } from "./crls.ts";
import { sha256Hex } from "./proofs.ts";

// src/mirror.ts is written against the types of the Workers runtime
// (`R2Bucket`), which the tests' Node project does not have: it is loaded
// without its types, and what the test uses of it is spelled out here.
interface Mirror {
  round(): Promise<{
    readonly sources: readonly { readonly issuer: string; readonly result: string; readonly error?: string }[];
    readonly errors: readonly string[];
    readonly patches: readonly { readonly result: string; readonly to: string }[];
  }>;
}
interface Parts {
  readonly sources: readonly { readonly issuer: "G2" | "G3"; readonly url: string }[];
  readonly bucket: Bucket;
  readonly timeoutMs: number;
  readonly catchUpMs: number;
  readonly issuers: ReturnType<typeof testIssuers>;
  readonly buildTree: (keys: { words: Uint32Array }) => Promise<Uint8Array>;
  readonly beginTree: () => Promise<void>;
  readonly tell: () => Promise<void>;
}
const MIRROR: string = "../src/mirror.ts";
const { crlMirrorInWorker } = (await import(MIRROR)) as { crlMirrorInWorker: (parts: Parts) => Mirror };

const INDEX = "crl/index.jsonl";
/** What a write of the index does: as usual, throw without writing, or write and then throw. */
type Fault = "throws" | "throws after writing" | undefined;

/** As much of an R2 bucket as the mirror uses. */
class Bucket {
  readonly objects = new Map<string, { bytes: Uint8Array; etag: string; uploaded: Date; customMetadata?: Record<string, string> }>();
  readonly puts: string[] = [];
  #stored = 0;
  indexWrites = 0;
  fault: (write: number) => Fault = () => undefined;
  beforePut: (key: string) => void = () => {};
  /** Whether a write of a CRL patch throws without writing. */
  patchesFail = false;

  set(key: string, value: Uint8Array | string, customMetadata?: Record<string, string>): { etag: string } {
    const object = { bytes: typeof value === "string" ? new TextEncoder().encode(value) : value, etag: `etag-${++this.#stored}`, uploaded: new Date(1e12 + this.#stored * 1000), customMetadata };
    this.objects.set(key, object);
    return object;
  }
  index(): string {
    return new TextDecoder().decode(this.objects.get(INDEX)?.bytes ?? new Uint8Array());
  }
  async get(key: string): Promise<{ etag: string; customMetadata?: Record<string, string>; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> } | null> {
    const object = this.objects.get(key);
    if (!object) return null;
    return { etag: object.etag, customMetadata: object.customMetadata, text: async () => new TextDecoder().decode(object.bytes), arrayBuffer: async () => object.bytes.slice().buffer as ArrayBuffer };
  }
  async head(key: string): Promise<object | null> {
    return this.objects.get(key) ?? null;
  }
  async list({ prefix }: { prefix: string }): Promise<{ objects: { key: string; uploaded: Date; customMetadata?: Record<string, string> }[]; truncated: boolean }> {
    return { objects: [...this.objects].filter(([key]) => key.startsWith(prefix)).map(([key, o]) => ({ key, uploaded: o.uploaded, customMetadata: o.customMetadata })), truncated: false };
  }
  async put(key: string, value: string | ArrayBuffer | Uint8Array, options: { onlyIf?: Headers | { etagMatches: string }; customMetadata?: Record<string, string> }): Promise<{ etag: string } | null> {
    this.puts.push(key);
    this.beforePut(key);
    const bytes = typeof value === "string" ? value : new Uint8Array(value);
    if (key.startsWith("crl/patches/") && this.patchesFail) throw new Error("the bucket failed");
    const fault = key === INDEX ? this.fault(++this.indexWrites) : undefined;
    if (fault === "throws") throw new Error("the bucket failed");
    const current = this.objects.get(key);
    if (options.onlyIf instanceof Headers ? options.onlyIf.get("If-None-Match") === "*" && current !== undefined : options.onlyIf !== undefined && current?.etag !== options.onlyIf.etagMatches) return null;
    const written = this.set(key, bytes, options.customMetadata);
    if (fault === "throws after writing") throw new Error("the bucket answered too late");
    return written;
  }
}

const SOURCES = [{ issuer: "G2", url: "http://moica.test/g2" }, { issuer: "G3", url: "http://moica.test/g3" }] as const;
const THEN = new Date("2026-11-19T16:00:00Z");
const g2 = (number: bigint): Uint8Array => makeCrl({ issuer: "G2", number, thisUpdate: THEN, serials: [number] });
const g3 = (number: bigint): Uint8Array => makeCrl({ issuer: "G3", number, thisUpdate: THEN, serials: [number, number + 100n] });

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A mirror over `bucket`; `told` gets every root told that the bucket's index did not list at that moment. */
function mirrorOver(bucket: Bucket, served: Record<string, Uint8Array>, told: { known: NewestCrls; unlisted: string[] }, headers: Record<string, HeadersInit> = {}): Mirror {
  globalThis.fetch = (async (url: string) => new Response(served[url] as BodyInit, { status: 200, headers: headers[url] })) as typeof fetch;
  return crlMirrorInWorker({
    sources: SOURCES,
    bucket,
    timeoutMs: 5000,
    catchUpMs: 60_000,
    issuers: testIssuers(),
    beginTree: async () => {},
    buildTree: async ({ words }) => {
      const digest = new Uint8Array(createHash("sha256").update(words).digest());
      digest[0] = 0;
      return digest;
    },
    tell: async () => {
      const newest = newestCrls(readIndex(bucket.index()));
      const index = bucket.index();
      for (const crl of [...newest.G2, ...newest.G3]) if (!index.includes(`"root":"${crl.root}"`)) told.unlisted.push(`CRL number ${crl.crlNumber}`);
      told.known = newest;
    },
  });
}

/** Two rounds in which the first write of the index does `fault`, after one round without trouble and after `between`. */
async function rounds(fault: Fault, between: (bucket: Bucket, first: { g2: Uint8Array; g3: Uint8Array }) => void = () => {}): Promise<{ bucket: Bucket; told: { known: NewestCrls; unlisted: string[] }; errors: string[][] }> {
  const bucket = new Bucket();
  const served: Record<string, Uint8Array> = {};
  const told = { known: { G2: [], G3: [] } as NewestCrls, unlisted: [] as string[] };
  const mirror = mirrorOver(bucket, served, told);
  const first = { g2: g2(1n), g3: g3(1n) };
  [served[SOURCES[0].url], served[SOURCES[1].url]] = [first.g2, first.g3];
  assert.deepEqual((await mirror.round()).errors, []);
  assert.deepEqual([told.known.G2.length, told.known.G3.length], [1, 1]);

  between(bucket, first);
  const writesBefore = bucket.indexWrites;
  bucket.fault = (write) => (write === writesBefore + 1 ? fault : undefined);
  const errors: string[][] = [];
  for (const number of [2n, 3n]) {
    [served[SOURCES[0].url], served[SOURCES[1].url]] = [g2(number), g3(number)];
    errors.push([...(await mirror.round()).errors]);
  }
  return { bucket, told, errors };
}

/** The line of G3's first CRL goes: its file is no longer in the bucket. */
const loseG3 = (bucket: Bucket, first: { g3: Uint8Array }): void => void bucket.objects.delete(`crl/${sha256Hex(first.g3)}.crl`);

for (const fault of ["throws", "throws after writing"] as const) {
  test(`a write of the index ${fault}: the proof log's object is never told of a root the index does not list`, async () => {
    const { told, bucket } = await rounds(fault);
    assert.deepEqual(told.unlisted, []);
    // And once the bucket works again, the object knows the newest two of each key.
    assert.deepEqual([told.known.G2.map((c) => c.crlNumber), told.known.G3.map((c) => c.crlNumber)], [["3", "2"], ["3", "2"]]);
    assert.equal(bucket.index().split("\n").length - 1, 6);
  });

  test(`a listed file is gone, and the write that takes its line out ${fault}: the same`, async () => {
    const { told } = await rounds(fault, loseG3);
    assert.deepEqual(told.unlisted, []);
    assert.deepEqual(told.known.G3.map((c) => c.crlNumber), ["3", "2"]);
  });
}

test("a CRL patch that cannot be written: the index has the CRL's line, the proof log's object knows it, the round says so, and the next round writes it", async () => {
  const bucket = new Bucket();
  const served: Record<string, Uint8Array> = {};
  const told = { known: { G2: [], G3: [] } as NewestCrls, unlisted: [] as string[] };
  const mirror = mirrorOver(bucket, served, told);
  [served[SOURCES[0].url], served[SOURCES[1].url]] = [g2(1n), g3(1n)];
  assert.deepEqual((await mirror.round()).errors, []);

  bucket.patchesFail = true;
  const second = g3(2n);
  served[SOURCES[1].url] = second;
  const failed = await mirror.round();
  assert.equal(failed.errors.length, 1, failed.errors.join("; "));
  assert.match(failed.errors[0]!, /patch .*-([0-9a-f]{64})\.patch was not written: the bucket failed/);
  assert.deepEqual(failed.patches.map((p) => [p.result, p.to]), [["failed", sha256Hex(second)]]);
  assert.ok(bucket.index().includes(`"sha256":"${sha256Hex(second)}"`));
  assert.deepEqual(told.known.G3.map((c) => c.crlNumber), ["2", "1"]);
  assert.deepEqual(told.unlisted, []);

  bucket.patchesFail = false;
  const next = await mirror.round();
  assert.deepEqual(next.errors, []);
  assert.deepEqual(next.patches.map((p) => [p.result, p.to]), [["written", sha256Hex(second)]]);
  assert.ok([...bucket.objects.keys()].some((key) => key.startsWith("crl/patches/") && key.endsWith(`-${sha256Hex(second)}.patch`)));
});

test("a new source ETag for the same CRL does not send a put for the original", async () => {
  const bucket = new Bucket();
  const original = g2(1n);
  const key = `crl/${sha256Hex(original)}.crl`;
  const g2Url = SOURCES[0].url;
  const served = { [g2Url]: original, [SOURCES[1].url]: g3(1n) };
  const headers = { [g2Url]: { "Content-Length": String(original.byteLength), ETag: '"first"' } };
  const told = { known: { G2: [], G3: [] } as NewestCrls, unlisted: [] as string[] };
  const mirror = mirrorOver(bucket, served, told, headers);
  assert.deepEqual((await mirror.round()).errors, []);
  assert.ok(bucket.puts.includes(key));

  bucket.puts.length = 0;
  headers[g2Url].ETag = '"changed"';
  const round = await mirror.round();
  assert.deepEqual(round.errors, []);
  assert.equal(round.sources.find((source) => source.issuer === "G2")?.result, "already_stored");
  assert.ok(!bucket.puts.includes(key), `unexpected put for ${key}`);
});

for (const locked of [false, true]) {
  test(`an original arrives between head and put${locked ? " and the bucket refuses the write" : " and the conditional put leaves it in place"}`, async () => {
    const bucket = new Bucket();
    const original = g2(1n);
    const key = `crl/${sha256Hex(original)}.crl`;
    const other = g3(1n);
    const otherKey = `crl/${sha256Hex(other)}.crl`;
    const served = { [SOURCES[0].url]: original, [SOURCES[1].url]: other };
    const told = { known: { G2: [], G3: [] } as NewestCrls, unlisted: [] as string[] };
    const mirror = mirrorOver(bucket, served, told);
    let originalEtag: string | undefined;
    bucket.beforePut = (target) => {
      if (target !== key) return;
      originalEtag = bucket.set(key, original).etag;
      if (locked) throw new Error("locked object: overwrite refused");
    };

    const round = await mirror.round();

    assert.ok(originalEtag, "another round stored the original");
    assert.equal(bucket.objects.get(key)?.etag, originalEtag);
    assert.deepEqual(bucket.objects.get(otherKey)?.bytes, other);
    assert.ok(bucket.index().includes(`"sha256":"${sha256Hex(other)}"`));
    assert.deepEqual([told.known.G2.map((c) => c.crlNumber), told.known.G3.map((c) => c.crlNumber)], [["1"], ["1"]]);
    const g2Result = round.sources.find((source) => source.issuer === "G2");
    if (locked) {
      const error = `the CRL original ${key} was not written: locked object: overwrite refused`;
      assert.deepEqual(g2Result, { issuer: "G2", result: "failed", error });
      assert.deepEqual(round.errors, [`G2 failed: ${error}`]);
    } else {
      assert.equal(g2Result?.result, "already_stored");
      assert.deepEqual(round.errors, []);
    }
  });
}
