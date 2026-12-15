#!/bin/sh
# Checks a built IamrealApp.app, and the sources it was built from, against
# what issue #168 and ADR-0036 require of every build. The last build phase
# of the app target runs it, so a build that fails a check fails.
#
#   ./check-app.sh <path to IamrealApp.app>
#
# What it checks:
# - the app is the one of ADR-0036 its configuration makes: Debug the
#   development build, tw.iamreal.app.dev, Release the production app,
#   tw.iamreal.app, TestApp the test app, tw.iamreal.app.test; the name
#   under its icon is the one design/copy/app.md gives that app; its build
#   number is in that app's range (ADR-0036, "測試網站的最低版本"; README.md):
#   the production app's below 1,000,000, the test app's from 1,000,000 to
#   below 2,000,000, the development build's 2,000,000; the test app and the
#   development build always talk to the test site, and the production app
#   to the production site: the addresses of its site in its executable and
#   none of the other site's;
# - its entitlements are that app's (#532): TAG to read a card, and the app
#   domain of its site, app.iamreal.tw for the production app,
#   test-app.iamreal.tw for the test app and none for the development
#   build: the file the configuration signs with, and what the app carries
#   when it carries any;
# - only FaceLink.swift can receive an opening URL (#1050), and the app
#   registers no URL scheme of its own (#92);
# - iPhone only;
# - both witness files and decompressed proving keys match the circuit
#   digests, and the copy, fonts and motion match the repository;
# - the app carries its privacy manifest, PrivacyInfo.xcprivacy, as
#   App/PrivacyInfo.xcprivacy writes it; it says the app does not track;
#   and the required reason APIs it declares are the ones the app uses, no
#   more and no fewer (issue #445; the list below);
# - nothing in the app links AdSupport or AppTrackingTransparency, the app
#   embeds no framework and the project names no Swift package;
# - the sources (App/) do not read identifierForVendor and write nothing to
#   a log or to standard output, and neither do the libraries of device-core/
#   (so a release build logs nothing of its own);
# - the sources reach C only through App/Bridge.h: it is the app's
#   bridging header includes only the core, the public-key mapping helper
#   and the system's process-memory API. The tests have one of
#   their own, Tests/Bridge.h, which is one #include of the header of the
#   library of the tests;
# - only a Debug build for the simulator is linked with the library of the
#   tests: any other app has no idc_testing_session_open, the function
#   that opens a session trusting issuer keys other than MOICA's
#   (build-core.sh).
#
# What it does not see: what Rust prints when the core panics (README.md, on logs), a required reason API
# reached in a way the names it looks for do not show, whether the reason
# the privacy manifest gives for an API is the true one, and anything a
# later change hides from these patterns. It guards against slips; it does not
# replace reading the change.
#
# IAMREAL_APP_SOURCES, IAMREAL_TEST_SOURCES, IAMREAL_PROJECT_FILE and
# IAMREAL_CONFIG_DIR replace the sources, the tests' sources, the project
# file and the directory of .xcconfig files it reads: check-app-test.sh
# uses them. Xcode hands it CONFIGURATION and IAMREAL_ENVIRONMENT; run by
# hand without them, it takes the app for a Debug build and the environment
# for the one of its configuration.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
repo=$here/..
app=${1:?usage: check-app.sh <path to IamrealApp.app>}
app=${app%/}
sources=${IAMREAL_APP_SOURCES:-$here/App}
tests=${IAMREAL_TEST_SOURCES:-$here/Tests}
project=${IAMREAL_PROJECT_FILE:-$here/IamrealApp.xcodeproj/project.pbxproj}
config=${IAMREAL_CONFIG_DIR:-$here/Config}
problems=0
tmp_entitlements=$(mktemp)
trap 'rm -f "$tmp_entitlements"' EXIT

problem() {
  echo "check-app: $*" >&2
  problems=1
}

plist() {
  plutil -extract "$1" raw -o - "$app/Info.plist" 2>/dev/null || true
}

# Every Mach-O file of the app itself: the executable and, in a debug build,
# the libraries Xcode splits it into. Not PlugIns/, where the tests go.
binaries=$(find "$app" -path "$app/PlugIns" -prune -o -type f -print | while read -r f; do
  if xcrun otool -h "$f" 2>/dev/null | grep -q "Mach header"; then echo "$f"; fi
done)
[ -n "$binaries" ] || problem "no executable in $app"

# Whether some executable of the app has these bytes in it.
executable_has() {
  echo "$binaries" | while read -r f; do
    if LC_ALL=C grep -q -a -F -- "$1" "$f"; then echo yes; fi
  done | grep -q yes
}

# The build the configuration makes (ADR-0036). Xcode hands the
# configuration to this script; run by hand, it goes by Debug, which is what
# the tests run in.
case ${CONFIGURATION-Debug} in
  Debug) want=tw.iamreal.app.dev build="開發用 build" lowest=2000000 highest=2000000 entitlements=IamrealAppDev.entitlements domains= environment=IAMREAL_ENV_TEST ;;
  Release) want=tw.iamreal.app build="正式 app" lowest=1 highest=999999 entitlements=IamrealAppProduction.entitlements domains=applinks:app.iamreal.tw environment=IAMREAL_ENV_PRODUCTION ;;
  TestApp) want=tw.iamreal.app.test build="測試 app" lowest=1000000 highest=1999999 entitlements=IamrealApp.entitlements domains=applinks:test-app.iamreal.tw environment=IAMREAL_ENV_TEST ;;
  *) want= build= lowest= highest= entitlements= domains= environment= ; problem "the configuration is $CONFIGURATION, not Debug (the development build), Release (the production app) or TestApp (the test app)" ;;
esac
identifier=$(plist CFBundleIdentifier)
if [ -n "$want" ] && [ "$identifier" != "$want" ]; then
  problem "the identifier is $identifier, not $want: a ${CONFIGURATION-Debug} build is the $build of ADR-0036"
fi
# The build number in the app's range: the test site's lowest version
# (ADR-0035) only tells Android from iOS, so on launch day it goes up to
# 1,000,000 and stops the production app's builds from before launch, and
# none of the test app's or the development build's.
number=$(plist CFBundleVersion)
if [ -n "$lowest" ]; then
  if ! echo "$number" | grep -q -E '^[1-9][0-9]{0,8}$' || [ "$number" -lt "$lowest" ] || [ "$number" -gt "$highest" ]; then
    if [ "$lowest" = "$highest" ]; then range=$lowest; else range="from $lowest to $highest"; fi
    problem "the build is $number, not $range, the build number of the $build (ADR-0036)"
  fi
fi
# The name under the icon: the first line in a code block under "### <build>"
# in the section "## 主畫面上的名稱" of design/copy/app.md. awk compares
# bytes: in a UTF-8 locale macOS's awk compares by collation, and takes
# the two headings for the same.
if [ -n "$build" ]; then
  written=$(LC_ALL=C awk -v build="### $build" '
    $0 == "## 主畫面上的名稱" { names = 1; next }
    names && $0 == build { here = 1; next }
    here && /^#/ { exit }
    here && $0 == "```" { getline; print; exit }
  ' "$repo/design/copy/app.md")
  name=$(plist CFBundleDisplayName)
  if [ -z "$written" ] || [ "$name" != "$written" ]; then
    problem "the name under the icon is $name, not \"$written\", the name design/copy/app.md gives the $build"
  fi
fi
# The test app and the development build always talk to the test site, and
# the production app to the production site (ADR-0036): the executable has
# the addresses of its site and none of the other's, the test site's app
# domain among them.
# Xcode hands the build settings to this script: the environment of Config/.
if [ -n "$environment" ]; then
  if [ "${IAMREAL_ENVIRONMENT-$environment}" != "$environment" ]; then
    problem "the environment is $IAMREAL_ENVIRONMENT, not $environment, the one of the $build"
  fi
  production_site="https://iamreal.tw https://data.iamreal.tw"
  test_site="https://test.iamreal.tw https://test-data.iamreal.tw test-app.iamreal.tw"
  if [ "$environment" = IAMREAL_ENV_PRODUCTION ]; then
    own="$production_site" other="$test_site" other_name="test site"
  else
    own="https://test.iamreal.tw https://test-data.iamreal.tw" other="$production_site" other_name="production site"
  fi
  for address in $own; do
    executable_has "$address" || problem "the executable does not have the address $address"
  done
  for address in $other; do
    if executable_has "$address"; then
      problem "the executable has the address of the $other_name, $address"
    fi
  done
fi

# The entitlements (#532): reading a card's TAG, and the app domain of the
# site the app talks to (ADR-0036, "app 網域跟著連的網站"), so that a link
# to any address of it opens the production app or the test app; the
# development build declares no domain. The production app and the test
# app each have an entitlements file of their own.
# The file is the configuration's: the one the project file names for it
# (CODE_SIGN_ENTITLEMENTS) and Xcode signs with, and, for the production
# app and the test app, the one the upload workflows sign the unsigned
# archive with ad hoc before the export (.github/workflows/upload-ios.yml).
# It holds these two and nothing else.
# What the app carries is checked too where it carries something: a build
# for the simulator has its entitlements in its executable, and a signed
# app in its signature; the archive archive.sh makes has neither.
domains_json() {
  if [ -n "$1" ]; then printf '["%s"]' "$1"; fi
}
# check_entitlements <plist of entitlements> <where they are>
check_entitlements() {
  got=$(plutil -extract 'com\.apple\.developer\.nfc\.readersession\.formats' json -o - "$1" 2>/dev/null || true)
  [ "$got" = '["TAG"]' ] || problem "$2: com.apple.developer.nfc.readersession.formats is ${got:-not there}, not [\"TAG\"]"
  got=$(plutil -extract 'com\.apple\.developer\.associated-domains' json -o - "$1" 2>/dev/null || true)
  if [ "$got" != "$(domains_json "$domains")" ]; then
    problem "$2: the associated domains are ${got:-none}, not ${domains:-none}, the ones of the $build (ADR-0036)"
  fi
}
if [ -n "$entitlements" ]; then
  if [ -n "${CODE_SIGN_ENTITLEMENTS-}" ] && [ "$CODE_SIGN_ENTITLEMENTS" != "Config/$entitlements" ]; then
    problem "the build is signed with $CODE_SIGN_ENTITLEMENTS, not Config/$entitlements, the entitlements of the $build"
  fi
  file=$config/$entitlements
  if [ ! -f "$file" ]; then
    problem "no Config/$entitlements, the entitlements of the $build"
  else
    check_entitlements "$file" "Config/$entitlements"
    # One key a line, as plutil writes the top of a dictionary.
    keys=$(plutil -convert xml1 -o - "$file" | sed -n 's|^	<key>\(.*\)</key>$|\1|p' | sort | tr '\n' ' ')
    want_keys=com.apple.developer.nfc.readersession.formats
    [ -z "$domains" ] || want_keys="com.apple.developer.associated-domains $want_keys"
    [ "$keys" = "$want_keys " ] || problem "Config/$entitlements has the entitlements [ $keys], not [ $want_keys ]"
  fi
  if xcrun segedit "$app/$(plist CFBundleExecutable)" -extract __TEXT __entitlements "$tmp_entitlements" 2>/dev/null && [ -s "$tmp_entitlements" ]; then
    check_entitlements "$tmp_entitlements" "the entitlements in the executable"
  elif codesign -d --entitlements - --xml "$app" > "$tmp_entitlements" 2>/dev/null && [ -s "$tmp_entitlements" ]; then
    check_entitlements "$tmp_entitlements" "the entitlements of the app's signature"
  fi
fi
# The project file names each app's file once, for its configuration (Debug,
# Release, TestApp), in the app's target; the tests' target and Config/ name
# none.
signed_with=$(grep -h -E 'CODE_SIGN_ENTITLEMENTS' "$project" "$config"/*.xcconfig | tr -d '\t' | sort | uniq -c | tr -s ' ' | sed 's/^ //')
want_signed='1 CODE_SIGN_ENTITLEMENTS = Config/IamrealApp.entitlements;
1 CODE_SIGN_ENTITLEMENTS = Config/IamrealAppDev.entitlements;
1 CODE_SIGN_ENTITLEMENTS = Config/IamrealAppProduction.entitlements;'
[ "$signed_with" = "$want_signed" ] || problem "the project does not sign Debug with Config/IamrealAppDev.entitlements, Release with Config/IamrealAppProduction.entitlements and TestApp with Config/IamrealApp.entitlements: $signed_with"

# The library of the tests, in a Debug build for the simulator only: its
# function, and the bytes device-core/ marks that library with. Xcode hands
# the configuration to this script; run by hand, on an app whose
# configuration it cannot know, it goes by the platform alone.
platforms=$(plutil -extract CFBundleSupportedPlatforms json -o - "$app/Info.plist" 2>/dev/null || true)
if [ "$platforms" != '["iPhoneSimulator"]' ] || [ "${CONFIGURATION-Debug}" != Debug ]; then
  for mark in idc_testing_session_open iamreal-device-core:testing-issuer-keys; do
    if executable_has "$mark"; then
      problem "an app for $platforms, configuration ${CONFIGURATION-unknown}, is linked with the library of the tests: its executable has $mark"
    fi
  done
fi

# No scheme of its own (#92): the app is opened only by the https links of
# its app domain.
if plutil -extract CFBundleURLTypes json -o - "$app/Info.plist" > /dev/null 2>&1; then
  problem "Info.plist registers a URL scheme (CFBundleURLTypes): the app is opened only by the links of its app domain (#92)"
fi

# iPhone only.
family=$(plutil -extract UIDeviceFamily json -o - "$app/Info.plist" 2>/dev/null || true)
[ "$family" = "[1]" ] || problem "UIDeviceFamily is $family, not [1] (iPhone only)"

# The files the app carries.
while read -r name source; do
  if ! cmp -s "$app/$name" "$repo/$source"; then
    problem "$name in the app is not $source"
  fi
done <<LIST
card-proof.json design/copy/card-proof.json
app.json design/copy/app.json
GenRyuMin2TW-B.otf design/fonts/GenRyuMin2TW-B.otf
hang.json design/motion/hang.json
sense.json design/motion/sense.json
LIST
while read -r want name; do
  case "$name" in
    *.dat) got=$(shasum -a 256 "$app/$name" 2>/dev/null | cut -d ' ' -f 1) ;;
    *.proving.key)
      name="$name.gz"
      got=$(python3 "$here/check-proving-key.py" "$app/$name") || got=
      ;;
    *) continue ;;
  esac
  [ "$got" = "$want" ] || problem "$name in the app does not match circuits/card-proof/artifacts.sha256"
done < "$repo/circuits/card-proof/artifacts.sha256"

# The privacy manifest (issue #445). Apple's list of required reason APIs
# has five categories ("Describing use of required reason API",
# https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api);
# for each, what counts here as the app using it:
#   UserDefaults     the sources (App/) name UserDefaults
#   FileTimestamp    an executable of the app refers to stat, fstat, fstatat,
#                    lstat or one of the getattrlist functions (device-core/
#                    links them in: Rust's standard library and the key mapper),
#                    or the sources name a file's creation or modification date
#   SystemBootTime   an executable refers to mach_absolute_time, or the
#                    sources name systemUptime
#   DiskSpace        an executable refers to statfs, statvfs, fstatfs or
#                    fstatvfs, or the sources name a volume's capacity or
#                    the file system's size
#   ActiveKeyboards  the sources name activeInputModes
# getattrlist counts for FileTimestamp only: nothing here asks it for disk
# space. What this does not see: an API reached in a way these names do not
# show, and whether the reason written for a category is the true one.
manifest=$app/PrivacyInfo.xcprivacy
manifest_source=$sources/PrivacyInfo.xcprivacy
if [ ! -f "$manifest" ]; then
  problem "the app has no PrivacyInfo.xcprivacy, its privacy manifest"
elif [ "$(plutil -convert xml1 -o - "$manifest" 2>/dev/null)" != "$(plutil -convert xml1 -o - "$manifest_source" 2>/dev/null)" ]; then
  problem "PrivacyInfo.xcprivacy in the app is not App/PrivacyInfo.xcprivacy"
else
  [ "$(plutil -extract NSPrivacyTracking raw -o - "$manifest" 2>/dev/null)" = false ] || problem "PrivacyInfo.xcprivacy does not say NSPrivacyTracking is false"
  [ "$(plutil -extract NSPrivacyTrackingDomains raw -o - "$manifest" 2>/dev/null)" = 0 ] || problem "PrivacyInfo.xcprivacy names tracking domains"
  declared=$(plutil -convert xml1 -o - "$manifest" | sed -n 's|.*<string>NSPrivacyAccessedAPICategory\([A-Za-z]*\)</string>.*|\1|p' | sort | tr '\n' ' ')
  imported=$(echo "$binaries" | while read -r f; do xcrun nm -u "$f" 2>/dev/null; done | sed -e 's/^ *//' -e 's/\$.*//' | sort -u)
  imports() {
    printf '%s\n' "$imported" | grep -q -x -E "_($1)"
  }
  names() {
    grep -r -q -E "(^|[^A-Za-z0-9_])($1)([^A-Za-z0-9_]|\$)" --include='*.swift' "$sources"
  }
  used=
  if names "UserDefaults"; then used="$used UserDefaults"; fi
  if imports "stat|fstat|fstatat|lstat|getattrlist|getattrlistbulk|fgetattrlist|getattrlistat" || names "creationDate|modificationDate|fileModificationDate|contentModificationDateKey|creationDateKey"; then used="$used FileTimestamp"; fi
  if imports "mach_absolute_time" || names "systemUptime"; then used="$used SystemBootTime"; fi
  if imports "statfs|statvfs|fstatfs|fstatvfs" || names "volumeAvailableCapacity[A-Za-z]*Key|volumeTotalCapacityKey|systemFreeSize|systemSize"; then used="$used DiskSpace"; fi
  if names "activeInputModes"; then used="$used ActiveKeyboards"; fi
  # One word to a line, sorted, as `declared` is; no word, no line.
  used=$(printf '%s\n' $used | sed '/^$/d' | sort | tr '\n' ' ')
  [ "$declared" = "$used" ] || problem "PrivacyInfo.xcprivacy declares the required reason APIs [ $declared], and the app uses [ $used]"
fi

# No advertising identifier, no third-party code.
links=$(echo "$binaries" | while read -r f; do
  xcrun otool -L "$f" | grep -E "AdSupport|AppTrackingTransparency" | sed "s|^|${f#"$app"/} links |"
done | tr -s '\t\n' '  ')
[ -z "$links" ] || problem "$links"
[ ! -e "$app/Frameworks" ] || problem "the app embeds something in Frameworks/"
if grep -q -E "XCRemoteSwiftPackageReference|XCLocalSwiftPackageReference|XCSwiftPackageProductDependency" "$project"; then
  problem "the project names a Swift package"
fi

# The sources. Each pattern is an extended regular expression; B is what may
# stand before a name (the start of the line or a character that is not part
# of a name), so that fingerprint( is not print(.
B='(^|[^A-Za-z0-9_])'
forbidden() {
  why=$1
  where=$2
  shift 2
  [ -d "$where" ] || { problem "$where is not there"; return; }
  for pattern in "$@"; do
    found=$(grep -r -n -E -- "$pattern" "$where" || true)
    [ -z "$found" ] || problem "$why: $(printf '%s\n' "$found" | head -n 1)"
  done
}
forbidden "an identifier of the device or of advertising" "$sources" \
  'identifierForVendor|AdSupport|ASIdentifierManager|AppTrackingTransparency|ATTrackingManager'
forbidden "a log or standard output (a release build writes none)" "$sources" \
  "$B(print|debugPrint|dump|NSLog|os_log|os_signpost|Logger|printf|puts|fputs|fwrite|fatalError|preconditionFailure|assertionFailure)\\(" \
  "$B(OSLog|stdout|stderr)([^A-Za-z0-9_]|\$)" \
  'FileHandle\.standard'
# FaceLink.swift alone may receive a Universal Link to preselect a listed face
# (#1050). No other receiver or custom scheme is permitted (#92, #527).
urlReceiver="$B(onOpenURL)([^A-Za-z0-9_]|\$)"
found=$(find "$sources" -type f ! -path "$sources/FaceLink.swift" -exec grep -nH -E -- "$urlReceiver" {} + || true)
[ -z "$found" ] || problem "the opening URL received outside FaceLink.swift (#1050): $(printf '%s\n' "$found" | head -n 1)"
forbidden "the address the app was opened with read (#92)" "$sources" \
  "$B(onContinueUserActivity|handlesExternalEvents|NSUserActivity|NSUserActivityTypeBrowsingWeb|webpageURL|userActivity|URLContexts|openURLContexts|launchOptions|connectionOptions|UIApplicationDelegateAdaptor|UIApplicationDelegate|UIWindowSceneDelegate|UISceneDelegate|CFBundleURLTypes)([^A-Za-z0-9_]|\$)"
forbidden "C reached another way than App/Bridge.h" "$sources" \
  "@_silgen_name|@_cdecl|@_extern|$B(dlsym|dlopen|bbapi)"
# The standalone CRL builder writes its binary result to stdout. Cargo links
# the checks library into the app and builds this entry point only as a binary.
host_crl_builder="$repo/device-core/checks/src/bin/iamreal-crl-root.rs"
core_logging="$B(println|eprintln|print|eprint|dbg)!|$B(stdout|stderr)\\(\\)"
for crate in checks prover; do
  found=$(find "$repo/device-core/$crate/src" -type f ! -path "$host_crl_builder" -exec grep -nH -E -- "$core_logging" {} + || true)
  [ -z "$found" ] || problem "the core writes to standard output: $(printf '%s\n' "$found" | head -n 1)"
done

# C only through the expected headers in App/Bridge.h.
other=$(find "$sources" -type f \( -name '*.h' -o -name '*.c' -o -name '*.m' -o -name '*.mm' -o -name '*.cpp' -o -name '*.modulemap' \) ! -path "$sources/Bridge.h")
[ -z "$other" ] || problem "C, Objective-C or a module map in the sources other than Bridge.h: $(printf '%s\n' "$other" | head -n 1)"
if [ ! -f "$sources/Bridge.h" ]; then
  problem "no Bridge.h in the sources"
else
  code=$(grep -v -E '^[[:space:]]*(//.*)?$' "$sources/Bridge.h" || true)
  [ "$code" = '#include "iamreal_device_core.h"
#include "key_mapping.h"
#include <os/proc.h>' ] || problem "App/Bridge.h is more than the expected includes"
fi
if [ ! -f "$tests/Bridge.h" ]; then
  problem "no Bridge.h in the tests' sources"
else
  code=$(grep -v -E '^[[:space:]]*(//.*)?$' "$tests/Bridge.h" || true)
  [ "$code" = '#include "iamreal_device_core_testing.h"' ] || problem "Tests/Bridge.h is more than the #include of iamreal_device_core_testing.h"
fi
# The app's target has App/Bridge.h, the tests' target Tests/Bridge.h, and nothing else names a header.
headers=$(grep -h -E 'SWIFT_OBJC_BRIDGING_HEADER|MODULEMAP_FILE|OTHER_SWIFT_FLAGS|OTHER_CFLAGS' "$project" "$config"/*.xcconfig | tr -d '\t' | sort | uniq -c | tr -s ' ' | sed 's/^ //')
# Once in each of the three configurations (Debug, Release, TestApp) of each target.
want='3 SWIFT_OBJC_BRIDGING_HEADER = App/Bridge.h;
3 SWIFT_OBJC_BRIDGING_HEADER = Tests/Bridge.h;'
[ "$headers" = "$want" ] || problem "the bridging headers of the project and of Config/ are not App/Bridge.h for the app and Tests/Bridge.h for the tests: $headers"

exit $problems
