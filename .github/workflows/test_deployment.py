"""Pin the latest verified first-parent commit under the deployment lock."""
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from verified_commit import ACTIVE_FROM, FULL_ID, PATH, REPO, history, passed, query, require


def select():
    env = os.environ
    require(env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_REF"] == "refs/heads/main"
            and env["GITHUB_WORKFLOW_REF"] == f"{REPO}/{ACTIVE_FROM}@refs/heads/main"
            and env["GITHUB_RUN_ATTEMPT"] == "1", "wrong_context")
    main = history()[0]
    trigger = env["GITHUB_EVENT_NAME"]
    require(trigger in ("workflow_run", "workflow_dispatch"), "wrong_trigger")
    if trigger == "workflow_run":
        event = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text())["workflow_run"]
        require(event["workflow_id"] == FULL_ID and event["path"] == PATH
                and event["repository"]["full_name"] == event["head_repository"]["full_name"] == REPO
                and event["head_branch"] == "main" and event["event"] in ("push", "workflow_dispatch")
                and event["run_attempt"] == 1 and passed(event), "wrong_notification")
        notified = query("exact", dict(main=main, sha=event["head_sha"]))
        require(notified["state"] == "success" and notified["sources"][0]["run_id"] == event["id"],
                "unverified_notification")
    # A delayed event can wake this job but cannot choose an older revision.
    selected = query("latest", dict(main=main))
    require(selected["state"] == "success", "no_verification")
    print(json.dumps(selected))
    with open(env["GITHUB_OUTPUT"], "a") as output:
        print("sha=" + selected["sha"], file=output)


if __name__ == "__main__":
    select()
