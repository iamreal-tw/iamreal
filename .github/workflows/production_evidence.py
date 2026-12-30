"""Production gate (ADR-0029, #1607). Read-only; run from the tagged commit S.

S must still have a valid full verification (verified_commit.py), and the
newest run of the reviewed pairing entry that deployed S must have
uploaded S to both test sites and confirmed both effective versions. The
evidence is printed and written to the step summary for the approver.

The tag may be pushed before that evidence exists (#2135). While S's round or
pairing has not started or is still running, this waits, up to WAIT. A pairing
run that ended before it chose a commit names no S, so it counts as not started.
Everything else that is not a success, and any doubt, is refused at once.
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
UNFINISHED = ("queued", "pending", "in_progress", "waiting", "requested")
# In seconds. The job's timeout in deploy-production.yml is longer than WAIT.
WAIT = 3600
POLL = 60


class NotYet(Exception):
    """The evidence can still come: nothing has failed."""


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


def evidence(sha, without_pair):
    """without_pair: IDs of completed runs already read that have no pairing of S. They are not read
    again: an old S can have over 100, and the token has 1,000 requests an hour."""
    require(re.fullmatch(SHA, sha), "invalid_commit")
    tip = git("rev-parse", "--verify", "refs/remotes/origin/main^{commit}").decode().strip()
    verified = query("exact", dict(main=tip, sha=sha))
    # T's progress at main does not matter: only S's own rounds are read.
    if verified["state"] == "in_progress" or verified["reason"] == "no_round":
        raise NotYet(f"verification_{verified['state']}:{verified['reason']}")
    require(verified["state"] == "success", f"verification_{verified['state']}:{verified['reason']}")
    eligible = set(activated(tip))
    since = int(git("show", "-s", "--format=%ct", sha))
    runs = pages(f"workflows/{Path(ACTIVE_FROM).name}/runs?branch=main&created={utc(since)}..{utc(since + WINDOW)}",
                 "workflow_runs")
    found = []
    for run in runs:
        if reviewed(run, eligible) and run["id"] not in without_pair:
            pairs = pair_jobs(run, sha)
            found += [(run, job) for job in pairs]
            if not pairs and run["status"] == "completed":
                without_pair.add(run["id"])
    if not found:
        raise NotYet("no_pair")
    # The newest pairing of S decides: one still running is waited for. A later failure
    # or a re-run (whose listed result is not attempt 1's) is a fault to look into.
    run, job = max(found, key=lambda p: (p[0]["created_at"], p[0]["id"]))
    require(run["run_attempt"] == 1, "latest_pair_not_success")
    if run["status"] in UNFINISHED and (job["status"] in UNFINISHED or passed(job)):
        raise NotYet("pair_in_progress")
    versions = re.fullmatch(rf"Pair {sha} ({UUID}) ({UUID})", job["name"])
    require(passed(run) and passed(job) and versions, "latest_pair_not_success")
    return dict(state="success", sha=sha, main=tip,
                verification=dict(sources=verified["sources"], retry=verified["retry"]),
                pair=dict(source(run), head_sha=run["head_sha"], web_version=versions[1],
                          studio_version=versions[2], completed_at=job["completed_at"]))


def wait(sha):
    deadline = time.monotonic() + WAIT
    without_pair = set()
    while True:
        try:
            return evidence(sha, without_pair)
        except NotYet as pending:
            require(time.monotonic() < deadline, f"timed_out:{pending}")
            print(f"{utc(time.time())} waiting for {sha}: {pending}", flush=True)
        time.sleep(POLL)
        # The pairing of S may run at a commit that reached main after the checkout.
        # Without "+", a main that was rewritten is an error, and refused.
        git("fetch", "--quiet", "--no-tags", "origin", "refs/heads/main:refs/remotes/origin/main")


def main():
    sha = git("rev-parse", "HEAD").decode().strip()
    try:
        result = wait(sha)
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
