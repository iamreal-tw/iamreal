import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";

const spec = readFileSync(new URL("../../spec/proof-verification.md", import.meta.url), "utf8");
const server = fileURLToPath(new URL("../container-verify.py", import.meta.url));
const rows = [...spec.matchAll(/^\| `(card_proof_\w+)` \| `(G\d+)` \| (\d+) \| (\d+) \| `([a-f0-9]{64})` \| `[a-f0-9]{40}` \|$/gm)]
  .map(([, name, issuer, count, length, digest]) => ({
    name: name!, issuer: issuer!, publicInputCount: Number(count), proofLength: Number(length), verificationKeySha256: digest!,
  }));

test("the Worker and Container circuit tables agree with the proof verification specification", () => {
  assert.equal(rows.length, 2);
  assert.deepEqual(CIRCUITS, Object.fromEntries(rows.map(({ name, ...circuit }) => [name, circuit])));

  const python = spawnSync("python3", ["-I", "-B", "-c",
    'import json, runpy, sys; print(json.dumps(runpy.run_path(sys.argv[1])["CIRCUITS"]))', server],
  { encoding: "utf8" });
  assert.equal(python.status, 0, python.error?.message ?? python.stderr);
  assert.deepEqual(JSON.parse(python.stdout), Object.fromEntries(rows.map((row) =>
    [row.verificationKeySha256, [row.proofLength, row.publicInputCount]])));
});

test("the private HTTP server binds without resolving the listener's name", () => {
  const python = spawnSync("python3", ["-I", "-B", "-c", `
import runpy
import sys
from http.server import HTTPServer
from unittest.mock import patch

sys.argv = [sys.argv[1], "--listen", "127.0.0.1", "--port", "0"]
with patch("socket.getfqdn", side_effect=AssertionError("listener tried to resolve its name")):
    with patch.object(HTTPServer, "serve_forever"):
        runpy.run_path(sys.argv[0], run_name="__main__")
`, server], { encoding: "utf8", timeout: 5_000 });
  assert.equal(python.status, 0, python.error?.message ?? python.stderr);
  assert.match(python.stdout.trim(), /^[1-9]\d{0,4}$/);
});

test("the Docker context and image admit exactly the specified verification key files", () => {
  assert.equal(rows.length, 2);
  const folder = "worker/generated/container-vk/";
  const keys = rows.map((row) => `${folder}${row.verificationKeySha256}.vk`).sort();
  const ignore = readFileSync(new URL("../container.Dockerfile.dockerignore", import.meta.url), "utf8");
  const admitted = ignore.split(/\r?\n/).filter((line) => line.startsWith(`!${folder}`) && line !== `!${folder}`);
  assert.deepEqual(admitted.map((line) => line.slice(1)).sort(), keys);
  const dockerfile = readFileSync(new URL("../container.Dockerfile", import.meta.url), "utf8");
  const copy = dockerfile.split(/\r?\n/).find((line) => line.startsWith("COPY ") && line.endsWith(" /app/vk/"));
  assert.ok(copy);
  assert.deepEqual(copy.split(/\s+/).slice(1, -1).filter((part) => !part.startsWith("--")).sort(), keys);
});
