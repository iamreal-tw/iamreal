"""Production gate (ADR-0029, #1607). Read-only; run from the tagged commit S.

S must still have a valid full verification (verified_commit.py), and the
newest completed run of the reviewed pairing entry that deployed S must have
uploaded S to both test sites and confirmed both effective versions. The
evidence is printed and written to the step summary for the approver.
"""
import datetime
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
from verified_commit import (ACTIVE_FROM, REPO, SHA, ApiError, Unknown, activated, git, jobs, pages,
                             passed, query, require, source)

UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
# The pairing for S follows S's verification. Runs created later are not read,
# neither as evidence nor as a veto, so an older tag (a rollback) is still found
# within a bounded listing.
WINDOW = 7 * 86400


def utc(seconds):
    return datetime.datetime.fromtimestamp(seconds, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def reviewed(run, eligible):
    # Only the reviewed entry on this repository's main. Anything else is
    # neither evidence nor a veto.
    return (run["repository"]["full_name"] == run["head_repository"]["full_name"] == REPO
            and run["path"] == ACTIVE_FROM and run["head_branch"] == "main"
            and run["event"] in ("workflow_run", "workflow_dispatch") and run["head_sha"] in eligible)


def pair_jobs(run, sha):
    # The entry deploys only at attempt 1, so its jobs are read from attempt 1,
    # also for a run re-run or still running. The job name is
    # "Pair <S> <web version> <studio version>"; a version is empty when that
    # site did not upload. The run's head_sha may differ from S.
    named = [j for j in jobs(run) if isinstance(j["name"], str)
             and re.fullmatch(rf"Pair {sha}(\s.*)?", j["name"], re.S)]
    require(len(named) <= 1, "conflicting_pairs")
    return named


def evidence(sha):
    require(re.fullmatch(SHA, sha), "invalid_commit")
    tip = git("rev-parse", "--verify", "refs/remotes/origin/main^{commit}").decode().strip()
    verified = query("exact", dict(main=tip, sha=sha))
    # T's progress at main does not matter: only S's own rounds are read.
    require(verified["state"] == "success", f"verification_{verified['state']}:{verified['reason']}")
    eligible = set(activated(tip))
    since = int(git("show", "-s", "--format=%ct", sha))
    runs = pages(f"workflows/{Path(ACTIVE_FROM).name}/runs?branch=main&created={utc(since)}..{utc(since + WINDOW)}",
                 "workflow_runs")
    found = []
    for run in runs:
        if reviewed(run, eligible):
            found += [(run, job) for job in pair_jobs(run, sha)]
    require(found, "no_pair")
    # The newest pairing of S decides. A later failure, one still running or a
    # re-run (whose listed result is not attempt 1's) is a fault to look into.
    run, job = max(found, key=lambda p: (p[0]["created_at"], p[0]["id"]))
    versions = re.fullmatch(rf"Pair {sha} ({UUID}) ({UUID})", job["name"])
    require(run["run_attempt"] == 1 and passed(run) and passed(job) and versions, "latest_pair_not_success")
    return dict(state="success", sha=sha, main=tip,
                verification=dict(sources=verified["sources"], retry=verified["retry"]),
                pair=dict(source(run), head_sha=run["head_sha"], web_version=versions[1],
                          studio_version=versions[2], completed_at=job["completed_at"]))


def main():
    sha = git("rev-parse", "HEAD").decode().strip()
    try:
        result = evidence(sha)
    except (Unknown, ApiError, subprocess.SubprocessError, ValueError, OSError, LookupError, TypeError) as error:
        reason = str(error) if isinstance(error, (Unknown, ApiError)) else "insufficient_evidence"
        result = dict(state="refused", sha=sha, reason=reason)
    result = dict(result, tag=os.environ.get("GITHUB_REF"), checked_at=utc(time.time()))
    line = json.dumps(result)
    print(line)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
            print("Production evidence (#1607). Re-run all jobs if approval comes long after checked_at.\n",
                  file=summary)
            print("```json\n" + json.dumps(result, indent=2) + "\n```", file=summary)
    if result["state"] != "success":
        print(f"::error::production evidence refused for {sha}: {result['reason']}")
        sys.exit(1)


if __name__ == "__main__":
    main()
