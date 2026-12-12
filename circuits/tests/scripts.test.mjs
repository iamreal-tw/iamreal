// Check that sha256.sh stops on error and prints only the digest on success.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { ROOT } from "./lib/run.mjs";

const temp = mkdtempSync(join(tmpdir(), "circuits-scripts-"));
after(() => rmSync(temp, { recursive: true, force: true }));
const run = (file) => spawnSync(join(ROOT, "sha256.sh"), [file], { encoding: "utf8" });

describe("sha256.sh", () => {
  it("prints the SHA-256 of a file, and nothing else", () => {
    const f = join(temp, "abc");
    writeFileSync(f, "abc");
    const r = run(f);
    assert.equal(r.status, 0, r.stderr);
    // FIPS 180-2, appendix B.1.
    assert.equal(r.stdout, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\n");
  });

  it("fails for a file that is not there", () => {
    const r = run(join(temp, "missing"));
    assert.notEqual(r.status, 0);
    assert.equal(r.stdout, "");
  });
});
