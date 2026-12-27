#!/bin/sh
# Test the deployed image under a 2 GiB cap. Cloudflare deploys it with 3 GiB.
set -eu
image=${1:?supply the verifier image tag}
export IAMREAL_SPARTAN_G3_FIXTURE=${2:?supply the rebuilt G3 fixture directory}
export IAMREAL_SPARTAN_VERIFY=${IAMREAL_SPARTAN_VERIFY:-${RUNNER_TEMP:?set IAMREAL_SPARTAN_VERIFY}/spartan-verify/release/spartan-verify}
export IAMREAL_SPARTAN_KEY_DIR=${IAMREAL_SPARTAN_KEY_DIR:-$(dirname "$(dirname "$IAMREAL_SPARTAN_G3_FIXTURE")")/vk}
test -x "$IAMREAL_SPARTAN_VERIFY"
test -d "$IAMREAL_SPARTAN_KEY_DIR"
id=$(docker run -d --cpus 1 --memory 2g --publish 127.0.0.1::8080 "$image")
trap 'docker rm -f "$id" >/dev/null' EXIT
address=$(docker port "$id" 8080/tcp)
export IAMREAL_PROOF_CONTAINER_URL="http://$address"
if ! curl --silent --show-error --fail --max-time 1 --retry 10 --retry-all-errors --retry-delay 1 "$IAMREAL_PROOF_CONTAINER_URL/health" >/dev/null; then
    docker logs "$id" >&2
    exit 1
fi
# The verifier in the Worker is compared with the Container: worker/scripts/verifier-modules.ts --test-entries has run.
export IAMREAL_WORKER_VERIFIER=1
for test in container-verifier crl-testdata records-spartan records-real worker-verifier-real worker-crl-tree-real; do
    node --experimental-strip-types --test --test-concurrency=1 "worker/test/$test.test.ts"
done
