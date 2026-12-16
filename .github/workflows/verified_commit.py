"""Read the result of a full main round. Never execute code from the candidate."""
import json
import re
import subprocess
import sys

REPO = "iamreal-tw/iamreal"
FULL = "checks-verified-main.yml"
PATH = ".github/workflows/" + FULL
# Set both in the reviewed switch, never from a request or a preflight.
FULL_ID = 453029806
# The merge SHA cannot be known in its own tree. The first main commit
# adding the reviewed entry is the inclusive boundary, even for a merge queue.
ACTIVE_FROM = ".github/workflows/deploy-verified-test.yml"
COMPLETE = "Complete verified round"
SHA = r"[0-9a-f]{40}"


class Unknown(Exception):
    pass


class ApiError(Exception):
    """Abort the whole query even if a sibling source was readable."""


def require(condition, reason="insufficient_evidence"):
    if not condition:
        raise Unknown(reason)


def number(value):
    return type(value) is int and value > 0


def git(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args], stderr=subprocess.DEVNULL)


def api(path):
    try:
        return json.loads(subprocess.check_output([
            "gh", "api", "--hostname", "github.com", "--method", "GET", f"repos/{REPO}/actions/{path}"
        ], stderr=subprocess.DEVNULL, timeout=60))
    except (subprocess.SubprocessError, OSError, ValueError):
        raise ApiError("api_error") from None


def pages(path, key):
    rows = []
    page = 1
    separator = "&" if "?" in path else "?"
    while True:
        data = api(f"{path}{separator}per_page=100&page={page}")
        if page == 1:
            count = data["total_count"]
            require(type(count) is int and count >= 0 and (key != "workflow_runs" or count < 1000), "incomplete_pages")
        batch = data[key]
        require(data["total_count"] == count and isinstance(batch, list), "incomplete_pages")
        rows.extend(batch)
        if len(rows) == count:
            require(all(number(r["id"]) for r in rows) and len({r["id"] for r in rows}) == count, "duplicate_id")
            return rows
        require(len(rows) < count and len(batch) == 100, "incomplete_pages")
        page += 1


def source(run):
    rid, attempt = run["id"], run["run_attempt"]
    return dict(run_id=rid, attempt=attempt, url=f"https://github.com/{REPO}/actions/runs/{rid}/attempts/{attempt}")


def passed(item):
    return item["status"] == "completed" and item["conclusion"] == "success"


def history():
    require(git("rev-parse", "--is-shallow-repository").strip() == b"false", "invalid_history")
    return git("rev-list", "--first-parent", "refs/remotes/origin/main", "--").decode().splitlines()


def runs(workflow, sha):
    rows = pages(f"workflows/{workflow}/runs?branch=main&head_sha={sha}", "workflow_runs")
    for r in rows:
        require(r["repository"]["full_name"] == r["head_repository"]["full_name"] == REPO
                and r["workflow_id"] == workflow and r["path"] == PATH and r["head_branch"] == "main"
                and r["head_sha"] == sha, "wrong_source")
    return rows


def jobs(run):
    rows = pages(f"runs/{run['id']}/attempts/1/jobs", "jobs")
    for job in rows:
        require(job["run_id"] == run["id"] and job["run_attempt"] == 1
                and job["head_branch"] == "main" and job["head_sha"] == run["head_sha"], "wrong_attempt")
    return rows


def failed(run):
    return run["status"] == "completed" and run["conclusion"] in ("failure", "timed_out")


def round_for(rows):
    # Called before starting work and by the consumer. Never select a green
    # result out of several attempts, nor assume the API returns them in order.
    require(len(rows) in (1, 2), "conflicting_runs")
    require(all(number(r["run_attempt"]) and r["run_attempt"] == 1 for r in rows), "wrong_attempt")
    pushes = [r for r in rows if r["event"] == "push"]
    require(len(pushes) == 1, "wrong_event")
    first = pushes[0]
    if len(rows) == 1:
        return first, None
    retry = next(r for r in rows if r["id"] != first["id"])
    require(retry["event"] == "workflow_dispatch" and failed(first)
            and first["updated_at"] < retry["created_at"] and any(map(failed, jobs(first))), "invalid_retry")
    record = re.fullmatch(rf"Retry {first['id']} (infrastructure|flaky-test)", retry["display_title"])
    require(record and retry["actor"]["login"], "invalid_retry")
    return retry, dict(previous=source(first), actor=retry["actor"]["login"], reason=record[1])


def exact(sha):
    rows = runs(FULL_ID, sha)
    if not rows:
        return dict(sha=sha, state="unverified", reason="no_round")
    run, retry = round_for(rows)
    result = dict(sha=sha, sources=[source(run)], retry=retry)
    if failed(run):
        return dict(result, state="failure", reason="round_failure")
    if run["status"] != "completed":
        require(run["status"] in ("queued", "pending", "in_progress", "waiting", "requested"), "unknown_status")
        return dict(result, state="in_progress", reason="unfinished")
    if run["conclusion"] == "cancelled":
        # A cancelled pending push has no result and cannot authorize a retry.
        return dict(result, state="unverified", reason="cancelled")
    require(passed(run), "unsuccessful_round")
    verified = [j for j in jobs(run) if j["name"] == "verified"]
    require(len(verified) == 1 and passed(verified[0]), "missing_verified")
    markers = [s for s in verified[0]["steps"] if s["name"] == COMPLETE]
    require(len(markers) == 1 and passed(markers[0]), "missing_completion")
    # Reject a rerun or new dispatch that appeared during the job lookup.
    require(stamps(runs(FULL_ID, sha)) == stamps(rows), "changed_run")
    return dict(result, state="success", reason="complete")


def stamps(rows):
    return sorted((r["id"], r["event"], r["run_attempt"], r["status"], r["conclusion"],
                   r["created_at"], r["updated_at"], r["actor"]["login"], r["display_title"]) for r in rows)


def activated(limit):
    """First-parent commits from limit back to the commit that added the reviewed entry."""
    chain = history()
    git("cat-file", "-e", "refs/remotes/origin/main:" + ACTIVE_FROM)
    additions = git("log", "--first-parent", "--format=%H", "--diff-filter=A", "--no-renames",
                    "refs/remotes/origin/main", "--", ACTIVE_FROM).decode().splitlines()
    require(limit in chain and len(additions) == 1 and additions[0] in chain, "invalid_history")
    return chain[chain.index(limit):chain.index(additions[0]) + 1]


def query(mode, request):
    require(mode in ("exact", "latest"), "invalid_query")
    require(number(FULL_ID) and ACTIVE_FROM, "unregistered_workflow")
    eligible = activated(request["main"])
    if mode == "exact":
        require(request["sha"] in eligible, "outside_activation")
        return exact(request["sha"])
    for sha in eligible:
        result = exact(sha)
        if result["state"] == "success":
            return result
    return dict(sha=None, state="unverified", reason="no_valid_round")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) == 2 else ""
    request = {}
    try:
        data = json.load(sys.stdin)
        require(isinstance(data, dict), "invalid_query")
        request = data
        result = query(mode, request)
    except (Unknown, ApiError, subprocess.SubprocessError, ValueError, OSError, LookupError, TypeError) as error:
        reason = str(error) if isinstance(error, (Unknown, ApiError)) else "insufficient_evidence"
        result = dict(sha=request.get("sha"), state="unknown", reason=reason)
    print(json.dumps(dict(result, query=mode, main=request.get("main"))))
