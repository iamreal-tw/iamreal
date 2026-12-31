#!/bin/sh
# What the deployed Worker verifies proofs and builds trees with, in the local workerd.
# worker/scripts/verifier-modules.ts --test-entries has run.
set -eu
export IAMREAL_SPARTAN_VERIFY=${IAMREAL_SPARTAN_VERIFY:?set it to the spartan-verify command}
export IAMREAL_SPARTAN_KEY_DIR=${1:?supply the vk/ directory of the rebuilt keys}
test -x "$IAMREAL_SPARTAN_VERIFY"
test -d "$IAMREAL_SPARTAN_KEY_DIR"
export IAMREAL_WORKER_VERIFIER=1
for test in records-spartan records-real worker-verifier-real worker-crl-tree-real; do
    node --experimental-strip-types --test --test-concurrency=1 "worker/test/$test.test.ts"
done
