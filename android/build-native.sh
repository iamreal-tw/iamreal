#!/bin/sh
# Builds libiamreal_device_core_jni: device-core/'s static library and the
# JNI layer (jni/), linked into one shared library.
#
#   ./build-native.sh arm64-v8a <api> <out-dir>   for phones
#   ./build-native.sh x86_64 <api> <out-dir>      for the emulator on x86-64
#   ./build-native.sh host <out-dir>              for this machine: what the
#                                                 unit tests load on the JVM
#
# <api> is the Android API level the library is linked for (minSdk).
#
# A fourth word "test-issuers" after <out-dir> (Android), and always for
# host, builds the library of the tests: device-core/ with its cargo feature
# `test-issuers`, which adds idc_testing_session_open (a session that trusts the
# issuer keys a test gives it, for a fake card), and the JNI function for
# it. That library is in no installer that goes out: only the build type
# `fake` and the unit tests on the JVM get it (app/build.gradle.kts), and
# cargo leaves the static library at the same path with and without the
# feature, so one build runs at a time: a second one in between would have
# this one link the other's library. Gradle runs them one at a time
# (app/build.gradle.kts, nativeBuilds), and checkApk fails an installer
# that goes out with the library of the tests in it.
#
# Uses the pinned NDK and its static C++ runtime on Android.
# Reads IAMREAL_CARD_PROOF_BUILD (the rebuilt circom outputs), ANDROID_NDK_ROOT
# (Android), and JAVA_HOME (host). The default rebuild is build/card-proof.
# CI may supply IAMREAL_ANDROID_NATIVE_INPUTS (verified per-target inputs).
# Only the cache writer supplies IAMREAL_ANDROID_NATIVE_CACHE_STAGE.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
core=$here/../device-core
circuits=${IAMREAL_CARD_PROOF_BUILD:-$here/build/card-proof}
[ $# -ge 1 ] || { echo "build-native: see the top of this file" >&2; exit 1; }
abi=$1

testing_flag=
use_testing() {
  testing_flag=-DIDC_TESTING
}

build_core() { # optional Rust target
  (cd "$core" && IAMREAL_NATIVE_WITNESS_DIR="$native/witness" \
    cargo build --locked --release --package iamreal-device-core --lib "$@" ${testing_flag:+--features test-issuers})
}

prepare_output() {
  mkdir -p "$out"
  native=$(mktemp -d "${TMPDIR:-/tmp}/iamreal-android-native.XXXXXXXX")
  trap 'rm -rf "$native"' EXIT
  trap 'exit 1' HUP INT TERM
}

# Only GMP and the witness archive are shared across CI jobs. Give their
# producer a fixed environment, independent of Gradle and the calling workflow.
compile_witness() {
  if [ -n "${IAMREAL_ANDROID_NATIVE_INPUTS:-}${IAMREAL_ANDROID_NATIVE_CACHE_STAGE:-}" ]; then
    /usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C \
      CC="$CC" CXX="$CXX" AR="$AR" RANLIB="$RANLIB" GMP_SOURCE_ARCHIVE="${GMP_SOURCE_ARCHIVE:-}" \
      IAMREAL_PREBUILT_GMP_DIR="$IAMREAL_PREBUILT_GMP_DIR" IAMREAL_PREBUILT_WITNESS="$IAMREAL_PREBUILT_WITNESS" \
      "$core/prover/native/build.sh" "$circuits" "$@"
  else
    "$core/prover/native/build.sh" "$circuits" "$@"
  fi
}

build_witness() (
  if [ -n "${IAMREAL_ANDROID_NATIVE_INPUTS:-}${IAMREAL_ANDROID_NATIVE_CACHE_STAGE:-}" ]; then
    # Check the build environment, before supplying our own cross tools.
    for name in ABI build_alias host_alias target_alias CC CXX CCC CPP CXXCPP AR ARFLAGS AS LD NM RANLIB RANLIBFLAGS STRIP OBJDUMP \
      CFLAGS CXXFLAGS CPPFLAGS LDFLAGS ASFLAGS LIBS LT_SYS_LIBRARY_PATH \
      CC_FOR_BUILD CXX_FOR_BUILD CPP_FOR_BUILD CFLAGS_FOR_BUILD CXXFLAGS_FOR_BUILD CPPFLAGS_FOR_BUILD LDFLAGS_FOR_BUILD \
      CONFIG_SITE CONFIG_SHELL M4 YACC YFLAGS LEX MAKE MAKEFLAGS MFLAGS MAKEFILES MAKEOVERRIDES GNUMAKEFLAGS GMP_MPARAM_H \
      CPATH C_INCLUDE_PATH CPLUS_INCLUDE_PATH LIBRARY_PATH COMPILER_PATH GCC_EXEC_PREFIX \
      CCC_OVERRIDE_OPTIONS CLANG_CONFIG_FILE CLANG_NO_DEFAULT_CONFIG SDKROOT MACOSX_DEPLOYMENT_TARGET SOURCE_DATE_EPOCH; do
      # The name comes from the fixed list. A set but empty value still counts.
      if eval '[ "${'"$name"'+set}" = set ]'; then
        echo "build-native: bypassing the native cache because $name is set"
        unset IAMREAL_ANDROID_NATIVE_INPUTS IAMREAL_ANDROID_NATIVE_CACHE_STAGE
        break
      fi
    done
  fi
  export CC="$cc" CXX="$cxx" AR="$ar" RANLIB="$ndk_bin/llvm-ranlib"

  prepared=${IAMREAL_ANDROID_NATIVE_INPUTS:+$IAMREAL_ANDROID_NATIVE_INPUTS/$abi}
  gmp_dir=
  witness_archive=
  if [ -n "$prepared" ]; then
    [ ! -d "$prepared/gmp" ] || gmp_dir=$prepared/gmp
    [ ! -f "$prepared/witness/libiamreal_witness.a" ] || witness_archive=$prepared/witness/libiamreal_witness.a
  fi

  if [ -z "$gmp_dir$witness_archive" ] ||
    ! (IAMREAL_PREBUILT_GMP_DIR="$gmp_dir" IAMREAL_PREBUILT_WITNESS="$witness_archive" \
      compile_witness "$native/prepared-witness" "$@" &&
      mv "$native/prepared-witness" "$native/witness"); then
    IAMREAL_PREBUILT_GMP_DIR= IAMREAL_PREBUILT_WITNESS= \
      compile_witness "$native/witness" "$@"
  fi

  if [ -n "${IAMREAL_ANDROID_NATIVE_CACHE_STAGE:-}" ]; then
    python3 "$here/native-cache.py" stage "$IAMREAL_ANDROID_NATIVE_CACHE_STAGE" "$abi" "$native/witness" "$circuits" ||
      echo "build-native: could not stage $abi native inputs for caching" >&2
  fi
)

if [ "$abi" = host ]; then
  [ $# -eq 2 ] || { echo "build-native: host <out-dir>" >&2; exit 1; }
  out=$2
  : "${JAVA_HOME:?build-native: JAVA_HOME is not set}"
  use_testing
  prepare_output
  IAMREAL_PREBUILT_GMP_DIR= IAMREAL_PREBUILT_WITNESS= \
    "$core/prover/native/build.sh" "$circuits" "$native/witness"
  build_core
  case "$(uname -s)" in
    Darwin)
      "${CC:-cc}" -shared -fPIC -O2 -Wall -Wextra -Werror $testing_flag -I "$core/include" -I "$core/prover/native" -I "$JAVA_HOME/include" -I "$JAVA_HOME/include/darwin" \
        -o "$out/libiamreal_device_core_jni.dylib" "$here/jni/iamreal_device_core_jni.c" \
        "$core/target/release/libiamreal_device_core.a" "$native/witness/libiamreal_key_mapping.a" -lc++ -liconv -lm -lz
      ;;
    Linux)
      "${CC:-cc}" -shared -fPIC -O2 -Wall -Wextra -Werror $testing_flag -I "$core/include" -I "$core/prover/native" -I "$JAVA_HOME/include" -I "$JAVA_HOME/include/linux" \
        -o "$out/libiamreal_device_core_jni.so" "$here/jni/iamreal_device_core_jni.c" \
        "$core/target/release/libiamreal_device_core.a" "$native/witness/libiamreal_key_mapping.a" -lstdc++ -lgcc_s -lutil -lrt -lpthread -lm -ldl -lz
      ;;
    *) echo "build-native: no host build for this machine" >&2; exit 1 ;;
  esac
  exit 0
fi

case $# in
  3) ;;
  4) [ "$4" = test-issuers ] || { echo "build-native: the fourth word is test-issuers or nothing" >&2; exit 1; }
     use_testing ;;
  *) echo "build-native: <abi> <api> <out-dir> [test-issuers]" >&2; exit 1 ;;
esac
api=$2
out=$3
case $api in
  *[!0-9]* | "") echo "build-native: the API level is not a number" >&2; exit 1 ;;
esac
case $abi in
  arm64-v8a) triple=aarch64-linux-android ;;
  x86_64) triple=x86_64-linux-android ;;
  *) echo "build-native: not arm64-v8a, x86_64 or host" >&2; exit 1 ;;
esac
: "${ANDROID_NDK_ROOT:?build-native: ANDROID_NDK_ROOT is not set}"
case "$(uname -s)" in
  Darwin) ndk_host=darwin-x86_64 ;;
  Linux) ndk_host=linux-x86_64 ;;
  *) echo "build-native: no NDK for this machine" >&2; exit 1 ;;
esac
ndk_bin=$ANDROID_NDK_ROOT/toolchains/llvm/prebuilt/$ndk_host/bin
cc=$ndk_bin/$triple$api-clang
cxx=$ndk_bin/$triple$api-clang++
ar=$ndk_bin/llvm-ar
[ -x "$cc" ] || { echo "build-native: the NDK has no API level $api for $triple" >&2; exit 1; }

# cc-rs reads CC_<target> and AR_<target>, with the target's dashes as underscores.
cc_target=$(printf %s "$triple" | tr - _)
export "CC_$cc_target=$cc" "AR_$cc_target=$ar"

prepare_output
# The generic GMP build has no assumptions about CPU assembly or a host running
# the resulting binaries during configure.
build_witness --host="$triple" --disable-assembly
build_core --target "$triple"

# No -llog. Stop at link time for missing functions and align for 16 KiB pages.
"$cxx" -shared -static-libstdc++ -fPIC -O2 -Wall -Wextra -Werror \
  $testing_flag -I "$core/include" -I "$core/prover/native" -o "$out/libiamreal_device_core_jni.so" \
  -x c "$here/jni/iamreal_device_core_jni.c" -x none "$core/target/$triple/release/libiamreal_device_core.a" \
  "$native/witness/libiamreal_key_mapping.a" -lm -ldl -lz \
  -Wl,--gc-sections -Wl,--version-script="$here/jni/exports.map" -Wl,-z,defs -Wl,-z,max-page-size=16384 -s
