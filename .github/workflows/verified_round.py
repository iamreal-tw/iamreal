"""The plan and final checks run only in the workflow being verified."""
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from verified_commit import FULL, PATH, REPO, SHA, api, git, history, jobs, number, passed, require, round_for, runs

CHILDREN = ("checks", "checks-browser", "checks-ios", "checks-circuits", "android-flow")


def current():
    env = os.environ
    sha = env["GITHUB_SHA"]
    require(env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_REF"] == "refs/heads/main"
            and env["GITHUB_WORKFLOW_REF"] == f"{REPO}/{PATH}@refs/heads/main"
            and env["GITHUB_RUN_ATTEMPT"] == "1" and re.fullmatch(SHA, sha)
            and git("rev-parse", "HEAD").decode().strip() == sha, "wrong_context")
    workflow = api("workflows/" + FULL)
    require(number(workflow["id"]) and workflow["path"] == PATH and workflow["state"] == "active", "wrong_workflow")
    run, retry = round_for(runs(workflow["id"], sha))
    wrong = [f"{field} is {json.dumps(actual)}, not {json.dumps(expected)}" for field, actual, expected in (
        ("id", str(run["id"]), env["GITHUB_RUN_ID"]), ("event", run["event"], env["GITHUB_EVENT_NAME"]),
        ("status", run["status"], "in_progress"), ("conclusion", run["conclusion"], None)) if actual != expected]
    require(not wrong, "wrong_round: " + "; ".join(wrong))
    if retry:
        print(json.dumps(retry))
    return run


def plan(run):
    chain = history()
    sha = run["head_sha"]
    require(sha in chain, "invalid_history")
    if run["event"] == "workflow_dispatch":
        require(sha == chain[0], "stale_retry")
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        print("sha=" + sha, file=output)


def screens(sha):
    tables = ("README.md", "studio.md")
    names = []
    for table in tables:
        content = git("show", f"{sha}:design/screens/{table}").decode()
        start = len(names)
        for line in content.splitlines():
            columns = line.split("|")
            if len(columns) < 4:
                continue
            website = columns[-2].strip() == "\u5be6\u4f5c\u7248"
            if not website and ".png" not in columns[1]:
                continue
            files = re.findall(r"\x60([a-z0-9-]+\.png)\x60", columns[1])
            require(files and len(files) == columns[1].count(".png"), "invalid_screens")
            require(all(file.startswith("studio-") == (table == "studio.md") for file in files), "invalid_screens")
            require(website or table == "README.md", "invalid_screens")
            if not website:
                continue
            names.extend("screen:" + file for file in files)
        require(len(names) > start, "invalid_screens")
    require(names and len(set(names)) == len(names), "invalid_screens")
    return names


def candidate_jobs(data, sha):
    # V5 runs each browser part's pinned commands in one step. Do not
    # fabricate one REST step per scenario or per screenshot.
    expected = {}
    for file, group in data["workflows"].items():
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
            if file == "android-flow.yml":
                steps.append("Verify Android checkout " + sha)
            elif name not in ("go", "typescript", "android", "ios"):
                steps.append("Verify the candidate checkout")
            expected[file + " / " + name] = steps
    return expected


def check_screens(sha):
    folder = Path(os.environ["RUNNER_TEMP"]) / "screens"
    require(folder.is_dir() and not folder.is_symlink(), "missing_screens")
    files = list(folder.iterdir())
    require(sorted("screen:" + f.name for f in files) == sorted(screens(sha)), "screen_set")
    for file in files:
        require(not file.is_symlink() and file.is_file(), "invalid_screen")
        with file.open("rb") as stream:
            require(stream.read(8) == bytes.fromhex("89504e470d0a1a0a"), "invalid_screen")


def finish(run):
    sha = run["head_sha"]
    needs = json.loads(os.environ["NEEDS_JSON"])
    require(set(needs) == {"verified-plan", *CHILDREN}, "missing_jobs")
    frozen = needs["verified-plan"]
    require(frozen["result"] == "success" and frozen["outputs"]["sha"] == sha, "wrong_plan")
    for name in CHILDREN:
        child = needs[name]
        require(child["result"] == "success" and child["outputs"].get("passed") == "true", "not_passed " + name)

    # The parent is still running. Only its own children can prove coverage.
    data = json.loads(git("show", f"{sha}:worker/test/verified-checklist.json"))
    require(set(data["workflows"]) == {name + ".yml" for name in CHILDREN}, "wrong_workflows")
    expected = {"verified-plan": ["Plan full verification"], **candidate_jobs(data, sha)}
    rows = [j for j in jobs(run) if j["name"] != "verified"]
    require(sorted(j["name"] for j in rows) == sorted(expected), "job_set")
    for job in rows:
        require(passed(job), "job_failed " + job["name"])
        for name in expected[job["name"]]:
            found = [s for s in job["steps"] if s["name"] == name]
            require(len(found) == 1 and passed(found[0]), "missing_step " + job["name"] + " / " + name)
    check_screens(sha)
    print(json.dumps(dict(sha=sha, run=run["id"], attempt=1, jobs=len(rows), circuits="cold")))


if __name__ == "__main__":
    {"plan": plan, "finish": finish}[sys.argv[1]](current())
