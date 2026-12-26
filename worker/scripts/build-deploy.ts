// `node --experimental-strip-types scripts/build-deploy.ts <outdir> [test|production]`: builds
// the card proof page into site/proof/ and checks it (`buildSite`,
// deploy.ts), then makes the deploy build of the Worker in <outdir> and
// checks it (`buildDeploy`, `checkVerifierModules`). The verifier's files are made
// before it (verifier-modules.ts). It reads no token and uploads nothing. The
// deploy workflows' build jobs hand the checked files to the job that uploads; `pnpm run deploy:test` does the same
// through deploy-test.ts. site/proof/ stays as this leaves it: the workflow
// hands it on from there. It is not in the repository, and the next deploy
// build empties it first.
import { checkVerifierModules } from "./deploy-build-checks.ts";
import { buildDeploy, buildSite } from "./deploy.ts";
import { PROOF_DIR } from "./proof-page.ts";

const [outDir, kind = "test", ...extra] = process.argv.slice(2);
if (!outDir || outDir.startsWith("-") || extra.length > 0 || (kind !== "test" && kind !== "production")) throw new Error("usage: build-deploy.ts <outdir> [test|production]");
buildSite(kind);
console.log(`The card proof page is in ${PROOF_DIR}, checked.`);
process.stdout.write(buildDeploy(outDir, kind));
await checkVerifierModules(outDir);
console.log(`The deploy build is in ${outDir}, checked.`);
