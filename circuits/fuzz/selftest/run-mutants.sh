#!/bin/bash
# Self-test of the fuzzer. Runs Noir-only cases (no circom) against the real
# circuits and against each mutant (selftest/make-mutants.sh): N random cases
# plus 40 cases of each focused mutation. The real circuits must give no
# finding; each mutant must give at least one. Runs the mutants the last
# make-mutants.sh listed in $FUZZ_WORK/mutants.list. Exits 1 if either does
# not hold, if a worker exits with an error, if a round ran fewer cases than
# that, or if there is no mutant (make-mutants.sh first). A worker that hangs has no
# timeout: stop it, and the round fails; run again.
set -u
F=$(cd "$(dirname "$0")/.." && pwd)
W=${FUZZ_WORK:-${TMPDIR:-/tmp}/circuits-fuzz}   # as make-mutants.sh
N=${1:-200}
OUT=$W/selftest-out
rm -rf "$OUT"; mkdir -p "$OUT"
FOCUS="chain:keyusage card:truncate-keep-tail sig:sig-plus-n chain:time chain:smt card:kind-swap chain:names chain:key card:scope-uppercase"
run() {
  name=$1; target=$2
  pids=; expected=0
  for i in 0 1 2 3; do
    node "$F/run.mjs" --seed "self-$name" --start $i --step 4 --count $((N / 4)) --id $i --no-circom --noir-target "$target" --out "$OUT/$name" > "$OUT/$name-w$i.log" 2>&1 &
    pids="$pids $!"; expected=$((expected + N / 4))
  done
  for fm in $FOCUS; do
    fam=${fm%%:*}; mut=${fm#*:}
    node "$F/run.mjs" --seed "self-$name-$mut" --count 40 --id f --only "$fam" --mutation "$mut" --no-circom --noir-target "$target" --out "$OUT/$name" > "$OUT/$name-$mut.log" 2>&1 &
    pids="$pids $!"; expected=$((expected + 40))
  done
  crashed=0
  for pid in $pids; do wait "$pid" || crashed=$((crashed + 1)); done
  n=$(cat "$OUT/$name"/results/*/*.jsonl 2>/dev/null | wc -l | tr -d ' ')
  f=$(ls "$OUT/$name/findings" 2>/dev/null | wc -l | tr -d ' ')
  by=$(cd "$OUT/$name/findings" 2>/dev/null && ls | sed -E 's/^self-[a-z0-9-]*-?([a-z0-9-]*)-[0-9]+\.json$/\1/' | sort | uniq -c | tr '\n' ' ')
  echo "$name: $n cases, $f with findings  [$by]"
  if [ "$crashed" != 0 ]; then
    echo "run-mutants: $name: $crashed worker(s) exited with an error (logs in $OUT)" >&2; failed=1
  fi
  if [ "$n" != "$expected" ]; then
    echo "run-mutants: $name: $n cases, expected $expected" >&2; failed=1
  fi
  if [ "$name" = baseline ] && [ "$f" != 0 ]; then
    echo "run-mutants: the real circuits gave $f finding(s)" >&2; failed=1
  elif [ "$name" != baseline ] && [ "$f" = 0 ]; then
    echo "run-mutants: mutant $name gave no finding" >&2; failed=1
  fi
}
failed=0
run baseline "$F/../noir/target"
mutants=0
if [ -f "$W/mutants.list" ]; then
  while read -r name; do
    [ -n "$name" ] || continue
    mutants=$((mutants + 1))
    run "$name" "$W/mutants/$name/target"
  done < "$W/mutants.list"
fi
[ "$mutants" != 0 ] || { echo "run-mutants: no mutant in $W/mutants.list; run make-mutants.sh first" >&2; failed=1; }
exit "$failed"
