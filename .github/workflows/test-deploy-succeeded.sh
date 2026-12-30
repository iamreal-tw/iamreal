#!/usr/bin/env bash
# ADR-0029 (#1607): a production tag must point to a commit S that still has a
# valid full verification and that both test sites ran together: the newest
# run of deploy-verified-test.yml on main that deployed S has a successful
# "Pair <S> <web version> <studio version>" job (worker/docs/deploy-test.md).
# production_evidence.py reads both, read-only, from a checkout of S with
# main's whole history, and waits for what is still to come (#2135).
set -euo pipefail

if ! [[ $GITHUB_REF =~ ^refs/tags/v[0-9]{4}\.(0[1-9]|1[0-2])\.(0[1-9]|[12][0-9]|3[01])(\.[1-9][0-9]*)?$ ]]; then
  echo "::error::expected a date version tag (vYYYY.MM.DD or vYYYY.MM.DD.N)"
  exit 1
fi

exec python3 -I -B "$(dirname "$0")/production_evidence.py"
