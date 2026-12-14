"""Read one round of evidence at a time. Never execute anything from S."""
import hashlib
import json
import os
import re
import subprocess
import sys
from collections import namedtuple
from functools import lru_cache
from pathlib import Path

REPO = "iamreal-tw/iamreal"
FULL = "checks-verified-main.yml"
# Register only after verifying the full entry point and its job names in rehearsal.
# Never take the ID, the workflow path or a waiver from the request.
FULL_ID = None
ANDROID = "android-flow.yml"
# Reviewed push trigger and concurrency group. An edit requires rechecking both
# before claiming absence or attributing a cancellation.
ANDROID_POLICIES = {
    "c3f5eaa72e5442b7cc10814072b05caa92f4569be6cbf2156e73593de0a5815d": "android-flow-refs/heads/main",
    "74fb64e86af720d6d78410d444a2f81774bbcd5a4c265f6b25077605f79b36e4": "android-flow-refs/heads/main",
}
IDS = {FULL: FULL_ID, ANDROID: 440151146}
FILES = ("checks.yml", "checks-browser.yml", "checks-ios.yml", ANDROID, "checks-circuits.yml")
HERE = Path(__file__).resolve().parent
SHA = r"[0-9a-f]{40}"
# Pin the content too: a shortened list carrying the old version cannot pass.
CHECKLISTS = {
    1: "d301ae4ba535a7f4c912f750e279616d38a2e44b350ed446f317d60c33cdc5d3",
    2: "3203280f72300a1590f3aa6f39accce4067797edfd5e0cf82ca189956f80794c",
    3: "b1bc4d3842599b7a5746cb2411b3f8015093385c09b43b8414e75dcd7f422c5d",
    4: "4fa9f7084ec2fec1c75d5f8e7fd9b084e6316e0cb3aa32be0a72f38dc93928b7",
}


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


def check_push(run):
    require(run["repository"]["full_name"] == REPO and run["head_repository"]["full_name"] == REPO
            and run["head_branch"] == "main" and run["event"] == "push"
            and number(run["workflow_id"])
            and re.fullmatch(SHA, run["head_sha"]) and number(run["id"]) and number(run["run_attempt"]),
            "wrong_source")


def check_identity(run, file):
    check_push(run)
    require(run["workflow_id"] == IDS[file] and run["path"] == ".github/workflows/" + file, "wrong_source")


@lru_cache(None)
def runs(file):
    require(IDS[file] is not None, "unregistered_workflow")
    # A scheduled round could pin a different SHA than its default head.
    # Until its binding is reviewed, reject it before filtering by SHA.
    event = "&event=push" if file == ANDROID else ""
    rows = pages(f"workflows/{IDS[file]}/runs?branch=main{event}", "workflow_runs")
    for run in rows:
        check_identity(run, file)
    return rows


def recheck_run(run, file):
    latest = api(f"runs/{run['id']}")
    check_identity(latest, file)
    require(all(latest[k] == run[k] for k in ("id", "run_attempt", "head_sha", "status", "conclusion")),
            "changed_run")
    if file == FULL and passed(run):
        require(child_references(latest) == child_references(run), "wrong_children")


def child_references(run):
    return sorted((call["path"], call["sha"], call["ref"]) for call in run["referenced_workflows"])


def attempts(run, file):
    for n in range(1, run["run_attempt"] + 1):
        path = f"runs/{run['id']}/attempts/{n}"
        current = api(path)
        check_identity(current, file)
        require(current["id"] == run["id"] and current["run_attempt"] == n
                and current["head_sha"] == run["head_sha"], "wrong_attempt")
        if n == run["run_attempt"]:
            require(all(current[k] == run[k] for k in ("status", "conclusion")), "changed_run")
            if file == FULL and passed(run):
                require(child_references(current) == child_references(run), "wrong_children")
        jobs = pages(path + "/jobs", "jobs")
        for job in jobs:
            require(number(job["run_id"]) and number(job["run_attempt"])
                    and job["run_id"] == current["id"] and job["run_attempt"] == n
                    and job["head_branch"] == "main"
                    and job["head_sha"] == current["head_sha"], "wrong_attempt")
        if n == run["run_attempt"]:
            recheck_run(run, file)
        if run["run_attempt"] > 1:
            require(passed(current), "conflicting_attempts")
        if outcome(current) == "failure":
            require(any(j["status"] == "completed" and j["conclusion"] in ("failure", "timed_out")
                        for j in jobs), "conflicting_results")
        yield current, jobs


def passed(item):
    return item["status"] == "completed" and item["conclusion"] == "success"


def check_jobs(expected, jobs, scenarios=()):
    require(sorted(job["name"] for job in jobs) == sorted(expected), "job_set")
    for job in jobs:
        require(passed(job), "job_not_successful")
        items = expected[job["name"]]
        for item in items:
            matches = [s for s in job["steps"] if s["name"] == item]
            require(len(matches) == 1 and passed(matches[0]), "missing_step")
        for step in job["steps"]:
            name = step["name"]
            if name in scenarios or name.startswith("screen:"):
                require(name in items, "unexpected_step")


def screens(sha):
    table = git("show", f"{sha}:design/screens/README.md").decode()
    names = []
    for line in table.splitlines():
        columns = line.split("|")
        if len(columns) >= 4 and columns[-2].strip() == "\u5be6\u4f5c\u7248":
            files = re.findall(r"\x60([a-z0-9-]+\.png)\x60", columns[1])
            require(files and len(files) == columns[1].count(".png"), "invalid_screens")
            names.extend("screen:" + file for file in files)
    require(names and len(set(names)) == len(names), "invalid_screens")
    return names


def verdict(state, reason, sources=()):
    return dict(state=state, reason=reason, sources=list(sources))


def details(state="unknown", reason="insufficient_evidence", sources=()):
    return {file: verdict(state, reason, sources) for file in FILES}


def checklist(sha):
    data = json.loads(git("show", f"{sha}:worker/test/verified-checklist.json"))
    digest = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
    require(number(data["version"]) and CHECKLISTS.get(data["version"]) == digest, "invalid_checklist")
    return data


def answer(sha):
    return dict(sha=sha, base=None, version=None, cold_rebuild=None, workflows=details())


def outcome(current):
    if current["status"] in ("queued", "pending", "in_progress", "waiting", "requested"):
        return "in_progress"
    require(current["status"] == "completed", "unknown_status")
    if current["conclusion"] in ("failure", "timed_out"):
        return "failure"
    if current["conclusion"] == "cancelled":
        return "cancelled"
    require(passed(current), "unknown_conclusion")
    return "success"


Plan = namedtuple("Plan", "base cold android")


def plan_of(jobs, sha, version):
    plan = [j for j in jobs if j["name"] == "verified-plan"]
    require(len(plan) == 1 and passed(plan[0]), "missing_plan")
    steps = [s for s in plan[0]["steps"] if s["name"].startswith("sha=")]
    require(len(steps) == 1 and passed(steps[0]), "missing_plan")
    record = re.fullmatch(
        rf"sha=({SHA}) base=(-|{SHA}) version=([1-9][0-9]*) circuits=(cold|reuse) "
        r"android=(supplement|[1-9][0-9]*\.[1-9][0-9]*)", steps[0]["name"])
    require(record and record[1] == sha and int(record[3]) == version, "wrong_plan")
    return Plan(None if record[2] == "-" else record[2], record[4] == "cold", record[5])


def reviewed_group(sha):
    workflow = git("show", f"{sha}:.github/workflows/{ANDROID}")
    group = ANDROID_POLICIES.get(hashlib.sha256(workflow).hexdigest())
    require(group)
    return group


def replacement_id(current):
    # REST gives no verified causal link. Do not infer one from timestamps,
    # an empty jobs array, or even the next push in the same group.
    return None


def native_result(sha, group, history):
    native = [r for r in runs(ANDROID) if r["head_sha"] == sha]
    sources = [source(r) for r in native]
    if len(native) != 1:
        return verdict("unknown", "conflicting_runs" if native else "missing_android", sources)
    try:
        for current, jobs in attempts(native[0], ANDROID):
            state = outcome(current)
            if state == "cancelled":
                rid = replacement_id(current)
                require(number(rid) and not jobs and current["run_attempt"] == 1, "cancellation_unattributed")
                newer = [r for r in runs(ANDROID) if r["id"] == rid]
                require(len(newer) == 1 and newer[0]["head_sha"] in history[:history.index(sha)]
                        and reviewed_group(sha) == reviewed_group(newer[0]["head_sha"]), "unconfirmed_replacement")
                return dict(verdict("superseded", "superseded_before_start", sources),
                            replacement=dict(source(newer[0]), sha=newer[0]["head_sha"]))
            if state != "success":
                return verdict(state, "native_" + state, sources)
            check_jobs(group, jobs)
        return verdict("success", "complete", sources)
    except Unknown as error:
        return verdict("unknown", str(error), sources)


def index_complete(sha):
    # No reviewed reconciliation source yet proves both retention and
    # indexing through S. Empty REST results cannot establish either.
    return False


def absence(sha, history):
    # An empty search alone proves nothing. Require indexed pushes on both
    # sides, the main trigger at S and a separate repository-wide lookup.
    pushes = {r["head_sha"] for r in runs(ANDROID)}
    index = history.index(sha)
    if not pushes.intersection(history[:index]) or not pushes.intersection(history[index+1:]):
        return "insufficient_evidence"
    reviewed_group(sha)
    path = f"runs?head_sha={sha}&event=push&branch=main"
    require(not pages(f"workflows/{IDS[ANDROID]}/{path}", "workflow_runs"), "conflicting_runs")
    rows = pages(path, "workflow_runs")
    indexed = False
    for row in rows:
        check_push(row)
        require(row["head_sha"] == sha, "wrong_source")
        if row["workflow_id"] == IDS[ANDROID] or row["path"] == ".github/workflows/" + ANDROID:
            return "conflicting_runs"
        if row["workflow_id"] == 424552313 and row["path"] == ".github/workflows/checks.yml" and passed(row):
            indexed = True
    return "no_native_run" if indexed and index_complete(sha) else "insufficient_evidence"


SELECT = "Select main push"


def planning_here(run, jobs):
    # Only a successful selection and this sole running plan may be present.
    # Never skip a different attempt, an extra job or any started supplement.
    if (run["run_attempt"] != 1 or run["status"] != "in_progress" or run["conclusion"] is not None
            or sorted(j["name"] for j in jobs) != ["select", "verified-plan"]):
        return False
    select, plan = sorted(jobs, key=lambda j: j["name"])
    if plan["status"] != "in_progress" or plan["conclusion"] is not None:
        return False
    check_jobs({"select": [SELECT]}, [select])
    context = {
        "GITHUB_ACTIONS": "true", "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": f"{REPO}/.github/workflows/{FULL}@refs/heads/main",
        "GITHUB_EVENT_NAME": "push", "GITHUB_SHA": run["head_sha"], "GITHUB_JOB": "verified-plan",
        "GITHUB_RUN_ID": str(run["id"]), "GITHUB_RUN_ATTEMPT": "1",
    }
    return all(os.environ.get(key) == value for key, value in context.items())


def supplements(sha, data):
    # Inspect every attempt, including failed rounds. A partial or cancelled
    # supplement must never look like permission to start another one.
    found = []
    try:
        for run in runs(FULL):
            if run["head_sha"] != sha:
                continue
            for current, jobs in attempts(run, FULL):
                parts = [j for j in jobs if j["name"].startswith(ANDROID + " / ")]
                if not parts:
                    if planning_here(current, jobs):
                        continue
                    require(outcome(current) == "success" and
                            plan_of(jobs, sha, data["version"]).android != "supplement", "unconfirmed_supplement")
                    continue
                found.append((current, jobs, parts))
        if not found:
            require(index_complete(sha), "insufficient_evidence")
            return verdict("none", "no_supplement")
        require(len(found) == 1, "conflicting_supplements")
        current, jobs, parts = found[0]
        sources = [source(current)]
        require(plan_of(jobs, sha, data["version"]).android == "supplement", "wrong_plan")
        if any(j["conclusion"] in ("failure", "timed_out") for j in parts):
            return verdict("failure", "supplement_failed", sources)
        if outcome(current) == "in_progress":
            return verdict("in_progress", "unfinished", sources)
        require(passed(current), "incomplete_round")
        check_jobs({ANDROID + " / " + name: steps for name, steps in data["workflows"][ANDROID].items()}, parts)
        return verdict("success", "complete", sources)
    except Unknown as error:
        return verdict("unknown", str(error), [source(row[0]) for row in found])


def android_query(sha, history, data):
    native = native_result(sha, data["workflows"][ANDROID], history)
    if native["reason"] == "missing_android":
        native["reason"] = absence(sha, history)
    return dict(native, sha=sha, version=data["version"], supplement=supplements(sha, data))


def candidate_jobs(data, cold):
    # V5 runs each browser part's pinned commands in one step. Do not
    # fabricate one REST step per scenario or per screenshot.
    expected = {}
    for file, group in data["workflows"].items():
        if file == ANDROID or file == "checks-circuits.yml" and not cold:
            continue
        for name, items in group.items():
            steps = list(items)
            if file == "checks-browser.yml" and name.startswith("browser-tests ("):
                steps = ["The tests of this part, one after the other", "Record the completed candidate part"]
                if "release-wasm" in items:
                    steps.append("Check the release WASM entries")
            if "screens:web" in steps:
                steps[steps.index("screens:web")] = "The screens of design/screens/README.md, with the ones the tests above took"
            if name.startswith("typescript-parts ("):
                steps.append("Record the completed candidate part")
            if name not in ("go", "typescript", "android", "ios"):
                steps.append("Verify the candidate checkout")
            expected[file + " / " + name] = steps
    return expected


def formal_receipt(run, version, plan):
    # The producer checks the downloaded PNGs before recording this step.
    # Recompute it from the independent run metadata and S, never artifact code.
    sha = run["head_sha"]
    artifacts = pages(f"runs/{run['id']}/artifacts", "artifacts")
    matches = [a for a in artifacts if a["name"] == "screens-web"]
    require(len(matches) == 1, "missing_screens")
    artifact = matches[0]
    origin = artifact["workflow_run"]
    require(artifact["expired"] is False and re.fullmatch(r"sha256:[0-9a-f]{64}", artifact["digest"])
            and origin["id"] == run["id"] and origin["head_sha"] == sha
            and origin["head_branch"] == "main", "wrong_screens")
    payload = [sha, run["id"], run["run_attempt"], plan.base or "-", version, "cold", plan.android,
               artifact["id"], artifact["digest"], sorted(screens(sha))]
    return "evidence=" + hashlib.sha256(json.dumps(payload, separators=(",", ":")).encode()).hexdigest()


def check_formal_jobs(run, jobs, data, plan):
    require(plan.cold, "cold_rebuild_required")
    require(plan.android != "supplement", "supplement_disabled")
    sha = run["head_sha"]
    expected_calls = sorted((f"{REPO}/.github/workflows/{file}@{sha}", sha, "refs/heads/main")
                            for file in data["workflows"] if file != ANDROID)
    require(child_references(run) == expected_calls, "wrong_children")
    checks = ["Check full verification evidence", "Complete verified round"]
    expected = {
        "select": [SELECT],
        "verified-plan": ["Freeze the range and native Android source"],
        "verified": checks,
        **candidate_jobs(data, True),
    }
    scenarios = {item for name, items in data["workflows"]["checks-browser.yml"].items()
                 if name.startswith("browser-tests (") for item in items}
    check_jobs(expected, jobs, scenarios)
    aggregate = next(j for j in jobs if j["name"] == "verified")
    markers = [s for s in aggregate["steps"] if s["name"] in checks or s["name"].startswith("evidence=")]
    receipt = formal_receipt(run, data["version"], plan)
    require([s["name"] for s in markers] == [checks[0], receipt, checks[1]]
            and all(passed(step) for step in markers), "wrong_evidence")


def verify_round(result, run, data, history):
    sha = result["sha"]
    groups = data["workflows"]
    sources = result["sources"]
    plan = None
    for current, jobs in attempts(run, FULL):
        state = outcome(current)
        require(state != "cancelled", "cancelled")
        if state != "success":
            if any(j["name"] == "verified-plan" and passed(j) for j in jobs):
                failed_plan = plan_of(jobs, sha, data["version"])
                result.update(base=failed_plan.base, cold_rebuild=failed_plan.cold)
            result["workflows"] = details("unknown", "incomplete_round", sources)
            for file in FILES:
                children = [j for j in jobs if j["name"].startswith(file + " / ")]
                if any(j["conclusion"] in ("failure", "timed_out") for j in children):
                    result["workflows"][file] = verdict("failure", "job_failed", sources)
                elif any(j["status"] != "completed" for j in children):
                    result["workflows"][file] = verdict("in_progress", "unfinished", sources)
            return verdict(state, "round_" + state, sources)
        current_plan = plan_of(jobs, sha, data["version"])
        require(plan is None or plan == current_plan, "conflicting_attempts")
        plan = current_plan
        base, cold, android = plan
        result.update(base=base, cold_rebuild=cold)
        check_formal_jobs(current, jobs, data, plan)

    # The screens artifact API identifies the run but not the attempt.
    # Until attempts can be distinguished, never reuse a previous upload.
    require(run["run_attempt"] == 1, "unverifiable_attempt")
    # Every initial formal round must independently rebuild both generations.
    decision = json.loads(subprocess.check_output(["bash", str(HERE / "changed-paths.sh"), "candidate", base or "-", sha],
                                                  stderr=subprocess.DEVNULL))
    require(decision["sha"] == sha and decision["base"] == base and decision["full"] is True, "wrong_range")
    parts = details("success", "complete", sources)
    result["workflows"] = parts
    parts[ANDROID] = verdict("unknown", "unconfirmed_android")
    native = native_result(sha, groups[ANDROID], history)
    if native["state"] != "success" and native["state"] != "superseded":
        parts[ANDROID] = native
    require(native["state"] == "success", native["reason"])
    selected = native["sources"][0]
    require(android == f"{selected['run_id']}.{selected['attempt']}", "wrong_android")
    parts[ANDROID] = native
    # Artifact and native checks can outlive the original parent attempt.
    recheck_run(run, FULL)
    return verdict("success", "complete", sources)


@lru_cache(None)
def exact(sha, history):
    result = answer(sha)
    sources = []
    try:
        matches = [r for r in runs(FULL) if r["head_sha"] == sha]
        if not matches:
            return dict(result, **verdict("unverified", "no_round"))
        sources = [source(r) for r in matches]
        result["sources"] = sources
        data = checklist(sha)
        result["version"] = data["version"]
        require(len(matches) == 1, "conflicting_runs")
        result.update(verify_round(result, matches[0], data, history))
    except (Unknown, ApiError) as error:
        result.update(verdict("unknown", str(error), sources))
    return result


def query(mode, request):
    limit = request["main"]
    require(re.fullmatch(SHA, limit), "invalid_history")
    tip = git("show-ref", "--verify", "--hash", "refs/remotes/origin/main").strip().decode()
    history = git("rev-list", "--first-parent", tip, "--").decode().splitlines()
    require(limit in history and git("rev-parse", "--is-shallow-repository").strip() == b"false", "invalid_history")
    history = tuple(history[history.index(limit):])
    if mode == "latest":
        candidates = {run["head_sha"] for run in runs(FULL)}
        for sha in history:
            if sha in candidates:
                result = exact(sha, history)
                if result["state"] in ("success", "unknown"):
                    return result
        return dict(answer(None), **verdict("unverified", "no_valid_round"))
    sha = request["sha"]
    require(sha in history, "invalid_history")
    if mode == "android":
        data = checklist(sha)
        require(number(request["version"]) and request["version"] == data["version"], "wrong_version")
        return android_query(sha, history, data)
    require(mode == "exact", "invalid_query")
    return exact(sha, history)


if __name__ == "__main__":
    request = {}
    mode = sys.argv[1] if len(sys.argv) == 2 else ""
    try:
        parsed = json.load(sys.stdin)
        require(isinstance(parsed, dict), "invalid_query")
        request = parsed
        result = query(mode, request)
    except (Unknown, ApiError, subprocess.SubprocessError, ValueError, OSError, LookupError, TypeError, RecursionError) as error:
        reason = str(error) if isinstance(error, (Unknown, ApiError)) else "insufficient_evidence"
        if mode == "android":
            print(json.dumps(dict(query=mode, error=dict(code=reason))))
            sys.exit(0)
        result = answer(request.get("sha"))
        result.update(verdict("unknown", reason))
    print(json.dumps(dict(result, query=mode, main=request.get("main"))))
