#!/bin/sh
set -eu

here=$(cd "$(dirname "$0")" && pwd)
if [ "$#" -lt 2 ]; then
    echo "usage: $0 <circom build directory> <new output directory> [GMP configure arguments]" >&2
    exit 2
fi
build=$(cd "$1" && pwd)
mkdir "$2"
out=$(cd "$2" && pwd)
CXX=${CXX:-c++}
CC=${CC:-cc}
AR=${AR:-ar}
export CC CXX AR
shift 2
gmp=${IAMREAL_PREBUILT_GMP_DIR:-$out/gmp/install}
if [ -z "${IAMREAL_PREBUILT_GMP_DIR:-}" ]; then
    "$here/build-gmp.sh" "$out/gmp" "$@"
fi

# GMP uses unsigned long for a limb on some targets whose uint64_t is
# unsigned long long. Use the GMP limb type throughout the generated field.
# The witness adapter checks its size against the serialized circuit data.
if [ -n "${IAMREAL_PREBUILT_WITNESS:-}" ]; then
    cp "$IAMREAL_PREBUILT_WITNESS" "$out/libiamreal_witness.a"
else
    src="$build/2048/card_proof_rs2048_cpp"
    {
        echo '#include <gmp.h>'
        sed 's/uint64_t/mp_limb_t/g' "$src/fr.hpp"
    } > "$out/fr.hpp"
    sed -e 's/uint64_t/mp_limb_t/g' -e 's/assert(false);/throw 0;/' "$src/fr.cpp" > "$out/fr.cpp"

    for bits in 2048 4096; do
        name=card_proof_rs$bits
        src="$build/$bits/$name"_cpp
        python3 "$here/prepare.py" "$src" > "$out/$name.cpp"
        "$CXX" -std=c++17 -O2 -fPIC -Wno-address-of-packed-member \
            -I"$here" -I"$out" -I"$src" -I"$gmp/include" \
            -c "$out/$name.cpp" -o "$out/$name.o"
    done
    "$CXX" -std=c++17 -O2 -fPIC -Wno-address-of-packed-member \
        -I"$gmp/include" -c "$out/fr.cpp" -o "$out/fr.o"
    "$AR" rcs "$out/libiamreal_witness.a" "$out/card_proof_rs2048.o" "$out/card_proof_rs4096.o" "$out/fr.o"
fi
cp "$gmp/lib/libgmp.a" "$out/libgmp.a"
"$CC" -std=c11 -O2 -fPIC -Wall -Wextra -Werror \
    -c "$here/key_mapping.c" -o "$out/key_mapping.o"
"$AR" rcs "$out/libiamreal_key_mapping.a" "$out/key_mapping.o"
