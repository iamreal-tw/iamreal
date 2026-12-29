// `node --experimental-strip-types scripts/build-deploy.ts <outdir> <test|production>`: makes
// the deploy build of the studio's Worker in <outdir> and checks it
// (`buildDeploy`, deploy.ts). It reads no token and uploads nothing. The
// workflow's build job runs it (deploy-test-build.yml, deploy-studio-test.yml or
// deploy-production.yml) and
// hands the build on to the job that uploads.
import { buildDeploy } from "./deploy.ts";

const [outDir, environment, ...extra] = process.argv.slice(2);
if (!outDir || outDir.startsWith("-") || (environment !== "test" && environment !== "production") || extra.length) {
  throw new Error("usage: build-deploy.ts <outdir> <test|production>");
}
process.stdout.write(buildDeploy(outDir, environment));
console.log(`The ${environment} deploy build is in ${outDir}, checked.`);
