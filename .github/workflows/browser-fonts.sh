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
version='1:20230817+repack1-3'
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

download() {
  local attempt
  for attempt in 1 2 3 4; do
    rm -f -- "$staging/"*.deb
    if sudo timeout 120 apt-get update &&
      (cd "$staging" && timeout 120 apt-get download "fonts-noto-cjk=$version"); then
      set -- "$staging"/fonts-noto-cjk_*.deb
      if [ "$#" = 1 ] && [ -f "$1" ] && verify "$1"; then
        mv -- "$1" "$archive"
        return
      fi
    fi
    echo "::warning::Chinese font download or verification failed (attempt $attempt of 4)."
    [ "$attempt" = 4 ] || sleep "$((attempt * 30))"
  done
  fail 'Chinese font download failed.'
}

if [ -f "$archive" ]; then
  if ! verify "$archive"; then
    fail 'Cached Chinese font package failed SHA-256 verification.'
  fi
else
  mkdir -p "$cache_dir"
  staging=$(mktemp -d "${RUNNER_TEMP}/browser-fonts.XXXXXX")
  trap 'rm -rf -- "$staging"' EXIT
  download
fi

if [ "$mode" != download ] && ! sudo dpkg --install "$archive"; then
  fail 'Chinese font installation failed.'
fi
