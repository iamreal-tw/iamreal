#!/usr/bin/env bash
# The maintainer's daily re-verification of one proof log (ADR-0025), from its
# first record: run by each job of reverify.yml. Plain bash; what verifies
# is iamreal-verify (cmd/iamreal-verify), the command anyone runs, reading
# the published files and nothing else.
#
#   reverify.sh <test|production> <the address of the published files>
#
# Reads from the environment:
#   RUNNER_TEMP              where the verifier, keys and output go
#   IAMREAL_VERIFY           iamreal-verify (default: $RUNNER_TEMP/iamreal-verify)
#   IAMREAL_SPARTAN_VERIFY   override for $RUNNER_TEMP/spartan-verify/release/spartan-verify
#   IAMREAL_SPARTAN_KEY_DIR  override for $RUNNER_TEMP/card-proof/vk
#
# iamreal-verify does the four things of ADR-0025 in one run: every record
# (its spelling, its proof, the record rules) with the fingerprints and hash
# lists published; every CRL of the archive against its index; every log
# file downloaded again, which is the hash of the old ones; the card state
# file against the state it computes. Besides those four, it compares the
# declaration summary with the one it writes. Its lines on standard error, which
# name each problem, go to the run's log as they come. Its standard output
# lists every record and every card: it is kept in a file, and printed here
# are its first lines (valid or broken at which line, how many records, the
# fingerprint) and each record that is not valid.
#
# Ends with iamreal-verify's exit code, or 2 if the verifier passed but
# the randomness check was incomplete, or saving or signaling its
# diagnostics failed:
#   0  it passed
#   1  it did not pass: the maintainer does what ADR-0025 says
#   2  it could not be checked (a file could not be read): not a failure of
#      the proof log (ADR-0025), and the next run starts over
#   any other: iamreal-verify did not run to its end (not found, killed)
# The last line says which, and how long the run took: past an hour, the
# maintainer opens a ticket for the progress file (.github/docs/README.md).
set -uf -o pipefail
export LC_ALL=C

if [ "$#" -ne 2 ] || [ -z "${RUNNER_TEMP:-}" ]; then
  echo "usage: reverify.sh <test|production> <the address of the published files>, with RUNNER_TEMP set" >&2
  exit 2
fi
proof_log=$1
data=$2
verify=${IAMREAL_VERIFY:-$RUNNER_TEMP/iamreal-verify}

spartan=${IAMREAL_SPARTAN_VERIFY:-$RUNNER_TEMP/spartan-verify/release/spartan-verify}
keys=${IAMREAL_SPARTAN_KEY_DIR:-$RUNNER_TEMP/card-proof/vk}

out=$RUNNER_TEMP/reverify-$proof_log.txt
diagnostics=$RUNNER_TEMP/reverify-$proof_log.stderr.txt
start=$(date +%s)
"$verify" -spartan-verify "$spartan" -vk-dir "$keys" -proof-log "$proof_log" -data "$data" 2>&1 > "$out" | tee "$diagnostics" >&2
status=( "${PIPESTATUS[@]}" )
code=${status[0]}
incomplete=false
if [ "$code" -eq 0 ] && [ "${status[1]}" -ne 0 ]; then
  code=2
  incomplete=true
fi
seconds=$(( $(date +%s) - start ))

head -n 3 "$out"
grep -E '^  [0-9]+ invalid ' "$out" || true

# Return whether to signal a repetition, after checking the whole diagnostics
# file and accounting for every record in a successful run.
read_randomness_diagnostics() {
  local first_line records_line records messages line summary= repeated=false
  # These bounds keep the sum of two counters within signed 64-bit arithmetic.
  local decimal='(0|[1-9][0-9]{0,17})'
  local summary_pattern="^iamreal-verify: proof randomness: $decimal verified, $decimal checked, $decimal retransmitted, $decimal incomplete$"

  { IFS= read -r first_line && IFS= read -r records_line; } < "$out" || return 2
  [ "$first_line" = "log file: valid" ] || return 2
  [[ $records_line =~ ^records:\ $decimal$ ]] || return 2
  records=${BASH_REMATCH[1]}

  # grep without -q reads to EOF and reports an I/O error even after a match.
  messages=$(grep -aE '^iamreal-verify: (proof randomness: |proof randomness check incomplete for record |warning: repeated proof randomness: )' "$diagnostics")
  case $? in
    0|1) ;;
    *) return 2 ;;
  esac
  while IFS= read -r line; do
    case "$line" in
      "iamreal-verify: proof randomness check incomplete for record "*) return 2 ;;
      "iamreal-verify: warning: repeated proof randomness: "*) repeated=true ;;
      "iamreal-verify: proof randomness: "*)
        [ -z "$summary" ] || return 2
        summary=$line
        ;;
    esac
  done <<< "$messages"

  if [ "$records" != 0 ] || [ -n "$summary" ]; then
    [[ $summary =~ $summary_pattern ]] || return 2
    [[ ${BASH_REMATCH[1]} == "$records" && ${BASH_REMATCH[4]} == 0 ]] || return 2
    (( BASH_REMATCH[2] + BASH_REMATCH[3] == records )) || return 2
  fi
  printf '%s\n' "$repeated"
}

# An incomplete randomness check takes precedence over a repetition warning.
if [ "$code" -eq 0 ]; then
  if ! repeated=$(read_randomness_diagnostics); then
    code=2
    incomplete=true
  elif [ "$repeated" = true ] && [ -n "${GITHUB_OUTPUT:-}" ]; then
    printf 'repeated-randomness=true\n' >> "$GITHUB_OUTPUT" || code=2
  fi
fi

case $code in
  0) verdict="passed" ;;
  1) verdict="DID NOT PASS (the lines above say which record or file, and what; ADR-0025 says what the maintainer does)" ;;
  2)
    if [ "$incomplete" = true ]; then
      verdict="could not be checked (proof randomness check incomplete; see diagnostics above)"
    else
      verdict="could not be checked (not a failure of the proof log; the next run starts over)"
    fi
    ;;
  *) verdict="did not run to its end (iamreal-verify was not found or was stopped; nothing is known about the proof log)" ;;
esac
echo "reverify: the $proof_log proof log at $data $verdict: exit code $code, $seconds seconds"
if [ "$seconds" -gt 3600 ]; then
  echo "reverify: more than an hour: open a ticket for the progress file (.github/docs/README.md)"
fi
exit "$code"
