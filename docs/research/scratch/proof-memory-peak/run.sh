#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 6 ]]; then
    echo 'usage: run.sh PROBE VARIANT ARTIFACTS NEW_RESULTS_DIR THREADS RUNS' >&2
    exit 2
fi
probe=$1
variant=$2
artifacts=$3
threads=$5
runs=$6
[[ "$variant" == baseline || "$variant" == release-fold || "$variant" == release-fold-exact-key ]]
[[ "$threads" == 1 || "$threads" == 6 ]]
[[ "$runs" =~ ^[1-9][0-9]*$ ]]
if [[ ! -f "$probe.variant" || $(< "$probe.variant") != "$variant" ]]; then
    echo "probe was not built for variant $variant" >&2
    exit 2
fi
fixture=$(dirname -- "$probe")/circuits/card-proof/fixture.py
mkdir -- "$4"
out=$(cd -- "$4" && pwd)

load() {
    uptime | awk '{print $(NF-2) "," $(NF-1) "," $NF}'
}

python3 "$fixture" g2-leaf "$out/G2"
python3 "$fixture" g3-leaf "$out/G3"
echo 'variant,family,threads,run,started_utc,load_1,load_5,load_15,end_load_1,end_load_5,end_load_15,ru_maxrss' > "$out/runs.csv"
for (( trial=1; trial <= runs; trial++ )); do
    for family in G2 G3; do
        name="$family-$trial"
        echo "$variant $family $threads threads run $trial" >&2
        started=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
        before=$(load)
        "$probe" "$family" "$threads" "$out/$family" "$artifacts" "$out/$name.bin" \
            > "$out/$name.csv" 2> "$out/$name.log"
        after=$(load)
        peak=$(sed -n 's/^ru_maxrss=//p' "$out/$name.log")
        [[ "$peak" =~ ^[1-9][0-9]*$ ]]
        printf '%s\n' "$variant,$family,$threads,$trial,$started,$before,$after,$peak" >> "$out/runs.csv"
    done
done
