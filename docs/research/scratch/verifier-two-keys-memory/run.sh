#!/bin/bash
# Run the matrix under one heavy-lock slot. The image should be dedicated to this benchmark.
set -euo pipefail

if [ "$#" -ne 3 ] && [ "$#" -ne 5 ]; then
    echo "usage: run.sh IMAGE linux/ARCH OUTPUT.jsonl [TRIAL LIMIT_MIB]" >&2
    exit 2
fi

image=$1
platform=$2
output=$3
trials=(1 2 3)
limits=(6144 4096 3072)
if [ "$#" -eq 5 ]; then
    trials=("$4")
    limits=("$5")
fi
here=$(cd "$(dirname "$0")" && pwd)
image_id=$(docker image inspect --format '{{.Id}}' "$image")
scratch=$(mktemp -d)
cleanup() {
    if [ -s "$scratch/cid" ]; then
        docker rm -f "$(cat "$scratch/cid")" >/dev/null 2>&1 || true
    fi
    rm -rf "$scratch"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

: > "$output"
for trial in "${trials[@]}"; do
    for limit in "${limits[@]}"; do
        echo "$platform trial $trial, ${limit} MiB"
        code=0
        docker run --interactive --cidfile "$scratch/cid" --pull never --network none \
            --platform "$platform" --cpus 1 --memory "${limit}m" --memory-swap "${limit}m" \
            --env RAYON_NUM_THREADS=1 --entrypoint python3 "$image" -I - \
            < "$here/measure.py" > "$scratch/result" || code=$?
        oom=null
        if [ -s "$scratch/cid" ]; then
            container=$(cat "$scratch/cid")
            oom=$(docker inspect --format '{{.State.OOMKilled}}' "$container")
            docker rm "$container" >/dev/null
            rm "$scratch/cid"
        fi
        python3 - "$scratch/result" "$platform" "$image_id" "$trial" "$limit" "$code" "$oom" <<'PY' >> "$output"
import json
from pathlib import Path
import sys

path, platform, image_id, trial, limit, status, oom = sys.argv[1:]
raw = Path(path).read_text()
try:
    result = json.loads(raw)
except json.JSONDecodeError:
    result = {"stdout": raw}
entry = dict(platform=platform, image_id=image_id, trial=int(trial), limit_mib=int(limit),
             exit=int(status), docker_oom=json.loads(oom), result=result)
print(json.dumps(entry, separators=(",", ":")))
PY
        tail -n 1 "$output" | python3 -c 'import json,sys; d=json.load(sys.stdin); r=d["result"]; print(d["exit"], d["docker_oom"], r.get("outcome"), r.get("load_s"), {k:round(v["peak_current"]/2**20,1) for k,v in r.get("phases",{}).items()})'
        if [ "$code" -ne 0 ] && [ "$oom" = null ]; then
            exit "$code"
        fi
    done
done
