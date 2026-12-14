"""Select the latest verified first-parent commit under the deployment lock."""
import json
import os
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from verified_commit import (ACTIVE_FROM, FULL_ID, PATH, REPO, SHA, api, history,
                             jobs, passed, query, require)

# Last independent main uploads. This is a traffic baseline, never a verified S.
BASE = ("ff9bcdd50f5bfa5df153b038d76cb2ea5d74563b", "f58efa44-1def-4932-8953-eb23facd881f", "772c25b7-28f5-4918-a2c5-ff1e2bc5cad6")
UUID = r"[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}"


def previous():
    # The final job name binds two upload outputs to S. Only the reviewed
    # parent can create it. No artifact read permission or external ledger.
    listing = api("workflows/deploy-verified-test.yml/runs?branch=main&status=completed&per_page=30")
    rows = listing["workflow_runs"]
    require(len(rows) == min(30, listing["total_count"]), "incomplete_history")
    require(len({r["id"] for r in rows}) == len(rows), "duplicate_deployment")
    for run in sorted(rows, key=lambda r: r["updated_at"], reverse=True):
        require(run["path"] == ACTIVE_FROM and run["repository"]["full_name"] == REPO
                and run["head_repository"]["full_name"] == REPO and run["head_branch"] == "main"
                and run["event"] in ("workflow_run", "schedule", "workflow_dispatch")
                and run["status"] == "completed" and run["run_attempt"] == 1, "wrong_deployment")
        if run["conclusion"] == "skipped":
            continue
        records = jobs(run)
        pairs = [j for j in records if j["name"].startswith("Pair ")]
        if passed(run) and len(pairs) == 1 and passed(pairs[0]):
            match = re.fullmatch(f"Pair ({SHA}) ({UUID}) ({UUID})", pairs[0]["name"])
            require(match, "invalid_pair")
            return match.groups()
        # Stop even if the build failed before the first write.
        require(not any(j["name"].endswith((" / deploy", " / build")) and j["conclusion"] != "skipped"
                        for j in records), f"inspect_deployment_{run['id']}")
    require(listing["total_count"] == len(rows), "missing_pair")
    return BASE


def select(chain, event):
    main = chain[0]
    if event:
        require(event["workflow_id"] == FULL_ID and event["path"] == PATH
                and event["repository"]["full_name"] == event["head_repository"]["full_name"] == REPO
                and event["head_branch"] == "main" and event["event"] in ("push", "workflow_dispatch")
                and event["run_attempt"] == 1 and passed(event), "wrong_notification")
        notified = query("exact", dict(main=main, sha=event["head_sha"]))
        require(notified["state"] == "success" and notified["sources"][0]["run_id"] == event["id"],
                "unverified_notification")
    selected = query("latest", dict(main=main))
    if selected["state"] == "unverified":
        require(previous() == BASE, "lost_verification")
        return {}
    require(selected["state"] == "success", "no_verification")
    sha = selected["sha"]
    old, web, studio = previous()
    require(old in chain and chain.index(sha) <= chain.index(old), "would_roll_back")
    print(json.dumps(selected))
    return dict(sha=sha, web=web, studio=studio, publish="yes" if sha != old else "no")


if __name__ == "__main__":
    env = os.environ
    require(env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_REF"] == "refs/heads/main"
            and env["GITHUB_WORKFLOW_REF"] == f"{REPO}/{ACTIVE_FROM}@refs/heads/main"
            and env["GITHUB_RUN_ATTEMPT"] == "1", "wrong_context")
    trigger = env["GITHUB_EVENT_NAME"]
    require(trigger in ("workflow_run", "workflow_dispatch", "schedule"), "wrong_trigger")
    notification = None
    if trigger == "workflow_run":
        notification = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text())["workflow_run"]
        require(notification, "missing_notification")
    plan = select(history(), notification)
    with open(env["GITHUB_OUTPUT"], "a") as output:
        for name, value in plan.items():
            print(f"{name}={value}", file=output)
