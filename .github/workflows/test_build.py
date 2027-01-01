"""Find the build of the verified commit S made when S reached main (#2129).

Read-only. The output build_run is the ID of that run, for the deploy jobs to
download its artifacts. In any doubt it is empty, and the deploy workflows
build S themselves. S comes from test_deployment.py, which has already
checked its full verification: this script never decides what is deployed.
"""
import os
from pathlib import Path
import re
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
from verified_commit import REPO, SHA, ApiError, Unknown, pages, passed, require

BUILD = "deploy-test-build.yml"
ARTIFACTS = ("proof-page", "proving-keys", "studio-build", "worker-build")
UNFINISHED = ("queued", "pending", "in_progress", "waiting", "requested")
WAIT = 600
POLL = 30


def completed_build(sha):
    """The run's ID, or None while it is still running."""
    rows = pages(f"workflows/{BUILD}/runs?branch=main&head_sha={sha}", "workflow_runs")
    require(len(rows) == 1, "no_single_build")
    run = rows[0]
    require(run["repository"]["full_name"] == run["head_repository"]["full_name"] == REPO
            and run["path"] == ".github/workflows/" + BUILD and run["event"] == "push"
            and run["head_branch"] == "main" and run["head_sha"] == sha, "wrong_source")
    require(run["run_attempt"] == 1, "wrong_attempt")
    if run["status"] in UNFINISHED:
        return None
    require(passed(run), "build_not_successful")
    return run["id"]


def check_artifacts(sha, run_id):
    # Circuit keys the web job kept for later builds (circuit_keys.py) are not part of the build.
    rows = [a for a in pages(f"runs/{run_id}/artifacts", "artifacts") if not a["name"].startswith("circuit-keys-v1-")]
    require(sorted(a["name"] for a in rows) == [f"{name}-{sha}-{run_id}-1" for name in ARTIFACTS]
            and all(a["expired"] is False and a["size_in_bytes"] > 0 and a["workflow_run"]["id"] == run_id
                    and a["workflow_run"]["head_sha"] == sha and a["workflow_run"]["head_branch"] == "main"
                    for a in rows), "wrong_artifacts")


def find(sha):
    require(re.fullmatch(SHA, sha), "invalid_commit")
    deadline = time.monotonic() + WAIT
    while (run_id := completed_build(sha)) is None:
        require(time.monotonic() < deadline, "still_running")
        time.sleep(POLL)
    check_artifacts(sha, run_id)
    return run_id


def main():
    sha = os.environ["SHA"]
    try:
        run_id = find(sha)
        print(f"Reuse https://github.com/{REPO}/actions/runs/{run_id} for {sha}")
    except (Unknown, ApiError, subprocess.SubprocessError, ValueError, OSError, LookupError, TypeError) as error:
        reason = str(error) if isinstance(error, (Unknown, ApiError)) else "insufficient_evidence"
        run_id = ""
        print(f"::warning::No build to reuse for {sha} ({reason}); this run builds it again")
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        print(f"build_run={run_id}", file=output)


if __name__ == "__main__":
    main()
