import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { provingKeyBucket, publishProvingKey } from "../scripts/proving-keys.ts";

const KEY = { keyBytes: 5, keySha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824" };
const PATH = `/proving-keys/${KEY.keySha256}.key.gz`;

test("the test publisher selects the DATA bucket from Wrangler configuration", async () => {
  assert.equal(await provingKeyBucket("test"), "iamreal-test-data");
});

test("publication creates missing files, retains matching files, and verifies the winner of a concurrent upload", async (t) => {
  const cases = [
    { statuses: ["404", "200"], operations: ["GET", "PUT"] },
    { statuses: ["200"], operations: ["GET"] },
    { statuses: ["404", "412", "200"], operations: ["GET", "PUT", "GET"] },
    { statuses: ["403"], operations: ["GET"], failure: /HTTP 403/ },
    { statuses: ["404", "403"], operations: ["GET", "PUT"], failure: /HTTP 403/ },
    { statuses: ["200"], operations: ["GET"], raw: "world", failure: /SHA-256/ },
    { statuses: ["200"], operations: ["GET"], encoding: "gzip", failure: /incorrect HTTP metadata/ },
  ];
  const work = mkdtempSync(join(tmpdir(), "test-proving-keys-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const packed = join(work, "local.gz");
  const downloaded = join(work, "remote.gz");
  writeFileSync(packed, gzipSync("hello"));
  for (const { statuses, operations, raw = "hello", encoding = "", failure } of cases) {
    const calls: string[] = [];
    const published = publishProvingKey(KEY, packed, downloaded, (path, output, upload) => {
      assert.equal(path, PATH);
      assert.equal(output, downloaded);
      if (upload !== undefined) assert.equal(upload, packed);
      const status = statuses[calls.length];
      assert.ok(status, "unexpected R2 request");
      calls.push(upload === undefined ? "GET" : "PUT");
      if (upload === undefined && status === "200") writeFileSync(output, gzipSync(raw));
      return { status, contentType: "application/gzip", contentEncoding: encoding };
    });
    if (failure) await assert.rejects(published, failure);
    else await published;
    assert.deepEqual(calls, operations);
  }
});
