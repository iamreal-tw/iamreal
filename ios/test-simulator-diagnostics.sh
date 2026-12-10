#!/bin/bash
# Keep the hosted simulator's result bundles and relevant macOS crash reports.
set -eu
runner_temp=${1:?give the runner temporary directory}
evidence="$runner_temp/ios-failure"
mkdir -p "$evidence"
for bundle in "$runner_temp"/ios-mask-*.xcresult "$runner_temp"/ios-flow*.xcresult; do
    if [ -d "$bundle" ]; then cp -R "$bundle" "$evidence/"; fi
done
for reports in "$HOME/Library/Logs/DiagnosticReports" /Library/Logs/DiagnosticReports; do
    if [ -d "$reports" ]; then
        find "$reports" -type f \( -name 'IamrealApp*.ips' -o -name '*CoreSimulatorService*.ips' -o -name 'launchd_sim*.ips' -o -name 'JetsamEvent*.ips' \) -exec cp {} "$evidence/" \; || true
    fi
done
