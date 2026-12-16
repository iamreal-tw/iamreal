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
tarball="gmp-$version.tar.xz"
archive="$work/$tarball"
expected=a3c2b80201b89e68616f4ad30bc66aee4927c3ce50e33929ca819d5c43538898

# GMP_SOURCE_CACHE is a directory kept across builds, such as a CI cache.
# A source archive there is used instead of a download; after a download, the
# verified archive is left there for the next build.
cached=${GMP_SOURCE_CACHE:+$GMP_SOURCE_CACHE/$tarball}
if [ -n "${GMP_SOURCE_ARCHIVE:-}" ]; then
    cp "$GMP_SOURCE_ARCHIVE" "$archive"
elif [ -n "$cached" ] && [ -e "$cached" ]; then
    cp "$cached" "$archive"
else
    sh "$here/../../../circuits/download.sh" "$archive" \
        "https://ftp.gnu.org/gnu/gmp/$tarball" \
        "https://gmplib.org/download/gmp/$tarball"
fi
if [ "$("$sha256" "$archive")" != "$expected" ]; then
    echo "GMP $version source checksum differs from the pinned checksum" >&2
    exit 1
fi
if [ -n "$cached" ] && [ ! -e "$cached" ]; then
    mkdir -p "$GMP_SOURCE_CACHE"
    cp "$archive" "$cached.partial"
    mv "$cached.partial" "$cached"
fi

mkdir "$work/source"
tar -xJf "$archive" -C "$work/source" --strip-components=1
cd "$work/source"
./configure "$@" --prefix="$work/install" --disable-shared --enable-static --with-pic
make -j2
make install
