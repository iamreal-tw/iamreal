#!/bin/sh
# Writes GenRyuMin2TW-B.otf and web/ again: the subsets of GenRyuMin2 TW Bold
# (源流明體 TW, ButTaiwan, SIL OFL 1.1) that the pages and the apps use, of
# the characters charset.txt lists. Run it by hand after a change of
# charset.txt; nothing of a deploy or a build runs it (README.md).
#
# - The font is the B weight of the release v2.100 of
#   https://github.com/ButTaiwan/genryu-font, at the commit of that release.
# - The slices of the pages are Google Fonts' for Traditional Chinese:
#   slices/traditional-chinese_default.txt of
#   https://github.com/googlefonts/nam-files (Apache 2.0), at a commit.
# - Each is checked against its SHA-256 before it is read.
# - subset.py writes the files, with fonttools and brotli (which fonttools
#   writes WOFF2 with), both pinned to an exact version.
#
# Needs curl, shasum and uv (https://docs.astral.sh/uv/).
set -eu

FONT_COMMIT=b973b7bd3210a8651131046d9e0cfb9e1aa51b36
FONT_URL="https://raw.githubusercontent.com/ButTaiwan/genryu-font/$FONT_COMMIT/otf/TW/GenRyuMin2TW-B.otf"
FONT_SHA256=5e7d2c11cf9860c94ac7d1fba742329f6015f7042c736232e1e69eb8ab12d5da

SLICES_COMMIT=80f8e537a43ff6754810666709740dc18de8a17f
SLICES_URL="https://raw.githubusercontent.com/googlefonts/nam-files/$SLICES_COMMIT/slices/traditional-chinese_default.txt"
SLICES_SHA256=7fed53a1c91c1852d1cb43211d03d5001ad288ab86396b2fc1552ffd026c8f8e

here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

curl -fsSL --retry 3 -o "$tmp/GenRyuMin2TW-B.otf" "$FONT_URL"
curl -fsSL --retry 3 -o "$tmp/slices.txt" "$SLICES_URL"
printf '%s  %s\n%s  %s\n' "$FONT_SHA256" "$tmp/GenRyuMin2TW-B.otf" "$SLICES_SHA256" "$tmp/slices.txt" | shasum -a 256 -c -

uv run --no-project --isolated --with fonttools==4.68.0 --with brotli==1.2.1 \
  python -I "$here/subset.py" "$tmp/GenRyuMin2TW-B.otf" "$tmp/slices.txt" "$here"

echo "Copy them to worker/site/ too: cd worker && node --experimental-strip-types scripts/site-files.ts"
