import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { PROVING_KEYS, provingKeyPath } from "iamreal-protocol/circuits.ts";
import { localProvingKey } from "../local-build/proving-keys.ts";
import { provingKeyBucket, publishProvingKey } from "../scripts/proving-keys.ts";

const gzipDigest = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const KEY = { keyBytes: 5, keySha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824", gzipSha256: gzipDigest(gzipSync("hello")) };
const PATH = provingKeyPath(KEY);
// Apple gzip 487.40.2 (-n -1) and GNU gzip 1.13 (-n -9) for the same bytes.
const APPLE_GZIP = Buffer.from("H4sIAAAAAAAEA8tIzcnJBwCGphA2BQAAAA==", "base64");
const GNU_GZIP = Buffer.from("H4sIAAAAAAACA8tIzcnJBwCGphA2BQAAAA==", "base64");

test("each publisher selects its own dedicated bucket, including before the production Worker is configured", async () => {
  assert.equal(await provingKeyBucket("test"), "iamreal-test-keys");
  assert.equal(await provingKeyBucket("production"), "iamreal-keys");
});

test("publication keeps the Apple gzip object when the Linux build used GNU gzip", (t) => {
  const work = mkdtempSync(join(tmpdir(), "test-proving-key-encoding-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const packed = join(work, "new.gz");
  writeFileSync(packed, GNU_GZIP);
  assert.notEqual(gzipDigest(APPLE_GZIP), gzipDigest(GNU_GZIP));
  const digest = publishProvingKey(KEY, packed, join(work, "stored.gz"), (_path, output, upload) => {
    assert.equal(upload, undefined, "an existing key must not be overwritten");
    writeFileSync(output, APPLE_GZIP);
    return { status: "200", contentType: "application/gzip", contentEncoding: "", cacheControl: "public, max-age=31536000, immutable" };
  });
  assert.equal(digest, gzipDigest(APPLE_GZIP));
});

test("publication creates missing files, retains matching files, and verifies the winner of a concurrent upload", async (t) => {
  const cases = [
    { statuses: ["404", "200", "200"], operations: ["GET", "PUT", "GET"] },
    { statuses: ["404", "200", "404"], operations: ["GET", "PUT", "GET"], failure: /missing after conditional PUT/ },
    { statuses: ["200"], operations: ["GET"] },
    { statuses: ["404", "412", "200"], operations: ["GET", "PUT", "GET"] },
    { statuses: ["403"], operations: ["GET"], failure: /HTTP 403/ },
    { statuses: ["404", "403"], operations: ["GET", "PUT"], failure: /HTTP 403/ },
    { statuses: ["200"], operations: ["GET"], raw: "world", failure: /uncompressed SHA-256/ },
    { statuses: ["200"], operations: ["GET"], suffix: Buffer.from([0]), failure: /gzip has trailing data or another member/ },
    { statuses: ["200"], operations: ["GET"], suffix: gzipSync(""), failure: /gzip has trailing data or another member/ },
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
    const publish = () => publishProvingKey(KEY, packed, downloaded, (path, output, upload) => {
      assert.equal(path, PATH);
      assert.equal(output, downloaded);
      if (upload !== undefined) assert.equal(upload, packed);
      const status = statuses[calls.length];
      assert.ok(status, "unexpected R2 request");
      calls.push(upload === undefined ? "GET" : "PUT");
      if (upload === undefined && status === "200") writeFileSync(output, Buffer.concat([gzipSync(raw), suffix]));
      return { status, contentType: "application/gzip", contentEncoding: encoding, cacheControl };
    });
    if (failure) assert.throws(publish, failure);
    else assert.equal(publish(), KEY.gzipSha256);
    assert.deepEqual(calls, operations);
  }
});

test("localhost streams only pinned test keys without forwarding browser headers or trusting upstream headers", async () => {
  const path = provingKeyPath(PROVING_KEYS.card_proof_rs2048_v2);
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
  const fixtures = ["hello", "fixture 1"];
  const pins = Object.fromEntries(Object.keys(PROVING_KEYS).map((name, index) => {
    const raw = fixtures[index]!;
    return [name, { keyBytes: Buffer.byteLength(raw), keySha256: createHash("sha256").update(raw).digest("hex") }];
  }));
  const circuits = import.meta.resolve("iamreal-protocol/circuits.ts");
  const fixtureModule = join(work, "fixture-circuits.mjs");
  writeFileSync(fixtureModule, `export * from ${JSON.stringify(circuits)}; export const PROVING_KEYS = ${JSON.stringify(pins)};`);
  const register = join(work, "register.mjs");
  writeFileSync(register, `import { registerHooks } from "node:module";
registerHooks({ resolve(specifier, context, next) {
  if (specifier === "iamreal-protocol/circuits.ts") return { url: new URL("./fixture-circuits.mjs", import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
} });`);
  const paths = Object.values(pins).map(provingKeyPath);
  const files = paths.map((path) => join(packed, basename(path)));
  const entries = files.map((file, index) => {
    const gzip = index === 0 ? GNU_GZIP : gzipSync(fixtures[index]!);
    writeFileSync(file, gzip);
    return `${gzipDigest(gzip)}  ${basename(file)}`;
  });
  writeFileSync(join(packed, "gzip.sha256"), `${entries.join("\n")}\n`);
  writeFileSync(join(work, "curl"), String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const argv = process.argv.slice(2);
const input = fs.readFileSync(0, "utf8");
fs.appendFileSync("curl.jsonl", JSON.stringify({argv, input, env: process.env}) + "\n");
const object = new URL(argv.at(-1)).pathname.slice(1).replaceAll("/", "-");
if (argv.includes("--upload-file")) {
  fs.copyFileSync(argv[argv.indexOf("--upload-file") + 1], object);
  process.stdout.write("200\n\n\n");
} else if (fs.existsSync(object)) {
  fs.copyFileSync(object, argv[argv.indexOf("--output") + 1]);
  process.stdout.write("200\napplication/gzip\n\npublic, max-age=31536000, immutable");
} else {
  process.stdout.write("404\n\n\n");
}
`, { mode: 0o700 });

  const account = "a".repeat(32);
  const access = "b".repeat(32);
  const secret = "c".repeat(64);
  const path = `${work}:${dirname(process.execPath)}:${process.env.PATH}`;
  const script = fileURLToPath(new URL("../scripts/proving-keys.ts", import.meta.url));
  const upload = (target: string) => execFileSync(process.execPath, ["--experimental-strip-types", "--import", register, script, "upload", target, packed], {
    cwd: work, stdio: "pipe",
    env: { PATH: path, CLOUDFLARE_ACCOUNT_ID: account, R2_PROVING_KEYS_ACCESS_KEY_ID: access, R2_PROVING_KEYS_SECRET_ACCESS_KEY: secret,
      CLOUDFLARE_API_TOKEN: "worker-token", HTTPS_PROXY: "https://example.invalid" },
  });
  for (const target of ["test", "production"]) upload(target);

  type Call = { argv: string[]; input: string; env: Record<string, string> };
  const readTrace = (): Call[] => readFileSync(trace, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line) as Call);
  const calls = readTrace();
  const urls = ["iamreal-test-keys", "iamreal-keys"].flatMap((bucket) =>
    paths.flatMap((path) => Array<string>(3).fill(`https://${account}.r2.cloudflarestorage.com/${bucket}${path}`)));
  assert.deepEqual(calls.map(({ argv }) => argv.at(-1)), urls);
  for (const [index, { argv, input, env }] of calls.entries()) {
    // macOS may add this locale variable when it starts the fake curl process.
    const childEnv = Object.fromEntries(Object.entries(env).filter(([name]) => name !== "__CF_USER_TEXT_ENCODING"));
    assert.deepEqual(childEnv, { PATH: path });
    assert.ok(argv.includes("--config") && argv[argv.indexOf("--config") + 1] === "-");
    assert.equal(input, `user = "${access}:${secret}"\n`);
    assert.ok(argv.every((arg) => !arg.includes(access) && !arg.includes(secret)));
    assert.equal(argv.includes("--upload-file"), index % 3 === 1);
    assert.equal(argv.includes("If-None-Match: *"), index % 3 === 1);
  }
  const published = join(packed, "r2-gzip.sha256");
  assert.equal(readFileSync(published, "utf8"), `${entries.join("\n")}\n`);

  writeFileSync(join(work, `iamreal-test-keys-proving-keys-${basename(files[0]!)}`), APPLE_GZIP);
  upload("test");
  const reused = readTrace();
  assert.deepEqual(reused.slice(calls.length).map(({ argv }) => argv.at(-1)), [urls[0], urls[3]]);
  assert.ok(reused.slice(calls.length).every(({ argv }) => !argv.includes("--upload-file")));
  assert.equal(readFileSync(published, "utf8"), `${gzipDigest(APPLE_GZIP)}  ${basename(files[0]!)}\n${entries[1]}\n`);

  appendFileSync(files[1]!, Buffer.from([0]));
  assert.throws(() => upload("test"), /gzip SHA-256 does not match/);
  const wrongKey = gzipSync("altered 1");
  writeFileSync(files[1]!, wrongKey);
  writeFileSync(join(packed, "gzip.sha256"), `${entries[0]}\n${gzipDigest(wrongKey)}  ${basename(files[1]!)}\n`);
  assert.throws(() => upload("test"), /uncompressed SHA-256 does not match/);
  assert.deepEqual(readTrace(), reused, "no request precedes verification of both gzip files");
  assert.ok(!existsSync(published), "a failed publish must not leave a digest snapshot for the check step");
});
