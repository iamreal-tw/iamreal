#!/usr/bin/env bash
# Read-only queries (#1599). An exit code of zero means there is a JSON
# answer, not that the requested commit passed. See ../docs/verified-checklist.md.
set -euo pipefail
exec python3 -I -B "$(dirname "$0")/verified_commit.py" "$@"
