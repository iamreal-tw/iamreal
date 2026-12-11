import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { PROVING_KEYS, provingKeyPath } from "iamreal-protocol/circuits.ts";
import { localProvingKey } from "../local-build/proving-keys.ts";
import { provingKeyBucket, publishProvingKey } from "../scripts/proving-keys.ts";

const KEY = { keyBytes: 5, keySha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824" };
const PATH = `/proving-keys/${KEY.keySha256}.key.gz`;

test("each publisher selects its own dedicated bucket, including before the production Worker is configured", async () => {
  assert.equal(await provingKeyBucket("test"), "iamreal-test-keys");
  assert.equal(await provingKeyBucket("production"), "iamreal-keys");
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
    { statuses: ["200"], operations: ["GET"], cacheControl: "no-cache", failure: /incorrect Cache-Control/ },
  ];
  const work = mkdtempSync(join(tmpdir(), "test-proving-keys-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const packed = join(work, "local.gz");
  const downloaded = join(work, "remote.gz");
  writeFileSync(packed, gzipSync("hello"));
  for (const { statuses, operations, raw = "hello", encoding = "", cacheControl = "public, max-age=31536000, immutable", failure } of cases) {
    const calls: string[] = [];
    const published = publishProvingKey(KEY, packed, downloaded, (path, output, upload) => {
      assert.equal(path, PATH);
      assert.equal(output, downloaded);
      if (upload !== undefined) assert.equal(upload, packed);
      const status = statuses[calls.length];
      assert.ok(status, "unexpected R2 request");
      calls.push(upload === undefined ? "GET" : "PUT");
      if (upload === undefined && status === "200") writeFileSync(output, gzipSync(raw));
      return { status, contentType: "application/gzip", contentEncoding: encoding, cacheControl };
    });
    if (failure) await assert.rejects(published, failure);
    else await published;
    assert.deepEqual(calls, operations);
  }
});

test("localhost streams only pinned test keys without forwarding browser headers or trusting upstream headers", async () => {
  const path = provingKeyPath(PROVING_KEYS.card_proof_rs2048);
  const local = `http://localhost:8080${path}`;
  const request = new Request(`${local}?ignored=value`, { headers: { Cookie: "local=value" } });
  const result = await localProvingKey(request, async (url, options) => {
    assert.equal(String(url), `https://test-keys.iamreal.tw${path}`);
    assert.deepEqual(options, { redirect: "manual" });
    return new Response("key bytes", { headers: { "Content-Type": "application/gzip", "Set-Cookie": "upstream=value" } });
  });
  assert.ok(result);
  assert.equal(await result.text(), "key bytes");
  assert.deepEqual([...result.headers], [["content-type", "application/gzip"], ["x-content-type-options", "nosniff"]]);
  const unexpected = async () => assert.fail("unexpected request to the test key domain");
  assert.equal(await localProvingKey(new Request("http://localhost:8080/proving-keys/unknown.key.gz"), unexpected), null);
  assert.equal(await localProvingKey(new Request(local, { method: "POST" }), unexpected), null);
  for (const response of [new Response("<html>"), Response.redirect("https://example.com")]) {
    assert.equal((await localProvingKey(request, async () => response))?.status, 502);
  }
});
