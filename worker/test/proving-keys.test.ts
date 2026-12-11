import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { PROVING_KEYS, provingKeyPath } from "iamreal-protocol/circuits.ts";
import { localProvingKey } from "../local-build/proving-keys.ts";
import { provingKeyBucket, publishProvingKey } from "../scripts/proving-keys.ts";

const gzipDigest = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const KEY = { keySha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824", gzipSha256: gzipDigest(gzipSync("hello")) };
const PATH = provingKeyPath(KEY);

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
    { statuses: ["200"], operations: ["GET"], raw: "world", failure: /gzip SHA-256/ },
    { statuses: ["200"], operations: ["GET"], suffix: Buffer.from([0]), failure: /gzip SHA-256/ },
    { statuses: ["200"], operations: ["GET"], encoding: "gzip", failure: /incorrect HTTP metadata/ },
    { statuses: ["200"], operations: ["GET"], cacheControl: "no-cache", failure: /incorrect Cache-Control/ },
  ];
  const work = mkdtempSync(join(tmpdir(), "test-proving-keys-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const packed = join(work, "local.gz");
  const downloaded = join(work, "remote.gz");
  writeFileSync(packed, gzipSync("hello"));
  for (const { statuses, operations, raw = "hello", suffix = Buffer.alloc(0), encoding = "", cacheControl = "public, max-age=31536000, immutable", failure } of cases) {
    const calls: string[] = [];
    const published = publishProvingKey(KEY, packed, downloaded, (path, output, upload) => {
      assert.equal(path, PATH);
      assert.equal(output, downloaded);
      if (upload !== undefined) assert.equal(upload, packed);
      const status = statuses[calls.length];
      assert.ok(status, "unexpected R2 request");
      calls.push(upload === undefined ? "GET" : "PUT");
      if (upload === undefined && status === "200") writeFileSync(output, Buffer.concat([gzipSync(raw), suffix]));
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

test("the upload command sends only the expected signed requests and rejects an altered artifact before curl", (t) => {
  const work = mkdtempSync(join(tmpdir(), "test-proving-keys-curl-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const packed = join(work, "proving-keys");
  const trace = join(work, "curl.jsonl");
  mkdirSync(packed);
  const paths = Object.values(PROVING_KEYS).map(provingKeyPath);
  const files = paths.map((path) => join(packed, basename(path)));
  const entries = files.map((file, index) => {
    const gzip = gzipSync(`fixture ${index}`);
    writeFileSync(file, gzip);
    return `${gzipDigest(gzip)}  ${basename(file)}`;
  });
  writeFileSync(join(packed, "gzip.sha256"), `${entries.join("\n")}\n`);
  writeFileSync(join(work, "curl"), String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const argv = process.argv.slice(2);
const input = fs.readFileSync(0, "utf8");
fs.appendFileSync("curl.jsonl", JSON.stringify({argv, input, env: process.env}) + "\n");
process.stdout.write(argv.includes("--upload-file") ? "200\n\n\n" : "404\n\n\n");
`, { mode: 0o700 });

  const account = "a".repeat(32);
  const access = "b".repeat(32);
  const secret = "c".repeat(64);
  const path = `${work}:${dirname(process.execPath)}:/usr/bin:/bin`;
  const script = fileURLToPath(new URL("../scripts/proving-keys.ts", import.meta.url));
  const upload = (target: string) => execFileSync(process.execPath, ["--experimental-strip-types", script, "upload", target, packed], {
    cwd: work, stdio: "pipe",
    env: { PATH: path, CLOUDFLARE_ACCOUNT_ID: account, R2_PROVING_KEYS_ACCESS_KEY_ID: access, R2_PROVING_KEYS_SECRET_ACCESS_KEY: secret,
      CLOUDFLARE_API_TOKEN: "worker-token", HTTPS_PROXY: "https://example.invalid" },
  });
  for (const target of ["test", "production"]) upload(target);

  type Call = { argv: string[]; input: string; env: Record<string, string> };
  const readTrace = (): Call[] => readFileSync(trace, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line) as Call);
  const calls = readTrace();
  const urls = ["iamreal-test-keys", "iamreal-keys"].flatMap((bucket) =>
    paths.flatMap((path) => Array<string>(2).fill(`https://${account}.r2.cloudflarestorage.com/${bucket}${path}`)));
  assert.deepEqual(calls.map(({ argv }) => argv.at(-1)), urls);
  for (const [index, { argv, input, env }] of calls.entries()) {
    // macOS may add this locale variable when it starts the fake curl process.
    const childEnv = Object.fromEntries(Object.entries(env).filter(([name]) => name !== "__CF_USER_TEXT_ENCODING"));
    assert.deepEqual(childEnv, { PATH: path });
    assert.ok(argv.includes("--config") && argv[argv.indexOf("--config") + 1] === "-");
    assert.equal(input, `user = "${access}:${secret}"\n`);
    assert.ok(argv.every((arg) => !arg.includes(access) && !arg.includes(secret)));
    assert.equal(argv.includes("--upload-file"), index % 2 === 1);
    assert.equal(argv.includes("If-None-Match: *"), index % 2 === 1);
  }
  appendFileSync(files[1]!, Buffer.from([0]));
  assert.throws(() => upload("test"), /gzip SHA-256 does not match/);
  assert.deepEqual(readTrace(), calls, "no request precedes verification of both gzip files");
});
