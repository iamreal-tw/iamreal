#!/bin/sh
# Writes spartan2-patched/: Spartan2 at the commit verifier/spartan-verify
# pins, with the one patch of this package applied. With --check, compares
# the directory the build uses with a fresh copy instead of replacing it.
# The last argument may be a local Git repository that has the commit;
# without it the commit is fetched.
set -eu
here=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
rev=0578977f51cf0989dc90ec4fec5a951e5cec7fe8
origin=https://github.com/0xVikasRushi/Spartan2.git
check=
if [ "${1-}" = --check ]; then check=1; shift; fi
[ "$#" -le 1 ] || { echo "usage: patched-spartan2.sh [--check] [repository]" >&2; exit 2; }
grep -q "rev = \"$rev\"" "$here/../spartan-verify/Cargo.toml" || {
    echo "verifier/spartan-verify pins another Spartan2 commit" >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
repo=${1-}
if [ -z "$repo" ]; then
    repo="$work/upstream"
    git init --quiet --bare "$repo"
    git -C "$repo" fetch --quiet --depth=1 "$origin" "$rev"
fi
mkdir "$work/spartan2-patched"
git -C "$repo" archive --format=tar "$rev" | tar -x -C "$work/spartan2-patched"
patch --quiet --no-backup-if-mismatch -d "$work/spartan2-patched" -p1 < "$here/spartan2-verify-with-matrix-evals.patch"
if [ -n "$check" ]; then
    diff -r "$work/spartan2-patched" "$here/spartan2-patched"
    echo "spartan2-patched is $rev with the patch"
else
    rm -rf "$here/spartan2-patched"
    mv "$work/spartan2-patched" "$here/spartan2-patched"
fi
