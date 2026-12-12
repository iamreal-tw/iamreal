#!/usr/bin/env bash
# Keep the Ubuntu 24.04 font files and fontconfig rules used by the screenshots.
set -euo pipefail

mode=${1:-}
case "$mode" in
  download) skipped='The font cache was not populated.' ;;
  install) skipped='Browser tests did not start.' ;;
  install-for-screens) skipped='Screenshot generation did not start.' ;;
  *) echo "Usage: $0 download|install|install-for-screens" >&2; exit 2 ;;
esac

# https://packages.ubuntu.com/noble/all/fonts-noto-cjk/download
here=$(cd "$(dirname "$0")" && pwd)
package='fonts-noto-cjk_20230817+repack1-3_all.deb'
url="https://archive.ubuntu.com/ubuntu/pool/main/f/fonts-noto-cjk/$package"
sha256='7d64b985f6fe128c99eae5610d5c047338e572bdcfb2bb09736be01b824a7f6c'
cache_dir="${RUNNER_TEMP:?}/browser-fonts"
archive="$cache_dir/fonts-noto-cjk.deb"

verify() {
  printf '%s  %s\n' "$sha256" "$1" | sha256sum --check --strict
}

fail() {
  echo "::error::$1 $skipped"
  exit 1
}

if [ -f "$archive" ]; then
  if ! verify "$archive"; then
    fail 'Cached Chinese font package failed SHA-256 verification.'
  fi
else
  mkdir -p "$cache_dir"
  staging=$(mktemp -d "${RUNNER_TEMP}/browser-fonts.XXXXXX")
  trap 'rm -rf -- "$staging"' EXIT
  DOWNLOAD_MAX_TIME=120 sh "$here/../../circuits/download.sh" "$staging/$package" "$url" ||
    fail 'Chinese font download failed.'
  verify "$staging/$package" ||
    fail 'Chinese font download SHA-256 verification failed.'
  mv -- "$staging/$package" "$archive"
fi

if [ "$mode" != download ] && ! sudo dpkg --install "$archive"; then
  fail 'Chinese font installation failed.'
fi
