#!/bin/sh
# Build the same pinned GMP source on the host and in the app toolchains.
set -eu

if [ "$#" -lt 1 ]; then
    echo "usage: $0 <new build directory> [GMP configure arguments]" >&2
    exit 2
fi
here=$(cd "$(dirname "$0")" && pwd)
sha256="$here/../../../circuits/sha256.sh"
mkdir "$1"
work=$(cd "$1" && pwd)
shift

version=6.3.0
archive="$work/gmp-$version.tar.xz"
expected=a3c2b80201b89e68616f4ad30bc66aee4927c3ce50e33929ca819d5c43538898

download_gmp() {
    curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
        --retry 2 --retry-delay 5 --retry-all-errors --connect-timeout 30 \
        --speed-limit 1024 --speed-time 60 --output "$archive" "$1"
}

if [ -n "${GMP_SOURCE_ARCHIVE:-}" ]; then
    cp "$GMP_SOURCE_ARCHIVE" "$archive"
else
    download_gmp "https://ftp.gnu.org/gnu/gmp/gmp-$version.tar.xz" ||
        download_gmp "https://gmplib.org/download/gmp/gmp-$version.tar.xz"
fi
if [ "$("$sha256" "$archive")" != "$expected" ]; then
    echo "GMP $version source checksum differs from the pinned checksum" >&2
    exit 1
fi

mkdir "$work/source"
tar -xJf "$archive" -C "$work/source" --strip-components=1
cd "$work/source"
./configure "$@" --prefix="$work/install" --disable-shared --enable-static --with-pic
make -j2
make install
