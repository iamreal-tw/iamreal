#!/usr/bin/env bash
# Keep the Ubuntu 24.04 font files and fontconfig rules used by the screenshots.
set -euo pipefail

mode=${1:-}
case "$mode" in
  download|install) ;;
  *) echo "Usage: $0 download|install" >&2; exit 2 ;;
esac

# https://packages.ubuntu.com/noble/all/fonts-noto-cjk/download
version='1:20230817+repack1-3'
sha256='7d64b985f6fe128c99eae5610d5c047338e572bdcfb2bb09736be01b824a7f6c'
cache_dir="${RUNNER_TEMP:?}/browser-fonts"
archive="$cache_dir/fonts-noto-cjk.deb"

verify() {
  printf '%s  %s\n' "$sha256" "$1" | sha256sum --check --strict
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
  echo "::error::Chinese font download failed. Browser tests did not start."
  exit 1
}

if [ -f "$archive" ]; then
  if ! verify "$archive"; then
    echo "::error::Cached Chinese font package failed SHA-256 verification. Browser tests did not start."
    exit 1
  fi
else
  mkdir -p "$cache_dir"
  staging=$(mktemp -d "${RUNNER_TEMP}/browser-fonts.XXXXXX")
  trap 'rm -rf -- "$staging"' EXIT
  download
fi

if [ "$mode" = install ]; then
  if ! sudo dpkg --install "$archive"; then
    echo "::error::Chinese font installation failed. Browser tests did not start."
    exit 1
  fi
fi
