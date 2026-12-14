#!/bin/bash
set -euo pipefail
snapshot="$RUNNER_TEMP/jvm-baseline"
if [[ "$1" = start ]]; then
    mkdir "$snapshot"
    cp -a ../device-core/target "$HOME/.gradle" "$HOME/.cargo/registry" "$snapshot/"
    mkdir -p "$HOME/.gradle/init.d"
    cp timings.gradle "$HOME/.gradle/init.d/jvm-timings.gradle"
    nproc
    free -m
    date +%s%3N
    exit
fi
date +%s%3N
python3 jvm-report.py
if [[ "$1" = debug || "$1" = cc ]]; then
    echo "JVM_PHASE rerun-forks"
    "$JAVA_HOME/bin/java" -version
    bash ../.github/workflows/gradle-retry.sh ./gradlew --no-daemon :app:testDebugUnitTest --rerun -I forks.gradle --profile
    python3 jvm-report.py
fi
rm -rf .gradle build app/build .kotlin ../device-core/target "$HOME/.gradle" "$HOME/.cargo/registry"
mv "$snapshot/target" ../device-core/
mv "$snapshot/.gradle" "$HOME/"
mv "$snapshot/registry" "$HOME/.cargo/"
case "$1" in
    debug) args=(:app:testDebugUnitTest);;
    forks) args=(:app:test -I forks.gradle);;
    cc) args=(:app:test --configuration-cache);;
esac
echo "JVM_PHASE $1"
date +%s%3N
bash ../.github/workflows/gradle-retry.sh ./gradlew --no-daemon "${args[@]}" --profile
date +%s%3N
python3 jvm-report.py
