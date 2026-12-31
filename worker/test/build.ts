// The two builds of the Worker, both made by `bundleWorker`
// (scripts/deploy.ts) as a wrangler dry run, which uploads nothing and
// needs no account:
//
// - "deploy": the build every deploy uploads, made the same way but for the
//   files of the verifier in the Worker (scripts/verifier-modules.ts).
// - "test": the test build. The entry point is test-build/index.ts and
//   `#target` (package.json, "imports") is test-build/target.ts in place of
//   src/target.ts; the fake MOICA's address, the wait for it and the test's
//   issuer keys come in as `--define`.
//
// test/bundle.test.ts checks that the deploy build holds nothing of the
// test build.
import type { TestCircuits, TestContainerUrl } from "../test-build/card-door.ts";
import { WORKER_DIR, bundleWorker } from "../scripts/deploy.ts";
import type { IssuerKey } from "../src/issuers.ts";

export { WORKER_DIR };

export interface TestBuildValues {
  /** The fake MOICA's origin. */
  readonly moica: string;
  readonly proofContainerUrl?: TestContainerUrl;
  readonly requestTiming?: boolean;
  /** With the files of the verifier in the Worker, which have to be in generated/verifier/. */
  readonly verifierModules?: boolean;
  readonly issuers: readonly IssuerKey[];
  /** Circuits added to the table and dates they stop (test-build/circuits.ts). */
  readonly circuits?: TestCircuits;
  /** How long the mirror waits for the fake MOICA, in milliseconds. */
  readonly crlTimeoutMs: number;
  readonly crlTreeTimeoutMs?: number;
  /** For how long a round of the mirror goes on starting files left without a line, in milliseconds. */
  readonly crlCatchUpMs: number;
}

/** Makes a build in `outDir` and returns what wrangler printed (the bindings, among other things). */
export function buildWorker(kind: "deploy", outDir: string): string;
export function buildWorker(kind: "test", outDir: string, values: TestBuildValues): string;
export function buildWorker(kind: "deploy" | "test", outDir: string, values?: TestBuildValues): string {
  if (kind === "deploy") return bundleWorker(outDir, undefined, "test", false);
  return bundleWorker(outDir, {
    entry: "test-build/index.ts",
    extraArgs: [
      "--alias",
      "#target:./test-build/target.ts",
      "--define",
      `__IAMREAL_TEST_PROOF_CONTAINER__:${JSON.stringify(values!.proofContainerUrl ?? "")}`,
      "--define",
      `__IAMREAL_TEST_REQUEST_TIMING__:${values!.requestTiming === true}`,
      "--define",
      `__IAMREAL_TEST_MOICA__:${JSON.stringify(values!.moica)}`,
      "--define",
      `__IAMREAL_TEST_CRL_TREE_TIMEOUT_MS__:${values!.crlTreeTimeoutMs ?? 60_000}`,
      `__IAMREAL_TEST_CRL_TIMEOUT_MS__:${JSON.stringify(values!.crlTimeoutMs)}`,
      "--define",
      `__IAMREAL_TEST_CRL_CATCH_UP_MS__:${JSON.stringify(values!.crlCatchUpMs)}`,
      "--define",
      `__IAMREAL_TEST_ISSUERS__:${JSON.stringify(values!.issuers)}`,
      "--define",
      `__IAMREAL_TEST_CIRCUITS__:${JSON.stringify(values!.circuits ?? { added: {}, stopped: {} })}`,
      ...(values!.verifierModules ? ["--alias", "#verifier-modules:./test-build/verifier-modules.ts"] : []),
    ],
  }, "test", values!.verifierModules === true);
}
