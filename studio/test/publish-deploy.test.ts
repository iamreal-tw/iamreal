import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readBuild } from "../../worker/scripts/deploy-build-checks.ts";
import { buildDeploy } from "../scripts/deploy.ts";
import { publicationTerms, TERMS_SHA256 } from "../src/terms.ts";
import { publicationText } from "../test-build/publication-text.ts";
import { VARS } from "./harness.ts";

test("the checked deployment offers only review without the publication switch", async () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-publication-"));
  try {
    const output = buildDeploy(dir);
    const { code } = readBuild(dir);
    assert.ok(!("SELF_PUBLISH_TERMS_SHA256" in VARS));
    assert.ok(!output.includes("SELF_PUBLISH_TERMS_SHA256"));
    assert.equal(await publicationTerms(VARS), null);
    assert.equal(await publicationTerms({ ...VARS, publicationText }), null);
    assert.ok(code.includes(TERMS_SHA256));
    assert.ok(!code.includes(createHash("sha256").update(publicationText.join("")).digest("hex")));
    assert.ok(!code.includes(publicationText[7]!));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
