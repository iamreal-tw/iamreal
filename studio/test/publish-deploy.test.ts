import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { block } from "../../worker/test/copy.ts";
import { readBuild } from "../../worker/scripts/deploy-build-checks.ts";
import { buildDeploy } from "../scripts/deploy.ts";
import { publicationTerms, TERMS_SHA256 } from "../src/terms.ts";
import { publicationText } from "../test-build/publication-text.ts";
import { ORIGIN, VARS } from "./harness.ts";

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
    await checkTakedown(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Execute the checked bundle with a confirmed owner and a listed work. Only the
// runtime base class and bindings are stand-ins. No test edition is injected.
async function checkTakedown(dir: string) {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "cloudflare:workers") return { shortCircuit: true, url: "data:text/javascript,export class DurableObject {}" };
      return next(specifier, context);
    },
  });
  try {
    const { default: studio } = await import(join(dir, "index.js"));
    const id = "a".repeat(32), designer = "ds-7k2q9fm4", sha256 = "b".repeat(64);
    const code = "d-7k2q9fm4", at = "2026-12-04T17:00:00Z", picture = "faces/" + sha256 + ".png";
    const work = { id, name: "黑熊", state: "listed", ink: "light", shade: "none", series: null,
      subjects: ["plants"], contrasts: [], pictureVersion: 1, revision: 2, reason: null, reasonRules: [], submitted: 0, listed: { code, picture, at: Date.parse(at) } };
    const owner = {
      accountOf: () => ({ designer, threads: "alice" }), work: () => work, works: () => [work],
      pendingRelist: () => null, pendingRename: () => null, pendingSeries: () => null,
      listingQuery: () => ({ id, designer, code, at, sha256 }),
    };
    const env = {
      ...VARS, ACCOUNTS: { get: () => owner, idFromName: () => "accounts" },
      BACK_END: {
        listingStatus: () => ({ result: "written", first: { code, at, picture, series: null }, version: 1,
          current: { state: "listed", at, canRestore: false } }),
        proofsUsingFace: () => ({ listedAt: at, proofs: [] }), topics: () => [],
      },
    };
    const response = await studio.fetch(new Request(ORIGIN + "/works/" + id, {
      headers: { Cookie: "__Host-studio-session=" + "a".repeat(43) },
    }), env, {});
    assert.equal(response.status, 200);
    const body = await response.text();
    const request = block("studio.md", "要求下架")[1]!.slice(2, -2);
    assert.ok(body.includes(">" + request + "</button>"));
    assert.ok(!body.includes(block("studio.md", "自行下架").at(-1)!));
    assert.ok(!body.includes('popovertarget="unlist"'));
    const deletion = await studio.fetch(new Request(ORIGIN + "/account/delete", {
      headers: { Cookie: "__Host-studio-session=" + "a".repeat(43) },
    }), env, {});
    assert.equal(deletion.status, 200);
    assert.ok((await deletion.text()).includes(request));
  } finally {
    hooks.deregister();
  }
}
