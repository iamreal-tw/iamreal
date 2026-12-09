#!/usr/bin/env bash
# The Android emulator of android-flow.yml (#911), on a GitHub Linux runner:
# downloads the emulator, the system image (Android 10, API 29, x86_64, the
# version android/README.md names) and the platform tools, each checked
# against the SHA-256 below before it is unpacked, makes an AVD of the
# settings avdmanager gives the one of android/README.md, and starts it. Ends
# when the system has booted.
#
# Usage: android-emulator.sh <directory> <the emulator's log>
# It unpacks an SDK of its own into <directory>/sdk: nothing the runner's
# image carries is used, so what is tested on does not change with it.
set -euo pipefail

dir=$1
log=$2
sdk=$dir/sdk
port=5554
from=https://dl.google.com/android/repository

# <SHA-256> <path under $from> <directory it is unpacked into>
fetch() {
  local archive
  archive=$dir/$(basename "$2")
  curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
    --retry 5 --retry-delay 10 --retry-all-errors --connect-timeout 30 \
    --speed-limit 1024 --speed-time 60 --output "$archive" "$from/$2"
  echo "$1  $archive" | sha256sum --check --strict
  mkdir -p "$3"
  unzip -q "$archive" -d "$3"
  rm "$archive"
}

mkdir -p "$sdk/platforms"
# Emulator 37.3.10, platform tools 37.0.3, system image revision 8.
fetch a4405349d8a9c52136ab7861e5331dc40e85574bd91cb8889a298a2ff4c52e26 emulator-linux_x64-16970787.zip "$sdk"
fetch 214548146cadb2ca3508143d8a1d4be4c59de5bb837253e3ede89ed74cf450d1 platform-tools_r37.0.3-linux.zip "$sdk"
fetch b5c3fda1f4b4931c30518d342e4ad5f7464945e0cdced3538d4ff2e12f7bf201 sys-img/android/x86_64-29_r08-linux.zip "$sdk/system-images/android-29/default"

export ANDROID_HOME=$sdk ANDROID_SDK_ROOT=$sdk ANDROID_AVD_HOME=$dir/avd
mkdir -p "$ANDROID_AVD_HOME/iamreal-api29.avd"
printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-29\n' "$ANDROID_AVD_HOME/iamreal-api29.avd" > "$ANDROID_AVD_HOME/iamreal-api29.ini"
cat > "$ANDROID_AVD_HOME/iamreal-api29.avd/config.ini" <<'INI'
PlayStore.enabled=no
abi.type=x86_64
avd.ini.encoding=UTF-8
disk.dataPartition.size=4G
hw.audioInput=no
hw.audioOutput=no
hw.battery=yes
hw.cpu.arch=x86_64
hw.cpu.ncore=4
hw.keyboard=no
hw.lcd.density=160
hw.lcd.height=640
hw.lcd.width=320
hw.mainKeys=yes
# A 2 GiB emulator can kill the instrumented prover while it is working.
hw.ramSize=4G
image.sysdir.1=system-images/android-29/default/x86_64/
tag.display=Default Android System Image
tag.id=default
target=android-29
vm.heapSize=32M
INI

# The runner's user is not in the group that may use KVM.
sudo chmod 666 /dev/kvm
"$sdk/emulator/emulator" -accel-check

nohup "$sdk/emulator/emulator" -avd iamreal-api29 -port "$port" -skin 1080x2280 -timezone Asia/Taipei \
  -no-window -no-audio -no-snapshot -no-boot-anim -no-metrics -gpu swiftshader > "$log" 2>&1 < /dev/null &
pid=$!

adb=$sdk/platform-tools/adb
on() { "$adb" -s "emulator-$port" "$@"; }
# Waits until the system has booted, five minutes at most.
booted() {
  for _ in $(seq 150); do
    if ! kill -0 "$pid" 2> /dev/null; then
      echo "::error::the emulator ended before it booted"
      tail -50 "$log"
      exit 1
    fi
    if [ "$(on shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ]; then return; fi
    sleep 2
  done
  echo "::error::the emulator did not boot in five minutes"
  tail -50 "$log"
  exit 1
}
# The most memory the system's own start of the apps' process (zygote) was given for Java objects: its first -Xmx in the log.
heap() {
  local all
  all=$(on logcat -d -s zygote64:I)
  grep -oE -m1 -e '-Xmx[0-9]+[mk]' <<< "$all" || echo "no -Xmx in the log"
}

booted
echo "booted after $SECONDS seconds, the downloads included; $(heap)"
# The emulator hands dalvik.vm.heapsize to the system while it boots. When zygote starts before that, every app has 16 MiB (its default), and
# the app's files of the proof do not fit (one run of ten, #911). The property is there now: zygote is started once more, always.
# A root request can lose its connection while adbd restarts. Ask again only when the
# emulator answers as an unprivileged user. If its transport stays offline, reconnect it once.
# ADB can answer OK with "device not found" when there is no transport to reconnect yet.
root_adb() { timeout --kill-after=2 5 "$adb" -s "emulator-$port" "$@"; }
rooted() {
  local deadline=$((SECONDS + 60)) user reply missing=0 reconnected=0
  while (( SECONDS < deadline )) && kill -0 "$pid" 2> /dev/null; do
    if user=$(root_adb shell id -u 2> /dev/null | tr -d '\r'); then
      if [ "$user" = 0 ]; then return 0; fi
      missing=0
      if [[ "$user" =~ ^[0-9]+$ ]]; then root_adb root || true; fi
    elif (( ++missing == 3 && !reconnected )); then
      missing=0
      echo "adbd has not answered three probes; asking ADB to reconnect emulator-$port"
      if reply=$(root_adb reconnect); then
        echo "$reply"
        if [[ "$reply" == "reconnecting emulator-$port ["* ]]; then reconnected=1; fi
      fi
    fi
    sleep 2
  done
  echo "::error::adbd did not become root during emulator startup"
  timeout --kill-after=2 5 "$adb" devices -l || true
  tail -50 "$log"
  return 1
}
rooted
on logcat -c
on shell 'stop; setprop sys.boot_completed 0; start'
booted
got=$(heap)
want=-Xmx$(on shell getprop dalvik.vm.heapsize | tr -d '\r')
echo "started again after $SECONDS seconds; $got"
if [ "$got" != "$want" ]; then
  echo "::error::the apps of the emulator have $got, not $want"
  exit 1
fi
on shell getprop ro.build.fingerprint
