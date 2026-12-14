"""Read-only rehearsal. No result of this module is a release decision."""
import json
import os
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

# Load only the reviewed sibling from the checkout, with python3 -I -B.
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import verified_commit as reader
from verified_commit import FULL, REPO, Unknown, api, git, number, outcome, pages, require


def history():
    tip = git("show-ref", "--verify", "--hash", "refs/remotes/origin/main").strip().decode()
    require(git("rev-parse", "--is-shallow-repository").strip() == b"false", "shallow_history")
    return git("rev-list", "--first-parent", tip, "--").decode().splitlines()


def check_run(run, workflow_id):
    require(run["workflow_id"] == workflow_id and number(run["id"]) and number(run["run_attempt"])
            and run["path"] == ".github/workflows/" + FULL and run["event"] == "workflow_dispatch"
            and run["repository"]["full_name"] == run["head_repository"]["full_name"] == REPO
            and run["head_branch"] == "main", "wrong_rehearsal")


def rounds(commits, mode):
    workflow = api("workflows/" + FULL)
    require(workflow["path"] == ".github/workflows/" + FULL and number(workflow["id"]), "wrong_workflow")
    if mode == "finish":
        # A later dispatch can arrive after checkout. It is not evidence
        # for this aggregate and must not change its fixed inputs.
        rid = int(os.environ["GITHUB_RUN_ID"])
        rows = [api(f"runs/{rid}")]
    else:
        path = f"workflows/{workflow['id']}/runs?branch=main&event=workflow_dispatch"
        rows = pages(path, "workflow_runs")
    for run in rows:
        check_run(run, workflow["id"])
    return [r for r in rows if r["head_sha"] in commits]


def attempts_for(sha, runs, commits):
    # An empty parent slot says nothing about the cause of cancellation,
    # and can never authorize an Android supplement. Only one explicit
    # pre-child outage may be retried, by a new manual dispatch.
    attempts, outages = [], []
    for row in runs:
        if row["head_sha"] != sha:
            continue
        state = outcome(row)
        if state == "cancelled" and not jobs_of(row, commits):
            continue
        if state == "failure" and row["run_attempt"] == 1:
            jobs = jobs_of(row, commits)
            started = [j for j in jobs if j["conclusion"] != "skipped"]
            if (all(j["name"] in ("select", "verified-plan", "verified") for j in started)
                    and any(j["name"] in ("select", "verified-plan") and j["conclusion"] == "failure"
                            and any(s["name"] == "Record unavailable evidence" and reader.passed(s)
                                    for s in j["steps"]) for j in started)):
                outages.append(row)
                continue
        attempts.append(row)
    if len(outages) > 1:
        attempts.extend(outages)
    return attempts, len(outages) == 1


def reconcile(commits, runs):
    tip = commits[0]
    active = [r for r in runs if r["status"] == "in_progress"]
    require(len(active) <= 1, "overlapping_rounds")
    running = active[0]["head_sha"] if active else None
    attempts, retry = attempts_for(tip, runs, commits)
    states = {outcome(r) for r in attempts}
    if "success" in states:
        proof = replay_base(commits, runs, tip)
        if proof:
            return dict(running=running, pending=None, action="stop", reason="rehearsed", evidence=proof)
        states.remove("success")
        require(states, "no_completed_round")
    if states.intersection({"success", "failure", "cancelled"}):
        require(len(states) == 1, "conflicting_rounds")
        return dict(running=running, pending=None, action="stop", reason=next(iter(states)))
    if running or "in_progress" in states:
        return dict(running=running, pending=None if running == tip else tip, action="wait", reason="in_progress")
    if retry:
        return dict(running=None, pending=tip, action="stop", reason="manual_retry_available")
    return dict(running=None, pending=tip, action="dispatch", reason="missed_notification")


def dispatched(runs):
    env = os.environ
    require(env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_EVENT_NAME"] == "workflow_dispatch"
            and env["GITHUB_REF"] == "refs/heads/main" and env["GITHUB_RUN_ATTEMPT"] == "1"
            and env["GITHUB_WORKFLOW_REF"] == f"{REPO}/.github/workflows/{FULL}@refs/heads/main", "wrong_context")
    current = next((r for r in runs if str(r["id"]) == env["GITHUB_RUN_ID"]), None)
    require(current and current["run_attempt"] == 1 and current["status"] == "in_progress"
            and current["head_sha"] == env["GITHUB_SHA"]
            and git("rev-parse", "HEAD").decode().strip() == current["head_sha"], "wrong_checkout")
    return current


def select(commits, runs, current):
    sha = current["head_sha"]
    pending = None if sha == commits[0] else commits[0]
    attempts, _ = attempts_for(sha, runs, commits)
    for row in attempts:
        if row != current and (outcome(row) != "in_progress" or row["status"] == "in_progress"):
            return dict(action="skip", reason="already_attempted", sha=sha, pending=pending)
    newer = set(commits[:commits.index(sha)])
    for row in runs:
        if row["head_sha"] in newer and outcome(row) != "cancelled":
            return dict(action="skip", reason="superseded", sha=sha, pending=pending)
    return dict(action="start", reason="selected", sha=sha, pending=pending)


def android_source(sha, data, commits, wait=False):
    deadline = time.monotonic() + 45 * 60
    pinned = None
    reader.runs.cache_clear()
    while wait:
        # Only observe the list while jobs are changing. The strict reader
        # compares the final cached row with the attempt, jobs and fresh run.
        matches = [r for r in reader.runs(reader.ANDROID) if r["head_sha"] == sha]
        if len(matches) != 1:
            break
        run = matches[0]
        identity = run["id"], run["run_attempt"]
        require(pinned is None or pinned == identity, "android_changed_run")
        pinned = identity
        if run["run_attempt"] != 1 or outcome(run) != "in_progress":
            break
        require(run["conclusion"] is None, "android_changed_run")
        remaining = deadline - time.monotonic()
        require(remaining > 0, "android_timeout")
        time.sleep(min(60, remaining))
        reader.runs.cache_clear()
    result = reader.native_result(sha, data["workflows"][reader.ANDROID], commits)
    require(result["state"] == "success", "android_" + result["reason"])
    source = result["sources"][0]
    return f"{source['run_id']}.{source['attempt']}"


def candidate(base, sha):
    return json.loads(subprocess.check_output(
        ["bash", str(HERE / "changed-paths.sh"), "candidate", base or "-", sha]))


def jobs_of(run, commits):
    require(run["head_sha"] in commits and run["run_attempt"] == 1, "unverifiable_attempt")
    path = f"runs/{run['id']}/attempts/1"
    jobs = pages(path + "/jobs", "jobs")
    fresh = api(path)
    check_run(fresh, run["workflow_id"])
    require(all(fresh[k] == run[k] for k in ("id", "head_sha", "status", "conclusion", "run_attempt")), "changed_round")
    for job in jobs:
        require(job["run_id"] == run["id"] and job["run_attempt"] == 1
                and job["head_sha"] == run["head_sha"] and job["head_branch"] == "main", "mixed_jobs")
    return jobs


def expected_jobs(data, cold):
    # V5 runs each browser part's pinned commands in one step. Do not
    # fabricate one REST step per scenario or per screenshot.
    expected = {"select": ["Select rehearsal"], "verified-plan": []}
    for file, group in data["workflows"].items():
        if file == reader.ANDROID or file == "checks-circuits.yml" and not cold:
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


def timestamp(value):
    require(isinstance(value, str), "invalid_timing")
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(parsed.tzinfo is not None, "invalid_timing")
    return parsed


def seconds(start, end):
    elapsed = (timestamp(end) - timestamp(start)).total_seconds()
    require(elapsed >= 0, "invalid_timing")
    return int(elapsed)


def check_children(expected, children):
    for name, steps in expected.items():
        matches = [job for job in children if job["name"] == name]
        require(matches, "missing_job " + name)
        require(len(matches) == 1, "duplicate_job " + name)
        try:
            reader.check_jobs({name: steps}, matches)
        except Unknown as error:
            raise Unknown(f"{error} {name}") from None
    require(len(expected) == len(children), "unexpected_job")


def verify(run, jobs, commits, runs, live=False):
    sha = run["head_sha"]
    data = reader.checklist(sha)
    record = reader.plan_of(jobs, sha, data["version"])
    decision = candidate(record.base, sha)
    require(record.cold == decision["cold_rebuild"], "wrong_circuit_decision")
    if not record.cold and not live:
        # Only the recorded base counts, regardless of later completion order.
        require(record.base and replay_base(commits, runs, record.base), "missing_base")
    expected = expected_jobs(data, record.cold)
    aggregate = [j for j in jobs if j["name"] == "verified"]
    require(len(aggregate) == 1, "missing_aggregate")
    children = [j for j in jobs if j["name"] != "verified"]
    if not record.cold:
        skipped = [j for j in children if j["name"] in ("checks-circuits.yml", "checks-circuits.yml / circuits")]
        require(len(skipped) <= 1 and all(j["conclusion"] == "skipped" for j in skipped), "unexpected_circuits")
        children = [j for j in children if j not in skipped]
    check_children(expected, children)
    if live:
        require(aggregate[0]["status"] == "in_progress", "wrong_aggregate")
    else:
        require(reader.passed(run), "unsuccessful_round")
        reader.check_jobs({"verified": ["Check rehearsal evidence"]}, aggregate)
    native = android_source(sha, data, commits)
    require(record.android == native, "wrong_android")
    source = next(r for r in reader.runs(reader.ANDROID) if r["head_sha"] == sha)
    end = max(j["completed_at"] for j in (children if live else jobs) if j.get("completed_at"))
    return dict(sha=sha, base=record.base, version=data["version"], cold_rebuild=record.cold,
                android=native, sources=[reader.source(run), reader.source(source)], jobs=len(children),
                wait_seconds=seconds(run["created_at"], run["run_started_at"]),
                execution_seconds=seconds(run["run_started_at"], end))


def replay_base(commits, runs, sha):
    attempts, _ = attempts_for(sha, runs, commits)
    matches = [r for r in attempts if r["status"] not in ("queued", "pending", "waiting", "requested")
               or jobs_of(r, commits)]
    evidence = []
    for run in matches:
        if not reader.passed(run):
            continue
        jobs = jobs_of(run, commits)
        if any(j["name"] == "verified-plan" and j["conclusion"] == "skipped" for j in jobs):
            continue
        evidence.append(verify(run, jobs, commits, runs))
    if evidence:
        require(len(evidence) == 1 and all(reader.passed(r) for r in matches), "conflicting_rounds")
        return evidence[0]
    return None


def prior(commits, runs, sha):
    # A completed no-op is not a base. Release history is never read or updated.
    candidates = {r["head_sha"] for r in runs if reader.passed(r)}
    for earlier in commits[commits.index(sha) + 1:]:
        if earlier in candidates and replay_base(commits, runs, earlier):
            return earlier
    return None


def plan(commits, runs, sha):
    data = reader.checklist(sha)
    decision = candidate(prior(commits, runs, sha), sha)
    return dict(action="use", sha=sha, base=decision["base"], version=data["version"], cold_rebuild=decision["cold_rebuild"],
                reasons=decision["reasons"], android=android_source(sha, data, commits, wait=True))


def check_screens(sha):
    folder = Path(os.environ["RUNNER_TEMP"]) / "screens"
    expected = sorted(reader.screens(sha))
    require(folder.is_dir() and not folder.is_symlink(), "missing_screens")
    files = list(folder.iterdir())
    require(sorted("screen:" + f.name for f in files) == expected, "screen_set")
    for file in files:
        require(not file.is_symlink() and file.is_file(), "invalid_screen")
        with file.open("rb") as stream:
            require(stream.read(8) == bytes.fromhex("89504e470d0a1a0a"), "invalid_screen")


def finish(commits, current):
    needs = json.loads(os.environ["NEEDS_JSON"])
    require(needs["select"]["result"] == "success", "selection_failed")
    if needs["select"]["outputs"]["action"] == "skip":
        require(all(job["result"] == "skipped" for key, job in needs.items() if key != "select"),
                "unexpected_execution")
        return dict(action="skip", sha=current["head_sha"], reason=needs["select"]["outputs"]["reason"])
    require(needs["select"]["outputs"]["action"] == "start", "missing_selection")
    require(needs["verified-plan"]["result"] == "success", "plan_failure")
    frozen = needs["verified-plan"]["outputs"]
    require(frozen.get("android") == "use", "wrong_android_action")
    require(frozen["sha"] == current["head_sha"] and frozen["cold_rebuild"] in ("true", "false"), "wrong_plan")
    cold = frozen["cold_rebuild"] == "true"
    for name in ("checks", "checks-browser", "checks-ios", "checks-circuits"):
        job = needs[name]
        if name == "checks-circuits" and not cold:
            require(job["result"] == "skipped", "unexpected_circuits")
            continue
        require(job["result"] == "success", name + "_" + job["result"])
        require(job["outputs"].get("passed") == "true", name + "_not_passed")
    result = verify(current, jobs_of(current, commits), commits, [], live=True)
    require(result["cold_rebuild"] == cold, "wrong_circuit_decision")
    check_screens(current["head_sha"])
    result["pending"] = None if commits[0] == current["head_sha"] else commits[0]
    return result


def previous_finish(commits, runs, current, first):
    # Observe actual handovers, not SHA order, updated_at, or the reusable base.
    # A tie at second precision cannot identify one run.
    cutoff = timestamp(first)
    latest, source = None, (None, None)
    for row in runs:
        if row["id"] == current["id"] or row["status"] != "completed" or timestamp(row["created_at"]) > cutoff:
            continue
        jobs = jobs_of(row, commits)
        ends = [j["completed_at"] for j in jobs if j["conclusion"] != "skipped"]
        if not ends:
            continue
        moment, end = max((timestamp(value), value) for value in ends)
        if moment > cutoff:
            continue
        if latest is None or moment > latest:
            latest, source = moment, (end, row["id"])
        elif moment == latest:
            source = None, None
    return source


def execute(mode, commits, runs):
    if mode == "reconcile":
        return reconcile(commits, runs)
    if mode == "inspect":
        run = next((r for r in runs if str(r["id"]) == sys.argv[2]), None)
        require(run and reader.passed(run), "not_completed_success")
        jobs = jobs_of(run, commits)
        result = verify(run, jobs, commits, runs)
        first = None
        try:
            first = min((j["started_at"] for j in jobs if j["conclusion"] != "skipped"), key=timestamp)
            end, rid = previous_finish(commits, runs, run, first)
        except (Unknown, reader.ApiError, LookupError, TypeError, ValueError):
            # Optional timing cannot change the evidence verified above.
            end, rid = None, None
        return dict(result, created_at=run["created_at"], first_job_started_at=first,
                    previous_completed_at=end, previous_run_id=rid)
    current = dispatched(runs)
    if mode == "select":
        return select(commits, runs, current)
    if mode == "finish":
        return finish(commits, current)
    require(mode == "plan", "invalid_command")
    return plan(commits, runs, current["head_sha"])


def report(mode, result):
    text = json.dumps(dict(result, rehearsal=True, eligible=False))
    print(text)
    if mode not in ("select", "plan", "finish"):
        return
    if "GITHUB_STEP_SUMMARY" in os.environ:
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
            print("### Rehearsal only - " + mode, "", "```json", text, "```", sep="\n", file=summary)
    if "GITHUB_OUTPUT" not in os.environ:
        return
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        if mode == "plan":
            print("action=" + result["action"], file=output)
        if result.get("action") == "stop":
            if mode in ("select", "plan") and result["reason"] in ("api_error", "android_timeout"):
                print("retryable=true", file=output)
            return
        if mode == "select":
            print("action=" + result["action"], "reason=" + result["reason"], sep="\n", file=output)
        if mode == "plan":
            stamp = (f"sha={result['sha']} base={result['base'] or '-'} version={result['version']} "
                     f"circuits={'cold' if result['cold_rebuild'] else 'reuse'} android={result['android']}")
            print("sha=" + result["sha"], "cold_rebuild=" + json.dumps(result["cold_rebuild"]),
                  "stamp=" + stamp, sep="\n", file=output)


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        commits = history()
        result = execute(mode, commits, rounds(commits, mode))
        report(mode, dict(result, main=commits[0]))
    except (Unknown, reader.ApiError, subprocess.SubprocessError, ValueError, LookupError, TypeError, OSError, RecursionError) as error:
        reason = str(error) if isinstance(error, (Unknown, reader.ApiError)) else "incomplete_evidence"
        report(mode, dict(action="stop", reason=reason))
        sys.exit(1)
